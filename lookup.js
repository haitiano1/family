// Tra cứu & chuyển nhóm: Family status for customers, invite link pools, bulk moves
// with one invite per customer, and the public lookup page (Gmail + personal code).
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BACKUP_ITERATIONS, backupKey, backupPasswordOk, sealBackup } from './backup-crypto.js';
import { today, expiry, familyStatusLabels, inviteExpiry, familyDue, familyRenewalNote, holdUntil } from './domain.js';

export const familyStatuses = ['active', 'checking', 'scanned', 'disabled'];
export const problemStatuses = ['checking', 'scanned', 'disabled'];
export const openMoveStates = ['assigned', 'opened', 'failed'];
export const reportReasons = ['twelve_months', 'invite_used', 'other_family', 'other'];
// What a customer can tell the shop from the lookup page while their group still looks fine.
export const problemReasons = { lost_premium: 'Mất Premium hoặc hiện quảng cáo', left_family: 'Bị đưa ra khỏi nhóm gia đình', other: 'Lỗi khác' };
export const lookupBackupTables = ['family_statuses', 'family_invites', 'member_moves', 'lookup_codes', 'lookup_settings', 'invite_mails', 'customer_reports', 'todos', 'gen_mails', 'family_followups'];
// invite_mails (0.23.0) and customer_reports (0.28.0) joined backup version 10 later; earlier version-10 files simply have none.
// todos (0.30.0, Việc cần làm on Tổng quan), gen_mails (0.33.0, Tiện ích → Gen mail mời) and family_followups
// (0.37.0, Family cần xử lý: Hold / Gia hạn / Đổi Family) joined version 10 the same way.
export const optionalBackupTables = ['invite_mails', 'customer_reports', 'todos', 'gen_mails', 'family_followups'];
// Gen mail mời: random tag after "+" on the shop's Gmail, e.g. haihoangrr+k7p2qx@gmail.com.
export const inviteMailAlphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
export const inviteMailMax = 5;
// The shop Gmail that receives every invitation (the Apps Script mailbox).
export const inviteMailInbox = 'haihoangrr@gmail.com';
// Tiện ích → Gen mail mời: a short note (product, customer) per address.
export const genMailNoteMax = 100;
export function inviteMailBase(address) {
  const at = address.lastIndexOf('@'), local = address.slice(0, at).split('+')[0];
  return local && at > 0 ? local + address.slice(at) : '';
}
export const codeAlphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const lookupLimits = { window: 15 * 60000, email: 8, ip: 40, session: 60 * 60000, moves: 50 };
const settingNames = ['shop_name', 'contact_url', 'contact_label', 'help_text', 'short_domain', 'zalo_url', 'facebook_url'];

// An invite is "used" once a customer joined with it, "assigned" while an open move still
// holds it for a customer who is in the target Family, otherwise it is ready to give out.
export function inviteHolder(refs) {
  const joined = refs.filter(r => r.state === 'joined').at(-1);
  if (joined) return { state: 'used', move: joined };
  const open = refs.filter(r => openMoveStates.includes(r.state) && r.member_family_id != null && r.member_family_id === r.to_family_id).at(-1);
  return open ? { state: 'assigned', move: open } : { state: 'ready', move: null };
}
export function normalizeCode(value) {
  const code = String(value ?? '').toUpperCase().replace(/[\s-]/g, '');
  return code.length === 6 && [...code].every(c => codeAlphabet.includes(c)) ? code : '';
}
// Personal codes are derived from the Gmail with a secret per-installation salt (kept in backups),
// so every customer has a stable code without storing one row per customer. A rotated code is an override row.
export function derivedCode(salt, address) {
  const mac = createHmac('sha256', salt).update('family-lookup-code\0' + address).digest();
  let code = ''; for (let i = 0; i < 6; i++) code += codeAlphabet[mac[i] % codeAlphabet.length];
  return code;
}
export function isGoogleInviteUrl(value) {
  let url; try { url = new URL(value); } catch { return false; }
  const host = url.hostname.toLowerCase();
  return url.protocol === 'https:' && !url.username && !url.password && (host === 'google.com' || host.endsWith('.google.com') || host.endsWith('.googleapis.com') || host === 'g.co');
}

export function initLookup(db, { fail, email, text, calendarDate, log, mediaDir = '', replaceManager = null, requireNoOpenIssue = () => {}, backupData = null }) {
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const now = () => new Date().toISOString();
  const digest = value => createHash('sha256').update(value).digest('hex');
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
  const label = status => familyStatusLabels[status] || status;
  function atomic(name, operation) {
    db.exec(`SAVEPOINT ${name}`);
    try { const result = operation(); db.exec(`RELEASE ${name}`); return result; }
    catch (error) { db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`); throw error; }
  }
  const revision = (value, message = 'Dữ liệu đã thay đổi. Tải lại trang rồi thử lại.') => { if (!Number.isInteger(value)) fail(message); return value; };
  const activeFamily = id => Number.isSafeInteger(id) && id > 0 ? one("SELECT f.*,a.email AS manager_email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=? AND f.archived_at=''", id) : undefined;
  const statusRow = familyId => one('SELECT * FROM family_statuses WHERE family_id=?', familyId) || { family_id: familyId, status: 'active', note: '', updated_at: '', revision: 0, notice: '', notice_at: '', notice_video: '', notice_link: '', notice_link_note: '' };
  // A link already shown to a customer (Đã gửi) is not handed out again; a link of a replaced
  // owner (retired) is never handed out.
  const inviteState = invite => { if (invite.retired_at) return 'retired'; const state = inviteHolder(inviteRefs(invite.id)).state; return state === 'ready' && invite.sent_at ? 'sent' : state; };
  const inviteRefs = inviteId => all("SELECT mv.id,mv.state,mv.email,mv.customer_name,mv.to_family_id,mv.member_id,m.family_id AS member_family_id FROM member_moves mv LEFT JOIN members m ON m.id=mv.member_id WHERE mv.invite_id=? AND mv.state!='cancelled' ORDER BY mv.id", inviteId);

  function settings() {
    const saved = Object.fromEntries(all('SELECT name,value FROM lookup_settings').map(row => [row.name, row.value]));
    return Object.fromEntries(settingNames.map(name => [name, saved[name] || '']));
  }
  function contactUrl(value) {
    const result = text(value, 500); if (!result) return '';
    let url; try { url = new URL(result); } catch { fail('Link liên hệ cần bắt đầu bằng https:// hoặc http://'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) fail('Link liên hệ cần bắt đầu bằng https:// hoặc http://');
    return result;
  }
  // A spare domain (optionally with one path, e.g. beeflix.vn/haiytb) that redirects to this
  // site, used only to build shorter customer links.
  function shortDomain(value) {
    let raw = text(value, 200); if (!raw) return '';
    if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
    let url; try { url = new URL(raw); } catch { fail('Tên miền link ngắn không hợp lệ, ví dụ haipre.vn'); }
    const path = url.pathname.replace(/\/+$/, '');
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !/^(\/[A-Za-z0-9_-]{1,40})?$/.test(path) || url.search || url.hash || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)) fail('Link ngắn không hợp lệ, ví dụ beeflix.vn hoặc beeflix.vn/haiytb');
    return url.origin.toLowerCase() + path;
  }
  // Lời nhắn mẫu: the shop's own reusable messages, picked in Thông báo cho khách and Đổi trạng thái.
  // One lookup_settings row per message (message_template:01…), never part of the public shop settings.
  // A template holds the message and, for Lỗi ngoại lệ, a note and a link customers copy and a guide video:
  // rows message_template:NN (text), …:NN:video, …:NN:link, …:NN:note, …:NN:name (label on the button).
  const templateFields = { video: 'video', link: 'link', note: 'link_note', name: 'name' };
  // Built-in guide videos a notice can use without uploading (shipped with the app).
  const BUILTIN_VIDEOS = { travel: '/api/lookup/guide-video/travel' };
  const videoUrl = id => BUILTIN_VIDEOS[id] || (mediaReady(id) ? '/api/lookup/media/' + mediaId(id) : '');
  function messageTemplates() {
    const out = new Map();
    for (const row of all("SELECT name,value FROM lookup_settings WHERE name LIKE 'message_template:%' ORDER BY name")) {
      const [, n, field] = row.name.split(':'); if (!out.has(n)) out.set(n, { text: '', video: '', link: '', link_note: '', name: '' });
      out.get(n)[field ? templateFields[field] : 'text'] = row.value;
    }
    return [...out.values()].map(t => ({ ...t, video: videoUrl(t.video) ? t.video : '' }));
  }
  function noticeParts(data) {
    const video = BUILTIN_VIDEOS[data.video] ? data.video : data.video ? mediaId(data.video) : ''; if (data.video && !videoUrl(video)) fail('Video chưa tải xong hoặc đã bị xóa. Chọn lại video.');
    return { text: text(data.text ?? data.notice, 1000), video: video || '', link: noticeLink(data.link), link_note: text(data.link_note, 1000) };
  }
  function noticeLink(value) {
    const result = text(value, 500); if (!result) return '';
    let url; try { url = new URL(result); } catch { fail('Link cho khách cần bắt đầu bằng https:// hoặc http://'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) fail('Link cho khách cần bắt đầu bằng https:// hoặc http://');
    return result;
  }
  function saveMessageTemplates(data) {
    if (!Array.isArray(data.templates) || data.templates.length > 20) fail('Tối đa 20 lời nhắn mẫu.');
    const list = data.templates.map(t => typeof t === 'string' ? { text: t } : t || {}).map(t => ({ ...noticeParts(t), name: text(t.name, 60) })).filter(t => t.text || t.video || t.link || t.link_note);
    return atomic('message_templates_save', () => {
      run("DELETE FROM lookup_settings WHERE name LIKE 'message_template:%'");
      list.forEach((t, i) => {
        const n = 'message_template:' + String(i + 1).padStart(2, '0');
        run('INSERT INTO lookup_settings(name,value) VALUES (?,?)', n, t.text);
        for (const [field, key] of Object.entries(templateFields)) if (t[key]) run('INSERT INTO lookup_settings(name,value) VALUES (?,?)', n + ':' + field, t[key]);
      });
      log(`Cá nhân: sửa lời nhắn mẫu (${list.length} mẫu)`);
      return { ok: true, templates: list };
    });
  }

  // Số tiền có sẵn: amounts the shop taps to fill a money field. One row 'amount_presets', comma-separated, smallest first.
  const AMOUNT_PRESETS_MAX = 12;
  function amountPresets() {
    const row = one("SELECT value FROM lookup_settings WHERE name='amount_presets'");
    return row ? String(row.value).split(',').map(Number).filter(n => Number.isSafeInteger(n) && n > 0) : [];
  }
  function saveAmountPresets(data) {
    if (!Array.isArray(data.amounts) || data.amounts.length > AMOUNT_PRESETS_MAX) fail(`Tối đa ${AMOUNT_PRESETS_MAX} số tiền có sẵn.`);
    const list = [...new Set(data.amounts.map(value => { const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value; if (!Number.isSafeInteger(n) || n < 1 || n > 1000000000) fail('Số tiền có sẵn cần là số nguyên từ 1 đến 1 tỷ đồng.'); return n; }))].sort((a, b) => a - b);
    return atomic('amount_presets_save', () => {
      run("DELETE FROM lookup_settings WHERE name='amount_presets'");
      if (list.length) run('INSERT INTO lookup_settings(name,value) VALUES (?,?)', 'amount_presets', list.join(','));
      log(`Cá nhân: sửa số tiền có sẵn (${list.length} số)`);
      return { ok: true, amounts: list };
    });
  }

  // ---- Video hướng dẫn: uploaded in base64 pieces of 768 KB, kept as DATA_DIR/media/<id>.video ----
  const MEDIA_MAX = 80 * 1024 * 1024, MEDIA_CHUNK = 786432;
  const mediaId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) ? id : null;
  const mediaPath = (id, part = false) => path.join(mediaDir, id + (part ? '.part' : '.video'));
  function mediaReady(id) { id = mediaId(id); return !!id && !!one('SELECT id FROM media WHERE id=? AND ready=1', id) && existsSync(mediaPath(id)); }
  function mediaFile(id) { id = mediaId(id); const row = id && one('SELECT * FROM media WHERE id=? AND ready=1', id); if (!row || !existsSync(mediaPath(id))) return null; return { path: mediaPath(id), size: statSync(mediaPath(id)).size, mime: row.mime || 'video/mp4' }; }
  // Videos no notice or template uses are removed a day later (the shop may still be writing).
  function mediaCleanup() {
    const used = new Set([...all("SELECT notice_video AS id FROM family_statuses WHERE notice_video<>''"), ...all("SELECT value AS id FROM lookup_settings WHERE name LIKE 'message_template:%:video'")].map(r => r.id));
    const old = new Date(Date.now() - 86400000).toISOString();
    for (const row of all('SELECT id FROM media WHERE created_at<?', old)) if (!used.has(row.id)) { rmSync(mediaPath(row.id), { force: true }); rmSync(mediaPath(row.id, true), { force: true }); run('DELETE FROM media WHERE id=?', row.id); }
  }
  function mediaStart(data) {
    const name = text(data.name, 200) || 'video', size = data.size, type = String(data.type || '').toLowerCase();
    if (!Number.isSafeInteger(size) || size <= 0) fail('File video trống.');
    if (size > MEDIA_MAX) fail('Video tối đa 80 MB. Cắt ngắn hoặc giảm chất lượng rồi tải lại.');
    if (!/\.(mp4|mov|m4v|webm)$/i.test(name) && !/^video\/(mp4|quicktime|webm|x-m4v)$/.test(type)) fail('Chỉ nhận video MP4, MOV hoặc WebM.');
    mediaCleanup(); mkdirSync(mediaDir, { recursive: true });
    const id = randomBytes(16).toString('hex'); writeFileSync(mediaPath(id, true), Buffer.alloc(0));
    run('INSERT INTO media(id,name,size,received,ready,created_at) VALUES (?,?,?,0,0,?)', id, name, size, now());
    return { id, chunk: MEDIA_CHUNK };
  }
  function mediaChunk(rawId, data) {
    const id = mediaId(rawId), row = id && one('SELECT * FROM media WHERE id=? AND ready=0', id); if (!row) fail('Không tìm thấy lượt tải video. Chọn lại file.', 404);
    if (data.offset !== row.received) fail('Lượt tải bị lệch. Chọn lại file.', 409);
    const bytes = Buffer.from(String(data.data || ''), 'base64');
    if (!bytes.length || bytes.length > MEDIA_CHUNK || row.received + bytes.length > row.size) fail('Phần video không hợp lệ.');
    appendFileSync(mediaPath(id, true), bytes); run('UPDATE media SET received=? WHERE id=?', row.received + bytes.length, id);
    return { ok: true, received: row.received + bytes.length };
  }
  function mediaFinish(rawId) {
    const id = mediaId(rawId), row = id && one('SELECT * FROM media WHERE id=? AND ready=0', id); if (!row) fail('Không tìm thấy lượt tải video. Chọn lại file.', 404);
    if (row.received !== row.size) fail('Video chưa tải xong.', 409);
    const head = Buffer.alloc(12), fd = openSync(mediaPath(id, true), 'r'); readSync(fd, head, 0, 12, 0); closeSync(fd);
    const webm = head.readUInt32BE(0) === 0x1A45DFA3, mp4 = head.subarray(4, 8).toString('latin1') === 'ftyp';
    if (!webm && !mp4) { rmSync(mediaPath(id, true), { force: true }); run('DELETE FROM media WHERE id=?', id); fail('File không phải video MP4, MOV hoặc WebM.'); }
    renameSync(mediaPath(id, true), mediaPath(id)); run('UPDATE media SET ready=1,mime=? WHERE id=?', webm ? 'video/webm' : 'video/mp4', id);
    log(`Cá nhân: tải video hướng dẫn ${row.name}`);
    return { ok: true, id, name: row.name, size: row.size, url: '/api/lookup/media/' + id };
  }
  function saveSettings(data) {
    const values = { shop_name: text(data.shop_name, 100), contact_url: contactUrl(data.contact_url), contact_label: text(data.contact_label, 60), help_text: text(data.help_text, 500), short_domain: shortDomain(data.short_domain), zalo_url: contactUrl(data.zalo_url), facebook_url: contactUrl(data.facebook_url) };
    return atomic('lookup_settings_save', () => {
      for (const [name, value] of Object.entries(values)) {
        if (one('SELECT id FROM lookup_settings WHERE name=?', name)) run('UPDATE lookup_settings SET value=? WHERE name=?', value, name);
        else run('INSERT INTO lookup_settings(name,value) VALUES (?,?)', name, value);
      }
      log('Cá nhân: sửa thông tin trang tra cứu');
      return { ok: true, settings: settings() };
    });
  }

  function salt() {
    const row = one("SELECT value FROM lookup_settings WHERE name='code_salt'");
    if (row && /^[a-f0-9]{64}$/.test(row.value)) return row.value;
    // Normally created with the database; recreate rather than lock the admin out if it went missing.
    const value = randomBytes(32).toString('hex');
    if (row) run("UPDATE lookup_settings SET value=? WHERE name='code_salt'", value); else run("INSERT INTO lookup_settings(name,value) VALUES ('code_salt',?)", value);
    return value;
  }
  function codeFor(address, key = salt()) { return one('SELECT code FROM lookup_codes WHERE email=?', address)?.code || derivedCode(key, address); }
  function newCode() { let code = ''; for (let i = 0; i < 6; i++) code += codeAlphabet[randomInt(codeAlphabet.length)]; return code; }
  function rotateCode(data) {
    const address = email(data.email);
    if (!one("SELECT m.id FROM members m JOIN families f ON f.id=m.family_id WHERE m.email=? AND f.archived_at=''", address)) fail('Không tìm thấy khách đang hoạt động với Gmail này.', 404);
    return atomic('lookup_code_rotate', () => {
      let code = newCode(); while (code === codeFor(address)) code = newCode();
      if (one('SELECT id FROM lookup_codes WHERE email=?', address)) run('UPDATE lookup_codes SET code=?,created_at=? WHERE email=?', code, now(), address);
      else run('INSERT INTO lookup_codes(email,code,created_at) VALUES (?,?,?)', address, code, now());
      run('DELETE FROM lookup_sessions WHERE email=?', address);
      log(`Cá nhân: đổi mã tra cứu của ${address}`);
      return { ok: true, email: address, code };
    });
  }

  // Every generated address is remembered (Gen mail mời of a Family and of Tiện ích), so a tag is
  // never handed out twice, and no address collides with a label already in an invite pool.
  function freshInviteMails(base, count) {
    const taken = new Set([...all('SELECT email FROM invite_mails').map(r => r.email), ...all('SELECT label FROM family_invites').map(r => String(r.label).toLowerCase()), ...all('SELECT email FROM gen_mails').map(r => r.email)]);
    const at = base.lastIndexOf('@'), mails = [];
    while (mails.length < count) {
      let tag = ''; for (let i = 0; i < 6; i++) tag += inviteMailAlphabet[randomInt(inviteMailAlphabet.length)];
      const address = base.slice(0, at) + '+' + tag + base.slice(at);
      if (!taken.has(address)) { taken.add(address); mails.push(address); }
    }
    return mails;
  }
  function generateInviteMails(familyId, data) {
    const family = activeFamily(familyId); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    const count = data.count; if (!Number.isInteger(count) || count < 1 || count > inviteMailMax) fail('Chọn từ 1 đến 5 mail mời.');
    const base = data.base_email ? inviteMailBase(email(data.base_email)) : inviteMailInbox; if (!base) fail('Gmail nhận lời mời không hợp lệ.');
    if (base === inviteMailBase(family.manager_email)) fail('Gmail nhận lời mời phải khác mail chủ của Family này.');
    return atomic('invite_mails_generate', () => {
      const mails = freshInviteMails(base, count), time = now();
      // Links of Gen mail go by themselves only to customers known to need one: waiting for a link
      // (after Đổi Gmail chủ / Cho khách vào) or Mua mới. Customers already in the group are never touched.
      const needing = linkTargets(family.id).filter(t => t.rank <= 1), mode = 2;
      for (const address of mails) run('INSERT INTO invite_mails(family_id,email,created_at,auto_assign) VALUES (?,?,?,?)', family.id, address, time, mode);
      log(`Cá nhân: tạo ${count} mail mời cho ${family.name}: ${mails.join(', ')}`);
      const autoMails = new Set(all('SELECT email FROM invite_mails WHERE family_id=? AND auto_assign>0', family.id).map(r => r.email));
      const pooled = readyLinks(family.id).filter(i => autoMails.has(String(i.label).toLowerCase())).length;
      const targets = needing.slice(pooled, pooled + count).map(t => ({ email: t.member.email, name: t.member.customer_name }));
      return { ok: true, family_id: family.id, family_name: family.name, base_email: base, mails, auto_assign: mode > 0, auto_mode: mode, targets };
    });
  }

  // Tiện ích → Gen mail mời: + addresses on the shop Gmail that belong to no Family, for invitations of
  // other products (Google One, Google AI…). Their links (Lấy link mời, Hostinger build) stay on that
  // page; they never enter a Family's link pool and are never handed to a customer by the website.
  const genMails = () => all("SELECT id,email,note,url,sent_on,invited_by,found_at,created_at FROM gen_mails WHERE deleted_at='' ORDER BY id DESC LIMIT 300");
  function generateGenMails(data) {
    const count = data.count; if (!Number.isInteger(count) || count < 1 || count > inviteMailMax) fail('Chọn từ 1 đến 5 mail mời.');
    const note = text(data.note, genMailNoteMax);
    return atomic('gen_mails_generate', () => {
      const mails = freshInviteMails(inviteMailInbox, count), time = now();
      for (const address of mails) run('INSERT INTO gen_mails(email,note,created_at) VALUES (?,?,?)', address, note, time);
      log(`Cá nhân: tạo ${count} mail mời ở Tiện ích${note ? ` (${note})` : ''}: ${mails.join(', ')}`);
      return { ok: true, base_email: inviteMailInbox, mails, note };
    });
  }
  const liveGenMail = id => { const row = Number.isSafeInteger(id) && id > 0 ? one("SELECT * FROM gen_mails WHERE id=? AND deleted_at=''", id) : undefined; if (!row) fail('Mail mời đã thay đổi. Tải lại trang rồi thử lại.', 404); return row; };
  function saveGenMailNote(id, data) {
    const row = liveGenMail(id), note = text(data.note, genMailNoteMax);
    if (note !== row.note) { run('UPDATE gen_mails SET note=? WHERE id=?', note, id); log(`Cá nhân: sửa ghi chú mail mời ${row.email}: ${note || '(trống)'}`); }
    return { ok: true, note };
  }
  // The row stays (hidden), so the address is never made again and Lấy link mời does not file its
  // invitation into a Family.
  function deleteGenMail(id) {
    const row = liveGenMail(id); run('UPDATE gen_mails SET deleted_at=? WHERE id=?', now(), id);
    log(`Cá nhân: xóa mail mời ${row.email} ở Tiện ích`);
    return { ok: true };
  }

  // Remove addresses made by mistake. Only addresses still waiting for their link can go;
  // one that already has a link is managed in the invite table.
  function deleteInviteMails(familyId, data) {
    const family = activeFamily(familyId); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    const ids = data.ids; if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some(id => !Number.isSafeInteger(id))) fail('Chọn mail mời cần xóa.');
    const rows = ids.map(id => one('SELECT * FROM invite_mails WHERE id=? AND family_id=?', id, family.id));
    if (rows.some(row => !row)) fail('Mail mời đã thay đổi. Tải lại trang rồi thử lại.', 409);
    const linked = rows.find(row => one('SELECT id FROM family_invites WHERE lower(label)=?', row.email));
    if (linked) fail(`${linked.email} đã có link mời. Xóa link đó trong bảng link mời nếu không dùng.`, 409);
    return atomic('invite_mails_delete', () => {
      for (const row of rows) run('DELETE FROM invite_mails WHERE id=?', row.id);
      log(`Cá nhân: xóa ${rows.length} mail mời của ${family.name}: ${rows.map(row => row.email).join(', ')}`);
      return { ok: true, deleted: rows.length };
    });
  }
  // Gán link cho khách: customers of the Family who still need a link of it — no link held or used,
  // not dropped from waiting (Bỏ chờ link / Thu hồi link), and not "Đã mời, chưa vào" (they take a
  // leftover link when they look up). Rank 0: waiting for a link (after Đổi Gmail chủ / Cho khách vào),
  // 1: Mua mới, 2: everyone else (a customer simply added to a new Family).
  const targetRank = t => t.move ? 0 : t.member.membership_status === 'new' ? 1 : 2;
  function linkTargets(familyId) {
    return all("SELECT * FROM members WHERE family_id=? AND membership_status!='invited' ORDER BY id", familyId)
      .map(member => ({ member, move: one("SELECT * FROM member_moves WHERE member_id=? AND to_family_id=? AND dismissed_at='' ORDER BY id DESC LIMIT 1", member.id, familyId) }))
      .filter(({ move }) => !move || (openMoveStates.includes(move.state) && move.invite_id == null))
      .map(t => ({ ...t, rank: targetRank(t) }))
      .sort((a, b) => a.rank - b.rank || a.member.id - b.member.id);
  }
  // Ready, unexpired links of the Family; mode says who a link may go to: 1 = any customer above,
  // 2 = only rank 0–1 (customers who are known to need a link), so a running Family never hands a new
  // link to a customer who is already in its group.
  function readyLinks(familyId) {
    const current = today();
    return all("SELECT * FROM family_invites WHERE family_id=? AND retired_at='' AND sent_at='' ORDER BY id", familyId).filter(i => inviteState(i) === 'ready' && (!i.sent_on || inviteExpiry(i.sent_on) >= current));
  }
  function pairUp(links, targets) {
    const free = [...targets], pairs = [];
    for (const { invite, mode } of links) {
      const k = free.findIndex(t => mode === 1 || t.rank <= 1); if (k < 0) continue;
      pairs.push({ invite, ...free.splice(k, 1)[0] });
    }
    return pairs;
  }
  function applyPairs(family, pairs) {
    const time = now();
    for (const { invite, member, move } of pairs) {
      // A waiting customer keeps their move (and its incident steps); others get a join to this Family.
      if (move) run('UPDATE member_moves SET invite_id=?,invite_label=?,updated_at=?,revision=revision+1 WHERE id=?', invite.id, invite.label, time, move.id);
      else run("INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,NULL,'','active','',?,?,?,?,'assigned',?,?)", member.id, member.email, member.customer_name, family.id, family.name, invite.id, invite.label, time, time);
      run('UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?', time, invite.id);
    }
    if (pairs.length) log(`Tự động: gán ${pairs.length} link mời của ${family.name} cho ${pairs.map(p => p.member.email).join(', ')}`);
    return pairs.map(p => ({ invite_id: p.invite.id, label: p.invite.label, email: p.member.email, name: p.member.customer_name }));
  }
  // Gán N link cho khách (button): every ready link, any customer above.
  function assignLinks(familyId) {
    const family = activeFamily(familyId); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    return applyPairs(family, pairUp(readyLinks(family.id).map(invite => ({ invite, mode: 1 })), linkTargets(family.id)));
  }
  // Links of Gen mail go to customers by themselves, whichever comes first: the link (Lấy link mời /
  // + Thêm link mời) or the customer (Thêm khách / Chuyển Family / Đổi Gmail chủ / Cho khách vào).
  function autoAssign(familyId) {
    const family = activeFamily(familyId); if (!family) return [];
    const modes = new Map(all('SELECT email,auto_assign FROM invite_mails WHERE family_id=? AND auto_assign>0', familyId).map(r => [r.email, r.auto_assign]));
    if (!modes.size) return [];
    // Every Gen mail link is mode 2 now (older ones stored 1 are treated the same way).
    const links = readyLinks(family.id).filter(i => modes.has(String(i.label).toLowerCase())).map(invite => ({ invite, mode: 2 }));
    return links.length ? applyPairs(family, pairUp(links, linkTargets(family.id))) : [];
  }
  // Khách nhận link: the shop picks (or removes) the customer who sees this link on the lookup page.
  // A join made by the web is cancelled; a customer waiting after Đổi Gmail chủ keeps waiting.
  function setHolder(id, data) {
    const invite = one('SELECT * FROM family_invites WHERE id=?', id); if (!invite) fail('Không tìm thấy link mời.', 404);
    const family = activeFamily(invite.family_id); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    if (revision(data.revision) !== invite.revision) fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.', 409);
    if (invite.retired_at) fail('Link của chủ cũ không dùng được nữa.', 409);
    const memberId = data.member_id == null || data.member_id === '' ? null : Number(data.member_id);
    if (memberId !== null && (!Number.isSafeInteger(memberId) || memberId <= 0)) fail('Khách không hợp lệ.');
    const holder = inviteHolder(inviteRefs(invite.id));
    if (holder.state === 'used') fail('Link này đã có khách dùng để vào nhóm.', 409);
    const current = holder.state === 'assigned' ? one('SELECT * FROM member_moves WHERE id=?', holder.move.id) : null;
    if ((current?.member_id ?? null) === memberId) return { ok: true, revision: invite.revision, changed: false };
    const member = memberId === null ? null : one('SELECT * FROM members WHERE id=? AND family_id=?', memberId, family.id);
    if (memberId !== null && !member) fail('Khách không còn trong Family này. Tải lại trang.', 409);
    if (member && one("SELECT id FROM member_moves WHERE member_id=? AND to_family_id=? AND invite_id IS NOT NULL AND state IN ('assigned','opened','failed') AND dismissed_at=''", member.id, family.id)) fail('Khách này đang giữ một link khác của Family. Bỏ link đó trước.', 409);
    return atomic('lookup_set_holder', () => {
      const time = now();
      if (current) {
        if (current.from_family_id == null && current.from_family_name === '') run("UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE id=?", time, current.id);
        else run("UPDATE member_moves SET invite_id=NULL,invite_label='',state='assigned',opened_at='',updated_at=?,revision=revision+1 WHERE id=?", time, current.id);
      }
      if (member) {
        const waiting = one("SELECT * FROM member_moves WHERE member_id=? AND to_family_id=? AND dismissed_at='' ORDER BY id DESC LIMIT 1", member.id, family.id);
        if (waiting && openMoveStates.includes(waiting.state) && waiting.invite_id == null) run('UPDATE member_moves SET invite_id=?,invite_label=?,updated_at=?,revision=revision+1 WHERE id=?', invite.id, invite.label, time, waiting.id);
        else run("INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,NULL,'','active','',?,?,?,?,'assigned',?,?)", member.id, member.email, member.customer_name, family.id, family.name, invite.id, invite.label, time, time);
      }
      run("UPDATE family_invites SET sent_at='',revision=revision+1,updated_at=? WHERE id=?", time, invite.id);
      log(`Cá nhân: ${member ? 'giao' : 'bỏ giao'} link mời ${invite.label || '#' + invite.id} của ${family.name}${current ? ' (trước: ' + current.email + ')' : ''}${member ? ' cho ' + member.email : ''}`);
      return { ok: true, revision: invite.revision + 1, changed: true };
    });
  }
  // A link the shop took back from a customer is not handed out by itself again.
  function stopAutoAssign(inviteId) {
    const invite = inviteId ? one('SELECT family_id,label FROM family_invites WHERE id=?', inviteId) : null;
    if (invite?.label) run('UPDATE invite_mails SET auto_assign=0 WHERE family_id=? AND email=?', invite.family_id, String(invite.label).toLowerCase());
  }
  function assignFamilyLinks(familyId) {
    return atomic('lookup_assign_links', () => { const assigned = assignLinks(familyId); return { ok: true, assigned }; });
  }
  // A customer who must (re)join a group without a link yet: the move is open with no invite,
  // and the first ready link of the Family is attached when the customer looks up their Gmail.
  function awaitLink(member, to, from) {
    const time = now();
    run("INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,NULL,'','assigned',?,?)", member.id, member.email, member.customer_name, from.id, from.name, from.status, from.note, to.id, to.name, time, time);
  }
  // Cho khách vào: every customer of the old Family, with all their details and member status,
  // moves into the new Family and waits for their own link, handed out on lookup. A record of the
  // same Gmail already in the new Family is replaced by the old Family's record.
  function handOver(fromId, data) {
    const from = activeFamily(fromId); if (!from) fail('Không tìm thấy Family cũ đang hoạt động.', 404);
    const to = activeFamily(data.to_family_id); if (!to || to.id === from.id) fail('Chọn Family mới đang hoạt động.');
    if (to.manager_email !== email(data.expected_manager_email)) fail('Mail chủ Family mới đã thay đổi. Tải lại rồi chọn lại.', 409);
    const members = all('SELECT * FROM members WHERE family_id=? ORDER BY id', from.id);
    if (!members.length) fail(`${from.name} không còn khách để chuyển.`, 409);
    const owner = members.find(m => m.email === to.manager_email); if (owner) fail(`Email ${owner.email} trùng mail chủ ${to.name}.`, 409);
    const source = statusRow(from.id);
    return atomic('lookup_hand_over', () => {
      const time = now(); let replaced = 0;
      for (const member of members) {
        const duplicate = one('SELECT id FROM members WHERE family_id=? AND email=?', to.id, member.email);
        if (duplicate) { run('UPDATE member_moves SET member_id=NULL WHERE member_id=?', duplicate.id); run("DELETE FROM issues WHERE family_id=? AND target_type='member' AND target_id=?", to.id, duplicate.id); run('DELETE FROM members WHERE id=?', duplicate.id); replaced++; }
        run("UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE member_id=? AND state IN ('assigned','opened','failed')", time, member.id);
        run('UPDATE members SET family_id=?,renewal_revision=renewal_revision+1 WHERE id=?', to.id, member.id);
        run("DELETE FROM issues WHERE family_id=? AND target_type='member' AND target_id=?", from.id, member.id);
        if (member.membership_status !== 'invited') awaitLink(member, to, { id: from.id, name: from.name, status: source.status, note: source.note });
      }
      // Ready links of Gen mail in the new Family go to the customers just moved in.
      autoAssign(to.id);
      log(`Cá nhân: cho ${members.length} khách của ${from.name} (${from.manager_email}) vào ${to.name} (${to.manager_email})${replaced ? `, ghi đè ${replaced} hồ sơ trùng Gmail` : ''}: ${members.map(m => m.email).join(', ')}`);
      return { ok: true, moved: members.length, replaced, family_id: to.id, family_name: to.name };
    });
  }
  // Gán mail: which customers the shop sent this link to, by hand (up to 5, optional).
  function recipientList(raw) {
    if (!Array.isArray(raw) || raw.length > 5) fail('Gán tối đa 5 mail cho một link.');
    const seen = new Set(), list = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') fail('Mail gán không hợp lệ.');
      const address = email(entry.email), name = text(entry.name ?? '', 100);
      if (seen.has(address)) fail('Mail ' + address + ' bị lặp.');
      seen.add(address); list.push({ email: address, name });
    }
    return list;
  }
  function saveRecipients(id, data) {
    const invite = one('SELECT * FROM family_invites WHERE id=?', id); if (!invite) fail('Không tìm thấy link mời.', 404);
    const family = activeFamily(invite.family_id); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    if (revision(data.revision) !== invite.revision) fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.', 409);
    if (data.mark_sent !== undefined && typeof data.mark_sent !== 'boolean') fail('Lựa chọn Đã gửi không hợp lệ.');
    const list = recipientList(data.recipients);
    // Marking Đã gửi keeps the web from handing this link to another customer on lookup.
    const mark = data.mark_sent === true && list.length > 0 && !invite.sent_at && !invite.retired_at && inviteHolder(inviteRefs(invite.id)).state === 'ready';
    run('UPDATE family_invites SET recipients=?,sent_at=?,revision=revision+1,updated_at=? WHERE id=?', list.length ? JSON.stringify(list) : '', mark ? now() : invite.sent_at, now(), invite.id);
    log(`Cá nhân: ${list.length ? 'gán ' + list.map(r => r.email).join(', ') + ' cho' : 'bỏ mail gán khỏi'} link mời ${invite.label || '#' + invite.id} của ${family.name}`);
    return { ok: true, recipients: list, marked_sent: mark };
  }
  function markInviteSent(id, data) {
    const invite = one('SELECT * FROM family_invites WHERE id=?', id); if (!invite) fail('Không tìm thấy link mời.', 404);
    const family = activeFamily(invite.family_id); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    if (revision(data.revision) !== invite.revision) fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.', 409);
    if (typeof data.sent !== 'boolean') fail('Thiếu trạng thái đã gửi.');
    if (invite.retired_at) fail('Link của chủ cũ không dùng được nữa.', 409);
    const state = inviteHolder(inviteRefs(invite.id)).state;
    if (data.sent && state !== 'ready') fail(state === 'used' ? 'Link này đã có khách dùng.' : 'Link đang giao cho khách trong lượt chuyển nhóm.', 409);
    run('UPDATE family_invites SET sent_at=?,revision=revision+1,updated_at=? WHERE id=?', data.sent ? now() : '', now(), invite.id);
    log(`Cá nhân: ${data.sent ? 'đánh dấu đã gửi' : 'bỏ đánh dấu đã gửi'} link mời ${invite.label || '#' + invite.id} của ${family.name}`);
    return { ok: true };
  }

  // Fix lỗi drives the status customers see: reporting the owner Gmail marks an active Family
  // "Bị quét"; completing the case (or keeping the mail) puts it back to "Đang hoạt động".
  function issueStatus(familyId, event) {
    const family = activeFamily(familyId); if (!family) return;
    if (event === 'reported') closeReports(family);
    const old = one('SELECT * FROM family_statuses WHERE family_id=?', family.id), current = old?.status || 'active';
    if (event === 'reported' ? current !== 'active' : current === 'active') return;
    const next = event === 'reported' ? 'scanned' : 'active', note = '';
    if (old) run('UPDATE family_statuses SET status=?,note=?,updated_at=?,revision=revision+1 WHERE family_id=?', next, note, now(), family.id);
    else run('INSERT INTO family_statuses(family_id,status,note,updated_at,revision) VALUES (?,?,?,?,1)', family.id, next, note, now());
    log(`Tự động: đặt trạng thái ${family.name} là ${label(next)} ${event === 'reported' ? 'khi báo lỗi mail quản lý' : 'khi hoàn tất Fix lỗi'}`);
  }

  // Đã fix · Đổi sang mail mới on the owner keeps the same Family record: every customer has to
  // accept the new owner's invitation, so they become "Đã mời, chưa vào" and get a fresh link on
  // lookup. Links and Gen mail made before the case was reported belong to the old owner's group:
  // the links are retired (kept, so Lấy link mời never imports them again) and the addresses go.
  // A prepared Family of the new owner (donor) hands over its links and addresses.
  function ownerReplaced(familyId, { since, donorId = null, count = 0 }) {
    const family = activeFamily(familyId); if (!family) return null;
    const time = now();
    const retired = Number(run("UPDATE family_invites SET retired_at=?,revision=revision+1,updated_at=? WHERE family_id=? AND retired_at='' AND created_at<?", time, time, family.id, since).changes);
    run('DELETE FROM invite_mails WHERE family_id=? AND created_at<?', family.id, since);
    if (donorId) { run('UPDATE family_invites SET family_id=?,revision=revision+1,updated_at=? WHERE family_id=?', family.id, time, donorId); run('UPDATE invite_mails SET family_id=? WHERE family_id=?', family.id, donorId); }
    for (const move of all("SELECT mv.id,mv.state FROM member_moves mv JOIN members m ON m.id=mv.member_id WHERE mv.to_family_id=? AND m.family_id=? AND mv.state!='cancelled' AND mv.dismissed_at=''", family.id, family.id)) {
      if (openMoveStates.includes(move.state)) run("UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE id=?", time, move.id);
      else run('UPDATE member_moves SET dismissed_at=?,updated_at=?,revision=revision+1 WHERE id=?', time, time, move.id);
    }
    // Customers keep their member status; each one waits for a link of the new owner's group.
    const status = statusRow(family.id), problem = problemStatuses.includes(status.status);
    const old = { id: null, name: family.name, status: problem ? status.status : 'scanned', note: problem ? status.note : '' };
    const members = all('SELECT * FROM members WHERE family_id=? ORDER BY id', family.id);
    // "Đã mời, chưa vào" customers are handled like a normal Family: they do not wait for a link.
    const waiting = members.filter(member => member.membership_status !== 'invited');
    for (const member of waiting) awaitLink(member, family, old);
    log(`Tự động: ${family.name} đổi chủ sang ${family.manager_email}: ${waiting.length} khách chờ link vào nhóm mới${retired ? `, bỏ ${retired} link của chủ cũ` : ''}`);
    // Gen mail kept here was made after the report, for the new owner's group: its links go to the customers.
    run('UPDATE invite_mails SET auto_assign=2 WHERE family_id=?', family.id);
    const mails = count ? generateInviteMails(family.id, { count }) : null;
    autoAssign(family.id);
    return { waiting: waiting.length, retired, invite_mails: mails };
  }

  // Thông báo cho khách: free text for one Family, shown on top of its customers' lookup page until
  // the shop clears it. Independent of the status note, which Fix lỗi rewrites by itself.
  function saveNotice(familyId, data) {
    const family = activeFamily(familyId); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    // Lỗi ngoại lệ = the notice carries a note and/or a link for customers to copy and/or a guide video.
    const p = noticeParts(data), set = !!(p.text || p.video || p.link || p.link_note), at = set ? now() : '';
    const values = [p.text, at, p.video, p.link, p.link_note];
    const old = one('SELECT * FROM family_statuses WHERE family_id=?', family.id);
    if (old) run('UPDATE family_statuses SET notice=?,notice_at=?,notice_video=?,notice_link=?,notice_link_note=?,revision=revision+1 WHERE family_id=?', ...values, family.id);
    else run("INSERT INTO family_statuses(family_id,status,note,updated_at,revision,notice,notice_at,notice_video,notice_link,notice_link_note) VALUES (?,'active','',?,1,?,?,?,?,?)", family.id, now(), ...values);
    log(`Cá nhân: ${set ? 'đặt' : 'gỡ'} thông báo cho khách ${family.name}${p.video || p.link || p.link_note ? ' (lỗi ngoại lệ' + (p.video ? ', kèm video' : '') + ')' : ''}`);
    return { ok: true, notice: p.text, notice_at: at, notice_video: p.video, notice_link: p.link, notice_link_note: values[4] };
  }
  function saveStatus(familyId, data) {
    const family = activeFamily(familyId); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    if (!familyStatuses.includes(data.status)) fail('Trạng thái nhóm không hợp lệ.');
    const note = text(data.note, 1000), expected = revision(data.revision, 'Thiếu phiên bản trạng thái. Tải lại trang.');
    const old = one('SELECT * FROM family_statuses WHERE family_id=?', family.id);
    if ((old?.revision ?? 0) !== expected) fail('Trạng thái nhóm vừa được sửa ở nơi khác. Tải lại rồi thử lại.', 409);
    if (old) run('UPDATE family_statuses SET status=?,note=?,updated_at=?,revision=revision+1 WHERE family_id=?', data.status, note, now(), family.id);
    else run('INSERT INTO family_statuses(family_id,status,note,updated_at,revision) VALUES (?,?,?,?,1)', family.id, data.status, note, now());
    log(`Cá nhân: đặt trạng thái ${family.name} là ${label(data.status)}`);
    if (problemStatuses.includes(data.status)) closeReports(family);
    return { ok: true };
  }

  // ---- Khách báo mất Premium ----
  // A customer whose group still shows as working can tell the shop; the report shows on the
  // customer page as received, in Fix lỗi for the shop, and on Telegram when it is set up.
  // Once the shop marks the Family as having an incident, its open reports are closed.
  const reportVisibleMs = 3 * 86400000;
  function latestReport(memberId) {
    const row = one('SELECT * FROM customer_reports WHERE member_id=? ORDER BY id DESC LIMIT 1', memberId);
    if (!row || (row.handled_at && Date.now() - Date.parse(row.handled_at) > reportVisibleMs)) return null;
    return { id: row.id, state: row.handled_at ? 'handled' : 'open', reason: row.reason, created_at: row.created_at, handled_at: row.handled_at, handled_note: row.handled_note };
  }
  function closeReports(family) {
    const changed = Number(run("UPDATE customer_reports SET handled_at=?,handled_note='',revision=revision+1 WHERE family_id=? AND handled_at=''", now(), family.id).changes);
    if (changed) log(`Tự động: ghi nhận ${changed} báo lỗi của khách ở ${family.name} khi Family có sự cố`);
  }
  function customerProblem(address, data, origin = '') {
    const member = Number.isSafeInteger(data.member) ? one("SELECT m.*,f.name AS family_name FROM members m JOIN families f ON f.id=m.family_id WHERE m.id=? AND m.email=? AND f.archived_at=''", data.member, address) : null;
    if (!member) fail('Không tìm thấy nhóm này của bạn. Tải lại trang.', 404);
    if (!Object.hasOwn(problemReasons, data.reason)) fail('Chọn lỗi bạn đang gặp.');
    if (problemStatuses.includes(statusRow(member.family_id).status)) fail('Shop đã biết nhóm đang gặp sự cố và đang xử lý. Tải lại trang để xem tiến trình.', 409);
    if (one("SELECT id FROM customer_reports WHERE member_id=? AND handled_at=''", member.id)) fail('Shop đã nhận báo lỗi của bạn và đang kiểm tra.', 409);
    const note = text(data.note, 500);
    run('INSERT INTO customer_reports(member_id,email,family_id,family_name,reason,note,created_at) VALUES (?,?,?,?,?,?,?)', member.id, address, member.family_id, member.family_name, data.reason, note, now());
    const open = one("SELECT COUNT(*) AS n FROM customer_reports WHERE family_id=? AND handled_at=''", member.family_id).n, family = activeFamily(member.family_id);
    log(`Khách ${address} báo ${problemReasons[data.reason]} ở ${member.family_name}${note ? ' · ' + note : ''}`);
    telegramNotify(['🔔 Khách báo mất Premium', `Gmail: ${address}`, `Family: ${member.family_name} (${family.manager_email})`, `Lỗi: ${problemReasons[data.reason]}`, note ? `Ghi chú: ${note}` : '', open > 1 ? `Family này đang có ${open} khách báo lỗi.` : '', origin ? `Mở Fix lỗi: ${origin}/#issues` : ''].filter(Boolean).join('\n'));
    return result(address);
  }
  function handleReport(id, data) {
    const row = one('SELECT * FROM customer_reports WHERE id=?', id); if (!row) fail('Không tìm thấy báo lỗi của khách.', 404);
    if (revision(data.revision) !== row.revision) fail('Báo lỗi vừa được cập nhật. Tải lại rồi thử lại.', 409);
    if (row.handled_at) fail('Báo lỗi này đã được xử lý.', 409);
    const note = text(data.note, 500);
    run('UPDATE customer_reports SET handled_at=?,handled_note=?,revision=revision+1 WHERE id=?', now(), note, row.id);
    log(`Cá nhân: đã xử lý báo lỗi của ${row.email} ở ${row.family_name}${note ? ' · ' + note : ''}`);
    return { ok: true };
  }

  // ---- Thông báo Telegram ----
  // The bot token stays on the server: the admin page only sees whether it is set and where it sends.
  const telegramApi = (process.env.FAMILY_TELEGRAM_API || 'https://api.telegram.org').replace(/\/$/, '');
  const stored = name => one('SELECT value FROM lookup_settings WHERE name=?', name)?.value || '';
  function storeSetting(name, value) {
    if (one('SELECT id FROM lookup_settings WHERE name=?', name)) run('UPDATE lookup_settings SET value=? WHERE name=?', value, name);
    else run('INSERT INTO lookup_settings(name,value) VALUES (?,?)', name, value);
  }
  async function telegramCall(token, method, params = {}) {
    let response;
    try { response = await fetch(`${telegramApi}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(8000) }); }
    catch { fail('Không kết nối được Telegram. Kiểm tra mạng rồi thử lại.', 502); }
    let value = {}; try { value = await response.json(); } catch {}
    if (!value.ok) fail([401, 404].includes(response.status) ? 'Mã bot không đúng. Copy lại mã @BotFather gửi bạn.' : 'Telegram báo lỗi: ' + (value.description || response.status), 502);
    return value.result;
  }
  function telegramState() {
    const enabled = !!(stored('telegram_token') && stored('telegram_chat'));
    return { enabled, bot: enabled ? stored('telegram_bot') : '', chat: enabled ? stored('telegram_chat_title') : '' };
  }
  function telegramNotify(message) {
    const token = stored('telegram_token'), chat = stored('telegram_chat'); if (!token || !chat) return;
    telegramCall(token, 'sendMessage', { chat_id: chat, text: message, disable_web_page_preview: true }).catch(() => console.error('Telegram notification failed.'));
  }
  // Connect: check the token, take the chat of the latest message sent to the bot (/start), send a test.
  async function connectTelegram(data) {
    const token = typeof data.token === 'string' && data.token.trim() ? data.token.trim() : stored('telegram_token');
    if (!/^\d{5,15}:[A-Za-z0-9_-]{30,80}$/.test(token)) fail('Dán mã bot @BotFather gửi bạn, dạng 123456789:AAE…');
    const bot = await telegramCall(token, 'getMe');
    const updates = await telegramCall(token, 'getUpdates', { limit: 100 });
    const chat = [...(Array.isArray(updates) ? updates : [])].reverse().map(u => u.message?.chat || u.my_chat_member?.chat).find(c => c && c.id);
    if (!chat) fail(`Mở Telegram, tìm @${bot.username}, bấm Bắt đầu (Start), rồi bấm lại nút này.`, 409);
    const title = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || String(chat.id);
    await telegramCall(token, 'sendMessage', { chat_id: chat.id, text: `✅ Đã bật thông báo cho ${settings().shop_name || 'trang tra cứu'}. Khi khách báo mất Premium, tin sẽ gửi về đây.` });
    return atomic('telegram_connect', () => {
      storeSetting('telegram_token', token); storeSetting('telegram_chat', String(chat.id)); storeSetting('telegram_bot', String(bot.username || '')); storeSetting('telegram_chat_title', text(title, 100));
      log(`Cá nhân: bật thông báo Telegram qua @${bot.username} tới ${title}`);
      return { ok: true, telegram: telegramState() };
    });
  }
  async function testTelegram() {
    const token = stored('telegram_token'), chat = stored('telegram_chat'); if (!token || !chat) fail('Chưa bật thông báo Telegram.', 409);
    await telegramCall(token, 'sendMessage', { chat_id: chat, text: '🔔 Tin thử: thông báo khách báo lỗi đang hoạt động.' });
    return { ok: true };
  }
  function disconnectTelegram() {
    run("DELETE FROM lookup_settings WHERE name IN ('telegram_token','telegram_chat','telegram_bot','telegram_chat_title')");
    log('Cá nhân: tắt thông báo Telegram');
    return { ok: true, telegram: telegramState() };
  }

  // ---- Sao lưu tự động qua Telegram (0.76.0) ----
  // Once a day, from the hour chosen (Vietnam time), the whole backup goes to the Telegram chat as a file, encrypted with
  // Mật khẩu sao lưu (backup-crypto.js). Only the derived key is kept here. A failed send is tried again after 30 minutes;
  // a send that worked (on its own or with Gửi ngay) is the backup of that day.
  const BACKUP_RETRY = 30 * 60000;
  const vnHour = (date = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(date));
  const backupHour = () => { const h = Number(stored('backup_hour') || 2); return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 2; };
  function backupAutoState() {
    const key = !!stored('backup_key');
    return { enabled: stored('backup_auto') === '1' && key, hour: backupHour(), has_password: key, telegram: telegramState().enabled, runner: 'server',
      last_at: stored('backup_last_at'), last_size: Number(stored('backup_last_size')) || 0, last_error: stored('backup_last_error'), last_error_at: stored('backup_last_error_at') };
  }
  function saveBackupAuto(data) {
    const hour = Number(data?.hour), enabled = data?.enabled === true, password = typeof data?.password === 'string' ? data.password : '';
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) fail('Chọn giờ gửi từ 0 đến 23.');
    if (password && !backupPasswordOk(password)) fail('Mật khẩu sao lưu cần ít nhất 8 ký tự.');
    if (enabled && !password && !stored('backup_key')) fail('Đặt mật khẩu sao lưu trước khi bật.');
    if (enabled && !telegramState().enabled) fail('Bật thông báo Telegram trước (Tra cứu & chuyển nhóm → Thông báo Telegram).', 409);
    const salt = password ? randomBytes(16) : null, key = password ? backupKey(password, salt).toString('base64') : '';
    return atomic('backup_auto', () => {
      if (password) { storeSetting('backup_salt', salt.toString('base64')); storeSetting('backup_key', key); storeSetting('backup_iter', String(BACKUP_ITERATIONS)); }
      storeSetting('backup_auto', enabled ? '1' : '0'); storeSetting('backup_hour', String(hour));
      log(`Cá nhân: ${enabled ? `bật sao lưu tự động qua Telegram (sau ${hour}h mỗi ngày)` : 'tắt sao lưu tự động qua Telegram'}${password ? ', đặt mật khẩu sao lưu mới' : ''}`);
      return { ok: true, backup_auto: backupAutoState() };
    });
  }
  async function telegramUpload(token, chat, name, bytes, caption) {
    const form = new FormData(); form.append('chat_id', chat); form.append('caption', caption); form.append('document', new Blob([bytes], { type: 'application/json' }), name);
    let response;
    try { response = await fetch(`${telegramApi}/bot${token}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(120000) }); }
    catch { fail('Không kết nối được Telegram. Kiểm tra mạng rồi thử lại.', 502); }
    let value = {}; try { value = await response.json(); } catch {}
    if (!value.ok) fail('Telegram báo lỗi: ' + (value.description || response.status), 502);
  }
  let backupRunning = null;
  function sendBackup(manual = false) {
    if (backupRunning) return backupRunning;
    backupRunning = (async () => {
      const token = stored('telegram_token'), chat = stored('telegram_chat'), key = stored('backup_key'), salt = stored('backup_salt'), iterations = Number(stored('backup_iter')) || BACKUP_ITERATIONS;
      if (!token || !chat) fail('Bật thông báo Telegram trước (Tra cứu & chuyển nhóm → Thông báo Telegram).', 409);
      if (!key || !salt) fail('Đặt mật khẩu sao lưu trước.', 409);
      if (typeof backupData !== 'function') fail('Bản này chưa hỗ trợ sao lưu tự động.', 501);
      const at = new Date(); storeSetting('backup_last_try', at.toISOString());
      try {
        const bytes = Buffer.from(JSON.stringify(sealBackup(backupData(), Buffer.from(key, 'base64'), Buffer.from(salt, 'base64'), iterations)));
        const when = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
        const kb = Math.max(1, Math.round(bytes.length / 1024));
        await telegramUpload(token, chat, `sao-luu-${today(at)}.enc.json`, bytes,
          `🗄 Sao lưu ${manual ? 'gửi ngay' : 'tự động'} · ${when} · ${kb.toLocaleString('vi-VN')} KB · đã mã hóa.\nKhôi phục: Sao lưu / Chuyển dữ liệu → chọn file này → nhập mật khẩu sao lưu.`);
        storeSetting('backup_last_day', today(at)); storeSetting('backup_last_at', at.toISOString()); storeSetting('backup_last_size', String(bytes.length)); storeSetting('backup_last_error', ''); storeSetting('backup_last_error_at', '');
        log(`Hệ thống: ${manual ? 'gửi ngay' : 'sao lưu tự động'} file sao lưu mã hóa lên Telegram (${kb.toLocaleString('vi-VN')} KB)`);
        return { ok: true, size: bytes.length, backup_auto: backupAutoState() };
      } catch (error) {
        storeSetting('backup_last_error', String(error?.message || 'Không gửi được.').slice(0, 300)); storeSetting('backup_last_error_at', new Date().toISOString());
        throw error;
      }
    })().finally(() => { backupRunning = null; });
    return backupRunning;
  }
  // Called every few minutes by the server (and by any request on the PHP build): sends when the day's backup is due.
  function backupDue(now = new Date()) {
    if (stored('backup_auto') !== '1' || !stored('backup_key') || !telegramState().enabled || typeof backupData !== 'function') return false;
    if (stored('backup_last_day') === today(now) || vnHour(now) < backupHour()) return false;
    const tried = Date.parse(stored('backup_last_try')); return !(tried && now - tried < BACKUP_RETRY);
  }
  async function backupTick() { if (backupDue() && !backupRunning) { try { await sendBackup(false); } catch { /* kept in backup_last_error, shown on the page */ } } }

  function inviteUrl(value) {
    const url = text(value, 2000); if (!url) fail('Dán link mời vào nhóm.');
    if (!isGoogleInviteUrl(url)) fail('Link mời cần là link https của Google, ví dụ myaccount.google.com hoặc notifications.googleapis.com.');
    return url;
  }
  function saveInvite(familyId, id, data) {
    let old = null;
    if (id) {
      old = one('SELECT * FROM family_invites WHERE id=?', id); if (!old) fail('Không tìm thấy link mời.', 404);
      if (revision(data.revision) !== old.revision) fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.', 409);
      familyId = old.family_id;
    }
    const family = activeFamily(familyId); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    const inviteLabel = text(data.label, 200), url = inviteUrl(data.url), sentOn = calendarDate(data.sent_on || '');
    const duplicate = one('SELECT i.id,f.name FROM family_invites i JOIN families f ON f.id=i.family_id WHERE i.url=? AND i.id!=?', url, id || 0);
    if (duplicate) fail(`Link này đã có trong kho của ${duplicate.name}.`, 409);
    if (old) {
      // Link chưa dùng (Sửa link mời): ticked = not sent and no customer mail noted, so it shows in the
      // Link chưa dùng list; unticked = marked used (Đã dùng). A link held or used by a customer stays as it is.
      let sentAt = old.sent_at, recipients = old.recipients, change = '';
      if (typeof data.unused === 'boolean') {
        const state = inviteHolder(inviteRefs(id)).state, unused = state === 'ready' && !old.sent_at && !old.recipients;
        if (data.unused !== unused) {
          if (old.retired_at || state !== 'ready') fail(state === 'used' ? 'Link này đã có khách dùng.' : 'Link đang giao cho khách. Thu hồi link trước.', 409);
          if (data.unused) { sentAt = ''; recipients = ''; change = ' (đánh dấu chưa dùng)'; } else { sentAt = now(); change = ' (đánh dấu đã dùng)'; }
        }
      }
      run('UPDATE family_invites SET label=?,url=?,sent_on=?,sent_at=?,recipients=?,revision=revision+1,updated_at=? WHERE id=?', inviteLabel, url, sentOn, sentAt, recipients, now(), id);
      log(`Cá nhân: sửa link mời ${inviteLabel || '#' + id} của ${family.name}${old.url !== url ? ' (đổi link mới)' : ''}${change}`);
      return { ok: true, id };
    }
    const result = run('INSERT INTO family_invites(family_id,label,url,sent_on,revision,created_at,updated_at) VALUES (?,?,?,?,0,?,?)', family.id, inviteLabel, url, sentOn, now(), now());
    log(`Cá nhân: thêm link mời ${inviteLabel || '#' + result.lastInsertRowid} cho ${family.name}`);
    return { ok: true, id: Number(result.lastInsertRowid), assigned: autoAssign(family.id) };
  }
  // Xóa nhiều link mời một lần (tick từng link hoặc Chọn tất cả). A link handed to a customer is
  // skipped and reported, as single delete refuses it.
  // familyId null: the ticks of Link chưa dùng on the Tra cứu page, links of any active Family.
  function deleteInvites(familyId, data) {
    const family = familyId == null ? null : activeFamily(familyId); if (familyId != null && !family) fail('Không tìm thấy Family đang hoạt động.', 404);
    const ids = data.ids; if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some(id => !Number.isSafeInteger(id))) fail('Chọn link mời cần xóa.');
    const rows = [...new Set(ids)].map(id => one("SELECT i.*,f.name AS family_name FROM family_invites i JOIN families f ON f.id=i.family_id WHERE i.id=? AND i.retired_at='' AND f.archived_at=''", id)).map(row => row && (!family || row.family_id === family.id) ? row : null);
    if (rows.some(row => !row)) fail('Link mời đã thay đổi. Tải lại trang rồi thử lại.', 409);
    const held = rows.filter(row => inviteHolder(inviteRefs(row.id)).state === 'assigned'), gone = rows.filter(row => !held.includes(row));
    const name = row => row.label || '#' + row.id;
    return atomic('invites_delete', () => {
      for (const row of gone) run('DELETE FROM family_invites WHERE id=?', row.id);
      if (gone.length) log(`Cá nhân: xóa ${gone.length} link mời của ${[...new Set(gone.map(row => row.family_name))].join(', ')}: ${gone.map(name).join(', ')}`);
      return { ok: true, deleted: gone.length, skipped: held.map(name) };
    });
  }
  function deleteInvite(id, data) {
    const old = one('SELECT i.*,f.name AS family_name FROM family_invites i JOIN families f ON f.id=i.family_id WHERE i.id=?', id); if (!old) fail('Không tìm thấy link mời.', 404);
    if (revision(data.revision) !== old.revision) fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.', 409);
    if (inviteHolder(inviteRefs(id)).state === 'assigned') fail('Link đang giao cho khách. Thu hồi link trước khi xóa.', 409);
    run('DELETE FROM family_invites WHERE id=?', id);
    log(`Cá nhân: xóa link mời ${old.label || '#' + id} của ${old.family_name}`);
    return { ok: true };
  }

  function bulkMove(data) {
    const from = activeFamily(data.from_family_id); if (!from) fail('Không tìm thấy Family cũ đang hoạt động.', 404);
    const to = activeFamily(data.to_family_id); if (!to) fail('Chọn Family mới đang hoạt động.');
    if (to.id === from.id) fail('Chọn Family mới khác Family cũ.');
    if (to.manager_email !== email(data.expected_manager_email)) fail('Mail chủ Family mới đã thay đổi. Tải lại rồi chọn lại.', 409);
    const assignments = data.assignments;
    if (!Array.isArray(assignments) || !assignments.length) fail('Chọn ít nhất một khách và một link mời.');
    if (assignments.length > lookupLimits.moves) fail(`Mỗi lần chuyển tối đa ${lookupLimits.moves} khách.`);
    const members = new Set(), invites = new Set(), checked = [];
    for (const item of assignments) {
      if (!item || typeof item !== 'object' || !Number.isSafeInteger(item.member_id) || !Number.isSafeInteger(item.invite_id) || !Number.isInteger(item.revision) || !Number.isInteger(item.invite_revision) || typeof item.expected_email !== 'string') fail('Thông tin chuyển nhóm không hợp lệ. Tải lại rồi thử lại.');
      if (members.has(item.member_id)) fail('Mỗi khách chỉ chọn một lần.');
      if (invites.has(item.invite_id)) fail('Mỗi link mời chỉ giao cho một khách.');
      members.add(item.member_id); invites.add(item.invite_id);
      const member = one('SELECT * FROM members WHERE id=?', item.member_id);
      if (!member || member.family_id !== from.id || member.renewal_revision !== item.revision || member.email !== item.expected_email) fail('Hồ sơ khách đã thay đổi. Đóng hộp thoại, tải lại rồi thử lại.', 409);
      if (member.email === to.manager_email) fail(`Email ${member.email} trùng mail chủ Family mới.`);
      if (one('SELECT id FROM members WHERE family_id=? AND email=?', to.id, member.email)) fail(`Email ${member.email} đã có trong Family mới.`, 409);
      const invite = one('SELECT * FROM family_invites WHERE id=?', item.invite_id);
      if (!invite || invite.family_id !== to.id || invite.revision !== item.invite_revision) fail('Link mời đã thay đổi. Tải lại rồi chọn lại.', 409);
      if (inviteState(invite) !== 'ready') fail(`Link ${invite.label || '#' + invite.id} đã được giao, đã gửi hoặc đã dùng. Chọn link khác.`, 409);
      checked.push({ member, invite });
    }
    const source = statusRow(from.id);
    return atomic('lookup_bulk_move', () => {
      const moved = [];
      for (const { member, invite } of checked) {
        const stamp = now();
        // A customer moved again keeps only the newest move open.
        run("UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE member_id=? AND state IN ('assigned','opened','failed')", stamp, member.id);
        run("UPDATE members SET family_id=?,membership_status='invited',renewal_revision=renewal_revision+1 WHERE id=?", to.id, member.id);
        const removed = Number(run("DELETE FROM issues WHERE family_id=? AND target_type='member' AND target_id=? AND (subject_email=? OR original_email=?)", from.id, member.id, member.email, member.email).changes);
        run('UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?', stamp, invite.id);
        const result = run("INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at,revision) VALUES (?,?,?,?,?,?,?,?,?,?,?,'assigned',?,?,0)", member.id, member.email, member.customer_name, from.id, from.name, source.status, source.note, to.id, to.name, invite.id, invite.label, stamp, stamp);
        moved.push({ member_id: member.id, move_id: Number(result.lastInsertRowid) });
        log(`Cá nhân: chuyển khách ${member.email} từ ${from.name} (${from.manager_email}) sang ${to.name} (${to.manager_email}), giao link ${invite.label || '#' + invite.id}${removed ? ` · xóa ${removed} case lỗi của khách` : ''}`);
      }
      return { ok: true, moved: moved.length, moves: moved, family_id: to.id, family_name: to.name };
    });
  }

  function updateMove(id, data) {
    const move = one('SELECT * FROM member_moves WHERE id=?', id); if (!move) fail('Không tìm thấy lượt chuyển nhóm.', 404);
    if (revision(data.revision) !== move.revision) fail('Lượt chuyển nhóm vừa thay đổi. Tải lại rồi thử lại.', 409);
    const member = move.member_id ? one('SELECT * FROM members WHERE id=?', move.member_id) : null;
    const live = !!member && member.family_id === move.to_family_id, open = openMoveStates.includes(move.state), stamp = now();
    return atomic('lookup_move_update', () => {
      if (data.action === 'joined') {
        if (!live) fail('Khách không còn ở Family mới. Tải lại trang.', 409);
        if (!open) fail('Lượt chuyển này đã xong hoặc đã hủy.', 409);
        run("UPDATE member_moves SET state='joined',joined_at=?,updated_at=?,revision=revision+1 WHERE id=?", stamp, stamp, id);
        run("UPDATE members SET membership_status='active',renewal_revision=renewal_revision+1 WHERE id=?", member.id);
        log(`Cá nhân: ghi nhận ${move.email} đã vào ${move.to_family_name}`);
      } else if (data.action === 'unassign') {
        // The shop checked the link is still unused: it goes back to the pool, the customer waits for a new one.
        if (!open || !live || !move.invite_id) fail('Chỉ trả về kho được link đang giao cho khách.', 409);
        run("UPDATE member_moves SET invite_id=NULL,invite_label='',state='assigned',opened_at='',updated_at=?,revision=revision+1 WHERE id=?", stamp, id);
        run("UPDATE family_invites SET sent_at='',revision=revision+1,updated_at=? WHERE id=?", stamp, move.invite_id);
        stopAutoAssign(move.invite_id);
        log(`Cá nhân: trả link ${move.invite_label || '#' + move.invite_id} của ${move.email} về kho (link chưa ai dùng), khách chờ link mới`);
      } else if (data.action === 'release') {
        if (!open) fail('Chỉ thu hồi được link chưa dùng.', 409);
        run("UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE id=?", stamp, id);
        if (move.invite_id) { run("UPDATE family_invites SET sent_at='',revision=revision+1,updated_at=? WHERE id=?", stamp, move.invite_id); stopAutoAssign(move.invite_id); }
        log(`Cá nhân: thu hồi link ${move.invite_label || ''} của ${move.email}, trả về kho ${move.to_family_name}`);
      } else if (data.action === 'reassign') {
        if (!open || !live) fail('Chỉ đổi link cho khách đang chờ vào Family mới.', 409);
        const invite = Number.isSafeInteger(data.invite_id) ? one('SELECT * FROM family_invites WHERE id=?', data.invite_id) : null;
        if (!invite || invite.family_id !== move.to_family_id || !Number.isInteger(data.invite_revision) || invite.revision !== data.invite_revision) fail('Link mời đã thay đổi. Tải lại rồi chọn lại.', 409);
        if (invite.id === move.invite_id) fail('Chọn link khác link hiện tại.');
        if (inviteState(invite) !== 'ready') fail('Link mời đã được giao, đã gửi hoặc đã dùng. Chọn link khác.', 409);
        if (move.invite_id) run('UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?', stamp, move.invite_id);
        run('UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?', stamp, invite.id);
        run("UPDATE member_moves SET invite_id=?,invite_label=?,state='assigned',report_reason='',report_note='',reported_at='',opened_at='',updated_at=?,revision=revision+1 WHERE id=?", invite.id, invite.label, stamp, id);
        log(`Cá nhân: đổi link của ${move.email} sang ${invite.label || '#' + invite.id}`);
      } else if (data.action === 'dismiss') {
        if (open && live) fail('Khách đang chờ vào nhóm. Ghi nhận đã vào hoặc thu hồi link trước khi ẩn.', 409);
        run('UPDATE member_moves SET dismissed_at=?,updated_at=?,revision=revision+1 WHERE id=?', stamp, stamp, id);
      } else fail('Thao tác chuyển nhóm không hợp lệ.');
      return { ok: true };
    });
  }

  function adminState() {
    const key = salt();
    const refs = all("SELECT mv.id,mv.invite_id,mv.state,mv.email,mv.customer_name,mv.to_family_id,mv.member_id,m.family_id AS member_family_id FROM member_moves mv LEFT JOIN members m ON m.id=mv.member_id WHERE mv.invite_id IS NOT NULL AND mv.state!='cancelled' ORDER BY mv.id");
    const invites = all('SELECT * FROM family_invites ORDER BY family_id,id').map(invite => {
      const holder = inviteHolder(refs.filter(r => r.invite_id === invite.id));
      return { ...invite, expires_on: inviteExpiry(invite.sent_on), holder_state: invite.retired_at ? 'retired' : holder.state === 'ready' && invite.sent_at ? 'sent' : holder.state, holder_move_id: holder.move?.id ?? null, holder_email: holder.move?.email ?? '', holder_name: holder.move?.customer_name ?? '' };
    });
    const moves = all("SELECT mv.*,m.family_id AS member_family_id FROM member_moves mv LEFT JOIN members m ON m.id=mv.member_id WHERE mv.dismissed_at='' ORDER BY mv.id DESC LIMIT 500").map(move => {
      const live = move.member_family_id != null && move.member_family_id === move.to_family_id;
      return { ...move, live, effective_state: openMoveStates.includes(move.state) && !live ? 'stale' : move.state };
    });
    return {
      lookup_supported: true, lookup_settings: settings(),
      family_statuses: all('SELECT family_id,status,note,updated_at,revision,notice,notice_at,notice_video,notice_link,notice_link_note FROM family_statuses'),
      media: all('SELECT id,name,size FROM media WHERE ready=1'),
      message_templates: messageTemplates(),
      amount_presets: amountPresets(),
      invites, moves, lookup_codes: Object.fromEntries(all('SELECT DISTINCT email FROM members').map(r => [r.email, codeFor(r.email, key)])),
      invite_mails: all('SELECT id,family_id,email,created_at,auto_assign FROM invite_mails ORDER BY id'), invite_base_email: inviteMailInbox,
      // Open reports, and the ones handled in the last week for context.
      customer_reports: all("SELECT * FROM customer_reports WHERE handled_at='' OR handled_at>? ORDER BY id DESC LIMIT 300", new Date(Date.now() - 7 * 86400000).toISOString()),
      problem_reasons: problemReasons, telegram: telegramState(), backup_auto: backupAutoState(), todos: todoList(), gen_mails: genMails(), family_followups: followupList(), followup_order: followupOrder()
    };
  }

  // ---- Public lookup (customer) ----
  // A customer of this Family who has not joined yet ("Đã mời, chưa vào" or "Mua mới") gets one
  // ready link of the Family's own pool the first time they look up their Gmail. The link is
  // held for them (never handed to anyone else) and ticked Đã gửi.
  // Only Mua mới takes a link by itself on lookup. "Đã mời, chưa vào" is handled like a customer already
  // in the group (the shop invited them directly): no waiting page and no leftover link.
  const joinable = member => member.membership_status === 'new';
  function allocateJoin(member, status, period, current) {
    // Customers past their expiry date still get a link: they renew, they just have not paid yet.
    if (status.status !== 'active' || member.membership_status === 'invited') return false;
    const pending = one("SELECT * FROM member_moves WHERE member_id=? AND to_family_id=? AND state!='cancelled' AND dismissed_at='' ORDER BY id DESC LIMIT 1", member.id, member.family_id);
    if (pending ? !(openMoveStates.includes(pending.state) && pending.invite_id == null) : !joinable(member)) return false;
    const family = activeFamily(member.family_id); if (!family) return false;
    const invite = all("SELECT * FROM family_invites WHERE family_id=? AND sent_at='' AND retired_at='' ORDER BY CASE WHEN sent_on='' THEN 1 ELSE 0 END,sent_on,id", family.id)
      .find(i => inviteHolder(inviteRefs(i.id)).state === 'ready' && (!i.sent_on || inviteExpiry(i.sent_on) >= current));
    if (!invite) return false;
    const time = now();
    if (pending) run('UPDATE member_moves SET invite_id=?,invite_label=?,updated_at=?,revision=revision+1 WHERE id=?', invite.id, invite.label, time, pending.id);
    else run("INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,NULL,'','active','',?,?,?,?,'assigned',?,?)", member.id, member.email, member.customer_name, family.id, family.name, invite.id, invite.label, time, time);
    run('UPDATE family_invites SET sent_at=?,revision=revision+1,updated_at=? WHERE id=?', time, time, invite.id);
    log(`Tự động: giao link mời ${invite.label || '#' + invite.id} của ${family.name} cho ${member.email} khi khách tra cứu`);
    return true;
  }
  function result(address) {
    const current = today();
    const items = all("SELECT m.*,f.name AS family_name FROM members m JOIN families f ON f.id=m.family_id WHERE m.email=? AND f.archived_at='' ORDER BY m.id", address).map(member => {
      const status = statusRow(member.family_id), period = expiry(member.expires_at, current);
      const allocated = allocateJoin(member, status, period, current);
      const found = one("SELECT * FROM member_moves WHERE member_id=? AND state!='cancelled' AND dismissed_at='' ORDER BY id DESC LIMIT 1", member.id);
      // A "Đã mời, chưa vào" customer sees the Family as usual unless the shop gave them a link.
      const latest = found && member.membership_status === 'invited' && openMoveStates.includes(found.state) && found.invite_id == null ? null : found;
      let move = null;
      if (latest && latest.to_family_id === member.family_id) {
        const open = openMoveStates.includes(latest.state);
        const invite = open && latest.invite_id ? one('SELECT * FROM family_invites WHERE id=?', latest.invite_id) : null;
        // A link shown to its customer is ticked Đã gửi, so it is never handed to someone else.
        if (invite && !invite.sent_at) run('UPDATE family_invites SET sent_at=?,revision=revision+1,updated_at=? WHERE id=?', now(), now(), invite.id);
        const source = latest.from_family_id && activeFamily(latest.from_family_id) ? statusRow(latest.from_family_id) : null;
        move = { id: latest.id, kind: latest.from_family_id == null && latest.from_family_name === '' ? 'join' : 'move', state: latest.state, from_family_name: latest.from_family_name, from_status: source ? source.status : latest.from_status, from_note: source ? source.note : latest.from_note, invite_url: invite ? invite.url : '', invite_expires_on: invite ? inviteExpiry(invite.sent_on) : '', report_reason: latest.report_reason, reported_at: latest.reported_at, opened_at: latest.opened_at, joined_at: latest.joined_at };
      }
      const waiting = !allocated && !move && joinable(member) && status.status === 'active', problem = latestReport(member.id);
      const view = move && openMoveStates.includes(move.state) ? 'move' : problemStatuses.includes(status.status) ? 'incident' : problem?.state === 'open' ? 'reported' : waiting ? 'waiting' : period.expiry_status === 'expired' ? 'expired' : 'normal';
      return { member_ref: member.id, problem, family_name: member.family_name, plan_months: member.plan_months, expires_at: member.expires_at, ...period, membership_status: member.membership_status, status: status.status, status_note: status.note, status_updated_at: status.updated_at, notice: status.notice || '', notice_at: status.notice_at || '', notice_video: videoUrl(status.notice_video), notice_link: status.notice_link || '', notice_link_note: status.notice_link_note || '', view, move };
    });
    return { email: address, today: current, shop: settings(), items };
  }
  function attempt(name) { return one('SELECT * FROM lookup_attempts WHERE name=?', name); }
  function blocked(name, limit) { const row = attempt(name); return !!row && row.window_end > Date.now() && row.count >= limit; }
  function bump(name) {
    const row = attempt(name), time = Date.now();
    if (!row) run('INSERT INTO lookup_attempts(name,window_end,count) VALUES (?,?,1)', name, time + lookupLimits.window);
    else if (row.window_end <= time) run('UPDATE lookup_attempts SET window_end=?,count=1 WHERE name=?', time + lookupLimits.window, name);
    else run('UPDATE lookup_attempts SET count=count+1 WHERE name=?', name);
  }
  function verify(data, ip = '') {
    const time = Date.now();
    run('DELETE FROM lookup_sessions WHERE expires_at<=?', time); run('DELETE FROM lookup_attempts WHERE window_end<=?', time);
    const address = email(data.email), code = normalizeCode(data.code);
    if (!code) fail('Mã tra cứu gồm 6 ký tự chữ và số trong tin nhắn shop gửi bạn.');
    const keys = [['ip:' + String(ip || 'unknown').slice(0, 100), lookupLimits.ip], ['email:' + address, lookupLimits.email]];
    if (keys.some(([name, limit]) => blocked(name, limit))) fail('Bạn đã thử quá nhiều lần. Đợi 15 phút rồi thử lại.', 429);
    const active = one("SELECT m.id FROM members m JOIN families f ON f.id=m.family_id WHERE m.email=? AND f.archived_at='' LIMIT 1", address);
    if (!active || !same(codeFor(address), code)) { for (const [name] of keys) bump(name); fail('Gmail hoặc mã tra cứu không đúng. Kiểm tra lại tin nhắn shop gửi bạn.', 401); }
    run('DELETE FROM lookup_attempts WHERE name=?', 'email:' + address);
    const token = randomBytes(32).toString('hex');
    run('INSERT INTO lookup_sessions(token_hash,email,expires_at) VALUES (?,?,?)', digest(token), address, time + lookupLimits.session);
    return { token, result: result(address) };
  }
  function sessionEmail(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const row = one('SELECT * FROM lookup_sessions WHERE token_hash=?', digest(token));
    return row && row.expires_at > Date.now() ? row.email : null;
  }
  function logout(token) { if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) run('DELETE FROM lookup_sessions WHERE token_hash=?', digest(token)); return { ok: true }; }
  function customerMove(address, data) {
    if (!Number.isSafeInteger(data.move_id)) fail('Thiếu thông tin lượt chuyển nhóm.');
    const move = one('SELECT mv.* FROM member_moves mv JOIN members m ON m.id=mv.member_id WHERE mv.id=? AND m.email=? AND m.family_id=mv.to_family_id', data.move_id, address);
    if (!move) fail('Không tìm thấy lượt chuyển nhóm của bạn. Tải lại trang.', 404);
    return move;
  }
  function customerOpen(address, data) {
    const move = customerMove(address, data);
    if (move.state === 'assigned') {
      run("UPDATE member_moves SET state='opened',opened_at=?,updated_at=?,revision=revision+1 WHERE id=?", now(), now(), move.id);
      log(`Khách ${address} mở link vào ${move.to_family_name}`);
    }
    return { ok: true };
  }
  function customerJoined(address, data) {
    const move = customerMove(address, data);
    if (openMoveStates.includes(move.state)) atomic('lookup_customer_joined', () => {
      run("UPDATE member_moves SET state='joined',joined_at=?,updated_at=?,revision=revision+1 WHERE id=?", now(), now(), move.id);
      run("UPDATE members SET membership_status='active',renewal_revision=renewal_revision+1 WHERE id=?", move.member_id);
      log(`Khách ${address} xác nhận đã vào ${move.to_family_name}`);
    });
    return result(address);
  }
  function customerReport(address, data) {
    const move = customerMove(address, data);
    if (!openMoveStates.includes(move.state)) fail('Lượt chuyển nhóm này đã xong. Tải lại trang.', 409);
    if (!reportReasons.includes(data.reason)) fail('Chọn lỗi Google báo.');
    const note = text(data.note, 500);
    run("UPDATE member_moves SET state='failed',report_reason=?,report_note=?,reported_at=?,updated_at=?,revision=revision+1 WHERE id=?", data.reason, note, now(), now(), move.id);
    log(`Khách ${address} báo không vào được ${move.to_family_name}: ${data.reason}${note ? ' · ' + note : ''}`);
    return result(address);
  }

  // ---- Việc cần làm: personal reminders on Tổng quan, written ahead for a given day ----
  function todoFields(data, partial) {
    const out = {};
    if (!partial || data.text !== undefined) {
      const value = typeof data.text === 'string' ? data.text.replace(/\s+/g, ' ').trim() : null;
      if (value === null) fail('Nội dung việc không hợp lệ.');
      if (!value) fail('Nhập nội dung việc cần làm.');
      if ([...value].length > 300) fail('Nội dung việc tối đa 300 ký tự.');
      out.text = value;
    }
    if (!partial || data.due_on !== undefined) out.due_on = calendarDate(data.due_on ?? '');
    if (data.done !== undefined) { if (typeof data.done !== 'boolean') fail('Trạng thái việc không hợp lệ.'); out.done = data.done; }
    return out;
  }
  function todoList() {
    // Open items, plus those ticked in the last 3 days so today's finished work stays visible.
    return all("SELECT * FROM todos WHERE done_at='' OR done_at>? ORDER BY due_on='' ,due_on,id LIMIT 500", new Date(Date.now() - 3 * 86400000).toISOString());
  }
  function saveTodo(id, data) {
    const fields = todoFields(data || {}, id !== null), stamp = now();
    if (id === null) {
      if (one("SELECT COUNT(*) AS n FROM todos WHERE done_at=''").n >= 500) fail('Danh sách đã có 500 việc chưa xong. Xóa bớt việc cũ trước.');
      const created = run('INSERT INTO todos(text,due_on,done_at,created_at,updated_at) VALUES (?,?,?,?,?)', fields.text, fields.due_on, fields.done ? stamp : '', stamp, stamp);
      return one('SELECT * FROM todos WHERE id=?', Number(created.lastInsertRowid));
    }
    const row = one('SELECT * FROM todos WHERE id=?', id); if (!row) fail('Không tìm thấy việc này.', 404);
    const next = { text: fields.text ?? row.text, due_on: fields.due_on ?? row.due_on, done_at: fields.done === undefined ? row.done_at : fields.done ? (row.done_at || stamp) : '' };
    run('UPDATE todos SET text=?,due_on=?,done_at=?,updated_at=? WHERE id=?', next.text, next.due_on, next.done_at, stamp, id);
    return one('SELECT * FROM todos WHERE id=?', id);
  }
  function deleteTodo(id) {
    if (!Number(run('DELETE FROM todos WHERE id=?', id).changes)) fail('Không tìm thấy việc này.', 404);
    return { ok: true };
  }

  // Family cần xử lý (Tổng quan): a Family is due one month after its ngày trial (familyDue).
  // Hold: it leaves the list until 3 days after its due date (holdUntil) and comes back tagged Đã hold, with only Gia hạn
  // and Đổi Family. Held on or after that day, it stays in today's list, tagged Đã hold.
  // Gia hạn: ngày trial becomes the day picked (the time picked, default now, is kept here) and the Family's
  // Ghi chú says when, on its first line (familyRenewalNote).
  // Đổi Family: a new owner Gmail as in Fix lỗi → Đổi sang mail mới, ngày trial = the day picked; the shop types
  // the new owner's Kho details later. A Family named after the old Gmail takes the new one in its name. Rows stay for the time shown on the Family and in the list.
  const dmy = day => day ? day.split('-').reverse().join('/') : '';
  const hm = at => at.slice(11, 16) + ' ' + dmy(at.slice(0, 10));
  function followupList() {
    return all('SELECT id,family_id,due_on,action,until_on,acted_at,note,created_at,hidden_at FROM family_followups WHERE created_at>? ORDER BY id DESC LIMIT 2000', new Date(Date.now() - 200 * 86400000).toISOString());
  }
  // The time picked in the dialog, Vietnam time as the field sends it ("2026-12-04T10:13"); not after today.
  function followupMoment(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value)) fail('Nhập thời gian hợp lệ.');
    const day = calendarDate(value.slice(0, 10));
    if (day > today()) fail('Thời gian không được sau hôm nay.');
    return { day, at: value };
  }
  function followupFamily(id, data) {
    const family = activeFamily(id); if (!family) fail('Không tìm thấy Family đang hoạt động.', 404);
    if (!data || typeof data !== 'object' || data.expected_trial_date !== family.trial_date) fail('Ngày trial của Family đã thay đổi. Tải lại trang rồi thử lại.', 409);
    return family;
  }
  function holdFamily(data) {
    const family = followupFamily(Number(data?.family_id), data), due = familyDue(family.trial_date), current = today();
    if (!due || due > current) fail('Family chưa đến hạn.', 409);
    if (one("SELECT id FROM family_followups WHERE family_id=? AND due_on=? AND action='hold'", family.id, due)) fail('Family này đã hold cho lần đến hạn này.', 409);
    const until = holdUntil(due), time = now();
    run("INSERT INTO family_followups(family_id,due_on,action,until_on,acted_at,note,created_at) VALUES (?,?,'hold',?,?,'',?)", family.id, due, until, time, time);
    log(`Cá nhân: hold ${family.name} (đến hạn ${dmy(due)}), hiện lại ngày ${dmy(until)}`);
    return { ok: true, due_on: due, until_on: until };
  }
  // Kéo thả (0.48.0): the shop's own order of Family cần xử lý, one row 'followup_order' in lookup_settings: Family
  // ids, the last arranged first. Each list shows the Families placed here first, in this order, then the others by due
  // date (familyFollowups in domain.js). The order sent is one list as it is now; reset ("Xếp theo ngày đến hạn", with
  // the Families shown) forgets the whole order. Only active Families are kept, at most 150 (the PHP row holds 1000
  // characters).
  function followupOrder() {
    const row = one("SELECT value FROM lookup_settings WHERE name='followup_order'");
    return row ? String(row.value).split(',').map(Number).filter(id => Number.isSafeInteger(id) && id > 0) : [];
  }
  function orderFollowups(data) {
    const ids = data?.order, reset = data?.reset ?? false;
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length || typeof reset !== 'boolean') fail('Thứ tự Family không hợp lệ.');
    const active = new Set(all("SELECT id FROM families WHERE archived_at=''").map(row => row.id));
    if (ids.some(id => !active.has(id))) fail('Danh sách Family đã thay đổi. Tải lại trang rồi sắp xếp lại.', 409);
    const placed = new Set(ids), rest = followupOrder().filter(id => !placed.has(id) && active.has(id));
    const next = reset ? [] : [...ids, ...rest].slice(0, 150); while (next.join(',').length > 1000) next.pop();
    run("DELETE FROM lookup_settings WHERE name='followup_order'");
    if (next.length) run("INSERT INTO lookup_settings(name,value) VALUES ('followup_order',?)", next.join(','));
    log(reset ? `Cá nhân: xếp ${ids.length} Family cần xử lý về thứ tự ngày đến hạn` : `Cá nhân: sắp xếp ${ids.length} Family cần xử lý`);
    return { ok: true, order: next };
  }
  // Thống kê → Family đã xử lý (0.50.0): Xóa takes a Gia hạn / Đổi Family off that list. The row stays: its time is
  // still the "lúc 21:07" of the Family's ngày trial (Family page, Family cần xử lý next month).
  function hideHandled(id) {
    const row = one("SELECT x.id,x.action,x.acted_at,x.note,f.name FROM family_followups x JOIN families f ON f.id=x.family_id WHERE x.id=? AND x.action IN ('renew','switch') AND x.hidden_at=''", id);
    if (!row) fail('Không tìm thấy case đã xử lý này. Tải lại trang rồi thử lại.', 404);
    run('UPDATE family_followups SET hidden_at=? WHERE id=?', now(), row.id);
    log(`Cá nhân: xóa khỏi Family đã xử lý: ${row.name} (${row.action === 'renew' ? 'gia hạn' : `đổi ${row.note}`} lúc ${hm(row.acted_at)} ${dmy(row.acted_at.slice(0, 10))})`);
    return { ok: true, id: row.id };
  }
  function unholdFamily(id) {
    const row = one("SELECT x.id,f.name FROM family_followups x JOIN families f ON f.id=x.family_id WHERE x.id=? AND x.action='hold'", id); if (!row) fail('Không tìm thấy lượt hold này.', 404);
    run('DELETE FROM family_followups WHERE id=?', row.id); log(`Cá nhân: bỏ hold ${row.name}`);
    return { ok: true };
  }
  function renewFamily(id, data) {
    const family = followupFamily(id, data), { day, at } = followupMoment(data.at), note = familyRenewalNote(family.note, at);
    run('UPDATE families SET trial_date=?,note=? WHERE id=?', day, note, family.id);
    run("INSERT INTO family_followups(family_id,due_on,action,until_on,acted_at,note,created_at) VALUES (?,?,'renew','',?,'',?)", family.id, familyDue(family.trial_date), at, now());
    log(`Cá nhân: gia hạn ${family.name} lúc ${hm(at)}, ngày trial ${family.trial_date ? dmy(family.trial_date) + ' → ' : ''}${dmy(day)}`);
    return { ok: true, trial_date: day, due_on: familyDue(day), note };
  }
  function switchFamily(id, data) {
    const family = followupFamily(id, data);
    if (data.expected_manager_email !== family.manager_email) fail('Mail chủ Family đã thay đổi. Tải lại trang rồi thử lại.', 409);
    requireNoOpenIssue(family.id);
    const replacement = email(data.replacement_email); if (replacement === family.manager_email) fail('Mail mới cần khác mail hiện tại.');
    const { day, at } = followupMoment(data.at), time = now();
    if (!replaceManager) fail('Chưa hỗ trợ đổi mail chủ.', 501);
    const done = replaceManager(family, replacement, { now: time, since: time, inviteCount: data.invite_count ?? 0, trial: day });
    run("INSERT INTO family_followups(family_id,due_on,action,until_on,acted_at,note,created_at) VALUES (?,?,'switch','',?,?,?)", family.id, familyDue(family.trial_date), at, `${family.manager_email} → ${replacement}`, time);
    log(`Cá nhân: đổi ${family.name} từ ${family.manager_email} sang ${replacement} lúc ${hm(at)}, ngày trial ${dmy(day)}${done.name !== family.name ? `, tên Family thành ${done.name}` : ''}${done.reused ? ' (nhận thông tin Kho đã chuẩn bị của mail mới)' : ''}`);
    const handover = done.handover || { waiting: 0, retired: 0 };
    return { ok: true, trial_date: day, reused: done.reused, name: done.name, waiting_customers: handover.waiting, retired_links: handover.retired, ...(handover.invite_mails ? { invite_mails: handover.invite_mails } : {}) };
  }

  return { mediaStart, mediaChunk, mediaFinish, mediaFile, deleteInvites, saveNotice, saveMessageTemplates, saveAmountPresets, setHolder, autoAssign, assignFamilyLinks, saveRecipients, todoList, saveTodo, deleteTodo, followupList, holdFamily, unholdFamily, hideHandled, orderFollowups, renewFamily, switchFamily, adminState, settings, saveSettings, rotateCode, generateInviteMails, deleteInviteMails, generateGenMails, saveGenMailNote, deleteGenMail, markInviteSent, handOver, issueStatus, ownerReplaced, saveStatus, customerProblem, handleReport, connectTelegram, testTelegram, disconnectTelegram, saveBackupAuto, sendBackup, backupTick, backupDue, saveInvite, deleteInvite, bulkMove, updateMove, result, verify, sessionEmail, logout, customerOpen, customerJoined, customerReport };
}

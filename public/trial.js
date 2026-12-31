// Tiện ích → Nháp trial: a scratch sheet for trial accounts (Gmail, mật khẩu, mail khôi phục, 2FA…).
// Paste lines or import a .txt file: each line is split into the right columns and every 2FA key shows
// its live code. Flows, chosen first: Bên tôi (the shop's own trials), Làm cho người khác (done for others)
// and any flow added with + Thêm luồng, each with its own sheet and daily statistics. Since 0.38.0 everything
// lives in the Kho, encrypted with the Kho key (trial-store.js): the computer and the phone see the same data once
// the Kho is open (same password as Kho tài khoản), and backups carry it encrypted. Before, it stayed in one browser.
import { trialDoc, trialWrite, trialFlowDoc, trialRows, trialArchiveRows, trialStatus, trialMessage, trialOnChange, trialCheck, trialUnlock, trialLock,
  trialTouch, trialExpires, trialKeep, trialLogDiff, TRIAL_LOG, TRIAL_LOG_OLD, TRIAL_LOG_RECENT, TRIAL_LOG_MAX, TRIAL_LOG_CHARS, TRIAL_REPORTS, TRIAL_REPORTS_MAX, trialReportAdd, trialKhoOpen, trialKhoConfigured, trialPending, trialLegacy, trialLegacyCount, trialToKho, TRIAL_MAX_EXTRAS, TRIAL_NOTE_MAX, TRIAL_ARCHIVE_MAX, TRIAL_DOC_MAX } from './trial-store.js';
export const TRIAL_FLOWS = { mine: { name: 'Bên tôi', hint: 'Tài khoản trial tôi tự làm cho mình.' }, others: { name: 'Làm cho người khác', hint: 'Tài khoản người khác gửi nhờ làm.' } , kept: { name: 'Lưu trữ', hint: 'Mail chủ cũ sau Đổi Family ở Family cần xử lý, đủ thông tin để dùng lại; mỗi mail giữ 45 ngày rồi tự mất (bấm ∞ để giữ mãi, Khôi phục để đưa lên đầu).' } };
// Lưu trữ (0.51.0): a built-in flow the server fills itself: Đổi Family keeps the old owner's Gmail, password, 2FA,
// mail khôi phục and Note there (vault.js keepOldOwner). Each row counts down 45 days from kept_at (HẾT HẠN), then
// leaves for good. Khôi phục (0.53.1) keeps it here, marked Đã khôi phục at the top of the list; its 45 days go on.
// Gia hạn puts nothing here.
export const TRIAL_KEPT_FLOW = 'kept', TRIAL_KEEP_DAYS = 45;
export function trialKeptLeft(row, today = trialDay(new Date().toISOString())) {
  const since = trialDay(row.kept_at || ''); if (!since || !today) return TRIAL_KEEP_DAYS;
  return TRIAL_KEEP_DAYS - Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(since + 'T12:00:00Z')) / 86400000);
}
// The rows still kept (a row without kept_at, pasted or from an older device, starts its 45 days now).
export function trialKeptRows(rows, now = new Date().toISOString()) {
  const today = trialDay(now); let changed = false;
  const live = rows.map(row => { if (row.kept_at) return row; changed = true; return { ...row, kept_at: now }; }).filter(row => row.forever || trialKeptLeft(row, today) > 0 || !(changed = true));
  return { rows: live, changed };
}
const NAME_MAX = 40, HINT_MAX = 120;
const LOCKED_SAVE = 'Nháp trial đã khóa nên chưa lưu được. Mở khóa rồi làm lại.';
// Flows added with + Thêm luồng: key c + base-36 time (never "flows" or "archive", the other storage keys).
export const TRIAL_CUSTOM_MAX = 20;
const CUSTOM_KEY = /^c[a-z0-9]{6,20}$/;
// Saved as { mine: {name, hint}, others: {...}, c…: {name, hint, custom: true, at} } in the "flows" document; nokeep: true
// (0.54.0, Không lưu data) means what is deleted there is gone for good: no Mail trial lưu trữ, no Log; nolock: true
// (0.55.0, Không khoá luồng) keeps the flow open past the hour while it is on screen (see trialKeep).
// (0.34.0 saved only renamed built-in flows, in the same shape).
function savedNames() { const data = trialDoc('flows')?.flows; return data && typeof data === 'object' && !Array.isArray(data) ? { ...data } : {}; }
function saveNames(saved) { if (!save('flows', { ...(trialDoc('flows') || {}), flows: saved })) throw Error(LOCKED_SAVE); }
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
// The two built-in flows first (renamable; an empty name goes back to the original), then added flows in the order made.
// No prototype: a key from the address bar such as "constructor" is not a flow.
export function trialFlowsFrom(saved) {
  const flows = Object.create(null);
  for (const [key, base] of Object.entries(TRIAL_FLOWS)) {
    const own = saved?.[key] && typeof saved[key] === 'object' ? saved[key] : {};
    flows[key] = { name: clean(own.name, NAME_MAX) || base.name, hint: typeof own.hint === 'string' ? clean(own.hint, HINT_MAX) : base.hint, custom: false, nokeep: key !== 'kept' && own.nokeep === true, nolock: own.nolock === true, nodim: own.nodim === true };
  }
  Object.entries(saved || {}).filter(([key, f]) => CUSTOM_KEY.test(key) && f?.custom === true && clean(f.name, NAME_MAX))
    .sort((a, b) => (Number(a[1].at) || 0) - (Number(b[1].at) || 0) || (a[0] < b[0] ? -1 : 1)).slice(0, TRIAL_CUSTOM_MAX)
    .forEach(([key, f]) => { flows[key] = { name: clean(f.name, NAME_MAX), hint: clean(f.hint, HINT_MAX), custom: true, nokeep: f.nokeep === true, nolock: f.nolock === true, nodim: f.nodim === true }; });
  return flows;
}
export const trialFlows = () => trialFlowsFrom(savedNames());
export const trialFlowName = key => trialFlows()[key]?.name || '';
// File names: "Làm cho người khác" → lam-cho-nguoi-khac.
export const trialSlug = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const pencil = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/></svg>';
const trash = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4.8h6V7"/><path d="M6.5 7l1 12.2h9l1-12.2"/><path d="M10 11v5M14 11v5"/></svg>';
const renameButton = (key, name) => `<button type="button" class="trial-rename" data-trial-rename="${key}" title="Sửa luồng (tên, mô tả, Không lưu data)" aria-label="Đổi tên luồng ${escape(name)}">${pencil}</button>`;
const removeButton = (key, name) => `<button type="button" class="trial-rename trial-remove-flow" data-trial-remove-flow="${key}" title="Xóa luồng" aria-label="Xóa luồng ${escape(name)}">${trash}</button>`;
const flowFields = (ctx, name, hint, base, nokeep = false, key = '') => ctx.input('name', 'Tên luồng', 'text', name, !base, `maxlength="${NAME_MAX}" autocomplete="off" placeholder="${escape(base?.name || 'Ví dụ: Làm cho CTV')}"`)
  + ctx.input('hint', 'Mô tả ngắn (không bắt buộc)', 'text', hint, false, `maxlength="${HINT_MAX}" autocomplete="off"${base ? ` placeholder="${escape(base.hint)}"` : ''}`)
  + (key === TRIAL_KEPT_FLOW ? '' : `<div class="form-field trial-nokeep-field"><label class="check-label"><input type="checkbox" role="switch" name="nokeep"${nokeep ? ' checked' : ''}> Không lưu data</label><p class="subtext">Bật thì mail xóa ở luồng này, Xóa nháp hay xóa cả luồng đều <strong>xóa hẳn</strong>: không vào Mail trial lưu trữ, không ghi vào Log. Chỉ Ctrl+Z (khi trang còn mở) lấy lại được.</p></div>`);
// Không lưu data (0.54.0): nothing deleted in that flow is kept anywhere.
const noKeep = flow => !!trialFlows()[flow]?.nokeep;
const goneTo = flow => noKeep(flow) ? '<strong>bị xóa hẳn</strong> (luồng Không lưu data, không lưu lại)' : 'chuyển vào <strong>Khách lưu trữ → Mail trial lưu trữ</strong> (khôi phục được)';
const goneToast = flow => noKeep(flow) ? ', đã xóa hẳn (luồng Không lưu data).' : ', nằm trong Mail trial lưu trữ.';
function sameName(flows, name, except = '') { const n = name.toLowerCase(); return Object.entries(flows).some(([key, f]) => key !== except && f.name.toLowerCase() === n); }
function renameFlow(ctx, key, after) {
  const flow = trialFlows()[key], base = TRIAL_FLOWS[key]; if (!flow) return;
  ctx.modal('Sửa luồng', flowFields(ctx, flow.name, flow.hint, base, flow.nokeep, key)
    + `<p class="subtext">${base ? 'Để trống tên là quay về tên gốc. ' : ''}Đổi tên không ảnh hưởng tài khoản và thống kê trong luồng.</p>`, async data => {
    const saved = savedNames(), name = clean(data.name, NAME_MAX), hint = clean(data.hint, HINT_MAX);
    if (!name && !base) throw Error('Nhập tên luồng.');
    if (sameName(trialFlows(), name || base.name, key)) throw Error('Đã có luồng tên này.');
    const nokeep = key !== TRIAL_KEPT_FLOW && !!data.nokeep;
    const own = saved[key] && typeof saved[key] === 'object' ? saved[key] : {};
    saved[key] = base ? { ...own, name, hint, nokeep } : { ...own, name, hint, custom: true, nokeep };
    saveNames(saved); after(); ctx.toast(nokeep === flow.nokeep ? 'Đã đổi tên luồng.' : nokeep ? 'Đã lưu: luồng này Không lưu data.' : 'Đã lưu: luồng này lưu data như thường.');
  }, 'Lưu tên');
}
// + Thêm luồng: a new flow with its own sheet and statistics; it opens right away.
function addFlow(ctx) {
  const flows = trialFlows();
  if (Object.values(flows).filter(f => f.custom).length >= TRIAL_CUSTOM_MAX) { ctx.toast(`Đã có ${TRIAL_CUSTOM_MAX} luồng tự thêm (tối đa). Xóa bớt luồng không dùng rồi thêm lại.`, 7000); return; }
  ctx.modal('Thêm luồng', flowFields(ctx, '', '', null, false, 'new') + '<p class="subtext">Luồng mới có bảng và thống kê theo ngày riêng; chuyển tài khoản qua lại với các luồng khác được.</p>', async data => {
    const name = clean(data.name, NAME_MAX), hint = clean(data.hint, HINT_MAX), saved = savedNames();
    if (!name) throw Error('Nhập tên luồng.');
    if (sameName(trialFlows(), name)) throw Error('Đã có luồng tên này.');
    let key; do key = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4); while (saved[key] || trialDoc(trialFlowDoc(key)));
    saved[key] = { name, hint, custom: true, at: Date.now(), nokeep: !!data.nokeep }; saveNames(saved);
    ctx.toast(`Đã thêm luồng «${name}».`);
    return { route: 'trial/' + key };
  }, 'Thêm luồng');
}
// Xóa luồng (added flows only): its accounts, sheet and statistics alike, go to Mail trial lưu trữ first.
function removeFlow(ctx, key, after) {
  const flow = trialFlows()[key]; if (!flow?.custom) return;
  const count = readRows(key).length, main = trialFlows().mine.name;
  ctx.modal('Xóa luồng?', `<p><strong>${escape(flow.name)}</strong></p><p>${count ? `${count} tài khoản của luồng (trong bảng và thống kê) ${flow.nokeep ? '<strong>bị xóa hẳn</strong> (luồng Không lưu data, không lưu lại).' : `chuyển vào <strong>Khách lưu trữ → Mail trial lưu trữ</strong>; khôi phục sẽ về luồng «${escape(main)}».`}` : 'Luồng đang trống.'}</p>`, async () => {
    const rows = active?.flow === key ? active.rows : readRows(key);
    label(`xóa luồng «${flow.name}»`);
    if (rows.length && !archiveList(key, rows)) throw Error(LOCKED_SAVE);
    if (active?.flow === key) unmountTrial();
    // Archive, list and sheet change together: one save, all or nothing.
    const saved = savedNames(); delete saved[key]; saveNames(saved); save(trialFlowDoc(key), null);
    ctx.toast(`Đã xóa luồng «${flow.name}».`, 5000);
    return after();
  }, 'Xóa luồng');
}
export const TRIAL_MAX_ROWS = 3000;
const MAX_FILE = 2 * 1024 * 1024, PERIOD = 30, MAX_EXTRAS = TRIAL_MAX_EXTRAS, NOTE_MAX = TRIAL_NOTE_MAX;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Reading pasted lines ----------
const EMAIL = /^[^\s@|;,"'<>()[\]]+@[^\s@|;,"'<>()[\]]+\.[a-z]{2,}$/i;
const GROUP = /^[a-z2-7]{4}$/i, TAIL = /^[a-z2-7]{1,3}$/i, INDEX = /^#?\d{1,6}[.)]?$/;
// A Base32 2FA key (spaces and dashes allowed) as compact upper case, or '' when it is not one.
export function secretKey(text) {
  const compact = String(text ?? '').replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  return /^[A-Z2-7]{16,128}$/.test(compact) ? compact : '';
}
// Cảnh báo khóa 2FA (0.58.0): a key with a wrong character, or one too many or too few (its last letter then carries
// bits that a real key never has), gives codes that never work: say so before it is sent. '' when it looks right.
export function trialKeyIssue(text) {
  const compact = String(text ?? '').replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  if (!compact) return '';
  const odd = [...new Set(compact.match(/[^A-Z2-7]/g) || [])];
  if (odd.length) return `Khóa 2FA có ký tự không hợp lệ: ${odd.slice(0, 6).join(' ')} (chỉ có chữ A–Z và số 2–7).`;
  if (compact.length < 16) return `Khóa 2FA quá ngắn (${compact.length} ký tự; khóa Google có 32).`;
  const left = compact.length * 5 % 8, last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(compact.at(-1));
  if ([1, 3, 6].includes(compact.length % 8) || (left && (last & ((1 << left) - 1))))
    return `Khóa 2FA có vẻ thiếu hoặc thừa ký tự (${compact.length} ký tự; khóa Google có 32).`;
  return '';
}
// A text in Thông tin thêm that is nearly a 2FA key (groups of letters with a 0, 1, 8 or 9 typed in).
export function trialKeyTypo(text) {
  const raw = String(text ?? '').trim(), compact = raw.replace(/[\s-]/g, '');
  if (!/^[a-z0-9]{16,128}$/i.test(compact) || /@/.test(raw) || !/[0189]/.test(compact) || /^\d+$/.test(compact)) return '';
  if (!(/\s/.test(raw) || /^[a-z2-7]*[0189][a-z2-7]*$/i.test(compact)) || (compact.match(/[0189]/g) || []).length > 3) return '';
  return trialKeyIssue(compact);
}
const isGrouped = text => { const parts = String(text).trim().split(/\s+/); return parts.length >= 4 && parts.every(p => /^[a-z2-7]{1,8}$/i.test(p)) && !!secretKey(text); };
function otpauthKey(text) {
  if (!/^otpauth:\/\/totp\//i.test(text)) return '';
  try { return secretKey(new URL(text).searchParams.get('secret') || ''); } catch { return ''; }
}
// Google shows a key as 8 groups of 4 ("ggrk d3av cynm 5y7c jo4r fojw ppnn ieun"): put the groups back
// together. Lines mix spaces and tabs, so they are split on both first.
function joinGroups(parts) {
  const out = [];
  for (let i = 0; i < parts.length;) {
    let j = i; while (j < parts.length && GROUP.test(parts[j])) j++;
    if (j - i < 4) { const end = Math.max(j, i + 1); out.push(...parts.slice(i, end)); i = end; continue; }
    if (j < parts.length && TAIL.test(parts[j])) j++; // a shorter last group
    let run = parts.slice(i, j);
    const before = out[out.length - 1] || '', slot = out.length >= 1 && EMAIL.test(out[out.length - 1]);
    // 9 groups right after the Gmail: the first one is a 4-letter password.
    if (run.length === 9 && slot) { out.push(run[0]); run = run.slice(1); }
    // 7 groups and the password ends in 4 key letters: the separator was lost, give the group back.
    else if (run.length === 7 && out.length >= 2 && EMAIL.test(out[out.length - 2]) && !EMAIL.test(before) && before.length > 4 && /[a-z2-7]{4}$/i.test(before)) {
      out[out.length - 1] = before.slice(0, -4); run = [before.slice(-4), ...run];
    }
    out.push(run.join(' ')); i = j;
  }
  return out;
}
function fieldsOf(line) {
  if (line.includes('|')) return line.split('|').map(s => s.trim());
  if (line.includes(';')) return line.split(';').map(s => s.trim());
  if (!line.includes('\t') && line.includes(',') && EMAIL.test(line.split(',')[0].trim())) return line.split(',').map(s => s.trim());
  if (!/\s/.test(line) && line.includes(':') && EMAIL.test(line.split(':')[0])) return line.split(':');
  return joinGroups(line.split(/\s+/));
}
// One account per line, in any order of Gmail, mật khẩu, mail khôi phục, 2FA and other fields:
// the first address is the Gmail, the next one the recovery mail, the first other field the password,
// a Base32 key (grouped or not, or an otpauth:// link) the 2FA, and everything else goes to Khác.
export function parseTrialLine(line) {
  const row = { email: '', password: '', recovery: '', secret: '', extras: [] };
  for (const value of fieldsOf(line)) {
    if (!value) continue;
    if (EMAIL.test(value)) { if (!row.email) row.email = value; else if (!row.recovery) row.recovery = value; else row.extras.push(value); continue; }
    if (!row.email) { if (!INDEX.test(value)) row.extras.push(value); continue; }
    const key = otpauthKey(value);
    if (key) { if (!row.secret) row.secret = key; else row.extras.push(value); continue; }
    const grouped = isGrouped(value);
    if (!row.password && !grouped) { row.password = value; continue; }
    if (!row.secret && (grouped || secretKey(value))) { row.secret = value.replace(/\s+/g, ' '); continue; }
    row.extras.push(value);
  }
  if (row.extras.length > MAX_EXTRAS) row.extras = [...row.extras.slice(0, MAX_EXTRAS - 1), row.extras.slice(MAX_EXTRAS - 1).join(' ')];
  return row.email ? row : null;
}
const cleanLine = raw => raw.replace(/[   ]/g, ' ').replace(/[​-‍﻿]/g, '').trim();
export function parseTrialText(text) {
  const rows = []; let skipped = 0;
  for (const raw of String(text ?? '').split(/\r\n|\r|\n/)) {
    const line = cleanLine(raw);
    if (!line) continue;
    const row = parseTrialLine(line);
    if (row) rows.push(row); else skipped++;
  }
  return { rows, skipped };
}
// What a text would add to a sheet that has these rows (0.43.0): the new rows, and every line left out with why —
// no-email (no Gmail on the line), sheet / stats (the Gmail is already in the sheet, or in Thống kê with a ✓/✗),
// repeat (twice in the text) or over (past TRIAL_MAX_ROWS). Used by the preview and by adding itself.
export function trialImportPlan(text, existing = [], max = TRIAL_MAX_ROWS) {
  const known = new Map(existing.map(r => [String(r.email).toLowerCase(), r])), taken = new Set(), add = [], skip = [];
  let count = existing.length;
  for (const raw of String(text ?? '').split(/\r\n|\r|\n/)) {
    const line = cleanLine(raw); if (!line) continue;
    const row = parseTrialLine(line);
    if (!row) { skip.push({ line, email: '', reason: 'no-email' }); continue; }
    const key = row.email.toLowerCase(), old = known.get(key);
    if (old) skip.push({ line, email: row.email, reason: old.status ? 'stats' : 'sheet', status: old.status || '', status_at: old.status_at || '' });
    else if (taken.has(key)) skip.push({ line, email: row.email, reason: 'repeat' });
    else if (count >= max) skip.push({ line, email: row.email, reason: 'over' });
    else { taken.add(key); add.push(row); count++; }
  }
  return { add, skip };
}

// ---------- Live 2FA codes (TOTP, SHA-1, 30 seconds, 6 digits) ----------
// Plain JavaScript, so codes also work where the browser has no Web Crypto (http on a local network).
function sha1(bytes) {
  const total = Math.ceil((bytes.length + 9) / 64) * 64, data = new Uint8Array(total), view = new DataView(data.buffer);
  data.set(bytes); data[bytes.length] = 0x80;
  view.setUint32(total - 8, Math.floor(bytes.length / 0x20000000)); view.setUint32(total - 4, (bytes.length * 8) >>> 0);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20), result = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((h, i) => result.setUint32(i * 4, h));
  return out;
}
function hmacSha1(key, message) {
  if (key.length > 64) key = sha1(key);
  const inner = new Uint8Array(64 + message.length), outer = new Uint8Array(84);
  for (let i = 0; i < 64; i++) { inner[i] = (key[i] || 0) ^ 0x36; outer[i] = (key[i] || 0) ^ 0x5c; }
  inner.set(message, 64); outer.set(sha1(inner), 64);
  return sha1(outer);
}
function base32Bytes(key) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', out = []; let bits = 0, value = 0;
  for (const c of key) { value = ((value << 5) | alphabet.indexOf(c)) & 0xffff; bits += 5; if (bits >= 8) { bits -= 8; out.push((value >>> bits) & 255); } }
  return new Uint8Array(out);
}
export function totpCode(secret, now = Date.now()) {
  const key = typeof secret === 'string' ? base32Bytes(secretKey(secret)) : secret;
  if (!key.length) return '';
  const counter = Math.floor(now / 1000 / PERIOD), message = new Uint8Array(8), view = new DataView(message.buffer);
  view.setUint32(0, Math.floor(counter / 0x100000000)); view.setUint32(4, counter >>> 0);
  const hash = hmacSha1(key, message), offset = hash[19] & 15;
  const number = ((hash[offset] & 127) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
  return String(number % 1000000).padStart(6, '0');
}

// ---------- Saved data (in the Kho, see trial-store.js) ----------
// A row ticked ✓ or ✗ keeps the moment (status_at), which files it under that day in Thống kê theo ngày.
// Xóa nháp empties the sheet but keeps ticked rows (hidden) so the daily statistics stay.
// Reads give copies; a change is written back whole (several writes in one action are saved together).
const readRows = flow => trialRows(trialDoc(trialFlowDoc(flow))?.rows);
// ---------- Hoàn tác (0.52.0) ----------
// Ctrl+Z / Ctrl+Y (⌘Z, ⇧⌘Z) and ↶ ↷ in the bar: each change made on this page (thêm, sửa, ✓ ✗, ghi chú, xóa, chuyển
// luồng, Khôi phục, Xóa nháp) is one step back, newest first, 50 at most, while the page stays open; the writes of one
// click are one step. A step only comes back onto the sheet it left: changed since by another device, by Kho or by
// Family cần xử lý, the history starts again instead (nothing is overwritten). Writes are stored as copies, so a row
// changed in place never changes what the store holds before it is saved.
const history = { undo: [], redo: [] }, HISTORY_MAX = 50, HISTORY_CHARS = 8e6;
let step = null, stepLabel = '', quiet = 0;
const docText = name => JSON.stringify(trialDoc(name) ?? null);
const stepChars = entry => [...entry.docs.values()].reduce((sum, doc) => sum + doc.before.length + (doc.after || '').length, 0);
const label = text => { stepLabel ||= text; logLabel ||= text; };
function save(name, value) {
  logTrack(name);
  if (!quiet && active?.container.isConnected) {
    if (!step) { step = { docs: new Map(), label: '' }; setTimeout(closeStep, 0); }
    if (!step.docs.has(name)) step.docs.set(name, { before: docText(name) });
  }
  return trialWrite(name, value === null ? null : JSON.parse(JSON.stringify(value)));
}
function closeStep() {
  const entry = step; step = null; if (!entry) return;
  entry.label = stepLabel || 'thay đổi trên bảng'; stepLabel = '';
  for (const [name, doc] of entry.docs) doc.after = docText(name);
  if (![...entry.docs.values()].some(doc => doc.before !== doc.after)) return;
  history.undo.push(entry); history.redo.length = 0;
  let chars = history.undo.reduce((sum, e) => sum + stepChars(e), 0);
  while (history.undo.length > HISTORY_MAX || (chars > HISTORY_CHARS && history.undo.length > 1)) chars -= stepChars(history.undo.shift());
  historyButtons();
}
function historyButtons() {
  const undo = document.querySelector('[data-trial-undo]'), redo = document.querySelector('[data-trial-redo]');
  if (undo) { undo.disabled = !history.undo.length; undo.title = history.undo.length ? `Hoàn tác: ${history.undo.at(-1).label} (Ctrl+Z)` : 'Hoàn tác (Ctrl+Z): chưa có thao tác'; }
  if (redo) { redo.disabled = !history.redo.length; redo.title = history.redo.length ? `Làm lại: ${history.redo.at(-1).label} (Ctrl+Y)` : 'Làm lại (Ctrl+Y)'; }
}
function travel(view, back) {
  if (step) closeStep();
  const from = back ? history.undo : history.redo, entry = from.at(-1); if (!entry) return;
  if ([...entry.docs].some(([name, doc]) => docText(name) !== (back ? doc.after : doc.before))) {
    history.undo.length = 0; history.redo.length = 0; historyButtons();
    view.ctx.toast('Không hoàn tác được: bảng vừa đổi từ máy khác, từ Kho hoặc Family cần xử lý. Lịch sử hoàn tác bắt đầu lại từ đây.', 8000); return;
  }
  quiet++; logLabel = `${back ? 'Hoàn tác' : 'Làm lại'}: ${entry.label}`;
  for (const name of entry.docs.keys()) logTrack(name);
  try { for (const [name, doc] of entry.docs) if (!trialWrite(name, JSON.parse(back ? doc.before : doc.after))) { view.ctx.toast(LOCKED_SAVE, 10000); return; } }
  finally { quiet--; }
  from.pop(); (back ? history.redo : history.undo).push(entry);
  view.rows = readRows(view.flow); view.selected.clear(); renderArea(view); historyButtons();
  view.ctx.toast(`${back ? 'Đã hoàn tác' : 'Đã làm lại'}: ${entry.label}.`, 3500);
}
// ---------- Log (0.53.0) ----------
// Every change made in Nháp trial (and Mail trial lưu trữ) on this device, kept on the server with the data as it was
// before: accounts added, removed (whole, with Thêm lại) and changed (old → new). The writes of one click are one
// entry, like Hoàn tác; undo and redo are entries too. Changes from other devices show in their own Log entries.
let logStep = null, logLabel = '';
// Dọn thống kê cũ (0.76.0): thousands of rows leave at once; the Log keeps one line for them, not every row (they are in
// the .txt file downloaded just before).
const logSummary = new Map();
const copyOf = value => value == null ? null : JSON.parse(JSON.stringify(value));
function logTrack(name) {
  if (name === TRIAL_LOG || name === TRIAL_LOG_OLD || trialStatus() !== 'ready') return;
  if (!logStep) { logStep = new Map(); setTimeout(closeLog, 0); }
  if (!logStep.has(name)) logStep.set(name, copyOf(trialDoc(name)));
}
function closeLog() {
  const docs = logStep, text = logLabel || 'thay đổi'; logStep = null; logLabel = ''; if (!docs || trialStatus() !== 'ready') return;
  const names = trialFlows(), parts = [], notes = [], was = docs.has('flows') ? trialFlowsFrom(docs.get('flows')?.flows) : names;
  const quietFlow = key => names[key]?.nokeep || was[key]?.nokeep; // Không lưu data: not in the Log either
  // The sheets first: an account back on a sheet did not leave Mail trial lưu trữ for good.
  for (const [name, before] of [...docs].sort(([a], [b]) => (a === 'archive') - (b === 'archive'))) {
    const after = trialDoc(name);
    if (name.startsWith('flow:')) {
      const key = name.slice(5); if (quietFlow(key)) continue;
      if (logSummary.has(name)) { notes.push(logSummary.get(name)); continue; }
      const diff = trialLogDiff(before?.rows, after?.rows);
      if (diff.added.length || diff.removed.length || diff.changed.length) parts.push({ flow: key, flow_name: names[key]?.name || before?.name || key, ...diff });
    } else if (name === 'flows') {
      const old = before?.flows || {}, now = after?.flows || {};
      for (const key of new Set([...Object.keys(old), ...Object.keys(now)])) {
        const a = old[key]?.name, b = now[key]?.name;
        if (a && !b) notes.push(`Xóa luồng «${a}»`); else if (!a && b) notes.push(`Thêm luồng «${b}»`); else if (a !== b) notes.push(`Đổi tên luồng «${a}» → «${b}»`);
      }
    } else if (name === 'archive') {
      // Gone from Mail trial lưu trữ without going back to a sheet: Xóa hẳn.
      const back = new Set(parts.flatMap(p => p.added.map(r => r.email.toLowerCase()))), kept = new Set(trialArchiveRows(after?.rows).map(r => r.aid));
      const gone = trialArchiveRows(before?.rows).filter(r => !kept.has(r.aid) && !back.has(String(r.email).toLowerCase()));
      if (gone.length) parts.push({ flow: 'archive', flow_name: 'Mail trial lưu trữ', added: [], removed: gone.map(r => ({ ...trialRows([{ ...r, id: r.aid }])[0], id: r.aid })), changed: [] });
    }
  }
  logSummary.clear();
  if (!parts.length && !notes.length) return;
  const entry = { id: Date.now() * 1000 + Math.floor(Math.random() * 1000), at: new Date().toISOString(), label: text === 'thay đổi' && notes.length ? notes.join('; ') : text, parts, notes: text === 'thay đổi' ? [] : notes };
  let recent = [...(trialDoc(TRIAL_LOG)?.entries || []), entry];
  if (recent.length > TRIAL_LOG_RECENT + 20) {
    // The oldest go to log-old in one save (so each change saves only the small log), the newest TRIAL_LOG_MAX kept.
    const move = recent.slice(0, recent.length - TRIAL_LOG_RECENT); recent = recent.slice(-TRIAL_LOG_RECENT);
    let old = [...(trialDoc(TRIAL_LOG_OLD)?.entries || []), ...move].slice(-TRIAL_LOG_MAX), size = JSON.stringify(old).length;
    while (old.length > 1 && size > TRIAL_LOG_CHARS) size -= JSON.stringify(old.shift()).length + 1;
    trialWrite(TRIAL_LOG_OLD, { entries: old });
  }
  trialWrite(TRIAL_LOG, { entries: recent });
  if (logOpen) logOpen();
}
let logOpen = null, logShown = 50;
const LOG_PAGE = 50;
const logEntries = () => [...(trialDoc(TRIAL_LOG_OLD)?.entries || []), ...(trialDoc(TRIAL_LOG)?.entries || [])].sort((a, b) => b.id - a.id);
const LOG_NAMES = { forever: 'Hết hạn', mark_at: 'Mốc', mark_label: 'Tên mốc', restored_at: 'Khôi phục', email: 'Gmail', password: 'Mật khẩu', recovery: 'Mail khôi phục', secret: 'Khóa 2FA', extras: 'Thông tin thêm', status: 'Trạng thái', note: 'Ghi chú', hidden: 'Trong bảng', family_id: 'Kho' };
function logValue(field, value) {
  if (field === 'status') return value === 'done' ? '✓ Xong' : value === 'error' ? '✗ Lỗi' : 'Chưa làm';
  if (field === 'hidden') return value ? 'ẩn (Xóa nháp, vẫn ở Thống kê)' : 'hiện';
  if (field === 'family_id') return value ? 'Đã vào Kho' : 'chưa';
  if (field === 'restored_at') return value ? 'Đã khôi phục' : 'chưa';
  if (field === 'forever') return value ? 'Không hết hạn' : `${TRIAL_KEEP_DAYS} ngày`;
  if (field === 'mark_at') return value ? 'có mốc «Đã làm đến đây» bên dưới' : 'không';
  if (field === 'extras') return (value || []).filter(Boolean).join(' · ') || '—';
  return String(value ?? '') || '—';
}
// One account as it was: every field, copyable as one tab-separated line (like Copy dòng).
function logRow(row, restore = '') {
  const cols = columnsOf([row]), line = lineOf(row, cols, !!row.note.trim());
  const bits = [row.password && `MK: ${row.password}`, row.recovery && `KP: ${row.recovery}`, row.secret && `2FA: ${row.secret}`, ...row.extras.filter(Boolean), row.status && logValue('status', row.status), row.note && `Ghi chú: ${row.note}`].filter(Boolean);
  return `<li class="trial-log-row"><div class="trial-log-data"><strong>${escape(row.email)}</strong>${bits.length ? `<span class="trial-log-fields">${bits.map(b => `<span>${escape(b)}</span>`).join('')}</span>` : ''}</div>`
    + `<span class="trial-log-actions"><button type="button" class="secondary tiny" data-action="copy-info" data-copy="${escape(JSON.stringify(line))}" data-copy-label="dòng" title="Copy cả dòng (tab giữa các cột)">Copy</button>${restore}</span></li>`;
}
function logEntryHtml(entry) {
  const when = new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(entry.at));
  const flows = trialFlows();
  const parts = (entry.parts || []).map((p, i) => {
    const where = `<span class="trial-log-flow">${escape(p.flow_name || p.flow)}</span>`;
    const back = r => p.flow === 'archive' ? '' : `<button type="button" class="secondary tiny" data-trial-log-restore="${entry.id}:${i}:${r.id}" title="Thêm lại tài khoản này vào cuối bảng ${escape(flows[p.flow]?.name || flows.mine.name)}">Thêm lại</button>`;
    return (p.removed?.length ? `<p class="trial-log-kind is-removed">Xóa ${p.removed.length} dòng · ${where}</p><ul class="trial-log-rows">${p.removed.map(r => logRow(r, back(r))).join('')}</ul>` : '')
      + (p.added?.length ? `<p class="trial-log-kind is-added">Thêm ${p.added.length} dòng · ${where}</p><ul class="trial-log-rows">${p.added.map(r => logRow(r)).join('')}</ul>` : '')
      + (p.changed?.length ? `<p class="trial-log-kind is-changed">Sửa ${p.changed.length} dòng · ${where}</p><ul class="trial-log-rows">${p.changed.map(c => `<li class="trial-log-row"><div class="trial-log-data"><strong>${escape(c.before.email)}</strong><span class="trial-log-fields">${Object.entries(c.after).map(([f, v]) => `<span>${escape(LOG_NAMES[f] || f)}: <del>${escape(logValue(f, c.before[f]))}</del> → <ins>${escape(logValue(f, v))}</ins></span>`).join('')}</span></div><span class="trial-log-actions"><button type="button" class="secondary tiny" data-action="copy-info" data-copy="${escape(JSON.stringify(lineOf(trialRows([c.before])[0] || c.before, columnsOf([c.before]), !!String(c.before.note || '').trim())))}" data-copy-label="dòng trước khi sửa" title="Copy dòng như trước khi sửa">Copy bản cũ</button></span></li>`).join('')}</ul>` : '');
  }).join('');
  return `<li class="trial-log-entry"><div class="trial-log-head"><strong>${escape(entry.label)}</strong><span class="subtext">${escape(when)}</span></div>${(entry.notes || []).map(n => `<p class="trial-log-kind">${escape(n)}</p>`).join('')}${parts}</li>`;
}
// ---------- Phím tắt (0.58.0) ----------
// Only a few, so that a key pressed by mistake does little: a cursor row (blue outline) that ↑ ↓ move, Space/Enter ✓
// and go to the next row, X ✗, C copies the whole row, Esc lets go of the cursor, ? shows the list. Not while typing
// in a box or with a dialog open. A click on a row puts the cursor there. Ctrl+Z undoes any of them.
const KEYS = [
  ['↑ ↓', 'Đi lên / xuống một dòng (dòng đang chọn có viền xanh). Lần đầu bấm ↓ là tới dòng mới đầu tiên dưới mốc cuối.'],
  ['Space hoặc Enter', '✓ Xong dòng này rồi tự xuống dòng tiếp theo. Bấm lại trên dòng đã ✓ là bỏ ✓.'],
  ['X', '✗ Lỗi (dòng xuống cuối bảng), con trỏ sang dòng kế tiếp.'],
  ['C', 'Copy cả dòng (tab giữa các cột).'],
  ['Esc', 'Bỏ viền xanh (thôi chọn dòng), các phím trên không còn tác dụng cho tới khi bấm ↑ ↓ hoặc bấm vào một dòng.'],
  ['?', 'Mở bảng phím tắt này.'],
  ['Ctrl + Z', 'Lỡ bấm nhầm: hoàn tác.'],
];
function showKeys(view) {
  view.ctx.modal('Phím tắt Nháp trial', `<p class="subtext">Dùng khi không gõ trong ô nào. Các phím chạy trên dòng có viền xanh (bấm chuột vào một dòng là chọn dòng đó).</p><table class="trial-keys"><tbody>${KEYS.map(([k, text]) => `<tr><th>${k.split(' ').map(part => /^[+/]$|^hoặc$/.test(part) ? escape(part) : `<kbd>${escape(part)}</kbd>`).join(' ')}</th><td>${escape(text)}</td></tr>`).join('')}</tbody></table>`, () => {}, 'Đóng');
}
function cursorTo(view, id) {
  view.cursor = id;
  const sheet = view.container.querySelector('.trial-sheet');
  sheet?.querySelectorAll('tr.is-cursor').forEach(tr => tr.classList.remove('is-cursor'));
  const tr = sheet?.querySelector(`tr[data-row="${id}"]`); if (!tr) return;
  tr.classList.add('is-cursor');
  // In view, below the sheet's header (and on the page).
  const head = sheet.querySelector('thead')?.offsetHeight || 0, box = boxOf(sheet), r = boxOf(tr);
  if (r.top < box.top + head) sheet.scrollTop -= box.top + head - r.top + 4; else if (r.bottom > box.bottom) sheet.scrollTop += r.bottom - box.bottom + 4;
  const page = boxOf(tr); if (page.top < 0 || page.bottom > (turned() ? innerWidth : innerHeight)) tr.scrollIntoView({ block: 'nearest' });
}
function keyOnRow(view, event) {
  const list = visible(view).map(({ row }) => row); if (!list.length) return false;
  const at = list.findIndex(r => r.id === view.cursor), key = event.key;
  if (event.shiftKey && key !== '?') return false;
  const go = to => { cursorTo(view, list[Math.max(0, Math.min(list.length - 1, to))].id); return true; };
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (at < 0) { const sent = view.sent || new Set(), first = list.findIndex(r => !sent.has(r.id)); return go(key === 'ArrowDown' ? Math.max(0, first) : list.length - 1); }
    return go(at + (key === 'ArrowDown' ? 1 : -1));
  }
  if (key === '?') { showKeys(view); return true; }
  if (at < 0) return false; // no blue row: nothing else does anything
  const row = list[at], next = list[at + 1] || list[at - 1];
  if (key === 'Escape') { view.cursor = null; view.container.querySelectorAll('.trial-grid tr.is-cursor').forEach(tr => tr.classList.remove('is-cursor')); return true; }
  if (key === ' ' || key === 'Enter') {
    const done = row.status !== 'done'; setStatus(view, row.id, 'done');
    if (done && list[at + 1]) cursorTo(view, list[at + 1].id); else cursorTo(view, row.id);
    return true;
  }
  if (key === 'x' || key === 'X') { const after = row.status !== 'error' ? next : row; setStatus(view, row.id, 'error'); if (after) cursorTo(view, after.id); return true; }
  if (key === 'c' || key === 'C') { const rows = sheetRows(view); copyText(view, lineOf(row, columnsOf(rows), !!row.note.trim()), 'Đã copy cả dòng.'); return true; }
  return false;
}
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', event => {
    const view = active;
    if (!view?.rows || !view.flow || !view.container.isConnected || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.target.closest?.('input, textarea, select, button[data-trial-col-grip], [contenteditable="true"]') || document.querySelector('dialog[open]')) {
      // Esc or Enter in a note: back to the sheet, the cursor on that row.
      if (['Escape', 'Enter'].includes(event.key) && event.target.matches?.('.trial-note') && view.container.contains(event.target)) { const id = Number(event.target.dataset.id); event.target.blur(); cursorTo(view, id); }
      return;
    }
    if (advFull || !view.container.querySelector('.trial-grid')) return; // the sheet is behind the full-screen results (0.77.0)
    // Space / Enter on a button outside the sheet presses it; inside the sheet (a copied cell keeps the focus) they are
    // the shortcuts: the focus leaves the button so it is not pressed as well.
    const button = event.target.closest?.('button, a, summary');
    if ((event.key === ' ' || event.key === 'Enter') && button && !button.closest('.trial-grid')) return;
    if (keyOnRow(view, event)) { event.preventDefault(); if (button?.closest('.trial-grid')) button.blur(); }
  });
  document.addEventListener('pointerdown', event => {
    const tr = event.target.closest?.('.trial-grid tbody tr[data-row]'), view = active;
    if (!tr || !view?.rows || !view.container.contains(tr)) return;
    const id = Number(tr.dataset.row); if (view.cursor !== id) { view.cursor = id; view.container.querySelectorAll('.trial-grid tr.is-cursor').forEach(x => x.classList.remove('is-cursor')); tr.classList.add('is-cursor'); }
  });
}
function showLog(view) {
  logShown = LOG_PAGE;
  const html = () => { const all = logEntries(), shown = all.slice(0, logShown); return all.length
    ? `<p class="subtext">Mọi thao tác ở Nháp trial, mới nhất trước (${all.length} mục, giữ tối đa ${TRIAL_LOG_MAX + TRIAL_LOG_RECENT}). Dòng bị xóa hiện đủ dữ liệu cũ: Copy hoặc Thêm lại; dòng bị sửa hiện giá trị cũ → mới.</p><ol class="trial-log">${shown.map(logEntryHtml).join('')}</ol>${all.length > shown.length ? `<button type="button" class="secondary tiny" data-trial-log-more>Xem thêm ${Math.min(LOG_PAGE, all.length - shown.length)} mục</button>` : ''}`
    : '<p>Chưa có thao tác nào được ghi. Từ bản 0.53.0, mỗi lần thêm, sửa, ✓ ✗, xóa, chuyển luồng… đều được ghi vào đây.</p>'; };
  view.ctx.modal('Log Nháp trial', `<div class="trial-log-box">${html()}</div>`, () => {}, 'Đóng');
  const box = document.querySelector('#modal-fields .trial-log-box');
  const redraw = () => { if (box?.isConnected) { const top = box.scrollTop; box.innerHTML = html(); box.scrollTop = top; } };
  const click = event => {
    if (event.target.closest('[data-trial-log-more]')) { logShown += LOG_PAGE; redraw(); return; }
    const restore = event.target.closest('[data-trial-log-restore]'); if (!restore) return;
    const [id, part, row] = restore.dataset.trialLogRestore.split(':').map(Number), entry = logEntries().find(e => e.id === id), from = entry?.parts?.[part]?.removed?.find(r => r.id === row);
    if (from) logRestore(view, entry.parts[part].flow, from);
  };
  box?.addEventListener('click', click); logOpen = redraw;
  document.querySelector('#modal')?.addEventListener('close', () => { if (logOpen === redraw) logOpen = null; }, { once: true });
}
// Thêm lại: the account as it was, at the bottom of its flow (Bên tôi when that flow is gone); a Gmail already there is not doubled.
function logRestore(view, flow, row) {
  const flows = trialFlows(), key = flows[flow] ? flow : 'mine', rows = readRows(key);
  if (rows.some(r => r.email.trim().toLowerCase() === row.email.trim().toLowerCase())) { view.ctx.toast(`${row.email} đang có trong «${flows[key].name}».`, 5000); return; }
  label(`thêm lại ${row.email} từ Log`);
  rows.push({ ...trialRows([row])[0], id: Math.max(0, ...rows.map(r => r.id)) + 1, hidden: false });
  if (!writeStore(key, rows)) { view.ctx.toast(LOCKED_SAVE, 10000); return; }
  if (key === view.flow) { view.rows = readRows(key); renderArea(view); }
  view.ctx.toast(`Đã thêm lại ${row.email} vào cuối «${flows[key].name}».`, 5000);
}
const writeStore = (flow, rows) => save(trialFlowDoc(flow), { ...(trialDoc(trialFlowDoc(flow)) || {}), rows });
function writeRows(view) {
  if (writeStore(view.flow, view.rows)) return true;
  view.ctx.toast(LOCKED_SAVE, 10000); return false;
}
// ---------- Mail trial lưu trữ (Khách lưu trữ page) ----------
// Every Xóa in Nháp trial keeps the accounts here (with their flow, ✓/✗ and note), restorable later.
// An account whose flow was deleted (Xóa luồng) is restored to the first flow, Bên tôi.
const ARCHIVE_PAGE = 50, ARCHIVE_ROOM = TRIAL_DOC_MAX - 65536;
let archiveShown = ARCHIVE_PAGE, archiveFilter = 'all';
const readArchive = () => trialArchiveRows(trialDoc('archive')?.rows);
// The newest 5000, and never more than one document holds (the oldest go first).
function writeArchive(rows) {
  let list = rows.slice(-TRIAL_ARCHIVE_MAX);
  const fits = text => text.length * 3 <= ARCHIVE_ROOM || new TextEncoder().encode(text).length <= ARCHIVE_ROOM;
  while (list.length > 1 && !fits(JSON.stringify(list))) list = list.slice(Math.ceil(list.length / 20));
  return save('archive', { ...(trialDoc('archive') || {}), rows: list });
}
function archiveList(flow, rows) {
  if (noKeep(flow)) return true; // Không lưu data: deleted for good
  const list = readArchive(), at = new Date().toISOString(), flowName = trialFlowName(flow); let aid = Math.max(0, ...list.map(r => r.aid)) + 1;
  for (const r of rows) list.push({ aid: aid++, flow, flow_name: flowName, archived_at: at, email: r.email, password: r.password, recovery: r.recovery, secret: r.secret, extras: r.extras, status: r.status, status_at: r.status_at, note: r.note, ...(r.family_id ? { family_id: r.family_id, kho_at: r.kho_at || '' } : {}) });
  return writeArchive(list);
}
function archiveRows(view, rows) {
  if (archiveList(view.flow, rows)) return true;
  view.ctx.toast(LOCKED_SAVE, 10000); return false;
}
// The Kho password form of Nháp trial and Mail trial lưu trữ (handled by the submit listener at the end of this file).
const unlockForm = (id, label) => `<form class="trial-unlock" data-trial-unlock><label for="${id}">Mật khẩu Kho</label><div class="trial-unlock-row"><input id="${id}" name="password" type="password" required minlength="5" maxlength="128" autocomplete="current-password"><button class="primary" type="submit">${label}</button></div><p class="vault-error" role="alert">${escape(trialMessage())}</p></form>`;
const opening = state => ['idle', 'checking', 'loading'].includes(state);
// Mail trial lưu trữ while the Kho is locked: the password right here, as on Nháp trial.
function archiveLocked(state) {
  const body = state === 'unconfigured' ? '<p>Chưa có mật khẩu Kho. <a href="#vault">Tạo ở Kho tài khoản</a> rồi quay lại.</p>' : opening(state) ? '<p class="subtext">Đang mở…</p>' : state === 'failed' ? `<p class="vault-error" role="alert">${escape(trialMessage() || 'Chưa mở được.')}</p>` : unlockForm('trial-archive-password', 'Mở');
  return `<section class="card trial-archive"><div class="section-heading"><div><h2>Mail trial lưu trữ</h2><p class="subtext">Tài khoản đã xóa ở Nháp trial, mã hóa trên máy chủ. Nhập mật khẩu Kho để xem.</p></div></div>${body}</section>`;
}
let archiveRedraw = null;
// Mail trial lưu trữ, newest first: restore puts an account back at the bottom of its flow.
export function trialArchiveSection(h) {
  archiveRedraw = h.redraw || null;
  const status = trialStatus();
  if (status !== 'ready' || !trialKhoOpen()) { trialCheck(status === 'idle'); return archiveLocked(status === 'ready' ? 'locked' : status); }
  trialTouch();
  // Lọc theo luồng (0.61.0): Tất cả · Bên tôi · Luồng khác (every other flow, a deleted one too).
  const all = readArchive().sort((a, b) => String(b.archived_at).localeCompare(String(a.archived_at)) || b.aid - a.aid), flows = trialFlows();
  const mine = all.filter(r => r.flow === 'mine').length, rows = archiveFilter === 'mine' ? all.filter(r => r.flow === 'mine') : archiveFilter === 'others' ? all.filter(r => r.flow !== 'mine') : all, shown = rows.slice(0, archiveShown);
  const chip = (key, text, n) => `<button type="button" class="trial-filter${archiveFilter === key ? ' is-active' : ''}" data-action="trial-archive-filter" data-filter="${key}" aria-pressed="${archiveFilter === key}">${escape(text)} <span>${n}</span></button>`;
  const filters = all.length ? `<div class="trial-filters trial-archive-filters">${chip('all', 'Tất cả', all.length)}${chip('mine', flows.mine.name, mine)}${chip('others', 'Luồng khác', all.length - mine)}</div>` : '';
  const copy = (value, label, mono = false) => value ? `<div class="info-line"><span class="info-text${mono ? ' trial-archive-mono' : ''}">${escape(value)}</span>${h.copyButton(value, label)}</div>` : '<span class="subtext">—</span>';
  const state = r => (r.status === 'done' ? '<span class="badge green">✓ Xong</span>' : r.status === 'error' ? '<span class="badge red">✗ Lỗi</span>' : '<span class="badge">Chưa làm</span>') + (r.family_id ? ' <span class="badge blue">Đã vào Kho</span>' : '');
  const when = at => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d); };
  const table = rows.length
    ? `${filters}<div class="table-wrap"><table class="trial-archive-table"><thead><tr><th>GMAIL</th><th>MẬT KHẨU</th><th>KHÓA 2FA</th><th>LUỒNG · TRẠNG THÁI</th><th>NGÀY XÓA</th><th></th></tr></thead><tbody>${shown.map(r => `<tr>`
      + `<td><div class="info-line"><strong class="info-text">${escape(r.email)}</strong>${h.copyButton(r.email, 'Gmail')}</div>${r.recovery ? `<span class="subtext">Khôi phục: ${escape(r.recovery)}</span>` : ''}${r.note ? `<span class="subtext">${escape(r.note)}</span>` : ''}</td>`
      + `<td>${copy(r.password, 'mật khẩu', true)}</td><td class="trial-archive-key">${copy(r.secret ? keyShown(r.secret) : '', 'khóa 2FA', true)}</td><td><span class="trial-archive-flow">${flows[r.flow] ? escape(flows[r.flow].name) : `${escape(r.flow_name || 'Luồng cũ')} <span class="subtext">(đã xóa luồng)</span>`}</span>${state(r)}</td><td>${escape(when(r.archived_at))}</td>`
      + `<td><div class="row-actions">${h.btn('trial-archive-restore', 'Khôi phục', 'secondary tiny', `data-id="${r.aid}"`)}${h.btn('trial-archive-delete', 'Xóa hẳn', 'danger tiny', `data-id="${r.aid}" title="Xóa khỏi lưu trữ"`)}</div></td></tr>`).join('')}</tbody></table></div>`
      + (rows.length > shown.length ? `<div class="row-actions">${h.btn('trial-archive-more', `Xem thêm ${Math.min(ARCHIVE_PAGE, rows.length - shown.length)} mail`, 'secondary tiny')}</div>` : '')
    : all.length ? filters + h.empty('Không có mail ở mục này', 'Chọn Tất cả để xem mọi mail trial lưu trữ.') : h.empty('Chưa có mail trial lưu trữ', 'Tài khoản xóa ở Tiện ích → Nháp trial sẽ nằm ở đây và khôi phục được.');
  return `<section class="card trial-archive"><div class="section-heading"><div><h2>Mail trial lưu trữ${rows.length ? ` <span class="muted trial-archive-count">${rows.length} mail</span>` : ''}</h2><p class="subtext">Tài khoản đã xóa ở Nháp trial. Khôi phục là tài khoản quay lại cuối danh sách của luồng cũ (luồng đã xóa thì về «${escape(flows.mine.name)}»), giữ ✓/✗ và ghi chú. Lưu trong Kho (mã hóa), như Nháp trial.</p></div>${rows.length ? h.btn('trial-archive-clear', 'Xóa hết', 'danger tiny') : ''}</div>${table}</section>`;
}
export function trialArchiveAction(action, button, h) {
  if (trialStatus() !== 'ready') { h.toast(LOCKED_SAVE); h.redraw(); return; }
  const list = readArchive(), id = Number(button.dataset.id), row = list.find(r => r.aid === id);
  if (action === 'trial-archive-more') { archiveShown += ARCHIVE_PAGE; h.redraw(); return; }
  if (action === 'trial-archive-filter') { archiveFilter = ['mine', 'others'].includes(button.dataset.filter) ? button.dataset.filter : 'all'; archiveShown = ARCHIVE_PAGE; h.redraw(); return; }
  if (action === 'trial-archive-clear') {
    if (!list.length) return;
    h.modal('Xóa hết mail trial lưu trữ?', `<p>Xóa hẳn ${list.length} tài khoản khỏi lưu trữ (trên mọi máy). Không hoàn tác được.</p>`, async () => { label('xóa hết Mail trial lưu trữ'); if (!writeArchive([])) throw Error(LOCKED_SAVE); h.toast('Đã xóa hết mail trial lưu trữ.'); }, 'Xóa hết');
    return;
  }
  if (!row) { h.toast('Mail này không còn trong lưu trữ. Tải lại trang.'); h.redraw(); return; }
  const flows = trialFlows(), flow = flows[row.flow] ? row.flow : 'mine', name = flows[flow].name, gone = flow !== row.flow;
  if (action === 'trial-archive-delete') {
    h.modal('Xóa khỏi lưu trữ?', `<p><strong>${escape(row.email)}</strong> · ${escape(gone ? row.flow_name || 'Luồng cũ' : name)}</p><p>Xóa hẳn tài khoản này khỏi lưu trữ. Không hoàn tác được.</p>`, async () => { label(`xóa hẳn ${row.email} khỏi lưu trữ`); if (!writeArchive(readArchive().filter(r => r.aid !== id))) throw Error(LOCKED_SAVE); h.toast('Đã xóa khỏi lưu trữ.'); }, 'Xóa khỏi lưu trữ');
    return;
  }
  if (action === 'trial-archive-restore') {
    const rows = readRows(flow);
    if (rows.some(r => r.email.toLowerCase() === row.email.toLowerCase())) { h.toast(`${row.email} đang có trong «${name}», không khôi phục thêm.`, 7000); return; }
    const restored = { id: Math.max(0, ...rows.map(r => r.id)) + 1, email: row.email, password: String(row.password ?? ''), recovery: String(row.recovery ?? ''), secret: String(row.secret ?? ''), extras: Array.isArray(row.extras) ? row.extras.map(String).slice(0, MAX_EXTRAS) : [],
      status: ['done', 'error'].includes(row.status) ? row.status : '', status_at: ['done', 'error'].includes(row.status) ? String(row.status_at || '') : '', note: String(row.note ?? ''), hidden: false,
      ...(Number.isSafeInteger(row.family_id) && row.family_id > 0 ? { family_id: row.family_id, kho_at: String(row.kho_at || '') } : {}) };
    // Sheet and archive are saved together, all or nothing.
    label(`khôi phục ${row.email} từ lưu trữ`);
    if (!writeStore(flow, [...rows, restored]) || !writeArchive(list.filter(r => r.aid !== id))) { h.toast(LOCKED_SAVE, 9000); return; }
    h.toast(gone ? `Luồng «${row.flow_name || 'cũ'}» đã xóa nên ${row.email} được khôi phục về cuối danh sách «${name}».` : `Đã khôi phục ${row.email} về cuối danh sách «${name}».`, 7000); h.redraw();
  }
}

// Chuyển luồng: the picked rows leave the source and join the bottom of the target's list, with their
// ✓/✗, day and note (so their statistics move too). A Gmail the target already has stays where it is.
export function trialMoveRows(source, target, ids) {
  const pick = new Set(ids), have = new Set(target.map(r => r.email.toLowerCase())), kept = [], moved = [], skipped = [];
  let next = Math.max(0, ...target.map(r => r.id)) + 1;
  for (const row of source) {
    if (!pick.has(row.id)) { kept.push(row); continue; }
    if (have.has(row.email.toLowerCase())) { kept.push(row); skipped.push(row); continue; }
    moved.push({ ...row, id: next++, hidden: false }); have.add(row.email.toLowerCase());
  }
  return { source: kept, target: [...target, ...moved], moved, skipped };
}

// ---------- Days ----------
const ZONE = 'Asia/Ho_Chi_Minh';
export const trialDay = at => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('sv-SE', { timeZone: ZONE }); };
function dayLabel(key, today) {
  if (!key) return 'Không rõ ngày';
  const [y, m, d] = key.split('-').map(Number), date = new Date(Date.UTC(y, m - 1, d, 12));
  const text = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
  const yesterday = trialDay(Date.parse(today + 'T12:00:00+07:00') - 86400000);
  return key === today ? `Hôm nay · ${text}` : key === yesterday ? `Hôm qua · ${text}` : text[0].toUpperCase() + text.slice(1);
}
// Ticked rows by day, newest day first; inside a day, in the order they were ticked.
export function trialDays(rows) {
  const days = new Map();
  for (const row of rows) if (row.status) { const key = trialDay(row.status_at); if (!days.has(key)) days.set(key, []); days.get(key).push(row); }
  return [...days].sort(([a], [b]) => b.localeCompare(a)).map(([key, list]) => ({ key, rows: list.sort((a, b) => a.status_at.localeCompare(b.status_at) || a.id - b.id) }));
}

// ---------- Sheet ----------
let active = null;
const statusText = { done: 'Xong', error: 'Lỗi', '': '' };
const sheetRows = view => view.rows.filter(r => !r.hidden);
const counts = rows => ({ all: rows.length, todo: rows.filter(r => !r.status).length, done: rows.filter(r => r.status === 'done').length, error: rows.filter(r => r.status === 'error').length });
const columnsOf = rows => ({ recovery: rows.some(r => r.recovery), secret: rows.some(r => r.secret), extras: Math.min(MAX_EXTRAS, Math.max(0, ...rows.map(r => r.extras.length))) });
function visible(view) {
  const q = view.search.trim().toLowerCase();
  return sheetRows(view).map((row, i) => ({ row, n: i + 1 })).filter(({ row }) => (view.filter === 'all' || (view.filter === 'todo' ? !row.status : row.status === view.filter))
    && (!q || [row.email, row.recovery, row.note, ...row.extras].some(v => v.toLowerCase().includes(q))));
}
const keyIssue = (view, secret) => { view.issues ??= new Map(); if (!view.issues.has(secret)) view.issues.set(secret, trialKeyIssue(secret)); return view.issues.get(secret); };
function keyBytes(view, secret) {
  let bytes = view.keys.get(secret);
  if (!bytes) { bytes = base32Bytes(secretKey(secret)); view.keys.set(secret, bytes); }
  return bytes;
}
const codeText = code => code ? code.slice(0, 3) + ' ' + code.slice(3) : '';
// A key without spaces is shown in groups of 4 like Google does (easier to read); copying gives it as it was.
const keyShown = secret => /\s/.test(secret) ? secret : secret.replace(/(.{4})(?=.)/g, '$1 ');
const copyCell = (value, label, extra = '', shown = value) => value
  ? `<button type="button" class="trial-cell${extra}" data-action="copy-info" data-copy="${escape(JSON.stringify(value))}" data-copy-label="${escape(label)}" title="Bấm để sao chép ${escape(label)}">${escape(shown)}</button>`
  : '<span class="trial-empty">—</span>';
// HẾT HẠN: còn N ngày (from 45), amber from 14, red from 3.
// Không hết hạn (0.59.0): a switch under the countdown; on, the account is kept for good and goes to the top.
function keptCell(row) {
  if (row.forever) return `<td class="trial-expire-cell"><button type="button" class="trial-forever is-on" data-trial-forever="${row.id}" aria-pressed="true" title="Không hết hạn: giữ mãi mãi. Bấm để bỏ, đếm lại ${TRIAL_KEEP_DAYS} ngày từ hôm nay" aria-label="Không hết hạn (bấm để bỏ)">∞</button></td>`;
  const left = trialKeptLeft(row), tone = left <= 3 ? 'is-soon' : left <= 14 ? 'is-near' : '';
  return `<td class="trial-expire-cell"><div class="trial-expire-box"><span class="trial-expire ${tone}" title="Vào Lưu trữ ${dmyDay(trialDay(row.kept_at))}; tự mất sau ${TRIAL_KEEP_DAYS} ngày">${left <= 1 ? 'Còn 1 ngày' : `Còn ${left} ngày`}</span><button type="button" class="trial-forever" data-trial-forever="${row.id}" aria-pressed="false" title="Không hết hạn: giữ tài khoản này mãi mãi và đưa lên đầu danh sách" aria-label="Không hết hạn">∞</button></div></td>`;
}
function toggleForever(view, id) {
  const row = view.rows.find(r => r.id === id); if (!row) return;
  const on = !row.forever;
  label(on ? `giữ mãi ${row.email}` : `bỏ giữ mãi ${row.email}`);
  if (on) view.rows = [{ ...row, forever: true }, ...view.rows.filter(r => r.id !== id)];
  else view.rows = view.rows.map(r => r.id !== id ? r : (({ forever, ...rest }) => ({ ...rest, kept_at: new Date().toISOString() }))(r));
  if (!writeRows(view)) return;
  renderArea(view);
  view.ctx.toast(on ? `${row.email}: không hết hạn, đã lên đầu danh sách.` : `${row.email}: đếm lại ${TRIAL_KEEP_DAYS} ngày từ hôm nay.`, 4500);
}
const dmyDay = day => day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : '';
// Ngày trial (0.73.4): the day of the ✓, shown beside Xong/Lỗi. Only to look at: no copy button, not part of any copied line.
const trialDayHtml = row => row.status === 'done' && row.status_at ? `<span class="trial-day-tag" title="Ngày ✓ (ngày trial)">${escape(dmyDay(trialDay(row.status_at)).slice(0, 5))}</span>` : '';
function rowHtml(view, row, n, cols, now) {
  const code = row.secret ? totpCode(keyBytes(view, row.secret), now) : '', issue = row.secret ? keyIssue(view, row.secret) : '';
  const picked = view.selected.has(row.id), classes = [row.status && 'is-' + row.status, picked && 'is-picked', view.lastCopied === row.id && 'is-copied', view.sent?.has(row.id) && 'is-sent', view.cursor === row.id && 'is-cursor'].filter(Boolean).join(' ');
  return `<tr data-row="${row.id}"${classes ? ` class="${classes}"` : ''}><td class="trial-num"><div class="trial-num-box"><button type="button" class="trial-grip" data-trial-grip="${row.id}" title="Kéo để di chuyển dòng (đang chọn nhiều dòng thì kéo cả nhóm)" aria-label="Di chuyển dòng ${n}">⠿</button><label class="trial-pick-label"><input type="checkbox" class="trial-pick" data-id="${row.id}"${picked ? ' checked' : ''} aria-label="Chọn ${escape(row.email)}"><span>${n}</span></label></div></td>`
    + `<td class="trial-mail">${copyCell(row.email, 'Gmail')}</td><td class="trial-pass">${copyCell(row.password, 'mật khẩu', ' mono')}</td>`
    + (cols.recovery ? `<td class="trial-recovery">${copyCell(row.recovery, 'mail khôi phục')}</td>` : '')
    + (cols.secret ? `<td class="trial-key${issue ? ' is-bad' : ''}"${issue ? ` title="${escape(issue)}"` : ''}>${copyCell(row.secret, 'khóa 2FA', ' mono', keyShown(row.secret))}${issue ? '<span class="trial-key-warn" aria-hidden="true">⚠ Khóa nghi lỗi</span>' : ''}</td><td class="trial-code-cell">${code ? `<button type="button" class="trial-code" data-action="copy-info" data-copy="${escape(JSON.stringify(code))}" data-copy-label="mã 2FA" data-code-row="${row.id}" title="Bấm để sao chép mã 2FA">${codeText(code)}</button>` : '<span class="trial-empty">—</span>'}</td>` : '')
    + Array.from({ length: cols.extras }, (_, i) => { const typo = trialKeyTypo(row.extras[i]); return `<td class="trial-extra${typo ? ' is-bad' : ''}"${typo ? ` title="Giống khóa 2FA gõ sai. ${escape(typo)}"` : ''}>${copyCell(row.extras[i] || '', 'thông tin')}${typo ? '<span class="trial-key-warn" aria-hidden="true">⚠ Giống khóa 2FA gõ sai</span>' : ''}</td>`; }).join('')
    + (cols.kept ? keptCell(row) : '')
    + `<td class="trial-state"><div><button type="button" class="trial-ok" data-trial-status="done" data-id="${row.id}" aria-pressed="${row.status === 'done'}" title="Đánh dấu xong" aria-label="Xong: ${escape(row.email)}">✓</button><button type="button" class="trial-bad" data-trial-status="error" data-id="${row.id}" aria-pressed="${row.status === 'error'}" title="Đánh dấu lỗi" aria-label="Lỗi: ${escape(row.email)}">✗</button><span class="trial-kho-slot">${khoHtml(row, view)}</span></div></td><td class="trial-ngay">${trialDayHtml(row)}</td>`
    + `<td class="trial-note-cell"><input class="trial-note" data-id="${row.id}" value="${escape(row.note)}" maxlength="${NOTE_MAX}" placeholder="Ghi chú…" autocomplete="off" aria-label="Ghi chú: ${escape(row.email)}"><button type="button" class="trial-note-clear" data-trial-note-clear="${row.id}" title="Xóa ghi chú" aria-label="Xóa ghi chú: ${escape(row.email)}">×</button></td>`
    + `<td class="trial-actions"><div>${cols.kept ? (row.restored_at ? `<span class="trial-mini trial-restore is-restored" title="Đã khôi phục ${escape(dmyDay(trialDay(row.restored_at)))} (Ctrl+Z để hoàn tác)">Đã khôi phục</span>` : `<button type="button" class="trial-mini trial-restore" data-trial-restore="${row.id}" title="Khôi phục: giữ ở Lưu trữ, đưa lên đầu danh sách (vẫn tự mất khi hết 45 ngày)" aria-label="Khôi phục ${escape(row.email)}">Khôi phục</button>`) : ''}<button type="button" class="trial-mini trial-mark-btn${row.mark_at ? ' is-on' : ''}" data-trial-mark="${row.id}" aria-pressed="${!!row.mark_at}" title="${row.mark_at ? 'Bỏ mốc dưới dòng này' : 'Đặt mốc «Đã làm đến đây» dưới dòng này'}" aria-label="Mốc dưới dòng ${n}">⚑</button><button type="button" class="trial-mini" data-trial-edit="${row.id}" title="Sửa dòng" aria-label="Sửa dòng ${n}">✎</button><button type="button" class="trial-mini trial-delete" data-trial-delete="${row.id}" title="Xóa dòng">×</button></div></td></tr>`
    + (row.mark_at ? markHtml(view, row, cols) : '');
}
// ---------- Mốc «Đã làm đến đây» (0.56.0) ----------
// A divider under a row (row.mark_at): what is above was done and sent; the rows above the last divider are dimmed so
// the new ones stand out. ⚑ on a row, or Đặt mốc with rows picked (under the last of them). When the row leaves
// (deleted, moved, ✗ to the bottom) the divider stays where it was: it goes to the row just above.
const markSpan = cols => 8 + (cols.recovery ? 1 : 0) + (cols.secret ? 2 : 0) + cols.extras + (cols.kept ? 1 : 0);
// 0.71.0: the name can be changed (✎), a count shows what was done since the divider (down to the next one), and the
// dimming above can be turned off for the flow (Làm mờ phía trên).
// The rows from a divider down to the next one (or the end of the sheet).
function markBelow(view, id) {
  const rows = sheetRows(view), start = rows.findIndex(r => r.id === id); if (start < 0) return [];
  const below = []; for (const r of rows.slice(start + 1)) { below.push(r); if (r.mark_at) break; } return below;
}
function markCount(view, id) {
  const below = markBelow(view, id);
  return { done: below.filter(r => r.status === 'done').length, error: below.filter(r => r.status === 'error').length, total: below.length };
}
const markTally = count => `<b>${count.done}</b> mail ✓ kể từ mốc${count.error ? ` · ${count.error} ✗` : ''} · ${count.total} dòng`;
function markHtml(view, row, cols) {
  const when = `${new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(new Date(row.mark_at))} ${dmyDay(trialDay(row.mark_at))}`, count = markCount(view, row.id), dim = !trialFlows()[view.flow]?.nodim;
  const tally = `<span class="trial-mark-count" data-mark-id="${row.id}" title="Từ mốc này xuống mốc kế tiếp (hoặc cuối bảng)">${markTally(count)}</span>`;
  // The newest divider (lowest in the sheet) stays pinned under the header while scrolling (0.71.6).
  const latest = sheetRows(view).findLast(r => r.mark_at)?.id === row.id;
  return `<tr class="trial-mark-row${latest ? ' is-latest' : ''}"><td colspan="${markSpan(cols)}"><div class="trial-mark"><span class="trial-mark-label">${escape(row.mark_label || 'Đã làm đến đây')} · ${escape(when)}</span><button type="button" class="trial-mark-edit" data-trial-mark-name="${row.id}" title="Sửa tên mốc" aria-label="Sửa tên mốc">✎</button>${tally}`
    + `<span class="trial-mark-copy"><button type="button" class="secondary tiny" data-trial-mark-copy="${row.id}" title="Copy cả dòng các mail ✓ kể từ mốc">Copy cả dòng</button><button type="button" class="secondary tiny" data-trial-mark-copy-mail="${row.id}" title="Copy Gmail các mail ✓ kể từ mốc">Copy Gmail</button></span><span class="trial-mark-tools"><label class="trial-mark-dim" title="Làm mờ các dòng phía trên mốc cuối"><input type="checkbox" role="switch" data-trial-mark-dim${dim ? ' checked' : ''}> Làm mờ phía trên</label><button type="button" class="trial-mark-off" data-trial-mark="${row.id}" title="Bỏ mốc này">Bỏ mốc</button></span></div></td></tr>`;
}
// The rows above the last divider (in the sheet's order): dimmed, unless the flow turned it off.
function sentRows(view) {
  if (trialFlows()[view.flow]?.nodim) return new Set();
  const rows = sheetRows(view), last = rows.findLastIndex(r => r.mark_at);
  return new Set(last < 0 ? [] : rows.slice(0, last + 1).map(r => r.id));
}
function renameMark(view, id, button) {
  const row = view.rows.find(r => r.id === id); if (!row) return;
  const span = button.previousElementSibling, field = document.createElement('input');
  field.className = 'trial-mark-input'; field.maxLength = 80; field.value = row.mark_label || 'Đã làm đến đây'; field.setAttribute('aria-label', 'Tên mốc');
  span.replaceWith(field); button.hidden = true; field.focus(); field.select();
  let done = false;
  const finish = save => { if (done) return; done = true; const name = field.value.trim().slice(0, 80);
    if (save && name !== (row.mark_label || 'Đã làm đến đây')) { label(`đổi tên mốc dưới ${row.email}`); view.rows = view.rows.map(r => r.id !== id ? r : name && name !== 'Đã làm đến đây' ? { ...r, mark_label: name } : (({ mark_label, ...rest }) => rest)(r)); writeRows(view); }
    renderArea(view); };
  field.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); finish(true); } else if (event.key === 'Escape') { event.preventDefault(); finish(false); } });
  field.addEventListener('blur', () => finish(true));
}
function toggleDim(view, on) {
  const saved = savedNames(), key = view.flow, own = saved[key] && typeof saved[key] === 'object' ? saved[key] : {};
  label(`${on ? 'bật' : 'tắt'} làm mờ phía trên mốc ở «${trialFlows()[key]?.name || ''}»`);
  saved[key] = { ...own, ...(TRIAL_FLOWS[key] ? {} : { custom: true }), nodim: !on };
  try { saveNames(saved); } catch (error) { view.ctx.toast(error.message, 8000); return; }
  renderArea(view);
}
function toggleMark(view, id, on) {
  const row = view.rows.find(r => r.id === id); if (!row) return;
  on ??= !row.mark_at;
  label(on ? `đặt mốc dưới ${row.email}` : `bỏ mốc dưới ${row.email}`);
  view.rows = view.rows.map(r => r.id !== id ? r : on ? { ...r, mark_at: new Date().toISOString() } : (({ mark_at, mark_label, ...rest }) => rest)(r));
  writeRows(view); renderArea(view);
  view.ctx.toast(on ? `Đã đặt mốc «Đã làm đến đây».${trialFlows()[view.flow]?.nodim ? '' : ' Các dòng phía trên được làm mờ.'} Bấm ✎ để đổi tên mốc.` : 'Đã bỏ mốc.', 4000);
}
// The last divider right under the sheet's header (a sliver of the row above it still shows).
function scrollToMark(view) {
  const sheet = view.container.querySelector('.trial-sheet'), marks = sheet?.querySelectorAll('.trial-mark-row'); if (!marks?.length) return;
  const mark = marks[marks.length - 1], head = sheet.querySelector('thead')?.offsetHeight || 0;
  sheet.scrollTop += boxOf(mark).top - boxOf(sheet).top - head - 14;
}
// Rows about to leave the sheet: their divider goes to the nearest row above that stays.
function carryMarks(view, gone) {
  const give = new Map(); let keep = null;
  for (const row of view.rows) {
    if (!gone.has(row.id)) { if (!row.hidden) keep = row; continue; }
    if (row.mark_at && keep && !keep.mark_at && !give.has(keep.id)) give.set(keep.id, { mark_at: row.mark_at, ...(row.mark_label ? { mark_label: row.mark_label } : {}) });
  }
  view.rows = view.rows.map(row => give.has(row.id) ? { ...row, ...give.get(row.id) } : gone.has(row.id) && row.mark_at ? (({ mark_at, mark_label, ...rest }) => rest)(row) : row);
}
function filtersHtml(view) {
  const c = counts(sheetRows(view)), chip = (key, label) => `<button type="button" class="trial-chip${view.filter === key ? ' active' : ''}" data-trial-filter="${key}" aria-pressed="${view.filter === key}">${label} <b>${c[key]}</b></button>`;
  return chip('all', 'Tất cả') + chip('todo', 'Chưa làm') + chip('done', '✓ Xong') + chip('error', '✗ Lỗi');
}
const pasteHint = open => open ? 'Bấm để thu gọn' : 'Bấm để mở, rồi dán vào ô';
// ---------- Chế độ chọn (0.52.0) ----------
// Truyền thống: the check boxes (Shift for a run). Quét chuột: press on a row and drag up or down: the rows passed are
// the selection (Ctrl/⌘ while dragging adds them to it); a click without moving to another row still copies the cell.
// With a finger, a sweep starts on the # column only (the rest of the row scrolls the page). Kept on this device.
const SWEEP_KEY = 'family-trial-select';
function sweepMode() { try { return localStorage.getItem(SWEEP_KEY) === 'sweep'; } catch { return false; } }
function toggleSweep(view) {
  const on = !sweepMode(); try { localStorage.setItem(SWEEP_KEY, on ? 'sweep' : 'classic'); } catch { /* this visit only */ }
  document.documentElement.classList.toggle('trial-sweep', on); syncPicks(view);
  for (const button of document.querySelectorAll('[data-trial-select-mode]')) { button.textContent = `Chế độ chọn: ${on ? 'Quét chuột' : 'Truyền thống'}`; button.setAttribute('aria-pressed', String(on)); }
  view.ctx.toast(on ? 'Chế độ chọn: Quét chuột. Giữ chuột trên một dòng rồi kéo lên, xuống để chọn nhiều dòng; giữ Ctrl khi kéo để chọn thêm. Áp dụng cho mọi luồng Nháp trial.' : 'Chế độ chọn: Truyền thống. Tích ô vuông ở từng dòng (giữ Shift để chọn liền mạch).', 6000);
}
let sweep = null, sweptClick = false;
// Toàn màn hình xoay bằng CSS (0.75.1): the sheet is turned 90° on a phone held upright, so boxes and pointer positions
// from the page are turned back into the sheet's own directions (its top/bottom run along the rows).
const turned = () => typeof document !== 'undefined' && document.documentElement.classList.contains('trial-desk') && document.documentElement.classList.contains('trial-focus') && matchMedia('(orientation: portrait)').matches;
function boxOf(el) { const r = el.getBoundingClientRect(); if (!turned()) return r; const w = innerWidth; return { top: w - r.right, bottom: w - r.left, left: r.top, right: r.bottom, width: r.height, height: r.width }; }
const localPoint = event => turned() ? { x: event.clientY, y: innerWidth - event.clientX } : { x: event.clientX, y: event.clientY };
const screenPoint = (x, y) => turned() ? [innerWidth - y, x] : [x, y];
const sweepRow = (x, y) => document.elementFromPoint(...screenPoint(x, y))?.closest?.('.trial-grid tbody tr[data-row]') || null;
function sweepTo(rowEl) {
  const ids = [...sweep.table.querySelectorAll('tbody tr[data-row]')].map(tr => Number(tr.dataset.row)), from = ids.indexOf(sweep.start), to = ids.indexOf(Number(rowEl.dataset.row));
  if (from < 0 || to < 0) return;
  sweep.view.selected = new Set([...sweep.base, ...ids.slice(Math.min(from, to), Math.max(from, to) + 1)]);
  sweep.view.lastPick = Number(rowEl.dataset.row); syncPicks(sweep.view);
}
function sweepFrame() {
  if (!sweep) return;
  const sheetEl = sweep.table.closest('.trial-sheet'), box = sheetEl && boxOf(sheetEl), y = sweep.y;
  if (sweep.moved && box) { const edge = 44, speed = y < box.top + edge ? -Math.ceil((box.top + edge - y) / 4) : y > box.bottom - edge ? Math.ceil((y - box.bottom + edge) / 4) : 0; if (speed) sweep.table.closest('.trial-sheet').scrollTop += speed; }
  const row = sweepRow(sweep.x, Math.min(Math.max(y, (box?.top ?? y) + 2), (box?.bottom ?? y) - 2));
  if (row && sweep.table.contains(row) && (sweep.moved || Number(row.dataset.row) !== sweep.start)) {
    if (!sweep.moved) { sweep.moved = true; document.documentElement.classList.add('trial-sweeping'); getSelection()?.removeAllRanges(); }
    sweepTo(row);
  }
  sweep.frame = requestAnimationFrame(sweepFrame);
}
// ---------- Kéo thả dòng (0.57.0) ----------
// ⠿ in the # column: drag a row up or down to put it where it should be; with rows picked, dragging one of them moves
// them all, in their order. A blue line shows where they go; the sheet scrolls near its edges. Saved (Ctrl+Z goes
// back); a Mốc stays where it was, and dropping just under a row with a Mốc keeps the rows above the divider.
let drag = null;
function dragFrame() {
  if (!drag) return;
  const sheet = drag.table.closest('.trial-sheet'), box = sheet && boxOf(sheet), y = drag.y;
  if (box) { const edge = 44, speed = y < box.top + edge ? -Math.ceil((box.top + edge - y) / 4) : y > box.bottom - edge ? Math.ceil((y - box.bottom + edge) / 4) : 0; if (speed) sheet.scrollTop += speed; }
  const row = sweepRow(drag.x, Math.min(Math.max(y, (box?.top ?? y) + 2), (box?.bottom ?? y) - 2));
  if (row && drag.table.contains(row)) {
    const id = Number(row.dataset.row), rect = boxOf(row), after = y > rect.top + rect.height / 2;
    const target = drag.ids.has(id) ? null : id;
    if (target !== drag.target || after !== drag.after) {
      drag.table.querySelectorAll('.drop-before, .drop-after').forEach(tr => tr.classList.remove('drop-before', 'drop-after'));
      drag.target = target; drag.after = after; if (target !== null) row.classList.add(after ? 'drop-after' : 'drop-before');
    }
  }
  drag.frame = requestAnimationFrame(dragFrame);
}
function dropRows(view, ids, target, after) {
  const moving = view.rows.filter(r => ids.has(r.id)); if (!moving.length) return;
  const anchor = view.rows.find(r => r.id === target); if (!anchor || ids.has(target)) return;
  label(`di chuyển ${moving.length} dòng`);
  const markHere = after && anchor.mark_at; // dropped right above a divider: they stay above it
  carryMarks(view, ids);
  const fresh = view.rows.filter(r => ids.has(r.id)); let rest = view.rows.filter(r => !ids.has(r.id));
  if (markHere) { const was = rest.find(r => r.id === target), mark = { mark_at: was.mark_at, ...(was.mark_label ? { mark_label: was.mark_label } : {}) }; rest = rest.map(r => r.id === target ? (({ mark_at, mark_label, ...x }) => x)(r) : r); fresh[fresh.length - 1] = { ...fresh.at(-1), ...mark }; }
  const at = rest.findIndex(r => r.id === target) + (after ? 1 : 0);
  view.rows = [...rest.slice(0, at), ...fresh, ...rest.slice(at)];
  writeRows(view); renderArea(view);
  view.ctx.toast(`Đã di chuyển ${moving.length} dòng.`, 2500);
}
// ⇡ Lên đầu / ⇣ Xuống cuối for the rows picked.
function moveEdge(view, top) {
  const ids = new Set(view.selected), rows = sheetRows(view).filter(r => !ids.has(r.id)); if (!ids.size || !rows.length) return;
  dropRows(view, ids, top ? rows[0].id : rows.at(-1).id, !top);
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', event => {
    const grip = event.target.closest?.('[data-trial-grip]');
    if (!grip || drag || sweep || !active?.container.contains(grip) || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    const view = active, id = Number(grip.dataset.trialGrip), ids = view.selected.has(id) ? sheetRows(view).filter(r => view.selected.has(r.id)).map(r => r.id) : [id];
    drag = { view, table: grip.closest('.trial-grid'), ids: new Set(ids), ...localPoint(event), pointer: event.pointerId, target: null, after: false, frame: 0 };
    document.documentElement.classList.add('trial-dragging');
    for (const tr of drag.table.querySelectorAll('tbody tr[data-row]')) if (drag.ids.has(Number(tr.dataset.row))) tr.classList.add('is-dragging');
    drag.frame = requestAnimationFrame(dragFrame);
  });
  document.addEventListener('pointermove', event => { if (drag?.pointer === event.pointerId) { Object.assign(drag, localPoint(event)); event.preventDefault(); } }, { passive: false });
  const dragEnd = event => {
    if (drag?.pointer !== event.pointerId) return;
    const { view, ids, target, after, table, frame } = drag; drag = null; cancelAnimationFrame(frame);
    document.documentElement.classList.remove('trial-dragging');
    table.querySelectorAll('.drop-before, .drop-after, .is-dragging').forEach(tr => tr.classList.remove('drop-before', 'drop-after', 'is-dragging'));
    if (event.type === 'pointerup' && target !== null && view === active) dropRows(view, ids, target, after);
  };
  document.addEventListener('pointerup', dragEnd); document.addEventListener('pointercancel', dragEnd);
}
if (typeof document !== 'undefined') {
  document.documentElement.classList.toggle('trial-sweep', sweepMode());
  document.addEventListener('pointerdown', event => {
    if (sweep || !sweepMode() || !active?.container.isConnected || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const row = event.target.closest?.('.trial-grid tbody tr[data-row]'); if (!row || !active.container.contains(row)) return;
    if (event.target.closest('input,textarea,select,[contenteditable="true"],[data-trial-col-grip],[data-trial-grip]')) return;
    if (event.pointerType === 'touch' && !event.target.closest('td.trial-num')) return;
    if (event.pointerType !== 'touch') event.preventDefault(); // no text selection; a click still copies
    sweep = { view: active, table: row.closest('.trial-grid'), start: Number(row.dataset.row), base: event.ctrlKey || event.metaKey ? new Set(active.selected) : new Set(), ...localPoint(event), moved: false, pointer: event.pointerId, frame: 0 };
    sweep.frame = requestAnimationFrame(sweepFrame);
  });
  document.addEventListener('pointermove', event => { if (sweep?.pointer === event.pointerId) { Object.assign(sweep, localPoint(event)); if (sweep.moved) event.preventDefault(); } }, { passive: false });
  const sweepEnd = event => {
    if (sweep?.pointer !== event.pointerId) return;
    cancelAnimationFrame(sweep.frame); document.documentElement.classList.remove('trial-sweeping');
    if (sweep.moved) { sweptClick = true; setTimeout(() => { sweptClick = false; }, 0); }
    sweep = null;
  };
  document.addEventListener('pointerup', sweepEnd); document.addEventListener('pointercancel', sweepEnd);
  // The click that ends a sweep is not a click on a cell (no copy, no tick).
  document.addEventListener('click', event => { if (sweptClick) { sweptClick = false; event.preventDefault(); event.stopPropagation(); } }, true);
  // Ctrl+Z / ⌘Z: undo; Ctrl+Y, Ctrl+Shift+Z / ⇧⌘Z: redo (a text field keeps its own).
  document.addEventListener('keydown', event => {
    if (!active?.container.isConnected || !(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
    if (event.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
    const key = event.key.toLowerCase(), redo = key === 'y' || (key === 'z' && event.shiftKey);
    // Ctrl+C / ⌘C with rows picked (ticked or swept) and no text selected: copies those rows like Copy dòng, tab-separated.
    if (key === 'c' && !event.shiftKey && active.selected?.size && !String(getSelection?.() || '').trim()) { event.preventDefault(); bulk(active, 'copy'); return; }
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault(); travel(active, !redo);
  });
}
// ---------- Toàn màn hình (0.49.0) ----------
// The icon at the end of the bar: only Dán danh sách and the sheet fill the screen (no sidebar, header or Thống kê),
// with the browser's own full screen where it has one (not on iPhone). Esc leaves the browser's full screen first,
// then this; the icon leaves both, and so does opening another page.
let focusMode = false;
const FOCUS_ICONS = { on: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', off: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>' };
const focusButton = () => `<button type="button" class="icon-button trial-focus-toggle" data-trial-focus aria-pressed="${focusMode}" title="${focusMode ? 'Thoát toàn màn hình' : 'Toàn màn hình: chỉ hiện bảng'}" aria-label="${focusMode ? 'Thoát toàn màn hình' : 'Toàn màn hình'}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${FOCUS_ICONS[focusMode ? 'off' : 'on']}</svg></button>`;
function setFocus(on) {
  focusMode = on;
  if (typeof document === 'undefined') return;
  // On a phone (0.75.0) the sheet shows as on a computer, sideways: html.trial-desk turns the cards back into the table.
  const phone = on && isPhone(), root = document.documentElement, desk = root.classList.contains('trial-desk');
  // The first account in sight, to show it again once the sheet changes between cards and table.
  const sheet = active?.container.querySelector('.trial-sheet'), headOf = el => el.querySelector('thead')?.offsetHeight || 0;
  const seen = phone !== desk && sheet ? [...sheet.querySelectorAll('tbody tr[data-row]')].find(tr => tr.offsetTop + tr.offsetHeight > sheet.scrollTop + headOf(sheet))?.dataset.row : null;
  root.classList.toggle('trial-focus', on);
  root.classList.toggle('trial-desk', phone);
  for (const button of document.querySelectorAll('[data-trial-focus]')) button.outerHTML = focusButton();
  // Cards ⇄ table: draw the sheet again so the columns get their widths as a table (0.75.1).
  if (phone !== desk && active && !active.lock && active.rows && active.container.querySelector('.trial-area')) {
    renderArea(active);
    const sheetNow = active.container.querySelector('.trial-sheet'), row = seen && sheetNow?.querySelector(`tbody tr[data-row="${seen}"]`);
    if (sheetNow && row) sheetNow.scrollTop = Math.max(0, row.offsetTop - headOf(sheetNow));
  }
  if (on) {
    browserFull(true, phone);
    document.querySelector('[data-trial-focus]')?.focus({ preventScroll: true });
  } else browserFull(false);
}
// The browser's own full screen, where it has one. Android turns the screen for real once in it; where it can't
// (iPhone, locked rotation) the CSS turns the sheet.
function browserFull(on, phone = false) {
  if (on) {
    try { Promise.resolve(document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })).then(() => phone && screen.orientation?.lock?.('landscape')).catch(() => {}); } catch { /* not here: the page alone */ }
  } else {
    try { screen.orientation?.unlock?.(); } catch { /* nothing locked */ }
    if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {});
  }
}
// A phone: a touch screen whose short side is under 600 px (tablets keep their own layout).
const isPhone = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => { if (focusMode && !/^#trial\/[^/]+/.test(location.hash)) setFocus(false); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !focusMode || document.fullscreenElement || document.querySelector('dialog[open]')) return;
    if (event.target.closest?.('input,textarea,select,[contenteditable="true"]')) return; // Esc there belongs to the field
    setFocus(false);
  });
}
// ---------- Độ rộng cột (0.49.0; 0.49.1: the sheet stays full width) ----------
// Each column (but # and the buttons) has a grip on its right edge: drag it (mouse or finger), or ← → on it; a double
// click puts that column back. Widths are kept on this device (screens differ) for every flow. Once one is set the
// sheet uses these widths (table-layout: fixed; the others keep the width they had, long text cut with "…"): narrower
// than the sheet, they grow together in proportion until it is full (# and the buttons keep theirs), so there is no
// gap on the right, in Toàn màn hình too; wider, the sheet scrolls. The dragged edge follows the pointer; the other
// columns give or take the room.
const WIDTHS_KEY = 'family-trial-cols', MIN_COL = 48, MAX_COL = 900, OWN_WIDTH = new Set(['num', 'actions']);
const clampWidth = width => Number.isFinite(width) ? Math.min(MAX_COL, Math.max(MIN_COL, Math.round(width))) : null;
function savedWidths() { try { const value = JSON.parse(localStorage.getItem(WIDTHS_KEY) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; } }
function saveWidths(widths) { try { if (Object.keys(widths).length) localStorage.setItem(WIDTHS_KEY, JSON.stringify(widths)); else localStorage.removeItem(WIDTHS_KEY); } catch { /* private mode: this visit only */ } }
const headCell = (key, label, cls = '', extra = '') => `<th data-col="${key}"${cls ? ` class="${cls}"` : ''}>${label}${extra}<span class="trial-col-grip" data-trial-col-grip="${key}" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Độ rộng cột ${label}: kéo, hoặc phím mũi tên trái phải; bấm đúp để về mặc định" title="Kéo để đổi độ rộng cột · bấm đúp để về mặc định"></span></th>`;
const headsOf = table => [...table.tHead.rows[0].cells];
// The room the sized columns share: the sheet's inside width less # and the buttons.
function roomOf(table, widths) {
  const heads = headsOf(table), sheet = table.closest('.trial-sheet');
  return (sheet?.clientWidth || 0) - widths.reduce((sum, width, i) => sum + (OWN_WIDTH.has(heads[i]?.dataset.col) ? width : 0), 0);
}
// The widths shown for the widths set: grown in proportion to fill the room, the pixels lost to rounding on the
// widest column (where they show least).
function shownWidths(table, widths) {
  const heads = headsOf(table), room = roomOf(table, widths), sized = widths.reduce((sum, width, i) => sum + (OWN_WIDTH.has(heads[i]?.dataset.col) ? 0 : width), 0);
  if (!sized || room <= sized) return widths.slice();
  let left = room, widest = -1;
  const shown = widths.map((width, i) => { if (OWN_WIDTH.has(heads[i]?.dataset.col)) return width; const value = Math.floor(width * room / sized); left -= value; return value; });
  shown.forEach((width, i) => { if (!OWN_WIDTH.has(heads[i]?.dataset.col) && (widest < 0 || width > shown[widest])) widest = i; });
  shown[widest] += left;
  return shown;
}
// Set through element.style: the page's Content-Security-Policy refuses style="" in markup.
function fixWidths(table, widths) {
  const shown = shownWidths(table, widths);
  let group = table.querySelector('colgroup');
  if (!group) { group = document.createElement('colgroup'); table.prepend(group); }
  while (group.children.length < shown.length) group.append(document.createElement('col'));
  while (group.children.length > shown.length) group.lastElementChild.remove();
  shown.forEach((width, i) => { group.children[i].style.width = width + 'px'; });
  table.style.width = shown.reduce((sum, width) => sum + width, 0) + 'px';
  table.classList.add('trial-grid-fixed');
  table.trialWidths = widths.slice();
  // The sheet wider or narrower later (the window, Toàn màn hình): fill it again. One watch per table, from its
  // first fixed widths (a drag or a redraw), let go when the table is redrawn (renderArea) or the page closes.
  const sheet = table.closest('.trial-sheet');
  if (sheet && !table.trialWatch && typeof ResizeObserver !== 'undefined') {
    let width = sheet.clientWidth;
    table.trialWatch = new ResizeObserver(() => { if (sheet.clientWidth !== width && !resize && table.isConnected) { width = sheet.clientWidth; fixWidths(table, table.trialWidths); } });
    table.trialWatch.observe(sheet);
  }
}
function applyWidths(view) {
  const table = view.container.querySelector('.trial-grid'), saved = savedWidths(); if (!table) return;
  // Phone cards hide the header: its widths read 0 there, and fixed at 0 the table came out broken in Toàn màn hình
  // ngang (0.75.1). The widths are set when the table shows as a table (setFocus draws it again).
  if (!table.tHead?.offsetHeight) return;
  const heads = headsOf(table);
  if (heads.some(th => clampWidth(saved[th.dataset.col]))) fixWidths(table, heads.map(th => clampWidth(saved[th.dataset.col]) ?? (th.offsetWidth || MIN_COL)));
}
let resize = null;
// The dragged column to show `target` px: its own width when the columns fill the room as they are, else the width
// that, grown with the others, comes to `target` (the others then give or take the room).
function resizeTo(target) {
  const { table, index, widths } = resize, heads = headsOf(table), shown = clampWidth(target);
  const room = roomOf(table, widths), others = widths.reduce((sum, width, i) => sum + (i === index || OWN_WIDTH.has(heads[i]?.dataset.col) ? 0 : width), 0);
  widths[index] = others + shown >= room ? shown : clampWidth(shown * others / (room - shown));
  fixWidths(table, widths);
}
function resizeSave() {
  const { table, widths } = resize, saved = savedWidths();
  headsOf(table).forEach((th, i) => { if (!OWN_WIDTH.has(th.dataset.col)) saved[th.dataset.col] = widths[i]; });
  saveWidths(saved);
}
function resizeStart(grip) {
  const th = grip.closest('th'), table = th?.closest('.trial-grid'); if (!table) return null;
  const heads = headsOf(table);
  resize = { table, index: heads.indexOf(th), widths: table.trialWidths?.length === heads.length ? table.trialWidths.slice() : heads.map(cell => cell.offsetWidth), grip };
  fixWidths(table, resize.widths);
  resize.shown = th.offsetWidth;
  return resize;
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', event => {
    const grip = event.target.closest?.('[data-trial-col-grip]');
    if (!grip || resize || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault(); event.stopPropagation();
    if (!resizeStart(grip)) return;
    Object.assign(resize, { pointer: event.pointerId, x: localPoint(event).x, start: resize.widths[resize.index] });
    try { grip.setPointerCapture(event.pointerId); } catch { /* the window still gets the moves */ }
    document.documentElement.classList.add('trial-resizing'); grip.classList.add('is-active');
  });
  document.addEventListener('pointermove', event => { if (resize?.pointer === event.pointerId) { event.preventDefault(); resizeTo(resize.shown + localPoint(event).x - resize.x); } }, { passive: false });
  const resizeEnd = event => {
    if (resize?.pointer !== event.pointerId) return;
    if (resize.widths[resize.index] !== resize.start) resizeSave();
    resize.grip.classList.remove('is-active'); document.documentElement.classList.remove('trial-resizing'); resize = null;
  };
  document.addEventListener('pointerup', resizeEnd); document.addEventListener('pointercancel', resizeEnd);
  // A double click: back to the width it would have by itself (the others keep theirs).
  document.addEventListener('dblclick', event => {
    const grip = event.target.closest?.('[data-trial-col-grip]'); if (!grip || !active) return;
    const saved = savedWidths(), key = grip.dataset.trialColGrip, table = grip.closest('.trial-grid'); delete saved[key];
    if (table?.trialWidths && Object.keys(saved).length) headsOf(table).forEach((th, i) => { if (!OWN_WIDTH.has(th.dataset.col) && th.dataset.col !== key) saved[th.dataset.col] ??= table.trialWidths[i]; });
    saveWidths(saved); renderArea(active);
  });
  document.addEventListener('keydown', event => {
    const grip = event.target.closest?.('[data-trial-col-grip]');
    if (!grip || resize || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    if (!resizeStart(grip)) return;
    resizeTo(resize.shown + (event.key === 'ArrowRight' ? 16 : -16)); resizeSave(); resize = null;
  });
}
function areaHtml(view, now) {
  const rows = sheetRows(view);
  if (!rows.length) return `<div class="trial-blank"><strong>Bảng đang trống.</strong><span>Bấm vào ô Dán danh sách ở trên rồi dán danh sách vào ô, hoặc bấm Nhập file .txt.</span>${view.rows.length ? '<span>Các tài khoản đã làm vẫn nằm trong Thống kê theo ngày ở dưới.</span>' : ''}</div>`;
  const cols = { ...columnsOf(rows), kept: view.flow === TRIAL_KEPT_FLOW }, list = visible(view);
  const head = `<tr><th class="trial-num" data-col="num"><label class="trial-pick-label"><input type="checkbox" class="trial-pick-all" aria-label="Chọn tất cả dòng đang hiện"><span>#</span></label></th>${headCell('mail', 'GMAIL', 'trial-mail')}${headCell('password', 'MẬT KHẨU')}${cols.recovery ? headCell('recovery', 'MAIL KHÔI PHỤC') : ''}${cols.secret ? headCell('secret', 'KHÓA 2FA') + headCell('code', 'MÃ 2FA', 'trial-code-head', ' <span class="trial-ttl" aria-live="off"></span>') : ''}${Array.from({ length: cols.extras }, (_, i) => headCell(`extra${i + 1}`, `KHÁC ${i + 1}`)).join('')}${cols.kept ? headCell('expires', 'HẾT HẠN') : ''}${headCell('status', 'XONG/LỖI')}${headCell('trial', 'TRIAL', 'trial-day-head')}${headCell('note', 'GHI CHÚ')}<th data-col="actions"></th></tr>`;
  view.sent = sentRows(view);
  const body = list.length ? list.map(({ row, n }) => rowHtml(view, row, n, cols, now)).join('') : `<tr><td class="trial-none" colspan="${7 + (cols.recovery ? 1 : 0) + (cols.secret ? 2 : 0) + cols.extras}">Không có dòng nào khớp.</td></tr>`;
  return `<div class="trial-sheet" tabindex="-1"><table class="trial-grid"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
}

// ---------- Thống kê theo ngày ----------
// Each day: how many ✓ and ✗, the accounts one per line (tab between columns, so pasting into Google
// Sheets fills the right cells), copy buttons for whole lines or Gmail only, and Xóa dòng lỗi.
const lineOf = (row, cols, withNote) => [row.email, row.password, ...(cols.recovery ? [row.recovery] : []), ...(cols.secret ? [row.secret] : []),
  ...Array.from({ length: cols.extras }, (_, i) => row.extras[i] || ''), ...(withNote ? [row.note] : [])].map(v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim()).join('\t').replace(/\t+$/, '');
export function trialGroupText(rows, status) {
  const list = rows.filter(r => r.status === status), cols = columnsOf(list), withNote = list.some(r => r.note.trim());
  return { count: list.length, lines: list.map(r => lineOf(r, cols, withNote)).join('\n'), mails: list.map(r => r.email).join('\n') };
}
function dayGroup(day, status) {
  const g = trialGroupText(day.rows, status), title = status === 'done' ? '✓ Xong' : '✗ Lỗi';
  if (!g.count) return '';
  return `<div class="trial-group trial-group-${status}"><div class="trial-group-head"><h4>${title} <b>${g.count}</b></h4><div class="row-actions"><button type="button" class="secondary tiny" data-trial-copy="${status}" data-day="${day.key}">Copy cả dòng</button><button type="button" class="secondary tiny" data-trial-copy="${status}-mail" data-day="${day.key}">Copy Gmail</button>${status === 'error' ? `<button type="button" class="danger tiny" data-trial-drop-errors="${day.key}">Xóa ${g.count} dòng lỗi</button>` : `<button type="button" class="danger tiny" data-trial-drop-done="${day.key}" title="Chọn một hoặc nhiều tài khoản để xóa (vào Mail trial lưu trữ)">Chọn để xóa</button>`}</div></div>`
    + `<textarea readonly wrap="off" spellcheck="false" rows="${Math.min(8, Math.max(2, g.count))}" aria-label="${title} ${escape(day.key)}">${escape(g.lines)}</textarea></div>`;
}
// Thống kê theo tháng (0.62.0), under the days: ✓ and ✗ of each month of this flow, newest first.
function monthsHtml(days, today) {
  const months = new Map();
  for (const day of days) { const key = day.key.slice(0, 7), m = months.get(key) || { days: 0, done: 0, error: 0 }, c = counts(day.rows); m.days++; m.done += c.done; m.error += c.error; months.set(key, m); }
  if (!months.size) return '';
  const rows = [...months].sort(([a], [b]) => b.localeCompare(a)).map(([key, m]) => {
    const [y, mo] = key.split('-'), all = m.done + m.error, current = key === today.slice(0, 7);
    // A number opens the accounts behind it (0.62.1).
    const n = (status, text, count) => count ? `<button type="button" class="trial-month-n" data-trial-month="${key}" data-status="${status}" title="Xem ${count} tài khoản">${text}</button>` : text;
    return `<tr${current ? ' class="is-current"' : ''}><th scope="row">Tháng ${Number(mo)}/${y}${current ? ' <span class="subtext">(tháng này)</span>' : ''}</th><td class="trial-n-done">${n('done', `✓ ${m.done}`, m.done)}</td><td class="trial-n-error">${n('error', `✗ ${m.error}`, m.error)}</td><td>${n('all', all, all)}</td><td>${m.days}</td><td>${(m.done / m.days).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</td><td>${all ? Math.round(m.error * 100 / all) : 0}%</td></tr>`;
  }).join('');
  return `<div class="trial-summary-head trial-months-head"><h2>Thống kê theo tháng</h2><span class="subtext">Cộng từ thống kê theo ngày ở trên.</span></div>`
    + `<div class="table-wrap"><table class="trial-months"><thead><tr><th>Tháng</th><th>Xong</th><th>Lỗi</th><th>Tổng</th><th>Số ngày làm</th><th>TB ✓ / ngày</th><th>Tỉ lệ lỗi</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function showMonth(view, key, status) {
  const rows = trialDays(view.rows).filter(d => d.key.startsWith(key + '-')).flatMap(d => d.rows), [y, mo] = key.split('-');
  const groups = (status === 'all' ? ['done', 'error'] : [status]).map(kind => {
    const g = trialGroupText(rows, kind), title = kind === 'done' ? '✓ Xong' : '✗ Lỗi'; if (!g.count) return '';
    return `<div class="trial-group trial-group-${kind}"><div class="trial-group-head"><h4>${title} <b>${g.count}</b></h4><div class="row-actions"><button type="button" class="secondary tiny" data-action="copy-info" data-copy="${escape(JSON.stringify(g.lines))}" data-copy-label="${g.count} dòng">Copy cả dòng</button><button type="button" class="secondary tiny" data-action="copy-info" data-copy="${escape(JSON.stringify(g.mails))}" data-copy-label="${g.count} Gmail">Copy Gmail</button></div></div>`
      + `<textarea readonly wrap="off" spellcheck="false" rows="${Math.min(14, Math.max(3, g.count))}" aria-label="${title} tháng ${Number(mo)}/${y}">${escape(g.lines)}</textarea></div>`;
  }).join('');
  view.ctx.modal(`Tháng ${Number(mo)}/${y} · ${status === 'done' ? '✓ Xong' : status === 'error' ? '✗ Lỗi' : 'Tất cả'}`, `<p class="subtext">Luồng «${escape(trialFlows()[view.flow]?.name || '')}». Mỗi dòng một tài khoản, cách nhau bằng tab (dán vào Google Sheets là ra đúng cột).</p><div class="trial-month-box">${groups || '<p>Không có tài khoản.</p>'}</div>`, () => {}, 'Đóng');
}
// ---------- Tìm kiếm nâng cao (0.74.0) ----------
// Paste many Gmail (one per line, or whole lines copied from anywhere: only the addresses are taken) and see every
// account found in all flows (sheet and Thống kê theo ngày) and in Mail trial lưu trữ, with all its details.
const ADV_MAX = 500;
const advEmails = text => [...new Set((String(text).match(/[^\s@<>()"',;|]+@[^\s@<>()"',;|]+\.[a-z]{2,}/gi) || []).map(e => e.toLowerCase()))].slice(0, ADV_MAX);
function advSources(view) {
  const list = [];
  for (const [key, flow] of Object.entries(trialFlows())) for (const r of key === view.flow ? view.rows : readRows(key)) list.push({ row: r, flow: key, flowName: flow.name, place: r.hidden ? 'Thống kê' : 'Bảng' });
  for (const r of readArchive()) list.push({ row: { ...trialRows([{ ...r, id: r.aid }])[0], family_id: r.family_id, archived_at: r.archived_at }, flow: r.flow, flowName: trialFlows()[r.flow]?.name || r.flow_name || '', place: 'Lưu trữ' });
  return list;
}
const advLine = row => [row.email, row.password, row.recovery, row.secret, ...(row.extras || [])].map(v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim()).join('\t').replace(/\t+$/, '');
// The results look like the sheet above (0.74.0): one row per account, in the order pasted; a mail not found is a red row.
function advTable(view, hits, now) {
  const found = hits.filter(h => !h.missing), [mark, aria] = { old: [' ↑', 'ascending'], new: [' ↓', 'descending'] }[advSort] || [' ↕', 'none'];
  const cols = { recovery: found.some(h => h.row.recovery), secret: found.some(h => h.row.secret), extras: Math.max(0, ...found.map(h => (h.row.extras || []).filter(Boolean).length ? h.row.extras.length : 0)) };
  const span = 6 + (cols.recovery ? 1 : 0) + (cols.secret ? 2 : 0) + cols.extras;
  const head = `<tr><th class="trial-num">#</th><th>GMAIL</th><th>MẬT KHẨU</th>${cols.recovery ? '<th>MAIL KHÔI PHỤC</th>' : ''}${cols.secret ? '<th>KHÓA 2FA</th><th>MÃ 2FA</th>' : ''}${Array.from({ length: cols.extras }, (_, i) => `<th>THÔNG TIN ${i + 1}</th>`).join('')}<th>XONG / LỖI</th><th aria-sort="${aria}"><button type="button" class="trial-adv-sort" data-trial-adv-sort title="Sắp xếp theo ngày trial">TRIAL${mark}</button></th><th>GHI CHÚ</th><th>Ở ĐÂU</th></tr>`;
  const body = hits.map((h, i) => {
    if (h.missing) return `<tr class="trial-adv-none"><td class="trial-num">${i + 1}</td><td class="trial-mail">${copyCell(h.missing, 'Gmail')}</td><td colspan="${span}"><span class="trial-adv-none-text">Không thấy trong Nháp trial</span></td></tr>`;
    const { row } = h, code = row.secret ? totpCode(keyBytes(view, row.secret), now) : '', issue = row.secret ? keyIssue(view, row.secret) : '';
    const where = h.place === 'Lưu trữ' ? `<a href="#archives">Lưu trữ</a> <span class="subtext">(${escape(h.flowName)})</span>` : `<a href="#trial/${escape(h.flow)}">${escape(h.flowName)}</a>${h.place === 'Thống kê' ? ' <span class="subtext">· Thống kê</span>' : ''}`;
    const status = row.status === 'done' ? '<span class="trial-adv-st is-done">✓ Xong</span>' : row.status === 'error' ? '<span class="trial-adv-st is-error">✗ Lỗi</span>' : '<span class="subtext">Chưa làm</span>';
    return `<tr${row.status ? ` class="is-${row.status}"` : ''}><td class="trial-num">${i + 1}</td><td class="trial-mail">${copyCell(row.email, 'Gmail')}</td><td class="trial-pass">${copyCell(row.password, 'mật khẩu', ' mono')}</td>`
      + (cols.recovery ? `<td>${copyCell(row.recovery, 'mail khôi phục')}</td>` : '')
      + (cols.secret ? `<td class="trial-key${issue ? ' is-bad' : ''}">${copyCell(row.secret, 'khóa 2FA', ' mono', row.secret ? keyShown(row.secret) : '')}</td><td>${code ? `<button type="button" class="trial-code" data-action="copy-info" data-copy="${escape(JSON.stringify(code))}" data-copy-label="mã 2FA" data-adv-secret="${escape(row.secret)}">${codeText(code)}</button>` : '<span class="trial-empty">—</span>'}</td>` : '')
      + Array.from({ length: cols.extras }, (_, k) => `<td>${copyCell((row.extras || [])[k] || '', 'thông tin')}</td>`).join('')
      + `<td>${status}</td><td class="trial-ngay">${trialDayHtml(row)}</td><td class="trial-adv-note">${copyCell(row.note, 'ghi chú')}</td><td class="trial-adv-where">${where}${row.family_id ? ` <a class="badge blue" href="#vault/${Number(row.family_id)}">Đã vào Kho</a>` : ''}</td></tr>`;
  }).join('');
  return `<div class="trial-adv-wrap"><table class="trial-grid trial-adv-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
}
// Order, day and full screen of the results (0.77.0). The table, the copy buttons and the report all follow them.
let advSort = 'paste', advDay = '', advFull = false;
const ADV_NO_DAY = 'none';
const hitDay = hit => hit.row?.status === 'done' && hit.row.status_at ? trialDay(hit.row.status_at) : '';
// sort: 'paste' (as pasted), 'old' or 'new' (by the ✓ day; without one always last). day: '' all, 'none' without a day, or yyyy-mm-dd.
export function trialAdvView(hits, sort = 'paste', day = '') {
  const list = day ? hits.filter(h => (hitDay(h) || ADV_NO_DAY) === day) : hits.slice();
  if (sort === 'paste') return list;
  return list.sort((a, b) => { const x = hitDay(a), y = hitDay(b); return !x || !y ? !x - !y : (sort === 'old' ? 1 : -1) * x.localeCompare(y); });
}
// The report for a partner: the total (the ✓ mails; the others are named beside it), ✓ per day, then the mails by result. Only the Gmail, result and day go in it: never
// a password, 2FA key, recovery mail, note or flow name. A mail in several places counts once, by its latest ✓ / ✗.
export function trialReport(hits, sort = 'paste', day = '', now = Date.now()) {
  const latest = new Map();
  for (const h of hits) {
    const key = (h.missing || h.row.email).toLowerCase(), old = latest.get(key), at = x => x.row?.status && Date.parse(x.row.status_at) || 0;
    if (!old || at(h) > at(old)) latest.set(key, h);
  }
  const list = trialAdvView([...latest.values()], sort, day), vn = key => key.split('-').reverse().join('/');
  const of = status => list.filter(h => !h.missing && h.row.status === status), done = of('done');
  const others = [['Lỗi', of('error')], ['Chưa làm', of('')], ['Không thấy', list.filter(h => h.missing)]].filter(([, rows]) => rows.length);
  const days = new Map(); for (const h of done) { const d = hitDay(h); if (d) days.set(d, (days.get(d) || 0) + 1); }
  const lines = ['BÁO CÁO KẾT QUẢ TRIAL', `Ngày lập: ${vn(trialDay(now))}`, ...(day ? [`Chỉ gồm: ${day === ADV_NO_DAY ? 'mail không có ngày trial' : `ngày trial ${vn(day)}`}`] : []), '', `Tổng số ${done.length} mail`];
  if (others.length) lines.push(`Ngoài ra: ${others.map(([name, rows]) => `${rows.length} ${name.toLowerCase()}`).join(', ')}`);
  if (days.size) lines.push('', 'SỐ MAIL THEO NGÀY TRIAL', ...[...days].sort(([a], [b]) => a.localeCompare(b)).map(([d, n]) => `- ${vn(d)}: ${n}`));
  for (const [title, rows] of [[`TỔNG SỐ ${done.length} MAIL`, done], ...others.map(([name, rows]) => [`${name.toUpperCase()} (${rows.length})`, rows])])
    if (rows.length) lines.push('', title, ...rows.map(h => `${h.missing || h.row.email}${hitDay(h) ? ` - ${vn(hitDay(h))}` : ''}`));
  return lines;
}
function advHits(view, text) {
  const byMail = new Map(); for (const s of advSources(view)) { const k = s.row.email.toLowerCase(); if (!byMail.has(k)) byMail.set(k, []); byMail.get(k).push(s); }
  return advEmails(text).flatMap(e => byMail.get(e) || [{ missing: e }]);
}
const advMails = hits => { const seen = new Set(); return hits.filter(h => { const key = (h.missing || h.row.email).toLowerCase(); return !seen.has(key) && seen.add(key); }); }; // each mail once: its first place
function advResults(view, text) {
  const all = advHits(view, text); if (!all.length) return '<p class="subtext">Chưa thấy Gmail nào trong ô. Mỗi dòng một mail (dán nguyên dòng cũng được).</p>';
  const days = new Map(); for (const h of all) { const d = hitDay(h) || ADV_NO_DAY; days.set(d, (days.get(d) || 0) + 1); }
  if (advDay && !days.has(advDay)) advDay = '';
  const hits = trialAdvView(all, advSort, advDay), mails = advMails(all), lost = mails.filter(h => h.missing).length;
  const shown = advMails(hits), found = shown.filter(h => !h.missing), missing = shown.filter(h => h.missing).map(h => h.missing);
  const copy = (value, label, text) => value ? `<button type="button" class="secondary tiny" data-action="copy-info" data-copy="${escape(JSON.stringify(value))}" data-copy-label="${escape(label)}">${text}</button>` : '';
  const option = (value, text, current) => `<option value="${value}"${value === current ? ' selected' : ''}>${text}</option>`;
  const dayOptions = [...days].filter(([d]) => d !== ADV_NO_DAY).sort(([a], [b]) => b.localeCompare(a)).map(([d, n]) => option(d, `${d.split('-').reverse().join('/')} (${n})`, advDay)).join('');
  const fullTitle = advFull ? 'Thoát toàn màn hình' : 'Xem kết quả toàn màn hình';
  return `<div class="trial-adv-head"><span>Tìm <b>${mails.length}</b> mail: thấy <b class="trial-n-done">${mails.length - lost}</b>${lost ? ` · không thấy <b class="trial-n-error">${lost}</b>` : ''}${advDay ? ` · đang hiện <b>${shown.length}</b>` : ''}</span><span class="row-actions">${copy(found.map(h => advLine(h.row)).join('\n'), found.length + ' dòng', 'Copy cả dòng')}${copy(found.map(h => h.row.email.toLowerCase()).join('\n'), found.length + ' Gmail', 'Copy Gmail thấy')}${copy(missing.join('\n'), missing.length + ' Gmail', 'Copy Gmail không thấy')}</span></div>`
    + `<div class="trial-adv-tools"><label>Sắp xếp <select id="trial-adv-sort">${option('paste', 'Thứ tự đã dán', advSort)}${option('old', 'Ngày trial: cũ → mới', advSort)}${option('new', 'Ngày trial: mới → cũ', advSort)}</select></label>`
    + `<label>Ngày trial <select id="trial-adv-day">${option('', 'Tất cả', advDay)}${dayOptions}${days.has(ADV_NO_DAY) ? option(ADV_NO_DAY, `Không có ngày (${days.get(ADV_NO_DAY)})`, advDay) : ''}</select></label>`
    + `<span class="row-actions"><button type="button" class="secondary tiny" data-trial-adv-report title="File .txt ngắn gọn để gửi đối tác: chỉ có Gmail, kết quả và ngày trial (không có mật khẩu, 2FA, ghi chú)">⬇ Tải báo cáo</button><button type="button" class="icon-button trial-focus-toggle trial-adv-full" data-trial-adv-full aria-pressed="${advFull}" title="${fullTitle}" aria-label="${fullTitle}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${FOCUS_ICONS[advFull ? 'off' : 'on']}</svg></button></span></div>`
    + advTable(view, hits, Date.now());
}
// Draws the results again after a change of order, day or full screen, the focus back on the control used.
function advRedraw(view, focus) {
  const out = view?.container.querySelector('.trial-adv-out'); if (!out || !advShown) return;
  out.innerHTML = advResults(view, advText); out.querySelector(focus)?.focus({ preventScroll: true });
}
function advReport(view) {
  const lines = trialReport(advHits(view, advText), advSort, advDay), at = new Date().toISOString();
  const name = `bao-cao-trial-${advDay && advDay !== ADV_NO_DAY ? `ngay-${advDay}` : trialDay(at)}.txt`;
  saveText(lines, name);
  const kept = trialWrite(TRIAL_REPORTS, { entries: trialReportAdd(reportEntries(), { id: Date.now() * 1000 + Math.floor(Math.random() * 1000), at, name, text: lines.join('\n') }) });
  view.ctx.toast(kept ? 'Đã tải báo cáo và lưu vào Lịch sử báo cáo.' : 'Đã tải báo cáo, nhưng chưa lưu được vào Lịch sử báo cáo (Nháp trial đang khóa).', kept ? 5000 : 8000);
}
// Lịch sử báo cáo (0.78.0): every report downloaded, kept as it was in the Kho (all devices see it), until deleted.
const reportEntries = () => trialDoc(TRIAL_REPORTS)?.entries || [];
function reportHtml(entry) {
  const text = String(entry.text || ''), total = text.split('\n').filter(l => /^(Tổng số |Ngoài ra: |Chỉ gồm: )/.test(l)).join(' · ');
  const when = new Date(entry.at).toLocaleString('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  return `<li class="trial-log-entry"><div class="trial-log-head"><strong>${escape(when)}</strong><span class="subtext">${escape(total)}</span></div>`
    + `<details class="trial-report-view"><summary>Xem nội dung</summary><pre>${escape(text)}</pre></details>`
    + `<div class="row-actions"><button type="button" class="secondary tiny" data-report-save="${Number(entry.id)}">⬇ Tải lại</button><button type="button" class="secondary tiny" data-action="copy-info" data-copy="${escape(JSON.stringify(text))}" data-copy-label="báo cáo">Copy</button><button type="button" class="danger tiny" data-report-drop="${Number(entry.id)}">Xóa</button></div></li>`;
}
function showReports(view) {
  const html = () => { const list = [...reportEntries()].sort((a, b) => b.id - a.id); return list.length
    ? `<div class="trial-report-top"><p class="subtext">${list.length} báo cáo, mới nhất trước (giữ tối đa ${TRIAL_REPORTS_MAX} bản gần nhất). Nội dung giữ nguyên như lúc tải.</p><button type="button" class="danger tiny" data-report-drop="all">Xóa tất cả</button></div><ol class="trial-log">${list.map(reportHtml).join('')}</ol>`
    : '<p>Chưa có báo cáo nào. Mỗi lần bấm Tải báo cáo, file được lưu vào đây.</p>'; };
  view.ctx.modal('Lịch sử báo cáo', `<div class="trial-log-box">${html()}</div>`, () => {}, 'Đóng');
  const box = document.querySelector('#modal-fields .trial-log-box');
  box?.addEventListener('click', event => {
    const again = event.target.closest('[data-report-save]'), drop = event.target.closest('[data-report-drop]');
    if (again) { const entry = reportEntries().find(e => e.id === Number(again.dataset.reportSave)); if (entry) saveText(entry.text.split('\n'), entry.name); return; }
    if (!drop) return;
    // Tap twice: a report deleted is gone for good.
    if (!drop.dataset.sure) { drop.dataset.sure = '1'; const text = drop.textContent; drop.textContent = 'Bấm lần nữa để xóa'; setTimeout(() => { if (drop.isConnected) { delete drop.dataset.sure; drop.textContent = text; } }, 4000); return; }
    const id = drop.dataset.reportDrop, entries = id === 'all' ? [] : reportEntries().filter(e => e.id !== Number(id));
    if (!trialWrite(TRIAL_REPORTS, { entries })) { view.ctx.toast(LOCKED_SAVE, 10000); return; }
    const top = box.scrollTop; box.innerHTML = html(); box.scrollTop = top;
  });
}
function setAdvFull(on) {
  if (advFull === on) return;
  const top = active?.container.querySelector('.trial-adv-wrap')?.scrollTop || 0;
  advFull = on; document.documentElement.classList.toggle('trial-adv-full-on', on);
  advRedraw(active, '[data-trial-adv-full]');
  const wrap = active?.container.querySelector('.trial-adv-wrap'); if (wrap) wrap.scrollTop = top;
  browserFull(on, on && isPhone());
}
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => setAdvFull(false));
  // One Esc is enough: leaving the browser's full screen closes this too.
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setAdvFull(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && advFull && !document.querySelector('dialog[open]')) setAdvFull(false); });
}
// A fold like Dán danh sách (closed until tapped); what was pasted and found stays while the page is open.
let advText = '', advShown = false;
function advBoxHtml(view) {
  return `<details class="card trial-adv-box"${view.advOpen ? ' open' : ''}><summary><span class="trial-input-title">🔍 Tìm kiếm nâng cao</span><span class="subtext">Bấm để mở: dán nhiều Gmail, tìm cùng lúc trong mọi luồng, thống kê và Mail trial lưu trữ.</span></summary>`
    + `<div class="trial-adv"><textarea id="trial-adv-input" rows="4" spellcheck="false" autocomplete="off" aria-label="Danh sách Gmail cần tìm" placeholder="Mỗi dòng một Gmail (dán nguyên dòng tài khoản cũng được), tối đa ${ADV_MAX}:&#10;abc@gmail.com&#10;xyz@gmail.com">${escape(advText)}</textarea>`
    + `<div class="trial-adv-actions"><button type="button" class="primary" data-trial-adv-go>🔍 Tìm kiếm</button><button type="button" class="secondary tiny" data-trial-adv-clear>Xóa</button><button type="button" class="secondary tiny" data-trial-reports title="Các báo cáo đã tải: xem, tải lại, copy, xóa">🕘 Lịch sử báo cáo</button><span class="trial-adv-count" aria-live="polite">${advCount(advText)}</span><span class="subtext">Ctrl + Enter để tìm</span></div>`
    + `<div class="trial-adv-out" aria-live="polite">${advShown ? advResults(view, advText) : ''}</div></div></details>`;
}
// Counts while typing or pasting: one non-empty line is one mail (0.74.1).
const advCount = text => { const n = String(text).split(/\r?\n/).filter(l => l.trim()).length; return n ? `<b>${n}</b> mail` : ''; };
function advGo(view) {
  const input = view.container.querySelector('#trial-adv-input'), out = view.container.querySelector('.trial-adv-out'); if (!input || !out) return;
  advText = input.value; advShown = true; advDay = ''; out.innerHTML = advResults(view, advText);
}
function advClear(view) {
  advText = ''; advShown = false; advDay = '';
  const input = view.container.querySelector('#trial-adv-input'), out = view.container.querySelector('.trial-adv-out');
  if (input) { input.value = ''; input.focus(); } if (out) out.innerHTML = '';
}
function summaryHtml(view) {
  const days = trialDays(view.rows), sheet = counts(sheetRows(view)), today = trialDay(Date.now());
  const done = days.reduce((n, d) => n + d.rows.filter(r => r.status === 'done').length, 0), error = days.reduce((n, d) => n + d.rows.filter(r => r.status === 'error').length, 0);
  if (!view.openDays) view.openDays = new Set(days.length ? [days[0].key] : []);
  const head = `<div class="trial-summary-head"><h2>Thống kê theo ngày</h2><span class="trial-cap-line subtext">${capLine(view)}<button type="button" class="secondary tiny" data-trial-clean>🧹 Dọn thống kê cũ</button></span><span class="subtext">${days.length ? `Tổng <b>${done}</b> xong · <b>${error}</b> lỗi trong ${days.length} ngày` : 'Đánh dấu ✓ hoặc ✗ trong bảng là tài khoản vào thống kê của ngày hôm đó.'}</span></div>`
    + (sheet.all ? `<div class="trial-progress-line"><span class="subtext">Bảng hiện tại: đã làm <b>${sheet.done + sheet.error}/${sheet.all}</b>${sheet.todo ? ` · còn ${sheet.todo} chưa làm` : ''}</span><progress class="trial-progress" max="${sheet.all}" value="${sheet.done + sheet.error}" aria-label="Đã làm ${sheet.done + sheet.error} trên ${sheet.all}"></progress></div>` : '');
  const list = days.map(day => {
    const c = counts(day.rows);
    return `<details class="trial-day" data-day="${day.key}"${view.openDays.has(day.key) ? ' open' : ''}><summary><span class="trial-day-name">${escape(dayLabel(day.key, today))}</span><span class="trial-day-counts"><b class="trial-n-done">✓ ${c.done}</b><b class="trial-n-error">✗ ${c.error}</b><span class="subtext">${c.all} tài khoản</span></span></summary>`
      + `<div class="trial-day-body">${dayGroup(day, 'done')}${dayGroup(day, 'error')}</div></details>`;
  }).join('');
  return head + (list ? `<div class="trial-days">${list}</div>${monthsHtml(days, today)}<p class="subtext trial-summary-note">Mỗi dòng một tài khoản: Gmail, mật khẩu, mail khôi phục, khóa 2FA, ghi chú, cách nhau bằng tab (dán vào Google Sheets là ra đúng cột; dán lại vào Nháp trial cũng được). Thống kê lưu trong Kho, kể cả sau khi Xóa nháp.</p>` : '');
}
function renderSummary(view) {
  // The Mốc counts follow every ✓ / ✗ right away (0.71.5): a ✓ redraws only its own row, not the divider.
  view.container.querySelectorAll('.trial-mark-count[data-mark-id]').forEach(tag => { tag.innerHTML = markTally(markCount(view, Number(tag.dataset.markId))); });
  const box = view.container.querySelector('.trial-summary'); if (!box) return;
  box.innerHTML = summaryHtml(view); box.hidden = !view.rows.length;
}
async function copyText(view, text, message) {
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch { /* fall back below */ }
  if (!copied) {
    const buffer = document.createElement('textarea'); buffer.className = 'copy-buffer'; buffer.value = text; buffer.readOnly = true; document.body.append(buffer);
    try { buffer.select(); copied = document.execCommand('copy'); } catch { copied = false; } buffer.remove();
  }
  view.ctx.toast(copied ? message : 'Trình duyệt chặn sao chép: chọn chữ trong ô Thống kê rồi dùng Sao chép của máy.', copied ? 2500 : 8000);
}
// ✓ Xong of one day: pick one or more accounts to delete. They leave the statistics (and the sheet, if still there)
// for Khách lưu trữ → Mail trial lưu trữ, restorable; a Family made from one with Đưa về Kho stays in the Kho.
function dropDone(view, key) {
  const list = view.rows.filter(r => r.status === 'done' && trialDay(r.status_at) === key).sort((a, b) => a.status_at.localeCompare(b.status_at) || a.id - b.id); if (!list.length) return;
  const time = at => new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(new Date(at));
  const items = list.map(r => `<li><label class="trial-pick-item"><input type="checkbox" name="pick-${r.id}" value="1" data-trial-day-pick><span class="trial-pick-mail">${escape(r.email)}</span>`
    + `<span class="trial-pick-meta">✓ lúc ${escape(time(r.status_at))}${r.family_id ? ' · Đã vào Kho' : ''}${r.hidden ? '' : ' · còn trong bảng'}${r.note ? ' · ' + escape(r.note) : ''}</span></label></li>`).join('');
  view.ctx.modal(`Xóa tài khoản ✓ Xong ngày ${dateText(key)}`,
    `<p>Chọn một hoặc nhiều tài khoản. Tài khoản đã chọn rời Thống kê (và bảng, nếu còn trong bảng), ${goneTo(view.flow)}. Family đã tạo trong Kho giữ nguyên.</p>`
    + `<label class="check-label trial-pick-all-day"><input type="checkbox" data-trial-day-all> Chọn tất cả (${list.length})</label><ul class="trial-pick-list">${items}</ul>`,
    async data => {
      const ids = new Set(Object.keys(data).filter(k => k.startsWith('pick-')).map(k => Number(k.slice(5))));
      // The rows as they are now (another device may have changed them while the dialog was open).
      const rows = view.rows.filter(r => ids.has(r.id) && r.status === 'done' && trialDay(r.status_at) === key);
      if (!rows.length) throw Error('Chọn ít nhất một tài khoản để xóa.');
      label(`xóa ${rows.length} tài khoản ✓ ngày ${dateText(key)}`); if (!archiveRows(view, rows)) return;
      const drop = new Set(rows.map(r => r.id)); carryMarks(view, drop); view.rows = view.rows.filter(r => !drop.has(r.id)); view.selected.clear(); writeRows(view); renderArea(view);
      view.ctx.toast(`Đã xóa ${rows.length} tài khoản ✓ Xong${goneToast(view.flow)}`, 5000);
    }, 'Xóa tài khoản đã chọn');
}
// In that dialog: Chọn tất cả, and the number on the button.
function dayPicks(event) {
  const fields = document.querySelector('#modal-fields'), boxes = [...(fields?.querySelectorAll('[data-trial-day-pick]') || [])], all = fields?.querySelector('[data-trial-day-all]'); if (!boxes.length) return;
  if (event?.target === all) for (const box of boxes) box.checked = all.checked;
  const on = boxes.filter(b => b.checked).length;
  if (all) { all.checked = on === boxes.length; all.indeterminate = on > 0 && on < boxes.length; }
  const submit = document.querySelector('#modal-form button[type=submit]'); if (submit) submit.textContent = on ? `Xóa ${on} tài khoản` : 'Xóa tài khoản đã chọn';
}
function dropErrors(view, key) {
  const list = view.rows.filter(r => r.status === 'error' && trialDay(r.status_at) === key); if (!list.length) return;
  view.ctx.modal(`Xóa ${list.length} tài khoản lỗi?`, `<p>Các tài khoản bị đánh dấu ✗ ngày ${escape(key.split('-').reverse().join('/'))} rời thống kê và bảng, ${goneTo(view.flow)}.</p>`, async () => {
    label(`xóa ${list.length} tài khoản ✗ ngày ${dateText(key)}`); if (!archiveRows(view, list)) return;
    const drop = new Set(list.map(r => r.id)); carryMarks(view, drop); view.rows = view.rows.filter(r => !drop.has(r.id)); writeRows(view); renderArea(view); view.ctx.toast(`Đã xóa ${list.length} tài khoản lỗi${goneToast(view.flow)}`, 5000);
  }, 'Xóa dòng lỗi');
}

// ---------- Chọn dòng: one or many rows, then act on all of them ----------
function bulkHtml(view) {
  const n = view.selected.size; if (!n) return '';
  const others = Object.entries(trialFlows()).filter(([key]) => key !== view.flow), kho = khoFlow(view) ? pickedRows(view).filter(khoReady).length : 0;
  return `<strong class="trial-bulk-count">Đã chọn ${n}</strong><div class="trial-bulk-actions">`
    + (kho ? `<button type="button" class="primary tiny trial-bulk-kho" data-trial-bulk="kho" title="Mỗi tài khoản ✓ thành một Family mới, thông tin lưu vào Kho tài khoản">Đưa về Kho (${kho})</button>` : '')
    + (others.length > 1
      ? `<select class="trial-move" data-trial-move aria-label="Chuyển các dòng đã chọn sang luồng khác"><option value="">Chuyển sang luồng…</option>${others.map(([key, f]) => `<option value="${key}">${escape(f.name)}</option>`).join('')}</select>`
      : others.map(([key, f]) => `<button type="button" class="primary tiny" data-trial-bulk="move" data-to="${key}">Chuyển sang «${escape(f.name)}»</button>`).join(''))
    + `<button type="button" class="secondary tiny" data-trial-bulk="done">✓ Xong</button><button type="button" class="secondary tiny" data-trial-bulk="error">✗ Lỗi</button><button type="button" class="secondary tiny" data-trial-bulk="clear">Bỏ đánh dấu</button>`
    + `<button type="button" class="secondary tiny" data-trial-bulk="copy">Copy cả dòng</button><button type="button" class="secondary tiny" data-trial-bulk="copy-mail">Copy Gmail</button><button type="button" class="secondary tiny" data-trial-bulk="top" title="Đưa các dòng đã chọn lên đầu bảng">⇡ Lên đầu</button><button type="button" class="secondary tiny" data-trial-bulk="bottom" title="Đưa các dòng đã chọn xuống cuối bảng">⇣ Xuống cuối</button><button type="button" class="secondary tiny" data-trial-bulk="mark" title="Đặt mốc «Đã làm đến đây» dưới dòng chọn cuối cùng">⚑ Đặt mốc</button>`
    + `<button type="button" class="danger tiny" data-trial-bulk="delete">Xóa</button><button type="button" class="secondary tiny" data-trial-bulk="none">Bỏ chọn</button></div>`;
}
function syncPicks(view) {
  const bar = view.container.querySelector('.trial-bulk');
  // Quét chuột keeps the bar in place even with nothing picked, so the rows never move under the pointer mid-sweep.
  if (bar) { bar.innerHTML = view.selected.size ? bulkHtml(view) : sweepMode() ? '<span class="subtext">Quét chuột: giữ chuột trên một dòng rồi kéo lên, xuống để chọn nhiều dòng (giữ Ctrl để chọn thêm). Bấm một ô vẫn copy ô đó; Ctrl+C copy các dòng đã chọn.</span>' : ''; bar.hidden = !view.selected.size && !sweepMode(); }
  const boxes = [...view.container.querySelectorAll('.trial-pick')], all = view.container.querySelector('.trial-pick-all');
  for (const box of boxes) { const on = view.selected.has(Number(box.dataset.id)); box.checked = on; box.closest('tr')?.classList.toggle('is-picked', on); }
  if (all) { const on = boxes.filter(b => b.checked).length; all.checked = !!boxes.length && on === boxes.length; all.indeterminate = on > 0 && on < boxes.length; }
}
function pick(view, box, shift) {
  const id = Number(box.dataset.id), on = box.checked, ids = [...view.container.querySelectorAll('.trial-pick')].map(b => Number(b.dataset.id));
  const from = shift && view.lastPick != null ? ids.indexOf(view.lastPick) : -1, to = ids.indexOf(id);
  for (const one of from >= 0 && to >= 0 ? ids.slice(Math.min(from, to), Math.max(from, to) + 1) : [id]) on ? view.selected.add(one) : view.selected.delete(one);
  view.lastPick = id; syncPicks(view);
}
const pickedRows = view => sheetRows(view).filter(r => view.selected.has(r.id));
function bulk(view, action, button) {
  const rows = pickedRows(view); if (!rows.length) return;
  label(`${action === 'delete' ? 'xóa' : action === 'move' ? 'chuyển luồng' : 'sửa'} ${rows.length} dòng`);
  if (action === 'none') { view.selected.clear(); syncPicks(view); return; }
  if (action === 'kho') return toKho(view, rows);
  if (action === 'top' || action === 'bottom') return moveEdge(view, action === 'top');
  if (action === 'mark') {
    const ids = new Set(rows.map(r => r.id)), last = sheetRows(view).findLast(r => ids.has(r.id)); if (!last) return;
    view.selected.clear(); toggleMark(view, last.id, true); return;
  }
  if (action === 'copy' || action === 'copy-mail') {
    const cols = columnsOf(rows), withNote = rows.some(r => r.note.trim());
    copyText(view, action === 'copy' ? rows.map(r => lineOf(r, cols, withNote)).join('\n') : rows.map(r => r.email).join('\n'), `Đã copy ${rows.length} ${action === 'copy' ? 'dòng' : 'Gmail'}.`);
    return;
  }
  if (['done', 'error', 'clear'].includes(action)) {
    const now = new Date().toISOString();
    for (const row of rows) {
      if (action === 'clear') { row.status = ''; row.status_at = ''; continue; }
      if (row.status !== action) { row.status_at = row.status && row.status_at ? row.status_at : now; row.status = action; view.openDays?.add(trialDay(row.status_at)); }
    }
    writeRows(view); renderArea(view); view.ctx.toast(action === 'clear' ? `Đã bỏ đánh dấu ${rows.length} tài khoản.` : `Đã đánh dấu ${rows.length} tài khoản ${action === 'done' ? '✓ xong' : '✗ lỗi'}.`); return;
  }
  if (action === 'move') {
    const to = button.dataset.to, name = trialFlows()[to]?.name; if (!name) return;
    const result = trialMoveRows(view.rows, readRows(to), rows.map(r => r.id)), at = new Date().toISOString();
    for (const row of result.moved) { delete row.restored_at; delete row.mark_at; delete row.forever; if (to === TRIAL_KEPT_FLOW) row.kept_at = at; else delete row.kept_at; } // 45 days from now
    if (!result.moved.length) { view.ctx.toast(`Không chuyển được: ${result.skipped.length} Gmail này đã có ở «${name}».`, 8000); return; }
    // Both sheets are saved together, all or nothing.
    if (!writeStore(to, result.target)) { view.ctx.toast(LOCKED_SAVE, 10000); return; }
    view.rows = result.source; carryMarks(view, new Set(result.moved.map(r => r.id))); writeRows(view); view.selected.clear(); renderArea(view);
    view.ctx.toast(`Đã chuyển ${result.moved.length} tài khoản sang «${name}» (nằm cuối danh sách).${result.skipped.length ? ` ${result.skipped.length} Gmail đã có ở đó nên giữ lại ở đây.` : ''}`, 8000); return;
  }
  if (action === 'delete') {
    view.ctx.modal(`Xóa ${rows.length} tài khoản đã chọn?`, `<p>Các tài khoản này rời bảng${rows.some(r => r.status) ? ' và thống kê' : ''}, ${goneTo(view.flow)}.</p>`, async () => {
      if (!archiveRows(view, rows)) return;
      const drop = new Set(rows.map(r => r.id)); carryMarks(view, drop); view.rows = view.rows.filter(r => !drop.has(r.id)); view.selected.clear(); writeRows(view); renderArea(view); view.ctx.toast(`Đã xóa ${rows.length} tài khoản${goneToast(view.flow)}`, 5000);
    }, 'Xóa');
  }
}

// ---------- Đưa về Kho (0.39.0) ----------
// A ✓ account becomes a new Family (mail chủ = Gmail, ngày trial = the day of ✓, name "Family <Gmail>", the service
// chosen) and its password, 2FA, mail khôi phục and note go into Kho tài khoản (trialToKho in vault.js). What the Kho
// cannot take as it is (a recovery that is not an email, a 2FA key it cannot read) and the extra columns go into
// the note, so nothing typed here is lost. The row then links to the Family in the Kho. The Ghi chú column alone
// (family_note, 0.47.0) also becomes the Family's own note, as on its page: Ngày trial … · ghi chú.
const PRODUCTS = { youtube: 'YouTube Premium', google_one: 'Google One', google_ai: 'Google AI', other: 'Khác' };
const khoReady = row => row.status === 'done' && !row.family_id;
// Đưa về Kho only from Bên tôi (0.58.1): the other flows are work for others; move an account to Bên tôi first.
const KHO_FLOW = 'mine';
const khoFlow = view => view?.flow === KHO_FLOW;
const dateText = key => key ? key.split('-').reverse().join('/') : 'không rõ ngày';
function khoHtml(row, view) {
  if (row.family_id) return `<a class="trial-kho-done" href="#vault/${row.family_id}" title="Đã đưa về Kho: mở trong Kho tài khoản">Đã vào Kho</a>`;
  return row.status === 'done' && khoFlow(view) ? `<button type="button" class="trial-mini trial-kho" data-trial-kho="${row.id}" title="Đưa về Kho tài khoản (tạo Family với Gmail này)" aria-label="Đưa ${escape(row.email)} về Kho">Đưa về Kho</button>` : '';
}
// The Kho reads a 2FA key strictly (whole bytes, nothing left over), like Kho tài khoản does.
function khoSecret(raw) {
  if (/^otpauth:/i.test(raw)) return raw;
  const key = secretKey(raw); if (!key) return '';
  let bits = 0, acc = 0, bytes = 0;
  for (const c of key) { acc = (acc << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; bytes++; acc &= (1 << bits) - 1; } }
  return acc === 0 && bits <= 4 && bytes >= 10 && bytes <= 160 ? key : '';
}
export function trialKhoItem(row) {
  const recovery = row.recovery.trim(), raw = row.secret.trim(), totp = khoSecret(raw), mailOk = !recovery || EMAIL.test(recovery);
  const note = [row.note.trim(), ...row.extras.map(e => String(e).trim()), !mailOk && `Khôi phục: ${recovery}`, raw && !totp && `2FA: ${raw}`].filter(Boolean).join(' · ').slice(0, 1000);
  return { email: row.email.trim(), password: row.password, totp, recovery_email: mailOk ? recovery : '', note, family_note: row.note.trim().slice(0, 1000), trial_date: trialDay(row.status_at) };
}
function khoText(result) {
  const live = result.existing.filter(e => !e.archived), done = [...result.created, ...live], kept = done.filter(e => e.kept).length, archived = result.existing.length - live.length, noted = done.filter(e => e.noted).length;
  return [result.created.length && `Đã tạo ${result.created.length} Family mới.`, live.length && `${live.length} Gmail đã có Family nên không tạo thêm.`,
    noted && `Ghi chú trial thành ghi chú của ${noted} Family.`,
    done.length > kept && `Đã lưu thông tin của ${done.length - kept} tài khoản vào Kho tài khoản.`, kept && `${kept} Gmail đã có thông tin trong Kho nên giữ thông tin cũ.`,
    archived && `${archived} Gmail thuộc Family đã lưu trữ: khôi phục Family đó trước.`,
    result.invalid.length && `${result.invalid.length} tài khoản chưa đưa được: ${result.invalid.slice(0, 2).map(i => `${i.email} (${i.error})`).join('; ')}${result.invalid.length > 2 ? '…' : ''}`]
    .filter(Boolean).join(' ') || 'Không có tài khoản nào được đưa về Kho.';
}
function toKho(view, picked) {
  if (!khoFlow(view)) { view.ctx.toast(`Chỉ luồng «${trialFlows()[KHO_FLOW].name}» mới Đưa về Kho được. Chuyển tài khoản sang luồng đó trước.`, 7000); return; }
  const rows = picked.filter(khoReady), skipped = picked.length - rows.length, remember = 'fam-kho-service:' + view.flow;
  if (!rows.length) { view.ctx.toast('Chỉ đưa được tài khoản đã ✓ xong và chưa vào Kho.', 6000); return; }
  let last = 'youtube'; try { last = localStorage.getItem(remember) || last; } catch { /* default */ } if (!PRODUCTS[last]) last = 'youtube';
  const list = rows.slice(0, 6).map(r => `<li><strong>${escape(r.email)}</strong> <span class="trial-kho-day">· trial ${escape(dateText(trialDay(r.status_at)))}</span></li>`).join('') + (rows.length > 6 ? `<li class="trial-kho-day">… và ${rows.length - 6} tài khoản nữa</li>` : '');
  view.ctx.modal(rows.length > 1 ? `Đưa ${rows.length} tài khoản về Kho?` : 'Đưa tài khoản về Kho?',
    `<p>Mỗi tài khoản thành một <strong>Family mới</strong>: mail chủ là Gmail, ngày trial là ngày ✓, tên «Family + Gmail» (đổi được ở mục Family). Mật khẩu, 2FA, mail khôi phục và ghi chú lưu vào <strong>Kho tài khoản</strong>; ghi chú cũng thành <strong>ghi chú của Family</strong> (Family đã có ghi chú thì giữ nguyên).</p>`
    + `<div class="form-field"><label for="field-kho-service">Dịch vụ của Family</label><select id="field-kho-service" name="service">${Object.entries(PRODUCTS).map(([key, label]) => `<option value="${key}"${key === last ? ' selected' : ''}>${label}</option>`).join('')}</select></div>`
    + `<ul class="trial-kho-list">${list}</ul>${skipped ? `<p class="subtext">${skipped} dòng đã chọn chưa ✓ hoặc đã vào Kho nên bỏ qua.</p>` : ''}`
    // Nháp trial needs no Kho password (0.53.0), but this writes Kho accounts: the Kho password here when it is closed.
    + (trialKhoOpen() ? '' : trialKhoConfigured()
      ? '<div class="form-field"><label for="field-kho-password">Mật khẩu Kho</label><input id="field-kho-password" name="kho_password" type="password" required minlength="5" maxlength="128" autocomplete="current-password"><p class="subtext">Kho tài khoản đang khóa: nhập mật khẩu để lưu thông tin vào Kho.</p></div>'
      : '<p class="vault-error">Chưa có Kho tài khoản. <a href="#vault">Tạo mật khẩu Kho</a> trước rồi quay lại.</p>'),
    async data => {
      if (!trialKhoOpen()) { if (!trialKhoConfigured()) throw Error('Chưa có Kho tài khoản: tạo mật khẩu Kho ở Kho tài khoản trước.'); await trialUnlock(String(data.kho_password || '')); }
      const service = PRODUCTS[data.service] ? data.service : 'youtube';
      try { localStorage.setItem(remember, service); } catch { /* only the default next time */ }
      const result = await trialToKho({ service, items: rows.map(trialKhoItem) });
      // Mark the rows as they are now (another device may have changed the sheet meanwhile).
      const families = new Map([...result.created, ...result.existing.filter(e => !e.archived)].map(e => [e.email, e.family_id])), at = new Date().toISOString();
      let marked = 0;
      for (const row of view.rows) { const id = families.get(row.email.trim().toLowerCase()); if (id && !row.family_id) { row.family_id = id; row.kho_at = at; marked++; } }
      if (marked) { label(`đưa ${marked} tài khoản về Kho`); writeRows(view); }
      view.selected.clear(); renderArea(view);
      view.ctx.sheetSync?.(); document.dispatchEvent(new CustomEvent('family-vault-state', { detail: { unlocked: true } }));
      view.ctx.toast(khoText(result), 12000);
    }, 'Đưa về Kho');
}

// ---------- Đổi Family từ Nháp trial (0.47.0) ----------
// Family cần xử lý → Đổi Family offers the ✓ accounts of the flow Bên tôi (the shop's own trials; accounts made for
// others are not for its Families) of the last month, newest first, once per Gmail. Left out: the Family's own mail and its customers, and every
// Gmail already in the Kho (0.66.2): moved there with Đưa về Kho, or the owner of any Family. Such a mail can still be typed in by hand.
export const TRIAL_SWITCH_DAYS = 31;
export function trialSwitchRows(flows, { family, families = [], members = [], today }) {
  const since = new Date(Date.parse(today + 'T12:00:00Z') - TRIAL_SWITCH_DAYS * 86400000).toISOString().slice(0, 10);
  const owners = new Set(families.map(f => String(f.manager_email).toLowerCase()));
  const guests = new Set(members.filter(m => m.family_id === family.id).map(m => String(m.email).toLowerCase())), seen = new Set();
  return flows.map(({ key, name, rows }) => ({ key, name, rows: rows.filter(row => {
    const mail = row.email.trim().toLowerCase(), day = row.status === 'done' ? trialDay(row.status_at) : '';
    if (!day || day < since || !EMAIL.test(mail) || seen.has(mail) || guests.has(mail) || owners.has(mail) || row.family_id || row.kho_at) return false;
    seen.add(mail); return true;
  }).sort((a, b) => b.status_at.localeCompare(a.status_at) || b.id - a.id) })).filter(group => group.rows.length);
}
// What the Đổi Family dialog lists (the Kho must be open): see trialSwitchRows.
export const TRIAL_SWITCH_FLOW = 'mine';
export const trialSwitchChoices = context => trialSwitchRows([{ key: TRIAL_SWITCH_FLOW, name: trialFlows()[TRIAL_SWITCH_FLOW]?.name || TRIAL_FLOWS.mine.name, rows: readRows(TRIAL_SWITCH_FLOW) }], context);
// "abc@gmail.com · ✓ 21:07 05/12 · trial 21h07"
export function trialSwitchLabel(row) {
  const when = new Date(row.status_at), clock = Number.isNaN(when.getTime()) ? '' : new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(when) + ' ' + trialDay(row.status_at).split('-').reverse().slice(0, 2).join('/');
  return [row.email.trim().toLowerCase(), clock && '✓ ' + clock, row.note.trim()].filter(Boolean).join(' · ');
}
// The account picked ("mine:12"), as it is in Nháp trial now (another device may have changed it meanwhile).
export function trialSwitchPick(value) {
  const match = /^([a-z][a-z0-9]{1,23}):(\d{1,15})$/.exec(String(value || ''));
  if (!match || match[1] !== TRIAL_SWITCH_FLOW || trialStatus() !== 'ready') return null;
  const row = readRows(match[1]).find(r => r.id === Number(match[2]));
  return row?.status === 'done' ? { flow: match[1], row } : null;
}
// After Đổi Family: the account picked, and the accounts of that Gmail already linked to a Family (Đưa về Kho made
// one, now archived with the old mail), link to the Family that now uses the Gmail. Kho locked: nothing to do.
export function trialLinkSwitched(email, familyId, picked = null) {
  if (trialStatus() !== 'ready') return 0;
  const mail = String(email).trim().toLowerCase(), at = new Date().toISOString(); let linked = 0;
  for (const key of Object.keys(trialFlows())) {
    const rows = readRows(key); let changed = false;
    for (const row of rows) {
      if (row.email.trim().toLowerCase() !== mail || row.family_id === familyId || !(row.family_id || (picked?.flow === key && picked.id === row.id))) continue;
      row.family_id = familyId; row.kho_at = row.kho_at || at; changed = true; linked++;
    }
    if (changed) { label('Đổi Family: tài khoản thành chủ Family mới'); writeStore(key, rows); }
  }
  return linked;
}

// Khôi phục (0.53.1): the account stays in Lưu trữ, marked Đã khôi phục, at the top of the list; its 45 days go on.
function restoreRow(view, id) {
  const row = view.rows.find(r => r.id === id); if (!row || row.restored_at) return;
  label(`khôi phục ${row.email}`);
  view.rows = [{ ...row, restored_at: new Date().toISOString() }, ...view.rows.filter(r => r.id !== id)];
  if (!writeRows(view)) return;
  view.selected.delete(id); renderArea(view);
  view.ctx.toast(`Đã khôi phục ${row.email}: lên đầu danh sách Lưu trữ.`, 5000);
}
function renderArea(view) {
  if (active !== view) return; // closed meanwhile (the Kho locked while a dialog was open)
  // Lưu trữ: the rows past their 45 days leave for good (any device that opens it saves that).
  if (view.flow === TRIAL_KEPT_FLOW) { const kept = trialKeptRows(view.rows); if (kept.changed) { view.rows = kept.rows; writeRows(view); } }
  const old = view.container.querySelector('.trial-sheet'), left = old?.scrollLeft || 0, top = old?.scrollTop || 0, now = Date.now();
  view.container.querySelector('.trial-filters').innerHTML = filtersHtml(view);
  const shown = new Set(visible(view).map(({ row }) => row.id)); view.selected = new Set([...view.selected].filter(id => shown.has(id)));
  view.container.querySelector('.trial-grid')?.trialWatch?.disconnect();
  view.container.querySelector('.trial-area').innerHTML = areaHtml(view, now);
  applyWidths(view); historyButtons();
  const capSlot = view.container.querySelector('.trial-cap-slot'); if (capSlot) capSlot.innerHTML = capHtml(view);
  view.step = Math.floor(now / 1000 / PERIOD);
  syncPicks(view);
  const sheet = view.container.querySelector('.trial-sheet'); if (sheet) { sheet.scrollLeft = left; sheet.scrollTop = top; }
  // Opening the flow (F5 too): the sheet starts at the last Mốc, so the new rows show without scrolling (0.56.1).
  if (!view.markSeen && sheet && sheetRows(view).length) { view.markSeen = true; requestAnimationFrame(() => scrollToMark(view)); }
  const total = sheetRows(view).length; view.container.querySelector('.trial-count').textContent = total ? `${total} tài khoản` : '';
  renderSummary(view);
  tick(view);
}
// Không khoá luồng (0.55.0): saved with the flow's name in "flows"; the server checks it before moving Nháp trial's
// hour on (trialKeep). Off again while the Kho is closed: the flow locks at once.
function toggleNoLock(view, on) {
  const saved = savedNames(), key = view.flow, own = saved[key] && typeof saved[key] === 'object' ? saved[key] : {}, name = trialFlows()[key]?.name || '';
  label(`${on ? 'bật' : 'tắt'} Không khoá luồng «${name}»`);
  saved[key] = { ...own, ...(TRIAL_FLOWS[key] ? {} : { custom: true }), nolock: on };
  try { saveNames(saved); } catch (error) { view.ctx.toast(error.message, 8000); return; }
  view.kept = on ? Date.now() - 4 * 60000 + 2000 : 0; // keep right after the save
  const hero = view.container.querySelector('.trial-hero'); if (hero) hero.outerHTML = heroHtml(view);
  syncLine(view);
  view.ctx.toast(on ? `«${name}» không tự khóa nữa khi đang mở. Kho vẫn tự khóa sau 1 tiếng.` : `«${name}» tự khóa lại sau 1 tiếng như thường.`, 6000);
  if (!on && !trialKhoOpen()) { const { container, ctx, flow } = view; unmountTrial(); mountTrial(container, ctx, flow); }
}
function heroHtml(view) {
  const flows = trialFlows(), flow = flows[view.flow];
  return `<section class="card hero trial-hero"><div class="hero-copy"><span class="eyebrow">NHÁP TRIAL</span><h1 class="trial-title">${escape(flow.name)}${flow.nokeep ? ' <span class="badge red trial-nokeep" title="Mail xóa ở luồng này bị xóa hẳn, không lưu lại">Không lưu data</span>' : ''}${renameButton(view.flow, flow.name)}${flow.custom ? removeButton(view.flow, flow.name) : ''}</h1><p>${flow.hint ? escape(flow.hint) + (/[.!?…]$/.test(flow.hint) ? ' ' : '. ') : ''}Dán hoặc nhập file .txt: web tự xếp Gmail, mật khẩu, mail khôi phục, khóa 2FA vào đúng cột và hiện mã 2FA theo thời gian thực. Bấm vào ô để sao chép.</p>`
    + `<div class="trial-nolock-row"><label class="trial-nolock"><input type="checkbox" role="switch" data-trial-nolock${flow.nolock ? ' checked' : ''}><span class="trial-nolock-track" aria-hidden="true"></span><span>Không khoá luồng</span></label><span class="subtext">${flow.nolock ? 'Đang bật: luồng này không tự khóa sau 1 tiếng khi đang mở. Kho vẫn tự khóa như cũ.' : 'Bật để luồng này không tự khóa sau 1 tiếng khi đang làm. Kho vẫn tự khóa như cũ.'}</span></div>`
    + `<div class="trial-switch" role="navigation" aria-label="Luồng làm việc">${Object.entries(flows).map(([key, f]) => `<a href="#trial/${key}"${key === view.flow ? ' class="active" aria-current="page"' : ''}>${flowIcon(key)}${escape(f.name)}</a>`).join('')}<button type="button" class="trial-switch-add" data-trial-add-flow title="Thêm luồng mới">+ Thêm luồng</button><a href="#trial" class="trial-switch-back">Chọn luồng</a></div>${syncHtml()}</div>`
    + `<div class="hero-actions"><button type="button" class="primary" data-trial-act="file">Nhập file .txt</button><button type="button" class="secondary" data-trial-act="export">Tải .txt</button><button type="button" class="secondary" data-trial-act="clear">Xóa nháp</button><input id="trial-file" type="file" accept=".txt,.csv,.tsv,text/plain" hidden></div></section>`;
}
function render(view) {
  view.container.innerHTML = `<div class="trial-page">${heroHtml(view)}`
    // Dán danh sách folds away (open by itself only while the sheet is empty); a paste counts only in its box.
    // .trial-work holds it and the sheet: in Toàn màn hình (0.49.0) only these two fill the screen.
    + `<div class="trial-work"><details class="card trial-input"${view.pasteOpen ? ' open' : ''}><summary><span class="trial-input-title">Dán danh sách</span><span class="subtext">${pasteHint(view.pasteOpen)}</span></summary>`
    + `<div class="trial-input-body"><p class="subtext">Mỗi dòng một tài khoản; cột cách nhau bằng khoảng trắng, tab, | hoặc ;</p><textarea id="trial-paste" rows="3" spellcheck="false" autocomplete="off" aria-label="Dán danh sách tài khoản" placeholder="Dán vào đây, xem trước rồi bấm Thêm, ví dụ:&#10;abc@gmail.com matkhau123 ggrk d3av cynm 5y7c jo4r fojw ppnn ieun&#10;abc@gmail.com|matkhau123|khoiphuc@gmail.com|GGRKD3AVCYNM5Y7CJO4RFOJWPPNNIEUN"></textarea>`
    + `<div class="trial-input-foot"><button type="button" class="secondary tiny" data-trial-act="add">Thêm chữ đã gõ vào bảng</button><span class="subtext">Có thể kéo thả file .txt vào đây. Gmail đã có trong bảng hoặc thống kê sẽ được bỏ qua. Dữ liệu lưu mã hóa trên máy chủ: máy tính và điện thoại thấy giống nhau, có trong Sao lưu.</span></div></div></details>`
    + `<div class="trial-cap-slot"></div><section class="card trial-board"><div class="trial-bar"><strong class="trial-focus-name">${escape(trialFlows()[view.flow].name)}</strong><div class="trial-filters" role="group" aria-label="Lọc theo trạng thái"></div><button type="button" class="secondary tiny trial-select-mode" data-trial-select-mode aria-pressed="${sweepMode()}" title="Truyền thống: tích ô vuông từng dòng (Shift để chọn liền). Quét chuột: giữ chuột trên một dòng rồi kéo lên, xuống để chọn nhiều dòng (Ctrl khi kéo để chọn thêm).">Chế độ chọn: ${sweepMode() ? 'Quét chuột' : 'Truyền thống'}</button><span class="trial-count subtext"></span><input id="trial-search" type="search" placeholder="Tìm Gmail, ghi chú…" autocomplete="off" value="${escape(view.search)}" aria-label="Tìm trong bảng"><button type="button" class="icon-button trial-history" data-trial-undo aria-label="Hoàn tác" disabled>↶</button><button type="button" class="icon-button trial-history" data-trial-redo aria-label="Làm lại" disabled>↷</button><button type="button" class="secondary tiny trial-log-open" data-trial-log title="Log: mọi thao tác ở Nháp trial, kèm dữ liệu trước đó">Log</button><button type="button" class="secondary tiny trial-keys-open" data-trial-keys title="Phím tắt (phím ?)" aria-label="Phím tắt">⌨</button>${focusButton()}</div><div class="trial-bulk" role="region" aria-label="Thao tác với dòng đã chọn" hidden></div><div class="trial-area"></div></section></div>`
    + advBoxHtml(view)
    + `<section class="card trial-summary" aria-label="Thống kê theo ngày" hidden></section></div>`;
  renderArea(view);
}
// Every second: the countdown; every 30 seconds: new codes. Codes turn orange in the last 5 seconds.
function tick(view) {
  if (!view.container.isConnected) { unmountTrial(); return; }
  trialTouch(); syncLine(view);
  if (!trialKhoOpen() && !trialFlows()[view.flow]?.nolock) { const { container, ctx, flow } = view; unmountTrial(); mountTrial(container, ctx, flow); return; }
  // Không khoá luồng: Nháp trial's hour move on every 4 minutes while this flow is open (also in a background tab).
  if (trialFlows()[view.flow]?.nolock && Date.now() - (view.kept || 0) > 4 * 60000) { view.kept = Date.now(); trialKeep(view.flow); }
  if (view.stale && !busy(view)) { view.stale = false; redrawFromStore(view); }
  const now = Date.now(), left = PERIOD - Math.floor(now / 1000) % PERIOD, step = Math.floor(now / 1000 / PERIOD);
  const ttl = view.container.querySelector('.trial-ttl'); if (ttl) ttl.textContent = `· ${left}s`;
  view.container.querySelector('.trial-grid')?.classList.toggle('trial-soon', left <= 5);
  if (step === view.step) return;
  view.step = step;
  for (const button of view.container.querySelectorAll('[data-code-row]')) {
    const row = view.rows.find(r => r.id === Number(button.dataset.codeRow)); if (!row?.secret) continue;
    const code = totpCode(keyBytes(view, row.secret), now); button.textContent = codeText(code); button.dataset.copy = JSON.stringify(code);
  }
  for (const button of view.container.querySelectorAll('[data-adv-secret]')) { const code = totpCode(keyBytes(view, button.dataset.advSecret), now); if (code) { button.textContent = codeText(code); button.dataset.copy = JSON.stringify(code); } }
}
function addRows(view, text, source = 'dán') {
  label(`thêm tài khoản (${source})`);
  const plan = trialImportPlan(text, view.rows), why = reason => plan.skip.filter(x => x.reason === reason).length;
  const skipped = why('no-email'), duplicate = why('sheet') + why('stats') + why('repeat'), over = why('over'), added = [];
  if (!plan.add.length && !duplicate && !over) { view.ctx.toast(skipped ? `Không thấy Gmail trong ${skipped} dòng vừa ${source}. Mỗi dòng cần có một địa chỉ mail.` : 'Không có gì để thêm.', 7000); return false; }
  let next = Math.max(0, ...view.rows.map(r => r.id)) + 1;
  for (const row of plan.add) { const fresh = { id: next++, ...row, status: '', status_at: '', note: '', hidden: false, ...(view.flow === TRIAL_KEPT_FLOW ? { kept_at: new Date().toISOString() } : {}) }; view.rows.push(fresh); added.push(fresh); }
  writeRows(view);
  if (added.length) { view.filter = 'all'; view.search = ''; const search = view.container.querySelector('#trial-search'); if (search) search.value = ''; }
  renderArea(view);
  const has = key => added.filter(r => r[key]).length, found = [['mật khẩu', has('password')], ['mail khôi phục', has('recovery')], ['2FA', has('secret')]].filter(([, n]) => n).map(([label, n]) => `${n} có ${label}`);
  const notes = [duplicate && `bỏ qua ${duplicate} Gmail đã có`, skipped && `${skipped} dòng không có Gmail`, over && `${over} dòng vượt giới hạn ${num(TRIAL_MAX_ROWS)} dòng của luồng (bấm 🧹 Dọn thống kê cũ ở Thống kê)`].filter(Boolean);
  const tail = notes.join(' · ');
  view.ctx.toast(`${added.length ? `Đã thêm ${added.length} tài khoản${found.length ? ` (${found.join(', ')})` : ''}.` : 'Không thêm tài khoản mới.'}${tail ? ' ' + tail[0].toUpperCase() + tail.slice(1) + '.' : ''}`, 8000);
  if (added.length) {
    const first = view.container.querySelector(`tr[data-row="${added[0].id}"]`);
    for (const row of added) view.container.querySelector(`tr[data-row="${row.id}"]`)?.classList.add('trial-new');
    first?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setTimeout(() => view.container.querySelectorAll('.trial-new').forEach(tr => tr.classList.remove('trial-new')), 2500);
  }
  return added.length > 0;
}
// Xem trước (0.43.0 for typed text; 0.48.1 for every way in, in every flow): typed text (Thêm), a paste in the box
// and a .txt file first show what will be added and what is left out; nothing changes until Thêm N tài khoản. Text in
// the box stays there on Hủy to be fixed; a file is just dropped.
const reasonText = item => ({ 'no-email': 'không có Gmail', sheet: 'đã có trong bảng', repeat: 'trùng dòng phía trên', over: `vượt giới hạn ${TRIAL_MAX_ROWS} tài khoản` })[item.reason]
  || `đã có trong Thống kê (${item.status === 'error' ? '✗ Lỗi' : '✓ Xong'}${item.status_at ? ' ngày ' + trialDay(item.status_at).split('-').reverse().join('/') : ''})`;
function previewRows(view, pasted = null, { source = 'gõ', box = null } = {}) {
  if (pasted === null) box = view.container.querySelector('#trial-paste');
  const text = pasted ?? box?.value ?? '';
  if (!text.trim()) { view.ctx.toast('Ô đang trống. Gõ danh sách vào ô (mỗi dòng một tài khoản) rồi bấm lại.', 6000); box?.focus(); return; }
  const plan = trialImportPlan(text, view.rows), n = plan.add.length, has = key => plan.add.some(r => key === 'extras' ? r.extras.length : r[key]);
  const cols = [['password', 'Mật khẩu'], ['recovery', 'Mail khôi phục'], ['secret', '2FA'], ['extras', 'Khác']].filter(([key]) => has(key));
  const warn = (row, key) => key === 'secret' ? trialKeyIssue(row.secret) : key === 'extras' ? row.extras.map(trialKeyTypo).find(Boolean) || '' : '';
  const cell = (row, key) => { const value = key === 'extras' ? row.extras.join(' · ') : row[key], issue = value ? warn(row, key) : ''; return value ? `<td class="${[key === 'secret' && 'mono', issue && 'is-bad'].filter(Boolean).join(' ')}"${issue ? ` title="${escape(issue)}"` : ''}>${issue ? '⚠ ' : ''}${escape(value)}</td>` : '<td class="trial-preview-empty">—</td>'; };
  const suspects = plan.add.filter(row => warn(row, 'secret') || warn(row, 'extras')).length;
  const count = key => plan.add.filter(r => key === 'extras' ? r.extras.length : r[key]).length;
  const found = [['mật khẩu', count('password')], ['mail khôi phục', count('recovery')], ['2FA', count('secret')]].filter(([, k]) => k).map(([label, k]) => `${k} có ${label}`);
  const table = n ? `<div class="trial-preview-wrap"><table class="trial-preview"><thead><tr><th>#</th><th>Gmail</th>${cols.map(([, label]) => `<th>${label}</th>`).join('')}</tr></thead><tbody>`
    + plan.add.map((row, i) => `<tr><td class="trial-preview-no">${i + 1}</td><td class="trial-preview-mail">${escape(row.email)}</td>${cols.map(([key]) => cell(row, key)).join('')}</tr>`).join('') + '</tbody></table></div>' : '';
  const keyWarn = suspects ? `<p class="trial-preview-warn" role="alert">⚠ <strong>${suspects} dòng có khóa 2FA nghi lỗi</strong> (ô tô đỏ, rê chuột để xem lý do): thiếu, thừa hoặc gõ sai ký tự. Mã 2FA của các dòng này sẽ không đúng — kiểm tra lại trước khi thêm.</p>` : '';
  const skipped = plan.skip.length ? `<div class="trial-preview-skip"><p><strong>Bỏ qua ${plan.skip.length} dòng</strong> (không thêm vào bảng):</p><ul>`
    + plan.skip.map(item => `<li><span class="mono">${escape(item.email || (item.line.length > 80 ? item.line.slice(0, 80) + '…' : item.line))}</span> — ${escape(reasonText(item))}</li>`).join('') + '</ul></div>' : '';
  const intro = n ? `<p>Sẽ thêm <strong>${n} tài khoản</strong> vào bảng <strong>${escape(trialFlowName(view.flow))}</strong>${found.length ? ` (${found.join(', ')})` : ''}. Kiểm tra các cột rồi bấm <strong>Thêm ${n} tài khoản</strong>; bấm Hủy để ${box ? 'sửa lại chữ trong ô' : 'bỏ qua, chưa thêm gì'}.</p>`
    : `<p>Không có tài khoản mới để thêm.${box ? ' Chữ trong ô vẫn giữ nguyên để bạn sửa.' : ''}</p>`;
  view.ctx.modal(n ? `Xem trước: ${n} tài khoản` : 'Không có tài khoản mới', intro + keyWarn + table + skipped, () => {
    if (!n) return;
    // Added as the text reads now, against the sheet as it is now (another device may have added some meanwhile).
    if (addRows(view, text, source) && box?.isConnected && box.value === text) box.value = '';
  }, n ? `Thêm ${n} tài khoản` : 'Đóng');
  const dialog = document.getElementById('modal');
  if (dialog && n) { dialog.classList.add('lookup-wide'); dialog.addEventListener('close', () => dialog.classList.remove('lookup-wide'), { once: true }); }
  // Hủy with text in the box: the cursor goes back to its end (closing the dialog put it at the start), ready for more.
  if (dialog && box) dialog.addEventListener('close', () => setTimeout(() => { if (box.isConnected && box.value) box.setSelectionRange(box.value.length, box.value.length); }, 0), { once: true });
}
async function addFile(view, file) {
  if (!file) return;
  if (file.size > MAX_FILE) { view.ctx.toast('File quá lớn (tối đa 2 MB).', 7000); return; }
  if (file.type && !/^text\/|csv|tab-separated/.test(file.type) && !/\.(txt|csv|tsv)$/i.test(file.name)) { view.ctx.toast('Chọn file .txt (chữ thường), mỗi dòng một tài khoản.', 7000); return; }
  let text; try { text = await file.text(); } catch { view.ctx.toast('Không đọc được file này.', 7000); return; }
  previewRows(view, text, { source: 'nhập' });
}
// Everything, sheet and statistics, with status, day and note: a backup to keep or open in Google Sheets.
function exportRows(view) {
  if (!view.rows.length) { view.ctx.toast('Chưa có dữ liệu.'); return; }
  downloadRows(view.rows, `nhap-trial-${trialSlug(trialFlowName(view.flow)) || view.flow}-${trialDay(Date.now())}.txt`);
}
// Tải .txt: one account per line, tab between columns (Google Sheets fills the right cells; pasting back into Nháp trial
// works too: the heading line has no Gmail and is skipped).
function downloadRows(rows, name) {
  const cols = columnsOf(rows), clean = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  const head = ['Gmail', 'Mật khẩu', 'Mail khôi phục', 'Khóa 2FA', ...Array.from({ length: cols.extras }, (_, i) => `Khác ${i + 1}`), 'Trạng thái', 'Ngày làm', 'Ghi chú'];
  const lines = rows.map(r => [r.email, r.password, r.recovery, r.secret, ...Array.from({ length: cols.extras }, (_, i) => r.extras[i] || ''), statusText[r.status], r.status ? trialDay(r.status_at).split('-').reverse().join('/') : '', r.note].map(clean).join('\t'));
  saveText([head.join('\t'), ...lines], name);
}
function saveText(lines, name) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// ---------- Giới hạn dòng và Dọn thống kê cũ (0.76.0) ----------
// A flow holds TRIAL_MAX_ROWS rows, the sheet and Thống kê together. The count shows in Thống kê; from 80% a notice shows
// above the sheet. Dọn thống kê cũ takes away the statistics older than the days kept (only rows already off the
// sheet), after downloading them as .txt. They are deleted for good, not put in Mail trial lưu trữ (thousands there
// would push its oldest mail out). Ctrl+Z brings them back while the page is open.
const CAP_WARN = 0.8, CLEAN_DAYS = [7, 14, 30, 60, 90], DAY_MS = 864e5;
const num = n => Number(n).toLocaleString('vi-VN');
const cleanCut = days => trialDay(Date.now() - (days - 1) * DAY_MS);
const cleanable = (view, days) => { const cut = cleanCut(days); return view.rows.filter(r => r.hidden && r.status && r.status_at && trialDay(r.status_at) < cut); };
const capLine = view => `Luồng đang giữ <b>${num(view.rows.length)}/${num(TRIAL_MAX_ROWS)}</b> dòng (bảng + thống kê)`;
function capHtml(view) {
  const n = view.rows.length; if (n < TRIAL_MAX_ROWS * CAP_WARN) return '';
  const full = n >= TRIAL_MAX_ROWS;
  return `<div class="trial-cap${full ? ' is-full' : ''}" role="status"><span>${full ? '⛔ Luồng đã đầy' : '⚠ Luồng sắp đầy'}: <b>${num(n)}/${num(TRIAL_MAX_ROWS)}</b> dòng (bảng + thống kê). ${full ? 'Mail dán thêm sẽ bị bỏ qua.' : `Tới ${num(TRIAL_MAX_ROWS)} dòng thì không dán thêm được nữa.`}</span><button type="button" class="secondary tiny" data-trial-clean>🧹 Dọn thống kê cũ</button></div>`;
}
function cleanPreview(view, days) {
  const rows = cleanable(view, days), onSheet = view.rows.filter(r => !r.hidden && r.status).length;
  const done = rows.filter(r => r.status === 'done').length, error = rows.length - done, dayKeys = rows.map(r => trialDay(r.status_at)).sort();
  const sheetNote = onSheet ? `<p class="subtext">${num(onSheet)} dòng ✓/✗ vẫn còn trong bảng nên không bị dọn (bấm <b>Xóa nháp</b> để đưa chúng ra khỏi bảng, chúng vẫn ở Thống kê).</p>` : '';
  if (!rows.length) return `<p>Không có thống kê nào cũ hơn ${days} ngày đã rời bảng. ${capLine(view)}.</p>${sheetNote}`;
  return `<p>Sẽ dọn <b>${num(rows.length)}</b> dòng thống kê (✓ ${num(done)} · ✗ ${num(error)}), ngày ${escape(dateText(dayKeys[0]))} → ${escape(dateText(dayKeys.at(-1)))}. Sau khi dọn luồng còn <b>${num(view.rows.length - rows.length)}/${num(TRIAL_MAX_ROWS)}</b> dòng.</p>${sheetNote}`;
}
function cleanStats(view) {
  const options = CLEAN_DAYS.map(d => `<option value="${d}"${d === 30 ? ' selected' : ''}>Giữ ${d} ngày gần nhất</option>`).join('');
  view.ctx.modal('Dọn thống kê cũ', `<p class="subtext">${capLine(view)}. Chỉ dọn các dòng ✓/✗ đã rời bảng (chỉ còn ở Thống kê) và cũ hơn số ngày giữ lại.</p>`
    + `<label for="trial-clean-days">Giữ lại thống kê</label><select id="trial-clean-days" name="days" data-trial-clean-days>${options}</select>`
    + `<div class="trial-clean-preview" aria-live="polite">${cleanPreview(view, 30)}</div>`
    + `<p class="trial-clean-warn">Trước khi dọn, web <b>tự tải file .txt</b> chứa đủ các dòng này (Gmail, mật khẩu, mail khôi phục, 2FA, trạng thái, ngày, ghi chú). Các dòng bị <b>xóa hẳn</b>, không vào Mail trial lưu trữ; dán lại các Gmail này sẽ không còn bị báo «đã có», Tìm kiếm nâng cao cũng không thấy nữa (tra trong file đã tải). Lỡ tay: bấm ↶ Hoàn tác ngay khi trang còn mở.</p>`,
    async data => {
      const days = Number(data.days); if (!CLEAN_DAYS.includes(days)) throw Error('Chọn số ngày giữ lại.');
      // The rows as they are now (another device may have changed them while the dialog was open).
      const rows = cleanable(view, days); if (!rows.length) throw Error(`Không có thống kê nào cũ hơn ${days} ngày để dọn.`);
      const name = trialFlowName(view.flow), file = `don-thong-ke-${trialSlug(name) || view.flow}-${trialDay(Date.now())}.txt`;
      downloadRows([...rows].sort((a, b) => a.status_at.localeCompare(b.status_at) || a.id - b.id), file);
      const before = dateText(cleanCut(days)), drop = new Set(rows.map(r => r.id));
      label(`dọn ${num(rows.length)} dòng thống kê trước ${before}`);
      logSummary.set(trialFlowDoc(view.flow), `Luồng «${name}»: xóa hẳn ${num(rows.length)} dòng thống kê trước ${before} (đã tải file ${file}).`);
      carryMarks(view, drop); view.rows = view.rows.filter(r => !drop.has(r.id)); view.selected.clear();
      if (!writeRows(view)) return; renderArea(view);
      view.ctx.toast(`Đã dọn ${num(rows.length)} dòng thống kê cũ (đã tải ${file}). Luồng còn ${num(view.rows.length)}/${num(TRIAL_MAX_ROWS)} dòng.`, 7000);
    }, 'Tải file và dọn');
  const select = document.querySelector('#modal-fields [data-trial-clean-days]'), preview = document.querySelector('#modal-fields .trial-clean-preview');
  select?.addEventListener('change', () => { if (preview) preview.innerHTML = cleanPreview(view, Number(select.value)); });
}
// Giờ ✓ (0.71.1): in flow Bên tôi, ✓ on a row with no note writes the time of the ✓ (13h50); taking the ✓ off again
// clears it while the note is still just that time. The note stays editable as usual.
const tickTime = at => new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at)).replace(':', 'h');
function setStatus(view, id, status) {
  const row = view.rows.find(r => r.id === id); if (!row) return;
  const before = { status: row.status, at: row.status_at, note: row.note || '' };
  if (row.status === status) { row.status = ''; row.status_at = ''; }
  else { row.status_at = row.status && row.status_at ? row.status_at : new Date().toISOString(); row.status = status; }
  if (view.flow === 'mine') {
    if (row.status === 'done' && before.status !== 'done' && !before.note.trim()) row.note = tickTime(row.status_at);
    else if (before.status === 'done' && row.status !== 'done' && before.at && before.note === tickTime(before.at)) row.note = '';
    const field = view.container.querySelector(`.trial-note[data-id="${id}"]`); if (field && field.value !== (row.note || '')) field.value = row.note || '';
  }
  label(`${row.status ? (row.status === 'done' ? '✓' : '✗') : 'bỏ đánh dấu'} ${row.email}`);
  // ✗ (0.52.0): the account goes to the bottom of the sheet, out of the way.
  if (row.status === 'error' && view.rows.at(-1) !== row) {
    // ✗ to the bottom: a divider under it stays where it was.
    if (row.mark_at) carryMarks(view, new Set([row.id]));
    const moving = view.rows.find(r => r.id === row.id) || row;
    view.rows = [...view.rows.filter(r => r.id !== row.id), moving]; writeRows(view); renderArea(view);
    if (row.status) view.openDays?.add(trialDay(row.status_at));
    return;
  }
  writeRows(view);
  const tr = view.container.querySelector(`tr[data-row="${id}"]`);
  if (tr) {
    tr.classList.remove('is-done', 'is-error'); if (row.status) tr.classList.add('is-' + row.status);
    tr.querySelectorAll('[data-trial-status]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.trialStatus === row.status)));
    const dayCell = tr.querySelector('.trial-ngay'); if (dayCell) dayCell.innerHTML = trialDayHtml(row);
    const slot = tr.querySelector('.trial-kho-slot'); if (slot) slot.innerHTML = khoHtml(row, view);
  }
  if (view.selected.has(id)) syncPicks(view);
  view.container.querySelector('.trial-filters').innerHTML = filtersHtml(view);
  if (row.status) view.openDays?.add(trialDay(row.status_at));
  renderSummary(view);
}
function editRow(view, id) {
  const row = view.rows.find(r => r.id === id); if (!row) return;
  const { input } = view.ctx;
  view.ctx.modal('Sửa dòng ' + (sheetRows(view).indexOf(row) + 1), input('email', 'Gmail', 'text', row.email, true, 'autocomplete="off" spellcheck="false"') + input('password', 'Mật khẩu', 'text', row.password, false, 'autocomplete="off" spellcheck="false"')
    + input('recovery', 'Mail khôi phục', 'text', row.recovery, false, 'autocomplete="off" spellcheck="false"') + input('secret', 'Khóa 2FA', 'text', row.secret, false, 'autocomplete="off" spellcheck="false" placeholder="ggrk d3av cynm … hoặc GGRKD3AV…"')
    + `<div class="form-field"><label for="field-extras">Thông tin khác (mỗi dòng một cột)</label><textarea id="field-extras" name="extras" rows="3" spellcheck="false">${escape(row.extras.join('\n'))}</textarea></div>`, async data => {
    // The sheet may have changed on another device while the dialog was open: edit the row as it is now.
    const row = view.rows.find(r => r.id === id); if (!row) throw Error('Dòng này vừa được xóa hoặc chuyển ở máy khác. Đóng hộp thoại để xem bảng mới.');
    const email = String(data.email || '').trim(), secret = String(data.secret || '').trim().replace(/\s+/g, ' ');
    if (!EMAIL.test(email)) throw Error('Gmail không hợp lệ.');
    if (view.rows.some(r => r.id !== id && r.email.toLowerCase() === email.toLowerCase())) throw Error('Gmail này đã có ở dòng khác (trong bảng hoặc thống kê).');
    if (secret && !secretKey(secret) && !otpauthKey(secret)) throw Error('Khóa 2FA chỉ gồm chữ A–Z và số 2–7, ít nhất 16 ký tự (hoặc link otpauth://).');
    Object.assign(row, { email, password: String(data.password || '').trim(), recovery: String(data.recovery || '').trim(), secret: otpauthKey(secret) || secret,
      extras: String(data.extras || '').split(/\r\n|\r|\n/).map(s => s.trim()).filter(Boolean).slice(0, MAX_EXTRAS) });
    label(`sửa ${row.email}`); if (!writeStore(view.flow, view.rows)) throw Error(LOCKED_SAVE);
    renderArea(view); view.ctx.toast('Đã sửa dòng.');
  }, 'Lưu dòng');
  secretTools(view, row);
}
// Đổi 2FA đã lưu (0.71.4): the Log's own record of this account's Khóa 2FA changes, newest first.
function secretChanges(view, row) {
  const mail = row.email.toLowerCase(), out = [];
  for (const entry of logEntries()) for (const p of entry.parts || []) if (p.flow === view.flow) for (const c of p.changed || [])
    if ('secret' in (c.after || {}) && (c.before?.id === row.id || String(c.before?.email || '').toLowerCase() === mail)) out.push({ at: entry.at, before: c.before.secret || '', after: c.after.secret || '' });
  return out;
}
function agoText(at) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60000));
  return minutes < 1 ? 'vừa xong' : minutes < 60 ? `${minutes} phút trước` : `${Math.floor(minutes / 60)} tiếng trước`;
}
// Sửa dòng (0.71.3): beside Khóa 2FA, Dán (paste what was just copied), Reset 2FA (empty the box) and ↶ / ↷ to step
// back and forth through the values the box had in this dialog, so a Reset by mistake comes back with one tap.
function secretTools(view, row) {
  const field = document.querySelector('#modal [name=secret]'), box = field?.closest('.form-field'), title = box?.querySelector('label'); if (!field || !title) return;
  // Under the box: «Sửa 2FA 25 phút trước · Xem thay đổi» for 48 hours after a saved change, then just «Xem thay đổi».
  const changes = row ? secretChanges(view, row) : [];
  if (changes.length) {
    const fresh = Date.now() - Date.parse(changes[0].at) < 48 * 3600000, when = at => new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(at));
    const two = value => escape(logValue('secret', value));
    box.insertAdjacentHTML('beforeend', `<div class="secret-history">${fresh ? `<span class="secret-recent">Sửa 2FA ${agoText(changes[0].at)}</span> · ` : ''}<button type="button" class="secret-history-toggle" data-secret-history aria-expanded="false">Xem thay đổi${changes.length > 1 ? ` (${changes.length})` : ''}</button>`
      + `<ul class="secret-changes" hidden>${changes.map((c, i) => `<li><span class="subtext">${escape(when(c.at))}</span><span class="secret-change">Khóa 2FA: <del>${two(c.before)}</del> → <ins>${two(c.after)}</ins></span>${c.before ? `<button type="button" class="secondary tiny" data-secret-old="${i}" title="Đưa khóa 2FA cũ này vào ô (bấm ↶ để bỏ)">Dùng 2FA cũ</button>` : ''}</li>`).join('')}</ul></div>`);
    box.querySelector('[data-secret-history]').addEventListener('click', event => { const list = box.querySelector('.secret-changes'); list.hidden = !list.hidden; event.currentTarget.setAttribute('aria-expanded', String(!list.hidden)); });
    box.querySelector('.secret-changes').addEventListener('click', event => { const old = event.target.closest('[data-secret-old]'); if (!old) return; keep(changes[Number(old.dataset.secretOld)].before); field.focus(); });
  }
  const history = [field.value]; let at = 0;
  const tool = (name, text, tip, extra = '') => `<button type="button" class="secret-tool${extra}" data-secret-tool="${name}" title="${tip}" aria-label="${tip}">${text}</button>`;
  const head = document.createElement('div'); head.className = 'secret-head';
  title.replaceWith(head); head.append(title);
  head.insertAdjacentHTML('beforeend', `<span class="secret-tools">${tool('paste', '📋 Dán', 'Dán khóa 2FA vừa copy')}${tool('reset', 'Reset 2FA', 'Xóa trắng ô Khóa 2FA', ' is-reset')}<span class="secret-steps">${tool('undo', '↶', 'Hoàn tác')}${tool('redo', '↷', 'Làm lại')}</span></span>`);
  const sync = () => { head.querySelector('[data-secret-tool="undo"]').disabled = at === 0; head.querySelector('[data-secret-tool="redo"]').disabled = at === history.length - 1; head.querySelector('[data-secret-tool="reset"]').disabled = !field.value; };
  const keep = value => { if (value === history[at]) return; history.splice(at + 1); history.push(value); at = history.length - 1; field.value = value; sync(); };
  let typing = 0;
  field.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => keep(field.value), 600); sync(); });
  head.addEventListener('click', async event => {
    const button = event.target.closest('[data-secret-tool]'); if (!button) return; event.preventDefault(); clearTimeout(typing); if (field.value !== history[at]) keep(field.value);
    const name = button.dataset.secretTool;
    if (name === 'reset') keep('');
    else if (name === 'undo' && at > 0) { at -= 1; field.value = history[at]; sync(); }
    else if (name === 'redo' && at < history.length - 1) { at += 1; field.value = history[at]; sync(); }
    else if (name === 'paste') {
      let text = ''; try { text = await navigator.clipboard.readText(); } catch { field.focus(); field.select(); view.ctx.toast('Trình duyệt không cho đọc bộ nhớ tạm. Bấm Ctrl+V (hoặc giữ ô để Dán) vào ô Khóa 2FA.', 5000); return; }
      text = String(text || '').trim(); if (!text) { view.ctx.toast('Bộ nhớ tạm đang trống.', 3000); return; }
      keep(text.split(/\r\n|\r|\n/)[0].trim().slice(0, 200));
    }
    field.focus();
  });
  sync();
}
function deleteRow(view, id, button) {
  if (view.armed?.id !== id || Date.now() > view.armed.until) {
    view.container.querySelectorAll('.trial-delete.armed').forEach(b => { b.classList.remove('armed'); b.textContent = '×'; });
    view.armed = { id, until: Date.now() + 3000 }; button.classList.add('armed'); button.textContent = 'Xóa?';
    setTimeout(() => { if (button.isConnected && view.armed?.id === id) { button.classList.remove('armed'); button.textContent = '×'; } }, 3000);
    return;
  }
  view.armed = null;
  const row = view.rows.find(r => r.id === id); if (!row) return;
  label(`xóa ${row.email}`); if (!archiveRows(view, [row])) return;
  carryMarks(view, new Set([id])); view.rows = view.rows.filter(r => r.id !== id); writeRows(view); renderArea(view); view.ctx.toast(noKeep(view.flow) ? 'Đã xóa hẳn (luồng Không lưu data).' : 'Đã xóa, tài khoản nằm trong Khách lưu trữ → Mail trial lưu trữ.', 5000);
}
// Xóa nháp: rows not done yet go away; ticked rows leave the sheet but stay in Thống kê theo ngày.
function clearSheet(view) {
  const rows = sheetRows(view), todo = rows.filter(r => !r.status).length, kept = rows.length - todo;
  if (!rows.length) return view.ctx.toast('Bảng đang trống.');
  view.ctx.modal('Xóa nháp?', `<p>Bảng sẽ trống.${todo ? ` <strong>${todo}</strong> tài khoản chưa làm ${goneTo(view.flow)}.` : ''}${kept ? ` <strong>${kept}</strong> tài khoản đã đánh dấu ✓/✗ vẫn nằm trong Thống kê theo ngày.` : ''}</p>`, async () => {
    if (todo && !archiveRows(view, rows.filter(r => !r.status))) return;
    label('xóa nháp'); view.rows = view.rows.filter(r => r.status).map(r => ({ ...r, hidden: true })); view.keys.clear(); writeRows(view); renderArea(view); view.ctx.toast('Đã xóa nháp.');
  }, 'Xóa nháp');
}

export function unmountTrial() {
  if (!active) return;
  const view = active; active = null;
  clearInterval(view.timer); clearTimeout(view.searchTimer); clearTimeout(view.noteTimer); view.off?.(); view.container.querySelector('.trial-grid')?.trialWatch?.disconnect();
  // A note typed just before leaving is still saved.
  if (view.noteTimer && view.rows) writeStore(view.flow, view.rows);
  for (const [target, type, handler, capture] of view.listeners) target.removeEventListener(type, handler, capture);
}
const FLOW_ICONS = { mine: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.8 3.6-5.8 7-5.8s6.2 2 7 5.8"/>', others: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.7-3.3 3-5 6-5s5.3 1.7 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.2 14.6c2.4.2 4.1 1.7 4.8 4.4"/>' };
// Added flows: a folder.
const flowIcon = key => `<svg viewBox="0 0 24 24" aria-hidden="true">${FLOW_ICONS[key] || '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M3.5 10.5h17"/>'}</svg>`;
// Chọn luồng: each flow with what is in its sheet and what was done today.
function chooserHtml() {
  const today = trialDay(Date.now()), flows = trialFlows();
  const card = key => {
    const rows = readRows(key), sheet = rows.filter(r => !r.hidden), todo = sheet.filter(r => !r.status).length, done = rows.filter(r => r.status && trialDay(r.status_at) === today);
    const ok = done.filter(r => r.status === 'done').length, bad = done.length - ok;
    return `<div class="card trial-flow${flows[key].custom ? ' is-custom' : ''}"><span class="trial-flow-icon">${flowIcon(key)}</span><span class="trial-flow-text"><span class="trial-flow-title"><a class="trial-flow-link" href="#trial/${key}"><strong>${escape(flows[key].name)}</strong></a>${flows[key].nokeep ? '<span class="badge red trial-nokeep" title="Mail xóa ở luồng này bị xóa hẳn">Không lưu data</span>' : ''}${renameButton(key, flows[key].name)}${flows[key].custom ? removeButton(key, flows[key].name) : ''}</span>${flows[key].hint ? `<span class="subtext">${escape(flows[key].hint)}</span>` : ''}</span>`
      + `<span class="trial-flow-stats"><span>${sheet.length ? `Bảng: <b>${sheet.length}</b> tài khoản${todo ? ` · ${todo} chưa làm` : ''}` : 'Bảng trống'}</span><span>Hôm nay: <b class="trial-n-done">✓ ${ok}</b> <b class="trial-n-error">✗ ${bad}</b></span></span><span class="trial-flow-go" aria-hidden="true">Vào làm →</span></div>`;
  };
  return `<div class="trial-page trial-choose"><section class="card hero"><div class="hero-copy"><span class="eyebrow">TIỆN ÍCH</span><h1>Nháp trial</h1><p>Chọn luồng làm việc. Mỗi luồng có bảng và thống kê theo ngày riêng, lưu trên máy chủ nên máy tính và điện thoại thấy giống nhau. Cần thêm luồng thì bấm + Thêm luồng.</p>${syncHtml()}</div></section><div class="trial-flows">${Object.keys(flows).map(card).join('')}`
    + `<button type="button" class="card trial-flow trial-flow-add" data-trial-add-flow><span class="trial-flow-icon" aria-hidden="true">+</span><span class="trial-flow-text"><strong>Thêm luồng</strong><span class="subtext">Tạo luồng riêng, ví dụ cho CTV hoặc một nhóm khách. Đổi tên, xóa được.</span></span></button></div></div>`;
}

// ---------- The Kho: lock, saving, other devices ----------
// "Đã lưu trong Kho · Kho tự khóa lúc 14:35", "Đang lưu…", or why it is not saved yet; with Khóa Kho.
function syncState() {
  const message = trialMessage();
  if (trialStatus() === 'ready' && message) return { kind: 'error', text: `Chưa lưu được: ${message} Tự thử lại sau ít giây.` };
  if (trialPending()) return { kind: 'saving', text: 'Đang lưu…' };
  // 0.55.0: a flow with «Không khoá luồng» stays open while on screen; the Kho keeps its own hour.
  const open = trialKhoOpen(), time = open ? new Intl.DateTimeFormat('vi-VN', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(trialExpires()) : '', free = !!trialFlows()[active?.flow]?.nolock;
  return { kind: 'saved', text: `Đã lưu${free ? (open ? ` · Luồng không tự khóa (Kho khóa lúc ${time})` : ' · Luồng không tự khóa (Kho đã khóa)') : time ? ` · Tự khóa lúc ${time}` : ''}` };
}
function syncHtml() { const state = syncState(); return `<p class="trial-sync is-${state.kind}" aria-live="polite"><span class="trial-sync-text">${escape(state.text)}</span><button type="button" class="trial-lock" data-trial-lock title="Khóa Kho và Nháp trial trên máy này ngay bây giờ">Khóa Kho</button></p>`; }
function syncLine(view) {
  const line = view.container.querySelector('.trial-sync'), text = line?.querySelector('.trial-sync-text'), state = syncState(); if (!text) return;
  if (text.textContent !== state.text) text.textContent = state.text;
  if (!line.classList.contains('is-' + state.kind)) line.className = `trial-sync is-${state.kind}`;
}
const busy = view => !!document.querySelector('dialog[open]') || (view.container.contains(document.activeElement) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName));
const lockNow = ctx => trialLock().catch(error => ctx.toast(error.message, 7000));
const adoptedText = d => `Đã đưa ${[d.rows && `${d.rows} tài khoản`, d.archived && `${d.archived} mail lưu trữ`].filter(Boolean).join(' và ')} của Nháp trial trên trình duyệt này lên máy chủ. Máy khác mở Nháp trial là thấy.`;
// Another device changed this flow (or its name): the rows are taken at once, so the next change starts from them;
// the sheet is drawn again now, or when the note or dialog being edited is closed.
function fromStore(view) {
  if (!trialFlows()[view.flow]) { view.ctx.toast('Luồng này vừa được xóa ở máy khác.', 7000); location.hash = 'trial'; return; }
  view.rows = readRows(view.flow);
  if (busy(view)) { view.stale = true; return; }
  redrawFromStore(view);
}
function redrawFromStore(view) {
  if (!trialFlows()[view.flow]) return fromStore(view);
  const hero = view.container.querySelector('.trial-hero'); if (hero) hero.outerHTML = heroHtml(view);
  renderArea(view);
}
function storeEvent(view, event, detail) {
  if (active !== view) return;
  if (event === 'locked' || (['kho', 'remote'].includes(event) && !trialKhoOpen() && !trialFlows()[view.flow]?.nolock)) { const { container, ctx, flow } = view; unmountTrial(); mountTrial(container, ctx, flow); return; }
  if (event === 'adopted') view.ctx.toast(adoptedText(detail), 9000);
  if (event === 'remote' || event === 'adopted') {
    if (view.flow) fromStore(view);
    else if (busy(view)) view.stale = true; else view.container.innerHTML = chooserHtml();
  }
  syncLine(view);
}
function legacyCount() { try { return trialLegacyCount(trialLegacy(localStorage)); } catch { return 0; } }
// Nháp trial while the Kho is locked: its password right here (the same Kho as Kho tài khoản).
function lockHtml() {
  const state = trialStatus(), legacy = legacyCount(), pending = trialPending();
  const body = state === 'unconfigured' ? '<h2>Chưa có mật khẩu Kho</h2><p>Nháp trial được khóa bằng mật khẩu Kho. Tạo mật khẩu ở Kho tài khoản trước rồi quay lại đây.</p><a class="primary link-button" href="#vault">Tạo mật khẩu Kho</a>'
    : opening(state) ? `<h2>Đang mở Nháp trial…</h2><p class="subtext">${state === 'loading' ? 'Đang tải dữ liệu.' : 'Đang kết nối.'}</p>`
    : state === 'failed' ? `<h2>Chưa mở được Nháp trial</h2><p class="vault-error" role="alert">${escape(trialMessage() || 'Lỗi kết nối.')}</p><button type="button" class="primary" data-trial-retry>Thử lại</button>`
    : `<h2>Mở Nháp trial</h2><p>Nhập mật khẩu Kho (mật khẩu của Kho tài khoản).</p>${unlockForm('trial-vault-password', 'Mở khóa')}`;
  const notes = [state !== 'unconfigured' && 'Tự khóa sau 1 tiếng. Luồng bật «Không khoá luồng» thì không tự khóa khi đang làm.', legacy && `Trình duyệt này còn ${legacy} tài khoản Nháp trial lưu riêng: mở là tự đưa lên máy chủ (Gmail đã có thì bỏ qua).`, pending && 'Còn thay đổi chưa lưu: mở để lưu.'].filter(Boolean);
  return `<div class="trial-page trial-locked"><section class="card hero"><div class="hero-copy"><span class="eyebrow">TIỆN ÍCH</span><h1>Nháp trial</h1><p>Nháp trial mã hóa trên máy chủ, mở bằng mật khẩu Kho: máy tính và điện thoại thấy cùng một dữ liệu.</p></div></section>`
    + `<section class="card vault-access trial-access">${body}${notes.length ? `<p>${notes.join(' ')}</p>` : ''}</section></div>`;
}
function mountLock(container, ctx, flow) {
  if (active?.lock && active.container === container && container.querySelector('.trial-locked')) { active.flow = flow; return; }
  unmountTrial();
  const view = { container, ctx, flow, lock: true, listeners: [] }; active = view;
  const paint = () => {
    const field = container.querySelector('#trial-vault-password'), value = field?.value || '', focused = !!field && document.activeElement === field;
    container.innerHTML = lockHtml();
    const next = container.querySelector('#trial-vault-password'); if (next && value) next.value = value; if (next && focused) next.focus();
  };
  paint();
  view.off = trialOnChange(event => {
    if (active !== view) return;
    if (event === 'ready') { unmountTrial(); mountTrial(container, ctx, view.flow); return; }
    if (event === 'kho' && trialKhoOpen()) { unmountTrial(); mountTrial(container, ctx, view.flow); return; }
    if (['locked', 'failed', 'checking', 'loading', 'unconfigured'].includes(event)) paint();
  });
  const retry = event => { if (event.target.closest('[data-trial-retry]')) trialCheck(true); };
  container.addEventListener('click', retry); view.listeners.push([container, 'click', retry, false]);
  // Opened meanwhile in Kho tài khoản or another tab: Nháp trial opens by itself.
  trialCheck(true);
  view.timer = setInterval(() => { if (!container.isConnected) unmountTrial(); else trialCheck(); }, 5000);
}
function mountChooser(container, ctx) {
  if (active?.container === container && active.flow === '' && !active.lock && container.querySelector('.trial-choose')) return;
  unmountTrial();
  const chooser = { container, ctx, flow: '', listeners: [] }; active = chooser;
  const again = () => { if (active === chooser) container.innerHTML = chooserHtml(); };
  const on = (target, type, handler) => { target.addEventListener(type, handler); chooser.listeners.push([target, type, handler, false]); };
  again();
  on(container, 'click', event => {
    if (event.target.closest('[data-trial-lock]')) return lockNow(ctx);
    if (event.target.closest('[data-trial-add-flow]')) return addFlow(ctx);
    const rename = event.target.closest('[data-trial-rename]'); if (rename) return renameFlow(ctx, rename.dataset.trialRename, again);
    const remove = event.target.closest('[data-trial-remove-flow]'); if (remove) return removeFlow(ctx, remove.dataset.trialRemoveFlow, again);
  });
  on(document, 'visibilitychange', () => { if (!document.hidden) trialTouch(true); });
  chooser.off = trialOnChange((event, detail) => storeEvent(chooser, event, detail));
  chooser.timer = setInterval(() => {
    if (!container.isConnected) { unmountTrial(); return; }
    trialTouch(); syncLine(chooser);
    if (!trialKhoOpen()) { unmountTrial(); mountTrial(container, ctx, ''); return; }
    if (chooser.stale && !busy(chooser)) { chooser.stale = false; again(); }
  }, 1000);
}
export function mountTrial(container, ctx, flow = '') {
  if (trialStatus() !== 'ready') return mountLock(container, ctx, flow);
  // The Kho closed: only a flow with «Không khoá luồng» stays open (0.55.0).
  if (!trialKhoOpen() && !trialFlows()[flow]?.nolock) return mountLock(container, ctx, flow);
  if (!trialFlows()[flow]) return mountChooser(container, ctx);
  if (active?.container === container && active.flow === flow && !active.lock && container.querySelector('.trial-page:not(.trial-choose):not(.trial-locked)')) return;
  unmountTrial();
  const view = { container, ctx, flow, rows: readRows(flow), filter: 'all', search: '', keys: new Map(), step: -1, armed: null, openDays: null, selected: new Set(), lastPick: null, lastCopied: null, listeners: [] };
  view.pasteOpen = !sheetRows(view).length;
  active = view;
  const on = (target, type, handler, capture = false) => { target.addEventListener(type, handler, capture); view.listeners.push([target, type, handler, capture]); };
  // A note goes into the row as it is now (rows may have been refreshed from another device while typing).
  const takeNote = field => { const row = view.rows.find(r => r.id === Number(field.dataset.id)); if (row) row.note = field.value.slice(0, NOTE_MAX); return row; };
  render(view);
  on(container, 'click', event => {
    // Copying a cell (the app copies it) marks its row, so the account being worked on is easy to spot.
    const copied = event.target.closest('.trial-grid [data-action="copy-info"]')?.closest('tr[data-row]');
    if (copied) { view.lastCopied = Number(copied.dataset.row); container.querySelectorAll('tr.is-copied').forEach(tr => tr.classList.remove('is-copied')); copied.classList.add('is-copied'); return; }
    if (event.target.classList.contains('trial-pick')) return pick(view, event.target, event.shiftKey);
    if (event.target.classList.contains('trial-pick-all')) { const on = event.target.checked; for (const box of container.querySelectorAll('.trial-pick')) on ? view.selected.add(Number(box.dataset.id)) : view.selected.delete(Number(box.dataset.id)); syncPicks(view); return; }
    const action = event.target.closest('[data-trial-bulk]'); if (action) return bulk(view, action.dataset.trialBulk, action);
    const status = event.target.closest('[data-trial-status]'); if (status) return setStatus(view, Number(status.dataset.id), status.dataset.trialStatus);
    const clearNote = event.target.closest('[data-trial-note-clear]'); if (clearNote) { const row = view.rows.find(r => r.id === Number(clearNote.dataset.trialNoteClear)); if (!row || !row.note) return; clearTimeout(view.noteTimer); view.noteTimer = 0; label(`xóa ghi chú ${row.email}`); row.note = ''; const field = clearNote.previousElementSibling; if (field) field.value = ''; writeRows(view); renderSummary(view); return; }
    if (event.target.closest('[data-trial-lock]')) return lockNow(ctx);
    const kho = event.target.closest('[data-trial-kho]'); if (kho) { const row = view.rows.find(r => r.id === Number(kho.dataset.trialKho)); if (row) toKho(view, [row]); return; }
    if (event.target.closest('[data-trial-rename]')) return renameFlow(ctx, flow, () => render(view));
    if (event.target.closest('[data-trial-add-flow]')) return addFlow(ctx);
    if (event.target.closest('[data-trial-remove-flow]')) return removeFlow(ctx, flow, () => ({ route: 'trial' }));
    const month = event.target.closest('[data-trial-month]'); if (month) return showMonth(view, month.dataset.trialMonth, month.dataset.status);
    // Copy from a divider (0.73.3): the ✓ rows from it down to the next divider, like Copy cả dòng / Copy Gmail above.
    const markCopy = event.target.closest('[data-trial-mark-copy],[data-trial-mark-copy-mail]');
    if (markCopy) {
      const mail = markCopy.hasAttribute('data-trial-mark-copy-mail'), g = trialGroupText(markBelow(view, Number(mail ? markCopy.dataset.trialMarkCopyMail : markCopy.dataset.trialMarkCopy)), 'done');
      if (!g.count) { view.ctx.toast('Chưa có mail ✓ nào kể từ mốc này.', 3000); return; }
      copyText(view, mail ? g.mails : g.lines, `Đã copy ${g.count} ${mail ? 'Gmail' : 'dòng'} ✓ kể từ mốc.`); return;
    }
    const copy = event.target.closest('[data-trial-copy]');
    if (copy) {
      const [kind, part] = copy.dataset.trialCopy.split('-'), day = trialDays(view.rows).find(d => d.key === copy.dataset.day);
      const g = trialGroupText(day?.rows || [], kind);
      if (g.count) copyText(view, part === 'mail' ? g.mails : g.lines, `Đã copy ${g.count} ${part === 'mail' ? 'Gmail' : 'dòng'} ${kind === 'done' ? 'xong' : 'lỗi'}.`);
      return;
    }
    const drop = event.target.closest('[data-trial-drop-errors]'); if (drop) return dropErrors(view, drop.dataset.trialDropErrors);
    const dropOk = event.target.closest('[data-trial-drop-done]'); if (dropOk) return dropDone(view, dropOk.dataset.trialDropDone);
    const remove = event.target.closest('[data-trial-delete]'); if (remove) return deleteRow(view, Number(remove.dataset.trialDelete), remove);
    const forever = event.target.closest('[data-trial-forever]'); if (forever) return toggleForever(view, Number(forever.dataset.trialForever));
    const mark = event.target.closest('[data-trial-mark]'); if (mark) return toggleMark(view, Number(mark.dataset.trialMark));
    const markName = event.target.closest('[data-trial-mark-name]'); if (markName) return renameMark(view, Number(markName.dataset.trialMarkName), markName);
    const edit = event.target.closest('[data-trial-edit]'); if (edit) return editRow(view, Number(edit.dataset.trialEdit));
    const restore = event.target.closest('[data-trial-restore]'); if (restore) return restoreRow(view, Number(restore.dataset.trialRestore));
    const filter = event.target.closest('[data-trial-filter]'); if (filter) { view.filter = filter.dataset.trialFilter; view.selected.clear(); renderArea(view); return; }
    if (event.target.closest('[data-trial-focus]')) return setFocus(!focusMode);
    if (event.target.closest('[data-trial-undo]')) return travel(view, true);
    if (event.target.closest('[data-trial-redo]')) return travel(view, false);
    if (event.target.closest('[data-trial-log]')) return showLog(view);
    if (event.target.closest('[data-trial-clean]')) return cleanStats(view);
    if (event.target.closest('[data-trial-adv-go]')) return advGo(view);
    if (event.target.closest('[data-trial-adv-clear]')) return advClear(view);
    if (event.target.closest('[data-trial-adv-full]')) return setAdvFull(!advFull);
    if (event.target.closest('[data-trial-reports]')) return showReports(view);
    if (event.target.closest('[data-trial-adv-report]')) return advReport(view);
    if (event.target.closest('[data-trial-adv-sort]')) { advSort = { paste: 'old', old: 'new', new: 'paste' }[advSort]; return advRedraw(view, '[data-trial-adv-sort]'); }
    if (event.target.closest('[data-trial-keys]')) return showKeys(view);
    if (event.target.closest('[data-trial-select-mode]')) return toggleSweep(view);
    const act = event.target.closest('[data-trial-act]')?.dataset.trialAct;
    if (act === 'file') container.querySelector('#trial-file').click();
    else if (act === 'export') exportRows(view);
    else if (act === 'add') previewRows(view);
    else if (act === 'clear') clearSheet(view);
  });
  // <details> toggle does not bubble: listen in the capture phase to remember which days are open.
  on(container, 'toggle', event => {
    if (event.target.classList?.contains('trial-input')) {
      view.pasteOpen = event.target.open; const hint = event.target.querySelector('summary .subtext'); if (hint) hint.textContent = pasteHint(view.pasteOpen);
      if (view.pasteOpen) event.target.querySelector('#trial-paste')?.focus({ preventScroll: true });
      return;
    }
    if (event.target.classList?.contains('trial-adv-box')) { view.advOpen = event.target.open; if (view.advOpen) event.target.querySelector('#trial-adv-input')?.focus({ preventScroll: true }); return; }
    const day = event.target.closest?.('.trial-day'); if (!day || !view.openDays) return; if (day.open) view.openDays.add(day.dataset.day); else view.openDays.delete(day.dataset.day);
  }, true);
  on(container, 'input', event => {
    if (event.target.id === 'trial-adv-input') { advText = event.target.value; const tag = view.container.querySelector('.trial-adv-count'); if (tag) tag.innerHTML = advCount(event.target.value); return; }
    if (event.target.id === 'trial-search') { clearTimeout(view.searchTimer); view.searchTimer = setTimeout(() => { view.search = event.target.value; view.selected.clear(); renderArea(view); }, 150); return; }
    if (event.target.classList.contains('trial-note')) {
      const field = event.target; if (!takeNote(field)) return;
      clearTimeout(view.noteTimer); view.noteTimer = setTimeout(() => { view.noteTimer = 0; const row = takeNote(field); if (row) label(`ghi chú ${row.email}`); writeRows(view); if (row?.status) renderSummary(view); }, 400);
    }
  });
  on(container, 'change', event => {
    if (event.target.id === 'trial-adv-sort') { advSort = event.target.value; return advRedraw(view, '#trial-adv-sort'); }
    if (event.target.id === 'trial-adv-day') { advDay = event.target.value; return advRedraw(view, '#trial-adv-day'); }
    if (event.target.matches('[data-trial-nolock]')) return toggleNoLock(view, event.target.checked);
    if (event.target.matches('[data-trial-mark-dim]')) return toggleDim(view, event.target.checked);
    if (event.target.matches('[data-trial-move]')) { const to = event.target.value; event.target.value = ''; if (to) bulk(view, 'move', { dataset: { to } }); return; }
    if (event.target.id === 'trial-file') { const file = event.target.files?.[0]; event.target.value = ''; addFile(view, file); }
    else if (event.target.classList.contains('trial-note')) { clearTimeout(view.noteTimer); view.noteTimer = 0; const noted = takeNote(event.target); if (noted) label(`ghi chú ${noted.email}`); writeRows(view); renderSummary(view); }
  });
  on(container, 'keydown', event => { if (event.key === 'Enter' && event.target.classList.contains('trial-note')) event.target.blur(); if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target.id === 'trial-adv-input') { event.preventDefault(); advGo(view); } });
  on(container, 'dragover', event => { if (event.target.closest('.trial-input') && event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); event.target.closest('.trial-input').classList.add('dragging'); } });
  on(container, 'dragleave', event => { if (!event.relatedTarget || !event.target.closest('.trial-input')?.contains(event.relatedTarget)) container.querySelector('.trial-input')?.classList.remove('dragging'); });
  on(container, 'drop', event => { const zone = event.target.closest('.trial-input'); if (!zone || !event.dataTransfer?.files?.length) return; event.preventDefault(); zone.classList.remove('dragging'); addFile(view, event.dataTransfer.files[0]); });
  // Paste in the box Dán danh sách only (0.49.0: no longer anywhere on the page): it goes in where the cursor is, then
  // the preview.
  on(document, 'paste', event => {
    const box = event.target.closest?.('#trial-paste');
    if (!box || !container.contains(box) || document.querySelector('dialog[open]')) return;
    const file = [...(event.clipboardData?.files || [])][0];
    if (file) { event.preventDefault(); addFile(view, file); return; }
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!text.trim()) return;
    event.preventDefault(); box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
    previewRows(view, box.value, { source: 'dán', box });
  });
  on(document, 'change', event => { if (event.target.closest?.('#modal-fields') && event.target.matches('[data-trial-day-pick], [data-trial-day-all]')) dayPicks(event); });
  // Other devices and tabs: what they saved shows here (fetched every 15 seconds, and when this tab comes back).
  on(document, 'visibilitychange', () => { if (!document.hidden) trialTouch(true); });
  view.off = trialOnChange((event, detail) => storeEvent(view, event, detail));
  view.timer = setInterval(() => tick(view), 1000);
}

if (typeof document !== 'undefined') {
  // The Kho password of Nháp trial and Mail trial lưu trữ.
  document.addEventListener('submit', async event => {
    const form = event.target.closest?.('form[data-trial-unlock]'); if (!form) return;
    event.preventDefault();
    const button = form.querySelector('button[type=submit]'), error = form.querySelector('.vault-error'), field = form.elements.password;
    button.disabled = true; error.textContent = ''; field.blur();
    try { await trialUnlock(field.value); field.value = ''; }
    catch (problem) { if (field.isConnected) { error.textContent = problem.message; field.focus(); field.select(); } }
    finally { if (button.isConnected) button.disabled = false; }
  });
  // Khách lưu trữ follows the Kho as well: Mail trial lưu trữ opens, locks and updates with it.
  trialOnChange(event => {
    if (!archiveRedraw || active || !document.querySelector('.trial-archive') || !['ready', 'locked', 'remote', 'failed', 'kho', 'unconfigured'].includes(event)) return;
    if (document.querySelector('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    archiveRedraw();
  });
}

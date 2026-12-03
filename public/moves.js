// Tra cứu & chuyển nhóm — admin side: Family status shown to customers, invite link pools,
// bulk moves (one invite per customer), move progress and the customer lookup page settings.
import { familyStatusLabels, inviteExpiry, familyOccupancy, sortCustomers } from './domain.js';

const $ = selector => document.querySelector(selector);
const statusColors = { active: 'green', checking: 'amber', scanned: 'amber', disabled: 'red' };
const problem = status => status && status !== 'active';
const moveStates = {
  // Giving the customer their link is the end of the shop's work; joining is not tracked.
  assigned: ['blue', 'Đã giao link'], opened: ['green', 'Khách đã mở link'], failed: ['blue', 'Đã giao link'],
  joined: ['green', 'Đã vào nhóm'], cancelled: ['', 'Đã thu hồi link'], stale: ['', 'Khách đã chuyển hoặc bị xóa'],
  waiting: ['amber', 'Chờ link · khách tra cứu là nhận']
};
export const reportLabels = { twelve_months: 'Google báo chỉ được đổi nhóm 1 lần trong 12 tháng', invite_used: 'Lời mời đã dùng hoặc hết hạn', other_family: 'Khách đang ở nhóm gia đình khác', other: 'Lỗi khác' };
// Lời nhắn mẫu: the shop's own messages (Cài đặt tra cứu → Lời nhắn mẫu). Nothing is filled in by itself:
// tapping a template puts it in the message box, and the box's text can be kept as a new template.
const shortText = t => t.length > 42 ? t.slice(0, 40).trimEnd() + '…' : t;
// A template: { text, video, link, link_note } — the last three make a Lỗi ngoại lệ.
const tplText = t => typeof t === 'string' ? t : t?.text || '';
const tplExtra = t => !!(t && typeof t === 'object' && (t.video || t.link || t.link_note));
const firstLine = s => String(s || '').split('\n').map(x => x.trim()).find(Boolean) || '';
const linkHost = url => String(url || '').replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0];
// The label on a template button: its name, else the ready-made one it came from, else the first line of its message.
const presetOf = t => PRESET_TEMPLATES.find(p => t?.link === p.link && (t?.link_note === p.link_note || t?.video === p.video));
const tplName = t => shortText(typeof t === 'string' ? firstLine(t) : t?.name || presetOf(t)?.label || firstLine(t?.text) || (tplExtra(t) ? 'Lỗi ngoại lệ' + (t.link ? ' · ' + linkHost(t.link) : '') : '') || 'Mẫu');
const tplSame = (a, b) => tplText(a) === tplText(b) && ['video', 'link', 'link_note'].every(k => (a?.[k] || '') === (b?.[k] || ''));
const presetSaved = (list, p) => list.some(t => presetOf(t) === p);
// Picker above the message box: saved templates as buttons (× deletes, asks once), "Mẫu có sẵn" only while not saved,
// and "+ Lưu nội dung đang viết" asks for a short name inline.
// mode 'notice': every template plus ready-made ones; 'status': plain messages only (no link/note/video there).
export function templatePicker(ctx, target, mode = 'notice', current = null) {
  const list = ctx.state.message_templates || [], { escape } = ctx, presets = mode === 'notice';
  const suggest = presets ? PRESET_TEMPLATES.map((p, i) => [p, i]).filter(([p]) => !presetSaved(list, p)) : [];
  const chips = list.map((t, i) => [t, i]).filter(([t]) => mode !== 'status' || (tplText(t) && !tplExtra(t))).map(([t, i]) => {
    const extra = tplExtra(t), active = !!current && tplSame(t, current);
    const tip = (extra ? 'Lỗi ngoại lệ' + (t.video ? ' · có video' : '') + (t.link ? ' · có link' : '') + (t.link_note ? ' · có ghi chú' : '') + '\n' : '') + tplText(t);
    return `<span class="tpl-chip${extra ? ' is-extra' : ''}${active ? ' is-active' : ''}"><button type="button" class="tpl-use" data-template-use="${i}" title="${escape(tip)}" aria-pressed="${active}">${extra ? `<span class="tpl-badge${t.video ? ' has-video' : ''}" aria-hidden="true"></span>` : ''}<span class="tpl-name">${escape(tplName(t))}</span></button><button type="button" class="tpl-del" data-template-del="${i}" title="Xoá mẫu" aria-label="Xoá mẫu ${escape(tplName(t))}">×</button></span>`;
  }).join('');
  return `<div class="tpl-picker" data-template-target="${target}" data-mode="${mode}">`
    + `<div class="tpl-head"><span class="tpl-title">Lời nhắn mẫu</span><span class="tpl-tools"><button type="button" class="tpl-tool" data-template-save>+ Lưu nội dung đang viết</button><button type="button" class="tpl-tool" data-action="message-templates">Quản lý mẫu</button></span></div>`
    + `<div class="tpl-list">${chips || '<span class="tpl-empty">Chưa có mẫu. Viết nội dung rồi bấm “+ Lưu nội dung đang viết”.</span>'}</div>`
    + (suggest.length ? `<div class="tpl-suggest"><span class="tpl-suggest-label">Mẫu có sẵn</span>${suggest.map(([p, i]) => `<button type="button" class="tpl-preset" data-template-preset="${i}" title="Điền sẵn cách xử lý, link, ghi chú và video hướng dẫn">+ ${escape(p.label)}</button>`).join('')}</div>` : '')
    + `<div class="tpl-save-row" hidden><input type="text" maxlength="60" class="tpl-save-name" placeholder="Tên mẫu, ví dụ: Khách đi du lịch" aria-label="Tên mẫu"><button type="button" class="primary tiny" data-template-save-confirm>Lưu mẫu</button><button type="button" class="secondary tiny" data-template-save-cancel>Huỷ</button></div>`
    + '</div>';
}
// The Lỗi ngoại lệ part of a form (notice dialog, template manager): note and link customers copy, guide video.
const formExtra = form => form?.querySelector('[data-exception]');
function readExtra(form) {
  const on = formExtra(form); if (!on || !on.checked) return { video: '', link: '', link_note: '' };
  return { video: form.querySelector('[data-video-field] input[type=hidden]')?.value || '', link: form.querySelector('[name=link]')?.value.trim() || '', link_note: form.querySelector('[name=link_note]')?.value.trim() || '' };
}
function fillExtra(ctx, form, t) {
  const on = formExtra(form); if (!on) return;
  on.checked = tplExtra(t); on.dispatchEvent(new Event('change', { bubbles: true }));
  const link = form.querySelector('[name=link]'), note = form.querySelector('[name=link_note]'), video = form.querySelector('[data-video-field]');
  if (link) link.value = t?.link || ''; if (note) note.value = t?.link_note || ''; if (video) video.outerHTML = videoField(ctx, 'video', t?.video || '');
}
const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
// Videos shipped with the app (no upload): id → [name, url].
const BUILTIN_VIDEOS = { travel: ['Video có sẵn: Cách lấy lại YouTube Premium khi mất gói (1:30)', '/api/lookup/guide-video/travel'] };
export function videoField(ctx, name, id) {
  if (BUILTIN_VIDEOS[id]) { const [label, url] = BUILTIN_VIDEOS[id]; return `<div class="video-field" data-video-field><input type="hidden" name="${name}" value="${id}"><div class="video-current"><span class="video-name">${ctx.escape(label)}</span><a class="template-link" href="${url}" target="_blank" rel="noopener">Xem thử</a><button type="button" class="template-link" data-video-clear>Bỏ video</button></div><label class="video-pick secondary link-button tiny"><input type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm" data-video-upload> Đổi sang video của bạn</label><span class="video-progress" aria-live="polite"></span></div>`; }
  const media = id ? (ctx.state.media || []).find(m => m.id === id) : null;
  return `<div class="video-field" data-video-field><input type="hidden" name="${name}" value="${media ? media.id : ''}"><div class="video-current">${media ? `<span class="video-name">${ctx.escape(media.name)} · ${sizeText(media.size)}</span><a class="template-link" href="/api/lookup/media/${media.id}" target="_blank" rel="noopener">Xem thử</a><button type="button" class="template-link" data-video-clear>Bỏ video</button>` : `<span class="subtext-inline">Chưa có video.</span><button type="button" class="template-link" data-video-builtin="travel">Dùng video có sẵn: Khách đi du lịch</button>`}</div><label class="video-pick secondary link-button tiny"><input type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm" data-video-upload> ${media ? 'Đổi video' : 'Chọn video để tải lên'}</label><span class="video-progress" aria-live="polite"></span></div>`;
}
// Ready-made Lỗi ngoại lệ: Google's household check fails while the customer is away (from the shop's travel guide video).
export const PRESET_TEMPLATES = [{
  label: 'Khách đi du lịch (lỗi hộ gia đình)',
  text: `Google đang báo tài khoản của bạn không ở cùng hộ gia đình với chủ nhóm (thường do bạn đang đi du lịch hoặc ở nơi khác). Làm theo 6 bước sau, có video hướng dẫn bên dưới:
1. Mở tab ẩn danh (Chrome: ⋮ → Thẻ ẩn danh mới · Safari: nút tab → Riêng tư).
2. Bấm Copy link bên dưới, dán vào tab ẩn danh và mở.
3. Đăng nhập đúng Gmail đang bị mất Premium.
4. Câu "sống cùng hộ gia đình": chọn Có. Câu tiếp theo: tick "Tôi đang đi du lịch". Trang tiếng Anh thì chọn Yes và dòng có chữ "travel".
5. Bấm Copy ghi chú bên dưới, dán nguyên văn vào ô "Có điều gì khác chúng tôi cần biết không?", rồi tick "Tôi đồng ý".
6. Bấm Gửi và chờ email trả lời (thường trong 24 giờ). Có email rồi mà vẫn chưa có Premium thì nhắn shop để shop mời lại.`,
  link: 'https://support.google.com/youtube/contact/familyplan_support',
  video: 'travel',
  link_note: 'I am part of the same household as the Family Manager. We live together at the same home address. I am currently traveling, so I am using YouTube from a different location for a short time. This may have caused the household check to fail, but I confirm that I live in the same household and I am a legitimate member of this Family Group. Please restore my YouTube Premium family membership. Thank you.',
}];
export function exceptionFields(ctx, values = {}) {
  const on = !!(values.video || values.link || values.link_note);
  return `<label class="check-field exception-toggle"><input type="checkbox" data-exception${on ? ' checked' : ''}> <span><strong>Lỗi ngoại lệ</strong> — khách thấy cách xử lý ở trên, kèm <strong>ghi chú</strong> và <strong>link</strong> có nút Copy, và <strong>video hướng dẫn</strong>.</span></label>
    <div class="exception-fields"${on ? '' : ' hidden'}>
      <div class="form-field"><label>Ghi chú cho khách copy</label><textarea name="link_note" maxlength="1000" rows="3" placeholder="Ví dụ: nội dung khách cần dán khi Google hỏi">${ctx.escape(values.link_note || '')}</textarea></div>
      <div class="form-field"><label>Link cho khách copy</label><input name="link" type="text" inputmode="url" autocomplete="off" maxlength="500" placeholder="https://…" value="${ctx.escape(values.link || '')}"></div>
      <div class="form-field"><label>Video hướng dẫn</label>${videoField(ctx, 'video', values.video || '')}<p class="subtext">MP4, MOV hoặc WebM, tối đa 80 MB. Quay bằng iPhone nên chọn Camera → Định dạng → <strong>Tương thích nhất</strong> để máy Android cũng xem được.</p></div>
    </div>`;
}
async function uploadVideo(ctx, input) {
  const file = input.files?.[0]; if (!file) return;
  const field = input.closest('[data-video-field]'), progress = field.querySelector('.video-progress'), submit = document.querySelector('#modal-form button[type=submit]');
  if (file.size > 80 * 1024 * 1024) { ctx.toast('Video tối đa 80 MB. Cắt ngắn hoặc giảm chất lượng rồi tải lại.'); input.value = ''; return; }
  if (submit) submit.disabled = true; input.disabled = true; progress.textContent = 'Đang tải video… 0%';
  try {
    const start = await ctx.post('media', { name: file.name, size: file.size, type: file.type });
    for (let offset = 0; offset < file.size; offset += start.chunk) {
      const bytes = new Uint8Array(await file.slice(offset, offset + start.chunk).arrayBuffer()); let bin = '';
      for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
      await ctx.post(`media/${start.id}/chunk`, { offset, data: btoa(bin) });
      progress.textContent = `Đang tải video… ${Math.round((offset + bytes.length) / file.size * 100)}%`;
    }
    const done = await ctx.post(`media/${start.id}/finish`, {});
    ctx.state.media = [...(ctx.state.media || []), { id: done.id, name: done.name, size: done.size }];
    field.outerHTML = videoField(ctx, field.querySelector('input[type=hidden]').name, done.id);
    ctx.toast('Đã tải video lên. Bấm Lưu để gắn vào thông báo.');
  } catch (error) { progress.textContent = ''; input.disabled = false; input.value = ''; ctx.toast(error.message); }
  finally { if (submit) submit.disabled = false; }
}
export function initMessageTemplates(ctx) {
  document.addEventListener('keydown', event => {
    if (!event.target.matches?.('.tpl-save-name')) return;
    if (event.key === 'Enter') { event.preventDefault(); event.target.closest('.tpl-save-row').querySelector('[data-template-save-confirm]').click(); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.target.closest('.tpl-save-row').hidden = true; }
  });
  document.addEventListener('input', event => {
    const form = event.target.closest?.('form'); if (!form || event.target.matches('.tpl-save-name')) return;
    form.querySelectorAll('.tpl-chip.is-active').forEach(c => { c.classList.remove('is-active'); c.querySelector('.tpl-use').setAttribute('aria-pressed', 'false'); });
  });
  document.addEventListener('change', event => {
    if (event.target.matches?.('[data-video-upload]')) { uploadVideo(ctx, event.target); return; }
    if (event.target.matches?.('[data-exception]')) { const box = event.target.closest('form, .template-block')?.querySelector('.exception-fields'); if (box) box.hidden = !event.target.checked; }
  });
  document.addEventListener('click', async event => {
    const clearField = event.target.closest('[data-clear-field]');
    if (clearField) { event.preventDefault(); const box = document.getElementById(clearField.dataset.clearField); if (box) { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); box.focus(); } clearField.remove(); return; }
    const remove = event.target.closest('[data-notice-remove]');
    if (remove) { // empty everything and save: the notice is gone for customers
      const form = remove.closest('form'); form.querySelector('[name=notice]').value = '';
      const on = formExtra(form); if (on?.checked) { on.checked = false; on.dispatchEvent(new Event('change', { bubbles: true })); }
      form.requestSubmit(form.querySelector('button[type=submit]')); return;
    }
    const builtin = event.target.closest('[data-video-builtin]');
    if (builtin) { const field = builtin.closest('[data-video-field]'); field.outerHTML = videoField(ctx, field.querySelector('input[type=hidden]').name, builtin.dataset.videoBuiltin); return; }
    const preset = event.target.closest('[data-template-preset]');
    const presetPick = preset?.closest('[data-template-target]'), presetBox = presetPick && document.getElementById(presetPick.dataset.templateTarget);
    if (presetBox) { const p = PRESET_TEMPLATES[Number(preset.dataset.templatePreset)]; presetBox.value = p.text; fillExtra(ctx, presetBox.closest('form'), p); presetPick.querySelectorAll('.tpl-chip.is-active').forEach(c => c.classList.remove('is-active')); presetBox.focus(); ctx.toast('Đã điền mẫu có sẵn. Bấm + Lưu nội dung đang viết nếu muốn giữ làm mẫu.'); return; }
    if (preset) {
      const p = PRESET_TEMPLATES[Number(preset.dataset.templatePreset)], rows = [...document.querySelectorAll('#modal-form [data-template-row]')];
      const row = rows.find(r => !r.querySelector('[data-tpl-text]').value.trim() && !readExtra(r).video && !readExtra(r).link && !readExtra(r).link_note);
      if (!row) { ctx.toast('Hết ô mẫu trống. Xoá bớt một mẫu, Lưu, rồi mở lại.'); return; }
      row.querySelector('[data-tpl-text]').value = p.text; row.querySelector('[data-tpl-name]').value = p.label.replace(/ \(.*\)$/, ''); fillExtra(ctx, row, p); preset.remove();
      row.scrollIntoView({ block: 'start', behavior: 'smooth' }); ctx.toast('Đã điền mẫu kèm video có sẵn. Bấm Lưu.');
      return;
    }
    const clear = event.target.closest('[data-video-clear]');
    if (clear) { const field = clear.closest('[data-video-field]'); field.outerHTML = videoField(ctx, field.querySelector('input[type=hidden]').name, ''); return; }
    const pick = event.target.closest('.tpl-picker'); if (!pick) return;
    const box = document.getElementById(pick.dataset.templateTarget); if (!box) return;
    const list = ctx.state.message_templates || [], form = box.closest('form');
    const current = () => ({ text: box.value.trim(), ...readExtra(form) });
    const redraw = value => { const html = templatePicker(ctx, pick.dataset.templateTarget, pick.dataset.mode, value); pick.outerHTML = html; };
    const use = event.target.closest('[data-template-use]');
    if (use) {
      // A ready-made template saved without its steps gets them back, so customers are not left with only a link.
      const t = list[Number(use.dataset.templateUse)]; box.value = tplText(t) || (presetOf(t) && form.querySelector('[data-exception]') ? presetOf(t).text : ''); fillExtra(ctx, form, t);
      pick.querySelectorAll('.tpl-chip').forEach(c => { const on = c.contains(use); c.classList.toggle('is-active', on); c.querySelector('.tpl-use').setAttribute('aria-pressed', on); });
      box.focus(); return;
    }
    const del = event.target.closest('[data-template-del]');
    if (del) {
      const chip = del.closest('.tpl-chip');
      if (!chip.classList.contains('confirm')) { // first tap asks, second tap deletes
        pick.querySelectorAll('.tpl-chip.confirm').forEach(c => { c.classList.remove('confirm'); c.querySelector('.tpl-del').textContent = '×'; });
        chip.classList.add('confirm'); del.textContent = 'Xoá?'; del.title = 'Bấm lần nữa để xoá mẫu';
        clearTimeout(del._t); del._t = setTimeout(() => { if (del.isConnected) { chip.classList.remove('confirm'); del.textContent = '×'; del.title = 'Xoá mẫu'; } }, 3000);
        return;
      }
      del.disabled = true;
      try {
        const n = Number(del.dataset.templateDel), name = tplName(list[n]);
        const saved = await ctx.patch('message-templates', { templates: list.filter((_, k) => k !== n) });
        ctx.state.message_templates = saved.templates; redraw(current()); ctx.toast(`Đã xoá mẫu “${name}”.`);
      } catch (error) { ctx.toast(error.message); del.disabled = false; }
      return;
    }
    const row = pick.querySelector('.tpl-save-row'), nameInput = row.querySelector('input');
    if (event.target.closest('[data-template-save-cancel]')) { row.hidden = true; return; }
    if (event.target.closest('[data-template-save]')) {
      const value = current();
      if (!value.text && !value.video && !value.link && !value.link_note) { ctx.toast('Viết lời nhắn vào ô trước rồi mới lưu làm mẫu.'); box.focus(); return; }
      if (list.some(t => tplSame(t, value))) { ctx.toast('Nội dung này đã có trong mẫu.'); return; }
      row.hidden = false; nameInput.value = tplName({ ...value, name: '' }).replace(/…$/, ''); nameInput.focus(); nameInput.select(); return;
    }
    const confirm = event.target.closest('[data-template-save-confirm]');
    if (confirm) {
      const value = current(); confirm.disabled = true;
      try {
        const saved = await ctx.patch('message-templates', { templates: [...list, { ...value, name: nameInput.value.trim() }] });
        ctx.state.message_templates = saved.templates; redraw(value); ctx.toast('Đã lưu làm lời nhắn mẫu.');
      } catch (error) { ctx.toast(error.message); confirm.disabled = false; }
    }
  });
}

// The page link the shop shares: the short link when one is set (beeflix.vn/haiytb), else this site.
export const lookupPageUrl = (state = {}) => { const base = state.lookup_settings?.short_domain; return base ? (/^https?:\/\/[^/]+\/./.test(base) ? base : base + '/') : location.origin + '/tra-cuu.html'; };
export function familyStatus(state, familyId) {
  return (state.family_statuses || []).find(s => s.family_id === familyId) || { family_id: familyId, status: 'active', note: '', updated_at: '', revision: 0 };
}
const codeOf = (state, address) => state.lookup_codes?.[address] || '';
// Short link the shop sends: https://domain/?K7P2QX (older #ma= links keep working).
// With a path (beeflix.vn/haiytb) the code follows directly: beeflix.vn/haiytb?K7P2QX.
const personalLink = (state, code) => { const base = state.lookup_settings?.short_domain || location.origin; return /^https?:\/\/[^/]+\/./.test(base) ? `${base}?${code}` : `${base}/?${code}`; };
// Seller page for resellers' customers: same lookup with nothing about the shop (no name, no contacts).
export const sellerPageUrl = () => location.origin + '/kiem-tra.html';
export function sellerMessage(state, member) {
  const code = codeOf(state, member.email); if (!code) return '';
  return `Link tra cứu: ${sellerPageUrl()}?${code}\nGmail: ${member.email} · Mã tra cứu: ${code}\nKhi YouTube Premium có vấn đề, mở link bằng Chrome hoặc Safari để xem tình trạng nhóm và nhận link vào nhóm mới.`;
}
export function lookupMessage(state, member) {
  const code = codeOf(state, member.email); if (!code) return '';
  return `Link tra cứu Family của bạn: ${personalLink(state, code)}\nGmail: ${member.email} · Mã tra cứu: ${code}\nKhi YouTube Premium có vấn đề, mở link bằng Chrome hoặc Safari để xem tình trạng nhóm và nhận link vào nhóm mới.`;
}
const isJoin = move => move.from_family_id == null && !move.from_family_name;
function moveMessage(state, move) {
  const code = codeOf(state, move.email); if (!code) return '';
  // Customers never see Family names (the shop names them to remember them).
  if (isJoin(move)) return `Chào bạn, link vào nhóm của bạn ở đây. Mở bằng Chrome hoặc Safari, nhập Gmail ${move.email}: ${personalLink(state, code)}\nMã tra cứu: ${code}`;
  return `Chào bạn, nhóm YouTube của bạn đang gặp sự cố nên shop đã chuẩn bị nhóm mới, hạn dùng giữ nguyên. Mở link này bằng Chrome hoặc Safari, nhập Gmail ${move.email} để lấy link vào nhóm mới: ${personalLink(state, code)}\nMã tra cứu: ${code}`;
}
// Result of Lấy link từ Gmail (button and the 10-minute check in sheets.js).
export function gmailSummary(result) {
  const parts = [];
  if (result.added) parts.push(`thêm ${result.added} link`);
  if (result.updated) parts.push(`cập nhật ${result.updated} link`);
  const gen = (result.gen_added || 0) + (result.gen_updated || 0);
  let text = parts.length ? `Đã ${parts.join(', ')} từ Gmail${result.families?.length ? ' cho ' + result.families.join(', ') : ''}.` : gen ? '' : result.found ? 'Link mời trong Gmail đã có đủ trên web.' : 'Không thấy thư mời Family nào trong 14 ngày qua.';
  if (gen) text += `${text ? ' ' : ''}Tiện ích → Gen mail mời có ${gen} link mới.`;
  if (result.assigned) text += ` Đã gán ${result.assigned} link cho khách trong Family.`;
  if (result.skipped_deleted) text += ` Bỏ qua ${result.skipped_deleted} link bạn đã xóa.`;
  if (result.unmatched_count) text += ` ${result.unmatched_count} thư chưa khớp mail chủ Family nào (${result.unmatched.slice(0, 3).join(', ')}${result.unmatched_count > 3 ? '…' : ''}).`;
  return text;
}
const gmailButton = ctx => ctx.state.gmail_import ? ctx.btn('invites-gmail', 'Lấy link từ Gmail', 'secondary', 'title="Đọc thư mời Family trong Gmail 14 ngày qua và thêm link vào đúng Family"') : '';

// ---- Gen mail mời: + addresses on the shop's Gmail, then their links from Gmail ----
const DAY = 86400000;
const inviteFor = (state, address) => (state.invites || []).filter(i => String(i.label).toLowerCase() === address).at(-1);
// Addresses made in the last 14 days (an invitation lasts two weeks), newest first.
const recentMails = (state, familyId) => (state.invite_mails || []).filter(m => m.family_id === familyId && Date.now() - Date.parse(m.created_at) < 14 * DAY).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id - b.id);
const pendingMails = (state, familyId) => recentMails(state, familyId).filter(m => !inviteFor(state, m.email));
const suggestedCount = (state, familyId) => Math.min(5, Math.max(1, 5 - familyOccupancy(state.members, familyId).occupied));
// Add Family: pick how many addresses to make together with the Family (all on the shop Gmail).
export function inviteMailFields(ctx) {
  const { state, escape } = ctx;
  return `<div class="form-field"><label for="field-invite_count">Gen mail mời</label><select id="field-invite_count" name="invite_count">${[[0, 'Không tạo'], ...[1, 2, 3, 4, 5].map(n => [n, n + ' mail'])].map(([value, text]) => `<option value="${value}">${text}</option>`).join('')}</select></div>`
    + `<p class="subtext">Tạo luôn khi lưu Family: ${escape(state.invite_base_email || 'haihoangrr@gmail.com').replace('@', '+<em>đuôi ngẫu nhiên</em>@')}, không bao giờ trùng mail đã tạo.</p>`;
}
export async function createInviteMails(ctx, familyId, count) {
  count = Number(count); if (!count) return null;
  return ctx.post(`families/${familyId}/invite-mails`, { count });
}
// Family page: choosing a number creates the addresses at once.
const genMenu = (ctx, family) => `<details class="gen-menu"><summary class="secondary">Gen mail mời</summary><div class="gen-menu-list" role="group" aria-label="Số mail mời cần tạo">${[1, 2, 3, 4, 5].map(n => ctx.btn('invite-mails-gen', n + ' mail', 'secondary tiny', `data-id="${family.id}" data-count="${n}"`)).join('')}</div></details>`;
export function showInviteMails(ctx, result) {
  const { escape, state } = ctx, family = state.families.find(f => f.id === result.family_id), all = result.mails.join(', ');
  const autoNote = result.auto_assign ? (result.targets?.length
    ? `<p class="notice">Khi link về, web tự gán sẵn cho ${result.targets.length} khách theo thứ tự — ${result.targets.map(t => `<strong>${escape(t.name || t.email)}</strong>`).join(', ')}. Khách tra cứu sẽ thấy đúng link của mình. Khách “Đã mời, chưa vào” không được gán sẵn.</p>`
    : '<p class="notice">Chưa có khách cần link. Khi bạn <strong>Thêm khách</strong> mới với trạng thái <strong>Mua mới</strong> (trước hay sau khi Lấy link mời đều được), web tự giao link này cho khách đó. Khách đang ở trong nhóm không bị gán.</p>') : '';
  ctx.modal('Mail mời · ' + result.family_name, `<p>Đã tạo ${result.mails.length} mail mời mới.</p>${autoNote}<div class="lookup-mail-list">${result.mails.map(address => `<div class="info-line"><strong class="info-text">${escape(address)}</strong>${ctx.copyButton(address, 'mail mời')}</div>`).join('')}</div><div class="row-actions">${ctx.copyButton(all, 'tất cả mail mời', 'Copy tất cả mail')}</div>`
    + `<ol class="lookup-steps"><li>Đăng nhập tài khoản chủ Family${family ? ` <strong>${escape(family.manager_email)}</strong>` : ''}, mở trang quản lý nhóm gia đình và mời các mail trên.</li><li>${state.gmail_import ? 'Quay lại Family này, bấm <strong>Lấy link mời</strong>: web hiện link của từng mail và lưu vào kho link.' : 'Mở từng thư mời trong Gmail, chuột phải nút Accept invitation → sao chép link, rồi bấm <strong>+ Thêm link mời</strong>.'}</li></ol>`, async () => {}, 'Đóng');
}
function fetchedMailsTable(ctx, familyId) {
  const { state, escape } = ctx, mails = recentMails(state, familyId);
  if (!mails.length) return '<p class="muted">Family này chưa có mail mời tạo trong 14 ngày qua. Bấm Gen mail mời để tạo.</p>';
  const rows = mails.map(m => {
    const invite = inviteFor(state, m.email), elsewhere = invite && invite.family_id !== familyId ? state.families.find(f => f.id === invite.family_id) : null;
    const status = !invite ? '<span class="badge amber">Chưa thấy thư mời</span>' : inviteStateBadge(ctx, invite) + (elsewhere ? `<span class="subtext">Lưu ở ${escape(elsewhere.name)} vì thư được mời từ chủ Family đó</span>` : '');
    return `<tr><td data-column="mail"><div class="info-line"><strong class="info-text">${escape(m.email)}</strong>${ctx.copyButton(m.email, 'mail mời')}</div></td><td data-column="invite">${invite ? `<span class="subtext lookup-url">${escape(invite.url)}</span>` : '<span class="subtext">—</span>'}</td><td data-column="state">${status}</td><td data-column="actions">${invite ? ctx.copyButton(invite.url, 'link mời', 'Copy link') : ''}</td></tr>`;
  }).join('');
  const links = mails.map(m => [m.email, inviteFor(state, m.email)]).filter(([, i]) => i).map(([address, i]) => `${address}: ${i.url}`).join('\n');
  return `<div class="table-wrap"><table class="lookup-table"><thead><tr><th scope="col">MAIL MỜI</th><th scope="col">LINK MỜI</th><th scope="col">TRẠNG THÁI</th><th scope="col"></th></tr></thead><tbody>${rows}</tbody></table></div>${links ? `<div class="row-actions">${ctx.copyButton(links, 'tất cả link mời', 'Copy tất cả link')}</div>` : ''}`;
}
function showFetchedMails(ctx, family, result) {
  const { state, escape } = ctx, bases = [...new Set(recentMails(state, family.id).map(m => m.email.replace(/\+[^@]*@/, '@')))];
  const wrongBox = result.mailbox && bases.length && !bases.includes(result.mailbox) ? `<p class="error-box">Apps Script đang đọc Gmail ${escape(result.mailbox)}, còn mail mời của Family này thuộc ${escape(bases.join(', '))}. Thư mời gửi tới Gmail khác sẽ không được thấy.</p>` : '';
  const moved = (result.mismatched || []).filter(m => recentMails(state, family.id).some(r => r.email === m.email));
  ctx.modal('Link mời · ' + family.name, `<p>${escape(gmailSummary(result))}</p>${wrongBox}${moved.length ? `<p class="notice">${moved.map(m => `${escape(m.email)} được mời từ chủ ${escape(m.invited_by)}, nên link lưu ở ${escape(m.invited_by)}.`).join(' ')}</p>` : ''}${fetchedMailsTable(ctx, family.id)}`, async () => {}, 'Đóng');
  const dialog = $('#modal'); dialog.classList.add('lookup-wide'); dialog.addEventListener('close', () => dialog.classList.remove('lookup-wide'), { once: true });
}
function pendingNotice(ctx, family) {
  const mails = pendingMails(ctx.state, family.id); if (!mails.length) return '';
  const { escape, state } = ctx;
  // Mails made for a Family with no link yet: show who each arriving link will go to.
  // Links already in the pool are handed out first, then the mails still waiting, in the order made.
  const modes = new Map((state.invite_mails || []).filter(m => m.family_id === family.id && m.auto_assign > 0).map(m => [m.email, m.auto_assign]));
  const pooled = readyInvites(state, family.id).filter(i => !i.sent_at && modes.has(String(i.label).toLowerCase())).sort((a, b) => a.id - b.id).map(i => ({ key: 'link' + i.id, mode: 2 }));
  const waiting = mails.filter(m => m.auto_assign > 0).sort((a, b) => a.id - b.id).map(m => ({ key: m.id, mode: 2 }));
  const plan = new Map(pairUp([...pooled, ...waiting], linkTargets(state, family.id)).map(p => [p.key, p.member]));
  const notYetIn = '';
  const planText = m => !plan.has(m.id) ? '' : plan.get(m.id) ? `<span class="pending-plan">→ gán cho <strong class="invite-recipient">${escape(plan.get(m.id).email)}</strong></span>` : `<span class="pending-plan muted">→ chờ khách Mua mới (Thêm khách với trạng thái Mua mới để nhận link này)${notYetIn}</span>`;
  return `<div class="notice lookup-callout lookup-pending-mails"><div><strong>${mails.length} mail chờ lấy link</strong><span class="subtext">Mời các mail này từ tài khoản chủ ${escape(family.manager_email)}, rồi bấm ${ctx.state.gmail_import ? 'Lấy link mời' : '+ Thêm link mời để dán link'}.</span><div class="lookup-mail-list">${mails.map(m => `<div class="info-line"><span class="info-text">${escape(m.email)}</span>${ctx.copyButton(m.email, 'mail mời')}<button type="button" class="copy-info lookup-mail-delete" data-action="invite-mails-delete" data-id="${family.id}" data-mails="${m.id}" title="Xóa ${escape(m.email)}" aria-label="Xóa ${escape(m.email)}">×</button>${planText(m)}</div>`).join('')}</div></div><div class="row-actions lookup-pending-actions">${ctx.copyButton(mails.map(m => m.email).join(', '), 'tất cả mail chờ mời', 'Copy tất cả mail')}${ctx.btn('invite-mails-delete', mails.length > 1 ? 'Xóa tất cả' : 'Xóa mail', 'danger tiny', `data-id="${family.id}" data-mails="${mails.map(m => m.id).join(',')}"`)}</div></div>`;
}
// ---- Tiện ích → Gen mail mời: addresses for invitations of other products, tied to no Family ----
// Links of these addresses stay on this page: never in a Family's pool, never handed out by the web.
const GEN_MAIL_PAGE = 50;
let genMailShown = GEN_MAIL_PAGE, genMailNote = '';
// The page redraws every 10 seconds; the note being typed survives it (like the Việc cần làm draft).
document.addEventListener('input', event => { if (event.target.id === 'gen-mail-note') genMailNote = event.target.value; });
const genMailWaiting = state => (state.gen_mails || []).filter(m => !m.url);
function genMailState(ctx, m) {
  if (!m.url) return '<span class="badge amber">Chưa thấy thư mời</span>';
  const expires = inviteExpiry(m.sent_on), over = !!expires && expires < ctx.state.today;
  return `<span class="badge${over ? '' : ' green'}">${over ? 'Lời mời đã hết hạn' : 'Có link'}</span>${expires ? `<span class="subtext">${over ? 'Hết hạn' : 'Dùng được tới'} ${ctx.day(expires)}</span>` : ''}`;
}
function genMailRows(ctx, mails) {
  const { escape } = ctx;
  return mails.map(m => `<tr><td data-column="mail"><div class="info-line"><strong class="info-text gen-mail-address">${escape(m.email)}</strong>${ctx.copyButton(m.email, 'mail mời')}</div>${m.note ? `<span class="subtext gen-mail-note">${escape(m.note)}</span>` : ''}<span class="subtext">Tạo lúc ${escape(ctx.date(m.created_at))}</span></td>`
    + `<td data-column="invite"><div class="gen-mail-state">${genMailState(ctx, m)}</div>${m.url ? `<span class="subtext lookup-url">${escape(m.url)}</span>${m.invited_by ? `<span class="subtext">Mời từ ${escape(m.invited_by)}</span>` : ''}` : ''}</td>`
    + `<td data-column="actions"><div class="row-actions">${m.url ? ctx.copyButton(m.url, 'link mời', 'Copy link') : ''}${ctx.btn('gen-mail-note', m.note ? 'Sửa ghi chú' : 'Ghi chú', 'secondary tiny', `data-id="${m.id}"`)}${ctx.btn('gen-mail-delete', 'Xóa', 'danger tiny', `data-id="${m.id}"`)}</div></td></tr>`).join('');
}
export function genMailPage(ctx) {
  const { state, escape } = ctx, base = state.invite_base_email || 'haihoangrr@gmail.com', mails = state.gen_mails || [];
  const waiting = genMailWaiting(state).length, shown = mails.slice(0, genMailShown);
  const fetchButton = state.gmail_import ? ctx.btn('gen-mail-fetch', 'Lấy link mời', 'primary', 'title="Đọc thư mời trong Gmail 14 ngày qua và hiện link của từng mail"') : '';
  const create = `<section class="card gen-mail-create"><h2>Tạo mail mời</h2><p>Mail có dạng <strong class="gen-mail-shape">${escape(base).replace('@', '+<em>đuôi ngẫu nhiên</em>@')}</strong>, không bao giờ trùng mail đã tạo, kể cả mail của Family. Link lấy về chỉ nằm ở trang này: không vào kho link của Family nào và không tự giao cho khách.</p>`
    + `<div class="form-field gen-mail-note-field"><label for="gen-mail-note">Ghi chú (không bắt buộc)</label><input id="gen-mail-note" type="text" maxlength="100" placeholder="Ví dụ: Google One · chị Lan" autocomplete="off" value="${escape(genMailNote)}"></div>`
    + `<div class="gen-mail-counts" role="group" aria-label="Số mail mời cần tạo"><span class="subtext">Bấm số mail là tạo ngay:</span>${[1, 2, 3, 4, 5].map(n => ctx.btn('gen-mail-create', n + ' mail', n === 1 ? 'primary tiny' : 'secondary tiny', `data-count="${n}"`)).join('')}</div></section>`;
  const how = state.gmail_import
    ? 'Mời mail từ tài khoản chủ nhóm, rồi bấm <strong>Lấy link mời</strong>. Khi web đang mở, web tự kiểm tra Gmail mỗi phút cho mail còn chờ link.'
    : 'Bản này không đọc Gmail: mở thư mời trong Gmail, chuột phải nút Accept invitation → sao chép link.';
  const table = mails.length
    ? `<div class="table-wrap"><table class="lookup-table gen-mail-table"><thead><tr><th scope="col">MAIL MỜI</th><th scope="col">LINK MỜI</th><th scope="col"></th></tr></thead><tbody>${genMailRows(ctx, shown)}</tbody></table></div>${mails.length > shown.length ? `<div class="row-actions">${ctx.btn('gen-mail-more', `Xem thêm ${Math.min(GEN_MAIL_PAGE, mails.length - shown.length)} mail`, 'secondary tiny')}</div>` : ''}`
    : '<p class="muted">Chưa có mail nào. Bấm số mail ở trên để tạo.</p>';
  return ctx.hero('TIỆN ÍCH', 'Gen mail mời', 'Tạo Gmail nhận lời mời và lấy link mời cho sản phẩm khác (Google One, Google AI…) mà không cần mở Family.', fetchButton)
    + create
    + `<section class="card"><h2>Mail đã tạo${mails.length ? ` <span class="muted gen-mail-count">${mails.length} mail${waiting ? ` · ${waiting} chờ link` : ''}</span>` : ''}</h2><p class="subtext">${how}</p>${table}</section>`;
}
function showGenMails(ctx, result) {
  const { escape, state } = ctx;
  ctx.modal('Mail mời mới', `<p>Đã tạo ${result.mails.length} mail mời${result.note ? ` · <strong>${escape(result.note)}</strong>` : ''}.</p><div class="lookup-mail-list">${result.mails.map(address => `<div class="info-line"><strong class="info-text">${escape(address)}</strong>${ctx.copyButton(address, 'mail mời')}</div>`).join('')}</div>${result.mails.length > 1 ? `<div class="row-actions">${ctx.copyButton(result.mails.join(', '), 'tất cả mail mời', 'Copy tất cả mail')}</div>` : ''}`
    + `<ol class="lookup-steps"><li>Đăng nhập tài khoản chủ nhóm của sản phẩm (Google One, Google AI…), mở trang quản lý nhóm gia đình và mời ${result.mails.length > 1 ? 'các mail' : 'mail'} trên.</li><li>${state.gmail_import ? 'Quay lại <strong>Tiện ích → Gen mail mời</strong>, bấm <strong>Lấy link mời</strong> (web cũng tự kiểm tra mỗi phút khi đang mở). Link hiện ở cột Link mời, bấm <strong>Copy link</strong> để gửi khách.' : 'Mở thư mời trong Gmail, chuột phải nút Accept invitation → sao chép link.'}</li></ol>`, async () => {}, 'Đóng');
}
function genFetchSummary(ctx, result) {
  const got = (result.gen_added || 0) + (result.gen_updated || 0), waiting = genMailWaiting(ctx.state).length;
  let text = got ? `Đã lấy ${got} link mời mới.` : 'Chưa có link mới cho mail ở trang này.';
  if (waiting) text += ` Còn ${waiting} mail chờ link: mời mail đó từ tài khoản chủ nhóm rồi bấm lại sau ít phút.`;
  if (result.added || result.updated) text += ' ' + gmailSummary({ ...result, gen_added: 0, gen_updated: 0 });
  return text;
}

export function familyStatusBadge(ctx, familyId) {
  const status = familyStatus(ctx.state, familyId).status;
  return problem(status) ? `<span class="badge ${statusColors[status]} lookup-family-badge">${ctx.escape(familyStatusLabels[status])}</span>` : '';
}
export function customerLookupAction(ctx, member) {
  const message = lookupMessage(ctx.state, member);
  return message ? ctx.copyButton(message, 'link tra cứu của khách', 'Copy link tra cứu') + ctx.copyButton(sellerMessage(ctx.state, member), 'link tra cứu cho khách của CTV (không có thông tin shop)', 'Copy link CTV') + ctx.btn('lookup-rotate', 'Đổi mã tra cứu', 'secondary tiny', `data-email="${ctx.escape(member.email)}"`) : '';
}

const readyInvites = (state, familyId) => (state.invites || []).filter(i => i.family_id === familyId && i.holder_state === 'ready');
// Same rule as the server: customers holding or having used no link of this Family and not dropped from
// waiting; waiting ones first, then Mua mới, then the rest; "Đã mời, chưa vào" never.
function linkTargets(state, familyId) {
  return state.members.filter(m => m.family_id === familyId && m.membership_status !== 'invited').map(member => {
    const move = (state.moves || []).filter(mv => mv.member_id === member.id && mv.to_family_id === familyId).sort((a, b) => b.id - a.id)[0] || null;
    return { member, move, rank: move ? 0 : member.membership_status === 'new' ? 1 : 2 };
  }).filter(({ move }) => !move || (['assigned', 'opened', 'failed'].includes(move.state) && move.invite_id == null))
    .sort((a, b) => a.rank - b.rank || a.member.id - b.member.id);
}
// Greedy as on the server: each link (mode 1 = any customer above, 2 = only rank 0–1) takes the first free customer it may.
function pairUp(links, targets) {
  const free = [...targets];
  return links.map(({ key, mode }) => { const k = free.findIndex(t => mode === 1 || t.rank <= 1); return { key, member: k < 0 ? null : free.splice(k, 1)[0].member }; });
}
const linkPairs = (state, familyId) => pairUp(readyInvites(state, familyId).filter(i => !i.sent_at).sort((a, b) => a.id - b.id).map(invite => ({ key: invite, mode: 1 })), linkTargets(state, familyId)).filter(p => p.member).map(p => ({ invite: p.key, member: p.member }));
const inviteName = (ctx, invite) => invite.label || 'Link #' + invite.id;
// Once a customer joined with a link, the row shows that customer's Gmail instead of the + address.
// Gán mail: customers the shop noted on this link by hand, shown right after the invite mail.
const recipientsOf = invite => { try { const list = JSON.parse(invite.recipients || '[]'); return Array.isArray(list) ? list.filter(r => r && typeof r.email === 'string') : []; } catch { return []; } };
// The customer the web handed the link to (lookup or move) shows the same way, without duplicates.
const shownRecipients = invite => {
  const list = recipientsOf(invite);
  if (['assigned', 'used'].includes(invite.holder_state) && invite.holder_email && !list.some(r => r.email === invite.holder_email)) list.unshift({ email: invite.holder_email, name: invite.holder_name || '' });
  return list;
};
const notedLinks = (state, address) => (state.invites || []).filter(i => i.holder_state !== 'retired' && recipientsOf(i).some(r => r.email === address));
const recipientLine = (ctx, invite) => {
  const list = shownRecipients(invite); if (!list.length) return '';
  return `<span class="invite-sep" aria-hidden="true">–</span><span class="invite-recipients" title="Mail khách đã gán cho link này">${list.map(r => `<strong class="invite-recipient">${ctx.escape(r.email)}</strong>${r.name ? `<span class="invite-recipient-name"> (${ctx.escape(r.name)})</span>` : ''}`).join('<span class="invite-recipient-comma">, </span>')}</span>`;
};
const inviteTitle = (ctx, invite) => `<div class="invite-title"><strong>${ctx.escape(inviteName(ctx, invite))}</strong>${recipientLine(ctx, invite)}</div>`;
function inviteStateBadge(ctx, invite) {
  if (invite.holder_state === 'retired') return `<span class="badge">Link chủ cũ</span><span class="subtext">Không giao cho khách</span>`;
  if (invite.holder_state === 'used') return `<span class="badge green">Đã dùng</span><span class="subtext">${ctx.escape(invite.holder_name || invite.holder_email)}</span>`;
  // Đã gửi is set by the web itself: a link handed to a customer (lookup page or a move).
  if (invite.holder_state === 'assigned') return `<span class="badge amber">Đã gửi</span><span class="subtext">${ctx.escape(invite.holder_name || invite.holder_email)}</span><span class="subtext">${invite.sent_at ? 'Khách đã xem lúc ' + ctx.date(invite.sent_at) : 'Khách chưa mở trang tra cứu'}</span>`;
  if (invite.holder_state === 'sent') return `<span class="badge amber">Đã gửi</span><span class="subtext">Lúc ${ctx.date(invite.sent_at)} · không giao lại</span>`;
  return '<span class="badge">Sẵn sàng</span>';
}
// A link that was shown to someone and is no longer held (e.g. after Đổi link) stays out of
// the pool until the owner puts it back.
// Checking a link: open it with a Gmail that is in no family group (private tab). "You're invited"
// means nobody used it yet; "no longer valid" means someone joined with it.
const unsendButton = (ctx, invite) => {
  const open = ['ready', 'sent', 'assigned'].includes(invite.holder_state) ? `<a class="secondary link-button tiny" href="${ctx.escape(invite.url)}" target="_blank" rel="noopener noreferrer" title="Mở bằng Gmail không ở nhóm gia đình nào, trong tab ẩn danh">Mở để kiểm tra</a>` : '';
  if (invite.holder_state === 'ready') return open + ctx.btn('invite-mark-used', 'Đã dùng', 'secondary tiny', `data-id="${invite.id}" title="Google báo lời mời không còn hiệu lực: không giao link này nữa"`);
  if (invite.holder_state === 'sent') return open + ctx.btn('invite-unsend', 'Còn dùng được', 'secondary tiny', `data-id="${invite.id}" title="Google vẫn hiện lời mời: đưa lại vào kho cho khách khác"`);
  if (invite.holder_state === 'assigned') return open + ctx.btn('move-unassign', 'Còn dùng được', 'secondary tiny', `data-id="${invite.holder_move_id}" title="Google vẫn hiện lời mời: khách chưa vào, đưa link cho khách khác"`);
  return '';
};
function expiryText(ctx, invite) {
  if (!invite.sent_on) return '<span class="subtext">Chưa nhập ngày gửi</span>';
  const left = Math.round((Date.parse(invite.expires_on) - Date.parse(ctx.state.today)) / 86400000);
  const badge = left < 0 ? `<span class="badge red">Đã hết hạn</span>` : left <= 2 ? `<span class="badge amber">Còn ${left} ngày</span>` : `<span class="badge green">Còn ${left} ngày</span>`;
  return `<strong class="date-value">${ctx.day(invite.expires_on)}</strong><span class="subtext">${badge}</span>`;
}
// Links ticked for Xóa đã chọn, kept across redraws of the Family page.
const pickedInvites = new Set();
// Scopes of a tick list: f<id> = the Family's link table, unused = Link chưa dùng on the Tra cứu page.
const scopeLinks = (ctx, scope) => scope === 'unused' ? unusedLinks(ctx.state) : (ctx.state.invites || []).filter(i => 'f' + i.family_id === scope && i.holder_state !== 'retired');
function bulkBar(ctx, scope, invites) {
  const picked = invites.filter(i => pickedInvites.has(i.id)).length, all = picked > 0 && picked === invites.length;
  return `<div class="bulk-bar" data-invite-bulk="${scope}"><label class="bulk-all"><input type="checkbox" data-invite-all="${scope}"${all ? ' checked' : ''}> Chọn tất cả</label><span class="bulk-count">${picked ? `Đã chọn <strong>${picked}</strong> link` : 'Tick từng link để xóa nhiều link một lần'}</span>${ctx.btn('invites-delete', picked ? `Xóa ${picked} link đã chọn` : 'Xóa đã chọn', 'danger tiny', `data-scope="${scope}"${picked ? '' : ' disabled'}`)}</div>`;
}
const pickCell = (ctx, scope, i) => `<td data-column="pick"><input type="checkbox" data-invite-pick="${i.id}" data-scope="${scope}" aria-label="Chọn ${ctx.escape(inviteName(ctx, i))}"${pickedInvites.has(i.id) ? ' checked' : ''}></td>`;
const pickRow = i => pickedInvites.has(i.id) ? ' class="is-picked"' : '';
const pickHead = '<th scope="col" class="pick-col"><span class="sr-label">Chọn</span></th>';
function forgetGone(ctx) { for (const id of [...pickedInvites]) if (!(ctx.state.invites || []).some(i => i.id === id)) pickedInvites.delete(id); }
export function initInviteBulk(ctx) {
  document.addEventListener('change', event => {
    const one = event.target.closest('[data-invite-pick]'), all = event.target.closest('[data-invite-all]');
    if (!one && !all) return;
    const scope = one ? one.dataset.scope : all.dataset.inviteAll;
    const boxes = [...document.querySelectorAll(`[data-invite-pick][data-scope="${scope}"]`)];
    if (all) boxes.forEach(box => { box.checked = all.checked; });
    boxes.forEach(box => { box.checked ? pickedInvites.add(Number(box.dataset.invitePick)) : pickedInvites.delete(Number(box.dataset.invitePick)); box.closest('tr')?.classList.toggle('is-picked', box.checked); });
    const bar = document.querySelector(`[data-invite-bulk="${scope}"]`);
    if (bar) bar.outerHTML = bulkBar(ctx, scope, scopeLinks(ctx, scope));
  });
}
function inviteTable(ctx, invites) {
  const { escape, btn } = ctx;
  if (!invites.length) return '<p class="muted">Chưa có link mời. Gửi lời mời từ tài khoản chủ Family tới các mail của bạn (ví dụ mail+1, mail+2…), rồi dán link nút <strong>Chấp nhận lời mời</strong> vào đây.</p>';
  const scope = 'f' + invites[0].family_id; forgetGone(ctx);
  return bulkBar(ctx, scope, invites) + `<div class="table-wrap"><table class="lookup-table"><thead><tr>${pickHead}<th scope="col">LINK MỜI</th><th scope="col">LỜI MỜI HẾT HẠN</th><th scope="col">TRẠNG THÁI</th><th scope="col">THAO TÁC</th></tr></thead><tbody>${invites.map(i => `<tr${pickRow(i)}>${pickCell(ctx, scope, i)}<td data-column="invite">${inviteTitle(ctx, i)}<span class="subtext lookup-url">${escape(i.url)}</span></td><td data-column="expiry" class="date-cell">${expiryText(ctx, i)}</td><td data-column="state">${inviteStateBadge(ctx, i)}</td><td data-column="actions"><div class="row-actions">${unsendButton(ctx, i)}${ctx.copyButton(i.url, 'link mời', 'Copy link')}${btn('invite-recipients', recipientsOf(i).length ? 'Sửa mail gán' : 'Gán mail', 'secondary tiny', `data-id="${i.id}" title="Ghi lại mail khách bạn đã gửi link này"`)}${ctx.moreActions('Thao tác khác cho ' + inviteName(ctx, i), btn('invite-edit', 'Sửa link', 'secondary tiny', `data-id="${i.id}"`) + (i.holder_state === 'assigned' ? '' : btn('invite-delete', 'Xóa link', 'danger tiny', `data-id="${i.id}"`)))}</div></td></tr>`).join('')}</tbody></table></div>`;
}
function moveBadge(ctx, move) {
  const key = move.effective_state === 'assigned' && move.invite_id == null ? 'waiting' : move.effective_state;
  const [color, text] = moveStates[key] || ['', move.effective_state];
  return `<span class="badge ${color}">${text}</span>`;
}
function moveTable(ctx, moves, showTarget = false) {
  const { escape, btn, state } = ctx;
  if (!moves.length) return '<p class="muted">Chưa có khách chuyển nhóm.</p>';
  return `<div class="table-wrap"><table class="lookup-table"><thead><tr><th scope="col">KHÁCH</th><th scope="col">${showTarget ? 'TỪ → ĐẾN' : 'TỪ FAMILY'}</th><th scope="col">LINK</th><th scope="col">TIẾN ĐỘ</th><th scope="col">THAO TÁC</th></tr></thead><tbody>${moves.map(move => {
    const open = ['assigned', 'opened', 'failed'].includes(move.effective_state);
    const message = open ? moveMessage(state, move) : '';
    const actions = open
      ? (message ? ctx.copyButton(message, 'tin nhắn gửi khách', 'Copy tin nhắn') : '') + ctx.moreActions('Thao tác khác cho ' + (move.customer_name || move.email), move.invite_id == null
        ? btn('move-reassign', 'Chọn link cho khách', 'secondary tiny', `data-id="${move.id}"`) + btn('move-release', 'Bỏ chờ link', 'danger tiny', `data-id="${move.id}"`)
        : btn('move-reassign', 'Đổi link', 'secondary tiny', `data-id="${move.id}"`) + btn('move-release', 'Thu hồi link', 'danger tiny', `data-id="${move.id}"`))
      : btn('move-dismiss', 'Ẩn', 'secondary tiny', `data-id="${move.id}"`) + (move.effective_state === 'stale' ? btn('move-release', 'Thu hồi link', 'secondary tiny', `data-id="${move.id}"`) : '');
    return `<tr><td data-column="customer">${ctx.customerInfo({ customer_name: move.customer_name, email: move.email }, false)}</td><td data-column="family">${isJoin(move) ? '<span class="subtext">Khách mới · tự nhận link</span>' : escape(move.from_family_name)}${showTarget ? ` → <a class="email-link" href="#family/${move.to_family_id}">${escape(move.to_family_name)}</a>` : ''}</td><td data-column="invite">${move.invite_id ? escape(move.invite_label || 'Link #' + move.invite_id) : (noted => noted.length ? `${noted.map(i => `<strong class="invite-recipient">${escape(inviteName(ctx, i))}</strong>`).join('<br>')}<span class="subtext">Đã gán mail ở bảng link Family</span>` : '—')(notedLinks(state, move.email))}</td><td data-column="state">${moveBadge(ctx, move)}<span class="subtext">Cập nhật ${ctx.date(move.updated_at)}</span></td><td data-column="actions"><div class="row-actions">${actions}</div></td></tr>`;
  }).join('')}</tbody></table></div>`;
}

// ---- Khách báo mất Premium (customer reports) ----
const openReports = state => (state.customer_reports || []).filter(r => !r.handled_at);
const reasonLabel = (state, reason) => (state.problem_reasons || {})[reason] || reason;
export function customerReportsCount(state) { return openReports(state).length; }
export function customerReportsNotice(ctx) {
  const count = openReports(ctx.state).length; if (!count) return '';
  const families = new Set(openReports(ctx.state).map(r => r.family_id)).size;
  return `<a class="notice report-alert" href="#issues"><span class="report-alert-dot" aria-hidden="true"></span><span><strong>${count} khách báo mất Premium</strong><span class="subtext">${families > 1 ? `Ở ${families} Family. ` : ''}Mở Fix lỗi để xem và xử lý.</span></span></a>`;
}
export function customerReportsSection(ctx) {
  const { state, escape, btn } = ctx, rows = openReports(state);
  const tg = state.telegram || {};
  const hint = tg.enabled ? '' : `<p class="subtext">Muốn biết ngay khi khách báo? ${btn('telegram-setup', 'Cài thông báo Telegram', 'secondary tiny')}</p>`;
  if (!rows.length) return state.lookup_supported && !tg.enabled ? `<section class="card report-card report-card-empty"><div class="section-heading"><div><h2>Khách báo mất Premium</h2><p>Khách tra cứu Gmail thấy nhóm vẫn bình thường mà mất Premium thì bấm báo cho shop. Báo lỗi hiện ở đây.</p></div></div>${hint}</section>` : '';
  const groups = [...new Map(rows.map(r => [r.family_id, []])).keys()].map(id => ({ id, rows: rows.filter(r => r.family_id === id) }));
  return `<section class="card report-card"><div class="section-heading"><div><h2>Khách báo mất Premium <span class="section-count">${rows.length}</span></h2><p>Nhiều khách cùng một Family báo thì thường là mail chủ bị quét: bấm <strong>Báo lỗi mail chủ</strong>. Nếu chỉ một khách bị, xử lý xong bấm <strong>Đã xử lý</strong> và để lại lời nhắn cho khách.</p></div></div>${hint}`
    + groups.map(group => {
      const family = state.families.find(f => f.id === group.id);
      const name = family ? family.name : group.rows[0].family_name;
      return `<div class="report-group"><div class="report-group-head"><div><strong>${family ? `<a class="email-link" href="#family/${family.id}">${escape(name)}</a>` : escape(name)}</strong>${family ? `<span class="subtext">${escape(family.manager_email).replace('@', '<wbr>@')}</span>` : ''}</div><div class="row-actions">${family ? btn('report-family', 'Báo lỗi mail chủ', 'primary tiny', `data-id="${family.id}"`) : ''}${group.rows.length > 1 ? btn('customer-reports-handle', 'Đã xử lý tất cả', 'secondary tiny', `data-ids="${group.rows.map(r => r.id).join(',')}"`) : ''}</div></div>`
        + group.rows.map(r => `<div class="report-row"><div class="report-who">${ctx.customerInfo({ customer_name: (state.members.find(m => m.id === r.member_id) || {}).customer_name || '', email: r.email }, false)}</div><div class="report-what"><span class="badge amber">${escape(reasonLabel(state, r.reason))}</span>${r.note ? `<span class="subtext">“${escape(r.note)}”</span>` : ''}<span class="subtext">Báo lúc ${ctx.date(r.created_at)}</span></div><div class="row-actions">${btn('customer-reports-handle', 'Đã xử lý', 'secondary tiny', `data-ids="${r.id}"`)}</div></div>`).join('')
        + '</div>';
    }).join('') + '</section>';
}
function telegramCard(ctx) {
  const { state, escape, btn } = ctx, tg = state.telegram || {};
  return `<section class="card"><div class="section-heading"><div><h2>Thông báo Telegram</h2><p>${tg.enabled ? `Khi khách báo mất Premium, bot <strong>@${escape(tg.bot)}</strong> nhắn ngay cho <strong>${escape(tg.chat)}</strong>.` : 'Chưa bật. Bật để nhận tin trên điện thoại ngay khi khách báo mất Premium.'}</p></div><div class="row-actions">${tg.enabled ? btn('telegram-test', 'Gửi tin thử', 'secondary') + btn('telegram-setup', 'Đổi bot', 'secondary') + btn('telegram-off', 'Tắt', 'danger') : btn('telegram-setup', 'Cài thông báo Telegram', 'primary')}</div></div></section>`;
}

// Customer-facing status, shown inside the Family info card: badge, message line, button, and the incident callout.
// Thông báo cho khách: the shop's own message for one Family, shown on top of the lookup page.
const noticeOn = status => !!(status.notice || status.notice_video || status.notice_link || status.notice_link_note);
export function noticeLine(ctx, status) {
  const extra = status.notice_video || status.notice_link || status.notice_link_note;
  return status.notice || extra ? `<p class="family-notice-line"><span class="badge amber">Thông báo cho khách</span>${extra ? '<span class="badge red">Lỗi ngoại lệ</span>' : ''} ${ctx.escape(status.notice || '')}${status.notice_video ? ' <span class="subtext-inline">· có video</span>' : ''}${status.notice_link ? ' <span class="subtext-inline">· có link</span>' : ''} <span class="subtext-inline">· ${ctx.date(status.notice_at)}</span></p>` : '';
}
export function familyStatusParts(ctx, family) {
  if (!ctx.state.lookup_supported) return { badge: '', line: '', action: '', callout: '' };
  const { state, escape, btn } = ctx;
  const status = familyStatus(state, family.id), members = state.members.filter(m => m.family_id === family.id);
  return {
    badge: `<span class="badge ${statusColors[status.status]}" title="Trạng thái khách thấy khi tra cứu">${escape(familyStatusLabels[status.status])}</span>`,
    line: `<p>Lời nhắn theo trạng thái: ${status.note ? escape(status.note) : 'Chưa có'}${status.updated_at ? ` <span class="subtext-inline">· cập nhật ${ctx.date(status.updated_at)}</span>` : ''}</p>` + noticeLine(ctx, status),
    action: btn('family-notice', noticeOn(status) ? 'Sửa thông báo' : 'Thông báo cho khách', 'secondary', `data-id="${family.id}"`) + (noticeOn(status) ? btn('family-notice-off', 'Gỡ thông báo', 'danger', `data-id="${family.id}" title="Khách không còn thấy thông báo này"`) : '') + btn('family-status', 'Đổi trạng thái', 'secondary', `data-id="${family.id}"`),
    callout: problem(status.status) && members.length ? `<div class="notice lookup-callout"><div><strong>Nhóm đang có sự cố.</strong> Đã có Gmail chủ mới thì vào Fix lỗi → Đã fix → Đổi sang Gmail chủ mới: ${members.length} khách giữ nguyên trong Family này và tự nhận link mới khi tra cứu. Muốn dồn khách sang Family khác thì bấm nút bên cạnh.</div>${btn('move-open', 'Chuyển khách sang nhóm mới', 'primary', `data-id="${family.id}"`)}</div>` : ''
  };
}

export function familyLookupSections(ctx, family) {
  if (!ctx.state.lookup_supported) return '';
  const { state, escape, btn } = ctx;
  const status = familyStatus(state, family.id);
  // Links of a replaced owner stay stored (so Gmail never brings them back) but are not shown.
  const stored = (state.invites || []).filter(i => i.family_id === family.id), invites = stored.filter(i => i.holder_state !== 'retired');
  const ready = invites.filter(i => i.holder_state === 'ready').length, retired = stored.length - invites.length;
  const incoming = (state.moves || []).filter(m => m.to_family_id === family.id);
  return ''
    + (problem(status.status) && !invites.length ? '' : fold(`invites-${family.id}`, pendingMails(state, family.id).length > 0, 'Link mời vào Family này',
      [[ready, 'sẵn sàng', 'green'], [invites.filter(i => ['assigned', 'sent'].includes(i.holder_state)).length, 'đã gửi', 'amber'], [pendingMails(state, family.id).length, 'mail chờ link', 'blue']],
      `<div class="row-actions fold-actions">${genMenu(ctx, family)}${state.gmail_import ? btn('invite-mails-fetch', 'Lấy link mời', 'primary', `data-id="${family.id}" title="Đọc thư mời trong Gmail và hiện link của từng mail đã tạo"`) : ''}${btn('invite-add', '+ Thêm link mời', 'secondary', `data-id="${family.id}"`)}</div>${pendingNotice(ctx, family)}${inviteTable(ctx, invites)}`
      + `<p class="subtext fold-help">Khách chờ link tra cứu Gmail sẽ tự nhận một link Sẵn sàng; link đã đưa cho khách có tag Đã gửi và không giao cho ai khác. Kiểm tra link: <strong>Mở để kiểm tra</strong> bằng Gmail không ở nhóm nào (tab ẩn danh), Google hiện lời mời thì bấm <strong>Còn dùng được</strong>, báo không còn hiệu lực thì bấm <strong>Đã dùng</strong>.${retired ? ` Đã bỏ ${retired} link của chủ cũ${(names => names.length ? ` (${escape(names.slice(0, 3).join(', '))}${names.length > 3 ? '…' : ''})` : '')(stored.filter(i => i.holder_state === 'retired' && i.label).map(i => i.label))}: link có từ trước khi Family báo lỗi nên không giao cho khách nữa. Muốn dùng lại link nào thì bấm + Thêm link mời, gõ mail đó, để trống ô Link rồi Lưu.` : ''}</p>`))
    + (incoming.length ? fold(`incoming-${family.id}`, false, 'Khách nhận link vào Family này',
      [[incoming.filter(m => ['assigned', 'opened', 'failed'].includes(m.effective_state) && m.invite_id == null).length, 'chờ link', 'amber'], [incoming.filter(m => ['assigned', 'opened', 'failed'].includes(m.effective_state) && m.invite_id != null).length, 'đã nhận link', 'green']],
      (waitingIn => waitingIn.length ? `<div class="row-actions fold-actions">${btn('moves-release-waiting', `Bỏ chờ link cho ${waitingIn.length} khách`, 'secondary', `data-id="${family.id}" title="Khách vẫn ở nhóm hoặc bạn đã tự mời: tra cứu sẽ không còn báo đang chờ link"`)}</div>` : '')(incoming.filter(m => ['assigned', 'opened', 'failed'].includes(m.effective_state) && m.invite_id == null))
      + moveTable(ctx, incoming) + '<p class="subtext fold-help">Giao link là xong, không cần theo dõi khách đã vào hay chưa. Khách chờ link thấy “Shop đang tạo link riêng” khi tra cứu cho đến khi nhận link hoặc bạn bấm Bỏ chờ link.</p>') : '');
}
// Long sections of the Family page fold away; the head keeps the counts that matter.
const openFolds = new Set();
document.addEventListener('toggle', event => { const box = event.target; if (box instanceof HTMLDetailsElement && box.dataset.fold) { const key = box.dataset.fold; if (box.open) { openFolds.add(key); openFolds.delete('closed:' + key); } else { openFolds.delete(key); openFolds.add('closed:' + key); } } }, true);
function fold(key, openByDefault, title, counts, body) {
  if (openByDefault && !openFolds.has('closed:' + key)) openFolds.add(key);
  const chips = counts.filter(([n]) => n).map(([n, text, tone]) => `<span class="badge ${tone}">${n} ${text}</span>`).join('') || '<span class="badge">Chưa có</span>';
  return `<details class="card lookup-card fold" data-fold="${key}"${openFolds.has(key) ? ' open' : ''}><summary class="fold-head"><span class="fold-title"><h2>${title}</h2><span class="fold-chips">${chips}</span></span><span class="fold-toggle" aria-hidden="true"></span></summary><div class="fold-body">${body}</div></details>`;
}
// Link chưa dùng across all Families, soonest to expire first (expired at the end, to delete).
function unusedLinks(state) {
  const live = new Set(state.families.map(f => f.id)), key = i => (i.sent_on ? (i.expires_on < state.today ? '2' : '1') + i.expires_on : '3');
  return (state.invites || []).filter(i => isUnused(i) && live.has(i.family_id)).sort((a, b) => key(a).localeCompare(key(b)) || a.id - b.id);
}
function unusedSection(ctx, list) {
  forgetGone(ctx);
  const { state, escape, btn } = ctx, days = i => (Date.parse(i.expires_on) - Date.parse(state.today)) / 86400000;
  const soon = list.filter(i => i.sent_on && days(i) >= 0 && days(i) <= 2).length, expired = list.filter(i => i.sent_on && days(i) < 0).length;
  const rows = list.map(i => { const family = state.families.find(f => f.id === i.family_id);
    return `<tr${pickRow(i)}>${pickCell(ctx, 'unused', i)}<td data-column="invite">${inviteTitle(ctx, i)}<span class="subtext lookup-url">${escape(i.url)}</span></td><td data-column="family"><a class="email-link" href="#family/${i.family_id}">${escape(family?.name || '')}</a><span class="subtext">${escape(family?.manager_email || '').replace('@', '<wbr>@')}</span></td><td data-column="expiry" class="date-cell">${expiryText(ctx, i)}</td><td data-column="actions"><div class="row-actions">${unsendButton(ctx, i)}${ctx.copyButton(i.url, 'link mời', 'Copy link')}${btn('invite-recipients', 'Gán mail', 'secondary tiny', `data-id="${i.id}" title="Ghi lại mail khách bạn gửi link này: link rời khỏi danh sách"`)}${ctx.moreActions('Thao tác khác cho ' + inviteName(ctx, i), btn('invite-edit', 'Sửa link', 'secondary tiny', `data-id="${i.id}"`))}</div></td></tr>`; }).join('');
  return fold('lookup-unused', list.length > 0, 'Link chưa dùng', [[list.length, 'link', 'green'], [soon, 'sắp hết hạn', 'amber'], [expired, 'đã hết hạn', 'red']],
    (list.length ? bulkBar(ctx, 'unused', list) + `<div class="table-wrap"><table class="lookup-table"><thead><tr>${pickHead}<th scope="col">LINK MỜI</th><th scope="col">FAMILY</th><th scope="col">LỜI MỜI HẾT HẠN</th><th scope="col">THAO TÁC</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">Không còn link nào chưa dùng. Link mới (Lấy link mời, Thêm link mời) sẽ hiện ở đây cho đến khi bạn bấm Đã dùng hoặc Gán mail.</p>')
    + '<p class="subtext fold-help">Link đã mời sẵn, chưa gửi cho khách nào, ở mọi Family. Gửi cho khách xong thì bấm <strong>Gán mail</strong> (ghi lại mail khách) hoặc <strong>Đã dùng</strong>: link rời khỏi danh sách. Link sắp hết hạn xếp lên đầu.</p>');
}
export function lookupPage(ctx) {
  const { state, escape, btn } = ctx;
  if (!state.lookup_supported) return ctx.empty('Bản này chưa hỗ trợ trang tra cứu', 'Cập nhật ứng dụng lên bản mới nhất.');
  const settings = state.lookup_settings || {}, incidents = state.families.filter(f => problem(familyStatus(state, f.id).status));
  const moves = state.moves || [], open = moves.filter(m => ['assigned', 'opened', 'failed'].includes(m.effective_state)), waiting = open.filter(m => m.invite_id == null), handed = open.filter(m => m.invite_id != null);
  const link = lookupPageUrl(state), unused = unusedLinks(state);
  return ctx.hero('TRA CỨU KHÁCH', 'Tra cứu & chuyển nhóm', 'Khách nhập Gmail và mã tra cứu để xem tình trạng nhóm và lấy link vào nhóm mới.', ctx.copyButton(link, 'link trang tra cứu', 'Copy link trang') + ` <a class="secondary link-button" href="${escape(link)}" target="_blank" rel="noopener">Mở trang khách</a>` + (state.gmail_import ? ' ' + gmailButton(ctx) : ''))
    + `<div class="dashboard-summary stats"><div class="card stat"><h2>Link chưa dùng</h2><strong>${unused.length}</strong></div><div class="card stat"><h2>Family có sự cố</h2><strong>${incidents.length}</strong></div><div class="card stat"><h2>Khách chờ link</h2><strong>${waiting.length}</strong></div><div class="card stat"><h2>Khách đã nhận link</h2><strong>${handed.length}</strong></div></div>`
    + unusedSection(ctx, unused)
    + `<section class="card"><div class="section-heading"><div><h2>Family có sự cố</h2><p>Đặt trạng thái trong trang chi tiết Family.</p></div></div>${incidents.length ? `<div class="table-wrap"><table class="lookup-table"><thead><tr><th scope="col">FAMILY</th><th scope="col">TRẠNG THÁI</th><th scope="col">KHÁCH</th><th scope="col"></th></tr></thead><tbody>${incidents.map(f => { const s = familyStatus(state, f.id); return `<tr><td data-column="family"><a class="email-link" href="#family/${f.id}">${escape(f.name)}</a><span class="subtext">${escape(f.manager_email).replace('@', '<wbr>@')}</span></td><td data-column="state"><span class="badge ${statusColors[s.status]}">${escape(familyStatusLabels[s.status])}</span><span class="subtext">${escape(s.note)}</span></td><td data-column="members">${familyOccupancy(state.members, f.id).label}</td><td data-column="actions"><a class="primary link-button tiny" href="#family/${f.id}">Mở Family</a></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">Tất cả Family đang hoạt động bình thường.</p>'}</section>`
    // Folded like the Family page: the head keeps the counts, the full list opens on demand.
    + fold('lookup-moves', false, 'Link đã giao cho khách', [[waiting.length, 'chờ link', 'amber'], [handed.length, 'đã nhận link', 'green'], [moves.length - open.length, 'đã xong / cần xem', '']], moves.length ? moveTable(ctx, moves, true) + '<p class="subtext fold-help">Mới nhất trước. Khách chờ link sẽ tự nhận khi có link Sẵn sàng.</p>' : '<p class="muted">Chưa có khách nhận link.</p>')
    + telegramCard(ctx)
    + `<section class="card"><div class="section-heading"><div><h2>Thông tin hiển thị cho khách</h2><p>Tên shop và link liên hệ xuất hiện trên trang tra cứu.</p></div><div class="row-actions">${btn('message-templates', 'Lời nhắn mẫu', 'secondary')}${btn('lookup-settings', 'Sửa thông tin', 'secondary')}</div></div><div class="list-item"><strong>Tên shop</strong><p>${escape(settings.shop_name || 'Chưa đặt')}</p></div><div class="list-item"><strong>Zalo</strong><p>${settings.zalo_url ? `<a class="contact-link" href="${escape(settings.zalo_url)}" target="_blank" rel="noopener noreferrer">${escape(settings.zalo_url)}</a>` : 'Chưa đặt'}</p></div><div class="list-item"><strong>Facebook</strong><p>${settings.facebook_url ? `<a class="contact-link" href="${escape(settings.facebook_url)}" target="_blank" rel="noopener noreferrer">${escape(settings.facebook_url)}</a>` : 'Chưa đặt'}</p></div><div class="list-item"><strong>Link liên hệ khác</strong><p>${settings.contact_url ? `<a class="contact-link" href="${escape(settings.contact_url)}" target="_blank" rel="noopener noreferrer">${escape(settings.contact_label || settings.contact_url)}</a>` : 'Chưa đặt'}</p></div><div class="list-item"><strong>Ghi chú cho khách</strong><p>${escape(settings.help_text || 'Chưa có')}</p></div></section>`
    + `<section class="card"><h2>Cách dùng</h2><ol class="lookup-steps"><li>Gửi mỗi khách link tra cứu riêng (menu … của khách → <strong>Copy link tra cứu</strong>), ví dụ lúc bán hoặc gia hạn.</li><li>Khi mail chủ bị quét: <strong>Fix lỗi → Báo lỗi</strong>. Family tự thành Bị quét và khách thấy lời nhắn.</li><li>Có Gmail chủ mới: <strong>Đã fix → Đổi sang Gmail chủ mới</strong>, chọn số mail mời. Khách ở lại Family và chờ link của chủ mới.</li><li>Mời các mail vừa tạo từ Gmail chủ mới, rồi bấm <strong>Lấy link mời</strong>${state.gmail_import ? '' : ' (cần kết nối Google Sheet; hoặc <strong>+ Thêm link mời</strong> để dán tay)'}.</li><li>Khách mở link tra cứu, nhập Gmail để thấy link vào nhóm mới; theo dõi tiến độ tại đây.</li><li>Khách của CTV: dùng <strong>Copy link CTV</strong> (menu … của khách). Trang <a href="/kiem-tra.html" target="_blank" rel="noopener">kiem-tra.html</a> tra cứu y như trên nhưng không có tên shop, nút liên hệ hay lời nhắn chung; chỗ cần hỗ trợ ghi <em>Liên hệ với người bán để được hỗ trợ</em>.</li></ol></section>`;
}

function statusFields(ctx, family, status, picker = '') {
  const { escape } = ctx;
  return `<div class="form-field"><label for="field-status">Trạng thái nhóm</label><select id="field-status" name="status">${Object.entries(familyStatusLabels).map(([key, text]) => `<option value="${key}" ${key === status.status ? 'selected' : ''}>${escape(text)}</option>`).join('')}</select></div>${picker}<div class="form-field"><label for="field-note">Lời nhắn theo trạng thái (hiện trong tiến trình xử lý)${status.note ? ' <button type="button" class="tpl-tool label-tool" data-clear-field="field-note">Xoá lời nhắn</button>' : ''}</label><textarea id="field-note" name="note" maxlength="1000" rows="5">${escape(status.note)}</textarea></div><p class="subtext">Khách chỉ thấy tên Family, trạng thái và lời nhắn này. Không hiện mail chủ hoặc khách khác.</p>`;
}
// Gõ mail đã mời, để trống link: read the shop Gmail (same as Lấy link mời); the newest invitation to that
// mail is filed under this Family whoever sent it.
async function linkFromGmail(ctx, family, label) {
  const address = String(label || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw Error('Nhập mail đã mời (ví dụ haihoangrr+abc@gmail.com) để web tìm link trong Gmail, hoặc dán link.');
  // Gmail ignores dots and anything after + in the name part, so shop+abc@ and s.hop+abc@ reach the same mailbox.
  const plain = mail => { const [name, domain] = String(mail).toLowerCase().split('@'); return (/^(gmail|googlemail)\.com$/.test(domain) ? name.replace(/\./g, '') : name) + '@' + domain; };
  const mailbox = String(ctx.state.gmail_mailbox || '').toLowerCase();
  const button = document.querySelector('#modal-form button[type=submit]'), label0 = button?.textContent;
  if (button) button.textContent = 'Đang tìm trong Gmail…';
  const before = (ctx.state.invites || []).find(i => plain(i.label) === plain(address) && i.holder_state !== 'retired');
  const result = await ctx.post('sheets/gmail-invites', { to: address, family_id: family.id }).finally(() => { if (button) button.textContent = label0; });
  const state = await ctx.api('state'), invite = result.wanted ? (state.invites || []).find(i => i.id === result.wanted) : null;
  if (!invite) throw Error(`Chưa thấy thư mời gửi tới ${address} trong Gmail 14 ngày qua.${mailbox && plain(address.replace(/\+[^@]*@/, '@')) !== plain(mailbox) ? ` Web chỉ đọc được hộp thư ${mailbox}; mời mail khác thì dán link vào ô Link.` : ' Chờ khoảng 1 phút cho thư về rồi bấm Lưu lại.'}`);
  const same = before && before.id === invite.id && before.url === invite.url && !result.restored && !result.moved_from;
  const where = state.families.find(f => f.id === invite.family_id);
  if (invite.family_id !== family.id) ctx.toast(`Link của ${invite.label} đang ở ${where ? where.name : 'Family khác'} và đã giao cho khách ở đó nên giữ nguyên.`, 9000);
  else ctx.toast(`${same ? 'Link của ' + invite.label + ' đã có sẵn trên web' : 'Đã lấy link của ' + invite.label + (result.restored ? ' (link có từ trước khi Family báo lỗi, đã đưa lại vào danh sách)' : result.moved_from ? ` (chuyển từ ${result.moved_from})` : ' từ Gmail')}${invite.holder_email ? ` và giao cho ${invite.holder_name || invite.holder_email}` : ''}.${result.added + result.updated > 1 ? ' ' + gmailSummary(result) : ''}`, 8000);
}
// Link chưa dùng: not handed to anyone, not ticked Đã dùng/Đã gửi and no customer mail noted (Gán mail).
// The shop invites ahead; these are the links still waiting for a customer.
export const isUnused = invite => invite.holder_state === 'ready' && !recipientsOf(invite).length;
function unusedField(ctx, invite) {
  if (!invite.id) return '';
  const locked = !['ready', 'sent'].includes(invite.holder_state), notes = recipientsOf(invite);
  const why = invite.holder_state === 'used' ? 'Link đã có khách dùng.' : invite.holder_state === 'assigned' ? 'Link đang giao cho khách, thu hồi link trước.' : invite.holder_state === 'retired' ? 'Link của chủ cũ.' : '';
  return `<label class="check-field"><input type="checkbox" name="unused"${isUnused(invite) ? ' checked' : ''}${locked ? ' disabled' : ''}> <span><strong>Link chưa dùng</strong> — hiện trong danh sách <strong>Link chưa dùng</strong> ở trang Tra cứu để gửi cho khách sau. Bỏ tick = Đã dùng.${locked ? ` <em>${why}</em>` : notes.length ? ` <em>Tick sẽ bỏ mail đã gán (${ctx.escape(notes.map(r => r.email).join(', '))}).</em>` : ''}</span></label>`;
}
function inviteFields(ctx, invite = {}) {
  // Adding a link with Gmail reading on: the link may be left empty, the web then reads it from the invitation mail.
  const fromGmail = !invite.id && ctx.state.gmail_import;
  return ctx.input('label', fromGmail ? 'Mail nhận lời mời' : 'Tên link / mail nhận lời mời', 'text', invite.label || '', false, `maxlength="200" placeholder="ví dụ ${ctx.escape(ctx.state.gmail_mailbox ? ctx.state.gmail_mailbox.replace('@', '+1@') : 'shopmail+1@gmail.com')}"`)
    + ctx.input('url', fromGmail ? 'Link nút “Chấp nhận lời mời” (để trống: web tự tìm trong Gmail)' : 'Link nút “Chấp nhận lời mời”', 'url', invite.url || '', !fromGmail, `maxlength="2000" placeholder="${fromGmail ? 'Để trống để web tự lấy link' : 'https://…'}" autocomplete="off"`)
    + ctx.input('sent_on', 'Ngày gửi lời mời', 'date', invite.sent_on ?? ctx.state.today)
    + (fromGmail ? `<p class="subtext"><strong>Đã mời mail dạng ${ctx.escape((ctx.state.gmail_mailbox || 'shop@gmail.com').replace('@', '+…@'))}?</strong> Chỉ cần gõ mail đó, để trống ô Link và bấm Lưu: web đọc thư mời trong Gmail rồi tự lấy link và ngày gửi.</p>` : '')
    + '<p class="subtext">Lời mời Google hết hạn sau 2 tuần. Link phải là link https của Google (myaccount.google.com, families.google.com hoặc notifications.googleapis.com).</p>'
    + unusedField(ctx, invite);
}
function mappingRows(ctx, source, targetId) {
  const { state, escape } = ctx;
  const members = sortCustomers(state.members.filter(m => m.family_id === source.id));
  const invites = readyInvites(state, targetId);
  let next = 0;
  const rows = members.map(m => {
    const pick = next < invites.length ? invites[next++].id : '';
    return `<tr><td data-column="customer"><strong>${escape(m.customer_name || m.email)}</strong>${m.customer_name ? `<span class="subtext">${escape(m.email)}</span>` : ''}</td><td data-column="expiry" class="date-cell"><strong class="date-value">${ctx.day(m.expires_at)}</strong><span class="subtext">${ctx.expiryBadge(m)}</span></td><td data-column="invite"><select name="invite_${m.id}" aria-label="Link mời cho ${escape(m.customer_name || m.email)}" data-move-member="${m.id}"><option value="">Không chuyển</option>${invites.map(i => `<option value="${i.id}" ${i.id === pick ? 'selected' : ''}>${escape(inviteName(ctx, i))}${i.expires_on ? ' · hết hạn ' + ctx.day(i.expires_on) : ''}</option>`).join('')}</select></td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="lookup-table"><thead><tr><th scope="col">KHÁCH</th><th scope="col">HẠN DÙNG</th><th scope="col">LINK MỜI Ở FAMILY MỚI</th></tr></thead><tbody>${rows}</tbody></table></div>${invites.length ? '' : '<p class="error-box">Family này chưa có link mời sẵn sàng. Mở Family mới và bấm + Thêm link mời trước.</p>'}`;
}
// A Google Family holds the owner and 5 members: warn before the new Family would go over.
function updateMoveSummary(state) {
  const selects = [...document.querySelectorAll('#move-mapping select[data-move-member]')];
  const chosen = selects.map(s => s.value).filter(Boolean), duplicate = chosen.length !== new Set(chosen).size;
  const targetId = Number($('#move-target')?.value), already = state ? state.members.filter(m => m.family_id === targetId).length : 0, total = already + chosen.length;
  const over = !duplicate && total > 5;
  $('#move-summary').textContent = duplicate ? 'Một link đang được chọn cho nhiều khách. Mỗi link chỉ giao cho một khách.'
    : `Chuyển ${chosen.length} khách · giữ lại ${selects.length - chosen.length} khách ở Family cũ.` + (over ? ` Family mới sẽ có ${total} khách (đang có ${already}), quá 5 chỗ của Google Family. Bỏ chuyển bớt ${total - 5} khách hoặc chọn Family khác.` : '');
  $('#move-summary').classList.toggle('lookup-warning', duplicate || over);
}
function openBulkMove(ctx, sourceId) {
  const { state, escape } = ctx;
  const source = state.families.find(f => f.id === sourceId); if (!source) return ctx.toast('Family đã thay đổi. Tải lại trang.');
  const targets = state.families.filter(f => f.id !== source.id).map(f => ({ family: f, ready: readyInvites(state, f.id).length })).sort((a, b) => b.ready - a.ready);
  if (!targets.length) return ctx.toast('Tạo Family mới và thêm link mời trước khi chuyển khách.');
  const status = familyStatus(state, source.id);
  ctx.modal('Chuyển khách sang nhóm mới', `<p>Từ <strong>${escape(source.name)}</strong> · <span class="badge ${statusColors[status.status]}">${escape(familyStatusLabels[status.status])}</span></p><div class="form-field"><label for="move-target">Family mới</label><select id="move-target" name="to_family_id">${targets.map(t => `<option value="${t.family.id}">${escape(t.family.name)} · ${escape(t.family.manager_email)} · ${t.ready} link sẵn sàng · ${familyOccupancy(state.members, t.family.id).label}</option>`).join('')}</select></div><div id="move-mapping"></div><p id="move-summary" role="status"></p><p class="subtext">Khách được chuyển ở trạng thái Đã mời, chưa vào cho đến khi khách xác nhận hoặc bạn bấm Đã vào. Giữ nguyên gói, ngày mua/hạn, Contact, thanh toán và lịch sử. Case Fix lỗi gắn với mail khách được xóa như khi Chuyển Family.</p>`, async data => {
      const fresh = ctx.state, target = fresh.families.find(f => f.id === Number(data.to_family_id));
      if (!target) throw Error('Chọn Family mới.');
      const assignments = Object.entries(data).filter(([key, value]) => key.startsWith('invite_') && value).map(([key, value]) => {
        const member = fresh.members.find(m => m.id === Number(key.slice(7))), invite = (fresh.invites || []).find(i => i.id === Number(value));
        if (!member || !invite) throw Error('Dữ liệu đã thay đổi. Đóng hộp thoại, tải lại rồi thử lại.');
        return { member_id: member.id, revision: member.renewal_revision, expected_email: member.email, invite_id: invite.id, invite_revision: invite.revision };
      });
      if (!assignments.length) throw Error('Chọn link mời cho ít nhất một khách.');
      if (new Set(assignments.map(a => a.invite_id)).size !== assignments.length) throw Error('Mỗi link chỉ giao cho một khách.');
      const result = await ctx.post('moves', { from_family_id: source.id, to_family_id: target.id, expected_manager_email: target.manager_email, assignments });
      ctx.toast(`Đã chuyển ${result.moved} khách sang ${result.family_name}. Gửi khách link tra cứu để lấy link vào nhóm.`);
      return { route: 'family/' + result.family_id };
    }, 'Chuyển khách');
  const dialog = $('#modal'); dialog.classList.add('lookup-wide'); dialog.addEventListener('close', () => dialog.classList.remove('lookup-wide'), { once: true });
  const render = () => { $('#move-mapping').innerHTML = mappingRows(ctx, source, Number($('#move-target').value)); updateMoveSummary(ctx.state); };
  $('#move-target').addEventListener('change', render);
  $('#move-mapping').addEventListener('change', () => updateMoveSummary(ctx.state));
  render();
}

// Returns true when the action belongs to this module.
export async function handleLookupAction(ctx, action, button) {
  const { state } = ctx, id = Number(button.dataset.id);
  if (action === 'moves-release-waiting') {
    const family = state.families.find(f => f.id === id), rows = (state.moves || []).filter(m => m.to_family_id === id && ['assigned', 'opened', 'failed'].includes(m.effective_state) && m.invite_id == null);
    if (!family || !rows.length) return ctx.toast('Danh sách đã thay đổi. Tải lại trang.'), true;
    ctx.modal(`Bỏ chờ link cho ${rows.length} khách?`, `<p>${rows.map(m => ctx.escape(m.customer_name ? `${m.customer_name} (${m.email})` : m.email)).join(', ')}</p><p>Các khách này sẽ không còn thấy “Shop đang tạo link riêng” khi tra cứu, mà thấy ${ctx.escape(family.name)} hoạt động bình thường. Dùng khi khách vẫn ở trong nhóm hoặc bạn đã tự mời khách.</p>`, async () => {
      let done = 0; for (const m of rows) { await ctx.patch('moves/' + m.id, { action: 'release', revision: m.revision }); done++; }
      ctx.toast(`Đã bỏ chờ link cho ${done} khách.`);
    }, 'Bỏ chờ link');
    return true;
  }
  if (action === 'customer-reports-handle') {
    const ids = String(button.dataset.ids || '').split(',').map(Number), rows = ids.map(i => (state.customer_reports || []).find(r => r.id === i && !r.handled_at));
    if (!rows.length || rows.some(r => !r)) return ctx.toast('Báo lỗi đã thay đổi. Tải lại trang.'), true;
    ctx.modal(rows.length > 1 ? `Đã xử lý ${rows.length} báo lỗi` : 'Đã xử lý báo lỗi', `<p>${rows.map(r => ctx.escape(r.email)).join(', ')}</p><div class="form-field"><label for="field-note">Lời nhắn cho khách (không bắt buộc)</label><textarea id="field-note" name="note" maxlength="500" rows="3" placeholder="Ví dụ: Shop đã mời lại bạn, kiểm tra Gmail rồi bấm chấp nhận."></textarea></div><p class="subtext">Khách thấy lời nhắn này trên trang tra cứu trong 3 ngày.</p>`, async data => {
      for (const r of rows) await ctx.patch(`customer-reports/${r.id}`, { revision: r.revision, note: data.note || '' });
      ctx.toast(rows.length > 1 ? `Đã xử lý ${rows.length} báo lỗi.` : 'Đã xử lý báo lỗi.');
    }, 'Đã xử lý');
    return true;
  }
  if (action === 'telegram-setup') {
    const tg = state.telegram || {};
    ctx.modal('Cài thông báo Telegram', `<ol class="lookup-steps telegram-steps"><li>Mở Telegram, tìm <strong>@BotFather</strong>, gửi <code>/newbot</code>. Đặt tên (ví dụ <em>Hải Premium thông báo</em>) và tên đăng nhập kết thúc bằng <em>bot</em>.</li><li>BotFather gửi một mã dạng <code>123456789:AAE…</code>. Copy và dán vào ô dưới.</li><li>Bấm vào link bot BotFather gửi (t.me/…), rồi bấm <strong>Bắt đầu / Start</strong>. Muốn nhận tin trong nhóm chat thì thêm bot vào nhóm và gửi một tin bất kỳ.</li><li>Bấm <strong>Kết nối</strong>. Web gửi một tin thử về Telegram của bạn.</li></ol>`
      + ctx.input('token', 'Mã bot (token)', 'text', '', !tg.enabled, `maxlength="120" autocomplete="off" spellcheck="false" placeholder="${tg.enabled ? 'Để trống để giữ bot hiện tại' : '123456789:AAE…'}"`)
      + '<p class="subtext">Mã bot chỉ lưu trên máy chủ của bạn, không hiện lại trên web.</p>', async data => {
      const result = await ctx.post('telegram', { token: data.token || '' });
      ctx.toast(`Đã kết nối @${result.telegram.bot}. Kiểm tra tin thử trên Telegram.`);
    }, 'Kết nối');
    return true;
  }
  if (action === 'telegram-test') { try { await ctx.post('telegram/test', {}); ctx.toast('Đã gửi tin thử. Kiểm tra Telegram.'); } catch (error) { ctx.toast(error.message); } return true; }
  if (action === 'telegram-off') {
    ctx.modal('Tắt thông báo Telegram?', '<p>Khách vẫn báo mất Premium được và báo lỗi vẫn hiện ở Fix lỗi, chỉ không gửi tin Telegram nữa.</p>', async () => { await ctx.api('telegram', { method: 'DELETE', body: '{}' }); ctx.toast('Đã tắt thông báo Telegram.'); }, 'Tắt');
    return true;
  }
  if (action === 'message-templates') {
    const list = (ctx.state.message_templates || []).map(t => typeof t === 'string' ? { text: t } : t), rows = [...list, {}, {}].slice(0, Math.max(list.length + 2, 2)).slice(0, 20);
    ctx.modal('Lời nhắn mẫu', '<p class="subtext">Mỗi mẫu dùng cho <strong>Thông báo cho khách</strong> và <strong>Đổi trạng thái</strong>: bấm mẫu là nội dung vào ô, không có gì tự điền. Tick <strong>Lỗi ngoại lệ</strong> để mẫu có thêm ghi chú, link và video cho khách. Xoá nhanh một mẫu bằng dấu × trên nút mẫu, hoặc xoá hết nội dung ở đây. Tối đa 20 mẫu.</p>'
      + (PRESET_TEMPLATES.some(p => !presetSaved(list, p)) ? `<div class="tpl-suggest manager-suggest"><span class="tpl-suggest-label">Mẫu có sẵn</span>${PRESET_TEMPLATES.map((p, i) => presetSaved(list, p) ? '' : `<button type="button" class="tpl-preset" data-template-preset="${i}">+ ${ctx.escape(p.label)}</button>`).join('')}<span class="subtext-inline">Bấm để điền vào mẫu trống (kèm video có sẵn), rồi Lưu.</span></div>` : '')
      + rows.map((t, i) => `<fieldset class="template-block" data-template-row><legend>${i >= list.length ? 'Mẫu mới' : ctx.escape(tplName(t))}</legend><div class="form-field"><label for="field-tpl-name-${i}">Tên mẫu (hiện trên nút)</label><input id="field-tpl-name-${i}" data-tpl-name maxlength="60" value="${ctx.escape(t.name || '')}" placeholder="Ví dụ: Khách đi du lịch"></div><div class="form-field"><label for="field-tpl-${i}">Lời nhắn / cách xử lý</label><textarea id="field-tpl-${i}" data-tpl-text maxlength="1000" rows="3" placeholder="Ví dụ: Nhóm đang bị Google khoá thanh toán, shop xử lý trong hôm nay. Bạn chưa cần làm gì.">${ctx.escape(t.text || '')}</textarea></div>${exceptionFields(ctx, t)}</fieldset>`).join(''),
      async () => {
        const templates = [...document.querySelectorAll('#modal-form [data-template-row]')].map(row => ({ name: row.querySelector('[data-tpl-name]').value.trim(), text: row.querySelector('[data-tpl-text]').value.trim(), ...readExtra(row) })).filter(t => t.text || t.video || t.link || t.link_note);
        const saved = await ctx.patch('message-templates', { templates });
        ctx.toast(`Đã lưu ${saved.templates.length} lời nhắn mẫu.`);
      });
    return true;
  }
  if (action === 'family-notice-off') {
    if (!button.dataset.armed) { // first tap asks, second tap removes
      button.dataset.armed = '1'; const label = button.textContent; button.textContent = 'Bấm lần nữa để gỡ'; button.classList.add('armed');
      setTimeout(() => { if (button.isConnected) { delete button.dataset.armed; button.textContent = label; button.classList.remove('armed'); } }, 3000);
      return true;
    }
    button.disabled = true;
    try { await ctx.patch(`families/${id}/notice`, { notice: '' }); ctx.toast('Đã gỡ thông báo. Khách không còn thấy.'); await ctx.refresh(); }
    catch (error) { button.disabled = false; ctx.toast(error.message); }
    return true;
  }
  if (action === 'family-notice') {
    const family = state.families.find(f => f.id === id); if (!family) return ctx.toast('Family đã thay đổi. Tải lại trang.'), true;
    const status = familyStatus(state, id);
    ctx.modal('Thông báo cho khách · ' + family.name,
      templatePicker(ctx, 'field-notice', 'notice', { text: status.notice || '', video: status.notice_video || '', link: status.notice_link || '', link_note: status.notice_link_note || '' })
      + `<div class="form-field"><label for="field-notice">Thông báo / cách xử lý cho khách trong Family này</label><textarea id="field-notice" name="notice" maxlength="1000" rows="5" placeholder="Ví dụ: Nhóm đang bị Google khoá thanh toán, shop xử lý trong hôm nay. Bạn chưa cần làm gì, có link mới shop báo tại đây.">${ctx.escape(status.notice || '')}</textarea></div>`
      + exceptionFields(ctx, { video: status.notice_video, link: status.notice_link, link_note: status.notice_link_note })
      + '<p class="subtext">Chỉ khách trong Family này thấy khung <strong>Thông báo từ shop</strong> ở đầu trang tra cứu, cho đến khi bạn gỡ. Không ảnh hưởng trạng thái nhóm hay lời nhắn theo trạng thái.</p>'
      + (noticeOn(status) ? `<div class="notice-remove"><div><strong>Hết lỗi rồi?</strong> Gỡ để khách không còn thấy thông báo này.</div><button type="button" class="danger" data-notice-remove>Gỡ thông báo</button></div>` : ''),
      async () => {
        const form = document.getElementById('modal-form'), extra = readExtra(form);
        const saved = await ctx.patch(`families/${id}/notice`, { notice: form.querySelector('[name=notice]').value, ...extra });
        ctx.toast(saved.notice || saved.notice_video || saved.notice_link || saved.notice_link_note ? `Đã đăng thông báo${saved.notice_video || saved.notice_link || saved.notice_link_note ? ' (lỗi ngoại lệ)' : ''}. Khách trong Family này thấy ngay khi tra cứu.` : 'Đã gỡ thông báo cho khách.');
      });
    return true;
  }
  if (action === 'family-status') {
    const family = state.families.find(f => f.id === id); if (!family) return ctx.toast('Family đã thay đổi. Tải lại trang.'), true;
    const status = familyStatus(state, id);
    ctx.modal('Trạng thái cho khách · ' + family.name, statusFields(ctx, family, status, templatePicker(ctx, 'field-note', 'status', { text: status.note || '' })), async data => {
      await ctx.patch(`families/${id}/status`, { status: data.status, note: data.note, revision: status.revision });
      ctx.toast('Đã lưu trạng thái nhóm. Khách thấy ngay trên trang tra cứu.');
    });
    return true;
  }
  if (action === 'invite-add') {
    const family = state.families.find(f => f.id === id); if (!family) return ctx.toast('Family đã thay đổi. Tải lại trang.'), true;
    ctx.modal('Thêm link mời · ' + family.name, inviteFields(ctx), async data => {
      if (!String(data.url || '').trim()) return linkFromGmail(ctx, family, data.label);
      const saved = await ctx.post(`families/${id}/invites`, data); ctx.toast(saved.assigned?.length ? `Đã thêm link mời và gán cho ${saved.assigned.map(a => a.name || a.email).join(', ')}.` : 'Đã thêm link mời.'); });
    return true;
  }
  if (action === 'invite-edit') {
    const invite = (state.invites || []).find(i => i.id === id); if (!invite) return ctx.toast('Link đã thay đổi. Tải lại trang.'), true;
    ctx.modal('Sửa link mời', inviteFields(ctx, invite) + (invite.holder_state === 'assigned' ? `<p class="notice">Link đang giao cho ${ctx.escape(invite.holder_name || invite.holder_email)}. Dán link mới thì khách thấy link mới ngay khi tra cứu.</p>` : ''), async data => { const unused = ['ready', 'sent'].includes(invite.holder_state) ? data.unused === 'on' : undefined; await ctx.patch('invites/' + id, { ...data, unused, revision: invite.revision }); ctx.toast(unused === undefined || unused === isUnused(invite) ? 'Đã lưu link mời.' : unused ? 'Đã lưu. Link nằm trong danh sách Link chưa dùng.' : 'Đã lưu và đánh dấu đã dùng.'); });
    return true;
  }
  if (action === 'invite-recipients') {
    const invite = (state.invites || []).find(i => i.id === id); if (!invite) return ctx.toast('Link đã thay đổi. Tải lại trang.'), true;
    const { escape } = ctx, current = recipientsOf(invite), ready = invite.holder_state === 'ready';
    const members = [...state.members].sort((a, b) => (b.family_id === invite.family_id) - (a.family_id === invite.family_id) || a.email.localeCompare(b.email));
    const rows = [0, 1, 2, 3, 4].map(k => `<input name="r_email_${k}" type="email" list="recipient-members" maxlength="254" autocomplete="off" aria-label="Mail khách ${k + 1}" placeholder="${k ? '' : 'mailkhach@gmail.com'}" value="${escape(current[k]?.email || '')}"><input name="r_name_${k}" maxlength="100" autocomplete="off" aria-label="Tên khách ${k + 1}" placeholder="${k ? '' : 'Tên (không bắt buộc)'}" value="${escape(current[k]?.name || '')}">`).join('');
    // Khách nhận link: who sees this link on the lookup page (set by the web or here); can be changed or removed.
    const statusText = { unknown: 'Chưa xác minh', active: 'Đã vào', invited: 'Đã mời, chưa vào', new: 'Mua mới' };
    const holding = new Set((state.moves || []).filter(mv => mv.to_family_id === invite.family_id && mv.invite_id && mv.invite_id !== invite.id && ['assigned', 'opened', 'failed'].includes(mv.state)).map(mv => mv.member_id));
    const holderMove = invite.holder_state === 'assigned' ? (state.moves || []).find(mv => mv.id === invite.holder_move_id) : null, holderId = holderMove?.member_id ?? '';
    const options = state.members.filter(m => m.family_id === invite.family_id && !holding.has(m.id)).sort((a, b) => a.id - b.id).map(m => `<option value="${m.id}"${m.id === holderId ? ' selected' : ''}>${escape([m.customer_name, m.email].filter(Boolean).join(' · '))} — ${statusText[m.membership_status] || ''}</option>`).join('');
    const holderBlock = invite.holder_state === 'used'
      ? `<p class="notice">Khách <strong>${escape(invite.holder_name || invite.holder_email)}</strong> đã vào nhóm bằng link này.</p>`
      : `<div class="form-field holder-field"><label for="field-holder">Khách nhận link này trên trang tra cứu</label><select id="field-holder" name="holder"><option value=""${holderId === '' ? ' selected' : ''}>— Không giao cho ai (link để trong kho)</option>${options}</select><p class="subtext">Khách được chọn tra cứu Gmail sẽ thấy đúng link này. Chọn “Không giao cho ai” để bỏ khách web đã gán.</p></div>`;
    const pairs = linkPairs(state, invite.family_id);
    const quick = pairs.length ? `<div class="assign-all"><p><strong>Gán nhanh cho khách trong Family:</strong> ${pairs.length} link Sẵn sàng → ${pairs.length} khách chưa có link. Khách tra cứu sẽ thấy đúng link của mình.</p><ul>${pairs.map(p => `<li>${escape(inviteName(ctx, p.invite))} → <strong class="invite-recipient">${escape(p.member.email)}</strong>${p.member.customer_name ? ` (${escape(p.member.customer_name)})` : ''}</li>`).join('')}</ul><button type="button" class="primary tiny" data-action="invite-assign-all" data-id="${invite.family_id}">Gán ${pairs.length} link cho khách</button><p class="subtext">Thứ tự: khách đang chờ link, Mua mới, rồi khách còn lại; khách “Đã mời, chưa vào” không gán (họ được xử lý như khách đang ở nhóm). Hoặc ghi mail tay bên dưới.</p></div>` : '';
    ctx.modal('Gán mail cho link · ' + inviteName(ctx, invite), `${holderBlock}${quick}<p class="subtext">Ghi chú thêm mail khách bạn đã gửi link này (chỉ để quản lý, không đổi khách nhận link). Không bắt buộc, tối đa 5 mail; để trống hết là bỏ gán.</p><div class="recipient-grid"><span class="recipient-head" aria-hidden="true">Mail khách</span><span class="recipient-head" aria-hidden="true">Tên khách</span>${rows}</div><datalist id="recipient-members">${members.map(m => `<option value="${escape(m.email)}">${escape([m.customer_name, m.family_name].filter(Boolean).join(' · '))}</option>`).join('')}</datalist>${ready ? '<label class="check-line"><input type="checkbox" name="mark_sent" checked> <span>Đánh dấu <strong>Đã gửi</strong> — web không tự giao link này cho khách khác khi tra cứu</span></label>' : ''}`, async data => {
      const recipients = [0, 1, 2, 3, 4].map(k => ({ email: String(data['r_email_' + k] || '').trim(), name: String(data['r_name_' + k] || '').trim() })).filter(r => r.email);
      let revision = invite.revision, holderNote = '';
      if (data.holder !== undefined && String(data.holder) !== String(holderId)) {
        const changed = await ctx.patch(`invites/${id}/holder`, { member_id: data.holder ? Number(data.holder) : null, revision });
        revision = changed.revision; const picked = state.members.find(m => m.id === Number(data.holder));
        holderNote = picked ? ` Giao link cho ${picked.customer_name || picked.email}.` : ' Đã bỏ khách nhận link.';
      }
      const unchanged = JSON.stringify(recipients) === JSON.stringify(current.map(r => ({ email: r.email, name: r.name || '' })));
      const result = unchanged && holderNote ? {} : await ctx.patch(`invites/${id}/recipients`, { recipients, revision, mark_sent: !data.holder && data.mark_sent === 'on' });
      ctx.toast(((recipients.length ? `Đã lưu ${recipients.length} mail ghi chú${result.marked_sent ? ' · đánh dấu Đã gửi' : ''}.` : unchanged ? '' : 'Đã bỏ mail ghi chú khỏi link.') + holderNote).trim() || 'Đã lưu.');
    });
    // Picking a customer's Gmail from the list fills the name when it is empty.
    const box = document.getElementById('modal-fields');
    box.oninput = event => { const k = /^r_email_(\d)$/.exec(event.target.name || '')?.[1]; if (k === undefined) return; const member = state.members.find(m => m.email === event.target.value.trim().toLowerCase()), name = box.querySelector(`[name="r_name_${k}"]`); if (member && name && !name.value) name.value = member.customer_name || ''; };
    return true;
  }
  if (action === 'invite-assign-all') {
    button.disabled = true;
    try {
      const result = await ctx.post(`families/${id}/assign-links`, {});
      document.getElementById('modal')?.close();
      ctx.toast(result.assigned.length ? `Đã gán ${result.assigned.length} link: ${result.assigned.map(a => a.name || a.email).join(', ')}.` : 'Không còn link Sẵn sàng hoặc khách cần gán.', 8000);
      await ctx.refresh();
    } catch (error) { ctx.toast(error.message, 8000); } finally { if (button.isConnected) button.disabled = false; }
    return true;
  }
  if (action === 'invites-delete') {
    const picked = scopeLinks(ctx, button.dataset.scope).filter(i => pickedInvites.has(i.id));
    if (!picked.length) return ctx.toast('Tick chọn link cần xóa trước.'), true;
    const held = picked.filter(i => i.holder_state === 'assigned'), names = [...new Set(picked.map(i => state.families.find(f => f.id === i.family_id)?.name).filter(Boolean))];
    ctx.modal(`Xóa ${picked.length} link mời?`, `<p>${picked.slice(0, 6).map(i => ctx.escape(inviteName(ctx, i))).join('<br>')}${picked.length > 6 ? `<br>… và ${picked.length - 6} link khác` : ''}</p><p>Chỉ xóa link khỏi kho của ${ctx.escape(names.join(', '))}. Lời mời trên Google vẫn còn cho đến khi hết hạn.</p>${ctx.state.gmail_import ? '<p class="subtext">Lấy link mời sẽ không thêm lại các link đã xóa.</p>' : ''}${held.length ? `<p class="subtext">${held.length} link đang giao cho khách sẽ được giữ lại (thu hồi link trước nếu muốn xóa).</p>` : ''}`, async () => {
      const result = await ctx.post('invites/delete', { ids: picked.map(i => i.id) });
      picked.forEach(i => pickedInvites.delete(i.id));
      ctx.toast(`Đã xóa ${result.deleted} link mời.${result.skipped.length ? ` Giữ lại ${result.skipped.length} link đang giao cho khách.` : ''}`);
    }, 'Xóa');
    return true;
  }
  if (action === 'invite-delete') {
    const invite = (state.invites || []).find(i => i.id === id); if (!invite) return ctx.toast('Link đã thay đổi. Tải lại trang.'), true;
    ctx.modal('Xóa link mời?', `<p>${ctx.escape(inviteName(ctx, invite))}</p><p>Chỉ xóa link khỏi kho của Family. Lời mời trên Google vẫn còn cho đến khi hết hạn.</p>${ctx.state.gmail_import ? '<p class="subtext">Lấy link mời sẽ không thêm lại link đã xóa. Cần dùng lại thì gõ mail đó ở + Thêm link mời.</p>' : ''}`, async () => { await ctx.api('invites/' + id, { method: 'DELETE', body: JSON.stringify({ revision: invite.revision }) }); ctx.toast('Đã xóa link mời.'); }, 'Xóa link');
    return true;
  }
  if (action === 'move-open') { openBulkMove(ctx, id); return true; }
  if (action === 'invite-mark-used') {
    const invite = (state.invites || []).find(i => i.id === id); if (!invite) return ctx.toast('Link đã thay đổi. Tải lại trang.'), true;
    ctx.modal('Đánh dấu link đã dùng?', `<p>${ctx.escape(inviteName(ctx, invite))}</p><p>Google báo lời mời không còn hiệu lực khi mở bằng Gmail không ở nhóm nào: đã có người vào bằng link này. Web sẽ không giao link này cho khách nữa.</p>`, async () => {
      await ctx.patch(`invites/${id}/sent`, { sent: true, revision: invite.revision }); ctx.toast('Đã đánh dấu link đã dùng.');
    }, 'Đã dùng');
    return true;
  }
  if (action === 'invite-unsend') {
    const invite = (state.invites || []).find(i => i.id === id); if (!invite) return ctx.toast('Link đã thay đổi. Tải lại trang.'), true;
    ctx.modal('Đưa link lại vào kho?', `<p>${ctx.escape(inviteName(ctx, invite))}</p><p>Mở link bằng Gmail không ở nhóm nào mà Google vẫn hiện lời mời thì link chưa ai dùng; khách tra cứu tiếp theo có thể nhận link này.</p>`, async () => {
      await ctx.patch(`invites/${id}/sent`, { sent: false, revision: invite.revision }); ctx.toast('Link quay lại Sẵn sàng.');
    }, 'Đưa lại vào kho');
    return true;
  }
  if (action === 'invite-mails-gen') {
    const family = state.families.find(f => f.id === id); if (!family) return ctx.toast('Family đã thay đổi. Tải lại trang.'), true;
    const menu = button.closest('details'); if (menu) menu.open = false;
    button.disabled = true;
    try { const result = await createInviteMails(ctx, family.id, button.dataset.count); await ctx.refresh(); showInviteMails(ctx, result); }
    catch (error) { ctx.toast(error.message, 8000); }
    finally { if (button.isConnected) button.disabled = false; }
    return true;
  }
  if (action === 'invite-mails-delete') {
    const ids = String(button.dataset.mails || '').split(',').map(Number).filter(Boolean), mails = (state.invite_mails || []).filter(m => ids.includes(m.id));
    if (!mails.length) return ctx.toast('Mail mời đã thay đổi. Tải lại trang.'), true;
    ctx.modal(mails.length > 1 ? `Xóa ${mails.length} mail mời?` : 'Xóa mail mời?', `<div class="lookup-mail-list">${mails.map(m => `<div class="info-line"><span class="info-text">${ctx.escape(m.email)}</span></div>`).join('')}</div><p>Chỉ xóa khỏi danh sách chờ lấy link trên web. Nếu đã mời mail này từ tài khoản chủ, lời mời trên Google vẫn còn.</p>`, async () => {
      const result = await ctx.api(`families/${id}/invite-mails`, { method: 'DELETE', body: JSON.stringify({ ids }) }); ctx.toast(`Đã xóa ${result.deleted} mail mời.`);
    }, 'Xóa');
    return true;
  }
  if (action === 'gen-mail-create') {
    const note = document.querySelector('#gen-mail-note')?.value || '';
    button.disabled = true;
    try { const result = await ctx.post('gen-mails', { count: Number(button.dataset.count), note }); genMailShown = GEN_MAIL_PAGE; genMailNote = ''; await ctx.refresh(); showGenMails(ctx, result); }
    catch (error) { ctx.toast(error.message, 8000); }
    finally { if (button.isConnected) button.disabled = false; }
    return true;
  }
  if (action === 'gen-mail-fetch') {
    const base = state.invite_base_email || 'haihoangrr@gmail.com';
    button.disabled = true;
    try {
      const result = await ctx.post('sheets/gmail-invites', {}); await ctx.refresh();
      const wrong = result.mailbox && result.mailbox !== base ? ` Lưu ý: Apps Script đang đọc Gmail ${result.mailbox}, còn mail mời thuộc ${base}, nên thư mời gửi tới ${base} không được thấy.` : '';
      ctx.toast(genFetchSummary(ctx, result) + wrong, wrong ? 15000 : 9000);
    }
    catch (error) { ctx.toast(error.message, 12000); }
    finally { if (button.isConnected) button.disabled = false; }
    return true;
  }
  if (action === 'gen-mail-more') { genMailShown += GEN_MAIL_PAGE; await ctx.refresh(); return true; }
  if (action === 'gen-mail-note') {
    const mail = (state.gen_mails || []).find(m => m.id === id); if (!mail) return ctx.toast('Mail mời đã thay đổi. Tải lại trang.'), true;
    ctx.modal('Ghi chú · ' + mail.email, ctx.input('note', 'Ghi chú (sản phẩm, khách…)', 'text', mail.note, false, 'maxlength="100" autocomplete="off" placeholder="Ví dụ: Google One · chị Lan"'), async data => {
      await ctx.patch('gen-mails/' + id, { note: data.note || '' }); ctx.toast('Đã lưu ghi chú.');
    }, 'Lưu ghi chú');
    return true;
  }
  if (action === 'gen-mail-delete') {
    const mail = (state.gen_mails || []).find(m => m.id === id); if (!mail) return ctx.toast('Mail mời đã thay đổi. Tải lại trang.'), true;
    ctx.modal('Xóa mail mời?', `<div class="lookup-mail-list"><div class="info-line"><span class="info-text">${ctx.escape(mail.email)}</span></div></div>${mail.url ? `<p class="subtext lookup-url">${ctx.escape(mail.url)}</p>` : ''}<p>Mail và link biến mất khỏi danh sách. Web không tạo lại mail này và bỏ qua thư mời gửi tới nó. Lời mời trên Google vẫn còn cho tới khi hết hạn.</p>`, async () => {
      await ctx.api('gen-mails/' + id, { method: 'DELETE' }); ctx.toast('Đã xóa mail mời.');
    }, 'Xóa');
    return true;
  }
  if (action === 'invite-mails-fetch') {
    const family = state.families.find(f => f.id === id); if (!family) return ctx.toast('Family đã thay đổi. Tải lại trang.'), true;
    button.disabled = true;
    try { const result = await ctx.post('sheets/gmail-invites', {}); await ctx.refresh(); showFetchedMails(ctx, ctx.state.families.find(f => f.id === id) || family, result); }
    catch (error) { ctx.toast(error.message, 12000); }
    finally { if (button.isConnected) button.disabled = false; }
    return true;
  }
  if (action === 'invites-gmail') {
    button.disabled = true;
    try { const result = await ctx.post('sheets/gmail-invites', {}); ctx.toast(gmailSummary(result), 9000); await ctx.refresh(); }
    catch (error) { ctx.toast(error.message, 12000); }
    finally { if (button.isConnected) button.disabled = false; }
    return true;
  }
  const move = (state.moves || []).find(m => m.id === id);
  if (['move-joined', 'move-release', 'move-reassign', 'move-dismiss', 'move-unassign'].includes(action) && !move) return ctx.toast('Lượt chuyển nhóm đã thay đổi. Tải lại trang.'), true;
  if (action === 'move-joined') {
    ctx.modal('Ghi nhận khách đã vào nhóm?', `${ctx.customerInfo(move, false)}<p>${ctx.escape(move.to_family_name)} · ${ctx.escape(move.invite_label)}</p><p>Khách chuyển sang đang ở nhóm và link được đánh dấu đã dùng.</p>`, async () => { await ctx.patch('moves/' + id, { action: 'joined', revision: move.revision }); ctx.toast('Đã ghi nhận khách vào nhóm.'); }, 'Đã vào nhóm');
    return true;
  }
  if (action === 'move-unassign') {
    ctx.modal('Link còn dùng được?', `${ctx.customerInfo(move, false)}<p>Bạn đã mở link ${ctx.escape(move.invite_label)} bằng Gmail không ở nhóm nào và Google vẫn hiện lời mời, tức là khách chưa vào nhóm bằng link này.</p><p>Link trở về Sẵn sàng để giao cho khách khác. Khách này chờ link mới: mở lại trang tra cứu sẽ thấy Shop đang chuẩn bị link.</p>`, async () => {
      await ctx.patch(`moves/${move.id}`, { action: 'unassign', revision: move.revision });
      ctx.toast('Đã đưa link về kho.');
    }, 'Đưa về kho');
    return true;
  }
  if (action === 'move-release' && move.invite_id == null) {
    ctx.modal('Bỏ chờ link?', `${ctx.customerInfo(move, false)}<p>Khách sẽ không còn thấy màn hình “Shop đang tạo link riêng” khi tra cứu, mà thấy nhóm ${ctx.escape(move.to_family_name)} hoạt động bình thường. Dùng khi khách vẫn ở trong nhóm hoặc bạn đã tự mời khách.</p>`, async () => { await ctx.patch('moves/' + id, { action: 'release', revision: move.revision }); ctx.toast('Đã bỏ chờ link cho khách.'); }, 'Bỏ chờ link');
    return true;
  }
  if (action === 'move-release') {
    ctx.modal('Thu hồi link?', `${ctx.customerInfo(move, false)}<p>Link ${ctx.escape(move.invite_label)} quay lại kho của ${ctx.escape(move.to_family_name)} để giao cho khách khác. Khách vẫn ở Family mới với trạng thái Đã mời, chưa vào; sửa hoặc chuyển khách như bình thường.</p>`, async () => { await ctx.patch('moves/' + id, { action: 'release', revision: move.revision }); ctx.toast('Đã thu hồi link về kho.'); }, 'Thu hồi link');
    return true;
  }
  if (action === 'move-reassign') {
    const invites = readyInvites(state, move.to_family_id);
    if (!invites.length) return ctx.toast(`${move.to_family_name} chưa có link sẵn sàng. Thêm link mời trước.`), true;
    ctx.modal('Đổi link cho khách', `${ctx.customerInfo(move, false)}<p>Link hiện tại: ${ctx.escape(move.invite_label || '—')}</p>` + ctx.select('invite_id', 'Link mới', Object.fromEntries(invites.map(i => [i.id, inviteName(ctx, i) + (i.expires_on ? ' · hết hạn ' + ctx.day(i.expires_on) : '')])), invites[0].id) + '<p class="subtext">Link cũ quay lại kho. Nếu link cũ đã bị dùng, hãy xóa nó khỏi kho.</p>', async data => {
      const invite = (ctx.state.invites || []).find(i => i.id === Number(data.invite_id)); if (!invite) throw Error('Chọn link mới.');
      await ctx.patch('moves/' + id, { action: 'reassign', invite_id: invite.id, invite_revision: invite.revision, revision: move.revision }); ctx.toast('Đã đổi link cho khách.');
    }, 'Đổi link');
    return true;
  }
  if (action === 'move-dismiss') { await ctx.patch('moves/' + id, { action: 'dismiss', revision: move.revision }); await ctx.refresh(); return true; }
  if (action === 'lookup-rotate') {
    const address = button.dataset.email;
    ctx.modal('Đổi mã tra cứu?', `<p>${ctx.escape(address)}</p><p>Mã cũ và link tra cứu cũ hết tác dụng ngay; khách đang mở trang sẽ phải nhập lại. Dùng khi mã bị lộ hoặc gửi nhầm người.</p>`, async () => {
      const result = await ctx.post('lookup-codes', { email: address }); ctx.toast(`Mã mới của ${result.email}: ${result.code}. Copy link tra cứu để gửi lại cho khách.`, 10000);
    }, 'Đổi mã');
    return true;
  }
  if (action === 'lookup-settings') {
    const s = state.lookup_settings || {};
    ctx.modal('Thông tin trang tra cứu', ctx.input('shop_name', 'Tên shop', 'text', s.shop_name, false, 'maxlength="100"') + ctx.input('zalo_url', 'Link Zalo', 'url', s.zalo_url, false, 'maxlength="500" placeholder="https://zalo.me/0901234567"') + ctx.input('facebook_url', 'Link Facebook / Messenger', 'url', s.facebook_url, false, 'maxlength="500" placeholder="https://m.me/ten.trang"') + ctx.input('contact_url', 'Link liên hệ khác (không bắt buộc)', 'url', s.contact_url, false, 'maxlength="500" placeholder="https://…"') + ctx.input('contact_label', 'Chữ trên nút liên hệ khác', 'text', s.contact_label, false, 'maxlength="60" placeholder="Nhắn shop"') + `<div class="form-field"><label for="field-help_text">Ghi chú cho khách</label><textarea id="field-help_text" name="help_text" maxlength="500" placeholder="ví dụ Shop phản hồi trong 30 phút, 8h–22h.">${ctx.escape(s.help_text)}</textarea></div>` + ctx.input('short_domain', 'Link ngắn (không bắt buộc)', 'text', s.short_domain, false, 'maxlength="200" placeholder="ví dụ beeflix.vn/haiytb" autocapitalize="none" spellcheck="false"') + '<p class="subtext">Tên miền phụ (có thể kèm đường dẫn) đã chuyển hướng về website này. Link gửi khách sẽ thành beeflix.vn/haiytb?MÃ. Để trống thì dùng tên miền website.</p>', async data => { await ctx.patch('lookup-settings', data); ctx.toast('Đã lưu thông tin trang tra cứu.'); });
    return true;
  }
  return false;
}

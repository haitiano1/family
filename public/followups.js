// Family cần xử lý (Tổng quan): Families whose trial (or paid month) ends today, one month after ngày trial.
// Hold puts one away until 3 days after its due date (trial 02/11 → due 02/12 → back on 05/12); it comes back tagged
// Đã hold, with only Gia hạn and Đổi Family.
// Gia hạn: ngày trial becomes the time picked (prefilled with now, editable).
// Đổi Family: a new owner Gmail the same way as Fix lỗi → Đổi sang mail mới, ngày trial = the time picked;
// password, 2FA, recovery mail and Note of the new owner are typed in the Kho later.
// Xóa (0.44.0): the Family and its customers go to lưu trữ (restorable), as Xóa hồ sơ in the Family list, and the
// list stays open.
// Ghi chú (0.45.0): under each name, the Family's note or «+ Ghi chú»; a click edits it in a small dialog.
import { familyDue, familyFollowups, familyOccupancy, familyRenewalNote, holdUntil, vnNow } from './domain.js';
import { showInviteMails } from './moves.js';

const openGroups = new Set();
const dmy = day => day ? day.split('-').reverse().join('/') : '';
const gap = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
const clock = at => at ? at.slice(11, 16) + ' ' + dmy(at.slice(0, 10)) : '';

// Tags say only what is out of the ordinary: the list itself is "đến hạn hôm nay".
function tag(item, group, today) {
  if (group === 'held') return `<span class="badge amber">Hold · hiện lại ${dmy(item.until)}</span>`;
  if (group === 'soon') { const n = gap(today, item.due); return `<span class="badge blue">${n === 1 ? 'Đến hạn ngày mai' : `Đến hạn ${dmy(item.due)}`}</span>`; }
  const late = gap(item.due, today);
  return (item.hold ? '<span class="badge amber">Đã hold</span>' : '') + (late ? `<span class="badge red">Quá hạn ${late} ngày</span>` : '');
}
// One line per Family on a computer: name, owner mail (copy), trial and customers, buttons.
function row(ctx, item, group) {
  const { state, escape, btn, copyButton } = ctx, f = item.family, id = `data-id="${f.id}"`;
  const people = familyOccupancy(state.members || [], f.id);
  const actions = btn('followup-delete', 'Xóa', 'danger tiny', `${id} title="Chuyển Family này và khách trong nhóm vào lưu trữ (khôi phục được)"`)
    + (group === 'held' ? btn('followup-unhold', 'Bỏ hold', 'secondary tiny', `data-hold="${item.hold.id}" title="Hiện lại Family này trong danh sách ngay"`) : '')
    + (group !== 'held' && group !== 'soon' && !item.hold ? btn('followup-hold', 'Hold', 'secondary tiny', `${id} title="Hold đến ${dmy(holdUntil(item.due))} (3 ngày sau hạn ${dmy(item.due)}), rồi hiện lại với tag Đã hold"`) : '')
    + btn('followup-switch', 'Đổi Family', 'secondary tiny', `${id} title="Đổi sang mail chủ mới, đặt ngày trial mới"`)
    + btn('followup-renew', 'Gia hạn', 'primary tiny', `${id} title="Gia hạn: ngày trial mới là thời gian bạn chọn"`);
  // Ghi chú of the Family (e.g. "FAM GH 22h28") under its name, on one line; the whole note shows on hover. A click
  // edits it; without a note, «+ Ghi chú» adds one.
  const note = String(f.note || '').trim(), noteLine = note.split(/\r?\n/).map(x => x.trim()).filter(Boolean).join(' · ');
  const noteButton = noteLine ? `<button type="button" class="followup-note" data-action="followup-note" ${id} title="${escape(note)}&#10;(Bấm để sửa ghi chú)">${escape(noteLine)}</button>`
    : `<button type="button" class="followup-note followup-note-add" data-action="followup-note" ${id} title="Thêm ghi chú cho Family này">+ Ghi chú</button>`;
  return `<li class="followup-item" data-family="${f.id}"><div class="followup-title"><div class="followup-name-row"><a class="followup-name" href="#family/${f.id}">${escape(f.name)}</a>${tag(item, group, state.today)}</div>${noteButton}</div>`
    + `<div class="followup-mail"><a class="followup-mail-link" href="#vault/${f.id}" title="Mở thông tin tài khoản trong Kho (mật khẩu, 2FA)">${escape(f.manager_email)}</a>${copyButton(f.manager_email, 'mail Family')}</div>`
    + `<p class="followup-meta">Trial ${dmy(f.trial_date)}${item.at ? ` lúc ${item.at.slice(11, 16)}` : ''} · ${people.label} khách</p>`
    + `<div class="followup-actions">${actions}</div></li>`;
}
function group(ctx, key, title, items, tone) {
  if (!items.length) return '';
  return `<details class="followup-group" data-followup-group="${key}"${openGroups.has(key) ? ' open' : ''}><summary>${title} <span class="badge ${tone}">${items.length}</span></summary><ul class="followup-list">${items.map(i => row(ctx, i, key)).join('')}</ul></details>`;
}
// Folded by default (one line with the counts); a click opens the list. Stays open while the page is open.
let cardOpen = false;
export function followupCard(ctx) {
  const lists = familyFollowups(ctx.state), main = lists.due;
  const counts = [[main.length, 'cần xử lý hôm nay', 'blue'], [lists.late.length, 'quá hạn', 'red'], [lists.held.length, 'đang hold', 'amber'], [lists.soon.length, 'sắp đến hạn', '']].filter(([n]) => n);
  if (!counts.length) return '<section class="card followup-card followup-none"><h2>Family cần xử lý</h2><span class="followup-hint">Hôm nay không có Family đến hạn.</span></section>';
  return `<details class="card followup-card" data-followup-card${cardOpen ? ' open' : ''}><summary class="followup-head"><span class="followup-head-text"><h2>Family cần xử lý</h2><span class="followup-chips">${counts.map(([n, text, tone]) => `<span class="badge ${tone}">${n} ${text}</span>`).join('')}</span></span><span class="followup-toggle" aria-hidden="true"></span></summary>`
    + '<div class="followup-body"><p class="followup-hint">Đến hạn sau 1 tháng kể từ ngày trial. Hold giữ đến 3 ngày sau ngày đến hạn.</p>'
    + (main.length ? `<ul class="followup-list">${main.map(i => row(ctx, i, 'due')).join('')}</ul>` : '<p class="followup-empty">Hôm nay không có Family đến hạn.</p>')
    + group(ctx, 'late', 'Quá hạn chưa xử lý', lists.late, 'red') + group(ctx, 'held', 'Đang hold', lists.held, 'amber') + group(ctx, 'soon', 'Sắp đến hạn', lists.soon, 'blue')
    + '</div></details>';
}
document.addEventListener('toggle', event => {
  const box = event.target; if (!(box instanceof HTMLDetailsElement)) return;
  if (box.dataset.followupCard !== undefined) cardOpen = box.open;
  else if (box.dataset.followupGroup) box.open ? openGroups.add(box.dataset.followupGroup) : openGroups.delete(box.dataset.followupGroup);
}, true);

// The time field: now by default, never after today; the line under it says what ngày trial becomes.
function momentField(ctx, label) {
  const now = vnNow();
  return ctx.input('at', label, 'datetime-local', now, true, `max="${ctx.state.today}T23:59" step="60"`) + `<p class="subtext" id="followup-at-note"></p>`;
}
function watchMoment(after) {
  const field = document.querySelector('#modal-fields [name=at]'), note = document.querySelector('#followup-at-note');
  const say = () => { const ok = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(field.value); note.textContent = ok ? after(field.value.slice(0, 10), field.value) : 'Chọn ngày giờ.'; };
  field.addEventListener('input', say); say();
}
function renew(ctx, f) {
  const { escape } = ctx, due = familyDue(f.trial_date);
  ctx.modal(`Gia hạn ${f.name}`, `<p><strong>${escape(f.manager_email)}</strong><br><span class="subtext">Trial ${dmy(f.trial_date)}${due ? ` · đến hạn ${dmy(due)}` : ''}</span></p>` + momentField(ctx, 'Thời gian gia hạn'), async data => {
    const result = await ctx.post(`families/${f.id}/renew`, { at: data.at, expected_trial_date: f.trial_date });
    ctx.toast(`Đã gia hạn ${f.name} lúc ${clock(data.at)}. Ngày trial mới ${dmy(result.trial_date)}, đến hạn tiếp ${dmy(result.due_on)}; ghi chú Family đã ghi giờ gia hạn.`, 6000);
  }, 'Gia hạn');
  watchMoment((day, at) => `Ngày trial của Family sẽ là ${dmy(day)}; lần đến hạn tiếp theo ${dmy(familyDue(day))}. Ghi chú Family ghi: “${familyRenewalNote('', at)}”. Sửa giờ nếu bạn đã gia hạn lúc khác.`);
}
function change(ctx, f) {
  const { state, escape } = ctx, due = familyDue(f.trial_date);
  const customers = (state.members || []).filter(m => m.family_id === f.id && m.membership_status !== 'invited').length, count = Math.min(5, customers);
  const mails = state.lookup_supported ? ctx.select('invite_count', 'Gen mail mời cho chủ mới', Object.fromEntries([0, 1, 2, 3, 4, 5].map(n => [n, n ? `${n} mail${n === count && customers ? ' (bằng số khách)' : ''}` : 'Không tạo'])), String(count)) : '';
  ctx.modal(`Đổi ${f.name}`, `<p>Mail chủ hiện tại: <strong>${escape(f.manager_email)}</strong><br><span class="subtext">Trial ${dmy(f.trial_date)}${due ? ` · đến hạn ${dmy(due)}` : ''}</span></p>`
    + ctx.input('replacement_email', 'Mail chủ mới', 'email', '', true, 'maxlength="254" autocomplete="off" spellcheck="false"')
    + momentField(ctx, 'Thời gian đổi') + mails
    + `<p class="subtext">Family giữ nguyên tên${customers ? ` và ${customers} khách; khách nhận link vào nhóm mới khi tra cứu Gmail` : ''}. Link và mail mời của chủ cũ được bỏ. Trong Kho, Family hiện mail mới và ngày trial mới; mật khẩu, 2FA, mail khôi phục và Note để trống để bạn tự nhập.</p>`, async data => {
    const result = await ctx.post(`families/${f.id}/switch`, { replacement_email: data.replacement_email, at: data.at, invite_count: data.invite_count === undefined ? 0 : Number(data.invite_count), expected_manager_email: f.manager_email, expected_trial_date: f.trial_date });
    ctx.toast(`Đã đổi ${f.name} sang ${String(data.replacement_email).trim().toLowerCase()}, ngày trial ${dmy(result.trial_date)}.${result.waiting_customers ? ` ${result.waiting_customers} khách sẽ nhận link mới khi tra cứu Gmail.` : ''}`, 7000);
    if (result.invite_mails?.mails?.length) return { after: () => showInviteMails(ctx, result.invite_mails) };
  }, 'Đổi Family');
  watchMoment(day => `Ngày trial mới của Family: ${dmy(day)}; lần đến hạn tiếp theo ${dmy(familyDue(day))}.`);
}
// "lúc 10:13" when the current ngày trial was set by Gia hạn / Đổi Family (for the Family page).
export function trialTime(state, family) {
  const last = (state.family_followups || []).filter(r => r.family_id === family.id && (r.action === 'renew' || r.action === 'switch')).sort((a, b) => b.id - a.id)[0];
  return last && family.trial_date && last.acted_at.slice(0, 10) === family.trial_date ? last.acted_at.slice(11, 16) : '';
}
// Returns after handling every followup-* button.
export async function followupAction(ctx, action, button) {
  const { state } = ctx, f = (state.families || []).find(x => x.id === Number(button.dataset.id));
  if (action === 'followup-unhold') {
    await ctx.api('family-followups/' + Number(button.dataset.hold), { method: 'DELETE' });
    ctx.toast('Đã bỏ hold. Family hiện lại trong danh sách.', 3000); await ctx.refresh(); return;
  }
  if (!f) { ctx.toast('Family đã thay đổi. Tải lại trang.'); return; }
  if (action === 'followup-hold') {
    button.disabled = true;
    try {
      const result = await ctx.post('family-followups', { family_id: f.id, expected_trial_date: f.trial_date }), until = dmy(result.until_on), why = `3 ngày sau hạn ${dmy(result.due_on)}`;
      // Held on or after that day (a Family already late): it stays in today's list, tagged Đã hold.
      ctx.toast(result.until_on > state.today ? `Đã hold ${f.name} đến ${until} (${why}). Ngày đó Family hiện lại với tag Đã hold.`
        : `Đã hold ${f.name}: hạn hold ${until} (${why}) ${result.until_on === state.today ? 'là hôm nay' : 'đã qua'}, nên Family hiện ngay trong danh sách cần xử lý hôm nay với tag Đã hold.`, 6000);
      await ctx.refresh();
    }
    finally { button.disabled = false; }
    return;
  }
  if (action === 'followup-renew') return renew(ctx, f);
  if (action === 'followup-switch') return change(ctx, f);
  if (action === 'followup-delete') return remove(ctx, f);
  if (action === 'followup-note') return editNote(ctx, f);
}
// Saved alone (PATCH families/:id/note), checked against the note the dialog opened with. Enter saves, Shift+Enter
// starts a new line.
function editNote(ctx, f) {
  const { escape } = ctx, before = String(f.note || '');
  ctx.modal(`Ghi chú · ${f.name}`, `<p class="subtext">${escape(f.manager_email)}${f.trial_date ? ` · Trial ${dmy(f.trial_date)}` : ''}</p>`
    + `<div class="form-field"><label for="followup-note-text">Ghi chú</label><textarea id="followup-note-text" name="note" maxlength="1000" rows="3" placeholder="Ví dụ: trial 22h07, khách hẹn gia hạn tối mai">${escape(before)}</textarea></div>`
    + '<p class="followup-note-hint">Enter để lưu · Shift+Enter để xuống dòng. Ghi chú hiện dưới tên Family ở đây và trong Sửa Family. Xóa hết chữ rồi lưu để bỏ ghi chú.</p>',
  async data => {
    const result = await ctx.patch(`families/${f.id}/note`, { note: data.note || '', expected_note: before });
    ctx.toast(result.note === before.trim() ? 'Ghi chú không đổi.' : result.note ? `Đã lưu ghi chú cho ${f.name}.` : `Đã bỏ ghi chú của ${f.name}.`, 3000);
  }, 'Lưu ghi chú');
  const box = document.getElementById('followup-note-text');
  if (!box) return;
  box.focus(); box.setSelectionRange(box.value.length, box.value.length);
  box.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); box.form.requestSubmit(box.form.querySelector('button[type=submit]')); } });
}
function remove(ctx, f) {
  const { state, escape } = ctx, customers = (state.members || []).filter(m => m.family_id === f.id).length;
  ctx.modal(`Xóa ${f.name}?`, `<p><strong>${escape(f.name)}</strong> · ${escape(f.manager_email)}${f.trial_date ? ` · Trial ${dmy(f.trial_date)}` : ''}</p>`
    + `<p>${customers ? `Family và <strong>${customers} khách</strong> trong nhóm` : 'Family (chưa có khách)'} sẽ chuyển vào lưu trữ và rời danh sách cần xử lý. Dữ liệu và lịch sử được giữ: mở <strong>Khách lưu trữ</strong> để khôi phục khi cần.</p>`,
  async () => {
    const result = await ctx.api('families/' + f.id, { method: 'DELETE' });
    ctx.toast(`Đã xóa ${f.name}${result.customers ? ` và ${result.customers} khách` : ''}: đã chuyển vào lưu trữ.`, 5000);
  }, 'Xóa Family');
}

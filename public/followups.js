// Family cần xử lý (Tổng quan): Families whose trial (or paid month) ends today, one month after ngày trial.
// Hold puts one away until 3 days after its due date (trial 02/11 → due 02/12 → back on 05/12); it comes back tagged
// Đã hold, with only Gia hạn and Đổi Family.
// Gia hạn: ngày trial becomes the time picked (prefilled with now, editable).
// Đổi Family: a new owner Gmail the same way as Fix lỗi → Đổi sang mail mới, ngày trial = the time picked;
// password, 2FA, recovery mail and Note of the new owner are typed in the Kho later.
// Xóa (0.44.0): the Family and its customers go to lưu trữ (restorable), as Xóa hồ sơ in the Family list, and the
// list stays open.
// Note (0.45.0): under each name, the Note of the Family's account in the Kho (as in the Kho's NOTE column; kho_note,
// readable while the Kho is locked), then the Family's own Ghi chú.
// Kéo thả (0.48.0): the grip ⋮⋮ on the left of a Family moves it within its list (mouse, finger, or ↑ ↓ on the grip);
// the order is saved for every device (orderFollowups in lookup.js) and kept until "Xếp theo ngày đến hạn".
// Đổi Family → Lấy từ Nháp trial (0.47.0): a ✓ account of Nháp trial (Bên tôi) becomes the new owner, with its Kho info
// and note.
import { familyDue, familyFollowups, familyOccupancy, familyRenewalNote, familyNamedAfter, familyNameForOwner, holdUntil, vnNow } from './domain.js';
import { showInviteMails } from './moves.js';
import { queueSheetSync } from './sheets.js';
import { trialStatus, trialMessage, trialOnChange, trialTouch, trialCheck, trialUnlock, trialSwitch, trialToKho, trialKhoOpen, trialKhoConfigured } from './trial-store.js';
import { TRIAL_SWITCH_DAYS, trialSwitchChoices, trialSwitchLabel, trialSwitchPick, trialLinkSwitched, trialKhoItem } from './trial.js';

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
// One line per Family on a computer: name, owner mail (copy), trial and customers, buttons; the grip in a list of two
// or more.
const GRIP = '<svg viewBox="0 0 10 16" aria-hidden="true" focusable="false"><g fill="currentColor"><circle cx="2" cy="2" r="1.6"/><circle cx="8" cy="2" r="1.6"/><circle cx="2" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="2" cy="14" r="1.6"/><circle cx="8" cy="14" r="1.6"/></g></svg>';
function row(ctx, item, group, movable = false) {
  const { state, escape, btn, copyButton } = ctx, f = item.family, id = `data-id="${f.id}"`;
  const people = familyOccupancy(state.members || [], f.id);
  const actions = btn('followup-delete', 'Xóa', 'danger tiny', `${id} title="Chuyển Family này và khách trong nhóm vào lưu trữ (khôi phục được)"`)
    + (group === 'held' ? btn('followup-unhold', 'Bỏ hold', 'secondary tiny', `data-hold="${item.hold.id}" title="Hiện lại Family này trong danh sách ngay"`) : '')
    + (group !== 'held' && group !== 'soon' && !item.hold ? btn('followup-hold', 'Hold', 'secondary tiny', `${id} title="Hold đến ${dmy(holdUntil(item.due))} (3 ngày sau hạn ${dmy(item.due)}), rồi hiện lại với tag Đã hold"`) : '')
    + btn('followup-switch', 'Đổi Family', 'secondary tiny', `${id} title="Đổi sang mail chủ mới, đặt ngày trial mới"`)
    + btn('followup-renew', 'Gia hạn', 'primary tiny', `${id} title="Gia hạn: ngày trial mới là thời gian bạn chọn"`);
  // Under its name, on one line: the Kho Note of its account (e.g. "trial 11h54"), then the Family's Ghi chú (e.g.
  // "FAM GH 22h28"); the whole of both shows on hover.
  const khoNote = String(f.kho_note || '').trim(), note = String(f.note || '').trim();
  const noteLine = [...new Set([khoNote, note].flatMap(text => text.split(/\r?\n| · /).map(x => x.trim()).filter(Boolean)))].join(' · ');
  const noteTitle = [khoNote && `Note trong Kho: ${khoNote}`, note && `Ghi chú Family: ${note}`].filter(Boolean).join('\n');
  const grip = movable ? `<button type="button" class="followup-grip" data-followup-grip="${f.id}" aria-label="Đổi thứ tự ${escape(f.name)}: kéo, hoặc bấm phím mũi tên lên, xuống" title="Kéo để đổi thứ tự">${GRIP}</button>` : '';
  return `<li class="followup-item${movable ? ' has-grip' : ''}" data-family="${f.id}">${grip}<div class="followup-title"><div class="followup-name-row"><a class="followup-name" href="#family/${f.id}">${escape(f.name)}</a>${tag(item, group, state.today)}</div>${noteLine ? `<p class="followup-note" title="${escape(noteTitle)}">${escape(noteLine)}</p>` : ''}</div>`
    + `<div class="followup-mail"><a class="followup-mail-link" href="#vault/${f.id}" title="Mở thông tin tài khoản trong Kho (mật khẩu, 2FA)">${escape(f.manager_email)}</a>${copyButton(f.manager_email, 'mail Family')}</div>`
    + `<p class="followup-meta">Trial ${dmy(f.trial_date)}${item.at ? ` lúc ${item.at.slice(11, 16)}` : ''} · ${people.label} khách</p>`
    + `<div class="followup-actions">${actions}</div></li>`;
}
function group(ctx, key, title, items, tone) {
  if (!items.length) return '';
  return `<details class="followup-group" data-followup-group="${key}"${openGroups.has(key) ? ' open' : ''}><summary>${title} <span class="badge ${tone}">${items.length}</span></summary><ul class="followup-list" data-followup-list="${key}">${items.map(i => row(ctx, i, key, items.length > 1)).join('')}</ul></details>`;
}
// Folded by default (one line with the counts); a click opens the list. Stays open while the page is open.
let cardOpen = false;
let cardCtx = null; // for Kéo thả, which starts outside followupAction
export function followupCard(ctx) {
  cardCtx = ctx;
  const lists = familyFollowups(ctx.state), main = lists.due;
  const placed = new Set(ctx.state.followup_order || []), arranged = [main, lists.late, lists.held, lists.soon].some(list => list.length > 1 && list.some(i => placed.has(i.family.id)));
  const counts = [[main.length, 'cần xử lý hôm nay', 'blue'], [lists.late.length, 'quá hạn', 'red'], [lists.held.length, 'đang hold', 'amber'], [lists.soon.length, 'sắp đến hạn', '']].filter(([n]) => n);
  if (!counts.length) return '<section class="card followup-card followup-none"><h2>Family cần xử lý</h2><span class="followup-hint">Hôm nay không có Family đến hạn.</span></section>';
  return `<details class="card followup-card" data-followup-card${cardOpen ? ' open' : ''}><summary class="followup-head"><span class="followup-head-text"><h2>Family cần xử lý</h2><span class="followup-chips">${counts.map(([n, text, tone]) => `<span class="badge ${tone}">${n} ${text}</span>`).join('')}</span></span><span class="followup-toggle" aria-hidden="true"></span></summary>`
    + `<div class="followup-body"><p class="followup-hint">Đến hạn sau 1 tháng kể từ ngày trial. Hold giữ đến 3 ngày sau ngày đến hạn. Kéo <span class="followup-grip-icon">${GRIP}</span> để đổi thứ tự.${arranged ? ' <button type="button" class="link-button followup-order-reset" data-action="followup-order-reset" title="Bỏ thứ tự đã kéo, xếp lại theo ngày đến hạn">Xếp theo ngày đến hạn</button>' : ''}</p>`
    + (main.length ? `<ul class="followup-list" data-followup-list="due">${main.map(i => row(ctx, i, 'due', main.length > 1)).join('')}</ul>` : '<p class="followup-empty">Hôm nay không có Family đến hạn.</p>')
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
  const mails = state.lookup_supported ? ctx.select('invite_count', 'Gen mail mời cho chủ mới', Object.fromEntries([0, 1, 2, 3, 4, 5].map(n => [n, n ? `${n} mail${n === count && customers ? ' (bằng số khách)' : ''}` : 'Không tạo'])), '0') : ''; // 0.62.0: Không tạo by default
  ctx.modal(`Đổi ${f.name}`, `<p>Mail chủ hiện tại: <strong>${escape(f.manager_email)}</strong><br><span class="subtext">Trial ${dmy(f.trial_date)}${due ? ` · đến hạn ${dmy(due)}` : ''}</span></p>`
    + '<div class="form-field followup-trial" data-followup-trial hidden></div>'
    + ctx.input('replacement_email', 'Mail chủ mới', 'email', '', true, 'maxlength="254" autocomplete="off" spellcheck="false"')
    + momentField(ctx, 'Thời gian đổi') + mails
    + `<p class="subtext" id="followup-switch-note">${escape(switchNote(ctx, f, null))}</p>`, async data => {
    const base = { at: data.at, invite_count: data.invite_count === undefined ? 0 : Number(data.invite_count), expected_manager_email: f.manager_email, expected_trial_date: f.trial_date };
    const waiting = result => result.waiting_customers ? ` ${result.waiting_customers} khách sẽ nhận link mới khi tra cứu Gmail.` : '';
    const renamed = result => result.name && result.name !== f.name ? `, tên Family thành ${result.name}` : '';
    // Nháp trial needs no Kho password (0.53.0); Đổi Family with a Kho still does (it writes Kho accounts and keeps the
    // old owner in Lưu trữ): the password typed in the box above opens it here.
    const configured = trialKhoConfigured();
    if (!configured && !['ready', 'locked'].includes(trialStatus())) throw Error(trialMessage() || 'Đang đọc Nháp trial, thử lại sau giây lát.');
    if (configured && !trialKhoOpen()) {
      const typed = document.querySelector('#followup-kho-password')?.value || '';
      if (!typed) { document.querySelector('#followup-kho-password')?.focus(); throw Error('Nhập mật khẩu Kho (ô ở trên) để lưu mail cũ vào Nháp trial → Lưu trữ, rồi bấm Đổi Family.'); }
      await trialUnlock(typed);
    }
    if (data.trial_pick) {
      const picked = trialSwitchPick(data.trial_pick);
      if (!picked) throw Error('Tài khoản Nháp trial vừa thay đổi hoặc Kho vừa khóa. Chọn lại tài khoản.');
      const result = await trialSwitch({ family_id: f.id, ...base, item: trialKhoItem(picked.row) });
      trialLinkSwitched(result.email, f.id, { flow: picked.flow, id: picked.row.id }); trialTouch(true); queueSheetSync();
      ctx.toast(`Đã đổi ${f.name} sang ${result.email} từ Nháp trial${renamed(result)}, ngày trial ${dmy(result.trial_date)}. Kho đã có mật khẩu, 2FA, mail khôi phục và Note của mail mới${result.note ? `; ghi chú Family: ${result.note.split('\n')[0]}` : ''}. Mail cũ ${f.manager_email} đã vào Nháp trial → Lưu trữ (giữ 45 ngày).${waiting(result)}`, 9000);
      if (result.invite_mails?.mails?.length) return { after: () => showInviteMails(ctx, result.invite_mails) };
      return;
    }
    // With a Kho, Đổi Family goes through it (0.51.0) so the old owner's account is kept in Nháp trial → Lưu trữ.
    const mail = String(data.replacement_email).trim().toLowerCase(), kho = configured;
    const result = kho ? await trialSwitch({ family_id: f.id, replacement_email: mail, ...base }) : await ctx.post(`families/${f.id}/switch`, { replacement_email: data.replacement_email, ...base });
    if (result.reused) trialLinkSwitched(mail, f.id);
    if (kho) { trialTouch(true); queueSheetSync(); }
    ctx.toast(`Đã đổi ${f.name} sang ${mail}${renamed(result)}, ngày trial ${dmy(result.trial_date)}.${kho ? ` Mail cũ ${f.manager_email} đã vào Nháp trial → Lưu trữ (giữ 45 ngày).` : ''}${waiting(result)}`, 8000);
    if (result.invite_mails?.mails?.length) return { after: () => showInviteMails(ctx, result.invite_mails) };
  }, 'Đổi Family');
  watchMoment(day => `Ngày trial mới của Family: ${dmy(day)}; lần đến hạn tiếp theo ${dmy(familyDue(day))}.`);
  watchTrialPick(ctx, f);
  // A Family named after its mail: the note shows the new name as the new mail is typed.
  const typed = modalField('replacement_email'), note = document.querySelector('#followup-switch-note');
  if (typed && note && familyNamedAfter(f.name, f.manager_email)) typed.addEventListener('input', () => { if (!typed.dataset.trialPick) note.textContent = switchNote(ctx, f, null, typed.value); });
}
// What Đổi Family does, under the fields: the name (follows the new mail when it was the old one), the customers, the
// Kho info (empty for a typed mail, the account's own for one from Nháp trial).
// Lưu trữ (0.51.0): with a Kho, the old owner's account is kept in Nháp trial → Lưu trữ for 45 days.
const keptNote = f => !trialKhoConfigured() ? '' : ` Mail cũ ${f.manager_email} cùng mật khẩu, 2FA, mail khôi phục và Note vào Nháp trial → Lưu trữ, giữ 45 ngày${trialKhoOpen() ? '' : ' (nhập mật khẩu Kho ở trên)'}.`;
function switchNote(ctx, f, row, typed = '') {
  const customers = (ctx.state.members || []).filter(m => m.family_id === f.id && m.membership_status !== 'invited').length;
  const guests = customers ? `${customers} khách; khách nhận link vào nhóm mới khi tra cứu Gmail` : '';
  const named = familyNamedAfter(f.name, f.manager_email), mail = String(row ? row.email : typed).trim().toLowerCase();
  const stay = (named ? `Tên Family đổi theo mail chủ mới${/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? ` thành «${familyNameForOwner(f.name, f.manager_email, mail)}»` : ''}${guests ? `; giữ nguyên ${guests}` : ''}.`
    : `Family giữ nguyên tên${guests ? ` và ${guests}` : ''}.`) + ' Link và mail mời của chủ cũ được bỏ.';
  if (!row) return `${stay} Trong Kho, Family hiện mail mới và ngày trial mới; mật khẩu, 2FA, mail khôi phục và Note để trống để bạn tự nhập.${keptNote(f)}`;
  const note = row.note.trim();
  return `${stay} Trong Kho, Family nhận mật khẩu, 2FA, mail khôi phục và Note của tài khoản này${note ? `; ghi chú «${note}» thành ghi chú Family` : ''}. Mail cũ cùng thông tin Kho và ghi chú cũ được giữ trong Family lưu trữ «${f.name} · Mail cũ».${keptNote(f)}`;
}

// ---------- Đổi Family: Lấy từ Nháp trial (0.47.0) ----------
// The ✓ accounts of Bên tôi in Nháp trial (trialSwitchChoices in trial.js), once the Kho is open: its password can be typed right
// here. Picking one fills Mail chủ mới (locked to it) and Thời gian đổi (the moment of ✓, editable); Đổi Family then
// also brings its password, 2FA, mail khôi phục, Note and Ghi chú (trialSwitch in vault.js). "Không lấy" puts back
// what was there. The list follows the Kho while the dialog is open (opened or locked here or elsewhere).
const modalField = name => document.querySelector(`#modal-fields [name="${name}"]`);
function trialPickHtml(ctx, f) {
  const { state, escape } = ctx, status = trialStatus(), title = '<label for="field-trial_pick">Lấy từ Nháp trial</label>';
  if (!trialKhoConfigured()) return ''; // no Kho: Đổi Family by typing only (picking writes Kho info)
  // The Kho closed: its password here (Đổi Family opens the Kho with it; Nháp trial opens with it too).
  const kho = trialKhoOpen() ? '' : '<label for="followup-kho-password">Mật khẩu Kho</label><div class="trial-unlock-row"><input id="followup-kho-password" type="password" maxlength="128" autocomplete="current-password" placeholder="Mật khẩu Kho" aria-describedby="followup-kho-help"><button type="button" class="secondary" data-followup-kho-open>Mở Kho</button></div>'
    + '<p class="subtext" id="followup-kho-help" role="status">Kho đang khóa: Đổi Family cần Kho để lưu mail cũ vào Nháp trial → Lưu trữ. Nhập mật khẩu ở đây (bấm Đổi Family là tự mở).</p>';
  if (status === 'ready') {
    const groups = trialSwitchChoices({ family: f, families: state.families || [], members: state.members || [], today: state.today });
    if (!groups.length) return `${title}<p class="subtext">Luồng Bên tôi chưa có tài khoản ✓ dùng được: cần ✓ trong ${TRIAL_SWITCH_DAYS} ngày gần đây và chưa là chủ Family có khách.</p>${kho}`;
    return `${title}<select id="field-trial_pick" name="trial_pick"><option value="">Không lấy, tự nhập mail chủ mới</option>`
      + groups.map(g => `<optgroup label="${escape(g.name)}">${g.rows.map(r => `<option value="${g.key}:${r.id}">${escape(trialSwitchLabel(r))}</option>`).join('')}</optgroup>`).join('')
      + `</select><p class="subtext">Tài khoản ✓ ở luồng Bên tôi trong ${TRIAL_SWITCH_DAYS} ngày gần đây, mới nhất trước. Chọn là tự điền mail chủ mới và giờ ✓.</p>${kho}`;
  }
  if (status === 'locked') return `<label>Lấy từ Nháp trial</label><p class="subtext">Nháp trial đang khóa: mở Kho (ô dưới) để chọn tài khoản ✓, hoặc tự nhập mail chủ mới.</p>${kho}`;
  if (status === 'failed') return `<label>Lấy từ Nháp trial</label><p class="subtext">Chưa mở được Nháp trial: ${escape(trialMessage() || 'lỗi kết nối.')} <button type="button" class="secondary tiny" data-followup-trial-retry>Thử lại</button></p>${kho}`;
  return `<label>Lấy từ Nháp trial</label><p class="subtext">Đang mở Nháp trial…</p>${kho}`;
}
function renderTrialPick(ctx, f, box) {
  if (!box.isConnected) return;
  const html = trialPickHtml(ctx, f); if (html === box.dataset.html) return;
  const picked = modalField('trial_pick')?.value || '', typed = box.querySelector('#followup-kho-password'), password = typed?.value || '', focused = !!typed && document.activeElement === typed;
  box.dataset.html = html; box.innerHTML = html; box.hidden = !html;
  const again = box.querySelector('#followup-kho-password'); if (again && password) again.value = password; if (again && focused) again.focus();
  const select = modalField('trial_pick');
  if (select && picked && [...select.options].some(o => o.value === picked)) select.value = picked;
  else applyPick(ctx, f, ''); // the account picked is gone (or the Kho locked): back to typing
}
function applyPick(ctx, f, value) {
  const mail = modalField('replacement_email'), at = modalField('at'), note = document.querySelector('#followup-switch-note'); if (!mail) return;
  const picked = value ? trialSwitchPick(value) : null, time = picked ? Date.parse(picked.row.status_at) : NaN, say = () => at.dispatchEvent(new Event('input', { bubbles: true }));
  if (picked) {
    if (!mail.dataset.trialPick) { mail.dataset.before = mail.value; if (at) at.dataset.before = at.value; }
    mail.value = picked.row.email.trim().toLowerCase(); mail.readOnly = true; mail.dataset.trialPick = value;
    const when = Number.isFinite(time) ? vnNow(new Date(time)) : '';
    if (at && when && when.slice(0, 10) <= ctx.state.today) { at.value = when; say(); }
  } else if (mail.dataset.trialPick) {
    mail.value = mail.dataset.before || ''; mail.readOnly = false; delete mail.dataset.trialPick;
    if (at?.dataset.before) { at.value = at.dataset.before; say(); }
  }
  if (note) note.textContent = switchNote(ctx, f, picked?.row || null, mail.value);
}
async function openKho(box) {
  const field = box.querySelector('#followup-kho-password'), button = box.querySelector('[data-followup-kho-open]'), help = box.querySelector('#followup-kho-help');
  if (!field || !button) return;
  if (!field.value) { field.focus(); return; }
  button.disabled = true; help.textContent = 'Đang mở Kho…'; help.classList.remove('vault-error');
  try { await trialUnlock(field.value); }
  catch (problem) { if (field.isConnected) { help.textContent = problem.message; help.classList.add('vault-error'); field.focus(); field.select(); } }
  finally { if (button.isConnected) button.disabled = false; }
}
export function watchTrialPick(ctx, f) {
  const box = document.querySelector('#modal-fields [data-followup-trial]'); if (!box) return;
  box.addEventListener('change', event => { if (event.target.name === 'trial_pick') applyPick(ctx, f, event.target.value); });
  box.addEventListener('click', event => {
    if (event.target.closest('[data-followup-kho-open]')) openKho(box);
    else if (event.target.closest('[data-followup-trial-retry]')) { trialTouch(true); renderTrialPick(ctx, f, box); }
  });
  // Enter in the Kho password opens the Kho (not Đổi Family).
  box.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.id === 'followup-kho-password') { event.preventDefault(); openKho(box); } });
  const note = () => { const n = document.querySelector('#followup-switch-note'), mail = modalField('replacement_email'); if (n && mail) n.textContent = switchNote(ctx, f, mail.dataset.trialPick ? trialSwitchPick(mail.dataset.trialPick)?.row || null : null, mail.value); };
  const stop = trialOnChange(event => { if (['checking', 'loading', 'ready', 'locked', 'remote', 'kho', 'failed'].includes(event)) { renderTrialPick(ctx, f, box); note(); } });
  document.querySelector('#modal')?.addEventListener('close', stop, { once: true });
  renderTrialPick(ctx, f, box);
  // The newest data: what other devices saved, or a Kho opened in another page or tab.
  trialTouch(true); trialCheck(true);
}
// Fix lỗi → Đã fix → Đổi sang Gmail chủ mới (0.62.0): the same Nháp trial list as Đổi Family.
export const trialPickBox = () => '<div class="form-field followup-trial" data-followup-trial hidden></div>';
// The picked account goes to the Kho first (as Đưa về Kho: a Family of its own with mật khẩu, 2FA, mail khôi phục,
// Note), so the mail change takes its Kho info and trial date like any prepared mail. done() then links its Nháp
// trial row to this Family. null when nothing was picked.
export async function issueTrialPrepare(f, data) {
  if (!data.trial_pick) return null;
  const picked = trialSwitchPick(data.trial_pick);
  if (!picked) throw Error('Tài khoản Nháp trial vừa thay đổi hoặc Kho vừa khóa. Chọn lại tài khoản.');
  if (!trialKhoOpen()) {
    const typed = document.querySelector('#followup-kho-password')?.value || '';
    if (!typed) { document.querySelector('#followup-kho-password')?.focus(); throw Error('Nhập mật khẩu Kho (ô ở trên) để lấy tài khoản từ Nháp trial.'); }
    await trialUnlock(typed);
  }
  const email = picked.row.email.trim().toLowerCase(), result = await trialToKho({ service: f.service, items: [trialKhoItem(picked.row)] });
  const entry = [...(result.created || []), ...(result.existing || [])].find(e => e.email === email);
  if (!entry) throw Error(result.invalid?.[0]?.error || `Chưa đưa được ${email} vào Kho.`);
  if (entry.archived) throw Error('Gmail này thuộc một Family đã lưu trữ. Khôi phục hoặc xóa hẳn Family đó trước.');
  document.dispatchEvent(new CustomEvent('family-vault-state', { detail: { unlocked: true } }));
  return { email, done: () => { trialLinkSwitched(email, f.id, { flow: picked.flow, id: picked.row.id }); trialTouch(true); queueSheetSync(); } };
}
// "lúc 10:13" when the current ngày trial was set by Gia hạn / Đổi Family (for the Family page).
export function trialTime(state, family) {
  const last = (state.family_followups || []).filter(r => r.family_id === family.id && (r.action === 'renew' || r.action === 'switch')).sort((a, b) => b.id - a.id)[0];
  return last && family.trial_date && last.acted_at.slice(0, 10) === family.trial_date ? last.acted_at.slice(11, 16) : '';
}
// Returns after handling every followup-* button.
export async function followupAction(ctx, action, button) {
  const { state } = ctx, f = (state.families || []).find(x => x.id === Number(button.dataset.id));
  if (action === 'followup-order-reset') {
    const ids = [...document.querySelectorAll('[data-followup-card] .followup-item')].map(li => Number(li.dataset.family));
    if (ids.length) await saveOrder(ctx, ids, { reset: true });
    return;
  }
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

// ---------- Kéo thả (0.48.0) ----------
// Pointer events, so a mouse and a finger both work: the grip does not scroll the page (touch-action: none), the row
// follows the pointer and the others make room as it passes their middle; near the top or bottom of the screen the
// page scrolls along. Dropped in a new place, the list's order is saved (the 10-second refresh waits meanwhile:
// .followup-busy). On the grip, ↑ and ↓ move the Family one place.
let drag = null;
const listIds = list => [...list.children].filter(li => li.matches('.followup-item')).map(li => Number(li.dataset.family));
async function saveOrder(ctx, ids, { reset = false, focus = 0 } = {}) {
  const state = ctx.state, old = state.followup_order || [], card = document.querySelector('[data-followup-card]');
  // Shown at once (a redraw meanwhile keeps it), then saved for every device.
  state.followup_order = reset ? [] : [...ids, ...old.filter(id => !ids.includes(id))];
  card?.classList.add('followup-busy');
  try { await ctx.patch('family-followups/order', { order: ids, reset }); ctx.toast(reset ? 'Đã xếp lại theo ngày đến hạn.' : 'Đã lưu thứ tự.', 1800); }
  catch (error) { ctx.toast(error.message, 5000); }
  finally {
    document.querySelector('[data-followup-card]')?.classList.remove('followup-busy');
    await ctx.refresh();
    if (focus) document.querySelector(`[data-followup-grip="${focus}"]`)?.focus();
  }
}
function dragFrame() {
  if (!drag) return;
  if (!drag.item.isConnected) { dragStop(); return; } // redrawn meanwhile: nothing to save
  const edge = 70, y = drag.y, speed = y < edge ? -Math.ceil((edge - y) / 5) : y > innerHeight - edge ? Math.ceil((y - innerHeight + edge) / 5) : 0;
  if (speed) scrollBy(0, speed);
  const { item, list } = drag, top = y - drag.grab, middle = top + item.offsetHeight / 2;
  for (let step = 0; step < 50; step++) {
    const before = item.previousElementSibling, after = item.nextElementSibling;
    const mid = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
    if (before && middle < mid(before)) list.insertBefore(item, before);
    else if (after && middle > mid(after)) list.insertBefore(item, after.nextElementSibling);
    else break;
  }
  drag.shift = top - (item.getBoundingClientRect().top - drag.shift);
  item.style.transform = `translateY(${drag.shift}px)`;
  drag.frame = requestAnimationFrame(dragFrame);
}
function dragStop() {
  const d = drag; if (!d) return null;
  drag = null; cancelAnimationFrame(d.frame);
  d.item.style.transform = ''; d.item.classList.remove('is-dragging'); document.documentElement.classList.remove('followup-dragging');
  try { d.grip.releasePointerCapture(d.pointer); } catch { /* released already */ }
  return d;
}
async function dragEnd(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const d = dragStop(), after = listIds(d.list);
  if (event.type === 'pointercancel' || after.join() === d.before.join()) {
    if (event.type === 'pointercancel' && after.join() !== d.before.join()) await d.ctx.refresh(); // put it back
    document.querySelector('[data-followup-card]')?.classList.remove('followup-busy');
    return;
  }
  await saveOrder(d.ctx, after);
}
document.addEventListener('pointerdown', event => {
  const grip = event.target.closest?.('[data-followup-grip]');
  if (!grip || drag || !cardCtx || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const item = grip.closest('.followup-item'), list = item?.parentElement, card = grip.closest('[data-followup-card]');
  if (!item || !list || card?.classList.contains('followup-busy')) return;
  event.preventDefault();
  drag = { ctx: cardCtx, grip, item, list, pointer: event.pointerId, y: event.clientY, grab: event.clientY - item.getBoundingClientRect().top, shift: 0, before: listIds(list), frame: 0 };
  try { grip.setPointerCapture(event.pointerId); } catch { /* the window still gets the moves */ }
  card?.classList.add('followup-busy'); item.classList.add('is-dragging'); document.documentElement.classList.add('followup-dragging');
  drag.frame = requestAnimationFrame(dragFrame);
});
document.addEventListener('pointermove', event => { if (drag && event.pointerId === drag.pointer) { drag.y = event.clientY; event.preventDefault(); } }, { passive: false });
document.addEventListener('pointerup', dragEnd);
document.addEventListener('pointercancel', dragEnd);
document.addEventListener('keydown', event => {
  const grip = event.target.closest?.('[data-followup-grip]');
  if (!grip || drag || !cardCtx || !['ArrowUp', 'ArrowDown'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const item = grip.closest('.followup-item'), list = item?.parentElement, other = event.key === 'ArrowUp' ? item?.previousElementSibling : item?.nextElementSibling;
  if (!item || !other || grip.closest('[data-followup-card]')?.classList.contains('followup-busy')) return;
  list.insertBefore(item, event.key === 'ArrowUp' ? other : other.nextElementSibling); grip.focus();
  saveOrder(cardCtx, listIds(list), { focus: Number(item.dataset.family) });
});

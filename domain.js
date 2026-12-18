export function today(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = kind => parts.find(p => p.type === kind).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function expiry(value, current = today()) {
  if (!value) return { expiry_status: 'unknown', days_left: null };
  const days = Math.round((Date.parse(value) - Date.parse(current)) / 86400000);
  return { expiry_status: days < 0 ? 'expired' : days <= 2 ? 'due_soon' : 'active', days_left: days };
}
// Bảo lưu hạn (0.70.0): a frozen customer keeps the days left on the day of the freeze (frozen_at). The stored end
// date stays as it was; the page sees it moved on every day (today + days kept), so the days left never go down.
const dayMs=86400000,utc=value=>Date.parse(value+'T00:00:00Z');
export const daysBetween=(from,to)=>Math.round((utc(to)-utc(from))/dayMs);
export const addDays=(value,days)=>new Date(utc(value)+days*dayMs).toISOString().slice(0,10);
export function frozenView(m,current=today()){
  if(!m.frozen_at||!m.expires_at)return {...m,...expiry(m.expires_at,current)};
  const kept=Math.max(0,daysBetween(m.frozen_at,m.expires_at));
  return {...m,frozen_expires_at:m.expires_at,expires_at:addDays(current,kept),expiry_status:'active',days_left:kept,frozen_days:kept};
}
// The new end date when the freeze ends on `resume` (normally today): the days kept count from there.
export const unfreezeExpiry=(m,resume=today())=>addDays(resume,Math.max(0,daysBetween(m.frozen_at,m.expires_at)));
export const services = ['google_one', 'google_ai', 'youtube', 'other'];
export const familyStatusLabels = { active:'Đang hoạt động', checking:'Đang kiểm tra', scanned:'Bị quét', disabled:'Bị vô hiệu hoá' };
// Google family invitations expire two weeks after they are sent.
export function inviteExpiry(sentOn) {
  if (typeof sentOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(sentOn)) return '';
  const date = new Date(sentOn + 'T00:00:00Z'); if (!Number.isFinite(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + 14); return date.toISOString().slice(0, 10);
}
export function isPendingPayment(member) {
  return !['paid','declined'].includes(member.renewal_status) && (['awaiting_payment','partial'].includes(member.renewal_status) || member.expiry_status==='expired');
}
export function renewalReceiptDate(member,status,current=today()) {
  if(!['paid','partial'].includes(status))return '';
  return status===member.renewal_status&&member.renewal_paid_at?member.renewal_paid_at:current;
}
export function sortCustomers(members) {
  return [...members].sort((a,b)=>(a.expires_at||'9999-99-99').localeCompare(b.expires_at||'9999-99-99') || a.id-b.id);
}
// Chuyển Family: the Families whose mail chủ or name contains what was typed (accents and case ignored), and the one
// picked by itself: the mail typed in full, a mail whose part before @ was typed in full, or the only Family that fits.
// The customer's own Family is listed but never picked. count = how many other Families fit.
export function transferFamilyMatches(families, query, source) {
  const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase().trim();
  const q = fold(query), matches = q ? families.filter(f => fold(`${f.manager_email} ${f.name}`).includes(q)) : families, others = matches.filter(f => f.id !== source), mail = f => fold(f.manager_email);
  const pick = q ? others.find(f => mail(f) === q) || others.find(f => mail(f).split('@')[0] === q) || (others.length === 1 ? others[0] : null) : null;
  return { matches, pick, count: others.length };
}
export function familyOccupancy(members, familyId) {
  const rows=familyId===undefined?members:members.filter(member=>member.family_id===familyId);
  const pending=rows.filter(member=>member.membership_status==='invited').length;
  const occupied=rows.length-pending;
  return {occupied,pending,capacity:5,label:`${occupied}/5${pending?` (${pending} chưa vào)`:''}`};
}
export function sortFamilies(families, members, filter='') {
  const counts=new Map();for(const m of members)if(m.membership_status!=='invited')counts.set(m.family_id,(counts.get(m.family_id)||0)+1);
  const rows=families.filter(f=>filter!=='spare'||(counts.get(f.id)||0)<5);
  return [...rows].sort(filter==='name'?(a,b)=>b.name.localeCompare(a.name,'vi',{numeric:true})||b.id-a.id:(a,b)=>(a.trial_date||'9999-99-99').localeCompare(b.trial_date||'9999-99-99')||b.id-a.id);
}
// Family cần xử lý: a Family's trial (or paid month) ends one calendar month after its ngày trial.
export function familyDue(trialDate) {
  try { return trialDate ? renewalDates(trialDate, trialDate, 1).expires_at : ''; } catch { return ''; }
}
// Ghi chú of a Family after Gia hạn: "Đã gia hạn lúc 10h30 ngày 04/12/2026" on the first line. It replaces the
// line of the previous renewal (and a hand-written one such as "FAM GH 14h57"); the rest of the note stays.
export function familyRenewalNote(note, at) {
  const line = `Đã gia hạn lúc ${at.slice(11, 13)}h${at.slice(14, 16)} ngày ${at.slice(8, 10)}/${at.slice(5, 7)}/${at.slice(0, 4)}`;
  const rest = String(note || '').split(/\r?\n/).filter(text => !/^\s*(đã gia hạn lúc\b|(fam\s+)?gh\s+\d{1,2}\s*[h:]\s*\d{2}\b)/iu.test(text)).join('\n').trim();
  return (rest ? `${line}\n${rest}` : line).slice(0, 1000);
}
// Đổi mail chủ with a prepared mail (0.47.0): that mail's own note (its Nháp trial Ghi chú, e.g. "trial 21h07") goes
// first; the old owner's time lines (trial 11h54, FAM GH 22h28, Đã gia hạn lúc …) and lines it repeats leave, the other
// lines stay. No note of its own: the Family's note stays as it is.
const OWNER_TIME = /^\s*(đã gia hạn lúc\b|(fam\s+)?(gh|trial)\s+\d{1,2}\s*[h:]\s*\d{2}\b)/iu;
export function familyOwnerNote(note, incoming) {
  const lines = text => String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const first = lines(incoming); if (!first.length) return String(note || '');
  const seen = new Set(first.map(line => line.toLowerCase()));
  return [...first, ...lines(note).filter(line => !OWNER_TIME.test(line) && !seen.has(line.toLowerCase()))].join('\n').slice(0, 1000);
}
// Đổi mail chủ (0.47.1): a Family named after its owner Gmail ("abc@gmail.com", "Family abc@gmail.com") takes the new
// Gmail in its name; any other name stays as it is. Only the whole address counts ("xabc@gmail.com" is another mail).
const lowerAscii = text => String(text || '').trim().replace(/[A-Z]/g, c => c.toLowerCase());
function mailSpots(name, mail) {
  const text = lowerAscii(name), spots = []; if (!mail) return spots;
  for (let at = text.indexOf(mail); at >= 0; at = text.indexOf(mail, at + 1))
    if (!/[a-z0-9._%+-]/.test(text[at - 1] || '') && !/[a-z0-9.-]/.test(text[at + mail.length] || '')) spots.push(at);
  return spots;
}
export const familyNamedAfter = (name, email) => mailSpots(String(name || '').trim(), lowerAscii(email)).length > 0;
export function familyNameForOwner(name, oldEmail, newEmail) {
  const text = String(name || '').trim(), old = lowerAscii(oldEmail), next = lowerAscii(newEmail), spots = old && next && old !== next ? mailSpots(text, old) : [];
  if (!spots.length) return String(name || '');
  let out = '', from = 0; for (const at of spots) if (at >= from) { out += text.slice(from, at) + next; from = at + old.length; }
  return (out + text.slice(from)).slice(0, 200);
}
// Vietnam time now, as a datetime-local field writes it ("2026-12-04T10:13").
export function vnNow(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// A Hold lasts until 3 days after the due date, whatever day it was pressed: trial 02/11 → due 02/12 → back on 05/12
// (0.42.1; holds made before counted from the day of the click and are read by this rule too).
export function holdUntil(due) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due || '')) return '';
  const day = new Date(due + 'T00:00:00Z'); day.setUTCDate(day.getUTCDate() + 3); return day.toISOString().slice(0, 10);
}
// Family cần xử lý, by group. due: today's list (due today, or back from a Hold); late: due earlier and never
// handled; held: on hold until holdUntil(due); soon: due within 3 days. A Hold counts only for the due date it was made for.
export function familyFollowups(state) {
  const current = state.today, rows = state.family_followups || [], out = { due: [], late: [], held: [], soon: [] };
  const gap = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
  for (const family of state.families || []) {
    const due = familyDue(family.trial_date); if (!due) continue;
    const own = rows.filter(r => r.family_id === family.id);
    const hold = own.find(r => r.action === 'hold' && r.due_on === due) || null;
    // The time of the Gia hạn / Đổi Family that set the current ngày trial.
    const last = own.filter(r => r.action === 'renew' || r.action === 'switch').sort((a, b) => b.id - a.id)[0];
    const item = { family, due, hold, until: hold ? holdUntil(due) : '', at: last && last.acted_at.slice(0, 10) === family.trial_date ? last.acted_at : '' };
    if (due > current) { if (gap(current, due) <= 3) out.soon.push(item); }
    else if (hold && item.until > current) out.held.push(item);
    else if (hold || due === current) out.due.push(item);
    else out.late.push(item);
  }
  const byName = (a, b) => a.family.name.localeCompare(b.family.name, 'vi', { numeric: true });
  // The shop's own order first (Kéo thả, 0.48.0; state.followup_order, the last arranged first), then oldest due date
  // first (01/11, then 02/11, then 03/11), then by name.
  const rank = new Map((state.followup_order || []).map((id, index) => [id, index])), place = item => rank.get(item.family.id) ?? Infinity;
  const mine = order => (a, b) => (place(a) - place(b)) || order(a, b); // two without a place: NaN, so the date decides
  const oldest = (a, b) => a.due.localeCompare(b.due) || byName(a, b);
  out.due.sort(mine(oldest));
  out.late.sort(mine(oldest));
  out.held.sort(mine((a, b) => a.until.localeCompare(b.until) || byName(a, b)));
  out.soon.sort(mine(oldest));
  return out;
}
export function purchaseExpiry(purchaseDate, months) {
  return renewalDates(purchaseDate,purchaseDate,months).expires_at;
}
// Calendar days elapsed at the report date; the first day is day zero.
export function trialUsageDays(trialDate, reportedOn) {
  if (![trialDate,reportedOn].every(value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value)) return null;
  const days=Math.round((Date.parse(reportedOn)-Date.parse(trialDate))/86400000);
  return days>=0?days:null;
}
// Add calendar months, clamping to the last valid day instead of overflowing February.
export function renewalDates(previousExpiry, purchaseDate, months) {
  if (!Number.isInteger(Number(months)) || Number(months) < 1 || Number(months) > 120) throw new Error('Chọn gói gia hạn từ 1 đến 120 tháng.');
  if (!previousExpiry) throw new Error('Khách chưa có ngày hết hạn. Bổ sung hạn hiện tại trước khi gia hạn.');
  for (const value of [purchaseDate, previousExpiry]) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value) throw new Error('Ngày nhận tiền hoặc ngày hết hạn không hợp lệ.');
  }
  const base = previousExpiry;
  const target = new Date(base + 'T00:00:00Z'); const day = target.getUTCDate();
  target.setUTCDate(1); target.setUTCMonth(target.getUTCMonth() + Number(months));
  const last = new Date(target); last.setUTCMonth(last.getUTCMonth() + 1, 0);
  target.setUTCDate(Math.min(day,last.getUTCDate()));
  const expires = target.toISOString().slice(0,10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw new Error('Ngày hết hạn vượt phạm vi hỗ trợ.');
  return { purchase_date: base, base_date: base, expires_at: expires };
}

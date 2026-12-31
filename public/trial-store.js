// Nháp trial in the Kho (0.38.0). Flows, sheets, daily statistics and Mail trial lưu trữ used to live in one browser
// (localStorage), so the phone saw nothing the computer did. They now live on the server inside the Kho, encrypted
// with the Kho key: every device that opens the Kho (the Kho tài khoản password) sees the same data.
//
// The data is a few JSON documents: "flows" ({flows: names}), "archive" ({rows}) and "flow:<key>" ({rows}). This
// module keeps them in memory while the Kho is open, so reads stay instant. A change is saved in the background
// (changes made together go in one save, written all or nothing), and a save that crosses one from another device
// is merged row by row and field by field instead of overwriting it.
// The first time a browser opens it, what that browser kept itself is added once (a Gmail already there is skipped)
// and then removed from the browser.
// Since 0.53.0 Nháp trial has a key of its own (see trialKey in vault.js). 0.55.0: it opens with the Kho password again
// (a Nháp trial session of hour, given with the Kho's); a flow with «Không khoá luồng» keeps that session going
// while it is on screen (trialKeep), every other flow locks with the Kho. Đưa về Kho and Đổi Family need the Kho open.
export const TRIAL_LEGACY = 'fam-trial-v1';
export const TRIAL_DOC_MAX = 4 * 1024 * 1024;
export const TRIAL_MAX_EXTRAS = 6, TRIAL_NOTE_MAX = 500, TRIAL_ARCHIVE_MAX = 5000;
export const trialFlowDoc = key => 'flow:' + key;
const DOC_NAME = /^(flows|archive|log|log-old|reports|flow:[a-z][a-z0-9]{1,23})$/, CUSTOM_KEY = /^c[a-z0-9]{6,20}$/, BUILT_IN = ['mine', 'others', 'kept'];
const LOCKED_TEXT = 'Nháp trial đã khóa. Nhập mật khẩu Kho để mở.';
const PULL_EVERY = 15000, RETRY_AFTER = 8000, BATCH_BYTES = 6 * 1024 * 1024, BATCH_DOCS = 30;

// ---------- Rows ----------
// One account of a sheet, cleaned as the sheets were always read (anything else in a row is dropped).
// family_id and kho_at (0.39.0): the account went to the Kho with Đưa về Kho, as that Family.
export function trialRow(r) {
  if (!r || typeof r.email !== 'string' || !Number.isSafeInteger(r.id)) return null;
  const status = ['done', 'error'].includes(r.status) ? r.status : '';
  return { id: r.id, email: r.email, password: String(r.password ?? ''), recovery: String(r.recovery ?? ''), secret: String(r.secret ?? ''),
    extras: Array.isArray(r.extras) ? r.extras.map(String).slice(0, TRIAL_MAX_EXTRAS) : [], status, status_at: status && typeof r.status_at === 'string' ? r.status_at : '',
    note: String(r.note ?? '').slice(0, TRIAL_NOTE_MAX), hidden: !!status && r.hidden === true,
    ...(Number.isSafeInteger(r.family_id) && r.family_id > 0 ? { family_id: r.family_id, kho_at: typeof r.kho_at === 'string' ? r.kho_at : '' } : {}),
    ...(typeof r.kept_at === 'string' && r.kept_at ? { kept_at: r.kept_at } : {}), // kept_at: since when in Lưu trữ (0.51.0)
    ...(typeof r.restored_at === 'string' && r.restored_at ? { restored_at: r.restored_at } : {}), // restored_at: Khôi phục in Lưu trữ (0.53.1)
    ...(typeof r.mark_at === 'string' && r.mark_at ? { mark_at: r.mark_at } : {}),
    ...(typeof r.mark_at === 'string' && r.mark_at && typeof r.mark_label === 'string' && r.mark_label.trim() ? { mark_label: r.mark_label.trim().slice(0, 80) } : {}), // mark_label: the Mốc's own name (0.71.0)
    ...(r.forever === true ? { forever: true } : {}) }; // forever: Không hết hạn in Lưu trữ (0.59.0) // mark_at: Mốc «Đã làm đến đây» under this row (0.56.0)
}
export const trialRows = list => Array.isArray(list) ? list.map(trialRow).filter(Boolean) : [];
export const trialArchiveRows = list => Array.isArray(list) ? list.filter(r => r && typeof r.email === 'string' && Number.isSafeInteger(r.aid) && typeof r.flow === 'string') : [];

// ---------- Merging what two devices did (pure) ----------
const ROW_FIELDS = ['email', 'password', 'recovery', 'secret', 'extras', 'status', 'status_at', 'note', 'hidden', 'family_id', 'kho_at', 'kept_at', 'restored_at', 'mark_at', 'mark_label', 'forever'];
const ARCHIVE_FIELDS = ['flow', 'flow_name', 'archived_at', 'email', 'password', 'recovery', 'secret', 'extras', 'status', 'status_at', 'note', 'family_id', 'kho_at'];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const unchanged = (a, b, fields) => fields.every(f => same(a[f], b[f]));
const mail = r => String(r?.email ?? '').toLowerCase();
function mergeItem(b, l, r, fields) {
  if (unchanged(l, b, fields)) return r;
  if (unchanged(r, b, fields)) return l;
  const out = { ...r };
  for (const f of fields) if (!same(l[f], b[f])) out[f] = l[f];
  return out;
}
// Three-way merge of a list keyed by id (sheet rows) or aid (Mail trial lưu trữ); base is what both devices started
// from. Additions, removals and edits of each side are kept; when both edited one account, the fields this device
// changed win. An account removed on one side but edited on the other stays (nothing is lost). Two accounts added
// with the same key are both kept (this device's gets a new key); one Gmail added on both sides is kept once.
export function trialMergeList(base, local, remote, key = 'id', fields = ROW_FIELDS) {
  const valid = list => (Array.isArray(list) ? list : []).filter(r => r && Number.isSafeInteger(r[key]));
  base = valid(base); local = valid(local); remote = valid(remote);
  const B = new Map(base.map(r => [r[key], r])), L = new Map(local.map(r => [r[key], r])), R = new Map(remote.map(r => [r[key], r]));
  // Order: the accounts both had, then what the other device added (it saved first), then what this one added.
  const out = [], mine = [], rekey = [], added = new Set(), taken = new Set();
  for (const l of local) {
    const k = l[key], b = B.get(k), r = R.get(k);
    if (b) { if (r) { out.push(mergeItem(b, l, r, fields)); taken.add(k); } else if (!unchanged(l, b, fields)) out.push(l); continue; }
    if (!r) { mine.push(l); added.add(l); continue; }
    if (key === 'id' && mail(l) === mail(r)) { out.push({ ...r, ...l }); taken.add(k); continue; }
    const copy = { ...l }; mine.push(copy); rekey.push(copy); added.add(copy);
  }
  for (const r of remote) {
    if (taken.has(r[key])) continue;
    const b = B.get(r[key]);
    if (!b || !unchanged(r, b, fields)) out.push(r);
  }
  out.push(...mine);
  let next = Math.max(0, ...B.keys(), ...L.keys(), ...R.keys()) + 1;
  for (const item of rekey) item[key] = next++;
  if (key !== 'id') return out;
  // The same Gmail added here and on the other device is one account: keep the other one, with this side's ✓/✗ and
  // note when it has none.
  const owners = new Map(), drop = new Set();
  out.forEach((r, i) => { if (!added.has(r) && !owners.has(mail(r))) owners.set(mail(r), i); });
  out.forEach((r, i) => {
    if (!added.has(r)) return;
    const j = owners.get(mail(r)); if (j === undefined) { owners.set(mail(r), i); return; }
    const kept = out[j], extra = {};
    if (!kept.status && r.status) Object.assign(extra, { status: r.status, status_at: r.status_at });
    if (!kept.note && r.note) extra.note = r.note;
    if (Object.keys(extra).length) out[j] = { ...kept, ...extra };
    drop.add(i);
  });
  return out.filter((_, i) => !drop.has(i));
}
// Flow names: an entry changed on one side takes that side's value; changed on both, this device's.
export function trialMergeNames(base, local, remote) {
  const own = (map, k) => map && typeof map === 'object' && Object.hasOwn(map, k) ? map[k] : undefined, out = {};
  for (const k of new Set([...Object.keys(local || {}), ...Object.keys(remote || {}), ...Object.keys(base || {})])) {
    const b = own(base, k), l = own(local, k), r = own(remote, k);
    if (l === undefined && r === undefined) continue;
    if (l === undefined) { if (b === undefined || !same(r, b)) out[k] = r; continue; }
    if (r === undefined) { if (b === undefined || !same(l, b)) out[k] = l; continue; }
    out[k] = same(l, b) ? r : same(r, b) ? l : { ...r, ...l };
  }
  return out;
}
// ---------- Log (0.53.0) ----------
// Every change made in Nháp trial, with the data as it was: "log" holds the newest TRIAL_LOG_RECENT entries (saved
// with each change, so it stays small), older ones move to "log-old" in one go (TRIAL_LOG_MAX entries at most).
export const TRIAL_LOG = 'log', TRIAL_LOG_OLD = 'log-old', TRIAL_LOG_RECENT = 60, TRIAL_LOG_MAX = 3000, TRIAL_LOG_CHARS = 3e6;
const LOG_FIELDS = ['email', 'password', 'recovery', 'secret', 'extras', 'status', 'note', 'hidden', 'family_id', 'restored_at', 'mark_at', 'mark_label', 'forever'];
// Two versions of a sheet (rows by id): accounts added, removed (whole, as they were), and changed (as they were, with
// the fields that changed and their new values). Order alone is not a change.
export function trialLogDiff(before, after) {
  const B = new Map(trialRows(before).map(r => [r.id, r])), A = new Map(trialRows(after).map(r => [r.id, r])), added = [], removed = [], changed = [];
  for (const [id, r] of A) {
    const b = B.get(id); if (!b) { added.push(r); continue; }
    const fields = LOG_FIELDS.filter(f => !same(b[f], r[f]));
    if (fields.length) changed.push({ before: b, after: Object.fromEntries(fields.map(f => [f, r[f] ?? null])) });
  }
  for (const [id, r] of B) if (!A.has(id)) removed.push(r);
  return { added, removed, changed };
}
// Entries of two devices: each side's new ones are kept; one moved away (to log-old) or dropped on either side stays out.
export function trialMergeLog(base, local, remote) {
  const ids = list => new Set((Array.isArray(list) ? list : []).map(e => e?.id)), B = ids(base), L = ids(local), R = ids(remote), out = new Map();
  for (const e of [...(Array.isArray(remote) ? remote : []), ...(Array.isArray(local) ? local : [])]) {
    if (!e || !Number.isSafeInteger(e.id) || out.has(e.id) || (B.has(e.id) && (!L.has(e.id) || !R.has(e.id)))) continue;
    out.set(e.id, e);
  }
  return [...out.values()].sort((a, b) => a.id - b.id);
}
// Lịch sử báo cáo (0.78.0): the reports downloaded in Tìm kiếm nâng cao, {entries: [{id, at, name, text}]}, merged like the Log.
export const TRIAL_REPORTS = 'reports', TRIAL_REPORTS_MAX = 100, TRIAL_REPORTS_CHARS = 1e6;
export function trialReportAdd(entries, entry) {
  const list = [...(Array.isArray(entries) ? entries : []), entry].slice(-TRIAL_REPORTS_MAX);
  let size = JSON.stringify(list).length; while (list.length > 1 && size > TRIAL_REPORTS_CHARS) size -= JSON.stringify(list.shift()).length + 1;
  return list;
}
// One document: null when it is gone. A flow removed on one side stays removed (its accounts went to Mail trial lưu trữ).
export function trialMergeDoc(name, base, local, remote) {
  if (base && (!local || !remote)) return null;
  if (!local || !remote) return local || remote || null;
  if (name === TRIAL_LOG || name === TRIAL_LOG_OLD || name === TRIAL_REPORTS) return { ...remote, ...local, entries: trialMergeLog(base?.entries, local.entries, remote.entries) };
  if (name === 'flows') return { ...remote, ...local, flows: trialMergeNames(base?.flows, local.flows, remote.flows) };
  return { ...remote, ...local, rows: name === 'archive' ? trialMergeList(base?.rows, local.rows, remote.rows, 'aid', ARCHIVE_FIELDS) : trialMergeList(base?.rows, local.rows, remote.rows) };
}

// ---------- What a browser kept itself before 0.38.0 ----------
export function trialLegacy(storage) {
  const out = { names: {}, archive: [], flows: {}, keys: [] };
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i); if (!key?.startsWith(TRIAL_LEGACY + ':')) continue;
    const part = key.slice(TRIAL_LEGACY.length + 1); let data = null;
    try { data = JSON.parse(storage.getItem(key) || 'null'); } catch { /* unreadable: nothing to bring */ }
    if (part === 'flows') { if (data && typeof data === 'object' && !Array.isArray(data)) out.names = data; }
    else if (part === 'archive') out.archive = trialArchiveRows(data?.rows);
    else if (/^[a-z][a-z0-9]{1,23}$/.test(part)) out.flows[part] = trialRows(data?.rows);
    else continue;
    out.keys.push(key);
  }
  return out;
}
export const trialLegacyCount = legacy => Object.values(legacy.flows).reduce((n, rows) => n + rows.length, 0) + legacy.archive.length;
// Adds a browser's own data to what the Kho has: names it lacks, flows it lacks (a flow of the same name is the same
// flow), accounts whose Gmail the flow does not have yet, and archived accounts not archived there already.
// Returns only the documents that change.
export function trialAdoptLegacy(current, legacy) {
  const changes = {}, get = name => changes[name] ?? current[name] ?? null, map = {};
  const flowsDoc = get('flows') || { flows: {} }, names = { ...(flowsDoc.flows || {}) }, title = f => String(f?.name ?? '').trim().toLowerCase();
  let renamed = false, rows = 0, archived = 0;
  for (const [key, entry] of Object.entries(legacy.names || {})) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (BUILT_IN.includes(key)) { if (!Object.hasOwn(names, key)) { names[key] = entry; renamed = true; } continue; }
    if (!CUSTOM_KEY.test(key) || entry.custom !== true || !title(entry)) continue;
    if (Object.hasOwn(names, key)) { map[key] = key; continue; }
    const twin = Object.entries(names).find(([, f]) => f?.custom === true && title(f) === title(entry));
    if (twin) { map[key] = twin[0]; continue; }
    names[key] = entry; map[key] = key; renamed = true;
  }
  if (renamed) changes.flows = { ...flowsDoc, flows: names };
  for (const [key, list] of Object.entries(legacy.flows || {})) {
    if (!list.length) continue;
    const target = map[key] || (BUILT_IN.includes(key) || Object.hasOwn(names, key) ? key : 'mine'), doc = get(trialFlowDoc(target)) || { rows: [] };
    const merged = trialRows(doc.rows), have = new Set(merged.map(mail));
    let next = Math.max(0, ...merged.map(r => r.id)) + 1, added = 0;
    for (const r of list) { if (have.has(mail(r))) continue; merged.push({ ...r, id: next++ }); have.add(mail(r)); added++; }
    if (added) { changes[trialFlowDoc(target)] = { ...doc, rows: merged }; rows += added; }
  }
  if (legacy.archive?.length) {
    const doc = get('archive') || { rows: [] }, merged = trialArchiveRows(doc.rows), id = r => [mail(r), r.archived_at, r.flow].join('|'), seen = new Set(merged.map(id));
    let next = Math.max(0, ...merged.map(r => r.aid)) + 1;
    for (const r of legacy.archive) { const entry = { ...r, flow: map[r.flow] || r.flow }; if (seen.has(id(entry))) continue; merged.push({ ...entry, aid: next++ }); seen.add(id(entry)); archived++; }
    if (archived) changes.archive = { ...doc, rows: merged.slice(-TRIAL_ARCHIVE_MAX) };
  }
  return { changes, rows, archived };
}

// ---------- The documents of this page ----------
// status: idle (not asked yet), checking, loading, ready, locked (only before the one-time move to its own key), failed.
// The Kho itself (for Đưa về Kho, Đổi Family): khoConfigured, and expires while it is open; a change emits 'kho'.
// Nháp trial's own session (0.55.0): passExpires, hour from the Kho password, kept going on a «Không khoá luồng» flow.
let passExpires = 0, passTimer = 0, khoConfigured = false, status = 'idle', message = '', docs = new Map(), work = new Map(), dirty = new Set(), inFlight = false, adopting = null;
let expires = 0, offset = 0, lastPull = 0, conflicts = 0, saveTimer = 0, retryTimer = 0, expireTimer = 0, opening = null, queue = Promise.resolve();
const listeners = new Set(), browser = typeof window !== 'undefined';
const channel = browser && typeof BroadcastChannel === 'function' ? new BroadcastChannel('fam-trial') : null;
const run = operation => (queue = queue.catch(() => {}).then(operation));
// Strings with a lone surrogate (a broken emoji pasted from somewhere) are sent as U+FFFD: the PHP server refuses them.
const wellFormed = value => typeof value === 'string' ? value.replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, m => m.length === 2 ? m : '�') : value;
const stringify = data => JSON.stringify(data, (key, value) => wellFormed(value));
const size = text => text.length * 3 <= TRIAL_DOC_MAX ? text.length : new TextEncoder().encode(text).length;
const parse = text => { try { const data = JSON.parse(text); return data && typeof data === 'object' && !Array.isArray(data) ? data : {}; } catch { return {}; } };
const remoteDoc = doc => ({ version: doc.version, text: doc.text, data: parse(doc.text) });
function emit(event, detail) { for (const listener of [...listeners]) { try { listener(event, detail); } catch (error) { console.error(error); } } }
export const trialOnChange = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const trialStatus = () => status;
export const trialMessage = () => message;
export const trialPending = () => inFlight || dirty.size > 0;
// When the Kho locks by itself, on this device's clock (0: the Kho is not open).
export const trialExpires = () => expires ? expires - offset : 0;
export const trialKhoOpen = () => !!expires && trialExpires() > Date.now();
export const trialKhoConfigured = () => khoConfigured;
export const trialPassExpires = () => passExpires ? passExpires - offset : 0;
export const trialDoc = name => work.has(name) ? work.get(name) : null;
// Changes a document (null removes it) and saves it shortly; false when the Kho is not open.
export function trialWrite(name, data) {
  if (status !== 'ready' || !DOC_NAME.test(name)) return false;
  if (data === null) work.delete(name); else work.set(name, data);
  dirty.add(name); scheduleSave(); emit('dirty'); return true;
}

async function call(path, data) {
  let response;
  try { response = await fetch('/api/vault/' + path, { method: data === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Fam-Request': '1' }, body: data === undefined ? undefined : JSON.stringify(data) }); }
  catch { throw Error('Mất kết nối tới máy chủ. Kiểm tra mạng rồi thử lại.'); }
  if (response.status === 401) { location.replace('/access'); throw Error('Cần mở lại ứng dụng.'); }
  let value = {}; try { value = await response.json(); } catch { /* not JSON */ }
  if (response.status === 423) throw Object.assign(Error(value.error || LOCKED_TEXT), { locked: true });
  if (!response.ok) throw Object.assign(Error(value.error || 'Máy chủ không trả lời. Thử lại sau.'), { status: response.status });
  return value;
}
// What the server says of the Kho: open until when (null: closed), and whether it exists.
function session(result) {
  if (Number.isFinite(result?.server_time)) offset = result.server_time - Date.now();
  const was = [expires, khoConfigured].join();
  if (typeof result?.kho_configured === 'boolean') khoConfigured = result.kho_configured;
  else if (typeof result?.configured === 'boolean') khoConfigured = result.configured;
  if (result && 'session_expires' in result) {
    expires = Number.isFinite(result.session_expires) ? result.session_expires : 0; clearTimeout(expireTimer);
    if (expires) { khoConfigured = true; expireTimer = setTimeout(expired, Math.min(2 ** 31 - 1, Math.max(1000, trialExpires() - Date.now() + 500))); }
  }
  if (result && 'trial_expires' in result) {
    passExpires = Number.isFinite(result.trial_expires) ? result.trial_expires : 0; clearTimeout(passTimer);
    if (passExpires) passTimer = setTimeout(passExpired, Math.min(2 ** 31 - 1, Math.max(1000, trialPassExpires() - Date.now() + 500)));
  }
  if ([expires, khoConfigured].join() !== was) emit('kho');
}
// Nháp trial's hour are up, unless kept going (Không khoá luồng) or opened again meanwhile.
async function passExpired() {
  if (status !== 'ready') return;
  try { const state = await call('status'); if (state.trial_expires || state.unlocked) { session(state); return; } } catch { /* treat as locked */ }
  lock('Nháp trial đã tự khóa sau 1 tiếng. Nhập mật khẩu Kho để mở lại.');
}
function khoClosed() { if (!expires) return; expires = 0; clearTimeout(expireTimer); emit('kho'); }
// The hour are up, unless the Kho was opened again meanwhile (Kho tài khoản, another tab): that keeps going.
async function expired() {
  try { const state = await call('status'); if (state.unlocked) { session(state); return; } } catch { /* treat as closed */ }
  khoClosed();
}
function lock(text = LOCKED_TEXT) {
  clearTimeout(expireTimer); clearTimeout(saveTimer); clearTimeout(retryTimer);
  if (status === 'locked') { if (text) message = text; return; }
  clearTimeout(passTimer); passExpires = 0;
  status = 'locked'; message = text; expires = 0;
  // Nothing waiting to be saved: the data leaves the page. Otherwise it waits (hidden) for the Kho to open again.
  if (!trialPending()) { docs = new Map(); work = new Map(); }
  emit('locked');
}
function failed(error) {
  if (error?.locked) { lock(error.message); return; }
  message = error?.message || 'Chưa lưu được.'; emit('error', message);
  clearTimeout(retryTimer); retryTimer = setTimeout(() => { if (status === 'ready' && dirty.size) scheduleSave(0); }, RETRY_AFTER);
}
function scheduleSave(delay = 400) { clearTimeout(saveTimer); saveTimer = setTimeout(() => run(save).catch(failed), delay); }

async function load() {
  status = 'loading'; emit('loading');
  const result = await call('trial/sync', { versions: {} });
  docs = new Map(); work = new Map(); dirty = new Set();
  for (const [name, doc] of Object.entries(result.docs || {})) if (DOC_NAME.test(name)) { docs.set(name, remoteDoc(doc)); work.set(name, parse(doc.text)); }
  session(result); lastPull = Date.now(); status = 'ready'; message = '';
  adopt(); emit('ready');
}
// Takes in a document the server has (or no longer has): kept as is when this page did not change it, merged otherwise.
function absorb(name, remote) {
  const base = docs.get(name) || null, mine = work.has(name) ? work.get(name) : null;
  if ((mine === null ? null : stringify(mine)) === (base ? base.text : null)) { if (remote) work.set(name, parse(remote.text)); else work.delete(name); }
  else {
    const merged = trialMergeDoc(name, base ? base.data : null, mine, remote ? remote.data : null);
    if (merged === null) work.delete(name); else work.set(name, parse(stringify(merged)));
    dirty.add(name);
  }
  if (remote) docs.set(name, remote); else docs.delete(name);
}
async function pull() {
  if (status !== 'ready') return;
  const result = await call('trial/sync', { versions: Object.fromEntries([...docs].map(([name, doc]) => [name, doc.version])) });
  session(result); lastPull = Date.now();
  if (status !== 'ready') return;
  let changed = false;
  for (const [name, doc] of Object.entries(result.docs || {})) if (DOC_NAME.test(name)) { absorb(name, remoteDoc(doc)); changed = true; }
  for (const name of result.deleted || []) if (docs.has(name)) { absorb(name, null); changed = true; }
  if (changed) emit('remote');
  if (dirty.size) scheduleSave(0);
}
async function save() {
  clearTimeout(saveTimer);
  if (status !== 'ready' || !dirty.size) return;
  const batch = {}, sent = {}; let bytes = 0, tooBig = '';
  for (const name of [...dirty]) {
    if (Object.keys(batch).length >= BATCH_DOCS) break;
    const data = work.has(name) ? work.get(name) : null, text = data === null ? null : stringify(data), base = docs.get(name);
    if (text !== null && size(text) > TRIAL_DOC_MAX) { dirty.delete(name); tooBig = name; continue; }
    if (text === (base ? base.text : null)) { dirty.delete(name); continue; }
    if (bytes && bytes + (text?.length || 0) > BATCH_BYTES) break;
    dirty.delete(name); batch[name] = { version: base ? base.version : 0, text }; sent[name] = text; bytes += text?.length || 0;
  }
  if (tooBig) failed(Error(`${tooBig === 'archive' ? 'Mail trial lưu trữ' : 'Một luồng Nháp trial'} vượt 4 MB nên chưa lưu được. Xóa bớt thống kê hoặc mail lưu trữ cũ.`));
  if (!Object.keys(batch).length) { if (!dirty.size && !tooBig) settled(); return; }
  inFlight = true; emit('saving');
  let result;
  try { result = await call('trial/save', { docs: batch }); }
  catch (error) { for (const name of Object.keys(batch)) dirty.add(name); throw error; }
  finally { inFlight = false; }
  session(result);
  if (result.ok) {
    conflicts = 0;
    for (const [name, text] of Object.entries(sent)) { if (text === null) docs.delete(name); else docs.set(name, { version: result.versions[name], text, data: parse(text) }); }
    channel?.postMessage('saved');
  } else {
    // Another device saved first: nothing was written. Merge with what it saved, then save again.
    conflicts++;
    for (const name of Object.keys(batch)) dirty.add(name);
    for (const [name, doc] of Object.entries(result.conflicts || {})) if (DOC_NAME.test(name)) absorb(name, doc ? remoteDoc(doc) : null);
    emit('remote');
  }
  if (dirty.size) scheduleSave(conflicts > 3 ? 3000 : 0); else if (!tooBig) settled();
}
function settled() {
  // A save that finished after the Kho locked: nothing waits any more, so the data leaves the page now.
  if (status === 'locked') { if (!trialPending()) { docs = new Map(); work = new Map(); } return; }
  message = ''; emit('saved');
  if (!adopting) return;
  const done = adopting; adopting = null;
  try { for (const key of done.keys) localStorage.removeItem(key); } catch { /* the Kho has it; a later load skips what is there */ }
  if (done.rows || done.archived) emit('adopted', done);
}
// Data this browser kept before 0.38.0 goes into the Kho once; the browser copy is removed after the save.
function adopt() {
  if (!browser) return;
  let legacy; try { legacy = trialLegacy(localStorage); } catch { return; }
  if (!legacy.keys.length) return;
  const { changes, rows, archived } = trialAdoptLegacy(Object.fromEntries(work), legacy);
  adopting = { keys: legacy.keys, rows, archived };
  if (!Object.keys(changes).length) { settled(); return; } // all of it is in the Kho already
  for (const [name, data] of Object.entries(changes)) { work.set(name, data); dirty.add(name); }
  scheduleSave(0);
}

// Opens Nháp trial when the Kho or a Nháp trial session is open; otherwise asks for the Kho password (or to create one).
export function trialOpen() {
  if (!['idle', 'failed'].includes(status)) return opening || Promise.resolve();
  status = 'checking'; emit('checking');
  opening = run(reopen).catch(async error => {
    if (!error?.locked) { status = 'failed'; message = error.message; emit('failed', message); return; }
    let configured = true; try { configured = !!(await call('status')).configured; } catch { /* ask for the password */ }
    khoConfigured = configured; status = 'idle';
    if (configured) lock(''); else { status = 'unconfigured'; message = ''; emit('unconfigured'); }
  }).finally(() => { opening = null; });
  return opening;
}
// The Kho is open (here, in Kho tài khoản or in another tab): load, or bring changes made before it locked up to date.
async function reopen() {
  if (docs.size || work.size) { status = 'ready'; message = ''; await pull(); emit('ready'); if (dirty.size) scheduleSave(0); }
  else await load();
}
export async function trialUnlock(password) {
  session(await call('unlock', { password }));
  await run(reopen).catch(error => { if (error?.locked) lock(error.message); else { status = 'failed'; message = error.message; emit('failed', message); } throw error; });
  channel?.postMessage('opened');
}
// Đưa về Kho (0.39.0): ✓ accounts become Families with their sign-in info in the Kho (see trialToKho in vault.js).
export async function trialToKho(payload) {
  try { return await call('trial/to-kho', payload); }
  catch (error) { if (error?.locked) khoClosed(); throw error; }
}
// Đổi Family from Nháp trial (0.47.0): a ✓ account becomes the Family's new owner, Kho info and note included
// (see trialSwitch in vault.js).
export async function trialSwitch(payload) {
  try { return await call('trial/switch', payload); }
  catch (error) { if (error?.locked) khoClosed(); throw error; }
}
// Khóa Kho from Nháp trial: locks the Kho and Nháp trial (Không khoá luồng too) for every page and tab.
export async function trialLock() {
  if (status === 'ready' && dirty.size) await run(save).catch(() => {});
  try { await call('lock', { trial: true }); } finally { khoClosed(); lock(''); channel?.postMessage('locked-all'); }
}
// Không khoá luồng (0.55.0): called every few minutes while such a flow is on screen; the server checks the flow is
// marked so and moves Nháp trial's hour on. The Kho keeps its own hour.
export function trialKeep(flow) {
  if (status !== 'ready') return Promise.resolve(null);
  return run(async () => { const result = await call('trial/keep', { flow }); session(result); return result; })
    .catch(error => { if (error?.locked) lock(error.message); return null; });
}
// Called while Nháp trial or Mail trial lưu trữ is on screen: fetches what other devices saved (every 15 s at most).
export function trialTouch(force = false) {
  if (status === 'idle' || (force && status === 'failed')) { trialOpen(); return; }
  if (status !== 'ready' || (!force && Date.now() - lastPull < PULL_EVERY)) return;
  lastPull = Date.now(); run(pull).catch(error => { if (error?.locked) lock(error.message); });
}
// Asks again (at most every 15 s unless forced) whether the Kho is open: it may have been opened in Kho tài khoản
// or in another tab since this page saw it locked.
let lastCheck = 0;
export function trialCheck(force = false) {
  if (!force && Date.now() - lastCheck < PULL_EVERY) return;
  lastCheck = Date.now();
  if (status === 'idle' || status === 'failed') trialOpen();
  else reopenIfOpen();
}
// Asks whether the Kho / Nháp trial is open now (opened in Kho tài khoản or another tab): the page follows.
function reopenIfOpen() {
  if (!['locked', 'ready', 'unconfigured'].includes(status)) return;
  run(async () => { const state = await call('status'); session(state); if (status !== 'ready' && (state.unlocked || state.trial_expires)) await reopen(); })
    .catch(error => { if (error?.locked) return; if (status === 'locked') { status = 'failed'; message = error.message; emit('failed', message); } });
}
if (browser) {
  if (channel) channel.onmessage = event => {
    if (event.data === 'saved' && status === 'ready') run(pull).catch(error => { if (error?.locked) lock(error.message); });
    else if (event.data === 'locked') khoClosed();
    else if (event.data === 'locked-all') { khoClosed(); lock(''); }
    else if (event.data === 'opened') reopenIfOpen();
  };
  // Kho tài khoản locked (Khóa kho, its own hour) or opened: Nháp trial follows (trial.js locks every flow
  // without «Không khoá luồng» while the Kho is closed).
  document.addEventListener('family-vault-locked', khoClosed);
  document.addEventListener('family-vault-state', event => { if (event.detail?.unlocked) { reopenIfOpen(); channel?.postMessage('opened'); } });
  window.addEventListener('beforeunload', event => { if (trialPending()) { event.preventDefault(); event.returnValue = ''; } });
}

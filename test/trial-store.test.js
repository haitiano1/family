import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { trialSeal, trialOpen } from '../vault-trial.js';
import { trialMergeList, trialMergeNames, trialMergeDoc, trialLegacy, trialLegacyCount, trialAdoptLegacy, trialRows, trialFlowDoc } from '../public/trial-store.js';

// Made-up trial accounts only.
const row = (id, email, extra = {}) => ({ id, email, password: 'pw' + id, recovery: '', secret: '', extras: [], status: '', status_at: '', note: '', hidden: false, ...extra });
const mails = list => list.map(r => `${r.id}:${r.email}`);

test('Nháp trial merge keeps what both devices did to different accounts and fields', () => {
  const base = [row(1, 'a@example.com'), row(2, 'b@example.com'), row(3, 'c@example.com')];
  const local = [row(1, 'a@example.com', { status: 'done', status_at: '2026-12-04T03:00:00.000Z' }), row(2, 'b@example.com', { note: 'máy tính' }), row(3, 'c@example.com')];
  const remote = [row(1, 'a@example.com', { note: 'điện thoại' }), row(2, 'b@example.com', { note: 'điện thoại' }), row(3, 'c@example.com', { password: 'đổi' })];
  const merged = trialMergeList(base, local, remote);
  assert.deepEqual(mails(merged), ['1:a@example.com', '2:b@example.com', '3:c@example.com']);
  assert.equal(merged[0].status, 'done'); assert.equal(merged[0].note, 'điện thoại'); // different fields: both kept
  assert.equal(merged[1].note, 'máy tính'); // same field changed on both: this device wins
  assert.equal(merged[2].password, 'đổi');
  assert.deepEqual(base[0], row(1, 'a@example.com'), 'inputs are not changed');
});

test('Nháp trial merge: removals win over untouched rows, edits win over removals', () => {
  const base = [row(1, 'a@example.com'), row(2, 'b@example.com'), row(3, 'c@example.com'), row(4, 'd@example.com')];
  const local = [row(2, 'b@example.com', { note: 'sửa ở đây' }), row(3, 'c@example.com'), row(4, 'd@example.com')]; // removed 1
  const remote = [row(1, 'a@example.com'), row(3, 'c@example.com', { status: 'error', status_at: '2026-12-04T04:00:00.000Z' })]; // removed 2 and 4
  const merged = trialMergeList(base, local, remote);
  // 1: removed here, untouched there → gone. 2: removed there, edited here → kept. 4: removed there, untouched here → gone.
  assert.deepEqual(mails(merged), ['2:b@example.com', '3:c@example.com']);
  assert.equal(merged[1].status, 'error');
  // Removed here, edited there → kept as edited there.
  assert.deepEqual(mails(trialMergeList(base, base.slice(1), [row(1, 'a@example.com', { note: 'mới' }), ...base.slice(1)])), ['2:b@example.com', '3:c@example.com', '4:d@example.com', '1:a@example.com']);
});

test('Nháp trial merge keeps accounts added on both devices, renumbering this side and keeping one per Gmail', () => {
  const base = [row(1, 'a@example.com')];
  const local = [row(1, 'a@example.com'), row(2, 'mine@example.com'), row(3, 'both@example.com', { status: 'done', status_at: '2026-12-04T05:00:00.000Z', note: 'xong' })];
  const remote = [row(1, 'a@example.com'), row(2, 'theirs@example.com'), row(3, 'theirs2@example.com'), row(4, 'both@example.com')];
  const merged = trialMergeList(base, local, remote);
  assert.deepEqual(mails(merged), ['1:a@example.com', '2:theirs@example.com', '3:theirs2@example.com', '4:both@example.com', '5:mine@example.com']);
  assert.equal(new Set(merged.map(r => r.id)).size, merged.length, 'ids stay unique');
  assert.equal(merged[3].status, 'done'); assert.equal(merged[3].note, 'xong'); // the twin takes this side's ✓ and note
  // Same id and Gmail added on both sides: one account.
  assert.deepEqual(mails(trialMergeList([], [row(1, 'x@example.com', { note: 'a' })], [row(1, 'x@example.com')])), ['1:x@example.com']);
});

test('Nháp trial merge of Mail trial lưu trữ, flow names and whole documents', () => {
  const entry = (aid, email) => ({ aid, flow: 'mine', flow_name: 'Bên tôi', archived_at: '2026-12-04T0' + aid + ':00:00.000Z', email, password: '', recovery: '', secret: '', extras: [], status: '', status_at: '', note: '' });
  const archive = trialMergeList([entry(1, 'a@example.com')], [entry(1, 'a@example.com'), entry(2, 'local@example.com')], [entry(1, 'a@example.com'), entry(2, 'remote@example.com')], 'aid', ['flow', 'email', 'archived_at']);
  assert.deepEqual(archive.map(r => `${r.aid}:${r.email}`), ['1:a@example.com', '2:remote@example.com', '3:local@example.com']);
  const names = trialMergeNames({ mine: { name: 'Bên tôi' }, cold1234: { name: 'Cũ', custom: true } },
    { mine: { name: 'Của tôi' }, cold1234: { name: 'Cũ', custom: true }, cnew1111: { name: 'Mới đây', custom: true } },
    { mine: { name: 'Bên tôi' }, cnew2222: { name: 'Mới kia', custom: true } });
  assert.deepEqual(Object.keys(names).sort(), ['cnew1111', 'cnew2222', 'mine']); // cold1234 removed there, untouched here
  assert.equal(names.mine.name, 'Của tôi');
  assert.equal(trialMergeDoc('flow:cabc1234', { rows: [row(1, 'a@example.com')] }, { rows: [row(1, 'a@example.com', { note: 'x' })] }, null), null, 'a flow removed on one side stays removed');
  assert.deepEqual(mails(trialMergeDoc('flow:mine', null, { rows: [row(1, 'a@example.com')] }, { rows: [row(1, 'b@example.com')] }).rows), ['1:b@example.com', '2:a@example.com']);
  assert.deepEqual(trialMergeDoc('flows', null, null, { flows: { mine: { name: 'X' } } }), { flows: { mine: { name: 'X' } } });
});

test('Nháp trial brings what a browser kept itself into the Kho once, skipping Gmail already there', () => {
  const store = new Map(Object.entries({
    'fam-trial-v1:flows': JSON.stringify({ others: { name: 'Nhờ làm', hint: '' }, cabc12345: { name: 'CTV Lan', hint: '', custom: true, at: 1 }, cdup12345: { name: 'Khách lẻ', custom: true, at: 2 } }),
    'fam-trial-v1:mine': JSON.stringify({ version: 1, rows: [row(1, 'a@example.com'), row(2, 'shared@example.com', { note: 'ở máy này' }), { id: 'x', email: 'bad' }] }),
    'fam-trial-v1:cabc12345': JSON.stringify({ version: 1, rows: [row(1, 'ctv@example.com')] }),
    'fam-trial-v1:cdup12345': JSON.stringify({ version: 1, rows: [row(1, 'le@example.com')] }),
    'fam-trial-v1:cgone12345': JSON.stringify({ version: 1, rows: [row(7, 'orphan@example.com')] }),
    'fam-trial-v1:archive': JSON.stringify({ version: 1, rows: [{ aid: 1, flow: 'cabc12345', flow_name: 'CTV Lan', archived_at: '2026-12-01T00:00:00.000Z', email: 'old@example.com' }] }),
    'fam-trial-v1:broken': '{not json', 'other-key': 'x',
  }));
  const storage = { get length() { return store.size; }, key: i => [...store.keys()][i], getItem: k => store.get(k) ?? null };
  const legacy = trialLegacy(storage);
  assert.equal(legacy.keys.length, 7); assert.equal(legacy.keys.includes('other-key'), false);
  assert.equal(trialLegacyCount(legacy), 6);
  // The Kho already has Bên tôi with one shared Gmail and a "Khách lẻ" flow of its own.
  const current = { flows: { flows: { cother1234: { name: 'khách lẻ', custom: true, at: 5 } } }, 'flow:mine': { rows: [row(1, 'shared@example.com', { status: 'done', status_at: '2026-12-04T01:00:00.000Z' })] } };
  const { changes, rows, archived } = trialAdoptLegacy(current, legacy);
  assert.equal(rows, 4); assert.equal(archived, 1);
  assert.deepEqual(Object.keys(changes.flows.flows).sort(), ['cabc12345', 'cother1234', 'others']); // same-name flow is one flow
  assert.deepEqual(mails(changes['flow:mine'].rows), ['1:shared@example.com', '2:a@example.com', '3:orphan@example.com']);
  assert.equal(changes['flow:mine'].rows[0].status, 'done', 'the Kho copy of a shared Gmail stays as it is');
  assert.deepEqual(mails(changes['flow:cother1234'].rows), ['1:le@example.com']);
  assert.deepEqual(mails(changes[trialFlowDoc('cabc12345')].rows), ['1:ctv@example.com']);
  assert.equal(changes.archive.rows[0].email, 'old@example.com');
  // A second time changes nothing.
  assert.deepEqual(trialAdoptLegacy({ ...current, ...changes }, legacy).changes, {});
  assert.deepEqual(trialRows([{ id: 1, email: 'a@example.com', status: 'done', status_at: 5, extras: [1, 2, 3, 4, 5, 6, 7, 8], hidden: true }]),
    [{ id: 1, email: 'a@example.com', password: '', recovery: '', secret: '', extras: ['1', '2', '3', '4', '5', '6'], status: 'done', status_at: '', note: '', hidden: true }]);
});

test('PHP Nháp trial storage matches the Node build (SQLite), and each build opens what the other encrypted', () => {
  const key = randomBytes(32), text = JSON.stringify({ rows: [row(1, 'node@example.com', { note: 'Ghi chú từ bản Windows' })] });
  const node = { key: key.toString('base64'), name: 'flow:mine', payload: trialSeal(text, key, 'flow:mine'), text };
  const [ok, php] = execFileSync('php', [path.join(import.meta.dirname, 'vault-trial-sqlite.php'), JSON.stringify(node)], { encoding: 'utf8' }).trim().split('\n');
  assert.equal(ok, 'ok');
  const made = JSON.parse(php);
  assert.equal(trialOpen(made.payload, Buffer.from(made.key, 'base64'), made.name), made.text);
  assert.throws(() => trialOpen(made.payload, Buffer.from(made.key, 'base64'), 'archive'), 'a document cannot pass for another one');
});

test('Log (0.53.0): a sheet change gives added, removed (whole) and changed fields; two devices keep each side\'s entries', async () => {
  const { trialLogDiff, trialMergeLog, trialMergeDoc } = await import('../public/trial-store.js');
  const a = { id: 1, email: 'a.demo@example.com', password: 'p1', status: '' }, b = { id: 2, email: 'b.demo@example.com', password: 'p2', note: 'cũ' }, c = { id: 3, email: 'c.demo@example.com' };
  const diff = trialLogDiff([a, b], [{ ...b, note: 'mới' }, { ...a, status: 'done', status_at: '2026-12-09T05:00:00Z' }, c]);
  assert.deepEqual(diff.added.map(r => r.email), ['c.demo@example.com']);
  assert.deepEqual(diff.removed, []);
  assert.deepEqual(diff.changed.map(x => [x.before.email, x.after]), [['b.demo@example.com', { note: 'mới' }], ['a.demo@example.com', { status: 'done' }]]);
  const gone = trialLogDiff([a, b], [b]).removed[0];
  assert.equal(gone.password, 'p1', 'a removed account keeps all its data');
  assert.deepEqual(trialLogDiff([a, b], [b, a]), { added: [], removed: [], changed: [] }, 'order alone is no change');
  const e = id => ({ id, at: '', label: 'x' + id, parts: [] });
  // Base 1,2; this device moved 1 away (to log-old) and added 3; the other added 4.
  assert.deepEqual(trialMergeLog([e(1), e(2)], [e(2), e(3)], [e(1), e(2), e(4)]).map(x => x.id), [2, 3, 4]);
  assert.deepEqual(trialMergeDoc('log', { entries: [e(1)] }, { entries: [e(1), e(5)] }, { entries: [e(1), e(6)] }).entries.map(x => x.id), [1, 5, 6]);
});

test('Lịch sử báo cáo: newest kept within the limits; two devices keep both new reports, a deleted one stays deleted', async () => {
  const { trialReportAdd, trialMergeDoc, TRIAL_REPORTS_MAX, TRIAL_REPORTS_CHARS } = await import('../public/trial-store.js');
  const e = (id, text = 'x') => ({ id, at: '', name: 'a.txt', text });
  let list; for (let i = 1; i <= TRIAL_REPORTS_MAX + 2; i++) list = trialReportAdd(list, e(i));
  assert.deepEqual([list.length, list[0].id, list.at(-1).id], [TRIAL_REPORTS_MAX, 3, TRIAL_REPORTS_MAX + 2]);
  assert.deepEqual(trialReportAdd([e(1, 'y'.repeat(TRIAL_REPORTS_CHARS))], e(2)).map(x => x.id), [2]);
  assert.deepEqual(trialMergeDoc('reports', { entries: [e(1), e(2)] }, { entries: [e(2), e(3)] }, { entries: [e(1), e(2), e(4)] }).entries.map(x => x.id), [2, 3, 4]);
});

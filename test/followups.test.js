import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { today, familyDue, familyFollowups, familyRenewalNote, familyOwnerNote, familyNameForOwner, familyNamedAfter, holdUntil, vnNow } from '../domain.js';

// Family cần xử lý on Tổng quan: a Family is due one month after its ngày trial; Hold, Gia hạn, Đổi Family.
const day = offset => { const d = new Date(today() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };

async function server() {
  const dir = mkdtempSync(path.join(tmpdir(), 'fam-followup-'));
  const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, HOST: '127.0.0.1', PUBLIC_ORIGIN: '', RENDER_EXTERNAL_URL: '', ACCESS_PASSWORD: '', PORT: '0', DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Startup timed out')), 10000);
    child.stderr.on('data', d => { output += d; });
    child.stdout.on('data', d => { output += d; const match = output.match(/port (\d+)/); if (match) { clearTimeout(timer); resolve('http://127.0.0.1:' + match[1]); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited ' + code + '\n' + output)); });
  });
  const admin = async (endpoint, method = 'GET', data, status = 200) => {
    const response = await fetch(base + '/api/' + endpoint, { method, headers: { 'Content-Type': 'application/json', 'X-Fam-Request': '1' }, body: data === undefined ? undefined : JSON.stringify(data) });
    assert.equal(response.status, status, `${method} ${endpoint}: ${await response.clone().text()}`);
    return response.json();
  };
  return { admin, async close() { if (child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; } rmSync(dir, { recursive: true, force: true }); } };
}

test('a Family is due one calendar month after its ngày trial', () => {
  assert.equal(familyDue('2026-11-04'), '2026-12-04');
  assert.equal(familyDue('2026-10-31'), '2026-11-30', 'no 31 November: the last day');
  assert.equal(familyDue('2027-01-31'), '2027-02-28');
  assert.equal(familyDue('2028-01-30'), '2028-02-29');
  assert.equal(familyDue(''), '');
  assert.equal(familyDue('2026-13-01'), '');
  assert.equal(vnNow(new Date('2026-12-04T03:13:30Z')), '2026-12-04T10:13', 'Vietnam time, as a datetime field writes it');
  assert.equal(vnNow(new Date('2026-12-31T17:05:00Z')), '2027-01-01T00:05');
});

test('Gia hạn writes when it happened on the first line of the Family note', () => {
  const at = '2026-12-04T10:30', line = 'Đã gia hạn lúc 10h30 ngày 04/12/2026';
  assert.equal(familyRenewalNote('', at), line);
  assert.equal(familyRenewalNote('FAM GH 14h57', at), line, 'a hand-written renewal line is replaced');
  assert.equal(familyRenewalNote('FAM GH 14h57\nKhách VIP', at), line + '\nKhách VIP');
  assert.equal(familyRenewalNote('Khách VIP\nĐã gia hạn lúc 09h00 ngày 01/11/2026', at), line + '\nKhách VIP', 'the previous renewal is replaced');
  assert.equal(familyRenewalNote('GH team\nchủ: Lan', at), line + '\nGH team\nchủ: Lan', 'other notes stay');
  assert.equal(familyRenewalNote('x'.repeat(1000), at).length, 1000);
});

test('Đổi Family with a prepared mail puts its note first and drops the old owner\'s times', () => {
  assert.equal(familyOwnerNote('', 'trial 21h07'), 'trial 21h07');
  assert.equal(familyOwnerNote('trial 10h00\nĐã gia hạn lúc 09h05 ngày 01/11/2026\nKhách VIP', 'trial 21h07'), 'trial 21h07\nKhách VIP');
  assert.equal(familyOwnerNote('FAM GH 22h28\nchủ: Lan\nTRIAL 21H07', ' trial 21h07 '), 'trial 21h07\nchủ: Lan', 'a line it repeats goes too');
  assert.equal(familyOwnerNote('Khách VIP', ''), 'Khách VIP', 'no note of its own: nothing changes');
  assert.equal(familyOwnerNote('GH team\nfam trial lan', 'mới'), 'mới\nGH team\nfam trial lan', 'other notes stay');
  assert.equal(familyOwnerNote('x'.repeat(1000), 'trial 21h07').length, 1000);
});

test('A Family named after its owner Gmail takes the new one in its name', () => {
  assert.equal(familyNameForOwner('Pom.Old@gmail.com', 'pom.old@gmail.com', 'New.One@gmail.com'), 'new.one@gmail.com');
  assert.equal(familyNameForOwner('Family pom.old@gmail.com', 'POM.old@gmail.com', 'new.one@gmail.com'), 'Family new.one@gmail.com');
  assert.equal(familyNameForOwner('Fam (a@b.co) · a@b.co', 'a@b.co', 'c@d.co'), 'Fam (c@d.co) · c@d.co');
  assert.equal(familyNameForOwner('xa@b.co', 'a@b.co', 'c@d.co'), 'xa@b.co', 'another mail');
  assert.equal(familyNameForOwner('a@b.co.vn', 'a@b.co', 'c@d.co'), 'a@b.co.vn', 'another mail');
  assert.equal(familyNameForOwner('Family Lan', 'lan@gmail.com', 'c@d.co'), 'Family Lan', 'a name of its own stays');
  assert.equal(familyNameForOwner('a@b.co', 'a@b.co', 'A@B.co'), 'a@b.co');
  assert.equal(familyNameForOwner('x'.repeat(190) + ' a@b.co', 'a@b.co', 'c'.repeat(20) + '@d.co').length, 200);
  assert.deepEqual([familyNamedAfter('Family A@B.co', 'a@b.co'), familyNamedAfter('Family Lan', 'lan@gmail.com')], [true, false]);
});

test('Hold lasts until 3 days after the due date', () => {
  assert.equal(holdUntil(familyDue('2026-11-02')), '2026-12-05', 'trial 02/11 → due 02/12 → back on 05/12');
  assert.equal(holdUntil('2026-11-29'), '2026-12-02');
  assert.equal(holdUntil('2026-12-30'), '2027-01-02');
  assert.equal(holdUntil('2028-02-27'), '2028-03-01');
  assert.equal(holdUntil(''), '');
});

test('Family cần xử lý groups Families by what is left to do', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const state = { today: '2026-12-07', families: [
    { id: 1, name: 'Family 10', trial_date: '2026-11-07' },
    { id: 2, name: 'Family 02', trial_date: '2026-11-04' },
    { id: 3, name: 'Family 03', trial_date: '2026-11-06' },
    { id: 4, name: 'Family 04', trial_date: '2026-11-01' },
    { id: 5, name: 'Family 05', trial_date: '2026-11-09' },
    { id: 6, name: 'Family 06', trial_date: '2026-11-20' },
    { id: 7, name: 'Family 07', trial_date: '' },
    { id: 8, name: 'Family 08', trial_date: '2026-12-07' },
    { id: 9, name: 'Family 09', trial_date: '2026-11-07' },
    { id: 11, name: 'Family 11', trial_date: '2026-11-03' },
    { id: 12, name: 'Family 01', trial_date: '2026-11-03' },
    { id: 13, name: 'Family 13', trial_date: '2026-11-02' },
    { id: 14, name: 'Family 14', trial_date: '2026-11-02' },
    { id: 15, name: 'Family 15', trial_date: '2026-11-05' }
  ], family_followups: [
    { id: 1, family_id: 2, due_on: '2026-12-04', action: 'hold', until_on: '2026-12-07', acted_at: at, note: '', created_at: at },
    { id: 2, family_id: 3, due_on: '2026-12-06', action: 'hold', until_on: '2026-12-09', acted_at: at, note: '', created_at: at },
    { id: 3, family_id: 1, due_on: '2026-11-07', action: 'hold', until_on: '2026-11-10', acted_at: at, note: '', created_at: at },
    { id: 4, family_id: 8, due_on: '2026-12-07', action: 'renew', until_on: '', acted_at: '2026-12-07T10:13', note: '', created_at: at },
    { id: 5, family_id: 9, due_on: '2026-11-07', action: 'switch', until_on: '', acted_at: '2026-10-07T21:50', note: '', created_at: at },
    // Held on 05/12 and 07/12 before 0.42.1, which counted 3 days from the click (stored 08/12 and 10/12): read from the due date.
    { id: 6, family_id: 14, due_on: '2026-12-02', action: 'hold', until_on: '2026-12-08', acted_at: '2026-12-05T10:00:00.000Z', note: '', created_at: at },
    { id: 7, family_id: 15, due_on: '2026-12-05', action: 'hold', until_on: '2026-12-10', acted_at: '2026-12-07T10:00:00.000Z', note: '', created_at: at }
  ] };
  const g = familyFollowups(state), ids = list => list.map(i => i.family.id);
  assert.deepEqual(ids(g.due), [14, 2, 9, 1], 'oldest due date first (back from Hold: due 02/12 and 04/12), then today by name');
  assert.deepEqual([g.due[0].until, g.due[1].hold.id], ['2026-12-05', 1], 'due 02/12: hold ended 05/12, not 08/12');
  assert.equal(g.due[3].hold, null, 'a Hold of an earlier due date does not count');
  assert.deepEqual(ids(g.held), [15, 3], 'on hold until 08/12 (due 05/12), then 09/12 (due 06/12)');
  assert.deepEqual(g.held.map(i => i.until), ['2026-12-08', '2026-12-09']);
  assert.deepEqual(ids(g.late), [4, 13, 12, 11], 'oldest first: 01/12, 02/12, then 03/12 by name');
  assert.deepEqual(ids(g.soon), [5]);
  assert.equal(g.due[1].at, '', 'the switch was for an older ngày trial');
  // Kéo thả (0.48.0): the Families placed by the shop first, in that order, then the others by date as above.
  const mine = familyFollowups({ ...state, followup_order: [1, 9, 99, 11, 4, 15] });
  assert.deepEqual([ids(mine.due), ids(mine.late), ids(mine.held), ids(mine.soon)], [[1, 9, 14, 2], [11, 4, 13, 12], [15, 3], [5]]);
});

test('Hold, Bỏ hold, Gia hạn and Đổi Family on the Node server', async () => {
  const s = await server(), a = s.admin;
  try {
    const trial = day(-40), fam = await a('families', 'POST', { name: 'Family 05', manager_email: 'owner05@example.com', trial_date: trial, note: 'FAM GH 14h57\nKhách VIP' }, 201);
    await a('members', 'POST', { family_id: fam.id, email: 'khach1@example.com', customer_name: 'Khách 1', expires_at: day(30), membership_status: 'active' }, 201);
    // Hold: until 3 days after the due date (here already past), once per due date; a Family not due yet cannot be held.
    await a('family-followups', 'POST', { family_id: fam.id, expected_trial_date: day(-41) }, 409);
    const held = await a('family-followups', 'POST', { family_id: fam.id, expected_trial_date: trial }, 201);
    assert.deepEqual(held, { ok: true, due_on: familyDue(trial), until_on: holdUntil(familyDue(trial)) });
    assert.ok(held.until_on < today(), 'due 10 days ago: the hold is over at once');
    await a('family-followups', 'POST', { family_id: fam.id, expected_trial_date: trial }, 409);
    let state = await a('state');
    const hold = state.family_followups.find(r => r.family_id === fam.id && r.action === 'hold');
    assert.equal(hold.until_on, holdUntil(familyDue(trial)));
    // Due today: back in 3 days. On the 31st after a 30-day month no ngày trial is due that day: the latest one before it.
    const dueToday = [-28, -29, -30, -31].map(day).find(d => familyDue(d) <= today());
    const todays = await a('families', 'POST', { name: 'Family 07', manager_email: 'owner07@example.com', trial_date: dueToday }, 201);
    assert.equal((await a('family-followups', 'POST', { family_id: todays.id, expected_trial_date: dueToday }, 201)).until_on, holdUntil(familyDue(dueToday)));
    await a('family-followups/' + (await a('state')).family_followups.find(r => r.family_id === todays.id).id, 'DELETE');
    await a('family-followups/' + hold.id, 'DELETE');
    await a('family-followups/' + hold.id, 'DELETE', undefined, 404);
    assert.equal((await a('state')).family_followups.some(r => r.action === 'hold' && r.family_id === fam.id), false, 'Bỏ hold');
    const fresh = await a('families', 'POST', { name: 'Family 06', manager_email: 'owner06@example.com', trial_date: day(-2) }, 201);
    await a('family-followups', 'POST', { family_id: fresh.id, expected_trial_date: day(-2) }, 409);
    // Gia hạn: ngày trial = the day picked, the time is kept; never after today.
    await a(`families/${fam.id}/renew`, 'POST', { at: day(1) + 'T09:00', expected_trial_date: trial }, 400);
    await a(`families/${fam.id}/renew`, 'POST', { at: today() + ' 09:00', expected_trial_date: trial }, 400);
    await a(`families/${fam.id}/renew`, 'POST', { at: today() + 'T24:00', expected_trial_date: trial }, 400);
    const renewed = await a(`families/${fam.id}/renew`, 'POST', { at: today() + 'T09:05', expected_trial_date: trial });
    const line = `Đã gia hạn lúc 09h05 ngày ${today().split('-').reverse().join('/')}`;
    assert.deepEqual(renewed, { ok: true, trial_date: today(), due_on: familyDue(today()), note: line + '\nKhách VIP' });
    state = await a('state');
    assert.deepEqual([state.families.find(f => f.id === fam.id).trial_date, state.families.find(f => f.id === fam.id).note], [today(), line + '\nKhách VIP']);
    assert.equal(state.family_followups.find(r => r.family_id === fam.id && r.action === 'renew').acted_at, today() + 'T09:05');
    // Đổi Family: new owner Gmail, ngày trial = the day picked, Kho details left for the shop; customers wait for a link.
    await a(`families/${fam.id}/switch`, 'POST', { replacement_email: 'owner05b@example.com', at: day(-1) + 'T22:40', expected_manager_email: 'owner05@example.com', expected_trial_date: trial }, 409);
    await a(`families/${fam.id}/switch`, 'POST', { replacement_email: 'owner05b@example.com', at: day(-1) + 'T22:40', expected_manager_email: 'someone@example.com', expected_trial_date: today() }, 409);
    await a(`families/${fam.id}/switch`, 'POST', { replacement_email: 'khach1@example.com', at: day(-1) + 'T22:40', expected_manager_email: 'owner05@example.com', expected_trial_date: today() }, 409);
    await a(`families/${fam.id}/switch`, 'POST', { replacement_email: 'owner05@example.com', at: day(-1) + 'T22:40', expected_manager_email: 'owner05@example.com', expected_trial_date: today() }, 400);
    await a(`families/${fam.id}/switch`, 'POST', { replacement_email: 'owner06@example.com', at: day(-1) + 'T22:40', expected_manager_email: 'owner05@example.com', expected_trial_date: today() }, 409);
    const switched = await a(`families/${fam.id}/switch`, 'POST', { replacement_email: 'Owner05B@Example.com', at: day(-1) + 'T22:40', invite_count: 0, expected_manager_email: 'owner05@example.com', expected_trial_date: today() });
    assert.equal(switched.trial_date, day(-1)); assert.equal(switched.reused, false); assert.equal(switched.waiting_customers, 1);
    state = await a('state');
    const after = state.families.find(f => f.id === fam.id);
    assert.deepEqual([after.name, after.manager_email, after.trial_date], ['Family 05', 'owner05b@example.com', day(-1)]);
    assert.equal(state.members.find(m => m.email === 'khach1@example.com').family_id, fam.id, 'customers stay in the Family');
    const change = state.family_followups.find(r => r.family_id === fam.id && r.action === 'switch');
    assert.deepEqual([change.acted_at, change.note], [day(-1) + 'T22:40', 'owner05@example.com → owner05b@example.com']);
    // Named after its owner Gmail: the name follows the new one (0.47.1); "Family 05" above kept its own name.
    const named = await a('families', 'POST', { name: 'owner08@example.com', manager_email: 'owner08@example.com', trial_date: trial }, 201);
    const renamed = await a(`families/${named.id}/switch`, 'POST', { replacement_email: 'Owner08B@Example.com', at: day(-1) + 'T08:00', invite_count: 0, expected_manager_email: 'owner08@example.com', expected_trial_date: trial });
    assert.equal(renamed.name, 'owner08b@example.com'); assert.equal(switched.name, 'Family 05');
    assert.equal((await a('state')).families.find(f => f.id === named.id).name, 'owner08b@example.com');
    // Kéo thả (0.48.0): one list's order goes first in the saved order; unknown, archived or repeated Families are refused.
    const order = (body, status = 200) => a('family-followups/order', 'PATCH', body, status);
    for (const bad of [{}, { order: [] }, { order: [fam.id, fam.id] }, { order: [0] }, { order: ['1'] }, { order: [fam.id], reset: 'yes' }]) await order(bad, 400);
    await order({ order: [fam.id, 99999] }, 409);
    assert.deepEqual((await order({ order: [todays.id, fam.id] })).order, [todays.id, fam.id]);
    assert.deepEqual((await order({ order: [named.id] })).order, [named.id, todays.id, fam.id], 'the last arranged first, the others kept');
    assert.deepEqual((await a('state')).followup_order, [named.id, todays.id, fam.id]);
    assert.deepEqual((await order({ order: [fam.id], reset: true })).order, [], 'Xếp theo ngày đến hạn forgets the order');
    assert.ok((await a('journal')).entries.some(e => e.action === 'Sắp xếp Family cần xử lý'), 'journal label');
    // A Family with an open Fix lỗi case changes owner there.
    await a('issues', 'POST', { family_id: fresh.id, target_type: 'manager', title: 'Bị quét' }, 201);
    await a(`families/${fresh.id}/switch`, 'POST', { replacement_email: 'owner06b@example.com', at: today() + 'T08:00', expected_manager_email: 'owner06@example.com', expected_trial_date: day(-2) }, 409);
    // Thống kê → Family đã xử lý (0.50.0): × hides a Gia hạn / Đổi Family case; the row stays (its time is the
    // "lúc" of the ngày trial), once only.
    const shown = (await a('state')).family_followups.filter(r => r.action !== 'hold');
    assert.ok(shown.length && shown.every(r => r.hidden_at === ''), 'every case listed');
    const renewRow = shown.find(r => r.action === 'renew');
    assert.deepEqual(await a(`family-followups/${renewRow.id}/handled`, 'DELETE'), { ok: true, id: renewRow.id });
    await a(`family-followups/${renewRow.id}/handled`, 'DELETE', undefined, 404);
    await a('family-followups/99999/handled', 'DELETE', undefined, 404);
    assert.ok((await a('state')).family_followups.find(r => r.id === renewRow.id).hidden_at, 'kept, hidden');
    assert.ok((await a('journal')).entries.some(e => e.action === 'Xóa case đã xử lý'), 'journal label');
    // Journal names the action; backups carry the rows, and older backups without them still restore.
    const journal = await a('journal');
    assert.ok(journal.entries.some(e => /Đổi Family/.test(e.message)), 'audit action label');
    const backup = await a('backup');
    assert.deepEqual(backup.tables.family_followups.map(r => r.action).sort(), ['renew', 'switch', 'switch']);
    const target = await server();
    try {
      await target.admin('restore', 'POST', backup);
      assert.deepEqual((await target.admin('state')).family_followups.map(r => r.action).sort(), ['renew', 'switch', 'switch']);
    } finally { await target.close(); }
    // A backup made before 0.50.0 has no hidden_at: every case comes back listed.
    const before050 = structuredClone(backup); for (const row of before050.tables.family_followups) delete row.hidden_at;
    const restored = await server();
    try { await restored.admin('restore', 'POST', before050); assert.ok((await restored.admin('state')).family_followups.every(r => r.hidden_at === '')); } finally { await restored.close(); }
    const older = structuredClone(backup); delete older.tables.family_followups;
    const empty = await server();
    try { await empty.admin('restore', 'POST', older); assert.equal((await empty.admin('state')).family_followups.length, 0); } finally { await empty.close(); }
  } finally { await s.close(); }
});

test('Family cần xử lý follows the same rules in PHP', () => {
  assert.equal(execFileSync('php', [path.join(import.meta.dirname, 'followups-sqlite.php')], { encoding: 'utf8' }).trim(), 'ok');
});

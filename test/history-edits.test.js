import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { today } from '../domain.js';

const day = offset => { const d = new Date(today() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
async function server() {
  const dir = mkdtempSync(path.join(tmpdir(), 'fam-history-'));
  const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, HOST: '127.0.0.1', PUBLIC_ORIGIN: '', RENDER_EXTERNAL_URL: '', ACCESS_PASSWORD: '', PORT: '0', DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Startup timed out')), 10000);
    child.stderr.on('data', d => { output += d; });
    child.stdout.on('data', d => { output += d; const match = output.match(/port (\d+)/); if (match) { clearTimeout(timer); resolve('http://127.0.0.1:' + match[1]); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited ' + code + '\n' + output)); });
  });
  const a = async (endpoint, method = 'GET', data, status = 200) => {
    const response = await fetch(base + '/api/' + endpoint, { method, headers: { 'Content-Type': 'application/json', 'X-Fam-Request': '1' }, body: data === undefined ? undefined : JSON.stringify(data) });
    assert.equal(response.status, status, `${method} ${endpoint}: ${await response.clone().text()}`);
    return response.json();
  };
  return { a, async close() { if (child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; } rmSync(dir, { recursive: true, force: true }); } };
}
const member = async (a, id) => (await a('state')).members.find(m => m.id === id);

test('Thu tiền kỳ hiện tại: money for the period already bought keeps the dates and fills Khách mua mới', async () => {
  const f = await server(); try {
    const { a } = f, fam = await a('families', 'POST', { name: 'Family 01', manager_email: 'owner@example.com' }, 201);
    const { id } = await a('members', 'POST', { family_id: fam.id, email: 'moi@example.com', customer_name: 'Khách mới', joined_at: day(0), plan_months: 3, payment_status: 'unpaid', amount: 0, membership_status: 'new' }, 201);
    let m = await member(a, id); const expires = m.expires_at;
    assert.equal(m.joined_at, day(0));
    await a(`members/${id}/payment`, 'POST', { revision: m.renewal_revision + 1, amount: 100000 }, 409);
    await a(`members/${id}/payment`, 'POST', { revision: m.renewal_revision, amount: 0 }, 400);
    await a(`members/${id}/payment`, 'POST', { revision: m.renewal_revision, amount: 100000, payment_status: 'unpaid' }, 400);
    assert.deepEqual(await a(`members/${id}/payment`, 'POST', { revision: m.renewal_revision, amount: 100000, payment_status: 'paid' }), { ok: true, purchase_updated: true });
    m = await member(a, id);
    assert.deepEqual([m.joined_at, m.expires_at, m.payment_status, m.amount], [day(0), expires, 'paid', 100000], 'the dates stay; only the money changes');
    const stats = await a('statistics?month=all');
    assert.deepEqual(stats.new_purchases.rows.map(r => [r.member_id, r.amount, r.payment_status]), [[id, 100000, 'paid']]);
    assert.equal(stats.history_total, 0, 'no renewal was made');
    assert.ok((await a('journal')).entries.some(e => e.action === 'Sửa thanh toán khách'));
  } finally { await f.close(); }
});

test('Thống kê: sửa và xóa lượt gia hạn / mua mới; lượt đã xóa không tính doanh thu và không quay lại', async () => {
  const f = await server(); try {
    const { a } = f, fam = await a('families', 'POST', { name: 'Family 01', manager_email: 'owner@example.com' }, 201);
    const { id } = await a('members', 'POST', { family_id: fam.id, email: 'khach@example.com', customer_name: 'Khách', joined_at: day(-20), expires_at: day(10), plan_months: 1, payment_status: 'paid', amount: 35000, membership_status: 'new' }, 201);
    let m = await member(a, id);
    await a(`members/${id}/renewal`, 'PATCH', { revision: m.renewal_revision, status: 'paid', amount: 35000, paid_at: day(0), note: '', plan_months: 1, apply_now: true });
    m = await member(a, id); const renewedTo = m.expires_at;
    let stats = await a('statistics?month=all');
    const [renewal] = stats.rows, [purchase] = stats.new_purchases.rows;
    assert.deepEqual([stats.selected.amount, stats.new_purchases.selected.amount], [35000, 35000]);

    await a(`renewal-history/${renewal.id}`, 'PATCH', { amount: 35000, paid_at: day(1), note: '' }, 400);
    await a(`renewal-history/${renewal.id}`, 'PATCH', { amount: -1, paid_at: day(0), note: '' }, 400);
    await a(`renewal-history/${renewal.id}`, 'PATCH', { amount: 1.5, paid_at: day(0), note: '' }, 400);
    assert.equal((await a(`renewal-history/${renewal.id}`, 'PATCH', { amount: 30000, paid_at: day(-1), note: 'Giảm giá' })).history.amount, 30000);
    assert.equal((await a('statistics?month=all')).selected.amount, 30000);
    assert.equal((await a(`members/${id}/renewal-history`)).history[0].note, 'Giảm giá');

    await a(`renewal-history/${renewal.id}`, 'DELETE');
    await a(`renewal-history/${renewal.id}`, 'DELETE', undefined, 404);
    await a(`renewal-history/${renewal.id}`, 'PATCH', { amount: 1, paid_at: day(0) }, 404);
    stats = await a('statistics?month=all');
    assert.deepEqual([stats.selected.amount, stats.rows.length, stats.history_total], [0, 0, 0], 'a removed renewal leaves totals and list');
    assert.deepEqual((await a(`members/${id}/renewal-history`)).history, []);
    assert.equal((await member(a, id)).expires_at, renewedTo, 'the customer keeps the renewed dates');

    assert.equal((await a(`new-purchases/${purchase.id}`, 'PATCH', { amount: '40000', payment_status: 'partial', note: 'Còn nợ' })).purchase.payment_status, 'partial');
    await a(`new-purchases/${purchase.id}`, 'PATCH', { amount: 1, payment_status: 'later' }, 400);
    await a(`new-purchases/${purchase.id}`, 'DELETE');
    m = await member(a, id);
    await a(`members/${id}`, 'PATCH', { email: m.email, customer_name: m.customer_name, contact: 'Zalo mới', joined_at: m.joined_at, expires_at: m.expires_at, payment_status: m.payment_status, amount: m.amount, note: m.note, plan_months: m.plan_months, membership_status: 'new' });
    stats = await a('statistics?month=all');
    assert.deepEqual([stats.new_purchases.rows.length, stats.new_purchases.selected.amount], [0, 0], 'editing the customer does not bring the purchase back');
    const actions = (await a('journal')).entries.map(e => e.action);
    for (const action of ['Sửa lượt gia hạn', 'Xóa lượt gia hạn', 'Sửa lượt mua mới', 'Xóa lượt mua mới']) assert.ok(actions.includes(action), action);
  } finally { await f.close(); }
});

test('sao lưu giữ lượt đã xóa; file cũ chưa có deleted_at vẫn khôi phục được', async () => {
  const f = await server(), target = await server(), older = await server(); try {
    const { a } = f, fam = await a('families', 'POST', { name: 'Family 01', manager_email: 'owner@example.com' }, 201);
    for (const [n, mail] of [[1, 'mot@example.com'], [2, 'hai@example.com']]) await a('members', 'POST', { family_id: fam.id, email: mail, customer_name: 'Khách ' + n, joined_at: day(-n), plan_months: 1, payment_status: 'paid', amount: n * 10000, membership_status: 'new' }, 201);
    const rows = (await a('statistics?month=all')).new_purchases.rows;
    await a(`new-purchases/${rows.find(r => r.amount === 20000).id}`, 'DELETE');
    const backup = await a('backup');
    assert.ok(backup.tables.new_purchase_history.every(r => 'deleted_at' in r));
    await target.a('restore', 'POST', backup);
    assert.equal((await target.a('statistics?month=all')).new_purchases.selected.amount, 10000, 'the removal survives a restore');
    const legacy = structuredClone(backup);
    for (const table of ['renewal_history', 'new_purchase_history']) legacy.tables[table] = legacy.tables[table].map(({ deleted_at, ...row }) => row);
    await older.a('restore', 'POST', legacy);
    assert.equal((await older.a('statistics?month=all')).new_purchases.selected.amount, 30000, 'rows from a file without deleted_at are live');
  } finally { await f.close(); await target.close(); await older.close(); }
});

const php = spawnSync('php', ['-m'], { encoding: 'utf8' });
test('PHP rules for Thống kê sửa/xóa and Thu tiền match the Node build (SQLite logic check)', { skip: php.status === 0 && /pdo_sqlite/i.test(php.stdout) ? false : 'php with pdo_sqlite is not installed' }, () => {
  assert.equal(execFileSync('php', [path.join(import.meta.dirname, 'history-edits-sqlite.php')], { encoding: 'utf8' }).trim(), 'ok');
});

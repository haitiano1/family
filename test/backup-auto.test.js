import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BACKUP_ENC_FORMAT, backupKey, openBackup, sealBackup } from '../backup-crypto.js';

const root = path.join(import.meta.dirname, '..');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const TOKEN = '123456789:AAEgoodtokengoodtokengoodtoken12', PASSWORD = 'mat-khau-sao-luu';

async function server(environment = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fam-backup-'));
  const child = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PUBLIC_ORIGIN: '', RENDER_EXTERNAL_URL: '', ACCESS_PASSWORD: '', PORT: '0', DATA_DIR: dir, ...environment }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  return { base, admin, close: async () => { child.kill(); await once(child, 'exit'); } };
}
// A Telegram stand-in: JSON calls and the multipart sendDocument upload.
async function telegramStub() {
  const calls = [];
  const stub = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks), [, token, method] = req.url.match(/^\/bot([^/]+)\/(\w+)$/) || [];
    let params = {};
    if (method === 'sendDocument') {
      const form = await new Request('http://stub/', { method: 'POST', headers: { 'content-type': req.headers['content-type'] }, body: raw }).formData();
      const file = form.get('document'); params = { chat_id: form.get('chat_id'), caption: form.get('caption'), name: file.name, text: await file.text() };
    } else if (raw.length) params = JSON.parse(raw.toString());
    calls.push({ token, method, params });
    const reply = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (token !== TOKEN) return reply(401, { ok: false, description: 'Unauthorized' });
    if (method === 'getMe') return reply(200, { ok: true, result: { username: 'haishop_bot' } });
    if (method === 'getUpdates') return reply(200, { ok: true, result: [{ update_id: 1, message: { chat: { id: 777, type: 'private', first_name: 'Hải' }, text: '/start' } }] });
    return reply(200, { ok: true, result: {} });
  });
  stub.listen(0, '127.0.0.1'); await once(stub, 'listening');
  return { calls, api: `http://127.0.0.1:${stub.address().port}`, documents: () => calls.filter(c => c.method === 'sendDocument'), close: () => new Promise(r => stub.close(r)) };
}

test('encrypted backup: opens only with its password', () => {
  const salt = Buffer.alloc(16, 7), sealed = sealBackup({ format: 'family-customer-backup', note: 'Hải' }, backupKey(PASSWORD, salt), salt);
  assert.equal(sealed.format, BACKUP_ENC_FORMAT); assert.equal(JSON.stringify(sealed).includes('Hải'), false);
  assert.deepEqual(openBackup(sealed, PASSWORD, fail), { format: 'family-customer-backup', note: 'Hải' });
  assert.throws(() => openBackup(sealed, 'sai-mat-khau', fail), /Mật khẩu sao lưu không đúng/);
  assert.throws(() => openBackup(sealed, '', fail), /nhập mật khẩu sao lưu/);
  assert.throws(() => openBackup({ ...sealed, iterations: 10 }, PASSWORD, fail), /không hợp lệ/);
  const broken = Buffer.from(sealed.data, 'base64'); broken[3] ^= 1;
  assert.throws(() => openBackup({ ...sealed, data: broken.toString('base64') }, PASSWORD, fail), /Mật khẩu sao lưu không đúng/);
});

const php = spawnSync('php', ['-m'], { encoding: 'utf8' }), phpReady = php.status === 0 && /pdo_sqlite/i.test(php.stdout) && /openssl/i.test(php.stdout);
test('PHP and Node read each other\'s encrypted backups; PHP schedule and upload', { skip: phpReady ? false : 'php with pdo_sqlite and openssl is not installed' }, () => {
  const script = path.join(import.meta.dirname, 'backup-auto-sqlite.php');
  assert.equal(execFileSync('php', [script], { encoding: 'utf8' }).trim().split('\n').at(-1), 'ok');
  const fromPhp = JSON.parse(execFileSync('php', [script, 'seal', PASSWORD, JSON.stringify({ format: 'family-customer-backup', name: 'Hải Premium' })], { encoding: 'utf8' }));
  assert.deepEqual(openBackup(fromPhp, PASSWORD, fail), { format: 'family-customer-backup', name: 'Hải Premium' });
  const salt = Buffer.alloc(16, 3), fromNode = sealBackup({ format: 'family-customer-backup', name: 'Hải Premium' }, backupKey(PASSWORD, salt), salt);
  assert.deepEqual(JSON.parse(execFileSync('php', [script, 'open', PASSWORD], { input: JSON.stringify(fromNode), encoding: 'utf8' })), { format: 'family-customer-backup', name: 'Hải Premium' });
  assert.match(JSON.parse(execFileSync('php', [script, 'open', 'sai-mat-khau'], { input: JSON.stringify(fromNode), encoding: 'utf8' })).error, /Mật khẩu sao lưu không đúng/);
});

test('Sao lưu tự động: settings, daily upload to Telegram, restore of the encrypted file', async () => {
  const tg = await telegramStub();
  const f = await server({ FAMILY_TELEGRAM_API: tg.api, FAMILY_BACKUP_TICK_MS: '200' });
  let g;
  try {
    const a = f.admin;
    assert.deepEqual((await a('state')).backup_auto, { enabled: false, hour: 2, has_password: false, telegram: false, runner: 'server', last_at: '', last_size: 0, last_error: '', last_error_at: '' });
    await a('backup-auto', 'POST', { enabled: true, hour: 0, password: '' }, 400);
    await a('backup-auto', 'POST', { enabled: false, hour: 0, password: 'ngan' }, 400);
    await a('backup-auto', 'POST', { enabled: false, hour: 30, password: '' }, 400);
    await a('backup-auto', 'POST', { enabled: true, hour: 0, password: PASSWORD }, 409);
    await a('backup-auto/send', 'POST', {}, 409);
    await a('telegram', 'POST', { token: TOKEN });
    await a('accounts', 'POST', { email: 'owner01@example.com', note: '' }, 201);
    // Saved with the hour already passed (0h): the timer sends today's backup by itself, once.
    const saved = await a('backup-auto', 'POST', { enabled: true, hour: 0, password: PASSWORD });
    assert.equal(saved.backup_auto.enabled, true); assert.equal(saved.backup_auto.has_password, true);
    for (let i = 0; i < 50 && !tg.documents().length; i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 800));
    assert.equal(tg.documents().length, 1, 'one backup a day');
    const doc = tg.documents()[0].params;
    assert.equal(doc.chat_id, '777'); assert.match(doc.name, /^sao-luu-\d{4}-\d{2}-\d{2}\.enc\.json$/); assert.match(doc.caption, /Sao lưu tự động/);
    assert.equal(doc.text.includes('owner01@example.com'), false, 'the file is encrypted');
    const envelope = JSON.parse(doc.text), data = openBackup(envelope, PASSWORD, fail);
    assert.equal(data.format, 'family-customer-backup'); assert.equal(data.tables.accounts[0].email, 'owner01@example.com');
    const state = await a('state');
    assert.equal(state.backup_auto.last_size, Buffer.byteLength(doc.text)); assert.equal(state.backup_auto.last_error, '');
    assert.equal(JSON.stringify(state).includes(data.tables.lookup_settings.find(r => r.name === 'backup_key').value), false, 'the key never reaches the admin page');
    // Gửi ngay: one more file, marked as such.
    const now = await a('backup-auto/send', 'POST', {});
    assert.equal(now.ok, true); assert.equal(tg.documents().length, 2); assert.match(tg.documents()[1].params.caption, /gửi ngay/);
    // Restore into an empty app: the password is asked, a wrong one refused.
    g = await server({});
    assert.match((await g.admin('restore', 'POST', envelope, 400)).error, /nhập mật khẩu sao lưu/);
    assert.match((await g.admin('restore', 'POST', { ...envelope, password: 'sai-mat-khau' }, 400)).error, /Mật khẩu sao lưu không đúng/);
    await g.admin('restore', 'POST', { ...envelope, password: PASSWORD });
    assert.equal((await g.admin('state')).accounts[0].email, 'owner01@example.com');
    // The settings came back with the data: the new app goes on sending with the same password.
    assert.equal((await g.admin('state')).backup_auto.has_password, true);
  } finally { await f.close(); if (g) await g.close(); await tg.close(); }
});

test('Đồng bộ nhẹ: the state answers 304 while nothing changed', async () => {
  const f = await server({});
  try {
    const get = headers => fetch(f.base + '/api/state', { headers: { 'X-Fam-Request': '1', ...headers } });
    const first = await get(), tag = first.headers.get('etag'); assert.equal(first.status, 200); assert.ok(tag);
    assert.equal((await get({ 'If-None-Match': tag })).status, 304);
    assert.equal((await get({ 'If-None-Match': 'W/' + tag.replace(/"$/, '-gzip"') })).status, 304, 'a tag changed by a proxy still matches');
    await f.admin('accounts', 'POST', { email: 'owner02@example.com', note: '' }, 201);
    const after = await get({ 'If-None-Match': tag }); assert.equal(after.status, 200); assert.notEqual(after.headers.get('etag'), tag);
  } finally { await f.close(); }
});

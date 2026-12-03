import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { parseTrialText, secretKey, totpCode, trialDays, trialGroupText, trialDay, trialMoveRows } from '../public/trial.js';
import { totp } from '../vault-crypto.js';

// Made-up accounts in the shapes sellers send: spaces and tabs mixed, keys in groups of 4 or compact.
test('Nháp trial reads every account line into the right columns', () => {
  const text = [
    'lantran84@gmail.com tran2688\tujzd egxd ncf3 2epf 3dho dzdo cis2 jhtl',
    'minhhoang53@gmail.com\thoang6140\tmxge dn73 u55x tplp ft7v 4seh 2kvj 72ce',
    'thupham27@gmail.com pham5552w75e fr6e dt4s ywb5 wkh7 dnsi pzz7 fk4z', // separator lost: first key group glued to the password
    'quangle34@gmail.com|le2019|quangle.kp@outlook.com|3R2WYOJFLJOOA7LQSAJ2XUID5ZZZZG6Z',
    'ngocvu71@gmail.com;vu5337;ngocvu.kp@gmail.com',
    'baodang38@gmail.com,dang7819,+84901234567',
    'huydo80@gmail.com:do7298',
    '12. maibui51@gmail.com bui2011 otpauth://totp/Google:maibui51@gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=Google',
    'khanhngo25@gmail.com abcd ujzd egxd ncf3 2epf 3dho dzdo cis2 jhtl', // a 4-letter password before the 8 key groups
    'tuanly23@gmail.com ly4744​\tvsun ghnp yftu qbwf c4v2 r7bn e3cl vi6j', // spaces copied from Word
    'Email | Password | 2FA',
    '   '
  ].join('\r\n');
  const { rows, skipped } = parseTrialText(text);
  assert.equal(skipped, 1, 'the header line has no Gmail');
  assert.deepEqual(rows.map(r => [r.email, r.password, r.recovery, r.secret, r.extras]), [
    ['lantran84@gmail.com', 'tran2688', '', 'ujzd egxd ncf3 2epf 3dho dzdo cis2 jhtl', []],
    ['minhhoang53@gmail.com', 'hoang6140', '', 'mxge dn73 u55x tplp ft7v 4seh 2kvj 72ce', []],
    ['thupham27@gmail.com', 'pham5552', '', 'w75e fr6e dt4s ywb5 wkh7 dnsi pzz7 fk4z', []],
    ['quangle34@gmail.com', 'le2019', 'quangle.kp@outlook.com', '3R2WYOJFLJOOA7LQSAJ2XUID5ZZZZG6Z', []],
    ['ngocvu71@gmail.com', 'vu5337', 'ngocvu.kp@gmail.com', '', []],
    ['baodang38@gmail.com', 'dang7819', '', '', ['+84901234567']],
    ['huydo80@gmail.com', 'do7298', '', '', []],
    ['maibui51@gmail.com', 'bui2011', '', 'JBSWY3DPEHPK3PXP', []],
    ['khanhngo25@gmail.com', 'abcd', '', 'ujzd egxd ncf3 2epf 3dho dzdo cis2 jhtl', []],
    ['tuanly23@gmail.com', 'ly4744', '', 'vsun ghnp yftu qbwf c4v2 r7bn e3cl vi6j', []]
  ]);
  assert.equal(secretKey('ggrk d3av cynm 5y7c jo4r fojw ppnn ieun'), 'GGRKD3AVCYNM5Y7CJO4RFOJWPPNNIEUN');
  assert.equal(secretKey('karlborij3881'), '', 'a password is not a key');
  assert.equal(secretKey('123456'), '', 'a 6-digit code is not a key');
});

test('Nháp trial 2FA codes match RFC 6238 and the account vault', () => {
  const rfc = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) assert.equal(totpCode(rfc, seconds * 1000), code);
  assert.equal(totpCode('ggrk d3av cynm 5y7c jo4r fojw ppnn ieun', 1e12), totpCode('GGRKD3AVCYNM5Y7CJO4RFOJWPPNNIEUN', 1e12), 'groups and case do not matter');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  for (let i = 0; i < 200; i++) {
    const secret = [...randomBytes(32)].map(b => alphabet[b & 31]).join(''), now = Date.now() + i * 7919000;
    assert.equal(totpCode(secret, now), totp({ secret, algorithm: 'SHA1', period: 30 }, now).code);
  }
});

test('Nháp trial statistics group ticked accounts by Vietnam day and copy them tab-separated', () => {
  const rows = [
    { id: 1, email: 'a@gmail.com', password: 'pa', recovery: '', secret: 'ujzd egxd ncf3 2epf', extras: [], status: 'done', status_at: '2026-12-02T16:59:00.000Z', note: '' },
    { id: 2, email: 'b@gmail.com', password: 'pb', recovery: 'b.kp@gmail.com', secret: '', extras: [], status: 'done', status_at: '2026-12-02T17:01:00.000Z', note: 'YouTube trial' },
    { id: 3, email: 'c@gmail.com', password: 'pc', recovery: '', secret: '', extras: [], status: 'error', status_at: '2026-12-03T01:00:00.000Z', note: 'Sai mật khẩu' },
    { id: 4, email: 'd@gmail.com', password: 'pd', recovery: '', secret: '', extras: [], status: '', status_at: '', note: '' }
  ];
  assert.equal(trialDay('2026-12-02T16:59:00.000Z'), '2026-12-02');
  assert.equal(trialDay('2026-12-02T17:01:00.000Z'), '2026-12-03', 'midnight in Vietnam starts the new day');
  const days = trialDays(rows);
  assert.deepEqual(days.map(d => [d.key, d.rows.map(r => r.id)]), [['2026-12-03', [2, 3]], ['2026-12-02', [1]]]);
  assert.deepEqual(trialGroupText(days[0].rows, 'done'), { count: 1, lines: 'b@gmail.com\tpb\tb.kp@gmail.com\tYouTube trial', mails: 'b@gmail.com' });
  assert.deepEqual(trialGroupText(days[0].rows, 'error'), { count: 1, lines: 'c@gmail.com\tpc\tSai mật khẩu', mails: 'c@gmail.com' });
  assert.deepEqual(trialGroupText(days[1].rows, 'done'), { count: 1, lines: 'a@gmail.com\tpa\tujzd egxd ncf3 2epf', mails: 'a@gmail.com' });
  const back = parseTrialText(trialGroupText(days[0].rows, 'done').lines).rows[0];
  assert.deepEqual([back.email, back.password, back.recovery], ['b@gmail.com', 'pb', 'b.kp@gmail.com'], 'copied lines paste back into the sheet');
});

test('Nháp trial moves picked accounts to the bottom of the other flow, keeping their ticks and notes', () => {
  const row = (id, email, extra = {}) => ({ id, email, password: 'p' + id, recovery: '', secret: '', extras: [], status: '', status_at: '', note: '', hidden: false, ...extra });
  const source = [row(1, 'a@gmail.com'), row(2, 'b@gmail.com', { status: 'done', status_at: '2026-12-03T02:00:00.000Z', note: 'ok' }), row(3, 'c@gmail.com'), row(4, 'D@gmail.com')];
  const target = [row(7, 'x@gmail.com'), row(9, 'd@gmail.com', { status: 'error', status_at: '2026-12-01T02:00:00.000Z', hidden: true })];
  const result = trialMoveRows(source, target, [2, 3, 4]);
  assert.deepEqual(result.source.map(r => r.email), ['a@gmail.com', 'D@gmail.com'], 'a Gmail the other flow already has stays');
  assert.deepEqual(result.skipped.map(r => r.id), [4]);
  assert.deepEqual(result.target.map(r => [r.id, r.email]), [[7, 'x@gmail.com'], [9, 'd@gmail.com'], [10, 'b@gmail.com'], [11, 'c@gmail.com']], 'appended at the bottom with new numbers');
  assert.deepEqual([result.target[2].status, result.target[2].status_at, result.target[2].note, result.target[2].hidden], ['done', '2026-12-03T02:00:00.000Z', 'ok', false]);
  assert.equal(trialMoveRows(source, target, []).moved.length, 0);
});

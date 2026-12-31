import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { trialAdvView, trialReport, trialKeyIssue, trialKeyTypo, parseTrialText, trialImportPlan, secretKey, totpCode, trialDays, trialGroupText, trialDay, trialMoveRows, trialFlowsFrom, trialSlug, trialKhoItem, trialSwitchRows, trialSwitchLabel, TRIAL_CUSTOM_MAX, TRIAL_SWITCH_DAYS, TRIAL_SWITCH_FLOW, TRIAL_KEPT_FLOW, TRIAL_KEEP_DAYS, trialKeptLeft, trialKeptRows, TRIAL_FLOWS } from '../public/trial.js';
import { trialRows } from '../public/trial-store.js';
import { normalizeTotp } from '../vault-crypto.js';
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

test('Thêm chữ đã gõ vào bảng: the preview lists what will be added and why each other line is left out', () => {
  const existing = [
    { id: 1, email: 'co.san@gmail.com', status: '', status_at: '' },
    { id: 2, email: 'Da.Xong@gmail.com', status: 'done', status_at: '2026-12-04T03:00:00.000Z' },
    { id: 3, email: 'loi@gmail.com', status: 'error', status_at: '2026-12-05T16:30:00.000Z' }
  ];
  const text = ['moi1@gmail.com matkhau1 khoiphuc1@gmail.com', '', 'không có mail ở dòng này', 'CO.SAN@gmail.com mk', 'da.xong@gmail.com|mk', 'loi@gmail.com mk',
    'moi2@gmail.com|mk2|GGRKD3AVCYNM5Y7CJO4RFOJWPPNNIEUN', 'Moi1@gmail.com khac', 'moi3@gmail.com', 'moi4@gmail.com'].join('\r\n');
  const plan = trialImportPlan(text, existing, 5);
  assert.deepEqual(plan.add.map(r => r.email), ['moi1@gmail.com', 'moi2@gmail.com'], 'two fit under the limit of 5 rows');
  assert.deepEqual(plan.add.map(r => [r.password, r.recovery, r.secret]), [['matkhau1', 'khoiphuc1@gmail.com', ''], ['mk2', '', 'GGRKD3AVCYNM5Y7CJO4RFOJWPPNNIEUN']]);
  assert.deepEqual(plan.skip.map(x => [x.email || x.line, x.reason]), [
    ['không có mail ở dòng này', 'no-email'], ['CO.SAN@gmail.com', 'sheet'], ['da.xong@gmail.com', 'stats'], ['loi@gmail.com', 'stats'],
    ['Moi1@gmail.com', 'repeat'], ['moi3@gmail.com', 'over'], ['moi4@gmail.com', 'over']
  ]);
  assert.deepEqual(plan.skip.filter(x => x.reason === 'stats').map(x => x.status), ['done', 'error']);
  // The same rows as the parser reads; nothing to add from an empty text.
  assert.deepEqual(trialImportPlan(text, []).add, parseTrialText(text).rows.filter((r, i, all) => all.findIndex(x => x.email.toLowerCase() === r.email.toLowerCase()) === i));
  assert.deepEqual(trialImportPlan(' \n\n', existing), { add: [], skip: [] });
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

// Luồng: the two built-in flows (renamed in 0.34.0 or not) come first, then flows added with + Thêm luồng.
test('Nháp trial lists built-in flows, then added flows in the order made', () => {
  const plain = trialFlowsFrom({});
  assert.deepEqual(Object.keys(plain), ['mine', 'others', 'kept']);
  assert.equal(plain.mine.name, 'Bên tôi');
  assert.equal(plain.constructor, undefined, 'a key from the address bar is never a flow by accident');
  // 0.34.0 kept only renamed built-in flows here, in the same shape.
  const renamed = trialFlowsFrom({ mine: { name: '  Shop Hải ', hint: '' }, others: { name: '', hint: 'Nhờ làm' } });
  assert.deepEqual([renamed.mine.name, renamed.mine.hint, renamed.others.name, renamed.others.hint], ['Shop Hải', '', 'Làm cho người khác', 'Nhờ làm']);
  const flows = trialFlowsFrom({
    cmb2x9k1ab: { name: 'Làm cho CTV', hint: '', custom: true, at: 20 },
    cmb2x9k0zz: { name: 'Khách lẻ', hint: 'Nhóm Zalo', custom: true, at: 10 },
    flows: { name: 'not a flow', custom: true, at: 1 }, archive: { name: 'not a flow', custom: true, at: 2 },
    cmb2x9k2cd: { name: '   ', custom: true, at: 30 }, cmb2x9k3ef: { name: 'no marker', at: 40 }
  });
  assert.deepEqual(Object.entries(flows).map(([key, f]) => [key, f.name, f.custom]), [
    ['mine', 'Bên tôi', false], ['others', 'Làm cho người khác', false], ['kept', 'Lưu trữ', false], ['cmb2x9k0zz', 'Khách lẻ', true], ['cmb2x9k1ab', 'Làm cho CTV', true]]);
  const many = Object.fromEntries(Array.from({ length: TRIAL_CUSTOM_MAX + 3 }, (_, i) => ['cflow' + String(i).padStart(3, '0'), { name: 'Luồng ' + i, custom: true, at: i }]));
  assert.equal(Object.keys(trialFlowsFrom(many)).length, 3 + TRIAL_CUSTOM_MAX);
});

test('Nháp trial names export files after the flow', () => {
  assert.equal(trialSlug('Bên tôi'), 'ben-toi');
  assert.equal(trialSlug('Làm cho người khác'), 'lam-cho-nguoi-khac');
  assert.equal(trialSlug('Đơn CTV #2 — tháng 12'), 'don-ctv-2-thang-12');
  assert.equal(trialSlug('***'), '');
});

test('Đưa về Kho sends what the Kho can take and keeps the rest in the note', () => {
  // Made-up accounts only.
  const row = (extra = {}) => ({ id: 1, email: ' Demo.Kho@gmail.com ', password: ' pass with spaces ', recovery: 'khoiphuc@gmail.com', secret: 'ggrk d3av cynm 5y7c jo4r fojw ppnn ieun', extras: ['+84 900 000 000'], status: 'done', status_at: '2026-12-04T18:30:00.000Z', note: 'xong sáng', hidden: false, ...extra });
  const item = trialKhoItem(row());
  assert.deepEqual(item, { email: 'Demo.Kho@gmail.com', password: ' pass with spaces ', totp: 'GGRKD3AVCYNM5Y7CJO4RFOJWPPNNIEUN', recovery_email: 'khoiphuc@gmail.com', note: 'xong sáng · +84 900 000 000', family_note: 'xong sáng', trial_date: '2026-12-05' });
  // The Ghi chú column alone becomes the Family's note (0.47.0); extra columns and leftovers stay in the Kho Note.
  assert.equal(trialKhoItem(row({ note: '  trial 21h07 ', recovery: 'so dien thoai 0900' })).family_note, 'trial 21h07');
  assert.equal(trialKhoItem(row({ note: '' })).family_note, '');
  assert.equal(normalizeTotp(item.totp).secret, item.totp, 'the Kho accepts the key as sent');
  // A recovery that is not an email and a key the Kho cannot read go into the note instead of failing the row.
  const odd = trialKhoItem(row({ recovery: 'so dien thoai 0900', secret: 'ABCDEFGHIJKLMNOPQ', note: '', extras: [] }));
  assert.equal(odd.recovery_email, ''); assert.equal(odd.totp, ''); assert.equal(odd.note, 'Khôi phục: so dien thoai 0900 · 2FA: ABCDEFGHIJKLMNOPQ');
  assert.throws(() => normalizeTotp('ABCDEFGHIJKLMNOPQ'), 'that key is one the Kho refuses');
  assert.equal(trialKhoItem(row({ secret: 'otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&period=60' })).totp, 'otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&period=60');
  assert.equal(trialKhoItem(row({ status_at: '' })).trial_date, '');
  assert.equal(trialKhoItem(row({ note: 'x'.repeat(500), extras: ['y'.repeat(600)] })).note.length, 1000);
  // A row that went to the Kho keeps its Family link through saves and merges; other rows stay as they were.
  assert.deepEqual(trialRows([{ ...row(), id: 2, family_id: 7, kho_at: '2026-12-05T03:00:00.000Z' }, { ...row(), id: 3, family_id: 0, kho_at: 'x' }]).map(r => [r.id, r.family_id, r.kho_at]), [[2, 7, '2026-12-05T03:00:00.000Z'], [3, undefined, undefined]]);
});

test('Đổi Family lists the ✓ accounts of the last month that no Family with customers uses', () => {
  // Made-up accounts only. Today 06/12/2026 (Vietnam); ✓ times in UTC as Nháp trial saves them.
  const row = (id, email, status_at, extra = {}) => ({ id, email, password: 'p', recovery: '', secret: '', extras: [], status: 'done', status_at, note: '', hidden: false, ...extra });
  const family = { id: 1, manager_email: 'chu.cu@gmail.com' };
  const families = [family, { id: 2, manager_email: 'da.co.khach@gmail.com' }, { id: 3, manager_email: 'kho.trong@gmail.com' }];
  const members = [{ family_id: 1, email: 'khach.f1@gmail.com' }, { family_id: 2, email: 'khach.f2@gmail.com' }];
  const flows = [
    { key: 'mine', name: 'Bên tôi', rows: [
      row(1, 'cu.hon@gmail.com', '2026-12-01T02:00:00.000Z'),
      row(2, 'Moi.Nhat@Gmail.com ', '2026-12-05T14:07:00.000Z', { note: 'trial 21h07' }),
      row(3, 'chu.cu@gmail.com', '2026-12-05T01:00:00.000Z'), // the Family's own mail
      row(4, 'khach.f1@gmail.com', '2026-12-05T01:00:00.000Z'), // one of its customers
      row(5, 'da.co.khach@gmail.com', '2026-12-05T01:00:00.000Z'), // owns a Family with customers
      row(11, 'kho.chua.ghep@gmail.com', '2026-12-05T02:00:00.000Z', { kho_at: '2026-12-05T03:00:00.000Z' }), // sent to the Kho
      row(6, 'kho.trong@gmail.com', '2026-12-04T01:00:00.000Z', { family_id: 3, hidden: true }), // Đưa về Kho made it, still empty: in the Kho, so left out (0.66.2)
      row(7, 'chua.xong@gmail.com', '', { status: '' }), row(8, 'loi@gmail.com', '2026-12-05T01:00:00.000Z', { status: 'error' }),
      row(9, 'qua.cu@gmail.com', '2026-11-04T01:00:00.000Z'), row(10, 'khong-phai-mail', '2026-12-05T01:00:00.000Z')] },
    { key: 'others', name: 'Làm cho người khác', rows: [row(1, 'moi.nhat@gmail.com', '2026-12-05T15:00:00.000Z'), row(2, 'nguoi.khac@gmail.com', '2026-12-06T01:00:00.000Z')] },
    { key: 'cempty12345', name: 'Trống', rows: [] }];
  const groups = trialSwitchRows(flows, { family, families, members, today: '2026-12-06' });
  assert.deepEqual(groups.map(g => [g.key, g.name, g.rows.map(r => r.id)]), [['mine', 'Bên tôi', [2, 1]], ['others', 'Làm cho người khác', [2]]], 'newest first, once per Gmail, nothing already in the Kho, empty flows left out');
  assert.equal(TRIAL_SWITCH_DAYS, 31);
  assert.equal(TRIAL_SWITCH_FLOW, 'mine', 'the dialog lists Bên tôi only: accounts made for others are not for the shop\'s Families');
  assert.deepEqual(trialSwitchRows(flows, { family, families, members, today: '2026-12-05' })[0].rows.map(r => r.id), [2, 1, 9], '04/11 is still within a month of 05/12');
  assert.equal(trialSwitchLabel(flows[0].rows[1]), 'moi.nhat@gmail.com · ✓ 21:07 05/12 · trial 21h07');
  assert.equal(trialSwitchLabel(row(1, 'a@gmail.com', 'x')), 'a@gmail.com');
});

test('Lưu trữ counts 45 days down from kept_at, then the row leaves', () => {
  const at = '2026-12-01T03:00:00.000Z'; // 10:00 on 01/12 in Vietnam
  assert.deepEqual([TRIAL_KEPT_FLOW, TRIAL_KEEP_DAYS, TRIAL_FLOWS.kept.name], ['kept', 45, 'Lưu trữ']);
  assert.deepEqual(['2026-12-01', '2026-12-02', '2027-01-14', '2027-01-15'].map(day => trialKeptLeft({ kept_at: at }, day)), [45, 44, 1, 0]);
  const { rows, changed } = trialKeptRows([{ id: 1, kept_at: at }, { id: 2, kept_at: '2026-10-01T03:00:00.000Z' }, { id: 3 }], '2026-12-02T03:00:00.000Z');
  assert.ok(changed); assert.deepEqual(rows.map(r => [r.id, r.kept_at]), [[1, at], [3, '2026-12-02T03:00:00.000Z']], 'past 45 days gone; no kept_at starts now');
  assert.equal(trialKeptRows([{ id: 1, kept_at: at }], '2026-12-02T03:00:00.000Z').changed, false);
  assert.equal(trialRows([{ id: 1, email: 'a@b.co', kept_at: at }])[0].kept_at, at, 'kept_at survives the store');
});

test('Không lưu data (0.54.0): a flow can be marked so deletions keep nothing; Lưu trữ cannot', () => {
  const flows = trialFlowsFrom({ others: { name: 'Người khác', hint: '', nokeep: true }, kept: { nokeep: true }, cabc12345: { name: 'Nhanh', hint: '', custom: true, at: 1, nokeep: true }, cdef67890: { name: 'Thường', hint: '', custom: true, at: 2 } });
  assert.equal(flows.mine.nokeep, false); assert.equal(flows.others.nokeep, true); assert.equal(flows.kept.nokeep, false);
  assert.equal(flows.cabc12345.nokeep, true); assert.equal(flows.cdef67890.nokeep, false);
});

test('Mốc (0.56.0): a row keeps its divider time through the store', async () => {
  const { trialRows } = await import('../public/trial-store.js');
  assert.equal(trialRows([{ id: 1, email: 'a.demo@example.com', mark_at: '2026-12-09T16:07:00.000Z' }])[0].mark_at, '2026-12-09T16:07:00.000Z');
  assert.equal('mark_at' in trialRows([{ id: 2, email: 'b.demo@example.com', mark_at: 5 }])[0], false);
});

test('Cảnh báo khóa 2FA (0.58.0): a key with a wrong letter or one too many/few is flagged; real keys are not', () => {
  const good = 'ggrk d3av cynm 5y7c jo4r fojw ppnn ieun';
  for (const key of [good, 'JBSWY3DPEHPK3PXP', good.replace(/ /g, '').toUpperCase()]) assert.equal(trialKeyIssue(key), '', key);
  assert.match(trialKeyIssue(good.slice(0, -1)), /thiếu hoặc thừa/);
  assert.match(trialKeyIssue(good + 'a'), /thiếu hoặc thừa/);
  assert.match(trialKeyIssue('ggrk d3av cynm 5y1c jo4r fojw ppnn ieun'), /ký tự không hợp lệ: 1/);
  assert.match(trialKeyIssue('abcd efgh'), /quá ngắn/);
  assert.match(trialKeyTypo('ggrk d3av cynm 5y1c jo4r fojw ppnn ieun'), /không hợp lệ/);
  for (const text of ['noahqifa1115', 'sebastianijeka4754', 'khach.demo@gmail.com', '0872811807', 'Ghi chú bình thường']) assert.equal(trialKeyTypo(text), '', text);
});

test('Không hết hạn (0.59.0): a Lưu trữ account marked forever is never dropped', async () => {
  const { trialKeptRows } = await import('../public/trial.js');
  const old = '2026-01-01T00:00:00.000Z', rows = [{ id: 1, email: 'a.demo@example.com', kept_at: old, forever: true }, { id: 2, email: 'b.demo@example.com', kept_at: old }];
  const result = trialKeptRows(rows, '2026-12-10T00:00:00.000Z');
  assert.deepEqual(result.rows.map(r => r.id), [1]); assert.equal(result.changed, true);
  const { trialRows } = await import('../public/trial-store.js');
  assert.equal(trialRows([{ id: 3, email: 'c.demo@example.com', forever: true }])[0].forever, true);
  assert.equal('forever' in trialRows([{ id: 4, email: 'd.demo@example.com', forever: 'yes' }])[0], false);
});

test('Tìm kiếm nâng cao: order and filter by trial day; the partner report never carries a login detail', () => {
  const row = (email, status, status_at) => ({ row: { email, password: 'MATKHAU', recovery: 'kp@secret.vn', secret: 'KHOA2FA', extras: ['THEM'], note: 'GHICHU', status, status_at }, flowName: 'TENLUONG' });
  const hits = [row('b@gmail.com', 'done', '2026-12-22T03:00:00Z'), { missing: 'mat@gmail.com' }, row('a@gmail.com', 'done', '2026-12-21T03:00:00Z'),
    row('loi@gmail.com', 'error', '2026-12-20T03:00:00Z'), row('c@gmail.com', 'done', '2027-01-02T03:00:00Z'), row('moi@gmail.com', '', ''),
    // The same mail in two places: ✗ first, ✓ later.
    row('lai@gmail.com', 'error', '2026-12-19T03:00:00Z'), row('lai@gmail.com', 'done', '2026-12-21T18:00:00Z')];
  const mails = list => list.map(h => h.missing || h.row.email).join(' ').replaceAll('@gmail.com', '');
  assert.equal(mails(trialAdvView(hits)), 'b mat a loi c moi lai lai');
  assert.equal(mails(trialAdvView(hits, 'old')), 'a b lai c mat loi moi lai', 'by year too; without a day last; 18:00Z is the next day in Vietnam');
  assert.equal(mails(trialAdvView(hits, 'new')), 'c b lai a mat loi moi lai');
  assert.equal(mails(trialAdvView(hits, 'paste', '2026-12-22')), 'b lai');
  assert.equal(mails(trialAdvView(hits, 'paste', 'none')), 'mat loi moi lai');
  const report = trialReport(hits, 'old', '', Date.parse('2026-12-31T03:00:00Z'));
  assert.deepEqual(report, ['BÁO CÁO KẾT QUẢ TRIAL', 'Ngày lập: 31/12/2026', '', 'Tổng số 4 mail', 'Ngoài ra: 1 lỗi, 1 chưa làm, 1 không thấy', '',
    'SỐ MAIL THEO NGÀY TRIAL', '- 21/12/2026: 1', '- 22/12/2026: 2', '- 02/01/2027: 1', '',
    'TỔNG SỐ 4 MAIL', 'a@gmail.com - 21/12/2026', 'b@gmail.com - 22/12/2026', 'lai@gmail.com - 22/12/2026', 'c@gmail.com - 02/01/2027', '',
    'LỖI (1)', 'loi@gmail.com', '', 'CHƯA LÀM (1)', 'moi@gmail.com', '', 'KHÔNG THẤY (1)', 'mat@gmail.com']);
  assert.doesNotMatch(report.join('\n'), /MATKHAU|secret|KHOA2FA|THEM|GHICHU|TENLUONG/);
  const oneDay = trialReport(hits, 'paste', '2026-12-22');
  assert.ok(oneDay.includes('Chỉ gồm: ngày trial 22/12/2026') && oneDay.includes('Tổng số 2 mail') && !oneDay.some(l => l.startsWith('Ngoài ra')));
});

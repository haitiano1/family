import test from 'node:test';
import assert from 'node:assert/strict';
import { VAULT_COLUMN_KEYS, vaultLayout, vaultShownColumns, vaultMoveColumn, vaultShiftColumn, vaultClampWidth, vaultDefaultWidth } from '../public/vault-columns.js';

// Kho tài khoản: Tùy chỉnh cột, dragging headers and their edges.
test('Kho tài khoản column layout reads saved choices safely', () => {
  assert.deepEqual(vaultLayout(null), { order: VAULT_COLUMN_KEYS, hidden: [], widths: null });
  const layout = vaultLayout({ order: ['note', 'constructor', 'mail', 'note', 'code'], hidden: ['mail', 'recovery', 'recovery', 'x'], widths: { mail: 9999, num: 'abc', note: 10, key: '220' } });
  // Unknown and repeated columns are dropped, columns missing from the saved order come back at the end.
  assert.deepEqual(layout.order, ['note', 'mail', 'code', 'trial', 'password', 'key', 'recovery']);
  assert.deepEqual(layout.hidden, ['recovery'], 'Mail Family is never hidden');
  assert.deepEqual(vaultShownColumns(layout), ['note', 'mail', 'code', 'trial', 'password', 'key']);
  assert.equal(layout.widths.mail, 520, 'too wide → the widest allowed');
  assert.equal(layout.widths.note, 70, 'too narrow → the narrowest allowed');
  assert.equal(layout.widths.key, 220);
  assert.equal(layout.widths.num, vaultDefaultWidth('num'), 'not a number → the original width');
  assert.equal(layout.widths.trial, vaultDefaultWidth('trial'), 'missing → the original width');
  assert.equal(vaultClampWidth('code', 0), 104);
  assert.equal(vaultClampWidth('code', -50), 104);
  assert.equal(vaultClampWidth('code', 150.6), 151);
});

test('Kho tài khoản columns move by drag and by ↑ ↓', () => {
  const order = ['mail', 'trial', 'password', 'key', 'code', 'recovery', 'note'];
  assert.deepEqual(vaultMoveColumn(order, 'code', 'trial'), ['mail', 'code', 'trial', 'password', 'key', 'recovery', 'note']);
  assert.deepEqual(vaultMoveColumn(order, 'mail', 'note', true), ['trial', 'password', 'key', 'code', 'recovery', 'note', 'mail']);
  assert.deepEqual(vaultMoveColumn(order, 'trial', 'password', true), ['mail', 'password', 'trial', 'key', 'code', 'recovery', 'note']);
  assert.deepEqual(vaultMoveColumn(order, 'trial', 'trial'), order);
  assert.deepEqual(vaultMoveColumn(order, 'nope', 'trial'), order);
  assert.deepEqual(vaultShiftColumn(order, 'key', -1), ['mail', 'trial', 'key', 'password', 'code', 'recovery', 'note']);
  assert.deepEqual(vaultShiftColumn(order, 'key', 1), ['mail', 'trial', 'password', 'code', 'key', 'recovery', 'note']);
  assert.deepEqual(vaultShiftColumn(order, 'mail', -1), order, 'the first column cannot go further up');
  assert.deepEqual(vaultShiftColumn(order, 'note', 1), order, 'the last column cannot go further down');
});

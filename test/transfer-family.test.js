import test from 'node:test';
import assert from 'node:assert/strict';
import { transferFamilyMatches } from '../domain.js';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Made-up Families only.
const families = [
  { id: 1, name: 'Family 30', manager_email: 'nguon.demo@gmail.com' },
  { id: 2, name: 'Family Đông', manager_email: 'nhan.demo@gmail.com' },
  { id: 3, name: 'Family 31', manager_email: 'nhan.demo2@gmail.com' },
  { id: 4, name: 'Khách lẻ', manager_email: 'an@gmail.com' },
  { id: 5, name: 'Anh Tú', manager_email: 'lan.an@gmail.com' },
];
const pick = (query, source = 1) => transferFamilyMatches(families, query, source).pick?.id ?? null;

test('Chuyển Family finds a Family from part of its mail, not only the full address', () => {
  assert.equal(pick('nhan.demo2'), 3, 'the part before @gmail.com picks that Family');
  assert.equal(pick('NHAN.DEMO2@'), 3);
  assert.equal(pick('nhan.demo@gmail.com'), 2, 'the full mail still works');
  assert.equal(pick('nhan.demo'), 2, 'a mail whose part before @ was typed in full wins over a longer one');
  assert.equal(pick('demo2'), 3, 'the only Family that fits is picked');
  assert.equal(pick('nhan'), null, 'two fit: nothing picked, both listed');
  assert.deepEqual(transferFamilyMatches(families, 'nhan', 1).matches.map(f => f.id), [2, 3]);
  assert.equal(transferFamilyMatches(families, 'nhan', 1).count, 2);
  assert.equal(pick('dong'), 2, 'names match without accents');
  assert.equal(pick('an'), 4, 'the mail an@… beats names and mails that only contain "an"');
  assert.equal(pick('nguon.demo'), null, "the customer's own Family is never picked");
  assert.equal(transferFamilyMatches(families, 'nguon.demo', 1).count, 0);
  assert.equal(transferFamilyMatches(families, '', 1).matches.length, 5);
  assert.equal(pick(''), null);
});

test('PHP Chuyển Family moves several customers of one Family in one step, or none of them', () => {
  assert.equal(execFileSync('php', [path.join(import.meta.dirname, 'transfer-family-sqlite.php')], { encoding: 'utf8' }).trim(), 'ok');
});

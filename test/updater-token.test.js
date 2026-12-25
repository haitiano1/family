import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

const php = spawnSync('php', ['-v'], { encoding: 'utf8' });
test('Cập nhật một chạm with a private repo: read-only token only to api.github.com, files through the asset endpoint', { skip: php.status === 0 ? false : 'php is not installed' }, () => {
  assert.equal(execFileSync('php', [path.join(import.meta.dirname, 'updater-token.php')], { encoding: 'utf8' }).trim(), 'ok');
});

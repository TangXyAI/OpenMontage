import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyHealth, backendCommand, rootFromCommonDir } from './runtime.mjs';

test('only a Backlot health response is accepted', () => {
  assert.equal(classifyHealth(200, { ok: true, app: 'backlot' }), 'backlot');
  assert.equal(classifyHealth(200, { ok: true, app: 'other' }), 'occupied');
  assert.equal(classifyHealth(503, null), 'occupied');
  assert.equal(classifyHealth(null, null), 'available');
});

test('worktree discovers the original checkout from its common Git directory', () => {
  assert.equal(rootFromCommonDir('D:\\AI\\OpenMontage\\.git', 'win32'), 'D:\\AI\\OpenMontage');
  assert.equal(rootFromCommonDir('/src/OpenMontage/.git', 'posix'), '/src/OpenMontage');
});

test('backend command starts the existing module on loopback port', () => {
  assert.deepEqual(backendCommand('python', 4750), ['python', '-m', 'backlot', 'serve', '--port', '4750']);
});

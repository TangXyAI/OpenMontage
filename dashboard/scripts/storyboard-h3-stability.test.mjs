import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStoryboardH3Stability } from '../../skills/pipelines/short-drama/scripts/storyboard-h3-stability.mjs';

const cut = (extra = {}) => ({ beats: [1, 1], seconds: 3, camera: 'Static Shot', ...extra });
const board = (segment = {}, cutExtra = {}) => ({
  source: '示例',
  episodes: [{
    ep: 1,
    segments: [{
      id: 'E01-01', sceneIndex: 1, blocking: '站立', h3Prompt: '提示词',
      ambientMotion: '窗外细雨持续飘落。',
      cuts: [cut(cutExtra)],
      ...segment,
    }],
  }],
});

test('完整分镜通过并返回统计', () => {
  const result = validateStoryboardH3Stability(board());
  assert.equal(result.segment_count, 1);
  assert.equal(result.cut_count, 1);
  assert.deepEqual(result.warnings, []);
});

test('缺少 ambientMotion 时报出段号', () => {
  assert.throws(() => validateStoryboardH3Stability(board({ ambientMotion: '  ' })), /E01-01.*ambientMotion/);
});

test('动态运镜缺少 cameraTrigger 时报错', () => {
  assert.throws(() => validateStoryboardH3Stability(board({}, { camera: 'Push In' })), /cameraTrigger/);
});

test('中文“固定”视为静态机位', () => {
  assert.doesNotThrow(() => validateStoryboardH3Stability(board({}, { camera: '固定' })));
});

test('静态机位写了 cameraTrigger 只给警告', () => {
  const result = validateStoryboardH3Stability(board({}, { camera: 'Static Shot', cameraTrigger: '多余' }));
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /Static Shot/);
});

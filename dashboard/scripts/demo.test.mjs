import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dashboard = join(dirname(fileURLToPath(import.meta.url)), '..');
const project = join(dashboard, 'demo', 'short-drama-demo');
const read = path => JSON.parse(readFileSync(path, 'utf8'));

test('随仓库提供标明用途的完整短剧演示项目', () => {
  assert.ok(existsSync(join(project, 'project.json')), '缺少演示项目');
  const marker = read(join(project, 'project.json'));
  assert.equal(marker.pipeline_type, 'short-drama');
  assert.match(marker.title, /示例/);
  const stages = ['idea','adaptation','characters','art','drama_script','proposal','reference_assets','staging','storyboard','assets','drama_edit','drama_compose'];
  for (const stage of stages) {
    const checkpoint = read(join(project, `checkpoint_${stage}.json`));
    assert.equal(checkpoint.stage, stage);
    assert.equal(checkpoint.metadata.demo, true);
    assert.ok(Object.keys(checkpoint.artifacts).length);
  }
});

test('演示场景图可读取且与调度记录一致', () => {
  const staging = read(join(project, 'checkpoint_staging.json')).artifacts.short_drama_staging;
  for (const location of staging.locations) {
    assert.ok(!location.referenceImagePath.startsWith('/') && !location.referenceImagePath.split('/').includes('..'));
    const bytes = readFileSync(join(project, location.referenceImagePath));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), location.referenceImageSha256);
  }
});

test('Dashboard 提供单独的演示启动命令', () => {
  assert.ok(read(join(dashboard, 'package.json')).scripts.demo, '缺少演示启动命令');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAssets } from '../../skills/short-drama/upstream/novel-outline/scripts/outline-analysis.mjs';

test('资产出现集数按集号排序去重，并按不同集数统计', () => {
  const outline = {
    scenes: [{ id:'S01', name:'场景' }],
    characters: [{ id:'C01', name:'角色' }],
    props: [{ id:'P01', name:'道具' }],
    beats: [],
    episodes: [
      { ep: 10, sceneIds:['S01'], characterIds:['C01'], propIds:['P01'] },
      { ep: 2, sceneIds:['S01'], characterIds:['C01'], propIds:['P01'] },
      { ep: 2, sceneIds:['S01'], characterIds:['C01'], propIds:['P01'] },
      { ep: 1, sceneIds:['S01'], characterIds:['C01'], propIds:['P01'] },
    ],
  };
  const assets = computeAssets(outline);
  for (const item of [assets.scenes[0], assets.characters[0], assets.props[0]]) {
    assert.deepEqual(item.episodes, [1, 2, 10]);
    assert.equal(item.uses, 3);
  }
});

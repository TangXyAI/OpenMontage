import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFilmstrip, selectShotVideo } from '../src/board/filmstrip-model.mjs';

test('镜头等宽排列所需的时间边界与连续场次', () => {
  const shots = [4, 3, 5, 2].map((seconds, index) => ({ id: String(index), episode: 1, sceneIndex: [1, 1, 2, 1][index], seconds }));
  const result = buildFilmstrip(shots);
  assert.deepEqual(result.shots.map(x => x.startSeconds), [0, 4, 7, 12]);
  assert.equal(result.shots.at(-1).endSeconds, 14);
  assert.deepEqual(result.scenes, [{sceneIndex:1,firstShotIndex:0,shotCount:2},{sceneIndex:2,firstShotIndex:2,shotCount:1},{sceneIndex:1,firstShotIndex:3,shotCount:1}]);
});

test('仅将明确关联且可用的实际视频作为预览', () => {
  const video = { id:'video', media_type:'video', availability:'available', path:'a.mp4', associations:{shot_id:'s1'} };
  const planned = { ...video, id:'planned', association_origin:{type:'planned_output'} };
  assert.equal(selectShotVideo([planned, {...video,media_type:'image'}, {...video,availability:'missing'}, {...video,associations:{shot_id:'s2'}}, video], 's1'), video);
  assert.equal(selectShotVideo([planned, {...video,path:''}], 's1'), null);
});

test('未知时长不会伪造之后的时间', () => {
  for (const seconds of [null, '', NaN, 0, -1]) {
    const result = buildFilmstrip([{episode:1,seconds:4},{episode:1,seconds},{episode:1,seconds:5}]);
    assert.deepEqual(result.shots.map(x => x.endSeconds), [4, null, null]);
  }
});

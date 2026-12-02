import test from 'node:test';
import assert from 'node:assert/strict';
import { replayBounds, stateAt } from '../src/board/replay.js';

const state = { stages: [
  { name:'scene_plan', history_entries:[{timestamp:'2026-01-01T00:00:00Z',status:'completed'}] },
  { name:'assets', history_entries:[{timestamp:'2026-01-01T00:00:10Z',status:'completed'}] },
  { name:'compose', history_entries:[{timestamp:'2026-01-01T00:00:20Z',status:'completed'}] },
], events:[{ts:'2026-01-01T00:00:05Z',event:'start',scene_id:'s1',tool:'render'},{ts:'2026-01-01T00:00:08Z',event:'finish',scene_id:'s1'}], storyboard:{scenes:[{id:'s1',visual:{path:'x'},takes:[{}],audio:[{}]}]}, artifacts:{script:{text:'current'}},media:{renders:[{path:'done.mp4'}]} };

test('replay bounds and historical visibility follow event timestamps',()=>{
  const {t0,t1}=replayBounds(state); assert.equal(t1-t0,20000);
  const early=stateAt(state,t0+6000); assert.equal(early.storyboard.scenes[0].visual,null); assert.equal(early.storyboard.scenes[0].generating,true); assert.deepEqual(early.media.renders,[]); assert.equal(early.artifacts.script,undefined);
  const later=stateAt(state,t0+9000); assert.equal(later.storyboard.scenes[0].visual.path,'x'); assert.equal(later.storyboard.scenes[0].generating,false); assert.equal(state.storyboard.scenes[0].visual.path,'x');
});
test('insufficient timestamps do not offer replay',()=>assert.equal(replayBounds({stages:[],events:[]}),null));

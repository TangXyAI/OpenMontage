import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingCore } from '../../skills/short-drama/upstream/novel-staging/scripts/staging-core.mjs';
import { loadDraft, saveDraft } from '../src/board/staging-draft.js';

test('staging drag uses existing geometry and preserves source object',()=>{
  const core=stagingCore(); const items=[{name:'椅子',round:false,on:true,plan:[0.2,0.2,0.4,0.4]}];
  const source={id:'C01',name:'林岚',present:false};
  const moved=core.moveTo(source,core.nearestPlace({x:0.3,y:0.3},items),items);
  assert.equal(moved.item,'椅子');assert.equal(moved.posture,'sit');assert.equal(source.present,false);
});
test('drafts are isolated by project and source version, with stale drafts discoverable',()=>{
  const store=new Map(); const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  saveDraft(storage,'p1','version1',{scenes:[1]});
  assert.deepEqual(loadDraft(storage,'p1','version1').draft,{scenes:[1]});
  assert.equal(loadDraft(storage,'p1','version2').stale,true);
  assert.equal(loadDraft(storage,'p2','version1').draft,null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeArtifact } from '../src/board/artifact.js';

test('proposal summary exposes chosen concept, runtime, price, and reasoning', () => {
  const result=summarizeArtifact('proposal_packet',{selected_concept:{concept_id:'a',rationale:'Reason'},concept_options:[{id:'a',title:'Title A'}],production_plan:{render_runtime:'hyperframes',pipeline:'cinematic'},cost_estimate:{total_estimated_usd:3.25}},'Project');
  assert.equal(result.title,'Title A');
  assert.deepEqual(result.facts.map(x=>x.value),['hyperframes','cinematic','$3.25','1']);
  assert.equal(result.rationale,'Reason');assert.equal(result.items[0].selected,true);
});
test('scene and manifest summaries expose duration, asset types and counts',()=>{
  const scene=summarizeArtifact('scene_plan',{scenes:[{id:'1',end_seconds:9},{id:'2',end_seconds:22}]},'Project');
  assert.deepEqual(scene.facts.map(x=>x.value),['2','0:22']);
  const manifest=summarizeArtifact('asset_manifest',{assets:[{type:'image'},{type:'video'}],total_cost_usd:1},'Project');
  assert.deepEqual(manifest.facts.map(x=>x.value),['2','image, video','$1.00']);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveShotMaterials} from '../src/board/visual-design-materials.mjs';

const shot = {id:'E01-H04-C02', episode:1, sceneIndex:3};
const stagingDraft = {scenes:[{ep:1,scene:3,sceneId:'S01'},{ep:2,scene:3,sceneId:'S01'}]};
const camera = {id:'cam',stage:'visual_design',kind:'camera_plan',availability:'metadata',associations:{report_id:'cam-report'},reportScenarios:[{id:'tea'},{id:'fu'}]};
const link = {id:'link',stage:'visual_design',kind:'camera_plan_link',availability:'metadata',associations:{shot_id:shot.id,report_id:'cam-report',scenario_id:'fu'}};
const staging = {id:'staging',stage:'visual_design',kind:'staging_link',availability:'metadata',review_ref:{stage:'visual_design',key:'staging_draft'},associations:{shot_id:shot.id,episode_id:1,scene_index:3}};

test('关联仅命中镜头及集场', () => {
  const input={shot,resources:[camera,link,staging],stagingDraft,stageName:'visual_design'};
  const copy=structuredClone(input);
  const result=resolveShotMaterials(input);
  assert.deepEqual(result.entries.map(x=>[x.kind,x.scenarioId,x.episode,x.sceneIndex]),[['camera','fu',1,3],['staging',null,1,3]]);
  assert.deepEqual(input,copy);
  const other=resolveShotMaterials({...input,shot:{...shot,episode:2}});
  assert.equal(other.entries.some(x=>x.kind==='staging'),false);
});

test('多报告保留来源且错误关联不展示', () => {
  const review=id=>({id,kind:'shot_review',stage:'visual_design',availability:'metadata',associations:{report_id:id},reportShots:[{shot_id:shot.id,findings:[{detail:id}]}]});
  const invalid=[{...link,id:'bad',associations:{...link.associations,scenario_id:'none'}},{...link,id:'missing',associations:{...link.associations,report_id:'missing'}},{...link,id:'conflict',association_origin:{type:'conflict'}},{...link,id:'unavailable',availability:'unavailable'}];
  const result=resolveShotMaterials({shot,resources:[camera,link,{...link,id:'duplicate'},review('a'),review('b'),...invalid],stagingDraft,stageName:'visual_design'});
  assert.deepEqual(result.entries.filter(x=>x.kind==='camera').map(x=>x.scenarioId),['fu']);
  assert.deepEqual(result.entries.filter(x=>x.kind==='shot_review').map(x=>[x.reportId,x.findings[0].detail]),[['a','a'],['b','b']]);
  assert.ok(result.diagnostics.length>=4);
});

test('报告来源或集号冲突不关联镜头', () => {
  const parent={...camera,review_ref:{stage:'visual_design',key:'correct'}};
  const wrongSource={...link,review_ref:{stage:'visual_design',key:'other'}};
  const wrongEpisode={...link,id:'episode',associations:{...link.associations,episode_id:2}};
  const result=resolveShotMaterials({shot,resources:[parent,wrongSource,wrongEpisode],stagingDraft,stageName:'visual_design'});
  assert.equal(result.entries.length,0);
  assert.equal(result.diagnostics.length,2);
});

test('逐镜报告自身关联与内容冲突时不展示', () => {
  const report={id:'review',kind:'shot_review',stage:'visual_design',associations:{shot_id:'另一镜',episode_id:2},reportShots:[{shot_id:shot.id,findings:[]}]};
  const result=resolveShotMaterials({shot,resources:[report],stagingDraft,stageName:'visual_design'});
  assert.deepEqual(result.entries,[]);
  assert.deepEqual(result.diagnostics,['review']);
});

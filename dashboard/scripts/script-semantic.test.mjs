import test from 'node:test';
import assert from 'node:assert/strict';
import { gateReport, sceneSeconds, computeStats, validateScript } from '../../skills/short-drama/upstream/novel-script/scripts/novel-script.mjs';
import { semanticSource } from '../../skills/short-drama/upstream/semantic-review.mjs';

const doc={source:'示例',episodes:[{ep:1,targetSeconds:60,hook:'',cliff:'',scenes:[]}]};
const find=(value,id)=>gateReport(value).find(g=>g.id===id);
test('剧本时长和动作对白语义没有模型结果时待评审',()=>{
  assert.equal(find(doc,'duration').ok,null);assert.equal(find(doc,'action-prose').ok,null);
  assert.ok(validateScript(doc).some(message=>message.includes('待大模型语义评审')));
});
test('剧本语义只采用绑定当前内容的模型结论',()=>{
  const reviewed={...doc,semantic_review:{method:'llm',model:'test-double',source:semanticSource(doc),checks:{duration:{ok:true,detail:'测试评审'},'action-prose':{ok:false,detail:'测试评审'}}}};
  assert.equal(find(reviewed,'duration').ok,true);assert.equal(find(reviewed,'action-prose').ok,false);
  assert.equal(find({...reviewed,source:'变更'},'duration').ok,null);
});
test('没有显式节拍时长时不从文本和动作数量推断时间',()=>{
  const scene={flow:[{action:'开门'},{speaker:'C01',line:'你好'}]};
  assert.equal(sceneSeconds(scene).total,null);
  assert.equal(computeStats({episodes:[{ep:1,targetSeconds:30,scenes:[scene]}]}).totals.estSeconds,null);
  assert.equal(sceneSeconds({flow:[{action:'开门',durationSeconds:3},{speaker:'C01',line:'你好',durationSeconds:2}]}).total,5);
});
test('显式节拍时长必须为非负有限数',()=>{
  const invalid={source:'示例',episodes:[{ep:1,targetSeconds:30,beatsClaimed:[],scenes:[{sceneId:'S01',characters:[],flow:[{action:'开门',durationSeconds:-1}]}]}]};
  assert.ok(validateScript(invalid).some(message=>message.includes('durationSeconds')));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { gateReport, validateArt } from '../../skills/short-drama/upstream/novel-art/scripts/novel-art.mjs';
import { semanticSource } from '../../skills/short-drama/upstream/semantic-review.mjs';

const doc={source:'示例',scenes:[{id:'S01',name:'场景',anchors:[{},{},{}],lighting:[{}],image:{negativePrompt:'',prompt:'',sheet:''}}],props:[]};
const find=(value,id)=>gateReport(value).find(g=>g.id===id);
test('没有模型评审时美术语义门保持待评审',()=>{assert.equal(find(doc,'no-people').ok,null);assert.ok(validateArt(doc).some(message=>message.includes('待大模型语义评审')));});
test('美术语义门只采用绑定当前内容的模型评审',()=>{
  const reviewed={...doc,semantic_review:{method:'llm',model:'test-double',source:semanticSource(doc),checks:{'no-people':{ok:true,detail:'测试评审'}}}};
  assert.equal(find(reviewed,'no-people').ok,true);
  assert.equal(find({...reviewed,source:'已修改'},'no-people').ok,null);
});

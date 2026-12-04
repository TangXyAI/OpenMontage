import test from 'node:test';
import assert from 'node:assert/strict';
import { gateReport, semanticReviewSource } from '../../skills/short-drama/upstream/novel-outline/scripts/outline-analysis.mjs';
import { validateOutline } from '../../skills/short-drama/upstream/novel-outline/scripts/novel-outline.mjs';

const outline={source:'示例',params:{episodes:1},characters:[],scenes:[],beats:[],episodes:[{ep:1,synopsis:'',hook:'',suspense:'',warnings:[]}]};
const gate=(value,id)=>gateReport(value).find(item=>item.id===id);

test('无大模型评审时语义质量门明确待评审',()=>{
  assert.equal(gate(outline,'risk-flag').ok,null);
  assert.equal(gate(outline,'no-dialogue').ok,null);
  assert.ok(validateOutline(outline).some(message=>message.includes('待大模型语义评审')));
});
test('只接受绑定当前内容的大模型语义评审',()=>{
  const reviewed={...outline,semantic_review:{method:'llm',model:'test-model',source:semanticReviewSource(outline),checks:{'risk-flag':{ok:true,detail:'已检查'},'no-dialogue':{ok:false,detail:'需修改'}}}};
  assert.equal(gate(reviewed,'risk-flag').ok,true);
  assert.equal(gate(reviewed,'no-dialogue').ok,false);
  const changed={...reviewed,episodes:[{...reviewed.episodes[0],hook:'修改'}]};
  assert.equal(gate(changed,'risk-flag').ok,null);
  assert.equal(gate({...reviewed,semantic_review:{...reviewed.semantic_review,method:'rules'}},'risk-flag').ok,null);
});

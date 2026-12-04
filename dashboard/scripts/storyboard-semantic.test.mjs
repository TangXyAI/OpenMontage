import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expandScript, gateReport, validateStoryboard } from '../../skills/short-drama/upstream/novel-storyboard/scripts/novel-storyboard.mjs';
import { semanticSource } from '../../skills/short-drama/upstream/semantic-review.mjs';

const script={episodes:[{ep:1,scenes:[{sceneId:'S01',flow:[{speaker:'C01',line:'示例'}]}]}]};
const board={source:'示例',episodes:[]};
const context={script,outline:null,cast:null,art:null};
test('分镜不从台词长度推断时长，语义检查等待模型',()=>{
  assert.equal(expandScript(script).get(1).scenes[0].beats[0].seconds,null);
  for (const id of ['dialogue-fit','h3-lang','frame-prompt','seedance-shot','size-phrase']) assert.equal(gateReport(board,{script}).find(g=>g.id===id).ok,null);
  const fixture=JSON.parse(readFileSync(new URL('../../skills/short-drama/upstream/novel-storyboard/examples/渡口-storyboard.json',import.meta.url),'utf8'));
  assert.ok(validateStoryboard(fixture,{script}).some(message=>message.includes('待大模型语义评审')));
});
test('分镜模型评审批次绑定剧本，剧本变化后失效',()=>{
  const reviewed={...board,semantic_review:{method:'llm',model:'test-double',source:semanticSource(board,context),checks:{'dialogue-fit':{ok:true,detail:'测试评审'}}}};
  assert.equal(gateReport(reviewed,{script}).find(g=>g.id==='dialogue-fit').ok,true);
  assert.equal(gateReport(reviewed,{script:{episodes:[]}}).find(g=>g.id==='dialogue-fit').ok,null);
});

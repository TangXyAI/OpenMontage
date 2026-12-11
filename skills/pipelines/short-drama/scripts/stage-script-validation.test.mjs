import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScriptStage, validateScriptArt } from './stage-script-validation.mjs';

const outline = {characters:[{id:'C01'}],scenes:[{id:'S01'}],props:[{id:'P01'}],beats:[]};
const script = {source:'剧',episodes:[{ep:1,targetSeconds:180,hook:'钩子',cliff:'悬念',hookBeat:[1,1],beatsClaimed:[],scenes:[{sceneId:'S01',characters:['C01'],props:['P01'],lighting:'夜',flow:[{action:'走进门'}]}]}]};
test('剧本阶段检查大纲引用且没有美术检查',()=>{
  const result=validateScriptStage(script,outline);
  assert.equal(result.checks.find(x=>x.id==='outline-references').ok,true);
  assert.equal(result.checks.some(x=>x.id==='refs-scenes'),false);
  assert.equal(result.status,'pending');
  for (const [field,value] of [['sceneId','S99'],['characters',['C99']],['props',['P99']]]) {
    const bad=structuredClone(script);bad.episodes[0].scenes[0][field]=value;
    assert.equal(validateScriptStage(bad,outline).checks.find(x=>x.id==='outline-references').ok,false);
  }
  assert.notEqual(validateScriptStage(script,null).status,'pass');
});
test('阶段命令要求当前已批准大纲',async()=>{
  const root=await mkdtemp(path.join(tmpdir(),'drama-script-'));
  try {
    const file=path.join(root,'script.json');await writeFile(file,JSON.stringify(script));
    const cli=fileURLToPath(new URL('./validate-short-drama-artifacts.mjs',import.meta.url));
    const args=[cli,'script-stage','--project-root',root,'--script',file];
    assert.throws(()=>execFileSync(process.execPath,args,{stdio:'pipe'}));
    await writeFile(path.join(root,'checkpoint_adaptation.json'),JSON.stringify({stage:'adaptation',status:'completed',human_approved:true,artifacts:{short_drama_outline:outline}}));
    let output;try {execFileSync(process.execPath,args,{encoding:'utf8',stdio:'pipe'});} catch(e){output=JSON.parse(e.stdout);}
    assert.equal(output.checks.find(x=>x.id==='outline-references').ok,true);
    assert.equal(output.status,'pending');
  } finally {await rm(root,{recursive:true,force:true});}
});
test('视觉设计阶段独立检查美术引用和光照',()=>{
  const art={scenes:[{id:'S01',lighting:[{state:'夜'}]}],props:[{id:'P01'}]};
  assert.equal(validateScriptArt(script,art).status,'pass');
  assert.equal(validateScriptArt(script,null).status,'pending');
  assert.equal(validateScriptArt(script,{...art,scenes:[{id:'S01',lighting:[]}]}).status,'fail');
  assert.equal(validateScriptArt(script,{...art,props:[]}).status,'fail');
});

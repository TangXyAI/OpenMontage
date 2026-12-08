import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { validateLineageGraph, checkProposedEditDepth, resolveSharedWardrobeViews } from './shared-wardrobe.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
export function sharedIdentityFixture() {
  const content = new Map();
  const node = (id, operation, inputs = []) => {
    const path = `assets/images/characters/C01/${id}.png`;
    content.set(path, Buffer.from(id));
    return { id, path, sha256: hash(id), operation, inputs,
      ...(operation === 'origin' ? {origin_evidence:{kind:'text_generation',source_tool:'builtin',prompt_sha256:hash('prompt')}} : {}) };
  };
  const target = id => ({role:'edit_target',node_id:id});
  const nodes = [node('identity-base','origin'), node('portrait-front','edit',[target('identity-base')]),
    node('portrait-side','edit',[target('identity-base')]), node('garment','edit',[target('identity-base')]),
    node('body-view','edit',[target('identity-base'),{role:'garment_reference',node_id:'garment'}])];
  const shared_portraits = {
    portrait_front:{role:'portrait_front',path:'front.png'},portrait_side:{role:'portrait_side',path:'side.png'},
  };
  const views = prefix => ['full_body_front_headless','full_body_side_headless','full_body_back_headed']
    .map(role=>({role,path:`${prefix}-${role}.png`}));
  return {nodes, options:{readBytes:path=>content.get(path)}, record:{shared_portraits},
    daily:{views:views('daily')}, formal:{views:views('formal')}};
}

test('shared wardrobe resolves ordered views and reuses identity portraits',()=>{
  const f=sharedIdentityFixture();
  assert.deepEqual(resolveSharedWardrobeViews(f.record,f.daily).map(v=>v.role),
    ['portrait_front','portrait_side','full_body_front_headless','full_body_side_headless','full_body_back_headed']);
  assert.equal(resolveSharedWardrobeViews(f.record,f.daily)[0].path,resolveSharedWardrobeViews(f.record,f.formal)[0].path);
  assert.throws(()=>resolveSharedWardrobeViews({shared_portraits:{portrait_front:f.record.shared_portraits.portrait_front}},f.daily),/portrait/i);
});

test('shared wardrobe validates full ancestry and two edit layers',()=>{
  const f=sharedIdentityFixture();
  assert.equal(validateLineageGraph(f.nodes,'body-view',f.options).depth,2);
  assert.equal(checkProposedEditDepth(f.nodes,['identity-base','garment'],f.options),2);
  const third={id:'third',path:'third.png',sha256:hash('third'),operation:'edit',inputs:[{role:'edit_target',node_id:'body-view'}]};
  assert.throws(()=>validateLineageGraph([...f.nodes,third],'third',{readBytes:p=>p==='third.png'?Buffer.from('third'):f.options.readBytes(p)}),/depth/i);
});

test('shared wardrobe rejects cycles and unproven or edited origins',()=>{
  const f=sharedIdentityFixture(); const nodes=structuredClone(f.nodes);
  nodes[0].operation='edit';nodes[0].inputs=[{role:'edit_target',node_id:'body-view'}];
  assert.throws(()=>validateLineageGraph(nodes,'body-view',f.options),/cycle/i);
  const unknown=structuredClone(f.nodes);delete unknown[0].origin_evidence;
  assert.throws(()=>validateLineageGraph(unknown,'identity-base',f.options),/origin/i);
  const disguised=structuredClone(f.nodes);disguised[0].inputs=[{role:'edit_target',node_id:'garment'}];
  assert.throws(()=>validateLineageGraph(disguised,'identity-base',f.options),/origin/i);
});

test('shared wardrobe rejects changed bytes, duplicate paths and input roles',()=>{
  const f=sharedIdentityFixture();
  assert.throws(()=>validateLineageGraph(f.nodes,'body-view',{readBytes:()=>Buffer.from('changed')}),/hash/i);
  const duplicate=structuredClone(f.nodes);duplicate[1].path=duplicate[0].path;
  assert.throws(()=>validateLineageGraph(duplicate,'body-view',f.options),/path/i);
  const bad=structuredClone(f.nodes);bad[4].inputs[1].role='edit_target';
  assert.throws(()=>validateLineageGraph(bad,'body-view',f.options),/role|target/i);
});

test('shared wardrobe rejects portraits whose dictionary keys and roles are swapped',()=>{
  const f=sharedIdentityFixture();
  [f.record.shared_portraits.portrait_front,f.record.shared_portraits.portrait_side]=[f.record.shared_portraits.portrait_side,f.record.shared_portraits.portrait_front];
  assert.throws(()=>resolveSharedWardrobeViews(f.record,f.daily),/portrait|role/i);
});

test('shared wardrobe refuses to reset a known edited image to origin',()=>{
  const f=sharedIdentityFixture(), known=f.nodes.find(node=>node.id==='garment');
  const copy={...structuredClone(known),id:'disguised',path:'copy.png',operation:'origin',inputs:[],origin_evidence:{kind:'text_generation',source_tool:'fake',prompt_sha256:hash('fake')}};
  assert.throws(()=>validateLineageGraph([...f.nodes,copy],'disguised',{readBytes:p=>p==='copy.png'?Buffer.from('garment'):f.options.readBytes(p)}),/origin|edit/i);
});

test('shared wardrobe rejects duplicate image bytes inside one pack',()=>{
  const f=sharedIdentityFixture();
  f.record.shared_portraits.portrait_front.sha256='a'.repeat(64);
  f.record.shared_portraits.portrait_side.sha256='a'.repeat(64);
  assert.throws(()=>resolveSharedWardrobeViews(f.record,f.daily),/duplicate|hash/i);
});

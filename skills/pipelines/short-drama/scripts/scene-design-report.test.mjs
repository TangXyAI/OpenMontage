import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { renderSceneDesignReport } from './scene-design-report.mjs';
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'); const sha256=createHash('sha256').update(bytes).digest('hex');
const image={path:'views/2d.png',sha256,dataUrl:`data:image/png;base64,${bytes.toString('base64')}`,sceneId:'S01'};
const sample={sceneId:'S01',sceneName:'客厅 <测试>',projectPath:'S01/plan.json',projectSha256:'a'.repeat(64),artSha256:'b'.repeat(64),plan2d:image,view3d:{...image,path:'views/3d.png'},narrative:'叙事',anchors:['木门'],furnishings:['沙发'],lighting:['日光'],assumptions:['尺寸待确认'],prompt:'empty room',sources:['剧本']};
test('renders escaped Chinese and embedded offline images with binding metadata',()=>{const html=renderSceneDesignReport(sample); assert.ok(html.includes('客厅 &lt;测试&gt;')); assert.equal((html.match(/data:image\/png;base64,/g)||[]).length,2); assert.ok(html.includes('尺寸待确认')); assert.ok(html.includes(sha256)); assert.ok(!html.includes('<script src='));});
test('rejects missing image, digest, incorrect bytes and different scene',()=>{for(const bad of [{...sample,plan2d:null},{...sample,projectSha256:''},{...sample,view3d:{...image,sha256:'0'.repeat(64)}},{...sample,view3d:{...image,sceneId:'S02'}}]) assert.throws(()=>renderSceneDesignReport(bad));});

test('rejects undecodable or incomplete report and preserves literal text',()=>{ const bad=Buffer.from('not-png'); const ref={...image,sha256:createHash('sha256').update(bad).digest('hex'),dataUrl:'data:image/png;base64,'+bad.toString('base64')}; assert.throws(()=>renderSceneDesignReport({...sample,plan2d:ref})); assert.throws(()=>renderSceneDesignReport({...sample,lighting:[]})); const html=renderSceneDesignReport({...sample,sceneName:'$& {{BINDING}}',narrative:'$& {{BINDING}}'}); assert.ok(html.includes('$&amp; {{BINDING}}')); assert.ok(!html.includes('application/json">{{BINDING}}')); });

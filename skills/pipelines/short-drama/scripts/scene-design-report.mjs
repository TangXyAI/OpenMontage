import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const template=readFileSync(new URL('../templates/scene-design-report.html',import.meta.url),'utf8');
const escape=value=>String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const digest=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
export function renderSceneDesignReport(input) {
  if (!input || !input.sceneId || !input.sceneName || !input.projectPath || !digest(input.projectSha256) || !digest(input.artSha256)) throw Error('Missing scene or project binding');
  for (const key of ['plan2d','view3d']) {
    const i=input[key]; const match=i?.dataUrl?.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!i?.path || !digest(i.sha256) || !match || (i.sceneId && i.sceneId!==input.sceneId) || createHash('sha256').update(Buffer.from(match[2],'base64')).digest('hex')!==i.sha256) throw Error(`Invalid ${key} image`);
  }
  const binding={sceneId:input.sceneId,project:{path:input.projectPath,sha256:input.projectSha256},art:{sha256:input.artSha256},plan2d:{path:input.plan2d.path,sha256:input.plan2d.sha256},view3d:{path:input.view3d.path,sha256:input.view3d.sha256}};
  const value=x=>escape(Array.isArray(x)?x.join('；'):x);
  const sections=[['叙事用途','narrative'],['场景锚点','anchors'],['主要陈设','furnishings'],['光照状态','lighting'],['尺寸及待确认假设','assumptions'],['生图提示','prompt'],['参考来源','sources']].map(([title,key])=>`<section><h2>${title}</h2><p>${value(input[key])}</p></section>`).join('');
  const figures=[['平面图','plan2d'],['三维视角','view3d']].map(([title,key])=>`<figure><h2>${title}</h2><img alt="${title}" src="${escape(input[key].dataUrl)}"><figcaption>${escape(input[key].path)} · ${input[key].sha256}</figcaption></figure>`).join('');
  const body=`<h1>${escape(input.sceneId)} · ${escape(input.sceneName)}</h1><p class="note">空间布局示意，非生成场景效果图。尺寸与未确认细节以假设标记。</p><p>项目：${escape(input.projectPath)}<br><code>${input.projectSha256}</code></p>${figures}${sections}`;
  return template.replace('{{TITLE}}',escape(input.sceneName)).replace('{{BODY}}',body).replace('{{BINDING}}',JSON.stringify(binding).replaceAll('<','\\u003c'));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) { const [source,dest]=process.argv.slice(2); if(!source||!dest) throw Error('Usage: node scene-design-report.mjs input.json report.html'); writeFileSync(dest,renderSceneDesignReport(JSON.parse(readFileSync(source,'utf8')))); }

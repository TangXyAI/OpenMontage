import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
const template=readFileSync(new URL('../templates/scene-design-report.html',import.meta.url),'utf8');
const escape=value=>String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const digest=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
function validPng(bytes) {
  try {
    if(!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return false;
    let offset=8, ihdr, ended=false; const data=[];
    while(offset+12<=bytes.length) {
      const n=bytes.readUInt32BE(offset), end=offset+12+n; if(end>bytes.length) return false;
      const type=bytes.toString('ascii',offset+4,offset+8), payload=bytes.subarray(offset+8,offset+8+n);
      let crc=0xffffffff; for(const byte of bytes.subarray(offset+4,offset+8+n)){crc^=byte; for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
      if(((crc^0xffffffff)>>>0)!==bytes.readUInt32BE(offset+8+n)) return false;
      if(type==='IHDR') {if(ihdr || n!==13 || offset!==8) return false; ihdr=payload;}
      if(type==='IDAT') data.push(payload);
      if(type==='IEND') {ended=n===0 && end===bytes.length; break;} offset=end;
    }
    if(!ihdr || !ended || !data.length) return false;
    const width=ihdr.readUInt32BE(0),height=ihdr.readUInt32BE(4),depth=ihdr[8],channels={0:1,2:3,3:1,4:2,6:4}[ihdr[9]];
    if(!width||!height||width>10000||height>10000||!channels||![1,2,4,8,16].includes(depth)||ihdr[10]||ihdr[11]||ihdr[12]) return false;
    const row=Math.ceil(width*channels*depth/8), expected=(row+1)*height; if(expected>100_000_000) return false;
    const decoded=inflateSync(Buffer.concat(data),{maxOutputLength:expected+1});
    if(decoded.length!==expected) return false; for(let i=0;i<height;i++) if(decoded[i*(row+1)]>4) return false;
    return true;
  } catch { return false; }
}
export function renderSceneDesignReport(input) {
  if (!input || !input.sceneId || !input.sceneName || !input.projectPath || !digest(input.projectSha256) || !digest(input.artSha256)) throw Error('Missing scene or project binding');
  for(const key of ['narrative','anchors','furnishings','lighting','assumptions','prompt','sources']) {
    const v=input[key]; if(!(typeof v==='string' && v.trim()) && !(Array.isArray(v) && v.length && v.every(item=>typeof item==='string' && item.trim()))) throw Error(`Missing ${key}`);
  }
  for (const key of ['plan2d','view3d']) {
    const i=input[key]; const match=i?.dataUrl?.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/);
    const bytes=match ? Buffer.from(match[1],'base64') : Buffer.alloc(0);
    if (!i?.path || !digest(i.sha256) || !match || (i.sceneId && i.sceneId!==input.sceneId) || !validPng(bytes) || createHash('sha256').update(bytes).digest('hex')!==i.sha256) throw Error(`Invalid ${key} image`);
  }
  const binding={sceneId:input.sceneId,project:{path:input.projectPath,sha256:input.projectSha256},art:{sha256:input.artSha256},plan2d:{path:input.plan2d.path,sha256:input.plan2d.sha256},view3d:{path:input.view3d.path,sha256:input.view3d.sha256}};
  const value=x=>escape(Array.isArray(x)?x.join('；'):x);
  const sections=[['叙事用途','narrative'],['场景锚点','anchors'],['主要陈设','furnishings'],['光照状态','lighting'],['尺寸及待确认假设','assumptions'],['生图提示','prompt'],['参考来源','sources']].map(([title,key])=>`<section><h2>${title}</h2><p>${value(input[key])}</p></section>`).join('');
  const figures=[['平面图','plan2d'],['三维视角','view3d']].map(([title,key])=>`<figure><h2>${title}</h2><img alt="${title}" src="${escape(input[key].dataUrl)}"><figcaption>${escape(input[key].path)} · ${input[key].sha256}</figcaption></figure>`).join('');
  const body=`<h1>${escape(input.sceneId)} · ${escape(input.sceneName)}</h1><p class="note">空间布局示意，非生成场景效果图。尺寸与未确认细节以假设标记。</p><p>项目：${escape(input.projectPath)}<br><code>${input.projectSha256}</code></p>${figures}${sections}`;
  const replacements={TITLE:escape(input.sceneName),BODY:body,BINDING:JSON.stringify(binding).replaceAll('<','\\u003c')};
  return template.replace(/\{\{(TITLE|BODY|BINDING)\}\}/g,(_,key)=>replacements[key]);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) { const [source,dest]=process.argv.slice(2); if(!source||!dest) throw Error('Usage: node scene-design-report.mjs input.json report.html'); writeFileSync(dest,renderSceneDesignReport(JSON.parse(readFileSync(source,'utf8')))); }

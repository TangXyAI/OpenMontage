import {readFileSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
export function validateSceneDesignReview(projectRoot, record) {
  const errors=[], files={};
  if (!record?.sceneId || record.approved!==true) errors.push('Scene design approval is missing');
  let root; try { root=realpathSync(projectRoot); } catch { return {ok:false,errors:['Project root missing']}; }
  for (const key of ['art','project','report','plan2d','view3d']) {
    try {
      const ref=record[key]; if (!ref || typeof ref.path!=='string' || isAbsolute(ref.path) || !/^[0-9a-f]{64}$/.test(ref.sha256)) throw Error('invalid reference');
      const file=realpathSync(resolve(root,ref.path)); const rel=relative(root,file); if (!rel || rel==='..' || rel.startsWith('..'+sep) || isAbsolute(rel)) throw Error('outside project');
      const bytes=readFileSync(file); if(createHash('sha256').update(bytes).digest('hex')!==ref.sha256) throw Error('digest mismatch'); files[key]=bytes;
    } catch(e) { errors.push(`${key}: ${e.message}`); }
  }
  if(files.art) {try {const art=JSON.parse(files.art);if(!Array.isArray(art.scenes)||!art.scenes.some(s=>s.id===record.sceneId)) errors.push('Scene absent from art');} catch {errors.push('Invalid art JSON');}}
  try {
    const cp=JSON.parse(readFileSync(resolve(root,'checkpoint_visual_design.json')));
    if(cp.stage!=='visual_design' || !files.art || !isDeepStrictEqual(cp.artifacts?.short_drama_art,JSON.parse(files.art))) throw Error('current art mismatch');
    const ref=cp.metadata?.review_artifacts?.scene_design?.[record.sceneId];
    if(!ref || typeof ref.path!=='string' || isAbsolute(ref.path) || !/^[0-9a-f]{64}$/.test(ref.sha256)) throw Error('current scene review missing');
    const path=realpathSync(resolve(root,ref.path)), rel=relative(root,path);
    if(!rel || rel==='..' || rel.startsWith('..'+sep) || isAbsolute(rel)) throw Error('review outside project');
    const bytes=readFileSync(path);
    if(createHash('sha256').update(bytes).digest('hex')!==ref.sha256 || !isDeepStrictEqual(JSON.parse(bytes),record)) throw Error('current scene review mismatch');
  } catch(e) {errors.push(`checkpoint: ${e.message}`);}
  if(files.report) {try {const text=files.report.toString('utf8');const match=text.match(/<script id="scene-design-binding" type="application\/json">([^<]*)<\/script>/);const binding=JSON.parse(match?.[1]); if(binding.sceneId!==record.sceneId) errors.push('Report scene mismatch'); for(const key of ['project','plan2d','view3d']) if(binding[key]?.path!==record[key]?.path || binding[key]?.sha256!==record[key]?.sha256) errors.push(`Report ${key} mismatch`); if(binding.art?.sha256!==record.art?.sha256) errors.push('Report art mismatch'); } catch {errors.push('Invalid report binding');}}
  return {ok:errors.length===0,errors};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {const [root,file]=process.argv.slice(2);try{const result=validateSceneDesignReview(root,JSON.parse(readFileSync(file,'utf8')));console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;}catch(e){console.error(e.message);process.exitCode=1;}}

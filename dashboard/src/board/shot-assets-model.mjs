/** Display projection: relationships use explicit IDs; media must match verified index bytes. */
const list = x => Array.isArray(x) ? x : [];
const str = x => typeof x === 'string' && x.length ? x : null;
const characterPath = (path,id) => {
  if (!str(path) || !str(id) || path.includes('\\')) return false;
  const parts=path.split('/');
  return parts.length>4 && parts[0]==='assets' && parts[1]==='images' && parts[2]==='characters' && parts[3]===id && parts.every(p=>p && p!=='.' && p!=='..');
};
function evidence(image,resources,characterId=null){
  const path=str(image?.path),sha=str(image?.sha256);
  if (!path || !sha || (characterId && !characterPath(path,characterId))) return null;
  const rows=resources.filter(r=>r?.path===path && r?.sha256===sha && r?.media_type==='image');
  if (!rows.length || rows.some(r=>r.availability!=='available')) return null;
  return path;
}
function recorded(record){
  if (record?.stale===true || record?.anchor_stale===true) return '已过期';
  if (record?.status==='approved' && record?.approved===false) return '批准记录不一致';
  if (record?.approved===true || record?.status==='approved' || record?.approval==='approved') return '已记录批准（未核验）';
  if (record?.status==='planned') return '计划中';
  if (record?.status==='generated') return '已生成，待核验';
  if (record?.status==='rejected' || record?.approval==='rejected') return '已拒绝';
  if (record?.approval==='pending' || record?.status==='pending') return '待批准';
  return '待核验';
}
/** @param {{shot:any, characters?:any[], scenes?:any[], referenceAssets?:any, resources?:any[], bindings?:any[]}} input */
export function buildShotAssets({shot,characters=[],scenes=[],referenceAssets={},resources=[],bindings=[]}){
  if (!shot) return [];
  resources=list(resources); characters=list(characters); scenes=list(scenes); bindings=list(bindings);
  const stale = (kind,id,characterId=null) => bindings.some(x=>x?.stale===true && x?.local_ref?.kind===kind && x?.local_ref?.id===id && (characterId===null || x?.local_ref?.character_id===characterId));
  const result=[]; const add=(kind,id,name,image,statusLabel,detailTarget=null,characterId=null)=>{const imagePath=evidence(image,resources,characterId);if(statusLabel==='已记录批准（未核验）' && imagePath && resources.some(r=>r.path===imagePath && r.sha256===image.sha256 && r.availability==='available' && r.approval_verified===true))statusLabel='已批准';const imageState=imagePath?null:!str(image?.path)?'暂无图片':resources.some(r=>r?.path===image.path && (r.availability==='unavailable' || (image.sha256 && r.sha256!==image.sha256)))?'图片不可用':'图片待核验';result.push({id:`${kind}:${id}`,kind,name,statusLabel,imagePath,imageSha256:imagePath?image.sha256:null,imageState,characterId,detailTarget});};
  const scene=scenes.find(s=>s.id===shot.sceneId);
  if(scene){add('scene',scene.id,scene.name,null,stale('scene',scene.id)?'已过期':'待核验',{kind:'scene',id:scene.id});if(scene.anchor && scene.anchor.id!==shot.view?.id)add('anchor',scene.anchor.id,scene.anchor.id,scene.anchor,stale('scene',scene.id)?'已过期':recorded(scene.anchor),{kind:'anchor',id:scene.anchor.id});}
  if(!scene && shot.sceneId)add('scene',shot.sceneId,shot.sceneId,null,'未登记');
  if(shot.view)add('view',shot.view.id,shot.view.id,shot.view,stale('scene',shot.sceneId)?'已过期':recorded(shot.view),{kind:'view',id:shot.view.id});
  else add('view','unbound','机位视图',null,'未绑定');
  for(const id of list(shot.characterIds)){
    const person=characters.find(c=>c.id===id);const refs=list(referenceAssets?.character_references).filter(r=>r?.character_id===id);
    const ref=refs.length===1?refs[0]:null;
    const portraits=ref?.shared_portraits;const matches=list(ref?.views).filter(v=>v?.role==='portrait_front');
    const portrait=portraits?.portrait_front ?? (matches.length===1?matches[0]:null);
    add('character',id,person?.name||id,portrait,person?.missing?'未登记':recorded(ref),{kind:'character',id},id);
  }
  for(const outfit of list(shot.outfits)){
    if(!outfit.characterId || !outfit.outfitId) continue;
    const person=characters.find(c=>c.id===outfit.characterId);const definition=list(person?.outfits).filter(o=>o.outfitId===outfit.outfitId);
    const refs=list(referenceAssets?.character_references).filter(r=>r?.character_id===outfit.characterId);
    const groups=refs.length===1?list(refs[0].outfits).filter(o=>o?.outfit_id===outfit.outfitId):[];
    const variants=groups.length===1?list(groups[0].variants):[];const variant=variants.length===1?variants[0]:null;
    add('outfit',`${outfit.characterId}:${outfit.outfitId}`,definition.length===1?(definition[0].label||outfit.outfitId):outfit.outfitId,variant?{path:variant.anchor_path,sha256:variant.anchor_sha256}:null,stale('wardrobe',outfit.outfitId,outfit.characterId)?'已过期':variants.length>1?'版本待确认':recorded(variant||definition[0]),{kind:'character',id:outfit.characterId},outfit.characterId);
  }
  if(!list(shot.outfits).length && str(shot.outfitContext))add('intent','outfit',shot.outfitContext,null,'服装意图（未绑定）');
  for(const item of resources){
    if(item?.associations?.shot_id!==shot.id || !str(item.id) || !(item.kind==='asset' || item.kind==='prop' || item.media_type==='image'))continue;
    const characterId=str(item.associations?.character_id);
    const characterDirectory=str(item.path)?.startsWith('assets/images/characters/');
    const permitted=!characterDirectory ? !characterId : Boolean(characterId && list(shot.characterIds).includes(characterId) && characterPath(item.path,characterId));
    const available=item.media_type==='image' && item.availability==='available' && str(item.path) && str(item.sha256) && permitted;
    const status=!permitted?'人物关联待核验':stale('prop',item.associations?.prop_id)?'已过期':item.association_origin?.type==='planned_output'?'计划关联（未核验）':item.availability==='unavailable'?'素材不可用':item.status||'待核验';
    result.push({id:`material:${item.id}`,kind:item.kind==='prop'?'prop':'material',name:item.title||item.id,statusLabel:status,imagePath:available?item.path:null,imageSha256:available?item.sha256:null,imageState:available?null:item.availability==='unavailable'?'图片不可用':item.path?'图片待核验':'暂无图片',characterId,detailTarget:null});
  }
  return result;
}

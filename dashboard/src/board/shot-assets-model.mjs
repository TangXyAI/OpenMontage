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
const refmodRoles=[['portrait_front','正面肖像'],['portrait_side','侧面肖像'],['full_body_front_headless','正面无头全身'],['full_body_side_headless','侧面无头全身'],['full_body_back_headed','含头背面全身']];
function characterImage(id,label,record,cid,resources){
  const path=evidence(record,resources,cid);
  const verified=path && resources.some(r=>r.path===path && r.sha256===record?.sha256 && r.availability==='available' && r.approval_verified===true);
  return {id,kind:'material',name:label,statusLabel:verified?'已批准':record?recorded(record):'未生成',imagePath:path,imageSha256:path?record.sha256:null,imageState:path?null:record?.path?'图片待核验':'暂无图片',characterId:cid,detailTarget:null};
}
function characterGallery(cid,person,ref,shot,resources){
  const baseline=characterImage(`character:${cid}:baseline`,'全身基准图',ref?.identity_baseline,cid,resources);
  const groups=list(ref?.outfits).filter(group=>str(group?.outfit_id));
  if(!groups.length && list(ref?.views).length)groups.push({outfit_id:'identity-reference',variants:[{views:ref.views}]});
  const counts=new Map();for(const group of groups)counts.set(group.outfit_id,(counts.get(group.outfit_id)||0)+1);
  const seen=new Set();
  const packs=groups.filter(group=>{if(seen.has(group.outfit_id))return false;seen.add(group.outfit_id);return true;}).map(group=>{
    const variants=list(group.variants);const ambiguous=counts.get(group.outfit_id)>1 || variants.length>1;const variant=!ambiguous && variants.length===1?variants[0]:null;
    const rows=list(variant?.views); const portraits=ref?.reference_layout==='shared_identity_ghost_v1'?ref.shared_portraits:null;
    const views=refmodRoles.map(([role,label])=>{
      const entries=rows.filter(row=>row?.role===role);
      const record=portraits && (role==='portrait_front'||role==='portrait_side')?portraits[role]:(entries.length===1?entries[0]:null);
      const image=characterImage(`character:${cid}:${group.outfit_id}:${role}`,label,record,cid,resources);
      if(ambiguous&&!record)image.statusLabel='版本待确认';
      return image;
    });
    const defs=list(person?.outfits).filter(x=>x.outfitId===group.outfit_id);
    return {id:group.outfit_id,label:defs.length===1?(defs[0].label||group.outfit_id):group.outfit_id,views,ambiguous};
  });
  const bound=list(shot.outfits).filter(x=>x?.characterId===cid && packs.some(p=>p.id===x.outfitId));
  const complete=packs.filter(p=>p.views.every(view=>view.imagePath));
  const initialPackId=bound.length===1?bound[0].outfitId:bound.length===0&&complete.length===1?complete[0].id:null;
  const portraits=refmodRoles.slice(0,2).map(([role,label],index)=>{
    if(ref?.reference_layout==='shared_identity_ghost_v1')return characterImage(`character:${cid}:shared:${role}`,label,ref?.shared_portraits?.[role],cid,resources);
    const views=packs.map(pack=>pack.views[index]);
    if(views.length && views.every(view=>view.imagePath && view.imagePath===views[0].imagePath && view.imageSha256===views[0].imageSha256))return views[0];
    return {...characterImage(`character:${cid}:shared:${role}`,label,null,cid,resources),statusLabel:views.some(view=>view.imagePath)?'各服装肖像不同':'未生成'};
  });
  return {baseline,portraits,packs,initialPackId,bound:bound.length===1};
}
function shotSceneReference(shot,scene,resources){
  const matches=new Map();
  for(const report of resources){
    if(report?.kind!=='shot_review' || report.availability==='unavailable' || report.association_origin?.type==='conflict' || report.association_origin?.report_conflict===true || !report.review_ref || (report.associations?.shot_id!=null && report.associations.shot_id!==shot.id) || (report.associations?.episode_id!=null && report.associations.episode_id!==shot.episode))continue;
    for(const ref of list(report.shot_scene_references)){
      if(ref?.shot_id!==shot.id)continue;
      const views=list(scene.views).filter(view=>view?.id===ref.id && view.sceneId===scene.id && view.path===ref.path && view.sha256===ref.sha256);
      if(views.length===1 && evidence(views[0],resources))matches.set(ref.id,views[0]);
    }
  }
  return matches.size===1?[...matches.values()][0]:matches.size>1?false:null;
}
/** @param {{shot:any, characters?:any[], scenes?:any[], referenceAssets?:any, resources?:any[], bindings?:any[]}} input */
export function buildShotAssets({shot,characters=[],scenes=[],referenceAssets={},resources=[],bindings=[]}){
  if (!shot) return [];
  resources=list(resources); characters=list(characters); scenes=list(scenes); bindings=list(bindings);
  const stale = (kind,id,characterId=null) => bindings.some(x=>x?.stale===true && x?.local_ref?.kind===kind && x?.local_ref?.id===id && (characterId===null || x?.local_ref?.character_id===characterId));
  const result=[]; const add=(kind,id,name,image,statusLabel,detailTarget=null,characterId=null)=>{const imagePath=evidence(image,resources,characterId);if(statusLabel==='已记录批准（未核验）' && imagePath && resources.some(r=>r.path===imagePath && r.sha256===image.sha256 && r.availability==='available' && r.approval_verified===true))statusLabel='已批准';const imageState=imagePath?null:!str(image?.path)?'暂无图片':resources.some(r=>r?.path===image.path && (r.availability==='unavailable' || (image.sha256 && r.sha256!==image.sha256)))?'图片不可用':'图片待核验';result.push({id:`${kind}:${id}`,kind,name,statusLabel,imagePath,imageSha256:imagePath?image.sha256:null,imageState,characterId,detailTarget});};
  const scene=scenes.find(s=>s.id===shot.sceneId);
  if(scene){const referenced=shotSceneReference(shot,scene,resources);const anchor=referenced===false?null:referenced||scene.anchor;add('scene',scene.id,scene.name,anchor,stale('scene',scene.id)?'已过期':referenced===false?'场景参考待确认':anchor?recorded(anchor):'待核验',{kind:'scene',id:scene.id});if(anchor)result[result.length-1].anchorTarget={kind:'anchor',id:anchor.id};}
  if(!scene && shot.sceneId)add('scene',shot.sceneId,shot.sceneId,null,'未登记');
  if(shot.view)add('view',shot.view.id,shot.view.id,shot.view,stale('scene',shot.sceneId)?'已过期':recorded(shot.view),{kind:'view',id:shot.view.id});
  else add('view','unbound','机位视图',null,'未绑定');
  for(const id of list(shot.characterIds)){
    const person=characters.find(c=>c.id===id);const refs=list(referenceAssets?.character_references).filter(r=>r?.character_id===id);
    const ref=refs.length===1?refs[0]:null;
    const portraits=ref?.shared_portraits;const matches=list(ref?.views).filter(v=>v?.role==='portrait_front');
    const portrait=portraits?.portrait_front ?? (matches.length===1?matches[0]:null);
    add('character',id,person?.name||id,portrait,person?.missing?'未登记':recorded(ref),{kind:'character',id},id);
    result[result.length-1].gallery=characterGallery(id,person,ref,shot,resources);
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
  const outfitGroups=new Map();
  for(const asset of result.filter(x=>x.kind==='outfit')){asset.bound=true;asset.outfitId=asset.id.slice(asset.id.lastIndexOf(':')+1);asset.members=asset.imagePath?[{...asset,id:`${asset.id}:basis`,kind:'material',name:'服装基准',detailTarget:null,needsReview:true}]:[];asset.detailTarget=null;outfitGroups.set(asset.id,asset);}
  for(const item of resources){
    if(item?.associations?.shot_id!==shot.id || !str(item.id) || !(item.kind==='asset' || item.kind==='prop' || item.media_type==='image'))continue;
    const characterId=str(item.associations?.character_id);
    const characterDirectory=str(item.path)?.startsWith('assets/images/characters/');
    const permitted=!characterDirectory ? !characterId : Boolean(characterId && list(shot.characterIds).includes(characterId) && characterPath(item.path,characterId));
    const available=item.media_type==='image' && item.availability==='available' && str(item.path) && str(item.sha256) && permitted;
    const status=!permitted?'人物关联待核验':stale('prop',item.associations?.prop_id)?'已过期':item.association_origin?.type==='planned_output'?'计划关联（未核验）':item.availability==='unavailable'?'素材不可用':available&&item.approval_verified===true?'已批准':item.status||'待核验';
    const material={id:`material:${item.id}`,kind:item.kind==='prop'?'prop':'material',name:item.title||item.id,statusLabel:status,imagePath:available?item.path:null,imageSha256:available?item.sha256:null,imageState:available?null:item.availability==='unavailable'?'图片不可用':item.path?'图片待核验':'暂无图片',characterId,detailTarget:null,needsReview:item.approval_verified!==true||!available||item.association_origin?.type==='planned_output'};
    const group=item.wardrobe_group;
    if(group && str(group.character_id) && str(group.outfit_id) && characterId===group.character_id && list(shot.characterIds).includes(characterId)){
      const key=`outfit:${group.character_id}:${group.outfit_id}`;
      let slot=outfitGroups.get(key);
      if(!slot){const person=characters.find(c=>c.id===characterId);const definitions=list(person?.outfits).filter(x=>x.outfitId===group.outfit_id);slot={id:key,kind:'outfit',name:definitions.length===1?(definitions[0].label||group.outfit_id):group.outfit_id,statusLabel:'待核验',imagePath:null,imageSha256:null,imageState:'暂无图片',characterId,outfitId:group.outfit_id,bound:false,detailTarget:null,members:[]};outfitGroups.set(key,slot);result.push(slot);}
      const duplicate=material.imageSha256 ? slot.members.findIndex(x=>x.id===`${slot.id}:basis` && x.imageSha256===material.imageSha256) : -1;
      if(duplicate>=0)slot.members[duplicate]=material;else slot.members.push(material);
      if(item.wardrobe_group_role==='anchor'&&material.imagePath){slot.imagePath=material.imagePath;slot.imageSha256=material.imageSha256;slot.imageState=null;}
    }else result.push(material);
  }
  for(const slot of outfitGroups.values()){if(slot.members.length){
    const refs=list(referenceAssets?.character_references).filter(r=>r?.character_id===slot.characterId);
    const groups=refs.length===1?list(refs[0].outfits).filter(group=>group?.outfit_id===slot.outfitId):[];
    const variants=groups.length===1?list(groups[0].variants):[];
    const packPending=variants.length===1 && (variants[0]?.status==='planned' || variants[0]?.status==='generated' || variants[0]?.approved===false);
    const count=slot.members.filter(x=>x.needsReview).length;
    slot.statusTone=stale('wardrobe',slot.outfitId,slot.characterId)?'issue':count||!slot.bound||packPending?'pending':'approved';
    slot.statusLabel=slot.statusTone==='issue'?`已过期 · ${slot.members.length} 项资料`:count?`${slot.members.length} 项图片 · ${count} 项待核验`:`${slot.members.length} 项图片 · 已核验`;
    if(packPending)slot.statusLabel+=variants[0]?.visual_approval?.user_approved===true?' · 整包已确认，正式校验待完成':' · 服装包待批准';
    else if(variants.length===1 && variants[0]?.formal_validation_status==='stage_pending')slot.statusLabel+=' · 服装包已确认，阶段待校验';
    if(!slot.bound)slot.statusLabel+=' · 未绑定本镜';slot.detailTarget=null;
  }}
  return result;
}

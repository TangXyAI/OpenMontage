type Data = Record<string, any>;

function canonicalJson(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

async function digest(value: unknown): Promise<string> {
  const bytes=new TextEncoder().encode(canonicalJson(value));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}

/** Metadata comparison only; the actual image bytes still require server-side validation. */
export async function wardrobeFreshness(character:Data|undefined,reference:Data,style:unknown):Promise<Record<string,boolean>> {
  const identity=character?.visual_identity;
  if (!identity?.face?.text||!identity?.build?.text||!identity?.hair?.text||!Array.isArray(character?.outfits)) return {};
  const identityHash=await digest({face:identity.face.text,build:identity.build.text,hair:identity.hair.text,parameters:identity.parameters??{}});
  const styleHash=style&&typeof style==='object'?await digest(style):null;
  const baseline=reference.identity_baseline||{};
  const result:Record<string,boolean>={};
  if(baseline.status==='approved') result.__baseline__=baseline.stale===true||identity.approval!=='approved'||baseline.identity_sha256!==identityHash||
    (!!styleHash&&baseline.visual_style_sha256!==styleHash);
  const shared=reference.reference_layout==='shared_identity_ghost_v1';
  if(shared) {
    for(const role of ['portrait_front','portrait_side']) {
      const portrait=reference.shared_portraits?.[role];
      if(portrait?.status==='approved') result[`__${role}__`]=baseline.stale===true||identity.approval!=='approved'||baseline.status!=='approved'||
        baseline.identity_sha256!==identityHash||portrait.approved!==true||portrait.source_identity_baseline_sha256!==baseline.sha256||
        (!!styleHash&&(baseline.visual_style_sha256!==styleHash||portrait.visual_style_sha256!==styleHash))||portrait.stale===true;
    }
  }
  for(const group of Array.isArray(reference.outfits)?reference.outfits:[]) {
    const outfit=character.outfits.find((row:Data)=>row.outfit_id===group.outfit_id);
    if(!outfit||!Array.isArray(group.variants)) continue;
    const outfitHash=await digest({top:outfit.top,bottom:outfit.bottom,details:outfit.details,overrides:outfit.overrides??{}});
    for(const variant of group.variants) {
      if(variant?.status!=='approved'||variant.approved!==true) continue;
      const key=JSON.stringify([group.outfit_id,variant.variant_id,variant.version]);
      const variantHash=await digest(variant.visual_overrides??{});
      result[key]=baseline.stale===true||identity.approval!=='approved'||outfit.approval!=='approved'||baseline.status!=='approved'||
        baseline.identity_sha256!==identityHash||variant.identity_sha256!==identityHash||variant.outfit_sha256!==outfitHash||
        variant.variant_sha256!==variantHash||variant.identity_baseline_sha256!==baseline.sha256||
        (!!styleHash&&(baseline.visual_style_sha256!==styleHash||variant.visual_style_sha256!==styleHash));
      if(shared) {
        const roles=['portrait_front','portrait_side'];
        const portraits=roles.map(role=>reference.shared_portraits?.[role]);
        const views=Array.isArray(variant.views)?variant.views:[];
        const review=variant.anchor_semantic_review;
        const reviewValid=review?.approved===true&&review.image_sha256===variant.anchor_sha256&&
          (review.method==='human'||(review.method==='llm'&&typeof review.model==='string'&&review.model.trim().length>0));
        const anchorStale=result[key]||!reviewValid||variant.anchor_stale===true;
        result[`__anchor__:${key}`]=anchorStale;
        result[key]=anchorStale||portraits.some((portrait,index)=>!portrait||portrait.status!=='approved'||portrait.approved!==true||result[`__${roles[index]}__`]===true)||
          views.length!==3||views.some((view:Data)=>view.status!=='approved'||view.approved!==true||view.source_identity_baseline_sha256!==baseline.sha256||view.source_anchor_sha256!==variant.anchor_sha256||view.stale===true);
      }
    }
  }
  return result;
}

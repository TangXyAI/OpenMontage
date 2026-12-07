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
  if(baseline.status==='approved') result.__baseline__=identity.approval!=='approved'||baseline.identity_sha256!==identityHash||
    (!!styleHash&&baseline.visual_style_sha256!==styleHash);
  for(const group of Array.isArray(reference.outfits)?reference.outfits:[]) {
    const outfit=character.outfits.find((row:Data)=>row.outfit_id===group.outfit_id);
    if(!outfit||!Array.isArray(group.variants)) continue;
    const outfitHash=await digest({top:outfit.top,bottom:outfit.bottom,details:outfit.details,overrides:outfit.overrides??{}});
    for(const variant of group.variants) {
      if(variant?.status!=='approved'||variant.approved!==true) continue;
      const key=JSON.stringify([group.outfit_id,variant.variant_id,variant.version]);
      const variantHash=await digest(variant.visual_overrides??{});
      result[key]=identity.approval!=='approved'||outfit.approval!=='approved'||baseline.status!=='approved'||
        baseline.identity_sha256!==identityHash||variant.identity_sha256!==identityHash||variant.outfit_sha256!==outfitHash||
        variant.variant_sha256!==variantHash||variant.identity_baseline_sha256!==baseline.sha256||
        (!!styleHash&&(baseline.visual_style_sha256!==styleHash||variant.visual_style_sha256!==styleHash));
    }
  }
  return result;
}

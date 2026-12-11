import { gateReport, validateScript } from '../../../short-drama/upstream/novel-script/scripts/novel-script.mjs';

const rows = value => Array.isArray(value) ? value : [];
const result = checks => ({status:checks.some(c=>c.ok===false)?'fail':checks.some(c=>c.ok!==true)?'pending':'pass',checks});

export function validateScriptStage(script, outline) {
  const validOutline = outline && ['characters','scenes','props','beats'].every(k=>Array.isArray(outline[k]));
  const errors = validOutline ? validateScript(script,{outline}).filter(message=>!message.startsWith('质量门未过：')) : validateScript(script,{}).filter(message=>!message.startsWith('质量门未过：'));
  const checks = gateReport(script,validOutline?{outline}:{}).filter(c=>c.id!=='refs-scenes'&&c.id!=='refs-characters').map(c=>({...c,run:c.ok!==null}));
  checks.unshift({id:'structure',label:'剧本结构',ok:errors.length===0,detail:errors.join('；'),run:true});
  const missing=[];
  if(validOutline) {
    const ids = Object.fromEntries(['characters','scenes','props'].map(k=>[k,new Set(outline[k].map(x=>x.id))]));
    for(const ep of rows(script?.episodes)) for(const scene of rows(ep.scenes)) {
      if(!ids.scenes.has(scene.sceneId)) missing.push(`第${ep.ep}集场景 ${scene.sceneId}`);
      for(const id of rows(scene.characters)) if(!ids.characters.has(id)) missing.push(`第${ep.ep}集角色 ${id}`);
      for(const id of rows(scene.props)) if(!ids.props.has(id)) missing.push(`第${ep.ep}集道具 ${id}`);
    }
  }
  checks.push({id:'outline-references',label:'大纲角色、场景与道具引用',ok:validOutline?missing.length===0:null,detail:validOutline?missing.join('；'):'未提供完整大纲',run:!!validOutline});
  return result(checks);
}

export function validateScriptArt(script, art) {
  if(!art || !Array.isArray(art.scenes) || !Array.isArray(art.props)) return result([{id:'script-art',label:'剧本与美术对账',ok:null,detail:'美术设定未提供或不完整',run:false}]);
  const scenes=new Map(art.scenes.map(s=>[s.id,s]));const props=new Set(art.props.map(p=>p.id));const errors=[];
  for(const ep of rows(script?.episodes)) for(const scene of rows(ep.scenes)) {
    const a=scenes.get(scene.sceneId);
    if(!a) errors.push(`第${ep.ep}集缺少美术场景 ${scene.sceneId}`);
    else if(scene.lighting && !rows(a.lighting).some(l=>l.state===scene.lighting)) errors.push(`第${ep.ep}集 ${scene.sceneId} 光照 ${scene.lighting} 未登记`);
    for(const id of rows(scene.props)) if(!props.has(id)) errors.push(`第${ep.ep}集缺少美术道具 ${id}`);
  }
  if(!Array.isArray(script?.episodes)||!script.episodes.length) errors.push('剧本缺失');
  return {...result([{id:'script-art',label:'剧本与美术场景、道具及光照对账',ok:errors.length===0,detail:errors.join('；'),run:true}]),bindings:{script,art}};
}

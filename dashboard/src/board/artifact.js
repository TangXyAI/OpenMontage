const list = value => Array.isArray(value) ? value : [];
const duration = value => { const n=Number(value);if(value==null||!Number.isFinite(n))return null;const s=Math.max(0,Math.round(n));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; };
const money = value => value==null || !Number.isFinite(Number(value)) ? null : `$${Number(value).toFixed(2)}`;
const short = (value,limit=180) => {const s=String(value??'').trim();return s.length>limit?`${s.slice(0,limit-1)}…`:s;};
const count = value => String(list(value).length);
function titles(values, selected) { return list(values).slice(0,4).filter(v=>v!=null).map((item,i)=>{if(typeof item!=='object')return {title:short(item),detail:'',selected:false};const id=item.id||item.concept_id||item.option_id;return {title:short(item.title||item.name||item.display_name||item.label||id||item.path||item.platform||item.description||`Item ${i+1}`,100),detail:short(item.hook||item.why_this_works||item.summary||item.description||item.silhouette_notes||''),selected:!!id&&id===selected};}); }
export function summarizeArtifact(name,a,projectTitle='') {
  a=a&&typeof a==='object'?a:{}; let title=a.title||a.name||projectTitle;let facts=[],items=[],lead='',rationale='',guidance='';
  const fact=(label,value)=>{if(value!==null&&value!==undefined&&value!=='')facts.push({label,value:String(value)});};
  if(name==='brief'){lead=a.hook||'';fact('platform',a.target_platform);fact('duration',duration(a.target_duration_seconds));fact('tone',a.tone);fact('style',a.style);items=titles(a.key_points);}
  else if(name==='proposal_packet'){const selected=a.selected_concept?.concept_id;title=list(a.concept_options).find(x=>x?.id===selected)?.title||'Production proposal';fact('runtime',a.production_plan?.render_runtime);fact('pipeline',a.production_plan?.pipeline);fact('estimated cost',money(a.cost_estimate?.total_estimated_usd));fact('concepts',count(a.concept_options));items=titles(a.concept_options,selected);rationale=a.selected_concept?.rationale||'';}
  else if(name==='research_brief'){title=a.topic||'Research brief';lead=a.topic||'';fact('sources',count(a.sources));fact('data points',count(a.data_points));fact('angles',count(a.angles_discovered));items=titles(a.angles_discovered);}
  else if(name==='script'){fact('duration',duration(a.total_duration_seconds));fact('sections',count(a.sections));lead=short(list(a.sections)[0]?.text,220);guidance='完整剧本可在下方查看。';}
  else if(name==='scene_plan'){title='Scene plan';const scenes=list(a.scenes);const end=scenes.reduce((m,s)=>Math.max(m,Number(s?.end_seconds)||0),0);fact('scenes',String(scenes.length));fact('duration',end?duration(end):null);items=titles(scenes);guidance='请在下方分镜中审阅时序和镜头。';}
  else if(name==='asset_manifest'){title='Generated assets';const assets=list(a.assets);fact('assets',String(assets.length));fact('types',[...new Set(assets.map(x=>x?.type).filter(Boolean))].join(', '));fact('generation cost',money(a.total_cost_usd));items=titles(assets);guidance='确认合成前，请检查下方每个生成素材。';}
  else if(name==='edit_decisions'){title='Edit decisions';if(Array.isArray(a.cuts))fact('cuts',count(a.cuts));fact('runtime',a.render_runtime||a.metadata?.render_runtime);items=titles(a.cuts);}
  else if(name==='render_report'){title='Render report';if(Array.isArray(a.outputs))fact('outputs',count(a.outputs));fact('duration',duration(a.duration_seconds));items=titles(a.outputs);}
  else if(name==='publish_log'){title='Publish plan';if(Array.isArray(a.entries))fact('destinations',count(a.entries));items=titles(list(a.entries).map(e=>({title:e.platform||e.destination||'Publish destination',description:[e.status,e.url].filter(Boolean).join(' · ')})));}
  else {for(const [k,v] of Object.entries(a)){if(['version','decision_log_ref'].includes(k))continue;if(['string','number','boolean'].includes(typeof v))fact(k.replaceAll('_',' '),short(v,90));else if(Array.isArray(v)){fact(k.replaceAll('_',' '),`${v.length} items`);if(!items.length)items=titles(v);}if(facts.length>=6)break;}}
  return {title, facts, items, lead:short(lead,220), rationale:short(rationale), guidance};
}

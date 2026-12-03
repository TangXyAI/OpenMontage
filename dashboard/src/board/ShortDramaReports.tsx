import { useState, type ComponentType } from 'react';
import { Button } from '../components/ui/button';
import { mediaURL } from '../lib/api';
import { Characters } from './Characters';
import { Staging } from './Staging';

type Data = Record<string, any>;
const EMPTY_CONTEXT:Data = {};
const titles: Record<string,string> = {
  brief:'创意需求', short_drama_outline:'改编大纲', short_drama_art:'美术设定',
  short_drama_script:'分集剧本', proposal_packet:'制作方案', short_drama_reference_assets:'参考素材',
  short_drama_staging:'场面调度', short_drama_storyboard:'分镜', asset_manifest:'生成素材',
  short_drama_edit_decisions:'分集剪辑', short_drama_render_report:'成片报告', final_review:'最终审查',
  shot_batch_plan:'视频生成批次计划', image_batch_plan:'参考图批次计划', sample_shot:'视频样片', location_sheet_sample:'场景样图',
  quality_checks:'质量门与统计',
  decision_log:'制作决策记录',
};
const labels: Record<string,string> = {
  source:'故事来源', title:'标题', name:'名称', id:'编号', description:'描述', summary:'摘要',
  hook:'开场钩子', target_platform:'发布平台', target_duration_seconds:'单集时长（秒）', metadata:'补充信息',
  short_drama:'短剧需求', total_episodes:'总集数', minutes_per_episode:'单集时长（分钟）', genre:'题材',
  adaptation:'改编说明', keep:'保留', characters:'角色', scenes:'场景', props:'道具', beats:'情节',
  episodes:'分集', episode_id:'集数', ep:'集数', synopsis:'梗概', segments:'生成段落', cuts:'镜头',
  flow:'动作与对白', text:'内容', type:'类型', speaker:'说话人', duration_seconds:'时长（秒）',
  concept_options:'制作方向', production_plan:'制作计划', selected_concept:'已选方案', cost_estimate:'费用估算',
  scene_images:'场景参考图', character_references:'角色参考图', path:'文件路径', status:'状态',
  assets:'素材', shot_outputs:'镜头清单', master_output:'成片', findings:'审查问题', checks:'检查结果',
  referenceImagePath:'场景参考图', rationale:'依据', prompt:'提示词', location:'地点',
  action:'动作', dialogue:'对白', line:'台词', lighting:'光照', characterIds:'角色编号', sceneIds:'场景编号', propIds:'道具编号',
  frame:'画面', shot:'镜头动作', camera:'运镜', seconds:'时长（秒）', size:'景别',
  anchors:'视觉锚点', states:'状态变化', warnings:'风险提示', suspense:'结尾悬念',
  review:'审查', reason:'原因', result:'结果', approval:'确认状态', scene_id:'场景编号',
};
const label = (key:string) => labels[key] || key.replaceAll('_',' ');
const statuses:Record<string,string>={planned:'待生成',pending:'待确认',unapproved:'未批准',approved:'已批准',rejected:'已拒绝',completed:'已完成',failed:'失败',awaiting_human:'等待确认'};
const list = (v:unknown):v is unknown[] => Array.isArray(v);
function keyed<T>(items:T[]) {
  const counts=new Map<string,number>();
  return items.map(item=>{const base=JSON.stringify(item)??String(item);const count=counts.get(base)??0;counts.set(base,count+1);return {item,key:`${base}:${count}`};});
}
const records=(v:unknown):Data[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
const pathIsSafe = (path:string) => !!path && !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..') && !/^[a-z]+:/i.test(path);
const sections:Record<string,Array<[string,string[]]>>={
  brief:[['创作目标',['hook','target_platform','target_duration_seconds','tone','style','key_points']],['短剧需求',['metadata','reference_material']]],
  short_drama_outline:[['改编说明',['source','params','adaptation']],['人物、场景与道具',['characters','scenes','props']],['关键情节与分集',['beats','episodes']]],
  short_drama_art:[['场景设定',['scenes']],['道具设定',['props']]],
  short_drama_script:[['剧本与分集',['source','params','episodes']]],
  proposal_packet:[['制作方向',['concept_options','selected_concept']],['制作计划与预算',['production_plan','cost_estimate','approval','metadata']]],
  short_drama_reference_assets:[['场景参考图',['scene_images']],['角色参考图',['character_references']],['批次与状态',['metadata']]],
  short_drama_storyboard:[['分集、段落与镜头',['source','aspectRatio','params','episodes']]],
  asset_manifest:[['生成素材',['assets']],['生成与费用记录',['metadata','total_cost_usd']]],
  short_drama_edit_decisions:[['分集剪辑',['episodes']],['输出设置',['metadata']]],
  short_drama_render_report:[['分集成片与审查',['episodes']],['总体信息',['metadata']]],
  final_review:[['整体审查结果',['status','issues','checks','metadata']]],
};

function Media({path,project}:{path:string;project:string}) {
  const [missing,setMissing]=useState(false);
  if (!pathIsSafe(path)) return null;
  const url=mediaURL(project,path);
  if (missing) return <p className="muted">素材无法加载，请检查项目文件。</p>;
  if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return <img className="drama-media" loading="lazy" src={url} alt="项目素材预览" onError={()=>setMissing(true)}/>;
  if (/\.(mp4|webm|mov)$/i.test(path)) return <video className="drama-media" controls preload="metadata" src={url} onError={()=>setMissing(true)}/>;
  if (/\.(mp3|wav|m4a|ogg)$/i.test(path)) return <audio controls preload="none" src={url} onError={()=>setMissing(true)}/>;
  return null;
}

function scalarDisplay(name:string,value:unknown):string {
  if(name==='status'&&typeof value==='string')return statuses[value]||value;
  if(name==='approved'&&typeof value==='boolean')return value?'已批准':'未批准';
  return String(value);
}
function ScalarValue({name,value,project}:{name:string;value:unknown;project:string}) {
  return <div className="drama-field"><span className="section-kicker">{label(name)}</span><p>{scalarDisplay(name,value)}</p>{typeof value==='string' && <Media key={value} path={value} project={project}/>}</div>;
}
function Value({name,value,project,depth=0}:{name:string;value:unknown;project:string;depth?:number}) {
  if (value==null || value==='') return null;
  if (typeof value!=='object') return <ScalarValue name={name} value={value} project={project}/>;
  if (list(value)) return <section className="drama-group"><h4>{label(name)} <span className="muted">{value.length}</span></h4>{value.length ? keyed(value).map(({item,key},i)=><Value key={key} name={`${label(name)} ${i+1}`} value={item} project={project} depth={depth+1}/>) : <p className="muted">暂无内容</p>}</section>;
  const entries=Object.entries(value as Data);
  return <section className={depth ? 'drama-record' : 'drama-content'}>{depth>0 && <h4>{label(name)}</h4>}{entries.length ? entries.map(([key,v])=><Value key={key} name={key} value={v} project={project} depth={depth+1}/>) : <p className="muted">暂无内容</p>}</section>;
}

function ExpandableValue({title,name,value,project,className}:{title:string;name:string;value:unknown;project:string;className?:string}) {
  const [open,setOpen]=useState(false);
  return <details className={className} onToggle={event=>setOpen(event.currentTarget.open)}><summary>{title}</summary>{open&&<Value name={name} value={value} project={project}/>}</details>;
}

function OutlineOverview({value,project}:{value:Data;project:string}) {
  const [showAll,setShowAll]=useState(false);
  const episodes=records(value.episodes);
  const people=records(value.characters);
  const scenes=records(value.scenes);
  if (!episodes.length) return <p className="muted">尚无分集数据，无法生成分集概览。</p>;
  const rows:Data[]=[...people.map((p):Data=>({...p,ref:'characterIds',kind:'角色'})),...scenes.map((p):Data=>({...p,ref:'sceneIds',kind:'场景'}))];
  return <section className="drama-section outline-overview"><div className="report-section-title"><div><span>STORY OVERVIEW</span><h4>故事全貌</h4></div><small>改编大纲</small></div>
    <div className="outline-metrics"><div><span>总集数</span><b>{episodes.length}<small> 集</small></b></div><div><span>出场人物</span><b>{people.length}<small> 位</small></b></div><div><span>故事场景</span><b>{scenes.length}<small> 处</small></b></div><div><span>关键情节</span><b>{records(value.beats).length}<small> 个</small></b></div></div>
    <div className="report-section-title episode-heading"><div><span>EPISODE GUIDE</span><h4>分集梗概</h4></div><small>共 {episodes.length} 集</small></div>
    <ol className="episode-grid">{keyed(episodes).map(({item:ep,key},i)=><li key={key}><div className="episode-card-head"><span>第 {ep.ep??i+1} 集</span><b>{String(ep.ep??i+1).padStart(2,'0')}</b></div>{ep.hook&&<h5>{ep.hook}</h5>}{ep.synopsis&&<p>{ep.synopsis}</p>}{ep.suspense&&<div className="episode-cliff"><span>结尾悬念</span>{ep.suspense}</div>}</li>)}</ol>
    {!!rows.length&&<details className="outline-matrix"><summary>人物与场景分集矩阵</summary><div className="drama-table"><table><thead><tr><th scope="col">项目</th>{keyed(episodes).map(({item:ep,key},i)=><th scope="col" key={key}>第 {ep.ep??i+1} 集</th>)}</tr></thead><tbody>{keyed(rows).map(({item:row,key})=><tr key={key}><th scope="row">{row.kind} · {row.name||row.id}</th>{keyed(episodes).map(({item:ep,key})=><td key={key}>{Array.isArray(ep[row.ref])?(ep[row.ref].includes(row.id)?'●':'—'):'未知'}</td>)}</tr>)}</tbody></table></div></details>}
    <details className="outline-matrix" onToggle={event=>setShowAll(event.currentTarget.open)}><summary>查看完整分集信息</summary>{showAll&&<Value name="episodes" value={episodes} project={project}/>}</details>
  </section>;
}

function StoryboardOverview({value}:{value:Data}) {
  const episodes=records(value.episodes);
  if (!episodes.length) return null;
  return <section className="drama-section"><h4>分镜节奏统计</h4><div className="drama-table"><table><thead><tr><th>集数</th><th>段落数</th><th>镜头数</th><th>镜头总时长</th></tr></thead><tbody>{keyed(episodes).map(({item:ep,key},i)=>{
    const segments=records(ep.segments);
    const cuts=segments.flatMap((s:Data)=>records(s.cuts));
    const valid=cuts.every((c:Data)=>typeof c.seconds==='number' && Number.isFinite(c.seconds));
    return <tr key={key}><th scope="row">第 {ep.ep??i+1} 集</th><td>{segments.length}</td><td>{cuts.length}</td><td>{valid?`${cuts.reduce((n:number,c:Data)=>n+c.seconds,0).toFixed(1)} 秒`:'时长不完整'}</td></tr>;
  })}</tbody></table></div></section>;
}

function ReportSection({heading,keys,value,project,initialOpen=true}:{heading:string;keys:string[];value:Data;project:string;initialOpen?:boolean}) {
  const [open,setOpen]=useState(initialOpen);
  const fields=keys.filter(k=>value[k]!=null);
  return <section className="drama-section"><div className="panel-title"><h4>{heading}</h4><Button variant="ghost" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'收起':'展开'}{heading}</Button></div>{open&&(fields.length?fields.map(k=><Value key={k} name={k} value={value[k]} project={project}/>):<p className="muted">暂无相关数据。</p>)}</section>;
}

function ReportMasthead({kicker,label,title,code}:{kicker:string;label:string;title:string;code:string}) {
  return <div className="report-masthead"><div><span className="report-kicker">{kicker} <i/> {label}</span><h2>{title}</h2></div><span className="report-masthead-code">{code}</span></div>;
}

function BriefReport({value,project}:{value:Data;project:string}) {
  const meta=value.metadata?.short_drama||{};
  const duration=meta.minutes_per_episode!=null?`${meta.minutes_per_episode} 分钟`:value.target_duration_seconds!=null?`${value.target_duration_seconds} 秒`:'待确定';
  const facts=[['题材',meta.genre],['建议集数',meta.total_episodes!=null?`${meta.total_episodes} 集`:null],['单集时长',duration],['画面比例',meta.aspect_ratio],['发布平台',value.target_platform],['对白语言',meta.language]];
  return <article className="artifact drama-report brief-report" data-artifact="brief">
    <ReportMasthead kicker="CREATIVE BRIEF" label="创意简报" title="故事的起点" code="01 / BRIEF"/>
    <div className="brief-intro"><span className="brief-intro-label">故事提案</span>{value.hook?<p>{value.hook}</p>:<p className="muted">故事梗概尚未填写。</p>}<span className="brief-intro-foot">从故事出发，确定这部作品的方向。</span></div>
    <div className="report-section-title"><div><span>PROJECT PARAMETERS</span><h4>项目设定</h4></div><small>制作基本信息</small></div>
    <div className="brief-facts">{facts.map(([name,fact])=><div key={name}><span>{name}</span><b className={!fact?'is-empty':''}>{fact||'待确定'}</b></div>)}</div>
    {Array.isArray(value.key_points)&&value.key_points.length>0&&<section className="brief-points"><div className="report-section-title"><div><span>STORY NOTES</span><h4>创作要点</h4></div></div><Value name="key_points" value={value.key_points} project={project}/></section>}
    <ReportSection heading="完整需求信息" keys={Object.keys(value).filter(key=>key!=='hook'&&key!=='key_points')} value={value} project={project} initialOpen={false}/>
    <details className="report-data"><summary>查看原始数据</summary><pre>{JSON.stringify(value,null,2)}</pre></details>
  </article>;
}

function ScreenplayReport({value,project,context}:{value:Data;project:string;context:Data}) {
  const episodes=records(value.episodes);
  const [selected,setSelected]=useState(0);
  const episode=episodes[Math.min(selected,Math.max(0,episodes.length-1))];
  const characters=records(context.short_drama_outline?.characters);
  const locations=records(context.short_drama_outline?.scenes);
  const nameFor=(id:string,items:Data[])=>items.find(item=>item.id===id)?.name||id;
  return <article className="artifact drama-report screenplay-report" data-artifact="short_drama_script">
    <ReportMasthead kicker="SCREENPLAY" label="分集剧本" title="故事，在这里发生" code="THE SCRIPT"/>
    {!episode?<p className="muted script-empty">暂无剧本内容。</p>:<>
      <div className="episode-selector" aria-label="选择剧集">{episodes.map((ep,i)=><Button key={ep.ep??JSON.stringify(ep)} variant={selected===i?'default':'ghost'} aria-pressed={selected===i} onClick={()=>setSelected(i)}>第 {ep.ep??i+1} 集</Button>)}</div>
      <div className="script-episode-head"><div><span>EPISODE {String(episode.ep??selected+1).padStart(2,'0')}</span><h4>第 {episode.ep??selected+1} 集</h4></div>{episode.targetSeconds!=null&&<small>目标时长 {episode.targetSeconds} 秒</small>}</div>
      {episode.hook&&<p className="script-hook"><span>本集开场</span>{episode.hook}</p>}
      <div className="script-scenes">{keyed(records(episode.scenes)).map(({item:scene,key},index)=><section className="script-scene" key={key}><div className="script-scene-heading"><span>{String(index+1).padStart(2,'0')}</span><b>{scene.heading||nameFor(scene.sceneId,locations)||'未命名场景'}</b>{scene.lighting&&<small>{scene.lighting}</small>}</div><div className="script-scene-body">{keyed(records(scene.flow)).map(({item:beat,key})=>{
        if(beat.speaker||beat.line)return <div className="script-dialogue" key={key}><b>{nameFor(beat.speaker,characters)}</b>{beat.delivery&&<small>（{beat.delivery}）</small>}<p>{beat.line||beat.text}</p></div>;
        if(beat.action||beat.text)return <p className="script-action" key={key}>{beat.action||beat.text}</p>;
        return <Value key={key} name="节拍" value={beat} project={project}/>;
      })}</div><ExpandableValue title="查看场次信息" name="场次" value={Object.fromEntries(Object.entries(scene).filter(([key])=>key!=='flow'))} project={project} className="script-extra"/></section>)}</div>
      {episode.cliff&&<div className="script-cliff"><span>本集悬念</span><p>{episode.cliff}</p></div>}
    </>}
    <ExpandableValue title="查看完整剧本数据" name="剧本" value={value} project={project} className="report-data"/>
  </article>;
}

function StoryboardReport({value,project}:{value:Data;project:string}) {
  const episodes=records(value.episodes);
  const [selected,setSelected]=useState(0);
  const episode=episodes[Math.min(selected,Math.max(0,episodes.length-1))];
  return <article className="artifact drama-report storyboard-report" data-artifact="short_drama_storyboard">
    <ReportMasthead kicker="STORYBOARD" label="镜头设计" title="从故事到画面" code="SHOT BY SHOT"/>
    {!episode?<p className="muted script-empty">暂无分镜内容。</p>:<>
      <div className="episode-selector" aria-label="选择剧集">{episodes.map((ep,i)=><Button key={ep.ep??JSON.stringify(ep)} variant={selected===i?'default':'ghost'} aria-pressed={selected===i} onClick={()=>setSelected(i)}>第 {ep.ep??i+1} 集</Button>)}</div>
      <StoryboardOverview value={{episodes:[episode]}}/>
      {records(episode.segments).map((segment,index)=><section className="shot-segment" key={segment.id||JSON.stringify(segment)}><div className="report-section-title"><div><span>SEQUENCE {String(index+1).padStart(2,'0')}</span><h4>{segment.id||`段落 ${index+1}`}</h4></div><small>{records(segment.cuts).length} 个镜头</small></div><div className="shot-grid">{keyed(records(segment.cuts)).map(({item:cut,key},i)=><article className="shot-card" key={key}><div className="shot-card-head"><span>镜头 {String(i+1).padStart(2,'0')}</span><small>{cut.seconds!=null?`${cut.seconds} 秒`:''}</small></div><div className="shot-tags">{cut.size&&<span>{cut.size}</span>}{cut.camera&&<span>{cut.camera}</span>}{cut.lens&&<span>{cut.lens}</span>}</div>{(cut.frame||cut.description)&&<p>{cut.frame||cut.description}</p>}{cut.shot&&<p className="shot-action"><span>镜头动作</span>{cut.shot}</p>}<ExpandableValue title="查看镜头细节" name="镜头" value={cut} project={project}/></article>)}</div><ExpandableValue title="查看段落信息" name="段落" value={Object.fromEntries(Object.entries(segment).filter(([key])=>key!=='cuts'))} project={project} className="script-extra"/></section>)}
    </>}
    <ExpandableValue title="查看完整分镜数据" name="分镜" value={value} project={project} className="report-data"/>
  </article>;
}

function ArtReport({value,project}:{value:Data;project:string}) {
  const sections:[string,string,Data[]][]=[['LOCATIONS','场景设定',records(value.scenes)],['STORY PROPS','叙事道具',records(value.props)]];
  return <article className="artifact drama-report art-report" data-artifact="short_drama_art"><ReportMasthead kicker="ART DIRECTION" label="美术设定" title="构建故事的世界" code="THE WORLD"/>
    {sections.map(([en,title,items])=><section className="art-section" key={en}><div className="report-section-title"><div><span>{en}</span><h4>{title}</h4></div><small>{items.length} 项</small></div>{items.length?<div className="art-grid">{items.map((item,i)=><article className="art-card" key={item.id||JSON.stringify(item)}><div className="art-card-number">{item.id||String(i+1).padStart(2,'0')}</div><h5>{item.name||'未命名'}</h5>{item.summary&&<p>{item.summary}</p>}{records(item.anchors).length>0&&<div className="art-anchors"><span>视觉锚点</span>{records(item.anchors).map(anchor=><i key={anchor.name||JSON.stringify(anchor)}>{anchor.name}</i>)}</div>}<ExpandableValue title="查看完整设定" name={title} value={item} project={project}/></article>)}</div>:<p className="muted">暂无{title}。</p>}</section>)}
    <ExpandableValue title="查看完整美术数据" name="美术设定" value={value} project={project} className="report-data"/>
  </article>;
}

function ReferenceAssetsReport({value,project,context}:{value:Data;project:string;context:Data}) {
  const scenes=records(value.scene_images);const characters=records(value.character_references);
  const locations=records(context.short_drama_outline?.scenes);
  const cast=records(context.short_drama_outline?.characters);
  const nameFor=(id:string,items:Data[])=>items.find(item=>item.id===id)?.name||id;
  const status=(item:Data)=>item.approved===true?'已批准':statuses[item.status]||item.status||'待确认';
  return <article className="artifact drama-report reference-report" data-artifact="short_drama_reference_assets"><ReportMasthead kicker="VISUAL REFERENCES" label="参考素材" title="让画面有迹可循" code="THE REFERENCES"/>
    <section className="reference-section"><div className="report-section-title"><div><span>LOCATIONS</span><h4>场景参考</h4></div><small>{scenes.length} 个场景</small></div>{scenes.length?<div className="reference-grid">{scenes.map((item,i)=><article className="reference-card" key={item.scene_id||JSON.stringify(item)}><div className="reference-image">{item.path&&pathIsSafe(item.path)?<Media path={item.path} project={project}/>:<div className="reference-placeholder">暂无参考图</div>}<span className="reference-number">{item.scene_id||String(i+1).padStart(2,'0')}</span></div><div className="reference-card-body"><div className="reference-card-title"><h5>{nameFor(item.scene_id,locations)||'未命名场景'}</h5><span>{status(item)}</span></div>{item.approved===false&&<small className="reference-unapproved">未批准</small>}{item.description&&<p>{item.description}</p>}{item.path&&<small className="reference-path">{item.path}</small>}<ExpandableValue title="查看素材信息" name="场景参考" value={item} project={project}/></div></article>)}</div>:<p className="muted">暂无场景参考图。</p>}</section>
    <section className="reference-section"><div className="report-section-title"><div><span>CHARACTERS</span><h4>角色参考</h4></div><small>{characters.length} 位角色</small></div>{characters.length?<div className="reference-grid">{characters.map((item,i)=><article className="reference-card" key={item.character_id||JSON.stringify(item)}><div className="reference-card-body"><div className="reference-card-title"><h5>{nameFor(item.character_id,cast)||`角色 ${i+1}`}</h5><span>{status(item)}</span></div>{item.approved===false&&<small className="reference-unapproved">未批准</small>}{item.anchor_path&&<div className="reference-image"><Media path={item.anchor_path} project={project}/></div>}{records(item.views).length>0&&<div className="reference-views">{records(item.views).map(view=><div key={view.role||view.path}><Media path={view.path||''} project={project}/><small>{view.role}</small></div>)}</div>}<ExpandableValue title="查看参考细节" name="角色参考" value={item} project={project}/></div></article>)}</div>:<p className="reference-empty">尚未添加角色参考素材</p>}</section>
    <ExpandableValue title="查看完整参考素材信息" name="参考素材" value={value} project={project} className="report-data"/>
  </article>;
}

function AssetReport({value,project}:{value:Data;project:string}) {
  const assets=records(value.assets);
  return <article className="artifact drama-report assets-report" data-artifact="asset_manifest"><ReportMasthead kicker="PRODUCTION ASSETS" label="制作素材" title="每一个镜头，都有据可循" code="ASSET LIBRARY"/>
    <section className="reference-section"><div className="report-section-title"><div><span>ASSET INVENTORY</span><h4>素材清单</h4></div><small>{assets.length} 项素材</small></div>{assets.length?<div className="reference-grid">{assets.map(item=><article className="reference-card" key={item.id||JSON.stringify(item)}>{item.path&&<div className="reference-image"><Media path={item.path} project={project}/></div>}<div className="reference-card-body"><div className="reference-card-title"><h5>{item.id||item.path||'未命名素材'}</h5><span>{item.status?statuses[item.status]||item.status:item.type||'素材'}</span></div>{item.path&&<small className="reference-path">{item.path}</small>}{item.model&&<p>模型 · {item.model}</p>}<ExpandableValue title="查看素材信息" name="素材" value={item} project={project}/></div></article>)}</div>:<div className="reference-empty">还没有生成素材。完成生成后，可以在这里逐项查看。</div>}</section>
    <ExpandableValue title="查看素材清单与记录" name="素材清单" value={value} project={project} className="report-data"/>
  </article>;
}

function ProposalReport({value,project}:{value:Data;project:string}) {
  const concepts=records(value.concept_options);const selected=value.selected_concept?.concept_id;
  const plan=value.production_plan||{};const cost=value.cost_estimate||{};
  const facts=[['制作流程',plan.pipeline],['合成方式',plan.render_runtime],['音乐方案',plan.music_source],['预计费用',cost.total_estimated_usd!=null?`$${Number(cost.total_estimated_usd).toFixed(2)}`:null]];
  return <article className="artifact drama-report proposal-report" data-artifact="proposal_packet"><ReportMasthead kicker="PRODUCTION PLAN" label="制作方案" title="把故事变成作品" code="THE TREATMENT"/>
    <section className="proposal-section"><div className="report-section-title"><div><span>CREATIVE DIRECTION</span><h4>创作方向</h4></div><small>{concepts.length} 个方案</small></div>{concepts.length?<div className="proposal-grid">{concepts.map((concept,i)=><article className={`proposal-card ${concept.id===selected?'is-selected':''}`} key={concept.id||JSON.stringify(concept)}><div className="proposal-card-head"><span>方向 {String(i+1).padStart(2,'0')}</span>{concept.id===selected&&<b>已选方案</b>}</div><h5>{concept.title||concept.name||concept.id||'未命名方向'}</h5>{(concept.description||concept.hook||concept.summary)&&<p>{concept.description||concept.hook||concept.summary}</p>}<ExpandableValue title="查看方案细节" name="创作方向" value={concept} project={project}/></article>)}</div>:<p className="reference-empty">尚未提供制作方向。</p>}{value.selected_concept?.rationale&&<p className="proposal-rationale"><span>选择依据</span>{value.selected_concept.rationale}</p>}</section>
    <section className="proposal-section"><div className="report-section-title"><div><span>PRODUCTION AT A GLANCE</span><h4>制作概览</h4></div></div><div className="brief-facts proposal-facts">{facts.map(([label,entry])=><div key={label}><span>{label}</span><b className={!entry?'is-empty':''}>{entry||'待确定'}</b></div>)}</div></section>
    <ExpandableValue title="查看完整制作方案" name="制作方案" value={value} project={project} className="report-data"/>
  </article>;
}

type SpecializedProps={value:Data;project:string;images:Data;context:Data};
function CastReport({value,project,images}:SpecializedProps){return <Characters cast={value} project={project} images={images}/>;}
const specialized:Record<string,ComponentType<SpecializedProps>>={
  short_drama_characters:CastReport, short_drama_staging:Staging, brief:BriefReport,
  short_drama_script:ScreenplayReport, short_drama_storyboard:StoryboardReport, short_drama_art:ArtReport,
  short_drama_reference_assets:ReferenceAssetsReport, asset_manifest:AssetReport, proposal_packet:ProposalReport,
};

export function ShortDramaReport({name,value,project,images,context=EMPTY_CONTEXT}:{name:string;value:Data;project:string;images:Data;context?:Data}) {
  const Specialized=specialized[name];
  if (Specialized) return <Specialized value={value} project={project} images={images} context={context}/>;
  const groups=sections[name]||[['阶段内容',Object.keys(value)]];
  const handled=new Set(groups.flatMap(([,keys])=>keys));
  const remaining=Object.keys(value).filter(k=>!handled.has(k));
  return <article className="artifact drama-report" data-artifact={name}>
    {name!=='short_drama_outline'&&<><span className="section-kicker">短剧阶段报告</span><h3>{titles[name]||label(name)}</h3></>}
    {name==='short_drama_outline'&&<OutlineOverview value={value} project={project}/>}
    {name==='short_drama_storyboard'&&<StoryboardOverview value={value}/>}
    {groups.map(([heading,keys])=><ReportSection key={heading} heading={heading} keys={name==='short_drama_outline'?keys.filter(key=>key!=='episodes'):keys} value={value} project={project} initialOpen={name!=='short_drama_outline'}/>)}
    {!!remaining.length&&<ReportSection heading="其他记录" keys={remaining} value={value} project={project}/>}
    <p className="muted">质量门与统计以已记录的检查结果为准；缺少的结果需重新检查。</p>
    <details><summary>查看完整数据</summary><pre>{JSON.stringify(value,null,2)}</pre></details>
  </article>;
}

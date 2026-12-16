import { useEffect, useId, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '../components/ui/dialog';
import { characterMediaURL, mediaURL } from '../lib/api';
import { Characters } from './Characters';
import { Staging } from './Staging';
import { OutlineReport } from './OutlineReport';
import { semanticVerdict } from '../../../skills/short-drama/upstream/semantic-review.mjs';
import { hasEarlyProvenance, isSha256 } from '../../../skills/pipelines/short-drama/scripts/character-reference-provenance.mjs';
import { STATIC_CAMERAS, hasStoryboardViewFields, implicitAnchorViews } from '../../../skills/pipelines/short-drama/scripts/storyboard-view-contract.mjs';
import { wardrobeFreshness } from './wardrobe-freshness';

type Data = Record<string, any>;
const EMPTY_CONTEXT:Data = {};
const titles: Record<string,string> = {
  brief:'创意需求', short_drama_outline:'改编大纲', short_drama_art:'美术设定',
  short_drama_script:'分集剧本', short_drama_shot_outline:'叙事切分', proposal_packet:'制作方案', short_drama_reference_assets:'参考素材',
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
  frame:'画面', shot:'镜头动作', camera:'运镜', ambientMotion:'环境动态', cameraTrigger:'运镜触发', seconds:'时长（秒）', size:'景别', sizeDetail:'景别细分',
  anchors:'视觉锚点', states:'状态变化', warnings:'风险提示', suspense:'结尾悬念',
  review:'审查', reason:'原因', result:'结果', approval:'确认状态', scene_id:'场景编号',
  label:'名称', palette:'色彩', source_tool:'生成工具', provider:'服务商', model:'模型', version:'版本',
  views:'派生视图', role:'视图类型', anchor_path:'锚点图路径', anchor_summary:'锚点图摘要',
  anchor_source_prompt:'锚点图提示词', source_prompt:'生成提示词',
  locationViews:'机位视图', locationViewId:'机位视图', view_id:'视图编号',
  anchor_inventory:'锚图物件', visible_inventory:'可见物件', narrativeSegmentId:'叙事段',
  beatRange:'节拍范围', approxSeconds:'大致时长（秒）',
};
const label = (key:string) => labels[key] || key.replaceAll('_',' ');
const statuses:Record<string,string>={planned:'待生成',pending:'待确认',unapproved:'未批准',approved:'已批准',rejected:'已拒绝',completed:'已完成',failed:'失败',awaiting_human:'等待确认'};
const list = (v:unknown):v is unknown[] => Array.isArray(v);
function keyed<T>(items:T[]) {
  const counts=new Map<string,number>();
  return items.map(item=>{const base=JSON.stringify(item)??String(item);const count=counts.get(base)??0;counts.set(base,count+1);return {item,key:`${base}:${count}`};});
}
const records=(v:unknown):Data[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
const pathIsSafe = (path:unknown):path is string => typeof path==='string' && !!path && !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..') && !/^[a-z][a-z0-9+.-]*:/i.test(path);
const imagePreviewExtension = /\.(png|jpe?g|webp|gif)$/i;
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

function Media({path,project,alt='项目素材预览',characterId}:{path:string;project:string;alt?:string;characterId?:string}) {
  const [missing,setMissing]=useState(false);
  if (!pathIsSafe(path)) return null;
  const url=characterId===undefined ? mediaURL(project,path) : characterMediaURL(project,characterId,path);
  if (missing) return <p className="muted">素材无法加载，请检查项目文件。</p>;
  if (imagePreviewExtension.test(path)) return <img className="drama-media" loading="lazy" src={url} alt={alt} onError={()=>setMissing(true)}/>;
  if (/\.(mp4|webm|mov)$/i.test(path)) return <video className="drama-media" controls preload="metadata" src={url} onError={()=>setMissing(true)}/>;
  if (/\.(mp3|wav|m4a|ogg)$/i.test(path)) return <audio controls preload="none" src={url} onError={()=>setMissing(true)}/>;
  return null;
}

function ImagePreview({path,project,title}:{path:unknown;project:string;title:string}) {
  if(typeof path!=='string'||!pathIsSafe(path))return null;
  return <Dialog><DialogTrigger asChild><button type="button" className="art-image" aria-label={`放大${title}`}><Media path={path} project={project}/></button></DialogTrigger><DialogContent title={title}><Media path={path} project={project}/></DialogContent></Dialog>;
}

function scalarDisplay(name:string,value:unknown):string {
  if(name==='status'&&typeof value==='string')return statuses[value]||value;
  if(name==='approved'&&typeof value==='boolean')return value?'已批准':'未批准';
  return String(value);
}
type PreviewPath = (value:string, name:string)=>{path:string;characterId?:string}|null;
function ScalarValue({name,value,project,previewPath}:{name:string;value:unknown;project:string;previewPath?:PreviewPath}) {
  const preview = typeof value==='string' ? (previewPath ? previewPath(value,name) : {path:value}) : null;
  return <div className="drama-field"><span className="section-kicker">{label(name)}</span><p>{scalarDisplay(name,value)}</p>{preview && <Media key={preview.path} {...preview} project={project}/>}{typeof value==='string'&&['prompt','promptLocal','negativePrompt','sheet'].includes(name)&&<CopyText text={value} label="复制提示词"/>}</div>;
}
function Value({name,value,project,depth=0,previewPath}:{name:string;value:unknown;project:string;depth?:number;previewPath?:PreviewPath}) {
  if (value==null || value==='') return null;
  if (typeof value!=='object') return <ScalarValue name={name} value={value} project={project} previewPath={previewPath}/>;
  if (list(value)) return <section className="drama-group"><h4>{label(name)} <span className="muted">{value.length}</span></h4>{value.length ? keyed(value).map(({item,key},i)=><Value key={key} name={`${label(name)} ${i+1}`} value={item} project={project} depth={depth+1} previewPath={previewPath}/>) : <p className="muted">暂无内容</p>}</section>;
  const entries=Object.entries(value as Data);
  return <section className={depth ? 'drama-record' : 'drama-content'}>{depth>0 && <h4>{label(name)}</h4>}{entries.length ? entries.map(([key,v])=><Value key={key} name={key} value={v} project={project} depth={depth+1} previewPath={previewPath}/>) : <p className="muted">暂无内容</p>}</section>;
}

export function ExpandableValue({title,name,value,project,className,previewPath}:{title:string;name:string;value:unknown;project:string;className?:string;previewPath?:PreviewPath}) {
  const [open,setOpen]=useState(false);
  return <details className={className} onToggle={event=>setOpen(event.currentTarget.open)}><summary>{title}</summary>{open&&<Value name={name} value={value} project={project} previewPath={previewPath}/>}</details>;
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

function ShotWardrobeBindings({cut,cast}:{cut:Data;cast:Data[]}) {
  const bindings=records(cut.character_outfits);
  if (!bindings.length) return null;
  return <div className="shot-wardrobe"><b>角色造型</b>{bindings.map((binding,index)=>{
    const character=cast.find(row=>row.id===binding.character_id);
    const outfit=records(character?.outfits).find(row=>row.outfit_id===binding.outfit_id);
    return <span key={`${binding.character_id}:${index}`}>{character?.name||binding.character_id} · {outfit?.label||binding.outfit_id||'未指定造型'} · {binding.variant_id==='base'?'基础':binding.variant_id||'未指定版本'} v{binding.version??'—'}</span>;
  })}</div>;
}

function ReportSection({heading,keys,value,project,initialOpen=true,previewPath}:{heading:string;keys:string[];value:Data;project:string;initialOpen?:boolean;previewPath?:PreviewPath}) {
  const [open,setOpen]=useState(initialOpen);
  const fields=keys.filter(k=>value[k]!=null);
  return <section className="drama-section"><div className="panel-title"><h4>{heading}</h4><Button variant="ghost" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'收起':'展开'}{heading}</Button></div>{open&&(fields.length?fields.map(k=><Value key={k} name={k} value={value[k]} project={project} previewPath={previewPath}/>):<p className="muted">暂无相关数据。</p>)}</section>;
}

function ReportMasthead({kicker,label,title,code}:{kicker:string;label:string;title:string;code:string}) {
  return <div className="report-masthead"><div><span className="report-kicker">{kicker} <i/> {label}</span><h2>{title}</h2></div><span className="report-masthead-code">{code}</span></div>;
}

function SemanticPanel({value,checks,context}:{value:Data;checks:[string,string][];context?:Data}) {
  const results=checks.map(([id,label])=>({id,label,...semanticVerdict(value,id,context)}));
  const reviewed=results.some(item=>item.ok!==null);
  return <details className="report-semantic"><summary>查看语义评审</summary><ul>{results.map(item=><li key={item.id}><b>{item.label}：{item.ok===null?'待评审':item.ok?'通过':'未通过'}</b><p>{item.detail}</p></li>)}</ul>{reviewed&&<p>评审模型：{value.semantic_review?.model}</p>}</details>;
}

function ReportTools({value,project,quality,filename,checks,semanticContext,showQuality=true}:{value:Data;project:string;quality?:Data;filename:string;checks?:[string,string][];semanticContext?:Data;showQuality?:boolean}) {
  const download=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);};
  const verdicts=checks?.map(([id])=>semanticVerdict(value,id,semanticContext).ok);
  const done=verdicts?.filter(result=>result!==null).length;
  const failed=verdicts?.filter(result=>result===false).length||0;
  return <><div className="report-tools"><Button variant="outline" onClick={download}>导出 JSON</Button>{showQuality&&(quality?<ExpandableValue title="查看质量检查" name="质量检查" value={quality} project={project}/>:<p className="muted">质量检查尚未提供</p>)}{checks&&<span>语义评审 {done} / {checks.length}</span>}{failed>0&&<span role="alert">{failed} 项未通过</span>}</div>{checks&&<SemanticPanel value={value} checks={checks} context={semanticContext}/>}</>;
}

function CopyText({text,label}:{text:string;label:string}) {
  const [status,setStatus]=useState('');
  const copy=async()=>{try{await navigator.clipboard.writeText(text);setStatus('已复制');}catch{setStatus('复制失败');}};
  return <span className="report-copy"><Button variant="ghost" onClick={copy}>{label}</Button><span role="status">{status}</span></span>;
}

function ScriptOverview({episodes,characters,locations}:{episodes:Data[];characters:Data[];locations:Data[]}) {
  const scenes=episodes.flatMap(ep=>records(ep.scenes).map((scene,index)=>({ep:ep.ep,index:index+1,scene})));
  const lines=new Map<string,string[]>();
  for(const {scene} of scenes) for(const beat of records(scene.flow)) if(typeof beat.line==='string') {
    const speaker=String(beat.speaker||'未知');lines.set(speaker,[...(lines.get(speaker)||[]),beat.line]);
  }
  const display=(id:string,items:Data[])=>items.find(item=>item.id===id)?.name||id;
  return <section className="drama-section"><h3>剧本概览</h3><p>{episodes.length} 集 · {scenes.length} 场 · {[...lines.values()].reduce((n,items)=>n+items.length,0)} 句台词</p>
    <details><summary>场次总表</summary><div className="drama-table"><table><thead><tr><th>集</th><th>场</th><th>场景</th><th>光照</th><th>人物</th></tr></thead><tbody>{scenes.map(({ep,index,scene})=><tr key={`${ep}:${index}`}><td>{ep}</td><td>{index}</td><td>{display(scene.sceneId,locations)}</td><td>{scene.lighting||'—'}</td><td>{(scene.characters||[]).map((id:string)=>display(id,characters)).join('、')}</td></tr>)}</tbody></table></div></details>
    <details><summary>按角色查看台词</summary>{[...lines.entries()].map(([id,items])=><section key={id}><h4>{display(id,characters)}</h4><CopyText text={items.join('\n')} label={`复制${display(id,characters)}全部台词`}/><ol>{items.map((line,index)=><li key={`${id}:${index}`}>{line}</li>)}</ol></section>)}</details>
    <p className="muted">时长需要基于实际表演或大模型评审，未使用固定动作时长推断。</p>
  </section>;
}

function BriefReport({value,project,approved,sourceFiles=[]}:{value:Data;project:string;approved?:boolean;sourceFiles?:Data[]}) {
  const meta=value.metadata?.short_drama||{};
  const duration=meta.minutes_per_episode!=null?`${meta.minutes_per_episode} 分钟`:value.target_duration_seconds!=null?`${value.target_duration_seconds} 秒`:'待确定';
  const facts=[['题材',meta.genre],[approved?'已确认集数':'建议集数',meta.total_episodes!=null?`${meta.total_episodes} 集`:null],['单集时长',duration],['画面比例',meta.aspect_ratio],['发布平台',value.target_platform],['对白语言',meta.language]];
  return <article className="artifact drama-report brief-report" data-artifact="brief">
    <ReportMasthead kicker="CREATIVE BRIEF" label="创意简报" title="故事的起点" code="01 / BRIEF"/>
    <div className="brief-intro"><span className="brief-intro-label">故事提案</span>{value.hook?<p>{value.hook}</p>:<p className="muted">故事梗概尚未填写。</p>}<span className="brief-intro-foot">从故事出发，确定这部作品的方向。</span></div>
    <section className="brief-sources"><div className="report-section-title"><div><span>STORY SOURCE</span><h3>故事原文</h3></div><small>{sourceFiles.length} 份文件</small></div>{sourceFiles.length?<ul>{keyed(sourceFiles).map(({item:file,key})=>{const available=file.available===true&&typeof file.path==='string'&&pathIsSafe(file.path);return <li key={key}><span>{available?<a href={mediaURL(project,file.path)} target="_blank" rel="noreferrer">{file.name||'原文文件'} ↗</a>:file.name||'原文文件'}</span>{!available&&<small>文件不可用</small>}</li>;})}</ul>:<p className="muted">暂无原文</p>}</section>
    <div className="report-section-title"><div><span>PROJECT PARAMETERS</span><h4>项目设定</h4></div><small>制作基本信息</small></div>
    <div className="brief-facts">{facts.map(([name,fact])=><div key={name}><span>{name}</span><b className={!fact?'is-empty':''}>{fact||'待确定'}</b></div>)}</div>
    {Array.isArray(value.key_points)&&value.key_points.length>0&&<section className="brief-points"><div className="report-section-title"><div><span>STORY NOTES</span><h4>创作要点</h4></div></div><Value name="key_points" value={value.key_points} project={project}/></section>}
  </article>;
}

function ScreenplayReport({value,project,context,quality}:{value:Data;project:string;context:Data;quality?:Data}) {
  const episodes=records(value.episodes);
  const [params,setParams]=useSearchParams();
  const headingRef=useRef<HTMLHeadingElement>(null);
  const episodeParam=params.get('episode');
  const found=episodes.findIndex((item,i)=>String(item.ep??i+1)===episodeParam);
  const selected=found<0?0:found;
  const episode=episodes[selected];
  const [sceneIndex,setSceneIndex]=useState(0);
  const [segmentIndex,setSegmentIndex]=useState(0);
  useEffect(()=>{setSceneIndex(0);setSegmentIndex(0);},[episodeParam]);
  const selectEpisode=(index:number)=>{setSceneIndex(0);setSegmentIndex(0);const next=new URLSearchParams(params); next.set('episode',String(episodes[index].ep??index+1)); setParams(next); requestAnimationFrame(()=>headingRef.current?.scrollIntoView({block:'start',behavior:'instant'}));};
  const characters=records(context.short_drama_outline?.characters);
  const locations=records(context.short_drama_outline?.scenes);
  const nameFor=(id:string,items:Data[])=>items.find(item=>item.id===id)?.name||id;
  const speakerIds=Array.from(new Set([...characters.map(item=>item.id),...episodes.flatMap(item=>records(item.scenes).flatMap(scene=>records(scene.flow).map(beat=>beat.speaker)))].filter((id):id is string=>typeof id==='string'&&id.length>0))).sort();
  const rawScenes:unknown[]=Array.isArray(episode?.scenes)?episode.scenes:[];
  const scenes:Data[]=rawScenes.map(item=>item&&typeof item==='object'&&!Array.isArray(item)?item as Data:{heading:'无效场次',flow:[]});
  const selectedScene=Math.min(sceneIndex,Math.max(0,scenes.length-1));
  const scene=scenes[selectedScene];
  const rawFlow:unknown[]=Array.isArray(scene?.flow)?scene.flow:[];
  const hasMalformedFlow=rawFlow.some(item=>!item||typeof item!=='object'||Array.isArray(item));
  const flow:Data[]=rawFlow.map(item=>item&&typeof item==='object'&&!Array.isArray(item)?item as Data:{text:typeof item==='string'?item:JSON.stringify(item)??'未填写'});
  const narrativeEpisode=records(context.short_drama_shot_outline?.episodes).find(item=>String(item.ep)===String(episode?.ep??selected+1));
  const allSegments=records(narrativeEpisode?.segments);
  const sceneSegments=allSegments.filter(segment=>Number.isInteger(segment.sceneIndex)?segment.sceneIndex===selectedScene:segment.sceneId===scene?.sceneId&&scenes.filter(item=>item.sceneId===segment.sceneId).length===1);
  const unassigned=allSegments.filter(segment=>Number.isInteger(segment.sceneIndex)?segment.sceneIndex<0||segment.sceneIndex>=scenes.length||!rawScenes[segment.sceneIndex]||typeof rawScenes[segment.sceneIndex]!=='object'||Array.isArray(rawScenes[segment.sceneIndex]):scenes.filter(item=>item.sceneId===segment.sceneId).length!==1);
  const validRange=(segment:Data)=>!hasMalformedFlow&&Array.isArray(segment.flowRange)&&segment.flowRange.length===2&&segment.flowRange.every(Number.isInteger)&&segment.flowRange[0]>=0&&segment.flowRange[0]<=segment.flowRange[1]&&segment.flowRange[1]<flow.length&&segment.sceneIndex===selectedScene&&(!segment.sceneId||!scene?.sceneId||segment.sceneId===scene.sceneId);
  const overlaps=(segment:Data)=>validRange(segment)&&sceneSegments.some(other=>other!==segment&&validRange(other)&&segment.flowRange[0]<=other.flowRange[1]&&other.flowRange[0]<=segment.flowRange[1]);
  const isMapped=(segment:Data)=>validRange(segment)&&!overlaps(segment);
  const coveredIndexes=new Set<number>();
  sceneSegments.filter(isMapped).forEach(segment=>{for(let i=segment.flowRange[0];i<=segment.flowRange[1];i++)coveredIndexes.add(i);});
  const unlinked=flow.filter((_,index)=>!coveredIndexes.has(index));
  const segment=sceneSegments[Math.min(segmentIndex,Math.max(0,sceneSegments.length-1))];
  const storyboard=context.short_drama_storyboard;
  const hasStoryboard=!!storyboard&&typeof storyboard==='object'&&!Array.isArray(storyboard);
  const covered=records(storyboard?.episodes).some(item=>String(item.ep)===String(episode?.ep??selected+1)&&records(item.segments).some(shot=>shot.narrativeSegmentId===segment?.id));
  const renderFlow=(items:Data[])=>keyed(items).map(({item:beat,key})=>{
    if(beat.speaker||beat.line){const colorIndex=Math.max(0,speakerIds.indexOf(beat.speaker));const style={'--speaker-hue':(28+colorIndex*137)%360} as CSSProperties;return <div className="script-message" key={key} style={style}><span className="script-avatar" aria-hidden="true">{(nameFor(beat.speaker,characters)||'人').slice(0,1)}</span><div className="script-message-bubble"><b>{nameFor(beat.speaker,characters)||'未知人物'}</b><span>{beat.line||beat.text}</span>{beat.delivery&&<small>（{beat.delivery}）</small>}</div>{typeof beat.line==='string'&&<CopyText text={beat.line} label="复制台词"/>}</div>;}
    if(beat.action||beat.text)return <p className="script-action" key={key}>{beat.action||beat.text}</p>;
    return <Value key={key} name="节拍" value={beat} project={project}/>;
  });
  return <article className="artifact drama-report screenplay-report" data-artifact="short_drama_script">
    {!episode?<p className="muted script-empty">暂无剧本内容。</p>:<>
      <div className="episode-selector" aria-label="选择剧集">{episodes.map((ep,i)=><Button key={ep.ep??JSON.stringify(ep)} variant={selected===i?'default':'ghost'} aria-pressed={selected===i} onClick={()=>selectEpisode(i)}>第 {ep.ep??i+1} 集</Button>)}</div>
      <div className="script-episode-head"><div><span>EPISODE {String(episode.ep??selected+1).padStart(2,'0')}</span><h4 ref={headingRef} tabIndex={-1}>第 {episode.ep??selected+1} 集</h4></div>{episode.targetSeconds!=null&&<small>目标时长 {episode.targetSeconds} 秒</small>}</div>
      {episode.hook&&<p className="script-hook"><span>本集开场</span>{episode.hook}</p>}
      <div className="script-scenes">
        <div className="script-navigation"><span>场次</span><div className="script-number-tabs" role="group" aria-label="选择场次">{scenes.map((item,index)=>{const title=item.heading||nameFor(item.sceneId,locations)||'未命名场景';const number=String(index+1).padStart(3,'0');return <button type="button" key={index} aria-label={`场次 ${number} ${title}`} aria-pressed={selectedScene===index} onClick={()=>{setSceneIndex(index);setSegmentIndex(0);}}>{number}</button>;})}</div></div>
        {!scenes.length&&<p className="muted">本集暂无场次。</p>}
        {sceneSegments.length>0&&<div className="script-navigation"><span>叙事切分</span><div className="script-number-tabs" role="group" aria-label="选择叙事段">{sceneSegments.map((item,index)=>{const number=String(index+1).padStart(3,'0');return <button type="button" key={item.id||index} aria-label={`叙事段 ${number} ${item.summary||'未填写'}`} aria-pressed={segment===item} onClick={()=>setSegmentIndex(index)}>{number}</button>;})}</div></div>}
        {scene&&narrativeEpisode&&sceneSegments.length===0&&<p className="muted">本场暂无可定位的叙事切分，显示完整正文。</p>}
        {scene&&<section className="script-scene"><div className="script-scene-heading"><span>{String(selectedScene+1).padStart(3,'0')}</span><b>{scene.heading||nameFor(scene.sceneId,locations)||'未命名场景'}</b>{scene.lighting&&<small>{scene.lighting}</small>}</div>
          {segment&&<div className="script-segment-head"><strong>{segment.summary||'未填写'}</strong><div>{typeof segment.approxSeconds==='number'&&<span>约 {segment.approxSeconds} 秒</span>}<span>{!hasStoryboard?'待分镜':covered?'已覆盖':'未覆盖'}</span></div></div>}
          {segment&&!isMapped(segment)&&<p className="script-mapping-warning">无法精确关联剧本正文；请查看未关联正文。{Array.isArray(segment.beatRange)&&` 大纲节拍 ${segment.beatRange.join(' – ')}`}</p>}
          <div className="script-scene-body">{segment?(isMapped(segment)?renderFlow(flow.slice(segment.flowRange[0],segment.flowRange[1]+1)):null):sceneSegments.length===0?renderFlow(flow):null}</div>
          {sceneSegments.length>0&&unlinked.length>0&&<details className="script-unlinked"><summary>未关联正文（{unlinked.length} 拍）</summary>{renderFlow(unlinked)}</details>}
          <ExpandableValue title="查看场次信息" name="场次" value={Object.fromEntries(Object.entries(scene).filter(([key])=>key!=='flow'))} project={project} className="script-extra"/>
        </section>}
        {unassigned.length>0&&<details className="script-unlinked"><summary>无法定位场次的叙事段（{unassigned.length}）</summary>{unassigned.map((item,index)=><p key={item.id||index}>{item.summary||item.id||'未填写'} · 无法精确关联场次</p>)}</details>}
      </div>
      {episode.cliff&&<div className="script-cliff"><span>本集悬念</span><p>{episode.cliff}</p></div>}
    </>}
    <details className="script-support"><summary>剧本概览与导出</summary><ScriptOverview episodes={episodes} characters={characters} locations={locations}/></details><ReportTools value={value} project={project} showQuality={false} filename="script.json" checks={[["duration","时长"],["hook-open","钩子兑现"],["action-prose","动作与对白"]]}/>
    <ScriptQuality quality={quality} project={project} episodes={episodes} currentEpisode={episode?.ep??selected+1}/>
  </article>;
}

function ScriptQuality({quality,project,episodes,currentEpisode}:{quality?:Data;project:string;episodes:Data[];currentEpisode:string|number}) {
  const [selectedEpisode,setSelectedEpisode]=useState(String(currentEpisode));
  const [selectedCheck,setSelectedCheck]=useState(0);
  useEffect(()=>{setSelectedEpisode(String(currentEpisode));setSelectedCheck(0);},[currentEpisode]);
  if(!quality)return <p className="muted">质量检查尚未提供</p>;
  const rows=records(quality.episode_checks);
  const status=(row:Data|undefined)=>!row?'pending':row.status==='fail'||row.status==='failed'||records(row.checks).some(c=>c.ok===false)?'fail':row.status==='pass'&&records(row.checks).length>0&&records(row.checks).every(c=>c.ok===true&&c.run!==false)?'pass':'pending';
  const checkStatus=(check:Data)=>check.run!==true||typeof check.ok!=='boolean'?'pending':check.ok?'pass':'fail';
  const shortLabels:Record<string,string>={'剧本结构':'剧本结构','每集时长在目标 ±15% 内':'时长','单句台词 ≤ 35 字':'台词长度','说话人在本场人物里，或明确标画外音 VO':'说话人','每集开场钩子与结尾悬念都落在纸面':'钩子悬念','钩子的具象在全集前 3 拍内兑现（hookBeat 认领）':'开场兑现','每场至少一个动作节拍——纯对白的场是广播剧':'动作节拍','动作描述叙述体，台词只进 dialogue 字段':'动作与对白','大纲爽点逐集认领':'爽点认领','大纲角色、场景与道具引用':'大纲引用'};
  const statusText={pass:'通过',fail:'未通过',pending:'待检查'};
  const row=rows.find(item=>String(item.episode)===selectedEpisode);
  const checks=records(row?.checks);
  const activeCheck=Math.min(selectedCheck,Math.max(0,checks.length-1));
  const check=checks[activeCheck];
  const counts={pass:0,fail:0,pending:0};
  for(const [i,ep] of episodes.entries()){const row=rows.find(r=>String(r.episode)===String(ep.ep??i+1));counts[status(row)]++;}
  return <section className="script-quality"><h3>质量检查</h3><p><span>{counts.pass} 集通过</span> · <span>{counts.fail} 集未通过</span> · <span>{counts.pending} 集待检查</span></p>
    <div className="quality-matrix-legend" aria-label="状态图例">{(['pass','fail','pending'] as const).map(key=><span key={key}><i className={`quality-${key}`}/>{statusText[key]}</span>)}</div>
    <div className="quality-matrix-label">选择集数</div><div className="quality-matrix-episodes" role="group" aria-label="质量检查集数">{episodes.map((ep,i)=>{const id=String(ep.ep??i+1);const state=status(rows.find(item=>String(item.episode)===id));return <button type="button" className={`quality-matrix-cell quality-${state}`} key={`${id}:${i}`} aria-label={`第 ${id} 集，${statusText[state]}`} aria-pressed={selectedEpisode===id} onClick={()=>{setSelectedEpisode(id);setSelectedCheck(0);}}>{id.padStart(2,'0')}</button>;})}</div>
    {episodes.length>0?<div className="quality-matrix-detail"><h4>第 {selectedEpisode} 集 · 检查项目</h4>{checks.length?<><div className="quality-matrix-checks" role="group" aria-label="检查项目">{checks.map((item,i)=>{const label=item.label||item.name||item.id||'检查项';const state=checkStatus(item);return <button type="button" key={i} className={`quality-matrix-cell quality-${state}`} aria-label={`${label}，${statusText[state]}`} aria-pressed={i===activeCheck} onClick={()=>setSelectedCheck(i)}>{Object.hasOwn(shortLabels,label)?shortLabels[label]:label}</button>;})}</div>{check&&<div className="quality-matrix-explanation"><strong>{check.label||check.name||check.id||'检查项'}</strong><p>{typeof check.detail==='string'&&check.detail.trim()?check.detail:'暂无说明'}</p></div>}</>:<p className="muted">本集暂无检查项目。</p>}</div>:<p className="muted">暂无剧集检查。</p>}
    <ExpandableValue title="查看完整质量检查" name="质量检查" value={quality} project={project}/></section>;
}

function StoryboardProduction({board,script}:{board:Data;script:Data|undefined}) {
  const episodes=records(script?.episodes);const batches=new Map<string,{scene:string;lighting:string;segments:string[]}>();
  const dialogue:{segment:string;cut:number;speaker:string;line:string}[]=[];let unmatched=0;let invalidClaims=0;
  for(const episode of records(board.episodes)) for(const segment of records(episode.segments)) {
    const source=episodes.find(item=>item.ep===episode.ep);const scene=records(source?.scenes)[Number(segment.sceneIndex)-1];
    if(!scene){unmatched++;continue;}
    const key=JSON.stringify([scene.sceneId,scene.lighting]);const batch:{scene:string;lighting:string;segments:string[]}=batches.get(key)||{scene:scene.sceneId||'未注明',lighting:scene.lighting||'未注明',segments:[]};
    batch.segments.push(segment.id||'未编号');batches.set(key,batch);
    for(const [index,cut] of records(segment.cuts).entries()) {
      const flow=Array.isArray(scene.flow)?scene.flow:[];const range=cut.beats;
      if(!Array.isArray(range)||range.length!==2||!Number.isInteger(range[0])||!Number.isInteger(range[1])||range[0]<1||range[1]<range[0]||range[1]>flow.length){invalidClaims++;continue;}
      for(const beat of flow.slice(range[0]-1,range[1])) if(beat&&typeof beat.line==='string')dialogue.push({segment:segment.id,cut:index+1,speaker:beat.speaker||'未注明',line:beat.line});
    }
  }
  return <section className="drama-section"><h3>生成批次单</h3>{!script?<p className="muted">未提供对应剧本，无法生成批次。</p>:<>{unmatched>0&&<p role="status">{unmatched} 个段落无法匹配剧本场次。</p>}{[...batches.values()].map(batch=><p key={JSON.stringify([batch.scene,batch.lighting])}>{batch.scene} · {batch.lighting}：{batch.segments.join('、')}</p>)}</>}
    <h3>配音对齐单</h3><p className="muted">场内对白沿用已确认的原生音频方案。</p>{invalidClaims>0&&<p role="status">{invalidClaims} 个镜头的节拍引用不完整，无法确认其对白。</p>}{dialogue.map((item,index)=><p key={`${item.segment}:${item.cut}:${index}`}>{item.segment} · 镜头 {item.cut} · {item.speaker}：<span>{item.line}</span></p>)}{script&&!dialogue.length&&!invalidClaims&&!unmatched&&<p className="muted">没有可对齐的台词。</p>}
  </section>;
}

function AmbientMotion({ value }: { value: unknown }) {
  const text = typeof value === 'string' ? value.trim() : '';
  return <div className="shot-ambient" data-field="ambientMotion"><b>环境动态</b>{text ? <><p>{text}</p><CopyText text={text} label="复制环境动态" /></> : <p className="warning">未填写</p>}</div>;
}

function CameraTrigger({ cut }: { cut: Data }) {
  const text = typeof cut.cameraTrigger === 'string' ? cut.cameraTrigger.trim() : '';
  const moving = typeof cut.camera === 'string' && cut.camera !== '' && !STATIC_CAMERAS.includes(cut.camera);
  if (!text && !moving) return null;
  return <div className="shot-camera-trigger" data-field="cameraTrigger"><b>运镜触发</b>{text ? <p>{text}</p> : <p className="warning">运镜未绑定触发动作</p>}</div>;
}

function ShotLocationView({cut,views}:{cut:Data;views:Map<string,Data>}) {
  const viewId = typeof cut.locationViewId==='string' ? cut.locationViewId.trim() : '';
  if (!viewId) return <div className="shot-location-view" data-field="locationViewId"><b>机位视图</b><p className="warning">未绑定机位视图</p></div>;
  const view = views.get(viewId);
  const role = typeof view?.role==='string' && view.role ? view.role : '';
  const scene = typeof view?.scene_id==='string' && view.scene_id ? view.scene_id : '';
  return <div className="shot-location-view" data-field="locationViewId"><b>机位视图</b><p><span className="shot-view-id">{viewId}</span>{role?<span className="shot-view-role">{role}</span>:<span className="muted">视图类型未填写</span>}{scene&&<span className="muted">{scene}</span>}</p></div>;
}

type SceneLighting = { state: string; detail: string; prompt: string };

function resolveSceneLighting(context: Data, ep: unknown, sceneIndex: unknown, locationId?: unknown): SceneLighting {
  const empty = { state: '', detail: '', prompt: '' };
  const episodeNumber = Number(ep);
  const sceneNumber = Number(sceneIndex);
  if (!Number.isFinite(episodeNumber) || !Number.isFinite(sceneNumber)) return empty;
  const stagingScene = records(context.short_drama_staging?.scenes)
    .find(scene => Number(scene.ep) === episodeNumber && Number(scene.scene) === sceneNumber);
  const physicalId = typeof locationId === 'string' && locationId.trim() ? locationId.trim() : null;
  const stagingLocation = physicalId && stagingScene
    ? records(context.short_drama_staging?.locations).find(loc => loc.sceneId === stagingScene.sceneId && loc.locationId === physicalId)
    : null;
  const lightingSource = physicalId ? stagingLocation : stagingScene;
  const detail = typeof lightingSource?.lightingDetail === 'string' ? lightingSource.lightingDetail.trim() : '';
  let state = typeof lightingSource?.lighting === 'string' ? lightingSource.lighting.trim() : '';
  if (!state && !physicalId) {
    const scriptEpisode = records(context.short_drama_script?.episodes).find(row => Number(row.ep) === episodeNumber);
    const scriptScene = records(scriptEpisode?.scenes)[sceneNumber - 1];
    state = typeof scriptScene?.lighting === 'string' ? scriptScene.lighting.trim() : '';
  }
  const artScene = stagingScene
    ? records(context.short_drama_art?.scenes).find(scene => scene.id === stagingScene.sceneId)
    : null;
  const artLocation = physicalId ? records(artScene?.locations).find(loc => loc.location_id === physicalId) : null;
  const rawArtLighting = physicalId ? artLocation?.lighting : artScene?.lighting;
  const artEntries = Array.isArray(rawArtLighting) ? rawArtLighting : [];
  const stateOf = (item: unknown): string => {
    if (typeof item === 'string') return item.trim();
    if (item && typeof item === 'object') {
      const value = (item as { state?: unknown }).state;
      return typeof value === 'string' ? value.trim() : '';
    }
    return '';
  };
  if (!state) {
    if (typeof rawArtLighting === 'string' && rawArtLighting.trim()) state = rawArtLighting.trim();
    else state = artEntries.map(stateOf).filter(Boolean).join('；');
  }
  const promptOf = (item: unknown): string => {
    if (item && typeof item === 'object') {
      const value = (item as { prompt?: unknown }).prompt;
      return typeof value === 'string' ? value.trim() : '';
    }
    return '';
  };
  let prompt = '';
  if (state) {
    const match = artEntries.find(item => stateOf(item) === state);
    if (match) prompt = promptOf(match);
  }
  if (!prompt && artEntries.length === 1) prompt = promptOf(artEntries[0]);
  return { state, detail, prompt };
}

function ShotLighting({ cut, sceneLighting }: { cut: Data; sceneLighting: SceneLighting }) {
  const override = typeof cut.lighting === 'string' ? cut.lighting.trim() : '';
  const state = sceneLighting.state.trim();
  const detail = sceneLighting.detail.trim();
  const prompt = sceneLighting.prompt.trim();
  if (!override && !state && !detail && !prompt) {
    return <div className="shot-lighting" data-field="lighting"><b>光照</b><p className="warning">未解析到光照</p></div>;
  }
  return <div className="shot-lighting" data-field="lighting">
    <b>光照</b>
    {override && <p><span className="lighting-source">切级覆盖</span>{override}</p>}
    {state && <p className={override ? 'scene-light' : undefined}><span className="lighting-source">场景光</span>{state}</p>}
    {detail && <p className="lighting-detail"><span className="lighting-source">光线</span>{detail}</p>}
    {!detail && prompt && <details className="lighting-art"><summary>查看美术光照描述</summary><p>{prompt}</p></details>}
  </div>;
}

function StoryboardReport({value,project,quality,context}:{value:Data;project:string;quality?:Data;context:Data}) {
  const episodes=records(value.episodes);
  const viewAware=hasStoryboardViewFields(value);
  const viewsById=implicitAnchorViews(context.short_drama_reference_assets);
  for (const view of records(value.locationViews)) {
    if (typeof view.view_id==='string'&&view.view_id) viewsById.set(view.view_id,view);
  }
  const [selected,setSelected]=useState(0);
  const episode=episodes[Math.min(selected,Math.max(0,episodes.length-1))];
  return <article className="artifact drama-report storyboard-report" data-artifact="short_drama_storyboard">
    <ReportMasthead kicker="STORYBOARD" label="镜头设计" title="从故事到画面" code="SHOT BY SHOT"/>
    <ReportTools value={value} project={project} quality={quality} filename="storyboard.json" checks={[["dialogue-fit","对白时长"],["h3-lang","提示词语言"],["frame-prompt","画面提示词"],["seedance-shot","镜头正文"],["size-phrase","景别一致性"]]} semanticContext={{script:context.short_drama_script??null,outline:context.short_drama_outline??null,cast:context.short_drama_characters??null,art:context.short_drama_art??null}}/>
    {!episode?<p className="muted script-empty">暂无分镜内容。</p>:<>
      <div className="episode-selector" aria-label="选择剧集">{episodes.map((ep,i)=><Button key={ep.ep??JSON.stringify(ep)} variant={selected===i?'default':'ghost'} aria-pressed={selected===i} onClick={()=>setSelected(i)}>第 {ep.ep??i+1} 集</Button>)}</div>
      <StoryboardOverview value={{episodes:[episode]}}/>
      <div className="storyboard-rhythm" role="group" aria-label="分镜节奏带">{records(episode.segments).map((segment,index)=><div className="rhythm-segment" key={segment.id||JSON.stringify(segment)}>{keyed(records(segment.cuts)).map(({item:cut,key},cutIndex)=><button type="button" key={key} style={{flexGrow:typeof cut.seconds==='number'&&cut.seconds>0?cut.seconds:1}} onClick={()=>document.getElementById(`segment-${segment.id||index}`)?.scrollIntoView({block:'start'})} aria-label={`${segment.id||index+1} 镜头 ${cutIndex+1}，${cut.seconds??'未知'} 秒`}>{cut.seconds??'—'}s</button>)}</div>)}</div>
      {records(episode.segments).map((segment,index)=>{const sceneLighting=resolveSceneLighting(context,episode.ep,segment.sceneIndex,segment.locationId);return <section id={`segment-${segment.id||index}`} className="shot-segment" key={segment.id||JSON.stringify(segment)}><div className="report-section-title"><div><span>SEQUENCE {String(index+1).padStart(2,'0')}</span><h4>{segment.id||`段落 ${index+1}`}</h4></div><small>{records(segment.cuts).length} 个镜头</small></div><AmbientMotion value={segment.ambientMotion}/><div className="shot-grid">{keyed(records(segment.cuts)).map(({item:cut,key},i)=><article className="shot-card" key={key}><div className="shot-card-head"><span>镜头 {String(i+1).padStart(2,'0')}</span><small>{cut.seconds!=null?`${cut.seconds} 秒`:''}</small></div><div className="shot-tags">{(cut.size||cut.sizeDetail)&&<span>{[cut.size,cut.sizeDetail].filter(Boolean).join(' · ')}</span>}{cut.camera&&<span>{cut.camera}</span>}{cut.lens&&<span>{cut.lens}</span>}</div><ShotLighting cut={cut} sceneLighting={sceneLighting}/>{viewAware&&<ShotLocationView cut={cut} views={viewsById}/>}<CameraTrigger cut={cut}/><ShotWardrobeBindings cut={cut} cast={records(context.short_drama_characters?.characters)}/>{(cut.frame||cut.description)&&<p>{cut.frame||cut.description}</p>}{typeof cut.frame==='string'&&<CopyText text={cut.frame} label="复制画面提示词"/>}{cut.shot&&<p className="shot-action"><span>镜头动作</span>{cut.shot}</p>}<ExpandableValue title="查看镜头细节" name="镜头" value={cut} project={project}/></article>)}</div>{typeof segment.h3Prompt==='string'&&<details><summary>H3 提示词</summary><pre>{segment.h3Prompt}</pre><CopyText text={segment.h3Prompt} label="复制 H3 提示词"/></details>}<ExpandableValue title="查看段落信息" name="段落" value={Object.fromEntries(Object.entries(segment).filter(([key])=>key!=='cuts'))} project={project} className="script-extra"/></section>;})}
    </>}
    <StoryboardProduction board={value} script={context.short_drama_script}/>
  </article>;
}

function ArtReport({value,project,quality}:{value:Data;project:string;quality?:Data}) {
  const sections:[string,string,Data[]][]=[['LOCATIONS','场景设定',records(value.scenes)],['STORY PROPS','叙事道具',records(value.props)]];
  const checks:[string,string][]=[["no-people","无人"],["english","提示词语言"],...(records(value.props).length?[["prop-scale","道具尺度"],["prop-hands","无手"],["prop-white","白色背景"]] as [string,string][]:[])];
  return <article className="artifact drama-report art-report" data-artifact="short_drama_art"><ReportMasthead kicker="ART DIRECTION" label="美术设定" title="构建故事的世界" code="THE WORLD"/><ReportTools value={value} project={project} quality={quality} filename="art.json" checks={checks}/>
    {sections.map(([en,title,items])=><section className="art-section" key={en}><div className="report-section-title"><div><span>{en}</span><h4>{title}</h4></div><small>{items.length} 项</small></div>{items.length?<div className="art-grid">{items.map((item,i)=><article className="art-card" key={item.id||JSON.stringify(item)}><div className="art-card-number">{item.id||String(i+1).padStart(2,'0')}</div><ImagePreview path={item.sheetImage} project={project} title={item.name||title}/><h5>{item.name||'未命名'}</h5>{item.summary&&<p>{item.summary}</p>}{records(item.anchors).length>0&&<div className="art-anchors"><span>视觉锚点</span>{records(item.anchors).map(anchor=><i key={anchor.name||JSON.stringify(anchor)}>{anchor.name}</i>)}</div>}<ExpandableValue title="查看完整设定" name={title} value={item} project={project}/></article>)}</div>:<p className="muted">暂无{title}。</p>}</section>)}
  </article>;
}

function NarrativeCutReport({value,context}:SpecializedProps) {
  const episodes=records(value.episodes);
  const storyboard=context.short_drama_storyboard;
  const hasStoryboard=!!storyboard&&typeof storyboard==='object'&&!Array.isArray(storyboard);
  const covered=new Set<string>();
  for (const episode of records(storyboard?.episodes)) for (const segment of records(episode.segments)) {
    if (typeof segment.narrativeSegmentId==='string'&&segment.narrativeSegmentId) covered.add(segment.narrativeSegmentId);
  }
  const locations=records(context.short_drama_outline?.scenes);
  const nameFor=(id:unknown)=>locations.find(item=>item.id===id)?.name||(typeof id==='string'?id:'未填写');
  return <article className="artifact drama-report narrative-cut-report" data-artifact="short_drama_shot_outline">
    <ReportMasthead kicker="NARRATIVE CUTS" label="叙事切分" title="先讲清每一段故事" code="THE NARRATIVE BEATS"/>
    {!episodes.length?<p className="muted script-empty">暂无叙事切分内容。</p>:episodes.map((episode,index)=>{
      const segments=records(episode.segments);
      const totalSeconds=segments.reduce((sum,segment)=>sum+(typeof segment.approxSeconds==='number'?segment.approxSeconds:0),0);
      return <section className="drama-section" key={episode.ep??index}>
        <div className="report-section-title"><div><span>EPISODE {String(episode.ep??index+1).padStart(2,'0')}</span><h4>第 {episode.ep??index+1} 集</h4></div><small>{segments.length} 段 · 约 {totalSeconds} 秒</small></div>
        <div className="narrative-cut-list">{segments.map((segment,segmentIndex)=>{
          const id=typeof segment.id==='string'?segment.id:'';
          const isCovered=!!id&&covered.has(id);
          const state=!hasStoryboard?'待分镜':isCovered?'已覆盖':'未覆盖';
          const range=Array.isArray(segment.flowRange)&&segment.flowRange.length===2&&Number.isInteger(segment.sceneIndex)?`第 ${segment.sceneIndex+1} 场 · 第 ${segment.flowRange[0]+1}–${segment.flowRange[1]+1} 拍`:Array.isArray(segment.beatRange)&&segment.beatRange.length===2?`${segment.beatRange[0]} – ${segment.beatRange[1]}`:'未填写';
          return <article className="narrative-cut" key={id||JSON.stringify(segment)}>
            <div className="narrative-cut-head"><span>{id||`第 ${segmentIndex+1} 段`}</span><b className={!hasStoryboard?'is-pending':isCovered?'is-covered':'is-missing'}>{state}</b></div>
            <p className="narrative-cut-summary">{typeof segment.summary==='string'&&segment.summary?segment.summary:'未填写'}</p>
            <dl className="narrative-cut-meta">
              <div><dt>场次</dt><dd>{segment.sceneId?nameFor(segment.sceneId):'未填写'}</dd></div>
              <div><dt>节拍</dt><dd>{range}</dd></div>
              <div><dt>大致时长</dt><dd>{typeof segment.approxSeconds==='number'?`${segment.approxSeconds} 秒`:'未填写'}</dd></div>
            </dl>
          </article>;
        })}</div>
      </section>;
    })}
  </article>;
}

const characterImageStatus = (status:string) => status==='generated' ? '待审' : statuses[status]||status||'待确认';
const referenceStatus = (item:Data) => item.approved===true?'已批准':statuses[item.status]||item.status||'待确认';
const hasRecordedImagePath = (path:unknown):path is string => typeof path==='string' && path.trim().length>0;
const unsupportedImagePreview = '此格式不支持图片预览';

function referenceImagePath(path:unknown, characterId?:string):string|null {
  if (!hasRecordedImagePath(path) || path.includes(':')) return null;
  const normalized=path.replaceAll('\\','/');
  if (normalized.startsWith('/')) return null;
  const segments=normalized.split('/');
  if (characterId!==undefined) {
    if (!/^C\d{2}$/.test(characterId) || !normalized.startsWith(`assets/images/characters/${characterId}/`) ||
        segments.includes('.') || segments.includes('..')) return null;
  }
  const parts:string[]=[];
  for (const segment of segments) {
    if (!segment || segment==='.') continue;
    if (segment==='..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(segment);
  }
  const result=parts.join('/');
  return pathIsSafe(result) ? result : null;
}

function ReferenceViewPreview({path,project,role,characterId}:{path:unknown;project:string;role?:string;characterId?:string}) {
  if (!hasRecordedImagePath(path)) return <small>缺少图片路径</small>;
  const resolved=referenceImagePath(path,characterId);
  if (!resolved) return <small>{characterId && referenceImagePath(path) ? '图片路径不符合角色目录要求' : '图片路径不在项目内'}</small>;
  if (!imagePreviewExtension.test(resolved)) return <small>{unsupportedImagePreview}</small>;
  return <Media key={resolved} path={resolved} project={project} alt={role} characterId={characterId}/>;
}

function CharacterReferenceCard({item,name,project,wardrobe=false}:{item:Data;name:string;project:string;wardrobe?:boolean}) {
  const views=records(item.views);
  const hasAnchorStatus=typeof item.anchor_status==='string';
  const isEarlyPack=hasEarlyProvenance(item,views);
  const characterId=isEarlyPack ? String(item.character_id??'') : undefined;
  const detailPreviewPath:PreviewPath=(value,field)=>{
    if (!['anchor_path','path'].includes(field) || !imagePreviewExtension.test(value)) return null;
    const path=referenceImagePath(value,characterId);
    return path ? {path,characterId} : null;
  };
  const anchorPath=referenceImagePath(item.anchor_path,characterId);
  const showAnchorPreview=hasRecordedImagePath(item.anchor_path) ||
    (hasAnchorStatus && item.anchor_status!=='planned');
  const anchorPreviewable=anchorPath && imagePreviewExtension.test(anchorPath);
  const currentAnchorDigest=isEarlyPack && isSha256(item.anchor_sha256) ? item.anchor_sha256 : null;
  const viewEntries=views.map(view=>({
    view,
    stale:view.stale===true || (currentAnchorDigest!==null &&
      isSha256(view.source_anchor_sha256) && view.source_anchor_sha256!==currentAnchorDigest),
  }));
  const anchorStale=item.anchor_stale===true;
  const packStale=item.stale===true || anchorStale || viewEntries.some(entry=>entry.stale);
  const anchorStatus=anchorStale?'已过期':characterImageStatus(item.anchor_status);
  const packStatus=packStale?'已过期'
    :hasAnchorStatus&&item.status==='generated'&&item.approved!==true?'待审'
    :wardrobe&&item.status==='approved'&&item.approved===true?'已批准（来源待校验）':referenceStatus(item);
  const anchorSource=[item.anchor_source_tool,item.anchor_provider,item.anchor_model]
    .filter(part=>typeof part==='string'&&part).join(' · ');

  return <article className="reference-card">
    <div className="reference-card-body">
      <div className="reference-card-title">
        <h5>{name}</h5>
        <span>{hasAnchorStatus?`参考图组：${packStatus}`:packStatus}</span>
      </div>
      {!hasAnchorStatus&&item.approved===false&&<small className="reference-unapproved">未批准</small>}
      {wardrobe&&typeof item.purpose==='string'&&item.purpose&&<p>用途：{item.purpose}</p>}
      {wardrobe&&item.visual_overrides&&typeof item.visual_overrides==='object'&&Object.keys(item.visual_overrides).length>0&&<ExpandableValue title="查看特殊造型变化" name="特殊造型变化" value={item.visual_overrides} project={project}/>}
      {item.stale===true&&typeof item.stale_reason==='string'&&<p>{item.stale_reason}</p>}
      {hasAnchorStatus&&<p>锚点：{anchorStatus}</p>}
      {anchorStale&&typeof item.anchor_stale_reason==='string'&&<p>{item.anchor_stale_reason}</p>}
      {showAnchorPreview&&<div className="reference-image [&>.drama-media]:object-contain!">
        {anchorPreviewable
          ? <Media key={anchorPath} path={anchorPath} characterId={characterId} project={project} alt={`${name}锚点图`}/>
          : <div className="reference-placeholder">{anchorPath?unsupportedImagePreview:'暂无可用锚点图'}</div>}
      </div>}
      {typeof item.anchor_summary==='string'&&<p>{item.anchor_summary}</p>}
      {anchorSource&&<p>生成来源：{anchorSource}</p>}
      {views.length>0&&<div className="reference-views">
        {viewEntries.map(({view,stale})=><div key={view.role||view.path}>
          <ReferenceViewPreview path={view.path} project={project} role={view.role} characterId={characterId}/>
          <small>{view.role}</small>
          {stale&&<>
            <small className="reference-unapproved">已过期</small>
            {typeof view.stale_reason==='string'&&view.stale_reason&&<small>{view.stale_reason}</small>}
          </>}
        </div>)}
      </div>}
      <ExpandableValue title="查看参考细节" name="角色参考" value={item} project={project} previewPath={detailPreviewPath}/>
    </div>
  </article>;
}

function WardrobeThumbnail({path,project,characterId}:{path:unknown;project:string;characterId:string}) {
  const [missing,setMissing]=useState(false);
  const resolved=referenceImagePath(path,characterId);
  return <span className="wardrobe-tab-thumbnail" aria-hidden="true">{resolved&&imagePreviewExtension.test(resolved)&&!missing
    ? <img src={characterMediaURL(project,characterId,resolved)} alt="" loading="lazy" onError={()=>setMissing(true)}/>
    : <span>暂无图</span>}</span>;
}

function WardrobeReferenceCards({item,name,project,character,style}:{item:Data;name:string;project:string;character?:Data;style?:unknown}) {
  const [freshness,setFreshness]=useState<Record<string,boolean>>({});
  const [selected,setSelected]=useState<string | null>(null);
  const tabId=useId();
  useEffect(()=>{let active=true;setFreshness({});void wardrobeFreshness(character,item,style).then(result=>{if(active)setFreshness(result);}).catch(()=>{});return()=>{active=false;};},[character,item,style]);
  const baseline=item.identity_baseline||{};
  const groups=records(item.outfits);
  const outfits=records(character?.outfits);
  const baselineStatus=baseline.stale||freshness.__baseline__?'已过期':baseline.status==='approved'?'已批准（来源待校验）':characterImageStatus(baseline.status);
  const variants=groups.flatMap(group=>records(group.variants).map(variant=>{
    const outfit=outfits.find(row=>row.outfit_id===group.outfit_id);
    const title=`${outfit?.label||group.outfit_id} · ${variant.variant_id==='base'?'基础造型':variant.variant_id} v${variant.version??'—'}`;
    const key=JSON.stringify([group.outfit_id,variant.variant_id,variant.version]);
    const baselineMismatch=variant.approved===true&&(baseline.status!=='approved'||!isSha256(variant.identity_baseline_sha256)||variant.identity_baseline_sha256!==baseline.sha256||freshness[key]===true);
    const shared=item.reference_layout==='shared_identity_ghost_v1';
    const anchorStale=variant.anchor_stale===true||(shared&&freshness[`__anchor__:${key}`]===true);
    const views=records(variant.views).map(view=>shared?{...view,stale:view.stale===true||anchorStale||view.source_identity_baseline_sha256!==baseline.sha256||view.source_anchor_sha256!==variant.anchor_sha256}:view);
    const entry={...variant,character_id:item.character_id,stale:variant.stale===true||baselineMismatch,anchor_stale:anchorStale,anchor_status:variant.anchor_status||'planned',...(!variant.anchor_status||variant.anchor_status==='planned'?{anchor_path:undefined}:{}),views};
    return {key,title,entry};
  }));
  const activeIndex=Math.max(0,variants.findIndex(variant=>variant.key===selected));
  return <div className="wardrobe-reference-list">
    <article className="reference-card"><div className="reference-card-body"><div className="reference-card-title"><h5>{name} · 身份基准</h5><span>{baselineStatus}</span></div>
      {['generated','approved','rejected'].includes(baseline.status)&&hasRecordedImagePath(baseline.path)&&<ReferenceViewPreview path={baseline.path} project={project} role={`${name}身份基准`} characterId={item.character_id}/>}
      {baseline.summary&&<p>{baseline.summary}</p>}{baseline.model&&<p>生成来源：{[baseline.source_tool,baseline.provider,baseline.model].filter(Boolean).join(' · ')}</p>}
    </div></article>
    {item.reference_layout==='shared_identity_ghost_v1'&&<section className="shared-identity-portraits" aria-label={`${name}共用身份肖像`}>
      <h5>共用身份肖像</h5><p>以下正脸和侧脸由各套服装共同引用。</p>
      <div className="reference-views">{(['portrait_front','portrait_side'] as const).map(role=>{
        const portrait=item.shared_portraits?.[role];
        const label=role==='portrait_front'?'共用正脸':'共用侧脸';
        const state=freshness[`__${role}__`]?'已过期':portrait?.status==='approved'&&portrait.approved===true?'已批准（来源待校验）':characterImageStatus(portrait?.status);
        return <div key={role}><ReferenceViewPreview path={portrait?.path} project={project} role={label} characterId={item.character_id}/><small>{label} · {state}</small>{portrait&&<ExpandableValue title={`查看${label}来源`} name={`${label}来源`} value={portrait} project={project}/>}</div>;
      })}</div>
    </section>}
    {variants.length>0&&<div className="wardrobe-variants">
      <div className="wardrobe-tabs" role="tablist" aria-label={`${name}服装造型`}>
        {variants.map((variant,index)=><button key={variant.key} type="button" role="tab" id={`${tabId}-tab-${index}`} aria-controls={`${tabId}-panel-${index}`} aria-selected={index===activeIndex} tabIndex={index===activeIndex?0:-1} onClick={()=>setSelected(variant.key)} onKeyDown={event=>{
          let next=index;
          if(event.key==='ArrowRight') next=(index+1)%variants.length;
          else if(event.key==='ArrowLeft') next=(index-1+variants.length)%variants.length;
          else if(event.key==='Home') next=0;
          else if(event.key==='End') next=variants.length-1;
          else return;
          event.preventDefault();setSelected(variants[next].key);
          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
        }}>
          <WardrobeThumbnail key={String(variant.entry.anchor_path)} path={variant.entry.anchor_path} project={project} characterId={String(item.character_id??'')}/>
          <span>{variant.title}</span>
        </button>)}
      </div>
      <div role="tabpanel" id={`${tabId}-panel-${activeIndex}`} aria-labelledby={`${tabId}-tab-${activeIndex}`}>
        <CharacterReferenceCard key={variants[activeIndex].key} item={variants[activeIndex].entry} name={variants[activeIndex].title} project={project} wardrobe/>
      </div>
    </div>}
  </div>;
}

function inventorySummary(value:unknown):{items:number;total:number}|null {
  if (!Array.isArray(value)) return null;
  const rows=records(value);
  return {items:rows.length,total:rows.reduce((sum,row)=>sum+(typeof row.count==='number'?row.count:1),0)};
}
function inventoryList(value:unknown):string {
  const rows=records(value);
  if (!rows.length) return '未填写';
  return rows.map(row=>`${row.name??'未命名'}${typeof row.count==='number'?` ×${row.count}`:''}`).join('、');
}
function sceneAnchorRow(rows:Data[]):Data|undefined {
  return rows.find(row=>row.role==='establishing' || /-V1$/.test(String(row.view_id||''))) || rows[0];
}
function SceneViewCard({item,project,anchor}:{item:Data;project:string;anchor?:Data}) {
  const viewId=typeof item.view_id==='string'&&item.view_id?item.view_id:'未填写';
  const role=typeof item.role==='string'&&item.role?item.role:'未填写';
  const isAnchor=item===anchor;
  const anchorInventory=inventorySummary(anchor?.anchor_inventory);
  const visibleInventory=inventorySummary(item.visible_inventory);
  const comparison=isAnchor
    ? `锚图物件：${anchorInventory?`${anchorInventory.items} 项（共 ${anchorInventory.total} 件）`:'未填写'}`
    : `可见物件：${visibleInventory?`${visibleInventory.items} 项${anchorInventory?` / 锚图：${anchorInventory.items} 项`:' / 锚图：未填写'}`:'未填写'}`;
  return <article className="reference-card scene-view-card">
    <div className="reference-image">{item.path&&pathIsSafe(item.path)?<Media path={item.path} project={project}/>:<div className="reference-placeholder">无视图</div>}<span className="reference-number">{viewId==='未填写'?(item.scene_id||'未填写'):viewId}</span></div>
    <div className="reference-card-body">
      <div className="reference-card-title"><h5>{role}</h5><span>{referenceStatus(item)}</span></div>
      {item.approved===false&&<small className="reference-unapproved">未批准</small>}
      <p className="scene-view-meta"><span>{item.scene_id?`场景 ${item.scene_id}`:'场景未填写'}</span></p>
      {item.description&&<p>{item.description}</p>}
      <p className="scene-inventory">{comparison}</p>
      {isAnchor
        ? <p className="scene-inventory-detail">锚图清单：{inventoryList(item.anchor_inventory)}</p>
        : <p className="scene-inventory-detail">可见清单：{inventoryList(item.visible_inventory)}</p>}
      {item.path&&<small className="reference-path">{item.path}</small>}
      <ExpandableValue title="查看素材信息" name="场景参考" value={item} project={project}/>
    </div>
  </article>;
}
function SceneViewGroups({scenes,project,locations}:{scenes:Data[];project:string;locations:Data[]}) {
  if (!scenes.length) return <p className="muted">无视图</p>;
  const groups=new Map<string,Data[]>();
  for (const row of scenes) {
    const sceneId=typeof row.scene_id==='string'&&row.scene_id?row.scene_id:'未填写';
    groups.set(sceneId,[...(groups.get(sceneId)||[]),row]);
  }
  return <div className="scene-view-groups">{[...groups.entries()].map(([sceneId,rows])=>{
    const anchor=sceneAnchorRow(rows);
    const name=locations.find(item=>item.id===sceneId)?.name||sceneId;
    return <section className="scene-view-group" key={sceneId}>
      <div className="scene-view-head"><h5>{name}</h5><small>{rows.length} 个视图</small></div>
      <div className="reference-grid">{rows.map((item,i)=><SceneViewCard key={item.view_id||`${sceneId}:${i}`} item={item} project={project} anchor={anchor}/>)}</div>
    </section>;
  })}</div>;
}

function ReferenceAssetsReport({value,project,context}:{value:Data;project:string;context:Data}) {
  const scenes=records(value.scene_images);const characters=records(value.character_references);
  const locations=records(context.short_drama_outline?.scenes);
  const characterBible=records(context.short_drama_characters?.characters);
  const cast=characterBible.length?characterBible:records(context.short_drama_outline?.characters);
  const style=value.metadata?.character_reference_style;
  const nameFor=(id:string,items:Data[])=>items.find(item=>item.id===id)?.name||id;
  return <article className="artifact drama-report reference-report" data-artifact="short_drama_reference_assets"><ReportMasthead kicker="VISUAL REFERENCES" label="参考素材" title="让画面有迹可循" code="THE REFERENCES"/>
    <section className="reference-section"><div className="report-section-title"><div><span>LOCATIONS</span><h4>场景参考</h4></div><small>{scenes.length} 个视图</small></div><SceneViewGroups scenes={scenes} project={project} locations={locations}/></section>
    <section className="reference-section">
      <div className="report-section-title"><div><span>CHARACTERS</span><h4>角色参考</h4></div><small>{characters.length} 位角色</small></div>
      {style&&typeof style==='object'&&!Array.isArray(style)&&Object.keys(style).length>0&&<section className="drama-section">
        <h5>角色参考视觉风格</h5>
        <Value name="角色参考视觉风格" value={style} project={project}/>
      </section>}
      {characters.length?<div className="reference-grid">
        {characters.map((item,i)=>Array.isArray(item.outfits)?<WardrobeReferenceCards key={item.character_id||JSON.stringify(item)} item={item} name={nameFor(item.character_id,cast)||`角色 ${i+1}`} project={project} character={cast.find(row=>row.id===item.character_id)} style={style}/>:<CharacterReferenceCard key={item.character_id||JSON.stringify(item)} item={item} name={nameFor(item.character_id,cast)||`角色 ${i+1}`} project={project}/>)}
      </div>:<p className="reference-empty">尚未添加角色参考素材</p>}
    </section>
  </article>;
}

function AssetReport({value,project}:{value:Data;project:string}) {
  const assets=records(value.assets);
  return <article className="artifact drama-report assets-report" data-artifact="asset_manifest"><ReportMasthead kicker="PRODUCTION ASSETS" label="制作素材" title="每一个镜头，都有据可循" code="ASSET LIBRARY"/>
    <section className="reference-section"><div className="report-section-title"><div><span>ASSET INVENTORY</span><h4>素材清单</h4></div><small>{assets.length} 项素材</small></div>{assets.length?<div className="reference-grid">{assets.map(item=><article className="reference-card" key={item.id||JSON.stringify(item)}>{item.path&&<div className="reference-image"><Media path={item.path} project={project}/></div>}<div className="reference-card-body"><div className="reference-card-title"><h5>{item.id||item.path||'未命名素材'}</h5><span>{item.status?statuses[item.status]||item.status:item.type||'素材'}</span></div>{item.path&&<small className="reference-path">{item.path}</small>}{item.model&&<p>模型 · {item.model}</p>}<ExpandableValue title="查看素材信息" name="素材" value={item} project={project}/></div></article>)}</div>:<div className="reference-empty">还没有生成素材。完成生成后，可以在这里逐项查看。</div>}</section>
  </article>;
}

function ProposalReport({value,project}:{value:Data;project:string}) {
  const concepts=records(value.concept_options);const selected=value.selected_concept?.concept_id;
  const plan=value.production_plan||{};const cost=value.cost_estimate||{};
  const music=typeof plan.music_source==='object'&&plan.music_source!==null ? plan.music_source.source_type : plan.music_source;
  const facts=[['制作流程',plan.pipeline],['合成方式',plan.render_runtime],['音乐方案',music],['预计费用',cost.total_estimated_usd!=null?`$${Number(cost.total_estimated_usd).toFixed(2)}`:null]];
  return <article className="artifact drama-report proposal-report" data-artifact="proposal_packet"><ReportMasthead kicker="PRODUCTION PLAN" label="制作方案" title="把故事变成作品" code="THE TREATMENT"/>
    <section className="proposal-section"><div className="report-section-title"><div><span>CREATIVE DIRECTION</span><h4>创作方向</h4></div><small>{concepts.length} 个方案</small></div>{concepts.length?<div className="proposal-grid">{concepts.map((concept,i)=><article className={`proposal-card ${concept.id===selected?'is-selected':''}`} key={concept.id||JSON.stringify(concept)}><div className="proposal-card-head"><span>方向 {String(i+1).padStart(2,'0')}</span>{concept.id===selected&&<b>已选方案</b>}</div><h5>{concept.title||concept.name||concept.id||'未命名方向'}</h5>{(concept.description||concept.hook||concept.summary)&&<p>{concept.description||concept.hook||concept.summary}</p>}<ExpandableValue title="查看方案细节" name="创作方向" value={concept} project={project}/></article>)}</div>:<p className="reference-empty">尚未提供制作方向。</p>}{value.selected_concept?.rationale&&<p className="proposal-rationale"><span>选择依据</span>{value.selected_concept.rationale}</p>}</section>
    <section className="proposal-section"><div className="report-section-title"><div><span>PRODUCTION AT A GLANCE</span><h4>制作概览</h4></div></div><div className="brief-facts proposal-facts">{facts.map(([label,entry])=><div key={label}><span>{label}</span><b className={!entry?'is-empty':''}>{entry||'待确定'}</b></div>)}</div></section>
  </article>;
}

function EditReport({value,project,quality}:{value:Data;project:string;quality?:Data}) {
  const episodes=records(value.episodes);
  return <article className="artifact drama-report" data-artifact="short_drama_edit_decisions"><ReportMasthead kicker="EPISODE EDIT" label="分集剪辑" title="镜头与时间线" code="THE EDIT"/><ReportTools value={value} project={project} quality={quality} filename="edit.json"/>
    {episodes.map((episode,index)=><section className="drama-section" key={episode.episode_id||episode.ep||JSON.stringify(episode)}><h3>第 {episode.ep??episode.episode_id??index+1} 集</h3><div className="drama-table"><table><thead><tr><th>顺序</th><th>镜头</th><th>目标时长</th><th>文件</th></tr></thead><tbody>{records(episode.shot_outputs).map((shot,i)=><tr key={shot.shot_id||JSON.stringify(shot)}><td>{i+1}</td><td>{shot.shot_id||'—'}</td><td>{shot.target_seconds??shot.target_duration_seconds??'—'}</td><td>{shot.final_path||shot.path||'—'}</td></tr>)}</tbody></table></div><ExpandableValue title="查看完整时间线" name="时间线" value={episode} project={project}/></section>)}
    {!episodes.length&&<p className="muted">暂无分集剪辑记录。</p>}
  </article>;
}

function RenderReport({value,project,quality}:{value:Data;project:string;quality?:Data}) {
  const episodes=records(value.episodes);
  return <article className="artifact drama-report" data-artifact="short_drama_render_report"><ReportMasthead kicker="FINAL DELIVERY" label="成片审查" title="逐集交付" code="THE MASTERS"/><ReportTools value={value} project={project} quality={quality} filename="render-report.json"/>
    <div className="reference-grid">{episodes.map((episode,index)=><article className="reference-card" key={episode.ep||episode.episode_id||JSON.stringify(episode)}><div className="reference-card-body"><div className="reference-card-title"><h5>第 {episode.ep??episode.episode_id??index+1} 集</h5><span>{episode.review_status||episode.status||'待审查'}</span></div>{episode.master_output&&<><small className="reference-path">{episode.master_output}</small><Media path={episode.master_output} project={project}/></>}<p>{episode.duration_seconds!=null?`${episode.duration_seconds} 秒 · `:''}{episode.resolution||''}{episode.fps?` · ${episode.fps} fps`:''}</p><ExpandableValue title="查看审查与镜头" name="成片" value={episode} project={project}/></div></article>)}</div>{!episodes.length&&<p className="muted">暂无成片记录。</p>}
  </article>;
}

type SpecializedProps={value:Data;project:string;images:Data;context:Data;quality?:Data;approved?:boolean;sourceFiles?:Data[]};
function CharacterAnchorSample({value,project,context}:SpecializedProps) {
  const {character_id:characterId, path, sha256} = value;
  const anchors = records(context.short_drama_reference_assets?.character_references)
    .filter(row => row.character_id===characterId);
  const samplePath = typeof characterId==='string' ? referenceImagePath(path,characterId) : null;
  const matches = samplePath && anchors.length===1 && isSha256(sha256) &&
    sha256===anchors[0].anchor_sha256 && samplePath===referenceImagePath(anchors[0].anchor_path,characterId);

  return <article className="artifact drama-report" data-artifact="character_anchor_sample">
    <h3>人物锚点样张</h3>
    {matches
      ? <ReferenceViewPreview path={samplePath} characterId={characterId} project={project} role={`${characterId} 锚点样张`}/>
      : <p className="muted">无法预览样张：当前阶段没有角色、路径和图片摘要都相符的锚点记录。</p>}
    <Value name="样张记录" value={value} project={project} previewPath={()=>null}/>
  </article>;
}

function characterOutfitStatus(value:unknown):string {
  const outfits=records(value);
  if (!outfits.length) return '未填写';
  return outfits.map(outfit=>`${outfit.label||outfit.outfit_id||'未命名'} · ${statuses[outfit.approval]||outfit.approval||'待确认'}`).join('；');
}
function characterPackStatus(reference:Data|undefined):string {
  if (!reference) return '未填写';
  const variants=records(reference.outfits).flatMap(group=>records(group.variants));
  if (variants.length) {
    const approved=variants.filter(variant=>variant.approved===true||variant.status==='approved').length;
    return `已批准 ${approved}/${variants.length}`;
  }
  const baseline=reference.identity_baseline;
  if (baseline&&typeof baseline==='object') {
    return `身份基准：${baseline.status==='approved'?'已批准':characterImageStatus(baseline.status)}`;
  }
  return referenceStatus(reference);
}
function CharacterStatusOverview({cast,references}:{cast:Data;references:Data[]}) {
  const characters=records(cast.characters);
  if (!characters.length) return null;
  return <section className="character-status-overview">
    <div className="report-section-title"><div><span>CAST STATUS</span><h4>人物状态</h4></div><small>{characters.length} 位角色</small></div>
    <div className="drama-table"><table><thead><tr><th>角色</th><th>造型</th><th>参考图组</th></tr></thead><tbody>
      {characters.map((character,index)=>{
        const reference=references.find(row=>row.character_id===character.id);
        return <tr key={character.id||character.name||index}>
          <th scope="row">{character.name||character.id||'未命名角色'}</th>
          <td>{characterOutfitStatus(character.outfits)}</td>
          <td>{characterPackStatus(reference)}</td>
        </tr>;
      })}
    </tbody></table></div>
  </section>;
}

function CastReport({value,project,images,context}:SpecializedProps) {
  const references=records(context.short_drama_reference_assets?.character_references);
  return <article className="artifact drama-report cast-report" data-artifact="short_drama_characters">
    <CharacterStatusOverview cast={value} references={references}/>
    <Characters cast={value} project={project} images={images} richLayout renderReference={character=>{
    const reference=references.find(row=>typeof character.id==='string' && row.character_id===character.id);
    if (!reference) return null;
    if (Array.isArray(reference.outfits)) {
      const hasImage=(['generated','approved','rejected'].includes(reference.identity_baseline?.status)&&hasRecordedImagePath(reference.identity_baseline?.path))||records(reference.outfits).some(group=>records(group.variants).some(variant=>(['generated','approved','rejected'].includes(variant.anchor_status)&&hasRecordedImagePath(variant.anchor_path))||records(variant.views).some(view=>hasRecordedImagePath(view.path))));
      return {card:<WardrobeReferenceCards key={character.id} item={reference} name={character.name} project={project} character={character} style={context.short_drama_reference_assets?.metadata?.character_reference_style}/>,hasRecordedImage:hasImage};
    }
    return {
      card:<CharacterReferenceCard key={character.id} item={reference} name={character.name} project={project}/>,
      hasRecordedImage:hasRecordedImagePath(reference.anchor_path) ||
        records(reference.views).some(view=>hasRecordedImagePath(view.path)),
    };
  }}/>
  </article>;
}
const specialized:Record<string,ComponentType<SpecializedProps>>={
  character_anchor_sample:CharacterAnchorSample,
  short_drama_characters:CastReport, short_drama_staging:Staging, brief:BriefReport,
  short_drama_script:ScreenplayReport, short_drama_shot_outline:NarrativeCutReport,
  short_drama_storyboard:StoryboardReport, short_drama_art:ArtReport,
  short_drama_reference_assets:ReferenceAssetsReport, asset_manifest:AssetReport, proposal_packet:ProposalReport,
  short_drama_edit_decisions:EditReport, short_drama_render_report:RenderReport,
};

export function ShortDramaReport({name,value,project,images,context=EMPTY_CONTEXT,quality,approved,sourceFiles}:{name:string;value:Data;project:string;images:Data;context?:Data;quality?:Data;approved?:boolean;sourceFiles?:Data[]}) {
  if (name==='short_drama_outline') return <OutlineReport value={value}/>;
  if (name==='quality_checks') return <details className="artifact drama-report quality-report" data-artifact={name}><summary><span><span className="section-kicker">短剧阶段报告</span><h3>质量门与统计</h3></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="quality-report-content"><Value name="质量检查" value={value} project={project}/><p className="muted">质量门与统计以已记录的检查结果为准；缺少的结果需重新检查。</p></div></details>;
  const Specialized=specialized[name];
  if (Specialized) return <Specialized value={value} project={project} images={images} context={context} quality={quality} approved={approved} sourceFiles={sourceFiles}/>;
  const previewPath=name==='image_batch_plan'||name==='character_image_batch_plan' ? ()=>null : undefined;
  const groups=sections[name]||[['阶段内容',Object.keys(value)]];
  const handled=new Set(groups.flatMap(([,keys])=>keys));
  const remaining=Object.keys(value).filter(k=>!handled.has(k));
  return <article className="artifact drama-report" data-artifact={name}>
    {name!=='short_drama_outline'&&<><span className="section-kicker">短剧阶段报告</span><h3>{titles[name]||label(name)}</h3></>}
    {name==='short_drama_storyboard'&&<StoryboardOverview value={value}/>}
    {groups.map(([heading,keys])=><ReportSection key={heading} heading={heading} keys={name==='short_drama_outline'?keys.filter(key=>key!=='episodes'):keys} value={value} project={project} initialOpen={name!=='short_drama_outline'} previewPath={previewPath}/>)}
    {!!remaining.length&&<ReportSection heading="其他记录" keys={remaining} value={value} project={project} previewPath={previewPath}/>}
    <p className="muted">质量门与统计以已记录的检查结果为准；缺少的结果需重新检查。</p>
  </article>;
}

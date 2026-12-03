import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '../components/ui/dialog';
import { mediaURL } from '../lib/api';
type Data = Record<string, any>;
const duration = (seconds:unknown) => {const n=Number(seconds);if(seconds==null||!Number.isFinite(n))return '';const s=Math.max(0,Math.round(n));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
function label(id:unknown) {const m=String(id||'').match(/(\d+)\s*$/);return m?`SC ${m[1].padStart(2,'0')}`:String(id||'').toUpperCase().slice(0,10);}
export function Scene({scene,project,selected,onSelect}:{scene:Data;project:string;selected:string;onSelect:(path:string)=>void}) {
  const [failedPath,setFailedPath]=useState<string|null>(null);
  const takes=Array.isArray(scene.takes)?scene.takes:[];const visual=takes.find((t:Data)=>t.path===selected)||scene.visual;
  const width=Math.max(132,Math.min(300,70+(Number(scene.duration_seconds)||3)*26));
  const missing=visual && !visual.exists; const failed=visual?.path && failedPath===visual.path;
  const fallback=missing?'素材文件缺失':failed?'素材不可用':scene.type==='animation'?'手工制作的动画':scene.required_assets?.length?'等待素材':scene.description||'等待素材';
  const audio=(Array.isArray(scene.audio)?scene.audio:[]).find((a:Data)=>a.exists&&(a.type==='audio'||a.type==='narration')&&a.path);
  return <article className="scene" style={{flexBasis:width}}><div className="scene-head"><b>{label(scene.id)}</b>{takes.length>1&&<span>{takes.length} TAKES</span>}{scene.hero_moment&&<span>★ HERO</span>}<span>{duration(scene.duration_seconds)}</span></div><div className="scene-media">{scene.generating ? <div className="placeholder generating">正在生成 · {scene.generating_tool}</div> : visual?.exists&&visual.path&&!failed ? visual.type==='video' ? <video src={mediaURL(project,visual.path)} controls preload="metadata" playsInline aria-label="镜头视频预览"/> : <img src={mediaURL(project,visual.path,true)} alt={scene.description||'镜头预览'} onError={()=>setFailedPath(visual.path)}/> : <div className="placeholder">{scene.type==='text_card'&&!visual ? scene.narration||scene.description : fallback}{missing && visual.path && <small>{visual.path}</small>}</div>}</div>
    {visual && <p className="muted">{[visual.snapshot?'snapshot':visual.model||visual.source_tool,visual.cost_usd!=null?`$${Number(visual.cost_usd).toFixed(2)}`:null,visual.quality_score!=null?`质量 ${visual.quality_score}`:null].filter(Boolean).join(' · ')}</p>}
    {takes.length>1 && <div className="take-list">{takes.map((take:Data,i:number)=><Button key={take.id||take.path||i} variant={visual?.path===take.path?'default':'outline'} onClick={()=>onSelect(take.path)} aria-pressed={visual?.path===take.path} aria-label={`预览 ${take.id||`Take ${i+1}`}`}>{take.exists&&take.path&&take.type==='image'&&<img className="take-thumb" src={mediaURL(project,take.path,true)} alt=""/>}{take.exists&&take.path&&take.type==='video'&&<video className="take-thumb" src={mediaURL(project,take.path)} preload="metadata" muted playsInline aria-hidden="true" tabIndex={-1}/>}<span>Take {i+1}</span></Button>)}</div>}
    <p>{scene.description}</p>{scene.shot_language&&<p className="muted">{[scene.shot_language.shot_size,scene.shot_language.camera_movement,scene.shot_language.lens_mm?`${scene.shot_language.lens_mm}mm`:null,scene.shot_language.lighting_key].filter(Boolean).join(' · ')}</p>}
    {scene.narration&&<Dialog><DialogTrigger asChild><Button variant="ghost">查看完整旁白</Button></DialogTrigger><DialogContent title={[label(scene.id),scene.section_label,duration(scene.duration_seconds)].filter(Boolean).join(' · ')}><p className="readable">{scene.narration}</p>{scene.shot_intent&&<p>{scene.shot_intent}</p>}{scene.description&&<p>{scene.description}</p>}</DialogContent></Dialog>}{!scene.narration&&scene.shot_intent&&<p>{scene.shot_intent}</p>}{audio&&<audio controls preload="none" aria-label="播放旁白" src={mediaURL(project,audio.path)}/>}</article>;
}

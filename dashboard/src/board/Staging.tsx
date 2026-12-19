import { useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { mediaURL } from '../lib/api';
import { stagingCore } from '../../../skills/short-drama/upstream/novel-staging/scripts/staging-core.mjs';
import { clearDraft, loadDraft, saveDraft } from './staging-draft';

type Data = Record<string,any>;
const core=stagingCore();
const directions:Record<string,string>={north:'北',northeast:'东北',east:'东',southeast:'东南',south:'南',southwest:'西南',west:'西',northwest:'西北'};
const facingAngles:Record<string,number>={north:0,northeast:45,east:90,southeast:135,south:180,southwest:225,west:270,northwest:315};
const arr=(v:unknown):Data[]=>Array.isArray(v)?v.filter(x=>x && typeof x==='object' && !Array.isArray(x)):[];
const safe=(p:unknown):p is string=>typeof p==='string' && !!p && !p.startsWith('/') && !p.includes('\\') && !p.split('/').includes('..') && !/^[a-z]+:/i.test(p);
function storage():Storage|null { try { return window.localStorage; } catch { return null; } }
function download(doc:Data) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='staging.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function LocationImage({path,project,items,hover}:{path:string;project:string;items:Data[];hover:string|null}) {
  const [missing,setMissing]=useState(false);
  if(missing) return <p role="status" className="muted">场景参考图无法加载，请检查项目文件。</p>;
  return <div className="staging-image"><img src={mediaURL(project,path)} alt="场景参考图" onError={()=>setMissing(true)}/>{items.map((item,i)=>Array.isArray(item.box)&&item.box.length===4&&<span key={item.name||i} className={hover===item.name?'staging-highlight':''} style={{left:`${item.box[0]*100}%`,top:`${item.box[1]*100}%`,width:`${(item.box[2]-item.box[0])*100}%`,height:`${(item.box[3]-item.box[1])*100}%`}}/>)}</div>;
}

export function Staging({value,project,storageScope,initialScene}:{value:Data;project:string;storageScope?:string;initialScene?:{episode:number;sceneIndex:number}}) {
  return <StagingEditor key={`${project}:${storageScope??''}:${JSON.stringify(value)}:${initialScene?.episode ?? ''}:${initialScene?.sceneIndex ?? ''}`} initial={value} project={project} storageScope={storageScope} initialScene={initialScene}/>;
}
function StagingEditor({initial,project,storageScope,initialScene}:{initial:Data;project:string;storageScope?:string;initialScene?:{episode:number;sceneIndex:number}}) {
  const source=JSON.stringify(initial);
  const storageProject=storageScope?`${project}::${storageScope}`:project;
  const [stored]=useState(()=>loadDraft(storage(),storageProject,source));
  const [draft,setDraft]=useState<Data>(()=>stored.draft&&!stored.stale?stored.draft:structuredClone(initial));
  const [stale,setStale]=useState(stored.stale);
  const [storageError,setStorageError]=useState(stored.error);
  const [selected,setSelected]=useState(()=>{const matches=arr(draft.scenes).map((scene,index)=>({scene,index})).filter(({scene})=>scene.ep===initialScene?.episode&&scene.scene===initialScene?.sceneIndex);return matches.length===1?matches[0].index:0;});
  const drag=useRef<number|null>(null);
  const [hover,setHover]=useState<string|null>(null);
  const scenes=arr(draft.scenes), scene=scenes[selected], locations=arr(draft.locations);
  const location=locations.find(x=>x.sceneId===scene?.sceneId && (scene?.locationId == null ? x.locationId == null : x.locationId===scene.locationId));
  // The upstream core permits a name-based roundness fallback. Only explicit
  // shape data is used here; natural-language meaning is not inferred.
  const items:Data[]=arr(location?.items).filter(x=>Array.isArray(x.plan)&&x.plan.length===4&&x.plan.every((n:unknown)=>typeof n==='number'&&Number.isFinite(n))).map((x):Data=>({...x,round:x.round===true}));
  const places=arr(scene?.places), points=core.placePoints(places,items);
  const safeScene=scene ? {...scene,places,cast:arr(scene.cast)} : null;
  const problems=safeScene ? core.sceneProblems(safeScene,{...location,items},'zh') : [];
  const sentence=safeScene ? core.stagingBlocking(safeScene,'zh') : null;
  const setScene=(next:Data)=>{
    const copy={...draft,scenes:scenes.map((s,i)=>i===selected?next:s)};setDraft(copy);
    if (!saveDraft(storage(),storageProject,source,copy)) setStorageError(true);
  };
  const changePlace=(index:number,next:Data)=>setScene({...scene,places:places.map((p,i)=>i===index?next:p)});
  const update=(i:number,patch:Data)=>changePlace(i,{...places[i],...patch});
  const present=(i:number,on:boolean)=>{
    if (!on) return update(i,{present:false,item:null,side:null,along:null,posture:null,facing:null});
    if (!items.length) return update(i,{present:true});
    changePlace(i,core.moveTo(places[i],{item:items[0].name,side:'south',along:0.5},items));
  };
  return <article className="artifact staging-editor" data-artifact="short_drama_staging"><div className="report-masthead"><div><span className="report-kicker">BLOCKING <i/> 场面调度</span><h2>把人物放进场景</h2></div><span className="report-masthead-code">THE STAGING</span></div>
    <p className="staging-intro">拖动人物调整站位，或使用右侧选项精确设置。修改保存在浏览器，导出后仍需提交校验。</p>
    {storageError&&<p role="alert">浏览器暂存不可用，仍可编辑并导出。</p>}
    {stale&&<div className="notice" role="alert">场景源数据已变化，旧草稿不会自动应用。
      <Button variant="outline" onClick={()=>download(stored.draft)}>导出旧草稿</Button>
      <Button variant="outline" onClick={()=>{if(!clearDraft(storage(),storageProject))setStorageError(true);setStale(false);}}>放弃旧草稿</Button></div>}
    {!scene ? <p className="muted">暂无场面调度数据。</p> : <>
      <div className="staging-toolbar"><label>选择场次 <select aria-label="选择场次" value={selected} onChange={e=>setSelected(Number(e.target.value))}>{scenes.map((s,i)=><option value={i} key={`${s.ep}:${s.scene}:${s.sceneId}`}>第 {s.ep} 集 · 第 {s.scene} 场 · {s.sceneId}</option>)}</select></label><span>场景参考与开场站位</span></div>
      <div className="staging-layout"><div>
        <div className="staging-visual-label"><span>SCENE REFERENCE</span><b>场景参考图</b></div>
        {safe(location?.referenceImagePath) ? <LocationImage key={location.referenceImagePath} path={location.referenceImagePath} project={project} items={items} hover={hover}/> : <p className="muted">未提供场景参考图。</p>}
        {arr(location?.items).some(item=>typeof item.round!=='boolean')&&<p className="muted">部分物件未注明形状，平面暂按矩形显示。</p>}
        <div className="staging-visual-label"><span>TOP VIEW</span><b>开场站位</b><small>箭头表示人物朝向 · 拖动人物调整位置</small></div>
        <svg className="staging-plan" viewBox="0 0 100 100" aria-label="场面俯视平面" onPointerUp={e=>{const index=drag.current;if(index==null||stale)return;const r=e.currentTarget.getBoundingClientRect();const target=core.nearestPlace({x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height},items);if(target)changePlace(index,core.moveTo(places[index],target,items));drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
          {items.map(item=><g key={item.name} onMouseEnter={()=>setHover(item.name)} onMouseLeave={()=>setHover(null)}>{item.round?<ellipse cx={(item.plan[0]+item.plan[2])*50} cy={(item.plan[1]+item.plan[3])*50} rx={(item.plan[2]-item.plan[0])*50} ry={(item.plan[3]-item.plan[1])*50}/>:<rect x={item.plan[0]*100} y={item.plan[1]*100} width={(item.plan[2]-item.plan[0])*100} height={(item.plan[3]-item.plan[1])*100} rx="1"/>}<text x={(item.plan[0]+item.plan[2])*50} y={(item.plan[1]+item.plan[3])*50} textAnchor="middle">{item.name}</text></g>)}
          {places.map((p,i)=>{const point=points.get(p.id);return point?<g key={p.id||p.name||JSON.stringify(p)} role="img" aria-label={`${p.name}站位`} aria-description={directions[p.facing]?`朝向${directions[p.facing]}`:'朝向未设置'} onPointerDown={e=>{if(!stale){drag.current=i;e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);}}} style={{cursor:'grab'}}><circle cx={point.x*100} cy={point.y*100} r="3"/>{Object.hasOwn(facingAngles,p.facing)&&<path className="staging-facing" data-facing={p.facing} d="M 0 -2.1 L 1.45 1.4 L 0 0.7 L -1.45 1.4 Z" transform={`translate(${point.x*100} ${point.y*100}) rotate(${facingAngles[p.facing]})`}/>}<text x={point.x*100} y={point.y*100-4} textAnchor="middle">{p.name}</text></g>:null;})}
        </svg>
      </div><div>{places.map((p,i)=><fieldset className="staging-person" key={p.id||p.name||JSON.stringify(p)} disabled={stale}><legend>{p.name||p.id}</legend>
        <label><input type="checkbox" checked={p.present===true} onChange={e=>present(i,e.target.checked)}/> 开场在场</label>
        {p.present===true&&<><label>物件 <select aria-label={`${p.name}物件`} value={p.item||''} onChange={e=>changePlace(i,core.moveTo(p,{item:e.target.value,side:'south',along:.5},items))}><option value="">请选择</option>{items.map(item=><option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
        <label>位置 <select aria-label={`${p.name}位置`} value={p.side||'south'} onChange={e=>changePlace(i,core.moveTo(p,{item:p.item,side:e.target.value,along:p.along??.5},items))}><option value="north">北侧</option><option value="east">东侧</option><option value="south">南侧</option><option value="west">西侧</option>{items.find(item=>item.name===p.item)?.on&&<option value="on">物件上</option>}</select></label>
        {p.side!=='on'&&<label>沿边位置 <input aria-label={`${p.name}沿边位置`} type="range" min="0" max="1" step="0.01" value={p.along??.5} onChange={e=>{const n=e.currentTarget.valueAsNumber;if(Number.isFinite(n))update(i,{along:n});}}/></label>}
        <label>姿态 <select aria-label={`${p.name}姿态`} value={p.posture||'stand'} onChange={e=>update(i,{posture:e.target.value})}><option value="stand">站</option><option value="sit">坐</option></select></label>
        <label>朝向 <select aria-label={`${p.name}朝向`} value={p.facing||'south'} onChange={e=>update(i,{facing:e.target.value})}>{Object.entries(directions).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></>}
      </fieldset>)}
      <fieldset disabled={stale}><legend>群演</legend><label>人数 <input type="number" min="0" step="1" aria-label="群演人数" value={scene.extras??0} onChange={e=>{const n=e.currentTarget.valueAsNumber;if(Number.isInteger(n)&&n>=0)setScene({...scene,extras:n,extrasWhere:n===0?null:scene.extrasWhere});}}/></label><label>位置 <input aria-label="群演位置" value={scene.extrasWhere||''} onChange={e=>setScene({...scene,extrasWhere:e.target.value})}/></label></fieldset>
      </div></div>
      <h4>开场走位</h4><p>{sentence||'暂无可用走位句'}</p><h4>当前场次检查</h4>{problems.length?<ul>{problems.map((p:any)=><li key={`${p.gate}:${p.text}`}>{p.text}</li>)}</ul>:<p>当前场次检查未发现问题。</p>}
      <p className="muted">完整检查还需原剧本、美术和大纲；导出后须重新运行完整校验。</p>
      <Button variant="outline" disabled={stale} onClick={()=>download(draft)}>导出调度 JSON</Button>
    </>}
  </article>;
}

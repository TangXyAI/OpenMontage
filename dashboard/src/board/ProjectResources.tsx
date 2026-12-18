import {useEffect, useState} from 'react';
import {Link, useLocation, useParams} from 'react-router-dom';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {ArrowLeft, Image as ImageIcon, UserRound} from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import {getJSON, mediaURL, subscribe} from '../lib/api';
import {ThemeToggle} from '../components/ThemeToggle';
import {Resources} from './Resources';
import {StructuredResourceFields} from './StructuredResourceFields';
import './project-resources.css';

type Data = Record<string, any>;
const labels:Record<string,string>={portrait_front:'正面肖像',portrait_side:'侧面肖像',full_body_front_headless:'正面无头全身',full_body_side_headless:'侧面无头全身',full_body_back_headed:'含头背面全身'};
const types:Record<string,string>={protagonist:'主角',supporting:'配角',antagonist:'对手',lead:'主角'};
function Picture({project,path,portrait=false}:{project:string;path?:string|null;portrait?:boolean}) {
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[path]);
  return path&&!failed?<img src={mediaURL(project,path)} alt="" onError={()=>setFailed(true)}/>:<div className="library-placeholder">{portrait?<UserRound size={32}/>:<ImageIcon size={28}/>}<span>暂无图片</span></div>;
}
export function ProjectResources(){
  const {projectId=''}=useParams(); const loc=useLocation(); const qc=useQueryClient();
  const [binding,setBinding]=useState(''); const [bindingError,setBindingError]=useState('');
  const [category,setCategory]=useState('characters'); const [person,setPerson]=useState<Data|null>(null); const [outfit,setOutfit]=useState<Data|null>(null); const [item,setItem]=useState<Data|null>(null);
  const key=['resource-library',projectId];
  const search=new URLSearchParams(loc.search); const at=search.get('at'); search.delete('at');
  const returnSearch=search.toString() ? `?${search.toString()}` : ''; 
  const {data,error,isLoading}=useQuery({queryKey:[...key,at],queryFn:()=>getJSON<Data>(`/api/project/${encodeURIComponent(projectId)}/resource-library${at?'?at='+encodeURIComponent(at):''}`),refetchInterval:new URLSearchParams(loc.search).has('static')?false:5000});
  useEffect(()=>subscribe(`/api/project/${encodeURIComponent(projectId)}/events`,()=>void qc.invalidateQueries({queryKey:key})),[qc,projectId]);
  const selectedItem=item && data ? (data[category]||[]).find((x:Data)=>x.id===item.id)||item : item;
  const options=(data?.binding_options||[]).filter((x:Data)=>x.local_ref?.kind===({scenes:'scene',props:'prop',wardrobe:'wardrobe'} as Record<string,string>)[category]);
  async function bind(){const choice=options[Number(binding)];if(!choice||!selectedItem)return;setBindingError('');try{const response=await fetch(`/api/project/${encodeURIComponent(projectId)}/resource-library/bindings`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({local_ref:choice.local_ref,shared_id:selectedItem.id,expected_revision:choice.revision})});if(!response.ok)throw new Error('关联失败');await qc.invalidateQueries({queryKey:key});setBinding('');}catch{setBindingError('关联失败，请刷新后重试');}}
  const categories=[['characters','人物'],['scenes','场景'],['wardrobe','服装'],['props','道具'],['other','其他']];
  return <main className="resource-library"><header className="resource-library-header"><Link className="library-back" to={`/p/${encodeURIComponent(projectId)}${returnSearch}`}><ArrowLeft size={18}/> 返回项目</Link><ThemeToggle/></header><div className="resource-library-main"><div className="library-heading"><div><span>PROJECT LIBRARY</span><h1>项目资源</h1><p>{at?'历史回放 · 仅显示可核验的资源':'查看人物、场景和制作素材。'}</p></div></div>
    <nav className="library-tabs" aria-label="资源分类">{categories.map(([id,label])=><button key={id} onClick={()=>setCategory(id)} aria-pressed={category===id} className={category===id?'active':''}>{label}<span>{data?.[id]?.length??0}</span></button>)}</nav>
    {isLoading&&<p>正在加载资源…</p>}{error&&<p role="alert">资源加载失败，请稍后重试。</p>}{data?.diagnostics?.map((d:Data|string,i:number)=><p role="status" key={i}>{typeof d==='string'?d:d.reason}</p>)}
    {data&&category==='characters'&&<div className="library-grid">{data.characters.map((c:Data)=><button className="library-card" key={c.id} onClick={()=>{setPerson(c);setOutfit(null);}}><div className="library-card-image portrait"><Picture project={projectId} path={c.portrait} portrait/></div><div className="library-card-text"><strong>{c.name}</strong><span>{types[c.type]||c.type||'人物'}</span></div></button>)}</div>}
    {data&&category!=='characters'&&category!=='other'&&<div className="library-grid">{data[category].map((x:Data)=><button className="library-card" key={x.id} onClick={()=>{setItem(x);setBinding('');setBindingError('');}}><div className="library-card-image">{x.media?.[0]?<img src={`/media/_shared/${encodeURIComponent(x.id)}/${encodeURIComponent(x.media[0].digest)}${at?'?revision='+encodeURIComponent(x.revision):''}`} alt=""/>:<Picture project={projectId} />}</div><div className="library-card-text"><strong>{x.name}</strong><span>{x.stale?'待重新核验':x.linked?'本项目引用':''}</span></div></button>)}</div>}
    {data&&category==='other'&&<Resources items={data.other} project={projectId} title="其他资料"/>}
    {data&&!data[category]?.length&&<div className="library-empty">暂无已登记的{categories.find(x=>x[0]===category)?.[1]}。</div>}
  </div>
  <Dialog.Root open={!!person} onOpenChange={open=>{if(!open){setPerson(null);setOutfit(null);}}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="dialog-content library-dialog"><div className="library-dialog-title"><div><span>CHARACTER</span><Dialog.Title>{outfit?outfit.name:person?.name}</Dialog.Title></div><Dialog.Close className="library-close" aria-label="关闭">×</Dialog.Close></div><Dialog.Description className="library-description">{outfit?'人物服装参考视角':'人物身份基准与服装'}</Dialog.Description>
    {outfit?<><button className="library-return" onClick={()=>setOutfit(null)}>← 返回人物</button>{outfit.stale&&<p role="status">资源已更新，待重新核验</p>}{outfit.ambiguous&&<p role="status">当前版本待确认</p>}<div className="library-views">{outfit.views.map((view:Data)=><figure key={view.role}><div><Picture project={projectId} path={view.path}/></div><figcaption>{labels[view.role]}</figcaption></figure>)}</div></>:person&&<><h3>全身身份基准</h3><div className="library-baseline"><Picture project={projectId} path={person.baseline}/></div><h3>服装</h3><div className="library-outfits">{person.outfits.map((o:Data)=><button key={o.id} onClick={()=>setOutfit(o)}>{o.name}</button>)}{!person.outfits.length&&<p>暂无已登记服装</p>}</div></>}
  </Dialog.Content></Dialog.Portal></Dialog.Root>
  <Dialog.Root open={!!item} onOpenChange={open=>{if(!open)setItem(null);}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="dialog-content library-dialog"><div className="library-dialog-title"><Dialog.Title>{selectedItem?.name}</Dialog.Title><Dialog.Close className="library-close" aria-label="关闭">×</Dialog.Close></div><Dialog.Description className="library-description">资源资料</Dialog.Description>{selectedItem?.stale&&<p role="status">资源已更新，待重新核验</p>}{category==='scenes'&&selectedItem?.data?.locations?.map((location:Data)=><section key={location.location_id} className="library-location"><h3>{location.name||location.location_id}</h3><div className="library-views">{(selectedItem.media||[]).filter((m:Data)=>m.location_id===location.location_id).length?(selectedItem.media||[]).filter((m:Data)=>m.location_id===location.location_id).map((m:Data)=><figure key={m.digest}><div><img src={`/media/_shared/${encodeURIComponent(selectedItem.id)}/${encodeURIComponent(m.digest)}${at?'?revision='+encodeURIComponent(selectedItem.revision):''}`} alt=""/></div><figcaption>{m.view_id||'地点基准图'}</figcaption></figure>):<figure><div><Picture project={projectId}/></div><figcaption>地点基准图</figcaption></figure>}</div></section>)}{selectedItem?.media?.filter((m:Data)=>category!=='scenes'||!m.location_id).length>0&&<div className="library-views">{selectedItem.media.filter((m:Data)=>category!=='scenes'||!m.location_id).map((m:Data)=><figure key={m.digest}><div><img src={`/media/_shared/${encodeURIComponent(selectedItem.id)}/${encodeURIComponent(m.digest)}${at?'?revision='+encodeURIComponent(selectedItem.revision):''}`} alt=""/></div><figcaption>{m.view_id||'参考图'}</figcaption></figure>)}</div>}{!at&&selectedItem&&!selectedItem.linked&&options.length>0&&<div className="library-binding"><label>关联本项目资源 <select value={binding} onChange={e=>setBinding(e.target.value)}><option value="">请选择</option>{options.map((o:Data,i:number)=><option key={i} value={i}>{o.local_ref.character_id?`${o.local_ref.character_id} · `:''}{o.local_ref.id}</option>)}</select></label><button disabled={binding===''} onClick={()=>void bind()}>引用到本项目</button>{bindingError&&<p role="alert">{bindingError}</p>}</div>}{selectedItem&&<details><summary>查看完整资料</summary><p className="library-description">以下为来源记录，审批状态以项目内核验为准。</p><StructuredResourceFields value={selectedItem.data}/></details>}</Dialog.Content></Dialog.Portal></Dialog.Root>
  </main>;
}

import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Film, ArrowUpRight, LayoutGrid, Radio } from 'lucide-react';
import { Button } from './components/ui/button';
import { getJSON, mediaURL, subscribe, type Project } from './lib/api';
import { Board } from './board/Board';
import { ProjectResources } from './board/ProjectResources';
import { Loader } from './components/Loader';
import { ThemeToggle } from './components/ThemeToggle';
import './style.css';

const client = new QueryClient({ defaultOptions: { queries: { retry: 2, refetchOnWindowFocus: true } } });
function age(seconds?:number){if(!seconds)return '';const d=Date.now()/1000-seconds;if(d<90)return '刚刚';if(d<3600)return `${Math.round(d/60)} 分钟前`;if(d<86400)return `${Math.round(d/3600)} 小时前`;return `${Math.round(d/86400)} 天前`;}
export function Header({title, subtitle, children}: {title:string;subtitle?:string;children?:React.ReactNode}) {
  return <header className="header"><div className="brand"><Link to="/" className="logo" aria-label="Dashboard 首页"><Film size={20}/></Link><div><Link className="eyebrow" to="/">OPENMONTAGE / DASHBOARD</Link><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div></div><div className="header-actions">{children}<ThemeToggle/></div></header>;
}
function Library() {
  const queryClient = useQueryClient();
  const {data: projects = [], isLoading, error} = useQuery({queryKey:['projects'],queryFn:()=>getJSON<Project[]>('/api/projects')});
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const series = params.get('series'); const seriesOnly = params.get('view') === 'series';
  useEffect(() => subscribe('/api/library/events', () => void queryClient.invalidateQueries({queryKey:['projects']})), [queryClient]);
  const groups = new Map<string,Project[]>();
  projects.forEach(p => {if (p.series) groups.set(p.series,[...(groups.get(p.series) || []),p]);});
  const entries: ({type:'project';value:Project}|{type:'series';name:string;members:Project[]})[] = [];
  if (series) projects.filter(p=>p.series===series).forEach(value=>entries.push({type:'project',value}));
  else if (seriesOnly) groups.forEach((members,name)=>entries.push({type:'series',name,members}));
  else { const shown = new Set<string>(); projects.forEach(value => {if (!value.series) entries.push({type:'project',value}); else if (!shown.has(value.series)) {shown.add(value.series); entries.push({type:'series',name:value.series,members:groups.get(value.series)!});}}); }
  const query = params.has('static') ? '?static=1' : '';
  return <div className="shell"><Header title={series || (seriesOnly ? '系列作品' : '制作项目')} subtitle="在一个地方查看每一次创作的进度。"><span className="status"><Radio size={14}/> {projects.filter(p=>p.live&&(!series||p.series===series)).length} LIVE</span></Header>
    <div className="toolbar"><div><span className="section-kicker">WORKSPACE</span><h2>{series ? '系列项目' : '项目库'}</h2><p>{projects.length} 个项目 · {groups.size} 个系列</p></div><nav className="nav"><Button asChild variant={!series&&!seriesOnly?'default':'ghost'}><Link to={`/${query}`}>全部</Link></Button><Button asChild variant={seriesOnly?'default':'ghost'}><Link to={`/?view=series${query ? '&static=1':''}`}>系列</Link></Button>{series && <Button asChild variant="ghost"><Link to={`/${query}`}>返回项目库</Link></Button>}{series && groups.size>1 && <select className="series-select" aria-label="切换系列" value={series} onChange={e=>navigate(`/?series=${encodeURIComponent(e.target.value)}${query?'&static=1':''}`)}>{[...groups.keys()].map(name=><option key={name} value={name}>{name}</option>)}</select>}</nav></div>
    {isLoading && <Loader label="正在加载项目…"/>}{error && <div className="empty" role="alert">无法连接服务：{String(error)}</div>}{!isLoading && !error && !entries.length && <div className="empty"><LayoutGrid size={28}/><p>这里还没有项目。</p></div>}
    <div className="project-grid">{entries.map(item => {const p=item.type==='project'?item.value:item.members.find(x=>x.poster)||item.members[0];const name=item.type==='project'?item.value.title:item.name;const live=item.type==='series'?item.members.filter(x=>x.live).length:Number(!!p.live);const last=item.type==='series'?Math.max(0,...item.members.map(x=>x.last_activity||0)):p.last_activity;const waiting=item.type==='series'?item.members.filter(x=>x.awaiting_human).length:Number(!!p.awaiting_human);const href=item.type==='project'?`/p/${encodeURIComponent(item.value.project_id)}${query}`:`/?series=${encodeURIComponent(item.name)}${query ? '&static=1':''}`;return <Link className="project-card" to={href} key={item.type==='project'?item.value.project_id:`series:${item.name}`}><div className="poster">{p?.poster ? <img src={mediaURL(p.project_id,p.poster,true)} alt="" loading="lazy"/> : <div className="placeholder"><Film size={32}/><span>NO MEDIA YET</span></div>}<span className="card-corner"><ArrowUpRight size={16}/></span>{!!live && <span className="live-pill">● {live>1?`${live} `:''}LIVE</span>}</div><div className="card-content"><div className="card-label">{item.type==='series'?'SERIES':p.pipeline_type || 'PROJECT'}</div><h3>{name}</h3><div className="card-meta">{item.type==='series'?`${item.members.length} 个项目`:`${p.scene_count || 0} 个场景 · ${p.render_count || 0} 个成片`}{last?` · ${age(last)}`:''}{!!waiting && <span>{waiting>1?`${waiting} 个`:''}等待审阅</span>}</div><div className="mini-rail">{p.stage_states?.map(s=><i key={s.name} className={s.status} title={`${s.name}: ${s.status}`}/>)}</div></div></Link>;})}</div>
  </div>;
}
function BoardRoute(){const {projectId}=useParams();return <Board key={projectId}/>;}
createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryClientProvider client={client}><BrowserRouter><Routes><Route path="/" element={<Library/>}/><Route path="/p/:projectId" element={<BoardRoute/>}/><Route path="/p/:projectId/resources" element={<ProjectResources/>}/></Routes></BrowserRouter></QueryClientProvider></React.StrictMode>);

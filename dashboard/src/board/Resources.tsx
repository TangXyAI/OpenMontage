import { Component, useState, type ReactNode } from 'react';
import { mediaURL } from '../lib/api';
import { StructuredResourceFields } from './StructuredResourceFields';

type Data = Record<string, any>;

class ResourceBoundary extends Component<{children:ReactNode;title:string},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed ? <article className="resource-card" role="alert">{this.props.title}：资源记录无法显示</article> : this.props.children;}
}

function Resource({item, project, planTitle, extra}:{item:Data;project:string;planTitle?:string;extra?:ReactNode}) {
  const [failed,setFailed]=useState(false);
  const details=item.details && typeof item.details==='object' ? item.details : {};
  const overlay=details.overlay;
  const regions=Array.isArray(overlay?.regions) ? overlay.regions.filter((region:Data | null)=>region!==null && typeof region==='object' && typeof region.label==='string' && ['x','y','width','height'].every(key=>typeof region[key]==='number'&&Number.isFinite(region[key])&&region[key]>=0&&region[key]<=100)) : [];
  const url=item.path && item.availability==='available' ? mediaURL(project,item.path) : null;
  return <article className={`resource-card${overlay ? ' resource-card-wide' : ''}`}><h3>{item.title||item.id}</h3><p>{item.status||'未知'}</p>
    {typeof item.association_note==='string'&&<p>{item.association_note}</p>}
    {item.association_origin && typeof item.association_origin==='object' && <section aria-label="镜头关联依据"><h4>镜头关联依据</h4><StructuredResourceFields value={item.association_origin}/></section>}
    {planTitle&&<p>关联方案：{planTitle}</p>}
    {overlay && typeof overlay.background_path==='string' && <figure><div className="resource-overlay" role="img" aria-label="镜头构图示意"><img src={mediaURL(project,overlay.background_path)} alt=""/>{regions.map((region:Data,index:number)=><div className={`resource-overlay-region is-${index%2}`} key={`${region.label}:${index}`} style={{left:`${region.x}%`,top:`${region.y}%`,width:`${region.width}%`,height:`${region.height}%`}}><span>{region.label}</span></div>)}</div><figcaption>{overlay.caption}</figcaption></figure>}
    <StructuredResourceFields value={details} fieldLabels={item.field_labels} fieldOrder={item.field_order}/>
    {url&&!failed&&item.media_type==='image'&&<img src={url} alt={item.title||'资源预览'} loading="lazy" onError={()=>setFailed(true)}/>}
    {url&&!failed&&item.media_type==='video'&&<video src={url} controls preload="metadata" onError={()=>setFailed(true)}/>}
    {url&&!failed&&item.media_type==='audio'&&<audio src={url} controls preload="none" onError={()=>setFailed(true)}/>}
    {url&&!['image','video','audio'].includes(item.media_type)&&(/\.html?$/i.test(item.path) ? <iframe title={`${item.title||'审阅资料'}预览`} sandbox="" src={url}/> : <a href={url} target="_blank" rel="noreferrer">打开资源</a>)}
    {(failed||item.availability==='unavailable')&&<p role="status">资源不可用：{item.unavailable_reason||'媒体加载失败'}</p>}
    {extra}

  </article>;
}

export function Resources({items,issues=[],project,title='项目资源',renderExtra}:{items:Data[];issues?:string[];project:string;title?:string;renderExtra?:(item:Data)=>ReactNode}) {
  if(!items.length&&!issues.length)return null;
  const byId=new Map(items.map(item=>[item.id,item]));
  return <section className="resource-list" aria-label={title}><h2>{title}</h2>{issues.map((issue,index)=><p role="alert" key={index}>{issue}</p>)}<div className="resource-grid">{items.map(item=><ResourceBoundary key={item.id} title={typeof item.title==='string'?item.title:'资源'}><Resource item={item} project={project} planTitle={byId.get(item.associations?.plan_id)?.title} extra={renderExtra?.(item)}/></ResourceBoundary>)}</div></section>;
}

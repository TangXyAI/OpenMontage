import { Component, useState, type ReactNode } from 'react';
import { mediaURL } from '../lib/api';

type Data = Record<string, any>;

class ResourceBoundary extends Component<{children:ReactNode;title:string},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed ? <article className="resource-card" role="alert">{this.props.title}：资源记录无法显示</article> : this.props.children;}
}

function Resource({item, project, planTitle}:{item:Data;project:string;planTitle?:string}) {
  const [failed,setFailed]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const details=item.details && typeof item.details==='object' ? item.details : {};
  const sample=details.first_sample;
  const overlay=details.overlay;
  const sourceCheckpoint=details.source_style_checkpoint;
  const hasBaselineEvidence=sourceCheckpoint && typeof sourceCheckpoint.path==='string' && typeof sourceCheckpoint.sha256==='string' && typeof details.baseline_path==='string' && typeof details.baseline_sha256==='string';
  const regions=Array.isArray(overlay?.regions) ? overlay.regions.filter((region:Data | null)=>region!==null && typeof region==='object' && typeof region.label==='string' && ['x','y','width','height'].every(key=>typeof region[key]==='number'&&Number.isFinite(region[key])&&region[key]>=0&&region[key]<=100)) : [];
  const url=item.path && item.availability==='available' ? mediaURL(project,item.path) : null;
  return <article className={`resource-card${overlay ? ' resource-card-wide' : ''}`}><h3>{item.title||item.id}</h3><p>{item.status||'未知'}</p>
    {planTitle&&<p>关联方案：{planTitle}</p>}
    {details.scope&&<p>{details.scope}</p>}
    {hasBaselineEvidence&&<section aria-label="身份基准兼容性证据"><h4>身份基准兼容性证据</h4><dl><dt>历史检查点</dt><dd><code>{sourceCheckpoint.path}</code></dd><dt>检查点摘要</dt><dd><code>{sourceCheckpoint.sha256}</code></dd><dt>身份基准图片</dt><dd><code>{details.baseline_path}</code></dd><dt>图片摘要</dt><dd><code>{details.baseline_sha256}</code></dd></dl>{details.user_approved_reuse===true&&<p>已记录同意复用</p>}<p>以上为证据记录中的绑定信息；生成前以完整校验结果为准。</p></section>}
    {Array.isArray(details.source_evidence)&&<ul>{details.source_evidence.map((evidence:Data,index:number)=><li key={index}>{evidence.source}：{evidence.text} — {evidence.meaning}</li>)}</ul>}
    {Array.isArray(details.design)&&details.design.map((entry:Data,index:number)=><p key={index}><b>{entry.name}</b> {entry.description} {entry.basis}</p>)}
    {details.scenario&&<p>{details.scenario}</p>}
    {overlay && typeof overlay.background_path==='string' && <figure><div className="resource-overlay" role="img" aria-label="镜头构图示意"><img src={mediaURL(project,overlay.background_path)} alt=""/>{regions.map((region:Data,index:number)=><div className={`resource-overlay-region is-${index%2}`} key={`${region.label}:${index}`} style={{left:`${region.x}%`,top:`${region.y}%`,width:`${region.width}%`,height:`${region.height}%`}}><span>{region.label}</span></div>)}</div><figcaption>{overlay.caption}</figcaption></figure>}
    {details.composition&&<p><b>构图：</b>{details.composition}</p>}{details.camera&&<p><b>机位：</b>{details.camera}</p>}{details.gloves&&<p><b>手套：</b>{details.gloves}</p>}{details.environment&&<p><b>环境：</b>{details.environment}</p>}{details.props&&typeof details.props==='string'&&<p><b>道具：</b>{details.props}</p>}
    {Array.isArray(details.preconditions)&&<ul>{details.preconditions.map((item:string,index:number)=><li key={index}>{item}</li>)}</ul>}
    {details.draft_prompt&&<details><summary>查看提示词草稿</summary><p>{details.draft_prompt}</p>{details.image_target&&<p>{details.image_target}</p>}</details>}
    {Array.isArray(details.clothing)&&details.clothing.map((entry:Data,index:number)=><p key={index}><b>{entry.name}</b> {entry.detail} {entry.status}</p>)}
    {Array.isArray(details.props)&&details.props.map((entry:Data,index:number)=><p key={index}><b>{entry.name}</b> {entry.detail} {entry.status}</p>)}
    {details.bag_diagram&&<figure><svg viewBox="0 0 320 190" role="img" aria-label="公文包与中央锁扣的设计示意"><path d="M 68 62 Q 70 52 84 52 H 236 Q 250 52 252 62 L 268 148 Q 269 160 256 160 H 64 Q 51 160 52 148 Z" fill="#47352c" stroke="#bb9d7d" strokeWidth="2"/><path d="M 126 52 V 42 C 126 22 194 22 194 42 V 52" fill="none" stroke="#bb9d7d" strokeWidth="7"/><path d="M 62 80 Q 160 109 258 80" fill="none" stroke="#b99471" strokeWidth="2"/><rect x="147" y="88" width="26" height="19" rx="3" fill="#c09a60"/></svg><figcaption>{details.bag_diagram.label} · {details.bag_diagram.caption}</figcaption></figure>}
    {sample&&<><p><b>拟生成：</b>{sample.count} 张 · {sample.provider} · {sample.model} · {sample.aspect_ratio}</p>{sample.cost_note&&<p>{sample.cost_note}</p>}{sample.output_path&&<p>拟保存：{sample.output_path}</p>}{sample.prompt&&<details><summary>查看完整提示词</summary><p>{sample.prompt}</p></details>}</>}
    {Array.isArray(details.criteria)&&<ul>{details.criteria.map((criterion:string,index:number)=><li key={index}>{criterion}</li>)}</ul>}
    {Array.isArray(details.review_criteria)&&<ul>{details.review_criteria.map((criterion:string,index:number)=><li key={index}>{criterion}</li>)}</ul>}
    {Array.isArray(details.prerequisites)&&<ul>{details.prerequisites.map((prerequisite:string,index:number)=><li key={index}>{prerequisite}</li>)}</ul>}
    {url&&!failed&&item.media_type==='image'&&<img src={url} alt={item.title||'资源预览'} loading="lazy" onError={()=>setFailed(true)}/>}
    {url&&!failed&&item.media_type==='video'&&<video src={url} controls preload="metadata" onError={()=>setFailed(true)}/>}
    {url&&!failed&&item.media_type==='audio'&&<audio src={url} controls preload="none" onError={()=>setFailed(true)}/>}
    {url&&!['image','video','audio'].includes(item.media_type)&&(/\.html?$/i.test(item.path) ? <iframe title={`${item.title||'审阅资料'}预览`} sandbox="" src={url}/> : <a href={url} target="_blank" rel="noreferrer">打开资源</a>)}
    {(failed||item.availability==='unavailable')&&<p role="status">资源不可用：{item.unavailable_reason||'媒体加载失败'}</p>}
    {details.self_review&&<p>{details.self_review}</p>}{details.aspect_ratio_note&&<p>{details.aspect_ratio_note}</p>}
    {!!Object.keys(details).length&&<details onToggle={event=>setExpanded(event.currentTarget.open)}><summary>查看完整记录</summary>{expanded&&<pre>{JSON.stringify(details,null,2)}</pre>}</details>}
  </article>;
}

export function Resources({items,issues=[],project,title='项目资源'}:{items:Data[];issues?:string[];project:string;title?:string}) {
  if(!items.length&&!issues.length)return null;
  const byId=new Map(items.map(item=>[item.id,item]));
  return <section className="resource-list" aria-label={title}><h2>{title}</h2>{issues.map((issue,index)=><p role="alert" key={index}>{issue}</p>)}<div className="resource-grid">{items.map(item=><ResourceBoundary key={item.id} title={typeof item.title==='string'?item.title:'资源'}><Resource item={item} project={project} planTitle={byId.get(item.associations?.plan_id)?.title}/></ResourceBoundary>)}</div></section>;
}

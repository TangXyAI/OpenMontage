import { mediaURL } from '../lib/api';
import './shot-demand-review.css';
import { Resources } from './Resources';

type Data = Record<string, any>;
export function ShotDemandFindings({ findings }: { findings: Data[] }) {
  return <ul className="shot-demand-findings">{findings.map((item, index) => <li key={`${item.category}:${index}`}><div><b>{item.category}</b><span data-status={item.status}>{item.status}</span></div><p>{item.detail}</p></li>)}</ul>;
}
export function ShotDemandReview({ value, project, onSelectShot, resources = [] }: { value: Data; project: string; onSelectShot: (id: string) => void; resources?: Data[] }) {
  const refs = Array.isArray(value.reference_assets) ? value.reference_assets : [];
  const shots = Array.isArray(value.shots) ? value.shots : [];
  return <article className="shot-demand-review"><p>{value.scope}</p><p className="shot-demand-summary"><b>建议先处理：</b>{value.recommendation}</p>
    <Resources items={resources} project={project} title="逐镜相关资料"/>
    <div className="shot-demand-reference-list">{refs.filter((asset: Data) => typeof asset.path === 'string' && asset.path).map((asset: Data) => <figure key={asset.id}><img src={mediaURL(project,asset.path)} alt={asset.name}/><figcaption><b>{asset.name}</b><span>{asset.id} · {asset.status}</span></figcaption></figure>)}</div>
    <div className="shot-demand-grid">{shots.map((shot: Data) => <section key={shot.shot_id} className="shot-demand-card"><header><div><span>镜头 {String(shot.number).padStart(2,'0')} · {shot.seconds} 秒</span><h3>{shot.title}</h3></div><button type="button" onClick={()=>onSelectShot(shot.shot_id)}>查看镜头</button></header><p className="shot-demand-frame">{shot.frame}</p><ShotDemandFindings findings={Array.isArray(shot.findings)?shot.findings:[]}/></section>)}</div>
    <p>检查范围与限制</p><ul>{(Array.isArray(value.limitations)?value.limitations:[]).map((item:string)=><li key={item}>{item}</li>)}</ul>
  </article>;
}

import { ExpandableValue } from './ShortDramaReports';

type Data = Record<string, any>;
type Props = {entries: readonly (readonly [string, any])[]; projectId:string};
const records=(v:unknown):Data[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
const display=(v:unknown)=>v===null||v===undefined||v===''?'待确定':typeof v==='object'?JSON.stringify(v):String(v);

export function ProposalWorkspace({entries,projectId}:Props) {
  const proposal=entries.find(([name])=>name==='proposal_packet')?.[1];
  const log=entries.find(([name])=>name==='decision_log')?.[1];
  const concepts=records(proposal?.concept_options);
  const selected=concepts.find(c=>c.id===proposal?.selected_concept?.concept_id);
  const plan=proposal?.production_plan||{}; const cost=proposal?.cost_estimate||{};
  const profile=proposal?.metadata?.short_drama?.output_profile||{};
  const profileText=[profile.aspect_ratio,profile.width!=null&&profile.height!=null?`${profile.width} × ${profile.height}`:null,profile.fps!=null?`${profile.fps} fps`:null].filter(Boolean).join(' · ');
  const styleName=(value:any)=>value?.label||value?.name||value?.title||value?.style_id||(typeof value==='string'?value:null);
  const decisions=records(log?.decisions); const groups=new Map<string,Data[]>();
  for(const decision of decisions){const key=JSON.stringify([decision.category??'',decision.subject??'']);groups.set(key,[...(groups.get(key)||[]),decision]);}
  const total=cost.total_estimated_usd; const numericTotal=typeof total==='number'&&Number.isFinite(total)?`$${total.toFixed(2)}`:null;
  const facts=[['方向',selected?.title||selected?.name||proposal?.selected_concept?.concept_id],['制作',plan.render_runtime||plan.pipeline],['交付',profileText||plan.aspect_ratio||plan.resolution||plan.delivery_promise],['预计费用',numericTotal]];
  return <article className="artifact drama-report proposal-workspace" data-artifact="proposal_workspace">
    <div className="report-masthead"><div><span className="report-kicker">PRODUCTION PLAN</span><h2>制作总览</h2></div></div>
    {!proposal&&<p className="reference-empty">尚未提供制作方案。</p>}
    <div className="proposal-overview">{facts.map(([label,value])=><div className="proposal-overview-card" key={label}><span>{label}</span><b>{display(value)}</b></div>)}</div>
    <div className="proposal-overview">{[['角色参考风格',proposal?.metadata?.character_reference_style],['场景参考风格',proposal?.metadata?.scene_reference_style]].map(([label,value])=><div className="proposal-overview-card" key={label}><span>{label}</span><b>{display(styleName(value))}</b>{value&&typeof value==='object'&&<ExpandableValue title="查看风格详情" name={label} value={value} project={projectId}/>}</div>)}</div>
    <section className="proposal-section"><h3>创作方向</h3>{concepts.length?<div className="proposal-grid">{concepts.map((concept,index)=><article className={`proposal-card ${concept.id===proposal?.selected_concept?.concept_id?'is-selected':''}`} key={concept.id||index}><h4>{display(concept.title||concept.name||concept.id)}</h4>{concept.id===proposal?.selected_concept?.concept_id&&<b>已选方案</b>}{concept.description&&<p>{concept.description}</p>}<ExpandableValue title="查看方向详情" name="方向" value={concept} project={projectId}/></article>)}</div>:<p>待确定</p>}{proposal?.selected_concept?.rationale&&<p>选择依据：{proposal.selected_concept.rationale}</p>}</section>
    <section className="proposal-section"><h3>制作计划</h3>{proposal?<><p>音乐方案：<span>{display(typeof plan.music_source==='object'&&plan.music_source!==null?plan.music_source.source_type:plan.music_source)}</span></p>{records(plan.stages).map((stage,index)=><article className="proposal-decision" key={stage.stage||index}><h4>{display(stage.stage)}</h4>{stage.approach&&<p>{stage.approach}</p>}{records(stage.tools).map((tool,i)=><p key={i}>{[tool.tool_name,tool.provider,tool.model,tool.role].filter(Boolean).join(' · ')}{tool.available===false?' · 不可用':''}</p>)}</article>)}<ExpandableValue title="查看制作计划详情" name="制作计划" value={plan} project={projectId}/></>:<p>待确定</p>}</section>
    <section className="proposal-section"><h3>关键决策</h3>{groups.size?[...groups.entries()].map(([key,history])=>{const current=history[history.length-1];const options=records(current.options_considered);const choice=options.find(o=>o.option_id===current.selected);return <article className="proposal-decision" key={key}><h4>{display(current.subject)}</h4><p>已选：{display(choice?.label??current.selected)}</p>{current.reason&&<p>{current.reason}</p>}<p>{current.user_approved===true?'已批准':current.user_approved===false?'未批准':'批准状态未记录'}{history.length>1?' · 已修订':''}</p>{options.filter(o=>o.option_id!==current.selected).map((option,index)=><p key={index}>备选：{display(option.label||option.option_id)}{option.rejected_because?` · ${option.rejected_because}`:''}</p>)}<ExpandableValue title="查看决策详情" name="决策记录" value={history} project={projectId}/></article>}):<p>暂无制作决策。</p>}</section>
    <section className="proposal-section"><h3>交付与预算</h3>{proposal?<><p>审批状态：{display(proposal.approval?.status)}</p><ExpandableValue title="查看费用详情" name="费用估算" value={cost} project={projectId}/><ExpandableValue title="查看审批详情" name="审批" value={proposal.approval} project={projectId}/><ExpandableValue title="查看完整方案记录" name="制作方案" value={proposal} project={projectId}/></>:<p>待确定</p>}{log&&<ExpandableValue title="查看完整制作决策记录" name="制作决策记录" value={log} project={projectId}/>}</section>
  </article>;
}

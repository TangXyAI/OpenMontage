import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Clapperboard, Film, PanelRightOpen, Pause, Play, X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { ThemeToggle } from '../components/ThemeToggle';
import { mediaURL } from '../lib/api';
import { ExpandableValue, ShortDramaReport } from './ShortDramaReports';
import { VisualDesignWorkspace } from './VisualDesignWorkspace';
import { Scene } from './Scene';
import { ProposalWorkspace } from './ProposalWorkspace';
import './drama-workspace.css';

type Data = Record<string,any>;
const stageLabels:Record<string,{title:string;en:string;description:string}> = {
  idea:{title:'创意需求',en:'THE BRIEF',description:'从一个故事开始，确定这部短剧的创作边界。'},
  adaptation:{title:'改编大纲',en:'THE STORY',description:'梳理故事主线、人物关系和每一集的情绪起伏。'},
  characters:{title:'人物设定',en:'THE CAST',description:'让每一个角色的身份、声音和人物弧光清晰可循。'},
  art:{title:'美术设定',en:'ART DIRECTION',description:'定义场景与道具，为每一次生成建立视觉依据。'},
  drama_script:{title:'分集剧本',en:'THE SCREENPLAY',description:'在场景、动作与对白中，让故事真正发生。'},
  proposal:{title:'制作方案',en:'PRODUCTION PLAN',description:'确认视觉方向、制作方式和交付规格。'},
  visual_design:{title:'视觉设计',en:'VISUAL DESIGN',description:'以分镜为主，按需补人物、场景、机位视图与参考资产。'},
  reference_assets:{title:'参考素材',en:'VISUAL REFERENCES',description:'为场景和角色建立可供审阅的视觉参考。'},
  staging:{title:'场面调度',en:'BLOCKING',description:'在场景中安排人物的位置、姿态与视线。'},
  storyboard:{title:'分镜设计',en:'STORYBOARD',description:'将剧本拆解为有节奏、有方向的镜头。'},
  assets:{title:'素材生成',en:'THE ASSETS',description:'逐镜检查画面与声音，准备进入剪辑。'},
  drama_edit:{title:'分集剪辑',en:'THE EDIT',description:'按故事节奏整理镜头与声音。'},
  drama_compose:{title:'成片与审查',en:'FINAL DELIVERY',description:'检查每一集的成片与交付状态。'},
};
const stateLabels:Record<string,string>={awaiting_human:'待审阅',completed:'已完成',in_progress:'进行中',pending:'未开始',failed:'需处理'};
const stageInfo=(name:string)=>stageLabels[name]||{title:name.replaceAll('_',' '),en:'WORKFLOW',description:'查看当前阶段的制作内容。'};
const stateLabel=(value:string)=>stateLabels[value]||value?.replaceAll('_',' ')||'未开始';
const dateFormatter=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'});
function displayDate(value:unknown){if(typeof value!=='string')return '';const d=new Date(value);return Number.isNaN(d.getTime())?'':dateFormatter.format(d);}

type Props={s:Data;stage:Data;awaiting:Data|undefined;entries:readonly (readonly [string,any])[];projectId:string;backUrl:string;error:unknown;replay:{t:number;playing:boolean}|null;bounds:{t0:number;t1:number}|null;setReplay:(value:any)=>void;setSelected:(value:string)=>void;renderIndex:number;setRenderIndex:(value:number)=>void;decisions:Data[];previews:Record<string,string>;setPreviews:(value:any)=>void};

function StudioNavigation({s,stage,setSelected}:{s:Data;stage:Data;setSelected:(value:string)=>void}) {
  return <nav className="studio-navigation" aria-label="制作阶段">
    {s.stages.map((item:Data,index:number)=><button type="button" className={`studio-stage ${stage?.name===item.name?'is-active':''}`} key={item.name} onClick={()=>setSelected(item.name)} aria-pressed={stage?.name===item.name} aria-label={`${String(index+1).padStart(2,'0')} ${stageInfo(item.name).title} ${stateLabel(item.status)}`} title={stateLabel(item.status)}><span className="studio-stage-number">{String(index+1).padStart(2,'0')}</span><span className="studio-stage-title">{stageInfo(item.name).title}</span><span className={`studio-stage-state ${item.status}`} aria-hidden="true"/></button>)}
  </nav>;
}
function StudioContext({s,decisions,materialDiagnostics}:{s:Data;decisions:Data[];materialDiagnostics:Array<{id:string;title:string;reason:string}>}) {
  return <div className="studio-context"><div className="studio-context-head"><Dialog.Close className="studio-drawer-close" aria-label="关闭制作记录"><X size={18}/></Dialog.Close><span className="studio-caption">PROJECT NOTES</span><Dialog.Title asChild><h2>制作记录</h2></Dialog.Title><Dialog.Description asChild><p>创作过程中的选择和动态。</p></Dialog.Description></div>{s.cost&&<section className="studio-context-section"><div className="studio-context-title"><span>制作费用</span></div><div className="studio-cost"><b>${Number(s.cost.total_spent_usd||0).toFixed(2)}</b><span>已花费</span></div>{s.cost.budget_remaining_usd!=null&&<p className="studio-context-empty">剩余预算 ${Number(s.cost.budget_remaining_usd).toFixed(2)}</p>}</section>}{materialDiagnostics.length > 0 && <section className="studio-context-section" aria-label="资料关联诊断"><div className="studio-context-title"><span>资料关联诊断</span><span>{materialDiagnostics.length}</span></div><p className="studio-context-empty">以下记录未显示为镜头资料；原始记录可在项目资源中查看。</p>{materialDiagnostics.map(item=><article className="studio-event" key={item.id}><div><b>{item.title}</b><p>{item.reason}</p></div></article>)}</section>}<section className="studio-context-section"><div className="studio-context-title"><span>制作决策</span><span>{String(decisions.length).padStart(2,'0')}</span></div>{decisions.length?decisions.slice(0,8).map((d:Data)=>{const opts=Array.isArray(d.options_considered)?d.options_considered:[];const choice=opts.find((o:Data)=>(o.option_id??o.label)===d.selected);return <article className="studio-decision" key={`${d.category}:${d.subject}`}><span>{d.category?String(d.category).replaceAll('_',' '):'已记录'}{d._revisions?' · 已修订':''}</span><b>{d.subject}</b><p>{choice?.label||d.selected}</p>{d.reason&&<small>{d.reason}</small>}</article>;}):<p className="studio-context-empty">暂无制作决策</p>}</section><section className="studio-context-section"><div className="studio-context-title"><span>最近动态</span><span>{String(s.events.length).padStart(2,'0')}</span></div>{s.events.length?s.events.slice(-4).reverse().map((event:Data)=><article className="studio-event" key={`${event.ts}:${event.tool}:${event.event}`}><i/><div><b>{event.tool||event.event}</b><p>{event.success===false||event.event==='error'?'处理失败':event.event==='start'?'正在处理':'已完成'}</p></div></article>):<p className="studio-context-empty">项目动态会显示在这里</p>}</section><div className="studio-context-foot"><Clapperboard size={15}/><span>每一个故事，都从这里开始。</span></div></div>;
}

function StageNotices({s,stage,awaiting,error,replay,setReplay,setSelected}:Pick<Props,'s'|'stage'|'awaiting'|'error'|'replay'|'setReplay'|'setSelected'>) {
  const [copyStatus,setCopyStatus]=useState('');
  const limitations=Array.isArray(stage?.review_artifacts?.quality_checks?.limitations)?stage.review_artifacts.quality_checks.limitations.filter((item:unknown)=>typeof item==='string'):[];
  const structuredEpisodes=Array.from(new Set<number>((Array.isArray(stage?.review?.findings)?stage.review.findings:[]).flatMap((finding:Data)=>[finding.episode,...(Array.isArray(finding.episodes)?finding.episodes:[])]).filter((episode:unknown):episode is number=>typeof episode==='number'&&Number.isInteger(episode)&&stage?.artifacts?.short_drama_script?.episodes?.some((item:Data)=>item.ep===episode)) as number[]));
  const copyFeedback=async()=>{try{await navigator.clipboard.writeText('剧本审阅反馈\n集数：\n场次或位置：\n问题：\n希望如何修改：');setCopyStatus('已复制');}catch{setCopyStatus('复制失败');}};
  return <>
    {error && <div className="studio-alert" role="status">连接暂时中断，正在显示上次获取的内容。</div>}
    {awaiting && stage?.name===awaiting.name&&!replay&&<div className="studio-alert"><span className="studio-alert-dot"/><div><b>这一阶段正在等待你的审阅</b><p>浏览下方内容后，可在当前聊天中确认或提出修改。</p>{stage.name==='drama_script'&&<><p>{typeof stage.review?.summary==='string'?stage.review.summary:null}</p>{limitations.map((item:string)=><p key={item}>{item}</p>)}<div className="script-review-actions">{structuredEpisodes.map(episode=><Button key={episode} variant="outline" onClick={()=>{const buttons=Array.from(document.querySelectorAll<HTMLButtonElement>('.screenplay-report .episode-selector button'));buttons.find(button=>button.textContent?.trim()===`第 ${episode} 集`)?.click();}}>查看第 {episode} 集</Button>)}{stage.review&&<a href="#stage-review" onClick={()=>{const el=document.getElementById('stage-review');if(el instanceof HTMLDetailsElement)el.open=true;}}>查看完整审阅意见</a>}<Button variant="outline" onClick={copyFeedback}>复制反馈模板</Button><span role="status">{copyStatus}</span></div></>}</div><span className="studio-alert-mark">REVIEW</span></div>}
    {awaiting && (stage?.name!==awaiting.name||replay)&&<div className="studio-alert"><span className="studio-alert-dot"/><div><b>{stageInfo(awaiting.name).title}等待审阅</b><p>你可以随时返回待审阅的阶段。</p></div><Button variant="outline" onClick={()=>{setReplay(null);setSelected(awaiting.name);}}>返回待审阅阶段</Button></div>}
    {!s.has_pipeline_state&&<div className="studio-alert">此项目没有检查点，展示磁盘上发现的媒体。</div>}
    {replay&&<div className="studio-alert">回放中未验证的历史内容不会显示。</div>}
    {!replay&&stage?.draft_preview&&<div className="studio-alert" role="status">当前显示实时分集草稿，内容尚未完成或审核；正式审批以阶段检查点为准。</div>}
    {stage?.gate_skipped&&<div className="studio-alert" role="alert">该阶段已跳过审阅关卡，请检查制作记录。</div>}
    {!!stage?.unavailable_review_artifacts?.length&&<div className="studio-alert" role="alert">部分审阅资料不可用或与检查点绑定版本不一致：{stage.unavailable_review_artifacts.join('、')}。</div>}
    {stage?.name==='assets'&&stage?.status==='awaiting_human'&&!stage?.review_artifacts?.shot_batch_plan&&<div className="studio-alert">当前检查点未提供可核实的镜头批次计划。</div>}
  </>;
}

function StageMedia({s,stage,projectId,previews,setPreviews,renderIndex,setRenderIndex}:Pick<Props,'s'|'stage'|'projectId'|'previews'|'setPreviews'|'renderIndex'|'setRenderIndex'>) {
  const renders=s.media.renders||[];const currentRender=renders[Math.min(renderIndex,Math.max(0,renders.length-1))];
  return <>
    {stage?.name==='assets'&&s.storyboard&&<section className="studio-delivery"><h2>素材预览</h2><div className="filmstrip">{(s.storyboard.scenes||[]).map((scene:Data)=><Scene key={scene.id} scene={scene} project={projectId} selected={previews[scene.id]||''} onSelect={path=>setPreviews((previous:Record<string,string>)=>({...previous,[scene.id]:path}))}/>)}</div></section>}
    {stage?.name==='assets'&&!s.storyboard&&!!s.media.snapshots?.length&&<section className="studio-delivery"><h2>发现的素材</h2><div className="snapshot-grid">{s.media.snapshots.slice(0,12).map((item:Data)=><img key={item.path} src={mediaURL(projectId,item.path,true)} alt="素材预览"/>)}</div></section>}
    {stage?.name==='drama_compose'&&currentRender&&<section className="studio-delivery"><h2>成片预览</h2><video className="render-video" controls preload="metadata" src={mediaURL(projectId,currentRender.path)}/><div className="take-list">{renders.map((item:Data,i:number)=><Button key={item.path} variant={i===renderIndex?'default':'outline'} onClick={()=>setRenderIndex(i)}>{item.path.split('/').pop()}</Button>)}</div></section>}
  </>;
}

function ReplayControls({bounds,replay,setReplay}:Pick<Props,'bounds'|'replay'|'setReplay'>) {
  if(!bounds)return null;
  const time=replay?.t??bounds.t1;
  return <div className="studio-replay" role="group" aria-label="制作过程回放"><span className="studio-replay-label">制作回放</span><Button className="studio-replay-play" variant="outline" size="icon" onClick={()=>setReplay({t:!replay||time>=bounds.t1?bounds.t0:time,playing:!replay?.playing})} aria-label={replay?.playing?'暂停回放':'播放回放'}>{replay?.playing?<Pause size={14}/>:<Play size={14}/>}</Button><Slider label="回放时间" min={bounds.t0} max={bounds.t1} value={time} onValueChange={t=>setReplay({t,playing:false})}/><time className="studio-replay-time" dateTime={new Date(time).toISOString()}>{new Date(time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}</time><Button className="studio-replay-live" variant="outline" disabled={!replay} onClick={()=>setReplay(null)}>{!replay&&<i aria-hidden="true"/>}{replay?'返回实时':'实时'}</Button></div>;
}

function StageReview({review}:{review:Data|undefined}) {
  if(!review)return null;
  return <details id="stage-review" className="studio-review-details"><summary>查看审阅意见 <ArrowUpRight size={14}/></summary>{review.summary&&<p>{typeof review.summary==='string'?review.summary:JSON.stringify(review.summary)}</p>}{(review.findings||[]).map((finding:Data)=><div className="studio-review-finding" key={`${finding.title}:${finding.description}`}><b>{finding.title}</b><p>{finding.description}</p><p>{finding.action||finding.proposed_fix||finding.proposed_change}</p></div>)}</details>;
}

export function DramaWorkspace({s,stage,awaiting,entries,projectId,backUrl,error,replay,bounds,setReplay,setSelected,renderIndex,setRenderIndex,decisions,previews,setPreviews}:Props) {
  const [materialDiagnostics,setMaterialDiagnostics]=useState<Array<{id:string;title:string;reason:string}>>([]);
  const info=stageInfo(stage?.name||'');
  const stageIndex=Math.max(0,s.stages.findIndex((item:Data)=>item.name===stage?.name));
  const complete=s.stages.filter((item:Data)=>item.status==='completed').length;
  return <Dialog.Root><div className="drama-workspace">
    <a className="studio-skip" href="#studio-main">跳至主要内容</a>
    <div className="studio-body">
      <header className="studio-topbar"><div className="studio-project-identity"><Link className="studio-back" to={backUrl} aria-label="返回项目库"><ArrowLeft size={17}/></Link><div className="studio-project-name"><strong>{s.title}</strong><span>OPENMONTAGE / {s.series||'独立项目'} · 短剧</span></div><div className="studio-header-progress"><span>制作进度</span><b>{complete} / {s.stages.length}</b><div className="studio-progress"><i style={{width:`${s.stages.length?complete/s.stages.length*100:0}%`}}/></div></div></div><div className="studio-top-actions"><Link className="button button-outline" to={`/p/${encodeURIComponent(projectId)}/resources?${new URLSearchParams({...Object.fromEntries(new URLSearchParams(location.search)),stage:stage?.name||'',...(replay?{at:new Date(replay.t).toISOString()}:{})}).toString()}`}>项目资源</Link><span className={`studio-live ${awaiting?'is-waiting':''}`}><i/>{awaiting?'等待审阅':s.live?'制作中':'项目静置'}</span><Dialog.Trigger asChild><Button variant="outline" className="studio-notes-trigger"><PanelRightOpen size={15}/> 制作记录</Button></Dialog.Trigger><ThemeToggle/></div></header>
      <StudioNavigation s={s} stage={stage} setSelected={setSelected}/>
      <div className="studio-content">
        <main className="studio-content-main" id="studio-main">
          <header className="studio-page-heading"><div className="studio-page-intro"><div className="studio-eyebrow"><span>{String(stageIndex+1).padStart(2,'0')}</span><i/> {info.en}</div><div className="studio-title-row"><h1>{info.title}</h1>{stage?.name!=='drama_script'&&<ReplayControls bounds={bounds} replay={replay} setReplay={setReplay}/>}</div>{stage?.name==='drama_script'&&bounds&&<details className="script-replay" open={!!replay}><summary>制作回放{!replay&&' · 实时'}</summary><ReplayControls bounds={bounds} replay={replay} setReplay={setReplay}/></details>}<div className="studio-heading-foot"><p>{info.description}</p><div className="studio-page-meta"><span className={`studio-status ${stage?.status||'pending'}`}><i/>{stateLabel(stage?.status)}</span>{displayDate(stage?.timestamp)&&<span className="studio-updated">更新于 {displayDate(stage.timestamp)}</span>}</div></div></div></header>
          <StageNotices s={s} stage={stage} awaiting={awaiting} error={error} replay={replay} setReplay={setReplay} setSelected={setSelected}/>
          <div className="studio-report-area">{stage?.name==='visual_design'?<VisualDesignWorkspace s={s} stage={stage} projectId={projectId} onMaterialDiagnostics={setMaterialDiagnostics}/>:entries.length?<>{stage?.name==='proposal'&&entries.some(([name])=>name==='proposal_packet'||name==='decision_log')&&<ProposalWorkspace entries={entries} projectId={projectId}/ >}{entries.filter(([name])=>stage?.name!=='proposal'||!['proposal_packet','decision_log'].includes(name)).map(([name,value])=>{const report=<ShortDramaReport
            name={name} value={value} project={projectId} images={s.character_images||{}}
            // Character reviews must use the anchors recorded at this checkpoint.
            context={['short_drama_characters','character_anchor_sample'].includes(name) ? stage?.artifacts : name==='short_drama_script'?{...s.artifacts,short_drama_shot_outline:stage?.artifacts?.short_drama_shot_outline}:s.artifacts}
            quality={stage?.review_artifacts?.quality_checks} approved={stage?.human_approved===true} sourceFiles={stage?.source_files}/>;return name==='short_drama_shot_outline'&&entries.some(([item])=>item==='short_drama_script')?<details key={name} className="script-support"><summary>查看完整叙事切分</summary>{report}</details>:<Fragment key={name==='quality_checks'?`${stage?.name}:${name}`:name}>{report}</Fragment>;})}</>:<div className="studio-empty"><span><Film size={20}/></span><h3>{stage?.status==='pending'?'这一阶段还未开始':'暂无阶段内容'}</h3><p>阶段产物准备好后，会在这里显示。</p></div>}</div>
          {!['art','drama_script','storyboard','drama_edit','drama_compose'].includes(stage?.name)&&stage?.review_artifacts?.quality_checks&&<section className="studio-review-details"><ExpandableValue title="查看质量检查" name="质量检查" value={stage.review_artifacts.quality_checks} project={projectId}/></section>}
          <StageMedia s={s} stage={stage} projectId={projectId} previews={previews} setPreviews={setPreviews} renderIndex={renderIndex} setRenderIndex={setRenderIndex}/>
          <StageReview review={stage?.review}/>
          <div className="studio-page-end"><span>OPENMONTAGE / 制作记录</span><span>{String(stageIndex+1).padStart(2,'0')} — {String(s.stages.length).padStart(2,'0')}</span></div>
        </main>
      </div>
    </div>
    <Dialog.Portal><Dialog.Overlay className="studio-drawer-overlay"/><Dialog.Content className="studio-drawer"><StudioContext s={s} decisions={decisions} materialDiagnostics={stage?.name==='visual_design'?materialDiagnostics:[]}/></Dialog.Content></Dialog.Portal>
  </div></Dialog.Root>;
}

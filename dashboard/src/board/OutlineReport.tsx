import { useState } from 'react';
import { Button } from '../components/ui/button';
import {
  DEFAULT_THRESHOLDS,
  CHARACTER_TIERS,
  TIER_ASSET_SPEC,
  TIER_LABELS,
  computeAssets,
  gateReport,
} from '../../../skills/short-drama/upstream/novel-outline/scripts/outline-analysis.mjs';
import './outline-report.css';

type Data = Record<string, any>;
const tierLabels = TIER_LABELS as Record<string, string>;
const tierAssetSpecs = TIER_ASSET_SPEC as Record<string, string>;

const records = (value: unknown): Data[] =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : [];
const fmtEpisodes = (episodes: number[]) => episodes.length ? episodes.join(' · ') : '—';
const safeSlug = (value: unknown) => String(value || 'outline').trim().replace(/[\s/\\:*?"<>|]+/g, '-') || 'outline';

function downloadOutline(source: unknown, outline: Data) {
  const blob = new Blob([JSON.stringify(outline, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeSlug(source)}-outline.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function SectionHeading({ number, title, note, id }: { number: string; title: string; note?: string; id: string }) {
  return <div className="report-section-title outline-section-heading">
    <div><span>{number}</span><h3 id={id}>{title}</h3></div>
    {note && <small>{note}</small>}
  </div>;
}

function Rhythm({ beats, total, maxBeatGap }: { beats: Data[]; total: number; maxBeatGap: number }) {
  const [view, setView] = useState<'timeline' | 'table'>('timeline');
  const ordered = [...beats].filter((beat) => Number.isInteger(beat.episode) && beat.episode >= 1 && beat.episode <= total).sort((a,b) => a.episode-b.episode);
  const episodes = [...new Set(ordered.map((beat) => beat.episode as number))];
  const repeated = episodes.length !== ordered.length;
  const cols = Math.min(total, 20);
  const rows = Math.ceil(total / 20);
  const width = repeated ? Math.max(800, ordered.length * 240) : Math.max(800, cols * 76);
  const height = repeated ? 220 : rows * 176;
  const columnWidth = cols ? (width - 60) / cols : 0;
  const rowOf = (episode: number) => Math.floor((episode - 1) / 20);
  const xOf = (episode: number) => 30 + (((episode - 1) % 20) + 0.5) * columnWidth;
  const yOf = (episode: number) => rowOf(episode) * 176 + 92;
  const truncate = (value: unknown, length: number) => {
    const text = typeof value === 'string' ? value : '';
    return text.length > length ? `${text.slice(0, length)}…` : text;
  };
  const changeTab = (next: 'timeline' | 'table') => setView(next);
  return <section className="outline-section" aria-labelledby="outline-rhythm-heading">
    <SectionHeading id="outline-rhythm-heading" number="01" title="爽点节奏" note={`${beats.length} 个情节点 · 每行最多 20 集`} />
    {!beats.length || !total ? <p className="muted">暂无爽点数据。</p> : <>
      <div className="rhythm-tabs" role="tablist" aria-label="爽点节奏视图" onKeyDown={(event) => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'timeline' : event.key === 'End' ? 'table' : view === 'timeline' ? 'table' : 'timeline';
        changeTab(next);
        (event.currentTarget.querySelector(`[data-view="${next}"]`) as HTMLButtonElement | null)?.focus();
      }}>
        <Button role="tab" id="rhythm-tab-timeline" data-view="timeline" aria-controls="rhythm-panel-timeline" aria-selected={view==='timeline'} tabIndex={view==='timeline'?0:-1} variant="ghost" onClick={()=>changeTab('timeline')}>时间轴</Button>
        <Button role="tab" id="rhythm-tab-table" data-view="table" aria-controls="rhythm-panel-table" aria-selected={view==='table'} tabIndex={view==='table'?0:-1} variant="ghost" onClick={()=>changeTab('table')}>明细表</Button>
      </div>
      <div id="rhythm-panel-timeline" role="tabpanel" aria-labelledby="rhythm-tab-timeline" hidden={view!=='timeline'} className="rhythm-chart">
        <div className="outline-rhythm-legend"><span><i className="is-major"/>大爆点</span><span><i/>常规爽点</span></div>
        <div className="rhythm-scroll"><svg viewBox={`0 0 ${width} ${height}`} style={{minWidth:width}} role="img" aria-label="爽点节奏时间轴">
          {repeated ? <line className="rhythm-axis" x1="20" y1="110" x2={width-20} y2="110"/> : Array.from({length:rows},(_,row)=>{
            const count=Math.min(total-row*20,20);const y=row*176+92;
            return <g key={row}><line className="rhythm-axis" x1="30" y1={y} x2={30+count*columnWidth} y2={y}/>{Array.from({length:count},(_,i)=>{
              const ep=row*20+i+1;const x=xOf(ep);
              return <line key={ep} className="rhythm-tick-line" x1={x} y1={y-4} x2={x} y2={y+4}/>;
            })}</g>;
          })}
          {!repeated&&episodes.slice(1).map((episode,index)=>{
            const previous=episodes[index],gap=episode-previous-1;
            if(gap<1||rowOf(previous)!==rowOf(episode)||(episode-previous)*columnWidth<120)return null;
            return <text key={`${previous}-${episode}`} className={`rhythm-gap ${episode-previous>maxBeatGap?'is-over-limit':''}`} x={(xOf(previous)+xOf(episode))/2} y={yOf(episode)-12} textAnchor="middle">— {gap} 集空档 —</text>;
          })}
          {ordered.map((beat,index)=>{
            const major=(beat.weight??'minor')==='major',up=index%2===0;
            const x=repeated?width/ordered.length*(index+0.5):xOf(beat.episode);
            const axis=repeated?110:yOf(beat.episode);
            const y=repeated?(up?65:155):axis+(up?-1:1)*(major?44:36);
            const radius=major?9:6;
            const labelY=repeated?(up?44:180):y+(up?-22:22);
            const subY=repeated?(up?27:197):labelY+(up?-14:14);
            return <g key={`${beat.id||'beat'}:${index}`}><line className={`rhythm-stem ${major?'is-major':''}`} x1={x} y1={axis} x2={x} y2={repeated?y:y+(up?radius:-radius)}/><circle className={`rhythm-dot ${major?'is-major':''}`} cx={x} cy={y} r={radius}><title>{`${beat.id||''} ${beat.type||''}：${beat.setup||''} → ${beat.payoff||''}`}</title></circle><text className="rhythm-label" x={x} y={labelY} textAnchor="middle">{repeated?`${beat.id||''} · ${beat.type||''}`:truncate(beat.type,6)}</text><text className="rhythm-sub" x={x} y={subY} textAnchor="middle">{truncate(beat.setup,14)}</text>{repeated&&<text className="rhythm-tick" x={x} y={up?88:135} textAnchor="middle">第 {beat.episode} 集</text>}</g>;
          })}
          {!repeated&&Array.from({length:total},(_,i)=>{const ep=i+1;return <text key={ep} className="rhythm-tick" x={xOf(ep)} y={yOf(ep)+20} textAnchor="middle">{ep}</text>;})}
        </svg></div>
        {repeated&&<p className="outline-note">按情节点顺序排列，间距不代表具体时间。</p>}
      </div>
      <div id="rhythm-panel-table" role="tabpanel" aria-labelledby="rhythm-tab-table" hidden={view!=='table'} className="drama-table"><table>
        <thead><tr><th scope="col">编号</th><th scope="col">类型</th><th scope="col">分级</th><th scope="col">集数</th><th scope="col">铺垫</th><th scope="col">兑现</th></tr></thead>
        <tbody>{beats.map((beat,index)=><tr key={`${beat.id||'beat'}:${index}`}><td>{beat.id||'—'}</td><td>{beat.type||'—'}</td><td>{(beat.weight??'minor')==='major'?'大爆点':'常规'}</td><td>第 {beat.episode??'—'} 集</td><td>{beat.setup||'—'}</td><td>{beat.payoff||'—'}</td></tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}

function OutlineMatrix({ outline, assets, total }: { outline: Data; assets: Data; total: number }) {
  const episodes = records(outline.episodes);
  const groups = [
    { title: '人物', type:'character', rows: [...assets.characters].sort((a:Data,b:Data)=>CHARACTER_TIERS.indexOf(a.tier)-CHARACTER_TIERS.indexOf(b.tier)).map((item: Data) => ({ name: item.name, kind: tierLabels[item.tier] || item.tier || '角色', episodes: item.episodes, uses: item.uses })) },
    { title: '场景', type:'scene', rows: assets.scenes.map((item: Data) => ({ name: item.name, kind: item.primary ? '主场景' : '一次性场景', episodes: item.episodes, uses: item.uses })) },
    { title: '道具', type:'prop', rows: assets.props.map((item: Data) => ({ name: item.name, kind: item.beatIds.join('、') || '无', episodes: item.episodes, uses: item.uses })) },
  ].filter((group) => group.rows.length);

  return <section className="outline-section" aria-labelledby="outline-matrix-heading">
    <SectionHeading id="outline-matrix-heading" number="05" title="每集调度矩阵" note="标记人物、场景与叙事道具的出场集数" />
    {!groups.length ? <p className="muted">暂无可用的调度数据。</p> : <div className="drama-table outline-matrix-wrap"><table>
      <thead><tr><th scope="col">角色 / 场景 / 道具</th><th scope="col">层级 / 关联</th>{Array.from({ length: total }, (_, index) => <th scope="col" key={index}>{index + 1}</th>)}<th scope="col">合计</th></tr></thead>
      {groups.map((group) => <tbody key={group.title}>
        <tr className="outline-matrix-group"><th colSpan={total + 3} scope="colgroup">{group.title}</th></tr>
        {group.rows.map((row: Data, index: number) => <tr key={`${row.name}:${index}`}>
          <th scope="row">{row.name || '未命名'}</th><td>{row.kind}</td>
          {Array.from({ length: total }, (_, epIndex) => {const used=row.episodes.includes(epIndex + 1);return <td className={`outline-matrix-cell is-${group.type} ${used?'is-used':''}`} key={epIndex} aria-label={`${row.name} 第 ${epIndex+1} 集${used?'出场':'未出场'}`} />;})}
          <td>{row.uses}{group.type==='scene'&&row.uses===1?' ⚠':''}</td>
        </tr>)}
      </tbody>)}
      {episodes.length === 0 && <tbody><tr><td colSpan={total + 3}>暂无分集数据</td></tr></tbody>}
    </table>{assets.scenes.filter((scene:Data)=>scene.uses===1&&scene.reusePlan).map((scene:Data)=><p className="outline-matrix-note" key={scene.id}>⚠ {scene.name} · 复用方案：{scene.reusePlan}</p>)}</div>}
  </section>;
}

export function OutlineReport({ value }: { value: Data }) {
  const [riskDetailsOpen, setRiskDetailsOpen] = useState(false);
  const [riskCategory, setRiskCategory] = useState('');
  const [riskEpisode, setRiskEpisode] = useState('');
  const outline = value || {};
  const params = outline.params || {};
  const adaptation = outline.adaptation || {};
  const characters = records(outline.characters);
  const scenes = records(outline.scenes);
  const props = records(outline.props);
  const beats = records(outline.beats);
  const episodes = records(outline.episodes);
  const total = Math.max(0, Number(params.episodes) || episodes.length);
  const normalized = { ...outline, params: { ...params, episodes: total }, characters, scenes, ...(Array.isArray(outline.props) ? {props} : {}), beats, episodes };
  const assets = computeAssets(normalized);
  const gates = gateReport(normalized);
  const failed = gates.filter((gate: Data) => gate.ok === false);
  const pending = gates.filter((gate: Data) => gate.ok == null);
  const beatEpisodes = [...new Set(beats.map((beat) => Number(beat.episode)).filter(Number.isInteger))].sort((a, b) => a - b);
  const maxGap = Math.max(0, ...beatEpisodes.slice(1).map((episode, index) => episode - beatEpisodes[index]));
  const majorBeats = beats.filter((beat) => (beat.weight ?? 'minor') === 'major').sort((a, b) => a.episode - b.episode);
  const tierCounts = Object.fromEntries(assets.castPlan.map((plan: Data) => [plan.tier, plan.count]));
  const primaryScenes = assets.scenes.filter((scene: Data) => scene.primary);
  const onceScenes = assets.scenes.filter((scene: Data) => !scene.primary);
  const risks = Object.entries(assets.warnings) as [string, number[]][];
  const riskCount = risks.reduce((sum, [, usedIn]) => sum + usedIn.length, 0);
  const riskCategoryByWarning = new Map<string, string>();
  const riskClassification = outline.semantic_review?.risk_categories;
  if (riskClassification?.method === 'llm' && typeof riskClassification.model === 'string' && riskClassification.model.trim() && riskClassification.source === JSON.stringify(risks.map(([name]) => name))) {
    for (const category of records(riskClassification.groups)) {
      if (typeof category.name !== 'string' || !category.name.trim() || !Array.isArray(category.warnings)) continue;
      for (const warning of category.warnings) {
        if (typeof warning === 'string' && !riskCategoryByWarning.has(warning)) riskCategoryByWarning.set(warning, category.name);
      }
    }
  }
  const riskRows = risks.map(([name, usedIn]) => ({ name, usedIn, category: riskCategoryByWarning.get(name) || '未分类' }));
  const riskCategories = [...new Set(riskRows.map((row) => row.category))];
  const riskEpisodes = [...new Set(riskRows.flatMap((row) => row.usedIn).filter(Number.isInteger))].sort((a, b) => a - b);
  const visibleRisks = riskRows.filter((row) => (!riskCategory || row.category === riskCategory) && (!riskEpisode || row.usedIn.includes(Number(riskEpisode))));
  const leads = characters.filter((character) => character.tier === 'lead').map((character) => character.name);
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene.name]));
  const characterById = new Map(characters.map((character) => [character.id, character.name]));
  const passed = gates.length - failed.length - pending.length;

  return <article className="artifact drama-report outline-report" data-artifact="short_drama_outline">
    <header className="outline-report-header">
      <div><span className="section-kicker">短剧改编大纲</span><h2>{outline.source || '改编大纲'}</h2>
        <p>{params.episodes ?? episodes.length} 集 × {params.minutesPerEpisode ?? '—'} 分钟 · {params.genre || '题材待定'} · {params.adaptMode || '改编方式待定'}改编</p>
      </div>
      <div className="outline-report-actions">
        <span className={`outline-gate-pill ${failed.length ? 'is-fail' : pending.length ? '' : 'is-pass'}`} role="status">{failed.length ? '✗' : pending.length ? '—' : '✓'} 质量门 {passed} / {gates.length}</span>
        <Button variant="outline" onClick={() => downloadOutline(outline.source, outline)}>导出 JSON</Button>
      </div>
    </header>

    <div className="outline-kpi-grid">
      <article className="outline-kpi is-featured"><span>集数与总时长</span><b>{total} <small>集</small></b><p>{total * (Number(params.minutesPerEpisode) || 0)} 分钟</p></article>
      <article className="outline-kpi"><span>爽点</span><b>{beats.length}</b><p>{majorBeats.length} 个大爆点 · 最大间隔 {maxGap} 集</p></article>
      <article className="outline-kpi"><span>人物</span><b>{characters.length}</b><p>主角 {tierCounts.lead || 0} · 配角 {tierCounts.support || 0} · 功能角色 {tierCounts.functional || 0}</p></article>
      <article className="outline-kpi"><span>场景</span><b>{primaryScenes.length}{onceScenes.length ? <small> + {onceScenes.length}</small> : null}</b><p>{onceScenes.length} 个一次性场景</p></article>
      <article className="outline-kpi"><span>生成风险</span><b>{riskCount}</b><p>分集风险标注次数</p>{riskCount > 0 && <a className="outline-risk-link" href="#outline-risk-details" onClick={() => setRiskDetailsOpen(true)}>查看风险明细</a>}</article>
      <article className="outline-kpi"><span>改编方式</span><b className="outline-kpi-mode">{params.adaptMode || '—'}</b><p>砍线 {records(adaptation.cut).length} · 合并 {records(adaptation.merge).length}</p></article>
    </div>

    {riskCount > 0 && <details id="outline-risk-details" className="outline-risk-details" open={riskDetailsOpen} onToggle={(event) => setRiskDetailsOpen(event.currentTarget.open)}>
      <summary>生成风险明细</summary>
      <p>共 {riskCount} 次分集风险标注；同一风险在不同集分别计数，同集多次标注也分别计数。类别由大模型提供，尚未归类的标注显示为“未分类”。</p>
      <div className="outline-risk-filters">
        <label>风险类别<select value={riskCategory} onChange={(event) => setRiskCategory(event.target.value)}><option value="">全部类别</option>{riskCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
        <label>集数<select value={riskEpisode} onChange={(event) => setRiskEpisode(event.target.value)}><option value="">全部集数</option>{riskEpisodes.map((episode) => <option key={episode} value={episode}>第 {episode} 集</option>)}</select></label>
      </div>
      <div className="drama-table"><table><thead><tr><th scope="col">风险类别</th><th scope="col">风险说明</th><th scope="col">涉及集数</th></tr></thead><tbody>
        {visibleRisks.map((row) => <tr key={row.name}><td>{row.category}</td><td>{row.name}</td><td>{fmtEpisodes(row.usedIn)}</td></tr>)}
        {!visibleRisks.length && <tr><td colSpan={3}>没有符合条件的风险标注。</td></tr>}
      </tbody></table></div>
    </details>}

    {failed.length > 0 && <div className="outline-gate-alert" role="alert"><b>{failed.length} 项质量门未通过</b>{failed.map((gate: Data) => <span key={gate.id}>{gate.label}{gate.detail ? ` · ${gate.detail}` : ''}</span>)}</div>}

    <Rhythm beats={beats} total={total} maxBeatGap={Number(params.thresholds?.maxBeatGap) || DEFAULT_THRESHOLDS.maxBeatGap} />

    <section className="outline-section" aria-labelledby="outline-episodes-heading">
      <SectionHeading id="outline-episodes-heading" number="02" title="分集概览" note={`共 ${episodes.length} 集`} />
      {!episodes.length ? <p className="muted">尚无分集数据，无法生成分集概览。</p> : <ol className="episode-grid outline-episode-grid">
        {episodes.map((episode, index) => {
          const episodeBeats = beats.filter((beat) => beat.episode === episode.ep);
          return <li key={episode.ep ?? index}>
            <div className="episode-card-head"><span>第 {episode.ep ?? index + 1} 集</span><b>{String(episode.ep ?? index + 1).padStart(2, '0')}</b></div>
            {!!episodeBeats.length && <div className="outline-episode-beats">{episodeBeats.map((beat, beatIndex) => <span className={(beat.weight ?? 'minor') === 'major' ? 'is-major' : ''} key={`${beat.id || 'beat'}:${beatIndex}`}>{beat.type}</span>)}</div>}
            {episode.synopsis && <p>{episode.synopsis}</p>}
            {episode.hook && <div className="outline-episode-field"><b>本集钩子</b><span>{episode.hook}</span></div>}
            {episode.suspense && <div className="episode-cliff"><span>结尾悬念</span>{episode.suspense}</div>}
            <div className="outline-episode-tags">{(episode.sceneIds || []).map((id: string) => <span key={`scene:${id}`}>{sceneById.get(id) || id}</span>)}{(episode.characterIds || []).map((id: string) => <span key={`character:${id}`}>{characterById.get(id) || id}</span>)}{(episode.warnings || []).map((warning: string) => <span className="is-warning" key={`warning:${warning}`}>{warning}</span>)}</div>
            {episode.crowdPlan && <p className="outline-note">同框拆解：{episode.crowdPlan}</p>}
          </li>;
        })}
      </ol>}
    </section>

    <section className="outline-section" aria-labelledby="outline-scenes-heading">
      <SectionHeading id="outline-scenes-heading" number="03" title="场景概览" note={`${assets.scenes.length} 个场景`} />
      {!assets.scenes.length ? <p className="muted">暂无场景数据。</p> : <div className="outline-scene-grid">
        {assets.scenes.map((scene: Data) => {
          const usedEpisodes = episodes.filter((episode) => (episode.sceneIds || []).includes(scene.id));
          const castIds = [...new Set(usedEpisodes.flatMap((episode) => episode.characterIds || []))];
          const carriedBeats = beats.filter((beat) => usedEpisodes.some((episode) => episode.ep === beat.episode));
          const carriedByType = new Map<string, number>();
          carriedBeats.forEach((beat) => {
            const type = String(beat.type || beat.id || '情节点');
            carriedByType.set(type, (carriedByType.get(type) || 0) + 1);
          });
          const carriedText = [...carriedByType.entries()].map(([type, count]) => count > 1 ? `${type} ×${count}` : type).join(' · ');
          return <article className="outline-scene-card" key={scene.id}>
            <header><span>{scene.id}</span><b>{scene.primary ? '主场景' : '一次性场景'}</b></header>
            <h4>{scene.name}</h4>
            <div className="outline-episode-strip" aria-label={`${scene.name} 出现集数`}>
              {Array.from({ length: total }, (_, index) => <i className={scene.episodes.includes(index + 1) ? 'is-used' : ''} key={index} title={`第 ${index + 1} 集`} />)}
            </div>
            <p>出现集数：{fmtEpisodes(scene.episodes)}（共 {scene.uses} 集）</p>
            <p><b>承载情节：</b>{carriedText || '暂无关联情节'}</p>
            {scene.reusePlan ? <p className="outline-reuse-plan"><b>复用方案：</b>{scene.reusePlan}</p> : <p><b>出场人物：</b>{castIds.map((id) => characterById.get(id) || id).join('、') || '暂无'}</p>}
          </article>;
        })}
      </div>}
    </section>

    <section className="outline-section" aria-labelledby="outline-decisions-heading">
      <SectionHeading id="outline-decisions-heading" number="04" title="关键决策" />
      <div className="outline-decisions">
        <article><h4>砍了哪条线</h4>{records(adaptation.cut).length ? <ul>{records(adaptation.cut).map((item, index) => <li key={index}><b>{item.what}</b><p>{item.why}</p></li>)}</ul> : <p>没有记录砍线。</p>}{adaptation.cutNote && <p className="outline-decision-note">{adaptation.cutNote}</p>}</article>
        <article><h4>合了哪些人</h4><p>{characters.length} 个角色 · 主角组：{leads.join('、') || '未指定'}</p>{records(adaptation.merge).length ? <ul>{records(adaptation.merge).map((item, index) => <li key={index}><b>{item.what}</b><p>{item.why}</p></li>)}</ul> : <p>没有记录合并。</p>}{adaptation.mergeNote && <p className="outline-decision-note">{adaptation.mergeNote}</p>}</article>
        <article><h4>大爆点落在第几集</h4>{majorBeats.length ? <ul>{majorBeats.map((beat, index) => <li key={beat.id || index}><b>第 {beat.episode} 集 · {beat.type}</b><p>{beat.payoff || beat.setup || '—'}</p></li>)}</ul> : <p>没有标记大爆点。</p>}</article>
      </div>
    </section>

    <OutlineMatrix outline={normalized} assets={assets} total={total} />

    <section className="outline-section" aria-labelledby="outline-assets-heading">
      <SectionHeading id="outline-assets-heading" number="06" title="资产量折算" />
      <div className="drama-table"><table>
        <thead><tr><th scope="col">资产类型</th><th scope="col">数量</th><th scope="col">清单</th><th scope="col">制作要求</th></tr></thead>
        <tbody>
          {assets.castPlan.map((plan: Data) => <tr key={plan.tier}><th scope="row">{plan.label}</th><td>{plan.count}</td><td>{plan.names.join('、') || '—'}</td><td>{tierAssetSpecs[plan.tier] || plan.spec}</td></tr>)}
          <tr><th scope="row">场景环境</th><td>{primaryScenes.length}{onceScenes.length ? ` + ${onceScenes.length}` : ''}</td><td>{primaryScenes.map((scene: Data) => scene.name).concat(onceScenes.length ? [`复用或复合：${onceScenes.map((scene: Data) => scene.name).join('、')}`] : []).join('、') || '—'}</td><td>主场景建立环境参考；一次性场景优先复用或合并。</td></tr>
          {!!assets.props.length && <tr><th scope="row">叙事道具</th><td>{assets.props.length}</td><td>{assets.props.map((prop: Data) => prop.name).join('、')}</td><td>跨集道具保持外观与状态连续。</td></tr>}
          <tr><th scope="row">生成风险</th><td>{riskCount} 次分集标注</td><td>{riskCount ? <a href="#outline-risk-details" onClick={() => setRiskDetailsOpen(true)}>查看风险明细</a> : '暂无风险标注'}</td><td>按风险明细提前检查生成难点。</td></tr>
        </tbody>
      </table></div>
    </section>

    <section className="outline-section" aria-labelledby="outline-characters-heading">
      <SectionHeading id="outline-characters-heading" number="07" title="人物表" note={`${characters.length} 位角色`} />
      {!characters.length ? <p className="muted">暂无角色数据。</p> : <div className="drama-table"><table>
        <thead><tr><th scope="col">编号</th><th scope="col">人物</th><th scope="col">分档</th><th scope="col">人物定位</th><th scope="col">人物弧光</th><th scope="col">来源</th></tr></thead>
        <tbody>{characters.map((character, index) => <tr key={character.id || index}>
          <td>{character.id || '—'}</td><td>{character.name || '未命名'}</td><td>{tierLabels[character.tier] || character.tier || '—'}</td>
          <td>{character.role || '—'}</td><td>{character.arc || '—'}</td><td>{Array.isArray(character.from) ? character.from.join('；') : '—'}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>

    <section className="outline-section" aria-labelledby="outline-adaptation-heading">
      <SectionHeading id="outline-adaptation-heading" number="08" title="改编说明" />
      {adaptation.core && <p className="outline-core">{adaptation.core}</p>}
      {records(adaptation.keep).length > 0 && <><h4 className="outline-subheading">保留</h4><div className="drama-table"><table><thead><tr><th scope="col">内容</th><th scope="col">原因</th><th scope="col">原文依据</th></tr></thead><tbody>{records(adaptation.keep).map((item, index) => <tr key={index}><td>{item.what || '—'}</td><td>{item.why || '—'}</td><td>{item.evidence || '—'}</td></tr>)}</tbody></table></div></>}
      {records(adaptation.cut).length > 0 && <><h4 className="outline-subheading">砍掉</h4><div className="drama-table"><table><thead><tr><th scope="col">内容</th><th scope="col">原因</th></tr></thead><tbody>{records(adaptation.cut).map((item, index) => <tr key={index}><td>{item.what || '—'}</td><td>{item.why || '—'}</td></tr>)}</tbody></table></div></>}
      {records(adaptation.merge).length > 0 && <><h4 className="outline-subheading">合并</h4><div className="drama-table"><table><thead><tr><th scope="col">内容</th><th scope="col">原因</th></tr></thead><tbody>{records(adaptation.merge).map((item, index) => <tr key={index}><td>{item.what || '—'}</td><td>{item.why || '—'}</td></tr>)}</tbody></table></div></>}
      {records(adaptation.risks).length > 0 && <><h4 className="outline-subheading">风险与对策</h4><div className="drama-table"><table><thead><tr><th scope="col">风险</th><th scope="col">对策</th></tr></thead><tbody>{records(adaptation.risks).map((item, index) => <tr key={index}><td>{item.what || '—'}</td><td>{item.plan || '—'}</td></tr>)}</tbody></table></div></>}
    </section>

    <section className="outline-section" aria-labelledby="outline-gates-heading">
      <SectionHeading id="outline-gates-heading" number="09" title="质量门" />
      <ul className="outline-gates">{gates.map((gate: Data) => <li className={gate.ok == null ? '' : gate.ok ? 'is-pass' : 'is-fail'} key={gate.id}>
        <span className="outline-gate-mark" aria-hidden="true">{gate.ok == null ? '—' : gate.ok ? '✓' : '✗'}</span><span>{gate.label}{gate.detail && <small>{gate.detail}</small>}</span>
      </li>)}</ul>
      <p className={failed.length ? 'outline-gate-summary is-fail' : 'outline-gate-summary'} role={failed.length ? 'alert' : 'status'}>{failed.length ? `${failed.length} 项未通过` : pending.length ? `${pending.length} 项待大模型语义评审` : '全部通过'}</p>
    </section>

  </article>;
}

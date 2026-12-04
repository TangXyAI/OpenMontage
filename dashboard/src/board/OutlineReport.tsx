import { Button } from '../components/ui/button';
import {
  DEFAULT_THRESHOLDS,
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
  const beatEpisodes = [...new Set(beats.map((beat) => Number(beat.episode)).filter(Number.isInteger))].sort((a, b) => a - b);
  const gaps = beatEpisodes.slice(1).flatMap((episode, index) => {
    const previous = beatEpisodes[index];
    const empty = episode - previous - 1;
    return empty > 0 ? [{ previous, episode, empty, overLimit: episode - previous > maxBeatGap }] : [];
  });
  const rowCount = Math.ceil(total / 20);

  return <section className="outline-section" aria-labelledby="outline-rhythm-heading">
    <SectionHeading id="outline-rhythm-heading" number="01" title="爽点节奏" note={`${beats.length} 个情节点 · 每行最多 20 集`} />
    {!beats.length || !total ? <p className="muted">暂无爽点数据。</p> : <>
      <div className="outline-rhythm-legend"><span><i className="is-major"/>大爆点</span><span><i/>常规爽点</span></div>
      <div className="outline-rhythm" role="img" aria-label="爽点节奏时间轴">
        {Array.from({ length: rowCount }, (_, row) => {
          const first = row * 20 + 1;
          const count = Math.min(20, total - row * 20);
          return <div className="outline-timeline-row" key={row} style={{ gridTemplateColumns: `repeat(${count}, minmax(34px, 1fr))` }}>
            {Array.from({ length: count }, (_, index) => {
              const episode = first + index;
              const episodeBeats = beats.filter((beat) => beat.episode === episode);
              return <div className={`outline-timeline-step ${episodeBeats.length ? 'has-beat' : ''}`} key={episode}>
                <span className="outline-timeline-episode">{episode}</span>
                <span className="outline-timeline-markers">{episodeBeats.map((beat, beatIndex) => <i
                  className={(beat.weight ?? 'minor') === 'major' ? 'is-major' : ''}
                  key={`${beat.id || beat.type || 'beat'}:${beatIndex}`}
                  title={`${beat.id || ''} · ${beat.type || '爽点'} · ${beat.setup || ''} → ${beat.payoff || ''}`}
                />)}</span>
                <span className="outline-timeline-types">{episodeBeats.map((beat) => beat.type).filter(Boolean).join(' / ')}</span>
              </div>;
            })}
          </div>;
        })}
      </div>
      <p className="outline-note">按情节点顺序排列，间距不代表具体时间。</p>
      {!!gaps.length && <div className="outline-gap-list" aria-label="爽点空档">
        {gaps.map((gap) => <span className={gap.overLimit ? 'is-over-limit' : ''} key={`${gap.previous}-${gap.episode}`}>
          第 {gap.previous}–{gap.episode} 集之间空 {gap.empty} 集
        </span>)}
      </div>}
      <details className="outline-details">
        <summary>查看爽点表</summary>
        <div className="drama-table"><table>
          <thead><tr><th scope="col">编号</th><th scope="col">类型</th><th scope="col">分级</th><th scope="col">集数</th><th scope="col">铺垫</th><th scope="col">兑现</th></tr></thead>
          <tbody>{beats.map((beat, index) => <tr key={`${beat.id || 'beat'}:${index}`}>
            <td>{beat.id || '—'}</td><td>{beat.type || '—'}</td><td>{(beat.weight ?? 'minor') === 'major' ? '大爆点' : '常规'}</td>
            <td>第 {beat.episode ?? '—'} 集</td><td>{beat.setup || '—'}</td><td>{beat.payoff || '—'}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
    </>}
  </section>;
}

function OutlineMatrix({ outline, assets, total }: { outline: Data; assets: Data; total: number }) {
  const episodes = records(outline.episodes);
  const groups = [
    { title: '人物', rows: assets.characters.map((item: Data) => ({ name: item.name, kind: tierLabels[item.tier] || item.tier || '角色', episodes: item.episodes, uses: item.uses })) },
    { title: '场景', rows: assets.scenes.map((item: Data) => ({ name: item.name, kind: item.primary ? '主场景' : '一次性场景', episodes: item.episodes, uses: item.uses })) },
    { title: '道具', rows: assets.props.map((item: Data) => ({ name: item.name, kind: '叙事道具', episodes: item.episodes, uses: item.uses })) },
  ].filter((group) => group.rows.length);

  return <section className="outline-section" aria-labelledby="outline-matrix-heading">
    <SectionHeading id="outline-matrix-heading" number="05" title="每集调度矩阵" note="标记人物、场景与叙事道具的出场集数" />
    {!groups.length ? <p className="muted">暂无可用的调度数据。</p> : <div className="drama-table outline-matrix-wrap"><table>
      <thead><tr><th scope="col">项目</th><th scope="col">分档</th>{Array.from({ length: total }, (_, index) => <th scope="col" key={index}>E{String(index + 1).padStart(2, '0')}</th>)}<th scope="col">集数</th></tr></thead>
      {groups.map((group) => <tbody key={group.title}>
        <tr className="outline-matrix-group"><th colSpan={total + 3} scope="colgroup">{group.title}</th></tr>
        {group.rows.map((row: Data, index: number) => <tr key={`${row.name}:${index}`}>
          <th scope="row">{row.name || '未命名'}</th><td>{row.kind}</td>
          {Array.from({ length: total }, (_, epIndex) => <td className="outline-matrix-cell" key={epIndex}>{row.episodes.includes(epIndex + 1) ? '●' : '—'}</td>)}
          <td>{row.uses}</td>
        </tr>)}
      </tbody>)}
      {episodes.length === 0 && <tbody><tr><td colSpan={total + 3}>暂无分集数据</td></tr></tbody>}
    </table></div>}
  </section>;
}

export function OutlineReport({ value }: { value: Data }) {
  const outline = value || {};
  const params = outline.params || {};
  const adaptation = outline.adaptation || {};
  const characters = records(outline.characters);
  const scenes = records(outline.scenes);
  const props = records(outline.props);
  const beats = records(outline.beats);
  const episodes = records(outline.episodes);
  const total = Math.max(0, Number(params.episodes) || episodes.length);
  const normalized = { ...outline, params: { ...params, episodes: total }, characters, scenes, props, beats, episodes };
  const assets = computeAssets(normalized);
  const gates = gateReport(normalized);
  const failed = gates.filter((gate: Data) => !gate.ok);
  const beatEpisodes = [...new Set(beats.map((beat) => Number(beat.episode)).filter(Number.isInteger))].sort((a, b) => a - b);
  const maxGap = Math.max(0, ...beatEpisodes.slice(1).map((episode, index) => episode - beatEpisodes[index]));
  const majorBeats = beats.filter((beat) => (beat.weight ?? 'minor') === 'major').sort((a, b) => a.episode - b.episode);
  const tierCounts = Object.fromEntries(assets.castPlan.map((plan: Data) => [plan.tier, plan.count]));
  const primaryScenes = assets.scenes.filter((scene: Data) => scene.primary);
  const onceScenes = assets.scenes.filter((scene: Data) => !scene.primary);
  const risks = Object.entries(assets.warnings) as [string, number[]][];
  const riskCount = risks.reduce((sum, [, usedIn]) => sum + usedIn.length, 0);
  const leads = characters.filter((character) => character.tier === 'lead').map((character) => character.name);
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene.name]));
  const characterById = new Map(characters.map((character) => [character.id, character.name]));
  const passed = gates.length - failed.length;

  return <article className="artifact drama-report outline-report" data-artifact="short_drama_outline">
    <header className="outline-report-header">
      <div><span className="section-kicker">短剧改编大纲</span><h2>{outline.source || '改编大纲'}</h2>
        <p>{params.episodes ?? episodes.length} 集 × {params.minutesPerEpisode ?? '—'} 分钟 · {params.genre || '题材待定'} · {params.adaptMode || '改编方式待定'}改编</p>
      </div>
      <div className="outline-report-actions">
        <span className={`outline-gate-pill ${failed.length ? 'is-fail' : 'is-pass'}`} role="status">{failed.length ? '✗' : '✓'} 质量门 {passed} / {gates.length}</span>
        <Button variant="outline" onClick={() => downloadOutline(outline.source, outline)}>导出 JSON</Button>
      </div>
    </header>

    <div className="outline-kpi-grid">
      <article className="outline-kpi is-featured"><span>集数与总时长</span><b>{total} <small>集</small></b><p>{total * (Number(params.minutesPerEpisode) || 0)} 分钟</p></article>
      <article className="outline-kpi"><span>爽点</span><b>{beats.length}</b><p>{majorBeats.length} 个大爆点 · 最大间隔 {maxGap} 集</p></article>
      <article className="outline-kpi"><span>人物</span><b>{characters.length}</b><p>主角 {tierCounts.lead || 0} · 配角 {tierCounts.support || 0} · 功能角色 {tierCounts.functional || 0}</p></article>
      <article className="outline-kpi"><span>场景</span><b>{primaryScenes.length}{onceScenes.length ? <small> + {onceScenes.length}</small> : null}</b><p>{onceScenes.length} 个一次性场景</p></article>
      <article className="outline-kpi"><span>生成风险</span><b>{riskCount}</b><p>{riskCount ? risks.map(([name, usedIn]) => `${name} ×${usedIn.length}`).join(' · ') : '暂无风险标注'}</p></article>
      <article className="outline-kpi"><span>改编方式</span><b className="outline-kpi-mode">{params.adaptMode || '—'}</b><p>砍线 {records(adaptation.cut).length} · 合并 {records(adaptation.merge).length}</p></article>
    </div>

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
            <p>出现集数：{fmtEpisodes(scene.episodes)} · {scene.uses} 集</p>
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
          <tr><th scope="row">生成风险</th><td>{riskCount}</td><td>{riskCount ? risks.map(([name, usedIn]) => `${name}：${fmtEpisodes(usedIn)}`).join('；') : '暂无风险标注'}</td><td>按预警清单提前检查人群、雨戏及高难度镜头。</td></tr>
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
      <ul className="outline-gates">{gates.map((gate: Data) => <li className={gate.ok ? 'is-pass' : 'is-fail'} key={gate.id}>
        <span className="outline-gate-mark" aria-hidden="true">{gate.ok ? '✓' : '✗'}</span><span>{gate.label}{gate.detail && <small>{gate.detail}</small>}</span>
      </li>)}</ul>
      <p className={failed.length ? 'outline-gate-summary is-fail' : 'outline-gate-summary'} role={failed.length ? 'alert' : 'status'}>{failed.length ? `${failed.length} 项未通过` : '全部通过'}</p>
    </section>

    <details className="outline-details"><summary>查看完整数据</summary><pre>{JSON.stringify(outline, null, 2)}</pre></details>
  </article>;
}

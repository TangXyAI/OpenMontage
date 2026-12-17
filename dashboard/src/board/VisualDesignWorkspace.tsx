import { useEffect, useMemo, useRef, useState } from 'react';
import { mediaURL } from '../lib/api';
import { buildVisualDesignModel } from './visual-design-model.mjs';
import { AssetInspector } from './VisualDesignAssetInspector';
import { VisualDesignReportDrawer, reportKinds, type VisualDesignReportKind } from './VisualDesignReportDrawer';
import { ShortDramaReport } from './ShortDramaReports';
import { Staging } from './Staging';
import { CameraPlan } from './CameraPlan';
import { ShotDemandReview } from './ShotDemandReview';
import { Resources } from './Resources';
import {
  ShotInspector,
  type SelectedAsset,
  type VisualDesignCharacter,
  type VisualDesignScene,
  type VisualDesignShot,
  type VisualDesignView,
} from './VisualDesignInspector';
import './visual-design.css';

type Data = Record<string, any>;

interface VisualDesignSegment {
  id: string;
  shotIds: string[];
  ambientMotion: string | null;
  narrativeSegment: { id: string | null; summary: string | null } | null;
}

interface VisualDesignEpisode {
  ep: number;
  segments: VisualDesignSegment[];
}

interface VisualDesignCoverage {
  shots: number;
  segments: number;
  views: number;
  unbound: number;
  unapprovedViews: number;
  orphanViews: number;
  unapprovedCharacters: number;
  inventoryMismatches: number;
}

interface VisualDesignModel {
  legacy: boolean;
  episodes: VisualDesignEpisode[];
  shots: VisualDesignShot[];
  views: VisualDesignView[];
  characters: VisualDesignCharacter[];
  scenes: VisualDesignScene[];
  coverage: VisualDesignCoverage;
  diagnostics: Array<{ code: string; message: string }>;
}

interface VisualDesignWorkspaceProps {
  s: Data;
  stage: Data;
  projectId: string;
}

type GapFilter = 'unbound' | 'unapproved_view' | 'unapproved_character' | 'orphan_view';

const GAP_FILTER_LABELS: Record<GapFilter, string> = {
  unbound: '未绑定机位',
  unapproved_view: '视图待批准',
  unapproved_character: '未批准人物包',
  orphan_view: '孤立视图',
};

const ANCHOR_VIEW_PATTERN = /^S\d{2}-V1$/;

const pad2 = (value: number) => String(value).padStart(2, '0');

function isUnbound(shot: VisualDesignShot) {
  return shot.gaps.some(gap => gap.code === 'unbound_view');
}

function isAnchorView(view: VisualDesignView) {
  return view.role === 'establishing' || ANCHOR_VIEW_PATTERN.test(view.id);
}

function orphanViewsOf(model: VisualDesignModel): VisualDesignView[] {
  return model.views.filter(view => view.approved && !isAnchorView(view) && view.usedByShotIds.length === 0);
}

/**
 * A filter maps to the gap the model records on each shot. Orphan views are
 * view-level findings, so they never match a shot; the canvas renders their
 * ids in an explicit empty state instead.
 */
function shotMatchesFilter(shot: VisualDesignShot, filter: GapFilter): boolean {
  if (filter === 'unbound') return shot.gaps.some(gap => gap.code === 'unbound_view');
  if (filter === 'unapproved_view') return shot.gaps.some(gap => gap.code === 'unapproved_view');
  if (filter === 'unapproved_character') return shot.gaps.some(gap => gap.code === 'character_pack');
  return false;
}

function hasUnapprovedView(shot: VisualDesignShot) {
  return shot.gaps.some(gap => gap.code === 'unapproved_view');
}

/**
 * A placeholder view exists in the model but has neither a status nor an
 * asset, so the card says “无视图资产” instead of implying a pending image.
 */
function isPlaceholderView(view: VisualDesignView | null) {
  return !view || (!view.status && !view.path);
}

function filteredShotsFor(shots: VisualDesignShot[], filter: GapFilter | null): VisualDesignShot[] {
  if (!filter) return shots;
  return shots.filter(shot => shotMatchesFilter(shot, filter));
}

function demandGapCount(demand: unknown): number | null {
  if (!demand || typeof demand !== 'object') return null;
  const missing = (demand as Data).missing;
  return Array.isArray(missing) ? missing.length : null;
}

function CoverageStrip({ coverage, demandCount, gapFilter, legacy, diagnostic, onFilter }: {
  coverage: VisualDesignCoverage;
  demandCount: number | null;
  gapFilter: GapFilter | null;
  legacy: boolean;
  diagnostic: string | null;
  onFilter: (filter: GapFilter) => void;
}) {
  return <section className="vd-coverage" aria-label="覆盖带">
    <p className="vd-coverage-summary">镜头 <b>{coverage.shots}</b> · <b>{coverage.segments}</b> 段落 · <b>{coverage.views}</b> 视图</p>
    {legacy ? <p className="vd-legacy">旧分镜：使用锚图</p> : null}
    <div className="vd-coverage-buttons" role="group" aria-label="覆盖筛选">
      <button type="button" className={`vd-coverage-button${gapFilter === 'unbound' ? ' is-active' : ''}`} aria-label="筛选：未绑定机位" aria-pressed={gapFilter === 'unbound'} onClick={() => onFilter('unbound')}><b>{coverage.unbound}</b><span>未绑定机位</span></button>
      <button type="button" className={`vd-coverage-button${gapFilter === 'unapproved_view' ? ' is-active' : ''}`} aria-label="筛选：视图待批准" aria-pressed={gapFilter === 'unapproved_view'} onClick={() => onFilter('unapproved_view')}><b>{coverage.unapprovedViews}</b><span>视图待批准</span></button>
      <button type="button" className={`vd-coverage-button${gapFilter === 'unapproved_character' ? ' is-active' : ''}`} aria-label="筛选：未批准人物包" aria-pressed={gapFilter === 'unapproved_character'} onClick={() => onFilter('unapproved_character')}><b>{coverage.unapprovedCharacters}</b><span>未批准人物包</span></button>
      <button type="button" className={`vd-coverage-button${gapFilter === 'orphan_view' ? ' is-active' : ''}`} aria-label="筛选：孤立视图" aria-pressed={gapFilter === 'orphan_view'} onClick={() => onFilter('orphan_view')}><b>{coverage.orphanViews}</b><span>孤立视图</span></button>
    </div>
    {diagnostic ? <p className="vd-diagnostic">{diagnostic}</p> : null}
    {demandCount !== null && <p className="vd-demand">缺口清单 {demandCount} 项</p>}
  </section>;
}

function ShotCard({ shot, characters, projectId, selected, onSelect }: {
  shot: VisualDesignShot;
  characters: VisualDesignCharacter[];
  projectId: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const unbound = isUnbound(shot);
  const unapproved = !unbound && hasUnapprovedView(shot);
  const view = shot.view;
  const gap = unbound ? 'unbound' : unapproved ? 'unapproved' : undefined;
  const warning = unbound
    ? '未绑定机位视图'
    : unapproved
      ? (isPlaceholderView(view) ? '无视图资产' : '视图未批准')
      : null;
  const cast = shot.characterIds.map(id => ({ id, name: characters.find(character => character.id === id)?.name ?? id }));
  return <button type="button" className="vd-shot-card" aria-current={selected ? 'true' : undefined} data-gap={gap} onClick={onSelect}>
    <span className="vd-shot-thumb">{view?.path
      ? <img src={mediaURL(projectId, view.path)} alt="" width={160} height={90} loading="lazy"/>
      : <span className="vd-shot-placeholder">暂无视图</span>}</span>
    <span className="vd-shot-body">
      <span className="vd-shot-head">
        <span className="vd-shot-number">镜头 {pad2(shot.index)}</span>
        <span className="vd-shot-duration">{shot.seconds != null ? `${shot.seconds}s` : '时长未定'}</span>
      </span>
      <span className="vd-shot-tags">
        {shot.sizeDetail ?? shot.size ? <span>{shot.sizeDetail ?? shot.size}</span> : null}
        {shot.camera ? <span>{shot.camera}</span> : null}
      </span>
      {cast.length
        ? <span className="vd-shot-cast">{cast.map(character => <span key={character.id}>{character.name}</span>)}</span>
        : null}
      {warning ? <span className="vd-shot-warning">{warning}</span> : null}
      {view && !unbound
        ? <span className="vd-shot-view"><span>{view.id}</span>{view.role ? <span>{view.role}</span> : null}</span>
        : null}
      {shot.frame ? <span className="vd-shot-frame">{shot.frame}</span> : null}
    </span>
  </button>;
}

function CanvasEmpty({ filter, orphans }: { filter: GapFilter | null; orphans: VisualDesignView[] }) {
  if (filter === 'orphan_view') {
    return <div className="vd-canvas-empty">
      {orphans.length
        ? <>
            <p>以下孤立视图没有被任何镜头引用：</p>
            <p className="vd-orphan-list">{orphans.map(view => <span className="vd-orphan-id" key={view.id}>{view.id}</span>)}</p>
            <p>给这些视图绑定镜头或删除它们，即可消除孤立视图。</p>
          </>
        : <p>没有孤立视图。</p>}
    </div>;
  }
  return <div className="vd-canvas-empty">{filter ? '没有符合筛选的镜头。' : '暂无可展示的镜头。'}</div>;
}

function ShotCanvas({ model, shots, filter, orphanViews, projectId, selectedShotId, onSelectShot, episode, onSelectEpisode }: {
  model: VisualDesignModel;
  shots: VisualDesignShot[];
  filter: GapFilter | null;
  orphanViews: VisualDesignView[];
  projectId: string;
  selectedShotId: string | null;
  onSelectShot: (id: string) => void;
  episode: VisualDesignEpisode | null;
  onSelectEpisode: (ep: number) => void;
}) {
  const shotsById = useMemo(() => new Map(shots.map(shot => [shot.id, shot])), [shots]);
  const visibleEpisodeShots = (item: VisualDesignEpisode) =>
    item.segments.some(segment => segment.shotIds.some(id => shotsById.has(id)));
  const visibleShotCount = episode
    ? episode.segments.reduce((total, segment) => total + segment.shotIds.filter(id => shotsById.has(id)).length, 0)
    : 0;
  return <section className="vd-canvas" aria-label="镜头画布">
    {model.episodes.length > 1 && <div className="vd-episode-selector" role="group" aria-label="选择集数">
      {model.episodes.map(item => <button type="button" key={item.ep} className={`vd-episode-button${item.ep === episode?.ep ? ' is-active' : ''}`} aria-pressed={item.ep === episode?.ep} disabled={filter !== null && !visibleEpisodeShots(item)} onClick={() => onSelectEpisode(item.ep)}>第 {item.ep} 集</button>)}
    </div>}
    {filter && <p className="vd-filter-note" role="status">当前筛选：{GAP_FILTER_LABELS[filter]} · {shots.length} 个镜头</p>}
    {!shots.length
      ? <CanvasEmpty filter={filter} orphans={orphanViews}/>
      : episode ? <div className="vd-episode">
          <header className="vd-episode-head">
            <span className="vd-caption">EPISODE</span>
            <h2>第 {episode.ep} 集</h2>
            <span className="vd-episode-count">{visibleShotCount} 个镜头 · {episode.segments.filter(segment => segment.shotIds.some(id => shotsById.has(id))).length} 段落</span>
          </header>
          {episode.segments.map(segment => {
            const segmentShots = segment.shotIds.map(id => shotsById.get(id)).filter((shot): shot is VisualDesignShot => Boolean(shot));
            if (!segmentShots.length) return null;
            return <section className="vd-segment" key={segment.id} aria-label={`段落 ${segment.id}`}>
              <header className="vd-segment-head">
                <span className="vd-caption">SEQUENCE</span>
                <span className="vd-segment-id">{segment.id}</span>
                {segment.narrativeSegment?.summary && <p>{segment.narrativeSegment.summary}</p>}
                {segment.ambientMotion
                  ? <details className="vd-segment-motion">
                      <summary><span className="vd-caption">环境动态</span> {segment.ambientMotion}</summary>
                      <p>{segment.ambientMotion}</p>
                    </details>
                  : null}
                <small>{segmentShots.length} 镜头</small>
              </header>
              <div className="vd-shot-grid">
                {segmentShots.map(shot => <ShotCard key={shot.id} shot={shot} characters={model.characters} projectId={projectId} selected={shot.id === selectedShotId} onSelect={() => onSelectShot(shot.id)}/>)}
              </div>
            </section>;
          })}
        </div>
      : <CanvasEmpty filter={filter} orphans={orphanViews}/>}
  </section>;
}

export function VisualDesignWorkspace({ s, stage, projectId }: VisualDesignWorkspaceProps) {
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<SelectedAsset>(null);
  const [gapFilter, setGapFilter] = useState<GapFilter | null>(null);
  const [report, setReport] = useState<VisualDesignReportKind | null>(null);
  const [shotReportId, setShotReportId] = useState<string | null>(null);
  const [cameraReportId, setCameraReportId] = useState<string | null>(null);
  const [episodeNumber, setEpisodeNumber] = useState<number | null>(null);
  const reportTrigger = useRef<HTMLElement | null>(null);
  const inspectorHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const stageArtifacts = stage?.artifacts ?? {};
  const projectArtifacts = s?.artifacts ?? {};
  const stagingDraft = stage?.review_artifacts?.staging_draft;
  const hasStagingDraft = Array.isArray(stagingDraft?.locations) && Array.isArray(stagingDraft?.scenes) && stagingDraft.scenes.length > 0;
  const cameraReports:Data[] = (s.resources?.items || []).filter((item:Data)=>item.kind==='camera_plan' && item.stage===stage?.name && Array.isArray(item.details?.scenarios));
  const cameraReport = cameraReports.find((item:Data)=>item.id===cameraReportId) ?? cameraReports[0];
  const cameraPlanDraft = cameraReport?.details;
  const hasCameraPlanDraft = Array.isArray(cameraPlanDraft?.scenarios) && cameraPlanDraft.scenarios.length > 0;
  const shotReports:Data[] = (s.resources?.items || []).filter((item:Data)=>item.kind==='shot_review' && item.stage===stage?.name && Array.isArray(item.details?.shots));
  const shotReport = shotReports.find((item:Data)=>item.id===shotReportId) ?? shotReports[0];
  const shotDemandReview = shotReport?.details;
  const hasShotDemandReview = Array.isArray(shotDemandReview?.shots) && shotDemandReview.shots.length > 0;
  const storyboardDraft = stage?.review_artifacts?.storyboard_draft;
  const useStoryboardDraft = !stageArtifacts.short_drama_storyboard && Array.isArray(storyboardDraft?.episodes) && storyboardDraft.episodes.length > 0;
  const availableReports = useMemo(
    () => new Set(reportKinds.filter(kind => Boolean(stageArtifacts[kind] ?? projectArtifacts[kind]))),
    [stageArtifacts, projectArtifacts],
  );
  const model = useMemo(() => buildVisualDesignModel({
    storyboard: useStoryboardDraft ? storyboardDraft : stageArtifacts.short_drama_storyboard,
    referenceAssets: stageArtifacts.short_drama_reference_assets,
    characters: stageArtifacts.short_drama_characters,
    art: stageArtifacts.short_drama_art,
    staging: stageArtifacts.short_drama_staging ?? (useStoryboardDraft ? stagingDraft : undefined),
    shotOutline: projectArtifacts.short_drama_shot_outline,
    outline: projectArtifacts.short_drama_outline,
    proposal: projectArtifacts.proposal_packet,
  }) as VisualDesignModel, [stageArtifacts, projectArtifacts, useStoryboardDraft, storyboardDraft, stagingDraft]);

  const filteredShots = useMemo(() => filteredShotsFor(model.shots, gapFilter), [model.shots, gapFilter]);
  const filteredShotIds = useMemo(() => new Set(filteredShots.map(shot => shot.id)), [filteredShots]);
  const orphanViews = useMemo(() => orphanViewsOf(model), [model.views]);
  const baseEpisode = model.episodes.find(item => item.ep === episodeNumber) ?? model.episodes[0] ?? null;
  const episodeHasShots = (item: VisualDesignEpisode) =>
    item.segments.some(segment => segment.shotIds.some(id => filteredShotIds.has(id)));
  // A filter may empty the chosen episode; follow the results into the first
  // episode that still has matches instead of drawing an empty canvas.
  const episode = baseEpisode && episodeHasShots(baseEpisode)
    ? baseEpisode
    : model.episodes.find(episodeHasShots) ?? baseEpisode;
  const selectedShot = filteredShots.find(shot => shot.id === selectedShotId) ?? null;
  const coverage = model.coverage;
  const strategyDiagnostic = model.diagnostics.find(item => item.code === 'unknown_character_reference_strategy')?.message ?? null;

  // Selecting a shot is the single entry point for shot context: it also puts
  // the canvas on that shot's episode and leaves asset mode. This keeps the
  // inspector, used-by links and the episode selector from disagreeing.
  const selectShot = (id: string) => {
    const target = model.shots.find(shot => shot.id === id) ?? null;
    setSelectedShotId(id);
    if (target) setEpisodeNumber(target.episode);
    setSelectedAsset(null);
    setReport(null);
    // A shot reached from asset mode (used-by) may be hidden by the active
    // filter; clearing it keeps the selection and the inspector in sync.
    if (gapFilter && !filteredShotIds.has(id)) setGapFilter(null);
  };
  // Changing episodes starts at that episode's first visible shot (or clears
  // the selection) and always leaves asset mode.
  const selectEpisode = (ep: number) => {
    setEpisodeNumber(ep);
    setSelectedAsset(null);
    const first = filteredShots.find(shot => shot.episode === ep) ?? null;
    setSelectedShotId(first?.id ?? null);
  };
  // Applying or clearing a filter keeps the selection valid: keep a visible
  // selection, otherwise fall back to the first visible shot (or no shot at
  // all). Asset mode is dropped so the inspector never references a hidden shot.
  const toggleFilter = (filter: GapFilter) => {
    const next = gapFilter === filter ? null : filter;
    setGapFilter(next);
    const visible = filteredShotsFor(model.shots, next);
    if (selectedShotId === null) return;
    if (visible.some(shot => shot.id === selectedShotId)) return;
    const fallback = visible[0] ?? null;
    setSelectedShotId(fallback?.id ?? null);
    if (fallback) setEpisodeNumber(fallback.episode);
    setSelectedAsset(null);
  };
  // Switching panels unmounts the previous inspector, which drops focus to the
  // body. Move it to the new panel's heading so keyboard users stay oriented.
  useEffect(() => {
    if (!selectedShot && !selectedAsset) return;
    inspectorHeadingRef.current?.focus();
  }, [selectedAsset, selectedShotId]);
  const openReport = (kind: VisualDesignReportKind, trigger?: HTMLElement | null) => {
    const active = document.activeElement;
    reportTrigger.current = trigger ?? (active instanceof HTMLElement ? active : null);
    setReport(kind);
  };
  const closeReport = () => setReport(null);
  const restoreReportFocus = () => reportTrigger.current?.focus();
  const reportValue = report === 'staging_draft' ? (hasStagingDraft ? stagingDraft : null) : report === 'camera_plan_draft' ? (hasCameraPlanDraft ? cameraPlanDraft : null) : report === 'shot_demand_review' ? (hasShotDemandReview ? shotDemandReview : null) : report ? stageArtifacts[report] ?? projectArtifacts[report] : null;

  return <div className="vd-workspace">
    <p className="vd-sr-only" role="status" aria-live="polite">
      {selectedShot
        ? `已选择镜头 ${pad2(selectedShot.index)}${selectedShot.view ? `，机位 ${selectedShot.view.id}` : ''}`
        : '未选择镜头'}
    </p>
    {hasStagingDraft && <section className="vd-staging-draft" aria-label="局部站位草稿">
      <div><b>站位草稿</b><span>局部草稿 · {stagingDraft.scenes.length} 场 · 待审阅</span></div>
      <button type="button" onClick={event=>openReport('staging_draft',event.currentTarget)}>打开站位草稿</button>
    </section>}
    {cameraReports.map((item:Data)=><section key={item.id} className="vd-staging-draft" aria-label={item.title}><div><b>{item.title}</b><span>{item.details?.status || '工作检查 · 待审阅'}</span></div><button type="button" onClick={event=>{setCameraReportId(item.id);openReport('camera_plan_draft',event.currentTarget);}}>打开机位图</button></section>)}
    {shotReports.map((item:Data)=><section key={item.id} className="vd-staging-draft" aria-label={item.title}><div><b>{item.title}</b><span>{item.details?.status || '工作检查 · 待审阅'}</span></div><button type="button" onClick={event=>{setShotReportId(item.id);openReport('shot_demand_review',event.currentTarget);}}>打开逐镜检查</button></section>)}
    {useStoryboardDraft && <section className="vd-staging-draft-details" aria-label="分镜草稿说明">
      <p className="vd-staging-draft-note" role="status">{typeof storyboardDraft.draft_label === 'string' ? storyboardDraft.draft_label : '分镜工作稿'} · 镜头时长为审阅建议，尚待配音核对；机位、站位和视频生成分段待确认，尚非已校验的正式分镜。</p>
      {typeof storyboardDraft.timing_summary === 'string' && <p className="vd-staging-draft-note">{storyboardDraft.timing_summary}</p>}
      {Array.isArray(storyboardDraft.episode_timing_review?.scenes) && <details><summary>查看整体时长估算</summary><p>{storyboardDraft.episode_timing_review.method}</p><ul>{storyboardDraft.episode_timing_review.scenes.map((item:Data)=><li key={item.scene}><b>第 {item.scene} 场 · {item.title} · {item.seconds} 秒</b>（{item.basis}）{Array.isArray(item.beats) && <ul>{item.beats.map((beat:Data)=><li key={beat.range.join('-')}>节拍 {beat.range.join('–')} · {beat.seconds} 秒：{beat.note}</li>)}</ul>}</li>)}</ul><p>{storyboardDraft.episode_timing_review.scope}</p><p>{storyboardDraft.episode_timing_review.recommendation}</p></details>}
      {Array.isArray(storyboardDraft.view_requirements) && <details><summary>查看需补充的视角（{storyboardDraft.view_requirements.length} 项）</summary><ul>{storyboardDraft.view_requirements.map((view:Data)=><li key={view.name}><b>{view.name}</b> · {view.priority} · {view.status}<p>{view.description}</p></li>)}</ul></details>}
    </section>}
    <CoverageStrip coverage={coverage} demandCount={demandGapCount(stageArtifacts.visual_design_demand)} gapFilter={gapFilter} legacy={model.legacy} diagnostic={strategyDiagnostic} onFilter={toggleFilter}/>
    <div className="vd-layout">
      <ShotCanvas model={model} shots={filteredShots} filter={gapFilter} orphanViews={orphanViews} projectId={projectId} selectedShotId={selectedShotId} onSelectShot={selectShot} episode={episode} onSelectEpisode={selectEpisode}/>
      {selectedAsset
        ? <AssetInspector
            asset={selectedAsset}
            shot={selectedShot}
            shots={model.shots}
            views={model.views}
            characters={model.characters}
            scenes={model.scenes}
            projectId={projectId}
            onBack={() => setSelectedAsset(null)}
            onSelectShot={selectShot}
            onSelectAsset={setSelectedAsset}
            onOpenReport={openReport}
            availableReports={availableReports}
            headingRef={inspectorHeadingRef}
          />
        : <ShotInspector shot={selectedShot} characters={model.characters} scenes={model.scenes} selectedAsset={selectedAsset} onSelectAsset={setSelectedAsset} onOpenReport={openReport} availableReports={availableReports} report={report} headingRef={inspectorHeadingRef} demandReview={hasShotDemandReview && selectedShot ? shotDemandReview.shots.find((item:Data)=>item.shot_id===selectedShot.id) : null}/>}
    </div>
    {selectedShot && <Resources items={(s.resources?.items || []).filter((item:Data)=>item.associations?.shot_id === selectedShot.id)} project={projectId} title="当前镜头资源"/>}
    {selectedAsset && <Resources items={(s.resources?.items || []).filter((item:Data)=>item.associations?.[selectedAsset.kind === 'character' ? 'character_id' : selectedAsset.kind === 'scene' ? 'scene_id' : 'asset_id'] === selectedAsset.id)} project={projectId} title="当前对象资源"/>}
    <VisualDesignReportDrawer open={report !== null} kind={report} title={report==='shot_demand_review' ? shotReport?.title : report==='camera_plan_draft' ? cameraReport?.title : undefined} onClose={closeReport} onRestoreFocus={restoreReportFocus}>
      {report === 'shot_demand_review' && reportValue
        ? <ShotDemandReview value={reportValue} project={projectId} onSelectShot={selectShot} resources={(s.resources?.items || []).filter((item:Data)=>item.id!==shotReport?.id && item.associations?.report_id!=null && item.associations.report_id===shotReport?.associations?.report_id)}/>
        : report === 'camera_plan_draft' && reportValue
        ? <><Resources items={(s.resources?.items || []).filter((item:Data)=>item.id!==cameraReport?.id && item.associations?.report_id!=null && item.associations.report_id===cameraReport?.associations?.report_id)} project={projectId} title="机位相关资料"/><CameraPlan key={cameraReport?.id} value={reportValue} project={projectId}/></>
        : report === 'staging_draft' && reportValue
        ? <><p className="vd-staging-draft-note">局部草稿，仅供检查和调整；不代表完整场面调度已经完成。</p><Staging value={reportValue} project={projectId} storageScope="staging-draft"/></>
        : report && reportValue
        ? <ShortDramaReport
            name={report}
            value={reportValue}
            project={projectId}
            images={s.character_images || {}}
            // Character reviews must use the anchors recorded at this checkpoint,
            // like DramaWorkspace; every other report needs the project artifacts
            // (script, outline) that the checkpoint does not carry.
            context={report === 'short_drama_characters' ? stage?.artifacts : s.artifacts}
            quality={stage?.review_artifacts?.quality_checks}
            approved={stage?.human_approved === true}
          />
        : <p className="vd-drawer-empty">该阶段暂无可用的完整报告。</p>}
    </VisualDesignReportDrawer>
  </div>;
}

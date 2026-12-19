import { useEffect, useMemo, useRef, useState } from 'react';
import { VisualDesignFilmstrip } from './VisualDesignFilmstrip';
import { buildVisualDesignModel } from './visual-design-model.mjs';
import { buildShotAssets } from './shot-assets-model.mjs';
import { collectMaterialDiagnostics, resolveShotMaterials } from './visual-design-materials.mjs';
import { AssetInspector } from './VisualDesignAssetInspector';
import { VisualDesignReportDrawer, reportKinds, type VisualDesignReportKind } from './VisualDesignReportDrawer';
import { ShortDramaReport } from './ShortDramaReports';
import { Staging } from './Staging';
import { CameraPlan } from './CameraPlan';
import { ShotDemandReview } from './ShotDemandReview';
import { Resources } from './Resources';
import {
  ShotInspector,
  ShotInspectorHeader,
  type SelectedAsset,
  type ShotMaterial,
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
  onMaterialDiagnostics?: (items: Array<{id:string;title:string;reason:string}>) => void;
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
  const filters: Array<{key:GapFilter; count:number; label:string}> = [
    {key:'unbound',count:coverage.unbound,label:'未绑定机位'},
    {key:'unapproved_view',count:coverage.unapprovedViews,label:'视图待批准'},
    {key:'unapproved_character',count:coverage.unapprovedCharacters,label:'未批准人物包'},
    {key:'orphan_view',count:coverage.orphanViews,label:'孤立视图'},
  ];
  const button = (item:typeof filters[number]) => <button type="button" key={item.key} className={`vd-coverage-button${gapFilter === item.key ? ' is-active' : ''}`} aria-label={`筛选：${item.label}`} aria-pressed={gapFilter === item.key} onClick={() => onFilter(item.key)}><b>{item.count}</b><span>{item.label}</span></button>;
  const zeroFilters = filters.filter(item => item.count === 0);
  return <section className="vd-coverage" aria-label="覆盖带">
    <p className="vd-coverage-summary">镜头 <b>{coverage.shots}</b> · <b>{coverage.segments}</b> 段落 · <b>{coverage.views}</b> 视图</p>
    {legacy ? <p className="vd-legacy">旧分镜：使用锚图</p> : null}
    <div className="vd-coverage-buttons" role="group" aria-label="覆盖筛选">
      {filters.filter(item => item.count !== 0).map(button)}
      {zeroFilters.length > 0 && <details className="vd-zero-filters"><summary>其他筛选</summary><div>{zeroFilters.map(button)}</div></details>}
    </div>
    {diagnostic ? <p className="vd-diagnostic">{diagnostic}</p> : null}
    {demandCount !== null && <p className="vd-demand">缺口清单 {demandCount} 项</p>}
  </section>;
}

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round((seconds - minutes * 60) * 1000) / 1000;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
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

export function VisualDesignWorkspace({ s, stage, projectId, onMaterialDiagnostics }: VisualDesignWorkspaceProps) {
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<SelectedAsset>(null);
  const [gapFilter, setGapFilter] = useState<GapFilter | null>(null);
  const [report, setReport] = useState<VisualDesignReportKind | null>(null);
  const [shotReportId, setShotReportId] = useState<string | null>(null);
  const [cameraReportId, setCameraReportId] = useState<string | null>(null);
  const [materialTarget, setMaterialTarget] = useState<ShotMaterial | null>(null);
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
  const shotReports:Data[] = (s.resources?.items || []).filter((item:Data)=>item.kind==='shot_review' && item.stage===stage?.name && item.availability!=='unavailable' && item.association_origin?.type!=='conflict' && item.association_origin?.report_conflict!==true && Array.isArray(item.details?.shots) && item.details.shots.length>0);
  const shotReport = shotReportId ? shotReports.find((item:Data)=>item.id===shotReportId) : shotReports[0];
  const shotDemandReview = shotReport?.details;
  const hasShotDemandReview = Array.isArray(shotDemandReview?.shots) && shotDemandReview.shots.length > 0;
  const storyboardDraft = stage?.review_artifacts?.storyboard_draft;
  const useStoryboardDraft = !stageArtifacts.short_drama_storyboard && Array.isArray(storyboardDraft?.episodes) && storyboardDraft.episodes.length > 0;
  const profile = (stageArtifacts.proposal_packet ?? projectArtifacts.proposal_packet)?.metadata?.short_drama?.output_profile;
  const ratioText = profile?.aspect_ratio ?? (useStoryboardDraft ? storyboardDraft : stageArtifacts.short_drama_storyboard)?.aspectRatio;
  const parts = typeof ratioText === 'string' ? ratioText.split(':').map(Number) : [];
  const validRatio = parts.length === 2 && parts.every(value => Number.isFinite(value) && value > 0);
  const validDimensions = Number.isFinite(profile?.width) && profile.width > 0 && Number.isFinite(profile?.height) && profile.height > 0;
  const aspectRatio = validRatio ? parts[0] / parts[1] : validDimensions ? profile.width / profile.height : 16 / 9;
  const aspectLabel = validRatio ? `${parts[0]}:${parts[1]}` : validDimensions ? `${profile.width}:${profile.height}` : '画幅未指定 · 默认 16:9';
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
  const sceneTitles: Record<number, string> = {};
  const scriptEpisodes = projectArtifacts.short_drama_script?.episodes;
  const scriptEpisode = Array.isArray(scriptEpisodes) ? scriptEpisodes.find((item:Data) => item?.ep === episode?.ep) : null;
  for (const item of Array.isArray(scriptEpisode?.scenes) ? scriptEpisode.scenes : []) {
    if (item && Number.isInteger(item.sceneIndex) && item.sceneIndex > 0 && typeof item.title === 'string' && item.title.trim()) sceneTitles[item.sceneIndex] = item.title.trim();
  }
  const timingReview = useStoryboardDraft ? storyboardDraft?.episode_timing_review : null;
  if (timingReview && timingReview.episode === episode?.ep && Array.isArray(timingReview.scenes)) {
    for (const item of timingReview.scenes) {
      if (item && Number.isInteger(item.scene) && item.scene > 0 && typeof item.title === 'string' && item.title.trim()) sceneTitles[item.scene] = item.title.trim();
    }
  }
  const selectedShot = filteredShots.find(shot => shot.id === selectedShotId) ?? null;
  const resourceItems = s.resources?.items;
  const materialRecords = useMemo(() => (Array.isArray(resourceItems) ? resourceItems : []).filter((item:Data) => item && typeof item === 'object').map((item:Data) => ({id:item.id, kind:item.kind, stage:item.stage, title:item.title, status:item.status, availability:item.availability, associations:item.associations, association_origin:item.association_origin, association_note:item.association_note, review_ref:item.review_ref, recordStatus:item.details?.status, reportShots:item.details?.shots, reportScenarios:item.details?.scenarios})), [resourceItems]);
  const materialDiagnostics = useMemo(() => collectMaterialDiagnostics({shots:model.shots, resources:materialRecords, stagingDraft, stageName:stage?.name}), [model.shots,materialRecords,stagingDraft,stage?.name]);
  useEffect(() => { onMaterialDiagnostics?.(materialDiagnostics); }, [onMaterialDiagnostics, materialDiagnostics]);
  const materials = resolveShotMaterials({shot:selectedShot, resources:materialRecords, stagingDraft, stageName:stage?.name}).entries as ShotMaterial[];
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
    inspectorHeadingRef.current?.focus({ preventScroll: true });
  }, [selectedAsset, selectedShotId]);
  const openReport = (kind: VisualDesignReportKind, trigger?: HTMLElement | null) => {
    const active = document.activeElement;
    reportTrigger.current = trigger ?? (active instanceof HTMLElement ? active : null);
    setMaterialTarget(null);
    setReport(kind);
  };
  const openMaterial = (item: ShotMaterial, trigger: HTMLElement) => {
    reportTrigger.current = trigger;
    setMaterialTarget(item);
    if (item.kind === 'camera') { setCameraReportId(item.reportId); setReport('camera_plan_draft'); }
    else if (item.kind === 'shot_review') { setShotReportId(item.reportId); setReport('shot_demand_review'); }
    else setReport('staging_draft');
  };
  const openShotReport = (id:string, trigger:HTMLElement) => { reportTrigger.current=trigger; setMaterialTarget(null); setShotReportId(id); setReport('shot_demand_review'); };
  const closeReport = () => setReport(null);
  const restoreReportFocus = () => reportTrigger.current?.focus();
  const reportValue = report === 'staging_draft' ? (hasStagingDraft ? stagingDraft : null) : report === 'camera_plan_draft' ? (hasCameraPlanDraft ? cameraPlanDraft : null) : report === 'shot_demand_review' ? (hasShotDemandReview ? shotDemandReview : null) : report ? stageArtifacts[report] ?? projectArtifacts[report] : null;
  const episodeTiming = storyboardDraft?.episode_timing_review;
  const estimate = episodeTiming?.estimated_story_seconds;
  const target = episodeTiming?.original_target_seconds;
  const hasEstimate = typeof estimate === 'number' && Number.isFinite(estimate) && estimate >= 0;
  const hasTarget = typeof target === 'number' && Number.isFinite(target) && target > 0;
  const difference = hasEstimate && hasTarget ? estimate - target : null;

  return <div className="vd-workspace">
    <p className="vd-sr-only" role="status" aria-live="polite">
      {selectedShot
        ? `已选择镜头 ${pad2(selectedShot.index)}${selectedShot.view ? `，机位 ${selectedShot.view.id}` : ''}`
        : '未选择镜头'}
    </p>
    {useStoryboardDraft && <section className="vd-staging-draft-details" aria-label="分镜草稿说明">
      <div className="vd-draft-summary" role="status"><span>{typeof storyboardDraft.draft_label === 'string' ? storyboardDraft.draft_label : '分镜工作稿'}</span><span>尚未正式校验 · 时长、机位与站位待核对</span>{hasEstimate && <span>预计 {duration(estimate)}{difference !== null && difference !== 0 ? ` · ${difference > 0 ? '超目标' : '低于目标'} ${duration(Math.abs(difference))}` : ''}</span>}</div>
      {!hasEstimate && typeof storyboardDraft.timing_summary === 'string' && <p className="vd-staging-draft-note">{storyboardDraft.timing_summary}</p>}
      {Array.isArray(episodeTiming?.scenes) && <details><summary>查看整体时长估算</summary><p>镜头时长为审阅建议，尚待配音核对；机位、站位和视频生成分段待确认，尚非已校验的正式分镜。</p>{typeof storyboardDraft.timing_summary === 'string' && <p>{storyboardDraft.timing_summary}</p>}<p>{episodeTiming.method}</p><ul>{episodeTiming.scenes.map((item:Data)=><li key={item.scene}><b>第 {item.scene} 场 · {item.title} · {item.seconds} 秒</b>（{item.basis}）{Array.isArray(item.beats) && <ul>{item.beats.map((beat:Data)=><li key={beat.range.join('-')}>节拍 {beat.range.join('–')} · {beat.seconds} 秒：{beat.note}</li>)}</ul>}</li>)}</ul><p>{episodeTiming.scope}</p><p>{episodeTiming.recommendation}</p></details>}
      {Array.isArray(storyboardDraft.view_requirements) && <details><summary>查看需补充的视角（{storyboardDraft.view_requirements.length} 项）</summary><ul>{storyboardDraft.view_requirements.map((view:Data)=><li key={view.name}><b>{view.name}</b> · {view.priority} · {view.status}<p>{view.description}</p></li>)}</ul></details>}
    </section>}
    <CoverageStrip coverage={coverage} demandCount={demandGapCount(stageArtifacts.visual_design_demand)} gapFilter={gapFilter} legacy={model.legacy} diagnostic={strategyDiagnostic} onFilter={toggleFilter}/>
    <div className={`vd-layout${selectedShot && !selectedAsset ? ' has-shot-inspector' : ''}`}>
      <div className="vd-timeline-sticky">
        {model.episodes.length > 1 && <div className="vd-episode-selector" role="group" aria-label="选择集数">{model.episodes.map(item => <button type="button" key={item.ep} className={`vd-episode-button${item.ep === episode?.ep ? ' is-active' : ''}`} aria-pressed={item.ep === episode?.ep} disabled={gapFilter !== null && !episodeHasShots(item)} onClick={() => selectEpisode(item.ep)}>第 {item.ep} 集</button>)}</div>}
        {gapFilter && <p className="vd-filter-note" role="status">当前筛选：{GAP_FILTER_LABELS[gapFilter]} · {filteredShots.length} 个镜头</p>}
        {gapFilter === 'orphan_view' || !episode || !model.shots.some(shot => shot.episode === episode.ep)
          ? <CanvasEmpty filter={gapFilter} orphans={orphanViews}/>
          : <VisualDesignFilmstrip shots={model.shots.filter(shot => shot.episode === episode.ep)} resources={s.resources?.items || []} projectId={projectId} selectedShotId={selectedShotId} matchingShotIds={gapFilter ? filteredShotIds : null} aspectRatio={aspectRatio} aspectLabel={aspectLabel} sceneTitles={sceneTitles} onSelectShot={selectShot}/>}
        {selectedShot && <ShotInspectorHeader shot={selectedShot} headingRef={selectedAsset ? undefined : inspectorHeadingRef}/>}
      </div>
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
        : <ShotInspector shot={selectedShot} assets={buildShotAssets({shot:selectedShot,characters:model.characters,scenes:model.scenes,referenceAssets:stageArtifacts.short_drama_reference_assets ?? projectArtifacts.short_drama_reference_assets,resources:s.resources?.items || [],bindings:s.shared_resource_bindings || []})} projectId={projectId} headingRef={inspectorHeadingRef} selectedAsset={selectedAsset} onSelectAsset={setSelectedAsset} onOpenReport={openReport} availableReports={availableReports} report={report} materials={materials} onOpenMaterial={openMaterial} shotReports={shotReports.map(item=>({id:item.id,title:item.title||'逐镜素材检查'}))} onOpenShotReport={openShotReport}/>}
      {selectedShot && (s.resources?.items || []).some((item:Data)=>item.associations?.shot_id === selectedShot.id && !['camera_plan_link','staging_link'].includes(item.kind)) && <details className="vd-related-resources" key={`shot:${selectedShot.id}`}><summary>查看当前镜头资源</summary><Resources items={(s.resources?.items || []).filter((item:Data)=>item.associations?.shot_id === selectedShot.id && !['camera_plan_link','staging_link'].includes(item.kind))} project={projectId} title="当前镜头资源"/></details>}
      {selectedAsset && (s.resources?.items || []).some((item:Data)=>item.associations?.[selectedAsset.kind === 'character' ? 'character_id' : selectedAsset.kind === 'scene' ? 'scene_id' : 'asset_id'] === selectedAsset.id) && <details className="vd-related-resources" key={`${selectedAsset.kind}:${selectedAsset.id}`}><summary>查看当前对象资源</summary><Resources items={(s.resources?.items || []).filter((item:Data)=>item.associations?.[selectedAsset.kind === 'character' ? 'character_id' : selectedAsset.kind === 'scene' ? 'scene_id' : 'asset_id'] === selectedAsset.id)} project={projectId} title="当前对象资源"/></details>}
    </div>
    <VisualDesignReportDrawer open={report !== null} kind={report} title={report==='shot_demand_review' ? shotReport?.title : report==='camera_plan_draft' ? cameraReport?.title : undefined} onClose={closeReport} onRestoreFocus={restoreReportFocus}>
      {report === 'shot_demand_review' && reportValue
        ? <ShotDemandReview value={reportValue} project={projectId} onSelectShot={selectShot} resources={(s.resources?.items || []).filter((item:Data)=>item.id!==shotReport?.id && item.associations?.report_id!=null && item.associations.report_id===shotReport?.associations?.report_id)}/>
        : report === 'camera_plan_draft' && reportValue
        ? <><Resources items={(s.resources?.items || []).filter((item:Data)=>item.id!==cameraReport?.id && !['camera_plan_link','staging_link'].includes(item.kind) && item.associations?.report_id!=null && item.associations.report_id===cameraReport?.associations?.report_id)} project={projectId} title="机位相关资料"/><CameraPlan key={`${cameraReport?.id}:${materialTarget?.scenarioId ?? ''}`} value={reportValue} project={projectId} initialScenarioId={materialTarget?.scenarioId ?? undefined}/></>
        : report === 'staging_draft' && reportValue
        ? <><p className="vd-staging-draft-note">局部草稿，仅供检查和调整；不代表完整场面调度已经完成。</p><Staging value={reportValue} project={projectId} storageScope="staging-draft" initialScene={materialTarget?.kind === 'staging' && materialTarget.sceneIndex !== null ? {episode:materialTarget.episode,sceneIndex:materialTarget.sceneIndex} : undefined}/></>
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

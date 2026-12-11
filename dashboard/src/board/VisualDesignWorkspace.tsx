import { useMemo, useState } from 'react';
import { Film } from 'lucide-react';
import { mediaURL } from '../lib/api';
import { buildVisualDesignModel } from './visual-design-model.mjs';
import './visual-design.css';

type Data = Record<string, any>;

interface VisualDesignView {
  id: string;
  sceneId: string | null;
  role: string | null;
  status: string | null;
  approved: boolean;
  path: string | null;
  facing: string | null;
  usedByShotIds: string[];
}

interface VisualDesignGap {
  code: string;
  message: string;
  characterId?: string;
}

interface VisualDesignShot {
  id: string;
  episode: number;
  segmentId: string;
  index: number;
  seconds: number | null;
  size: string | null;
  sizeDetail: string | null;
  camera: string | null;
  frame: string | null;
  shot: string | null;
  cameraTrigger: string | null;
  ambientMotion: string | null;
  lighting: string | null;
  viewId: string | null;
  view: VisualDesignView | null;
  sceneId: string | null;
  characterIds: string[];
  outfitContext: string | null;
  outfitStatus: string;
  gaps: VisualDesignGap[];
}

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
  unbound: number;
  unapprovedViews: number;
  orphanViews: number;
  unapprovedCharacters: number;
  inventoryMismatches: number;
}

interface VisualDesignModel {
  episodes: VisualDesignEpisode[];
  shots: VisualDesignShot[];
  views: VisualDesignView[];
  characters: Array<{ id: string; name: string; role: string | null; packStatus: string; usedByShotIds: string[]; missing: boolean }>;
  scenes: Array<{ id: string; name: string }>;
  coverage: VisualDesignCoverage;
  diagnostics: Array<{ code: string; message: string }>;
}

interface VisualDesignWorkspaceProps {
  s: Data;
  stage: Data;
  projectId: string;
}

type GapFilter = 'unbound' | 'unapprovedViews' | 'orphanViews';
type SelectedAsset = { kind: 'view' | 'character' | 'scene' | 'anchor'; id: string } | null;

const pad2 = (value: number) => String(value).padStart(2, '0');

function isUnbound(shot: VisualDesignShot) {
  return shot.gaps.some(gap => gap.code === 'unbound_view');
}

function demandGapCount(demand: unknown): number | null {
  if (!demand || typeof demand !== 'object') return null;
  const missing = (demand as Data).missing;
  return Array.isArray(missing) ? missing.length : null;
}

function CoverageStrip({ coverage, demandCount, gapFilter, onFilter }: {
  coverage: VisualDesignCoverage;
  demandCount: number | null;
  gapFilter: GapFilter | null;
  onFilter: (filter: GapFilter) => void;
}) {
  return <section className="vd-coverage" aria-label="覆盖带">
    <p className="vd-coverage-summary">镜头 <b>{coverage.shots}</b> · <b>{coverage.segments}</b> 段落</p>
    <div className="vd-coverage-buttons" role="group" aria-label="覆盖筛选">
      <button type="button" className={`vd-coverage-button${gapFilter === 'unbound' ? ' is-active' : ''}`} aria-label="筛选：未绑定机位" aria-pressed={gapFilter === 'unbound'} onClick={() => onFilter('unbound')}><b>{coverage.unbound}</b><span>未绑定机位</span></button>
      <button type="button" className={`vd-coverage-button${gapFilter === 'unapprovedViews' ? ' is-active' : ''}`} aria-label="筛选：视图待批准" aria-pressed={gapFilter === 'unapprovedViews'} onClick={() => onFilter('unapprovedViews')}><b>{coverage.unapprovedViews}</b><span>视图待批准</span></button>
      <button type="button" className={`vd-coverage-button${gapFilter === 'orphanViews' ? ' is-active' : ''}`} aria-label="筛选：孤立视图" aria-pressed={gapFilter === 'orphanViews'} onClick={() => onFilter('orphanViews')}><b>{coverage.orphanViews}</b><span>孤立视图</span></button>
    </div>
    {demandCount !== null && <p className="vd-demand">缺口清单 {demandCount} 项</p>}
  </section>;
}

function ShotCard({ shot, projectId, selected, onSelect }: {
  shot: VisualDesignShot;
  projectId: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const unbound = isUnbound(shot);
  const view = shot.view;
  return <button type="button" className="vd-shot-card" aria-current={selected ? 'true' : undefined} data-gap={unbound ? 'unbound' : undefined} onClick={onSelect}>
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
      {unbound
        ? <span className="vd-shot-warning">未绑定机位视图</span>
        : view ? <span className="vd-shot-view"><span>{view.id}</span>{view.role ? <span>{view.role}</span> : null}</span> : null}
      {shot.frame ? <span className="vd-shot-frame">{shot.frame}</span> : null}
    </span>
  </button>;
}

function ShotCanvas({ model, projectId, selectedShotId, onSelectShot, episode, onSelectEpisode }: {
  model: VisualDesignModel;
  projectId: string;
  selectedShotId: string | null;
  onSelectShot: (id: string) => void;
  episode: VisualDesignEpisode | null;
  onSelectEpisode: (ep: number) => void;
}) {
  const shotsById = useMemo(() => new Map(model.shots.map(shot => [shot.id, shot])), [model.shots]);
  return <section className="vd-canvas" aria-label="镜头画布">
    {model.episodes.length > 1 && <div className="vd-episode-selector" role="group" aria-label="选择集数">
      {model.episodes.map(item => <button type="button" key={item.ep} className={`vd-episode-button${item.ep === episode?.ep ? ' is-active' : ''}`} aria-pressed={item.ep === episode?.ep} onClick={() => onSelectEpisode(item.ep)}>第 {item.ep} 集</button>)}
    </div>}
    {episode ? <div className="vd-episode">
      <header className="vd-episode-head">
        <span className="vd-caption">EPISODE</span>
        <h2>第 {episode.ep} 集</h2>
        <span className="vd-episode-count">{episode.segments.reduce((total, segment) => total + segment.shotIds.length, 0)} 个镜头 · {episode.segments.length} 段落</span>
      </header>
      {episode.segments.map(segment => {
        const shots = segment.shotIds.map(id => shotsById.get(id)).filter((shot): shot is VisualDesignShot => Boolean(shot));
        return <section className="vd-segment" key={segment.id} aria-label={`段落 ${segment.id}`}>
          <header className="vd-segment-head">
            <span className="vd-segment-id">{segment.id}</span>
            {segment.narrativeSegment?.summary && <p>{segment.narrativeSegment.summary}</p>}
            <small>{shots.length} 镜头</small>
          </header>
          <div className="vd-shot-grid">
            {shots.map(shot => <ShotCard key={shot.id} shot={shot} projectId={projectId} selected={shot.id === selectedShotId} onSelect={() => onSelectShot(shot.id)}/>)}
          </div>
        </section>;
      })}
    </div> : <div className="vd-canvas-empty">暂无可展示的镜头。</div>}
  </section>;
}

function Inspector({ shot, report, selectedAsset }: { shot: VisualDesignShot | null; report: string | null; selectedAsset: SelectedAsset }) {
  return <aside className="vd-inspector" aria-label="镜头检视" data-report={report ?? undefined} data-asset={selectedAsset ? `${selectedAsset.kind}:${selectedAsset.id}` : undefined}>
    {shot ? <header className="vd-inspector-head">
      <span className="vd-caption">SHOT</span>
      <h2>镜头 {pad2(shot.index)}</h2>
      <p>{shot.id} · {shot.segmentId}</p>
    </header> : <div className="vd-inspector-empty">
      <span className="vd-inspector-icon" aria-hidden="true"><Film size={18}/></span>
      <h2>选一个镜头</h2>
      <p>从左侧镜头画布选择镜头，查看机位、资产与缺口。</p>
    </div>}
  </aside>;
}

export function VisualDesignWorkspace({ s, stage, projectId }: VisualDesignWorkspaceProps) {
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<SelectedAsset>(null);
  const [gapFilter, setGapFilter] = useState<GapFilter | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [episodeNumber, setEpisodeNumber] = useState<number | null>(null);

  const stageArtifacts = stage?.artifacts ?? {};
  const projectArtifacts = s?.artifacts ?? {};
  const model = useMemo(() => buildVisualDesignModel({
    storyboard: stageArtifacts.short_drama_storyboard,
    referenceAssets: stageArtifacts.short_drama_reference_assets,
    characters: stageArtifacts.short_drama_characters,
    art: stageArtifacts.short_drama_art,
    staging: stageArtifacts.short_drama_staging,
    shotOutline: projectArtifacts.short_drama_shot_outline,
    outline: projectArtifacts.short_drama_outline,
    proposal: projectArtifacts.proposal_packet,
  }) as VisualDesignModel, [stageArtifacts, projectArtifacts]);

  const episode = model.episodes.find(item => item.ep === episodeNumber) ?? model.episodes[0] ?? null;
  const selectedShot = model.shots.find(shot => shot.id === selectedShotId) ?? null;
  const coverage = model.coverage;

  const toggleFilter = (filter: GapFilter) => setGapFilter(current => current === filter ? null : filter);
  // Selecting a shot leaves asset mode and closes an open report drawer; the
  // asset mode and drawer themselves arrive in the follow-up tasks.
  const selectShot = (id: string) => {
    setSelectedShotId(id);
    setSelectedAsset(null);
    setReport(null);
  };

  return <div className="vd-workspace">
    <CoverageStrip coverage={coverage} demandCount={demandGapCount(stageArtifacts.visual_design_demand)} gapFilter={gapFilter} onFilter={toggleFilter}/>
    <div className="vd-layout">
      <ShotCanvas model={model} projectId={projectId} selectedShotId={selectedShotId} onSelectShot={selectShot} episode={episode} onSelectEpisode={setEpisodeNumber}/>
      <Inspector shot={selectedShot} report={report} selectedAsset={selectedAsset}/>
    </div>
  </div>;
}

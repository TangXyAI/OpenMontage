import { Film } from 'lucide-react';
import type { RefObject } from 'react';
import type { VisualDesignReportKind } from './VisualDesignReportDrawer';
import { ShotDemandFindings } from './ShotDemandReview';

export type SelectedAsset = { kind: 'view' | 'character' | 'scene' | 'anchor'; id: string } | null;

export interface VisualDesignInventoryItem {
  name: string;
  count: number;
}

export interface VisualDesignDerivedFrom {
  view_id: string;
}

export interface VisualDesignView {
  id: string;
  sceneId: string | null;
  role: string | null;
  status: string | null;
  approved: boolean;
  path: string | null;
  derivedFrom: VisualDesignDerivedFrom | null;
  facing: string | null;
  anchorInventory: VisualDesignInventoryItem[] | null;
  visibleInventory: VisualDesignInventoryItem[] | null;
  usedByShotIds: string[];
}

export interface VisualDesignOutfit {
  characterId: string | null;
  outfitId: string | null;
}

export interface VisualDesignGap {
  code: string;
  message: string;
  characterId?: string;
}

export interface VisualDesignShot {
  id: string;
  episode: number;
  index: number;
  sceneIndex: number | null;
  seconds: number | null;
  size: string | null;
  sizeDetail: string | null;
  camera: string | null;
  frame: string | null;
  shot: string | null;
  cameraTrigger: string | null;
  ambientMotion: string | null;
  lighting: string | null;
  h3Prompt: string | null;
  view: VisualDesignView | null;
  sceneId: string | null;
  characterIds: string[];
  outfitContext: string | null;
  outfits: VisualDesignOutfit[];
  gaps: VisualDesignGap[];
}

export interface VisualDesignOutfitPack {
  outfitId: string | null;
  label: string | null;
  approval: string | null;
}

export interface VisualDesignCharacter {
  id: string;
  name: string;
  role: string | null;
  outfits: VisualDesignOutfitPack[];
  packStatus: string;
  usedByShotIds: string[];
  missing: boolean;
}

export interface VisualDesignScene {
  id: string;
  name: string;
  description: string | null;
  anchor: VisualDesignView | null;
  views: VisualDesignView[];
  usedByShotIds: string[];
}

interface ShotInspectorProps {
  shot: VisualDesignShot | null;
  characters: VisualDesignCharacter[];
  scenes: VisualDesignScene[];
  selectedAsset: SelectedAsset;
  onSelectAsset: (asset: SelectedAsset) => void;
  onOpenReport: (kind: VisualDesignReportKind, trigger: HTMLElement) => void;
  availableReports: ReadonlySet<VisualDesignReportKind>;
  report: VisualDesignReportKind | null;
  materials: ShotMaterial[];
  onOpenMaterial: (item: ShotMaterial, trigger: HTMLElement) => void;
}

export interface ShotMaterial {
  id: string; kind: 'staging' | 'camera' | 'shot_review'; title: string; status: string; recordStatus: string; scope: string;
  reportId: string | null; scenarioId: string | null; episode: number; sceneIndex: number | null;
  findings: Array<Record<string, any>>;
}

const fullReports: Array<[VisualDesignReportKind, string]> = [
  ['short_drama_storyboard', '打开完整分镜报告'],
  ['short_drama_reference_assets', '打开完整参考素材'],
  ['short_drama_characters', '打开完整人物档案'],
  ['short_drama_art', '打开完整美术设定'],
  ['short_drama_staging', '打开完整场面调度'],
];

const pad2 = (value: number) => String(value).padStart(2, '0');

const VIEW_STATUS_LABELS: Record<string, string> = {
  approved: '已批准',
  pending: '待批准',
  unapproved: '未批准',
  generated: '已生成待批准',
  planned: '计划中',
  rejected: '已拒绝',
};

export const statusLabel = (view: VisualDesignView) => {
  if (view.approved) return '已批准';
  if (!view.status) return '未批准';
  return VIEW_STATUS_LABELS[view.status] ?? view.status;
};

export function inventoryLabel(items: VisualDesignInventoryItem[] | null) {
  if (!items?.length) return null;
  return items.map(item => `${item.name}×${item.count}`).join(' · ');
}

function Meta({ shot }: { shot: VisualDesignShot }) {
  const size = [shot.size, shot.sizeDetail].filter(Boolean).join(' · ');
  return <p className="vd-inspector-meta">
    <span className="vd-inspector-id">{shot.id}</span>
    {size ? <span>{size}</span> : null}
    {shot.camera ? <span>{shot.camera}</span> : null}
  </p>;
}

function ViewBlock({ view, onSelectAsset }: { view: VisualDesignView; onSelectAsset: (asset: SelectedAsset) => void }) {
  const anchor = inventoryLabel(view.anchorInventory);
  const visible = inventoryLabel(view.visibleInventory);
  return <section className="vd-block vd-block-view">
    <h3>机位</h3>
    <div className="vd-view-head">
      <span className="vd-view-id">{view.id}</span>
      <span className="vd-status" data-status={view.approved ? 'approved' : 'pending'}>{statusLabel(view)}</span>
    </div>
    <dl className="vd-facts">
      <div><dt>角色</dt><dd>{view.role ?? '未填写'}</dd></div>
      <div><dt>场景</dt><dd>{view.sceneId ?? '未填写'}</dd></div>
    </dl>
    {anchor || visible
      ? <p className="vd-inventory">清单{anchor ? `：锚图 ${anchor}` : ''}{visible ? `${anchor ? ' · ' : '：'}可见 ${visible}` : ''}</p>
      : <p className="vd-inventory">清单未填写</p>}
    <button type="button" className="vd-button" onClick={() => onSelectAsset({ kind: 'view', id: view.id })}>查看视图资产</button>
  </section>;
}

function AssetsBlock({ shot, characters, scenes, onSelectAsset }: {
  shot: VisualDesignShot;
  characters: VisualDesignCharacter[];
  scenes: VisualDesignScene[];
  onSelectAsset: (asset: SelectedAsset) => void;
}) {
  const scene = shot.sceneId ? scenes.find(item => item.id === shot.sceneId) ?? null : null;
  const anchor = scene?.anchor ?? null;
  const cast = shot.characterIds.map(id => characters.find(item => item.id === id) ?? {
    id, name: id, role: null, outfits: [], packStatus: 'unknown', usedByShotIds: [], missing: true,
  });
  const boundOutfits = shot.outfits.filter(outfit => outfit.outfitId);
  return <section className="vd-block">
    <h3>本镜资产</h3>
    <div className="vd-chips">
      {anchor ? <button type="button" className="vd-chip" aria-label={`锚图 ${anchor.id}`} onClick={() => onSelectAsset({ kind: 'anchor', id: anchor.id })}><span className="vd-chip-kind">锚图</span>{anchor.id}</button> : null}
      {scene ? <button type="button" className="vd-chip" aria-label={`场景 ${scene.name}`} onClick={() => onSelectAsset({ kind: 'scene', id: scene.id })}><span className="vd-chip-kind">场景</span>{scene.name}</button> : null}
      {cast.map(character => <button type="button" key={character.id} className="vd-chip" aria-label={`人物 ${character.name}`} onClick={() => onSelectAsset({ kind: 'character', id: character.id })}><span className="vd-chip-kind">人物</span>{character.name}</button>)}
      {boundOutfits.map(outfit => <button type="button" key={`${outfit.characterId}-${outfit.outfitId}`} className="vd-chip" aria-label={`服装 ${outfit.outfitId}`} onClick={() => outfit.characterId && onSelectAsset({ kind: 'character', id: outfit.characterId })}><span className="vd-chip-kind">服装</span>{outfit.outfitId}</button>)}
      {!boundOutfits.length && shot.outfitContext ? <span className="vd-chip is-static"><span className="vd-chip-kind">服装意图</span>{shot.outfitContext}</span> : null}
      {!anchor && !scene && !cast.length && !boundOutfits.length && !shot.outfitContext ? <p className="vd-block-empty">未填写</p> : null}
    </div>
  </section>;
}

function ScriptBlock({ shot }: { shot: VisualDesignShot }) {
  const fields: Array<[string, string | null]> = [
    ['画面', shot.frame],
    ['动作', shot.shot],
    ['运镜触发', shot.cameraTrigger],
    ['环境动态', shot.ambientMotion],
    ['光照', shot.lighting],
  ];
  const present = fields.filter(([, value]) => Boolean(value));
  return <section className="vd-block">
    <h3>镜头正文</h3>
    {present.length
      ? <dl className="vd-script">{present.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      : <p className="vd-block-empty">未填写</p>}
    {shot.h3Prompt ? <details className="vd-h3">
      <summary>H3 提示词</summary>
      <pre>{shot.h3Prompt}</pre>
    </details> : null}
  </section>;
}

function GapsBlock({ gaps }: { gaps: VisualDesignGap[] }) {
  return <section className="vd-block vd-block-gaps">
    <h3>缺口</h3>
    {gaps.length
      ? <ul className="vd-gaps">{gaps.map((gap, index) => <li key={`${gap.code}-${gap.characterId ?? index}`} data-code={gap.code}>{gap.message}</li>)}</ul>
      : <p className="vd-gap-empty">无</p>}
  </section>;
}

const assetKindLabel = (kind: NonNullable<SelectedAsset>['kind']) => {
  if (kind === 'view') return '视图';
  if (kind === 'character') return '人物';
  if (kind === 'scene') return '场景';
  return '锚图';
};

export function ShotInspectorHeader({shot, headingRef}: {shot: VisualDesignShot; headingRef?: RefObject<HTMLHeadingElement | null>}) {
  return <header className="vd-inspector-head vd-sticky-shot-head">
    <h2 ref={headingRef} tabIndex={-1}>镜头 {pad2(shot.index)}</h2>
    <Meta shot={shot}/>
  </header>;
}

export function ShotInspector({ shot, characters, scenes, selectedAsset, onSelectAsset, onOpenReport, availableReports, report, materials, onOpenMaterial }: ShotInspectorProps) {
  return <aside className="vd-inspector" aria-label="镜头检视" data-report={report ?? undefined} data-asset={selectedAsset ? `${selectedAsset.kind}:${selectedAsset.id}` : undefined}>
    {shot ? <>
      {shot.view ? <ViewBlock view={shot.view} onSelectAsset={onSelectAsset}/> : null}
      <AssetsBlock shot={shot} characters={characters} scenes={scenes} onSelectAsset={onSelectAsset}/>
      <ScriptBlock shot={shot}/>
      {materials.length > 0 && <section className="vd-block vd-shot-materials" aria-label="本镜资料"><h3>本镜资料</h3>{materials.map(item => <div className="vd-shot-material" key={item.id}><div><b>{item.title}</b><span>{item.status}</span>{item.recordStatus && <span>记录状态（未核验）：{item.recordStatus}</span>}{item.scope && <p>{item.scope}</p>}</div><button type="button" className="vd-report-button" onClick={event => onOpenMaterial(item, event.currentTarget)}>打开{item.title}</button>{item.kind === 'shot_review' && <section aria-label="逐镜素材检查"><ShotDemandFindings findings={item.findings}/></section>}</div>)}</section>}
      <GapsBlock gaps={shot.gaps}/>
      <section className="vd-block vd-report-actions" aria-label="完整报告">
        <h3>完整报告</h3>
        <div className="vd-report-buttons">{fullReports.map(([kind, label]) => <button key={kind} type="button" className="vd-report-button" disabled={!availableReports.has(kind)} onClick={event => onOpenReport(kind, event.currentTarget)}>{label}</button>)}</div>
      </section>
      <p className="vd-asset-hint" aria-live="polite">{selectedAsset ? `已选择 ${assetKindLabel(selectedAsset.kind)} ${selectedAsset.id}` : '点击资产查看详情'}</p>
    </> : <div className="vd-inspector-empty">
      <span className="vd-inspector-icon" aria-hidden="true"><Film size={18}/></span>
      <h2>选一个镜头</h2>
      <p>从上方胶片轨道选择镜头，查看机位、资产与缺口。</p>
    </div>}
  </aside>;
}

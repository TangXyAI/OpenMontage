import type { RefObject } from 'react';
import { mediaURL } from '../lib/api';
import {
  inventoryLabel,
  statusLabel,
  type SelectedAsset,
  type VisualDesignCharacter,
  type VisualDesignScene,
  type VisualDesignShot,
  type VisualDesignView,
} from './VisualDesignInspector';
import type { VisualDesignReportKind } from './VisualDesignReportDrawer';

interface AssetInspectorProps {
  asset: NonNullable<SelectedAsset>;
  shot: VisualDesignShot | null;
  shots: VisualDesignShot[];
  views: VisualDesignView[];
  characters: VisualDesignCharacter[];
  scenes: VisualDesignScene[];
  projectId: string;
  onBack: () => void;
  onSelectShot: (id: string) => void;
  onSelectAsset: (asset: SelectedAsset) => void;
  onOpenReport: (kind: VisualDesignReportKind, trigger: HTMLElement) => void;
  availableReports: ReadonlySet<VisualDesignReportKind>;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}

const pad2 = (value: number) => String(value).padStart(2, '0');

const ASSET_KIND_LABELS: Record<NonNullable<SelectedAsset>['kind'], string> = {
  view: '视图',
  character: '人物',
  scene: '场景',
  anchor: '锚图',
};

const PACK_STATUS_LABELS: Record<string, string> = {
  approved: '已批准',
  unapproved: '待批准',
  stale: '已过期',
  missing: '缺失',
  text_only: '纯文本',
  unknown: '未知',
};

function UsedByShots({ shotIds, shots, onSelectShot }: {
  shotIds: string[];
  shots: VisualDesignShot[];
  onSelectShot: (id: string) => void;
}) {
  const shotsById = new Map(shots.map(shot => [shot.id, shot]));
  const used = shotIds
    .map(id => shotsById.get(id))
    .filter((shot): shot is VisualDesignShot => Boolean(shot));
  return <section className="vd-block vd-used-by">
    <h3>被 {shotIds.length} 个镜头使用</h3>
    {used.length
      ? <div className="vd-used-by-list">{used.map(shot => <button
        key={shot.id}
        type="button"
        className="vd-used-by-shot"
        aria-label={`镜头 ${pad2(shot.index)}`}
        onClick={() => onSelectShot(shot.id)}
      >
        <span>镜头 {pad2(shot.index)}</span>
        {shot.frame ? <small>{shot.frame}</small> : null}
      </button>)}</div>
      : <p className="vd-block-empty">暂无镜头使用</p>}
  </section>;
}

function ViewDetail({ view, projectId, kindLabel }: {
  view: VisualDesignView;
  projectId: string;
  kindLabel: string;
}) {
  const anchor = inventoryLabel(view.anchorInventory);
  const visible = inventoryLabel(view.visibleInventory);
  return <>
    <figure className="vd-asset-thumb">
      {view.path
        ? <img src={mediaURL(projectId, view.path)} alt="" width={480} height={270} loading="lazy"/>
        : <span className="vd-shot-placeholder">暂无视图</span>}
    </figure>
    <dl className="vd-facts">
      <div><dt>类型</dt><dd>{kindLabel}</dd></div>
      <div><dt>角色</dt><dd>{view.role ?? '未填写'}</dd></div>
      <div><dt>场景</dt><dd>{view.sceneId ?? '未填写'}</dd></div>
      <div><dt>状态</dt><dd><span className="vd-status" data-status={view.approved ? 'approved' : 'pending'}>{statusLabel(view)}</span></dd></div>
      {view.derivedFrom?.view_id ? <div><dt>derived_from</dt><dd>{view.derivedFrom.view_id}</dd></div> : null}
    </dl>
    <section className="vd-block">
      <h3>清单</h3>
      <dl className="vd-facts">
        <div><dt>锚图</dt><dd>{anchor ?? '未填写'}</dd></div>
        <div><dt>可见</dt><dd>{visible ?? '未填写'}</dd></div>
      </dl>
    </section>
  </>;
}

function CharacterDetail({ character }: {
  character: VisualDesignCharacter;
}) {
  const approved = character.packStatus === 'approved';
  return <>
    <dl className="vd-facts">
      <div><dt>身份</dt><dd>{character.role ?? '未填写'}</dd></div>
      <div><dt>outfit 包</dt><dd>
        <span className="vd-status" data-status={approved ? 'approved' : 'pending'}>
          {PACK_STATUS_LABELS[character.packStatus] ?? character.packStatus}
        </span>
      </dd></div>
    </dl>
    <section className="vd-block">
      <h3>服装包</h3>
      {character.outfits.length
        ? <ul className="vd-asset-outfits">{character.outfits.map((outfit, index) => <li key={`${outfit.outfitId ?? 'outfit'}-${index}`}>
          <span>{outfit.label ?? outfit.outfitId ?? '未命名服装'}</span>
          {outfit.approval ? <small>{outfit.approval}</small> : null}
        </li>)}</ul>
        : <p className="vd-block-empty">未提供服装包</p>}
    </section>
  </>;
}

function SceneDetail({ scene, onSelectAsset }: {
  scene: VisualDesignScene;
  onSelectAsset: (asset: SelectedAsset) => void;
}) {
  const anchor = scene.anchor;
  return <>
    <p className="vd-asset-description">{scene.description ?? '未填写场景描述'}</p>
    <dl className="vd-facts">
      <div><dt>锚图</dt><dd>{anchor
        ? <button type="button" className="vd-chip" aria-label={`锚图 ${anchor.id}`} onClick={() => onSelectAsset({ kind: 'anchor', id: anchor.id })}><span className="vd-chip-kind">锚图</span>{anchor.id}</button>
        : '未填写'}</dd></div>
      <div><dt>视图</dt><dd>{scene.views.length} 张</dd></div>
    </dl>
    <section className="vd-block">
      <h3>视图列表</h3>
      {scene.views.length
        ? <div className="vd-chips">{scene.views.map(view => <button
          key={view.id}
          type="button"
          className="vd-chip"
          aria-label={`视图 ${view.id}`}
          onClick={() => onSelectAsset({ kind: 'view', id: view.id })}
        >
          <span className="vd-chip-kind">{view.role ?? '视图'}</span>{view.id}
        </button>)}</div>
        : <p className="vd-block-empty">暂无视图</p>}
    </section>
  </>;
}

export function AssetInspector({
  asset, shot, shots, views, characters, scenes, projectId, onBack, onSelectShot, onSelectAsset, onOpenReport, availableReports, headingRef,
}: AssetInspectorProps) {
  const kindLabel = ASSET_KIND_LABELS[asset.kind];
  const view = asset.kind === 'view' || asset.kind === 'anchor'
    ? views.find(item => item.id === asset.id) ?? null
    : null;
  const character = asset.kind === 'character' ? characters.find(item => item.id === asset.id) ?? null : null;
  const scene = asset.kind === 'scene' ? scenes.find(item => item.id === asset.id) ?? null : null;

  const title = view?.id ?? character?.name ?? scene?.name ?? asset.id;
  const subtitle = view
    ? (view.derivedFrom?.view_id ? `派生自 ${view.derivedFrom.view_id}` : view.role)
    : character
      ? character.role
      : scene
        ? `${scene.views.length} 张视图`
        : null;

  return <aside className="vd-inspector" aria-label="资产检视" data-asset={`${asset.kind}:${asset.id}`}>
    <div className="vd-asset-mode">
      <nav className="vd-asset-crumb" aria-label="资产面包屑">
        <button type="button" className="vd-asset-back" aria-label="返回镜头" onClick={onBack}>← 镜头 {shot ? pad2(shot.index) : '--'}</button>
        <span className="vd-asset-kind">{kindLabel}</span>
        <span className="vd-asset-id">{asset.id}</span>
      </nav>
      <header className="vd-asset-head">
        <span className="vd-caption">{asset.kind === 'anchor' ? 'ANCHOR' : 'ASSET'}</span>
        <h2 ref={headingRef} tabIndex={-1}>{title}</h2>
        {subtitle ? <p>{subtitle}</p> : null}
      </header>
      {view ? <ViewDetail view={view} projectId={projectId} kindLabel={kindLabel}/> : null}
      {character ? <CharacterDetail character={character}/> : null}
      {scene ? <SceneDetail scene={scene} onSelectAsset={onSelectAsset}/> : null}
      {!view && !character && !scene ? <p className="vd-asset-missing">未找到{kindLabel} {asset.id}</p> : null}
      {view ? <UsedByShots shotIds={view.usedByShotIds} shots={shots} onSelectShot={onSelectShot}/> : null}
      {character ? <UsedByShots shotIds={character.usedByShotIds} shots={shots} onSelectShot={onSelectShot}/> : null}
      {scene ? <UsedByShots shotIds={scene.usedByShotIds} shots={shots} onSelectShot={onSelectShot}/> : null}
      {character ? <div className="vd-asset-actions">
        <button type="button" className="vd-button" disabled={!availableReports.has('short_drama_characters')} onClick={event => onOpenReport('short_drama_characters', event.currentTarget)}>打开完整角色档案</button>
      </div> : null}
      {scene ? <div className="vd-asset-actions">
        <button type="button" className="vd-button" disabled={!availableReports.has('short_drama_art')} onClick={event => onOpenReport('short_drama_art', event.currentTarget)}>打开完整美术设定</button>
      </div> : null}
      <p className="vd-asset-hint" aria-live="polite">已选择 {kindLabel} {asset.id}</p>
    </div>
  </aside>;
}

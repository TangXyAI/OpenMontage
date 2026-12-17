import { Clapperboard } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { mediaURL } from '../lib/api';
import { buildFilmstrip, selectShotVideo } from './filmstrip-model.mjs';
import type { VisualDesignShot } from './VisualDesignInspector';

type Resource = Record<string, any>;
interface Props {
  shots: VisualDesignShot[];
  resources: Resource[];
  projectId: string;
  selectedShotId: string | null;
  matchingShotIds: Set<string> | null;
  aspectRatio: number;
  aspectLabel: string;
  sceneTitles: Record<number, string>;
  onSelectShot: (id: string) => void;
}

function time(seconds: number | null) {
  if (seconds === null) return '时间未定';
  const rounded = Math.round(seconds * 1e9) / 1e9;
  const minutes = Math.floor(rounded / 60);
  const remainder = (rounded - minutes * 60).toFixed(9).replace(/\.?0+$/, '');
  const [whole, fraction] = remainder.split('.');
  return `${String(minutes).padStart(2, '0')}:${whole.padStart(2, '0')}${fraction ? `.${fraction}` : ''}`;
}

function ShotVideo({ resource, projectId }: { resource: Resource | null; projectId: string }) {
  const [failed, setFailed] = useState(false);
  if (!resource || failed) return <span className="vd-film-placeholder" role="img" aria-label="暂无视频"><Clapperboard aria-hidden="true"/></span>;
  return <video src={mediaURL(projectId, resource.path)} preload="metadata" muted playsInline onError={() => setFailed(true)} aria-label="镜头视频预览" />;
}

export function VisualDesignFilmstrip({ shots, resources, projectId, selectedShotId, matchingShotIds, aspectRatio, aspectLabel, sceneTitles, onSelectShot }: Props) {
  const timeline = buildFilmstrip(shots);
  const filmStyle = { '--vd-frame-width': `min(160px, ${28 * aspectRatio}vh)`, '--vd-frame-ratio': String(aspectRatio) } as CSSProperties;
  return <section className="vd-filmstrip" aria-label="分镜胶片轨道" style={filmStyle}>
    <div className="vd-filmstrip-header"><b>分镜轨道</b><span>{aspectLabel} · 时间为审阅建议</span></div>
    <div className="vd-filmstrip-scroll" tabIndex={0} aria-label="横向浏览镜头">
      <div className="vd-filmstrip-inner">
        <div className="vd-film-scenes" style={{gridTemplateColumns: `repeat(${shots.length}, var(--vd-frame-width))`}}>
          {timeline.scenes.map((scene: {sceneIndex:number|null;firstShotIndex:number;shotCount:number}) => {
            const name = scene.sceneIndex === null ? '场次未标注' : `第 ${scene.sceneIndex} 场${sceneTitles[scene.sceneIndex] ? ` · ${sceneTitles[scene.sceneIndex]}` : ''}`;
            return <div key={scene.firstShotIndex} className="vd-film-scene" title={name} style={{gridColumn: `${scene.firstShotIndex + 1} / span ${scene.shotCount}`}}>{name}</div>;
          })}
        </div>
        <div className="vd-film-times">{timeline.shots.map(({shot, startSeconds}: {shot:VisualDesignShot;startSeconds:number|null}) => <span key={shot.id} title={`镜头 ${shot.index} 开始：${time(startSeconds)}`}>{time(startSeconds)}</span>)}<span className="vd-film-end">{time(timeline.shots.at(-1)?.endSeconds ?? null)}</span></div>
        <div className="vd-film-band">
        <div className="vd-film-perforations" aria-hidden="true" />
        <div className="vd-film-shots">{timeline.shots.map(({shot}: {shot:VisualDesignShot}) => {
          const resource = selectShotVideo(resources, shot.id);
          const dim = matchingShotIds !== null && !matchingShotIds.has(shot.id);
          const unbound = shot.gaps.some(gap => gap.code === 'unbound_view');
          const unapproved = !unbound && shot.gaps.some(gap => gap.code === 'unapproved_view');
          const warning = unbound ? '未绑定机位视图' : unapproved ? (!shot.view?.status && !shot.view?.path ? '无视图资产' : '视图未批准') : null;
          return <button type="button" className={`vd-shot-card vd-film-shot${dim ? ' is-dim' : ''}`} key={shot.id} data-gap={unbound ? 'unbound' : unapproved ? 'unapproved' : undefined} title={shot.frame || undefined} aria-current={shot.id === selectedShotId ? 'true' : undefined} onClick={() => onSelectShot(shot.id)}>
            <span className="vd-film-thumb"><ShotVideo key={resource?.id ?? 'empty'} resource={resource} projectId={projectId}/></span>
            <span className="vd-film-shot-label"><b>镜头 {String(shot.index).padStart(2, '0')}</b><span>{shot.seconds != null && shot.seconds > 0 ? `${shot.seconds} 秒` : '时长未定'}</span></span>
            {warning && <span className="vd-sr-only">{warning}</span>}
          </button>;
        })}</div>
        <div className="vd-film-perforations" aria-hidden="true" />
        </div>
      </div>
    </div>
  </section>;
}

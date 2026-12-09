const STATIC_CAMERA_SET = new Set(['Static Shot', 'static shot', '固定', '静止']);

export const STATIC_CAMERAS = Object.freeze([...STATIC_CAMERA_SET]);

const SIZE_DETAIL = {
  'extreme-wide': ['超远景'],
  wide: ['远景', '全景'],
  medium: ['中全景', '中景', '中近景'],
  close: ['近景', '特写'],
  'extreme-close': ['极近特写'],
};
const SIZE_DETAIL_VALUES = new Set(Object.values(SIZE_DETAIL).flat());
const SENTINEL = '无（固定机位静物特写）';
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Validate the short-drama storyboard's H3 stability fields.
 * Throws on missing ambientMotion / cameraTrigger; returns counters and warnings.
 */
export function validateStoryboardH3Stability(storyboard, { art = null, staging = null } = {}) {
  assert(Array.isArray(storyboard?.episodes) && storyboard.episodes.length > 0, 'Storyboard has no episodes.');

  const warnings = [];
  const skipped = [];
  let segmentCount = 0;
  let cutCount = 0;

  for (const episode of storyboard.episodes) {
    const segments = Array.isArray(episode?.segments) ? episode.segments : [];
    for (const segment of segments) {
      segmentCount += 1;
      const label = segment?.id || `episode ${episode?.ep}`;
      const motion = typeof segment?.ambientMotion === 'string' ? segment.ambientMotion.trim() : '';
      assert(motion, `${label} is missing ambientMotion.`);

      const cuts = Array.isArray(segment?.cuts) ? segment.cuts : [];
      cuts.forEach((cut, index) => {
        cutCount += 1;
        const where = `${label} cut ${index + 1}`;
        const camera = typeof cut?.camera === 'string' ? cut.camera : '';
        const trigger = typeof cut?.cameraTrigger === 'string' ? cut.cameraTrigger.trim() : '';
        if (!STATIC_CAMERA_SET.has(camera)) {
          assert(trigger, `${where} is missing cameraTrigger.`);
        } else if (trigger) {
          warnings.push(`${where} has cameraTrigger on a Static Shot; remove it.`);
        }

        if (cut.sizeDetail !== undefined) {
          assert(SIZE_DETAIL_VALUES.has(cut.sizeDetail), `${where} sizeDetail「${cut.sizeDetail}」不在 8 档景别词表里。`);
          assert((SIZE_DETAIL[cut.size] || []).includes(cut.sizeDetail), `${where} sizeDetail「${cut.sizeDetail}」与 size「${cut.size}」不一致。`);
        } else if (cut.size === 'medium' || cut.size === 'close') {
          warnings.push(`${where} 是 ${cut.size} 景别但缺少 sizeDetail；请补中全景/中景/中近景或近景/特写。`);
        }
      });
    }
  }

  const norm = value => String(value || '').trim().replace(/\s+/g, ' ');
  const sceneSegments = new Map();
  for (const episode of storyboard.episodes) {
    for (const segment of episode.segments || []) {
      const key = `${episode.ep}:${segment.sceneIndex}`;
      if (!sceneSegments.has(key)) sceneSegments.set(key, []);
      sceneSegments.get(key).push(segment);
    }
  }
  if (!staging) {
    skipped.push('lighting/continuity: approved staging checkpoint missing');
  } else {
    const stagingScenes = new Map((staging.scenes || []).map(scene => [`${scene.ep}:${scene.scene}`, scene]));
    const artScenes = new Map(((art && art.scenes) || []).map(scene => [scene.id, scene]));
    if (!art) skipped.push('lighting: approved art checkpoint missing');
    for (const [key, segments] of sceneSegments) {
      const scene = stagingScenes.get(key);
      assert(scene, `Scene ${key} is missing from the approved staging artifact.`);
      if (art) {
        const artScene = artScenes.get(scene.sceneId);
        assert(artScene, `Scene ${key} (${scene.sceneId}) is missing from the approved art artifact.`);
        const cuts = segments.flatMap(segment => segment.cuts || []);
        const everyCutDeclaresLighting = cuts.length > 0 && cuts.every(cut => nonEmpty(cut.lighting));
        const hasSceneLighting = Array.isArray(artScene.lighting) && artScene.lighting.length > 0;
        assert(hasSceneLighting || everyCutDeclaresLighting,
          `Scene ${key} has no approved lighting state and not every cut declares lighting.`);
      }

      const baseline = scene.ambientBaseline;
      const regular = segments.filter(segment => segment.ambientMotion !== SENTINEL);
      if (baseline) {
        for (const segment of regular) {
          assert(norm(segment.ambientMotion).includes(norm(baseline)),
            `Segment ${segment.id} ambientMotion does not contain the approved ambientBaseline.`);
        }
        for (const segment of segments) {
          if (segment.ambientMotion === SENTINEL && !nonEmpty(segment.note)) {
            warnings.push(`Segment ${segment.id} is a static detail insert in a scene with ambientBaseline but has no note.`);
          }
        }
      } else if (regular.length > 1) {
        const reference = norm(regular[0].ambientMotion);
        for (const segment of regular.slice(1)) {
          if (norm(segment.ambientMotion) !== reference && !nonEmpty(segment.note)) {
            warnings.push(`Segment ${segment.id} ambientMotion differs from other segments in scene ${key}; reuse a baseline or add note.`);
          }
        }
      }
      const soundBaseline = scene.soundBaseline;
      const withSound = segments.filter(segment => nonEmpty(segment.soundscape));
      if (soundBaseline) {
        for (const segment of withSound) {
          assert(norm(segment.soundscape).includes(norm(soundBaseline)),
            `Segment ${segment.id} soundscape does not contain the approved soundBaseline.`);
        }
      } else if (withSound.length > 1) {
        const reference = norm(withSound[0].soundscape);
        for (const segment of withSound.slice(1)) {
          if (norm(segment.soundscape) !== reference && !nonEmpty(segment.note)) {
            warnings.push(`Segment ${segment.id} soundscape differs from other segments in scene ${key}; reuse a baseline or add note.`);
          }
        }
      }
    }
  }

  return {
    episode_count: storyboard.episodes.length,
    segment_count: segmentCount,
    cut_count: cutCount,
    warnings,
    skipped,
  };
}

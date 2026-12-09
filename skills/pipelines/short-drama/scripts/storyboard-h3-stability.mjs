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
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Validate the short-drama storyboard's H3 stability fields.
 * Throws on missing ambientMotion / cameraTrigger; returns counters and warnings.
 */
export function validateStoryboardH3Stability(storyboard) {
  assert(Array.isArray(storyboard?.episodes) && storyboard.episodes.length > 0, 'Storyboard has no episodes.');

  const warnings = [];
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

  return {
    episode_count: storyboard.episodes.length,
    segment_count: segmentCount,
    cut_count: cutCount,
    warnings,
  };
}

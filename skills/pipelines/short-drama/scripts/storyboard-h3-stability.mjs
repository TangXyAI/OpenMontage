const STATIC_CAMERA_SET = new Set(['Static Shot', 'static shot', '固定', '静止']);

export const STATIC_CAMERAS = Object.freeze([...STATIC_CAMERA_SET]);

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

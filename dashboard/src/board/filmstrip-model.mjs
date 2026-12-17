export function buildFilmstrip(shots) {
  const scenes = [];
  let elapsed = 0;
  let episode = null;
  const timeline = shots.map((shot, index) => {
    if (episode !== shot.episode) { episode = shot.episode; elapsed = 0; }
    const sceneIndex = shot.sceneIndex ?? null;
    const last = scenes.at(-1);
    if (last && last.sceneIndex === sceneIndex && shots[index - 1]?.episode === shot.episode) last.shotCount++;
    else scenes.push({ sceneIndex, firstShotIndex: index, shotCount: 1 });
    const startSeconds = elapsed;
    const duration = typeof shot.seconds === 'number' ? shot.seconds : NaN;
    elapsed = elapsed !== null && Number.isFinite(duration) && duration > 0 ? elapsed + duration : null;
    return { shot, startSeconds, endSeconds: elapsed };
  });
  return { shots: timeline, scenes };
}

export function selectShotVideo(resources, shotId) {
  return resources.find(item => item.media_type === 'video' && item.availability === 'available' && typeof item.path === 'string' && item.path.trim() && item.associations?.shot_id === shotId && item.association_origin?.type !== 'planned_output') ?? null;
}

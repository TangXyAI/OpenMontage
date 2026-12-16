// Browser-safe storyboard view helpers shared by the dashboard and the
// storyboard validator. Keep this module free of Node-only imports.

const STATIC_CAMERA_SET = new Set(['Static Shot', 'static shot', '固定', '静止']);
export const STATIC_CAMERAS = Object.freeze([...STATIC_CAMERA_SET]);
export { STATIC_CAMERA_SET };

const SCENE_ID_PATTERN = /^S\d{2}$/;
const VIEW_ID_PATTERN = /^S\d{2}-V\d+$/;
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object ?? {}, key);

function isApproved(record) {
  return record.status === 'approved' && record.approved === true;
}

// Anchor rows are establishing views or legacy single-row locations without a
// view id. Derived view rows (for example role=reverse_180) never qualify.
function isAnchorRecord(record) {
  if (record.role !== undefined) return record.role === 'establishing';
  if (record.view_id !== undefined) return record.view_id === `${record.scene_id}-V1`;
  return true;
}

/**
 * A storyboard is "view aware" when it carries any new-style view field.
 * Legacy storyboards with none of these fields keep the implicit-anchor path.
 */
export function hasStoryboardViewFields(storyboard) {
  const episodes = Array.isArray(storyboard?.episodes) ? storyboard.episodes : [];
  return hasOwn(storyboard, 'locationViews') || episodes.some(episode => (episode?.segments || []).some(segment =>
    hasOwn(segment, 'narrativeSegmentId') || hasOwn(segment, 'locationId') || (segment?.cuts || []).some(cut =>
      hasOwn(cut, 'locationViewId') || hasOwn(cut, 'locationId') || hasOwn(cut, 'outfit_context'))));
}

/**
 * Approved reference-asset rows imply a `Sxx-V1` establishing anchor when a
 * scene has exactly one approved anchor row and the storyboard does not
 * register it explicitly.
 */
export function implicitAnchorViews(referenceAssets) {
  const anchorsByScene = new Map();
  for (const record of referenceAssets?.scene_images || []) {
    if (!isApproved(record) || !isAnchorRecord(record)) continue;
    const list = anchorsByScene.get(record.scene_id) || [];
    list.push(record);
    anchorsByScene.set(record.scene_id, list);
  }
  const anchors = new Map();
  for (const [sceneId, rows] of anchorsByScene) {
    if (!nonEmpty(sceneId) || !SCENE_ID_PATTERN.test(sceneId) || rows.length !== 1) continue;
    anchors.set(`${sceneId}-V1`, {
      view_id: `${sceneId}-V1`, scene_id: sceneId, role: 'establishing', source: 'reference_assets', implicit: true,
    });
  }
  return anchors;
}

/**
 * Approved scene rows keyed by the view id a storyboard cut would reference.
 * Legacy anchor rows without a view id contribute their implicit `Sxx-V1`;
 * derived rows without a view id cannot be resolved and are ignored.
 */
export function approvedViewRegistry(referenceAssets) {
  const views = new Map();
  for (const record of referenceAssets?.scene_images || []) {
    if (!isApproved(record)) continue;
    let viewId = nonEmpty(record.view_id) && VIEW_ID_PATTERN.test(record.view_id) ? record.view_id : null;
    if (!viewId && isAnchorRecord(record) && nonEmpty(record.scene_id) && SCENE_ID_PATTERN.test(record.scene_id)) {
      viewId = `${record.scene_id}-V1`;
    }
    if (!viewId || views.has(viewId)) continue;
    views.set(viewId, {
      view_id: viewId,
      scene_id: record.scene_id,
      location_id: record.location_id,
      role: record.role,
      source: 'reference_assets',
    });
  }
  return views;
}

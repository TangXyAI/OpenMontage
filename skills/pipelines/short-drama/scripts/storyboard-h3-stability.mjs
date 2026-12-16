import {
  STATIC_CAMERA_SET,
  STATIC_CAMERAS,
  approvedViewRegistry,
  hasStoryboardViewFields,
  implicitAnchorViews,
} from './storyboard-view-contract.mjs';

export { STATIC_CAMERAS } from './storyboard-view-contract.mjs';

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

const VIEW_ROLES = new Set(['establishing', 'reverse_180', 'axis', 'main_wall', 'high_angle_40', 'connection']);
const VIEW_SOURCES = new Set(['reference_assets', 'derived']);
const VIEW_ID_PATTERN = /^S\d{2}-V\d+$/;
const SCENE_ID_PATTERN = /^S\d{2}$/;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Validate the storyboard's location-view registry and per-cut bindings.
 * Legacy storyboards with no view fields pass with an `legacy_implicit_anchor`
 * warning; new-style storyboards are held to the full view contract.
 */
export function validateStoryboardSceneViews(storyboard, { referenceAssets = null, sceneMap = null } = {}) {
  const findings = [];
  const warnings = [];
  const report = (code, detail) => findings.push({ code, detail });

  const episodes = Array.isArray(storyboard?.episodes) ? storyboard.episodes : [];
  if (!episodes.length) {
    report('structure', 'Storyboard has no episodes.');
    return { status: 'fail', findings, warnings };
  }

  const viewFields = hasStoryboardViewFields(storyboard);
  if (!viewFields) {
    warnings.push({ code: 'legacy_implicit_anchor', detail: 'Storyboard has no view fields; the establishing image is the implicit anchor.' });
    return { status: 'pass', findings, warnings };
  }

  const usableSceneMap = sceneMap && typeof sceneMap === 'object' && !Array.isArray(sceneMap) && Object.keys(sceneMap).length > 0;
  if (!usableSceneMap) {
    report('missing_scene_map', 'New-style storyboard requires a non-empty sceneMap built from approved staging/script.');
  }
  const knownScenes = new Set(Object.values(usableSceneMap ? sceneMap : {}).filter(nonEmpty));

  const explicitViews = new Map();
  if (!Array.isArray(storyboard.locationViews)) {
    report('location_views', 'Storyboard view fields are present but locationViews is not an array.');
  }
  for (const [index, view] of (Array.isArray(storyboard.locationViews) ? storyboard.locationViews : []).entries()) {
    const label = `locationViews[${index}]`;
    if (!view || typeof view !== 'object' || Array.isArray(view)) {
      report('location_view', `${label} must be an object.`);
      continue;
    }
    if (!nonEmpty(view.view_id) || !VIEW_ID_PATTERN.test(view.view_id)) {
      report('view_id', `${label} has an invalid view_id「${view.view_id}」; expected Sxx-Vn.`);
    } else if (explicitViews.has(view.view_id)) {
      report('duplicate_view', `View ${view.view_id} is registered more than once.`);
    } else {
      explicitViews.set(view.view_id, view);
    }
    if (!nonEmpty(view.scene_id) || !SCENE_ID_PATTERN.test(view.scene_id)) {
      report('view_scene', `${label} has an invalid scene_id「${view.scene_id}」; expected Sxx.`);
    } else if (knownScenes.size && !knownScenes.has(view.scene_id)) {
      report('unknown_scene', `View ${view.view_id ?? label} belongs to scene ${view.scene_id}, which is not in the approved sceneMap.`);
    }
    if (!VIEW_ROLES.has(view.role)) report('view_role', `${label} role「${view.role}」is not a supported camera role.`);
    if (!VIEW_SOURCES.has(view.source)) report('view_source', `${label} source「${view.source}」must be reference_assets or derived.`);
    if (!nonEmpty(view.facing)) report('view_facing', `${label} requires a non-empty facing.`);
    if (!Array.isArray(view.visible_elements) || !view.visible_elements.length || !view.visible_elements.every(nonEmpty)) {
      report('view_elements', `${label} requires a non-empty visible_elements list.`);
    }
  }

  const approvedIds = new Set();
  for (const row of referenceAssets?.scene_images || []) {
    if (row?.status !== 'approved' || row?.approved !== true || !nonEmpty(row.view_id)) continue;
    if (approvedIds.has(row.view_id)) report('duplicate_view', `Approved view ${row.view_id} is duplicated.`);
    approvedIds.add(row.view_id);
  }
  const approvedViews = approvedViewRegistry(referenceAssets);
  // A storyboard may be validated before its location anchors land, so an
  // absent/empty inventory must not fail every cut. Once the project has any
  // reference rows, each cut must point at an approved anchor or view row.
  const requireApproved = Array.isArray(referenceAssets?.scene_images) && referenceAssets.scene_images.length > 0;
  const viewsById = new Map([...implicitAnchorViews(referenceAssets), ...approvedViews, ...explicitViews]);
  for (const [id, view] of explicitViews) {
    if (view.source !== 'derived') continue;
    const expected = nonEmpty(view.location_id) ? view.derived_from : `${view.scene_id}-V1`;
    const target = nonEmpty(view.derived_from) ? viewsById.get(view.derived_from) : null;
    if (!target || view.derived_from !== expected || target.scene_id !== view.scene_id ||
        (nonEmpty(view.location_id) && (target.location_id !== view.location_id || target.role !== 'establishing'))) {
      report('derived_from', `Derived view ${id} must reference the establishing anchor of the same physical location.`);
    }
  }

  const referenced = new Set();
  const usedScenes = new Set();
  for (const episode of episodes) {
    for (const segment of Array.isArray(episode?.segments) ? episode.segments : []) {
      const label = segment?.id || `episode ${episode?.ep}`;
      if (!nonEmpty(segment?.narrativeSegmentId)) report('narrative_segment', `${label} is missing narrativeSegmentId.`);
      const key = `${episode?.ep}:${segment?.sceneIndex}`;
      const sceneId = usableSceneMap && nonEmpty(sceneMap[key]) ? sceneMap[key] : null;
      if (usableSceneMap && !sceneId) report('missing_scene_map', `Segment ${label} cannot be resolved from sceneMap (${key}).`);
      if (sceneId) usedScenes.add(sceneId);
      for (const [index, cut] of (Array.isArray(segment?.cuts) ? segment.cuts : []).entries()) {
        const where = `${label} cut ${index + 1}`;
        if (!nonEmpty(cut?.locationViewId)) {
          report('missing_view', `${where} is missing locationViewId.`);
          continue;
        }
        const view = viewsById.get(cut.locationViewId);
        if (!view) {
          report('unknown_view', `${where} references unregistered view ${cut.locationViewId}.`);
          continue;
        }
        const approvedView = approvedViews.get(cut.locationViewId);
        if (requireApproved && !approvedView) {
          report('unapproved_view', `${where} references view ${cut.locationViewId}, which has no approved reference-asset row.`);
        }
        referenced.add(cut.locationViewId);
        // When an approved row exists, its scene is authoritative; otherwise
        // fall back to the storyboard registry entry (no inventory yet).
        const viewScene = approvedView?.scene_id ?? view.scene_id;
        const actualLocation = approvedView ? approvedView.location_id : view.location_id;
        if ((nonEmpty(actualLocation) || nonEmpty(segment.locationId)) && (!nonEmpty(segment.locationId) || segment.locationId !== cut.locationId)) {
          report('segment_location_mismatch', `${where} must use its segment's explicit physical location.`);
        }
        if ((nonEmpty(actualLocation) || nonEmpty(cut.locationId)) && (!nonEmpty(cut.locationId) || cut.locationId !== actualLocation)) {
          report('location_mismatch', `${where} must bind to physical location ${actualLocation}.`);
        }
        if (approvedView && nonEmpty(view.location_id) && view.location_id !== approvedView.location_id) {
          report('location_mismatch', `${where} has conflicting location metadata for ${cut.locationViewId}.`);
        }
        if (sceneId && viewScene !== sceneId) {
          report('scene_mismatch', `${where} uses view ${cut.locationViewId} from scene ${viewScene}, but the segment resolves to ${sceneId}.`);
        }
      }
    }
  }

  for (const id of explicitViews.keys()) {
    if (!referenced.has(id)) report('orphan_view', `View ${id} is registered but no cut references it.`);
  }

  const scenesNeedingAnchors = new Set(usedScenes);
  for (const view of explicitViews.values()) {
    if (nonEmpty(view.scene_id) && SCENE_ID_PATTERN.test(view.scene_id)) scenesNeedingAnchors.add(view.scene_id);
  }
  for (const sceneId of scenesNeedingAnchors) {
    if (!viewsById.has(`${sceneId}-V1`)) {
      report('missing_anchor', `Scene ${sceneId} has no Sxx-V1 anchor view or approved implicit anchor.`);
    }
  }

  return { status: findings.length ? 'fail' : 'pass', findings, warnings };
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
      const physical = segments.filter(segment => nonEmpty(segment.locationId));
      const hasPhysicalInventory = (staging.locations || []).some(loc => loc.sceneId === scene.sceneId && nonEmpty(loc.locationId));
      if (hasPhysicalInventory) assert(physical.length === segments.length, `Scene ${key} requires a physical location on every segment.`);
      if (physical.length) {
        assert(physical.length === segments.length, `Scene ${key} mixes physical and unspecified segment locations.`);
        for (const segment of physical) {
          const matching = (staging.locations || []).filter(loc => loc.sceneId === scene.sceneId && loc.locationId === segment.locationId);
          assert(matching.length === 1 && nonEmpty(matching[0].ambientBaseline) && nonEmpty(matching[0].soundBaseline),
            `Segment ${segment.id} physical location baseline is missing or ambiguous.`);
          assert(segment.baselineLocationId === segment.locationId, `Segment ${segment.id} must bind its physical location baseline.`);
          assert((segment.cuts || []).every(cut => cut.locationId === segment.locationId), `Segment ${segment.id} mixes physical locations.`);
          if (art) {
            const artScene = artScenes.get(scene.sceneId);
            const location = artScene?.locations?.find(loc => loc.location_id === segment.locationId);
            assert(location, `Segment ${segment.id} physical location is missing from art.`);
            const cuts = segment.cuts || [];
            assert((Array.isArray(location.lighting) && location.lighting.length > 0) || (cuts.length > 0 && cuts.every(cut => nonEmpty(cut.lighting))),
              `Segment ${segment.id} has no physical location lighting.`);
          }
        }
        continue;
      }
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

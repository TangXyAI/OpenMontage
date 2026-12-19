// Pure, side-effect-free data model for the short-drama visual design
// workspace. It joins the five visual_design artifacts with the narrative shot
// outline, outline and proposal into the shot/view/character/scene model the
// workspace renders. No React and no I/O.

import { hasStoryboardViewFields } from "../../../skills/pipelines/short-drama/scripts/storyboard-view-contract.mjs";

const array = value => (Array.isArray(value) ? value : []);
const object = value => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const text = value => (typeof value === "string" && value.trim() ? value.trim() : null);
const integer = value => (Number.isInteger(value) ? value : null);
const pad2 = value => String(value).padStart(2, "0");

const VIEW_ID_PATTERN = /^(S\d{2})-V\d+$/;
const SCENE_ID_PATTERN = /^S\d{2}$/;
const ANCHOR_VIEW_PATTERN = /^S\d{2}-V1$/;
const CHARACTER_STRATEGIES = new Set(["identity_refmod", "text_only"]);

/**
 * Stable shot id: storyboard segment id plus the 1-based cut index.
 * @param {number|string} ep
 * @param {string} segmentId
 * @param {number} cutIndex
 * @returns {string}
 */
export function shotId(ep, segmentId, cutIndex) {
  const segment = text(segmentId) || `E${pad2(ep)}-01`;
  return `${segment}-C${pad2(cutIndex)}`;
}

/** @param {string} viewId */
function sceneIdFromViewId(viewId) {
  const match = VIEW_ID_PATTERN.exec(viewId ?? "");
  return match ? match[1] : null;
}

/**
 * Anchor semantics from the shared storyboard view contract: an establishing
 * row, a legacy row without a view id, or a row whose view id is the scene's
 * implicit `Sxx-V1`. Derived rows never qualify.
 * @param {object} row
 * @returns {boolean}
 */
function isAnchorRow(row) {
  if (row.role !== undefined) return row.role === "establishing";
  if (row.view_id !== undefined) return row.view_id === `${row.scene_id}-V1`;
  return true;
}

/**
 * Resolve a reference-assets or storyboard row to its view id. Invalid explicit
 * ids on anchor rows fall back to `Sxx-V1` instead of dropping the row.
 * @param {object} row
 * @returns {string|null}
 */
function viewIdFromRow(row) {
  const explicit = text(row.view_id);
  if (explicit && VIEW_ID_PATTERN.test(explicit)) return explicit;
  const sceneId = text(row.scene_id);
  if (sceneId && SCENE_ID_PATTERN.test(sceneId) && isAnchorRow(row)) {
    return `${sceneId}-V1`;
  }
  return null;
}

/**
 * @param {string} id
 * @param {string|null} sceneId
 */
function emptyView(id, sceneId) {
  return {
    id,
    sceneId: sceneId ?? sceneIdFromViewId(id),
    locationId: null,
    role: null,
    status: null,
    approved: false,
    path: null,
    sha256: null,
    derivedFrom: null,
    anchorInventory: null,
    visibleInventory: null,
    facing: null,
    cameraPosition: null,
    composition: null,
    purpose: null,
    lightingState: null,
    visibleElements: [],
    source: null,
    usedByShotIds: [],
  };
}

/** @param {Array<object>} inventory */
function normalizeInventory(inventory) {
  return array(inventory)
    .map(item => ({
      name: text(item?.name),
      count: Number.isFinite(Number(item?.count)) ? Number(item.count) : 1,
    }))
    .filter(item => item.name);
}

/**
 * Visible inventory may be a subset of the anchor inventory, but it must never
 * introduce an object the anchor does not contain or exceed its count.
 * @param {Array<object>|null} visible
 * @param {Array<object>|null} anchor
 * @returns {boolean}
 */
function inventoryMismatch(visible, anchor) {
  if (!visible || !anchor) return false;
  return visible.some(item => {
    const anchorItem = anchor.find(candidate => candidate.name === item.name);
    return !anchorItem || item.count > anchorItem.count;
  });
}

/** @param {object} view @param {Map<string, object>} viewMap */
function anchorInventoryFor(view, viewMap) {
  if (view.anchorInventory) return view.anchorInventory;
  if (!view.sceneId) return null;
  if (view.locationId) {
    const anchor = viewMap.get(view.derivedFrom?.view_id);
    return anchor?.sceneId === view.sceneId && anchor.locationId === view.locationId ? anchor.anchorInventory : null;
  }
  return viewMap.get(`${view.sceneId}-V1`)?.anchorInventory ?? null;
}

const isAnchorView = view => view.role === "establishing" || ANCHOR_VIEW_PATTERN.test(view.id ?? "");

/** @param {object} view */
function viewModel(view) {
  return {
    id: view.id,
    sceneId: view.sceneId,
    locationId: view.locationId,
    role: view.role,
    status: view.status,
    approved: view.approved,
    path: view.path,
    sha256: view.sha256,
    derivedFrom: view.derivedFrom,
    anchorInventory: view.anchorInventory,
    visibleInventory: view.visibleInventory,
    facing: view.facing,
    cameraPosition: view.cameraPosition,
    composition: view.composition,
    purpose: view.purpose,
    lightingState: view.lightingState,
    visibleElements: [...view.visibleElements],
    source: view.source,
    usedByShotIds: [...view.usedByShotIds],
  };
}

/**
 * Merge reference-asset state/path/inventory with storyboard role/facing/
 * camera fields by view id. The first pass declares storyboard views; the
 * second overlays reference-asset rows (approved rows beat lower states).
 * @param {Array<object>} storyboardRows
 * @param {Array<object>} assetRows
 * @returns {Map<string, object>}
 */
function buildViews(storyboardRows, assetRows) {
  const views = new Map();
  const ensure = (id, sceneId) => {
    if (!views.has(id)) views.set(id, emptyView(id, sceneId ?? sceneIdFromViewId(id)));
    return views.get(id);
  };

  for (const row of storyboardRows) {
    const id = viewIdFromRow(row);
    if (!id) continue;
    const view = ensure(id, text(row.scene_id));
    view.locationId = text(row.location_id) ?? view.locationId;
    view.role = text(row.role) ?? view.role;
    view.source = text(row.source) ?? view.source;
    view.facing = text(row.facing) ?? view.facing;
    view.cameraPosition = text(row.camera_position) ?? view.cameraPosition;
    view.composition = text(row.composition) ?? view.composition;
    view.purpose = text(row.purpose) ?? view.purpose;
    view.lightingState = text(row.lighting_state) ?? view.lightingState;
    const elements = array(row.visible_elements).map(text).filter(Boolean);
    if (elements.length) view.visibleElements = elements;
    const derived = text(row.derived_from);
    if (derived) view.derivedFrom = { view_id: derived };
  }

  const ranks = new Map();
  const rankOf = row => (row.status === "approved" && row.approved === true ? 3 : row.status === "generated" ? 2 : row.status === "planned" ? 1 : 0);
  for (const row of assetRows) {
    const id = viewIdFromRow(row);
    if (!id) continue;
    const view = ensure(id, text(row.scene_id));
    const rank = rankOf(row);
    if ((ranks.get(id) ?? -1) > rank) continue;
    ranks.set(id, rank);
    if (!view.sceneId) view.sceneId = text(row.scene_id) ?? sceneIdFromViewId(id);
    view.locationId = text(row.location_id) ?? view.locationId;
    if (!view.role) view.role = text(row.role) ?? null;
    view.status = text(row.status) ?? view.status;
    view.approved = row.status === "approved" && row.approved === true;
    view.path = text(row.path) ?? view.path;
    view.sha256 = text(row.sha256) ?? view.sha256;
    if (Array.isArray(row.anchor_inventory)) view.anchorInventory = normalizeInventory(row.anchor_inventory);
    if (Array.isArray(row.visible_inventory)) view.visibleInventory = normalizeInventory(row.visible_inventory);
    const derived = object(row.derived_from);
    if (text(derived.view_id)) view.derivedFrom = { ...derived };
  }

  return views;
}

/**
 * @param {string} id
 * @param {string|null} strategy
 * @param {Map<string, Array<object>>} refsByCharacter
 */
function packStatusFor(id, strategy, refsByCharacter) {
  if (strategy === "text_only") return "text_only";
  if (strategy !== "identity_refmod") return "unknown";
  const refs = refsByCharacter.get(id) ?? [];
  if (!refs.length) return "missing";
  if (refs.some(ref => ref.stale === true || ref.anchor_stale === true || object(ref.identity_baseline).stale === true)) {
    return "stale";
  }
  return refs.every(ref => ref.status === "approved" && ref.approved === true) ? "approved" : "unapproved";
}

/**
 * Build the character directory and a resolver for shot cast ids:
 * bible id -> outline id -> same-name match -> raw `Cxx` fallback.
 * @param {Array<object>} bible
 * @param {Array<object>} outlineCharacters
 * @param {string|null} strategy
 * @param {Map<string, Array<object>>} refsByCharacter
 */
function buildCharacterDirectory(bible, outlineCharacters, strategy, refsByCharacter, seedIds = []) {
  const bibleById = new Map();
  const bibleByName = new Map();
  for (const record of bible) {
    const id = text(record.id);
    if (id && !bibleById.has(id)) bibleById.set(id, record);
    const name = text(record.name);
    if (name && !bibleByName.has(name)) bibleByName.set(name, record);
  }
  const outlineById = new Map();
  const outlineByName = new Map();
  for (const record of outlineCharacters) {
    const id = text(record.id);
    if (id && !outlineById.has(id)) outlineById.set(id, record);
    const name = text(record.name);
    if (name && !outlineByName.has(name)) outlineByName.set(name, record);
  }

  const rows = new Map();
  const add = (id, bibleRecord, outlineRecord) => {
    if (!id) return null;
    if (rows.has(id)) return rows.get(id);
    const row = {
      id,
      name: text(bibleRecord?.name) ?? text(outlineRecord?.name) ?? id,
      role: text(bibleRecord?.role) ?? text(bibleRecord?.importance) ?? text(outlineRecord?.role) ?? null,
      outfits: array(bibleRecord?.outfits).map(outfit => ({
        outfitId: text(outfit?.outfit_id),
        label: text(outfit?.label),
        approval: text(outfit?.approval),
      })),
      packStatus: packStatusFor(id, strategy, refsByCharacter),
      usedByShotIds: [],
      missing: !bibleRecord,
    };
    rows.set(id, row);
    return row;
  };

  // Keyed (or name-matchable) bible characters appear even when unused.
  for (const record of bible) {
    const name = text(record.name);
    const id = text(record.id) ?? text(outlineByName.get(name)?.id);
    if (id) add(id, record, outlineById.get(id) ?? outlineByName.get(name) ?? null);
  }
  // Proposal-selected characters with no bible row are real gaps, not noise.
  for (const id of seedIds) add(text(id), null, null);

  const resolve = raw => {
    const value = text(raw);
    if (!value) return null;
    const bibleRecord = bibleById.get(value);
    if (bibleRecord) {
      return add(value, bibleRecord, outlineById.get(value) ?? outlineByName.get(text(bibleRecord.name)) ?? null);
    }
    const outlineRecord = outlineById.get(value);
    if (outlineRecord) return add(value, bibleByName.get(text(outlineRecord.name)) ?? null, outlineRecord);
    const namedBibleRecord = bibleByName.get(value);
    const namedOutlineRecord = outlineByName.get(value);
    if (namedBibleRecord || namedOutlineRecord) {
      const id = text(namedBibleRecord?.id) ?? text(namedOutlineRecord?.id) ?? value;
      return add(id, namedBibleRecord ?? null, namedOutlineRecord ?? null);
    }
    return add(value, null, null);
  };

  return { rows, resolve };
}

/**
 * @param {object} shot
 * @param {object|null} view
 * @param {Map<string, object>} characterRows
 * @param {string|null} strategy
 * @param {Map<string, object>} viewMap
 */
function shotGaps(shot, view, characterRows, strategy, viewMap, legacy, packScope) {
  const gaps = [];
  // Legacy storyboards have no per-cut view fields; the implicit anchor is the
  // view, so they must never be painted as unbound.
  if (!legacy && !shot.viewId) {
    gaps.push({ code: "unbound_view", message: "未绑定机位视图" });
  } else if (!legacy && shot.explicitViewId) {
    if (!view) gaps.push({ code: "unapproved_view", message: "视图未批准或无资产" });
    else if (!view.approved) gaps.push({ code: "unapproved_view", message: view.status ? `视图状态：${view.status}` : "视图未批准或无资产" });
  } else if (view && !view.approved) {
    gaps.push({ code: "unapproved_view", message: "隐式锚图未批准" });
  }
  for (const characterId of shot.characterIds) {
    const row = characterRows.get(characterId);
    if (!row) continue;
    if (row.missing) {
      gaps.push({ code: "missing_character", message: `未找到角色档案：${characterId}`, characterId });
    } else if (strategy === "identity_refmod" && (packScope === null || packScope.has(characterId)) && row.packStatus !== "approved") {
      gaps.push({ code: "character_pack", message: `角色参考包未批准：${row.name}`, characterId });
    }
  }
  if (view?.approved && inventoryMismatch(view.visibleInventory, anchorInventoryFor(view, viewMap))) {
    gaps.push({ code: "inventory_mismatch", message: "可见物件与锚图清单不一致" });
  }
  return gaps;
}

/**
 * @param {{art: object, staging: object, viewMap: Map<string, object>, shots: Array<object>}} input
 */
function buildScenes({ art, staging, viewMap, shots }) {
  const scenes = new Map();
  const ensure = id => {
    if (!id || !SCENE_ID_PATTERN.test(id)) return null;
    if (!scenes.has(id)) scenes.set(id, { id, name: null, description: null, views: [], usedByShotIds: [] });
    return scenes.get(id);
  };

  for (const scene of array(art.scenes)) {
    const row = ensure(text(scene.id));
    if (!row) continue;
    row.name = text(scene.name) ?? row.name;
    row.description = text(scene.summary) ?? text(scene.description) ?? row.description;
  }
  for (const scene of array(staging.scenes)) ensure(text(scene.sceneId));
  for (const location of array(staging.locations)) {
    const row = ensure(text(location.sceneId));
    if (!row) continue;
    row.name = row.name ?? text(location.name);
    row.description = row.description ?? text(location.description) ?? text(location.summary);
  }
  for (const view of viewMap.values()) {
    const row = ensure(view.sceneId);
    if (row) row.views.push(view);
  }
  for (const shot of shots) {
    const row = ensure(shot.sceneId);
    if (row) row.usedByShotIds.push(shot.id);
  }

  return [...scenes.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(row => {
      row.views.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
      const anchor = row.views.find(isAnchorView) ?? null;
      return {
        id: row.id,
        name: row.name ?? row.id,
        description: row.description,
        anchor: anchor ? viewModel(anchor) : null,
        views: row.views.map(viewModel),
        usedByShotIds: [...row.usedByShotIds],
      };
    });
}

/**
 * Build the read-only visual design model.
 * @param {{
 *   storyboard?: object, referenceAssets?: object, characters?: object,
 *   art?: object, staging?: object, shotOutline?: object, outline?: object,
 *   proposal?: object
 * }} [input]
 * @returns {object}
 */
export function buildVisualDesignModel(input = {}) {
  const data = object(input);
  const storyboard = object(data.storyboard);
  const referenceAssets = object(data.referenceAssets);
  const charactersBible = object(data.characters);
  const art = object(data.art);
  const staging = object(data.staging);
  const shotOutline = object(data.shotOutline);
  const outline = object(data.outline);
  const proposalMetadata = object(object(data.proposal).metadata);
  const strategy = text(proposalMetadata.character_reference_strategy);
  const hasSelectedCharacterIds = Object.prototype.hasOwnProperty.call(proposalMetadata, "character_reference_ids");
  const selectedCharacterIds = array(proposalMetadata.character_reference_ids).map(text).filter(Boolean);
  // Present (including an explicit empty array) means only the selected ids
  // receive identity conditioning; absent means every cast character does.
  const packScope = hasSelectedCharacterIds ? new Set(selectedCharacterIds) : null;
  // An absent storyboard is empty, not "legacy": the hint should only appear
  // when there really is an old storyboard using implicit anchors.
  const hasStoryboard = array(storyboard.episodes).length > 0;
  const legacy = hasStoryboard && !hasStoryboardViewFields(storyboard);
  const diagnostics = [];

  const sceneMap = new Map();
  const stagingByScene = new Map();
  const stagingByPhysicalLocation = new Map();
  for (const scene of array(staging.scenes)) {
    const sceneId = text(scene.sceneId);
    if (!sceneId) continue;
    sceneMap.set(`${scene.ep}:${scene.scene}`, sceneId);
    if (!stagingByScene.has(sceneId)) stagingByScene.set(sceneId, scene);
  }
  for (const location of array(staging.locations)) {
    const sceneId = text(location.sceneId);
    const locationId = text(location.locationId);
    if (sceneId && locationId) stagingByPhysicalLocation.set(`${sceneId}::${locationId}`, location);
    else if (sceneId && !stagingByScene.has(sceneId)) stagingByScene.set(sceneId, location);
  }

  const narrativeById = new Map();
  for (const episode of array(shotOutline.episodes)) {
    for (const segment of array(episode.segments)) {
      const id = text(segment.id);
      if (id) narrativeById.set(id, segment);
    }
  }

  // Scene fallbacks for legacy storyboards that lack staging scene rows.
  const knownSceneIds = new Set();
  for (const row of array(referenceAssets.scene_images)) {
    const sceneId = text(row.scene_id);
    if (sceneId) knownSceneIds.add(sceneId);
  }
  for (const scene of array(art.scenes)) {
    const sceneId = text(scene.id);
    if (sceneId) knownSceneIds.add(sceneId);
  }
  for (const scene of array(staging.scenes)) {
    const sceneId = text(scene.sceneId);
    if (sceneId) knownSceneIds.add(sceneId);
  }
  for (const segment of narrativeById.values()) {
    const sceneId = text(segment.sceneId);
    if (sceneId) knownSceneIds.add(sceneId);
  }
  const singleSceneId = knownSceneIds.size === 1 ? [...knownSceneIds][0] : null;

  const viewMap = buildViews(array(storyboard.locationViews), array(referenceAssets.scene_images));
  const rawShots = [];
  const episodes = [];
  const explicitViewIds = new Set();
  const implicitViewIds = new Set();
  let segmentCount = 0;

  array(storyboard.episodes).forEach((episode, episodeIndex) => {
    const episodeNumber = Number(episode?.ep);
    const ep = Number.isFinite(episodeNumber) ? episodeNumber : episodeIndex + 1;
    const segments = [];
    let episodeShotIndex = 0;
    array(episode?.segments).forEach((segment, segmentIndex) => {
      segmentCount += 1;
      const segmentId = text(segment.id) ?? `E${pad2(ep)}-${pad2(segmentIndex + 1)}`;
      const narrative = narrativeById.get(text(segment.narrativeSegmentId)) ?? null;
      const sceneId = sceneMap.get(`${ep}:${segment.sceneIndex}`)
        ?? text(segment.sceneId)
        ?? text(narrative?.sceneId)
        ?? singleSceneId
        ?? null;
      const ambientMotion = text(segment.ambientMotion);
      const segmentH3Prompt = text(segment.h3Prompt);
      const narrativeSegment = narrative
        ? {
            id: text(narrative.id),
            summary: text(narrative.summary),
            beatRange: Array.isArray(narrative.beatRange) ? [...narrative.beatRange] : null,
            approxSeconds: Number.isFinite(Number(narrative.approxSeconds)) ? Number(narrative.approxSeconds) : null,
            sceneId: text(narrative.sceneId),
          }
        : null;
      const segmentShotIds = [];

      array(segment.cuts).forEach((cut, cutIndex) => {
        const index = ++episodeShotIndex;
        const id = shotId(ep, segmentId, cutIndex + 1);
        const explicitViewId = text(cut.locationViewId);
        const implicitViewId = !explicitViewId && legacy && sceneId ? `${sceneId}-V1` : null;
        const viewId = explicitViewId ?? implicitViewId;
        if (explicitViewId) explicitViewIds.add(explicitViewId);
        else if (implicitViewId) implicitViewIds.add(implicitViewId);
        segmentShotIds.push(id);
        rawShots.push({
          id,
          episode: ep,
          segmentId,
          index,
          sceneIndex: Number.isInteger(segment.sceneIndex) && segment.sceneIndex > 0 ? segment.sceneIndex : null,
          sceneId,
          locationId: text(cut.locationId) ?? text(segment.locationId),
          explicitViewId,
          implicitViewId,
          viewId,
          seconds: Number.isFinite(Number(cut.seconds)) ? Number(cut.seconds) : null,
          size: text(cut.size),
          sizeDetail: text(cut.sizeDetail),
          camera: text(cut.camera),
          frame: text(cut.frame),
          shot: text(cut.shot),
          cameraTrigger: text(cut.cameraTrigger),
          ambientMotion: text(cut.ambientMotion) ?? ambientMotion,
          h3Prompt: text(cut.h3Prompt) ?? segmentH3Prompt,
          lighting: text(cut.lighting) ?? (text(cut.locationId) ?? text(segment.locationId)
            ? text(stagingByPhysicalLocation.get(`${sceneId}::${text(cut.locationId) ?? text(segment.locationId)}`)?.lighting)
            : text(stagingByScene.get(sceneId)?.lighting)) ?? null,
          cast: array(cut.characters).map(text).filter(id => id && id !== "VO"),
          outfitContext: text(cut.outfit_context),
          outfits: array(cut.character_outfits)
            .map(binding => ({
              characterId: text(binding?.character_id),
              outfitId: text(binding?.outfit_id),
              variantId: text(binding?.variant_id),
              version: integer(binding?.version),
            }))
            .filter(binding => binding.characterId && binding.outfitId),
        });
      });

      segments.push({ id: segmentId, shotIds: segmentShotIds, ambientMotion, narrativeSegment });
    });
    episodes.push({ ep, segments });
  });

  // Explicitly referenced views with no declaration or reference row still
  // surface as unapproved placeholders. Legacy implicit anchors do not create
  // placeholder views, so an old storyboard is never painted red.
  for (const viewId of explicitViewIds) {
    if (viewMap.has(viewId)) continue;
    viewMap.set(viewId, emptyView(viewId, sceneIdFromViewId(viewId)));
    diagnostics.push({ code: "view_without_asset", message: `视图 ${viewId} 没有参考素材行或分镜声明。` });
  }
  for (const viewId of implicitViewIds) {
    if (!viewMap.has(viewId)) {
      diagnostics.push({ code: "implicit_anchor_missing", message: `旧分镜的隐式锚图 ${viewId} 没有参考素材。` });
    }
  }
  // Derived views usually only carry `visible_inventory`; expose the scene
  // anchor's inventory so the UI can compare both on every view row.
  for (const view of viewMap.values()) {
    view.anchorInventory = anchorInventoryFor(view, viewMap);
  }

  const refsByCharacter = new Map();
  for (const reference of array(referenceAssets.character_references)) {
    const characterId = text(reference.character_id);
    if (!characterId) continue;
    const refs = refsByCharacter.get(characterId) ?? [];
    refs.push(reference);
    refsByCharacter.set(characterId, refs);
  }
  const characterDirectory = buildCharacterDirectory(
    array(charactersBible.characters), array(outline.characters), strategy, refsByCharacter, selectedCharacterIds,
  );
  const characterRows = characterDirectory.rows;
  for (const shot of rawShots) {
    const characterIds = [];
    for (const raw of shot.cast) {
      const row = characterDirectory.resolve(raw);
      if (row && !characterIds.includes(row.id)) characterIds.push(row.id);
    }
    shot.characterIds = characterIds;
    for (const characterId of characterIds) {
      const row = characterRows.get(characterId);
      if (row) row.usedByShotIds.push(shot.id);
    }
  }

  for (const shot of rawShots) {
    shot.view = shot.viewId ? viewMap.get(shot.viewId) ?? null : null;
    if (shot.view) shot.view.usedByShotIds.push(shot.id);
  }
  const views = [...viewMap.values()];
  for (const shot of rawShots) {
    shot.gaps = shotGaps(shot, shot.view, characterRows, strategy, viewMap, legacy, packScope);
  }

  const shots = rawShots.map(shot => ({
    id: shot.id,
    episode: shot.episode,
    segmentId: shot.segmentId,
    index: shot.index,
    sceneIndex: shot.sceneIndex,
    seconds: shot.seconds,
    size: shot.size,
    sizeDetail: shot.sizeDetail,
    camera: shot.camera,
    frame: shot.frame,
    shot: shot.shot,
    cameraTrigger: shot.cameraTrigger,
    ambientMotion: shot.ambientMotion,
    h3Prompt: shot.h3Prompt,
    lighting: shot.lighting,
    viewId: shot.viewId,
    view: shot.view ? viewModel(shot.view) : null,
    sceneId: shot.sceneId ?? shot.view?.sceneId ?? null,
    characterIds: shot.characterIds,
    outfitContext: shot.outfitContext,
    outfits: shot.outfits,
    outfitStatus: shot.outfits.length ? "bound" : shot.outfitContext ? "intent" : "missing",
    gaps: shot.gaps,
  }));

  if (strategy && !CHARACTER_STRATEGIES.has(strategy)) {
    diagnostics.push({ code: "unknown_character_reference_strategy", message: `未识别人物参考策略：${strategy}` });
  } else if (!strategy) {
    diagnostics.push({ code: "character_reference_strategy_missing", message: "未记录人物参考策略；缺人物参考图只作提示，不计入缺口。" });
  }
  if (!array(referenceAssets.scene_images).length) {
    diagnostics.push({ code: "reference_assets_missing", message: "没有场景参考素材行；视图状态未知。" });
  }

  let unapprovedCharacters = 0;
  if (strategy === "identity_refmod") {
    let targets;
    if (hasSelectedCharacterIds) {
      targets = selectedCharacterIds.map(characterId => characterRows.get(characterId)).filter(Boolean);
    } else {
      const castIds = new Set(rawShots.flatMap(shot => shot.characterIds));
      targets = [...characterRows.values()].filter(row => castIds.has(row.id));
    }
    unapprovedCharacters = targets.filter(row => row.packStatus !== "approved").length;
  }

  const coverage = {
    shots: shots.length,
    segments: segmentCount,
    views: views.length,
    unbound: legacy ? 0 : shots.filter(shot => !shot.viewId).length,
    unapprovedViews: views.filter(view => !view.approved).length,
    orphanViews: views.filter(view => view.approved && !isAnchorView(view) && view.usedByShotIds.length === 0).length,
    unapprovedCharacters,
    inventoryMismatches: views.filter(view => inventoryMismatch(view.visibleInventory, anchorInventoryFor(view, viewMap))).length,
  };

  return {
    legacy,
    episodes,
    shots,
    views: views.map(viewModel),
    characters: [...characterRows.values()].map(row => ({
      id: row.id,
      name: row.name,
      role: row.role,
      outfits: row.outfits.map(outfit => ({ ...outfit })),
      packStatus: row.packStatus,
      usedByShotIds: [...row.usedByShotIds],
      missing: row.missing,
    })),
    scenes: buildScenes({ art, staging, viewMap, shots }),
    coverage,
    diagnostics,
  };
}

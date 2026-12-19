#!/usr/bin/env node

import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHtml } from "../../../short-drama/upstream/novel-staging/scripts/novel-staging.mjs";
import { EARLY_PACK_DIGESTS, hasEarlyProvenance, IMAGE_PROVENANCE, isSha256 } from "./character-reference-provenance.mjs";
import { semanticVerdict } from "../../../short-drama/upstream/semantic-review.mjs";
import { SHARED_WARDROBE_LAYOUT, resolveSharedWardrobeViews, validateLineageGraph, checkProposedEditDepth } from "./shared-wardrobe.mjs";
import { validateStoryboardH3Stability, validateStoryboardSceneViews } from "./storyboard-h3-stability.mjs";
import { approvedViewRegistry } from "./storyboard-view-contract.mjs";
import { validateScriptStage, validateScriptArt } from "./stage-script-validation.mjs";

export { validateStoryboardSceneViews } from "./storyboard-h3-stability.mjs";

function fail(message) { throw new Error(message); }
function assert(condition, message) { if (!condition) fail(message); }
function samePath(a, b) { return String(a).replaceAll("\\", "/") === String(b).replaceAll("\\", "/"); }

const CHARACTER_VIEW_ROLES = [
  "portrait_front", "portrait_side", "full_body_front_headless", "full_body_side_headless", "full_body_back_headed",
];
const SCENE_VIEW_ROLES = new Set(["establishing", "reverse_180", "axis", "main_wall", "high_angle_40", "connection"]);
const ANCHOR_STATUSES = ["planned", "generated", "approved", "rejected"];
const isWardrobeId = value => typeof value === "string" && /^[a-z0-9][a-z0-9_-]*$/.test(value);

async function readJson(file) {
  return JSON.parse(await readFile(path.resolve(file), "utf8"));
}

function isProjectChild(root, file) {
  const relativePath = path.relative(root, file);
  return relativePath && relativePath !== ".." && !relativePath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativePath);
}

function projectFile(projectRoot, relativePath, label) {
  assert(typeof relativePath === "string" && relativePath.trim(), `${label} path is missing.`);
  assert(!path.win32.parse(relativePath).root && !relativePath.includes(":"), `${label} path must be project-relative.`);
  const root = path.resolve(projectRoot);
  const resolved = path.resolve(root, relativePath.replaceAll("\\", "/"));
  assert(isProjectChild(root, resolved), `${label} path escapes the project workspace.`);
  return resolved;
}

async function requireFile(projectRoot, relativePath, label, subdirectory) {
  if (subdirectory && typeof relativePath === "string") {
    assert(!relativePath.split(/[\\/]/).some((segment) => segment === "." || segment === ".."), `${label} contains a dot segment.`);
  }
  const absolutePath = projectFile(projectRoot, relativePath, label);
  if (subdirectory) {
    assert(relativePath.replaceAll("\\", "/").startsWith(`${subdirectory}/`) &&
      isProjectChild(path.resolve(projectRoot, subdirectory), absolutePath), `${label} must stay inside ${subdirectory}/.`);
  }
  const resolved = await realpath(absolutePath).catch(() => null);
  assert(resolved, `${label} file is missing: ${relativePath}`);
  const resolvedRoot = await realpath(projectRoot);
  assert(isProjectChild(resolvedRoot, resolved), `${label} path escapes the project workspace.`);
  if (subdirectory) {
    assert(isProjectChild(path.resolve(resolvedRoot, subdirectory), resolved), `${label} must resolve inside ${subdirectory}/.`);
  }
  const info = await stat(resolved).catch(() => null);
  assert(info?.isFile(), `${label} file is missing: ${relativePath}`);
  assert(info.size > 0, `${label} file is empty: ${relativePath}`);
  return resolved;
}

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return sha256(bytes);
}

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

// Profile and style digests use compact UTF-8 JSON with recursively sorted object keys.
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const fields = Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
  return `{${fields.join(",")}}`;
}

export function visualIdentityDigest(profile) {
  const identity = profile?.visual_identity;
  assert(identity && [identity.face, identity.build, identity.hair].every((part) => typeof part?.text === "string" && part.text), "Visual identity is incomplete.");
  return sha256(canonicalJson({ face: identity.face.text, build: identity.build.text, hair: identity.hair.text, parameters: identity.parameters ?? {} }));
}

export function outfitDigest(outfit) {
  assert(outfit && typeof outfit.top === "string" && typeof outfit.bottom === "string" && Array.isArray(outfit.details), "Outfit visual description is incomplete.");
  return sha256(canonicalJson({ top: outfit.top, bottom: outfit.bottom, details: outfit.details, overrides: outfit.overrides ?? {} }));
}

export function variantDigest(variant) {
  const overrides = variant?.visual_overrides ?? {};
  assert(overrides && typeof overrides === "object" && !Array.isArray(overrides), "Variant visual overrides must be an object.");
  return sha256(canonicalJson(overrides));
}

export function resolveWardrobePack(referenceAssets, characterId, outfitId, variantId, version) {
  const records = (referenceAssets.character_references || []).filter((record) => record.character_id === characterId);
  assert(records.length === 1, `Character ${characterId} reference is missing or ambiguous.`);
  const outfits = (records[0].outfits || []).filter((outfit) => outfit.outfit_id === outfitId);
  assert(outfits.length === 1, `Character ${characterId} outfit ${outfitId} is missing or ambiguous.`);
  const variants = (outfits[0].variants || []).filter((variant) => variant.variant_id === variantId && variant.version === version);
  assert(variants.length === 1, `Character ${characterId} outfit ${outfitId} version is missing or ambiguous.`);
  return { record: records[0], baseline: records[0].identity_baseline, outfit: outfits[0], variant: variants[0] };
}

function approvedGhostReview(variant) {
  const review = variant?.anchor_semantic_review;
  return review?.approved === true && review.image_sha256 === variant.anchor_sha256 &&
    (review.method === 'human' || (review.method === 'llm' && typeof review.model === 'string' && review.model.trim()));
}

async function validateBaselineStyleCompatibility({ projectRoot, checkpoint, profile, baseline, item, plan, planRef }) {
  const ref = checkpoint?.metadata?.review_artifacts?.wardrobe_baseline_style_compatibility;
  assert(['anchor','view'].includes(item.stage) && item.execution_tool === 'image_gen__imagegen' && isSha256(ref?.sha256), 'Shared wardrobe requires approved current identity baseline');
  const file = await requireFile(projectRoot, ref.path, 'Baseline style compatibility review');
  await verifyReferenceHash(file, ref.sha256, 'Baseline style compatibility review');
  const review = JSON.parse(await readFile(file, 'utf8'));
  const scopeMatches = item.stage === 'anchor' ? review.scope === 'original_identity_anchor_only' :
    review.scope === 'original_identity_garment_view_only' && review.role === item.role &&
    review.garment_sha256 === item.anchor_sha256 && review.garment_sha256 === item.inputs?.[1]?.sha256;
  assert(scopeMatches && review.user_approved_reuse === true &&
    review.character_id === profile.id && review.baseline_path === baseline.path && review.baseline_sha256 === baseline.sha256 &&
    review.identity_sha256 === item.identity_sha256 && review.source_style_sha256 === baseline.visual_style_sha256 &&
    review.target_style_sha256 === plan.visual_style_sha256 && review.approved_plan_sha256 === planRef.sha256 &&
    review.request_prompt_sha256 === item.source_prompt_sha256 && review.semantic_review?.method === 'llm' &&
    typeof review.semantic_review.model === 'string' && review.semantic_review.model.trim() && review.semantic_review.compatible === true &&
    typeof review.semantic_review.detail === 'string' && review.semantic_review.detail.trim(), 'Baseline style compatibility review does not match the request');
  const source = review.source_style_checkpoint;
  assert(isSha256(source?.sha256), 'Baseline style source checkpoint is missing');
  const sourceFile = await requireFile(projectRoot, source.path, 'Baseline style source checkpoint');
  await verifyReferenceHash(sourceFile, source.sha256, 'Baseline style source checkpoint');
  const history = JSON.parse(await readFile(sourceFile, 'utf8'));
  const originalStyle = history?.artifacts?.short_drama_reference_assets?.metadata?.character_reference_style;
  assert(originalStyle && sha256(canonicalJson(originalStyle)) === baseline.visual_style_sha256, 'Baseline original style evidence differs');
  const originalRecords = (history?.artifacts?.short_drama_reference_assets?.character_references || []).filter(row => row.character_id === profile.id);
  assert(originalRecords.length === 1, 'Baseline style source must include exactly one matching character');
  const historicalBaseline = originalRecords[0].identity_baseline;
  assert(historicalBaseline?.path === baseline.path && historicalBaseline?.sha256 === baseline.sha256,
    'Current identity baseline path and digest must match the historical checkpoint');
}

async function validateSharedGenerationRequest({ projectRoot, profile, baseline, variant, item, plan, planRef, record, checkpoint }) {
  const stages = ['identity', 'shared_portrait', 'anchor', 'view'];
  assert(stages.includes(item.stage) && item.character_id === profile?.id &&
    ['image_selector','image_gen__imagegen'].includes(item.execution_tool) && item.source_tool === item.execution_tool &&
    [item.preferred_tool,item.provider,item.model,item.aspect_ratio].every(value => typeof value === 'string' && value.trim()) &&
    (item.execution_tool !== 'image_gen__imagegen' || item.preferred_tool === 'image_gen__imagegen') &&
    matchesPrompt(item.source_prompt,item.source_prompt_sha256), 'Shared wardrobe plan item is invalid');
  assert(profile.visual_identity?.approval === 'approved' && item.identity_sha256 === visualIdentityDigest(profile), 'Shared wardrobe requires approved current visual identity');
  assert(canonicalJson(record.identity_baseline) === canonicalJson(baseline), 'Shared wardrobe identity inventory differs');
  if (item.stage === 'shared_portrait') assert(['portrait_front','portrait_side'].includes(item.role), 'Shared portrait role is invalid');
  if (item.stage === 'anchor' || item.stage === 'view') {
    assert(isWardrobeId(item.outfit_id) && isWardrobeId(item.variant_id) && Number.isInteger(item.version) && item.version > 0, 'Shared wardrobe outfit or variant is invalid');
    const outfits = (profile.outfits || []).filter(outfit => outfit.outfit_id === item.outfit_id);
    assert(outfits.length === 1 && outfits[0].approval === 'approved' && item.outfit_sha256 === outfitDigest(outfits[0]), 'Shared wardrobe requires approved current outfit');
    const saved = resolveWardrobePack({character_references:[record]},item.character_id,item.outfit_id,item.variant_id,item.version);
    assert(canonicalJson(saved.variant) === canonicalJson(variant) && item.variant_sha256 === variantDigest(variant), 'Shared wardrobe variant inventory differs');
  }
  const directory = `assets/images/characters/${item.character_id}`;
  assert(typeof item.output_path === 'string' && !item.output_path.split(/[\\/]/).some(segment => segment === '.' || segment === '..') && item.output_path.replaceAll('\\','/').startsWith(`${directory}/`), 'Shared wardrobe output must stay inside its character directory');
  const output = projectFile(projectRoot,item.output_path,'Shared wardrobe output');
  const physicalRoot = await realpath(projectRoot);
  const characterRoot = await realpath(path.resolve(projectRoot,directory));
  assert(characterRoot === path.resolve(physicalRoot,directory), 'Shared wardrobe character directory must not be a symlink');
  const parent = await realpath(path.dirname(output));
  assert(parent === characterRoot || isProjectChild(characterRoot,parent), 'Shared wardrobe output escapes character directory');
  assert(!await lstat(output).catch(error => {if (error.code === 'ENOENT') return null; throw error;}), 'Shared wardrobe output already exists');
  assert(Array.isArray(item.inputs), 'Shared wardrobe inputs are missing');
  if (item.stage === 'identity') {
    assert(item.inputs.length === 0, 'Identity origin must not have image inputs');
    return {valid:true,plan_sha256:planRef.sha256,output_path:item.output_path,edit_depth:0};
  }
  assert(!baseline?.stale, 'Shared wardrobe identity baseline is stale');
  assert(baseline?.status === 'approved' && baseline.identity_sha256 === item.identity_sha256 && baseline.sha256 === item.identity_baseline_sha256, 'Shared wardrobe requires approved current identity baseline');
  if (baseline.visual_style_sha256 !== plan.visual_style_sha256) {
    await validateBaselineStyleCompatibility({ projectRoot, checkpoint, profile, baseline, item, plan, planRef });
  }
  const roles = item.stage === 'view' ? ['edit_target','garment_reference'] : ['edit_target'];
  assert(item.inputs.length === roles.length && item.inputs.every((input,index) => input.role === roles[index]), 'Shared wardrobe input order or edit target is invalid');
  const useApprovedFront = item.stage === 'shared_portrait' && item.role === 'portrait_side' && item.source_policy === 'approved_front_portrait';
  if (useApprovedFront) {
    const front = record.shared_portraits?.portrait_front;
    assert(front?.status === 'approved' && front.approved === true && !front.stale && front.source_identity_baseline_sha256 === baseline.sha256, 'Shared portrait front must be approved and current');
    assert(item.inputs[0].path === front.path && item.inputs[0].sha256 === front.sha256 && item.inputs[0].lineage_node_id === front.lineage_node_id, 'Shared portrait input must match approved front');
    const frontNode = (record.generation_lineage?.nodes || []).find(node => node.id === front.lineage_node_id);
    assert(frontNode?.inputs?.length === 1 && frontNode.inputs[0].role === 'edit_target' && frontNode.inputs[0].node_id === baseline.lineage_node_id, 'Shared portrait front must derive directly from original identity baseline');
  } else {
    assert(item.inputs[0].path === baseline.path && item.inputs[0].sha256 === baseline.sha256 && item.inputs[0].lineage_node_id === baseline.lineage_node_id, 'Shared wardrobe edit target must be original identity baseline');
  }
  if (item.stage === 'view') {
    if (item.execution_tool === 'image_selector') assert(item.require_ordered_image_inputs === true, 'Shared wardrobe requires an enforced ordered image input contract');
    assert(['full_body_front_headless','full_body_side_headless','full_body_back_headed'].includes(item.role), 'Shared wardrobe garment view role is invalid');
    assert(!variant?.stale && !variant?.anchor_stale, 'Shared wardrobe anchor is stale');
    assert(variant?.anchor_status === 'approved' && approvedGhostReview(variant), 'Shared wardrobe needs approved ghost image review');
    assert(variant.anchor_sha256 === item.anchor_sha256 && variant.identity_sha256 === item.identity_sha256 && variant.outfit_sha256 === item.outfit_sha256 && variant.variant_sha256 === item.variant_sha256 && variant.identity_baseline_sha256 === baseline.sha256 && variant.visual_style_sha256 === plan.visual_style_sha256, 'Shared wardrobe approved anchor differs');
    const garment=item.inputs[1];
    assert(garment.path === variant.anchor_path && garment.sha256 === variant.anchor_sha256 && garment.lineage_node_id === variant.anchor_lineage_node_id, 'Shared wardrobe garment reference differs from approved anchor');
  }
  const nodes=record.generation_lineage?.nodes;
  assert(Array.isArray(nodes),'Shared wardrobe lineage is missing');
  const map=new Map(nodes.map(node=>[node.id,node])),cache=new Map();
  async function load(nodeId,visited=new Set()) {
    if(visited.has(nodeId))return;
    visited.add(nodeId);
    const node=map.get(nodeId);assert(node,`Shared wardrobe input node missing: ${nodeId}`);
    const file=await requireFile(projectRoot,node.path,`Shared wardrobe input ${nodeId}`,directory);
    cache.set(node.path,await readFile(file));
    for(const input of node.inputs || [])await load(input.node_id,visited);
  }
  for(const input of item.inputs){
    const node=map.get(input.lineage_node_id);
    assert(node && node.path === input.path && node.sha256 === input.sha256,'Shared wardrobe input lineage differs');
    await load(input.lineage_node_id);
  }
  const baseNode=map.get(baseline.lineage_node_id);
  if(baseNode?.operation==='origin') {
    assert(!baseline.source_image_path && !baseline.source_anchor_sha256 && !baseline.source_baseline_sha256, 'Edited baseline cannot be an origin');
    if(baseNode.origin_evidence?.kind==='text_generation') assert(baseNode.origin_evidence.source_tool===baseline.source_tool && baseNode.origin_evidence.prompt_sha256===baseline.source_prompt_sha256, 'Identity origin provenance differs');
  }
  if(item.stage==='view') {
    const anchorNode=map.get(variant.anchor_lineage_node_id);
    assert(anchorNode?.inputs?.length===1 && anchorNode.inputs[0].role==='edit_target' && anchorNode.inputs[0].node_id===baseline.lineage_node_id, 'Garment anchor source differs from identity baseline');
  }
  const editDepth=checkProposedEditDepth(nodes,item.inputs.map(input=>input.lineage_node_id),{readBytes:file=>cache.get(file)});
  return {valid:true,plan_sha256:planRef.sha256,output_path:item.output_path,edit_depth:editDepth};
}

async function approvedCharacterBible({ projectRoot, characters, profile, characterCheckpoint, visualDesignCheckpoint }) {
  const checkpoint = visualDesignCheckpoint ?? characterCheckpoint;
  if (!checkpoint) {
    fail("Wardrobe generation requires an approved character source: pass --visual-design-checkpoint or an approved --characters-checkpoint.");
  }
  if (visualDesignCheckpoint) {
    assert(checkpoint.stage === "visual_design", "Wardrobe visual-design checkpoint stage must be visual_design.");
    assert(checkpoint.artifacts?.short_drama_characters != null && checkpoint.artifacts?.short_drama_reference_assets != null,
      "Wardrobe visual-design checkpoint must include the character bible and reference inventory.");
  } else {
    assert(checkpoint.stage === "characters" && checkpoint.status === "completed" && checkpoint.human_approved === true, "An approved characters checkpoint is required.");
  }
  let bible = checkpoint.artifacts?.short_drama_characters;
  if (typeof bible === "string") bible = JSON.parse(await readFile(await requireFile(projectRoot, bible, "Approved character bible"), "utf8"));
  assert(bible && typeof bible === "object" && Array.isArray(bible.characters), "Approved character bible is missing or invalid.");
  if (characters !== undefined) assert(canonicalJson(bible) === canonicalJson(characters), "Character bible differs from the approved character source.");
  const approvedProfiles = (bible.characters || []).filter(row => row.id === profile?.id);
  assert(approvedProfiles.length === 1 && canonicalJson(approvedProfiles[0]) === canonicalJson(profile), "Approved character profile differs from the current request.");
  return bible;
}

async function validateLegacyBuiltinLineage({ projectRoot, record, baseline, variant, item }) {
  assert(Array.isArray(item.inputs), "Built-in wardrobe inputs are missing.");
  if (item.stage === "identity" && item.inputs.length === 0) {
    assert(!item.reference_path && !item.reference_sha256, "A new identity cannot declare an edit reference.");
    return 0;
  }
  assert(item.inputs.length === 1 && item.inputs[0]?.role === "edit_target", "Built-in wardrobe edits require exactly one input and one edit target.");
  const input = item.inputs[0];
  assert(input.path === item.reference_path && input.sha256 === item.reference_sha256 &&
    typeof input.lineage_node_id === "string" && input.lineage_node_id && isSha256(input.sha256),
  "Built-in wardrobe input must match the approved reference.");
  const nodes = record.generation_lineage?.nodes;
  assert(Array.isArray(nodes), "Built-in wardrobe input lineage is missing.");
  const byId = new Map(nodes.map(node => [node.id, node]));
  const node = byId.get(input.lineage_node_id);
  assert(node && node.path === input.path && node.sha256 === input.sha256, "Built-in wardrobe input lineage differs.");
  const directory = `assets/images/characters/${item.character_id}`;
  const bytes = new Map();
  async function load(id, visited = new Set()) {
    if (visited.has(id)) return;
    visited.add(id);
    const current = byId.get(id);
    assert(current, `Built-in wardrobe lineage input is missing: ${id}`);
    const file = await requireFile(projectRoot, current.path, `Built-in wardrobe lineage ${id}`, directory);
    bytes.set(current.path, await readFile(file));
    for (const source of current.inputs || []) await load(source.node_id, visited);
  }
  await load(input.lineage_node_id);
  if (input.path === baseline?.path) {
    if (baseline.source_image_path || baseline.source_image_sha256) {
      const parent = byId.get(node.inputs?.[0]?.node_id);
      assert(node.operation === "edit" && node.inputs?.length === 1 && node.inputs[0].role === "edit_target" &&
        parent?.path === baseline.source_image_path && parent?.sha256 === baseline.source_image_sha256,
      "Built-in wardrobe baseline lineage differs from its recorded source.");
    } else if (node.operation === "origin" && node.origin_evidence?.kind === "text_generation") {
      assert(node.origin_evidence.source_tool === baseline.source_tool &&
        node.origin_evidence.prompt_sha256 === baseline.source_prompt_sha256,
      "Built-in wardrobe baseline origin evidence differs.");
    }
  }
  if (input.path === variant?.anchor_path && variant.identity_baseline_sha256) {
    const parent = byId.get(node.inputs?.[0]?.node_id);
    assert(node.operation === "edit" && node.inputs?.length === 1 && node.inputs[0].role === "edit_target" &&
      parent?.path === baseline?.path && parent?.sha256 === variant.identity_baseline_sha256,
    "Built-in wardrobe anchor lineage differs from its recorded baseline.");
  }
  return checkProposedEditDepth(nodes, [input.lineage_node_id], { readBytes: file => bytes.get(file) });
}

async function validateIndividualSourceRevision({ projectRoot, record, baseline, outfit, item }) {
  assert(Number.isInteger(item.source_variant_version) && item.source_variant_version > 0 && item.source_variant_version < item.version,
    "Individual source revision needs an earlier source variant.");
  const sources = (outfit.variants || []).filter(row => row.variant_id === item.variant_id && row.version === item.source_variant_version);
  assert(sources.length === 1, "Individual source variant is missing or ambiguous.");
  const source = sources[0];
  assert(source.anchor_path === item.reference_path && source.anchor_sha256 === item.reference_sha256 && isSha256(source.identity_baseline_sha256),
    "Individual source variant differs from the approved edit input.");
  const nodes = record.generation_lineage?.nodes;
  assert(Array.isArray(nodes), "Individual source revision lineage is missing.");
  const byId = new Map(nodes.map(node => [node.id, node]));
  const sourceNode = byId.get(item.inputs?.[0]?.lineage_node_id), baselineNode = byId.get(baseline.lineage_node_id);
  assert(sourceNode?.path === source.anchor_path && sourceNode.sha256 === source.anchor_sha256 &&
    baselineNode?.path === baseline.path && baselineNode.sha256 === baseline.sha256,
  "Individual source revision lineage differs from its source or approved identity.");
  const parent = byId.get(sourceNode.inputs?.[0]?.node_id);
  assert(sourceNode.operation === "edit" && sourceNode.inputs?.length === 1 && sourceNode.inputs[0].role === "edit_target" &&
    parent?.sha256 === source.identity_baseline_sha256, "Individual source variant lineage differs from its identity source.");
  if (baseline.source_image_path || baseline.source_image_sha256) {
    const baselineParent = byId.get(baselineNode.inputs?.[0]?.node_id);
    assert(baselineNode.operation === "edit" && baselineNode.inputs?.length === 1 && baselineNode.inputs[0].role === "edit_target" &&
      baselineParent?.path === baseline.source_image_path && baselineParent?.sha256 === baseline.source_image_sha256,
    "Individual source revision approved identity lineage differs from its recorded source.");
  }
  const directory = `assets/images/characters/${item.character_id}`, cache = new Map();
  async function load(id, seen = new Set()) {
    if (seen.has(id)) return;
    seen.add(id);
    const node = byId.get(id);
    assert(node, `Individual source revision lineage input is missing: ${id}`);
    const file = await requireFile(projectRoot, node.path, `Individual source lineage ${id}`, directory);
    cache.set(node.path, await readFile(file));
    for (const input of node.inputs || []) await load(input.node_id, seen);
  }
  await load(sourceNode.id); await load(baselineNode.id);
  for (const id of [sourceNode.id, baselineNode.id]) validateLineageGraph(nodes, id, { readBytes: file => cache.get(file) });
  function original(node) {
    while (node.operation === "edit") {
      assert(node.inputs?.length === 1 && node.inputs[0].role === "edit_target", "Individual source revision forbids additional image inputs.");
      node = byId.get(node.inputs[0].node_id);
    }
    return node;
  }
  assert(original(sourceNode)?.id === original(baselineNode)?.id, "Individual source and approved identity must have the same origin.");
}

export async function validateWardrobeGenerationRequest({ projectRoot, characters, profile, baseline, variant, checkpoint, item, characterCheckpoint, visualDesignCheckpoint }) {
  const planRef = checkpoint?.metadata?.review_artifacts?.wardrobe_image_batch_plan;
  const approval = checkpoint?.metadata?.wardrobe_image_batch_approval;
  assert(approval?.user_approved === true && isSha256(planRef?.sha256) && approval.plan_sha256 === planRef.sha256, "An explicitly approved wardrobe plan is required.");
  assert(["reference_assets", "visual_design"].includes(checkpoint?.stage), "Wardrobe plan checkpoint must be a reference-assets or visual-design checkpoint.");
  if (checkpoint.project_id && (visualDesignCheckpoint?.project_id || characterCheckpoint?.project_id)) {
    assert((visualDesignCheckpoint ?? characterCheckpoint).project_id === checkpoint.project_id, "Wardrobe checkpoint and character approval belong to different projects.");
  }
  await approvedCharacterBible({ projectRoot, characters, profile, characterCheckpoint, visualDesignCheckpoint });
  const planFile = await requireFile(projectRoot, planRef.path, "Approved wardrobe plan");
  await verifyReferenceHash(planFile, planRef.sha256, "Approved wardrobe plan");
  const plan = JSON.parse(await readFile(planFile, "utf8"));
  const disclosedCost = Number.isFinite(plan.estimated_cost) && plan.estimated_cost >= 0;
  const undisclosedSessionCost = plan.estimated_cost === null && typeof plan.cost_note === "string" && plan.cost_note.trim() &&
    Array.isArray(plan.items) && plan.items.length > 0 && plan.items.every(row =>
      row.source_tool === "image_gen__imagegen" && row.execution_tool === "image_gen__imagegen" && row.preferred_tool === "image_gen__imagegen");
  assert(isSha256(plan.visual_style_sha256) && (disclosedCost || undisclosedSessionCost), "Approved wardrobe plan needs style and cost.");
  const proposalCheckpoint = await currentApprovedArtifact(projectRoot, "proposal", "proposal_packet");
  assert(["approved", "approved_with_changes"].includes(proposalCheckpoint.artifact.approval?.status), "An approved proposal is required for wardrobe generation.");
  const decisionLog = JSON.parse(await readFile(await requireFile(projectRoot, "decision_log.json", "Current decision log"), "utf8"));
  const approvedStyle = currentCharacterStyle(proposalCheckpoint.artifact, decisionLog);
  assert(approvedStyle && sha256(canonicalJson(approvedStyle)) === plan.visual_style_sha256, "Wardrobe style differs from the approved proposal.");
  assert(Array.isArray(plan.items) && plan.items.filter(row => canonicalJson(row) === canonicalJson(item)).length === 1, "Wardrobe request must exactly match one approved plan item.");
  let sharedInventory = checkpoint.artifacts?.short_drama_reference_assets;
  if (typeof sharedInventory === "string") sharedInventory = JSON.parse(await readFile(await requireFile(projectRoot, sharedInventory, "Current wardrobe inventory"), "utf8"));
  const sharedRecords = (sharedInventory?.character_references || []).filter(row => row.character_id === item.character_id);
  if (sharedRecords.length === 1 && sharedRecords[0].reference_layout === SHARED_WARDROBE_LAYOUT) {
    return validateSharedGenerationRequest({ projectRoot, profile, baseline, variant, checkpoint, item, plan, planRef, record: sharedRecords[0] });
  }
  const builtinSession = item.source_tool === "image_gen__imagegen" && item.execution_tool === "image_gen__imagegen" &&
    item.preferred_tool === "image_gen__imagegen" && ["built-in", "built-in image generation"].includes(item.provider);
  const selectorRoute = item.source_tool === "image_selector" && (!item.execution_tool || item.execution_tool === "image_selector");
  assert(["identity", "anchor", "view"].includes(item.stage) && item.character_id === profile?.id &&
    isWardrobeId(item.outfit_id) && isWardrobeId(item.variant_id) && Number.isInteger(item.version) && item.version > 0 &&
    (selectorRoute || builtinSession) && [item.preferred_tool, item.provider, item.model, item.aspect_ratio].every(value => typeof value === "string" && value.trim()) &&
    matchesPrompt(item.source_prompt, item.source_prompt_sha256), "Wardrobe plan item is invalid.");
  assert(profile.visual_identity?.approval === "approved" && item.identity_sha256 === visualIdentityDigest(profile), "Wardrobe requires the approved current visual identity.");
  const outfits = (profile.outfits || []).filter(outfit => outfit.outfit_id === item.outfit_id);
  assert(outfits.length === 1 && outfits[0].approval === "approved" && item.outfit_sha256 === outfitDigest(outfits[0]), "Wardrobe requires the approved current outfit.");
  assert(variant && variant.variant_id === item.variant_id && variant.version === item.version && item.variant_sha256 === variantDigest(variant), "Wardrobe requires the current variant visual specification.");
  let inventory = checkpoint.artifacts?.short_drama_reference_assets;
  if (typeof inventory === "string") inventory = JSON.parse(await readFile(await requireFile(projectRoot, inventory, "Current wardrobe inventory"), "utf8"));
  assert(inventory && typeof inventory === "object", "Current reference checkpoint lacks a wardrobe inventory.");
  const recorded = resolveWardrobePack(inventory, item.character_id, item.outfit_id, item.variant_id, item.version);
  assert(canonicalJson(recorded.baseline) === canonicalJson(baseline) && canonicalJson(recorded.variant) === canonicalJson(variant), "Wardrobe inventory differs from the current checkpoint.");
  const individualRevision = item.source_policy === "individual_source_revision";
  assert(item.source_policy === undefined || (individualRevision && builtinSession && item.stage === "anchor"), "Wardrobe source policy is invalid for this request.");
  const directory = `assets/images/characters/${item.character_id}`;
  assert(typeof item.output_path === "string" && !item.output_path.split(/[\\/]/).some(segment => segment === "." || segment === "..") &&
    item.output_path.replaceAll("\\", "/").startsWith(`${directory}/`), "Wardrobe output must stay inside its character directory.");
  const output = projectFile(projectRoot, item.output_path, "Wardrobe output");
  const characterRoot = await realpath(path.resolve(projectRoot, directory));
  const projectPhysicalRoot = await realpath(projectRoot);
  assert(characterRoot === path.resolve(projectPhysicalRoot, directory), "Wardrobe character directory must not resolve through a link elsewhere.");
  const parent = await realpath(path.dirname(output));
  assert(parent === characterRoot || isProjectChild(characterRoot, parent), "Wardrobe output parent must resolve inside its character directory.");
  assert(!await lstat(output).catch(error => { if (error.code === "ENOENT") return null; throw error; }), "Wardrobe output path already exists.");
  if (item.stage !== "identity") {
    assert(baseline?.status === "approved" && baseline.identity_sha256 === item.identity_sha256 &&
      baseline.visual_style_sha256 === plan.visual_style_sha256 && baseline.sha256 === item.identity_baseline_sha256, "Wardrobe requires an approved current identity baseline.");
    const image = await requireFile(projectRoot, baseline.path, "Approved identity baseline", directory);
    await verifyReferenceHash(image, baseline.sha256, "Approved identity baseline");
    if (item.stage === "anchor") {
      if (individualRevision) await validateIndividualSourceRevision({ projectRoot, record: recorded.record, baseline, outfit: recorded.outfit, item });
      else assert(item.reference_path === baseline.path && item.reference_sha256 === baseline.sha256, "Wardrobe anchor reference must match the approved identity baseline.");
    }
  }
  if (item.stage === "view") {
    assert(variant?.anchor_status === "approved" && variant.anchor_sha256 === item.anchor_sha256 &&
      variant.identity_sha256 === item.identity_sha256 && variant.outfit_sha256 === item.outfit_sha256 && variant.variant_sha256 === item.variant_sha256 &&
      variant.identity_baseline_sha256 === baseline.sha256 && variant.visual_style_sha256 === plan.visual_style_sha256,
      "Wardrobe requires an approved current anchor.");
    const image = await requireFile(projectRoot, variant.anchor_path, "Approved wardrobe anchor", directory);
    await verifyReferenceHash(image, variant.anchor_sha256, "Approved wardrobe anchor");
    assert(item.reference_path === variant.anchor_path && item.reference_sha256 === variant.anchor_sha256, "Wardrobe view reference must match the approved anchor.");
  }
  const editDepth = builtinSession ? await validateLegacyBuiltinLineage({ projectRoot, record: recorded.record, baseline, variant, item }) : undefined;
  return { valid: true, plan_sha256: planRef.sha256, output_path: item.output_path, ...(editDepth === undefined ? {} : { edit_depth: editDepth }) };
}

export async function validateWardrobeSessionResult({ projectRoot, checkpoint }) {
  assert(checkpoint?.stage === "visual_design" && checkpoint.status === "in_progress", "A current in-progress visual-design checkpoint is required.");
  const refs = checkpoint.metadata?.review_artifacts || {};
  async function readBound(name) {
    const ref = refs[name];
    assert(isSha256(ref?.sha256), `Wardrobe session ${name} reference is missing.`);
    const file = await requireFile(projectRoot, ref.path, `Wardrobe session ${name}`);
    await verifyReferenceHash(file, ref.sha256, `Wardrobe session ${name}`);
    return JSON.parse(await readFile(file, "utf8"));
  }
  const approval = checkpoint.metadata?.wardrobe_session_plan_approval;
  assert(approval?.user_approved === true && approval.plan_sha256 === refs.wardrobe_session_plan?.sha256,
    "An approved wardrobe session plan is required.");
  const stylePlanKey = refs.wardrobe_session_style_plan ? "wardrobe_session_style_plan" : "wardrobe_image_batch_plan";
  const [plan, result, imageApproval, lineage, previousPlan] = await Promise.all([
    readBound("wardrobe_session_plan"), readBound("wardrobe_session_result"),
    readBound("wardrobe_session_approval"), readBound("wardrobe_session_lineage"), readBound(stylePlanKey),
  ]);
  assert(plan.status === "approved" && plan.scope === "single_sample_only" && plan.image_count === 1 &&
    plan.source_tool === "image_gen__imagegen" && plan.execution_tool === plan.source_tool &&
    ["built-in", "built-in image generation"].includes(plan.provider) && typeof plan.model === "string" && plan.model.trim() &&
    matchesPrompt(plan.prompt, plan.prompt_sha256), "Wardrobe session plan item is invalid.");
  assert((Number.isFinite(plan.cost_usd) && plan.cost_usd >= 0) ||
    (plan.cost_usd === null && typeof plan.cost_note === "string" && plan.cost_note.trim()), "Wardrobe session cost is missing.");
  assert(plan.previous_plan === refs[stylePlanKey].path, "Wardrobe session previous style plan differs.");
  const proposal = (await currentApprovedArtifact(projectRoot, "proposal", "proposal_packet")).artifact;
  const decisionLog = JSON.parse(await readFile(await requireFile(projectRoot, "decision_log.json", "Current decision log"), "utf8"));
  const style = currentCharacterStyle(proposal, decisionLog);
  assert(style && previousPlan.visual_style_sha256 === sha256(canonicalJson(style)), "Wardrobe session style differs from the approved proposal.");
  assert(result.character_id === plan.character_id && result.path === plan.output_path && isSha256(result.sha256) &&
    result.source_tool === plan.source_tool && result.provider === plan.provider && result.model === plan.model &&
    result.prompt === plan.prompt && result.prompt_sha256 === plan.prompt_sha256 &&
    result.plan?.path === refs.wardrobe_session_plan.path && result.plan?.sha256 === refs.wardrobe_session_plan.sha256,
  "Wardrobe session result differs from its approved plan.");
  assert(plan.reference_role === "sole_edit_target" && Array.isArray(result.inputs) && result.inputs.length === 1 &&
    result.inputs[0].role === "sole_edit_target" && result.inputs[0].path === plan.reference_path &&
    result.inputs[0].sha256 === plan.reference_sha256, "Wardrobe session must use the approved single input.");
  assert(imageApproval.user_approved === true && imageApproval.character_id === plan.character_id &&
    imageApproval.path === result.path && imageApproval.sha256 === result.sha256, "Wardrobe session image approval differs.");
  const directory = `assets/images/characters/${plan.character_id}`;
  const output = await requireFile(projectRoot, result.path, "Wardrobe session image", directory);
  await verifyReferenceHash(output, result.sha256, "Wardrobe session image");
  const inventory = await checkpointArtifact(projectRoot, checkpoint.artifacts?.short_drama_reference_assets, "Wardrobe session inventory");
  const records = (inventory?.character_references || []).filter(row => row.character_id === plan.character_id);
  assert(records.length === 1, "Wardrobe session character is missing or ambiguous.");
  const priorBaselines = records[0].previous_identity_baselines;
  assert(priorBaselines === undefined || Array.isArray(priorBaselines), "Wardrobe session baseline history is invalid.");
  const sources = [records[0].identity_baseline, ...(priorBaselines || [])].filter(row =>
    row?.path === plan.reference_path && row.sha256 === plan.reference_sha256);
  assert(sources.length === 1, "Wardrobe session source differs from the recorded baseline.");
  const baseline = sources[0];
  const nodes = lineage.nodes;
  assert(Array.isArray(nodes), "Wardrobe session lineage is missing.");
  const byId = new Map(nodes.map(node => [node.id, node]));
  const inputNode = byId.get(lineage.input_node_id), outputNode = byId.get(lineage.output_node_id);
  assert(inputNode?.path === plan.reference_path && inputNode.sha256 === plan.reference_sha256 &&
    outputNode?.path === result.path && outputNode.sha256 === result.sha256 && outputNode.operation === "edit" &&
    outputNode.inputs?.length === 1 && outputNode.inputs[0].role === "edit_target" && outputNode.inputs[0].node_id === inputNode.id,
  "Wardrobe session lineage differs from the approved input and output.");
  if (baseline.source_image_path || baseline.source_image_sha256) {
    const parent = byId.get(inputNode.inputs?.[0]?.node_id);
    assert(inputNode.operation === "edit" && inputNode.inputs?.length === 1 && inputNode.inputs[0].role === "edit_target" &&
      parent?.path === baseline.source_image_path && parent?.sha256 === baseline.source_image_sha256,
    "Wardrobe session baseline lineage differs from its recorded source.");
  }
  const cache = new Map();
  for (const node of nodes) {
    const file = await requireFile(projectRoot, node.path, `Wardrobe session lineage ${node.id}`, directory);
    cache.set(node.path, await readFile(file));
  }
  const checked = validateLineageGraph(nodes, lineage.output_node_id, { readBytes: file => cache.get(file) });
  let origin = inputNode;
  while (origin.operation === "edit") origin = checked.nodesById.get(origin.inputs[0].node_id);
  assert(origin?.operation === "origin", "Wardrobe session origin is missing.");
  const sourceRef = lineage.original_checkpoint;
  assert(isSha256(sourceRef?.sha256), "Wardrobe session original checkpoint evidence is missing.");
  const sourceFile = await requireFile(projectRoot, sourceRef.path, "Wardrobe session original checkpoint");
  await verifyReferenceHash(sourceFile, sourceRef.sha256, "Wardrobe session original checkpoint");
  const historical = JSON.parse(await readFile(sourceFile, "utf8"));
  const historicalAssets = await checkpointArtifact(projectRoot, historical.artifacts?.short_drama_reference_assets, "Historical wardrobe inventory");
  const originalRecords = (historicalAssets?.character_references || []).filter(row => row.character_id === plan.character_id);
  const original = originalRecords[0]?.identity_baseline;
  assert(historical.stage === "characters" && originalRecords.length === 1 && original?.path === origin.path && original.sha256 === origin.sha256 &&
    !original.source_image_path && !original.source_anchor_sha256 && !original.source_baseline_sha256 &&
    origin.origin_evidence?.kind === "text_generation" && origin.origin_evidence.source_tool === original.source_tool &&
    origin.origin_evidence.prompt_sha256 === original.source_prompt_sha256,
  "Wardrobe session origin evidence differs from the historical identity.");
  return { valid: true, character_id: plan.character_id, path: result.path, sha256: result.sha256, edit_depth: checked.depth };
}

async function verifyReferenceHash(file, expectedHash, label) {
  assert(await sha256File(file) === expectedHash, `${label} file hash differs from its approved SHA-256.`);
}

async function currentApprovedArtifact(projectRoot, stage, artifactName) {
  const checkpoint = JSON.parse(await readFile(await requireFile(projectRoot, `checkpoint_${stage}.json`, `Current ${stage} checkpoint`), "utf8"));
  assert(checkpoint.stage === stage && checkpoint.status === "completed" && checkpoint.human_approved === true, `An approved ${stage} checkpoint is required.`);
  let artifact = checkpoint.artifacts?.[artifactName];
  if (typeof artifact === "string") artifact = JSON.parse(await readFile(await requireFile(projectRoot, artifact, `Approved ${artifactName}`), "utf8"));
  assert(artifact && typeof artifact === "object", `Approved ${stage} checkpoint lacks ${artifactName}.`);
  return { checkpoint, artifact };
}

async function currentApprovedCheckpoint(projectRoot, stage) {
  const checkpoint = JSON.parse(await readFile(await requireFile(projectRoot, `checkpoint_${stage}.json`, `Current ${stage} checkpoint`), "utf8"));
  assert(checkpoint.stage === stage && checkpoint.status === "completed" && checkpoint.human_approved === true, `An approved ${stage} checkpoint is required.`);
  return checkpoint;
}

async function checkpointArtifact(projectRoot, value, label) {
  if (typeof value !== "string") return value;
  return JSON.parse(await readFile(await requireFile(projectRoot, value, label), "utf8"));
}

// Mid-stage wardrobe generation runs while visual_design is still in_progress,
// so only the stage identity is enforced; artifacts are bound by content.
async function currentVisualDesignCheckpoint(projectRoot) {
  const checkpoint = JSON.parse(await readFile(await requireFile(projectRoot, "checkpoint_visual_design.json", "Current visual_design checkpoint"), "utf8"));
  assert(checkpoint.stage === "visual_design", "Current visual_design checkpoint stage must be visual_design.");
  return checkpoint;
}

async function approvedArtifactIfPresent(projectRoot, stage, artifactName) {
  const checkpointPath = path.resolve(projectRoot, `checkpoint_${stage}.json`);
  try {
    await stat(checkpointPath);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  return (await currentApprovedArtifact(projectRoot, stage, artifactName)).artifact;
}

// Approved staging is authoritative; the approved script fills any gap so a
// storyboard can be checked even before its location anchors land.
function storyboardSceneMap({ staging, script } = {}) {
  const sceneMap = {};
  for (const scene of staging?.scenes || []) {
    if (Number.isInteger(scene?.ep) && Number.isInteger(scene?.scene) && typeof scene?.sceneId === "string" && scene.sceneId) {
      sceneMap[`${scene.ep}:${scene.scene}`] = scene.sceneId;
    }
  }
  for (const episode of script?.episodes || []) {
    (episode?.scenes || []).forEach((scene, index) => {
      const key = `${episode?.ep}:${index + 1}`;
      if (typeof scene?.sceneId === "string" && scene.sceneId && sceneMap[key] === undefined) sceneMap[key] = scene.sceneId;
    });
  }
  return sceneMap;
}

function episodeId(ep) { return `E${String(ep).padStart(2, "0")}`; }
function shotInventory(storyboard) {
  assert(Array.isArray(storyboard.episodes) && storyboard.episodes.length > 0, "Storyboard has no episodes.");
  const seenEpisodes = new Set();
  const seenShots = new Set();
  const episodes = storyboard.episodes.map((episode) => {
    const ep = Number(episode.ep);
    assert(Number.isInteger(ep) && ep > 0, "Storyboard episode id must be a positive integer.");
    const id = episodeId(ep);
    assert(!seenEpisodes.has(id), `Duplicate storyboard episode ${id}.`);
    seenEpisodes.add(id);
    const shots = [];
    for (const segment of episode.segments || []) {
      assert(typeof segment.id === "string" && segment.id.startsWith(`${id}-`), `Segment ${segment.id} does not belong to ${id}.`);
      for (let index = 0; index < (segment.cuts || []).length; index += 1) {
        const cut = segment.cuts[index];
        const shotId = `${segment.id}-C${String(index + 1).padStart(2, "0")}`;
        assert(!seenShots.has(shotId), `Duplicate storyboard shot ${shotId}.`);
        seenShots.add(shotId);
        assert(Number.isFinite(cut.seconds) && cut.seconds > 0, `Shot ${shotId} has no positive target duration.`);
        shots.push({ shotId, episodeId: id, ep, sceneIndex: segment.sceneIndex, segmentId: segment.id, cutIndex: index + 1, targetSeconds: Number(cut.seconds) });
      }
    }
    assert(shots.length > 0, `Storyboard episode ${id} has no cuts.`);
    return { ep, episodeId: id, shots };
  });
  return episodes;
}

export async function resolveApprovedStoryboardCut({ projectRoot, storyboard, checkpoint, approvedArtifact, shotId, context }) {
  let approved = approvedArtifact;
  if (approved !== undefined) {
    // Merged visual_design flow: the approved storyboard travels with the
    // visual_design checkpoint instead of a separate storyboard checkpoint.
    assert(approved && canonicalJson(approved) === canonicalJson(storyboard), "Storyboard differs from the approved visual-design artifact.");
  } else {
    assert(checkpoint?.stage === "storyboard" && checkpoint.status === "completed" && checkpoint.human_approved === true, "An approved storyboard checkpoint is required.");
    const current = await currentApprovedArtifact(projectRoot, "storyboard", "short_drama_storyboard");
    assert(canonicalJson(current.checkpoint) === canonicalJson(checkpoint), "Storyboard checkpoint differs from the current checkpoint.");
    approved = current.artifact;
    assert(approved && canonicalJson(approved) === canonicalJson(storyboard), "Storyboard differs from the approved checkpoint.");
  }
  if (context !== undefined) {
    for (const id of ["dialogue-fit", "h3-lang", "frame-prompt", "seedance-shot", "size-phrase"]) {
      assert(semanticVerdict(storyboard, id, context).ok === true, `Storyboard semantic review ${id} is missing, stale or failed.`);
    }
  }
  const inventory = shotInventory(storyboard);
  const shots = inventory.flatMap(episode => episode.shots).filter(shot => shot.shotId === shotId);
  assert(shots.length === 1, `Storyboard shot ${shotId} is missing or ambiguous.`);
  const shot = shots[0];
  const episode = storyboard.episodes.find(row => row.ep === shot.ep);
  const segment = episode.segments.find(row => row.id === shot.segmentId);
  return segment.cuts[shot.cutIndex - 1];
}

function isApproved(record) {
  return record.status === "approved" && record.approved === true;
}

// Anchor rows are establishing views or legacy single-row locations without a
// view id. Derived view rows (for example role=reverse_180) never qualify,
// even when they omit view_id.
function isAnchorRecord(record) {
  if (record.role !== undefined) return record.role === "establishing";
  if (record.view_id !== undefined) return record.view_id === `${record.scene_id}-V1`;
  return true;
}

function physicalLocationKey(sceneId, locationId) {
  if (locationId === undefined || locationId === null) return sceneId;
  assert(typeof locationId === 'string' && /^[a-z0-9][a-z0-9_-]*$/.test(locationId), `Invalid physical location identifier: ${locationId}`);
  return `${sceneId}::${locationId}`;
}

export function approvedAnchorsById(sceneImages) {
  const anchorsByScene = new Map();
  for (const record of sceneImages || []) {
    if (!isApproved(record) || !isAnchorRecord(record)) continue;
    const key = physicalLocationKey(record.scene_id, record.location_id);
    const list = anchorsByScene.get(key) || [];
    list.push(record);
    anchorsByScene.set(key, list);
  }
  return anchorsByScene;
}

function approvedSceneViews(sceneImages) {
  return (sceneImages || []).filter((record) => isApproved(record) && !isAnchorRecord(record));
}

function sceneViewSummary(record) {
  const summary = { scene_id: record.scene_id };
  if (record.location_id !== undefined) summary.location_id = record.location_id;
  if (record.view_id !== undefined) summary.view_id = record.view_id;
  if (record.role !== undefined) summary.role = record.role;
  summary.path = record.path;
  summary.sha256 = record.sha256;
  return summary;
}

function inventoryByName(entries, label, report) {
  const inventory = new Map();
  if (!Array.isArray(entries)) {
    report("inventory_invalid", `${label} must be an array.`);
    return inventory;
  }
  for (const entry of entries) {
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!name) {
      report("inventory_invalid", `${label} has an entry without a name.`);
      continue;
    }
    if (inventory.has(name)) {
      report("inventory_invalid", `${label} repeats ${name}.`);
      continue;
    }
    inventory.set(name, entry);
  }
  return inventory;
}

export function currentCharacterStyle(proposal, decisionLog) {
  const decision = (decisionLog.decisions || []).findLast((row) => (
    row.category === "style_selection" && row.subject === "Character reference visual style"
  ));
  const proposalStyle = proposal.metadata?.character_reference_style;
  if (!decision && proposalStyle === undefined) return undefined;
  assert(decision?.user_approved === true, "The latest style decision must be explicitly approved.");
  const style = decision?.style_details;
  assert(style && typeof style === "object" && !Array.isArray(style), "Character reference style requires a latest style decision with style_details.");
  assert(canonicalJson(proposalStyle) === canonicalJson(style), "Proposal character reference style differs from the latest style decision.");
  return style;
}

function requireImageProvenance(image, label, prefix = "") {
  for (const [field, valid] of Object.entries(IMAGE_PROVENANCE)) {
    const key = `${prefix}${field}`;
    assert(valid(image[key]), `${label} requires valid ${key} provenance.`);
  }
}

function requireEarlyProvenance(record, views, approved) {
  const label = `Character reference ${record.character_id}`;
  assert(/^C[0-9]{2}$/.test(record.character_id), `${label} has an invalid character ID.`);
  assert(ANCHOR_STATUSES.includes(record.anchor_status), `${label} requires a valid anchor_status for early provenance.`);
  for (const field of EARLY_PACK_DIGESTS) {
    assert(isSha256(record[field]), `${label} requires a valid ${field} digest.`);
  }
  requireImageProvenance(record, label, "anchor_");
  const hasAnchorFile = typeof record.anchor_path === "string" && record.anchor_path.trim() && isSha256(record.anchor_sha256);
  if (approved) {
    assert(record.anchor_status === "approved" && hasAnchorFile, `${label} requires an approved anchor with a path and SHA-256.`);
  } else if (record.anchor_status === "planned") {
    assert(!Object.hasOwn(record, "anchor_path") && !Object.hasOwn(record, "anchor_sha256"), `${label} planned anchor cannot have a file path or digest.`);
  } else {
    assert(hasAnchorFile, `${label} anchor requires a path and SHA-256.`);
  }
  if (views.length) {
    assert(record.anchor_status === "approved", `${label} needs an approved anchor before recording derived views.`);
    for (const view of views) {
      requireImageProvenance(view, `${label} ${view.role}`);
      assert(isSha256(view.source_anchor_sha256), `${label} ${view.role} requires a valid source_anchor_sha256 digest.`);
    }
  }
}

function matchesPrompt(prompt, promptHash) {
  return typeof prompt === "string" && prompt.length > 0 && sha256(prompt) === promptHash;
}

function hasStaleMarker(record, views) {
  return record.anchor_stale === true || record.stale === true || views.some((view) => view.stale === true);
}

function hasOutdatedProvenance(record, views, profile, styleHash, inventoryStyleHash) {
  if (!profile || record.source_character_sha256 !== sha256(canonicalJson(profile))) return true;
  if (!styleHash || styleHash !== inventoryStyleHash || record.visual_style_sha256 !== styleHash) return true;
  if (record.anchor_visual_style_sha256 !== styleHash || !matchesPrompt(record.anchor_source_prompt, record.anchor_source_prompt_sha256)) return true;
  return views.some((view) => view.source_anchor_sha256 !== record.anchor_sha256 ||
    view.visual_style_sha256 !== styleHash || !matchesPrompt(view.source_prompt, view.source_prompt_sha256));
}

async function resolveCharacterImages(projectRoot, record, views, directory) {
  const id = record.character_id;
  const images = views.map(({ path: imagePath, sha256, role }) => ({
    role, path: imagePath, sha256, label: `Character reference ${id} ${role}`,
  }));
  if (directory ? record.anchor_path !== undefined : record.anchor_path) {
    images.unshift({
      path: record.anchor_path,
      sha256: record.anchor_sha256,
      label: `Character anchor ${id}`,
      legacyUnhashedAnchor: !directory && !record.anchor_sha256,
    });
  }
  for (const image of images) {
    image.file = await requireFile(projectRoot, image.path, image.label, directory);
  }
  return images;
}

export async function validateSharedWardrobeRecord(projectRoot, record, profile, styleHash, inventoryStyleHash, selectedKeys) {
  const id = record.character_id;
  const directory = `assets/images/characters/${id}`;
  const baseline = record.identity_baseline;
  const nodes = record.generation_lineage?.nodes;
  assert(profile && baseline && Array.isArray(nodes), `Character ${id} shared identity lineage is missing`);
  const nodesById = new Map(nodes.map(node => [node.id, node]));
  const cache = new Map();
  async function loadAncestry(nodeId, visited = new Set()) {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const node = nodesById.get(nodeId);
    assert(node, `Lineage input node missing: ${nodeId}`);
    const file = await requireFile(projectRoot, node.path, `Lineage ${nodeId}`, directory);
    cache.set(node.path, await readFile(file));
    for (const input of node.inputs || []) await loadAncestry(input.node_id, visited);
  }
  async function checkNode(image, nodeId, label) {
    const node = nodesById.get(nodeId);
    assert(node && node.path === image.path && node.sha256 === image.sha256, `${label} lineage binding differs from image`);
    await loadAncestry(nodeId);
    validateLineageGraph(nodes, nodeId, {readBytes: file => cache.get(file)});
    return node;
  }
  async function checkBaseline() {
    assert(!baseline.stale, `Character ${id} baseline is stale`);
    requireImageProvenance(baseline, `Character ${id} identity baseline`);
    assert(matchesPrompt(baseline.source_prompt, baseline.source_prompt_sha256), `Character ${id} baseline prompt hash differs`);
    const node = await checkNode(baseline, baseline.lineage_node_id, `Character ${id} baseline`);
    if (node.operation === 'origin') {
      assert(!baseline.source_image_path && !baseline.source_anchor_sha256 && !baseline.source_baseline_sha256, `Character ${id} edited baseline cannot be an origin`);
      if (node.origin_evidence?.kind === 'text_generation') assert(node.origin_evidence.source_tool === baseline.source_tool && node.origin_evidence.prompt_sha256 === baseline.source_prompt_sha256, `Character ${id} origin provenance differs`);
    }
  }
  async function checkPortraits(requireComplete, compatible = false) {
    const portraits = record.shared_portraits || {};
    for (const role of ['portrait_front','portrait_side']) {
      const view = portraits[role];
      if (!view && !requireComplete) continue;
      assert(view && view.role === role, `Shared portrait missing or incorrect ${role}`);
      assert(!view.stale, `Shared portrait ${role} is stale`);
      requireImageProvenance(view, `Shared portrait ${role}`);
      assert(matchesPrompt(view.source_prompt,view.source_prompt_sha256), `Shared portrait ${role} prompt hash differs`);
      assert(view.source_identity_baseline_sha256 === baseline.sha256, `Shared portrait ${role} identity source differs`);
      const node = await checkNode(view, view.lineage_node_id, `Shared portrait ${role}`);
      let expectedParent = baseline.lineage_node_id;
      if (role === 'portrait_side' && view.source_policy === 'approved_front_portrait') {
        const front = portraits.portrait_front;
        assert(front?.status === 'approved' && front.approved === true && !front.stale && front.source_identity_baseline_sha256 === baseline.sha256, 'Shared portrait front must be approved and current');
        const frontNode = nodesById.get(front.lineage_node_id);
        assert(frontNode?.inputs?.length === 1 && frontNode.inputs[0].role === 'edit_target' && frontNode.inputs[0].node_id === baseline.lineage_node_id, 'Shared portrait front must derive directly from original identity baseline');
        expectedParent = front.lineage_node_id;
      }
      assert(node.inputs?.length === 1 && node.inputs[0].role === 'edit_target' && node.inputs[0].node_id === expectedParent, `Shared portrait ${role} identity target differs`);
      if (requireComplete) assert(view.status === 'approved' && view.approved === true && (view.visual_style_sha256 === styleHash || (compatible && view.visual_style_sha256 === baseline.visual_style_sha256)), `Shared portrait ${role} is not approved`);
    }
  }
  const approved = [], stale = [], errors = [];
  const profileOutfits = new Map((profile.outfits || []).map(outfit => [outfit.outfit_id, outfit]));
  const seen = new Set();
  let visitedVariant = false;
  for (const group of record.outfits || []) {
    assert(isWardrobeId(group.outfit_id) && !seen.has(group.outfit_id), `Character ${id} has duplicate or invalid outfit`);
    seen.add(group.outfit_id);
    const outfit = profileOutfits.get(group.outfit_id);
    assert(outfit, `Character ${id} outfit ${group.outfit_id} is missing from the character bible`);
    const variants = new Set();
    for (const variant of group.variants || []) {
      const key = `${id}/${group.outfit_id}/${variant.variant_id}/${variant.version}`;
      assert(isWardrobeId(variant.variant_id) && Number.isInteger(variant.version) && variant.version > 0 && !variants.has(key), `Wardrobe ${key} has duplicate or invalid variant`);
      variants.add(key);
      if (selectedKeys && !selectedKeys.has(key)) continue;
      visitedVariant = true;
      assert(ANCHOR_STATUSES.includes(variant.status) && typeof variant.approved === 'boolean' && (variant.status === 'approved') === variant.approved, `Wardrobe ${key} has inconsistent approval`);
      const isFinal = isApproved(variant);
      try {
        let compatible = false;
        if (isFinal && baseline.visual_style_sha256 !== styleHash && variant.style_compatibility_review) {
          const ref = variant.style_compatibility_review;
          const file = await requireFile(projectRoot, ref.path, 'Pack compatibility review');
          await verifyReferenceHash(file, ref.sha256, 'Pack compatibility review');
          const review = JSON.parse(await readFile(file, 'utf8'));
          const approvalFile = await requireFile(projectRoot, review.user_approval?.path, 'Pack user approval');
          await verifyReferenceHash(approvalFile, review.user_approval?.sha256, 'Pack user approval');
          const approval = JSON.parse(await readFile(approvalFile, 'utf8'));
          const images = [{role:'identity_baseline',path:baseline.path,sha256:baseline.sha256},{role:'garment_anchor',path:variant.anchor_path,sha256:variant.anchor_sha256},...resolveSharedWardrobeViews(record,variant).map(({role,path,sha256})=>({role,path,sha256}))];
          const visual=review.visual_review;
          assert(review.scope==='shared_wardrobe_pack_compatibility' && review.character_id===id && review.outfit_id===group.outfit_id && review.variant_id===variant.variant_id && review.version===variant.version && review.source_style_sha256===baseline.visual_style_sha256 && review.target_style_sha256===styleHash && canonicalJson(review.images)===canonicalJson(images) && visual?.method==='llm' && typeof visual.model==='string' && visual.model.trim() && visual.compatible===true && typeof visual.detail==='string' && visual.detail.trim() && approval.user_approved===true && approval.character_id===id && approval.outfit_id===group.outfit_id && approval.variant_id===variant.variant_id && approval.version===variant.version && canonicalJson(approval.images)===canonicalJson(images.slice(1)), `Wardrobe ${key} compatibility evidence differs`);
          compatible = true;
        }
        const views = variant.views || [];
        const hasImages = baseline.status !== 'planned' || variant.anchor_path || views.length || Object.keys(record.shared_portraits || {}).length;
        if (!hasImages && !isFinal) continue;
        await checkBaseline();
        await checkPortraits(isFinal, compatible);
        assert(!hasStaleMarker(variant, views), `Wardrobe ${key} is stale`);
        if (variant.anchor_path || isFinal) {
          requireImageProvenance(variant, `Wardrobe ${key} anchor`, 'anchor_');
          assert(matchesPrompt(variant.anchor_source_prompt, variant.anchor_source_prompt_sha256), `Wardrobe ${key} anchor prompt hash mismatch`);
          const anchorNode = await checkNode({path:variant.anchor_path,sha256:variant.anchor_sha256}, variant.anchor_lineage_node_id, `Wardrobe ${key} anchor`);
          assert(anchorNode.inputs?.length === 1 && anchorNode.inputs[0].role === 'edit_target' && anchorNode.inputs[0].node_id === baseline.lineage_node_id, `Wardrobe ${key} garment source differs`);
        }
        for (const view of views) {
          requireImageProvenance(view, `Wardrobe ${key} ${view.role}`);
          assert(matchesPrompt(view.source_prompt,view.source_prompt_sha256), `Wardrobe ${key} ${view.role} prompt hash differs`);
          assert(view.source_identity_baseline_sha256 === baseline.sha256 && view.source_anchor_sha256 === variant.anchor_sha256, `Wardrobe ${key} ${view.role} source differs`);
          const node = await checkNode(view, view.lineage_node_id, `Wardrobe ${key} ${view.role}`);
          assert(node.inputs?.length === 2 && node.inputs[0].role === 'edit_target' && node.inputs[0].node_id === baseline.lineage_node_id && node.inputs[1].role === 'garment_reference' && node.inputs[1].node_id === variant.anchor_lineage_node_id, `Wardrobe ${key} ${view.role} inputs differ`);
        }
        if (!isFinal) continue;
        const resolved = resolveSharedWardrobeViews(record, variant);
        const sourceHashes = [baseline.sha256, variant.anchor_sha256, ...resolved.map(view => view.sha256)];
        assert(sourceHashes.every(isSha256) && new Set(sourceHashes).size === 7, `Wardrobe ${key} requires seven distinct image hashes`);
        assert(baseline.status === 'approved' && profile.visual_identity?.approval === 'approved' && outfit.approval === 'approved', `Wardrobe ${key} requires approved identity and outfit`);
        assert(variant.anchor_status === 'approved' && approvedGhostReview(variant), `Wardrobe ${key} requires image-specific garment review`);
        assert(variant.identity_sha256 === visualIdentityDigest(profile) && baseline.identity_sha256 === variant.identity_sha256 && variant.outfit_sha256 === outfitDigest(outfit) && variant.variant_sha256 === variantDigest(variant), `Wardrobe ${key} identity or outfit differs`);
        assert(variant.identity_baseline_sha256 === baseline.sha256 && (baseline.visual_style_sha256 === styleHash || compatible) && styleHash === inventoryStyleHash && variant.visual_style_sha256 === styleHash && variant.anchor_visual_style_sha256 === styleHash, `Wardrobe ${key} baseline or style differs`);
        assert(resolved.every(view => view.status === 'approved' && view.approved === true && (view.visual_style_sha256 === styleHash || (compatible && ['portrait_front','portrait_side'].includes(view.role) && view.visual_style_sha256 === baseline.visual_style_sha256))), `Wardrobe ${key} requires approved current views`);
        approved.push({character_id:id,outfit_id:group.outfit_id,variant_id:variant.variant_id,version:variant.version});
      } catch (error) {
        if (selectedKeys) throw error;
        stale.push(key); errors.push({key,detail:String(error?.message || error)});
      }
    }
  }
  if (!visitedVariant && !selectedKeys && (baseline.status !== 'planned' || Object.keys(record.shared_portraits || {}).length)) {
    try {
      await checkBaseline();
      await checkPortraits(false);
    } catch (error) {
      const key = `${id}/__identity__`;
      stale.push(key); errors.push({key,detail:String(error?.message || error)});
    }
  }
  return {approved,stale,errors};
}

async function validateWardrobeRecord(projectRoot, record, profile, styleHash, inventoryStyleHash, selectedKeys) {
  if (record.reference_layout === SHARED_WARDROBE_LAYOUT) return validateSharedWardrobeRecord(projectRoot, record, profile, styleHash, inventoryStyleHash, selectedKeys);
  const id = record.character_id;
  const directory = `assets/images/characters/${id}`;
  const baseline = record.identity_baseline;
  assert(profile && baseline && ANCHOR_STATUSES.includes(baseline.status), `Character ${id} identity baseline is missing or invalid.`);
  assert(!("views" in record) && !("anchor_status" in record) && !("source_character_sha256" in record), `Character ${id} cannot mix legacy and wardrobe packs.`);
  const profileOutfits = new Map();
  for (const outfit of profile.outfits || []) {
    assert(isWardrobeId(outfit.outfit_id) && !profileOutfits.has(outfit.outfit_id), `Character ${id} has duplicate or invalid profile outfit.`);
    profileOutfits.set(outfit.outfit_id, outfit);
  }
  let baselineCurrent = false;
  let baselineError = null;
  if (baseline.status === "planned") {
    assert(!baseline.path && !baseline.sha256, `Character ${id} planned identity baseline cannot have an image.`);
  } else {
    try {
      requireImageProvenance(baseline, `Character ${id} identity baseline`);
      assert(isSha256(baseline.sha256) && isSha256(baseline.identity_sha256), `Character ${id} identity baseline requires image and identity SHA-256.`);
      const file = await requireFile(projectRoot, baseline.path, `Character ${id} identity baseline`, directory);
      await verifyReferenceHash(file, baseline.sha256, `Character ${id} identity baseline`);
      baselineCurrent = baseline.status === "approved" && profile.visual_identity?.approval === "approved" &&
        baseline.identity_sha256 === visualIdentityDigest(profile) && baseline.visual_style_sha256 === styleHash &&
        styleHash === inventoryStyleHash && matchesPrompt(baseline.source_prompt, baseline.source_prompt_sha256);
    } catch (error) {
      if (selectedKeys) throw error;
      baselineError = String(error?.message || error);
    }
  }
  const seenOutfits = new Set();
  const stale = [];
  const approved = [];
  const errors = [];
  for (const outfit of record.outfits || []) {
    assert(isWardrobeId(outfit.outfit_id) && !seenOutfits.has(outfit.outfit_id), `Character ${id} has duplicate or invalid outfit.`);
    seenOutfits.add(outfit.outfit_id);
    const source = profileOutfits.get(outfit.outfit_id);
    assert(source, `Character ${id} outfit ${outfit.outfit_id} is missing from the character bible.`);
    const seenVariants = new Set();
    for (const variant of outfit.variants || []) {
      const variantKey = JSON.stringify([variant.variant_id, variant.version]);
      assert(isWardrobeId(variant.variant_id) && Number.isInteger(variant.version) && variant.version > 0 && !seenVariants.has(variantKey), `Character ${id} outfit ${outfit.outfit_id} has duplicate or invalid variant.`);
      seenVariants.add(variantKey);
      const key = `${id}/${outfit.outfit_id}/${variant.variant_id}/${variant.version}`;
      if (selectedKeys && !selectedKeys.has(key)) continue;
      if (baselineError) {
        stale.push(key);
        errors.push({ key, detail: baselineError });
        continue;
      }
      assert(ANCHOR_STATUSES.includes(variant.status) && typeof variant.approved === "boolean" && (variant.status === "approved") === variant.approved, `Wardrobe ${key} has inconsistent approval.`);
      const views = variant.views || [];
      const isFinal = isApproved(variant);
      if (isFinal) {
        assert(baseline.status === "approved" && variant.anchor_status === "approved", `Wardrobe ${key} needs approved identity and anchor.`);
        assert(views.length === CHARACTER_VIEW_ROLES.length && CHARACTER_VIEW_ROLES.every(role => views.some(view => view.role === role)), `Wardrobe ${key} requires five distinct view roles.`);
        assert([variant.identity_sha256, variant.outfit_sha256, variant.variant_sha256, variant.identity_baseline_sha256, variant.visual_style_sha256].every(isSha256), `Wardrobe ${key} requires all source digests.`);
      }
      if (views.length) {
        assert(variant.anchor_status === "approved", `Wardrobe ${key} needs an approved anchor before derived views.`);
        for (const view of views) {
          requireImageProvenance(view, `Wardrobe ${key} ${view.role}`);
          assert(isSha256(view.source_anchor_sha256), `Wardrobe ${key} ${view.role} requires source anchor digest.`);
        }
      }
      if (variant.anchor_path || views.length || isFinal) {
        try {
          requireImageProvenance(variant, `Wardrobe ${key} anchor`, "anchor_");
          assert(isSha256(variant.anchor_sha256), `Wardrobe ${key} requires anchor digest.`);
          const images = await resolveCharacterImages(projectRoot, { ...variant, character_id: id }, views, directory);
          assert(new Set(images.map(image => image.file)).size === images.length, `Wardrobe ${key} requires distinct image paths.`);
          for (const image of images) await verifyReferenceHash(image.file, image.sha256, image.label);
        } catch (error) {
          if (selectedKeys) throw error;
          stale.push(key);
          errors.push({ key, detail: String(error?.message || error) });
          continue;
        }
      }
      if (!isFinal) continue;
      const current = baselineCurrent && source.approval === "approved" && variant.identity_sha256 === visualIdentityDigest(profile) &&
        variant.outfit_sha256 === outfitDigest(source) && variant.variant_sha256 === variantDigest(variant) && variant.identity_baseline_sha256 === baseline.sha256 &&
        variant.visual_style_sha256 === styleHash && variant.anchor_visual_style_sha256 === styleHash &&
        matchesPrompt(variant.anchor_source_prompt, variant.anchor_source_prompt_sha256) && !hasStaleMarker(variant, views) &&
        views.every(view => view.source_anchor_sha256 === variant.anchor_sha256 && view.visual_style_sha256 === styleHash && matchesPrompt(view.source_prompt, view.source_prompt_sha256));
      if (current) approved.push({ character_id: id, outfit_id: outfit.outfit_id, variant_id: variant.variant_id, version: variant.version });
      else stale.push(key);
    }
  }
  return { approved, stale, errors };
}

export async function validateReferenceAssets({ projectRoot, referenceAssets, art, characters, proposal, decisionLog, wardrobeScope, storyboard }) {
  assert(Array.isArray(art.scenes) && art.scenes.length > 0, "Art has no scene inventory.");
  assert(Array.isArray(referenceAssets.scene_images), "Reference assets have no scene image inventory.");
  const anchorsByScene = approvedAnchorsById(referenceAssets.scene_images);
  const views = approvedSceneViews(referenceAssets.scene_images);
  const sceneViews = {
    anchors: [...anchorsByScene.values()].flatMap((records) => records.map(sceneViewSummary)),
    views: views.map(sceneViewSummary),
    findings: [],
  };
  const report = (code, detail) => sceneViews.findings.push({ code, detail });
  const approvedAnchors = [...anchorsByScene.values()].flat();
  const anchorOwners = new Map();
  for (const anchor of approvedAnchors) {
    if (anchor.location_id === undefined || typeof anchor.sha256 !== 'string') continue;
    const owner = physicalLocationKey(anchor.scene_id, anchor.location_id);
    const prior = anchorOwners.get(anchor.sha256);
    if (prior && prior !== owner) report('duplicate_location_image', `Physical locations ${prior} and ${owner} reuse the same anchor image.`);
    anchorOwners.set(anchor.sha256, owner);
  }
  const sceneIds = new Set();
  const locationSpecs = [];
  const allowedLocations = new Set();
  const declaredViews = new Set();
  for (const scene of art.scenes) {
    const id = scene.id;
    assert(typeof id === "string" && !sceneIds.has(id), `Art has a duplicate or invalid scene ${id}.`);
    sceneIds.add(id);
    if (scene.locations === undefined) {
      locationSpecs.push({ id, key: id, locationId: null, anchorViewId: `${id}-V1` });
      allowedLocations.add(id);
      continue;
    }
    assert(Array.isArray(scene.locations) && scene.locations.length > 0, `Scene ${id} locations must be non-empty.`);
    assert(scene.locations.some(location => location?.anchor_view_id === `${id}-V1`), `Scene ${id} needs its primary anchor view ${id}-V1.`);
    for (const location of scene.locations) {
      const loc = location?.location_id, viewId = location?.anchor_view_id;
      assert(typeof loc === 'string' && /^[a-z0-9][a-z0-9_-]*$/.test(loc), `Scene ${id} has invalid location_id.`);
      assert(typeof viewId === 'string' && /^S[0-9]{2}-V[1-9][0-9]*$/.test(viewId) && viewId.startsWith(`${id}-`), `Scene ${id} has invalid anchor_view_id.`);
      const key = physicalLocationKey(id, loc);
      assert(!allowedLocations.has(key) && !declaredViews.has(viewId), `Scene ${id} repeats a location or anchor view.`);
      allowedLocations.add(key); declaredViews.add(viewId);
      locationSpecs.push({ id, key, locationId: loc, anchorViewId: viewId });
    }
  }
  const seenViewIds = new Set();
  for (const record of referenceAssets.scene_images) {
    if (!isApproved(record)) continue;
    const key = physicalLocationKey(record.scene_id, record.location_id);
    if (!sceneIds.has(record.scene_id) || !allowedLocations.has(key)) report('unknown_scene', `Approved scene location ${key} is not represented in art.`);
    if (record.view_id) {
      if (seenViewIds.has(record.view_id)) report('duplicate_view', `Approved view ${record.view_id} is duplicated.`);
      seenViewIds.add(record.view_id);
    }
  }
  for (const { id, key, locationId, anchorViewId } of locationSpecs) {
    const anchors = anchorsByScene.get(key) || [];
    const sceneViewRows = views.filter((view) => physicalLocationKey(view.scene_id, view.location_id) === key);
    if (anchors.length !== 1) {
      report(anchors.length > 1 ? "duplicate_anchor" : "missing_anchor", `Scene ${key} must have exactly one approved anchor; found ${anchors.length}.`);
    }
    for (const anchor of anchors) {
      const label = `Approved location image ${id}`;
      const file = await requireFile(projectRoot, anchor.path, label);
      await verifyReferenceHash(file, anchor.sha256, label);
      if (anchor.role !== undefined || anchor.view_id !== undefined) {
        if (anchor.role !== "establishing") report("anchor_role", `Anchor for scene ${id} requires role establishing.`);
        if (anchor.view_id !== anchorViewId) {
          report("anchor_view_id", `Anchor for scene ${key} must use view_id ${anchorViewId}; found ${anchor.view_id ?? "none"}.`);
        }
      }
      if (anchor.anchor_inventory === undefined && (anchor.view_id !== undefined || anchor.role !== undefined || sceneViewRows.length > 0)) {
        report("inventory_missing", `Anchor for scene ${id} requires anchor_inventory.`);
      }
    }
    if (anchors.length !== 1) continue;
    const anchor = anchors[0];
    const anchorInventory = anchor.anchor_inventory === undefined
      ? new Map()
      : inventoryByName(anchor.anchor_inventory, `Scene ${id} anchor_inventory`, report);
    for (const view of sceneViewRows) {
      const viewId = view.view_id ?? `${id}-?`;
      const label = `View ${viewId}`;
      if (typeof view.view_id !== "string" || !/^S[0-9]{2}-V[0-9]+$/.test(view.view_id) ||
        !view.view_id.startsWith(`${id}-`) || view.view_id === anchorViewId) {
        report("view_id", `${label} requires a scene-matching view_id such as ${id}-V2.`);
      }
      if (!SCENE_VIEW_ROLES.has(view.role)) {
        report("view_role", `${label} requires a supported camera role.`);
      }
      const file = await requireFile(projectRoot, view.path, `Approved scene view ${viewId}`);
      await verifyReferenceHash(file, view.sha256, `Approved scene view ${viewId}`);
      const derived = view.derived_from;
      if (!derived || typeof derived !== "object" || !samePath(derived.path, anchor.path) || derived.sha256 !== anchor.sha256 ||
        (derived.view_id !== undefined && derived.view_id !== anchorViewId)) {
        report("derived_from", `${label} must derive from the current approved anchor ${anchorViewId}.`);
      }
      if (view.edit_depth !== 1) report("edit_depth", `${label} must declare edit_depth 1.`);
      if (view.generation_mode !== "edit") report("generation_mode", `${label} must use generation_mode edit.`);
      const secondaryInputs = Array.isArray(view.secondary_inputs) && view.secondary_inputs.length <= 1 ? view.secondary_inputs : [];
      const secondaryInventories = secondaryInputs.map((input) => {
        const secondaryAnchor = approvedAnchors.find((candidate) => samePath(candidate.path, input?.path) && candidate.sha256 === input?.sha256);
        if (!secondaryAnchor || secondaryAnchor.anchor_inventory === undefined) return new Map();
        return inventoryByName(secondaryAnchor.anchor_inventory, `${label} secondary anchor inventory`, report);
      });
      const compareInventory = (name, entry, source, sourceLabel) => {
        if (!source) {
          report("inventory_unknown", `${label} lists ${name}, which is absent from the anchor inventory.`);
        } else if (Number.isFinite(entry.count) && Number.isFinite(source.count) && entry.count > source.count) {
          report("inventory_exceeds_anchor", `${label} lists ${entry.count} ${name}, but ${sourceLabel} only has ${source.count}.`);
        }
      };
      if (view.visible_inventory === undefined) {
        report("inventory_missing", `${label} requires visible_inventory.`);
      } else {
        const visible = inventoryByName(view.visible_inventory, `${label} visible_inventory`, report);
        for (const [name, entry] of visible) {
          const primaryEntry = anchorInventory.get(name);
          if (primaryEntry) {
            compareInventory(name, entry, primaryEntry, `the anchor`);
            continue;
          }
          const secondaryEntry = secondaryInventories.map((inventory) => inventory.get(name)).find(Boolean);
          compareInventory(name, entry, secondaryEntry, `the secondary anchor`);
        }
      }
      if (view.secondary_inputs !== undefined) {
        const inputs = Array.isArray(view.secondary_inputs) ? view.secondary_inputs : null;
        if (!inputs || inputs.length > 1) {
          report("secondary_inputs", `${label} accepts at most one secondary input.`);
        } else {
          for (const input of inputs) {
            if (!approvedAnchors.some((candidate) => samePath(candidate.path, input?.path) && candidate.sha256 === input?.sha256)) {
              report("secondary_inputs", `${label} secondary input must reference an approved anchor.`);
            }
          }
        }
      }
    }
  }
  if (storyboard) {
    const referenced = new Set();
    const approvedViews = approvedViewRegistry(referenceAssets);
    for (const episode of storyboard.episodes || []) {
      for (const segment of episode?.segments || []) {
        for (const cut of segment?.cuts || []) {
          if (typeof cut?.locationViewId !== "string" || !cut.locationViewId) continue;
          referenced.add(cut.locationViewId);
          const approved = approvedViews.get(cut.locationViewId);
          if (!approved) {
            report("unapproved_view", `Cut references view ${cut.locationViewId}, which has no approved reference-asset row.`);
            continue;
          }
          if ((approved.location_id !== undefined || cut.locationId !== undefined) && approved.location_id !== cut.locationId) {
            report('location_mismatch', `Cut view ${cut.locationViewId} does not match physical location ${cut.locationId ?? '(missing)'}.`);
          }
          const sceneId = /^S\d{2}-/.test(cut.locationViewId) ? cut.locationViewId.slice(0, 3) : null;
          if (sceneId && typeof approved.scene_id === "string" && approved.scene_id && approved.scene_id !== sceneId) {
            report("scene_mismatch", `View ${cut.locationViewId} is registered under scene ${approved.scene_id}.`);
          }
        }
      }
    }
    for (const view of views) {
      if (typeof view.view_id === "string" && view.view_id && !referenced.has(view.view_id)) {
        report("orphan_view", `View ${view.view_id} is registered but no storyboard cut references it.`);
      }
    }
  }

  const style = currentCharacterStyle(proposal, decisionLog);
  const inventoryStyle = referenceAssets.metadata?.character_reference_style;
  const styleHash = style === undefined ? undefined : sha256(canonicalJson(style));
  const inventoryStyleHash = inventoryStyle === undefined ? undefined : sha256(canonicalJson(inventoryStyle));
  const profiles = new Map((characters.characters || []).map((profile) => [profile.id, profile]));
  const characterIds = new Set();
  const staleCharacterIds = [];
  const wardrobeApproved = [];
  const wardrobeStale = [];
  const wardrobeErrors = [];
  let hasWardrobe = false;
  let approvedCharacterCount = 0;
  for (const record of referenceAssets.character_references || []) {
    const id = record.character_id;
    assert(typeof id === "string" && !characterIds.has(id), `Reference assets have a duplicate or invalid character ${id}.`);
    characterIds.add(id);
    if (wardrobeScope && !wardrobeScope.characterIds.includes(id)) continue;
    if (Object.hasOwn(record, "outfits")) {
      hasWardrobe = true;
      const result = await validateWardrobeRecord(projectRoot, record, profiles.get(id), styleHash, inventoryStyleHash,
        wardrobeScope ? new Set(wardrobeScope.keys) : null);
      wardrobeApproved.push(...result.approved);
      wardrobeStale.push(...result.stale);
      wardrobeErrors.push(...result.errors);
      if (result.approved.length) approvedCharacterCount += 1;
      continue;
    }
    const views = record.views || [];
    const approved = isApproved(record);
    const bound = hasEarlyProvenance(record, views);
    if (approved) {
      assert(views.length === CHARACTER_VIEW_ROLES.length && CHARACTER_VIEW_ROLES.every((role) => views.some((view) => view.role === role)),
        `Approved character reference ${id} must contain all five distinct view roles.`);
    }
    if (bound) requireEarlyProvenance(record, views, approved);
    const directory = bound ? `assets/images/characters/${id}` : undefined;
    const images = bound || approved ? await resolveCharacterImages(projectRoot, record, views, directory) : [];
    if (approved) {
      const requiredImages = bound ? images : images.filter((image) => image.role);
      const paths = new Set(requiredImages.map((image) => image.file));
      const requiredPaths = bound ? "six distinct image paths" : "five distinct view paths";
      assert(paths.size === requiredImages.length, `Approved character reference ${id} must have ${requiredPaths}.`);
    }
    if (hasStaleMarker(record, views) || (bound && hasOutdatedProvenance(record, views, profiles.get(id), styleHash, inventoryStyleHash))) {
      staleCharacterIds.push(id);
      continue;
    }
    if (!approved) continue;
    for (const image of images) {
      if (!image.legacyUnhashedAnchor) await verifyReferenceHash(image.file, image.sha256, image.label);
    }
    if (record.asset_json_path) await requireFile(projectRoot, record.asset_json_path, `Character asset metadata ${id}`);
    approvedCharacterCount += 1;
  }
  return { scene_count: sceneIds.size, approved_character_count: approvedCharacterCount, stale_character_ids: staleCharacterIds, scene_views: sceneViews,
    ...(hasWardrobe ? { approved_wardrobe_packs: wardrobeApproved, stale_wardrobe_keys: wardrobeStale, invalid_wardrobe_packs: wardrobeErrors } : {}) };
}

export async function resolveShotWardrobeBindings({ cut, characters, referenceAssets, strategy, projectRoot, art, proposal, decisionLog, approvedArtifacts }) {
  assert(["identity_refmod", "text_only"].includes(strategy), "Shot requires an approved character reference strategy.");
  const proposalCheckpoint = JSON.parse(await readFile(await requireFile(projectRoot, "checkpoint_proposal.json", "Current proposal checkpoint"), "utf8"));
  assert(proposalCheckpoint.stage === "proposal" && proposalCheckpoint.status === "completed" && proposalCheckpoint.human_approved === true, "An approved proposal checkpoint is required.");
  let approvedProposal = proposalCheckpoint.artifacts?.proposal_packet;
  if (typeof approvedProposal === "string") approvedProposal = JSON.parse(await readFile(await requireFile(projectRoot, approvedProposal, "Approved proposal"), "utf8"));
  assert(approvedProposal && canonicalJson(approvedProposal) === canonicalJson(proposal) && ["approved", "approved_with_changes"].includes(proposal.approval?.status) && proposal.metadata?.character_reference_strategy === strategy, "Proposal differs from the approved proposal or its strategy.");
  const currentDecisionLog = JSON.parse(await readFile(await requireFile(projectRoot, "decision_log.json", "Current decision log"), "utf8"));
  assert(canonicalJson(currentDecisionLog) === canonicalJson(decisionLog), "Decision log differs from the current project decision log.");
  const decision = (currentDecisionLog.decisions || []).findLast(row => row.category === "reference_conditioning_selection" && row.subject === "MiniMax H3 reusable-asset conditioning");
  assert(decision?.user_approved === true && decision.selected === (strategy === "identity_refmod" ? "project_refmod" : "native_ref2va"), "The latest approved conditioning decision does not match the proposal strategy.");
  // Merged visual_design flow supplies its approved artifacts directly; the
  // legacy stage checkpoints remain a fallback for pre-merge projects.
  const approvedCharacters = approvedArtifacts
    ? approvedArtifacts.characters
    : (await currentApprovedArtifact(projectRoot, "characters", "short_drama_characters")).artifact;
  assert(canonicalJson(approvedCharacters) === canonicalJson(characters), "Characters differ from the approved characters artifact.");
  if (strategy === "identity_refmod") {
    const approvedReferenceAssets = approvedArtifacts
      ? approvedArtifacts.reference_assets
      : (await currentApprovedArtifact(projectRoot, "reference_assets", "short_drama_reference_assets")).artifact;
    assert(canonicalJson(approvedReferenceAssets) === canonicalJson(referenceAssets), "Reference assets differ from the approved reference-assets artifact.");
  }
  assert(Array.isArray(cut?.characters), "Shot character list is missing.");
  const visible = cut.characters.filter(id => id !== "VO");
  assert(new Set(visible).size === visible.length, "Shot contains duplicate characters.");
  const bindings = cut.character_outfits ?? [];
  assert(Array.isArray(bindings), "Shot wardrobe bindings must be an array.");
  const bindingIds = new Set();
  for (const binding of bindings) {
    assert(binding && visible.includes(binding.character_id) && !bindingIds.has(binding.character_id), "Shot has duplicate or unexpected wardrobe binding.");
    bindingIds.add(binding.character_id);
  }
  const profiles = new Map();
  for (const profile of characters.characters || []) {
    assert(typeof profile.id === "string" && !profiles.has(profile.id), "Character bible has duplicate or missing IDs.");
    profiles.set(profile.id, profile);
  }
  const selectedIds = proposal?.metadata?.character_reference_ids;
  if (selectedIds !== undefined) assert(Array.isArray(selectedIds) && selectedIds.every(id => typeof id === "string"), "Selected character references must be an array of IDs.");
  const selectedBindings = bindings.filter(binding => !selectedIds || selectedIds.includes(binding.character_id));
  const validated = strategy === "identity_refmod" && selectedBindings.length
    ? await validateReferenceAssets({ projectRoot, referenceAssets, art, characters, proposal, decisionLog,
      wardrobeScope: { characterIds: visible.filter(id => !selectedIds || selectedIds.includes(id)),
        keys: selectedBindings.map(binding => `${binding.character_id}/${binding.outfit_id}/${binding.variant_id}/${binding.version}`) } }) : null;
  if (validated?.scene_views.findings.length) {
    fail(`Reference asset scene views are invalid: ${validated.scene_views.findings[0].detail}`);
  }
  let catalog;
  const output = [];
  for (const id of visible) {
    const profile = profiles.get(id);
    assert(profile, `Shot character ${id} is absent from the character bible.`);
    const matches = bindings.filter(binding => binding.character_id === id);
    const modern = !!profile.visual_identity || Array.isArray(profile.outfits);
    if (!modern) {
      assert(matches.length === 0, `Legacy character ${id} cannot silently acquire a wardrobe binding.`);
      output.push({ character_id: id, legacy: true });
      continue;
    }
    assert(matches.length === 1, `Shot character ${id} requires one explicit wardrobe binding.`);
    const binding = matches[0];
    assert(isWardrobeId(binding.outfit_id) && isWardrobeId(binding.variant_id) &&
      Number.isInteger(binding.version) && binding.version > 0, `Shot character ${id} has an invalid wardrobe binding.`);
    const outfits = (profile.outfits || []).filter(outfit => outfit.outfit_id === binding.outfit_id);
    assert(profile.visual_identity?.approval === "approved" && outfits.length === 1 && outfits[0].approval === "approved", `Shot character ${id} requires approved identity and outfit.`);
    if (strategy === "text_only" || (selectedIds && !selectedIds.includes(id))) {
      output.push({ ...binding });
      continue;
    }
    const pack = resolveWardrobePack(referenceAssets, id, binding.outfit_id, binding.variant_id, binding.version);
    assert(validated.approved_wardrobe_packs?.some(row => row.character_id === id && row.outfit_id === binding.outfit_id &&
      row.variant_id === binding.variant_id && row.version === binding.version), `Shot wardrobe for ${id} is not approved and current.`);
    assert(typeof pack.variant.catalog_asset_id === "string" && pack.variant.catalog_asset_id, `Shot wardrobe for ${id} has no catalog asset.`);
    if (!catalog) {
      const file = await requireFile(projectRoot, "artifacts/narrative_assets.json", "Wardrobe catalog");
      catalog = JSON.parse(await readFile(file, "utf8"));
    }
    const asset = catalog.assets?.[pack.variant.catalog_asset_id];
    const provenance = asset?.metadata?.wardrobe;
    const expected = { character_id: id, outfit_id: binding.outfit_id, variant_id: binding.variant_id, version: binding.version,
      identity_sha256: pack.variant.identity_sha256, outfit_sha256: pack.variant.outfit_sha256, variant_sha256: pack.variant.variant_sha256, visual_style_sha256: pack.variant.visual_style_sha256,
      identity_baseline_sha256: pack.variant.identity_baseline_sha256, anchor_sha256: pack.variant.anchor_sha256,
      identity_baseline_path: pack.baseline.path, anchor_path: pack.variant.anchor_path };
    assert(asset?.kind === "character" && asset.entity_id === id && asset.state === `${binding.outfit_id}/${binding.variant_id}/${binding.version}` && provenance &&
      Object.entries(expected).every(([key, value]) => provenance[key] === value), `Wardrobe catalog outfit mismatch for ${id}.`);
    const sourceViews = pack.record.reference_layout === SHARED_WARDROBE_LAYOUT
      ? resolveSharedWardrobeViews(pack.record, pack.variant) : pack.variant.views;
    const expectedViews = CHARACTER_VIEW_ROLES.map(role => {
      const view = sourceViews.find(row => row.role === role);
      assert(view, `Wardrobe catalog view missing ${role} for ${id}`);
      return { role, path: view.path };
    });
    assert(canonicalJson(asset.reference_images) === canonicalJson(expectedViews) && asset.path === expectedViews[0].path,
      `Wardrobe catalog view mismatch for ${id}.`);
    output.push({ ...binding, catalog_asset_id: pack.variant.catalog_asset_id });
  }
  return output;
}

export async function validateStaging({ projectRoot, referenceAssets, staging }) {
  const anchorsByScene = approvedAnchorsById(referenceAssets.scene_images || []);
  const locations = staging.locations || [];
  assert(locations.length > 0, "Staging has no location inventory.");
  const seen = new Set();
  for (const location of locations) {
    const sceneId = location.sceneId;
    const key = physicalLocationKey(sceneId, location.locationId);
    assert(typeof sceneId === "string" && !seen.has(key), `Staging has a duplicate or invalid location ${key}.`);
    seen.add(key);
    assert(location.readFrom === "picture", `Staging location ${sceneId} is not image-grounded.`);
    const anchors = anchorsByScene.get(key) || [];
    assert(anchors.length === 1, `Scene ${key} must join to exactly one approved location anchor; found ${anchors.length}.`);
    const record = anchors[0];
    assert(samePath(location.referenceImagePath, record.path), `Staging location ${sceneId} path differs from its approved reference.`);
    assert(location.referenceImageSha256 === record.sha256, `Staging location ${sceneId} hash differs from its approved reference.`);
    const file = await requireFile(projectRoot, record.path, `Approved location image ${sceneId}`);
    const actualHash = await sha256File(file);
    assert(actualHash === record.sha256, `Approved location image ${sceneId} changed after approval; staging is stale.`);
  }
  for (const scene of staging.scenes || []) assert(seen.has(physicalLocationKey(scene.sceneId, scene.locationId)), `Staging scene ${scene.sceneId} has no approved image-grounded location.`);
  for (const sceneId of anchorsByScene.keys()) assert(seen.has(sceneId), `Approved anchor ${sceneId} is not represented in staging.`);
  return { locations: locations.length, scenes: (staging.scenes || []).length };
}

export async function renderStagingReport({ projectRoot, referenceAssets, staging, outputPath }) {
  await validateStaging({ projectRoot, referenceAssets, staging });
  const root = path.resolve(projectRoot);
  const output = path.resolve(outputPath);
  const relOutput = path.relative(root, output);
  assert(relOutput && !relOutput.startsWith("..") && !path.isAbsolute(relOutput), "Staging report must stay inside the project workspace.");
  const outputDirectory = path.dirname(output);
  const anchorsByScene = approvedAnchorsById(referenceAssets.scene_images || []);
  const byScene = new Map([...anchorsByScene].map(([sceneId, anchors]) => [sceneId, anchors[0]]));
  const images = {};
  for (const location of staging.locations || []) {
    const key = physicalLocationKey(location.sceneId, location.locationId);
    const record = byScene.get(key);
    const image = projectFile(root, record.path, `Approved image ${key}`);
    images[key] = path.relative(outputDirectory, image).split(path.sep).join("/");
  }
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(output, renderHtml(staging, "zh", images) + "\n", "utf8");
  return { output_path: output, image_count: Object.keys(images).length };
}

export async function validateEpisodeEdits({ projectRoot, storyboard, assetManifest, editDecisions }) {
  const expectedEpisodes = shotInventory(storyboard);
  const manifestAssets = assetManifest.assets || [];
  const byId = new Map();
  for (const asset of manifestAssets) {
    assert(!byId.has(asset.id), `Asset manifest has duplicate id ${asset.id}.`);
    byId.set(asset.id, asset);
  }
  const editEpisodes = editDecisions.episodes || [];
  assert(editEpisodes.length === expectedEpisodes.length, "Edit artifact episode count does not match the storyboard.");
  const seenEp = new Set();
  const seenOutputIds = new Set();
  for (let e = 0; e < expectedEpisodes.length; e += 1) {
    const expected = expectedEpisodes[e];
    const row = editEpisodes[e];
    assert(row.ep === expected.ep && !seenEp.has(row.ep), `Edit episode order or uniqueness differs at ${expected.episodeId}.`);
    seenEp.add(row.ep);
    const shotOutputs = row.shot_outputs || [];
    const cuts = row.edit_decisions?.cuts || [];
    assert(shotOutputs.length === expected.shots.length, `${expected.episodeId} shot_outputs count does not match storyboard cuts.`);
    assert(cuts.length === expected.shots.length, `${expected.episodeId} EDL cut count does not match storyboard cuts.`);
    for (let i = 0; i < expected.shots.length; i += 1) {
      const shot = expected.shots[i];
      const rawId = `${shot.shotId}-raw`;
      const finalId = shot.shotId;
      const rawPath = `assets/video/${shot.episodeId}/raw/${shot.shotId}.mp4`;
      const finalPath = `assets/video/${shot.episodeId}/shots/${shot.shotId}.mp4`;
      const raw = byId.get(rawId);
      const delivered = byId.get(finalId);
      assert(raw?.type === "video" && samePath(raw.path, rawPath), `${shot.shotId} raw asset is missing or cross-episode.`);
      assert(delivered?.type === "video" && delivered.source_tool === "video_trimmer" && samePath(delivered.path, finalPath), `${shot.shotId} delivered asset is missing or cross-episode.`);
      await requireFile(projectRoot, raw.path, `${shot.shotId} raw take`);
      await requireFile(projectRoot, delivered.path, `${shot.shotId} delivered shot`);
      assert(Number.isFinite(raw.duration_seconds) && raw.duration_seconds + 0.001 >= shot.targetSeconds, `${shot.shotId} raw take is shorter than the approved trim.`);
      const output = shotOutputs[i];
      assert(output.shot_id === shot.shotId && output.raw_asset_id === rawId && output.final_asset_id === finalId, `${expected.episodeId} shot mapping order differs at ${shot.shotId}.`);
      assert(samePath(output.raw_path, rawPath) && samePath(output.output_path, finalPath), `${shot.shotId} output paths differ from the canonical project paths.`);
      assert(Math.abs(Number(output.target_seconds) - shot.targetSeconds) <= 0.001, `${shot.shotId} trim target differs from storyboard.`);
      assert(Number(output.source_seconds) + 0.001 >= shot.targetSeconds, `${shot.shotId} source duration is shorter than its target.`);
      const cut = cuts[i];
      assert(cut.id === shot.shotId && cut.source === finalId && Number(cut.in_seconds) === 0, `${expected.episodeId} EDL source or order differs at ${shot.shotId}.`);
      assert(Math.abs(Number(cut.out_seconds) - shot.targetSeconds) <= 0.001, `${shot.shotId} EDL out point differs from storyboard.`);
      assert(!seenOutputIds.has(finalId), `Delivered shot ${finalId} appears more than once.`);
      seenOutputIds.add(finalId);
    }
  }
  const rawShotRows = manifestAssets.filter((asset) => asset.id.endsWith("-raw"));
  const trimmedRows = manifestAssets.filter((asset) => asset.subtype === "trimmed_shot");
  assert(rawShotRows.length === seenOutputIds.size, "Asset manifest has extra or missing raw shot entries.");
  assert(trimmedRows.length === seenOutputIds.size, "Asset manifest has extra or missing trimmed-shot entries.");
  return { episode_count: expectedEpisodes.length, shot_count: seenOutputIds.size };
}

export async function validateRenderReport({ projectRoot, editDecisions, renderReport, finalReview }) {
  const expectedEpisodes = editDecisions.episodes || [];
  const reportEpisodes = renderReport.episodes || [];
  assert(reportEpisodes.length === expectedEpisodes.length, "Render report episode count differs from the edit artifact.");
  const episodeStatuses = [];
  for (let index = 0; index < expectedEpisodes.length; index += 1) {
    const editEpisode = expectedEpisodes[index];
    const episode = reportEpisodes[index];
    const id = episodeId(editEpisode.ep);
    assert(episode.ep === editEpisode.ep, `Render report episode order differs at ${id}.`);
    const masterPath = `renders/${id}.mp4`;
    assert(samePath(episode.master_output, masterPath), `${id} master path is not canonical.`);
    await requireFile(projectRoot, episode.master_output, `${id} master`);
    const expectedShots = editEpisode.shot_outputs.map((item) => item.output_path);
    assert(episode.shot_outputs.length === expectedShots.length && episode.shot_outputs.every((item, i) => samePath(item, expectedShots[i])), `${id} render report shot inventory differs from the edit artifact.`);
    const expectedReviewPath = `artifacts/reviews/${id}.final_review.json`;
    assert(samePath(episode.final_review_ref, expectedReviewPath), `${id} per-episode review path is not canonical.`);
    const reviewPath = await requireFile(projectRoot, episode.final_review_ref, `${id} review`);
    const episodeReview = JSON.parse(await readFile(reviewPath, "utf8"));
    assert(episode.review_status === episodeReview.status, `${id} report review status differs from its review file.`);
    episodeStatuses.push(episodeReview.status);
  }
  const expectedStatus = episodeStatuses.includes("fail") ? "fail" : episodeStatuses.includes("revise") ? "revise" : "pass";
  assert(finalReview.status === expectedStatus, `Aggregate final_review must be ${expectedStatus} for the per-episode results.`);
  const aggregateRows = finalReview.metadata?.episode_reviews;
  assert(aggregateRows && Object.keys(aggregateRows).length === expectedEpisodes.length, "Aggregate final_review does not contain every episode review.");
  const aggregateOutputs = finalReview.metadata?.episode_outputs;
  assert(Array.isArray(aggregateOutputs) && aggregateOutputs.length === expectedEpisodes.length, "Aggregate final_review does not list every episode master.");
  for (let index = 0; index < expectedEpisodes.length; index += 1) {
    const id = episodeId(expectedEpisodes[index].ep);
    const reportEpisode = reportEpisodes[index];
    const entry = aggregateRows[id];
    assert(entry && entry.status === reportEpisode.review_status, `Aggregate metadata status differs for ${id}.`);
    assert(samePath(entry.master_output, reportEpisode.master_output), `Aggregate metadata master path differs for ${id}.`);
    assert(samePath(entry.final_review_ref, reportEpisode.final_review_ref), `Aggregate metadata review path differs for ${id}.`);
    assert(samePath(aggregateOutputs[index], reportEpisode.master_output), `Aggregate output order differs at ${id}.`);
  }
  return { episode_count: expectedEpisodes.length, status: expectedStatus };
}

const BEAT_ID_PATTERN = /^B[0-9]{2}$/;
function beatNumber(id) { return typeof id === "string" && BEAT_ID_PATTERN.test(id) ? Number(id.slice(1)) : Number.NaN; }

export function validateShotOutline(shotOutline, { script, outline, storyboard } = {}) {
  const findings = [];
  const report = (code, detail) => findings.push({ code, detail });
  const episodes = Array.isArray(shotOutline?.episodes) ? shotOutline.episodes : null;
  if (!episodes?.length) {
    report("structure", "Shot outline has no episodes.");
    return { status: "fail", findings };
  }
  const sceneIds = new Set((outline?.scenes || []).map((scene) => scene.id));
  const characterIds = new Set((outline?.characters || []).map((row) => row.id));
  const propIds = new Set((outline?.props || []).map((row) => row.id));
  const beatsByEpisode = new Map();
  for (const beat of outline?.beats || []) {
    if (!beatsByEpisode.has(beat.episode)) beatsByEpisode.set(beat.episode, new Set());
    beatsByEpisode.get(beat.episode).add(beat.id);
  }
  const segmentIds = new Set();
  const seenEpisodes = new Set();
  for (const episode of episodes) {
    const ep = episode?.ep;
    const label = `Episode ${ep}`;
    if (seenEpisodes.has(ep)) report("duplicate_episode", `${label} appears more than once.`);
    seenEpisodes.add(ep);
    const expected = beatsByEpisode.get(ep) || new Set();
    const covered = new Set();
    const flowMode = (episode.segments || []).some(segment => segment.flowRange !== undefined);
    const scriptEpisode = (script?.episodes || []).find(row => row.ep === ep);
    const flowCovered = new Map();
    let lastSceneIndex = -1;
    let lastFlowEnd = -1;
    let previousEnd = -1;
    for (const segment of Array.isArray(episode?.segments) ? episode.segments : []) {
      const where = `${label} segment ${segment?.id ?? "?"}`;
      if (typeof segment?.id !== "string" || segmentIds.has(segment.id)) report("duplicate_segment", `${where} has a missing or duplicate id.`);
      else segmentIds.add(segment.id);
      if (!sceneIds.has(segment?.sceneId)) report("scene_missing", `${where} references unknown scene ${segment?.sceneId}.`);
      for (const id of segment?.characters || []) if (!characterIds.has(id)) report("character_missing", `${where} references unknown character ${id}.`);
      for (const id of segment?.props || []) if (!propIds.has(id)) report("prop_missing", `${where} references unknown prop ${id}.`);
      if (!(Number.isFinite(segment?.approxSeconds) && segment.approxSeconds > 0)) report("approx_seconds", `${where} requires a positive approxSeconds.`);
      const scene = flowMode ? scriptEpisode?.scenes?.[segment.sceneIndex] : scriptEpisode?.scenes?.find((row) => row.sceneId === segment?.sceneId);
      for (const ref of segment?.dialogueRefs || []) {
        if (scene && (!Number.isInteger(ref) || ref < 0 || ref >= (scene.flow || []).length)) report("dialogue_ref", `${where} dialogueRef ${ref} is outside the scene flow.`);
      }
      if (flowMode) {
        const [start, end] = segment.flowRange || [];
        if (!Number.isInteger(segment.sceneIndex) || !scene || scene.sceneId !== segment.sceneId || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= scene.flow.length) {
          report("flow_range", `${where} has an invalid script scene or flow range.`);
          continue;
        }
        if (segment.sceneIndex < lastSceneIndex || (segment.sceneIndex === lastSceneIndex && start <= lastFlowEnd)) report("flow_order", `${where} is out of script order.`);
        lastSceneIndex = segment.sceneIndex;
        lastFlowEnd = end;
        const used = flowCovered.get(segment.sceneIndex) || new Set();
        for (let i = start; i <= end; i++) {
          if (used.has(i)) report("flow_overlap", `${where} repeats flow beat ${i}.`);
          used.add(i);
        }
        flowCovered.set(segment.sceneIndex, used);
        for (const ref of segment.dialogueRefs || []) if (ref < start || ref > end || !scene.flow[ref]?.line) report("dialogue_ref", `${where} dialogueRef ${ref} is not dialogue in the segment.`);
        continue;
      }
      const range = segment?.beatRange;
      const start = beatNumber(range?.[0]);
      const end = beatNumber(range?.[1]);
      if (!(Array.isArray(range) && range.length === 2 && Number.isFinite(start) && Number.isFinite(end))) {
        report("beat_range", `${where} has an invalid beatRange.`);
        continue;
      }
      if (start > end) {
        report("beat_range", `${where} beatRange is reversed.`);
        continue;
      }
      if (start <= previousEnd) report("beat_overlap", `${where} beatRange overlaps or is out of order.`);
      previousEnd = end;
      for (let number = start; number <= end; number += 1) {
        const beatId = `B${String(number).padStart(2, "0")}`;
        if (!expected.has(beatId)) report("beat_coverage", `${where} beat ${beatId} is not part of episode ${ep}.`);
        else if (covered.has(beatId)) report("beat_overlap", `${where} repeats beat ${beatId}.`);
        else covered.add(beatId);
      }
    }
    if (flowMode) {
      for (const [index, scene] of (scriptEpisode?.scenes || []).entries()) for (let i = 0; i < scene.flow.length; i++) if (!flowCovered.get(index)?.has(i)) report("flow_coverage", `${label} scene ${index} omits flow beat ${i}.`);
    } else for (const beatId of expected) if (!covered.has(beatId)) report("beat_coverage", `${label} does not cover beat ${beatId}.`);
  }
  for (const ep of beatsByEpisode.keys()) if (!seenEpisodes.has(ep)) report("beat_coverage", `Episode ${ep} is missing from the shot outline.`);
  if (episodes.some(row => (row.segments || []).some(segment => segment.flowRange !== undefined))) {
    for (const episode of script?.episodes || []) if (!seenEpisodes.has(episode.ep)) report("flow_coverage", `Episode ${episode.ep} is missing from the shot outline.`);
  }
  if (storyboard) {
    const referenced = new Set();
    for (const episode of storyboard?.episodes || []) {
      for (const segment of episode?.segments || []) {
        const id = segment?.narrativeSegmentId;
        referenced.add(id);
        if (!segmentIds.has(id)) report("storyboard_unknown_segment", `Storyboard references unknown narrative segment ${id}.`);
      }
    }
    for (const id of segmentIds) if (!referenced.has(id)) report("storyboard_coverage", `Narrative segment ${id} is never used by the storyboard.`);
  }
  return { status: findings.length ? "fail" : "pass", findings };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const key = rest[index];
    assert(key.startsWith("--") && index + 1 < rest.length, "Options must be --name value pairs.");
    options[key.slice(2)] = rest[index + 1];
    index += 1;
  }
  return { command, options };
}
function requireOption(options, name) {
  assert(options[name], `Missing required option --${name}.`);
  return options[name];
}

async function main(argv) {
  const { command, options } = parseArgs(argv);
  const projectRoot = requireOption(options, "project-root");
  if (command === "script-stage" || command === "script-art") {
    const script = await readJson(requireOption(options, "script"));
    let report;
    if (command === "script-stage") {
      const {artifact: outline} = await currentApprovedArtifact(projectRoot, "adaptation", "short_drama_outline");
      report = validateScriptStage(script, outline);
    } else {
      const {artifact: approvedScript} = await currentApprovedArtifact(projectRoot, "drama_script", "short_drama_script");
      assert(canonicalJson(script) === canonicalJson(approvedScript), "Script differs from the approved screenplay.");
      report = validateScriptArt(script, await readJson(requireOption(options, "art")));
    }
    process.stdout.write(JSON.stringify(report) + "\n");
    if (report.status !== "pass") process.exitCode = 2;
    return;
  }
  if (command === "wardrobe-session-result") {
    const supplied = await readJson(requireOption(options, "visual-design-checkpoint"));
    const canonical = await currentVisualDesignCheckpoint(projectRoot);
    assert(canonicalJson(supplied) === canonicalJson(canonical), "Supplied visual-design checkpoint differs from the current checkpoint.");
    process.stdout.write(JSON.stringify(await validateWardrobeSessionResult({ projectRoot, checkpoint: canonical })) + "\n");
    return;
  }
  if (command === "wardrobe-generation") {
    const item = await readJson(requireOption(options, "request"));
    const designPath = options["visual-design-checkpoint"];
    let characters;
    let referenceAssets;
    let checkpoint;
    let characterCheckpoint;
    let visualDesignCheckpoint;
    if (designPath) {
      // The single visual_design stage keeps all five design artifacts in one
      // checkpoint. Bind any explicitly supplied input to that checkpoint and
      // to the project's canonical checkpoint so the generation request can
      // never drift from the in-progress stage.
      visualDesignCheckpoint = await readJson(designPath);
      assert(visualDesignCheckpoint.stage === "visual_design", "Wardrobe visual-design checkpoint stage must be visual_design.");
      const artifacts = visualDesignCheckpoint.artifacts || {};
      for (const name of ["short_drama_characters", "short_drama_reference_assets"]) {
        assert(artifacts[name] != null, `Visual-design checkpoint lacks ${name}.`);
      }
      const canonical = await currentVisualDesignCheckpoint(projectRoot);
      assert(canonicalJson(canonical) === canonicalJson(visualDesignCheckpoint), "Supplied visual-design checkpoint differs from the current checkpoint.");
      characters = await checkpointArtifact(projectRoot, artifacts.short_drama_characters, "Character bible");
      referenceAssets = await checkpointArtifact(projectRoot, artifacts.short_drama_reference_assets, "Reference inventory");
      checkpoint = visualDesignCheckpoint;
      for (const [name, expected] of [
        ["characters", characters],
        ["reference-assets", referenceAssets],
        ["checkpoint", checkpoint],
      ]) {
        if (options[name] === undefined) continue;
        assert(canonicalJson(await readJson(options[name])) === canonicalJson(expected), `--${name} differs from the visual-design checkpoint.`);
      }
    } else {
      [characters, referenceAssets, checkpoint] = await Promise.all(
        ["characters", "reference-assets", "checkpoint"].map(name => readJson(requireOption(options, name))),
      );
      // Explicit mode is fail-closed: when the project already has the
      // canonical stage checkpoint, a supplied checkpoint must equal it so a
      // superseded plan approval cannot sneak back in. Older projects without
      // the canonical file keep the explicit-input path.
      const canonicalFile = checkpoint?.stage === "reference_assets"
        ? "checkpoint_reference_assets.json"
        : checkpoint?.stage === "visual_design" ? "checkpoint_visual_design.json" : null;
      if (canonicalFile) {
        const canonicalPath = path.resolve(projectRoot, canonicalFile);
        const present = await stat(canonicalPath).then(() => true, error => {
          if (error?.code === "ENOENT") return false;
          throw error;
        });
        if (present) {
          const canonical = JSON.parse(await readFile(canonicalPath, "utf8"));
          assert(canonicalJson(canonical) === canonicalJson(checkpoint), "Supplied checkpoint differs from the current checkpoint.");
        }
      }
      // Explicit mode also needs the approved sources the supplied checkpoint
      // references; the new single-stage flow normally uses
      // --visual-design-checkpoint instead.
      characterCheckpoint = options["characters-checkpoint"] ? await readJson(options["characters-checkpoint"]) : undefined;
    }
    const profiles = (characters.characters || []).filter(profile => profile.id === item.character_id);
    assert(profiles.length === 1, `Character ${item.character_id} is missing or ambiguous.`);
    const records = (referenceAssets.character_references || []).filter(row => row.character_id === item.character_id);
    assert(records.length === 1, `Character ${item.character_id} reference is missing or ambiguous.`);
    const identityStage = records[0].reference_layout === SHARED_WARDROBE_LAYOUT && ['identity', 'shared_portrait'].includes(item.stage);
    const { baseline, variant } = identityStage
      ? { baseline: records[0].identity_baseline, variant: undefined }
      : resolveWardrobePack(referenceAssets, item.character_id, item.outfit_id, item.variant_id, item.version);
    const result = await validateWardrobeGenerationRequest({ projectRoot, characters, profile: profiles[0], baseline, variant, checkpoint, item, characterCheckpoint, visualDesignCheckpoint });
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  if (command === "wardrobe-shot") {
    const [storyboard, characters, referenceAssets, art, proposal, decisionLog, script, outline] = await Promise.all(
      ["storyboard", "characters", "reference-assets", "art", "proposal", "decision-log", "script", "outline"].map(name => readJson(requireOption(options, name))),
    );
    // Adaptation and screenplay remain standalone checkpoints. Character, art,
    // reference and storyboard approvals travel with visual_design; pre-merge
    // projects fall back to their old per-stage approved checkpoints. Never
    // compare a supplied file to itself.
    for (const [stage, artifactName, supplied] of [["adaptation", "short_drama_outline", outline], ["drama_script", "short_drama_script", script]]) {
      const current = await currentApprovedArtifact(projectRoot, stage, artifactName);
      assert(canonicalJson(current.artifact) === canonicalJson(supplied), `${stage} input differs from its current approved checkpoint.`);
    }
    const visualDesignPath = options["visual-design-checkpoint"];
    const storyboardCheckpointPath = options["storyboard-checkpoint"];
    let approvedStoryboardArtifact;
    let approvedArtifacts;
    let legacyStoryboardCheckpoint;
    if (visualDesignPath) {
      const checkpoint = await readJson(visualDesignPath);
      assert(checkpoint.stage === "visual_design" && checkpoint.status === "completed" && checkpoint.human_approved === true, "An approved visual_design checkpoint is required.");
      const canonical = await currentApprovedCheckpoint(projectRoot, "visual_design");
      assert(canonicalJson(canonical) === canonicalJson(checkpoint), "Supplied visual-design checkpoint differs from the current checkpoint.");
      const artifacts = canonical.artifacts || {};
      for (const name of ["short_drama_storyboard", "short_drama_art", "short_drama_characters", "short_drama_reference_assets", "short_drama_staging"]) {
        assert(artifacts[name] !== undefined, `Visual-design checkpoint lacks ${name}.`);
      }
      for (const [name, supplied] of [
        ["short_drama_storyboard", storyboard],
        ["short_drama_art", art],
        ["short_drama_characters", characters],
        ["short_drama_reference_assets", referenceAssets],
      ]) {
        assert(canonicalJson(artifacts[name]) === canonicalJson(supplied), `${name} input differs from the approved visual_design checkpoint.`);
      }
      approvedStoryboardArtifact = artifacts.short_drama_storyboard;
      approvedArtifacts = { characters: artifacts.short_drama_characters, reference_assets: artifacts.short_drama_reference_assets };
    } else {
      // Fail closed against the legacy approved per-stage checkpoints.
      const [artCheckpoint, charactersCheckpoint, referenceCheckpoint] = await Promise.all([
        currentApprovedArtifact(projectRoot, "art", "short_drama_art"),
        currentApprovedArtifact(projectRoot, "characters", "short_drama_characters"),
        currentApprovedArtifact(projectRoot, "reference_assets", "short_drama_reference_assets"),
      ]);
      assert(canonicalJson(artCheckpoint.artifact) === canonicalJson(art), "art input differs from its current approved checkpoint.");
      assert(canonicalJson(charactersCheckpoint.artifact) === canonicalJson(characters), "characters input differs from its current approved checkpoint.");
      assert(canonicalJson(referenceCheckpoint.artifact) === canonicalJson(referenceAssets), "reference assets input differs from its current approved checkpoint.");
      approvedArtifacts = { characters: charactersCheckpoint.artifact, reference_assets: referenceCheckpoint.artifact };
      legacyStoryboardCheckpoint = storyboardCheckpointPath
        ? await readJson(storyboardCheckpointPath)
        : await currentApprovedCheckpoint(projectRoot, "storyboard");
    }
    const cut = await resolveApprovedStoryboardCut({
      projectRoot, storyboard, checkpoint: legacyStoryboardCheckpoint,
      approvedArtifact: approvedStoryboardArtifact,
      shotId: requireOption(options, "shot-id"), context: {script,outline,cast:characters,art},
    });
    const strategy = proposal.metadata?.character_reference_strategy;
    const bindings = await resolveShotWardrobeBindings({ cut, characters, referenceAssets, strategy, projectRoot, art, proposal, decisionLog, approvedArtifacts });
    process.stdout.write(JSON.stringify({ shot_id: requireOption(options, "shot-id"), strategy, bindings }) + "\n");
    return;
  }
  if (command === "reference-assets") {
    const [referenceAssets, art, characters, proposal, decisionLog] = await Promise.all(
      ["reference-assets", "art", "characters", "proposal", "decision-log"].map((name) => readJson(requireOption(options, name))),
    );
    const storyboard = options.storyboard ? await readJson(options.storyboard) : undefined;
    const result = await validateReferenceAssets({ projectRoot, referenceAssets, art, characters, proposal, decisionLog, storyboard });
    process.stdout.write(JSON.stringify(result) + "\n");
    if (result.scene_views.findings.length) {
      for (const finding of result.scene_views.findings) process.stderr.write(`${finding.code}: ${finding.detail}\n`);
      process.exitCode = 2;
    }
    return;
  }
  if (command === "staging") {
    const result = await validateStaging({ projectRoot, referenceAssets: await readJson(requireOption(options, "reference-assets")), staging: await readJson(requireOption(options, "staging-json")) });
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  if (command === "render-staging") {
    const result = await renderStagingReport({ projectRoot, referenceAssets: await readJson(requireOption(options, "reference-assets")), staging: await readJson(requireOption(options, "staging-json")), outputPath: requireOption(options, "output") });
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  if (command === "edit") {
    const result = await validateEpisodeEdits({ projectRoot, storyboard: await readJson(requireOption(options, "storyboard")), assetManifest: await readJson(requireOption(options, "asset-manifest")), editDecisions: await readJson(requireOption(options, "edit-decisions")) });
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  if (command === "shot-outline") {
    const [shotOutline, script, outline] = await Promise.all(
      ["shot-outline", "script", "outline"].map((name) => readJson(requireOption(options, name))),
    );
    const storyboard = options.storyboard ? await readJson(options.storyboard) : undefined;
    const result = validateShotOutline(shotOutline, { script, outline, storyboard });
    process.stdout.write(JSON.stringify(result) + "\n");
    if (result.status === "fail") process.exitCode = 2;
    return;
  }
  if (command === "storyboard") {
    const storyboard = await readJson(requireOption(options, "storyboard"));
    const checkpointPath = options["storyboard-checkpoint"];
    if (checkpointPath) {
      const checkpoint = await readJson(checkpointPath);
      assert(checkpoint.stage === "storyboard", "Storyboard checkpoint stage must be storyboard.");
      const supplied = checkpoint.artifacts?.short_drama_storyboard;
      assert(
        supplied && (typeof supplied === "object" || typeof supplied === "string"),
        "Storyboard checkpoint lacks short_drama_storyboard.",
      );
      const suppliedArtifact = typeof supplied === "string"
        ? JSON.parse(await readFile(projectFile(projectRoot, supplied, "Storyboard artifact"), "utf8"))
        : supplied;
      const { artifact: current } = await currentApprovedArtifact(projectRoot, "storyboard", "short_drama_storyboard");
      assert(canonicalJson(current) === canonicalJson(suppliedArtifact), "Supplied checkpoint differs from the project's current approved storyboard.");
      assert(canonicalJson(current) === canonicalJson(storyboard), "Storyboard differs from the approved checkpoint artifact.");
    }
    // visual_design produces storyboard, staging, art and reference assets
    // inside one stage, so there is no separate approved checkpoint to read
    // them from. Supply its checkpoint to bind every explicit input to the
    // approved artifacts; approved stage checkpoints remain a read-only
    // fallback for pre-merge projects.
    const visualDesignPath = options["visual-design-checkpoint"];
    let approvedDesign;
    if (visualDesignPath) {
      const checkpoint = await readJson(visualDesignPath);
      assert(checkpoint.stage === "visual_design" && checkpoint.status === "completed" && checkpoint.human_approved === true, "An approved visual_design checkpoint is required.");
      const canonical = await currentApprovedCheckpoint(projectRoot, "visual_design");
      assert(canonicalJson(canonical) === canonicalJson(checkpoint), "Supplied visual-design checkpoint differs from the current checkpoint.");
      approvedDesign = canonical.artifacts || {};
      for (const name of ["short_drama_storyboard", "short_drama_staging", "short_drama_art", "short_drama_reference_assets"]) {
        assert(approvedDesign[name] !== undefined, `Visual-design checkpoint lacks ${name}.`);
      }
      assert(canonicalJson(approvedDesign.short_drama_storyboard) === canonicalJson(storyboard), "Storyboard differs from the approved visual-design checkpoint.");
    }
    const explicit = async (name) => options[name] ? readJson(options[name]) : undefined;
    const explicitSceneMap = await explicit("scene-map");
    const explicitStaging = await explicit("staging");
    const explicitArt = await explicit("art");
    const explicitReferenceAssets = await explicit("reference-assets");
    let staging, art, referenceAssets;
    if (approvedDesign) {
      for (const [name, supplied] of [
        ["short_drama_staging", explicitStaging],
        ["short_drama_art", explicitArt],
        ["short_drama_reference_assets", explicitReferenceAssets],
      ]) {
        if (supplied !== undefined) {
          assert(canonicalJson(approvedDesign[name]) === canonicalJson(supplied), `${name} input differs from the approved visual-design checkpoint.`);
        }
      }
      staging = approvedDesign.short_drama_staging;
      art = approvedDesign.short_drama_art;
      referenceAssets = approvedDesign.short_drama_reference_assets;
    } else {
      staging = explicitStaging ?? await approvedArtifactIfPresent(projectRoot, "staging", "short_drama_staging");
      art = explicitArt ?? await approvedArtifactIfPresent(projectRoot, "art", "short_drama_art");
      referenceAssets = explicitReferenceAssets ?? { scene_images: [] };
    }
    const script = (await explicit("script")) ?? await approvedArtifactIfPresent(projectRoot, "drama_script", "short_drama_script");
    const stability = validateStoryboardH3Stability(storyboard, { staging, art });
    const sceneViews = validateStoryboardSceneViews(storyboard, {
      referenceAssets,
      sceneMap: explicitSceneMap ?? storyboardSceneMap({ staging, script }),
    });
    process.stdout.write(JSON.stringify({
      ...stability,
      warnings: [...stability.warnings, ...sceneViews.warnings.map(warning => warning.detail)],
      scene_views: sceneViews,
      status: sceneViews.status,
    }) + "\n");
    if (sceneViews.status === "fail") {
      for (const finding of sceneViews.findings) process.stderr.write(`${finding.code}: ${finding.detail}\n`);
      process.exitCode = 2;
    }
    return;
  }
  if (command === "render") {
    const result = await validateRenderReport({ projectRoot, editDecisions: await readJson(requireOption(options, "edit-decisions")), renderReport: await readJson(requireOption(options, "render-report")), finalReview: await readJson(requireOption(options, "final-review")) });
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  fail("Usage: validate-short-drama-artifacts.mjs <wardrobe-generation|wardrobe-session-result|wardrobe-shot|reference-assets|staging|render-staging|shot-outline|storyboard|edit|render> --project-root <path> ...");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error?.message || error) + "\n");
    process.exitCode = 2;
  });
}

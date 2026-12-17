import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { approvedAnchorsById, validateReferenceAssets, validateShotOutline, validateStaging, validateStoryboardSceneViews } from "./validate-short-drama-artifacts.mjs";
import * as wardrobe from "./validate-short-drama-artifacts.mjs";
import { validateStoryboardH3Stability } from "./storyboard-h3-stability.mjs";
import { semanticSource } from "../../../short-drama/upstream/semantic-review.mjs";

const VIEW_ROLES = [
  "portrait_front",
  "portrait_side",
  "full_body_front_headless",
  "full_body_side_headless",
  "full_body_back_headed",
];

const validateScript = fileURLToPath(new URL("./validate-short-drama-artifacts.mjs", import.meta.url));
const run = promisify(execFile);

function hash(content) {
  return createHash("sha256").update(content).digest("hex");
}

const LEGACY_SCENE_VIEWS = {
  anchors: [{ scene_id: "S01", path: "assets/images/station.png", sha256: hash("station") }],
  views: [],
  findings: [],
};

async function addSceneView(input, overrides = {}) {
  const viewId = overrides.view_id ?? "S01-V2";
  const relativePath = `assets/images/scenes/S01/${viewId}.png`;
  await mkdir(path.dirname(path.join(input.projectRoot, relativePath)), { recursive: true });
  await writeFile(path.join(input.projectRoot, relativePath), viewId);
  const anchor = input.referenceAssets.scene_images[0];
  const view = {
    scene_id: "S01",
    view_id: "S01-V2",
    role: "reverse_180",
    status: "approved",
    approved: true,
    derived_from: { view_id: "S01-V1", path: anchor.path, sha256: anchor.sha256 },
    generation_mode: "edit",
    edit_depth: 1,
    visible_inventory: [],
    path: relativePath,
    sha256: hash(viewId),
    ...overrides,
  };
  input.referenceAssets.scene_images.push(view);
  return view;
}

async function makeAnchorEstablishing(input, anchorInventory = []) {
  const anchor = input.referenceAssets.scene_images[0];
  Object.assign(anchor, { view_id: "S01-V1", role: "establishing", anchor_inventory: anchorInventory });
  return anchor;
}

async function fixture(t) {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "short-drama-refs-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const root = "assets/images";
  const characterDir = `${root}/characters/C01/v1`;
  await mkdir(path.join(projectRoot, characterDir), { recursive: true });

  async function addImage(name, directory = root) {
    const relativePath = `${directory}/${name}.png`;
    await writeFile(path.join(projectRoot, relativePath), name);
    return { path: relativePath, sha256: hash(name) };
  }

  const style = { palette: { shadows: "warm", highlights: "neutral" }, label: "写实" };
  const styleHash = hash('{"label":"写实","palette":{"highlights":"neutral","shadows":"warm"}}');
  const profile = { name: "林", image: { prompt: "Canvas coat", negativePrompt: "Gloss" }, id: "C01" };
  const profileHash = hash('{"id":"C01","image":{"negativePrompt":"Gloss","prompt":"Canvas coat"},"name":"林"}');
  const scene = {
    scene_id: "S01",
    status: "approved",
    approved: true,
    ...await addImage("station"),
  };
  const anchor = await addImage("anchor", characterDir);
  const provenance = {
    source_prompt: "Canvas coat character reference",
    source_prompt_sha256: hash("Canvas coat character reference"),
    visual_style_sha256: styleHash,
    summary: "Canvas coat",
    version: 1,
    source_tool: "image_selector",
    provider: "test-provider",
    model: "test-model",
  };
  const characterPack = {
    character_id: "C01",
    status: "approved",
    approved: true,
    anchor_status: "approved",
    anchor_path: anchor.path,
    anchor_sha256: anchor.sha256,
    source_character_sha256: profileHash,
    visual_style_sha256: styleHash,
    ...Object.fromEntries(Object.entries(provenance).map(([key, value]) => [`anchor_${key}`, value])),
    views: await Promise.all(VIEW_ROLES.map(async (role) => ({
      role,
      source_anchor_sha256: anchor.sha256,
      ...provenance,
      ...await addImage(role, characterDir),
    }))),
  };
  return {
    projectRoot,
    art: { scenes: [{ id: "S01" }] },
    characters: { characters: [profile] },
    referenceAssets: {
      version: "1.0",
      scene_images: [scene],
      character_references: [characterPack],
      metadata: { character_reference_style: structuredClone(style) },
    },
    proposal: { metadata: { character_reference_style: structuredClone(style) } },
    decisionLog: { decisions: [{
      category: "style_selection",
      user_approved: true,
      subject: "Character reference visual style",
      style_details: structuredClone(style),
    }] },
  };
}

function useLegacyPack(input) {
  const { views } = input.referenceAssets.character_references[0];
  const pack = {
    character_id: "C01",
    approved: true,
    status: "approved",
    source_tool: "image_selector",
    provider: "test-provider",
    model: "test-model",
    views: views.map(({ role, path, sha256 }) => ({ role, path, sha256 })),
  };
  input.referenceAssets.character_references[0] = pack;
  return pack;
}

async function wardrobeFixture(t) {
  const input = await fixture(t);
  const profile = input.characters.characters[0];
  const descriptor = (text) => ({ text, source: "stated", evidence: ["原文"] });
  profile.visual_identity = { face: descriptor("圆脸"), build: descriptor("瘦高"), hair: descriptor("短发"), parameters: {}, revision: 1, approval: "approved" };
  const outfit = (outfit_id, top) => ({ outfit_id, label: outfit_id, top, bottom: "长裤", details: [], context: "日常", source: "stated", evidence: ["原文"], revision: 1, approval: "approved" });
  profile.outfits = [outfit("daily", "棉衣"), outfit("formal", "礼服")];
  assert.equal(typeof wardrobe.visualIdentityDigest, "function");
  assert.equal(typeof wardrobe.outfitDigest, "function");
  const old = input.referenceAssets.character_references[0];
  const baselinePath = "assets/images/characters/C01/v1/identity.png";
  await writeFile(path.join(input.projectRoot, baselinePath), "identity");
  const baseline = {
    status: "approved", path: baselinePath, sha256: hash("identity"),
    identity_sha256: wardrobe.visualIdentityDigest(profile), visual_style_sha256: old.visual_style_sha256,
    source_prompt: "identity", source_prompt_sha256: hash("identity"), summary: "identity", version: 1,
    source_tool: "image_selector", provider: "test-provider", model: "test-model",
  };
  const makeVariant = async (item) => {
    const anchorName = `${item.outfit_id}-anchor`;
    const directory = "assets/images/characters/C01/v1";
    const anchorPath = `${directory}/${anchorName}.png`;
    await writeFile(path.join(input.projectRoot, anchorPath), anchorName);
    const variant = { ...structuredClone(old), variant_id: "base", version: 1, purpose: "常态", identity_sha256: baseline.identity_sha256,
      outfit_sha256: wardrobe.outfitDigest(item), variant_sha256: wardrobe.variantDigest({}), identity_baseline_sha256: baseline.sha256,
      anchor_path: anchorPath, anchor_sha256: hash(anchorName) };
    delete variant.character_id; delete variant.source_character_sha256;
    variant.views = await Promise.all(old.views.map(async (view) => {
      const name = `${item.outfit_id}-${view.role}`;
      const file = `${directory}/${name}.png`;
      await writeFile(path.join(input.projectRoot, file), name);
      return { ...view, path: file, sha256: hash(name), source_anchor_sha256: variant.anchor_sha256 };
    }));
    return variant;
  };
  const variants = await Promise.all(profile.outfits.map(makeVariant));
  input.referenceAssets.character_references[0] = { character_id: "C01", source_tool: "image_selector", model: "test-model", status: "planned", approved: false,
    identity_baseline: baseline, outfits: profile.outfits.map((item, index) => ({ outfit_id: item.outfit_id, variants: [variants[index]] })) };
  await approveWardrobeRoute(input, "identity_refmod");
  await saveApprovedWardrobeInputs(input);
  return input;
}

async function saveApprovedWardrobeInputs(input) {
  await writeFile(path.join(input.projectRoot, "checkpoint_characters.json"), JSON.stringify({stage:"characters",status:"completed",human_approved:true,artifacts:{short_drama_characters:input.characters}}));
  await writeFile(path.join(input.projectRoot, "checkpoint_reference_assets.json"), JSON.stringify({stage:"reference_assets",status:"completed",human_approved:true,artifacts:{short_drama_reference_assets:input.referenceAssets}}));
}

async function approveWardrobeRoute(input, strategy) {
  input.proposal.metadata.character_reference_strategy = strategy;
  input.proposal.approval = { status: "approved" };
  input.decisionLog.decisions = input.decisionLog.decisions.filter(row => row.category !== "reference_conditioning_selection");
  input.decisionLog.decisions.push({ category: "reference_conditioning_selection", subject: "MiniMax H3 reusable-asset conditioning", selected: strategy === "identity_refmod" ? "project_refmod" : "native_ref2va", user_approved: true });
  await writeFile(path.join(input.projectRoot, "checkpoint_proposal.json"), JSON.stringify({stage:"proposal",status:"completed",human_approved:true,artifacts:{proposal_packet:input.proposal}}));
  await writeFile(path.join(input.projectRoot, "decision_log.json"), JSON.stringify(input.decisionLog));
}

test("wardrobe hashes ignore nonvisual metadata and isolate outfit changes", async (t) => {
  const input = await wardrobeFixture(t);
  const profile = input.characters.characters[0];
  const before = wardrobe.visualIdentityDigest(profile);
  profile.visual_identity.build.evidence.push("补充依据"); profile.voice = { pitch: "低" };
  assert.equal(wardrobe.visualIdentityDigest(profile), before);
  const result = await validateReferenceAssets(input);
  assert.equal(result.approved_wardrobe_packs.length, 2);
  profile.outfits[0].top = "雨衣";
  const revised = await validateReferenceAssets(input);
  assert.deepEqual(revised.stale_wardrobe_keys, ["C01/daily/base/1"]);
  assert.equal(revised.approved_wardrobe_packs.length, 1);
});

test("wardrobe rejects duplicate outfit and variant keys", async (t) => {
  const input = await wardrobeFixture(t);
  const record = input.referenceAssets.character_references[0];
  record.outfits.push(structuredClone(record.outfits[0]));
  await assert.rejects(validateReferenceAssets(input), /duplicate.*outfit/i);
});

test("wardrobe refuses a changed identity baseline image", async (t) => {
  const input = await wardrobeFixture(t);
  await writeFile(path.join(input.projectRoot, input.referenceAssets.character_references[0].identity_baseline.path), "replaced");
  const result=await validateReferenceAssets(input);
  assert.deepEqual(result.stale_wardrobe_keys,["C01/daily/base/1","C01/formal/base/1"]);
  assert.match(result.invalid_wardrobe_packs[0].detail,/identity.*hash/i);
});

test("wardrobe invalidates all packs when body changes, without changing other characters", async (t) => {
  const input = await wardrobeFixture(t);
  input.characters.characters[0].visual_identity.build.text = "高大";
  const result = await validateReferenceAssets(input);
  assert.deepEqual(result.stale_wardrobe_keys, ["C01/daily/base/1", "C01/formal/base/1"]);
  assert.deepEqual(result.approved_wardrobe_packs, []);
});

test("wardrobe rejects duplicate variant versions and wrong character paths", async (t) => {
  const input = await wardrobeFixture(t);
  const outfit = input.referenceAssets.character_references[0].outfits[0];
  outfit.variants.push(structuredClone(outfit.variants[0]));
  await assert.rejects(validateReferenceAssets(input), /duplicate.*variant/i);
  outfit.variants.pop();
  outfit.variants[0].anchor_path = "assets/images/characters/C02/v1/anchor.png";
  const result = await validateReferenceAssets(input);
  assert.deepEqual(result.stale_wardrobe_keys, ["C01/daily/base/1"]);
  assert.match(result.invalid_wardrobe_packs[0].detail, /inside.*characters\/C01/i);
});

test("wardrobe refuses incomplete or unapproved anchors", async (t) => {
  const input = await wardrobeFixture(t);
  const variant = input.referenceAssets.character_references[0].outfits[0].variants[0];
  variant.views.pop();
  await assert.rejects(validateReferenceAssets(input), /five distinct view roles/i);
  variant.status = "planned"; variant.approved = false; variant.anchor_status = "generated";
  await assert.rejects(validateReferenceAssets(input), /approved anchor before derived views/i);
});

test("special variant visual changes invalidate only that variant", async (t) => {
  const input = await wardrobeFixture(t);
  const daily = input.referenceAssets.character_references[0].outfits[0];
  const special = structuredClone(daily.variants[0]);
  special.variant_id = "rain";
  special.visual_overrides = { clothing_state: "wet" };
  assert.equal(typeof wardrobe.variantDigest, "function");
  special.variant_sha256 = wardrobe.variantDigest(special);
  daily.variants.push(special);
  special.visual_overrides.clothing_state = "torn";
  const result = await validateReferenceAssets(input);
  assert.deepEqual(result.stale_wardrobe_keys, ["C01/daily/rain/1"]);
  assert.equal(result.approved_wardrobe_packs.length, 2);
});

test("wardrobe generation requires exact approved plan and approved source images", async (t) => {
  const input = await wardrobeFixture(t);
  const profile = input.characters.characters[0];
  const record = input.referenceAssets.character_references[0];
  const variant = record.outfits[0].variants[0];
  const item = { stage: "view", character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1,
    output_path: "assets/images/characters/C01/v2/portrait_front.png", source_tool: "image_selector", preferred_tool: "test-image", aspect_ratio: "2:3", provider: "test-provider", model: "test-model",
    source_prompt: "approved prompt", source_prompt_sha256: hash("approved prompt"),
    identity_sha256: variant.identity_sha256, outfit_sha256: variant.outfit_sha256, variant_sha256: variant.variant_sha256, identity_baseline_sha256: variant.identity_baseline_sha256, anchor_sha256: variant.anchor_sha256,
    reference_path: variant.anchor_path, reference_sha256: variant.anchor_sha256 };
  const bytes = Buffer.from(JSON.stringify({ visual_style_sha256: variant.visual_style_sha256, estimated_cost: 1, items: [item] }));
  const planPath = "artifacts/wardrobe-plan.json";
  await mkdir(path.join(input.projectRoot, "artifacts"), { recursive: true });
  await mkdir(path.join(input.projectRoot, "assets/images/characters/C01/v2"), { recursive: true });
  await writeFile(path.join(input.projectRoot, planPath), bytes);
  const checkpoint = { status: "in_progress", artifacts: {short_drama_reference_assets:input.referenceAssets}, metadata: { wardrobe_image_batch_approval: { user_approved: true, plan_sha256: hash(bytes) }, review_artifacts: { wardrobe_image_batch_plan: { path: planPath, sha256: hash(bytes) } } } };
  const characterCheckpoint = { stage: "characters", status: "completed", human_approved: true, artifacts: { short_drama_characters: input.characters } };
  const request = { projectRoot: input.projectRoot, characters: input.characters, profile, baseline: record.identity_baseline, variant, checkpoint, item, characterCheckpoint };
  checkpoint.stage = "reference_assets";
  assert.equal(typeof wardrobe.validateWardrobeGenerationRequest, "function");
  await wardrobe.validateWardrobeGenerationRequest(request);
  const inputFiles = {characters:input.characters,"reference-assets":input.referenceAssets,"characters-checkpoint":characterCheckpoint,request:item};
  for(const [name,value] of Object.entries(inputFiles)) await writeFile(path.join(input.projectRoot,`artifacts/${name}.json`),JSON.stringify(value));
  await writeFile(path.join(input.projectRoot,"checkpoint_reference_assets.json"),JSON.stringify(checkpoint));
  const args=[validateScript,"wardrobe-generation","--project-root",input.projectRoot,"--checkpoint",path.join(input.projectRoot,"checkpoint_reference_assets.json")];
  for(const name of Object.keys(inputFiles)) args.push(`--${name}`,path.join(input.projectRoot,`artifacts/${name}.json`));
  const {stdout}=await run(process.execPath,args);
  assert.equal(JSON.parse(stdout).valid,true);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, variant: {...variant,purpose:"未记录版本"} }), /inventory.*differs/i);
  await symlink(path.join(input.projectRoot, "missing-outside.png"), path.join(input.projectRoot, item.output_path));
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request), /output.*already exists/i);
  await rm(path.join(input.projectRoot, item.output_path));
  const unapproved = structuredClone(characterCheckpoint); unapproved.human_approved = false;
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, characterCheckpoint: unapproved }), /approved.*character/i);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, checkpoint: { ...checkpoint, metadata: { ...checkpoint.metadata, wardrobe_image_batch_approval: { user_approved: false, plan_sha256: hash(bytes) } } } }), /approved.*plan/i);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, item: { ...item, model: "different" } }), /match.*plan/i);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, baseline: { ...record.identity_baseline, status: "generated" } }), /inventory.*differs/i);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, variant: { ...variant, anchor_status: "generated" } }), /inventory.*differs/i);
  const wrongItem = { ...item, reference_path: record.identity_baseline.path };
  const wrongPlan = Buffer.from(JSON.stringify({ visual_style_sha256: variant.visual_style_sha256, estimated_cost: 1, items: [wrongItem] }));
  await writeFile(path.join(input.projectRoot, planPath), wrongPlan);
  const wrongCheckpoint = { ...checkpoint, metadata: { ...checkpoint.metadata, wardrobe_image_batch_approval: { user_approved: true, plan_sha256: hash(wrongPlan) }, review_artifacts: { wardrobe_image_batch_plan: { path: planPath, sha256: hash(wrongPlan) } } } };
  await writeFile(path.join(input.projectRoot, "checkpoint_reference_assets.json"), JSON.stringify(wrongCheckpoint));
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, checkpoint: wrongCheckpoint, item: wrongItem }), /reference.*anchor/i);
  const unpinned={...item}; delete unpinned.preferred_tool;
  const unpinnedPlan=Buffer.from(JSON.stringify({visual_style_sha256:variant.visual_style_sha256,estimated_cost:1,items:[unpinned]}));
  await writeFile(path.join(input.projectRoot,planPath),unpinnedPlan);
  const unpinnedCheckpoint={...checkpoint,metadata:{...checkpoint.metadata,wardrobe_image_batch_approval:{user_approved:true,plan_sha256:hash(unpinnedPlan)},review_artifacts:{wardrobe_image_batch_plan:{path:planPath,sha256:hash(unpinnedPlan)}}}};
  await writeFile(path.join(input.projectRoot,"checkpoint_reference_assets.json"),JSON.stringify(unpinnedCheckpoint));
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({...request,checkpoint:unpinnedCheckpoint,item:unpinned}),/plan item is invalid/i);
});

test("wardrobe generation binds explicit inputs to approved character sources and fails closed", async (t) => {
  const input = await wardrobeFixture(t);
  const record = input.referenceAssets.character_references[0];
  const variant = record.outfits[0].variants[0];
  const item = { stage: "view", character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1,
    output_path: "assets/images/characters/C01/v2/portrait_front.png", source_tool: "image_selector", preferred_tool: "test-image", aspect_ratio: "2:3", provider: "test-provider", model: "test-model",
    source_prompt: "approved prompt", source_prompt_sha256: hash("approved prompt"),
    identity_sha256: variant.identity_sha256, outfit_sha256: variant.outfit_sha256, variant_sha256: variant.variant_sha256, identity_baseline_sha256: variant.identity_baseline_sha256, anchor_sha256: variant.anchor_sha256,
    reference_path: variant.anchor_path, reference_sha256: variant.anchor_sha256 };
  const bytes = Buffer.from(JSON.stringify({ visual_style_sha256: variant.visual_style_sha256, estimated_cost: 1, items: [item] }));
  const planPath = "artifacts/wardrobe-plan.json";
  await mkdir(path.join(input.projectRoot, "artifacts"), { recursive: true });
  await mkdir(path.join(input.projectRoot, "assets/images/characters/C01/v2"), { recursive: true });
  await writeFile(path.join(input.projectRoot, planPath), bytes);
  const checkpoint = {
    stage: "visual_design", status: "in_progress", human_approved: false,
    artifacts: { short_drama_characters: input.characters, short_drama_reference_assets: input.referenceAssets },
    metadata: { wardrobe_image_batch_approval: { user_approved: true, plan_sha256: hash(bytes) }, review_artifacts: { wardrobe_image_batch_plan: { path: planPath, sha256: hash(bytes) } } },
  };
  const characterCheckpoint = { stage: "characters", status: "completed", human_approved: true, artifacts: { short_drama_characters: input.characters } };
  // The single visual_design stage no longer writes these legacy checkpoints.
  await rm(path.join(input.projectRoot, "checkpoint_characters.json"));
  await rm(path.join(input.projectRoot, "checkpoint_reference_assets.json"));
  const files = { characters: input.characters, "reference-assets": input.referenceAssets, checkpoint, "characters-checkpoint": characterCheckpoint, request: item };
  for (const [name, value] of Object.entries(files)) await writeFile(path.join(input.projectRoot, `artifacts/${name}.json`), JSON.stringify(value));
  const artifact = name => path.join(input.projectRoot, `artifacts/${name}.json`);
  const explicitArgs = [validateScript, "wardrobe-generation", "--project-root", input.projectRoot];
  for (const name of ["characters", "reference-assets", "checkpoint", "characters-checkpoint", "request"]) explicitArgs.push(`--${name}`, artifact(name));
  // The explicit path keeps working while the canonical visual-design
  // checkpoint does not exist yet (backward compatibility).
  await assert.rejects(stat(path.join(input.projectRoot, "checkpoint_visual_design.json")));
  const explicit = await run(process.execPath, explicitArgs);
  assert.equal(JSON.parse(explicit.stdout).valid, true);

  // The canonical visual-design checkpoint supplies every input.
  const designPath = path.join(input.projectRoot, "checkpoint_visual_design.json");
  await writeFile(designPath, JSON.stringify(checkpoint));
  const designArgs = [validateScript, "wardrobe-generation", "--project-root", input.projectRoot,
    "--visual-design-checkpoint", designPath, "--request", artifact("request")];
  const design = await run(process.execPath, designArgs);
  assert.equal(JSON.parse(design.stdout).valid, true);

  // Fail closed: once the canonical checkpoint exists, an explicit checkpoint
  // that differs from it is rejected even when its own plan approval is intact.
  const staleCheckpoint = {
    ...checkpoint,
    metadata: { ...checkpoint.metadata, wardrobe_image_batch_approval: { user_approved: true, plan_sha256: hash("stale plan") } },
  };
  const stalePath = artifact("checkpoint-stale");
  await writeFile(stalePath, JSON.stringify(staleCheckpoint));
  const staleArgs = explicitArgs.map(value => value === artifact("checkpoint") ? stalePath : value);
  await assert.rejects(run(process.execPath, staleArgs), /differs from the current checkpoint/i);

  // Fail closed: explicit --characters must match the approved characters checkpoint.
  const tamperedCharacters = structuredClone(input.characters); tamperedCharacters.characters[0].name = "另一个";
  const tamperedPath = artifact("characters-tampered");
  await writeFile(tamperedPath, JSON.stringify(tamperedCharacters));
  const tamperedArgs = explicitArgs.map(value => value === artifact("characters") ? tamperedPath : value);
  await assert.rejects(run(process.execPath, tamperedArgs), /differs from the approved character source/i);

  // Fail closed: explicit mode without an approved character source is rejected.
  const missingSourceArgs = explicitArgs.filter((value, index) => value !== "--characters-checkpoint" && explicitArgs[index - 1] !== "--characters-checkpoint");
  await assert.rejects(run(process.execPath, missingSourceArgs), /requires an approved character source/i);

  // Fail closed: a non-visual_design checkpoint cannot be passed as the stage source.
  const wrongStagePath = artifact("checkpoint-wrong-stage");
  await writeFile(wrongStagePath, JSON.stringify({ ...checkpoint, stage: "reference_assets" }));
  const wrongStageArgs = [validateScript, "wardrobe-generation", "--project-root", input.projectRoot,
    "--visual-design-checkpoint", wrongStagePath, "--request", artifact("request")];
  await assert.rejects(run(process.execPath, wrongStageArgs), /stage must be visual_design/i);

  // Fail closed: the supplied visual-design checkpoint must match the canonical project checkpoint.
  const tamperedDesignPath = artifact("checkpoint-visual-design-tampered");
  await writeFile(tamperedDesignPath, JSON.stringify({ ...checkpoint, artifacts: { ...checkpoint.artifacts, short_drama_characters: tamperedCharacters } }));
  const tamperedDesignArgs = [validateScript, "wardrobe-generation", "--project-root", input.projectRoot,
    "--visual-design-checkpoint", tamperedDesignPath, "--request", artifact("request")];
  await assert.rejects(run(process.execPath, tamperedDesignArgs), /differs from the current checkpoint/i);

  // Fail closed: an explicit --characters that differs from the visual-design checkpoint is rejected.
  const designCharactersArgs = [...designArgs, "--characters", tamperedPath];
  await assert.rejects(run(process.execPath, designCharactersArgs), /--characters differs from the visual-design checkpoint/i);
});

test("wardrobe generation refuses a character directory symlink to another character", async (t) => {
  const input=await wardrobeFixture(t);
  const profile=input.characters.characters[0];
  const record=input.referenceAssets.character_references[0];
  const variant=record.outfits[0].variants[0];
  const base=path.join(input.projectRoot,"assets/images/characters");
  await rename(path.join(base,"C01"),path.join(base,"C02"));
  await symlink(path.join(base,"C02"),path.join(base,"C01"));
  await mkdir(path.join(base,"C02/v2"),{recursive:true});
  const item={stage:"identity",character_id:"C01",outfit_id:"daily",variant_id:"base",version:1,output_path:"assets/images/characters/C01/v2/new.png",source_tool:"image_selector",preferred_tool:"test-image",aspect_ratio:"2:3",provider:"test",model:"test",source_prompt:"identity",source_prompt_sha256:hash("identity"),identity_sha256:variant.identity_sha256,outfit_sha256:variant.outfit_sha256,variant_sha256:variant.variant_sha256};
  const plan=Buffer.from(JSON.stringify({visual_style_sha256:variant.visual_style_sha256,estimated_cost:1,items:[item]}));
  await mkdir(path.join(input.projectRoot,"artifacts"),{recursive:true});
  await writeFile(path.join(input.projectRoot,"artifacts/wardrobe-plan.json"),plan);
  const checkpoint={stage:"reference_assets",status:"in_progress",artifacts:{short_drama_reference_assets:input.referenceAssets},metadata:{wardrobe_image_batch_approval:{user_approved:true,plan_sha256:hash(plan)},review_artifacts:{wardrobe_image_batch_plan:{path:"artifacts/wardrobe-plan.json",sha256:hash(plan)}}}};
  const characterCheckpoint={stage:"characters",status:"completed",human_approved:true,artifacts:{short_drama_characters:input.characters}};
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({projectRoot:input.projectRoot,characters:input.characters,profile,baseline:record.identity_baseline,variant,checkpoint,item,characterCheckpoint}),/character directory/i);
});

test("wardrobe generation cannot use a style different from the approved proposal", async (t) => {
  const input=await wardrobeFixture(t);
  const profile=input.characters.characters[0],record=input.referenceAssets.character_references[0],variant=record.outfits[0].variants[0];
  const item={stage:"identity",character_id:"C01",outfit_id:"daily",variant_id:"base",version:1,output_path:"assets/images/characters/C01/v2/new.png",source_tool:"image_selector",preferred_tool:"test-image",aspect_ratio:"2:3",provider:"test",model:"test",source_prompt:"identity",source_prompt_sha256:hash("identity"),identity_sha256:variant.identity_sha256,outfit_sha256:variant.outfit_sha256,variant_sha256:variant.variant_sha256};
  const plan=Buffer.from(JSON.stringify({visual_style_sha256:hash("different"),estimated_cost:1,items:[item]}));
  await mkdir(path.join(input.projectRoot,"artifacts"),{recursive:true});
  await mkdir(path.join(input.projectRoot,"assets/images/characters/C01/v2"),{recursive:true});
  await writeFile(path.join(input.projectRoot,"artifacts/wardrobe-plan.json"),plan);
  const checkpoint={stage:"reference_assets",status:"in_progress",artifacts:{short_drama_reference_assets:input.referenceAssets},metadata:{wardrobe_image_batch_approval:{user_approved:true,plan_sha256:hash(plan)},review_artifacts:{wardrobe_image_batch_plan:{path:"artifacts/wardrobe-plan.json",sha256:hash(plan)}}}};
  const characterCheckpoint={stage:"characters",status:"completed",human_approved:true,artifacts:{short_drama_characters:input.characters}};
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({projectRoot:input.projectRoot,characters:input.characters,profile,baseline:record.identity_baseline,variant,checkpoint,item,characterCheckpoint}),/style.*approved/i);
});

async function legacyBuiltinRequestFixture(t) {
  const input = await wardrobeFixture(t);
  const root = input.projectRoot;
  const profile = input.characters.characters[0];
  const record = input.referenceAssets.character_references[0];
  const baseline = record.identity_baseline;
  const variant = record.outfits[0].variants[0];
  record.generation_lineage = { nodes: [{
    id: "identity", path: baseline.path, sha256: baseline.sha256, operation: "origin", inputs: [],
    origin_evidence: { kind: "text_generation", source_tool: baseline.source_tool, prompt_sha256: baseline.source_prompt_sha256 },
  }] };
  await mkdir(path.join(root, "artifacts"), { recursive: true });
  await mkdir(path.join(root, "assets/images/characters/C01/v2"), { recursive: true });
  const item = {
    stage: "anchor", character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1,
    output_path: "assets/images/characters/C01/v2/builtin-anchor.png",
    source_tool: "image_gen__imagegen", execution_tool: "image_gen__imagegen", preferred_tool: "image_gen__imagegen",
    provider: "built-in image generation", model: "not disclosed by tool", aspect_ratio: "2:3",
    source_prompt: "approved edit", source_prompt_sha256: hash("approved edit"),
    identity_sha256: variant.identity_sha256, outfit_sha256: variant.outfit_sha256, variant_sha256: variant.variant_sha256,
    identity_baseline_sha256: baseline.sha256, reference_path: baseline.path, reference_sha256: baseline.sha256,
    inputs: [{ role: "edit_target", path: baseline.path, sha256: baseline.sha256, lineage_node_id: "identity" }],
  };
  async function approvedRequest(value = item, planOverrides = {}) {
    const bytes = Buffer.from(JSON.stringify({
      visual_style_sha256: variant.visual_style_sha256, estimated_cost: null,
      cost_note: "The session tool does not disclose per-image cost.", items: [value], ...planOverrides,
    }));
    const planPath = "artifacts/wardrobe-plan.json";
    await writeFile(path.join(root, planPath), bytes);
    const checkpoint = { stage: "visual_design", status: "in_progress", artifacts: {
      short_drama_characters: input.characters, short_drama_reference_assets: input.referenceAssets,
    }, metadata: { wardrobe_image_batch_approval: { user_approved: true, plan_sha256: hash(bytes) },
      review_artifacts: { wardrobe_image_batch_plan: { path: planPath, sha256: hash(bytes) } } } };
    await writeFile(path.join(root, "checkpoint_visual_design.json"), JSON.stringify(checkpoint));
    return { projectRoot: root, characters: input.characters, profile, baseline, variant, checkpoint,
      item: value, visualDesignCheckpoint: checkpoint };
  }
  return { input, root, profile, record, baseline, variant, item, approvedRequest };
}

test("legacy wardrobe builtin accepts one approved, hash-bound edit with undisclosed cost", async t => {
  const f = await legacyBuiltinRequestFixture(t);
  const request = await f.approvedRequest();
  const result = await wardrobe.validateWardrobeGenerationRequest(request);
  assert.equal(result.valid, true);
  assert.equal(result.edit_depth, 1);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest({ ...request, checkpoint: {
    ...request.checkpoint, metadata: { ...request.checkpoint.metadata, wardrobe_image_batch_approval: { user_approved: false } },
  } }), /approved.*plan/i);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest(f.item, { cost_note: "" })), /cost/i);
});

test("legacy wardrobe builtin rejects extra faces, altered inputs, and a third edit", async t => {
  const f = await legacyBuiltinRequestFixture(t);
  const extra = { ...f.item, inputs: [...f.item.inputs, { ...f.item.inputs[0] }] };
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest(extra)), /one.*input|single.*input/i);
  const wrongTool = { ...f.item, preferred_tool: "image_selector" };
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest(wrongTool, { estimated_cost: 0 })), /plan item|tool/i);
  const request = await f.approvedRequest();
  await writeFile(path.join(f.root, f.baseline.path), "tampered");
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request), /hash/i);
  await writeFile(path.join(f.root, f.baseline.path), "identity");

  const ancestor = "assets/images/characters/C01/v1/ancestor.png";
  const middle = "assets/images/characters/C01/v1/middle.png";
  await writeFile(path.join(f.root, ancestor), "ancestor");
  await writeFile(path.join(f.root, middle), "middle");
  f.record.generation_lineage.nodes = [
    { id: "ancestor", path: ancestor, sha256: hash("ancestor"), operation: "origin", inputs: [],
      origin_evidence: { kind: "text_generation", source_tool: "image_selector", prompt_sha256: hash("prompt") } },
    { id: "middle", path: middle, sha256: hash("middle"), operation: "edit", inputs: [{ role: "edit_target", node_id: "ancestor" }] },
    { id: "identity", path: f.baseline.path, sha256: f.baseline.sha256, operation: "edit", inputs: [{ role: "edit_target", node_id: "middle" }] },
  ];
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest()), /depth.*two/i);
});

async function legacyDirectRevisionFixture(t) {
  const f = await legacyBuiltinRequestFixture(t);
  const { root, record } = f;
  const original = f.baseline;
  const intermediatePath = "assets/images/characters/C01/v1/intermediate.png";
  const approvedPath = "assets/images/characters/C01/v1/approved-identity.png";
  await writeFile(path.join(root, intermediatePath), "intermediate");
  await writeFile(path.join(root, approvedPath), "approved identity");
  const baseline = { ...original, path: approvedPath, sha256: hash("approved identity"),
    source_image_path: intermediatePath, source_image_sha256: hash("intermediate"), lineage_node_id: "approved" };
  record.previous_identity_baselines = [original];
  record.identity_baseline = baseline;
  const sourceVariant = f.variant;
  const variant = { variant_id: "base", version: 4, purpose: "current", status: "planned", approved: false };
  record.outfits[0].variants.push(variant);
  record.generation_lineage.nodes.push(
    { id: "intermediate", path: intermediatePath, sha256: hash("intermediate"), operation: "edit", inputs: [{ role: "edit_target", node_id: "identity" }] },
    { id: "approved", path: approvedPath, sha256: baseline.sha256, operation: "edit", inputs: [{ role: "edit_target", node_id: "intermediate" }] },
    { id: "old-outfit", path: sourceVariant.anchor_path, sha256: sourceVariant.anchor_sha256, operation: "edit", inputs: [{ role: "edit_target", node_id: "identity" }] },
  );
  const item = { ...f.item, version: 4, source_policy: "individual_source_revision", source_variant_version: 1,
    identity_baseline_sha256: baseline.sha256, variant_sha256: wardrobe.variantDigest(variant),
    reference_path: sourceVariant.anchor_path, reference_sha256: sourceVariant.anchor_sha256,
    inputs: [{ role: "edit_target", path: sourceVariant.anchor_path, sha256: sourceVariant.anchor_sha256, lineage_node_id: "old-outfit" }] };
  async function approvedRequest(value = item) {
    const request = await f.approvedRequest(value);
    return { ...request, baseline, variant };
  }
  return { ...f, baseline, variant, sourceVariant, item, approvedRequest };
}

test("legacy wardrobe builtin can revise an outfit's own source within two edits", async t => {
  const f = await legacyDirectRevisionFixture(t);
  const result = await wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest());
  assert.equal(result.valid, true);
  assert.equal(result.edit_depth, 2);
  const missingSource = { ...f.item, source_variant_version: 99 };
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest(missingSource)), /source.*variant/i);
});

test("legacy wardrobe builtin direct revision rejects a different person's origin", async t => {
  const f = await legacyDirectRevisionFixture(t);
  const otherPath = "assets/images/characters/C01/v1/other-origin.png";
  await writeFile(path.join(f.root, otherPath), "other");
  f.record.generation_lineage.nodes.push({ id: "other", path: otherPath, sha256: hash("other"),
    operation: "origin", inputs: [], origin_evidence: { kind: "text_generation", source_tool: "image_selector", prompt_sha256: hash("other prompt") } });
  f.record.generation_lineage.nodes.find(node => node.id === "old-outfit").inputs = [{ role: "edit_target", node_id: "other" }];
  f.sourceVariant.identity_baseline_sha256 = hash("other");
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest()), /same.*origin/i);
});

async function legacyBuiltinResultFixture(t) {
  const f = await legacyBuiltinRequestFixture(t);
  const { root, baseline, record, variant } = f;
  const samplePath = "assets/images/characters/C01/v2/accepted-sample.png";
  await writeFile(path.join(root, samplePath), "sample");
  const historicalPath = "history/original-checkpoint.json";
  await mkdir(path.join(root, "history"), { recursive: true });
  const historical = Buffer.from(JSON.stringify({ stage: "characters", artifacts: { short_drama_reference_assets: {
    character_references: [{ character_id: "C01", identity_baseline: baseline }],
  } } }));
  await writeFile(path.join(root, historicalPath), historical);
  const oldPlanPath = "artifacts/previous-plan.json";
  const oldPlan = Buffer.from(JSON.stringify({ visual_style_sha256: variant.visual_style_sha256 }));
  await writeFile(path.join(root, oldPlanPath), oldPlan);
  const plan = { status: "approved", scope: "single_sample_only", image_count: 1,
    character_id: "C01", execution_tool: "image_gen__imagegen", source_tool: "image_gen__imagegen",
    provider: "built-in image generation", model: "not disclosed by tool", cost_usd: null,
    cost_note: "The session tool does not disclose per-image cost.", reference_role: "sole_edit_target",
    reference_path: baseline.path, reference_sha256: baseline.sha256, output_path: samplePath,
    prompt: "approved edit", prompt_sha256: hash("approved edit"), previous_plan: oldPlanPath };
  const result = { character_id: "C01", path: samplePath, sha256: hash("sample"),
    source_tool: plan.source_tool, provider: plan.provider, model: plan.model,
    prompt: plan.prompt, prompt_sha256: plan.prompt_sha256,
    plan: { path: "artifacts/wardrobe_session_plan.json", sha256: hash(Buffer.from(JSON.stringify(plan))) },
    inputs: [{ role: "sole_edit_target", path: baseline.path, sha256: baseline.sha256 }] };
  const approval = { character_id: "C01", path: samplePath, sha256: hash("sample"), user_approved: true };
  const lineage = { input_node_id: "identity", output_node_id: "sample", original_checkpoint: {
    path: historicalPath, sha256: hash(historical),
  }, nodes: [...record.generation_lineage.nodes, { id: "sample", path: samplePath, sha256: hash("sample"),
    operation: "edit", inputs: [{ role: "edit_target", node_id: "identity" }] }] };
  const refs = {};
  for (const [name, value] of Object.entries({ wardrobe_session_plan: plan, wardrobe_session_result: result,
    wardrobe_session_approval: approval, wardrobe_session_lineage: lineage })) {
    const rel = `artifacts/${name}.json`, bytes = Buffer.from(JSON.stringify(value));
    await writeFile(path.join(root, rel), bytes); refs[name] = { path: rel, sha256: hash(bytes) };
  }
  refs.wardrobe_image_batch_plan = { path: oldPlanPath, sha256: hash(oldPlan) };
  const checkpoint = { stage: "visual_design", status: "in_progress", artifacts: {
    short_drama_characters: f.input.characters, short_drama_reference_assets: f.input.referenceAssets,
  }, metadata: { wardrobe_session_plan_approval: { user_approved: true, plan_sha256: refs.wardrobe_session_plan.sha256 },
    review_artifacts: refs } };
  await writeFile(path.join(root, "checkpoint_visual_design.json"), JSON.stringify(checkpoint));
  return { ...f, samplePath, checkpoint, plan, result, approval, lineage, refs };
}

test("legacy wardrobe builtin result validates the approved sample and its actual lineage", async t => {
  const f = await legacyBuiltinResultFixture(t);
  const args = [validateScript, "wardrobe-session-result", "--project-root", f.root,
    "--visual-design-checkpoint", path.join(f.root, "checkpoint_visual_design.json")];
  const { stdout } = await run(process.execPath, args);
  assert.deepEqual(JSON.parse(stdout), { valid: true, character_id: "C01", path: f.samplePath,
    sha256: hash("sample"), edit_depth: 1 });
  await writeFile(path.join(f.root, f.samplePath), "tampered sample");
  await assert.rejects(run(process.execPath, args), /hash/i);
});

test("legacy wardrobe builtin result rejects missing approval and altered plan", async t => {
  const f = await legacyBuiltinResultFixture(t);
  const args = [validateScript, "wardrobe-session-result", "--project-root", f.root,
    "--visual-design-checkpoint", path.join(f.root, "checkpoint_visual_design.json")];
  const unapproved = { ...f.checkpoint, metadata: { ...f.checkpoint.metadata,
    wardrobe_session_plan_approval: { user_approved: false, plan_sha256: f.refs.wardrobe_session_plan.sha256 } } };
  await writeFile(path.join(f.root, "checkpoint_visual_design.json"), JSON.stringify(unapproved));
  await assert.rejects(run(process.execPath, args), /approved.*plan/i);
  await writeFile(path.join(f.root, "checkpoint_visual_design.json"), JSON.stringify(f.checkpoint));
  await writeFile(path.join(f.root, f.refs.wardrobe_session_plan.path), "changed");
  await assert.rejects(run(process.execPath, args), /hash/i);
});

test("legacy wardrobe builtin result remains verifiable after promoting the approved sample", async t => {
  const f = await legacyBuiltinResultFixture(t);
  f.record.previous_identity_baselines = [f.baseline];
  f.record.identity_baseline = { status: "approved", path: f.samplePath, sha256: hash("sample") };
  await writeFile(path.join(f.root, "checkpoint_visual_design.json"), JSON.stringify(f.checkpoint));
  const args = [validateScript, "wardrobe-session-result", "--project-root", f.root,
    "--visual-design-checkpoint", path.join(f.root, "checkpoint_visual_design.json")];
  assert.equal(JSON.parse((await run(process.execPath, args)).stdout).valid, true);
});

test("legacy wardrobe builtin result keeps its original style plan when the next batch is prepared", async t => {
  const f = await legacyBuiltinResultFixture(t);
  const refs = f.checkpoint.metadata.review_artifacts;
  refs.wardrobe_session_style_plan = refs.wardrobe_image_batch_plan;
  refs.wardrobe_image_batch_plan = { path: "artifacts/next-plan.json", sha256: hash("next plan") };
  await writeFile(path.join(f.root, "artifacts/next-plan.json"), "next plan");
  await writeFile(path.join(f.root, "checkpoint_visual_design.json"), JSON.stringify(f.checkpoint));
  const args = [validateScript, "wardrobe-session-result", "--project-root", f.root,
    "--visual-design-checkpoint", path.join(f.root, "checkpoint_visual_design.json")];
  assert.equal(JSON.parse((await run(process.execPath, args)).stdout).valid, true);
});

test("wardrobe first generation approves plans after each source image exists", async (t) => {
  const input=await wardrobeFixture(t);
  const profile=input.characters.characters[0];
  const styleHash=input.referenceAssets.character_references[0].identity_baseline.visual_style_sha256;
  const baseline={status:"planned"};
  const variant={variant_id:"base",version:1,visual_overrides:{}};
  input.referenceAssets.character_references[0].identity_baseline=baseline;
  input.referenceAssets.character_references[0].outfits[0].variants[0]=variant;
  const root=input.projectRoot;
  const characterCheckpoint={stage:"characters",status:"completed",human_approved:true,artifacts:{short_drama_characters:input.characters}};
  await mkdir(path.join(root,"artifacts"),{recursive:true});
  await mkdir(path.join(root,"assets/images/characters/C01/v2"),{recursive:true});
  async function approve(stage, reference) {
    const item={stage,character_id:"C01",outfit_id:"daily",variant_id:"base",version:1,output_path:`assets/images/characters/C01/v2/${stage}.png`,source_tool:"image_selector",preferred_tool:"test-image",aspect_ratio:"2:3",provider:"test",model:"test",source_prompt:"prompt",source_prompt_sha256:hash("prompt"),identity_sha256:wardrobe.visualIdentityDigest(profile),outfit_sha256:wardrobe.outfitDigest(profile.outfits[0]),variant_sha256:wardrobe.variantDigest(variant),...reference};
    const bytes=Buffer.from(JSON.stringify({visual_style_sha256:styleHash,estimated_cost:1,items:[item]}));
    await writeFile(path.join(root,"artifacts/wardrobe-plan.json"),bytes);
    const checkpoint={stage:"reference_assets",status:"in_progress",artifacts:{short_drama_reference_assets:input.referenceAssets},metadata:{wardrobe_image_batch_approval:{user_approved:true,plan_sha256:hash(bytes)},review_artifacts:{wardrobe_image_batch_plan:{path:"artifacts/wardrobe-plan.json",sha256:hash(bytes)}}}};
    await writeFile(path.join(root,"checkpoint_reference_assets.json"),JSON.stringify(checkpoint));
    await wardrobe.validateWardrobeGenerationRequest({projectRoot:root,characters:input.characters,profile,baseline,variant,checkpoint,item,characterCheckpoint});
    await writeFile(path.join(root,item.output_path),stage);
    return item;
  }
  const identity=await approve("identity",{});
  Object.assign(baseline,{status:"approved",path:identity.output_path,sha256:hash("identity"),identity_sha256:identity.identity_sha256,visual_style_sha256:styleHash});
  const anchor=await approve("anchor",{identity_baseline_sha256:baseline.sha256,reference_path:baseline.path,reference_sha256:baseline.sha256});
  Object.assign(variant,{anchor_status:"approved",anchor_path:anchor.output_path,anchor_sha256:hash("anchor"),identity_sha256:anchor.identity_sha256,outfit_sha256:anchor.outfit_sha256,variant_sha256:anchor.variant_sha256,identity_baseline_sha256:baseline.sha256,visual_style_sha256:baseline.visual_style_sha256});
  await approve("view",{identity_baseline_sha256:baseline.sha256,anchor_sha256:variant.anchor_sha256,reference_path:variant.anchor_path,reference_sha256:variant.anchor_sha256});
});

test("shot wardrobe binds approved outfit exactly and reuses the same asset", async (t) => {
  const input = await wardrobeFixture(t);
  const [daily, formal] = input.referenceAssets.character_references[0].outfits;
  daily.variants[0].catalog_asset_id = "C01-daily-base-v1";
  formal.variants[0].catalog_asset_id = "C01-formal-base-v1";
  const assets = Object.fromEntries([daily, formal].map(outfit => {
    const variant = outfit.variants[0];
    const meta = { character_id: "C01", outfit_id: outfit.outfit_id, variant_id: variant.variant_id, version: variant.version,
      identity_sha256: variant.identity_sha256, outfit_sha256: variant.outfit_sha256, variant_sha256: variant.variant_sha256, visual_style_sha256: variant.visual_style_sha256,
      identity_baseline_sha256: variant.identity_baseline_sha256, anchor_sha256: variant.anchor_sha256,
      identity_baseline_path: input.referenceAssets.character_references[0].identity_baseline.path, anchor_path: variant.anchor_path };
    return [variant.catalog_asset_id, { kind: "character", entity_id: "C01", state: `${outfit.outfit_id}/${variant.variant_id}/${variant.version}`, metadata: { wardrobe: meta },
      path: variant.views[0].path, reference_images: variant.views.map(({role, path}) => ({role, path})) }];
  }));
  await mkdir(path.join(input.projectRoot, "artifacts"), { recursive: true });
  await writeFile(path.join(input.projectRoot, "artifacts/narrative_assets.json"), JSON.stringify({assets}));
  await saveApprovedWardrobeInputs(input);
  const binding = { character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1 };
  const cut = { characters: ["C01", "VO"], character_outfits: [binding] };
  assert.equal(typeof wardrobe.resolveShotWardrobeBindings, "function");
  const result = await wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "identity_refmod" });
  assert.deepEqual(result.map(row => row.catalog_asset_id), ["C01-daily-base-v1"]);
  assert.deepEqual(await wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "identity_refmod" }), result);
  const changed = await wardrobe.resolveShotWardrobeBindings({ ...input, cut: { ...cut, character_outfits: [{ ...binding, outfit_id: "formal" }] }, strategy: "identity_refmod" });
  assert.equal(changed[0].catalog_asset_id, "C01-formal-base-v1");
  const formalView = path.join(input.projectRoot, formal.variants[0].views[0].path);
  await writeFile(formalView, "changed formal view");
  assert.equal((await wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "identity_refmod" }))[0].catalog_asset_id, "C01-daily-base-v1");
  await assert.rejects(wardrobe.resolveShotWardrobeBindings({ ...input, cut: { ...cut, character_outfits: [{ ...binding, outfit_id: "formal" }] }, strategy: "identity_refmod" }), /hash|current/i);
  await writeFile(formalView, "formal-portrait_front");
  await assert.rejects(wardrobe.resolveShotWardrobeBindings({ ...input, cut: { ...cut, character_outfits: [binding, binding] }, strategy: "identity_refmod" }), /duplicate|ambiguous/i);
  daily.variants[0].anchor_status = "generated";
  await saveApprovedWardrobeInputs(input);
  await assert.rejects(wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "identity_refmod" }), /approved.*anchor/i);
});

test("text-only shot keeps confirmed outfit bindings without identity images", async (t) => {
  const input = await wardrobeFixture(t);
  await approveWardrobeRoute(input, "text_only");
  input.referenceAssets.character_references = [];
  const second = structuredClone(input.characters.characters[0]); second.id = "C02";
  input.characters.characters.push(second);
  await saveApprovedWardrobeInputs(input);
  const cut = { characters: ["C02", "VO", "C01"], character_outfits: [
    { character_id: "C02", outfit_id: "formal", variant_id: "base", version: 1 },
    { character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1 },
  ] };
  const result = await wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "text_only" });
  assert.deepEqual(result.map(row => row.character_id), ["C02", "C01"]);
  assert.equal(result.some(row => row.catalog_asset_id), false);
  second.outfits[1].approval = "pending";
  await saveApprovedWardrobeInputs(input);
  await assert.rejects(wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "text_only" }), /approved.*outfit/i);
});

test("wardrobe shot cannot silently change the approved proposal route", async (t) => {
  const input = await wardrobeFixture(t);
  const cut = { characters: ["C01"], character_outfits: [{ character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1 }] };
  const altered = structuredClone(input.proposal); altered.metadata.character_reference_strategy = "text_only";
  await assert.rejects(wardrobe.resolveShotWardrobeBindings({ ...input, proposal: altered, cut, strategy: "text_only" }), /proposal.*approved/i);
});

test("wardrobe shot rejects a character bible not approved by the project", async (t) => {
  const input = await wardrobeFixture(t);
  await approveWardrobeRoute(input, "text_only");
  await writeFile(path.join(input.projectRoot, "checkpoint_characters.json"), JSON.stringify({stage:"characters",status:"awaiting_human",human_approved:false,artifacts:{short_drama_characters:input.characters}}));
  const cut = { characters: ["C01"], character_outfits: [{ character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1 }] };
  await assert.rejects(wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "text_only" }), /approved.*characters/i);
});

test("shot wardrobe rejects a catalog asset for a different outfit", async (t) => {
  const input = await wardrobeFixture(t);
  const [daily, formal] = input.referenceAssets.character_references[0].outfits;
  daily.variants[0].catalog_asset_id = "shared";
  const file = path.join(input.projectRoot, "artifacts/narrative_assets.json");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ assets: { shared: { kind: "character", entity_id: "C01", metadata: { wardrobe: { outfit_id: "formal" } }, reference_images: formal.variants[0].views } } }));
  await saveApprovedWardrobeInputs(input);
  const cut = { characters: ["C01"], character_outfits: [{ character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1 }] };
  await assert.rejects(wardrobe.resolveShotWardrobeBindings({ ...input, cut, strategy: "identity_refmod" }), /catalog.*outfit|catalog.*mismatch/i);
});

test("approved outfit registered by NarrativeAssets resolves for multiple shots", async (t) => {
  const input=await wardrobeFixture(t);
  const record=input.referenceAssets.character_references[0],variant=record.outfits[0].variants[0];
  const bundle=path.join(input.projectRoot,"registration.json");
  await writeFile(bundle,JSON.stringify({variant,baseline:record.identity_baseline}));
  const python='import json,sys; from lib.narrative_assets import NarrativeAssets; data=json.load(open(sys.argv[2])); print(NarrativeAssets(sys.argv[1]).put_wardrobe_asset("C01","daily",data["variant"],data["baseline"],description="常服"))';
  const {stdout}=await run("python3",["-c",python,input.projectRoot,bundle]);
  variant.catalog_asset_id=stdout.trim();
  await saveApprovedWardrobeInputs(input);
  const binding={character_id:"C01",outfit_id:"daily",variant_id:"base",version:1};
  const first=await wardrobe.resolveShotWardrobeBindings({...input,cut:{characters:["C01"],character_outfits:[binding]},strategy:"identity_refmod"});
  const second=await wardrobe.resolveShotWardrobeBindings({...input,cut:{characters:["C01"],character_outfits:[binding]},strategy:"identity_refmod"});
  assert.equal(first[0].catalog_asset_id,variant.catalog_asset_id);
  assert.deepEqual(second,first);
});

test("wardrobe shot resolution requires the exact approved storyboard snapshot", async (t) => {
  const input = await wardrobeFixture(t);
  input.referenceAssets.character_references = [];
  const cut = { seconds: 3, characters: ["C01"], character_outfits: [{ character_id: "C01", outfit_id: "daily", variant_id: "base", version: 1 }] };
  const storyboard = { episodes: [{ ep: 1, segments: [{ id: "E01-01", cuts: [cut] }] }] };
  const checkpoint = { stage: "storyboard", status: "completed", human_approved: true, artifacts: { short_drama_storyboard: structuredClone(storyboard) } };
  await writeFile(path.join(input.projectRoot, "checkpoint_storyboard.json"), JSON.stringify(checkpoint));
  assert.equal(typeof wardrobe.resolveApprovedStoryboardCut, "function");
  assert.deepEqual(await wardrobe.resolveApprovedStoryboardCut({ projectRoot: input.projectRoot, storyboard, checkpoint, shotId: "E01-01-C01" }), cut);
  await assert.rejects(wardrobe.resolveApprovedStoryboardCut({ projectRoot: input.projectRoot, storyboard, checkpoint: { ...checkpoint, human_approved: false }, shotId: "E01-01-C01" }), /approved.*storyboard/i);
  const edited = structuredClone(storyboard); edited.episodes[0].segments[0].cuts[0].seconds = 4;
  await assert.rejects(wardrobe.resolveApprovedStoryboardCut({ projectRoot: input.projectRoot, storyboard: edited, checkpoint, shotId: "E01-01-C01" }), /storyboard.*differs/i);
});

test("wardrobe shot rejects stale storyboard semantic review after character revision", async (t) => {
  const input=await wardrobeFixture(t);
  const cut={seconds:3,characters:["C01"],character_outfits:[{character_id:"C01",outfit_id:"daily",variant_id:"base",version:1}]};
  const storyboard={episodes:[{ep:1,segments:[{id:"E01-01",cuts:[cut]}]}]};
  const context={script:null,outline:null,cast:input.characters,art:input.art};
  storyboard.semantic_review={method:"llm",model:"test",source:semanticSource(storyboard,context),checks:Object.fromEntries(["dialogue-fit","h3-lang","frame-prompt","seedance-shot","size-phrase"].map(id=>[id,{ok:true,detail:"reviewed"}]))};
  const checkpoint={stage:"storyboard",status:"completed",human_approved:true,artifacts:{short_drama_storyboard:storyboard}};
  await writeFile(path.join(input.projectRoot,"checkpoint_storyboard.json"),JSON.stringify(checkpoint));
  await wardrobe.resolveApprovedStoryboardCut({projectRoot:input.projectRoot,storyboard,checkpoint,shotId:"E01-01-C01",context});
  const changed=structuredClone(context); changed.cast.characters[0].outfits[0].top="新外套";
  await assert.rejects(wardrobe.resolveApprovedStoryboardCut({projectRoot:input.projectRoot,storyboard,checkpoint,shotId:"E01-01-C01",context:changed}),/semantic.*review/i);
});

test("wardrobe-shot CLI uses approved current project snapshots for text-only", async (t) => {
  const input=await wardrobeFixture(t);
  await approveWardrobeRoute(input,"text_only");
  const script={source:"故事"},outline={source:"故事"};
  const cut={seconds:3,characters:["C01"],character_outfits:[{character_id:"C01",outfit_id:"daily",variant_id:"base",version:1}]};
  const board={episodes:[{ep:1,segments:[{id:"E01-01",cuts:[cut]}]}]};
  const context={script,outline,cast:input.characters,art:input.art};
  board.semantic_review={method:"llm",model:"test",source:semanticSource(board,context),checks:Object.fromEntries(["dialogue-fit","h3-lang","frame-prompt","seedance-shot","size-phrase"].map(id=>[id,{ok:true,detail:"reviewed"}]))};
  const snapshots={adaptation:["short_drama_outline",outline],art:["short_drama_art",input.art],drama_script:["short_drama_script",script],storyboard:["short_drama_storyboard",board]};
  const files={storyboard:board,characters:input.characters,"reference-assets":input.referenceAssets,art:input.art,proposal:input.proposal,"decision-log":input.decisionLog,script,outline};
  await mkdir(path.join(input.projectRoot,"artifacts"),{recursive:true});
  for(const [stage,[key,value]] of Object.entries(snapshots)) await writeFile(path.join(input.projectRoot,`checkpoint_${stage}.json`),JSON.stringify({stage,status:"completed",human_approved:true,artifacts:{[key]:value}}));
  for(const [name,value] of Object.entries(files)) await writeFile(path.join(input.projectRoot,`artifacts/${name}.json`),JSON.stringify(value));
  const args=[validateScript,"wardrobe-shot","--project-root",input.projectRoot,"--storyboard-checkpoint",path.join(input.projectRoot,"checkpoint_storyboard.json"),"--shot-id","E01-01-C01"];
  for(const name of Object.keys(files)) args.push(`--${name}`,path.join(input.projectRoot,`artifacts/${name}.json`));
  const {stdout}=await run(process.execPath,args);
  assert.equal(JSON.parse(stdout).bindings[0].outfit_id,"daily");
  const artPath=path.join(input.projectRoot,"artifacts/art.json");
  const tamperedPath=path.join(input.projectRoot,"artifacts/art-tampered.json");
  const tamperedArt=structuredClone(input.art); tamperedArt.scenes=[];
  await writeFile(tamperedPath,JSON.stringify(tamperedArt));
  await assert.rejects(run(process.execPath,args.map(value=>value===artPath?tamperedPath:value)),/art input differs/i);
  await writeFile(path.join(input.projectRoot,"checkpoint_proposal.json"),JSON.stringify({stage:"proposal",status:"awaiting_human",human_approved:false,artifacts:{proposal_packet:input.proposal}}));
  await assert.rejects(run(process.execPath,args),/approved proposal checkpoint/i);
});

test("wardrobe-shot CLI resolves visual-design artifacts without removed stage checkpoints", async (t) => {
  const input=await wardrobeFixture(t);
  const record=input.referenceAssets.character_references[0],variant=record.outfits[0].variants[0];
  const bundle=path.join(input.projectRoot,"registration.json");
  await writeFile(bundle,JSON.stringify({variant,baseline:record.identity_baseline}));
  const python='import json,sys; from lib.narrative_assets import NarrativeAssets; data=json.load(open(sys.argv[2])); print(NarrativeAssets(sys.argv[1]).put_wardrobe_asset("C01","daily",data["variant"],data["baseline"],description="常服"))';
  const registration=await run("python3",["-c",python,input.projectRoot,bundle]);
  variant.catalog_asset_id=registration.stdout.trim();
  for(const stage of ["characters","reference_assets","art","storyboard"]) {
    await rm(path.join(input.projectRoot,`checkpoint_${stage}.json`),{force:true});
    await assert.rejects(stat(path.join(input.projectRoot,`checkpoint_${stage}.json`)));
  }
  const script={source:"故事"},outline={source:"故事"};
  const cut={seconds:3,characters:["C01"],character_outfits:[{character_id:"C01",outfit_id:"daily",variant_id:"base",version:1}]};
  const board={episodes:[{ep:1,segments:[{id:"E01-01",cuts:[cut]}]}]};
  const context={script,outline,cast:input.characters,art:input.art};
  board.semantic_review={method:"llm",model:"test",source:semanticSource(board,context),checks:Object.fromEntries(["dialogue-fit","h3-lang","frame-prompt","seedance-shot","size-phrase"].map(id=>[id,{ok:true,detail:"reviewed"}]))};
  await mkdir(path.join(input.projectRoot,"artifacts"),{recursive:true});
  await writeFile(path.join(input.projectRoot,"checkpoint_adaptation.json"),JSON.stringify({stage:"adaptation",status:"completed",human_approved:true,artifacts:{short_drama_outline:outline}}));
  await writeFile(path.join(input.projectRoot,"checkpoint_drama_script.json"),JSON.stringify({stage:"drama_script",status:"completed",human_approved:true,artifacts:{short_drama_script:script}}));
  const designPath=path.join(input.projectRoot,"checkpoint_visual_design.json");
  const design={stage:"visual_design",status:"completed",human_approved:true,artifacts:{
    short_drama_storyboard:board,short_drama_art:input.art,short_drama_characters:input.characters,
    short_drama_reference_assets:input.referenceAssets,short_drama_staging:{source:"故事",locations:[],scenes:[]},
  }};
  await writeFile(designPath,JSON.stringify(design));
  const files={storyboard:board,characters:input.characters,"reference-assets":input.referenceAssets,art:input.art,proposal:input.proposal,"decision-log":input.decisionLog,script,outline};
  for(const [name,value] of Object.entries(files)) await writeFile(path.join(input.projectRoot,`artifacts/${name}.json`),JSON.stringify(value));
  const explicitArgs=[validateScript,"wardrobe-shot","--project-root",input.projectRoot,"--shot-id","E01-01-C01"];
  for(const name of Object.keys(files)) explicitArgs.push(`--${name}`,path.join(input.projectRoot,`artifacts/${name}.json`));
  await assert.rejects(run(process.execPath,explicitArgs),/checkpoint.*(missing|differs)/i);
  const args=[validateScript,"wardrobe-shot","--project-root",input.projectRoot,"--visual-design-checkpoint",designPath,"--shot-id","E01-01-C01"];
  for(const name of Object.keys(files)) args.push(`--${name}`,path.join(input.projectRoot,`artifacts/${name}.json`));
  const {stdout}=await run(process.execPath,args);
  assert.equal(JSON.parse(stdout).bindings[0].outfit_id,"daily");

  const tamperedArt=structuredClone(input.art); tamperedArt.scenes.push({id:"S02"});
  const tamperedArtPath=path.join(input.projectRoot,"artifacts/art-tampered.json");
  await writeFile(tamperedArtPath,JSON.stringify(tamperedArt));
  const artPath=path.join(input.projectRoot,"artifacts/art.json");
  await assert.rejects(run(process.execPath,args.map(value=>value===artPath?tamperedArtPath:value)),/short_drama_art.*differs/i);

  const replacedDesignPath=path.join(input.projectRoot,"checkpoint_visual_design_replaced.json");
  await writeFile(replacedDesignPath,JSON.stringify({...design,artifacts:{...design.artifacts,short_drama_art:tamperedArt}}));
  await assert.rejects(run(process.execPath,args.map(value=>value===designPath?replacedDesignPath:value)),/current checkpoint/i);
});

test("validates scene files and counts an approved character pack", async (t) => {
  assert.deepEqual(await validateReferenceAssets(await fixture(t)), {
    scene_count: 1, approved_character_count: 1, stale_character_ids: [], scene_views: LEGACY_SCENE_VIEWS,
  });
});

test("reports a missing anchor for every art scene without an approved image", async (t) => {
  const input = await fixture(t);
  input.art.scenes.push({ id: "S02" });
  const result = await validateReferenceAssets(input);
  assert.ok(result.scene_views.findings.some(f => f.code === "missing_anchor" && f.detail.includes("S02")));
});

test("rejects an empty art scene list even with an empty image inventory", async (t) => {
  const input = await fixture(t);
  input.art.scenes = [];
  input.referenceAssets.scene_images = [];
  await assert.rejects(validateReferenceAssets(input), /art.*scene/i);
});

test("excludes an unapproved scene image", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.scene_images[0].approved = false;
  const result = await validateReferenceAssets(input);
  assert.ok(result.scene_views.findings.some(f => f.code === "missing_anchor" && f.detail.includes("S01")));
});

test("reference assets require exactly one approved anchor per scene", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, []);
  const secondPath = "assets/images/station-2.png";
  await writeFile(path.join(input.projectRoot, secondPath), "station-2");
  input.referenceAssets.scene_images.push({
    scene_id: "S01", view_id: "S01-V9", role: "establishing", status: "approved", approved: true,
    path: secondPath, sha256: hash("station-2"), anchor_inventory: [],
  });
  const result = await validateReferenceAssets(input);
  assert.ok(result.scene_views.findings.some(f => f.code === "duplicate_anchor"));
});

test("rejects an approved anchor outside the current art inventory", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.scene_images.push({ ...input.referenceAssets.scene_images[0], scene_id: "S02" });
  const result = await validateReferenceAssets(input);
  assert.ok(result.scene_views.findings.some(f => f.code === "unknown_scene" && f.detail.includes("S02")));
});

test("new-style anchors require both role establishing and view_id Sxx-V1", async (t) => {
  const missingViewId = await fixture(t);
  Object.assign(missingViewId.referenceAssets.scene_images[0], { role: "establishing", anchor_inventory: [] });
  const missingViewIdResult = await validateReferenceAssets(missingViewId);
  assert.ok(missingViewIdResult.scene_views.findings.some(f => f.code === "anchor_view_id" && f.detail.includes("S01-V1")));

  const missingRole = await fixture(t);
  Object.assign(missingRole.referenceAssets.scene_images[0], { view_id: "S01-V1", anchor_inventory: [] });
  const missingRoleResult = await validateReferenceAssets(missingRole);
  assert.ok(missingRoleResult.scene_views.findings.some(f => f.code === "anchor_role"));

  const wrongViewId = await fixture(t);
  Object.assign(wrongViewId.referenceAssets.scene_images[0], { role: "establishing", view_id: "S01-V9", anchor_inventory: [] });
  const wrongViewIdResult = await validateReferenceAssets(wrongViewId);
  assert.ok(wrongViewIdResult.scene_views.findings.some(f => f.code === "anchor_view_id" && f.detail.includes("S01-V1")));
});

test("derived views require a camera role and are not mistaken for anchors", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, []);
  const view = await addSceneView(input);
  delete view.role;
  const result = await validateReferenceAssets(input);
  assert.ok(result.scene_views.findings.some(f => f.code === "view_role"));
  assert.ok(!result.scene_views.findings.some(f => f.code === "duplicate_anchor"));
});

test("connection views validate second-space items against the secondary anchor inventory", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, [{ name: "门", count: 1 }]);
  input.art.scenes.push({ id: "S02" });
  const secondaryPath = "assets/images/scenes/S02/location.png";
  await mkdir(path.dirname(path.join(input.projectRoot, secondaryPath)), { recursive: true });
  await writeFile(path.join(input.projectRoot, secondaryPath), "S02-location");
  const secondaryAnchor = {
    scene_id: "S02", view_id: "S02-V1", role: "establishing", status: "approved", approved: true,
    path: secondaryPath, sha256: hash("S02-location"), anchor_inventory: [{ name: "红色沙发", count: 2 }],
  };
  input.referenceAssets.scene_images.push(secondaryAnchor);
  await addSceneView(input, {
    role: "connection",
    visible_inventory: [{ name: "门", count: 1 }, { name: "红色沙发", count: 2 }],
    secondary_inputs: [{ view_id: "S02-V1", path: secondaryAnchor.path, sha256: secondaryAnchor.sha256 }],
  });
  const result = await validateReferenceAssets(input);
  assert.ok(!result.scene_views.findings.some(f => f.code === "inventory_unknown" || f.code === "inventory_exceeds_anchor"));

  input.referenceAssets.scene_images.at(-1).visible_inventory = [{ name: "红色沙发", count: 3 }];
  const exceeded = await validateReferenceAssets(input);
  assert.ok(exceeded.scene_views.findings.some(f => f.code === "inventory_exceeds_anchor" && f.detail.includes("secondary anchor")));
});

test("approvedAnchorsById keeps establishing and legacy rows but not derived views", () => {
  const legacy = { scene_id: "S01", status: "approved", approved: true };
  const anchor = { scene_id: "S02", view_id: "S02-V1", role: "establishing", status: "approved", approved: true };
  const view = { scene_id: "S02", view_id: "S02-V2", role: "reverse_180", status: "approved", approved: true };
  const roleOnlyView = { scene_id: "S03", role: "reverse_180", status: "approved", approved: true };
  const unapprovedAnchor = { scene_id: "S04", view_id: "S04-V1", role: "establishing", status: "generated", approved: false };
  const map = approvedAnchorsById([legacy, anchor, view, roleOnlyView, unapprovedAnchor]);
  assert.deepEqual(map.get("S01"), [legacy]);
  assert.deepEqual(map.get("S02"), [anchor]);
  assert.equal(map.has("S03"), false);
  assert.equal(map.has("S04"), false);
});

test("view inventory must be a subset of the anchor inventory", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, [{ name: "工学转椅", count: 8 }, { name: "无线耳机", count: null }]);
  await addSceneView(input, { visible_inventory: [{ name: "工学转椅", count: 9 }] });
  const exceeded = await validateReferenceAssets(input);
  assert.ok(exceeded.scene_views.findings.some(f => f.code === "inventory_exceeds_anchor"));

  await addSceneView(input, { view_id: "S01-V3", visible_inventory: [{ name: "吊灯", count: 1 }] });
  const unknown = await validateReferenceAssets(input);
  assert.ok(unknown.scene_views.findings.some(f => f.code === "inventory_unknown"));
});

test("derived views must reference the current anchor and declare a single edit", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, [{ name: "门", count: 1 }]);
  await addSceneView(input, {
    derived_from: { view_id: "S01-V1", path: "assets/images/other.png", sha256: hash("other") },
    edit_depth: 2,
    generation_mode: "generate",
    visible_inventory: [{ name: "门", count: 1 }],
  });
  const result = await validateReferenceAssets(input);
  for (const code of ["derived_from", "edit_depth", "generation_mode"]) {
    assert.ok(result.scene_views.findings.some(f => f.code === code), code);
  }
});

test("derived views require a visible inventory", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, [{ name: "门", count: 1 }]);
  const view = await addSceneView(input);
  delete view.visible_inventory;
  const result = await validateReferenceAssets(input);
  assert.ok(result.scene_views.findings.some(f => f.code === "inventory_missing"));
});

test("connection views accept at most one approved secondary anchor", async (t) => {
  const input = await fixture(t);
  const anchor = await makeAnchorEstablishing(input, [{ name: "门", count: 1 }]);
  await addSceneView(input, {
    role: "connection",
    visible_inventory: [{ name: "门", count: 1 }],
    secondary_inputs: [{ path: anchor.path, sha256: anchor.sha256 }, { path: anchor.path, sha256: anchor.sha256 }],
  });
  const excessive = await validateReferenceAssets(input);
  assert.ok(excessive.scene_views.findings.some(f => f.code === "secondary_inputs"));

  input.referenceAssets.scene_images.at(-1).secondary_inputs = [{ path: "assets/images/unknown.png", sha256: hash("unknown") }];
  const unknown = await validateReferenceAssets(input);
  assert.ok(unknown.scene_views.findings.some(f => f.code === "secondary_inputs"));
});

test("staging joins the anchor when the scene also has view rows", async (t) => {
  const input = await fixture(t);
  const anchor = await makeAnchorEstablishing(input);
  await addSceneView(input);
  const staging = {
    locations: [{ sceneId: "S01", readFrom: "picture", referenceImagePath: anchor.path, referenceImageSha256: anchor.sha256 }],
    scenes: [{ sceneId: "S01" }],
  };
  const result = await validateStaging({ projectRoot: input.projectRoot, referenceAssets: input.referenceAssets, staging });
  assert.equal(result.locations, 1);
});

test("reference assets with a storyboard require every cut view to be approved", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, []);
  const storyboard = viewStoryboard({ cuts: [{ locationViewId: "S01-V1" }, { locationViewId: "S01-V2" }] });
  const missing = await validateReferenceAssets({ ...input, storyboard });
  assert.ok(missing.scene_views.findings.some(f => f.code === "unapproved_view" && f.detail.includes("S01-V2")));

  await addSceneView(input, { status: "generated", approved: false });
  const unapproved = await validateReferenceAssets({ ...input, storyboard });
  assert.ok(unapproved.scene_views.findings.some(f => f.code === "unapproved_view" && f.detail.includes("S01-V2")));

  input.referenceAssets.scene_images.at(-1).status = "approved";
  input.referenceAssets.scene_images.at(-1).approved = true;
  const approved = await validateReferenceAssets({ ...input, storyboard });
  assert.ok(!approved.scene_views.findings.some(f => f.code === "unapproved_view" || f.code === "orphan_view"));
});

test("reference assets with a storyboard reject a registered view no cut references", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, [{ name: "门", count: 1 }]);
  await addSceneView(input, { visible_inventory: [{ name: "门", count: 1 }] });
  const storyboard = viewStoryboard({ cuts: [{ locationViewId: "S01-V1" }] });
  const orphan = await validateReferenceAssets({ ...input, storyboard });
  assert.ok(orphan.scene_views.findings.some(f => f.code === "orphan_view" && f.detail.includes("S01-V2")));

  storyboard.episodes[0].segments[0].cuts.push({ locationViewId: "S01-V2" });
  const referenced = await validateReferenceAssets({ ...input, storyboard });
  assert.ok(!referenced.scene_views.findings.some(f => f.code === "orphan_view"));
});

test("rejects a path that escapes the project", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.scene_images[0].path = "..\\outside.png";
  await assert.rejects(validateReferenceAssets(input), /escapes the project/);
});

test("rejects a link to an image outside the project", async (t) => {
  const input = await fixture(t);
  const external = await mkdtemp(path.join(os.tmpdir(), "short-drama-external-"));
  t.after(() => rm(external, { recursive: true, force: true }));
  await writeFile(path.join(external, "station.png"), "station");
  await symlink(external, path.join(input.projectRoot, "external"), "junction");
  input.referenceAssets.scene_images[0].path = "external/station.png";
  await assert.rejects(validateReferenceAssets(input), /escapes the project/);
});

test("rejects a changed approved scene file", async (t) => {
  const input = await fixture(t);
  await writeFile(path.join(input.projectRoot, input.referenceAssets.scene_images[0].path), "replaced");
  await assert.rejects(validateReferenceAssets(input), /S01.*hash/i);
});

test("rejects a changed approved character view file", async (t) => {
  const input = await fixture(t);
  await writeFile(path.join(input.projectRoot, input.referenceAssets.character_references[0].views[0].path), "replaced");
  await assert.rejects(validateReferenceAssets(input), /portrait_front.*hash/i);
});

test("requires all five distinct roles in an approved pack", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.character_references[0].views[1].role = "portrait_front";
  await assert.rejects(validateReferenceAssets(input), /C01.*five.*roles/);
});

test("requires an anchor path and digest for a pack with provenance", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  pack.anchor_stale = true;
  delete pack.anchor_path;
  delete pack.anchor_sha256;
  await assert.rejects(validateReferenceAssets(input), /C01.*requires an approved anchor with a path and SHA-256/);
});

test("rejects two bound images pointing to the same resolved path", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  pack.views[0].path = pack.anchor_path.replaceAll("/", "\\");
  pack.views[0].sha256 = pack.anchor_sha256;
  await assert.rejects(validateReferenceAssets(input), /C01.*six distinct image paths/);
  pack.anchor_stale = true;
  pack.anchor_stale_reason = "Character profile was revised.";
  await assert.rejects(validateReferenceAssets(input), /C01.*six distinct image paths/);
});

test("rejects duplicate resolved view paths on an approved legacy pack", async (t) => {
  const input = await fixture(t);
  const pack = useLegacyPack(input);
  const [front, side] = pack.views;
  side.path = front.path.replace("/v1/", "/v1/../v1/");
  side.sha256 = front.sha256;
  // Legacy packs may also carry an optional anchor. It cannot substitute for a view.
  pack.anchor_path = "assets/images/station.png";
  await assert.rejects(validateReferenceAssets(input), /C01.*five distinct.*paths/);
  pack.stale = true;
  await assert.rejects(validateReferenceAssets(input), /C01.*five distinct.*paths/);
});

test("expires views of a replaced anchor until every view derives from the new anchor", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  pack.anchor_path = pack.anchor_path.replace("anchor.png", "anchor-v2.png");
  await writeFile(path.join(input.projectRoot, pack.anchor_path), "new approved anchor");
  pack.anchor_sha256 = hash("new approved anchor");
  for (const view of pack.views.slice(0, -1)) view.source_anchor_sha256 = pack.anchor_sha256;
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"], scene_views: LEGACY_SCENE_VIEWS,
  });
  pack.views.at(-1).source_anchor_sha256 = pack.anchor_sha256;
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 1, stale_character_ids: [], scene_views: LEGACY_SCENE_VIEWS,
  });
});

test("rejects a new view missing its source anchor digest", async (t) => {
  const input = await fixture(t);
  delete input.referenceAssets.character_references[0].views[0].source_anchor_sha256;
  await assert.rejects(validateReferenceAssets(input), /C01.*portrait_front.*source_anchor_sha256/);
});

test("accepts matching image digests at distinct resolved paths", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  const [front, side] = pack.views;
  await copyFile(path.join(input.projectRoot, front.path), path.join(input.projectRoot, side.path));
  side.sha256 = front.sha256;
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 1, stale_character_ids: [], scene_views: LEGACY_SCENE_VIEWS,
  });
});

for (const state of ["planned", "generated", "approved", "rejected", "stale"]) {
  test(`rejects an anchor in a different character's directory when its pack is ${state}`, async (t) => {
    const input = await fixture(t);
    const pack = input.referenceAssets.character_references[0];
    const otherDirectory = "assets/images/characters/C02";
    await mkdir(path.join(input.projectRoot, otherDirectory));
    const otherPath = `${otherDirectory}/anchor.png`;
    await copyFile(path.join(input.projectRoot, pack.anchor_path), path.join(input.projectRoot, otherPath));
    pack.anchor_path = otherPath;
    pack.status = state === "stale" ? "approved" : state;
    pack.approved = pack.status === "approved";
    if (state === "stale") {
      pack.anchor_stale = true;
      pack.anchor_stale_reason = "Character profile was revised.";
    }
    if (state === "planned" || state === "rejected") {
      pack.anchor_status = state === "planned" ? "generated" : "rejected";
      pack.views = [];
    }
    await assert.rejects(validateReferenceAssets(input), /anchor C01.*assets\/images\/characters\/C01\//);
  });
}

test("rejects an anchor submitted under the wrong character ID even if it resolves to the right file", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  pack.anchor_path = pack.anchor_path.replace("/C01/", "/C02/../C01/");
  await assert.rejects(validateReferenceAssets(input), /anchor C01.*dot segment/);
});

test("rejects a new anchor path containing a single-dot segment", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  pack.anchor_path = pack.anchor_path.replace("/anchor.png", "/./anchor.png");
  await assert.rejects(validateReferenceAssets(input), /anchor C01.*dot segment/);
});

test("rejects a new view path containing a junction followed by a parent segment", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  const outside = path.join(input.projectRoot, "assets/images/other");
  const target = path.join(outside, "nested");
  await mkdir(target, { recursive: true });
  await writeFile(path.join(outside, "portrait_front.png"), "different image");
  await symlink(target, path.join(input.projectRoot, "assets/images/characters/C01/v1/linked"), "junction");
  pack.views[0].path = pack.views[0].path.replace("/portrait_front.png", "/linked/../portrait_front.png");
  await assert.rejects(validateReferenceAssets(input), /portrait_front.*dot segment/);
});

test("rejects a pending view whose link resolves outside its character directory", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  const relativeLink = "assets/images/characters/C01/shared";
  const imageDirectory = path.join(input.projectRoot, "assets/images");
  await symlink(imageDirectory, path.join(input.projectRoot, relativeLink), "junction");
  pack.status = "planned";
  pack.approved = false;
  pack.views = pack.views.slice(0, 1);
  pack.views[0].path = `${relativeLink}/station.png`;
  pack.views[0].sha256 = input.referenceAssets.scene_images[0].sha256;
  await assert.rejects(validateReferenceAssets(input), /portrait_front.*assets\/images\/characters\/C01\//);
});

test("excludes a pack when its character profile changes", async (t) => {
  const input = await fixture(t);
  input.characters.characters[0].image.prompt = "Leather jacket";
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"], scene_views: LEGACY_SCENE_VIEWS,
  });
});

test("excludes a pack when its style digest changes", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.character_references[0].visual_style_sha256 = hash("former-style");
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"], scene_views: LEGACY_SCENE_VIEWS,
  });
});

test("excludes a pack when its stored source prompt changes", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  const stale = { scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"], scene_views: LEGACY_SCENE_VIEWS };
  pack.anchor_source_prompt += " Change the color of the coat.";
  assert.deepEqual(await validateReferenceAssets(input), stale);
  pack.anchor_source_prompt = "Canvas coat character reference";
  pack.views[0].source_prompt += " Change the color of the coat.";
  assert.deepEqual(await validateReferenceAssets(input), stale);
});

test("excludes an earlier approval after the reference style is revised", async (t) => {
  const input = await fixture(t);
  const latest = { ...input.decisionLog.decisions[0], style_details: { label: "Illustrated drama" } };
  input.decisionLog.decisions.push(latest);
  input.proposal.metadata.character_reference_style = latest.style_details;
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"], scene_views: LEGACY_SCENE_VIEWS,
  });
});

test("requires the proposal to match the latest style decision", async (t) => {
  const input = await fixture(t);
  input.decisionLog.decisions.push({ ...input.decisionLog.decisions[0], style_details: { label: "Illustrated drama" } });
  await assert.rejects(validateReferenceAssets(input), /proposal.*latest style decision/i);
});

test("rejects an initial style selection without explicit approval", async (t) => {
  const input = await fixture(t);
  input.decisionLog.decisions[0].user_approved = false;
  await assert.rejects(validateReferenceAssets(input), /latest style decision.*approv/i);
});

test("a pending style revision blocks validation despite a previous approval", async (t) => {
  const input = await fixture(t);
  const pending = { ...input.decisionLog.decisions[0] };
  delete pending.user_approved;
  input.decisionLog.decisions.push(pending);
  await assert.rejects(validateReferenceAssets(input), /latest style decision.*approv/i);
});

test("recognizes explicitly stale anchor and view approvals", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  const stale = { scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"], scene_views: LEGACY_SCENE_VIEWS };
  pack.anchor_stale = true;
  assert.deepEqual(await validateReferenceAssets(input), stale);
  pack.anchor_stale = false;
  pack.views[0].stale = true;
  assert.deepEqual(await validateReferenceAssets(input), stale);
});

for (const [level, field, value] of [
  ["anchor", "anchor_source_prompt_sha256", hash("an anchor prompt")],
  ["anchor", "anchor_reference_prompt_version", 1],
  ["anchor", "anchor_stale", false],
  ["anchor", "anchor_model", "test-model"],
  ["view", "visual_style_sha256", hash("old style")],
  ["view", "version", 1],
  ["view", "source_tool", "image_selector"],
  ["view", "source_anchor_sha256", hash("anchor")],
]) {
  test(`rejects an anchorless pack carrying only new ${level} field ${field}`, async (t) => {
    const input = await fixture(t);
    const pack = useLegacyPack(input);
    const target = level === "view" ? pack.views[0] : pack;
    target[field] = value;
    await assert.rejects(validateReferenceAssets(input), /C01.*anchor_status/);
  });
}

test("rejects incomplete view provenance on an otherwise complete new pack", async (t) => {
  const input = await fixture(t);
  delete input.referenceAssets.character_references[0].views[0].source_prompt_sha256;
  await assert.rejects(validateReferenceAssets(input), /C01.*portrait_front.*source_prompt_sha256/);
});

for (const withStyleDecision of [false, true]) {
  const styleContext = withStyleDecision ? "with a style decision" : "without a style decision";
  test(`counts an anchorless legacy five-view pack ${styleContext}`, async (t) => {
    const input = await fixture(t);
    if (!withStyleDecision) {
      delete input.referenceAssets.metadata;
      input.proposal = {};
      input.decisionLog.decisions = [];
    }
    const pack = useLegacyPack(input);
    const legacyView = pack.views[0];
    const legacyPath = "assets/images/legacy-portrait.png";
    await copyFile(path.join(input.projectRoot, legacyView.path), path.join(input.projectRoot, legacyPath));
    legacyView.path = legacyPath;
    assert.deepEqual(await validateReferenceAssets(input), {
      scene_count: 1, approved_character_count: 1, stale_character_ids: [], scene_views: LEGACY_SCENE_VIEWS,
    });
    legacyView.stale = true;
    legacyView.stale_reason = "Legacy view superseded.";
    pack.stale = true;
    pack.stale_reason = "Legacy pack superseded.";
    assert.deepEqual(await validateReferenceAssets(input), {
      scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"], scene_views: LEGACY_SCENE_VIEWS,
    });
  });
}

test("reference-assets command validates the supplied artifact files", async (t) => {
  const input = await fixture(t);
  const artifacts = {
    art: input.art,
    characters: input.characters,
    proposal: input.proposal,
    "decision-log": input.decisionLog,
    "reference-assets": input.referenceAssets,
  };
  const args = [validateScript, "reference-assets", "--project-root", input.projectRoot];
  for (const [name, artifact] of Object.entries(artifacts)) {
    const file = path.join(input.projectRoot, `${name}.json`);
    await writeFile(file, JSON.stringify(artifact));
    args.push(`--${name}`, file);
  }
  const { stdout } = await run(process.execPath, args);
  assert.deepEqual(JSON.parse(stdout), { scene_count: 1, approved_character_count: 1, stale_character_ids: [], scene_views: LEGACY_SCENE_VIEWS });
});

test("reference-assets command rejects an orphan view against an optional storyboard", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, [{ name: "门", count: 1 }]);
  await addSceneView(input, { visible_inventory: [{ name: "门", count: 1 }] });
  const files = {
    art: input.art,
    characters: input.characters,
    proposal: input.proposal,
    "decision-log": input.decisionLog,
    "reference-assets": input.referenceAssets,
    storyboard: viewStoryboard({ cuts: [{ locationViewId: "S01-V1" }] }),
  };
  const args = [validateScript, "reference-assets", "--project-root", input.projectRoot];
  for (const [name, artifact] of Object.entries(files)) {
    const file = path.join(input.projectRoot, `${name}.json`);
    await writeFile(file, JSON.stringify(artifact));
    args.push(`--${name}`, file);
  }
  const error = await run(process.execPath, args).then(() => null, (failure) => failure);
  assert.equal(error?.code, 2);
  assert.ok(JSON.parse(error.stdout).scene_views.findings.some(f => f.code === "orphan_view"));
});

test("reference-assets command rejects a cut view without an approved row", async (t) => {
  const input = await fixture(t);
  await makeAnchorEstablishing(input, []);
  const files = {
    art: input.art,
    characters: input.characters,
    proposal: input.proposal,
    "decision-log": input.decisionLog,
    "reference-assets": input.referenceAssets,
    storyboard: viewStoryboard({ cuts: [{ locationViewId: "S01-V1" }, { locationViewId: "S01-V2" }] }),
  };
  const args = [validateScript, "reference-assets", "--project-root", input.projectRoot];
  for (const [name, artifact] of Object.entries(files)) {
    const file = path.join(input.projectRoot, `${name}.json`);
    await writeFile(file, JSON.stringify(artifact));
    args.push(`--${name}`, file);
  }
  const error = await run(process.execPath, args).then(() => null, (failure) => failure);
  assert.equal(error?.code, 2);
  assert.ok(JSON.parse(error.stdout).scene_views.findings.some(f => f.code === "unapproved_view" && f.detail.includes("S01-V2")));
});

async function sharedWardrobeFixture(t) {
  const input = await wardrobeFixture(t);
  const row = input.referenceAssets.character_references[0];
  row.reference_layout = 'shared_identity_ghost_v1';
  const base = row.identity_baseline;
  base.lineage_node_id = 'base';
  const nodes = [{id:'base',path:base.path,sha256:base.sha256,operation:'origin',inputs:[],
    origin_evidence:{kind:'text_generation',source_tool:base.source_tool,prompt_sha256:base.source_prompt_sha256}}];
  const first = row.outfits[0].variants[0];
  row.shared_portraits = Object.fromEntries(first.views.slice(0,2).map(view=>{
    const {source_anchor_sha256:_,...portrait}=view;
    const id=`shared-${view.role}`;
    nodes.push({id,path:view.path,sha256:view.sha256,operation:'edit',inputs:[{role:'edit_target',node_id:'base'}]});
    return [view.role,{...portrait,lineage_node_id:id,source_identity_baseline_sha256:base.sha256,status:'approved',approved:true}];
  }));
  for(const group of row.outfits){
    const variant=group.variants[0];const id=`anchor-${group.outfit_id}`;
    variant.anchor_lineage_node_id=id;
    variant.anchor_semantic_review={method:'human',approved:true,image_sha256:variant.anchor_sha256};
    nodes.push({id,path:variant.anchor_path,sha256:variant.anchor_sha256,operation:'edit',inputs:[{role:'edit_target',node_id:'base'}]});
    variant.views=variant.views.slice(2).map(view=>{
      const vid=`${group.outfit_id}-${view.role}`;
      nodes.push({id:vid,path:view.path,sha256:view.sha256,operation:'edit',inputs:[{role:'edit_target',node_id:'base'},{role:'garment_reference',node_id:id}]});
      return {...view,lineage_node_id:vid,source_identity_baseline_sha256:base.sha256,status:'approved',approved:true};
    });
  }
  row.generation_lineage={nodes};
  await saveApprovedWardrobeInputs(input);
  return input;
}

test('shared wardrobe accepts legacy wardrobe without migration',async t=>{
  const input=await wardrobeFixture(t);
  assert.equal((await validateReferenceAssets(input)).approved_wardrobe_packs.length,2);
});

test('shared wardrobe validates shared portraits and isolates outfit changes',async t=>{
  const input=await sharedWardrobeFixture(t);
  const result=await validateReferenceAssets(input);
  assert.equal(result.approved_wardrobe_packs.length,2);
  input.characters.characters[0].outfits[0].top='different';
  const changed=await validateReferenceAssets(input);
  assert.deepEqual(changed.stale_wardrobe_keys,['C01/daily/base/1']);
  assert.equal(changed.approved_wardrobe_packs.length,1);
});

test('shared wardrobe rejects shared layout missing portrait',async t=>{
  const input=await sharedWardrobeFixture(t);
  delete input.referenceAssets.character_references[0].shared_portraits.portrait_side;
  const result=await validateReferenceAssets(input);
  assert.equal(result.approved_wardrobe_packs.length,0);
  assert.match(result.invalid_wardrobe_packs[0].detail,/portrait/i);
});

async function sharedRequestFixture(t) {
  const input=await sharedWardrobeFixture(t), root=input.projectRoot;
  const profile=input.characters.characters[0],record=input.referenceAssets.character_references[0],variant=record.outfits[0].variants[0],baseline=record.identity_baseline;
  await mkdir(path.join(root,'artifacts'),{recursive:true});
  await mkdir(path.join(root,'assets/images/characters/C01/v2'),{recursive:true});
  const item={stage:'view',role:'full_body_front_headless',character_id:'C01',outfit_id:'daily',variant_id:'base',version:1,
    output_path:'assets/images/characters/C01/v2/shared-view.png',source_tool:'image_gen__imagegen',execution_tool:'image_gen__imagegen',
    preferred_tool:'image_gen__imagegen',provider:'built-in',model:'not disclosed',aspect_ratio:'2:3',
    source_prompt:'approved multi-image prompt',source_prompt_sha256:hash('approved multi-image prompt'),
    identity_sha256:variant.identity_sha256,outfit_sha256:variant.outfit_sha256,variant_sha256:variant.variant_sha256,
    identity_baseline_sha256:baseline.sha256,anchor_sha256:variant.anchor_sha256,
    inputs:[{role:'edit_target',path:baseline.path,sha256:baseline.sha256,lineage_node_id:'base'},
      {role:'garment_reference',path:variant.anchor_path,sha256:variant.anchor_sha256,lineage_node_id:variant.anchor_lineage_node_id}]};
  async function approvedRequest(value=item){
    const bytes=Buffer.from(JSON.stringify({visual_style_sha256:variant.visual_style_sha256,estimated_cost:1,items:[value]}));
    await writeFile(path.join(root,'artifacts/wardrobe-plan.json'),bytes);
    const checkpoint={stage:'reference_assets',status:'in_progress',artifacts:{short_drama_reference_assets:input.referenceAssets},metadata:{wardrobe_image_batch_approval:{user_approved:true,plan_sha256:hash(bytes)},review_artifacts:{wardrobe_image_batch_plan:{path:'artifacts/wardrobe-plan.json',sha256:hash(bytes)}}}};
    const characterCheckpoint={stage:'characters',status:'completed',human_approved:true,artifacts:{short_drama_characters:input.characters}};
    await writeFile(path.join(root,'checkpoint_reference_assets.json'),JSON.stringify(checkpoint));
    return {projectRoot:root,characters:input.characters,profile,baseline,variant,checkpoint,item:value,characterCheckpoint};
  }
  return {input,record,baseline,variant,item,approvedRequest};
}

test('shared wardrobe request permits exact builtin multi-image request',async t=>{
  const f=await sharedRequestFixture(t);assert.equal((await wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest())).valid,true);
});

test('shared anchor accepts only a request-bound, verified legacy baseline style review',async t=>{
  const f=await sharedRequestFixture(t);
  const oldStyle={description:'历史身份图风格'};
  f.baseline.visual_style_sha256=hash(JSON.stringify(oldStyle));
  const item={...f.item,stage:'anchor',output_path:'assets/images/characters/C01/v2/new-ghost.png',inputs:[f.item.inputs[0]]};
  delete item.role;delete item.anchor_sha256;
  const request=await f.approvedRequest(item);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/identity baseline/i);
  const history={artifacts:{short_drama_reference_assets:{metadata:{character_reference_style:oldStyle},character_references:[{character_id:'C01',identity_baseline:{path:f.baseline.path,sha256:f.baseline.sha256}}]}}};
  const historyBytes=Buffer.from(JSON.stringify(history));
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),historyBytes);
  const review={scope:'original_identity_anchor_only',user_approved_reuse:true,character_id:'C01',baseline_path:f.baseline.path,baseline_sha256:f.baseline.sha256,identity_sha256:item.identity_sha256,source_style_sha256:f.baseline.visual_style_sha256,target_style_sha256:f.variant.visual_style_sha256,approved_plan_sha256:request.checkpoint.metadata.wardrobe_image_batch_approval.plan_sha256,request_prompt_sha256:item.source_prompt_sha256,source_style_checkpoint:{path:'artifacts/style-history.json',sha256:hash(historyBytes)},semantic_review:{method:'llm',model:'test-model',compatible:true,detail:'identity image checked against current style'}};
  const reviewBytes=Buffer.from(JSON.stringify(review));
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-review.json'),reviewBytes);
  request.checkpoint.metadata.review_artifacts.wardrobe_baseline_style_compatibility={path:'artifacts/style-review.json',sha256:hash(reviewBytes)};
  assert.equal((await wardrobe.validateWardrobeGenerationRequest(request)).valid,true);
  for (const identity_baseline of [undefined,{path:'assets/images/characters/C01/other.png',sha256:f.baseline.sha256},{path:f.baseline.path,sha256:hash('other image')}]) {
    history.artifacts.short_drama_reference_assets.character_references[0].identity_baseline=identity_baseline;
    const alteredHistory=Buffer.from(JSON.stringify(history));
    await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),alteredHistory);
    review.source_style_checkpoint.sha256=hash(alteredHistory);
    const alteredReview=Buffer.from(JSON.stringify(review));
    await writeFile(path.join(f.input.projectRoot,'artifacts/style-review.json'),alteredReview);
    request.checkpoint.metadata.review_artifacts.wardrobe_baseline_style_compatibility.sha256=hash(alteredReview);
    await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/baseline.*historical|historical.*baseline/i);
  }
  history.artifacts.short_drama_reference_assets.character_references=[
    {character_id:'C01'},
    {character_id:'C02',identity_baseline:{path:f.baseline.path,sha256:f.baseline.sha256}},
  ];
  const otherCharacterHistory=Buffer.from(JSON.stringify(history));
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),otherCharacterHistory);
  review.source_style_checkpoint.sha256=hash(otherCharacterHistory);
  const otherCharacterReview=Buffer.from(JSON.stringify(review));
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-review.json'),otherCharacterReview);
  request.checkpoint.metadata.review_artifacts.wardrobe_baseline_style_compatibility.sha256=hash(otherCharacterReview);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/baseline.*historical|historical.*baseline/i);
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),historyBytes);
  review.source_style_checkpoint.sha256=hash(historyBytes);
  review.request_prompt_sha256=hash('other request');
  const wrong=Buffer.from(JSON.stringify(review));await writeFile(path.join(f.input.projectRoot,'artifacts/style-review.json'),wrong);
  request.checkpoint.metadata.review_artifacts.wardrobe_baseline_style_compatibility.sha256=hash(wrong);
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/compatibility review/i);
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-review.json'),reviewBytes);
  request.checkpoint.metadata.review_artifacts.wardrobe_baseline_style_compatibility.sha256=hash(reviewBytes);
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),'tampered');
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/hash/i);
});

test('legacy baseline style review for garment view binds role, garment and plan',async t=>{
  const f=await sharedRequestFixture(t),oldStyle={description:'历史身份图风格'};
  f.baseline.visual_style_sha256=hash(JSON.stringify(oldStyle));
  const request=await f.approvedRequest();
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/identity baseline/i);
  const history=Buffer.from(JSON.stringify({artifacts:{short_drama_reference_assets:{metadata:{character_reference_style:oldStyle},character_references:[{character_id:'C01',identity_baseline:{path:f.baseline.path,sha256:f.baseline.sha256}}]}}}));
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),history);
  const review={scope:'original_identity_garment_view_only',user_approved_reuse:true,character_id:'C01',baseline_path:f.baseline.path,baseline_sha256:f.baseline.sha256,identity_sha256:f.item.identity_sha256,source_style_sha256:f.baseline.visual_style_sha256,target_style_sha256:f.variant.visual_style_sha256,approved_plan_sha256:request.checkpoint.metadata.wardrobe_image_batch_approval.plan_sha256,request_prompt_sha256:f.item.source_prompt_sha256,role:f.item.role,garment_sha256:f.item.anchor_sha256,source_style_checkpoint:{path:'artifacts/style-history.json',sha256:hash(history)},semantic_review:{method:'llm',model:'test-model',compatible:true,detail:'images inspected'}};
  const save=async()=>{const data=Buffer.from(JSON.stringify(review));await writeFile(path.join(f.input.projectRoot,'artifacts/style-review.json'),data);request.checkpoint.metadata.review_artifacts.wardrobe_baseline_style_compatibility={path:'artifacts/style-review.json',sha256:hash(data)};};
  await save();assert.equal((await wardrobe.validateWardrobeGenerationRequest(request)).edit_depth,2);
  const unrelatedHistory=Buffer.from(JSON.stringify({artifacts:{short_drama_reference_assets:{metadata:{character_reference_style:oldStyle},character_references:[{character_id:'C01'}]}}}));
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),unrelatedHistory);
  review.source_style_checkpoint.sha256=hash(unrelatedHistory);await save();
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/baseline.*historical|historical.*baseline/i);
  await writeFile(path.join(f.input.projectRoot,'artifacts/style-history.json'),history);
  review.source_style_checkpoint.sha256=hash(history);
  review.garment_sha256=hash('other garment');await save();
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/compatibility review/i);
  review.garment_sha256=f.item.anchor_sha256;review.scope='original_identity_anchor_only';await save();
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/compatibility review/i);
});

test('shared wardrobe request rejects changed reference bytes',async t=>{
  const f=await sharedRequestFixture(t),request=await f.approvedRequest();
  await writeFile(path.join(f.input.projectRoot,f.baseline.path),'changed');
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request),/hash/i);
});

test('shared wardrobe request rejects extra face or swapped inputs',async t=>{
  const f=await sharedRequestFixture(t);
  const swapped={...f.item,inputs:[...f.item.inputs].reverse()};
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest(swapped)),/edit.target|order/i);
  const extra={...f.item,inputs:[...f.item.inputs,{...f.item.inputs[0]}]};
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest(extra)),/input|target/i);
});

test('shared wardrobe request rejects unreviewed ghost anchor',async t=>{
  const f=await sharedRequestFixture(t);f.variant.anchor_semantic_review.approved=false;
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest()),/review|approval/i);
});

test('shared wardrobe request creates identity portraits without outfit binding',async t=>{
  const f=await sharedRequestFixture(t);
  const {outfit_id,variant_id,version,outfit_sha256,variant_sha256,anchor_sha256,...common}=f.item;
  const item={...common,stage:'shared_portrait',role:'portrait_front',inputs:[f.item.inputs[0]]};
  const request=await f.approvedRequest(item);request.variant=null;
  assert.equal((await wardrobe.validateWardrobeGenerationRequest(request)).edit_depth,1);
});

test('shared wardrobe shot resolves shared portraits in existing five-view order',async t=>{
  const input=await sharedWardrobeFixture(t),record=input.referenceAssets.character_references[0];
  const variant=record.outfits[0].variants[0];variant.catalog_asset_id='shared-daily';
  const binding={character_id:'C01',outfit_id:'daily',variant_id:'base',version:1};
  const views=[record.shared_portraits.portrait_front,record.shared_portraits.portrait_side,...variant.views].map(({role,path})=>({role,path}));
  const meta={character_id:'C01',outfit_id:'daily',variant_id:'base',version:1,
    ...Object.fromEntries(['identity_sha256','outfit_sha256','variant_sha256','visual_style_sha256','identity_baseline_sha256','anchor_sha256'].map(k=>[k,variant[k]])),
    identity_baseline_path:record.identity_baseline.path,anchor_path:variant.anchor_path};
  await mkdir(path.join(input.projectRoot,'artifacts'),{recursive:true});
  await writeFile(path.join(input.projectRoot,'artifacts/narrative_assets.json'),JSON.stringify({assets:{'shared-daily':{kind:'character',entity_id:'C01',state:'daily/base/1',path:views[0].path,reference_images:views,metadata:{wardrobe:meta}}}}));
  await saveApprovedWardrobeInputs(input);
  const result=await wardrobe.resolveShotWardrobeBindings({...input,cut:{characters:['C01'],character_outfits:[binding]},strategy:'identity_refmod'});
  assert.equal(result[0].catalog_asset_id,'shared-daily');
});

test('shared wardrobe request CLI accepts identity-level portrait without outfit',async t=>{
  const f=await sharedRequestFixture(t);
  const {outfit_id,variant_id,version,outfit_sha256,variant_sha256,anchor_sha256,...common}=f.item;
  const item={...common,stage:'shared_portrait',role:'portrait_front',inputs:[f.item.inputs[0]]};
  await f.approvedRequest(item);
  const characterCheckpoint={stage:'characters',status:'completed',human_approved:true,artifacts:{short_drama_characters:f.input.characters}};
  const files={characters:f.input.characters,'reference-assets':f.input.referenceAssets,'characters-checkpoint':characterCheckpoint,request:item};
  for(const [name,value] of Object.entries(files))await writeFile(path.join(f.input.projectRoot,`artifacts/${name}.json`),JSON.stringify(value));
  const args=[validateScript,'wardrobe-generation','--project-root',f.input.projectRoot,'--checkpoint',path.join(f.input.projectRoot,'checkpoint_reference_assets.json')];
  for(const name of Object.keys(files))args.push(`--${name}`,path.join(f.input.projectRoot,`artifacts/${name}.json`));
  const {stdout}=await run(process.execPath,args);assert.equal(JSON.parse(stdout).edit_depth,1);
});

test('shared wardrobe request rejects ghost derived from a different identity',async t=>{
  const f=await sharedRequestFixture(t),nodes=f.record.generation_lineage.nodes,root=f.input.projectRoot;
  const file='assets/images/characters/C01/v1/other.png';await writeFile(path.join(root,file),'other');
  nodes.push({id:'other',path:file,sha256:hash('other'),operation:'origin',inputs:[],origin_evidence:{kind:'text_generation',source_tool:'test',prompt_sha256:hash('prompt')}});
  nodes.find(node=>node.id===f.variant.anchor_lineage_node_id).inputs=[{role:'edit_target',node_id:'other'}];
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest()),/garment.*source|anchor.*source/i);
});

test('shared wardrobe explicitly stale portrait invalidates packs without affecting other characters',async t=>{
  const input=await sharedWardrobeFixture(t),row=input.referenceAssets.character_references[0];
  row.shared_portraits.portrait_front.stale=true;
  const result=await validateReferenceAssets(input);
  assert.equal(result.approved_wardrobe_packs.length,0);
  assert.deepEqual(result.stale_wardrobe_keys,['C01/daily/base/1','C01/formal/base/1']);
});

test('shared wardrobe request rejects explicitly stale baseline or anchor',async t=>{
  const f=await sharedRequestFixture(t);
  f.baseline.stale=true;
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest()),/stale/i);
  f.baseline.stale=false;f.variant.anchor_stale=true;
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest()),/stale/i);
});

test('shared wardrobe reports a corrupt pending image without discarding other outfit',async t=>{
  const input=await sharedWardrobeFixture(t),row=input.referenceAssets.character_references[0],daily=row.outfits[0].variants[0];
  daily.status='planned';daily.approved=false;await writeFile(path.join(input.projectRoot,daily.views[0].path),'changed');
  const result=await validateReferenceAssets(input);
  assert.equal(result.approved_wardrobe_packs.length,1);
  assert.deepEqual(result.stale_wardrobe_keys,['C01/daily/base/1']);
  assert.match(result.invalid_wardrobe_packs[0].detail,/hash/i);
});

test('shared wardrobe reports a missing view only for its outfit',async t=>{
  const input=await sharedWardrobeFixture(t),row=input.referenceAssets.character_references[0];
  row.outfits[0].variants[0].views.pop();
  const result=await validateReferenceAssets(input);
  assert.equal(result.approved_wardrobe_packs.length,1);
  assert.deepEqual(result.stale_wardrobe_keys,['C01/daily/base/1']);
  assert.match(result.invalid_wardrobe_packs[0].detail,/views/i);
});

test('shared wardrobe rejects identical bytes reused as an approved view',async t=>{
  const input=await sharedWardrobeFixture(t),row=input.referenceAssets.character_references[0],v=row.outfits[0].variants[0];
  const first=row.shared_portraits.portrait_front,second=row.shared_portraits.portrait_side;
  const bytes=await readFile(path.join(input.projectRoot,first.path));await writeFile(path.join(input.projectRoot,second.path),bytes);
  second.sha256=first.sha256;row.generation_lineage.nodes.find(n=>n.id===second.lineage_node_id).sha256=first.sha256;
  const result=await validateReferenceAssets(input);assert.equal(result.approved_wardrobe_packs.length,0);assert.match(result.invalid_wardrobe_packs[0].detail,/duplicate|hash/i);
});

test('shared wardrobe rejects garment anchor reusing portrait bytes',async t=>{
  const input=await sharedWardrobeFixture(t),row=input.referenceAssets.character_references[0],v=row.outfits[0].variants[0],portrait=row.shared_portraits.portrait_front;
  await writeFile(path.join(input.projectRoot,v.anchor_path),await readFile(path.join(input.projectRoot,portrait.path)));
  v.anchor_sha256=portrait.sha256;v.anchor_semantic_review.image_sha256=portrait.sha256;
  row.generation_lineage.nodes.find(n=>n.id===v.anchor_lineage_node_id).sha256=portrait.sha256;
  for(const view of v.views)view.source_anchor_sha256=portrait.sha256;
  const result=await validateReferenceAssets(input);assert.deepEqual(result.stale_wardrobe_keys,['C01/daily/base/1']);assert.match(result.invalid_wardrobe_packs[0].detail,/duplicate|distinct/i);
});

test('shared wardrobe request blocks selector without enforced ordered input contract',async t=>{
  const f=await sharedRequestFixture(t);
  const item={...f.item,source_tool:'image_selector',execution_tool:'image_selector',preferred_tool:'kling_official_image',require_ordered_image_inputs:false};
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(await f.approvedRequest(item)),/ordered.*input/i);
});

test('shared wardrobe reports corrupt identity even before any outfit variant exists',async t=>{
  const input=await sharedWardrobeFixture(t),row=input.referenceAssets.character_references[0];
  row.outfits=[];await writeFile(path.join(input.projectRoot,row.identity_baseline.path),'changed');
  const result=await validateReferenceAssets(input);
  assert.deepEqual(result.stale_wardrobe_keys,['C01/__identity__']);
  assert.match(result.invalid_wardrobe_packs[0].detail,/hash/i);
});

function shotOutlineFixture({ beatRange = ["B01", "B02"], outlineBeats = ["B01", "B02"] } = {}) {
  const shotOutline = { episodes: [{ ep: 1, segments: [
    { id: "E01-NS01", sceneId: "S01", beatRange, characters: ["C01"], props: ["P01"], summary: "a", approxSeconds: 4, dialogueRefs: [1] },
  ] }] };
  const script = { episodes: [{ ep: 1, scenes: [{ sceneId: "S01", flow: [{ action: "a" }, { speaker: "C01", line: "x" }] }] }] };
  const outline = { beats: outlineBeats.map(id => ({ id, episode: 1 })), characters: [{ id: "C01" }], scenes: [{ id: "S01" }], props: [{ id: "P01" }] };
  return { shotOutline, script, outline };
}

test("shot outline can partition script flow even when an episode has no outline beat", () => {
  const script = { episodes: [{ ep: 2, scenes: [{ sceneId: "S01", flow: [{ action: "a" }, { speaker: "C01", line: "b" }, { action: "c" }] }] }] };
  const outline = { beats: [], scenes: [{ id: "S01" }], characters: [{ id: "C01" }], props: [] };
  const segment = (id, flowRange, dialogueRefs) => ({ id, sceneId: "S01", sceneIndex: 0, flowRange, characters: ["C01"], props: [], summary: "戏", approxSeconds: 5, dialogueRefs });
  const shotOutline = { episodes: [{ ep: 2, segments: [segment("E02-NS01", [0, 1], [1]), segment("E02-NS02", [2, 2], [])] }] };
  assert.equal(validateShotOutline(shotOutline, { script, outline }).status, "pass");
  const missing = structuredClone(shotOutline);
  missing.episodes[0].segments.pop();
  assert.ok(validateShotOutline(missing, { script, outline }).findings.some(f => f.code === "flow_coverage"));
  const overlap = structuredClone(shotOutline);
  overlap.episodes[0].segments[1].flowRange = [1, 2];
  assert.ok(validateShotOutline(overlap, { script, outline }).findings.some(f => f.code === "flow_overlap"));
});

test("shot outline covers every beat once and every segment maps to a cut", async () => {
  const shotOutline = { episodes: [{ ep: 1, segments: [
    { id: "E01-NS01", sceneId: "S01", beatRange: ["B01", "B02"], characters: ["C01"], props: [], summary: "a", approxSeconds: 4, dialogueRefs: [] },
  ] }] };
  const script = { episodes: [{ ep: 1, scenes: [{ sceneId: "S01", flow: [{ action: "a" }, { speaker: "C01", line: "x" }] }] }] };
  const outline = { beats: [{ id: "B01", episode: 1 }, { id: "B02", episode: 1 }], characters: [{ id: "C01" }], scenes: [{ id: "S01" }], props: [] };
  const storyboard = { episodes: [{ ep: 1, segments: [{ narrativeSegmentId: "E01-NS01", cuts: [] }] }] };
  const result = validateShotOutline(shotOutline, { script, outline, storyboard });
  assert.equal(result.status, "pass");
});

test("shot outline rejects a dropped beat", async () => {
  const shotOutline = { episodes: [{ ep: 1, segments: [
    { id: "E01-NS01", sceneId: "S01", beatRange: ["B01", "B01"], characters: [], props: [], summary: "a", approxSeconds: 3, dialogueRefs: [] },
  ] }] };
  const script = { episodes: [{ ep: 1, scenes: [{ sceneId: "S01", flow: [] }] }] };
  const outline = { beats: [{ id: "B01", episode: 1 }, { id: "B02", episode: 1 }], characters: [], scenes: [{ id: "S01" }], props: [] };
  const result = validateShotOutline(shotOutline, { script, outline });
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "beat_coverage"));
});

test("shot outline rejects reversed, overlapping and out-of-order beat ranges", () => {
  const { script, outline } = shotOutlineFixture({ outlineBeats: ["B01", "B02", "B03"] });
  const build = ranges => ({ episodes: [{ ep: 1, segments: ranges.map((beatRange, index) => ({
    id: `E01-NS0${index + 1}`, sceneId: "S01", beatRange, characters: [], props: [], summary: "a", approxSeconds: 1, dialogueRefs: [],
  })) }] });
  const reversed = validateShotOutline(build([["B02", "B01"]]), { script, outline });
  assert.ok(reversed.findings.some(f => f.code === "beat_range"));
  const overlapping = validateShotOutline(build([["B01", "B02"], ["B02", "B03"]]), { script, outline });
  assert.ok(overlapping.findings.some(f => f.code === "beat_overlap"));
  const outOfOrder = validateShotOutline(build([["B02", "B03"], ["B01", "B01"]]), { script, outline });
  assert.ok(outOfOrder.findings.some(f => f.code === "beat_overlap"));
});

test("shot outline rejects unknown scene, character, prop and dialogue references", () => {
  const { shotOutline, script, outline } = shotOutlineFixture();
  shotOutline.episodes[0].segments[0].characters = ["C99"];
  shotOutline.episodes[0].segments[0].props = ["P99"];
  shotOutline.episodes[0].segments[0].dialogueRefs = [5];
  const result = validateShotOutline(shotOutline, { script, outline });
  assert.equal(result.status, "fail");
  for (const code of ["character_missing", "prop_missing", "dialogue_ref"]) {
    assert.ok(result.findings.some(f => f.code === code), code);
  }
  const unknownScene = structuredClone(shotOutline);
  unknownScene.episodes[0].segments[0].sceneId = "S99";
  assert.ok(validateShotOutline(unknownScene, { script, outline }).findings.some(f => f.code === "scene_missing"));
});

test("shot outline rejects duplicate segment ids, empty episodes and non-positive durations", () => {
  const { shotOutline, script, outline } = shotOutlineFixture();
  shotOutline.episodes[0].segments.push({ ...shotOutline.episodes[0].segments[0], approxSeconds: 0 });
  const duplicate = validateShotOutline(shotOutline, { script, outline });
  assert.ok(duplicate.findings.some(f => f.code === "duplicate_segment"));
  assert.ok(duplicate.findings.some(f => f.code === "approx_seconds"));
  const empty = validateShotOutline({ episodes: [] }, { script, outline });
  assert.equal(empty.status, "fail");
  assert.ok(empty.findings.some(f => f.code === "structure"));
});

test("shot outline rejects unknown or unused storyboard narrative segments", () => {
  const { script, outline } = shotOutlineFixture({ outlineBeats: ["B01", "B02"] });
  const shotOutline = { episodes: [{ ep: 1, segments: [
    { id: "E01-NS01", sceneId: "S01", beatRange: ["B01", "B01"], characters: [], props: [], summary: "a", approxSeconds: 2, dialogueRefs: [] },
    { id: "E01-NS02", sceneId: "S01", beatRange: ["B02", "B02"], characters: [], props: [], summary: "b", approxSeconds: 2, dialogueRefs: [] },
  ] }] };
  const storyboard = { episodes: [{ ep: 1, segments: [
    { narrativeSegmentId: "E01-NS01", cuts: [] },
    { narrativeSegmentId: "E01-NS09", cuts: [] },
  ] }] };
  const result = validateShotOutline(shotOutline, { script, outline, storyboard });
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "storyboard_unknown_segment"));
  assert.ok(result.findings.some(f => f.code === "storyboard_coverage"));
});

test("shot-outline command validates artifact files and fails the gate", async (t) => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "short-drama-outline-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const { shotOutline, script, outline } = shotOutlineFixture();
  const storyboard = { episodes: [{ ep: 1, segments: [{ narrativeSegmentId: "E01-NS01", cuts: [] }] }] };
  const files = { "shot-outline": shotOutline, script, outline, storyboard };
  for (const [name, value] of Object.entries(files)) await writeFile(path.join(projectRoot, `${name}.json`), JSON.stringify(value));
  const args = [validateScript, "shot-outline", "--project-root", projectRoot];
  for (const name of Object.keys(files)) args.push(`--${name}`, path.join(projectRoot, `${name}.json`));
  const { stdout } = await run(process.execPath, args);
  assert.equal(JSON.parse(stdout).status, "pass");
  shotOutline.episodes[0].segments[0].beatRange = ["B01", "B01"];
  await writeFile(path.join(projectRoot, "shot-outline.json"), JSON.stringify(shotOutline));
  await assert.rejects(run(process.execPath, args), error => error.code === 2);
});

function locationView(overrides = {}) {
  return {
    view_id: "S01-V1",
    scene_id: "S01",
    role: "establishing",
    source: "reference_assets",
    facing: "南",
    visible_elements: ["门"],
    ...overrides,
  };
}

function viewStoryboard({ views = [locationView()], cuts = [{ locationViewId: "S01-V1" }], segment = {} } = {}) {
  return {
    locationViews: views,
    episodes: [{ ep: 1, segments: [{ id: "E01-01", sceneIndex: 1, narrativeSegmentId: "E01-NS01", cuts, ...segment }] }],
  };
}

const VIEW_CONTEXT = { referenceAssets: { scene_images: [] }, sceneMap: { "1:1": "S01" } };

test("storyboard rejects a cut that references an unregistered view", async () => {
  const storyboard = {
    locationViews: [
      { view_id: "S01-V1", scene_id: "S01", role: "establishing", source: "reference_assets", facing: "南", visible_elements: ["门"] },
    ],
    episodes: [{ ep: 1, segments: [{ id: "E01-01", sceneIndex: 1, narrativeSegmentId: "E01-NS01", cuts: [{ locationViewId: "S01-V9" }] }] }],
  };
  const result = validateStoryboardSceneViews(storyboard, { referenceAssets: { scene_images: [] }, sceneMap: { "1:1": "S01" } });
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "unknown_view"));
});

test("legacy storyboard without view fields passes with a warning", async () => {
  const storyboard = { episodes: [{ ep: 1, segments: [{ id: "E01-01", sceneIndex: 1, cuts: [{ shot: "x" }] }] }] };
  const result = validateStoryboardSceneViews(storyboard, { referenceAssets: { scene_images: [] }, sceneMap: { "1:1": "S01" } });
  assert.equal(result.status, "pass");
  assert.ok(result.warnings.some(w => w.code === "legacy_implicit_anchor"));
});

test("storyboard view registry rejects duplicate or malformed view ids", () => {
  const duplicate = viewStoryboard({ views: [locationView(), locationView()] });
  const duplicateResult = validateStoryboardSceneViews(duplicate, VIEW_CONTEXT);
  assert.ok(duplicateResult.findings.some(f => f.code === "duplicate_view"));

  const malformed = viewStoryboard({
    views: [locationView({ view_id: "S1-V1" })],
    cuts: [{ locationViewId: "S1-V1" }],
  });
  const malformedResult = validateStoryboardSceneViews(malformed, VIEW_CONTEXT);
  assert.ok(malformedResult.findings.some(f => f.code === "view_id"));
});

test("storyboard requires a view on every cut and a narrative segment id", () => {
  const storyboard = viewStoryboard({ cuts: [{ shot: "x" }], segment: { narrativeSegmentId: undefined } });
  const result = validateStoryboardSceneViews(storyboard, VIEW_CONTEXT);
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "missing_view"));
  assert.ok(result.findings.some(f => f.code === "narrative_segment"));
});

test("storyboard rejects registered views that no cut references", () => {
  const storyboard = viewStoryboard({
    views: [locationView(), locationView({ view_id: "S01-V2", role: "reverse_180", source: "derived", derived_from: "S01-V1" })],
  });
  const result = validateStoryboardSceneViews(storyboard, VIEW_CONTEXT);
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "orphan_view" && f.detail.includes("S01-V2")));
});

test("storyboard rejects a view from a different scene than the segment", () => {
  const storyboard = viewStoryboard({ segment: { sceneIndex: 2 } });
  const result = validateStoryboardSceneViews(storyboard, { ...VIEW_CONTEXT, sceneMap: { "1:2": "S02" } });
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "scene_mismatch"));
});

test("storyboard validates derived views, roles, facing and visible elements", () => {
  const storyboard = viewStoryboard({
    views: [
      locationView(),
      locationView({ view_id: "S01-V2", role: "not_a_role", source: "derived", derived_from: "S02-V1", facing: " ", visible_elements: [] }),
    ],
    cuts: [{ locationViewId: "S01-V1" }, { locationViewId: "S01-V2" }],
  });
  const result = validateStoryboardSceneViews(storyboard, VIEW_CONTEXT);
  assert.equal(result.status, "fail");
  for (const code of ["view_role", "derived_from", "view_facing", "view_elements"]) {
    assert.ok(result.findings.some(f => f.code === code), code);
  }
});

test("storyboard rejects a view whose scene is outside the approved scene map", () => {
  const storyboard = viewStoryboard({
    views: [locationView({ view_id: "S09-V1", scene_id: "S09" })],
    cuts: [{ locationViewId: "S09-V1" }],
  });
  const result = validateStoryboardSceneViews(storyboard, VIEW_CONTEXT);
  assert.ok(result.findings.some(f => f.code === "unknown_scene"));
  assert.ok(result.findings.some(f => f.code === "missing_anchor"));
});

test("storyboard fails a new-style storyboard without a usable scene map", () => {
  const storyboard = viewStoryboard();
  assert.ok(validateStoryboardSceneViews(storyboard, { referenceAssets: { scene_images: [] } }).findings.some(f => f.code === "missing_scene_map"));
  assert.ok(validateStoryboardSceneViews(storyboard, { referenceAssets: { scene_images: [] }, sceneMap: {} }).findings.some(f => f.code === "missing_scene_map"));
});

test("approved reference assets supply an implicit anchor view", () => {
  const storyboard = viewStoryboard({
    views: [locationView({ view_id: "S01-V2", role: "reverse_180", source: "derived", derived_from: "S01-V1" })],
    cuts: [{ locationViewId: "S01-V1" }, { locationViewId: "S01-V2" }],
  });
  const result = validateStoryboardSceneViews(storyboard, {
    referenceAssets: { scene_images: [
      { scene_id: "S01", view_id: "S01-V1", role: "establishing", status: "approved", approved: true },
      { scene_id: "S01", view_id: "S01-V2", role: "reverse_180", status: "approved", approved: true },
    ] },
    sceneMap: { "1:1": "S01" },
  });
  assert.equal(result.status, "pass");
  assert.ok(!result.findings.some(f => f.code === "unknown_view" || f.code === "missing_anchor" || f.code === "unapproved_view"));
});

test("storyboard rejects a declared view missing from the approved inventory", () => {
  const storyboard = viewStoryboard({
    views: [locationView(), locationView({ view_id: "S01-V2", role: "reverse_180", source: "derived", derived_from: "S01-V1" })],
    cuts: [{ locationViewId: "S01-V1" }, { locationViewId: "S01-V2" }],
  });
  const result = validateStoryboardSceneViews(storyboard, {
    referenceAssets: { scene_images: [
      { scene_id: "S01", view_id: "S01-V1", role: "establishing", status: "approved", approved: true },
    ] },
    sceneMap: { "1:1": "S01" },
  });
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "unapproved_view" && f.detail.includes("S01-V2")));
});

test("storyboard rejects a cut using an inventory row that is not approved", () => {
  const storyboard = viewStoryboard({
    views: [locationView(), locationView({ view_id: "S01-V2", role: "reverse_180", source: "derived", derived_from: "S01-V1" })],
    cuts: [{ locationViewId: "S01-V1" }, { locationViewId: "S01-V2" }],
  });
  const result = validateStoryboardSceneViews(storyboard, {
    referenceAssets: { scene_images: [
      { scene_id: "S01", view_id: "S01-V1", role: "establishing", status: "approved", approved: true },
      { scene_id: "S01", view_id: "S01-V2", role: "reverse_180", status: "generated", approved: false },
    ] },
    sceneMap: { "1:1": "S01" },
  });
  assert.equal(result.status, "fail");
  assert.ok(result.findings.some(f => f.code === "unapproved_view" && f.detail.includes("S01-V2")));
});

test("an approved derived view row is not mistaken for an anchor", () => {
  const storyboard = viewStoryboard({
    views: [locationView({ view_id: "S01-V2", role: "reverse_180", source: "derived", derived_from: "S01-V1" })],
    cuts: [{ locationViewId: "S01-V1" }, { locationViewId: "S01-V2" }],
  });
  const result = validateStoryboardSceneViews(storyboard, {
    referenceAssets: { scene_images: [{ scene_id: "S01", role: "reverse_180", status: "approved", approved: true, path: "assets/images/view.png", sha256: hash("view") }] },
    sceneMap: { "1:1": "S01" },
  });
  assert.ok(result.findings.some(f => f.code === "missing_anchor"));
});

test("storyboard command merges scene-view findings and keeps H3 stability results", async (t) => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "short-drama-views-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const cut = { beats: [1, 1], seconds: 3, camera: "Static Shot", locationViewId: "S01-V9" };
  const storyboard = {
    source: "示例",
    locationViews: [locationView()],
    episodes: [{ ep: 1, segments: [{
      id: "E01-01", sceneIndex: 1, narrativeSegmentId: "E01-NS01", blocking: "站立",
      h3Prompt: "提示词", ambientMotion: "微风", cuts: [cut],
    }] }],
  };
  await writeFile(path.join(projectRoot, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(path.join(projectRoot, "checkpoint_staging.json"), JSON.stringify({
    stage: "staging", status: "completed", human_approved: true,
    artifacts: { short_drama_staging: { scenes: [{ ep: 1, scene: 1, sceneId: "S01" }] } },
  }));
  const args = [validateScript, "storyboard", "--project-root", projectRoot, "--storyboard", path.join(projectRoot, "storyboard.json")];
  const error = await run(process.execPath, args).then(() => null, (failure) => failure);
  assert.equal(error?.code, 2);
  const output = JSON.parse(error.stdout);
  assert.equal(output.segment_count, 1);
  assert.equal(output.scene_views.status, "fail");
  assert.ok(output.scene_views.findings.some(f => f.code === "unknown_view"));
});

test("storyboard command accepts explicit script and staging without a reference-assets checkpoint", async (t) => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "short-drama-design-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const storyboard = viewStoryboard({
    cuts: [{ beats: [1, 1], seconds: 3, camera: "Static Shot", locationViewId: "S01-V1" }],
    segment: { ambientMotion: "窗外细雨持续飘落。" },
  });
  const staging = { scenes: [{ ep: 1, scene: 1, sceneId: "S01" }] };
  const script = { episodes: [{ ep: 1, scenes: [{ sceneId: "S01" }] }] };
  await writeFile(path.join(projectRoot, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(path.join(projectRoot, "staging.json"), JSON.stringify(staging));
  await writeFile(path.join(projectRoot, "script.json"), JSON.stringify(script));
  await assert.rejects(stat(path.join(projectRoot, "checkpoint_reference_assets.json")));
  const args = [
    validateScript, "storyboard", "--project-root", projectRoot,
    "--storyboard", path.join(projectRoot, "storyboard.json"),
    "--staging", path.join(projectRoot, "staging.json"),
    "--script", path.join(projectRoot, "script.json"),
  ];
  const { stdout } = await run(process.execPath, args);
  assert.equal(JSON.parse(stdout).status, "pass");
});

test("storyboard command binds explicit inputs to the approved visual-design checkpoint", async (t) => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "short-drama-design-checkpoint-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const storyboard = viewStoryboard({
    cuts: [{ beats: [1, 1], seconds: 3, camera: "Static Shot", locationViewId: "S01-V1" }],
    segment: { ambientMotion: "窗外细雨持续飘落。" },
  });
  const staging = { scenes: [{ ep: 1, scene: 1, sceneId: "S01" }] };
  const art = { scenes: [{ id: "S01", lighting: ["冷白顶灯"] }] };
  const referenceAssets = { scene_images: [] };
  const script = { episodes: [{ ep: 1, scenes: [{ sceneId: "S01" }] }] };
  const design = { stage: "visual_design", status: "completed", human_approved: true, artifacts: {
    short_drama_storyboard: storyboard, short_drama_staging: staging, short_drama_art: art,
    short_drama_reference_assets: referenceAssets, short_drama_characters: { characters: [] },
  } };
  const files = { storyboard, staging, art, script, "reference-assets": referenceAssets };
  for (const [name, value] of Object.entries(files)) await writeFile(path.join(projectRoot, `${name}.json`), JSON.stringify(value));
  const designPath = path.join(projectRoot, "checkpoint_visual_design.json");
  await writeFile(designPath, JSON.stringify(design));
  const args = [
    validateScript, "storyboard", "--project-root", projectRoot,
    "--visual-design-checkpoint", designPath,
    "--storyboard", path.join(projectRoot, "storyboard.json"),
    "--staging", path.join(projectRoot, "staging.json"),
    "--script", path.join(projectRoot, "script.json"),
    "--art", path.join(projectRoot, "art.json"),
    "--reference-assets", path.join(projectRoot, "reference-assets.json"),
  ];
  const { stdout } = await run(process.execPath, args);
  assert.equal(JSON.parse(stdout).status, "pass");

  const tamperedArt = { scenes: [{ id: "S01", lighting: [] }] };
  await writeFile(path.join(projectRoot, "art-tampered.json"), JSON.stringify(tamperedArt));
  const artPath = path.join(projectRoot, "art.json");
  const tamperedArgs = args.map(value => value === artPath ? path.join(projectRoot, "art-tampered.json") : value);
  await assert.rejects(run(process.execPath, tamperedArgs), /short_drama_art.*differs/i);
});

test("vendored storyboard validator ignores locationViews without dropping them", async () => {
  const { validateStoryboard } = await import("../../../short-drama/upstream/novel-storyboard/scripts/novel-storyboard.mjs");
  const storyboard = {
    source: "示例",
    locationViews: [locationView()],
    episodes: [{ ep: 1, segments: [{
      id: "E01-01", sceneIndex: 1, narrativeSegmentId: "E01-NS01", blocking: "站立",
      h3Prompt: "提示词", ambientMotion: "微风",
      cuts: [{
        beats: [1, 1], seconds: 3, size: "medium", camera: "Static Shot",
        characters: [], frame: "画面", shot: "镜头", lens: "24mm", cameraPosition: "正面",
        composition: "居中", eyeline: "前方", focus: "浅景深", stability: "stable",
        locationViewId: "S01-V1",
      }],
    }] }],
  };
  const copy = structuredClone(storyboard);
  const problems = validateStoryboard(copy, {});
  assert.ok(!problems.some(p => /\blocationViews\b/.test(p)));
  assert.deepEqual(copy.locationViews, storyboard.locationViews);
});

test('approved front portrait can source side portrait at depth two', async t => {
  const f = await sharedRequestFixture(t), front = f.record.shared_portraits.portrait_front;
  const item = {...f.item, stage:'shared_portrait', role:'portrait_side', source_policy:'approved_front_portrait',
    inputs:[{role:'edit_target',path:front.path,sha256:front.sha256,lineage_node_id:front.lineage_node_id}]};
  const request = await f.approvedRequest(item); request.variant = null;
  assert.equal((await wardrobe.validateWardrobeGenerationRequest(request)).edit_depth, 2);
  front.approved = false;
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request), /front.*approved/i);
});

test('side portrait lineage accepts approved front parent only when declared', async t => {
  const input = await sharedWardrobeFixture(t), row = input.referenceAssets.character_references[0];
  const side = row.shared_portraits.portrait_side, front = row.shared_portraits.portrait_front;
  side.source_policy = 'approved_front_portrait';
  row.generation_lineage.nodes.find(n => n.id === side.lineage_node_id).inputs[0].node_id = front.lineage_node_id;
  assert.equal((await validateReferenceAssets(input)).approved_wardrobe_packs.length, 2);
  front.approved = false;
  const result = await validateReferenceAssets(input);
  assert.equal(result.approved_wardrobe_packs.length, 0);
});

test('front-sourced side portrait rejects tampered front bytes and unrelated ancestry', async t => {
  const f = await sharedRequestFixture(t), front = f.record.shared_portraits.portrait_front;
  const item = {...f.item, stage:'shared_portrait', role:'portrait_side', source_policy:'approved_front_portrait',
    inputs:[{role:'edit_target',path:front.path,sha256:front.sha256,lineage_node_id:front.lineage_node_id}]};
  const request = await f.approvedRequest(item); request.variant = null;
  const node = f.record.generation_lineage.nodes.find(n => n.id === front.lineage_node_id);
  node.inputs[0].node_id = f.variant.anchor_lineage_node_id;
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request), /directly.*baseline/i);
  node.inputs[0].node_id = f.baseline.lineage_node_id;
  await writeFile(path.join(f.input.projectRoot,front.path),'tampered');
  await assert.rejects(wardrobe.validateWardrobeGenerationRequest(request), /hash/i);
});

test('physical locations keep separate anchors under the same narrative scene', async t => {
  const input = await fixture(t);
  input.art.scenes[0].locations = [{location_id:'hall',anchor_view_id:'S01-V1'},{location_id:'study',anchor_view_id:'S01-V2'}];
  const hall = await makeAnchorEstablishing(input, [{name:'厅门',count:1}]); hall.location_id='hall';
  const pathStudy='assets/images/scenes/S01/study.png';
  await mkdir(path.dirname(path.join(input.projectRoot,pathStudy)),{recursive:true}); await writeFile(path.join(input.projectRoot,pathStudy),'study');
  input.referenceAssets.scene_images.push({scene_id:'S01',location_id:'study',view_id:'S01-V2',role:'establishing',status:'approved',approved:true,path:pathStudy,sha256:hash('study'),anchor_inventory:[{name:'书案',count:1}]});
  const result=await validateReferenceAssets(input);
  assert.deepEqual(result.scene_views.findings,[]);
  input.referenceAssets.scene_images[1].location_id='hall';
  const bad=await validateReferenceAssets(input);
  assert.ok(bad.scene_views.findings.some(f=>['duplicate_anchor','missing_anchor'].includes(f.code)));
});

test('staging joins image-grounded locations independently within one scene', async t => {
  const input=await fixture(t); const hall=await makeAnchorEstablishing(input);hall.location_id='hall';
  const studyPath='assets/images/scenes/S01/study.png';await mkdir(path.dirname(path.join(input.projectRoot,studyPath)),{recursive:true});await writeFile(path.join(input.projectRoot,studyPath),'study');
  const study={scene_id:'S01',location_id:'study',view_id:'S01-V2',role:'establishing',status:'approved',approved:true,path:studyPath,sha256:hash('study')};input.referenceAssets.scene_images.push(study);
  const staging={locations:[{sceneId:'S01',locationId:'hall',readFrom:'picture',referenceImagePath:hall.path,referenceImageSha256:hall.sha256},{sceneId:'S01',locationId:'study',readFrom:'picture',referenceImagePath:study.path,referenceImageSha256:study.sha256}],scenes:[{sceneId:'S01',locationId:'study'}]};
  assert.equal((await validateStaging({projectRoot:input.projectRoot,referenceAssets:input.referenceAssets,staging})).locations,2);
  staging.locations[1].referenceImagePath=hall.path;
  await assert.rejects(validateStaging({projectRoot:input.projectRoot,referenceAssets:input.referenceAssets,staging}),/path differs/i);
});

test('storyboard binds each cut to the declared physical location', () => {
 const views=[locationView({location_id:'hall'}),locationView({view_id:'S01-V2',location_id:'study'})];
 const storyboard=viewStoryboard({views,segment:{locationId:'hall'},cuts:[{locationViewId:'S01-V1',locationId:'hall'}]});
 storyboard.episodes[0].segments.push({id:'E01-02',sceneIndex:1,narrativeSegmentId:'E01-NS01',locationId:'study',cuts:[{locationViewId:'S01-V2',locationId:'study'}]});
 const referenceAssets={scene_images:[{scene_id:'S01',location_id:'hall',view_id:'S01-V1',role:'establishing',status:'approved',approved:true},{scene_id:'S01',location_id:'study',view_id:'S01-V2',role:'establishing',status:'approved',approved:true}]};
 assert.equal(validateStoryboardSceneViews(storyboard,{referenceAssets,sceneMap:{'1:1':'S01'}}).status,'pass');
 storyboard.episodes[0].segments[1].cuts[0].locationId='hall';
 assert.ok(validateStoryboardSceneViews(storyboard,{referenceAssets,sceneMap:{'1:1':'S01'}}).findings.some(f=>f.code==='location_mismatch'));
});

test('physical staging keeps distinct locations through vendored checks and report', async () => {
  const { stagingProblems, renderHtml } = await import('../../../short-drama/upstream/novel-staging/scripts/novel-staging.mjs');
  const items=[{name:'门',alt:'door',box:[.1,.1,.2,.2],plan:[.1,.1,.2,.2],on:false},{name:'窗',alt:'window',box:[.2,.2,.3,.3],plan:[.2,.2,.3,.3],on:false},{name:'桌',alt:'table',box:[.3,.3,.4,.4],plan:[.3,.3,.4,.4],on:false},{name:'椅',alt:'chair',box:[.4,.4,.5,.5],plan:[.4,.4,.5,.5],on:true}];
  const staging={source:'例',lang:'zh',locations:[{sceneId:'S01',locationId:'hall',name:'花厅',readFrom:'picture',items},{sceneId:'S01',locationId:'study',name:'书房',readFrom:'picture',items}],scenes:[{ep:1,scene:1,sceneId:'S01',locationId:'study',cast:[{id:'C01',name:'甲'}],places:[{id:'C01',name:'甲',present:true,item:'桌',side:'north',along:.5,posture:'stand',facing:'south'}],extras:0,extrasWhere:null}]};
  const art={scenes:[{id:'S01',locations:[{location_id:'hall'},{location_id:'study'}]}]};
  assert.ok(!stagingProblems(staging,{art}).some(p=>p.gate==='location-ref'));
  const html=renderHtml(staging,'zh',{'S01::hall':'hall.png','S01::study':'study.png'});
  assert.match(html,/hall\.png/);assert.match(html,/study\.png/);assert.match(html,/S01::hall/);assert.match(html,/S01::study/);
  staging.scenes[0].locationId='missing';assert.ok(stagingProblems(staging,{art}).some(p=>p.gate==='location-ref'));
});

test('physical storyboard cannot hide or swap the approved location identity', () => {
 const storyboard=viewStoryboard({views:[locationView({location_id:'hall'}),locationView({view_id:'S01-V2',location_id:'study'})],cuts:[{locationViewId:'S01-V2'}]});
 const referenceAssets={scene_images:[{scene_id:'S01',location_id:'hall',view_id:'S01-V1',role:'establishing',status:'approved',approved:true},{scene_id:'S01',location_id:'study',view_id:'S01-V2',role:'establishing',status:'approved',approved:true}]};
 assert.ok(validateStoryboardSceneViews(storyboard,{referenceAssets,sceneMap:{'1:1':'S01'}}).findings.some(f=>f.code==='location_mismatch'));
 storyboard.episodes[0].segments[0].cuts[0].locationId='study';storyboard.locationViews[1].location_id='hall';
 assert.ok(validateStoryboardSceneViews(storyboard,{referenceAssets,sceneMap:{'1:1':'S01'}}).findings.some(f=>f.code==='location_mismatch'));
});

test('staging seed requires explicit physical location when a scene has several', async () => {
  const { seedFromScript } = await import('../../../short-drama/upstream/novel-staging/scripts/novel-staging.mjs');
  const script={source:'例',episodes:[{ep:1,scenes:[{sceneId:'S01',characters:['C01']},{sceneId:'S01',characters:['C01']}]}]};
  const art={scenes:[{id:'S01',locations:[{location_id:'hall',name:'花厅'},{location_id:'study',name:'书房'}]}]};
  const unresolved=seedFromScript(script,{art});assert.equal(unresolved.locations.length,2);assert.equal(unresolved.scenes[0].locationId,undefined);
  const resolved=seedFromScript(script,{art,locationMap:{'1:1':'hall','1:2':'study'}});assert.deepEqual(resolved.scenes.map(s=>s.locationId),['hall','study']);
});

test('storyboard forbids claiming a physical location on a legacy anchor', () => {
 const storyboard=viewStoryboard({views:[locationView({location_id:'hall'})],cuts:[{locationViewId:'S01-V1',locationId:'hall'}]});
 const refs={scene_images:[{scene_id:'S01',view_id:'S01-V1',role:'establishing',status:'approved',approved:true}]};
 assert.ok(validateStoryboardSceneViews(storyboard,{referenceAssets:refs,sceneMap:{'1:1':'S01'}}).findings.some(f=>f.code==='location_mismatch'));
});

test('storyboard rejects duplicate approved physical view identifiers', () => {
 const storyboard=viewStoryboard({views:[locationView({location_id:'hall'})],cuts:[{locationViewId:'S01-V1',locationId:'hall'}]});
 const refs={scene_images:[{scene_id:'S01',location_id:'hall',view_id:'S01-V1',role:'establishing',status:'approved',approved:true},{scene_id:'S01',location_id:'study',view_id:'S01-V1',role:'establishing',status:'approved',approved:true}]};
 assert.ok(validateStoryboardSceneViews(storyboard,{referenceAssets:refs,sceneMap:{'1:1':'S01'}}).findings.some(f=>f.code==='duplicate_view'));
});

test('derived view must use its own physical location anchor and inventory', async t => {
 const input=await fixture(t);input.art.scenes[0].locations=[{location_id:'hall',anchor_view_id:'S01-V1'},{location_id:'study',anchor_view_id:'S01-V2'}];
 const hall=await makeAnchorEstablishing(input,[{name:'吊灯',count:1}]);hall.location_id='hall';
 const sp='assets/images/scenes/S01/study.png';await mkdir(path.dirname(path.join(input.projectRoot,sp)),{recursive:true});await writeFile(path.join(input.projectRoot,sp),'study');const study={scene_id:'S01',location_id:'study',view_id:'S01-V2',role:'establishing',status:'approved',approved:true,path:sp,sha256:hash('study'),anchor_inventory:[{name:'书案',count:1}]};input.referenceAssets.scene_images.push(study);
 const view=await addSceneView(input,{view_id:'S01-V3',location_id:'study',derived_from:{view_id:'S01-V2',path:sp,sha256:hash('study')},visible_inventory:[{name:'书案',count:1}]});
 const good=await validateReferenceAssets(input);assert.deepEqual(good.scene_views.findings,[]);
 view.derived_from={view_id:'S01-V1',path:hall.path,sha256:hall.sha256};view.visible_inventory=[{name:'吊灯',count:1}];const bad=await validateReferenceAssets(input);assert.ok(bad.scene_views.findings.some(f=>f.code==='derived_from'));assert.ok(bad.scene_views.findings.some(f=>f.code==='inventory_unknown'));
});

test('reference-assets rejects a cut bound to the wrong physical location', async t => {
 const input=await fixture(t);input.art.scenes[0].locations=[{location_id:'hall',anchor_view_id:'S01-V1'}];const hall=await makeAnchorEstablishing(input,[]);hall.location_id='hall';
 const storyboard=viewStoryboard({views:[locationView({location_id:'hall'})],cuts:[{locationViewId:'S01-V1',locationId:'study'}]});
 const result=await validateReferenceAssets({...input,storyboard});assert.ok(result.scene_views.findings.some(f=>f.code==='location_mismatch'));
});

test('physical locations cannot reuse an identical approved anchor image', async t => {
 const input=await fixture(t);input.art.scenes[0].locations=[{location_id:'hall',anchor_view_id:'S01-V1'},{location_id:'study',anchor_view_id:'S01-V2'}];const hall=await makeAnchorEstablishing(input,[]);hall.location_id='hall';
 input.referenceAssets.scene_images.push({...hall,location_id:'study',view_id:'S01-V2'});
 const result=await validateReferenceAssets(input);assert.ok(result.scene_views.findings.some(f=>f.code==='duplicate_location_image'));
});

test('a physical storyboard segment cannot mix different location baselines', () => {
 const views=[locationView({location_id:'hall'}),locationView({view_id:'S01-V2',location_id:'study'})];
 const board=viewStoryboard({views,segment:{locationId:'hall'},cuts:[{locationViewId:'S01-V1',locationId:'hall'},{locationViewId:'S01-V2',locationId:'study'}]});
 const refs={scene_images:[{scene_id:'S01',location_id:'hall',view_id:'S01-V1',role:'establishing',status:'approved',approved:true},{scene_id:'S01',location_id:'study',view_id:'S01-V2',role:'establishing',status:'approved',approved:true}]};
 assert.ok(validateStoryboardSceneViews(board,{referenceAssets:refs,sceneMap:{'1:1':'S01'}}).findings.some(f=>f.code==='segment_location_mismatch'));
});

test('physical segments require their own location baselines before H3 stability passes', () => {
 const board={episodes:[{ep:1,segments:[{id:'E01-01',sceneIndex:1,locationId:'study',baselineLocationId:'study',ambientMotion:'书房的窗帘轻动。',soundscape:'书房钟声。',cuts:[{camera:'Static Shot',locationId:'study'}]}]}]};
 const staging={scenes:[{ep:1,scene:1,sceneId:'S01',locationId:'hall',ambientBaseline:'花厅灯光。',soundBaseline:'宾客说话。'}],locations:[{sceneId:'S01',locationId:'hall'},{sceneId:'S01',locationId:'study'}]};
 assert.throws(()=>validateStoryboardH3Stability(board,{staging}),/physical.*baseline/i);
 staging.locations[1].ambientBaseline='书房的窗帘轻动。';staging.locations[1].soundBaseline='书房钟声。';
 assert.doesNotThrow(()=>validateStoryboardH3Stability(board,{staging}));
});

test('physical H3 scene cannot omit its location and reuse a generic scene baseline', () => {
 const board={episodes:[{ep:1,segments:[{id:'E01-01',sceneIndex:1,ambientMotion:'旧环境',soundscape:'旧声音',cuts:[{camera:'Static Shot'}]}]}]};
 const staging={scenes:[{ep:1,scene:1,sceneId:'S01',locationId:'hall',ambientBaseline:'旧环境',soundBaseline:'旧声音'}],locations:[{sceneId:'S01',locationId:'hall',ambientBaseline:'大厅',soundBaseline:'人声'}]};
 assert.throws(()=>validateStoryboardH3Stability(board,{staging}),/physical.*location/i);
});

test('staging seed CLI accepts an explicit opening location map', async t => {
 const dir=await mkdtemp(path.join(os.tmpdir(),'staging-locations-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const script={source:'例',episodes:[{ep:1,scenes:[{sceneId:'S01',characters:[]}]}]},art={scenes:[{id:'S01',locations:[{location_id:'hall',name:'花厅'},{location_id:'study',name:'书房'}]}]};
 for(const [name,data] of Object.entries({script,art,map:{'1:1':'study'}}))await writeFile(path.join(dir,`${name}.json`),JSON.stringify(data));
 const cli=fileURLToPath(new URL('../../../short-drama/upstream/novel-staging/scripts/novel-staging.mjs',import.meta.url));
 const {stdout}=await run(process.execPath,[cli,'seed',path.join(dir,'script.json'),'--art',path.join(dir,'art.json'),'--location-map',path.join(dir,'map.json')]);
 const doc=JSON.parse(stdout);assert.equal(doc.scenes[0].locationId,'study');assert.equal(doc.locations.length,2);
});

test('staging rejects a changed narrative scene id even if cast matches', async () => {
 const {stagingProblems}=await import('../../../short-drama/upstream/novel-staging/scripts/novel-staging.mjs');
 const script={episodes:[{ep:1,scenes:[{sceneId:'S01',characters:['C01']}]}]};
 const staging={locations:[],scenes:[{ep:1,scene:1,sceneId:'S04',locationId:'car_interior',cast:[{id:'C01'}],places:[]}]};
 assert.ok(stagingProblems(staging,{script}).some(p=>p.gate==='location-ref'&&p.text.includes('S01')));
});

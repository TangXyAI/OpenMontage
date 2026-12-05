import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { validateReferenceAssets } from "./validate-short-drama-artifacts.mjs";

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

test("validates scene files and counts an approved character pack", async (t) => {
  assert.deepEqual(await validateReferenceAssets(await fixture(t)), {
    scene_count: 1, approved_character_count: 1, stale_character_ids: [],
  });
});

test("requires every art scene to have an approved image", async (t) => {
  const input = await fixture(t);
  input.art.scenes.push({ id: "S02" });
  await assert.rejects(validateReferenceAssets(input), /S02.*exactly one approved/);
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
  await assert.rejects(validateReferenceAssets(input), /S01.*exactly one approved/);
});

test("rejects duplicate approved images for the same art scene", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.scene_images.push({ ...input.referenceAssets.scene_images[0] });
  await assert.rejects(validateReferenceAssets(input), /S01.*exactly one approved/);
});

test("rejects an approved scene image outside the current art inventory", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.scene_images.push({ ...input.referenceAssets.scene_images[0], scene_id: "S02" });
  await assert.rejects(validateReferenceAssets(input), /S02.*art/);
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
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"],
  });
  pack.views.at(-1).source_anchor_sha256 = pack.anchor_sha256;
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 1, stale_character_ids: [],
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
    scene_count: 1, approved_character_count: 1, stale_character_ids: [],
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
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"],
  });
});

test("excludes a pack when its style digest changes", async (t) => {
  const input = await fixture(t);
  input.referenceAssets.character_references[0].visual_style_sha256 = hash("former-style");
  assert.deepEqual(await validateReferenceAssets(input), {
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"],
  });
});

test("excludes a pack when its stored source prompt changes", async (t) => {
  const input = await fixture(t);
  const pack = input.referenceAssets.character_references[0];
  const stale = { scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"] };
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
    scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"],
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
  const stale = { scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"] };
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
      scene_count: 1, approved_character_count: 1, stale_character_ids: [],
    });
    legacyView.stale = true;
    legacyView.stale_reason = "Legacy view superseded.";
    pack.stale = true;
    pack.stale_reason = "Legacy pack superseded.";
    assert.deepEqual(await validateReferenceAssets(input), {
      scene_count: 1, approved_character_count: 0, stale_character_ids: ["C01"],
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
  assert.deepEqual(JSON.parse(stdout), { scene_count: 1, approved_character_count: 1, stale_character_ids: [] });
});

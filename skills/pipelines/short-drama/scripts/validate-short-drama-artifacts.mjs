#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHtml } from "../../../short-drama/upstream/novel-staging/scripts/novel-staging.mjs";

function fail(message) { throw new Error(message); }
function assert(condition, message) { if (!condition) fail(message); }
function samePath(a, b) { return String(a).replaceAll("\\", "/") === String(b).replaceAll("\\", "/"); }

async function readJson(file) {
  return JSON.parse(await readFile(path.resolve(file), "utf8"));
}

function projectFile(projectRoot, relativePath, label) {
  assert(typeof relativePath === "string" && relativePath.trim(), `${label} path is missing.`);
  assert(!path.isAbsolute(relativePath), `${label} path must be project-relative.`);
  const root = path.resolve(projectRoot);
  const resolved = path.resolve(root, relativePath);
  const rel = path.relative(root, resolved);
  assert(rel && !rel.startsWith("..") && !path.isAbsolute(rel), `${label} path escapes the project workspace.`);
  return resolved;
}

async function requireFile(projectRoot, relativePath, label) {
  const resolved = projectFile(projectRoot, relativePath, label);
  const info = await stat(resolved).catch(() => null);
  assert(info?.isFile(), `${label} file is missing: ${relativePath}`);
  assert(info.size > 0, `${label} file is empty: ${relativePath}`);
  return resolved;
}

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return createHash("sha256").update(bytes).digest("hex");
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

export async function validateStaging({ projectRoot, referenceAssets, staging }) {
  const references = referenceAssets.scene_images || [];
  const approvedByScene = new Map();
  for (const record of references) {
    if (record.status !== "approved" || record.approved !== true) continue;
    const list = approvedByScene.get(record.scene_id) || [];
    list.push(record);
    approvedByScene.set(record.scene_id, list);
  }
  const locations = staging.locations || [];
  assert(locations.length > 0, "Staging has no location inventory.");
  const seen = new Set();
  for (const location of locations) {
    const sceneId = location.sceneId;
    assert(typeof sceneId === "string" && !seen.has(sceneId), `Staging has a duplicate or invalid location ${sceneId}.`);
    seen.add(sceneId);
    assert(location.readFrom === "picture", `Staging location ${sceneId} is not image-grounded.`);
    const approved = approvedByScene.get(sceneId) || [];
    assert(approved.length === 1, `Scene ${sceneId} must join to exactly one approved location image; found ${approved.length}.`);
    const record = approved[0];
    assert(samePath(location.referenceImagePath, record.path), `Staging location ${sceneId} path differs from its approved reference.`);
    assert(location.referenceImageSha256 === record.sha256, `Staging location ${sceneId} hash differs from its approved reference.`);
    const file = await requireFile(projectRoot, record.path, `Approved location image ${sceneId}`);
    const actualHash = await sha256File(file);
    assert(actualHash === record.sha256, `Approved location image ${sceneId} changed after approval; staging is stale.`);
  }
  for (const scene of staging.scenes || []) assert(seen.has(scene.sceneId), `Staging scene ${scene.sceneId} has no approved image-grounded location.`);
  for (const sceneId of approvedByScene.keys()) assert(seen.has(sceneId), `Approved image ${sceneId} is not represented in staging.`);
  return { locations: locations.length, scenes: (staging.scenes || []).length };
}

export async function renderStagingReport({ projectRoot, referenceAssets, staging, outputPath }) {
  await validateStaging({ projectRoot, referenceAssets, staging });
  const root = path.resolve(projectRoot);
  const output = path.resolve(outputPath);
  const relOutput = path.relative(root, output);
  assert(relOutput && !relOutput.startsWith("..") && !path.isAbsolute(relOutput), "Staging report must stay inside the project workspace.");
  const outputDirectory = path.dirname(output);
  const byScene = new Map((referenceAssets.scene_images || []).filter((item) => item.status === "approved" && item.approved === true).map((item) => [item.scene_id, item]));
  const images = {};
  for (const location of staging.locations || []) {
    const record = byScene.get(location.sceneId);
    const image = projectFile(root, record.path, `Approved image ${location.sceneId}`);
    images[location.sceneId] = path.relative(outputDirectory, image).split(path.sep).join("/");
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
  if (command === "render") {
    const result = await validateRenderReport({ projectRoot, editDecisions: await readJson(requireOption(options, "edit-decisions")), renderReport: await readJson(requireOption(options, "render-report")), finalReview: await readJson(requireOption(options, "final-review")) });
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  fail("Usage: validate-short-drama-artifacts.mjs <staging|render-staging|edit|render> --project-root <path> ...");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error?.message || error) + "\n");
    process.exitCode = 2;
  });
}
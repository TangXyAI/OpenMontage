#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CHECKPOINT = "Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors";
const WORKFLOW_BASENAME = "10eros_singularity_base1.api.json";
const FRAME_EXPRESSION = "max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17";
const ASPECT_RATIOS = {
  "16:9": "16:9 (Widescreen)",
  "9:16": "9:16 (Portrait Widescreen)",
};

function fail(message) {
  throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function quantizationOf(name) {
  const lower = String(name || "").toLowerCase();
  return ["nvfp4_awq", "nvfp4", "int8_convrot", "int8", "bf16", "fp16", "fp32"]
    .find((value) => lower.includes(value)) || null;
}

function connectionFrom(value) {
  return Array.isArray(value)
    && value.length === 2
    && typeof value[0] === "string"
    && Number.isInteger(value[1])
    ? [value[0], value[1]]
    : null;
}

function requireNode(workflow, id, classType) {
  const node = workflow[id];
  if (!node || typeof node !== "object" || node.class_type !== classType
      || !node.inputs || typeof node.inputs !== "object") {
    fail(`Sulphur3 workflow node ${id} must be ${classType} with inputs.`);
  }
  return node;
}

function requireConnection(workflow, nodeId, inputName, sourceId, outputIndex = 0) {
  const actual = connectionFrom(workflow[nodeId]?.inputs?.[inputName]);
  if (!actual || actual[0] !== sourceId || actual[1] !== outputIndex) {
    fail(`Sulphur3 graph mismatch at ${nodeId}.${inputName}; expected ${sourceId}:${outputIndex}.`);
  }
}

function consumersOf(workflow, sourceId) {
  const consumers = [];
  for (const [nodeId, node] of Object.entries(workflow)) {
    if (!node || typeof node !== "object" || !node.inputs || typeof node.inputs !== "object") continue;
    for (const [inputName, value] of Object.entries(node.inputs)) {
      const connection = connectionFrom(value);
      if (connection?.[0] === sourceId) consumers.push({ nodeId, inputName, outputIndex: connection[1] });
    }
  }
  return consumers;
}

function expectOnlyConsumer(workflow, sourceId, nodeId, inputName, outputIndex = 0) {
  const consumers = consumersOf(workflow, sourceId);
  if (consumers.length !== 1 || consumers[0].nodeId !== nodeId
      || consumers[0].inputName !== inputName || consumers[0].outputIndex !== outputIndex) {
    fail(`Sulphur3 workflow has an unexpected consumer for node ${sourceId}.`);
  }
}

function uniqueNodeId(workflow, base) {
  if (!Object.hasOwn(workflow, base)) return base;
  let suffix = 2;
  while (Object.hasOwn(workflow, `${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

function requireLocationChain(workflow, inputName) {
  const h3 = requireNode(workflow, "11", "MiniMaxH3ReferenceToVideo");
  const scaleConnection = connectionFrom(h3.inputs[inputName]);
  if (!scaleConnection) fail(`Sulphur3 ${inputName} must connect through ImageScaleToTotalPixels.`);
  const scaleId = scaleConnection[0];
  const scale = requireNode(workflow, scaleId, "ImageScaleToTotalPixels");
  const loaderConnection = connectionFrom(scale.inputs.image);
  if (!loaderConnection) fail(`Sulphur3 scale node ${scaleId} has no LoadImage source.`);
  const loaderId = loaderConnection[0];
  requireNode(workflow, loaderId, "LoadImage");
  expectOnlyConsumer(workflow, loaderId, scaleId, "image");
  expectOnlyConsumer(workflow, scaleId, "11", inputName);
  return { loaderId, scaleId };
}

function injectSecondLocationChain(workflow) {
  const h3 = requireNode(workflow, "11", "MiniMaxH3ReferenceToVideo");
  const first = requireLocationChain(workflow, "ref_images.ref_image_0");
  const secondKey = "ref_images.ref_image_1";
  if (Object.hasOwn(h3.inputs, secondKey)) {
    const secondValue = h3.inputs[secondKey];
    if (connectionFrom(secondValue)) return requireLocationChain(workflow, secondKey);
    if (secondValue !== null && secondValue !== "") {
      fail(`Sulphur3 ${secondKey} must be a connection or an empty slot.`);
    }
  }

  const loaderId = uniqueNodeId(workflow, "214b");
  const scaleId = uniqueNodeId(workflow, "226b");
  const scaleInputs = structuredClone(workflow[first.scaleId].inputs);
  scaleInputs.image = [loaderId, 0];
  workflow[loaderId] = { class_type: "LoadImage", inputs: { image: "" } };
  workflow[scaleId] = { class_type: "ImageScaleToTotalPixels", inputs: scaleInputs };
  h3.inputs[secondKey] = [scaleId, 0];
  return { loaderId, scaleId };
}

export function sulphur3FrameContract(requestSeconds) {
  if (!Number.isInteger(requestSeconds) || requestSeconds < 3 || requestSeconds > 14) {
    fail("Sulphur3 request_seconds must be an integer from 3 through 14 so the aligned clip stays within 15 seconds.");
  }
  const roundedFrames = Math.max(5, Math.round(requestSeconds * 24));
  const numFrames = roundedFrames + (5 - (roundedFrames % 17) + 17) % 17;
  return {
    request_seconds: requestSeconds,
    num_frames: numFrames,
    frame_rate: 24,
    effective_duration_seconds: numFrames / 24,
  };
}

function validateSourceGraph(workflow, route) {
  if (!workflow || Array.isArray(workflow) || typeof workflow !== "object"
      || "nodes" in workflow || "links" in workflow) {
    fail("Selected Sulphur3 workflow is not a ComfyUI API-format graph.");
  }
  if (path.basename(String(route.workflow || "")).toLowerCase() !== WORKFLOW_BASENAME) {
    fail(`Sulphur3 requires the production API workflow ${WORKFLOW_BASENAME}.`);
  }

  const h3 = requireNode(workflow, "11", "MiniMaxH3ReferenceToVideo");
  const h3Nodes = Object.entries(workflow).filter(([, node]) => (
    node && typeof node === "object" && node.class_type === "MiniMaxH3ReferenceToVideo"
  ));
  if (h3Nodes.length !== 1 || h3Nodes[0][0] !== "11") {
    fail("Sulphur3 workflow must contain exactly one MiniMaxH3ReferenceToVideo node at 11.");
  }
  if (Object.keys(h3.inputs).some((name) => (
    name.startsWith("ref_images.") && name !== "ref_images.ref_image_0"
  ))) {
    fail("Sulphur3 source workflow may contain only ref_images.ref_image_0 before reference-slot injection.");
  }
  const promptConnection = connectionFrom(h3.inputs.prompt);
  if (!promptConnection || promptConnection[0] !== "2" || promptConnection[1] !== 0) {
    fail("Sulphur3 Ref2VA prompt must connect to node 2 output 0.");
  }
  requireNode(workflow, "2", "PrimitiveStringMultiline");
  expectOnlyConsumer(workflow, "2", "11", "prompt");

  requireNode(workflow, "17", "PrimitiveFloat");
  const formula = requireNode(workflow, "19", "ComfyMathExpression");
  requireConnection(workflow, "11", "length", "19", 1);
  requireConnection(workflow, "19", "values.a", "17", 0);
  if (formula.inputs.expression !== FRAME_EXPRESSION) {
    fail("Sulphur3 frame formula differs from the H3 17k+5 contract.");
  }
  expectOnlyConsumer(workflow, "17", "19", "values.a");
  expectOnlyConsumer(workflow, "19", "11", "length", 1);

  const resolution = requireNode(workflow, "20", "ResolutionSelector");
  requireConnection(workflow, "11", "width", "20", 0);
  requireConnection(workflow, "11", "height", "20", 1);
  if (resolution.inputs.megapixels !== 0.7 || resolution.inputs.multiple !== 32) {
    fail("Sulphur3 production workflow must retain the 0.7 MP, multiple-32 resolution profile.");
  }
  const videoVae = requireNode(workflow, "3", "VAELoader");
  const audioVae = requireNode(workflow, "4", "VAELoader");
  const textEncoder = requireNode(workflow, "15", "CLIPLoader");
  const unet = requireNode(workflow, "30", "UNETLoader");
  const attentionPatch = requireNode(workflow, "148", "MiniMaxH3MemoryEfficientSageAttentionPatch");
  const sparseAttention = requireNode(workflow, "218", "BlockSparseAttention");
  const attentionBackend = requireNode(workflow, "250", "ModelAttentionBackend");
  const output = requireNode(workflow, "243", "VHS_VideoCombine");
  const noise = requireNode(workflow, "252", "RandomNoise");
  const guider = requireNode(workflow, "253", "BasicGuider");
  const sampler = requireNode(workflow, "251", "SamplerCustomAdvanced");
  const samplerSelect = requireNode(workflow, "256", "KSamplerSelect");
  const scheduler = requireNode(workflow, "257", "BasicScheduler");
  const videoDecode = requireNode(workflow, "244", "VAEDecode");
  const audioDecode = requireNode(workflow, "245", "VAEDecodeAudio");

  requireConnection(workflow, "11", "clip", "15", 0);
  requireConnection(workflow, "11", "vae", "3", 0);
  requireConnection(workflow, "11", "audio_vae", "4", 0);
  for (const [label, value] of [
    ["checkpoint", unet.inputs.unet_name],
    ["text encoder", textEncoder.inputs.clip_name],
    ["video VAE", videoVae.inputs.vae_name],
    ["audio VAE", audioVae.inputs.vae_name],
  ]) {
    if (typeof value !== "string" || !value.trim()) fail(`Sulphur3 workflow is missing its ${label} name.`);
  }
  requireConnection(workflow, "11", "ref_images.ref_image_0", "226", 0);
  requireConnection(workflow, "226", "image", "214", 0);
  requireConnection(workflow, "148", "model", "30", 0);
  requireConnection(workflow, "250", "model", "148", 0);
  requireConnection(workflow, "218", "model", "250", 0);
  if (Object.entries(h3.inputs).some(([name, value]) => (
    name.startsWith("ref_videos.")
      || name.startsWith("ref_video_audios.")
      || name.startsWith("ref_audios.")
  ) && connectionFrom(value))) {
    fail("Sulphur3 base API workflow must not contain native video/audio reference inputs.");
  }
  requireConnection(workflow, "253", "conditioning", "11", 0);
  requireConnection(workflow, "253", "model", "218", 0);
  requireConnection(workflow, "251", "noise", "252", 0);
  requireConnection(workflow, "251", "guider", "253", 0);
  requireConnection(workflow, "251", "sampler", "256", 0);
  requireConnection(workflow, "251", "sigmas", "257", 0);
  requireConnection(workflow, "251", "latent_image", "11", 1);
  requireConnection(workflow, "257", "model", "218", 0);
  requireConnection(workflow, "244", "samples", "251", 0);
  requireConnection(workflow, "244", "vae", "3", 0);
  requireConnection(workflow, "245", "samples", "251", 1);
  requireConnection(workflow, "245", "vae", "4", 0);
  requireConnection(workflow, "243", "images", "244", 0);
  requireConnection(workflow, "243", "audio", "245", 0);

  if (route.checkpoint_name !== CHECKPOINT) {
    fail(`Selected route must use ${CHECKPOINT}.`);
  }
  if (path.basename(String(unet.inputs.unet_name || "")) === "") {
    fail("Sulphur3 UNETLoader has no checkpoint name.");
  }
  if (output.inputs.format !== "video/h264-mp4" || output.inputs.save_output !== true
      || output.inputs.frame_rate !== 24) {
    fail("Sulphur3 output node must save 24 fps H.264 MP4 video.");
  }
  if (typeof noise.inputs.noise_seed !== "number") fail("Sulphur3 RandomNoise node has no numeric seed.");
  if (samplerSelect.inputs.sampler_name !== "euler"
      || scheduler.inputs.scheduler !== "beta"
      || scheduler.inputs.steps !== 8
      || scheduler.inputs.denoise !== 1) {
    fail("Sulphur3 production workflow must retain the 8-step Euler/beta sampling profile.");
  }
  return { h3, resolution, videoVae, audioVae, textEncoder, unet, attentionPatch, sparseAttention, attentionBackend, output, noise, guider, sampler, samplerSelect, scheduler, videoDecode, audioDecode };
}

function stripPromptAndDuration(workflow) {
  const h3 = workflow["11"];
  delete workflow["2"];
  delete workflow["17"];
  delete workflow["19"];
  h3.inputs.prompt = "";
  h3.inputs.length = sulphur3FrameContract(3).num_frames;
  workflow["252"].inputs.noise_seed = 0;
}

function projectRefmodVariant(nativeWorkflow) {
  const workflow = structuredClone(nativeWorkflow);
  const h3 = workflow["11"];
  for (const [inputName, value] of Object.entries(h3.inputs)) {
    if (!inputName.startsWith("ref_images.") || !connectionFrom(value)) continue;
    const scaleId = connectionFrom(value)[0];
    const scale = workflow[scaleId];
    const loaderId = connectionFrom(scale?.inputs?.image)?.[0];
    delete workflow[scaleId];
    if (loaderId) delete workflow[loaderId];
    delete h3.inputs[inputName];
  }
  return workflow;
}

function requireSafeDestination(projectRoot, outputPath, sourcePath) {
  const relative = path.relative(projectRoot, outputPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    fail("Prepared workflow output must remain inside the project workspace.");
  }
  if (path.resolve(sourcePath) === path.resolve(outputPath)) {
    fail("Refusing to overwrite the shared source workflow.");
  }
}

async function writeAtomic(outputPath, contents) {
  const tempPath = `${outputPath}.${randomUUID()}.partial`;
  try {
    await writeFile(tempPath, contents, { encoding: "utf8", flag: "wx" });
    await rename(tempPath, outputPath);
  } finally {
    await rm(tempPath, { force: true }).catch(() => {});
  }
}

export async function prepareSulphur3Workflow({
  sourceWorkflowPath,
  projectRoot,
  projectId,
  aspectRatio,
  outputPrefix,
  variantRoute,
}) {
  if (!variantRoute || variantRoute.workflow_format !== "api" || variantRoute.runnable !== true) {
    fail("Selected Sulphur3 route is not runnable with an API-format workflow.");
  }
  if (path.resolve(variantRoute.workflow || "") !== path.resolve(sourceWorkflowPath || "")) {
    fail("sourceWorkflowPath must match the selected variant_route.workflow.");
  }
  if (path.basename(String(variantRoute.checkpoint_name || "")) !== CHECKPOINT) {
    fail(`Selected Sulphur3 route must use ${CHECKPOINT}.`);
  }
  if (variantRoute.output_node && String(variantRoute.output_node) !== "243") {
    fail("Sulphur3 production API workflow must use VHS_VideoCombine output node 243.");
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(projectId || ""))) {
    fail("projectId must use lowercase kebab-case.");
  }
  if (!Object.hasOwn(ASPECT_RATIOS, aspectRatio)) fail("aspectRatio must be 16:9 or 9:16.");
  const safeOutputPrefix = String(outputPrefix || `openmontage/${projectId}/sulphur3`).replaceAll("\\", "/");
  const outputParts = safeOutputPrefix.split("/");
  if (
    !safeOutputPrefix
    || path.posix.isAbsolute(safeOutputPrefix)
    || /^[a-z]:/i.test(safeOutputPrefix)
    || outputParts.some((part) => !part || part === ".." || part === "." || part.includes(":"))
  ) {
    fail("outputPrefix must be a non-empty relative path without dot segments.");
  }

  const sourcePath = path.resolve(sourceWorkflowPath);
  const sourceBytes = await readFile(sourcePath);
  const sourceText = sourceBytes.toString("utf8").replace(/^\uFEFF/, "");
  const sourceWorkflow = JSON.parse(sourceText);
  const parts = validateSourceGraph(sourceWorkflow, variantRoute);
  const workflow = structuredClone(sourceWorkflow);
  const second = injectSecondLocationChain(workflow);
  const h3 = workflow["11"];
  const promptNode = sourceWorkflow["2"];
  if (promptNode.class_type !== "PrimitiveStringMultiline") fail("Sulphur3 prompt node type changed.");
  if (consumersOf(sourceWorkflow, "2").length !== 1) fail("Sulphur3 prompt node has unexpected consumers.");

  stripPromptAndDuration(workflow);
  workflow["30"].inputs.unet_name = CHECKPOINT;
  workflow["20"].inputs.aspect_ratio = ASPECT_RATIOS[aspectRatio];
  workflow["214"].inputs.image = "";
  workflow[second.loaderId].inputs.image = "";
  workflow["243"].inputs.filename_prefix = safeOutputPrefix;

  const nativeBindings = {
    prompt: [{ node: "11", input: "prompt" }],
    num_frames: [{ node: "11", input: "length" }],
    seed: [{ node: "252", input: "noise_seed" }],
    "reference_images.location": [{ node: "214", input: "image" }],
    "reference_images.location_view": [{ node: second.loaderId, input: "image" }],
  };
  const projectRefmodBindings = {
    prompt: [{ node: "11", input: "prompt" }],
    num_frames: [{ node: "11", input: "length" }],
    seed: [{ node: "252", input: "noise_seed" }],
  };
  const refmodWorkflow = projectRefmodVariant(workflow);

  const projectPath = path.resolve(projectRoot);
  const outputDirectory = path.resolve(projectPath, "workflows");
  const nativePath = path.resolve(outputDirectory, "sulphur3-10eros-ref2va-api.json");
  const refmodPath = path.resolve(outputDirectory, "sulphur3-10eros-project-refmod-api.json");
  requireSafeDestination(projectPath, nativePath, sourcePath);
  requireSafeDestination(projectPath, refmodPath, sourcePath);

  const nativeSerialized = `${JSON.stringify(workflow, null, 2)}\n`;
  const refmodSerialized = `${JSON.stringify(refmodWorkflow, null, 2)}\n`;
  await mkdir(outputDirectory, { recursive: true });
  await writeAtomic(nativePath, nativeSerialized);
  await writeAtomic(refmodPath, refmodSerialized);

  const stack = [
    { role: "checkpoint", name: CHECKPOINT, quantization: "int8" },
    { role: "text_encoder", name: parts.textEncoder.inputs.clip_name, quantization: quantizationOf(parts.textEncoder.inputs.clip_name) },
    { role: "video_vae", name: parts.videoVae.inputs.vae_name, quantization: quantizationOf(parts.videoVae.inputs.vae_name) },
    { role: "audio_vae", name: parts.audioVae.inputs.vae_name, quantization: quantizationOf(parts.audioVae.inputs.vae_name) },
  ];
  const workflowProvenance = {
    source_workflow_path: sourcePath,
    source_workflow_sha256: sha256(sourceBytes),
    native_workflow_sha256: sha256(nativeSerialized),
    project_refmod_workflow_sha256: sha256(refmodSerialized),
  };

  return {
    workflow_path: nativePath,
    output_node: "243",
    workflow_format: "api",
    workflow_bindings: nativeBindings,
    workflow_variants: {
      native_ref2va: { workflow_path: nativePath, workflow_format: "api", output_node: "243", workflow_bindings: nativeBindings },
      project_refmod: { workflow_path: refmodPath, workflow_format: "api", output_node: "243", workflow_bindings: projectRefmodBindings },
    },
    workflow_model: "MiniMax-H3 Sulphur3 10Eros (local)",
    workflow_model_stack: stack,
    output_prefix: safeOutputPrefix,
    workflow_configuration: {
      aspect_ratio: aspectRatio,
      resolution_megapixels: parts.resolution.inputs.megapixels,
      sampler: workflow["256"].inputs.sampler_name,
      scheduler: parts.scheduler.inputs.scheduler,
      steps: parts.scheduler.inputs.steps,
      frame_rate: parts.output.inputs.frame_rate,
    },
    workflow_provenance: workflowProvenance,
    variant_id: variantRoute.variant_id || variantRoute.route_id || null,
  };
}

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--") || i + 1 >= argv.length) {
      fail("Usage: prepare_sulphur3_workflow.mjs --source-workflow <api.json> --workflow-format api --runnable true --project-root <projects/id> --project-id <id> --aspect-ratio 16:9|9:16 [--output-prefix <relative/name>] --variant-id <id> --checkpoint-name <file> [--family <family>] [--quantization <type>] [--output-node 243]; or --frame-count-seconds <3..14>");
    }
    result[key.slice(2)] = argv[i + 1];
    i += 1;
  }
  return result;
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args["frame-count-seconds"] !== undefined) {
    process.stdout.write(`${JSON.stringify(sulphur3FrameContract(Number(args["frame-count-seconds"])))}\n`);
    return;
  }
  const route = {
    workflow: args["source-workflow"],
    workflow_format: args["workflow-format"],
    runnable: args["runnable"] === "true",
    checkpoint_name: args["checkpoint-name"],
    variant_id: args["variant-id"],
    route_id: args["variant-id"],
    output_node: args["output-node"] || "243",
    family: args["family"] || "Singularity 10Eros",
    quantization: args["quantization"] || "int8",
  };
  const result = await prepareSulphur3Workflow({
    sourceWorkflowPath: args["source-workflow"],
    projectRoot: args["project-root"],
    projectId: args["project-id"],
    aspectRatio: args["aspect-ratio"],
    outputPrefix: args["output-prefix"],
    variantRoute: route,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${String(error?.message || error)}\n`);
    process.exitCode = 2;
  });
}

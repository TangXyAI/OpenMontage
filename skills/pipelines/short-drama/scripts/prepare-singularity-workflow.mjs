#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const NODE_TYPES = {
  ref2va: ["11", "MiniMaxH3ReferenceToVideo"],
  duration: ["17", "PrimitiveFloat"],
  frameFormula: ["19", "ComfyMathExpression"],
  resolution: ["20", "ResolutionSelector"],
  videoVae: ["3", "VAELoader"],
  audioVae: ["4", "VAELoader"],
  textEncoder: ["15", "CLIPLoader"],
  unet: ["30", "UNETLoader"],
  sceneImage: ["214", "LoadImage"],
  sceneImageScale: ["226", "ImageScaleToTotalPixels"],
  lora: ["121", "LoraLoaderModelOnly"],
  attentionPatch: ["148", "MiniMaxH3MemoryEfficientSageAttentionPatch"],
  attentionBackend: ["250", "ModelAttentionBackend"],
  sparseAttention: ["218", "BlockSparseAttention"],
  sampler: ["233", "SelfLiftH3Sampler"],
  negativeZero: ["236", "ConditioningZeroOut"],
  samplerSelect: ["240", "KSamplerSelect"],
  scheduler: ["241", "BasicScheduler"],
  videoDecode: ["244", "VAEDecode"],
  audioDecode: ["245", "VAEDecodeAudio"],
  output: ["243", "VHS_VideoCombine"],
};
const FRAME_EXPRESSION = "max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17";
const ASPECT_RATIOS = {
  "16:9": "16:9 (Widescreen)",
  "9:16": "9:16 (Portrait Widescreen)",
};
const NATIVE_BINDINGS = {
  prompt: [{ node: "11", input: "prompt" }],
  num_frames: [{ node: "11", input: "length" }],
  seed: [{ node: "233", input: "seed" }],
  "reference_images.location": [{ node: "214", input: "image" }],
};
const SECOND_LOCATION_LOADER_BASE = "214b";
const SECOND_LOCATION_SCALE_BASE = "226b";
const LOCATION_INPUTS = ["ref_images.ref_image_0", "ref_images.ref_image_1"];
const PROJECT_REFMOD_BINDINGS = {
  prompt: [{ node: "11", input: "prompt" }],
  num_frames: [{ node: "11", input: "length" }],
  seed: [{ node: "233", input: "seed" }],
};

export function singularityFrameContract(requestSeconds) {
  if (!Number.isInteger(requestSeconds) || requestSeconds < 3 || requestSeconds > 14) {
    fail("Singularity V2 request_seconds must be an integer from 3 through 14 so the aligned clip stays within the 15-second H3 limit.");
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

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function fail(message) {
  throw new Error(message);
}

function requireNode(workflow, id, classType) {
  const node = workflow[id];
  if (!node || typeof node !== "object" || node.class_type !== classType || !node.inputs || typeof node.inputs !== "object") {
    fail("Singularity V2 workflow node " + id + " must be " + classType + " with inputs.");
  }
  return node;
}

function connectionFrom(value) {
  if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== "string" || !Number.isInteger(value[1])) return null;
  return [value[0], value[1]];
}

function requireConnection(workflow, nodeId, inputName, sourceId, outputIndex = 0) {
  const actual = connectionFrom(workflow[nodeId]?.inputs?.[inputName]);
  if (!actual || actual[0] !== sourceId || actual[1] !== outputIndex) {
    fail("Singularity V2 graph mismatch at " + nodeId + "." + inputName + "; expected " + sourceId + ":" + outputIndex + ".");
  }
}

function consumersOf(workflow, sourceId) {
  const consumers = [];
  for (const [nodeId, node] of Object.entries(workflow)) {
    if (!node || typeof node !== "object" || !node.inputs || typeof node.inputs !== "object") continue;
    for (const [inputName, value] of Object.entries(node.inputs)) {
      const connection = connectionFrom(value);
      if (connection && connection[0] === sourceId) consumers.push({ nodeId, inputName, outputIndex: connection[1] });
    }
  }
  return consumers;
}

function expectOnlyConsumer(workflow, sourceId, nodeId, inputName) {
  const actual = consumersOf(workflow, sourceId);
  if (actual.length !== 1 || actual[0].nodeId !== nodeId || actual[0].inputName !== inputName || actual[0].outputIndex !== 0) {
    fail("Singularity V2 graph has an unexpected consumer for node " + sourceId + ".");
  }
}

function requireLocationChain(workflow, inputName) {
  const scaleConnection = connectionFrom(workflow["11"]?.inputs?.[inputName]);
  if (!scaleConnection) {
    fail("Singularity V2 Ref2VA input " + inputName + " must be connected to an ImageScaleToTotalPixels loader chain.");
  }
  const scaleId = scaleConnection[0];
  const scale = requireNode(workflow, scaleId, "ImageScaleToTotalPixels");
  const loaderConnection = connectionFrom(scale.inputs.image);
  if (!loaderConnection) {
    fail("Singularity V2 scale node " + scaleId + " for " + inputName + " has no LoadImage source.");
  }
  const loaderId = loaderConnection[0];
  requireNode(workflow, loaderId, "LoadImage");
  expectOnlyConsumer(workflow, loaderId, scaleId, "image");
  expectOnlyConsumer(workflow, scaleId, "11", inputName);
  return { loaderId, scaleId };
}

function uniqueNodeId(workflow, base) {
  if (!Object.hasOwn(workflow, base)) return base;
  const stem = base.slice(0, -1);
  let code = base.charCodeAt(base.length - 1) + 1;
  let candidate = stem + String.fromCharCode(code);
  while (Object.hasOwn(workflow, candidate)) {
    code += 1;
    candidate = stem + String.fromCharCode(code);
  }
  return candidate;
}

export function injectSecondLocationChain(workflow) {
  if (!workflow || Array.isArray(workflow) || typeof workflow !== "object") {
    fail("Singularity V2 workflow must be an API-format graph object.");
  }
  const injected = structuredClone(workflow);
  const ref2va = requireNode(injected, ...NODE_TYPES.ref2va);
  const first = requireLocationChain(injected, "ref_images.ref_image_0");
  if (!Object.hasOwn(ref2va.inputs, "ref_images.ref_image_1")) {
    fail("Singularity V2 Ref2VA node 11 has no ref_images.ref_image_1 input key; regenerate the API graph with the second reference slot.");
  }
  const secondValue = ref2va.inputs["ref_images.ref_image_1"];
  let second;
  if (secondValue === null || secondValue === "") {
    const loaderId = uniqueNodeId(injected, SECOND_LOCATION_LOADER_BASE);
    const scaleId = uniqueNodeId(injected, SECOND_LOCATION_SCALE_BASE);
    const scaleInputs = structuredClone(injected[first.scaleId].inputs);
    scaleInputs.image = [loaderId, 0];
    injected[loaderId] = { class_type: "LoadImage", inputs: { image: "" } };
    injected[scaleId] = { class_type: "ImageScaleToTotalPixels", inputs: scaleInputs };
    ref2va.inputs["ref_images.ref_image_1"] = [scaleId, 0];
    second = requireLocationChain(injected, "ref_images.ref_image_1");
  } else if (Array.isArray(secondValue)) {
    second = requireLocationChain(injected, "ref_images.ref_image_1");
  } else {
    fail("Singularity V2 ref_images.ref_image_1 must be a connection or an empty slot; found a scalar value.");
  }
  return {
    workflow: injected,
    bindings: {
      "reference_images.location": [{ node: first.loaderId, input: "image" }],
      "reference_images.location_view": [{ node: second.loaderId, input: "image" }],
    },
  };
}

function requireSafeDestination(projectRoot, outputPath, sourcePath) {
  const relative = path.relative(projectRoot, outputPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    fail("Workflow output must remain inside the project workspace.");
  }
  if (path.resolve(sourcePath) === path.resolve(outputPath)) {
    fail("Refusing to overwrite the selected source workflow with its project copy.");
  }
}

async function writeAtomic(outputPath, contents) {
  const tempPath = outputPath + "." + randomUUID() + ".partial";
  try {
    await writeFile(tempPath, contents, { encoding: "utf8", flag: "wx" });
    await rename(tempPath, outputPath);
  } finally {
    await rm(tempPath, { force: true }).catch(() => {});
  }
}

function validateSourceGraph(workflow) {
  const ref2va = requireNode(workflow, ...NODE_TYPES.ref2va);
  const duration = requireNode(workflow, ...NODE_TYPES.duration);
  const frameFormula = requireNode(workflow, ...NODE_TYPES.frameFormula);
  const resolution = requireNode(workflow, ...NODE_TYPES.resolution);
  const videoVae = requireNode(workflow, ...NODE_TYPES.videoVae);
  const audioVae = requireNode(workflow, ...NODE_TYPES.audioVae);
  const textEncoder = requireNode(workflow, ...NODE_TYPES.textEncoder);
  const unet = requireNode(workflow, ...NODE_TYPES.unet);
  const sceneImage = requireNode(workflow, ...NODE_TYPES.sceneImage);
  requireNode(workflow, ...NODE_TYPES.sceneImageScale);
  const lora = requireNode(workflow, ...NODE_TYPES.lora);
  requireNode(workflow, ...NODE_TYPES.attentionPatch);
  requireNode(workflow, ...NODE_TYPES.attentionBackend);
  requireNode(workflow, ...NODE_TYPES.sparseAttention);
  const sampler = requireNode(workflow, ...NODE_TYPES.sampler);
  const negativeZero = requireNode(workflow, ...NODE_TYPES.negativeZero);
  requireNode(workflow, ...NODE_TYPES.samplerSelect);
  requireNode(workflow, ...NODE_TYPES.scheduler);
  requireNode(workflow, ...NODE_TYPES.videoDecode);
  requireNode(workflow, ...NODE_TYPES.audioDecode);
  const output = requireNode(workflow, ...NODE_TYPES.output);

  if (typeof duration.inputs.value !== "number") fail("Singularity V2 duration node has no numeric value input.");
  if (frameFormula.inputs.expression !== FRAME_EXPRESSION) fail("Singularity V2 frame formula changed; require a compatible API export.");
  if (sceneImage.inputs.image !== "" && typeof sceneImage.inputs.image !== "string") fail("Singularity V2 image node has no scalar image path.");
  if (typeof unet.inputs.unet_name !== "string" || !unet.inputs.unet_name) fail("Singularity V2 checkpoint input is missing.");
  if (typeof lora.inputs.lora_name !== "string" || !lora.inputs.lora_name || typeof lora.inputs.strength_model !== "number") fail("Singularity V2 LoRA stack is incomplete.");
  if (typeof sampler.inputs.upscaler_model !== "string" || !sampler.inputs.upscaler_model) fail("Singularity V2 SelfLift sampler upscaler is missing.");
  if (typeof videoVae.inputs.vae_name !== "string" || !videoVae.inputs.vae_name || typeof audioVae.inputs.vae_name !== "string" || !audioVae.inputs.vae_name) fail("Singularity V2 video/audio VAE stack is incomplete.");
  if (typeof textEncoder.inputs.clip_name !== "string" || !textEncoder.inputs.clip_name) fail("Singularity V2 text encoder is missing.");
  if (typeof output.inputs.filename_prefix !== "string" || typeof output.inputs.format !== "string" || output.inputs.format !== "video/h264-mp4" || output.inputs.save_output !== true) fail("Singularity V2 output must save MP4 video through node 243.");
  if (typeof output.inputs.frame_rate !== "number" || output.inputs.frame_rate <= 0) fail("Singularity V2 output frame rate is missing.");

  requireConnection(workflow, "11", "width", "20", 0);
  requireConnection(workflow, "11", "height", "20", 1);
  requireConnection(workflow, "11", "length", "19", 1);
  requireConnection(workflow, "19", "values.a", "17", 0);
  requireConnection(workflow, "11", "clip", "15", 0);
  requireConnection(workflow, "11", "vae", "3", 0);
  requireConnection(workflow, "11", "audio_vae", "4", 0);
  requireConnection(workflow, "11", "ref_images.ref_image_0", "226", 0);
  requireConnection(workflow, "226", "image", "214", 0);
  expectOnlyConsumer(workflow, "214", "226", "image");
  expectOnlyConsumer(workflow, "226", "11", "ref_images.ref_image_0");
  if (!Object.hasOwn(ref2va.inputs, "ref_images.ref_image_1")) {
    fail("Singularity V2 source graph is missing the ref_images.ref_image_1 input key.");
  }
  requireLocationChain(workflow, "ref_images.ref_image_1");
  const imageInputs = Object.keys(ref2va.inputs).filter((name) => name.startsWith("ref_images."));
  const expectedImageInputs = new Set(LOCATION_INPUTS);
  if (imageInputs.length !== 2 || imageInputs.some((name) => !expectedImageInputs.has(name))) {
    fail("Singularity V2 source graph must bind exactly two location image inputs (ref_image_0 and ref_image_1), each uniquely consumed.");
  }

  requireConnection(workflow, "121", "model", "30", 0);
  requireConnection(workflow, "148", "model", "121", 0);
  requireConnection(workflow, "250", "model", "148", 0);
  requireConnection(workflow, "218", "model", "250", 0);
  requireConnection(workflow, "233", "model", "218", 0);
  requireConnection(workflow, "233", "positive", "11", 0);
  requireConnection(workflow, "233", "negative", "236", 0);
  requireConnection(workflow, "236", "conditioning", "11", 0);
  requireConnection(workflow, "233", "vae", "3", 0);
  requireConnection(workflow, "233", "latent_image", "11", 1);
  requireConnection(workflow, "233", "sampler", "240", 0);
  requireConnection(workflow, "233", "sigmas", "241", 0);
  requireConnection(workflow, "241", "model", "218", 0);
  requireConnection(workflow, "244", "samples", "233", 0);
  requireConnection(workflow, "244", "vae", "3", 0);
  requireConnection(workflow, "245", "samples", "233", 0);
  requireConnection(workflow, "245", "vae", "4", 0);
  requireConnection(workflow, "243", "images", "244", 0);
  requireConnection(workflow, "243", "audio", "245", 0);
  return { ref2va, duration, resolution, videoVae, audioVae, textEncoder, unet, sceneImage, lora, sampler, output };
}

function projectRefmodVariant(nativeWorkflow) {
  const workflow = structuredClone(nativeWorkflow);
  const ref2va = workflow["11"];
  for (const inputName of LOCATION_INPUTS) {
    const scaleId = connectionFrom(ref2va.inputs[inputName])?.[0];
    delete ref2va.inputs[inputName];
    if (!scaleId) continue;
    const loaderId = connectionFrom(workflow[scaleId]?.inputs?.image)?.[0];
    delete workflow[scaleId];
    if (loaderId) delete workflow[loaderId];
  }
  return workflow;
}

export async function prepareSingularityWorkflow({
  sourceWorkflowPath,
  projectRoot,
  projectId,
  aspectRatio,
  variantRoute,
}) {
  if (!variantRoute || variantRoute.workflow_format !== "api" || variantRoute.runnable !== true) {
    fail("Selected Singularity V2 route is not runnable with an API-format workflow.");
  }
  if (path.resolve(variantRoute.workflow || "") !== path.resolve(sourceWorkflowPath || "")) {
    fail("sourceWorkflowPath must match the selected variant_route.workflow.");
  }
  if (!variantRoute.checkpoint_name) fail("Selected Singularity V2 route has no checkpoint_name.");
  if (variantRoute.output_node && String(variantRoute.output_node) !== "243") fail("Selected Singularity V2 API graph must use VHS_VideoCombine output node 243.");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(projectId || ""))) fail("projectId must use lowercase kebab-case.");
  if (!Object.hasOwn(ASPECT_RATIOS, aspectRatio)) fail("aspectRatio must be 16:9 or 9:16.");

  const sourcePath = path.resolve(sourceWorkflowPath);
  const sourceBytes = await readFile(sourcePath);
  const sourceText = sourceBytes.toString("utf8").replace(/^\uFEFF/, "");
  const sourceWorkflow = JSON.parse(sourceText);
  if (!sourceWorkflow || Array.isArray(sourceWorkflow) || typeof sourceWorkflow !== "object" || "nodes" in sourceWorkflow || "links" in sourceWorkflow) {
    fail("Selected workflow is not a ComfyUI API-format graph.");
  }
  const injected = injectSecondLocationChain(sourceWorkflow);
  const workflow = injected.workflow;
  const nativeBindings = { ...NATIVE_BINDINGS, ...injected.bindings };
  const parts = validateSourceGraph(workflow);
  const { ref2va, resolution, unet, sceneImage, lora, sampler, output } = parts;

  const promptInput = ref2va.inputs.prompt;
  if (Array.isArray(promptInput)) {
    const promptConnection = connectionFrom(promptInput);
    if (!promptConnection || promptConnection[0] !== "2" || promptConnection[1] !== 0) {
      fail("Ref2VA prompt is not connected to the selected primitive; refusing to alter the graph.");
    }
    const sourcePromptNode = workflow[promptConnection[0]];
    if (!sourcePromptNode || sourcePromptNode.class_type !== "PrimitiveStringMultiline") {
      fail("Ref2VA prompt is linked to an unknown node; refusing to alter the graph.");
    }
    const promptConsumers = consumersOf(workflow, promptConnection[0]);
    if (promptConsumers.length !== 1 || promptConsumers[0].nodeId !== "11" || promptConsumers[0].inputName !== "prompt") {
      fail("Primitive prompt node has unexpected consumers; refusing to sanitize.");
    }
    delete workflow[promptConnection[0]];
  } else if (typeof promptInput !== "string") {
    fail("Ref2VA prompt input must be a string or the expected primitive prompt link.");
  }
  ref2va.inputs.prompt = "";
  ref2va.inputs.length = singularityFrameContract(3).num_frames;
  delete workflow["17"];
  delete workflow["19"];
  sceneImage.inputs.image = "";
  unet.inputs.unet_name = path.basename(String(variantRoute.checkpoint_name));
  resolution.inputs.aspect_ratio = ASPECT_RATIOS[aspectRatio];
  sampler.inputs.seed = 0;
  output.inputs.filename_prefix = "short-drama/" + projectId + "/shot";

  const projectRootPath = path.resolve(projectRoot);
  const outputDirectory = path.resolve(projectRootPath, "workflows");
  const nativeOutputPath = path.resolve(outputDirectory, "singularity-v2-ref2va-api.json");
  const refmodOutputPath = path.resolve(outputDirectory, "singularity-v2-project-refmod-api.json");
  requireSafeDestination(projectRootPath, nativeOutputPath, sourcePath);
  requireSafeDestination(projectRootPath, refmodOutputPath, sourcePath);
  const nativeSerialized = JSON.stringify(workflow, null, 2) + "\n";
  const refmodSerialized = JSON.stringify(projectRefmodVariant(workflow), null, 2) + "\n";
  await mkdir(outputDirectory, { recursive: true });
  await writeAtomic(nativeOutputPath, nativeSerialized);
  await writeAtomic(refmodOutputPath, refmodSerialized);

  const stack = {
    checkpoint_name: path.basename(String(variantRoute.checkpoint_name)),
    family: variantRoute.family || "Singularity V2",
    quantization: variantRoute.quantization || null,
    aspect_ratio: aspectRatio,
    text_encoder: parts.textEncoder.inputs.clip_name || null,
    video_vae: parts.videoVae.inputs.vae_name || null,
    audio_vae: parts.audioVae.inputs.vae_name || null,
    lora: {
      name: lora.inputs.lora_name || null,
      strength_model: lora.inputs.strength_model ?? null,
    },
    attention: {
      patch_node: "MiniMaxH3MemoryEfficientSageAttentionPatch",
      backend_node: "ModelAttentionBackend",
      sparse_node: "BlockSparseAttention",
    },
    sampler: {
      node: "SelfLiftH3Sampler",
      upscaler_model: sampler.inputs.upscaler_model,
      frame_formula: FRAME_EXPRESSION,
    },
    output: {
      node: "243",
      format: output.inputs.format,
      frame_rate: output.inputs.frame_rate,
      save_output: output.inputs.save_output,
    },
    source_workflow_path: sourcePath,
    source_workflow_sha256: sha256(sourceBytes),
    native_workflow_sha256: sha256(nativeSerialized),
    project_refmod_workflow_sha256: sha256(refmodSerialized),
  };
  const stackEntries = [
    { role: "checkpoint", name: stack.checkpoint_name, quantization: stack.quantization },
    { role: "text_encoder", name: stack.text_encoder },
    { role: "video_vae", name: stack.video_vae },
    { role: "audio_vae", name: stack.audio_vae },
    ...(stack.lora?.name
      ? [{ role: "lora", name: stack.lora.name, strength: stack.lora.strength_model }]
      : []),
    ...(stack.sampler?.upscaler_model
      ? [{ role: "upscaler", name: stack.sampler.upscaler_model }]
      : []),
  ].filter((item) => item.name);
  return {
    workflow_path: nativeOutputPath,
    output_node: String(variantRoute.output_node || "243"),
    workflow_bindings: nativeBindings,
    workflow_variants: {
      native_ref2va: { workflow_path: nativeOutputPath, output_node: "243", workflow_bindings: nativeBindings },
      project_refmod: { workflow_path: refmodOutputPath, output_node: "243", workflow_bindings: PROJECT_REFMOD_BINDINGS },
    },
    workflow_model: "MiniMax-H3 Singularity V2 Ref2VA (local)",
    workflow_model_stack: stack,
    workflow_model_stack_entries: stackEntries,
    variant_id: variantRoute.variant_id || variantRoute.route_id || null,
  };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--") || i + 1 >= argv.length) {
      fail("Usage: prepare-singularity-workflow.mjs --source-workflow <api.json> --workflow-format api --runnable true --project-root <projects/id> --project-id <id> --aspect-ratio 16:9|9:16 --variant-id <id> --checkpoint-name <file> [--family <family>] [--quantization <type>] [--output-node 243]");
    }
    out[key.slice(2)] = argv[i + 1];
    i += 1;
  }
  return out;
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args["frame-count-seconds"] !== undefined) {
    const seconds = Number(args["frame-count-seconds"]);
    process.stdout.write(JSON.stringify(singularityFrameContract(seconds)) + "\n");
    return;
  }
  const route = {
    workflow: args["source-workflow"], workflow_format: args["workflow-format"], runnable: args["runnable"] === "true",
    checkpoint_name: args["checkpoint-name"], variant_id: args["variant-id"], route_id: args["variant-id"],
    output_node: args["output-node"] || "243", family: args["family"] || "Singularity V2", quantization: args["quantization"] || "INT8",
  };
  const result = await prepareSingularityWorkflow({
    sourceWorkflowPath: args["source-workflow"], projectRoot: args["project-root"], projectId: args["project-id"],
    aspectRatio: args["aspect-ratio"], variantRoute: route,
  });
  process.stdout.write(JSON.stringify(result) + "\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error?.message || error) + "\n");
    process.exitCode = 2;
  });
}

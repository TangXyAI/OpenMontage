import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { injectSecondLocationChain, prepareSingularityWorkflow } from './prepare-singularity-workflow.mjs';

const FRAME_EXPRESSION = "max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17";

function locationGraph() {
  return {
    "11": { class_type: "MiniMaxH3ReferenceToVideo", inputs: {
      "ref_images.ref_image_0": ["226", 0], "ref_images.ref_image_1": null,
    } },
    "214": { class_type: "LoadImage", inputs: { image: "" } },
    "226": { class_type: "ImageScaleToTotalPixels", inputs: { image: ["214", 0], upscale_method: "lanczos", megapixels: 1 } },
  };
}

function sourceGraph() {
  return {
    "11": { class_type: "MiniMaxH3ReferenceToVideo", inputs: {
      prompt: "", length: ["19", 1], width: ["20", 0], height: ["20", 1],
      clip: ["15", 0], vae: ["3", 0], audio_vae: ["4", 0],
      "ref_images.ref_image_0": ["226", 0], "ref_images.ref_image_1": null,
    } },
    "17": { class_type: "PrimitiveFloat", inputs: { value: 5 } },
    "19": { class_type: "ComfyMathExpression", inputs: { expression: FRAME_EXPRESSION, "values.a": ["17", 0] } },
    "20": { class_type: "ResolutionSelector", inputs: { aspect_ratio: "16:9 (Widescreen)" } },
    "3": { class_type: "VAELoader", inputs: { vae_name: "video_vae.safetensors" } },
    "4": { class_type: "VAELoader", inputs: { vae_name: "audio_vae.safetensors" } },
    "15": { class_type: "CLIPLoader", inputs: { clip_name: "clip.safetensors" } },
    "30": { class_type: "UNETLoader", inputs: { unet_name: "unet.safetensors" } },
    "214": { class_type: "LoadImage", inputs: { image: "" } },
    "226": { class_type: "ImageScaleToTotalPixels", inputs: { image: ["214", 0], upscale_method: "lanczos", megapixels: 1 } },
    "121": { class_type: "LoraLoaderModelOnly", inputs: { lora_name: "lora.safetensors", strength_model: 1, model: ["30", 0] } },
    "148": { class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch", inputs: { model: ["121", 0] } },
    "250": { class_type: "ModelAttentionBackend", inputs: { model: ["148", 0] } },
    "218": { class_type: "BlockSparseAttention", inputs: { model: ["250", 0] } },
    "233": { class_type: "SelfLiftH3Sampler", inputs: {
      model: ["218", 0], positive: ["11", 0], negative: ["236", 0], vae: ["3", 0],
      latent_image: ["11", 1], sampler: ["240", 0], sigmas: ["241", 0], seed: 0,
      upscaler_model: "upscaler.safetensors",
    } },
    "236": { class_type: "ConditioningZeroOut", inputs: { conditioning: ["11", 0] } },
    "240": { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
    "241": { class_type: "BasicScheduler", inputs: { model: ["218", 0], scheduler: "simple" } },
    "244": { class_type: "VAEDecode", inputs: { samples: ["233", 0], vae: ["3", 0] } },
    "245": { class_type: "VAEDecodeAudio", inputs: { samples: ["233", 0], vae: ["4", 0] } },
    "243": { class_type: "VHS_VideoCombine", inputs: {
      images: ["244", 0], audio: ["245", 0], filename_prefix: "old", format: "video/h264-mp4", save_output: true, frame_rate: 24,
    } },
  };
}

async function withProject(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'singularity-workflow-'));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function prepareOptions(root, graph = sourceGraph()) {
  const sourcePath = path.join(root, 'source-api.json');
  return writeFile(sourcePath, JSON.stringify(graph, null, 2)).then(() => ({
    sourceWorkflowPath: sourcePath,
    projectRoot: path.join(root, 'demo-project'),
    projectId: 'demo-project',
    aspectRatio: '16:9',
    variantRoute: {
      workflow: sourcePath, workflow_format: 'api', runnable: true,
      checkpoint_name: 'checkpoint.safetensors', output_node: '243',
    },
  }));
}

test('injects a second location chain and binds both location images', () => {
  const original = locationGraph();
  const { workflow: out, bindings } = injectSecondLocationChain(original);

  assert.deepEqual(bindings["reference_images.location"], [{ node: "214", input: "image" }]);
  assert.ok(bindings["reference_images.location_view"], "second location binding must exist");
  const secondLoader = bindings["reference_images.location_view"][0].node;
  assert.notEqual(secondLoader, "214");
  assert.equal(out[secondLoader].class_type, "LoadImage");

  const secondScale = out["11"].inputs["ref_images.ref_image_1"][0];
  assert.equal(out[secondScale].class_type, "ImageScaleToTotalPixels");
  assert.deepEqual(out[secondScale].inputs.image, [secondLoader, 0]);
  assert.equal(out[secondScale].inputs.upscale_method, "lanczos");
  assert.equal(out[secondScale].inputs.megapixels, 1);

  assert.deepEqual(original, locationGraph(), "the caller's graph must not be mutated");
});

test('each injected location chain is consumed exactly once', () => {
  const { workflow: out, bindings } = injectSecondLocationChain(locationGraph());
  const consumers = (sourceId) => Object.entries(out).flatMap(([nodeId, node]) =>
    Object.entries(node.inputs)
      .filter(([, value]) => Array.isArray(value) && value.length === 2 && value[0] === sourceId)
      .map(([inputName, value]) => ({ nodeId, inputName, outputIndex: value[1] })));

  for (const inputName of ["reference_images.location", "reference_images.location_view"]) {
    const loader = bindings[inputName][0].node;
    const loaderConsumers = consumers(loader);
    assert.equal(loaderConsumers.length, 1);
    assert.equal(out[loaderConsumers[0].nodeId].class_type, "ImageScaleToTotalPixels");
    const scale = loaderConsumers[0].nodeId;
    assert.deepEqual(consumers(scale), [{ nodeId: "11", inputName: "ref_images.ref_image_" + (inputName === "reference_images.location" ? "0" : "1"), outputIndex: 0 }]);
  }
});

test('blocks when the Ref2VA node lacks the ref_image_1 input key', () => {
  const broken = locationGraph();
  delete broken["11"].inputs["ref_images.ref_image_1"];
  assert.throws(() => injectSecondLocationChain(broken), /ref_image_1/);
});

test('validates an already connected second chain instead of injecting one', () => {
  const graph = locationGraph();
  graph["11"].inputs["ref_images.ref_image_1"] = ["301", 0];
  graph["300"] = { class_type: "LoadImage", inputs: { image: "existing.png" } };
  graph["301"] = { class_type: "ImageScaleToTotalPixels", inputs: { image: ["300", 0], upscale_method: "lanczos", megapixels: 1 } };

  const { workflow: out, bindings } = injectSecondLocationChain(graph);
  assert.deepEqual(bindings["reference_images.location_view"], [{ node: "300", input: "image" }]);
  assert.deepEqual(out, graph, "an existing valid chain must be left untouched");
});

test('blocks a malformed existing second chain', () => {
  const graph = locationGraph();
  graph["11"].inputs["ref_images.ref_image_1"] = ["301", 0];
  graph["301"] = { class_type: "LoadImage", inputs: { image: "not-a-scale.png" } };
  assert.throws(() => injectSecondLocationChain(graph), /ImageScaleToTotalPixels/);
});

test('prepare binds both location keys on the native variant and removes both chains from RefMod', async () => {
  await withProject(async (root) => {
    const options = await prepareOptions(root);
    const result = await prepareSingularityWorkflow(options);

    const native = JSON.parse(await readFile(result.workflow_variants.native_ref2va.workflow_path, 'utf8'));
    const bindings = result.workflow_variants.native_ref2va.workflow_bindings;
    assert.deepEqual(bindings["reference_images.location"], [{ node: "214", input: "image" }]);
    const secondLoader = bindings["reference_images.location_view"][0].node;
    assert.equal(native[secondLoader].class_type, "LoadImage");
    assert.ok(native["11"].inputs["ref_images.ref_image_1"], "native graph must connect the second slot");
    assert.equal(native[secondLoader].inputs.image, "");

    const refmod = JSON.parse(await readFile(result.workflow_variants.project_refmod.workflow_path, 'utf8'));
    assert.ok(!("ref_images.ref_image_0" in refmod["11"].inputs));
    assert.ok(!("ref_images.ref_image_1" in refmod["11"].inputs));
    assert.ok(!("214" in refmod) && !("226" in refmod));
    assert.ok(!("214b" in refmod) && !("226b" in refmod));
    assert.ok(!Object.values(refmod).some((node) => node.class_type === "LoadImage" || node.class_type === "ImageScaleToTotalPixels"));
    assert.equal(result.workflow_bindings, result.workflow_variants.native_ref2va.workflow_bindings);
  });
});

test('prepare blocks a source graph that has no ref_image_1 slot', async () => {
  await withProject(async (root) => {
    const graph = sourceGraph();
    delete graph["11"].inputs["ref_images.ref_image_1"];
    const options = await prepareOptions(root, graph);
    await assert.rejects(() => prepareSingularityWorkflow(options), /ref_image_1/);
  });
});

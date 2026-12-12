# Sulphur3 H3 Default Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` or `superpowers:subagent-driven-development` to implement this plan task-by-task.

**Goal:** Prefer the installed Sulphur3 10Eros H3 checkpoint across OpenMontage's local H3 menu and make it the short-drama pipeline's default local H3 route.

**Architecture:** Keep local H3 discovery dynamic, but mark the exact checkpoint as preferred and rank its production API workflow first. Add a dedicated workflow preparer for the 10Eros API graph that emits project-local native-reference and RefMod copies, then update short-drama instructions and manifest to use that prepared route while retaining existing approval and prompt-review gates.

**Tech Stack:** Python local-H3 discovery, Node.js ComfyUI workflow preparation, YAML pipeline manifest, Markdown pipeline instructions.

**Spec:** `docs/superpowers/specs/2026-12-12-sulphur3-h3-default-design.md`

## Global Constraints

- Exact preferred checkpoint: `Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors`.
- Keep every installed local H3 variant visible and preserve per-project model approval.
- Preserve previously approved Singularity V2 projects and the explicit Singularity V2 route; only new/default short-drama selections move to Sulphur3.
- Preserve `text_only` native references and `identity_refmod` project RefMods as mutually exclusive conditioning routes.
- Block Sulphur3 shots that require native reference video/audio inputs; never drop those references.
- Preserve H3 prompt review, 24 fps, the `17k+5` frame contract, MP4 output, provenance, and human approval checkpoints.
- Bind the selected stock-workflow checkpoint into a unique `UNETLoader.unet_name` input and pass workflow model-stack provenance as an array.
- Do not edit the shared ComfyUI source workflow; write prepared copies under each OpenMontage project.
- Do not change Tela's installed CLI preset or the FaceRefine H3 model.
- Do not add or run tests unless the user asks; use static inspection and review of the resulting diff.
- Keep the plan execution ledger private/ignored under `.superpowers/`.

## Review Focus

- If the exact checkpoint is missing, show it as unavailable; never silently fall back to another H3 model.
- If the selected 10Eros API workflow or expected nodes are absent, block short-drama H3 before generation.
- In `text_only`, bind both approved location references; in `identity_refmod`, remove native image references before injecting ordered RefMods.
- If a selected shot needs native reference video/audio, stop and report that the Sulphur3 preparer does not bind those inputs.
- Ensure the project copy binds the exact prompt, frame count, seed, checkpoint, and output node used by prompt review and provenance.
- Ensure the preferred marker changes recommendation/order only; the project still records and confirms the selected variant.
- Ensure resumed projects keep their recorded model/workflow; do not migrate approved project decisions.

---

### Task 1: Mark the preferred local H3 variant

**Files:**
- Modify: `lib/local_h3_variants.py`
- Modify: `skills/creative/video-model-selection.md`
- Modify: `skills/pipelines/cinematic/proposal-director.md`
- Modify: `skills/pipelines/cinematic/asset-director.md`
- Modify: `.gitignore` to ignore the plan execution workspace.

**Interfaces:**
- `build_local_h3_menu(...)` continues returning every discovered variant and adds a `preferred` boolean.
- `render_local_h3_menu(...)` labels the exact Sulphur3 checkpoint as preferred and sorts it first only when runnable.
- Stock API rows expose a unique checkpoint binding, `workflow_model`, and array-valued `workflow_model_stack` for the selected checkpoint. Cinematic execution passes those fields into `comfyui_video`; missing binding blocks the route.
- The exact checkpoint uses `10eros_singularity_base1.api.json` as its production workflow when that workflow exists; missing files remain visible as blockers.

- [ ] Add the exact-name preference, production workflow resolution, and selected-checkpoint binding/stack metadata without changing other variants' ordering.
- [ ] Update the menu documentation to explain that preferred is a recommendation; the user still selects and approves the variant.
- [ ] Update cinematic proposal/asset instructions to preserve and pass the exact API-workflow checkpoint binding and model-stack array.
- [ ] Review the discovery ordering, missing-checkpoint behavior, and emitted menu text from the diff without running tests.

### Task 2: Prepare project-local Sulphur3 workflows

**Files:**
- Create: `tools/_comfyui/prepare_sulphur3_workflow.mjs` (shared by short-drama and cinematic local H3 routes)
- Modify: `skills/pipelines/short-drama/scripts/prepare-singularity-workflow.mjs` to preserve its existing detailed stack object and add an array-valued stack for `comfyui_video` metadata.

**Interfaces:**
- `prepareSulphur3Workflow({ sourceWorkflowPath, projectRoot, projectId, aspectRatio, outputPrefix, variantRoute })` returns `workflow_variants.native_ref2va` and `workflow_variants.project_refmod`, each with project-local path, `workflow_format="api"`, output node, and bindings.
- `workflow_model_stack` is an array of `{role,name,...}` records accepted by `comfyui_video`, not a mapping object.
- The legacy helper keeps `workflow_model_stack` unchanged and adds `workflow_model_stack_entries` as the array the video tool consumes.
- Both cinematic and short-drama asset stages use the shared preparer for the preferred Sulphur3 route; video/audio reference inputs outside its still-image contract remain blocked.
- Bind prompt to H3 node `11.prompt`, aligned frame count to `11.length`, seed to the 10Eros random-noise node, and native location images to the graph's image loader chain.
- The native copy supports the H3 node's two location-reference slots; the RefMod copy must have no connected native image/video/audio references before RefMod injection.

- [ ] Validate the source is the expected 10Eros API graph with one H3 Ref2VA node, duration/frame formula, checkpoint loader, sampler/noise, VAEs, and MP4 output.
- [ ] Create atomic project-local native and RefMod copies, bind the requested checkpoint, and preserve the shared source graph byte-for-byte.
- [ ] Review both resulting graph transformations and all returned binding IDs statically; do not run the ComfyUI workflow.

### Task 3: Route short-drama through Sulphur3 by default

**Files:**
- Modify: `pipeline_defs/short-drama.yaml`
- Modify: `skills/pipelines/short-drama/executive-producer.md`
- Modify: `skills/pipelines/short-drama/proposal-director.md`
- Modify: `skills/pipelines/short-drama/assets-director.md`

**Interfaces:**
- Proposal metadata stores the exact preferred checkpoint and selected 10Eros API workflow.
- The assets stage calls `prepareSulphur3Workflow(...)` and passes the returned variant-specific workflow, bindings, checkpoint, output node, and model stack to `comfyui_video`.
- The assets stage dispatches to the existing Singularity V2 preparer only when that exact variant is explicitly selected or already recorded for a resumed project.
- General cinematic callers bind `workflow_model` through the selected row's `checkpoint_binding` and pass its `workflow_model_stack` array.

- [ ] Set Sulphur3 10Eros as the short-drama default while retaining the existing Singularity V2 route for explicitly selected/resumed projects.
- [ ] Keep explicit blockers, variant selection logging, prompt review, reference strategy gates, and asset approval.
- [ ] Document the 10Eros base API workflow and its stack; keep any shared-route fallback prohibited unless the user changes the model choice.
- [ ] Review all short-drama route references for stale Singularity-only assumptions and verify the patch does not alter unrelated local H3 routes.

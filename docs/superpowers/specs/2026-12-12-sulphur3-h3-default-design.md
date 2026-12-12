# Sulphur3 H3 Default Design

## Intent

Make `Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors` OpenMontage's preferred local H3 variant and use it as the short-drama pipeline's default local H3 route.

## Goals and constraints

- Put the exact installed checkpoint first and mark it preferred in the local H3 variant menu, while retaining per-project user approval.
- Replace the short-drama pipeline's fixed Singularity V2 checkpoint/workflow with the matching 10Eros API workflow.
- Preserve existing short-drama projects and explicitly selected Singularity V2 routes through the legacy preparer; only new/default selections move to Sulphur3.
- Preserve both approved conditioning modes: native scene references (`text_only`) and project RefMods (`identity_refmod`). Preserve prompt review, frame alignment, provenance, output-node validation, and human approval gates.
- The Sulphur3 preparer supports still-image native references and project RefMods; native reference video/audio inputs remain a blocker until their API bindings are implemented.
- Keep the Tela CLI preset and the face-refinement H3 model unchanged.

## Approaches

- Reorder/mark the model only: insufficient because short-drama still fixes the old route.
- Replace only the short-drama route: insufficient because other local H3 menus would not identify a preferred variant.
- Apply both changes: selected by the user. Use the production `10eros_singularity_base1.api.json` graph; adapt workflow preparation for its H3 conditioning node, sampler seed, output, and one/two native reference images, and create a RefMod-safe graph variant without native reference inputs.

## Implementation calls

- Identify the preferred variant by exact checkpoint filename, not by family rank, so other 10Eros checkpoints remain available.
- Continue listing all installed variants and require the existing project-level selection/approval contract.
- Preserve a project's already-approved H3 variant on resume; use Sulphur3 only for new/default short-drama selections. The old Singularity V2 adapter remains available when explicitly selected.
- Use `10eros_singularity_base1.api.json` rather than the matched quick-draw graph for the default route: it is the normal 0.7 MP workflow; the quick-draw graph is a 0.15 MP preview workflow.
- Bind the selected checkpoint to a unique `UNETLoader.unet_name` in stock API workflows and pass model-stack provenance as an array, so the workflow cannot silently load its example checkpoint.
- Use the shared project-local Sulphur3 preparer for the preferred route in both cinematic and short-drama asset stages.
- Keep the legacy Singularity V2 helper's detailed stack object for compatibility and add a separate array-valued stack field for the `comfyui_video` contract.
- Bind the Sulphur3 checkpoint into a project-local workflow copy; do not edit the shared ComfyUI source workflow.
- Use the workflow's native 24 fps and H3 `17k+5` frame alignment; keep output under the project's asset path.

## Risks and non-goals

- The shared workflow is machine-installed. If it is missing or incompatible, report the blocker and do not fall back to another model.
- This change does not download or modify model weights, alter the Tela install, or change enhancement routes.

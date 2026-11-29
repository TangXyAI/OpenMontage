# Proposal Director — Short Drama Pipeline

## Purpose

Present a reviewable production plan after story, characters, art and screenplay are approved, but before generating images or video.

## Inputs and Outputs

- Inputs: `brief`, `short_drama_outline`, `short_drama_characters`, `short_drama_art`, and `short_drama_script`.
- Outputs: a pending `proposal_packet` draft and cumulative `decision_log`; after approval, the completed proposal packet with all locked decisions.

## Process

1. Run OpenMontage provider preflight and present the capability menu. Read the manifest, `skills/creative/video-model-selection.md`, `.agents/skills/minimax-h3/SKILL.md`, and `.agents/skills/comfyui/SKILL.md`.
2. Present three distinct production treatments for the same approved story. Vary visual treatment, shot grammar, pacing, or reference strategy; do not rewrite the approved narrative.
3. Ask whether recurring leads should use an approved five-view identity RefMod or an explicitly approved `text_only` identity strategy. Recommend the five-view pack when identity continuity matters. Record the selection under `proposal_packet.metadata.character_reference_strategy`.
4. Inspect local H3 readiness with `lib.local_h3_variants`. Present the Singularity V2 Ref2VA variant ID, checkpoint, quantization, API workflow, output node, runnable state, and blockers. Do not replace it with HyperFlow, another H3 variant, or a hosted provider.
5. Read the selected API graph without running it. Present the full stack: checkpoint, text encoder, video/audio VAEs, PikaFlex Turbo LoRA name/strength, SelfLift upscaler, attention nodes, output format and frame rate. Keep the graph's stack intact unless the user approves a new decision.
6. Query the current ComfyUI service and hardware. Treat earlier hardware observations as historical. If the approved route or resource envelope is not ready, report the exact blocker and stop.
7. Present the output profile selected for the requested platform. Read valid choices from `lib.media_profiles.ALL_PROFILES`; show resolution, aspect ratio and fps. Require a profile whose aspect ratio matches the approved brief, and store `{profile_id, width, height, fps, aspect_ratio, fit}` under `proposal_packet.metadata.short_drama.output_profile`.
8. Inspect music, TTS, image tools, both composition runtimes and authoring modes. Present both Remotion and HyperFrames (`hyperframes`) when both are installed, plus FFmpeg when applicable; recommend one and state the tradeoffs. Keep `production_plan.render_runtime` unset while pending. After approval, append a `decision_log` item with `category="render_runtime_selection"`, a stable runtime subject, and every available option in `options_considered`; also record music, VO, profile and composition decisions.
9. Convert the chosen local H3 row with `variant_route()` and `variant_option()`. Append `record_selection()` to `decision_log` using `category="provider_selection"` and subject `Local H3 variant`. Persist the complete route and selected variant in proposal metadata.
10. Draft a schema-valid proposal with the treatments, selected plan, costs and approval gates. While pending, keep `proposal_packet.approval.status="pending"` and leave `production_plan.render_runtime` unset. Present the runtime shortlist, authoring mode and output profile, then request proposal approval and end the turn.
11. Only after explicit user approval, append the approved runtime/composition/profile decisions to the decision log, set `production_plan.render_runtime`, `renderer_family`, and `composition_mode`, update approval status, and checkpoint the proposal as completed. No images, video, TTS, or music are generated before approval.

## Approval Contents

The user sees the selected treatment, Singularity V2 variant and complete model stack, live workflow/server/hardware readiness, identity-reference choice and image count, output profile, image/shot counts, cost/resource assumptions, music plan, TTS path, both available composition runtimes, authoring mode, and per-stage plan.

## Review

Reject a proposal that hides a missing API workflow or LoRA, claims readiness when ComfyUI is stopped, treats checkpoint size as proof of VRAM fit, sets a runtime while approval is pending, chooses an output profile with the wrong aspect ratio, changes the story, omits music choices, or leaves provider/model/runtime/profile choices unlogged.
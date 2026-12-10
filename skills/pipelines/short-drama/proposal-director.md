# Proposal Director — Short Drama Pipeline

## Purpose

Present a reviewable production plan after story and screenplay are approved. Lock both reference visual styles and the character conditioning strategy, plus the selected character IDs for `identity_refmod`, so `visual_design` can generate only what the approved plan needs.

## Inputs and Outputs

- Inputs: `brief`, `short_drama_outline`, `short_drama_script`, `short_drama_shot_outline`, and the cumulative project `decision_log`.
- Outputs: a pending `proposal_packet` draft and cumulative `decision_log`; after approval, the completed proposal packet with all locked decisions.
- Required proposal metadata: `character_reference_style`, `scene_reference_style`, and `character_reference_strategy`; when the strategy is `identity_refmod`, also `character_reference_ids` (the selected `Cxx` IDs allocated by the outline). Do not redesign or renumber those IDs here.

## Process

1. Run OpenMontage provider preflight and present the capability menu. Read the manifest, `skills/creative/video-model-selection.md`, `.agents/skills/minimax-h3/SKILL.md`, and `.agents/skills/comfyui/SKILL.md`.
2. Present three distinct production treatments for the same approved story. Vary visual treatment, shot grammar, pacing, or reference strategy; do not rewrite the approved narrative.
3. Ask the user to choose `identity_refmod` or `text_only`. Record the approved strategy under `proposal_packet.metadata.character_reference_strategy`. For `identity_refmod`, list the exact characters that will receive identity conditioning in `proposal_packet.metadata.character_reference_ids`, selected from the stable `Cxx` IDs allocated by the outline. `visual_design` creates the bibles and packs for those IDs after approval; every selected character later needs a complete approved pack and an available `comfyui_refmod` route before H3. For `text_only`, the approved native scene reference is the sole H3 image input, even when approved character images exist.
4. Inspect local H3 readiness with `lib.local_h3_variants`. Present the Singularity V2 Ref2VA variant ID, checkpoint, quantization, API workflow, output node, runnable state, and blockers. Do not replace it with HyperFlow, another H3 variant, or a hosted provider.
5. Read the selected API graph without running it. Present the full stack: checkpoint, text encoder, video/audio VAEs, PikaFlex Turbo LoRA name/strength, SelfLift upscaler, attention nodes, output format and frame rate. Keep the graph's stack intact unless the user approves a new decision.
6. Query the current ComfyUI service and hardware. Treat earlier hardware observations as historical. If the approved route or resource envelope is not ready, report the exact blocker and stop.
7. Present the output profile selected for the requested platform. Read valid choices from `lib.media_profiles.ALL_PROFILES`; show resolution, aspect ratio and fps. Require a profile whose aspect ratio matches the approved brief, and store `{profile_id, width, height, fps, aspect_ratio, fit}` under `proposal_packet.metadata.short_drama.output_profile`.
8. Inspect music, TTS, image tools, both composition runtimes and authoring modes. Present both Remotion and HyperFrames (`hyperframes`) when both are installed, plus FFmpeg when applicable; recommend one and state the tradeoffs. Keep `production_plan.render_runtime` unset while pending. After approval, append a `decision_log` item with `category="render_runtime_selection"`, a stable runtime subject, and every available option in `options_considered`; also record music, VO, profile and composition decisions.
9. Convert the chosen local H3 row with `variant_route()` and `variant_option()`. Append `record_selection()` to `decision_log` using `category="provider_selection"` and subject `Local H3 variant`. Persist the complete route and selected variant in proposal metadata.
10. Apply the reference visual style rules below. Draft a schema-valid proposal with the treatments, selected plan, costs and approval gates. Keep both style objects, the selected character IDs when the strategy is `identity_refmod`, and the estimated design-image spend explicit. While pending, keep `proposal_packet.approval.status="pending"` and leave `production_plan.render_runtime` unset. Present the runtime shortlist, authoring mode and output profile, then request proposal approval and end the turn.
11. Only after explicit user approval and resolution of any style send-back, append the approved runtime/composition/profile decisions to the decision log. Record the approved conditioning mode with `record_reference_conditioning_selection()` using `project_refmod` for `identity_refmod` or `native_ref2va` for `text_only`. Set `production_plan.render_runtime`, `renderer_family`, and `composition_mode`, update approval status, and checkpoint the proposal as completed. All design images (character packs, scene anchors, views), H3 shots, TTS and music wait for proposal approval.

## Reference Visual Styles

- Both styles are proposal-owned: `Character reference visual style` maps to `proposal_packet.metadata.character_reference_style`, and `Scene reference visual style` maps to `proposal_packet.metadata.scene_reference_style`. Find the latest decision with category `style_selection` and the matching subject. If it exists, require `user_approved=true`. A pending revision keeps the proposal pending until the user approves the current selection. Copy the exact approved style object from its `style_details` into the matching proposal metadata field and present treatments compatible with both locked styles.
- If a style has not been approved yet, obtain style approval in the proposal. Append the same category and subject with `user_approved=true` and the selected object in `style_details`. Carry the exact approved style object into the proposal metadata. `visual_design` reads both styles from the approved proposal and must not invent replacements.
- If the user explicitly approves a style change after proposal approval, reopen the proposal and append a fresh `style_selection` decision with the same subject and the new `style_details`. Include the superseded option in `options_considered` with `rejected_because`. Record `stale` and `stale_reason` on affected provenance-bearing packs, anchors and views in `visual_design`. Preserve the old files and approvals in project history, send back to `visual_design` for revised image plans and new reviews, and keep the proposal pending. Resume proposal approval with the revised image evidence and the latest approved style object.

## Approval Contents

The user sees the selected treatment, Singularity V2 variant and complete model stack, live workflow/server/hardware readiness, identity-reference choice and, for `identity_refmod`, the selected character IDs, both reference visual styles, output profile, image/shot counts, cost/resource assumptions, music plan, TTS path, both available composition runtimes, authoring mode, and per-stage plan.

## Review

Reject a proposal that hides a missing API workflow or LoRA, claims readiness when ComfyUI is stopped, treats checkpoint size as proof of VRAM fit, sets a runtime while approval is pending, chooses an output profile with the wrong aspect ratio, changes the story, omits music choices, omits either reference style, or omits the selected character IDs for `identity_refmod`, or leaves provider/model/runtime/profile choices unlogged.

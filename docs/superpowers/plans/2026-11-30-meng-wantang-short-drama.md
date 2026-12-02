# 孟晚棠：霞飞路寿宴 Production Plan

> **For agentic workers:** Execute the short-drama pipeline stage by stage. Use each stage's director skill and checkpoint. Do not skip a human gate.

**Goal:** Produce one approximately 180-second, 9:16 Chinese short-drama episode from the approved Chapter 1 brief.

**Architecture:** Use the repository's `short-drama` pipeline from adaptation through compose. Each stage creates its canonical artifact and stops at its configured approval gate. Video uses the user's local MiniMax H3 Singularity V2 Ref2VA route; the image-source gap is resolved at `reference_assets` before staging.

**Tech Stack:** OpenMontage `short-drama` pipeline; local ComfyUI; MiniMax H3 Singularity V2 Ref2VA INT8; HyperFrames/FFmpeg composition, subject to proposal approval.

**Spec:** `projects/meng-wantang-short-drama-pilot/artifacts/production-design.md` and `projects/meng-wantang-short-drama-pilot/artifacts/brief.json`.

## Global Constraints

- One episode only; target duration 180 seconds; aspect ratio 9:16; language `zh-CN`.
- Preserve the approved narrative focus: Meng Wantang's banquet performance, Fu Hansheng's old-cloth probe, and the final “待核”/broken-seal hook.
- Use `minimax-h3-singularity-ref2va-v2-int8` locally. No automatic cloud, HyperFlow, or other-family substitution.
- The 34 GB checkpoint is larger than the local 16 GB VRAM. Workflow validation is not proof of a stable run; the approved sample must verify memory and timing before batch generation.
- OpenMontage image generation is currently 0/31 and no location plates were supplied. Stop at `reference_assets` until user-supplied location images are approved or the user explicitly approves an image-generation route.
- Do not generate images or video before proposal approval. Do not generate the remaining video batch before sample-shot approval.
- Each H3 cut requests 3–14 seconds; the aligned 24 fps clip must remain within the 15-second review limit.
- Keep all canonical artifacts, source media, snapshots, shots, and renders under `projects/meng-wantang-short-drama-pilot/`.

## Review Focus

1. Source fidelity: preserve who owns the jade bangle, the old-cloth facts, the private seal, the broken seal, and Fu's “待核” note; do not add unsupported connections.
2. Runtime and hook: the outline and screenplay fit approximately 180 seconds while keeping the source's central banquet probe and approved ending.
3. Visual continuity: all scenes have approved location images before staging; image hashes remain stable through storyboard and asset generation.
4. Local route integrity: exact workflow/checkpoint/LoRA stack, approved reference mode, current prompt review, and per-shot frame count match each submission.
5. Delivery inventory: one raw and one trimmed MP4 per storyboard cut, episode-isolated edit timeline, and one technically/visually/audio-reviewed master.

## Stage Plan

### Task 1: Adaptation outline

**Files:** `source/chapter-01.md`; create `artifacts/short_drama_outline.json`; checkpoint `adaptation`.

- [ ] Build one episode outline from the archived chapter. Preserve the user-approved banquet-crossfire focus and the “待核” end hook; assign character, scene, prop, beat, and suspense references.
- [ ] Review every beat against the source and the 180-second scope; checkpoint as `awaiting_human` for user review.

### Task 2: Character bible

**Files:** create `artifacts/short_drama_characters.json`; checkpoint `characters`.

- [ ] Define stable character IDs, source-grounded profiles, performance cues, and image/voice prompts for the outline's cast.
- [ ] Review character identity and source evidence; stop at the human gate.

### Task 3: Art bible

**Files:** create `artifacts/short_drama_art.json`; checkpoint `art`.

- [ ] Define recurring locations, narrative props, continuity anchors, and lighting states. Keep location prompts empty of people and scene props traceable to the outline.
- [ ] Review location and prop IDs against the outline and character bible; stop at the human gate.

### Task 4: Screenplay

**Files:** create `artifacts/short_drama_script.json`; checkpoint `drama_script`.

- [ ] Write structured scenes with alternating action and dialogue beats. Keep dialogue speakers valid, ground props/lighting/locations upstream, and fit the approved runtime.
- [ ] Review the cold open, dialogue, action, hook, and duration; stop at the human gate.

### Task 5: Production proposal

**Files:** create `artifacts/proposal_packet.json`; append `artifacts/decision_log.json`; checkpoint `proposal`.

- [ ] Present three visual treatments for the approved narrative; show the exact Singularity V2 route, full workflow/model stack, reference-conditioning strategy, output profile, music/voice plan, costs and resource risks.
- [ ] Present available composition runtimes and authoring mode. Remotion is unavailable; HyperFrames and FFmpeg are available. Do not generate media before proposal approval.

### Task 6: Reference assets

**Files:** create `artifacts/short_drama_reference_assets.json`; images under `assets/images/`; approved catalog records in `artifacts/narrative_assets.json`.

- [ ] Plan one location image per art scene and any approved character-reference pack. Use only user-supplied images or a separately approved image provider.
- [ ] Because image generation is currently unavailable, request the missing image source and stop here if none is available. Review and approve every image before registering it or entering staging.

### Task 7: Staging

**Files:** create `artifacts/short_drama_staging.json`; checkpoint `staging`.

- [ ] Hash-check each approved location image and assign opening positions that map to visible scene geometry. Record cast, posture, facing, and blocking.
- [ ] Validate image/path/hash matches and stop at the human gate.

### Task 8: Storyboard

**Files:** create `artifacts/short_drama_storyboard.json`; checkpoint `storyboard`.

- [ ] Assign every script beat once to ordered segments and cuts. Keep each generated clip within the local H3 limit; copy approved staging into each scene's first segment.
- [ ] Review timing, dialogue, references, H3 prompts, and coverage; stop at the human gate.

### Task 9: Video and audio assets

**Files:** create `artifacts/asset_manifest.json`; video under `assets/video/<episode-id>/raw/`; checkpoint `assets`.

- [ ] Re-check local route readiness and approved reference bindings. Produce one sample cut with a current H3 prompt review; no batch yet.
- [ ] Present the sample and actual resource behavior for approval. After approval, produce one raw MP4 per storyboard cut, with in-scene dialogue in H3 audio; use voiceover only if an approved TTS route becomes available. Music selection remains user-approved.

### Task 10: Edit

**Files:** create `artifacts/short_drama_edit_decisions.json`; trimmed shots under episode video folders; checkpoint `drama_edit`.

- [ ] Trim one delivered MP4 per cut, preserve every raw source, and create an episode-isolated ordered timeline.
- [ ] Validate shot IDs, paths, trim durations, runtime and profile against the approved storyboard and proposal.

### Task 11: Compose and review

**Files:** create `artifacts/short_drama_render_report.json` and `artifacts/final_review.json`; final master under `renders/`.

- [ ] Render one master for the episode using the approved runtime/profile. Verify duration, aspect ratio, frame rate, audio, and each episode's review frames.
- [ ] Inspect the actual master and record technical, visual, and audio findings. Deliver only after final review passes.

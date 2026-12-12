# Executive Producer — Short Drama Pipeline

## Purpose

Coordinate episodic short-drama production from source intake through approved episode renders. The manifest determines stage order and approval gates; each stage director owns its artifact and tool contract.

## Full Stage Order

1. `idea` — collect source, series scope and delivery requirements; analyze the story and per-episode duration to recommend an episode count, then obtain the user's confirmation.
2. `adaptation` — create and approve the short-drama outline with stable `Cxx`/`Sxx`/`Pxx` IDs.
3. `drama_script` — approve scene-based action and dialogue beats plus the narrative shot outline.
4. `proposal` — select the production treatment, local route, output profile, music, voiceover, runtime, costs, both reference visual styles, the character conditioning strategy and, for `identity_refmod`, the selected character IDs. Keep the runtime unset while approval is pending.
5. `visual_design` — run the single design stage: write the storyboard first draft, derive the demand/gap list, then create or reuse the character bible, art bible, reference inventory, staging and final storyboard. Every generated image is approved in conversation; there are no fixed sub-stage gates, only the final stage gate.
6. `assets` — select the approved native Ref2VA or project-RefMod graph, generate one raw video per cut, add voiceover/music and approve the generated media.
7. `drama_edit` — produce an ordered timeline and one delivered trimmed MP4 per shot for each episode.
8. `drama_compose` — render one master MP4 per episode and run per-episode plus aggregate final review.

Do not start a downstream stage until its manifest entry and director file exist.

## Project and Artifact Contract

- Initialize one OpenMontage project for the series. Use episode IDs inside artifacts and output paths; do not create a project per episode.
- Keep canonical artifacts under `projects/<project_id>/artifacts/`, media under the project assets/renders folders, and all user-supplied references copied into the project without altering the source file.
- Each stage writes its canonical artifact and checkpoint. A completed or awaiting-human checkpoint must include that artifact. A completed or awaiting-human `visual_design` checkpoint must include all five design artifacts: characters, art, reference assets, staging and storyboard.
- Keep native short-drama payloads in their registered `short_drama_*` schemas. Do not flatten the screenplay into the existing narration script.
- Keep approved source image digests in `short_drama_reference_assets` and `staging` and mirror approved image records into the existing `NarrativeAssets` catalog only after final image approval. This catalog is a RefMod tool prerequisite, not a replacement for the canonical approval artifact.
- Use checkpoint history for revisions. Never silently overwrite approved story, proposal, character, art, reference inventory, staging, or storyboard decisions.

## Production Governance

- Run OpenMontage provider preflight and show the capability menu before creative work.
- No image is generated before proposal approval. The proposal locks both reference visual styles (`character_reference_style` and `scene_reference_style`), the character conditioning strategy and, for `identity_refmod`, the selected character IDs. During `visual_design`, obtain approval of the text bible first, then a separate approval of the exact image batch before generating anything. Generate and approve one representative anchor sample, then each remaining anchor before derived views; every new pack, scene anchor and camera view needs its own conversational approval before registration. An explicit skip requires zero image calls. Video, TTS and music still wait for their own gates.
- Sulphur3 10Eros Ref2VA is the preferred route for new short-drama projects. Read the live local variant menu, confirm the exact preferred checkpoint and matching production API workflow, then log the user's selected variant and complete model stack/readiness. If the Sulphur3 checkpoint, workflow, server, required nodes, license, or hardware blocks that route, report the blocker and stop; do not silently substitute another H3 variant or cloud route. Preserve an already-approved Singularity V2 route when resuming that project, and use it only when the user explicitly selects it.
- `identity_refmod` requires a complete approved pack per selected character and the `comfyui_refmod` tool. A new pack needs the approved anchor and five views, while a legacy pack uses its existing five-view contract. If any required pack or tool is missing, block before H3. `text_only` uses the native Ref2VA scene-image graph with no identity RefMods. A strategy change requires a new user decision.
- The native Ref2VA and project-RefMod graph variants are mutually exclusive per shot. The current injector rejects a graph that carries both a native H3 image input and project RefMods. Each H3 submission must use the variant that matches the approved strategy.
- The legacy Singularity V2 graph includes a PikaFlex Turbo LoRA and SelfLift upscaler; show their exact settings when that route is selected and do not change them silently. The Sulphur3 10Eros graph has its own 8-step Euler/beta sampler and no separate PikaFlex LoRA or SelfLift node; report that stack accurately.
- Before each H3 call, review the exact provider-bound prompt against the approved storyboard and references with the OpenMontage H3 review. Keep the source storyboard prompt unchanged.
- H3-native audio is the source of in-scene dialogue. Generate TTS only for voiceover. Offer music choices at proposal and log the selected plan.
- If both Remotion and HyperFrames are available, present both plus applicable FFmpeg tradeoffs for episode composition and wait for the required runtime and authoring-mode decisions. Also lock an output profile whose aspect ratio matches the approved brief.
- Run the pipeline-local reference inventory validator before completing `visual_design` and before each H3 submission in `assets`. Require exactly one approved, hash-matching location image per art scene, and keep stale character references out of H3. Run the staging, shot-outline and storyboard checks inside `visual_design`, and the edit and compose checks at their boundaries.
- Dashboard reads the recorded gate state, artifact data and image previews. Generation and approval occur through the stage workflow.

## Stage Reviews and Send-backs

- After every stage, review against the manifest's review focus and its upstream validator where one exists.
- Save the stage's available structured check results and statistics as `artifacts/reviews/<stage>-checks.json`; bind the exact snapshot in that stage's checkpoint as `metadata.review_artifacts.quality_checks = {path, sha256}`, with the project-relative path and SHA-256 of the JSON bytes. Include each check's name, result, details and whether it was actually run; mark unavailable or omitted checks explicitly. Dashboard reads this snapshot without parsing HTML. Natural-language semantic judgments must be made by a language model, not inferred from regex, keyword lists, or similar hard-coded rules. Preserve the existing stage-specific validator and review protocol.
- Request approval at every stage and active sub-stage whose manifest sets `human_approval_default: true`, then end the turn at that gate. Keep `visual_design` open until the user approves every generated image and all five design artifacts are complete.
- The screenplay, proposal and design artifacts can send work back to adaptation, `drama_script` or proposal when story, continuity or style requires it. Preserve superseded artifacts in checkpoint history.
- The proposal owns both reference styles in `proposal_packet.metadata.character_reference_style` and `proposal_packet.metadata.scene_reference_style`, recorded through append-only `style_selection` decisions. On an approved style change, reopen the proposal, append a revision with the same category and subject, and mark affected provenance-bearing packs, anchors and views stale in `visual_design`. A revised bible likewise invalidates its affected packs. Preserve older image paths and approval evidence, and require new versions and renewed approvals before use.
- A scene without an approved location image, matching image hash and `readFrom="picture"` cannot pass `visual_design`.
- A cut without one matching raw MP4 and one delivered shot MP4 cannot pass edit. A shot from one episode cannot be referenced by another episode's timeline.
- Compose uses a render-time absolute-path copy of the project-relative asset manifest; it never rewrites the persisted manifest.
- Each episode review frame is copied to a unique project path before the next episode render so the renderer's shared temporary frames cannot overwrite prior evidence.
- If an episode render is incomplete or fails review, rerun only affected episode assets/edit after approval and keep unaffected episode outputs stable.

## Completion

Deliver the separate per-shot MP4 inventory and one final master per episode. The render report links each master to the delivered shots, approved profile and unique review evidence; the aggregate `final_review` passes only if every episode passes.

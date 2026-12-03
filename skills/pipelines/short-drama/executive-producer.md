# Executive Producer — Short Drama Pipeline

## Purpose

Coordinate episodic short-drama production from source intake through approved episode renders. The manifest determines stage order and approval gates; each stage director owns its artifact and tool contract.

## Full Stage Order

1. `idea` — collect source, series scope and delivery requirements; analyze the story and per-episode duration to recommend an episode count, then obtain the user's confirmation.
2. `adaptation` — create and approve the short-drama outline.
3. `characters` — approve the text-only character bible and prompts.
4. `art` — approve locations and narrative-prop bibles and prompts.
5. `drama_script` — approve scene-based action and dialogue beats.
6. `proposal` — select the production treatment, local route, output profile, music, voiceover, runtime and costs. Keep the runtime unset while approval is pending.
7. `reference_assets` — generate or approve project-scoped location sheets and optional character reference images, then register approved paths with `NarrativeAssets`.
8. `staging` — hash-check approved scene images and use them to plan opening positions.
9. `storyboard` — assign beats to segments and cuts; copy approved opening blocking into each scene's first segment.
10. `assets` — select the approved native Ref2VA or project-RefMod graph, generate one raw video per cut, add voiceover/music and approve the generated media.
11. `drama_edit` — produce an ordered timeline and one delivered trimmed MP4 per shot for each episode.
12. `drama_compose` — render one master MP4 per episode and run per-episode plus aggregate final review.

Do not start a downstream stage until its manifest entry and director file exist.

## Project and Artifact Contract

- Initialize one OpenMontage project for the series. Use episode IDs inside artifacts and output paths; do not create a project per episode.
- Keep canonical artifacts under `projects/<project_id>/artifacts/`, media under the project assets/renders folders, and all user-supplied references copied into the project without altering the source file.
- Each stage writes its canonical artifact and checkpoint. A completed or awaiting-human checkpoint must include that artifact.
- Keep native short-drama payloads in their registered `short_drama_*` schemas. Do not flatten the screenplay into the existing narration script.
- Keep approved source image digests in `short_drama_reference_assets` and `staging` and mirror approved image records into the existing `NarrativeAssets` catalog only after final image approval. This catalog is a RefMod tool prerequisite, not a replacement for the canonical approval artifact.
- Use checkpoint history for revisions. Never silently overwrite approved story, character, art, staging, or storyboard decisions.

## Production Governance

- Run OpenMontage provider preflight and show the capability menu before creative work.
- No image or video generation before proposal approval. Keep the reference-image batch gate before staging and the video sample/batch gates in assets.
- Singularity V2 Ref2VA is the first route. Read the live local variant menu, log the selected variant, complete checkpoint/workflow/LoRA stack and readiness. If the ComfyUI server, API graph, required nodes, license or hardware readiness blocks that route, report the blocker and stop. Never route to HyperFlow, another H3 variant, or cloud without a new user choice.
- `identity_refmod` requires an approved complete five-view character pack and the `comfyui_refmod` tool. If either is missing, block before H3 generation. `text_only` is a separate user-approved strategy that uses the native Ref2VA scene-image graph and no identity RefMods. Never change strategies silently.
- The native Ref2VA and project-RefMod graph variants are mutually exclusive per shot. The current injector rejects a graph that carries both a native H3 image input and project RefMods. Each H3 submission must use the variant that matches the approved strategy.
- The installed Singularity graph includes a PikaFlex Turbo LoRA. Show its exact name and strength in the proposal. Do not change or remove it silently.
- Before each H3 call, review the exact provider-bound prompt against the approved storyboard and references with the OpenMontage H3 review. Keep the source storyboard prompt unchanged.
- H3-native audio is the source of in-scene dialogue. Generate TTS only for voiceover. Offer music choices at proposal and log the selected plan.
- If both Remotion and HyperFrames are available, present both plus applicable FFmpeg tradeoffs for episode composition and wait for the required runtime and authoring-mode decisions. Also lock an output profile whose aspect ratio matches the approved brief.
- `assets`, `staging`, `drama_edit` and `drama_compose` run the pipeline-local deterministic artifact validator at their boundaries. It checks current image digests, shot inventory/path mapping, episode isolation, and final render report consistency.

## Stage Reviews and Send-backs

- After every stage, review against the manifest's review focus and its upstream validator where one exists.
- Save the stage's available structured check results and statistics as `artifacts/reviews/<stage>-checks.json`; bind the exact snapshot in that stage's checkpoint as `metadata.review_artifacts.quality_checks = {path, sha256}`, with the project-relative path and SHA-256 of the JSON bytes. Include each check's name, result, details and whether it was actually run; mark unavailable or omitted checks explicitly. Dashboard reads this snapshot without parsing HTML. Natural-language semantic judgments must be made by a language model, not inferred from regex, keyword lists, or similar hard-coded rules. Preserve the existing stage-specific validator and review protocol.
- Request approval at every stage whose manifest sets `human_approval_default: true`, then end the turn at that gate.
- Characters, art and screenplay can send work back to adaptation or to one another when story/continuity requires it. Preserve superseded artifacts in checkpoint history.
- A scene without an approved location image, matching image hash and `readFrom="picture"` cannot pass staging.
- A cut without one matching raw MP4 and one delivered shot MP4 cannot pass edit. A shot from one episode cannot be referenced by another episode's timeline.
- Compose uses a render-time absolute-path copy of the project-relative asset manifest; it never rewrites the persisted manifest.
- Each episode review frame is copied to a unique project path before the next episode render so the renderer's shared temporary frames cannot overwrite prior evidence.
- If an episode render is incomplete or fails review, rerun only affected episode assets/edit after approval and keep unaffected episode outputs stable.

## Completion

Deliver the separate per-shot MP4 inventory and one final master per episode. The render report links each master to the delivered shots, approved profile and unique review evidence; the aggregate `final_review` passes only if every episode passes.

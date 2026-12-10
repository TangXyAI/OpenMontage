---
name: minimax-h3-prompt-review
description: "Use before every MiniMax H3 video submission to review prompt structure, references, dialogue/audio placement, timeline, camera, action states, visible-text policy, and contradictions."
---

# MiniMax H3 Prompt Review

Every H3 video prompt must be reviewed against the source brief, shot spec, exact loaded references, operation, and requested duration before generation. The tool gate requires a review report whose SHA-256 matches the exact prompt string submitted.

## Review sequence

1. Identify the exact supported H3 operation: T2VA, I2VA, FL2VA, or Ref2VA. L2VA is not currently executable through OpenMontage's H3 adapters.
2. Run `lib.h3_prompt_review.static_prompt_findings(prompt, operation, expected_reference_labels, duration_seconds=..., shot_policy=...)` and fix every returned issue. The check enforces the operation's field order, exact first/last-frame alignment sentence and placement, `[Shot 1]` opening, sequential shot numbers and cut-time syntax, duration bounds, dialogue field/tag placement, speaker ID/language tag, quoted CJK screen text, reference labels and unresolved placeholders. Do not rewrite only after constructing the review record; the report is bound to exact prompt bytes.
3. Compare references with the shot's physical geography. For every `<Picture N>`, `<Video N>`, or `<Audio N>`, state its role and verify that the source images do not describe conflicting spaces, wardrobes, times, or prop states. If a reference image is a contact sheet, identify the exact panel used. For native ComfyUI R2V, verify that motion videos are prepared at 24 fps, image/video/audio labels follow loader order, linked video audio is mapped separately, and audio references guide timbre or sound rather than inventing dialogue. For the native short-drama image route, verify the anchor is bound at `reference_images.location` and the shot's camera view at `reference_images.location_view`; when the view is the anchor, both keys carry the same approved anchor. For project RefMods, use the actual `prompt_labels` returned by `catalog.refmods_for_shot()` in loader order — anchor Mod, view Mod, then character Mods.
4. Review the prompt semantics against the shot spec:
   - subject identity and wardrobe are anchored to the approved asset;
   - scene geometry and camera viewpoint agree with the location map and all references;
   - `scene_view_binding`: when a short-drama cut binds two location images, the prompt names both roles with the pattern `The establishing view is <Picture 1>; the shot's camera view is <Picture 2> (the approved reverse 180-degree view).` Reference labels stay ordered anchor, view, then character labels (`<Picture 1>` anchor, `<Picture 2>` view, `<Picture 3>` and later characters) and match the labels the generation call actually binds — native mode through `reference_images.location` and `reference_images.location_view`, project RefMods through the anchor Mod, then view Mod, then character Mods. When the view is the anchor, the prompt names only one location role and states that the second slot duplicates the anchor (native mode binds the same anchor to both keys; RefMod mode links one location Mod). The prompt describes only walls, doors, furniture and props visible in those views and does not import space, openings or props from another camera position. The evidence matches the cut's `locationViewId`, the approved scene geometry and the approved reference hashes. Use `not_applicable` only for a non-short-drama H3 pipeline, with the reason stated;
   - action has an observable start, sequence, and end state;
   - `framing_and_camera`: camera movement is mechanically possible; when meaningful, specify motion type, amplitude and speed in natural prose. The prompt also states the light's direction, quality, colour temperature and lit surfaces, consistent with the approved scene lighting or the cut's declared lighting override; when `cut.sizeDetail` is present, the framing wording expresses it;
   - `background_dynamics`: the prompt names continuous, visible background motion from the approved scene, consistent with adjacent segments in the same scene; a deliberate change is stated. `not_applicable` only for a genuinely static detail shot with a stated reason;
   - `camera_action_sync`: every moving camera is triggered by an in-frame action, uses exactly one movement, and states its settle point; `not_applicable` only when the shot has no camera movement;
   - every speaker keeps a stable `(S1)` ID across shots; the ID, action and delivery stay outside `<d>`, while the tag contains the language and exact user-provided words and punctuation;
   - voiceover uses `says in an off-screen voiceover` and confirms closed lips; dialogue continuing over a cut uses `<scenetrans>`, while truncated speech uses `<cutoff>`;
   - `dialogue_and_audio`: dialogue, singing and diegetic music stay in the shot description; `overall_soundscape` holds ambient, physical and non-verbal sounds, while `non_diegetic_music` holds audience-only score; the ambient bed stays continuous across cuts in the same scene and `overall_soundscape` carries the approved scene `soundBaseline`, with any deliberate change stated;
   - every visible sign, label, subtitle or other writing is quoted with English double quotes and preserves the original text and punctuation; dialogue and lyrics use their original language only inside `<d>`;
   - Ref2VA `retention_analysis` contains each defined subject/source with the exact official visual or audio retention marker; audio copy is distinct from an audio reference;
   - do not use negative prompt lists to name unwanted content. For caption-free dialogue visuals, do not rely on `no subtitles`; prefer a dialogue-free visual prompt plus separately reviewed audio, then inspect a pilot;
   - shot cuts use sequential `[Shot N]` headers, no timestamp on `[Shot 1]`, and strictly increasing `At MM:SS.mmm, the camera cuts to...` times; confirm every cut time is inside the requested duration;
   - for ComfyUI H3, confirm `length` is interpreted as frames at 24 fps and aligns to the workflow's `17k+5` requirement; keep each generation segment within 15 seconds;
   - for a short-drama cut, set `shot_policy="single_shot"` and verify there is exactly one `[Shot 1]` in the submitted prompt;
   - `overall_soundscape` is one paragraph of 1–4 English sentences for ambience, physical sound and non-verbal human sound; `N/A` means complete silence. `non_diegetic_music` is 1–3 English sentences for audience-only score, or `N/A` when there is no score;
   - no instruction conflicts with an approved reference, prop state, duration, one-take requirement, or no-cut instruction.
5. Record one evidence sentence for each key in `REQUIRED_CHECKS`. Use `not_applicable` only with a reason. Any unresolved critical issue or unresolved suggestion means `status: revise`; do not call the generator.
6. Build the report with `build_h3_prompt_review()`, `reference_context_sha256(inputs)`, `generation_context_sha256(inputs)`, the resolved `duration_seconds`, and `shot_policy`. Pass that report as `h3_prompt_review` to the generation tool. The tool recomputes prompt, reference and generation-context hashes and structural checks; changing the prompt, reference, frame count, duration, frame rate, frame geometry or shot policy invalidates the report. ComfyUI also verifies that the bound workflow uses the reviewed prompt and frame count.
   For custom ComfyUI workflows, bind the final prompt to an H3 prompt input. Immediately before generation, OpenMontage confirms the post-binding workflow contains that exact reviewed prompt on a MiniMax/Hailuo/H3 node; a stale hard-coded workflow prompt is rejected.
7. After generation, inspect first, quarter, middle, three-quarter, and final frames and play the complete video with audio. Record findings against the exact output path before selecting a take.

Example report creation after completing the semantic review:

```python
from lib.h3_prompt_review import (
    REQUIRED_CHECKS,
    build_h3_prompt_review,
    effective_duration_seconds,
    generation_context_sha256,
    reference_context_sha256,
)

checks = {
    name: {"status": "pass", "evidence": "Specific evidence from the shot spec and prompt."}
    for name in REQUIRED_CHECKS
}
review = build_h3_prompt_review(
    prompt,
    operation,
    checks,
    reference_labels=expected_reference_labels,
    reference_context_hash=reference_context_sha256(inputs),
    generation_context_hash=generation_context_sha256(inputs),
    duration_seconds=effective_duration_seconds(inputs),
    shot_policy=inputs.get("shot_policy", "multi_shot"),
)
if review["status"] != "pass":
    raise ValueError(review["static_findings"])
inputs["h3_prompt_review"] = review
```

The helper does not invent semantic evidence; replace the placeholder evidence with concrete observations before generation.

## Report contents

`h3_prompt_review` carries `version`, `status`, `operation`, `prompt_sha256`, ordered `reference_labels`, `reference_context_sha256`, `generation_context_sha256`, `duration_seconds`, `shot_policy`, `reviewer`, `static_findings`, `checks`, and `findings`. The fingerprints bind the review to source images/RefMods and the exact timing/frame geometry. The required semantic check keys are:

`mode_and_duration`, `subject_and_identity`, `references_and_labels`, `scene_geometry`, `scene_view_binding`, `action_and_state`, `framing_and_camera`, `background_dynamics`, `camera_action_sync`, `dialogue_and_audio`, `visible_text_and_overlays`, `constraints_and_contradictions`.

## Project evidence and prevention rules

- A “no subtitles” phrase did not prevent visible Chinese captions on project H3 clips that also included spoken lines. ComfyUI's H3 guide also warns that negative lists can introduce the unwanted concept. For caption-free visuals, keep the visual prompt dialogue-free, add separately reviewed audio after visual approval, and inspect a pilot before batching.
- Multiple Mods that describe incompatible views can be fused into a physically inconsistent scene. Use one approved composition anchor for a complex establishing view or separate the viewpoints into cuts.
- A prop-only reference does not establish an interaction state. For hand/prop inserts, reference the handwear and prop together and state the exact start/end states.
- Repeating “no jewelry” in text did not prevent an unapproved bracelet in one character close-up. Keep unnecessary wrists out of frame and inspect all sampled frames.

## References

- [ComfyUI MiniMax H3 Prompt Guide](https://docs.comfy.org/zh/tutorials/video/minimax/minimax-h3-prompt-guide) — ComfyUI-specific timing, dialogue, screen-text, audio, and R2V workflow practices.
- [MiniMax H3 Base Prompt Guide](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md) — upstream T2VA/I2VA/FL2VA prompt format and shared shot, camera, dialogue, and audio conventions.
- [MiniMax H3 Full-Reference Guide](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md) — upstream Ref2VA fields, label definitions, and retention analysis.

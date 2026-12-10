---
name: minimax-h3-prompt-authoring
description: "Load before drafting any MiniMax H3 prompt; supplies the generation-time rules that shape the first draft before the independent review gate."
---

# MiniMax H3 Prompt Authoring Rules

Load this skill **before writing or revising** an H3 prompt. Treat the directive below as instructions to the prompt-writing agent, not as text to paste into the video's final prompt. The final H3 prompt should contain only the scene, shot, dialogue, sound, reference and alignment content required by its operation. For lens, framing, composition, lighting and camera vocabulary, use `creative/shot-camera-vocabulary.md` as the offline lookup; it also marks which style terms belong only to the art/style layer.

## Drafting Directive

> Write a production-ready MiniMax H3 prompt from the approved shot specification. First identify the operation and exact generation duration. Follow the matching H3 mode structure. Use English for descriptive prose. Keep references, shot timing, camera, performance, dialogue and sound internally consistent. Preserve user dialogue and visible text verbatim. Do not invent story facts or append a negative-prompt list. Before returning the prompt, check every rule below and revise the draft until it complies.

## Rules to Apply While Drafting

### Prompt structure and timeline

- T2VA starts directly with `integrated_multimodal_description`, `overall_soundscape`, and `non_diegetic_music` in that order.
- I2VA starts with this exact first line, then a blank line, then the same three fields:
  `For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.`
- FL2VA starts with this exact alignment sentence, substituting the actual final shot number and effective duration to two decimals, then a blank line and the same three fields:
  `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot N) aligns with the S.SS-second mark of the target video.`
- Ref2VA uses exactly these six fields in order: `subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`.
- OpenMontage currently supports T2VA, I2VA, FL2VA and Ref2VA through its H3 generation adapters. L2VA exists in the upstream writing guide but is not an executable OpenMontage H3 operation; do not relabel an L2VA request as another mode.
- `[Shot 1]` starts the shot description without a cut timestamp. Number later shots sequentially and start each later shot with an increasing cut time in the form `At MM:SS.mmm, the camera cuts to...`. Keep all cuts within the generation duration.
- Keep one shot when only the framing or a small angle changes; express that change through camera motion. Add a cut only when it brings a meaningful change in subject, space, state, viewpoint, or time.

### Visual direction and movement

- Establish the overall scene, initial composition, subjects, wardrobe, environment, lighting and important props before the action develops.
- Open every shot with the segment's continuous background motion (`ambientMotion`) in present continuous tense before the action develops; only describe elements present in the approved scene.
- For a non-static camera, state that the single camera movement is triggered by an in-frame action (`cameraTrigger`), name exactly one movement, and state where it settles; never stack movements.
- Describe observable action in a clear sequence with a start state, movement and end state.
- Use physically possible camera directions. When meaningful, specify movement type, amplitude and speed in natural prose; distinguish camera rotation from camera translation.
- Tie every reference label to its intended role in the scene. Do not combine incompatible views, locations, wardrobes, times or prop states without explaining the transition.
- For a short-drama cut that binds two location images, name both roles with this exact sentence pattern: `The establishing view is <Picture 1>; the shot's camera view is <Picture 2> (the approved reverse 180-degree view).` The first label is the approved establishing anchor; the second is the cut's approved camera view. Keep the label order anchor, view, then character labels (`<Picture 1>` anchor, `<Picture 2>` view, `<Picture 3>` and later characters), matching the generation call's ordered bindings. Native mode binds the anchor through `reference_images.location` and the view through `reference_images.location_view`. Project RefMods link the anchor Mod, then the view Mod, then the character Mods.
- When the cut binds a single location image because the view is the anchor, name only that one location role in the prompt and state that the second slot duplicates the anchor; do not describe a second viewpoint. Native mode still binds the same approved anchor to both `reference_images.location` and `reference_images.location_view`. Project RefMod mode links one location Mod.
- Describe only walls, doors, furniture and props visible in the bound view or views. Do not import space, openings or props from another camera position; when the cut needs an adjacent space, bind an approved connection view (with its `secondary_inputs`) instead of describing unseen space.
- When `cut.sizeDetail` is present, express it in the framing wording (for example medium close-up) and keep it consistent with `size`.
- State the light's direction, quality and lit surfaces, matching the approved scene lighting or the cut's declared lighting override.
- Across cuts in the same scene, keep the background motion and ambient sound anchored to the approved scene baselines; a deliberate change is stated, not implied.

### Dialogue, screen text and sound

- Keep speaker identity, stable ID such as `(S1)`, action and delivery outside `<d>`. Put only a language tag and the exact spoken or sung words inside `<d>`. Preserve original wording and punctuation.
- Use stable speaker IDs across shots. For off-screen voiceover, use `says in an off-screen voiceover` and state that the visible character's lips remain closed. Use `<scenetrans>` for speech continuing across a cut and `<cutoff>` for speech truncated at the clip end.
- Put every visible sign, label, subtitle, banner or other writing in English double quotes and preserve its original language and punctuation.
- Put dialogue, singing and diegetic music in the shot description. `overall_soundscape` summarizes ambience, physical sounds and non-verbal human sounds; use `N/A` only for complete silence. `non_diegetic_music` describes audience-only score or uses `N/A` when there is no score.
- Carry the approved scene `soundBaseline` into `overall_soundscape`, translated into English; state any deliberate change instead of implying it.
- Describe desired visuals positively. Do not name unwanted objects or text in a negative list. A phrase such as `no subtitles` is not a reliable way to prevent burned-in captions; for caption-free visuals, draft a dialogue-free visual prompt and plan separately reviewed audio.

### References and ComfyUI local H3

- In Ref2VA, define reference labels consistently across the six sections and describe where each reference takes effect. `retention_analysis` must use the official visual markers `fully_preserved`, `partially_preserved`, `attribute_transfer`, or `weak_reference`; use `fully_copy`, `partially_copy`, `reference`, or `weak_reference` for audio. Include each retained subject or source in the analysis and distinguish a reusable `<Subject N>` from a concrete `<Picture N>` frame/composition anchor.
- For native ComfyUI R2V, verify loader order and label mapping. Prepare motion-reference video at 24 fps; map linked video audio separately when it should condition sound. Treat audio references as timbre or sound guidance, not dialogue text.
- For local ComfyUI H3, interpret `length` as frames at 24 fps and use the workflow's `17k+5` frame alignment. Keep each generated segment at or below 15 seconds and keep every cut point inside the clip.
- For the short-drama pipeline, each storyboard cut is one MP4 and therefore one H3 shot. Pass `shot_policy="single_shot"`; the final prompt contains exactly one `[Shot 1]` and no later `[Shot N]` headers. Preserve the approved storyboard cut as the source of the derived prompt.
- Match frame dimensions and reference-image aspect ratio to the selected workflow. Avoid changing duration, aspect ratio, or reference roles after the prompt is drafted without revising and rechecking the prompt.

## Handoff

Return the exact final prompt, operation, requested duration/frame count, ordered reference labels, and any known ambiguity. Then run the separate `minimax-h3-prompt-review` skill. A compliant draft is not yet approved for generation; it must pass the independent review and tool gate.

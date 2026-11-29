---
name: minimax-h3-prompt-authoring
description: "Load before drafting any MiniMax H3 prompt; supplies the generation-time rules that shape the first draft before the independent review gate."
---

# MiniMax H3 Prompt Authoring Rules

Load this skill **before writing or revising** an H3 prompt. Treat the directive below as instructions to the prompt-writing agent, not as text to paste into the video's final prompt. The final H3 prompt should contain only the scene, shot, dialogue, sound, reference and alignment content required by its operation.

## Drafting Directive

> Write a production-ready MiniMax H3 prompt from the approved shot specification. First identify the operation and exact generation duration. Follow the matching H3 mode structure. Use English for descriptive prose. Keep references, shot timing, camera, performance, dialogue and sound internally consistent. Preserve user dialogue and visible text verbatim. Do not invent story facts or append a negative-prompt list. Before returning the prompt, check every rule below and revise the draft until it complies.

## Rules to Apply While Drafting

### Prompt structure and timeline

- T2VA starts directly with `integrated_multimodal_description`, `overall_soundscape`, and `non_diegetic_music` in that order.
- I2VA starts with the required first-frame alignment sentence, then a blank line, then the same three fields.
- FL2VA starts with the required first-and-last-frame alignment sentence, then a blank line, then the same three fields.
- Ref2VA uses exactly these six fields in order: `subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`.
- `[Shot 1]` starts the shot description without a cut timestamp. Number later shots sequentially and start each later shot with an increasing cut time in the form `At MM:SS.mmm, the camera cuts to...`. Keep all cuts within the generation duration.
- Keep one shot when only the framing or a small angle changes; express that change through camera motion. Add a cut only when it brings a meaningful change in subject, space, state, viewpoint, or time.

### Visual direction and movement

- Establish the overall scene, initial composition, subjects, wardrobe, environment, lighting and important props before the action develops.
- Describe observable action in a clear sequence with a start state, movement and end state.
- Use physically possible camera directions. When meaningful, specify movement type, amplitude and speed in natural prose; distinguish camera rotation from camera translation.
- Tie every reference label to its intended role in the scene. Do not combine incompatible views, locations, wardrobes, times or prop states without explaining the transition.

### Dialogue, screen text and sound

- Keep speaker identity, stable ID such as `(S1)`, action and delivery outside `<d>`. Put only a language tag and the exact spoken or sung words inside `<d>`. Preserve original wording and punctuation.
- Use stable speaker IDs across shots. For off-screen voiceover, use `says in an off-screen voiceover` and state that the visible character's lips remain closed. Use `<scenetrans>` for speech continuing across a cut and `<cutoff>` for speech truncated at the clip end.
- Put every visible sign, label, subtitle, banner or other writing in English double quotes and preserve its original language and punctuation.
- Put dialogue, singing and diegetic music in the shot description. `overall_soundscape` summarizes ambience, physical sounds and non-verbal human sounds; use `N/A` only for complete silence. `non_diegetic_music` describes audience-only score or uses `N/A` when there is no score.
- Describe desired visuals positively. Do not name unwanted objects or text in a negative list. A phrase such as `no subtitles` is not a reliable way to prevent burned-in captions; for caption-free visuals, draft a dialogue-free visual prompt and plan separately reviewed audio.

### References and ComfyUI local H3

- In Ref2VA, define reference labels consistently across the six sections and describe where each reference takes effect. For each audio reference, state whether its sound is copied, partially copied, or used as a reference.
- For native ComfyUI R2V, verify loader order and label mapping. Prepare motion-reference video at 24 fps; map linked video audio separately when it should condition sound. Treat audio references as timbre or sound guidance, not dialogue text.
- For local ComfyUI H3, interpret `length` as frames at 24 fps and use the workflow's `17k+5` frame alignment. Keep each generated segment at or below 15 seconds and keep every cut point inside the clip.
- Match frame dimensions and reference-image aspect ratio to the selected workflow. Avoid changing duration, aspect ratio, or reference roles after the prompt is drafted without revising and rechecking the prompt.

## Handoff

Return the exact final prompt, operation, requested duration/frame count, ordered reference labels, and any known ambiguity. Then run the separate `minimax-h3-prompt-review` skill. A compliant draft is not yet approved for generation; it must pass the independent review and tool gate.

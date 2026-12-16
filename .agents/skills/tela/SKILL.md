---
name: tela
description: Generate local MiniMax H3 video with the OpenMontage tela CLI provider.
---

# Tela local video

Use `tela_video` through the tool registry or `video_selector` with `preferred_tool: tela_video`. Install the tela executable and NVIDIA dependencies; set `OPENMONTAGE_TELA_EXECUTABLE` to its path if it is not on PATH. Set `TELA_MODELS` and optionally `COMFYUI_MODELS` to the existing model roots. Run `tela doctor --json` for the GPU and components. Model candidates are available from `tools.video.tela_video.list_checkpoints()`; they are not guaranteed compatible.

The default is `Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors`. Set `checkpoint_name` to another local filename or path to switch. The provider does not download or substitute models.

For a render pass `prompt`, `operation`, `num_frames` or `duration`, `output_path` and a valid `h3_prompt_review`. Frames are at 24 fps and must satisfy `5 + 17k`; duration must correspond to such a frame count. Use `reference_image_path` or ordered `reference_image_paths`, plus ordered `reference_video_paths`, `reference_audio_paths` and `refmod_paths`; these are local files, not URLs. Arrays are sent in image, video, audio, then RefMod order. For video references, set `reference_video_has_audio` to a boolean per video; ffprobe verifies the declarations and audio labels are included in review. For `refmod_paths`, set one corresponding `refmod_labels` entry per path. Existing project `refmod_assets` require `project_dir`, project-local paths, hashes and labels. Set `tela_mixed_references: true` when combining raw references and RefMods; include these fields in the reviewed input. Optional controls include `width` and `height` (multiples of 32), `num_inference_steps`, `seed`, and `audio_mode`. Output is an MP4 at a new path.

Create reusable latents with `operation: create_refmod`, local reference arrays and a new `.safetensors` output path. Feed the resulting path via `refmod_paths` in later renders. The local H3 prompt authoring and review gates remain mandatory: read `skills/creative/minimax-h3-prompt-authoring.md` and `skills/creative/minimax-h3-prompt-review.md`, bind the review to the exact input dict, reference files and effective duration, and never reuse a stale review. RefMod source and output are included in the reference fingerprint. Check tela's installed version and its model-specific task documentation for supported parameter combinations.

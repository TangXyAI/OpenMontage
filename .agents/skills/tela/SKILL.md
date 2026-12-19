---
name: tela
description: Generate local MiniMax H3 video with the OpenMontage tela CLI provider.
---

# Tela local video

Use `tela_video` through the tool registry or `video_selector` with `preferred_tool: tela_video`. Install the tela executable and NVIDIA dependencies; set `OPENMONTAGE_TELA_EXECUTABLE` to its path if it is not on PATH. Set `TELA_MODELS` and optionally `COMFYUI_MODELS` to the existing model roots. Run `tela doctor --json` for the GPU and components. Model candidates are available from `tools.video.tela_video.list_checkpoints()`; they are not guaranteed compatible.

The default is `Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors`. Set `checkpoint_name` to another local filename or path to switch. The provider does not download or substitute models.

For a render pass `prompt`, `operation`, `num_frames` or `duration`, `output_path` and a valid `h3_prompt_review`. Frames are at 24 fps and must satisfy `5 + 17k`; duration must correspond to such a frame count. Use `reference_image_path` or ordered `reference_image_paths`, plus ordered `reference_video_paths`, `reference_audio_paths` and `refmod_paths`; these are local files, not URLs. Arrays are sent in image, video, audio, then RefMod order. For video references, set `reference_video_has_audio` to a boolean per video; ffprobe verifies the declarations and audio labels are included in review. For `refmod_paths`, set one corresponding `refmod_labels` entry per path. Existing project `refmod_assets` require `project_dir`, project-local paths, hashes and labels. Set `tela_mixed_references: true` when combining raw references and RefMods; include these fields in the reviewed input. Optional controls include `width` and `height` (multiples of 32), `num_inference_steps`, `seed`, and `audio_mode`. Output is an MP4 at a new path.

Create reusable latents with `operation: create_refmod`, local reference arrays and a new `.safetensors` output path. Feed the resulting path via `refmod_paths` in later renders. The local H3 prompt authoring and review gates remain mandatory: read `skills/creative/minimax-h3-prompt-authoring.md` and `skills/creative/minimax-h3-prompt-review.md`, bind the review to the exact input dict, reference files and effective duration, and never reuse a stale review. RefMod source and output are included in the reference fingerprint. Check tela's installed version and its model-specific task documentation for supported parameter combinations.

## pi-H3 1.5 DWD

Set `tela_mode: pi_h3_1_5_dwd` to explicitly choose the 4-step DWD adapter `pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors` in the model roots' `loras` directory. The default Sulphur3 mode is unchanged. Text and single-first-frame generation use `minimax_h3_fl2va_pruned_int8_convrot.safetensors` by default. For `reference_to_video`, the provider uses the selected Ref2VA checkpoint (Sulphur3 by default) with image references and marks the result experimental: pi-H3 was trained for FL2VA, and its use on Ref2VA checkpoints is not an official quality guarantee. Video/audio references and RefMods are rejected in this experimental mode. The adapter fixes `piflow`, 4 steps, shift 12/3 and CFG 1.0. Confirm checkpoint compatibility and output quality by running a sample; model availability alone does not establish compatibility.

## Video FaceFix

For an existing H3 clip, use `operation: video_edit`, `facefix: true`, `canvas_path`, `facefix_mask_path`, `facefix_denoise`, `num_frames` and a current H3 prompt review. A white face mask selects edited pixels; black preserves the rest, with a 12-pixel feather. The local mask and canvas contents are part of the review fingerprint. The canvas must be 24 fps with dimensions divisible by 32, and `num_frames` must match the source. Omit width/height and audio_mode: the tool retains canvas geometry and passes the original soundtrack to tela, which may re-encode it. If exact source audio packets are needed, remux the original audio after rendering and check hashes and sync. Inspect face identity, flicker, and lip-sync against the source; a successful render does not prove an improvement. A static mask is appropriate only if it covers the face across the clip.

## Latent two-stage upscaling

On a tela version supporting `--latent-upscaler`, pass `latent_upscale` as an object and include the exact object in the reviewed inputs. For split, e.g. `{"model":"3d_conv_v1","mode":"split","stage1_steps":3,"stage2_steps":1,"target_width":1920,"target_height":1088}` with input `width:960`, `height:544`, `num_inference_steps:4`. `lms_v01` selects the other installed H3 upscaler; an explicit local `.safetensors` path or filename is also allowed. Both target dimensions must be 32-aligned and greater than the base dimensions. Stage counts must sum to total steps. Result metadata records the chosen resolved weight and SHA-256, target dimensions, and any latent-upscaler runtime evidence. For `refine`, use `mode:refine` plus `denoise` in `(0,1]`, without split step fields; the engine chooses the refinement step count. `upscale_only` omits sampling step and denoise fields and is rejected with pi-H3 DWD. All three modes are rejected with FaceFix. Split plus pi-H3 DWD is experimental: compatibility differs between documentation and engine versions; validate actual output and logs. The target is native, not cropped. Every generation still needs its hash-bound prompt review and reference/quality checks.

## Spectral Tracing

Set `spectral` to `off` (default), `on`, or `speed`; enabled modes require a tela executable whose help advertises the option, and `speed` additionally requires that mode to be advertised. They are rejected with latent upscaling or FaceFix. The selected value participates in the H3 generation-context review and is passed unchanged to tela. Compare motion, identity, audio and runtime with a reviewed `off` baseline: a fixed seed does not guarantee identical results. Do not infer compatibility with a specific model or DWD combination without a real sample.

## RelayVSR video upscale

The registered `tela_relayvsr` enhancement accepts `input_path`, `output_path` and `project_dir`, all pointing inside the project, and runs local tela RelayVSR x2 on an existing video with audio. It requires the RelayVSR x2 checkpoint, matching VAE, FFmpeg and ffprobe. It writes a separate raw intermediate and a new final MP4; the final file stream-copies the original audio and is accepted only after matching its packet hash and timing, 2× dimensions, original frame count and fps. It never overwrites the source. This is full-frame post-upscaling, not face restoration or a second diffusion sampling stage; inspect face identity, movement and audio sync before selecting it.

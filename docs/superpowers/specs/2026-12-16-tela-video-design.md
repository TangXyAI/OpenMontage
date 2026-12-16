# Tela local video generation

## Intent and scope

Add tela as an independently selectable local video provider in OpenMontage. Support text-to-video and generation conditioned on multiple images, videos, audio files and RefMods, including creating reusable RefMods. Allow combinations supported by tela and the chosen model. The exact default checkpoint is `Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors`; callers can select another compatible local checkpoint per request. The default applies to this tela provider, and does not silently change an approved provider or an existing project's selection.

## Approaches

- Invoke the tela CLI from a registered local provider: selected by the user, because it exposes local references, checkpoint selection and RefMod operations directly. Each process may reload weights.
- Connect to a persistent tela HTTP service: potentially faster for repeated jobs, but requires server lifecycle management and verification of feature parity for the required modes.

## Design

- Add a `BaseTool` video provider discoverable by the existing registry and selector, plus a RefMod operation/tool as appropriate to the existing tool contracts. Extend selector input propagation and capability metadata where needed; explicitly selecting tela must route to tela without silently falling back. Existing providers and workflows remain usable.
- Execute the configured local tela executable using a subprocess argument array, never shell interpolation. Support Windows paths and spaces, ordered repeated image/video/audio references, multiple RefMods, prompt, output path, resolution, duration or frames, seed, steps, audio mode and relevant model-dependent parameters. Expose the CLI controls required by these modes in a structured, validated contract rather than accepting arbitrary shell fragments. Preserve reference order and distinguish generation from RefMod creation.
- Discover the executable and model roots using documented tela conventions and explicit configuration; report a missing executable, model or required companion weights distinctly. Support checkpoint names and local paths; default to the exact Sulphur3 file, never silently substitute another. Model discovery and selection identify available files, while compatibility is validated where possible and failures are actionable. The default checkpoint's actual compatibility with tela and necessary encoder/VAE assets must be verified; do not claim successful generation based only on the filename.
- Preserve H3 prompt authoring and hash-bound review gates, reference and duration binding, project output paths, provenance, and existing approval and decision-log contracts. Result metadata records actual checkpoint, executable, generation inputs, seed, output and failures. Avoid logging sensitive prompt/reference contents unnecessarily.
- Validate inputs and model-specific combinations before invocation when possible; capture actionable process errors, timeout and nonzero exit, and verify the expected output exists. Do not treat a mere process launch as success. Do not automatically download weights or switch providers or models on failure.
- Update provider documentation and the relevant agent skill so agents can discover, configure and use the provider and create/load RefMods. Indicate GPU and model dependencies and accurately report degraded/unavailable states. Existing projects retain their recorded decisions.

## Verification and limits

Automated tests exercise discovery, status, checkpoint override/default, command construction with Windows paths and ordered mixed references, RefMod creation/use, selector routing, H3 review enforcement, invalid combinations, failed processes, missing outputs and provenance without requiring GPU inference. Where the installed executable, checkpoint, supporting weights and hardware are available, run a real short generation and inspect its output; report a concrete blocker if unavailable. Compatibility of other checkpoints and feature combinations depends on tela/model support and is reported rather than assumed. This scope does not promise all unrelated tela features such as upscaling, image editing, or service hosting.

## Implementation discretion

Choose the exact schema, configuration names, timeout and registry integration based on existing contracts and the installed tela CLI documentation. Preserve existing user changes and keep any unrelated work out of this change.

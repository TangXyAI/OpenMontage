# MiniMax H3 prompt review gate

## Intent

Make H3 authoring rules mandatory before prompt drafting, then require an independent comprehensive review before every OpenMontage MiniMax H3 video submission. The recent `overall_soundscape` dialogue-placement error demonstrates that guidance applied only after drafting can still waste a generation cycle.

## Approach

Load a dedicated authoring skill before prompt drafting so the generation context carries H3 rules while producing the first draft. Keep a separate semantic review after drafting, where the agent compares the prompt to the story, shot spec, and references. Add a shared deterministic linter and require a review report bound to the exact prompt SHA-256 at each H3 execution adapter. This combines generation-time guidance with independent review and a tool-level backstop; static lint alone cannot understand geography or performance.

## Contract

- Ref2VA prompts use the official six-section order; base modes use the official alignment instruction and three core fields.
- Reject misplaced dialogue/`<d>` blocks across all prompt fields, missing speaker IDs or language tags, invalid shot order/cut syntax, unquoted CJK screen text, unresolved or mismatched reference labels, malformed or missing required fields, and mode/duration contradictions.
- Require evidence for each semantic review dimension: identity/subject, scene geometry, action start/end state, framing/camera, reference roles, dialogue/audio, visible-text policy, and instruction conflicts.
- The tool recalculates the prompt, reference and generation-context hashes; checks the effective duration/frame count and shot policy; and statically lints before submitting. Missing, stale, failed, or unresolved critical review blocks the job before network/API/GPU submission.
- For ComfyUI, verify after bindings and RefMod transforms that the final H3 graph contains the exact reviewed prompt on an H3 prompt input; do not accept a disconnected top-level prompt argument.
- Resume existing in-flight jobs using their stored original review/provenance; do not resubmit them.
- Apply to direct MiniMax H3, fal H3, Runway Hailuo 3, Atlas H3 reference-video, and ComfyUI H3 local/partner entry points. Leave non-H3 models unchanged.

## Implementation files

- `lib/h3_prompt_review.py`: reference-label discovery, mode-aware structural lint, review report construction and gate validation.
- `schemas/tools/h3_prompt_review.schema.json`: report contract.
- `skills/creative/minimax-h3-prompt-review.md`: semantic review procedure for prompt authors.
- `tools/video/comfyui_video.py`, `minimax_video.py`, `minimax_fal_video.py`, `runway_video.py`, `atlas_video.py`: H3 submission guards and review provenance.
- `tools/video/video_selector.py` and cinematic asset director: propagate reports and require review before dispatch.
- `tests/lib/test_h3_prompt_review.py`, `tests/contracts/test_h3_prompt_review_gate.py`: field placement, reference/hash, checklist, and provider-boundary regressions.
- `AGENT_GUIDE.md`: global H3 prompt preflight rule.
- `skills/creative/minimax-h3-prompt-authoring.md`: mandatory generation-time drafting directive.

## Verification

Run the focused helper and tool contract tests; validate the new JSON schema; inspect that non-H3 requests and legacy resumes remain unaffected.

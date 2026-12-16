# Tela Video Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement the tasks. Steps use checkbox syntax.

**Goal:** Add a discoverable local tela video provider with model switching and mixed references.

**Architecture:** Register a BaseTool provider invoking the local tela CLI with structured arguments and a separate RefMod creation operation. Retain H3 review and selector contracts, validate output and report missing dependencies without fallback.

**Tech Stack:** Python, subprocess, pytest, tela CLI.

**Spec:** `docs/superpowers/specs/2026-12-16-tela-video-design.md`

## Global Constraints

- Default checkpoint: `Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors`.
- Preserve existing projects, decisions, approval gates and user changes; never automatically download or silently substitute.
- Support Windows paths, ordered mixed media references, RefMods, model overrides and project outputs.

## Review Focus

- Output exists before launch: reject to avoid tela auto-renaming.
- Reference files change after review: bind actual ordered contents before launch.
- Explicit paths with spaces: invoke argument array without a shell.
- Missing checkpoint or companion models: distinguish process and setup errors.
- Missing output after a successful process: return failure.

### Task 1: Local CLI provider and RefMods

**Files:** Create `tools/video/tela_video.py`, `tests/tools/test_tela_video.py`; modify `lib/h3_prompt_review.py` if needed.

- [ ] Add tests for default and overridden checkpoint, ordered mixed references and RefMods, path handling, missing checkpoint, invalid parameters, review gate, process errors and missing output.
- [ ] Implement `TelaVideo(BaseTool)` with `get_status()`, `execute(inputs)`, model discovery, CLI render and RefMod creation; keep render review fail-closed.
- [ ] Run `python -m pytest tests/tools/test_tela_video.py -q` and fix failures.

### Task 2: Routing and documentation

**Files:** Modify `tools/video/video_selector.py` where needed; create `.agents/skills/tela/SKILL.md`; update provider documentation; add selector integration tests.

- [ ] Verify registry discovery, explicit routing and propagation of mixed references/model override with tests; fix selector contract as needed.
- [ ] Document setup, dependencies, model selection, reference handling, RefMod operations, prompt review and reproducibility.
- [ ] Run focused provider, selector and H3 review tests and, if prerequisites exist, a short real render; report any blocker.

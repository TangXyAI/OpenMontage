# Short Drama Early Character References Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an optional, approved anchor-first character-reference flow to the short-drama `characters` stage and reuse its approved images in later stages.

**Architecture:** Keep `short_drama_characters` text-only and extend `short_drama_reference_assets` to carry the early character-image states and later scene images. The characters stage owns the image plan and anchor/derived-image approvals; `reference_assets` merges scene images into the same canonical inventory. Backlot remains read-only and displays the checkpoint-local state.

**Tech Stack:** Python checkpoint and Backlot state, YAML pipeline manifests, JSON Schema, Node.js artifact validation, React/TypeScript Dashboard, pytest, Node test runner, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-short-drama-early-character-references-design.md`

## Global Constraints

- Early character images are optional; show the exact character list and budget before generation.
- Approve the text character bible before opening the image subflow; approve the image plan before any image call.
- A character anchor is a front full-body image; derived views wait until the anchor is approved.
- A new early-generated identity pack has one anchor plus the five required views, or six images per character. Legacy full packs remain valid under their existing five-view contract.
- Store new character images under `projects/<project-id>/assets/images/characters/<character-id>/`; paths are project-relative and old versions are never overwritten. Legacy project-contained paths remain readable.
- Approve and record the character visual style during early planning; the later production proposal must preserve it.
- The five identity views remain `portrait_front`, `portrait_side`, `full_body_front_headless`, `full_body_side_headless`, and `full_body_back_headed`. A new provenance-bearing pack also has its separately reviewed anchor.
- `reference_assets` still requires one approved, hash-matching location image per art scene before staging.
- Do not change the read-only behavior of Dashboard or the later staging, H3 route, shot, audio, or batch gates.

## Review Focus

- Empty image selection or explicit skip: no image tool call occurs, and the characters stage can continue. Pin in Task 2's pipeline-contract test.
- Rejected or stale anchor: derived views and catalog registration remain blocked; only the affected anchor can be regenerated. Pin in Task 1's schema/validator cases and Task 2's workflow contract.
- A production proposal changes the approved visual style: the old character images become stale and the same `style_selection` category/subject receives an appended decision. Pin in Task 2's decision-flow contract.
- Partial references with `scene_images: []`: valid in the characters checkpoint but insufficient to complete `reference_assets` or enter staging. Pin in Task 1's schema and validator cases.
- Path escapes or file hashes differ: reject downstream use, and do not expose an unsafe media path in Dashboard. Pin in Task 1's validator cases and Task 4's UI case.

---

### Task 1: Define Partial and Complete Reference-Asset Contracts

**Files:**
- Modify: `schemas/artifacts/short_drama_reference_assets.schema.json`
- Modify: `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs`
- Create: `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs`
- Create: `tests/contracts/test_short_drama_reference_assets.py`

**Interfaces:**
- Consumes: the existing `short_drama_art` scene list and `short_drama_reference_assets` artifact.
- Produces: `validateReferenceAssets({ projectRoot, referenceAssets, art, characters, proposal, decisionLog }) -> { scene_count: number, approved_character_count: number, stale_character_ids: string[] }` in `validate-short-drama-artifacts.mjs`.
- The schema keeps existing `anchor_path` and `anchor_sha256`; adds `anchor_status` (`planned`, `generated`, `approved`, `rejected`), `anchor_stale`, and `anchor_stale_reason`; and permits a `planned` record before a complete five-view pack exists. Anchor and derived-view records store the full source prompt, prompt/style SHA-256, summary, version, source tool, provider, and model. Each character pack also stores `source_character_sha256` and `visual_style_sha256`. New provenance-bearing packs require one anchor and the five existing view roles to resolve to six distinct paths; a stale marker blocks use even if the earlier approval is retained for history.
- New records carry the additional provenance fields; legacy full reference records remain valid and countable under the existing five-view/project-contained contract, even when no anchor was stored, only when the pack, anchor, and every view contain none of these new markers: `source_character_sha256`, `visual_style_sha256`, `anchor_status`, `anchor_stale`, any `anchor_*_prompt*`/`anchor_visual_style_sha256`/`anchor_summary`/`anchor_version`/`anchor_source_tool`/`anchor_provider`/`anchor_model`, or view-level `source_prompt`, `source_prompt_sha256`, `visual_style_sha256`, `summary`, `version`, `source_tool`, `provider`, or `model`. A partial/mixed new record cannot downgrade to legacy. Existing `stale`/`stale_reason`, `anchor_path`/`anchor_sha256`, and pack-level `source_tool`/`provider`/`model` do not alone classify a record as new. Skip source/style freshness comparison for genuine legacy records even when a later style decision exists; explicit stale markers still block their use.
- Every path-bearing image in a new provenance-bearing record matches `assets/images/characters/<character_id>/`, has no `.` or `..` path segments before normalization, and resolves under that directory; legacy full packs without early provenance keep the old project-contained path allowance.
- `decisionLog.decisions[]` records the selected style object at `style_details` on the latest `(style_selection, Character reference visual style)` entry. `short_drama_reference_assets.metadata.character_reference_style` and `proposal_packet.metadata.character_reference_style` carry that identical object.
- The schema permits an empty `scene_images` array in an intermediate characters checkpoint. `validateReferenceAssets` is the stricter stage-boundary check: every art scene has exactly one approved image whose project-local file and SHA-256 match.

- [x] **Step 1: Add failing Python schema cases** for an empty-scene early artifact with a pending anchor, a complete five-view pack, invalid anchor field/status combinations, duplicate/unknown view roles, stale markers, and an incomplete approved pack.
- [x] **Step 2: Run `.\.venv\Scripts\python.exe -m pytest tests/contracts/test_short_drama_reference_assets.py -q -o asyncio_default_fixture_loop_scope=function`** and confirm the new intermediate artifact and state cases fail under the current schema.
- [x] **Step 3: Add failing Node validator cases** for a missing scene image, an unapproved scene image, an escaping path, a hash mismatch, a changed character-profile hash, a changed style hash, a proposal/style-decision mismatch, partial view provenance that cannot downgrade to legacy, a legacy pack with old `stale`/`stale_reason` fields that remains legacy, a missing anchor on a new pack, duplicate resolved paths, a new character path outside its ID directory in pending and approved states, a symlink-plus-`..` path, a stale early pack, a legacy five-view/no-anchor pack accepted under the prior contract with and without a new style decision, and duplicate digests at distinct paths accepted.
- [x] **Step 4: Run `node --test skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs`** and confirm the cases fail because `validateReferenceAssets` is not implemented.
- [x] **Step 5: Extend the schema** to validate partial anchors and complete packs while preserving the current scene-image fields and backward compatibility for existing full reference artifacts.
- [x] **Step 6: Implement `validateReferenceAssets`** and add a `reference-assets` command accepting `--project-root`, `--art`, `--characters`, `--proposal`, `--decision-log`, and `--reference-assets`. It must validate scene completeness, project-local paths, file hashes, complete roles on approved packs, and agreement between the latest style decision and proposal metadata. Treat a record as new if any new provenance field appears on the pack, anchor, or any view; require all new pack digests, an anchor for an approved new pack, and lexical plus realpath containment under `assets/images/characters/<record.character_id>/` for every stored new asset path, rejecting `.`/`..` path segments before any normalization. New approved packs require six distinct resolved paths but may have duplicate file digests. Compare stored character/style hashes with current inputs and return stale character IDs when the inventory is outdated. Reject proposal/log disagreement. Treat a record as legacy only when all new provenance fields are absent; preserve its old five-view/project-contained contract and skip profile/style freshness checks, even when a later style decision exists, unless it carries an explicit stale marker.
- [x] **Step 7: Run both focused commands** and confirm all schema and validator cases pass.
- [x] **Step 8: Commit** as `feat: support early short-drama character references`.

### Task 2: Add the Approved Early-Generation Workflow

**Files:**
- Modify: `pipeline_defs/short-drama.yaml`
- Modify: `schemas/artifacts/decision_log.schema.json`
- Modify: `skills/pipelines/short-drama/characters-director.md`
- Modify: `skills/pipelines/short-drama/reference-assets-director.md`
- Modify: `skills/pipelines/short-drama/assets-director.md`
- Modify: `skills/pipelines/short-drama/proposal-director.md`
- Modify: `skills/pipelines/short-drama/executive-producer.md`
- Create: `tests/contracts/test_short_drama_early_character_references.py`

**Interfaces:**
- Consumes: Task 1's partial `short_drama_reference_assets` shape and `validateReferenceAssets` contract.
- Produces: a `characters` stage that declares `short_drama_characters`, `short_drama_reference_assets`, and `decision_log`; its `character_image_batch_plan`, `character_anchor_sample`, and `character_reference_pack` sub-stages declare `image_selector` and human approval.
- `reference_assets` accepts a prior `short_drama_reference_assets` artifact as optional input and merges scene images without replacing approved character records.
- `reference-assets-director.md` always copies the approved proposal style into the merged inventory, including reuse-only runs, then runs `validateReferenceAssets` before completing the stage so staging cannot start with stale early packs or incomplete locations. It writes a new versioned path for every regenerated image and never overwrites an older path.
- `assets-director.md` calls the reference validator against the current character bible, proposal, and approved style before any H3 submission; stale character refs block RefMod use and send the project back for review.
- For legacy `identity_refmod` proposals without `character_reference_ids`, `assets-director.md` uses existing approved shot bindings if present; otherwise it derives required approved packs from each cut's cast (excluding `VO`) and the canonical reference inventory. Image-batch membership controls which images exist, never which shot-cast identities are required. If a required binding cannot be recovered completely, it blocks H3 rather than silently omitting identities.
- `proposal-director.md` carries the exact approved style object at `proposal_packet.metadata.character_reference_style`; a later change appends a `style_selection` decision with subject `Character reference visual style` and invalidates affected image records.
- `characters-director.md` records the selected style object in `decision_log.decisions[].style_details` and copies it to `short_drama_reference_assets.metadata.character_reference_style`. `decision_log.schema.json` accepts category `style_selection` and requires `style_details` for that category.

- [x] **Step 1: Add failing workflow-contract assertions** that `characters` is still human-gated, explicit skip activates no image generation, derived views require an approved anchor, `decision_log` accepts `style_selection` only with `style_details`, the style decision uses the exact category/subject, proposal metadata carries the same style object, `text_only` binds no identity RefMods, `identity_refmod` requires a complete approved pack, reuse-only `reference_assets` refreshes inventory style before validation, legacy identity bindings are recovered from prior shot links or cut cast if absent, batch membership cannot narrow cut-cast requirements, missing packs block H3, regenerated paths are versioned, the stage emits the early reference artifact, and `assets` keeps its current approved inputs.
- [x] **Step 2: Run `.\.venv\Scripts\python.exe -m pytest tests/contracts/test_short_drama_early_character_references.py -q -o asyncio_default_fixture_loop_scope=function`** and confirm the workflow-contract assertions fail.
- [x] **Step 3: Update the manifest** with the early image-plan, anchor-review, and pack-review gates; keep the existing stage order and later asset gates.
- [x] **Step 4: Update the stage directors** with text approval before image planning, capability preflight, exact image count/cost/style approval, sample-anchor approval, per-anchor approval before derivation, project-relative versioned outputs with no overwrite, `validateReferenceAssets` invocation before reference-assets completion and before H3 submission, proposal-style metadata refresh during reuse-only merges, and the legacy cast-to-pack recovery rule.
- [x] **Step 5: Update governance, proposal, and assets instructions** with the scoped pre-proposal character-image exception, `text_only`/`identity_refmod` behavior, style carry-forward, rework behavior, decision-log revision rules, reference hash validation before H3, and the requirement to merge rather than replace early references.
- [x] **Step 6: Run `.\.venv\Scripts\python.exe -m pytest tests/contracts/test_short_drama_early_character_references.py tests/contracts/test_pipeline_catalog.py -q -o asyncio_default_fixture_loop_scope=function`** and confirm the short-drama manifest and declared approval gates load as specified.
- [x] **Step 7: Commit** as `feat: gate early short-drama character image generation`.

### Task 3: Preserve the Latest Project Reference Inventory

**Files:**
- Modify: `backlot/state.py`
- Modify: `tests/backlot/test_state.py`

**Interfaces:**
- Consumes: checkpoints containing the partial characters-stage artifact and the later completed `reference_assets` artifact.
- Produces: `_collect_artifacts(project_dir, checkpoints)` keeps artifact files authoritative; when falling back to checkpoint payloads, the latest checkpoint by `_mtime` wins for duplicate artifact names. Stage-local `stage.artifacts` snapshots remain unchanged.

- [x] **Step 1: Add a failing state case** with an early `characters` checkpoint containing one anchor and a later `reference_assets` checkpoint containing the merged scenes and character pack; assert project-level `state.artifacts.short_drama_reference_assets` is the later inventory while both stage entries retain their own snapshots.
- [x] **Step 2: Run `.\.venv\Scripts\python.exe -m pytest tests/backlot/test_state.py -q -o asyncio_default_fixture_loop_scope=function`** and confirm the project-level artifact currently resolves to the earlier partial snapshot.
- [x] **Step 3: Update `_collect_artifacts`** to process checkpoint payloads in ascending `_mtime` order and replace duplicate checkpoint-derived artifact values with the latest value, without overwriting a canonical artifact file already read from `artifacts/`.
- [x] **Step 4: Run `.\.venv\Scripts\python.exe -m pytest tests/backlot/test_state.py tests/backlot/test_short_drama_review_data.py -q -o asyncio_default_fixture_loop_scope=function`** and confirm latest-project and stage-local behavior both pass.
- [x] **Step 5: Commit** as `fix: prefer latest checkpoint artifact in Backlot state`.

### Task 4: Show Early Character Images and Approval State in Dashboard

**Files:**
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`

**Interfaces:**
- Consumes: the checkpoint-local `short_drama_reference_assets` shown during `characters` and `reference_assets`.
- Produces: the existing `ReferenceAssetsReport` with separate anchor and pack statuses, explicit stale precedence for new and legacy records, safe project-media previews, and visible unavailable feedback for unsafe, missing, or unsupported derived views; no generation or approval controls.

- [x] **Step 1: Make the UI test helper serve deterministic local media fixtures**, then add a failing UI case opening the `characters` stage with a pending anchor; assert the anchor image and “待审” state are visible while no derived views are shown as approved.
- [x] **Step 2: Add failing UI cases** for an approved early pack with a stale anchor and an approved legacy five-view pack with an explicit stale view; assert stale status overrides “已批准” while roles remain visible.
- [x] **Step 3: Add failing UI cases** for an escaping anchor/view path, a safe unsupported view extension, and a safe PNG path returning 404; assert each shows an unavailable reason and no unsafe/out-of-project image request is rendered.
- [x] **Step 4: Run `Remove-Item Env:NO_COLOR,Env:FORCE_COLOR -ErrorAction SilentlyContinue; npm run test:ui -- tests/short-drama-reports.spec.ts`** from `dashboard/` and confirm the new states are not displayed correctly.
- [x] **Step 5: Update `ReferenceAssetsReport`** to render early anchor status, pack status, style/provenance, and existing five-view previews. Keep all image paths behind `pathIsSafe` and `mediaURL`.
- [x] **Step 6: Run `Remove-Item Env:NO_COLOR,Env:FORCE_COLOR -ErrorAction SilentlyContinue; npm run test:ui -- tests/short-drama-reports.spec.ts`** and confirm all new cases and existing reference-asset reports pass.
- [x] **Step 7: Run `npm run build`** from `dashboard/` and confirm the TypeScript/Vite build succeeds.
- [x] **Step 8: Commit** as `feat: display early character references in short-drama reports`.

### Task 5: Scope Character Media and Preserve Existing Character Sheets

**Files:**
- Modify: `backlot/server.py`
- Modify: `tests/backlot/test_server.py`
- Modify: `dashboard/src/lib/api.ts`
- Modify: `dashboard/src/board/DramaWorkspace.tsx`
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/src/board/Characters.tsx`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`

**Interfaces:**
- Produces: `characterMediaURL(project: string, characterId: string, path: string) -> string`, a project media URL carrying `character_id` for provenance-bearing character images.
- `GET /media/{project_id}/{file_path:path}?character_id=Cnn` serves a new character image only if the path is relative, has no dot segments, names the requested character directory, and resolves inside that directory. Requests without `character_id` keep the existing project-scoped legacy behavior.
- The character report passes the current stage's reference rows to `Characters` by character ID. A new anchor appears alongside a pre-existing `sheetImage`; the old image's preview/copy action remains.
- Inline previews and expanded details pass the same character scope to the media route.

- [x] **Step 1: Add failing Backlot tests** for an in-directory image returning 200, a C01 path resolving through a symlink to a C02 image returning 403, a path lexically pointing into C02 with `character_id=C01` returning 403, and a legacy project-local request without `character_id` still returning 200.
- [x] **Step 2: Add failing Dashboard tests** for a selected character with both `sheetImage` and a pending anchor, asserting both images and the legacy copy button remain visible; verify a selected character without either image still shows “尚未出图”. Assert provenance-bearing previews use `characterMediaURL` and a foreign-character or symlink-scoped response never appears as a valid C01 image.
- [x] **Step 3: Run the focused red tests** using `.\.venv\Scripts\python.exe -m pytest tests/backlot/test_server.py -q -o asyncio_default_fixture_loop_scope=function` and `Remove-Item Env:NO_COLOR,Env:FORCE_COLOR -ErrorAction SilentlyContinue; npm run test:ui -- tests/short-drama-reports.spec.ts` from `dashboard/`.
- [x] **Step 4: Implement the optional `character_id` media scope** in Backlot and `characterMediaURL` in `dashboard/src/lib/api.ts`. The server must preserve the existing generic route for legacy media, reject mismatched IDs and dot segments before normalization, and verify the resolved file remains under the requested character folder.
- [x] **Step 5: Pass stage-local references into the character workbench** and render the pending/approved anchor alongside any existing `sheetImage`. Keep the existing sheet preview and copy action available. Route all new anchor and view previews, including expanded details, through the scoped URL.
- [x] **Step 6: Run the focused green tests and `npm run build`** from `dashboard/`; confirm legacy paths, per-character isolation, old sheet actions, and new anchor status all pass.
- [x] **Step 7: Commit** as `fix: scope character media previews by identity`.

### Task 6: Show Stale Views and Recorded but Unpreviewable Anchors

**Files:**
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/src/board/Characters.tsx`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`
- Modify: `docs/superpowers/specs/2026-12-05-short-drama-early-character-references-design.md`

**Interfaces:**
- For a new pack, `ReferenceAssetsReport` treats a view as stale when its `source_anchor_sha256` differs from the current `anchor_sha256`, even without an explicit `stale` flag. Legacy packs continue to use explicit stale markers.
- A recorded anchor with an unsupported preview extension retains its approval status and displays an unavailable-preview reason. “尚未出图” is reserved for a character with neither a usable legacy sheet nor any recorded anchor/view image.

- [x] **Step 1: Add failing Playwright cases** for an approved pack whose five view hashes refer to an old anchor, a pending `.avif` anchor with no sheet, and a character with no sheet and no recorded reference. Assert the first is stale, the second keeps “待审” with a preview explanation and no “尚未出图”, and the third still says “尚未出图”.
- [x] **Step 2: Run `Remove-Item Env:NO_COLOR,Env:FORCE_COLOR -ErrorAction SilentlyContinue; npm run test:ui -- tests/short-drama-reports.spec.ts`** from `dashboard/` and confirm the new cases fail.
- [x] **Step 3: Update the report and workbench status calculation** to infer pack/view staleness from anchor digests for new provenance records and distinguish missing images from recorded images with unsupported preview formats.
- [x] **Step 4: Re-run the focused Playwright suite and `npm run build`** from `dashboard/`.
- [x] **Step 5: Commit** as `fix: surface stale anchors and unsupported previews`.

### Task 7: Keep Planned Output Paths Text-Only

**Files:**
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`
- Modify: `docs/superpowers/specs/2026-12-05-short-drama-early-character-references-design.md`

**Interfaces:**
- Planned `image_batch_plan` and `character_image_batch_plan` output paths render as text and never call `Media`; separately bound generated samples and approved reference records continue to preview through their safe media paths.
- An approved new pack shows its aggregate stale state when any view's anchor digest is old, and marks only the mismatched view stale.

- [x] **Step 1: Add a failing UI case** with `character_image_batch_plan` containing a future `.png` output path; assert the path is readable text, no media request or image preview is created for it, and a separately bound sample remains previewable.
- [x] **Step 2: Add a mixed-digest regression case** for an approved pack where one view uses the old anchor digest; assert the pack is stale, that one view is marked stale, and the other four keep their current status. If this already passes before the batch-plan fix, record it as existing behavior and do not change production code for it.
- [x] **Step 3: Run `Remove-Item Env:NO_COLOR,Env:FORCE_COLOR -ErrorAction SilentlyContinue; npm run test:ui -- tests/short-drama-reports.spec.ts`** from `dashboard/` and confirm both new cases fail.
- [x] **Step 4: Update the report's batch-plan rendering** to suppress media preview for planned destination paths while preserving actual sample previews; add the mixed-digest test coverage.
- [x] **Step 5: Re-run the focused Playwright suite and `npm run build`** from `dashboard/`.
- [x] **Step 6: Commit** as `fix: avoid previewing planned character image paths`.

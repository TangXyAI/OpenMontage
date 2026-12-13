# Production Plan Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the short-drama production-plan stage a readable, complete, read-only workspace.

**Architecture:** Render a proposal-specific workspace from the selected stage's checkpoint artifacts. Combine proposal and decision log once, preserve other stage entries, and reuse existing expandable field rendering for complete data. Keep the existing stage shell, status and replay logic.

**Tech Stack:** React, TypeScript, existing Dashboard CSS, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-production-plan-workspace-design.md`

## Global Constraints

- Read only; no changes to production artifacts, checkpoints or approval behavior.
- Use only selected-stage verified data; never substitute live decisions during replay.
- Preserve all recorded fields, other artifacts, themes, keyboard accessibility and narrow-screen usability.
- Missing values show 待确定; do not infer approval or fabricate data.

## Review Focus

- Only a decision log exists: render decisions and identify the missing proposal (Task 1).
- A proposal contains zero, false, nested objects or unknown fields: preserve them in expandable details (Task 1).
- Revisions share category and subject: show the last as current and retain all earlier entries (Task 1).
- Replay has no verified log but live state does: do not leak live decisions (Task 1).
- Small viewport and keyboard navigation: fit without horizontal page overflow and expand details by keyboard (Task 1).

## File Structure

- Create `dashboard/src/board/ProposalWorkspace.tsx`: proposal-only aggregation and presentation.
- Modify `dashboard/src/board/DramaWorkspace.tsx`: route proposal stage entries into the workspace once.
- Modify `dashboard/src/board/ShortDramaReports.tsx`: expose reusable complete-value renderer if needed.
- Modify `dashboard/src/board/drama-workspace.css`: responsive workspace styles using existing theme variables.
- Modify `dashboard/tests/short-drama-reports.spec.ts`: focused stage integration coverage.

### Task 1: Implement and verify the proposal workspace

**Files:** all files above.

**Interfaces:**
- Consumes selected-stage `entries: readonly (readonly [string, any])[]` and `projectId: string` from `DramaWorkspace`.
- Produces `ProposalWorkspace({entries, projectId}: {entries: readonly (readonly [string, any])[]; projectId: string})` in `ProposalWorkspace.tsx`. The component renders proposal and decision records once and delegates all other entries to the existing report renderer in the parent.

- [ ] Add Playwright tests using existing `projectState`, `fixtureStage`, and `open` helpers. Assert a combined fixture shows 方向、制作、交付, selected concept, runtime, cost, option label and decision reason; expanding details reveals rejected option and unknown nested fields. Assert no duplicate decision log report.
- [ ] Add tests for decision-log-only, proposal-only, both absent, zero and false values, and two records sharing `category` and `subject`: latest selection is current; expanded history contains the older selection. Assert user approval is not inferred from stage approval.
- [ ] Add a replay fixture with an unverified live decision and assert its subject never appears in historical stage content; add a 375px keyboard test which expands a details control and asserts `document.documentElement.scrollWidth <= innerWidth`.
- [ ] Run `cd dashboard; npx playwright test tests/short-drama-reports.spec.ts --grep "制作方案"`. Confirm new tests fail for missing workspace behavior.
- [ ] Implement the component and stage routing: derive only from the selected stage entries; retain stage shell/notices and replay; group revisions by exact `(category, subject)`, ordered by recorded array position. Present available concepts, selected rationale, production stages and tools, music, delivery, costs, approval, current decisions and expandable full records. Preserve unknown fields through the shared value renderer; display absent values as 待确定. Keep remaining entries visible.
- [ ] Add theme-aware responsive styles to `drama-workspace.css`; use semantic headings and native disclosure controls.
- [ ] Run `cd dashboard; npx playwright test tests/short-drama-reports.spec.ts` and `npm run build`. Both must pass. Inspect desktop and mobile rendering and verify no horizontal overflow.
- [ ] Review the diff against the approved spec, especially replay isolation and full access to nested records. Commit only task files if commits are appropriate for the checkout.

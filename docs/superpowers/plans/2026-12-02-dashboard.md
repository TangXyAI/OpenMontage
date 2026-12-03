# Dashboard Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Recreate the complete Backlot experience in a modern React Dashboard.

**Architecture:** Independent Vite frontend proxies to the unchanged FastAPI service. A React library and board consume existing state and SSE APIs, preserving read-only semantics and replay behavior.

**Tech Stack:** React, TypeScript, Vite, shadcn/ui, Tailwind CSS, Uiverse community elements, React Router, TanStack Query, SSE.

**Spec:** `docs/superpowers/specs/2026-12-02-dashboard-design.md`

## Global Constraints

Keep `backlot/` unchanged. Preserve dark/light preferences, all original capabilities, routes, and read-only behavior. Use free resources only. One command starts the system and only stops its own processes.

## Review Focus

- Legacy and missing data must remain usable without crashes.
- SSE reconnect and refresh must not discard active interactions.
- URL and encoded project names must route and load media correctly.
- Playback must derive historical state consistently with Backlot.
- Existing backend and occupied ports must not be killed or silently misidentified.

### Task 1: Runtime and application foundation

**Files:** `dashboard/package.json`, `dashboard/vite.config.ts`, `dashboard/scripts/`, `dashboard/src/main.tsx`, `dashboard/src/components/ui/`, `dashboard/README.md`.

- [ ] Add and run failing checks for service ownership, occupied ports and trusted-host proxy.
- [ ] Implement the single-command launcher and Vite proxy with clear startup failures and cleanup.
- [ ] Set up React, routing, query provider, shadcn/ui primitives, Tailwind and both theme token sets.
- [ ] Verify launcher behavior, build and original source integrity.

### Task 2: Library and live connection

**Files:** `dashboard/src/library/`, `dashboard/src/lib/`, `dashboard/src/styles/`.

- [ ] Establish parity checklist from `backlot/ui/library.js`, `lib.js`, server and existing tests; write checks for series grouping, URL encoding and sparse payloads.
- [ ] Implement project and series views, cards, theme toggle, loading/error states, static mode, SSE reconnection and query invalidation.
- [ ] Verify using representative real project data, light/dark and narrow layouts.

### Task 3: Board, review and media

**Files:** `dashboard/src/board/`, `dashboard/src/characters/`.

- [ ] Inventory every behavior in `board.js` and `characters.js`, including artifact-specific review, stage navigation, modals, copy/export, relationships, take selection, audio and media.
- [ ] Write meaningful checks for selected stage persistence, missing artifacts, media paths, character operations and review gates.
- [ ] Implement each feature with shadcn/ui and selected Uiverse elements; preserve all source data and read-only behavior.
- [ ] Compare against original on representative projects and both themes.

### Task 4: Replay and final parity

**Files:** `dashboard/src/board/replay.ts`, relevant tests and documentation.

- [ ] Write replay checks against original timestamp behavior, including absent history and events.
- [ ] Implement scrub, play/pause and historical state projection; preserve static mode and live connection semantics.
- [ ] Run build and focused checks; browser-verify library, stages, characters, media, real-time changes, replay, accessibility and startup against the parity checklist.
- [ ] Review the complete diff and confirm original `backlot/` has no edits.

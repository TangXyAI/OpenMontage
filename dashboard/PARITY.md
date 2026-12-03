# Backlot feature comparison

The baseline is the existing `backlot/ui` and its FastAPI state and media endpoints. Dashboard remains read-only and does not change `backlot/`.

| Area | Dashboard coverage |
| --- | --- |
| Library | Projects, series grouping and filtering, cover images, live and waiting states, stage progress, recency, static navigation, empty state |
| Project | Pipeline stages, selection and live updates, stalled and undeclared stages, checkpoint versions, skipped gates, waiting notice and return-to-gate |
| Review | Standard artifact summaries, custom artifact fallback, full JSON, review findings, report links and embedded reports |
| Script | Status, section preview, full dialog, directions, timestamps and enhancement cues |
| Characters | Search, details, relationships and keyboard navigation, prompt preview/copy, character JSON copy, image view/copy, JSON download and print |
| Storyboard | Scene duration and labels, generation/missing states, image/video, take preview, shot language, narration dialog and audio |
| Outputs | Render preview and switching, degraded snapshot discovery |
| Production data | Current decision and revision marker, options, cost and budget, paired activity events |
| Replay | Historical checkpoint/event projection, play/pause/scrub and return to the live gate |
| Presentation | Persisted light/dark preference, responsive layouts, focus styles and reduced motion |
| Startup | Local Vite and existing or newly started Backlot service; process ownership and loopback proxy |

`npm test` covers state helpers and replay; `npm run test:ui` exercises canonical and custom review gates, navigation, themes, characters, media fallback and selection, replay, refresh, budget and small screens using isolated mocked data. The Backlot Python suite also checks the unmodified backend. The original Python Playwright suite requires its own Python Playwright installation; it is separate from the Dashboard browser suite.

For the short-drama pipeline, stage reports are rendered from structured checkpoint artifacts, with no embedded or linked HTML report. The staging view supports locally saved draft adjustments and JSON export; it never updates production state. Other pipelines retain their previous report behavior.

These checks cover representative inputs and do not prove equivalence for every possible project artifact, browser or media codec.

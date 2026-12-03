# OpenMontage Dashboard

React dashboard for the existing local Backlot service. This application observes the same project files and does not approve or modify production state.

## Start

From `dashboard/`, run `npm install` once and then `npm run dev`. Open the printed local URL. The command uses a Backlot server already listening on `127.0.0.1:4750`, or starts one and stops only the process it created when it exits. Node.js and the existing OpenMontage Python dependencies are required.

In a Git worktree, the launcher runs the worktree's Backlot code and discovers the original checkout's projects. Set `OPENMONTAGE_ROOT` to another OpenMontage checkout when needed, or set `OPENMONTAGE_PROJECTS_DIR` to choose a projects directory. Set `DASHBOARD_PYTHON` to a Python executable, and `BACKLOT_PORT` to a different backend port if needed. Vite uses port 5173 and reports a conflict rather than silently choosing another port. Both services bind to loopback. If an older Backlot server is already running, restart it after updating so it can expose the new review data.

`npm run build` produces the front-end bundle. `npm test` runs data, replay and launcher checks. `npm run test:ui` runs the Playwright browser regression suite with mocked project data; it uses installed Microsoft Edge on Windows or Playwright Chromium elsewhere. Set `DASHBOARD_BROWSER_PATH` to select a browser binary and `DASHBOARD_TEST_PORT` to change its local test port. The development launcher is the supported single-command entry point.

## Short-drama reports

Start Dashboard with `npm run dev` before opening a short-drama project with `python -m backlot open <project-id>`. That command opens the React Dashboard on port 5173 for short dramas; if it is not running it reports how to start it rather than opening the legacy embedded report. Other pipelines keep their existing Backlot entry.

Short-drama reports use the checkpoint's structured artifacts and project-local media. No HTML report is embedded or linked. Existing HTML files remain on disk. Missing data or media is shown as unavailable. The staging view allows a browser-local draft and JSON download, but does not write project files, modify checkpoints, or approve a stage. Submit exported changes in the production conversation for validation and approval. Drafts are isolated by project and source version; a stale draft can be exported or discarded.

# OpenMontage Dashboard

React dashboard for the existing local Backlot service. This application observes the same project files and does not approve or modify production state.

## Start

From `dashboard/`, run `npm install` once and then `npm run dev`. Open the printed local URL. The command uses a Backlot server already listening on `127.0.0.1:4750`, or starts one and stops only the process it created when it exits. Node.js and the existing OpenMontage Python dependencies are required.

In a Git worktree, the launcher discovers the original checkout so Backlot sees its projects. Set `OPENMONTAGE_ROOT` to another OpenMontage checkout when needed. Set `DASHBOARD_PYTHON` to a Python executable, and `BACKLOT_PORT` to a different backend port if needed. Vite uses port 5173 and reports a conflict rather than silently choosing another port. Both services bind to loopback.

`npm run build` produces the front-end bundle. `npm test` runs launcher unit checks. The development launcher is the supported single-command entry point.

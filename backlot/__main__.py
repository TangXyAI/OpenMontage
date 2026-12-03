"""Backlot CLI.

    python -m backlot open [project-id]   # start server if needed, open browser
    python -m backlot serve [--port N]    # run the server in the foreground

``open`` is idempotent and non-fatal by design: agents call it at pipeline
initialization and must continue the production even if it fails.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request
from urllib.parse import quote
import webbrowser

from backlot import DEFAULT_PORT


def _port() -> int:
    try:
        return int(os.environ.get("BACKLOT_PORT", DEFAULT_PORT))
    except ValueError:
        return DEFAULT_PORT


def _server_alive(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def _projects_dir() -> Path:
    from backlot.state import PROJECTS_DIR
    return PROJECTS_DIR


def _short_drama(project_id: str | None) -> bool:
    if not project_id:
        return False
    root = _projects_dir().resolve()
    project = (root / project_id).resolve()
    if project.parent != root:
        return False
    for candidate in [project / 'project.json', *sorted(project.glob('checkpoint_*.json'))]:
        try:
            if candidate.resolve().parent != project:
                continue
            data = json.loads(candidate.read_text(encoding='utf-8'))
            pipeline_type = data.get('pipeline_type')
            if pipeline_type and pipeline_type != 'unknown':
                return pipeline_type == 'short-drama'
        except (OSError, ValueError, AttributeError):
            continue
    return False


def _dashboard_alive(port: int) -> bool:
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=1.5) as response:
            content = response.read(8192).decode('utf-8', errors='replace')
            return response.status == 200 and '<title>Dashboard</title>' in content and 'id="root"' in content
    except Exception:
        return False


def _spawn_server(port: int) -> None:
    """Start the server as a detached background process."""
    cmd = [sys.executable, "-m", "backlot", "serve", "--port", str(port)]
    kwargs: dict = {
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "stdin": subprocess.DEVNULL,
    }
    if os.name == "nt":
        kwargs["creationflags"] = (
            subprocess.CREATE_NEW_PROCESS_GROUP | getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
        )
    else:
        kwargs["start_new_session"] = True
    subprocess.Popen(cmd, **kwargs)


def cmd_open(project_id: str | None) -> int:
    port = _port()
    if not _server_alive(port):
        try:
            _spawn_server(port)
        except Exception as exc:
            print(f"backlot: could not start server ({exc}) — continuing without the board")
            return 1
        deadline = time.time() + 15
        while time.time() < deadline:
            if _server_alive(port):
                break
            time.sleep(0.4)
        else:
            print("backlot: server did not come up in time — continuing without the board")
            return 1
    if _short_drama(project_id):
        dashboard_port = 5173
        if not _dashboard_alive(dashboard_port):
            print('backlot: 短剧 Dashboard 未启动；请在 dashboard/ 目录运行 npm run dev，然后重新打开项目。')
            return 1
        url = f'http://127.0.0.1:{dashboard_port}/p/{quote(project_id, safe="")}'
    else:
        url = f"http://127.0.0.1:{port}/"
    if project_id and not _short_drama(project_id):
        url = f"http://127.0.0.1:{port}/p/{project_id}"
    try:
        webbrowser.open(url)
    except Exception:
        pass
    print(f"backlot: {url}")
    return 0


def cmd_serve(port: int) -> int:
    import uvicorn

    uvicorn.run("backlot.server:app", host="127.0.0.1", port=port, log_level="warning")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="backlot", description=__doc__)
    sub = parser.add_subparsers(dest="command")

    p_open = sub.add_parser("open", help="open the board in the browser (starts server if needed)")
    p_open.add_argument("project_id", nargs="?", default=None)

    p_serve = sub.add_parser("serve", help="run the Backlot server in the foreground")
    p_serve.add_argument("--port", type=int, default=_port())

    args = parser.parse_args(argv)
    if args.command == "open":
        return cmd_open(args.project_id)
    if args.command == "serve":
        return cmd_serve(args.port)
    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

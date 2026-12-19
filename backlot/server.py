"""Backlot server — FastAPI app: board state API, SSE change feed, media.

The watcher observes ``projects/`` with watchfiles; on any change it bumps a
per-project version and wakes SSE subscribers, who tell the browser to
refetch state. The server maintains a display-only resource index for generated files.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, HTMLResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from backlot.state import (
    PROJECTS_DIR,
    REPO_ROOT,
    list_projects,
    load_board_state,
    series_from_disk,
    summarize_project,
)
from backlot.resources import sync_generated_resources
from backlot.shared_resources import build_resource_view
from lib.shared_resource_catalog import SharedResourceCatalog
from lib.shared_resource_bindings import bind_project_resource, read_links
from lib.shared_resource_migration import migrate_project, project_objects
from lib.project_resource_archive import archive_all_projects, archive_project_history, archive_resource_index, project_resource_history, project_history_media

UI_DIR = Path(__file__).resolve().parent / "ui"
THUMB_CACHE_DIR = REPO_ROOT / ".backlot" / "thumbs"
THUMB_WIDTHS = (320, 640, 960)

# Paths inside a project whose changes are pure noise for the board.
_IGNORE_PARTS = {"node_modules", ".git", "__pycache__", ".cache"}

SSE_HEARTBEAT_SECONDS = 15


def _ui_html(name: str, assets: tuple[str, ...]) -> HTMLResponse:
    html = (UI_DIR / name).read_text(encoding="utf-8")
    for asset in assets:
        path = UI_DIR / asset
        if path.is_file():
            version = str(int(path.stat().st_mtime))
            html = html.replace(f"/ui/{asset}", f"/ui/{asset}?v={version}")
    return HTMLResponse(html)


class ChangeHub:
    """Fan-out of project-change notifications to SSE subscribers.

    Subscriptions are filtered: a board subscribed to one project only ever
    receives that project's ids, so unrelated-project bursts can't flood its
    queue and starve out the one notification it actually needs.
    """

    def __init__(self) -> None:
        self._subscribers: dict[asyncio.Queue, Optional[str]] = {}

    def subscribe(self, project_id: Optional[str] = None) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=64)
        self._subscribers[q] = project_id
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self._subscribers.pop(q, None)

    def publish(self, project_id: str) -> None:
        for q, only in list(self._subscribers.items()):
            if only is not None and only != project_id:
                continue
            try:
                q.put_nowait(project_id)
            except asyncio.QueueFull:
                # Queue holds only THIS subscriber's relevant ids, so a full
                # queue already guarantees a pending wake-up → safe to drop.
                pass


hub = ChangeHub()

# Library summaries are expensive to derive (full state parse per project);
# cache per project and invalidate from the watcher.
_summary_cache: dict[str, dict] = {}


def _invalidate_summary(project_id: str) -> None:
    _summary_cache.pop(project_id, None)


def _cached_summaries() -> list[dict]:
    if not PROJECTS_DIR.is_dir():
        return []
    summaries = []
    for entry in sorted(PROJECTS_DIR.iterdir()):
        if not entry.is_dir() or entry.name.startswith(("_", ".")):
            continue
        cached = _summary_cache.get(entry.name)
        if cached is None:
            try:
                cached = summarize_project(entry)
            except Exception:
                cached = {
                    "project_id": entry.name, "title": entry.name,
                    "series": series_from_disk(entry),
                    "pipeline_type": "unknown", "has_pipeline_state": False,
                    "poster": None, "live": False, "last_activity": 0,
                    "active_stage": None, "awaiting_human": False,
                    "stage_states": [], "completed_count": 0,
                    "render_count": 0, "scene_count": 0, "error": "unreadable",
                }
            _summary_cache[entry.name] = cached
        summaries.append(cached)
    summaries.sort(key=lambda s: (not s["live"], -(s["last_activity"] or 0)))
    return summaries


# Watch-loop hot path: pure string comparison, no per-path filesystem calls
# (change batches can be thousands of paths during a render).
import os as _os

_PROJECTS_ROOT_STR = _os.path.normcase(str(PROJECTS_DIR.resolve()))


def _project_of_change(path_str: str) -> Optional[str]:
    """Map a changed filesystem path to a project id (None = irrelevant)."""
    norm = _os.path.normcase(_os.path.normpath(path_str))
    if not norm.startswith(_PROJECTS_ROOT_STR):
        return None
    rel = norm[len(_PROJECTS_ROOT_STR):].lstrip("\\/")
    if not rel:
        return None
    parts = rel.replace("\\", "/").split("/")
    if _IGNORE_PARTS.intersection(parts):
        return None
    return parts[0]


async def _watch_projects() -> None:
    """Background task: watch projects/ and publish debounced changes."""
    try:
        from watchfiles import awatch
    except ImportError:
        return  # watcher unavailable → board still works via manual refresh
    if not PROJECTS_DIR.is_dir():
        return
    catalog = SharedResourceCatalog(PROJECTS_DIR)
    try:
        old_index = catalog._index()
    except (OSError, ValueError):
        old_index = {}
    async for changes in awatch(PROJECTS_DIR, recursive=True, step=400):
        touched: set[str] = set()
        shared_changed = False
        for _change, path_str in changes:
            pid = _project_of_change(path_str)
            if pid == '_shared_resources':
                shared_changed = True
            elif pid:
                touched.add(pid)
        if shared_changed:
            try:
                new_index = catalog._index()
                changed_ids = {key for key in old_index.keys() | new_index.keys() if old_index.get(key) != new_index.get(key)}
                old_index = new_index
                for project in PROJECTS_DIR.iterdir():
                    if project.is_dir() and not project.is_symlink() and not project.name.startswith(('.', '_')):
                        if any(link.get('shared_id') in changed_ids for link in read_links(project)):
                            touched.add(project.name)
            except (OSError, ValueError):
                pass
        for pid in touched:
            _invalidate_summary(pid)
            hub.publish(pid)


async def _sync_resource_indexes() -> None:
    """Reconcile generated files even when a producer bypasses Backlot tools."""
    while True:
        if PROJECTS_DIR.is_dir():
            try:
                projects = [p for p in PROJECTS_DIR.iterdir() if p.is_dir() and not p.name.startswith(('.', '_')) and not p.is_symlink()]
            except OSError:
                projects = []
            for project in projects:
                try:
                    changed = await asyncio.to_thread(sync_generated_resources, project)
                    state = await asyncio.to_thread(load_board_state, project)
                    await asyncio.to_thread(migrate_project, project, SharedResourceCatalog(PROJECTS_DIR), state)
                except (OSError, ValueError):
                    continue
                if changed:
                    _invalidate_summary(project.name)
                    hub.publish(project.name)
        await asyncio.sleep(3)


@asynccontextmanager
async def _lifespan(app: FastAPI):
    """Own and cleanly stop the project watcher with FastAPI's lifespan API."""

    task = asyncio.create_task(_watch_projects())
    resource_task = asyncio.create_task(_sync_resource_indexes())
    archive_task = asyncio.create_task(asyncio.to_thread(archive_all_projects, PROJECTS_DIR))
    app.state.watch_task = task
    try:
        yield
    finally:
        task.cancel()
        resource_task.cancel()
        archive_task.cancel()
        with suppress(asyncio.CancelledError):
            await archive_task
        with suppress(asyncio.CancelledError):
            await task
        with suppress(asyncio.CancelledError):
            await resource_task


def create_app() -> FastAPI:
    app = FastAPI(title="Backlot", docs_url=None, redoc_url=None, lifespan=_lifespan)

    # ---- API ----------------------------------------------------------

    @app.get("/api/health")
    async def health() -> dict:
        return {"ok": True, "app": "backlot"}

    @app.get("/api/projects")
    async def projects() -> list:
        return await asyncio.to_thread(_cached_summaries)

    @app.get("/api/project/{project_id}/state")
    async def project_state(project_id: str) -> dict:
        project_dir = _safe_project_dir(project_id)
        return await asyncio.to_thread(load_board_state, project_dir)

    @app.get("/api/project/{project_id}/resource-library")
    async def project_resources(project_id: str, at: Optional[str] = None) -> dict:
        project_dir = _safe_project_dir(project_id)
        catalog = SharedResourceCatalog(PROJECTS_DIR)
        state = await asyncio.to_thread(load_board_state, project_dir)
        diagnostics = await asyncio.to_thread(migrate_project, project_dir, catalog, state)
        archive_diagnostics = await asyncio.to_thread(archive_project_history, project_dir, catalog)
        try:
            index_path = project_dir / 'resource-index.json'
            if index_path.is_symlink():
                raise ValueError('invalid resource index')
            index_data = json.loads(index_path.read_text(encoding='utf-8'))
            if isinstance(index_data, dict):
                await asyncio.to_thread(archive_resource_index, project_dir, catalog, index_data)
        except FileNotFoundError:
            pass
        except (OSError, ValueError, TypeError):
            archive_diagnostics.append({'reason':'资源历史归档不可用'})
        result = await asyncio.to_thread(build_resource_view, project_dir, state, catalog, at)
        result['diagnostics'].extend(diagnostics['diagnostics'])
        if archive_diagnostics:
            result['diagnostics'].append({'reason':'部分历史素材不可核验'})
        if not at:
            objects = project_objects(project_dir, state.get('artifacts'))
            seen = set()
            for diagnostic in diagnostics['diagnostics']:
                ref = diagnostic.get('local_ref') or {}
                key = json.dumps(ref, sort_keys=True)
                if diagnostic.get('reason') != '资源登记冲突，待确认' or key in seen:
                    continue
                seen.add(key)
                category = {'scene':'scenes', 'prop':'props', 'wardrobe':'wardrobe'}.get(ref.get('kind'))
                if category:
                    result[category].append({'id':'conflict:' + key, 'name':ref.get('id', '未命名资源'), 'data':{'records':[data for local, data in objects if local == ref]}, 'media':[], 'linked':False, 'stale':True, 'conflict':True})
        return result

    @app.get("/api/project/{project_id}/resource-library/project-history")
    async def local_resource_history(project_id: str, kind: str, entity_id: str, character_id: Optional[str] = None) -> dict:
        project_dir = _safe_project_dir(project_id)
        catalog = SharedResourceCatalog(PROJECTS_DIR)
        try:
            await asyncio.to_thread(archive_project_history, project_dir, catalog)
            state = await asyncio.to_thread(load_board_state, project_dir)
            if kind == 'other':
                try:
                    index_path = project_dir / 'resource-index.json'
                    if index_path.is_symlink(): raise ValueError('invalid resource index')
                    current = json.loads(index_path.read_text(encoding='utf-8'))
                except (OSError, ValueError):
                    current = {}
            else:
                current = {'artifacts':state.get('artifacts') or {}}
            history = await asyncio.to_thread(project_resource_history, project_dir, catalog, kind, entity_id, character_id, current)
        except (ValueError, TypeError, OSError):
            raise HTTPException(status_code=400, detail='invalid history query')
        return {'history': history}

    @app.get("/api/project/{project_id}/resource-library/project-history/media/{snapshot_id}/{digest}")
    async def local_history_media(project_id: str, snapshot_id: str, digest: str, kind: str, entity_id: str, character_id: Optional[str] = None) -> Response:
        import io
        from PIL import Image
        project_dir = _safe_project_dir(project_id)
        try:
            content = await asyncio.to_thread(project_history_media, project_dir, SharedResourceCatalog(PROJECTS_DIR), kind, entity_id, character_id, snapshot_id, digest)
            with Image.open(io.BytesIO(content)) as image:
                mime = Image.MIME.get(image.format, 'application/octet-stream')
        except (ValueError, OSError, KeyError, TypeError):
            raise HTTPException(status_code=404, detail='history media unavailable')
        return Response(content, media_type=mime)

    @app.get("/api/project/{project_id}/resource-library/{shared_id}/history")
    async def resource_history(project_id: str, shared_id: str) -> dict:
        _safe_project_dir(project_id)
        catalog = SharedResourceCatalog(PROJECTS_DIR)
        try:
            if catalog.get_current(shared_id) is None:
                raise HTTPException(status_code=404, detail='resource not found')
            history = await asyncio.to_thread(catalog.list_history, shared_id)
        except (ValueError, TypeError, OSError):
            raise HTTPException(status_code=404, detail='resource not found')
        return {'history': history}

    @app.post("/api/project/{project_id}/resource-library/bindings")
    async def project_resource_binding(project_id: str, request: Request, body: dict) -> dict:
        from urllib.parse import urlsplit
        origin = request.headers.get('origin')
        if origin and (urlsplit(origin).scheme not in ('http', 'https') or urlsplit(origin).hostname not in ('localhost', '127.0.0.1')):
            raise HTTPException(status_code=403, detail='invalid origin')
        project_dir = _safe_project_dir(project_id)
        try:
            result = await asyncio.to_thread(bind_project_resource, project_dir, body.get('local_ref'), body.get('shared_id'), body.get('expected_revision'), SharedResourceCatalog(PROJECTS_DIR))
        except (ValueError, TypeError, KeyError):
            raise HTTPException(status_code=409, detail='资源关联无效或已变更')
        hub.publish(project_id)
        return result

    @app.get("/api/project/{project_id}/events")
    async def project_events(project_id: str, request: Request) -> StreamingResponse:
        _safe_project_dir(project_id)  # 404 early for unknown projects

        async def stream():
            q = hub.subscribe(project_id)
            try:
                yield _sse({"type": "hello", "project_id": project_id})
                while True:
                    if await request.is_disconnected():
                        return
                    try:
                        await asyncio.wait_for(q.get(), timeout=SSE_HEARTBEAT_SECONDS)
                    except asyncio.TimeoutError:
                        yield _sse({"type": "heartbeat", "ts": time.time()})
                        continue
                    # Coalesce bursts: drain anything else queued.
                    while not q.empty():
                        try:
                            q.get_nowait()
                        except asyncio.QueueEmpty:
                            break
                    yield _sse({"type": "change", "project_id": project_id})
            finally:
                hub.unsubscribe(q)

        return StreamingResponse(stream(), media_type="text/event-stream", headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        })

    @app.get("/api/library/events")
    async def library_events(request: Request) -> StreamingResponse:
        async def stream():
            q = hub.subscribe()
            try:
                yield _sse({"type": "hello"})
                while True:
                    if await request.is_disconnected():
                        return
                    try:
                        changed = await asyncio.wait_for(q.get(), timeout=SSE_HEARTBEAT_SECONDS)
                    except asyncio.TimeoutError:
                        yield _sse({"type": "heartbeat", "ts": time.time()})
                        continue
                    while not q.empty():
                        try:
                            q.get_nowait()
                        except asyncio.QueueEmpty:
                            break
                    yield _sse({"type": "change", "project_id": changed})
            finally:
                hub.unsubscribe(q)

        return StreamingResponse(stream(), media_type="text/event-stream", headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        })

    # ---- Thumbnails (downscaled, cached on disk) ------------------------

    @app.get("/thumb/{project_id}/{file_path:path}")
    async def thumb(project_id: str, file_path: str, w: int = 640, character_id: Optional[str] = None, sha256: Optional[str] = None) -> Response:
        target = _safe_media_path(project_id, file_path, character_id)
        width = min(THUMB_WIDTHS, key=lambda x: abs(x - w))
        if sha256 is not None:
            import io
            from PIL import Image
            data = await asyncio.to_thread(_verified_media_bytes, target, sha256)
            if target.suffix.lower() == '.svg':
                return Response(data, media_type='image/svg+xml', headers={'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff'})
            try:
                with Image.open(io.BytesIO(data)) as image:
                    image = image.convert('RGB')
                    image.thumbnail((width, width * 3))
                    out = io.BytesIO()
                    image.save(out, 'JPEG', quality=82)
            except (OSError, ValueError):
                raise HTTPException(status_code=404, detail='image unavailable')
            return Response(out.getvalue(), media_type='image/jpeg')
        cached = await asyncio.to_thread(_thumbnail_for, target, width)
        if cached is None:
            # Never fall back to raw video bytes for an <img> consumer (F-03);
            # non-thumbable images are safe to serve as-is.
            if target.suffix.lower() in {".mp4", ".webm", ".mov"}:
                raise HTTPException(status_code=404, detail="no poster frame available")
            return FileResponse(target)
        return FileResponse(cached, media_type="image/jpeg")

    # ---- Media (range requests handled by FileResponse) ---------------

    @app.get("/media/_shared/{shared_id}/{digest}")
    async def shared_media(shared_id: str, digest: str, revision: Optional[str] = None) -> FileResponse:
        import hashlib
        from lib.shared_resource_catalog import _digest
        catalog = SharedResourceCatalog(PROJECTS_DIR)
        try:
            item = catalog.get_revision(shared_id, revision) if revision else catalog.get_current(shared_id)
            _digest(digest)
            if not item or not any(m.get('digest') == digest for m in item.get('media', []) if isinstance(m, dict)):
                raise ValueError('media not associated')
            target = catalog.root / 'media' / digest
            valid = not target.is_symlink() and target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == digest
            if revision and not valid:
                target = catalog.root / 'archive' / 'media' / digest
                valid = not target.is_symlink() and target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == digest
            if not valid:
                raise ValueError('media unavailable')
        except (OSError, ValueError, TypeError):
            raise HTTPException(status_code=404, detail='media unavailable')
        try:
            from PIL import Image
            with Image.open(target) as image:
                media_type = Image.MIME.get(image.format, 'application/octet-stream')
        except (OSError, ValueError):
            media_type = 'application/octet-stream'
        return FileResponse(target, media_type=media_type)

    @app.get("/media/{project_id}/{file_path:path}")
    async def media(project_id: str, file_path: str, character_id: Optional[str] = None, sha256: Optional[str] = None) -> Response:
        target = _safe_media_path(project_id, file_path, character_id)
        if sha256 is not None:
            import mimetypes
            data = await asyncio.to_thread(_verified_media_bytes, target, sha256)
            return Response(data, media_type=mimetypes.guess_type(target.name)[0] or 'application/octet-stream')
        return FileResponse(target)

    # ---- UI ------------------------------------------------------------

    @app.get("/p/{project_id}")
    async def board_page(project_id: str) -> HTMLResponse:
        return _ui_html("board.html", ("board.css", "board.js"))

    @app.get("/p/{project_path:path}")
    async def board_page_path(project_path: str) -> HTMLResponse:
        return _ui_html("board.html", ("board.css", "board.js"))

    @app.get("/")
    async def library_page() -> HTMLResponse:
        return _ui_html("index.html", ("board.css", "library.js"))

    if UI_DIR.is_dir():
        app.mount("/ui", StaticFiles(directory=UI_DIR), name="ui")

    # The board is a long-lived SPA: a tab keeps running whatever board.js it
    # loaded, and browsers heuristically cache /ui assets. no-cache forces a
    # conditional revalidation (cheap 304 via ETag) on every load so UI fixes
    # show up on a plain refresh. Media/thumb responses keep normal caching.
    @app.middleware("http")
    async def ui_no_cache(request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path == "/" or path.startswith("/ui") or path.startswith("/p/"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    # Loopback binding alone does not prevent browser DNS-rebinding requests.
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"], www_redirect=False,
    )
    return app



def _verified_media_bytes(target: Path, digest: str) -> bytes:
    import hashlib
    if not re.fullmatch(r'[0-9a-f]{64}', digest):
        raise HTTPException(status_code=400, detail='invalid media digest')
    try:
        data = target.read_bytes()
    except OSError:
        raise HTTPException(status_code=404, detail='media not found')
    if hashlib.sha256(data).hexdigest() != digest:
        raise HTTPException(status_code=409, detail='media digest mismatch')
    return data


def _safe_media_path(project_id: str, file_path: str, character_id: Optional[str] = None) -> Path:
    project_dir = _safe_project_dir(project_id).resolve()
    boundary = project_dir
    if character_id is not None:
        file_path = file_path.replace("\\", "/")
        parts = file_path.split("/")
        prefix = ["assets", "images", "characters", character_id]
        if (not re.fullmatch(r"C[0-9]{2}", character_id) or parts[:4] != prefix
                or len(parts) <= 4 or "." in parts or ".." in parts or ":" in file_path):
            raise HTTPException(status_code=403, detail="invalid character media path")
        # Keep the expected directory literal even when a directory is a symlink.
        boundary = project_dir.joinpath(*prefix)
    try:
        target = (project_dir / file_path).resolve()
        target.relative_to(boundary)
    except (OSError, RuntimeError, ValueError):
        detail = "path escapes project" if character_id is None else "path escapes character directory"
        raise HTTPException(status_code=403, detail=detail)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="media not found")
    return target

def _safe_project_dir(project_id: str) -> Path:
    # ':' rejects Windows drive-relative ids like "C:" (PROJECTS_DIR / "C:"
    # collapses back to PROJECTS_DIR itself).
    if any(c in project_id for c in "/\\:") or project_id in (".", ".."):
        raise HTTPException(status_code=400, detail="invalid project id")
    project_dir = PROJECTS_DIR / project_id
    if not project_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"unknown project: {project_id}")
    return project_dir


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload)}\n\n"


def _thumbnail_for(source: Path, width: int) -> Optional[Path]:
    """Downscale an image (or extract a video poster frame) to a cached JPEG."""
    suffix = source.suffix.lower()
    is_image = suffix in {".png", ".jpg", ".jpeg", ".webp", ".gif"}
    is_video = suffix in {".mp4", ".webm", ".mov"}
    if not (is_image or is_video):
        return None
    try:
        import hashlib
        stat = source.stat()
        key = hashlib.sha1(
            f"{source}|{stat.st_mtime_ns}|{stat.st_size}|{width}".encode()
        ).hexdigest()[:20]
        cached = THUMB_CACHE_DIR / f"{key}.jpg"
        if cached.is_file():
            return cached
        THUMB_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        # Unique temp per request — concurrent misses for the same source
        # must not write (and replace from) the same temp file.
        import uuid
        tmp = THUMB_CACHE_DIR / f"{key}.{uuid.uuid4().hex[:8]}.tmp.jpg"
        if is_video:
            import subprocess
            result = subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error", "-ss", "1.5",
                 "-i", str(source), "-frames:v", "1",
                 "-vf", f"scale={width}:-2", str(tmp)],
                capture_output=True, timeout=30,
            )
            if result.returncode != 0 or not tmp.is_file():
                return None
        else:
            from PIL import Image
            with Image.open(source) as img:
                img = img.convert("RGB")
                img.thumbnail((width, width * 3))
                img.save(tmp, "JPEG", quality=82)
        tmp.replace(cached)
        return cached
    except Exception:
        return None


app = create_app()

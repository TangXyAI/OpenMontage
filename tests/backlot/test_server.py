"""Server/API tests for Backlot.

These cover the deterministic eval surface in internal/evals/BACKLOT_EVAL_PLAN.md:
API shape, path safety, media/thumb serving, range requests, and loose
performance budgets.
"""

from __future__ import annotations

import io
import json
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backlot import server as server_mod
from backlot import state as state_mod


@pytest.fixture
def projects_root(tmp_path, monkeypatch):
    root = tmp_path / "projects"
    root.mkdir()
    monkeypatch.setattr(state_mod, "PROJECTS_DIR", root)
    monkeypatch.setattr(server_mod, "PROJECTS_DIR", root)
    monkeypatch.setattr(server_mod, "_summary_cache", {})
    monkeypatch.setattr(server_mod, "_PROJECTS_ROOT_STR", __import__("os").path.normcase(str(root.resolve())))
    monkeypatch.setattr(server_mod, "THUMB_CACHE_DIR", tmp_path / "thumbs")
    return root


@pytest.fixture
def client(projects_root, monkeypatch):
    async def no_watch():
        return None

    monkeypatch.setattr(server_mod, "_watch_projects", no_watch)
    with TestClient(server_mod.create_app(), base_url="http://127.0.0.1:4750") as c:
        yield c


def _write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")


def _make_project(root: Path, project_id: str = "film") -> Path:
    project = root / project_id
    (project / "artifacts").mkdir(parents=True)
    (project / "assets" / "images").mkdir(parents=True)
    (project / "assets" / "video").mkdir(parents=True)
    (project / "renders").mkdir(parents=True)
    _write_json(
        project / "project.json",
        {
            "project_id": project_id,
            "title": "Film",
            "pipeline_type": "cinematic",
            "created_at": "2026-07-02T00:00:00Z",
        },
    )
    _write_json(
        project / "checkpoint_script.json",
        {
            "version": "1.0",
            "project_id": project_id,
            "pipeline_type": "cinematic",
            "stage": "script",
            "status": "awaiting_human",
            "timestamp": "2026-07-02T00:01:00Z",
            "artifacts": {},
        },
    )
    return project


def _write_png(path: Path, color: tuple[int, int, int] = (200, 40, 80)) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (24, 16), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    path.write_bytes(buf.getvalue())


class TestBacklotServerApi:
    def test_generated_file_is_registered_without_producer_changes(self, client, projects_root):
        project = _make_project(projects_root, 'auto-registration')
        image = project / 'assets' / 'images' / 'new-sample.png'
        _write_png(image)
        deadline = time.monotonic() + 8
        records = []
        while time.monotonic() < deadline:
            response = client.get('/api/project/auto-registration/state')
            records = response.json()['resources']['items']
            if any(item.get('path') == 'assets/images/new-sample.png' for item in records):
                break
            time.sleep(.1)
        record = next(item for item in records if item.get('path') == 'assets/images/new-sample.png')
        assert record['availability'] == 'available'
        assert record['status'] == '未知（未验证审批）'
        assert record['associations'] == {}
        assert any(item['id'] == record['id'] for item in json.loads((project / 'resource-index.json').read_text())['items'])

    def test_health(self, client):
        response = client.get("/api/health")
        assert response.status_code == 200
        assert response.json() == {"ok": True, "app": "backlot"}

    def test_projects_shape_and_state(self, client, projects_root):
        _make_project(projects_root, "film")

        projects = client.get("/api/projects")
        assert projects.status_code == 200
        body = projects.json()
        assert len(body) == 1
        assert body[0]["project_id"] == "film"
        assert body[0]["awaiting_human"] is True
        assert "stage_states" in body[0]

        state = client.get("/api/project/film/state")
        assert state.status_code == 200
        state_body = state.json()
        assert state_body["project_id"] == "film"
        assert state_body["title"] == "Film"
        assert state_body["stages"]

    @pytest.mark.parametrize(
        ("url", "status"),
        [
            ("/api/project/../state", 404),
            ("/api/project/C:/state", 400),
            ("/api/project/nope/state", 404),
        ],
    )
    def test_project_id_rejects_bad_or_unknown_ids(self, client, url, status):
        response = client.get(url)
        assert response.status_code == status

    def test_media_rejects_path_traversal(self, client, projects_root):
        _make_project(projects_root, "film")
        response = client.get("/media/film/%2E%2E/project.json")
        assert response.status_code == 403

    def test_character_media_serves_matching_file_and_legacy_sheet(self, client, projects_root):
        project = _make_project(projects_root)
        for path, params in [
            ("assets/images/characters/C01/v1/anchor.png", {"character_id": "C01"}),
            ("assets/images/legacy-sheet.png", {}),
        ]:
            _write_png(project / path)
            response = client.get(f"/media/film/{path}", params=params)
            assert response.status_code == 200
            assert response.content == (project / path).read_bytes()

    @pytest.mark.parametrize(("path", "character_id"), [
        ("assets/images/characters/C02/anchor.png", "C01"),
        ("assets/images/characters/C01/%2E/anchor.png", "C01"),
        ("assets/images/characters/C01/v1/%2E%2E/anchor.png", "C01"),
        ("assets/images/characters/C01/anchor.png", ""),
        ("assets/images/characters/C01/anchor.png", "C1"),
    ])
    def test_character_media_checks_scope_before_file_lookup(self, client, projects_root, path, character_id):
        _make_project(projects_root)
        assert client.get(f"/media/film/{path}", params={"character_id": character_id}).status_code == 403

    def test_character_media_confines_resolved_image_to_its_character(self, client, projects_root):
        project = _make_project(projects_root)
        characters = project / "assets/images/characters"
        foreign_image = characters / "C02/anchor.png"
        foreign_image.parent.mkdir(parents=True)
        alias = characters / "C01/anchor.png"
        alias.parent.mkdir()
        try:
            alias.symlink_to(foreign_image)
        except OSError as exc:
            pytest.skip(f"symlinks unavailable: {exc}")
        url = "/media/film/assets/images/characters/C01/anchor.png"
        params = {"character_id": "C01"}
        assert client.get(url, params=params).status_code == 403
        _write_png(foreign_image)
        assert client.get(url, params=params).status_code == 403

    def test_media_serves_range_requests(self, client, projects_root):
        project = _make_project(projects_root, "film")
        media = project / "renders" / "final.mp4"
        media.write_bytes(b"0123456789")

        response = client.get("/media/film/renders/final.mp4", headers={"Range": "bytes=2-5"})

        assert response.status_code == 206
        assert response.content == b"2345"
        assert response.headers["content-range"].startswith("bytes 2-5/10")

    def test_thumb_downscales_image_and_passes_through_non_media(self, client, projects_root):
        project = _make_project(projects_root, "film")
        _write_png(project / "assets" / "images" / "sc1.png")
        text = project / "artifacts" / "note.txt"
        text.write_text("hello", encoding="utf-8")

        image = client.get("/thumb/film/assets/images/sc1.png?w=320")
        assert image.status_code == 200
        assert image.headers["content-type"] == "image/jpeg"
        assert image.content.startswith(b"\xff\xd8")

        passthrough = client.get("/thumb/film/artifacts/note.txt")
        assert passthrough.status_code == 200
        assert passthrough.content == b"hello"

    def test_verified_svg_thumbnail_preserves_digest_checks_and_restricts_content(self, client, projects_root):
        import hashlib
        project = _make_project(projects_root, 'svg-thumb')
        svg = project / 'assets' / 'images' / 'sketch.svg'
        svg.parent.mkdir(parents=True, exist_ok=True)
        svg.write_text('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>')
        digest = hashlib.sha256(svg.read_bytes()).hexdigest()
        url = '/thumb/svg-thumb/assets/images/sketch.svg'
        response = client.get(url, params={'sha256': digest})
        assert response.status_code == 200
        assert response.headers['content-type'].startswith('image/svg+xml')
        assert "default-src 'none'" in response.headers['content-security-policy']
        assert response.content == svg.read_bytes()
        svg.write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
        assert client.get(url, params={'sha256': digest}).status_code == 409


class TestBacklotHostValidation:
    @pytest.mark.parametrize(
        "host",
        ["127.0.0.1", "127.0.0.1:4750", "127.0.0.1:8080", "localhost", "localhost:4750"],
    )
    def test_accepts_local_hosts(self, client, host):
        response = client.get("/api/health", headers={"Host": host})
        assert response.status_code == 200
        assert response.json() == {"ok": True, "app": "backlot"}

    @pytest.mark.parametrize(
        "host",
        ["attacker.example", "attacker.example:4750", "127.0.0.1.attacker.example", "evil.localhost"],
    )
    def test_rejects_foreign_hosts(self, client, host):
        response = client.get("/api/health", headers={"Host": host})
        assert response.status_code == 400
        assert response.text == "Invalid host header"

    @pytest.mark.parametrize(
        "url",
        [
            "/",
            "/p/film",
            "/ui/board.js",
            "/api/projects",
            "/api/project/film/state",
            "/api/project/film/events",
            "/api/library/events",
            "/media/film/artifacts/note.txt",
            "/thumb/film/assets/images/sc1.png",
        ],
    )
    def test_rejects_foreign_host_across_routes(self, client, projects_root, url):
        project = _make_project(projects_root, "film")
        (project / "artifacts" / "note.txt").write_text("private", encoding="utf-8")
        _write_png(project / "assets" / "images" / "sc1.png")

        response = client.get(url, headers={"Host": "attacker.example:4750"})

        assert response.status_code == 400
        assert response.text == "Invalid host header"

    def test_forwarded_host_does_not_bypass_validation(self, client):
        response = client.get(
            "/api/health",
            headers={"Host": "attacker.example", "X-Forwarded-Host": "localhost"},
        )
        assert response.status_code == 400


class TestBacklotPerformanceBudgets:
    def test_projects_and_state_stay_within_loose_budgets(self, client, projects_root):
        for i in range(25):
            project = _make_project(projects_root, f"film-{i:02d}")
            _write_json(
                project / "artifacts" / "scene_plan.json",
                {"version": "1.0", "scenes": [{"id": "sc1", "start_seconds": 0, "end_seconds": 1}]},
            )

        t0 = time.perf_counter()
        cold = client.get("/api/projects")
        cold_s = time.perf_counter() - t0
        assert cold.status_code == 200
        assert cold_s < 2.0

        t1 = time.perf_counter()
        warm = client.get("/api/projects")
        warm_s = time.perf_counter() - t1
        assert warm.status_code == 200
        assert warm_s < 0.150

        t2 = time.perf_counter()
        state = client.get("/api/project/film-00/state")
        state_s = time.perf_counter() - t2
        assert state.status_code == 200
        assert state_s < 0.400

    def test_image_thumb_generation_stays_within_budget(self, client, projects_root):
        project = _make_project(projects_root, "film")
        _write_png(project / "assets" / "images" / "sc1.png")

        t0 = time.perf_counter()
        response = client.get("/thumb/film/assets/images/sc1.png?w=640")
        elapsed = time.perf_counter() - t0

        assert response.status_code == 200
        assert elapsed < 1.5


class TestFindingsFixes:
    """Regression tests for dogfood findings F-03 (thumb video fallback)."""

    def test_thumb_never_serves_raw_video_bytes(self, client, projects_root):
        p = _make_project(projects_root, "vid")
        fake_video = p / "renders" / "final.mp4"
        fake_video.parent.mkdir(parents=True, exist_ok=True)
        # Not a real video: ffmpeg poster extraction will fail.
        fake_video.write_bytes(b"\x00" * 4096)
        res = client.get("/thumb/vid/renders/final.mp4")
        assert res.status_code == 404  # never the raw video bytes (F-03)

class TestProjectResourceLibrary:
    def test_project_resource_binding_and_refresh(self, client, projects_root):
        a = _make_project(projects_root, 'a')
        b = _make_project(projects_root, 'b')
        for p in (a, b):
            _write_json(p / 'artifacts' / 'short_drama_outline.json', {'scenes':[{'id':'S01','name':'庭院'}], 'props':[]})
        av = client.get('/api/project/a/resource-library').json()
        bv = client.get('/api/project/b/resource-library').json()
        source = next(x for x in av['scenes'] if x['linked'])
        dest = next(x for x in bv['scenes'] if x['linked'])
        assert source['id'] != dest['id']
        response = client.post('/api/project/b/resource-library/bindings', json={'local_ref':{'kind':'scene','id':'S01'},'shared_id':source['id'],'expected_revision':dest['revision']})
        assert response.status_code == 200
        from lib.shared_resource_catalog import SharedResourceCatalog
        catalog = SharedResourceCatalog(projects_root)
        current = catalog.get_current(source['id'])
        catalog.put_current({**current, 'data':{'id':'S01','name':'新庭院'}}, current['revision'])
        updated = client.get('/api/project/b/resource-library').json()
        bound = next(x for x in updated['scenes'] if x['id'] == source['id'])
        assert bound['linked'] and bound['stale'] and bound['name'] == '新庭院'

    def test_invalid_binding_rejected(self, client, projects_root):
        _make_project(projects_root, 'a')
        response = client.post('/api/project/a/resource-library/bindings', json={'local_ref':{'kind':'prop','id':'P01'},'shared_id':'../bad','expected_revision':None})
        assert response.status_code in (400, 409)

    def test_shared_media_only_serves_declared_verified_content(self, client, projects_root):
        import hashlib
        project = _make_project(projects_root, 'media-source')
        file = project / 'assets' / 'images' / 'scene.png'
        _write_png(file)
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        _write_json(project / 'artifacts' / 'short_drama_outline.json', {'scenes':[{'id':'S01','name':'房间'}]})
        _write_json(project / 'artifacts' / 'short_drama_reference_assets.json', {'scene_images':[{'scene_id':'S01','path':'assets/images/scene.png','sha256':digest, 'view_id':'S01-V1'}]})
        view=client.get('/api/project/media-source/resource-library').json()
        item=next(x for x in view['scenes'] if x['linked'])
        assert item['media'][0]['digest'] == digest
        assert client.get(f"/media/_shared/{item['id']}/{digest}").content == file.read_bytes()
        assert client.get(f"/media/_shared/{item['id']}/{'a'*64}").status_code == 404

    def test_shared_watcher_notifies_only_bound_projects(self, projects_root):
        import asyncio
        from contextlib import suppress
        from lib.shared_resource_catalog import SharedResourceCatalog
        from lib.shared_resource_migration import migrate_project
        from lib.shared_resource_bindings import bind_project_resource, read_links
        a=_make_project(projects_root,'a'); b=_make_project(projects_root,'b'); c=_make_project(projects_root,'c')
        for p in (a,b,c):
            _write_json(p/'artifacts'/'short_drama_outline.json', {'scenes':[{'id':'S01','name':'房间'}]})
        catalog=SharedResourceCatalog(projects_root)
        for p in (a,b,c): migrate_project(p,catalog)
        left=read_links(a)[0]; right=read_links(b)[0]
        bind_project_resource(b,right['local_ref'],left['shared_id'],right['revision'],catalog)
        async def run():
            queues=[server_mod.hub.subscribe(name) for name in ('a','b','c')]
            task=asyncio.create_task(server_mod._watch_projects())
            try:
                await asyncio.sleep(1.2)
                for queue in queues:
                    while not queue.empty(): queue.get_nowait()
                value=catalog.get_current(left['shared_id'])
                catalog.put_current({**value,'data':{'id':'S01','name':'更新'}},value['revision'])
                assert await asyncio.wait_for(queues[0].get(), 4) == 'a'
                assert await asyncio.wait_for(queues[1].get(), 4) == 'b'
                await asyncio.sleep(.8)
                assert queues[2].empty()
            finally:
                task.cancel()
                with suppress(asyncio.CancelledError): await task
                for q in queues: server_mod.hub.unsubscribe(q)
        asyncio.run(run())

    def test_conflicting_registered_scene_remains_visible(self, client, projects_root):
        project=_make_project(projects_root,'conflict')
        _write_json(project/'artifacts'/'short_drama_art.json', {'scenes':[{'id':'S01','name':'甲'},{'id':'S01','name':'乙'}], 'props':[]})
        result=client.get('/api/project/conflict/resource-library').json()
        item=next(x for x in result['scenes'] if x.get('conflict'))
        assert item['name']=='S01'
        assert len(item['data']['records'])==2

    def test_character_thumbnail_respects_character_boundary(self, client, projects_root):
        project = _make_project(projects_root, 'thumbscope')
        first = project/'assets/images/characters/C01/a.png'; second = project/'assets/images/characters/C02/b.png'
        _write_png(first); _write_png(second)
        assert client.get('/thumb/thumbscope/assets/images/characters/C01/a.png', params={'character_id':'C01'}).status_code == 200
        assert client.get('/thumb/thumbscope/assets/images/characters/C02/b.png', params={'character_id':'C01'}).status_code == 403
        assert client.get('/thumb/thumbscope/assets/images/characters/C01/missing.png', params={'character_id':'C01'}).status_code == 404
        alias = first.parent/'alias.png'; alias.symlink_to(second)
        assert client.get('/thumb/thumbscope/assets/images/characters/C01/alias.png', params={'character_id':'C01'}).status_code == 403

    def test_board_state_marks_updated_shared_wardrobe_stale(self, client, projects_root):
        from lib.shared_resource_catalog import SharedResourceCatalog
        from lib.shared_resource_migration import migrate_project
        from lib.shared_resource_bindings import read_links
        p=_make_project(projects_root,'bindingstate')
        _write_json(p/'artifacts'/'short_drama_characters.json', {'characters':[{'id':'C01','name':'甲','outfits':[{'outfit_id':'coat','label':'外套'}]}]})
        c=SharedResourceCatalog(projects_root); migrate_project(p,c); link=read_links(p)[0]
        item=c.get_current(link['shared_id']); c.put_current({**item,'data':{'outfit_id':'coat','label':'新外套'}},item['revision'])
        state=client.get('/api/project/bindingstate/state').json()
        assert state['shared_resource_bindings'][0]['stale'] is True

    def test_media_and_thumbnail_reject_changed_bytes_after_state_read(self, client, projects_root):
        import hashlib
        p=_make_project(projects_root,'changed-image'); image=p/'assets/images/characters/C01/a.png'; _write_png(image)
        digest=hashlib.sha256(image.read_bytes()).hexdigest()
        url='assets/images/characters/C01/a.png'; params={'character_id':'C01','sha256':digest}
        assert client.get(f'/media/changed-image/{url}',params=params).status_code == 200
        assert client.get(f'/thumb/changed-image/{url}',params=params).status_code == 200
        _write_png(image,(10,150,80))
        assert client.get(f'/media/changed-image/{url}',params=params).status_code == 409
        assert client.get(f'/thumb/changed-image/{url}',params=params).status_code == 409

    def test_resource_history_shows_archived_revision(self, client, projects_root):
        from lib.shared_resource_catalog import SharedResourceCatalog
        p=_make_project(projects_root,'history-demo')
        _write_json(p/'artifacts'/'short_drama_outline.json',{'scenes':[{'id':'S01','name':'旧场景'}]})
        current=client.get('/api/project/history-demo/resource-library').json()['scenes'][0]
        c=SharedResourceCatalog(projects_root); source=c.get_current(current['id'])
        c.put_current({**source,'data':{'id':'S01','name':'新场景'}},source['revision'])
        response=client.get(f"/api/project/history-demo/resource-library/{current['id']}/history")
        assert response.status_code==200
        assert response.json()['history'][0]['data']['name']=='旧场景'
        assert (c.root/'archive'/'objects'/current['id']/(source['revision']+'.json')).exists()

    def test_archived_project_history_media_stays_bound_to_character(self, client, projects_root):
        import hashlib
        p=_make_project(projects_root,'historical-character'); image=p/'assets/images/characters/C01/front.png'; _write_png(image)
        digest=hashlib.sha256(image.read_bytes()).hexdigest()
        snapshot={'stage':'characters','timestamp':'2026-01-01T00:00:00Z','artifacts':{'short_drama_characters':{'characters':[{'id':'C01','name':'旧角色'}]},'short_drama_reference_assets':{'character_references':[{'character_id':'C01','shared_portraits':{'portrait_front':{'path':'assets/images/characters/C01/front.png','sha256':digest}}}]}}}
        _write_json(p/'history'/'old.json',snapshot)
        response=client.get('/api/project/historical-character/resource-library/project-history',params={'kind':'character','entity_id':'C01'})
        assert response.status_code==200
        record=response.json()['history'][0]; assert record['media'][0]['digest']==digest
        image.unlink()
        path=f"/api/project/historical-character/resource-library/project-history/media/{record['snapshot']}/{digest}"
        assert client.get(path,params={'kind':'character','entity_id':'C01'}).status_code==200
        assert client.get(path,params={'kind':'character','entity_id':'C02'}).status_code==404

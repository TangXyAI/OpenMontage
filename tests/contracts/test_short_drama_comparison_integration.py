from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def test_short_drama_assets_declares_approved_comparison_gate():
    manifest = yaml.safe_load((ROOT / "pipeline_defs/short-drama.yaml").read_text(encoding="utf-8"))
    stage = next(s for s in manifest["stages"] if s["name"] == "assets")
    assert "short_drama_comparison" in stage["tools_available"]
    sub = next(s for s in stage["sub_stages"] if s["name"] == "sample_comparison")
    assert sub["human_approval_default"] is True
    assert "short_drama_comparison" in sub["tools_available"]


def test_comparison_tool_refuses_missing_checkpoint_before_any_model_execution(tmp_path):
    from tools.enhancement.short_drama_comparison import ShortDramaComparison

    class Client:
        def upload_input_file(self, *args):
            raise AssertionError("must not upload unreviewed sample")

    result = ShortDramaComparison(client=Client()).execute({"project_dir": str(tmp_path), "route": "rife"})
    assert not result.success
    assert "checkpoint" in result.error


def test_free_comparison_refuses_remote_comfyui(tmp_path, monkeypatch):
    import tools.enhancement.short_drama_comparison as module
    monkeypatch.setattr(module, "require_reviewed_sample", lambda _: tmp_path / "sample.mp4")
    def must_not_run(*args):
        raise AssertionError("remote model execution must not be invoked")
    monkeypatch.setattr(module, "run_reviewed_comparison", must_not_run)
    class Client:
        server_url = "https://remote.example"
    result = module.ShortDramaComparison(client=Client()).execute({"project_dir": str(tmp_path), "route": "rife"})
    assert not result.success
    assert "local" in result.error.lower()

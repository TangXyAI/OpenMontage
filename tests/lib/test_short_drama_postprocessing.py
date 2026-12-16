import hashlib
import json
import shutil
import subprocess
from fractions import Fraction

import pytest

def test_24_to_30_uses_distinct_frames_from_interpolated_48fps_grid():
    from lib.short_drama_postprocessing import dense_frame_indices
    indices = dense_frame_indices(source_frames=73, source_fps=Fraction(24), target_fps=Fraction(30))
    assert len(indices) == 91
    assert indices[0] == 0 and indices[-1] == 144
    assert len(set(indices)) == len(indices)
    assert max(indices) < 145


def test_comparison_requires_the_approved_source_bytes(tmp_path):
    from lib.short_drama_postprocessing import validate_comparison_plan
    source = tmp_path / "source.mp4"
    source.write_bytes(b"approved footage")
    plan = {"approved": True, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", "realesrgan"]}
    validate_comparison_plan(plan, source)
    source.write_bytes(b"changed footage")
    with pytest.raises(ValueError, match="source"):
        validate_comparison_plan(plan, source)


def test_comparison_rejects_unapproved_or_incomplete_route_plan(tmp_path):
    from lib.short_drama_postprocessing import validate_comparison_plan
    source = tmp_path / "source.mp4"
    source.write_bytes(b"footage")
    plan = {"approved": False, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", "realesrgan"]}
    with pytest.raises(ValueError, match="approved"):
        validate_comparison_plan(plan, source)
    plan.update(approved=True, routes=["rife"])
    with pytest.raises(ValueError, match="routes"):
        validate_comparison_plan(plan, source)


def test_comparison_rejects_malformed_route_values(tmp_path):
    from lib.short_drama_postprocessing import validate_comparison_plan
    source = tmp_path / "source.mp4"
    source.write_bytes(b"footage")
    plan = {"approved": True, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", ["realesrgan"]]}
    with pytest.raises(ValueError, match="routes"):
        validate_comparison_plan(plan, source)


@pytest.mark.parametrize("route,model", [
    ("rife", "rife_v4.26.safetensors"),
    ("film", "film_net_fp16.safetensors"),
    ("realesrgan", "RealESRGAN_x4plus.pth"),
])
def test_comparison_workflow_uses_only_the_requested_installed_model(route, model):
    from lib.short_drama_postprocessing import build_comparison_workflow
    graph = build_comparison_workflow(route, "approved.mp4", "comparison/run", 24)
    loaders = [node for node in graph.values() if node["class_type"] in
               {"FrameInterpolationModelLoader", "UpscaleModelLoader"}]
    assert len(loaders) == 1
    assert loaders[0]["inputs"]["model_name"] == model
    assert graph["source"]["inputs"]["file"] == "approved.mp4"
    assert graph["video"]["inputs"]["fps"] == (48 if route != "realesrgan" else 24)
    # A silent intermediate forces an explicit, validated original-audio remux.
    assert "audio" not in graph["video"]["inputs"]


def test_comparison_workflow_rejects_unapproved_route():
    from lib.short_drama_postprocessing import build_comparison_workflow
    with pytest.raises(ValueError, match="route"):
        build_comparison_workflow("other", "approved.mp4", "comparison/run", 24)


def test_intermediate_runner_rejects_unapproved_source_before_upload(tmp_path):
    from lib.short_drama_postprocessing import run_comparison_intermediate
    source = tmp_path / "sample.mp4"
    source.write_bytes(b"source")

    class Client:
        def upload_input_file(self, *args):
            pytest.fail("unapproved source must not be uploaded")

    with pytest.raises(ValueError, match="approved"):
        run_comparison_intermediate({"approved": False}, source, "rife", 24,
                                    tmp_path / "intermediate.mp4", tmp_path, Client())


def test_intermediate_runner_preserves_source_and_uses_silent_graph(tmp_path):
    from lib.short_drama_postprocessing import run_comparison_intermediate
    source = tmp_path / "sample.mp4"
    source.write_bytes(b"source")
    plan = {"approved": True, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", "realesrgan"]}

    class Client:
        def upload_input_file(self, path, name):
            assert path == source
            return "uploaded.mp4"

        def generate(self, workflow, output_node, dest, **kwargs):
            assert workflow["source"]["inputs"]["file"] == "uploaded.mp4"
            assert "audio" not in workflow["video"]["inputs"]
            assert output_node == "output"
            dest.write_bytes(b"silent intermediate")
            return [dest]

    dest = tmp_path / "rife-intermediate.mp4"
    result = run_comparison_intermediate(plan, source, "rife", 24, dest, tmp_path, Client())
    assert result == dest
    assert dest.read_bytes() == b"silent intermediate"
    assert source.read_bytes() == b"source"


def test_intermediate_runner_rejects_invalid_fps_before_upload(tmp_path):
    from lib.short_drama_postprocessing import run_comparison_intermediate
    source = tmp_path / "sample.mp4"
    source.write_bytes(b"source")
    plan = {"approved": True, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", "realesrgan"]}

    class Client:
        def upload_input_file(self, *args):
            pytest.fail("invalid fps must not upload source")

    with pytest.raises(ValueError, match="fps"):
        run_comparison_intermediate(plan, source, "rife", 0,
                                    tmp_path / "intermediate.mp4", tmp_path, Client())


@pytest.mark.skipif(not shutil.which("ffmpeg") or not shutil.which("ffprobe"), reason="FFmpeg required")
def test_finish_interpolation_retains_audio_and_outputs_30fps(tmp_path):
    from lib.short_drama_postprocessing import finish_interpolation
    source, dense, out = (tmp_path / n for n in ("source.mp4", "dense.mp4", "finished.mp4"))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                    "testsrc2=size=64x64:rate=24:duration=1", "-f", "lavfi", "-i",
                    "sine=frequency=1000:sample_rate=48000:duration=1", "-c:v", "libx264",
                    "-c:a", "aac", "-shortest", str(source)], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                    "testsrc2=size=64x64:rate=48", "-frames:v", "47", "-c:v", "libx264", str(dense)], check=True)
    finish_interpolation(dense, source, out, source_frames=24)
    probe = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
        "stream=codec_type,r_frame_rate,nb_frames", "-of", "json", str(out)]))
    video = next(s for s in probe["streams"] if s["codec_type"] == "video")
    assert video["r_frame_rate"] == "30/1"
    assert int(video["nb_frames"]) == 30
    assert any(s["codec_type"] == "audio" for s in probe["streams"])


@pytest.mark.skipif(not shutil.which("ffmpeg") or not shutil.which("ffprobe"), reason="FFmpeg required")
def test_finish_interpolation_rejects_truncated_dense_grid(tmp_path):
    from lib.short_drama_postprocessing import finish_interpolation
    source, dense, out = (tmp_path / n for n in ("source.mp4", "dense.mp4", "finished.mp4"))
    for path, rate, count in ((source, 24, 24), (dense, 48, 3)):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                        f"testsrc2=size=64x64:rate={rate}", "-frames:v", str(count),
                        "-c:v", "libx264", str(path)], check=True)
    with pytest.raises(ValueError, match="frame"):
        finish_interpolation(dense, source, out, source_frames=24)
    assert not out.exists()


@pytest.mark.skipif(not shutil.which("ffmpeg") or not shutil.which("ffprobe"), reason="FFmpeg required")
def test_finish_upscale_creates_1080p_with_original_audio(tmp_path):
    from lib.short_drama_postprocessing import finish_upscale
    source, upscale, out = (tmp_path / n for n in ("source.mp4", "upscale.mp4", "finished.mp4"))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                    "testsrc2=size=96x54:rate=24", "-f", "lavfi", "-i",
                    "sine=frequency=1000:sample_rate=48000", "-frames:v", "4", "-c:v", "libx264",
                    "-c:a", "aac", str(source)], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                    "testsrc2=size=384x216:rate=24", "-frames:v", "4", "-c:v", "libx264", str(upscale)], check=True)
    finish_upscale(upscale, source, out, source_frames=4)
    probe = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
        "stream=codec_type,width,height,r_frame_rate,nb_frames", "-of", "json", str(out)]))
    video = next(s for s in probe["streams"] if s["codec_type"] == "video")
    assert (video["width"], video["height"], video["r_frame_rate"], int(video["nb_frames"])) == (1920, 1080, "24/1", 4)
    assert any(s["codec_type"] == "audio" for s in probe["streams"])


def test_resource_summary_reports_sampled_peaks_without_inventing_missing_values():
    from lib.short_drama_postprocessing import summarize_resources
    samples = [
        {"gpu_used_mib": 3200, "gpu_util_percent": 12, "ram_used_bytes": 1000},
        {"gpu_used_mib": 4100, "gpu_util_percent": 82, "ram_used_bytes": 1500},
        {"gpu_used_mib": None, "gpu_util_percent": None, "ram_used_bytes": 1200},
    ]
    summary = summarize_resources(samples)
    assert summary["gpu_used_peak_mib"] == 4100
    assert summary["gpu_util_peak_percent"] == 82
    assert summary["ram_used_peak_bytes"] == 1500
    assert summary["sample_count"] == 3
    assert summary["gpu_missing_samples"] == 1


def test_resource_summary_with_no_gpu_samples_keeps_gpu_unknown():
    from lib.short_drama_postprocessing import summarize_resources
    summary = summarize_resources([{"gpu_used_mib": None, "gpu_util_percent": None, "ram_used_bytes": 1}])
    assert summary["gpu_used_peak_mib"] is None
    assert summary["gpu_missing_samples"] == 1


def test_resource_summary_reports_baseline_and_observed_increase():
    from lib.short_drama_postprocessing import summarize_resources
    summary = summarize_resources([
        {"gpu_used_mib": 1000, "gpu_util_percent": 5, "ram_used_bytes": 2000},
        {"gpu_used_mib": 3000, "gpu_util_percent": 80, "ram_used_bytes": 3500},
    ])
    assert summary["gpu_used_initial_mib"] == 1000
    assert summary["gpu_used_increase_mib"] == 2000
    assert summary["ram_used_initial_bytes"] == 2000
    assert summary["ram_used_increase_bytes"] == 1500


def test_resource_monitor_samples_operation_and_records_wall_time():
    from lib.short_drama_postprocessing import ResourceMonitor
    with ResourceMonitor(sampler=lambda: {"gpu_used_mib": 10, "gpu_util_percent": 5,
                                           "ram_used_bytes": 500}, interval=0.01) as monitor:
        pass
    summary = monitor.summary()
    assert summary["sample_count"] >= 1
    assert summary["gpu_used_peak_mib"] == 10
    assert summary["wall_seconds"] >= 0


def test_project_gate_requires_reviewed_sample_bytes_and_comparison_approval(tmp_path):
    from lib.short_drama_postprocessing import require_reviewed_sample
    source = tmp_path / "sample.mp4"
    source.write_bytes(b"source")
    snapshot = tmp_path / "review.json"
    snapshot.write_text(json.dumps({"media_path": "sample.mp4", "media_sha256": hashlib.sha256(source.read_bytes()).hexdigest()}), encoding="utf-8")
    proposal = {"project_id": tmp_path.name, "pipeline_type": "short-drama", "stage": "proposal", "status": "completed", "human_approved": True,
                "metadata": {"partial_progress": {"user_approved_postprocessing_comparison": True}}}
    assets = {"project_id": tmp_path.name, "pipeline_type": "short-drama", "stage": "assets", "status": "in_progress",
              "metadata": {"partial_progress": {"sample_shot_approved": True},
                           "review_artifacts": {"sample_shot": {"path": "review.json", "sha256": hashlib.sha256(snapshot.read_bytes()).hexdigest()}}}}
    (tmp_path / "checkpoint_proposal.json").write_text(json.dumps(proposal), encoding="utf-8")
    (tmp_path / "checkpoint_assets.json").write_text(json.dumps(assets), encoding="utf-8")
    assert require_reviewed_sample(tmp_path) == source
    source.write_bytes(b"changed")
    with pytest.raises(ValueError, match="digest"):
        require_reviewed_sample(tmp_path)


def test_project_gate_refuses_failed_assets_checkpoint(tmp_path):
    from lib.short_drama_postprocessing import require_reviewed_sample
    proposal = {"project_id": tmp_path.name, "pipeline_type": "short-drama", "stage": "proposal", "status": "completed", "human_approved": True,
                "metadata": {"partial_progress": {"user_approved_postprocessing_comparison": True}}}
    assets = {"project_id": tmp_path.name, "pipeline_type": "short-drama", "stage": "assets", "status": "failed",
              "metadata": {"partial_progress": {"sample_shot_approved": True}}}
    (tmp_path / "checkpoint_proposal.json").write_text(json.dumps(proposal), encoding="utf-8")
    (tmp_path / "checkpoint_assets.json").write_text(json.dumps(assets), encoding="utf-8")
    with pytest.raises(ValueError, match="assets checkpoint status"):
        require_reviewed_sample(tmp_path)


def test_project_gate_refuses_unreviewed_sample(tmp_path):
    from lib.short_drama_postprocessing import require_reviewed_sample
    with pytest.raises(ValueError, match="checkpoint"):
        require_reviewed_sample(tmp_path)


def test_reviewed_comparison_records_source_output_model_and_resource_evidence(tmp_path, monkeypatch):
    import lib.short_drama_postprocessing as post
    source = tmp_path / "sample.mp4"
    source.write_bytes(b"source")
    monkeypatch.setattr(post, "require_reviewed_sample", lambda _: source)
    monkeypatch.setattr(post, "_probe_streams", lambda _: [{"codec_type": "video", "r_frame_rate": "24/1", "nb_read_frames": "24"}])
    def run(plan, source, route, fps, destination, project_dir, client, **kwargs):
        destination.write_bytes(b"intermediate")
        return destination
    def finish(dense, source, destination, *, source_frames):
        destination.write_bytes(b"processed")
        return destination
    monkeypatch.setattr(post, "run_comparison_intermediate", run)
    monkeypatch.setattr(post, "finish_interpolation", finish)
    monkeypatch.setattr(post, "_sample_resources", lambda: {"gpu_used_mib": 10, "gpu_util_percent": 4, "ram_used_bytes": 20})
    result = post.run_reviewed_comparison(tmp_path, "rife", object())
    report = json.loads((tmp_path / result["report_path"]).read_text(encoding="utf-8"))
    assert report["source_sha256"] == hashlib.sha256(b"source").hexdigest()
    assert report["output_sha256"] == hashlib.sha256(b"processed").hexdigest()
    assert report["model"] == "rife_v4.26.safetensors"
    assert report["resources"]["sample_count"] >= 1
    assert report["manual_review_required"] is True

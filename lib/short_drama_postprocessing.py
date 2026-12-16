"""Validation primitives for short-drama comparison plans.

These helpers do not submit workflows or mark any project asset approved.
"""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import threading
import time
import uuid
from fractions import Fraction
from pathlib import Path
from typing import Any, Mapping

MODEL_NAMES = {
    "rife": "rife_v4.26.safetensors",
    "film": "film_net_fp16.safetensors",
    "realesrgan": "RealESRGAN_x4plus.pth",
}


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def require_reviewed_sample(project_dir: Path) -> Path:
    """Bind comparison to the explicitly approved, unchanged project sample."""
    project = Path(project_dir).resolve()
    try:
        proposal = json.loads((project / "checkpoint_proposal.json").read_text(encoding="utf-8"))
        assets = json.loads((project / "checkpoint_assets.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError("required project checkpoint missing or invalid") from exc
    for stage, cp in (("proposal", proposal), ("assets", assets)):
        if cp.get("project_id") != project.name or cp.get("pipeline_type") != "short-drama" or cp.get("stage") != stage:
            raise ValueError("checkpoint identity mismatch")
    if (proposal.get("status") != "completed" or proposal.get("human_approved") is not True
            or proposal.get("metadata", {}).get("partial_progress", {}).get("user_approved_postprocessing_comparison") is not True):
        raise ValueError("comparison proposal checkpoint is not approved")
    if assets.get("status") not in {"in_progress", "awaiting_human", "completed"}:
        raise ValueError("assets checkpoint status does not permit comparison")
    metadata = assets.get("metadata", {})
    if metadata.get("partial_progress", {}).get("sample_shot_approved") is not True:
        raise ValueError("sample shot checkpoint is not approved")
    ref = metadata.get("review_artifacts", {}).get("sample_shot", {})
    def resolve_within(relative: Any) -> Path:
        if not isinstance(relative, str) or not relative:
            raise ValueError("checkpoint reference path missing")
        path = (project / relative).resolve()
        if not path.is_relative_to(project) or path == project:
            raise ValueError("checkpoint reference escapes project")
        return path
    snapshot_path = resolve_within(ref.get("path"))
    try:
        if _sha256_file(snapshot_path) != ref.get("sha256"):
            raise ValueError("sample snapshot digest mismatch")
        snapshot = json.loads(snapshot_path.read_text(encoding="utf-8"))
        source = resolve_within(snapshot.get("media_path"))
        if _sha256_file(source) != snapshot.get("media_sha256"):
            raise ValueError("sample media digest mismatch")
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError("sample checkpoint reference invalid") from exc
    return source


def summarize_resources(samples: list[Mapping[str, Any]]) -> dict[str, Any]:
    """Summarize observed system-wide values; missing samples stay unknown."""
    def peak(key: str) -> int | float | None:
        values = [row[key] for row in samples if isinstance(row.get(key), (int, float))]
        return max(values) if values else None

    def initial(key: str) -> int | float | None:
        value = samples[0].get(key) if samples else None
        return value if isinstance(value, (int, float)) else None

    def increase(key: str) -> int | float | None:
        first, highest = initial(key), peak(key)
        return highest - first if first is not None and highest is not None else None

    return {
        "sample_count": len(samples),
        "gpu_used_peak_mib": peak("gpu_used_mib"),
        "gpu_used_initial_mib": initial("gpu_used_mib"),
        "gpu_used_increase_mib": increase("gpu_used_mib"),
        "gpu_util_peak_percent": peak("gpu_util_percent"),
        "ram_used_peak_bytes": peak("ram_used_bytes"),
        "ram_used_initial_bytes": initial("ram_used_bytes"),
        "ram_used_increase_bytes": increase("ram_used_bytes"),
        "gpu_missing_samples": sum(row.get("gpu_used_mib") is None for row in samples),
        "measurement_scope": "system_wide_observed_samples",
    }


def _sample_resources() -> dict[str, Any]:
    """Read system-wide GPU 0 and RAM; unsupported sensors are reported missing."""
    sample = {"gpu_used_mib": None, "gpu_util_percent": None, "ram_used_bytes": None}
    try:
        data = subprocess.run([
            "nvidia-smi", "--id=0", "--query-gpu=memory.used,utilization.gpu",
            "--format=csv,noheader,nounits",
        ], capture_output=True, text=True, check=True, timeout=3)
        memory, utilization = data.stdout.strip().splitlines()[0].split(",")
        sample.update(gpu_used_mib=int(memory.strip()), gpu_util_percent=int(utilization.strip()))
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        pass
    try:
        import psutil
        sample["ram_used_bytes"] = int(psutil.virtual_memory().used)
    except ImportError:
        if __import__("os").name == "nt":
            import ctypes

            class MemoryStatus(ctypes.Structure):
                _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [
                    (name, ctypes.c_ulonglong) for name in
                    ("total_phys", "avail_phys", "total_page", "avail_page", "total_virtual", "avail_virtual", "avail_extended")
                ]
            status = MemoryStatus()
            status.length = ctypes.sizeof(status)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                sample["ram_used_bytes"] = status.total_phys - status.avail_phys
    return sample


class ResourceMonitor:
    """Sample shared hardware in the background during a single operation."""

    def __init__(self, sampler=None, interval: float = 1.0):
        if interval <= 0:
            raise ValueError("sampling interval must be positive")
        self.sampler = sampler or _sample_resources
        self.interval = interval
        self.samples: list[dict[str, Any]] = []
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._started = 0.0
        self._elapsed = 0.0

    def _sample(self) -> None:
        try:
            self.samples.append(dict(self.sampler()))
        except Exception:
            self.samples.append({"gpu_used_mib": None, "gpu_util_percent": None, "ram_used_bytes": None})

    def __enter__(self):
        self._started = time.monotonic()
        self._sample()
        def poll():
            while not self._stop.wait(self.interval):
                self._sample()
        self._thread = threading.Thread(target=poll, daemon=True)
        self._thread.start()
        return self

    def __exit__(self, *_args):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=5)
        self._elapsed = time.monotonic() - self._started

    def summary(self) -> dict[str, Any]:
        return {**summarize_resources(self.samples), "wall_seconds": round(self._elapsed, 3),
                "sampling_interval_seconds": self.interval}


def _probe_streams(path: Path) -> list[dict[str, Any]]:
    result = subprocess.run([
        "ffprobe", "-v", "error", "-count_frames", "-show_entries",
        "stream=codec_type,r_frame_rate,nb_read_frames,width,height", "-of", "json", str(path),
    ], check=True, capture_output=True)
    return json.loads(result.stdout)["streams"]


def build_comparison_workflow(route: str, input_name: str, output_prefix: str, source_fps: float) -> dict[str, Any]:
    """Build a ComfyUI graph for a silent, same-source comparison intermediate.

    Interpolation output is the full 2x grid. Timing conversion and original
    audio remux must be done and validated separately, before it can be used.
    """
    if route not in MODEL_NAMES:
        raise ValueError("unsupported comparison route")
    if not input_name or not output_prefix or source_fps <= 0:
        raise ValueError("input, output and source fps are required")
    interpolation = route in {"rife", "film"}
    graph = {
        "source": {"class_type": "LoadVideo", "inputs": {"file": input_name}},
        "components": {"class_type": "GetVideoComponents", "inputs": {"video": ["source", 0]}},
        "model": {
            "class_type": "FrameInterpolationModelLoader" if interpolation else "UpscaleModelLoader",
            "inputs": {"model_name": MODEL_NAMES[route]},
        },
        "process": {
            "class_type": "FrameInterpolate" if interpolation else "ImageUpscaleWithModel",
            "inputs": ({"interp_model": ["model", 0], "images": ["components", 0], "multiplier": 2}
                       if interpolation else {"upscale_model": ["model", 0], "image": ["components", 0]}),
        },
        "video": {"class_type": "CreateVideo", "inputs": {
            "images": ["process", 0], "fps": float(source_fps) * (2 if interpolation else 1),
            "bit_depth": "auto", "color_space": "sRGB", "chroma_subsampling": "auto", "codec": "none",
        }},
        "output": {"class_type": "SaveVideo", "inputs": {
            "filename_prefix": output_prefix, "format": "auto", "format.codec": "auto",
            "codec": "auto", "video": ["video", 0],
        }},
    }
    return graph


def dense_frame_indices(*, source_frames: int, source_fps: Fraction, target_fps: Fraction) -> list[int]:
    """Pick output times from a 2x interpolated grid without repeating frames.

    The last input frame has no successor, so callers must still check the
    encoded output's duration and tail against the original media.
    """
    source_fps, target_fps = Fraction(source_fps), Fraction(target_fps)
    if source_frames < 2 or source_fps <= 0 or not source_fps < target_fps <= 2 * source_fps:
        raise ValueError("invalid source frames or interpolation rates")
    output_frames = round(Fraction(source_frames) * target_fps / source_fps)
    grid_size = 2 * source_frames - 1
    indices = [round(Fraction(i) * 2 * source_fps / target_fps) for i in range(output_frames)]
    if not indices or indices[-1] >= grid_size or len(set(indices)) != len(indices):
        raise ValueError("interpolated grid cannot cover requested output without duplicates")
    return indices


def validate_comparison_plan(plan: Mapping[str, Any], source: Path) -> None:
    """Check that a comparison plan approves the exact source and three routes."""
    if plan.get("approved") is not True:
        raise ValueError("comparison plan must be approved")
    routes = plan.get("routes")
    if (not isinstance(routes, list) or len(routes) != 3
            or not all(isinstance(route, str) for route in routes)
            or set(routes) != {"rife", "film", "realesrgan"}):
        raise ValueError("comparison plan must contain exactly the three approved routes")
    digest = hashlib.sha256()
    try:
        with Path(source).open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
    except OSError as exc:
        raise ValueError("source is not readable") from exc
    if digest.hexdigest() != plan.get("source_sha256"):
        raise ValueError("source does not match the approved digest")


def run_comparison_intermediate(
    plan: Mapping[str, Any], source: Path, route: str, source_fps: float,
    destination: Path, project_dir: Path, client: Any, *, provenance: dict[str, Any] | None = None,
) -> Path:
    """Generate a silent intermediate; callers must enforce project gates.

    This is deliberately not a delivery operation: timestamps, audio, resource
    monitoring, provenance, and the approved checkpoint are the caller's duty.
    """
    source, destination, project_dir = Path(source).resolve(), Path(destination).resolve(), Path(project_dir).resolve()
    validate_comparison_plan(plan, source)
    if route not in MODEL_NAMES:
        raise ValueError("unsupported comparison route")
    if not isinstance(source_fps, (int, float)) or not 0 < source_fps <= 120:
        raise ValueError("invalid source fps")
    if not source.is_relative_to(project_dir) or not destination.is_relative_to(project_dir):
        raise ValueError("source and destination must be within project")
    if destination.exists() or destination == source:
        raise ValueError("destination already exists")
    if destination.suffix.lower() != ".mp4":
        raise ValueError("intermediate must be mp4")
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(f".{destination.stem}-{uuid.uuid4().hex}.partial.mp4")
    try:
        name = client.upload_input_file(source, f"{uuid.uuid4().hex}{source.suffix}")
        workflow = build_comparison_workflow(route, name, f"om_comparison/{route}/{uuid.uuid4().hex}", source_fps)
        if provenance is not None:
            from tools._comfyui.metadata import workflow_hash
            provenance.update(workflow=workflow, workflow_sha256=workflow_hash(workflow))
        outputs = client.generate(workflow, output_node="output", dest=temporary, timeout=7200, interval=10)
        if provenance is not None:
            provenance["comfy_timing"] = getattr(client, "last_timing", None)
        if len(outputs) != 1 or Path(outputs[0]).resolve() != temporary or not temporary.is_file() or temporary.stat().st_size == 0:
            raise ValueError("workflow did not produce a single nonempty intermediate")
        validate_comparison_plan(plan, source)
        with temporary.open("rb") as incoming, destination.open("xb") as outgoing:
            shutil.copyfileobj(incoming, outgoing)
        return destination
    finally:
        temporary.unlink(missing_ok=True)


def finish_interpolation(dense: Path, source: Path, destination: Path, *, source_frames: int) -> Path:
    """Select a 30 fps grid from a silent 48 fps intermediate and remux audio.

    This helper is restricted to the 24 fps short-drama sample contract.
    Production callers must still validate input media, sync, and approvals.
    """
    dense, source, destination = Path(dense).resolve(), Path(source).resolve(), Path(destination).resolve()
    if destination.exists() or destination in {dense, source}:
        raise ValueError("destination already exists or is an input")
    if source_frames > 360:
        raise ValueError("sample exceeds 15 seconds")
    indices = dense_frame_indices(source_frames=source_frames, source_fps=Fraction(24), target_fps=Fraction(30))
    source_streams = _probe_streams(source)
    dense_streams = _probe_streams(dense)
    source_video = next((s for s in source_streams if s["codec_type"] == "video"), {})
    dense_video = next((s for s in dense_streams if s["codec_type"] == "video"), {})
    if (source_video.get("r_frame_rate") != "24/1" or int(source_video.get("nb_read_frames", 0)) != source_frames
            or dense_video.get("r_frame_rate") != "48/1"
            or int(dense_video.get("nb_read_frames", 0)) != 2 * source_frames - 1):
        raise ValueError("source or dense grid frame count/rate mismatch")
    expression = "+".join(f"eq(n\\,{index})" for index in indices)
    filter_graph = f"select='{expression}',setpts=N/(30*TB)"
    temporary = destination.with_name(f".{destination.stem}-{uuid.uuid4().hex}.partial.mp4")
    try:
        subprocess.run([
            "ffmpeg", "-v", "error", "-n", "-i", str(dense), "-i", str(source),
            "-map", "0:v:0", "-map", "1:a:0?", "-vf", filter_graph,
            "-frames:v", str(len(indices)), "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-t", str(len(indices) / 30), str(temporary),
        ], check=True, capture_output=True)
        if not temporary.is_file() or temporary.stat().st_size == 0:
            raise ValueError("ffmpeg produced an empty output")
        streams = _probe_streams(temporary)
        video = next((s for s in streams if s["codec_type"] == "video"), {})
        if (video.get("r_frame_rate") != "30/1" or int(video.get("nb_read_frames", 0)) != len(indices)
                or any(s["codec_type"] == "audio" for s in source_streams) != any(s["codec_type"] == "audio" for s in streams)):
            raise ValueError("output frame count/rate or audio mismatch")
        with temporary.open("rb") as incoming, destination.open("xb") as outgoing:
            shutil.copyfileobj(incoming, outgoing)
        return destination
    finally:
        temporary.unlink(missing_ok=True)


def finish_upscale(upscaled: Path, source: Path, destination: Path, *, source_frames: int) -> Path:
    """Fit a silent 4x upscale to 1080p at source fps and remux source audio."""
    upscaled, source, destination = Path(upscaled).resolve(), Path(source).resolve(), Path(destination).resolve()
    if destination.exists() or destination in {upscaled, source}:
        raise ValueError("destination already exists or is an input")
    if not 1 <= source_frames <= 360:
        raise ValueError("invalid sample frame count")
    source_streams, upscaled_streams = _probe_streams(source), _probe_streams(upscaled)
    source_video = next((s for s in source_streams if s["codec_type"] == "video"), {})
    upscaled_video = next((s for s in upscaled_streams if s["codec_type"] == "video"), {})
    if (source_video.get("r_frame_rate") != "24/1" or upscaled_video.get("r_frame_rate") != "24/1"
            or int(source_video.get("nb_read_frames", 0)) != source_frames
            or int(upscaled_video.get("nb_read_frames", 0)) != source_frames):
        raise ValueError("source or upscale frame count/rate mismatch")
    temporary = destination.with_name(f".{destination.stem}-{uuid.uuid4().hex}.partial.mp4")
    try:
        subprocess.run([
            "ffmpeg", "-v", "error", "-n", "-i", str(upscaled), "-i", str(source),
            "-map", "0:v:0", "-map", "1:a:0?", "-vf",
            "scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2",
            "-frames:v", str(source_frames), "-r", "24", "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-t", str(source_frames / 24), str(temporary),
        ], check=True, capture_output=True)
        streams = _probe_streams(temporary)
        video = next((s for s in streams if s["codec_type"] == "video"), {})
        if (video.get("r_frame_rate") != "24/1" or int(video.get("nb_read_frames", 0)) != source_frames
                or (video.get("width"), video.get("height")) != (1920, 1080)
                or any(s["codec_type"] == "audio" for s in source_streams) != any(s["codec_type"] == "audio" for s in streams)):
            raise ValueError("output frame count, size, rate or audio mismatch")
        with temporary.open("rb") as incoming, destination.open("xb") as outgoing:
            shutil.copyfileobj(incoming, outgoing)
        return destination
    finally:
        temporary.unlink(missing_ok=True)


def run_reviewed_comparison(project_dir: Path, route: str, client: Any) -> dict[str, Any]:
    """Run one approved comparison without replacing its source project asset."""
    project = Path(project_dir).resolve()
    if route not in MODEL_NAMES:
        raise ValueError("unsupported comparison route")
    source = require_reviewed_sample(project)
    source_sha = _sha256_file(source)
    streams = _probe_streams(source)
    video = next((item for item in streams if item.get("codec_type") == "video"), {})
    if video.get("r_frame_rate") != "24/1":
        raise ValueError("comparison source must be 24 fps")
    frames = int(video.get("nb_read_frames", 0))
    if not 2 <= frames <= 360:
        raise ValueError("comparison source must contain 2 to 360 frames")
    run_dir = project / "artifacts" / "postprocessing-comparison" / f"{route}-{uuid.uuid4().hex}"
    run_dir.mkdir(parents=True)
    intermediate = run_dir / "silent-intermediate.mp4"
    output = run_dir / "comparison.mp4"
    report_path = run_dir / "report.json"
    actual_workflow: dict[str, Any] = {}
    plan = {"approved": True, "source_sha256": source_sha, "routes": list(MODEL_NAMES)}
    report: dict[str, Any] = {
        "route": route, "model": MODEL_NAMES[route], "model_sha256": None,
        "source_path": source.relative_to(project).as_posix(), "source_sha256": source_sha,
        "source_frames": frames, "manual_review_required": True,
        "sync_status": "not_yet_reviewed", "status": "in_progress",
    }
    monitor = ResourceMonitor()
    try:
        with monitor:
            run_comparison_intermediate(plan, source, route, 24, intermediate, project, client, provenance=actual_workflow)
            if route == "realesrgan":
                finish_upscale(intermediate, source, output, source_frames=frames)
            else:
                finish_interpolation(intermediate, source, output, source_frames=frames)
        if require_reviewed_sample(project) != source or _sha256_file(source) != source_sha:
            raise ValueError("reviewed sample changed during comparison")
        report.update(status="generated_pending_review", output_path=output.relative_to(project).as_posix(),
                      output_sha256=_sha256_file(output), intermediate_path=intermediate.relative_to(project).as_posix(),
                      intermediate_sha256=_sha256_file(intermediate), workflow=actual_workflow)
    except Exception as exc:
        report.update(status="failed", error=f"{type(exc).__name__}: {exc}", workflow=actual_workflow)
        raise
    finally:
        report["resources"] = monitor.summary()
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"report_path": report_path.relative_to(project).as_posix(), **report}

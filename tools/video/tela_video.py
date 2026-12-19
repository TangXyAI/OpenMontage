"""Local MiniMax H3 video generation through the tela executable."""
from __future__ import annotations

import os
import math
import hashlib
import json
import re
from pathlib import Path
import shutil
import subprocess
import time
from typing import Any

from lib.h3_prompt_review import h3_tool_review_errors
from tools.base_tool import BaseTool, ToolResult, ToolRuntime, ToolStability, ToolStatus, ToolTier

DEFAULT_CHECKPOINT = "Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors"
PI_H3_CHECKPOINT = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
PI_H3_ADAPTER = "pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors"
LATENT_MODELS = {
    "3d_conv_v1": "minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors",
    "lms_v01": "h3_upscaler_lms_v0.1.safetensors",
}


def _executable() -> str | None:
    configured = os.environ.get("OPENMONTAGE_TELA_EXECUTABLE")
    if configured:
        return configured if Path(configured).is_file() else shutil.which(configured)
    return shutil.which("tela")


def _roots() -> list[Path]:
    roots = [Path(os.environ.get("TELA_MODELS") or Path.home() / ".tela" / "models")]
    comfy = os.environ.get("COMFYUI_MODELS", "")
    if comfy.lower() != "off":
        candidates = [Path(comfy)] if comfy else [Path.home() / "ComfyUI" / "models", Path.home() / "Documents" / "ComfyUI" / "models"]
        for path in candidates:
            if (path / "ComfyUI" / "models").is_dir(): path = path / "ComfyUI" / "models"
            elif (path / "models").is_dir(): path = path / "models"
            roots.append(path)
    return roots


def _checkpoint(value: str) -> Path | None:
    path = Path(value).expanduser()
    if path.is_absolute() or path.parent != Path("."):
        return path.resolve() if path.is_file() else None
    for root in _roots():
        for candidate in (root / "diffusion_models" / value, root / "checkpoints" / value, root / value):
            if candidate.is_file(): return candidate.resolve()
    return None


def list_checkpoints() -> list[str]:
    """List local candidate weights; tela must validate actual compatibility."""
    found: dict[str, None] = {}
    for root in _roots():
        for folder in (root / "diffusion_models", root / "checkpoints"):
            if folder.is_dir():
                for path in sorted(folder.glob("*.safetensors")):
                    found.setdefault(path.name, None)
    return list(found)


def _adapter(name: str) -> Path | None:
    value = Path(name).expanduser()
    if value.is_absolute() or value.parent != Path("."):
        return value.resolve() if value.is_file() else None
    for root in _roots():
        for path in (root / "loras" / name, root / "diffusion_models" / name):
            if path.is_file(): return path.resolve()
    return None


def _latent_upscale_spec(inputs: dict[str, Any], *, pi_mode: bool, facefix: bool) -> tuple[str, dict[str, Any]]:
    config = inputs.get("latent_upscale")
    if config is None: return "", {}
    if not isinstance(config, dict): raise ValueError("latent_upscale must be an object")
    if facefix or inputs.get("operation") in {"video_edit", "create_refmod"}:
        raise ValueError("latent_upscale cannot be combined with FaceFix or this operation")
    allowed = {"model", "mode", "target_width", "target_height", "stage1_steps", "stage2_steps", "denoise"}
    if set(config) - allowed: raise ValueError("latent_upscale contains unsupported fields")
    model = config.get("model")
    if not isinstance(model, str) or not model.strip(): raise ValueError("latent_upscale.model is required")
    model_name = LATENT_MODELS.get(model, model)
    if 'taomate' in model_name.lower() or 'refvsr' in model_name.lower() or Path(model_name).name.lower() == 'upsampler.safetensors':
        raise ValueError("TaoMate-RefVSR requires a distinct adapter and is not supported by this latent_upscale contract")
    model_path = Path(model_name).expanduser()
    if model_path.is_absolute() or model_path.parent != Path('.'):
        found = model_path if model_path.is_file() else None
    else:
        found = next((root / 'latent_upscale_models' / model_name for root in _roots() if (root / 'latent_upscale_models' / model_name).is_file()), None)
    if found is None or found.suffix.lower() != '.safetensors': raise ValueError(f"latent upscaler model not found or unsupported: {model_name}")
    found = found.resolve()
    width, height = config.get('target_width'), config.get('target_height')
    if any(isinstance(v, bool) or not isinstance(v, int) or v <= 0 or v % 32 for v in (width, height)):
        raise ValueError("latent target width and height must be positive multiples of 32")
    base_width, base_height = inputs.get('width'), inputs.get('height')
    if any(isinstance(v, bool) or not isinstance(v, int) or v <= 0 or v % 32 for v in (base_width, base_height)):
        raise ValueError("base width and height must be positive multiples of 32")
    if not base_width or not base_height or width <= base_width or height <= base_height:
        raise ValueError("latent target dimensions must exceed explicitly supplied base width and height")
    mode = config.get('mode', 'split')
    parts = [str(found)]
    if mode == 'split':
        s1, s2 = config.get('stage1_steps'), config.get('stage2_steps')
        if any(isinstance(v, bool) or not isinstance(v, int) or v <= 0 for v in (s1, s2)):
            raise ValueError("split stage steps must be positive integers")
        steps = inputs.get('num_inference_steps', 4 if pi_mode else None)
        if not steps or s1 + s2 != steps: raise ValueError("split stage steps must sum to num_inference_steps")
        if config.get('denoise') is not None: raise ValueError("split mode does not accept denoise")
        parts.append(f"{s1}+{s2}")
    elif mode == 'refine':
        if config.get('stage1_steps') is not None or config.get('stage2_steps') is not None:
            raise ValueError("refine mode derives stage steps; do not supply split steps")
        denoise = config.get('denoise')
        if isinstance(denoise, bool) or not isinstance(denoise, (float, int)) or not math.isfinite(denoise) or not 0 < denoise <= 1:
            raise ValueError("refine denoise must be in (0, 1]")
        parts.append(f"denoise={denoise:g}")
    elif mode == 'upscale_only':
        if pi_mode: raise ValueError("upscale_only cannot be combined with pi-H3 DWD")
        if any(config.get(key) is not None for key in ('stage1_steps', 'stage2_steps', 'denoise')):
            raise ValueError("upscale_only does not accept sampling steps or denoise")
    else:
        raise ValueError("latent_upscale.mode must be split, refine or upscale_only")
    parts.append(f"size={width}x{height}")
    digest = hashlib.sha256()
    with found.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''): digest.update(block)
    return ':'.join(parts), {**config, 'model_path': str(found), 'model_sha256': digest.hexdigest()}


def _video_has_audio(path: str) -> bool:
    probe = shutil.which("ffprobe")
    if not probe: raise ValueError("ffprobe is required to inspect reference video audio")
    try:
        result = subprocess.run([probe, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "json", path], capture_output=True, text=True, timeout=30, check=False)
        if result.returncode: raise ValueError("ffprobe failed to inspect reference video audio")
        return bool(json.loads(result.stdout).get("streams", []))
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError) as exc:
        raise ValueError(f"Cannot inspect reference video audio: {exc}") from exc


def _video_info(path: str) -> dict[str, Any]:
    probe = shutil.which("ffprobe")
    if not probe: raise ValueError("ffprobe is required to validate the FaceFix canvas")
    try:
        result = subprocess.run([probe, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_frames,r_frame_rate", "-of", "json", path], capture_output=True, text=True, timeout=30, check=False)
        if result.returncode: raise ValueError("ffprobe failed to inspect the FaceFix canvas")
        stream = json.loads(result.stdout)["streams"][0]
        numerator, denominator = str(stream['r_frame_rate']).split('/')
        return {'width': int(stream['width']), 'height': int(stream['height']), 'frames': int(stream['nb_frames']), 'fps': int(numerator) / int(denominator)}
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError, KeyError, IndexError, TypeError, ZeroDivisionError) as exc:
        raise ValueError(f"Cannot inspect FaceFix canvas: {exc}") from exc


def _supports_spectral(executable: str, mode: str) -> bool:
    try:
        result = subprocess.run([executable, '--help'], capture_output=True, text=True, errors='replace', timeout=10, check=False)
        help_text = result.stdout + result.stderr
        if result.returncode != 0 or '--spectral' not in help_text:
            return False
        return mode == 'on' or bool(re.search(r'--spectral[^\r\n]*\bspeed\b', help_text))
    except (OSError, subprocess.TimeoutExpired):
        return False


class TelaVideo(BaseTool):
    name = "tela_video"
    version = "0.1.0"
    tier = ToolTier.GENERATE
    capability = "video_generation"
    provider = "tela"
    runtime = ToolRuntime.LOCAL_GPU
    stability = ToolStability.EXPERIMENTAL
    agent_skills = ["tela", "minimax-h3"]
    capabilities = ["text_to_video", "image_to_video", "reference_to_video", "video_to_video_reference"]
    supports = {"reference_image": True, "image_to_video": True, "reference_to_video": True, "local_gpu": True, "offline": True, "native_audio": True}
    best_for = ["local MiniMax H3 generation with mixed references and RefMods"]
    install_instructions = "Install tela and its CUDA dependencies; set OPENMONTAGE_TELA_EXECUTABLE if tela is not on PATH, and configure TELA_MODELS or COMFYUI_MODELS."
    input_schema = {"type": "object", "properties": {
        "operation": {"type": "string", "enum": ["text_to_video", "image_to_video", "reference_to_video", "video_to_video_reference", "video_edit", "create_refmod"]},
        "tela_mode": {"type": "string", "enum": ["standard", "pi_h3_1_5_dwd"], "default": "standard"},
        "prompt": {"type": "string"}, "checkpoint_name": {"type": "string", "default": DEFAULT_CHECKPOINT},
        "reference_image_path": {"type": "string"},
        "reference_image_paths": {"type": "array", "items": {"type": "string"}},
        "reference_video_path": {"type": "string"}, "reference_audio_path": {"type": "string"},
        "reference_video_paths": {"type": "array", "items": {"type": "string"}},
        "reference_audio_paths": {"type": "array", "items": {"type": "string"}},
        "refmod_paths": {"type": "array", "items": {"type": "string"}},
        "refmod_labels": {"type": "array", "items": {"type": "string"}},
        "refmod_assets": {"type": "array", "items": {"type": "object"}},
        "reference_video_has_audio": {"type": "array", "items": {"type": "boolean"}},
        "tela_mixed_references": {"type": "boolean"},
        "num_frames": {"type": "integer"}, "duration": {"type": "number"},
        "width": {"type": "integer"}, "height": {"type": "integer"},
        "seed": {"type": "integer"}, "num_inference_steps": {"type": "integer"},
        "audio_mode": {"type": "string", "enum": ["none", "generate", "forced"]},
        "facefix": {"type": "boolean"}, "canvas_path": {"type": "string"},
        "facefix_mask_path": {"type": "string"}, "facefix_denoise": {"type": "number", "default": 0.65},
        "latent_upscale": {"type": "object", "description": "Structured H3 split/refine/upscale-only latent upscaler configuration."},
        "spectral": {"type": "string", "enum": ["off", "on", "speed"], "default": "off"},
        "output_path": {"type": "string"}, "h3_prompt_review": {"type": "object"},
    }}

    def get_status(self) -> ToolStatus:
        if not _executable(): return ToolStatus.UNAVAILABLE
        for root in _roots():
            for folder in (root / "diffusion_models", root / "checkpoints"):
                if folder.is_dir() and next(folder.glob("*.safetensors"), None): return ToolStatus.AVAILABLE
        return ToolStatus.UNAVAILABLE

    def execute(self, inputs: dict[str, Any]) -> ToolResult:
        started = time.monotonic()
        exe = _executable()
        if not exe:
            return ToolResult(success=False, error="tela executable not found. " + self.install_instructions)
        operation = inputs.get("operation", "text_to_video")
        mode = inputs.get("tela_mode", "standard")
        if mode not in {"standard", "pi_h3_1_5_dwd"}:
            return ToolResult(success=False, error=f"Unsupported tela_mode: {mode}")
        pi_mode = mode == "pi_h3_1_5_dwd"
        facefix = operation == "video_edit" and inputs.get("facefix") is True
        spectral = inputs.get("spectral", "off")
        if spectral not in ("off", "on", "speed"):
            return ToolResult(success=False, error="spectral must be off, on or speed")
        if spectral != "off" and (inputs.get("latent_upscale") is not None or facefix or operation in {"video_edit", "create_refmod"}):
            return ToolResult(success=False, error="spectral cannot be combined with latent upscaling, FaceFix or this operation")
        if spectral != "off" and not _supports_spectral(exe, spectral):
            return ToolResult(success=False, error="spectral is unavailable in the selected tela executable")
        if inputs.get("facefix") and not facefix:
            return ToolResult(success=False, error="FaceFix requires operation=video_edit")
        if not facefix and any(inputs.get(key) is not None for key in ("canvas_path", "facefix_mask_path", "facefix_denoise")):
            return ToolResult(success=False, error="FaceFix canvas, mask and denoise require operation=video_edit and facefix=true")
        if pi_mode and operation not in {"text_to_video", "image_to_video", "reference_to_video", "video_edit"}:
            return ToolResult(success=False, error="Unsupported pi-H3 operation: use text, one first frame, or experimental image Ref2VA")
        if pi_mode and (inputs.get("reference_video_path") or inputs.get("reference_video_paths") or inputs.get("reference_audio_path") or inputs.get("reference_audio_paths") or inputs.get("refmod_paths") or inputs.get("refmod_assets")):
            return ToolResult(success=False, error="pi-H3 experimental mode currently supports image references only")
        if pi_mode and operation == "image_to_video" and (not inputs.get("reference_image_path") or inputs.get("reference_image_paths")):
            return ToolResult(success=False, error="pi-H3 image_to_video requires exactly one reference_image_path as first frame")
        if pi_mode and operation == "text_to_video" and (inputs.get("reference_image_path") or inputs.get("reference_image_paths")):
            return ToolResult(success=False, error="pi-H3 text_to_video does not accept image references")
        if pi_mode and operation == "reference_to_video" and not (inputs.get("reference_image_path") or inputs.get("reference_image_paths")):
            return ToolResult(success=False, error="Experimental pi-H3 reference_to_video requires at least one image reference")
        if pi_mode and inputs.get("num_inference_steps", 4) != 4:
            return ToolResult(success=False, error="pi-H3 1.5 uses the 4-step adapter; num_inference_steps must be 4")
        try:
            latent_spec, latent_meta = _latent_upscale_spec(inputs, pi_mode=pi_mode, facefix=facefix)
        except (ValueError, OSError) as exc:
            return ToolResult(success=False, error=f"Invalid latent upscaler: {exc}")
        if operation not in {"text_to_video", "image_to_video", "reference_to_video", "video_to_video_reference", "video_edit", "create_refmod"}:
            return ToolResult(success=False, error=f"Unsupported tela operation: {operation}")
        if operation == "video_edit" and not facefix:
            return ToolResult(success=False, error="video_edit currently supports facefix=true only")
        if facefix:
            for field in ("canvas_path", "facefix_mask_path"):
                if not inputs.get(field) or not Path(str(inputs[field])).is_file():
                    return ToolResult(success=False, error=f"FaceFix requires an existing {field}")
            denoise = inputs.get("facefix_denoise", 0.65)
            if isinstance(denoise, bool) or not isinstance(denoise, (int, float)) or not math.isfinite(denoise) or not 0 < denoise <= 1:
                return ToolResult(success=False, error="facefix_denoise must be in (0, 1]")
            if inputs.get("audio_mode") is not None or inputs.get("width") or inputs.get("height") or inputs.get("duration"):
                return ToolResult(success=False, error="FaceFix preserves canvas size and audio; omit audio_mode, width, height and duration")
            try: info = _video_info(str(inputs["canvas_path"]))
            except ValueError as exc: return ToolResult(success=False, error=str(exc))
            if info['fps'] != 24.0 or inputs.get('num_frames') != info['frames'] or info['width'] % 32 or info['height'] % 32:
                return ToolResult(success=False, error="FaceFix requires full canvas frame count, 24 fps and dimensions divisible by 32")
        for key in ("reference_image_url", "reference_image_urls", "reference_video_url", "reference_video_urls", "reference_audio_url", "reference_audio_urls", "video_path"):
            if inputs.get(key): return ToolResult(success=False, error=f"{key} is not supported by tela_video; provide local reference paths and refmod_paths")
        output = inputs.get("output_path")
        if not output:
            return ToolResult(success=False, error="output_path is required")
        target = Path(str(output)).expanduser().resolve()
        if target.exists():
            return ToolResult(success=False, error="Output already exists; choose a new output_path")
        if target.suffix.lower() != (".safetensors" if operation == "create_refmod" else ".mp4"):
            return ToolResult(success=False, error="Output must be .safetensors for RefMod creation or .mp4 for video")
        refs = []
        for singular, plural in (("reference_image_path", "reference_image_paths"), ("reference_video_path", "reference_video_paths"), ("reference_audio_path", "reference_audio_paths")):
            values = inputs.get(plural) or []
            if not isinstance(values, list): return ToolResult(success=False, error=f"{plural} must be a list")
            if inputs.get(singular): refs.append(str(inputs[singular]))
            refs.extend(str(value) for value in values)
        refmods = inputs.get("refmod_paths") or []
        if not isinstance(refmods, list): return ToolResult(success=False, error="refmod_paths must be a list")
        refmods = list(refmods)
        assets = inputs.get("refmod_assets") or []
        if not isinstance(assets, list): return ToolResult(success=False, error="refmod_assets must be a list")
        for asset in assets:
            if not isinstance(asset, dict) or not inputs.get("project_dir") or not asset.get("project_path") or not asset.get("refmod_sha256"):
                return ToolResult(success=False, error="RefMod assets require project_dir, project_path and refmod_sha256")
            root = Path(str(inputs["project_dir"])).resolve()
            asset_path = (root / str(asset["project_path"])).resolve()
            if not asset_path.is_relative_to(root / "assets" / "refmods") or not asset_path.is_file():
                return ToolResult(success=False, error="RefMod project asset path is missing or outside assets/refmods")
            digest = hashlib.sha256()
            with asset_path.open("rb") as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b""): digest.update(chunk)
            if digest.hexdigest() != asset["refmod_sha256"]:
                return ToolResult(success=False, error="RefMod project asset hash mismatch")
            if not (asset.get("prompt_label") or asset.get("prompt_labels")):
                return ToolResult(success=False, error="RefMod asset requires prompt labels")
            refmods.append(str(asset_path))
        if inputs.get("refmod_paths") and len(inputs.get("refmod_labels") or []) != len(inputs["refmod_paths"]):
            return ToolResult(success=False, error="Each refmod_paths entry requires a reviewed refmod_labels entry")
        if refmods and refs and not inputs.get("tela_mixed_references"):
            return ToolResult(success=False, error="Set tela_mixed_references=true when reviewing mixed RefMods and raw references")
        videos = ([inputs["reference_video_path"]] if inputs.get("reference_video_path") else []) + list(inputs.get("reference_video_paths") or [])
        has_audio = inputs.get("reference_video_has_audio")
        if operation != "create_refmod" and videos and (not isinstance(has_audio, list) or len(has_audio) != len(videos) or any(type(value) is not bool for value in has_audio)):
            return ToolResult(success=False, error="reference_video_has_audio must declare whether each reference video has an audio track")
        for ref in refs + refmods:
            if not Path(ref).is_file(): return ToolResult(success=False, error=f"Reference file not found: {ref}")
        for video, expected_audio in zip(videos, has_audio or []):
            try:
                if _video_has_audio(str(video)) != expected_audio:
                    return ToolResult(success=False, error=f"Audio-track declaration does not match reference video: {video}")
            except ValueError as exc:
                return ToolResult(success=False, error=str(exc))
        if operation == "create_refmod" and not refs:
            return ToolResult(success=False, error="RefMod creation requires at least one reference")
        checkpoint_name = str(inputs.get("checkpoint_name") or (PI_H3_CHECKPOINT if pi_mode and operation not in {"reference_to_video", "video_edit"} else DEFAULT_CHECKPOINT))
        checkpoint = _checkpoint(checkpoint_name) if operation != "create_refmod" else None
        if operation != "create_refmod" and checkpoint is None:
            return ToolResult(success=False, error=f"Checkpoint not found: {checkpoint_name}; check TELA_MODELS / COMFYUI_MODELS")
        adapter = _adapter(PI_H3_ADAPTER) if pi_mode else None
        if pi_mode and adapter is None:
            return ToolResult(success=False, error=f"pi-H3 DWD adapter not found: {PI_H3_ADAPTER}; install it under a tela models/loras directory")
        if operation != "create_refmod":
            if not isinstance(inputs.get("prompt"), str) or not inputs["prompt"].strip():
                return ToolResult(success=False, error="prompt is required")
            if inputs["prompt"].startswith("@"):
                return ToolResult(success=False, error="Prompt file indirection is not allowed; pass the reviewed prompt text")
            if inputs.get("num_frames") is not None and inputs.get("duration") is not None:
                return ToolResult(success=False, error="Specify num_frames or duration, not both")
            for field in ("num_frames", "width", "height", "num_inference_steps"):
                if field in inputs and (isinstance(inputs[field], bool) or not isinstance(inputs[field], int) or inputs[field] <= 0):
                    return ToolResult(success=False, error=f"{field} must be a positive integer")
            if bool(inputs.get("width")) != bool(inputs.get("height")) or any(inputs.get(k, 32) % 32 for k in ("width", "height")):
                return ToolResult(success=False, error="width and height must both be positive multiples of 32")
            if not inputs.get("num_frames") and not inputs.get("duration"):
                return ToolResult(success=False, error="Explicit num_frames or duration is required for H3 review")
            seconds = inputs.get("duration")
            if seconds is not None and (isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not math.isfinite(seconds) or seconds <= 0):
                return ToolResult(success=False, error="duration must be a positive number")
            if inputs.get("fps", inputs.get("frame_rate", 24)) != 24:
                return ToolResult(success=False, error="tela H3 review currently requires 24 fps")
            frames = inputs.get("num_frames")
            if frames is None:
                raw_frames = seconds * 24
                if not math.isclose(raw_frames, round(raw_frames), abs_tol=1e-6):
                    return ToolResult(success=False, error="duration must correspond to a whole number of frames at 24 fps")
                frames = round(raw_frames)
            if frames < 5 or (frames - 5) % 17:
                return ToolResult(success=False, error="H3 frame count must be 5 + 17k to prevent unreviewed duration changes")
            if inputs.get("audio_mode") not in (None, "none", "generate", "forced"):
                return ToolResult(success=False, error="audio_mode must be none, generate or forced")
            if inputs.get("seed") is not None and (isinstance(inputs["seed"], bool) or not isinstance(inputs["seed"], int)):
                return ToolResult(success=False, error="seed must be an integer")
            if inputs.get("seed") is not None and not 1 <= inputs["seed"] <= 4294967295:
                return ToolResult(success=False, error="seed must be between 1 and 4294967295 for reproducibility")
            if operation == "image_to_video" and not (inputs.get("reference_image_path") or inputs.get("reference_image_paths")):
                return ToolResult(success=False, error="image_to_video requires a reference image")
            review_errors = h3_tool_review_errors(self.name, inputs)
            if review_errors: return ToolResult(success=False, error="H3 prompt review blocked generation: " + "; ".join(review_errors))
        args = [exe, "refmod" if operation == "create_refmod" else "render"]
        if checkpoint: args += ["--checkpoint", str(checkpoint), "--prompt", inputs["prompt"]]
        if facefix:
            args += ["--canvas", str(inputs['canvas_path']), "--mask", str(inputs['facefix_mask_path']) + ":feather=12", "--facefix", "--denoise", str(inputs.get('facefix_denoise', 0.65)), "--audio", str(inputs['canvas_path'])]
        for ref in refs: args += ["--first-frame" if pi_mode and operation == "image_to_video" else "--ref", ref]
        for refmod in refmods: args += ["--refmod", str(refmod)]
        if inputs.get("width"): args += ["--size", f"{inputs['width']}x{inputs['height']}"]
        for key, flag in (("num_frames", "--frames"), ("duration", "--seconds"), ("seed", "--seed"), ("num_inference_steps", "--steps"), ("audio_mode", "--audio")):
            if inputs.get(key) is not None: args += [flag, str(inputs[key])]
        if operation != "create_refmod" and inputs.get("seed") is None: args += ["--seed", "42"]
        if pi_mode:
            if inputs.get("num_inference_steps") is None: args += ["--steps", "4"]
            args += ["--sampler", "piflow", "--shift", "12/3", "--cfg", "1.0", "--lora", "none", "--dwd-adapter", str(adapter)]
        if latent_spec: args += ["--latent-upscaler", latent_spec]
        if spectral != "off": args += ["--spectral", spectral]
        args += ["-o", str(target)]
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            completed = subprocess.run(args, capture_output=True, text=True, errors="replace", timeout=inputs.get("timeout_seconds", 7200), check=False,
                                       env={**os.environ, "TELA_OFFLINE": "1"})
        except (OSError, subprocess.TimeoutExpired, ValueError) as exc:
            return ToolResult(success=False, error=f"tela process failed: {exc}")
        if completed.returncode:
            return ToolResult(success=False, error=f"tela exited {completed.returncode}: {(completed.stderr or completed.stdout)[-3000:]}")
        if not target.is_file() or target.stat().st_size == 0:
            return ToolResult(success=False, error="tela did not produce a non-empty output file")
        if latent_meta:
            try:
                output_info = _video_info(str(target))
            except ValueError as exc:
                return ToolResult(success=False, error=f"Cannot validate latent upscaler output {target}: {exc}")
            expected_frames = inputs.get('num_frames') or round(float(inputs['duration']) * 24)
            if (output_info['width'], output_info['height'], output_info['frames'], output_info['fps']) != (latent_meta['target_width'], latent_meta['target_height'], expected_frames, 24.0):
                return ToolResult(success=False, error=f"Latent upscaler output geometry or timing does not match the request: {target}")
        latent_evidence = [line for line in (completed.stderr + '\n' + completed.stdout).splitlines()
                           if '[tela:latent_upscaler]' in line or ('[tela:perf]' in line and 'latent_upscal' in line)][:40] if latent_spec else []
        actual_seed = (inputs.get("seed") if inputs.get("seed") is not None else 42) if checkpoint else None
        return ToolResult(success=True, artifacts=[str(target)], model=checkpoint_name if checkpoint else None,
            seed=actual_seed, duration_seconds=round(time.monotonic() - started, 2),
            data={"output": str(target), "output_path": str(target), "model": checkpoint_name if checkpoint else None,
                  "checkpoint_path": str(checkpoint) if checkpoint else None, "executable": str(exe),
                  "operation": operation, "seed": actual_seed, "tela_mode": mode, "spectral": spectral,
                  "dwd_adapter": str(adapter) if adapter else None, "experimental": bool(pi_mode and operation in {"reference_to_video", "video_edit"}),
                  "facefix": facefix, "canvas_path": str(inputs["canvas_path"]) if facefix else None,
                  "facefix_mask_path": str(inputs["facefix_mask_path"]) if facefix else None,
                  "facefix_denoise": inputs.get("facefix_denoise", 0.65) if facefix else None,
                  "latent_upscale": latent_meta or None,
                  "latent_runtime_evidence": latent_evidence,
                  "num_frames": inputs.get("num_frames"), "duration": inputs.get("duration"),
                  "width": inputs.get("width"), "height": inputs.get("height"),
                  "num_inference_steps": inputs.get("num_inference_steps"), "audio_mode": inputs.get("audio_mode")})

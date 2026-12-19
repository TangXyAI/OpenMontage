"""Run the upstream CodeFormer CLI on a local video or image sample folder."""
from __future__ import annotations

import math
import os
from pathlib import Path
import re
import subprocess
import time
from typing import Any

from tools.base_tool import BaseTool, ToolResult, ToolRuntime, ToolStability, ToolStatus, ToolTier


class CodeFormerVideo(BaseTool):
    name = "codeformer_video"
    version = "0.1.0"
    tier = ToolTier.ENHANCE
    capability = "enhancement"
    provider = "codeformer"
    runtime = ToolRuntime.LOCAL_GPU
    stability = ToolStability.EXPERIMENTAL
    capabilities = ["face_restoration", "video_face_restoration"]
    agent_skills = ["ffmpeg"]
    install_instructions = "Set CODEFORMER_ROOT, CODEFORMER_PYTHON and CODEFORMER_DEPS to an upstream CodeFormer checkout, compatible Python, and isolated dependencies."
    input_schema = {"type": "object", "required": ["input_path", "output_dir", "project_dir"], "properties": {
        "input_path": {"type": "string"}, "output_dir": {"type": "string"}, "project_dir": {"type": "string"},
        "codeformer_root": {"type": "string"}, "python_path": {"type": "string"}, "dependency_path": {"type": "string"},
        "fidelity": {"type": "number", "minimum": 0, "maximum": 1, "default": 0.7},
        "timeout_seconds": {"type": "integer", "minimum": 1, "default": 7200},
    }}

    @staticmethod
    def _config(inputs: dict[str, Any]) -> tuple[Path, Path, Path]:
        return tuple(Path(str(inputs.get(key) or os.environ.get(env) or "")) for key, env in (
            ("codeformer_root", "CODEFORMER_ROOT"), ("python_path", "CODEFORMER_PYTHON"), ("dependency_path", "CODEFORMER_DEPS")))

    def get_status(self) -> ToolStatus:
        root, python, deps = self._config({})
        required = (root / "inference_codeformer.py", root / "weights/CodeFormer/codeformer.pth",
                    root / "weights/facelib/detection_Resnet50_Final.pth", root / "weights/facelib/parsing_parsenet.pth")
        return ToolStatus.AVAILABLE if python.is_file() and deps.is_dir() and all(p.is_file() for p in required) else ToolStatus.UNAVAILABLE

    def execute(self, inputs: dict[str, Any]) -> ToolResult:
        try:
            value = inputs.get("fidelity", 0.7)
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= 1:
                return ToolResult(success=False, error="fidelity must be a number between 0 and 1")
            if not all(inputs.get(k) for k in ("input_path", "output_dir", "project_dir")):
                return ToolResult(success=False, error="input_path, output_dir and project_dir are required")
            source = Path(str(inputs["input_path"])).resolve()
            output = Path(str(inputs["output_dir"])).resolve()
            project = Path(str(inputs["project_dir"])).resolve()
            root, python, deps = self._config(inputs)
            root, python, deps = root.resolve(), python.resolve(), deps.resolve()
            if not source.exists(): return ToolResult(success=False, error=f"Input not found: {source}")
            if not output.is_relative_to(project) or output == project:
                return ToolResult(success=False, error="output_dir must be a new directory inside project_dir")
            if output.exists(): return ToolResult(success=False, error="output_dir already exists")
            required = (root / "inference_codeformer.py", root / "weights/CodeFormer/codeformer.pth",
                        root / "weights/facelib/detection_Resnet50_Final.pth", root / "weights/facelib/parsing_parsenet.pth")
            if not python.is_file() or not deps.is_dir() or not all(p.is_file() for p in required):
                return ToolResult(success=False, error="CodeFormer executable, dependencies or weights are missing")
            timeout = int(inputs.get("timeout_seconds", 7200))
            if timeout <= 0: return ToolResult(success=False, error="timeout_seconds must be positive")
            output.mkdir(parents=True)
            args = [str(python), str(root / "inference_codeformer.py"), '-i', str(source), '-o', str(output),
                    '-w', str(value), '-s', '1', '--only_center_face', '--detection_model', 'retinaface_resnet50']
            env = {**os.environ, "PYTHONUTF8": "1", "PYTHONPATH": str(deps)}
            start = time.monotonic()
            completed = subprocess.run(args, cwd=str(root), env=env, capture_output=True, text=True, errors="replace", timeout=timeout, check=False)
            (output / 'codeformer-run.log').write_text(completed.stdout + '\n' + completed.stderr, encoding='utf8')
            elapsed = round(time.monotonic() - start, 2)
            if completed.returncode:
                return ToolResult(success=False, error=f"CodeFormer exited {completed.returncode}: {(completed.stderr or completed.stdout)[-3000:]}", duration_seconds=elapsed)
            if 'Failed inference for CodeFormer' in completed.stdout:
                return ToolResult(success=False, error="CodeFormer reported inference failure and used an unmodified fallback", duration_seconds=elapsed)
            counts = [int(x) for x in re.findall(r'detect\s+(\d+)\s+faces', completed.stdout)]
            if not counts or not any(counts): return ToolResult(success=False, error="CodeFormer detected no faces", duration_seconds=elapsed)
            video = source.is_file() and source.suffix.lower() in {'.mp4', '.mov', '.avi'}
            artifact = output / (source.stem + '.mp4') if video else output / 'final_results'
            if not artifact.exists(): return ToolResult(success=False, error="CodeFormer output not found", duration_seconds=elapsed)
            return ToolResult(success=True, artifacts=[str(artifact)], model='CodeFormer', duration_seconds=elapsed,
                data={'output_path': str(artifact), 'output_dir': str(output), 'fidelity': value,
                      'frames_processed': len(counts), 'frames_with_faces': sum(v > 0 for v in counts),
                      'frames_without_faces': sum(v == 0 for v in counts), 'log_path': str(output / 'codeformer-run.log')})
        except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
            return ToolResult(success=False, error=f"CodeFormer execution failed: {exc}")

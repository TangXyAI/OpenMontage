"""Gated, non-destructive comparison of a reviewed short-drama sample."""

from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from lib.short_drama_postprocessing import MODEL_NAMES, require_reviewed_sample, run_reviewed_comparison
from tools._comfyui.client import ComfyUIClient
from tools.base_tool import BaseTool, Determinism, ExecutionMode, ToolResult, ToolRuntime, ToolStability, ToolStatus, ToolTier


class ShortDramaComparison(BaseTool):
    name = "short_drama_comparison"
    version = "0.1.0"
    tier = ToolTier.ENHANCE
    capability = "enhancement"
    provider = "comfyui"
    stability = ToolStability.EXPERIMENTAL
    execution_mode = ExecutionMode.SYNC
    determinism = Determinism.DETERMINISTIC
    runtime = ToolRuntime.LOCAL_GPU
    agent_skills = ["comfyui", "ffmpeg"]
    dependencies = []
    install_instructions = "Start local ComfyUI and install the approved local RIFE, FILM and Real-ESRGAN weights."
    capabilities = ["video_interpolation", "video_upscaling", "comparison"]
    input_schema = {"type": "object", "required": ["project_dir", "route"], "properties": {
        "project_dir": {"type": "string"}, "route": {"type": "string", "enum": list(MODEL_NAMES)},
    }}
    side_effects = ["writes a separate comparison intermediate, output and report under the project"]

    def __init__(self, client: Any = None):
        self._client = client or ComfyUIClient(capability="enhance")

    def get_status(self) -> ToolStatus:
        return ToolStatus.AVAILABLE if self._client.is_available() else ToolStatus.UNAVAILABLE

    def execute(self, inputs: dict[str, Any]) -> ToolResult:
        try:
            project = Path(inputs["project_dir"]).resolve()
            route = inputs["route"]
            require_reviewed_sample(project)
            url = urlsplit(getattr(self._client, "server_url", ""))
            if url.scheme not in {"http", "https"} or url.hostname not in {"localhost", "127.0.0.1", "::1"}:
                raise ValueError("comparison requires a local ComfyUI server")
            result = run_reviewed_comparison(project, route, self._client)
            return ToolResult(success=True, data=result,
                              artifacts=[str(project / result["output_path"]), str(project / result["report_path"])],
                              cost_usd=0.0, model=result["model"])
        except Exception as exc:
            return ToolResult(success=False, error=f"{type(exc).__name__}: {exc}")

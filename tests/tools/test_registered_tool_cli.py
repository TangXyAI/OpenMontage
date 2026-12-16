import json

import pytest

from tools.base_tool import ToolResult


def test_registered_tool_runner_forwards_request_to_registered_tool(tmp_path):
    from tools.registered_tool_cli import run_registered_tool
    request = {"prompt": "example", "preferred_tool": "comfyui_image"}
    path = tmp_path / "request.json"
    path.write_text(json.dumps(request), encoding="utf-8")
    class Tool:
        def execute(self, inputs):
            assert inputs == request
            return ToolResult(success=True, data={"selected_tool": "comfyui_image"})
    class Registry:
        def ensure_discovered(self): pass
        def get(self, name): return Tool() if name == "image_selector" else None
    result = run_registered_tool("image_selector", path, Registry())
    assert result.success and result.data["selected_tool"] == "comfyui_image"


def test_registered_tool_runner_rejects_unknown_tool_and_non_object_request(tmp_path):
    from tools.registered_tool_cli import run_registered_tool
    path = tmp_path / "request.json"
    path.write_text("[]", encoding="utf-8")
    class Registry:
        def ensure_discovered(self): pass
        def get(self, name): return None
    with pytest.raises(ValueError, match="object"):
        run_registered_tool("image_selector", path, Registry())
    path.write_text("{}", encoding="utf-8")
    with pytest.raises(ValueError, match="not registered"):
        run_registered_tool("missing", path, Registry())

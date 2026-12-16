"""Invoke a registered OpenMontage tool with a JSON request file.

This interface does not replace the calling pipeline's approval gates.
"""
from __future__ import annotations

import argparse
import dataclasses
import json
import sys
from pathlib import Path
from typing import Any


def run_registered_tool(name: str, request_path: Path, registry: Any):
    request = json.loads(Path(request_path).read_text(encoding="utf-8-sig"))
    if not isinstance(request, dict):
        raise ValueError("tool request must be a JSON object")
    registry.ensure_discovered()
    tool = registry.get(name)
    if tool is None:
        raise ValueError(f"tool not registered: {name}")
    return tool.execute(request)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tool")
    parser.add_argument("request", type=Path)
    args = parser.parse_args()
    try:
        from tools.tool_registry import registry
        result = run_registered_tool(args.tool, args.request, registry)
        print(json.dumps(dataclasses.asdict(result), ensure_ascii=False, default=str))
        return 0 if result.success else 1
    except Exception as exc:
        print(json.dumps({"success": False, "error": f"{type(exc).__name__}: {exc}"}, ensure_ascii=False), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

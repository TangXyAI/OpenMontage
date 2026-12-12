"""Discover the locally installed MiniMax H3 checkpoints and their workflows.

The user selects a variant; this module only reports what is installed. It
distinguishes a checkpoint that can run now (an API-format workflow exists)
from one that is installed but needs its UI workflow exported first.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

LOCAL_H3_DECISION_SUBJECT = "Local H3 variant"
PREFERRED_H3_CHECKPOINT = (
    "Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors"
)
PREFERRED_H3_WORKFLOW = "10eros_singularity_base1.api.json"

_DEFAULT_MODEL_ROOTS = (
    Path(r"G:/ComfyUI/Shared/models/diffusion_models"),
    Path(r"G:/ComfyUI/Installs/ComfyUI/ComfyUI/models/diffusion_models"),
)
_DEFAULT_WORKFLOW_ROOTS = (
    Path(r"G:/ComfyUI/Shared/workflows/MiniMaxH3"),
    Path(r"G:/ComfyUI/Installs/ComfyUI/ComfyUI/user/comfytv/workflows/video"),
)
_DEFAULT_BUNDLED = Path(__file__).resolve().parent.parent / "tools" / "_comfyui" / "workflows"

_H3_TOKENS = ("minimax", "h3", "singularity", "dasiwa")
_EXCLUDE_TOKENS = (
    "qwen",
    "z_image",
    "seedvr",
    "moss",
    "relayvsr",
    "krea",
    "flux",
    "image_edit",
    "audio_vae",
    "video_vae",
)
_FAMILY_RANK = {
    "HyperFlow": 0,
    "DaSiWa H3": 1,
    "Singularity 10Eros": 2,
    "Singularity": 3,
    "H3 Hybrid": 4,
    "H3 Base": 5,
}
_OP_TOKENS = {
    "t2v": ("t2v", "fl2v", "flf2v"),
    "i2v": ("i2v",),
    "flf2v": ("fl2v", "flf2v", "f2v"),
    "ref2v": ("r2v", "ref2v", "r2va"),
}


def _as_roots(value) -> list[Path]:
    if value is None:
        return []
    if isinstance(value, (str, Path)):
        return [Path(value)]
    return [Path(item) for item in value]


def _is_h3_checkpoint(path: Path) -> bool:
    if path.suffix.lower() not in {".safetensors", ".gguf"}:
        return False
    lower = path.name.lower()
    return any(token in lower for token in _H3_TOKENS) and not any(
        token in lower for token in _EXCLUDE_TOKENS
    )


def _family(name: str) -> str:
    lower = name.lower()
    if "hyperflow" in lower:
        return "HyperFlow"
    if "dasiwa" in lower:
        return "DaSiWa H3"
    if "singularity" in lower and "10eros" in lower:
        return "Singularity 10Eros"
    if "singularity" in lower:
        return "Singularity"
    if "hybrid" in lower:
        return "H3 Hybrid"
    return "H3 Base"


def _quantization(name: str, suffix: str) -> str:
    lower = name.lower()
    if suffix == ".gguf":
        return "gguf"
    for token in ("nvfp4", "int8", "fp8", "bf16", "fp16"):
        if token in lower:
            return token
    return "unknown"


def _operations(name: str, family: str) -> list[str]:
    lower = name.lower()
    if family == "HyperFlow":
        return ["ref2v"] if "ref2va" in lower else ["t2v", "i2v", "flf2v"]
    if "ref2va" in lower and "fl2va" not in lower:
        return ["ref2v"]
    if family == "Singularity 10Eros":
        return ["t2v", "i2v", "ref2v"]
    if family == "DaSiWa H3" or "hybrid" in lower or (
        "fl2va" in lower and "ref2va" in lower
    ):
        return ["t2v", "i2v", "flf2v", "ref2v"]
    if "fl2va" in lower or "flf2v" in lower:
        return ["t2v", "i2v", "flf2v"]
    if "t2va" in lower or "t2v" in lower:
        return ["t2v"]
    return ["t2v", "i2v"]


_OUTPUT_CLASSES = {
    "SaveVideo",
    "SaveAnimatedWEBP",
    "VHS_VideoCombine",
    "SaveImage",
    "SaveAudio",
}


def _workflow_info(path: Path | None) -> tuple[str | None, str | None]:
    """Return ``(format, output_node)`` for a workflow JSON."""
    if path is None:
        return None, None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return "unknown", None
    if isinstance(data, dict) and isinstance(data.get("nodes"), list):
        return "ui", None
    if isinstance(data, dict):
        nodes = {
            str(key): node
            for key, node in data.items()
            if isinstance(node, dict) and "class_type" in node
        }
        if nodes:
            for key, node in nodes.items():
                inputs = node.get("inputs")
                if node.get("class_type") in _OUTPUT_CLASSES or (
                    isinstance(inputs, dict) and "filename_prefix" in inputs
                ):
                    return "api", key
            return "api", None
    return "unknown", None


def _workflow_model_metadata(
    path: Path | None, checkpoint_name: str
) -> tuple[list[dict[str, str]] | None, list[dict[str, Any]]]:
    """Return a unique UNETLoader binding and the model stack for an API workflow."""
    if path is None:
        return None, []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None, []
    if not isinstance(data, dict) or isinstance(data.get("nodes"), list):
        return None, []

    h3_nodes = [
        node
        for node in data.values()
        if isinstance(node, dict) and node.get("class_type") == "MiniMaxH3ReferenceToVideo"
    ]
    vae_roles: dict[str, str] = {}
    if len(h3_nodes) == 1:
        inputs = h3_nodes[0].get("inputs", {})
        if isinstance(inputs, dict):
            for input_name, role in (("vae", "video_vae"), ("audio_vae", "audio_vae")):
                connection = inputs.get(input_name)
                if isinstance(connection, list) and len(connection) == 2:
                    vae_roles[str(connection[0])] = role

    unet_loaders: list[str] = []
    stack: list[dict[str, Any]] = []
    for node_id, node in data.items():
        if not isinstance(node, dict) or not isinstance(node.get("inputs"), dict):
            continue
        node_type = str(node.get("class_type", ""))
        inputs = node["inputs"]
        if node_type == "UNETLoader" and "unet_name" in inputs:
            unet_loaders.append(str(node_id))
            stack.append({
                "role": "checkpoint",
                "name": checkpoint_name,
                "quantization": _quantization(checkpoint_name, Path(checkpoint_name).suffix.lower()),
            })
        elif node_type == "CLIPLoader" and inputs.get("clip_name"):
            name = str(inputs["clip_name"])
            item = {"role": "text_encoder", "name": name}
            quantization = _quantization(name, Path(name).suffix.lower())
            if quantization != "unknown":
                item["quantization"] = quantization
            stack.append(item)
        elif node_type == "VAELoader" and inputs.get("vae_name"):
            name = str(inputs["vae_name"])
            item = {
                "role": vae_roles.get(str(node_id), "vae"),
                "name": name,
            }
            quantization = _quantization(name, Path(name).suffix.lower())
            if quantization != "unknown":
                item["quantization"] = quantization
            stack.append(item)
        elif node_type in {"LoraLoader", "LoraLoaderModelOnly"} and inputs.get("lora_name"):
            name = str(inputs["lora_name"])
            item = {
                "role": "lora",
                "name": name,
                "strength": inputs.get("strength_model", inputs.get("strength", 1.0)),
            }
            quantization = _quantization(name, Path(name).suffix.lower())
            if quantization != "unknown":
                item["quantization"] = quantization
            stack.append(item)
        elif node_type == "SelfLiftH3Sampler" and inputs.get("upscaler_model"):
            name = str(inputs["upscaler_model"])
            item = {"role": "upscaler", "name": name}
            quantization = _quantization(name, Path(name).suffix.lower())
            if quantization != "unknown":
                item["quantization"] = quantization
            stack.append(item)

    if len(unet_loaders) != 1:
        return None, stack
    return [{"node": unet_loaders[0], "input": "unet_name"}], stack


def _preferred_workflow_setup(
    path: Path | None,
    workflow_format: str | None,
    output_node: str | None,
    checkpoint_binding: list[dict[str, str]] | None,
) -> str | None:
    if workflow_format != "api":
        return "Preferred Sulphur3 route requires an API-format workflow."
    if output_node != "243" or path is None:
        return "Preferred Sulphur3 production workflow must expose VHS_VideoCombine node 243."
    try:
        graph = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return "Preferred Sulphur3 production workflow is not valid JSON."
    h3_nodes = [
        (str(node_id), node)
        for node_id, node in graph.items()
        if isinstance(node, dict) and node.get("class_type") == "MiniMaxH3ReferenceToVideo"
    ] if isinstance(graph, dict) else []
    if len(h3_nodes) != 1 or h3_nodes[0][0] != "11":
        return "Preferred Sulphur3 production workflow must have one Ref2VA node at 11."
    output = graph.get("243") if isinstance(graph, dict) else None
    if not isinstance(output, dict) or output.get("class_type") != "VHS_VideoCombine":
        return "Preferred Sulphur3 node 243 must be VHS_VideoCombine."
    output_inputs = output.get("inputs", {})
    if (
        output_inputs.get("format") != "video/h264-mp4"
        or output_inputs.get("save_output") is not True
        or output_inputs.get("frame_rate") != 24
    ):
        return "Preferred Sulphur3 workflow must save 24 fps H.264 MP4 video."
    if not checkpoint_binding:
        return "Preferred Sulphur3 API workflow must expose exactly one UNETLoader.unet_name binding."
    return None


def _workflow_files(roots: Sequence[Path]) -> list[Path]:
    files: list[Path] = []
    for root in roots:
        if root.is_dir():
            files.extend(sorted(root.rglob("*.json")))
    return files


def _find_workflow_by_name(name: str, roots: Sequence[Path]) -> Path | None:
    expected = name.casefold()
    return next(
        (path for path in _workflow_files(roots) if path.name.casefold() == expected),
        None,
    )


_POST_TOKENS = (
    "upscale",
    "refine",
    "dero",
    "latent_upscale",
    "post_process",
    "postprocess",
    "放大",
    "精修",
    "后期",
)


def _relative_workflow_path(path: Path, roots: Sequence[Path]) -> str:
    for root in roots:
        try:
            return path.relative_to(root).as_posix().lower()
        except ValueError:
            continue
    return path.name.lower()


def _find_workflow(
    family: str,
    operations: Sequence[str],
    roots: Sequence[Path],
) -> Path | None:
    token_groups: list[tuple[tuple[str, ...], int]] = []
    if family == "DaSiWa H3":
        token_groups = [(("dasiwa",), 20)]
    elif family == "Singularity 10Eros":
        token_groups = [(("10eros",), 20), (("singularity",), 10)]
    elif family == "Singularity":
        token_groups = [(("singularity",), 10)]
    elif family == "H3 Hybrid":
        token_groups = [
            (("local-minimax-h3",), 20),
            (("hybrid",), 20),
            (("minimax_h3",), 10),
        ]
    else:
        token_groups = [(("local-minimax-h3",), 20), (("minimax_h3",), 10)]
    op_tokens = {token for op in operations for token in _OP_TOKENS.get(op, ())}

    best: tuple[int, int, str, Path] | None = None
    for path in _workflow_files(roots):
        relative = _relative_workflow_path(path, roots)
        if "preset" in relative:
            continue
        if any(token in relative for token in _POST_TOKENS):
            continue
        score = 0
        for group, weight in token_groups:
            if any(token in relative for token in group):
                score = max(score, weight)
        if score == 0:
            continue
        if family == "Singularity" and "10eros" in relative:
            score -= 5
        if any(token in relative for token in op_tokens):
            score += 4
        workflow_format, _ = _workflow_info(path)
        score += {"api": 6, "ui": 3, "unknown": 0}.get(workflow_format, 0)
        if "未测试" in relative or "untested" in relative:
            score -= 2
        candidate = (score, -len(path.name), path.name.lower(), path)
        if best is None or candidate[:3] > best[:3]:
            best = candidate
    return best[3] if best else None


def _bundled_hyperflow(
    name: str,
    bundled_dir: Path,
    operations: Sequence[str],
) -> dict[str, Path]:
    if "ref2va" in name.lower():
        mapping = {"ref2v": "hyperflow_int8_ref2v_api.json"}
    else:
        mapping = {
            "t2v": "hyperflow_int8_t2v_api.json",
            "i2v": "hyperflow_int8_i2v_api.json",
            "flf2v": "hyperflow_int8_flf2v_api.json",
        }
    return {
        operation: bundled_dir / filename
        for operation, filename in mapping.items()
        if operation in operations and (bundled_dir / filename).is_file()
    }


def _slug(stem: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", stem.lower()).strip("-")


def build_local_h3_menu(
    model_roots: Iterable[str | Path] | None = None,
    workflow_roots: Iterable[str | Path] | None = None,
    *,
    bundled_workflow_dir: str | Path | None = None,
) -> list[dict[str, Any]]:
    """List every installed local H3 checkpoint, including non-runnable ones."""
    roots = (
        list(_DEFAULT_MODEL_ROOTS)
        if model_roots is None
        else _as_roots(model_roots)
    )
    workflows = (
        list(_DEFAULT_WORKFLOW_ROOTS)
        if workflow_roots is None
        else _as_roots(workflow_roots)
    )
    bundled = Path(bundled_workflow_dir) if bundled_workflow_dir else _DEFAULT_BUNDLED

    seen: set[Path] = set()
    used_ids: set[str] = set()
    menu: list[dict[str, Any]] = []
    for root in roots:
        if not root.is_dir():
            continue
        for path in sorted(root.rglob("*")):
            if not path.is_file() or not _is_h3_checkpoint(path):
                continue
            resolved = path.resolve()
            if resolved in seen:
                continue
            seen.add(resolved)
            stem = path.stem
            family = _family(path.name)
            operations = _operations(path.name, family)
            preferred = path.name.casefold() == PREFERRED_H3_CHECKPOINT.casefold()
            quantization = _quantization(path.name, path.suffix.lower())
            operation_workflows: dict[str, str] = {}
            bundled_map: dict[str, Path] = {}
            checkpoint_binding: list[dict[str, str]] | None = None
            workflow_model_stack: list[dict[str, Any]] = []
            if family == "HyperFlow":
                bundled_map = _bundled_hyperflow(path.name, bundled, operations)
                missing = [op for op in operations if op not in bundled_map]
                if bundled_map:
                    workflow = next(iter(bundled_map.values()))
                    workflow_format, output_node = _workflow_info(workflow)
                    operation_workflows = {
                        op: str(item) for op, item in bundled_map.items()
                    }
                    runnable = (
                        not missing
                        and workflow_format == "api"
                        and output_node is not None
                    )
                    if missing:
                        setup = (
                            "Missing bundled HyperFlow API workflow for: "
                            + ", ".join(missing)
                            + "."
                        )
                    elif output_node is None:
                        setup = "Bundled HyperFlow API workflow has no detected output node."
                    else:
                        setup = None
                else:
                    workflow = _find_workflow(family, operations, workflows)
                    workflow_format, output_node = _workflow_info(workflow)
                    runnable = False
                    if workflow is None:
                        setup = (
                            "No bundled HyperFlow API workflow and no matching "
                            "workflow found."
                        )
                    elif workflow_format == "ui":
                        setup = (
                            f"Bundled HyperFlow API workflow missing; export "
                            f"'{workflow.name}' to API format in ComfyUI "
                            "(Dev mode -> Export API)."
                        )
                    else:
                        setup = (
                            "No bundled HyperFlow API workflow found; add the "
                            "API-format HyperFlow workflow."
                        )
            else:
                workflow = (
                    _find_workflow_by_name(PREFERRED_H3_WORKFLOW, workflows)
                    if preferred
                    else _find_workflow(family, operations, workflows)
                )
                workflow_format, output_node = _workflow_info(workflow)
                runnable = workflow_format == "api" and output_node is not None
                if workflow is None:
                    setup = (
                        f"Preferred Sulphur3 route requires the production API workflow "
                        f"'{PREFERRED_H3_WORKFLOW}'."
                        if preferred
                        else "No matching H3 workflow found; add or export an "
                        "API-format workflow."
                    )
                elif workflow_format == "ui":
                    setup = (
                        f"Workflow is UI format; export '{workflow.name}' to API "
                        "format in ComfyUI (Dev mode -> Export API)."
                    )
                elif workflow_format == "unknown":
                    setup = (
                        f"Matched file '{workflow.name}' is not a ComfyUI "
                        "workflow (preset/unknown); export the real UI workflow "
                        "to API format."
                    )
                elif output_node is None:
                    setup = (
                        "API workflow found but no output node detected; pass "
                        "output_node explicitly."
                    )
                else:
                    setup = None
                if workflow_format == "api" and workflow is not None:
                    checkpoint_binding, workflow_model_stack = _workflow_model_metadata(
                        workflow, path.name
                    )
                    if preferred:
                        preferred_setup = _preferred_workflow_setup(
                            workflow, workflow_format, output_node, checkpoint_binding
                        )
                        if preferred_setup:
                            runnable = False
                            setup = preferred_setup

            if family == "HyperFlow":
                notes = (
                    "Bundled HyperFlow API workflows: "
                    + ", ".join(operation_workflows)
                    if runnable
                    else "Installed; HyperFlow workflow is not API-ready."
                )
            elif workflow_format == "ui":
                notes = "Installed; workflow found but UI-only."
            elif workflow is None:
                notes = "Installed; no matching H3 workflow."
            elif workflow_format == "unknown":
                notes = "Installed; matching file is not a ComfyUI workflow."
            elif not runnable:
                notes = "Installed; workflow does not satisfy this route's readiness contract."
            else:
                notes = "Installed; API workflow ready."

            base_id = _slug(stem) or "h3-variant"
            variant_id = base_id
            suffix = 2
            while variant_id in used_ids:
                variant_id = f"{base_id}-{suffix}"
                suffix += 1
            used_ids.add(variant_id)
            menu.append(
                {
                    "variant_id": variant_id,
                    "label": f"{family} — {stem}",
                    "family": family,
                    "preferred": preferred,
                    "quantization": quantization,
                    "operations": operations,
                    "size_gb": round(path.stat().st_size / 1e9, 2),
                    "path": str(path),
                    "checkpoint_name": path.name,
                    "workflow": str(workflow) if workflow else None,
                    "workflow_format": workflow_format,
                    "operation_workflows": operation_workflows or None,
                    "output_node": output_node,
                    "workflow_model": path.name,
                    "workflow_model_stack": workflow_model_stack,
                    "checkpoint_binding": checkpoint_binding,
                    "workflow_bindings": (
                        {"workflow_model": checkpoint_binding}
                        if checkpoint_binding
                        else None
                    ),
                    "runnable": runnable,
                    "setup": setup,
                    "notes": notes,
                }
            )
    menu.sort(
        key=lambda item: (
            not item["runnable"],
            not (item.get("preferred") and item["runnable"]),
            _FAMILY_RANK.get(item["family"], 99),
            item["label"].lower(),
        )
    )
    return menu


def variant_option(
    row: Mapping[str, Any], *, score: float = 1.0, reason: str | None = None
) -> dict[str, Any]:
    """Map a menu row to a schema-valid ``options_considered`` item."""
    return {
        "option_id": row["variant_id"],
        "label": (
            f"{row['label']} (preferred)"
            if row.get("preferred") and row.get("runnable")
            else row["label"]
        ),
        "score": float(score),
        "reason": reason or row.get("notes", ""),
    }


def variant_route(row: Mapping[str, Any]) -> dict[str, Any]:
    """Map a menu row to the ``route`` argument of ``record_selection``."""
    return {
        "route_id": row["variant_id"],
        "checkpoint_name": row.get("checkpoint_name"),
        "workflow": row.get("workflow"),
        "workflow_format": row.get("workflow_format"),
        "output_node": row.get("output_node"),
        "workflow_model": row.get("workflow_model"),
        "workflow_model_stack": row.get("workflow_model_stack"),
        "checkpoint_binding": row.get("checkpoint_binding"),
        "workflow_bindings": row.get("workflow_bindings"),
        "runnable": row.get("runnable"),
    }


def render_local_h3_menu(menu: Sequence[dict[str, Any]]) -> str:
    lines = ["Local MiniMax H3 variants (installed):"]
    preferred_installed = any(
        item.get("preferred") for item in menu
    )
    if not preferred_installed:
        lines.append(
            f"PREFERRED DEFAULT UNAVAILABLE: checkpoint not installed: {PREFERRED_H3_CHECKPOINT}"
        )
    for index, item in enumerate(menu, 1):
        status = "RUNNABLE" if item["runnable"] else "INSTALLED (not runnable)"
        preferred = " · PREFERRED" if item.get("preferred") and item["runnable"] else ""
        workflow_name = Path(item["workflow"]).name if item.get("workflow") else "none"
        lines.append(
            f"{index}. {item['label']}{preferred} · {item['quantization']} · "
            f"{item['size_gb']} GB · {', '.join(item['operations'])} · {status} · "
            f"workflow: {workflow_name} ({item.get('workflow_format') or 'none'})"
        )
        if item.get("setup"):
            lines.append(f"   setup: {item['setup']}")
    return "\n".join(lines)

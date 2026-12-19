"""Fail-closed H3 prompt review contract shared by OpenMontage generators.

Static checks catch format errors; the hash-bound semantic checklist records
the agent's review of the intended shot, references, action, audio and text.
"""
from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any


REVIEW_VERSION = "1.3"
REF2VA_SECTIONS = (
    "subject_definitions",
    "summary",
    "retention_analysis",
    "detailed_description",
    "overall_soundscape",
    "non_diegetic_music",
)
BASE_SECTIONS = (
    "integrated_multimodal_description",
    "overall_soundscape",
    "non_diegetic_music",
)
REQUIRED_CHECKS = (
    "mode_and_duration",
    "subject_and_identity",
    "references_and_labels",
    "scene_geometry",
    "scene_view_binding",
    "action_and_state",
    "framing_and_camera",
    "background_dynamics",
    "camera_action_sync",
    "dialogue_and_audio",
    "visible_text_and_overlays",
    "constraints_and_contradictions",
)
_SECTION_RE = re.compile(
    r"(?m)^\s*(subject_definitions|summary|retention_analysis|"
    r"detailed_description|integrated_multimodal_description|"
    r"overall_soundscape|non_diegetic_music)\s*:"
)
_LABEL_RE = re.compile(r"<(Picture|Video|Audio)\s+(\d+)>\s*", re.I)
_CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
_D_BLOCK_RE = re.compile(r"<d>.*?</d>", re.I | re.S)
_D_OPEN_RE = re.compile(r"<d>|</d>", re.I)
_SHOT_RE = re.compile(r"\[Shot\s+(\d+)\]", re.I)
_CUT_RE = re.compile(
    r"(?i)^\s*At\s+(\d{2}:\d{2}\.\d{3}),\s*"
    r"(?:the camera|the shot)\s+(?:cuts to|transitions to|changes to|switches to)\b"
)
_VISIBLE_TEXT_CUE_RE = re.compile(
    r"(?i)\b(?:visible text|sign|banner|label|caption|subtitle|title|poster|"
    r"screen|menu|letter|note|document|paper|card|inscription|text|reading|reads|"
    r"display|displays|shows|printed|handwritten)\b"
)
_SPEECH_RE = re.compile(
    r"\b(?:says?|speaks?|sings?|voice[- ]over says?|dialogue:)\b",
    re.I,
)


def prompt_sha256(prompt: str) -> str:
    return hashlib.sha256(prompt.encode("utf-8")).hexdigest()


def reference_context_sha256(inputs: Mapping[str, Any]) -> str:
    """Fingerprint the ordered reference identities and media used by a call.

    URLs and paths are hashed rather than copied into the report. Approved
    RefMods additionally bind their source and loader hashes.
    """
    context: list[dict[str, Any]] = []

    def media_fingerprint(value: Any) -> str:
        text = str(value or "")
        if not text:
            return ""
        path = Path(text)
        if path.is_file():
            digest = hashlib.sha256()
            with path.open("rb") as stream:
                for block in iter(lambda: stream.read(1024 * 1024), b""):
                    digest.update(block)
            return digest.hexdigest()
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

    for row in inputs.get("refmod_assets") or []:
        if isinstance(row, Mapping):
            context.append({
                "kind": "refmod",
                "asset_id": row.get("asset_id"),
                "state": row.get("state"),
                "concept_type": row.get("concept_type"),
                "loader_name": row.get("loader_name"),
                "source_sha256": row.get("source_sha256"),
                "refmod_sha256": row.get("refmod_sha256"),
                "prompt_labels": list(row.get("prompt_labels") or [row.get("prompt_label")]),
            })

    def add_media(kind: str, value: Any, name: str | None = None) -> None:
        if value:
            context.append({"kind": kind, "name": name, "sha256": media_fingerprint(value)})

    # Prefer a local path over a URL alias: selectors can add an uploaded URL
    # while preserving the path, but the reviewed source file is unchanged.
    path_fields = {
        "image": ("reference_image_path", "image_path", "first_frame_image_path", "last_frame_image_path", "first_frame_image", "last_frame_image", "last_image_url", "end_image_url"),
        "video": ("reference_video_path", "video_path"),
        "audio": ("reference_audio_path",),
    }
    for kind, fields in path_fields.items():
        for field in fields:
            if inputs.get(field):
                add_media(kind, inputs[field], field)

    named = inputs.get("reference_images")
    if isinstance(named, Mapping):
        for name, value in named.items():
            add_media("image", value, str(name))
    named = inputs.get("reference_videos")
    if isinstance(named, Mapping):
        for name, value in named.items():
            add_media("video", value, str(name))
    named = inputs.get("reference_audios")
    if isinstance(named, Mapping):
        for name, value in named.items():
            add_media("audio", value, str(name))

    for kind, field in (("image", "reference_image_paths"), ("video", "reference_video_paths"),
                        ("audio", "reference_audio_paths"), ("refmod", "refmod_paths")):
        for value in inputs.get(field) or []:
            add_media(kind, value, field)
    for kind, field in (("canvas", "canvas_path"), ("mask", "facefix_mask_path")):
        if inputs.get(field):
            add_media(kind, inputs[field], field)
    for field in ("refmod_labels", "reference_video_has_audio", "tela_mixed_references"):
        if field in inputs:
            context.append({"kind": field, "value": inputs[field]})

    # Do not double-count selector-uploaded aliases when a local source path is
    # also present. Explicit URL lists remain ordered and are fingerprinted.
    if not any(inputs.get(field) for field in path_fields["image"]):
        for field in ("reference_image_url", "image_url"):
            if inputs.get(field):
                add_media("image", inputs[field], field)
    for value in inputs.get("reference_image_urls") or []:
        add_media("image", value, "reference_image_urls")
    if not any(inputs.get(field) for field in path_fields["video"]):
        for field in ("reference_video_url", "video_url"):
            if inputs.get(field):
                add_media("video", inputs[field], field)
    for value in inputs.get("reference_video_urls") or []:
        add_media("video", value, "reference_video_urls")
    if not inputs.get("reference_audio_path"):
        for value in inputs.get("reference_audio_urls") or []:
            add_media("audio", value, "reference_audio_urls")

    refers = inputs.get("refers") or []
    for index, item in enumerate(refers):
        if isinstance(item, Mapping):
            add_media(str(item.get("type", "image")), item.get("url"), f"refers:{index}")

    serialized = json.dumps(context, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _workflow_from_inputs(inputs: Mapping[str, Any]) -> Any:
    workflow = inputs.get("workflow_json")
    if isinstance(workflow, str):
        try:
            workflow = json.loads(workflow)
        except (json.JSONDecodeError, TypeError):
            workflow = None
    if workflow is None and inputs.get("workflow_path"):
        try:
            workflow = json.loads(Path(str(inputs["workflow_path"])).read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            workflow = None
    return workflow


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def effective_frame_count(inputs: Mapping[str, Any]) -> int | None:
    explicit = _number(inputs.get("num_frames"))
    if explicit is not None:
        return int(explicit) if explicit.is_integer() else None

    workflow = _workflow_from_inputs(inputs)
    if isinstance(workflow, Mapping):
        for node in workflow.values():
            if not isinstance(node, Mapping):
                continue
            class_type = str(node.get("class_type", "")).lower()
            if not any(token in class_type for token in ("minimax", "hailuo", "h3")):
                continue
            node_inputs = node.get("inputs")
            if not isinstance(node_inputs, Mapping):
                continue
            frames = _number(node_inputs.get("length"))
            if frames is not None and frames.is_integer():
                return int(frames)
    if str(inputs.get("model_family", "")).lower() == "minimax_h3_hyperflow_local":
        return 73
    return None


def _workflow_duration_seconds(inputs: Mapping[str, Any]) -> float | None:
    workflow = _workflow_from_inputs(inputs)
    if not isinstance(workflow, Mapping):
        return None

    def find_duration(value: Any) -> float | None:
        if isinstance(value, Mapping):
            for key, child in value.items():
                if str(key).lower() == "duration":
                    duration = _number(child)
                    if duration is not None:
                        return duration
                if isinstance(child, (Mapping, list)):
                    duration = find_duration(child)
                    if duration is not None:
                        return duration
        elif isinstance(value, list):
            for child in value:
                duration = find_duration(child)
                if duration is not None:
                    return duration
        return None

    for node in workflow.values():
        if not isinstance(node, Mapping):
            continue
        class_type = str(node.get("class_type", "")).lower()
        if any(token in class_type for token in ("minimax", "hailuo", "h3")):
            duration = find_duration(node.get("inputs", {}))
            if duration is not None:
                return duration
    return None


def _workflow_frame_rates(inputs: Mapping[str, Any]) -> list[float]:
    workflow = _workflow_from_inputs(inputs)
    if not isinstance(workflow, Mapping):
        return []
    rates: list[float] = []
    for node in workflow.values():
        if not isinstance(node, Mapping):
            continue
        class_type = str(node.get("class_type", "")).lower()
        if not any(token in class_type for token in ("createvideo", "videocombine")):
            continue
        node_inputs = node.get("inputs")
        if not isinstance(node_inputs, Mapping):
            continue
        rate = _number(node_inputs.get("fps") or node_inputs.get("frame_rate"))
        if rate is not None:
            rates.append(rate)
    return rates


def workflow_frame_rate(inputs: Mapping[str, Any]) -> float | None:
    rates = _workflow_frame_rates(inputs)
    if not rates or any(rate != rates[0] for rate in rates[1:]):
        return None
    return rates[0]


def _h3_workflow_geometry(inputs: Mapping[str, Any]) -> list[dict[str, Any]]:
    workflow = _workflow_from_inputs(inputs)
    if not isinstance(workflow, Mapping):
        return []
    geometry_keys = {"length", "duration", "width", "height", "ratio", "aspect_ratio", "resolution"}
    rows: list[dict[str, Any]] = []

    def collect(value: Any, key: str = "") -> dict[str, Any]:
        found: dict[str, Any] = {}
        if isinstance(value, Mapping):
            for child_key, child in value.items():
                key_name = str(child_key).lower()
                if key_name in geometry_keys and isinstance(child, (int, float, str)) and not isinstance(child, bool):
                    found[key_name] = child
                elif isinstance(child, (Mapping, list)):
                    found.update(collect(child, key_name))
        elif isinstance(value, list):
            for index, child in enumerate(value):
                if isinstance(child, (Mapping, list)):
                    found.update(collect(child, f"{key}.{index}"))
        return found

    for node_id, node in sorted(workflow.items(), key=lambda item: str(item[0])):
        if not isinstance(node, Mapping):
            continue
        class_type = str(node.get("class_type", "")).lower()
        if not any(token in class_type for token in ("minimax", "hailuo", "h3")):
            continue
        settings = collect(node.get("inputs", {}))
        if settings:
            rows.append({"node_id": str(node_id), "class_type": class_type, "settings": settings})
    frame_rate = workflow_frame_rate(inputs)
    if frame_rate is not None:
        rows.append({"role": "video_output_frame_rate", "fps": frame_rate})
    return rows


def effective_duration_seconds(inputs: Mapping[str, Any]) -> float | None:
    """Resolve the duration the selected H3 adapter will actually generate."""
    model_family = str(inputs.get("model_family", "")).lower()
    if model_family == "minimax_h3_api":
        return _number(inputs.get("duration")) or 5.0
    frames = effective_frame_count(inputs)
    if frames is not None and model_family in {"minimax_h3_local", "minimax_h3_hyperflow_local"}:
        frame_rate = _number(inputs.get("frame_rate") or inputs.get("fps")) or workflow_frame_rate(inputs) or 24.0
        return frames / frame_rate

    explicit = _number(inputs.get("duration"))
    if explicit is not None:
        return explicit

    if frames is not None:
        frame_rate = _number(inputs.get("frame_rate") or inputs.get("fps")) or 24.0
        return frames / frame_rate

    workflow_duration = _workflow_duration_seconds(inputs)
    if workflow_duration is not None:
        return workflow_duration

    if model_family in {"minimax_h3_local", "minimax_h3_hyperflow_local"}:
        return None
    workflow = _workflow_from_inputs(inputs)
    if isinstance(workflow, Mapping) and any(
        isinstance(node, Mapping)
        and any(token in str(node.get("class_type", "")).lower() for token in ("minimax", "hailuo", "h3"))
        for node in workflow.values()
    ):
        return None
    model = str(inputs.get("model", "")).lower()
    # Current H3 adapter defaults. Callers should pass an explicit duration in
    # production; these defaults keep omitted optional values reviewable.
    return 10.0 if model.startswith("minimax/h3/") else 5.0


def is_comfy_h3_partner_workflow(inputs: Mapping[str, Any]) -> bool:
    if str(inputs.get("model_family", "")).lower() == "minimax_h3_api":
        return True
    workflow = _workflow_from_inputs(inputs)
    if not isinstance(workflow, Mapping):
        return False
    return any(
        isinstance(node, Mapping)
        and "minimaxhailuo03texttovideonode" in str(node.get("class_type", "")).lower()
        for node in workflow.values()
    )


def generation_context_sha256(inputs: Mapping[str, Any]) -> str:
    """Bind review to effective timing and frame geometry used by generation."""
    fields = (
        "num_frames", "frame_rate", "fps", "width", "height",
        "aspect_ratio", "ratio", "resolution", "shot_policy", "model_family",
        "workflow_model", "checkpoint_name", "loader", "steps", "num_inference_steps", "audio_mode", "tela_mode", "facefix", "facefix_denoise", "latent_upscale", "spectral",
    )
    context = {key: inputs[key] for key in fields if key in inputs}
    context["shot_policy"] = str(inputs.get("shot_policy", "multi_shot"))
    context["effective_duration_seconds"] = effective_duration_seconds(inputs)
    frames = effective_frame_count(inputs)
    if frames is not None:
        context["effective_frame_count"] = frames
    workflow_geometry = _h3_workflow_geometry(inputs)
    if workflow_geometry:
        context["workflow_geometry"] = workflow_geometry
    serialized = json.dumps(context, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _mode(operation: str) -> str:
    return {
        "text_to_video": "t2va",
        "image_to_video": "i2va",
        "first_last_frame_to_video": "fl2va",
        "reference_to_video": "ref2va",
        "video_to_video": "ref2va",
        "video_to_video_reference": "ref2va",
        "video_to_video_edit": "ref2va",
        "video_edit": "ref2va",
    }.get(operation, "unknown")


def _sections(prompt: str) -> tuple[list[str], dict[str, str]]:
    matches = list(_SECTION_RE.finditer(prompt))
    names = [match.group(1).lower() for match in matches]
    contents: dict[str, str] = {}
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(prompt)
        contents[match.group(1).lower()] = prompt[match.end():end].strip()
    return names, contents


def _timeline_findings(
    description: str,
    duration_seconds: float | None = None,
    shot_policy: str = "multi_shot",
) -> list[str]:
    """Check the deterministic shot-boundary syntax from the H3 guides."""
    matches = list(_SHOT_RE.finditer(description))
    if not matches or matches[0].group(1) != "1":
        return ["shot description must begin with [Shot 1]"]
    findings: list[str] = []
    numbers = [int(match.group(1)) for match in matches]
    if numbers != list(range(1, len(numbers) + 1)):
        findings.append("shot headers must be numbered sequentially from [Shot 1]")
    if shot_policy == "single_shot" and len(matches) != 1:
        findings.append("single_shot policy requires exactly one [Shot 1] and no later shot headers")
    if description[:matches[0].start()].strip():
        findings.append("[Shot 1] must begin the shot description")
    first_body_end = matches[1].start() if len(matches) > 1 else len(description)
    if re.match(r"(?i)^\s*At\s+\d{2}:\d{2}(?:\.\d{3})?", description[matches[0].end():first_body_end]):
        findings.append("[Shot 1] begins at 0.00s and must not have a cut timestamp")

    previous_time = -1.0
    for index, match in enumerate(matches[1:], start=1):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(description)
        body = description[match.end():end]
        cut = _CUT_RE.match(body)
        if not cut:
            findings.append(
                f"[Shot {match.group(1)}] must start with an increasing cut time and a camera/shot transition"
            )
            continue
        minutes, seconds = cut.group(1).split(":", 1)
        cut_time = int(minutes) * 60 + float(seconds)
        if cut_time <= previous_time:
            findings.append("shot cut timestamps must increase strictly")
        if duration_seconds is not None and cut_time >= duration_seconds:
            findings.append("shot cut timestamps must fall strictly inside the effective clip duration")
        previous_time = cut_time
    return findings


def _alignment_findings(
    prompt: str,
    mode: str,
    description: str,
    duration_seconds: float | None,
) -> list[str]:
    """Check fixed boundary-frame instructions and their exact placement."""
    lines = prompt.splitlines()
    if mode == "i2va":
        expected = (
            "For the target video, at 0.00 seconds into the target video, "
            "<Picture 1> (from [Shot 1]) is fully referenced."
        )
        if len(lines) < 3 or lines[0] != expected or lines[1].strip():
            return ["I2VA must start with the exact MiniMax first-frame alignment sentence, then one blank line"]
        return []

    if mode != "fl2va":
        return []
    if not lines:
        return ["FL2VA alignment instruction is missing"]
    match = re.fullmatch(
        r"How the reference pictures align with the target video — "
        r"Picture 1 \(from Shot 1\) aligns with the 0\.00-second mark of the target video; "
        r"Picture 2 \(from Shot (\d+)\) aligns with the ([0-9]+\.[0-9]{2})-second mark of the target video\.",
        lines[0],
    )
    if not match or len(lines) < 3 or lines[1].strip():
        return ["FL2VA must start with the exact first/last-frame alignment sentence, then one blank line"]
    shot_headers = list(_SHOT_RE.finditer(description))
    if not shot_headers or int(match.group(1)) != int(shot_headers[-1].group(1)):
        return ["FL2VA Picture 2 must align with the actual final [Shot N]"]
    if duration_seconds is not None and float(match.group(2)) != round(duration_seconds + 1e-8, 2):
        return ["FL2VA Picture 2 timestamp must equal the effective clip duration to two decimals"]
    return []


def _retention_findings(subject_definitions: str, retention_analysis: str) -> list[str]:
    """Check explicit Ref2VA definitions against the fixed retention markers."""
    definitions: list[str] = []
    for line in subject_definitions.splitlines():
        match = re.match(r"^\s*(<(?:Subject|Picture|Video|Audio)\s+\d+>)\s+", line)
        if match:
            definitions.append(match.group(1))

    lines = retention_analysis.splitlines()
    findings: list[str] = []
    visual_markers = {"fully_preserved", "partially_preserved", "attribute_transfer", "weak_reference"}
    audio_markers = {"fully_copy", "partially_copy", "reference", "weak_reference"}
    for label in definitions:
        matching = [
            line for line in lines
            if re.match(r"^\s*" + re.escape(label) + r"(?:\s|:|\()", line)
        ]
        if not matching:
            findings.append(f"Ref2VA retention_analysis is missing defined reference {label}")
            continue
        if len(matching) > 1:
            findings.append(f"Ref2VA retention_analysis must have one line for {label}")
        allowed = audio_markers if label.startswith("<Audio ") else visual_markers
        marker_match = re.search(r":\s*([a-z_]+)\s+-", matching[0])
        if not marker_match or marker_match.group(1) not in allowed:
            findings.append(f"Ref2VA {label} uses an invalid or missing retention marker")
    return findings


def _reference_labels_from_inputs(inputs: Mapping[str, Any]) -> list[str]:
    labels: list[str] = []
    mods = inputs.get("refmod_assets") or []
    if isinstance(mods, Sequence) and not isinstance(mods, (str, bytes)):
        for mod in mods:
            if not isinstance(mod, Mapping):
                continue
            raw = mod.get("prompt_labels") or [mod.get("prompt_label")]
            labels.extend(str(label) for label in raw if label)
    if labels:
        return labels

    operation = str(inputs.get("operation", "text_to_video"))
    if operation in {"image_to_video", "first_last_frame_to_video"}:
        count = int(bool(inputs.get("first_frame_image_path") or inputs.get("first_frame_image") or inputs.get("image_url") or inputs.get("reference_image_url")))
        if operation == "first_last_frame_to_video" and (inputs.get("last_frame_image_path") or inputs.get("last_frame_image") or inputs.get("end_image_url")):
            count += 1
        return [f"<Picture {i}>" for i in range(1, count + 1)]

    image_count = len(inputs.get("reference_image_paths") or []) + len(inputs.get("reference_image_urls") or [])
    image_count += len(inputs.get("reference_images") or {}) if isinstance(inputs.get("reference_images"), Mapping) else 0
    if inputs.get("reference_image_path") or inputs.get("reference_image_url") or inputs.get("image_url"):
        image_count += 1
    video_count = len(inputs.get("reference_video_urls") or []) + len(inputs.get("reference_video_paths") or [])
    video_count += len(inputs.get("reference_videos") or {}) if isinstance(inputs.get("reference_videos"), Mapping) else 0
    audio_count = len(inputs.get("reference_audio_urls") or []) + len(inputs.get("reference_audio_paths") or [])
    return [*(f"<Picture {i}>" for i in range(1, image_count + 1)),
            *(f"<Video {i}>" for i in range(1, video_count + 1)),
            *(f"<Audio {i}>" for i in range(1, audio_count + 1))]


def static_prompt_findings(
    prompt: str,
    operation: str,
    expected_reference_labels: Sequence[str] | None = None,
    *,
    duration_seconds: float | None = None,
    shot_policy: str = "multi_shot",
) -> list[str]:
    """Return blocking structural findings for official H3 prompt formats."""
    findings: list[str] = []
    if not isinstance(prompt, str) or not prompt.strip():
        return ["prompt is empty"]
    if len(prompt) > 7000:
        findings.append("prompt exceeds the 7000-character H3 limit")
    if duration_seconds is not None and duration_seconds > 15:
        findings.append("H3 generation duration exceeds the 15-second segment limit")
    if duration_seconds is not None and duration_seconds <= 0:
        findings.append("H3 generation duration must be positive")
    mode = _mode(operation)
    if mode == "unknown":
        findings.append(f"unsupported MiniMax H3 operation for prompt review: {operation}")
        return findings

    names, sections = _sections(prompt)
    expected_sections = REF2VA_SECTIONS if mode == "ref2va" else BASE_SECTIONS
    filtered = [name for name in names if name in expected_sections]
    if filtered != list(expected_sections):
        findings.append(
            f"{mode.upper()} sections must appear once and in this order: "
            + ", ".join(expected_sections)
        )
    for section in expected_sections:
        if not sections.get(section, "").strip():
            findings.append(f"required H3 prompt section is empty: {section}")
    duplicates = sorted({name for name in filtered if filtered.count(name) > 1})
    if duplicates:
        findings.append("duplicate prompt sections: " + ", ".join(duplicates))

    dialogue_section = "detailed_description" if mode == "ref2va" else "integrated_multimodal_description"
    if prompt.count("<d>") != prompt.count("</d>"):
        findings.append("dialogue <d> tags are not balanced")
    for section, content in sections.items():
        if section == dialogue_section:
            continue
        if _D_OPEN_RE.search(content) or _SPEECH_RE.search(content):
            findings.append(f"spoken dialogue or speech instructions belong in {dialogue_section}, not {section}")
    dialogue_content = sections.get(dialogue_section, "")
    if _SPEECH_RE.search(dialogue_content) and not _D_BLOCK_RE.search(dialogue_content):
        findings.append(f"spoken dialogue in {dialogue_section} must be wrapped in <d>...</d>")
    for dialogue_match in _D_BLOCK_RE.finditer(dialogue_content):
        block = dialogue_match.group(0)[3:-4].strip()
        if not re.match(r"\[[A-Za-z][A-Za-z -]*\]\s*\S", block):
            findings.append("each <d> block must begin with a language tag and the exact spoken words")
        lead_in = dialogue_content[max(0, dialogue_match.start() - 160):dialogue_match.start()]
        if not re.search(r"\(S\d+(?:\s*,\s*S\d+)*\)", lead_in):
            findings.append("each spoken or sung <d> block must identify its stable speaker ID before the tag")

    # Descriptive prose is English by the official H3 guide. CJK is allowed in
    # dialogue blocks and as quoted, explicitly identified visible text.
    prose = _D_BLOCK_RE.sub("", prompt)
    for line_number, line in enumerate(prose.splitlines(), start=1):
        if not _CJK_RE.search(line):
            continue
        unquoted = re.sub(r'"[^"\n]*"', "", line)
        if _CJK_RE.search(unquoted):
            findings.append(
                f"CJK visible text must be enclosed in English double quotes; descriptive prose must be English at line {line_number}"
            )
        elif not _VISIBLE_TEXT_CUE_RE.search(line):
            findings.append(
                f"quoted CJK must be declared as exact visible on-screen text at line {line_number}"
            )

    description_section = "detailed_description" if mode == "ref2va" else "integrated_multimodal_description"
    description = sections.get(description_section, "")
    findings.extend(_timeline_findings(description, duration_seconds, shot_policy))
    findings.extend(_alignment_findings(prompt, mode, description, duration_seconds))

    if mode == "ref2va":
        section_defs = sections.get("subject_definitions", "")
        declared = [f"<{kind.title()} {num}>" for kind, num in _LABEL_RE.findall(section_defs)]
        used = [f"<{kind.title()} {num}>" for kind, num in _LABEL_RE.findall(prompt)]
        missing_defs = sorted(set(used) - set(declared))
        if missing_defs:
            findings.append("reference labels used without definitions: " + ", ".join(missing_defs))
        findings.extend(_retention_findings(section_defs, sections.get("retention_analysis", "")))
        for label in expected_reference_labels or ():
            if label.startswith("<Audio "):
                audio_sections = (
                    sections.get("detailed_description", ""),
                    sections.get("overall_soundscape", ""),
                    sections.get("non_diegetic_music", ""),
                )
                assigned = any(label in section for section in audio_sections)
            else:
                assigned = label in sections.get("detailed_description", "")
            if not assigned:
                findings.append(f"loaded reference label is not assigned a role in the appropriate Ref2VA section: {label}")
    if expected_reference_labels is not None:
        labels_in_prompt = [f"<{kind.title()} {num}>" for kind, num in _LABEL_RE.findall(prompt)]
        missing = [label for label in expected_reference_labels if label not in labels_in_prompt]
        if missing:
            findings.append("loaded reference labels missing from prompt: " + ", ".join(missing))
        if mode == "ref2va" and not expected_reference_labels:
            findings.append("Ref2VA prompt review needs at least one loaded image or video reference label")
        if mode == "ref2va" and expected_reference_labels:
            pictures = [x for x in expected_reference_labels if x.startswith("<Picture ")]
            videos = [x for x in expected_reference_labels if x.startswith("<Video ")]
            audios = [x for x in expected_reference_labels if x.startswith("<Audio ")]
            if audios and not (pictures or videos):
                findings.append("Ref2VA audio references require at least one image or video reference")
            if len(pictures) > 9 or len(videos) > 3 or len(audios) > 3 or len(expected_reference_labels) > 12:
                findings.append("Ref2VA reference labels exceed official per-type or total input limits")
        if operation in {"image_to_video", "first_last_frame_to_video"} and not expected_reference_labels:
            findings.append(f"{mode.upper()} prompt review needs its required frame reference label(s)")

    if re.search(r"(?i)\b(?:TODO|TBD|FILL IN|PLACEHOLDER)\b", prompt):
        findings.append("prompt contains an unresolved placeholder")
    if mode == "fl2va":
        if "<Picture 1>" not in prompt or "<Picture 2>" not in prompt or "0.00" not in prompt:
            findings.append("FL2VA requires explicit first and last frame roles and timing")
    return list(dict.fromkeys(findings))


def build_h3_prompt_review(
    prompt: str,
    operation: str,
    checks: Mapping[str, Any],
    *,
    reference_labels: Sequence[str] | None = None,
    reference_context_hash: str | None = None,
    generation_context_hash: str | None = None,
    duration_seconds: float | None = 5.0,
    shot_policy: str = "multi_shot",
    findings: Sequence[Mapping[str, Any]] | None = None,
    reviewer: str = "OpenMontage MiniMax H3 reviewer",
) -> dict[str, Any]:
    """Build the audit report after the agent has completed semantic checks."""
    expected = list(reference_labels) if reference_labels is not None else None
    static = static_prompt_findings(
        prompt,
        operation,
        expected,
        duration_seconds=duration_seconds,
        shot_policy=shot_policy,
    )
    if duration_seconds is None or duration_seconds <= 0:
        static.append("effective H3 generation duration must be resolved before review")
    structured_checks = dict(checks)
    semantic_ok = all(
        isinstance(structured_checks.get(name), Mapping)
        and structured_checks[name].get("status") in {"pass", "not_applicable"}
        and len(str(structured_checks[name].get("evidence", "")).strip()) >= 12
        for name in REQUIRED_CHECKS
    )
    issue_list = [dict(item) for item in (findings or [])]
    unresolved = any(
        (item.get("severity") in {"critical", "blocker"} and item.get("status") != "resolved")
        or (item.get("severity") == "suggestion" and item.get("status") not in {"resolved", "accepted"})
        for item in issue_list
    )
    passed = not static and semantic_ok and not unresolved
    return {
        "version": REVIEW_VERSION,
        "status": "pass" if passed else "revise",
        "operation": operation,
        "prompt_sha256": prompt_sha256(prompt),
        "reference_labels": expected or [],
        "reference_context_sha256": reference_context_hash or reference_context_sha256({}),
        "generation_context_sha256": generation_context_hash or generation_context_sha256({
            "duration": duration_seconds,
            "shot_policy": shot_policy,
        }),
        "duration_seconds": duration_seconds,
        "shot_policy": shot_policy,
        "reviewer": reviewer,
        "static_findings": static,
        "checks": structured_checks,
        "findings": issue_list,
    }


def _schema_findings(report: Mapping[str, Any]) -> list[str]:
    """Return readable JSON Schema errors for the review-report contract."""
    try:
        from jsonschema import Draft202012Validator
    except ImportError:
        return ["jsonschema is required to validate the H3 prompt-review report"]
    schema_path = Path(__file__).resolve().parents[1] / "schemas" / "tools" / "h3_prompt_review.schema.json"
    try:
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
    except OSError as exc:
        return [f"could not load H3 prompt-review schema: {exc}"]
    return [error.message for error in Draft202012Validator(schema).iter_errors(report)]


def validate_h3_prompt_review(
    prompt: str,
    operation: str,
    report: Mapping[str, Any] | None,
    *,
    expected_reference_labels: Sequence[str] | None = None,
    expected_reference_context_sha256: str | None = None,
    expected_generation_context_sha256: str | None = None,
    expected_duration_seconds: float | None = None,
    expected_shot_policy: str = "multi_shot",
) -> list[str]:
    """Validate a hash-bound report and fail closed on structural/semantic gaps."""
    if not isinstance(report, Mapping):
        return ["H3 prompt review is required before generation"]
    errors: list[str] = []
    errors.extend("review report schema: " + item for item in _schema_findings(report))
    if report.get("version") != REVIEW_VERSION:
        errors.append(f"H3 prompt review version must be {REVIEW_VERSION}")
    if report.get("prompt_sha256") != prompt_sha256(prompt):
        errors.append("H3 prompt review hash does not match the submitted prompt")
    if report.get("operation") != operation:
        errors.append("H3 prompt review operation does not match the submitted operation")
    if report.get("status") != "pass":
        errors.append("H3 prompt review status must be pass")
    expected = list(expected_reference_labels or [])
    if list(report.get("reference_labels") or []) != expected:
        errors.append("H3 prompt review reference labels do not match loaded references")
    if expected_reference_context_sha256 is not None and report.get("reference_context_sha256") != expected_reference_context_sha256:
        errors.append("H3 prompt review reference context changed since review")
    if expected_generation_context_sha256 is not None and report.get("generation_context_sha256") != expected_generation_context_sha256:
        errors.append("H3 prompt review generation parameters changed since review")
    if expected_duration_seconds is not None and report.get("duration_seconds") != expected_duration_seconds:
        errors.append("H3 prompt review duration does not match the effective generation duration")
    if report.get("shot_policy", "multi_shot") != expected_shot_policy:
        errors.append("H3 prompt review shot policy does not match the generation request")
    if _mode(operation) == "ref2va" and expected_reference_labels is not None and not expected:
        errors.append("Ref2VA generation requires at least one resolved reference label")
    static = static_prompt_findings(
        prompt,
        operation,
        expected if expected_reference_labels is not None else None,
        duration_seconds=expected_duration_seconds,
        shot_policy=expected_shot_policy,
    )
    if static:
        errors.extend(static)
    if list(report.get("static_findings") or []) != static:
        errors.append("H3 prompt review static findings are stale; rerun the review on the final prompt")
    checks = report.get("checks")
    if not isinstance(checks, Mapping):
        errors.append("H3 prompt review semantic checklist is missing")
    else:
        for name in REQUIRED_CHECKS:
            entry = checks.get(name)
            if not isinstance(entry, Mapping):
                errors.append(f"H3 prompt review is missing checklist item: {name}")
                continue
            status = entry.get("status")
            evidence = str(entry.get("evidence", "")).strip()
            if status not in {"pass", "not_applicable"}:
                errors.append(f"H3 prompt review checklist is not passed: {name}")
            if len(evidence) < 12:
                errors.append(f"H3 prompt review needs evidence for checklist item: {name}")
    if not str(report.get("reviewer", "")).strip():
        errors.append("H3 prompt review reviewer is missing")
    for item in report.get("findings") or []:
        if not isinstance(item, Mapping):
            errors.append("H3 prompt review contains a malformed finding")
            continue
        if item.get("severity") in {"critical", "blocker"} and item.get("status") != "resolved":
            errors.append("H3 prompt review has an unresolved critical finding")
        if item.get("severity") == "suggestion" and item.get("status") not in {"resolved", "accepted"}:
            errors.append("H3 prompt review has an unresolved suggestion")
    return list(dict.fromkeys(errors))


def _expected_labels(inputs: Mapping[str, Any]) -> list[str]:
    labels: list[str] = []
    operation = str(inputs.get("operation", "text_to_video"))
    if operation in {"image_to_video", "first_last_frame_to_video"}:
        first = any(inputs.get(key) for key in (
            "first_frame_image_path", "first_frame_image", "image_url", "image_path",
            "reference_image_url", "reference_image_path",
        ))
        last = any(inputs.get(key) for key in (
            "last_frame_image_path", "last_frame_image", "last_image_url", "end_image_url",
        ))
        first = first or bool(inputs.get("reference_image_paths"))
        count = int(first) + (int(last) if operation == "first_last_frame_to_video" else 0)
        return [f"<Picture {i}>" for i in range(1, count + 1)]
    for row in inputs.get("refmod_assets") or []:
        if not isinstance(row, Mapping):
            continue
        labels.extend(str(x) for x in (row.get("prompt_labels") or [row.get("prompt_label")]) if x)
    labels.extend(str(x) for x in inputs.get("refmod_labels") or [])
    if labels and not inputs.get("tela_mixed_references"):
        return labels
    images = list(inputs.get("reference_image_urls") or []) + list(inputs.get("reference_image_paths") or [])
    images += list(inputs.get("reference_images") or []) if isinstance(inputs.get("reference_images"), list) else []
    if isinstance(inputs.get("reference_images"), Mapping):
        images += list(inputs["reference_images"].values())
    if inputs.get("image_url") or inputs.get("reference_image_url") or inputs.get("image_path") or inputs.get("reference_image_path") or inputs.get("first_frame_image_path") or inputs.get("first_frame_image"):
        images.append("image")
    videos = list(inputs.get("reference_video_urls") or []) + list(inputs.get("reference_video_paths") or [])
    if isinstance(inputs.get("reference_videos"), Mapping):
        videos += list(inputs["reference_videos"].values())
    if inputs.get("reference_video_url") or inputs.get("reference_video_path"):
        videos.append("video")
    if inputs.get("video_url") or inputs.get("video_path"):
        videos.append("source-video")
    audio = list(inputs.get("reference_audio_urls") or []) + list(inputs.get("reference_audio_paths") or [])
    if isinstance(inputs.get("reference_audio"), Mapping):
        audio += list(inputs["reference_audio"].values())
    if inputs.get("reference_audio_url"):
        audio.append("audio")
    refers = inputs.get("refers") or []
    if refers:
        images, videos, audio = [], [], []
        for item in refers:
            if not isinstance(item, Mapping):
                continue
            kind = str(item.get("type", "image")).lower()
            {"image": images, "video": videos, "audio": audio}.get(kind, []).append(item)
    return [*labels, *(f"<Picture {i}>" for i in range(1, len(images)+1)),
            *(f"<Video {i}>" for i in range(1, len(videos)+1)),
            *(f"<Audio {i}>" for i in range(1, len(audio)+sum(inputs.get("reference_video_has_audio") or [])+1))]


def is_h3_request(tool_name: str, inputs: Mapping[str, Any]) -> bool:
    model = str(inputs.get("model", "")).lower()
    family = str(inputs.get("model_family", "")).lower()
    workflow_model = str(inputs.get("workflow_model", "")).lower()
    if tool_name == "tela_video":
        return True
    if tool_name == "minimax_fal_video":
        return True
    if tool_name == "minimax_video":
        return inputs.get("model", "MiniMax-H3") == "MiniMax-H3"
    if tool_name == "runway_video":
        return model == "hailuo3"
    if tool_name == "atlas_video":
        return model.startswith("minimax/h3/")
    if tool_name == "comfyui_video":
        if family in {"minimax_h3_api", "minimax_h3_local", "minimax_h3_hyperflow_local"} or "minimax-h3" in workflow_model or "minimax h3" in workflow_model:
            return True
        workflow = inputs.get("workflow_json")
        if isinstance(workflow, str):
            try:
                workflow = json.loads(workflow)
            except (json.JSONDecodeError, TypeError):
                workflow = None
        if workflow is None and inputs.get("workflow_path"):
            try:
                workflow = json.loads(Path(str(inputs["workflow_path"])).read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                workflow = None
        if workflow is not None:
            encoded = json.dumps(workflow, ensure_ascii=False).lower()
            return any(token in encoded for token in ("minimaxh3", "minimax_h3", "minimax-h3", "hailuo03"))
    return False


def h3_workflow_prompt_findings(
    workflow: Mapping[str, Any],
    reviewed_prompt: str,
    expected_frame_count: int | None = None,
) -> list[str]:
    """Ensure a ComfyUI graph actually submits the reviewed prompt to an H3 node.

    Custom workflows can carry their own hard-coded text while the top-level
    ``prompt`` argument is unused. The report hash alone cannot catch that
    mismatch, so inspect prompt-bearing inputs on MiniMax/Hailuo/H3 nodes after
    all workflow bindings and RefMod transformations have been applied.
    """
    prompt_values: list[str] = []
    h3_frame_counts: list[int] = []

    def collect(value: Any, key: str = "") -> None:
        if isinstance(value, Mapping):
            for child_key, child in value.items():
                collect(child, str(child_key))
        elif isinstance(value, list):
            for child in value:
                collect(child, key)
        elif isinstance(value, str) and key.lower() in {"prompt", "text"}:
            prompt_values.append(value)

    h3_nodes = 0
    partner_nodes = 0
    for node in workflow.values():
        if not isinstance(node, Mapping):
            continue
        class_type = str(node.get("class_type", "")).lower()
        if not any(token in class_type for token in ("minimax", "hailuo", "h3")):
            continue
        inputs = node.get("inputs")
        if not isinstance(inputs, Mapping):
            continue
        h3_nodes += 1
        if "minimaxhailuo03texttovideonode" in class_type:
            partner_nodes += 1
        collect(inputs)
        length = _number(inputs.get("length"))
        if length is not None and length.is_integer():
            h3_frame_counts.append(int(length))

    if not h3_nodes:
        return ["ComfyUI workflow has no identifiable MiniMax/Hailuo/H3 node to receive the reviewed prompt"]
    if reviewed_prompt not in prompt_values:
        return ["ComfyUI H3 workflow does not pass the exact reviewed prompt to an H3 prompt input"]
    if expected_frame_count is not None and h3_frame_counts and any(
        frames != expected_frame_count for frames in h3_frame_counts
    ):
        return ["ComfyUI H3 workflow frame count differs from the reviewed frame count"]
    if expected_frame_count is not None and not h3_frame_counts and not partner_nodes:
        return ["ComfyUI H3 workflow has no resolvable frame count to compare with the review"]
    return []


def h3_tool_review_errors(tool_name: str, inputs: Mapping[str, Any]) -> list[str]:
    if not is_h3_request(tool_name, inputs):
        return []
    if tool_name == "comfyui_video" and inputs.get("resume_prompt_id"):
        # A resume call recovers an already-submitted job; it creates no new prompt.
        return []
    if not isinstance(inputs.get("h3_prompt_review"), Mapping):
        return ["H3 prompt review is required before generation"]
    duration = effective_duration_seconds(inputs)
    if duration is None:
        return ["MiniMax H3 prompt review blocked generation: effective duration/frame count is unresolved"]
    if duration <= 0 or duration > 15:
        return ["MiniMax H3 prompt review blocked generation: H3 segments must not exceed 15 seconds"]
    frame_count = effective_frame_count(inputs)
    local_comfy_h3 = tool_name == "comfyui_video" and not is_comfy_h3_partner_workflow(inputs)
    if local_comfy_h3 and frame_count is None:
        return ["MiniMax H3 prompt review blocked generation: local workflow frame count is unresolved"]
    if local_comfy_h3 and frame_count is not None:
        frame_rate = _number(inputs.get("frame_rate") or inputs.get("fps")) or workflow_frame_rate(inputs) or 24.0
        workflow_rates = _workflow_frame_rates(inputs)
        if workflow_rates and any(rate != workflow_rates[0] for rate in workflow_rates[1:]):
            return ["MiniMax H3 prompt review blocked generation: workflow output nodes disagree on frame rate"]
        if frame_rate != 24.0:
            return ["MiniMax H3 prompt review blocked generation: local H3 length must use 24 fps"]
        if frame_count < 5 or (frame_count - 5) % 17 != 0:
            return ["MiniMax H3 prompt review blocked generation: local H3 length must align to 17k+5 frames"]
    return validate_h3_prompt_review(
        str(inputs.get("prompt") or ""),
        str(inputs.get("operation") or inputs.get("generation_mode") or "text_to_video"),
        inputs.get("h3_prompt_review"),
        expected_reference_labels=_expected_labels(inputs),
        expected_reference_context_sha256=reference_context_sha256(inputs),
        expected_generation_context_sha256=generation_context_sha256(inputs),
        expected_duration_seconds=duration,
        expected_shot_policy=str(inputs.get("shot_policy", "multi_shot")),
    )

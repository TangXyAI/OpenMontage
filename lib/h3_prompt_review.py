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


REVIEW_VERSION = "1.0"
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
    "action_and_state",
    "framing_and_camera",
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


def _timeline_findings(description: str) -> list[str]:
    """Check the deterministic shot-boundary syntax from the H3 guides."""
    matches = list(_SHOT_RE.finditer(description))
    if not matches or matches[0].group(1) != "1":
        return ["shot description must begin with [Shot 1]"]
    findings: list[str] = []
    numbers = [int(match.group(1)) for match in matches]
    if numbers != list(range(1, len(numbers) + 1)):
        findings.append("shot headers must be numbered sequentially from [Shot 1]")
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
        previous_time = cut_time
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
) -> list[str]:
    """Return blocking structural findings for official H3 prompt formats."""
    findings: list[str] = []
    if not isinstance(prompt, str) or not prompt.strip():
        return ["prompt is empty"]
    if len(prompt) > 7000:
        findings.append("prompt exceeds the 7000-character H3 limit")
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
    findings.extend(_timeline_findings(sections.get(description_section, "")))

    if mode == "ref2va":
        section_defs = sections.get("subject_definitions", "")
        declared = [f"<{kind.title()} {num}>" for kind, num in _LABEL_RE.findall(section_defs)]
        used = [f"<{kind.title()} {num}>" for kind, num in _LABEL_RE.findall(prompt)]
        missing_defs = sorted(set(used) - set(declared))
        if missing_defs:
            findings.append("reference labels used without definitions: " + ", ".join(missing_defs))
        for label in expected_reference_labels or ():
            if label not in sections.get("detailed_description", ""):
                findings.append(f"loaded reference label is not assigned an on-screen role in detailed_description: {label}")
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
    if mode == "i2va" and not re.search(r"(?i)at\s+0\.00\s+seconds|0\.00-second mark", prompt):
        findings.append("I2VA requires an explicit first-frame alignment instruction at 0.00 seconds")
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
    findings: Sequence[Mapping[str, Any]] | None = None,
    reviewer: str = "OpenMontage MiniMax H3 reviewer",
) -> dict[str, Any]:
    """Build the audit report after the agent has completed semantic checks."""
    expected = list(reference_labels) if reference_labels is not None else None
    static = static_prompt_findings(prompt, operation, expected)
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
    if _mode(operation) == "ref2va" and expected_reference_labels is not None and not expected:
        errors.append("Ref2VA generation requires at least one resolved reference label")
    static = static_prompt_findings(prompt, operation, expected if expected_reference_labels is not None else None)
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
        count = int(first) + (int(last) if operation == "first_last_frame_to_video" else 0)
        return [f"<Picture {i}>" for i in range(1, count + 1)]
    for row in inputs.get("refmod_assets") or []:
        if not isinstance(row, Mapping):
            continue
        labels.extend(str(x) for x in (row.get("prompt_labels") or [row.get("prompt_label")]) if x)
    if labels:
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
    return [*(f"<Picture {i}>" for i in range(1, len(images)+1)),
            *(f"<Video {i}>" for i in range(1, len(videos)+1)),
            *(f"<Audio {i}>" for i in range(1, len(audio)+1))]


def is_h3_request(tool_name: str, inputs: Mapping[str, Any]) -> bool:
    model = str(inputs.get("model", "")).lower()
    family = str(inputs.get("model_family", "")).lower()
    workflow_model = str(inputs.get("workflow_model", "")).lower()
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


def h3_workflow_prompt_findings(workflow: Mapping[str, Any], reviewed_prompt: str) -> list[str]:
    """Ensure a ComfyUI graph actually submits the reviewed prompt to an H3 node.

    Custom workflows can carry their own hard-coded text while the top-level
    ``prompt`` argument is unused. The report hash alone cannot catch that
    mismatch, so inspect prompt-bearing inputs on MiniMax/Hailuo/H3 nodes after
    all workflow bindings and RefMod transformations have been applied.
    """
    prompt_values: list[str] = []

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
        collect(inputs)

    if not h3_nodes:
        return ["ComfyUI workflow has no identifiable MiniMax/Hailuo/H3 node to receive the reviewed prompt"]
    if reviewed_prompt not in prompt_values:
        return ["ComfyUI H3 workflow does not pass the exact reviewed prompt to an H3 prompt input"]
    return []


def h3_tool_review_errors(tool_name: str, inputs: Mapping[str, Any]) -> list[str]:
    if not is_h3_request(tool_name, inputs):
        return []
    if tool_name == "comfyui_video" and inputs.get("resume_prompt_id"):
        # A resume call recovers an already-submitted job; it creates no new prompt.
        return []
    return validate_h3_prompt_review(
        str(inputs.get("prompt") or ""),
        str(inputs.get("operation") or inputs.get("generation_mode") or "text_to_video"),
        inputs.get("h3_prompt_review"),
        expected_reference_labels=_expected_labels(inputs),
        expected_reference_context_sha256=reference_context_sha256(inputs),
    )

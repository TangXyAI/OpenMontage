"""Build valid, explicit H3 review payloads for provider contract tests."""

from __future__ import annotations

from typing import Any

from lib.h3_prompt_review import (
    REQUIRED_CHECKS,
    build_h3_prompt_review,
    effective_duration_seconds,
    generation_context_sha256,
    reference_context_sha256,
)


def reviewed_h3_inputs(inputs: dict[str, Any]) -> dict[str, Any]:
    data = dict(inputs)
    operation = str(data.get("operation", "text_to_video"))
    original = str(data.get("prompt", "test shot"))
    labels: list[str] = []
    for row in data.get("refmod_assets") or []:
        labels.extend(row.get("prompt_labels") or [row.get("prompt_label")])
    if not labels:
        if operation == "first_last_frame_to_video":
            labels = ["<Picture 1>", "<Picture 2>"]
        elif operation in {"reference_to_video", "video_to_video", "video_to_video_reference"}:
            count = len(data.get("reference_image_paths") or []) + len(data.get("reference_image_urls") or [])
            count += len(data.get("reference_images") or {}) if isinstance(data.get("reference_images"), dict) else 0
            count += int(any(data.get(k) for k in ("reference_image_path", "reference_image_url", "image_url")))
            labels += [f"<Picture {i}>" for i in range(1, count + 1)]
            videos = list(data.get("reference_video_urls") or []) + list(data.get("reference_video_paths") or [])
            if data.get("video_url") or data.get("video_path"):
                videos.append(data.get("video_url") or data.get("video_path"))
            videos += list((data.get("reference_videos") or {}).values()) if isinstance(data.get("reference_videos"), dict) else []
            labels += [f"<Video {i}>" for i in range(1, len(videos) + 1)]
            audios = list(data.get("reference_audio_urls") or []) + list(data.get("reference_audio_paths") or [])
            labels += [f"<Audio {i}>" for i in range(1, len(audios) + 1)]
        elif operation == "image_to_video" or any(data.get(k) for k in ("reference_image_path", "reference_image_url", "image_url", "reference_image_paths", "reference_image_urls")):
            count = len(data.get("reference_image_paths") or []) + len(data.get("reference_image_urls") or [])
            count += int(any(data.get(k) for k in ("reference_image_path", "reference_image_url", "image_url", "first_frame_image_path", "first_frame_image")))
            labels = [f"<Picture {i}>" for i in range(1, max(count, 1) + 1)]

    if operation in {"reference_to_video", "video_to_video", "video_to_video_reference", "video_edit"}:
        definitions = []
        retention = []
        details = []
        for index, label in enumerate(labels, 1):
            kind = label.split()[0][1:]
            if kind == "Picture":
                name = f"<Subject {index}>"
                definitions.append(f"{name} is the approved referenced subject or composition anchor in {label}.")
                retention.append(f"{name} (appears in [Shot 1]): fully_preserved - retain the referenced appearance and framing.")
                details.append(f"Preserve {name} from {label}.")
            else:
                definitions.append(f"{label} is the approved {kind.lower()} reference.")
                marker = "weak_reference" if kind == "Video" else "reference"
                retention.append(f"{label}: {marker} - use only its designated timing, style or sound cues.")
                details.append(f"Follow {label} only for its designated reference role.")
        data["prompt"] = (
            "subject_definitions:\n" + "\n".join(definitions) + "\n\n"
            "summary:\n[reference generation] One continuous test shot using the listed references.\n\n"
            "retention_analysis:\n" + "\n".join(retention) + "\n\n"
            "detailed_description:\n[Shot 1] " + " ".join(details + [original]) + "\n\n"
            "overall_soundscape:\nQuiet test ambience.\n\nnon_diegetic_music:\nN/A"
        )
    else:
        alignment = ""
        if operation == "image_to_video":
            alignment = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\n"
        elif operation == "first_last_frame_to_video":
            duration = effective_duration_seconds(data) or 5.0
            alignment = (
                "How the reference pictures align with the target video — "
                "Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; "
                f"Picture 2 (from Shot 1) aligns with the {duration:.2f}-second mark of the target video.\n\n"
            )
        details = " ".join(f"Anchor to {label}." for label in labels)
        data["prompt"] = (
            alignment + "integrated_multimodal_description: [Shot 1] " + details + " " + original + "\n\n"
            "overall_soundscape: Quiet test ambience.\n\nnon_diegetic_music: N/A"
        )

    checks = {
        name: {"status": "pass", "evidence": f"Test fixture confirms {name.replace('_', ' ')} against the test scenario."}
        for name in REQUIRED_CHECKS
    }
    data["h3_prompt_review"] = build_h3_prompt_review(
        data["prompt"], operation, checks, reference_labels=labels,
        reference_context_hash=reference_context_sha256(data),
        generation_context_hash=generation_context_sha256(data),
        duration_seconds=effective_duration_seconds(data),
        shot_policy=data.get("shot_policy", "multi_shot"),
    )
    if data["h3_prompt_review"]["status"] != "pass":
        raise AssertionError(data["h3_prompt_review"]["static_findings"])
    return data

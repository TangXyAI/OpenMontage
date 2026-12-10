from lib.h3_prompt_review import (
    REQUIRED_CHECKS,
    REVIEW_VERSION,
    build_h3_prompt_review,
    static_prompt_findings,
    validate_h3_prompt_review,
    h3_tool_review_errors,
    is_h3_request,
    reference_context_sha256,
)


def ref2va_prompt(dialogue_section: str = "detailed_description") -> str:
    spoken_line = "The woman (S1) says: <d>[Chinese] 车门还没开。</d>"
    dialogue = spoken_line if dialogue_section == "detailed_description" else ""
    soundscape_dialogue = spoken_line if dialogue_section == "overall_soundscape" else ""
    return f"""subject_definitions:
<Subject 1> is Meng in approved wardrobe, referenced by <Picture 1>.

summary:
[reference generation] One continuous six-second shot using <Subject 1>.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - face and clothing match <Picture 1>.

detailed_description:
[Shot 1] <Subject 1> from <Picture 1> sits in the back seat. She looks toward the window once, then settles still. The camera holds a medium close shot with unmarked glass and plain upholstery. {dialogue}

overall_soundscape:
Low engine hum and light rain. {soundscape_dialogue}

non_diegetic_music:
N/A
"""


def passed_checks():
    return {
        name: {"status": "pass", "evidence": f"Reviewed {name.replace('_', ' ')} against shot spec and references."}
        for name in REQUIRED_CHECKS
    }


def test_scene_view_binding_is_required():
    assert REVIEW_VERSION == "1.3"
    assert "scene_view_binding" in REQUIRED_CHECKS


def test_previous_review_version_is_rejected():
    prompt = ref2va_prompt()
    report = build_h3_prompt_review(
        prompt, "reference_to_video", passed_checks(), reference_labels=["<Picture 1>"]
    )
    stale = {**report, "version": "1.2"}
    errors = validate_h3_prompt_review(
        prompt, "reference_to_video", stale, expected_reference_labels=["<Picture 1>"]
    )
    assert any("version" in error for error in errors), errors


def test_ref2va_valid_review_is_bound_to_exact_prompt_and_references():
    prompt = ref2va_prompt()
    labels = ["<Picture 1>"]
    report = build_h3_prompt_review(
        prompt, "reference_to_video", passed_checks(), reference_labels=labels
    )
    assert report["status"] == "pass"
    assert validate_h3_prompt_review(
        prompt, "reference_to_video", report, expected_reference_labels=labels
    ) == []


def test_dialogue_in_overall_soundscape_is_a_blocking_finding():
    prompt = ref2va_prompt(dialogue_section="overall_soundscape")
    findings = static_prompt_findings(prompt, "reference_to_video", ["<Picture 1>"])
    assert any("spoken dialogue" in finding for finding in findings)


def test_changed_prompt_invalidates_previous_review_hash():
    prompt = ref2va_prompt()
    report = build_h3_prompt_review(
        prompt, "reference_to_video", passed_checks(), reference_labels=["<Picture 1>"]
    )
    altered = prompt.replace("The camera holds a medium close shot", "The camera holds a tight close shot")
    errors = validate_h3_prompt_review(
        altered, "reference_to_video", report, expected_reference_labels=["<Picture 1>"]
    )
    assert any("hash does not match" in error for error in errors)


def test_missing_semantic_check_blocks_review():
    prompt = ref2va_prompt()
    checks = passed_checks()
    del checks["scene_geometry"]
    report = build_h3_prompt_review(
        prompt, "reference_to_video", checks, reference_labels=["<Picture 1>"]
    )
    assert report["status"] == "revise"
    assert validate_h3_prompt_review(
        prompt, "reference_to_video", report, expected_reference_labels=["<Picture 1>"]
    )


def test_mismatched_loaded_refmod_labels_block_review():
    prompt = ref2va_prompt()
    report = build_h3_prompt_review(
        prompt, "reference_to_video", passed_checks(), reference_labels=["<Picture 1>"]
    )
    errors = validate_h3_prompt_review(
        prompt, "reference_to_video", report, expected_reference_labels=["<Picture 1>", "<Picture 2>"]
    )
    assert any("labels do not match" in error or "missing from prompt" in error for error in errors)


def test_ref2va_audio_reference_without_visual_reference_is_blocked():
    prompt = ref2va_prompt().replace("<Picture 1>", "<Audio 1>")
    findings = static_prompt_findings(prompt, "reference_to_video", ["<Audio 1>"])
    assert any("audio references require" in finding for finding in findings)


def test_reference_content_change_invalidates_h3_prompt_review(tmp_path):
    media = tmp_path / "reference.png"
    media.write_bytes(b"approved reference v1")
    context = {"reference_image_path": str(media)}
    prompt = ref2va_prompt()
    report = build_h3_prompt_review(
        prompt,
        "reference_to_video",
        passed_checks(),
        reference_labels=["<Picture 1>"],
        reference_context_hash=reference_context_sha256(context),
    )
    media.write_bytes(b"replacement reference v2")
    errors = validate_h3_prompt_review(
        prompt,
        "reference_to_video",
        report,
        expected_reference_labels=["<Picture 1>"],
        expected_reference_context_sha256=reference_context_sha256(context),
    )
    assert any("reference context changed" in error for error in errors)


def test_cjk_descriptive_prose_is_blocked_but_dialogue_literal_is_allowed():
    prompt = ref2va_prompt().replace("Meng in approved wardrobe", "孟晚棠 in approved wardrobe")
    findings = static_prompt_findings(prompt, "reference_to_video", ["<Picture 1>"])
    assert any("descriptive prose must be English" in finding for finding in findings)


def test_every_h3_route_requires_review_before_dispatch():
    for tool, inputs in [
        ("comfyui_video", {"model_family": "minimax_h3_local", "operation": "reference_to_video"}),
        ("minimax_video", {"model": "MiniMax-H3", "operation": "text_to_video"}),
        ("minimax_fal_video", {"operation": "text_to_video"}),
        ("runway_video", {"model": "hailuo3", "operation": "text_to_video"}),
        ("atlas_video", {"model": "minimax/h3/reference-to-video", "operation": "reference_to_video"}),
    ]:
        inputs["prompt"] = "draft"
        assert any("review is required" in error for error in h3_tool_review_errors(tool, inputs))


def test_non_h3_routes_do_not_require_h3_review():
    assert h3_tool_review_errors("comfyui_video", {"model_family": "wan2.2", "prompt": "draft"}) == []
    assert h3_tool_review_errors("runway_video", {"model": "gen4_turbo", "prompt": "draft"}) == []


def test_custom_comfyui_workflow_is_detected_as_h3_even_without_model_family():
    workflow = {"1": {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": {"prompt": "test"}}}
    assert is_h3_request("comfyui_video", {"workflow_json": workflow})


def test_base_text_to_video_uses_the_three_official_fields():
    prompt = """integrated_multimodal_description: [Shot 1] A car stops outside the mansion. Hold the upstairs window in frame.

overall_soundscape: Low engine rumble and rain.

non_diegetic_music: N/A
"""
    assert static_prompt_findings(prompt, "text_to_video") == []


def test_image_to_video_requires_first_frame_alignment():
    prompt = """For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] A curtain moves once and settles.
overall_soundscape: Rain outside the window.
non_diegetic_music: N/A
"""
    assert static_prompt_findings(prompt, "image_to_video", ["<Picture 1>"]) == []


def test_first_last_frame_requires_both_boundary_frames():
    prompt = """How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 6.00-second mark of the target video.

integrated_multimodal_description: [Shot 1] The video begins from <Picture 1> and the action reaches <Picture 2> at the end: a car stops and a curtain shifts once.
overall_soundscape: Rain and distant traffic.
non_diegetic_music: N/A
"""
    assert static_prompt_findings(prompt, "first_last_frame_to_video", ["<Picture 1>", "<Picture 2>"]) == []


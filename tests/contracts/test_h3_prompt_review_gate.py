"""H3 generators must reject unreviewed prompts before external submission."""

from tools.video.comfyui_video import ComfyUIVideo
from tools.video.atlas_video import AtlasVideo
from tools.video.minimax_fal_video import MiniMaxFalVideo
from tools.video.minimax_video import MiniMaxVideo
from tools.video.runway_video import RunwayVideo
from lib.h3_prompt_review import REQUIRED_CHECKS, build_h3_prompt_review


def _is_review_block(result) -> bool:
    return not result.success and "H3 prompt review" in (result.error or "")


def test_direct_minimax_h3_api_blocks_missing_prompt_review_before_auth():
    result = MiniMaxVideo().execute({"model": "MiniMax-H3", "prompt": "draft"})
    assert _is_review_block(result)


def test_fal_minimax_h3_blocks_missing_prompt_review_before_auth():
    result = MiniMaxFalVideo().execute({"operation": "text_to_video", "prompt": "draft"})
    assert _is_review_block(result)


def test_runway_hailuo3_blocks_missing_prompt_review_before_auth():
    result = RunwayVideo().execute({"model": "hailuo3", "prompt": "draft"})
    assert _is_review_block(result)


def test_local_comfyui_h3_blocks_missing_prompt_review_before_workflow_load(monkeypatch):
    import tools.video.comfyui_video as comfy_module

    class ReadyComfyClient:
        server_url = "http://127.0.0.1:8188"

        def __init__(self, *args, **kwargs):
            pass

        def is_available(self):
            return True

        def bind_workflow(self, workflow, *_args, **_kwargs):
            return workflow

    monkeypatch.setattr(comfy_module, "ComfyUIClient", ReadyComfyClient)
    result = ComfyUIVideo().execute({
        "model_family": "minimax_h3_local",
        "operation": "reference_to_video",
        "prompt": "draft",
        "workflow_json": '{"9":{"inputs":{}}}',
        "output_node": "243",
        "seed": 1,
    })
    assert _is_review_block(result)


def test_custom_workflow_h3_is_guarded_even_if_model_family_was_mislabeled(monkeypatch):
    import json
    import tools.video.comfyui_video as comfy_module

    class ReadyComfyClient:
        server_url = "http://127.0.0.1:8188"

        def __init__(self, *args, **kwargs):
            pass

        def is_available(self):
            return True

        def bind_workflow(self, workflow, *_args, **_kwargs):
            return workflow

    monkeypatch.setattr(comfy_module, "ComfyUIClient", ReadyComfyClient)
    result = ComfyUIVideo().execute({
        "model_family": "wan2.2",
        "operation": "text_to_video",
        "prompt": "draft",
        "workflow_json": json.dumps({"5": {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": {}}, "9": {"class_type": "SaveVideo", "inputs": {}}}),
        "output_node": "9",
        "seed": 1,
    })
    assert _is_review_block(result)


def test_atlas_h3_blocks_missing_prompt_review_before_auth():
    result = AtlasVideo().execute({"model": "minimax/h3/reference-to-video", "prompt": "draft"})
    assert _is_review_block(result)


def test_valid_review_passes_gate_and_reaches_downstream_provider_check(monkeypatch):
    prompt = """integrated_multimodal_description: [Shot 1] A car stops outside a dark mansion.
overall_soundscape: Low engine rumble and rain.
non_diegetic_music: N/A
"""
    checks = {
        name: {"status": "pass", "evidence": f"Reviewed {name} against the approved shot specification."}
        for name in REQUIRED_CHECKS
    }
    report = build_h3_prompt_review(prompt, "text_to_video", checks, reference_labels=[])
    assert report["status"] == "pass"
    monkeypatch.setattr(MiniMaxVideo, "_get_api_key", staticmethod(lambda: None))
    result = MiniMaxVideo().execute({"model": "MiniMax-H3", "prompt": prompt, "h3_prompt_review": report})
    assert not result.success
    assert "MINIMAX_API_KEY not set" in result.error


def _base_checks():
    return {
        name: {"status": "pass", "evidence": f"Reviewed {name} against the approved shot specification."}
        for name in REQUIRED_CHECKS
    }


def test_review_requires_background_dynamics_evidence():
    prompt = """integrated_multimodal_description: [Shot 1] A car stops outside a dark mansion.
overall_soundscape: Low engine rumble and rain.
non_diegetic_music: N/A
"""
    checks = {name: value for name, value in _base_checks().items() if name != "background_dynamics"}
    report = build_h3_prompt_review(prompt, "text_to_video", checks, reference_labels=[])
    assert report["status"] == "revise"


def test_review_requires_camera_action_sync_evidence():
    prompt = """integrated_multimodal_description: [Shot 1] A car stops outside a dark mansion.
overall_soundscape: Low engine rumble and rain.
non_diegetic_music: N/A
"""
    checks = {name: value for name, value in _base_checks().items() if name != "camera_action_sync"}
    report = build_h3_prompt_review(prompt, "text_to_video", checks, reference_labels=[])
    assert report["status"] == "revise"


def test_review_version_is_1_2():
    from lib.h3_prompt_review import REVIEW_VERSION
    assert REVIEW_VERSION == "1.2"


def test_validate_rejects_stale_version_and_missing_check():
    from lib.h3_prompt_review import validate_h3_prompt_review

    prompt = """integrated_multimodal_description: [Shot 1] A car stops outside a dark mansion.
overall_soundscape: Low engine rumble and rain.
non_diegetic_music: N/A
"""
    report = build_h3_prompt_review(prompt, "text_to_video", _base_checks(), reference_labels=[])
    assert report["status"] == "pass"

    stale = {**report, "version": "1.1"}
    stale_errors = validate_h3_prompt_review(prompt, "text_to_video", stale, expected_reference_labels=[])
    assert any("version" in error for error in stale_errors), stale_errors

    missing = {
        **report,
        "checks": {name: value for name, value in report["checks"].items() if name != "camera_action_sync"},
    }
    missing_errors = validate_h3_prompt_review(prompt, "text_to_video", missing, expected_reference_labels=[])
    assert any("camera_action_sync" in error for error in missing_errors), missing_errors


import hashlib
from fractions import Fraction

import pytest

def test_24_to_30_uses_distinct_frames_from_interpolated_48fps_grid():
    from lib.short_drama_postprocessing import dense_frame_indices
    indices = dense_frame_indices(source_frames=73, source_fps=Fraction(24), target_fps=Fraction(30))
    assert len(indices) == 91
    assert indices[0] == 0 and indices[-1] == 144
    assert len(set(indices)) == len(indices)
    assert max(indices) < 145


def test_comparison_requires_the_approved_source_bytes(tmp_path):
    from lib.short_drama_postprocessing import validate_comparison_plan
    source = tmp_path / "source.mp4"
    source.write_bytes(b"approved footage")
    plan = {"approved": True, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", "realesrgan"]}
    validate_comparison_plan(plan, source)
    source.write_bytes(b"changed footage")
    with pytest.raises(ValueError, match="source"):
        validate_comparison_plan(plan, source)


def test_comparison_rejects_unapproved_or_incomplete_route_plan(tmp_path):
    from lib.short_drama_postprocessing import validate_comparison_plan
    source = tmp_path / "source.mp4"
    source.write_bytes(b"footage")
    plan = {"approved": False, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", "realesrgan"]}
    with pytest.raises(ValueError, match="approved"):
        validate_comparison_plan(plan, source)
    plan.update(approved=True, routes=["rife"])
    with pytest.raises(ValueError, match="routes"):
        validate_comparison_plan(plan, source)


def test_comparison_rejects_malformed_route_values(tmp_path):
    from lib.short_drama_postprocessing import validate_comparison_plan
    source = tmp_path / "source.mp4"
    source.write_bytes(b"footage")
    plan = {"approved": True, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "routes": ["rife", "film", ["realesrgan"]]}
    with pytest.raises(ValueError, match="routes"):
        validate_comparison_plan(plan, source)

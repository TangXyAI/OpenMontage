"""Validation primitives for short-drama comparison plans.

These helpers do not submit workflows or mark any project asset approved.
"""

from __future__ import annotations

import hashlib
from fractions import Fraction
from pathlib import Path
from typing import Any, Mapping


def dense_frame_indices(*, source_frames: int, source_fps: Fraction, target_fps: Fraction) -> list[int]:
    """Pick output times from a 2x interpolated grid without repeating frames.

    The last input frame has no successor, so callers must still check the
    encoded output's duration and tail against the original media.
    """
    source_fps, target_fps = Fraction(source_fps), Fraction(target_fps)
    if source_frames < 2 or source_fps <= 0 or not source_fps < target_fps <= 2 * source_fps:
        raise ValueError("invalid source frames or interpolation rates")
    output_frames = round(Fraction(source_frames) * target_fps / source_fps)
    grid_size = 2 * source_frames - 1
    indices = [round(Fraction(i) * 2 * source_fps / target_fps) for i in range(output_frames)]
    if not indices or indices[-1] >= grid_size or len(set(indices)) != len(indices):
        raise ValueError("interpolated grid cannot cover requested output without duplicates")
    return indices


def validate_comparison_plan(plan: Mapping[str, Any], source: Path) -> None:
    """Check that a comparison plan approves the exact source and three routes."""
    if plan.get("approved") is not True:
        raise ValueError("comparison plan must be approved")
    routes = plan.get("routes")
    if (not isinstance(routes, list) or len(routes) != 3
            or not all(isinstance(route, str) for route in routes)
            or set(routes) != {"rife", "film", "realesrgan"}):
        raise ValueError("comparison plan must contain exactly the three approved routes")
    digest = hashlib.sha256()
    try:
        with Path(source).open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
    except OSError as exc:
        raise ValueError("source is not readable") from exc
    if digest.hexdigest() != plan.get("source_sha256"):
        raise ValueError("source does not match the approved digest")

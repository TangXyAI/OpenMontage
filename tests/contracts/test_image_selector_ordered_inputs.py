"""Contract for the ordered two-image edit hook used by connection views.

A connection view needs an edit provider that sends ``image_path`` first and
``image_paths[0]`` second. The selector only routes such a request to a
provider that declares ``supports_ordered_image_inputs(inputs) -> bool``.
"""

from __future__ import annotations

from tools.graphics.image_selector import ImageSelector
from tools.graphics.mai_image import MAIImage


def test_provider_declares_ordered_two_image_support():
    assert MAIImage().supports_ordered_image_inputs({
        "generation_mode": "edit",
        "image_path": "anchor.png",
        "image_paths": ["outside.png"],
    }) is True


def test_provider_rejects_requests_it_cannot_order():
    provider = MAIImage()

    assert provider.supports_ordered_image_inputs({
        "image_path": "anchor.png",
        "image_paths": ["outside.png"],
    }) is False
    assert provider.supports_ordered_image_inputs({
        "generation_mode": "generate",
        "image_path": "anchor.png",
        "image_paths": ["outside.png"],
    }) is False
    assert provider.supports_ordered_image_inputs({
        "generation_mode": "edit",
        "image_paths": ["outside.png"],
    }) is False
    assert provider.supports_ordered_image_inputs({
        "generation_mode": "edit",
        "image_path": "anchor.png",
    }) is False
    assert provider.supports_ordered_image_inputs({
        "generation_mode": "edit",
        "image_path": "anchor.png",
        "image_paths": ["a.png", "b.png"],
    }) is False

    for key, value in (
        ("image_url", "https://example.com/a.png"),
        ("image_urls", ["https://example.com/a.png"]),
        ("image_list", ["a.png"]),
        ("images", ["a.png"]),
    ):
        assert provider.supports_ordered_image_inputs({
            "generation_mode": "edit",
            "image_path": "anchor.png",
            "image_paths": ["outside.png"],
            key: value,
        }) is False


def test_selector_returns_no_candidates_without_the_hook():
    class NoHookProvider:
        name = "no-hook"
        capability = "image_generation"
        input_schema = {"properties": {"image_path": {}, "image_paths": {}}}

    selector = ImageSelector()
    candidates = selector._filter_candidates({
        "require_ordered_image_inputs": True,
        "preferred_tool": "no-hook",
        "generation_mode": "edit",
        "image_path": "anchor.png",
        "image_paths": ["outside.png"],
    }, [NoHookProvider()])
    assert candidates == []


def test_selector_keeps_mai_image_for_the_ordered_pair():
    provider = MAIImage()

    candidates = ImageSelector()._filter_candidates({
        "require_ordered_image_inputs": True,
        "preferred_tool": "mai_image",
        "generation_mode": "edit",
        "image_path": "anchor.png",
        "image_paths": ["outside.png"],
    }, [provider])

    assert candidates == [provider]

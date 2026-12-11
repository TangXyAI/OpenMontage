import test from "node:test";
import assert from "node:assert/strict";
import { buildVisualDesignModel, shotId } from "../src/board/visual-design-model.mjs";

function fixture({ identity = "text_only" } = {}) {
  const cuts = Array.from({ length: 34 }, (_, i) => ({
    seconds: 3, size: "medium", camera: "Static Shot",
    characters: ["C01"], outfit_context: "学生装",
    locationViewId: i === 0 ? undefined : (i % 2 === 1 ? "S01-V2" : "S01-V1"),
    frame: `frame ${i + 1}`, shot: `shot ${i + 1}`,
  }));
  return {
    storyboard: {
      locationViews: [
        { view_id: "S01-V1", scene_id: "S01", role: "establishing", source: "reference_assets", facing: "南", visible_elements: ["门"] },
        { view_id: "S01-V2", scene_id: "S01", role: "reverse_180", source: "derived", derived_from: "S01-V1", facing: "北", visible_elements: ["窗"] },
      ],
      episodes: [{ ep: 1, segments: (() => {
        const sizes = [4, 3, 3, 4, 3, 3, 4, 3, 3, 4]; // 34 cuts
        let cursor = 0;
        return sizes.map((n, s) => {
          const segmentCuts = cuts.slice(cursor, cursor + n); cursor += n;
          return { id: `E01-${String(s + 1).padStart(2, "0")}`, sceneIndex: 1, narrativeSegmentId: `E01-NS${String(s + 1).padStart(2, "0")}`, ambientMotion: "雾在动", cuts: segmentCuts };
        });
      })() }],
    },
    referenceAssets: { scene_images: [
      { scene_id: "S01", view_id: "S01-V1", role: "establishing", status: "approved", approved: true, path: "a.png", sha256: "a".repeat(64), anchor_inventory: [{ name: "门", count: 1 }] },
      { scene_id: "S01", view_id: "S01-V2", role: "reverse_180", status: "approved", approved: true, path: "b.png", sha256: "b".repeat(64), visible_inventory: [{ name: "门", count: 1 }], derived_from: { view_id: "S01-V1", path: "a.png", sha256: "a".repeat(64) } },
    ] },
    characters: { characters: [{ id: "C01", name: "沈知微" }] },
    art: { scenes: [{ id: "S01", name: "渡船" }] },
    staging: { scenes: [{ ep: 1, scene: 1, sceneId: "S01" }] },
    shotOutline: { episodes: [{ ep: 1, segments: [{ id: "E01-NS01", summary: "开场", beatRange: ["B01", "B03"], approxSeconds: 9 }] }] },
    outline: { characters: [{ id: "C01", name: "沈知微" }] },
    proposal: { metadata: { character_reference_strategy: identity } },
  };
}

test("counts 34 shots / 10 segments and one unbound shot", () => {
  const model = buildVisualDesignModel(fixture());
  assert.equal(model.coverage.shots, 34);
  assert.equal(model.coverage.segments, 10);
  assert.equal(model.coverage.unbound, 1);
  assert.equal(model.shots[0].gaps.some(g => g.code === "unbound_view"), true);
});

test("merges reference assets and storyboard views by view_id", () => {
  const model = buildVisualDesignModel(fixture());
  const view = model.views.find(v => v.id === "S01-V2");
  assert.equal(view.role, "reverse_180");
  assert.equal(view.status, "approved");
  assert.equal(view.usedByShotIds.length > 0, true);
});

test("legacy storyboard without view fields is not marked unbound", () => {
  const data = fixture();
  delete data.storyboard.locationViews;
  data.storyboard.episodes[0].segments.forEach(seg => {
    delete seg.narrativeSegmentId;
    seg.cuts.forEach(cut => { delete cut.locationViewId; delete cut.outfit_context; });
  });
  const model = buildVisualDesignModel(data);
  assert.equal(model.coverage.unbound, 0);
  assert.equal(model.shots.every(s => s.gaps.every(g => g.code !== "unbound_view")), true);
});

test("text_only proposal does not report missing character packs", () => {
  const model = buildVisualDesignModel(fixture({ identity: "text_only" }));
  assert.equal(model.coverage.unapprovedCharacters, 0);
  assert.equal(model.characters[0].packStatus, "text_only");
});

test("identity_refmod reports a missing pack", () => {
  const model = buildVisualDesignModel(fixture({ identity: "identity_refmod" }));
  assert.equal(model.coverage.unapprovedCharacters, 1);
});

test("resolves character name from the outline when the bible has no id", () => {
  const data = fixture();
  data.characters.characters = [{ name: "沈知微" }];
  const model = buildVisualDesignModel(data);
  assert.equal(model.shots[1].characterIds.length, 1);
  assert.equal(model.characters[0].name, "沈知微");
});

test("shotId is stable", () => {
  assert.equal(shotId(1, "E01-01", 2), "E01-01-C02");
});

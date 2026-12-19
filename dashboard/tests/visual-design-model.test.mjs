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

test('保留原始场次序号而不是物理场景', () => {
  const data = fixture();
  data.storyboard.episodes[0].segments[1].sceneIndex = 2;
  delete data.storyboard.episodes[0].segments[2].sceneIndex;
  const shots = buildVisualDesignModel(data).shots;
  assert.equal(shots[0].sceneIndex, 1);
  assert.equal(shots[4].sceneIndex, 2);
  assert.equal(shots[7].sceneIndex, null);
});

test("counts 34 shots / 10 segments and one unbound shot", () => {
  const model = buildVisualDesignModel(fixture());
  assert.equal(model.coverage.shots, 34);
  assert.equal(model.coverage.segments, 10);
  assert.equal(model.coverage.unbound, 1);
  assert.equal(model.shots[0].gaps.some(g => g.code === "unbound_view"), true);
});

test("shot labels advance across segments while stable identifiers keep segment-local cut numbers", () => {
  const model = buildVisualDesignModel(fixture());
  assert.deepEqual(model.shots.map(shot => shot.index), Array.from({length: 34}, (_, i) => i + 1));
  assert.equal(model.shots[4].id, 'E01-02-C01');
  assert.equal(model.shots[4].index, 5);
});

test("derived views inherit the scene anchor inventory", () => {
  const model = buildVisualDesignModel(fixture());
  assert.equal(model.legacy, false);
  assert.equal(model.coverage.views, 2);
  const derived = model.views.find(v => v.id === "S01-V2");
  assert.deepEqual(derived.visibleInventory, [{ name: "门", count: 1 }]);
  assert.deepEqual(derived.anchorInventory, [{ name: "门", count: 1 }]);
  const shot = model.shots.find(s => s.viewId === "S01-V2");
  assert.deepEqual(shot.view.anchorInventory, [{ name: "门", count: 1 }]);
});

test("merges reference assets and storyboard views by view_id", () => {
  const data = fixture();
  // Reference assets own status/path; storyboard owns role/facing/elements.
  data.referenceAssets.scene_images[1].facing = "东";
  data.referenceAssets.scene_images[1].visible_elements = ["船"];
  const model = buildVisualDesignModel(data);
  const view = model.views.find(v => v.id === "S01-V2");
  assert.equal(view.role, "reverse_180");
  assert.equal(view.status, "approved");
  assert.equal(view.facing, "北");
  assert.deepEqual(view.visibleElements, ["窗"]);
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
  assert.equal(model.legacy, true);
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

test("exposes the H3 prompt from the cut, falling back to its segment", () => {
  const data = fixture();
  data.storyboard.episodes[0].segments[0].h3Prompt = "段落提示词";
  data.storyboard.episodes[0].segments[0].cuts[1].h3Prompt = "镜头提示词";
  const model = buildVisualDesignModel(data);
  assert.equal(model.shots[0].h3Prompt, "段落提示词");
  assert.equal(model.shots[1].h3Prompt, "镜头提示词");
  assert.equal(model.shots[4].h3Prompt, null);
});

test("excludes VO voice-over from cast, characters, used-by and coverage", () => {
  const data = fixture({ identity: "identity_refmod" });
  data.storyboard.episodes[0].segments[0].cuts[1].characters = ["C01", "VO"];
  const model = buildVisualDesignModel(data);
  const shot = model.shots.find(s => s.id === "E01-01-C02");
  assert.deepEqual(shot.characterIds, ["C01"]);
  assert.equal(model.characters.some(c => c.id === "VO" || c.name === "VO"), false);
  assert.equal(shot.gaps.some(g => g.characterId === "VO" || g.message.includes("VO")), false);
  assert.equal(model.coverage.unapprovedCharacters, 1);
});

test("only selected character reference ids gate character pack gaps", () => {
  const data = fixture({ identity: "identity_refmod" });
  data.characters.characters.push({ id: "C02", name: "老周" });
  data.storyboard.episodes[0].segments[0].cuts[1].characters = ["C01", "C02"];
  data.proposal.metadata.character_reference_ids = ["C01"];
  const model = buildVisualDesignModel(data);
  const shot = model.shots.find(s => s.id === "E01-01-C02");
  assert.equal(shot.gaps.some(g => g.code === "character_pack" && g.characterId === "C01"), true);
  assert.equal(shot.gaps.some(g => g.code === "character_pack" && g.characterId === "C02"), false);
  assert.equal(model.coverage.unapprovedCharacters, 1);
});

test("an explicit empty character reference id list selects no packs", () => {
  const data = fixture({ identity: "identity_refmod" });
  data.proposal.metadata.character_reference_ids = [];
  const model = buildVisualDesignModel(data);
  assert.equal(model.coverage.unapprovedCharacters, 0);
  assert.equal(model.shots.every(s => s.gaps.every(g => g.code !== "character_pack")), true);
});

test("bound character outfits win over outfit_context intent", () => {
  const data = fixture();
  data.storyboard.episodes[0].segments[0].cuts[0].character_outfits = [
    { character_id: "C01", outfit_id: "uniform", variant_id: "base", version: 2 },
  ];
  const model = buildVisualDesignModel(data);
  assert.equal(model.shots[0].outfitStatus, "bound");
  assert.equal(model.shots[0].outfits[0].outfitId, "uniform");
  assert.equal(model.shots[0].outfitContext, "学生装");
  assert.equal(model.shots[1].outfitStatus, "intent");
});

test("counts approved non-anchor views that no shot uses as orphans", () => {
  const data = fixture();
  data.storyboard.episodes[0].segments.forEach(segment => segment.cuts.forEach(cut => {
    if (cut.locationViewId) cut.locationViewId = "S01-V1";
  }));
  const model = buildVisualDesignModel(data);
  assert.equal(model.coverage.orphanViews, 1);
});

test("flags visible inventory that exceeds the anchor inventory", () => {
  const data = fixture();
  data.referenceAssets.scene_images[1].visible_inventory = [{ name: "门", count: 3 }];
  const model = buildVisualDesignModel(data);
  assert.equal(model.coverage.inventoryMismatches, 1);
  const used = model.shots.filter(shot => shot.viewId === "S01-V2");
  assert.equal(used.length > 0, true);
  assert.equal(used.every(shot => shot.gaps.some(gap => gap.code === "inventory_mismatch")), true);
});

test("unknown character reference strategy is diagnostic only", () => {
  const model = buildVisualDesignModel(fixture({ identity: "mystery" }));
  assert.equal(model.coverage.unapprovedCharacters, 0);
  assert.equal(model.shots.every(s => s.gaps.every(g => g.code !== "character_pack")), true);
  assert.equal(model.diagnostics.some(d => d.code === "unknown_character_reference_strategy"), true);
});

test("a referenced view without an asset becomes an unapproved placeholder", () => {
  const data = fixture();
  data.storyboard.episodes[0].segments[0].cuts[1].locationViewId = "S01-V9";
  const model = buildVisualDesignModel(data);
  const view = model.views.find(v => v.id === "S01-V9");
  assert.equal(view.approved, false);
  assert.equal(model.coverage.unapprovedViews, 1);
  assert.equal(model.shots[1].gaps.some(g => g.code === "unapproved_view"), true);
  assert.equal(model.diagnostics.some(d => d.code === "view_without_asset"), true);
});

test("null input degrades instead of throwing", () => {
  const model = buildVisualDesignModel(null);
  assert.equal(model.coverage.shots, 0);
  assert.deepEqual(model.shots, []);
  assert.deepEqual(model.views, []);
});

test("an invalid view_id on an anchor row falls back to Sxx-V1", () => {
  const data = fixture();
  data.storyboard.locationViews = [
    { view_id: "not-a-view", scene_id: "S01", role: "establishing", source: "reference_assets", facing: "南", visible_elements: ["门"] },
    { view_id: "S01-V2", scene_id: "S01", role: "reverse_180", source: "derived", facing: "北", visible_elements: ["窗"] },
  ];
  data.referenceAssets.scene_images[0].view_id = "also-not-a-view";
  const model = buildVisualDesignModel(data);
  const anchor = model.views.find(v => v.id === "S01-V1");
  assert.equal(anchor.role, "establishing");
  assert.equal(anchor.approved, true);
  assert.equal(model.views.some(v => v.id === "not-a-view"), false);
  assert.equal(model.views.some(v => v.id === "also-not-a-view"), false);
});

test('physical locations use their own anchor inventories and lighting', () => {
  const data=fixture();
  data.storyboard.locationViews=[
    {view_id:'S01-V1',scene_id:'S01',location_id:'hall',role:'establishing',source:'reference_assets',facing:'南',visible_elements:['吊灯']},
    {view_id:'S01-V2',scene_id:'S01',location_id:'study',role:'establishing',source:'reference_assets',facing:'北',visible_elements:['书案']},
    {view_id:'S01-V3',scene_id:'S01',location_id:'study',role:'reverse_180',source:'derived',derived_from:'S01-V2',facing:'南',visible_elements:['书案']},
  ];
  data.referenceAssets.scene_images=[
    {scene_id:'S01',location_id:'hall',view_id:'S01-V1',role:'establishing',status:'approved',approved:true,path:'hall.png',sha256:'a'.repeat(64),anchor_inventory:[{name:'吊灯',count:1}]},
    {scene_id:'S01',location_id:'study',view_id:'S01-V2',role:'establishing',status:'approved',approved:true,path:'study.png',sha256:'b'.repeat(64),anchor_inventory:[{name:'书案',count:1}]},
    {scene_id:'S01',location_id:'study',view_id:'S01-V3',role:'reverse_180',status:'approved',approved:true,path:'study-reverse.png',sha256:'c'.repeat(64),derived_from:{view_id:'S01-V2',path:'study.png',sha256:'b'.repeat(64)}}
  ];
  data.storyboard.episodes[0].segments=[{id:'E01-01',sceneIndex:1,narrativeSegmentId:'E01-NS01',locationId:'study',ambientMotion:'静',cuts:[{seconds:3,locationId:'study',locationViewId:'S01-V3',camera:'Static Shot'}]}];
  data.staging={scenes:[{ep:1,scene:1,sceneId:'S01',locationId:'hall',lighting:'厅灯'}],locations:[{sceneId:'S01',locationId:'study',lighting:'书房灯'}]};
  const model=buildVisualDesignModel(data), view=model.views.find(v=>v.id==='S01-V3');
  assert.deepEqual(view.anchorInventory,[{name:'书案',count:1}]);assert.equal(model.shots[0].lighting,'书房灯');
});

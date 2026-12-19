import { test, expect, type Page } from '@playwright/test';

const fixturePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOIq1gBAAK2AX/CkPfYAAAAAElFTkSuQmCC', 'base64');

function visualDesignState() {
  const artifacts = {
    short_drama_characters: { characters: [{ id: 'C01', name: '沈知微', role: '主角' }] },
    short_drama_art: { scenes: [{ id: 'S01', name: '渡船', description: '木船' }] },
    short_drama_reference_assets: { scene_images: [
      { scene_id: 'S01', view_id: 'S01-V1', role: 'establishing', status: 'approved', approved: true, path: 'a.png', sha256: 'a'.repeat(64), anchor_inventory: [{ name: '门', count: 1 }] },
      { scene_id: 'S01', view_id: 'S01-V2', role: 'reverse_180', status: 'approved', approved: true, path: 'b.png', sha256: 'b'.repeat(64), visible_inventory: [{ name: '门', count: 1 }] },
    ], character_references: [] },
    short_drama_staging: { scenes: [{ ep: 1, scene: 1, sceneId: 'S01' }] },
    short_drama_storyboard: {
      locationViews: [
        { view_id: 'S01-V1', scene_id: 'S01', role: 'establishing', source: 'reference_assets', facing: '南', visible_elements: ['门'] },
        { view_id: 'S01-V2', scene_id: 'S01', role: 'reverse_180', source: 'derived', derived_from: 'S01-V1', facing: '北', visible_elements: ['窗'] },
      ],
      episodes: [{ ep: 1, segments: [
        { id: 'E01-01', sceneIndex: 1, narrativeSegmentId: 'E01-NS01', ambientMotion: '雾在动', cuts: [
          { seconds: 3, size: 'medium', camera: 'Static Shot', characters: ['C01'], outfit_context: '学生装', frame: 'f1', shot: 's1' },
          { seconds: 3, size: 'medium', camera: 'Static Shot', characters: ['C01'], locationViewId: 'S01-V2', frame: 'f2', shot: 's2', h3Prompt: '镜头提示词' },
        ] },
        { id: 'E01-02', sceneIndex: 1, narrativeSegmentId: 'E01-NS02', ambientMotion: '雾在动', cuts: [
          { seconds: 3, size: 'medium', camera: 'Static Shot', characters: ['C01'], locationViewId: 'S01-V1', frame: 'f3', shot: 's3' },
        ] },
      ] }],
    },
  };
  const shotOutline = { episodes: [{ ep: 1, segments: [{ id: 'E01-NS01', summary: '开场', beatRange: ['B01','B03'], approxSeconds: 9 }, { id: 'E01-NS02', summary: '推进', beatRange: ['B04','B05'], approxSeconds: 3 }] }] };
  // Script and outline live on the project artifacts, not the visual_design
  // checkpoint. The report drawer must still resolve them.
  const script = { episodes: [{ ep: 1, scenes: [{ sceneId: 'S01', lighting: '冷光', flow: [{ speaker: 'C01', line: '你来了。' }] }] }] };
  const outline = { characters: [{ id: 'C01', name: '沈知微' }], scenes: [{ id: 'S01', name: '渡船' }] };
  return { project_id: 'fixture', title: '视觉设计演示', pipeline: { pipeline_type: 'short-drama' }, has_pipeline_state: true,
    stages: [{ name: 'visual_design', status: 'awaiting_human', produces: Object.keys(artifacts), artifacts, report_path: '' }],
    artifacts: {
      ...artifacts, short_drama_shot_outline: shotOutline, short_drama_script: script, short_drama_outline: outline,
      proposal_packet: { metadata: { character_reference_strategy: 'text_only' } },
    }, storyboard: null, media: { renders: [], snapshots: [], music: [] }, events: [], character_images: {} };
}

async function open(page: Page, state = visualDesignState()) {
  await page.route('**/api/project/fixture/state', route => route.fulfill({ json: state }));
  await page.route(/\/(?:media|thumb)\/fixture\//, route => route.fulfill({ contentType: 'image/png', body: fixturePng }));
  await page.goto('/p/fixture?static=1');
}

test('胶片轨道等宽显示累计时长并在下方查看镜头', async ({ page }) => {
  const state = visualDesignState();
  const segments = state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments;
  segments[0].cuts[0].seconds = 4;
  segments[1].cuts[0].seconds = 5;
  segments[1].sceneIndex = 2;
  await open(page, state);
  const track = page.getByLabel('分镜胶片轨道');
  const cards = track.locator('.vd-shot-card');
  await expect(cards).toHaveCount(3);
  const sizes = await cards.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
  expect(sizes[0]).toBe(sizes[1]); expect(sizes[1]).toBe(sizes[2]);
  await expect(track).toContainText('00:00'); await expect(track).toContainText('00:04'); await expect(track).toContainText('00:07'); await expect(track).toContainText('00:12');
  await expect(track.getByLabel('暂无视频')).toHaveCount(3);
  await cards.nth(1).click();
  await expect(page.getByLabel('镜头检视')).toContainText('f2');
  const trackBox = await track.boundingBox(); const detailBox = await page.getByLabel('镜头检视').boundingBox();
  expect(detailBox!.y).toBeGreaterThan(trackBox!.y + trackBox!.height);
  await page.getByRole('button', { name:'筛选：未绑定机位' }).click();
  await expect(cards).toHaveCount(3); await expect(track).toContainText('00:12');
});

test('胶片轨道精确显示小数秒和跨分钟刻度', async ({ page }) => {
  const state = visualDesignState();
  const segments = state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments;
  segments[0].cuts[0].seconds = 3.25;
  segments[0].cuts[1].seconds = 56.71;
  await open(page, state);
  const track = page.getByLabel('分镜胶片轨道');
  await expect(track).toContainText('00:03.25');
  await expect(track).toContainText('00:59.96');
  await expect(track).toContainText('01:02.96');
});

test('胶片画面占满镜头块，编号与时长叠在画面底部', async ({ page }) => {
  await open(page);
  const card = page.locator('.vd-film-shot').first();
  await expect(card).toBeVisible();
  const bounds = await card.evaluate(el => {
    const cardBox = el.getBoundingClientRect();
    const image = el.querySelector('.vd-film-thumb')!.getBoundingClientRect();
    const label = el.querySelector('.vd-film-shot-label')!.getBoundingClientRect();
    return { cardHeight:cardBox.height, imageHeight:image.height, imageBottom:image.bottom, labelBottom:label.bottom };
  });
  expect(Math.abs(bounds.imageHeight - bounds.cardHeight)).toBeLessThan(4);
  expect(bounds.labelBottom).toBeLessThanOrEqual(bounds.imageBottom);
  const borders = await page.locator('.vd-film-shot').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).borderColor));
  expect(new Set(borders).size).toBe(1);
});

test('胶片轨道隐藏滚动条但保持横向滚动', async ({ page }) => {
  await page.setViewportSize({width: 375, height: 812});
  await open(page);
  const scroll = page.getByLabel('横向浏览镜头');
  await expect(page.locator('.vd-film-shot')).toHaveCount(3);
  expect(await scroll.evaluate(el => getComputedStyle(el).scrollbarWidth)).toBe('none');
  expect(await scroll.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await scroll.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
});

test('胶片齿孔跨整条轨道连续排列，镜头画格无间距', async ({ page }) => {
  await page.setViewportSize({width: 375, height: 812});
  await open(page);
  const film = page.getByLabel('分镜胶片轨道');
  const cards = film.locator('.vd-film-shot');
  await expect(cards).toHaveCount(3);
  const dividerWidths = await cards.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).borderRightWidth));
  expect(dividerWidths).toEqual(['0px', '0px', '0px']);
  await expect(film.locator('.vd-film-perforations')).toHaveCount(2);
  const geometry = await film.evaluate(el => {
    const frames = [...el.querySelectorAll('.vd-film-shot')].map(frame => frame.getBoundingClientRect());
    const strips = [...el.querySelectorAll('.vd-film-perforations')].map(strip => strip.getBoundingClientRect());
    return {gaps: frames.slice(1).map((frame, i) => frame.left - frames[i].right), frameWidth:frames.at(-1)!.right - frames[0].left, strips: strips.map(strip => strip.width)};
  });
  expect(geometry.gaps.every(gap => Math.abs(gap) < 0.5)).toBe(true);
  for (const width of geometry.strips) expect(Math.abs(width - geometry.frameWidth)).toBeLessThan(0.5);
  await cards.nth(1).click();
  await expect(cards.nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(page.getByLabel('镜头检视')).toContainText('f2');
});

test('胶片画格跟随项目输出比例并在矮窗口保持比例', async ({ page }) => {
  await page.setViewportSize({width: 800, height: 500});
  const state: any = visualDesignState();
  state.artifacts.proposal_packet.metadata.short_drama = {output_profile:{aspect_ratio:'9:16'}};
  await open(page, state);
  const frame = page.locator('.vd-film-shot').first();
  await expect(frame).toBeVisible();
  let box = await frame.boundingBox();
  expect(box!.width / box!.height).toBeCloseTo(9 / 16, 2);
  await expect(page.getByLabel('分镜胶片轨道')).toContainText('9:16');
  state.artifacts.proposal_packet.metadata.short_drama.output_profile.aspect_ratio = '16:9';
  await open(page, state);
  box = await frame.boundingBox();
  expect(box!.width / box!.height).toBeCloseTo(16 / 9, 2);
});

test('场次条显示当前集的结构化名称，固定栏避免重复时长', async ({ page }) => {
  const state: any = visualDesignState();
  delete state.stages[0].artifacts.short_drama_storyboard;
  state.stages[0].review_artifacts = {storyboard_draft:{
    episode_timing_review:{episode:1,scenes:[{scene:1,title:'抵达周宅'}]},
    episodes:[{ep:1,segments:[{id:'E01-01',sceneIndex:1,cuts:[{seconds:4,frame:'入场'}]}]},
      {ep:2,segments:[{id:'E02-01',sceneIndex:1,cuts:[{seconds:3,frame:'另一场'}]}]}]
  }};
  await open(page, state);
  await expect(page.locator('.vd-film-scene').first()).toContainText('第 1 场 · 抵达周宅');
  await page.locator('.vd-film-shot').first().click();
  await expect(page.locator('.vd-sticky-shot-head')).toContainText('镜头 01');
  await expect(page.locator('.vd-sticky-shot-head')).not.toContainText('4s');
  await expect(page.locator('.vd-sticky-shot-head')).not.toContainText('SHOT');
  await page.getByRole('button', {name:'第 2 集'}).click();
  await expect(page.locator('.vd-film-scene').first()).toHaveText('第 1 场');
});

test('胶片轨道和镜头信息随页面滚动', async ({ page }) => {
  await page.setViewportSize({width:800,height:600});
  const state = visualDesignState();
  const cuts = state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments[0].cuts;
  cuts[0].shot = '长镜头描述。'.repeat(1500);
  cuts[1].shot = cuts[0].shot;
  for (let i=0;i<10;i++) cuts.push({...cuts[1],frame:`额外镜头${i}`});
  await open(page,state);
  const scroll = page.getByLabel('横向浏览镜头');
  await page.locator('.vd-shot-card').first().click();
  await scroll.evaluate(el => { el.scrollLeft = 400; });
  const left = await scroll.evaluate(el => el.scrollLeft);
  expect(left).toBeGreaterThan(0);
  const before = await page.locator('.vd-timeline-sticky').boundingBox();
  const headingBefore = await page.locator('.vd-inspector-head').boundingBox();
  const oldY = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => window.scrollBy(0, 650));
  const after = await page.locator('.vd-timeline-sticky').boundingBox();
  const headingAfter = await page.locator('.vd-inspector-head').boundingBox();
  const moved = (await page.evaluate(() => window.scrollY)) - oldY;
  expect(moved).toBeGreaterThan(100);
  expect(before!.y - after!.y).toBeCloseTo(moved, 0);
  expect(headingBefore!.y - headingAfter!.y).toBeCloseTo(moved, 0);
  expect(await scroll.evaluate(el => el.scrollLeft)).toBe(left);
});

test('当前视觉设计流程不把旧人物检查点显示为额外阶段', async ({ page }) => {
  const state = visualDesignState();
  state.stages[0].status = 'in_progress';
  state.stages.push({ name: 'characters', status: 'awaiting_human', undeclared: true, produces: [], artifacts: {}, report_path: '' } as typeof state.stages[number]);
  await open(page, state);
  await expect(page.getByRole('navigation', { name: '制作阶段' }).getByRole('button')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '视觉设计', exact: true })).toBeVisible();
  await expect(page.locator('.studio-header-progress')).toContainText('0 / 1');
  await expect(page.getByText('人物设定等待审阅')).toHaveCount(0);
});

test('局部分镜草稿显示在镜头画布并明确标记为待确认', async ({ page }) => {
  const state = visualDesignState();
  delete (state.stages[0].artifacts as Record<string, unknown>).short_drama_storyboard;
  delete (state.artifacts as Record<string, unknown>).short_drama_storyboard;
  (state.stages[0] as Record<string, unknown>).review_artifacts = { storyboard_draft: { episode_timing_review: { method:'花厅逐镜、其他场次按动作估算', scenes:[{scene:1,title:'抵达周宅',seconds:25,basis:'动作分组估算',beats:[{range:[1,1],seconds:4,note:'车停'}]}] }, episodes: [{ ep: 1, segments: [{ id: 'E01-H01', sceneId: 'S01', cuts: [{ size: 'medium', frame: '中景：花厅茶座对话。', characters: ['C01'] }] }] }] } };
  await open(page, state);
  await expect(page.getByText(/分镜工作稿/)).toBeVisible();
  await expect(page.locator('.vd-shot-card')).toHaveCount(1);
  await expect(page.locator('.vd-shot-card')).toHaveAttribute('title', '中景：花厅茶座对话。');
  await page.getByText('查看整体时长估算').click();
  await expect(page.getByText('第 1 场 · 抵达周宅 · 25 秒')).toBeVisible();
  await expect(page.getByText('节拍 1–1 · 4 秒：车停')).toBeVisible();
  await page.locator('.vd-shot-card').click();
  await expect(page.getByRole('button', { name: '打开完整分镜报告' })).toBeDisabled();
});

test('茶座机位草稿可切换剧情时刻与机位', async ({ page }) => {
  const state: any = visualDesignState();
  state.stages[0].review_artifacts = { hall_tea_view_plan:{title:'茶座样图方案',image_count:1,provider:'内置工具',model:'未披露',aspect_ratio:'16:9',cost_note:'费用未知',review_criteria:['空景'],next_views:[{name:'西北机位',usage:'朝苏',status:'待规划'}],prompt:'完整提示词',output_path:'assets/test.png'}, camera_plan_draft: {
    source_note:'示意，不代表精确测量', items:[], scenarios:[
      {id:'tea',label:'第 2 场 · 开场站立',description:'周太太在茶几旁',people:[{name:'苏槿念',x:35,y:48,direction:'west'},{name:'周太太',x:18,y:48,direction:'east'}],cameras:[{id:'A',label:'双人关系',x:26,y:20,targetX:26,targetY:48,description:'关系镜头'},{id:'B',label:'朝苏槿念',x:10,y:30,targetX:35,targetY:48,description:'朝苏'}]},
      {id:'fu',label:'第 3 场 · 傅走近后',description:'苏起身',people:[{name:'苏槿念',x:18,y:48,direction:'east'},{name:'傅寒声',x:35,y:48,direction:'west'}],cameras:[{id:'A',label:'双人关系',x:26,y:20,targetX:26,targetY:48,description:'关系镜头'}]},
    ]
  }};
  state.resources={items:[{id:'camera',kind:'camera_plan',stage:'visual_design',title:'机位示意',details:state.stages[0].review_artifacts.camera_plan_draft,associations:{report_id:'camera'}},{id:'plan',kind:'review',stage:'visual_design',title:'茶座样图方案',details:state.stages[0].review_artifacts.hall_tea_view_plan,associations:{report_id:'camera'}}]};
  state.resources.items.push({id:'camera-link',kind:'camera_plan_link',stage:'visual_design',associations:{shot_id:'E01-01-C01',report_id:'camera',scenario_id:'tea'}});
  await open(page, state);
  await page.locator('.vd-shot-card').first().click();
  await page.getByRole('button',{name:'打开机位示意'}).click();
  const dialog=page.getByRole('dialog',{name:'机位示意'});
  await expect(dialog.getByRole('heading',{name:'茶座样图方案'})).toBeVisible();
  await expect(dialog.getByText(/西北机位/)).toBeVisible();
  await expect(dialog.getByRole('img',{name:'第 2 场 · 开场站立的机位俯视图'})).toBeVisible();
  await dialog.getByRole('button',{name:/B 朝苏槿念/}).click();
  await expect(dialog.getByRole('button',{name:/B 朝苏槿念/})).toHaveAttribute('aria-pressed','true');
  await dialog.getByRole('button',{name:'第 3 场 · 傅走近后'}).click();
  await expect(dialog.getByRole('img',{name:'第 3 场 · 傅走近后的机位俯视图'})).toContainText('傅寒声');
});

test('逐镜检查可从总览进入对应镜头并查看检查结果', async ({ page }) => {
  const state: any = visualDesignState();
  state.stages[0].review_artifacts = {episode_01_shot_01_costume_props_plan:{title:'镜头 01 · 车内服装与道具方案',status:'待审阅',scenario:'包保持关闭',clothing:[{name:'手套',detail:'深棕色',status:'待审阅'}],props:[],continuity:[]},episode_01_c01_banquet_outfit_draft:{title:'苏槿念赴宴造型',status:'文字方案 · 待审阅',source_evidence:[{source:'原著',text:'黛青旗袍',meaning:'颜色依据'}],design:[{name:'旗袍',description:'黛青色',basis:'原著依据'}]},episode_01_arrival_shot_review:{scope:'六镜检查',recommendation:'确认服装',reference_assets:[],shots:[{shot_id:'E01-01-C01',number:1,title:'车内按住锁扣',seconds:4,frame:'车内动作',findings:[{category:'人物与服装',status:'待确认',detail:'寿宴服装尚未绑定'}]}]}};
  state.stages[0].review_artifacts.episode_01_shot_01_image_plan={title:'黛青旗袍无人锚点',status:'待审阅',first_sample:{count:1,provider:'内置生图',model:'未披露',aspect_ratio:'2:3',prompt:'首样提示词'},prerequisites:['通过校验'],later_steps:[],review_criteria:[]};
  state.stages[0].review_artifacts.episode_01_shot_01_anchor_sample={title:'黛青旗袍锚点首样',status:'已生成 · 待用户审阅',path:'assets/sample.png',scope:'不含披肩',self_review:'待审阅'};
  state.stages[0].review_artifacts.episode_01_c01_banquet_front_view_plan={title:'黛青旗袍正面视图方案',status:'待审阅',first_sample:{count:1,provider:'内置',model:'未披露',aspect_ratio:'2:3',inputs:[]},criteria:['空领口'],prerequisites:['先确认'],later:'披肩后续规划'};
  state.stages[0].review_artifacts.episode_01_c01_banquet_front_view_sample={title:'正面服装视图',status:'已生成 · 待用户审阅',path:'assets/front.png',scope:'不含披肩'};
  state.stages[0].review_artifacts.episode_01_c01_banquet_side_view_plan={title:'黛青旗袍侧面视图方案',status:'待审阅',first_sample:{count:1,provider:'内置',model:'未披露',aspect_ratio:'2:3',inputs:[]},criteria:['严格 90° 侧身'],prerequisites:['单独确认']};
  state.stages[0].review_artifacts.episode_01_c01_banquet_side_view_sample={title:'侧面服装视图',status:'已生成 · 待用户审阅',path:'assets/side.png',scope:'不含披肩'};
  state.stages[0].review_artifacts.episode_01_c01_banquet_back_view_plan={title:'黛青旗袍背面视图方案',status:'待审阅',first_sample:{count:1,provider:'内置',model:'未披露',aspect_ratio:'2:3',inputs:[]},criteria:['严格正背面'],prerequisites:['单独确认']};
  state.stages[0].review_artifacts.episode_01_c01_banquet_back_view_sample={title:'背面服装视图',status:'已生成 · 待用户审阅',path:'assets/back.png',scope:'不含披肩'};
  state.stages[0].review_artifacts.episode_01_shawl_image_plan={title:'深灰棕披肩独立参考图方案',status:'待审阅',first_sample:{count:1,provider:'内置',model:'未披露',aspect_ratio:'1:1',inputs:[]},criteria:['无人披肩'],prerequisites:['单独确认']};
  state.stages[0].review_artifacts.episode_01_shawl_image_sample={title:'披肩样图',status:'待用户审阅',path:'assets/shawl.png',scope:'单独参考',aspect_ratio_note:'实际横向 3:2'};
  state.stages[0].review_artifacts.episode_01_briefcase_image_plan={title:'女款公文包独立参考图方案',status:'待审阅',first_sample:{count:1,provider:'内置',model:'未披露',aspect_ratio:'3:2',inputs:[]},criteria:['中央锁扣清晰'],prerequisites:['单独确认']};
  state.stages[0].review_artifacts.episode_01_briefcase_image_sample={title:'公文包样图',status:'待用户审阅',path:'assets/briefcase.png',scope:'单独参考',aspect_ratio_note:'实际横向 4:3'};
  state.stages[0].review_artifacts.episode_01_shot_01_costume_props_plan.bag_diagram={label:'公文包',caption:'设计示意'};
  state.resources={version:1,issues:[],items:Object.entries(state.stages[0].review_artifacts).filter(([key])=>key!=='episode_01_arrival_shot_review').map(([key,value]:[string,any])=>({id:key,title:value.title,status:value.status,stage:'visual_design',kind:'review',media_type:value.path?'image':'document',path:value.path,availability:value.path?'available':'metadata',details:value,associations:{report_id:'episode_01_arrival_shot_review'}}))};
  state.resources.items.push({id:'shot-review',title:'镜头 01—06 素材与视角检查',kind:'shot_review',stage:'visual_design',details:state.stages[0].review_artifacts.episode_01_arrival_shot_review,associations:{report_id:'episode_01_arrival_shot_review'}});
  state.resources.items.push({id:'diagram',title:'公文包与中央锁扣的设计示意',kind:'asset',stage:'visual_design',media_type:'image',path:'assets/diagram.svg',availability:'available',associations:{report_id:'episode_01_arrival_shot_review'}});
  await open(page,state);
  await page.locator('.vd-shot-card').first().click();
  await page.getByRole('button',{name:'打开镜头 01—06 素材与视角检查'}).click();
  const dialog=page.getByRole('dialog',{name:'镜头 01—06 素材与视角检查'});
  await expect(dialog.getByRole('heading',{name:'苏槿念赴宴造型',exact:true})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'镜头 01 · 车内服装与道具方案',exact:true})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'黛青旗袍无人锚点',exact:true})).toBeVisible();
  await expect(dialog.getByRole('img',{name:'黛青旗袍锚点首样'})).toBeVisible();
  await expect(dialog.getByRole('img',{name:'正面服装视图'})).toBeVisible();
  await expect(dialog.getByRole('img',{name:'侧面服装视图'})).toBeVisible();
  await expect(dialog.getByRole('img',{name:'背面服装视图'})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'黛青旗袍正面视图方案',exact:true})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'黛青旗袍侧面视图方案',exact:true})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'黛青旗袍背面视图方案',exact:true})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'深灰棕披肩独立参考图方案',exact:true})).toBeVisible();
  await expect(dialog.getByText('无人披肩')).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'女款公文包独立参考图方案',exact:true})).toBeVisible();
  await expect(dialog.getByText('中央锁扣清晰')).toBeVisible();
  await expect(dialog.getByRole('img',{name:'公文包样图'})).toBeVisible();
  await expect(dialog.getByText('实际横向 4:3')).toBeVisible();
  await expect(dialog.getByRole('img',{name:'披肩样图'})).toBeVisible();
  await expect(dialog.getByText('实际横向 3:2')).toBeVisible();
  await expect(dialog.getByText('严格正背面')).toBeVisible();
  await expect(dialog.getByText('严格 90° 侧身')).toBeVisible();
  await expect(dialog.getByText('空领口')).toBeVisible();
  await expect(dialog.getByText('通过校验')).toBeVisible();
  await expect(dialog.getByText('设计示意',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('img',{name:'公文包与中央锁扣的设计示意'})).toBeVisible();
  await expect(dialog.getByText(/颜色依据/)).toBeVisible();
  await expect(dialog.getByText('寿宴服装尚未绑定')).toBeVisible();
  await dialog.getByRole('button',{name:'查看镜头'}).click();
  await expect(page.locator('.vd-inspector-head h2')).toHaveText('镜头 01');
  await expect(page.getByLabel('逐镜素材检查').getByText('寿宴服装尚未绑定')).toBeVisible();
});

test('资源只出现在明确关联的镜头，同时保留未关联资源', async ({ page }) => {
  const state: any=visualDesignState();
  state.resources={version:1,issues:[],items:[
    {id:'one',title:'镜头一新资源',stage:'visual_design',kind:'asset',media_type:'document',availability:'metadata',associations:{shot_id:'E01-01-C01'},association_note:'依据计划中记录的目标输出路径关联；不代表已核实生成来源或批准。',association_origin:{type:'planned_output',sources:['plan-1']}},
    {id:'two',title:'镜头二新资源',stage:'visual_design',kind:'asset',media_type:'document',availability:'metadata',associations:{shot_id:'E01-01-C02'}},
    {id:'none',title:'未关联资源',stage:'visual_design',kind:'asset',media_type:'document',availability:'metadata',associations:{}}
  ]};
  await open(page,state);
  await expect(page.getByRole('region',{name:'项目资源'})).toHaveCount(0);
  await page.route('**/api/project/*/resource-library',route=>route.fulfill({json:{characters:[],scenes:[],props:[],wardrobe:[],other:state.resources.items,diagnostics:[]}}));
  await page.locator('.vd-shot-card').first().click();
  const related=page.getByRole('region',{name:'当前镜头资源'});
  await expect(related).toBeHidden();
  await page.getByText('查看当前镜头资源').click();
  await expect(related.getByText('镜头一新资源')).toBeVisible();
  await expect(related.getByText('依据计划中记录的目标输出路径关联；不代表已核实生成来源或批准。')).toBeVisible();
  await expect(related.getByRole('region',{name:'镜头关联依据'}).getByText('plan-1',{exact:true})).toBeVisible();
  await expect(related.getByText('镜头二新资源')).toHaveCount(0);
  await expect(related.getByText('未关联资源')).toHaveCount(0);
  await page.getByRole('link',{name:'项目资源'}).click();
  await page.getByRole('button',{name:/其他/}).click();
  await expect(page.getByRole('region',{name:'其他资料'}).getByText('未关联资源')).toBeVisible();
});

test('多个项目报告按各自的数据关联显示资料', async ({ page }) => {
  const state:any=visualDesignState();
  const report=(id:string,title:string)=>({id,kind:'shot_review',stage:'visual_design',title,details:{scope:'报告范围',shots:[{shot_id:'E01-01-C01',number:1,title,seconds:3,findings:[]}]},associations:{report_id:id}});
  state.resources={version:1,issues:[],items:[report('new-report-a','新的检查甲'),report('new-report-b','新的检查乙'),
    {id:'a',kind:'review',stage:'visual_design',title:'甲资料',details:{new_field:'甲内容'},associations:{report_id:'new-report-a'}},
    {id:'b',kind:'review',stage:'visual_design',title:'乙资料',details:{new_field:'乙内容'},associations:{report_id:'new-report-b'}}]};
  await open(page,state);
  await page.locator('.vd-shot-card').first().click();
  await page.getByRole('button',{name:'打开新的检查乙'}).click();
  const dialog=page.getByRole('dialog',{name:'新的检查乙'});
  await expect(dialog.getByRole('heading',{name:'乙资料'})).toBeVisible();
  await expect(dialog.getByText('乙内容',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'甲资料'})).toHaveCount(0);
});

test('多份逐镜报告分别从完整报告打开', async ({page}) => {
  const state:any=visualDesignState();
  const report=(id:string)=>({id,kind:'shot_review',stage:'visual_design',availability:'metadata',title:`报告${id}`,details:{scope:`范围${id}`,shots:[{shot_id:'E01-01-C01',number:1,title:`镜头${id}`,findings:[{category:'场景',status:'待确认',detail:`结果${id}`}]}]},associations:{report_id:id}});
  state.resources={items:[report('甲'),report('乙'),{id:'other',kind:'review',title:'仅乙资料',stage:'visual_design',details:{note:'乙关联'},associations:{report_id:'乙'}}]};
  await open(page,state);
  await page.locator('.vd-shot-card').first().click();
  const inspector=page.getByLabel('镜头检视');
  await expect(inspector).toContainText('结果甲'); await expect(inspector).toContainText('结果乙');
  const trigger=inspector.getByRole('button',{name:'打开报告乙'});
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'报告乙'});
  await expect(dialog).toContainText('仅乙资料');
  await expect(dialog).not.toContainText('结果甲');
  await dialog.getByRole('button',{name:'关闭完整报告'}).click();
  await expect(trigger).toBeFocused();
});

test('本镜资料情境定位到正确机位和站位', async ({page}) => {
  const state:any=visualDesignState();
  state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments[0].sceneIndex=3;
  state.stages[0].review_artifacts={staging_draft:{locations:[{sceneId:'S01',items:[]}],scenes:[{ep:1,scene:2,sceneId:'S01',cast:[],places:[]},{ep:1,scene:3,sceneId:'S01',cast:[],places:[]}]}};
  const shot='E01-01-C01';
  state.resources={items:[
    {id:'cam',kind:'camera_plan',stage:'visual_design',availability:'metadata',title:'茶座机位图',details:{scenarios:[{id:'tea',label:'站立',people:[],cameras:[]},{id:'fu',label:'傅走近',people:[],cameras:[]}]},associations:{report_id:'cam'}},
    {id:'camera-link',kind:'camera_plan_link',stage:'visual_design',availability:'metadata',associations:{shot_id:shot,report_id:'cam',scenario_id:'fu'}},
    {id:'staging-link',kind:'staging_link',stage:'visual_design',availability:'metadata',title:'站位草稿',review_ref:{stage:'visual_design',key:'staging_draft'},associations:{shot_id:shot,episode_id:1,scene_index:3}}
  ]};
  await open(page,state); await page.locator('.vd-shot-card').first().click();
  await page.getByLabel('镜头检视').getByRole('button',{name:'打开茶座机位图'}).click();
  let dialog=page.getByRole('dialog',{name:'茶座机位图'});
  await expect(dialog.getByRole('button',{name:'傅走近'})).toHaveAttribute('aria-pressed','true');
  await dialog.getByRole('button',{name:'关闭完整报告'}).click();
  await page.getByLabel('镜头检视').getByRole('button',{name:'打开站位草稿'}).click();
  dialog=page.getByRole('dialog',{name:'站位草稿'});
  await expect(dialog.getByLabel('选择场次')).toHaveValue('1');
});

test('精简概览保留草稿时长与全部筛选', async ({page}) => {
  const state:any=visualDesignState();
  delete state.stages[0].artifacts.short_drama_storyboard;
  state.stages[0].review_artifacts={storyboard_draft:{draft_label:'第 1 集分镜工作稿',timing_summary:'保留完整对白，较目标多 84 秒',episode_timing_review:{episode:1,status:'初估待审阅',estimated_story_seconds:264,original_target_seconds:180,method:'逐镜初估',scenes:[{scene:1,title:'抵达',seconds:25,basis:'初稿'}]},view_requirements:[{name:'茶座',status:'待设计'}],episodes:[{ep:1,segments:[{id:'E01-01',sceneIndex:1,cuts:[{seconds:4,frame:'画面'}]}]}]}};
  state.resources={items:[{id:'cam',kind:'camera_plan',stage:'visual_design',title:'旧机位卡',details:{scenarios:[{id:'a'}]},associations:{report_id:'a'}}]};
  await open(page,state);
  await expect(page.getByLabel('分镜草稿说明')).toContainText('分镜工作稿');
  await expect(page.getByLabel('分镜草稿说明')).toContainText('4:24');
  await expect(page.getByLabel('分镜草稿说明')).toContainText('1:24');
  await expect(page.getByLabel('局部站位草稿')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'旧机位卡'})).toHaveCount(0);
  await page.getByText('查看整体时长估算').click(); await expect(page.getByText('逐镜初估')).toBeVisible();
  await page.getByText('查看需补充的视角（1 项）').click(); await expect(page.getByText('茶座', {exact:false}).first()).toBeVisible();
  await expect(page.getByRole('button',{name:'筛选：视图待批准'})).toBeHidden();
  await page.getByText('其他筛选').click(); await expect(page.getByRole('button',{name:'筛选：视图待批准'})).toBeVisible();
});

test('回放与空资料不生成错误关联', async ({page}) => {
  const state:any=visualDesignState();
  state.resources={items:[{id:'cam',kind:'camera_plan',stage:'visual_design',title:'无镜头关联',details:{scenarios:[{id:'x'}]},associations:{report_id:'x'}}]};
  await open(page,state); await page.locator('.vd-shot-card').first().click();
  await expect(page.getByLabel('镜头检视')).not.toContainText('无镜头关联');
  await expect(page.getByRole('region',{name:'项目资源'})).toHaveCount(0);
  await page.getByRole('button',{name:'制作记录'}).click();
  const notes=page.getByRole('dialog',{name:'制作记录'});
  await expect(notes).toContainText('资料关联诊断');
  await expect(notes).toContainText('无镜头关联');
  await expect(notes).toContainText('缺少有效镜头关联');
});

test('多个机位图根据各自数据打开并重置视图', async ({ page }) => {
  const state:any=visualDesignState();
  const camera=(id:string,title:string,scenario:string)=>({id,kind:'camera_plan',stage:'visual_design',title,details:{scenarios:[{id:scenario,label:scenario,people:[],cameras:[]}]},associations:{report_id:id}});
  state.resources={version:1,issues:[],items:[camera('camera-a','机位甲','时刻甲'),camera('camera-b','机位乙','时刻乙')]};
  state.resources.items.push({id:'link-a',kind:'camera_plan_link',stage:'visual_design',associations:{shot_id:'E01-01-C01',report_id:'camera-a',scenario_id:'时刻甲'}},{id:'link-b',kind:'camera_plan_link',stage:'visual_design',associations:{shot_id:'E01-01-C01',report_id:'camera-b',scenario_id:'时刻乙'}});
  await open(page,state);
  await page.locator('.vd-shot-card').first().click();
  await page.getByRole('button',{name:'打开机位甲'}).click();
  await expect(page.getByRole('dialog',{name:'机位甲'}).getByRole('button',{name:'时刻甲'})).toBeVisible();
  await page.getByRole('button',{name:'关闭完整报告'}).click();
  await page.getByRole('button',{name:'打开机位乙'}).click();
  await expect(page.getByRole('dialog',{name:'机位乙'}).getByRole('button',{name:'时刻乙'})).toBeVisible();
});

test('visual_design page shows coverage and shot canvas, not stacked reports', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: '筛选：未绑定机位' })).toBeVisible();
  await page.getByText('其他筛选').click();
  await expect(page.getByRole('button', { name: '筛选：未批准人物包' })).toBeVisible();
  await expect(page.locator('.vd-coverage-summary')).toContainText('2 视图');
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await expect(page.getByLabel('分镜胶片轨道')).toContainText('第 1 场');
  await expect(page.locator('.drama-report')).toHaveCount(0);
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.locator('.vd-shot-card').nth(1)).toHaveAttribute('aria-current', 'true');
});

test('selecting a shot shows its view, assets, and gaps', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  await expect(inspector.getByRole('button',{name:'机位 S01-V2'})).toBeVisible();
  await expect(inspector.getByText('reverse_180')).toBeVisible();
  await expect(inspector.getByText('沈知微')).toBeVisible();
  await page.locator('.vd-shot-card').nth(0).click();
  await expect(inspector.getByText('未绑定机位视图')).toBeVisible();
});

test('shot inspector collapses the H3 prompt, shows gaps, and selects assets', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  const h3 = inspector.locator('details.vd-h3');
  await expect(h3.getByText('H3 提示词')).toBeVisible();
  await expect(h3).not.toHaveAttribute('open', '');
  await h3.locator('summary').click();
  await expect(h3).toHaveAttribute('open', '');
  await expect(h3.getByText('镜头提示词')).toBeVisible();
  await expect(inspector.locator('.vd-gap-empty')).toHaveText('无');
  await expect(inspector.locator('.vd-block-view')).toHaveCount(1);
  await expect(inspector.getByText('已批准')).toBeVisible();
  await expect(inspector.getByRole('button', { name: '锚图 S01-V1' })).toBeVisible();
  await expect(inspector.locator('.vd-status')).toHaveCSS('color', 'rgb(129, 174, 145)');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await expect(inspector.locator('.vd-status')).toHaveCSS('color', 'rgb(47, 107, 79)');
  await expect(inspector.locator('.vd-asset-hint')).toHaveText('点击资产查看详情');
  await inspector.getByRole('button', { name: '人物 沈知微' }).click();
  await page.getByRole('dialog',{name:'沈知微 · 人物参考'}).getByRole('button',{name:'查看人物档案'}).click();
  await expect(inspector).toHaveAttribute('data-asset', 'character:C01');
  await expect(inspector.getByText('已选择 人物 C01')).toBeVisible();
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await expect(inspector.locator('.vd-block-view')).toHaveCount(1);
  await inspector.getByRole('button', { name: '查看视图资产' }).click();
  await expect(inspector).toHaveAttribute('data-asset', 'view:S01-V2');
  await page.locator('.vd-shot-card').nth(0).click();
  await expect(inspector.locator('.vd-block-view')).toHaveCount(0);
  await expect(inspector.locator('.vd-gaps')).toContainText('未绑定机位视图');
  await expect(inspector.locator('.vd-asset-hint')).toHaveText('点击资产查看详情');
  expect(errors).toEqual([]);
});

test('view asset mode shows used-by shots and returns to the shot', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '查看视图资产' }).click();
  await expect(page.locator('.vd-asset-mode')).toBeVisible();
  await expect(page.locator('.vd-asset-mode').getByText('被 1 个镜头使用')).toBeVisible();
  await page.locator('.vd-asset-mode').getByRole('button', { name: '镜头 02' }).click();
  await expect(page.locator('.vd-inspector').getByText('reverse_180')).toBeVisible();
});

test('opens the full storyboard report in a drawer', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '打开完整分镜报告' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('STORYBOARD')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
});

test('storyboard drawer resolves project script and outline context', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '打开完整分镜报告' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('STORYBOARD')).toBeVisible();
  await expect(drawer.getByText('生成批次单')).toBeVisible();
  await expect(drawer.getByText('未提供对应剧本，无法生成批次。')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '打开完整参考素材' }).click();
  await expect(page.getByRole('dialog').getByText('渡船', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('drawer closes with its close button and returns focus', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const trigger = page.getByRole('button', { name: '打开完整分镜报告' });
  await trigger.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '关闭完整报告' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('full report buttons disable when neither checkpoint nor project artifact is present', async ({ page }) => {
  const state: any = visualDesignState();
  delete state.stages[0].artifacts.short_drama_staging;
  delete state.artifacts.short_drama_staging;
  await open(page, state);
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.getByRole('button', { name: '打开完整场面调度' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '打开完整分镜报告' })).toBeEnabled();
});

test('full report artifacts fall back to the project artifacts', async ({ page }) => {
  const state: any = visualDesignState();
  delete state.stages[0].artifacts.short_drama_staging;
  await open(page, state);
  await page.locator('.vd-shot-card').nth(1).click();
  const trigger = page.getByRole('button', { name: '打开完整场面调度' });
  await expect(trigger).toBeEnabled();
  await trigger.click();
  await expect(page.getByRole('dialog').getByText('STAGING')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('every full report entry opens its artifact and returns focus to the trigger', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const entries: Array<[string, string]> = [
    ['打开完整分镜报告', 'STORYBOARD'],
    ['打开完整参考素材', 'VISUAL REFERENCES'],
    ['打开完整人物档案', 'CAST STATUS'],
    ['打开完整美术设定', 'ART DIRECTION'],
    ['打开完整场面调度', 'STAGING'],
  ];
  for (const [button, marker] of entries) {
    const trigger = page.getByRole('button', { name: button });
    await trigger.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(marker, { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('asset mode report buttons open the matching artifact', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  await inspector.getByRole('button', { name: '人物 沈知微' }).click();
  await page.getByRole('dialog',{name:'沈知微 · 人物参考'}).getByRole('button',{name:'查看人物档案'}).click();
  await inspector.getByRole('button', { name: '打开完整角色档案' }).click();
  await expect(page.getByRole('dialog').getByText('CAST STATUS')).toBeVisible();
  await page.keyboard.press('Escape');
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await inspector.getByRole('button', { name: '场景 渡船' }).click();
  await inspector.getByRole('button', { name: '打开完整美术设定' }).click();
  await expect(page.getByRole('dialog').getByText('ART DIRECTION')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('filters shots by unbound gap', async ({ page }) => {
  await open(page);
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await page.getByRole('button', { name: '筛选：未绑定机位' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await expect(page.locator('.vd-shot-card.is-dim')).toHaveCount(2);
  await expect(page.locator('.vd-shot-card').first()).toHaveAttribute('data-gap', 'unbound');
  await page.getByRole('button', { name: '筛选：未绑定机位' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
});

test('375px has no horizontal overflow and the inspector is reachable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.locator('.vd-inspector')).toBeVisible();
  await expect(page.locator('.vd-inspector-head h2')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('1000px keeps equal-width shots in a horizontal track', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await open(page);
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  const boxes = await page.locator('.vd-shot-card').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
  expect(new Set(boxes).size).toBe(1);
});

test('filters shots by unapproved view and keeps the selection valid', async ({ page }) => {
  const state: any = visualDesignState();
  const views = state.stages[0].artifacts.short_drama_reference_assets.scene_images;
  views[1].status = 'pending';
  views[1].approved = false;
  await open(page, state);
  await page.locator('.vd-shot-card').nth(2).click();
  await expect(page.locator('.vd-inspector .vd-view-id')).toHaveText('S01-V1');
  await page.getByRole('button', { name: '筛选：视图待批准' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await expect(page.locator('.vd-shot-card[aria-current="true"]')).toHaveCount(1);
  await expect(page.locator('.vd-shot-card.is-dim')).toHaveCount(2);
  await expect(page.locator('.vd-inspector .vd-view-id')).toHaveText('S01-V2');
  await expect(page.locator('.vd-inspector')).not.toContainText('未绑定机位视图');
  await page.getByRole('button', { name: '筛选：视图待批准' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
});

test('orphan view filter names the unreferenced views instead of a blank canvas', async ({ page }) => {
  const state: any = visualDesignState();
  state.stages[0].artifacts.short_drama_reference_assets.scene_images.push({
    scene_id: 'S01', view_id: 'S01-V3', role: 'insert', status: 'approved', approved: true, path: 'c.png', sha256: 'c'.repeat(64),
  });
  await open(page, state);
  await page.getByRole('button', { name: '筛选：孤立视图' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(0);
  await expect(page.locator('.vd-canvas-empty')).toContainText('S01-V3');
  await expect(page.locator('.vd-filter-note')).toContainText('孤立视图');
  await page.getByRole('button', { name: '筛选：孤立视图' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
});

test('character and scene asset modes render from the model', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  await inspector.getByRole('button', { name: '人物 沈知微' }).click();
  await page.getByRole('dialog',{name:'沈知微 · 人物参考'}).getByRole('button',{name:'查看人物档案'}).click();
  await expect(inspector.locator('.vd-asset-mode')).toContainText('主角');
  await expect(inspector.locator('.vd-asset-mode')).toContainText('outfit 包');
  await expect(inspector.locator('.vd-asset-mode')).toContainText('纯文本');
  await expect(inspector.getByRole('button', { name: '打开完整角色档案' })).toBeVisible();
  await expect(inspector.locator('.vd-asset-mode').getByText('被 3 个镜头使用')).toBeVisible();
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await inspector.getByRole('button', { name: '场景 渡船' }).click();
  await expect(inspector.locator('.vd-asset-mode')).toContainText('木船');
  await expect(inspector.getByRole('button', { name: '打开完整美术设定' })).toBeVisible();
  await expect(inspector.locator('.vd-asset-mode').getByText('被 3 个镜头使用')).toBeVisible();
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await inspector.getByRole('button', { name: '锚图 S01-V1' }).click();
  await expect(inspector.locator('.vd-asset-kind')).toHaveText('锚图');
  await expect(inspector.locator('.vd-asset-thumb')).toBeVisible();
  expect(errors).toEqual([]);
});

test('shot cards mark unapproved and missing views separately from unbound', async ({ page }) => {
  const state: any = visualDesignState();
  state.stages[0].artifacts.short_drama_reference_assets.scene_images[1].status = 'pending';
  state.stages[0].artifacts.short_drama_reference_assets.scene_images[1].approved = false;
  state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments[1].cuts[0].locationViewId = 'S01-V9';
  await open(page, state);
  const cards = page.locator('.vd-shot-card');
  await expect(cards.nth(0)).toHaveAttribute('data-gap', 'unbound');
  await expect(cards.nth(1)).toHaveAttribute('data-gap', 'unapproved');
  await expect(cards.nth(1).getByText('视图未批准')).toHaveText('视图未批准');
  await expect(cards.nth(2)).toHaveAttribute('data-gap', 'unapproved');
  await expect(cards.nth(2).getByText('无视图资产')).toHaveText('无视图资产');
});

test('coverage filters shots by unapproved character packs', async ({ page }) => {
  const state: any = visualDesignState();
  state.stages[0].artifacts.short_drama_characters.characters.push({ id: 'C02', name: '老周' });
  state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments[0].cuts[1].characters = ['C01', 'C02'];
  state.stages[0].artifacts.short_drama_reference_assets.character_references = [
    { character_id: 'C01', status: 'approved', approved: true },
  ];
  state.artifacts.proposal_packet = { metadata: { character_reference_strategy: 'identity_refmod' } };
  await open(page, state);
  const button = page.getByRole('button', { name: '筛选：未批准人物包' });
  await expect(button).toContainText('1');
  await button.click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await expect(page.locator('.vd-shot-card:not(.is-dim)')).toContainText('镜头 02');
  await expect(page.locator('.vd-filter-note')).toContainText('未批准人物包');
});

test('coverage strip surfaces an unknown character strategy diagnostic', async ({ page }) => {
  const state: any = visualDesignState();
  state.artifacts.proposal_packet = { metadata: { character_reference_strategy: 'mystery' } };
  await open(page, state);
  await expect(page.locator('.vd-diagnostic')).toContainText('未识别人物参考策略：mystery');
});

test('keyboard selection moves focus into the inspector', async ({ page }) => {
  await open(page);
  const card = page.locator('.vd-shot-card').nth(1);
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.vd-inspector-head h2')).toBeFocused();
  await expect(page.locator('p.vd-sr-only[role="status"]')).toContainText('已选择镜头 02');
  await page.locator('.vd-inspector').getByRole('button', { name: '人物 沈知微' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog',{name:'沈知微 · 人物参考'}).getByRole('button',{name:'查看人物档案'}).click();
  await expect(page.locator('.vd-asset-head h2')).toBeFocused();
  await page.getByRole('button', { name: '返回镜头' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.vd-inspector-head h2')).toBeFocused();
});

test('episode switches and used-by links keep the selection consistent', async ({ page }) => {
  const state: any = visualDesignState();
  const storyboard = state.stages[0].artifacts.short_drama_storyboard;
  storyboard.episodes.push({ ep: 2, segments: [{ id: 'E02-01', sceneIndex: 1, narrativeSegmentId: 'E02-NS01', ambientMotion: '雨', cuts: [
    { seconds: 3, size: 'medium', camera: 'Static Shot', characters: ['C01'], locationViewId: 'S01-V1', frame: 'f4', shot: 's4' },
  ] }] });
  state.artifacts.short_drama_shot_outline.episodes.push({ ep: 2, segments: [{ id: 'E02-NS01', summary: '第二集', approxSeconds: 3 }] });
  await open(page, state);
  const episodeTwo = page.getByRole('button', { name: '第 2 集' });
  await episodeTwo.click();
  await expect(episodeTwo).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vd-inspector-head h2')).toHaveText('镜头 01');
  await page.getByRole('button', { name: '查看视图资产' }).click();
  await expect(page.locator('.vd-asset-mode')).toBeVisible();
  await page.getByRole('button', { name: '第 1 集' }).click();
  await expect(page.locator('.vd-asset-mode')).toHaveCount(0);
  await expect(page.locator('.vd-inspector-head h2')).toHaveText('镜头 01');
  await episodeTwo.click();
  await page.getByRole('button', { name: '查看视图资产' }).click();
  await expect(page.locator('.vd-asset-mode').getByText('被 2 个镜头使用')).toBeVisible();
  // Episode-local numbers restart in the next episode.
  await page.locator('.vd-asset-mode .vd-used-by-shot').filter({ hasText: 'f3' }).click();
  await expect(page.getByRole('button', { name: '第 1 集' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vd-shot-card[aria-current="true"]')).toHaveAttribute('title', 'f3');
  await expect(page.locator('.vd-inspector-head h2')).toHaveText('镜头 03');
  await expect(page.locator('.vd-asset-mode')).toHaveCount(0);
});

test('absent visual design artifacts render empty states without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  const state: any = visualDesignState();
  state.stages[0].artifacts = {};
  state.stages[0].produces = [];
  state.artifacts = {};
  await open(page, state);
  await expect(page.locator('.vd-coverage-summary')).toContainText('镜头 0');
  await expect(page.locator('.vd-coverage-summary')).toContainText('0 视图');
  await expect(page.locator('.vd-shot-card')).toHaveCount(0);
  await expect(page.getByText('暂无可展示的镜头。')).toBeVisible();
  await expect(page.getByText('选一个镜头')).toBeVisible();
  expect(errors).toEqual([]);
});

test('legacy storyboard uses implicit anchors and shows the hint', async ({ page }) => {
  const state: any = visualDesignState();
  const storyboard = state.stages[0].artifacts.short_drama_storyboard;
  delete storyboard.locationViews;
  storyboard.episodes[0].segments.forEach((segment: any) => {
    delete segment.narrativeSegmentId;
    segment.cuts.forEach((cut: any) => { delete cut.locationViewId; delete cut.outfit_context; });
  });
  await open(page, state);
  await expect(page.getByText('旧分镜：使用锚图')).toBeVisible();
  await expect(page.getByText('未绑定机位视图')).toHaveCount(0);
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await page.locator('.vd-shot-card').first().click();
  await expect(page.locator('.vd-inspector').getByText('S01-V1').first()).toBeVisible();
});

test('visual design exposes a partial staging draft and resolves each physical location', async ({ page }) => {
  const state:any=visualDesignState();
  delete state.stages[0].artifacts.short_drama_staging;delete state.artifacts.short_drama_staging;
  const item=(name:string)=>({name,alt:name,box:[.1,.1,.3,.3],plan:[.1,.1,.3,.3],on:false,round:false});
  state.stages[0].review_artifacts={staging_draft:{source:'剧',lang:'zh',locations:[
    {sceneId:'S01',locationId:'study',name:'书房',referenceImagePath:'study.png',items:[item('书案')]},
    {sceneId:'S01',locationId:'hall',name:'花厅',referenceImagePath:'hall.png',items:[item('茶几')]},
  ],scenes:[{ep:1,scene:2,sceneId:'S01',locationId:'hall',cast:[{id:'C01',name:'苏槿念'}],places:[{id:'C01',name:'苏槿念',present:true,item:'茶几',side:'east',along:.5,posture:'stand',facing:'west'}],extras:0,extrasWhere:null},{ep:1,scene:3,sceneId:'S01',locationId:'study',cast:[],places:[],extras:0,extrasWhere:null}]}};
  state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments[0].sceneIndex=2;
  state.resources={items:[{id:'staging-link',kind:'staging_link',stage:'visual_design',title:'站位草稿',review_ref:{stage:'visual_design',key:'staging_draft'},associations:{shot_id:'E01-01-C01',episode_id:1,scene_index:2}}]};
  await open(page,state);
  await page.locator('.vd-shot-card').first().click();
  await page.getByRole('button',{name:'打开站位草稿'}).click();
  const dialog=page.getByRole('dialog',{name:'站位草稿'});
  await expect(dialog).toContainText('局部草稿');
  await expect(dialog.locator('.staging-image img')).toHaveAttribute('src',/hall\.png/);
  await expect(dialog.getByLabel('苏槿念物件')).toHaveValue('茶几');
  await dialog.getByLabel('选择场次').selectOption('1');
  await expect(dialog.locator('.staging-image img')).toHaveAttribute('src',/study\.png/);
  await dialog.getByRole('button',{name:'关闭完整报告'}).click();
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.getByRole('button',{name:'打开完整场面调度'})).toBeDisabled();
});

test('覆盖筛选按钮不受折叠内容拉伸', async ({page}) => {
  await open(page);
  const group=page.getByRole('group',{name:'覆盖筛选'});
  const button=group.getByRole('button',{name:'筛选：未绑定机位'});
  const more=group.getByText('其他筛选');
  const buttonBox=await button.boundingBox();
  const moreBox=await more.boundingBox();
  expect(buttonBox).not.toBeNull(); expect(moreBox).not.toBeNull();
  expect(Math.abs(buttonBox!.height-moreBox!.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(buttonBox!.y-moreBox!.y)).toBeLessThanOrEqual(1);
  expect((await group.boundingBox())!.height).toBeLessThanOrEqual(40);
  await more.click();
  await expect(group.getByRole('button',{name:'筛选：视图待批准'})).toBeVisible();
  expect((await button.boundingBox())!.height).toBeLessThanOrEqual(40);
});

test('镜头资产缩略图打开原图并恢复焦点', async ({page}) => {
  const state:any=visualDesignState();
  state.resources={items:[{id:'scene-image',path:'a.png',sha256:'a'.repeat(64),media_type:'image',availability:'available',status:'未知（未验证审批）',associations:{}}],issues:[]};
  await open(page,state); await page.locator('.vd-shot-card').nth(2).click();
  const inspector=page.getByLabel('镜头检视');
  const image=inspector.getByRole('button',{name:'放大S01-V1图片'}).first();
  await expect(image).toBeVisible(); await expect(inspector.getByText('已记录批准（未核验）').first()).toBeVisible();
  await image.click(); const dialog=page.getByRole('dialog',{name:'S01-V1 · 原图'});
  await expect(dialog.getByRole('img',{name:'S01-V1原图'})).toHaveAttribute('src',`/media/fixture/a.png?sha256=${'a'.repeat(64)}`);
  await page.keyboard.press('Escape'); await expect(dialog).toBeHidden(); await expect(image).toBeFocused();
});

test('镜头详情紧贴标题且长文本不越界', async ({page}) => {
  await page.setViewportSize({width:375,height:800}); const state:any=visualDesignState();
  const cut=state.stages[0].artifacts.short_drama_storyboard.episodes[0].segments[0].cuts[0]; cut.frame='超长内容'.repeat(300); cut.h3Prompt='LongPath'.repeat(400);
  await open(page,state); await page.locator('.vd-shot-card').first().click();
  const head=page.locator('.vd-sticky-shot-head'); const panel=page.getByLabel('镜头检视');
  const a=await head.boundingBox(), b=await panel.boundingBox(); expect(Math.abs(b!.y-a!.y-a!.height)).toBeLessThanOrEqual(1);
  await panel.getByText('H3 提示词').click(); await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);
});

test('镜头原图加载失败时显示提示并可关闭', async ({page}) => {
  const state:any=visualDesignState(); state.resources={items:[{id:'scene-image',path:'a.png',sha256:'a'.repeat(64),media_type:'image',availability:'available',status:'未知（未验证审批）',associations:{}}],issues:[]};
  await open(page,state);
  await page.route('**/media/fixture/a.png?*', route=>route.fulfill({status:404}));
  await page.locator('.vd-shot-card').nth(2).click();
  const trigger=page.getByLabel('镜头检视').getByRole('button',{name:'放大S01-V1图片'}).first(); await trigger.click();
  const dialog=page.getByRole('dialog',{name:'S01-V1 · 原图'}); await expect(dialog.getByRole('alert')).toContainText('原图不可用');
  await dialog.getByRole('button',{name:'关闭原图'}).click(); await expect(page.locator('.vd-sticky-shot-head h2')).toBeFocused();
});

test('打开原图后素材失效时关闭旧预览', async ({page}) => {
  const state:any=visualDesignState(); state.resources={items:[{id:'scene-image',path:'a.png',sha256:'a'.repeat(64),media_type:'image',availability:'available',status:'未知（未验证审批）',associations:{}}],issues:[]};
  await page.route('**/api/project/fixture/state',route=>route.fulfill({json:state}));
  await page.route(/\/(?:media|thumb)\/fixture\//,route=>route.fulfill({contentType:'image/png',body:fixturePng}));
  await page.goto('/p/fixture'); await page.locator('.vd-shot-card').nth(2).click();
  await page.getByRole('button',{name:'放大S01-V1图片'}).first().click(); const dialog=page.getByRole('dialog',{name:'S01-V1 · 原图'}); await expect(dialog).toBeVisible();
  state.resources.items[0].availability='unavailable';
  await expect(dialog).toBeHidden({timeout:12000});
});

test('场景与锚图合为一个资产卡，机位单独显示', async ({page})=>{
  await open(page); await page.locator('.vd-shot-card').first().click();
  const assets=page.getByLabel('本镜资产');
  await expect(assets.getByRole('button',{name:'场景 渡船'})).toBeVisible();
  await expect(assets.getByRole('button',{name:'锚图 S01-V1'})).toBeVisible();
  const sceneCard=assets.locator('.vd-shot-asset').filter({has:page.getByRole('button',{name:'场景 渡船'})});
  await expect(sceneCard.getByRole('button',{name:'锚图 S01-V1'})).toBeVisible();
  await expect(assets.getByText('机位视图')).toBeVisible();
});

test('同套服装以全屏原图展示多视角', async ({page})=>{
  const state:any=visualDesignState(); const digest='a'.repeat(64);
  state.resources={items:['anchor','front','side'].map(id=>({id,title:id,kind:'review',path:`assets/images/characters/C01/${id}.png`,sha256:digest,media_type:'image',availability:'available',status:'待核验',associations:{shot_id:'E01-01-C01',character_id:'C01'},wardrobe_group:{character_id:'C01',outfit_id:'coat'},wardrobe_group_role:id==='anchor'?'anchor':'view'})),issues:[]};
  await open(page,state); await page.locator('.vd-shot-card').first().click(); const url=page.url();
  const toggle=page.getByRole('button',{name:'服装 coat',exact:true}); await toggle.click();
  const dialog=page.getByRole('dialog',{name:'coat · 服装资料'}); await expect(dialog).toBeVisible(); expect(page.url()).toBe(url); const frame=await dialog.boundingBox(); expect(frame!.width).toBe(page.viewportSize()!.width); expect(frame!.height).toBe(page.viewportSize()!.height);
  await expect(dialog.getByRole('img')).toHaveCount(3); await expect(dialog.getByRole('img').nth(1)).toHaveAttribute('src',/\/media\/fixture\//);
  await page.keyboard.press('Escape'); await expect(dialog).toBeHidden(); await expect(toggle).toBeFocused();
});

test('服装只有一张图片时直接展示全屏原图', async ({page})=>{
  const state:any=visualDesignState(); state.resources={items:[{id:'only',title:'唯一参考图',kind:'review',path:'assets/images/characters/C01/one.png',sha256:'a'.repeat(64),media_type:'image',availability:'available',status:'待核验',associations:{shot_id:'E01-01-C01',character_id:'C01'},wardrobe_group:{character_id:'C01',outfit_id:'coat'},wardrobe_group_role:'anchor'}],issues:[]};
  await open(page,state); await page.locator('.vd-shot-card').first().click(); await page.getByRole('button',{name:'服装 coat',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'唯一参考图 · 原图'}); await expect(dialog).toBeVisible(); await expect(dialog.getByRole('img')).toHaveAttribute('src',/\/media\/fixture\//); await expect(page.getByRole('dialog',{name:'coat · 服装资料'})).toHaveCount(0);
});

test('人物全屏展示基准与五视图的原图', async ({page})=>{
  const state:any=visualDesignState(), sha='a'.repeat(64), root='assets/images/characters/C01/';
  const roles=['full_body_front_headless','full_body_side_headless','full_body_back_headed'];
  const ref={character_id:'C01',reference_layout:'shared_identity_ghost_v1',identity_baseline:{path:root+'body.png',sha256:sha},shared_portraits:{portrait_front:{path:root+'front.png',sha256:sha},portrait_side:{path:root+'side.png',sha256:sha}},outfits:[{outfit_id:'coat',variants:[{views:roles.map(role=>({role,path:root+role+'.png',sha256:sha}))}]}]};
  ref.outfits.push({outfit_id:'jacket',variants:[{views:roles.map(role=>({role,path:root+'jacket-'+role+'.png',sha256:sha}))}]});
  ref.outfits.push({outfit_id:'missing',variants:[{views:[]}]});
  state.stages[0].artifacts.short_drama_reference_assets.character_references=[ref];
  const images=[ref.identity_baseline,...Object.values(ref.shared_portraits),...ref.outfits.flatMap(outfit=>outfit.variants[0].views)] as any[];
  state.resources={items:images.map((v:any)=>({id:v.path,path:v.path,sha256:sha,media_type:'image',availability:'available',associations:{}})),issues:[]};
  await open(page,state); await page.locator('.vd-shot-card').first().click(); await page.getByRole('button',{name:'人物 沈知微'}).click();
  const dialog=page.getByRole('dialog',{name:'沈知微 · 人物参考'}); await expect(dialog).toBeVisible(); await expect(dialog.getByRole('img')).toHaveCount(9); await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await expect(dialog.getByRole('region',{name:'coat'})).toBeVisible(); await expect(dialog.getByRole('region',{name:'jacket'})).toBeVisible();
  const front=await dialog.getByRole('img',{name:'正面肖像'}).boundingBox(), side=await dialog.getByRole('img',{name:'侧面肖像'}).boundingBox(), body=await dialog.getByRole('img',{name:'全身基准图'}).boundingBox(), outfit=await dialog.getByRole('region',{name:'coat'}).boundingBox();
  expect(front!.x).toBeLessThan(body!.x); expect(side!.x).toBe(front!.x); expect(side!.y).toBeGreaterThan(front!.y); expect(outfit!.y).toBeGreaterThan(body!.y);
  const generated=dialog.getByRole('button',{name:'全身基准图 生成状态：图片已生成'}); await expect(generated).toHaveAttribute('data-tone','approved');
  const status=dialog.getByRole('button',{name:'全身基准图 审批状态：待核验'}); await expect(status).toHaveAttribute('data-tone','pending');
  await status.focus(); await expect(status.getByRole('tooltip')).toBeVisible(); await expect(status.getByRole('tooltip')).toHaveText('审批状态：待核验');
  const missing=dialog.getByRole('region',{name:'missing'});
  await expect(missing.getByRole('button',{name:'正面无头全身 生成状态：暂无已登记图片'})).toHaveAttribute('data-tone','unknown');
  await expect(missing.getByRole('button',{name:'正面无头全身 审批状态：暂无审批记录'})).toHaveAttribute('data-tone','unknown');
  for(const image of await dialog.getByRole('img').all())await expect(image).toHaveAttribute('src',/\/media\/fixture\//);
  await expect(dialog.getByText('全身基准图',{exact:true})).toBeVisible(); await expect(dialog.getByText('含头背面全身').first()).toBeVisible();
});

test('服装对话框在窄屏可滚动且不越界', async ({page})=>{
  await page.setViewportSize({width:375,height:700}); const state:any=visualDesignState();
  state.resources={items:['anchor','front','side'].map(id=>({id,title:id,kind:'review',path:`assets/images/characters/C01/${id}.png`,sha256:'a'.repeat(64),media_type:'image',availability:'available',associations:{shot_id:'E01-01-C01',character_id:'C01'},wardrobe_group:{character_id:'C01',outfit_id:'coat'},wardrobe_group_role:id==='anchor'?'anchor':'view'})),issues:[]};
  await open(page,state); await page.locator('.vd-shot-card').first().click();
  await page.getByRole('button',{name:'服装 coat',exact:true}).click(); const dialog=page.getByRole('dialog',{name:'coat · 服装资料'}); await expect(dialog).toBeVisible();
  const box=await dialog.boundingBox(); expect(box!.width).toBeLessThanOrEqual(375); await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);
  await expect(dialog.getByRole('button',{name:'关闭服装资料'})).toBeVisible();
});

test('本镜只显示对应检查结论，跨镜报告从完整报告打开', async ({page})=>{
  const state:any=visualDesignState();
  const report={id:'report-all',kind:'shot_review',stage:'visual_design',availability:'metadata',title:'第 1 集镜头 01—02 检查',status:'未知（未验证审批）',details:{scope:'跨镜检查',shots:[{shot_id:'E01-01-C01',number:1,title:'镜头一',findings:[{category:'人物',status:'待确认',detail:'仅镜头一结论'}]},{shot_id:'E01-01-C02',number:2,title:'镜头二',findings:[{category:'场景',status:'待确认',detail:'仅镜头二结论'}]}]},associations:{report_id:'report-all'}};
  state.resources={items:[report],issues:[]}; await open(page,state);
  await page.locator('.vd-shot-card').first().click();
  const inspector=page.getByLabel('镜头检视'); const check=inspector.getByLabel('逐镜素材检查');
  await expect(check).toContainText('仅镜头一结论'); await expect(check).not.toContainText('仅镜头二结论');
  await expect(inspector.getByLabel('本镜资料')).toHaveCount(0);
  const trigger=inspector.getByRole('region',{name:'完整报告'}).getByRole('button',{name:'打开第 1 集镜头 01—02 检查'});
  await trigger.click(); const dialog=page.getByRole('dialog',{name:'第 1 集镜头 01—02 检查'});
  await expect(dialog).toContainText('仅镜头一结论'); await expect(dialog).toContainText('仅镜头二结论');
  await dialog.getByRole('button',{name:'关闭完整报告'}).click(); await expect(trigger).toBeFocused();
  await page.locator('.vd-shot-card').nth(1).click(); await expect(inspector.getByLabel('逐镜素材检查')).toContainText('仅镜头二结论');
  await expect(inspector.getByLabel('逐镜素材检查')).not.toContainText('仅镜头一结论');
});

import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { semanticReviewSource } from '../../skills/short-drama/upstream/novel-outline/scripts/outline-analysis.mjs';
import { semanticSource } from '../../skills/short-drama/upstream/semantic-review.mjs';

const fixturePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOIq1gBAAK2AX/CkPfYAAAAAElFTkSuQmCC', 'base64');

type FixtureStage = { name:string; status:string; produces:string[]; artifacts:Record<string, object>; report_path:string };
type FixtureArtifacts = Record<string, object>;
function fixtureStage(name:string, produces:string[], artifacts:FixtureArtifacts, status='awaiting_human'):FixtureStage {
  return { name, status, produces, artifacts, report_path:'artifacts/report.html' };
}
function projectState(stages:FixtureStage[], artifacts:FixtureArtifacts, pipeline='short-drama') {
  return { project_id:'fixture', title:'示例短剧', pipeline:{pipeline_type:pipeline}, has_pipeline_state:true,
    stages, artifacts, storyboard:null, media:{renders:[],snapshots:[],music:[]}, events:[], character_images:{} };
}
function state(stage: string, name: string, data: object, pipeline = 'short-drama') {
  return projectState([fixtureStage(stage, [name], {[name]:data})], {[name]:data}, pipeline);
}
async function open(page:Page, fixture:object) {
  await page.route('**/api/project/fixture/state',route=>route.fulfill({json:fixture}));
  await page.route(/\/(?:media|thumb)\/fixture\//, route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname.endsWith('/unavailable-anchor.png') && searchParams.has('character_id')) {
      return route.fulfill({ status: 403 });
    }
    return pathname.endsWith('.png') && !pathname.endsWith('/missing-view.png')
      ? route.fulfill({ contentType: 'image/png', body: fixturePng })
      : route.fulfill({ status: 404, body: 'Fixture media unavailable' });
  });
  await page.goto('/p/fixture?static=1');
}
test('制作方案工作台汇总方案和可追溯决策',async({page})=>{
  const proposal={concept_options:[{id:'a',title:'悬疑方向'}],selected_concept:{concept_id:'a',rationale:'适合故事'},production_plan:{render_runtime:'hyperframes',music_source:{source_type:'none'}},cost_estimate:{total_estimated_usd:0},approval:{status:'pending'}};
  const decision_log={decisions:[{category:'style_selection',subject:'角色风格',selected:'old',reason:'旧理由',options_considered:[{option_id:'old',label:'旧风格'}]},{category:'style_selection',subject:'角色风格',selected:'new',reason:'更符合故事',user_approved:false,options_considered:[{option_id:'new',label:'新风格'},{option_id:'old',label:'旧风格',rejected_because:'已调整'}],extra:{note:'附加记录'}}]};
  const artifacts={proposal_packet:proposal,decision_log};
  await open(page,projectState([fixtureStage('proposal',Object.keys(artifacts),artifacts)],artifacts));
  await expect(page.getByRole('heading',{name:'制作总览'})).toBeVisible();
  await expect(page.getByText('已选：新风格',{exact:true})).toBeVisible();
  await expect(page.getByText('更符合故事',{exact:true}).first()).toBeVisible();
  await expect(page.locator('[data-artifact="decision_log"]')).toHaveCount(0);
  await page.getByText('查看决策详情',{exact:true}).click();
  await expect(page.getByText('附加记录',{exact:true})).toBeVisible();
  await expect(page.getByText('旧理由',{exact:true})).toBeVisible();
});
test('制作方案仅有决策记录时仍可在窄屏审阅',async({page})=>{
  await page.setViewportSize({width:375,height:812});
  await open(page,state('proposal','decision_log',{decisions:[{category:'style_selection',subject:'角色风格',selected:'a',options_considered:[{option_id:'a',label:'写实'}],user_approved:false}]}));
  await expect(page.getByText('尚未提供制作方案。')).toBeVisible();
  await expect(page.getByText('已选：写实')).toBeVisible();
  await expect(page.getByText('未批准',{exact:true})).toBeVisible();
  await page.getByText('查看决策详情',{exact:true}).focus(); await page.keyboard.press('Enter');
  await expect(page.getByText('写实',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('制作方案展示短剧视觉风格和输出规格',async({page})=>{
  const proposal={concept_options:[],production_plan:{},metadata:{character_reference_style:{label:'角色写实'},scene_reference_style:{label:'场景电影感'},short_drama:{output_profile:{width:1080,height:1920,fps:24,aspect_ratio:'9:16'}}},approval:{status:'pending'}};
  await open(page,state('proposal','proposal_packet',proposal));
  await expect(page.getByText('角色写实',{exact:true})).toBeVisible();
  await expect(page.getByText('场景电影感',{exact:true})).toBeVisible();
  await expect(page.getByText(/1080.*1920.*24/)).toBeVisible();
  await expect(page.getByText(/审批状态/)).toContainText('pending');
});
test('项目回放始终与阶段标题同行并保持回放状态',async({page})=>{
  await page.setViewportSize({width:1600,height:900});
  const fixture=state('idea','brief',{hook:'故事'});
  Object.assign(fixture.stages[0],{history_entries:[{timestamp:'2026-01-01T00:00:00Z',status:'in_progress'},{timestamp:'2026-01-01T00:00:10Z',status:'awaiting_human'}]});
  fixture.stages.push({name:'adaptation',status:'pending',produces:[],artifacts:{},report_path:''});
  await open(page,fixture);
  const replay=page.locator('.studio-replay');
  await expect(replay).toHaveCount(1);
  const slider=page.getByRole('slider',{name:'回放时间'});
  const play=page.getByRole('button',{name:'播放回放'});
  const live=replay.locator('.studio-replay-live');
  await expect(slider).toBeVisible();
  await expect(replay.getByText('制作回放',{exact:true})).toBeVisible();
  await expect(live).toBeDisabled();
  await expect(live).toHaveText('实时');
  const heading=page.getByRole('heading',{name:'创意需求'});
  const titleBox=await heading.boundingBox();const replayBox=await replay.boundingBox();
  expect(Math.abs((titleBox!.y+titleBox!.height/2)-(replayBox!.y+replayBox!.height/2))).toBeLessThan(3);
  const titleRowBox=await page.locator('.studio-title-row').boundingBox();
  expect(Math.abs((replayBox!.x+replayBox!.width)-(titleRowBox!.x+titleRowBox!.width))).toBeLessThan(2);
  await play.click();
  await expect(live).toHaveText('返回实时');
  await page.getByRole('button',{name:'暂停回放'}).click();
  await slider.focus();await page.keyboard.press('End');
  await play.click();
  await expect(page.getByRole('button',{name:'暂停回放'})).toBeVisible();
  await page.getByRole('button',{name:'暂停回放'}).click();
  expect(Number(await slider.getAttribute('aria-valuenow'))).toBeLessThan(Number(await slider.getAttribute('aria-valuemax')));
  await slider.focus();await page.keyboard.press('Home');
  const time=await slider.getAttribute('aria-valuenow');
  await page.getByRole('button',{name:/02 改编大纲/}).click();
  await expect(page.getByRole('heading',{name:'改编大纲'})).toBeVisible();
  await expect(replay).toHaveCount(1);
  await expect(slider).toHaveAttribute('aria-valuenow',time!);
  await page.setViewportSize({width:375,height:812});
  await expect(slider).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const mobileTitle=await page.getByRole('heading',{name:'改编大纲'}).boundingBox();
  const mobileReplay=await replay.boundingBox();
  expect(Math.abs((mobileTitle!.y+mobileTitle!.height/2)-(mobileReplay!.y+mobileReplay!.height/2))).toBeLessThan(3);
  await slider.focus();await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuenow',await slider.getAttribute('aria-valuemax')||'');
  await live.click();
  await expect(live).toBeDisabled();
  await expect(slider).toHaveAttribute('aria-valuenow',await slider.getAttribute('aria-valuemax')||'');
  await slider.focus();await page.keyboard.press('Home');
  await expect(live).toBeEnabled();
});
test('没有可回放时间范围时不显示回放控件',async({page})=>{
  await open(page,state('idea','brief',{hook:'故事'}));
  await expect(page.locator('.studio-replay')).toHaveCount(0);
});
test('需求阶段提供多份项目原文链接并标记不可用文件',async({page})=>{
  const fixture=state('idea','brief',{hook:'故事'});
  Object.assign(fixture.stages[0],{source_files:[
    {name:'故事.txt',path:'artifacts/sources/故事.txt',available:true},
    {name:'故事.docx',path:'artifacts/sources/故事.docx',available:true},
    {name:'故事.pdf',path:'artifacts/sources/故事.pdf',available:true},
    {name:'遗失.txt',available:false},
    {name:'越界.txt',path:'../秘密.txt',available:true},
  ]});
  await open(page,fixture);
  await expect(page.getByRole('heading',{name:'故事原文'})).toBeVisible();
  const link=page.getByRole('link',{name:/故事.txt/});
  await expect(link).toHaveAttribute('href','/media/fixture/artifacts/sources/%E6%95%85%E4%BA%8B.txt');
  await expect(page.getByRole('link',{name:/故事.docx/})).toBeVisible();
  await expect(page.getByRole('link',{name:/故事.pdf/})).toBeVisible();
  await expect(page.getByRole('link',{name:/遗失.txt|越界.txt/})).toHaveCount(0);
  await expect(page.getByText('文件不可用',{exact:true})).toHaveCount(2);
});
test('没有原文记录时明确显示暂无原文',async({page})=>{
  await open(page,state('idea','brief',{hook:'故事'}));
  await expect(page.getByText('暂无原文',{exact:true})).toBeVisible();
});
const cases = [
  ['idea','brief',{hook:'创意钩子',metadata:{short_drama:{total_episodes:3,minutes_per_episode:1}}},'创意钩子'],
  ['adaptation','short_drama_outline',{adaptation:{keep:['忠于原著']},episodes:[{ep:1,synopsis:'第一集故事'}]},'第一集故事'],
  ['art','short_drama_art',{scenes:[{id:'S01',name:'值班室'}],props:[{id:'P01',name:'电话'}]},'值班室'],
  ['drama_script','short_drama_script',{episodes:[{ep:1,scenes:[{heading:'夜班走廊',flow:[{type:'action',text:'门慢慢打开'}]}]}]},'门慢慢打开'],
  ['proposal','proposal_packet',{production_plan:{render_runtime:'hyperframes'},concept_options:[{id:'a',title:'悬疑方案'}]},'悬疑方案'],
  ['reference_assets','short_drama_reference_assets',{scene_images:[{scene_id:'S01',path:'assets/images/a.png',status:'planned'}]},'assets/images/a.png'],
  ['storyboard','short_drama_storyboard',{episodes:[{ep:1,segments:[{id:'E01-01',cuts:[{id:'C01',description:'主角看向大门'}]}]}]},'主角看向大门'],
  ['assets','asset_manifest',{assets:[{id:'shot-1',type:'video',path:'assets/video/shot.mp4'}]},'shot-1'],
  ['drama_edit','short_drama_edit_decisions',{episodes:[{episode_id:'E01',shot_outputs:[{shot_id:'shot-1'}]}]},'shot-1'],
  ['drama_compose','short_drama_render_report',{episodes:[{episode_id:'E01',master_output:'renders/E01.mp4'}]},'renders/E01.mp4'],
] as const;
for (const [stage,name,data,expected] of cases) test(`短剧阶段 ${stage} 使用原生报告`,async({page})=>{
  await open(page,state(stage,name,data));
  await expect(page.getByText(expected,{exact:false}).first()).toBeVisible();
  await expect(page.getByText('完整需求信息',{exact:true})).toHaveCount(0);
  await expect(page.locator('.report-data')).toHaveCount(0);
  await expect(page.getByText('查看完整数据',{exact:true})).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.getByRole('link',{name:/打开报告/})).toHaveCount(0);
});
test('长列表的末项可审阅',async({page})=>{
  await open(page,state('adaptation','short_drama_outline',{episodes:Array.from({length:8},(_,i)=>({ep:i+1,synopsis:`故事内容 ${i+1}`}))}));
  await expect(page.getByText('故事内容 8',{exact:true})).toBeVisible();
});
test('待审参考图明确标记批准状态',async({page})=>{
  await open(page,state('reference_assets','short_drama_reference_assets',{scene_images:[{path:'assets/a.png',status:'planned',approved:false}]}));
  await expect(page.getByText('待生成',{exact:true})).toBeVisible();
  await expect(page.getByText('未批准',{exact:true})).toBeVisible();
});

const viewRoles = ['portrait_front', 'portrait_side', 'full_body_front_headless', 'full_body_side_headless', 'full_body_back_headed'];
const anchorDir = 'assets/images/characters/C01/v1';
const digest = 'a'.repeat(64);
const imageProvenance = {
  source_prompt: 'Full-body reference in a canvas coat', source_prompt_sha256: digest,
  visual_style_sha256: digest, summary: '帆布外套，全身正面', version: 1,
  source_tool: 'image_selector', provider: 'fixture-provider', model: 'fixture-model',
};
const earlyPack = {
  character_id: 'C01', status: 'planned', approved: false,
  source_tool: imageProvenance.source_tool, model: imageProvenance.model,
  source_character_sha256: digest, visual_style_sha256: digest,
  anchor_status: 'generated', anchor_path: `${anchorDir}/anchor.png`, anchor_sha256: digest,
  ...Object.fromEntries(Object.entries(imageProvenance).map(([key,value]) => [`anchor_${key}`, value])),
  views: [],
};
const referenceInventory = {
  version: '1.0', scene_images: [],
  metadata: { character_reference_style: { label: '低饱和写实', palette: { shadows: '冷灰阴影' } } },
};

test('人物设定展示本阶段的待审锚点图、视觉风格和生成来源', async ({page}) => {
  const fixture = state('characters', 'short_drama_reference_assets', {
    ...referenceInventory, character_references: [earlyPack],
  });
  fixture.stages[0].produces.unshift('short_drama_characters');
  fixture.stages[0].artifacts.short_drama_characters = { characters: [] };
  fixture.artifacts.short_drama_reference_assets = { ...referenceInventory, character_references: [] };
  await open(page, fixture);

  const report = page.locator('[data-artifact="short_drama_reference_assets"]');
  const anchor = report.getByRole('img', {name:'锚点图'});
  await expect(anchor).toHaveAttribute('src', '/media/fixture/assets/images/characters/C01/v1/anchor.png?character_id=C01');
  await anchor.scrollIntoViewIfNeeded();
  await expect.poll(() => anchor.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(report.getByText('锚点：待审', {exact:true})).toBeVisible();
  await expect(report.getByText('参考图组：待生成', {exact:true})).toBeVisible();
  await expect(report.getByRole('img')).toHaveCount(1);
  await expect(report.getByText('低饱和写实', {exact:true})).toBeVisible();
  await expect(report.getByText('冷灰阴影', {exact:true})).toBeVisible();
  await expect(report.getByText(/fixture-provider.*fixture-model/)).toBeVisible();
  await expect(report.getByRole('button', {name:/批准|生成/})).toHaveCount(0);
});

test('人物档案保留简洁人物清单并展示分区详情', async ({page}) => {
  await page.setViewportSize({width:1400,height:900});
  const cast={summary:'江边旧事',characters:[
    {id:'C01',name:'林夏',importance:'protagonist',aliases:['阿夏'],oneLiner:'守护旧船的摆渡人',persona:{gender:'女',ageRange:'三十岁',identity:'摆渡人',personality:['坚韧','谨慎'],appearance:'短发',temperament:'沉着',motivation:'守住渡口',arc:'学会信任',evidence:['河面有雾'],relationships:[{name:'顾舟',relation:'同行'}],customField:'特殊标记'},image:{tags:['river'],prompt:'image prompt'},voice:{timbre:'低沉',prompt:'voice prompt'}},
    {id:'C02',name:'顾舟',importance:'major',oneLiner:'寻找旧船',persona:{identity:'旅客'}}
  ]};
  await open(page,state('characters','short_drama_characters',cast));
  const workbench=page.locator('.characters');
  const roster=workbench.getByRole('button',{name:'林夏',exact:true});
  await expect(roster).toHaveText('林夏');
  await expect(roster).toHaveAttribute('aria-pressed','true');
  await expect(roster.locator('.character-star')).toBeVisible();
  await expect(workbench.locator('.character-layout > aside')).not.toContainText('守护旧船的摆渡人');
  expect((await workbench.locator('.character-layout > aside').boundingBox())!.width).toBe(210);
  const detail=workbench.locator('.character-detail');
  await expect(detail.getByText('外貌',{exact:true})).toBeVisible();
  await expect(detail.getByText('河面有雾',{exact:true})).toBeVisible();
  await expect(detail.getByText('特殊标记',{exact:true})).toBeVisible();
  await expect(detail.getByText('顾舟：同行',{exact:true})).toBeVisible();
  await expect(detail.getByRole('list',{name:'性格'}).getByRole('listitem')).toHaveText(['坚韧','谨慎']);
  await expect(detail.getByText('低沉',{exact:true})).toBeVisible();
  await expect(detail.getByText('river',{exact:true})).toBeVisible();
  await expect(detail.getByText('图像提示词',{exact:true})).toBeVisible();
  await expect(detail.getByText('声音提示词',{exact:true})).toBeVisible();
  await workbench.getByRole('button',{name:'顾舟',exact:true}).click();
  await expect(detail.getByRole('heading',{name:'顾舟'})).toBeVisible();
  await workbench.getByRole('textbox',{name:'搜索角色'}).fill('坚韧');
  await expect(workbench.getByRole('button',{name:'林夏',exact:true})).toBeVisible();
});

test('人物性格为旧版文本时显示为单个标签', async ({page}) => {
  await open(page,state('characters','short_drama_characters',{characters:[{id:'C01',name:'旧角色',persona:{personality:'沉稳'}}]}));
  await expect(page.locator('.character-detail').getByRole('list',{name:'性格'}).getByRole('listitem')).toHaveText(['沉稳']);
});

test('人物声音内容按照 HTML 报告字段顺序和名称展示', async ({page}) => {
  const voice={referenceHint:'清晰但不夸张',emotion:'内敛、警觉',accent:'普通话（推断）',pace:'平稳偏慢',pitch:'中低',timbre:'清透偏低（推断）',customVoice:'额外说明',prompt:'Voice prompt'};
  await open(page,state('characters','short_drama_characters',{characters:[{id:'C01',name:'角色',voice}]}));
  const card=page.locator('.character-info-card').filter({has:page.getByRole('heading',{name:'声音',exact:true})});
  await expect(card.locator('dt')).toHaveText(['音色','音高','语速','口音','情绪','类比','customVoice']);
  await expect(card.locator('dd')).toHaveText(['清透偏低（推断）','中低','平稳偏慢','普通话（推断）','内敛、警觉','清晰但不夸张','额外说明']);
  await expect(card).not.toContainText('Voice prompt');
});

test('多造型人物显示身材、服装和各版本的真实审核状态', async ({page}) => {
  const desc=(text:string,source:string)=>({text,source,evidence:['原文证据']});
  const outfit=(outfit_id:string,label:string,approval:string)=>({outfit_id,label,top:'上装',bottom:'下装',details:[],context:'剧情场景',source:'inferred',evidence:['原文证据'],revision:1,approval});
  const fixture=state('characters','short_drama_characters',{characters:[{id:'C01',name:'林夏',visual_identity:{face:desc('圆脸','stated'),build:desc('瘦高体态','inferred'),hair:desc('短发','stated'),parameters:{},revision:1,approval:'approved'},outfits:[outfit('daily','日常装','approved'),outfit('formal','礼服','pending')]}]});
  fixture.stages[0].artifacts.short_drama_reference_assets={character_references:[{character_id:'C01',identity_baseline:{status:'planned',path:'assets/images/characters/C01/v1/planned.png'},outfits:[
    {outfit_id:'daily',variants:[{...earlyPack,variant_id:'base',version:1,purpose:'常态'}]},
    {outfit_id:'formal',variants:[{variant_id:'base',version:1,purpose:'常态',status:'planned',approved:false,anchor_status:'planned',anchor_path:'assets/images/characters/C01/v1/planned.png'}]},
  ]}]};
  await open(page,fixture);
  const detail=page.locator('.character-detail');
  await expect(detail.getByText('瘦高体态',{exact:true})).toBeVisible();
  await expect(detail.getByText('推断',{exact:true}).first()).toBeVisible();
  await expect(detail.getByText('日常装',{exact:false}).first()).toBeVisible();
  await expect(detail.getByText('礼服',{exact:false}).first()).toBeVisible();
  await expect(detail.getByText('待确认',{exact:false}).first()).toBeVisible();
  await expect(detail.getByText('锚点：待审',{exact:true})).toBeVisible();
  await expect(detail.locator('img[src*="planned.png"]')).toHaveCount(0);
  await expect(detail.getByRole('button',{name:/编辑|生成|批准/})).toHaveCount(0);
});

test('多服装参考图通过缩略图标签切换', async ({page}) => {
  const fixture=state('characters','short_drama_characters',{characters:[{id:'C01',name:'林夏',outfits:[{outfit_id:'daily',label:'日常装'},{outfit_id:'formal',label:'礼服'}]}]});
  fixture.stages[0].artifacts.short_drama_reference_assets={character_references:[{character_id:'C01',identity_baseline:{status:'planned'},outfits:[
    {outfit_id:'daily',variants:[{...earlyPack,variant_id:'base',version:1}]},
    {outfit_id:'formal',variants:[{variant_id:'base',version:1,status:'planned',anchor_status:'planned',anchor_path:`${anchorDir}/planned.png`}]},
  ]}]};
  await open(page,fixture);
  const detail=page.locator('.character-detail');
  const tabs=detail.getByRole('tablist',{name:'林夏服装造型'});
  const daily=tabs.getByRole('tab',{name:/日常装/});
  const formal=tabs.getByRole('tab',{name:/礼服/});
  await expect(daily).toHaveAttribute('aria-selected','true');
  await expect(daily.locator('img')).toHaveAttribute('src',/anchor\.png/);
  await expect(formal.locator('img')).toHaveCount(0);
  await expect(detail.getByRole('heading',{name:'日常装 · 基础造型 v1'})).toBeVisible();
  await daily.focus();
  await page.keyboard.press('ArrowRight');
  await expect(formal).toHaveAttribute('aria-selected','true');
  await expect(formal).toBeFocused();
  await expect(detail.getByRole('heading',{name:'礼服 · 基础造型 v1'})).toBeVisible();
  await expect(detail.getByRole('heading',{name:'日常装 · 基础造型 v1'})).toHaveCount(0);
  await daily.click();
  await expect(daily).toHaveAttribute('aria-selected','true');
  await page.setViewportSize({width:375,height:812});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('分镜展示每个角色实际绑定的造型版本', async ({page}) => {
  const board={episodes:[{ep:1,segments:[{id:'E01-01',cuts:[{seconds:3,frame:'走进房间',character_outfits:[{character_id:'C01',outfit_id:'daily',variant_id:'base',version:1},{character_id:'C02',outfit_id:'special',variant_id:'rain',version:2}]}]}]}]};
  const fixture=state('storyboard','short_drama_storyboard',board);
  fixture.artifacts.short_drama_characters={characters:[{id:'C01',name:'林夏',outfits:[{outfit_id:'daily',label:'日常装'}]},{id:'C02',name:'顾舟',outfits:[{outfit_id:'special',label:'夜行装'}]}]};
  await open(page,fixture);
  const shot=page.locator('.shot-card').first();
  await expect(shot).toContainText('林夏 · 日常装 · 基础 v1');
  await expect(shot).toContainText('顾舟 · 夜行装 · rain v2');
});

test('造型包绑定旧身份基准时显示过期并拒绝跨角色图片', async ({page}) => {
  const oldDigest='b'.repeat(64);
  const fixture=state('reference_assets','short_drama_reference_assets',{scene_images:[],character_references:[{
    character_id:'C01',identity_baseline:{status:'approved',path:`${anchorDir}/identity.png`,sha256:digest},
    outfits:[{outfit_id:'daily',variants:[{...earlyPack,status:'approved',approved:true,variant_id:'base',version:1,anchor_status:'approved',identity_baseline_sha256:oldDigest,anchor_path:'assets/images/characters/C02/v1/anchor.png'}]}]
  }]});
  fixture.artifacts.short_drama_characters={characters:[{id:'C01',name:'林夏',outfits:[{outfit_id:'daily',label:'日常装'}]}]};
  await open(page,fixture);
  const card=page.locator('.reference-card').filter({has:page.getByText('日常装 · 基础造型 v1',{exact:true})});
  await expect(card.getByText('参考图组：已过期',{exact:true})).toBeVisible();
  await expect(card.locator('img[src*="characters/C02"]')).toHaveCount(0);
});

test('身材或服装修改后旧造型包显示过期', async ({page}) => {
  const canonical=(value:any):string=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'?`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`:JSON.stringify(value);
  const hash=(value:any)=>createHash('sha256').update(canonical(value)).digest('hex');
  const style={label:'写实'};
  const desc=(text:string)=>({text,source:'stated',evidence:[]});
  const identity={face:desc('圆脸'),build:desc('瘦高'),hair:desc('短发'),parameters:{},approval:'approved',revision:1};
  const outfit={outfit_id:'daily',label:'日常装',top:'棉衣',bottom:'长裤',details:[],approval:'approved'};
  const identityHash=hash({face:'圆脸',build:'瘦高',hair:'短发',parameters:{}});
  const outfitHash=hash({top:'棉衣',bottom:'长裤',details:[],overrides:{}});
  const variant={...earlyPack,variant_id:'base',version:1,status:'approved',approved:true,anchor_status:'approved',identity_sha256:identityHash,outfit_sha256:outfitHash,variant_sha256:hash({}),identity_baseline_sha256:digest,visual_style_sha256:hash(style)};
  const cast={characters:[{id:'C01',name:'林夏',visual_identity:{...identity,build:desc('高大')},outfits:[outfit]}]};
  const fixture=state('characters','short_drama_characters',cast);
  fixture.stages[0].artifacts.short_drama_reference_assets={metadata:{character_reference_style:style},character_references:[{character_id:'C01',identity_baseline:{status:'approved',sha256:digest,identity_sha256:identityHash,visual_style_sha256:hash(style)},outfits:[{outfit_id:'daily',variants:[variant]}]}]};
  await open(page,fixture);
  await expect(page.locator('.character-detail').getByText('参考图组：已过期',{exact:true})).toBeVisible();
  await expect(page.locator('.character-detail .reference-card').filter({has:page.getByText('林夏 · 身份基准',{exact:true})}).getByText('已过期',{exact:true})).toBeVisible();
  cast.characters[0].visual_identity.build=desc('瘦高');
  cast.characters[0].outfits[0].top='雨衣';
  await page.unroute('**/api/project/fixture/state');
  await open(page,fixture);
  await expect(page.locator('.character-detail').getByText('参考图组：已过期',{exact:true})).toBeVisible();
});

test('人物档案参考布局支持移动端和缺少资料的角色', async ({page}) => {
  await page.setViewportSize({width:375,height:812});
  await open(page,state('characters','short_drama_characters',{characters:[{id:'C01',name:'无图角色',importance:'other',oneLiner:'从很远地方到来的旅客，为了寻找过去的线索而继续前行',persona:{gender:'女',ageRange:'二十多岁，后来随着剧情经过多年后逐渐变老',personality:['坚韧','谨慎','好奇'],customField:'跨地域的补充设定'}}]}));
  const workbench=page.locator('.characters');
  await expect(workbench.getByRole('button',{name:'无图角色',exact:true})).toBeVisible();
  await expect(workbench.getByText('尚未出图',{exact:true})).toBeVisible();
  await expect(workbench.getByText('跨地域的补充设定',{exact:true})).toBeVisible();
  const row=workbench.getByRole('button',{name:'无图角色',exact:true});
  expect(await row.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('人物档案参考布局保留旧版原文和自定义图像提示词', async ({page}) => {
  await open(page,state('characters','short_drama_characters',{characters:[{id:'C01',name:'旧角色',persona:{evidence:'旧版原文依据'},image:{customPrompt:'自定义提示词内容'}}]}));
  const detail=page.locator('.character-detail');
  await expect(detail.getByText('旧版原文依据',{exact:true})).toBeVisible();
  await detail.getByText('customPrompt',{exact:true}).click();
  await expect(detail.getByText('自定义提示词内容',{exact:true})).toBeVisible();
  await expect(detail.getByRole('button',{name:'复制',exact:true})).toBeVisible();
});

test('角色工作台随选择展示本阶段对应角色的锚点和审核状态', async ({page}) => {
  const sheet = 'artifacts/images/lin-sheet.png';
  const cast = {characters: [
    {id:'C01', name:'林夏', sheetImage:sheet}, {id:'C02', name:'顾舟'},
    {id:'C03', name:'李安', sheetImage:''}, {id:'C04', name:'季宁', sheetImage:sheet},
  ]};
  const fixture = state('characters', 'short_drama_characters', cast);
  const secondAnchor = 'assets/images/characters/C02/v2/anchor.png';
  fixture.stages[0].produces.push('short_drama_reference_assets');
  fixture.stages[0].artifacts.short_drama_reference_assets = {
    ...referenceInventory, character_references: [
      {...earlyPack, character_id:'C02', anchor_status:'approved', anchor_path:secondAnchor},
      {character_id:'C03', anchor_status:'planned', views:[]},
      {character_id:'C04', anchor_status:'planned', views:[]},
      earlyPack,
    ],
  };
  fixture.artifacts.short_drama_reference_assets = {...referenceInventory, character_references:[]};
  await open(page, fixture);
  const workbench = page.locator('.characters');
  const oldSheet = workbench.getByRole('img', {name:'林夏 角色设定图'});
  await expect(oldSheet).toBeVisible();
  await expect(oldSheet).toHaveAttribute('src', '/media/fixture/' + sheet);
  await expect(workbench.getByRole('link', {name:'林夏 角色设定图'})).toHaveAttribute('href', '/media/fixture/' + sheet);
  await expect(workbench.getByRole('button', {name:'复制图片'})).toBeVisible();
  await expect(workbench.getByRole('img', {name:'林夏锚点图'})).toHaveAttribute('src', '/media/fixture/' + earlyPack.anchor_path + '?character_id=C01');
  await expect(workbench.getByText('锚点：待审', {exact:true})).toBeVisible();
  await expect(workbench.getByText('尚未出图', {exact:true})).toHaveCount(0);
  await workbench.getByRole('button', {name:'顾舟'}).click();
  await expect(workbench.getByRole('img')).toHaveAttribute('src', '/media/fixture/' + secondAnchor + '?character_id=C02');
  await expect(workbench.getByText('尚未出图', {exact:true})).toHaveCount(0);
  await expect(workbench.getByText('锚点：已批准', {exact:true})).toBeVisible();
  await expect(workbench.getByText('锚点：待审', {exact:true})).toHaveCount(0);
  await workbench.getByRole('button', {name:'李安'}).click();
  await expect(workbench.getByRole('img')).toHaveCount(0);
  await expect(workbench.getByText('尚未出图', {exact:true})).toBeVisible();
  await workbench.getByRole('button', {name:'季宁'}).click();
  await expect(workbench.getByRole('img', {name:'季宁 角色设定图'})).toBeVisible();
  await expect(workbench.getByRole('button', {name:'复制图片'})).toBeVisible();
  await expect(workbench.getByText('尚未出图', {exact:true})).toHaveCount(0);
});

test('待审锚点格式不支持预览时，角色工作台仍显示待审', async ({page}) => {
  const fixture = state('characters', 'short_drama_characters', {
    characters: [{id:'C01', name:'林夏'}],
  });
  fixture.stages[0].artifacts.short_drama_reference_assets = {
    ...referenceInventory, character_references:[{...earlyPack, anchor_path:anchorDir+'/anchor.avif'}],
  };
  await open(page, fixture);

  const workbench = page.locator('.characters');
  await expect(workbench.getByText('锚点：待审', {exact:true})).toBeVisible();
  await expect(workbench.getByText('尚未出图', {exact:true})).toHaveCount(0);
  await expect(workbench.getByText('此格式不支持图片预览', {exact:true})).toBeVisible();
  await expect(workbench.getByRole('img')).toHaveCount(0);
});

test('角色没有设定图和参考图记录时显示尚未出图', async ({page}) => {
  await open(page, state('characters', 'short_drama_characters', {
    characters: [{id:'C01', name:'林夏'}],
  }));
  const workbench = page.locator('.characters');
  await expect(workbench.getByText('尚未出图', {exact:true})).toBeVisible();
});

test('角色预览和展开详情只加载本角色目录内无点路径段的新版图像', async ({page}) => {
  const wrongPaths = [
    'assets/images/characters/C02/other-anchor.png',
    anchorDir + '/./dot-view.png',
    anchorDir + '/../v1/parent-view.png',
    'assets/images/other-view.png',
  ];
  const inventory = {
    ...referenceInventory,
    character_references: [{
      character_id:'C01', anchor_path:wrongPaths[0],
      views:wrongPaths.slice(1).map((path,i)=>({role:viewRoles[i], path, source_anchor_sha256:digest})),
    }],
  };
  const requests:string[] = [];
  page.on('request', request=>{if (/\/(?:media|thumb)\/fixture\//.test(request.url())) requests.push(request.url());});
  await open(page, state('reference_assets', 'short_drama_reference_assets', inventory));
  const card = page.locator('.reference-card');
  await expect(card).toBeVisible();
  await expect(card.locator('img')).toHaveCount(0);
  await card.getByText('查看参考细节').click();
  for (const path of wrongPaths) await expect(card.getByText(path,{exact:true})).toBeVisible();
  await expect(card.locator('img')).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('角色预览和展开详情规范化 Windows 图片路径并保留旧版项目路径', async ({page}) => {
  const viewPath = anchorDir + '/view.png';
  const legacyPath = 'assets/images/legacy-view.png';
  const windows = (path:string)=>path.replaceAll('/', '\\');
  const inventory = {
    ...referenceInventory,
    character_references: [
      {...earlyPack, anchor_path:windows(earlyPack.anchor_path),
        views:[{role:viewRoles[0], path:windows(viewPath), source_anchor_sha256:digest}]},
      {character_id:'C02', views:[{role:viewRoles[0], path:legacyPath}]},
    ],
  };
  await open(page, state('reference_assets', 'short_drama_reference_assets', inventory));
  const early = page.locator('.reference-card').filter({has:page.getByRole('heading',{name:'C01'})});
  const legacy = page.locator('.reference-card').filter({has:page.getByRole('heading',{name:'C02'})});
  for (const path of [earlyPack.anchor_path, viewPath]) {
    await expect(early.locator(`img[src="/media/fixture/${path}?character_id=C01"]`)).toHaveCount(1);
  }
  await early.getByText('查看参考细节').click();
  for (const path of [earlyPack.anchor_path, viewPath]) {
    await expect(early.locator('details').locator(`img[src="/media/fixture/${path}?character_id=C01"]`)).toBeVisible();
  }
  await expect(legacy.locator('img')).toHaveAttribute('src','/media/fixture/'+legacyPath);
});

test('角色媒体被拒绝后，预览和参考细节都提示加载失败', async ({page}) => {
  await open(page, state('reference_assets', 'short_drama_reference_assets', {
    ...referenceInventory, character_references:[{...earlyPack, anchor_path:anchorDir+'/unavailable-anchor.png'}],
  }));
  const card = page.locator('.reference-card');
  const error = card.getByText('素材无法加载，请检查项目文件。', {exact:true});
  await card.scrollIntoViewIfNeeded();
  await expect(error).toBeVisible();
  await card.getByText('查看参考细节').click();
  await card.locator('details').scrollIntoViewIfNeeded();
  await expect(error).toHaveCount(2);
  await expect(card.locator('img')).toHaveCount(0);
});

test('参考素材区分批准的完整图组与过期锚点', async ({page}) => {
  const approvedPack = {
    ...earlyPack, anchor_status: 'approved', status: 'approved', approved: true,
    views: viewRoles.map(role => ({ role, path: `${anchorDir}/${role}.png`, sha256: digest, source_anchor_sha256: digest, ...imageProvenance })),
  };
  const stalePack = {
    ...approvedPack, character_id: 'C02', anchor_path: anchorDir.replace('C01','C02') + '/anchor.png',
    anchor_stale: true, anchor_stale_reason: '人物设定已更新',
    views: approvedPack.views.map(view => ({ ...view, path: view.path.replace('C01','C02') })),
  };
  await open(page, state('reference_assets', 'short_drama_reference_assets', {
    ...referenceInventory, character_references: [approvedPack, stalePack],
  }));

  const cards = page.locator('[data-artifact="short_drama_reference_assets"] .reference-card');
  const approved = cards.filter({has:page.getByRole('heading',{name:'C01'})});
  await expect(approved.getByText('锚点：已批准', {exact:true})).toBeVisible();
  await expect(approved.getByText('参考图组：已批准', {exact:true})).toBeVisible();
  for (const role of viewRoles) {
    await expect(approved.getByText(role, {exact:true})).toBeVisible();
    await expect(approved.getByRole('img', {name:role, exact:true})).toBeVisible();
  }
  const stale = cards.filter({has:page.getByRole('heading',{name:'C02'})});
  await expect(stale.getByText('锚点：已过期', {exact:true})).toBeVisible();
  await expect(stale.getByText('人物设定已更新', {exact:true})).toBeVisible();
  await expect(stale.getByText('参考图组：已过期', {exact:true})).toBeVisible();
});

test('绑定旧锚点的视图及图组显示为过期', async ({page}) => {
  const previousAnchorDigest = 'b'.repeat(64);
  const approvedPack = {
    ...earlyPack, anchor_status:'approved', status:'approved', approved:true,
    views:viewRoles.map(role => ({
      ...imageProvenance, role, path:`${anchorDir}/${role}.png`, sha256:digest,
      source_anchor_sha256:previousAnchorDigest,
    })),
  };
  await open(page, state('reference_assets', 'short_drama_reference_assets', {
    ...referenceInventory, character_references:[approvedPack],
  }));

  const card = page.locator('[data-artifact="short_drama_reference_assets"] .reference-card');
  await expect(card.getByText('锚点：已批准', {exact:true})).toBeVisible();
  await expect(card.getByText('参考图组：已过期', {exact:true})).toBeVisible();
  for (const role of viewRoles) {
    const view = card.locator('.reference-views > div').filter({has:page.getByText(role, {exact:true})});
    await expect(view.getByText('已过期', {exact:true})).toBeVisible();
  }
});

test('五视图图组仅将绑定旧锚点的视图标为过期', async ({page}) => {
  const staleRole = 'portrait_side';
  const approvedPack = {
    ...earlyPack, anchor_status:'approved', status:'approved', approved:true,
    views:viewRoles.map(role => ({
      ...imageProvenance, role, path:`${anchorDir}/${role}.png`, sha256:digest,
      source_anchor_sha256:role===staleRole ? 'b'.repeat(64) : digest,
    })),
  };
  await open(page, state('reference_assets', 'short_drama_reference_assets', {
    ...referenceInventory, character_references:[approvedPack],
  }));

  const card = page.locator('[data-artifact="short_drama_reference_assets"] .reference-card');
  await expect(card.getByText('锚点：已批准', {exact:true})).toBeVisible();
  await expect(card.getByText('参考图组：已过期', {exact:true})).toBeVisible();
  const views = card.locator('.reference-views');
  const staleView = views.locator(':scope > div').filter({has:page.getByText(staleRole, {exact:true})});
  await expect(staleView.getByText('已过期', {exact:true})).toBeVisible();
  await expect(views.getByText('已过期', {exact:true})).toHaveCount(1);
  for (const role of viewRoles) {
    await expect(views.getByRole('img', {name:role, exact:true})).toBeVisible();
  }
});

test('参考素材不为越界或外部图片路径创建预览', async ({page}) => {
  const unsafeRequests: string[] = [];
  page.on('request', request => {
    if (/(?:escaped-anchor|external-view|absolute-view)\.png$/.test(request.url())) unsafeRequests.push(request.url());
  });
  await page.route('https://example.invalid/**', route => route.abort());
  await page.route('**/outside/*.png', route => route.abort());
  await open(page, state('characters', 'short_drama_reference_assets', {
    ...referenceInventory,
    character_references: [{
      ...earlyPack, anchor_status: 'approved', anchor_path: '../../outside/escaped-anchor.png',
      views: [
        {role:'portrait_front', path:'https://example.invalid/external-view.png', sha256:digest, ...imageProvenance},
        {role:'portrait_side', path:'C:\\outside\\absolute-view.png', sha256:digest, ...imageProvenance},
      ],
    }],
  }));

  const report = page.locator('[data-artifact="short_drama_reference_assets"]');
  await expect(report.getByText('暂无可用锚点图', {exact:true})).toBeVisible();
  const views = report.locator('.reference-views > div');
  for (const role of ['portrait_front', 'portrait_side']) {
    const view = views.filter({hasText:role});
    await expect(view.getByText('图片路径不在项目内', {exact:true})).toBeVisible();
    await view.scrollIntoViewIfNeeded();
  }
  await expect(report.locator('img')).toHaveCount(0);
  await report.getByText('查看参考细节', {exact:true}).click();
  await expect(report.getByText('../../outside/escaped-anchor.png', {exact:true})).toBeVisible();
  await expect(report.locator('img')).toHaveCount(0);
  expect(unsafeRequests).toEqual([]);
});

test('派生视图显示不支持的格式、缺失路径和加载失败原因', async ({page}) => {
  await open(page, state('reference_assets', 'short_drama_reference_assets', {
    ...referenceInventory,
    character_references: [{
      ...earlyPack, anchor_status: 'approved',
      views: [
        {role:'portrait_front', path:`${anchorDir}/portrait.psd`, sha256:digest, ...imageProvenance},
        {role:'portrait_side', path:`${anchorDir}/missing-view.png`, sha256:digest, ...imageProvenance},
        {role:'full_body_front_headless', sha256:digest, ...imageProvenance},
      ],
    }],
  }));

  const views = page.locator('[data-artifact="short_drama_reference_assets"] .reference-views > div');
  const unsupported = views.filter({has:page.getByText('portrait_front', {exact:true})});
  const missing = views.filter({has:page.getByText('portrait_side', {exact:true})});
  const unrecorded = views.filter({has:page.getByText('full_body_front_headless', {exact:true})});
  await expect(unsupported.getByText('此格式不支持图片预览', {exact:true})).toBeVisible();
  await expect(unrecorded.getByText('缺少图片路径', {exact:true})).toBeVisible();
  await missing.scrollIntoViewIfNeeded();
  await expect(missing.getByText('素材无法加载，请检查项目文件。', {exact:true})).toBeVisible();
  await expect(views.locator('img')).toHaveCount(0);
});

test('其他流程仍保留原有报告',async({page})=>{
  await open(page,state('idea','brief',{hook:'原流程'},'cinematic'));
  await expect(page.locator('iframe')).toHaveCount(1);
});
test('场景概览的出现集数与集数总计清晰区分',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  example.episodes=[example.episodes[5],...example.episodes.slice(0,5),example.episodes[5]];
  await open(page,state('adaptation','short_drama_outline',example));
  const cards=page.locator('.outline-scene-card');
  await expect(cards.filter({has:page.getByRole('heading',{name:'渡船船舱'})})).toContainText('出现集数：1 · 2 · 3 · 4 · 5 · 6（共 6 集）');
  await expect(cards.filter({has:page.getByRole('heading',{name:'渡口栈桥'})})).toContainText('出现集数：1 · 6（共 2 集）');
  await expect(cards.filter({has:page.getByRole('heading',{name:'对岸芦苇滩'})})).toContainText('出现集数：5（共 1 集）');
});
test('生成风险明确按分集标注计数，并可按大模型类别和集数筛选明细',async({page})=>{
  const data={source:'风险示例',params:{episodes:3},episodes:[
    {ep:1,warnings:['手部特写','账页数字难以辨认']},
    {ep:2,warnings:['手部特写','纸条字迹需要清晰']},
    {ep:3,warnings:['未知风险']},
  ],semantic_review:{method:'llm',model:'test-model',risk_categories:{method:'llm',model:'test-model',source:JSON.stringify(['手部特写','账页数字难以辨认','纸条字迹需要清晰','未知风险']),groups:[
    {name:'文字准确性',warnings:['账页数字难以辨认','纸条字迹需要清晰']},
    {name:'动作细节',warnings:['手部特写']},
  ]}}};
  await open(page,state('adaptation','short_drama_outline',data));
  const card=page.locator('.outline-kpi').filter({hasText:'生成风险'});
  await expect(card).toContainText('5');
  await expect(card).toContainText('分集风险标注次数');
  await expect(card).not.toContainText('账页数字难以辨认');
  await card.getByRole('link',{name:'查看风险明细'}).click();
  const details=page.locator('#outline-risk-details');
  await expect(details).toHaveAttribute('open','');
  await expect(details).toContainText('同一风险在不同集分别计数');
  await details.getByLabel('风险类别').selectOption({label:'文字准确性'});
  await expect(details).toContainText('账页数字难以辨认');
  await expect(details).toContainText('纸条字迹需要清晰');
  await expect(details).not.toContainText('手部特写');
  await details.getByLabel('集数').selectOption('2');
  await expect(details).not.toContainText('账页数字难以辨认');
  await expect(details).toContainText('纸条字迹需要清晰');
  await details.getByLabel('风险类别').selectOption({label:'未分类'});
  await details.getByLabel('集数').selectOption('3');
  await expect(details).toContainText('未知风险');
});
test('风险分类缺失或来源过期时保留原文并标记未分类',async({page})=>{
  const data={source:'旧大纲',params:{episodes:1},episodes:[{ep:1,warnings:['修改后的风险']}],semantic_review:{risk_categories:{method:'llm',model:'test-model',source:JSON.stringify(['修改前的风险']),groups:[{name:'旧类别',warnings:['修改后的风险']}]}}};
  await open(page,state('adaptation','short_drama_outline',data));
  await page.locator('.outline-kpi').filter({hasText:'生成风险'}).getByRole('link',{name:'查看风险明细'}).click();
  const details=page.locator('#outline-risk-details');
  await expect(details.getByLabel('风险类别')).toHaveValue('');
  await expect(details.getByLabel('风险类别').getByRole('option',{name:'旧类别'})).toHaveCount(0);
  await expect(details.locator('tbody')).toContainText('未分类');
  await expect(details.locator('tbody')).toContainText('修改后的风险');
});
test('真实大纲展示分集钩子、人物场景矩阵和所有分集',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  await open(page,state('adaptation','short_drama_outline',example));
  await expect(page.getByRole('heading',{name:'每集调度矩阵',exact:true})).toBeVisible();
  await expect(page.getByText(example.episodes[0].hook,{exact:false}).first()).toBeVisible();
  await expect(page.getByText(example.episodes.at(-1).synopsis,{exact:true})).toBeVisible();
});
test('调度矩阵还原分色格、道具关联和一次性场景复用说明',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  await open(page,state('adaptation','short_drama_outline',example));
  const section=page.locator('section').filter({has:page.getByRole('heading',{name:'每集调度矩阵',exact:true})}).first();
  const prop=section.getByRole('row').filter({hasText:'旧皮箱'});
  await expect(prop).toContainText('B01、B04');
  await expect(prop.getByLabel(/第 1 集.*出场/)).toBeVisible();
  await expect(section.getByText(/对岸芦苇滩.*栈桥同一机位换背板/)).toBeVisible();
  await expect(section.locator('.outline-matrix-cell.is-used')).not.toHaveCount(0);
  await expect(section.locator('.outline-matrix-cell.is-scene.is-used')).not.toHaveCount(0);
  await expect(section.locator('.outline-matrix-cell.is-prop.is-used')).not.toHaveCount(0);
});
test('改编大纲保留原 HTML 报告的主要栏目与质量门',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  await open(page,state('adaptation','short_drama_outline',example));
  for(const heading of ['爽点节奏','场景概览','关键决策','每集调度矩阵','资产量折算','人物表','改编说明','质量门']) {
    await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  }
  await expect(page.getByRole('img',{name:'爽点节奏时间轴'})).toBeVisible();
  await expect(page.getByText(/质量门 12 \/ 14/)).toBeVisible();
  await expect(page.getByText('2 项待大模型语义评审',{exact:true})).toBeVisible();
});
test('爽点节奏还原原版时间轴与明细表切换',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  await open(page,state('adaptation','short_drama_outline',example));
  const section=page.locator('section').filter({has:page.getByRole('heading',{name:'爽点节奏',exact:true})}).first();
  const chart=section.getByRole('img',{name:'爽点节奏时间轴'});
  await expect(chart).toBeVisible();
  await expect(chart.locator('circle')).toHaveCount(4);
  await expect(chart.locator('circle.is-major')).toHaveCount(2);
  await expect(chart.getByText('皮箱谁都不许碰',{exact:true})).toBeVisible();
  await expect(chart.getByText('1 集空档')).toHaveCount(2);
  await expect(section.getByRole('tab',{name:'时间轴'})).toHaveAttribute('aria-selected','true');
  await section.getByRole('tab',{name:'明细表'}).click();
  await expect(chart).not.toBeVisible();
  await expect(section.getByRole('table')).toBeVisible();
  await expect(section.getByRole('table')).toContainText(example.beats[0].payoff);
  await section.getByRole('tab',{name:'时间轴'}).click();
  await expect(chart).toBeVisible();
  await section.getByRole('tab',{name:'时间轴'}).press('ArrowRight');
  await expect(section.getByRole('tab',{name:'明细表'})).toBeFocused();
  await expect(section.getByRole('table')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
});
test('长剧按每行二十集折行并突出超阈值空档',async({page})=>{
  const data={source:'长剧',params:{episodes:40,thresholds:{maxBeatGap:3}},beats:[{id:'B1',episode:1,type:'开场',setup:'起点'},{id:'B2',episode:8,type:'反转',setup:'转折'},{id:'B3',episode:40,type:'结局',setup:'结束'}],episodes:[]};
  await open(page,state('adaptation','short_drama_outline',data));
  const chart=page.getByRole('img',{name:'爽点节奏时间轴'});
  await expect(chart.locator('.rhythm-axis')).toHaveCount(2);
  await expect(chart.locator('.rhythm-gap.is-over-limit')).toContainText(['— 6 集空档 —']);
});
test('同集多个爽点均可辨认且不虚构集内时间间距',async({page})=>{
  const data={source:'同集',params:{episodes:2},beats:[{id:'B1',episode:1,type:'开场',setup:'起点'},{id:'B2',episode:1,type:'反转',setup:'转折'},{id:'B3',episode:2,type:'结尾',setup:'结束'}],episodes:[]};
  await open(page,state('adaptation','short_drama_outline',data));
  const section=page.locator('section').filter({has:page.getByRole('heading',{name:'爽点节奏',exact:true})}).first();
  const chart=section.getByRole('img',{name:'爽点节奏时间轴'});
  await expect(chart.locator('circle')).toHaveCount(3);
  await expect(chart.getByText('B1 · 开场')).toBeVisible();
  await expect(chart.getByText('B2 · 反转')).toBeVisible();
  await expect(section.getByText('按情节点顺序排列，间距不代表具体时间。')).toBeVisible();
});
test('制作方案的音乐对象不会导致白屏',async({page})=>{
  await open(page,state('proposal','proposal_packet',{concept_options:[],production_plan:{music_source:{source_type:'none'}},cost_estimate:{}}));
  await expect(page.getByText('none',{exact:true})).toBeVisible();
});
test('旧大纲缺少道具表时不误报引用缺失',async({page})=>{
  const old={source:'旧数据',params:{episodes:1},characters:[{id:'C01',tier:'lead'}],scenes:[{id:'S01',primary:true}],beats:[],episodes:[{ep:1,synopsis:'',hook:'',suspense:'',sceneIds:['S01'],characterIds:['C01'],propIds:['P01']}]};
  await open(page,state('adaptation','short_drama_outline',old));
  await expect(page.getByText(/不存在的道具 P01/)).toHaveCount(0);
});
test('改编大纲可以下载原始 outline JSON',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  await open(page,state('adaptation','short_drama_outline',example));
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'导出 JSON'}).click();
  const download=await downloadPromise;
  expect(download.suggestedFilename()).toBe('渡口-outline.json');
  const path=await download.path();
  const exported=JSON.parse(await readFile(path!,'utf8'));
  expect(exported).toEqual(example);
});
test('大纲展示已绑定的大模型评审，修改内容后重新等待评审',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  const reviewed={...example,semantic_review:{method:'llm',model:'test-double',source:semanticReviewSource(example),checks:{'risk-flag':{ok:true,detail:'模型评审测试'},'no-dialogue':{ok:true,detail:'模型评审测试'}}}};
  await open(page,state('adaptation','short_drama_outline',reviewed));
  await expect(page.getByText(/质量门 14 \/ 14/)).toBeVisible();
  const changed=structuredClone(reviewed);changed.episodes[0].hook='变更后的钩子';
  await page.unroute('**/api/project/fixture/state');await open(page,state('adaptation','short_drama_outline',changed));
  await expect(page.getByText(/质量门 12 \/ 14/)).toBeVisible();
});
test('素材阶段展示当前检查点绑定的批次计划，并提示不可用资料',async({page})=>{
  const data=state('assets','asset_manifest',{assets:[]}) as any;
  data.stages[0].review_artifacts={shot_batch_plan:{shots:[{id:'E01-C01'}],cost:3}};
  data.stages[0].unavailable_review_artifacts=['sample_shot'];
  await open(page,data);
  await expect(page.getByText('视频生成批次计划')).toBeVisible();
  await expect(page.getByText('E01-C01',{exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('sample_shot');
});

for (const [stage, artifactName, planName, sampleName, directory] of [
  ['characters','short_drama_characters','character_image_batch_plan','character_anchor_sample',anchorDir],
  ['reference_assets','short_drama_reference_assets','image_batch_plan','location_sheet_sample','assets/images/locations'],
] as const) test(`${planName} 只显示计划路径并保留实际样图预览`, async ({page}) => {
  const plannedPath = `${directory}/future-output.png`;
  const samplePath = `${directory}/generated-sample.png`;
  const fixture = state(stage, artifactName, stage==='characters' ? {characters:[]} : referenceInventory);
  if (stage==='characters') fixture.stages[0].artifacts.short_drama_reference_assets = {
    ...referenceInventory, character_references:[{...earlyPack, anchor_path:samplePath}],
  };
  Object.assign(fixture.stages[0], {review_artifacts:{
    [planName]:{items:[{output_path:plannedPath}]},
    [sampleName]:stage==='characters'
      ? {character_id:'C01', path:samplePath, sha256:digest, status:'generated'}
      : {path:samplePath, status:'approved'},
  }});
  const plannedRequests: string[] = [];
  page.on('request', request => {
    const {pathname} = new URL(request.url());
    if (/^\/(?:media|thumb)\/fixture\//.test(pathname) && pathname.endsWith(`/${plannedPath}`)) {
      plannedRequests.push(request.url());
    }
  });
  await open(page, fixture);

  const plan = page.locator(`[data-artifact="${planName}"]`);
  const destination = plan.getByText(plannedPath, {exact:true});
  await expect(destination).toBeVisible();
  await destination.scrollIntoViewIfNeeded();
  const sample = page.locator(`[data-artifact="${sampleName}"]`).getByRole('img');
  const expectedUrl = `/media/fixture/${samplePath}` + (stage==='characters' ? '?character_id=C01' : '');
  await expect(sample).toHaveAttribute('src', expectedUrl);
  await sample.scrollIntoViewIfNeeded();
  await expect.poll(() => sample.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect.soft(plan.getByRole('img')).toHaveCount(0);
  expect(plannedRequests).toEqual([]);
});

const recordedSample = {character_id:'C01', path:earlyPack.anchor_path, sha256:digest};
const otherDirectory = 'assets/images/characters/C02/v1/anchor.png';
for (const [reason, sample, anchors] of [
  ['缺少检查点记录', recordedSample, []],
  ['缺少角色编号', {path:earlyPack.anchor_path, sha256:digest}, [earlyPack]],
  ['角色编号不符', {...recordedSample, character_id:'C02'}, [earlyPack]],
  ['路径不符', {...recordedSample, path:anchorDir+'/another.png'}, [earlyPack]],
  ['缺少摘要', {character_id:'C01', path:earlyPack.anchor_path}, [earlyPack]],
  ['摘要不符', {...recordedSample, sha256:'b'.repeat(64)}, [earlyPack]],
  ['目录不符', {...recordedSample, path:otherDirectory}, [{...earlyPack, anchor_path:otherDirectory}]],
] as const) test(`人物锚点样张遇到${reason}时说明原因并阻止预览`, async ({page}) => {
  const fixture = state('characters','short_drama_characters',{characters:[]});
  fixture.stages[0].artifacts.short_drama_reference_assets = {character_references:anchors};
  fixture.artifacts.short_drama_reference_assets = {character_references:[earlyPack]};
  Object.assign(fixture.stages[0], {review_artifacts:{character_anchor_sample:sample}});
  const unscopedRequests:string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/media/fixture/') && !url.searchParams.has('character_id')) {
      unscopedRequests.push(url.pathname);
    }
  });
  await open(page,fixture);
  const report = page.locator('[data-artifact="character_anchor_sample"]');
  await report.scrollIntoViewIfNeeded();
  await expect(report.getByText(/无法预览/)).toBeVisible();
  await expect(report.getByRole('img')).toHaveCount(0);
  expect(unscopedRequests).toEqual([]);
});

test('旧报告中缺失或异常的分集条目不会使页面崩溃',async({page})=>{
  await open(page,state('adaptation','short_drama_outline',{episodes:[null,{ep:1,synopsis:'可用内容'}],characters:[null],scenes:[]}));
  await expect(page.getByText('可用内容',{exact:true})).toBeVisible();
});
test('短剧阶段展示检查点绑定的完整决策记录',async({page})=>{
  const data=state('proposal','proposal_packet',{production_plan:{}}) as any;
  data.stages[0].artifacts.decision_log={decisions:[{subject:'第一个选择'},{subject:'最终选择'}]};
  await open(page,data);
  await expect(page.getByText('制作决策记录')).toBeVisible();
  await expect(page.getByText('最终选择',{exact:true})).toBeVisible();
});
test('所有阶段的质量门与统计默认折叠，展开后可查看并切换阶段重置',async({page})=>{
  const fixture=state('idea','brief',{hook:'故事'}) as any;
  const stages=['idea','adaptation','characters','art','drama_script','proposal','reference_assets','staging','storyboard','assets','drama_edit','drama_compose'];
  fixture.stages=stages.map((name,index)=>({name,status:index?'pending':'awaiting_human',produces:[],artifacts:{},review_artifacts:{quality_checks:{checks:[{name:'检查依据',detail:`${name} 检查结果`}]}}}));
  await open(page,fixture);
  for(const [index,stage] of stages.entries()){
    if(index) await page.getByRole('navigation',{name:'制作阶段'}).getByRole('button').nth(index).click();
    const report=page.locator('[data-artifact="quality_checks"]');
    const summary=report.locator('summary');
    await expect(report).not.toHaveAttribute('open','');
    await expect(report.getByText(`${stage} 检查结果`,{exact:true})).not.toBeVisible();
    await summary.click();
    await expect(report.getByText(`${stage} 检查结果`,{exact:true})).toBeVisible();
  }
});

for (const [stage,name,data] of [
  ['art','short_drama_art',{source:'测试',scenes:[{id:'S01',name:'屋内'}],props:[]}],
  ['drama_script','short_drama_script',{source:'测试',episodes:[{ep:1,scenes:[{flow:[{speaker:'C01',line:'你好'}]}]}]}],
  ['storyboard','short_drama_storyboard',{source:'测试',episodes:[{ep:1,segments:[{id:'E01-01',cuts:[{seconds:3,frame:'画面'}]}]}]}],
] as const) test(`${stage} 支持导出完整原始数据并显示质量状态`,async({page})=>{
  await open(page,state(stage,name,data));
  await expect(page.getByText('质量检查尚未提供',{exact:true})).toBeVisible();
  const waiting=page.waitForEvent('download');await page.getByRole('button',{name:'导出 JSON'}).click();
  const file=await (await waiting).path();expect(JSON.parse(await readFile(file!,'utf8'))).toEqual(data);
});
test('剧本台词可以单句复制',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:(text:string)=>{(window as any).__copied=text;return Promise.resolve();}},configurable:true}));
  await open(page,state('drama_script','short_drama_script',{episodes:[{ep:1,scenes:[{flow:[{speaker:'C01',line:'你好'}]}]}]}));
  await page.getByRole('button',{name:'复制台词'}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__copied)).toBe('你好');
});
test('角色导出包含已展示的项目图片关联',async({page})=>{
  const data=state('characters','short_drama_characters',{characters:[{name:'林岚',persona:{},image:{},voice:{}}]}) as any;
  data.character_images={'林岚':'assets/images/anchor.png'};
  await open(page,data);
  const waiting=page.waitForEvent('download');await page.getByRole('button',{name:'导出 JSON'}).click();
  const file=await (await waiting).path();const exported=JSON.parse(await readFile(file!,'utf8'));
  expect(exported.characters[0].sheetImage).toBe('assets/images/anchor.png');
});
test('分镜按剧本引用展示生成批次与台词对齐',async({page})=>{
  const board={episodes:[{ep:1,segments:[{id:'E01-01',sceneIndex:1,cuts:[{seconds:3,beats:[1,1],characters:['C01'],frame:'画面'}]}]}]};
  const data=state('storyboard','short_drama_storyboard',board) as any;
  data.artifacts.short_drama_script={episodes:[{ep:1,scenes:[{sceneId:'S01',lighting:'夜',flow:[{speaker:'C01',line:'你好'}]}]}]};
  await open(page,data);
  await expect(page.getByRole('heading',{name:'生成批次单'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'配音对齐单'})).toBeVisible();
  await expect(page.getByRole('group',{name:'分镜节奏带'})).toBeVisible();
  await expect(page.getByText('你好',{exact:true})).toBeVisible();
});
test('美术报告显示绑定当前数据的模型语义结果',async({page})=>{
  const art={source:'测试',scenes:[{id:'S01',name:'屋内'}],props:[]};
  const data={...art,semantic_review:{method:'llm',model:'test-double',source:semanticSource(art),checks:{'no-people':{ok:true,detail:'模型证据'},english:{ok:true,detail:'语言证据'}}}};
  await open(page,state('art','short_drama_art',data));
  await expect(page.getByText('语义评审 2 / 2',{exact:true})).toBeVisible();
  await page.getByText('查看语义评审').click();await expect(page.getByText('模型证据',{exact:true})).toBeVisible();
});
test('已评审但失败的语义检查不显示为待评审或通过',async({page})=>{
  const art={source:'测试',scenes:[{id:'S01',name:'屋内'}],props:[]};
  const data={...art,semantic_review:{method:'llm',model:'test-double',source:semanticSource(art),checks:{'no-people':{ok:false,detail:'需修改'},english:{ok:true,detail:'语言证据'}}}};
  await open(page,state('art','short_drama_art',data));
  await expect(page.getByText('语义评审 2 / 2',{exact:true})).toBeVisible();
  await expect(page.getByRole('alert').filter({hasText:'1 项未通过'})).toBeVisible();
});
test('已完成的创意阶段将集数标为已确认',async({page})=>{
  const data=state('idea','brief',{metadata:{short_drama:{total_episodes:6}}}) as any;
  data.stages[0].status='completed';data.stages[0].human_approved=true;await open(page,data);
  await expect(page.getByText('已确认集数',{exact:true})).toBeVisible();
});
test('旧版角色图组保留五个视图并用过期状态覆盖批准标记',async({page})=>{
  const views = viewRoles.map(role => ({role, path:`assets/images/${role}.png`, sha256:digest}));
  Object.assign(views[0], {stale:true, stale_reason:'锚点已变更'});
  const refs = {scene_images:[], character_references:[{
    character_id:'C01', status:'approved', approved:true, source_tool:'legacy-tool', model:'legacy-model', views,
  }]};
  await open(page,state('reference_assets','short_drama_reference_assets',refs));
  const report = page.locator('[data-artifact="short_drama_reference_assets"]');
  await expect(report.getByRole('img')).toHaveCount(5);
  for (const role of viewRoles) await expect(report.getByText(role, {exact:true})).toBeVisible();
  await expect(report.locator('.reference-card-title').getByText('已过期',{exact:true})).toBeVisible();
  await expect(report.getByText('已批准',{exact:true})).toHaveCount(0);
  const staleView = report.locator('.reference-views > div').filter({hasText:'portrait_front'});
  await expect(staleView.getByText('锚点已变更',{exact:true})).toBeVisible();
  await expect(staleView.getByText('已过期',{exact:true})).toBeVisible();
  await expect(report.locator('.reference-views').getByText('已过期',{exact:true})).toHaveCount(1);
});

for (const [stage,name,data] of [
  ['idea','brief',{hook:'故事'}],
  ['characters','short_drama_characters',{characters:[]}],
  ['reference_assets','short_drama_reference_assets',{scene_images:[],character_references:[]}],
  ['assets','asset_manifest',{assets:[]}],
] as const) test(`${stage} 展示已绑定的阶段质量检查`,async({page})=>{
  const fixture=state(stage,name,data);
  Object.assign(fixture.stages[0],{review_artifacts:{quality_checks:{checks:[{name:'检查依据',detail:'已核验'}]}}});
  await open(page,fixture);
  await page.getByText('查看质量检查',{exact:true}).click();
  await expect(page.locator('section.studio-review-details').getByText('已核验',{exact:true}).first()).toBeVisible();
});

test('共享身份与透明人服装展示并隔离过期状态', async ({page}) => {
  const canonical=(v:any):string=>Array.isArray(v)?`[${v.map(canonical).join(',')}]`:v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`:JSON.stringify(v);
  const hash=(v:any)=>createHash('sha256').update(canonical(v)).digest('hex');
  const style={label:'写实'},desc=(text:string)=>({text,source:'stated',evidence:[]});
  const identity={face:desc('圆脸'),build:desc('瘦高'),hair:desc('短发'),parameters:{},approval:'approved',revision:1};
  const identityHash=hash({face:'圆脸',build:'瘦高',hair:'短发',parameters:{}}),styleHash=hash(style);
  const outfits=['daily','formal'].map(id=>({outfit_id:id,label:id==='daily'?'日常装':'礼服',top:id,bottom:'长裤',details:[],approval:'approved'}));
  const image=(role:string)=>({role,path:`${anchorDir}/${role}.png`,sha256:digest,status:'approved',approved:true,source_identity_baseline_sha256:digest,visual_style_sha256:styleHash,provider:'shared-source-provider'});
  const variant=(id:string,stale:boolean)=>({variant_id:'base',version:1,status:'approved',approved:true,anchor_status:'approved',anchor_path:`${anchorDir}/${id}-anchor.png`,anchor_sha256:digest,anchor_semantic_review:{method:'human',approved:true,image_sha256:digest},identity_sha256:identityHash,identity_baseline_sha256:digest,outfit_sha256:stale?'b'.repeat(64):hash({top:id,bottom:'长裤',details:[],overrides:{}}),variant_sha256:hash({}),visual_style_sha256:styleHash,
    views:['full_body_front_headless','full_body_side_headless','full_body_back_headed'].map(role=>({...image(`${id}-${role}`),role,source_anchor_sha256:digest}))});
  const fixture=state('characters','short_drama_characters',{characters:[{id:'C01',name:'林夏',visual_identity:identity,outfits}]});
  fixture.stages[0].artifacts.short_drama_reference_assets={metadata:{character_reference_style:style},character_references:[{character_id:'C01',reference_layout:'shared_identity_ghost_v1',identity_baseline:{status:'approved',path:`${anchorDir}/identity.png`,sha256:digest,identity_sha256:identityHash,visual_style_sha256:styleHash},
    shared_portraits:{portrait_front:image('portrait_front'),portrait_side:image('portrait_side')},outfits:[{outfit_id:'daily',variants:[variant('daily',false)]},{outfit_id:'formal',variants:[variant('formal',true)]}]}]};
  await open(page,fixture);
  const detail=page.locator('.character-detail');
  const shared=detail.locator('.shared-identity-portraits');
  await expect(shared).toHaveCount(1);
  await expect(shared.locator('img[src*="portrait_front.png"]')).toHaveCount(1);
  await expect(shared.locator('img[src*="portrait_side.png"]')).toHaveCount(1);
  await shared.getByText('查看共用正脸来源',{exact:true}).click();
  await expect(shared.getByText('shared-source-provider',{exact:true})).toBeVisible();
  await shared.getByText('查看共用正脸来源',{exact:true}).click();
  const tabs=detail.getByRole('tablist',{name:'林夏服装造型'});
  const daily=detail.getByRole('tabpanel');
  await expect(daily.locator('.reference-views > div')).toHaveCount(3);
  await expect(daily.locator('img[src*="daily-anchor.png"]')).toHaveCount(1);
  await expect(daily.getByText('参考图组：已批准（来源待校验）',{exact:true})).toBeVisible();
  await tabs.getByRole('tab',{name:/礼服/}).click();
  const formal=detail.getByRole('tabpanel');
  await expect(formal.locator('img[src*="formal-anchor.png"]')).toHaveCount(1);
  await expect(formal.locator('.reference-views > div')).toHaveCount(3);
  await expect(formal.getByText('参考图组：已过期',{exact:true})).toBeVisible();
  await expect(formal.getByText('锚点：已过期',{exact:true})).toBeVisible();
  await expect(formal.locator('.reference-views > div').getByText('已过期',{exact:true})).toHaveCount(3);
  await expect(shared.getByText(/共用正脸 · 已过期/)).toHaveCount(0);
  await expect(shared.locator('img[src*="portrait_front.png"]')).toHaveCount(1);
  identity.build=desc('高大');
  await page.unroute('**/api/project/fixture/state');
  await open(page,fixture);
  await expect(page.locator('.character-detail .shared-identity-portraits').getByText(/共用正脸 · 已过期/)).toBeVisible();
  await expect(page.locator('.character-detail').getByRole('tabpanel').getByText('参考图组：已过期',{exact:true})).toBeVisible();
  identity.build=desc('瘦高');
  fixture.stages[0].artifacts.short_drama_reference_assets.character_references[0].identity_baseline.stale=true;
  await page.unroute('**/api/project/fixture/state');
  await open(page,fixture);
  await expect(page.locator('.character-detail .shared-identity-portraits').getByText(/共用正脸 · 已过期/)).toBeVisible();
  await expect(page.locator('.character-detail').getByRole('tabpanel').getByText('锚点：已过期',{exact:true})).toBeVisible();
});

test('分镜展示环境动态与运镜触发', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', ambientMotion: '大屏线框持续缓慢旋转', cuts: [{ seconds: 3, camera: 'Push In', cameraTrigger: '她抬眼时镜头短促前推', frame: '画面' }] }] }] };
  await open(page, state('storyboard', 'short_drama_storyboard', board));
  await expect(page.locator('[data-field="ambientMotion"]')).toContainText('大屏线框持续缓慢旋转');
  await expect(page.locator('[data-field="cameraTrigger"]')).toContainText('她抬眼时镜头短促前推');
});

test('缺失环境动态与运镜触发时给出提示', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', cuts: [{ seconds: 3, camera: 'Push In', frame: '画面' }] }] }] };
  await open(page, state('storyboard', 'short_drama_storyboard', board));
  await expect(page.locator('[data-field="ambientMotion"]')).toContainText('未填写');
  await expect(page.locator('[data-field="ambientMotion"] .warning')).toContainText('未填写');
  await expect(page.locator('[data-field="cameraTrigger"]')).toContainText('运镜未绑定触发动作');
  await expect(page.locator('[data-field="cameraTrigger"] .warning')).toContainText('运镜未绑定触发动作');
});

test('分镜新字段在窄屏不横向溢出', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', ambientMotion: '超长环境动态'.repeat(20), cuts: [{ seconds: 3, camera: 'Push In', cameraTrigger: '超长触发动作'.repeat(20), frame: '画面' }] }] }] };
  await open(page, state('storyboard', 'short_drama_storyboard', board));
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('分镜景别标签显示 sizeDetail', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, size: 'medium', sizeDetail: '中近景', camera: 'Static Shot', frame: '画面' }] }] }] };
  await open(page, state('storyboard', 'short_drama_storyboard', board));
  await expect(page.locator('.shot-tags')).toContainText('medium · 中近景');
});

test('只有 sizeDetail 时景别标签只显示细分', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, sizeDetail: '中近景', camera: 'Static Shot', frame: '画面' }] }] }] };
  await open(page, state('storyboard', 'short_drama_storyboard', board));
  await expect(page.locator('.shot-tags')).toContainText('中近景');
});

test('分镜镜头卡显示场景光', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: ['顶棚冷白顶灯', '左侧冰蓝屏光'] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('场景光');
  await expect(lighting).toContainText('顶棚冷白顶灯；左侧冰蓝屏光');
});

test('分镜镜头卡显示切级打光覆盖并保留场景光', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面', lighting: '高位暖橙侧光压暗半脸' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: '顶棚冷白顶灯' }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('切级覆盖');
  await expect(lighting).toContainText('高位暖橙侧光压暗半脸');
  await expect(lighting).toContainText('场景光');
  await expect(lighting).toContainText('顶棚冷白顶灯');
});

test('缺少场景光与切级打光时给出提示', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  await open(page, state('storyboard', 'short_drama_storyboard', board));
  await expect(page.locator('[data-field="lighting"] .warning')).toContainText('未解析到光照');
});

test('空白 cut.lighting 回退到场景光', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面', lighting: '   ' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: ['顶棚冷白顶灯'] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('场景光');
  await expect(lighting).not.toContainText('切级覆盖');
});

test('打光卡片在窄屏不横向溢出', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '超长环境动态'.repeat(20), cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面', lighting: '超长打光描述'.repeat(20) }] }] }] };
  await open(page, state('storyboard', 'short_drama_storyboard', board));
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('staging 已选光照优先于 art 目录', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01', lighting: '浓雾清晨' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: ['晨雾'] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('浓雾清晨');
  await expect(lighting).not.toContainText('晨雾');
});

test('没有已选光照时回退到 art 光照状态', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: [{ state: '晨雾', prompt: 'morning fog' }, { state: '雾散近岸', prompt: 'clearing fog' }] }] };
  await open(page, fixture);
  await expect(page.locator('[data-field="lighting"]')).toContainText('晨雾；雾散近岸');
});

test('分镜镜头卡显示中文光照细节', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01', lighting: '浓雾清晨', lightingDetail: '浓白雾吞没栈桥远端，平光无影，湿木板反光。' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: [{ state: '浓雾清晨', prompt: 'thick white fog' }] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('光线');
  await expect(lighting).toContainText('浓白雾吞没栈桥远端，平光无影，湿木板反光。');
  await expect(lighting).not.toContainText('查看美术光照描述');
});

test('没有中文细节时展开 art 英文光照描述', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01', lighting: '浓雾清晨' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: [{ state: '浓雾清晨', prompt: 'thick white fog, flat shadowless light' }] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  const summary = lighting.getByText('查看美术光照描述');
  const prompt = lighting.getByText('thick white fog, flat shadowless light', { exact: true });
  await expect(summary).toBeVisible();
  await expect(prompt).toBeHidden();
  await summary.click();
  await expect(prompt).toBeVisible();
});

test('切级覆盖仍优先且场景细节同时显示', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面', lighting: '高位暖橙侧光压暗半脸' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01', lighting: '浓雾清晨', lightingDetail: '浓白雾吞没栈桥远端。' }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('切级覆盖');
  await expect(lighting).toContainText('高位暖橙侧光压暗半脸');
  await expect(lighting).toContainText('浓白雾吞没栈桥远端。');
});

test('空白细节且没有 art prompt 时只显示状态名', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01', lighting: '浓雾清晨', lightingDetail: '   ' }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('浓雾清晨');
  await expect(lighting.getByText('查看美术光照描述')).toHaveCount(0);
});

test('多条 art 光照无匹配时不展开描述', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01', lighting: '浓雾清晨' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: [{ state: '晨雾', prompt: 'morning fog' }, { state: '雾散近岸', prompt: 'clearing fog' }] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting).toContainText('浓雾清晨');
  await expect(lighting.getByText('查看美术光照描述')).toHaveCount(0);
});

test('只有 art prompt 没有状态时仍可展开描述', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: [{ prompt: 'only an art prompt' }] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  await expect(lighting.getByText('查看美术光照描述')).toBeVisible();
  await expect(lighting).not.toContainText('未解析到光照');
});

test('单条 art 光照 state 不匹配时仍使用该条 prompt', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] };
  const fixture = state('storyboard', 'short_drama_storyboard', board);
  fixture.artifacts.short_drama_staging = { scenes: [{ ep: 1, scene: 1, sceneId: 'S01', lighting: '浓雾清晨' }] };
  fixture.artifacts.short_drama_art = { scenes: [{ id: 'S01', lighting: [{ state: '晨雾', prompt: 'only entry prompt' }] }] };
  await open(page, fixture);
  const lighting = page.locator('[data-field="lighting"]');
  const summary = lighting.getByText('查看美术光照描述');
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(lighting.getByText('only entry prompt', { exact: true })).toBeVisible();
});

const visualScript = {
  source: '测试', episodes: [{ ep: 1, scenes: [{ sceneId: 'S01', lighting: '夜', flow: [{ speaker: 'C01', line: '你来了。' }, { action: '门慢慢打开' }] }] }],
};
const visualShotOutline = {
  version: '1.0',
  episodes: [{ ep: 1, segments: [
    { id: 'E01-NS01', sceneId: 'S01', beatRange: ['B01', 'B02'], characters: ['C01'], props: [], summary: '林夏走进值班室。', approxSeconds: 7, dialogueRefs: [1] },
    { id: 'E01-NS02', sceneId: 'S01', beatRange: ['B03', 'B04'], characters: ['C01'], props: [], summary: '反打揭示监控大屏。', approxSeconds: 5, dialogueRefs: [2] },
  ] }],
  metadata: {},
};
const visualCharacters = {
  characters: [{ id: 'C01', name: '林夏', outfits: [{ outfit_id: 'daily', label: '日常装', approval: 'approved' }] }],
};
const visualArt = { scenes: [{ id: 'S01', name: '值班室' }], props: [] };
const visualReferenceAssets = {
  version: '1.0',
  metadata: { character_reference_style: { label: '冷灰写实' } },
  scene_images: [
    {
      scene_id: 'S01', view_id: 'S01-V1', role: 'establishing', path: 'assets/images/scenes/S01/anchor.png',
      status: 'approved', approved: true, source_prompt: 'anchor', source_tool: 'image_selector', model: 'fixture-model',
      anchor_inventory: [{ name: '黑色工学转椅', count: 6 }, { name: '三联大屏', count: 1 }, { name: '资料柜', count: 2 }],
    },
    {
      scene_id: 'S01', view_id: 'S01-V2', role: 'reverse_180', path: 'assets/images/scenes/S01/views/S01-V2.png',
      status: 'approved', approved: true, source_prompt: 'reverse', source_tool: 'image_selector', model: 'fixture-model',
      derived_from: { view_id: 'S01-V1', path: 'assets/images/scenes/S01/anchor.png', sha256: digest },
      generation_mode: 'edit', edit_depth: 1,
      visible_inventory: [{ name: '黑色工学转椅', count: 4 }, { name: '三联大屏', count: 1 }],
    },
  ],
  character_references: [{
    character_id: 'C01', status: 'approved', approved: true, source_tool: 'image_selector', model: 'fixture-model',
    anchor_status: 'approved', anchor_path: `${anchorDir}/anchor.png`, views: [],
  }],
};
const visualStaging = { scenes: [] };
const visualStoryboard = {
  source: '测试', aspectRatio: '16:9',
  locationViews: [
    { view_id: 'S01-V1', scene_id: 'S01', role: 'establishing', source: 'reference_assets', facing: '南', visible_elements: ['门'] },
    { view_id: 'S01-V2', scene_id: 'S01', role: 'reverse_180', source: 'derived', derived_from: 'S01-V1', facing: '北', visible_elements: ['资料柜', '三联大屏'] },
  ],
  episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, narrativeSegmentId: 'E01-NS01', ambientMotion: '大屏缓慢旋转', h3Prompt: 'fixture H3 prompt', blocking: '开场站位', cuts: [
    { seconds: 3, size: 'medium', camera: 'Static Shot', frame: '主角看向大门', shot: '固定镜头', beats: [1, 2], characters: ['C01'], locationViewId: 'S01-V2' },
    { seconds: 3, size: 'wide', camera: 'Static Shot', frame: '反打全景', shot: '反打', beats: [3, 4], characters: ['C01'] },
  ] }] }],
};
function visualDesignFixture(active: 'visual_design' | 'drama_script' = 'visual_design') {
  const artifacts:FixtureArtifacts = {
    short_drama_script: visualScript, short_drama_shot_outline: visualShotOutline,
    short_drama_characters: visualCharacters, short_drama_art: visualArt,
    short_drama_reference_assets: visualReferenceAssets, short_drama_staging: visualStaging,
    short_drama_storyboard: visualStoryboard,
  };
  return projectState([
    fixtureStage('drama_script', ['short_drama_script', 'short_drama_shot_outline'],
      { short_drama_script: visualScript, short_drama_shot_outline: visualShotOutline },
      active === 'drama_script' ? 'awaiting_human' : 'completed'),
    fixtureStage('visual_design',
      ['short_drama_characters', 'short_drama_art', 'short_drama_reference_assets', 'short_drama_staging', 'short_drama_storyboard'],
      {
        short_drama_characters: visualCharacters, short_drama_art: visualArt,
        short_drama_reference_assets: visualReferenceAssets, short_drama_staging: visualStaging,
        short_drama_storyboard: visualStoryboard,
      },
      active === 'visual_design' ? 'awaiting_human' : 'completed'),
  ], artifacts);
}

test('分镜镜头卡显示机位视图与缺失警告', async ({ page }) => {
  await open(page, visualDesignFixture());
  const cards = page.locator('.vd-shot-card');
  await expect(cards.nth(0).getByText('S01-V2', { exact: true })).toBeVisible();
  await expect(cards.nth(0).getByText('reverse_180', { exact: true })).toBeVisible();
  await expect(cards.nth(1).getByText('未绑定机位视图', { exact: true })).toBeVisible();
});

test('旧分镜没有视图字段时不显示机位警告', async ({ page }) => {
  await open(page, state('storyboard', 'short_drama_storyboard', { episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }] }));
  await expect(page.getByText('未绑定机位视图', { exact: true })).toHaveCount(0);
});

test('带叙事段但缺机位视图的新分镜显示警告', async ({ page }) => {
  await open(page, state('storyboard', 'short_drama_storyboard', {
    episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, narrativeSegmentId: 'E01-NS01', ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面' }] }] }],
  }));
  await expect(page.getByText('未绑定机位视图', { exact: true })).toBeVisible();
});

test('隐式锚图补齐切引用的视图类型', async ({ page }) => {
  const fixture = state('storyboard', 'short_drama_storyboard', {
    episodes: [{ ep: 1, segments: [{ id: 'E01-01', sceneIndex: 1, narrativeSegmentId: 'E01-NS01', ambientMotion: '大屏旋转', cuts: [{ seconds: 3, camera: 'Static Shot', frame: '画面', locationViewId: 'S01-V1' }] }] }],
  });
  fixture.artifacts.short_drama_reference_assets = { scene_images: [{ scene_id: 'S01', view_id: 'S01-V1', role: 'establishing', status: 'approved', approved: true, path: 'assets/images/scenes/S01/anchor.png' }] };
  await open(page, fixture);
  const view = page.locator('[data-field="locationViewId"]');
  await expect(view.getByText('S01-V1', { exact: true })).toBeVisible();
  await expect(view.getByText('establishing', { exact: true })).toBeVisible();
  await expect(page.getByText('未绑定机位视图', { exact: true })).toHaveCount(0);
});

test('场景视图区块显示物件子集对比与批准状态', async ({ page }) => {
  await open(page, visualDesignFixture());
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '打开完整参考素材' }).click();
  const report = page.getByRole('dialog').locator('[data-artifact="short_drama_reference_assets"]');
  await expect(report.locator('.scene-view-groups')).toBeVisible();
  await expect(report.getByText('S01-V2', { exact: true })).toBeVisible();
  await expect(report.getByText(/可见物件/)).toBeVisible();
  await expect(report.getByText(/可见物件：2 项 \/ 锚图：3 项/)).toBeVisible();
  await expect(report.getByText(/锚图物件：3 项/)).toBeVisible();
  await expect(report.getByText('reverse_180', { exact: true })).toBeVisible();
});

test('场景视图缺失时显示无视图', async ({ page }) => {
  await open(page, state('reference_assets', 'short_drama_reference_assets', { version: '1.0', scene_images: [], character_references: [] }));
  const report = page.locator('[data-artifact="short_drama_reference_assets"]');
  await expect(report.getByText('无视图', { exact: true })).toBeVisible();
});

test('叙事切分区块显示段意、节拍与未覆盖警告', async ({ page }) => {
  await open(page, visualDesignFixture('drama_script'));
  await page.getByText('查看完整叙事切分',{exact:true}).click();
  const report = page.locator('[data-artifact="short_drama_shot_outline"]');
  await expect(report.getByText('林夏走进值班室。', { exact: true })).toBeVisible();
  await expect(report.getByText('B01 – B02', { exact: true })).toBeVisible();
  await expect(report.getByText('7 秒', { exact: true })).toBeVisible();
  await expect(report.getByText('已覆盖', { exact: true })).toBeVisible();
  await expect(report.getByText('未覆盖', { exact: true })).toBeVisible();
});

function narrativeFixture(segments:object[]) {
  const script={episodes:[{ep:1,scenes:[
    {sceneId:'S01',heading:'第一场',flow:[{action:'第一场动作'},{speaker:'C01',line:'第一句台词',delivery:'轻声'},{action:'第一场尾声'}]},
    {sceneId:'S01',heading:'第二场',flow:[{action:'第二场动作'}]},
  ]}]};
  const outline={episodes:[{ep:1,segments}]};
  const artifacts={short_drama_script:script,short_drama_shot_outline:outline,short_drama_outline:{characters:[{id:'C01',name:'林夏'}],scenes:[{id:'S01',name:'值班室'}]}};
  return projectState([fixtureStage('drama_script',['short_drama_script','short_drama_shot_outline'],artifacts)],artifacts);
}

test('分级导航安全关联正文',async({page})=>{
  await open(page,narrativeFixture([
    {id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[0,1],summary:'第一段',approxSeconds:5},
    {id:'E01-NS02',sceneId:'S01',sceneIndex:0,flowRange:[2,2],summary:'第二段',approxSeconds:3},
    {id:'E01-NS03',sceneId:'S01',sceneIndex:1,flowRange:[0,0],summary:'另一场',approxSeconds:4},
  ]));
  const report=page.locator('[data-artifact="short_drama_script"]');
  await expect(report.getByText('第一场动作',{exact:true})).toBeVisible();
  await expect(report.getByText('第一句台词',{exact:true}).first()).toBeVisible();
  await expect(report.getByText('待分镜',{exact:true})).toBeVisible();
  await report.getByRole('button',{name:'叙事段 002 第二段'}).click();
  await expect(report.getByText('第一场尾声',{exact:true})).toBeVisible();
  await expect(report.getByText('第二场动作',{exact:true})).toHaveCount(0);
  await report.getByRole('button',{name:'场次 002 第二场'}).click();
  await expect(report.getByText('另一场',{exact:true})).toBeVisible();
  await expect(report.getByText('第二场动作',{exact:true})).toBeVisible();
});

test('旧版和异常范围保留原文',async({page})=>{
  await open(page,narrativeFixture([
    {id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[0,1],summary:'重叠一'},
    {id:'E01-NS02',sceneId:'S01',sceneIndex:0,flowRange:[1,2],summary:'重叠二'},
    {id:'E01-NS03',sceneId:'S01',beatRange:['B01','B02'],summary:'旧版切分'},
  ]));
  const report=page.locator('[data-artifact="short_drama_script"]');
  await expect(report.getByText(/无法精确关联/).first()).toBeVisible();
  await report.locator('summary').filter({hasText:'未关联正文'}).click();
  await expect(report.getByText('第一场动作',{exact:true})).toBeVisible();
  await expect(report.getByText('第一句台词',{exact:true}).first()).toBeVisible();
});

test('叙事分镜覆盖状态',async({page})=>{
  const fixture=narrativeFixture([
    {id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[0,1],summary:'已映射'},
    {id:'E01-NS02',sceneId:'S01',sceneIndex:0,flowRange:[2,2],summary:'待映射'},
  ]);
  Object.assign(fixture.artifacts,{short_drama_storyboard:{episodes:[{ep:1,segments:[{narrativeSegmentId:'E01-NS01'}]}]}});
  await open(page,fixture);
  const report=page.locator('[data-artifact="short_drama_script"]');
  await expect(report.getByText('已覆盖',{exact:true})).toBeVisible();
  await report.getByRole('button',{name:'叙事段 002 待映射'}).click();
  await expect(report.getByText('未覆盖',{exact:true})).toBeVisible();
});

test('异常节拍不改变原始范围索引',async({page})=>{
  const fixture=narrativeFixture([{id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[1,1],summary:'不可信范围'}]);
  const script=fixture.artifacts.short_drama_script as any;
  script.episodes[0].scenes[0].flow=[{action:'首段'},'异常节拍',{action:'末段'}];
  await open(page,fixture);
  const report=page.locator('[data-artifact="short_drama_script"]');
  await expect(report.getByText(/无法精确关联/).first()).toBeVisible();
  await report.locator('summary').filter({hasText:'未关联正文'}).click();
  await expect(report.getByText('异常节拍',{exact:true})).toBeVisible();
  await expect(report.getByText('末段',{exact:true})).toBeVisible();
});

test('检查点叙事切分优先于全局版本',async({page})=>{
  const fixture=narrativeFixture([{id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[0,0],summary:'检查点切分'}]);
  fixture.artifacts={...fixture.artifacts,short_drama_shot_outline:{episodes:[{ep:1,segments:[{id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[1,1],summary:'全局切分'}]}]}};
  await open(page,fixture);
  const report=page.locator('[data-artifact="short_drama_script"]');
  await expect(report.getByText('检查点切分',{exact:true})).toBeVisible();
  await expect(report.getByText('第一场动作',{exact:true})).toBeVisible();
});

test('检查点没有切分时不关联全局切分',async({page})=>{
  const fixture=narrativeFixture([{id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[1,1],summary:'全局切分'}]);
  fixture.stages[0].artifacts={short_drama_script:fixture.artifacts.short_drama_script};
  await open(page,fixture);
  const report=page.locator('[data-artifact="short_drama_script"]');
  await expect(report.getByText('第一场动作',{exact:true})).toBeVisible();
  await expect(report.getByText('全局切分',{exact:true})).toHaveCount(0);
});

test('异常场次不改变原始场次索引',async({page})=>{
  const fixture=narrativeFixture([{id:'E01-NS01',sceneId:'S01',sceneIndex:2,flowRange:[0,0],summary:'第三场切分'}]);
  const script=fixture.artifacts.short_drama_script as any;
  script.episodes[0].scenes.splice(1,0,null);
  await open(page,fixture);
  const report=page.locator('[data-artifact="short_drama_script"]');
  await report.getByRole('button',{name:'场次 003 第二场'}).click();
  await expect(report.getByText('第三场切分',{exact:true})).toBeVisible();
  await expect(report.getByText('第二场动作',{exact:true})).toBeVisible();
});

test('多人对白紧凑显示并保留顺序',async({page})=>{
  const fixture=narrativeFixture([{id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[0,4],summary:'完整段落'}]);
  const script=fixture.artifacts.short_drama_script as any;
  script.episodes[0].scenes[0].flow.push({speaker:'C02',line:'另一人的回应'});
  script.episodes[0].scenes[0].flow.push({speaker:'C01',line:'再度回应'});
  await open(page,fixture);
  const report=page.locator('[data-artifact="short_drama_script"]');
  const message=report.locator('.script-message').first();
  await expect(message.getByText('林夏',{exact:true})).toBeVisible();
  await expect(message.getByText('（轻声）',{exact:true})).toBeVisible();
  await expect(message.getByRole('button',{name:'复制台词'})).toBeVisible();
  const delta=await message.evaluate(el=>{const a=el.querySelector('.script-avatar')!.getBoundingClientRect();const b=el.querySelector('.script-message-bubble')!.getBoundingClientRect();return Math.abs(a.top+a.height/2-b.top-b.height/2);});
  expect(delta).toBeLessThanOrEqual(1);
  const body=await report.locator('.script-scene-body').innerText();
  expect(body.indexOf('第一场动作')).toBeLessThan(body.indexOf('第一句台词'));
  expect(body.indexOf('第一句台词')).toBeLessThan(body.indexOf('第一场尾声'));
  expect(body.indexOf('第一场尾声')).toBeLessThan(body.indexOf('另一人的回应'));
  const colors=async()=>report.locator('.script-message-bubble b').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color));
  const dark=await colors();expect(dark[0]).not.toBe(dark[1]);expect(dark[0]).toBe(dark[2]);
  await page.getByRole('button',{name:'切换到浅色主题'}).click();
  const light=await colors();expect(light[0]).not.toBe(light[1]);expect(light[0]).toBe(light[2]);
});

test('扩展区域按需显示且适应窄屏',async({page})=>{
  await page.setViewportSize({width:375,height:812});
  await open(page,narrativeFixture([{id:'E01-NS01',sceneId:'S01',sceneIndex:0,flowRange:[0,2],summary:'完整段落',approxSeconds:12}]));
  const report=page.locator('[data-artifact="short_drama_script"]');
  await expect(report.getByText('约 12 秒',{exact:true})).toBeVisible();
  await expect(report.getByRole('button',{name:'复制台词'}).first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const sceneButton=report.getByRole('button',{name:'场次 002 第二场'});
  await sceneButton.focus();await page.keyboard.press('Enter');
  await expect(report.getByText('第二场动作',{exact:true})).toBeVisible();
});

test('人物区块显示角色、造型与参考图组批准状态', async ({ page }) => {
  await open(page, visualDesignFixture());
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '打开完整人物档案' }).click();
  const overview = page.getByRole('dialog').locator('[data-artifact="short_drama_characters"] .character-status-overview');
  await expect(overview.getByText('林夏', { exact: true })).toBeVisible();
  await expect(overview.getByText('日常装 · 已批准', { exact: true })).toBeVisible();
  await expect(overview.getByText('已批准', { exact: true })).toBeVisible();
});

test('视觉设计工作在 375px 可见且不横向溢出', async ({ page }) => {
  await open(page, visualDesignFixture('drama_script'));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByText('查看完整叙事切分',{exact:true}).click();
  await expect(page.locator('[data-artifact="short_drama_shot_outline"] .narrative-cut').first()).toBeVisible();
  await page.getByRole('navigation', { name: '制作阶段' }).getByRole('button', { name: /02 视觉设计/ }).click();
  await expect(page.locator('.vd-coverage')).toBeVisible();
  await expect(page.locator('.vd-shot-card').first()).toBeVisible();
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.locator('.vd-inspector')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('分集剧本选集不撑宽页面并支持链接与历史', async ({page}) => {
  const episodes=Array.from({length:36},(_,i)=>({ep:i+1,scenes:[{heading:`场景 ${i+1}`,flow:[{action:`正文 ${i+1}`}]}]}));
  await page.setViewportSize({width:1512,height:761});
  await open(page,state('drama_script','short_drama_script',{episodes}));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const strip=page.locator('.screenplay-report .episode-selector');
  expect(await strip.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  expect((await page.getByRole('button',{name:'第 36 集',exact:true}).boundingBox())!.y).toBeGreaterThan((await page.getByRole('button',{name:'第 1 集',exact:true}).boundingBox())!.y);
  await page.getByRole('button',{name:'第 22 集',exact:true}).click();
  await expect(page).toHaveURL(/episode=22/);
  await expect(page.getByRole('heading',{name:'第 22 集',exact:true})).toBeInViewport();
  await page.reload();
  await expect(page.getByText('正文 22',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'第 23 集',exact:true}).click();
  await page.goBack();
  await expect(page.getByText('正文 22',{exact:true})).toBeVisible();
  await page.setViewportSize({width:375,height:812});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await strip.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
});

test('分集剧本审阅摘要与质量结果可读', async ({page}) => {
  const fixture=state('drama_script','short_drama_script',{episodes:[{ep:1,scenes:[]}]});
  Object.assign(fixture.stages[0],{review:{summary:'请检查连续性',findings:[]},review_artifacts:{quality_checks:{episode_checks:[{episode:1,status:'fail',checks:[{name:'时长',ok:false,run:true,detail:'需要复核'}]}],limitations:['时长未经实测']}}});
  await open(page,fixture);
  await expect(page.getByText('请检查连续性',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('时长未经实测',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('1 集未通过',{exact:true})).toBeVisible();
  await page.locator('.script-quality').getByRole('button',{name:'时长，未通过'}).click();
  await expect(page.locator('.script-quality').getByText('需要复核',{exact:true})).toBeVisible();
});

function qualityMatrixFixture() {
  const fixture=state('drama_script','short_drama_script',{episodes:[1,2,3].map(ep=>({ep,scenes:[]}))});
  Object.assign(fixture.stages[0],{review_artifacts:{quality_checks:{episode_checks:[
    {episode:1,status:'pass',checks:[{id:'duration',label:'每集时长在目标 ±15% 内',ok:true,run:true,detail:'表演估算'}]},
    {episode:2,status:'fail',checks:[{id:'duration',label:'时长',ok:false,run:true,detail:'超出目标'}, {id:'duration',label:'重复检查',ok:true,run:false}, {label:'其他检查',ok:true,run:true}, {label:'缺少运行标记',ok:true}]},
  ],limitations:['时长未经实测']}}});
  return fixture;
}

test('质量矩阵同步选集并区分状态',async({page})=>{
  await open(page,qualityMatrixFixture());
  const matrix=page.locator('.script-quality');
  await expect(matrix.getByRole('button',{name:'第 1 集，通过'})).toHaveAttribute('aria-pressed','true');
  await expect(matrix.getByRole('button',{name:'第 2 集，未通过'})).toBeVisible();
  await expect(matrix.getByRole('button',{name:'第 3 集，待检查'})).toBeVisible();
  await expect(matrix.getByRole('button',{name:'每集时长在目标 ±15% 内，通过'})).toHaveText('时长');
  await matrix.getByRole('button',{name:'第 2 集，未通过'}).click();
  await expect(page.getByRole('button',{name:'第 1 集',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page).not.toHaveURL(/episode=2/);
  await expect(matrix.getByRole('button',{name:'时长，未通过'})).toBeVisible();
  await expect(matrix).not.toContainText('√');
  await page.getByRole('button',{name:'第 3 集',exact:true}).click();
  await expect(matrix.getByRole('button',{name:'第 3 集，待检查'})).toHaveAttribute('aria-pressed','true');
});

test('质量矩阵保留旧数据和检查说明',async({page})=>{
  await open(page,qualityMatrixFixture());
  const matrix=page.locator('.script-quality');
  await matrix.getByRole('button',{name:'第 2 集，未通过'}).click();
  await matrix.getByRole('button',{name:'时长，未通过'}).click();
  await expect(matrix.getByText('超出目标',{exact:true})).toBeVisible();
  await matrix.getByRole('button',{name:'重复检查，待检查'}).click();
  await expect(matrix.getByText('暂无说明',{exact:true})).toBeVisible();
  await expect(matrix.getByRole('button',{name:'其他检查，通过'})).toBeVisible();
  await expect(matrix.getByRole('button',{name:'缺少运行标记，待检查'})).toBeVisible();
  await matrix.getByText('查看完整质量检查',{exact:true}).click();
  await expect(matrix.getByText('时长未经实测',{exact:true})).toBeVisible();
});

test('质量矩阵窄屏及键盘操作',async({page})=>{
  const fixture=qualityMatrixFixture();
  (fixture.artifacts.short_drama_script as any).episodes=Array.from({length:36},(_,i)=>({ep:i+1,scenes:[]}));
  await page.setViewportSize({width:375,height:812});await open(page,fixture);
  const matrix=page.locator('.script-quality');
  await expect(matrix.getByRole('button',{name:'第 36 集，待检查'})).toBeVisible();
  const second=matrix.getByRole('button',{name:'第 2 集，未通过'});await second.focus();await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-pressed','true');
  const check=matrix.getByRole('button',{name:'时长，未通过'});await check.focus();await page.keyboard.press('Enter');
  await expect(check).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('质量矩阵实时更新后保持有效选择',async({page})=>{
  const fixture=qualityMatrixFixture();
  await page.route('**/api/project/fixture/state',route=>route.fulfill({json:fixture}));
  await page.goto('/p/fixture');
  const matrix=page.locator('.script-quality');
  await matrix.getByRole('button',{name:'第 2 集，未通过'}).click();
  await matrix.getByRole('button',{name:'其他检查，通过'}).click();
  const checks=(fixture.stages[0] as any).review_artifacts.quality_checks.episode_checks[1].checks;
  checks.splice(1);
  await expect(matrix.getByRole('button',{name:'时长，未通过'})).toHaveAttribute('aria-pressed','true',{timeout:12000});
  await expect(matrix.getByText('超出目标',{exact:true})).toBeVisible();
});

test('无效集数和空剧本安全回退',async({page})=>{
  const fixture=state('drama_script','short_drama_script',{episodes:[{ep:1,scenes:[]}]});
  await open(page,fixture);
  await page.goto('/p/fixture?static=1&episode=999');
  await expect(page.getByRole('heading',{name:'第 1 集',exact:true})).toBeVisible();
  await open(page,state('drama_script','short_drama_script',{episodes:[]}));
  await expect(page.getByText('暂无剧本内容。',{exact:true})).toBeVisible();
});

test('分镜按实体地点显示对应光线', async ({ page }) => {
  const board = { episodes: [{ ep: 1, segments: [{ id:'E01-01',sceneIndex:1,locationId:'study',ambientMotion:'静',cuts:[{seconds:3,camera:'Static Shot',locationId:'study',frame:'画面'}] }] }] };
  const fixture = state('storyboard','short_drama_storyboard',board);
  fixture.artifacts.short_drama_staging = {scenes:[{ep:1,scene:1,sceneId:'S01',locationId:'hall',lighting:'花厅光',lightingDetail:'花厅吊灯'}],locations:[{sceneId:'S01',locationId:'study',lighting:'书房光',lightingDetail:'书房台灯'}]};
  fixture.artifacts.short_drama_art = {scenes:[{id:'S01',lighting:['花厅光'],locations:[{location_id:'study',lighting:['书房光']}]}]};
  await open(page,fixture);
  const lighting=page.locator('[data-field="lighting"]');await expect(lighting).toContainText('书房光');await expect(lighting).toContainText('书房台灯');await expect(lighting).not.toContainText('花厅');
});

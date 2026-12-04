import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

function state(stage: string, name: string, data: object, pipeline = 'short-drama') {
  return { project_id:'fixture', title:'示例短剧', pipeline:{pipeline_type:pipeline}, has_pipeline_state:true,
    stages:[{name:stage,status:'awaiting_human',produces:[name],artifacts:{[name]:data},report_path:'artifacts/report.html'}],
    artifacts:{[name]:data},storyboard:null,media:{renders:[],snapshots:[],music:[]},events:[],character_images:{} };
}
async function open(page:Page, fixture:object) {
  await page.route('**/api/project/fixture/state',route=>route.fulfill({json:fixture}));
  await page.goto('/p/fixture?static=1');
}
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
test('其他流程仍保留原有报告',async({page})=>{
  await open(page,state('idea','brief',{hook:'原流程'},'cinematic'));
  await expect(page.locator('iframe')).toHaveCount(1);
});
test('真实大纲展示分集钩子、人物场景矩阵和所有分集',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  await open(page,state('adaptation','short_drama_outline',example));
  await expect(page.getByRole('heading',{name:'每集调度矩阵',exact:true})).toBeVisible();
  await expect(page.getByText(example.episodes[0].hook,{exact:false}).first()).toBeVisible();
  await expect(page.getByText(example.episodes.at(-1).synopsis,{exact:true})).toBeVisible();
});
test('改编大纲保留原 HTML 报告的主要栏目与质量门',async({page})=>{
  const example=JSON.parse(await readFile('../skills/short-drama/upstream/novel-outline/examples/渡口-outline.json','utf8'));
  await open(page,state('adaptation','short_drama_outline',example));
  for(const heading of ['爽点节奏','场景概览','关键决策','每集调度矩阵','资产量折算','人物表','改编说明','质量门']) {
    await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  }
  await expect(page.getByRole('img',{name:'爽点节奏时间轴'})).toBeVisible();
  await expect(page.getByText(/质量门 14 \/ 14/)).toBeVisible();
  await expect(page.getByText('全部通过',{exact:true})).toBeVisible();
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
test('素材阶段展示当前检查点绑定的批次计划，并提示不可用资料',async({page})=>{
  const data=state('assets','asset_manifest',{assets:[]}) as any;
  data.stages[0].review_artifacts={shot_batch_plan:{shots:[{id:'E01-C01'}],cost:3}};
  data.stages[0].unavailable_review_artifacts=['sample_shot'];
  await open(page,data);
  await expect(page.getByText('视频生成批次计划')).toBeVisible();
  await expect(page.getByText('E01-C01',{exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('sample_shot');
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

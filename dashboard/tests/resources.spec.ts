import { test, expect } from '@playwright/test';

test('new registered resources appear without changing components', async ({page}) => {
  const state:any={project_id:'resources',title:'资源测试',pipeline:{pipeline_type:'animated-explainer'},has_pipeline_state:true,
    stages:[{name:'assets',status:'in_progress',artifacts:{},produces:[]}],artifacts:{},storyboard:null,media:{renders:[],snapshots:[]},events:[],
    resources:{version:1,items:[],issues:[]}};
  await page.route('**/api/project/resources/state',route=>route.fulfill({json:state}));
  await page.route('**/media/resources/**',route=>route.fulfill({status:404}));
  await page.goto('/p/resources?static=1');
  state.resources.items.push({id:'new-1',title:'新增留声机声音',stage:'assets',kind:'asset',media_type:'audio',path:'audio/new.wav',availability:'available',status:'待审阅',associations:{}});
  state.resources.items.push({id:'bad-1',title:'已损坏资源',stage:'assets',kind:'asset',media_type:'image',availability:'unavailable',unavailable_reason:'文件摘要不匹配',associations:{}});
  state.resources.items.push({id:'frame-1',title:'镜头构图方案',stage:'assets',kind:'review',media_type:'document',availability:'metadata',status:'待审阅',associations:{},details:{overlay:{background_path:'images/room.png',caption:'彩框为构图示意',regions:[null,{label:'无效范围',x:200,y:10,width:30,height:70},{label:'人物范围',x:50,y:10,width:30,height:70}]},gloves:'深棕手套待确认',preconditions:['需审阅构图']}});
  state.resources.items.push({id:'evidence',title:'身份基准兼容性核对',stage:'assets',kind:'review',media_type:'document',availability:'metadata',associations:{},details:{baseline_path:'assets/identity.png',baseline_sha256:'b'.repeat(64),source_style_checkpoint:{path:'history/checkpoint.json',sha256:'c'.repeat(64)},user_approved_reuse:true}});
  state.resources.items.push({id:'html',title:'审阅报告',stage:'assets',kind:'review',media_type:'document',path:'reviews/report.html',availability:'available',associations:{}});
  state.resources.items.push({id:'markdown',title:'审阅说明',stage:'assets',kind:'review',media_type:'document',path:'reviews/note.md',availability:'available',associations:{}});
  await page.reload();
  const area=page.getByRole('region',{name:'项目资源'});
  await expect(area.getByText('新增留声机声音')).toBeVisible();
  await expect(area.getByRole('article').filter({hasText:'新增留声机声音'}).getByText('待审阅')).toBeVisible();
  await expect(area.getByText('资源不可用：文件摘要不匹配')).toBeVisible();
  await expect(area.getByRole('img',{name:'镜头构图示意'})).toContainText('人物范围');
  await expect(area.getByText('无效范围')).toHaveCount(0);
  await expect(area.getByText('彩框为构图示意')).toBeVisible();
  await expect(area.getByText(/深棕手套待确认/)).toBeVisible();
  const evidence=area.getByRole('article').filter({hasText:'身份基准兼容性核对'});
  await expect(evidence.getByText('history/checkpoint.json')).toBeVisible();
  await expect(evidence.getByText('assets/identity.png')).toBeVisible();
  await expect(evidence.getByText('c'.repeat(64))).toBeVisible();
  await expect(evidence.getByText('b'.repeat(64))).toBeVisible();
  await expect(evidence.getByText('已记录同意复用')).toBeVisible();
  await expect(area.getByTitle('审阅报告预览')).toHaveAttribute('sandbox','');
  await expect(area.getByRole('article').filter({hasText:'审阅说明'}).getByRole('link',{name:'打开资源'})).toHaveAttribute('href','/media/resources/reviews/note.md');
});

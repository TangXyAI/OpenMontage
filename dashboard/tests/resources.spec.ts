import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

test('new registered resources appear without changing components', async ({page}) => {
  const state:any={project_id:'resources',title:'资源测试',pipeline:{pipeline_type:'animated-explainer'},has_pipeline_state:true,
    stages:[{name:'assets',status:'in_progress',artifacts:{},produces:[]}],artifacts:{},storyboard:null,media:{renders:[],snapshots:[]},events:[],
    resources:{version:1,items:[],issues:[]}};
  await page.route('**/api/project/resources/state',route=>route.fulfill({json:state}));
  await page.route('**/api/project/resources/resource-library',route=>route.fulfill({json:{characters:[],scenes:[],props:[],wardrobe:[],other:state.resources.items,diagnostics:[]}}));
  await page.route('**/media/resources/**',route=>route.fulfill({status:404}));
  await page.goto('/p/resources?static=1');
  state.resources.items.push({id:'new-1',title:'新增留声机声音',stage:'assets',kind:'asset',media_type:'audio',path:'audio/new.wav',availability:'available',status:'待审阅',associations:{}});
  state.resources.items.push({id:'bad-1',title:'已损坏资源',stage:'assets',kind:'asset',media_type:'image',availability:'unavailable',unavailable_reason:'文件摘要不匹配',associations:{}});
  state.resources.items.push({id:'frame-1',title:'镜头构图方案',stage:'assets',kind:'review',media_type:'document',availability:'metadata',status:'待审阅',associations:{},details:{overlay:{background_path:'images/room.png',caption:'彩框为构图示意',regions:[null,{label:'无效范围',x:200,y:10,width:30,height:70},{label:'人物范围',x:50,y:10,width:30,height:70}]},gloves:'深棕手套待确认',preconditions:['需审阅构图']}});
  state.resources.items.push({id:'evidence',title:'身份基准兼容性核对',stage:'assets',kind:'review',media_type:'document',availability:'metadata',associations:{},details:{baseline_path:'assets/identity.png',baseline_sha256:'b'.repeat(64),source_style_checkpoint:{path:'history/checkpoint.json',sha256:'c'.repeat(64)},user_approved_reuse:true}});
  state.resources.items.push({id:'html',title:'审阅报告',stage:'assets',kind:'review',media_type:'document',path:'reviews/report.html',availability:'available',associations:{}});
  state.resources.items.push({id:'markdown',title:'审阅说明',stage:'assets',kind:'review',media_type:'document',path:'reviews/note.md',availability:'available',associations:{}});
  state.resources.items.push({id:'conflict',title:'关联冲突素材',stage:'assets',kind:'asset',media_type:'document',availability:'metadata',associations:{},association_note:'镜头关联记录有冲突，未自动关联。',association_origin:{type:'conflict',sources:['plan-a','plan-b']}});
  state.resources.items.push({id:'image-plan',title:'首帧图片计划',stage:'assets',kind:'review',media_type:'document',availability:'metadata',associations:{},field_labels:{novel_field:'现场备注'},field_order:['novel_field'],details:{status:'计划草稿',first_sample:{count:1,provider:'内置',model:'未披露',aspect_ratio:'16:9',inputs:[{role:'车内环境',path:'images/room.png'},{role:'人物身份',path:'images/person.png'}]},novel_field:{threshold:0,verified:false,note:'未来新增字段'},new_list:['新值一','新值二',...Array.from({length:8},(_,i)=>`其他值${i}`)],new_long_text:'长文本'.repeat(200)}});
  await page.reload();
  await page.getByRole('link',{name:'项目资源'}).click();
  await page.getByRole('button',{name:/其他/}).click();
  const area=page.getByRole('region',{name:'其他资料'});
  await expect(area.getByText('新增留声机声音')).toBeVisible();
  await expect(area.getByRole('article').filter({hasText:'新增留声机声音'}).getByText('待审阅')).toBeVisible();
  await expect(area.getByText('资源不可用：文件摘要不匹配')).toBeVisible();
  await expect(area.getByRole('img',{name:'镜头构图示意'})).toContainText('人物范围');
  await expect(area.getByRole('img',{name:'镜头构图示意'}).getByText('无效范围')).toHaveCount(0);
  await expect(area.locator('figcaption').getByText('彩框为构图示意')).toBeVisible();
  await expect(area.getByText(/深棕手套待确认/)).toBeVisible();
  const evidence=area.getByRole('article').filter({hasText:'身份基准兼容性核对'});
  await expect(evidence.getByText('history/checkpoint.json')).toBeVisible();
  await expect(evidence.getByText('assets/identity.png')).toBeVisible();
  await expect(evidence.getByText('c'.repeat(64))).toBeVisible();
  await expect(evidence.getByText('b'.repeat(64))).toBeVisible();
  await expect(evidence.getByText('已记录同意复用')).toBeVisible();
  await expect(area.getByTitle('审阅报告预览')).toHaveAttribute('sandbox','');
  await expect(area.getByRole('article').filter({hasText:'审阅说明'}).getByRole('link',{name:'打开资源'})).toHaveAttribute('href','/media/resources/reviews/note.md');
  const conflict=area.getByRole('article').filter({hasText:'关联冲突素材'});
  await expect(conflict.getByText('镜头关联记录有冲突，未自动关联。')).toBeVisible();
  await expect(conflict.getByRole('region',{name:'镜头关联依据'}).getByText('plan-a',{exact:true})).toBeVisible();
  await expect(area.getByRole('list',{name:'参考图输入顺序'})).toContainText('车内环境');
  await expect(area.getByRole('list',{name:'参考图输入顺序'})).toContainText('人物身份');
  const plan=area.getByRole('article').filter({hasText:'首帧图片计划'});
  await expect(plan.getByRole('region',{name:'现场备注'})).toBeVisible();
  await expect(plan.getByText('未来新增字段',{exact:true})).toBeVisible();
  await expect(plan.getByText('新值一',{exact:true})).toBeVisible();
  await expect(plan.getByText('0',{exact:true})).toBeVisible();
  await expect(plan.getByText('否',{exact:true})).toBeVisible();
  await expect(plan.locator('.resource-fields').first().locator(':scope > .resource-field').first()).toHaveAttribute('aria-label','现场备注');
  await plan.getByText('另外 2 项',{exact:true}).click();
  await expect(plan.getByText('其他值7',{exact:true})).toBeVisible();
  await plan.getByText('new_long_text',{exact:true}).click();
  await expect(plan.getByText('长文本'.repeat(200),{exact:true})).toBeVisible();
});

test('新资源和未知结构无需刷新或修改组件即可出现', async ({page}) => {
  const files=['../src/board/Resources.tsx','../src/board/StructuredResourceFields.tsx','../src/board/VisualDesignWorkspace.tsx'];
  const hashes=()=>files.map(file=>createHash('sha256').update(readFileSync(new URL(file,import.meta.url))).digest('hex'));
  const before=hashes();
  const state:any={project_id:'resources',title:'资源测试',pipeline:{pipeline_type:'animated-explainer'},has_pipeline_state:true,
    stages:[{name:'assets',status:'in_progress',artifacts:{},produces:[]}],artifacts:{},storyboard:null,media:{renders:[],snapshots:[]},events:[],
    resources:{version:1,items:[{id:'existing',title:'已有记录',stage:'assets',kind:'review',media_type:'document',availability:'metadata',associations:{},details:{}}],issues:[]}};
  await page.route('**/api/project/resources/state',route=>route.fulfill({json:state}));
  await page.route('**/api/project/resources/resource-library',route=>route.fulfill({json:{characters:[],scenes:[],props:[],wardrobe:[],other:state.resources.items,diagnostics:[]}}));
  let navigations=0;page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigations++;});
  await page.goto('/p/resources/resources');
  await page.getByRole('button',{name:/其他/}).click();
  await expect(page.getByRole('heading',{name:'已有记录'})).toBeVisible();
  const initialNavigations=navigations;
  state.resources.items.push({id:'new-unseen',title:'未预设的新资源',stage:'assets',kind:'review',media_type:'document',availability:'metadata',associations:{},field_labels:{unseen_section:'新资料'},details:{unseen_section:{alpha:'新内容',number:0,complete:false},unseen_array:['第一项','第二项']}});
  const card=page.getByRole('article').filter({has:page.getByRole('heading',{name:'未预设的新资源'})});
  await expect(card.getByRole('region',{name:'新资料'}).getByText('新内容',{exact:true})).toBeVisible({timeout:12000});
  await expect(card.getByText('第二项',{exact:true})).toBeVisible();
  await expect(card.getByText('0',{exact:true})).toBeVisible();
  await expect(card.getByText('否',{exact:true})).toBeVisible();
  expect(navigations).toBe(initialNavigations);
  expect(hashes()).toEqual(before);
});

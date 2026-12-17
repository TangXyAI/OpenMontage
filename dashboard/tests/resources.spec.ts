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
  await page.reload();
  const area=page.getByRole('region',{name:'项目资源'});
  await expect(area.getByText('新增留声机声音')).toBeVisible();
  await expect(area.getByText('待审阅')).toBeVisible();
  await expect(area.getByText('资源不可用：文件摘要不匹配')).toBeVisible();
});

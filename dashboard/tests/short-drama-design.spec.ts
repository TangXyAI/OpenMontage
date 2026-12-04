import { test, expect, type Page } from '@playwright/test';

const screenplay={episodes:[
  {ep:1,scenes:[{sceneId:'S01',flow:[{action:'她推开了门。'},{speaker:'C01',line:'有人吗？'}]}]},
  {ep:2,scenes:[{sceneId:'S01',flow:[{action:'电话响了。'}]}]},
]};
const state={project_id:'fixture',title:'故事测试',pipeline:{pipeline_type:'short-drama'},has_pipeline_state:true,
  stages:[
    {name:'idea',status:'awaiting_human',produces:['brief'],artifacts:{brief:{hook:'一封来自未来的信。'}}},
    {name:'drama_script',status:'completed',produces:['short_drama_script'],artifacts:{short_drama_script:screenplay}},
    {name:'storyboard',status:'pending',produces:['short_drama_storyboard'],artifacts:{}},
  ],artifacts:{short_drama_outline:{characters:[{id:'C01',name:'林岚'}],scenes:[{id:'S01',name:'值班室'}]}},
  storyboard:null,media:{renders:[],snapshots:[],music:[]},events:[],character_images:{}};
async function open(page:Page){await page.route('**/api/project/fixture/state',r=>r.fulfill({json:state}));await page.goto('/p/fixture?static=1');}

test('中文阶段导航和分集剧本可切换',async({page})=>{
  await open(page);
  await expect(page.getByRole('heading',{name:'创意需求'})).toBeVisible();
  await expect(page.getByText('一封来自未来的信。',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/分集剧本/}).click();
  await expect(page.getByRole('heading',{name:'分集剧本'})).toBeVisible();
  await expect(page.locator('.script-dialogue').getByText('林岚',{exact:true})).toBeVisible();
  await expect(page.getByText('她推开了门。')).toBeVisible();
  await page.getByRole('button',{name:'第 2 集'}).click();
  await expect(page.getByText('电话响了。')).toBeVisible();
  await expect(page.getByRole('button',{name:'第 2 集'})).toHaveAttribute('aria-pressed','true');
});

test('深浅主题及窄屏横竖布局保持可读',async({page})=>{
  await page.setViewportSize({width:375,height:812});await open(page);
  await expect(page.getByRole('heading',{name:'创意需求'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'切换到浅色主题'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.setViewportSize({width:812,height:375});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'切换到深色主题'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
});

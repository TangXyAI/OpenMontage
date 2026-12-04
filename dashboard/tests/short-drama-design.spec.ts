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

const allStages=['idea','adaptation','characters','art','drama_script','proposal','reference_assets','staging','storyboard','assets','drama_edit','drama_compose'];
async function openFullProject(page:Page,extra=false){
  const statuses=['completed','awaiting_human','in_progress','failed'];
  const stages=allStages.map((name,i)=>({name,status:statuses[i]||'pending',produces:[],artifacts:{}}));
  if(extra)stages.push({name:'extra_review',status:'pending',produces:[],artifacts:{}});
  await page.route('**/api/project/fixture/state',r=>r.fulfill({json:{...state,stages}}));
  await page.goto('/p/fixture?static=1');
}

test('阶段导航在宽屏全部显示在一行，窄屏换行且可以切换',async({page})=>{
  await page.setViewportSize({width:1440,height:900});await openFullProject(page);
  const nav=page.getByRole('navigation',{name:'制作阶段'});
  const buttons=nav.getByRole('button');
  await expect(buttons).toHaveCount(12);
  const bounds=await buttons.evaluateAll(items=>items.map(item=>{const r=item.getBoundingClientRect();return {x:r.x,right:r.right,y:r.y};}));
  expect(new Set(bounds.map(rect=>rect.y)).size).toBe(1);
  expect(bounds.every(rect=>rect.x>=0&&rect.right<=1440)).toBe(true);
  await expect(nav.getByRole('button',{name:/创意需求.*已完成/})).toBeVisible();
  await expect(nav.getByRole('button',{name:/改编大纲.*待审阅/})).toBeVisible();
  await expect(page.getByText('1 / 12',{exact:true})).toBeVisible();
  await page.setViewportSize({width:375,height:812});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const button of await buttons.all())await expect(button).toBeInViewport();
  await nav.getByRole('button',{name:/成片与审查/}).click();
  await expect(page.getByRole('heading',{name:'成片与审查'})).toBeVisible();
});

test('制作记录默认收起，打开后可以通过 Escape 和遮罩关闭',async({page})=>{
  await openFullProject(page);
  const trigger=page.getByRole('button',{name:'制作记录'});
  await expect(page.getByRole('dialog',{name:'制作记录'})).toHaveCount(0);
  await trigger.click();
  await expect(page.getByRole('dialog',{name:'制作记录'})).toBeVisible();
  await expect(page.getByText('制作决策',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog',{name:'制作记录'})).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.locator('.studio-drawer-overlay').click({position:{x:10,y:200}});
  await expect(page.getByRole('dialog',{name:'制作记录'})).toHaveCount(0);
});

test('额外阶段不会被顶部导航截断',async({page})=>{
  await page.setViewportSize({width:375,height:812});await openFullProject(page,true);
  const nav=page.getByRole('navigation',{name:'制作阶段'});
  await expect(nav.getByRole('button')).toHaveCount(13);
  await expect(nav.getByRole('button',{name:/extra review/})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('浅色主题中各阶段状态线均可辨认',async({page})=>{
  await openFullProject(page);
  await page.getByRole('button',{name:'切换到浅色主题'}).click();
  const contrasts=await page.locator('.studio-stage-state').evaluateAll(lines=>{
    const luminance=(color:string)=>{const rgb=color.match(/\d+/g)!.slice(0,3).map(Number).map(v=>{const n=v/255;return n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4;});return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];};
    const background=luminance(getComputedStyle(lines[0].closest('nav')!).backgroundColor);
    return lines.map(line=>{const foreground=luminance(getComputedStyle(line).backgroundColor);return (Math.max(background,foreground)+0.05)/(Math.min(background,foreground)+0.05);});
  });
  expect(contrasts.every(contrast=>contrast>=3)).toBe(true);
});

test('阶段状态可通过悬停提示和不同线长区分',async({page})=>{
  await openFullProject(page);
  const nav=page.getByRole('navigation',{name:'制作阶段'});
  await expect(nav.getByRole('button',{name:/创意需求/})).toHaveAttribute('title','已完成');
  await expect(nav.getByRole('button',{name:/改编大纲/})).toHaveAttribute('title','待审阅');
  const widths=await nav.locator('.studio-stage-state').evaluateAll(lines=>lines.slice(0,5).map(line=>line.getBoundingClientRect().width));
  expect(new Set(widths).size).toBe(5);
});

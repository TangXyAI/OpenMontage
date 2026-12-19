import { test, expect } from '@playwright/test';

test('人物及服装按层级查看，缺图保留占位', async ({page}) => {
  await page.route('**/api/project/demo/resource-library', route => route.fulfill({json:{characters:[{id:'C01',name:'苏',type:'主角',portrait:null,baseline:null,outfits:[{id:'o1',name:'旗袍',views:['portrait_front','portrait_side','full_body_front_headless','full_body_side_headless','full_body_back_headed'].map(role=>({role,path:null}))}]}],scenes:[],props:[],wardrobe:[],other:[],diagnostics:[]}}));
  await page.goto('/p/demo/resources?static=1&stage=visual_design');
  await expect(page.getByRole('heading',{name:'项目资源'})).toBeVisible();
  await page.getByRole('button',{name:/苏/}).click();
  await expect(page.getByText('全身身份基准')).toBeVisible();
  await page.getByRole('button',{name:'旗袍'}).click();
  await expect(page.getByText('含头背面全身')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('暂无图片')).toHaveCount(5);
  await page.keyboard.press('Escape');
  await expect(page.getByText('含头背面全身')).not.toBeVisible();
});

test('跨项目对象可明确关联，入口保留制作阶段', async ({page}) => {
  const state:any={project_id:'demo',title:'测试项目',pipeline:{pipeline_type:'animated-explainer'},has_pipeline_state:true,stages:[{name:'assets',status:'in_progress',artifacts:{},produces:[]}],artifacts:{},storyboard:null,media:{renders:[],snapshots:[]},events:[],resources:{items:[],issues:[]}};
  const library:any={characters:[],scenes:[{id:'foreign',name:'花园',data:{name:'花园'},revision:'a',media:[],linked:false}],props:[],wardrobe:[],other:[],diagnostics:[],binding_options:[{local_ref:{kind:'scene',id:'S01'},revision:'b',shared_id:'old'}]};
  await page.route('**/api/project/demo/state',route=>route.fulfill({json:state}));
  await page.route('**/api/project/demo/resource-library/bindings',async route=>{const body=route.request().postDataJSON();expect(body.local_ref.id).toBe('S01');expect(body.shared_id).toBe('foreign');library.scenes[0].linked=true;await route.fulfill({json:{ok:true}});});
  await page.route('**/api/project/demo/resource-library',route=>route.fulfill({json:library}));
  await page.goto('/p/demo?static=1&stage=assets');
  await page.getByRole('link',{name:'项目资源'}).click();
  await page.getByRole('button',{name:/场景/}).click();
  await page.getByRole('button',{name:'花园'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('关联本项目资源').selectOption('0');
  await dialog.getByRole('button',{name:'引用到本项目'}).click();
  await expect(dialog.getByRole('button',{name:'引用到本项目'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('link',{name:'返回项目'}).click();
  await expect(page).toHaveURL(/stage=assets/);
});

test('人物弹窗在资源变化后更新状态', async ({page}) => {
  const roles=['portrait_front','portrait_side','full_body_front_headless','full_body_side_headless','full_body_back_headed'];
  const library:any={characters:[{id:'C01',name:'苏',type:'主角',outfits:[{id:'o1',name:'旧衣服',stale:false,views:roles.map(role=>({role,path:null}))}]}],scenes:[],props:[],wardrobe:[],other:[],diagnostics:[]};
  await page.route('**/api/project/demo/resource-library',route=>route.fulfill({json:library}));
  await page.goto('/p/demo/resources');
  await page.getByRole('button',{name:/苏/}).click();
  await page.getByRole('button',{name:'旧衣服'}).click();
  library.characters[0].outfits[0].name='新衣服'; library.characters[0].outfits[0].stale=true;
  await expect(page.getByRole('dialog').getByRole('heading',{name:'新衣服'})).toBeVisible({timeout:12000});
  await expect(page.getByRole('dialog').getByText('资源已更新，待重新核验')).toBeVisible();
});

test('道具状态资料在缺图时仍可查看', async ({page}) => {
  const library={characters:[],scenes:[],props:[{id:'prop-1',name:'印章',data:{states:[{name:'破损'}]},media:[],linked:true}],wardrobe:[],other:[],diagnostics:[]};
  await page.route('**/api/project/demo/resource-library',route=>route.fulfill({json:library}));
  await page.goto('/p/demo/resources?static=1');
  await page.getByRole('button',{name:/道具/}).click();
  await page.getByRole('button',{name:'印章'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('heading',{name:'状态资料'})).toBeVisible();
  await expect(dialog.locator('figcaption').getByText('破损',{exact:true})).toBeVisible();
  await expect(dialog.getByText('暂无图片')).toBeVisible();
});

test('资源详情查看归档历史且当前列表只显示当前版本', async ({page})=>{
  const library={characters:[],scenes:[{id:'resource-id',name:'周宅',data:{name:'当前场景'},revision:'new',media:[],linked:true}],props:[],wardrobe:[],other:[],diagnostics:[]};
  await page.route('**/api/project/demo/resource-library',route=>route.fulfill({json:library}));
  await page.route('**/api/project/demo/resource-library/resource-id/history',route=>route.fulfill({json:{history:[{revision:'old',at:'2026-12-18T01:00:00Z',available:true,data:{name:'原场景'},media:[]}]}}));
  await page.goto('/p/demo/resources?static=1'); await page.getByRole('button',{name:/场景/}).click();
  await expect(page.getByRole('button',{name:/周宅/})).toHaveCount(1); await page.getByRole('button',{name:/周宅/}).click();
  await page.getByRole('button',{name:'查看历史'}).click();
  await expect(page.locator('.library-history-entry > strong').getByText('原场景')).toBeVisible();
});

test('人物与普通素材可查看项目归档历史', async ({page})=>{
  const library:any={characters:[{id:'C01',name:'甲',type:'主角',outfits:[]}],scenes:[],props:[],wardrobe:[],other:[{id:'asset-1',title:'旧式素材',kind:'asset',availability:'metadata',associations:{}}],diagnostics:[]};
  await page.route('**/api/project/demo/resource-library',route=>route.fulfill({json:library}));
  await page.route('**/api/project/demo/resource-library/project-history?*',route=>{const kind=new URL(route.request().url()).searchParams.get('kind');return route.fulfill({json:{history:[{revision:'old',snapshot:'snap',at:null,available:true,data:{name:kind==='character'?'旧人物':'旧素材'},media:[]}]}});});
  await page.goto('/p/demo/resources?static=1'); await page.getByRole('button',{name:/甲/}).click();
  await page.getByRole('dialog').getByRole('button',{name:'查看历史'}).click(); await expect(page.getByRole('dialog').locator('.library-history-entry > strong')).toHaveText('旧人物');
  await page.keyboard.press('Escape'); await page.getByRole('button',{name:/其他/}).click();
  const asset=page.getByRole('article').filter({hasText:'旧式素材'}); await asset.getByRole('button',{name:'查看历史'}).click(); await expect(asset.locator('.library-history-entry > strong')).toHaveText('旧素材');
});

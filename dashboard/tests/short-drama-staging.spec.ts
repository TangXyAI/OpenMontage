import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const document = {source:'短剧',locations:[{sceneId:'S01',name:'值班室',referenceImagePath:'assets/images/scene.png',items:[{name:'椅子',on:true,round:false,plan:[.2,.2,.4,.4],box:[.2,.2,.4,.4]},{name:'桌子',on:false,round:false,plan:[.6,.6,.8,.8],box:[.6,.6,.8,.8]}]}],scenes:[{ep:1,scene:1,sceneId:'S01',cast:[{id:'C01',name:'林岚'}],places:[{id:'C01',name:'林岚',present:true,item:'椅子',side:'on',along:.5,posture:'sit',facing:'north'}],extras:0,extrasWhere:null}]};
test('开发服务器允许读取共享调度核心',async({request})=>{
  const path=fileURLToPath(new URL('../../skills/short-drama/upstream/novel-staging/scripts/staging-core.mjs',import.meta.url));
  const response=await request.get(`/@fs${path}`);
  expect(response.status()).toBe(200);
});
async function open(page:Page,doc:object=document) {
  const state={project_id:'fixture',title:'短剧',pipeline:{pipeline_type:'short-drama'},has_pipeline_state:true,stages:[{name:'staging',status:'awaiting_human',produces:['short_drama_staging'],artifacts:{short_drama_staging:doc}}],artifacts:{},storyboard:null,media:{renders:[],snapshots:[],music:[]},events:[],character_images:{}};
  await page.route('**/api/project/fixture/state',r=>r.fulfill({json:state}));
  await page.route('**/media/**',r=>r.fulfill({status:404}));
  await page.goto('/p/fixture?static=1');
}
test('调度修改在本地保存并导出，不写入项目',async({page})=>{
  let writes=0;page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes++;});
  await open(page);
  await page.getByLabel('林岚姿态').selectOption('stand');
  await page.getByLabel('林岚朝向').selectOption('east');
  await page.getByLabel('群演人数').fill('2');
  await page.getByLabel('群演位置').fill('门口');
  await page.reload();
  await expect(page.getByLabel('林岚朝向')).toHaveValue('east');
  await expect(page.getByLabel('群演位置')).toHaveValue('门口');
  await expect(page.getByText(/林岚站在椅子上，面朝东/)).toBeVisible();
  const promise=page.waitForEvent('download');await page.getByRole('button',{name:'导出调度 JSON'}).click();
  const download=await promise;const path=await download.path();const exported=JSON.parse(await readFile(path!,'utf8'));
  expect(exported.scenes[0].places[0].facing).toBe('east');expect(exported.scenes[0].extras).toBe(2);expect(writes).toBe(0);
});
test('旧草稿与新源版本隔离',async({page})=>{
  await open(page);await page.getByLabel('林岚朝向').selectOption('west');
  await page.unroute('**/api/project/fixture/state');
  await open(page,{...document,source:'更新后的短剧'});
  await expect(page.getByRole('alert')).toContainText('场景源数据已变化');
  await expect(page.getByRole('button',{name:'导出旧草稿'})).toBeVisible();
  await page.getByRole('button',{name:'放弃旧草稿'}).click();
  await expect(page.getByLabel('林岚朝向')).toHaveValue('north');
});
test('拖动人物到物件旁更新站位',async({page})=>{
  await open(page);
  const plan=page.getByLabel('场面俯视平面');const box=await plan.boundingBox();
  if(!box)throw new Error('缺少平面');
  await page.getByLabel('林岚站位').hover();await page.mouse.down();await page.mouse.move(box.x+box.width*.7,box.y+box.height*.57);await page.mouse.up();
  await expect(page.locator('p').filter({hasText:/林岚.*桌子/})).toBeVisible();
});
test('可用表单调整站位而无需拖动',async({page})=>{
  await open(page);
  await page.getByLabel('林岚物件').selectOption('桌子');
  await page.getByLabel('林岚位置').selectOption('east');
  await expect(page.locator('p').filter({hasText:/林岚.*桌子东侧/})).toBeVisible();
});
test('人物标记的箭头随朝向变化并在刷新后保持',async({page})=>{
  await open(page);
  const person=page.getByLabel('林岚站位');
  const arrow=person.locator('.staging-facing');
  for(const [direction,angle] of [['north',0],['northeast',45],['east',90],['southeast',135],['south',180],['southwest',225],['west',270],['northwest',315]] as const){
    await page.getByLabel('林岚朝向').selectOption(direction);
    await expect(arrow).toHaveAttribute('data-facing',direction);
    await expect(arrow).toHaveAttribute('transform',new RegExp(`rotate\\(${angle}\\)$`));
  }
  await page.reload();
  await expect(page.getByLabel('林岚站位').locator('.staging-facing')).toHaveAttribute('data-facing','northwest');
  await expect(page.getByLabel('林岚站位')).toHaveAttribute('aria-description','朝向西北');
});
test('圆形场景物件使用圆形显示',async({page})=>{
  const doc=structuredClone(document);doc.locations[0].items[0].round=true;
  await open(page,doc);
  await expect(page.locator('svg.staging-plan ellipse')).toHaveCount(1);
});

import { test, expect, type Page } from '@playwright/test';

const cases = [
  ['research','research_brief',{topic:'Test Topic',sources:[{}],angles_discovered:[{title:'Research angle'}]},'Research angle'],
  ['idea','brief',{hook:'Did you know?',target_platform:'youtube',key_points:['Key point']},'Did you know?'],
  ['proposal','proposal_packet',{selected_concept:{concept_id:'a',rationale:'Why selected'},concept_options:[{id:'a',title:'Chosen concept'}],production_plan:{render_runtime:'hyperframes'},cost_estimate:{total_estimated_usd:2}},'Chosen concept'],
  ['script','script',{title:'Script title',sections:[{id:'s1',text:'Hello world'}]},'Hello world'],
  ['scene_plan','scene_plan',{scenes:[{id:'sc1',description:'Host on camera',end_seconds:8}]},'Host on camera'],
  ['assets','asset_manifest',{assets:[{id:'asset-1',type:'image'}],total_cost_usd:2},'asset-1'],
  ['edit','edit_decisions',{cuts:[{id:'cut-1'}]},'cut-1'],
  ['compose','render_report',{outputs:[{path:'renders/output.mp4'}]},'renders/output.mp4'],
  ['publish','publish_log',{entries:[{platform:'youtube',status:'ready'}]},'youtube'],
] as const;
function stateFor(stage:string,name:string,artifact:object) {
  return {project_id:'fixture',title:'Fixture',pipeline:{pipeline_type:'cinematic'},has_pipeline_state:true,stages:[{name:stage,status:'awaiting_human',produces:[name],artifacts:{[name]:artifact},history_entries:[{timestamp:'2026-01-01T00:00:00Z',status:'in_progress'},{timestamp:'2026-01-01T00:00:10Z',status:'awaiting_human'}],review:{decision:'pass',summary:'Ready',findings:[{severity:'suggestion',title:'Check',description:'Detail'}]}}],artifacts:{[name]:artifact},storyboard:null,media:{renders:[],snapshots:[],music:[]},events:[],character_images:{}};
}
async function mock(page:Page,state:object) {
  await page.route('**/api/project/fixture/state',route=>route.fulfill({json:state}));
  await page.route('**/api/projects',route=>route.fulfill({json:[]}));
}
for (const [stage,name,artifact,text] of cases) test(`review gate: ${stage}`,async({page})=>{
  await mock(page,stateFor(stage,name,artifact));await page.goto('/p/fixture?static=1');
  await expect(page.getByText(text,{exact:false}).first()).toBeVisible();
  await expect(page.getByText('等待审阅。',{exact:false})).toBeVisible();
  await page.getByText('审阅意见').click();await expect(page.getByText('Detail',{exact:true})).toBeVisible();
  await expect(page.locator(`[data-artifact="${name}"]`)).toBeVisible();
});
test('theme persists, replay scrubs and static navigation remains static',async({page})=>{
  await mock(page,stateFor('script','script',{title:'Script',sections:[{text:'Hello'}]}));
  await page.goto('/p/fixture?static=1');await page.getByRole('button',{name:'切换到浅色主题'}).click();await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.getByRole('button',{name:'回放制作过程'}).click();await page.getByRole('button',{name:'暂停回放'}).click();await page.getByRole('slider',{name:'回放时间'}).focus();await page.keyboard.press('End');await expect(page.getByRole('button',{name:'返回待审阅阶段'})).toBeVisible();await page.getByRole('button',{name:'返回实时'}).click();
  await expect(page.getByRole('link',{name:'返回项目库'})).toHaveAttribute('href','/?static=1');
});
test('character search, graph, copy prompts and export remain available',async({page})=>{
  const cast={summary:'Cast',characters:[{id:'one',name:'Ada',aliases:['A'],oneLiner:'Hero',persona:{personality:['Brave'],relationships:[{name:'Bo',relation:'friend'}]},image:{prompt:'Picture prompt'}},{id:'two',name:'Bo',persona:{relationships:[]}}]};
  await mock(page,stateFor('characters','short_drama_characters',cast));await page.goto('/p/fixture?static=1');
  await page.getByRole('textbox',{name:'搜索角色'}).fill('Ada');await expect(page.getByText('Hero',{exact:false}).first()).toBeVisible();
  await page.getByText('出图提示词 · 英文').click();await expect(page.getByText('Picture prompt',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'关系图谱'}).click();await expect(page.getByRole('group',{name:'人物关系图'})).toBeVisible();await expect(page.getByText('Ada — Bo')).toBeVisible();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出 JSON'}).click();expect((await download).suggestedFilename()).toBe('characters.json');
});
test('人物列表只显示姓名和已有分档',async({page})=>{
  const cast={characters:[{id:'a',name:'Ada',importance:'protagonist',oneLiner:'勇敢的船长'},{id:'b',name:'Bo',importance:'supporting',oneLiner:'神秘的旅人'},{id:'c',name:'Chi',oneLiner:'未知人物'}]};
  await mock(page,stateFor('characters','short_drama_characters',cast));await page.goto('/p/fixture?static=1');
  const list=page.locator('.character-layout > aside');
  await expect(list.getByRole('group',{name:'主角'}).getByRole('button',{name:'Ada'})).toBeVisible();
  const row=list.getByRole('button',{name:'Ada'});
  for(const width of [1280,375]){
    await page.setViewportSize({width,height:800});
    const nameBox=await row.locator('b').boundingBox(),starBox=await row.locator('svg').boundingBox();
    expect(nameBox!.y+nameBox!.height).toBeGreaterThan(starBox!.y);
    expect(starBox!.x).toBeGreaterThanOrEqual(nameBox!.x+nameBox!.width);
    expect(Math.abs((nameBox!.y+nameBox!.height/2)-(starBox!.y+starBox!.height/2))).toBeLessThan(1);
  }
  await expect(list.getByRole('group',{name:'配角'}).getByRole('button',{name:'Bo'})).toBeVisible();
  await expect(list.getByRole('group',{name:'未分类'}).getByRole('button',{name:'Chi'})).toBeVisible();
  await expect(list.getByRole('button',{name:'Ada'}).locator('svg')).toHaveClass(/character-star/);
  await expect(list.getByRole('button',{name:'Bo'}).locator('svg')).toHaveCount(0);
  await expect(list).not.toContainText('勇敢的船长');
  await expect(page.locator('.character-layout > div').getByText('勇敢的船长')).toBeVisible();
  await list.getByRole('button',{name:'Bo'}).click();
  await expect(page.locator('.character-layout > div').getByText('神秘的旅人')).toBeVisible();
  await page.getByRole('textbox',{name:'搜索角色'}).fill('未知人物');
  await expect(list.getByRole('button',{name:'Chi',exact:true})).toBeVisible();
});
test('mobile layout stays inside viewport',async({page})=>{
  await page.setViewportSize({width:375,height:812});await mock(page,stateFor('idea','brief',{hook:'A long title'}));await page.goto('/p/fixture?static=1');await page.waitForSelector('.stage');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('switching from a missing thumbnail to a valid take restores the image',async({page})=>{
  const state=stateFor('assets','asset_manifest',{assets:[]}) as any;
  state.storyboard={scenes:[{id:'sc1',description:'Shot description',visual:{type:'image',exists:true,path:'missing.png'},takes:[{id:'bad',type:'image',exists:true,path:'missing.png'},{id:'good',type:'image',exists:true,path:'good.png'}],audio:[],required_assets:[]}]};
  await mock(page,state);await page.route('**/thumb/fixture/missing.png',r=>r.fulfill({status:404}));await page.route('**/thumb/fixture/good.png',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'}));
  await page.goto('/p/fixture?static=1');await expect(page.getByText('Shot description').first()).toBeVisible();await page.getByRole('button',{name:'预览 good'}).click();await expect(page.locator('.scene-media img')).toBeVisible();
});
test('take selection survives leaving and returning to its stage',async({page})=>{
  const state=stateFor('assets','asset_manifest',{assets:[]}) as any;
  state.stages.push({name:'script',status:'completed',produces:[],artifacts:{}});
  state.storyboard={scenes:[{id:'sc1',description:'Shot',visual:{type:'image',exists:true,path:'a.png'},takes:[{id:'a',type:'image',exists:true,path:'a.png'},{id:'b',type:'image',exists:true,path:'b.png'}],audio:[],required_assets:[]}]};
  await mock(page,state);await page.route('**/thumb/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'}));await page.goto('/p/fixture?static=1');
  await page.getByRole('button',{name:'预览 b'}).click();await page.getByRole('button',{name:'script completed'}).click();await page.getByRole('button',{name:'assets awaiting human'}).click();
  await expect(page.getByRole('button',{name:'预览 b'})).toHaveAttribute('aria-pressed','true');
});
test('live refresh preserves the initially selected stage when active status moves',async({page})=>{
  await page.addInitScript(()=>{class MockEvents {onopen:((e:Event)=>void)|null=null;onmessage:((e:MessageEvent)=>void)|null=null;onerror=null;constructor(){(window as any).__events=this;setTimeout(()=>this.onopen?.(new Event('open')),0);}close(){}};(window as any).EventSource=MockEvents;});
  let data=stateFor('idea','brief',{hook:'First stage'}) as any;
  data.stages.push({name:'script',status:'pending',produces:['script'],artifacts:{},history_entries:[]});
  await page.route('**/api/project/fixture/state',r=>r.fulfill({json:data}));await page.goto('/p/fixture');
  await expect(page.getByRole('button',{name:'idea awaiting human'})).toHaveAttribute('aria-pressed','true');
  data={...data,stages:[{...data.stages[0],status:'completed'},{...data.stages[1],status:'awaiting_human'}]};
  await page.evaluate(()=>(window as any).__events.onmessage(new MessageEvent('message',{data:JSON.stringify({type:'change'})})));
  await expect(page.getByRole('button',{name:'idea completed'})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'返回待审阅阶段'})).toBeVisible();
});
test('missing stage artifact and skipped gate are explained without modifying state',async({page})=>{
  const state=stateFor('assets','asset_manifest',{}) as any; state.stages[0].artifacts={}; state.stages[0].gate_skipped=true;state.stages[0].versions=3;
  await mock(page,state);let writes=0;page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes++;});await page.goto('/p/fixture?static=1');
  await expect(page.getByText('暂无可查看的阶段产物。')).toBeVisible();await expect(page.getByText(/已跳过审阅关卡/)).toBeVisible();await expect(page.getByText(/版本 3/)).toBeVisible();expect(writes).toBe(0);
});
test('series status aggregates members rather than only the cover project',async({page})=>{
  await page.route('**/api/projects',r=>r.fulfill({json:[{project_id:'one',title:'One',series:'Show',poster:'cover.png',live:false,stage_states:[]},{project_id:'two',title:'Two',series:'Show',live:true,awaiting_human:true,stage_states:[]}]}));
  await page.route('**/thumb/**',r=>r.fulfill({status:404}));await page.goto('/?static=1');await expect(page.getByText('LIVE',{exact:false}).last()).toBeVisible();await expect(page.getByText('等待审阅',{exact:false})).toBeVisible();await page.getByRole('link',{name:/Show/}).click();await expect(page.getByText('One',{exact:true})).toBeVisible();await expect(page.getByText('Two',{exact:true})).toBeVisible();
});
test('decision revisions and budget report the current choice',async({page})=>{
  const state=stateFor('idea','brief',{hook:'A'}) as any;state.cost={total_spent_usd:9,budget_remaining_usd:1};state.artifacts.decision_log={decisions:[{category:'voice',subject:'Narrator',selected:'a'},{category:'model',subject:'Model',selected:'x'},{category:'voice',subject:'Narrator',selected:'b',options_considered:[{option_id:'b',label:'Second voice'}]}]};
  await mock(page,state);await page.goto('/p/fixture?static=1');await expect(page.getByText('Second voice',{exact:false})).toBeVisible();await expect(page.getByText('已修订',{exact:false})).toBeVisible();await expect(page.getByRole('progressbar',{name:'预算使用率'})).toHaveAttribute('aria-valuenow','90');
});
test('custom pipeline artifacts render their details and fallback summaries',async({page})=>{
  await mock(page,stateFor('character_design','character_design',{characters:[{id:'ada',display_name:'Ada',silhouette_notes:'Round explorer with orange jacket'}]}));
  await page.goto('/p/fixture?static=1');await expect(page.getByText('Ada',{exact:true})).toBeVisible();await expect(page.getByText('Round explorer with orange jacket',{exact:true})).toBeVisible();
  await page.getByText('查看完整内容').click();await expect(page.locator('pre').filter({hasText:'silhouette_notes'})).toBeVisible();
});
test('missing pipeline state shows discovered snapshots without crashes',async({page})=>{
  const state=stateFor('assets','asset_manifest',{}) as any;state.has_pipeline_state=false;state.stages[0].status='pending';state.stages[0].artifacts={};state.media.snapshots=[{path:'shot.png'}];
  await mock(page,state);await page.route('**/thumb/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'}));await page.goto('/p/fixture?static=1');
  await expect(page.getByText('此项目没有检查点',{exact:false})).toBeVisible();await expect(page.getByRole('img',{name:'素材预览'})).toBeVisible();
});

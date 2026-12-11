import { test, expect, type Page } from '@playwright/test';

const fixturePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOIq1gBAAK2AX/CkPfYAAAAAElFTkSuQmCC', 'base64');

function visualDesignState() {
  const artifacts = {
    short_drama_characters: { characters: [{ id: 'C01', name: '沈知微', role: '主角' }] },
    short_drama_art: { scenes: [{ id: 'S01', name: '渡船', description: '木船' }] },
    short_drama_reference_assets: { scene_images: [
      { scene_id: 'S01', view_id: 'S01-V1', role: 'establishing', status: 'approved', approved: true, path: 'a.png', sha256: 'a'.repeat(64), anchor_inventory: [{ name: '门', count: 1 }] },
      { scene_id: 'S01', view_id: 'S01-V2', role: 'reverse_180', status: 'approved', approved: true, path: 'b.png', sha256: 'b'.repeat(64), visible_inventory: [{ name: '门', count: 1 }] },
    ], character_references: [] },
    short_drama_staging: { scenes: [{ ep: 1, scene: 1, sceneId: 'S01' }] },
    short_drama_storyboard: {
      locationViews: [
        { view_id: 'S01-V1', scene_id: 'S01', role: 'establishing', source: 'reference_assets', facing: '南', visible_elements: ['门'] },
        { view_id: 'S01-V2', scene_id: 'S01', role: 'reverse_180', source: 'derived', derived_from: 'S01-V1', facing: '北', visible_elements: ['窗'] },
      ],
      episodes: [{ ep: 1, segments: [
        { id: 'E01-01', sceneIndex: 1, narrativeSegmentId: 'E01-NS01', ambientMotion: '雾在动', cuts: [
          { seconds: 3, size: 'medium', camera: 'Static Shot', characters: ['C01'], outfit_context: '学生装', frame: 'f1', shot: 's1' },
          { seconds: 3, size: 'medium', camera: 'Static Shot', characters: ['C01'], locationViewId: 'S01-V2', frame: 'f2', shot: 's2', h3Prompt: '镜头提示词' },
        ] },
        { id: 'E01-02', sceneIndex: 1, narrativeSegmentId: 'E01-NS02', ambientMotion: '雾在动', cuts: [
          { seconds: 3, size: 'medium', camera: 'Static Shot', characters: ['C01'], locationViewId: 'S01-V1', frame: 'f3', shot: 's3' },
        ] },
      ] }],
    },
  };
  const shotOutline = { episodes: [{ ep: 1, segments: [{ id: 'E01-NS01', summary: '开场', beatRange: ['B01','B03'], approxSeconds: 9 }, { id: 'E01-NS02', summary: '推进', beatRange: ['B04','B05'], approxSeconds: 3 }] }] };
  // Script and outline live on the project artifacts, not the visual_design
  // checkpoint. The report drawer must still resolve them.
  const script = { episodes: [{ ep: 1, scenes: [{ sceneId: 'S01', lighting: '冷光', flow: [{ speaker: 'C01', line: '你来了。' }] }] }] };
  const outline = { characters: [{ id: 'C01', name: '沈知微' }], scenes: [{ id: 'S01', name: '渡船' }] };
  return { project_id: 'fixture', title: '视觉设计演示', pipeline: { pipeline_type: 'short-drama' }, has_pipeline_state: true,
    stages: [{ name: 'visual_design', status: 'awaiting_human', produces: Object.keys(artifacts), artifacts, report_path: '' }],
    artifacts: { ...artifacts, short_drama_shot_outline: shotOutline, short_drama_script: script, short_drama_outline: outline }, storyboard: null, media: { renders: [], snapshots: [], music: [] }, events: [], character_images: {} };
}

async function open(page: Page, state = visualDesignState()) {
  await page.route('**/api/project/fixture/state', route => route.fulfill({ json: state }));
  await page.route(/\/(?:media|thumb)\/fixture\//, route => route.fulfill({ contentType: 'image/png', body: fixturePng }));
  await page.goto('/p/fixture?static=1');
}

test('visual_design page shows coverage and shot canvas, not stacked reports', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: '筛选：未绑定机位' })).toBeVisible();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await expect(page.locator('.drama-report')).toHaveCount(0);
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.locator('.vd-shot-card').nth(1)).toHaveAttribute('aria-current', 'true');
});

test('selecting a shot shows its view, assets, and gaps', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  await expect(inspector.getByText('S01-V2')).toBeVisible();
  await expect(inspector.getByText('reverse_180')).toBeVisible();
  await expect(inspector.getByText('沈知微')).toBeVisible();
  await page.locator('.vd-shot-card').nth(0).click();
  await expect(inspector.getByText('未绑定机位视图')).toBeVisible();
});

test('shot inspector collapses the H3 prompt, shows gaps, and selects assets', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  const h3 = inspector.locator('details.vd-h3');
  await expect(h3.getByText('H3 提示词')).toBeVisible();
  await expect(h3).not.toHaveAttribute('open', '');
  await h3.locator('summary').click();
  await expect(h3).toHaveAttribute('open', '');
  await expect(h3.getByText('镜头提示词')).toBeVisible();
  await expect(inspector.locator('.vd-gap-empty')).toHaveText('无');
  await expect(inspector.locator('.vd-block-view')).toHaveCount(1);
  await expect(inspector.getByText('已批准')).toBeVisible();
  await expect(inspector.getByRole('button', { name: '锚图 S01-V1' })).toBeVisible();
  await expect(inspector.locator('.vd-status')).toHaveCSS('color', 'rgb(129, 174, 145)');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await expect(inspector.locator('.vd-status')).toHaveCSS('color', 'rgb(47, 107, 79)');
  await expect(inspector.locator('.vd-asset-hint')).toHaveText('点击资产查看详情');
  await inspector.getByRole('button', { name: '人物 沈知微' }).click();
  await expect(inspector).toHaveAttribute('data-asset', 'character:C01');
  await expect(inspector.getByText('已选择 人物 C01')).toBeVisible();
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await expect(inspector.locator('.vd-block-view')).toHaveCount(1);
  await inspector.getByRole('button', { name: '查看视图资产' }).click();
  await expect(inspector).toHaveAttribute('data-asset', 'view:S01-V2');
  await page.locator('.vd-shot-card').nth(0).click();
  await expect(inspector.locator('.vd-block-view')).toHaveCount(0);
  await expect(inspector.locator('.vd-gaps')).toContainText('未绑定机位视图');
  await expect(inspector.locator('.vd-asset-hint')).toHaveText('点击资产查看详情');
  expect(errors).toEqual([]);
});

test('view asset mode shows used-by shots and returns to the shot', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '查看视图资产' }).click();
  await expect(page.locator('.vd-asset-mode')).toBeVisible();
  await expect(page.locator('.vd-asset-mode').getByText('被 1 个镜头使用')).toBeVisible();
  await page.locator('.vd-asset-mode').getByRole('button', { name: '镜头 02' }).click();
  await expect(page.locator('.vd-inspector').getByText('reverse_180')).toBeVisible();
});

test('opens the full storyboard report in a drawer', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '打开完整分镜报告' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('STORYBOARD')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
});

test('storyboard drawer resolves project script and outline context', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  await page.getByRole('button', { name: '打开完整分镜报告' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('STORYBOARD')).toBeVisible();
  await expect(drawer.getByText('生成批次单')).toBeVisible();
  await expect(drawer.getByText('未提供对应剧本，无法生成批次。')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '打开完整参考素材' }).click();
  await expect(page.getByRole('dialog').getByText('渡船', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('drawer closes with its close button and returns focus', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const trigger = page.getByRole('button', { name: '打开完整分镜报告' });
  await trigger.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '关闭完整报告' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('full report buttons disable when the checkpoint artifact is missing', async ({ page }) => {
  const state: any = visualDesignState();
  delete state.stages[0].artifacts.short_drama_staging;
  await open(page, state);
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.getByRole('button', { name: '打开完整场面调度' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '打开完整分镜报告' })).toBeEnabled();
});

test('every full report entry opens its artifact and returns focus to the trigger', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const entries: Array<[string, string]> = [
    ['打开完整分镜报告', 'STORYBOARD'],
    ['打开完整参考素材', 'VISUAL REFERENCES'],
    ['打开完整人物档案', 'CAST STATUS'],
    ['打开完整美术设定', 'ART DIRECTION'],
    ['打开完整场面调度', 'STAGING'],
  ];
  for (const [button, marker] of entries) {
    const trigger = page.getByRole('button', { name: button });
    await trigger.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(marker, { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('asset mode report buttons open the matching artifact', async ({ page }) => {
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  await inspector.getByRole('button', { name: '人物 沈知微' }).click();
  await inspector.getByRole('button', { name: '打开完整角色档案' }).click();
  await expect(page.getByRole('dialog').getByText('CAST STATUS')).toBeVisible();
  await page.keyboard.press('Escape');
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await inspector.getByRole('button', { name: '场景 渡船' }).click();
  await inspector.getByRole('button', { name: '打开完整美术设定' }).click();
  await expect(page.getByRole('dialog').getByText('ART DIRECTION')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('filters shots by unbound gap', async ({ page }) => {
  await open(page);
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
  await page.getByRole('button', { name: '筛选：未绑定机位' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(1);
  await expect(page.locator('.vd-shot-card').first()).toHaveAttribute('data-gap', 'unbound');
  await page.getByRole('button', { name: '筛选：未绑定机位' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
});

test('375px has no horizontal overflow and the inspector is reachable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator('.vd-shot-card').nth(1).click();
  await expect(page.locator('.vd-inspector')).toBeVisible();
  await expect(page.locator('.vd-inspector')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('filters shots by unapproved view and keeps the selection valid', async ({ page }) => {
  const state: any = visualDesignState();
  const views = state.stages[0].artifacts.short_drama_reference_assets.scene_images;
  views[1].status = 'pending';
  views[1].approved = false;
  await open(page, state);
  await page.locator('.vd-shot-card').nth(2).click();
  await expect(page.locator('.vd-inspector .vd-view-id')).toHaveText('S01-V1');
  await page.getByRole('button', { name: '筛选：视图待批准' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(1);
  await expect(page.locator('.vd-shot-card')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.vd-inspector .vd-view-id')).toHaveText('S01-V2');
  await expect(page.locator('.vd-inspector')).not.toContainText('未绑定机位视图');
  await page.getByRole('button', { name: '筛选：视图待批准' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
});

test('orphan view filter names the unreferenced views instead of a blank canvas', async ({ page }) => {
  const state: any = visualDesignState();
  state.stages[0].artifacts.short_drama_reference_assets.scene_images.push({
    scene_id: 'S01', view_id: 'S01-V3', role: 'insert', status: 'approved', approved: true, path: 'c.png', sha256: 'c'.repeat(64),
  });
  await open(page, state);
  await page.getByRole('button', { name: '筛选：孤立视图' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(0);
  await expect(page.locator('.vd-canvas-empty')).toContainText('S01-V3');
  await expect(page.locator('.vd-filter-note')).toContainText('孤立视图');
  await page.getByRole('button', { name: '筛选：孤立视图' }).click();
  await expect(page.locator('.vd-shot-card')).toHaveCount(3);
});

test('character and scene asset modes render from the model', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.locator('.vd-shot-card').nth(1).click();
  const inspector = page.locator('.vd-inspector');
  await inspector.getByRole('button', { name: '人物 沈知微' }).click();
  await expect(inspector.locator('.vd-asset-mode')).toContainText('主角');
  await expect(inspector.locator('.vd-asset-mode')).toContainText('outfit 包');
  await expect(inspector.getByRole('button', { name: '打开完整角色档案' })).toBeVisible();
  await expect(inspector.locator('.vd-asset-mode').getByText('被 3 个镜头使用')).toBeVisible();
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await inspector.getByRole('button', { name: '场景 渡船' }).click();
  await expect(inspector.locator('.vd-asset-mode')).toContainText('木船');
  await expect(inspector.getByRole('button', { name: '打开完整美术设定' })).toBeVisible();
  await expect(inspector.locator('.vd-asset-mode').getByText('被 3 个镜头使用')).toBeVisible();
  await inspector.getByRole('button', { name: '返回镜头' }).click();
  await inspector.getByRole('button', { name: '锚图 S01-V1' }).click();
  await expect(inspector.locator('.vd-asset-kind')).toHaveText('锚图');
  await expect(inspector.locator('.vd-asset-thumb')).toBeVisible();
  expect(errors).toEqual([]);
});

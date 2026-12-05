const { test, expect } = require('@playwright/test');
test.use({ reducedMotion: 'reduce' });

test('character studio defaults to a focused creation flow and keeps the full workbench available', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./character-studio.html');
  await page.waitForFunction(() => Boolean(window.BAOCharacterStudioFlow && window.BAOCharacterStudio && window.BAOStudioSimpleCreate));

  const flow = page.locator('#studio-flow-shell');
  const workspace = page.locator('.studio-flow-workspace');
  const panels = page.locator('[data-studio-flow-panel]');
  const doneEditing = page.getByRole('button', { name: '完成編輯' });

  await expect(flow).toBeVisible();
  await expect(panels).toHaveCount(8);
  await expect(page.locator('[data-studio-flow-panel="basic"]')).toBeVisible();
  await expect(page.locator('[data-studio-flow-panel="core"]')).toBeHidden();
  await expect(page.locator('.studio-phone-settings')).toBeHidden();
  await expect(page.locator('#studio-flow-progress')).toHaveText('必填 2/4 · 還有 2 項');

  const creationRoutes = page.locator('.studio-actions [data-creation-route]');
  await expect(creationRoutes).toHaveCount(5);
  await expect(creationRoutes).toHaveText(['新增角色作品', '新增世界作品', '故事開場', '世界書', '匯入作品']);
  await expect(flow.locator('[data-flow-step]')).toHaveCount(8);
  await expect(page.locator('.studio-heading .eyebrow')).toBeHidden();
  await expect(page.locator('.studio-heading p')).toBeHidden();

  const mobileLayout = await page.evaluate(() => {
    const nav = document.querySelector('.studio-flow-nav');
    const label = document.querySelector('.studio-flow-step b');
    const controls = document.querySelector('.studio-flow-controls');
    return {
      navOverflow: getComputedStyle(nav).overflowX,
      stepFont: parseFloat(getComputedStyle(label).fontSize),
      controlsHeight: controls.getBoundingClientRect().height,
      documentOverflow: document.documentElement.scrollWidth - innerWidth
    };
  });
  expect(['auto', 'scroll']).toContain(mobileLayout.navOverflow);
  expect(mobileLayout.stepFont).toBeGreaterThanOrEqual(11);
  expect(mobileLayout.controlsHeight).toBeGreaterThanOrEqual(44);
  expect(mobileLayout.documentOverflow).toBeLessThanOrEqual(1);

  const allFields = page.getByRole('button', { name: '全部欄位' });
  await allFields.click();
  await expect(workspace).toHaveAttribute('data-show-all', 'true');
  await expect(panels).toHaveCount(8);
  for (let index = 0; index < 8; index += 1) await expect(panels.nth(index)).toBeVisible();
  await expect(page.locator('[name="system_prompt"]')).toBeVisible();
  await expect(page.locator('.studio-flow-controls')).toBeHidden();
  await page.getByRole('button', { name: '專注模式' }).click();
  await expect(workspace).toHaveAttribute('data-show-all', 'false');
  await expect(page.locator('[data-studio-flow-panel="basic"]')).toBeVisible();
  await expect(page.locator('[data-studio-flow-panel="core"]')).toBeHidden();

  await page.locator('#studio-jump-library').click();
  await page.getByRole('button', { name: '新增世界作品' }).click();
  await expect(page.locator('[name="mode"]')).toHaveValue('world');
  await page.locator('#studio-jump-library').click();
  await page.getByRole('button', { name: '新增角色作品' }).click();
  await expect(page.locator('[name="mode"]')).toHaveValue('immersive');

  await page.locator('#studio-jump-library').click();
  await page.locator('[data-creation-route="opening"]').click();
  await expect(flow.locator('[data-flow-step="opening"]')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('[name="greeting"]')).toBeVisible();
  await expect(page.locator('[name="name"]')).toBeHidden();

  await page.locator('#studio-jump-library').click();
  await page.locator('[data-creation-route="lorebook"]').click();
  await expect(page.locator('[data-studio-flow-panel="world"]')).toBeVisible();
  await expect(page.locator('.studio-advanced').first()).toHaveAttribute('open', '');
  await expect(page.locator('[name="lore"]')).toBeVisible();

  await flow.getByRole('button', { name: /作品總覽/ }).click();
  const nameField = page.locator('[name="name"]');
  await nameField.focus();
  await expect(page.locator('.studio-editor')).toHaveClass(/studio-editing/);
  await expect(flow).toBeHidden();
  await expect(doneEditing).toBeVisible();
  await nameField.fill('雨港創作測試');
  await page.locator('[name="id"]').fill('studio-flow-rain-port');
  await doneEditing.click();
  await expect(flow).toBeVisible();

  await flow.getByRole('button', { name: /角色設定/ }).click();
  await expect(page.locator('[name="system_prompt"]')).toBeVisible();
  await page.locator('[name="system_prompt"]').fill('角色依自己的資訊與動機行動。');
  await expect(doneEditing).toBeVisible();
  await doneEditing.click();

  await flow.getByRole('button', { name: /開場劇情/ }).click();
  await page.locator('[name="greeting"]').fill('凌晨的港口仍有一盞燈。');
  await expect(doneEditing).toBeVisible();
  await doneEditing.click();

  await expect(page.locator('#studio-flow-progress')).toHaveText('必填 4/4 · 可以預覽與試玩');
  await expect(flow.locator('[data-flow-step="basic"]')).toHaveAttribute('data-state', 'complete');
  await expect(flow.locator('[data-flow-step="core"]')).toHaveAttribute('data-state', 'complete');
  await expect(flow.locator('[data-flow-step="opening"]')).toHaveAttribute('data-state', 'complete');
  await expect(flow.locator('[data-flow-step="finish"]')).toHaveAttribute('data-state', 'ready');

  await flow.getByRole('button', { name: /故事與世界/ }).click();
  await expect(page.locator('.studio-advanced').first()).toHaveAttribute('open', '');
  await page.locator('[name="world"]').fill('一座終年多雨的港口城市。');
  await expect(doneEditing).toBeVisible();
  await doneEditing.click();
  await expect(flow.locator('[data-flow-step="world"]')).toHaveAttribute('data-state', 'complete');

  await flow.getByRole('button', { name: /外觀與互動/ }).click();
  await expect(page.locator('.studio-phone-settings')).toBeVisible();
  await expect(page.locator('[name="greeting"]')).toBeHidden();

  await flow.getByRole('button', { name: /發布與權限/ }).click();
  await expect(page.locator('#studio-preview-button')).toBeVisible();
  await page.getByRole('button', { name: '預覽', exact: true }).click();
  await expect(page.locator('#studio-preview')).toBeVisible();
  await expect(page.locator('#studio-preview-name')).toHaveText('雨港創作測試');

  expect(await page.locator('[name="system_prompt"]').inputValue()).toContain('角色依自己的資訊');
  expect(await page.locator('[name="greeting"]').inputValue()).toContain('港口仍有一盞燈');
});

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 1280, height: 900 }]) {
  test(`review content stays in review and invalidates after editing at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('./character-studio.html');
    await page.waitForFunction(() => window.BAOCharacterStudioFlow && window.BAOCharacterStudioLifecycle && window.BAOStudioSimpleCreate);
    const flow = page.locator('#studio-flow-shell');
    const lifecycle = page.locator('#studio-lifecycle');
    const preview = page.locator('#studio-preview');
    await expect(lifecycle).toBeHidden();
    await expect(page.locator('#studio-drafts')).toContainText('角色作品');
    await expect(page.locator('.topbar nav a')).toHaveCount(1);
    await page.locator('[name="name"]').fill('旅程驗收作品');
    if (viewport.width <= 530) await page.getByRole('button', { name: '完成編輯' }).click();
    else await page.locator('[name="name"]').blur();
    await flow.locator('[data-flow-step="finish"]').click();
    await expect(lifecycle).toBeVisible();
    await page.locator('#studio-preview-button').click();
    await expect(preview).toBeVisible();
    await expect(preview.locator('#studio-preview-name')).toHaveText('旅程驗收作品');
    await flow.locator('[data-flow-step="basic"]').click();
    await expect(preview).toBeHidden();
    await expect(lifecycle).toBeHidden();
    await page.locator('[name="name"]').fill('修改後的作品');
    if (viewport.width <= 530) await page.getByRole('button', { name: '完成編輯' }).click();
    else await page.locator('[name="name"]').blur();
    await flow.locator('[data-flow-step="finish"]').click();
    await expect(preview).toBeHidden();
    await page.locator('#studio-preview-button').click();
    await expect(preview.locator('#studio-preview-name')).toHaveText('修改後的作品');
    await flow.getByRole('button', { name: '全部欄位', exact: true }).click();
    await expect(lifecycle).toBeVisible();
    await page.locator('[name="name"]').fill('全部欄位中的修改');
    await expect(preview).toBeHidden();
    if (viewport.width <= 530) await page.getByRole('button', { name: '完成編輯' }).click();
    else await page.locator('[name="name"]').blur();
    await flow.getByRole('button', { name: '專注模式', exact: true }).click();
    await expect(lifecycle).toBeHidden();
    const rail = await page.locator('.studio-flow-nav').boundingBox();
    const current = await flow.locator('[aria-current="step"]').boundingBox();
    expect(current.x).toBeGreaterThanOrEqual(rail.x - 1);
    expect(current.x + current.width).toBeLessThanOrEqual(rail.x + rail.width + 1);
    if (viewport.width <= 530) {
      const mode = flow.locator('[data-studio-flow-all]');
      expect((await mode.boundingBox()).height).toBeGreaterThanOrEqual(44);
      expect((await flow.locator('[data-flow-step="basic"]').boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    if (viewport.height <= 600) {
      expect(await flow.evaluate(node => getComputedStyle(node).position)).toBe('static');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
    await page.screenshot({ path: `test-results/studio-journey-${viewport.width}.png`, fullPage: false });
  });
}


test('deferred step focus cannot override a later manual edit', async ({page}) => {
  await page.setViewportSize({width:1280,height:900});
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudioFlow && window.BAOStudioSimpleCreate);
  const result=await page.evaluate(async()=>{
    const flow=BAOCharacterStudioFlow;
    flow.go('finish',true);
    flow.setShowAll(true);
    const input=document.querySelector('[name="name"]');input.focus();
    await new Promise(resolve=>setTimeout(resolve,300));
    flow.setShowAll(false);
    return {focus:document.activeElement===input,step:document.querySelector('[aria-current="step"]').dataset.flowStep,reviewHidden:document.querySelector('[data-studio-flow-panel="finish"]').hidden};
  });
  expect(result).toEqual({focus:true,step:'basic',reviewHidden:true});
});

for (const width of [320,360,390,430,1280]) {
  test('studio visual workspace category access and save at '+width+'px', async ({page}) => {
    await page.setViewportSize({width,height:844});
    await page.goto('./character-studio.html');
    await page.waitForFunction(() => Boolean(window.BAOStudioSimpleCreate && window.BAOCharacterStudioFlow));
    const shell=page.locator('#studio-flow-shell');
    const menu=shell.locator('.studio-category-menu');
    const nav=shell.locator('.studio-flow-nav');
    const form=page.locator('#studio-form');
    await expect(menu).toHaveAttribute('open','');
    if(width<1200){
      const summary=menu.locator('summary');
      await expect(summary).toBeVisible();
      expect((await summary.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await summary.click();
      await expect(nav).toBeHidden();
      await summary.click();
      await expect(nav).toBeVisible();
      expect(await nav.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
    } else {
      const rail=await shell.boundingBox(), content=await form.boundingBox();
      expect(rail.x+rail.width).toBeLessThanOrEqual(content.x+1);
    }
    await shell.locator('[data-flow-step="opening"]').click();
    await expect(page.locator('[name="greeting"]')).toBeVisible();
    await expect(menu.locator('summary')).toHaveText('編輯分類：開場劇情');
    await page.locator('[name="greeting"]').fill('保留這段尚未完成的開場。');
    if(width<=530) await page.getByRole('button',{name:'完成編輯'}).click();
    else await page.locator('[name="greeting"]').blur();
    await shell.locator('[data-studio-quick-save]').click();
    await expect(page.locator('#studio-status')).toContainText('草稿已儲存');
    await shell.locator('[data-studio-quick-review]').click();
    await expect(page.locator('[data-studio-flow-panel="finish"]')).toBeVisible();
    await shell.locator('[data-flow-step="opening"]').click();
    await expect(page.locator('[name="greeting"]')).toHaveValue('保留這段尚未完成的開場。');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  });
}


for (const width of [320,360,390,430,1280]) {
  test('expanded writing keeps the original field and supports cancel/apply at '+width+'px', async ({page}) => {
    await page.setViewportSize({width,height:width===320?568:844});
    await page.goto('./character-studio.html');
    await page.waitForFunction(()=>Boolean(window.BAOStudioSimpleCreate));
    await page.locator('#studio-return-simple').click();
    const source=page.locator('[name="system_prompt"]');
    const trigger=page.locator('[data-long-edit="system_prompt"]');
    const modal=page.locator('#studio-long-editor');
    const input=modal.locator('textarea');
    await source.fill('原始角色設定。');
    await trigger.click();
    await expect(modal).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('原始角色設定。');
    await input.fill('未套用的修改。');
    await expect(source).toHaveValue('原始角色設定。');
    expect(await page.locator('#studio-form [name="system_prompt"]').count()).toBe(1);
    const box=await modal.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x+box.width).toBeLessThanOrEqual(width+1);
    expect((await modal.locator('[data-long-apply]').boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.screenshot({path:'test-results/studio-long-editor-'+width+'.png'});
    await modal.locator('[data-long-cancel]').click();
    await expect(modal).toBeHidden();
    await expect(source).toHaveValue('原始角色設定。');
    await expect(trigger).toBeFocused();
    await trigger.click();
    await input.fill('取消鍵盤修改。');
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await expect(source).toHaveValue('原始角色設定。');
    await trigger.click();
    await input.fill('已套用的長文。\n第二段保留原有換行。');
    await modal.locator('[data-long-apply]').click();
    await expect(source).toHaveValue('已套用的長文。\n第二段保留原有換行。');
    await page.locator('#studio-simple-open-full').click();
    await page.locator('[data-flow-step="core"]').click();
    await expect(trigger).toBeVisible();
    await trigger.click();
    await expect(input).toHaveValue('已套用的長文。\n第二段保留原有換行。');
    await modal.locator('[data-long-cancel]').click();
    await page.locator('[data-studio-quick-save]').click();
    await expect(page.locator('#studio-status')).toContainText('草稿已儲存');
    const card=await page.evaluate(()=>window.BAOCharacterStudio.readCard());
    expect(card.system_prompt).toBe('已套用的長文。\n第二段保留原有換行。');
    await page.reload();
    await page.waitForFunction(()=>Boolean(window.BAOCharacterStudio && window.BAOStudioSimpleCreate));
    await page.locator('#studio-jump-library').click();
    await page.locator('.studio-draft-row .studio-draft').first().click();
    await page.locator('[data-flow-step="core"]').click();
    await expect(page.locator('[name="system_prompt"]')).toHaveValue('已套用的長文。\n第二段保留原有換行。');
    expect(await page.locator('#studio-form [name="system_prompt"]').count()).toBe(1);
  });
}

for (const width of [320,390,1280]) {
  test('eight free categories retain one native card at '+width+'px', async ({page})=>{
    await page.setViewportSize({width,height:844});
    await page.goto('./character-studio.html');
    await page.waitForFunction(()=>Boolean(window.BAOStudioSimpleCreate && window.BAOStudioCreationMap));
    const flow=page.locator('#studio-flow-shell');
    await expect(flow.locator('[data-flow-step] b')).toHaveText(['作品總覽','角色設定','故事與世界','人物與關係','開場劇情','外觀與互動','進階設定','發布與權限']);
    const pairs=[['advanced','creator_notes','作者備註'],['people','npc_rules','人物規則'],['world','world','世界背景'],['core','profile','主要角色'],['opening','greeting','第一幕'],['basic','quote','角色短句']];
    for(const [step,name,value] of pairs){
      await flow.locator('[data-flow-step="'+step+'"]').click();
      const field=page.locator('[name="'+name+'"]');
      await expect(field).toBeVisible();
      await expect(field).toHaveCount(1);
      await field.fill(value);
      if(width<=530) await page.getByRole('button',{name:'完成編輯'}).click();
      else await field.blur();
    }
    await flow.locator('[data-flow-step="people"]').click();
    await expect(page.locator('#studio-npc-editor')).toBeVisible();
    await expect(page.locator('#studio-status-templates')).toBeVisible();
    await expect(page.locator('[name="world"]')).toBeHidden();
    await flow.locator('[data-studio-quick-save]').click();
    await expect(page.locator('#studio-status')).toContainText('草稿已儲存');
    const card=await page.evaluate(()=>BAOCharacterStudio.readCard());
    expect(card.creator_notes).toBe('作者備註');
    expect(card.npc_rules).toBe('人物規則');
    expect(card.world).toBe('世界背景');
    expect(card.profile['AI 主角色設定']).toBe('主要角色');
    expect(card.greeting).toBe('第一幕');
    expect(card.quote).toBe('角色短句');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:'test-results/studio-eight-categories-'+width+'.png'});
  });
}

for (const width of [320,390,1280]) {
  test('live display preview is read-only and separates player-facing presentation at '+width+'px', async ({page}) => {
    await page.setViewportSize({width,height:844});
    let coverRequests=0;
    await page.route('https://preview-test.example/cover.png',route=>{
      coverRequests++;
      return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="purple"/></svg>'});
    });
    await page.goto('./character-studio.html');
    const preview=page.locator('#studio-display-preview');
    await expect(preview).toHaveAttribute('data-ready','true');
    await expect(preview.locator('[data-display-name]')).toHaveText((await page.locator('[name="name"]').inputValue()).trim() || '未命名作品');
    await page.locator('[name="name"]').fill('');
    await page.locator('[name="name"]').blur();
    await expect(preview.locator('[data-display-name]')).toHaveText('未命名作品');
    await expect(preview.locator('[data-display-cover]')).toHaveAttribute('src','assets/bao-bun.svg');
    const fill=async (name,value)=>{
      const input=page.locator('[name="'+name+'"]');
      await input.fill(value);
      await input.blur();
    };
    await fill('name','雨港的故事');
    await fill('description','<img src=x onerror="window.__displayPreviewExecuted=1">\n第二段簡介');
    await fill('quote','今晚，雨會停嗎？');
    await fill('tags','都市，日常,港口,四,五,六,七,八,九');
    await page.locator('[name="rating"]').selectOption('adult');
    await page.locator('[name="category"]').selectOption('female');
    await expect(preview.locator('[data-display-name]')).toHaveText('雨港的故事');
    await expect(preview.locator('[data-display-description]')).toContainText('<img src=x');
    await expect(preview.locator('[data-display-quote]')).toHaveText('今晚，雨會停嗎？');
    await expect(preview.locator('[data-display-tags] span')).toHaveCount(8);
    await expect(preview.locator('[data-display-rating]')).toHaveText('成熟內容');
    await expect(preview.locator('[data-display-category]')).toHaveText('女性向');
    expect(await page.evaluate(()=>window.__displayPreviewExecuted)).toBeUndefined();
    await fill('avatar','https://preview-test.example/cover.png');
    await expect(preview.locator('[data-display-load-cover]')).toBeVisible();
    expect(coverRequests).toBe(0);
    const before=await page.evaluate(()=>BAOCharacterStudio.readCard());
    await preview.locator('[data-display-load-cover]').click();
    await expect(preview.locator('[data-display-cover]')).toHaveAttribute('src','https://preview-test.example/cover.png');
    expect(coverRequests).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(()=>BAOCharacterStudio.readCard())).toEqual(before);
    await fill('avatar','javascript:alert(1)');
    await expect(preview.locator('[data-display-cover]')).toHaveAttribute('src','assets/bao-bun.svg');
    await expect(preview.locator('[data-display-load-cover]')).toBeHidden();
    await fill('avatar','');
    await page.evaluate(()=>BAOCharacterStudioFlow.go('core'));
    await fill('system_prompt','絕不能出現在展示中的核心文字');
    await page.evaluate(()=>BAOCharacterStudioFlow.go('advanced'));
    await fill('creator_notes','作者私人備註內容');
    await page.evaluate(()=>BAOCharacterStudioFlow.go('basic'));
    await expect(preview).not.toContainText('絕不能出現在展示中的核心文字');
    await expect(preview).not.toContainText('作者私人備註內容');
    await expect(page.locator('#studio-preview')).toBeHidden();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await preview.scrollIntoViewIfNeeded();
    await page.screenshot({path:'test-results/studio-display-preview-'+width+'.png'});
    await page.locator('[data-studio-quick-save]').click();
    await expect(page.locator('#studio-status')).toContainText('草稿已儲存');
    await page.reload();
    await page.locator('#studio-jump-library').click();
    await page.locator('.studio-draft-row .studio-draft').first().click();
    await expect(preview.locator('[data-display-name]')).toHaveText('雨港的故事');
    await expect(preview.locator('[data-display-quote]')).toHaveText('今晚，雨會停嗎？');
  });
}

for (const width of [320,390,430,800,1280]) {
  test('draft library is on demand and preserves the form at '+width+'px', async ({page})=>{
    await page.setViewportSize({width,height:900});
    await page.goto('./character-studio.html');
    await page.waitForFunction(()=>Boolean(window.BAOStudioSimpleCreate && window.BAOCharacterStudioFlow));
    const library=page.locator('#studio-draft-library');
    const jump=page.locator('#studio-jump-library');
    await expect(library).toBeHidden();
    await expect(jump).toBeVisible();
    expect((await jump.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const name=page.locator('[name="name"]');
    await name.fill('保留編輯中的作品');
    await name.blur();
    const url=page.url();
    await jump.click();
    await expect(library).toBeVisible();
    await expect(page.locator('#studio-library-heading')).toBeFocused();
    await expect(page.locator('#studio-new')).toBeVisible();
    await expect(page.locator('#studio-import')).toBeVisible();
    await page.locator('#studio-jump-editor').click();
    await expect(library).toBeHidden();
    await expect(name).toHaveValue('保留編輯中的作品');
    await expect.poll(()=>page.evaluate(()=>history.state?.__yoruStudioBack?.kind)).toBe('route');
    await jump.click();
    await expect.poll(()=>page.evaluate(()=>history.state?.__yoruStudioBack?.kind)).toBe('layer');
    await page.evaluate(()=>history.back());
    await expect(library).toBeHidden();
    await expect(name).toHaveValue('保留編輯中的作品');
    expect(page.url()).toBe(url);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  });
}

for (const width of [390, 1280]) {
  test('studio browser back preserves fields and closes only the active editor at '+width+'px', async ({ page }) => {
    await page.setViewportSize({width,height:844});
    await page.goto('./character-studio.html');
    await page.waitForFunction(()=>window.BAOStudioBackNavigation && window.BAOCharacterStudioFlow && window.BAOStudioSimpleCreate);
    const panel = name => page.locator('[data-studio-flow-panel="'+name+'"]');
    const kind = value => expect.poll(()=>page.evaluate(()=>history.state?.__yoruStudioBack?.kind)).toBe(value);
    const back = ()=>page.evaluate(()=>history.back());
    await page.locator('[name="name"]').fill('本機草稿保留測試');
    if(width<=530) await page.getByRole('button',{name:'完成編輯'}).click();
    else await page.evaluate(()=>document.activeElement?.blur());
    await page.evaluate(()=>BAOCharacterStudioFlow.go('core'));
    const source=page.locator('[name="system_prompt"]');
    await source.fill('原欄位草稿');
    if(width<=530) await page.getByRole('button',{name:'完成編輯'}).click();
    else await page.evaluate(()=>document.activeElement?.blur());
    await page.evaluate(()=>BAOCharacterStudioFlow.go('opening'));
    await page.locator('[name="greeting"]').fill('未儲存開場');
    if(width<=530) await page.getByRole('button',{name:'完成編輯'}).click();
    else await page.evaluate(()=>document.activeElement?.blur());
    await back();
    await expect(panel('core')).toBeVisible();
    await expect(source).toHaveValue('原欄位草稿');
    const modal=page.locator('#studio-long-editor');
    await page.locator('[data-long-edit="system_prompt"]').click();
    await expect(modal).toBeVisible();
    await modal.locator('textarea').fill('尚未套用的文字');
    await kind('layer');
    page.once('dialog',dialog=>dialog.dismiss());
    await back();
    await expect(modal).toBeVisible();
    await expect(modal.locator('textarea')).toHaveValue('尚未套用的文字');
    await kind('layer');
    page.once('dialog',dialog=>dialog.accept());
    await back();
    await expect(modal).toBeHidden();
    await expect(source).toHaveValue('原欄位草稿');
    await kind('route');
    await back();
    await expect(panel('basic')).toBeVisible();
    await expect(page.locator('[name="name"]')).toHaveValue('本機草稿保留測試');
    await page.evaluate(()=>BAOCharacterStudioFlow.go('opening'));
    await expect(page.locator('[name="greeting"]')).toHaveValue('未儲存開場');
  });
}

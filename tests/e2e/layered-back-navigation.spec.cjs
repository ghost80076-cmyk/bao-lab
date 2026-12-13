const { test, expect } = require('@playwright/test');

async function startMockStory(page, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.goto('/');
  await page.waitForFunction(() => Boolean(
    window.BAOChatToolNavigation && window.BAONarrativeSettings &&
    window.BAOStoryActors && window.BAOStoryControlCenter &&
    window.BAOMobileReadingLayout && App.characters?.length
  ));
  await page.evaluate(() => {
    App.activeCharacter = {
      ...App.characters[0],
      greeting: '夜灣的燈還亮著。'
    };
    App.config = {
      persona: { name: '玩家', identity: '旅人' },
      narrativeMode: 'immersive', displayMode: 'ui',
      api: { model: 'test-story-model', baseUrl: 'https://example.invalid', key: 'LOCAL_TEST_ONLY' },
      memory: { maxRounds: 20, maxContext: 32000 }
    };
    GameState.create(App.activeCharacter, App.config);
    Chat.reset();
    Chat.add('assistant', App.activeCharacter.greeting);
    App.renderChatShell(false);
    App.showView('chat');
    window.BAOChatToolNavigation.sync();
  });
  await expect.poll(() => page.evaluate(() => Boolean(
    document.querySelector('#bao-chat-tool-groups [data-chat-tool-body="world"] #bao-actor-entry') &&
    document.querySelector('#bao-chat-tool-groups [data-chat-tool-body="settings"] #bao-long-instructions-entry')
  ))).toBe(true);
}

for (const width of [390, 1280]) {
  test(`story management returns to its originating tool drawer at ${width}px`, async ({ page }) => {
    await startMockStory(page, width);
    await page.waitForFunction(() => window.BAOStoryTools && document.querySelector('#bao-chat-tool-groups [data-chat-tool-body="story"] [data-bao-open="story-tools"]')?.textContent.trim() === '故事庫與完整備份');
    await page.evaluate(() => {
      window.__backStory = GameState.current;
      window.__backMessages = JSON.stringify(Chat.messages);
      document.getElementById('user-input').value = '保留草稿';
      BAOChatToolNavigation.openDrawer();
    });
    const drawer = page.locator('#bao-chat-tool-drawer');
    await drawer.locator('#bao-tool-search').fill('故事庫與完整備份');
    const entry = drawer.locator('details[data-chat-tool-group="story"] .bao-chat-tool-proxy').filter({hasText:'故事庫與完整備份'});
    await expect(entry).toBeVisible();
    await entry.click();
    const desk = page.locator('.story-tools-backdrop');
    await expect(desk).toBeVisible();
    await expect(drawer).toHaveCount(0);
    await desk.locator('.story-tools-close').click();
    await expect(desk).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('#bao-tool-search')).toHaveValue('故事庫與完整備份');
    await expect(drawer.locator('details[data-chat-tool-group="story"]')).toHaveAttribute('open','');
    await drawer.getByRole('button',{name:'關閉 ×',exact:true}).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.locator('#chat-view')).toHaveClass(/active/);
    await expect(page.locator('#user-input')).toHaveValue('保留草稿');
    expect(await page.evaluate(() => GameState.current === window.__backStory && JSON.stringify(Chat.messages) === window.__backMessages)).toBe(true);
  });
}

const historyKind = (page, kind) => expect.poll(() => page.evaluate(() => history.state?.__yoruBack?.kind)).toBe(kind);
const back = page => page.evaluate(() => history.back());

for (const width of [390, 1280]) {
  test(`browser back restores site views and scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOBackNavigation && document.getElementById('me-view'));
    await page.evaluate(() => App.showView('explore'));
    await expect(page.locator('#explore-view')).toHaveClass(/active/);
    await page.evaluate(() => App.showView('me'));
    await expect(page.locator('#me-view')).toHaveClass(/active/);
    await back(page);
    await expect(page.locator('#explore-view')).toHaveClass(/active/);
    await page.evaluate(() => history.forward());
    await expect(page.locator('#me-view')).toHaveClass(/active/);
    await back(page);
    await expect(page.locator('#explore-view')).toHaveClass(/active/);
    await back(page);
    await expect(page.locator('#home-view')).toHaveClass(/active/);
  });

  test(`browser back closes nested story settings without leaving story at ${width}px`, async ({ page }) => {
    await startMockStory(page, width);
    await page.waitForFunction(() => window.BAOBackNavigation && window.BAOMemoryWorkbench && window.BAOChatAPISettings);
    await page.evaluate(() => {
      window.__backStory = GameState.current;
      window.__backMessages = JSON.stringify(Chat.messages);
      document.getElementById('user-input').value = '不要遺失這段草稿';
      BAOStoryControlCenter.open();
    });
    const drawer = page.locator('#bao-chat-tool-drawer');
    await expect(drawer).toBeVisible();
    await historyKind(page,'layer');
    await drawer.locator('[data-story-control-action="model"]').click();
    await expect(page.locator('#bao-chat-api-backdrop')).toBeVisible();
    await historyKind(page,'layer');
    await back(page);
    await expect(page.locator('#bao-chat-api-backdrop')).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await historyKind(page,'layer');
    await drawer.locator('[data-story-control-action="memory"]').click();
    const memory = page.locator('.memory-desk-backdrop');
    await expect(memory).toBeVisible();
    await memory.locator('[data-tab="notes"]').click();
    await back(page);
    await expect(memory.locator('[data-tab="context"]')).toHaveClass(/active/);
    await historyKind(page,'layer');
    await back(page);
    await expect(memory).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await historyKind(page,'layer');
    await back(page);
    await expect(drawer).toHaveCount(0);
    await historyKind(page,'view');
    await expect(page.locator('#chat-view')).toHaveClass(/active/);
    await expect(page.locator('#user-input')).toHaveValue('不要遺失這段草稿');
    expect(await page.evaluate(() => GameState.current === window.__backStory && JSON.stringify(Chat.messages) === window.__backMessages)).toBe(true);
  });
}

test('personal service cancel and browser back return to the service hub', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOBackNavigation && window.BAOChatAPISettings && window.BAOImageGeneration);
  await page.evaluate(() => App.showView('me'));
  await page.locator('#me-view [data-bao-player-action="services"]').click();
  const hub = page.locator('#bao-personal-services');
  await expect(hub).toBeVisible();
  await historyKind(page,'layer');
  await hub.locator('[data-bao-personal-api]').click();
  await expect(page.locator('#bao-chat-api-backdrop')).toBeVisible();
  await back(page);
  await expect(page.locator('#bao-chat-api-backdrop')).toHaveCount(0);
  await expect(hub).toBeVisible();
  await historyKind(page,'layer');
  await hub.locator('[data-bao-personal-image]').click();
  const editor = page.locator('#bao-personal-image-settings');
  await expect(editor).toBeVisible();
  await editor.getByRole('button',{name:'取消',exact:true}).click();
  await expect(editor).toHaveCount(0);
  await expect(hub).toBeVisible();
  await historyKind(page,'layer');
  await back(page);
  await expect(hub).toBeHidden();
  await historyKind(page,'view');
  await expect(page.locator('#me-view')).toHaveClass(/active/);
});

test('phone browser back returns thread to app to desktop to story', async ({ page }) => {
  await startMockStory(page,390);
  await page.waitForFunction(() => window.BAOPhoneUI && window.BAOBackNavigation);
  await page.evaluate(() => {
    App.activeCharacter.phone_ui = {enabled:true,userName:'旅人',contactName:'林晚',apps:['kakao','notes','photos'],threads:[{id:'lin',name:'林晚',messages:[{id:'m1',text:'到了嗎？',senderId:'lin',senderName:'林晚'}]}],notes:[],photos:[]};
    BAOPhoneUI.refresh(); BAOPhoneUI.open();
  });
  const phone = page.locator('#bao-phone-stage');
  await expect(phone).toBeVisible();
  await historyKind(page,'layer');
  await phone.locator('.bp-home-handle').click();
  await phone.locator('.bp-apps .bp-icon-kakao').click();
  await phone.locator('.bp-friend').last().click();
  await back(page);
  await expect(phone.locator('.bp-friend').last()).toBeVisible();
  await historyKind(page,'layer');
  await back(page);
  await expect(phone.locator('.bp-apps .bp-icon-kakao')).toBeVisible();
  await historyKind(page,'layer');
  await back(page);
  await expect(phone).toHaveCount(0);
  await expect(page.locator('#chat-view')).toHaveClass(/active/);
});

test('world module closes back to extensions and then control center', async ({ page }) => {
  await startMockStory(page,390);
  await page.evaluate(() => window.BAOEnsureWorldEditor());
  await page.waitForFunction(()=>window.BAOStoryExtensionsCenter && window.BAOWorldModuleManager);
  await page.evaluate(()=>BAOStoryControlCenter.open());
  const drawer=page.locator('#bao-chat-tool-drawer');
  await expect(drawer).toBeVisible();
  const more = drawer.locator('.story-control-more');
  if (!await more.getAttribute('open') && !await more.evaluate(node=>node.open)) await more.locator('summary').click();
  await drawer.locator('[data-story-control-action="extensions"]').click();
  const extensions=page.locator('.story-extensions-backdrop');
  await expect(extensions).toBeVisible();
  const inventory=extensions.locator('[data-extension-card="world"] [data-extension-meta]');
  if (!await inventory.evaluate(node=>node.open)) await inventory.locator('summary').click();
  await extensions.locator('[data-extension-action="world"]').click();
  const manager=page.locator('.world-manager-backdrop');
  await expect(manager).toBeVisible();
  await historyKind(page,'layer');
  await back(page);
  await expect(manager).toHaveCount(0);
  await expect(extensions).toBeVisible();
  await expect(inventory).toHaveAttribute('open','');
  await historyKind(page,'layer');
  await back(page);
  await expect(extensions).toHaveCount(0);
  await expect(drawer).toBeVisible();
  await historyKind(page,'layer');
  await back(page);
  await expect(drawer).toHaveCount(0);
  await expect(page.locator('#chat-view')).toHaveClass(/active/);
});


test('multi-entry browser back closes the service layer before leaving its view', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOBackNavigation && document.getElementById('me-view'));
  await page.evaluate(() => App.showView('me'));
  await page.locator('#me-view [data-bao-player-action="services"]').click();
  const hub = page.locator('#bao-personal-services');
  await expect(hub).toBeVisible();
  await historyKind(page,'layer');
  await page.evaluate(() => history.go(-2));
  await expect(hub).toBeHidden();
  await historyKind(page,'view');
  await expect(page.locator('#me-view')).toHaveClass(/active/);
  await back(page);
  await expect(page.locator('#home-view')).toHaveClass(/active/);
});

test('multi-entry browser back preserves a story and its unsent draft', async ({ page }) => {
  await startMockStory(page,390);
  await page.waitForFunction(() => window.BAOBackNavigation);
  await page.evaluate(() => {
    window.__backStory = GameState.current;
    window.__backMessages = JSON.stringify(Chat.messages);
    document.getElementById('user-input').value = '未送出的返回測試草稿';
    BAOStoryControlCenter.open();
  });
  const drawer = page.locator('#bao-chat-tool-drawer');
  await expect(drawer).toBeVisible();
  await historyKind(page,'layer');
  await page.evaluate(() => history.go(-2));
  await expect(drawer).toHaveCount(0);
  await historyKind(page,'view');
  await expect(page.locator('#chat-view')).toHaveClass(/active/);
  await expect(page.locator('#user-input')).toHaveValue('未送出的返回測試草稿');
  expect(await page.evaluate(() => GameState.current === window.__backStory && JSON.stringify(Chat.messages) === window.__backMessages)).toBe(true);
  expect(await page.evaluate(() => Object.keys(history.state.__yoruBack).sort())).toEqual(['id','kind','session']);
});

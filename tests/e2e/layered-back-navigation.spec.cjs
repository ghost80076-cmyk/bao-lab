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

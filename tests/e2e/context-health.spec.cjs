const { test, expect } = require('@playwright/test');

test('shows player-facing context health without pretending per-layer token precision', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOContextHealth && window.BAOStoryControlCenter && App.characters?.length));

  await page.evaluate(() => {
    App.activeCharacter = { ...App.characters[0], greeting: '夜灣仍替你留著燈。' };
    App.config = {
      persona: { name: '旅人', identity: '記者', relationship: '舊識' },
      narrativeMode: 'world',
      displayMode: 'ui',
      api: { model: 'mock-context-model', baseUrl: 'https://example.invalid', key: 'not-a-real-key' },
      memory: { maxRounds: 20, maxContext: 64000, mode: 'smart', cache: true }
    };
    GameState.create(App.activeCharacter, App.config);
    Chat.reset();
    Chat.add('assistant', App.activeCharacter.greeting);
    Chat.add('user', '我問起昨晚的事。');
    Chat.add('assistant', '他把舊信重新放到桌上。');
    Chat.lastStoryPromptTokens = 32000;
    Chat.contextGuard = { level: 'normal', ratio: 0.5, recentRounds: 18 };
    Chat.summary = '玩家昨晚在港口收到一封舊信。';
    Chat.summarizedUntil = 2;
    Chat.usageLedger = [{ kind: 'story', model: 'mock-context-model', input: 32000, output: 1200, cached: 8000, at: new Date().toISOString() }];
    App.renderChatShell(false);
    App.showView('chat');
    window.BAOContextHealth.injectEntry();
  });

  const trigger = page.locator('[data-open-context-health]');
  await expect(trigger).toBeHidden(); // The mobile reading layout intentionally hides the usage strip.
  await expect(trigger).toContainText('上下文 50%');
  await page.locator('#bao-mobile-composer-tools').click();
  const mobileControl = page.locator('#bao-chat-tool-drawer .bao-control-sections');
  await mobileControl.getByRole('button', {name:'目前設定', exact:true}).click();
  const overview = page.getByRole('dialog', {name:'故事總覽'});
  await overview.locator('.story-control-more > summary').click();
  await overview.locator('[data-story-control-action="context"]').click();

  const dialog = page.getByRole('dialog', { name: '上下文狀態' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.context-health-head .eyebrow')).toBeHidden();
  const contextHelp = dialog.getByRole('button', { name: '上下文狀態說明' });
  await expect(contextHelp).toBeVisible();
  await expect(dialog.locator('#context-health-intro')).toBeHidden();
  await contextHelp.click();
  await expect(dialog.locator('#context-health-intro')).toBeVisible();
  await contextHelp.click();
  await expect(dialog.locator('#context-health-intro')).toBeHidden();
  const mobileOrder = await dialog.evaluate(node => {
    const footer = node.querySelector('.context-health-footer').getBoundingClientRect();
    const layers = node.querySelector('.context-health-layers').getBoundingClientRect();
    const numbers = getComputedStyle(node.querySelector('.context-health-numbers')).gridTemplateColumns.trim().split(/\s+/).length;
    const cards = getComputedStyle(node.querySelector('.context-health-cards')).gridTemplateColumns.trim().split(/\s+/).length;
    return { footerBeforeLayers: footer.top < layers.top, numbers, cards };
  });
  expect(mobileOrder).toEqual({ footerBeforeLayers: true, numbers: 3, cards: 2 });
  await expect(dialog).toContainText('充足');
  await expect(dialog).toContainText('32,000 tok');
  await expect(dialog).toContainText('64,000 tok');
  await expect(dialog.locator('.context-efficiency')).toContainText('完成一輪故事請求後');
  // Local-only token allocation is visible only when a provider supplied
  // actual aggregate input usage; unknown usage never becomes a fake number.
  await page.evaluate(() => {
    const messages = [
      {role:'system', content:'【角色核心】\n人物設定與人格。'},
      {role:'system', content:'【長期記憶摘要】\n早期約定與重要事件。'},
      {role:'user', content:'【玩家最新輸入】\n現在回去找他。'}
    ];
    window.__p0OriginalInspector = window.BAOContextInspector;
    const raw = window.BAOContextEfficiencyCore.analyze(messages);
    window.__p0Report = raw;
    window.BAOContextInspector = {...window.__p0OriginalInspector, snapshot:()=>({efficiency:raw})};
    window.BAOContextHealth.open();
  });
  await expect(dialog.locator('.context-efficiency')).toContainText('服務商輸入 Token 未回報');
  await expect(dialog.locator('.context-efficiency')).not.toContainText('Token（粗估）');
  await page.evaluate(() => {
    const estimate = window.BAOContextEfficiencyCore.calibrate(window.__p0Report, 3200);
    window.BAOContextInspector = {...window.__p0OriginalInspector, snapshot:()=>({efficiency:estimate})};
    window.BAOContextHealth.open();
  });
  await expect(dialog.locator('.context-efficiency')).toContainText('服務商回報 3,200 輸入 Token');
  await dialog.locator('.context-efficiency-detail summary').click();
  await expect(dialog.locator('.context-efficiency-rows')).toContainText('Token（粗估）');
  expect(await dialog.locator('.context-efficiency').evaluate(node => node.scrollWidth <= node.clientWidth + 2)).toBe(true);
  await page.evaluate(() => {
    window.BAOContextInspector = window.__p0OriginalInspector;
    window.BAOContextHealth.open();
  });

  await expect(dialog).toContainText('目前故事層');
  await expect(dialog).toContainText('不假裝估算每一層的精確 Token 佔比');
  await expect(dialog).toContainText('Prompt Cache');
  await expect(dialog).toContainText('命中 8,000 tok');

  // Status presence is not proof the engine kept up. The existing panel must
  // tell players whether it failed, has a backlog, or returned unchanged.
  await page.evaluate(() => {
    GameState.current.stateTracker = { phase: 'failed', pending: 2 };
    GameState.current.pendingStateTurns = [
      { player: '離開公寓', assistant: '來到醫院' },
      { player: '掛號', assistant: '等待醫生' }
    ];
    window.BAOContextHealth.open();
  });
  await expect(page.locator('.context-health-layer').filter({ hasText: '人物／世界狀態' }))
    .toContainText('更新失敗，狀態可能過期');
  await expect(page.locator('.context-health-layer').filter({ hasText: '人物／世界狀態' }))
    .toContainText('待補 2 輪');
  await page.evaluate(() => {
    GameState.current.stateTracker = { phase: 'unchanged', pending: 0 };
    GameState.current.pendingStateTurns = [];
    window.BAOContextHealth.open();
  });
  await expect(page.locator('.context-health-layer').filter({ hasText: '人物／世界狀態' }))
    .toContainText('不代表時間或地點已確認為最新');

  await expect(dialog.locator('[data-context-action="memory"]')).toHaveCount(0);
  await expect(dialog).toContainText('控制中心的「故事記憶」');
  await dialog.getByRole('button', { name: /回到控制中心/ }).click();
  const control = page.getByRole('dialog', { name: '故事總覽' });
  await expect(control).toBeVisible();
  await expect(control.locator('.story-control-head .eyebrow')).toBeHidden();
  const storyHelp = control.getByRole('button', { name: '故事總覽說明' });
  await expect(storyHelp).toBeVisible();
  await expect(control.locator('#story-control-intro')).toBeHidden();
  const columns = await control.locator('.story-control-primary').evaluate(node => getComputedStyle(node).gridTemplateColumns.trim().split(/\s+/).length);
  expect(columns).toBe(2);
  await storyHelp.click();
  await expect(control.locator('#story-control-intro')).toBeVisible();
  await storyHelp.click();
  await expect(control.locator('#story-control-intro')).toBeHidden();
  await expect(control).toContainText('上下文狀態');
  await expect(control).toContainText('充足 · 50%');
});
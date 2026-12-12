const { test, expect } = require('@playwright/test');

// Page routing cannot intercept requests already handled by a registered Service Worker.
// Block SW only in this fault-injection suite so every simulated 404 really reaches the page.
test.use({ serviceWorkers: 'block' });

// Offline recovery checks against the actual browser storage and story UI.
// No paid-provider requests: attempts are recorded and must stay empty.
const ready = page => page.waitForFunction(() => Boolean(
  window.BAOStoryReader && window.BAOStoryControlCenter && window.BAOSettingsEffects &&
  window.BAORequestLedger && window.BAOStoryBackup &&
  Storage.status().ready && App.characters?.length
), null, { timeout: 35000 });

const observePosts = page => {
  const posts = [];
  page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
  return posts;
};

async function seedOfflineStory(page) {
  return page.evaluate(async () => {
    const character = {
      ...App.characters[0], id: 'extension-recovery-fixture',
      name: '載入失敗恢復測試', catalog_only: false,
      system_prompt: 'RECOVERY_SYSTEM_RULE',
      greeting: '測試開場文字'
    };
    App.activeCharacter = character;
    App.config = {
      persona: { name: '測試玩家' },
      narrativeMode: 'immersive', displayMode: 'text', stateTracking: false,
      narrative: { playerPortrayal: 'coauthor', responseLength: 'long',
        customInstructions: [{ text: 'RECOVERY_CUSTOM_RULE', enabled: true }] },
      api: { type: 'custom', protocol: 'openai', model: 'offline-fixture',
        key: 'RECOVERY_DO_NOT_EXPORT', baseUrl: 'https://no-paid-requests.invalid/v1/chat/completions' },
      memory: { mode: 'full', maxRounds: 20, maxContext: 64000 }
    };
    Chat.reset();
    GameState.create(character, App.config);
    Chat.add('user', 'RECOVERY_USER_TURN');
    Chat.add('assistant', 'RECOVERY_ASSISTANT_TURN');
    GameState.current.time = '午夜';
    GameState.current.location = '測試港口';
    GameState.current.contextPack = { summary: 'RECOVERY_CONTEXT_PACK' };
    App.renderChatShell(false);
    App.showView('chat');
    const slot = Storage.saveSlot('RECOVERY_OLD_STORY');
    if (!slot) throw new Error('could not save fixture');
    await Storage.flush();
    return slot;
  });
}

const inspect = page => page.evaluate(() => ({
  title: App.activeCharacter?.name,
  narrative: App.config?.narrative?.playerPortrayal,
  instruction: App.config?.narrative?.customInstructions?.[0]?.text,
  location: GameState.current?.location,
  time: GameState.current?.time,
  summary: GameState.current?.contextPack?.summary,
  messages: Chat.messages.map(m => [m.role, m.content]),
  visible: document.getElementById('chat-view')?.classList.contains('active'),
  apiKey: App.config?.api?.key,
  health: window.BAOExtensionLoadHealth.snapshot(),
  errors: Storage.status().lastRestoreError
}));

async function restoreSlot(page) {
  return page.evaluate(() => {
    const slot = Storage.listSlots().find(s => s.label === 'RECOVERY_OLD_STORY');
    if (!slot || !Storage.restoreStory(slot)) throw new Error('could not restore old story');
    App.renderChatShell(false);
    App.showView('chat');
    return Boolean(window.BAOStoryControlCenter && window.BAOSettingsEffects);
  });
}

const assertStory = value => {
  expect(value.title).toBe('載入失敗恢復測試');
  expect(value.narrative).toBe('coauthor');
  expect(value.instruction).toBe('RECOVERY_CUSTOM_RULE');
  expect(value.location).toBe('測試港口');
  expect(value.time).toBe('午夜');
  expect(value.summary).toBe('RECOVERY_CONTEXT_PACK');
  expect(value.messages).toEqual([['user', 'RECOVERY_USER_TURN'], ['assistant', 'RECOVERY_ASSISTANT_TURN']]);
  expect(value.visible).toBe(true);
  expect(value.apiKey).toBe('');
  expect(value.errors).toBe('');
};

test('optional tool 404 preserves an existing story through reload and file import (390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const posts = observePosts(page);
  let injectedFaults = 0;
  await page.route('**/js/google-drive-config.js*', route => {
    injectedFaults += 1;
    return route.fulfill({ status: 404, contentType: 'text/javascript', body: '/* intentional offline tool */' });
  });
  await page.goto('/');
  await ready(page);
  const backup = await seedOfflineStory(page);
  expect(JSON.stringify(backup)).not.toContain('RECOVERY_DO_NOT_EXPORT');

  await page.reload();
  await ready(page);
  expect(await restoreSlot(page)).toBe(true);
  const restored = await inspect(page);
  assertStory(restored);
  expect(injectedFaults).toBeGreaterThanOrEqual(2);
  expect(restored.health.optional['google-drive']).toBe('unavailable');
  expect(restored.health.world).toBe('ready');

  // Exercise the real import input, rather than only calling a mock storage parser.
  await page.locator('#import-save-file').setInputFiles({
    name: 'recovery-old-story.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup))
  });
  await expect(page.getByText('存檔匯入並確認寫入完成。', { exact: true })).toBeVisible();
  const imported = await page.evaluate(originalId => {
    const slots = Storage.listSlots().filter(s => s.label === 'RECOVERY_OLD_STORY');
    const selected = slots.find(s => s.id !== originalId);
    if (!selected || !Storage.restoreStory(selected)) throw new Error('imported story could not restore');
    App.renderChatShell(false);
    App.showView('chat');
    return { total: slots.length, selectedId: selected.id };
  }, backup.id);
  expect(imported.total).toBeGreaterThanOrEqual(2);
  expect(imported.selectedId).not.toBe(backup.id);
  assertStory(await inspect(page));
  expect(posts).toEqual([]);
});

test('world-module 404 never silently marks an old restored story as healthy (1280px)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const posts = observePosts(page);
  await page.goto('/');
  await ready(page);
  const backup = await seedOfflineStory(page);
  expect(JSON.stringify(backup)).not.toContain('RECOVERY_DO_NOT_EXPORT');

  let injectedFaults = 0;
  await page.route('**/js/world-state.js*', route => {
    injectedFaults += 1;
    return route.fulfill({ status: 404, contentType: 'text/javascript', body: '/* missing world dependency */' });
  });
  await page.reload();
  await ready(page);
  expect(await restoreSlot(page)).toBe(true);
  const restored = await inspect(page);
  assertStory(restored);
  expect(injectedFaults).toBeGreaterThanOrEqual(1);
  expect(restored.health.world).toBe('unavailable');
  await expect(page.locator('#bao-feedback-toast')).toContainText('人物和世界暫時無法更新');
  expect(posts).toEqual([]);
});

for (const width of [390, 1280]) {
  test(`slow optional script shares the in-flight promise without duplicate Hook installation (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const posts = observePosts(page);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/js/inspiration-copy.js*', async route => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('script[src^="js/inspiration-copy.js"]')).toHaveCount(0);
      await page.evaluate(() => App.showView('chat'));
      await page.waitForFunction(() => !!document.querySelector('script[src^="js/inspiration-copy.js"]') &&
        window.BAOExtensionLoadHealth?.snapshot().optional['inspiration-copy'] === undefined,
      null, { timeout: 35000 });
      const pending = await page.evaluate(() => {
        const source = document.querySelector('script[src^="js/inspiration-copy.js"]').getAttribute('src');
        const a = loadBAOScript(source);
        const b = loadBAOScript(source);
        return {
          shared: a === b,
          elements: document.querySelectorAll('script[src^="js/inspiration-copy.js"]').length,
          copyReady: Boolean(window.BAOInspirationCopy),
          optional: window.BAOExtensionLoadHealth.snapshot().optional['inspiration-copy']
        };
      });
      expect(pending.shared).toBe(true);
      expect(pending.elements).toBe(1);
      expect(pending.copyReady).toBe(false);
      expect(pending.optional).toBeUndefined();
    } finally {
      release();
    }
    await ready(page);
    await page.waitForFunction(() => window.BAOExtensionLoadHealth.snapshot().optional['inspiration-copy'] === 'ready');
    expect(await page.evaluate(() => document.querySelectorAll('script[src^="js/inspiration-copy.js"]').length)).toBe(1);
    expect(await page.evaluate(() => window.BAOExtensionLoadHealth.snapshot().world)).toBe('ready');
    expect(posts).toEqual([]);
  });
}


test('bookshelf opened while its script is pending stays in loading state and then recovers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(/\/js\/story-library\.js(?:\?[^#]*)?$/, async route => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.BAOStoryTools), null, { timeout: 30000 });
    await page.evaluate(() => BAOStoryTools.openLibrary());
    await expect(page.locator('.story-tools-main')).toContainText('正在讀取這台裝置上的獨立故事');
    expect(await page.evaluate(() => Boolean(window.BAOStoryLibrary))).toBe(false);
  } finally {
    release();
  }
  await expect(page.locator('.story-tools-main')).toContainText('書架現在還是空的');
  expect(await page.evaluate(() => Boolean(window.BAOStoryLibrary))).toBe(true);
});

test('bookshelf reload reads the same IndexedDB stories even if a later story module fails', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.BAOStoryLibrary && window.BAOStoryTools), null, { timeout: 30000 });
  await page.evaluate(async () => {
    await BAOStoryLibrary.open();
    const now = new Date().toISOString();
    await BAOStoryLibrary.transaction('readwrite', store => {
      store.put({
        id: 'story:keep-story', kind: 'story', storyId: 'keep-story',
        characterName: '測試角色', title: '關閉後還在的故事',
        activeChapterId: 'first', createdAt: now, updatedAt: now, lastOpenedAt: now
      });
      store.put({
        id: 'chapter:keep-story:first', kind: 'chapter', storyId: 'keep-story',
        chapterId: 'first', label: '第一章', createdAt: now, updatedAt: now,
        messageCount: 1
      });
    });
  });
  await page.route('**/js/context-pack-resume.js*', route => route.abort());
  await page.reload();
  await page.waitForFunction(() => Boolean(window.BAOStoryLibrary && window.BAOStoryTools), null, { timeout: 30000 });
  await page.evaluate(() => BAOStoryTools.openLibrary());
  await expect(page.locator('.story-tools-main')).toContainText('關閉後還在的故事');
  await expect(page.locator('.story-tools-main')).toContainText('第一章');
  expect(await page.evaluate(async () => (await BAOStoryLibrary.listLibraryMetadata()).stories.length)).toBe(1);
});

test('bookshelf module fetch error offers a real retry without clearing IndexedDB', async ({ page }) => {
  let loads = 0;
  await page.route(/\/js\/story-library\.js(?:\?[^#]*)?$/, route => {
    loads += 1;
    return loads <= 2 ? route.abort() : route.continue();
  });
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.BAOStoryTools), null, { timeout: 30000 });
  await page.waitForFunction(() => window.BAOExtensionLoadHealth?.snapshot().story === 'unavailable', null, { timeout: 30000 });
  await page.evaluate(() => BAOStoryTools.openLibrary());
  await expect(page.locator('.story-tools-main')).toContainText('故事書庫模組載入失敗');
  await page.locator('[data-story-library-retry]').click();
  await expect(page.locator('.story-tools-main')).toContainText('書架現在還是空的');
  expect(loads).toBe(3);
});

test('home stays light until the player selects a story; editor loads are shared', async ({page}) => {
  const urls = [];
  page.on('request', r => urls.push(new URL(r.url()).pathname));
  await page.goto('/');
  await ready(page);
  const editors = ['/js/world-module-manager.js', '/js/world-mod-packs.js', '/js/memory-workbench-ai.js',
    '/js/summary-knowledge-ui.js', '/js/chapter-memory-workbench.js', '/js/full-story-memory-rebuild.js',
    '/css/memory-workbench.css', '/css/story-branches.css'];
  await expect(page.locator('#character-list [data-character-id]')).toHaveCount(0);
  await expect(page.locator('.topbar [data-ui-locale-select]')).toHaveCount(1);
  await page.locator('#home-view [data-view="explore"]').first().click();
  await expect(page.locator('#character-list [data-character-id]').first()).toBeVisible();
  for (const path of editors) expect(urls).not.toContain(path);
  expect(urls.filter(path=>path==='/js/credits-pilot.js')).toHaveLength(1);
  expect(urls.filter(path=>path==='/css/explore-zones.css')).toHaveLength(1);
  expect(urls.filter(path=>path==='/js/story-image-prompts.js')).toHaveLength(1);
  // Keep the same reading link and its final cascade position. Re-insertion
  // may revalidate on a no-cache connection, but must not add a second sheet.
  await expect(page.locator('link[href^="css/mobile-reading-layout.css"]')).toHaveCount(1);
  await page.evaluate(() => App.openCharacter('host-club-simulator'));
  await expect(page.locator('#detail-view.active')).toBeVisible();
  await page.evaluate(() => Promise.all([BAOEnsureMemoryEditors(), BAOEnsureWorldEditor()]));
  for (const path of [...editors, '/css/host-club-simulator.css'])
    expect(urls.filter(url => url === path), path).toHaveLength(1);
  expect(urls).not.toContain('/css/k-idol-survival-simulator.css');
});

for (const [dependency, leave] of [['chat-api-settings', false], ['global-bridge', false], ['chat-api-settings', true]]) {
  test('early resume waits for ' + dependency + ' and respects navigation, leave=' + leave, async ({page}) => {
    const posts = observePosts(page);
    await page.goto('/');
    await ready(page);
    await seedOfflineStory(page);
    await page.evaluate(async () => { await App.saveStory(false); await Storage.flush(); });
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route('**/js/' + dependency + '.js*', async route => { await hold; await route.continue(); });
    const dialogs = [];
    page.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss(); });
    await page.reload({waitUntil:'domcontentloaded'});
    const button = page.locator('#home-continue');
    try {
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(button).toHaveAttribute('aria-busy', 'true');
      await page.keyboard.press('Enter');
      if (leave) await page.locator('#home-view [data-view="explore"]').first().click();
    } finally { release(); }
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    await expect(page.locator(leave ? '#explore-view' : '#chat-view')).toHaveClass(/active/);
    if (!leave) await expect(page.locator('#chat-stream')).toContainText('RECOVERY_ASSISTANT_TURN');
    expect(dialogs).toEqual([]);
    expect(posts).toEqual([]);
  });
}

test('late memory tools preserve a draft and focus in the open desk', async ({page}) => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route('**/js/chapter-memory-workbench.js*', async route => { await hold; await route.continue(); });
  await page.goto('/');
  await ready(page);
  await seedOfflineStory(page);
  await page.evaluate(() => BAOMemoryWorkbench.open());
  const desk = page.locator('.memory-desk');
  const field = desk.locator('[data-slot-text]').first();
  try {
    await desk.locator('[data-tab="notes"]').click();
    await field.fill('保留這段約定');
    await expect(desk.locator('.memory-desk-content')).toHaveAttribute('aria-busy', 'true');
  } finally { release(); }
  await expect(desk.locator('[data-tab="chapters"]')).toBeVisible();
  await expect(field).toHaveValue('保留這段約定');
  await expect(field).toBeFocused();
});

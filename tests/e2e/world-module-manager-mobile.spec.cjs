const { test, expect } = require('@playwright/test');

test('Three Realms cultivation can be enabled, viewed and restored per story on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.evaluate(() => window.BAOEnsureWorldEditor());
  await page.waitForFunction(() => Boolean(window.BAOWorldModuleManager && window.BAOThreeRealmsCultivation && App.characters?.length));
  await page.evaluate(() => {
    App.activeCharacter = { ...App.characters[0], id: 'three-realms-state-test', world_modules: [] };
    App.config = { narrativeMode: 'world', displayMode: 'ui', api: { model: 'mock' }, persona: { name: '修士' }, memory: { mode: 'smart', maxRounds: 20, maxContext: 32000 } };
    GameState.create(App.activeCharacter, App.config);
    Chat.reset();
    App.renderChatShell(true);
    App.showView('chat');
    BAOWorldModuleManager.open();
  });
  const dialog = page.getByRole('dialog', { name: '世界模組管理' });
  await expect(dialog.getByText('三界修煉', { exact: true })).toBeVisible();
  await dialog.locator('[data-preset-id="three_realms_cultivation"]').check();
  await dialog.getByRole('button', { name: '套用到目前故事' }).click();
  await page.evaluate(() => BAOWorldModuleUI.renderModule('three_realms_cultivation'));
  const panel = page.locator('#ui-panel');
  await expect(panel).toContainText('尚未確認修煉狀態');
  await page.evaluate(() => {
    const source = '我是鬥宗，鬥氣30，上限100，業力輕微';
    const update = BAOHelperData.stateUpdate({ modules: { three_realms_cultivation: {
      route: '下界鬥氣', realm: '鬥宗', energy: 30, energy_max: 100, karma: '輕微', evidence: source
    } } }, GameState.current.moduleDefinitions, source);
    GameState.applyUpdate(update);
    GameState.current = JSON.parse(JSON.stringify(GameState.current));
    BAOWorldModules.ensureState(App.activeCharacter);
    BAOWorldModuleUI.renderModule('three_realms_cultivation');
    App.saveStory(false);
  });
  await expect(panel).toContainText('下界鬥氣');
  await expect(panel).toContainText('鬥宗');
  await expect(panel).toContainText('剩餘力量');
  await expect(panel).toContainText('輕微');
  const saved = await page.evaluate(() => {
    const save = Storage.loadStory();
    return { realm: save?.state?.modules?.three_realms_cultivation?.realm, enabled: save?.state?.worldModuleCustomization?.enabledBuiltIns?.includes('three_realms_cultivation') };
  });
  expect(saved).toEqual({ realm: '鬥宗', enabled: true });
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.evaluate(() => BAOWorldModuleManager.open());
  await dialog.locator('[data-preset-id="three_realms_cultivation"]').uncheck();
  await dialog.getByRole('button', { name: '套用到目前故事' }).click();
  const state = await page.evaluate(() => ({ active: BAOWorldModules.definitions(App.activeCharacter).some(d => d.id === 'three_realms_cultivation'), realm: GameState.current.modules.three_realms_cultivation.realm }));
  expect(state).toEqual({ active: false, realm: '鬥宗' });
});

test('mobile world module manager puts active story modules before presets and guides', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.evaluate(() => window.BAOEnsureWorldEditor());
  await page.waitForFunction(() => Boolean(window.BAOWorldModuleManager && window.BAOWorldModules && App.characters?.length));

  await page.evaluate(() => {
    App.activeCharacter = {
      ...App.characters[0],
      id: 'mobile-world-density-test',
      world_modules: [
        {
          id: 'story_journal',
          label: '故事日誌',
          icon: '✦',
          description: '測試用故事模組',
          context: 'relevant',
          tracking: 'medium',
          kind: 'collection',
          fields: []
        }
      ]
    };
    App.config = {
      persona: { name:'手機玩家', identity:'旅人', relationship:'' },
      narrativeMode:'immersive',
      displayMode:'ui',
      api: { model:'mock', baseUrl:'https://example.invalid', key:'not-a-real-key' },
      memory: { maxRounds:20, maxContext:32000, mode:'smart', cache:true }
    };
    GameState.create(App.activeCharacter, App.config);
    BAOWorldModuleManager.open();
  });

  const dialog = page.getByRole('dialog', { name:'世界模組管理' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.world-manager-head .eyebrow')).toBeHidden();
  await expect(dialog.locator('#world-manager-intro')).toBeHidden();
  await expect(dialog.locator('[data-world-section="official"]')).toContainText('官方模組');
  await expect(dialog.locator('[data-world-section="official"]')).toContainText('作品預設');
  await expect(dialog.locator('[data-world-section="mine"]')).toContainText('我的模組');

  const help = dialog.getByRole('button', { name:'世界模組管理說明' });
  await expect(help).toBeVisible();
  await help.click();
  await expect(dialog.locator('#world-manager-intro')).toBeVisible();
  await help.click();
  await expect(dialog.locator('#world-manager-intro')).toBeHidden();

  const layout = await dialog.evaluate(node => {
    const order = node.querySelector('.world-manager-order-card').getBoundingClientRect();
    const presets = node.querySelector('.world-manager-presets-card').getBoundingClientRect();
    const custom = node.querySelector('.world-manager-custom-card-list').getBoundingClientRect();
    const guide = node.querySelector('.world-manager-guide').getBoundingClientRect();
    const footer = node.querySelector('.world-manager-foot');
    const presetGrid = node.querySelector('.world-manager-presets');
    const technicalId = node.querySelector('.world-order-row small');
    return {
      orderBeforePresets: order.top < presets.top,
      presetsBeforeCustom: presets.top < custom.top,
      customBeforeGuide: custom.top < guide.top,
      footerPosition: getComputedStyle(footer).position,
      presetColumns: getComputedStyle(presetGrid).gridTemplateColumns.trim().split(/\s+/).length,
      technicalIdHidden: technicalId ? getComputedStyle(technicalId).display === 'none' : true
    };
  });

  expect(layout).toEqual({
    orderBeforePresets: true,
    presetsBeforeCustom: true,
    customBeforeGuide: true,
    footerPosition: 'sticky',
    presetColumns: 2,
    technicalIdHidden: true
  });

  await dialog.getByRole('button', { name:'新增自訂模組' }).click();
  await expect(dialog.locator('[data-custom-id]')).toHaveCount(1);
  await expect(dialog.locator('[data-custom-id] [data-custom-prop="label"]')).toBeVisible();
});

test('Three Realms events are opt-in, fill without sending, and guide only the requested turn', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.evaluate(() => window.BAOEnsureWorldEditor());
  await page.waitForFunction(() => Boolean(window.BAOWorldModuleManager && window.BAOThreeRealmsEvents && window.BAOStoryQuickCommands && App.characters?.length));
  await page.evaluate(() => {
    App.activeCharacter = { ...App.characters[0], id: 'three-realms-events-mobile-test', world_modules: [] };
    App.config = { narrativeMode: 'world', displayMode: 'ui', api: { model: 'mock' }, persona: { name: '修士' }, memory: { mode: 'smart', maxRounds: 20, maxContext: 32000 } };
    GameState.create(App.activeCharacter, App.config);
    Chat.reset();
    App.renderChatShell(true);
    App.showView('chat');
    BAOStoryQuickCommands.open();
  });
  let quick = page.getByRole('dialog', { name: '快捷指令' });
  await expect(quick.locator('[data-quick-source="event"]')).toHaveCount(0);
  await expect(quick.locator('[data-quick-source="generator"]')).toHaveCount(0);
  await expect(quick.locator('[data-quick-source="query"]')).toHaveCount(0);
  await expect(quick.locator('[data-quick-source="workshop"]')).toHaveCount(0);
  await quick.getByRole('button', { name: '關閉快捷指令' }).click();
  await page.evaluate(() => BAOWorldModuleManager.open());
  const manager = page.getByRole('dialog', { name: '世界模組管理' });
  await manager.locator('[data-preset-id="three_realms_events"]').check();
  await manager.getByRole('button', { name: '套用到目前故事' }).click();
  await page.evaluate(() => BAOWorldModuleUI.renderModule('three_realms_events'));
  await expect(page.locator('#ui-panel')).toContainText('按需引導');
  await expect(page.locator('#ui-panel')).not.toContainText('目前沒有資料');
  await page.locator('#user-input').fill('我想去坊市');
  await page.evaluate(() => BAOStoryQuickCommands.open());
  quick = page.getByRole('dialog', { name: '快捷指令' });
  await expect(quick.locator('[data-quick-source="event"]')).toHaveCount(11);
  await expect(quick.locator('[data-quick-id="three-realms-exploration"]')).toBeVisible();
  await expect(quick.locator('[data-quick-source="generator"]')).toHaveCount(2);
  await expect(quick.locator('[data-quick-source="query"]')).toHaveCount(7);
  await expect(quick.locator('[data-quick-source="workshop"]')).toHaveCount(5);
  const before = await page.evaluate(() => Chat.messages.length);
  await quick.locator('[data-quick-id="three-realms-exploration"]').click();
  await expect(page.locator('#user-input')).toHaveValue('我想去坊市\n【探索事件】');
  expect(await page.evaluate(() => Chat.messages.length)).toBe(before);
  const requested = await page.evaluate(async () => {
    Chat.add('user', document.getElementById('user-input').value);
    const messages = await App.buildMessages(App.config);
    App.saveStory(false);
    return { prompts: messages.filter(m => typeof m.content === 'string' && m.content.includes('【三界事件引導｜')).map(m => m.content), saved: Storage.loadStory()?.state?.worldModuleCustomization?.enabledBuiltIns?.includes('three_realms_events') };
  });
  expect(requested.prompts).toHaveLength(1);
  expect(requested.prompts[0]).toContain('探索事件');
  expect(requested.saved).toBe(true);
  const next = await page.evaluate(async () => {
    Chat.add('assistant', '入口旁仍有線索。');
    Chat.add('user', '繼續');
    return (await App.buildMessages(App.config)).filter(m => typeof m.content === 'string' && m.content.includes('【三界事件引導｜')).length;
  });
  expect(next).toBe(0);
  await page.locator('#user-input').fill('玩家作品的夜舟');
  await page.evaluate(() => BAOStoryQuickCommands.open());
  quick = page.getByRole('dialog', { name: '快捷指令' });
  await quick.locator('[data-quick-id="three-realms-crossover-npc"]').click();
  await expect(page.locator('#user-input')).toHaveValue('玩家作品的夜舟\n【原作角色】');
  expect(await page.evaluate(() => Chat.messages.length)).toBe(before + 3);
  const characterPrompt = await page.evaluate(async () => {
    Chat.add('user', document.getElementById('user-input').value);
    return (await App.buildMessages(App.config)).filter(m => typeof m.content === 'string' && m.content.includes('【三界事件引導｜原作角色】')).length;
  });
  expect(characterPrompt).toBe(1);
  await page.locator('#user-input').fill('只列已確認物品');
  await page.evaluate(() => BAOStoryQuickCommands.open());
  quick = page.getByRole('dialog', { name: '快捷指令' });
  const queryBefore = await page.evaluate(() => Chat.messages.length);
  await quick.locator('[data-quick-id="three-realms-query-inventory"]').click();
  await expect(page.locator('#user-input')).toHaveValue('只列已確認物品\n【系統指令】整理物品清單');
  expect(await page.evaluate(() => Chat.messages.length)).toBe(queryBefore);
  const queryPrompt = await page.evaluate(async () => {
    Chat.add('user', document.getElementById('user-input').value);
    return (await App.buildMessages(App.config)).filter(m => typeof m.content === 'string' && m.content.includes('【三界查詢整理｜整理物品清單】')).length;
  });
  expect(queryPrompt).toBe(1);
  await page.locator('#user-input').fill('浮空修仙世界');
  await page.evaluate(() => BAOStoryQuickCommands.open());
  quick = page.getByRole('dialog', { name: '快捷指令' });
  const worldBefore = await page.evaluate(() => JSON.stringify(GameState.current));
  const chatBefore = await page.evaluate(() => Chat.messages.length);
  await quick.locator('[data-quick-id="three-realms-workshop-custom"]').click();
  await expect(page.locator('#user-input')).toHaveValue('浮空修仙世界\n【自訂世界觀】');
  expect(await page.evaluate(() => Chat.messages.length)).toBe(chatBefore);
  const proposal = await page.evaluate(async () => {
    Chat.add('user', document.getElementById('user-input').value);
    return (await App.buildMessages(App.config)).filter(m => typeof m.content === 'string' && m.content.includes('【三界世界構思｜自訂世界觀】')).map(m => m.content);
  });
  expect(proposal).toHaveLength(1);
  expect(proposal[0]).toContain('只構思，不直接修改存檔');
  expect(await page.evaluate(() => JSON.stringify(GameState.current))).toBe(worldBefore);
  const quotedOnly = await page.evaluate(async () => {
    Chat.add('user', '~~~text\n【探索事件】\n【系統指令】自訂世界觀：範例\n~~~');
    return (await App.buildMessages(App.config)).filter(m => m.role === 'system' && typeof m.content === 'string' && /【三界(?:事件引導|查詢整理|世界構思)｜/.test(m.content)).length;
  });
  expect(quotedOnly).toBe(0);
  await page.evaluate(() => BAOWorldModuleManager.open());
  await manager.locator('[data-preset-id="three_realms_events"]').uncheck();
  await manager.getByRole('button', { name: '套用到目前故事' }).click();
  await page.evaluate(() => BAOStoryQuickCommands.open());
  quick = page.getByRole('dialog', { name: '快捷指令' });
  await expect(quick.locator('[data-quick-source="event"]')).toHaveCount(0);
  await expect(quick.locator('[data-quick-source="generator"]')).toHaveCount(0);
  await expect(quick.locator('[data-quick-source="query"]')).toHaveCount(0);
  await expect(quick.locator('[data-quick-source="workshop"]')).toHaveCount(0);
});

test('Three Realms descriptive status template is optional, unknown by default and story-local', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.evaluate(() => window.BAOEnsureWorldEditor());
  await page.waitForFunction(() => Boolean(window.BAOCharacterStatusUI?.TEMPLATES?.three_realms && App.characters?.length));
  await page.evaluate(() => {
    App.activeCharacter = { ...App.characters[0], id: 'three-realms-status-mobile', character_status: { enabled: true, allow_player_customize: true, fields: [] } };
    App.config = { narrativeMode: 'world', displayMode: 'ui', api: { model: 'mock' }, persona: { name: '修士' }, memory: { mode: 'smart', maxRounds: 20, maxContext: 32000 } };
    GameState.create(App.activeCharacter, App.config);
    GameState.current.npcs = [{ name: '測試修士', identity: '已登場的修士' }];
    BAOCharacterStatus.ensureState(App.activeCharacter);
    Chat.reset();
    App.renderChatShell(true);
    App.showView('chat');
    BAOCharacterStatusUI.openSettings();
  });
  const manager = page.getByRole('dialog', { name: /狀態欄管理/ });
  const original = await page.evaluate(() => JSON.stringify(GameState.current));
  expect(await page.evaluate(() => BAOCharacterStatus.configFor(App.activeCharacter).fields.length)).toBe(0);
  await manager.locator('[data-status-template="three_realms"]').click();
  await manager.locator('[data-status-template="three_realms"]').click();
  expect(await page.evaluate(() => JSON.stringify(GameState.current))).toBe(original);
  await manager.getByRole('button', { name: '套用到目前故事' }).click();
  const applied = await page.evaluate(() => {
    const fields = BAOCharacterStatus.configFor(App.activeCharacter).fields;
    App.saveStory(false);
    return { count: fields.length, values: fields.map(f => GameState.current.characterStatuses['測試修士'][f.key]), types: fields.map(f => f.type), originalFields: App.activeCharacter.character_status.fields.length, saved: Storage.loadStory()?.state?.characterStatusCustomization?.customFields?.length };
  });
  expect(applied.count).toBe(6);
  expect(applied.values).toEqual(Array(6).fill('未確認'));
  expect(applied.types).toEqual(Array(6).fill('text'));
  expect(applied.originalFields).toBe(0);
  expect(applied.saved).toBe(6);
  const restored = await page.evaluate(() => {
    GameState.current = JSON.parse(JSON.stringify(GameState.current));
    BAOCharacterStatus.ensureState(App.activeCharacter);
    BAOCharacterStatusUI.renderCharactersPanel();
    return BAOCharacterStatus.configFor(App.activeCharacter).fields.length;
  });
  expect(restored).toBe(6);
  await expect(page.locator('#ui-panel')).toContainText('好感描述');
  await expect(page.locator('#ui-panel')).toContainText('未確認');
  expect(await page.locator('#ui-panel').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
});


for (const width of [390, 1280]) {
  test('world module preset search is display-only and saved only on apply (' + width + 'px)', async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./');
    await page.evaluate(() => window.BAOEnsureWorldEditor());
    await page.waitForFunction(() => Boolean(window.BAOWorldModuleManager && window.YoruExperience && App.characters?.length));
    await page.evaluate(() => {
      App.activeCharacter = { ...App.characters[0], id: 'world-preset-discovery-test', world_modules: [] };
      App.config = { narrativeMode:'immersive', displayMode:'ui', api:{ model:'mock' },
        persona:{name:'旅人'}, memory:{mode:'smart',maxRounds:20,maxContext:32000} };
      GameState.create(App.activeCharacter, App.config);
      YoruExperience.choose({level:'easy',theme:'mist'});
      BAOWorldModuleManager.open();
    });
    const dialog = page.getByRole('dialog', { name:'世界模組管理' });
    const search = dialog.getByRole('searchbox', { name:'搜尋官方模組' });
    await expect(search).toBeVisible();
    const presets = dialog.locator('.world-preset');
    const initial = await presets.count();
    expect(initial).toBeGreaterThan(4);
    await expect(dialog.locator('.world-manager-guide-details')).not.toHaveAttribute('open','');
    await expect(dialog).toHaveCSS('background-color','rgb(255, 250, 243)');

    const before = await page.evaluate(() => JSON.stringify(GameState.current.worldModuleCustomization));
    await search.fill('三界修煉');
    await expect(dialog.locator('.world-preset:visible')).toHaveCount(1);
    const cultivation = dialog.locator('[data-preset-id="three_realms_cultivation"]');
    await expect(cultivation).not.toBeChecked();
    await dialog.locator('[data-world-preset-filter="enabled"]').click();
    await expect(dialog.locator('.world-preset:visible')).toHaveCount(0);
    await expect(dialog.locator('[data-world-preset-empty]')).toBeVisible();
    await dialog.locator('[data-world-preset-filter="available"]').click();
    await expect(cultivation).toBeVisible();
    await cultivation.check();
    await expect(dialog.locator('.world-preset:visible')).toHaveCount(0);
    await dialog.locator('[data-world-preset-filter="enabled"]').click();
    await expect(cultivation).toBeVisible();
    await expect(dialog.locator('[data-world-preset-count]')).toContainText('顯示 1 /');
    expect(await page.evaluate(() => JSON.stringify(GameState.current.worldModuleCustomization))).toBe(before);

    await dialog.getByRole('button',{name:'關閉',exact:true}).click();
    await page.evaluate(() => BAOWorldModuleManager.open());
    await expect(dialog.locator('[data-preset-id="three_realms_cultivation"]')).not.toBeChecked();
    await dialog.locator('[data-preset-id="three_realms_cultivation"]').check();
    await dialog.getByRole('button',{name:'套用到目前故事'}).click();
    expect(await page.evaluate(() => BAOWorldModules.getCustomization(App.activeCharacter).enabledBuiltIns.includes('three_realms_cultivation'))).toBe(true);

    await page.evaluate(() => {
      YoruExperience.choose({level:'pro',theme:'dusk'});
      BAOWorldModuleManager.open();
    });
    await expect(dialog.locator('.world-manager-guide-details')).toHaveAttribute('open','');
    await expect(dialog).toHaveCSS('background-color','rgb(64, 56, 73)');
    await dialog.locator('[data-world-preset-filter="enabled"]').click();
    await expect(dialog.locator('[data-preset-id="three_realms_cultivation"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
  });
}


for (const width of [390, 1280]) {
  test('worldbook belongs to character and world tools, not support ('+width+'px)', async ({page}) => {
    await page.setViewportSize({width,height:844});
    await page.goto('./');
    await page.evaluate(() => window.BAOEnsureWorldEditor());
    await page.waitForFunction(() => Boolean(window.YoruWorldbookLibrary &&
      window.BAOChatToolNavigation && App.characters?.length && window.BAOMobileReadingLayout));
    await page.evaluate(() => {
      App.activeCharacter = {...App.characters[0],id:'worldbook-navigation-test'};
      App.config = {
        persona:{name:'旅人'},narrativeMode:'immersive',displayMode:'ui',
        api:{model:'mock'},memory:{mode:'smart',maxRounds:20,maxContext:32000}
      };
      GameState.create(App.activeCharacter,App.config);
      GameState.current.worldbookLibrary = {version:1,enabled:[],installed:[],pinned:{}};
      Chat.reset();
      App.renderChatShell(false);
      App.showView('chat');
      BAOChatToolNavigation.sync();
    });

    const world = page.locator('#bao-chat-tool-groups [data-chat-tool-body="world"]');
    const other = page.locator('#bao-chat-tool-groups [data-chat-tool-body="other"]');
    const original = world.locator('button[data-open-worldbook-library]');
    await expect(original).toHaveCount(1);
    await expect(other.locator('[data-open-worldbook-library]')).toHaveCount(0);
    await expect(world.locator('[data-open-world-manager]')).toHaveCount(1);
    const before = await page.evaluate(() => JSON.stringify(GameState.current));

    await page.evaluate(() => BAOChatToolNavigation.openDrawer());
    const drawer = page.getByRole('dialog',{name:'故事功能選單'});
    await expect(drawer).toBeVisible();
    const group = drawer.locator('.bao-chat-tool-dialog-body > details').filter({hasText:'人物與世界'});
    await expect(group).toHaveCount(1);
    await group.locator('summary').click();
    const worldbook = group.getByRole('button',{name:/世界書/});
    await expect(worldbook).toHaveCount(1);
    await expect(worldbook).toBeVisible();
    await expect(drawer.locator('.bao-chat-tool-dialog-body > details').filter({hasText:'其他與支援'}).getByRole('button',{name:/世界書/})).toHaveCount(0);
    await worldbook.click();
    await expect(drawer).toHaveCount(0);
    const library = page.getByRole('dialog',{name:'世界書',exact:true});
    await expect(library).toBeVisible();
    await expect(library.getByRole('searchbox',{name:'搜尋世界書主題或章節'})).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify(GameState.current))).toBe(before);
    await library.getByRole('button',{name:'關閉'}).click();
    await expect(library).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+2)).toBe(true);
  });
}

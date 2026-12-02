const { test, expect } = require('@playwright/test');

for (const width of [390, 1280]) {
  test(`original simulator book keeps a single saved prose style (${width}px)`, async ({ page }) => {
    await page.setViewportSize({width,height:844});
    await page.goto('/');
    await page.waitForFunction(()=>window.YoruWorldbookLibrary);
    await page.evaluate(()=>{
      GameState.current={location:'',npcs:[],events:[],worldbookLibrary:{version:1,enabled:[],installed:[],pinned:{}}};
      App.saveStory=()=>{window.styleSaved=JSON.stringify(GameState.current);};
      YoruWorldbookLibrary.open();
    });
    const modal=page.locator('.ylb-modal');
    const master=modal.getByRole('checkbox',{name:'啟用整本 通用世界模擬器',exact:true});
    const book=master.locator('xpath=ancestor::section[contains(@class,"ylb-collection")]');
    await expect(book).toContainText('通用');
    await expect(book).toContainText('189 條資料');
    await master.check();
    await expect(master).toBeChecked();
    expect(await page.evaluate(()=>GameState.current.worldbookLibrary.enabled.filter(id=>id.startsWith('simulator-original-')).length)).toBe(5);
    expect(await page.evaluate(()=>GameState.current.worldbookLibrary.enabled.some(id=>id.startsWith('simulator-style-')))).toBe(false);
    await book.locator('.ylb-chapters > summary').click();
    await expect(book).toContainText('每輪 5181 字');
    const na=book.getByRole('checkbox',{name:'通用世界模擬器｜文風：NA',exact:true});
    const romance=book.getByRole('checkbox',{name:'通用世界模擬器｜文風：Romantasy',exact:true});
    await na.check();
    await romance.check();
    await expect(na).not.toBeChecked();
    await expect(romance).toBeChecked();
    await expect(master).toBeChecked();
    const saved=await page.evaluate(()=>JSON.parse(window.styleSaved));
    expect(saved.worldbookLibrary.enabled.filter(id=>id.startsWith('simulator-style-'))).toEqual(['simulator-style-87']);
    await modal.getByRole('button',{name:'關閉',exact:true}).click();
    await page.evaluate(()=>{
      const saved=JSON.parse(window.styleSaved);
      saved.worldbookLibrary=CharacterEngine.normalizeWorldbookLibrary(saved.worldbookLibrary);
      GameState.current=saved;
      YoruWorldbookLibrary.open();
    });
    await book.locator('.ylb-chapters > summary').click();
    await expect(na).not.toBeChecked();
    await expect(romance).toBeChecked();
    await master.uncheck();
    expect(await page.evaluate(()=>GameState.current.worldbookLibrary.enabled.length)).toBe(0);
  });
}

for (const width of [390, 1280]) {
  test(`dedicated Astral book preserves scope, snapshots and secret conditions (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.waitForFunction(() => window.YoruWorldbookLibrary);
    await page.evaluate(() => {
      GameState.current = { location: '永夜領', npcs: [], events: [], worldbookLibrary: {
        version: 1, enabled: ['sunrise-geography-demo', 'simulator-original-commands'], installed: [], pinned: {}
      } };
      App.saveStory = () => { window.astralSaved = JSON.stringify(GameState.current); };
      YoruWorldbookLibrary.open();
    });
    const modal = page.locator('.ylb-modal');
    const master = modal.getByRole('checkbox', { name: '啟用整本 世界模擬器－AV異世界（部分搬入）', exact: true });
    await expect(master).not.toBeChecked();
    const book = master.locator('xpath=ancestor::section[contains(@class,"ylb-collection")]');
    await expect(book).toContainText('作品專用');
    await expect(book).toContainText('33 條資料');
    await master.check();
    await expect(master).toBeChecked();
    const saved = await page.evaluate(() => JSON.parse(window.astralSaved));
    expect(saved.worldbookLibrary.enabled).not.toContain('sunrise-geography-demo');
    expect(saved.worldbookLibrary.enabled).toContain('simulator-original-commands');
    const owned = Object.values(saved.worldbookLibrary.pinned).filter(p => p.meta.world === 'astral-continent');
    expect(owned).toHaveLength(4);
    expect(owned.flatMap(p => p.entries)).toHaveLength(33);
    await book.locator('.ylb-chapters > summary').click();
    for (const title of ['世界與地理', '人物檔案', '魔法與道具', '勢力與暗線']) {
      await expect(book.getByText(title, { exact: true })).toBeVisible();
    }
    const recalled = await page.evaluate(() => {
      const config = GameState.current.worldbookLibrary;
      const packs = Object.values(config.pinned);
      const pick = flags => YoruWorldbookLibrary.select(packs, config.enabled,
        { world: 'astral-continent', latestUser: '造園者', flags }, { maxChars: 10000, maxEntries: 12 }).text;
      return { locked: pick([]), unlocked: pick(['已得知世界真相']) };
    });
    expect(recalled.locked).not.toContain('更高維度');
    expect(recalled.unlocked).toContain('更高維度');
    await modal.getByRole('button', { name: '關閉', exact: true }).click();
    await page.evaluate(() => {
      const saved = JSON.parse(window.astralSaved);
      saved.worldbookLibrary = CharacterEngine.normalizeWorldbookLibrary(saved.worldbookLibrary);
      GameState.current = saved;
      YoruWorldbookLibrary.open();
    });
    await expect(master).toBeChecked();
    expect(await page.evaluate(() => GameState.current.worldbookLibrary.pinned['astral-world-geography'].entries.length)).toBe(8);
    await modal.getByRole('button', { name: '關閉', exact: true }).click();
    await page.evaluate(() => {
      GameState.current = { location: '', npcs: [], events: [] };
      YoruWorldbookLibrary.open();
    });
    await expect(master).not.toBeChecked();
  });
}

for (const width of [320, 390, 1280]) {
  test(`worldbook text list keeps titles and controls within each row (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.waitForFunction(() => window.YoruWorldbookLibrary);
    await page.evaluate(() => {
      const imported = (id, name) => ({
        schema: 'yorubay-worldbook-pack', version: 1,
        meta: { id, name, world: 'general', visibility: 'private' },
        entries: [{ id: 'background', mode: 'keyword', keywords: ['港口'], content: '港口的日常背景。' }]
      });
      GameState.current = { location: '', npcs: [], events: [], worldbookLibrary: {
        version: 1, enabled: [], pinned: {}, installed: [
          imported('personal-adventure', '我的奇幻冒險世界書'),
          imported('personal-life', '我的都市日常世界書')
        ]
      } };
      App.saveStory = () => {};
      YoruWorldbookLibrary.open();
    });
    const modal = page.locator('.ylb-modal');
    const collections = modal.locator('.ylb-collection');
    await expect(collections.first()).toBeVisible();
    await expect(modal.locator('img, picture, canvas')).toHaveCount(0);
    await expect(modal.locator('.ylb-collection-copy strong', { hasText: '我的奇幻冒險世界書' })).toBeVisible();
    await expect(modal.locator('.ylb-collection-copy strong', { hasText: '我的都市日常世界書' })).toBeVisible();
    await expect(modal.locator('.ylb-chapters[open]')).toHaveCount(0);
    await expect(modal.locator('select[aria-label="世界書召回模式"]')).not.toBeVisible();
    const geometry = await modal.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      return {
        overflow: node.scrollWidth > node.clientWidth + 1,
        rows: [...node.querySelectorAll('.ylb-collection')].map(row => {
          const title = row.querySelector('.ylb-collection-copy strong').getBoundingClientRect();
          const control = row.querySelector('.ylb-collection-head input').getBoundingClientRect();
          return { height: row.getBoundingClientRect().height, titleWidth: title.width,
            titleInside: title.left >= bounds.left && title.right <= bounds.right,
            controlWidth: control.width, controlHeight: control.height };
        })
      };
    });
    expect(geometry.overflow).toBe(false);
    for (const row of geometry.rows) {
      expect(row.height).toBeLessThan(160);
      expect(row.titleWidth).toBeGreaterThan(140);
      expect(row.titleInside).toBe(true);
      expect(row.controlWidth).toBeLessThanOrEqual(40);
      expect(row.controlHeight).toBeLessThanOrEqual(24);
    }
    const book = modal.locator('.ylb-collection').filter({ hasText: '我的都市日常世界書' });
    await book.getByRole('checkbox', { name: '啟用 我的都市日常世界書', exact: true }).check();
    await expect(book).toContainText('已啟用');
    expect(await page.evaluate(() => GameState.current.worldbookLibrary.enabled)).toContain('personal-life');
    await book.locator('.ylb-chapters > summary').click();
    const chapter = book.locator('.ylb-row input[type="checkbox"]');
    await expect(chapter).toBeVisible();
    const chapterSize = await chapter.boundingBox();
    expect(chapterSize.width).toBeLessThanOrEqual(24);
    await chapter.uncheck();
    expect(await page.evaluate(() => GameState.current.worldbookLibrary.enabled)).not.toContain('personal-life');
    await modal.getByRole('button', { name: '關閉', exact: true }).click();
    await expect(modal).toHaveCount(0);
  });
}

for (const width of [1280, 390]) {
  test(`worldbook mode UI and story-local persistence (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.waitForFunction(() => window.YoruWorldbookLibrary && window.BAOLorebook);
    await page.evaluate(() => {
      GameState.current = { location: '中央商業區', npcs: [], events: [], worldbookLibrary: {
        version: 1, enabled: ['sunrise-geography-demo'], installed: [], pinned: {}
      } };
      App.saveStory = () => { window.recallSaved = JSON.stringify(GameState.current); };
      YoruWorldbookLibrary.open();
    });
    const backdrop = page.locator('.ylb-backdrop').last();
    const modal = backdrop.locator('.ylb-modal');
    const mode = modal.locator('select[aria-label="世界書召回模式"]');
    await expect(mode).toHaveValue('auto');
    await expect(page.locator('.ylb-backdrop')).toHaveCount(1);

    const sunriseMaster = modal.locator('input[aria-label="啟用整本 曙光市"]');
    const realmsMaster = modal.locator('input[aria-label="啟用整本 三界九域"]');
    const simulatorMaster = modal.locator('input[aria-label="啟用整本 通用世界模擬器"]');
    await expect(sunriseMaster).toHaveCount(1);
    await expect(realmsMaster).toHaveCount(1);
    await expect(simulatorMaster).toHaveCount(1);

    const simulator = simulatorMaster.locator('xpath=ancestor::section[contains(@class,"ylb-collection")]');
    await expect(simulator).toContainText('未啟用');
    const simulatorDetails = simulator.locator('details.ylb-chapters');
    await simulatorDetails.evaluate(node => { node.open = true; });
    for (const chapter of ['楚門世界與 NPC 運作','人物模板','題材與劇本','世界查詢與整理','親密描寫與細節']) {
      await expect(simulator.getByText(chapter, { exact: true })).toHaveCount(1);
    }
    for (const name of ['通用世界模擬器｜文風：NA','通用世界模擬器｜文風：Romantasy','通用世界模擬器｜文風：Erotica']) {
      await expect(modal.locator(`input[aria-label="${name}"]`)).not.toBeChecked();
    }
    const relationship = modal.locator('input[aria-label="通用世界模擬器｜人物模板"]');
    await expect(relationship).not.toBeChecked();
    await relationship.check();
    expect(await page.evaluate(() => JSON.parse(window.recallSaved).worldbookLibrary.enabled))
      .toContain('simulator-original-characters');
    const adventure = modal.locator('input[aria-label="通用世界模擬器｜題材與劇本"]');
    await expect(adventure).not.toBeChecked();
    await adventure.check();
    expect(await page.evaluate(() => JSON.parse(window.recallSaved).worldbookLibrary.pinned['simulator-original-genres'].entries.length)).toBe(36);
    const life = modal.locator('input[aria-label="通用世界模擬器｜世界查詢與整理"]');
    await expect(life).not.toBeChecked();
    await life.check();
    expect(await page.evaluate(() => JSON.parse(window.recallSaved).worldbookLibrary.pinned['simulator-original-commands'].entries.length)).toBe(12);
    const romance = modal.locator('input[aria-label="通用世界模擬器｜親密描寫與細節"]');
    await romance.check();
    expect(await page.evaluate(() => JSON.parse(window.recallSaved).worldbookLibrary.pinned['simulator-original-intimacy'].entries.length)).toBe(97);
    await modal.locator('.ylb-recall-explain summary').click();
    await mode.selectOption('off');
    expect(await page.evaluate(() => JSON.parse(window.recallSaved).worldbookLibrary.recallMode)).toBe('off');
    await modal.locator('[data-close]').click();
    await page.evaluate(() => {
      const saved = JSON.parse(window.recallSaved);
      saved.worldbookLibrary = CharacterEngine.normalizeWorldbookLibrary(saved.worldbookLibrary);
      GameState.current = saved;
      YoruWorldbookLibrary.open();
    });
    await expect(mode).toHaveValue('off');
    await expect(relationship).toBeChecked();
    expect(await page.evaluate(() => GameState.current.worldbookLibrary.pinned['simulator-original-characters'].entries.length)).toBe(31);
    await modal.locator('.ylb-recall-explain summary').click();
    await mode.selectOption('scene');
    expect(await page.evaluate(() => GameState.current.worldbookLibrary.recallMode)).toBe('scene');
    expect(await page.evaluate(() => {
      const api = YoruWorldbookLibrary;
      const old = GameState.current;
      GameState.current = { location: '', npcs: [], events: [] };
      return { stale: api.setRecallMode('off', old), other: GameState.current.worldbookLibrary };
    })).toEqual({ stale: false, other: undefined });
    await modal.locator('[data-close]').click();
    await page.evaluate(() => YoruWorldbookLibrary.open());
    await expect(mode).toHaveValue('auto');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
  });
}


for (const width of [390,1280]) {
  test('worldbook discovery finds topics without changing collection apply scope ('+width+'px)', async ({page}) => {
    await page.setViewportSize({width,height:844});
    await page.goto('/');
    await page.waitForFunction(() => window.YoruWorldbookLibrary && window.BAOLorebook);
    await page.evaluate(() => {
      GameState.current = {
        location:'中央商業區',npcs:[],events:[],
        worldbookLibrary:{version:1,enabled:['sunrise-geography-demo'],installed:[],pinned:{}}
      };
      App.saveStory=()=>{};
      YoruWorldbookLibrary.open();
    });
    const modal=page.locator('.ylb-modal');
    const search=modal.getByRole('searchbox',{name:'搜尋世界書主題或章節'});
    await expect(search).toBeVisible();
    const collection=modal.locator('.ylb-collection');
    await expect(collection.first()).toBeVisible();
    const initial=await collection.count();
    expect(initial).toBeGreaterThan(2);

    await search.fill('楚門世界與 NPC 運作');
    await expect(modal.locator('.ylb-collection:visible')).toHaveCount(1);
    const visible=modal.locator('.ylb-collection:visible');
    await expect(visible).toContainText('通用世界模擬器');
    await expect(visible.locator('details.ylb-chapters')).toHaveAttribute('open','');
    await expect(modal.locator('.ylb-result-count')).toContainText('顯示 1 /');

    const master=visible.getByRole('checkbox',{name:'啟用整本 通用世界模擬器'});
    await master.check();
    await expect(modal.locator('.ylb-collection:visible')).toHaveCount(1);
    const enabled=await page.evaluate(()=>GameState.current.worldbookLibrary.enabled);
    expect(enabled).toContain('simulator-original-characters');
    expect(enabled).toContain('simulator-original-genres');

    await search.fill('沒有這個世界書');
    await expect(modal.locator('.ylb-collection:visible')).toHaveCount(0);
    await expect(modal.locator('.ylb-empty-results')).toBeVisible();
    await search.fill('');

    await modal.getByRole('button',{name:'已啟用',exact:true}).click();
    await expect(modal.locator('.ylb-collection:visible')).not.toHaveCount(0);
    await expect(modal.getByRole('button',{name:'已啟用'})).toHaveAttribute('aria-pressed','true');

    await modal.locator('button[data-ylb-filter="mine"]').click();
    await expect(modal.locator('.ylb-collection:visible')).toHaveCount(0);
    await expect(modal.locator('.ylb-empty-results')).toContainText('還沒有私人世界書');
    await modal.getByRole('button',{name:'全部',exact:true}).click();
    await expect(modal.locator('.ylb-collection:visible')).toHaveCount(initial);
    await expect(modal.locator('.ylb-recall-explain')).not.toHaveAttribute('open','');
    await modal.locator('.ylb-recall-explain summary').click();
    await expect(modal.locator('.ylb-recall-explain')).toHaveAttribute('open','');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
  });
}

for (const width of [390,1280]) {
  test(`player supplements are independent of memory and survive story restore (${width}px)`, async ({page})=>{
    await page.setViewportSize({width,height:844}); await page.goto('/');
    await page.waitForFunction(()=>window.YoruWorldbookLibrary?.openSupplements && window.BAOExtensionLoadHealth?.snapshot().story==='ready' && window.BAOExtensionLoadHealth?.snapshot().world==='ready' && App.characters?.length && Storage.status().ready);
    await page.evaluate(()=>{
      App.activeCharacter=App.characters[0];
      App.config={persona:{name:'旅人'},narrativeMode:'immersive',displayMode:'text',api:{model:'mock'},memory:{mode:'rounds',maxRounds:20,maxContext:32000}};
      GameState.create(App.activeCharacter,App.config);Chat.reset();Chat.add('assistant','開場。');Chat.add('user','查看城鎮。');
      GameState.current.memorySlots=[{id:'old',title:'約定',text:'MEMORY_KEEP_391',enabled:true}];
      App.renderChatShell(false);App.showView('chat');
      App.saveStory=()=>true;
    });
    const entry=page.locator('#bao-story-supplements-entry');
    await expect(entry).toHaveCount(1);
    await entry.evaluate(node=>node.click());
    const modal=page.getByRole('dialog',{name:'故事補充（Mod）',exact:true});
    await expect(modal).toBeVisible();
    await modal.getByLabel('標題').fill('港口');await modal.getByLabel('補充內容').fill('MOD_HARBOR_391');
    await modal.getByRole('button',{name:'新增補充',exact:true}).click();
    const toggle=modal.getByRole('checkbox',{name:'啟用 港口',exact:true});
    await expect(toggle).not.toBeChecked();
    expect(await page.evaluate(async()=>JSON.stringify(await App.buildMessages()))).not.toContain('MOD_HARBOR_391');
    await toggle.check();
    expect(await page.evaluate(async()=>JSON.stringify(await App.buildMessages()))).toContain('MOD_HARBOR_391');
    await modal.getByRole('button',{name:'編輯',exact:true}).click();
    await modal.getByLabel('補充內容').fill('MOD_UPDATED_391');await modal.getByRole('button',{name:'保存修改',exact:true}).click();
    expect(await page.evaluate(async()=>JSON.stringify(await App.buildMessages()))).toContain('MOD_UPDATED_391');
    await toggle.uncheck();
    expect(await page.evaluate(async()=>JSON.stringify(await App.buildMessages()))).not.toContain('MOD_UPDATED_391');
    expect(await page.evaluate(()=>GameState.current.memorySlots)).toEqual([{id:'old',title:'約定',text:'MEMORY_KEEP_391',enabled:true}]);
    await modal.getByRole('button',{name:'關閉',exact:true}).click();
    await page.evaluate(()=>{
      const restored=JSON.parse(JSON.stringify(GameState.current));
      restored.worldbookLibrary=CharacterEngine.normalizeWorldbookLibrary(restored.worldbookLibrary);
      GameState.current=restored;YoruWorldbookLibrary.openSupplements();
    });
    await expect(modal.getByText('MOD_UPDATED_391',{exact:true})).toBeVisible();await expect(toggle).not.toBeChecked();
    expect(await modal.evaluate(node=>node.scrollWidth<=node.clientWidth+2)).toBe(true);
    page.once('dialog',d=>d.accept());await modal.getByRole('button',{name:'刪除',exact:true}).click();
    await expect(toggle).toHaveCount(0);
  });
}

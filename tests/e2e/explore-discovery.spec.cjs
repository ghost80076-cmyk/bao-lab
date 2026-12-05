const { test, expect } = require('@playwright/test');

async function chooseFilter(page, name) {
  const tools = page.locator('#explore-discovery-tools');
  await tools.locator('[data-explore-filter-open]').click();
  const dialog = page.locator('#explore-filter-sheet');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name, exact: true }).click();
  await dialog.getByRole('button', { name: '完成', exact: true }).click();
}


for (const viewport of [
  { width:320, height:568 },
  { width:390, height:844 },
  { width:1180, height:820 }
]) {
  test(`explore polish retains usable search, filter and favorite controls at ${viewport.width}px`, async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('yorubay:explore-continuity:v1'));
    await page.setViewportSize(viewport);
    await page.goto('./');
    await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
    await page.evaluate(() => App.showView('explore'));

    const searchInput = page.locator('#explore-search-input');
    const searchBox = page.locator('.explore-search-box');
    await searchInput.focus();
    await expect(searchBox).toHaveCSS('outline-style', 'solid');
    await expect(searchBox).toHaveCSS('outline-width', '2px');
    await searchInput.fill('學院');
    await expect(page.locator('.explore-search-clear')).toBeVisible();

    const bounds = async selector => page.locator(selector).first().boundingBox();
    for (const selector of ['.explore-search-clear', '[data-explore-filter-open]']) {
      const box = await bounds(selector);
      expect(box?.width || 0, selector + ' hit width').toBeGreaterThanOrEqual(44);
      expect(box?.height || 0, selector + ' hit height').toBeGreaterThanOrEqual(44);
    }

    await page.locator('.explore-search-clear').click();
    await expect(page.locator('.explore-search-clear')).toBeHidden();

    const card = page.locator('#character-list [data-character-id="night-sky-magic-academy"]');
    await expect(card).toBeVisible();
    const favorite = card.locator('[data-explore-favorite]');
    // On a 390px phone, the discovery heading and filters should no longer
    // push the poster row below most of the first viewport. Keep 320px stacked.
    if (viewport.width === 390) {
      // Check the first actually visible catalog card, not the named card below.
      // The magic-academy fixture can appear several rows down after sorting.
      // Wait for the actual stylesheet, independent of its cache version.
      // The Explore fold contract should not break when Home/Detail CSS revs.
      await page.waitForFunction(() => [...document.styleSheets].some(sheet =>
        sheet.href && new URL(sheet.href).pathname.endsWith('/css/bao-editorial-cinema.css')));
      const firstCard = page.locator('#character-list .character-card:visible').first();
      await expect(firstCard).toBeVisible();
      await expect.poll(() => firstCard.evaluate(node =>
        node.getBoundingClientRect().top + window.scrollY
      )).toBeLessThan(600);
      const searchRect = await searchBox.boundingBox();
      const filterRect = await page.locator('[data-explore-filter-open]').boundingBox();
      expect(Math.abs(((searchRect?.y || 0) + (searchRect?.height || 0)) - ((filterRect?.y || 0) + (filterRect?.height || 0)))).toBeLessThanOrEqual(3);
    }
    if (viewport.width === 320) {
      const searchRect = await searchBox.boundingBox();
      const filterRect = await page.locator('[data-explore-filter-open]').boundingBox();
      expect(filterRect?.y || 0).toBeGreaterThanOrEqual((searchRect?.y || 0) + (searchRect?.height || 0));
    }
    const favoriteBox = await favorite.boundingBox();
    expect(favoriteBox?.width || 0).toBeGreaterThanOrEqual(44);
    expect(favoriteBox?.height || 0).toBeGreaterThanOrEqual(44);
    if (viewport.width <= 700) {
      const badges = await card.evaluate(node => {
        const row = node.querySelector('.explore-card-badge-row')?.getBoundingClientRect();
        const action = node.querySelector('[data-explore-favorite]')?.getBoundingClientRect();
        return { badgeRight:row?.right || 0, favoriteLeft:action?.left || 0 };
      });
      expect(badges.badgeRight).toBeLessThanOrEqual(badges.favoriteLeft + 1);
    }

    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-explore-filter-open]').click();
    const sheet = page.locator('#explore-filter-sheet');
    await expect(sheet).toBeVisible();
    const option = sheet.getByRole('button', { name:'世界模擬', exact:true });
    const optionBox = await option.boundingBox();
    expect(optionBox?.height || 0, 'filter option hit height').toBeGreaterThanOrEqual(44);
    await page.screenshot({ path:`test-results/explore-polish-filter-${viewport.width}.png`, animations:'disabled' });
    await option.click();
    await sheet.getByRole('button', { name:'完成', exact:true }).click();
    const chip = page.locator('#explore-active-filters button').first();
    await expect(chip).toBeVisible();
    const chipBox = await chip.boundingBox();
    expect(chipBox?.height || 0, 'active filter hit height').toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path:`test-results/explore-polish-gallery-${viewport.width}.png`, animations:'disabled' });
  });
}



test('explore page lets players search works and filter capabilities without exposing R18 by default', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));

  await page.evaluate(() => App.showView('explore'));
  await expect(page.locator('#explore-view')).toHaveClass(/active/);
  await expect(page.locator('#explore-view h2')).toContainText('故事');

  const tools = page.locator('#explore-discovery-tools');
  const input = tools.locator('#explore-search-input');
  await expect(tools).toBeVisible();
  await expect(input).toBeVisible();
  await tools.locator('[data-explore-filter-open]').click();
  const filterDialog = page.locator('#explore-filter-sheet');
  await expect(filterDialog.getByRole('button', { name: '世界模擬', exact: true })).toBeVisible();
  await expect(filterDialog.getByRole('button', { name: '互動畫面', exact: true })).toBeVisible();
  await filterDialog.locator('[data-explore-filter-close]').click();

  const adultVisible = await page.locator('#character-list [data-character-id="desire-district"]:visible').count();
  expect(adultVisible).toBe(0);

  await input.fill('魔法學院');
  await expect.poll(() => page.locator('#character-list [data-character-id]:visible').count()).toBe(1);
  await expect(page.locator('#character-list [data-character-id="night-sky-magic-academy"]')).toBeVisible();
  await expect(page.locator('#explore-result-count')).toContainText('目前顯示 1 個作品');

  await tools.getByRole('button', { name: '清除', exact: true }).click();
  await expect.poll(() => page.locator('#character-list [data-character-id]:visible').count()).toBeGreaterThan(1);

  await page.evaluate(() => {
    if (!App.characters.some(item => item.id === 'explore-basic-e2e')) {
      App.characters.unshift(CharacterEngine.normalize({
        id: 'explore-basic-e2e',
        name: '純文字測試作品',
        title: '純文字測試作品',
        description: '沒有世界模擬也沒有互動 UI。',
        category: 'male',
        rating: 'general',
        tags: ['測試'],
        system_prompt: 'test',
        greeting: 'test',
        supported_modes: { immersive: true, world: false },
        supported_display: { text: true, ui: false },
        source: 'custom'
      }));
    }
    App.renderCharacters('all');
  });
  await expect(page.locator('#character-list [data-character-id="explore-basic-e2e"]')).toBeVisible();

  await chooseFilter(page, '世界模擬');
  await expect(page.locator('#character-list [data-character-id="explore-basic-e2e"]')).toBeHidden();

  await input.fill('純文字測試作品');
  await expect(page.locator('#explore-search-empty')).toBeVisible();
  await expect(page.locator('#explore-result-count')).toContainText('目前顯示 0 個作品');

  await tools.locator('[data-explore-reset]').click();
  await expect(page.locator('#character-list [data-character-id="explore-basic-e2e"]')).toBeVisible();

  const dimensions = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    viewport: innerWidth,
    toolsRight: document.getElementById('explore-discovery-tools').getBoundingClientRect().right
  }));
  expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewport + 1);
  expect(dimensions.toolsRight).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test('female-oriented filtering follows the work label even when the lead character is male', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.getByRole('button', { name: '作品', exact: true }).click();

  await chooseFilter(page, '女性向');
  await expect(page.locator('#character-list [data-character-id="linchenfeng"]')).toBeVisible();
  await expect(page.locator('#character-list [data-character-id="unhealed-bonds"]')).toBeVisible();

  const visibleIds = await page.locator('#character-list [data-character-id]:visible')
    .evaluateAll(nodes => nodes.map(node => node.dataset.characterId));
  const categories = await page.evaluate(ids =>
    ids.map(id => App.characters.find(item => item.id === id)?.category), visibleIds
  );
  expect(categories.length).toBeGreaterThan(0);
  expect(categories.every(category => category === 'female')).toBe(true);
});

test('poster cards keep audience/update badges compact and the title in the lower half', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('yorubay:explore-continuity:v1'));
  // Freeze near the catalog's 2026-10-08 publication fixture so NEW/UPDATED assertions
  // remain meaningful after the real 30-day freshness window expires.
  await page.clock.setFixedTime(new Date('2026-10-15T12:00:00Z'));
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.getByRole('button', { name: '作品', exact: true }).click();

  const card = page.locator('#character-list [data-character-id="linchenfeng"]');
  await expect(card).toBeVisible();
  await expect(card.locator('.category-badge')).toHaveText('女性向');
  await expect(card.locator('.explore-update-badge')).toHaveText('NEW');

  const layout = await card.evaluate(node => {
    const cardRect = node.getBoundingClientRect();
    const category = node.querySelector('.category-badge')?.getBoundingClientRect();
    const update = node.querySelector('.explore-update-badge')?.getBoundingClientRect();
    const title = node.querySelector('.character-content h3')?.getBoundingClientRect();
    return { card: cardRect.toJSON(), category: category?.toJSON(), update: update?.toJSON(), title: title?.toJSON() };
  });
  expect(layout.category).toBeTruthy();
  expect(layout.update).toBeTruthy();
  expect(layout.title).toBeTruthy();
  expect(Math.abs(layout.update.top - layout.category.top)).toBeLessThanOrEqual(2);
  expect(layout.update.left).toBeGreaterThanOrEqual(layout.category.right + 4);
  expect(layout.title.top).toBeGreaterThanOrEqual(layout.card.top + layout.card.height * 0.55);
});

test('explore search matches tags and does not change the current category gate', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.getByRole('button', { name: '作品', exact: true }).click();

  const tools = page.locator('#explore-discovery-tools');
  const input = tools.locator('#explore-search-input');

  await input.fill('長篇');
  await expect.poll(() => page.locator('#character-list [data-character-id]:visible').count()).toBeGreaterThan(0);

  await page.evaluate(() => {
    App.renderCharacters('female');
  });
  await expect.poll(() => page.evaluate(() => window.BAOExploreDiscovery?.state?.category)).toBe('female');
  await input.fill('歌舞伎町');
  const visible = page.locator('#character-list [data-character-id]:visible');
  await expect.poll(() => visible.count()).toBeGreaterThan(0);

  // Category/query state changes before the scheduled card paint. Wait for
  // the actual visible result, collecting IDs and metadata in the same turn.
  await expect.poll(() => visible.evaluateAll(nodes => nodes.length > 0 && nodes.every(node =>
    App.characters.find(item => item.id === node.dataset.characterId)?.category === 'female'
  ))).toBe(true);
});


test('explore keeps favorites and recently viewed works on this device', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('yorubay:explore-continuity:v1'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.evaluate(() => App.showView('explore'));

  const target = page.locator('#character-list [data-character-id="night-sky-magic-academy"]');
  await expect(target).toBeVisible();

  const favorite = target.locator('[data-explore-favorite]');
  await expect(favorite).toHaveAttribute('aria-pressed', 'false');
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');

  const tools = page.locator('#explore-discovery-tools');
  await chooseFilter(page, '★ 收藏');
  await expect(target.locator('.explore-card-context')).toContainText('收藏中');
  await expect.poll(() => page.locator('#character-list [data-character-id]:visible').count()).toBe(1);
  await expect(target).toBeVisible();

  await target.locator('.character-image-wrap').click();
  await expect(page.locator('#explore-work-preview')).toBeVisible();
  await page.locator('#explore-work-preview').getByRole('button', { name: '查看作品', exact: true }).click();
  await expect(page.locator('#detail-view')).toHaveClass(/active/);
  await page.evaluate(() => App.showView('explore'));
  await expect(page.locator('#explore-view')).toHaveClass(/active/);

  await chooseFilter(page, '最近看過');
  await expect.poll(() => page.locator('#character-list [data-character-id]:visible').count()).toBe(1);
  await expect(target).toBeVisible();
  await expect(target.locator('.explore-card-context')).toContainText('上次看過');

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yorubay:explore-continuity:v1') || '{}'));
  expect(saved.favorites).toContain('night-sky-magic-academy');
  expect(saved.recent[0].id).toBe('night-sky-magic-academy');

  const dimensions = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    viewport: innerWidth
  }));
  expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewport + 1);
});


test('explore surfaces player-relative NEW and UPDATED from explicit published versions', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('yorubay:explore-continuity:v1'));
  // Freeze near the catalog's 2026-10-08 publication fixture so NEW/UPDATED assertions
  // remain meaningful after the real 30-day freshness window expires.
  await page.clock.setFixedTime(new Date('2026-10-15T12:00:00Z'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.evaluate(() => App.showView('explore'));

  const publishedVersion = await page.evaluate(() => App.characterManifest.find(entry => entry.id === 'night-sky-magic-academy').published_version);
  const tools = page.locator('#explore-discovery-tools');
  const target = page.locator('#character-list [data-character-id="night-sky-magic-academy"]');
  await expect(target).toBeVisible();
  await expect(target.locator('.explore-update-badge')).toHaveText('NEW');
  await expect(target.locator('.explore-card-capabilities')).toHaveCount(0);

  await page.waitForFunction(() =>
    [...document.styleSheets].some(sheet => String(sheet.href || '').includes('bao-editorial-cinema.css'))
  );
  await chooseFilter(page, '有近期更新');
  await expect(target).toBeVisible();
  await expect(page.locator('#explore-result-count')).toContainText('目前顯示');

  await target.locator('.character-image-wrap').click();
  await expect(page.locator('#explore-work-preview')).toBeVisible();
  await page.locator('#explore-work-preview').getByRole('button', { name: '查看作品', exact: true }).click();
  await expect(page.locator('#detail-view')).toHaveClass(/active/);
  await expect(page.locator('#character-detail .explore-detail-version')).toContainText('公開版本 v' + publishedVersion);
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yorubay:explore-continuity:v1') || '{}'));
  expect(saved.recent[0].seenVersion).toBe(publishedVersion);

  await page.evaluate(() => App.showView('explore'));
  await expect(target.locator('.explore-update-badge')).toHaveCount(0);

  // A catalog-only metadata edit must not look like new story content.
  await page.evaluate(() => {
    const item = App.characterManifest.find(entry => entry.id === 'night-sky-magic-academy');
    item.updated_at = new Date(Date.now() - 30_000).toISOString();
    BAOExploreDiscovery.apply();
  });
  await expect(target.locator('.explore-update-badge')).toHaveCount(0);

  // A player-facing release increments the version and release timestamp.
  await page.evaluate(() => {
    const item = App.characterManifest.find(entry => entry.id === 'night-sky-magic-academy');
    item.published_version += 1;
    item.version_published_at = new Date(Date.now() - 60_000).toISOString();
    item.updated_at = item.version_published_at;
    BAOExploreDiscovery.apply();
  });
  await expect(target.locator('.explore-update-badge')).toHaveText('UPDATED');
  await expect(target.locator('.explore-update-badge')).toHaveAttribute('aria-label', '你看過這個作品，但現在有新版 v' + (publishedVersion + 1));

  await chooseFilter(page, '有近期更新');
  await expect(target.locator('.explore-card-context')).toContainText('v' + (publishedVersion + 1));

  await page.evaluate(() => BAOExploreDiscovery.markViewed('night-sky-magic-academy', Date.now()));
  await expect(target.locator('.explore-update-badge')).toHaveCount(0);

  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yorubay:explore-continuity:v1') || '{}'));
  expect(saved.recent[0].seenUpdatedAt).toBeGreaterThan(0);
  expect(saved.recent[0].seenVersion).toBe(publishedVersion + 1);
});


test('explore cards change information emphasis by browsing context', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('yorubay:explore-continuity:v1', JSON.stringify({
      favorites: ['night-sky-magic-academy'],
      recent: [{
        id: 'night-sky-magic-academy',
        viewedAt: Date.now() - 60_000,
        seenUpdatedAt: Date.parse('2026-09-29T11:27:09Z'),
        seenVersion: 1
      }]
    }));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.evaluate(() => App.showView('explore'));

  const tools = page.locator('#explore-discovery-tools');
  const target = page.locator('#character-list [data-character-id="night-sky-magic-academy"]');

  await chooseFilter(page, '最近看過');
  await expect(target.locator('.explore-card-context')).toContainText('上次看過');
  await expect(target.locator('.character-content > .tags')).toBeHidden();

  await chooseFilter(page, '★ 收藏');
  await expect(target.locator('.explore-card-context')).toContainText('收藏中');

  // A fixed September timestamp is no longer a recent update in November.
  // Keep this a visible-context test rather than inspecting an old hidden card.
  await page.evaluate(() => {
    const entry = App.characterManifest.find(item => item.id === 'night-sky-magic-academy');
    entry.updated_at = entry.version_published_at = new Date().toISOString();
  });
  await chooseFilter(page, '有近期更新');
  await expect(target).toBeVisible();
  await expect(target.locator('.explore-card-context')).toContainText('更新於');
});


test('explore preview stays catalog-only and repeated apply does not reinsert stable cards', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.evaluate(() => App.showView('explore'));
  await page.waitForTimeout(50);

  const target = page.locator('#character-list [data-character-id="night-sky-magic-academy"]');
  await expect(target).toBeVisible();
  await expect(target.locator('.character-content > p')).toBeHidden();
  await expect(target.locator('.character-content > .tags')).toBeHidden();

  const stable = await page.evaluate(async () => {
    const list = document.getElementById('character-list');
    let childListMutations = 0;
    const observer = new MutationObserver(records => {
      childListMutations += records.filter(record => record.type === 'childList' && record.target === list).length;
    });
    observer.observe(list, { childList: true });

    window.__exploreFullLoads = 0;
    const originalLoadCharacter = App.loadCharacter.bind(App);
    App.loadCharacter = async function(...args) {
      window.__exploreFullLoads += 1;
      return originalLoadCharacter(...args);
    };

    BAOExploreDiscovery.apply();
    BAOExploreDiscovery.apply();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    observer.disconnect();
    return childListMutations;
  });
  expect(stable).toBe(0);

  await target.locator('.character-image-wrap').click();
  const preview = page.locator('#explore-work-preview');
  await expect(preview).toBeVisible();
  await expect(preview.getByText('STORY PREVIEW', { exact: true })).toHaveCount(0);
  await expect(preview.locator('.explore-work-preview-head h3')).toBeVisible();
  await expect(preview.locator('[data-explore-preview-description]')).not.toHaveText('');
  await expect.poll(() => page.evaluate(() => window.__exploreFullLoads)).toBe(0);

  await preview.getByRole('button', { name: '查看作品', exact: true }).click();
  await expect(page.locator('#detail-view')).toHaveClass(/active/);
  await expect.poll(() => page.evaluate(() => window.__exploreFullLoads)).toBe(1);
});


for (const width of [390, 1280]) {
  test(`catalog preview follows the selected YoruBay appearance while preserving art (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./');
    await page.waitForFunction(() => Boolean(window.YoruExperience?.choose && window.BAOExploreDiscovery && App.characters?.length));
    await page.evaluate(() => App.showView('explore'));
    const card = page.locator('#character-list [data-character-id="night-sky-magic-academy"]');
    await expect(card).toBeVisible();
    await card.locator('.character-image-wrap').click();
    const preview = page.locator('#explore-work-preview');
    await expect(preview).toBeVisible();
    await expect(preview.locator('.explore-work-preview-head h3')).not.toBeEmpty();
    const imageBefore = await preview.locator('[data-explore-preview-image]').getAttribute('src');

    for (const theme of ['mist', 'dawn', 'dusk', 'sunset']) {
      await page.evaluate(value => YoruExperience.choose({ theme:value }), theme);
      const state = await preview.evaluate(dialog => {
        const probe = document.createElement('span');
        document.body.appendChild(probe);
        const themeColor = (variable, property) => {
          probe.style[property] = `var(${variable})`;
          return getComputedStyle(probe)[property];
        };
        const result = {
          panel:getComputedStyle(dialog).backgroundColor,
          title:getComputedStyle(dialog.querySelector('.explore-work-preview-head h3')).color,
          description:getComputedStyle(dialog.querySelector('.explore-work-preview-description')).color,
          meta:getComputedStyle(dialog.querySelector('.explore-work-preview-meta')).color,
          action:getComputedStyle(dialog.querySelector('.explore-work-preview-actions')).backgroundImage,
          expectedSurface:themeColor('--yoru-surface','backgroundColor'),
          expectedText:themeColor('--yoru-text','color'),
          expectedMuted:themeColor('--yoru-muted','color'),
          image:dialog.querySelector('[data-explore-preview-image]').getAttribute('src'),
          overflow:document.documentElement.scrollWidth-innerWidth,
        };
        probe.remove();
        return result;
      });
      expect(state.panel, theme+' panel').toBe(state.expectedSurface);
      expect(state.title, theme+' title').toBe(state.expectedText);
      expect(state.description, theme+' description').toBe(state.expectedText);
      expect(state.meta, theme+' metadata').toBe(state.expectedMuted);
      expect(state.action).toContain('linear-gradient');
      expect(state.image).toBe(imageBefore);
      expect(state.overflow).toBeLessThanOrEqual(2);
    }
    await preview.getByRole('button', { name:'繼續瀏覽' }).click();
    await expect(preview).toBeHidden();
    await expect(card).toBeVisible();
  });
}

for (const width of [390, 1280]) {
  test(`public classification survives lazy loading and keeps adult premises separate (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./');
    await page.waitForFunction(() => Boolean(window.BAOExploreDiscovery && App.characters?.length));
    await page.evaluate(async () => {
      while (App.hasMoreCharacterCatalog()) await App.loadMoreCharacters();
      App.showView('explore');
      App.renderCharacters('all');
    });
    const solo = page.locator('#character-list [data-character-id="kurobane-yume-solo"]');
    await expect(solo).toBeVisible();
    await expect(solo.locator('.category-badge')).toHaveText('男性向');
    await expect(solo.locator('.rating-badge')).toHaveCount(0);
    await expect(page.locator('#character-list [data-character-id="desire-district"]')).toHaveCount(0);
    await chooseFilter(page, '世界');
    await expect(page.locator('#character-list [data-character-id="night-sky-magic-academy"]')).toBeVisible();
    await expect(page.locator('#character-list [data-character-id="linchenfeng"]')).toBeHidden();
    await expect(solo).toBeHidden();
    await chooseFilter(page, '女性向');
    const target = page.locator('#character-list [data-character-id="across-the-hall"]');
    await expect(target).toBeVisible();
    await target.locator('.character-image-wrap').click();
    const preview = page.locator('#explore-work-preview');
    await expect(preview).toBeVisible();
    await expect(preview.locator('[data-explore-preview-rating]')).toHaveText('一般展示');
    await preview.getByRole('button', { name: '查看作品', exact: true }).click();
    await expect(page.locator('#detail-view')).toHaveClass(/active/);
    expect(await page.evaluate(() => ({
      category: BAOExploreDiscoveryCore.workCategory(App.activeCharacter),
      adult: BAOContentPreferences.isAdult(App.activeCharacter),
      discoverable: BAOContentPreferences.canExpose(App.activeCharacter),
      enabled: BAOContentPreferences.isAdultContentEnabled()
    }))).toEqual({ category: 'female', adult: true, discoverable: true, enabled: false });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(2);
  });
}

test('general audience and combined public metadata search remain available from the existing discovery sheet',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('./');
  await page.waitForFunction(()=>Boolean(window.BAOExploreDiscovery && App.characters?.length));
  await page.evaluate(()=>{
    for(const [id,category,tags,description] of [
      ['p1-general','general',['慢熱'],'海港日常'],
      ['p1-female','female',['慢熱'],'海港日常'],
      ['p1-other','general',['冒險'],'山區旅行']
    ]){
      App.characters.unshift(CharacterEngine.normalize({id,name:'探索測試'+id,title:'探索測試'+id,category,rating:'general',tags,description,source:'custom',system_prompt:'test',greeting:'test'}));
    }
    App.showView('explore');App.renderCharacters('all');
  });
  const input=page.locator('#explore-search-input');
  await expect(input).toHaveAttribute('placeholder','搜尋作品、作者、標籤…');
  await input.fill('海港 慢熱');
  const card=id=>page.locator('#character-list [data-character-id="'+id+'"]');
  await expect(card('p1-general')).toBeVisible();
  await expect(card('p1-female')).toBeVisible();
  await expect(card('p1-other')).toBeHidden();
  await page.locator('[data-explore-filter-open]').click();
  const sheet=page.locator('#explore-filter-sheet');
  await expect(sheet).not.toContainText('DISCOVER');
  await expect(sheet.getByRole('button',{name:'一般向',exact:true})).toBeVisible();
  await sheet.getByRole('button',{name:'一般向',exact:true}).click();
  await sheet.getByRole('button',{name:'完成',exact:true}).click();
  await expect(card('p1-general')).toBeVisible();
  await expect(card('p1-female')).toBeHidden();
  await expect(page.locator('#explore-active-filters')).toContainText('一般向');
  await page.screenshot({path:'test-results/p1-explore-search-390.png',animations:'disabled'});
  await page.locator('[data-explore-remove="category"]').click();
  await expect(card('p1-female')).toBeVisible();
  await expect(input).toHaveValue('海港 慢熱');
});

for (const width of [390,1180]) {
  test(`work preview and detail share the same collection without starting a story (${width}px)`,async({page})=>{
    await page.setViewportSize({width,height:844});
    await page.goto('./');
    await page.waitForFunction(()=>Boolean(window.BAOExploreDiscovery && App.characters?.length));
    await page.evaluate(()=>App.showView('explore'));
    const card=page.locator('#character-list [data-character-id="night-sky-magic-academy"]');
    await card.locator('.character-image-wrap').click();
    const preview=page.locator('#explore-work-preview');
    const favorite=preview.locator('[data-explore-work-favorite]');
    await expect(favorite).toHaveAttribute('aria-pressed','false');
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed','true');
    await expect(preview).toBeVisible();
    expect((await favorite.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.screenshot({path:`test-results/p1-preview-collection-${width}.png`,animations:'disabled'});
    await preview.getByRole('button',{name:'查看作品',exact:true}).click();
    await expect(page.locator('#detail-view')).toHaveClass(/active/);
    const detail=page.locator('#character-detail [data-explore-work-favorite]');
    await expect(detail).toHaveCount(1);
    await expect(detail).toHaveAttribute('aria-pressed','true');
    await detail.click();
    await expect(detail).toHaveAttribute('aria-pressed','false');
    await expect(page.locator('#detail-view')).toHaveClass(/active/);
    await detail.click();
    await expect(detail).toHaveAttribute('aria-pressed','true');
    await page.screenshot({path:`test-results/p1-detail-collection-${width}.png`,animations:'disabled'});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await page.evaluate(()=>App.showView('explore'));
    await expect(card.locator('[data-explore-favorite]')).toHaveAttribute('aria-pressed','true');
    await page.reload();
    await page.waitForFunction(()=>Boolean(window.BAOExploreDiscovery && App.characters?.length));
    await page.evaluate(()=>App.showView('explore'));
    await chooseFilter(page,'★ 收藏');
    await expect(card).toBeVisible();
    await card.locator('.character-image-wrap').click();
    await expect(favorite).toHaveAttribute('aria-pressed','true');
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed','false');
    await preview.getByRole('button',{name:'繼續瀏覽'}).click();
    await expect(card).toBeHidden();
    expect(await page.evaluate(()=>BAOExploreDiscovery.library().favorites.includes('night-sky-magic-academy'))).toBe(false);
  });
}

for (const viewport of [{width: 900, height: 780}, {width: 320, height: 568}]) {
  test(`a long work description keeps Start in view at ${viewport.width}px`, async ({page}) => {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await page.waitForFunction(() => window.BAOExploreDiscovery && App.characters.some(card => card.id === 'linchenfeng'));
    const longDescription = Array.from({length: 60}, (_, index) => `第 ${index+1} 段作品簡介，測試長文預覽。`).join('\n');
    await page.evaluate(description => {
      App.characters.find(card => card.id === 'linchenfeng').description = description;
      App.showView('explore');
      BAOExploreDiscovery.openPreview('linchenfeng');
    }, longDescription);

    const preview = page.locator('#explore-work-preview');
    const start = preview.getByRole('button', {name: '立即開始故事', exact: true});
    const scroll = preview.getByRole('region', {name: '作品資訊'});
    await expect(preview).toBeVisible();
    expect(await preview.locator('[data-explore-preview-description]').textContent()).toBe(longDescription);
    await expect(start).toBeInViewport({ratio: 1});
    await scroll.evaluate(node => { node.scrollTop = node.scrollHeight; });
    expect(await scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await expect(start).toBeInViewport({ratio: 1});
    await start.click();
    await expect(preview).toBeHidden();
    await expect.poll(() => page.evaluate(() => ({
      id: App.activeCharacter?.id,
      started: ['builder-view', 'chat-view'].some(id => document.getElementById(id)?.classList.contains('active'))
    }))).toEqual({id:'linchenfeng', started:true});
  });
}

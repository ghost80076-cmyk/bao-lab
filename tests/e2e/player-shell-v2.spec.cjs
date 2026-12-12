const { test, expect } = require('@playwright/test');

test.describe('Player 2.0 shell', () => {
  test('mobile uses a simple Home / Stories / Authors / My navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const nav = page.locator('#bao-mobile-nav');
    await expect(nav).toBeVisible({ timeout: 10000 });
    await expect(nav.locator('[data-player-nav]')).toHaveCount(4);
    await expect(nav.locator('[data-player-nav="authors"]')).toHaveAttribute('href', 'author');
    await expect(nav.locator('[data-player-nav="authors"]')).toContainText('作者');
    await expect(page.locator('.topbar nav')).toBeHidden();
    const homeSupport = page.locator('#bao-support-float');
    await expect(homeSupport).toBeVisible();
    await expect(homeSupport).toContainText('投餵肉包');

    await nav.locator('[data-player-nav="me"]').click();
    await expect(page.locator('#me-view')).toHaveClass(/active/);
    await expect(page.locator('#me-view a[href="account.html"]')).toBeVisible();
    await expect(page.locator('#bao-player-account-state')).toContainText(/未登入|已登入/);

    await nav.locator('[data-player-nav="home"]').click();
    await expect(page.locator('#home-view')).toHaveClass(/active/);

    await nav.locator('[data-player-nav="stories"]').click();
    await expect(page.locator('.story-tools-backdrop')).toBeVisible({ timeout: 10000 });
    await nav.locator('[data-player-nav="me"]').click();
    await expect(page.locator('.story-tools-backdrop')).toHaveCount(0);
    await expect(page.locator('#me-view')).toHaveClass(/active/);
  });

  test('desktop keeps the top navigation and exposes My without a bottom bar', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await expect(page.locator('#bao-me-nav')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#bao-mobile-nav')).toBeHidden();
    await expect(page.locator('.topbar nav a[href="account.html"]')).toBeHidden();
    await expect(page.locator('.topbar nav a[href*="ko-fi.com"]')).toBeHidden();
    const homeSupport = page.locator('#bao-support-float');
    await expect(homeSupport).toBeVisible();
    await expect(homeSupport).toContainText('投餵肉包');
    await expect(homeSupport.locator('.bao-character[data-bao-form="bun"]')).toHaveCount(1);
    const mascotButton = page.locator('#bao-mascot-launch');
    await expect(mascotButton).toBeVisible();
    // The mascot intentionally floats; force the synthetic click so Playwright does not wait for a stationary box.
    await mascotButton.click({ force: true });
    const mascotPanel = page.locator('#bao-mascot-panel');
    await expect(mascotPanel).toBeVisible();
    const mascotSupport = mascotPanel.getByRole('link', { name: '投餵肉包・支持夜灣' });
    await expect(mascotSupport).toBeVisible();
    await expect(mascotSupport.locator('.bao-character[data-bao-form="bun"]')).toHaveCount(1);
    await page.locator('#bao-mascot-close').click();
    await expect(page.locator('.topbar nav [data-bao-regex-link]')).toBeHidden();
    await expect(page.locator('.topbar nav #bao-drive-button')).toBeHidden();

    await page.locator('#bao-me-nav').click();
    await expect(page.locator('#me-view')).toHaveClass(/active/);
    await expect(page.locator('#me-view')).toContainText('故事預設留在這台裝置');
    await expect(page.locator('#me-view a[href="account.html"]')).toBeVisible();
    await page.locator('#me-view [data-bao-player-more] > summary').click();
    await expect(page.locator('#me-view a[href*="ko-fi.com"]')).toBeVisible();
  });
  test('desktop has a direct, visible character creation entry without changing mobile navigation', async ({ page }) => {
    for (const width of [1280, 920, 821]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const create = page.locator('.topbar nav a.bao-create-nav');
      await expect(create).toBeVisible();
      await expect(create).toHaveAttribute('href', 'character-studio.html');
      await expect(create).toHaveText('創卡');
      const author = page.locator('.topbar nav a[href="author"]');
      const navStyles = ['background-color', 'border-top-width', 'border-top-style', 'border-top-color', 'font-weight', 'color', 'padding'];
      for (const property of navStyles) {
        const expected = await author.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);
        await expect(create).toHaveCSS(property, expected);
      }
      const rect = await create.boundingBox();
      expect(rect).not.toBeNull();
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width);
    }

    await page.locator('.topbar nav a.bao-create-nav').click();
    await expect(page).toHaveURL(/\/character-studio\.html$/);
    await expect(page.locator('.studio-heading h1')).toHaveText('夜灣創作工作室');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.locator('.topbar nav a.bao-create-nav')).toBeHidden();
    await expect(page.locator('#bao-mobile-nav [data-player-nav]')).toHaveCount(4);
    await page.locator('#bao-mobile-nav [data-player-nav="me"]').click();
    await page.locator('#me-view [data-bao-player-more] > summary').click();
    await expect(page.locator('#me-view a[href="character-studio.html"]')).toBeVisible();
  });

  test('work discovery searches current cards and keeps local author tools collapsed', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await page.evaluate(() => App.showView('explore'));
    await expect(page.locator('#explore-search-input')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#bao-explore-discovery')).toHaveCount(0);
    await page.waitForTimeout(120);
    await expect(page.locator('#explore-view .bao-gallery-more > summary')).toHaveAttribute('data-bao-player-styled', 'yes');
    await expect(page.locator('#explore-view .bao-gallery-more')).toBeVisible();
    await expect(page.locator('#explore-view .bao-gallery-more')).not.toHaveAttribute('open', '');

    const total = await page.locator('#character-list .character-card').count();
    expect(total).toBeGreaterThan(1);
    await expect(page.locator('#character-list .character-card img').first()).toHaveAttribute('loading', 'lazy');
    await expect(page.locator('#character-list .character-card img').first()).toHaveAttribute('decoding', 'async');
    await page.locator('#explore-search-input').fill('林沉風');
    await expect(page.locator('#character-list .character-card:visible')).toHaveCount(1);
    await expect(page.locator('#character-list .character-card:visible')).toContainText('林沉風');
  });

  test('story play surface keeps reading dominant and advanced tools secondary', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await page.locator('#home-view').getByRole('link', { name: '開始探索', exact: true }).click();
    await page.locator('article').filter({ hasText: '林沉風 - 見過黑暗的人' }).click();
    await page.getByRole('button', { name: '查看作品', exact: true }).click();
    await page.getByRole('button', { name: '開始故事' }).click();
    await page.locator('#bao-setup-choice [data-bao-setup="advanced"]').click();
    for (let i = 0; i < 3; i += 1) await page.locator('#next-step').click();
    await page.locator('#bao-demo-mode').check();
    await page.locator('#next-step').click();
    await page.locator('#start-story').click();

    await expect(page.locator('#chat-view')).toHaveAttribute('data-bao-surface', 'play');
    await expect(page.locator('#bao-surface-mode-toggle')).toHaveText('控制中心');
    await expect(page.locator('#chat-view .usage-bar')).toBeHidden();
    const toolsRail = page.locator('#bao-story-workspace-tools');
    const toolsToggle = page.locator('#bao-story-tools-toggle');
    await expect(toolsRail).toBeVisible();
    await expect(toolsToggle).toHaveAttribute('aria-expanded', 'true');
    await toolsToggle.click();
    await expect(toolsRail).toBeHidden();
    await expect(toolsToggle).toHaveAttribute('aria-expanded', 'false');
    await toolsToggle.click();
    await expect(toolsRail).toBeVisible();
    await expect(page.locator('#chat-stream')).toHaveAttribute('aria-label', '故事內容');
    const assistant = page.locator('#chat-view .message.assistant .bubble').first();
    await expect(assistant).toBeVisible();
    expect((await assistant.boundingBox()).width).toBeLessThanOrEqual(860);

    await page.locator('#bao-surface-mode-toggle').click();
    await expect(page.locator('#chat-view')).toHaveAttribute('data-bao-surface', 'studio');
    await expect(page.locator('#bao-surface-mode-toggle')).toHaveText('控制中心');
    await expect(page.locator('#chat-view .usage-bar')).toBeVisible();
  });

  test('quick builder separates account credits from BYOK without raw connection fields first', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.locator('#home-view').getByRole('link', { name: '開始探索', exact: true }).click();
    await page.locator('#character-list .character-card').first().click();
    await page.getByRole('button', { name: '查看作品', exact: true }).click();
    await page.getByRole('button', { name: '開始故事' }).click();

    await expect(page.locator('#builder-view')).toHaveAttribute('data-bao-setup', 'quick');
    await expect(page.locator('#bao-connection-mode')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#bao-connection-mode')).toContainText('選一種模型連線方式');
    await expect(page.locator('#bao-first-run-ai-note')).toContainText(/連線金鑰|燈火|Gemini|OpenRouter|Anthropic|Claude|本機|LM Studio/i);
    await expect(page.locator('#bao-connection-mode [data-bao-connection="byok"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#model-id').locator('xpath=..')).toBeHidden();

    await page.waitForFunction(() => Boolean(document.querySelector('#api-type option[value="bao-credits"]')));
    await page.locator('#bao-connection-mode [data-bao-connection="hosted"]').click();
    await expect(page.locator('#api-type')).toHaveValue('bao-credits');
    await expect(page.locator('#bao-first-run-ai-note')).toContainText('夜灣燈火');
    await expect(page.locator('#bao-connection-mode [data-bao-connection="hosted"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#bao-connection-account')).toBeVisible();

    await page.locator('#bao-connection-mode [data-bao-connection="byok"]').click();
    await expect(page.locator('#api-type')).not.toHaveValue('bao-credits');
    await expect(page.locator('#bao-connection-mode [data-bao-connection="byok"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('BAO Account page matches the player shell on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/account.html');
    await expect(page.locator('.yb-account-hero h1')).toHaveText('帳號與燈火');
    await expect(page.locator('.yb-local-first')).toContainText('故事仍然留在你手上');
    await expect(page.locator('.yb-tabs')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });

  test('work detail explains capabilities before story setup', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.locator('#home-view').getByRole('link', { name: '開始探索', exact: true }).click();
    await page.locator('#character-list .character-card').first().click();
    await page.getByRole('button', { name: '查看作品', exact: true }).click();
    await expect(page.locator('#detail-view .bao-work-detail-v2')).toBeVisible();
    await expect(page.locator('#detail-view .bao-detail-feature-strip')).toBeVisible();
    await expect(page.locator('#detail-view .bao-detail-feature-strip')).toContainText('故事留在本機');
    await expect(page.locator('#detail-view .bao-detail-start-note')).toContainText('先選故事，再決定用哪盞燈');
    await expect(page.locator('#detail-start')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });


  for (const width of [390, 1280]) {
    test(`critical player UI is ready at ${width}px while optional guide is stalled`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      let releaseGuide;
      let guideRequested = false;
      const stalledGuide = new Promise(resolve => { releaseGuide = resolve; });
      await page.route('**/js/bao-guide.js*', async route => {
        guideRequested = true;
        await stalledGuide;
        await route.continue();
      });
      try {
        // The optional mascot/guide request must not gate player shell or builder.
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        await expect.poll(() => page.evaluate(() =>
          Boolean(window.BAOPlayerShellV2 && window.BAOPlayerBuilderV2))).toBe(true);
        await expect(page.locator('.builder-step[data-step-panel="4"]')).toHaveClass(/bao-builder-ai-v2/);
        for (const name of ['player-shell-v2', 'player-settings', 'player-builder-v2', 'bao-cinematic-home']) {
          await expect(page.locator(`link[rel="stylesheet"][href^="css/${name}.css"]`)).toHaveCount(1);
        }
        if (width === 390) await expect(page.locator('#bao-mobile-nav')).toBeVisible();
        else await expect(page.locator('.topbar nav')).toBeVisible();
        expect(guideRequested).toBe(false);
        await expect(page.locator('#bao-mascot-launch')).toBeVisible();
        await page.locator('#home-view .brand-start-help').click();
        await expect.poll(() => guideRequested).toBe(true);
        expect(await page.evaluate(() => Boolean(window.BAOGuide))).toBe(false);
      } finally {
        // Always unblock the request, even after an assertion fails.
        releaseGuide();
      }
      await expect(page.locator('#bao-guide')).toContainText('今天想從哪裡開始');
    });
  }

  test('mobile first paint is already mobile before enhancement JavaScript runs', async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 }
    });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('link[href^="css/player-shell-v2.css"]')).toHaveCount(1);
    await expect(page.locator('.topbar nav')).toBeHidden();
    const nav = page.getByRole('navigation', { name: '主要導覽' });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link', { name: '首頁' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: '作者' })).toHaveAttribute('href', 'author');
    await expect(page.locator('#me-view')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
    await context.close();
  });

});

// The production reading hierarchy has stronger selectors than the generic appearance styles.
for (const width of [1440, 390]) {
  test(`reading hierarchy at ${width}px honors maximum message font size`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      const view = document.querySelector('#chat-view');
      view.classList.add('bao-player-reading-v2');
      view.dataset.baoSurface = 'play';
      view.style.setProperty('--chat-font-size', '24px');
      document.querySelector('#chat-stream').innerHTML = '<div class="message user"><div class="bubble">我抬起眼睛，為什麼要幫助我？</div></div><div class="message assistant"><div class="bubble">河邊的冷風吹過。</div></div>';
    });
    for (const role of ['user', 'assistant']) {
      await expect(page.locator(`#chat-stream .message.${role} .bubble`)).toHaveCSS('font-size', '24px');
    }
    // Existing messages also follow subsequent setting changes without a rerender.
    await page.locator('#chat-view').evaluate(node => node.style.setProperty('--chat-font-size', '18px'));
    for (const role of ['user', 'assistant']) {
      await expect(page.locator(`#chat-stream .message.${role} .bubble`)).toHaveCSS('font-size', '18px');
    }
  });
}
test.describe('YoruOS personal desktop launcher', () => {
  for (const width of [320, 390, 1280]) {
    test(`personal app entry and keyboard navigation at ${width}px`, async ({ page }) => {
      await page.setViewportSize({width,height:844});
      await page.goto('/');
      await page.waitForFunction(() => window.BAOPlayerShellV2 && window.Storage?.status?.().ready);
      const entry = width <= 820 ? page.locator('[data-player-nav="me"]') : page.locator('#bao-me-nav');
      await entry.click();
      const me = page.locator('#me-view');
      await expect(me).toHaveClass(/active/);
      const apps = me.locator('.bao-personal-app-grid .bao-personal-app');
      await expect(apps).toHaveCount(6);
      for (const app of await apps.all()) {
        await expect(app).toBeVisible();
        const rect = await app.boundingBox();
        expect(rect.width).toBeGreaterThanOrEqual(44);
        expect(rect.height).toBeGreaterThanOrEqual(44);
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await expect(me.locator('[data-bao-player-action="resume"]')).toBeHidden();
      await expect(me.locator('a[href="account.html"]')).toHaveCount(1);
      await expect(me.locator('[data-bao-player-action="drive"]')).toHaveCount(1);
      await expect(me.locator('[data-bao-adult-content-toggle]')).toBeVisible();
      const library = me.locator('[data-bao-player-action="stories"]');
      await library.focus();
      await expect(library).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.story-tools-backdrop')).toBeVisible({timeout:10000});
      await page.locator('.story-tools-backdrop [data-back]').click();
      await expect(page.locator('.story-tools-backdrop')).toHaveCount(0);
      await expect(me).toHaveClass(/active/);
      await expect(me.locator('.bao-personal-app-grid')).toBeVisible();
      await expect(library).toBeFocused();
    });
  }
});

test.describe('YoruOS personal app return paths', () => {
  for (const width of [320, 390, 1280]) {
    test(`people and Drive return to their launchers at ${width}px`, async ({page}) => {
      await page.setViewportSize({width,height:844});
      await page.goto('/');
      await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOStoryActors?.openLibrary && document.getElementById('bao-drive-panel') && window.BAOExtensionLoadHealth?.snapshot().story === 'ready');
      await page.evaluate(() => App.showView('me'));
      const me = page.locator('#me-view');
      const people = me.locator('[data-bao-player-action="people"]');
      const drive = me.locator('[data-bao-player-action="drive"]');
      // Existing world-state initialization can lazily normalize stateTracking.
      // Complete normal UI initialization before taking the strict snapshot.
      await page.evaluate(() => WorldStateEngine.ensureTrackingPreference(App.config));
      expect(await page.evaluate(() => typeof App.config.stateTracking)).toBe('boolean');
      const before = await page.evaluate(() => JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
      await people.focus(); await page.keyboard.press('Enter');
      const library = page.locator('#bao-actor-backdrop .bao-library-dialog');
      await expect(library).toBeVisible();
      await expect(library.locator('[data-library-mode="player"]')).toHaveAttribute('aria-pressed','true');
      await expect(library.locator('[data-close]')).toBeFocused();
      await library.locator('[data-library-mode="actor"]').click();
      await expect(library.locator('[data-library-mode="actor"]')).toHaveAttribute('aria-pressed','true');
      await library.locator('[data-close]').click();
      await expect(library).toHaveCount(0);
      await expect(people).toBeFocused();
      await drive.focus(); await page.keyboard.press('Enter');
      const panel = page.locator('#bao-drive-panel');
      await expect(panel).toBeVisible();
      await panel.getByRole('button',{name:'關閉',exact:true}).click();
      await expect(panel).toBeHidden();
      await expect(drive).toBeFocused();
      await expect(me).toHaveClass(/active/);
      expect(await page.evaluate(() => JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
      for (const theme of ['night','mist','dawn','dusk','sunset']) {
        await page.evaluate(theme => window.YoruExperience.choose({theme}),theme);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1)).toBe(true);
        await expect(people).toBeVisible();
        await expect(drive).toBeVisible();
      }
    });
  }
  test('delayed person manager cannot open after leaving My', async ({page}) => {
    await page.goto('/');
    await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOStoryActors?.openLibrary);
    await page.evaluate(() => {
      App.showView('me');
      const open = window.BAOStoryActors.openLibrary;
      window.BAOStoryActors.openLibrary = null;
      document.querySelector('#me-view [data-bao-player-action="people"]').click();
      App.showView('home');
      setTimeout(() => { window.BAOStoryActors.openLibrary = open; }, 200);
    });
    await page.waitForFunction(()=>typeof window.BAOStoryActors.openLibrary==='function');
    // Wait beyond the polling interval to observe a stale open if it occurs.
    await page.waitForTimeout(300);
    await expect(page.locator('#home-view')).toHaveClass(/active/);
    await expect(page.locator('#bao-actor-backdrop')).toHaveCount(0);
  });
});

test.describe('YoruOS service directory', () => {
  for (const width of [320, 390, 1280]) {
    test(`service center works without a story at ${width}px`, async ({page}) => {
      await page.setViewportSize({width,height:844});
      await page.goto('/');
      await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOExtensionLoadHealth?.snapshot().story === 'ready');
      await page.evaluate(() => {App.showView('me'); WorldStateEngine.ensureTrackingPreference(App.config);});
      const before = await page.evaluate(() => JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
      const posts = [];
      const listener = request => { if (request.method() === 'POST') posts.push(request.url()); };
      page.on('request', listener);
      const launcher = page.locator('#me-view [data-bao-player-action="services"]');
      const dialog = page.locator('#bao-personal-services');
      await launcher.focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('dl>div')).toHaveCount(6);
      await expect(dialog.locator('input,textarea')).toHaveCount(0);
      await expect(dialog.locator('a[href="api-guide.html"]')).toBeVisible();
      await expect(dialog.locator('a[href="lm-studio-guide.html"]')).toBeVisible();
      await expect(dialog.locator('[data-bao-services-close]')).toBeFocused();
      const bounds = await dialog.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x+bounds.width).toBeLessThanOrEqual(width+1);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(launcher).toBeFocused();
      await launcher.click();
      await dialog.locator('[data-bao-services-close]').click();
      await expect(dialog).toBeHidden();
      await expect(launcher).toBeFocused();
      await launcher.click();
      await page.evaluate(() => App.showView('home'));
      await expect(dialog).toBeHidden();
      await expect(page.locator('#home-view')).toHaveClass(/active/);
      expect(await page.evaluate(() => JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
      expect(posts).toEqual([]);
      page.off('request',listener);
    });
  }
});

test.describe('YoruOS personal connection editor', () => {
  for (const width of [320, 390, 1280]) {
    test(`page-only BYOK editor never changes story or sends requests at ${width}px`, async ({page}) => {
      await page.setViewportSize({width,height:844});
      await page.goto('/');
      await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOChatAPISettings?.openPersonal && window.BAOExtensionLoadHealth?.snapshot().story === 'ready');
      await page.evaluate(() => {App.showView('me'); WorldStateEngine.ensureTrackingPreference(App.config);});
      const before = await page.evaluate(() => JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
      const posts = [];
      const listener = request => { if (request.method() === 'POST') posts.push(request.url()); };
      page.on('request', listener);
      const launcher = page.locator('#me-view [data-bao-player-action="services"]');
      const center = page.locator('#bao-personal-services');
      const dialog = page.locator('#bao-chat-api-backdrop[data-personal="1"]');
      const field = name => dialog.locator(`[name="${name}"]`);
      const open = async () => {
        if (!await center.isVisible()) await launcher.click();
        await expect(center).toBeVisible();
        await center.locator('[data-bao-personal-api]').click();
        await expect(dialog).toBeVisible();
      };
      const ensureAdvanced = async () => { await dialog.locator('details.bao-chat-api-advanced').evaluate(node => {node.open=true;}); };
      await open();
      await expect(field('preset')).toBeFocused();
      await expect(dialog.locator('[data-api-test],#bao-chat-api-form,.bao-model-discovery')).toHaveCount(0);
      await expect(field('connectionMode').locator('option[value="hosted"]')).toHaveCount(0);
      await field('preset').selectOption('custom');
      await ensureAdvanced();
      await field('model').fill('yoruos-personal-test');
      await field('baseUrl').fill('https://example.invalid/v1/chat/completions');
      await field('key').fill('SYNTHETIC_PERSONAL_YORUOS_KEY');
      await field('baseUrl').fill('https://other.invalid/v1/chat/completions');
      await expect(field('key')).toHaveValue('');
      await field('baseUrl').fill('https://example.invalid/v1/chat/completions');
      await field('key').fill('SYNTHETIC_PERSONAL_YORUOS_KEY');
      await dialog.locator('button[type="submit"]').click();
      await expect(dialog).toHaveCount(0);
      await expect(launcher).toBeFocused();
      expect(await page.evaluate(() => window.BAOChatAPISettings.hasPersonal())).toBe(true);
      await open();
      await ensureAdvanced();
      await expect(field('model')).toHaveValue('yoruos-personal-test');
      await expect(field('baseUrl')).toHaveValue('https://example.invalid/v1/chat/completions');
      await expect(field('key')).toHaveValue('');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(center).toBeVisible();
      await expect(center.locator('[data-bao-services-close]')).toBeFocused();
      expect(await page.evaluate(() => JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
      expect(await page.evaluate(() => [JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML].some(s=>s.includes('SYNTHETIC_PERSONAL_YORUOS_KEY')))).toBe(false);
      await open();
      await dialog.locator('[data-personal-api-clear]').click();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.BAOChatAPISettings.hasPersonal())).toBe(false);
      expect(posts).toEqual([]);
      page.off('request',listener);
    });
  }
});

test('personal image settings without a story: save, cancel, clear, navigation and no POST',async({page})=>{
  await page.setViewportSize({width:320,height:844});await page.goto('/');
  await page.waitForFunction(()=>window.BAOPlayerShellV2&&window.BAOImageGeneration?.openPersonal&&window.BAOExtensionLoadHealth?.snapshot().story==='ready');
  await page.evaluate(()=>{App.showView('me');WorldStateEngine.ensureTrackingPreference(App.config)});
  const before=await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
  const posts=[];page.on('request',r=>{if(r.method()==='POST')posts.push(r.url())});
  const launcher=page.locator('#me-view [data-bao-player-action="services"]'),dialog=page.locator('#bao-personal-image-settings');
  const hub=page.locator('#bao-personal-services');
  const open=async()=>{if(!await hub.isVisible())await launcher.click();await expect(hub).toBeVisible();await page.locator('[data-bao-personal-image]').click();await expect(dialog).toBeVisible();};
  await open();await expect(dialog.locator('select').first()).toBeFocused();
  const bounds=await dialog.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(321);
  await dialog.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('SYNTHETIC_IMAGE_PERSONAL');
  await dialog.getByRole('button',{name:'保存本頁設定'}).click();await expect(dialog).toHaveCount(0);await expect(launcher).toBeFocused();
  expect(await page.evaluate(()=>BAOImageGeneration.hasPersonal())).toBe(true);
  await open();await expect(dialog.locator('input[type=password]')).toHaveValue('');
  await dialog.getByLabel('圖片供應商',{exact:true}).selectOption('gemini');
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(hub).toBeVisible();
  expect(await page.evaluate(()=>BAOImageGeneration.hasPersonal())).toBe(true);
  await open();await expect(dialog.getByLabel('圖片供應商',{exact:true})).toHaveValue('openai');
  await page.evaluate(()=>App.showView('home'));await expect(dialog).toHaveCount(0);
  await page.evaluate(()=>App.showView('me'));await open();
  await dialog.getByRole('button',{name:'清除本頁設定'}).click();await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>BAOImageGeneration.hasPersonal())).toBe(false);
  expect(await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
  expect(await page.evaluate(()=>![JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML].some(s=>s.includes('SYNTHETIC_IMAGE_PERSONAL')))).toBe(true);
  expect(posts).toEqual([]);
});

test('personal STT settings without a story preserve existing voice profiles and never record',async({page})=>{
  await page.setViewportSize({width:320,height:844});await page.goto('/');
  await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOStoryVoice?.openPersonalSTT&&window.BAOExtensionLoadHealth?.snapshot().story==='ready');
  await page.evaluate(()=>{App.showView('me');WorldStateEngine.ensureTrackingPreference(App.config)});
  const before=await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
  const posts=[];page.on('request',r=>{if(r.method()==='POST')posts.push(r.url())});
  const launcher=page.locator('#me-view [data-bao-player-action="services"]'),d=page.locator('#bao-personal-stt');
  const hub=page.locator('#bao-personal-services');
  const open=async()=>{if(!await hub.isVisible())await launcher.click();await expect(hub).toBeVisible();await page.locator('[data-bao-personal-stt]').click();await expect(d).toBeVisible();};
  await open();await expect(d.getByLabel('STT 接口網址')).toBeFocused();
  const bounds=await d.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(321);
  await d.getByLabel('STT 接口網址').fill('https://stt.example.invalid/v1/audio/transcriptions');
  await d.getByLabel('STT 模型 ID').fill('fixture-stt');await d.getByLabel('輸入語言').selectOption('ja-JP');
  await d.getByLabel('STT API Key（選填）').fill('SYNTHETIC_STT_KEY');
  await d.getByRole('button',{name:'保存 STT 接口設定'}).click();await expect(d).toHaveCount(0);await expect(launcher).toBeFocused();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-custom-voice-v1')).stt)).toEqual({endpoint:'https://stt.example.invalid/v1/audio/transcriptions',model:'fixture-stt',language:'ja-JP'});
  await open();await expect(d.getByLabel('STT API Key（選填）')).toHaveValue('');
  await d.getByLabel('STT 模型 ID').fill('unsaved');await page.keyboard.press('Escape');await expect(d).toHaveCount(0);await expect(hub).toBeVisible();
  await open();await expect(d.getByLabel('STT 模型 ID')).toHaveValue('fixture-stt');
  await page.evaluate(()=>App.showView('home'));await expect(d).toHaveCount(0);
  await page.evaluate(()=>App.showView('me'));await open();
  await d.getByRole('button',{name:'清除本頁 STT 金鑰'}).click();
  await expect(d.getByLabel('STT API Key（選填）')).toHaveAttribute('placeholder','免驗證服務可留空');
  await d.getByRole('button',{name:'清除已保存 STT 設定'}).click();await expect(d).toHaveCount(0);
  expect(await page.evaluate(()=>BAOStoryVoice.hasPersonalSTT())).toBe(false);
  expect(await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
  expect(await page.evaluate(()=>![JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML].some(s=>s.includes('SYNTHETIC_STT_KEY')))).toBe(true);
  expect(posts).toEqual([]);
});

test('personal TTS service without story does not replace role mappings or STT',async({page})=>{
 await page.setViewportSize({width:320,height:844});await page.goto('/');
 await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOStoryVoice?.openPersonalTTS&&window.BAOExtensionLoadHealth?.snapshot().story==='ready');
 await page.evaluate(()=>{App.showView('me');localStorage.setItem('yorubay-custom-voice-v1',JSON.stringify({stt:{endpoint:'https://stt.example.invalid/v1/audio/transcriptions',model:'stt',language:'ja-JP'},'tts:"fixture"':{endpoint:'https://old.example.invalid/v1/audio/speech',model:'old',speed:1,voices:[['a','old-voice']]}}));});
 const before=await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-custom-voice-v1')));
 const posts=[];page.on('request',r=>{if(r.method()==='POST')posts.push(r.url())});
 const launcher=page.locator('#me-view [data-bao-player-action="services"]'),d=page.locator('#bao-personal-tts');
 const hub=page.locator('#bao-personal-services');
  const open=async()=>{if(!await hub.isVisible())await launcher.click();await expect(hub).toBeVisible();await page.locator('[data-bao-personal-tts]').click();await expect(d).toBeVisible();};
 await open();await expect(d.getByLabel('TTS 接口網址')).toBeFocused();
 const bounds=await d.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(321);
 await d.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');await d.getByLabel('TTS 模型 ID').fill('fixture');
 await d.getByLabel('TTS API Key（選填）').fill('SYNTHETIC_TTS_KEY');
 await d.getByRole('button',{name:'保存 TTS 接口設定'}).click();await expect(d).toHaveCount(0);await expect(launcher).toBeFocused();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-custom-voice-v1')))).toEqual({...before,ttsService:{endpoint:'https://tts.example.invalid/v1/audio/speech',model:'fixture'}});
 await open();await expect(d.getByLabel('TTS API Key（選填）')).toHaveValue('');
 await d.getByLabel('TTS 模型 ID').fill('unsaved');await page.keyboard.press('Escape');await expect(d).toHaveCount(0);await expect(hub).toBeVisible();
 await open();await expect(d.getByLabel('TTS 模型 ID')).toHaveValue('fixture');
 await page.evaluate(()=>App.showView('home'));await expect(d).toHaveCount(0);
 await page.evaluate(()=>App.showView('me'));await open();
 await d.getByRole('button',{name:'清除本頁 TTS 金鑰'}).click();
 await d.getByRole('button',{name:'清除我的 TTS 設定'}).click();await expect(d).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-custom-voice-v1')))).toEqual(before);
 expect(await page.evaluate(()=>![JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML].some(s=>s.includes('SYNTHETIC_TTS_KEY')))).toBe(true);
 expect(posts).toEqual([]);
});

test('personal media capability guidance never starts media, probes a provider or reads a previous story',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{
   window.__mediaRequests=0;
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.__mediaRequests++;throw Error('unexpected microphone');}}});
   Object.defineProperty(window,'RTCPeerConnection',{configurable:true,value:class{constructor(){window.__mediaRequests++;throw Error('unexpected peer');}}});
   Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class{constructor(){window.__mediaRequests++;throw Error('unexpected recognition');}}});
 });
 await page.goto('/');
 await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOChatAPISettings?.personalMediaCapabilities&&window.BAOExtensionLoadHealth?.snapshot().story==='ready');
 await page.evaluate(()=>{App.showView('me');WorldStateEngine.ensureTrackingPreference(App.config)});
 const before=await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
 const requests=[];page.on('request',r=>{if(r.method()==='POST'||/api\.openai\.com|generativelanguage\.googleapis\.com|openrouter\.ai/.test(r.url()))requests.push(r.url())});
 const launcher=page.locator('#me-view [data-bao-player-action="services"]'),center=page.locator('#bao-personal-services');
 await launcher.click();
 const vision=center.locator('[data-bao-media-vision]'),audio=center.locator('[data-bao-media-audio]');
 await vision.locator('summary').click();await audio.locator('summary').click();
 await expect(vision.locator('[data-bao-vision-status]')).toHaveText('尚未設定個人故事模型。');
 await expect(audio.locator('[data-bao-audio-status]')).toHaveText('尚未設定個人故事模型。');
 await expect(audio.locator('[data-bao-ptt-status]')).toContainText('尚未測試');await expect(audio.locator('[data-bao-realtime-status]')).toContainText('尚未驗證');
 await expect(center.locator('input,textarea')).toHaveCount(0);
 await center.locator('[data-bao-personal-realtime]').click();
 const rt=page.getByRole('dialog',{name:'我的即時通話服務'});
 await expect(rt).toBeVisible();
 await rt.getByLabel('自己的通話服務網址').fill('https://issuer.example.invalid/call');
 await rt.getByLabel('即時語音模型').fill('fixture-realtime');
 await rt.getByLabel('服務授權（選填，本頁有效）').fill('SYNTHETIC_ISSUER_AUTH');
 await rt.getByLabel('使用此服務通話時，角色資料與麥克風音訊會傳給 OpenAI，並由我的服務計費。').check();
 await rt.getByRole('button',{name:'保存設定'}).click();
 await expect(rt).toHaveCount(0);
 await expect(center).toBeVisible();
 await expect(center.locator('[data-bao-personal-realtime-status]')).toContainText('已有自備通話服務設定');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-personal-realtime-v1')))).toEqual({endpoint:'https://issuer.example.invalid/call',model:'fixture-realtime'});
 expect(await center.innerText()).not.toContain('SYNTHETIC_ISSUER_AUTH');
 await center.locator('[data-bao-personal-api]').click();
 const editor=page.locator('#bao-chat-api-backdrop[data-personal="1"]');
 await expect(editor).toBeVisible();
 await editor.locator('[name="preset"]').selectOption('custom');
 await editor.locator('details.bao-chat-api-advanced').evaluate(node=>{node.open=true});
 await editor.locator('[name="protocol"]').selectOption('openai');
 await editor.locator('[name="model"]').fill('gpt-4o');
 await editor.locator('[name="baseUrl"]').fill('https://api.openai.com/v1/chat/completions');
 await editor.locator('[name="key"]').fill('SYNTHETIC_VISION_MEDIA');
 await editor.locator('button[type="submit"]').click();await expect(editor).toHaveCount(0);
 await launcher.click();
 await expect(vision.locator('[data-bao-vision-status]')).toHaveText('個人模型符合既有 Vision 規則；尚未驗證服務。');
 await expect(audio.locator('[data-bao-audio-status]')).toHaveText('個人模型不符合既有原生音訊路徑規則。');
 expect(await page.evaluate(()=>BAOChatAPISettings.personalMediaCapabilities())).toEqual({vision:'supported',audio:'ineligible'});
 expect(await center.innerText()).not.toContain('SYNTHETIC_VISION_MEDIA');
 await page.keyboard.press('Escape');await expect(center).toBeHidden();await expect(launcher).toBeFocused();
 await launcher.click();
 await center.locator('[data-bao-media-library]').click();
 const shelf = page.locator('.story-tools-backdrop');
 await expect(shelf).toBeVisible();
 const back = shelf.locator('[data-back]');
 await expect(shelf.getByRole('dialog')).toBeFocused();
 await page.keyboard.press('Tab');
 await expect(back).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(shelf).toHaveCount(0);
 await expect(center).toBeVisible();
 await center.locator('[data-bao-services-close]').click();
 await expect(launcher).toBeFocused();
 expect(await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
 expect(await page.evaluate(()=>window.__mediaRequests)).toBe(0);expect(requests).toEqual([]);
});

test('YoruOS P3e: personal service owners stay isolated across clear and reload', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  // Never allow a fixture request to reach a real provider, even if a regression occurs.
  const unexpected=[];
  await page.route('**/*', async route => {
    const req=route.request();
    if (req.method()==='POST' || /example\.invalid|api\.openai\.com|openrouter\.ai|generativelanguage\.googleapis\.com/.test(req.url())) {
      unexpected.push({method:req.method(),url:new URL(req.url()).hostname});
      await route.abort();
    } else await route.continue();
  });
  const ready=async()=>{
    await page.waitForFunction(()=>window.BAOPlayerShellV2&&window.BAOChatAPISettings?.openPersonal&&window.BAOImageGeneration?.openPersonal&&window.BAOStoryVoice?.openPersonalTTS&&window.BAOExtensionLoadHealth?.snapshot().story==='ready');
    await page.evaluate(()=>{App.showView('me');WorldStateEngine.ensureTrackingPreference(App.config);});
  };
  await page.goto('/');await ready();
  const snapshot=()=>page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
  const before=await snapshot();
  const launcher=page.locator('#me-view [data-bao-player-action="services"]');
  const center=page.locator('#bao-personal-services');
  const api=page.locator('#bao-chat-api-backdrop[data-personal="1"]');
  const image=page.locator('#bao-personal-image-settings');
  const stt=page.locator('#bao-personal-stt');
  const tts=page.locator('#bao-personal-tts');
  const open=async(kind,dialog)=>{
    if (!await center.isVisible()) await launcher.click();
    await expect(center).toBeVisible();
    await center.locator('[data-bao-personal-'+kind+']').click();
    await expect(dialog).toBeVisible();
  };
  const close=async dialog=>{
    await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(center).toBeVisible();await expect(center.locator('[data-bao-services-close]')).toBeFocused();
  };
  const owners=()=>page.evaluate(()=>({
    text:BAOChatAPISettings.hasPersonal(),image:BAOImageGeneration.hasPersonal(),
    stt:BAOStoryVoice.hasPersonalSTT(),tts:BAOStoryVoice.hasPersonalTTS()
  }));
  const saveText=async()=>{
    await open('api',api);
    await api.locator('[name="preset"]').selectOption('custom');
    await api.locator('details.bao-chat-api-advanced').evaluate(node=>{node.open=true;});
    await api.locator('[name="model"]').fill('p3e-text');
    await api.locator('[name="baseUrl"]').fill('https://p3e.example.invalid/v1/chat/completions');
    await api.locator('[name="key"]').fill('SYNTHETIC_P3E_TEXT');
    await api.locator('button[type="submit"]').click();await expect(api).toHaveCount(0);
  };
  const clean=async()=>expect(await page.evaluate(()=>{
    const data=[JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML];
    return data.some(s=>s.includes('SYNTHETIC_P3E_'));
  })).toBe(false);
  expect(await owners()).toEqual({text:false,image:false,stt:false,tts:false});
  await saveText();
  await open('image',image);
  await image.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('SYNTHETIC_P3E_IMAGE');
  await image.getByRole('button',{name:'保存本頁設定'}).click();await expect(image).toHaveCount(0);
  await open('stt',stt);
  await stt.getByLabel('STT 接口網址').fill('https://p3e.example.invalid/v1/audio/transcriptions');
  await stt.getByLabel('STT 模型 ID').fill('p3e-stt');
  await stt.getByLabel('輸入語言').selectOption('ja-JP');
  await stt.getByLabel('STT API Key（選填）').fill('SYNTHETIC_P3E_STT');
  await stt.getByRole('button',{name:'保存 STT 接口設定'}).click();await expect(stt).toHaveCount(0);
  await open('tts',tts);
  await tts.getByLabel('TTS 接口網址').fill('https://p3e.example.invalid/v1/audio/speech');
  await tts.getByLabel('TTS 模型 ID').fill('p3e-tts');
  await tts.getByLabel('TTS API Key（選填）').fill('SYNTHETIC_P3E_TTS');
  await tts.getByRole('button',{name:'保存 TTS 接口設定'}).click();await expect(tts).toHaveCount(0);
  expect(await owners()).toEqual({text:true,image:true,stt:true,tts:true});
  await clean();
  await open('stt',stt);
  await expect(stt.getByLabel('STT API Key（選填）')).toHaveAttribute('placeholder','留空沿用本頁 STT 金鑰');
  await stt.getByRole('button',{name:'清除本頁 STT 金鑰'}).click();
  await expect(stt.getByLabel('STT API Key（選填）')).toHaveAttribute('placeholder','免驗證服務可留空');
  await close(stt);
  await open('tts',tts);
  await expect(tts.getByLabel('TTS API Key（選填）')).toHaveAttribute('placeholder','留空沿用本頁 TTS 金鑰');
  await close(tts);
  await open('api',api);
  await api.locator('[data-personal-api-clear]').click();await expect(api).toHaveCount(0);
  expect(await owners()).toEqual({text:false,image:true,stt:true,tts:true});
  await saveText();
  expect(await snapshot()).toBe(before);
  await clean();
  const voiceBefore=await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-custom-voice-v1')));
  await page.reload();await ready();
  expect(await owners()).toEqual({text:false,image:false,stt:true,tts:true});
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-custom-voice-v1')))).toEqual(voiceBefore);
  await open('stt',stt);
  await expect(stt.getByLabel('STT API Key（選填）')).toHaveValue('');
  await expect(stt.getByLabel('STT API Key（選填）')).toHaveAttribute('placeholder','免驗證服務可留空');
  await close(stt);
  await open('tts',tts);
  await expect(tts.getByLabel('TTS API Key（選填）')).toHaveValue('');
  await expect(tts.getByLabel('TTS API Key（選填）')).toHaveAttribute('placeholder','免驗證服務可留空');
  await close(tts);
  await clean();
  expect(unexpected).toEqual([]);
});

test('YoruOS P3e: personal text settings preserve independent story helpers', async ({page,baseURL})=>{
  await page.setViewportSize({width:390,height:844});
  const fixtures=['story','summary','state'].map(kind=>({
    kind,type:'custom',route:'custom',protocol:'openai',model:'fixture-'+kind,
    baseUrl:'https://'+kind+'.yoruos-helper.invalid/v1/chat/completions',
    key:'fixture-only-'+kind,stream:false,retryEnabled:false,cacheEnabled:false
  }));
  const calls=[];
  await page.route('**/*',async route=>{
    const request=route.request();
    if(request.method()==='GET'&&new URL(request.url()).origin===new URL(baseURL).origin)return route.continue();
    const fixture=fixtures.find(item=>item.baseUrl===request.url());
    if(request.method()==='OPTIONS'&&fixture)return route.fulfill({status:204,headers:{
      'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS',
      'access-control-allow-headers':'authorization, content-type'}});
    if(request.method()!=='POST'||!fixture){
      if(!['GET','HEAD','OPTIONS'].includes(request.method()))calls.push('unexpected-write');
      return route.abort();
    }
    const body=request.postDataJSON();
    calls.push({kind:fixture.kind,model:body.model,matched:request.headers().authorization==='Bearer '+fixture.key});
    return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify({choices:[{message:{content:'fixture response'},finish_reason:'stop'}],
        usage:{prompt_tokens:10,completion_tokens:2,total_tokens:12}})});
  });
  await page.goto('/');
  await page.waitForFunction(()=>window.BAOPlayerShellV2&&window.BAOChatAPISettings?.openPersonal&&
    window.BAOMemoryCore?.config&&window.BAOStoryHelperReconnect&&API.__helperRoutePatched&&
    window.BAOExtensionLoadHealth?.snapshot().story==='ready'&&Storage.status().ready&&App.characters?.length);
  await page.evaluate(([main,summary,state])=>{
    App.activeCharacter=CharacterEngine.normalize({id:'p3e-helper-fixture',name:'服務隔離測試',system_prompt:'fixture',greeting:'start'});
    App.config={persona:{name:'旅人'},narrativeMode:'immersive',displayMode:'text',stateTracking:false,
      api:main,memory:{mode:'rounds',maxRounds:20,maxContext:32000,summaryApiMode:'separate',summaryApi:summary,summaryModel:summary.model},
      cost:{enabled:false,stateApiMode:'separate',stateApi:state,stateModel:state.model}};
    Chat.reset();GameState.create(App.activeCharacter,App.config);
    BAOStoryLibrary.beginStory('服務隔離測試');
    Chat.add('assistant','故事已開始。');
    App.showView('chat');App.renderChatShell(false);
    App.showView('me');WorldStateEngine.ensureTrackingPreference(App.config);
  },fixtures);
  const snapshot=()=>page.evaluate(()=>JSON.stringify({
    api:App.config.api,memory:App.config.memory,cost:App.config.cost,
    refs:BAOStoryLibrary.refs(),messages:Chat.messages
  }));
  const before=await snapshot();
  const launcher=page.locator('#me-view [data-bao-player-action="services"]');
  const editor=page.locator('#bao-personal-api-form');
  const open=async()=>{
    const hub=page.locator('#bao-personal-services');
    if (!await hub.isVisible()) await launcher.click();
    await expect(hub).toBeVisible();
    await page.locator('#bao-personal-services [data-bao-personal-api]').click();
    await expect(editor).toBeVisible();
  };
  await open();
  await editor.locator('[name="preset"]').selectOption('custom');
  await editor.locator('details').evaluate(node=>{node.open=true;});
  await editor.locator('[name="protocol"]').selectOption('openai');
  await editor.locator('[name="model"]').fill('personal-fixture');
  await editor.locator('[name="baseUrl"]').fill('https://personal.yoruos-helper.invalid/v1/chat/completions');
  await editor.locator('[name="key"]').fill('fixture-only-personal');
  await editor.locator('button[type="submit"]').click();
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(()=>BAOChatAPISettings.hasPersonal())).toBe(true);
  expect(await snapshot()).toBe(before);
  expect(calls).toEqual([]);
  // Exercise the existing transport and helper resolver using synthetic data.
  // This is route verification, not a summary-generation or state-merge test.
  const sendAll=()=>page.evaluate(async()=>{
    const messages=[{role:'system',content:'fixture'},{role:'user',content:'fixture'}];
    await API.send(App.config.api,messages);
    await API.send(BAOMemoryCore.config(App.config,'summary',[],{stream:false,retryEnabled:false}),messages);
    await API.send({...App.config.cost.stateApi,__stateTask:true,__auxiliaryTask:true},messages);
  });
  const expected=fixtures.map(({kind,model})=>({kind,model,matched:true}));
  await sendAll();
  expect(calls).toEqual(expected);
  const afterRequests=await snapshot();
  await open();
  await page.keyboard.press('Escape');await expect(editor).toHaveCount(0);
  expect(await snapshot()).toBe(afterRequests);
  await open();
  await editor.locator('[data-personal-api-clear]').click();await expect(editor).toHaveCount(0);
  expect(await page.evaluate(()=>BAOChatAPISettings.hasPersonal())).toBe(false);
  expect(await snapshot()).toBe(afterRequests);
  expect(calls).toEqual(expected);
  await sendAll();
  expect(calls).toEqual([...expected,...expected]);
});


test('YoruOS P4a quick entry uses the chosen preferred RP identity and protects explicit drafts', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const posts=[];
  await page.route('**/*',route=>{
    if(route.request().method()==='POST'){posts.push(route.request().url());return route.abort();}
    return route.continue();
  });
  await page.goto('/');
  await page.waitForFunction(()=>window.BAOPlayerShellV2&&window.BAOStoryActors?.setPreferredPersona&&window.BAOExtensionLoadHealth?.snapshot().story==='ready'&&App.characters?.length);
  await page.evaluate(()=>{
    BAOStoryActors.importPeople({schema:'yorubay-person-library',version:1,players:[{id:'p4-fixture',label:'常用測試旅人',persona:{name:'測試旅人',gender:'未指定',identity:'測試身分'}}],actors:[]},{copy:false});
    App.showView('me');
  });
  const library=page.locator('#bao-actor-backdrop');
  const launcher=page.locator('#me-view [data-bao-player-action="people"]');
  await launcher.click();
  const preferred=library.locator('[data-preferred-persona]');
  await expect(preferred).toBeVisible();
  await preferred.selectOption('p4-fixture');
  expect(await page.evaluate(()=>BAOStoryActors.preferredPersona()?.id)).toBe('p4-fixture');
  await library.getByRole('button',{name:'關閉',exact:true}).click();
  await expect(launcher).toBeFocused();
  await page.evaluate(()=>App.showView('home'));
  await page.locator('#home-view [data-view="explore"]').click();
  await page.locator('article').filter({hasText:'林沉風 - 見過黑暗的人'}).click();
  await page.getByRole('button',{name:'查看作品',exact:true}).click();
  await page.getByRole('button',{name:'開始故事',exact:true}).click();
  const name=page.locator('#persona-name'), apply=page.locator('#bao-apply-preferred-persona');
  const quick=page.locator('#bao-quick-apply-preferred-persona');
  await expect(page.locator('#builder-view')).toHaveAttribute('data-bao-setup','quick');
  await expect(quick).toBeVisible();
  // A chosen common identity is now applied on ordinary quick entry.
  // No stored work-specific draft or provider request is needed.
  await expect(name).toHaveValue('測試旅人');
  expect(await page.evaluate(()=>BAOStoryActors.readBuilderDraft())).toBeNull();
  await expect(page.locator('#bao-quick-persona-current')).toContainText('測試旅人');
  expect(await page.evaluate(()=>App.collectConfig().persona.name)).toBe('測試旅人');
  await page.locator('#bao-setup-choice [data-bao-setup="advanced"]').click();
  for(let i=0;i<2;i++)await page.getByRole('button',{name:'下一步'}).click();
  await expect(quick).toBeHidden();
  await expect(apply).toBeVisible();
  await expect(name).toHaveValue('測試旅人');
  await name.fill('不想被覆寫的草稿');
  page.once('dialog',dialog=>dialog.dismiss());
  await apply.click();
  await expect(name).toHaveValue('不想被覆寫的草稿');
  page.once('dialog',dialog=>dialog.accept());
  await apply.click();
  await expect(name).toHaveValue('測試旅人');
  await expect(page.locator('#persona-identity')).toHaveValue('測試身分');
  await page.locator('#bao-setup-choice [data-bao-setup="quick"]').click();
  await expect(quick).toBeVisible();
  await expect(page.locator('#bao-quick-persona-current')).toContainText('測試旅人');
  expect(await page.evaluate(()=>App.collectConfig().persona.identity)).toBe('測試身分');
  // A new ordinary entry must preserve an existing work-specific draft.
  await page.locator('#bao-setup-choice [data-bao-setup="advanced"]').click();
  await page.evaluate(()=>App.setStep(3));
  await name.fill('保留作品專屬草稿');
  await expect.poll(()=>page.evaluate(()=>BAOStoryActors.readBuilderDraft()?.persona.name)).toBe('保留作品專屬草稿');
  await page.evaluate(()=>App.showView('detail'));
  await page.locator('#detail-start').click();
  await expect(page.locator('#builder-view')).toHaveAttribute('data-bao-setup','quick');
  await expect(name).toHaveValue('保留作品專屬草稿');
  expect(await page.evaluate(()=>App.collectConfig().persona.name)).toBe('保留作品專屬草稿');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(posts).toEqual([]);
});


test('P5a public notices are plain text, on-demand and device-local',async({page})=>{
  await page.setViewportSize({width:320,height:844});
  let reads=0;const posts=[];let fail=false;
  await page.route('https://api.yorubay.com/public/notices',async route=>{
    reads++;expect(route.request().headers().authorization).toBeUndefined();
    if(fail)return route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},body:'unavailable'});
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{version:1,items:[{id:'fixture-notice',title:'測試公告',body:'<img src=x onerror=alert(1)> 測試文字',publishedAt:'2020-01-01T00:00:00Z'}]}});
  });
  page.on('request',r=>{if(r.method()==='POST')posts.push(r.url());});
  await page.goto('/');
  await page.waitForFunction(()=>window.BAOPlayerShellV2&&Storage.status().ready&&window.BAOExtensionLoadHealth?.snapshot().story==='ready'&&typeof WorldStateEngine.ensureTrackingPreference==='function');
  // Complete the existing world-state default initialization before comparing
  // full config snapshots, as the P3 service-directory tests already do.
  await page.evaluate(()=>{App.showView('me');WorldStateEngine.ensureTrackingPreference(App.config);});
  expect(await page.evaluate(()=>typeof App.config.stateTracking)).toBe('boolean');
  const before=await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}));
  expect(reads).toBe(0);
  const launcher=page.locator('#me-view [data-bao-player-action="notices"]');
  const modal=page.locator('#bao-public-notices');
  await launcher.click();await expect(modal).toBeVisible();
  await expect(modal.locator('dt')).toHaveText('測試公告');
  await expect(modal.locator('dd')).toContainText('<img src=x onerror=alert(1)>');
  await expect(modal.locator('dd img')).toHaveCount(0);
  await modal.getByRole('button',{name:'標記已讀'}).click();
  await expect(modal.getByRole('button',{name:'已讀',exact:true})).toBeDisabled();
  await page.keyboard.press('Escape');await expect(modal).toBeHidden();await expect(launcher).toBeFocused();
  await launcher.click();await expect(modal.getByRole('button',{name:'已讀',exact:true})).toBeDisabled();
  fail=true;await modal.locator('[data-notice-reload]').click();
  await expect(modal.locator('[data-notice-status]')).toContainText('公告暫時無法載入');
  await expect(modal.locator('dt')).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
  await page.evaluate(()=>App.showView('home'));await expect(modal).toBeHidden();
  expect(await page.evaluate(()=>JSON.stringify({game:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
  expect(posts).toEqual([]);expect(reads).toBe(3);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay:public-notices-read-v1')))).toEqual(['fixture-notice']);
});

test('official notices hide from guests and signed-in players cannot create support cases',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const calls=[],writes=[];
  const session='yb_s_'+'a'.repeat(40);
  const item={id:'11111111-1111-4111-8111-111111111111',kind:'notice',subject:'指定通知',revision:1,unread:true,closed_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z',messages:[{actor:'official',text:'<img src=x onerror=alert(1)> 合成資料',at:'2026-12-01T00:00:00Z'}]};
  await page.route('https://api.yorubay.com/public/notices',route=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{version:1,items:[]}}));
  await page.route('https://api.yorubay.com/me/official-inbox**',async route=>{
    const req=route.request(),url=new URL(req.url());
    const headers={'access-control-allow-origin':req.headers().origin||'https://yorubay.com','access-control-allow-credentials':'true','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    expect(req.headers().authorization).toBe('Bearer '+session);calls.push(req.method());
    if(req.method()!=='GET'){writes.push(req.postDataJSON());throw Error('unexpected write');}
    return route.fulfill({headers,json:url.searchParams.has('id')?{item}:{items:[item],more:false}});
  });
  await page.goto('/');await page.waitForFunction(()=>window.BAOPlayerShellV2&&window.BAOOfficialInbox);
  await page.evaluate(()=>{localStorage.removeItem('yorubay:session');localStorage.removeItem('yorubay:session:active');App.showView('me');});
  const modal=page.locator('#bao-public-notices'),panel=modal.locator('[data-official-inbox]');
  const launcher=page.locator('#me-view [data-bao-player-action="notices"]');
  await launcher.click();await expect(panel).toBeHidden();
  await expect(modal.getByRole('link',{name:'官方 Discord'})).toBeVisible();
  await expect(modal.getByRole('link',{name:'LINE 玩家社群'})).toBeVisible();
  expect(calls).toHaveLength(0);
  await modal.locator('[data-notice-close]').click();
  await page.evaluate(token=>localStorage.setItem('yorubay:session',token),session);
  await launcher.click();await expect(panel.getByRole('heading',{name:'我的通知'})).toBeVisible();
  await expect(panel.locator('form,textarea,input')).toHaveCount(0);
  expect(calls).toHaveLength(0);
  await panel.getByRole('button',{name:'讀取通知'}).click();
  await panel.getByRole('button',{name:'查看'}).click();
  await expect(panel.getByRole('heading',{name:'指定通知'})).toBeVisible();
  await expect(panel.getByText('<img src=x onerror=alert(1)> 合成資料',{exact:false})).toBeVisible();
  await expect(panel.locator('img')).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await modal.locator('[data-notice-close]').click();
  await expect(panel.getByRole('heading',{name:'指定通知'})).toHaveCount(0);
  await page.evaluate(()=>localStorage.removeItem('yorubay:session'));
  await launcher.click();await expect(panel).toBeHidden();
});

test('My shows server-confirmed founder and membership',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/');
 await page.waitForFunction(()=>window.BAOCreditsPilot&&window.BAOPlayerShellV2);
 await page.evaluate(()=>{
   window.__membershipProfile={display_name:'測試旅人',founder_number:23,membership:{active:true,expires_at:'2099-01-01T00:00:00Z'},billing_mode:'cost_usd_v2',wallet_balance_microusd:5000000,hosted_media_available:true,hosted_image_models:[{}],hosted_speech_models:[{}]};
   window.BAOCreditsPilot={...window.BAOCreditsPilot,readAccountProfile:async()=>window.__membershipProfile};
   localStorage.setItem('yorubay:session:active','1');
 });
 await page.locator('#bao-mobile-nav [data-player-nav="me"]').click();
 const summary=page.locator('#bao-player-membership');
 await expect(summary).toContainText('創始會員 No. 023');
 await expect(summary).toContainText('會員 · 有效至');
 await expect(summary).toContainText('測試旅人');
 await expect(page.locator('[data-bao-wallet-summary]')).toHaveText('5,000 燈火');
 for(const width of [320,390,1280]){
   await page.setViewportSize({width,height:844});
   expect(await page.locator('#me-view .bao-player-hub-head').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
   await test.info().attach('member-my-'+width,{body:await page.screenshot(),contentType:'image/png'});
 }
 await page.locator('[data-bao-player-action="services"]').click();
 await expect(page.locator('[data-bao-image-status]')).toContainText('會員可使用夜灣圖片');
 await expect(page.locator('[data-bao-tts-status]')).toContainText('會員可使用夜灣語音');
 await test.info().attach('member-services',{body:await page.screenshot(),contentType:'image/png'});
 await page.locator('[data-bao-services-close]').click();
 await page.evaluate(()=>{window.__membershipProfile={founder_number:23,membership:{active:false}};App.showView('home');App.showView('me');});
 await expect(summary).toContainText('創始會員 No. 023');
 await expect(summary).toContainText('未具有效會員資格');
 await expect(page.locator('[data-bao-wallet-summary]')).toHaveText('會員與燈火');
 await page.evaluate(()=>{window.__membershipProfile=null;App.showView('home');App.showView('me');});
 await expect(summary).toHaveText('暫時無法確認會員身分');
 await page.evaluate(()=>{localStorage.removeItem('yorubay:session:active');App.showView('home');App.showView('me');});
 await expect(summary).toBeHidden();
});

const { test, expect } = require('@playwright/test');

const DISCORD_INVITE = 'https://discord.gg/VcQVf5qdS5';
const LINE_INVITE = 'https://line.me/ti/g2/MUhrfagH6_jr76izNfBK7FBUdYZY30Jh9ml24Q?utm_source=invitation&utm_medium=link_copy&utm_campaign=default';

test.describe('YoruBay official identity and concise community entry', () => {
  test('lights support page links to the current official Discord invite', async ({ page }) => {
    await page.goto('/lights.html');
    await expect(page.locator('a.lights-primary')).toHaveAttribute('href', DISCORD_INVITE);
  });

  test('Cinematic Night homepage keeps the character first and mascot subtle', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#home-view .brand-hero h1')).toContainText('今晚，想走進');
    await expect(page.locator('#home-feature-stage')).toBeVisible();
    await expect(page.locator('#home-view')).not.toContainText('SYSTEM READY');
    await expect(page.locator('#home-view .brand-reading-intro')).toBeVisible();
    await expect(page.locator('#home-view .brand-paper-page')).toContainText('閱讀示例');
    await expect(page.locator('#home-library')).toContainText('故事先保存在目前裝置');
    await expect(page.locator('#home-closing')).toBeVisible();
    await expect(page.locator('#home-view .brand-chapter-grid')).toHaveCount(0);
    const portrait = page.locator('#bao-home-portrait .bao-character');
    await expect(portrait).toBeVisible();
    await expect(portrait.locator('.bao-character-frame')).toHaveCSS('background-image', /bao-room\/assets\/bun\.png/);
    await expect(page.locator('#bao-discord-nav')).toHaveCount(0);
    await expect(page.locator('#bao-contact-nav')).toHaveCount(0);
    await expect(page.locator('#home-view .brand-contact')).toHaveCount(0);
    await expect(page.locator('#home-community')).toBeVisible();
    await expect(page.locator('#home-community .brand-line-cta')).toHaveAttribute('href', LINE_INVITE);
    await expect(page.locator('#home-community .brand-discord-cta')).toHaveAttribute('href', DISCORD_INVITE);
    await expect(page.locator('#home-view .brand-feature-grid')).toHaveCount(0);
    await expect(page.locator('.topbar .brand .brand-wordmark strong')).toHaveText('夜灣');
    await expect(page.locator('.topbar .brand .brand-wordmark small')).toHaveText('YoruBay');
    await expect(page.locator('#bao-home-portrait')).toContainText('認識包包');
    await expect(page.locator('.brand-home-count')).toContainText('個故事正在等你。');
    await expect(page.locator('#home-view .brand-signature')).toHaveCount(0);
    await expect(page.locator('#home-view .brand-hero-copy > .brand-kicker')).toHaveCount(0);
    const homeWorkIds = await page.locator('#home-feature-stage, #home-view .home-character-card')
      .evaluateAll(nodes => nodes.map(node => node.dataset.homeCharacter).filter(Boolean));
    const adultLeaks = await page.evaluate(ids => ids.filter(id => {
      const character = (App.characters || []).find(item => String(item?.id || '') === String(id));
      // Homepage exposure follows the reviewed public rating, which can differ
      // from the work's internal capability/content classification.
      return window.BAOContentPreferences?.isDiscoveryAdult?.(character);
    }), homeWorkIds);
    expect(adultLeaks).toEqual([]);
    await expect(page.locator('#home-view .brand-intro')).toHaveText('替你留了一盞燈。');
    await expect(page.locator('#home-view a[href="quick-start"]')).toHaveCount(1);
    await expect(page.locator('#home-view').getByRole('link', { name: '怎麼開始？' })).toBeVisible();
    await expect(page.locator('#bao-contact-footer .brand-footer-line')).toHaveAttribute('href', LINE_INVITE);
    await expect(page.locator('#bao-contact-footer .brand-footer-discord')).toHaveAttribute('href', DISCORD_INVITE);
    await page.getByRole('button', { name: '關於夜灣' }).click();
    await expect(page.locator('#about-view.active')).toContainText('一開始，我只是想讓故事好好走下去。');
    await expect(page.locator('#about-view.active')).toContainText('故事可以換模型，但不應該因此失去自己。');
    const aboutStory = page.locator('#about-view.active a[href="about-bao-lab.html"]');
    await expect(aboutStory).toHaveCount(1);
    await expect(aboutStory).toContainText('為什麼有夜灣');
  });

  test('work detail opens Bao in context and retains the guide document fallback', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => Boolean(App.characters?.length));
    const work = page.locator('#home-view .home-character-card').first();
    await expect(work).toBeVisible();
    await work.click();
    await expect(page.locator('#detail-view')).toHaveClass(/active/);
    const guide = page.locator('#character-detail .detail-first-run');
    await expect(guide).toHaveCount(1);
    await expect(guide).toHaveAttribute('href', 'quick-start');
    await expect(guide).toContainText(/第一次來？(?:讓包包帶你開始|三步開始)/);
    await expect(guide).toHaveAttribute('data-bao-open-guide', '');
    await page.waitForFunction(() => Boolean(window.BAOMascot));
    await guide.click();
    await expect(page.locator('#bao-guide h3')).toContainText('喜歡這個作品');
    await expect(page.locator('#bao-guide [data-bao-journey="setup"]')).toBeVisible();
  });

  test('mobile navigation and mascot hero fit without horizontal page overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.locator('#bao-home-portrait')).toBeVisible();
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth, navScroll: document.querySelector('.topbar nav').scrollWidth }));
    expect(dimensions.width).toBeLessThanOrEqual(dimensions.viewport);
    expect(dimensions.navScroll).toBeGreaterThanOrEqual(0);
  });
});

// The sample uses intrinsic image dimensions to reserve space, but the
// displayed book cover must retain the existing 2:3 ratio at every breakpoint.
for (const width of [320, 390, 768, 1280]) {
  test(`homepage library sample keeps a compact book cover at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const sample = page.locator('#home-view .brand-library-sample');
    const image = sample.locator('.brand-library-cover img');
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
    const layout = await sample.evaluate(node => {
      const rect = selector => node.querySelector(selector).getBoundingClientRect();
      const image = rect('.brand-library-cover img');
      const book = rect('.brand-library-book');
      const copy = rect('.brand-library-book-copy');
      const chapters = rect('.brand-library-chapters');
      const sample = node.getBoundingClientRect();
      return {
        imageWidth: image.width,
        imageHeight: image.height,
        bookHeight: book.height,
        copyRight: copy.right,
        sampleRight: sample.right,
        bookBottom: book.bottom,
        chaptersTop: chapters.top
      };
    });
    expect(layout.imageWidth).toBeGreaterThan(0);
    expect(Math.abs(layout.imageHeight - layout.imageWidth * 1.5)).toBeLessThanOrEqual(1);
    expect(layout.bookHeight).toBeLessThan(240);
    expect(layout.copyRight).toBeLessThanOrEqual(layout.sampleRight + 1);
    expect(layout.chaptersTop).toBeGreaterThanOrEqual(layout.bookBottom - 1);
  });
}

for (const width of [320, 390, 1280]) {
  test(`home reading page and continuation actions work at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.BAOStoryTools && window.BAOGoogleDriveSync));
    const works = page.locator('#home-view .home-character-card');
    await expect(works.first()).toBeVisible();
    expect(await works.count()).toBeLessThanOrEqual(4);
    const paper = page.locator('#home-reading .brand-paper-page');
    await paper.scrollIntoViewIfNeeded();
    await expect(paper).toBeVisible();
    const layout = await paper.evaluate(node => {
      const prose = getComputedStyle(node.querySelector('.brand-paper-prose'));
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, lineHeight: parseFloat(prose.lineHeight) / parseFloat(prose.fontSize), pageWidth: document.documentElement.scrollWidth };
    });
    expect(layout.left).toBeGreaterThanOrEqual(0);
    expect(layout.right).toBeLessThanOrEqual(width + 1);
    expect(layout.pageWidth).toBeLessThanOrEqual(width + 1);
    expect(layout.lineHeight).toBeGreaterThanOrEqual(1.8);
    await page.locator('#home-library-open').click();
    await expect(page.locator('.story-library-shell')).toBeVisible();
    await page.locator('.story-tools-main [data-back]').click();
    await expect(page.locator('.story-tools-backdrop')).toHaveCount(0);
    await page.locator('#home-sync-open').click();
    const sync = page.locator('#bao-drive-panel');
    await expect(sync).toBeVisible();
    await sync.getByRole('button', { name: '關閉', exact: true }).click();
    await expect(sync).toBeHidden();
    await page.locator('#home-start-story').click();
    await expect(page.locator('#explore-view.active .character-card').first()).toBeVisible();
  });
}

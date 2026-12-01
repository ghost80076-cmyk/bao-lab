const { test, expect } = require('@playwright/test');

test('desktop story uses a readable viewport and honors the default text size', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(document.querySelector('link[href="css/chat-desktop-reading.css"]')?.sheet));
  await page.evaluate(() => {
    App.showView('chat');
    document.getElementById('chat-stream').innerHTML = '<div class="message assistant"><div class="bubble">閱讀測試文字</div></div>';
  });
  const measure = await page.locator('#chat-view').evaluate(root => {
    const stream = root.querySelector('.chat-stream');
    const bubble = root.querySelector('.message.assistant .bubble');
    return {
      fontSize: parseFloat(getComputedStyle(bubble).fontSize),
      lineHeight: parseFloat(getComputedStyle(bubble).lineHeight),
      streamHeight: stream.getBoundingClientRect().height,
      frameWidth: root.querySelector('.chat-main').getBoundingClientRect().width,
      streamClientWidth: stream.clientWidth,
      scrollWidth: stream.scrollWidth,
      bubbleWidth: bubble.getBoundingClientRect().width
    };
  });
  expect(measure.fontSize).toBe(16);
  expect(measure.lineHeight).toBeGreaterThanOrEqual(30);
  expect(measure.streamHeight).toBeGreaterThan(500);
  expect(measure.streamHeight).toBeLessThanOrEqual(900);
  expect(measure.scrollWidth).toBeLessThanOrEqual(measure.streamClientWidth + 1);
  expect(measure.bubbleWidth).toBeLessThanOrEqual(850);
  expect(measure.frameWidth).toBeGreaterThanOrEqual(760);
});

test('phone retains its existing compact text and viewport layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(document.querySelector('link[href="css/chat-desktop-reading.css"]')?.sheet));
  await page.evaluate(() => {
    App.showView('chat');
    document.getElementById('chat-stream').innerHTML = '<div class="message assistant"><div class="bubble">手機閱讀測試</div></div>';
  });
  const font = await page.locator('#chat-view .message.assistant .bubble').evaluate(node => parseFloat(getComputedStyle(node).fontSize));
  expect(font).toBeLessThanOrEqual(16);
  await expect(page.locator('#bao-mobile-composer-tools')).toBeVisible();
});

test('desktop composer opens input actions without a second control center', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.waitForFunction(() => Boolean(window.BAOMobileReadingLayout && window.BAOChatToolNavigation));
  await page.evaluate(() => {
    App.showView('chat');
    const picker = document.getElementById('story-image-pick') || document.createElement('button');
    picker.id = 'story-image-pick';
    if (!picker.isConnected) document.querySelector('#chat-view .composer').append(picker);
    picker.disabled = false;
    picker.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      window.__composerAttachmentClicked = true;
    }, { capture: true });
    document.getElementById('user-input').value = '尚未送出的文字';
    window.BAOMobileReadingLayout.sync();
  });
  const plus = page.locator('#bao-desktop-composer-tools');
  await expect(plus).toBeVisible();
  await plus.click();
  const menu = page.getByRole('dialog', { name: '對話快捷操作' });
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-chat-tool-group], [data-story-settings-hub], #bao-tool-search')).toHaveCount(0);
  await menu.getByRole('button', { name: '上傳圖片' }).click();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => window.__composerAttachmentClicked)).toBe(true);
  await expect(page.locator('#user-input')).toHaveValue('尚未送出的文字');
  await plus.click();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(plus).toBeFocused();
});

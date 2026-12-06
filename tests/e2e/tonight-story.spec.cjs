const { test, expect } = require('@playwright/test');
for (const width of [390, 1440]) {
  test(`tonight choices persist without losing advanced preferences at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.goto('/');
    await page.waitForFunction(() => !!window.BAONarrativeSettings);
    await page.evaluate(() => {
      BAONarrativeSettings.set({stylePacks:['male_visual','male_blunt'], customInstructions:['保留有意義的沉默。'], density:'rich'});
      BAONarrativeSettings.open();
    });
    const modal = page.getByRole('dialog', {name:'今晚的故事'});
    await expect(modal.locator('.tonight-advanced')).not.toHaveAttribute('open','');
    await expect(modal.locator('[data-tonight-current]')).toContainText('自訂混搭');
    await modal.locator('[data-night="tender"]').click();
    await expect(modal.locator('[data-night][aria-pressed="true"]')).toHaveCount(1);
    await modal.locator('[data-pref="pacing"]').first().selectOption('slow');
    await modal.locator('[data-pref="characterAgency"]').first().selectOption('active');
    await modal.locator('[data-story-extra="threads"]').check();
    await modal.locator('[data-narrative-save]').click();
    const prefs = await page.evaluate(() => BAONarrativeSettings.get());
    expect(prefs).toMatchObject({stylePacks:['tender'], pacing:'slow',characterAgency:'active',storyExtras:['threads'], density:'rich'});
    expect(prefs.customInstructions[0].text).toBe('保留有意義的沉默。');
    await page.reload();
    await page.waitForFunction(() => !!window.BAONarrativeSettings);
    expect(await page.evaluate(() => BAONarrativeSettings.get())).toEqual(prefs);
    await page.evaluate(() => BAONarrativeSettings.openInstructions());
    await expect(page.locator('.tonight-advanced')).toHaveAttribute('open','');
    await expect(page.locator('[data-instruction-text]')).toBeFocused();
    await page.locator('.bao-modal-close').click();
    await page.evaluate(() => BAONarrativeSettings.open());
    const overflow = await modal.evaluate(el => el.scrollWidth > el.clientWidth + 1);
    expect(overflow).toBe(false);
    await page.screenshot({path:`/tmp/tonight-${width}.png`});
    await modal.locator('[data-narrative-reset]').click();
    await modal.locator('[data-narrative-save]').click();
    expect(await page.evaluate(() => BAONarrativeSettings.buildPrompt(BAONarrativeSettings.get()))).toBe('');
  });
}

test('story-local choices do not change defaults or another story', async ({page}) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.BAONarrativeSettings);
  await page.evaluate(() => {
    BAONarrativeSettings.set({stylePacks:['natural']});
    App.config={narrative:{stylePacks:['cinematic']}};
    document.getElementById('chat-view').classList.add('active');
    App.saveStory=()=>{};
    BAONarrativeSettings.open();
  });
  await page.locator('[data-night="mystery"]').click();
  await page.locator('[data-story-extra="surroundings"]').check();
  await page.locator('[data-narrative-save]').click();
  expect(await page.evaluate(() => App.config.narrative)).toMatchObject({stylePacks:['suspense'],storyExtras:['surroundings']});
  expect(await page.evaluate(() => BAONarrativeSettings.get().stylePacks)).toEqual(['natural']);
  await page.waitForFunction(() => !!window.BAOStoryControlCenter);
  expect(await page.evaluate(() => BAOStoryControlCenter.snapshot().narrative.detail)).toContain('懸疑氛圍');
});

for (const width of [390, 1440]) {
  test(`long instructions capacity and legacy preservation at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.goto('/');
    await page.waitForFunction(() => !!window.BAONarrativeSettings);
    await page.evaluate(() => {
      BAONarrativeSettings.set({customInstructions: []});
      BAONarrativeSettings.openInstructions();
    });
    const modal = page.getByRole('dialog', {name:'今晚的故事'});
    const add = modal.locator('[data-add-instruction]');
    const areas = modal.locator('[data-instruction-text]');
    const rules = Array.from({length:5}, (_, i) => '規則' + i + '\n' + '字'.repeat(2996));
    for (const rule of rules) {
      await add.click();
      await expect(areas.last()).toHaveAttribute('maxlength', '3000');
      await areas.last().fill(rule);
    }
    await expect(add).toBeDisabled();
    await expect(areas).toHaveCount(5);
    await modal.locator('[data-narrative-save]').click();
    await page.reload();
    await page.waitForFunction(() => !!window.BAONarrativeSettings);
    expect(await page.evaluate(() => BAONarrativeSettings.get().customInstructions.map(x => x.text))).toEqual(rules);
    await page.evaluate(() => {
      BAONarrativeSettings.set({customInstructions: Array.from({length: 10}, (_, i) => ({text:'舊指令 ' + i, enabled: i !== 4}))});
      BAONarrativeSettings.openInstructions();
    });
    await expect(areas).toHaveCount(10);
    await expect(modal.locator('[data-instruction-legacy]')).toBeVisible();
    await expect(add).toBeDisabled();
    await expect(areas.last()).toHaveAttribute('maxlength','200');
    for(let i=0;i<5;i++) await modal.locator('[data-instruction-delete]').last().click();
    await expect(areas).toHaveCount(5);
    await expect(areas.first()).toHaveAttribute('maxlength','3000');
    await expect(modal.locator('[data-instruction-legacy]')).toBeHidden();
    await modal.locator('[data-narrative-save]').click();
    expect(await page.evaluate(() => BAONarrativeSettings.get().customInstructions)).toEqual(Array.from({length: 5}, (_, i) => ({text:'舊指令 ' + i, enabled: i !== 4})));
  });
}

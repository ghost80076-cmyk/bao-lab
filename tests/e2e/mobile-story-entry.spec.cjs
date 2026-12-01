const { test, expect } = require('@playwright/test');

async function waitForApp(page) {
  await page.goto('/');
  await page.waitForFunction(() => typeof App !== 'undefined' && App.characters?.length > 0 && typeof Storage.status === 'function' && Storage.status().ready && typeof window.BAOChatAPISettings?.restore === 'function', null, { timeout: 15000 });
}

async function startBYOKStory(page) {
  await waitForApp(page);
  await page.locator('#home-view [data-view="explore"]').click();
  const card = page.locator('article').filter({ hasText: '林沉風 - 見過黑暗的人' });
  await expect(card).toBeVisible();
  await card.click();
  await page.getByRole('button', { name: '查看作品', exact: true }).click();
  await page.getByRole('button', { name: '開始故事' }).click();
  await page.locator('#bao-setup-choice [data-bao-setup="advanced"]').click();
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: '下一步' }).click();
  await page.locator('#api-advanced-settings > summary').click();
  await page.locator('#model-id').fill('mobile-entry-test-model');
  await page.locator('#base-url').fill('https://example.invalid/v1/chat/completions');
  await page.locator('#api-key').fill('UNSAVED_MOBILE_TEST_KEY');
  await page.getByRole('button', { name: '下一步' }).click();
  await expect(page.locator('.builder-step[data-step-panel="5"]')).toBeVisible();
  await expect(page.locator('#start-story')).toBeVisible();
  await page.locator('#start-story').click();
  await expect(page.locator('#chat-view')).toHaveClass(/active/);
  await expect(page.locator('#user-input')).toBeVisible();
  await page.evaluate(async () => { await Storage.flush(); });
}

for (const width of [390, 375, 1280]) {
  test(`${width < 500 ? "mobile" : "desktop"} ${width}px: step 5 starts a BYOK story and player resume entries work`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await startBYOKStory(page);
      await page.reload();
      await page.evaluate(() => App.showView('explore'));
      if (width < 500) {
        await expect(page.locator('#bao-mobile-nav')).toBeVisible();
        await page.locator('[data-player-nav="me"]').click();
        await expect(page.locator('[data-bao-player-action="resume"]')).toBeVisible();
        await page.locator('[data-bao-player-action="resume"]').click();
      } else {
        await expect(page.locator('#continue-story')).toBeVisible();
        await page.locator('#continue-story').click();
      }
      await expect(page.locator('#chat-view')).toHaveClass(/active/);
      await expect(page.getByRole('dialog', { name: '目前故事的模型連線' })).toHaveCount(0);
      await expect(page.locator('#user-input')).toBeVisible();
      await page.reload();
      await expect(page.locator('#home-continue')).toBeVisible();
      await page.locator('#home-continue').click();
      await expect(page.locator('#chat-view')).toHaveClass(/active/);
      await expect(page.getByRole('dialog', { name: '目前故事的模型連線' })).toHaveCount(0);
      await expect(page.locator('#user-input')).toBeVisible();
      expect(await page.evaluate(() => Storage.loadStory()?.config?.api?.key || '')).toBe('');
      expect(errors).toEqual([]);
    } finally {
      console.log('Mobile entry page errors:', JSON.stringify(errors));
      console.log('Mobile entry diagnostics:', JSON.stringify(await page.evaluate(() => ({ view: document.querySelector('.view.active')?.id, storage: Storage.status(), appReady: !!App.activeCharacter, apiReady: !!window.BAOChatAPISettings, startVisible: !!document.getElementById('start-story')?.offsetParent })).catch(error => ({ diagnosticError: error.message }))));
    }
  });
}

/* YoruOS P0: measure the existing quick path, not a new onboarding flow.
 * Every model request is synthetic; no real account, key, billing or inference.
 * Counts describe this scripted path, not the minimum possible human clicks. */
test.describe('YoruOS P0 player journey baseline', () => {
  test.use({ serviceWorkers: 'block' });
  for (const width of [390, 1280]) {
    test(`quick start and cold resume baseline at ${width}px`, async ({ page }, testInfo) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 844 });
      const origin = 'https://yoruos-baseline.invalid';
      const endpoint = origin + '/v1/chat/completions';
      const firstReply = '夜灣旅程測試：第一輪有效回覆。';
      const resumedReply = '夜灣旅程測試：續玩有效回覆。';
      const metrics = { viewport: width, browser: testInfo.project.name, scenario: 'custom BYOK mock, cold resume (read before reconnect)',
        actions: [], mockRequests: [], blockedPosts: 0, missingKeyBlocks: 0, resumedKeyRefills: 0,
        firstReplyVisible: false, resumedReplyVisible: false };
      let phase = 'new';
      const start = Date.now();
      const elapsed = () => Date.now() - start;
      const action = async (name, kind, operation) => {
        const step = { phase, name, kind, startMs: elapsed(), completed: false };
        metrics.actions.push(step);
        await operation();
        step.completed = true;
        step.endMs = elapsed();
      };
      const click = (name, locator) => action(name, 'click', () => locator.click());
      const fill = (name, locator, value) => action(name, 'fill', () => locator.fill(value));
      const select = (name, locator, value) => action(name, 'select', () => locator.selectOption(value));
      const noKeyInSave = () => page.evaluate(() => { const save = Storage.loadStory(); return Boolean(save?.config?.api) && !save.config.api.key; });
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === origin && request.method() === 'OPTIONS') {
          return route.fulfill({ status: 204, headers: {
            'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': 'authorization, content-type'
          } });
        }
        if (request.method() === 'POST') {
          if (url.origin !== origin || url.pathname !== '/v1/chat/completions') {
            metrics.blockedPosts++;
            return route.abort();
          }
          const record = { phase, receivedMs: elapsed(), fulfilledMs: null };
          metrics.mockRequests.push(record);
          await route.fulfill({ status: 200, contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ choices: [{ message: { content: phase === 'new' ? firstReply : resumedReply }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }) });
          record.fulfilledMs = elapsed();
          return;
        }
        return route.continue();
      });
      // A mock endpoint never leaves the browser. Do not log field values or request bodies.
      try {
        await waitForApp(page);
        await page.waitForFunction(() => window.BAOQuickSetup && window.BAOStoryStartReadiness && window.BAOPlayerBuilderV2);
        metrics.homeReadyMs = elapsed();
        await click('explore', page.locator('#home-view [data-view="explore"]'));
        const card = page.locator('article').filter({ hasText: '林沉風 - 見過黑暗的人' });
        await click('select-work', card);
        await click('view-work', page.getByRole('button', { name: '查看作品', exact: true }));
        await click('start-work', page.getByRole('button', { name: '開始故事' }));
        await expect(page.locator('#builder-view')).toHaveAttribute('data-bao-setup', 'quick');
        const byok = page.locator('button[data-bao-connection="byok"]');
        if (await byok.isVisible()) await click('choose-byok', byok);
        await select('choose-custom-provider', page.locator('#api-type'), 'custom');
        await fill('model-id', page.locator('#model-id'), 'yoruos-baseline');
        await fill('endpoint', page.locator('#base-url'), endpoint);
        await expect(page.locator('#api-key')).toHaveValue('');
        let alertSeen = false;
        const onDialog = async dialog => { alertSeen = true; await dialog.accept(); };
        page.on('dialog', onDialog);
        try {
          await click('start-without-key', page.locator('#start-story'));
        } finally { page.off('dialog', onDialog); }
        await expect(page.locator('#builder-view')).toHaveClass(/active/);
        await expect(page.locator('#chat-view')).not.toHaveClass(/active/);
        metrics.missingKeyBlocks++;
        metrics.missingKeyAlert = alertSeen;
        expect(alertSeen).toBe(false);
        await expect(page.locator('#api-key')).toBeFocused();
        expect(metrics.mockRequests).toHaveLength(0);
        await fill('initial-key', page.locator('#api-key'), 'SYNTHETIC_YORUOS_KEY');
        await click('start-connected-story', page.locator('#start-story'));
        await expect(page.locator('#chat-view')).toHaveClass(/active/);
        await expect(page.locator('#user-input')).toBeVisible();
        await page.waitForFunction(() => window.BAOExtensionLoadHealth?.snapshot().story === 'ready');
        metrics.storyReadyMs = elapsed();
        await fill('first-message', page.locator('#user-input'), '測試第一輪旅程。');
        metrics.firstSendMs = elapsed();
        await click('send-first-message', page.locator('#chat-view .composer button.primary'));
        await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText(firstReply, { timeout: 30000 });
        metrics.firstReplyMs = elapsed();
        metrics.firstReplyVisible = true;
        await page.evaluate(async () => { await Storage.flush(); await window.BAOStoryLibrary?.flush?.(); });
        expect(await noKeyInSave()).toBe(true);
        const original = await page.evaluate(() => ({ character: App.activeCharacter.id, messages: Chat.messages.map(m => [m.id, m.role, m.content]) }));
        expect(original.messages.some(m => m[2].includes('夜灣旅程測試：第一輪有效回覆。'))).toBe(true);
        phase = 'resume';
        metrics.reloadMs = elapsed();
        await page.reload();
        await expect(page.locator('#home-continue')).toBeVisible();
        metrics.resumeReadyMs = elapsed();
        await click('resume-from-home', page.locator('#home-continue'));
        await expect(page.locator('#chat-view')).toHaveClass(/active/);
        const dialog = page.getByRole('dialog', { name: '目前故事的模型連線' });
        await expect(dialog).toHaveCount(0);
        metrics.resumeReadWithoutDialog = true;
        await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText(firstReply);
        await page.waitForFunction(() => window.BAOExtensionLoadHealth?.snapshot().story === 'ready');
        await fill('resume-draft', page.locator('#user-input'), '測試續玩草稿。');
        const requestCount = metrics.mockRequests.length;
        await click('send-without-key', page.locator('#chat-view .composer button.primary'));
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('[name="model"]')).toHaveValue('yoruos-baseline');
        await expect(dialog.locator('[name="key"]')).toHaveValue('');
        await expect(page.locator('#user-input')).toHaveValue('測試續玩草稿。');
        expect(metrics.mockRequests).toHaveLength(requestCount);
        metrics.missingKeyBlocks++;
        await fill('resume-key', dialog.locator('[name="key"]'), 'SYNTHETIC_YORUOS_KEY');
        metrics.resumedKeyRefills++;
        await click('apply-connection', dialog.getByRole('button', { name: '套用到目前故事' }));
        await expect(dialog).toHaveCount(0);
        await expect(page.locator('#user-input')).toHaveValue('測試續玩草稿。');
        expect(await page.evaluate(() => ({ character: App.activeCharacter.id, messages: Chat.messages.map(m => [m.id, m.role, m.content]) }))).toEqual(original);
        metrics.resumeSendMs = elapsed();
        await click('send-resume-message', page.locator('#chat-view .composer button.primary'));
        await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText(resumedReply, { timeout: 30000 });
        metrics.resumeReplyMs = elapsed();
        metrics.resumedReplyVisible = true;
        await page.evaluate(async () => { await Storage.flush(); await window.BAOStoryLibrary?.flush?.(); });
        expect(await noKeyInSave()).toBe(true);
        expect(metrics.mockRequests.filter(r => r.phase === 'new').length).toBeGreaterThan(0);
        expect(metrics.mockRequests.filter(r => r.phase === 'resume').length).toBeGreaterThan(0);
      } finally {
        // Preserve partial evidence if a step fails. Never invent missing values.
        metrics.finishedMs = elapsed();
        metrics.actionCounts = {};
        for (const step of metrics.actions.filter(a => a.completed)) {
          const key = step.phase + ':' + step.kind;
          metrics.actionCounts[key] = (metrics.actionCounts[key] || 0) + 1;
        }
        console.log('YORUOS_P0_BASELINE', JSON.stringify(metrics));
        await testInfo.attach('yoruos-p0-baseline.json', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
      }
    });
  }
});

test.describe('YoruOS P1b read-only opening before connection', () => {
  test.use({ serviceWorkers: 'block' });
  for (const width of [320, 390, 1280]) {
    test(`static opening at ${width}px preserves setup and never sends or saves`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const posts = [];
      await page.route('**/*', route => {
        if (route.request().method() === 'POST') {
          posts.push(route.request().url());
          return route.abort();
        }
        return route.continue();
      });
      await waitForApp(page);
      await page.waitForFunction(() => window.BAOPlayerShellV2 && window.BAOQuickSetup && window.BAOContentPreferences);
      const show = async (extra = {}) => {
        await page.evaluate(extra => {
          App.activeCharacter = CharacterEngine.normalize({
            id: 'yoruos-static-opening-test', name: '開場試讀測試',
            rating: 'general', category: 'general',
            greeting: '雨停了。\\n「你要先看看這封信嗎？」',
            greeting_context: 'PRIVATE_CONTEXT_NOT_FOR_PREVIEW',
            system_prompt: 'PRIVATE_PROMPT_NOT_FOR_PREVIEW',
            ...extra
          });
          App.renderDetail(); App.showView('detail');
        }, extra);
        await expect(page.locator('#detail-view .bao-work-detail-v2')).toBeVisible();
      };
      await show();
      const preview = page.locator('#detail-view .bao-detail-opening-preview');
      await expect(preview).toHaveCount(1);
      await expect(preview.locator('.bao-detail-opening-text')).toBeHidden();
      const before = await page.evaluate(() => JSON.stringify({ save: Storage.loadStory(), messages: Chat.messages, state: GameState.current, config: App.config }));
      await preview.locator('summary').click();
      await expect(preview.locator('.bao-detail-opening-text')).toBeVisible();
      await expect(preview).toContainText('你要先看看這封信嗎？');
      await expect(preview).not.toContainText('PRIVATE_CONTEXT_NOT_FOR_PREVIEW');
      await expect(preview).not.toContainText('PRIVATE_PROMPT_NOT_FOR_PREVIEW');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(await page.evaluate(() => JSON.stringify({ save: Storage.loadStory(), messages: Chat.messages, state: GameState.current, config: App.config }))).toBe(before);
      await preview.locator('summary').focus();
      await page.keyboard.press('Enter');
      await expect(preview.locator('.bao-detail-opening-text')).toBeHidden();
      await page.locator('#detail-start').click();
      await expect(page.locator('#builder-view')).toHaveClass(/active/);
      await expect(page.locator('#api-key')).toHaveValue('');
      expect(await page.evaluate(() => App.activeCharacter.id)).toBe('yoruos-static-opening-test');
      expect(posts).toEqual([]);
      // Unsupported content stays on its existing author-driven opening path.
      await show({ story_startup: { version: 1, selector_path: 'modules.setup.choice' } });
      await expect(preview).toHaveCount(0);
      await show({ opening: { type: 'basic', posts: [{ content: '作者專用開場' }] } });
      await expect(preview).toHaveCount(0);
      await show({ greeting: '<img src=x onerror=alert(1)>' });
      await expect(preview).toHaveCount(0);
      await show({ rating: 'adult' });
      await expect(preview).toHaveCount(0);
      expect(posts).toEqual([]);
    });
  }
});

test.describe('YoruOS P1b-2 deferred BYOK story start', () => {
  test.use({ serviceWorkers: 'block' });
  for (const width of [390, 1280]) {
    test(`first send connects existing story at ${width}px`, async ({ page }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 844 });
      const endpoint = 'https://yoruos-deferred.invalid/v1/chat/completions';
      const reply = '夜灣延後連線：第一輪有效回覆。';
      const posts = [];
      const blocked = [];
      await page.route('**/*', async route => {
        const req = route.request();
        if (req.url() === endpoint && req.method() === 'OPTIONS') {
          return route.fulfill({status:204, headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'}});
        }
        if (req.method() !== 'POST') return route.continue();
        if (req.url() !== endpoint) { blocked.push(req.url()); return route.abort(); }
        posts.push(req.url());
        return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content:reply},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}})});
      });
      await waitForApp(page);
      await page.waitForFunction(() => window.BAOQuickSetup && window.BAOStoryStartReadiness && window.BAOPlayerBuilderV2 && window.BAOContentPreferences);
      await page.evaluate(() => {
        App.activeCharacter = CharacterEngine.normalize({ id:'yoruos-deferred-test', name:'延後連線測試', rating:'general', category:'general', greeting:'雨停了。', greeting_context:'開場上下文', system_prompt:'使用繁體中文回答。' });
        App.openBuilder();
      });
      await expect(page.locator('#builder-view')).toHaveAttribute('data-bao-setup','quick');
      await page.locator('button[data-bao-connection="byok"]').click();
      await expect(page.locator('#api-key')).toHaveValue('');
      const defer = page.locator('[data-start-defer]');
      await expect(defer).toBeVisible();
      // Core eligibility fails closed for special author setup, hosted and demo.
      expect(await page.evaluate(() => {
        const c=App.activeCharacter, config=App.collectConfig();
        try { App.activeCharacter={...c,story_startup:{version:1}}; return App.canDeferStoryConnection(config); }
        finally { App.activeCharacter=c; }
      })).toBe(false);
      expect(await page.evaluate(() => App.canDeferStoryConnection({...App.collectConfig(),demoMode:true}))).toBe(false);
      await defer.click();
      await expect(page.locator('#chat-view')).toHaveClass(/active/);
      await page.waitForFunction(() => window.BAOExtensionLoadHealth?.snapshot().story === 'ready');
      await expect(page.locator('#chat-stream .message.assistant .bubble').first()).toContainText('雨停了。');
      const dialog = page.getByRole('dialog',{name:'目前故事的模型連線'});
      await expect(dialog).toHaveCount(0);
      const original = await page.evaluate(() => ({id:App.activeCharacter.id,messages:Chat.messages.map(m=>[m.id,m.role,m.content]),refs:window.BAOStoryLibrary?.refs?.(),demo:!!App.config.demoMode,offline:!!App.config.offlineWorldPreview,key:!!App.config.api.key}));
      expect(original.demo).toBe(false); expect(original.offline).toBe(false); expect(original.key).toBe(false);
      expect(original.messages).toHaveLength(1);
      expect(posts).toEqual([]); expect(blocked).toEqual([]);
      await page.locator('#user-input').fill('這是一則尚未送出的草稿。');
      const send=page.locator('#chat-view .composer button.primary');
      await send.click();
      await expect(dialog).toBeVisible();
      await expect(page.locator('#user-input')).toHaveValue('這是一則尚未送出的草稿。');
      expect(posts).toEqual([]); expect(blocked).toEqual([]);
      await dialog.getByRole('button',{name:'關閉設定'}).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('#user-input')).toHaveValue('這是一則尚未送出的草稿。');
      await send.click();
      await dialog.locator('[name="connectionMode"]').selectOption('byok');
      await dialog.locator('[name="preset"]').selectOption('custom');
      await dialog.locator('[name="protocol"]').selectOption('openai');
      await dialog.locator('[name="model"]').fill('yoruos-deferred');
      await dialog.locator('[name="baseUrl"]').fill(endpoint);
      await dialog.locator('[name="key"]').fill('SYNTHETIC_DEFERRED_KEY');
      await dialog.getByRole('button',{name:'套用到目前故事'}).click();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => ({id:App.activeCharacter.id,messages:Chat.messages.map(m=>[m.id,m.role,m.content]),refs:window.BAOStoryLibrary?.refs?.()}))).toEqual({id:original.id,messages:original.messages,refs:original.refs});
      await expect(page.locator('#user-input')).toHaveValue('這是一則尚未送出的草稿。');
      expect(posts).toEqual([]);
      await send.click();
      await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText(reply,{timeout:30000});
      await page.evaluate(async()=>{await Storage.flush();await window.BAOStoryLibrary?.flush?.();});
      expect(posts.length).toBeGreaterThan(0);
      expect(blocked).toEqual([]);
      expect(await page.evaluate(()=>JSON.stringify(Storage.buildStoryPayload('test')))).not.toContain('SYNTHETIC_DEFERRED_KEY');
    });
  }
});

test.describe('YoruOS default personal BYOK connection', () => {
  for (const width of [390, 1280]) {
    test(`reuse a page-only connection, isolate route edits and start a story at ${width}px`, async ({page}, testInfo) => {
      test.setTimeout(90000); // Two complete story journeys, not a longer per-action wait.
      await page.setViewportSize({width,height:844});
      const origin = 'https://yoruos-personal.invalid';
      const endpoint = origin + '/v1/chat/completions';
      const synthetic = 'SYNTHETIC_PERSONAL_BUILDER_KEY';
      let requests = 0;
      let wrongCredential = false;
      let blockedPosts = 0;
      await page.route('**/*', async route => {
        const request = route.request();
        if (request.url().startsWith(origin) && request.method() === 'OPTIONS') return route.fulfill({status:204,headers:{
          'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'}});
        if (request.method() === 'POST') {
          if (request.url() !== endpoint) { blockedPosts++; return route.abort(); }
          requests++;
          if (request.headers().authorization !== 'Bearer ' + synthetic) wrongCredential = true;
          return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},
            body:JSON.stringify({choices:[{message:{content:'夜灣共用連線測試回覆。'},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}})});
        }
        return route.continue();
      });
      await waitForApp(page);
      await page.waitForFunction(() => window.BAOStoryStartReadiness && window.BAOPlayerBuilderV2 && window.BAOChatAPISettings?.usePersonalForBuilder && document.getElementById('bao-builder-discovery-protocol') && window.BAOExtensionLoadHealth?.snapshot().story === 'ready');
      await page.evaluate(() => App.showView('me'));
      await page.locator('#me-view [data-bao-player-action="services"]').click();
      await page.locator('#bao-personal-services [data-bao-personal-api]').click();
      const editor = page.locator('#bao-personal-api-form');
      await editor.locator('[name="preset"]').selectOption('custom');
      await editor.locator('details').evaluate(n => { n.open=true; });
      await editor.locator('[name="protocol"]').selectOption('openai');
      await editor.locator('[name="model"]').fill('yoruos-personal');
      await editor.locator('[name="baseUrl"]').fill(endpoint);
      await editor.locator('[name="key"]').fill(synthetic);
      await editor.locator('button[type="submit"]').click();
      await expect(editor).toHaveCount(0);
      await page.evaluate(() => App.showView('home'));
      await page.locator('#home-view [data-view="explore"]').click();
      await page.locator('article').filter({hasText:'林沉風 - 見過黑暗的人'}).click();
      await page.getByRole('button',{name:'查看作品',exact:true}).click();
      await page.getByRole('button',{name:'開始故事',exact:true}).click();
      await expect(page.locator('#builder-view')).toHaveAttribute('data-bao-setup','quick');
      const use = page.locator('#bao-use-personal-connection');
      await expect(use).toBeVisible();
      await expect(use).toHaveAttribute('aria-pressed','true');
      await expect(page.locator('#api-key')).toHaveValue('');
      await expect(page.locator('#bao-quick-intro')).toContainText('已沿用我的模型連線');
      expect(await page.evaluate(({endpoint,synthetic}) => {
        const a=App.collectConfig().api;
        return a.key===synthetic && a.baseUrl===endpoint && a.model==='yoruos-personal' && a.protocol==='openai' && a.type==='custom';
      },{endpoint,synthetic})).toBe(true);
      await expect(page.locator('#bao-start-readiness')).toHaveAttribute('data-ready','true');
      await page.locator('#api-key').fill('SYNTHETIC_MANUAL_OVERRIDE');
      await expect(use).toHaveAttribute('aria-pressed','false');
      expect(await page.evaluate(() => App.collectConfig().api.key)).toBe('SYNTHETIC_MANUAL_OVERRIDE');
      await page.locator('#api-key').fill('');
      expect(await page.evaluate(() => Boolean(App.collectConfig().api.key))).toBe(false);
      await use.click();
      await page.locator('#base-url').fill('https://other.invalid/v1/chat/completions');
      expect(await page.evaluate(() => Boolean(App.collectConfig().api.key))).toBe(false);
      await expect(use).toHaveAttribute('aria-pressed','false');
      await use.click();
      await page.locator('#bao-builder-discovery-protocol').selectOption('anthropic');
      expect(await page.evaluate(() => Boolean(App.collectConfig().api.key))).toBe(false);
      await use.click();
      expect(requests).toBe(0);
      await page.locator('#start-story').click();
      await expect(page.locator('#chat-view')).toHaveClass(/active/);
      expect(await page.evaluate(({endpoint,synthetic}) => App.config.api.key===synthetic && App.config.api.baseUrl===endpoint, {endpoint,synthetic})).toBe(true);
      expect(await page.evaluate(() => window.BAOChatAPISettings.hasBuilderPersonal())).toBe(false);
      await page.locator('#user-input').fill('測試共用連線。');
      await page.locator('#chat-view .composer button.primary').click();
      await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText('夜灣共用連線測試回覆。',{timeout:30000});
      expect(requests).toBeGreaterThan(0);
      expect(wrongCredential).toBe(false);
      expect(blockedPosts).toBe(0);
      await page.evaluate(async () => { await Storage.flush(); await window.BAOStoryLibrary?.flush?.(); });
      expect(await page.evaluate(synthetic => !JSON.stringify(Storage.loadStory()).includes(synthetic) &&
        !JSON.stringify(localStorage).includes(synthetic) && !JSON.stringify(sessionStorage).includes(synthetic),synthetic)).toBe(true);

      // Same-page resume must reuse the already-authorized exact personal route
      // even when the previous active connection no longer has a credential.
      const beforeResume = requests;
      const resumed = await page.evaluate(() => {
        const saved = Storage.loadStory();
        if (!saved?.config?.api || saved.config.api.key) throw Error('expected credential-free save');
        const before = JSON.stringify(saved.chat.messages.map(m=>[m.id,m.role,m.content]));
        App.config.api = {...App.config.api,key:'',baseUrl:'https://different.invalid/v1/chat/completions'};
        const restored = BAOChatAPISettings.restore(saved);
        return {restored, model:App.config.api.model, endpoint:App.config.api.baseUrl,
          keyMatches:App.config.api.key==='SYNTHETIC_PERSONAL_BUILDER_KEY',
          unchanged:JSON.stringify(Chat.messages.map(m=>[m.id,m.role,m.content]))===before};
      });
      expect(resumed).toEqual({restored:true,model:'yoruos-personal',endpoint,keyMatches:true,unchanged:true});
      expect(requests).toBe(beforeResume);
      await expect(page.getByRole('dialog',{name:'目前故事的模型連線'})).toHaveCount(0);
      await page.locator('#user-input').fill('恢復故事後直接續玩。');
      await page.locator('#chat-view .composer button.primary').click();
      await expect.poll(()=>requests).toBeGreaterThan(beforeResume);
      await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText('夜灣共用連線測試回覆。',{timeout:30000});
      await page.waitForFunction(()=>!App.__requestPending);
      expect(wrongCredential).toBe(false);
      expect(blockedPosts).toBe(0);

      // P3e: measure the repeat-start journey with an already configured owner.
      // Scripted navigation is not included in the connection-only metric.
      const first = await page.evaluate(async () => {
        App.saveStory(false);
        await Storage.flush();
        const refs = BAOStoryLibrary.refs();
        if (!await BAOStoryLibrary.flush(refs.storyId)) throw Error('first story not durable');
        const saved = await BAOStoryLibrary.reconstruct(refs.storyId, refs.chapterId);
        return {refs, messages:saved.chat.messages.map(m=>[m.id,m.role,m.content])};
      });
      const beforeSecondRequests = requests;
      await page.evaluate(() => App.showView('home'));
      await page.locator('#home-view [data-view="explore"]').click();
      await page.locator('article').filter({hasText:'林沉風 - 見過黑暗的人'}).click();
      await page.getByRole('button',{name:'查看作品',exact:true}).click();
      await page.getByRole('button',{name:'開始故事',exact:true}).click();
      await expect(page.locator('#builder-view')).toHaveAttribute('data-bao-setup','quick');
      expect(await page.evaluate(() => BAOChatAPISettings.hasPersonal())).toBe(true);
      await expect(use).toBeVisible();
      const actions = []; // No extra connection selection or field fill on the second story.
      await expect(use).toHaveAttribute('aria-pressed','true');
      await expect(page.locator('#api-key')).toHaveValue('');
      await expect(page.locator('#bao-start-readiness')).toHaveAttribute('data-ready','true');
      expect(await page.evaluate(({endpoint,synthetic}) => {
        const api = App.collectConfig().api;
        return api.key === synthetic && api.baseUrl === endpoint && api.model === 'yoruos-personal' && api.protocol === 'openai';
      },{endpoint,synthetic})).toBe(true);
      expect(requests).toBe(beforeSecondRequests);
      await page.locator('#start-story').click();
      await expect(page.locator('#chat-view')).toHaveClass(/active/);
      const secondRefs = await page.evaluate(() => BAOStoryLibrary.refs());
      expect(secondRefs.storyId).toBeTruthy();
      expect(secondRefs.storyId).not.toBe(first.refs.storyId);
      await page.locator('#user-input').fill('第二個故事共用連線。');
      await page.locator('#chat-view .composer button.primary').click();
      await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText('夜灣共用連線測試回覆。',{timeout:30000});
      expect(requests).toBeGreaterThan(beforeSecondRequests);
      expect(wrongCredential).toBe(false);
      expect(blockedPosts).toBe(0);
      const persisted = await page.evaluate(async ({first,secondRefs,synthetic}) => {
        App.saveStory(false);
        await Storage.flush();
        if (!await BAOStoryLibrary.flush(secondRefs.storyId)) throw Error('second story not durable');
        const a = await BAOStoryLibrary.reconstruct(first.refs.storyId,first.refs.chapterId);
        const b = await BAOStoryLibrary.reconstruct(secondRefs.storyId,secondRefs.chapterId);
        return {firstMessages:a.chat.messages.map(m=>[m.id,m.role,m.content]),
          secondMessages:b.chat.messages.map(m=>m.content),
          clean:![a,b,Storage.loadStory(),localStorage,sessionStorage].some(v=>JSON.stringify(v).includes(synthetic))};
      },{first,secondRefs,synthetic});
      expect(persisted.firstMessages).toEqual(first.messages);
      expect(persisted.secondMessages).toContain('第二個故事共用連線。');
      expect(persisted.clean).toBe(true);
      const metrics = {viewport:width,browser:testInfo.project.name,scenario:'same-page second story; existing personal BYOK',
        connectionActions:actions,connectionFieldFills:actions.filter(a=>a.kind==='fill').length,
        keyRefills:0,firstReplyVisible:true,secondReplyVisible:true,sourceStoryUnchanged:true,blockedPosts};
      expect(metrics.connectionActions).toHaveLength(0);
      await testInfo.attach('yoruos-p3e-repeat-start.json',{body:JSON.stringify(metrics,null,2),contentType:'application/json'});
      console.log('YoruOS P3e repeat-start:',JSON.stringify(metrics));
    });
  }
});

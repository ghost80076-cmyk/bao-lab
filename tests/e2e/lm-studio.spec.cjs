const { test, expect } = require('@playwright/test');

test('LM Studio model discovery, no-key story request and resume', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#api-type option[value="lmstudio"]')).toHaveCount(1);
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    window.__lmStudioCalls = [];
    window.fetch = (input, init = {}) => {
      const url = String(input?.url || input);
      if (!/^http:\/\/(?:localhost|127\.0\.0\.1):1234\/v1\//.test(url)) return original(input, init);
      window.__lmStudioCalls.push({ url, headers: init.headers || {}, body: init.body || '' });
      const result = url.endsWith('/models')
        ? { data: [{ id: 'gemma4-26b-a4b' }] }
        : { choices: [{ message: { content: '本地模型回覆成功' } }], usage: { prompt_tokens: 9, completion_tokens: 8, total_tokens: 17 } };
      return Promise.resolve(new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    };
    const character = App.characters.find(item => item.id === 'linchenfeng') || App.characters[0];
    App.activeCharacter = character;
    App.openBuilder();
    App.setStep(4);
  });
  await page.locator('#api-type').selectOption('lmstudio');
  await expect(page.locator('#bao-lm-builder')).toBeVisible();
  await expect(page.locator('#bao-lm-endpoint')).toHaveValue('http://127.0.0.1:1234/v1');
  await expect(page.locator('#base-url')).toHaveValue('http://127.0.0.1:1234/v1');
  await page.getByRole('button', { name: '讀取本機模型' }).click();
  await expect(page.locator('#bao-lm-models option[value="gemma4-26b-a4b"]')).toHaveCount(1);
  await expect(page.locator('#model-id')).toHaveValue('gemma4-26b-a4b');
  await expect(page.locator('#api-key')).toHaveValue('');
  await page.evaluate(() => App.setStep(5));
  await page.locator('#start-story').click();
  await expect(page.locator('#user-input')).toBeVisible();
  expect(await page.evaluate(() => typeof window.BAOLMStudio?.open)).toBe('function');
  await page.locator('#user-input').fill('你好，本地 AI');
  await page.locator('#chat-view .composer button.primary').click();
  await expect(page.locator('#chat-stream')).toContainText('本地模型回覆成功');
  const before = await page.evaluate(() => ({
    key: App.config.api.key,
    savedKey: Storage.loadStory()?.config?.api?.key || '',
    savedRoute: Storage.loadStory()?.config?.api?.route,
    calls: window.__lmStudioCalls
  }));
  expect(before.key).toBe('BAO_LOCAL_NO_AUTH');
  expect(before.savedKey).toBe('');
  expect(before.savedRoute).toBe('local');
  expect(before.calls.some(call => call.url.endsWith('/chat/completions'))).toBe(true);
  expect(before.calls.every(call => !call.headers.Authorization)).toBe(true);
  await page.evaluate(() => Storage.flush());
  await page.reload();
  await expect(page.locator('#home-continue')).toBeVisible();
  await expect(page.locator('#api-type option[value="lmstudio"]')).toHaveCount(1);
  await page.locator('#home-continue').click();
  await expect(page.locator('#bao-chat-api-backdrop')).toHaveCount(0);
  await expect(page.locator('#chat-stream')).toContainText('本地模型回覆成功');
  const restored = await page.evaluate(() => ({ key: App.config.api.key, route: App.config.api.route }));
  expect(restored).toEqual({ key: 'BAO_LOCAL_NO_AUTH', route: 'local' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.BAOLMStudio.open());
  await expect(page.getByRole('dialog', { name: '連接 LM Studio 本地 AI' })).toBeVisible();

  // Saved connections may store the fully-qualified chat route internally.
  // The editable field should show the base URL, including a non-default port.
  await expect(page.locator('#bao-lm-form [name="endpoint"]')).toHaveValue('http://127.0.0.1:1234/v1');
  await page.evaluate(() => {
    const previousFetch = window.fetch.bind(window);
    window.__lm1235Calls = [];
    window.fetch = (input, init = {}) => {
      const url = String(input?.url || input);
      if (!url.startsWith('http://127.0.0.1:1235/v1/')) return previousFetch(input, init);
      window.__lm1235Calls.push(url);
      const data = url.endsWith('/models')
        ? { data: [{ id: 'gemma4-26b-a4b' }] }
        : { choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 } };
      return Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    };
  });
  const endpointField = page.locator('#bao-lm-form [name="endpoint"]');
  await endpointField.fill('http://127.0.0.1:1235/v1');
  await page.locator('#bao-lm-form [data-test]').click();
  await expect(page.locator('#bao-lm-form [data-message]')).toContainText('本地模型回覆成功');
  await page.locator('#bao-lm-form button[type="submit"]').click();
  await expect(page.locator('#bao-lm-dialog')).toHaveCount(0);
  const applied = await page.evaluate(() => ({
    savedEndpoint: App.config.api.baseUrl,
    requests: window.__lm1235Calls.slice()
  }));
  expect(applied.savedEndpoint).toBe('http://127.0.0.1:1235/v1/chat/completions');
  expect(applied.requests).toContain('http://127.0.0.1:1235/v1/chat/completions');
  await page.evaluate(() => window.BAOLMStudio.open());
  await expect(page.locator('#bao-lm-form [name="endpoint"]')).toHaveValue('http://127.0.0.1:1235/v1');
  await page.locator('#bao-lm-dialog [data-close]').click();
  // A full browser reload must retain the display normalization too.
  await page.evaluate(() => Storage.flush());
  await page.reload();
  await page.locator('#home-continue').click();
  await page.evaluate(() => window.BAOLMStudio.open());
  await expect(page.locator('#bao-lm-form [name="endpoint"]')).toHaveValue('http://127.0.0.1:1235/v1');

  const widths = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
});

for (const authenticated of [false, true]) {
  test(`YoruOS personal local connection: ${authenticated ? 'Token' : 'no auth'} stays on loopback`, async ({page}) => {
    await page.setViewportSize({width:1280,height:844});
    await page.goto('/');
    await page.waitForFunction(() => window.BAOLMStudio?.personalBuilderReady && window.BAOPlayerBuilderV2 &&
      window.BAOStoryStartReadiness && window.BAOChatAPISettings?.applyPersonalLocal &&
      window.BAOExtensionLoadHealth?.snapshot().story === 'ready' &&
      document.querySelector('#api-type option[value="lmstudio"]') && document.getElementById('bao-builder-discovery-protocol'));
    const token = authenticated ? 'SYNTHETIC_LOCAL_PERSONAL_TOKEN' : '';
    const endpoint = 'http://127.0.0.1:1235/v1';
    const model = 'yoruos-local-test';
    await page.evaluate(({endpoint,model}) => {
      const original = window.fetch.bind(window);
      window.__personalLocalCalls = [];
      window.fetch = (input,init={}) => {
        const url = String(input?.url || input);
        if (!url.startsWith('http://127.0.0.1:1235/v1/')) return original(input,init);
        const headers = new Headers(init.headers || {});
        window.__personalLocalCalls.push({url,authorization:headers.get('Authorization')});
        const result = url.endsWith('/models') ? {data:[{id:model}]} :
          {choices:[{message:{content:'個人本機連線測試成功'},finish_reason:'stop'}],usage:{prompt_tokens:9,completion_tokens:8,total_tokens:17}};
        return Promise.resolve(new Response(JSON.stringify(result),{status:200,headers:{'Content-Type':'application/json'}}));
      };
      App.showView('me');
    },{endpoint,model});
    const posts = [];
    await page.route('**/*', route => {
      if (route.request().method() === 'POST') { posts.push(route.request().url()); return route.abort(); }
      return route.continue();
    });
    await page.locator('#me-view [data-bao-player-action="services"]').click();
    await page.locator('#bao-personal-services [data-bao-personal-api]').click();
    const editor = page.locator('#bao-personal-api-form');
    await editor.locator('[name="preset"]').selectOption('custom');
    await editor.locator('details').evaluate(n=>{n.open=true});
    await editor.locator('[name="protocol"]').selectOption('openai');
    await editor.locator('[name="model"]').fill(model);
    await editor.locator('[name="baseUrl"]').fill(endpoint);
    await editor.locator('[name="key"]').fill(token);
    await editor.locator('button[type="submit"]').click();
    await expect(editor).toHaveCount(0);
    await page.evaluate(() => {
      App.activeCharacter = App.characters.find(c=>c.id==='linchenfeng') || App.characters[0];
      App.openBuilder(); App.setStep(4);
    });
    const use = page.locator('#bao-use-personal-connection');
    await expect(use).toBeVisible();
    await use.click();
    await expect(use).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#api-type')).toHaveValue('lmstudio');
    await expect(page.locator('#bao-lm-endpoint')).toHaveValue(endpoint);
    await expect(page.locator('#bao-lm-model-manual')).toHaveValue(model);
    await expect(page.locator('#api-key')).toHaveValue('');
    expect(await page.evaluate(({token,endpoint,model}) => {
      const a=App.collectConfig().api;
      return a.key===(token||'BAO_LOCAL_NO_AUTH') && a.baseUrl===endpoint+'/chat/completions' && a.route==='local' && a.model===model;
    },{token,endpoint,model})).toBe(true);
    await page.locator('#bao-lm-endpoint').fill('http://127.0.0.1:1236/v1');
    await expect(use).toHaveAttribute('aria-pressed','false');
    expect(await page.evaluate(()=>App.collectConfig().api.key==='BAO_LOCAL_NO_AUTH')).toBe(true);
    await use.click();
    await page.locator('#bao-lm-model-manual').fill('another-local-model');
    await expect(use).toHaveAttribute('aria-pressed','false');
    expect(await page.evaluate(()=>App.collectConfig().api.key==='BAO_LOCAL_NO_AUTH')).toBe(true);
    await use.click();
    await page.locator('#api-type').selectOption('custom');
    expect(await page.evaluate(()=>!App.collectConfig().api.key)).toBe(true);
    await use.click();
    expect(await page.evaluate(()=>window.__personalLocalCalls.length)).toBe(0);
    await page.locator('#bao-lm-discover').click();
    await expect(page.locator('#bao-lm-status')).toContainText('讀取成功');
    await expect(use).toHaveAttribute('aria-pressed','true');
    await page.evaluate(()=>App.setStep(5));
    await page.locator('#start-story').click();
    await expect(page.locator('#chat-view')).toHaveClass(/active/);
    await page.locator('#user-input').fill('測試本機連線');
    await page.locator('#chat-view .composer button.primary').click();
    await expect(page.locator('#chat-stream')).toContainText('個人本機連線測試成功',{timeout:30000});
    await page.evaluate(async()=>{await Storage.flush();await window.BAOStoryLibrary?.flush?.()});
    expect(await page.evaluate(({token,endpoint})=>{
      const calls=window.__personalLocalCalls;
      return calls.some(c=>c.url===endpoint+'/models') &&
        calls.some(c=>c.url===endpoint+'/chat/completions') &&
        calls.every(c=>c.authorization===(token?'Bearer '+token:null)) &&
        !Storage.loadStory()?.config?.api?.key &&
        (!token || ![JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML].some(s=>s.includes(token))) &&
        !window.BAOChatAPISettings.hasBuilderPersonal();
    },{token,endpoint})).toBe(true);
    expect(posts).toEqual([]);
  });
}

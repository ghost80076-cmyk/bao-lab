/* YoruBay UI experience: theme + disclosure preferences only. No story, API or prompt mutations. */
(() => {
  'use strict';
  if (window.YoruExperience || !window.YoruExperienceCore) return;
  const core = window.YoruExperienceCore;
  const KEY = 'yorubay:experience:v1';
  const readStorage = () => {
    try { return core.normalize(JSON.parse(localStorage.getItem(KEY) || 'null')); }
    catch (_) { return core.normalize(null); }
  };
  let current = readStorage();
  let dialog = null;
  let returnFocus = null;
  const read = () => ({ ...current });
  const apply = () => {
    document.documentElement.dataset.yoruTheme = current.theme;
    document.documentElement.dataset.yoruExperience = current.level;
    // Resolve the themed parent before a dialog is created in this same turn.
    // WebKit otherwise can give the new subtree the previous inherited tokens.
    if (document.body && typeof getComputedStyle === 'function')
      getComputedStyle(document.body).getPropertyValue('--yoru-surface');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content =
      ({ night: '#15191d', mist: '#f5f0e9', dawn: '#edf3f5', dusk: '#302c3c', sunset: '#fff0df' })[current.theme];
  };
  const choose = changes => {
    const next = core.normalize({ ...current, ...(changes || {}) });
    if (next.theme === current.theme && next.level === current.level) return read();
    current = next;
    try { localStorage.setItem(KEY, JSON.stringify(current)); } catch (_) { /* private mode */ }
    apply();
    window.dispatchEvent(new CustomEvent('yoru:experience-change', { detail: read() }));
    return read();
  };
  const close = () => {
    if (dialog?.open) dialog.close();
    returnFocus?.focus?.();
  };
  const ensureDialog = () => {
    if (dialog?.isConnected) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'yoru-experience-dialog';
    dialog.setAttribute('aria-labelledby', 'yoru-experience-title');
    dialog.innerHTML = [
      '<div class="yoru-exp-content">',
      '<header><div><h2 id="yoru-experience-title">外觀與操作</h2>',
      '</div>',
      '<button type="button" class="yoru-exp-close" data-exp-close aria-label="關閉">×</button></header>',
      '<fieldset><legend>畫面主題</legend>',
      '<div class="yoru-exp-options yoru-exp-themes">',
      '<label data-exp-theme="night"><input type="radio" name="yoru-theme" value="night"><span class="yoru-exp-swatch night"></span><strong>夜港</strong><small>沉靜夜讀</small></label>',
      '<label data-exp-theme="mist"><input type="radio" name="yoru-theme" value="mist"><span class="yoru-exp-swatch mist"></span><strong>月白</strong><small>柔暖紙頁</small></label>',
      '<label data-exp-theme="dawn"><input type="radio" name="yoru-theme" value="dawn"><span class="yoru-exp-swatch dawn"></span><strong>晨霧</strong><small>微藍曦光</small></label>',
      '<label data-exp-theme="dusk"><input type="radio" name="yoru-theme" value="dusk"><span class="yoru-exp-swatch dusk"></span><strong>暮霞</strong><small>灰紫暮色</small></label>',
      '<label data-exp-theme="sunset"><input type="radio" name="yoru-theme" value="sunset"><span class="yoru-exp-swatch sunset"></span><strong>夕燈</strong><small>杏橘餘暉</small></label>',
      '</div></fieldset>',
      '<fieldset><legend>常用工具</legend>',
      '<div class="yoru-exp-options yoru-exp-levels">',
      '<label><input type="radio" name="yoru-level" value="easy"><span><strong>輕鬆</strong><small>專心閱讀，其他工具收好</small></span></label>',
      '<label><input type="radio" name="yoru-level" value="standard"><span><strong>標準</strong><small>常用的世界與故事設定</small></span></label>',
      '<label><input type="radio" name="yoru-level" value="pro"><span><strong>專業</strong><small>展開所有工具</small></span></label>',
      '</div></fieldset>',
      '<footer><span>偏好只存在這台裝置，故事和金鑰不會上傳。</span>',
      '<button type="button" class="primary" data-exp-close>完成</button></footer>',
      '</div>'
    ].join('');
    dialog.addEventListener('change', event => {
      if (!event.target.matches('input[type="radio"]')) return;
      if (event.target.name === 'yoru-theme') choose({ theme: event.target.value });
      if (event.target.name === 'yoru-level') choose({ level: event.target.value });
    });
    dialog.querySelectorAll('[data-exp-close]').forEach(button => button.addEventListener('click', close));
    dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
    dialog.addEventListener('close', () => { returnFocus?.focus?.(); });
    document.body.append(dialog);
    return dialog;
  };
  const open = () => {
    returnFocus = document.activeElement;
    const node = ensureDialog();
    node.querySelector('input[name="yoru-theme"][value="' + current.theme + '"]').checked = true;
    node.querySelector('input[name="yoru-level"][value="' + current.level + '"]').checked = true;
    if (!node.open) node.showModal();
    node.querySelector('[data-exp-close]')?.focus();
  };
  const ensureEntry = () => document.getElementById('yoru-experience-open')?.addEventListener('click', open);
  window.addEventListener('storage', event => {
    if (event.key !== KEY) return;
    current = readStorage();
    apply();
    window.dispatchEvent(new CustomEvent('yoru:experience-change', { detail: read() }));
  });
  window.YoruExperience = Object.freeze({ get: read, choose, open });
  apply();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureEntry, { once: true });
  else ensureEntry();
})();

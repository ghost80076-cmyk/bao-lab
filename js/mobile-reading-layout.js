/* A reading-first mobile shell. Never clone or replace the underlying tool handlers. */
(() => {
  'use strict';
  if (window.BAOMobileReadingLayout || !window.App || !window.BAOChatToolNavigation) return;
  const root = document.getElementById('chat-view');
  const main = root?.querySelector('.chat-main');
  if (!root || !main) return;
  const nav = window.BAOChatToolNavigation;
  let scheduled = false;
  let previousFocus = null;
  let keyboardOpen = false;
  let focusScrollTop = null;
  let stableViewport = { width: 0, height: 0 };
  const isMobile = () => window.matchMedia('(max-width: 820px)').matches;
  const drawer = () => document.getElementById('bao-chat-tool-drawer');
  const supportUrl = () => document.querySelector('#chat-view .chat-layout > aside a[href*="ko-fi.com"]')?.href
    || document.querySelector('.topbar a[href*="ko-fi.com"]')?.href
    || 'https://ko-fi.com/roger2486';
  const mobileControlIds = ['bao-mobile-exit', 'bao-mobile-status', 'bao-mobile-memory', 'bao-mobile-support', 'bao-mobile-tools-tab', 'bao-mobile-panel-close', 'bao-mobile-composer-tools', 'bao-mobile-composer-inspire'];
  const clearMobileChrome = () => {
    mobileControlIds.forEach(id => document.getElementById(id)?.remove());
    const panel = drawer();
    if (panel?.dataset.baoMobileEnhanced === 'true') nav.closeDrawer();
    main.classList.remove('bao-mobile-panel-open');
    delete root.dataset.baoKeyboardOpen;
    ['--bao-mobile-header-bottom', '--bao-mobile-viewport-top', '--bao-mobile-viewport-left', '--bao-mobile-viewport-width', '--bao-mobile-viewport-height']
      .forEach(property => root.style.removeProperty(property));
  };

  const measure = () => {
    if (!isMobile()) return;
    const headerBottom = Math.max(0, Math.round(document.querySelector('.topbar')?.getBoundingClientRect().bottom || 64));
    root.style.setProperty('--bao-mobile-header-bottom', `${headerBottom}px`);

    const focused = document.activeElement;
    const editing = root.contains(focused) && focused?.matches?.('textarea,input,[contenteditable="true"]');
    const visual = window.visualViewport;
    const layoutWidth = Math.max(1, Math.round(window.innerWidth || document.documentElement.clientWidth || 1));
    const layoutHeight = Math.max(1, Math.round(window.innerHeight || document.documentElement.clientHeight || 1));
    const visualWidth = Math.max(1, Math.round(visual?.width || layoutWidth));
    const visualHeight = Math.max(1, Math.round(visual?.height || layoutHeight));
    const visualTop = Math.max(0, Math.round(visual?.offsetTop || 0));
    const visualLeft = Math.max(0, Math.round(visual?.offsetLeft || 0));

    // Keep a keyboard-free baseline. Some Android/Samsung browsers resize both
    // innerHeight and visualViewport, so comparing those two values alone misses
    // the keyboard entirely. A meaningful width change means orientation changed.
    const orientationChanged = stableViewport.width && Math.abs(layoutWidth - stableViewport.width) > 80;
    if (!editing || !stableViewport.height || orientationChanged) {
      stableViewport = {
        width: layoutWidth,
        height: Math.max(layoutHeight, visualHeight + visualTop)
      };
    }

    const lostHeight = stableViewport.height - Math.min(layoutHeight, visualHeight);
    const keyboardVisible = Boolean(editing && (
      lostHeight > 120
      || stableViewport.height - layoutHeight > 120
      || stableViewport.height - visualHeight > 120
      || visualTop > 40
    ));
    const wasKeyboardOpen = keyboardOpen;
    keyboardOpen = keyboardVisible;

    if (keyboardVisible) {
      // Follow the *visual* viewport, including its pan offset. Without offsetTop,
      // browsers that pan the page to reveal the focused textarea can leave the
      // composer near the top with a large dead area above the keyboard.
      root.style.setProperty('--bao-mobile-viewport-top', `${visualTop}px`);
      root.style.setProperty('--bao-mobile-viewport-left', `${visualLeft}px`);
      root.style.setProperty('--bao-mobile-viewport-width', `${visualWidth}px`);
      root.style.setProperty('--bao-mobile-viewport-height', `${visualHeight}px`);
      root.dataset.baoKeyboardOpen = 'true';
    } else {
      root.style.setProperty('--bao-mobile-viewport-top', '0px');
      root.style.setProperty('--bao-mobile-viewport-left', '0px');
      root.style.setProperty('--bao-mobile-viewport-width', '100%');
      root.style.setProperty('--bao-mobile-viewport-height', '100dvh');
      delete root.dataset.baoKeyboardOpen;
    }

    // Preserve the story reading position once when the keyboard first takes
    // over the viewport. Streaming scroll behavior is handled separately.
    if (keyboardVisible && !wasKeyboardOpen && focusScrollTop !== null) {
      const stream = document.getElementById('chat-stream');
      const target = focusScrollTop;
      focusScrollTop = null;
      window.requestAnimationFrame(() => {
        if (stream?.isConnected && keyboardOpen) stream.scrollTop = target;
      });
    }
  };

  const sourceButton = selector => document.querySelector(`#chat-view .chat-layout > aside ${selector}`);
  const clickOriginal = selector => {
    const source = sourceButton(selector);
    if (source) source.click();
    else window.alert('這項功能還在載入，請稍後再試。');
  };
  const makeAction = (host, text, run, attributes = {}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    Object.entries(attributes).forEach(([key, value]) => button.setAttribute(key, value));
    button.addEventListener('click', () => {
      nav.closeDrawer();
      run();
    });
    host.append(button);
    return button;
  };
  const openTools = () => {
    if (!isMobile() || !root.classList.contains('active')) return;
    if (drawer()) { nav.closeDrawer(); return; }
    previousFocus = document.activeElement;
    nav.openDrawer();
    enhanceDrawer();
  };
  const openStatus = () => {
    if (window.BAOChatExperience?.openStatus) BAOChatExperience.openStatus();
    else document.getElementById('bao-reading-status-toggle')?.click();
  };
  const closePanels = () => {
    main.classList.remove('bao-mobile-panel-open');
    document.querySelector('[data-bao-mobile-panel-toggle]')?.setAttribute('aria-expanded', 'false');
    document.getElementById('bao-mobile-memory')?.setAttribute('aria-expanded', 'false');
    root.dispatchEvent(new CustomEvent('bao:mobile-stage-visibility', { detail:{ open:false } }));
    schedule();
  };
  const openMemory = () => {
    const activePanel = document.querySelector('#chat-view .ui-tab.active')?.dataset.panel || '';
    if (main.classList.contains('bao-mobile-panel-open') && activePanel === 'memory') {
      closePanels();
      return;
    }
    main.classList.add('bao-mobile-panel-open');
    root.dispatchEvent(new CustomEvent('bao:mobile-stage-visibility', { detail:{ open:true } }));
    const tab = document.querySelector('#chat-view .ui-tab[data-panel="memory"]');
    if (tab) tab.click();
    else App.renderUIPanel?.('memory');
    document.querySelector('[data-bao-mobile-panel-toggle]')?.setAttribute('aria-expanded', 'true');
    document.getElementById('bao-mobile-memory')?.setAttribute('aria-expanded', 'true');
    schedule();
  };
  const togglePanels = () => {
    if (main.classList.contains('bao-mobile-panel-open')) {
      closePanels();
      return;
    }
    main.classList.add('bao-mobile-panel-open');
    root.dispatchEvent(new CustomEvent('bao:mobile-stage-visibility', { detail:{ open:true } }));
    const panelButton = document.querySelector('[data-bao-mobile-panel-toggle]');
    if (panelButton) panelButton.setAttribute('aria-expanded', 'true');
    const panel = document.querySelector('#chat-view .ui-tab.active')?.dataset.panel || 'npc';
    App.renderUIPanel?.(panel);
    schedule();
  };
  const toTop = () => {
    if (window.BAOStoryIntegrity?.scrollToStart) BAOStoryIntegrity.scrollToStart();
    else {
      const stream = document.getElementById('chat-stream');
      stream?.scrollTo?.({ top: 0, behavior: 'smooth' });
    }
  };
  const removeDuplicateHeaderActions = () => {
    ['bao-mobile-status', 'bao-mobile-memory', 'bao-mobile-support', 'bao-mobile-tools-tab']
      .forEach(id => document.getElementById(id)?.remove());
  };

  const ensureExit = () => {
    const header = main.querySelector('.chat-topline');
    if (!header) return;
    let button = header.querySelector('#bao-mobile-exit');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'bao-mobile-exit';
      button.className = 'bao-mobile-header-action';
      button.textContent = '←';
      button.setAttribute('aria-label', '離開故事');
      button.addEventListener('click', () => {
        if (!window.confirm('離開前會自動儲存目前進度。確定離開故事嗎？')) return;
        App.exitChat?.();
      });
      header.prepend(button);
    }
  };
  const ensureStatus = () => {
    const header = main.querySelector('.chat-topline');
    if (!header) return;
    let button = header.querySelector('#bao-mobile-status');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'bao-mobile-status';
      button.className = 'bao-mobile-header-action bao-mobile-status-action';
      button.textContent = '世界';
      button.setAttribute('aria-label', '查看世界狀態');
      button.title = '目前故事已確認的時間、地點、人物與世界狀態';
      button.addEventListener('click', openStatus);
      header.append(button);
    }
  };
  const ensureMemory = () => {
    const header = main.querySelector('.chat-topline');
    if (!header) return;
    let button = header.querySelector('#bao-mobile-memory');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'bao-mobile-memory';
      button.className = 'bao-mobile-header-action bao-mobile-memory-action';
      button.textContent = '記憶';
      button.setAttribute('aria-label', '查看或收起故事記憶');
      button.setAttribute('aria-controls', 'game-ui');
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', openMemory);
      header.append(button);
    }
  };
  const ensurePanelClose = () => {
    const tabs = main.querySelector('#game-ui .ui-tabs');
    if (!tabs) return;
    let button = tabs.querySelector('#bao-mobile-panel-close');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'bao-mobile-panel-close';
      button.className = 'ui-tab bao-mobile-panel-close';
      button.textContent = '×';
      button.setAttribute('aria-label', '收起人物、狀態、事件與記憶面板');
      button.setAttribute('title', '收起資訊面板');
      button.addEventListener('click', closePanels);
      tabs.append(button);
    }
  };
  const ensureSupport = () => {
    const header = main.querySelector('.chat-topline');
    if (!header) return;
    let link = header.querySelector('#bao-mobile-support');
    if (!link) {
      link = document.createElement('a');
      link.id = 'bao-mobile-support';
      link.className = 'bao-mobile-header-action bao-mobile-support-action';
      link.href = supportUrl();
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.innerHTML = '<img class="bao-mobile-bun-icon" src="assets/bao-bun.svg" width="26" height="26" alt="">';
      link.title = '投餵肉包';
      link.setAttribute('aria-label', '投餵肉包');
      header.append(link);
    }
  };
  const enhanceDrawer = () => {
    const panel = drawer();
    if (!panel || panel.dataset.baoMobileEnhanced === 'true') return;
    panel.dataset.baoMobileEnhanced = 'true';
    const body = panel.querySelector('.bao-chat-tool-dialog-body');
    if (!body) return;
    // The generic drawer duplicates story/info shortcuts on mobile. The mobile
    // quick hub owns those routes here; the full categorized tool groups remain.
    body.querySelector('.yoru-tool-actions')?.remove();
    const quick = document.createElement('nav');
    quick.className = 'bao-mobile-quick';
    quick.setAttribute('aria-label', '手機常用功能');
    // Keep the native input and existing image validation/consent pipeline.
    // Dispatch the original button within this user gesture (no auto-send).
    const imagePicker = document.getElementById('story-image-pick');
    if (imagePicker) makeAction(quick, '上傳圖片', () => {
      document.getElementById('story-image-pick')?.click();
    }, { 'data-tool-route': 'story-image', 'data-search-keywords': '圖片 照片 附件 Vision' });
    makeAction(quick, '舞臺資訊', () => {
      if (window.BAOStorySurface?.openStatus) BAOStorySurface.openStatus();
      else togglePanels();
    }, { 'data-bao-mobile-panel-toggle': '', 'aria-expanded': String(main.classList.contains('bao-mobile-panel-open')) });
    // Normal phone dictation belongs to the OS keyboard; advanced STT remains in 語音工具.
    makeAction(quick, '🧠 記憶', openMemory);
    makeAction(quick, '模型連線／切換', () => {
      if (window.BAOChatAPISettings?.open) BAOChatAPISettings.open();
      else clickOriginal('#bao-chat-api-aside');
    });
    if (window.BAOStoryQuickCommands?.open) makeAction(quick, '⌁ 快捷指令', () => window.BAOStoryQuickCommands.open(), {
      'data-tool-route': 'quick-commands', 'data-search-keywords': '劇情引導 演繹校正 人設校正 角色校正 關係校正 意外事件 配角 人物矛盾 自主生活 減少重複 個人指令庫'
    });
    if (window.BAONarrativeSettings?.open) makeAction(quick, '✦ 敘事設定', () => window.BAONarrativeSettings.open(), {
      'data-tool-route': 'narrative', 'data-search-keywords': '今晚的故事 文風 風格 字數 篇幅 節奏 描寫 對話 旁白 玩家主控'
    });
    const more = document.createElement('details');
    more.className = 'bao-mobile-more';
    more.open = window.YoruExperience?.get?.().level === 'pro';
    const summary = document.createElement('summary');
    summary.textContent = '更多快捷操作';
    summary.setAttribute('aria-label', '展開更多快捷操作');
    more.append(summary);
    const advanced = document.createElement('div');
    advanced.className = 'bao-mobile-extra-actions';
    more.append(advanced);
    makeAction(advanced, '◔ 上下文狀態', () => {
      if (window.BAOContextHealth?.open) BAOContextHealth.open();
      else window.alert('上下文狀態仍在載入，請稍後再試。');
    });

    makeAction(advanced, '◈ 世界狀態', openStatus);
    makeAction(advanced, '快速儲存', () => App.saveStory?.(true));
    makeAction(advanced, '✦ 聊天外觀', () => clickOriginal('[data-bao-open="appearance"]'), { 'data-bao-open': 'appearance' });

    const support = document.createElement('a');
    support.className = 'bao-mobile-support-link';
    support.href = supportUrl();
    support.target = '_blank';
    support.rel = 'noopener noreferrer';
    support.innerHTML = '<img class="bao-mobile-bun-icon" src="assets/bao-bun.svg" width="26" height="26" alt=""><span>投餵肉包</span>';
    support.addEventListener('click', () => nav.closeDrawer());
    advanced.append(support);
    quick.append(more);
    const goTop = makeAction(quick, '↑ 置頂', toTop);
    goTop.classList.add('bao-mobile-go-top');
    // Mobile shortcuts and grouped proxy actions share original handlers, but
    // should only appear once in the same tool drawer.
    const canonicalToolLabel = text => String(text || '').trim().replace(/\s*·\s*常用$/u, '').trim();
    const quickNames = new Set([...quick.querySelectorAll('button')].map(button => canonicalToolLabel(button.textContent)));
    const quickRoutes = new Set([...quick.querySelectorAll('[data-tool-route]')].map(button => button.dataset.toolRoute));
    body.querySelectorAll('.bao-chat-tool-proxy').forEach(button => {
      if ((button.dataset.toolRoute && quickRoutes.has(button.dataset.toolRoute))
          || quickNames.has(canonicalToolLabel(button.textContent))) button.remove();
    });
    const connection = document.createElement('small');
    connection.setAttribute('aria-live', 'polite');
    const apiStatus = document.querySelector('#bao-chat-api-toolbar [data-bao-api-status]');
    connection.textContent = apiStatus?.textContent?.trim() || (App.config?.demoMode ? '本機預覽' : '可從這裡設定 API 與模型');
    quick.append(connection);
    body.prepend(quick);
    panel.dispatchEvent(new CustomEvent('bao:control-content-ready'));
  };

  const composerInputMaxHeight = () => {
    const visualHeight = Math.max(320, Math.round(window.visualViewport?.height || window.innerHeight || 640));
    return Math.max(104, Math.min(168, Math.round(visualHeight * 0.26)));
  };

  const fitComposerInput = () => {
    const input = document.getElementById('user-input');
    if (!input) return;
    if (!isMobile()) {
      input.style.removeProperty('height');
      input.style.removeProperty('overflow-y');
      delete input.dataset.baoComposerExpanded;
      delete input.dataset.baoComposerHeight;
      delete input.dataset.baoComposerBaseHeight;
      return;
    }
    // Reset first so scrollHeight reflects the full content rather than the
    // previous constrained box. Then grow only until the mobile reading area
    // would start losing too much vertical space.
    const previousHeight = Number(input.dataset.baoComposerHeight || 0);
    input.style.height = 'auto';
    const minHeight = 52;
    const maxHeight = composerInputMaxHeight();
    const fullHeight = Math.ceil(input.scrollHeight || minHeight);
    const wanted = Math.max(minHeight, Math.min(maxHeight, fullHeight));
    input.style.height = wanted + 'px';
    input.style.setProperty('overflow-y', fullHeight > maxHeight + 1 ? 'auto' : 'hidden', 'important');
    if (!String(input.value || '')) input.dataset.baoComposerBaseHeight = String(wanted);
    const baseHeight = Number(input.dataset.baoComposerBaseHeight || wanted);
    input.dataset.baoComposerExpanded = wanted > baseHeight + 4 ? 'true' : 'false';
    input.dataset.baoComposerHeight = String(wanted);
    if (previousHeight && previousHeight !== wanted) schedule();
  };

  const bindComposerInput = input => {
    if (!input || input.dataset.baoComposerAutogrow === 'true') return;
    input.dataset.baoComposerAutogrow = 'true';
    input.addEventListener('focus', () => {
      // On phones, focusing the composer changes the primary task back to Story.
      // Collapse Stage before the keyboard/input can compete for the same viewport.
      if (main.classList.contains('bao-mobile-panel-open')) closePanels();
    });
    input.addEventListener('input', fitComposerInput);
    input.addEventListener('change', fitComposerInput);
    input.addEventListener('paste', () => window.requestAnimationFrame(fitComposerInput));
    input.addEventListener('cut', () => window.requestAnimationFrame(fitComposerInput));
  };

  const ensureComposerTools = () => {
    const composer = main.querySelector('.composer');
    const input = document.getElementById('user-input');
    const send = composer?.querySelector('[data-send-message],button.primary');
    if (!composer || !input || !send) return;

    bindComposerInput(input);
    fitComposerInput();

    let tools = composer.querySelector('#bao-mobile-composer-tools');
    if (!tools) {
      tools = document.createElement('button');
      tools.type = 'button';
      tools.id = 'bao-mobile-composer-tools';
      tools.className = 'bao-mobile-composer-action';
      tools.textContent = '＋';
      tools.setAttribute('aria-label', '開啟控制中心');
      tools.title = '控制中心';
      tools.addEventListener('click', openTools);
      composer.insertBefore(tools, input);
    }
    tools.toggleAttribute('data-image-shortcut-ready', Boolean(document.getElementById('story-image-pick')));

    let inspire = composer.querySelector('#bao-mobile-composer-inspire');
    if (!inspire) {
      inspire = document.createElement('button');
      inspire.type = 'button';
      inspire.id = 'bao-mobile-composer-inspire';
      inspire.className = 'bao-mobile-composer-action bao-mobile-composer-inspire';
      inspire.textContent = '✦';
      inspire.setAttribute('aria-label', 'AI 行動靈感');
      inspire.addEventListener('click', async () => {
        if (App.__requestPending) {
          window.BAOFeedback?.notify?.('目前正在生成回覆，完成後再取得行動靈感。', 'error');
          return;
        }
        if (!window.BAOStoryReader?.inspireLatest) {
          window.BAOFeedback?.notify?.('行動靈感仍在載入，請稍後再試。', 'error');
          return;
        }
        await window.BAOStoryReader.inspireLatest(inspire);
      });
      send.before(inspire);
    }
    const available = window.BAOStoryReader?.aiToolsAvailable?.() ?? true;
    inspire.disabled = !available;
    inspire.title = available
      ? '依目前故事提供 4 個下一步靈感，不會自動送出'
      : (window.BAOStoryReader?.aiToolsUnavailableMessage?.() || '連接 AI 後即可使用');

    if (send.dataset.baoComposerAutogrowBound !== 'true') {
      send.dataset.baoComposerAutogrowBound = 'true';
      send.addEventListener('click', () => {
        // Sending returns the phone to the story surface. Keeping the compact
        // info panel open can overlap the newly rendered assistant tools.
        if (main.classList.contains('bao-mobile-panel-open')) closePanels();
        window.setTimeout(fitComposerInput, 0);
        window.setTimeout(fitComposerInput, 120);
      });
    }
  };

  const ensureTab = () => {
    let button = document.getElementById('bao-mobile-tools-tab');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'bao-mobile-tools-tab';
      button.className = 'bao-mobile-header-action bao-mobile-tools-action';
      button.setAttribute('aria-label', '開啟或關閉故事功能表');
      button.setAttribute('aria-controls', 'bao-chat-tool-drawer');
      button.setAttribute('aria-expanded', 'false');
      button.innerHTML = '<span aria-hidden="true">•••</span>';
      button.addEventListener('click', openTools);
    }
    const host = main.querySelector('.chat-topline');
    if (host && button.parentElement !== host) host.append(button);
  };
  // Keep original action buttons and handlers. In reading mode, lighter
  // experience levels disclose specialist reply tools; Studio/pro stay flat.
  const syncMessageActions = () => {
    const stream = main.querySelector('.chat-stream');
    if (!stream) return;
    const level = window.YoruExperience?.get?.().level || 'easy';
    const professional = level === 'pro';
    const compact = root.classList.contains('active') &&
      (isMobile() || (!professional && root.dataset.baoSurface === 'play'));
    stream.querySelectorAll('.story-message-tools').forEach(toolbar => {
      let more = toolbar.querySelector(':scope > details.bao-message-more');
      if (!compact) {
        if (!more) return;
        const buttons = [...toolbar.querySelectorAll('button')];
        buttons.sort((a, b) => Number(a.dataset.baoMessageActionOrder || 999) -
                               Number(b.dataset.baoMessageActionOrder || 999));
        buttons.forEach(button => toolbar.append(button));
        more.remove();
        return;
      }
      const buttons = [...toolbar.querySelectorAll('button')];
      if (!more && buttons.length < 3) return;
      if (!more) {
        buttons.forEach((button, i) => {
          button.dataset.baoMessageActionOrder = String(i + 1);
        });
        more = document.createElement('details');
        more.className = 'bao-message-more';
        const summary = document.createElement('summary');
        summary.textContent = '更多';
        summary.setAttribute('aria-label', '更多回覆操作');
        const items = document.createElement('div');
        items.className = 'bao-message-more-actions';
        more.append(summary, items);
        more.open = professional;
        toolbar.append(more);
      }
      const items = more.querySelector('.bao-message-more-actions');
      if (!items) return;
      buttons.forEach(button => {
        // Reading-first: only usable tools receive one-tap placement.
        // Easy desktop keeps copy/regenerate; standard adds edit. Mobile
        // retains its familiar three actions. Studio/pro restores all.
        const editAllowed = isMobile() || level === 'standard';
        const primary = button.matches('[data-copy]') ||
          (!button.disabled && (button.matches('[data-regenerate]') ||
            (editAllowed && button.matches('[data-edit]'))));
        if (primary && button.parentElement !== toolbar) toolbar.insertBefore(button, more);
        if (!primary && button.parentElement !== items) items.append(button);
      });
      more.hidden = items.children.length === 0;
    });
  };

  // Desktop and mobile share the existing searchable tool drawer and original
  // attachment/dictation handlers. No duplicate media, service or story state.
  const clearDesktopChrome = () => {
    ['bao-desktop-composer-tools','bao-desktop-composer-inspire'].forEach(id => document.getElementById(id)?.remove());
    if (drawer()?.dataset.baoDesktopComposerEnhanced === 'true') nav.closeDrawer();
  };
  const openDesktopTools = () => {
    if (isMobile() || !root.classList.contains('active') || App.__requestPending) return;
    if (drawer()) { nav.closeDrawer(); return; }
    nav.openDrawer();
    const panel = drawer();
    const body = panel?.querySelector('.bao-chat-tool-dialog-body');
    if (!body) return;
    panel.dataset.baoDesktopComposerEnhanced = 'true';
    const quick = document.createElement('nav');
    quick.className = 'bao-mobile-quick bao-desktop-quick';
    quick.setAttribute('aria-label', '對話快捷操作');
    if (document.getElementById('story-image-pick')) makeAction(quick, '上傳圖片', () => {
      document.getElementById('story-image-pick')?.click();
    }, { 'data-tool-route': 'story-image', 'data-search-keywords': '圖片 照片 附件 Vision' });
    if (document.getElementById('yoru-voice-mic')) makeAction(quick, '語音輸入', () => {
      document.getElementById('yoru-voice-mic')?.click();
    }, { 'data-tool-route': 'story-dictation', 'data-search-keywords': '語音 麥克風 聽寫 STT' });
    if (quick.childElementCount) body.prepend(quick);
    panel.dispatchEvent(new CustomEvent('bao:control-content-ready'));
  };
  const ensureDesktopComposerTools = () => {
    const composer = main.querySelector('.composer');
    const input = document.getElementById('user-input');
    const send = composer?.querySelector('[data-send-message],button.primary');
    if (!composer || !input || !send) return;
    let plus = composer.querySelector('#bao-desktop-composer-tools');
    if (!plus) {
      plus = document.createElement('button');
      plus.type = 'button'; plus.id = 'bao-desktop-composer-tools';
      plus.className = 'secondary'; plus.textContent = '＋';
      plus.setAttribute('aria-label', '開啟對話快捷操作'); plus.title = '對話快捷操作';
      plus.addEventListener('click', openDesktopTools); input.before(plus);
    }
    let inspire = composer.querySelector('#bao-desktop-composer-inspire');
    if (!inspire) {
      inspire = document.createElement('button'); inspire.type = 'button';
      inspire.id = 'bao-desktop-composer-inspire'; inspire.className = 'secondary';
      inspire.textContent = '✦'; inspire.setAttribute('aria-label', 'AI 行動靈感');
      inspire.addEventListener('click', () => {
        if (!App.__requestPending) window.BAOStoryReader?.inspireLatest?.(inspire);
      });
      send.before(inspire);
    }
    const available = window.BAOStoryReader?.aiToolsAvailable?.() ?? false;
    inspire.disabled = !available;
    inspire.title = available ? '依目前故事提供下一步靈感，不會自動送出' : '連接 AI 後即可使用';
  };
  const sync = () => {
    if (!root.classList.contains('active')) {
      clearDesktopChrome(); clearMobileChrome(); syncMessageActions(); return;
    }
    if (!isMobile()) {
      syncMessageActions(); clearMobileChrome(); ensureDesktopComposerTools(); return;
    }
    clearDesktopChrome();
    removeDuplicateHeaderActions();
    ensureExit();
    ensurePanelClose();
    ensureComposerTools();
    syncMessageActions();
    measure();
    enhanceDrawer();
    const tab = document.getElementById('bao-mobile-tools-tab');
    if (tab) {
      const open = Boolean(drawer());
      tab.setAttribute('aria-expanded', String(open));
      if (!open && previousFocus === tab) previousFocus = null;
    }
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => { scheduled = false; sync(); });
  };

  const previousRender = App.renderChatShell.bind(App);
  App.renderChatShell = function(...args) {
    const result = previousRender(...args);
    schedule();
    return result;
  };
  const observer = new MutationObserver(mutations => {
    if (mutations.some(m => [...m.addedNodes, ...m.removedNodes].some(node =>
      node.nodeType === 1 && (
        node.id === 'bao-chat-tool-drawer' || node.id === 'bao-mobile-tools-tab' ||
        node.id === 'story-image-pick' || node.id === 'yoru-voice-mic' ||
        node.matches?.('.story-message-tools,.story-message-tools button') ||
        node.querySelector?.('.story-message-tools')
      )))) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ['class', 'data-bao-surface'] });
  window.addEventListener('yoru:experience-change', () => {
    const pro = window.YoruExperience?.get?.().level === 'pro';
    main.querySelectorAll('.story-message-tools > details.bao-message-more').forEach(detail => { detail.open = pro; });
    schedule();
  });
  window.addEventListener('resize', () => { fitComposerInput(); schedule(); }, { passive: true });
  window.visualViewport?.addEventListener('resize', () => { fitComposerInput(); schedule(); }, { passive: true });
  window.visualViewport?.addEventListener('scroll', schedule, { passive: true });
  root.addEventListener('focusin', event => {
    if (event.target?.matches?.('textarea,input,[contenteditable="true"]')) {
      focusScrollTop = document.getElementById('chat-stream')?.scrollTop ?? null;
    }
    schedule();
  });
  root.addEventListener('focusout', () => {
    focusScrollTop = null;
    schedule();
  });
  window.BAOMobileReadingLayout = { version: 24, sync, syncMessageActions, openTools, enhanceDrawer, togglePanels, openMemory, closePanels, ensureComposerTools, fitComposerInput };
  // The stylesheet is render-blocking in index.html for the initial story
  // frame. Move that same link to the END of the cascade once deferred
  // enhancements are mounted: this restores its original precedence over
  // later Player/reading styles without creating a second request or link.
  // Legacy entry pages without the preload still receive the fallback link.
  let style = document.querySelector('link[href^="css/mobile-reading-layout.css"]');
  if (!style) {
    style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = 'css/mobile-reading-layout.css?v=28';
  }
  if (document.head.lastElementChild !== style) document.head.append(style);
  sync();
})();
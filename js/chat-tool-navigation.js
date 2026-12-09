/* Group existing chat controls without replacing their event handlers. */
(() => {
  'use strict';
  if (window.BAOChatToolNavigation || !window.App) return;

  const aside = () => document.querySelector('#chat-view .chat-layout > aside');
  const expanded = new Map();
  const nativeExpanded = new Map();
  // Group tools by what the player wants to do, not by underlying modules.
  const groupDefinitions = [
    ['world', '人物與世界'],
    ['story', '故事存檔與備份'],
    ['settings', 'AI、記憶與指令'],
    ['scene', '畫面與操作'],
    ['other', '其他與支援']
  ];
  const defaultExpanded = () => window.YoruExperienceCore?.expandedGroups(
    window.YoruExperience?.get?.().level || 'easy'
  ) || ['story'];
  let scheduled = false;
  let watcher = null;
  let watchedAside = null;
  let drawerFocus = null;
  let selectDrawerView = null;
  const backgroundInert = new Map();

  const addStyle = () => {
    if (document.querySelector('link[href^="css/chat-tool-navigation.css"]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'css/chat-tool-navigation.css?v=9';
    document.head.append(link);
  };
  const groupBody = (root, id) => root.querySelector(`[data-chat-tool-body="${id}"]`);
  const ensureGroup = (root, id, title) => {
    let detail = root.querySelector(`[data-chat-tool-group="${id}"]`);
    if (detail) return detail;
    detail = document.createElement('details');
    detail.dataset.chatToolGroup = id;
    detail.open = expanded.has(id) ? expanded.get(id) : defaultExpanded().includes(id);
    const summary = document.createElement('summary');
    summary.textContent = title;
    const body = document.createElement('div');
    body.dataset.chatToolBody = id;
    detail.append(summary, body);
    detail.addEventListener('toggle', () => expanded.set(id, detail.open));
    root.append(detail);
    return detail;
  };
  const move = (node, target) => {
    if (node && target && node.parentElement !== target) target.append(node);
  };

  const compactBoard = root => {
    (root?.matches?.('.bao-native-status-board')
      ? root.querySelectorAll(':scope > .bao-native-status-section:not([data-chat-section-ready])')
      : root?.querySelectorAll('.bao-native-status-board > .bao-native-status-section:not([data-chat-section-ready])') || []).forEach(section => {
      const heading = section.querySelector(':scope > h4');
      if (!heading) return;
      const title = heading.textContent.trim();
      const count = section.querySelectorAll('.bao-native-status-person').length;
      const key = title.replace(/^\S+\s*/, '');
      const detail = document.createElement('details');
      detail.className = 'bao-chat-status-detail';
      detail.open = nativeExpanded.has(key) ? nativeExpanded.get(key) : title.includes('玩家資料');
      const summary = document.createElement('summary');
      summary.textContent = title + (count && !title.includes('玩家資料') ? ` · ${count}` : '');
      const content = document.createElement('div');
      content.className = 'bao-chat-status-detail-body';
      heading.remove();
      while (section.firstChild) content.append(section.firstChild);
      detail.append(summary, content);
      detail.addEventListener('toggle', () => nativeExpanded.set(key, detail.open));
      section.append(detail);
      section.dataset.chatSectionReady = 'true';
    });
  };

  const openStatusManager = () => {
    if (!window.GameState?.current) { window.alert('請先開始或讀取故事。'); return; }
    if (window.BAOCharacterStatusUI?.openSettings) {
      window.BAOCharacterStatusUI.openSettings();
      return;
    }
    const original = aside()?.querySelector('[data-open-status-manager]');
    if (original) original.click();
    else window.alert('狀態欄管理仍在載入，請稍後再試。');
  };

  const ensureShortcuts = () => {
    const main = document.querySelector('#chat-view .chat-main');
    if (!main) return;
    let bar = main.querySelector('#bao-chat-tool-shortcuts');
    // Story Surface owns Story / Stage / Control Center once its semantic
    // navigation exists. Keep this older strip only as a mixed-cache fallback.
    if (main.querySelector('#bao-surface-controls')) {
      bar?.remove();
      return;
    }
    if (bar) return;
    bar = document.createElement('nav');
    bar.id = 'bao-chat-tool-shortcuts';
    bar.setAttribute('aria-label', '常用故事工具');
    const status = document.createElement('button');
    status.type = 'button';
    status.className = 'secondary';
    status.textContent = '舞臺';
    status.addEventListener('click', () => {
      if (window.BAOStorySurface?.openStatus) window.BAOStorySurface.openStatus();
      else openStatusManager();
    });
    const menu = document.createElement('button');
    menu.type = 'button';
    menu.className = 'secondary';
    menu.textContent = '控制中心';
    menu.addEventListener('click', () => {
      if (window.BAOStoryControlCenter?.open) window.BAOStoryControlCenter.open();
      else openDrawer({ overview:true });
    });
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'secondary';
    save.textContent = '快速儲存';
    save.addEventListener('click', () => App.saveStory?.(true));
    bar.append(save, status, menu);
    main.querySelector('.chat-topline')?.insertAdjacentElement('afterend', bar);
  };

  const sync = () => {
    const sidebar = aside();
    if (!sidebar) return;
    addStyle();
    ensureShortcuts();
    let quick = sidebar.querySelector('#bao-chat-quick-actions');
    let groups = sidebar.querySelector('#bao-chat-tool-groups');
    if (!quick) {
      quick = document.createElement('div');
      quick.id = 'bao-chat-quick-actions';
      // Keep only truly frequent story actions here. Status configuration
      // remains in the categorized Control Center instead of being duplicated.
      (sidebar.querySelector('.chat-meta') || sidebar.querySelector('#chat-character-card'))?.insertAdjacentElement('afterend', quick);
      if (!quick.isConnected) sidebar.prepend(quick);
    }
    quick.querySelectorAll('.bao-chat-status-launch').forEach(node => node.remove());
    if (!groups) {
      groups = document.createElement('div');
      groups.id = 'bao-chat-tool-groups';
      quick.insertAdjacentElement('afterend', groups);
    }
    groupDefinitions.forEach(([id, label]) => ensureGroup(groups, id, label));
    const targets = Object.fromEntries(groupDefinitions.map(([id]) => [id, groupBody(groups, id)]));
    let save = sidebar.querySelector('#bao-manual-save-entry') ||
      sidebar.querySelector('button[onclick*="App.saveStory"]') ||
      [...sidebar.querySelectorAll('button')].find(button => button.textContent.trim() === '快速儲存');
    // Manual save remains available, but belongs with story management rather
    // than the always-visible Play shortcuts. Per-turn autosave is unchanged.
    // Normalize it to one stable task entry so later enhancements cannot make
    // Control Center access depend on where the original inline button moved.
    if (!save) {
      save = document.createElement('button');
      save.type = 'button';
      save.className = 'secondary';
      save.textContent = '快速儲存';
      save.addEventListener('click', () => App.saveStory?.(true));
    }
    save.id = 'bao-manual-save-entry';
    move(save, targets.story);
    move(sidebar.querySelector('#bao-scene-controls'), targets.scene);
    move(sidebar.querySelector('#avatar-chat-controls'), targets.scene);
    move(sidebar.querySelector('[data-open-status-manager]'), targets.world);
    move(sidebar.querySelector('[data-open-world-manager]'), targets.world);
    // Worldbooks contain story lore, not support links: keep their existing
    // button and click handler together with the other world tools.
    move(sidebar.querySelector('[data-open-worldbook-library]'), targets.world);
    // Player-authored supplements use the existing worldbook owner, not memory notes.
    let supplement = sidebar.querySelector('#bao-story-supplements-entry');
    if (!supplement) {
      supplement = document.createElement('button');
      supplement.type = 'button';
      supplement.id = 'bao-story-supplements-entry';
      supplement.className = 'secondary';
      supplement.textContent = '故事補充（Mod）';
      supplement.addEventListener('click', () => {
        if (!window.GameState?.current) return;
        if (window.YoruWorldbookLibrary?.openSupplements) window.YoruWorldbookLibrary.openSupplements();
        else window.alert('故事補充仍在載入，請稍後再試。');
      });
    }
    move(supplement, targets.world);
    // Persona manager injects its entry next to save slots; classify the same
    // live button as a people tool without replacing its click handler.
    move(sidebar.querySelector('#bao-actor-entry'), targets.world);
    for (const selector of ['#save-slot-button', '#story-branch-button', '#list-slots-button', '#import-save-button', '#slot-list', '#export-story-button', '#export-transcript-button', '[data-bao-open="story-tools"]', '[data-open-story-backup]']) {
      move(sidebar.querySelector(selector), targets.story);
    }
    move(sidebar.querySelector('#bao-chat-api-aside'), targets.settings);
    move(sidebar.querySelector('#bao-player-settings'), targets.settings);
    // Break the mixed settings row into task-based navigation. Reparenting
    // retains original buttons, preferences and save handlers.
    move(sidebar.querySelector('[data-bao-open="memory"]'), targets.settings);
    move(sidebar.querySelector('[data-bao-open="appearance"]'), targets.scene);
    // An explicit entry opens the existing narrative editor at instructions.
    // No second instruction store or competing Prompt pipeline is created.
    if (!sidebar.querySelector('#bao-long-instructions-entry')) {
      const button = document.createElement('button');
      button.id = 'bao-long-instructions-entry';
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = '長期指令';
      button.addEventListener('click', () => {
        if (window.BAONarrativeSettings?.openInstructions) window.BAONarrativeSettings.openInstructions();
        else window.alert('長期指令仍在載入，請稍後再試。');
      });
      targets.settings.append(button);
    }
    move(sidebar.querySelector('.text-button[onclick*="exitChat"]'), targets.other);
    move(sidebar.querySelector('a[href*="ko-fi.com"]'), targets.other);
    [...sidebar.children].filter(node => node.matches('button, a')).forEach(node => move(node, targets.other));
    // Do not leave an empty quick-actions spacer after its last persistent
    // action has been demoted into the task-based Control Center.
    quick.hidden = quick.children.length === 0;
    compactBoard(sidebar);
    compactBoard(document.getElementById('ui-panel'));
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; sync(); });
  };
  const watchSidebar = () => {
    const sidebar = aside();
    if (!sidebar || sidebar === watchedAside) return;
    watcher?.disconnect();
    watchedAside = sidebar;
    watcher = new MutationObserver(schedule);
    watcher.observe(sidebar, { childList: true, subtree: true });
  };

  const notifyControlCenter = open => {
    document.getElementById('chat-view')?.dispatchEvent(new CustomEvent(
      'bao:control-center-visibility',
      { detail:{ open:Boolean(open) } }
    ));
  };
  const closeDrawer = () => {
    const backdrop = document.getElementById('bao-chat-tool-drawer');
    if (!backdrop) return;
    const slots = backdrop.querySelector('#slot-list');
    if (slots) move(slots, aside()?.querySelector('[data-chat-tool-body="story"]'));
    backdrop.remove();
    selectDrawerView = null;
    document.removeEventListener('keydown', drawerKeys);
    backgroundInert.forEach((wasInert, node) => { node.inert = wasInert; });
    backgroundInert.clear();
    if (backdrop.dataset.baoDesktopComposerEnhanced !== 'true') notifyControlCenter(false);
    const target = drawerFocus;
    drawerFocus = null;
    if (target?.isConnected && !target.closest('[inert]')) target.focus({ preventScroll:true });
  };
  const drawerKeys = event => {
    const dialog = document.querySelector('#bao-chat-tool-drawer [role="dialog"]');
    if (!dialog) return;
    // A help dialog may open above Control without replacing it. Its own
    // keyboard events must not close or redirect focus to the parent dialog.
    const sourceDialog = event.target?.closest?.('[role="dialog"]');
    if (sourceDialog && sourceDialog !== dialog && !dialog.contains(sourceDialog)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (event.key !== 'Tab') return;
    // Recompute after disclosure, search and mobile enhancement; hidden and
    // collapsed controls must never become keyboard destinations.
    const items = [...dialog.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex]')]
      .filter(node => {
        if (node.disabled || node.tabIndex < 0 || node.closest('[inert], [hidden]') ||
            !node.getClientRects().length || getComputedStyle(node).visibility !== 'visible') return false;
        // Chromium can expose layout rectangles for content inside closed details.
        // Only its first summary remains a keyboard destination.
        for (let parent = node.parentElement; parent && parent !== dialog; parent = parent.parentElement) {
          if (parent.tagName === 'DETAILS' && !parent.open &&
              !parent.querySelector(':scope > summary')?.contains(node)) return false;
        }
        return true;
      });
    const first = items[0], last = items[items.length - 1];
    if (!first) { event.preventDefault(); return; }
    if (!dialog.contains(document.activeElement) ||
        (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  // A child explicitly claims its originating drawer while opening. Actions
  // that do not open a managed child (save, export, exit) never replay.
  let pendingParent = null;
  const claimParent = () => {
    const callback = pendingParent;
    pendingParent = null;
    return callback;
  };
  const launchChild = run => {
    const backdrop = document.getElementById('bao-chat-tool-drawer');
    if (!backdrop || backdrop.dataset.baoDesktopComposerEnhanced === 'true') {
      closeDrawer();
      return run();
    }
    const dialog = backdrop.querySelector('[role="dialog"]');
    const body = backdrop.querySelector('.bao-chat-tool-dialog-body');
    const search = backdrop.querySelector('#bao-tool-search');
    const focused = document.activeElement;
    const focusText = focused?.closest('button')?.textContent.trim();
    const snapshot = {
      overview: dialog?.dataset.controlView === 'overview',
      query: search?.value || '',
      mobile: backdrop.dataset.baoMobileEnhanced === 'true',
      mobileMore: body?.querySelector('.bao-mobile-more')?.open,
      overviewMore: body?.querySelector('.story-control-more')?.open,
      scroll: body?.scrollTop || 0,
      groups: [...(body?.querySelectorAll('details[data-chat-tool-group]') || [])].map(group => [group.dataset.chatToolGroup, group.open])
    };
    const story = window.GameState?.current;
    const character = App.activeCharacter;
    closeDrawer();
    const prior = pendingParent;
    let restoredOnce = false;
    pendingParent = () => {
      if (restoredOnce) return;
      restoredOnce = true;
      if (!document.getElementById('chat-view')?.classList.contains('active') ||
          window.GameState?.current !== story || App.activeCharacter !== character) return;
      openDrawer({ overview: snapshot.overview });
      if (snapshot.mobile) window.BAOMobileReadingLayout?.enhanceDrawer?.();
      const restored = document.getElementById('bao-chat-tool-drawer');
      const restoredBody = restored?.querySelector('.bao-chat-tool-dialog-body');
      const restoredSearch = restored?.querySelector('#bao-tool-search');
      for (const [id, isOpen] of snapshot.groups) {
        const group = [...(restoredBody?.querySelectorAll('details[data-chat-tool-group]') || [])].find(node => node.dataset.chatToolGroup === id);
        if (group) group.open = isOpen;
      }
      if (restoredSearch) {
        restoredSearch.value = snapshot.query;
        restoredSearch.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const mobileMore = restoredBody?.querySelector('.bao-mobile-more');
      if (mobileMore && snapshot.mobileMore !== undefined) mobileMore.open = snapshot.mobileMore;
      const overviewMore = restoredBody?.querySelector('.story-control-more');
      if (overviewMore && snapshot.overviewMore !== undefined) overviewMore.open = snapshot.overviewMore;
      const target = [...(restored?.querySelectorAll('button') || [])].find(node => node.textContent.trim() === focusText && !node.hidden && node.getClientRects().length);
      target?.focus({preventScroll:true});
      if (restoredBody) restoredBody.scrollTop = snapshot.scroll;
    };
    try { return run(); } finally { pendingParent = prior; }
  };

  const proxy = (source, destination) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bao-chat-tool-proxy';
    button.textContent = source.id === 'bao-actor-entry' ? '我的人物／加入 NPC' : source.textContent.trim();
    button.disabled = source.disabled;
    if (['quick-commands', 'narrative'].includes(source.dataset.baoOpen)) button.dataset.toolRoute = source.dataset.baoOpen;
    const keywords = {
      'bao-actor-entry': '我的人物 人物庫 玩家身份 玩家角色 NPC AI人物 角色',
      'bao-story-supplements-entry': 'Mod 故事補充 自訂世界書 筆記本 城鎮 地點 人物 規則',
      'bao-long-instructions-entry': '長期指令 自訂指令 提示詞 prompt 系統提示詞 AI規則',
      'save-slot-button': '故事 存檔 儲存',
      'story-branch-button': '章節 分支 劇情',
      'bao-chat-api-aside': '模型 切換 API 連線'
    };
    button.dataset.searchKeywords = [
      source.dataset.searchKeywords || '',
      keywords[source.id] || '',
      source.dataset.baoOpen === 'narrative' ? '今晚的故事 夜色 潮汐 同行者 沿途風景 敘事設定 風格 描寫 文風 長期指令 字數 篇幅 節奏 對話 旁白 玩家主控' : '',
      source.dataset.baoOpen === 'quick-commands' ? '劇情引導 演繹校正 人設校正 角色校正 關係校正 意外事件 配角 人物矛盾 自主生活 減少重複 個人指令庫' : '',
      source.dataset.baoOpen === 'memory' ? '故事記憶 記憶管理 前情' : '',
      source.dataset.baoOpen === 'appearance' ? '畫面 外觀 字體 顏色 聊天背景' : ''
    ].filter(Boolean).join(' ').toLocaleLowerCase();
    button.addEventListener('click', () => {
      if (source.id === 'list-slots-button') {
        source.click();
        const slots = document.getElementById('slot-list');
        if (slots) destination.append(slots);
        return;
      }
      if (!source.isConnected) { closeDrawer(); return window.alert('此功能正在載入，請稍後再試。'); }
      launchChild(() => source.click());
    });
    destination.append(button);
  };

  const mountDrawer = (backdrop, close) => {
    document.body.append(backdrop);
    window.BAOBackNavigation?.track(backdrop, closeDrawer);
    [...document.body.children].filter(node => node !== backdrop && !node.matches('script, style, link'))
      .forEach(node => { backgroundInert.set(node, node.inert); node.inert = true; });
    if (backdrop.dataset.baoDesktopComposerEnhanced !== 'true') notifyControlCenter(true);
    document.addEventListener('keydown', drawerKeys);
    close.focus();
  };

  // Desktop composer is an input-action menu, not a second Control Center.
  const openComposerDrawer = () => {
    closeDrawer();
    drawerFocus = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.id = 'bao-chat-tool-drawer';
    backdrop.dataset.baoDesktopComposerEnhanced = 'true';
    const dialog = document.createElement('section');
    dialog.className = 'bao-chat-tool-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', '對話快捷操作');
    const head = document.createElement('header');
    const title = document.createElement('h2');
    title.textContent = '對話快捷操作';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '關閉 ×';
    close.addEventListener('click', closeDrawer);
    head.append(title, close);
    const body = document.createElement('div');
    body.className = 'bao-chat-tool-dialog-body';
    const quick = document.createElement('nav');
    quick.className = 'bao-mobile-quick bao-desktop-quick';
    quick.setAttribute('aria-label', '對話快捷操作');
    for (const [id, label, route] of [
      ['story-image-pick', '上傳圖片', 'story-image'],
      ['yoru-voice-mic', '語音輸入', 'story-dictation']
    ]) {
      const source = document.getElementById(id);
      if (!source || source.disabled) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.dataset.toolRoute = route;
      button.addEventListener('click', () => {
        closeDrawer();
        if (source.isConnected && !source.disabled) source.click();
      });
      quick.append(button);
    }
    if (quick.childElementCount) body.append(quick);
    else {
      const empty = document.createElement('p');
      empty.textContent = '目前沒有可用的附件或語音操作。';
      body.append(empty);
    }
    dialog.append(head, body);
    backdrop.append(dialog);
    backdrop.addEventListener('click', event => { if (event.target === backdrop) closeDrawer(); });
    mountDrawer(backdrop, close);
  };

  const openDrawer = (options = {}) => {
    if (options.composerOnly) return openComposerDrawer();
    sync();
    closeDrawer();
    const sidebar = aside();
    if (!sidebar) return;
    drawerFocus = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.id = 'bao-chat-tool-drawer';
    const dialog = document.createElement('section');
    dialog.className = 'bao-chat-tool-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', options.overview ? '故事總覽' : '故事功能選單');
    const head = document.createElement('header');
    const title = document.createElement('h2'); title.textContent = '控制中心';
    const help = window.BAOFeatureHelp?.button?.('tools');
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = '關閉 ×';
    if(options.overview)close.setAttribute('aria-label','關閉故事總覽');
    close.addEventListener('click', closeDrawer);
    const appearance = document.createElement('button');
    appearance.type = 'button';
    appearance.className = 'yoru-tool-appearance';
    appearance.textContent = '◐ 外觀與操作';
    appearance.addEventListener('click', () => {
      closeDrawer();
      window.YoruExperience?.open?.();
    });
    head.append(title);
    if (help) head.append(help);
    head.append(appearance, close);
    dialog.append(head);
    const body = document.createElement('div');
    body.className = 'bao-chat-tool-dialog-body';
    const introduction = document.createElement('p');
    introduction.className = 'yoru-tool-intro';
    const level = window.YoruExperience?.get?.().level || 'easy';
    introduction.textContent = options.overview
      ? '遊玩留在「故事／舞臺」；模型、記憶、指令、存檔與進階管理集中在這裡。'
      : level === 'pro'
        ? '完整工具都在這裡；想減少選項，可在「外觀與操作」切回輕鬆模式。'
        : level === 'standard'
          ? '故事與人物工具已展開。更多設定可視需要開啟。'
          : '先玩故事就好。常用工具放在前面，其餘功能需要時再展開。';
    body.append(introduction);
    const quick = document.createElement('div');
    quick.className = 'yoru-tool-actions';
    const quickAction = (label, handler) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => { closeDrawer(); handler(); });
      quick.append(button);
    };
    quickAction('舞臺：人物與世界', () => window.BAOStorySurface?.openStatus?.());
    if (window.BAOConversationSearch?.open) {
      quickAction('搜尋對話', () => window.BAOConversationSearch.open());
    }
    body.append(quick);
    dialog.append(body);
    backdrop.append(dialog);
    backdrop.addEventListener('click', event => { if (event.target === backdrop) closeDrawer(); });

    // Single category order shared with the desktop sidebar. Scene controls
    // remain real controls mirrored onto the same category (not a top-level
    // special section ahead of every other category).
    for (const [id, label] of groupDefinitions) {
      const source = groupBody(sidebar, id);
      if (!source) continue;
      const buttons = [...source.querySelectorAll('button')].filter(button =>
        !button.closest('#slot-list') && !button.closest('#bao-scene-controls'));
      const scene = id === 'scene' ? sidebar.querySelector('#bao-scene-controls') : null;
      if (!buttons.length && !scene) continue;
      const detail = document.createElement('details');
      detail.dataset.chatToolGroup = id;
      detail.open = defaultExpanded().includes(id);
      const summary = document.createElement('summary');
      summary.textContent = label;
      detail.append(summary);
      if (buttons.length) {
        const items = document.createElement('div');
        items.className = 'bao-chat-tool-dialog-actions';
        buttons.forEach(button => proxy(button, items));
        detail.append(items);
      }
      if (scene) {
        sidebar.querySelectorAll('#bao-scene-controls label, #avatar-chat-controls label').forEach(label => {
          const original = label.querySelector('select');
          if (!original) return;
          const mirrorLabel = document.createElement('label');
          mirrorLabel.className = 'bao-chat-tool-select';
          mirrorLabel.append(document.createTextNode(label.firstChild?.textContent?.trim() || '顯示設定'));
          const mirror = original.cloneNode(true);
          mirror.removeAttribute('id');
          mirror.value = original.value;
          mirror.addEventListener('change', () => {
            original.value = mirror.value;
            original.dispatchEvent(new Event('change', { bubbles: true }));
          });
          mirrorLabel.append(mirror);
          detail.append(mirrorLabel);
        });
        const board = window.BAONativeStatusPacks?.board?.();
        if (board) { compactBoard(board); detail.append(board); }
        else if (window.GameState?.current) {
          const status = document.createElement('p');
          status.textContent = `時間：${GameState.current.time || '未設定'}　地點：${GameState.current.location || '未設定'}`;
          detail.append(status);
        }
      }
      body.append(detail);
    }
    // Filter the existing actions in place. Never clone tool state, APIs or
    // handlers; the mobile module may inject its own quick actions afterward.
    const searchWrap = document.createElement('label');
    searchWrap.className = 'bao-tool-search';
    const searchCaption = document.createElement('span');
    searchCaption.textContent = '找工具';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.id = 'bao-tool-search';
    searchInput.autocomplete = 'off';
    searchInput.placeholder = '搜尋人設校正、文風、記憶、模型、世界書…';
    searchInput.setAttribute('aria-label', '搜尋故事工具');
    searchWrap.append(searchCaption, searchInput);
    const sections = document.createElement('nav');
    sections.className = 'bao-control-sections';
    sections.setAttribute('aria-label', '控制中心分區');
    const sectionButtons = new Map();
    for (const [id, label] of [['overview', '目前設定'], ['tools', '全部工具']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.controlView = id;
      button.textContent = label;
      button.addEventListener('click', () => selectDrawerView?.(id));
      sectionButtons.set(id, button);
      sections.append(button);
    }
    // Fixed task navigation and search precede the scrolling content on all
    // viewports. No second dialog or copy of settings is created.
    dialog.insertBefore(sections, body);
    dialog.insertBefore(searchWrap, body);
    if(window.BAOStoryControlCenter?.mount && window.GameState?.current){
      const overview=document.createElement('details');overview.dataset.storySettingsHub='';overview.open=true;
      const heading=document.createElement('summary');heading.textContent='目前故事設定與生效狀態';overview.append(heading);
      window.BAOStoryControlCenter.mount(overview);body.prepend(overview);
      if(options.effects)overview.querySelector('[data-settings-effects]')?.setAttribute('open','');
    }
    const searchEmpty = document.createElement('p');
    searchEmpty.className = 'bao-tool-search-empty';
    searchEmpty.textContent = '找不到相符工具。可以換個關鍵字，或清除搜尋查看全部。';
    searchEmpty.setAttribute('role', 'status');
    searchEmpty.hidden = true;
    body.append(searchEmpty);
    const groupOpenBefore = new Map();
    let mobileMoreOpenBefore = null;
    const overview = body.querySelector('[data-story-settings-hub]');
    let selectedView = options.overview && overview ? 'overview' : 'tools';
    sectionButtons.get('overview').disabled = !overview;
    const filterTools = () => {
      const q = searchInput.value.trim().toLocaleLowerCase();
      // Searching is a distinct task. Hide the overview and introductory copy
      // without rebuilding them, so disclosure choices survive clearing search.
      const effectiveView = q ? 'tools' : selectedView;
      dialog.dataset.controlView = effectiveView;
      sectionButtons.forEach((button, id) => button.setAttribute('aria-pressed', String(id === effectiveView)));
      overview?.toggleAttribute('hidden', effectiveView !== 'overview');
      introduction.hidden = Boolean(q) || effectiveView === 'overview';
      const groups = [...body.children].filter(node => node.tagName === 'DETAILS' && !node.hasAttribute('data-story-settings-hub'));
      const mobile = body.querySelector('.bao-mobile-quick');
      const extra = mobile?.querySelector('.bao-mobile-more');
      if (q) {
        groups.forEach(group => {
          if (!groupOpenBefore.has(group)) groupOpenBefore.set(group, group.open);
        });
        if (extra && mobileMoreOpenBefore === null) mobileMoreOpenBefore = extra.open;
      }
      let found = 0;
      const matches = value => String(value || '').toLocaleLowerCase().includes(q);
      for (const group of groups) {
        const titleMatch = matches(group.querySelector(':scope > summary')?.textContent);
        const actions = [...group.querySelectorAll('.bao-chat-tool-proxy')];
        let visible = 0;
        actions.forEach(action => {
          const show = !q || titleMatch || matches(action.textContent) || matches(action.dataset.searchKeywords);
          action.hidden = !show;
          if (show) visible++;
        });
        const contentMatch = actions.length === 0 && matches(group.textContent);
        const showGroup = !q || titleMatch || contentMatch || visible > 0;
        group.hidden = effectiveView === 'overview' || !showGroup;
        if (q && showGroup) group.open = true;
        if (!q && groupOpenBefore.has(group)) group.open = groupOpenBefore.get(group);
        if (q && showGroup) found++;
      }
      if (!q) groupOpenBefore.clear();
      const standalone = [...body.querySelectorAll('.yoru-tool-actions > button')];
      standalone.forEach(button => {
        const show = !q || matches(button.textContent);
        button.hidden = !show;
        if (q && show) found++;
      });
      const standaloneHost = body.querySelector('.yoru-tool-actions');
      if (standaloneHost) standaloneHost.hidden = effectiveView === 'overview' || (!!q && !standalone.some(button => !button.hidden));
      if (mobile) {
        const buttons = [...mobile.querySelectorAll('button, a.bao-mobile-support-link')];
        buttons.forEach(button => {
          const show = !q || matches(button.textContent) || matches(button.dataset.searchKeywords);
          button.hidden = !show;
          if (q && show) found++;
        });
        const extraActions = [...(extra?.querySelectorAll('button, a.bao-mobile-support-link') || [])];
        if (extra) {
          const extraMatches = extraActions.some(button => !button.hidden);
          extra.hidden = !!q && !extraMatches;
          if (q && extraMatches) extra.open = true;
          if (!q && mobileMoreOpenBefore !== null) extra.open = mobileMoreOpenBefore;
        }
        const mobileShown = buttons.some(button => !button.hidden);
        mobile.hidden = effectiveView === 'overview' || (!!q && !mobileShown);
        const connection = mobile.querySelector(':scope > small');
        if (connection) connection.hidden = !!q;
      }
      if (!q) mobileMoreOpenBefore = null;
      searchEmpty.hidden = !q || found > 0;
    };
    selectDrawerView = next => {
      selectedView = next === 'overview' && overview ? 'overview' : 'tools';
      dialog.setAttribute('aria-label', selectedView === 'overview' ? '故事總覽' : '故事功能選單');
      if (selectedView === 'overview') close.setAttribute('aria-label', '關閉故事總覽');
      else close.removeAttribute('aria-label');
      searchInput.value = '';
      filterTools();
      body.scrollTop = 0;
    };
    // Mobile enhancement can prepend shortcuts after mount; it calls the same
    // presentation sync so those shortcuts respect the chosen task.
    backdrop.addEventListener('bao:control-content-ready', filterTools);
    searchInput.addEventListener('input', filterTools);
    filterTools();
    mountDrawer(backdrop, close);
  };

  window.addEventListener('yoru:experience-change', () => {
    expanded.clear();
    const defaults = defaultExpanded();
    document.querySelectorAll('#bao-chat-tool-groups > details[data-chat-tool-group]').forEach(group => {
      group.open = defaults.includes(group.dataset.chatToolGroup);
    });
    // Reopen on demand instead of leaving a drawer in a stale layout.
    if (document.getElementById('bao-chat-tool-drawer')) {
      const composerOnly = document.getElementById('bao-chat-tool-drawer')?.dataset.baoDesktopComposerEnhanced === 'true';
      const overview = document.querySelector('#bao-chat-tool-drawer [role="dialog"]')?.dataset.controlView === 'overview';
      closeDrawer();
      if (!composerOnly) openDrawer({ overview });
    }
  });

  const toolNavigationShellWrapper = function(next, ...args) {
    const result = next(...args);
    watchSidebar();
    schedule();
    return result;
  };
  if (typeof App.wrapRenderChatShell === "function") {
    App.wrapRenderChatShell("chat-tool-navigation:sync", toolNavigationShellWrapper);
  } else {
    // Compatibility fallback for a mixed-cache page where chat-tool-navigation is newer than app.js.
    const originalRender = App.renderChatShell.bind(App);
    App.renderChatShell = (...args) => toolNavigationShellWrapper.call(App, originalRender, ...args);
  }
  window.BAOChatToolNavigation = { sync, openDrawer, closeDrawer, launchChild, claimParent, compactBoard, showView: view => selectDrawerView?.(view) };
  watchSidebar();
  schedule();
})();
(() => {
  if (typeof App === "undefined" || typeof API === "undefined" || App.__requestLifecyclePatched) return;

  const controls = () => {
    const composer = document.querySelector("#chat-view .composer");
    if (!composer) return {};
    const send = composer.querySelector("button.primary");
    if (send) {
      send.dataset.sendMessage = "true";
      send.setAttribute("aria-label", "送出訊息");
    }
    let cancel = composer.querySelector("[data-cancel-generation]");
    if (!cancel) {
      cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "secondary story-cancel-generation hidden";
      cancel.dataset.cancelGeneration = "true";
      cancel.textContent = "取消生成";
      cancel.addEventListener("click", () => App.cancelGeneration?.());
      send?.before(cancel);
    }
    return { composer, send, cancel, input: document.getElementById("user-input") };
  };

  const maintenanceTask = () => window.BAOStoryMaintenanceLock?.current?.(window.GameState?.current) || null;
  const setPending = pending => {
    const { composer, send, cancel, input } = controls();
    const maintenance = maintenanceTask();
    composer?.classList.toggle("story-request-pending", pending);
    if (send) send.disabled = pending || Boolean(maintenance) || Boolean(App.__exitHandoff);
    if (cancel) {
      cancel.classList.toggle("hidden", !pending);
      cancel.disabled = false;
      cancel.textContent = "取消生成";
    }
    input?.setAttribute("aria-busy", pending || maintenance || App.__exitHandoff ? "true" : "false");
    // Not a story message: keep input editable and do not touch unsent drafts.
    let notice = document.getElementById("bao-story-maintenance-notice");
    if (!notice && composer?.before && typeof document.createElement === "function") {
      notice = document.createElement("p");
      notice.id = "bao-story-maintenance-notice";
      notice.className = "note";
      notice.setAttribute("role", "status");
      notice.setAttribute("aria-live", "polite");
      composer.before(notice);
    }
    if (notice) {
      notice.hidden = !maintenance;
      notice.textContent = maintenance ? maintenance.label + "；完成前暫停送出新回合，已輸入文字保留。" : "";
    }
  };

  App.cancelGeneration = function() {
    if (!this.__activeRequestController || !this.__requestPending) return false;
    const cancel = document.querySelector("[data-cancel-generation]");
    if (cancel) {
      cancel.disabled = true;
      cancel.textContent = "取消中…";
    }
    this.__activeRequestController.abort();
    return true;
  };

  const requestLifecycleWrapper = async function(next, ...args) {
    if (window.BAOStoryMaintenanceLock?.has?.(window.GameState?.current)) {
      setPending(Boolean(this.__requestPending));
      return; // No text is cleared and no provider request is sent.
    }
    if (this.__exitHandoff) return;
    if (window.BAOStoryImages?.hasDraft?.() && (this.config?.demoMode || this.config?.offlineWorldPreview)) {
      window.BAOStoryImages.status('離線預覽無法理解圖片，請先設定 Vision 模型或移除圖片。', true);
      return;
    }
    if (this.config?.demoMode) return next(...args);
    const phoneTurn = args[1];
    const text = phoneTurn?.kind === 'phone' && typeof phoneTurn.text === 'string'
      ? phoneTurn.text.trim() : document.getElementById("user-input")?.value.trim();
    const accountReady = Boolean(window.BAOCreditsPilot?.isAccountReady?.(this.config?.api));
    if ((!text && !window.BAOStoryImages?.hasDraft?.()) || (!this.config?.api?.key && !accountReady)) return next(...args);
    if (this.__requestPending) return;

    const controller = new AbortController();
    this.__requestPending = true;
    this.__activeRequestController = controller;
    API.activeSignal = controller.signal;
    setPending(true);
    const settlement = (async () => next(...args))();
    this.__requestSettlement = settlement;
    try {
      return await settlement;
    } finally {
      if (this.__requestSettlement === settlement) this.__requestSettlement = null;
      if (API.activeSignal === controller.signal) API.activeSignal = null;
      if (this.__activeRequestController === controller) this.__activeRequestController = null;
      this.__requestPending = false;
      setPending(false);
    }
  };
  if (typeof App.wrapSendMessage === "function") {
    App.wrapSendMessage("request-lifecycle:pending", requestLifecycleWrapper);
  } else {
    // Compatibility fallback for a mixed-cache page where request-lifecycle is newer than app.js.
    const originalSendMessage = App.sendMessage.bind(App);
    App.sendMessage = (...args) => requestLifecycleWrapper.call(App, originalSendMessage, ...args);
  }

  const originalExitChat = App.exitChat?.bind(App);
  if (originalExitChat) App.exitChat = function() {
    if (this.__exitHandoff) return this.__exitHandoff;
    const owner = window.GameState?.current, config = this.config;
    const tasks = [...(this.__sendMessageTasks || [])];
    const settlement = tasks.length ? Promise.allSettled(tasks) : this.__requestSettlement;
    if (!settlement && maintenanceTask()) {
      window.BAOFeedback?.notify?.('故事資料仍在處理中，請完成後再離開；目前內容保留。', 'info');
      return false;
    }
    if (!settlement && !window.BAOStorageWriteGuard?.whenIdle) return originalExitChat();
    // Keep another turn from starting between request settlement and exit save.
    this.__exitHandoff = true;
    setPending(Boolean(this.__requestPending));
    this.cancelGeneration?.();
    const handoff = Promise.resolve(settlement).catch(() => {}).then(() => {
      if (window.GameState?.current !== owner || this.config !== config) return false;
      return originalExitChat();
    }).finally(() => {
      if (this.__exitHandoff === handoff) this.__exitHandoff = null;
      setPending(Boolean(this.__requestPending));
    });
    this.__exitHandoff = handoff;
    return handoff;
  };

  controls();
  // Standalone memory / state scans can begin after a normal story request ends.
  window.BAOStoryMaintenanceLock?.subscribe?.((owner) => {
    if (owner === window.GameState?.current) setPending(Boolean(App.__requestPending));
  });
  setPending(Boolean(App.__requestPending));
  App.__requestLifecyclePatched = true;
  // Real browsers have document.head; headless core tests deliberately do not.
  if (document.head?.append && !document.querySelector('script[src="js/scene-render-integrity.js?v=2"]')) {
    const script = document.createElement('script');
    script.src = 'js/scene-render-integrity.js?v=2';
    script.onerror = () => console.warn('BAO/LAB scene render integrity failed to load');
    document.head.append(script);
  }
  // Keep the request notice region outside #chat-stream, without altering
  // the SSE transport or committed story records.
  if (document.head?.append && !document.querySelector('script[src^="js/chat-system-notices.js"]')) {
    const script = document.createElement('script');
    script.src = 'js/chat-system-notices.js?v=5';
    script.onerror = () => console.warn('BAO/LAB chat system notices failed to load');
    document.head.append(script);
  }
  // Story rollback uses existing checkpointed story branches, loaded before this module.
  if (document.head?.append && window.BAOStoryBranches
      && !document.querySelector('script[src="js/story-rollback.js?v=3"]')) {
    const script = document.createElement('script');
    script.src = 'js/story-rollback.js?v=3';
    script.onerror = () => console.warn('BAO/LAB story rollback failed to load');
    document.head.append(script);
  }
})();

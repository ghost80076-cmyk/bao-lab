(() => {
  if (window.BAOPromptCache || typeof App === "undefined" || typeof Chat === "undefined") return;

  const MEMORY_HEADERS = new Set(["玩家手動記憶", "Context Pack · 玩家已確認的前情", "Canon Core · 玩家已確認"]);
  const DYNAMIC_HEADERS = new Set(["本輪動態角色規則", "目前核心狀態", "本輪相關世界資料", "本輪人物狀態", "NPC 名冊索引", "本輪相關 NPC", "本輪相關 NPC 個別經歷", "本輪相關 Canon", "世界時鐘", "本輪人物覆寫", "本輪相關世界書", "當前回憶框架"]);
  const headerOf = block => String(block.match(/^【([^】]+)】/)?.[1] || "").split("｜")[0].trim();
  const cacheMetricKnown = usage => usage?.cached_tokens !== null && usage?.cached_tokens !== undefined && Number.isFinite(Number(usage.cached_tokens));

  // These transient ranges come from the trusted producer, never from headings
  // inside a player's data. Ordinary buildSystemPrompt() remains a plain string.
  let sectionCollection = null;
  const appendSection = (base, kind, content) => {
    const prefix = String(base || ""), data = String(content || "");
    if (!data) return prefix;
    const start = prefix.length + (prefix ? 2 : 0), result = prefix + (prefix ? "\n\n" : "") + data;
    if (sectionCollection) sectionCollection.push({ kind, prefix: result, start, end: result.length });
    return result;
  };
  const partitionSystemPrompt = (prompt, sections = []) => {
    const source = String(prompt || ""), buckets = { stable: [], memory: [], dynamic: [] };
    const classify = value => {
      const blocks = value.split(/\n{2,}(?=【[^】]+】)/).map(block => block.trim()).filter(Boolean);
      for (const block of blocks) {
        const header = headerOf(block);
        buckets[MEMORY_HEADERS.has(header) ? "memory" : DYNAMIC_HEADERS.has(header) ? "dynamic" : "stable"].push(block);
      }
    };
    let offset = 0;
    for (const section of sections) {
      classify(source.slice(offset,section.start));
      buckets[section.kind].push(source.slice(section.start,section.end).trim());
      offset = section.end;
    }
    classify(source.slice(offset));
    return Object.fromEntries(Object.entries(buckets).map(([key,blocks]) => [key,blocks.filter(Boolean).join("\n\n")]));
  };
  const capturePromptParts = build => {
    const parent = sectionCollection, records = [];
    sectionCollection = records;
    let prompt;
    try { prompt = String(build() || ""); }
    finally { sectionCollection = parent; }
    const ranges = records.map(record => {
      const at = prompt.indexOf(record.prefix);
      return { kind: record.kind, start: at + record.start, end: at + record.end, valid: at >= 0 && at === prompt.lastIndexOf(record.prefix) };
    }).sort((a,b) => a.start-b.start);
    // If an outer wrapper rewrote a registered prefix, retain the entire
    // prompt as system memory; do not guess which data became a fixed rule.
    if (ranges.some((range,i) => !range.valid || !["memory","dynamic"].includes(range.kind)
      || range.start < (i ? ranges[i-1].end : 0) || range.end > prompt.length))
      return { stable: "", memory: prompt, dynamic: "" };
    return partitionSystemPrompt(prompt,ranges);
  };

  const storySessionId = () => {
    if (!window.GameState?.current) return "";
    if (!GameState.current.storySessionId) {
      const random = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      GameState.current.storySessionId = `bao-lab:${App.activeCharacter?.id || "story"}:${random}`;
    }
    return GameState.current.storySessionId;
  };

  const patchCacheUsageAccounting = () => {
    if (Chat.__cacheUsageAccountingPatched) return;
    const originalAddUsage = typeof Chat.addUsage === "function" ? Chat.addUsage.bind(Chat) : null;
    const originalReset = typeof Chat.reset === "function" ? Chat.reset.bind(Chat) : null;
    const originalRenderUsage = typeof Chat.renderUsage === "function" ? Chat.renderUsage.bind(Chat) : null;
    if (originalAddUsage) Chat.addUsage = function(usage = {}, kind = "all", context = this) {
      context.usage = context.usage || {};
      if (!cacheMetricKnown(usage)) context.usage.cachedUnknown = true;
      return originalAddUsage(usage, kind, context);
    };
    if (originalReset) Chat.reset = function(...args) {
      const result = originalReset(...args);
      this.usage = this.usage || {};
      this.usage.cachedUnknown = false;
      return result;
    };
    if (originalRenderUsage) Chat.renderUsage = function(lastUsage = {}) {
      const result = originalRenderUsage(lastUsage);
      const cacheTotal = document.getElementById("usage-cache-total");
      if (cacheTotal && this.usage?.cachedUnknown) cacheTotal.textContent = "未知";
      return result;
    };
    Chat.__cacheUsageAccountingPatched = true;
  };

  App.buildMessages = async function(config = this.config, request = {}) {
    // Revision requests supply an immutable history view. Never swap Chat.messages
    // or Chat.context while another request may be using the live conversation.
    const context = Array.isArray(request.contextMessages)
      ? request.contextMessages.map(message => ({ ...message }))
      : await Chat.context(config);
    const latestIndex = context.length - 1;
    const hasLatestUser = latestIndex >= 0 && context[latestIndex]?.role === "user";
    const latest = hasLatestUser ? context[latestIndex] : null;
    const earlier = hasLatestUser ? context.slice(0, latestIndex) : context.slice();
    const parts = capturePromptParts(() => this.buildSystemPrompt());
    if(window.BAOPhoneStoryBridge?.deduplicateContext){
      parts.dynamic=window.BAOPhoneStoryBridge.deduplicateContext(parts.dynamic,context);
      parts.memory=window.BAOPhoneStoryBridge.deduplicateContext(parts.memory,context);
    }
    const memorySystems = [];
    const history = [];
    if (parts.memory) memorySystems.push(parts.memory);
    earlier.forEach(message => {
      if (message.role === "system") memorySystems.push(String(message.content || ""));
      else history.push({ role: message.role, content: String(message.content || "") + (message.storyImage || message.hasStoryImage ? "\n【歷史圖片未重送；僅參考當時文字回覆已記錄的觀察，不推測未記錄的圖片細節。】" : "") });
    });
    const messages = [{ role: "system", content: parts.stable }];
    if (memorySystems.length) messages.push({ role: "system", content: memorySystems.join("\n\n") });
    messages.push(...history);
    if (latest) {
      const content = [parts.dynamic, `【玩家最新輸入】\n${String(latest.content || "")}`].filter(Boolean).join("\n\n");
      messages.push({ role: "user", content });
    } else if (parts.dynamic) messages.push({ role: "user", content: parts.dynamic });
    return messages;
  };

  App.applyProviderContext = function(apiConfig = {}) {
    const preset = this.getSelectedPreset?.();
    const presetModelMatches = Boolean(preset?.model && preset.model === apiConfig.model);
    const verifiedPreset = presetModelMatches && (preset?.explicit_cache === true || (preset?.route === "official" && preset?.protocol === "anthropic" && preset?.cache === "explicit"));
    const persistedVerification = Boolean(apiConfig.explicitCacheModel && apiConfig.explicitCacheModel === apiConfig.model && apiConfig.cacheMode === "explicit");
    const verifiedExplicit = verifiedPreset || persistedVerification;
    const effective = {
      ...apiConfig,
      route: apiConfig.route || (presetModelMatches ? preset?.route : "custom") || "custom",
      cacheMode: verifiedExplicit ? "explicit" : (apiConfig.cacheMode === "explicit" ? "unknown" : (apiConfig.cacheMode || preset?.cache || "unknown")),
      explicitCacheModel: verifiedExplicit ? apiConfig.model : "",
      cacheEnabled: this.config?.memory?.cache !== false
    };
    if (API.isOpenRouter(effective)) effective.sessionId = storySessionId();
    return effective;
  };

  // Install one permanent wrapper. Never swap API.send while another request is in flight.
  // WeakMap entries contain only sanitized failure metadata, not provider errors or credentials.
  const patchMemoryRequestGuard = () => {
    if (Chat.__memoryRequestGuardPatched || typeof API?.send !== "function" || typeof Chat.maybeSummarize !== "function") return;
    const originalSummarize = Chat.maybeSummarize;
    const cooldowns = new WeakMap();
    const failures = new WeakMap();
    const activeStories = new WeakSet();
    const TIMEOUT_MS = 45000;
    const COOLDOWN_MS = 5 * 60 * 1000;
    const AUTH_COOLDOWN_MS = 30 * 60 * 1000;
    const notice = message => {
      const element = document.getElementById("usage-guard");
      if (element) element.title = message;
    };

    const memoryRequestWrapper = async (next, config, messages, ...rest) => {
      if (!config?.__memoryTask) return next(config, messages, ...rest);
      const story = window.GameState?.current;
      const controller = new AbortController();
      const previousSignal = config.signal;
      const relayAbort = () => controller.abort();
      if (previousSignal?.aborted) controller.abort();
      else previousSignal?.addEventListener?.("abort", relayAbort, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT_MS);
      try {
        return await next({ ...config, signal: controller.signal }, messages, ...rest);
      } catch (error) {
        const authFailure = /(?:API Key 無效|驗證失敗|沒有使用此模型或 API 的權限|額度|餘額|rate limit|quota)/i.test(String(error?.message || ""));
        if (story) failures.set(story, { authFailure });
        const safeError = new Error(timedOut ? "記憶整理逾時，已暫停背景整理。" : "記憶整理請求失敗，已暫停背景整理。");
        safeError.memoryFailure = true;
        throw safeError;
      } finally {
        clearTimeout(timer);
        previousSignal?.removeEventListener?.("abort", relayAbort);
      }
    };

    if (typeof API.wrapSend === "function") {
      API.wrapSend("prompt-cache:memory-request-guard", memoryRequestWrapper);
    } else {
      // Compatibility fallback for a mixed-cache page where prompt-cache is newer than api.js.
      const originalSend = API.send.bind(API);
      API.send = (config, messages, ...rest) => memoryRequestWrapper(originalSend, config, messages, ...rest);
    }

    Chat.maybeSummarize = async function(config, force = false, recentRounds = null) {
      const story = window.GameState?.current;
      if (!story || activeStories.has(story)) { API.noteRequest?.('memory','busy'); return; }
      const blockedUntil = cooldowns.get(story) || 0;
      if (blockedUntil > Date.now()) {
        API.noteRequest?.('memory','cooldown');
        notice(`記憶整理暫停中，約 ${Math.ceil((blockedUntil - Date.now()) / 60000)} 分鐘後再試。原始對話仍保留。`);
        return;
      }
      activeStories.add(story);
      failures.delete(story);
      const priorSummary = this.summary;
      const priorCursor = this.summarizedUntil;
      const priorHealth = this.memoryHealth;
      try {
        await originalSummarize.call(this, config, force, recentRounds);
        const currentStory = window.GameState?.current === story;
        const requestFailure = failures.get(story);
        // Format/empty-output failures return normally from Chat.maybeSummarize.
        // They need cooldown too, or every subsequent turn can pay for another
        // summary + repair request without advancing the summary cursor.
        const healthFailure = currentStory && this.memoryHealth !== priorHealth && this.memoryHealth?.phase === 'failed';
        if (requestFailure || healthFailure) {
          const authFailure = requestFailure?.authFailure ||
            (healthFailure && /(?:API Key|連線金鑰|權限|驗證|配額|餘額|rate limit|quota|401|403)/i.test(String(this.memoryHealth?.message || '')));
          const delay = authFailure ? AUTH_COOLDOWN_MS : COOLDOWN_MS;
          const retryAt = Date.now() + delay;
          cooldowns.set(story, retryAt);
          if (currentStory && this.memoryHealth?.phase === 'failed') this.memoryHealth = {
            ...this.memoryHealth, cooldownUntil: new Date(retryAt).toISOString()
          };
          if (currentStory) notice(`記憶整理失敗，已暫停 ${Math.ceil(delay / 60000)} 分鐘；原始對話仍保留。`);
        } else if (currentStory && (this.summary !== priorSummary || this.summarizedUntil !== priorCursor)) {
          cooldowns.delete(story);
          if (this.memoryHealth) this.memoryHealth = { ...this.memoryHealth, cooldownUntil: '' };
          notice('');
        }
      } finally {
        failures.delete(story);
        activeStories.delete(story);
      }
    };
    Chat.__memoryRequestGuardPatched = true;
  };

  patchCacheUsageAccounting();
  patchMemoryRequestGuard();
  window.BAOPromptCache = { partitionSystemPrompt, capturePromptParts, appendSection, storySessionId, cacheMetricKnown };
  // The small Node unit-test DOM has no querySelector/head; load only inside real browsers.
  if (typeof document.querySelector === 'function' && document.head && !document.querySelector('script[src="js/gemini-explicit-cache.js?v=4"]')) {
    const script = document.createElement('script');
    script.src = 'js/gemini-explicit-cache.js?v=4';
    script.onerror = () => console.warn('BAO/LAB optional Gemini cache controls failed to load');
    document.head.appendChild(script);
  }
})();

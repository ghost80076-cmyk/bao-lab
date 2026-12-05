(() => {
  if (typeof App === "undefined" || typeof Storage === "undefined" || window.BAOChatAPISettings) return;

  const normalizeUrl = value => String(value || "").trim().replace(/\/+$/, "");
  const localEndpoint = (value, protocol = "openai") => {
    if (String(protocol || "openai") !== "openai") return null;
    const raw = String(value || "").trim();
    if (!raw) return null;
    if (window.BAOLMStudioCore?.endpoint) {
      try { return window.BAOLMStudioCore.endpoint(raw); }
      catch {}
    }
    let url;
    try { url = new URL(raw); }
    catch { return null; }
    const pathname = url.pathname.replace(/\/+$/, "");
    if (url.protocol !== "http:" ||
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash ||
        !["/v1", "/v1/chat/completions"].includes(pathname)) return null;
    const baseUrl = `${url.origin}/v1`;
    return { baseUrl, chatUrl: `${baseUrl}/chat/completions`, modelsUrl: `${baseUrl}/models` };
  };
  const connectionUrl = (value, protocol) => localEndpoint(value, protocol)?.chatUrl || normalizeUrl(value);
  const sameConnection = (left = {}, right = {}) =>
    connectionUrl(left.baseUrl, left.protocol || "openai") === connectionUrl(right.baseUrl, right.protocol || "openai") &&
    String(left.protocol || "openai") === String(right.protocol || "openai");
  const displayBaseUrl = (value, protocol = "openai") => localEndpoint(value, protocol)?.baseUrl || String(value || "");
  const escape = value => App.escapeHTML(String(value ?? ""));
  const hasKey = () => Boolean(String(App.config?.api?.key || "").trim()) || Boolean(window.BAOCreditsPilot?.isAccountReady?.(App.config?.api));
  const isRetiredMiMo = model => ["mimo-v2.5", "mimo-v2.5-pro", "xiaomi/mimo-v2.5"].includes(String(model || "").trim());
  const status = () => {
    const connected = hasKey();
    document.querySelectorAll("[data-bao-api-status]").forEach(node => {
      node.textContent = App.config?.demoMode ? "離線體驗" : connected
        ? `已連接：${App.config?.api?.model || "自訂模型"}` : "尚未設定連線金鑰（API Key）";
      node.dataset.connected = connected ? "true" : "false";
    });
  };
  // The personal credential remains page-only. A new-story builder may
  // explicitly borrow it for one exact connection without copying it into an input.
  let personalApi = null;
  let personalReturnFocus = null;
  const hasPersonal = () => Boolean(personalApi);
  // A configured personal connection is already authorized for this exact
  // story route. Reuse its page-lifetime credential without replacing the
  // story's model, destination, protocol, settings or a manually supplied key.
  const inheritPersonalForStory = config => {
    const api = config?.api, source = personalApi;
    if (!api || !source?.key || api.key || config.demoMode || config.offlineWorldPreview ||
        !api.model || api.model !== source.model || !api.type || api.type !== source.type ||
        !api.route || api.route !== source.route || !api.protocol || api.protocol !== source.protocol ||
        Boolean(api.local) !== Boolean(source.local) || !api.baseUrl || !source.baseUrl ||
        !sameConnection(api, source) || isRetiredMiMo(api.model) ||
        api.type === "bao-credits" || api.route === "bao-credits" ||
        window.BAOCreditsPilot?.isAccountConnection?.(api) ||
        source.key === "__YORUBAY_ACCOUNT__" || /^yb_s_/.test(source.key)) return false;
    if (source.local ? !localEndpoint(api.baseUrl, api.protocol) : source.key === "BAO_LOCAL_NO_AUTH") return false;
    api.key = source.key;
    return true;
  };
  // Only coarse local rule results leave the private personal connection owner.
  // Never inspect a previous story here, disclose a credential/model/URL, or probe a provider.
  const personalMediaCapabilities = () => {
    if (!personalApi) return { vision: "unset", audio: "unset" };
    let vision = "unavailable", audio = "unavailable";
    try {
      const state = window.BAOStoryImagesCore?.capability(personalApi);
      if (["supported","confirmed","unknown","unsupported","protocol","hosted"].includes(state)) vision = state;
    } catch (_) {}
    try {
      if (window.BAOStoryVoiceCore?.nativeAudioRoute) {
        audio = "ineligible";
        window.BAOStoryVoiceCore.nativeAudioRoute(personalApi);
        audio = "eligible";
      }
    } catch (_) {}
    return { vision, audio };
  };
  const builderField = id => document.getElementById(id);
  let builderPersonal = null;
  const clearBuilderPersonal = () => { builderPersonal = null; };
  const personalPresetIndex = () => {
    const api = personalApi;
    if (!api?.key || api.type === "bao-credits" || api.route === "bao-credits" ||
        api.key === "__YORUBAY_ACCOUNT__" || /^yb_s_/.test(api.key)) return -1;
    const presets = App.modelPresets || [];
    if (api.local || api.type === "lmstudio" || api.route === "local") {
      if (!window.BAOLMStudio?.personalBuilderReady || api.type !== "lmstudio" ||
          api.route !== "local" || api.protocol !== "openai" || !localEndpoint(api.baseUrl, api.protocol) ||
          !builderField("bao-lm-endpoint") || !builderField("bao-lm-model-manual")) return -1;
      return presets.findIndex(preset => preset.provider === "lmstudio" && preset.route === "local" && preset.protocol === "openai");
    }
    if (api.key === "BAO_LOCAL_NO_AUTH") return -1;
    return presets.findIndex(preset => api.type === "custom"
      ? preset.provider === "custom" && preset.route === "custom" && preset.protocol === api.protocol
      : preset.provider === api.type && preset.route === api.route && preset.protocol === api.protocol &&
        preset.model === api.model && normalizeUrl(preset.base_url) === normalizeUrl(api.baseUrl));
  };
  const canUsePersonal = () => personalPresetIndex() >= 0 && Boolean(builderField("bao-builder-discovery-protocol"));
  const builderMatchesPersonal = () => {
    const picked = builderPersonal;
    if (!picked || picked.api !== personalApi || !builderField("builder-view")?.classList.contains("active")) return false;
    const preset = App.getSelectedPreset?.();
    const api = picked.api;
    return preset === picked.preset && builderField("api-type")?.value === preset.provider &&
      builderField("bao-builder-discovery-protocol")?.value === api.protocol &&
      String(builderField("model-id")?.value || "").trim() === api.model &&
      (api.local
        ? Boolean(localEndpoint(builderField("bao-lm-endpoint")?.value, api.protocol)) &&
          sameConnection(api, {baseUrl: builderField("bao-lm-endpoint")?.value, protocol: api.protocol}) &&
          sameConnection(api, {baseUrl: builderField("base-url")?.value, protocol: api.protocol})
        : normalizeUrl(builderField("base-url")?.value) === normalizeUrl(api.baseUrl)) &&
      !String(builderField("api-key")?.value || "").trim();
  };
  const usePersonalForBuilder = () => {
    if (!builderField("builder-view")?.classList.contains("active") || !canUsePersonal()) return false;
    const index = personalPresetIndex();
    const preset = App.modelPresets[index];
    const api = personalApi;
    const provider = builderField("api-type"), modelSelect = builderField("model-select");
    const model = builderField("model-id"), endpoint = builderField("base-url"), key = builderField("api-key");
    const protocol = builderField("bao-builder-discovery-protocol");
    if (!provider || !modelSelect || !model || !endpoint || !key || !protocol ||
        !Array.from(provider.options).some(option => option.value === preset.provider)) return false;
    clearBuilderPersonal();
    provider.value = preset.provider;
    provider.dispatchEvent(new Event("change", { bubbles: true }));
    if (!Array.from(modelSelect.options).some(option => option.value === String(index))) return false;
    modelSelect.value = String(index);
    modelSelect.dispatchEvent(new Event("change", { bubbles: true }));
    model.value = api.model;
    endpoint.value = api.baseUrl;
    protocol.value = api.protocol;
    if (api.local) {
      const target = localEndpoint(api.baseUrl, api.protocol);
      const localUrl = builderField("bao-lm-endpoint");
      const manual = builderField("bao-lm-model-manual");
      if (!target || !localUrl || !manual) return false;
      localUrl.value = target.baseUrl;
      endpoint.value = target.baseUrl;
      manual.value = api.model;
      const details = builderField("bao-lm-manual");
      if (details) details.open = true;
      const localModels = builderField("bao-lm-models");
      if (localModels) localModels.value = Array.from(localModels.options).some(option => option.value === api.model) ? api.model : "";
    }
    key.value = "";
    builderPersonal = { api, preset };
    if (!builderMatchesPersonal()) { clearBuilderPersonal(); return false; }
    key.dispatchEvent(new Event("input", { bubbles: true }));
    return builderMatchesPersonal();
  };
  // Scope the reference to the current builder. Do not retain a borrowed key
  // on a route edit, manual key entry, or a later story-opening journey.
  const builder = builderField("builder-view");
  const connectionFields = new Set(["api-type", "model-select", "model-id", "base-url",
    "bao-builder-discovery-protocol", "api-key", "bao-lm-endpoint", "bao-lm-model-manual", "bao-lm-models"]);
  const cancelBorrowOnEdit = event => {
    if (!builderPersonal || !connectionFields.has(event.target?.id)) return;
    // The synthetic input used for readiness refresh leaves the key empty.
    if (event.target.id === "api-key" && !event.isTrusted && !event.target.value && builderMatchesPersonal()) return;
    clearBuilderPersonal();
  };
  for (const name of ["input", "change"]) builder?.addEventListener(name, cancelBorrowOnEdit, true);
  // The local transport owner supplies its validated loopback configuration.
  const applyPersonalLocal = config => {
    if (!builderMatchesPersonal() || !builderPersonal.api.local || !config ||
        config.type !== "lmstudio" || config.route !== "local" || config.local !== true ||
        config.protocol !== "openai" || config.model !== builderPersonal.api.model ||
        !localEndpoint(config.baseUrl, config.protocol) ||
        !sameConnection(config, builderPersonal.api) || config.key !== "BAO_LOCAL_NO_AUTH") return config;
    return { ...config, key: builderPersonal.api.key };
  };
  const collectBeforePersonal = App.collectConfig.bind(App);
  App.collectConfig = function(...args) {
    const config = collectBeforePersonal(...args);
    if (builderMatchesPersonal() && !builderPersonal.api.local && config?.api && !config.api.key) {
      const api = builderPersonal.api;
      if (config.api.protocol === api.protocol && config.api.model === api.model &&
          normalizeUrl(config.api.baseUrl) === normalizeUrl(api.baseUrl) &&
          !["bao-credits","lmstudio"].includes(config.api.type)) config.api.key = api.key;
    }
    return config;
  };
  if (typeof App.wrapShowView === "function") App.wrapShowView("yoruos:personal-builder-reference", function(next, view, ...args) {
    if (view !== "builder") clearBuilderPersonal();
    return next(view, ...args);
  });
  if (builder) new MutationObserver(() => {
    if (!builder.classList.contains("active")) clearBuilderPersonal();
  }).observe(builder, { attributes: true, attributeFilter: ["class"] });
  const close = (restore = true) => {
    const backdrop = document.getElementById("bao-chat-api-backdrop");
    if (!backdrop) return;
    const personal = backdrop.dataset.personal === "1";
    if (personal && backdrop.open) backdrop.close();
    const returnTo = backdrop.__baoReturnTo;
    backdrop.remove();
    if (personal) {
      const trigger = personalReturnFocus;
      personalReturnFocus = null;
      if (trigger?.isConnected && trigger.closest("#me-view.active")) trigger.focus({ preventScroll: true });
    }
    if (restore !== false && typeof returnTo === "function") { returnTo(); return true; }
    return false;
  };
  const closePersonal = () => {
    if (document.getElementById("bao-chat-api-backdrop")?.dataset.personal === "1") close(false);
  };

  const openEditor = (personal = false, returnFocus = null, options = {}) => {
    if (personal ? !document.querySelector("#me-view.active") : (!App.activeCharacter || !GameState.current)) return false;
    close(false);
    if (personal) personalReturnFocus = returnFocus;
    const api = personal ? (personalApi || {}) : (App.config?.api || {});
    const allPresets = (App.modelPresets || []).filter(p => !personal ||
      (p.provider !== "bao-credits" && p.route !== "bao-credits"));
    const hostedProvider = window.BAOCreditsPilot?.provider || "bao-credits";
    const isHostedPreset = preset => preset?.provider === hostedProvider;
    let presets = allPresets;
    const initialHosted = !personal && (api.type === hostedProvider || api.route === hostedProvider ||
      Boolean(window.BAOCreditsPilot?.isAccountConnection?.(api)));
    const editorHasKey = () => personal ? Boolean(api.key) : hasKey();
    const localExisting = Boolean(localEndpoint(api.baseUrl, api.protocol || "openai"));
    const keyPlaceholder = localExisting
      ? "本機服務預設免填；有啟用 Token 再填"
      : (editorHasKey() ? "留空會維持目前金鑰（相同連線）" : "貼上自己的連線金鑰");
    let exactIndex = presets.findIndex(p => p.protocol === api.protocol && p.model === api.model &&
      String(p.base_url || "").replace(/\/+$/, "") === String(api.baseUrl || "").replace(/\/+$/, ""));
    if (exactIndex < 0 && window.BAOCreditsPilot?.isAccountConnection?.(api)) {
      exactIndex = presets.findIndex(p => p.provider === window.BAOCreditsPilot.provider && p.model === api.model);
    }
    const backdrop = document.createElement(personal ? "dialog" : "div");
    backdrop.id = "bao-chat-api-backdrop";
    if (personal) {
      backdrop.dataset.personal = "1";
      backdrop.setAttribute("aria-labelledby", "bao-chat-api-title");
    }
    backdrop.innerHTML = `<section class="bao-chat-api-dialog"${personal ? "" : ' role="dialog" aria-modal="true" aria-labelledby="bao-chat-api-title"'}>
      <header><h2 id="bao-chat-api-title">${personal ? "我的模型連線" : "目前故事的模型連線"}</h2><div class="bao-chat-api-head-actions"><button type="button" data-api-help aria-label="模型連線說明" aria-expanded="false" aria-controls="bao-chat-api-intro">?</button><button type="button" data-api-close aria-label="關閉設定">×</button></div></header>
      <p id="bao-chat-api-intro" class="bao-chat-api-intro">${personal ? "設定本頁的自備 API 或本機連線，不會變更目前故事，也不會測試連線。重新整理後需重新設定。" : "直接為目前故事連接或更換模型。故事、對話、記憶與世界狀態都不會重置。"}</p>
      ${!personal && isRetiredMiMo(api.model) ? `<p class="bao-chat-api-retired" role="status">目前故事使用 MiMo V2.5 舊模型。小米官方已停止接受舊 Model ID；OpenRouter 舊路由可能仍有第三方供應。建議從下方選擇 MiMo V2.6 Flash，按「套用到目前故事」才會更換，對話與記憶不會重置。</p>` : ""}
      <form id="${personal ? "bao-personal-api-form" : "bao-chat-api-form"}" autocomplete="off">
        <label${personal ? " hidden" : ""}>連線方式<select name="connectionMode">${personal ? "" : '<option value="hosted">夜灣燈火</option>'}<option value="byok">自備 API／本機模型</option></select></label>
        <label>模型<select name="preset"><option value="custom">自訂／保留現有連線</option>${presets.map((p, i) =>
          `<option value="${i}">${escape(p.provider_label || p.provider || "API")} · ${escape(p.label || p.model || "自訂模型")}</option>`).join("")}</select></label>
        <label>連線金鑰（API Key）<input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="${keyPlaceholder}"></label>
        <details class="bao-chat-api-advanced">
          <summary>進階連線設定</summary>
          <div class="bao-chat-api-advanced-body">
            <label>連線格式（Protocol）<select name="protocol"><option value="openai">OpenAI-compatible</option><option value="anthropic">Anthropic</option><option value="gemini">Gemini</option></select></label>
            <label>模型代號（Model ID）<input name="model" required placeholder="例如：gemini-2.5-flash" autocomplete="off"></label>
            <label>連線網址（Base URL）<input name="baseUrl" required placeholder="https://..." autocomplete="off" spellcheck="false"></label>
          </div>
        </details>
        <p class="bao-chat-api-hint">API Key 只保留在目前開啟的頁面記憶體，不寫入故事存檔或備份。</p>
        <p class="bao-chat-api-error" role="status" aria-live="polite"></p>
        <footer>${personal ? '<button type="button" class="secondary" data-personal-api-clear>清除本頁設定</button>' : '<button type="button" class="secondary" data-api-test>測試連線（可能計費）</button>'}<button type="submit" class="primary">${personal ? "保存本頁設定" : "套用到目前故事"}</button></footer>
      </form>
    </section>`;
    backdrop.__baoReturnTo = personal ? options.returnTo : window.BAOChatToolNavigation?.claimParent?.();
    document.body.appendChild(backdrop);
    window.BAOBackNavigation?.track(backdrop, close);
    const form = backdrop.querySelector("form");
    const error = backdrop.querySelector(".bao-chat-api-error");
    const field = name => form.elements.namedItem(name);
    field("preset").value = exactIndex < 0 ? "custom" : String(exactIndex);
    field("protocol").value = api.protocol || "openai";
    field("model").value = api.model || "";
    field("baseUrl").value = displayBaseUrl(api.baseUrl, api.protocol || "openai");
    const advanced = backdrop.querySelector(".bao-chat-api-advanced");
    const syncAdvanced = () => {
      const selected = presets[Number(field("preset").value)];
      const needsManual = field("preset").value === "custom" || !selected || !selected.model || !selected.base_url || selected.route === "custom";
      if (needsManual && advanced) advanced.open = true;
    };
    if (exactIndex < 0 && advanced) advanced.open = true;
    const setError = message => { error.textContent = message || ""; };
    const hint = backdrop.querySelector(".bao-chat-api-hint");
    const noAuthMarker = () => window.BAOLMStudioCore?.NO_AUTH || "BAO_LOCAL_NO_AUTH";
    const personalType = (raw, protocol, model) => {
      if (localEndpoint(raw, protocol)) return "lmstudio";
      const selected = presets[Number(field("preset").value)];
      return selected && selected.protocol === protocol && normalizeUrl(selected.base_url) === normalizeUrl(raw) && selected.model === model
        ? (selected.provider || "custom") : "custom";
    };
    const personalMatches = (raw, protocol, model) => sameConnection(api, { baseUrl: raw, protocol }) &&
      api.type === personalType(raw, protocol, model);
    const syncConnectionHint = () => {
      if (field("connectionMode").value === "hosted") {
        if (hint) hint.textContent = "使用帳號燈火計費；模型由夜灣連接，無須填寫 API Key。";
        return;
      }
      const protocol = field("protocol").value;
      const rawBaseUrl = field("baseUrl").value.trim();
      const target = localEndpoint(rawBaseUrl, protocol);
      if (target) {
        field("key").placeholder = "本機服務預設免填；有啟用 Token 再填";
        if (hint) hint.textContent = "本機 OpenAI-compatible 連線可免 API Key；僅允許 localhost、127.0.0.1 或 ::1 的 HTTP /v1。";
        return;
      }
      const canReuse = !initialHosted && (personal ? personalMatches(rawBaseUrl, protocol, field("model").value.trim()) : sameConnection(api, { baseUrl: rawBaseUrl, protocol })) &&
        String(api.key || "").trim() && String(api.key || "").trim() !== noAuthMarker();
      field("key").placeholder = canReuse ? "留空會維持目前金鑰（相同連線）" : "貼上自己的連線金鑰";
      if (hint) hint.textContent = "API Key 只保留在目前開啟的頁面記憶體，不寫入故事存檔或備份。";
    };
    const currentInput = () => {
      if (field("connectionMode").value === "hosted") {
        if (personal) throw new Error("夜灣燈火仍由帳號與故事管理。");
        const selected = presets[Number(field("preset").value)];
        if (!isHostedPreset(selected)) throw new Error("請選擇可用的夜灣燈火模型。");
        const candidate = {
          ...api, type: selected.provider, route: selected.route,
          protocol: selected.protocol, model: selected.model,
          baseUrl: selected.base_url, key: "", local: false,
          cacheMode: selected.cache || "unknown", explicitCacheModel: "",
          cacheEnabled: App.config?.memory?.cache !== false
        };
        if (!window.BAOCreditsPilot?.prepareAccountConfig?.(candidate)) {
          throw new Error("請先登入夜灣帳號，再使用夜灣燈火。");
        }
        return candidate;
      }
      const model = field("model").value.trim();
      const rawBaseUrl = field("baseUrl").value.trim();
      const protocol = field("protocol").value;
      const enteredKey = field("key").value.trim();
      if (!model || !rawBaseUrl) throw new Error("請填寫模型代號（Model ID）與連線網址（Base URL）。");
      const localTarget = localEndpoint(rawBaseUrl, protocol);
      if (!localTarget && !/^https:\/\/[^\s]+$/i.test(rawBaseUrl)) {
        throw new Error("請使用有效的 HTTPS 連線網址；本機 OpenAI-compatible 服務可使用 http://127.0.0.1 或 http://localhost 的 /v1。");
      }
      if (personal && (enteredKey === "__YORUBAY_ACCOUNT__" || /^yb_s_/.test(enteredKey))) throw new Error("請輸入自己的 API Key。");
      if (personal && !localTarget) {
        let url;
        try { url = new URL(rawBaseUrl); } catch {}
        if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
            url.hostname.toLowerCase() === "api.yorubay.com") {
          throw new Error("請使用不含帳密、查詢參數或片段的自備 HTTPS 網址；燈火使用原帳號入口。");
        }
        if (enteredKey === noAuthMarker()) throw new Error("請輸入自己的 API Key。");
      }
      const baseUrl = localTarget?.chatUrl || rawBaseUrl;
      const connection = { baseUrl, protocol };
      const previousKey = !initialHosted && (personal ? personalMatches(rawBaseUrl, protocol, model) : sameConnection(api, connection)) ? String(api.key || "").trim() : "";
      const key = enteredKey || previousKey || (localTarget ? noAuthMarker() : "");
      const selected = presets[Number(field("preset").value)];
      const matchingPreset = selected && selected.protocol === protocol &&
        String(selected.base_url || "").replace(/\/+$/, "") === rawBaseUrl.replace(/\/+$/, "") &&
        selected.model === model ? selected : null;
      const explicitCache = !localTarget && matchingPreset &&
        (matchingPreset.explicit_cache === true || (matchingPreset.route === "official" && protocol === "anthropic" && matchingPreset.cache === "explicit"));
      const candidate = {
        ...api,
        type: localTarget ? "lmstudio" : (matchingPreset?.provider || "custom"),
        protocol, model, baseUrl, key,
        route: localTarget ? "local" : (matchingPreset?.route || "custom"),
        local: Boolean(localTarget),
        cacheMode: localTarget ? "unknown" : (explicitCache ? "explicit" : (matchingPreset?.cache || "unknown")),
        explicitCacheModel: explicitCache ? model : "",
        cacheEnabled: personal || App.config?.memory?.cache !== false
      };
      if (!localTarget && window.BAOCreditsPilot?.isAccountConnection?.(candidate)) {
        throw new Error("使用帳號燈火時，請將連線方式切換為「夜灣燈火」。");
      }
      if (!candidate.key) throw new Error("請輸入這個模型服務的連線金鑰（API Key）。");
      return candidate;
    };
    const syncMode = () => {
      const hosted = field("connectionMode").value === "hosted";
      presets = allPresets.filter(p => isHostedPreset(p) === hosted);
      field("preset").innerHTML = (hosted ? "" : '<option value="custom">自訂／保留現有連線</option>') +
        presets.map((p, i) => `<option value="${i}">${hosted ? "" : `${escape(p.provider_label || p.provider || "API")} · `}${escape(p.label || p.model || "自訂模型")}</option>`).join("");
      const matching = presets.findIndex(p => p.model === api.model &&
        (hosted || (p.protocol === api.protocol && normalizeUrl(p.base_url) === normalizeUrl(api.baseUrl))));
      field("preset").value = matching >= 0 ? String(matching) : hosted && presets.length ? "0" : hosted ? "" : "custom";
      field("key").value = "";
      field("key").closest("label").hidden = hosted;
      advanced.hidden = hosted;
      for (const name of ["key", "protocol", "model", "baseUrl"]) field(name).disabled = hosted;
      if (hosted) {
        const selected = presets[Number(field("preset").value)];
        field("protocol").value = selected?.protocol || "openai";
        field("model").value = selected?.model || "";
        field("baseUrl").value = selected?.base_url || "";
      } else {
        // Never turn a Hosted session/endpoint into an editable BYOK connection.
        field("protocol").value = initialHosted ? "openai" : api.protocol || "openai";
        field("model").value = initialHosted ? "" : api.model || "";
        field("baseUrl").value = initialHosted ? "" : displayBaseUrl(api.baseUrl, api.protocol || "openai");
        syncAdvanced();
      }
      setError(hosted && !presets.length ? "目前沒有可用的夜灣燈火模型，請稍後重試。" : "");
      syncConnectionHint();
    };
    field("connectionMode").value = initialHosted ? "hosted" : "byok";
    field("connectionMode").addEventListener("change", syncMode);
    syncMode();
    const changedConnection = () => {
      if (personal) field("key").value = "";
      syncConnectionHint();
    };
    field("baseUrl").addEventListener("input", changedConnection);
    field("protocol").addEventListener("change", changedConnection);
    if (personal) field("model").addEventListener("input", syncConnectionHint);
    field("preset").addEventListener("change", () => {
      if (personal) field("key").value = "";
      const selected = presets[Number(field("preset").value)];
      if (field("preset").value !== "custom" && selected) {
        field("protocol").value = selected.protocol || "openai";
        field("model").value = selected.model || "";
        field("baseUrl").value = selected.base_url || "";
        setError("");
      }
      syncAdvanced();
      syncConnectionHint();
    });
    backdrop.querySelector("[data-api-close]").onclick = close;
    backdrop.querySelector("[data-api-help]")?.addEventListener("click", event => {
      const dialog = event.currentTarget.closest(".bao-chat-api-dialog");
      const open = !dialog?.classList.contains("bao-chat-api-help-open");
      dialog?.classList.toggle("bao-chat-api-help-open", open);
      event.currentTarget.setAttribute("aria-expanded", open ? "true" : "false");
    });
    backdrop.addEventListener("click", event => { if (event.target === backdrop) close(); });
    if (personal) {
      backdrop.addEventListener("cancel", event => { event.preventDefault(); close(); });
      backdrop.querySelector("[data-personal-api-clear]").addEventListener("click", () => {
        personalApi = null;
        clearBuilderPersonal();
        close(false);
      });
    }
    form.addEventListener("submit", event => {
      event.preventDefault();
      try {
        const next = currentInput();
        if (personal) {
          clearBuilderPersonal();
          personalApi = { type: next.type, route: next.route, protocol: next.protocol, model: next.model,
            baseUrl: next.baseUrl, key: next.key, local: next.local, cacheMode: next.cacheMode,
            explicitCacheModel: next.explicitCacheModel };
          close(false);
          return;
        }
        const wasOffline = Boolean(App.config?.offlineWorldPreview);
        App.config.api = next;
        App.config.demoMode = false;
        if (wasOffline) App.config.offlineWorldPreview = false;
        if (GameState.current) GameState.current.config = App.config;
        if (wasOffline) App.renderChatShell(false);
        const modelLabel = document.getElementById("chat-model");
        if (modelLabel) modelLabel.textContent = next.model;
        const input = document.getElementById("user-input");
        if (wasOffline && input) input.placeholder = "輸入你的行動或台詞…";
        App.saveStory?.(false);
        status();
        // Message tools may have been rendered while the story had no usable AI
        // connection. Rebuild only those controls so they immediately reflect the
        // new connection without resetting story state or scroll position.
        window.BAOStoryReader?.refreshTools?.();
        if (!close()) input?.focus();
      } catch (cause) { setError(cause.message || "模型連線設定無效。"); }
    });
    if (!personal) backdrop.querySelector("[data-api-test]").onclick = async event => {
      const button = event.currentTarget;
      try {
        const candidate = currentInput();
        if (typeof API?.test !== "function") throw new Error("目前不支援連線測試，仍可儲存設定後實際聊天。");
        button.disabled = true;
        setError("測試連線中，可能產生模型費用……");
        await API.test(candidate);
        setError("連線測試成功。請按「套用到目前故事」保存本次設定。");
      } catch (cause) { setError(`連線測試失敗：${cause.message || cause}`); }
      finally { button.disabled = false; }
    };
    if (personal) backdrop.showModal();
    field(personal ? "preset" : (initialHosted ? "preset" : (hasKey() ? "model" : "key"))).focus();
    return true;
  };
  const open = () => openEditor();
  const openPersonal = (returnFocus, options) => openEditor(true, returnFocus, options);

  const restore = save => {
    if (!save) { alert("目前沒有存檔。"); return false; }
    const previous = App.config?.api || {};
    if (!Storage.restoreStory(save)) { alert("無法讀取這份存檔，角色資料可能已變更。"); return false; }
    App.config.api = App.config.api || {};
    if (sameConnection(previous, App.config.api) && previous.key && !save.config?.demoMode) {
      App.config.api.key = previous.key;
    }
    window.BAOCreditsPilot?.prepareAccountConfig?.(App.config.api);
    inheritPersonalForStory(App.config);
    if (GameState.current) GameState.current.config = App.config;
    App.renderChatShell(false);
    App.showView("chat");
    status();
    // Reading a restored remote BYOK story does not require a credential.
    // Keep hosted, local, retired-model and special offline reconnection
    // behavior; separate helper credentials retain their own restore guard.
    const api = App.config.api;
    const hosted = api.type === "bao-credits" || api.route === "bao-credits" ||
      Boolean(window.BAOCreditsPilot?.isAccountConnection?.(api));
    const local = api.type === "lmstudio" || api.route === "local" || api.local === true ||
      Boolean(localEndpoint(api.baseUrl, api.protocol));
    const needsImmediateConnection = hosted || local || App.config.offlineWorldPreview ||
      isRetiredMiMo(api.model) || window.BAOStoryHelperReconnect?.missing?.(App.config);
    if (!save.config?.demoMode && ((!hasKey() && needsImmediateConnection) || isRetiredMiMo(api.model))) open();
    return true;
  };

  const installEntries = () => {
    const main = document.querySelector("#chat-view .chat-main");
    if (main && !document.getElementById("bao-chat-api-toolbar")) {
      const toolbar = document.createElement("div");
      toolbar.id = "bao-chat-api-toolbar";
      toolbar.innerHTML = '<span data-bao-api-status aria-live="polite"></span><button type="button" class="secondary" data-bao-api-open>模型連線／切換模型</button>';
      main.querySelector("#chat-stream")?.before(toolbar);
      toolbar.querySelector("button").onclick = open;
    }
    const aside = document.querySelector("#chat-view aside");
    if (aside && !document.getElementById("bao-chat-api-aside")) {
      const button = document.createElement("button");
      button.type = "button";
      button.id = "bao-chat-api-aside";
      button.className = "secondary";
      button.textContent = "模型連線／切換模型";
      button.onclick = open;
      aside.querySelector("#save-slot-button")?.before(button);
    }
    status();
  };

  if (!document.getElementById("bao-chat-api-styles")) {
    const styles = document.createElement("style");
    styles.id = "bao-chat-api-styles";
    styles.textContent = `
      #bao-chat-api-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;border:1px solid #41465c;border-radius:12px;margin:0 0 10px;background:#202431}
      #bao-chat-api-toolbar [data-bao-api-status]{font-size:13px;overflow-wrap:anywhere;color:#d6e7d7}
      #bao-chat-api-toolbar [data-connected="false"]{color:#ffd7a0}
      #bao-chat-api-toolbar button{width:auto;min-height:38px}
      #bao-chat-api-backdrop[data-personal="1"]{box-sizing:border-box;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0}
      #bao-chat-api-backdrop[data-personal="1"] .bao-chat-api-dialog{box-sizing:border-box;background:var(--yoru-card,#20232d);color:var(--yoru-text,#f4f4fa)}
      #bao-chat-api-backdrop[data-personal="1"] .bao-chat-api-intro{display:block}
      #bao-chat-api-backdrop[data-personal="1"] footer button{min-height:44px}
      #bao-chat-api-backdrop{position:fixed;inset:0;z-index:10020;display:flex;align-items:center;justify-content:center;overflow-y:auto;padding:16px;background:rgba(0,0,0,.78)}
      .bao-chat-api-dialog{width:min(100%,540px);max-height:calc(100dvh - 32px);overflow-y:auto;padding:clamp(18px,4vw,28px);background:#20232d;color:#f4f4fa;border:1px solid #62677a;border-radius:18px;box-shadow:0 16px 52px #0008}
      .bao-chat-api-dialog header,.bao-chat-api-dialog footer{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
      .bao-chat-api-head-actions{display:flex;align-items:center;gap:6px}.bao-chat-api-dialog header h2{margin:0;font-size:22px}.bao-chat-api-dialog header button{font-size:27px;line-height:1;color:inherit;border:0;background:none;cursor:pointer}.bao-chat-api-dialog header [data-api-help]{display:none;width:34px;height:34px;border:1px solid #4c5365;border-radius:10px;background:#171a23;font-size:15px;font-weight:800}
      .bao-chat-api-dialog p{font-size:14px;line-height:1.6;color:#d4d7e4}
      .bao-chat-api-dialog .bao-chat-api-retired{border:1px solid #9b7549;border-radius:10px;padding:10px 12px;color:#ffe3b3;background:#382a203d}
      .bao-chat-api-dialog [hidden]{display:none!important}.bao-chat-api-dialog form{display:grid;gap:12px}.bao-chat-api-dialog label{display:grid;gap:5px;font-size:14px}
      .bao-chat-api-dialog input,.bao-chat-api-dialog select{box-sizing:border-box;width:100%;min-width:0;padding:10px;border:1px solid #697086;border-radius:8px;background:#141720;color:#fff;font:inherit}
      .bao-chat-api-advanced{border:1px solid #454b5d;border-radius:12px;background:#171a23}
      .bao-chat-api-advanced>summary{cursor:pointer;padding:11px 13px;color:#c9c6d2;font-size:13px}
      .bao-chat-api-advanced-body{display:grid;gap:11px;padding:0 12px 12px}
      .bao-chat-api-dialog .bao-chat-api-hint{margin:0;color:#c1c8d7}.bao-chat-api-dialog .bao-chat-api-error{min-height:1.5em;margin:0;color:#ffcc93}
      .bao-chat-api-dialog footer button{min-height:42px;flex:1 1 180px}
      @media(max-width:700px){#bao-chat-api-toolbar{margin:8px 0;padding:8px 10px}#bao-chat-api-toolbar button{flex:1 1 auto}#bao-chat-api-backdrop{align-items:flex-end;padding:0}.bao-chat-api-dialog{width:100%;max-height:94dvh;padding:11px 10px calc(14px + env(safe-area-inset-bottom));border-radius:22px 22px 0 0}.bao-chat-api-dialog header{gap:8px;margin-bottom:4px}.bao-chat-api-dialog header h2{font-size:18px}.bao-chat-api-dialog header [data-api-help]{display:inline-grid;place-items:center}.bao-chat-api-dialog header [data-api-close]{font-size:23px}.bao-chat-api-intro{display:none;margin:4px 0 8px!important;font-size:11px!important;line-height:1.45!important}.bao-chat-api-dialog.bao-chat-api-help-open .bao-chat-api-intro{display:block}.bao-chat-api-dialog form{gap:9px}.bao-chat-api-dialog label{gap:4px;font-size:12px}.bao-chat-api-dialog input,.bao-chat-api-dialog select{padding:9px;font-size:12px}.bao-chat-api-advanced>summary{padding:9px 10px;font-size:12px}.bao-chat-api-advanced-body{gap:8px;padding:0 9px 9px}.bao-chat-api-dialog .bao-chat-api-hint{font-size:10.5px;line-height:1.45}.bao-chat-api-dialog .bao-chat-api-error{font-size:10.5px;min-height:1.2em}.bao-chat-api-dialog footer{position:sticky;bottom:calc(-14px - env(safe-area-inset-bottom));z-index:2;display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:0 -10px calc(-14px - env(safe-area-inset-bottom));padding:9px 10px max(12px,env(safe-area-inset-bottom));background:#20232df2;border-top:1px solid #454b5d;backdrop-filter:blur(10px)}.bao-chat-api-dialog footer button{min-width:0;min-height:40px;padding:7px 8px;font-size:11px}}`;
    document.head.appendChild(styles);
  }

  App.resumeSavedStory = () => restore(Storage.loadStory());
  const chatApiShellWrapper = function(next, ...args) {
    const result = next(...args);
    installEntries();
    return result;
  };
  if (typeof App.wrapRenderChatShell === "function") {
    App.wrapRenderChatShell("chat-api-settings:entries", chatApiShellWrapper);
  } else {
    // Compatibility fallback for a mixed-cache page where chat-api-settings is newer than app.js.
    const originalRender = App.renderChatShell.bind(App);
    App.renderChatShell = (...args) => chatApiShellWrapper.call(App, originalRender, ...args);
  }
  const sendGateWrapper = function(next, ...args) {
    if (!hasKey() && inheritPersonalForStory(App.config)) {
      if (GameState.current) GameState.current.config = App.config;
      status();
      window.BAOStoryReader?.refreshTools?.();
    }
    if (App.config?.offlineWorldPreview || (!App.config?.demoMode && !hasKey())) {
      open();
      return Promise.resolve();
    }
    return next(...args);
  };
  if (typeof App.wrapSendMessage === "function") {
    App.wrapSendMessage("chat-api-settings:connection-gate", sendGateWrapper);
  } else {
    // Compatibility fallback for a mixed-cache page where chat-api-settings is newer than app.js.
    const originalSend = App.sendMessage.bind(App);
    App.sendMessage = (...args) => sendGateWrapper(originalSend, ...args);
  }
  installEntries();
  window.BAOChatAPISettings = { open, restore, refresh: status, openPersonal, closePersonal, hasPersonal,
    canUsePersonal, personalMediaCapabilities, usePersonalForBuilder, hasBuilderPersonal: builderMatchesPersonal, applyPersonalLocal };
})();

(() => {
  "use strict";
  if (window.BAOStoryControlCenter || !window.App || !window.BAOStoryControlCore) return;

  const core = window.BAOStoryControlCore;
  const esc = value => App.escapeHTML(String(value ?? ""));
  const close = () => window.BAOChatToolNavigation?.closeDrawer?.();

  const ensureStyles = () => {
    if (document.querySelector('link[href^="css/story-control-center.css"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "css/story-control-center.css?v=5";
    document.head.appendChild(link);
  };

  const routeLabel = api => {
    if (window.BAOCreditsPilot?.isAccountReady?.(api)) return "夜灣燈火";
    const base = String(api?.baseUrl || api?.base_url || "");
    if (/localhost|127\.0\.0\.1|\[?::1\]?/i.test(base)) return "本機模型";
    if (api?.key) return "自己的模型連線";
    return "";
  };

  const snapshot = () => {
    const config = App.config || {};
    const api = config.api || {};
    const hosted = api.type === "bao-credits" || api.route === "bao-credits"
      || Boolean(window.BAOCreditsPilot?.isAccountConnection?.(api));
    const outputCap = window.BAOCostControl?.outputCapFor?.(api) ?? (hosted ? 8192 : 32768);
    const refs = window.BAOStoryLibrary?.refs?.() || {};
    const memoryDiag = window.Chat?.memoryDiagnostics?.(config) || {
      totalRounds: window.Chat?.turnCount?.() || 0,
      coveredRounds: 0,
      pendingRounds: 0,
      hasSummary: Boolean(window.Chat?.summary),
      health: {}
    };
    let notes = [];
    try { notes = window.BAOMemoryWorkbench?.readSlots?.() || []; } catch (_) {}
    let statusConfig = {};
    try { statusConfig = window.BAOCharacterStatus?.configFor?.(App.activeCharacter) || {}; } catch (_) {}
    const narrativeState = window.BAONarrativeSettings?.inspect?.(config)?.prefs || config.narrative || window.BAONarrativeSettings?.get?.() || {};
    const narrativeStatus = window.BAONarrativeSettings?.statusLabel?.(narrativeState) || {};
    let extensions = { title: "故事擴充使用原始設定", detail: "世界、閱讀與顯示規則" };
    try {
      const info = window.BAOStoryExtensionsCenter?.summary?.();
      if (info) extensions = info;
    } catch (_) {}
    let quick = { title: "常用快捷指令", detail: "點一下填入，不會自動送出" };
    try {
      const info = window.BAOStoryQuickCommands?.summary?.();
      if (info) quick = { title: info.title, detail: info.detail };
    } catch (_) {}
    let context = { title: "尚無上下文資料", detail: "完成一輪回覆後會顯示目前輸入壓力" };
    try {
      const health = window.BAOContextHealth?.snapshot?.();
      if (health?.pressure) {
        const pct = health.pressure.percent === null || health.pressure.percent === undefined
          ? ""
          : " · " + health.pressure.percent.toFixed(health.pressure.percent >= 100 ? 0 : 0) + "%";
        context = {
          title: health.pressure.label + pct,
          detail: health.pressure.input === null || health.pressure.input === undefined
            ? health.memory?.title || "尚無模型服務用量資料"
            : Number(health.pressure.input).toLocaleString() + " tok 本輪輸入 · " + (health.memory?.title || "記憶正常")
        };
      }
    } catch (_) {}

    return {
      refs,
      stats: core.storyStats(window.Chat?.messages || [], refs),
      model: core.modelSummary(config.api || {}, routeLabel(config.api || {})),
      persona: core.personaSummary(config.persona || {}),
      memory: core.memorySummary(memoryDiag, Array.isArray(notes) ? notes.length : 0),
      tokens: core.tokenSummary(config, outputCap),
      context,
      status: core.statusSummary(statusConfig, window.BAOSceneHTML?.prefs?.status || "native"),
      extensions,
      narrative: core.narrativeSummary(narrativeStatus),
      instructions: { title: '自訂長期指令', detail: '設定 AI 應持續遵守的偏好' },
      quick
    };
  };

  const ACTIONS = {
    discussion() { window.BAOStoryDiscussion?.open?.(); },
    guide() { window.BAOMascot?.openGuide?.(); },
    token() {
      if (window.BAOChatExperienceRepairs?.openSettings) {
        window.BAOChatExperienceRepairs.openSettings();
      } else {
        const entry = document.getElementById("bao-chat-cost-open");
        if (entry) entry.click();
        else window.BAOFeedback?.notify?.("Token 與 Context 設定尚在載入，請稍後重試。", "error");
      }
    },
    model() { window.BAOChatAPISettings?.open?.(); },
    persona() { window.BAOStoryActors?.open?.("player"); },
    memory() { window.BAOMemoryWorkbench?.open?.(); },
    context() { window.BAOContextHealth?.open?.(); },
    timeline() { window.BAONPCTimeline?.open?.(); },
    status() { window.BAOCharacterStatusUI?.openSettings?.(); },
    extensions() { window.BAOStoryExtensionsCenter?.open?.(); },
    narrative() { window.BAONarrativeSettings?.open?.(); },
    instructions() { window.BAONarrativeSettings?.openInstructions?.(); },
    quick() { window.BAOStoryQuickCommands?.open?.(); },
    history() { window.BAOStoryHistory?.open?.(); },
    search() { void window.BAOOpenConversationSearch?.(); },
  };

  const card = (id, eyebrow, data, hint) => `
    <button type="button" class="story-control-card" data-story-control-action="${id}">
      <span class="story-control-card-label">${esc(eyebrow)}</span>
      <strong>${esc(data.title)}</strong>
      <small>${esc(data.detail)}</small>
      <span class="story-control-card-link">${esc(hint)} →</span>
    </button>`;

  const mount = host => {
    if (!GameState.current || !App.config) {
      window.BAOFeedback?.notify?.("先進入一個故事，再開啟故事總覽。", "error");
      return;
    }
    ensureStyles();
    const data = snapshot();
    const wrap = document.createElement("div");
    wrap.className = "story-control-content";
    const title = App.activeCharacter?.name || "目前故事";
    wrap.innerHTML = `
      <section class="story-control-panel story-control-embedded">
        <header class="story-control-head">
          <div>
            <div class="eyebrow">CONTROL CENTER</div>
            <h3 id="story-control-title">目前故事設定</h3>
            <p><b>${esc(title)}</b> · ${esc(data.stats.chapter)} · 約 ${data.stats.turns.toLocaleString()} 輪</p>
          </div>
          <div class="story-control-head-actions">
            <button type="button" class="story-control-help" data-story-control-help aria-label="故事總覽說明" aria-expanded="false" aria-controls="story-control-intro">?</button>

          </div>
        </header>
        <p class="story-control-intro" id="story-control-intro">遊玩留在「故事／舞臺」；模型、身份、記憶、指令與進階管理集中在這裡。連線金鑰、全站語言與其他帳號設定仍留在原本的安全入口。</p>
        <section class="story-control-section" aria-labelledby="story-control-primary-title">
          <div class="story-control-section-heading"><h3 id="story-control-primary-title">目前故事</h3><span>常用設定</span></div>
          <div class="story-control-grid story-control-primary">
            ${card("quick", "快捷指令", data.quick, "劇情引導與演繹校正")}
            ${card("narrative", "今晚的故事", data.narrative, "調整文風與篇幅")}
            ${card("discussion", "戲外討論", {title:"故事討論",detail:"獨立討論劇情，不會自動寫入正文或記憶"}, "打開討論")}
            ${card("model", "故事模型", data.model, "切換模型")}
            ${card("persona", "玩家身份", data.persona, "調整人物")}
            ${card("memory", "故事記憶", data.memory, "查看記憶")}
            ${card("status", "人物／世界狀態", data.status, "管理狀態")}
            ${card("token", "Token／Context 管理", data.tokens, "調整輸出與輸入預算")}
          </div>
        </section>
        ${window.BAOSettingsEffects?.render?.() || ""}
        ${window.BAOWorldDirector ? `<details class="settings-effects" data-world-director-review>
          <summary>世界事件與連續性審閱</summary>
          <div class="settings-effects-body" data-world-director-result></div>
        </details>` : ""}
        <details class="story-control-more">
          <summary>更多故事設定 <span>長期指令與進階管理</span></summary>
          <div class="story-control-grid story-control-secondary">
            ${card("instructions", "AI 與指令", data.instructions, "編輯長期指令")}
            ${card("context", "上下文狀態", data.context, "查看前情")}
            ${card("extensions", "故事擴充", data.extensions, "查看作用範圍")}
            ${card("timeline", "NPC 個別時間線", {title:"人物的經歷與日程",detail:"查看知情來源，安排離場活動"}, "查看時間線")}
          </div>
        </details>
        <footer class="story-control-footer">
          <button type="button" class="secondary" data-story-control-action="guide">包包帶路與使用協助</button>
          <button type="button" class="secondary" data-story-control-action="history">◇ 故事歷程與收藏</button>
          <button type="button" class="secondary" data-story-control-action="search">⌕ 搜尋這個故事</button>

        </footer>
      </section>`;
    host.appendChild(wrap);
    const worldReview = wrap.querySelector("[data-world-director-review]");
    worldReview?.addEventListener("toggle", () => {
      const body = worldReview.querySelector("[data-world-director-result]");
      body.replaceChildren();
      if (!worldReview.open) return;
      const review = window.BAOWorldDirector.review();
      const intro = document.createElement("p");
      intro.className = "settings-effects-intro";
      intro.textContent = review ? "核對最近一個完整回合的世界時鐘與原文來源。展開審閱只會讀取資料。"
        : "目前沒有可審閱的回合。完成一輪有世界時鐘的故事後，可在這裡查看。";
      body.append(intro);
      if (!review) return;
      const reasons = {
        "clock-regression": "世界時鐘往回移動，請核對本輪時間。",
        "pending-event-removed": "待處理的事件從排程中消失。",
        "closed-event-reopened": "已關閉的事件回到待處理。",
        "event-due-changed": "事件的期限發生變動。",
        "missing-completion-evidence": "排程已關閉，請核對原文是否交代結果。"
      };
      const rows = [
        ...review.candidates.map(item => ({...item, note: "已到排程時間，可審閱是否適合在目前場景處理。"})),
        ...review.warnings.map(item => ({...item, note: reasons[item.code]}))
      ];
      if (!rows.length) {
        intro.textContent = "最近一輪沒有可顯示的到期事件或連續性提醒。";
        return;
      }
      const list = document.createElement("ul");
      for (const {label, note, sourceNumbers} of rows) {
        const row = document.createElement("li");
        row.textContent = [label, note, sourceNumbers && `原文第 ${sourceNumbers.join("、")} 則`].filter(Boolean).join(" · ");
        list.append(row);
      }
      body.append(list);
    });
    // Disclosure is only visual; tool handlers and story settings stay unchanged.
    const level = window.YoruExperience?.get?.().level || "easy";
    wrap.querySelector(".story-control-more").open = level === "standard" || level === "pro";

    wrap.querySelector("[data-story-control-close]")?.addEventListener("click", close);
    wrap.querySelector("[data-story-control-help]")?.addEventListener("click", event => {
      const panel = event.currentTarget.closest(".story-control-panel");
      const open = !panel?.classList.contains("story-control-help-open");
      panel?.classList.toggle("story-control-help-open", open);
      event.currentTarget.setAttribute("aria-expanded", open ? "true" : "false");
    });
    wrap.addEventListener("click", event => { if (event.target === wrap) close(); });
    wrap.querySelectorAll("[data-story-control-action]").forEach(button => {
      button.addEventListener("click", () => {
        const action = ACTIONS[button.dataset.storyControlAction];
        if (!action) return;
        if (window.BAOChatToolNavigation?.launchChild) window.BAOChatToolNavigation.launchChild(action);
        else { close(); window.setTimeout(action, 0); }
      });
    });
    wrap.addEventListener("keydown", event => {
      if (event.key === "Escape") close();
    });

  };

  const open = (options={}) => {
    if(!GameState.current || !App.config)return;
    const existing=document.querySelector('#bao-chat-tool-drawer [data-story-settings-hub]');
    if(existing){
      window.BAOChatToolNavigation?.showView?.('overview');
      existing.open=true;
      if(options.effects)existing.querySelector('[data-settings-effects]')?.setAttribute('open','');
      const dialog=existing.closest('[role="dialog"]');
      dialog?.setAttribute('aria-label','故事總覽');
      dialog?.querySelector(':scope > header > button:last-child')?.setAttribute('aria-label','關閉故事總覽');
      existing.scrollIntoView({block:'start'});
      return;
    }
    window.BAOChatToolNavigation?.openDrawer?.({overview:true,...options});
  };

  const injectEntry = () => {
    const chat = document.getElementById("chat-view");
    if (!chat?.classList.contains("active")) return;
    const controls = document.getElementById("bao-surface-controls");
    const surfaceEntry = controls?.querySelector("#bao-surface-mode-toggle");
    if (surfaceEntry) {
      surfaceEntry.dataset.openStoryControl = "surface";
      chat.querySelectorAll('[data-open-story-control]:not(#bao-surface-mode-toggle)')
        .forEach(node => node.remove());
      return;
    }
    const host = controls || chat.querySelector(".chat-topline");
    if (!host || chat.querySelector("[data-open-story-control]")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary story-control-entry";
    button.dataset.openStoryControl = "true";
    button.textContent = controls ? "控制中心" : "☷ 控制中心";
    button.setAttribute("aria-label", "控制中心");
    button.title = "管理故事模型、身份、Token、Context、記憶與狀態";
    button.addEventListener("click", open);
    if (controls) {
      const tools = controls.querySelector("#bao-surface-mode-toggle");
      if (tools) controls.insertBefore(button, tools);
      else controls.appendChild(button);
    } else host.appendChild(button);
  };

  const storyControlShellWrapper = function(next, ...args) {
    const result = next(...args);
    window.setTimeout(injectEntry, 0);
    return result;
  };
  if (typeof App.wrapRenderChatShell === "function") {
    App.wrapRenderChatShell("story-control-center:entry", storyControlShellWrapper);
  } else {
    // Compatibility fallback for a mixed-cache page where story-control-center is newer than app.js.
    const originalRender = App.renderChatShell.bind(App);
    App.renderChatShell = (...args) => storyControlShellWrapper.call(App, originalRender, ...args);
  }

  const storyControlViewWrapper = function(next, view, ...args) {
    const result = next(view, ...args);
    if (view === "chat") window.setTimeout(injectEntry, 0);
    return result;
  };
  if (typeof App.wrapShowView === "function") {
    App.wrapShowView("story-control-center:entry", storyControlViewWrapper);
  } else {
    // Compatibility fallback for a mixed-cache page where story-control-center is newer than app.js.
    const originalShowView = App.showView.bind(App);
    App.showView = (view, ...args) => storyControlViewWrapper.call(App, originalShowView, view, ...args);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => window.setTimeout(injectEntry, 250));
  } else window.setTimeout(injectEntry, 250);

  window.BAOStoryControlCenter = Object.freeze({ open, close, snapshot, injectEntry, mount });
})();

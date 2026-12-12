// Share the pending load promise across enhancement chains. A <script> element
// inserted by this loader is not ready until its load event fires.
const baoScriptLoads = new Map();
const loadBAOScript = src => {
  const pending = baoScriptLoads.get(src);
  if (pending) return pending;
  // Parser-loaded scripts from index.html have already executed before site-ui.js.
  // Do not infer that dynamically inserted scripts are ready: those are in the map.
  if (document.querySelector(`script[src="${src}"]`)) return Promise.resolve();
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = error => { script.remove?.(); reject(error); };
    document.head.appendChild(script);
  }).catch(error => {
    // A failed script must not permanently block an explicit retry.
    baoScriptLoads.delete(src);
    throw error;
  });
  baoScriptLoads.set(src, promise);
  return promise;
};

// Preload only the next few downloads. Each script still executes after its
// predecessors, so a failed required script cannot install later wrappers.
const loadBAOSequence = async sources => {
  const preloads = new Map();
  const preload = src => {
    if (typeof src !== "string" || preloads.has(src) || baoScriptLoads.has(src)) return;
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "script";
    link.href = src;
    link.fetchPriority = "low";
    preloads.set(src, link);
    document.head.appendChild(link);
  };
  try {
    for (let index = 0; index < sources.length; index++) {
      sources.slice(index + 1, index + 4).forEach(preload);
      const source = sources[index];
      if (typeof source === "string") await loadBAOScript(source);
      else await source();
      preloads.get(source)?.remove();
      preloads.delete(source);
    }
  } finally {
    preloads.forEach(link => link.remove());
  }
};

window.BAOEnsureGuide = () => loadBAOScript("js/bao-guide.js?v=4").then(() => {
  if (!window.BAOGuide) throw new Error("The player guide did not initialize");
  return window.BAOGuide;
});

const STORY_LIBRARY_SRC = "js/story-library.js?v=16";
// The policy guard must be active even when the optional cost UI chain fails.
const providerPolicyReady = loadBAOScript("js/provider-policy-guard.js?v=1");
window.BAOEnsureStoryLibrary = () => {
  if (window.BAOStoryLibrary) return Promise.resolve(window.BAOStoryLibrary);
  return loadBAOScript(STORY_LIBRARY_SRC).then(() => {
    if (!window.BAOStoryLibrary) throw new Error("故事書庫程式未完成初始化，請重新整理頁面。");
    return window.BAOStoryLibrary;
  }).catch(error => {
    if (error instanceof Error && error.message.includes("故事書庫")) throw error;
    throw new Error("故事書庫模組載入失敗。請按「重新讀取」再試；不要清除瀏覽器網站資料。");
  });
};

// Failure isolation for optional UI tools; never mark the world engine as
// healthy after a failed dependency. Keep diagnostics in memory only.
const baoExtensionHealth = { world: "loading", story: "loading", optional: {} };
window.BAOExtensionLoadHealth = Object.freeze({
  snapshot: () => ({
    world: baoExtensionHealth.world,
    story: baoExtensionHealth.story,
    optional: { ...baoExtensionHealth.optional }
  })
});
const loadBAOOptionalGroup = (name, sources) =>
  loadBAOSequence(sources)
    .then(() => { baoExtensionHealth.optional[name] = "ready"; })
    .catch(err => {
      baoExtensionHealth.optional[name] = "unavailable";
      console.warn(`YoruBay optional ${name} is unavailable:`, err);
    });

// A tool starts with its first route or user action. Concurrent users share
// one pending load and a failed download can be tried again.
const onDemandBAOGroup = (name, sources) => {
  let pending;
  return () => {
    if (!pending) pending = loadBAOOptionalGroup(name, sources).then(() => {
      const ready = baoExtensionHealth.optional[name] === "ready";
      if (!ready) pending = undefined;
      return ready;
    });
    return pending;
  };
};
const ensureConversationSearch = onDemandBAOGroup("conversation-search", [
  "js/conversation-search-core.js?v=4", "js/conversation-search.js?v=6"
]);
const ensureInspirationCopy = onDemandBAOGroup("inspiration-copy", ["js/inspiration-copy.js?v=2"]);
const ensureAuthorDiagnostics = onDemandBAOGroup("author-diagnostics", ["js/author-diagnostics.js?v=1"]);
const ensureBasicCardCheck = onDemandBAOGroup("basic-card-check", ["js/character-readiness.js?v=1"]);
window.BAOEnsureAuthorDiagnostics = async () => await ensureAuthorDiagnostics() ? window.BAOAuthorDiagnostics : null;

const warnWorldUnavailable = () => window.BAOFeedback?.notify?.(
  "人物和世界暫時無法更新。請重新整理再繼續。",
  "error"
);
const reportWorldFailure = err => {
  baoExtensionHealth.world = "unavailable";
  console.warn("YoruBay world-state extensions are unavailable:", err);
  // Use the existing view wrapper so a later Start/Resume shows the warning.
  if (typeof App !== "undefined" && typeof App.wrapShowView === "function") {
    App.wrapShowView("site-ui:world-loading-warning", (next, view, ...args) => {
      const result = next(view, ...args);
      if (view === "chat") warnWorldUnavailable();
      return result;
    });
  }
  if (document.getElementById("chat-view")?.classList.contains("active")) warnWorldUnavailable();
};

const warnStoryUnavailable = () => {
  const loading = baoExtensionHealth.story === "loading";
  return notifyPlayer(
    loading
      ? "故事還在準備。等一下再送一次。"
      : "這次沒有送出。請重新整理再試。",
    "error"
  );
};
const reportStoryFailure = err => {
  baoExtensionHealth.story = "unavailable";
  console.warn("YoruBay story extensions are unavailable:", err);
  if (document.getElementById("chat-view")?.classList.contains("active")) warnStoryUnavailable();
};

let baoFeedbackTimer = 0;
const notifyPlayer = (message, tone = "info") => {
  let toast = document.getElementById("bao-feedback-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "bao-feedback-toast";
    toast.className = "bao-feedback-toast";
    document.body.appendChild(toast);
  }
  toast.textContent = String(message || "");
  toast.dataset.tone = tone;
  toast.setAttribute("role", tone === "error" ? "alert" : "status");
  toast.setAttribute("aria-live", tone === "error" ? "assertive" : "polite");
  toast.hidden = false;
  window.clearTimeout(baoFeedbackTimer);
  baoFeedbackTimer = window.setTimeout(() => { toast.hidden = true; }, tone === "error" ? 6500 : 3600);
  return true;
};

const requestPlayerText = ({ title = "輸入名稱", label = "名稱", value = "", confirmLabel = "確認" } = {}) => new Promise(resolve => {
  document.getElementById("bao-text-request")?.remove();
  const dialog = document.createElement("dialog");
  dialog.id = "bao-text-request";
  dialog.className = "bao-text-request";
  dialog.innerHTML = '<form method="dialog"><h2></h2><label><span></span><input type="text" maxlength="100" autocomplete="off"></label><div class="bao-text-request-actions"><button type="button" class="secondary" data-cancel>取消</button><button type="submit" class="primary"></button></div></form>';
  dialog.querySelector("h2").textContent = title;
  dialog.querySelector("label span").textContent = label;
  const input = dialog.querySelector("input");
  input.value = String(value || "");
  dialog.querySelector('[type="submit"]').textContent = confirmLabel;
  document.body.appendChild(dialog);
  let settled = false;
  const finish = result => {
    if (settled) return;
    settled = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    resolve(result);
  };
  dialog.querySelector("form").addEventListener("submit", event => { event.preventDefault(); finish(input.value); });
  dialog.querySelector("[data-cancel]").addEventListener("click", () => finish(null));
  dialog.addEventListener("cancel", event => { event.preventDefault(); finish(null); });
  dialog.addEventListener("click", event => { if (event.target === dialog) finish(null); });
  dialog.showModal();
  input.focus();
  input.select();
});

window.BAOFeedback = Object.freeze({ notify: notifyPlayer, requestText: requestPlayerText });

window.addEventListener("DOMContentLoaded", () => {
  let viewRevision = 0;
  // Fail closed while prompt/memory/story Hook installation is incomplete.
  // The wrapper stays installed but becomes transparent once the chain is ready.
  if (typeof App !== "undefined" && typeof App.wrapSendMessage === "function") {
    App.wrapSendMessage("site-ui:story-extension-readiness", (next, ...args) => {
      if (baoExtensionHealth.story === "ready") return next(...args);
      warnStoryUnavailable();
      return null;
    });
  }
  // Entering a story while hooks are loading or failed always surfaces the state.
  if (typeof App !== "undefined" && typeof App.wrapShowView === "function") {
    App.wrapShowView("site-ui:story-extension-readiness", (next, view, ...args) => {
      if (!document.getElementById(`${view}-view`)?.classList.contains("active")) viewRevision++;
      const result = next(view, ...args);
      if (view === "detail" || view === "builder" || view === "chat") prepareStoryEditors();
      if (view === "builder" || view === "chat") void ensureInspirationCopy();
      if (view === "chat" && baoExtensionHealth.story !== "ready") warnStoryUnavailable();
      return result;
    });
  }
  // Later wrappers may run auxiliary model work before delegating to sendMessage.
  // Block transport too, while preserving the explicit setup connection test.
  if (typeof API !== "undefined" && typeof API.wrapSend === "function") {
    API.wrapSend("site-ui:story-extension-readiness", async (next, config, messages, ...rest) => {
      if (config?.__connectionTest || baoExtensionHealth.story === "ready") {
        return next(config, messages, ...rest);
      }
      const error = new Error(baoExtensionHealth.story === "loading"
        ? "故事還在準備。等一下再送一次。"
        : "這次沒有送出。請重新整理再試。");
      error.code = "BAO_STORY_EXTENSIONS_NOT_READY";
      throw error;
    });
  }
  window.BAOOpenConversationSearch = async (opener = document.activeElement) => {
    const view = document.getElementById("chat-view");
    if (!view?.classList.contains("active")) return;
    const revision = viewRevision;
    const owner = window.GameState?.current;
    const canOpen = () => revision === viewRevision && view.classList.contains("active") && window.GameState?.current === owner;
    if (opener?.hasAttribute("aria-busy")) return;
    opener?.setAttribute("aria-busy", "true");
    try {
      if (await ensureConversationSearch() && window.BAOConversationSearch) {
        if (canOpen()) await window.BAOConversationSearch.open({ opener, canOpen });
      } else if (canOpen()) notifyPlayer("搜尋暫時打不開，請再試一次。", "error");
    } catch (_) {
      if (canOpen()) notifyPlayer("搜尋暫時打不開，請再試一次。", "error");
    } finally {
      opener?.removeAttribute("aria-busy");
    }
  };
  document.getElementById("bao-conversation-search-open")?.addEventListener("click", event => {
    void window.BAOOpenConversationSearch(event.currentTarget);
  });

  const auditPicker = document.getElementById("character-audit-file");
  document.querySelector("[data-character-audit]")?.addEventListener("click", () => auditPicker?.click());
  let auditSelection = 0;
  auditPicker?.addEventListener("change", async () => {
    const file = auditPicker.files?.[0];
    if (!file) return;
    const selection = ++auditSelection;
    const revision = viewRevision;
    const isCurrent = () => selection === auditSelection && revision === viewRevision;
    try {
      const [diagnostics, rulesReady] = await Promise.all([window.BAOEnsureAuthorDiagnostics(), ensureBasicCardCheck()]);
      if (!isCurrent()) return;
      if (diagnostics) {
        await diagnostics.showFile(file, isCurrent);
      } else if (rulesReady && window.BAOCharacterReadiness) {
        const card = JSON.parse(await file.text());
        if (isCurrent()) {
          const tool = window.BAOCharacterReadiness;
          tool.showReport(tool.audit(card), file.name);
        }
      } else if (isCurrent()) notifyPlayer("暫時無法檢查角色卡，請再試一次。", "error");
    } catch (_) {
      if (isCurrent()) notifyPlayer("無法讀取這份角色卡。請確認檔案格式。", "error");
    } finally {
      if (selection === auditSelection) auditPicker.value = "";
    }
  });

  const restoreScript = "js/chat-api-settings.js?v=12";
  loadBAOSequence([
    restoreScript,
    "js/model-discovery.js?v=4"
  ])
    .catch(err => console.warn("BAO/LAB chat API settings or model discovery failed to load:", err));
  loadBAOSequence([
    "js/autonomous-world-workbench.js?v=1",
    "js/autonomous-world-display.js"
  ])
    .catch(err => console.warn("BAO/LAB autonomous world workbench or display failed to load:", err));
  const bridgeScript = "js/global-bridge.js?v=14";
  const worldModulesReady = loadBAOSequence([
    bridgeScript,
    "js/world-state.js?v=7",
    "js/character-status.js?v=5",
    "js/three-realms-cultivation-core.js?v=1",
    "js/three-realms-event-profiles.js?v=6",
    "js/three-realms-events-core.js?v=6",
    "js/world-modules.js?v=12",
    "js/world-clock.js?v=1",
    "js/world-state-cost.js?v=14",
    "js/same-model-state-merge.js?v=14",
    "js/world-module-ui.js?v=11",
    "js/world-relevance.js?v=7",
    "js/character-status-templates.js?v=1",
    "js/character-status-ui.js?v=14",
    () => loadBAOOptionalGroup("worldDirector", ["js/world-director-core.js?v=1", "js/world-director.js?v=1"]),
    "js/world-state-hook.js?v=8"
  ])
    .then(() => { baoExtensionHealth.world = "ready"; })
    .catch(reportWorldFailure);
  loadBAOSequence([
    "js/cost-control.js?v=7",
    "js/provider-browser-compat.js?v=1",
    "js/model-routing.js?v=13",
    () => providerPolicyReady,
    "js/provider-diagnostics.js?v=1",
    "js/credits-pilot.js?v=14"
  ])
    .catch(err => console.warn("BAO/LAB cost, provider compatibility, model routing or Hosted credits controls failed to load:", err));
  const storyToolsReady = loadBAOSequence([
    "js/storage-write-guard.js?v=5",
    "js/chat-shell-fix.js?v=5",
    "js/player-settings.js?v=19",
    "js/player-text-replace-mod.js?v=3",
    "js/narrative-settings.js?v=22",
    "js/memory-workbench-core.js?v=21",
    "js/canon-workbench.js?v=9",
    () => loadBAOOptionalGroup("chapter-core", ["js/chapter-memory-core.js?v=1"]),
    "js/memory-workbench-simplify.js?v=9",
    "js/story-tools.js?v=24"
  ]);
  // Move the original nodes in place once, keeping the authored cascade order.
  const workStyles = new Map(Array.from(document.querySelectorAll("template[data-work-styles]"),
    node => [node.dataset.workStyles, node]));
  const prepareWorkStyles = id => {
    const template = workStyles.get(id);
    if (!template) return;
    template.replaceWith(template.content);
    workStyles.delete(id);
  };
  App.wrapOpenCharacter("site-ui:work-styles", (next, id, ...args) => {
    prepareWorkStyles(id);
    return next(id, ...args);
  });
  App.wrapRenderChatShell("site-ui:resume-styles", (next, ...args) => {
    prepareWorkStyles(App.activeCharacter?.id);
    return next(...args);
  });
  const prepareEditorStyles = () => {
    const template = document.getElementById("story-editor-styles");
    if (template) template.replaceWith(template.content);
  };
  // Editor UI does not participate in recall, tracking or first-send hooks.
  // Keep the work independent so a missing chapter editor cannot disable notes.
  const memoryNotes = onDemandBAOGroup("memory-notes", ["js/memory-workbench-ai.js?v=7"]);
  const summaryKnowledge = onDemandBAOGroup("summary-knowledge", ["js/summary-knowledge-ui.js?v=1"]);
  const rebuild = onDemandBAOGroup("full-story-memory-rebuild", [
    "js/full-story-memory-rebuild-core.js?v=2", "js/full-story-memory-rebuild.js?v=6"
  ]);
  const chapters = onDemandBAOGroup("chapter-memory", [
    "js/chapter-memory-workflow.js?v=2", "js/chapter-memory-workbench.js?v=2"
  ]);
  window.BAOEnsureMemoryEditors = () => {
    prepareEditorStyles();
    return storyToolsReady.then(
      () => Promise.all([memoryNotes(), summaryKnowledge(), rebuild(), chapters()]).then(results => results.every(Boolean)),
      () => false
    );
  };
  const worldEditor = onDemandBAOGroup("world-editor", ["js/world-module-manager.js?v=15"]);
  const worldPacks = onDemandBAOGroup("world-packs", ["js/world-mod-packs.js?v=2"]);
  window.BAOEnsureWorldEditor = async () => {
    await worldModulesReady;
    if (!window.BAOWorldModules) return false;
    const [ready] = await Promise.all([worldEditor(), worldPacks()]);
    return ready;
  };
  const prepareStoryEditors = () => {
    prepareWorkStyles(App.activeCharacter?.id);
    void window.BAOEnsureMemoryEditors();
    void window.BAOEnsureWorldEditor();
  };
  if (document.querySelector("#detail-view.active, #builder-view.active, #chat-view.active")) prepareStoryEditors();
  storyToolsReady
    .then(() => loadBAOSequence([
      () => window.BAOEnsureStoryLibrary(),
      "js/context-pack-resume.js?v=5",
      "js/story-backup.js?v=5",
      () => loadBAOOptionalGroup("google-drive", ["js/google-drive-config.js?v=2", "js/google-drive-sync.js?v=7"]),
      "js/prompt-cache.js?v=16",
      "js/prompt-orchestrator.js?v=8",
      "js/episodic-memory.js?v=6",
      () => loadBAOOptionalGroup("chapter-recall", ["js/chapter-memory-recall-core.js?v=1", "js/chapter-memory-recall.js?v=1"]),
      () => worldModulesReady,
      "js/story-timeline.js?v=2",
      "js/npc-timeline.js?v=7",
      "js/three-realms-events.js?v=3",
      "js/worldbook-library-core.js?v=8",
      "js/worldbook-library.js?v=17",
      "js/story-reader.js?v=18",
      "js/story-revision-state.js?v=14",
      "js/story-history.js?v=2",
      "js/story-branches.js?v=9",
      "js/streaming-ui.js?v=10",
      "js/request-lifecycle.js?v=11",
      "js/chat-tool-navigation.js?v=26",
      "js/chat-experience-repairs.js?v=6",
      () => loadBAOOptionalGroup("story-quick-commands", ["js/story-quick-commands-core.js?v=4", "js/story-quick-commands.js?v=11"]),
      () => loadBAOOptionalGroup("mobile-reading-layout", ["js/mobile-reading-layout.js?v=33"]),
      "js/story-actor-pack-core.js?v=3",
      "js/story-actors-general-pack.js?v=1",
      "js/three-realms-story-actor-pack.js?v=1",
      "js/story-persona-manager.js?v=22",
      () => loadBAOOptionalGroup("avatar-chat", ["js/avatar-chat.js?v=4"]),
      "js/context-efficiency-core.js?v=2",
      () => loadBAOOptionalGroup("context-diagnostics", ["js/context-inspector.js?v=9", "js/context-health-core.js?v=4", "js/context-health.js?v=14"]),
      "js/commentary-mods-core.js?v=2",
      "js/commentary-mods-general-pack.js?v=1",
      "js/commentary-mods.js?v=7",
      "js/interpretation-mods-core.js?v=1",
      "js/interpretation-mods-official-pack.js?v=1",
      "js/interpretation-mods.js?v=6",
      "js/actor-mode-core.js?v=1",
      "js/actor-mode.js?v=2",
      "js/story-extensions-core.js?v=5",
      "js/story-extension-pack-core.js?v=2",
      "js/story-extension-pack.js",
      "js/story-extensions-center.js?v=10",
      "js/settings-effects-core.js?v=1",
      "js/settings-effects.js?v=5",
      "js/story-discussion-core.js?v=1",
      "js/story-discussion.js?v=3",
      "js/story-control-center-core.js?v=2",
      "js/story-control-center.js?v=18",
      "js/request-ledger.js?v=3",
      () => providerPolicyReady
    ]))
    .then(() => { baoExtensionHealth.story = "ready"; })
    .catch(reportStoryFailure);
  loadBAOSequence([
    "js/work-package-core.js?v=2",
    "js/character-library.js?v=7",
    "js/private-character-sync-core.js?v=1",
    "js/character-import-upgrade.js?v=4",
    "js/work-package.js?v=3",
    "js/device-transfer.js?v=3"
  ])
    .catch(err => console.warn("BAO/LAB character library, import, device transfer or author diagnostics failed to load:", err));
  // Stage capability and Reader Context are prerequisites of Player Shell.
  // Keep that contract, but do not block player/setup UI on optional guide or mascot.
  const playerPresentationReady = loadBAOSequence([
    "js/bao-character.js?v=1",
    "js/brand-ui.js?v=15",
    () => loadBAOOptionalGroup("stage-capabilities", ["js/stage-capability-core.js?v=3", "js/stage-capability.js?v=3"]),
    "js/reader-context.js?v=7",
    "js/bao-visual-ui.js?v=24",
    "js/player-shell-v2.js?v=43",
    "js/player-builder-v2.js?v=13"
  ]);
  playerPresentationReady
    .then(() => loadBAOSequence([
      "js/quick-start-mode.js?v=7",
      "js/story-start-readiness-core.js",
      "js/story-start-readiness.js?v=5"
    ]))
    .catch(err => console.warn("YoruBay setup UI is unavailable:", err));
  playerPresentationReady
    .then(() => loadBAOScript("js/bao-mascot.js?v=7"))
    .catch(err => console.warn("YoruBay mascot is unavailable:", err));

  const libraryEntry = document.querySelector('#bao-mobile-nav [data-player-nav="stories"]');
  libraryEntry?.addEventListener("click", async () => {
    if (libraryEntry.hasAttribute("aria-busy")) return;
    const revision = viewRevision;
    libraryEntry.setAttribute("aria-busy", "true");
    try {
      await Promise.all([playerPresentationReady, storyToolsReady]);
      if (revision === viewRevision && libraryEntry.getClientRects().length) {
        window.BAOPlayerShellV2?.openStoryLibrary();
      }
    } catch (_) {
      if (revision === viewRevision) notifyPlayer("故事書庫暫時無法開啟。請重新整理再試。", "error");
    } finally {
      libraryEntry.removeAttribute("aria-busy");
    }
  });
  Storage.ready().then(() => {
    const refresh = () => {
      const has = Storage.hasStory();
      document.getElementById("continue-story")?.classList.toggle("hidden", !has);
      document.getElementById("home-continue")?.classList.toggle("hidden", !has);
    };

    let resumeRevision = 0;
    const resumeSave = async (button, readSave) => {
      if (button.hasAttribute("aria-busy")) return;
      const revision = viewRevision;
      const selection = ++resumeRevision;
      const current = () => selection === resumeRevision && revision === viewRevision && button.isConnected;
      button.setAttribute("aria-busy", "true");
      try {
        // Join the in-flight download. A first visit may reach the save before
        // the connection UI is installed. Leaving the view cancels this intent.
        await Promise.all([loadBAOScript(bridgeScript), loadBAOScript(restoreScript)]);
        if (!current()) return;
        window.BAOChatAPISettings.restore(readSave());
      } catch (_) {
        if (current()) notifyPlayer("暫時打不開故事，請再試一次。", "error");
      } finally {
        button.removeAttribute("aria-busy");
      }
    };
    for (const id of ["continue-story", "home-continue", "home-resume-story"]) {
      const button = document.getElementById(id);
      button?.addEventListener("click", () => resumeSave(button, () => Storage.loadStory()));
    }

    const confirmSlot = async (slot, successText) => {
      if (!slot) { notifyPlayer("目前沒有可儲存的故事。", "error"); return; }
      try {
        await Storage.flush();
        const mode = Storage.status().mode;
        let stored = mode === "indexedDB";
        if (mode === "localStorage") {
          try {
            const slots = Storage._readFallbackSnapshot?.()?.slots || JSON.parse(localStorage.getItem(Storage.prefix + Storage.slotsKey) || "[]");
            stored = Array.isArray(slots) && slots.some(item => item.id === slot.id);
          } catch { stored = false; }
        }
        notifyPlayer(stored ? successText : "無法確認存檔已寫入，請立即匯出完整故事備份。", stored ? "success" : "error");
      } catch (error) {
        console.warn("BAO/LAB slot persistence verification failed:", error);
        notifyPlayer(error?.code === "BAO_FALLBACK_WRITE_UNSAFE" ? error.message : "無法確認存檔已寫入，請立即匯出完整故事備份。", "error");
      }
    };

    const renderSlots = () => {
      const box = document.getElementById("slot-list");
      if (!box || box.getAttribute("aria-busy") === "true") return;
      const slots = Storage.listSlots();
      // Failed deletion intents remain in Storage, while its optimistic cache
      // omits the slot. Keep the durable row visible and explicitly pending.
      const pendingDeletes = new Set();
      for (const entry of Storage._fallbackFailures.values()) {
        if (entry.operation?.type !== "deleteSlot") continue;
        const id = entry.operation.id;
        pendingDeletes.add(id);
        const saved = entry.baseCache?.slots?.find(slot => slot.id === id);
        if (saved && !slots.some(slot => slot.id === id)) slots.push(saved);
      }
      box.innerHTML = slots.length ? slots.map(s => `<div class="note" style="margin-top:8px"><b>${App.escapeHTML(s.label || "未命名存檔")}</b><br>${App.escapeHTML(s.characterName || s.characterId)} · ${new Date(s.savedAt).toLocaleString("zh-TW")}<br><button class="text-button" data-load-slot="${s.id}" ${pendingDeletes.has(s.id) ? 'disabled' : ''}>讀取</button> <button class="text-button" data-export-slot="${s.id}">匯出</button> <button class="text-button" data-delete-slot="${s.id}" ${pendingDeletes.has(s.id) ? 'disabled' : ''}>${pendingDeletes.has(s.id) ? "刪除待完成" : "刪除"}</button></div>`).join("") : '<div class="note" style="margin-top:8px">目前沒有手動存檔。</div>';
      box.querySelectorAll("[data-load-slot]").forEach(b => b.onclick = () => resumeSave(b, () => Storage.getSlot(b.dataset.loadSlot)));
      box.querySelectorAll("[data-export-slot]").forEach(b => b.onclick = () => Storage.exportSave(slots.find(slot => slot.id === b.dataset.exportSlot)));
      box.querySelectorAll("[data-delete-slot]").forEach(b => b.onclick = async () => {
        if (box.getAttribute("aria-busy") === "true") return;
        const s = Storage.getSlot(b.dataset.deleteSlot);
        if (!s || !confirm(`確定刪除「${s.label || "未命名存檔"}」？`)) return;
        box.setAttribute("aria-busy", "true");
        const restoreFocus = document.activeElement === b;
        b.disabled = true;
        b.setAttribute("aria-busy", "true");
        b.textContent = "正在儲存刪除…";
        try {
          Storage.deleteSlot(b.dataset.deleteSlot);
          await Storage.flush();
          notifyPlayer("刪除已確認儲存。", "success");
        } catch (error) {
          notifyPlayer("刪除尚未儲存。" + (error?.message || "請保留本頁，檢查裝置空間後再儲存。"), "error");
        } finally {
          const hadFocus = restoreFocus && (document.activeElement === b || document.activeElement === document.body);
          box.removeAttribute("aria-busy");
          renderSlots();
          if (hadFocus) {
            box.tabIndex = -1;
            box.focus({ preventScroll: true });
          }
        }
      });
    };

    const picker = document.getElementById("import-save-file");
    document.getElementById("save-slot-button")?.addEventListener("click", async event => {
      if (!App.activeCharacter || !GameState.current) { notifyPlayer("目前沒有進行中的故事。", "error"); return; }
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const label = await requestPlayerText({
          title: "另存手動備份",
          label: "存檔名稱",
          value: `${App.activeCharacter.name} · ${new Date().toLocaleString("zh-TW")}`,
          confirmLabel: "儲存備份"
        });
        if (label === null) return;
        const slot = Storage.saveSlot(label.trim() || "未命名存檔");
        renderSlots();
        await confirmSlot(slot, "手動備份已確認寫入這台裝置。");
      } finally {
        button.disabled = false;
      }
    });
    document.getElementById("list-slots-button")?.addEventListener("click", renderSlots);

    document.getElementById("import-save-button")?.addEventListener("click", () => picker?.click());
    picker?.addEventListener("change", async () => {
      const file = picker.files?.[0];
      if (!file) return;
      try {
        const save = await Storage.importFile(file);
        const slot = Storage.importSlot(save);
        renderSlots();
        await confirmSlot(slot, "存檔匯入並確認寫入完成。");
      } catch (err) { notifyPlayer(err.message || "匯入失敗。", "error"); }
      finally { picker.value = ""; }
    });

    document.querySelectorAll(".adult-filter").forEach(btn => btn.addEventListener("click", e => {
      if (window.BAOContentPreferences?.isAdultContentEnabled?.()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      window.BAOContentPreferences?.guard?.({ rating: "adult" });
    }), true);

    refresh();
    window.BAORefreshSaveUI = refresh;
  });
});

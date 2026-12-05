(() => {
  "use strict";
  const core = window.BAOCharacterStudioFlowCore;
  const form = document.getElementById("studio-form");
  const editor = document.querySelector(".studio-editor");
  if (!core || !form || !editor || window.BAOCharacterStudioFlow) return;

  const field = name => form.elements.namedItem(name);
  const editable = node => node instanceof Element && node.matches("input,textarea")
    && !node.matches('input:is([type="checkbox"],[type="radio"],[type="button"],[type="submit"],[type="file"],[type="range"],[type="color"])');
  const STEP_COPY = Object.freeze({
    basic: {
      title: "先把作品的輪廓定下來",
      detail: "名稱、作品方向與封面資訊先完成；其他複雜設定不用一次處理。"
    },
    core: {
      title: "告訴 AI 這個角色或世界如何運作",
      detail: "把真正影響演繹的個性、動機、關係與世界規則放在這裡。"
    },
    opening: {
      title: "寫下玩家打開故事時看到的第一幕",
      detail: "先把場景、氣氛與可回應的切入點寫清楚；後續故事交給玩家與世界繼續。"
    },
    world: {
      title: "需要時，再補人物與世界深度",
      detail: "世界書與背景資料補充世界如何運作，沒有需要可以直接跳過。"
    },
    people: {
      title: "讓故事中的人物有自己的生活",
      detail: "管理初始人物、關係、行為與人物數值；沒有額外人物也可以跳過。"
    },
    advanced: {
      title: "補充作品特有的要求",
      detail: "選填敘事偏好與作者備註，保留既有資料用途。"
    },
    appearance: {
      title: "決定玩家會怎麼看見這個作品",
      detail: "手機、頭像與互動畫面都是選配；不啟用時完全沿用夜灣原生閱讀體驗。"
    },
    finish: {
      title: "預覽、檢查，然後決定下一步",
      detail: "先在本機確認內容，再儲存、試玩或匯出；這些操作都不會自動公開作品。"
    }
  });

  const ensureStyles = () => {
    if (document.querySelector('link[href^="css/character-studio-flow.css"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "css/character-studio-flow.css?v=9";
    document.head.appendChild(link);
  };

  const values = () => Object.fromEntries([
    "name", "id", "system_prompt", "greeting",
    "profile", "world", "lore", "npc_rules",
    "author_instructions", "creator_notes", "quote"
  ].map(name => [name, String(field(name)?.value || "")]));

  const legacyTargetFor = id => {
    if (id === "basic") return form.querySelector(".studio-grid");
    if (id === "core") return field("system_prompt")?.closest("label");
    if (id === "opening") return field("greeting")?.closest("label");
    if (id === "world") return form.querySelector(".studio-advanced:not(#studio-gameplay-theme)");
    if (id === "appearance") return document.getElementById("studio-gameplay-theme");
    if (id === "finish") return form.querySelector(".studio-button-row");
    return null;
  };

  const targetFor = id =>
    form.querySelector('[data-studio-flow-panel="' + id + '"]') || legacyTargetFor(id);

  const firstFieldFor = id => ({
    basic: field("name"),
    core: field("system_prompt"),
    opening: field("greeting"),
    world: field("world"),
    people: field("npc_rules"),
    advanced: field("author_instructions"),
    appearance: field("phone_ui_enabled") || field("dialogue_mode") || field("gameplay_theme"),
    finish: document.getElementById("studio-preview-button")
  })[id] || null;

  let activeStep = "basic";
  let showAll = false;

  const hasField = (node, name) =>
    Boolean(node?.matches?.('[name="' + name + '"]') || node?.querySelector?.('[name="' + name + '"]'));

  const stepForNode = node => {
    if (!node) return "finish";
    if (core.STEPS.some(step => step.id === node.dataset?.studioCategory)) return node.dataset.studioCategory;
    if (["name", "id", "category", "rating", "mode", "description", "avatar", "tags", "quote"].some(name => hasField(node, name))) return "basic";
    if (["system_prompt", "recommended_styles", "profile"].some(name => hasField(node, name))) return "core";
    if (hasField(node, "greeting")) return "opening";
    if (node.id === "studio-affection-guide") return "core";
    if (node.id === "studio-feature-guide" || ["world", "lore"].some(name => hasField(node, name))) return "world";
    if (hasField(node, "npc_rules")) return "people";
    if (["author_instructions", "creator_notes"].some(name => hasField(node, name))) return "advanced";
    if (["studio-gameplay-theme","studio-gameplay-composer"].includes(node.id) || ["phone_ui_enabled", "dialogue_mode"].some(name => hasField(node, name))) return "appearance";
    if (node.classList?.contains("studio-button-row")) return "finish";
    return "finish";
  };

  const installStagePanels = () => {
    let workspace = form.querySelector(".studio-flow-workspace");
    if (workspace) return workspace;

    const original = [...form.children];
    workspace = document.createElement("div");
    workspace.className = "studio-flow-workspace";
    workspace.dataset.showAll = "false";

    const panels = new Map();
    core.STEPS.forEach((step, index) => {
      const copy = STEP_COPY[step.id] || {};
      const panel = document.createElement("section");
      panel.className = "studio-flow-panel";
      panel.dataset.studioFlowPanel = step.id;
      panel.setAttribute("aria-labelledby", "studio-stage-title-" + step.id);
      panel.innerHTML =
        '<header class="studio-stage-head">' +
          '<div class="studio-stage-copy">' +
            '<h3 id="studio-stage-title-' + step.id + '">' + (copy.title || step.label) + '</h3>' +
            '<p>' + (copy.detail || "") + '</p>' +
          '</div>' +
          '<strong class="studio-stage-state" data-studio-stage-state>—</strong>' +
        '</header>';
      panels.set(step.id, panel);
      workspace.appendChild(panel);
    });

    original.forEach(node => panels.get(stepForNode(node))?.appendChild(node));
    form.appendChild(workspace);
    // Preview belongs to review; changing stages must hide it with its panel.
    const preview = document.getElementById("studio-preview");
    if (preview) panels.get("finish").appendChild(preview);
    return workspace;
  };

  const makeControls = () => {
    let controls = form.querySelector(".studio-flow-controls");
    if (controls) return controls;
    controls = document.createElement("div");
    controls.className = "studio-flow-controls";
    controls.innerHTML =
      '<button type="button" class="secondary" data-studio-flow-prev>← 上一步</button>' +
      '<span data-studio-flow-position aria-live="polite"></span>' +
      '<button type="button" class="primary" data-studio-flow-next>下一步 →</button>';
    controls.querySelector("[data-studio-flow-prev]").addEventListener("click", () => {
      const index = core.STEPS.findIndex(step => step.id === activeStep);
      if (index > 0) go(core.STEPS[index - 1].id, true);
    });
    controls.querySelector("[data-studio-flow-next]").addEventListener("click", () => {
      const index = core.STEPS.findIndex(step => step.id === activeStep);
      if (index >= 0 && index < core.STEPS.length - 1) go(core.STEPS[index + 1].id, true);
    });
    form.appendChild(controls);
    return controls;
  };

  const installCreationRoutes = () => {
    const actions = document.querySelector(".studio-actions");
    const newCharacter = document.getElementById("studio-new");
    const importButton = document.getElementById("studio-import");
    if (!actions || !newCharacter || !importButton || actions.dataset.creationRoutes === "1") return;
    actions.dataset.creationRoutes = "1";
    actions.setAttribute("aria-label", "創作入口");

    newCharacter.textContent = "新增角色作品";
    newCharacter.dataset.creationRoute = "character";
    newCharacter.title = "建立以單一角色互動為主的新作品";

    const newWorld = document.createElement("button");
    newWorld.type = "button";
    newWorld.className = "secondary";
    newWorld.dataset.creationRoute = "world";
    newWorld.textContent = "新增世界作品";
    newWorld.title = "建立多人物或持續運作世界的新作品";
    newWorld.addEventListener("click", async () => {
      const button = newWorld;
      button.disabled = true;
      try {
        const created = await window.BAOCharacterStudio?.createDraft?.("world");
        if (created) go("basic", true);
      } finally {
        button.disabled = false;
      }
    });

    const opening = document.createElement("button");
    opening.type = "button";
    opening.className = "secondary";
    opening.dataset.creationRoute = "opening";
    opening.textContent = "故事開場";
    opening.title = "編輯目前作品的第一幕";
    opening.addEventListener("click", () => { closeDraftLibrary(); go("opening", true); });

    const lore = document.createElement("button");
    lore.type = "button";
    lore.className = "secondary";
    lore.dataset.creationRoute = "lorebook";
    lore.textContent = "世界書";
    lore.title = "編輯目前作品的背景資料與按需世界書";
    lore.addEventListener("click", () => {
      closeDraftLibrary();
      if (!go("world")) return;
      const input = field("lore");
      input?.closest("details")?.setAttribute("open", "");
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (window.matchMedia("(min-width: 821px)").matches) {
        window.setTimeout(() => input?.focus({ preventScroll: true }), 220);
      }
    });

    importButton.textContent = "匯入作品";
    importButton.dataset.creationRoute = "import";
    importButton.title = "匯入夜灣 JSON 或 SillyTavern JSON／PNG";
    newCharacter.after(newWorld);
    importButton.before(opening, lore);
  };

  const installAnchors = () => {
    core.STEPS.forEach(step => {
      const target = targetFor(step.id);
      if (target && !target.id) target.id = "studio-flow-step-" + step.id;
      if (target) target.dataset.studioFlowStep = step.id;
    });
  };

  const makeShell = () => {
    let shell = document.getElementById("studio-flow-shell");
    if (shell) return shell;
    shell = document.createElement("section");
    shell.id = "studio-flow-shell";
    shell.className = "studio-flow-shell";
    shell.setAttribute("aria-label", "角色卡創作流程");

    const intro = document.createElement("div");
    intro.className = "studio-flow-summary";
    intro.innerHTML =
      '<div class="studio-flow-title"><b>創作分類</b></div>' +
      '<div class="studio-flow-summary-actions">' +
        '<strong id="studio-flow-progress" role="status" aria-live="polite">必填 0/4</strong>' +
        '<button type="button" class="studio-flow-mode" data-studio-flow-all aria-pressed="false">全部欄位</button>' +
      '</div>';

    const meter = document.createElement("div");
    meter.className = "studio-flow-meter";
    meter.setAttribute("role", "progressbar");
    meter.setAttribute("aria-label", "必要欄位完成度");
    meter.setAttribute("aria-valuemin", "0");
    meter.setAttribute("aria-valuemax", "4");
    meter.innerHTML = "<span data-studio-flow-meter></span>";

    const nav = document.createElement("nav");
    nav.className = "studio-flow-nav";
    nav.setAttribute("aria-label", "創作分類");
    core.STEPS.forEach((step, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "studio-flow-step";
      button.dataset.flowStep = step.id;
      button.innerHTML = '<span>' + (index + 1) + '</span><b>' + step.label + '</b><small data-flow-state>—</small>';
      button.addEventListener("click", () => go(step.id, true));
      nav.appendChild(button);
    });

    // One category navigation, not a second form or a new creation mode.
    const categoryMenu = document.createElement("details");
    categoryMenu.className = "studio-category-menu";
    categoryMenu.open = true;
    const categoryLabel = document.createElement("summary");
    categoryLabel.textContent = "編輯分類：作品總覽";
    categoryMenu.append(categoryLabel, nav);
    const desktop = window.matchMedia("(min-width: 1200px)");
    desktop.addEventListener("change", event => {
      if (event.matches) categoryMenu.open = true;
    });

    const shortcuts = document.createElement("div");
    shortcuts.className = "studio-workspace-shortcuts";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "primary";
    save.dataset.studioQuickSave = "";
    save.textContent = "快速儲存";
    save.addEventListener("click", () => {
      const original = document.getElementById("studio-save-draft");
      if (original && !original.disabled) original.click();
    });
    const review = document.createElement("button");
    review.type = "button";
    review.className = "secondary";
    review.dataset.studioQuickReview = "";
    review.textContent = "查看試玩選項";
    review.addEventListener("click", () => go("finish"));
    shortcuts.append(save, review);
    shell.append(intro, meter, categoryMenu, shortcuts);
    form.insertAdjacentElement("beforebegin", shell);
    shell.querySelector("[data-studio-flow-all]").addEventListener("click", () => { setShowAll(!showAll); rememberRoute(); });
    return shell;
  };

  const installEditDone = () => {
    let button = editor.querySelector("[data-studio-edit-done]");
    if (button) return button;
    button = document.createElement("button");
    button.type = "button";
    button.className = "studio-edit-done";
    button.dataset.studioEditDone = "1";
    button.setAttribute("aria-label", "完成編輯");
    button.textContent = "完成";
    button.addEventListener("click", () => {
      if (editable(document.activeElement)) {
        try { document.activeElement.blur(); } catch (_) {}
      }
      editor.classList.remove("studio-editing");
      revealActiveStep();
    });
    editor.appendChild(button);
    return button;
  };

  const updateControls = () => {
    const controls = form.querySelector(".studio-flow-controls");
    if (!controls) return;
    const index = core.STEPS.findIndex(step => step.id === activeStep);
    const previous = controls.querySelector("[data-studio-flow-prev]");
    const next = controls.querySelector("[data-studio-flow-next]");
    const position = controls.querySelector("[data-studio-flow-position]");
    controls.hidden = showAll;
    previous.hidden = index <= 0;
    next.hidden = index < 0 || index >= core.STEPS.length - 1;
    if (position && index >= 0) position.textContent = (index + 1) + " / " + core.STEPS.length + " · " + core.STEPS[index].label;
    if (next && index >= 0 && index < core.STEPS.length - 1) next.textContent = "下一步：" + core.STEPS[index + 1].short + " →";
  };

  const applyPanelVisibility = () => {
    const workspace = form.querySelector(".studio-flow-workspace");
    if (!workspace) return;
    workspace.dataset.showAll = String(showAll);
    workspace.querySelectorAll("[data-studio-flow-panel]").forEach(panel => {
      panel.hidden = !showAll && panel.dataset.studioFlowPanel !== activeStep;
    });
    updateControls();
  };

  // Reveal the current step without scrolling the page back up to the sticky nav.
  const revealActiveStep = () => {
    const nav = document.querySelector(".studio-flow-nav");
    const button = nav?.querySelector('[data-flow-step="' + activeStep + '"]');
    if (!nav || !button || !nav.getClientRects().length) return;
    const rail = nav.getBoundingClientRect();
    const item = button.getBoundingClientRect();
    const delta = item.left < rail.left ? item.left - rail.left
      : item.right > rail.right ? item.right - rail.right : 0;
    if (delta) nav.scrollLeft += delta;
  };

  const setShowAll = value => {
    showAll = Boolean(value);
    const button = document.querySelector("[data-studio-flow-all]");
    if (button) {
      button.setAttribute("aria-pressed", String(showAll));
      button.textContent = showAll ? "專注模式" : "全部欄位";
    }
    editor.classList.toggle("studio-show-all", showAll);
    applyPanelVisibility();
    if (!showAll) revealActiveStep();
    if (!showAll) targetFor(activeStep)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
  };

  const setActive = id => {
    if (!core.STEPS.some(step => step.id === id)) return;
    activeStep = id;
    const categoryLabel = document.querySelector(".studio-category-menu > summary");
    if (categoryLabel) categoryLabel.textContent = "編輯分類：" + core.STEPS.find(step => step.id === id).label;
    document.querySelectorAll("[data-flow-step]").forEach(button => {
      const active = button.dataset.flowStep === id;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    applyPanelVisibility();
  };

  const update = () => {
    const shell = makeShell();
    const currentValues = values();
    const authorStatus = window.BAOCharacterStudio?.getAuthorStatusData?.() || {};
    const structuredWorld = Boolean(
      window.BAOCharacterStudio?.getInitialNPCs?.().length
      || authorStatus.character_status?.fields?.length
      || Object.keys(authorStatus.initial_state?.character_statuses || {}).length
    );
    const states = core.stepStates(currentValues, {
      gameplayEnabled: !Boolean(field("gameplay_theme")?.disabled),
      peopleStructured: structuredWorld
    });
    const required = core.requiredProgress(currentValues);
    const progress = shell.querySelector("#studio-flow-progress");
    if (progress) progress.textContent = core.overallLabel(currentValues);

    const meter = shell.querySelector(".studio-flow-meter");
    const fill = shell.querySelector("[data-studio-flow-meter]");
    if (meter) meter.setAttribute("aria-valuenow", String(required.done));
    if (fill) fill.style.width = Math.round(required.done / required.total * 100) + "%";

    shell.querySelectorAll("[data-flow-step]").forEach(button => {
      const item = states[button.dataset.flowStep];
      if (!item) return;
      button.dataset.state = item.state;
      const label = button.querySelector("[data-flow-state]");
      if (label) label.textContent = item.label;
    });

    form.querySelectorAll("[data-studio-flow-panel]").forEach(panel => {
      const item = states[panel.dataset.studioFlowPanel];
      const state = panel.querySelector("[data-studio-stage-state]");
      if (item && state) {
        state.textContent = item.label;
        state.dataset.state = item.state;
      }
    });

    setActive(activeStep);
    return states;
  };

  const rememberRoute = () => {
    if (window.BAOStudioSimpleCreate?.getState?.().quick) return;
    const id = activeStep, all = showAll;
    window.BAOStudioBackNavigation?.record('advanced:'+id+':'+all, () => {
      if (window.BAOStudioSimpleCreate?.getState?.().quick) window.BAOStudioSimpleCreate.enterAdvanced(all,id,false);
      setShowAll(all); go(id);
    });
  };
  const go = (id, intentional = false) => {
    const target = targetFor(id);
    if (!target) return false;
    // The simple editor listens for direct advanced navigation used by
    // existing tools and imported author workbenches.
    window.dispatchEvent(new CustomEvent("bao:studio-flow-navigate", { detail: { id } }));
    setActive(id);
    rememberRoute();

    if (id === "world") {
      field("world")?.closest("details")?.setAttribute("open", "");
    }

    target.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });

    revealActiveStep();

    if (intentional) {
      const focus = firstFieldFor(id);
      const details = focus?.closest?.("details");
      if (details && id !== "appearance") details.open = true;
      if (focus && !focus.disabled && window.matchMedia("(min-width: 821px)").matches) {
        window.setTimeout(() => {
          // A later step change or manual edit supersedes this deferred focus.
          if (showAll || activeStep !== id || !form.contains(focus) || focus.disabled) return;
          try { focus.focus({ preventScroll: true }); } catch (_) {}
        }, 220);
      }
    }
    return true;
  };

  const detectStep = node => node?.closest?.("[data-studio-flow-panel]")?.dataset.studioFlowPanel || "";

  ensureStyles();
  installStagePanels();
  installAnchors();
  makeShell();
  makeControls();
  installCreationRoutes();
  installEditDone();

  // Keep the original draft nodes and action listeners; only presentation changes.
  const libraryDialog = document.getElementById("studio-draft-library");
  const libraryTrigger = document.getElementById("studio-jump-library");
  function closeDraftLibrary() {
    if (libraryDialog?.open) libraryDialog.close();
  }
  libraryTrigger?.addEventListener("click", () => {
    if (!libraryDialog || libraryDialog.open) return;
    const message = document.getElementById("studio-library-status");
    if (message) message.textContent = document.getElementById("studio-status")?.textContent || "";
    libraryDialog.showModal();
    document.getElementById("studio-library-heading")?.focus({preventScroll:true});
    window.BAOStudioBackNavigation?.track(libraryDialog,closeDraftLibrary);
  });
  document.getElementById("studio-jump-editor")?.addEventListener("click", closeDraftLibrary);
  libraryDialog?.addEventListener("cancel", event => { event.preventDefault(); closeDraftLibrary(); });

  form.addEventListener("input", update);
  form.addEventListener("change", update);
  window.addEventListener("bao:studio-npcs-changed", update);
  window.addEventListener("bao:studio-status-changed", update);
  // WebKit does not necessarily focus a clicked button. Revealing the sticky
  // navigation on blur can move that button between pointerdown and click,
  // swallowing Save/Preview/Apply. Keep the editing layout until the gesture
  // completes; keyboard-only focus changes still settle on the next frame.
  let pointerInForm = false;
  const settleEditing = () => {
    if (!pointerInForm && (!editable(document.activeElement) || !form.contains(document.activeElement)))
      editor.classList.remove("studio-editing");
  };
  form.addEventListener("pointerdown", () => { pointerInForm = true; }, true);
  const endPointer = () => window.setTimeout(() => {
    pointerInForm = false;
    settleEditing();
  }, 0);
  document.addEventListener("pointerup", endPointer, true);
  document.addEventListener("pointercancel", endPointer, true);
  form.addEventListener("focusin", event => {
    const id = detectStep(event.target);
    if (id) setActive(id);
    if (editable(event.target)) editor.classList.add("studio-editing");
  });
  form.addEventListener("focusout", () => {
    requestAnimationFrame(settleEditing);
  });

  const status = document.getElementById("studio-status");
  if (status) new MutationObserver(() => window.setTimeout(update, 0))
    .observe(status, { childList: true, subtree: true, characterData: true });

  update();
  window.BAOStudioBackNavigation?.record('advanced:basic:false', () => {
    if (window.BAOStudioSimpleCreate?.getState?.().quick) window.BAOStudioSimpleCreate.enterAdvanced(false,'basic',false);
    setShowAll(false);go('basic');
  });
  window.BAOCharacterStudioFlow = Object.freeze({
    update,
    go,
    values,
    targetFor,
    setShowAll,
    rememberRoute,
    installCreationRoutes
  });
})();


/* The expanded editor is a temporary local editing surface, not a second
   card field or a second draft owner. Only Apply updates the original field. */
(() => {
  "use strict";
  const form = document.getElementById("studio-form");
  if (!form || typeof HTMLDialogElement === "undefined" ||
      typeof HTMLDialogElement.prototype.showModal !== "function") return;

  const fields = Object.freeze({
    system_prompt: "角色個性與故事核心",
    greeting: "故事開場",
    profile: "主要角色設定",
    world: "世界設定",
    lore: "背景資料與世界書",
    author_instructions: "作者敘事偏好",
    creator_notes: "作者備註"
  });
  const dialog = document.createElement("dialog");
  dialog.id = "studio-long-editor";
  dialog.className = "studio-long-editor";
  dialog.setAttribute("aria-labelledby", "studio-long-editor-title");
  dialog.innerHTML = '<header class="studio-long-head"><h2 id="studio-long-editor-title"></h2>' +
    '<p>修改只會在套用後回到原欄位，不會自動儲存作品。</p></header>' +
    '<textarea id="studio-long-editor-text" aria-labelledby="studio-long-editor-title"></textarea>' +
    '<p class="studio-long-message" role="status" aria-live="polite" hidden></p>' +
    '<footer class="studio-long-actions"><button type="button" class="secondary" data-long-cancel>取消修改</button>' +
    '<button type="button" class="primary" data-long-apply>套用文字</button></footer>';
  document.body.appendChild(dialog);
  const input = dialog.querySelector("textarea");
  const title = dialog.querySelector("h2");
  const message = dialog.querySelector(".studio-long-message");
  const buttons = new Map();
  let session = null;

  function updateViewport() {
    const viewport = window.visualViewport;
    if (!dialog.open || !viewport) return;
    dialog.style.setProperty("--studio-long-height", viewport.height + "px");
    dialog.style.setProperty("--studio-long-top", viewport.offsetTop + "px");
  }
  function finish() {
    const current = session;
    session = null;
    if (dialog.open) dialog.close();
    input.value = "";
    message.hidden = true;
    message.textContent = "";
    window.visualViewport?.removeEventListener("resize", updateViewport);
    window.visualViewport?.removeEventListener("scroll", updateViewport);
    dialog.style.removeProperty("--studio-long-height");
    dialog.style.removeProperty("--studio-long-top");
    if (current?.button.isConnected) current.button.focus({preventScroll:true});
  }
  function open(source, button, name) {
    if (session || source.disabled || source.readOnly) return;
    session = { source, button, original: source.value };
    title.textContent = fields[name];
    input.value = source.value;
    if (source.maxLength >= 0) input.maxLength = source.maxLength;
    else input.removeAttribute("maxlength");
    input.spellcheck = source.spellcheck;
    input.dir = source.dir || "auto";
    dialog.showModal();
    window.BAOStudioBackNavigation?.track(dialog, () => {
      if (!session || (input.value !== session.original && !window.confirm('尚未套用文字。確定返回並取消這次修改？'))) return;
      finish();
    });
    window.visualViewport?.addEventListener("resize", updateViewport);
    window.visualViewport?.addEventListener("scroll", updateViewport);
    updateViewport();
    input.focus({preventScroll:true});
    input.setSelectionRange(source.selectionStart ?? 0, source.selectionEnd ?? 0);
  }
  dialog.querySelector("[data-long-cancel]").addEventListener("click", finish);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    finish();
  });
  dialog.addEventListener("close", () => {
    if (!dialog.open && session) finish();
  });
  dialog.querySelector("[data-long-apply]").addEventListener("click", () => {
    if (!session) return;
    const { source, original } = session;
    if (!form.contains(source) || source.disabled || source.readOnly ||
        source.value !== original) {
      message.textContent = "原欄位已變更，請取消並重新開啟編輯。";
      message.hidden = false;
      return;
    }
    if (input.maxLength >= 0 && input.value.length > input.maxLength) {
      message.textContent = "文字超過原欄位可容納的長度，請先調整。";
      message.hidden = false;
      return;
    }
    if (source.value !== input.value) {
      source.value = input.value;
      source.dispatchEvent(new Event("input", {bubbles:true}));
      source.dispatchEvent(new Event("change", {bubbles:true}));
    }
    finish();
  });
  window.addEventListener("bao:character-studio-card-shown", () => {
    if (session) finish();
  });

  // Quick creation moves the existing label between panels. Keep each
  // button beside its original label without moving or duplicating controls.
  function attachButtons() {
    for (const [name, labelText] of Object.entries(fields)) {
      const source = form.elements.namedItem(name);
      const label = source?.closest("label");
      if (!(source instanceof HTMLTextAreaElement) || !label) continue;
      let button = buttons.get(name);
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "secondary studio-long-expand";
        button.dataset.longEdit = name;
        button.textContent = "展開編輯";
        button.setAttribute("aria-label", "展開編輯：" + labelText);
        button.addEventListener("click", () => open(source, button, name));
        buttons.set(name, button);
      }
      if (label.nextElementSibling !== button) label.after(button);
      const disabled = source.disabled || source.readOnly;
      if (button.disabled !== disabled) button.disabled = disabled;
    }
  }
  attachButtons();
  new MutationObserver(attachButtons).observe(form, {
    childList:true, subtree:true, attributes:true,
    attributeFilter:["disabled","readonly"]
  });
})();

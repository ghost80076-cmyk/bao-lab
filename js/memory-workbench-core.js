(() => {
  if (typeof App === "undefined" || typeof Chat === "undefined") return;
  const KEY = "bao-lab:player-memory-slots";
  const esc = v => App.escapeHTML(String(v ?? ""));
  const attr = v => App.escapeAttr(String(v ?? ""));
  const blank = () => [{ id: "memory-1", title: "記憶 1", text: "", enabled: true }];
  let saveTimer = null;
  let saveOwner = null;
  let returnFocus = null;
  let retryTask = null;
  const backgroundInert = new Map();
  const read = () => {
    // Every active story has its own manual notes. Missing notes in a legacy story are
    // populated by Storage.applyPreferences when that story is restored.
    const story = window.GameState?.current;
    if (story) {
      const slots = story.memorySlots;
      return Array.isArray(slots) && slots.length ? slots : blank();
    }
    try {
      const slots = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(slots) && slots.length ? slots : blank();
    } catch { return blank(); }
  };
  const slotScope = slot => slot?.knowledge_scope === undefined || slot?.knowledge_scope === 'shared' ? 'shared' : 'actors';
  const knownBy = slot => (slot?.knowledge_scope === undefined || ['shared','actors'].includes(slot?.knowledge_scope)) && Array.isArray(slot?.known_by)
    ? [...new Set(slot.known_by.filter(name=>typeof name==='string'&&name.trim()).map(name=>name.trim()))] : [];
  const promptSlots = () => {
    const state=window.GameState?.current,core=window.BAOEpisodicMemory;
    const actors=core?.audience?.({state,config:App.config,primary:App.activeCharacter?.name||''})||[];
    return read().filter(slot=>slot&&slot.enabled&&typeof slot.text==='string'&&slot.text.trim()&&
      (slotScope(slot)==='shared'||(state&&slot.knowledge_scope==='actors'&&knownBy(slot).length<=30&&core?.canRead?.(slot,actors,state))));
  };
  const scopeHTML = slot => `<details class="memory-note-permissions"><summary data-slot-scope-label>${slotScope(slot)==='shared'?'共用背景':(knownBy(slot).length>30?'超過 30 位（未提供給模型）':knownBy(slot).length?`限定已知角色（${knownBy(slot).length} 位）`:'待指定知情角色（未提供給模型）')}</summary><label>提供範圍<select data-slot-scope aria-label="筆記知情範圍"><option value="shared" ${slotScope(slot)==='shared'?'selected':''}>共用背景</option><option value="actors" ${slotScope(slot)==='actors'?'selected':''}>限定已知角色</option></select></label><label>已知角色（正式名稱或已登錄別名，逗號分隔）<input type="text" data-slot-known-by aria-label="筆記已知角色" maxlength="3000" value="${attr(knownBy(slot).join('、'))}" ${slotScope(slot)==='shared'?'disabled':''}></label><p class="note">限定筆記只在本輪所有回應角色都列入名單時提供；名單最多 30 位；空白或超出上限時不提供。這項設定只控制此筆筆記，其他對話與摘要仍依原規則載入。</p></details>`;
  const write = slots => {
    const next = Array.isArray(slots) && slots.length ? slots : blank();
    const story = window.GameState?.current;
    if (!story) { localStorage.setItem(KEY, JSON.stringify(next)); return; }
    story.memorySlots = next;
    clearTimeout(saveTimer);
    // The normal story save includes memorySlots and also protects API keys.
    saveOwner = story;
    saveTimer = setTimeout(() => {
      if (window.GameState?.current === story) App.saveStory?.(false);
      saveTimer = null; saveOwner = null;
    }, 350);
  };
  const close = (restore = true) => {
    const root = document.querySelector(".memory-desk-backdrop");
    const returnTo = root?.__baoReturnTo;
    root?.remove();
    backgroundInert.forEach((value,node) => { node.inert = value; });
    backgroundInert.clear();
    const target = returnFocus; returnFocus = null;
    if (target?.isConnected && !target.closest('[inert]')) target.focus({preventScroll:true});
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; if(window.GameState?.current===saveOwner)App.saveStory?.(false); saveOwner=null; }
    if (restore !== false) returnTo?.();
  };
  const memoryStateLabel = diag => {
    if (Chat.summarizing || diag.health?.phase === "running") return "整理中";
    if (diag.health?.phase === "failed") return "整理失敗";
    if (diag.hasSummary) return "摘要正常";
    if (diag.pendingRounds > 0) return "等待整理";
    return "近期原文完整";
  };
  const stats = root => {
    const slots = read();
    const diag = Chat.memoryDiagnostics?.(App.config) || { totalRounds: Chat.turnCount?.() || 0, coveredRounds: 0, pendingRounds: 0, hasSummary: Boolean(Chat.summary), health: {} };
    const model = diag.model || App.config?.api?.model || "未設定";
    const data = {
      rounds:`${diag.totalRounds} 輪`,
      auto:memoryStateLabel(diag),
      covered:diag.hasSummary ? `${diag.coveredRounds} 輪` : "尚未建立",
      pending:`${diag.pendingRounds} 輪`,
      notes:`${slots.filter(x => x.text?.trim()).length} 筆`,
      api:App.config?.demoMode ? "本機預覽" : model
    };
    Object.entries(data).forEach(([k,v]) => { const el = root.querySelector(`[data-stat="${k}"]`); if (el) el.textContent = v; });
  };
  const contextHTML = () => {
    const recent = (Chat.messages || []).slice(-12);
    const diag = Chat.memoryDiagnostics?.(App.config) || { totalRounds: Chat.turnCount?.() || 0, coveredRounds: 0, pendingRounds: 0, recentRounds: 0, hasSummary: Boolean(Chat.summary), health: {}, model: App.config?.api?.model || "" };
    const health = diag.health || {};
    const time = health.phase === "failed" ? health.lastFailureAt : health.lastSuccessAt;
    const timeText = time ? new Date(time).toLocaleString("zh-TW") : "尚無紀錄";
    const statusText = health.phase === "failed"
      ? `摘要失敗：${health.message || "原始對話仍完整保留，待下次重試。"}`
      : health.phase === "running"
        ? (health.message || "正在整理舊對話。")
        : diag.hasSummary
          ? `長期摘要已覆蓋 ${diag.coveredRounds} 輪；尚有 ${diag.pendingRounds} 輪達到待整理條件。`
          : diag.pendingRounds > 0
            ? `已有 ${diag.pendingRounds} 輪舊內容等待自動整理；未成功摘要前不會從原文脈絡移除。`
            : `目前 ${diag.totalRounds} 輪仍由近期原文直接提供，尚未需要建立長期摘要。`;
    const mode = String(App.config?.memory?.mode || "rounds");
    const summaryUseNotice = mode === "smart" ? "" :
      '<p class="note" role="status" data-summary-mode-notice>目前為' +
      (mode === "full" ? '「完整對話」' : '「固定輪數」') +
      '模式：完整故事重建可以保存正式摘要，但故事模型不會引用該摘要；若要在後續遊玩使用，請改為「智慧整理」。不會自動變更玩家選擇。</p>';
    return `<section class="memory-pane active" data-pane="context"><div class="memory-pane-title"><div><h3>記憶總覽</h3><p>確認故事模型現在使用的近期原文、自動摘要與整理狀態。</p></div><span class="memory-pill">MEMORY HEALTH</span></div>
      <label class="memory-auto-row"><span><b>自動記憶（建議開啟）</b><br><small class="note">保留近期原文，必要時自動摘要較早劇情；整理會產生模型用量。</small></span><input type="checkbox" data-context-auto-summary ${Chat.summarizing || retryTask || App.__requestPending ? "disabled" : ""} ${App.config?.memory?.mode === "smart" ? "checked" : ""}></label>
      <details class="memory-player-details" data-hybrid-memory-settings><summary>場景回憶（選用）</summary><label class="memory-auto-row"><span><b>混合搜尋事件與場景</b><br><small class="note">依用詞、人物線索與全文搜尋回憶，僅提供本輪角色已知的內容；不保證找回不同說法。</small></span><input type="checkbox" data-hybrid-memory ${App.config?.memory?.hybridRecall === true ? "checked" : ""} ${Chat.summarizing || retryTask || App.__requestPending ? "disabled" : ""}></label><p class="note">開啟後，下次智慧摘要會一併建立場景摘要，增加該次整理的輸入／輸出用量；搜尋在本機進行，不另發模型請求，也不重掃舊對話。關閉後保留場景紀錄但停止建立與召回。完整對話或事件回憶關閉時不額外召回；既有摘要仍依原設定提供。</p></details>
      <details class="memory-player-details" data-memory-guide><summary>記憶怎麼用？</summary><p>一般遊玩：開啟自動記憶即可，平常不用手動整理。</p><p>必記事項／長期筆記：只放重要約定、關係與規則。啟用的筆記每次都會占用上下文，避免貼入整段聊天或重複設定。</p><p>手動整理：產生草稿供你選擇寫入筆記，不會推進自動摘要進度，也不能取代「重試自動記憶整理」。</p><p>出現摘要失敗或內容過大時：先查看下方原因，再重試自動整理；完整故事紀錄仍保留。</p></details>
      <div data-summary-knowledge></div>
      <article class="memory-health-card" data-memory-health="${esc(health.phase || "idle")}"><b>${esc(memoryStateLabel(diag))}</b><p>${esc(statusText)}</p><div class="memory-health-meta"><span>摘要模型：${esc(diag.model || "沿用聊天模型")}</span><span>最後紀錄：${esc(timeText)}</span><span>格式修復：${health.repaired ? "曾自動修復" : "未使用"}</span>${health.lastFinishReason ? `<span>模型結束原因：${esc(health.lastFinishReason)}</span><span>摘要請求額度：${esc(health.lastRequestedOutputTokens || "未回報")} Token</span><span>實際送出額度：${esc(health.lastEffectiveOutputTokens ?? "未回報")} Token</span><span>額度來源：${esc(health.lastBudgetSource || "未回報")}</span><span>思考用量：${esc(health.lastReasoningTokens ?? "未回報")} Token</span>${health.lastRequestId ? `<span>診斷編號：${esc(health.lastRequestId)}</span>` : ""}<span>模型回報輸出：${esc(health.lastOutputTokens ?? "未回報")} Token</span><span>回傳文字：${esc(health.lastResponseChars ?? "未回報")} 字元</span><span>本批 ${esc(health.lastChunkTurns ?? "—")} 輪 · 第 ${esc(health.lastAttempt || 1)} 次嘗試</span>` : ""}</div></article>
      ${summaryUseNotice}
      <p class="note" data-memory-recovery-hint hidden></p>
      <button type="button" class="secondary" data-retry-auto-memory ${Chat.summarizing || retryTask || App.__requestPending || App.config?.memory?.mode !== "smart" ? "disabled" : ""}>重試自動記憶整理</button><p class="note">每次最多整理 4 批，截斷時會縮小範圍重試；會產生 API 費用。原始對話保留，失敗冷卻期間請稍後再試。</p>
      <p class="note" role="status" aria-live="polite" data-auto-memory-progress></p>
      <section class="memory-pane-title"><div><h3>從頭修復舊劇情</h3><p>原始對話分批重建，完成前不修改既有記憶。</p></div></section><div data-full-memory-rebuild></div>
      ${diag.hasSummary ? `<details class="memory-summary-preview"><summary>查看目前長期摘要</summary><pre>${esc(Chat.summary)}</pre></details>` : ""}
      <div class="memory-pane-title memory-preview-title"><div><h3>近期脈絡預覽</h3><p>下面只顯示最近 12 則訊息作為預覽，不代表模型實際只收到這些內容。</p></div><span class="memory-pill">PREVIEW ONLY</span></div>
      <div class="memory-context-list">${recent.length ? recent.map(m=>`<article class="memory-context-item"><span class="role">${m.role === "user" ? "PLAYER" : "CHARACTER"}</span><p>${esc(String(m.content).slice(0,1200))}</p></article>`).join("") : '<div class="memory-empty">目前還沒有對話。</div>'}</div></section>`;
  };
  const notesHTML = slots => `<section class="memory-pane" data-pane="notes"><div class="memory-pane-title"><div><h3>長期筆記</h3><p>筆記會依啟用狀態與知情範圍提供給故事模型。可手動新增、修改或停用，不同故事互不混用。</p></div><span class="memory-pill">STORY LOCAL</span></div><div class="memory-note-grid">${slots.map(s=>`<article class="memory-note-card" data-slot="${attr(s.id)}"><div class="memory-note-top"><input type="checkbox" data-slot-enabled ${s.enabled?"checked":""}><input type="text" data-slot-title maxlength="60" value="${attr(s.title)}"><button type="button" class="memory-note-delete" data-slot-delete>刪除</button></div><textarea data-slot-text maxlength="20000" placeholder="世界觀、NPC、角色關係、重要事件與承諾…">${esc(s.text||"")}</textarea>${scopeHTML(s)}<div class="memory-note-meta"><span>本故事長期筆記</span><span data-slot-count>${String(s.text||"").length.toLocaleString()} / 20,000</span></div></article>`).join("")}</div><button type="button" class="memory-add-note" data-add-note>新增長期筆記</button></section>`;
  const refineShellHTML = () => `<section class="memory-pane" data-pane="refine"><div class="memory-pane-title"><div><h3>AI 整理</h3><p>選擇資料範圍與整理模型，先產生草稿，再決定是否寫入長期筆記。</p></div><span class="memory-pill">MODEL ASSIST</span></div><div id="memory-ai-area"></div></section>`;
  const chapterShellHTML = () => '<section class="memory-pane" data-pane="chapters"><div class="memory-pane-title"><div><h3>章節回憶</h3><p>核對完整原文後保存；目前只建立本地章節索引，不自動加入故事 Prompt。</p></div><span class="memory-pill">REVIEWED ONLY</span></div><div id="chapter-memory-area"></div></section>';
  const canonShellHTML = () => `<section class="memory-pane" data-pane="canon"><div class="memory-pane-title"><div><h3>Canon 資料庫</h3><p>從歷史對話建立可校驗、可修改、由玩家確認的劇情基準。</p></div><span class="memory-pill">PLAYER CONFIRMED</span></div><div id="canon-workbench-area"></div></section>`;
  const switchPane = (root,name) => {
    root.querySelectorAll(".memory-desk-tab").forEach(x=>x.classList.toggle("active",x.dataset.tab===name));
    root.querySelectorAll(".memory-pane").forEach(x=>x.classList.toggle("active",x.dataset.pane===name));
  };
  const collect = root => [...root.querySelectorAll("[data-slot]")].map(node=>{
    const prior=read().find(slot=>slot?.id===node.dataset.slot)||{};
    const scope=node.querySelector('[data-slot-scope]'),names=node.querySelector('[data-slot-known-by]');
    const permissions=scope?{knowledge_scope:scope.value==='shared'?'shared':'actors',
      known_by:names?[...new Set(names.value.split(/[\n,，、]+/).map(name=>name.trim()).filter(Boolean))]:knownBy(prior)}:{};
    return {...prior,id:node.dataset.slot,title:node.querySelector('[data-slot-title]')?.value.trim()||'未命名記憶',
      text:node.querySelector('[data-slot-text]')?.value||'',enabled:Boolean(node.querySelector('[data-slot-enabled]')?.checked),...permissions};
  });
  const bindNotes = root => {
    const owner=window.GameState?.current;
    const isCurrent=()=>{
      if(window.GameState?.current===owner)return true;
      if(root.dataset)root.dataset.memoryNotesStale='true';
      const notice=root.querySelector('[data-pane="notes"] .memory-pane-title p');
      if(notice)notice.textContent='故事已切換，請重新開啟工作台；未寫入這次修改。';
      return false;
    };
    root.querySelectorAll("[data-slot-text]").forEach(el=>el.addEventListener("input",()=>{if(!isCurrent())return;const card=el.closest("[data-slot]");card.querySelector("[data-slot-count]").textContent=`${el.value.length.toLocaleString()} / 20,000`;write(collect(root));stats(root);}));
    root.querySelectorAll('[data-slot-scope],[data-slot-known-by]').forEach(el=>el.addEventListener('change',()=>{
      if(!isCurrent())return;
      const card=el.closest('[data-slot]'),scope=card.querySelector('[data-slot-scope]'),names=card.querySelector('[data-slot-known-by]');
      names.disabled=scope.value==='shared';
      const count=[...new Set(names.value.split(/[\n,，、]+/).map(name=>name.trim()).filter(Boolean))].length;
      card.querySelector('[data-slot-scope-label]').textContent=scope.value==='shared'?'共用背景':(count>30?'超過 30 位（未提供給模型）':count?`限定已知角色（${count} 位）`:'待指定知情角色（未提供給模型）');
      write(collect(root));stats(root);
    }));
    root.querySelectorAll("[data-slot-title],[data-slot-enabled]").forEach(el=>el.addEventListener("change",()=>{if(!isCurrent())return;write(collect(root));stats(root);}));
    root.querySelectorAll("[data-slot-delete]").forEach(btn=>btn.addEventListener("click",()=>{if(!isCurrent())return;btn.closest("[data-slot]")?.remove();let slots=collect(root);if(!slots.length)slots=blank();write(slots);render(root,"notes");}));
    root.querySelector("[data-add-note]")?.addEventListener("click",()=>{if(!isCurrent())return;const slots=collect(root);slots.push({id:`memory-${Date.now()}`,title:`記憶 ${slots.length+1}`,text:"",enabled:true});write(slots);render(root,"notes");});
  };
  const retryAutoMemory = async () => {
    if (retryTask || Chat.summarizing || App.__requestPending || App.config?.memory?.mode !== "smart") return;
    const owner = window.GameState?.current;
    if (!owner) return;
    const config = App.config;
    const task = {};
    retryTask = task;
    const progress = window.BAOChatSystemNotices?.beginMemoryProgress?.('正在整理較早劇情，已完成 0 批；不會重新送出故事。', owner);
    const update = completed => {
      const root = document.querySelector('.memory-desk-backdrop');
      const button = root?.querySelector('[data-retry-auto-memory]');
      if (button) { button.disabled = true; button.textContent = `正在整理…已完成 ${completed} 批`; }
      const toggle = root?.querySelector('[data-context-auto-summary]');
      if (toggle) toggle.disabled = true;
      const text = root?.querySelector('[data-auto-memory-progress]');
      if (text) text.textContent = `正在整理較早劇情，已完成 ${completed} 批；每批成功後會保存進度。`;
      window.BAOChatSystemNotices?.updateMemoryProgress?.(progress, `正在整理較早劇情，已完成 ${completed} 批；不會重新送出故事。`);
    };
    let completed = 0;
    update(completed);
    try {
      if (window.BAOStorageWriteGuard?.whenIdle && !await window.BAOStorageWriteGuard.whenIdle()) return;
      for (let batch = 0; batch < 4 && window.GameState?.current === owner && App.config === config; batch++) {
        const before = Chat.summarizedUntil;
        await Chat.maybeSummarize(config, true, 4);
        if (window.GameState?.current !== owner || App.config !== config) return;
        if (Chat.summarizedUntil <= before) break;
        completed++;
        const accepted = await App.saveStory?.(false);
        if (accepted === false || (window.BAOStorageWriteGuard?.whenIdle && !await window.BAOStorageWriteGuard.whenIdle()))
          throw new Error('本批摘要已產生，但尚未完成儲存；請先關閉記憶工作台，再按故事頁的「重試儲存」。請保留本頁與原始對話。');
        if (window.GameState?.current !== owner || App.config !== config) return;
        update(completed);
      }
    } catch (error) {
      if (window.GameState?.current === owner && App.config === config) {
        Chat.memoryHealth = { ...(Chat.memoryHealth || {}), phase: 'failed', message: String(error?.message || '記憶整理未完成，原始對話仍保留。'), lastFailureAt: new Date().toISOString() };
      }
    } finally {
      if (retryTask === task) retryTask = null;
      window.BAOChatSystemNotices?.endMemoryProgress?.(progress);
      const root = document.querySelector('.memory-desk-backdrop');
      if (window.GameState?.current === owner && App.config === config && root?.isConnected) {
        window.BAOMemoryWorkbench.refresh(root, 'context');
        root.querySelector('[data-retry-auto-memory]')?.focus({ preventScroll: true });
      }
    }
  };
  const render = (root,active="context") => {
    if(root.dataset)delete root.dataset.memoryNotesStale;
    const slots = read();
    const box = root.querySelector(".memory-desk-content");
    box.innerHTML = contextHTML()+notesHTML(slots)+refineShellHTML()+chapterShellHTML()+canonShellHTML();
    if (!window.BAOChapterMemoryWorkbench) {
      root.querySelector('[data-tab="chapters"]')?.setAttribute('hidden','');
      if (active === 'chapters') active = 'context';
    }
    bindNotes(root); switchPane(root,active); stats(root);
    const renderOwner = window.GameState?.current, renderConfig = App.config;
    root.querySelector("[data-hybrid-memory]")?.addEventListener("change", event => {
      if (window.GameState?.current !== renderOwner || App.config !== renderConfig) {
        event.target.checked = renderConfig?.memory?.hybridRecall === true;
        event.target.disabled = true;
        return;
      }
      App.config.memory = App.config.memory || {};
      App.config.memory.hybridRecall = event.target.checked;
      App.saveStory?.(false);
    });
    root.querySelector("[data-context-auto-summary]")?.addEventListener("change", event => {
      App.config.memory = App.config.memory || {};
      App.config.memory.mode = event.target.checked ? "smart" : "rounds";
      const select = document.getElementById("memory-mode");
      if (select) select.value = App.config.memory.mode;
      App.saveStory?.(false);
      window.BAOMemoryWorkbench.refresh(root, "context");
    });
    root.querySelector("[data-retry-auto-memory]")?.addEventListener("click", () => retryAutoMemory());
    // A quick resume can open this desk before its optional editors arrive.
    // Hydrate only missing sections. Never replace notes the player is editing.
    const editors = ["BAOSummaryKnowledgeUI", "BAOMemoryAI", "BAOFullStoryMemoryRebuild", "BAOChapterMemoryWorkbench"];
    const missing = editors.filter(key => !window[key]);
    if (missing.length && window.BAOEnsureMemoryEditors) {
      const pane = box.firstElementChild;
      box.setAttribute("aria-busy", "true");
      window.BAOEnsureMemoryEditors().then(ready => {
        if (!root.isConnected || box.firstElementChild !== pane) return;
        box.removeAttribute("aria-busy");
        if (renderOwner !== window.GameState?.current || renderConfig !== App.config) return;
        for (const key of missing) window[key]?.mount?.(root, slots);
        if (window.BAOChapterMemoryWorkbench) root.querySelector('[data-tab="chapters"]')?.removeAttribute("hidden");
        window.BAOMemoryWorkbenchSimple?.simplify(root);
        if (!ready) notifyPlayer("部分記憶工具暫時打不開，請重新開啟再試。", "error");
      });
    }
    window.BAOSummaryKnowledgeUI?.mount?.(root);
    window.BAOMemoryAI?.mount?.(root,slots);
    window.BAOFullStoryMemoryRebuild?.mount?.(root);
    window.BAOCanonWorkbench?.mount?.(root);
    window.BAOChapterMemoryWorkbench?.mount?.(root);
  };
  const open = () => {
    close(false);
    returnFocus = document.activeElement;
    const wrap=document.createElement("div"); wrap.className="memory-desk-backdrop";
    wrap.innerHTML=`<section class="memory-desk"><header class="memory-desk-head"><div class="memory-desk-kicker">MEMORY DESK · YORUBAY</div><h2>記憶工作台</h2><p>把「近期脈絡」「長期筆記」「AI 整理」「正式劇情資料庫（Canon）」拆開管理。</p></div><button type="button" class="memory-desk-close">關閉</button></header><div class="memory-desk-stats"><div class="memory-desk-stat"><span>對話輪數</span><b data-stat="rounds">—</b></div><div class="memory-desk-stat"><span>自動記憶</span><b data-stat="auto">—</b></div><div class="memory-desk-stat"><span>摘要已覆蓋</span><b data-stat="covered">—</b></div><div class="memory-desk-stat"><span>待整理</span><b data-stat="pending">—</b></div><div class="memory-desk-stat"><span>固定筆記</span><b data-stat="notes">—</b></div><div class="memory-desk-stat"><span>整理模型</span><b data-stat="api">—</b></div></div><div class="memory-desk-main"><nav class="memory-desk-nav"><button class="memory-desk-tab active" data-tab="context"><b>記憶總覽</b><span>狀態、摘要與近期預覽</span></button><button class="memory-desk-tab" data-tab="notes"><b>長期筆記</b><span>管理本故事固定記憶</span></button><button class="memory-desk-tab" data-tab="refine"><b>AI 整理</b><span>指定模型整理</span></button><button class="memory-desk-tab" data-tab="chapters"><b>章節回憶</b><span>手動核對與保存長篇章節</span></button><button class="memory-desk-tab" data-tab="canon"><b>正式劇情資料庫（Canon）</b><span>重建與校驗劇情</span></button></nav><div class="memory-desk-content"></div></div></section>`;
    const dialog = wrap.querySelector('.memory-desk');
    dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','記憶工作台');
    wrap.__baoReturnTo = window.BAOChatToolNavigation?.claimParent?.();
    document.body.appendChild(wrap); render(wrap);
    window.BAOBackNavigation?.track(wrap, () => {
      const tab = wrap.querySelector('.memory-desk-tab.active')?.dataset.tab;
      if (tab && tab !== 'context') return switchPane(wrap, 'context');
      close();
    });
    for (const node of document.body.children) {
      if (node === wrap) continue;
      backgroundInert.set(node,node.inert);node.inert = true;
    }
    wrap.addEventListener('keydown',event=>{
      if (event.key === 'Escape') { event.preventDefault();event.stopPropagation();close();return; }
      if (event.key !== 'Tab') return;
      const items=[...wrap.querySelectorAll('button,input,textarea,select,a[href],summary,[tabindex]')]
        .filter(node=>!node.disabled && node.tabIndex>=0 && node.getClientRects().length);
      const first=items[0],last=items[items.length-1];if(!first)return;
      if(event.shiftKey && (document.activeElement===first || !wrap.contains(document.activeElement))){event.preventDefault();last.focus();}
      else if(!event.shiftKey && (document.activeElement===last || !wrap.contains(document.activeElement))){event.preventDefault();first.focus();}
    });
    wrap.querySelector('.memory-desk-close').focus({preventScroll:true});
    wrap.querySelector(".memory-desk-close").onclick=close;
    wrap.addEventListener("click",e=>{if(e.target===wrap)close();});
    wrap.querySelectorAll(".memory-desk-tab").forEach(btn=>btn.addEventListener("click",()=>switchPane(wrap,btn.dataset.tab)));
  };
  const bindButton=()=>{const btn=document.querySelector('#bao-player-settings [data-bao-open="memory"]');if(!btn)return;btn.textContent="🧠 記憶工作台";btn.onclick=open;};
  const originalRender=App.renderChatShell.bind(App);App.renderChatShell=function(fresh=false){originalRender(fresh);setTimeout(bindButton,0);};
  window.BAOMemoryWorkbench={open,retryAutoMemory,readSlots:read,writeSlots:write,promptSlots,refresh:(root,tab)=>render(root,tab)};
  setTimeout(bindButton,180);
})();

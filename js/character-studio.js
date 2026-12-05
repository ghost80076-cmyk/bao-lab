/* BAO/LAB local character studio. Cards are text data, never executable markup. */
(() => {
  'use strict';
  const engine = window.CharacterEngine;
  const importer = window.BAOCharacterImport;
  const gameplayCore = window.BAOGameplayUICore;
  const phoneCore = window.BAOPhoneUICore;
  const form = document.getElementById('studio-form');
  if (!engine || !importer || !form) return;
  const $ = id => document.getElementById(id);
  const field = name => form.elements.namedItem(name);
  const status = message => { $('studio-status').textContent = message; const libraryStatus = $('studio-library-status'); if (libraryStatus) libraryStatus.textContent = message; };
  const closeDraftLibrary = () => { const dialog = $('studio-draft-library'); if (dialog?.open) dialog.close(); };
  const DB_NAME = 'bao-lab-character-studio';
  const STORE = 'drafts';
  const DEFAULT_IMAGE = 'assets/bao-bun.svg';
  const MAX_DRAFTS = 100;
  let dbPromise;
  let draftId = null;
  let base = {};
  let dirty = false;
  let loading = false;
  let builtInIds = null;
  let showArchived = false;
  let editingAction = null;
  let actionPreview = null;
  const editedThemeFields = new Set();

  const id = () => `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const safeImage = value => /^(https:\/\/[^\s]+|assets\/[a-zA-Z0-9_./-]+)$/.test(String(value || '')) ? value : DEFAULT_IMAGE;
  const text = name => String(field(name).value || '').trim();
  const clone = value => {
    try { return structuredClone(value); }
    catch (_) { return JSON.parse(JSON.stringify(value ?? null)); }
  };
  const gameplayTheme = () => gameplayCore?.normalizeTheme?.({
    preset: text('gameplay_theme') || 'default',
    accent: text('gameplay_accent'),
    density: text('gameplay_density') || 'comfortable',
    radius: text('gameplay_radius') || 'round',
    meter: text('gameplay_meter') || 'soft'
  }) || { preset: 'default', density: 'comfortable', radius: 'round', meter: 'soft' };
  const syncGameplayThemeControls = enabled => {
    form.querySelectorAll('[data-gameplay-theme-control]').forEach(control => { control.disabled = !enabled; });
    const note = $('studio-gameplay-theme-status');
    if (note) note.textContent = enabled
      ? '這張卡已有 Gameplay UI schema；外觀設定會跟著草稿、角色庫與匯出 JSON 保存。'
      : '這張卡目前沒有 Gameplay UI schema；下方加入操作按鈕後會建立面板，也可匯入已有互動 UI 的卡。';
  };

  function finishActionEdit() {
    editingAction = null;
    $('studio-add-inventory-action').textContent = '加入操作按鈕';
    $('studio-cancel-action-edit').hidden = true;
    $('studio-cancel-action-edit').style.display = 'none';
    for (const name of ['action_kind','action_panel_id','action_inventory_id','action_currency_id','action_currency_field','action_item_id','action_balance']) field(name).disabled = false;
    syncPurchaseFields();
  }
  function renderInventoryActions() {
    const list = $('studio-action-list');
    if (!list) return;
    list.replaceChildren();
    actionPreview = null;
    $('studio-action-preview-status').textContent = '試算會從初始資源開始，可連續測試多個按鈕；不會改動角色卡或故事存檔。';
    const visit = (sections, panel, tabLocation = {}) => (Array.isArray(sections) ? sections : []).forEach((section, index) => {
      if (!section || typeof section !== 'object') return;
      if (section.type === 'tabs' && tabLocation.tab === undefined) (Array.isArray(section.tabs) ? section.tabs : []).forEach((tab, tabIndex) => visit(tab?.sections,panel,{section:index,tab:tabIndex}));
      if (section.type !== 'actions' || !Array.isArray(section.items)) return;
      section.items.forEach((item,itemIndex) => {
        if (!item?.effect) return;
        const location = {panel,...tabLocation,...(tabLocation.tab === undefined ? {section:index} : {nestedSection:index}),item:itemIndex};
        const row = document.createElement('li'), label = document.createElement('span'); label.textContent = item.label || '原生操作'; row.append(label);
        const test = document.createElement('button'); test.type = 'button'; test.className = 'secondary'; test.textContent = '試算'; test.setAttribute('aria-label','試算 '+label.textContent);
        test.addEventListener('click', () => {
          const output = $('studio-action-preview-status');
          try {
            const result = window.BAOCharacterStudioActionsCore.previewInventoryAction(readCard(),location,actionPreview);
            actionPreview = result.state;
            output.textContent = result.ok
              ? '試算成功：'+result.label+'。'+result.values.map(item=>item.label+'：'+item.value).join('；')
              : '試算未完成：'+result.reason+' 試算狀態保持不變。';
          } catch(error) { output.textContent = '無法試算：'+error.message; }
        }); row.append(test);
        const options = window.BAOCharacterStudioActionsCore.inventoryActionOptions(base,location);
        if (options) {
          const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'secondary'; edit.textContent = '編輯'; edit.setAttribute('aria-label','編輯 '+label.textContent);
          edit.addEventListener('click', () => {
            editingAction = location;
            const fields = {kind:'kind',label:'label',item_name:'itemName',item_id:'itemId',quantity:'quantity',price:'price',balance:'balance',panel_id:'panelId',inventory_id:'inventoryId',currency_id:'currencyId',currency_field:'currencyField',event:'event'};
            for (const [name,key] of Object.entries(fields)) field('action_'+name).value = options[key] ?? '';
            syncPurchaseFields();
            for (const name of ['action_kind','action_panel_id','action_inventory_id','action_currency_id','action_currency_field','action_item_id','action_balance']) field(name).disabled = true;
            $('studio-add-inventory-action').textContent = '儲存按鈕修改'; $('studio-cancel-action-edit').hidden = false; $('studio-cancel-action-edit').style.display = '';
            $('studio-action-status').textContent = '正在編輯「'+label.textContent+'」。資源、背包與物品 ID 保留；修改後請再儲存草稿。';
          }); row.append(edit);
        }
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'secondary'; remove.textContent = '移除'; remove.setAttribute('aria-label','移除 '+label.textContent);
        remove.addEventListener('click', () => {
          try {
            base = window.BAOCharacterStudioActionsCore.removeInventoryAction(readCard(),location);
            finishActionEdit(); renderInventoryActions(); syncGameplayThemeControls(Boolean(base.gameplay_ui)); dirty = true;
            $('studio-action-status').textContent = '已移除「'+label.textContent+'」，資源與背包資料保留。'; status('按鈕已移除，尚未儲存修改');
            window.dispatchEvent(new CustomEvent('bao:studio-gameplay-loaded'));
          } catch(error) { status('✕ '+error.message); }
        }); row.append(remove); list.append(row);
      });
    });
    (Array.isArray(base.gameplay_ui?.panels) ? base.gameplay_ui.panels : []).forEach((panel,index) => visit(panel?.sections,index));
  }
  function addInventoryAction() {
    const options = {
      kind: text('action_kind'), label: text('action_label'), itemName: text('action_item_name'), itemId: text('action_item_id'),
      quantity: Number(text('action_quantity')), price: Number(text('action_price')), balance: Number(text('action_balance')),
      panelId: text('action_panel_id'), inventoryId: text('action_inventory_id'), currencyId: text('action_currency_id'),
      currencyField: text('action_currency_field'), event: text('action_event')
    };
    const updating = Boolean(editingAction);
    base = updating ? window.BAOCharacterStudioActionsCore.updateInventoryAction(readCard(),editingAction,options) : window.BAOCharacterStudioActionsCore.addInventoryAction(readCard(), options);
    finishActionEdit();
    syncGameplayThemeControls(true);
    renderInventoryActions();
    dirty = true;
    $('studio-action-status').textContent = (updating ? '已更新「' : '已加入「') + options.label + '」。請儲存草稿或匯出；初始資源與背包已一併設定。';
    status('已加入原生操作，尚未儲存修改');
    window.dispatchEvent(new CustomEvent('bao:studio-gameplay-loaded'));
  }
  const syncPurchaseFields = () => {
    form.querySelectorAll('[data-purchase-field]').forEach(label => {
      label.hidden = text('action_kind') !== 'purchase';
      label.style.display = label.hidden ? 'none' : '';
      label.querySelector('input').disabled = label.hidden;
    });
  };

  function openDB() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('這個瀏覽器未提供 IndexedDB，請先匯出 JSON 備份。'));
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'draftId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('無法開啟本機草稿資料庫。'));
      req.onblocked = () => reject(new Error('草稿資料庫被其他分頁佔用，請關閉其他夜灣分頁後重試。'));
    }).catch(error => { dbPromise = null; throw error; });
    return dbPromise;
  }
  async function database(action, payload) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      let result;
      const tx = db.transaction(STORE, action === 'get' || action === 'list' ? 'readonly' : 'readwrite');
      const store = tx.objectStore(STORE);
      const request = action === 'get' ? store.get(payload) : action === 'list' ? store.getAll() : action === 'delete' ? store.delete(payload) : store.put(payload);
      request.onsuccess = () => { result = request.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('草稿儲存失敗。'));
      tx.onabort = () => reject(tx.error || new Error('草稿儲存被中止。'));
    });
  }
  const confirmDiscard = () => !dirty || window.confirm('目前的變更還沒儲存為草稿。確定離開這張卡嗎？');

  function renderDialogueCast() {
    const container = $('studio-dialogue-cast');
    if (!container) return;
    container.replaceChildren();
    for (const person of window.BAOAvatarChatCore.normalize(base.dialogue).cast) addDialoguePerson(person);
  }
  function addDialoguePerson(person = {}) {
    const container = $('studio-dialogue-cast');
    if (container.children.length >= 12) return status('最多 12 位作者預設人物；故事中還可以由玩家加入 NPC。');
    const row = document.createElement('div'); row.className = 'avatar-cast-row'; row.dataset.personId = person.id || id();
    row.innerHTML = '<label>發話者姓名<input data-cast-name maxlength="100" placeholder="角色姓名，不是作品標題"></label><label>別名（逗號分隔）<input data-cast-aliases maxlength="800"></label>' + window.BAOPortraitInput.field(person.avatar || '', '', 'cast_avatar') + '<button type="button" data-remove-person>移除人物</button>';
    row.querySelector('[data-cast-name]').value = person.name || '';
    row.querySelector('[data-cast-aliases]').value = (person.aliases || []).join('、');
    row.querySelector('[data-remove-person]').onclick = () => {row.remove(); dirty=true;};
    container.append(row);
  }
  function readDialogue() {
    const rows = [...$('studio-dialogue-cast').children];
    if (rows.some(row => !row.querySelector('[data-cast-name]').value.trim())) throw new Error('請填寫頭像對應的角色姓名，或移除空白人物。');
    if (rows.some(row => row.querySelector('[data-portrait-upload]').disabled)) throw new Error('請等待頭像處理完成。');
    return window.BAOAvatarChatCore.normalize({mode:field('dialogue_mode').value, cast:rows.map(row => ({
      id:row.dataset.personId, name:row.querySelector('[data-cast-name]').value,
      aliases:row.querySelector('[data-cast-aliases]').value.split(/[,，、]/), avatar:row.querySelector('input[name="cast_avatar"]').value
    }))});
  }
  $('studio-add-dialogue-person')?.addEventListener('click', () => {addDialoguePerson(); dirty=true;});

  // Simple fields edit the same JSON source, never a second configuration store.
  const phoneNames = ['userName', 'contactName', 'twitterHandle', 'storyTime', 'storyDate', 'locale'];
  form.addEventListener('input', event => {
    const name = event.target?.name;
    if (phoneNames.some(key => name === 'phone_' + key)) {
      try {
        const data = JSON.parse(field('phone_ui_json').value || '{}');
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;
        for (const key of phoneNames) data[key] = field('phone_' + key).value;
        field('phone_ui_json').value = JSON.stringify(data, null, 2);
      } catch (_) { status('請先修正手機 JSON，再修改手機主人或聯絡人。'); }
    } else if (name === 'phone_ui_json') {
      try {
        const data = JSON.parse(event.target.value || '{}');
        for (const key of phoneNames) field('phone_' + key).value = String(data?.[key] || (key === 'locale' ? 'zh-TW' : '')).slice(0,80);
      } catch (_) { /* Keep invalid input visible for the author to correct. */ }
    }
  });

  function readPhoneUI() {
    if (!field('phone_ui_enabled')?.checked) return null;
    let parsed;
    try { parsed = JSON.parse(field('phone_ui_json').value || '{}'); }
    catch (_) { throw new Error('手機介面 JSON 格式錯誤，請檢查逗號與引號。'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('手機介面設定必須是 JSON 物件。');
    const errors=window.BAOPhoneInteractionCore?.validate(parsed) || [];
    if(errors.length) throw new Error('手機機關：'+errors.join('；'));
    const normalized = phoneCore?.normalize({ ...parsed, enabled: true });
    if (!normalized) throw new Error('手機介面設定無效。');
    return normalized;
  }
  function readGameplayUI() {
    const gameplayUI = base.gameplay_ui && typeof base.gameplay_ui === 'object' && !Array.isArray(base.gameplay_ui)
      ? clone(base.gameplay_ui)
      : null;
    if (gameplayUI && editedThemeFields.size) {
      const theme = gameplayTheme();
      const originalTheme = gameplayUI.theme;
      gameplayUI.theme = originalTheme && typeof originalTheme === 'object' && !Array.isArray(originalTheme)
        ? {...originalTheme} : (typeof originalTheme === 'string' ? {preset:originalTheme} : {});
      for (const key of editedThemeFields) {
        const value = key === 'accent' ? text('gameplay_accent') : theme[key];
        if (value === undefined || key === 'accent' && value === '') delete gameplayUI.theme[key]; else gameplayUI.theme[key] = value;
      }
    }
    return gameplayUI;
  }
  function readCard() {
    window.BAOStudioNPCEditor?.assertCommitted?.();
    window.BAOStudioStatusTemplates?.assertCommitted?.();
    const name = text('name');
    const world = text('mode') === 'world';
    const profileText = text('profile');
    const avatar = text('avatar');
    const tags = text('tags').split(/[,，\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 24);
    const gameplayUI = readGameplayUI();
    return {
      ...base,
      id: text('id'), name, title: name,
      category: text('category') || 'general', rating: text('rating') === 'adult' ? 'adult' : 'general',
      description: text('description'), avatar: avatar || DEFAULT_IMAGE,
      dialogue: readDialogue(),
      tags, quote: text('quote'), greeting: text('greeting'),
      system_prompt: text('system_prompt'),
      profile: profileText ? { 'AI 主角色設定': profileText } : {},
      world: text('world'), lore: text('lore'), npc_rules: text('npc_rules'),
      author_instructions: text('author_instructions'), creator_notes: text('creator_notes'),
      supported_modes: { immersive: true, world },
      supported_display: base.supported_display || { text: true, ui: false },
      gameplay_ui: gameplayUI,
      phone_ui: readPhoneUI(),
      narrative_profile: { ...clone(base.narrative_profile || {}),
        recommended_styles: [...new Set(text('recommended_styles').split(/[,，\n]+/).map(s => s.trim()).filter(Boolean))] },
      source: 'local-import', schema_version: '1.5'
    };
  }
  function showCard(card, chosenDraftId = null) {
    const c = engine.normalize(card || {});
    loading = true;
    base = c;
    editedThemeFields.clear();
    if (field('dialogue_mode')) field('dialogue_mode').value = c.dialogue?.mode || 'standard';
    renderDialogueCast();
    draftId = chosenDraftId;
    for (const key of ['id', 'name', 'category', 'rating', 'description', 'quote', 'greeting', 'system_prompt', 'world', 'lore', 'npc_rules', 'author_instructions', 'creator_notes']) field(key).value = c[key] || '';
    field('avatar').value = c.avatar === DEFAULT_IMAGE || c.avatar.includes('picsum.photos/seed/bao-character') ? '' : c.avatar;
    field('tags').value = (c.tags || []).join(', ');
    field('mode').value = c.supported_modes?.world ? 'world' : 'immersive';
    field('phone_ui_enabled').checked = Boolean(c.phone_ui);
    for (const key of phoneNames) field('phone_' + key).value = c.phone_ui?.[key] || (key === 'locale' ? 'zh-TW' : '');
    field('recommended_styles').value = (Array.isArray(c.narrative_profile?.recommended_styles) ? c.narrative_profile.recommended_styles : []).join(', ');
    field('phone_ui_json').value = JSON.stringify(c.phone_ui || phoneCore?.defaultConfig?.() || {}, null, 2);
    window.dispatchEvent(new CustomEvent('bao:character-studio-card-shown'));
    field('profile').value = typeof c.profile === 'object' ? (c.profile['AI 主角色設定'] || c.profile['人物設定'] || engine.profilePrompt(c.profile)) : String(c.profile || '');
    const theme = gameplayCore?.normalizeTheme?.(c.gameplay_ui?.theme) || { preset: 'default', density: 'comfortable', radius: 'round', meter: 'soft' };
    field('gameplay_theme').value = theme.preset || 'default';
    field('gameplay_accent').value = theme.accent || '';
    field('gameplay_density').value = theme.density || 'comfortable';
    field('gameplay_radius').value = theme.radius || 'round';
    field('gameplay_meter').value = theme.meter || 'soft';
    syncGameplayThemeControls(Boolean(c.gameplay_ui));
    finishActionEdit();
    renderInventoryActions();
    if ($('studio-action-status')) $('studio-action-status').textContent = '消耗按鈕可在取得物品前建立；玩家有庫存後才能使用。';
    $('studio-preview').classList.add('hidden');
    loading = false;
    dirty = false;
    window.BAONPCPersonalityHelper?.reset?.();
    status(chosenDraftId ? '已載入本機草稿' : '新草稿尚未儲存');
    window.dispatchEvent(new CustomEvent('bao:studio-gameplay-loaded'));
  }
  async function refreshList() {
    const list = $('studio-drafts');
    const records = (await database('list')).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const archivedCount = records.filter(item => Boolean(item.archivedAt)).length;
    const visible = records.filter(item => Boolean(item.archivedAt) === showArchived);
    const toggle = $('studio-toggle-archived');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(showArchived));
      toggle.textContent = showArchived ? '返回草稿' : `查看封存 (${archivedCount})`;
    }
    list.replaceChildren();
    if (!visible.length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = showArchived ? '封存區目前是空的。' : '尚無已儲存草稿。從「角色作品」或「世界作品」開始，也可以匯入作品。'; list.append(p); }
    for (const item of visible) {
      const archived = Boolean(item.archivedAt);
      const row = document.createElement('div'); row.className = 'studio-draft-row' + (archived ? ' archived' : '');
      const button = document.createElement('button'); button.type = 'button'; button.className = 'studio-draft' + (item.draftId === draftId ? ' active' : '');
      row.dataset.draftId = item.draftId;
      button.dataset.draftId = item.draftId;
      const title = document.createElement('strong'); title.textContent = item.card?.name || '未命名角色';
      const desc = document.createElement('small'); desc.textContent = item.card?.id || '尚未指定 ID';
      const date = document.createElement('span'); date.textContent = new Date(item.updatedAt).toLocaleString('zh-TW');
      button.append(title, desc, date);
      button.disabled = archived;
      button.addEventListener('click', async () => {
        if (item.draftId === draftId) { closeDraftLibrary(); return; }
        if (!confirmDiscard()) return;
        try { const record = await database('get', item.draftId); if (!record) throw new Error('這份草稿已不存在。'); showCard(record.card, record.draftId); await refreshList(); closeDraftLibrary(); }
        catch (error) { status(error.message); }
      });
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'studio-delete'; remove.textContent = archived ? '永久刪除' : '封存草稿';
      remove.setAttribute('aria-label', `${archived ? '永久刪除' : '封存草稿'} ${item.card?.name || '未命名角色'}`);
      remove.addEventListener('click', async () => {
        const name = item.card?.name || '未命名角色';
        const message = archived
          ? `確定永久刪除「${name}」的封存草稿？這個動作無法復原；已加入角色庫的版本不受影響。`
          : `確定封存「${name}」？之後可從封存區還原；已加入角色庫的版本不受影響。`;
        if (!window.confirm(message)) return;
        try {
          if (archived) await database('delete', item.draftId);
          else await database('put', { ...item, archivedAt: Date.now() });
          if (draftId === item.draftId) showCard({ id: id(), name: '', avatar: DEFAULT_IMAGE }, null);
          await refreshList();
          status(archived ? '封存草稿已永久刪除；角色庫與故事存檔沒有改動。' : '草稿已封存，可從封存區還原。');
        }
        catch (error) { status(error.message); }
      });
      row.append(button);
      if (archived) {
        const restore = document.createElement('button'); restore.type = 'button'; restore.className = 'studio-restore'; restore.textContent = '還原草稿';
        restore.setAttribute('aria-label', `還原草稿 ${item.card?.name || '未命名角色'}`);
        restore.addEventListener('click', async () => {
          try {
            const restored = { ...item }; delete restored.archivedAt; restored.updatedAt = Date.now();
            await database('put', restored); showArchived = false; await refreshList(); status('草稿已還原。');
          } catch (error) { status(error.message); }
        });
        row.append(restore);
      }
      row.append(remove); list.append(row);
    }
    return records;
  }
  async function saveDraft() {
    const card = readCard();
    const records = await database('list');
    if (!draftId && records.length >= MAX_DRAFTS) throw new Error('本機草稿已達 100 張，請先匯出備份並刪除舊草稿。');
    const chosenId = draftId || id();
    const updatedAt = Date.now();
    await database('put', { draftId: chosenId, card, updatedAt });
    const verify = await database('get', chosenId);
    if (!verify || JSON.stringify(verify.card) !== JSON.stringify(card)) throw new Error('草稿寫入後驗證失敗，請立即匯出 JSON 備份。');
    draftId = chosenId;
    dirty = JSON.stringify(readCard()) !== JSON.stringify(card);
    await refreshList();
    status(dirty ? '已儲存先前版本；請再儲存最新修改' : '✓ 草稿已儲存在這台瀏覽器');
    return card;
  }
  function check(card) {
    if (!card.name || !card.id || !card.greeting || !card.system_prompt) throw new Error('請填寫名稱、角色 ID、核心設定與初始訊息。');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(card.id)) throw new Error('角色 ID 請使用英數、底線與連字號，最多 64 字元。');
    if (card.avatar !== DEFAULT_IMAGE && !/^https:\/\/[^\s]+$/i.test(card.avatar) && !/^assets\/[a-zA-Z0-9_./-]+$/.test(card.avatar)) throw new Error('圖片請使用 HTTPS 網址，或留白使用預設圖片。');
    return importer.inspect(toExport(card, true));
  }
  function toExport(card, includeMetadata = false) {
    const c = engine.normalize(card);
    const obj = {
      schema_version: '1.5',
      meta: { id: c.id, name: c.name, title: c.title, category: c.category, rating: c.rating, avatar: c.avatar, description: c.description, tags: c.tags, gender: c.gender, audience: c.audience, categories: c.categories, ...(c.author ? {author: c.author} : {}), ...(c.author_id ? {author_id: c.author_id} : {}), ...(c.creator ? {creator: c.creator} : {}), ...(c.creator_id ? {creator_id: c.creator_id} : {}) },
      content: { greeting: c.greeting, greeting_context: c.greeting_context, system_prompt: c.system_prompt, quote: c.quote, profile: c.profile, world: c.world, lore: c.lore, npc_rules: c.npc_rules, author_instructions: c.author_instructions, creator_notes: c.creator_notes, world_focus: c.world_focus, dynamic_prompts: c.dynamic_prompts },
      gameplay: { supported_modes: c.supported_modes, initial_state: c.initial_state, world_modules: c.world_modules, character_status: c.character_status, prompt: c.prompt_options, ...(c.story_startup ? { story_startup: c.story_startup } : {}), ...(c.timeline_policy ? { timeline_policy: c.timeline_policy } : {}), ...(c.actor_mode ? { actor_mode: c.actor_mode } : {}), ...(c.gameplay_ui ? { ui_schema: c.gameplay_ui } : {}) },
      presentation: { dialogue: c.dialogue, supported_display: c.supported_display, ui: c.ui, narrative: c.narrative_profile, ...(c.reading_background ? { reading_background: c.reading_background } : {}), ...(c.opening ? { opening: c.opening } : {}), ...(c.phone_ui ? { phone_ui: c.phone_ui } : {}), play_info_surface: c.play_info_surface }
    };
    if (c.asset_manifest) obj.asset_manifest = clone(c.asset_manifest);
    if (c.discovery) obj.meta.discovery = clone(c.discovery);
    if (includeMetadata && c.import_metadata) obj.import_metadata = c.import_metadata;
    return obj;
  }
  async function builtinIds() {
    if (builtInIds) return builtInIds;
    const response = await fetch('data/characters.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('無法確認內建角色 ID，為避免覆蓋原作品，本次加入已取消。');
    builtInIds = new Set((await response.json()).map(entry => entry.id));
    return builtInIds;
  }
  function confirmGameplay(card) {
    if (!card.gameplay_ui || !window.BAOGameplayUIComposerCore) return true;
    const report = window.BAOGameplayUIComposerCore.analyzeDraft(card.gameplay_ui, gameplayCore);
    return !report.summary.problems || window.confirm(`互動 UI 有 ${report.summary.problems} 個設定提醒。部分內容在遊玩時可能被略過或修正。原始設定仍會保留；要繼續嗎？可回到互動 UI 的設定檢查查看原因。`);
  }
  async function install() {
    const card = readCard();
    check(card);
    if (!confirmGameplay(card)) return false;
    if ((await builtinIds()).has(card.id)) throw new Error('角色 ID 與網站內建作品重複，請先更換 ID。');
    const existing = engine.loadCustom();
    if (existing.some(x => x.id === card.id) && !window.confirm(`本機角色「${card.id}」已存在。確定更新角色設定嗎？已有的故事存檔不會被改寫。`)) return false;
    if (!existing.some(x => x.id === card.id) && existing.length >= 100) throw new Error('本機角色庫已達 100 張上限，請先備份並移除舊角色。');
    await saveDraft();
    if (typeof engine.saveCustomAsync === 'function') await engine.saveCustomAsync(card);
    else engine.saveCustom(card);
    const saved = engine.loadCustom().find(x => x.id === card.id);
    if (!saved || saved.system_prompt !== card.system_prompt || saved.greeting !== card.greeting) throw new Error('本機角色庫寫入未通過驗證，請先匯出備份。');
    status('✓ 已加入這台裝置的角色庫。回首頁 → 探索角色即可試玩；沒有公開到 GitHub。');
    return saved;
  }
  function preview() {
    const c = readCard();
    $('studio-preview-name').textContent = c.name || '未命名角色';
    $('studio-preview-description').textContent = c.description || '尚未填寫簡介';
    $('studio-preview-greeting').textContent = c.greeting || '尚未填寫初始訊息';
    $('studio-preview-prompt').textContent = c.system_prompt || '尚未填寫核心設定';
    $('studio-preview-image').src = safeImage(c.avatar);
    $('studio-preview').classList.remove('hidden');
    $('studio-preview').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    status('預覽只顯示純文字，不會執行角色卡內的 HTML／JavaScript，也不會呼叫 AI。');
  }
  function download() {
    const card = readCard();
    check(card);
    if (!confirmGameplay(card)) return;
    const json = JSON.stringify(toExport(card), null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `${card.id}.bao-character.json`; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status('✓ 已產生夜灣 JSON。請自行保管檔案；酒館 V2 的未對應來源欄位不包含在這份匯出中。');
  }
  async function importDraft(file) {
    if (!confirmDiscard()) return;
    const result = await importer.prepareFile(file);
    const normalized = engine.normalize(result.character);
    const existing = await database('list');
    if (existing.length >= MAX_DRAFTS) throw new Error('本機草稿已達 100 張，請先備份並清理。');
    showArchived = false;
    showCard(normalized, null);
    dirty = true;
    const details = result.converted ? '酒館 V2 已轉換；來源進階功能未必能在本站使用，請檢查內容後再加入角色庫。' : '夜灣角色卡已載入，請確認後儲存草稿。';
    status(details);
    closeDraftLibrary();
  }
  async function createDraft(mode = 'immersive') {
    if (!confirmDiscard()) return false;
    showArchived = false;
    showCard({
      id: id(), name: '', avatar: DEFAULT_IMAGE,
      supported_modes: { immersive: true, world: mode === 'world' }
    }, null);
    await refreshList();
    closeDraftLibrary();
    return true;
  }
  function run(buttonId, action) {
    $(buttonId).addEventListener('click', async () => {
      const button = $(buttonId); button.disabled = true;
      try { await action(); } catch (error) { status('✕ ' + (error?.message || '操作失敗')); }
      finally { button.disabled = false; }
    });
  }
  const invalidatePreview = () => $('studio-preview').classList.add('hidden');
  form.addEventListener('input', invalidatePreview);
  form.addEventListener('change', invalidatePreview);
  form.addEventListener('input', event => { if (event.target.closest?.('#studio-npc-personality, #studio-gameplay-composer')) return; if (!loading) { dirty = true; status('尚未儲存修改'); } });
  form.addEventListener('change', event => { if (event.target.closest?.('#studio-npc-personality, #studio-gameplay-composer')) return; if (!loading) { dirty = true; status('尚未儲存修改'); } });
  form.addEventListener('input', event => {
    if (event.target.matches?.('[data-gameplay-theme-control]')) {
      const key = {gameplay_theme:'preset',gameplay_accent:'accent',gameplay_density:'density',gameplay_radius:'radius',gameplay_meter:'meter'}[event.target.name];
      if (key) editedThemeFields.add(key);
      window.dispatchEvent(new CustomEvent('bao:studio-gameplay-theme-changed'));
    }
  });
  form.addEventListener('submit', event => event.preventDefault());
  window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
  run('studio-add-inventory-action', addInventoryAction);
  $('studio-reset-action-preview').addEventListener('click', () => { actionPreview = null; $('studio-action-preview-status').textContent = '試算已重設，下次按鈕會從角色卡初始資源開始。'; });
  $('studio-cancel-action-edit').addEventListener('click', () => { finishActionEdit(); $('studio-action-status').textContent = '已取消編輯，原按鈕保留。'; });
  field('action_kind').addEventListener('change', syncPurchaseFields);
  syncPurchaseFields();
  run('studio-new', async () => { if (await createDraft('immersive')) window.BAOCharacterStudioFlow?.go('basic', true); });
  run('studio-save-draft', saveDraft);
  run('studio-preview-button', preview);
  run('studio-export', download);
  run('studio-install', install);
  $('studio-import').addEventListener('click', () => $('studio-file').click());
  $('studio-toggle-archived').addEventListener('click', async () => { showArchived = !showArchived; await refreshList(); });
  $('studio-file').addEventListener('change', async event => {
    const file = event.target.files?.[0]; if (!file) return;
    try { await importDraft(file); await refreshList(); } catch (error) { status('✕ ' + (error?.message || '匯入失敗')); }
    finally { event.target.value = ''; }
  });
  window.BAOCharacterStudio = {
    readCard,
    getInitialNPCs: () => clone(base.initial_state?.npcs || []),
    getWorldbookLibrary: () => clone(base.initial_state?.worldbookLibrary || {
      version: 1, enabled: [], installed: [], pinned: {}
    }),
    addWorldbookPack: input => {
      const core = window.YoruWorldbookLibraryCore;
      if (!core) throw new Error("世界書匯入模組尚未載入。");
      const pack = core.normalizePack(input);
      const current = window.BAOCharacterStudio.getWorldbookLibrary();
      if (current.installed.length >= 6) throw new Error("一張角色卡最多附加 6 本私人世界書。");
      if (current.installed.some(item => item.meta.id === pack.meta.id) || current.pinned[pack.meta.id])
        throw new Error("這份世界書已存在目前角色卡；請先移除舊版本，再匯入新檔。");
      const next = { ...current, installed: [...current.installed, pack] };
      if (JSON.stringify(next).length > 3500000) throw new Error("角色卡附加世界書資料超過 3.5 MB。");
      base = { ...base, initial_state: { ...base.initial_state, worldbookLibrary: next } };
      dirty = true;
      invalidatePreview();
      status("✓ 世界書已加入目前角色卡，尚未儲存草稿；開局預設不啟用。");
      window.dispatchEvent(new CustomEvent("bao:studio-worldbook-changed"));
      return pack;
    },
    setWorldbookPackEnabled: (packId, enabled) => {
      const current = window.BAOCharacterStudio.getWorldbookLibrary();
      if (!current.installed.some(item => item.meta.id === packId)) throw new Error("找不到這本私人世界書。");
      const selected = new Set(current.enabled);
      if (enabled) selected.add(packId); else selected.delete(packId);
      base = { ...base, initial_state: { ...base.initial_state,
        worldbookLibrary: { ...current, enabled: [...selected] } } };
      dirty = true;
      invalidatePreview();
      status("世界書開局設定已修改，請儲存草稿。");
      window.dispatchEvent(new CustomEvent("bao:studio-worldbook-changed"));
    },
    setWorldbookEntryReviewed: (packId, entryId) => {
      const current = window.BAOCharacterStudio.getWorldbookLibrary();
      const pack = current.installed.find(item => item.meta.id === packId);
      const entry = pack?.entries?.find(item => item.id === entryId);
      if (!entry || !entry.review_required) throw new Error("這個世界書條目不需要審核，或已完成審核。");
      entry.review_required = false;
      base = { ...base, initial_state: { ...base.initial_state, worldbookLibrary: current } };
      dirty = true;
      invalidatePreview();
      status("已確認世界書條目內容；只有啟用整本世界書後，相關內容才可能進入模型。請儲存草稿。");
      window.dispatchEvent(new CustomEvent("bao:studio-worldbook-changed"));
    },
    removeWorldbookPack: packId => {
      const current = window.BAOCharacterStudio.getWorldbookLibrary();
      if (!current.installed.some(item => item.meta.id === packId)) throw new Error("找不到這本私人世界書。");
      base = { ...base, initial_state: { ...base.initial_state, worldbookLibrary: {
        ...current,
        installed: current.installed.filter(item => item.meta.id !== packId),
        enabled: current.enabled.filter(id => id !== packId)
      } } };
      dirty = true;
      invalidatePreview();
      status("已從目前角色卡移除世界書，請儲存草稿。");
      window.dispatchEvent(new CustomEvent("bao:studio-worldbook-changed"));
    },
    setInitialNPCs: npcs => {
      if (!Array.isArray(npcs) || npcs.length > 50) throw new Error("初始 NPC 名冊最多 50 人。");
      base = {...base, initial_state:{...(base.initial_state || {}), npcs:clone(npcs)}};
      dirty = true;
      $('studio-preview').classList.add('hidden');
      status("初始 NPC 已修改，尚未儲存草稿。");
      window.dispatchEvent(new CustomEvent("bao:studio-npcs-changed"));
    },
    getAuthorStatusData: () => ({
      name: text('name'),
      world: text('mode') === 'world',
      character_status: clone(base.character_status || {}),
      initial_state: clone(base.initial_state || {})
    }),
    setAuthorStatusData: data => {
      if (!data || !data.character_status || !data.initial_state || !window.BAOStudioStatusTemplatesCore) {
        throw new Error('人物狀態資料格式無效。');
      }
      window.BAOStudioStatusTemplatesCore.fields(data);
      const initial = data.initial_state.character_statuses || {};
      if (typeof initial !== 'object' || Array.isArray(initial)) throw new Error('人物初始值格式無效。');
      base = {
        ...base,
        character_status: clone(data.character_status),
        initial_state: {...(base.initial_state || {}), character_statuses: clone(initial)}
      };
      dirty = true;
      $('studio-preview').classList.add('hidden');
      status('人物數值已修改，尚未儲存草稿。');
      window.dispatchEvent(new CustomEvent('bao:studio-status-changed'));
    },
    getGameplayUI: () => clone(readGameplayUI()),
    getGameplayPreviewData: () => ({initial_state:clone(base.initial_state || {}),world_modules:clone(base.world_modules || [])}),
    getGameplayUIActivation: () => clone({supported_display:base.supported_display,play_info_surface:base.play_info_surface}),
    setGameplayUI: (ui, activation = null) => {
      if (editingAction) throw new Error('請先儲存或取消正在編輯的操作按鈕，再調整面板。');
      const previouslyEnabled = Boolean(base.gameplay_ui) && base.gameplay_ui.enabled !== false;
      base = {...base,gameplay_ui:clone(ui)};
      editedThemeFields.clear();
      if (ui && !previouslyEnabled) {
        base.supported_display = {...base.supported_display,ui:true};
        if (base.play_info_surface !== 'phone') base.play_info_surface = 'game-ui';
      }
      if(activation&&typeof activation==='object'){for(const key of ['supported_display','play_info_surface']){if(Object.prototype.hasOwnProperty.call(activation,key))base[key]=clone(activation[key]);else delete base[key];}}
      const theme = gameplayCore.normalizeTheme(ui?.theme);
      for (const [name,key] of Object.entries({gameplay_theme:'preset',gameplay_accent:'accent',gameplay_density:'density',gameplay_radius:'radius',gameplay_meter:'meter'})) field(name).value=theme[key] || '';
      syncGameplayThemeControls(Boolean(ui));
      finishActionEdit(); renderInventoryActions();
      dirty=true; $('studio-preview').classList.add('hidden'); status('互動 UI 已修改，請儲存草稿。');
      window.dispatchEvent(new CustomEvent('bao:studio-gameplay-changed'));
    },
    toExport: card => toExport(card || readCard()),
    installLocal: install,
    listDrafts: () => database('list'),
    createDraft,
    getState: () => ({ draftId, dirty, hasDraft: Boolean(draftId) })
  };
  $('studio-preview-image').addEventListener('error', () => { $('studio-preview-image').src = DEFAULT_IMAGE; });
  (async () => {
    showCard({ id: id(), name: '', avatar: DEFAULT_IMAGE });
    try {
      await refreshList();
      // The fragment carries only the opaque local draft ID, never card contents.
      const returned = new URLSearchParams(window.location.hash.slice(1)).get('studio-draft');
      if (returned && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(returned)) {
        const record = await database('get', returned);
        if (!dirty && !draftId) {
          if (record?.card && !record.archivedAt) {
            showCard(record.card, record.draftId);
            await refreshList();
            status('已返回原本的試玩草稿，可以繼續編輯。');
          } else {
            status('找不到原本的試玩草稿，請從本機草稿清單選擇作品。');
          }
        }
        return;
      }
      if (!dirty && !draftId) status('可以開始建立角色卡，記得儲存草稿與匯出備份。');
    }
    catch (error) { status('✕ ' + error.message + ' 仍可編輯並匯出 JSON。'); }
  })();
})();

/* Opt-in Drive sync: player owns appDataFolder; OAuth token only lives in memory. */
(() => {
  'use strict';
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const PREFIX = 'bao-lab-story-v1-';
  const DELETED_PREFIX = 'bao-lab-deleted-v1-';
  const DRIVE = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const CLIENT_ID = String(window.BAOGoogleDriveConfig?.clientId || '').trim();
  const Library = window.BAOStoryLibrary;
  const Backup = window.BAOStoryBackup;
  if (!Library || !Backup || !window.Storage) return;
  let token = '';
  let expiresAt = 0;
  let account = '';
  let connectionEpoch = 0;
  let busy = false;
  let timer = null;
  let scriptPromise = null;
  let note = () => {};
  let refresh = () => {};
  const autoKey = 'bao-lab:gdrive:auto-v1';
  const stateKey = id => 'bao-lab:gdrive:sync-v1:' + id;
  const autoEnabled = () => localStorage.getItem(autoKey) === 'yes';
  const validId = value => /^story-[\w-]{8,100}$/.test(String(value || ''));
  const filename = id => PREFIX + id + '.json';
  const authorized = () => Boolean(token && Date.now() < expiresAt - 60000);
  const connected = () => Boolean(account && authorized());
  const state = () => {
    try { return JSON.parse(localStorage.getItem(stateKey(account)) || '{}'); }
    catch { return {}; }
  };
  const saveState = value => localStorage.setItem(stateKey(account), JSON.stringify(value));
  const errorText = error => error?.message || String(error || '未知錯誤');

  async function request(url, options = {}) {
    // about.get establishes the account identity; account is not known at this point.
    if (!authorized()) throw new Error('Google 授權已到期，請按「重新連結」後再同步。');
    const response = await fetch(url, { ...options, headers: { Authorization: 'Bearer ' + token, ...(options.headers || {}) } });
    if (!response.ok) {
      if (response.status === 401) { token = ''; expiresAt = 0; account = ''; refresh(); }
      let detail = '';
      try { detail = (await response.json()).error?.message || ''; } catch {}
      throw new Error('Google Drive ' + response.status + (detail ? '：' + detail : '，請稍後再試。'));
    }
    return response;
  }
  const json = async (url, options) => (await request(url, options)).json();

  async function listRemote() {
    const files = [];
    let page = '';
    do {
      const query = new URLSearchParams({ spaces: 'appDataFolder', q: "(name contains 'bao-lab-story-v1-' or name contains 'bao-lab-deleted-v1-') and trashed = false", pageSize: '1000', fields: 'nextPageToken,incompleteSearch,files(id,name,version,modifiedTime)' });
      if (page) query.set('pageToken', page);
      const data = await json(DRIVE + '/files?' + query);
      if (data.incompleteSearch) throw new Error('Google Drive 檔案清單不完整，本次停止同步。');
      files.push(...(data.files || []).filter(file => (file.name.startsWith(PREFIX) || file.name.startsWith(DELETED_PREFIX)) && file.name.endsWith('.json')));
      page = data.nextPageToken || '';
    } while (page);
    return files;
  }
  const readRemote = async file => {
    const body = await (await request(DRIVE + '/files/' + encodeURIComponent(file.id) + '?alt=media')).json();
    const safe = Backup.sanitizeBundle(body);
    const id = safe.story?.storyId;
    if (!validId(id) || file.name !== filename(id)) throw new Error('雲端故事的識別碼與檔名不一致。');
    if (Number(safe.version || 1) > Backup.version) throw new Error('雲端故事格式較新，請先更新夜灣。');
    return safe;
  };
  async function makeRemote(id, bundle, deleted = false) {
    const boundary = 'bao_' + crypto.randomUUID().replace(/-/g, '');
    const body = new Blob([
      '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify({ name: deleted ? DELETED_PREFIX + id + '.json' : filename(id), parents: ['appDataFolder'], mimeType: 'application/json' }),
      '\r\n--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(bundle), '\r\n--' + boundary + '--'
    ]);
    return json(UPLOAD + '/files?uploadType=multipart&fields=id,name,version', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body
    });
  }
  async function updateRemote(file, bundle) {
    // Best-effort version check, NOT an atomic cross-device lock.
    const current = await json(DRIVE + '/files/' + encodeURIComponent(file.id) + '?fields=id,version,trashed');
    if (current.trashed || String(current.version) !== String(file.version)) throw new Error('雲端故事剛被其他裝置更新；請重新同步，避免覆蓋。');
    return json(UPLOAD + '/files/' + encodeURIComponent(file.id) + '?uploadType=media&fields=id,name,version', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bundle)
    });
  }
  const activeChat = id => Library.refs().storyId === id && document.getElementById('chat-view')?.classList.contains('active');

  async function restoreStableBundle(bundle) {
    const safe = Backup.sanitizeBundle(bundle);
    const id = String(safe.story?.storyId || '');
    if (!validId(id) || !await Library.open()) throw new Error('無法辨識雲端故事或本機故事庫不可用。');
    if ((await Library.allRecords()).some(record => record.kind === 'deletion' && record.storyId === id)) throw new Error('這個故事已有本機刪除紀錄，停止下載。');
    if (activeChat(id)) throw new Error('這個故事正在遊玩，請先離開故事並重新整理，再下載雲端進度。');
    const previous = Library.refs();
    const previousRecords = await Library.allRecords();
    const existing = previousRecords.some(record => record.kind === 'story' && record.storyId === id);
    const chapterIds = new Set(safe.chapters.map(chapter => chapter.chapterId));
    if ([...chapterIds].some(chapterId => !/^(chapter|branch)-[\w-]{8,100}$/.test(chapterId))) throw new Error('雲端故事章節識別碼不合法。');
    try {
      for (const chapter of safe.chapters) {
        const payload = Storage.sanitizeImportedStory(chapter.payload);
        payload.savedAt = chapter.updatedAt;
        payload._library = {
          storyId: id, chapterId: chapter.chapterId, storyCreatedAt: safe.story.createdAt,
          chapterCreatedAt: chapter.createdAt, chapterLabel: chapter.label,
          parentChapterId: chapter.parentChapterId || '', branchPointMessageId: chapter.branchPointMessageId || '',
          branchPointSeq: chapter.branchPointSeq, branchPointPreview: chapter.branchPointPreview || ''
        };
        Library.adoptRefs(payload);
        if (!await Library.persist(payload)) throw new Error('章節寫入本機故事庫失敗。');
        const messageIds = new Set((payload.chat?.messages || []).map(message => String(message.id || '')));
        const checkpoints = (chapter.checkpoints || []).filter(checkpoint => messageIds.has(checkpoint.messageId)).map(checkpoint => {
          const clean = Storage.scrubSecrets(Storage.clone(checkpoint.payload));
          clean.config = clean.config || {};
          clean.config.api = { ...(clean.config.api || {}), key: '' };
          clean.state = clean.state || {};
          clean.state.config = clean.config;
          clean.chat = clean.chat || {};
          delete clean.chat.messages;
          clean._library = Storage.clone(payload._library);
          return {
            id: 'checkpoint:' + id + ':' + chapter.chapterId + ':' + checkpoint.messageId,
            kind: 'checkpoint', storyId: id, chapterId: chapter.chapterId, messageId: checkpoint.messageId,
            seq: checkpoint.seq, updatedAt: checkpoint.updatedAt, payload: clean
          };
        });
        if (checkpoints.length) await Library.transaction('readwrite', store => checkpoints.forEach(record => store.put(record)));
      }
      const records = await Library.allRecords();
      const story = records.find(record => record.kind === 'story' && record.storyId === id);
      const selected = chapterIds.has(safe.activeChapterId) ? safe.activeChapterId : safe.chapters[0].chapterId;
      story.title = String(safe.story.title || story.title || '雲端故事').slice(0, 100);
      story.createdAt = safe.story.createdAt;
      story.updatedAt = safe.story.updatedAt;
      story.activeChapterId = selected;
      const stale = existing ? records.filter(record => record.storyId === id && record.chapterId && !chapterIds.has(record.chapterId)) : [];
      await Library.transaction('readwrite', store => { store.put(story); stale.forEach(record => store.delete(record.id)); });
      const autosave = Storage.loadStory();
      if (!autosave || autosave._library?.storyId === id) {
        const restored = await Library.reconstruct(id, selected);
        if (restored) {
          Storage._commitOperation({ type: 'saveStory', payload: restored });
          await Storage.flush();
        }
      }
      window.BAORefreshSaveUI?.();
    } finally {
      if (previous.storyId && previous.chapterId) Library.adoptRefs({ _library: previous });
      else Library.clearRefs();
    }
  }

  function ensureGIS() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    if (!scriptPromise) scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error('無法載入 Google 登入服務。'));
      document.head.append(script);
    }).catch(error => { scriptPromise = null; throw error; });
    return scriptPromise;
  }
  async function connect() {
    if (!CLIENT_ID) throw new Error('站長尚未設定 Google OAuth Client ID；Google 登入目前未開放。');
    if (busy) throw new Error('Google Drive 正在處理其他操作，請稍後再試。');
    busy = true;
    connectionEpoch++;
    // Never associate a newly granted token with the previous Drive identity.
    token = ''; expiresAt = 0; account = '';
    if (timer) { clearTimeout(timer); timer = null; }
    refresh();
    try {
      if (!window.google?.accounts?.oauth2) await ensureGIS();
      const result = await new Promise((resolve, reject) => {
        const fail = response => reject(new Error(response?.error || response?.type || 'Google 授權沒有完成。'));
        const client = google.accounts.oauth2.initTokenClient({
          client_id: CLIENT_ID, scope: SCOPE,
          callback: response => response?.access_token ? resolve(response) : fail(response),
          error_callback: fail
        });
        client.requestAccessToken({ prompt: 'consent' });
      });
      token = result.access_token;
      expiresAt = Date.now() + Number(result.expires_in || 3500) * 1000;
      const info = await json(DRIVE + '/about?fields=user(permissionId)');
      if (!info.user?.permissionId) throw new Error('Google 沒有提供帳號識別碼，已停止同步以避免混用帳號。');
      account = String(info.user.permissionId);
      note('已連結 Google Drive。故事只會存入你帳號的夜灣專用資料空間。');
      return account;
    } catch (error) {
      token = ''; expiresAt = 0; account = '';
      throw error;
    } finally {
      busy = false; refresh();
    }
  }
  function disconnect() {
    connectionEpoch++;
    token = ''; expiresAt = 0; account = '';
    if (timer) clearTimeout(timer);
    note('已在這個頁面中中斷連結；本機故事不受影響。'); refresh();
  }

  async function sync() {
    if (busy) return { busy: true };
    if (!connected()) throw new Error('請先連結 Google Drive，授權到期時請重新連結。');
    busy = true;
    refresh();
    const result = { uploaded: 0, downloaded: 0, skipped: 0, conflicts: 0, errors: [] };
    try {
      const activeStoryId = Library.refs().storyId;
      const saveActive = activeChat(activeStoryId) && window.App?.activeCharacter && window.GameState?.current;
      let activeSaveOK = true;
      if (saveActive) {
        if (window.App.__requestPending || window.App.__exitHandoff || window.App.__sendMessageTasks?.size
            || window.Chat?.summarizing || window.BAOStoryMaintenanceLock?.has?.(window.GameState.current))
          throw new Error('故事仍在生成或整理中，請完成或取消後再同步。');
        if (Storage.saveStory() === false) throw new Error('目前故事無法儲存，已停止同步。');
        try { await Storage.flush?.(); }
        catch { activeSaveOK = false; }
        if (activeSaveOK && window.BAOStorageWriteGuard?.verify)
          activeSaveOK = window.BAOStorageWriteGuard.verify(Storage.loadStory()).ok;
      }
      if (!await Library.flush()) throw new Error('本機故事庫無法使用，已停止同步。');
      const local = await Library.listStories();
      const remoteFiles = await listRemote();
      const deletions = new Map((await Library.allRecords?.() || []).filter(record => record.kind === 'deletion').map(record => [record.storyId, record]));
      const cloudDeleted = new Set(remoteFiles.filter(file => file.name.startsWith(DELETED_PREFIX)).map(file => file.name.slice(DELETED_PREFIX.length, -5)).filter(validId));
      const groups = new Map();
      remoteFiles.filter(file => file.name.startsWith(PREFIX)).forEach(file => {
        const id = file.name.slice(PREFIX.length, -5);
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(file);
      });
      const localMap = new Map(local.map(story => [story.storyId, story]));
      const syncMap = state();
      for (const id of new Set([...(saveActive ? [activeStoryId] : []), ...localMap.keys(), ...groups.keys(), ...deletions.keys(), ...cloudDeleted])) {
        if (!validId(id)) continue;
        // Availability does not imply durable chapter writes. Check before
        // comparing timestamps, applying deletions, or declaring no changes.
        try {
          if (id === activeStoryId && !activeSaveOK) throw new Error('本機自動存檔尚未成功寫入，已停止這份故事的同步；請保留本頁並重試儲存。');
          if (!await Library.flush(id)) throw new Error('本機故事尚未成功儲存，已略過同步；請重試儲存後再同步。');
        } catch (error) {
          result.errors.push((localMap.get(id)?.title || id) + '：' + errorText(error));
          continue;
        }
        if (deletions.has(id) || cloudDeleted.has(id)) {
          try {
            if (!cloudDeleted.has(id)) await makeRemote(id, { storyId: id, deletedAt: deletions.get(id).deletedAt }, true);
            for (const file of groups.get(id) || []) await request(DRIVE + '/files/' + encodeURIComponent(file.id), { method: 'DELETE' });
            const remaining = localMap.get(id);
            if (remaining) {
              const baseline = syncMap[id];
              if (activeChat(id) || !baseline || baseline.updatedAt !== remaining.updatedAt) {
                result.conflicts++;
                result.errors.push('「' + remaining.title + '」已在其他裝置刪除；本機有未確認的進度，已保留本機但不再上傳。請匯出備份後自行決定。');
              } else await Library.deleteStory(id);
            }
            result.skipped++;
          } catch (error) { result.errors.push(id + '：' + errorText(error)); }
          continue;
        }
        const files = groups.get(id) || [];
        if (files.length > 1) {
          result.conflicts++;
          result.errors.push('「' + (localMap.get(id)?.title || id) + '」有重複的雲端檔案，請先人工確認。');
          continue;
        }
        const remote = files[0];
        const story = localMap.get(id);
        const baseline = syncMap[id];
        if (!remote && story) {
          try {
            const bundle = await Backup.buildBundle(id);
            const uploaded = await makeRemote(id, bundle);
            syncMap[id] = { fileId: uploaded.id, version: String(uploaded.version), updatedAt: bundle.story.updatedAt };
            result.uploaded++;
          } catch (error) { result.errors.push((story.title || id) + '：' + errorText(error)); }
          continue;
        }
        if (remote && !story) {
          try {
            await restoreStableBundle(await readRemote(remote));
            const imported = (await Library.listStories()).find(item => item.storyId === id);
            syncMap[id] = { fileId: remote.id, version: String(remote.version), updatedAt: imported?.updatedAt || '' };
            result.downloaded++;
          } catch (error) { result.errors.push(id + '：' + errorText(error)); }
          continue;
        }
        if (!remote || !story) continue;
        const known = baseline?.fileId === remote.id;
        const changedLocal = !known || baseline.updatedAt !== story.updatedAt;
        const changedRemote = !known || String(baseline.version) !== String(remote.version);
        if (changedLocal && changedRemote) {
          result.conflicts++;
          result.errors.push('「' + (story.title || id) + '」兩端版本尚未確認一致，已保留雙方資料，不會覆蓋。');
          continue;
        }
        if (changedRemote) {
          if (activeChat(id)) { result.conflicts++; result.errors.push('「' + story.title + '」正在遊玩；先離開故事並重新整理，再同步更新。'); continue; }
          try {
            await restoreStableBundle(await readRemote(remote));
            syncMap[id] = { fileId: remote.id, version: String(remote.version), updatedAt: (await Library.listStories()).find(item => item.storyId === id)?.updatedAt || '' };
            result.downloaded++;
          } catch (error) { result.errors.push(story.title + '：' + errorText(error)); }
          continue;
        }
        if (changedLocal) {
          try {
            const bundle = await Backup.buildBundle(id);
            const uploaded = await updateRemote(remote, bundle);
            syncMap[id] = { fileId: remote.id, version: String(uploaded.version), updatedAt: bundle.story.updatedAt };
            result.uploaded++;
          } catch (error) { result.errors.push(story.title + '：' + errorText(error)); }
        } else result.skipped++;
      }
      saveState(syncMap);
      window.BAORefreshSaveUI?.();
      note(`同步結果：上傳 ${result.uploaded}、下載 ${result.downloaded}、無變動 ${result.skipped}、待確認 ${result.conflicts}。` + (result.errors.length ? '\n' + result.errors.join('\n') : ''));
      return result;
    } finally { busy = false; refresh(); }
  }

  async function deleteCloudStory(id) {
    if (!validId(id) || !connected() || busy) throw new Error('請先連結 Google，並等待同步完成。');
    busy = true; refresh();
    try {
      await makeRemote(id, { storyId: id, deletedAt: new Date().toISOString() }, true);
      // Delete only story payloads; retain the durable deletion marker for offline devices.
      for (const file of await listRemote()) {
        if (file.name === filename(id)) await request(DRIVE + '/files/' + encodeURIComponent(file.id), { method: 'DELETE' });
      }
      note('已刪除雲端備份。本機進度保留；其他裝置同步時會辨識刪除紀錄。');
    } finally { busy = false; refresh(); }
  }

  function schedule() {
    if (!autoEnabled() || !connected() || busy) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; sync().catch(error => note('自動同步未完成：' + errorText(error))); }, 60000);
  }
  async function installSaveHook() {
    await Library.open();
    Library.install();
    if (Storage.saveStory._baoDriveHook) return;
    const original = Storage.saveStory.bind(Storage);
    const wrapped = (...args) => { const success = original(...args); if (success) schedule(); return success; };
    wrapped._baoDriveHook = true;
    Storage.saveStory = wrapped;
  }
  function installUI() {
    const nav = document.querySelector('.topbar nav');
    if (!nav || document.getElementById('bao-drive-button')) return;
    const button = document.createElement('button');
    button.id = 'bao-drive-button'; button.type = 'button'; button.textContent = '雲端故事';
    nav.append(button);
    const panel = document.createElement('dialog');
    panel.id = 'bao-drive-panel';
    panel.style.cssText = 'max-width:min(92vw,520px);width:100%;max-height:85vh;overflow:auto;border-radius:16px;padding:20px;background:#1b1d28;color:#fff;border:1px solid #555;box-shadow:0 14px 60px #0009';
    const title = document.createElement('h2'); title.textContent = 'Google Drive 故事同步';
    const description = document.createElement('p');
    description.textContent = '故事優先保存在本機，經你授權才會上傳到自己的 Google 雲端硬碟。API Key 不同步。首次換裝置請先按「立即同步」下載。';
    const status = document.createElement('p'); status.setAttribute('role', 'status'); status.style.whiteSpace = 'pre-wrap';
    const connectButton = document.createElement('button'); connectButton.type = 'button'; connectButton.className = 'primary';
    const syncButton = document.createElement('button'); syncButton.type = 'button'; syncButton.className = 'secondary'; syncButton.textContent = '立即同步';
    const disconnectButton = document.createElement('button'); disconnectButton.type = 'button'; disconnectButton.className = 'secondary'; disconnectButton.textContent = '中斷連結';
    const closeButton = document.createElement('button'); closeButton.type = 'button'; closeButton.className = 'secondary'; closeButton.textContent = '關閉';
    const autoLabel = document.createElement('label'); autoLabel.style.cssText = 'display:block;margin:12px 0';
    const auto = document.createElement('input'); auto.type = 'checkbox'; auto.checked = autoEnabled();
    autoLabel.append(auto, document.createTextNode(' 啟用自動同步（儲存後約一分鐘合併上傳；授權到期會暫停）'));
    const actions = document.createElement('div'); actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    actions.append(connectButton, syncButton, disconnectButton, closeButton);
    const manageButton = document.createElement('button'); manageButton.type = 'button'; manageButton.className = 'secondary'; manageButton.textContent = '查看雲端存檔';
    const listing = document.createElement('div');
    actions.append(manageButton);
    manageButton.onclick = async () => {
      if (busy || !connected()) return;
      busy = true; refresh(); listing.replaceChildren();
      try {
        const files = await listRemote();
        const deleted = new Set(files.filter(file => file.name.startsWith(DELETED_PREFIX)).map(file => file.name.slice(DELETED_PREFIX.length, -5)));
        for (const file of files.filter(file => file.name.startsWith(PREFIX))) {
          const id = file.name.slice(PREFIX.length, -5);
          if (!validId(id) || deleted.has(id)) continue;
          const bundle = await readRemote(file);
          const row = document.createElement('div'); row.style.cssText = 'margin:12px 0;overflow-wrap:anywhere';
          const label = document.createElement('p'); label.textContent = (bundle.story.title || id) + '｜' + (file.modifiedTime || bundle.story.updatedAt || '');
          const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '刪除雲端備份';
          remove.onclick = async () => {
            if (!window.confirm('刪除「' + (bundle.story.title || id) + '」的雲端備份？其他裝置同步後會套用刪除；本機未同步的進度會保留供確認。')) return;
            try { await deleteCloudStory(id); row.remove(); } catch (error) { note(errorText(error)); }
          };
          row.append(label, remove); listing.append(row);
        }
        if (!listing.childNodes.length) listing.textContent = '沒有可用的雲端存檔。';
      } catch (error) { note(errorText(error)); }
      finally { busy = false; refresh(); }
    };
    const privateSection = document.createElement('section');
    privateSection.hidden = window.BAOGoogleDriveConfig?.privateCharacterSyncEnabled !== true;
    const privateTitle=document.createElement('h3');privateTitle.textContent='私人角色庫';
    const privateHint=document.createElement('p');privateHint.textContent='選擇自己的角色，手動備份到同一 Google 帳號。角色不公開，與故事同步分開；雲端 JSON 沒有端對端加密。';
    const privateActions=document.createElement('div');
    privateActions.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
    const privateLocal=document.createElement('button');privateLocal.type='button';privateLocal.textContent='備份本機角色';
    const privateCloud=document.createElement('button');privateCloud.type='button';privateCloud.textContent='下載雲端角色';
    const privateListing=document.createElement('div');
    privateActions.append(privateLocal,privateCloud);
    privateSection.append(privateTitle,privateHint,privateActions,privateListing);
    let selectionEpoch=0;
    const clearPrivate=()=>{selectionEpoch++;privateListing.replaceChildren();};
    const publicIds=async()=>{
      const response=await fetch('data/characters.json',{cache:'no-store'});
      if(!response.ok)throw new Error('無法確認公開角色目錄，已停止。');
      const data=await response.json();
      if(!Array.isArray(data)||data.some(x=>typeof x.id!=='string'))throw new Error('公開角色目錄無效。');
      return data.map(x=>x.id);
    };
    const showPrivate=async direction=>{
      clearPrivate();
      const selection=selectionEpoch,epoch=connectionEpoch;
      const ensure=()=>{
        if(selection!==selectionEpoch||epoch!==connectionEpoch||!connected()||!panel.hasAttribute('open'))
          throw new Error('角色選取已失效，請重新選擇。');
      };
      const engine=window.CharacterEngine || (typeof CharacterEngine!=='undefined'?CharacterEngine:null);
      try{
        ensure();
        if(!engine?.exportPrivateCharacter||!engine?.restorePrivateCharacter||!window.BAOPrivateCharacterSyncCore)
          throw new Error('角色庫尚未準備完成，請稍後重試。');
        await engine.readyCustomLibrary();ensure();
        const local=await engine.loadCustomAsync();ensure();
        const entries=direction==='upload'?local.map(x=>({id:x.id,name:x.name})):await listPrivateCharacters();
        ensure();
        for(const entry of entries){
          const row=document.createElement('div');row.style.cssText='margin:10px 0;overflow-wrap:anywhere';
          const label=document.createElement('p');label.textContent=entry.name||entry.id;
          const action=document.createElement('button');action.type='button';action.textContent=direction==='upload'?'選取備份':'下載到本機';
          action.disabled=Boolean(entry.conflict);
          if(entry.conflict)label.textContent+='｜有重複雲端版本，保留資料待確認';
          action.onclick=async()=>{
            action.disabled=true;
            try{
              ensure();
              const ids=await publicIds();ensure();
              if(direction==='upload'){
                const record=await engine.exportPrivateCharacter(entry.id);ensure();
                if(!record)throw new Error('找不到本機角色。');
                const prior=await window.BAOPrivateCharacterSyncCore.prepare(record,{selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:ids});
                const preview=document.createElement('details');const summary=document.createElement('summary');summary.textContent='檢視將上傳的角色設定（含世界書及正則）';
                const pre=document.createElement('pre');pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:35vh;overflow:auto';pre.textContent=JSON.stringify(prior.record.character,null,2);
                const media=document.createElement('p');media.textContent='本機素材：'+prior.record.assets.length+' 張圖片'+(prior.record.cover?'及封面':'')+'。不含聊天、API Key；作者文字請自行確認沒有秘密。';
                preview.append(summary,pre,media);preview.open=true;
                const confirm=document.createElement('button');confirm.type='button';confirm.textContent='確認備份自己有權儲存的角色';
                row.append(preview,confirm);
                confirm.onclick=async()=>{
                  confirm.disabled=true;
                  try{
                    ensure();
                    const current=await engine.exportPrivateCharacter(entry.id);ensure();
                    const checked=await window.BAOPrivateCharacterSyncCore.prepare(current,{selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:ids});
                    if(checked.fingerprint!==prior.fingerprint)throw new Error('角色內容已變更，請重新選取。');
                    ensure();
                    const result=await transferPrivateCharacter({id:entry.id,direction:'upload',selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:ids,record:current,ensureSelection:ensure});
                    note(result.status==='uploaded'?'私人角色已備份。':result.status==='unchanged'?'雲端已有相同角色。':'雲端已有不同或重複版本，已保留資料，未覆寫。');
                  }catch(error){note(errorText(error));}finally{confirm.disabled=false;}
                };
              }else{
                if(!window.confirm('將選取的私人角色下載到本機？若已有同 ID 角色，不會覆寫。'))return;
                ensure();
                const result=await transferPrivateCharacter({id:entry.id,direction:'download',selected:true,publicIds:ids,ensureSelection:ensure,
                  restoreLocal:async(envelope,sessionEnsure)=>{
                    const guard=()=>{ensure();sessionEnsure();};
                    guard();
                    const existing=await engine.exportPrivateCharacter(entry.id);guard();
                    if(existing){
                      const prepared=await window.BAOPrivateCharacterSyncCore.prepare(existing,{selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:ids});
                      return prepared.fingerprint===envelope.fingerprint?'unchanged':'conflict';
                    }
                    await engine.restorePrivateCharacter(envelope,ids,guard);
                    return 'downloaded';
                  }});
                note(result.status==='downloaded'?'已下載私人角色，可從原角色庫開啟。':result.status==='unchanged'?'本機已有相同角色。':'未下載：找不到備份或有版本衝突，原資料保留。');
              }
            }catch(error){note(errorText(error));}finally{action.disabled=direction==='upload'&&Boolean(row.querySelector('details'));}
          };
          row.append(label,action);privateListing.append(row);
        }
        if(!entries.length)privateListing.textContent=direction==='upload'?'沒有本機私人角色。':'沒有私人角色雲端備份。';
      }catch(error){note(errorText(error));}
    };
    privateLocal.onclick=()=>showPrivate('upload');
    privateCloud.onclick=()=>showPrivate('download');
    panel.addEventListener('close',clearPrivate);
    panel.append(title, description, autoLabel, actions, status, listing,privateSection);
    document.body.append(panel);
    note = message => { status.textContent = message; };
    refresh = () => {
      manageButton.disabled = busy || !connected();
      privateLocal.disabled=busy||!connected();privateCloud.disabled=busy||!connected();
      connectButton.textContent = connected() ? '重新連結' : '連結 Google';
      connectButton.disabled = busy || !CLIENT_ID;
      syncButton.disabled = busy || !connected();
      disconnectButton.disabled = busy || !token;
      syncButton.textContent = busy ? '同步中…' : '立即同步';
    };
    button.onclick = () => {
      refresh();
      if (panel.showModal) panel.showModal(); else panel.setAttribute('open', '');
      if (CLIENT_ID && !window.google?.accounts?.oauth2) ensureGIS().catch(error => note(errorText(error)));
    };
    closeButton.onclick = () => panel.close ? panel.close() : panel.removeAttribute('open');
    connectButton.onclick = async () => { clearPrivate(); try { await connect(); } catch (error) { note(errorText(error)); refresh(); } };
    syncButton.onclick = () => sync().catch(error => note(errorText(error)));
    disconnectButton.onclick = () => { clearPrivate(); disconnect(); };
    auto.onchange = () => {
      localStorage.setItem(autoKey, auto.checked ? 'yes' : 'no');
      if (auto.checked) schedule(); else clearTimeout(timer);
    };
    note(CLIENT_ID ? '尚未連結 Google。第一次同步前建議先匯出一份故事備份。' : '站長尚未完成 Google OAuth 設定，因此連結與同步按鈕暫時停用。本機故事仍可照常遊玩。');
    refresh();
  }

  // P7a-2: a separate, manually invoked, create-only character transport.
  // Keep disabled until data transfer and real OAuth acceptance are approved.
  const PRIVATE_PREFIX = 'bao-lab-private-character-v1-';
  const privateId = id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id) &&
    !['constructor','prototype','__proto__'].includes(id);
  const privateFilename = id => PRIVATE_PREFIX + id + '.json';
  const MAX_PRIVATE_BYTES = 104 * 1024 * 1024; // JSON representation of the existing P7a-1 media/JSON limits.
  async function withPrivateSession(action) {
    if (window.BAOGoogleDriveConfig?.privateCharacterSyncEnabled !== true)
      throw new Error('私人角色同步尚未開放。');
    if (busy || !connected()) throw new Error('請先連結 Google Drive，並等待目前操作完成。');
    const expectedAccount = account, expectedToken = token, expectedEpoch=connectionEpoch;
    const ensure = () => {
      if (!connected() || account !== expectedAccount || token !== expectedToken || connectionEpoch!==expectedEpoch)
        throw new Error('Google Drive 帳號或授權已變更，本次私人角色同步停止。');
    };
    const scopedRequest = async (url, options) => {
      ensure();
      const response = await request(url, options);
      ensure();
      return response;
    };
    busy = true; refresh();
    try {
      const result = await action(scopedRequest, ensure);
      ensure();
      return result;
    } finally { busy = false; refresh(); }
  }
  async function listPrivateFiles(scopedRequest, ensure, id) {
    const files = [], pages = new Set();
    let page = '';
    do {
      const query = new URLSearchParams({
        spaces:'appDataFolder',
        q:(id ? "name = '" + privateFilename(id) + "'" : "name contains '" + PRIVATE_PREFIX + "'") + " and trashed = false",
        pageSize:'1000', fields:'nextPageToken,incompleteSearch,files(id,name,version,size)'
      });
      if (page) query.set('pageToken',page);
      const data = await (await scopedRequest(DRIVE+'/files?'+query)).json();
      ensure();
      if (data.incompleteSearch || !Array.isArray(data.files)) throw new Error('私人角色雲端清單不完整。');
      for (const file of data.files) {
        if (typeof file.name !== 'string' || !file.name.startsWith(PRIVATE_PREFIX) || !file.name.endsWith('.json')) continue;
        const characterId = file.name.slice(PRIVATE_PREFIX.length,-5);
        if (!privateId(characterId) || (id && characterId!==id)) continue;
        if (typeof file.id!=='string' || !file.id || file.version==null) throw new Error('私人角色雲端檔案識別無效。');
        files.push({...file,characterId});
      }
      page = data.nextPageToken || '';
      if (page && pages.has(page)) throw new Error('私人角色雲端清單分頁異常。');
      if (page) pages.add(page);
    } while(page);
    return files;
  }
  // Listing exposes IDs only, not card content, account identifiers or credentials.
  async function listPrivateCharacters() {
    return withPrivateSession(async (scopedRequest, ensure)=>{
      const files=await listPrivateFiles(scopedRequest,ensure);
      const counts=new Map();
      for(const file of files)counts.set(file.characterId,(counts.get(file.characterId)||0)+1);
      return [...counts].map(([id,count])=>({id,conflict:count>1}));
    });
  }
  async function readPrivateEnvelope(file, scopedRequest, ensure, core, options) {
    const size=Number(file.size);
    if (!Number.isSafeInteger(size)||size<=0||size>MAX_PRIVATE_BYTES) throw new Error('私人角色雲端檔案容量無效。');
    const response=await scopedRequest(DRIVE+'/files/'+encodeURIComponent(file.id)+'?alt=media');
    // Do not parse arbitrary unbounded remote JSON.
    if (!response.body?.getReader) throw new Error('瀏覽器無法安全讀取私人角色備份。');
    const reader=response.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
    let bytes=0, text='';
    try {
      for (;;) {
        const {done,value}=await reader.read(); ensure();
        if(done)break;
        bytes+=value.byteLength;
        if(bytes>size||bytes>MAX_PRIVATE_BYTES)throw new Error('私人角色備份容量超出宣告值。');
        text+=decoder.decode(value,{stream:true});
      }
      text+=decoder.decode();
    } catch(error) { await reader.cancel().catch(()=>{}); throw error; }
    if(bytes!==size)throw new Error('私人角色備份長度不符。');
    const envelope=JSON.parse(text);
    if(envelope.id!==file.characterId)throw new Error('私人角色檔名與內容不一致。');
    const record=await core.restore(envelope,options);ensure();
    return {envelope,record};
  }
  async function transferPrivateCharacter(input={}) {
    if (!privateId(input.id) || input.selected!==true || !['upload','download'].includes(input.direction))
      throw new Error('請明確選取一張私人角色及操作方向。');
    const core=window.BAOPrivateCharacterSyncCore;
    if (!core)throw new Error('私人角色資料核心尚未載入。');
    const options={selected:true,rightsConfirmed:input.rightsConfirmed,localRecordVerified:input.localRecordVerified,
      publicIds:input.publicIds};
    return withPrivateSession(async(scopedRequest,sessionEnsure)=>{
      const ensure=()=>{sessionEnsure();input.ensureSelection?.();};
      ensure();
      // The caller must obtain this record from the existing local owner; never accept an imported card's own rights flag.
      const envelope=input.direction==='upload' ? await core.prepare(input.record,options) : null;
      ensure();
      if(envelope && envelope.id!==input.id)throw new Error('選取的角色與資料不一致。');
      const files=await listPrivateFiles(scopedRequest,ensure,input.id);
      if(files.length>1)return {status:'conflict'};
      if(files.length===1){
        const remote=await readPrivateEnvelope(files[0],scopedRequest,ensure,core,options);
        // Detect a change or duplicate introduced during the read; no local writes here.
        const current=await listPrivateFiles(scopedRequest,ensure,input.id);
        if(current.length!==1||current[0].id!==files[0].id||String(current[0].version)!==String(files[0].version))
          return {status:'conflict'};
        if(input.direction==='download'){
          if(typeof input.restoreLocal==='function')return {status:await input.restoreLocal(remote.envelope,ensure)};
          return {status:'download-candidate',record:remote.record,fingerprint:remote.envelope.fingerprint};
        }
        return {status:remote.envelope.fingerprint===envelope.fingerprint?'unchanged':'conflict'};
      }
      if(input.direction==='download')return {status:'not-found'};
      const serialized=JSON.stringify(envelope);
      if(new TextEncoder().encode(serialized).length>MAX_PRIVATE_BYTES)throw new Error('私人角色備份超過容量限制。');
      const boundary='bao_'+crypto.randomUUID().replace(/-/g,'');
      const body=new Blob([
        '--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        JSON.stringify({name:privateFilename(input.id),parents:['appDataFolder'],mimeType:'application/json'}),
        '\r\n--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        serialized,'\r\n--'+boundary+'--'
      ]);
      const created=await (await scopedRequest(UPLOAD+'/files?uploadType=multipart&fields=id,name,version',{method:'POST',
        headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();
      ensure();
      // Drive filenames are not unique. Simultaneous creates can leave duplicates.
      // Preserve both; never PATCH/DELETE or retry an uncertain upload automatically.
      const current=await listPrivateFiles(scopedRequest,ensure,input.id);
      if(current.length!==1||current[0].id!==created.id||created.name!==privateFilename(input.id))
        return {status:'conflict'};
      const saved=await readPrivateEnvelope(current[0],scopedRequest,ensure,core,options);
      return {status:saved.envelope.fingerprint===envelope.fingerprint?'uploaded':'conflict'};
    });
  }

  window.BAOGoogleDriveSync = { connect, disconnect, sync, listRemote, restoreStableBundle, connected, filename, deleteCloudStory, listPrivateCharacters, transferPrivateCharacter };
  installUI();
  installSaveHook().catch(error => console.warn('BAO/LAB Google Drive save hook unavailable:', error));
})();

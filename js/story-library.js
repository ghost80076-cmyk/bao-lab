(() => {
  const StoryLibrary = {
    dbName: "bao-lab-story-library",
    dbVersion: 1,
    storeName: "records",
    activeStoryKey: "bao-lab:library:active-story-id",
    activeChapterKey: "bao-lab:library:active-chapter-id",
    storyCreatedKey: "bao-lab:library:active-story-created-at",
    chapterCreatedKey: "bao-lab:library:active-chapter-created-at",
    chapterLabelKey: "bao-lab:library:active-chapter-label",
    branchParentKey: "bao-lab:library:active-branch-parent",
    branchPointMessageKey: "bao-lab:library:active-branch-point-message",
    branchPointSeqKey: "bao-lab:library:active-branch-point-seq",
    branchPointPreviewKey: "bao-lab:library:active-branch-point-preview",
    _refValues: null,
    _db: null,
    _ready: null,
    _writeQueue: Promise.resolve(),
    _writeFailures: new Map(),
    _pendingNextChapter: false,
    _installed: false,
    _openedAtByStory: new Map(),
    _storyIdentity: null,

    clone(value) {
      try { return structuredClone(value); }
      catch { return JSON.parse(JSON.stringify(value == null ? null : value)); }
    },

    stableValue(value) {
      if (Array.isArray(value)) return value.map(item => this.stableValue(item));
      if (!value || typeof value !== "object") return value;
      return Object.keys(value).sort().reduce((output, key) => {
        output[key] = this.stableValue(value[key]);
        return output;
      }, {});
    },

    checkpointSignatures(payload = {}) {
      const rawState = payload.state && typeof payload.state === "object" ? payload.state : {};
      const state = {};
      Object.keys(rawState).forEach(key => {
        if (["config", "memory", "memorySlots", "pendingStateTurns"].includes(key)) return;
        state[key] = rawState[key];
      });
      const summary = String(payload.chat?.summary || "");
      const memory = {
        summary,
        records: Array.isArray(rawState.memory) ? rawState.memory : [],
        slots: Array.isArray(rawState.memorySlots) ? rawState.memorySlots : []
      };
      return {
        state: JSON.stringify(this.stableValue(state)),
        memory: JSON.stringify(this.stableValue(memory)),
        hasSummary: Boolean(summary.trim())
      };
    },

    id(prefix) {
      if (globalThis.crypto?.randomUUID) return prefix + "-" + crypto.randomUUID();
      return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    },

    referenceKeys() {
      return [this.activeStoryKey, this.activeChapterKey, this.storyCreatedKey, this.chapterCreatedKey, this.chapterLabelKey,
        this.branchParentKey, this.branchPointMessageKey, this.branchPointSeqKey, this.branchPointPreviewKey];
    },

    referenceValues() {
      if (!this._refValues) {
        this._refValues = new Map();
        // Legacy keys are a one-time bootstrap hint. Live refs belong to this
        // page, even when another tab changes or removes the shared keys.
        for (const key of this.referenceKeys()) {
          try { this._refValues.set(key, localStorage.getItem(key) || ""); }
          catch { this._refValues.set(key, ""); }
        }
      }
      return this._refValues;
    },

    localGet(key) {
      return this.referenceValues().get(key) || "";
    },

    localSet(key, value) {
      const next = value == null ? "" : String(value);
      this.referenceValues().set(key, next);
      // Keep the old keys for legacy startup compatibility; they are no longer
      // the authority for an already-open page's destination.
      try { localStorage.setItem(key, next); }
      catch {}
    },

    localRemove(key) {
      this.referenceValues().delete(key);
      try { localStorage.removeItem(key); }
      catch {}
    },

    clearRefs() {
      this.referenceKeys().forEach(key => this.localRemove(key));
    },

    clearBranchRefs() {
      [this.branchParentKey, this.branchPointMessageKey, this.branchPointSeqKey, this.branchPointPreviewKey]
        .forEach(key => this.localRemove(key));
    },

    refs() {
      return {
        storyId: this.localGet(this.activeStoryKey),
        chapterId: this.localGet(this.activeChapterKey),
        storyCreatedAt: this.localGet(this.storyCreatedKey),
        chapterCreatedAt: this.localGet(this.chapterCreatedKey),
        chapterLabel: this.localGet(this.chapterLabelKey),
        parentChapterId: this.localGet(this.branchParentKey),
        branchPointMessageId: this.localGet(this.branchPointMessageKey),
        branchPointSeq: Number(this.localGet(this.branchPointSeqKey) || -1),
        branchPointPreview: this.localGet(this.branchPointPreviewKey)
      };
    },

    beginStory(label = "") {
      const now = new Date().toISOString();
      const storyId = this.id("story");
      const chapterId = this.id("chapter");
      this.localSet(this.activeStoryKey, storyId);
      this.localSet(this.activeChapterKey, chapterId);
      this.localSet(this.storyCreatedKey, now);
      this.localSet(this.chapterCreatedKey, now);
      this.localSet(this.chapterLabelKey, label || "第一章");
      this.clearBranchRefs();
      return { storyId, chapterId, storyCreatedAt: now, chapterCreatedAt: now, chapterLabel: label || "第一章" };
    },

    beginChapter(label = "") {
      let refs = this.refs();
      if (!refs.storyId) return this.beginStory(label || "第一章");
      const now = new Date().toISOString();
      const chapterId = this.id("chapter");
      this.localSet(this.activeChapterKey, chapterId);
      this.localSet(this.chapterCreatedKey, now);
      this.localSet(this.chapterLabelKey, label || "續篇");
      this.clearBranchRefs();
      return this.refs();
    },

    beginBranch(input = {}) {
      const refs = this.refs();
      if (!refs.storyId || !refs.chapterId) throw new Error("目前沒有可建立分支的故事。");
      const now = new Date().toISOString();
      const branch = {
        storyId: refs.storyId,
        storyCreatedAt: refs.storyCreatedAt || now,
        chapterId: this.id("branch"),
        chapterCreatedAt: now,
        chapterLabel: String(input.label || "新故事分支").trim().slice(0, 100) || "新故事分支",
        parentChapterId: refs.chapterId,
        branchPointMessageId: String(input.messageId || ""),
        branchPointSeq: Number(input.seq),
        branchPointPreview: String(input.preview || "").slice(0, 160)
      };
      this.localSet(this.activeChapterKey, branch.chapterId);
      this.localSet(this.chapterCreatedKey, branch.chapterCreatedAt);
      this.localSet(this.chapterLabelKey, branch.chapterLabel);
      this.localSet(this.branchParentKey, branch.parentChapterId);
      this.localSet(this.branchPointMessageKey, branch.branchPointMessageId);
      this.localSet(this.branchPointSeqKey, branch.branchPointSeq);
      this.localSet(this.branchPointPreviewKey, branch.branchPointPreview);
      return branch;
    },

    adoptRefs(input = {}) {
      const lib = input?._library || {};
      if (!lib.storyId || !lib.chapterId) return false;
      this.localSet(this.activeStoryKey, lib.storyId);
      this.localSet(this.activeChapterKey, lib.chapterId);
      this.localSet(this.storyCreatedKey, lib.storyCreatedAt || input.savedAt || new Date().toISOString());
      this.localSet(this.chapterCreatedKey, lib.chapterCreatedAt || input.savedAt || new Date().toISOString());
      this.localSet(this.chapterLabelKey, lib.chapterLabel || "章節");
      this.clearBranchRefs();
      if (lib.parentChapterId) this.localSet(this.branchParentKey, lib.parentChapterId);
      if (lib.branchPointMessageId) this.localSet(this.branchPointMessageKey, lib.branchPointMessageId);
      if (Number.isFinite(Number(lib.branchPointSeq)) && Number(lib.branchPointSeq) >= 0) this.localSet(this.branchPointSeqKey, Number(lib.branchPointSeq));
      if (lib.branchPointPreview) this.localSet(this.branchPointPreviewKey, lib.branchPointPreview);
      return true;
    },

    ensureRefs(payload = null) {
      let refs = this.refs();
      if (!refs.storyId || !refs.chapterId) refs = this.beginStory("第一章");
      if (!refs.storyCreatedAt) {
        refs.storyCreatedAt = payload?.savedAt || new Date().toISOString();
        this.localSet(this.storyCreatedKey, refs.storyCreatedAt);
      }
      if (!refs.chapterCreatedAt) {
        refs.chapterCreatedAt = payload?.savedAt || new Date().toISOString();
        this.localSet(this.chapterCreatedKey, refs.chapterCreatedAt);
      }
      if (!refs.chapterLabel) {
        refs.chapterLabel = "第一章";
        this.localSet(this.chapterLabelKey, refs.chapterLabel);
      }
      return refs;
    },

    open() {
      if (this._ready) return this._ready;
      if (typeof indexedDB === "undefined") {
        this._ready = Promise.resolve(null);
        return this._ready;
      }
      this._ready = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.dbName, this.dbVersion);
        request.onupgradeneeded = () => {
          const db = request.result;
          const store = db.objectStoreNames.contains(this.storeName)
            ? request.transaction.objectStore(this.storeName)
            : db.createObjectStore(this.storeName, { keyPath: "id" });
          if (!store.indexNames.contains("kind")) store.createIndex("kind", "kind", { unique: false });
          if (!store.indexNames.contains("storyId")) store.createIndex("storyId", "storyId", { unique: false });
          if (!store.indexNames.contains("chapterId")) store.createIndex("chapterId", "chapterId", { unique: false });
          if (!store.indexNames.contains("updatedAt")) store.createIndex("updatedAt", "updatedAt", { unique: false });
        };
        request.onsuccess = () => {
          this._db = request.result;
          this._db.onversionchange = () => {
            this._db?.close?.();
            this._db = null;
            this._ready = null;
          };
          resolve(this._db);
        };
        request.onerror = () => reject(request.error || new Error("Story Library IndexedDB 無法開啟。"));
      }).catch(error => {
        // Keep existing records untouched; a transient open failure is retryable.
        this._db = null;
        this._ready = null;
        console.warn("BAO/LAB Story Library unavailable:", error);
        return null;
      });
      return this._ready;
    },

    request(request) {
      return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Story Library request failed."));
      });
    },

    transaction(mode, action) {
      if (!this._db) return Promise.reject(new Error("Story Library 尚未就緒。"));
      return new Promise((resolve, reject) => {
        const tx = this._db.transaction(this.storeName, mode);
        const store = tx.objectStore(this.storeName);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error("Story Library transaction failed."));
        tx.onabort = () => reject(tx.error || new Error("Story Library transaction aborted."));
        try { action(store, tx); }
        catch (error) {
          reject(error);
          try { tx.abort(); }
          catch {}
        }
      });
    },

    async mutateRecords(action) {
      let result, actionError;
      try {
        await this.transaction("readwrite", (store, tx) => {
          // Read and write under the same IndexedDB lock across connections.
          // Queue writes synchronously in this success callback to keep it live.
          const request = store.getAll();
          request.onsuccess = () => {
            try { result = action(request.result || [], store); }
            catch (error) {
              actionError = error;
              tx.abort();
            }
          };
        });
      } catch (error) { throw actionError || error; }
      return result;
    },

    async allRecords() {
      if (!await this.open()) return [];
      const tx = this._db.transaction(this.storeName, "readonly");
      return this.request(tx.objectStore(this.storeName).getAll());
    },

    storyRecord(payload, refs, previous = null) {
      const messages = payload.chat?.messages || [];
      const last = messages[messages.length - 1]?.content || "";
      return {
        id: "story:" + refs.storyId,
        kind: "story",
        storyId: refs.storyId,
        characterId: payload.characterId,
        characterName: payload.characterName,
        title: previous?.title || refs.recoveryTitle || payload.characterName || "未命名故事",
        pinned: Boolean(previous?.pinned),
        createdAt: refs.storyCreatedAt,
        lastOpenedAt: previous?.lastOpenedAt || this._openedAtByStory.get(refs.storyId) || previous?.updatedAt || refs.storyCreatedAt || payload.savedAt,
        updatedAt: payload.savedAt,
        activeChapterId: refs.chapterId,
        lastMessagePreview: String(last).slice(0, 160)
      };
    },

    chapterRecord(payload, refs, previous = null) {
      return {
        id: "chapter:" + refs.storyId + ":" + refs.chapterId,
        kind: "chapter",
        storyId: refs.storyId,
        chapterId: refs.chapterId,
        label: previous?.label || refs.chapterLabel || "章節",
        createdAt: refs.chapterCreatedAt,
        updatedAt: payload.savedAt,
        messageCount: Array.isArray(payload.chat?.messages) ? payload.chat.messages.length : 0,
        summary: String(payload.chat?.summary || ""),
        contextPack: Storage.scrubSecrets(this.clone(payload.contextPack || null)),
        parentChapterId: (previous ? previous.parentChapterId : refs.parentChapterId) || "",
        branchPointMessageId: (previous ? previous.branchPointMessageId : refs.branchPointMessageId) || "",
        branchPointSeq: previous ? Number(previous.branchPointSeq ?? -1) : (Number.isFinite(Number(refs.branchPointSeq)) && Number(refs.branchPointSeq) >= 0 ? Number(refs.branchPointSeq) : -1),
        branchPointPreview: (previous ? previous.branchPointPreview : refs.branchPointPreview) || ""
      };
    },

    snapshotRecord(payload, refs) {
      const safe = Storage.scrubSecrets(this.clone(payload));
      delete safe.chat?.messages;
      return {
        id: "snapshot:" + refs.storyId + ":" + refs.chapterId,
        kind: "snapshot",
        storyId: refs.storyId,
        chapterId: refs.chapterId,
        updatedAt: payload.savedAt,
        payload: safe
      };
    },

    messageFromRecord(record) {
      const message = record.messagePayload && typeof record.messagePayload === "object"
        ? this.clone(record.messagePayload)
        : { ...(record.messageId ? { id: record.messageId } : {}), role: record.role, content: record.content };
      if (!message.createdAt && record.createdAt) message.createdAt = record.createdAt;
      return message;
    },

    messageRecords(payload, refs, previous = []) {
      const messages = Array.isArray(payload.chat?.messages) ? payload.chat.messages : [];
      const byMessageId = new Map(previous.filter(record => record.messageId).map(record => [String(record.messageId), record]));
      const bySequence = new Map(previous.map(record => [Number(record.seq), record]));
      return messages.map((message, index) => {
        const existing = message.id ? byMessageId.get(String(message.id)) : bySequence.get(index);
        const createdAt = message.createdAt || existing?.createdAt || payload.savedAt;
        const messagePayload = this.clone(message);
        if (!messagePayload.createdAt && createdAt) messagePayload.createdAt = createdAt;
        return {
          id: "message:" + refs.storyId + ":" + refs.chapterId + ":" + String(index).padStart(8, "0"),
          kind: "message",
          storyId: refs.storyId,
          chapterId: refs.chapterId,
          seq: index,
          messageId: String(message.id || ""),
          role: message.role,
          content: String(message.content || ""),
          createdAt,
          updatedAt: payload.savedAt,
          messagePayload: Storage.scrubSecrets(messagePayload)
        };
      });
    },

    // Structural recovery checks only: no model calls, prompt assembly or raw-text logs.
    recoveryReport(payload, { messageCount = payload?.chat?.messages?.length, checkpoint = null } = {}) {
      const errors = [], warnings = [];
      const messages = Array.isArray(payload?.chat?.messages) ? payload.chat.messages : [];
      const count = Number(messageCount);
      const cursor = Number(payload?.chat?.summarizedUntil ?? 0);
      const bounded = value => Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= count;
      if (!payload?.state || !payload?.config || !payload?.chat || !Array.isArray(payload?.chat?.messages)) errors.push("缺少世界、設定或對話資料");
      if (!Number.isInteger(count) || count < 0 || messages.length !== count) errors.push("對話範圍與回溯點不一致");
      if (!bounded(cursor)) errors.push("摘要游標超出回溯範圍");
      if (cursor > 0 && !String(payload?.chat?.summary || '').trim()) errors.push("摘要游標已有進度，但摘要為空");
      const ids = new Set(messages.map(item => item?.id).filter(Boolean));
      if (ids.size !== messages.length) errors.push("對話 ID 缺失或重複");
      const state = payload?.state || {};
      for (const [name, pack] of [["Context Pack", payload?.contextPack], ["世界 Context Pack", state.contextPack], ["Context Pack 草稿", state.contextPackDraft]]) {
        if (pack?.source?.type === 'current-story' && !bounded(pack.source.messageCount)) errors.push(name + " 的來源超出回溯範圍");
      }
      if (payload?.contextPack && state.contextPack && JSON.stringify(this.stableValue(payload.contextPack)) !== JSON.stringify(this.stableValue(state.contextPack)))
        errors.push("存檔與世界的 Context Pack 不一致");
      const resume = state.contextPackDraftResume?.source;
      if (resume?.kind === 'current-story' && !bounded(resume.messageCount)) errors.push("Context Pack 續作來源超出回溯範圍");
      for (const [name, job] of [["完整記憶重建", state.fullMemoryRebuild], ["記憶重建備份", state.fullMemoryRebuildBackup]]) {
        if (job?.plan?.endIndex != null && (!Number.isInteger(job.plan.endIndex) || job.plan.endIndex < 0 || job.plan.endIndex >= count))
          errors.push(name + " 的來源超出回溯範圍");
      }
      const rebuild = state.fullMemoryRebuild;
      if (rebuild?.plan?.endId && !ids.has(rebuild.plan.endId)) errors.push("完整記憶重建引用了回溯範圍外的訊息");
      else if (rebuild?.plan && window.BAOFullMemoryRebuildCore?.restore) {
        try { window.BAOFullMemoryRebuildCore.restore(messages, rebuild.plan); }
        catch (_) { errors.push("完整記憶重建的來源原文已變更"); }
      }
      if (state.fullMemoryRebuildBackup?.summarizedUntil != null && !bounded(state.fullMemoryRebuildBackup.summarizedUntil))
        errors.push("記憶重建備份的摘要游標超出回溯範圍");
      const boundary = checkpoint?.boundary;
      if (checkpoint) {
        if (checkpoint.seq !== count - 1 || checkpoint.messageId !== messages.at(-1)?.id || messages.at(-1)?.role !== 'assistant')
          errors.push("歷史檢查點與回覆不一致");
        if (boundary) {
          if (boundary.version !== 1 || boundary.messageCount !== count || boundary.signature !== this.historySignature(messages)) errors.push("歷史檢查點的來源原文已變更");
        } else warnings.push("舊檢查點缺少來源標記，只能驗證結構，無法證明所有歷史資料的來源");
      }
      const pending = Array.isArray(state.pendingStateTurns) ? state.pendingStateTurns.length : 0;
      if (pending) {
        warnings.push("仍有 " + pending + " 輪待補狀態；回溯不等於狀態已更新");
        let position = 0;
        for (const turn of state.pendingStateTurns) {
          let found = false;
          for (; position < messages.length - 1; position++) {
            if (messages[position]?.role === 'user' && messages[position + 1]?.role === 'assistant'
              && messages[position].content === turn?.player && messages[position + 1].content === turn?.assistant) {
              position += 2; found = true; break;
            }
          }
          if (!found) { warnings.push("待補狀態中有無法對應目前對話的來源，請先核對完整備份"); break; }
        }
      }
      const refs = payload?._library || {};
      if (refs.parentChapterId && (!refs.storyId || !refs.chapterId || refs.parentChapterId === refs.chapterId
        || !Number.isInteger(refs.branchPointSeq) || refs.branchPointSeq < 0 || refs.branchPointSeq >= count
        || !refs.branchPointMessageId || messages[refs.branchPointSeq]?.id !== refs.branchPointMessageId))
        errors.push("分支來源資料不完整");
      return { ok: !errors.length, errors, warnings, sources: {
        messages: messages.length, summarizedUntil: cursor, summaryChars: String(payload?.chat?.summary || '').length,
        memoryItems: Array.isArray(state.memory) ? state.memory.length : 0,
        memorySlots: Array.isArray(payload?.preferences?.memorySlots) ? payload.preferences.memorySlots.length : 0,
        contextPack: Boolean(payload?.contextPack || state.contextPack), pendingStateTurns: pending,
        npcs: Array.isArray(state.npcs) ? state.npcs.length : 0,
        branch: Boolean(refs.parentChapterId)
      } };
    },

    historySignature(messages) {
      const text = JSON.stringify(messages.map(item => [item.id, item.role, item.content, item.context_content || '']));
      let hash = 2166136261;
      for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
      return text.length + ':' + (hash >>> 0).toString(16);
    },

    checkpointRecord(payload, refs) {
      const messages = Array.isArray(payload.chat?.messages) ? payload.chat.messages : [];
      let seq = -1;
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index]?.role === "assistant") { seq = index; break; }
      }
      // A pending player turn belongs to the next state, never the previous reply.
      if (seq < 0 || seq !== messages.length - 1 || !messages[seq]?.id) return null;
      const safe = Storage.scrubSecrets(this.clone(payload));
      delete safe.chat?.messages;
      return {
        id: "checkpoint:" + refs.storyId + ":" + refs.chapterId + ":" + messages[seq].id,
        kind: "checkpoint",
        boundary: { version: 1, messageCount: messages.length, signature: this.historySignature(messages) },
        storyId: refs.storyId,
        chapterId: refs.chapterId,
        messageId: String(messages[seq].id),
        seq,
        updatedAt: payload.savedAt,
        payload: safe
      };
    },

    async persist(payload) {
      if (!payload || !Storage.validateStory(payload) || !await this.open()) return false;
      const refs = payload._library?.storyId && payload._library?.chapterId
        ? this.clone(payload._library) : this.ensureRefs(payload);
      return this.mutateRecords((records, store) => {
        const staleMessages = records.filter(record => record.kind === "message" && record.storyId === refs.storyId && record.chapterId === refs.chapterId);
        const messageIds = new Set((payload.chat?.messages || []).map(message => String(message?.id || "")).filter(Boolean));
        const staleCheckpoints = records.filter(record => record.kind === "checkpoint" && record.storyId === refs.storyId && record.chapterId === refs.chapterId && !messageIds.has(String(record.messageId || "")));
        const previousStory = records.find(record => record.kind === "story" && record.storyId === refs.storyId);
        const previousChapter = records.find(record => record.kind === "chapter" && record.storyId === refs.storyId && record.chapterId === refs.chapterId);
        // Tombstones and contents share this write transaction, so either the
        // save commits before deletion or the later save is refused.
        const parentId = previousChapter ? previousChapter.parentChapterId : refs.parentChapterId;
        if (records.some(record => record.storyId === refs.storyId &&
            (record.kind === "deletion" || (record.kind === "chapter-deletion" &&
              (record.chapterId === refs.chapterId || (parentId && record.chapterId === parentId)))))) {
          const error = new Error("此故事或章節已被刪除，故事庫未寫入這次存檔。請保留目前分頁，先備份對話再重新建立故事。");
          error.code = "YORUBAY_LIBRARY_DELETED";
          throw error;
        }
        const snapshotId = payload.character?.id || payload.character?.meta?.id;
        const previousSnapshot = records.find(record => record.kind === "snapshot" && record.storyId === refs.storyId && record.chapterId === refs.chapterId);
        const conflictingCheckpoint = records.some(record => record.kind === "checkpoint" &&
          record.storyId === refs.storyId && record.chapterId === refs.chapterId &&
          record.payload?.characterId && record.payload.characterId !== payload.characterId);
        if (conflictingCheckpoint || (snapshotId && String(snapshotId) !== String(payload.characterId)) ||
            (previousStory?.characterId && previousStory.characterId !== payload.characterId) ||
            (previousSnapshot?.payload?.characterId && previousSnapshot.payload.characterId !== payload.characterId)) {
          const error = new Error("故事與角色識別不一致，已阻止覆寫。請使用故事庫的角色復原。");
          error.code = "YORUBAY_LIBRARY_CHARACTER_MISMATCH";
          throw error;
        }
        const story = this.storyRecord(payload, refs, previousStory);
        const chapter = this.chapterRecord(payload, refs, previousChapter);
        const snapshot = this.snapshotRecord(payload, refs);
        const messages = this.messageRecords(payload, refs, staleMessages);
        const checkpoint = this.checkpointRecord(payload, refs);
        staleMessages.forEach(record => store.delete(record.id));
        staleCheckpoints.forEach(record => store.delete(record.id));
        store.put(story);
        store.put(chapter);
        store.put(snapshot);
        messages.forEach(record => store.put(record));
        if (checkpoint) store.put(checkpoint);
        return true;
      });
    },

    queuePersist(payload) {
      const safe = Storage.scrubSecrets(this.clone(payload));
      // Capture the destination now; a restore/import may change active refs
      // while this payload waits behind another write.
      safe._library = safe._library?.storyId && safe._library?.chapterId
        ? this.clone(safe._library) : this.clone(this.ensureRefs(safe));
      const { storyId, chapterId } = safe._library;
      const key = JSON.stringify([storyId, chapterId]);
      const run = async () => {
        try {
          if (!await this.persist(safe)) throw new Error("章節尚未成功寫入 Story Library。");
          this._writeFailures.delete(key);
          return true;
        } catch (error) {
          const prior = this._writeFailures.get(key);
          this._writeFailures.set(key, { storyId, chapterId, error, payload: safe });
          if (["YORUBAY_LIBRARY_DELETED", "YORUBAY_LIBRARY_CHARACTER_MISMATCH"].includes(error.code) && prior?.error?.code !== error.code) {
            try { window.BAOFeedback?.notify?.(error.message, "error"); } catch {}
          }
          console.warn("BAO/LAB Story Library write failed:", error);
          return false;
        }
      };
      this._writeQueue = this._writeQueue.then(run, run);
      return this._writeQueue;
    },

    async flush(storyId = null) {
      const database = await this.open();
      await this._writeQueue;
      if (!database) return false;
      // No argument retains the existing availability check used by the library
      // browser. A story ID additionally requires every pending chapter to save.
      return storyId === null || ![...this._writeFailures.values()].some(failure => failure.storyId === storyId);
    },

    async retryFailedWrites(storyId) {
      // Drain newer accepted writes first. Only retry each chapter's latest
      // failed payload, never replay an old failure over a newer queued save.
      let queue;
      do { queue = this._writeQueue; await queue; } while (queue !== this._writeQueue);
      for (const failure of this._writeFailures.values()) {
        if (failure.storyId === storyId && failure.payload) this.queuePersist(failure.payload);
      }
      return this.flush(storyId);
    },

    clearWriteFailures(storyId, chapterIds = null) {
      for (const [key, failure] of this._writeFailures) {
        if (failure.storyId === storyId && (!chapterIds || chapterIds.has(failure.chapterId))) this._writeFailures.delete(key);
      }
    },

    // Browse metadata without pulling every message, checkpoint and full
    // snapshot into mobile JS memory. Story/chapter records have tiny payloads
    // and are already indexed by "kind" in every supported database version.
    // Keep a fallback for old/test IndexedDB implementations without index().
    async listLibraryMetadata() {
      if (!await this.open()) return null;
      const tx = this._db.transaction(this.storeName, "readonly");
      const store = tx.objectStore(this.storeName);
      let stories, chapters;
      if (typeof store.index === "function" && store.indexNames?.contains?.("kind")) {
        const byKind = store.index("kind");
        [stories, chapters] = await Promise.all([
          this.request(byKind.getAll("story")),
          this.request(byKind.getAll("chapter"))
        ]);
      } else {
        const records = await this.allRecords();
        stories = records.filter(record => record.kind === "story");
        chapters = records.filter(record => record.kind === "chapter");
      }
      const chaptersByStory = new Map();
      for (const chapter of chapters) {
        if (!chaptersByStory.has(chapter.storyId)) chaptersByStory.set(chapter.storyId, []);
        chaptersByStory.get(chapter.storyId).push(chapter);
      }
      for (const list of chaptersByStory.values()) {
        list.sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
      }
      const sorted = stories.map(story => ({
        ...story,
        chapterCount: (chaptersByStory.get(story.storyId) || []).length
      })).sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return String(b.lastOpenedAt || b.updatedAt || "").localeCompare(String(a.lastOpenedAt || a.updatedAt || ""));
      });
      return {
        stories: sorted,
        chapterLists: sorted.map(story => chaptersByStory.get(story.storyId) || [])
      };
    },

    async listStories() {
      const records = await this.allRecords();
      const chapters = records.filter(record => record.kind === "chapter");
      return records
        .filter(record => record.kind === "story")
        .map(story => Object.assign({}, story, {
          chapterCount: chapters.filter(chapter => chapter.storyId === story.storyId).length
        }))
        .sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return String(b.lastOpenedAt || b.updatedAt || "").localeCompare(String(a.lastOpenedAt || a.updatedAt || ""));
        });
    },

    async listChapters(storyId) {
      return (await this.allRecords())
        .filter(record => record.kind === "chapter" && record.storyId === storyId)
        .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    },

    async conversationSearchIndex(storyId) {
      if (!storyId) return { chapters: [], records: [] };
      const all = await this.allRecords();
      const chapters = all
        .filter(record => record.kind === "chapter" && record.storyId === storyId)
        .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")))
        .map(record => ({ chapterId: record.chapterId, label: record.label || "章節", createdAt: record.createdAt || "" }));
      const records = [];
      chapters.forEach(chapter => {
        const changesBySequence = new Map();
        let previous = null;
        all.filter(record => record.kind === "checkpoint" && record.storyId === storyId && record.chapterId === chapter.chapterId)
          .sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0))
          .forEach(checkpoint => {
            const current = this.checkpointSignatures(checkpoint.payload || {});
            const changes = [];
            if (previous && current.state !== previous.state) changes.push("state");
            if ((previous && current.memory !== previous.memory) || (!previous && current.hasSummary)) changes.push("memory");
            changesBySequence.set(Number(checkpoint.seq || 0), changes);
            previous = current;
          });
        let turn = 0;
        all.filter(record => record.kind === "message" && record.storyId === storyId && record.chapterId === chapter.chapterId)
          .sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0))
          .forEach(record => {
            const role = record.role === "user" ? "user" : "assistant";
            if (role === "user") turn += 1;
            records.push({
              index: Number(record.seq || 0),
              id: String(record.messageId || record.id || ""),
              role,
              turn,
              content: String(record.content || ""),
              createdAt: String(record.createdAt || ""),
              chapterId: chapter.chapterId,
              chapterLabel: chapter.label,
              changes: changesBySequence.get(Number(record.seq || 0)) || []
            });
          });
      });
      return { chapters, records };
    },

    async renameStory(storyId, title) {
      const nextTitle = String(title || "").trim().slice(0, 100);
      if (!nextTitle || !await this.open()) return false;
      return this.mutateRecords((records, store) => {
        const record = records.find(item => item.kind === "story" && item.storyId === storyId);
        if (!record) return false;
        record.title = nextTitle;
        record.updatedAt = new Date().toISOString();
        store.put(record);
        return this.clone(record);
      });
    },

    async setStoryPinned(storyId, pinned = true) {
      if (!storyId || !await this.open()) return false;
      return this.mutateRecords((records, store) => {
        const record = records.find(item => item.kind === "story" && item.storyId === storyId);
        if (!record) return false;
        record.pinned = Boolean(pinned);
        store.put(record);
        return this.clone(record);
      });
    },

    async markStoryOpened(storyId, openedAt = new Date().toISOString()) {
      if (!storyId) return false;
      const value = String(openedAt || "");
      const normalized = Number.isNaN(Date.parse(value)) ? new Date().toISOString() : value;
      this._openedAtByStory.set(storyId, normalized);
      if (!await this.open()) return false;
      return this.mutateRecords((records, store) => {
        const record = records.find(item => item.kind === "story" && item.storyId === storyId);
        if (!record) return false;
        record.lastOpenedAt = normalized;
        store.put(record);
        return this.clone(record);
      });
    },

    async renameChapter(storyId, chapterId, label) {
      const nextLabel = String(label || "").trim().slice(0, 100);
      if (!nextLabel || !await this.open()) return false;
      const record = await this.mutateRecords((records, store) => {
        const record = records.find(item => item.kind === "chapter" && item.storyId === storyId && item.chapterId === chapterId);
        if (!record) return false;
        record.label = nextLabel;
        record.updatedAt = new Date().toISOString();
        store.put(record);
        return this.clone(record);
      });
      if (!record) return false;
      const refs = this.refs();
      if (refs.storyId === storyId && refs.chapterId === chapterId) this.localSet(this.chapterLabelKey, nextLabel);
      return record;
    },

    async createBranch(messageId, label = "") {
      if (!messageId || !await this.open()) throw new Error("找不到分支起點。");
      Storage.saveStory();
      const sourceRefs = this.refs();
      if (!await this.flush(sourceRefs.storyId)) throw new Error("目前章節尚未成功儲存，無法建立分支。");
      const records = await this.allRecords();
      const sourceMessages = records
        .filter(record => record.kind === "message" && record.storyId === sourceRefs.storyId && record.chapterId === sourceRefs.chapterId)
        .sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0));
      const point = sourceMessages.find(record => record.messageId === messageId && record.role === "assistant");
      if (!point) throw new Error("只能從已保存的 AI 回覆建立分支。");
      const checkpoint = records.find(record => record.kind === "checkpoint" && record.storyId === sourceRefs.storyId && record.chapterId === sourceRefs.chapterId && record.messageId === messageId);
      if (!checkpoint?.payload) throw new Error("這則舊回覆建立於分支功能完成之前，沒有當時的狀態檢查點。請從較新的回覆建立分支。");

      const payload = this.clone(checkpoint.payload);
      payload.savedAt = new Date().toISOString();
      payload.chat = payload.chat || {};
      payload.chat.messages = sourceMessages
        .filter(record => Number(record.seq) <= Number(point.seq))
        .map(record => this.messageFromRecord(record));
      const expected = Number(point.seq) + 1;
      const prefix = sourceMessages.filter(record => Number(record.seq) <= Number(point.seq));
      if (prefix.length !== expected || prefix.some((record, index) => record.seq !== index))
        throw new Error("歷史對話不連續，沒有建立分支；請先匯出完整故事備份。");
      const report = this.recoveryReport(payload, { messageCount: expected, checkpoint });
      if (!report.ok) throw new Error("歷史恢復驗證未通過：" + report.errors.join("；") + "。原故事保留，請先匯出完整備份。");
      const currentRefs = this.refs();
      if (currentRefs.storyId !== sourceRefs.storyId || currentRefs.chapterId !== sourceRefs.chapterId) throw new Error("故事已切換，請重新選擇分支起點。");
      const refs = this.beginBranch({ label, messageId, seq: point.seq, preview: point.content });
      payload.label = refs.chapterLabel;
      payload._library = { ...refs };
      try {
        if (!await this.persist(payload)) throw new Error("新分支尚未成功寫入故事庫。");
        return Storage.sanitizeImportedStory(payload);
      } catch (error) {
        const active = this.refs();
        if (active.storyId === refs.storyId && active.chapterId === refs.chapterId) this.adoptRefs({ _library: sourceRefs });
        throw error;
      }
    },

    async branchDescendants(storyId, chapterId) {
      const chapters = await this.listChapters(storyId);
      const found = new Set([chapterId]);
      let changed = true;
      while (changed) {
        changed = false;
        chapters.forEach(chapter => {
          if (chapter.parentChapterId && found.has(chapter.parentChapterId) && !found.has(chapter.chapterId)) {
            found.add(chapter.chapterId);
            changed = true;
          }
        });
      }
      found.delete(chapterId);
      return chapters.filter(chapter => found.has(chapter.chapterId));
    },

    writeStoryDeletion(records, store, storyId) {
      records.filter(record => record.storyId === storyId).forEach(record => store.delete(record.id));
      store.put({ id: "deletion:" + storyId, kind: "deletion", storyId, deletedAt: new Date().toISOString() });
    },

    writeChapterDeletion(records, store, storyId, ids, promoteChildren = false) {
      const chapters = records.filter(record => record.kind === "chapter" && record.storyId === storyId);
      const remaining = chapters.filter(record => !ids.has(record.chapterId))
        .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
      if (!remaining.length) {
        this.writeStoryDeletion(records, store, storyId);
        return;
      }
      const deletedAt = new Date().toISOString();
      records.filter(record => record.storyId === storyId && ids.has(record.chapterId)).forEach(record => store.delete(record.id));
      for (const chapterId of ids) store.put({
        id: "chapter-deletion:" + JSON.stringify([storyId, chapterId]),
        kind: "chapter-deletion", storyId, chapterId, deletedAt
      });
      // Deleting one chapter promotes its direct children; a subtree deletion
      // removes its descendants instead. Both operate on this transaction's view.
      if (promoteChildren) remaining.filter(record => ids.has(record.parentChapterId)).forEach(record => store.put({
        ...record, parentChapterId: "", branchPointMessageId: "", branchPointSeq: -1,
        branchPointPreview: "", updatedAt: deletedAt
      }));
      const story = records.find(record => record.kind === "story" && record.storyId === storyId);
      if (story && ids.has(story.activeChapterId)) store.put({
        ...story, activeChapterId: remaining[remaining.length - 1].chapterId, updatedAt: deletedAt
      });
    },

    async cleanupDeletedVoiceAssets() {
      if (!window.BAOStoryVoiceAssets) return true;
      try {
        if (!await this.open()) return false;
        const store = this._db.transaction(this.storeName, "readonly").objectStore(this.storeName);
        const range = prefix => IDBKeyRange.bound(prefix, prefix + "\uffff");
        const [stories, chapters] = await Promise.all([
          this.request(store.getAll(range("deletion:"))),
          this.request(store.getAll(range("chapter-deletion:")))
        ]);
        await window.BAOStoryVoiceAssets.purgeDeleted([...stories, ...chapters]);
        return true;
      }
      catch (_) { console.warn("本機音訊清理未完成，可在語音工具重試。"); return false; }
    },

    async deleteBranch(storyId, chapterId) {
      if (!await this.open()) return false;
      const ids = await this.mutateRecords((records, store) => {
        const chapters = records.filter(record => record.kind === "chapter" && record.storyId === storyId);
        const target = chapters.find(record => record.chapterId === chapterId);
        if (!target?.parentChapterId) return false;
        const ids = new Set([chapterId]);
        let changed = true;
        while (changed) {
          changed = false;
          for (const chapter of chapters) if (ids.has(chapter.parentChapterId) && !ids.has(chapter.chapterId)) {
            ids.add(chapter.chapterId); changed = true;
          }
        }
        const refs = this.refs();
        if (refs.storyId === storyId && ids.has(refs.chapterId)) return false;
        this.writeChapterDeletion(records, store, storyId, ids);
        return ids;
      });
      if (!ids) return false;
      this.clearWriteFailures(storyId, ids);
      if (!await this.cleanupDeletedVoiceAssets()) window.alert?.('分支已刪除，但本機音訊清理未完成；請在語音工具重試清理。');
      return { deleted: ids.size };
    },

    async deleteChapter(storyId, chapterId) {
      if (!await this.open()) return false;
      const removed = await this.mutateRecords((records, store) => {
        const refs = this.refs();
        if (refs.storyId === storyId && refs.chapterId === chapterId) return false;
        if (!records.some(record => record.kind === "chapter" && record.storyId === storyId && record.chapterId === chapterId)) return false;
        this.writeChapterDeletion(records, store, storyId, new Set([chapterId]), true);
        return true;
      });
      if (removed) {
        this.clearWriteFailures(storyId, new Set([chapterId]));
        if (!await this.cleanupDeletedVoiceAssets()) window.alert?.('章節已刪除，但本機音訊清理未完成；請在語音工具重試清理。');
      }
      return removed;
    },

    async reconstruct(storyId, chapterId = "", records = null) {
      // Callers such as full export can reuse one detached database snapshot.
      records = records ?? await this.allRecords();
      const chapters = records.filter(record => record.kind === "chapter" && record.storyId === storyId)
        .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
      const target = chapterId ? chapters.find(item => item.chapterId === chapterId) : chapters[chapters.length - 1];
      if (!target) return null;
      const snapshot = records.find(record => record.kind === "snapshot" && record.storyId === storyId && record.chapterId === target.chapterId);
      if (!snapshot?.payload) return null;
      const messages = records.filter(record => record.kind === "message" && record.storyId === storyId && record.chapterId === target.chapterId)
        .sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0))
        .map(record => this.messageFromRecord(record));
      const payload = this.clone(snapshot.payload);
      payload.chat = payload.chat || {};
      payload.chat.messages = messages;
      payload._library = {
        storyId,
        chapterId: target.chapterId,
        storyCreatedAt: records.find(record => record.kind === "story" && record.storyId === storyId)?.createdAt || target.createdAt,
        chapterCreatedAt: target.createdAt,
        chapterLabel: target.label,
        parentChapterId: target.parentChapterId || "",
        branchPointMessageId: target.branchPointMessageId || "",
        branchPointSeq: Number(target.branchPointSeq ?? -1),
        branchPointPreview: target.branchPointPreview || ""
      };
      return Storage.sanitizeImportedStory(payload);
    },

    // Read only, on the same chapter. Do not save the current runtime or use
    // another work's catalog entry. Historical message boundaries must match.
    async characterRecoveryCandidates(storyId, chapterId) {
      if (!storyId || !chapterId || !await this.open()) return [];
      await this._writeQueue;
      const records = await this.allRecords();
      const story = records.find(r => r.kind === "story" && r.storyId === storyId);
      const chapter = records.find(r => r.kind === "chapter" && r.storyId === storyId && r.chapterId === chapterId);
      if (!story || !chapter) return [];
      const messages = records.filter(r => r.kind === "message" && r.storyId === storyId && r.chapterId === chapterId)
        .sort((a,b) => Number(a.seq) - Number(b.seq));
      const result = [];
      for (const cp of records.filter(r => r.kind === "checkpoint" && r.storyId === storyId && r.chapterId === chapterId)
        .sort((a,b) => Number(b.seq) - Number(a.seq))) {
        const card = cp.payload?.character;
        const id = cp.payload?.characterId;
        if (!id || !card || String(card.id || card.meta?.id || "") !== String(id) ||
            !cp.boundary || cp.boundary.version !== 1 || !Number.isInteger(cp.seq) || cp.seq < 0 ||
            result.some(item => item.characterId === id)) continue;
        const prefix = messages.slice(0, cp.seq + 1);
        if (prefix.length !== cp.seq + 1 || prefix.some((r,i) => Number(r.seq) !== i)) continue;
        const payload = this.clone(cp.payload);
        if (!payload.chat) continue;
        payload.chat.messages = prefix.map(r => this.messageFromRecord(r));
        const report = this.recoveryReport(payload, { messageCount: prefix.length, checkpoint: cp });
        if (!report.ok) continue;
        result.push({ checkpointId: cp.id, characterId: id, characterName: String(payload.characterName || card.name || card.meta?.name || id),
          messageCount: prefix.length, totalMessages: messages.length, savedAt: cp.updatedAt,
          signature: cp.boundary.signature, warnings: report.warnings, payload, title: story.title });
      }
      return result;
    },

    async previewCharacterRecovery(storyId, chapterId) {
      return (await this.characterRecoveryCandidates(storyId, chapterId)).map(({ payload, title, ...info }) => info);
    },

    async recoverCharacterCopy(storyId, chapterId, selection) {
      const candidate = (await this.characterRecoveryCandidates(storyId, chapterId)).find(c =>
        c.checkpointId === selection?.checkpointId && c.characterId === selection?.characterId &&
        c.signature === selection?.signature && c.messageCount === selection?.messageCount &&
        c.totalMessages === selection?.totalMessages && c.savedAt === selection?.savedAt);
      if (!candidate) throw new Error("歷史檢查點已變更或無法驗證，原故事未修改。請重新檢查。");
      const now = new Date().toISOString();
      const refs = { storyId: this.id("story"), chapterId: this.id("chapter"), storyCreatedAt: now,
        chapterCreatedAt: now, chapterLabel: "復原章節", recoveryTitle: String(candidate.title || candidate.characterName).slice(0, 80) + "（復原副本）" };
      const payload = candidate.payload;
      payload.savedAt = now;
      payload.label = refs.chapterLabel;
      payload._library = refs;
      if (!await this.persist(Storage.sanitizeImportedStory(payload))) throw new Error("復原副本未能保存，原故事未修改。");
      return { storyId: refs.storyId, chapterId: refs.chapterId, messageCount: candidate.messageCount,
        totalMessages: candidate.totalMessages, characterId: candidate.characterId };
    },

    async deleteStory(storyId) {
      if (!await this.open()) return false;
      const removed = await this.mutateRecords((records, store) => {
        if (!records.some(record => record.storyId === storyId)) return false;
        this.writeStoryDeletion(records, store, storyId);
        return true;
      });
      if (!removed) return false;
      this.clearWriteFailures(storyId);
      this._openedAtByStory.delete(storyId);
      if (this.refs().storyId === storyId) this.clearRefs();
      if (!await this.cleanupDeletedVoiceAssets()) window.alert?.('故事已刪除，但本機音訊清理未完成；請在語音工具重試清理。');
      return true;
    },

    install() {
      if (this._installed || !window.Storage || !window.App) return false;
      this._installed = true;

      const originalBuild = Storage.buildStoryPayload.bind(Storage);
      Storage.buildStoryPayload = (...args) => {
        const payload = originalBuild(...args);
        if (!payload) return payload;
        const refs = this.ensureRefs(payload);
        const previous = Storage.loadStory();
        const expected = this._storyIdentity?.storyId === refs.storyId ? this._storyIdentity.characterId :
          (previous?._library?.storyId === refs.storyId ? previous.characterId : null);
        if (expected && expected !== payload.characterId) {
          try { window.BAOFeedback?.notify?.("故事與角色識別不一致，已停止自動存檔。請使用故事庫的角色復原。", "error"); } catch {}
          return null;
        }
        payload._library = {
          storyId: refs.storyId,
          chapterId: refs.chapterId,
          storyCreatedAt: refs.storyCreatedAt,
          chapterCreatedAt: refs.chapterCreatedAt,
          chapterLabel: refs.chapterLabel,
          parentChapterId: refs.parentChapterId || "",
          branchPointMessageId: refs.branchPointMessageId || "",
          branchPointSeq: Number(refs.branchPointSeq ?? -1),
          branchPointPreview: refs.branchPointPreview || ""
        };
        return payload;
      };

      const originalSaveStory = Storage.saveStory.bind(Storage);
      Storage.saveStory = (...args) => {
        if (this._pendingNextChapter) {
          this._pendingNextChapter = false;
          this.beginChapter("續篇");
        }
        const ok = originalSaveStory(...args);
        if (ok) {
          const payload = Storage.loadStory();
          if (payload) this.queuePersist(payload);
        }
        return ok;
      };

      const originalRestore = Storage.restoreStory.bind(Storage);
      Storage.restoreStory = (input, ...args) => {
        const restored = originalRestore(input, ...args);
        if (!restored) return false;
        if (!this.adoptRefs(input)) this.beginStory("第一章");
        const refs = this.refs();
        this._storyIdentity = { storyId: refs.storyId, characterId: input.characterId };
        if (refs.storyId) void this.markStoryOpened(refs.storyId);
        return true;
      };

      const originalStart = App.startStory?.bind(App);
      if (originalStart) {
        App.startStory = (...args) => {
          const refs = this.beginStory("第一章");
          this._storyIdentity = { storyId: refs.storyId, characterId: App.activeCharacter?.id };
          return originalStart(...args);
        };
      }

      if (window.BAOStoryTools?.startSequel) {
        const originalSequel = window.BAOStoryTools.startSequel.bind(window.BAOStoryTools);
        window.BAOStoryTools.startSequel = input => {
          const originalSaveSlot = Storage.saveSlot.bind(Storage);
          Storage.saveSlot = (...args) => {
            const result = originalSaveSlot(...args);
            if (result) this._pendingNextChapter = true;
            return result;
          };
          try { return originalSequel(input); }
          finally { Storage.saveSlot = originalSaveSlot; }
        };
      }

      const current = Storage.loadStory();
      if (current) {
        this.adoptRefs(current) || this.ensureRefs(current);
        this.queuePersist(current);
      }
      return true;
    }
  };

  StoryLibrary.referenceValues();
  window.BAOStoryLibrary = StoryLibrary;
  StoryLibrary.open().finally(() => StoryLibrary.install());
})();


const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class MemoryLocalStorage {
  constructor() { this.data = new Map(); }
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}

class FakeRequest {
  constructor() { this.result = undefined; this.error = null; this.onsuccess = null; this.onerror = null; this.onupgradeneeded = null; }
}

class FakeNames {
  constructor(set) { this.set = set; }
  contains(name) { return this.set.has(name); }
}

// Use the shared request-draining scheduler instead of completing a fake
// transaction after 5 ms regardless of its outstanding requests.
const { Database } = require('./storage-multitab-core.cjs');
class FakeStore {
  constructor(db) { this.db = db; this.indexNames = new FakeNames(db.indexes); }
  createIndex(name) { this.db.indexes.add(name); return {}; }
}

class FakeDB extends Database {
  constructor() {
    super();
    this.records = new Map(); this.indexes = new Set(); this.created = false; this.onversionchange = null;
    this.objectStoreNames = { contains: () => this.created };
  }
  createObjectStore() { this.created = true; return new FakeStore(this); }
  transaction() {
    const tx = super.transaction(), store = tx.objectStore();
    tx.objectStore = () => ({ ...store, indexNames: new FakeNames(this.indexes), index: name => {
      if (!this.indexes.has(name)) throw new Error('Index missing: ' + name);
      return { getAll: value => {
        const request = store.getAll(), result = new FakeRequest();
        request.onsuccess = () => {
          result.result = request.result.filter(record => record[name] === value);
          result.onsuccess?.();
        };
        return result;
      } };
    } });
    return tx;
  }
  close() {}
}

class FakeIndexedDB {
  constructor() { this.db = new FakeDB(); }
  open() {
    const request = new FakeRequest();
    request.transaction = { objectStore: () => new FakeStore(this.db) };
    setImmediate(() => {
      request.result = this.db;
      if (!this.db.created) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}

global.window = global;
global.localStorage = new MemoryLocalStorage();
global.indexedDB = new FakeIndexedDB();
global.crypto = { randomUUID: (() => { let n = 0; return () => "uuid-" + (++n); })() };

global.App = {
  activeCharacter: { id: "hero", name: "林塵封" },
  startStory() { return true; }
};

global.Storage = {
  _payload: null,
  scrubSecrets(value) {
    const clone = structuredClone(value);
    if (clone?.config?.api) clone.config.api.key = "";
    return clone;
  },
  validateStory(save) { return Boolean(save?.characterId && save?.config && save?.chat && Array.isArray(save.chat.messages)); },
  sanitizeImportedStory(save) {
    const clean = structuredClone(save);
    clean.config.api = Object.assign({}, clean.config.api || {}, { key: "" });
    return clean;
  },
  buildStoryPayload() { return structuredClone(this._payload); },
  saveStory() { return Boolean(this._payload); },
  loadStory() { return this._payload ? structuredClone(this._payload) : null; },
  restoreStory(input) { return !input?.invalid; },
  saveSlot() { return { id: "slot-1" }; }
};

global.BAOStoryTools = {
  startSequel() {
    Storage.saveSlot("backup");
    Storage._payload = makePayload([
      { role: "user", content: "續篇開始" },
      { role: "assistant", content: "新的章節。" }
    ], "續篇摘要");
    Storage.saveStory();
  }
};

function makePayload(messages, summary = "") {
  return {
    schema: "bao-lab-story",
    version: 4,
    savedAt: new Date().toISOString(),
    characterId: "hero",
    characterName: "林塵封",
    character: { id: "hero", name: "林塵封" },
    config: { api: { key: "SECRET", model: "test" }, persona: { name: "玩家" } },
    preferences: {},
    chat: { messages, summary, summarizedUntil: 0, usage: {}, lastStoryPromptTokens: 0 },
    contextPack: null,
    state: { time: "夜晚", location: "舊城" }
  };
}

const code = fs.readFileSync(path.join(__dirname, "..", "js", "story-library.js"), "utf8");
vm.runInThisContext(code, { filename: "js/story-library.js" });

(async () => {
  await BAOStoryLibrary.open();
  BAOStoryLibrary.install();

  Storage._payload = makePayload([
    { id: "msg-first-user", role: "user", content: "第一句" },
    { id: "msg-first-assistant", role: "assistant", content: "第一章回覆" }
  ], "第一章摘要");

  App.startStory();
  const built = Storage.buildStoryPayload();
  Storage._payload = built;
  assert.equal(Storage.saveStory(), true);
  await BAOStoryLibrary.flush();

  const firstRefs = BAOStoryLibrary.refs();
  assert.ok(firstRefs.storyId);
  assert.ok(firstRefs.chapterId);
  assert.equal(await BAOStoryLibrary.flush(), true);

  const initial = await BAOStoryLibrary.reconstruct(firstRefs.storyId, firstRefs.chapterId);
  const wrong = structuredClone(initial);
  wrong.characterId = "wrong";
  wrong.characterName = "其他角色";
  wrong.character = { id: "wrong", name: "其他角色" };
  await assert.rejects(() => BAOStoryLibrary.persist(wrong), { code: "YORUBAY_LIBRARY_CHARACTER_MISMATCH" });
  assert.equal((await BAOStoryLibrary.reconstruct(firstRefs.storyId, firstRefs.chapterId)).characterId, "hero");
  // Recovery preview is read-only and the source remains untouched.
  const recovery = await BAOStoryLibrary.previewCharacterRecovery(firstRefs.storyId, firstRefs.chapterId);
  assert.equal(recovery[0].characterId, "hero");
  assert.equal(recovery[0].messageCount, 2);
  assert.equal("payload" in recovery[0], false);
  await assert.rejects(() => BAOStoryLibrary.recoverCharacterCopy(firstRefs.storyId, firstRefs.chapterId, { ...recovery[0], signature: "invalid" }));
  // Create and remove a separate copy so the rest of the existing suite
  // retains its expected story counts and original active references.
  const copied = await BAOStoryLibrary.recoverCharacterCopy(firstRefs.storyId, firstRefs.chapterId, recovery[0]);
  assert.notEqual(copied.storyId, firstRefs.storyId);
  assert.deepEqual(BAOStoryLibrary.refs(), firstRefs);
  const copiedPayload = await BAOStoryLibrary.reconstruct(copied.storyId, copied.chapterId);
  assert.equal(copiedPayload.characterId, "hero");
  assert.deepEqual(copiedPayload.chat.messages, initial.chat.messages);
  assert.equal(await BAOStoryLibrary.deleteStory(copied.storyId), true);
  // Simulate an already-corrupted legacy database without going through the
  // new guard. Keep the earlier correct checkpoint and add a later wrong turn.
  const corruptRefs = { storyId: "legacy-corrupt-story", chapterId: "legacy-corrupt-chapter",
    storyCreatedAt: initial.savedAt, chapterCreatedAt: initial.savedAt, chapterLabel: "主線" };
  const old = structuredClone(initial);
  old._library = corruptRefs;
  const damaged = structuredClone(wrong);
  damaged._library = corruptRefs;
  damaged.chat.messages.push({ id: "later-user", role: "user", content: "後續玩家訊息" },
    { id: "later-assistant", role: "assistant", content: "錯置之後的回覆" });
  const lib = BAOStoryLibrary;
  await lib.mutateRecords((records, store) => {
    store.put(lib.storyRecord(damaged, corruptRefs));
    store.put(lib.chapterRecord(damaged, corruptRefs));
    store.put(lib.snapshotRecord(damaged, corruptRefs));
    lib.messageRecords(damaged, corruptRefs).forEach(record => store.put(record));
    store.put(lib.checkpointRecord(old, corruptRefs));
    store.put(lib.checkpointRecord(damaged, corruptRefs));
  });
  await assert.rejects(() => lib.persist(damaged), { code: "YORUBAY_LIBRARY_CHARACTER_MISMATCH" });
  const beforeCorrupt = await lib.reconstruct(corruptRefs.storyId, corruptRefs.chapterId);
  const choices = await lib.previewCharacterRecovery(corruptRefs.storyId, corruptRefs.chapterId);
  assert.deepEqual(choices.map(c => c.characterId), ["wrong", "hero"]);
  const originalChoice = choices.find(c => c.characterId === "hero");
  assert.equal(originalChoice.messageCount, 2);
  assert.equal(originalChoice.totalMessages, 4);
  const restoredCopy = await lib.recoverCharacterCopy(corruptRefs.storyId, corruptRefs.chapterId, originalChoice);
  const restoredPayload = await lib.reconstruct(restoredCopy.storyId, restoredCopy.chapterId);
  assert.equal(restoredPayload.characterId, "hero");
  assert.deepEqual(restoredPayload.chat.messages, initial.chat.messages);
  assert.deepEqual(await lib.reconstruct(corruptRefs.storyId, corruptRefs.chapterId), beforeCorrupt);
  assert.deepEqual(lib.refs(), firstRefs);
  assert.equal(await lib.deleteStory(restoredCopy.storyId), true);
  assert.equal(await lib.deleteStory(corruptRefs.storyId), true);
  const refsBeforeInvalidRestore = BAOStoryLibrary.refs();
  assert.equal(Storage.restoreStory({ invalid: true, _library: { storyId: "broken-story", chapterId: "broken-chapter" } }), false);
  assert.deepEqual(BAOStoryLibrary.refs(), refsBeforeInvalidRestore);

  let stories = await BAOStoryLibrary.listStories();
  assert.equal(stories.length, 1);
  assert.equal(stories[0].chapterCount, 1);
  assert.equal(stories[0].characterName, "林塵封");
  const openedStory = await BAOStoryLibrary.markStoryOpened(firstRefs.storyId, "2020-01-02T03:04:05.000Z");
  assert.equal(openedStory.lastOpenedAt, "2020-01-02T03:04:05.000Z");
  assert.equal((await BAOStoryLibrary.listStories())[0].lastOpenedAt, "2020-01-02T03:04:05.000Z");
  const pendingOpen = BAOStoryLibrary.markStoryOpened(firstRefs.storyId, "2021-02-03T04:05:06.000Z");
  assert.equal(Storage.saveStory(), true);
  await Promise.all([pendingOpen, BAOStoryLibrary.flush()]);
  assert.equal((await BAOStoryLibrary.listStories())[0].lastOpenedAt, "2021-02-03T04:05:06.000Z", "an immediate save must not race away the opened time");

  const renamedStory = await BAOStoryLibrary.renameStory(firstRefs.storyId, "舊城夜談");
  assert.equal(renamedStory.title, "舊城夜談");
  const renamedChapter = await BAOStoryLibrary.renameChapter(firstRefs.storyId, firstRefs.chapterId, "序章");
  assert.equal(renamedChapter.label, "序章");
  assert.equal(BAOStoryLibrary.refs().chapterLabel, "序章");
  assert.equal(Storage.saveStory(), true);
  await BAOStoryLibrary.flush();
  stories = await BAOStoryLibrary.listStories();
  assert.equal(stories[0].title, "舊城夜談");
  assert.equal(stories[0].lastOpenedAt, "2021-02-03T04:05:06.000Z", "saving content must not rewrite the last-opened time");

  const pinnedStory = await BAOStoryLibrary.setStoryPinned(firstRefs.storyId, true);
  assert.equal(pinnedStory.pinned, true);
  assert.equal(Storage.saveStory(), true);
  await BAOStoryLibrary.flush();
  stories = await BAOStoryLibrary.listStories();
  assert.equal(stories[0].pinned, true);
  const unpinnedStory = await BAOStoryLibrary.setStoryPinned(firstRefs.storyId, false);
  assert.equal(unpinnedStory.pinned, false);
  const repinnedStory = await BAOStoryLibrary.setStoryPinned(firstRefs.storyId, true);
  assert.equal(repinnedStory.pinned, true);

  const restored = await BAOStoryLibrary.reconstruct(firstRefs.storyId, firstRefs.chapterId);
  assert.equal(restored.chat.messages.length, 2);
  assert.equal(restored.chat.messages[1].content, "第一章回覆");
  assert.deepEqual(restored.chat.messages.map(message => message.id), ["msg-first-user", "msg-first-assistant"]);
  assert.equal(restored.chat.messages.every(message => !Number.isNaN(Date.parse(message.createdAt))), true);
  assert.equal(restored.config.api.key, "");
  assert.equal(restored._library.storyId, firstRefs.storyId);

  Storage._payload = makePayload([
    { id: "msg-first-user", role: "user", content: "第一句" },
    { id: "msg-first-assistant", role: "assistant", content: "第一章回覆" },
    { id: "msg-source-user", role: "user", content: "沿主線前進" },
    { id: "msg-source-assistant", role: "assistant", content: "主線來到清晨" }
  ], "主線最新摘要");
  Storage._payload.state = { time: "清晨", location: "城門", canon: { facts: ["城門已開"] } };
  Storage._payload.chat.usage = { promptTokens: 42, completionTokens: 18 };
  assert.equal(Storage.saveStory(), true);
  await BAOStoryLibrary.flush();

  const branch = await BAOStoryLibrary.createBranch("msg-first-assistant", "拒絕合作線");
  const branchRefs = BAOStoryLibrary.refs();
  assert.equal(branchRefs.parentChapterId, firstRefs.chapterId);
  assert.equal(branchRefs.branchPointMessageId, "msg-first-assistant");
  assert.equal(branch.chat.messages.length, 2);
  assert.deepEqual(branch.chat.messages.map(message => message.createdAt), restored.chat.messages.map(message => message.createdAt));
  assert.equal(branch.state.time, "夜晚");
  assert.deepEqual(branch.chat.usage, {});
  assert.equal(branch.config.api.key, "");

  Storage._payload = structuredClone(branch);
  Storage._payload.state.location = "只存在於分支的碼頭";
  Storage._payload.chat.messages.push(
    { id: "msg-branch-user", role: "user", content: "走另一條路" },
    { id: "msg-branch-assistant", role: "assistant", content: "分支抵達碼頭" }
  );
  assert.equal(Storage.saveStory(), true);
  await BAOStoryLibrary.flush();

  const sourceAfterBranch = await BAOStoryLibrary.reconstruct(firstRefs.storyId, firstRefs.chapterId);
  assert.equal(sourceAfterBranch.chat.messages.length, 4);
  assert.equal(sourceAfterBranch.state.location, "城門");
  const branchAfterSave = await BAOStoryLibrary.reconstruct(firstRefs.storyId, branchRefs.chapterId);
  assert.equal(branchAfterSave.chat.messages.length, 4);
  assert.equal(branchAfterSave.state.location, "只存在於分支的碼頭");

  assert.equal(Storage.restoreStory(sourceAfterBranch), true);
  assert.equal(BAOStoryLibrary.refs().chapterId, firstRefs.chapterId);
  assert.deepEqual(await BAOStoryLibrary.deleteBranch(firstRefs.storyId, branchRefs.chapterId), { deleted: 1 });
  assert.equal((await BAOStoryLibrary.listChapters(firstRefs.storyId)).length, 1);
  Storage._payload = sourceAfterBranch;

  BAOStoryTools.startSequel({ playerConfirmed: true });
  await BAOStoryLibrary.flush();

  const secondRefs = BAOStoryLibrary.refs();
  assert.equal(secondRefs.storyId, firstRefs.storyId);
  assert.notEqual(secondRefs.chapterId, firstRefs.chapterId);

  const chapters = await BAOStoryLibrary.listChapters(firstRefs.storyId);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].label, "序章");
  assert.equal(chapters[1].label, "續篇");
  const searchIndex = await BAOStoryLibrary.conversationSearchIndex(firstRefs.storyId);
  assert.deepEqual(searchIndex.chapters.map(chapter => chapter.label), ["序章", "續篇"]);
  assert.equal(searchIndex.records.length, 6);
  assert.deepEqual(searchIndex.records.filter(record => record.chapterId === secondRefs.chapterId).map(record => record.turn), [1, 1]);
  assert.equal(searchIndex.records.at(-1).chapterLabel, "續篇");
  assert.deepEqual(searchIndex.records.find(record => record.id === "msg-first-assistant").changes, ["memory"]);
  assert.deepEqual(searchIndex.records.find(record => record.id === "msg-source-assistant").changes, ["state", "memory"]);
  assert.equal(await BAOStoryLibrary.deleteChapter(firstRefs.storyId, secondRefs.chapterId), false);
  assert.equal(await BAOStoryLibrary.deleteChapter(firstRefs.storyId, firstRefs.chapterId), true);
  const chaptersAfterDelete = await BAOStoryLibrary.listChapters(firstRefs.storyId);
  assert.equal(chaptersAfterDelete.length, 1);
  assert.equal(chaptersAfterDelete[0].chapterId, secondRefs.chapterId);

  const sequel = await BAOStoryLibrary.reconstruct(firstRefs.storyId, secondRefs.chapterId);
  assert.equal(sequel.chat.messages[0].content, "續篇開始");
  assert.equal(sequel.chat.summary, "續篇摘要");

  App.startStory();
  const thirdRefs = BAOStoryLibrary.refs();
  assert.notEqual(thirdRefs.storyId, firstRefs.storyId);
  assert.equal(await BAOStoryLibrary.deleteStory(firstRefs.storyId), true);
  stories = await BAOStoryLibrary.listStories();
  assert.equal(stories.some(story => story.storyId === firstRefs.storyId), false);

  Storage._payload = makePayload([
    { id: "msg-promote-user", role: "user", content: "保留分支的起點" },
    { id: "msg-promote-assistant", role: "assistant", content: "這一輪之後會產生回溯分支" }
  ], "待刪除父章節");
  App.startStory();
  Storage._payload = Storage.buildStoryPayload();
  assert.equal(Storage.saveStory(), true);
  await BAOStoryLibrary.flush();

  const parentToDelete = BAOStoryLibrary.refs();
  await BAOStoryLibrary.createBranch("msg-promote-assistant", "回溯・保留線");
  const promotedBranch = BAOStoryLibrary.refs();
  assert.equal(promotedBranch.parentChapterId, parentToDelete.chapterId);
  assert.equal(await BAOStoryLibrary.deleteChapter(parentToDelete.storyId, parentToDelete.chapterId), true);

  const chaptersAfterParentDelete = await BAOStoryLibrary.listChapters(parentToDelete.storyId);
  assert.equal(chaptersAfterParentDelete.length, 1);
  assert.equal(chaptersAfterParentDelete[0].chapterId, promotedBranch.chapterId);
  assert.equal(chaptersAfterParentDelete[0].parentChapterId, "");
  assert.equal(chaptersAfterParentDelete[0].branchPointMessageId, "");
  assert.equal(BAOStoryLibrary.refs().chapterId, promotedBranch.chapterId);
  const promotedPayload = await BAOStoryLibrary.reconstruct(parentToDelete.storyId, promotedBranch.chapterId);
  assert.equal(promotedPayload.chat.messages[1].content, "這一輪之後會產生回溯分支");
  assert.equal(await BAOStoryLibrary.deleteChapter(parentToDelete.storyId, promotedBranch.chapterId), false);

  assert.equal(code.includes("if (!restored) return false"), true);
  assert.equal(code.includes("async setStoryPinned(storyId, pinned = true)"), true);
  assert.equal(code.includes("async markStoryOpened(storyId, openedAt = new Date().toISOString())"), true);
  assert.equal(code.includes("if (Boolean(a.pinned) !== Boolean(b.pinned))"), true);
  // Index-backed bookshelf reads must not deserialize message or checkpoint
  // payloads. Long stories can have thousands of large message records.
  const originalAllRecords = BAOStoryLibrary.allRecords;
  BAOStoryLibrary.allRecords = () => { throw new Error("Bookshelf attempted full DB scan"); };
  try {
    const catalog = await BAOStoryLibrary.listLibraryMetadata();
    assert.ok(catalog, "native library catalog exists");
    assert.equal(catalog.stories.length, catalog.chapterLists.length);
    assert.ok(catalog.stories.some(story => story.storyId === parentToDelete.storyId));
    assert.equal(catalog.chapterLists.find((_, i) => catalog.stories[i].storyId === parentToDelete.storyId).length, 1);
    assert.ok(catalog.chapterLists.every(list => list.every(record => record.kind === "chapter")));
    assert.equal(catalog.stories.some(story => story.storyId === firstRefs.storyId), false,
      "deleted story never reappears in the index-backed view");
  } finally {
    BAOStoryLibrary.allRecords = originalAllRecords;
  }

  console.log("story library core test passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/google-drive-sync.js', 'utf8');

async function run() {
  const memory = new Map();
  const localStorage = {
    getItem: key => memory.has(key) ? memory.get(key) : null,
    setItem: (key, value) => memory.set(key, String(value))
  };
  const id = 'story-12345678';
  const local = { storyId: id, title: '測試故事', updatedAt: '2026-09-20T01:00:00Z' };
  const remote = [];
  let localExists = true;
  const deletions = [];
  const calls = [];
  const bundle = () => ({
    schema: 'bao-lab-story-bundle', version: 1, exportedAt: local.updatedAt,
    story: { storyId: id, title: local.title, createdAt: local.updatedAt, updatedAt: local.updatedAt },
    activeChapterId: 'chapter-12345678', chapters: [{ chapterId: 'chapter-12345678', payload: {}, checkpoints: [] }]
  });
  let oauthMode = 'grant', aboutMode = 'valid', accessToken = 'test-token';
  let enterIdentity, releaseIdentity;
  const response = (value, status = 200) => ({ ok: status < 400, status, json: async () => value });
  const fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', authorization: options.headers?.Authorization });
    if (options.method === 'DELETE') {
      const index = remote.findIndex(file => String(url).endsWith('/' + file.id));
      if (index >= 0) remote.splice(index, 1);
      return response({}, 204);
    }
    if (String(url).includes('/about?')) {
      if (aboutMode === 'pending-failure') {
        enterIdentity();
        await new Promise(resolve => { releaseIdentity = resolve; });
        return response({ error: { message: 'fixture unavailable' } }, 503);
      }
      if (aboutMode === 'missing-account') return response({ user: {} });
      if (aboutMode === 'unauthorized') return response({ error: { message: 'expired test token' } }, 401);
      return response({ user: { permissionId: 'test-account' } });
    }
    // Upload URLs also end in /files?, so match the specific upload endpoint first.
    if (String(url).includes('/upload/drive/v3/files?')) {
      const body = await options.body.text();
      const marker = body.includes('bao-lab-deleted-v1-');
      const item = { id: marker ? 'deletion-file' : 'drive-file-1', name: (marker ? 'bao-lab-deleted-v1-' : 'bao-lab-story-v1-') + id + '.json', version: '1' };
      remote.push(item);
      return response(item);
    }
    if (String(url).includes('/files?')) return response({ files: remote, incompleteSearch: false });
    throw new Error('Unexpected request: ' + url);
  };
  const lib = { open: async () => true, install() {}, flush: async () => true,
    listStories: async () => localExists ? [local] : [], allRecords: async () => deletions,
    deleteStory: async () => { localExists = false; return true; }, refs: () => ({ storyId: '', chapterId: '' }) };
  const Storage = { saveStory: () => true };
  const google = { accounts: { oauth2: { initTokenClient: options => {
    const client = { callback: options.callback, requestAccessToken() {
      queueMicrotask(() => oauthMode === 'popup-closed'
        ? options.error_callback({ type: 'popup_closed' })
        : client.callback(oauthMode === 'cancel'
          ? { error: 'access_denied' }
          : { access_token: accessToken, expires_in: oauthMode === 'short-lived' ? 30 : 3600 }));
    } };
    return client;
  } } } };
  const window = { BAOGoogleDriveConfig: { clientId: 'test-client.apps.googleusercontent.com' },
    BAOStoryLibrary: lib, BAOStoryBackup: { buildBundle: async () => bundle() }, Storage, google };
  const document = { querySelector: () => null, getElementById: () => null };
  vm.runInNewContext(source, { window, Storage, google, fetch, localStorage, document,
    URLSearchParams, Date, setTimeout, clearTimeout, console, Blob,
    crypto: { randomUUID: () => '12345678-1234-1234-1234-123456789012' } }, { filename: 'google-drive-sync.js' });
  const sync = window.BAOGoogleDriveSync;
  assert.ok(sync, 'Sync module should initialize');
  assert.equal(sync.connected(), false, 'Must never connect without user consent');
  oauthMode = 'cancel';
  await assert.rejects(sync.connect(), /access_denied/, 'Declined Google consent must not connect');
  assert.equal(sync.connected(), false);
  assert.equal(calls.length, 0, 'Declined consent cannot call the Drive API');

  oauthMode = 'short-lived';
  await assert.rejects(sync.connect(), /授權已到期/, 'Near-expired token cannot be used for Drive identity');
  assert.equal(sync.connected(), false);
  assert.equal(calls.length, 0, 'Expired token must not trigger a remote request');

  oauthMode = 'grant';
  aboutMode = 'missing-account';
  await assert.rejects(sync.connect(), /帳號識別碼/, 'OAuth success without Drive identity is not a connection');
  assert.equal(sync.connected(), false);
  aboutMode = 'unauthorized';
  await assert.rejects(sync.connect(), /Drive 401/, 'Revoked authorization must fail closed');
  assert.equal(sync.connected(), false);
  aboutMode = 'valid';
  await sync.connect();
  assert.equal(sync.connected(), true);
  assert.ok([...memory.values()].every(value => !String(value).includes('test-token')),
    'Bearer access token must not be persisted to localStorage');
  // A new token must not inherit the previous account while about.get is pending
  // or after a non-401 failure. No listing or upload may run in that interval.
  accessToken = 'test-new-token';
  aboutMode = 'pending-failure';
  const entered = new Promise(resolve => { enterIdentity = resolve; });
  const reconnect = sync.connect();
  const rejectedReconnect = assert.rejects(reconnect, /Drive 503/);
  await entered;
  assert.equal(sync.connected(), false);
  assert.equal(calls.at(-1).authorization, 'Bearer test-new-token');
  const duringIdentity = calls.length;
  assert.equal((await sync.sync()).busy, true);
  await assert.rejects(sync.connect(), /正在處理/);
  assert.equal(calls.length, duringIdentity);
  releaseIdentity();
  await rejectedReconnect;
  assert.equal(sync.connected(), false);
  await assert.rejects(sync.sync(), /請先連結/);
  assert.equal(calls.length, duringIdentity);
  oauthMode = 'popup-closed';
  await assert.rejects(sync.connect(), /popup_closed/);
  assert.equal(sync.connected(), false);
  assert.equal(calls.length, duringIdentity);
  oauthMode = 'grant'; aboutMode = 'valid'; accessToken = 'test-token';
  await sync.connect();
  assert.equal(sync.connected(), true, 'A later explicit grant can recover');
  assert.ok([...memory.values()].every(value => !String(value).includes('test-new-token')));
  const first = await sync.sync();
  assert.equal(first.uploaded, 1, 'First sync uploads a single story');
  assert.equal(first.errors.length, 0);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
  const second = await sync.sync();
  assert.equal(second.skipped, 1, 'Unmodified story should not upload again');
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
  // Use the actual Library completion contract: a usable DB can still have
  // failed chapter writes, without any metadata timestamp change.
  const libraryWindow = { Storage: {} };
  vm.runInNewContext(fs.readFileSync('js/story-library.js', 'utf8'),
    { window: libraryWindow, console, setTimeout, clearTimeout }, { filename: 'story-library.js' });
  const actualLibrary = libraryWindow.BAOStoryLibrary;
  actualLibrary.open = async () => ({});
  actualLibrary._writeFailures.set(id + ':chapter', { storyId: id });
  const normalFlush = lib.flush;
  lib.flush = actualLibrary.flush.bind(actualLibrary);
  assert.equal(await lib.flush(), true, 'Availability alone does not establish durability');
  assert.equal(await lib.flush(id), false);
  const beforeFailedSync = calls.length;
  const failedWrite = await sync.sync();
  assert.equal(failedWrite.skipped, 0, 'Failed writes must not be reported as unchanged');
  assert.equal(failedWrite.errors.length, 1, 'A failed chapter must be surfaced to the player');
  assert.equal(failedWrite.uploaded + failedWrite.downloaded, 0);
  assert.ok(calls.slice(beforeFailedSync).every(call => call.method === 'GET'), 'No remote mutations for a failed story');
  // A brand-new story can fail before its first metadata record exists.
  const priorRemote = remote.splice(0);
  localExists = false;
  window.App = { activeCharacter: { id: 'test' } };
  window.GameState = { current: {} };
  lib.refs = () => ({ storyId: id, chapterId: 'chapter-12345678' });
  document.getElementById = name => name === 'chat-view' ? { classList: { contains: () => true } } : null;
  const firstWriteFailed = await sync.sync();
  assert.equal(firstWriteFailed.errors.length, 1, 'Missing metadata must not hide the active story write failure');
  assert.equal(firstWriteFailed.skipped + firstWriteFailed.uploaded + firstWriteFailed.downloaded, 0);
  window.App.__requestPending = true;
  let savedWhilePending = false;
  const priorSave = Storage.saveStory;
  Storage.saveStory = () => { savedWhilePending = true; return true; };
  await assert.rejects(sync.sync(), /生成|整理/);
  assert.equal(savedWhilePending, false, 'Sync cannot persist a transient player turn');
  window.App.__requestPending = false;
  Storage.saveStory = () => false;
  await assert.rejects(sync.sync(), /儲存/);
  Storage.saveStory = priorSave;
  // Even when the Library is healthy, primary autosave failure must stop
  // this active story before any remote mutation. Release the actual barrier.
  let releaseLocal, enteredLocal;
  const localEntered = new Promise(resolve => { enteredLocal = resolve; });
  Storage.flush = () => { enteredLocal(); return new Promise(resolve => { releaseLocal = resolve; }); };
  Storage.loadStory = () => ({});
  window.BAOStorageWriteGuard = { verify: () => ({ ok: false }) };
  lib.flush = normalFlush;
  localExists = true;
  const beforeLocalFailure = calls.length;
  const localFailure = sync.sync();
  await localEntered;
  assert.equal(calls.length, beforeLocalFailure, 'Drive must wait for local persistence before requesting cloud data');
  releaseLocal();
  const rejectedAutosave = await localFailure;
  assert.equal(rejectedAutosave.errors.length, 1);
  assert.equal(rejectedAutosave.uploaded + rejectedAutosave.downloaded, 0);
  assert.ok(calls.slice(beforeLocalFailure).every(call => call.method === 'GET'));
  // flush now rejects uncommitted fallback writes. Preserve the sync result
  // contract even if a stale readback would otherwise verify successfully.
  Storage.flush = async () => { throw new Error('fixture uncommitted fallback'); };
  window.BAOStorageWriteGuard.verify = () => ({ ok: true });
  const beforeRejectedFlush = calls.length;
  const rejectedFlush = await sync.sync();
  assert.equal(rejectedFlush.errors.length, 1);
  assert.equal(rejectedFlush.skipped + rejectedFlush.uploaded + rejectedFlush.downloaded, 0);
  assert.ok(calls.slice(beforeRejectedFlush).every(call => call.method === 'GET'));
  delete Storage.flush; delete window.BAOStorageWriteGuard;
  delete window.App;
  delete window.GameState;
  lib.refs = () => ({ storyId: '', chapterId: '' });
  document.getElementById = () => null;
  remote.push(...priorRemote);
  localExists = true;
  actualLibrary._writeFailures.clear();
  const recovered = await sync.sync();
  assert.equal(recovered.skipped, 1, 'Successful later writes restore normal sync');
  assert.equal(recovered.errors.length, 0);
  lib.flush = async storyId => { if (storyId) throw new Error('storage failed'); return true; };
  const thrownWrite = await sync.sync();
  assert.equal(thrownWrite.errors.length, 1);
  assert.equal(thrownWrite.skipped, 0);
  lib.flush = normalFlush;
  local.updatedAt = '2026-09-20T02:00:00Z';
  remote[0].version = '2'; // Another device has modified this story.
  const conflict = await sync.sync();
  assert.equal(conflict.conflicts, 1, 'Concurrent edits must not overwrite the cloud');
  assert.equal(calls.filter(call => call.method === 'PATCH').length, 0);
  localExists = false;
  deletions.push({ kind: 'deletion', storyId: id, deletedAt: '2026-09-21T00:00:00Z' });
  const deleted = await sync.sync();
  assert.equal(deleted.downloaded, 0, 'Local deletion must never download the old remote story');
  assert.equal(deleted.errors.length, 0);
  assert.ok(remote.some(file => file.name.startsWith('bao-lab-deleted-v1-')), 'Deletion must propagate to offline devices');
  deletions.length = 0; // A different device has no local deletion history.
  localExists = true;
  const offline = await sync.sync();
  assert.equal(offline.conflicts, 1, 'Unsynced local edits survive remote deletion');
  assert.equal(offline.uploaded, 0, 'An offline device cannot resurrect a deleted story');
  local.updatedAt = '2026-09-20T01:00:00Z';
  const unchanged = await sync.sync();
  assert.equal(unchanged.errors.length, 0);
  assert.equal(localExists, false, 'An unchanged copy follows the remote deletion');
  sync.disconnect();
  assert.equal(sync.connected(), false);
  console.log('Google Drive sync core: upload, unchanged skip, conflict preservation and disconnect passed.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });

;
// Private-character transport is deliberately tested with mock Drive and a separate account.
async function privateTransportTest(){
  const Core=require('../js/private-character-sync-core.js'),{webcrypto}=require('node:crypto');
  const engine=vm.runInNewContext(fs.readFileSync('js/character.js','utf8')+';CharacterEngine',{structuredClone});
  const record={id:'private-fixture',character:JSON.parse(JSON.stringify(engine.normalize({
    id:'private-fixture',name:'Private',greeting:'Hello',system_prompt:'Author setting'}))),cover:null,assets:[],packageFiles:{}};
  const store=new Map(),calls=[],baselines=new Map();
  let sequence=0;
  let token='a',revokeDuringRead=false,duplicate=false;
  const response=(value,status=200)=>({ok:status<400,status,json:async()=>value});
  const core={prepare:(r,o)=>Core.prepare(r,{...o,cryptoProvider:webcrypto}),restore:(e,o)=>Core.restore(JSON.parse(JSON.stringify(e)),{...o,cryptoProvider:webcrypto})};
  const lib={open:async()=>true,install(){},refs:()=>({})};
  const cfg={clientId:'fixture'};
  const Storage={saveStory:()=>true};
  const google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken(){o.callback({access_token:token,expires_in:3600});}})}}};
  const window={BAOGoogleDriveConfig:cfg,BAOStoryLibrary:lib,BAOStoryBackup:{},Storage,google,BAOPrivateCharacterSyncCore:core};
  const prefix='bao-lab-private-character-v1-';
  const name=prefix+record.id+'.json';
  const fetch=async(url,options={})=>{
    calls.push({url,method:options.method||'GET',auth:options.headers.Authorization});
    const account=options.headers.Authorization;
    if(!store.has(account))store.set(account,[]);
    const files=store.get(account);
    if(url.includes('/about?'))return response({user:{permissionId:account}});
    if(url.includes('/upload/drive/v3/files?')){
      const body=await options.body.text(),parts=body.split('\r\n\r\n');
      const metadata=JSON.parse(parts[1].split('\r\n--')[0]);
      const envelope=JSON.parse(parts[2].split('\r\n--')[0]);
      const bytes=Buffer.from(JSON.stringify(envelope));
      const item={id:'file-'+(++sequence),name:metadata.name,version:'1',size:String(bytes.length),bytes};
      files.push(item);
      if(duplicate)files.push({...item,id:'duplicate'});
      return response({id:item.id,name:item.name,version:'1'});
    }
    if(options.method==='DELETE'){
      const at=files.findIndex(x=>url.endsWith('/'+x.id));
      if(at<0)return response({},404);
      files.splice(at,1);return response({},204);
    }
    if(url.includes('?alt=media')){
      const file=files.find(x=>url.includes('/files/'+x.id+'?'));
      if(revokeDuringRead)window.BAOGoogleDriveSync.disconnect();
      return {...response({}),body:new Response(file.bytes).body};
    }
    if(url.includes('/files?'))return response({files:files.map(({bytes,...meta})=>meta),incompleteSearch:false});
    throw Error('Unexpected '+url);
  };
  vm.runInNewContext(source,{window,Storage,google,fetch,localStorage:{getItem:k=>baselines.get(k)||null,setItem:(k,v)=>baselines.set(k,v),removeItem:k=>baselines.delete(k)},document:{querySelector:()=>null},URLSearchParams,Date,setTimeout,clearTimeout,console,Blob,TextEncoder,TextDecoder,crypto:{randomUUID:()=> '12345678-1234-1234-1234-123456789012'}});
  const sync=window.BAOGoogleDriveSync,opts={id:record.id,direction:'upload',selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:[],record};
  await assert.rejects(sync.listPrivateCharacters(),/尚未開放/);
  assert.equal(calls.length,0);
  cfg.privateCharacterSyncEnabled=true;await sync.connect();
  const before=calls.length;
  await assert.rejects(sync.transferPrivateCharacter({...opts,rightsConfirmed:false}));
  assert.equal(calls.length,before);
  assert.equal((await sync.transferPrivateCharacter(opts)).status,'uploaded');
  assert.equal((await sync.transferPrivateCharacter(opts)).status,'unchanged');
  assert.equal(calls.filter(x=>x.method==='POST').length,1);
  const changed=structuredClone(record);changed.character.greeting='Different';
  assert.equal((await sync.transferPrivateCharacter({...opts,record:changed})).status,'uploaded');
  const down=await sync.transferPrivateCharacter({...opts,direction:'download'});
  assert.equal(down.status,'download-candidate');assert.deepEqual(down.record,changed);
  // Missing common baseline refuses replacement. Deletion requires confirmation.
  baselines.clear();
  assert.equal((await sync.transferPrivateCharacter(opts)).status,'conflict');
  await assert.rejects(sync.transferPrivateCharacter({...opts,direction:'delete'}),/確認刪除/);
  assert.equal((await sync.transferPrivateCharacter({...opts,direction:'delete',deleteConfirmed:true})).status,'deleted');
  assert.equal((await sync.transferPrivateCharacter(opts)).status,'deleted');
  assert.equal((await sync.transferPrivateCharacter({...opts,direction:'download'})).status,'deleted');
  assert.equal((await sync.transferPrivateCharacter({...opts,restartConfirmed:true})).status,'uploaded');
  sync.disconnect();token='b';await sync.connect();
  assert.equal((await sync.listPrivateCharacters()).length,0);
  assert.equal((await sync.transferPrivateCharacter({...opts,direction:'download'})).status,'not-found');
  duplicate=true;assert.equal((await sync.transferPrivateCharacter(opts)).status,'conflict');
  assert.equal((await sync.listPrivateCharacters())[0].conflict,true);
  assert.equal((await sync.transferPrivateCharacter(opts)).status,'conflict');
  sync.disconnect();token='c';await sync.connect();duplicate=false;
  assert.equal((await sync.transferPrivateCharacter(opts)).status,'uploaded');
  duplicate=true;
  assert.equal((await sync.transferPrivateCharacter({...opts,record:changed})).status,'conflict');
  const preserved=store.get('Bearer c');
  assert.equal(preserved.length,3,'concurrent duplicate replacement must retain the original and new copies');
  assert.ok(preserved.some(file=>JSON.parse(file.bytes.toString()).record.character.greeting==='Hello'));
  sync.disconnect();token='a';await sync.connect();revokeDuringRead=true;
  await assert.rejects(sync.transferPrivateCharacter({...opts,direction:'download'}),/帳號或授權/);
  assert.equal(calls.filter(x=>x.method==='PATCH').length,0);
  assert.equal(calls.filter(x=>x.method==='DELETE').length,3);
  assert.ok(calls.filter(x=>x.url.includes('/files?')&&!x.url.includes('/upload/')).every(x=>decodeURIComponent(x.url).includes(prefix)));
  console.log('Private character mock Drive: opt-in gate, selected create/read, duplicate and account isolation passed');
}
privateTransportTest().catch(error=>{console.error(error);process.exitCode=1;});

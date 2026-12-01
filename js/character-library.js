/* IndexedDB-first storage for imported characters and their local cover images. */
(() => {
  if (typeof CharacterEngine === "undefined") return;

  const engine = CharacterEngine;
  const DB_NAME = "bao-lab-character-library";
  const DB_VERSION = 1;
  const STORE = "characters";
  const legacyLoad = engine.loadCustom.bind(engine);
  let db = null;
  let readyPromise = null;
  let writeQueue = Promise.resolve();
  let cache = legacyLoad();
  let fallback = typeof indexedDB === "undefined";
  const covers = new Map();
  const objectUrls = new Map();
  const assetCollections = new Map(), assetUrls = new Map(), attachments = new Map();
  const assetKey = (owner,id) => owner+"::"+id;
  const clearAssets = owner => { for(const [key,url] of assetUrls) if(key.startsWith(owner+"::")){URL.revokeObjectURL(url);assetUrls.delete(key);} };
  const publicAssets = owner => {
    const character=(window.App?.activeCharacter?.id===owner?window.App.activeCharacter:null)||window.App?.characters?.find(x=>x.id===owner);
    return (character?.asset_manifest?.assets||[]).filter(x=>/^assets\/community\/[a-zA-Z0-9_-]+\/media\/[a-zA-Z0-9_.-]+$/.test(x.public_url||''));
  };
  const assetURL = (owner,id) => {
    const asset=assetCollections.get(owner)?.find(x=>x.id===id), key=assetKey(owner,id);
    if(!asset?.blob) return publicAssets(owner).find(x=>x.id===id)?.public_url||"";
    if(!assetUrls.has(key))assetUrls.set(key,URL.createObjectURL(asset.blob));
    return assetUrls.get(key);
  };
  const resolveAssets = character => {
    for(const key of ["avatar","reading_background"]){
      const ref=String(character[key]||"");
      const asset=character.asset_manifest?.assets?.find(x=>x.role===(key==='avatar'?'cover':'background'));
      const id=ref.startsWith('yorubay-asset://')?ref.slice(16):ref.startsWith('blob:')?asset?.id:null;
      const url=id?assetURL(character.id,id):'';if(url)character[key]=url;
    }
    return character;
  };

  const clone = value => {
    try { return structuredClone(value); }
    catch { return JSON.parse(JSON.stringify(value)); }
  };

  const revoke = id => {
    const url = objectUrls.get(id);
    if (url) URL.revokeObjectURL(url);
    objectUrls.delete(id);
  };

  // Older records store a Blob. Byte-backed covers avoid WebKit IndexedDB's
  // Blob preparation failure while preserving the same imported PNG bytes.
  const recordCover = record => record.cover instanceof Blob ? record.cover
    : record.coverBytes ? new Blob([record.coverBytes], { type: record.coverType || 'image/png' }) : null;
  const recordAssets = records => (records || []).map(record => {
    const { bytes, ...asset } = record;
    return asset.blob instanceof Blob || !bytes ? asset
      : { ...asset, blob: new Blob([bytes], { type: asset.mime || 'application/octet-stream' }) };
  });
  const materialize = record => {
    const character = engine.normalize(clone(record.character || record));
    assetCollections.set(character.id, recordAssets(record.assets));
    attachments.set(character.id,record.packageFiles || {});
    resolveAssets(character);
    const cover = recordCover(record);
    if (cover && typeof URL?.createObjectURL === "function") {
      revoke(character.id);
      const url = URL.createObjectURL(cover);
      objectUrls.set(character.id, url);
      covers.set(character.id, cover);
      character.avatar = url;
    }
    character.source = "local-import";
    return character;
  };

  const normalizeWithoutAssets=engine.normalize.bind(engine);
  engine.normalize=raw=>resolveAssets(normalizeWithoutAssets(raw));

  const open = () => new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const next = request.result;
      if (!next.objectStoreNames.contains(STORE)) next.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => {
      db = request.result;
      db.onversionchange = () => db?.close?.();
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error("本機角色資料庫無法開啟。"));
  });

  const request = (mode, action) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    try { result = action(store); }
    catch (error) { reject(error); return; }
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = () => reject(tx.error || result?.error || new Error("本機角色資料庫操作失敗。"));
    tx.onabort = () => reject(tx.error || new Error("本機角色資料庫操作已中止。"));
  });

  const refreshApp = () => {
    if (!window.App || !Array.isArray(App.characters)) return;
    const builtIn = App.characters.filter(item => item.source !== "local-import");
    const seen = new Set();
    App.characters = [...engine.loadCustom(), ...builtIn].filter(item => !seen.has(item.id) && seen.add(item.id));
    const active = document.querySelector(".category-portal.active")?.dataset.category || "all";
    App.renderCharacters?.(active);
  };

  const persistLegacyFallback = () => {
    try {
      const safe = cache.map(character => {
        const copy = clone(character);
        if (String(copy.avatar || "").startsWith("blob:")) delete copy.avatar;
        return copy;
      });
      localStorage.setItem(engine.storageKey, JSON.stringify(safe));
    } catch (error) {
      console.warn("BAO/LAB imported-character fallback failed:", error);
    }
  };

  const ready = () => {
    if (readyPromise) return readyPromise;
    if (fallback) return Promise.resolve(null);
    readyPromise = open().then(async () => {
      let records = await request("readonly", store => store.getAll());
      if (!records.length && cache.length) {
        await request("readwrite", store => {
          cache.forEach(character => store.put({ id: character.id, character: clone(character), cover: null, updatedAt: new Date().toISOString() }));
        });
        records = await request("readonly", store => store.getAll());
        try { localStorage.removeItem(engine.storageKey); } catch {}
      }
      cache = records.map(materialize);
      refreshApp();
      return db;
    }).catch(error => {
      fallback = true;
      console.warn("BAO/LAB character IndexedDB unavailable; using localStorage fallback:", error);
      return null;
    });
    return readyPromise;
  };

  const upsertCache = (character, cover = undefined) => {
    const normalized = engine.normalize(character);
    normalized.source = "local-import";
    const prior = cache.find(item => item.id === normalized.id);
    if (cover instanceof Blob && typeof URL?.createObjectURL === "function") {
      revoke(normalized.id);
      const url = URL.createObjectURL(cover);
      objectUrls.set(normalized.id, url);
      covers.set(normalized.id, cover);
      normalized.avatar = url;
    } else if (prior && String(prior.avatar || "").startsWith("blob:")) {
      normalized.avatar = prior.avatar;
    }
    cache = [normalized, ...cache.filter(item => item.id !== normalized.id)].slice(0, 100);
    return normalized;
  };

  const saveAsync = async (character, options = {}) => {
    await ready();
    const normalized=engine.normalize(character);
    const cover = options.cover instanceof Blob ? options.cover : covers.get(character.id) || null;
    const assets=options.assets || assetCollections.get(character.id) || [];
    const packageFiles=options.packageFiles || attachments.get(character.id) || {};
    if(assets.length && (!db || fallback)) throw new Error("瀏覽器圖片儲存不可用，請保留作品 ZIP 並改用允許本機儲存的瀏覽器。");
    if(!normalized.asset_manifest && assets.length)normalized.asset_manifest={version:1,assets:assets.map(({blob,...meta})=>meta)};
    const storedCharacter=clone(normalized);
    for(const field of ["avatar","reading_background"]){
      const role=field==='avatar'?'cover':'background';
      const asset=normalized.asset_manifest?.assets?.find(x=>x.role===role);
      if(asset && String(storedCharacter[field]||'').startsWith('blob:'))storedCharacter[field]='yorubay-asset://'+asset.id;
    }
    if(String(storedCharacter.avatar||'').startsWith('blob:'))delete storedCharacter.avatar;
    // Commit character, media and attachments together; a quota failure leaves the previous card intact.
    const coverBytes = cover ? await cover.arrayBuffer() : null;
    const storedAssets = await Promise.all(assets.map(async asset => asset.blob instanceof Blob
      ? { ...asset, blob: null, bytes: await asset.blob.arrayBuffer() } : asset));
    if(db && !fallback)await request("readwrite",store=>store.put({id:normalized.id,character:storedCharacter,cover:null,coverBytes,coverType:cover?.type || '',assets:storedAssets,packageFiles,updatedAt:new Date().toISOString()}));
    clearAssets(normalized.id);
    assetCollections.set(normalized.id,assets);attachments.set(normalized.id,packageFiles);
    const saved=upsertCache(resolveAssets(engine.normalize(storedCharacter)),cover || undefined);
    if(!db || fallback)persistLegacyFallback();
    return saved;
  };

  engine.loadCustom = () => cache.map(character => engine.normalize(character));
  engine.loadCustomAsync = async () => { await ready(); return engine.loadCustom(); };
  engine.readyCustomLibrary = ready;
  engine.saveCustomAsync = saveAsync;
  engine.saveCustom = character => {
    const saved = upsertCache(character);
    writeQueue = writeQueue.then(() => saveAsync(saved)).catch(error => console.warn("BAO/LAB imported-character write failed:", error));
    return saved;
  };
  engine.removeCustom = id => {
    cache = cache.filter(character => character.id !== id);
    covers.delete(id); revoke(id); clearAssets(id);assetCollections.delete(id);attachments.delete(id);
    if (!db || fallback) persistLegacyFallback();
    else writeQueue = writeQueue.then(() => request("readwrite", store => store.delete(id))).catch(error => console.warn("BAO/LAB imported-character delete failed:", error));
  };
  const portableRecord = async record => ({
      id: record.id,
      character: clone(record.character || record),
      packageFiles: Object.fromEntries(Object.entries(record.packageFiles || {}).map(([name,data])=>[name,Array.from(data)])),
      assets: await Promise.all(recordAssets(record.assets).map(async asset=>({...asset,blob:undefined,bytes:undefined,base64:await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(asset.blob);})}))),
      cover: recordCover(record) ? await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(recordCover(record));
      }) : null
    });
  engine.exportCustomLibrary = async () => {
    await ready(); await writeQueue;
    const records = db && !fallback ? await request("readonly", store => store.getAll()) : cache.map(character => ({ id: character.id, character, cover: null }));
    return Promise.all(records.map(portableRecord));
  };
  // Explicit single-card transfer must read durable data, not the whole library or a runtime cache.
  engine.exportPrivateCharacter = async id => {
    await ready(); await writeQueue;
    if (!db || fallback) throw new Error('本機角色資料庫不可用，請先保留原始作品。');
    const record = await request('readonly', store => store.get(id));
    return record ? portableRecord(record) : null;
  };
  // Compare only the existing persisted JSON/byte representation; legacy Blob-backed records
  // fail closed for replacement. No async hash operation is performed inside a write transaction.
  const sameStored=(a,b)=>{
    if(a===b)return true;
    if(a instanceof ArrayBuffer&&b instanceof ArrayBuffer){
      const x=new Uint8Array(a),y=new Uint8Array(b);
      return x.length===y.length&&x.every((v,i)=>v===y[i]);
    }
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||a instanceof Blob||b instanceof Blob)return false;
    if(ArrayBuffer.isView(a)&&ArrayBuffer.isView(b))return a.constructor===b.constructor&&a.byteLength===b.byteLength&&
      new Uint8Array(a.buffer,a.byteOffset,a.byteLength).every((v,i)=>v===new Uint8Array(b.buffer,b.byteOffset,b.byteLength)[i]);
    if(Array.isArray(a)!==Array.isArray(b)||Object.getPrototypeOf(a)!==Object.getPrototypeOf(b))return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameStored(a[k],b[k]));
  };
  const guardActiveRole=id=>{
    if(window.App?.activeCharacter?.id===id&&document.getElementById('chat-view')?.classList.contains('active'))
      throw new Error('這張角色正在遊玩，請先離開故事再下載更新。');
  };
  engine.restorePrivateCharacter = async (envelope, publicIds, ensure, expectedFingerprint=null) => {
    const core=window.BAOPrivateCharacterSyncCore;
    if (!core || typeof ensure !== 'function') throw new Error('私人角色還原尚未準備完成。');
    await ready(); await writeQueue; ensure();
    if (!db || fallback) throw new Error('本機角色資料庫不可用，未下載。');
    const record=await core.restore(envelope,{publicIds}); ensure();
    const id=record.id;
    guardActiveRole(id);
    const prior=await request('readonly',store=>store.get(id));ensure();
    if(expectedFingerprint!==null){
      if(!prior)throw new Error('本機角色已變更，未覆寫。');
      const previous=await core.prepare(await portableRecord(prior),{selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds});
      if(previous.fingerprint!==expectedFingerprint)throw new Error('本機角色已有新修改，未覆寫。');
    }else if(prior)throw new Error('本機已有同 ID 角色，未覆寫。');
    const normalized=normalizeWithoutAssets(record.character);
    const verified=await core.prepare({...record,character:normalized},{selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds});
    if (verified.fingerprint!==envelope.fingerprint) throw new Error('角色格式無法完整還原，未寫入。');
    const decode=value=>Uint8Array.from(atob(value.split(',')[1]),c=>c.charCodeAt(0)).buffer;
    const stored={id,character:clone(normalized),cover:null,coverBytes:record.cover?decode(record.cover):null,
      coverType:record.cover?'image/png':'',assets:record.assets.map(({base64,...meta})=>({...meta,blob:null,bytes:decode(base64)})),
      packageFiles:{},updatedAt:new Date().toISOString()};
    ensure();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,'readwrite'), store=tx.objectStore(STORE);
      let failure;
      const count=store.count();
      count.onsuccess=()=>{
        try {
          ensure();guardActiveRole(id);
          if(expectedFingerprint===null){
            if(count.result>=100)throw new Error('本機角色庫已達 100 張上限。');
            if(cache.some(c=>c.id===id))throw new Error('本機已有同 ID 角色，未覆寫。');
            store.add(stored);
          }else{
            const read=store.get(id);
            read.onsuccess=()=>{
              try{
                ensure();guardActiveRole(id);
                if(!sameStored(prior,read.result))throw new Error('本機角色已被其他裝置分頁修改，未覆寫。');
                store.put(stored);
              }catch(error){failure=error;tx.abort();}
            };
          }
        }catch(error){failure=error;tx.abort();}
      };
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(failure||tx.error||new Error('私人角色寫入未完成。'));
      tx.onerror=()=>{};
    });
    const readback=await engine.exportPrivateCharacter(id);
    const check=await core.prepare(readback,{selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds});
    if(check.fingerprint!==envelope.fingerprint)throw new Error('本機已寫入但驗證未通過；請保留原備份並重新整理。');
    covers.delete(id);revoke(id);clearAssets(id);
    cache=[materialize(stored),...cache.filter(c=>c.id!==id)];refreshApp();
    return id;
  };
  engine.importCustomLibrary = async records => {
    if (!Array.isArray(records) || records.length > 100) throw new Error("裝置搬家包的角色資料無效或超過 100 張。 ");
    await ready();
    for (const record of records) {
      const character = engine.normalize(record?.character || {});
      let cover = null;
      if (typeof record?.cover === "string" && /^data:image\/png;base64,/i.test(record.cover)) {
        const binary = atob(record.cover.split(",")[1] || "");
        if (binary.length > 10 * 1024 * 1024) throw new Error(`角色「${character.name}」的封面超過 10 MB。`);
        cover = new Blob([Uint8Array.from(binary, value => value.charCodeAt(0))], { type: "image/png" });
      }
      const assets=(record.assets||[]).map(asset=>{
        if(typeof asset.base64!=='string'||!/^data:image\/(png|jpeg|webp|gif);base64,/.test(asset.base64))throw new Error('搬家包圖片格式無效。');
        const data=Uint8Array.from(atob(asset.base64.split(',')[1]),c=>c.charCodeAt(0));
        if(data.length>10*1024*1024)throw new Error('搬家包單張圖片超過 10 MB。');
        return {...asset,base64:undefined,blob:new Blob([data],{type:asset.mime})};
      });
      const packageFiles=Object.fromEntries(Object.entries(record.packageFiles||{}).map(([name,data])=>[name,new Uint8Array(data)]));
      await saveAsync(character, { cover,assets,packageFiles });
    }
    refreshApp();
    return engine.loadCustom();
  };
  engine.getWorkAssetURL=assetURL;
  engine.getWorkAssets=id => (assetCollections.get(id)||publicAssets(id)).map(x=>({...x}));
  engine.getWorkPackageFiles=id => clone(attachments.get(id)||{});
  engine.exportWorkPackage=async id => {
    await ready();await writeQueue;
    const record=db&&!fallback?await request('readonly',store=>store.get(id)):null;
    if(!record)throw new Error('找不到可匯出的本機作品。');
    const files=Object.assign(Object.create(null),record.packageFiles||{}),assets=record.character.asset_manifest?.assets||[];
    for(const asset of recordAssets(record.assets))files[asset.path]=new Uint8Array(await asset.blob.arrayBuffer());
    return window.BAOWorkPackageCore.build({character:record.character,assets,files,adaptation:record.character.import_metadata?.package_adaptation});
  };
  engine.characterLibraryStatus = () => ({ mode: db && !fallback ? "indexedDB" : "localStorage", count: cache.length });
  engine.flushCustomLibrary = () => writeQueue;

  void ready();
})();

/* Private character sync P7a-1. Pure data preparation; no storage, network or execution. */
(function(root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./work-package-core.js') : root.BAOWorkPackageCore);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BAOPrivateCharacterSyncCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(Work) {
  'use strict';
  const SCHEMA = 'yorubay-private-character', VERSION = 1;
  const FIELDS = new Set(('id name title avatar dialogue reading_background rating category discovery gender audience categories tags description author author_id creator creator_id quote greeting greeting_context opening system_prompt profile lore world world_focus world_modules dynamic_prompts actor_mode character_status gameplay_ui phone_ui story_startup timeline_policy play_info_surface npc_rules author_instructions creator_notes narrative_profile prompt_options supported_modes supported_display ui initial_state import_metadata asset_manifest schema_version source').split(' '));
  const METADATA = new Set(['work_package_regex','package_adaptation']);
  const RECORD = new Set(['id','character','cover','assets','packageFiles']);
  const ASSET = new Set(['id','path','role','name','source_uri','when','mime','base64','blob','bytes']);
  const SECRET = /^(?:apikey|accesstoken|refreshtoken|oauthtoken|oauth|authorization|bearer|clientsecret|password|credentials?|privatekey|sessiontoken|sessioncookie|cookie|secretkey|apitoken|apisecret|token|accountid|chatmessages|chat history|chathistory|storysave|storysnapshot)$/i;
  const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x) &&
    (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
  const fail = code => { throw new Error(code); };
  const encoder = new TextEncoder();
  function keys(value, allowed) {
    if (!object(value) || Object.keys(value).some(k=>!allowed.has(k))) fail('unsupported-fields');
  }
  // Reject unsupported or credential-bearing data rather than silently altering the source.
  // No text inspection can guarantee that arbitrary author prose contains no secrets.
  function canonical(value, depth=0) {
    if (depth>80) fail('depth-limit');
    if (value===null || typeof value==='string' || typeof value==='boolean') return value;
    if (typeof value==='number' && Number.isFinite(value)) return value===0 ? 0 : value;
    if (Array.isArray(value)) return value.map(v=>canonical(v,depth+1));
    if (!object(value)) fail('non-json-data');
    const out=Object.create(null);
    for (const key of Object.keys(value).sort()) {
      if (['__proto__','prototype','constructor'].includes(key)) fail('unsafe-key');
      if (SECRET.test(key.replace(/[-_\s]/g,''))) fail('credential-or-private-runtime-field');
      out[key]=canonical(value[key],depth+1);
    }
    return out;
  }
  const canonicalJSON = v => JSON.stringify(canonical(v));
  function decodeImage(value, mime) {
    if (typeof value!=='string' || value.length>Math.ceil(Work.LIMITS.file/3)*4+64) fail('image-limit');
    const m=/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!m || m[1]!==mime || m[2].length%4) fail('image-format');
    const binary=atob(m[2]);
    if (binary.length>Work.LIMITS.file || btoa(binary)!==m[2]) fail('image-format');
    const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
    if (Work.imageMime(bytes)!==mime) fail('image-mime-mismatch');
    return bytes;
  }
  function validateRecord(record, publicIds) {
    if (!Work) fail('work-package-core-unavailable');
    if (!Array.isArray(publicIds) || publicIds.some(id=>typeof id!=='string')) fail('public-catalog-unverified');
    keys(record,RECORD);
    if (!Work.idOK(record.id) || publicIds.includes(record.id)) fail('character-id-conflict');
    const c=record.character;
    keys(c,FIELDS);
    if (c.id!==record.id || !['custom','local-import'].includes(c.source) ||
        typeof c.name!=='string' || !c.name.trim() ||
        typeof c.greeting!=='string' || !c.greeting.trim() ||
        typeof c.system_prompt!=='string' || !c.system_prompt.trim()) fail('unsupported-character');
    if (c.import_metadata!==null && c.import_metadata!==undefined) keys(c.import_metadata,METADATA);
    const character=canonical(c);
    if (encoder.encode(JSON.stringify(character)).length>Work.LIMITS.json) fail('character-size');
    // Existing work-package importer puts only unused attachments here, including raw source.
    // Their provenance and semantics are unknown; do not strip, inspect as executable, or export.
    if (!object(record.packageFiles) || Object.keys(record.packageFiles).length) fail('unreviewed-package-attachments');
    if (!Array.isArray(record.assets) || record.assets.length>Work.LIMITS.assets) fail('asset-limit');
    const manifest=character.asset_manifest;
    const declared=manifest==null ? [] : manifest.assets;
    if (manifest!=null && (!object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','assets'].includes(k)))) fail('asset-manifest');
    if (!Array.isArray(declared)||declared.length!==record.assets.length) fail('asset-manifest');
    const ids=new Set(),paths=new Set(),assets=[],files=Object.create(null);
    let total=0;
    for (const raw of record.assets) {
      keys(raw,ASSET);
      if (raw.blob!==undefined || raw.bytes!==undefined) fail('nonportable-image');
      const {blob,bytes,base64,...meta}=raw;
      if (!Work.idOK(meta.id)||ids.has(meta.id)||paths.has(meta.path)) fail('duplicate-asset');
      Work.path(meta.path);
      if (['manifest.json','character.json','regex.json'].includes(meta.path)||meta.path.startsWith('worldbooks/')) fail('asset-path-conflict');
      const expected=declared.find(x=>x?.id===meta.id);
      if (!expected || canonicalJSON(expected)!==canonicalJSON(meta)) fail('asset-metadata-mismatch');
      const data=decodeImage(base64,meta.mime);
      total+=data.length;ids.add(meta.id);paths.add(meta.path);files[meta.path]=data;
      assets.push(canonical({...meta,base64}));
    }
    // Reuse the existing work-package manifest and image condition validation.
    if (assets.length) {
      files['character.json']=Work.jsonBytes(character);
      Work.assemble({schema:Work.SCHEMA,version:Work.VERSION,character:'character.json',assets:declared},files);
    }
    // Object URLs cannot be transferred. Check every exact portable asset reference.
    function refs(v) {
      if (typeof v==='string') {
        if (v.startsWith('blob:')) fail('nonportable-object-url');
        if (v.startsWith('yorubay-asset://') && !ids.has(v.slice(16))) fail('missing-asset');
      } else if (Array.isArray(v)) v.forEach(refs);
      else if (object(v)) Object.values(v).forEach(refs);
    }
    refs(character);
    const cover=record.cover;
    if (cover!==null) total+=decodeImage(cover,'image/png').length;
    if (total>Work.LIMITS.total) fail('media-limit');
    return canonical({id:record.id,character,assets,cover,packageFiles:{}});
  }
  async function fingerprint(record, cryptoProvider) {
    if (!cryptoProvider?.subtle) fail('sha256-unavailable');
    const hash=await cryptoProvider.subtle.digest('SHA-256',encoder.encode(canonicalJSON(record)));
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function prepare(record, options={}) {
    // Trusted local caller must verify selection, local provenance and rights.
    // Flags inside an imported card are never evidence of authorization.
    if (options.selected!==true || options.rightsConfirmed!==true || options.localRecordVerified!==true) fail('local-selection-or-rights-unverified');
    const payload=validateRecord(record,options.publicIds);
    return {schema:SCHEMA,version:VERSION,id:payload.id,
      fingerprint:await fingerprint(payload,options.cryptoProvider||globalThis.crypto),record:payload};
  }
  async function restore(envelope, options={}) {
    keys(envelope,new Set(['schema','version','id','fingerprint','record']));
    if (envelope.schema!==SCHEMA || envelope.version!==VERSION || envelope.id!==envelope.record?.id) fail('envelope-version-or-id');
    const record=validateRecord(envelope.record,options.publicIds);
    if (envelope.fingerprint!==await fingerprint(record,options.cryptoProvider||globalThis.crypto)) fail('fingerprint-mismatch');
    return JSON.parse(JSON.stringify(record));
  }
  const validHash = v => typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
  // Values: null = absent; baseline undefined = no verified common ancestor.
  // Result is advice only; callers must recheck durable records, account and remote revision.
  function decide({local,remote,baseline,duplicateRemote=false,publicIdCollision=false}) {
    if (![local,remote].every(v=>v===null||validHash(v)) ||
      !(baseline===undefined||baseline===null||validHash(baseline))) fail('invalid-sync-baseline');
    if (duplicateRemote || publicIdCollision) return 'conflict';
    if (local===remote) return 'unchanged';
    if (baseline===undefined || baseline===null) {
      if (local===null) return 'download-candidate';
      if (remote===null) return 'upload-candidate';
      return 'conflict';
    }
    if (local===baseline) return remote===null?'confirm-remote-deletion':'download-candidate';
    if (remote===baseline) return local===null?'confirm-local-deletion':'upload-candidate';
    return 'conflict';
  }
  return Object.freeze({SCHEMA,VERSION,prepare,restore,decide});
});

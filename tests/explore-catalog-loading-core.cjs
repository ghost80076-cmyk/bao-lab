const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const officialIds = JSON.parse(fs.readFileSync('data/characters.json', 'utf8')).map(card => card.id);
const communityPages = JSON.parse(fs.readFileSync('data/character-catalog/community/manifest.json', 'utf8')).pages;
const communityPageIds = communityPages.map(({ file }) =>
  JSON.parse(fs.readFileSync(file, 'utf8')).map(card => card.id)
);
const initialCatalogCount = new Set([...officialIds, ...communityPageIds.at(-1)]).size;
const completeCatalogCount = new Set([...officialIds, ...communityPageIds.flat()]).size;
function runtime(fail = {}, overrides = {}) {
  const requests = [];
  const context = { console, window:{addEventListener(){}}, fetch:async file => {
    requests.push(file);
    if (fail[file]) { fail[file]--; return {ok:false,status:503}; }
    return {ok:true,json:async()=>structuredClone(overrides[file] ?? JSON.parse(fs.readFileSync(file,'utf8')))};
  }};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('js/app.js','utf8')+';globalThis.app=App',context);
  context.app.renderCharacters=()=>{};
  return {app:context.app,requests};
}
test('initial metadata is partial; complete search shares page requests and never fetches full cards',async()=>{
  const {app,requests}=runtime();
  await app.loadCharacters();
  assert.equal(app.characters.length,initialCatalogCount);
  assert.equal(app.characters.some(x=>x.id==='unread-afterglow-seoul'),false);
  await Promise.all([app.ensureCompleteCharacterCatalog(),app.ensureCompleteCharacterCatalog(),app.loadMoreCharacters()]);
  assert.equal(app.characters.length,completeCatalogCount);
  assert.equal(app.characters.filter(x=>x.id==='unread-afterglow-seoul').length,1);
  assert.equal(app.hasMoreCharacterCatalog(),false);
  assert.equal(requests.filter(x=>x.includes('page-0001')).length,1);
  assert.ok(requests.every(x=>x==='data/characters.json'||x.startsWith('data/character-catalog/')));
  const before=requests.length;
  await app.ensureCompleteCharacterCatalog();
  assert.equal(requests.length,before);
});
for(const file of ['data/character-catalog/community/manifest.json','data/character-catalog/community/page-0002.json','data/character-catalog/community/page-0001.json']){
  test('failure preserves retryable catalog state: '+file,async()=>{
    const {app,requests}=runtime({[file]:1});
    await app.loadCharacters();
    if(file.includes('0001'))await assert.rejects(app.ensureCompleteCharacterCatalog());
    assert.equal(app.hasMoreCharacterCatalog(),true);
    await app.ensureCompleteCharacterCatalog();
    assert.equal(app.characters.length,completeCatalogCount);
    assert.equal(app.hasMoreCharacterCatalog(),false);
    assert.equal(requests.filter(x=>x===file).length,2);
  });
}
test('metadata loading preserves local work identity and on-demand full-card loading',async()=>{
  const {app,requests}=runtime();await app.loadCharacters();
  const local={id:'unread-afterglow-seoul',source:'local-import',name:'local override'};
  app.characters.unshift(local);
  await app.ensureCompleteCharacterCatalog();
  assert.equal(app.characters.find(x=>x.id===local.id),local);
  assert.equal(await app.loadCharacter(local.id),local);
  await app.loadCharacter('night-sky-magic-academy');
  assert.equal(requests.filter(x=>x.startsWith('data/characters/')).length,1);
});

test('official catalog network failure is recoverable without claiming an empty catalog',async()=>{
  const {app}=runtime({'data/characters.json':1});
  await app.loadCharacters();
  assert.ok(app.characterCatalogError);
  assert.equal(app.characterCatalogReady,false);
  await app.loadCharacters();
  assert.equal(app.characterCatalogError,null);
  assert.equal(app.characterCatalogReady,true);
});

test('wrong full-card ID is rejected before catalog or cache mutation, then retry succeeds',async()=>{
  const overrides={};
  const {app,requests}=runtime({},overrides);
  await app.loadCharacters();
  const entry=app.characterManifest.find(item=>item.id==='night-sky-magic-academy');
  assert.ok(entry?.file);
  overrides[entry.file]={meta:{id:'unrelated-card',name:'Wrong work'}};
  await assert.rejects(app.loadCharacter(entry.id), /作品識別不符/);
  assert.equal(app.characterCache.has(entry.id),false);
  assert.equal(app.characters.find(x=>x.id===entry.id).catalog_only,true);
  assert.equal(app.characters.some(x=>x.id==='unrelated-card'),false);
  delete overrides[entry.file];
  const card=await app.loadCharacter(entry.id);
  assert.equal(card.id || card.meta.id,entry.id);
  assert.equal(requests.filter(x=>x===entry.file).length,2);
});

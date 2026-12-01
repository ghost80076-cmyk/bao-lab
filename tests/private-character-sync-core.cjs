'use strict';
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const fs=require('node:fs'),vm=require('node:vm');
const Core=require('../js/private-character-sync-core.js');
const Engine=vm.runInNewContext(fs.readFileSync('js/character.js','utf8')+';CharacterEngine',{structuredClone});
const plain=x=>JSON.parse(JSON.stringify(x));
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6e7sAAAAASUVORK5CYII=';
const asset={id:'cover',path:'assets/cover.png',role:'cover',name:'cover',mime:'image/png',when:[]};
const card=plain(Engine.normalize({id:'private-test',name:'Local author card',source:'custom',greeting:'Hello',system_prompt:'World',
  avatar:'yorubay-asset://cover',asset_manifest:{version:1,assets:[asset]},
  phone_ui:{enabled:true,contacts:[{id:'friend',name:'Friend'}]},
  gameplay_ui:{version:1,panels:[]},
  import_metadata:{work_package_regex:{regex_scripts:[{findRegex:'a',replaceString:'b'}]}},
  initial_state:{worldbookLibrary:{version:1,enabled:['book'],installed:[{schema:'yorubay-worldbook-pack',version:1,meta:{id:'book',name:'Book'},entries:[{id:'entry',mode:'constant',content:'Original lore',enabled:true}]}],pinned:{}}}
}));
const record={id:card.id,character:card,assets:[{...asset,base64:png}],cover:png,packageFiles:{}};
const options={selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:[],cryptoProvider:webcrypto};
const copy=structuredClone;
async function main(){
  const original=copy(record),env=await Core.prepare(record,options);
  assert.deepEqual(await Core.restore(JSON.parse(JSON.stringify(env)),options),original);
  assert.deepEqual(record,original);
  // exportCustomLibrary omits runtime blob/bytes when serialized, but may retain undefined placeholders in memory.
  const liveExport={...record,assets:record.assets.map(x=>({...x,blob:undefined,bytes:undefined}))};
  assert.equal((await Core.prepare(liveExport,options)).fingerprint,env.fingerprint);
  const reordered={...record,character:Object.fromEntries(Object.entries(card).reverse())};
  assert.equal((await Core.prepare(reordered,options)).fingerprint,env.fingerprint);
  const changed=copy(record);changed.character.greeting='New';
  const h=(await Core.prepare(changed,options)).fingerprint;
  assert.notEqual(h,env.fingerprint);
  const tampered=JSON.parse(JSON.stringify(env));tampered.record.character.greeting='Tampered';
  await assert.rejects(Core.restore(tampered,options),/fingerprint/);
  for(const opt of [{selected:false},{rightsConfirmed:false},{localRecordVerified:false},{publicIds:undefined},{publicIds:[card.id]}]){
    await assert.rejects(Core.prepare(record,{...options,...opt}));
  }
  await assert.rejects(Core.restore(env,{...options,publicIds:[card.id]}),/conflict/);
  const badCases=[
    [x=>x.character.source='community',/unsupported-character/],
    [x=>x.character.id='other',/unsupported-character/],
    [x=>x.character.import_metadata.preserved_source={private:'raw'},/unsupported-fields/],
    [x=>x.character.profile={api_key:'never-sync'},/credential/],
    [x=>x.character.profile=JSON.parse('{"__proto__":{"polluted":true}}'),/unsafe-key/],
    [x=>x.packageFiles['source/original.json']=[1,2,3],/attachments/],
    [x=>x.assets[0].base64=png.replace('image/png','image/gif'),/image-format/],
    [x=>x.assets=[],/manifest/],
    [x=>x.character.dialogue={cast:[{avatar:'yorubay-asset://missing'}]},/missing-asset|圖片引用/],
    [x=>x.character.avatar='blob:temporary',/nonportable/],
    [x=>x.assets[0].path='../bad',/路徑/]
  ];
  for(const [mutate,error] of badCases){const x=copy(record);mutate(x);await assert.rejects(Core.prepare(x,options),error);}
  const a=env.fingerprint,b=h,c='c'.repeat(64);
  for(const [input,want] of [
    [{local:a,remote:a},'unchanged'],
    [{local:a,remote:null},'upload-candidate'],
    [{local:null,remote:a},'download-candidate'],
    [{local:a,remote:b},'conflict'],
    [{local:b,remote:a,baseline:a},'upload-candidate'],
    [{local:a,remote:b,baseline:a},'download-candidate'],
    [{local:b,remote:c,baseline:a},'conflict'],
    [{local:null,remote:b,baseline:a},'conflict'],
    [{local:b,remote:null,baseline:a},'conflict'],
    [{local:null,remote:a,baseline:a},'confirm-local-deletion'],
    [{local:a,remote:null,baseline:a},'confirm-remote-deletion'],
    [{local:a,remote:a,duplicateRemote:true},'conflict'],
    [{local:a,remote:a,publicIdCollision:true},'conflict']
  ]) assert.equal(Core.decide(input),want,JSON.stringify(input));
  assert.throws(()=>Core.decide({local:'invalid',remote:null}),/baseline/);
  console.log('Private character sync core: local record round-trip, SHA-256, permissions, media and conservative conflicts passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});

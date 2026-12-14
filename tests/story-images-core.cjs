const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Core = require('../js/story-images-core.js');
const image = {version:1, width:1, height:1, data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6AAAAAElFTkSuQmCC'};
const plain = value => JSON.parse(JSON.stringify(value));
const read = name => fs.readFileSync(require('node:path').join(__dirname,'../js',name),'utf8');
for (const bad of [{...image,data:'https://evil.test/photo'}, {...image,data:'data:image/svg+xml;base64,PHN2Zz4='}, {...image,width:1281}, {...image,data:'data:image/png;base64,'+'A'.repeat(Core.MAX_DATA)}]) assert.throws(() => Core.validate(bad));
assert.throws(() => Core.validateMessages([{role:'assistant',storyImage:image}]));
assert.throws(() => Core.validateMessages(Array.from({length:21},()=>({role:'user',storyImage:image}))));
const cloud = {type:'custom',protocol:'openai',model:'vision-test',baseUrl:'https://selected.test/v1/chat/completions',key:'FAKE-NOT-A-CREDENTIAL'};
assert.equal(Core.capability(cloud),'unknown');
cloud.visionConfirmedRoute = Core.routeKey(cloud);
assert.equal(Core.capability(cloud),'confirmed');
const phoneScope={storyId:'story-1',chapterId:'chapter-1'};
const phoneText='【KakaoTalk｜對 A 發送訊息】晚餐照';
const phoneBinding={...phoneScope,text:phoneText,route:Core.routeKey(cloud)};
Core.assertPhoneDraft(phoneBinding,phoneText,phoneScope,cloud);
for(const [text,scope,config] of [
  ['【KakaoTalk｜對 B 發送訊息】晚餐照',phoneScope,cloud],
  ['【X｜公開發佈】晚餐照',phoneScope,cloud],
  [phoneText,{...phoneScope,chapterId:'other'},cloud],
  [phoneText,{...phoneScope,storyId:'other'},cloud],
  [phoneText,phoneScope,{...cloud,model:'other'}],
  [phoneText,phoneScope,{...cloud,baseUrl:'https://other.test'}]
])assert.throws(()=>Core.assertPhoneDraft(phoneBinding,text,scope,config),/原訊息、章節或 Vision 路徑已改變/);
assert.equal(Core.capability({...cloud,model:'another-model'}),'unknown');
assert.equal(Core.capability({...cloud,baseUrl:'https://other.test'}),'unknown');
for (const config of [{...cloud,type:'bao-credits'},{...cloud,model:'deepseek-chat'},{...cloud,model:'gpt-3.5-turbo'},{...cloud,route:'bao-credits'},{...cloud,protocol:'anthropic'}]) assert.throws(()=>Core.assertCapability(config));
const officialURL = 'https://api.openai.com/v1/chat/completions';
for (const model of ['gpt-4o','gpt-4o-2024-08-06','gpt-4.1','gpt-4.1-mini','gpt-5.1','gpt-5.2']) {
  assert.equal(Core.capability({model,baseUrl:officialURL}), 'supported', model);
}
for (const model of ['gpt-5','gpt-5-mini-2025-08-07','gpt-5-nano','gpt-5-pro','o3','o3-pro','o3-mini',
  'o3-deep-research-2025-06-26','gpt-4o-2024-05-13','gpt-4.1-nano','gpt-4.1-nano-2025-04-14']) {
  const cfg = {model,baseUrl:officialURL};
  cfg.visionConfirmedRoute = Core.routeKey(cfg);
  assert.equal(Core.capability(Object.freeze(cfg)), 'unsupported', model);
  assert.throws(() => Core.assertCapability(cfg));
}
const customVision = {model:'gpt-5',baseUrl:'https://example.invalid/v1/chat/completions'};
assert.equal(Core.capability(customVision),'unknown');
assert.equal(Core.capability({...customVision,visionConfirmedRoute:Core.routeKey(customVision)}),'confirmed');
// Reject oversized encoded dimensions before any browser pixel allocation.
const png = Buffer.from(image.data.split(',')[1], 'base64');
assert.deepEqual(Core.dimensions(png.buffer.slice(png.byteOffset, png.byteOffset+png.length),'image/png'),{width:1,height:1});
const bomb=Buffer.from(png);bomb.writeUInt32BE(50000,16);bomb.writeUInt32BE(50000,20);
assert.throws(()=>Core.validate({...image,data:'data:image/png;base64,'+bomb.toString('base64')}),/內容或尺寸/);
assert.throws(()=>Core.validate({...image,width:2}),/內容或尺寸/);
const mutable={...image};Core.validate(mutable);mutable.width=2;
assert.throws(()=>Core.validate(mutable),/內容或尺寸/,'validation cache must not trust mutated metadata');
assert.throws(()=>Core.dimensions(bomb.buffer.slice(bomb.byteOffset,bomb.byteOffset+bomb.length),'image/png'),/3,200/);
assert.throws(()=>Core.dimensions(new ArrayBuffer(0),'image/jpeg'),/無法解碼/);
const messages = [{role:'system',content:'Existing world and player agency rules'},{role:'user',content:'Only A can see this room.'}];
const original = JSON.stringify(messages);
const calls = [], inspected = [];
const c = {console,URL,atob,AbortController,TextDecoder,TextEncoder,setTimeout,clearTimeout,
  document:{getElementById:()=>null,querySelector:()=>null},
  GameState:{current:{}},App:{config:{api:cloud},wrapRenderChatShell(){}},Chat:{messages:[]},
  BAOStoryLibrary:{refs:()=>({...phoneScope})},
  fetch:async (url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    return {ok:true,status:200,text:async()=>JSON.stringify(String(url).includes(':generateContent')
      ? {candidates:[{content:{parts:[{text:'A notices the door.'}]}}]}
      : {choices:[{message:{content:'A notices the door.'}}]})};
  }
};
c.window=c;vm.createContext(c);
for (const file of ['story-images-core.js','api.js','story-images.js','lm-studio-core.js']) vm.runInContext(read(file)+(file==='api.js'?'\nwindow.API=API;':''),c);
c.API.wrapSend('context-inspector:request',async(next,config,payload)=>{inspected.push(JSON.stringify(payload));return next(config,payload)});
c.API.wrapSend('lm-studio:local-transport',(next,config,payload)=>config.type==='lmstudio'?c.BAOLMStudioCore.send(config,payload,c.API,c.fetch):next(config,payload));
(async()=>{
  const phone=c.BAOStoryImages;
  let destinationValid=true,delivered=0;
  const makePhone=()=>phone.stagePhoneImage(image,{text:phoneText,valid:()=>destinationValid,delivered:()=>delivered++});
  const ticket=makePhone();
  assert.equal(phone.hasDraft(),false,'a Phone photo must not enter the story composer');
  const reviewed=phone.preparePhone(ticket,phoneText);
  assert.deepEqual(plain(reviewed),image);
  assert.throws(()=>phone.preparePhone(ticket,phoneText),/重複送出/);
  await c.API.send(phone.bindRequest(cloud,reviewed,ticket),messages);
  assert.equal(calls.at(-1).body.messages.at(-1).content[1].image_url.url,image.data);
  assert.throws(()=>phone.bindRequest(cloud,reviewed,ticket),/無法確認手機照片/,'a consumed ticket cannot dispatch twice');
  phone.finishPhone(ticket);phone.finishPhone(ticket);
  assert.equal(delivered,1,'a confirmed reply clears only its submitted preview once');
  assert.throws(()=>phone.preparePhone(ticket,phoneText),/原故事已改變/);
  assert.throws(()=>phone.preparePhone({},phoneText),/原故事已改變/);
  assert.throws(()=>phone.preparePhone(makePhone(),'【X｜公開發佈】照片'),/原訊息/);
  const beforeInvalid=calls.length;
  const ownerChanged=makePhone(),priorOwner=c.GameState.current;
  c.GameState.current={};
  assert.throws(()=>phone.preparePhone(ownerChanged,phoneText),/原故事已改變/);
  c.GameState.current=priorOwner;
  const routeChanged=makePhone(),prepared=phone.preparePhone(routeChanged,phoneText);
  assert.throws(()=>phone.bindRequest({...cloud,baseUrl:'https://other.test'},prepared,routeChanged),/Vision 路徑已改變/);
  const chapterChanged=makePhone();phone.preparePhone(chapterChanged,phoneText);
  c.BAOStoryLibrary.refs=()=>({...phoneScope,chapterId:'other'});
  assert.throws(()=>phone.bindRequest(cloud,reviewed,chapterChanged),/章節/);
  c.BAOStoryLibrary.refs=()=>({...phoneScope});
  const recipientChanged=makePhone();phone.preparePhone(recipientChanged,phoneText);destinationValid=false;
  assert.throws(()=>phone.bindRequest(cloud,reviewed,recipientChanged),/原收件範圍/);
  destinationValid=true;
  assert.equal(calls.length,beforeInvalid,'invalid Phone bindings never reach a provider');
  const bind = config => c.BAOStoryImages.bindRequest(config,image);
  for (const type of ['custom','openrouter','lmstudio']) {
    const config = {...cloud,type,baseUrl:type==='lmstudio'?'http://localhost:1234/v1':cloud.baseUrl};
    config.visionConfirmedRoute=Core.routeKey(config);
    await c.API.send(bind(config),messages);
    assert.equal(calls.at(-1).body.messages.at(-1).content[1].image_url.url,image.data);
    assert.match(calls.at(-1).body.messages[0].content,/只讓實際可接觸圖片的角色知情/);
  }
  const gemini = {type:'gemini',protocol:'gemini',model:'gemini-3.1-pro-preview',baseUrl:'https://generativelanguage.googleapis.com/v1beta/models',key:'FAKE'};
  await c.API.send(bind(gemini),messages);
  assert.deepEqual(calls.at(-1).body.contents.at(-1).parts[1],{inlineData:{mimeType:'image/png',data:image.data.split(',')[1]}});
  assert(inspected.every(text=>!text.includes('base64')&&!text.includes('inlineData')), 'diagnostics and text transforms must never receive image bytes');
  await c.API.send(cloud,messages);
  assert.deepEqual(calls.at(-1).body.messages,messages,'subsequent text requests remain byte-for-byte unchanged');
  await c.API.send({...cloud,__memoryTask:true},messages);
  assert.deepEqual(calls.at(-1).body.messages,messages);
  const count=calls.length;
  await assert.rejects(c.API.send({...bind(cloud),__stateTask:true},messages),/路由已變更/);
  await assert.rejects(c.API.send({...bind(cloud),baseUrl:'https://other.test'},messages),/路由已變更/);
  assert.equal(calls.length,count);
  assert.equal(JSON.stringify(messages),original);
  // An error echoing the entire request must never reach UI/logging consumers.
  c.fetch=async()=>({ok:false,status:400,text:async()=>JSON.stringify({error:{message:image.data}})});
  await assert.rejects(c.API.send(bind(cloud),messages),error=>!error.message.includes('base64')&&/圖片請求失敗/.test(error.message));
  console.log('Story images: bounds, capability binding, real OpenAI/Gemini/local serializers, text/helper isolation, nonmutation and safe errors passed');
})().catch(error=>{console.error(error);process.exitCode=1});

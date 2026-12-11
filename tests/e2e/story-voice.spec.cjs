const {test,expect}=require('@playwright/test');
if(process.env.STORY_VOICE_BASE_URL)test.use({baseURL:process.env.STORY_VOICE_BASE_URL});
async function setup(page,width,solo=false){
 await page.setViewportSize({width,height:900});
 await page.addInitScript(()=>{
  window.__voiceCalls=[];window.__recognitions=0;
  const voices=[{voiceURI:'zh',name:'Local Chinese',lang:'zh-TW',localService:true},{voiceURI:'ja',name:'Japanese fixture',lang:'ja-JP',localService:true},{voiceURI:'ko',name:'Korean fixture',lang:'ko-KR',localService:true},{voiceURI:'remote',name:'Remote fixture',lang:'ja-JP',localService:false}];
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>voices,speak:u=>{window.__voiceCalls.push({text:u.text,lang:u.lang,rate:u.rate,voice:u.voice.voiceURI});window.__lastUtterance=u;},cancel(){},addEventListener(){},removeEventListener(){}}});
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class{start(){window.__recognitions++;setTimeout(()=>{this.onresult?.({results:[{isFinal:true,0:{transcript:'今天好累'}}]});this.onend?.();},20);}stop(){this.onend?.();}abort(){}}});
 });
 await page.goto('/');
 await page.waitForFunction(()=>window.BAOExtensionLoadHealth?.snapshot().story==='ready'&&BAOExtensionLoadHealth.snapshot().world==='ready'&&window.BAOStoryVoice&&Storage.status().ready);
 await page.evaluate(solo=>{
  App.activeCharacter=CharacterEngine.normalize({id:'voice-test',name:'角色',system_prompt:'fixture',greeting:'start',initial_state:{npcs:solo?[]:[{id:'a',name:'A'},{id:'b',name:'B'}]}});
  App.config={narrativeMode:'world',displayMode:'text',persona:{name:'旅人'},api:{type:'custom',protocol:'openai',model:'fixture',key:'TEXT-PRIVATE',baseUrl:'https://text.example.invalid/v1/chat/completions'},memory:{mode:'rounds',maxRounds:20,maxContext:32000},cost:{enabled:false}};
  Chat.reset();GameState.create(App.activeCharacter,App.config);BAOStoryLibrary.beginStory('語音測試');
  Chat.add('assistant',solo?'她心想：「快關店了。」她把菜單推近。「要一起點嗎？」「我想吃麵。」':'他走到窗邊。「晚安。」');App.showView('chat');App.renderChatShell(false);App.saveStory(false);
 },solo);
 await page.evaluate(()=>BAOStorageWriteGuard.whenIdle());
 await page.waitForFunction(()=>window.BAOChatToolNavigation&&window.BAOMobileReadingLayout);
}
async function openVoice(page,width){
 await expect(page.locator('#chat-view .composer [data-bao-voice-tools]')).toHaveCount(0);
 if(width<821){
   await page.locator('#bao-mobile-composer-tools').click();
 }else{
   await page.evaluate(()=>BAOChatToolNavigation.openDrawer());
 }
 const drawer=page.locator('#bao-chat-tool-drawer');
 await expect(drawer).toBeVisible();
 await drawer.getByRole('searchbox',{name:'搜尋故事工具'}).fill('語音工具');
 await drawer.getByRole('button',{name:'語音工具',exact:true}).click();
 await expect(drawer).toHaveCount(0);
}
for(const width of [390,1440])test('optional browser speech at '+width+'px',async({page})=>{
 await setup(page,width);
 const before=await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current),api:JSON.stringify(App.config.api)}));
 await page.locator('#user-input').fill('原有文字');
 await openVoice(page,width);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await expect(d).toBeVisible();
 await d.getByRole('button',{name:'開始語音辨識'}).click();
 expect(await page.evaluate(()=>window.__recognitions)).toBe(0);
 await d.getByLabel('我同意使用瀏覽器語音辨識服務').check();
 await d.getByRole('button',{name:'開始語音辨識'}).click();
 await expect(d.getByLabel('辨識文字預覽（可修改）')).toHaveValue('今天好累');
 await d.getByRole('button',{name:'將文字填入故事輸入框'}).click();
 await expect(page.locator('#user-input')).toHaveValue('原有文字\n今天好累');
 await openVoice(page,width);
 await d.getByLabel('配音角色').selectOption('a');
 await d.getByLabel('配音語言').selectOption('ja-JP');
 await d.getByLabel('選擇故事回覆').selectOption('0');
 await expect(d.getByLabel('實際配音台詞（可編輯／貼上翻譯）')).toHaveValue('');
 await d.getByRole('button',{name:'播放確認的台詞'}).click();expect(await page.evaluate(()=>window.__voiceCalls.length)).toBe(0);
 await d.getByLabel('可能的台詞（須手動確認）').selectOption('0');
 await d.getByLabel('實際配音台詞（可編輯／貼上翻譯）').fill('おやすみ。');
 await d.getByLabel('裝置聲線').selectOption('ja');
 await d.getByRole('button',{name:'保存角色聲線設定'}).click();
 await d.getByRole('button',{name:'播放確認的台詞'}).click();
 expect(await page.evaluate(()=>window.__voiceCalls)).toEqual([{text:'おやすみ。',lang:'ja-JP',rate:1,voice:'ja'}]);
 await d.getByLabel('配音角色').selectOption('b');await expect(d.getByLabel('配音語言')).toHaveValue('zh-TW');
 await d.getByLabel('配音角色').selectOption('a');await expect(d.getByLabel('裝置聲線')).toHaveValue('ja');
 await d.getByLabel('裝置聲線').selectOption('remote');
 await d.getByRole('button',{name:'播放確認的台詞'}).click();expect(await page.evaluate(()=>window.__voiceCalls.length)).toBe(1);
 await d.getByLabel('我同意此聲線可能將台詞傳給裝置／瀏覽器語音服務').check();
 await d.getByRole('button',{name:'播放確認的台詞'}).click();expect(await page.evaluate(()=>window.__voiceCalls.length)).toBe(2);
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 expect(await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current),api:JSON.stringify(App.config.api)}))).toEqual(before);
 expect(await page.evaluate(()=>localStorage.getItem('yorubay-device-voice-v1'))).not.toContain('TEXT-PRIVATE');
});

test('voice pack preview requires explicit role and save, rejects unknown fields',async({page})=>{
 await setup(page,390);await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByLabel('配音角色').selectOption('a');
 await d.getByText('聲線設定包（匯入／匯出）',{exact:true}).click();
 const pack={schema:'yorubay.voice-profile',version:1,engine:'web-speech',profile:{language:'ko-KR',voiceURI:'ko',rate:.9,pitch:1.15,volume:.7}};
 const load=async value=>d.getByLabel('選擇聲線設定包 JSON').setInputFiles({name:'voice.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
 await load({...pack,url:'https://example.invalid'});
 await expect(d.locator('p[role="status"]')).toContainText('不支援');
 await expect(d.getByLabel('配音語言')).toHaveValue('zh-TW');
 await load(pack);
 await expect(d.locator('p[role="status"]')).toContainText('尚未保存');
 await expect(d.getByLabel('配音語言')).toHaveValue('ko-KR');
 await expect(d.getByLabel('裝置聲線')).toHaveValue('ko');
 expect(await page.evaluate(()=>localStorage.getItem('yorubay-device-voice-v1'))).toBeNull();
 expect(await page.evaluate(()=>window.__voiceCalls.length)).toBe(0);
 await d.getByRole('button',{name:'保存角色聲線設定'}).click();
 await d.getByLabel('配音角色').selectOption('b');
 await expect(d.getByLabel('配音語言')).toHaveValue('zh-TW');
 await d.getByLabel('配音角色').selectOption('a');
 await expect(d.getByLabel('配音語言')).toHaveValue('ko-KR');
 const download=page.waitForEvent('download');
 await d.getByRole('button',{name:'匯出目前聲線設定包'}).click();
 expect((await download).suggestedFilename()).toBe('yorubay-voice-profile.json');
});

test('automatic dialogue reads the current single-card reply and subsequent committed turns',async({page})=>{
 await setup(page,390,true);
 await page.route('https://text.example.invalid/**',route=>route.fulfill({
   json:{choices:[{message:{content:'她看見門上寫著「休息中」。她開口問：「改吃火鍋？」'},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:10}},
   headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}
 }));
 const spoken=()=>page.evaluate(()=>window.__voiceCalls.map(u=>u.text));
 await openVoice(page,390);
 const dialog=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 expect(await spoken()).toEqual([]);
 await dialog.getByLabel('自動朗讀角色台詞').check();
 await expect.poll(spoken).toEqual(['要一起點嗎？']);
 await dialog.getByRole('button',{name:'關閉',exact:true}).click();
 await page.evaluate(()=>window.__lastUtterance.onend());
 await expect.poll(spoken).toEqual(['要一起點嗎？','我想吃麵。']);
 await page.evaluate(()=>window.__lastUtterance.onend());
 await page.locator('#user-input').fill('「我來看看。」');
 await page.locator('[data-send-message]').click();
 await expect.poll(spoken,{timeout:20000}).toEqual(['要一起點嗎？','我想吃麵。','改吃火鍋？']);
 await page.evaluate(()=>App.renderChatShell(false));
 expect(await spoken()).toHaveLength(3);
 await openVoice(page,390);
 await dialog.getByLabel('自動朗讀角色台詞').uncheck();
 expect(await page.evaluate(()=>window.__lastUtterance.onend)).toBeNull();
});

test('automatic dialogue respects named voices and rejects a stale reply queue',async({page})=>{
 await setup(page,1440);
 await page.evaluate(()=>{
   const core=BAOStoryVoiceCore;
   const profiles={};
   for(const [id,uri,lang] of [['a','ja','ja-JP'],['b','ko','ko-KR']]){
     profiles[core.profileKey(App.activeCharacter.id,id)]=core.profile({language:lang,voiceURI:uri});
   }
   localStorage.setItem('yorubay-device-voice-v1',JSON.stringify(profiles));
   Chat.add('assistant','A：「晚安。」\n「路人插話。」\nB：「明天見。」「再見。」');App.renderChatShell(false);
 });
 await openVoice(page,1440);
 await page.getByLabel('自動朗讀角色台詞').check();
 await page.evaluate(()=>window.__lastUtterance.onend());
 expect(await page.evaluate(()=>window.__voiceCalls.map(u=>[u.voice,u.text]))).toEqual([['ja','晚安。'],['ko','明天見。']]);
 await page.evaluate(()=>{Chat.messages.at(-1).content='B：「新版本。」';window.__lastUtterance.onend();});
 expect(await page.evaluate(()=>window.__voiceCalls)).toHaveLength(2);
});

for(const personal of [false,true])test('custom STT is opt-in, cancel-safe and only fills editable draft'+(personal?' (personal key)':''),async({page,browserName})=>{
 await page.addInitScript(()=>{
   window.__sttMic=0;window.__sttStopped=0;window.__sttPayloads=[];
   const nativeFetch=window.fetch.bind(window);
   window.fetch=async(input,init)=>{
     if(input==='https://stt.example.invalid/v1/audio/transcriptions'){
       const file=init.body.get('file');
       window.__sttPayloads.push({bytes:await file.text(),size:file.size,type:file.type,name:file.name,model:init.body.get('model'),language:init.body.get('language'),fields:[...init.body.keys()]});
     }
     return nativeFetch(input,init);
   };
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.__sttMic++;return {getTracks:()=>[{stop:()=>window.__sttStopped++}]};}}});
   Object.defineProperty(window,'MediaRecorder',{configurable:true,value:class{
     static isTypeSupported(t){return t.startsWith('audio/webm');}
     constructor(){this.mimeType='audio/webm';this.state='inactive';}
     start(){this.state='recording';}
     stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['audio-fixture'],{type:'audio/webm'})});this.onstop?.();}
   }});
 });
 let requests=0,failNext=false;
 await page.route('https://stt.example.invalid/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization'}});
   requests++;expect(route.request().headers().authorization).toBe('Bearer STT-PRIVATE');
   // WebKit's intercepted postData omits binary multipart file bytes; check
   // actual FormData Blob content inside the browser for every engine below.
   expect(route.request().postData()).toContain('filename="speech.webm"');
   if(browserName!=='webkit')expect(route.request().postData()).toContain('audio-fixture');
   expect(route.request().postData()).not.toContain('TEXT-PRIVATE');
   expect(route.request().postData()).toContain('player-model');
   if(failNext)return route.fulfill({status:503,body:'PRIVATE-SERVICE-ERROR',headers:{'access-control-allow-origin':'*'}});
   await route.fulfill({json:{text:'繁體中文測試'},headers:{'access-control-allow-origin':'*'}});
 });
 await setup(page,390);
 if(personal){
   await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOStoryVoice.openPersonalSTT);
   await page.evaluate(()=>App.showView('me'));
   await page.locator('#me-view [data-bao-player-action="services"]').click();
   await page.locator('[data-bao-personal-stt]').click();
   const settings=page.locator('#bao-personal-stt');
   await settings.getByLabel('STT 接口網址').fill('https://stt.example.invalid/v1/audio/transcriptions');
   await settings.getByLabel('STT 模型 ID').fill('player-model');
   await settings.getByLabel('STT API Key（選填）').fill('STT-PRIVATE');
   await settings.getByRole('button',{name:'保存 STT 接口設定'}).click();
   await expect(settings).toHaveCount(0);
   expect(requests).toBe(0);expect(await page.evaluate(()=>window.__sttMic)).toBe(0);
   await page.evaluate(()=>{App.showView('chat');App.renderChatShell(false)});
 }
 await page.locator('#user-input').fill('原稿');
 await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await expect(d.getByLabel('語音辨識來源')).toHaveValue('device');
 await d.getByLabel('語音辨識來源').selectOption('custom');
 if(personal){
   await expect(d.getByLabel('STT 接口網址')).toHaveValue('https://stt.example.invalid/v1/audio/transcriptions');
   await expect(d.getByLabel('STT 模型 ID')).toHaveValue('player-model');
   const borrow=d.getByLabel('使用本頁 STT 金鑰');
   await expect(borrow).toBeChecked();await expect(d.getByLabel('STT API Key（選填）')).toHaveValue('');
   await d.getByLabel('STT 模型 ID').fill('other-model');
   await expect(borrow).not.toBeChecked();await expect(borrow).toBeHidden();
   await d.getByLabel('STT 模型 ID').fill('player-model');await borrow.check();
 }else{
   await d.getByLabel('STT 接口網址').fill('https://stt.example.invalid/v1/audio/transcriptions');
   await d.getByLabel('STT 模型 ID').fill('player-model');
   await d.getByLabel('STT API Key（選填）').fill('STT-PRIVATE');
 }
 await d.getByRole('button',{name:'開始語音辨識'}).click();
 expect(await page.evaluate(()=>window.__sttMic)).toBe(0);expect(requests).toBe(0);
 const consent=d.getByLabel('我同意將本次錄音傳至上述接口，可能由該服務收費');
 await consent.check();await d.getByRole('button',{name:'開始語音辨識'}).click();
 await expect(d.locator('p[role="status"]')).toContainText('錄音中');
 await d.getByRole('button',{name:'取消本次錄音／辨識'}).click();
 expect(requests).toBe(0);expect(await page.evaluate(()=>window.__sttStopped)).toBeGreaterThan(0);
 await consent.check();await d.getByRole('button',{name:'開始語音辨識'}).click();
 await expect(d.locator('p[role="status"]')).toContainText('錄音中');
 await d.getByRole('button',{name:'停止辨識',exact:true}).click();
 await expect(d.getByLabel('辨識文字預覽（可修改）')).toHaveValue('繁體中文測試');
 expect(requests).toBe(1);
 await d.getByLabel('辨識文字預覽（可修改）').fill('修改後');
 failNext=true;
 await consent.check();await d.getByRole('button',{name:'開始語音辨識'}).click();
 await expect(d.locator('p[role="status"]')).toContainText('錄音中');
 await d.getByRole('button',{name:'停止辨識',exact:true}).click();
 await expect(d.locator('p[role="status"]')).toContainText('STT 辨識失敗');
 await expect(d.locator('p[role="status"]')).not.toContainText('PRIVATE-SERVICE-ERROR');
 await expect(d.getByLabel('辨識文字預覽（可修改）')).toHaveValue('修改後');
 expect(requests).toBe(2);
 expect(await page.evaluate(()=>window.__sttPayloads)).toEqual(Array.from({length:2},()=>({bytes:'audio-fixture',size:13,type:'audio/webm',name:'speech.webm',model:'player-model',language:'zh',fields:['file','model','language']})));
 expect(await page.evaluate(()=>window.__recognitions)).toBe(0);
 await expect(page.locator('#user-input')).toHaveValue('原稿');
 await d.getByRole('button',{name:'將文字填入故事輸入框'}).click();
 await expect(page.locator('#user-input')).toHaveValue('原稿\n修改後');
 expect(await page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(0);
 expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('STT-PRIVATE');
 await openVoice(page,390);await expect(d.getByLabel('語音辨識來源')).toHaveValue('device');
});

for(const personal of [false,true])test('custom TTS only sends confirmed line and keeps role voice choices temporary'+(personal?' (personal service)':''),async({page})=>{
 await setup(page,390);
 // One short valid PCM WAV fixture; no provider or actual paid call.
 const wav=Buffer.alloc(44+1600);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);
 let requests=0,failNext=false;
 await page.route('https://tts.example.invalid/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   requests++;expect(route.request().headers().authorization).toBe('Bearer TTS-PRIVATE');
   expect(route.request().postDataJSON()).toEqual({model:'player-tts',voice:'voice-a',input:'晚安。',speed:1,response_format:'mp3'});
   if(failNext)return route.fulfill({status:503,headers,body:'PRIVATE-SERVICE-ERROR'});
   await route.fulfill({headers:{...headers,'content-type':'audio/wav'},body:wav});
 });
 if(personal){
   await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOStoryVoice.openPersonalTTS);
   await page.evaluate(()=>App.showView('me'));
   await page.locator('#me-view [data-bao-player-action="services"]').click();
   await page.locator('[data-bao-personal-tts]').click();
   const settings=page.locator('#bao-personal-tts');
   await settings.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');
   await settings.getByLabel('TTS 模型 ID').fill('player-tts');
   await settings.getByLabel('TTS API Key（選填）').fill('TTS-PRIVATE');
   await settings.getByRole('button',{name:'保存 TTS 接口設定'}).click();
   await expect(settings).toHaveCount(0);expect(requests).toBe(0);
   await page.evaluate(()=>{App.showView('chat');App.renderChatShell(false)});
 }
 await openVoice(page,390);const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await expect(d.getByLabel('配音來源')).toHaveValue('device');
 await d.getByLabel('配音來源').selectOption('custom');
 await expect(d.getByLabel('自動朗讀角色台詞')).toBeDisabled();
 await d.getByLabel('配音角色').selectOption('a');
 if(personal){
   const use=d.getByRole('button',{name:'使用我的 TTS 連線'});
   await expect(use).toHaveAttribute('aria-pressed','true');
   await expect(d.getByLabel('TTS API Key（選填）')).toHaveValue('');
   await d.getByLabel('TTS 模型 ID').fill('other-model');await expect(use).toHaveAttribute('aria-pressed','false');
   await use.click();await expect(use).toHaveAttribute('aria-pressed','true');
   await expect(d.getByLabel('TTS 接口網址')).toHaveValue('https://tts.example.invalid/v1/audio/speech');
   await expect(d.getByLabel('TTS 模型 ID')).toHaveValue('player-tts');
 }else{
   await d.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');
   await d.getByLabel('TTS 模型 ID').fill('player-tts');
   await d.getByLabel('TTS API Key（選填）').fill('TTS-PRIVATE');
 }
 await d.getByLabel('TTS 聲線 ID').fill('voice-a');
 await d.getByLabel('配音角色').selectOption('b');
 await expect(d.getByLabel('TTS 聲線 ID')).toHaveValue('');
 await d.getByLabel('TTS 聲線 ID').fill('voice-b');
 await d.getByLabel('配音角色').selectOption('a');
 await expect(d.getByLabel('TTS 聲線 ID')).toHaveValue('voice-a');
 await d.getByLabel('實際配音台詞（可編輯／貼上翻譯）').fill('晚安。');
 const generate=d.getByRole('button',{name:'生成確認的台詞'}),consent=d.getByLabel('我同意將本次確認的台詞傳至指定 TTS 接口，可能收費');
 await generate.click();expect(requests).toBe(0);
 await consent.check();await generate.click();
 await expect(d.locator('p[role="status"]')).toContainText('語音已生成');
 const audio=d.locator('audio[aria-label="生成的角色語音"]');
 await expect(audio).toBeVisible();await expect(audio).toHaveAttribute('src',/^blob:/);
 expect(requests).toBe(1);
 await d.getByRole('button',{name:'停止播放',exact:true}).click();
 await expect(audio).toBeHidden();await expect(audio).not.toHaveAttribute('src',/./);
 failNext=true;await consent.check();await generate.click();
 await expect(d.locator('p[role="status"]')).toContainText('TTS 生成失敗');
 await expect(d.locator('p[role="status"]')).not.toContainText('PRIVATE-SERVICE-ERROR');
 expect(requests).toBe(2);
 expect(await page.evaluate(()=>window.__voiceCalls.length)).toBe(0);
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('TTS-PRIVATE');
 await openVoice(page,390);
 await expect(d.getByLabel('配音來源')).toHaveValue('device');
 await expect(d.getByLabel('自動朗讀角色台詞')).toBeEnabled();
});

test('custom automatic TTS grants only future dialogue to mapped roles and can be revoked',async({page})=>{
 await page.addInitScript(()=>{
   window.__autoAudio=[];
   window.Audio=class{
     constructor(src){this.src=src;}
     play(){window.__autoAudio.push(this);return Promise.resolve();}
     pause(){}
     removeAttribute(name){if(name==='src')this.src='';}
     load(){}
   };
 });
 await setup(page,390);
 const calls=[];
 const wav=Buffer.alloc(44+1600);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);
 await page.route('https://tts.example.invalid/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   expect(route.request().headers().authorization).toBe('Bearer AUTO-TTS-PRIVATE');
   calls.push(route.request().postDataJSON());
   await route.fulfill({headers:{...headers,'content-type':'audio/wav'},body:wav});
 });
 await page.route('https://text.example.invalid/**',route=>route.fulfill({json:{choices:[{message:{content:'A：「晚安。」\nB：「明天見。」\n路人：「借過。」\nA心想：「秘密。」'},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:10}},headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}}));
 await openVoice(page,390);const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByLabel('配音來源').selectOption('custom');
 await d.getByLabel('配音角色').selectOption('a');
 await d.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');
 await d.getByLabel('TTS 模型 ID').fill('player-tts');
 await d.getByLabel('TTS 聲線 ID').fill('voice-a');
 await d.getByLabel('TTS API Key（選填）').fill('AUTO-TTS-PRIVATE');
 await d.getByLabel('配音角色').selectOption('b');
 await d.getByLabel('TTS 聲線 ID').fill('voice-b');
 const enable=d.getByRole('button',{name:'啟用本章節自訂自動配音'});
 await enable.click();await expect(d.locator('p[role="status"]')).toContainText('請先確認');
 expect(calls).toHaveLength(0);
 await d.getByLabel('我同意本章節後續角色台詞自動傳至指定 TTS 接口，可能收費').check();
 await enable.click();await expect(d.locator('p[role="status"]')).toContainText('尚未送出請求');
 expect(calls).toHaveLength(0);
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 await page.locator('#user-input').fill('晚安');
 await page.locator('[data-send-message]').click();
 await expect.poll(()=>calls.length,{timeout:20000}).toBe(1);
 expect(calls[0]).toEqual({model:'player-tts',voice:'voice-a',input:'晚安。',speed:1,response_format:'mp3'});
 await expect.poll(()=>page.evaluate(()=>window.__autoAudio.length)).toBe(1);
 await page.evaluate(()=>window.__autoAudio[0].onended());
 await expect.poll(()=>calls.length).toBe(2);
 expect(calls[1]).toEqual({model:'player-tts',voice:'voice-b',input:'明天見。',speed:1,response_format:'mp3'});
 await expect.poll(()=>page.evaluate(()=>window.__autoAudio.length)).toBe(2);
 await page.evaluate(()=>window.__autoAudio[1].onended());
 await page.evaluate(()=>App.renderChatShell(false));
 expect(calls).toHaveLength(2);
 await openVoice(page,390);
 await d.getByRole('button',{name:'停止所有自動配音'}).click();
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 await page.locator('#user-input').fill('再見');
 await page.locator('[data-send-message]').click();
 await expect.poll(()=>page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(2);
 await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);
 expect(calls).toHaveLength(2);
 expect(await page.evaluate(()=>window.__voiceCalls.length)).toBe(0);
 expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('AUTO-TTS-PRIVATE');
});

test('local audio recording and file preview remain separate from STT and the story',async({page})=>{
 const wav=Buffer.alloc(44+1600);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);
 await page.addInitScript(bytes=>{
   window.__localMic=0;window.__localStopped=0;
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.__localMic++;return {getTracks:()=>[{stop:()=>window.__localStopped++}]};}}});
   Object.defineProperty(window,'MediaRecorder',{configurable:true,value:class{
     static isTypeSupported(){return false;}
     constructor(){this.mimeType='audio/wav';this.state='inactive';}
     start(){this.state='recording';}
     stop(){this.state='inactive';this.ondataavailable?.({data:new Blob([new Uint8Array(bytes)],{type:'audio/wav'})});this.onstop?.();}
   }});
 },Array.from(wav));
 let external=0;
 await page.route(/https:\/\/(?:text|stt|tts)\.example\.invalid\//,route=>{external++;return route.abort();});
 await setup(page,390);
 const before=await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current)}));
 await page.locator('#user-input').fill('原草稿');
 await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 const details=d.locator('details').filter({hasText:'玩家錄音／音檔預覽（本機）'});
 await details.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
 const start=details.getByRole('button',{name:'開始本機錄音'}),stop=details.getByRole('button',{name:'停止本機錄音'}),discard=details.getByRole('button',{name:'捨棄本機音檔／取消錄音'});
 const audio=details.locator('audio[aria-label="本機音檔預覽"]'),file=details.getByLabel('選擇本機音檔');
 expect(await page.evaluate(()=>window.__localMic)).toBe(0);
 await start.click();await expect(details.getByText('本機錄音中；停止後可預覽，不會傳送。')).toBeVisible();
 await discard.click();await expect(audio).toBeHidden();
 expect(await page.evaluate(()=>window.__localStopped)).toBe(1);
 await start.click();await expect(stop).toBeEnabled();await stop.click();
 await expect(audio).toBeVisible();await expect(audio).toHaveAttribute('src',/^blob:/);
 await expect(details.getByRole('button',{name:'下載本機音檔'})).toBeEnabled();
 expect(await page.evaluate(()=>window.__localStopped)).toBe(2);
 await file.setInputFiles({name:'fake.wav',mimeType:'audio/wav',buffer:Buffer.from('<html>invalid audio</html>')});
 await expect(details.getByText('音檔格式不支援或與內容不符。')).toBeVisible();await expect(audio).toBeHidden();
 await file.setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:wav});
 await expect(audio).toBeVisible();await expect(audio).toHaveAttribute('src',/^blob:/);
 await discard.click();await expect(audio).not.toHaveAttribute('src',/./);
 await start.click();await expect(stop).toBeEnabled();
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 expect(await page.evaluate(()=>window.__localStopped)).toBe(3);
 expect(await page.evaluate(()=>window.__recognitions)).toBe(0);
 expect(await page.evaluate(()=>window.__voiceCalls.length)).toBe(0);
 expect(external).toBe(0);
 await expect(page.locator('#user-input')).toHaveValue('原草稿');
 expect(await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current)}))).toEqual(before);
});

test('custom voice settings survive closing tools only after explicit save, never keys or consent',async({page})=>{
 await setup(page,390);await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByLabel('語音辨識來源').selectOption('custom');
 await d.getByLabel('STT 接口網址').fill('https://stt.example.invalid/v1/audio/transcriptions');
 await d.getByLabel('STT 模型 ID').fill('whisper');
 await d.getByLabel('輸入語言').selectOption('ja-JP');
 await d.getByLabel('STT API Key（選填）').fill('STT-NOT-SAVED');
 await d.getByRole('button',{name:'保存 STT 接口設定'}).click();
 await d.getByLabel('配音來源').selectOption('custom');
 await d.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');
 await d.getByLabel('TTS 模型 ID').fill('model');
 await d.getByLabel('TTS API Key（選填）').fill('TTS-NOT-SAVED');
 await d.getByLabel('配音角色').selectOption('a');
 await d.getByLabel('TTS 聲線 ID').fill('voice-a');
 await d.getByLabel('配音角色').selectOption('b');
 await d.getByLabel('TTS 聲線 ID').fill('voice-b');
 await d.getByRole('button',{name:'保存自訂 TTS 與角色聲線'}).click();
 const saved=await page.evaluate(()=>localStorage.getItem('yorubay-custom-voice-v1'));
 expect(saved).toContain('voice-a');expect(saved).toContain('voice-b');expect(saved).not.toContain('NOT-SAVED');
 await d.getByRole('button',{name:'關閉',exact:true}).click();await openVoice(page,390);
 await expect(d.getByLabel('配音來源')).toHaveValue('device');
 await d.getByLabel('語音辨識來源').selectOption('custom');
 await expect(d.getByLabel('STT 模型 ID')).toHaveValue('whisper');
 await expect(d.getByLabel('STT API Key（選填）')).toHaveValue('');
 await d.getByLabel('配音來源').selectOption('custom');
 await d.getByLabel('配音角色').selectOption('a');
 await expect(d.getByLabel('TTS 聲線 ID')).toHaveValue('voice-a');
 await expect(d.getByLabel('TTS API Key（選填）')).toHaveValue('');
 await d.getByLabel('自動配音使用上限').selectOption('extended');
 await d.getByRole('button',{name:'啟用本章節自訂自動配音'}).click();
 await expect(d.locator('p[role="status"]')).toContainText('請先確認');
 await d.getByLabel('TTS 接口網址').fill('https://other.example.invalid/v1/audio/speech');
 await expect(d.getByLabel('TTS 聲線 ID')).toHaveValue('');
 await d.getByRole('button',{name:'清除已保存 TTS 設定'}).click();
 await d.getByRole('button',{name:'清除已保存 STT 設定'}).click();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('yorubay-custom-voice-v1')))).toEqual({});
});

function voiceWav(){
 const wav=Buffer.alloc(44+1600);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);
 return wav;
}

async function nativePhoneFixture(page,width=390){
 await setup(page,width);
 await page.evaluate(()=>{
  Object.assign(App.config.api,{type:'gemini',protocol:'gemini',route:'official',baseUrl:'https://generativelanguage.googleapis.com/v1beta/models',model:'gemini-3.8-flash',key:'NATIVE-PRIVATE',stream:false,streaming:false});
  App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[{id:'private-a',name:'A 私訊',participants:['a'],messages:[]},{id:'private-b',name:'B 私訊',participants:['b'],messages:[]}]};
  App.renderChatShell(false);
 });
 await page.locator('#user-input').fill('正文還沒有送出，先留在這裡。');
}
async function enterNativePhone(page,name='A 私訊'){
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.locator('[data-phone-action="app:kakao"]').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();
}
const nativePhoneRegion=page=>page.getByRole('region',{name:'語音訊息'});
const nativePhoneConsent=page=>nativePhoneRegion(page).getByLabel('我已確認模型支援音訊輸入，並同意將原始音訊與本輪故事上下文送至目前模型供應商及可能費用');
async function prepareNativePhone(page){
 await page.getByRole('button',{name:'語音訊息',exact:true}).click();
 const region=nativePhoneRegion(page);
 await region.getByLabel('選擇本機音檔').setInputFiles({name:'phone.wav',mimeType:'audio/wav',buffer:voiceWav()});
 await region.getByText('傳送語音給角色',{exact:true}).click();
 await expect(region.getByRole('button',{name:'傳送並取得回覆'})).toBeEnabled();
 await region.getByLabel('語音附註（選填）').fill('給 A 的語音。');await nativePhoneConsent(page).check();
}
async function submitNativePhone(page){await nativePhoneRegion(page).getByRole('button',{name:'傳送並取得回覆'}).click();}
function nativePhoneReply(){return {candidates:[{finishReason:'STOP',content:{parts:[{text:'A 回覆了。[[YORUBAY_PHONE_V1]]'+JSON.stringify({threads:[{id:'private-a',messages:[{from:'them',senderId:'a',text:'語音收到了。'}]}]})+'[[/YORUBAY_PHONE_V1]]'}]}}]};}

for(const width of [320,1280])test(`Phone repeated native audio stays chronological after restore at ${width}px`,async({page})=>{
 const requests=[];
 await page.route('https://generativelanguage.googleapis.com/**',async route=>{
   requests.push(route.request().postDataJSON());await route.fulfill({json:nativePhoneReply()});
 });
 await nativePhoneFixture(page,width);await enterNativePhone(page);
 const thread=page.locator('.bp-thread');
 const order=()=>thread.evaluate(n=>[...n.children].flatMap(row=>row.matches('[data-phone-message-index]')?[row.classList.contains('bp-mine')?'me':'reply']:row.matches('[data-phone-voice-index]')?['audio']:[]));
 for(let i=1;i<=2;i++){
   await prepareNativePhone(page);await submitNativePhone(page);
   await expect(thread.locator('.yoru-story-voice-message')).toHaveCount(i);
   await expect.poll(order).toEqual(Array.from({length:i},()=>['audio','reply']).flat());
 }
 await page.getByRole('button',{name:'關閉手機'}).click();
 await expect(page.locator('#user-input')).toHaveValue('正文還沒有送出，先留在這裡。');
 await page.evaluate(async()=>{
   await BAOStorageWriteGuard.whenIdle();
   const refs=BAOStoryLibrary.refs(),saved=await BAOStoryLibrary.reconstruct(refs.storyId,refs.chapterId);
   if(!saved)throw Error('Missing saved story');
   Storage.restoreStory(saved);App.renderChatShell(false);App.showView('chat');
 });
 await enterNativePhone(page);await expect.poll(order).toEqual(['audio','reply','audio','reply']);
 await thread.locator('.yoru-story-voice-message summary').first().focus();await page.keyboard.press('Enter');
 await expect(thread.locator('.yoru-story-voice-message audio').first()).toBeVisible();
 await expect(thread.getByRole('link',{name:'下載語音'}).first()).toHaveAttribute('href',/^blob:/);
 expect(requests).toHaveLength(2);
});

test('Phone saved audio follows its reply through virtual scrolling and retains active playback',async({page})=>{
 await setup(page,390);
 await page.evaluate(async bytes=>{
   const messages=Array.from({length:150},(_,i)=>({from:'them',text:'訊息 '+i+' '+('故事 '.repeat(i%8+1))}));
   App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,userName:'旅人',contactName:'A',apps:['kakao'],chat:messages});
   Chat.messages.push({id:'audio-anchor',role:'assistant',content:'A 傳來訊息。',phonePatch:{chat:[messages[0]]}});
   const delivery={id:crypto.randomUUID(),conversation:'phone',sender:'player',recipient:App.activeCharacter.id,thread:{id:'',members:['A']},after:{id:'audio-anchor',index:Chat.messages.length-1,revision:await BAOStoryVoiceCore.storyVoiceRevision(Chat.messages.at(-1))}};
   await BAOStoryVoiceAssets.save(BAOStoryLibrary.refs(),new Blob([new Uint8Array(bytes)],{type:'audio/wav'}),.1,()=>true,delivery);
   App.renderChatShell(false);
 },Array.from(voiceWav()));
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.locator('[data-phone-action="app:kakao"]').click();await page.locator('.bp-friend').last().click();
 const thread=page.locator('.bp-thread'),audio=thread.locator('.yoru-story-voice-message');
 await expect(thread).toHaveAttribute('data-virtual-history','1');await expect(audio).toHaveCount(0);
 await page.locator('.bp-composer textarea').fill('保留聊天室草稿');
 await thread.evaluate(n=>n.scrollTop=0);await expect(audio).toHaveCount(1);
 expect(await audio.evaluate(n=>n.parentElement.previousElementSibling.dataset.phoneMessageIndex)).toBe('0');
 await thread.evaluate(n=>n.scrollTop=n.scrollHeight);await expect(audio).toHaveCount(0);
 await thread.evaluate(n=>n.scrollTop=0);await expect(audio).toHaveCount(1);
 await audio.locator('summary').focus();await page.keyboard.press('Enter');
 await expect(thread).not.toHaveAttribute('data-virtual-history','1');
 await expect(thread.locator('[data-phone-message-index]')).toHaveCount(150);
 await expect(audio.locator('audio')).toBeVisible();
 const url=await audio.locator('audio').getAttribute('src');
 await thread.evaluate(n=>n.scrollTop=n.scrollHeight);
 await expect(audio.locator('audio')).toHaveAttribute('src',url);
 await expect(page.locator('.bp-composer textarea')).toHaveValue('保留聊天室草稿');
 await page.getByRole('button',{name:'關閉手機'}).click();
 expect(await page.evaluate(()=>[...document.querySelectorAll('.bp-voice-messages audio')].some(n=>n.hasAttribute('src')))).toBe(false);
});

for(const [width,attachment] of [[320,'audio'],[1280,'image']])test(`Phone native audio preserves the parallel ${attachment} draft at ${width}px`,async({page})=>{
 const requests=[];
 await page.route('https://generativelanguage.googleapis.com/**',async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  requests.push(route.request().postDataJSON());await route.fulfill({headers,json:nativePhoneReply()});
 });
 await nativePhoneFixture(page,width);
 if(attachment==='audio'){
  await page.evaluate(async data=>{const blob=new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type:'audio/wav'});await BAOStoryNativeTurn.stage(blob,.1,()=>true,true);},voiceWav().toString('base64'));
  expect(await page.evaluate(()=>BAOStoryNativeTurn.hasDraft())).toBe(true);
 }else{
  const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
  await page.locator('#story-image-file').setInputFiles({name:'story.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await expect(page.locator('#story-image-panel img')).toBeVisible();
 }
 const before=await page.evaluate(()=>({text:document.getElementById('user-input').value,image:document.querySelector('#story-image-panel img')?.src,audio:BAOStoryNativeTurn.hasDraft()}));
 await enterNativePhone(page);await prepareNativePhone(page);
 await page.evaluate(()=>App.phoneNativeTickets=false);await submitNativePhone(page);
 await expect(nativePhoneRegion(page)).toContainText('重新整理');expect(requests).toHaveLength(0);
 await page.evaluate(()=>App.phoneNativeTickets=true);await nativePhoneConsent(page).check();await submitNativePhone(page);
 await expect(page.locator('.bp-voice-messages .yoru-story-voice-message')).toHaveCount(1);
 await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);
 expect(await page.locator('.bp-voice-messages .yoru-story-voice-message').evaluate(node=>{const style=getComputedStyle(node);return {background:style.backgroundColor,color:style.color};})).toEqual({background:'rgb(81, 65, 100)',color:'rgb(245, 241, 250)'});
 expect(requests).toHaveLength(1);
 const parts=requests[0].contents.flatMap(c=>c.parts).filter(p=>p.inlineData);
 expect(parts).toEqual([{inlineData:{mimeType:'audio/wav',data:voiceWav().toString('base64')}}]);
 expect(await page.evaluate(()=>({text:document.getElementById('user-input').value,image:document.querySelector('#story-image-panel img')?.src,audio:BAOStoryNativeTurn.hasDraft()}))).toEqual(before);
 await expect(page.getByRole('dialog',{name:'作品手機介面'})).not.toContainText('聊天室 ID');
 expect(await page.evaluate(async()=>(await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs())).length)).toBe(1);
 if(attachment==='audio'){
  await page.getByRole('button',{name:'關閉手機'}).click();
  page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('button',{name:'送出音訊與文字'}).click();expect(requests).toHaveLength(1);
  await expect(page.locator('#user-input')).toHaveValue(before.text);expect(await page.evaluate(()=>BAOStoryNativeTurn.hasDraft())).toBe(true);
  page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'送出音訊與文字'}).click();
  await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);expect(requests).toHaveLength(2);
  expect(await page.evaluate(()=>BAOStoryNativeTurn.hasDraft())).toBe(false);
  expect(await page.evaluate(async()=>(await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs())).map(x=>x.delivery.conversation).sort())).toEqual(['phone','story']);
 }
});

for(const cancelled of [false,true])test(`Phone native audio ${cancelled?'cancel':'failure'} restores only its original preview for explicit retry`,async({page})=>{
 let calls=0,release;const held=new Promise(resolve=>release=resolve);
 await page.route('https://generativelanguage.googleapis.com/**',async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  calls++;
  if(calls===1){if(cancelled)await held;else return route.fulfill({status:400,headers,json:{error:{message:'synthetic audio failure'}}});}
  try{await route.fulfill({headers,json:nativePhoneReply()});}catch(_){}
 });
 await nativePhoneFixture(page);await enterNativePhone(page);await prepareNativePhone(page);
 await submitNativePhone(page);await expect.poll(()=>calls).toBe(1);
 if(cancelled){await page.getByRole('button',{name:'關閉手機'}).click();await page.locator('[data-cancel-generation]').click();}
 await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);release();
 await expect(page.locator('#user-input')).toHaveValue('正文還沒有送出，先留在這裡。');
 expect(await page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(0);
 if(!cancelled)await page.getByRole('button',{name:'關閉手機'}).click();
 await enterNativePhone(page,'B 私訊');await page.getByRole('button',{name:'語音訊息',exact:true}).click();
 await expect(nativePhoneRegion(page).getByLabel('語音附註（選填）')).toHaveValue('');expect(calls).toBe(1);
 await page.getByRole('button',{name:'關閉手機'}).click();await enterNativePhone(page);
 await page.getByRole('button',{name:'語音訊息',exact:true}).click();
 const region=nativePhoneRegion(page);
 await expect(region.getByLabel('語音附註（選填）')).toHaveValue('給 A 的語音。');
 await expect(region.locator('[data-local-audio-status]')).toContainText('本機音檔已就緒');
 await expect(nativePhoneConsent(page)).not.toBeChecked();expect(calls).toBe(1);
 await nativePhoneConsent(page).check();await submitNativePhone(page);
 await expect(page.locator('.bp-voice-messages .yoru-story-voice-message')).toHaveCount(1);expect(calls).toBe(2);
 await expect(page.locator('#user-input')).toHaveValue('正文還沒有送出，先留在這裡。');
 expect(await page.evaluate(async()=>(await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs())).length)).toBe(1);
});

test('saved local audio belongs only to its chapter and never becomes a model message',async({page})=>{
 const wav=voiceWav();
 let external=0;
 await page.route(/https:\/\/(?:text|stt|tts)\.example\.invalid\//,route=>{external++;return route.abort();});
 await setup(page,390);await openVoice(page,390);
 const before=await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current)}));
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
 const file=d.getByLabel('選擇本機音檔');
 await file.setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:wav});
 await expect(d.getByRole('button',{name:'保存至本章節音訊庫'})).toBeEnabled();
 await d.getByRole('button',{name:'保存至本章節音訊庫'}).click();
 await expect(d.locator('[data-local-audio-status]')).toHaveText('已保存本機音訊，尚未傳送給角色。');
 await expect(d.getByText('已保存 1 段音訊。',{exact:true})).toBeVisible();
 await d.getByRole('button',{name:'保存至本章節音訊庫'}).click();
 await expect.poll(()=>page.evaluate(async()=> (await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs())).length)).toBe(1);
 const isolated=await page.evaluate(async()=>{
   const scope=BAOStoryLibrary.refs(),other={...scope,chapterId:scope.chapterId+'-other'},rows=await BAOStoryVoiceAssets.list(scope);
   const saved=await BAOStoryVoiceAssets.get(scope,rows[0].id);
   if(saved.blob.size!==1644||saved.blob.type!=='audio/wav')throw Error('stored audio mismatch');
   let blocked=0;
   try{await BAOStoryVoiceAssets.get(other,rows[0].id);}catch(_){blocked++;}
   try{await BAOStoryVoiceAssets.remove(other,rows[0].id);}catch(_){blocked++;}
   return {other:(await BAOStoryVoiceAssets.list(other)).length,blocked};
 });
 expect(isolated).toEqual({other:0,blocked:2});
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 await openVoice(page,390);
 await d.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
 await d.getByText('本章節已保存音訊',{exact:true}).click();
 await expect(d.getByText('已保存 1 段音訊。',{exact:true})).toBeVisible();
 await d.getByRole('button',{name:'預覽音訊 1',exact:true}).click();
 await expect(d.getByLabel('本機音檔預覽')).toBeVisible();
 await expect(d.getByRole('button',{name:'刪除音訊 1',exact:true})).toBeDisabled();
 await d.getByLabel('確認刪除音訊 1').check();
 await d.getByRole('button',{name:'刪除音訊 1',exact:true}).click();
 await expect(d.getByText('本章節尚無已保存音訊。')).toBeVisible();
 expect(external).toBe(0);
 expect(await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current)}))).toEqual(before);
});

test('audio story backup restores into a separate story and deletion cleans only that copy',async({page})=>{
 await setup(page,390);
 const result=await page.evaluate(async()=>{
   const scope=BAOStoryLibrary.refs(),original={storyId:scope.storyId,chapterId:scope.chapterId};
   const wav=new Uint8Array(1644),v=new DataView(wav.buffer);
   for(const [offset,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])wav.set([...str].map(c=>c.charCodeAt(0)),offset);
   v.setUint32(4,1636,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,1600,true);
   const A=BAOStoryVoiceAssets,B=BAOStoryVoiceBackup;
   const blob=new Blob([wav],{type:'audio/wav'});
   const saved=await A.save(original,blob,.1,()=>true);
   const bundle=await B.exportStory(original.storyId);
   // Model an existing Blob row at read time. Some WebKit test containers
   // cannot insert new IndexedDB Blob records, which production no longer does.
   const nativeGet=IDBObjectStore.prototype.get;
   IDBObjectStore.prototype.get=function(key){
     const request=nativeGet.call(this,key);
     if(this.name==='audio'&&key===saved.id)Object.defineProperty(request,'result',{value:{id:saved.id,blob}});
     return request;
   };
   let legacy;
   try{legacy=await A.exportPack(original.storyId,[original.chapterId]);}
   finally{IDBObjectStore.prototype.get=nativeGet;}
   const legacyMatches=JSON.stringify(legacy)===JSON.stringify(bundle.audio);
   let rejected=false;const bad=structuredClone(bundle);bad.audio.items[0].hash='0'.repeat(64);
   try{await B.importStory(bad);}catch(_){rejected=true;}
   const imported=await B.importStory(bundle),target={storyId:imported.storyId,chapterId:imported.chapterMap[original.chapterId]};
   const rows=await A.list(target),asset=await A.get(target,rows[0].id);
   const same=Array.from(new Uint8Array(await asset.blob.arrayBuffer())).every((b,i)=>b===wav[i]);
   const deleted=await BAOStoryLibrary.deleteStory(imported.storyId);
   let staleRejected=false;
   try{await A.save(target,blob,.1,()=>true);}catch(e){staleRejected=e.message.includes('已刪除');}
   return {rejected,same,legacyMatches,staleRejected,distinct:target.storyId!==original.storyId,deleted,restored:rows.length,remaining:(await A.list(target)).length,original:(await A.list(original)).length,secret:JSON.stringify(bundle).includes('TEXT-PRIVATE')};
 });
 expect(result).toEqual({rejected:true,same:true,legacyMatches:true,staleRejected:true,distinct:true,deleted:true,restored:1,remaining:0,original:1,secret:false});
});

test('committed chapter deletion preserves a promoted child and blocks stale writes, and a failed audio import removes only its copy', async ({page,context}) => {
  await setup(page,390);
  const original=await page.evaluate(async()=>{
    const A=BAOStoryVoiceAssets,L=BAOStoryLibrary,scope=L.refs();
    const bytes=new TextEncoder().encode('RIFF0000WAVE');
    const audio=new Blob([bytes],{type:'audio/wav'});
    const record=await A.save(scope,audio,1,()=>true);
    const branch=await L.createBranch(Chat.messages[0].id,'子分支');
    await A.save(branch._library,audio,1,()=>true);
    L.adoptRefs({_library:scope});
    return {storyId:scope.storyId,chapterId:scope.chapterId,child:branch._library.chapterId,recordId:record.id};
  });
  const stale=await context.newPage();
  await stale.goto('/');
  await stale.waitForFunction(()=>window.BAOStoryVoiceAssets);
  const before=await stale.evaluate(async scope=>(await BAOStoryVoiceAssets.list(scope)).length,original);
  expect(before).toBe(1);
  const preserved=await page.evaluate(async scope=>{
    const L=BAOStoryLibrary,A=BAOStoryVoiceAssets;
    L.clearRefs();
    if (!await L.deleteChapter(scope.storyId,scope.chapterId)) throw Error("fixture chapter was not deleted");
    const children=await L.listChapters(scope.storyId);
    const audio=await A.list({storyId:scope.storyId,chapterId:scope.child});
    return {promoted:children.length===1&&children[0].chapterId===scope.child&&!children[0].parentChapterId, audio:audio.length};
  },original);
  expect(preserved).toEqual({promoted:true,audio:1});
  expect(await stale.evaluate(async scope=>{
    const asset=new Blob([new TextEncoder().encode('RIFF0000WAVE')],{type:'audio/wav'});
    try{await BAOStoryVoiceAssets.save(scope,asset,1,()=>true);return false;}catch(error){return error.message.includes('已刪除');}
  },original)).toBe(true);
  await stale.close();

  const outcome=await page.evaluate(async scope=>{
    const L=BAOStoryLibrary,A=BAOStoryVoiceAssets,B=BAOStoryVoiceBackup;
    L.clearRefs();
    const pack=await B.exportStory(scope.storyId);
    const prior=(await L.listStories()).map(story=>story.storyId);
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open('yorubay-audio-assets');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result,tx=db.transaction('metadata','readwrite');
        tx.objectStore('metadata').put({id:'quota-fixture',scope:'["unrelated","fixture"]',size:128*1024*1024});
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=()=>{db.close();reject(tx.error);};
      };
    });
    let capacityError=false;
    try{await B.importStory(pack);}catch(error){capacityError=error.message.includes('容量上限');}
    const after=(await L.listStories()).map(story=>story.storyId);
    const child=(await A.list({storyId:scope.storyId,chapterId:scope.child})).length;
    return {same:JSON.stringify(prior)===JSON.stringify(after),capacityError,child};
  },original);
  expect(outcome).toEqual({same:true,capacityError:true,child:1});
});

test('player voice message follows its exact story reply and travels only in the audio backup', async ({page}) => {
 const requests=[];
 await page.route(/https:\/\/(?:text|stt|tts)\.example\.invalid\//, route => {
   requests.push(route.request().url());
   return route.abort();
 });
 await setup(page,390);
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 await openVoice(page,390);
 const dialog=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await dialog.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
 await dialog.getByLabel('選擇本機音檔').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:voiceWav()});
 await dialog.getByRole('button',{name:'加入故事語音訊息'}).click();
 await expect(dialog.locator('[data-local-audio-status]')).toHaveText('語音訊息已加入本機故事。');
 await dialog.getByRole('button',{name:'關閉',exact:true}).click();
 const voice=page.locator('#chat-stream .yoru-story-voice-message');
 await expect(voice).toHaveCount(1);
 await voice.locator('summary').click();
 await expect(voice.getByLabel('播放玩家語音訊息')).toBeVisible();
 await expect(voice.getByRole('link',{name:'下載語音'})).toHaveAttribute('href',/^blob:/);
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);

 const checks=await page.evaluate(async()=>{
   const library=BAOStoryLibrary,base=library.refs(),initial=Chat.messages[0];
   const bundle=await BAOStoryVoiceBackup.exportStory(base.storyId);
   const regular=await BAOStoryBackup.buildBundle(base.storyId);
   const copy=await BAOStoryVoiceBackup.importStory(bundle);
   const imported=await BAOStoryVoiceAssets.list(copy);
   const bad=structuredClone(bundle);
   bad.audio.items[0].delivery.after.revision='0'.repeat(64);
   let rejected=false;
   try{await BAOStoryVoiceBackup.importStory(bad);}catch(_){rejected=true;}
   const branch=await library.createBranch(initial.id,'另一條路');
   const others=await BAOStoryVoiceAssets.list(branch._library);
   library.adoptRefs({_library:base});
   Chat.messages[0]={...initial,variants:[initial.variants[0],{...initial.variants[0]}],activeVariant:1};
   App.renderChatShell(false);
   await BAOStoryVoiceMessages.refresh();
   return {
     format:bundle.audio.version,
     noAudioInRegular:!JSON.stringify(regular).includes(bundle.audio.items[0].delivery.id),
     copied:imported[0]?.delivery?.after.id===initial.id,
     isolated:others.length===0,
     rejected
   };
 });
 expect(checks).toEqual({format:2,noAudioInRegular:true,copied:true,isolated:true,rejected:true});
 await expect(voice).toHaveCount(0);
 expect(requests).toEqual([]);
});

test('Phone hold recording releases exactly one local voice message and slide cancel saves nothing',async({page})=>{
 await page.addInitScript(bytes=>{
   window.__holdMic=0;window.__holdStops=0;
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.__holdMic++;return {getTracks:()=>[{stop:()=>window.__holdStops++}]};}}});
   Object.defineProperty(window,'MediaRecorder',{configurable:true,value:class{
     static isTypeSupported(){return false;}
     constructor(){this.mimeType='audio/wav';this.state='inactive';}
     start(){this.state='recording';}
     stop(){this.state='inactive';this.ondataavailable?.({data:new Blob([new Uint8Array(bytes)],{type:'audio/wav'})});this.onstop?.();}
   }});
 },Array.from(voiceWav()));
 const requests=[];await page.route(/https:\/\/(?:text|stt|tts)\.example\.invalid\//,route=>{requests.push(route.request().url());return route.abort();});
 await setup(page,390);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'}],threads:[{id:'private-a',name:'A 的私訊',participants:['a'],messages:[]}]};
   App.renderChatShell(false);
 });
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:'A 的私訊'}).click();
 await page.getByRole('button',{name:'語音訊息',exact:true}).click();
 const panel=page.getByRole('region',{name:'語音訊息'}),hold=panel.getByRole('button',{name:'按住錄音 · 放開保存本機語音'});
 const messages=page.locator('.bp-voice-messages .yoru-story-voice-message');
 async function press(){
   await hold.scrollIntoViewIfNeeded();
   const box=await hold.boundingBox();const x=box.x+box.width/2,y=box.y+box.height/2;
   await page.mouse.move(x,y);await page.mouse.down();
   await expect(panel.getByText('本機錄音中；放開保存，上滑取消。')).toBeVisible();
   return {x,y};
 }
 const {x,y}=await press();
 await page.mouse.move(x,y-60);await page.mouse.up();
 await expect(panel.getByText('已取消本機錄音，未送出。')).toBeVisible();
 await expect(messages).toHaveCount(0);
 expect(await page.evaluate(()=>window.__holdStops)).toBe(1);
 await press();await page.mouse.up();
 await expect(messages).toHaveCount(1);await expect(panel).toHaveCount(0);
 expect(await page.evaluate(()=>window.__holdStops)).toBe(2);
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 expect(requests).toEqual([]);
});

test('inline Phone voice closes on navigation and releases a late microphone permission',async({page})=>{
 await setup(page,390);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'}],threads:[{id:'private-a',name:'A 的私訊',participants:['a'],messages:[]}]};
   App.renderChatShell(false);
   window.__phoneMicRequests=0;window.__phoneMicStops=0;
   // Use the same complete navigator.mediaDevices fixture as the existing
   // recorder tests; WebKit may not retain an instance-level method override.
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>new Promise(resolve=>{
     window.__phoneMicRequests++;window.__resolvePhoneMic=()=>resolve({getTracks:()=>[{stop:()=>window.__phoneMicStops++}]});
   })}});
   Object.defineProperty(window,'MediaRecorder',{configurable:true,value:class{}});
 });
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:'A 的私訊'}).click();
 const toggle=page.getByRole('button',{name:'語音訊息',exact:true}),panel=page.getByRole('region',{name:'語音訊息'});
 await toggle.click();await expect(panel).toBeVisible();
 expect(await page.evaluate(()=>window.__phoneMicRequests)).toBe(0);
 await expect(page.getByLabel('手機訊息')).toBeVisible();
 await panel.getByRole('button',{name:'開始本機錄音'}).click();
 await expect.poll(()=>page.evaluate(()=>window.__phoneMicRequests)).toBe(1);
 await toggle.click();await expect(panel).toHaveCount(0);
 await expect(toggle).toHaveAttribute('aria-expanded','false');
 await page.evaluate(()=>window.__resolvePhoneMic());
 await expect.poll(()=>page.evaluate(()=>window.__phoneMicStops)).toBe(1);
 await toggle.click();await expect(panel).toBeVisible();
 await page.getByRole('button',{name:'關閉手機'}).click();
 await expect(panel).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 expect(await page.evaluate(async()=> (await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs())).length)).toBe(0);
});

test('Phone voice messages stay in the addressed private or group conversation', async ({page}) => {
 const requests=[];
 await page.route(/https:\/\/(?:text|stt|tts)\.example\.invalid\//, route => {
   requests.push(route.request().url());
   return route.abort();
 });
 await setup(page,390);
 const before=await page.evaluate(()=>{
   App.activeCharacter.phone_ui={
     enabled:true,userName:'旅人',contactName:'A',
     contacts:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}],
     threads:[
       {id:'private-a',name:'A 的私訊',participants:['a'],messages:[]},
       {id:'group-ab',name:'AB 群組',participants:['a','b'],messages:[]},
       {id:'group-ac',name:'AC 群組',participants:['a','c'],messages:[]}
     ]
   };
   App.renderChatShell(false);
   return JSON.stringify(Chat.messages);
 });
 const messages=page.locator('.bp-voice-messages .yoru-story-voice-message');
 async function enter(name){
   await page.locator('#bao-phone-launch').click();
   await page.locator('.bp-home-handle').click();
   await page.locator('.bp-apps .bp-icon-kakao').click();
   await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();
 }
 async function send(recipient){
   await page.getByRole('button',{name:'語音訊息',exact:true}).click();
   const dialog=page.getByRole('region',{name:'語音訊息'});
   await expect(dialog).toContainText(recipient);
   await expect(page.getByRole('dialog',{name:'語音訊息'})).toHaveCount(0);
   await expect(page.getByRole('button',{name:'語音訊息',exact:true})).toHaveAttribute('aria-expanded','true');
   await dialog.getByLabel('選擇本機音檔').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:voiceWav()});
   await dialog.getByRole('button',{name:'儲存到對話'}).click();
   await expect(dialog).toHaveCount(0);
   await expect(page.getByRole('button',{name:'語音訊息',exact:true})).toHaveAttribute('aria-expanded','false');
   await expect(messages).toHaveCount(1);
 }
 const closePhone=()=>page.getByRole('button',{name:'關閉手機'}).click();
 await enter('A 的私訊');
 await page.getByLabel('手機訊息').fill('尚未送出的文字');
 await send('傳給 A 的私訊');
 await expect(page.getByLabel('手機訊息')).toHaveValue('尚未送出的文字');
 await messages.locator('summary').click();
 await expect(messages.getByRole('link',{name:'下載語音'})).toHaveAttribute('href',/^blob:/);
 await closePhone();
 await enter('AB 群組');
 await expect(messages).toHaveCount(0);
 await send('AB 群組（A、B）');
 await closePhone();
 await enter('AC 群組');
 await expect(messages).toHaveCount(0);
 await closePhone();
 await enter('A 的私訊');
 await expect(messages).toHaveCount(1);
 await closePhone();
 await enter('AB 群組');
 await expect(messages).toHaveCount(1);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui.threads.find(thread=>thread.id==='group-ab').participants=['a','c'];
   BAOPhoneUI.refreshFromState();
 });
 await expect(messages).toHaveCount(0);
 await closePhone();
 await expect(page.locator('#chat-stream .yoru-story-voice-message')).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 expect(requests).toEqual([]);
});

test('confirmed character TTS can be saved only to its original spoken reply', async ({page}) => {
 let requests=0;
 await page.route('https://tts.example.invalid/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   expect(route.request().headers().authorization).toBe('Bearer TTS-PRIVATE');
   expect(route.request().postDataJSON().input).toBe('要一起點嗎？');
   requests++;
   await route.fulfill({headers:{...headers,'content-type':'audio/wav'},body:voiceWav()});
 });
 await setup(page,390,true);
 await openVoice(page,390);
 const dialog=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await dialog.getByLabel('配音來源').selectOption('custom');
 await dialog.getByLabel('配音角色').selectOption('voice-test');
 await dialog.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');
 await dialog.getByLabel('TTS 模型 ID').fill('player-tts');
 await dialog.getByLabel('TTS 聲線 ID').fill('voice-a');
 await dialog.getByLabel('TTS API Key（選填）').fill('TTS-PRIVATE');
 const consent=dialog.getByLabel('我同意將本次確認的台詞傳至指定 TTS 接口，可能收費');
 const generate=dialog.getByRole('button',{name:'生成確認的台詞'});
 const save=dialog.getByRole('button',{name:'加入故事角色配音'});
 await dialog.getByLabel('實際配音台詞（可編輯／貼上翻譯）').fill('要一起點嗎？');
 await consent.check();
 await generate.click();
 await expect(dialog.getByLabel('生成的角色語音')).toBeVisible();
 await expect(save).toBeHidden();
 await dialog.getByLabel('選擇故事回覆').selectOption('0');
 await dialog.getByLabel('實際配音台詞（可編輯／貼上翻譯）').fill('要一起點嗎？');
 await consent.check();
 await generate.click();
 await expect(save).toBeEnabled();
 await save.click();
 await expect(dialog.locator('p[role="status"]')).toContainText('角色配音已加入本機故事。');
 await dialog.getByRole('button',{name:'關閉',exact:true}).click();
 const voice=page.locator('#chat-stream .yoru-story-voice-message');
 await expect(voice).toHaveCount(1);
 await voice.locator('summary').click();
 await expect(voice.getByLabel('播放角色 的角色配音')).toBeVisible();
 expect(requests).toBe(2);
 const saved=await page.evaluate(async()=>{
   const bundle=await BAOStoryVoiceBackup.exportStory(BAOStoryLibrary.refs().storyId);
   const item=bundle.audio.items[0];
   return {reply:Chat.messages[0].id,delivery:item.delivery,hasSecret:JSON.stringify(bundle).includes('TTS-PRIVATE')};
 });
 expect(saved.delivery).toMatchObject({sender:'character',recipient:'player',actor:{id:'voice-test'},after:{id:saved.reply}});
 expect(saved.hasSecret).toBe(false);
});

test('native audio understanding sends only a reviewed clip to direct Gemini and never commits a story turn',async({page})=>{
 const calls=[];
 await page.route('https://generativelanguage.googleapis.com/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'x-goog-api-key, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   calls.push(route.request().postDataJSON());
   expect(route.request().url()).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
   expect(route.request().headers()['x-goog-api-key']).toBe('NATIVE-PRIVATE');
   await route.fulfill({headers,json:{candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'hidden reasoning'},{text:'可聽見一句晚安。'}]}}]}});
 });
 await setup(page,390);await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
 await d.getByText('原始音訊理解（進階 BYOK）',{exact:true}).click();
 await expect(d.getByRole('button',{name:'分析原始音訊'})).toBeDisabled();
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 await page.evaluate(()=>{
   Object.assign(App.config.api,{type:'gemini',protocol:'gemini',baseUrl:'https://generativelanguage.googleapis.com/v1beta/models',model:'gemini-3.8-flash',key:'NATIVE-PRIVATE'});
 });
 const before=await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current)}));
 await page.locator('#user-input').fill('原草稿');
 await openVoice(page,390);
 await d.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
 await d.getByLabel('選擇本機音檔').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:voiceWav()});
 await d.getByText('原始音訊理解（進階 BYOK）',{exact:true}).click();
 const analyze=d.getByRole('button',{name:'分析原始音訊'});
 await expect(analyze).toBeEnabled();
 await analyze.click();expect(calls).toHaveLength(0);
 const consent=d.getByLabel('我已確認目前模型支援音訊輸入，並同意本次原始音檔傳送與可能費用');
 await consent.check();await analyze.click();
 await expect(d.getByLabel('音訊理解結果（可編輯，不會自動送出）')).toHaveValue('可聽見一句晚安。');
 await expect(consent).not.toBeChecked();expect(calls).toHaveLength(1);
 expect(calls[0].contents).toHaveLength(1);expect(calls[0].contents[0].parts[1].inlineData).toEqual({mimeType:'audio/wav',data:voiceWav().toString('base64')});
 expect(JSON.stringify(calls[0])).not.toContain('fixture');
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 await expect(page.locator('#user-input')).toHaveValue('原草稿');
 expect(await page.evaluate(()=>({messages:JSON.stringify(Chat.messages),state:JSON.stringify(GameState.current)}))).toEqual(before);
});

test('native story turn sends reviewed audio once, stores local attachment and never replays on next text turn',async({page})=>{
 const requests=[];
 await page.route('https://generativelanguage.googleapis.com/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'x-goog-api-key, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   requests.push(route.request().postDataJSON());
   await route.fulfill({headers,json:{candidates:[{finishReason:'STOP',content:{parts:[{text:'A：「聽到了。」'}]}}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:10}}});
 });
 await setup(page,390);
 await page.evaluate(()=>Object.assign(App.config.api,{type:'gemini',protocol:'gemini',route:'official',baseUrl:'https://generativelanguage.googleapis.com/v1beta/models',model:'gemini-3.8-flash',key:'NATIVE-PRIVATE',stream:false,streaming:false}));
 await page.locator('#user-input').fill('我把這段錄音播放給 A 聽。');
 await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
 await d.getByLabel('選擇本機音檔').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:voiceWav()});
 await d.getByText('原始音訊理解（進階 BYOK）',{exact:true}).click();
 await d.getByLabel('我已確認模型支援音訊輸入，並同意將原始音訊與本輪故事上下文送至目前模型供應商及可能費用').check();
 const stage=d.getByRole('button',{name:'準備故事原始音訊'});await expect(stage).toBeEnabled();await stage.click();
 await expect(d).toHaveCount(0);expect(requests).toHaveLength(0);
 const send=page.getByRole('button',{name:'送出音訊與文字'});await expect(send).toBeEnabled();await send.click();
 await expect.poll(()=>page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(1);
 await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);
 const clips=()=>requests.flatMap(req=>(req.contents||[]).flatMap(c=>(c.parts||[]).filter(p=>p.inlineData)));
 expect(clips()).toEqual([{inlineData:{mimeType:'audio/wav',data:voiceWav().toString('base64')}}]);
 const saved=await page.evaluate(async()=>{const rows=await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs());return {rows,messages:JSON.stringify(Chat.messages),player:Chat.messages.find(m=>m.role==='user')?.id};});
 expect(saved.rows).toHaveLength(1);expect(saved.rows[0].delivery.after.id).toBe(saved.player);expect(saved.messages).not.toContain(voiceWav().toString('base64'));
 await page.locator('#user-input').fill('謝謝。');await page.locator('[data-send-message]').click();
 await expect.poll(()=>page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(2);
 await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);expect(clips()).toHaveLength(1);
});

test('Phone native audio sends to exact private/group recipients and discards unrelated model phone updates',async({page})=>{
 const requests=[];
 await page.route('https://generativelanguage.googleapis.com/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'x-goog-api-key, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   requests.push(route.request().postDataJSON());
   const id=requests.length===1?'private-a':'group-ab';
   const patch={threads:[{id,messages:[{from:'them',senderId:'a',text:'收到語音'},{from:'them',senderId:'c',text:'未授權成員'},{from:'me',text:'偽造玩家'}]},{id:'group-ac',messages:[{from:'them',senderId:'c',text:'跨群洩漏'}]}],tweets:[{id:'bad-post',text:'公開洩漏'}]};
   await route.fulfill({headers,json:{candidates:[{finishReason:'STOP',content:{parts:[{text:'收到訊息。\n[[YORUBAY_PHONE_V1]]\n'+JSON.stringify(patch)+'\n[[/YORUBAY_PHONE_V1]]'}]}}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:10}}});
 });
 await setup(page,390);
 await page.evaluate(()=>{
   Object.assign(App.config.api,{type:'gemini',protocol:'gemini',route:'official',baseUrl:'https://generativelanguage.googleapis.com/v1beta/models',model:'gemini-3.8-flash',key:'NATIVE-PRIVATE',stream:false,streaming:false});
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}],threads:[{id:'private-a',name:'A 的私訊',participants:['a'],messages:[]},{id:'group-ab',name:'AB 群組',participants:['a','b'],messages:[]},{id:'group-ac',name:'AC 群組',participants:['a','c'],messages:[]}]};
   App.renderChatShell(false);
 });
 const messages=page.locator('.bp-voice-messages .yoru-story-voice-message');
 const enter=async name=>{
   await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();
 };
 const closePhone=()=>page.getByRole('button',{name:'關閉手機'}).click();
 async function send(){
   await page.getByRole('button',{name:'語音訊息',exact:true}).click();
   const d=page.getByRole('region',{name:'語音訊息'});
   await d.getByLabel('選擇本機音檔').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:voiceWav()});
   await d.getByText('傳送語音給角色',{exact:true}).click();
   const button=d.getByRole('button',{name:'傳送並取得回覆'});
   await expect(button).toBeEnabled();
   const before=requests.length;await button.click();expect(requests).toHaveLength(before);
   await d.getByLabel('我已確認模型支援音訊輸入，並同意將原始音訊與本輪故事上下文送至目前模型供應商及可能費用').check();
   await button.click();await expect(d).toHaveCount(0);
   await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);
   await expect(messages).toHaveCount(1);
   expect(await page.locator('.bp-thread').evaluate(thread=>{
     const voice=thread.querySelector('.yoru-story-voice-message');
     const reply=[...thread.querySelectorAll('[data-phone-message-index]')].find(row=>row.textContent.includes('收到語音'));
     return !!(voice&&reply&&(voice.compareDocumentPosition(reply)&Node.DOCUMENT_POSITION_FOLLOWING));
   })).toBe(true);
   expect(requests).toHaveLength(before+1);
 }
 await page.locator('#user-input').fill('我還沒有送出這段正文。');
 await enter('A 的私訊');await send();await closePhone();
 await expect(page.locator('#user-input')).toHaveValue('我還沒有送出這段正文。');
 await enter('AB 群組');await expect(messages).toHaveCount(0);await send();await closePhone();
 await expect(page.locator('#user-input')).toHaveValue('我還沒有送出這段正文。');
 await enter('AC 群組');await expect(messages).toHaveCount(0);await closePhone();
 const checks=await page.evaluate(async()=>{
   const rows=await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs());
   const replies=Chat.messages.filter(m=>m.phonePatch).map(m=>m.phonePatch);
   return {threads:rows.map(r=>r.delivery.thread).sort((a,b)=>a.id.localeCompare(b.id)),patches:replies,mainAudio:document.querySelectorAll('#chat-stream .yoru-story-voice-message').length};
 });
 expect(checks.threads).toEqual([{id:'group-ab',members:['a','b']},{id:'private-a',members:['a']}]);
 expect(checks.patches).toHaveLength(2);
 for(const patch of checks.patches){expect(Object.keys(patch)).toEqual(['threads']);expect(patch.threads).toHaveLength(1);expect(patch.threads[0].messages.map(m=>m.text)).toEqual(['收到語音']);}
 expect(checks.mainAudio).toBe(0);
 for(const request of requests){expect(request.contents.flatMap(c=>c.parts).filter(p=>p.inlineData)).toEqual([{inlineData:{mimeType:'audio/wav',data:voiceWav().toString('base64')}}]);}
 expect(JSON.stringify(requests[0])).toContain('private-a');expect(JSON.stringify(requests[1])).toContain('群聊成員 ID');
 await enter('AB 群組');await page.evaluate(()=>{App.activeCharacter.phone_ui.threads.find(t=>t.id==='group-ab').participants=['a','c'];BAOPhoneUI.refreshFromState();});await expect(messages).toHaveCount(0);
});

for(const provider of [
 {type:'openai',route:'official',baseUrl:'https://api.openai.com/v1/chat/completions',model:'gpt-audio-1.5'},
 {type:'openrouter',route:'aggregator',baseUrl:'https://openrouter.ai/api/v1/chat/completions',model:'xiaomi/mimo-v2.5'}
]){
 test(provider.type+' native audio story transport sends one reviewed clip with text output',async({page})=>{
   const requests=[];
   await page.route(provider.baseUrl+'*',async route=>{
     const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
     if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
     requests.push(route.request().postDataJSON());
     await route.fulfill({headers,json:{choices:[{finish_reason:'stop',message:{content:'A：「聽到了。」'}}],usage:{prompt_tokens:20,completion_tokens:10}}});
   });
   await setup(page,390);
   await page.evaluate(cfg=>Object.assign(App.config.api,cfg,{protocol:'openai',key:'NATIVE-PRIVATE'}),provider);
   await page.locator('#user-input').fill('我播放錄音給 A。');await openVoice(page,390);
   const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
   await d.getByText('玩家錄音／音檔預覽（本機）',{exact:true}).click();
   await d.getByLabel('選擇本機音檔').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:voiceWav()});
   await d.getByText('原始音訊理解（進階 BYOK）',{exact:true}).click();
   await d.getByLabel('我已確認模型支援音訊輸入，並同意將原始音訊與本輪故事上下文送至目前模型供應商及可能費用').check();
   const stage=d.getByRole('button',{name:'準備故事原始音訊'});await expect(stage).toBeEnabled();await stage.click();await expect(d).toHaveCount(0);expect(requests).toHaveLength(0);
   await page.getByRole('button',{name:'送出音訊與文字'}).click();
   await expect.poll(()=>page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(1);
   await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);
   const clips=()=>requests.flatMap(req=>req.messages.flatMap(m=>Array.isArray(m.content)?m.content.filter(p=>p.type==='input_audio'):[]));
   expect(clips()).toEqual([{type:'input_audio',input_audio:{format:'wav',data:voiceWav().toString('base64')}}]);
   const request=requests.find(req=>req.messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='input_audio')));
   expect(request.modalities).toEqual(['text']);expect(request.stream).toBe(false);
   if(provider.type==='openai')expect(request.store).toBe(false);else expect(request.provider).toEqual({allow_fallbacks:false,require_parameters:true});
   expect(await page.evaluate(async()=> (await BAOStoryVoiceAssets.list(BAOStoryLibrary.refs())).length)).toBe(1);
   await page.locator('#user-input').fill('謝謝。');await page.locator('[data-send-message]').click();
   await expect.poll(()=>page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(2);
   await expect.poll(()=>page.evaluate(()=>Boolean(App.__requestPending))).toBe(false);
   expect(clips()).toHaveLength(1);
 });
}

test('authorized reference audio TTS is one-shot and never saved into story or settings',async({page})=>{
 const calls=[];
 await page.route('https://reference.example.invalid/v1/audio/speech',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   calls.push(route.request().postDataJSON());
   await route.fulfill({headers:{...headers,'content-type':'audio/wav'},body:voiceWav()});
 });
 await setup(page,390);await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByLabel('配音來源').selectOption('custom');await d.getByLabel('配音角色').selectOption('a');
 await d.getByLabel('TTS 接口網址').fill('https://reference.example.invalid/v1/audio/speech');
 await d.getByLabel('TTS 模型 ID').fill('Qwen/Qwen3-TTS-12Hz-1.7B-Base');
 await d.getByLabel('TTS API Key（選填）').fill('REF-PRIVATE');
 await d.getByLabel('實際配音台詞（可編輯／貼上翻譯）').fill('おやすみ。');
 await d.getByText('參考音訊配音（進階／Qwen3-TTS Base）',{exact:true}).click();
 await d.getByLabel('使用有權使用的參考音訊生成聲線').check();
 await d.getByLabel('選擇參考音訊',{exact:true}).setInputFiles({name:'reference.wav',mimeType:'audio/wav',buffer:voiceWav()});
 await expect(d.getByLabel('參考音訊預覽')).toBeVisible();
 await d.getByLabel('參考音訊實際逐字稿').fill('こんにちは');await d.getByLabel('參考配音輸出語言').selectOption('ja-JP');
 const generate=d.getByRole('button',{name:'生成確認的台詞'});
 await generate.click();expect(calls).toHaveLength(0);
 await expect(d.getByRole('button',{name:'啟用本章節自訂自動配音'})).toBeHidden();
 await d.getByLabel('我有權使用這段聲音生成語音，不用於冒充他人').check();
 const consent=d.getByLabel('我同意將本次參考音訊、逐字稿與台詞傳至指定 TTS 接口，可能收費');
 await consent.check();await generate.click();
 await expect(d.getByLabel('生成的角色語音')).toBeVisible();expect(calls).toHaveLength(1);
 expect(calls[0]).toMatchObject({task_type:'Base',language:'Japanese',input:'おやすみ。',ref_text:'こんにちは',ref_audio:'data:audio/wav;base64,'+voiceWav().toString('base64')});
 expect(calls[0]).not.toHaveProperty('voice');
 await expect(consent).not.toBeChecked();
 await generate.click();expect(calls).toHaveLength(1);
 await d.getByLabel('配音角色').selectOption('b');await expect(d.getByLabel('參考音訊預覽')).toBeHidden();
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 const data=await page.evaluate(()=>({storage:JSON.stringify(localStorage),chat:JSON.stringify(Chat.messages)}));
 expect(JSON.stringify(data)).not.toContain('REF-PRIVATE');expect(JSON.stringify(data)).not.toContain(voiceWav().toString('base64'));expect(data.chat).not.toContain('こんにちは');
});

test('everyday voice controls use the composer and saved device voice without opening advanced settings',async({page})=>{
 await setup(page,390,true);
 await expect(page.locator('#yoru-voice-mic')).toBeHidden();
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 await page.locator('#user-input').fill('原有文字');
 await page.locator('#bao-mobile-composer-tools').click();
 const drawer=page.locator('#bao-chat-tool-drawer');
 await expect(drawer.getByRole('button',{name:'語音輸入',exact:true})).toHaveCount(0);
 await drawer.getByRole('searchbox',{name:'搜尋故事工具'}).fill('語音工具');
 await drawer.getByRole('button',{name:'語音工具',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await expect(dialog.getByLabel('辨識文字預覽（可修改）')).toBeVisible();
 await dialog.getByRole('button',{name:'關閉',exact:true}).click();
 await expect(page.locator('#user-input')).toHaveValue('原有文字');
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 await page.getByRole('button',{name:'角色語音設定',exact:true}).click();
 await expect(dialog.getByLabel('配音角色')).toHaveValue('voice-test');
 await dialog.getByLabel('配音語言').selectOption('ja-JP');
 await dialog.getByLabel('裝置聲線').selectOption('ja');
 await dialog.getByRole('button',{name:'保存角色聲線設定'}).click();
 await dialog.getByRole('button',{name:'關閉',exact:true}).click();
 await page.getByRole('button',{name:'播放角色台詞（裝置）',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__voiceCalls)).toEqual([{text:'要一起點嗎？',lang:'ja-JP',rate:1,voice:'ja'}]);
 await page.evaluate(()=>window.__lastUtterance.onend());
 await expect.poll(()=>page.evaluate(()=>window.__voiceCalls.map(x=>x.text))).toEqual(['要一起點嗎？','我想吃麵。']);
 await page.evaluate(()=>window.__lastUtterance.onend());
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 await page.getByRole('button',{name:'開啟自動配音',exact:true}).click();
 await expect(page.getByRole('button',{name:'關閉自動配音',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'關閉自動配音',exact:true}).click();
 await expect(page.getByRole('button',{name:'開啟自動配音',exact:true})).toBeVisible();
});
test('Phone device playback shares the story actor profile and excludes player or out-of-group messages',async({page})=>{
 await setup(page,390);
 await page.evaluate(()=>{
   localStorage.setItem('yorubay-device-voice-v1',JSON.stringify({[JSON.stringify(['voice-test','a'])]:{language:'ja-JP',voiceURI:'ja',rate:.9,pitch:1,volume:1}}));
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}],threads:[{id:'group-ab',name:'AB 群組',participants:['a','b'],messages:[{from:'them',senderId:'a',text:'おやすみ。'},{from:'me',text:'玩家文字'},{from:'them',senderId:'c',text:'其他成員'}]}]};
   App.renderChatShell(false);
 });
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:'AB 群組'}).click();
 const play=page.getByRole('button',{name:'朗讀角色訊息（裝置）'});
 await expect(play).toHaveCount(0);
 await expect(page.locator('.bp-thread .bp-message-summary')).toHaveCount(1);
 await page.locator('.bp-thread .bp-message-summary').click();
 await expect(play).toHaveCount(1);
 await expect(page.locator('.bp-thread [data-voice-phone-play]')).toHaveCount(1);
 await expect(page.getByRole('button',{name:'停止朗讀',exact:true})).toHaveCount(0);
 await play.click();
 await expect.poll(()=>page.evaluate(()=>window.__voiceCalls)).toEqual([{text:'おやすみ。',lang:'ja-JP',rate:.9,voice:'ja'}]);
 await expect(page.locator('.bp-thread [data-voice-phone-play]')).toHaveCount(1);
 await page.getByRole('button',{name:'停止朗讀',exact:true}).click();
 await expect(play).toBeVisible();
 await play.click();
 await expect.poll(()=>page.evaluate(()=>window.__voiceCalls.length)).toBe(2);
 await page.evaluate(()=>window.__lastUtterance.onend());
 await expect(play).toBeVisible();
 await expect(page.getByRole('button',{name:'停止朗讀',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'關閉手機'}).click();
});

async function startDesktopDictation(page) {
  await page.locator('#bao-desktop-composer-tools').click();
  await page.locator('#bao-chat-tool-drawer [data-tool-route="story-dictation"]').click();
}
for(const width of [320,390,834,1440])test('voice shortcut preserves composer geometry at '+width+'px',async({page})=>{
 await setup(page,width,true);
 const input=page.locator('#user-input');
 await input.fill('保留草稿');
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 const rect=await input.boundingBox();
 expect(rect.width).toBeGreaterThanOrEqual(width<=820 ? width*.45 : 200);
 const mic=page.locator('#yoru-voice-mic');
 if(width<=820){
   await expect(mic).toBeHidden();
   await page.locator('#bao-mobile-composer-tools').click();
   const drawer=page.locator('#bao-chat-tool-drawer');
   await expect(drawer.getByRole('button',{name:'語音輸入',exact:true})).toHaveCount(0);
   await expect(input).toHaveValue('保留草稿');
 }else{
   let confirmations=0;
   page.on('dialog',async dialog=>{confirmations++;await dialog.accept();});
   await expect(mic).toBeHidden();await startDesktopDictation(page);
   await expect(input).toHaveValue('保留草稿\n今天好累');
   await startDesktopDictation(page);
   await expect(input).toHaveValue('保留草稿\n今天好累\n今天好累');
   expect(confirmations).toBe(1);
 }
 await expect(page.getByRole('dialog',{name:'角色語音與語音輸入'})).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('desktop dictation respects denied permission, cancellation and an edited draft',async({page})=>{
 await setup(page,1440,true);
 const input=page.locator('#user-input'),mic=page.locator('#yoru-voice-mic');
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 await input.fill('原稿');
 page.once('dialog',dialog=>dialog.dismiss());
 await startDesktopDictation(page);expect(await page.evaluate(()=>window.__recognitions)).toBe(0);
 // setup installs a configurable but non-writable property. Redefine it rather
 // than assigning to it, which silently retains the auto-finishing mock.
 await page.evaluate(()=>{
   window.__inlineRecognition=null;window.__inlineAborted=false;
   Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class{
     start(){window.__recognitions++;window.__inlineRecognition=this;window.__lateInlineResult=this.onresult;window.__lateInlineEnd=this.onend;}
     stop(){this.onend?.();}
     abort(){window.__inlineAborted=true;}
   }});
 });
 page.once('dialog',dialog=>dialog.accept());
 await startDesktopDictation(page);await expect.poll(()=>page.evaluate(()=>!!window.__inlineRecognition)).toBe(true);
 await expect(mic).toHaveAttribute('aria-pressed','true');
 await page.keyboard.press('Escape');
 await expect(mic).toHaveAttribute('aria-pressed','false');
 expect(await page.evaluate(()=>window.__inlineAborted)).toBe(true);
 await startDesktopDictation(page);await expect(mic).toHaveAttribute('aria-pressed','true');
 await input.fill('玩家修改');
 await expect(mic).toHaveAttribute('aria-pressed','false');
 await page.evaluate(()=>{window.__lateInlineResult?.({results:[{isFinal:true,0:{transcript:'不可覆蓋'}}]});window.__lateInlineEnd?.();});
 await expect(input).toHaveValue('玩家修改');
 await startDesktopDictation(page);await page.evaluate(()=>{window.__inlineRecognition.onerror?.({error:'not-allowed'});});
 await expect(mic).toHaveAttribute('aria-pressed','false');
 await expect(input).toHaveValue('玩家修改');
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
});

test('quick BYOK TTS reuses saved role settings and requires per-request consent',async({page})=>{
 await setup(page,390,true);
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 const wav=Buffer.alloc(44+1600);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);
 let requests=0;
 await page.route('https://tts.example.invalid/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   requests++;expect(route.request().postDataJSON()).toEqual({model:'player-tts',voice:'role-voice',input:'要一起點嗎？',speed:1,response_format:'mp3'});
   await route.fulfill({headers:{...headers,'content-type':'audio/wav'},body:wav});
 });
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 const openQuick=async()=>{
   await page.getByRole('button',{name:'角色語音設定',exact:true}).click();
   await d.getByRole('button',{name:'自訂角色配音（BYOK）',exact:true}).click();
   await expect(d.getByRole('heading',{name:'自訂角色配音',exact:true})).toBeVisible();
 };
 await openQuick();
 await expect(d.getByLabel('配音來源')).toHaveValue('custom');
 await expect(d.getByLabel('配音角色')).toHaveValue('voice-test');
 await expect(d.getByLabel('實際配音台詞（可編輯／貼上翻譯）')).toHaveValue('要一起點嗎？');
 await d.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');
 await d.getByLabel('TTS 模型 ID').fill('player-tts');
 await d.getByLabel('TTS 聲線 ID').fill('role-voice');
 await d.getByRole('button',{name:'保存自訂 TTS 與角色聲線'}).click();
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 await openQuick();
 await expect(d.getByLabel('TTS 接口網址')).toHaveValue('https://tts.example.invalid/v1/audio/speech');
 await expect(d.getByLabel('TTS 聲線 ID')).toHaveValue('role-voice');
 await expect(d.getByLabel('TTS API Key（選填）')).toHaveValue('');
 const consent=d.getByLabel('我同意將本次確認的台詞傳至指定 TTS 接口，可能收費');
 await expect(consent).not.toBeChecked();
 const generate=d.getByRole('button',{name:'生成確認的台詞'});
 await generate.click();expect(requests).toBe(0);
 await consent.check();await generate.click();
 await expect(d.locator('p[role="status"]')).toContainText('語音已生成');
 expect(requests).toBe(1);
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
});


for(const cache of [false,true])test('shared BYOK voice is authorized once and used in story and Phone, replay cache='+cache,async({page})=>{
 await page.addInitScript(()=>{window.__sharedAudio=[];window.Audio=class{constructor(src){this.src=src;}play(){window.__sharedAudio.push(this);return Promise.resolve();}pause(){}removeAttribute(){this.src='';}load(){}};});
 await setup(page,390,true);
 const before=await page.evaluate(cache=>{
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'角色',contacts:[{id:'voice-test',name:'角色'},{id:'b',name:'B'}],threads:[{id:'private',name:'角色私訊',participants:['voice-test'],messages:[{from:'them',senderId:'voice-test',text:'手機晚安。'}]},{id:'group',name:'角色群聊',participants:['voice-test','b'],messages:[{from:'them',senderId:'voice-test',text:cache?'手機晚安。':'群聊晚安。'},{from:'them',senderId:'b',text:'未設定聲線。'},{from:'me',text:'玩家文字'}]}]};
   localStorage.setItem('yorubay-custom-voice-v1',JSON.stringify({['tts:'+JSON.stringify('voice-test')]:{endpoint:'https://tts.example.invalid/v1/audio/speech',model:'player-tts',speed:1,voices:[['voice-test','role-voice']]}}));
   App.renderChatShell(false);return JSON.stringify(Chat.messages);
 },cache);
 const calls=[];await page.route('https://tts.example.invalid/**',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   expect(route.request().headers().authorization).toBe('Bearer SHARED-PRIVATE');calls.push(route.request().postDataJSON());
   await route.fulfill({headers:{...headers,'content-type':'audio/wav'},body:voiceWav()});
 });
 if(!cache){
   await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOStoryVoice.openPersonalTTS);
   await page.evaluate(()=>App.showView('me'));
   await page.locator('#me-view [data-bao-player-action="services"]').click();
   await page.locator('[data-bao-personal-tts]').click();
   const settings=page.locator('#bao-personal-tts');
   await settings.getByLabel('TTS 接口網址').fill('https://tts.example.invalid/v1/audio/speech');
   await settings.getByLabel('TTS 模型 ID').fill('player-tts');
   await settings.getByLabel('TTS API Key（選填）').fill('SHARED-PRIVATE');
   await settings.getByRole('button',{name:'保存 TTS 接口設定'}).click();
   await expect(settings).toHaveCount(0);expect(calls).toHaveLength(0);
   await page.evaluate(()=>{App.showView('chat');App.renderChatShell(false)});
 }
 await page.getByRole('button',{name:'角色語音設定',exact:true}).click();
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await d.getByText('使用已保存的自訂聲線（BYOK）',{exact:true}).click();
 const enable=d.getByRole('button',{name:'啟用共用自訂聲線'});
 await enable.click();expect(calls).toHaveLength(0);
 if(cache)await d.getByLabel('TTS API Key（選填）').fill('SHARED-PRIVATE');
 else{await expect(d.getByLabel('使用本頁 TTS 金鑰')).toBeChecked();await expect(d.getByLabel('TTS API Key（選填）')).toHaveValue('');}
 await d.getByLabel('我同意本章節故事及手機私訊／群聊的已選角色文字送至上述 TTS 接口，可能收費').check();
 if(cache)await d.getByLabel('本章節暫存已播放的自訂語音，重播不重新生成（最多 8 段／16 MiB，授權失效即清除）').check();
 await enable.click();await expect(d.locator('p[role="status"]')).toContainText('尚未送出請求');
 expect(calls).toHaveLength(0);await d.getByRole('button',{name:'關閉',exact:true}).click();
 await page.getByRole('button',{name:'開啟自動配音',exact:true}).click();
 await expect(page.getByRole('button',{name:'關閉自動配音',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'關閉自動配音',exact:true}).click();
 await expect(page.getByRole('button',{name:'播放角色台詞（自訂）'})).toBeVisible();expect(calls).toHaveLength(0);
 // Using the microphone must pause playback without losing the same chapter grant.
 await page.evaluate(()=>BAOStoryVoice.open());
 await d.getByLabel('我同意使用瀏覽器語音辨識服務').check();
 await d.getByRole('button',{name:'開始語音辨識'}).click();
 await expect(d.getByLabel('辨識文字預覽（可修改）')).toHaveValue('今天好累');
 await d.getByRole('button',{name:'關閉',exact:true}).click();
 await expect(page.getByRole('button',{name:'播放角色台詞（自訂）'})).toBeVisible();expect(calls).toHaveLength(0);
 await page.getByRole('button',{name:'播放角色台詞（自訂）'}).click();
 await expect.poll(()=>calls.length).toBe(1);expect(calls[0].input).toBe('要一起點嗎？');
 await expect.poll(()=>page.evaluate(()=>window.__sharedAudio.length)).toBe(1);
 await page.evaluate(()=>window.__sharedAudio[0].onended());
 await expect.poll(()=>calls.length).toBe(2);expect(calls[1].input).toBe('我想吃麵。');
 await expect.poll(()=>page.evaluate(()=>window.__sharedAudio.length)).toBe(2);
 await page.evaluate(()=>window.__sharedAudio[1].onended());
 if(cache){
   await page.getByRole('button',{name:'播放角色台詞（自訂）'}).click();
   await expect.poll(()=>page.evaluate(()=>window.__sharedAudio.length)).toBe(3);expect(calls).toHaveLength(2);
   await page.evaluate(()=>window.__sharedAudio[2].onended());
   await expect.poll(()=>page.evaluate(()=>window.__sharedAudio.length)).toBe(4);expect(calls).toHaveLength(2);
   await page.evaluate(()=>window.__sharedAudio[3].onended());
 }
 async function enter(name){await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();}
 await enter('角色私訊');await page.locator('.bp-thread .bp-message-summary').click();
 await page.getByRole('button',{name:'朗讀角色訊息（自訂）'}).click();
 await expect.poll(()=>calls.length).toBe(3);expect(calls[2].input).toBe('手機晚安。');
 if(cache){
   await expect.poll(()=>page.evaluate(()=>window.__sharedAudio.length)).toBe(5);
   await page.evaluate(()=>window.__sharedAudio.at(-1).onended());
   await page.getByRole('button',{name:'朗讀角色訊息（自訂）'}).click();
   await expect.poll(()=>page.evaluate(()=>window.__sharedAudio.length)).toBe(6);expect(calls).toHaveLength(3);
   await page.evaluate(()=>window.__sharedAudio.at(-1).onended());
 }
 await page.getByRole('button',{name:'關閉手機'}).click();
 await enter('角色群聊');const plays=page.locator('.bp-thread [data-voice-phone-play]');
 await expect(page.getByRole('button',{name:'朗讀角色訊息（自訂）'})).toHaveCount(0);
 for(const summary of await page.locator('.bp-thread .bp-message-summary').all())await summary.click();
 await expect(page.getByRole('button',{name:'朗讀角色訊息（自訂）'})).toHaveCount(2);
 await expect(plays).toHaveCount(2);await plays.first().click();await expect.poll(()=>calls.length).toBe(4);expect(calls[3].input).toBe(cache?'手機晚安。':'群聊晚安。');
 await plays.nth(1).click();expect(calls).toHaveLength(4);
 await page.locator('.bp-conversation-more > summary').click();
 await page.locator('#bao-phone-stage').getByRole('button',{name:'角色語音設定',exact:true}).click();
 await d.getByRole('button',{name:'使用裝置聲線'}).click();await d.getByRole('button',{name:'關閉',exact:true}).click();
 await expect(page.getByRole('button',{name:'朗讀角色訊息（裝置）'})).toHaveCount(2);
 expect(calls.every(c=>c.voice==='role-voice'&&c.model==='player-tts')).toBe(true);
 await page.getByRole('button',{name:'關閉手機'}).click();
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('SHARED-PRIVATE');
});


test('NPC chooses a Phone voice message in the existing story turn and playback remains player initiated',async({page})=>{
 await setup(page,390);
 const before=await page.evaluate(()=>{
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[{id:'private-a',name:'A 私訊',participants:['a'],messages:[]},{id:'group-ab',name:'AB 群聊',participants:['a','b'],messages:[]}]};
   localStorage.setItem('yorubay-device-voice-v1',JSON.stringify({[JSON.stringify(['voice-test','a'])]:{language:'ja-JP',voiceURI:'ja',rate:.9,pitch:1,volume:1}}));
   Chat.add('user','我繼續看書。');
   const Core=BAOPhoneStoryCore;
   const reply=Chat.add('assistant','手機亮了一下。'+Core.OPEN+JSON.stringify({threads:[{id:'private-a',messages:[{from:'them',senderId:'a',kind:'voice',text:'おやすみ。'},{from:'them',senderId:'a',text:'普通文字'}]},{id:'group-ab',messages:[{from:'them',senderId:'a',kind:'voice',text:'また明日。'}]}]})+Core.CLOSE);
   App.renderChatShell(false);App.saveStory(false);
   return {text:reply.content,messages:JSON.stringify(Chat.messages),patch:reply.phonePatch};
 });
 expect(before.text).toBe('手機亮了一下。');expect(before.patch.threads[0].messages[0].kind).toBe('voice');
 const requests=[];await page.route(/https:\/\/(?:text|tts)\.example\.invalid\//,route=>{requests.push(route.request().url());return route.abort();});
 async function enter(name){await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();}
 await enter('A 私訊');await expect(page.locator('[data-voice-message]')).toHaveCount(1);await expect(page.locator('[data-voice-message]')).toContainText('おやすみ。');
 await expect(page.locator('.bp-voice-transcript')).toHaveJSProperty('open',false);
 await page.locator('.bp-voice-transcript summary').click();await expect(page.locator('.bp-voice-transcript div')).toBeVisible();
 expect(await page.evaluate(()=>window.__voiceCalls)).toEqual([]);
 await page.getByRole('button',{name:'播放語音訊息（裝置）'}).click();
 await expect.poll(()=>page.evaluate(()=>window.__voiceCalls)).toEqual([{text:'おやすみ。',lang:'ja-JP',rate:.9,voice:'ja'}]);
 await page.getByRole('button',{name:'關閉手機'}).click();await enter('AB 群聊');
 await expect(page.locator('[data-voice-message]')).toHaveCount(1);await expect(page.locator('[data-voice-message]')).not.toContainText('おやすみ。');
 await page.getByRole('button',{name:'播放語音訊息（裝置）'}).click();
 await expect.poll(()=>page.evaluate(()=>window.__voiceCalls.length)).toBe(2);
 expect(await page.evaluate(()=>window.__voiceCalls.at(-1).text)).toBe('また明日。');
 await page.getByRole('button',{name:'關閉手機'}).click();
 expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before.messages);expect(requests).toEqual([]);
});


test('unconfigured phone call does not request audio, model or credentials and group calls stay unavailable',async({page})=>{
 await setup(page,390);
 await page.evaluate(()=>{
   localStorage.removeItem('yorubay-personal-realtime-v1');
   localStorage.removeItem('yorubay-personal-realtime-consent-v1');
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[{id:'private-a',name:'A 私訊',participants:['a'],messages:[]},{id:'group-ab',name:'AB 群聊',participants:['a','b'],messages:[]}]};
   App.renderChatShell(false);
 });
 let requests=0;
 await page.route('https://text.example.invalid/**',route=>{requests++;return route.abort();});
 await page.route('https://api.openai.com/v1/realtime/**',route=>{requests++;return route.abort();});
 async function enter(name){await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();}
 await enter('A 私訊');await page.getByRole('button',{name:'開始角色語音通話'}).click();
 const d=page.getByRole('dialog',{name:'角色語音通話'});await expect(d).toBeVisible();
 await expect(d.getByLabel('一次性短效憑證 JSON')).toHaveCount(0);
 await expect(d.getByRole('button',{name:'即時通話',exact:true})).toHaveCount(0);
 await expect(d.getByRole('button',{name:'按住說話',exact:true})).toBeHidden();
 await d.getByRole('button',{name:'掛斷'}).click();await expect(d).toHaveCount(0);expect(requests).toBe(0);
 await page.getByRole('button',{name:'關閉手機'}).click();await enter('AB 群聊');await expect(page.getByRole('button',{name:'開始角色語音通話'})).toHaveCount(0);
});


for(const width of [320,360,390,430,1440])test('unconfigured call closes and keeps narrow controls reachable at '+width,async({page})=>{
 await setup(page,width);
 if(width===320)await page.setViewportSize({width,height:568});
 await page.evaluate(()=>{
   window.__abortedRecognition=0;
   Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class{start(){window.__recognitions++;window.__callResult=this.onresult;window.__callEnd=this.onend;}stop(){this.onend?.();}abort(){window.__abortedRecognition++;}}});
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A',avatar:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg=='}],threads:[{id:'private-a',name:'A 私訊',participants:['a'],messages:[]}]};App.renderChatShell(false);
 });
 let requests=0;await page.route('https://text.example.invalid/**',route=>{requests++;return route.abort();});
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:'A 私訊'}).click();
 await page.getByRole('button',{name:'開始角色語音通話'}).click();const d=page.getByRole('dialog',{name:'角色語音通話'});
 await expect(d).toBeVisible();await expect(d.getByRole('button',{name:'掛斷'})).toBeVisible();
 const geometry=await d.evaluate(n=>({w:n.clientWidth,sw:n.scrollWidth,hang:n.querySelector('.yoru-call-hangup').getBoundingClientRect().height}));expect(geometry.sw).toBeLessThanOrEqual(geometry.w+1);expect(geometry.hang).toBeGreaterThanOrEqual(44);
 await expect(d.locator('.yoru-call-transcript')).not.toHaveAttribute('open','');
 await expect(d.locator('.yoru-call-avatar img')).toHaveAttribute('src',await page.evaluate(()=>App.activeCharacter.phone_ui.contacts[0].avatar));
 await page.screenshot({path:'test-results/phone-call-initial-'+width+'.png',animations:'disabled'});
 await expect(d.getByRole('button',{name:'按住說話',exact:true})).toBeHidden();
 // Scrolling must not move the hangup target.
 const hit=await d.evaluate(n=>{const body=n.querySelector('.yoru-call-body'),button=n.querySelector('.yoru-call-hangup');const before=button.getBoundingClientRect();body.scrollTop=body.scrollHeight;const after=button.getBoundingClientRect();return {delta:Math.abs(after.top-before.top),hit:button.contains(document.elementFromPoint(after.x+after.width/2,after.y+after.height/2))};});
 expect(hit.delta).toBeLessThanOrEqual(1);expect(hit.hit).toBe(true);
 if(width===360)await page.goBack();
 else if(width===430)await page.keyboard.press('Escape');
 else await d.getByRole('button',{name:'掛斷'}).click();
 await expect(d).toHaveCount(0);
 await expect(page.getByRole('button',{name:'開始角色語音通話'})).toBeFocused();
 await expect(page.locator('.bp-chat-page')).toBeVisible();
 expect(await page.evaluate(()=>window.__abortedRecognition)).toBe(0);expect(requests).toBe(0);
});

for(const width of [320,834,1440])test('one-tap realtime uses saved permission and closes scoped mock transport at '+width,async({page})=>{
 await setup(page,width);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[
     {id:'private-a',name:'A 私訊',participants:['a'],messages:[{from:'them',senderId:'a',text:'只屬於 A 的訊息'}]},
     {id:'private-b',name:'B 私訊',participants:['b'],messages:[{from:'them',senderId:'b',text:'PRIVATE_B_ONLY'}]}]};
   if(Chat.messages.length===1){Chat.add('user','前一輪');Chat.add('assistant','新回覆。');}
   GameState.current.npcs.find(n=>n.name==='A').personality='A_CALL_PERSONALITY';
   App.activeCharacter.initial_state={...App.activeCharacter.initial_state,npcs:[{name:'A',personality:'A_AUTHORED_PERSONALITY',speech_style:'A_AUTHORED_VOICE'},{name:'B',personality:'B_AUTHORED_PRIVATE'}]};
   GameState.current.npcs.find(n=>n.name==='B').personality='B_CALL_PRIVATE';
   GameState.current.location='PLAYER_LOCATION_PRIVATE';GameState.current.time='09:20';BAOWorldClock.ensureState(true);
   App.activeCharacter.system_prompt='AUTHOR_PROMPT_PRIVATE';
   App.renderChatShell(false);
   window.__rt={connect:0,close:0,muted:true,interrupt:0,auth:null,instructions:''};
   const track={kind:'audio',enabled:true,stop(){window.__rt.close++;},addEventListener(){},removeEventListener(){}};
   const stream={getAudioTracks:()=>[track],getTracks:()=>[track]};
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.__rt.connect++;return stream;}}});
   const dc={readyState:'open',close(){},send(raw){const e=JSON.parse(raw);
     if(e.type==='session.update'){window.__rt.instructions=e.session.instructions;queueMicrotask(()=>dc.onmessage?.({data:JSON.stringify({type:'session.updated',session:{...e.session,model:'fixture-realtime'}})}));}
     if(e.type==='response.cancel')window.__rt.interrupt++;
   }};
   window.__rtEmit=e=>dc.onmessage?.({data:JSON.stringify(e)});
   window.__rtTrack=track;
   Object.defineProperty(window,'RTCPeerConnection',{configurable:true,value:class{
     connectionState='connected';addTrack(){}createDataChannel(){return dc;}async createOffer(){return {type:'offer',sdp:'v=0 offer'};}async setLocalDescription(){}async setRemoteDescription(){dc.onopen();}close(){}
   }});
 });
 let requests=0,issuerRequests=0;
 {
   await page.evaluate(()=>{const config=JSON.stringify({endpoint:'https://issuer.example.invalid/call',model:'fixture-realtime'});localStorage.setItem('yorubay-personal-realtime-v1',config);localStorage.setItem('yorubay-personal-realtime-consent-v1',config);});
   await page.route('https://issuer.example.invalid/call',route=>{
     const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
     if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
     issuerRequests++;
     expect(route.request().postDataJSON()).toEqual({model:'fixture-realtime'});
     return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify({value:'ek_fixture123456789',expires_at:Math.floor(Date.now()/1000)+120,session:{type:'realtime',model:'fixture-realtime'}})});
   });
 }
 await page.route('https://api.openai.com/v1/realtime/calls',route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   requests++;expect(route.request().headers().authorization).toBe('Bearer ek_fixture123456789');
   return route.fulfill({status:200,body:'v=0 answer',headers});
 });
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:'A 私訊'}).click();
 await page.getByRole('button',{name:'開始角色語音通話'}).click();const d=page.getByRole('dialog',{name:'角色語音通話'});
 await expect(d.getByRole('button',{name:'靜音',exact:true})).toBeVisible();
 await expect(d.getByRole('button',{name:'按住說話',exact:true})).toBeHidden();
 await expect(d.getByLabel('即時通話上下文（送出前可檢查）')).toHaveCount(0);
 await expect(d.getByLabel('一次性短效憑證 JSON')).toHaveCount(0);
 const before=await page.evaluate(()=>JSON.stringify(Chat.messages));
 await expect.poll(()=>page.evaluate(()=>window.__rtTrack.enabled)).toBe(true);
 expect(requests).toBe(1);expect(issuerRequests).toBe(1);
 await expect(d.getByLabel('暫存通話逐字稿')).toBeHidden();
 await expect(d.getByRole('button',{name:'送出這句話'})).toBeHidden();
 expect(await page.evaluate(()=>window.__rt.instructions)).toContain('A_CALL_PERSONALITY');expect(await page.evaluate(()=>window.__rt.instructions)).not.toMatch(/PRIVATE_B_ONLY|B_CALL_PRIVATE|B_AUTHORED_PRIVATE|PLAYER_LOCATION_PRIVATE|AUTHOR_PROMPT_PRIVATE/);
 await d.getByRole('button',{name:'靜音',exact:true}).click();
 expect(await page.evaluate(()=>window.__rtTrack.enabled)).toBe(false);
 await d.getByRole('button',{name:'取消靜音'}).click();
 expect(await page.evaluate(()=>window.__rtTrack.enabled)).toBe(true);
 await page.evaluate(()=>{
   const emit=window.__rtEmit;
   emit({type:'input_audio_buffer.committed',item_id:'u1'});
   emit({type:'conversation.item.input_audio_transcription.completed',item_id:'u1',transcript:'晚安'});
   emit({type:'response.created',response:{id:'r0'}});emit({type:'output_audio_buffer.started',response_id:'r0'});
   emit({type:'response.output_audio_transcript.done',item_id:'i0',response_id:'r0',transcript:'完整台詞'});
   emit({type:'response.done',response:{id:'r0',status:'completed'}});emit({type:'output_audio_buffer.stopped',response_id:'r0'});
   emit({type:'response.created',response:{id:'r1'}});emit({type:'output_audio_buffer.started',response_id:'r1'});
   emit({type:'response.output_audio_transcript.done',item_id:'i1',response_id:'r1',transcript:'測試台詞'});
 });
 await expect(d).toContainText('對方正在說話');
 await page.screenshot({path:'test-results/phone-realtime-connected-'+width+'.png',animations:'disabled'});
 await expect(d.getByLabel('暫存通話逐字稿')).toBeHidden();
 await d.getByRole('button',{name:'字幕',exact:true}).click();
 await expect(d.getByLabel('暫存通話逐字稿')).toContainText('測試台詞');
 await d.getByRole('button',{name:'字幕',exact:true}).click();
 await expect(d.getByLabel('暫存通話逐字稿')).toBeHidden();
 await d.getByRole('button',{name:'打斷角色'}).click();expect(await page.evaluate(()=>window.__rt.interrupt)).toBe(1);
 if(width===1440){
   await page.evaluate(()=>{Chat.messages.at(-1).content+='（已修訂）';});
   await expect(d).toContainText('即時通話已停止');
   expect(await page.evaluate(()=>window.__rt.close)).toBe(1);
 }
 if(width===834){
   await d.getByRole('button',{name:'掛斷'}).click();
   await expect(d.getByRole('button',{name:'確認並保存通話紀錄'})).toBeVisible();
   await page.evaluate(()=>{Chat.messages[0].activeVariant=1;});
   await expect(d.getByText('故事或角色內容已變更，這次通話紀錄不能保存至目前故事。')).toBeVisible();
   await expect(d.getByRole('button',{name:'確認並保存通話紀錄'})).toBeHidden();
   await expect(d.getByRole('button',{name:'確認並帶回故事草稿'})).toBeHidden();
   expect(await page.evaluate(()=>GameState.current.phoneCallRecaps||[])).toEqual([]);
   await d.getByRole('button',{name:'返回',exact:true}).click();
 }else if(width===320){
   await d.getByRole('button',{name:'掛斷'}).click();
   const review=d.getByLabel('確認通話紀錄（可修改）');
   await expect(review).toHaveValue('玩家：晚安\n角色：完整台詞');
   await review.fill('玩家確認：明天共進晚餐。');
   await d.getByLabel('後續與此角色單獨互動時可帶入原故事模型（原模型可能計費）').check();
   await d.getByText('選配：將通話約定加入既有 NPC 日程',{exact:true}).click();
   await d.getByLabel('約定原文（從確認紀錄複製）').fill('未確認約定');
   await d.getByLabel('幾個故事分鐘後').fill('60');
   await expect(d.getByRole('button',{name:'確認並保存通話紀錄'})).toBeDisabled();
   await d.getByLabel('約定原文（從確認紀錄複製）').fill('明天共進晚餐');
   await d.getByRole('button',{name:'確認並保存通話紀錄'}).click();
   await expect(d).toContainText('通話紀錄及待判定日程已確認保存到本機，未呼叫額外模型。',{timeout:20000});
   expect(await page.evaluate(async()=>{
     const refs=BAOStoryLibrary.refs(),stored=await BAOStoryLibrary.reconstruct(refs.storyId,refs.chapterId);
     const rows=stored.state.phoneCallRecaps;
     const target={threadId:'private-a',senderId:'a'};
     return {text:rows[0].text,count:rows.length,match:(await BAOStoryRealtimeVoice.recentRecaps(rows,Chat.messages,target)).length,
       other:(await BAOStoryRealtimeVoice.recentRecaps(rows,Chat.messages,{threadId:'private-b',senderId:'b'})).length,
       secret:JSON.stringify(rows).includes('ek_fixture'),inPrompt:App.buildSystemPrompt().includes(rows[0].text),
       schedules:stored.state.npcTimeline.schedules.map(s=>({text:s.text,status:s.status,kind:s.kind,due:s.due,source:s.callSource.id===rows[0].id}))};
   })).toEqual({text:'玩家確認：明天共進晚餐。',count:1,match:1,other:0,secret:false,inPrompt:false,schedules:[{text:'明天共進晚餐',status:'scheduled',kind:'decision',due:60,source:true}]});
   const scopeChecks=await page.evaluate(()=>{
     const row=GameState.current.phoneCallRecaps[0],P=BAOPhoneStoryCore;
     return {
       sameCall:BAOPhoneUI.callScheduleTarget(row,P.callPrefix('private-a','a')+'晚安'),
       otherCall:BAOPhoneUI.callScheduleTarget(row,P.callPrefix('private-b','b')+'晚安'),
       sameDM:BAOPhoneUI.callScheduleTarget(row,'【KakaoTalk｜對 A 私訊 發送訊息｜聊天室 ID：private-a】晚安'),
       otherDM:BAOPhoneUI.callScheduleTarget(row,'【KakaoTalk｜對 B 私訊 發送訊息｜聊天室 ID：private-b】晚安'),
       recap:BAOPhoneUI.callScheduleTarget(row,P.recapPrefix('private-a','a')+'確認紀錄'),
       ordinary:BAOPhoneUI.callScheduleTarget(row,'晚安')
     };
   });
   expect(scopeChecks).toEqual({sameCall:true,otherCall:false,sameDM:true,otherDM:false,recap:false,ordinary:false});
   const recall=await page.evaluate(async()=>{
     const owner=GameState.current,card=App.activeCharacter,config=App.config,messages=Chat.messages;
     const args={owner,card,config,messages,input:'繼續',audience:['A']};
     const mixed=await BAOPhoneUI.storyCallRecall({...args,audience:['A','B']});
     const other=await BAOPhoneUI.storyCallRecall({...args,audience:['B']});
     const direct=await BAOPhoneUI.storyCallRecall({...args,audience:[],input:BAOPhoneStoryCore.callPrefix('private-a','a')+'晚安'});
     return {mixed,other,direct:direct?.text};
   });
   expect(recall).toEqual({mixed:null,other:null,direct:'玩家確認：明天共進晚餐。'});
   await d.getByRole('button',{name:'確認並帶回故事草稿'}).click();
   await expect(page.locator('#user-input')).toHaveValue('【KakaoTalk 已結束即時通話紀錄｜對象：["private-a","a"]】玩家確認：明天共進晚餐。');
   expect(await page.evaluate(()=>JSON.stringify(Chat.messages))).toBe(before);
 }else{
   await expect(d.getByRole('button',{name:'確認並帶回故事草稿'})).toBeHidden();
   await d.getByRole('button',{name:'返回',exact:true}).click();
 }
 await expect(d).toHaveCount(0);
 expect(await page.evaluate(()=>window.__rt.close)).toBe(1);
 expect(requests).toBe(1);
});


test('confirmed call and schedule survive current checkpoint, branch isolation and portable story backup',async({page})=>{
 await setup(page,390);
 const outcome=await page.evaluate(async()=>{
   const L=BAOStoryLibrary,R=BAOStoryRealtimeVoice,T=BAONPCTimeline,B=BAOStoryBackup;
   const refs=L.refs(),early=Chat.messages.at(-1).id;
   const actor=GameState.current.npcs.find(n=>n.name==='A');
   BAOWorldClock.ensureState(true);
   App.saveStory(false);
   if(!await BAOStorageWriteGuard.whenIdle()||!await L.flush(refs.storyId))throw Error('early checkpoint not saved');
   Chat.add('user','晚安');Chat.add('assistant','A 接起電話。');
   const after=await R.recapAnchor(Chat.messages),target={threadId:'private-a',senderId:'a'};
   const identity={kind:'npc',id:actor.npc_id,name:actor.name};
   const row=R.recapRecord({version:1,id:'recap-'+crypto.randomUUID(),...target,text:'確認：共進晚餐。另一段私人談話',after,createdAt:new Date().toISOString(),storyActor:identity,callSchedule:{actor:identity,text:'共進晚餐',inMinutes:60}});
   GameState.current.phoneCallRecaps=R.appendRecap(undefined,row);
   const task=T.scheduleFromRecap(row);if(!task)throw Error('schedule fixture rejected');
   App.saveStory(false);
   if(!await BAOStorageWriteGuard.whenIdle()||!await L.flush(refs.storyId))throw Error('call checkpoint not saved');
   const late=await L.createBranch(after.id,'通話後分支');
   L.adoptRefs({_library:refs});
   const older=await L.createBranch(early,'通話前分支');
   L.adoptRefs({_library:refs});
   const portable=await B.buildBundle(refs.storyId);
   const imported=await B.importBundle(portable);
   L.adoptRefs({_library:refs});
   const restored=await L.reconstruct(imported.storyId,imported.chapterMap[refs.chapterId]);
   const restoredEarly=await L.reconstruct(imported.storyId,imported.chapterMap[older._library.chapterId]);
   const restoredLate=await L.reconstruct(imported.storyId,imported.chapterMap[late._library.chapterId]);
   const count=async payload=>(await R.recentRecaps(payload.state.phoneCallRecaps,payload.chat.messages,target)).length;
   const exact=payload=>JSON.stringify(payload.state.npcTimeline.schedules.find(s=>s.callSource?.id===row.id))===JSON.stringify(task);
   const before=await L.reconstruct(refs.storyId,refs.chapterId);
   const removed=await L.deleteStory(imported.storyId);
   const original=await L.reconstruct(refs.storyId,refs.chapterId);
   return {early:await count(older),late:await count(late),restored:await count(restored),restoredEarly:await count(restoredEarly),restoredLate:await count(restoredLate),
     lateTask:exact(late),restoredTask:exact(restored),restoredLateTask:exact(restoredLate),earlyTask:!!older.state.npcTimeline?.schedules?.some(s=>s.callSource?.id===row.id),
     distinct:imported.storyId!==refs.storyId,removed,originalUnchanged:JSON.stringify(before)===JSON.stringify(original),secret:JSON.stringify(portable).includes('TEXT-PRIVATE'),author:portable.chapters.some(c=>!!c.payload.character)};
 });
 expect(outcome).toEqual({early:0,late:1,restored:1,restoredEarly:0,restoredLate:1,lateTask:true,restoredTask:true,restoredLateTask:true,earlyTask:false,distinct:true,removed:true,originalUnchanged:true,secret:false,author:false});
});


test('acquired private phone voice plays only the chosen owner locally, stops on exit and respects rollback',async({page})=>{
 await setup(page,320);
 const requests=[];await page.route(/https:\/\/(?:text|tts)\.example\.invalid\//,route=>{requests.push(route.request().url());return route.abort();});
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[]};
   localStorage.setItem('yorubay-device-voice-v1',JSON.stringify({[JSON.stringify(['voice-test','a'])]:{language:'ja-JP',voiceURI:'ja',rate:.9,pitch:1,volume:1}}));
   const P=BAOPhoneStoryCore;
   const a={ownerId:'a',ownerName:'A',id:'v1',kind:'voice',text:'おやすみ。',quote:'A 用自己的手機錄下一段語音留言。'};
   const b={ownerId:'b',ownerName:'B',id:'v1',kind:'voice',text:'OTHER_PRIVATE_VOICE',quote:'B 用自己的手機錄下一段語音留言。'};
   Chat.add('user','我繼續閱讀。');Chat.add('assistant',a.quote+b.quote+P.OPEN+JSON.stringify({privatePhoneUpdates:[a,b]})+P.CLOSE);
   App.renderChatShell(false);App.saveStory(false);window.__beforePrivateVoice=structuredClone(Storage.loadStory());
 });
 const openHome=async()=>{await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();};
 await openHome();
 await page.getByRole('button',{name:'探索角色手機',exact:true}).click();
 await expect(page.locator('.bp-app-page')).not.toContainText('おやすみ。');
 await expect(page.getByRole('button',{name:'播放語音（裝置）'})).toHaveCount(0);
 await page.getByRole('button',{name:'關閉手機'}).click();
 const before=await page.evaluate(()=>{
   const P=BAOPhoneStoryCore,a={ownerId:'a',ownerName:'A'};
   const access={...a,kinds:['voice'],quote:'你打開 A 的手機並取得語音留言。'};
   Chat.add('user',P.inspectionDraft(a,'peek'));Chat.add('assistant',access.quote+P.OPEN+JSON.stringify({privatePhoneAccess:[access]})+P.CLOSE);
   App.saveStory(false);return JSON.stringify(GameState.current.phoneUI);
 });
 await openHome();
 await page.getByRole('button',{name:'查看過的角色手機',exact:true}).click();
 await page.getByRole('button',{name:'A 的手機',exact:true}).click();
 await page.locator('.bp-revealed-apps').getByRole('button',{name:'訊息',exact:true}).click();
 await expect(page.locator('.bp-app-page')).toContainText('A · 訊息');
 await expect(page.locator('.bp-voice-transcript')).toHaveJSProperty('open',false);
 await expect(page.locator('.bp-app-page')).not.toContainText('OTHER_PRIVATE_VOICE');
 expect(await page.evaluate(()=>window.__voiceCalls)).toEqual([]);
 await page.getByRole('button',{name:'播放語音（裝置）',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__voiceCalls)).toEqual([{text:'おやすみ。',lang:'ja-JP',rate:.9,voice:'ja'}]);
 await page.getByRole('button',{name:'關閉手機'}).click();
 expect(await page.evaluate(()=>window.__lastUtterance.onend)).toBeNull();
 expect(await page.evaluate(()=>JSON.stringify(GameState.current.phoneUI))).toBe(before);
 await page.evaluate(()=>{Storage.restoreStory(window.__beforePrivateVoice);App.renderChatShell(false);App.showView('chat');});
 await openHome();await page.getByRole('button',{name:'探索角色手機',exact:true}).click();
 await expect(page.getByRole('button',{name:'A 的手機',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'播放語音（裝置）'})).toHaveCount(0);
 expect(requests).toEqual([]);
});


test('member Lantern speech uses existing role voice panel and explicit quote',async({page})=>{
 await setup(page,390);
 await page.waitForFunction(()=>window.BAOCreditsPilot);
 await page.evaluate(()=>{
   window.__hostedSpeechEvents=[];
   window.__hostedSpeechConfirm=false;
   const existing=window.BAOCreditsPilot;
   window.BAOCreditsPilot={...existing,
     refreshMediaAccess:async()=>({}),
     hostedSpeechModels:()=>[{provider:'openrouter',model:'example/speech',voices:['fixture']}],
     mediaQuote:async(kind,body)=>{
       window.__hostedSpeechEvents.push({phase:'quote',kind,body});
       return {model:body.model,max_microusd:5000,wallet_balance_microusd:10000};
     },
     confirmMedia:()=>window.__hostedSpeechConfirm,
     mediaExecute:async(kind,body,quote)=>{
       window.__hostedSpeechEvents.push({phase:'generate',kind,body,max:quote.max_microusd});
       return {audio:{mime:'audio/mpeg',data:'SUQzBA=='},usage:{charged_microusd:1500}};
     }
   };
 });
 await openVoice(page,390);
 const d=page.getByRole('dialog',{name:'角色語音與語音輸入'});
 await expect(d.getByLabel('配音來源').locator('option[value=lantern]')).toHaveCount(1);
 await expect(d.getByLabel('配音來源')).toHaveValue('lantern');
 await d.getByLabel('配音角色').selectOption('a');
 await expect(d.getByLabel('語音模型',{exact:true})).toHaveValue('example/speech');
 await expect(d.getByLabel('角色聲線',{exact:true})).toHaveValue('fixture');
 await expect(d.getByLabel('語音模型',{exact:true})).toBeHidden();
 await d.getByText('調整語音模型與聲線',{exact:true}).click();
 await expect(d.getByLabel('角色聲線',{exact:true})).toBeVisible();
 await d.getByText('調整語音模型與聲線',{exact:true}).click();
 await d.getByLabel('實際配音台詞（可編輯／貼上翻譯）').fill('晚安。');
 const generate=d.getByRole('button',{name:'確認費用並生成語音'});
 await generate.click();
 expect(await page.evaluate(()=>window.__hostedSpeechEvents)).toEqual([]);
 const consent=d.getByLabel('我同意將確認的台詞送至夜灣及 OpenRouter 取得語音，實際費用由燈火支付');
 await consent.check();await generate.click();
 await expect(d.locator('p[role=status]')).toContainText('未生成語音');
 expect(await page.evaluate(()=>window.__hostedSpeechEvents.map(e=>e.phase))).toEqual(['quote']);
 await page.evaluate(()=>window.__hostedSpeechConfirm=true);
 await consent.check();await generate.click();
 await expect.poll(()=>page.evaluate(()=>window.__hostedSpeechEvents.map(e=>e.phase))).toEqual(['quote','quote','generate']);
 expect(await page.evaluate(()=>window.__hostedSpeechEvents.at(-1))).toEqual({phase:'generate',kind:'speech_generation',
   body:{provider:'openrouter',model:'example/speech',voice:'fixture',input:'晚安。'},max:5000});
 await d.getByLabel('配音來源').selectOption('device');
 await expect(d.getByRole('button',{name:'播放確認的台詞'})).toBeVisible();
 expect(await page.evaluate(()=>window.__hostedSpeechEvents.length)).toBe(3);
});

test('explicit phone voice confirms Lantern charge and replays cached audio',async({page})=>{
 await setup(page,390);await page.waitForFunction(()=>window.BAOCreditsPilot);
 await page.evaluate(()=>{
   window.__phoneHostedEvents=[];window.__phoneConfirm=false;
   window.BAOCreditsPilot={...window.BAOCreditsPilot,hasAccountSession:()=>true,refreshMediaAccess:async()=>({}),
     hostedSpeechModels:()=>[{provider:'openrouter',model:'example/speech',voices:['fixture']}],
     mediaQuote:async(kind,body)=>{window.__phoneHostedEvents.push({phase:'quote',kind,body});return {model:body.model,max_microusd:5000,wallet_balance_microusd:10000};},
     confirmMedia:()=>window.__phoneConfirm,
     mediaExecute:async(kind,body)=>{window.__phoneHostedEvents.push({phase:'generate',kind,body});return {audio:{mime:'audio/mpeg',data:'SUQzBA=='},usage:{charged_microusd:1500}};}};
   window.confirm=()=>true;
   window.Audio=class{constructor(){window.__phoneAudio=this;}play(){return Promise.resolve();}pause(){}removeAttribute(){}load(){}};
   window.__phonePlay=()=>BAOStoryVoice.playPhoneMessage({senderId:'a',senderName:'A',text:'晚安。',target:{group:false,senderId:'a',threadId:'fixture'},active:()=>true,voiceMessage:true,replayIdentity:['message',1,'them','a','A','晚安。','20:00','voice']});
   window.__phonePlay();
 });
 await expect.poll(()=>page.evaluate(()=>window.__phoneHostedEvents.map(e=>e.phase))).toEqual(['quote']);
 await page.evaluate(()=>{window.__phoneConfirm=true;window.__phonePlay();});
 await expect.poll(()=>page.evaluate(()=>window.__phoneHostedEvents.map(e=>e.phase))).toEqual(['quote','quote','generate']);
 await expect.poll(()=>page.evaluate(()=>Boolean(window.__phoneAudio))).toBe(true);
 await page.evaluate(()=>{window.__phoneAudio.onended();window.__phonePlay();});
 await expect.poll(()=>page.evaluate(()=>Boolean(window.__phoneAudio.onended))).toBe(true);
 expect(await page.evaluate(()=>window.__phoneHostedEvents.map(e=>e.phase))).toEqual(['quote','quote','generate']);
 expect(await page.evaluate(()=>window.__voiceCalls)).toEqual([]);
});

for(const balance of [1000000,999999])test('member phone uses automatic managed route at balance '+balance,async({page})=>{
 await setup(page,390);
 await page.evaluate(balance=>{
   App.activeCharacter.phone_ui={enabled:true,userName:'旅人',contactName:'A',contacts:[{id:'a',name:'A'}],threads:[{id:'private-a',name:'A 私訊',participants:['a'],messages:[]}]};
   App.renderChatShell(false);
   const config=JSON.stringify({endpoint:'https://issuer.example.invalid/call',model:'fixture-realtime'});
   localStorage.setItem('yorubay-personal-realtime-v1',config);
   localStorage.setItem('yorubay-personal-realtime-consent-v1',config);
   window.__memberCall={mic:0,connect:0,cancel:0,close:0,stopped:0};
   const track={kind:'audio',enabled:true,stop(){window.__memberCall.stopped++;}};
   window.__memberTrack=track;
   const stream={getAudioTracks:()=>[track],getTracks:()=>[track]};
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.__memberCall.mic++;return stream;}}});
   Object.defineProperty(window,'RTCPeerConnection',{configurable:true,value:class{
     connectionState='connected';addTrack(){}createDataChannel(){throw Error('unexpected provider data channel');}
     async createOffer(){return {type:'offer',sdp:'v=0 offer'};}
     async setLocalDescription(){}async setRemoteDescription(){}
     close(){window.__memberCall.close++;}
   }});
   window.BAOCreditsPilot={...window.BAOCreditsPilot,hasAccountSession:()=>true,
     readAccountProfile:async()=>({membership:{active:true},wallet_balance_microusd:balance}),
     connectRealtimeCall:async({sdp,instructions})=>{
       window.__memberCall.connect++;window.__memberCall.sdp=sdp;window.__memberCall.instructions=instructions;
       return new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(JSON.stringify({type:'answer',sdp:'v=0 answer'})+'\n'));},cancel(){window.__memberCall.cancel++;}});
     }};
 },balance);
 let personal=0;
 await page.route('https://issuer.example.invalid/**',route=>{personal++;return route.abort();});
 await page.route('https://api.openai.com/v1/realtime/**',route=>{personal++;return route.abort();});
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('[data-phone-action^="thread:"]').filter({hasText:'A 私訊'}).click();
 await page.getByRole('button',{name:'開始角色語音通話'}).click();
 const d=page.getByRole('dialog',{name:'角色語音通話'});
 await expect(d.getByRole('button',{name:'按住說話',exact:true})).toBeHidden();
 await expect(d.getByLabel('一次性短效憑證 JSON')).toHaveCount(0);
 if(balance===1000000){
   await expect(d.getByRole('button',{name:'靜音',exact:true})).toBeVisible();
   await expect.poll(()=>page.evaluate(()=>window.__memberTrack.enabled)).toBe(true);
   expect(await page.evaluate(()=>({mic:window.__memberCall.mic,connect:window.__memberCall.connect,sdp:window.__memberCall.sdp,hasInstructions:!!window.__memberCall.instructions}))).toEqual({mic:1,connect:1,sdp:'v=0 offer',hasInstructions:true});
   await d.getByRole('button',{name:'掛斷'}).click();
   await expect.poll(()=>page.evaluate(()=>({cancel:window.__memberCall.cancel,close:window.__memberCall.close,stopped:window.__memberCall.stopped}))).toEqual({cancel:1,close:1,stopped:1});
   await d.getByRole('button',{name:'返回',exact:true}).click();
 }else{
   await expect(d).toContainText('燈火不足，至少需要 1,000 燈火。');
   expect(await page.evaluate(()=>window.__memberCall)).toEqual({mic:0,connect:0,cancel:0,close:0,stopped:0});
   await d.getByRole('button',{name:'掛斷'}).click();
 }
 await expect(d).toHaveCount(0);expect(personal).toBe(0);
});

const {test,expect}=require('@playwright/test');
if(process.env.STORY_IMAGES_BASE_URL)test.use({baseURL:process.env.STORY_IMAGES_BASE_URL});
async function ready(page){await page.waitForFunction(()=>window.BAOExtensionLoadHealth?.snapshot().story==='ready' && BAOExtensionLoadHealth.snapshot().world==='ready' && window.BAOStoryImagePrompts && window.BAOImageGeneration && window.BAOStoryBackup && Storage.status().ready);}
async function setup(page,width=390){
 await page.setViewportSize({width,height:900});
 const calls=[];let png='';
 await page.route(/https:\/\/(api\.openai\.com|generativelanguage\.googleapis\.com|openrouter\.ai)\//,async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
  calls.push({url:route.request().url(),body:route.request().postData()});
  return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({data:[{b64_json:png,media_type:'image/png'}]})});
 });
 await page.goto('/');await ready(page);
 png=await page.evaluate(()=>{
  App.activeCharacter=CharacterEngine.normalize({id:'image-phase-two-test',name:'圖像測試',system_prompt:'fixture',greeting:'start',initial_state:{npcs:[{id:'a',name:'A',appearance:'黑髮、棕色眼睛',outfit:'灰色外套'}]},phone_ui:{enabled:true,userName:'旅人',photos:[{id:'authored',title:'作者照片',src:'assets/brand/yorubay-logo.png'}]}});
  App.config={narrativeMode:'world',displayMode:'text',persona:{name:'旅人'},api:{type:'custom',protocol:'openai',model:'text-fixture',key:'TEXT-KEY-PRIVATE',baseUrl:'https://text.example.invalid/v1/chat/completions'},memory:{mode:'rounds',maxRounds:20,maxContext:32000},cost:{enabled:false}};
  Chat.reset();GameState.create(App.activeCharacter,App.config);BAOStoryLibrary.beginStory('圖像測試');
  Chat.add('assistant','A 站在雨夜的窗邊，穿著灰色外套。B 在另一個房間。');App.showView('chat');App.renderChatShell(false);App.saveStory(false);
  const c=document.createElement('canvas');c.width=600;c.height=400;const x=c.getContext('2d');x.fillStyle='#573875';x.fillRect(0,0,600,400);x.fillStyle='#e6dced';x.fillRect(160,80,200,240);return c.toDataURL('image/png').split(',')[1];
 });
 await page.evaluate(()=>BAOStorageWriteGuard.whenIdle());
 await expect(page.locator('[data-bao-scene-prompt]').first()).toBeVisible();
 return calls;
}
async function open(page){await page.locator('[data-bao-scene-prompt]').first().click();await expect(page.getByRole('dialog',{name:'將此刻化成畫面'})).toBeVisible();}
const consent=page=>page.getByLabel('我確認本次圖片請求可能收費，並同意將以下完整提示詞及已選參考圖送給此供應商。');
async function generate(page,{delivers=false}={}){await page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('IMAGE-KEY-PRIVATE');await consent(page).check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();if(!delivers)await expect(page.getByText('圖片已生成，尚未保存。重新生成需再次勾選費用確認。')).toBeVisible();}
for(const width of [320,390,834,1440])test(`scene generate save reload portable backup and Phone at ${width}px`,async({page})=>{
 const calls=await setup(page,width);
 const before=await page.evaluate(()=>({state:JSON.stringify(GameState.current),messages:JSON.stringify(Chat.messages),card:JSON.stringify(App.activeCharacter),api:JSON.stringify(App.config.api)}));
 await open(page);expect(calls).toHaveLength(0);
 const model=page.getByLabel('圖片模型',{exact:true});
 await expect(model).toHaveValue('gpt-image-2.6-flare');
 await expect(model.locator('option[value="gpt-image-1.5"],option[value="gpt-image-1-mini"]')).toHaveCount(0);
 await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();expect(calls).toHaveLength(0);
 await generate(page);expect(calls).toHaveLength(1);expect(calls[0].url).toContain('/images/generations');expect(calls[0].body).not.toContain('TEXT-KEY');
 await page.getByLabel('加入本章 Phone 相簿').check();await page.getByRole('button',{name:'保存圖片',exact:true}).click();
 await expect(page.getByText('圖片與引用已保存到本機。跨裝置請使用「故事＋生成圖片」備份。')).toBeVisible();
 expect(await page.evaluate(()=>({state:JSON.stringify(GameState.current),messages:JSON.stringify(Chat.messages),card:JSON.stringify(App.activeCharacter),api:JSON.stringify(App.config.api)}))).toEqual(before);
 const geometry=await page.getByRole('dialog',{name:'將此刻化成畫面'}).evaluate(node=>({width:node.getBoundingClientRect().width,scroll:node.scrollWidth,client:node.clientWidth}));expect(geometry.scroll).toBeLessThanOrEqual(geometry.client+1);expect(geometry.width).toBeLessThanOrEqual(width);
 await test.info().attach(`image-generation-${width}`,{body:await page.screenshot({path:test.info().outputPath('image-generation.png')}),contentType:'image/png'});
 const portable=await page.evaluate(async()=>{
  const bundle=await BAOImageGeneration.exportStory();
  const imported=await BAOImageGeneration.importStory(JSON.parse(JSON.stringify(bundle)));
  const records=await BAOImageAssets.list(imported.storyId);
  return {count:records.length,chapter:records[0].chapterId,expected:imported.chapterId,assetId:records[0].assetId,hasKey:JSON.stringify(bundle).includes('-KEY-PRIVATE'),assets:bundle.images.assets.length};
 });expect(portable.count).toBe(1);expect(portable.chapter).toBe(portable.expected);expect(portable.hasKey).toBe(false);expect(portable.assets).toBe(1);
 await page.keyboard.press('Escape');await expect(page.locator('[data-bao-scene-prompt]').first()).toBeFocused();
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('[data-phone-action="app:photos"]').click();
 const folder=page.locator('.bp-player-photo-folder');
 await expect(folder).not.toHaveAttribute('open','');
 await folder.getByText('我的收藏',{exact:true}).click();
 await expect(folder.getByText('玩家生成收藏',{exact:true})).toBeVisible();
 await expect(folder.locator('.image-gen-thumb')).toHaveCount(1);
 await expect(folder.locator('.image-gen-thumb')).toBeVisible();
 expect(calls).toHaveLength(1);
 await page.evaluate(()=>BAOPhoneUI.close());await page.reload();await ready(page);
 await page.evaluate(()=>{Storage.restoreStory(Storage.loadStory());App.showView('chat');App.renderChatShell(false);});
 await expect(page.locator('.generated-story-pictures')).toHaveCount(1);
 await open(page);await expect(page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）')).toHaveValue('');
});
test('selfie authorized reference, repeated request confirmation and modal focus',async({page})=>{
 const calls=await setup(page);await open(page);
 await expect.poll(()=>page.getByRole('dialog',{name:'將此刻化成畫面'}).evaluate(node=>node.contains(document.activeElement))).toBe(true);
 await page.getByLabel('圖片類型',{exact:true}).selectOption('selfie');
 await expect(page.getByLabel('角色外貌（只用於這張照片）')).toHaveValue(/黑髮/);
 await page.getByLabel('拍攝場景、服裝、表情、構圖與風格').fill('窗邊半身自拍，自然微笑');
 await page.getByRole('button',{name:'套用現有 Prompt／角色與拍攝設定'}).click();await expect(page.getByLabel('即將送出的完整圖片提示詞（可修改）')).toHaveValue(/黑髮/);
 const data=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=40;c.height=40;return c.toDataURL('image/png').split(',')[1];});
 await page.getByLabel('選用已授權的角色參考圖').setInputFiles({name:'ref.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
 await expect(page.getByText('參考圖已在本機縮圖；只有主動生成時才傳送。')).toBeVisible();
 await page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('IMAGE-KEY-PRIVATE');await consent(page).check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();expect(calls).toHaveLength(0);
 await page.getByLabel('我有權將此參考圖片送給所選供應商。').check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();
 await expect(page.getByText('圖片已生成，尚未保存。重新生成需再次勾選費用確認。')).toBeVisible();expect(calls).toHaveLength(1);expect(calls[0].url).toContain('/images/edits');
 await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();expect(calls).toHaveLength(1);
 const dialog=page.getByRole('dialog',{name:'將此刻化成畫面'});await dialog.getByRole('button',{name:'關閉',exact:true}).focus();await page.keyboard.press('Tab');expect(await dialog.evaluate(node=>node.contains(document.activeElement))).toBe(true);
});
test('provider errors, cancel and duplicate clicks are safe and never retry',async({page})=>{
 await setup(page);await open(page);let count=0;
 await page.route('https://api.openai.com/v1/images/generations',async route=>{count++;await route.fulfill({status:429,body:'IMAGE-KEY-PRIVATE data:image/png private-prompt'});});
 await page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('IMAGE-KEY-PRIVATE');await consent(page).check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();
 await expect(page.getByText(/HTTP 429/)).toBeVisible();expect(count).toBe(1);expect(await page.getByRole('dialog').innerText()).not.toContain('IMAGE-KEY-PRIVATE');
 await page.route('https://api.openai.com/v1/images/generations',async route=>{count++;await new Promise(resolve=>setTimeout(resolve,800));await route.fulfill({status:500,body:'private'}).catch(()=>{});});
 await consent(page).check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();await expect(page.getByRole('button',{name:'確認並生成 1 張圖片'})).toBeDisabled();await page.getByRole('button',{name:'取消等待'}).click();
 await expect(page.getByText(/已取消或逾時/)).toBeVisible();expect(count).toBe(2);await expect(page.getByRole('button',{name:'保存圖片',exact:true})).toHaveCount(0);
});
test('deduplication, branch ownership, rollback visibility and final-reference deletion',async({page})=>{
 await setup(page);
 const evidence=await page.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=80;c.height=40;const blob=await new Promise(r=>c.toBlob(r));const asset=await BAOImageAssets.prepare(blob),s=BAOImageAssets.scope();
  const meta={...s,messageId:s.messageIds[0],title:'one',createdAt:new Date().toISOString(),inStory:true,inPhone:true};
  const parent=await BAOImageAssets.save(asset,meta);await BAOImageAssets.save(asset,meta);
  const branch=BAOStoryLibrary.beginBranch({messageId:meta.messageId,seq:0});
  const inherited=BAOImageAssets.visible(await BAOImageAssets.list(s.storyId)).length;
  const copy=await BAOImageAssets.save(asset,{...meta,...branch});
  const archived=BAOImageAssets.visible(await BAOImageAssets.list(s.storyId),{...BAOImageAssets.scope(),messageIds:[]}).length;
  await BAOImageAssets.remove(copy.id);const retained=!!await BAOImageAssets.get(asset.id);
  const pack=await BAOImageAssets.exportPack(s.storyId);await BAOImageAssets.remove(parent.id);
  return {inherited,archived,retained,removed:!await BAOImageAssets.get(asset.id),assets:pack.assets.length,links:pack.links.length};
 });expect(evidence).toEqual({inherited:0,archived:0,retained:true,removed:true,assets:1,links:1});
});
test('atomic storage failure retains downloadable result; bad backup never creates partial story',async({page})=>{
 await setup(page);await open(page);await generate(page);
 await page.evaluate(()=>{window.__originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='assets')throw new DOMException('full','QuotaExceededError');return window.__originalPut.apply(this,args);};});
 await page.getByRole('button',{name:'保存圖片',exact:true}).click();await expect(page.getByText(/圖片資料操作失敗|圖片儲存失敗/)).toBeVisible();
 await expect(page.getByRole('button',{name:'下載圖片',exact:true})).toBeVisible();
 expect(await page.evaluate(async()=> (await BAOImageAssets.list(BAOImageAssets.scope().storyId)).length)).toBe(0);
 await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__originalPut;});await page.getByRole('button',{name:'保存圖片',exact:true}).click();await expect(page.getByText('圖片與引用已保存到本機。跨裝置請使用「故事＋生成圖片」備份。')).toBeVisible();
 const bad=await page.evaluate(async()=>{const bundle=await BAOImageGeneration.exportStory(),before=(await BAOStoryLibrary.allRecords()).length;bundle.images.assets[0].data='PHN2Zz48L3N2Zz4=';let rejected=false;try{await BAOImageGeneration.importStory(bundle);}catch(_){rejected=true;}return {rejected,before,after:(await BAOStoryLibrary.allRecords()).length};});
 expect(bad.rejected).toBe(true);expect(bad.after).toBe(bad.before);
 const compensated=await page.evaluate(async()=>{
  const bundle=await BAOImageGeneration.exportStory(),storyId=BAOImageAssets.scope().storyId;
  const activeIds=async()=>(await BAOStoryLibrary.allRecords()).filter(r=>r.kind!=='deletion').map(r=>r.id).sort();
  const before=await activeIds();
  const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='links')throw new DOMException('full','QuotaExceededError');return put.apply(this,args);};
  let rejected=false;try{await BAOImageGeneration.importStory(bundle);}catch(_){rejected=true;}finally{IDBObjectStore.prototype.put=put;}
  return {rejected,before,after:await activeIds(),originalImages:(await BAOImageAssets.list(storyId)).length};
 });expect(compensated.rejected).toBe(true);expect(compensated.after).toEqual(compensated.before);expect(compensated.originalImages).toBe(1);
});
test('large collection pages thumbnails without injecting image bytes or changing long-story reading',async({page})=>{
 await setup(page);
 await page.evaluate(()=>{for(let i=0;i<80;i++){Chat.add('user','問題 '+i);Chat.add('assistant','長篇內容。'.repeat(300));}App.renderChatShell(false);});
 // Let the existing shell's deferred initial scroll finish before simulating a reader.
 await expect(page.locator('[data-bao-scene-prompt]')).toHaveCount(81);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(resolve,0)))));
 const metrics=await page.evaluate(async()=>{
  const stream=document.getElementById('chat-stream');stream.scrollTop=12000;
  const anchor=[...stream.querySelectorAll('.message')].find(node=>node.getBoundingClientRect().bottom>stream.getBoundingClientRect().top);
  const before=anchor.getBoundingClientRect().top;
  const c=document.createElement('canvas');c.width=20;c.height=20;const asset=await BAOImageAssets.prepare(await new Promise(r=>c.toBlob(r))),scope=BAOImageAssets.scope();
  for(let i=0;i<30;i++)await BAOImageAssets.save(asset,{...scope,messageId:scope.messageIds[i],title:'圖片'+i,createdAt:new Date().toISOString(),inPhone:true,inStory:true});
  await BAOImageGeneration.renderStory();
  return {before,after:anchor.getBoundingClientRect().top,leak:JSON.stringify(GameState.current).includes('sha256-')||JSON.stringify(Chat.messages).includes('sha256-')};
 });expect(metrics.after).toBe(metrics.before);expect(metrics.leak).toBe(false);
 await open(page);await page.getByText('生成圖集與完整備份',{exact:true}).click();await page.getByLabel('顯示本故事所有章節與已回溯圖片').check();
 await expect(page.locator('.image-gen-gallery article')).toHaveCount(12);await page.getByRole('button',{name:'載入更多',exact:true}).click();await expect(page.locator('.image-gen-gallery article')).toHaveCount(24);
});
test('private photo exchange sends vision once and delivers only on confirmation',async({page})=>{
 const imageCalls=await setup(page);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui.contactName='A';
   App.config.api.baseUrl='https://vision.example.test/v1/chat/completions';
   App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);
 });
 const vision=[];
 await page.route('https://vision.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
   const payload=route.request().postDataJSON();vision.push(payload);
   const reply='回覆私訊。[[YORUBAY_PHONE_V1]]'+JSON.stringify({chat:[{from:'them',text:'看見你的晚餐了。'}],photoOffer:{threadId:'',description:'窗外的夜雨',kind:'scene'}})+'[[/YORUBAY_PHONE_V1]]';
   return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content:reply},finish_reason:'stop'}]})});
 });
 async function enter(){
   await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
   await page.locator('[data-phone-action="app:kakao"]').first().click();await page.locator('[data-phone-action="kakao-chat"]').click();
 }
 await enter();
 const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
 await page.locator('.bp-dm-photo-controls input[type=file]').setInputFiles({name:'dinner.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await expect(page.getByAltText('待傳送私訊照片')).toBeVisible();
 await page.locator('.bp-composer').getByRole('button',{name:'傳送訊息',exact:true}).click();
 await expect(page.getByText('看見你的晚餐了。',{exact:true}).last()).toBeVisible();
 expect(vision.filter(body=>body.messages?.some(m=>Array.isArray(m.content) && m.content.some(p=>p.type==='image_url')))).toHaveLength(1);
 await expect(page.getByAltText('你傳給A的照片')).toBeVisible();
 expect(await page.locator('.bp-thread').evaluate(thread=>{
   const photo=thread.querySelector('.bp-mine img'),reply=thread.querySelector('.bp-chat-row:not(.bp-mine) .bp-bubble');
   return Boolean(photo.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING);
 })).toBe(true);
 const offer=page.getByRole('button',{name:'查看照片提議'});
 await offer.click();await page.keyboard.press('Escape');await expect(offer).toBeVisible();
 expect(imageCalls).toHaveLength(0);
 await offer.click();await generate(page,{delivers:true});
 await expect(page.getByText('A 已傳送照片',{exact:true})).toBeVisible();expect(imageCalls).toHaveLength(1);
 await page.getByRole('button',{name:'收藏至 Phone 相簿'}).click();
 await expect.poll(()=>page.evaluate(async()=>(await BAOImageAssets.list(BAOImageAssets.scope().storyId))[0]?.inPhone)).toBe(true);
 await page.evaluate(()=>BAOPhoneUI.close());await enter();await expect(offer).toHaveCount(0);
 await expect(page.getByText('A 已傳送照片',{exact:true})).toBeVisible();
 await page.evaluate(()=>BAOPhoneUI.close());await page.reload();await ready(page);
 await page.evaluate(()=>{Storage.restoreStory(Storage.loadStory());App.showView('chat');App.renderChatShell(false);});
 await enter();await expect(page.getByText('A 已傳送照片',{exact:true})).toBeVisible();
 await expect(page.getByAltText('你傳給A的照片')).toBeVisible();
 await page.evaluate(()=>{BAOPhoneUI.close();App.activeCharacter.phone_ui.contactName='B';});
 await enter();await expect(page.locator('.bp-composer').getByRole('button',{name:'附照片',exact:true})).toBeVisible();
 await expect(page.locator('.bp-dm-photo-controls')).toBeHidden();
 await expect(page.locator('.bp-dm-photo')).toHaveCount(0);

});

test('group photo exchange isolates recipients and requires explicit delivery',async({page})=>{
 const imageCalls=await setup(page,390);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui.contactName='A';
   App.activeCharacter.phone_ui.contacts=[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}];
   App.activeCharacter.phone_ui.threads=[{id:'group-ab',name:'AB 群組',participants:['a','b'],messages:[]},{id:'group-ac',name:'AC 群組',participants:['a','c'],messages:[]}];
   App.config.api.baseUrl='https://vision.example.test/v1/chat/completions';
   App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);
 });
 const vision=[];
 await page.route('https://vision.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
   vision.push(route.request().postDataJSON());
   const reply='回覆群聊。[[YORUBAY_PHONE_V1]]'+JSON.stringify({threads:[{id:'group-ab',messages:[{from:'them',senderId:'a',text:'收到晚餐照。'},{from:'them',senderId:'b',text:'我也分享一張。'}]}],photoOffer:{threadId:'group-ab',senderId:'b',description:'B 的窗外夜景',kind:'scene'}})+'[[/YORUBAY_PHONE_V1]]';
   return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content:reply},finish_reason:'stop'}]})});
 });
 async function enter(name){
   await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
   await page.locator('[data-phone-action="app:kakao"]').first().click();
   await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();
 }
 await enter('AB 群組');
 const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
 await page.locator('.bp-dm-photo-controls input[type=file]').setInputFiles({name:'group.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await expect(page.getByAltText('待傳送群聊照片')).toBeVisible();
 await expect(page.locator('.bp-dm-photo-controls')).toContainText('A、B');
 await page.locator('.bp-composer').getByRole('button',{name:'傳送訊息',exact:true}).click();
 await expect(page.getByText('B 提議分享照片',{exact:true})).toBeVisible();
 expect(vision.filter(body=>body.messages?.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url')))).toHaveLength(1);
 expect(await page.evaluate(()=>Chat.messages.findLast(m=>m.role==='user').content)).toContain('群聊成員 ID：["a","b"]');
 await page.getByRole('button',{name:'查看照片提議'}).click();await generate(page,{delivers:true});
 await expect(page.getByText('B 已傳送照片',{exact:true})).toBeVisible();expect(imageCalls).toHaveLength(1);
 await page.evaluate(()=>BAOPhoneUI.close());await enter('AC 群組');
 await expect(page.locator('.bp-dm-photo')).toHaveCount(0);
 await page.evaluate(()=>BAOPhoneUI.close());await enter('AB 群組');
 await expect(page.getByText('B 已傳送照片',{exact:true})).toBeVisible();
 await page.evaluate(()=>{BAOPhoneUI.close();const thread=GameState.current.phoneUI.threads.find(t=>t.id==='group-ab');thread.participants=['a','c'];});
 await enter('AB 群組');
 await expect(page.locator('.bp-dm-photo')).toHaveCount(0);
});

test('X photo exchange publishes only explicit public attachments and NPC confirmed photos',async({page})=>{
 const imageCalls=await setup(page,390);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui.contactName='A';
   App.activeCharacter.phone_ui.contacts=[{id:'a',name:'A'},{id:'b',name:'B'}];
   App.activeCharacter.phone_ui.tweets=[{id:'root',authorId:'a',authorName:'A',text:'今日的公開貼文'},{id:'other',authorId:'b',authorName:'B',text:'其他公開貼文'}];
   App.config.api.baseUrl='https://vision.example.test/v1/chat/completions';
   App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);
 });
 const vision=[];
 await page.route('https://vision.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
   const payload=route.request().postDataJSON();vision.push(payload);
   const reply='公開回覆。[[YORUBAY_PHONE_V1]]'+JSON.stringify({tweets:[{id:'npc-x-photo',authorId:'b',authorName:'B',replyTo:'root',text:'我也想分享風景。'}],xPhotoOffer:{postId:'npc-x-photo',senderId:'b',description:'河邊風景',kind:'scene'}})+'[[/YORUBAY_PHONE_V1]]';
   return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content:reply},finish_reason:'stop'}]})});
 });
 async function enter(){
   await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
   await page.locator('[data-phone-action="app:x"]').first().click();
 }
 await enter();
 await page.locator('[data-phone-action="x-post:root"]').click();
 const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
 await page.locator('.bp-dm-photo-controls input[type=file]').setInputFiles({name:'public.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await expect(page.getByAltText('待公開發布的 X 照片')).toBeVisible();
 await expect(page.locator('.bp-dm-photo-controls')).toContainText('故事內公開 X 留言');
 await page.getByRole('button',{name:'回覆',exact:true}).click();
 await expect(page.getByAltText('你公開發布的 X 照片')).toBeVisible();
 expect(vision.filter(body=>body.messages?.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url')))).toHaveLength(1);
 const offer=page.getByRole('button',{name:'查看公開照片提議'});
 await expect(offer).toBeVisible();expect(imageCalls).toHaveLength(0);
 await offer.click();await generate(page);expect(imageCalls).toHaveLength(1);
 expect(await page.evaluate(async()=>(await BAOImageAssets.list(BAOImageAssets.scope().storyId)).length)).toBe(0);
 await page.getByRole('button',{name:'確認發布至 X'}).click();
 await expect(page.getByText('已公開發布照片',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'收藏至 Phone 相簿'}).click();
 await expect.poll(()=>page.evaluate(async()=>(await BAOImageAssets.list(BAOImageAssets.scope().storyId))[0]?.inPhone)).toBe(true);
 await page.evaluate(()=>BAOPhoneUI.close());await enter();
 await page.locator('[data-phone-action="x-post:other"]').click();
 await expect(page.locator('.bp-x-photo')).toHaveCount(0);
 await page.evaluate(()=>BAOPhoneUI.close());
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.locator('[data-phone-action="app:kakao"]').first().click();await page.locator('[data-phone-action="kakao-chat"]').click();
 await expect(page.locator('.bp-dm-photo')).toHaveCount(0);
 await page.evaluate(()=>BAOPhoneUI.close());await enter();await page.locator('[data-phone-action="x-post:root"]').click();
 await expect(page.getByAltText('你公開發布的 X 照片')).toBeVisible();
 await expect(page.getByText('已公開發布照片',{exact:true})).toBeVisible();
});

test('X photo exchange root publication does not depend on model echo',async({page})=>{
 await setup(page,834);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui.tweets=[{id:'root',authorId:'a',text:'既有貼文'}];
   App.config.api.baseUrl='https://vision.example.test/v1/chat/completions';
   App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);
 });
 await page.route('https://vision.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
   return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content:'大家看到了你分享的公開貼文。'},finish_reason:'stop'}]})});
 });
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.locator('[data-phone-action="app:x"]').first().click();
 await page.getByRole('button',{name:'發文',exact:true}).click();
 await page.getByLabel('發布 X 貼文').fill('分享今天的晚餐');
 const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
 await page.locator('.bp-dm-photo-controls input[type=file]').setInputFiles({name:'dinner.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await expect(page.getByAltText('待公開發布的 X 照片')).toBeVisible();
 await page.getByRole('button',{name:'發布',exact:true}).click();
 await expect(page.locator('.bp-tweet').filter({hasText:'分享今天的晚餐'}).getByAltText('你公開發布的 X 照片')).toBeVisible();
 expect(await page.evaluate(()=>GameState.current.phoneUI.tweets.filter(t=>t.from==='me').map(t=>t.text))).toEqual(['分享今天的晚餐']);
});

for(const width of [320,1280])test(`phone photo keeps an identical story attachment and parallel draft at ${width}px`,async({page})=>{
 await setup(page,width);
 await page.evaluate(()=>{App.activeCharacter.phone_ui.contactName='A';App.config.api.baseUrl='https://vision.example.test/v1/chat/completions';App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);});
 const requests=[];
 await page.route('https://vision.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
   requests.push(route.request().postDataJSON());
   const content='A 回覆了。[[YORUBAY_PHONE_V1]]{"chat":[{"from":"them","text":"收到你的照片。"}]}[[/YORUBAY_PHONE_V1]]';
   await route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]})});
 });
 const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
 const file={name:'parallel.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
 await page.locator('#user-input').fill('我還沒送出這段正文。');
 await page.locator('#story-image-file').setInputFiles(file);
 await expect(page.locator('#story-image-panel img')).toBeVisible();
 const original=await page.locator('#story-image-panel img').getAttribute('src');
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.locator('[data-phone-action="app:kakao"]').click();await page.locator('[data-phone-action="kakao-chat"]').click();
 await page.locator('.bp-dm-photo-controls input[type=file]').setInputFiles(file);
 await expect(page.getByAltText('待傳送私訊照片')).toBeVisible();
 expect(await page.getByAltText('待傳送私訊照片').getAttribute('src')).toBe(original);
 await page.getByRole('textbox',{name:'手機訊息'}).fill('這是給你的晚餐照。');
 await page.getByRole('button',{name:'傳送訊息',exact:true}).click();
 await expect(page.getByText('收到你的照片。',{exact:true}).last()).toBeVisible();
 await expect(page.locator('#user-input')).toHaveValue('我還沒送出這段正文。');
 await expect(page.locator('#story-image-panel img')).toHaveAttribute('src',original);
 expect(await page.evaluate(()=>BAOStoryImages.prepare().data)).toBe(original);
 expect(requests.filter(r=>r.messages?.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url')))).toHaveLength(1);
 expect(await page.evaluate(()=>Chat.messages.filter(m=>m.storyImage).length)).toBe(1);
 await page.getByRole('button',{name:/^(?:關閉手機|閱讀新正文)$/}).click();
 await expect(page.locator('#story-image-panel img')).toBeVisible();
 await expect(page.locator('#chat-stream')).not.toContainText('聊天室 ID：');
});

test('cancelled phone photo restores only its phone preview for an explicit retry',async({page})=>{
 await setup(page);
 await page.evaluate(()=>{App.activeCharacter.phone_ui.contactName='A';App.config.api.baseUrl='https://vision.example.test/v1/chat/completions';App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);});
 let calls=0,unblock;
 const firstResponse=new Promise(resolve=>unblock=resolve);
 await page.route('https://vision.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
   calls++;if(calls===1)await firstResponse;
   const content='A 回覆了。[[YORUBAY_PHONE_V1]]{"chat":[{"from":"them","text":"晚餐照收到了。"}]}[[/YORUBAY_PHONE_V1]]';
   try{await route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]})});}catch(_){}
 });
 const open=async()=>{await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('[data-phone-action="app:kakao"]').click();await page.locator('[data-phone-action="kakao-chat"]').click();};
 await page.locator('#user-input').fill('正文仍然在這裡。');await open();
 const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
 await page.locator('.bp-dm-photo-controls input[type=file]').setInputFiles({name:'cancel.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await expect(page.getByAltText('待傳送私訊照片')).toBeVisible();
 const original=await page.getByAltText('待傳送私訊照片').getAttribute('src');
 await page.getByRole('textbox',{name:'手機訊息'}).fill('給 A 的晚餐照');
 await page.getByRole('button',{name:'傳送訊息',exact:true}).click();await expect.poll(()=>calls).toBe(1);
 await page.getByRole('button',{name:'傳送訊息',exact:true}).click();expect(calls).toBe(1);
 await page.getByRole('button',{name:/^(?:關閉手機|閱讀新正文)$/}).click();await page.locator('[data-cancel-generation]').click();
 await expect.poll(()=>page.evaluate(()=>App.__requestPending)).toBe(false);unblock();
 await expect(page.locator('#user-input')).toHaveValue('正文仍然在這裡。');
 await expect(page.locator('#story-image-panel')).toBeHidden();
 expect(await page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(0);
 await open();await expect(page.getByAltText('待傳送私訊照片')).toHaveAttribute('src',original);
 await expect(page.getByRole('textbox',{name:'手機訊息'})).toHaveValue('給 A 的晚餐照');expect(calls).toBe(1);
 await page.getByRole('button',{name:'傳送訊息',exact:true}).click();
 await expect(page.getByText('晚餐照收到了。',{exact:true}).last()).toBeVisible();expect(calls).toBe(2);
 await expect(page.getByAltText('待傳送私訊照片')).toBeHidden();
 expect(await page.evaluate(()=>Chat.messages.filter(m=>m.storyImage).length)).toBe(1);
});

test('phone photo retry cannot silently change private recipient, public scope or Vision route',async({page})=>{
 await setup(page);
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui.contactName='A';
   App.config.api.baseUrl='https://vision.example.test/v1/chat/completions';
   App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);
 });
 let calls=0,fail=true;
 await page.route('https://vision.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
   calls++;
   const content='A 收到了照片。[[YORUBAY_PHONE_V1]]'+JSON.stringify({chat:[{from:'them',text:'收到照片。'}]})+'[[/YORUBAY_PHONE_V1]]';
   return route.fulfill({status:fail?400:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(fail?{error:{message:'vision request rejected'}}:{choices:[{message:{content},finish_reason:'stop'}]})});
 });
 const storyDraft='我還在想下一步，這段正文尚未送出。';
 await page.locator('#user-input').fill(storyDraft);
 const enterChat=async()=>{await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
   await page.locator('[data-phone-action="app:kakao"]').first().click();await page.locator('[data-phone-action="kakao-chat"]').click();};
 await enterChat();
 const png=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
 await page.locator('.bp-dm-photo-controls input[type=file]').setInputFiles({name:'private.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await expect(page.getByAltText('待傳送私訊照片')).toBeVisible();
 const send=()=>page.locator('.bp-composer').getByRole('button',{name:'傳送訊息',exact:true}).click();
 await page.getByRole('textbox',{name:'手機訊息'}).fill('晚餐照片');
 await page.evaluate(()=>App.phoneImageTickets=false);await send();
 await expect(page.locator('.bp-dm-photo-controls')).toContainText('重新整理');expect(calls).toBe(0);
 await page.evaluate(()=>App.phoneImageTickets=true);await send();
 await expect(page.locator('.bp-dm-photo-controls')).toContainText('未完成回覆');
 await expect(page.getByAltText('待傳送私訊照片')).toBeVisible();
 await expect(page.getByRole('textbox',{name:'手機訊息'})).toHaveValue('晚餐照片');
 await expect(page.locator('#user-input')).toHaveValue(storyDraft);
 await expect(page.locator('#story-image-panel')).toBeHidden();
 expect(calls).toBe(1);
 const originalMessages=await page.evaluate(()=>Chat.messages.length);
 await page.locator('.bp-home-handle').click();await page.locator('[data-phone-action="app:x"]').click();
 await page.getByRole('button',{name:'發文',exact:true}).click();
 await expect(page.getByAltText('待公開發布的 X 照片')).toBeHidden();expect(calls).toBe(1);
 await page.getByRole('button',{name:/^(?:關閉手機|閱讀新正文)$/}).click();await enterChat();
 await expect(page.getByAltText('待傳送私訊照片')).toBeVisible();
 await page.evaluate(()=>{App.activeCharacter.phone_ui.contactName='B';});
 await send();await expect(page.locator('.bp-dm-photo-controls')).toContainText('原收件範圍已改變');
 expect(calls).toBe(1);
 await page.evaluate(()=>{App.activeCharacter.phone_ui.contactName='A';App.config.api.model='another-vision';App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);});
 await send();await expect(page.locator('.bp-dm-photo-controls')).toContainText('Vision 路徑已改變');
 expect(calls).toBe(1);
 expect(await page.evaluate(()=>Chat.messages.length)).toBe(originalMessages);
 await page.evaluate(()=>{App.config.api.model='text-fixture';App.config.api.visionConfirmedRoute=BAOStoryImagesCore.routeKey(App.config.api);});
 fail=false;
 await send();await expect(page.getByText('收到照片。',{exact:true}).last()).toBeVisible();
 await expect(page.getByAltText('待傳送私訊照片')).toBeHidden();
 await expect(page.locator('#story-image-panel')).toBeHidden();
 await expect(page.locator('#user-input')).toHaveValue(storyDraft);
 expect(calls).toBe(2);
 expect(await page.evaluate(()=>Chat.messages.filter(m=>m.storyImage).length)).toBe(1);
});

test('personal image service reused by story, never by a changed provider or custom endpoint',async({page})=>{
 const calls=await setup(page);await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOImageGeneration.openPersonal);
 await page.evaluate(()=>App.showView('me'));
 await page.locator('#me-view [data-bao-player-action="services"]').click();
 await page.locator('[data-bao-personal-image]').click();
 const settings=page.locator('#bao-personal-image-settings');
 await settings.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('SYNTHETIC_IMAGE_SHARED');
 await settings.getByRole('button',{name:'保存本頁設定'}).click();
 await expect(settings).toHaveCount(0);expect(calls).toHaveLength(0);
 await page.evaluate(()=>{App.showView('chat');App.renderChatShell(false)});
 const before=await page.evaluate(()=>JSON.stringify({state:GameState.current,config:App.config,messages:Chat.messages}));
 await open(page);
 await expect(page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）')).toHaveValue('');
 await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();expect(calls).toHaveLength(0);
 let matching=false;
 page.on('request',request=>{if(request.url()==='https://api.openai.com/v1/images/generations'&&request.method()==='POST')matching=request.headers().authorization==='Bearer SYNTHETIC_IMAGE_SHARED';});
 await consent(page).check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();
 await expect(page.getByText('圖片已生成，尚未保存。重新生成需再次勾選費用確認。')).toBeVisible();
 expect(calls).toHaveLength(1);expect(matching).toBe(true);
 await page.getByLabel('圖片供應商',{exact:true}).selectOption('custom');
 await page.getByLabel('中轉圖片 Model ID').fill('fixture');
 await page.getByLabel('中轉完整 Images 端點').fill('https://relay.example.invalid/v1/images/generations');
 await page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('SYNTHETIC_OTHER_KEY');
 await page.getByLabel('中轉完整 Images 端點').fill('https://other.example.invalid/v1/images/generations');
 await expect(page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）')).toHaveValue('');
 await page.getByLabel('圖片供應商',{exact:true}).selectOption('openai');
 await consent(page).check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();
 expect(calls).toHaveLength(1);
 expect(await page.evaluate(()=>JSON.stringify({state:GameState.current,config:App.config,messages:Chat.messages}))).toBe(before);
 expect(await page.evaluate(()=>![JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML].some(s=>s.includes('SYNTHETIC_IMAGE_SHARED')))).toBe(true);
});

test('saved custom image route needs no repeated compatibility confirmation, but each generation does',async({page})=>{
 const calls=await setup(page);
 let customRequests=0;
 await page.route('https://relay.example.invalid/**',async route=>{
   if(route.request().method()==='POST')customRequests++;
   await route.abort();
 });
 await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOImageGeneration.openPersonal);
 await page.evaluate(()=>App.showView('me'));
 await page.locator('#me-view [data-bao-player-action="services"]').click();
 await page.locator('[data-bao-personal-image]').click();
 const settings=page.locator('#bao-personal-image-settings');
 const routeConsent='我已查閱此中轉文件，確認所填模型及端點支援 OpenAI Images；金鑰會交給此中轉。';
 await settings.getByLabel('圖片供應商',{exact:true}).selectOption('custom');
 await settings.getByLabel('中轉圖片 Model ID').fill('fixture');
 await settings.getByLabel('中轉完整 Images 端點').fill('https://relay.example.invalid/v1/images/generations');
 await settings.getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('SYNTHETIC_CUSTOM_IMAGE');
 await settings.getByLabel(routeConsent).check();
 await settings.getByRole('button',{name:'保存本頁設定'}).click();
 await expect(settings).toHaveCount(0);
 await page.evaluate(()=>{App.showView('chat');App.renderChatShell(false)});
 await open(page);
 await expect(page.getByLabel(routeConsent)).toBeChecked();
 await expect(page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）')).toHaveValue('');
 await expect(consent(page)).not.toBeChecked();
 await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();
 expect(customRequests).toBe(0);
 await page.getByLabel('中轉完整 Images 端點').fill('https://other.example.invalid/v1/images/generations');
 await expect(page.getByLabel(routeConsent)).not.toBeChecked();
 await page.getByLabel('中轉完整 Images 端點').fill('https://relay.example.invalid/v1/images/generations');
 await expect(page.getByLabel(routeConsent)).not.toBeChecked();
 expect(customRequests).toBe(0);expect(calls).toHaveLength(0);
});

test('YoruOS P3e: one story keeps its text route after clearing its same-provider image service', async ({page, baseURL}) => {
  const textEndpoint = 'https://api.openai.com/v1/chat/completions';
  const imageEndpoint = 'https://api.openai.com/v1/images/generations';
  const textKey = 'SYNTHETIC_STORY_TEXT';
  const imageKey = 'SYNTHETIC_PERSONAL_IMAGE';
  const calls = [];
  let png;
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'GET' && url.origin === new URL(baseURL).origin) return route.continue();
    const textRoute = url.href === textEndpoint;
    const imageRoute = url.href === imageEndpoint;
    if ((!textRoute && !imageRoute) || req.method() !== 'POST') {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) calls.push({unexpected: req.method()});
      return route.abort();
    }
    const body = req.postDataJSON();
    const key = textRoute ? textKey : imageKey;
    calls.push({
      service: textRoute ? 'text' : 'image',
      model: body.model,
      correctKey: req.headers().authorization === 'Bearer ' + key,
      correctPayload: textRoute ? Array.isArray(body.messages) && !body.prompt : !!body.prompt && !body.messages && body.n === 1,
    });
    const reply = textRoute
      ? {choices: [{message: {role: 'assistant', content: '港口的燈亮了。第' + calls.length + '次回覆。'}, finish_reason: 'stop'}]}
      : {data: [{b64_json: png}]};
    return route.fulfill({json: reply, headers: {'access-control-allow-origin': '*'}});
  });

  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await ready(page);
  await page.waitForFunction(() => App.characters?.length && window.BAOChatAPISettings?.usePersonalForBuilder && window.BAOPlayerShellV2 && window.BAOQuickSetup && window.BAOStoryStartReadiness && window.BAOExtensionLoadHealth?.snapshot().story === 'ready' && document.getElementById('bao-builder-discovery-protocol'));
  png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1]);

  const services = page.locator('#me-view [data-bao-player-action="services"]');
  const imageSettings = page.locator('#bao-personal-image-settings');
  const openImageSettings = async () => {
    await services.click();
    await page.locator('[data-bao-personal-image]').click();
    await expect(imageSettings).toBeVisible();
  };
  await page.evaluate(() => App.showView('me'));
  await services.click();
  await page.locator('[data-bao-personal-api]').click();
  const editor = page.locator('#bao-personal-api-form');
  const preset = editor.locator('[name="preset"] option').filter({hasText: /^OpenAI 官方/}).first();
  await editor.locator('[name="preset"]').selectOption(await preset.getAttribute('value'));
  const textModel = await editor.locator('[name="model"]').inputValue();
  await editor.locator('[name="key"]').fill(textKey);
  await editor.locator('button[type="submit"]').click();
  await expect(editor).toHaveCount(0);
  await openImageSettings();
  await imageSettings.getByLabel('圖片供應商', {exact:true}).selectOption('openai');
  const imageModel = await imageSettings.getByLabel('圖片模型', {exact:true}).inputValue();
  await imageSettings.locator('input[type="password"]').fill(imageKey);
  await imageSettings.getByRole('button', {name:'保存本頁設定'}).click();
  await expect(imageSettings).toHaveCount(0);

  await page.evaluate(() => App.showView('home'));
  await page.locator('#home-view [data-view="explore"]').click();
  await page.locator('article').filter({hasText:'林沉風 - 見過黑暗的人'}).click();
  await page.getByRole('button', {name:'查看作品',exact:true}).click();
  await page.getByRole('button', {name:'開始故事',exact:true}).click();
  // The chosen personal text route now starts directly from the work page.
  await expect(page.locator('#chat-view')).toHaveClass(/active/);
  await expect(page.locator('#builder-view')).not.toHaveClass(/active/);
  expect(await page.evaluate(({textEndpoint,textKey,textModel}) =>
    App.config.api.baseUrl.replace(/\/$/,'') === textEndpoint.replace(/\/$/,'') &&
    App.config.api.key === textKey && App.config.api.model === textModel,
    {textEndpoint,textKey,textModel})).toBe(true);
  const refs = await page.evaluate(() => BAOStoryLibrary.refs());
  expect(refs.storyId).toBeTruthy();
  expect(calls).toEqual([]);

  const send = async (message, expectedReply) => {
    await page.locator('#user-input').fill(message);
    await page.locator('#chat-view .composer button.primary').click();
    await expect(page.locator('#chat-stream .message.assistant .bubble').last()).toContainText(expectedReply);
  };
  const textCall = {service:'text', model:textModel, correctKey:true, correctPayload:true};
  const imageCall = {service:'image', model:imageModel, correctKey:true, correctPayload:true};
  await send('我走到港邊。', '第1次回覆');
  expect(calls).toEqual([textCall]);
  await open(page);
  await consent(page).check();
  const generateButton = page.getByRole('button', {name:'確認並生成 1 張圖片'});
  await generateButton.click();
  await expect(page.getByText('圖片已生成，尚未保存。重新生成需再次勾選費用確認。')).toBeVisible();
  expect(calls).toEqual([textCall, imageCall]);
  const exportedWithoutKeys = await page.evaluate(async keys => {
    await Storage.flush();
    const bundle = await BAOImageGeneration.exportStory();
    const saved = JSON.stringify([Storage.loadStory(), bundle]);
    return keys.every(key => !saved.includes(key));
  }, [textKey, imageKey]);
  expect(exportedWithoutKeys).toBe(true);
  await page.keyboard.press('Escape');

  await page.evaluate(() => App.showView('me'));
  await openImageSettings();
  await imageSettings.getByRole('button', {name:'清除本頁設定'}).click();
  await expect(imageSettings).toHaveCount(0);
  await page.evaluate(() => { App.showView('chat'); App.renderChatShell(false); });
  await open(page);
  await consent(page).check();
  await generateButton.click();
  await expect(page.getByText('請輸入自己的圖片 API Key。', {exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await send('我再往前走。', '第3次回覆');
  expect(calls).toEqual([textCall, imageCall, textCall]);
  expect(await page.evaluate(() => BAOStoryLibrary.refs())).toEqual(refs);
});

test('ordinary story NPC photo uses saved image service and unlocks on one generation',async({page})=>{
 const calls=await setup(page);
 await page.waitForFunction(()=>window.BAOPlayerShellV2&&BAOImageGeneration.openPersonal);
 await page.evaluate(()=>App.showView('me'));
 await page.locator('#me-view [data-bao-player-action="services"]').click();
 await page.locator('[data-bao-personal-image]').click();
 await page.locator('#bao-personal-image-settings').getByLabel('圖片 API Key（只留在本頁，重載後需重填）').fill('SYNTHETIC_IMAGE_SHARED');
 await page.locator('#bao-personal-image-settings').getByRole('button',{name:'保存本頁設定'}).click();
 await page.evaluate(()=>{
   App.activeCharacter.phone_ui.contactName='A';
   App.showView('chat');
   Chat.add('user','我在辦公室繼續工作。');
   Chat.add('assistant','手機震動了一下。[[YORUBAY_PHONE_V1]]'+JSON.stringify({chat:[{from:'them',text:'給你看窗外。'}],photoOffer:{threadId:'',senderId:'A',kind:'scene',description:'窗外夜景'}})+'[[/YORUBAY_PHONE_V1]]');
   App.renderChatShell(false);App.saveStory(false);
 });
 await page.evaluate(()=>BAOStorageWriteGuard.whenIdle());
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.locator('[data-phone-action="app:kakao"]').first().click();await page.locator('[data-phone-action="kakao-chat"]').click();
 await expect(page.getByText('A 提議分享照片',{exact:true})).toBeVisible();
 expect(calls).toHaveLength(0);
 await page.getByRole('button',{name:'查看照片提議'}).click();
 await expect(page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）')).not.toBeVisible();
 await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();expect(calls).toHaveLength(0);
 await consent(page).check();await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();
 await expect(page.getByText('A 已傳送照片',{exact:true})).toBeVisible();
 expect(calls).toHaveLength(1);
 await expect(page.getByRole('button',{name:'查看照片提議'})).toHaveCount(0);
});


test('acquired NPC album uses the existing image service and keeps generated photos scoped to the device',async({page})=>{
 const calls=await setup(page);
 const result=await page.evaluate(()=>{
  App.activeCharacter.phone_ui.contacts=[{id:'a',name:'A'},{id:'b',name:'B'}];
  const OPEN=BAOPhoneStoryCore.OPEN,CLOSE=BAOPhoneStoryCore.CLOSE;
  const a={ownerId:'a',ownerName:'A',id:'private-photo',kind:'photo',text:'A 在雨夜窗邊穿灰色外套的照片',quote:'A 用手機拍下一張照片。'};
  const b={ownerId:'b',ownerName:'B',id:'private-photo',kind:'photo',text:'OTHER_DEVICE_PHOTO',quote:'B 用手機拍下一張照片。'};
  Chat.add('user','我繼續閱讀。');Chat.add('assistant',a.quote+b.quote+OPEN+JSON.stringify({privatePhoneUpdates:[a,b]})+CLOSE);
  App.saveStory(false);window.__beforeNPCAlbum=structuredClone(Storage.loadStory());
  const attempt=BAOPhoneStoryCore.inspectionDraft(a,'peek');
  const access={ownerId:'a',ownerName:'A',kinds:['photo'],quote:'你打開 A 的手機相簿。'};
  Chat.add('user',attempt);Chat.add('assistant',access.quote+OPEN+JSON.stringify({privatePhoneAccess:[access]})+CLOSE);
  App.saveStory(false);return BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI);
 });
 expect(result.map(r=>r.ownerId)).toEqual(['a']);
 await page.evaluate(()=>BAOStorageWriteGuard.whenIdle());
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.getByRole('button',{name:'查看過的角色手機',exact:true}).click();
 await page.getByRole('button',{name:'A 的手機',exact:true}).click();
 await page.locator('.bp-revealed-apps').getByRole('button',{name:'相簿',exact:true}).click();
 await expect(page.locator('.bp-app-page')).not.toContainText('OTHER_DEVICE_PHOTO');
 await page.getByRole('button',{name:'生成這張照片',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'A 的相簿照片',exact:true});
 await expect(dialog).toBeVisible();expect(calls).toHaveLength(0);
 await expect(dialog.getByLabel('即將送出的完整圖片提示詞（可修改）')).toHaveValue(/雨夜窗邊/);
 await generate(page,{delivers:true});
 await expect(dialog).toHaveCount(0);expect(calls).toHaveLength(1);
 await expect(page.locator('.bp-revealed-record .image-gen-full')).toHaveCount(1);
 const evidence=await page.evaluate(async()=>{
  const scope=BAOImageAssets.scope(),all=await BAOImageAssets.list(scope.storyId);
  return {private:all.filter(BAOPhoneStoryCore.isPrivatePhotoLink),story:BAOImageAssets.visible(all,scope,'inStory').length,phone:BAOImageAssets.visible(all,scope,'inPhone').length};
 });
 expect(evidence.private).toHaveLength(1);expect(evidence.story).toBe(0);expect(evidence.phone).toBe(0);
 await page.locator('.bp-home-handle').click();await page.locator('[data-phone-action="app:photos"]').click();
 await expect(page.locator('.bao-phone-overlay .image-gen-thumb')).toHaveCount(0);
 await page.evaluate(()=>BAOPhoneUI.close());
 await page.evaluate(()=>{Storage.restoreStory(window.__beforeNPCAlbum);App.renderChatShell(false);App.showView('chat');});
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
 await page.getByRole('button',{name:'探索角色手機',exact:true}).click();
 await expect(page.getByRole('button',{name:'A 的手機',exact:true})).toHaveCount(0);
 expect(calls).toHaveLength(1);
});

test('verified member catalog is default without a billable image request',async({page})=>{
 const calls=await setup(page);await page.waitForFunction(()=>window.BAOCreditsPilot);
 await page.evaluate(()=>{
   let catalog=[];window.__memberImageQuotes=0;
   window.BAOCreditsPilot={...window.BAOCreditsPilot,hostedImageModels:()=>catalog,
     refreshMediaAccess:async()=>{catalog=[{provider:'openai',model:'gpt-image-2.6-flare',modes:['1:1|medium|text']}];return {};},
     mediaQuote:async()=>{window.__memberImageQuotes++;throw Error('unexpected quote');}};
 });
 await open(page);
 await expect(page.getByLabel('圖片供應商',{exact:true})).toHaveValue('lantern');
 await expect(page.getByLabel('圖片模型',{exact:true})).toHaveValue('gpt-image-2.6-flare');
 await expect(page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）')).toBeHidden();
 await page.getByRole('button',{name:'確認並生成 1 張圖片'}).click();
 expect(await page.evaluate(()=>window.__memberImageQuotes)).toBe(0);
 expect(calls).toHaveLength(0);
 await page.getByLabel('圖片供應商',{exact:true}).selectOption('openai');
 await expect(page.getByLabel('圖片 API Key（只留在本頁，重載後需重填）')).toBeVisible();
});

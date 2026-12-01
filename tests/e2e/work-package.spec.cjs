const {test,expect}=require('@playwright/test');
const Core=require('../../js/work-package-core.js');
const fs=require('node:fs');
const png=new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64'));
const card={schema_version:'1.5',meta:{id:'work-package-e2e',name:'完整作品包'},content:{greeting:'抵達碼頭。',system_prompt:'保存原作設定。'},presentation:{supported_display:{text:true,ui:true}},gameplay:{supported_modes:{immersive:true,world:true},initial_state:{location:'碼頭',modules:{visual:{mood:'微笑'}},worldbookLibrary:{version:1,enabled:['package-book'],pinned:{},installed:[{schema:'yorubay-worldbook-pack',version:1,meta:{id:'package-book',name:'完整世界書'},entries:Array.from({length:100},(_,i)=>({id:'entry-'+i,title:'港口'+i,mode:'keyword',keywords:['港'+i],content:'完整原文'+i,enabled:i!==99}))}]}}},world_modules:[{id:'visual',kind:'object',label:'畫面',context:'ui_only',fields:[{key:'mood',type:'text'}]}],gameplay_ui:{version:1,layout:{preset:'scene-rpg',scene_source:'reading-background'},panels:[{id:'status',label:'狀態',sections:[{type:'stats',items:[{label:'表情',path:'modules.visual.mood'}]}]}]}};
const assets=[{id:'cover',path:'assets/cover.png',role:'cover'},{id:'port',path:'assets/port.png',role:'scene',when:[{path:'location',equals:'碼頭'}]},{id:'library',path:'assets/library.png',role:'scene',when:[{path:'location',equals:'書庫'}]},{id:'smile',path:'assets/smile.png',role:'portrait',when:[{path:'modules.visual.mood',equals:'微笑'}]}];
const bytes=process.env.YORUBAY_CREATOR_PACKAGE_FIXTURE?fs.readFileSync(process.env.YORUBAY_CREATOR_PACKAGE_FIXTURE):Buffer.from(Core.build({character:card,assets,files:Object.fromEntries(assets.map(x=>[x.path,png])),regex:{rules:[{pattern:'測試',replacement:'<img src="embeded://assets/port.png">'}]}}).bytes);
for(const width of [390,1280])test('work package survives cancel, import, reload, scene switch, backup and export ('+width+'px)',async({page})=>{
  await page.setViewportSize({width,height:900});await page.goto('./');
  await page.waitForFunction(()=>Boolean(window.BAOWorkPackage&&window.YoruWorldbookLibraryCore));
  await page.locator('#home-view [data-view="explore"]').click();
  const upload=()=>page.locator('#import-character-file').setInputFiles({name:'complete.yorubay.zip',mimeType:'application/zip',buffer:bytes});
  await upload();const preview=page.getByRole('dialog',{name:'匯入作品包'});await expect(preview).toContainText('4 張圖片');
  await preview.getByRole('button',{name:'取消',exact:true}).click();expect(await page.evaluate(()=>CharacterEngine.loadCustom().length)).toBe(0);
  await upload();await page.getByRole('dialog',{name:'匯入作品包'}).getByRole('button',{name:'匯入到本機'}).click();
  await expect(page.locator('#character-import-status')).toContainText('已匯入：完整作品包');
  await page.reload();await page.waitForFunction(()=>Boolean(window.BAOWorkPackage&&CharacterEngine.loadCustom().some(x=>x.id==='work-package-e2e')));
  const info=await page.evaluate(async()=>{
    let c=CharacterEngine.loadCustom().find(x=>x.id==='work-package-e2e');
    const originalPut=IDBObjectStore.prototype.put;let rejected=false;
    try{IDBObjectStore.prototype.put=function(){throw new DOMException('test quota','QuotaExceededError');};await CharacterEngine.saveCustomAsync({...c,name:'不可覆蓋'});}catch{rejected=true;}finally{IDBObjectStore.prototype.put=originalPut;}
    if(!rejected||CharacterEngine.loadCustom().find(x=>x.id===c.id).name!=='完整作品包')throw new Error('儲存失敗不應覆蓋舊作品');
    const backup=await CharacterEngine.exportCustomLibrary();CharacterEngine.removeCustom(c.id);await CharacterEngine.flushCustomLibrary();await CharacterEngine.importCustomLibrary(backup);
    c=CharacterEngine.loadCustom().find(x=>x.id==='work-package-e2e');App.activeCharacter=c;
    const port=BAOWorkPackage.sceneURL(c,{location:'碼頭'}),library=BAOWorkPackage.sceneURL(c,{location:'書庫'});
    const raw=await CharacterEngine.exportCustomLibrary(),out=await CharacterEngine.exportWorkPackage(c.id);
    const files=await BAOWorkPackageCore.unzip(out.bytes);const restored=BAOWorkPackageCore.assemble(BAOWorkPackageCore.jsonFile(files,'manifest.json'),files);
    App.config={displayMode:'ui',narrativeMode:'world',persona:{name:'旅人'},api:{model:'mock'},memory:{mode:'manual',maxRounds:20,maxContext:32000}};GameState.create(c,App.config);App.showView('chat');App.renderChatShell();BAOGameplayUI.syncGameplayLayout();
    return {count:restored.character.initial_state?.worldbookLibrary?.installed[0].entries.length||restored.character.gameplay?.initial_state?.worldbookLibrary?.installed[0].entries.length,assets:CharacterEngine.getWorkAssets(c.id).length,port,library,backedUp:raw[0].assets.length,avatar:c.avatar,prompt:CharacterEngine.composeSystemPrompt(c,{}),rewritten:BAOWorkPackage.rewriteHTML('<img src="embeded://assets/port.png">',c)};
  });
  await page.evaluate(()=>{
    const frame=document.createElement('iframe');frame.id='work-asset-probe';frame.setAttribute('sandbox','');frame.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    const html='<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:"><img src="embeded://assets/port.png">';
    BAOWorkPackage.setFrameHTML(frame,html,App.activeCharacter);document.body.append(frame);
  });
  await expect.poll(()=>page.frameLocator('#work-asset-probe').locator('img').evaluate(x=>x.naturalWidth)).toBeGreaterThan(0);
  expect(await page.locator('#work-asset-probe').getAttribute('sandbox')).toBe('');
  await page.locator('#work-asset-probe').evaluate(x=>x.remove());
  expect(info.count).toBe(100);expect(info.assets).toBe(4);expect(info.backedUp).toBe(4);expect(info.port).toMatch(/^blob:/);expect(info.library).not.toBe(info.port);expect(info.avatar).toMatch(/^blob:/);expect(info.rewritten).toContain(info.port);expect(info.prompt).not.toContain('embeded://');
  await expect(page.locator('#bao-gameplay-scene-stage img').first()).toHaveAttribute('src',info.port);
  await page.evaluate(()=>{GameState.current.location='書庫';BAOGameplayUI.syncGameplayLayout();});
  await expect(page.locator('#bao-gameplay-scene-stage img').first()).toHaveAttribute('src',info.library);
  if(width<1280){await page.locator('[data-work-current-scene] summary').click();await expect(page.locator('[data-work-current-scene] .work-package-portrait')).toBeVisible();}
  else await expect(page.locator('#bao-gameplay-scene-stage .work-package-portrait')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
  await page.evaluate(()=>BAOChatToolNavigation.openDrawer());
  const menu=page.getByRole('dialog',{name:'故事功能選單'});await menu.locator('input[type="search"]').fill('作品圖片');
  await menu.getByRole('button',{name:'作品圖片（4）'}).click();await expect(page.getByRole('dialog',{name:'作品圖片'}).locator('img')).toHaveCount(4);
  await expect.poll(()=>page.getByRole('dialog',{name:'作品圖片'}).locator('img').first().evaluate(x=>x.naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({path:test.info().outputPath('package-gallery.png')});
});

test('P7a-1 private sync envelope round-trips actual local library records',async({page})=>{
  await page.goto('./');
  await page.waitForFunction(()=>Boolean(window.BAOWorkPackageCore&&typeof CharacterEngine.exportCustomLibrary==='function'));
  await page.addScriptTag({url:new URL('js/private-character-sync-core.js',page.url()).href});
  const result=await page.evaluate(async({card,assets,png})=>{
    await CharacterEngine.readyCustomLibrary();
    const input=structuredClone(card);input.meta.id='private-sync-owner-fixture';
    const packageData=BAOWorkPackageCore.build({character:input,assets,
      files:Object.fromEntries(assets.map(x=>[x.path,Uint8Array.from(png)])),
      regex:{rules:[{pattern:'測試',replacement:'原文'}]}});
    await CharacterEngine.saveCustomAsync(packageData.character,{
      assets:packageData.assets.map(({bytes,...meta})=>({...meta,blob:new Blob([bytes],{type:meta.mime})})),packageFiles:{}});
    const id=input.meta.id;
    const getRecord=async()=> (await CharacterEngine.exportCustomLibrary()).find(x=>x.id===id);
    const opts={selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:[]};
    const original=await getRecord();
    const envelope=await BAOPrivateCharacterSyncCore.prepare(original,opts);
    const restored=await BAOPrivateCharacterSyncCore.restore(JSON.parse(JSON.stringify(envelope)),opts);
    // Synthetic fixture only: use the existing importer on an empty target ID.
    // This does not make that importer safe for replacing a live synced card.
    CharacterEngine.removeCustom(id);await CharacterEngine.flushCustomLibrary();
    await CharacterEngine.restorePrivateCharacter(envelope,[],()=>{});
    let blocked=false;
    try{await CharacterEngine.restorePrivateCharacter(envelope,[],()=>{});}catch{blocked=true;}
    if(!blocked)throw new Error('Existing ID must not be overwritten');
    const saved=await CharacterEngine.exportPrivateCharacter(id);
    const next=await BAOPrivateCharacterSyncCore.prepare(saved,opts);
    return {before:envelope.fingerprint,after:next.fingerprint,id,count:saved.assets.length,
      setting:saved.character.system_prompt,entries:saved.character.initial_state.worldbookLibrary.installed[0].entries.length,
      regex:saved.character.import_metadata.work_package_regex};
  },{card,assets,png:Array.from(png)});
  expect(result.after).toBe(result.before);
  expect(result.count).toBe(4);
  expect(result.setting).toBe(card.content.system_prompt);
  expect(result.entries).toBe(100);
  expect(result.regex).toEqual({rules:[{pattern:'測試',replacement:'原文'}]});
  await page.reload();
  await page.waitForFunction(()=>Boolean(window.BAOWorkPackageCore&&typeof CharacterEngine.exportCustomLibrary==='function'));
  await page.addScriptTag({url:new URL('js/private-character-sync-core.js',page.url()).href});
  const persisted=await page.evaluate(async id=>{
    const record=(await CharacterEngine.exportCustomLibrary()).find(x=>x.id===id);
    return (await BAOPrivateCharacterSyncCore.prepare(record,{selected:true,rightsConfirmed:true,localRecordVerified:true,publicIds:[]})).fingerprint;
  },result.id);
  expect(persisted).toBe(result.before);
});


test('private role Drive panel moves one selected card between separate browser contexts (mock OAuth)',async({browser})=>{
  test.setTimeout(90000);
  const cloud=[], requests=[];
  const contexts=[];
  const id='private-drive-panel-fixture';
  const setup=async()=>{
    const context=await browser.newContext({baseURL:'http://127.0.0.1:4173',serviceWorkers:'block'});contexts.push(context);
    await context.addInitScript(()=>{
      window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken(){
        o.callback({access_token:'fixture-token',expires_in:3600});
      }})}}};
    });
    const page=await context.newPage();
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(15000);
    await page.route(/\/js\/google-drive-config\.js(?:\?.*)?$/,route=>route.fulfill({
      contentType:'application/javascript',body:"window.BAOGoogleDriveConfig=Object.freeze({clientId:'mock-client',privateCharacterSyncEnabled:true});"
    }));
    await page.route(/^https:\/\/www\.googleapis\.com\/(?:upload\/)?drive\/v3\//,async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,DELETE,OPTIONS','access-control-allow-headers':'authorization,content-type'};
      if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
      const reply=options=>route.fulfill({...options,headers:{...cors,...options.headers}});
      requests.push({path:url.pathname,method});
      if(req.headers().authorization!=='Bearer fixture-token')return reply({status:401,json:{}});
      if(url.pathname.endsWith('/about'))return reply({json:{user:{permissionId:'same-mock-account'}}});
      if(method==='POST'&&url.pathname==='/upload/drive/v3/files'){
        const parts=req.postData().split('\r\n\r\n');
        const meta=JSON.parse(parts[1].split('\r\n--')[0]);
        const text=parts[2].split('\r\n--')[0];
        const file={id:'private-file-'+requests.length,name:meta.name,version:'1',size:String(Buffer.byteLength(text)),text};
        cloud.push(file);
        return reply({json:{id:file.id,name:file.name,version:file.version}});
      }
      if(method==='DELETE'){
        const at=cloud.findIndex(x=>url.pathname.endsWith('/'+x.id));
        if(at<0)return reply({status:404,json:{}});
        cloud.splice(at,1);return reply({status:204});
      }
      if(method==='GET'&&url.pathname==='/drive/v3/files'){
        return reply({json:{files:cloud.map(({text,...meta})=>meta),incompleteSearch:false}});
      }
      if(method==='GET'&&url.searchParams.get('alt')==='media'){
        const file=cloud.find(x=>url.pathname.endsWith('/'+x.id));
        return file?reply({contentType:'application/json',body:file.text}):reply({status:404,json:{}});
      }
      return reply({status:400,json:{error:{message:'unexpected mock route'}}});
    });
    await page.goto('./',{waitUntil:'domcontentloaded'});
    await expect.poll(()=>page.evaluate(()=>({drive:Boolean(window.BAOGoogleDriveSync),core:Boolean(window.BAOPrivateCharacterSyncCore),library:typeof CharacterEngine!=='undefined'&&typeof CharacterEngine.exportPrivateCharacter==='function'})),{timeout:12000,message:'Drive and character library loader readiness'}).toEqual({drive:true,core:true,library:true});
    return page;
  };
  const openPanel=async page=>{
    await page.locator('#bao-drive-button').evaluate(el=>el.click());
    const dialog=page.locator('#bao-drive-panel');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'連結 Google',exact:true}).click();
    await expect(dialog.getByRole('button',{name:'備份本機角色'})).toBeEnabled();
    return dialog;
  };
  try{
    const pc=await test.step('initialize desktop fixture',setup);
    await pc.evaluate(async id=>{
      await CharacterEngine.saveCustomAsync({id,name:'私人角色測試',greeting:'私人開場',system_prompt:'私人設定'});
      await CharacterEngine.saveCustomAsync({id:'private-unselected-fixture',name:'不選取角色',greeting:'其他開場',system_prompt:'其他設定'});
    },id);
    const source=await openPanel(pc);
    await source.getByRole('button',{name:'備份本機角色'}).click();
    const selectedLabel=source.getByText('私人角色測試',{exact:true});
    await expect(selectedLabel).toBeVisible();
    await expect(source.getByText('不選取角色',{exact:true})).toBeVisible();
    // A locator used by filter({has}) must be relative to its candidate, not rooted at the outer dialog.
    const row=selectedLabel.locator('..');
    await row.getByRole('button',{name:'選取備份',exact:true}).click();
    await expect(source.getByText('檢視將上傳的角色設定（含世界書及正則）')).toBeVisible();
    expect(cloud.length).toBe(0);
    await source.getByRole('button',{name:'確認備份自己有權儲存的角色'}).click();
    await expect(source.getByRole('status')).toContainText('私人角色已備份');
    expect(cloud.length).toBe(1);
    expect(cloud[0].name).toBe('bao-lab-private-character-v1-'+id+'.json');
    const phone=await test.step('initialize independent phone fixture',setup);await phone.setViewportSize({width:390,height:844});
    const target=await openPanel(phone);
    await target.getByRole('button',{name:'下載雲端角色'}).click();
    phone.once('dialog',dialog=>dialog.accept());
    await target.getByRole('button',{name:'下載到本機'}).click();
    await expect(target.getByRole('status')).toContainText('已下載私人角色');
    const restored=await phone.evaluate(async id=>(await CharacterEngine.exportPrivateCharacter(id)).character,id);
    expect(restored.system_prompt).toBe('私人設定');
    expect(restored.greeting).toBe('私人開場');
    expect(await phone.evaluate(()=>CharacterEngine.loadCustom().some(x=>x.id==='private-unselected-fixture'))).toBe(false);
    expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);
    expect(requests.some(x=>['PATCH','DELETE'].includes(x.method))).toBe(false);
    // Same account, same card ID: a single-end edit updates cloud, then the unchanged other device.
    await pc.evaluate(async id=>{
      const card=CharacterEngine.loadCustom().find(x=>x.id===id);
      await CharacterEngine.saveCustomAsync({...card,system_prompt:'更新後的私人設定'});
    },id);
    await source.getByRole('button',{name:'備份本機角色'}).click();
    await source.getByText('私人角色測試',{exact:true}).locator('..').getByRole('button',{name:'選取備份',exact:true}).click();
    await source.getByRole('button',{name:'確認備份自己有權儲存的角色'}).click();
    await expect(source.getByRole('status')).toContainText('私人角色已備份');
    await expect.poll(()=>cloud.length).toBe(1);
    expect(JSON.parse(cloud[0].text).record.character.system_prompt).toBe('更新後的私人設定');
    await target.getByRole('button',{name:'下載雲端角色'}).click();
    phone.once('dialog',dialog=>dialog.accept());
    await target.getByRole('button',{name:'下載到本機'}).click();
    await expect(target.getByRole('status')).toContainText('已下載私人角色');
    expect(await phone.evaluate(async id=>(await CharacterEngine.exportPrivateCharacter(id)).character.system_prompt,id)).toBe('更新後的私人設定');
    await target.getByRole('button',{name:'下載雲端角色'}).click();
    phone.once('dialog',dialog=>dialog.accept());
    await target.getByRole('button',{name:'刪除雲端角色備份'}).click();
    await expect(target.getByRole('status')).toContainText('雲端角色備份已刪除');
    expect(await phone.evaluate(async id=>Boolean(await CharacterEngine.exportPrivateCharacter(id)),id)).toBe(true);
    expect(cloud.length).toBe(1);
    expect(cloud[0].name).toBe('bao-lab-private-character-deleted-v1-'+id+'.json');
    expect(requests.some(x=>x.method==='PATCH')).toBe(false);
  }finally{await Promise.allSettled(contexts.map(c=>c.close()));}
});

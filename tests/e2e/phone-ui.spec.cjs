const { test, expect } = require('@playwright/test');
async function story(page, enabled = true) {
  await page.goto('/');
  await page.waitForFunction(() => window.BAOPhoneUI && App.characters?.length);
  await page.evaluate(enabled => {
    App.activeCharacter = CharacterEngine.normalize({
      id:'phone-e2e',name:'Phone E2E',system_prompt:'test',greeting:'start',
      phone_ui:enabled ? {
        enabled:true,userName:'유나',contactName:'지연',twitterHandle:'@private',
        weather:{place:'서울',temp:'23°',desc:'맑음',high:'26°',low:'19°'},
        events:[{time:'10:00',title:'커피'}],
        chat:[{time:'12:30',text:'안녕 <script>alert(1)</script>'},{time:'12:31',text:'네',from:'me'}],
        tweets:['오늘은 맑음'],
        calls:[{group:'오늘',items:[{type:'未接',time:'12:20',count:'2'}]}],
        instagram:{callerName:'지연',messages:[{from:'them',text:'안녕',delay:0}]},
        spotify:{playlistName:'비 오는 날',tracks:[{title:'한 곡',artist:'가수',duration:12}]}
      } : null
    });
    App.config = {narrativeMode:'world',displayMode:'text',persona:{name:'Player'},api:{model:'mock',baseUrl:'https://example.invalid',key:'test'},memory:{maxRounds:20,maxContext:32000,mode:'rounds',cache:false}};
    GameState.create(App.activeCharacter,App.config);
    Chat.reset();
    App.renderChatShell(false);
    App.showView('chat');
  },enabled);
}
test('opt-in launcher isolates existing stories and renders configurable phone apps',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,false);
  await expect(page.locator('#bao-phone-launch')).toHaveCount(0);
  await story(page,true);
  await expect(page.locator('#bao-phone-launch')).toHaveCount(1);
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-lock-clock')).toBeVisible();
  await page.locator('.bp-home-handle').click();
  await expect(page.locator('.bp-home-brand')).toHaveText('YoruOS');
  await expect(page.locator('.bp-home-clock')).toBeVisible();
  await expect(page.locator('.bp-home-details')).not.toHaveAttribute('open','');
  await expect(page.locator('.bp-notification-summary')).toHaveCount(0);
  await expect(page.locator('.bp-home .bp-statusbar')).toBeVisible();
  await page.screenshot({path:'test-results/phone-desktop-390.png'});
  await page.getByRole('button',{name:'通知中心',exact:true}).click();
  await expect(page.locator('.bp-notification-empty')).toHaveText('目前沒有未讀通知');
  const notificationScreen=page.locator('.bp-screen.bp-notifications');
  const notificationGeometry=await notificationScreen.evaluate(el=>({screen:el.clientHeight,frame:el.parentElement.clientHeight,empty:el.querySelector('.bp-notification-empty').getBoundingClientRect().bottom,footer:el.querySelector('.bp-home-handle').getBoundingClientRect().top}));
  expect(notificationGeometry.screen).toBeGreaterThanOrEqual(notificationGeometry.frame-1);
  expect(notificationGeometry.empty).toBeLessThanOrEqual(notificationGeometry.footer+1);
  await page.screenshot({path:'test-results/phone-notifications-390.png'});
  await page.locator('.bp-back').click();
  await expect(page.locator('.bp-inspection-entry')).toHaveCount(1);
  await expect(page.locator('.bp-inspection-entry')).toHaveText('探索角色手機');
  await page.locator('.bp-home-details summary').click();
  await expect(page.locator('.bp-widget')).toContainText(['서울','커피']);
  await page.locator('.bp-home-details summary').click();
  await page.locator('.bp-apps .bp-icon-phone').click();
  await expect(page.locator('.bp-call-info')).toContainText('未接');
  const callFooter=await page.locator('.bp-recent-calls').evaluate(el=>({tabs:el.querySelector('.bp-phone-tabs').getBoundingClientRect().bottom,handle:el.parentElement.querySelector('.bp-home-handle').getBoundingClientRect().top}));
  expect(Math.abs(callFooter.tabs-callFooter.handle)).toBeLessThanOrEqual(2);
  await page.screenshot({path:'test-results/phone-recent-calls-390.png'});
  await page.locator('.bp-phone-tabs').getByRole('button',{name:'聯絡人',exact:true}).click();
  await expect(page.locator('.bp-friend')).toHaveCount(2);
  await page.screenshot({path:'test-results/phone-contacts-390.png'});
  await page.locator('.bp-friend').last().click();
  await expect(page.locator('.bp-thread')).toContainText('안녕 <script>alert(1)</script>');
  await expect(page.locator('.bp-thread script')).toHaveCount(0);
  await page.evaluate(()=>{window.__phoneSendText='';App.sendMessage=(_ticket,phoneTurn)=>{window.__phoneSendText=phoneTurn?.text||document.getElementById('user-input').value;};});
  await page.locator('.bp-composer textarea').fill('오늘 밤에 봐');
  await page.locator('.bp-composer button[type=submit]').click();
  await expect(page.locator('.bao-phone-overlay')).toBeVisible();
  await expect(page.locator('.bp-composer textarea')).toHaveValue('오늘 밤에 봐');
  const text=await page.evaluate(()=>window.__phoneSendText);
  expect(text).toContain('오늘 밤에 봐');
  expect(text).toContain('KakaoTalk');
});
test('home shows a safe unread preview and app badge without consuming the notice',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    Chat.add('user','我繼續原本的行程。');
    Chat.add('assistant','收到訊息。'+BAOPhoneStoryCore.OPEN+JSON.stringify({chat:[{from:'them',text:'SYNTHETIC_PRIVATE_MESSAGE_01',time:'23:45'}]})+BAOPhoneStoryCore.CLOSE);
    App.saveStory(false);
  });
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  const home=page.locator('.bp-home-content');
  expect(await page.evaluate(()=>GameState.current.phoneUI?.notifications.filter(n=>!n.read).length)).toBe(1);
  const preview=home.locator('.bp-home-preview');
  await expect(preview).toHaveText('지연傳來一則文字訊息');
  await expect(home).not.toContainText('SYNTHETIC_PRIVATE_MESSAGE_01');
  await expect(home.locator('.bp-icon-kakao .bp-notification-badge')).toHaveText('1');
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications.filter(n=>!n.read).length)).toBe(1);
  await page.screenshot({path:'test-results/phone-home-unread-390.png'});
  await preview.click();
  await expect(page.locator('.bp-thread')).toContainText('SYNTHETIC_PRIVATE_MESSAGE_01');
  await page.locator('.bp-home-handle').click();
  await expect(home.locator('.bp-home-preview')).toHaveCount(0);
  await expect(home.locator('.bp-icon-kakao .bp-notification-badge')).toHaveCount(0);
  await expect(home.locator('.bp-notification-entry')).toHaveAttribute('aria-label','通知中心');
});
test('X, video call and Spotify remain purely optional interactive surfaces',async({page})=>{
  await story(page,true);
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await expect(page.locator('.bp-tweet')).toContainText('오늘은 맑음');
  await expect(page.locator('.bp-x-profile')).toHaveCount(0);
  await expect(page.locator('[data-phone-form="x-publish"]')).toHaveCount(0);
  const checkX=async view=>{
    for(const [width,height] of [[320,568],[360,740],[390,844],[430,932],[1280,800]]){
      await page.setViewportSize({width,height});
      const area=page.locator('.bp-x .bp-app-page');
      expect(await area.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await page.screenshot({path:'test-results/phone-x-'+view+'-'+width+'.png',animations:'disabled'});
    }
  };
  await checkX('feed');
  await page.getByRole('button',{name:'發文',exact:true}).click();
  await expect(page.locator('[data-phone-form="x-publish"]')).toBeVisible();
  await expect(page.locator('[data-phone-form="x-publish"]').getByRole('button',{name:'附照片'})).toBeVisible();
  await checkX('compose');
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page.locator('.bp-tweet')).toContainText('오늘은 맑음');
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-instagram').click();
  await expect(page.locator('.bp-ig-home')).toBeVisible();
  await expect(page.locator('.bp-ig-home h2')).toHaveText('유나');
  await expect(page.locator('.bp-call-ringing')).toHaveCount(0);
  await page.getByRole('button',{name:'視訊通話',exact:true}).click();
  await expect(page.locator('.bp-call-ringing')).toHaveText('來電中…');
  await page.locator('[data-phone-action="accept"]').click();
  await expect(page.locator('[data-phone-duration]')).toBeVisible();
  await page.locator('[data-phone-action="hangup"]').click();
  await expect(page.locator('.bp-ig-home')).toBeVisible();
  await page.locator('.bp-home-handle').click();
  await expect(page.locator('.bp-apps')).toBeVisible();
  await page.locator('.bp-apps .bp-icon-spotify').click();
  await expect(page.locator('.bp-track')).toHaveCount(1);
  await page.locator('.bp-track').click();
  await expect(page.locator('.bp-mini')).toBeVisible();
  await page.locator('.bp-mini-open').click();
  await expect(page.locator('.bp-seek')).toBeVisible();
  await page.locator('.bp-seek').evaluate(node=>{node.value='5';node.dispatchEvent(new Event('input',{bubbles:true}));});
  await expect(page.locator('.bp-current-time')).toHaveText('0:05');
  await page.keyboard.press('Escape');
  await expect(page.locator('.bao-phone-overlay')).toHaveCount(0);
});
test('local studio keeps phone presentation data on JSON round trip',async({page})=>{
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudio && window.BAOPhoneUICore);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('.studio-phone-raw > summary').click();
  await page.locator('[name=phone_ui_json]').fill(JSON.stringify({
    userName:'테스트',contactName:'친구',tweets:['기록'],spotify:{playlistName:'노래',tracks:[]},threads:[{id:'friends',name:'朋友群',messages:[{senderId:'xia',text:'群聊'}]}],notes:[{id:'memo',title:'筆記',text:'原文'}]
  }));
  const c=await page.evaluate(()=>{
    const card=BAOCharacterStudio.toExport();
    return {from:card.presentation.phone_ui, normalized:CharacterEngine.normalize(card).phone_ui};
  });
  expect(c.from.userName).toBe('테스트');
  expect(c.normalized.tweets[0].text).toBe('기록');
  expect(c.normalized.threads[0].messages[0].senderId).toBe('xia');
  expect(c.normalized.notes[0].text).toBe('原文');
});

test('studio simple phone fields and style advice survive draft reload and native export',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudio && window.BAOPhoneUICore);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('[name=name]').fill('雨港手機');
  await page.locator('[name=id]').fill('phone-author-sync');
  await page.locator('[name=system_prompt]').fill('原作世界設定');
  await page.locator('[name=greeting]').fill('雨停了。');
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('.studio-phone-raw > summary').click();
  await page.locator('[name=phone_ui_json]').fill(JSON.stringify({userName:'原主人',chat:[{text:'先前紀錄'}],weather:{place:'基隆'}}));
  await expect(page.locator('[name=phone_userName]')).toHaveValue('原主人');
  await page.locator('[name=phone_userName]').fill('林曼');
  await page.locator('[name=phone_contactName]').fill('小夏');
  await page.locator('[name=phone_storyTime]').fill('23:17');
  await page.locator('[name=phone_storyDate]').fill('雨港・週一');
  await page.locator('[name=phone_locale]').selectOption('ja-JP');
  expect(JSON.parse(await page.locator('[name=phone_ui_json]').inputValue()).userName).toBe('林曼');
  expect(JSON.parse(await page.locator('[name=phone_ui_json]').inputValue()).contactName).toBe('小夏');
  await page.locator('[name=recommended_styles]').fill('電影感, 自然口語, 電影感');
  await page.locator('#studio-save-draft').click();
  await expect(page.locator('#studio-status')).toContainText('草稿已儲存');
  await page.reload();
  await page.waitForFunction(()=>window.BAOCharacterStudioFlow && window.BAOCharacterStudio);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('#studio-jump-library').click();
  await page.locator('.studio-draft').filter({hasText:'雨港手機'}).click();
  await expect(page.locator('[name=phone_userName]')).toHaveValue('林曼');
  await expect(page.locator('[name=phone_contactName]')).toHaveValue('小夏');
  const card=await page.evaluate(()=>BAOCharacterStudio.toExport());
  expect(card.presentation.phone_ui.chat[0].text).toBe('先前紀錄');
  expect(card.presentation.phone_ui.weather.place).toBe('基隆');
  expect(card.presentation.phone_ui.storyTime).toBe('23:17');
  expect(card.presentation.phone_ui.storyDate).toBe('雨港・週一');
  expect(card.presentation.phone_ui.locale).toBe('ja-JP');
  expect(card.presentation.narrative.recommended_styles).toEqual(['電影感','自然口語']);
  expect(card.content.system_prompt).toBe('原作世界設定');
  expect(JSON.stringify(card)).not.toContain('playerPortrayal');
  await page.locator('[name=phone_ui_enabled]').uncheck();
  expect((await page.evaluate(()=>BAOCharacterStudio.toExport())).presentation.phone_ui).toBeUndefined();
});


test('studio phone builder works without JSON and expanded references stay inside the page',async({page})=>{
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudio && window.BAOCharacterStudioFlow && window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await expect(page.locator('.studio-editor')).toHaveAttribute('data-studio-simple','false');
  await expect(page.locator('#studio-flow-shell')).toBeVisible();
  await page.locator('#studio-flow-shell [data-flow-step="appearance"]').click();
  await page.locator('[name=phone_ui_enabled]').check();
  await expect(page.locator('[data-phone-builder]')).toBeVisible();

  await page.locator('[name=phone_userName]').fill('林曼');
  await page.locator('[data-phone-contact-name]').fill('小夏');
  await page.locator('[data-phone-add-contact]').click();
  await expect(page.locator('[data-phone-contact-list]')).toContainText('小夏');

  await page.locator('.studio-phone-participant').filter({hasText:'小夏'}).locator('input').check();
  await page.locator('[data-phone-thread-message]').fill('晚點見。');
  await page.locator('[data-phone-thread-sender]').selectOption({label:'小夏'});
  await page.locator('[data-phone-add-thread]').click();
  await expect(page.locator('[data-phone-thread-list]')).toContainText('小夏');

  await page.locator('[data-phone-note-title]').fill('線索');
  await page.locator('[data-phone-note-text]').fill('碼頭的置物櫃編號是 0427。');
  await page.locator('[data-phone-add-note]').click();
  await page.locator('[data-phone-photo-src]').fill('https://example.com/rain-port.jpg');
  await page.locator('[data-phone-photo-title]').fill('雨夜碼頭');
  await page.locator('[data-phone-add-photo]').click();

  await page.locator('.studio-phone-mechanisms > summary').click();
  await page.locator('[data-phone-lock-target]').selectOption({label:'聊天室 · 小夏'});
  await page.locator('[data-phone-lock-code]').fill('0427');
  await page.locator('[data-phone-lock-hint]').fill('四位數故事密碼');
  await page.locator('[data-phone-add-lock]').click();
  await page.locator('[data-phone-event-source]').selectOption({label:'備忘錄 · 線索'});
  await page.locator('[data-phone-event-unlock]').selectOption({label:'聊天室 · 小夏'});
  await page.locator('[data-phone-event-notification]').fill('聊天室已解鎖');
  await page.locator('[data-phone-add-event]').click();

  const phone=await page.evaluate(()=>BAOCharacterStudio.toExport().presentation.phone_ui);
  expect(phone.userName).toBe('林曼');
  expect(phone.contacts[0].name).toBe('小夏');
  expect(phone.threads[0].messages[0].text).toBe('晚點見。');
  expect(phone.notes[0].title).toBe('線索');
  expect(phone.photos[0].title).toBe('雨夜碼頭');
  expect(phone.interactions.locks[0].code).toBe('0427');
  expect(phone.interactions.events[0].notification).toBe('聊天室已解鎖');

  await page.locator('.studio-phone-raw > summary').click();
  const referenceSummaries=page.locator('.studio-phone-raw details > summary');
  for(let i=0;i<await referenceSummaries.count();i++) await referenceSummaries.nth(i).click();
  const overflow=await page.evaluate(()=>({
    doc:document.documentElement.scrollWidth-innerWidth,
    editor:document.querySelector('.studio-editor').scrollWidth-document.querySelector('.studio-editor').clientWidth
  }));
  expect(overflow.doc).toBeLessThanOrEqual(1);
  expect(overflow.editor).toBeLessThanOrEqual(1);
});


test('studio author can create a multi-contact group chat without editing JSON',async({page})=>{
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudio && window.BAOCharacterStudioFlow && window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await expect(page.locator('.studio-editor')).toHaveAttribute('data-studio-simple','false');
  await expect(page.locator('#studio-flow-shell')).toBeVisible();
  await page.locator('#studio-flow-shell [data-flow-step="appearance"]').click();
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('[name=phone_userName]').fill('玩家');

  for(const name of ['小夏','林曼','曼曼']){
    await page.locator('[data-phone-contact-name]').fill(name);
    await page.locator('[data-phone-add-contact]').click();
  }
  await expect(page.locator('[data-phone-contact-list] li')).toHaveCount(3);

  for(const name of ['小夏','林曼','曼曼']){
    await page.locator('.studio-phone-participant').filter({hasText:name}).locator('input').check();
  }
  await expect(page.locator('[data-phone-thread-sender] option')).toHaveText(['手機主人 · 玩家','小夏','林曼','曼曼']);
  await page.locator('[data-phone-thread-name]').fill('今晚去哪？');
  await page.locator('[data-phone-thread-message]').fill('我到了，你們呢？');
  await page.locator('[data-phone-thread-sender]').selectOption({label:'林曼'});
  await page.locator('[data-phone-add-thread]').click();

  await expect(page.locator('[data-phone-thread-list]')).toContainText('今晚去哪？');
  await expect(page.locator('[data-phone-thread-list]')).toContainText('群組');
  await expect(page.locator('[data-phone-thread-list]')).toContainText('小夏、林曼、曼曼');

  const phone=await page.evaluate(()=>BAOCharacterStudio.toExport().presentation.phone_ui);
  expect(phone.contacts.map(contact=>contact.name)).toEqual(['小夏','林曼','曼曼']);
  expect(phone.threads).toHaveLength(1);
  expect(phone.threads[0].name).toBe('今晚去哪？');
  expect(phone.threads[0].participants).toHaveLength(3);
  const memberNames=phone.threads[0].participants.map(id=>phone.contacts.find(contact=>contact.id===id)?.name);
  expect(memberNames).toEqual(['小夏','林曼','曼曼']);
  const linMan=phone.contacts.find(contact=>contact.name==='林曼');
  expect(phone.threads[0].messages[0]).toMatchObject({
    from:'them',senderId:linMan.id,senderName:'林曼',text:'我到了，你們呢？'
  });

  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

for (const width of [320,1280]) test(`multiple chat recipients, documents and story clock work at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({
      userName:'玩家',storyTime:'23:17',storyDate:'大燁三年・冬月',apps:['kakao','photos','notes'],
      contacts:[{id:'xia',name:'小夏'},{id:'man',name:'林曼'}],
      threads:[{id:'private',name:'小夏',participants:['xia'],messages:[{senderId:'xia',text:'私訊內容'}]},
        {id:'group',name:'雨港朋友群',participants:['xia','man'],messages:[{senderId:'man',text:'只有群裡看得到'}]}],
      photos:[{id:'rain',src:'assets/bao-mark.svg',title:'雨港照片',caption:'收到的雨景'}],
      notes:[{id:'memo',title:'待辦',text:'<script>window.__injected=1</script>\n下班買牛奶'}]
    });
    // Invalid media is removed by the adapter; use a valid inline bitmap for the actual picture.
    App.activeCharacter.phone_ui.photos=[{id:'rain',src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6e7sAAAAASUVORK5CYII=',title:'雨港照片',caption:'收到的雨景'}];
    window.__phoneSendText='';App.sendMessage=(_ticket,phoneTurn)=>{window.__phoneSendText=phoneTurn?.text||document.getElementById('user-input').value;};
  });
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-lock-clock')).toHaveText('23:17');
  await expect(page.locator('.bp-lock-date')).toHaveText('大燁三年・冬月');
  await page.locator('.bp-home-handle').click();
  await expect(page.locator('.bp-apps .bp-icon')).toHaveCount(3);
  await expect(page.locator('.bp-dock')).toHaveCount(0);
  await expect(page.locator('.bp-home-clock')).toHaveText('23:17');
  await expect(page.locator('.bp-home-date')).toHaveText('大燁三年・冬月');
  await expect(page.locator('.bp-home .bp-home-clock-source')).toHaveText('故事時間');
  await page.locator('.bp-apps .bp-icon-photos').click();
  await page.locator('.bp-photo-item').click();
  await expect(page.locator('.bp-photo-full')).toBeVisible();
  await expect(page.locator('.bp-document')).toHaveText('收到的雨景');
  await page.locator('.bp-back').click();
  await expect(page.locator('.bp-photo-item')).toHaveCount(1);
  const collection=page.locator('.bp-player-photo-folder');
  await expect(collection).not.toHaveAttribute('open','');
  await expect(collection.locator('.image-generation')).toBeHidden();
  await page.screenshot({path:'test-results/phone-album-'+width+'.png'});
  await collection.locator('summary').click();
  await expect(collection.locator('.image-generation')).toBeVisible();
  await collection.locator('summary').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-notes').click();
  await page.locator('.bp-note-item').click();
  await expect(page.locator('.bp-document')).toContainText('下班買牛奶');
  expect(await page.evaluate(()=>window.__injected)).toBeUndefined();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await page.locator('[data-phone-action="thread:0"]').click();
  await expect(page.locator('.bp-thread')).toContainText('私訊內容');
  await expect(page.locator('.bp-thread')).not.toContainText('只有群裡看得到');
  await page.locator('.bp-back').click();
  await page.locator('[data-phone-action="thread:1"]').click();
  await expect(page.locator('.bp-thread')).toContainText('林曼');
  await expect(page.locator('.bp-thread')).toContainText('只有群裡看得到');
  await page.locator('.bp-composer textarea').fill('大家晚安');
  const box=await page.locator('.bp-composer textarea').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);
  await page.locator('.bp-composer button[type=submit]').click();
  await expect.poll(()=>page.evaluate(()=>window.__phoneSendText)).toContain('雨港朋友群 發送訊息｜聊天室 ID：group');
});

for (const viewport of [{width:320,height:568},{width:390,height:480},{width:1440,height:900}]) {
 test(`phone has reachable touch navigation and keyboard exit at ${viewport.width}x${viewport.height}`,async({page})=>{
  await page.setViewportSize(viewport);await story(page,true);
  const opener=page.locator('#bao-phone-launch');await opener.click();
  const overlay=page.locator('.bao-phone-overlay');
  const close=overlay.getByRole('button',{name:'關閉手機',exact:true});
  await expect(close).toBeFocused();
  await expect(page.locator('.app-shell')).toHaveAttribute('inert','');
  const box=await close.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(viewport.height);
  // The visible 5px line has a 44px target; clicking above the line also works.
  const unlock=overlay.getByRole('button',{name:'解鎖手機',exact:true});
  expect((await unlock.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await unlock.click({position:{x:60,y:5}});await expect(overlay.locator('.bp-apps')).toBeVisible();
  const home=overlay.getByRole('button',{name:'返回手機桌面',exact:true});
  expect((await home.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const appButtons=overlay.locator('.bp-apps .bp-icon');
  await expect(appButtons).toHaveCount(7);
  for(const app of await appButtons.all()){
    const bounds=await app.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(44);expect(bounds.height).toBeGreaterThanOrEqual(44);
    await expect(app.locator('svg')).toHaveCount(1);
  }
  expect(await overlay.locator('.bp-home-content').evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
  await appButtons.last().click();
  await expect(overlay.locator('.bp-app-header')).toContainText('備忘錄');
  await home.click({position:{x:60,y:5}});
  await close.focus();await page.keyboard.press('Tab');
  expect(await overlay.evaluate(n=>n.contains(document.activeElement))).toBe(true);
  await page.screenshot({path:`test-results/phone-navigation-${viewport.width}.png`});
  await close.click();await expect(overlay).toHaveCount(0);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert','');await expect(opener).toBeFocused();
 });
}


for(const width of [320,390,1440])test('long Phone threads preserve separate reading positions at '+width+'px',async({page},testInfo)=>{
  await page.setViewportSize({width,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    const messages=prefix=>Array.from({length:150},(_,i)=>({from:i%2?'me':'them',senderId:'a',text:prefix+' '+i+' '+('閱讀測試 '.repeat(12))}));
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,userName:'玩家',apps:['kakao','x','photos'],contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],
      threads:[{id:'private-a',name:'A 私訊',participants:['a'],messages:messages('私訊')},{id:'group-ab',name:'AB 群組',participants:['a','b'],messages:messages('群組')}]});
    App.renderChatShell(false);
  });
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  const thread=page.locator('.bp-thread');
  const metrics=()=>thread.evaluate(n=>({top:n.scrollTop,max:n.scrollHeight-n.clientHeight,rows:n.querySelectorAll('.bp-chat-row').length,nodes:n.querySelectorAll('*').length}));
  const open=async(name,count=50)=>{const start=Date.now();await page.locator('[data-phone-action^="thread:"]').filter({hasText:name}).click();await expect(thread.locator('.bp-chat-row')).toHaveCount(count);const m=await metrics();testInfo.annotations.push({type:'phone-long-thread',description:JSON.stringify({width,name,elapsedMs:Date.now()-start,...m})});return m;};
  const initial=await open('A 私訊');expect(initial.max).toBeGreaterThan(400);expect(initial.max-initial.top).toBeLessThanOrEqual(24);
  await expect(thread).not.toContainText('私訊 0 ');
  await page.locator('.bp-composer textarea').fill('保留歷史載入草稿');
  await expect(thread).toHaveAttribute('data-virtual-history','1');
  await thread.evaluate(n=>{n.scrollTop=0;});
  await expect(thread).toContainText('私訊 0 ');
  await expect(thread.locator('.bp-chat-row')).toHaveCount(50);
  await expect(thread).not.toContainText('私訊 149 ');
  await thread.evaluate(n=>{n.scrollTop=n.scrollHeight;});
  await expect(thread).toContainText('私訊 149 ');
  await expect(thread.locator('.bp-chat-row')).toHaveCount(50);
  await expect(thread).not.toContainText('私訊 0 ');
  await page.locator('.bp-conversation-more > summary').click();
  await page.getByRole('button',{name:'顯示完整歷史訊息'}).click();
  await expect(thread.locator('.bp-chat-row')).toHaveCount(150);
  await expect(thread).toContainText('私訊 0 ');await expect(thread.locator('.bp-history-more')).toHaveCount(0);
  await expect(page.locator('.bp-composer textarea')).toHaveValue('保留歷史載入草稿');
  await thread.evaluate(n=>{n.scrollTop=200;});const saved=(await metrics()).top;
  await page.locator('.bp-back').click();
  const group=await open('AB 群組');expect(group.max-group.top).toBeLessThanOrEqual(24);
  await page.locator('.bp-conversation-more > summary').click();
  await page.getByRole('button',{name:'顯示完整歷史訊息'}).click();
  await expect(thread.locator('.bp-chat-row')).toHaveCount(150);
  await thread.evaluate(n=>{n.scrollTop=350;});const groupSaved=(await metrics()).top;
  await page.locator('.bp-back').click();await open('A 私訊',150);
  expect(Math.abs((await metrics()).top-saved)).toBeLessThanOrEqual(2);
  await expect(thread).not.toContainText('群組 0 ');
  await page.locator('.bp-back').click();await open('AB 群組',150);
  expect(Math.abs((await metrics()).top-groupSaved)).toBeLessThanOrEqual(2);
  await page.getByRole('button',{name:'關閉手機'}).click();
  await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-kakao').click();
  await open('A 私訊',150);expect(Math.abs((await metrics()).top-saved)).toBeLessThanOrEqual(2);
});


test('Phone header swipe returns safely and respects reduced motion',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await story(page,true);
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-phone').click();
  const swipe=async(selector,dx,dy,cancel=false)=>page.locator(selector).evaluate((node,{dx,dy,cancel})=>{
    const options={bubbles:true,pointerId:17,pointerType:'touch',isPrimary:true,clientX:30,clientY:100};
    node.dispatchEvent(new PointerEvent('pointerdown',options));
    if(cancel)node.dispatchEvent(new PointerEvent('pointercancel',options));
    node.dispatchEvent(new PointerEvent('pointerup',{...options,clientX:30+dx,clientY:100+dy}));
  },{dx,dy,cancel});
  await expect(page.locator('.bp-app-page')).toHaveCSS('animation-name','none');
  await swipe('.bp-app-header strong',90,80);
  await expect(page.locator('.bp-phone-tabs')).toBeVisible();
  await swipe('.bp-app-header strong',90,0,true);
  await expect(page.locator('.bp-phone-tabs')).toBeVisible();
  await swipe('.bp-back',90,0);
  await expect(page.locator('.bp-phone-tabs')).toBeVisible();
  await swipe('.bp-app-header strong',90,0);
  await expect(page.locator('.bp-apps')).toBeVisible();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await page.locator('.bp-friend').last().click();
  await page.locator('.bp-composer textarea').fill('保留草稿');
  await swipe('.bp-app-header strong',90,0);
  await expect(page.locator('.bp-composer textarea')).toHaveValue('保留草稿');
  await expect(page.locator('.bp-thread')).toBeVisible();
});


test('virtual Phone history unmounts and restores an old photo with its original reply',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'A',apps:['kakao'],chat:Array.from({length:150},(_,i)=>({from:'them',text:'舊訊息 '+i}))});
    Chat.messages.push({id:'photo-user',role:'user',content:'【KakaoTalk｜對 A 發送訊息】照片'},
      {id:'photo-reply',role:'assistant',content:'照片提議',phonePatch:{chat:[{from:'them',text:'舊訊息 0'}],photoOffer:{threadId:'',kind:'selfie',description:'測試照片'}}});
    App.renderChatShell(false);
  });
  await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('.bp-friend').last().click();
  const thread=page.locator('.bp-thread');
  await expect(thread.locator('.bp-chat-row:not(.bp-dm-photo)')).toHaveCount(50);
  await expect(thread).toHaveAttribute('data-virtual-history','1');
  await expect(thread.locator('.bp-dm-photo')).toHaveCount(0);
  await thread.evaluate(n=>{n.scrollTop=0;});
  await expect(thread.locator('.bp-dm-photo')).toHaveCount(1);
  await expect(thread.locator('.bp-chat-row:not(.bp-dm-photo)')).toHaveCount(50);
  await expect(thread.locator('.bp-dm-photo')).toContainText('測試照片');
  expect(await thread.locator('.bp-dm-photo').evaluate(node=>node.previousElementSibling?.dataset.phoneMessageIndex)).toBe('0');
  await thread.evaluate(n=>{n.scrollTop=n.scrollHeight;});
  await expect(thread.locator('[data-phone-message-index="149"]')).toHaveCount(1);
  await expect(thread.locator('.bp-dm-photo')).toHaveCount(0);
  await thread.evaluate(n=>{n.scrollTop=0;});
  await expect(thread.locator('.bp-dm-photo')).toHaveCount(1);
  expect(await thread.locator('.bp-dm-photo').evaluate(node=>node.previousElementSibling?.dataset.phoneMessageIndex)).toBe('0');
  await thread.locator('.bp-dm-photo button').focus();
  await expect(thread).not.toHaveAttribute('data-virtual-history','1');
  await expect(thread.locator('.bp-chat-row:not(.bp-dm-photo)')).toHaveCount(150);
  await expect(thread.locator('.bp-dm-photo')).toHaveCount(1);
});


test('duplicate photo reply candidates keep full history and use original message text',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'A',apps:['kakao'],chat:Array.from({length:150},(_,i)=>({from:'them',senderId:'A',text:i===0||i===149?'一樣的台詞':'舊訊息 '+i,kind:i===149?'voice':'text'}))});
    Chat.messages.push({id:'photo-user',role:'user',content:'【KakaoTalk｜對 A 發送訊息】照片'},
      {id:'photo-reply',role:'assistant',content:'照片提議',phonePatch:{chat:[{from:'them',text:'一樣的台詞'}],photoOffer:{threadId:'',kind:'selfie',description:'重複台詞照片'}}});
    App.renderChatShell(false);
  });
  await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('.bp-friend').last().click();
  const thread=page.locator('.bp-thread');
  await expect(thread.locator('.bp-history-more')).toHaveCount(0);
  await expect(thread.locator('.bp-chat-row:not(.bp-dm-photo)')).toHaveCount(150);
  await expect(thread.locator('.bp-dm-photo')).toHaveCount(1);
  expect(await thread.locator('.bp-dm-photo').evaluate(node=>node.previousElementSibling?.dataset.phoneMessageIndex)).toBe('149');
  await expect(thread.locator('[data-phone-message-index="149"]')).toHaveAttribute('data-voice-message','1');
  await expect(thread.locator('[data-phone-message-index="149"] .bp-voice-transcript')).toContainText('一樣的台詞');
});


test('virtual text history keeps voice interaction accessible and does not remount the composer',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'A',apps:['kakao'],chat:Array.from({length:150},(_,i)=>({from:'them',senderId:'A',kind:i===0?'voice':'text',text:'不同長度 '+i+' '+('文字 '.repeat(i%12+1))}))});
    App.renderChatShell(false);
  });
  await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('.bp-friend').last().click();
  const thread=page.locator('.bp-thread');
  await expect(thread).toHaveAttribute('data-virtual-history','1');
  await page.locator('.bp-composer textarea').fill('保留輸入');
  await thread.evaluate(n=>{n.scrollTop=0;});
  await expect(thread.locator('[data-phone-message-index="0"]')).toHaveCount(1);
  await expect(thread.locator('[data-phone-message-index="149"]')).toHaveCount(0);
  await expect(thread.locator('[data-phone-message-index="0"] .bp-voice-transcript')).toContainText('不同長度 0');
  const control=thread.locator('[data-phone-message-index="0"] [data-voice-phone-play]');
  await control.focus();
  await expect(thread).not.toHaveAttribute('data-virtual-history','1');
  await expect(thread.locator('[data-phone-message-index]')).toHaveCount(150);
  await expect(control).toBeFocused();
  await expect(page.locator('.bp-composer textarea')).toHaveValue('保留輸入');
});

for (const width of [320,390,430,1280]) {
  test('phone launcher preserves story title space at '+width+'px', async ({page})=>{
    await page.setViewportSize({width,height:844});
    await story(page,true);
    await page.waitForFunction(()=>Boolean(window.BAOQuickSetup && document.querySelector('.chat-topline h2')));
    const launcher=page.locator('#bao-phone-launch');
    await expect(launcher).toBeVisible();
    await expect(launcher).toHaveAccessibleName(/開啟作品手機介面/);
    const box=await launcher.boundingBox();
    if(width<=820){
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeLessThanOrEqual(45);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await expect(launcher.locator('.bp-launch-label')).toBeHidden();
      expect((await page.locator('.chat-title-copy h2').boundingBox()).width).toBeGreaterThanOrEqual(56);
    }else{
      await expect(launcher.locator('.bp-launch-label')).toBeVisible();
    }
    await page.locator('#user-input').fill('保留我的故事草稿');
    await page.screenshot({path:'test-results/phone-launcher-'+width+'.png'});
    await launcher.click();
    await expect(page.locator('.bp-lock-clock')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.bao-phone-overlay')).toHaveCount(0);
    await expect(page.locator('#user-input')).toHaveValue('保留我的故事草稿');
  });
}

for(const viewport of [{width:320,height:568},{width:390,height:900},{width:1280,height:900}]){
  test('story phone shows clock source once and all authored agenda entries at '+viewport.width+'px',async({page})=>{
    await page.setViewportSize(viewport);
    await story(page,true);
    await page.evaluate(()=>{
      App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({
        enabled:true,userName:'小夏',apps:['notes'],storyTime:'03:17',
        events:Array.from({length:8},(_,i)=>({time:String(i+8).padStart(2,'0')+':00',title:'行程 '+(i+1)+'：雨港的完整生活安排'}))
      });
      GameState.current.time='03:17';
      delete GameState.current.worldClock;
    });
    await page.locator('#bao-phone-launch').click();
    const overlay=page.locator('.bao-phone-overlay');
    await expect(overlay.locator('.bp-lock-clock')).toHaveText('03:17');
    await expect(overlay.locator('.bp-lock-date')).toBeHidden();
    await expect(overlay.locator('.bp-home-clock-source')).toHaveText('故事時間');
    await overlay.locator('.bp-home-handle').click();
    await expect(overlay.locator('.bp-home-clock')).toHaveText('03:17');
    await expect(overlay.locator('.bp-home-date')).toBeHidden();
    await expect(overlay.locator('.bp-home-clock-source')).toHaveText('故事時間');
    const details=overlay.locator('.bp-home-details');
    await expect(details).not.toHaveAttribute('open','');
    await expect(details.locator('.bp-agenda').first()).toBeHidden();
    await details.locator('summary').click();
    await expect(details.locator('.bp-agenda')).toHaveCount(8);
    const last=details.locator('.bp-agenda').last();
    await expect(last).toHaveText('15:00  行程 8：雨港的完整生活安排');
    await last.scrollIntoViewIfNeeded();
    expect(await last.evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true);
    expect(await overlay.locator('.bp-home-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await page.screenshot({path:'test-results/phone-agenda-'+viewport.width+'.png'});
    await details.locator('summary').click();
    await expect(details.locator('.bp-agenda').first()).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
  });
}


test('Phone owner, legacy caller and X profile never share an inferred portrait',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    const portrait='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==';
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'Contact',twitterHandle:'@fiction',apps:['kakao','x'],instagram:{callerName:'Contact',avatar:portrait}});
    App.renderChatShell(false);
  });
  await page.locator('#bao-phone-launch').click();
  await page.getByRole('button',{name:'解鎖手機'}).click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  const owner=page.locator('.bp-friend').first(), contact=page.locator('.bp-friend').last();
  await expect(owner).toContainText('Player');
  await expect(owner.locator('img')).toHaveCount(0);
  await expect(contact.locator('img')).toHaveCount(1);
  await owner.click();
  await expect(page.locator('.bp-profile-avatar')).toHaveClass(/bp-image-fallback/);
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await expect(page.locator('.bp-x-profile')).toHaveCount(0);
  await expect(page.locator('[data-phone-form="x-publish"]')).toHaveCount(0);
  await page.getByRole('button',{name:'個人資料',exact:true}).click();
  await expect(page.locator('.bp-x-profile')).toContainText('@fiction');
  await expect(page.locator('.bp-x-profile')).toContainText('Player');
  await expect(page.locator('.bp-x-profile img')).toHaveCount(0);
  await page.getByRole('button',{name:'關閉手機'}).click();
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({...App.activeCharacter.phone_ui,userName:'Player',twitterHandle:'@player'});
    GameState.current.config.persona={...GameState.current.config.persona,name:'Player',avatar:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkYPjPwMDAxMDAwMDAAAALHwEDmIWXfgAAAABJRU5ErkJggg=='};
    App.renderChatShell(false);
  });
  await page.locator('#bao-phone-launch').click();
  await page.getByRole('button',{name:'解鎖手機'}).click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await expect(owner).toContainText('Player');
  await expect(owner.locator('img')).toHaveCount(1);
  expect(await owner.locator('img').getAttribute('src')).not.toBe(await contact.locator('img').getAttribute('src'));
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await page.getByRole('button',{name:'個人資料',exact:true}).click();
  await expect(page.locator('.bp-x-profile')).toContainText('Player');
  await expect(page.locator('.bp-x-profile')).toContainText('@player');
  await expect(page.locator('.bp-x-profile img')).toHaveAttribute('src',await page.evaluate(()=>GameState.current.config.persona.avatar));
});

test('Lock screen accepts upward swipe, rejects sideways and cancelled gestures',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,true);
  await page.locator('#bao-phone-launch').click();
  const lock=page.locator('.bp-screen.bp-lock');
  await expect(lock).toBeVisible();
  expect(await lock.evaluate(node=>getComputedStyle(node).touchAction)).toContain('pan-x');
  const swipe=async(dx,dy,cancel=false)=>lock.evaluate((node,{dx,dy,cancel})=>{
    const opt={bubbles:true,pointerId:31,pointerType:'touch',isPrimary:true,button:0,clientX:100,clientY:400};
    node.dispatchEvent(new PointerEvent('pointerdown',opt));
    if(cancel)node.dispatchEvent(new PointerEvent('pointercancel',opt));
    node.dispatchEvent(new PointerEvent('pointerup',{...opt,clientX:100+dx,clientY:400+dy}));
  },{dx,dy,cancel});
  await swipe(100,-60);
  await expect(lock).toBeVisible();
  await swipe(0,-120,true);
  await expect(lock).toBeVisible();
  await swipe(4,-120);
  await expect(page.locator('.bp-home-brand')).toBeVisible();
});


test('lock content follows the drag and resets safely without opening the phone',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await story(page,true);
  await page.locator('#bao-phone-launch').click();
  const lock=page.locator('.bp-screen.bp-lock');
  const drag=async(dx,dy,cancel=true)=>lock.evaluate((node,{dx,dy,cancel})=>{
    const opt={bubbles:true,pointerId:32,pointerType:'touch',isPrimary:true,button:0,clientX:120,clientY:450};
    const part=node.querySelector('.bp-lock-main');
    const handle=node.querySelector('.bp-home-handle');
    handle.dispatchEvent(new PointerEvent('pointerdown',opt));
    node.dispatchEvent(new PointerEvent('pointermove',{...opt,clientX:120+dx,clientY:450+dy}));
    const moved=getComputedStyle(part).transform;
    node.dispatchEvent(new PointerEvent(cancel?'pointercancel':'pointerup',{...opt,clientX:120+dx,clientY:450+dy}));
    // A pointer-generated click after a drag must not unlock.
    handle.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,cancelable:true}));
    return {moved,reset:getComputedStyle(part).transform};
  },{dx,dy,cancel});
  const upward=await drag(0,-100);
  expect(upward.moved).toBe('matrix(1, 0, 0, 1, 0, -100)');
  expect(upward.reset).toBe('none');
  await expect(lock).toBeVisible();
  const short=await drag(0,-28,false);
  expect(short.moved).toBe('matrix(1, 0, 0, 1, 0, -28)');
  expect(short.reset).toBe('none');
  await expect(lock).toBeVisible();
  const sideways=await drag(100,-12,false);
  expect(sideways.moved).toBe('none');
  await expect(lock).toBeVisible();
  await page.getByRole('button',{name:'解鎖手機'}).click();
  await expect(page.locator('.bp-home-brand')).toBeVisible();
});

for(const width of [320,360,390,430,1440])test('phone conversation keeps message actions compact at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:844});
  await story(page,true);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'林澄',apps:['kakao'],chat:[
      {from:'them',time:'22:41',text:'你到家了嗎？剛剛下雨，我還在想你有沒有帶傘。看到訊息記得跟我說一聲。'},
      {from:'me',time:'22:43',text:'剛到家，別擔心。'},
      {from:'them',senderId:'林澄',time:'22:44',kind:'voice',text:'那就好。早點休息，明天再聊。'}
    ]});
    BAOStoryLibrary.beginStory('手機介面測試');
    Chat.add('assistant','開場');
    App.renderChatShell(false);
    App.saveStory(false);
  });
  await page.evaluate(()=>BAOStorageWriteGuard.whenIdle());
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await page.locator('.bp-friend').last().click();
  const thread=page.locator('.bp-thread');
  await expect(thread.locator('[data-phone-message-index]')).toHaveCount(3);
  await expect(thread.locator('[data-phone-message-index="0"] [data-voice-phone-play]')).toHaveCount(1);
  await expect(thread.locator('[data-phone-message-index="1"] [data-voice-phone-play]')).toHaveCount(0);
  await expect(thread.locator('[data-phone-message-index="2"] .bp-voice-bubble [data-voice-phone-play]')).toHaveCount(1);
  await expect(thread.getByRole('button',{name:'停止朗讀',exact:true})).toHaveCount(0);
  await expect(page.locator('.bp-status-icons svg')).toHaveCount(3);
  await expect(page.locator('.bp-composer').getByRole('button',{name:'附照片',exact:true})).toBeVisible();
  await expect(page.locator('.bp-composer').getByRole('button',{name:'語音訊息',exact:true})).toBeVisible();
  await expect(page.locator('.bp-dm-photo-controls')).toBeHidden();
  await expect(page.locator('.bp-voice-inline-host')).toBeHidden();
  const textAction=thread.locator('[data-phone-message-index="0"] [data-voice-phone-play]');
  await expect(textAction).toBeHidden();
  await expect(page.locator('.bp-app-header').getByRole('button',{name:'角色語音設定'})).toHaveCount(0);
  await page.locator('.bp-conversation-more > summary').click();
  await expect(page.locator('.bp-app-header').getByRole('button',{name:'角色語音設定'})).toBeVisible();
  await page.locator('.bp-conversation-more > summary').click();
  await thread.locator('[data-phone-message-index="0"] .bp-message-summary').click();
  await expect(textAction).toBeVisible();
  const send=page.locator('.bp-composer').getByRole('button',{name:'傳送訊息',exact:true});
  await expect(send.locator('svg')).toHaveCount(1);
  for(const control of await thread.locator('[data-voice-phone-play]').all()){
    const bounds=await control.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  expect(await thread.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
  await thread.locator('[data-phone-message-index="0"] .bp-message-summary').click();
  await expect(textAction).toBeHidden();
  await expect(thread.locator('[data-phone-message-index="0"] .bp-message-avatar')).toBeVisible();
  await expect(thread.locator('[data-phone-message-index="0"] .bp-message-time')).toHaveText('22:41');
  await expect(thread.locator('[data-phone-message-index="0"] .bp-sender')).toHaveText('林澄');
  await expect(thread.locator('[data-phone-message-index="0"] .bp-bubble')).toContainText('看到訊息記得跟我說一聲');
  await expect(page.locator('.bp-composer textarea[name=text]')).toBeVisible();
  await expect(thread.locator('[data-phone-message-index="1"] .bp-message-avatar')).toHaveCount(0);
  await page.screenshot({path:'test-results/phone-message-controls-'+width+'.png'});
});

test('phone multiline text and every accepted reply remain inside the conversation',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await story(page,true);
  await page.waitForFunction(()=>window.BAOPhoneStoryBridge?.enabled());
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'A',apps:['kakao'],storyTime:'23:17'});
    GameState.current.time='23:44';
    window.__phoneSent=0;
    App.sendMessage=async(_ticket,phoneTurn)=>{
      const input=document.getElementById('user-input');
      Chat.add('user',phoneTurn?.text||input.value);if(!phoneTurn)input.value='';window.__phoneSent++;
      await new Promise(resolve=>setTimeout(resolve,120));
      Chat.add('assistant','回覆'+BAOPhoneStoryCore.OPEN+JSON.stringify({chat:Array.from({length:8},(_,i)=>({from:'them',text:'回覆 '+(i+1),time:'23:44'}))})+BAOPhoneStoryCore.CLOSE);
    };
  });
  await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();await page.locator('.bp-friend').last().click();
  await expect(page.locator('.bp-statusbar [data-phone-clock]')).toHaveText('23:44');
  const input=page.getByRole('textbox',{name:'手機訊息'});
  await input.fill('第一行');await input.press('End');await input.press('Enter');await input.type('第二行');
  await expect(input).toHaveValue('第一行\n第二行');
  await page.getByRole('button',{name:'傳送訊息',exact:true}).click();
  await expect(page.locator('.bp-thread [data-phone-message-index]')).toHaveCount(9);
  await expect(page.locator('.bp-thread .bp-mine .bp-bubble')).toHaveText('第一行\n第二行',{useInnerText:true});
  await expect(page.locator('.bp-thread [data-phone-message-index="8"] .bp-bubble')).toHaveText('回覆 8');
  await expect(page.locator('.bao-phone-overlay')).toBeVisible();
  expect(await page.evaluate(()=>window.__phoneSent)).toBe(1);
  await page.locator('.bp-back').click();await page.locator('.bp-friend').last().click();
  await expect(page.locator('.bp-thread [data-phone-message-index]')).toHaveCount(9);
  await expect(page.locator('.bp-thread .bp-mine')).toHaveCount(1);
});

test('phone and story share selected history without reinjecting verified phone messages',async({page})=>{
  await story(page,true);
  await page.waitForFunction(()=>window.BAOPhoneStoryBridge?.withRequestContext && typeof App.buildMessages==='function');
  const result=await page.evaluate(async()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'A',apps:['kakao']});
    GameState.current.config.persona={...GameState.current.config.persona,name:'Player'};
    GameState.current.time='23:44';
    const outgoing='PLAYER_PHONE_SYNTHETIC_491';
    const incoming='NPC_PHONE_SYNTHETIC_492';
    const onlyPhone='PHONE_ONLY_SYNTHETIC_493';
    const user=Chat.add('user','【KakaoTalk｜對 A 發送訊息】'+outgoing);
    const reply=Chat.add('assistant','A 回覆：「'+incoming+'」'+BAOPhoneStoryCore.OPEN+JSON.stringify({chat:[
      {from:'them',text:incoming,time:'23:45'},
      {from:'them',text:onlyPhone,time:'23:46'}
    ]})+BAOPhoneStoryCore.CLOSE);
    GameState.current.phoneUI.notifications.forEach(n=>n.read=true);
    const latest=Chat.add('user','我繼續閱讀。');
    const before=JSON.stringify({history:Chat.messages,phone:GameState.current.phoneUI});
    const request=await App.buildMessages(App.config,{contextMessages:[user,reply,latest],sourceMessages:[user,reply,latest]});
    const limited=await App.buildMessages(App.config,{contextMessages:[latest],sourceMessages:[latest]});
    // Use a second accepted exchange with only one NPC reply: both outgoing
    // and incoming rows are then in the bounded phone snapshot.
    const user2=Chat.add('user','【KakaoTalk｜對 A 發送訊息】PLAYER_SECOND_SYNTHETIC_494');
    const reply2=Chat.add('assistant','A 回覆：「NPC_SECOND_SYNTHETIC_495」'+BAOPhoneStoryCore.OPEN+JSON.stringify({chat:[{from:'them',text:'NPC_SECOND_SYNTHETIC_495',time:'23:47'}]})+BAOPhoneStoryCore.CLOSE);
    GameState.current.phoneUI.notifications.forEach(n=>n.read=true);
    const latest2=Chat.add('user','我繼續看書。');
    const beforeSecond=JSON.stringify({history:Chat.messages,phone:GameState.current.phoneUI});
    const second=await App.buildMessages(App.config,{contextMessages:[user2,reply2,latest2],sourceMessages:[user2,reply2,latest2]});
    const secondLimited=await App.buildMessages(App.config,{contextMessages:[latest2],sourceMessages:[latest2]});
    const secondJoined=second.map(m=>String(m.content||'')).join('\n');
    const secondLimitedText=secondLimited.map(m=>String(m.content||'')).join('\n');
    const joined=request.map(m=>String(m.content||'')).join('\n');
    const limitedText=limited.map(m=>String(m.content||'')).join('\n');
    return {count:[outgoing,incoming,onlyPhone].map(t=>joined.split(t).length-1),
      limited:[incoming,onlyPhone].map(t=>limitedText.includes(t)),
      owner:BAOPhonePlayerCore.resolve(App.activeCharacter.phone_ui,GameState.current).userName,
      secondCount:['PLAYER_SECOND_SYNTHETIC_494','NPC_SECOND_SYNTHETIC_495'].map(t=>secondJoined.split(t).length-1),
      secondLimited:['PLAYER_SECOND_SYNTHETIC_494','NPC_SECOND_SYNTHETIC_495'].map(t=>secondLimitedText.includes(t)),
      unchanged:beforeSecond===JSON.stringify({history:Chat.messages,phone:GameState.current.phoneUI})};
  });
  expect(result.owner).toBe('Player');
  expect(result.count).toEqual([1,1,1]);
  expect(result.limited).toEqual([true,true]);
  expect(result.secondCount).toEqual([1,1]);
  expect(result.secondLimited).toEqual([true,true]);
  expect(result.unchanged).toBe(true);
});


async function continuityStory(page){
  await page.goto('/');
  await page.waitForFunction(()=>window.BAOPhoneStoryBridge&&window.BAOPlayerShellV2&&App.prompts?.world);
  await page.evaluate(()=>{
    App.activeCharacter=CharacterEngine.normalize({id:'continuity-fixture',name:'港灣故事',system_prompt:'合成驗收',greeting:'窗外的雨還沒有停。',
      phone_ui:{enabled:true,userName:'小夏',contactName:'林曼',storyTime:'22:47',storyDate:'故事中的星期五',apps:['kakao','x','instagram','phone'],
        contacts:[{id:'lin',name:'林曼',avatar:'assets/bao-bun.svg'}],
        threads:[{id:'private-lin',name:'林曼',participants:['lin'],messages:Array.from({length:16},(_,i)=>({from:'them',senderId:'lin',text:'在港邊等你 '+i,time:'22:40'}))}],tweets:[{id:'public-lin',authorId:'lin',authorName:'林曼',text:'雨停後一起散步。'}]}});
    App.config={narrativeMode:'world',displayMode:'text',persona:{name:'小夏',avatar:'assets/bao-mark.svg'},api:{model:'mock',baseUrl:'https://example.invalid',key:'synthetic'},memory:{mode:'rounds',maxRounds:20,maxContext:32000,cache:false}};
    GameState.create(App.activeCharacter,App.config);Chat.reset();Chat.add('assistant','窗外的雨還沒有停。');
    window.__requests=[];window.__failPhone=false;
    API.send=async(config,messages)=>{
      window.__requests.push(messages);
      if(window.__failPhone)throw new Error('測試斷線');
      await new Promise(resolve=>setTimeout(resolve,90));
      return {text:'林曼回覆：「我也到了。」'+BAOPhoneStoryCore.OPEN+JSON.stringify({threads:[{id:'private-lin',messages:[{from:'them',senderId:'lin',text:'我也到了。',time:'22:48'}]}]})+BAOPhoneStoryCore.CLOSE,usage:{}};
    };
    App.renderChatShell(false);App.showView('chat');
  });
}
for(const width of [320,390,1280])test(`Phone reply links to the original prose and resumes the exact conversation at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:844});await continuityStory(page);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui.contacts[0].name='周敘白';
    App.activeCharacter.phone_ui.threads[0].name='周敘白';
    App.config.narrative={playerPortrayal:'strict',customInstructions:['不得替玩家描寫心理、反應、細微動作或行動意圖。']};
    API.send=async(config,messages)=>{
      window.__requests.push(messages);
      return {text:'周敘白放下手中的書，錄下一則語音。'+BAOPhoneStoryCore.OPEN+JSON.stringify({threads:[{id:'private-lin',messages:[{from:'them',kind:'voice',text:'我還在書房。'}]}]})+BAOPhoneStoryCore.CLOSE,usage:{}};
    };
  });
  await page.locator('#user-input').fill('未送出的正文草稿');await continuityChat(page);
  await page.getByRole('textbox',{name:'手機訊息'}).fill('你現在在哪裡？');
  await page.getByRole('button',{name:'傳送訊息',exact:true}).click();
  await expect(page.locator('.bp-thread')).toContainText('語音訊息');
  await expect(page.getByRole('button',{name:'閱讀新正文',exact:true})).toBeVisible();
  const request=await page.evaluate(()=>window.__requests[0]);
  const assembled=request.map(m=>m.content).join('\n');
  expect(assembled).toContain('【玩家角色演繹授權｜玩家主控】');
  expect(assembled).toContain('自訂指令可縮小授權');
  expect(assembled).toContain('不得替玩家描寫心理、反應、細微動作或行動意圖。');
  await page.locator('.bp-home-handle').click();
  await expect(page.locator('.bp-home-preview')).toHaveText('周敘白傳來一則語音訊息');
  await page.locator('.bp-home-preview').click();
  await page.getByRole('textbox',{name:'手機訊息'}).fill('下一句還沒送出');
  await page.locator('.bp-thread').evaluate(n=>n.scrollTop=0);
  const top=await page.locator('.bp-thread').evaluate(n=>n.scrollTop);
  await page.getByRole('button',{name:'閱讀新正文',exact:true}).click();
  await expect(page.locator('.bao-phone-overlay')).toHaveCount(0);
  await expect(page.locator('#chat-stream .message.assistant').last()).toBeFocused();
  await expect(page.locator('#chat-stream')).toContainText('周敘白放下手中的書');
  await expect(page.locator('#chat-stream')).not.toContainText('YORUBAY_PHONE');
  await expect(page.locator('#user-input')).toHaveValue('未送出的正文草稿');
  await page.getByRole('button',{name:/返回周敘白的聊天室/}).click();
  await expect(page.locator('.bp-app-header strong')).toHaveText('周敘白');
  await expect(page.getByRole('textbox',{name:'手機訊息'})).toHaveValue('下一句還沒送出');
  expect(Math.abs(await page.locator('.bp-thread').evaluate(n=>n.scrollTop)-top)).toBeLessThanOrEqual(2);
  await expect(page.locator('.bp-close')).toHaveAttribute('aria-label','關閉手機');
  expect(await page.evaluate(()=>({requests:window.__requests.length,unread:BAOPhoneStoryCore.notifications(GameState.current.phoneUI).filter(n=>!n.read).length}))).toEqual({requests:1,unread:0});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('prose-only progress is visible and a resume never consumes unseen messages or stale recipients',async({page})=>{
  await continuityStory(page);await continuityChat(page);
  await page.locator('.bp-thread').evaluate(n=>n.scrollTop=0);
  await page.getByRole('textbox',{name:'手機訊息'}).fill('保留草稿');
  await page.evaluate(()=>{Chat.add('user','測試純正文');Chat.add('assistant','他抬頭看向窗外，沒有傳來訊息。');});
  await expect(page.getByRole('button',{name:'閱讀新正文',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>BAOPhoneStoryCore.notifications(GameState.current.phoneUI).length)).toBe(0);
  await page.getByRole('button',{name:'閱讀新正文',exact:true}).click();
  await page.evaluate(()=>{Chat.add('user','測試來訊');Chat.add('assistant','手機亮起。'+BAOPhoneStoryCore.OPEN+JSON.stringify({threads:[{id:'private-lin',messages:[{from:'them',senderId:'lin',text:'尚未讀到的新訊息'}]}]})+BAOPhoneStoryCore.CLOSE);});
  await page.locator('#bao-phone-launch').click();
  await expect(page.getByRole('textbox',{name:'手機訊息'})).toHaveValue('保留草稿');
  expect(await page.locator('.bp-thread').evaluate(n=>n.scrollTop)).toBeLessThan(2);
  expect(await page.evaluate(()=>BAOPhoneStoryCore.notifications(GameState.current.phoneUI).filter(n=>!n.read).length)).toBe(1);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{App.activeCharacter.phone_ui.threads[0].participants=['other'];});
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-lock-clock')).toBeVisible();
  expect(await page.evaluate(()=>window.__requests.length)).toBe(0);
});
async function continuityChat(page){
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-icon-kakao').click();
  await page.locator('[data-phone-action^="thread:"]').click();
}
for(const width of [320,390,1280])test(`phone text preserves the parallel story draft, recipient and saved history at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:900});await continuityStory(page);
  const storyDraft=width===320?'':'我仍然看著窗外，還沒決定下一步。';
  await page.locator('#user-input').fill(storyDraft);
  await continuityChat(page);
  const input=page.getByRole('textbox',{name:'手機訊息'});
  await input.fill('我到了。');await page.getByRole('button',{name:'傳送訊息',exact:true}).click();
  await expect(page.locator('.bp-thread')).toContainText('我也到了。');
  await expect(page.locator('#user-input')).toHaveValue(storyDraft);
  const evidence=await page.evaluate(()=>({history:Chat.messages.filter(m=>m.role==='user').map(m=>m.content),phone:GameState.current.phoneUI,
    rendered:document.querySelector('#chat-stream').textContent,saved:Storage.loadStory()?.messages}));
  expect(evidence.history).toHaveLength(1);expect(evidence.history[0]).toContain('聊天室 ID：private-lin');
  expect(evidence.phone.threads[0].messages.some(m=>m.from==='me'&&m.text==='我到了。')).toBe(true);
  expect(evidence.rendered).toContain('KakaoTalk：我到了。');expect(evidence.rendered).not.toContain('private-lin');
  await page.locator('.bp-home-handle').click();await page.locator('.bp-close').click();
  await page.evaluate(()=>App.renderChatShell(false));
  await expect(page.locator('#chat-stream')).not.toContainText('private-lin');
});
test('failed phone sends recover in the phone without exposing protocol or replacing a story draft',async({page})=>{
  await continuityStory(page);await page.locator('#user-input').fill('原正文草稿');await continuityChat(page);
  await page.evaluate(()=>window.__failPhone=true);
  await page.getByRole('textbox',{name:'手機訊息'}).fill('晚一點見。');
  await page.getByRole('button',{name:'傳送訊息',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'手機訊息'})).toHaveValue('晚一點見。');
  await expect(page.locator('#user-input')).toHaveValue('原正文草稿');
  await expect(page.locator('#chat-stream')).not.toContainText('private-lin');
  expect(await page.evaluate(()=>App.__requestPending)).toBe(false);
  await page.evaluate(()=>window.__failPhone=false);
  await page.getByRole('button',{name:'傳送訊息',exact:true}).click();
  await expect(page.locator('.bp-thread')).toContainText('我也到了。');
  expect(await page.evaluate(()=>Chat.messages.filter(m=>m.role==='user').length)).toBe(1);
});
test('phone reading and recipient draft survive a return to the same story, never another story',async({page})=>{
  await page.setViewportSize({width:390,height:844});await continuityStory(page);await continuityChat(page);
  await page.getByRole('textbox',{name:'手機訊息'}).fill('未送出的私訊');
  await page.locator('.bp-thread').evaluate(e=>e.scrollTop=0);
  await page.locator('.bp-close').click();await continuityChat(page);
  await expect(page.getByRole('textbox',{name:'手機訊息'})).toHaveValue('未送出的私訊');
  expect(await page.locator('.bp-thread').evaluate(e=>e.scrollTop)).toBeLessThan(25);
  await page.locator('.bp-close').click();
  await page.evaluate(()=>{GameState.current=structuredClone(GameState.current);GameState.current.id='another-story';BAOPhoneUI.refresh();});
  await continuityChat(page);await expect(page.getByRole('textbox',{name:'手機訊息'})).toHaveValue('');
});
test('the platform private space has a live clock and reuses its services and app controls',async({page})=>{
  await page.setViewportSize({width:390,height:844});await continuityStory(page);
  await page.evaluate(()=>App.showView('me'));
  await expect(page.locator('[data-bao-personal-clock]')).toHaveText(/^\d{2}:\d{2}$/);
  expect(await page.locator('[data-bao-personal-clock]').getAttribute('datetime')).toMatch(/^\d{4}-/);
  await expect(page.locator('.bao-personal-desktop .bao-personal-app')).toHaveCount(6);
  await page.getByRole('button',{name:'服務設定',exact:false}).click();
  await expect(page.locator('#bao-personal-services')).toBeVisible();
  await page.getByRole('button',{name:'返回我的桌面',exact:true}).last().click();
  await expect(page.locator('[data-bao-personal-clock]')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('an X recipient draft retains its explicit anonymous choice without sending or crossing stories',async({page})=>{
  await continuityStory(page);
  const openX=async()=>{
    await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
    await page.getByRole('button',{name:'X',exact:true}).click();
    await page.locator('[data-phone-action="x-post:public-lin"]').click();
  };
  await openX();
  await page.getByRole('textbox',{name:'回覆 X 貼文'}).fill('只以小號保留這句話');
  await page.getByRole('checkbox',{name:'以匿名小號留言（只送文字）'}).check();
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await page.locator('[data-phone-action="x-post:public-lin"]').click();
  await expect(page.getByRole('textbox',{name:'回覆 X 貼文'})).toHaveValue('只以小號保留這句話');
  await expect(page.getByRole('checkbox',{name:'以匿名小號留言（只送文字）'})).toBeChecked();
  await page.getByRole('button',{name:'關閉手機'}).click();await openX();
  await expect(page.getByRole('checkbox',{name:'以匿名小號留言（只送文字）'})).toBeChecked();
  expect(await page.evaluate(()=>window.__requests.length)).toBe(0);
  await page.getByRole('button',{name:'關閉手機'}).click();
  await page.evaluate(()=>{GameState.current=structuredClone(GameState.current);BAOPhoneUI.refresh();});
  await openX();
  await expect(page.getByRole('textbox',{name:'回覆 X 貼文'})).toHaveValue('');
  await expect(page.getByRole('checkbox',{name:'以匿名小號留言（只送文字）'})).not.toBeChecked();
});

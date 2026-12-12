const {test,expect}=require('@playwright/test');
const OPEN='[[YORUBAY_PHONE_V1]]', CLOSE='[[/YORUBAY_PHONE_V1]]';
async function ready(page, phone=true){
  await page.goto('/');
  await page.waitForFunction(()=>window.BAOPhoneStoryBridge && window.BAOPhoneStoryCore && window.BAOPhoneUI && App.prompts?.world);
  await page.evaluate(phone=>{
    App.activeCharacter=CharacterEngine.normalize({
      id:'phone-sync-story', name:'手機故事',system_prompt:'故事',greeting:'開始。',
      supported_modes:{immersive:true,world:true},
      phone_ui:phone?{enabled:true,userName:'小夏',contactName:'林曼',chat:[{text:'開場原始訊息'}],tweets:['原始貼文']} : null
    });
    App.config={narrativeMode:'world',displayMode:'text',persona:{name:'玩家',gender:'未指定'},
      api:{model:'mock',baseUrl:'https://example.invalid',key:'test'},
      memory:{mode:'rounds',maxRounds:20,maxContext:32000,cache:true}};
    GameState.create(App.activeCharacter,App.config);
    Chat.reset();
    App.renderChatShell(false);App.showView('chat');
  },phone);
}
test('story-generated phone patches update the same save and do not leak JSON into prose',async({page})=>{
  await ready(page);
  const result=await page.evaluate(({OPEN,CLOSE})=>{
    const old=App.buildSystemPrompt();
    Chat.add('user','我想看看你的手機。');
    const raw='她的手機亮了一下。\n'+OPEN+JSON.stringify({
      chat:[{from:'them',time:'23:41',text:'晚安，明天見'}],
      tweets:[{text:'今天好累',date:'23:42'}],
      calls:[{group:'今天',items:[{name:'林曼',type:'未接',time:'23:43',count:'1'}]}]
    })+CLOSE;
    const message=Chat.add('assistant',raw);
    const rendered=App.renderStoryMessage(raw,'assistant',false);
    App.saveStory(false);
    return {old,stored:message.content,rendered,phone:GameState.current.phoneUI,saved:Storage.loadStory()?.state?.phoneUI};
  },{OPEN,CLOSE});
  expect(result.old).toContain('【作品手機動態');
  expect(result.stored).toBe('她的手機亮了一下。');
  expect(result.rendered).not.toContain(OPEN);
  expect(result.rendered).not.toContain('calls');
  expect(result.phone.chat[0].text).toBe('晚安，明天見');
  expect(result.saved.chat[0].text).toBe('晚安，明天見');
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await page.locator('.bp-friend').last().click();
  await expect(page.locator('.bp-thread')).toContainText('開場原始訊息');
  await expect(page.locator('.bp-thread')).toContainText('晚安，明天見');
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await expect(page.locator('.bp-tweet')).toHaveCount(2);
  await expect(page.locator('.bp-tweet').last()).toContainText('今天好累');
});
test('legacy cards and author greetings never interpret phone data',async({page})=>{
  await ready(page,false);
  const r=await page.evaluate(({OPEN,CLOSE})=>{
    const prompt=App.buildSystemPrompt();
    Chat.add('user','查看');
    const raw='正常劇情\n'+OPEN+'{"tweets":["不該解讀"]}'+CLOSE;
    const reply=Chat.add('assistant',raw);
    return {prompt,text:reply.content,hasUI:!!GameState.current.phoneUI};
  },{OPEN,CLOSE});
  expect(r.prompt).not.toContain('【作品手機動態');
  expect(r.text).toContain(OPEN);
  expect(r.hasUI).toBe(false);
  await expect(page.locator('#bao-phone-launch')).toHaveCount(0);
  await ready(page,true);
  const intro=await page.evaluate(({OPEN,CLOSE})=>{
    const message=Chat.add('assistant','開場'+OPEN+'{"tweets":["不要更新"]}'+CLOSE);
    return {text:message.content,phone:GameState.current.phoneUI};
  },{OPEN,CLOSE});
  expect(intro.text).toContain(OPEN);
  expect(intro.phone).toBeUndefined();
});

test('story updates persist group messages, notes and photos and retain IDs in the next prompt',async({page})=>{
  await ready(page);
  const result=await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','看看群裡的新動態');
    Chat.add('assistant','手機亮起。'+OPEN+JSON.stringify({
      contacts:[{id:'xia',name:'小夏'}],threads:[{id:'group',name:'朋友群',participants:['xia'],messages:[{senderId:'xia',text:'晚安'}]}],
      notes:[{id:'memo',title:'行程',text:'週六見面'}],photos:[{id:'rain',src:'assets/rain.jpg',title:'雨景'}],storyTime:'23:17'
    })+CLOSE);
    App.saveStory(false);
    const saved=Storage.loadStory();
    const display=BAOPhoneStoryCore.mergeDisplay(App.activeCharacter.phone_ui,saved.state.phoneUI);
    return {saved:saved.state.phoneUI,display,prompt:App.buildSystemPrompt(),prose:Chat.messages.at(-1).content};
  },{OPEN,CLOSE});
  expect(result.saved.threads[0].messages[0].senderId).toBe('xia');
  expect(result.display.notes[0].text).toBe('週六見面');
  expect(result.display.photos[0].id).toBe('rain');
  expect(result.display.storyTime).toBe('23:17');
  expect(result.prompt).toContain('"id":"group"');
  expect(result.prose).toBe('手機亮起。');
});


test('next story prompt receives bounded phone context only after the player reads it',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  const before=await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','看看手機的新動態');
    Chat.add('assistant','手機震了一下。'+OPEN+JSON.stringify({
      contacts:[{id:'xia',name:'小夏'}],
      threads:[{id:'group',name:'今晚去哪？',participants:['xia'],messages:[{senderId:'xia',text:'我五分鐘後到。',time:'23:41'}]}],
      notes:[{id:'memo',title:'碼頭線索',text:'置物櫃的號碼是 0427。'}]
    })+CLOSE);
    App.saveStory(false);
    return {prompt:App.buildSystemPrompt(),interactions:GameState.current.phoneInteractions||null};
  },{OPEN,CLOSE});
  expect(before.prompt).toContain('【手機近期狀態】');
  expect(before.prompt).toContain('未讀新動態：2');
  expect(before.prompt).not.toContain('我五分鐘後到。');
  expect(before.prompt).not.toContain('置物櫃的號碼是 0427。');
  expect(before.interactions).toBeNull();

  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-notification').filter({hasText:'傳來一則文字訊息'}).click();
  await expect(page.locator('.bp-thread')).toContainText('我五分鐘後到。');
  await page.locator('.bp-home-handle').click();
  await page.locator('[data-phone-action="notifications"]').click();
  await page.locator('.bp-notification').filter({hasText:'筆記已更新'}).click();
  await expect(page.locator('.bp-document')).toContainText('置物櫃的號碼是 0427。');
  await page.keyboard.press('Escape');

  const after=await page.evaluate(()=>({
    prompt:App.buildSystemPrompt(),
    read:GameState.current.phoneInteractions?.read || [],
    saved:Storage.loadStory()?.state?.phoneInteractions?.read || []
  }));
  expect(after.read).toEqual(expect.arrayContaining(['kakao:group','notes:memo']));
  expect(after.saved).toEqual(expect.arrayContaining(['kakao:group','notes:memo']));
  expect(after.prompt).toContain('【手機近期狀態】');
  expect(after.prompt).toContain('聊天室「今晚去哪？」');
  expect(after.prompt).toContain('小夏：我五分鐘後到。');
  expect(after.prompt).toContain('最近已讀筆記「碼頭線索」：置物櫃的號碼是 0427。');
  expect(after.prompt.length).toBeLessThan(50000);
});

test('new phone activity jumps to the exact thread or note and preserves read state without sends',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    window.__notificationSends=0;App.sendMessage=()=>{window.__notificationSends++;};
    Chat.add('user','看看新訊息');
    Chat.add('assistant','手機亮了一下。'+OPEN+JSON.stringify({
      threads:[{id:'friends',name:'朋友群',participants:['xia'],messages:[{senderId:'xia',text:'今晚八點見'}]}],
      notes:[{id:'meeting',title:'見面地點',text:'在港口等你'}]
    })+CLOSE);
    App.saveStory(false);
  },{OPEN,CLOSE});
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','2');
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-notification')).toHaveCount(2);
  await page.screenshot({path:'test-results/phone-activity-lock.png',animations:'disabled'});
  await page.locator('.bp-notification').filter({hasText:'傳來一則文字訊息'}).click();
  await expect(page.locator('.bp-thread')).toContainText('今晚八點見');
  await expect(page.locator('.bp-app-header strong')).toHaveText('朋友群');
  await page.locator('.bp-home-handle').click();
  await page.locator('[data-phone-action="notifications"]').click();
  await page.locator('.bp-notification').filter({hasText:'筆記已更新'}).click();
  await expect(page.locator('.bp-document')).toHaveText('在港口等你');
  await page.screenshot({path:'test-results/phone-activity-note.png',animations:'disabled'});
  await page.keyboard.press('Escape');
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','0');
  const saved=await page.evaluate(()=>Storage.loadStory());
  expect(saved.state.phoneUI.notifications.every(item=>item.read)).toBe(true);
  await page.evaluate(saved=>{Storage.restoreStory(saved);App.renderChatShell(false);App.showView('chat');},saved);
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','0');
  expect(await page.evaluate(()=>window.__notificationSends)).toBe(0);
});

test('empty phone content returns to the story without replacing a draft',async({page})=>{
  await ready(page);
  await page.locator('#user-input').fill('尚未送出的故事行動');
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-notes').click();
  await expect(page.locator('.bp-empty')).toContainText('尚無筆記');
  await page.locator('[data-phone-action="return-story"]').click();
  await expect(page.locator('#bao-phone-stage')).toHaveCount(0);
  await expect(page.locator('#user-input')).toBeFocused();
  await expect(page.locator('#user-input')).toHaveValue('尚未送出的故事行動');
});

test('failed save keeps an activity unread and does not navigate into its target',async({page})=>{
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','查看');Chat.add('assistant','手機亮了。'+OPEN+'{"notes":[{"id":"memo","text":"內容"}]}'+CLOSE);
  },{OPEN,CLOSE});
  await page.locator('#bao-phone-launch').click();
  await page.evaluate(()=>{App.saveStory=()=>false;});
  await page.locator('.bp-notification').click();
  await expect(page.locator('.bp-lock-clock')).toBeVisible();
  await expect(page.locator('.bp-document')).toHaveCount(0);
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications[0].read)).toBe(false);
});

test('notifications respect hidden content and leave locked items unread until unlocked',async({page})=>{
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,apps:['notes','kakao'],
      threads:[{id:'private',name:'不應顯示的聊天室',messages:[{text:'不應顯示的訊息'}]}],
      notes:[{id:'safe',title:'保密筆記',text:'不應提前看見'}],
      interactions:{version:1,locks:[{target:{app:'kakao',id:'private'},hidden:true},{target:{app:'notes',id:'safe'},code:'0427'}]}});
    Chat.add('user','查看');Chat.add('assistant','收到動態。'+OPEN+JSON.stringify({
      threads:[{id:'private',messages:[{text:'隱藏的新訊息'}]}],notes:[{id:'safe',text:'解鎖後的內容'}]
    })+CLOSE);
    App.saveStory(false);
  },{OPEN,CLOSE});
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','1');
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-notification')).toHaveCount(1);
  await expect(page.locator('.bp-notifications')).not.toContainText('不應');
  await page.locator('.bp-notification').click();
  await expect(page.locator('.bp-unlock-form')).toBeVisible();
  await expect(page.locator('#bao-phone-stage')).not.toContainText('解鎖後的內容');
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications.find(n=>n.app==='notes').read)).toBe(false);
  await page.getByLabel('故事密碼',{exact:true}).fill('0427');
  await page.getByRole('button',{name:'解鎖',exact:true}).click();
  await expect(page.locator('.bp-document')).toContainText('解鎖後的內容');
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications.find(n=>n.app==='notes').read)).toBe(true);
});


test('an older cached phone core still opens existing content without a notification helper',async({page})=>{
  await ready(page);
  await page.evaluate(()=>{window.BAOPhoneStoryCore={...BAOPhoneStoryCore,notifications:undefined};});
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await page.locator('.bp-friend').last().click();
  await expect(page.locator('.bp-thread')).toContainText('開場原始訊息');
});


test('X renders separate NPC accounts and a reply thread, and routes player replies through story sending',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  const before=await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','今天校慶怎麼了？');
    Chat.add('assistant','他們在 X 上聊起校慶。'+OPEN+JSON.stringify({tweets:[
      {id:'festival-1',authorId:'a',authorName:'目擊者',authorHandle:'@witness',
        eventId:'festival-event-1',sourceKind:'witness',text:'我看到校慶舞台上的衝突'},
      {id:'festival-2',authorId:'b',authorName:'另一位同學',authorHandle:'@student',
        text:'有人在討論校慶的照片'},
      {id:'reply-1',replyTo:'festival-1',authorId:'c',authorName:'朋友',
        text:'我聽說的版本不一樣'}
    ]})+CLOSE);
    App.saveStory(false);
    return {prompt:App.buildSystemPrompt(),tweets:Storage.loadStory().state.phoneUI.tweets};
  },{OPEN,CLOSE});
  expect(before.tweets).toHaveLength(3);
  expect(before.tweets[2].replyTo).toBe('festival-1');
  expect(before.prompt).not.toContain('我看到校慶舞台上的衝突');
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await expect(page.locator('.bp-tweet')).toHaveCount(3); // authored legacy + two roots
  await expect(page.locator('.bp-tweet').filter({hasText:'目擊者'})).toContainText('@witness');
  await expect(page.locator('.bp-tweet').filter({hasText:'另一位同學'})).toHaveCount(1);
  await expect(page.locator('.bp-x-comment')).toHaveCount(0);
  await page.locator('[data-phone-action="x-post:festival-1"]').click();
  await expect(page.locator('.bp-x-comment')).toContainText('我聽說的版本不一樣');
  const read=await page.evaluate(()=>({
    keys:GameState.current.phoneInteractions?.read || [],
    saved:Storage.loadStory()?.state?.phoneInteractions?.read || [],
    prompt:App.buildSystemPrompt()
  }));
  expect(read.keys).toContain('x:festival-1');
  expect(read.saved).toContain('x:festival-1');
  expect(read.prompt).toContain('目擊者（@witness）：我看到校慶舞台上的衝突');
  expect(read.prompt).toContain('"authorHandle":"@witness"');
  expect(read.prompt).not.toContain('我聽說的版本不一樣');
  await page.evaluate(()=>{window.__xSent=[];App.sendMessage=(_ticket,phoneTurn)=>{
    window.__xSent.push(phoneTurn?.text||document.getElementById('user-input').value);
  };});
  await page.locator('[data-phone-form="x-reply"] textarea').fill('我也在現場');
  await page.locator('[data-phone-form="x-reply"] button[type=submit]').click();
  expect(await page.evaluate(()=>window.__xSent)).toEqual([expect.stringContaining('｜回覆 ID：festival-1】')]);
  expect((await page.evaluate(()=>window.__xSent[0]))).toContain('我也在現場');
  await expect(page.locator('#bao-phone-stage')).toHaveCount(0);
});

test('X read state rolls back when story saving fails',async({page})=>{
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','查看社群');
    Chat.add('assistant','手機更新了。'+OPEN+JSON.stringify({tweets:[
      {id:'new-post',authorName:'路人',text:'這則只有點開才會標記已讀'}
    ]})+CLOSE);
    App.saveStory(false);
  },{OPEN,CLOSE});
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await page.evaluate(()=>{App.saveStory=()=>false;});
  await page.locator('[data-phone-action="x-post:new-post"]').click();
  // A failed read-state save must leave the player on the feed.
  await expect(page.locator('[data-phone-form="x-reply"]')).toHaveCount(0);
  await expect(page.getByLabel('回覆 X 貼文')).toHaveCount(0);
  await expect(page.locator('[data-phone-action="x-post:new-post"]')).toBeVisible();
  await expect(page.locator('[data-phone-form="x-publish"]')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'發文',exact:true})).toBeVisible();
  const after=await page.evaluate(()=>GameState.current.phoneInteractions?.read || []);
  expect(after).not.toContain('x:new-post');
});


test('X second-level replies are navigable and read individually without marking descendants as read',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','看看 X 留言');
    Chat.add('assistant','有人討論起這件事。'+OPEN+JSON.stringify({tweets:[
      {id:'x-root',authorName:'發文者',text:'校慶話題'},
      {id:'x-reply-1',replyTo:'x-root',authorName:'同學甲',text:'第一層不同意'},
      {id:'x-reply-2',replyTo:'x-reply-1',authorName:'同學乙',text:'第二層想補充'}
    ]})+CLOSE);
    App.saveStory(false);
  },{OPEN,CLOSE});
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await expect(page.locator('.bp-tweet')).toHaveCount(2); // one legacy post and one root
  await page.locator('[data-phone-action="x-post:x-root"]').click();
  await expect(page.locator('.bp-x-comment')).toContainText('第一層不同意');
  await expect(page.locator('.bp-x-comment')).not.toContainText('第二層想補充');
  await page.locator('[data-phone-action="x-post:x-reply-1"]').click();
  await expect(page.locator('.bp-x-comment')).toContainText('第二層想補充');
  const afterFirst=await page.evaluate(()=>({
    read:GameState.current.phoneInteractions?.read||[],
    prompt:App.buildSystemPrompt()
  }));
  expect(afterFirst.read).toContain('x:x-root');
  expect(afterFirst.read).toContain('x:x-reply-1');
  expect(afterFirst.read).not.toContain('x:x-reply-2');
  expect(afterFirst.prompt).toContain('同學甲：第一層不同意');
  expect(afterFirst.prompt).not.toContain('第二層想補充');
  await page.locator('[data-phone-action="x-post:x-reply-2"]').click();
  const afterSecond=await page.evaluate(()=>GameState.current.phoneInteractions?.read||[]);
  expect(afterSecond).toContain('x:x-reply-2');
  await expect(page.locator('.bp-x-composer')).toBeVisible();
});

test('X replies to a hidden parent remain visible without exposing that parent',async({page})=>{
  await ready(page);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({
      enabled:true,userName:'角色手機',apps:['x'],
      tweets:[
        {id:'secret-parent',authorName:'內部角色',text:'ONLY_SECRET_PARENT_TEXT'},
        {id:'public-reply',replyTo:'secret-parent',authorName:'公開帳號',text:'公開回覆仍能獨立閱讀'}
      ],
      interactions:{version:1,locks:[
        {target:{app:'x',id:'secret-parent'},hidden:true}
      ],events:[]}
    });
    App.renderChatShell(false);
  });
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  await expect(page.locator('.bp-tweet')).toHaveCount(1);
  await expect(page.locator('.bp-tweet')).toContainText('公開回覆仍能獨立閱讀');
  await expect(page.locator('#bao-phone-stage')).not.toContainText('ONLY_SECRET_PARENT_TEXT');
  await page.locator('[data-phone-action="x-post:public-reply"]').click();
  const info=await page.evaluate(()=>({
    read:GameState.current.phoneInteractions?.read||[],
    prompt:App.buildSystemPrompt()
  }));
  expect(info.read).toContain('x:public-reply');
  expect(info.prompt).not.toContain('ONLY_SECRET_PARENT_TEXT');
  expect(info.prompt).not.toContain('secret-parent');
  expect(info.prompt).toContain('公開回覆仍能獨立閱讀');
});


test('phone follows story clock and accepts autonomous activity on an ordinary story turn',async({page})=>{
  await ready(page);
  await page.evaluate(()=>{
    GameState.current.time='第七天 09:10';
    GameState.current.worldClock={version:1,tickMinutes:320,nextEventSeq:1,scheduledEvents:[]};
    window.__phoneSends=0;App.sendMessage=()=>{window.__phoneSends++;};
  });
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-lock-clock')).toHaveText('09:10');
  await expect(page.locator('[data-phone-date]')).toHaveText('第七天 09:10');
  await page.evaluate(()=>{GameState.current.time='第七天 12:30';BAOPhoneUI.refreshFromState();});
  await expect(page.locator('.bp-lock-clock')).toHaveText('12:30');
  await page.keyboard.press('Escape');
  const result=await page.evaluate(({OPEN,CLOSE})=>{
    const prompt=App.buildSystemPrompt();
    Chat.add('user','我繼續在圖書館看書。');
    const reply=Chat.add('assistant','午休時手機收到訊息。'+OPEN+JSON.stringify({chat:[{from:'them',time:'12:30',text:'午休了，晚點見。'}]})+CLOSE);
    return {prompt,reply:reply.content,unread:BAOPhoneStoryCore.notifications(GameState.current.phoneUI).length,sends:window.__phoneSends};
  },{OPEN,CLOSE});
  expect(result.prompt).toContain('NPC 可在一般故事回合');
  expect(result.reply).toBe('午休時手機收到訊息。');
  expect(result.unread).toBe(1);expect(result.sends).toBe(0);
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','1');
});


test('last public contact status stays recipient scoped and does not send a request',async({page})=>{
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,contactName:'林曼',apps:['kakao'],
      contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[
        {id:'private-a',name:'A 私訊',participants:['a']},{id:'group-ab',name:'AB 群組',participants:['a','b']},
        {id:'private-b',name:'B 私訊',participants:['b']}],
      interactions:{version:1,locks:[{target:{app:'kakao',id:'private-b'},hidden:true}]}});
    App.renderChatShell(false);
    window.__presenceSends=0;App.sendMessage=()=>{window.__presenceSends++;};
    Chat.add('user','我繼續看書。');Chat.add('assistant','A 公開了忙碌狀態。'+OPEN+JSON.stringify({presence:[
      {threadId:'private-a',senderId:'a',status:'busy'},{threadId:'group-ab',senderId:'a',status:'offline'},{threadId:'private-b',senderId:'b',status:'available'}]})+CLOSE);
  },{OPEN,CLOSE});
  expect(await page.evaluate(()=>GameState.current.phoneUI.presence)).toEqual([{threadId:'private-a',senderId:'a',status:'busy'}]);
  await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await page.locator('[data-phone-action^="thread:"]').filter({hasText:'A 私訊'}).click();
  await expect(page.locator('[data-phone-presence]')).toHaveText('最近公開狀態：忙碌');
  await expect(page.getByRole('button',{name:'開始角色語音通話'})).toBeEnabled();
  await page.locator('.bp-back').click();
  await page.locator('[data-phone-action^="thread:"]').filter({hasText:'AB 群組'}).click();
  await expect(page.locator('[data-phone-presence]')).toBeHidden();
  expect(await page.evaluate(()=>window.__presenceSends)).toBe(0);
  expect(await page.evaluate(()=>BAOPhoneStoryCore.notifications(GameState.current.phoneUI))).toEqual([]);
});


test('ordinary story turns may deliver a due NPC schedule message once, never before the story clock',async({page})=>{
  await ready(page);
  const result=await page.evaluate(({OPEN,CLOSE})=>{
    GameState.current.npcs=[{npc_id:'a',name:'林曼',presence:'present',aliases:[]}];
    GameState.current.worldClock={version:1,tickMinutes:0,nextEventSeq:1,scheduledEvents:[]};
    Chat.add('user','我繼續看書。');
    const scheduled=BAONPCTimeline.schedule({npcId:'a',text:'PRIVATE_TASK',inMinutes:10,kind:'decision'});
    const row={scheduleId:'nt-1',threadId:'',senderId:'林曼',text:'我晚點回來。',quote:'林曼傳來訊息：「我晚點回來。」'};
    const reply=()=>Chat.add('assistant',row.quote+OPEN+JSON.stringify({scheduledMessages:[row]})+CLOSE);
    const premature=reply();
    GameState.current.worldClock.tickMinutes=10;BAONPCTimeline.advance();
    const prompt=App.buildSystemPrompt();
    Chat.add('user','我繼續等待。');const accepted=reply();
    Chat.add('user','我繼續等。');const duplicate=reply();
    return {scheduled,premature:premature.phonePatch||null,accepted:accepted.phonePatch||null,duplicate:duplicate.phonePatch||null,
      prompt,phone:GameState.current.phoneUI,schedule:BAONPCTimeline.snapshot('a').schedules[0]};
  },{OPEN,CLOSE});
  expect(result.scheduled).toBe(true);
  expect(result.premature).toBeNull();
  expect(result.prompt).toContain('【可引用的日程手機活動】');
  expect(result.accepted.scheduledMessages).toHaveLength(1);
  expect(result.duplicate).toBeNull();
  expect(result.phone.chat).toHaveLength(1);
  expect(result.phone.notifications).toHaveLength(1);
  expect(result.schedule.status).toBe('ready');
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','1');
});


test('revealed private phones are per-character read-only observations in the existing story save',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  await ready(page);
  const state=await page.evaluate(({OPEN,CLOSE})=>{
    App.activeCharacter.phone_ui.userName='玩家';
    App.activeCharacter.phone_ui.contacts=[{id:'xia',name:'小夏'},{id:'man',name:'林曼'}];
    const a={ownerId:'xia',ownerName:'小夏',id:'n1',kind:'search',text:'雨港咖啡',quote:'小夏讓你看手機搜尋紀錄：雨港咖啡。'};
    const b={ownerId:'man',ownerName:'林曼',id:'n1',kind:'note',text:'週末買書',quote:'林曼讓你看手機備忘錄：週末買書。'};
    Chat.add('user','我想看看小夏和林曼願意給我看的手機內容。');
    Chat.add('assistant',a.quote+b.quote+OPEN+JSON.stringify({revealedPhones:[a,b]})+CLOSE);
    App.saveStory(false);
    window.__revealedEarlier=structuredClone(Storage.loadStory());
    const note={ownerId:'xia',ownerName:'小夏',id:'n2',kind:'note',text:'帶傘',quote:'小夏讓你看手機手札：帶傘。'};
    const changed={...b,text:'週日買書',quote:'林曼再次讓你看手機備忘錄：週日買書。'};
    Chat.add('user','我再看看兩人願意分享的手機資料。');
    Chat.add('assistant',note.quote+changed.quote+OPEN+JSON.stringify({revealedPhones:[note,changed]})+CLOSE);
    Chat.add('user','我等在門外。');
    Chat.add('assistant','她沒有讓你查看手機。'+OPEN+JSON.stringify({revealedPhones:[{...a,id:'hidden',text:'不應出現',quote:'小夏的秘密是不應出現。'}]})+CLOSE);
    App.saveStory(false);
    return {rows:BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI),saved:BAOPhoneStoryCore.revealedPhones(Storage.loadStory()?.state?.phoneUI)};
  },{OPEN,CLOSE});
  expect(state.rows).toHaveLength(3);
  expect(state.saved).toEqual(state.rows);
  const beforeRead=await page.evaluate(()=>{
    window.__revealedSendCount=0;
    App.sendMessage=()=>{window.__revealedSendCount++;};
    return structuredClone(GameState.current.phoneUI);
  });
  expect(state.rows.find(row=>row.ownerId==='man').text).toBe('週日買書');
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.getByRole('button',{name:'查看過的角色手機',exact:true}).click();
  await page.getByRole('button',{name:'小夏 的手機',exact:true}).click();
  await expect(page.locator('.bp-revealed-desktop')).toBeVisible();
  await expect(page.locator('.bp-revealed-apps button')).toHaveCount(2);
  expect(await page.locator('.bp-revealed-desktop').evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  for(const app of await page.locator('.bp-revealed-apps button').all()){
    const bounds=await app.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({path:'test-results/phone-npc-desktop.png',animations:'disabled'});
  await page.getByRole('button',{name:'搜尋紀錄',exact:true}).click();
  await expect(page.locator('.bp-app-page')).toContainText('雨港咖啡');
  await expect(page.locator('.bp-app-page')).not.toContainText('週末買書');
  await expect(page.locator('.bp-app-page')).not.toContainText('不應出現');
  await expect(page.locator('.bp-app-page form')).toHaveCount(0);
  await page.locator('.bp-back').click();
  await page.getByRole('button',{name:'手札',exact:true}).click();
  await expect(page.locator('.bp-app-page')).toContainText('帶傘');
  await page.locator('.bp-back').click();
  await page.locator('.bp-back').click();
  await page.getByRole('button',{name:'林曼 的手機',exact:true}).click();
  await expect(page.locator('.bp-revealed-apps button')).toHaveCount(1);
  await page.getByRole('button',{name:'手札',exact:true}).click();
  await expect(page.locator('.bp-app-page')).toContainText('週日買書');
  await expect(page.locator('.bp-app-page')).not.toContainText('週末買書');
  await expect(page.locator('.bp-app-page')).not.toContainText('雨港咖啡');
  await page.locator('.bp-home-handle').click();
  expect(await page.evaluate(()=>window.__revealedSendCount)).toBe(0);
  expect(await page.evaluate(()=>GameState.current.phoneUI)).toEqual(beforeRead);
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await page.locator('.bp-friend').last().click();
  await expect(page.locator('.bp-thread')).not.toContainText('雨港咖啡');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    Storage.restoreStory(window.__revealedEarlier);
    App.renderChatShell(false);App.showView('chat');
  });
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.getByRole('button',{name:'查看過的角色手機',exact:true}).click();
  await page.getByRole('button',{name:'林曼 的手機',exact:true}).click();
  await page.getByRole('button',{name:'手札',exact:true}).click();
  await expect(page.locator('.bp-app-page')).toContainText('週末買書');
  await expect(page.locator('.bp-app-page')).not.toContainText('週日買書');
});


test('first fictional phone inspection stages a player action and only records witnessed target content',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  await ready(page);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui.userName='玩家';
    App.activeCharacter.phone_ui.contacts=[{id:'xia',name:'小夏'},{id:'man',name:'林曼'},{id:'secret',name:'未揭露角色'}];
    App.activeCharacter.phone_ui.threads=[{id:'locked',name:'秘密聊天室',participants:['secret'],messages:[{text:'機關私密正文'}]}];
    App.activeCharacter.phone_ui.interactions={version:1,locks:[{target:{app:'kakao',id:'locked'},hidden:true}],events:[]};
    window.__inspectionSends=0;App.sendMessage=()=>{window.__inspectionSends++;};
  });
  const openAttempt=async()=>{
    await page.locator('#bao-phone-launch').click();
    await page.locator('.bp-home-handle').click();
    await page.getByRole('button',{name:'探索角色手機',exact:true}).click();
    await expect(page.locator('.bp-app-page')).not.toContainText('未揭露角色');
    await page.getByRole('button',{name:'探索 小夏 的手機',exact:true}).click();
  };
  await page.locator('#user-input').fill('未送出草稿');
  await openAttempt();
  await page.getByRole('button',{name:'嘗試偷看手機',exact:true}).click();
  await expect(page.locator('.bp-event-notice')).toContainText('未送出的內容');
  await page.keyboard.press('Escape');
  await expect(page.locator('#user-input')).toHaveValue('未送出草稿');
  await page.locator('#user-input').fill('');
  await openAttempt();
  await page.getByRole('button',{name:'嘗試偷看手機',exact:true}).click();
  await expect(page.locator('#bao-phone-stage')).toHaveCount(0);
  await expect(page.locator('#user-input')).toBeFocused();
  await expect(page.locator('#user-input')).toHaveValue(/角色手機探索.*偷看/);
  const result=await page.evaluate(({OPEN,CLOSE})=>{
    const draft=document.getElementById('user-input').value;
    const a={ownerId:'xia',ownerName:'小夏',id:'n1',kind:'note',text:'雨港見面',quote:'小夏的手機筆記：雨港見面。'};
    const b={ownerId:'man',ownerName:'林曼',id:'n1',kind:'note',text:'買書',quote:'林曼的手機筆記：買書。'};
    Chat.add('user',draft);
    Chat.add('assistant','手機仍鎖住，沒有看見內容。'+OPEN+JSON.stringify({revealedPhones:[a]})+CLOSE);
    const denied=BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI);
    Chat.add('user',draft);
    Chat.add('assistant',a.quote+b.quote+OPEN+JSON.stringify({revealedPhones:[a,b]})+CLOSE);
    return {denied,rows:BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI),sends:window.__inspectionSends,locked:GameState.current.phoneInteractions?.unlocked||[]};
  },{OPEN,CLOSE});
  expect(result.denied).toEqual([]);
  expect(result.sends).toBe(0);
  expect(result.locked).toEqual([]);
  expect(result.rows.map(row=>row.ownerId)).toEqual(['xia']);
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.getByRole('button',{name:'查看過的角色手機',exact:true}).click();
  await page.getByRole('button',{name:'小夏 的手機',exact:true}).click();
  await page.getByRole('button',{name:'手札',exact:true}).click();
  await expect(page.locator('.bp-app-page')).toContainText('雨港見面');
  await expect(page.locator('.bp-app-page')).not.toContainText('買書');
});


test('NPC private records accumulate before inspection and only acquired apps enter the character desktop',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  const first=await page.evaluate(({OPEN,CLOSE})=>{
    App.activeCharacter.phone_ui.userName='玩家';
    App.activeCharacter.phone_ui.contacts=[{id:'xia',name:'小夏'},{id:'man',name:'林曼'}];
    window.__privateSends=0;App.sendMessage=()=>{window.__privateSends++;};
    const a={ownerId:'xia',ownerName:'小夏',id:'daily',kind:'note',text:'PRIVATE_XIA_NOTE',quote:'小夏低頭在手機上寫了一段筆記。'};
    const b={ownerId:'man',ownerName:'林曼',id:'daily',kind:'note',text:'PRIVATE_MAN_NOTE',quote:'林曼拿出手機寫了備忘錄。'};
    Chat.add('user','我繼續看書。');
    const reply=Chat.add('assistant',a.quote+b.quote+OPEN+JSON.stringify({privatePhoneUpdates:[a,b]})+CLOSE);
    const search={...a,id:'search1',kind:'search',text:'PRIVATE_SEARCH',quote:'小夏用自己的手機搜尋資料。'};
    Chat.add('user','我繼續看書。');
    Chat.add('assistant',search.quote+OPEN+JSON.stringify({privatePhoneUpdates:[search]})+CLOSE);
    App.saveStory(false);
    window.__privateBefore=structuredClone(Storage.loadStory());
    return {rows:BAOPhoneStoryCore.privatePhoneRecords(GameState.current.phoneUI),
      saved:BAOPhoneStoryCore.privatePhoneRecords(window.__privateBefore.state.phoneUI),
      revealed:BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI),body:reply.content,prompt:App.buildSystemPrompt(),
      notices:BAOPhoneStoryCore.notifications(GameState.current.phoneUI)};
  },{OPEN,CLOSE});
  expect(first.rows).toHaveLength(3);
  expect(first.saved).toEqual(first.rows);
  expect(first.revealed).toEqual([]);
  expect(first.notices).toEqual([]);
  expect(first.body).not.toContain('PRIVATE_');
  expect(first.prompt).not.toContain('PRIVATE_');
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.getByRole('button',{name:'探索角色手機',exact:true}).click();
  await expect(page.locator('.bp-app-page')).not.toContainText('PRIVATE_');
  await page.getByRole('button',{name:'探索 小夏 的手機',exact:true}).click();
  await page.getByRole('button',{name:'嘗試偷看手機',exact:true}).click();
  const inspection=await page.evaluate(({OPEN,CLOSE})=>{
    const draft=document.getElementById('user-input').value;
    const access={ownerId:'xia',ownerName:'小夏',kinds:['note'],quote:'你打開小夏的手機，看到了備忘錄。'};
    Chat.add('user',draft);
    Chat.add('assistant','手機仍鎖住。'+OPEN+JSON.stringify({privatePhoneAccess:[access]})+CLOSE);
    const denied=BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI);
    Chat.add('user',draft);
    Chat.add('assistant',access.quote+OPEN+JSON.stringify({privatePhoneAccess:[access]})+CLOSE);
    App.saveStory(false);
    return {denied,rows:BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI),prompt:App.buildSystemPrompt(),sends:window.__privateSends};
  },{OPEN,CLOSE});
  expect(inspection.denied).toEqual([]);
  expect(inspection.rows.map(r=>r.text)).toEqual(['PRIVATE_XIA_NOTE']);
  expect(inspection.prompt).not.toContain('PRIVATE_');
  expect(inspection.sends).toBe(0);
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.getByRole('button',{name:'查看過的角色手機',exact:true}).click();
  await page.getByRole('button',{name:'小夏 的手機',exact:true}).click();
  await expect(page.locator('.bp-revealed-apps button')).toHaveCount(1);
  await page.getByRole('button',{name:'手札',exact:true}).click();
  await expect(page.locator('.bp-app-page')).toContainText('PRIVATE_XIA_NOTE');
  await expect(page.locator('.bp-app-page')).not.toContainText('PRIVATE_MAN_NOTE');
  await expect(page.locator('.bp-app-page')).not.toContainText('PRIVATE_SEARCH');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    Storage.restoreStory(window.__privateBefore);App.renderChatShell(false);App.showView('chat');
  });
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.getByRole('button',{name:'探索角色手機',exact:true}).click();
  await expect(page.locator('.bp-app-page')).not.toContainText('PRIVATE_');
  expect(await page.evaluate(()=>BAOPhoneStoryCore.privatePhoneRecords(GameState.current.phoneUI).length)).toBe(3);
  expect(await page.evaluate(()=>BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI))).toEqual([]);
});

test('X publication remains the player action across assistant reply revisions',async({page})=>{
  await ready(page);
  await page.waitForFunction(()=>Boolean(window.BAOStoryReader?.addVariant));
  const result=await page.evaluate(({OPEN,CLOSE})=>{
    const Core=BAOPhoneStoryCore;
    const id='player-x-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    Chat.add('user',Core.xPublishPrefix(id)+'玩家原始貼文');
    const message=Chat.add('assistant','角色看見了這則貼文。');
    const original=structuredClone(message.phonePatch);
    BAOStoryReader.addVariant(message,'角色稍後才看見貼文。','regenerate');
    const plain=structuredClone(message.variants[message.activeVariant].phonePatch);
    BAOStoryReader.addVariant(message,'角色在 X 留言。'+OPEN+JSON.stringify({tweets:[
      {id,from:'me',text:'假冒玩家文字'},
      {id:'fake',from:'me',text:'假冒新貼文'},
      {id:'npc-reply',from:'them',authorId:'npc',replyTo:id,text:'角色新的留言'}
    ]})+CLOSE,'regenerate');
    const revised=message.variants[message.activeVariant].phonePatch;
    const shadow={phoneUI:Core.empty()};
    Core.apply(shadow,revised,message.id);
    Core.apply(shadow,revised,message.id);
    return {original,plain,revised,shadow:shadow.phoneUI};
  },{OPEN,CLOSE});
  expect(result.original.tweets[0].text).toBe('玩家原始貼文');
  expect(result.plain.tweets).toEqual(result.original.tweets);
  expect(result.revised.tweets.map(t=>t.text)).toEqual(['玩家原始貼文','角色新的留言']);
  expect(result.shadow.tweets.filter(t=>t.from==='me')).toHaveLength(1);
});

test('public text replies and root posts use explicit X intent without media helpers or model echo',async({page})=>{
  await ready(page);
  await page.waitForFunction(()=>Boolean(window.BAOStoryReader?.addVariant));
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','看看社群。');
    Chat.add('assistant','角色分享日常。'+OPEN+JSON.stringify({tweets:[
      {id:'daily-root',authorId:'xia',authorName:'小夏',text:'雨港的日常'}
    ]})+CLOSE);
    App.saveStory(false);
    window.BAOPhoneDMPhotos=undefined;
    window.__publicTextSends=[];
    App.sendMessage=(_ticket,phoneTurn)=>{
      const input=document.getElementById('user-input');
      const text=phoneTurn?.text||input.value;
      window.__publicTextSends.push(text);
      input.value='';
      Chat.add('user',text);
      Chat.add('assistant','角色按照自己的節奏繼續生活。');
      App.saveStory(false);
    };
  },{OPEN,CLOSE});
  const openX=async()=>{
    await page.locator('#bao-phone-launch').click();
    await page.locator('.bp-home-handle').click();
    await page.locator('.bp-apps .bp-icon-x').click();
  };
  await openX();
  await page.locator('[data-phone-action="x-post:daily-root"]').click();
  await page.locator('[data-phone-form="x-reply"] textarea').fill('今天也下雨了');
  await page.locator('[data-phone-form="x-reply"] button[type=submit]').click();
  await expect(page.locator('.bao-phone-overlay')).toHaveCount(0);
  await openX();
  await page.getByRole('button',{name:'發文',exact:true}).click();
  const draft=page.getByLabel('發布 X 貼文');
  await draft.fill('我去散步');
  await page.evaluate(()=>BAOPhoneUI.refreshFromState());
  await expect(draft).toHaveValue('我去散步');
  await expect(draft).toBeFocused();
  await page.locator('[data-phone-form="x-publish"] button[type=submit]').click();
  await expect(page.locator('.bao-phone-overlay')).toHaveCount(0);
  const result=await page.evaluate(async()=>{
    const messages=window.__publicTextSends.map(content=>BAOPhoneStoryCore.xPlayerIntent({role:'user',content}));
    const latest=Chat.messages.at(-1);
    BAOStoryReader.addVariant(latest,'角色稍後才看到。','regenerate');
    // Match the real revision lifecycle before reopening the phone. A direct
    // addVariant alone leaves its reconciliation pending until the next save.
    // Keep this synthetic test independent of external model requests.
    const send=API.send;
    let saved;
    try {
      API.send=async()=>({text:'{}',usage:{}});
      saved=App.saveStory(false);
      await BAOStoryRevisionState.whenIdle();
    } finally { API.send=send; }
    App.renderChatShell(false);
    return {saved,messages,tweets:GameState.current.phoneUI.tweets.filter(t=>t.from==='me'),
      variant:latest.variants[latest.activeVariant].phonePatch};
  });
  expect(result.saved).toBe(true);
  expect(result.messages).toHaveLength(2);
  expect(result.messages.map(m=>[m.replyTo,m.text])).toEqual([['daily-root','今天也下雨了'],['','我去散步']]);
  expect(result.tweets.map(t=>[t.id,t.replyTo,t.text])).toEqual(result.messages.map(m=>[m.id,m.replyTo,m.text]));
  expect(result.variant.tweets[0].id).toBe(result.messages[1].id);
  await openX();
  await page.getByRole('button',{name:'個人資料',exact:true}).click();
  await expect(page.locator('.bp-tweet')).toHaveCount(2);
  await expect(page.locator('.bp-x')).not.toContainText('雨港的日常');
  await page.locator('.bp-tweet').filter({hasText:'我去散步'}).locator('.bp-x-open').click();
  await expect(page.locator('.bp-x .bp-app-header')).toContainText('貼文與回覆');
  await expect(page.locator('.bp-x .bp-tweet')).toContainText('我去散步');
  await page.goBack();
  await expect(page.locator('.bp-x-profile')).toBeVisible();
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page.locator('.bp-x')).toContainText('雨港的日常');
  expect(await page.evaluate(()=>window.__publicTextSends.length)).toBe(2);
});

test('story social accounts browse only visible posts of the selected explicit identity',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,apps:['x','notes'],tweets:[
      {id:'main-1',authorId:'npc',authorName:'日常帳',authorHandle:'@day',text:'日常貼文'},
      {id:'alt-1',authorId:'alias',authorName:'夜間帳',authorHandle:'@night',text:'已可見的夜間貼文'},
      {id:'alt-2',authorId:'alias',authorName:'夜間帳',authorHandle:'@night',text:'另一則夜間貼文'},
      {id:'hidden-1',authorId:'alias',authorName:'夜間帳',authorHandle:'@night',text:'未發現的私密正文'},
      {id:'same-handle',authorId:'other',authorName:'另一位人物',authorHandle:'@night',text:'同名但不同身份'},
      {id:'secret-account',authorId:'secret',authorName:'未發現帳號',authorHandle:'@secret',text:'未發現帳號正文'}
    ],notes:[{id:'clue',title:'已取得的線索',text:'一項故事線索'}],
    interactions:{version:1,locks:[{target:{app:'x',id:'hidden-1'},hidden:true},{target:{app:'x',id:'secret-account'},hidden:true}],
      events:[{id:'find-night',when:{action:'read',target:{app:'notes',id:'clue'}},unlock:[{app:'x',id:'hidden-1'}]}]}
    });
    App.saveStory(false);
    window.__accountRequests=0;App.sendMessage=()=>{window.__accountRequests++;};
  });
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-x').click();
  const overlay=page.locator('.bao-phone-overlay');
  await expect(overlay).not.toContainText('@secret');
  await overlay.locator('[data-phone-action="x-account:alt-1"]').click();
  await expect(overlay.locator('.bp-x-account-profile')).toContainText('@night');
  await expect(overlay.locator('.bp-tweet')).toHaveCount(2);
  await expect(overlay).not.toContainText('日常貼文');
  await expect(overlay).not.toContainText('同名但不同身份');
  await expect(overlay).not.toContainText('未發現的私密正文');
  expect(await page.evaluate(()=>GameState.current.phoneInteractions?.read||[])).not.toContain('x:alt-1');
  await overlay.locator('[data-phone-action="x-post:alt-2"]').click();
  await expect(overlay.locator('.bp-tweet').first()).toContainText('另一則夜間貼文');
  await overlay.locator('.bp-back').click();
  await expect(overlay.locator('.bp-x-account-profile')).toContainText('@night');
  await overlay.locator('.bp-back').click();
  await expect(overlay.locator('.bp-tweet').filter({hasText:'日常貼文'})).toBeVisible();
  await page.evaluate(()=>{
    const phone=BAOPhoneUICore.normalize(App.activeCharacter.phone_ui);
    const result=BAOPhoneInteractionCore.open(phone,GameState.current.phoneInteractions,{app:'notes',id:'clue'});
    if(!result.ok)throw Error(result.error);
    GameState.current.phoneInteractions=result.progress;
    App.saveStory(false);
    BAOPhoneUI.refreshFromState();
  });
  await overlay.locator('[data-phone-action="x-account:alt-1"]').click();
  await expect(overlay.locator('.bp-tweet')).toHaveCount(3);
  await expect(overlay).toContainText('未發現的私密正文');
  await expect(overlay).not.toContainText('@secret');
  expect(await page.evaluate(()=>window.__accountRequests)).toBe(0);
  expect(await overlay.locator('.bp-x-account-profile').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.screenshot({path:'test-results/story-social-account-390.png'});
});

test('X notices open the exact visible post and clear only its own unread marker',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,apps:['x'],tweets:[
      {id:'hidden-x',authorHandle:'@secret',text:'隱藏帳號正文'},
      {id:'locked-x',authorHandle:'@locked',text:'密碼解鎖正文'}
    ],interactions:{version:1,locks:[
      {target:{app:'x',id:'hidden-x'},hidden:true},
      {target:{app:'x',id:'locked-x'},code:'0427'}]}});
    Chat.add('user','故事時間向前。');
    Chat.add('assistant','手機有新動態。'+OPEN+JSON.stringify({tweets:[
      {id:'public-x',authorId:'npc',authorHandle:'@night',text:'可閱讀的公開貼文'},
      {id:'hidden-x',authorHandle:'@secret',text:'隱藏帳號正文'},
      {id:'locked-x',authorHandle:'@locked',text:'密碼解鎖正文'}
    ]})+CLOSE);
    App.saveStory(false);
    window.__socialNoticeSends=0;App.sendMessage=()=>{window.__socialNoticeSends++;};
  },{OPEN,CLOSE});
  const overlay=page.locator('.bao-phone-overlay');
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','2');
  await page.locator('#bao-phone-launch').click();
  await expect(overlay.locator('.bp-notification')).toHaveCount(2);
  await expect(overlay).not.toContainText('@secret');
  const notices=await page.evaluate(()=>BAOPhoneStoryCore.notifications(GameState.current.phoneUI));
  const notice=target=>overlay.locator('[data-phone-action="notice:'+notices.find(n=>n.targetId===target).id+'"]');
  await notice('public-x').click();
  await expect(overlay.locator('.bp-app-header strong')).toHaveText('貼文與回覆');
  await expect(overlay.locator('.bp-tweet').first()).toContainText('可閱讀的公開貼文');
  await expect(overlay).not.toContainText('隱藏帳號正文');
  expect(await page.evaluate(()=>GameState.current.phoneInteractions.read)).toContain('x:public-x');
  await page.screenshot({path:'test-results/social-notice-exact-post-390.png'});
  await overlay.locator('.bp-home-handle').click();
  await overlay.locator('[data-phone-action="notifications"]').click();
  await notice('locked-x').click();
  await expect(overlay.locator('.bp-unlock-form')).toBeVisible();
  await expect(overlay).not.toContainText('密碼解鎖正文');
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications.find(n=>n.targetId==='locked-x').read)).toBe(false);
  await overlay.getByLabel('故事密碼',{exact:true}).fill('0427');
  await overlay.getByRole('button',{name:'解鎖',exact:true}).click();
  await expect(overlay.locator('.bp-tweet').first()).toContainText('密碼解鎖正文');
  const result=await page.evaluate(()=>({notices:Storage.loadStory().state.phoneUI.notifications,prompt:App.buildSystemPrompt(),sends:window.__socialNoticeSends}));
  expect(result.notices.find(n=>n.targetId==='public-x').read).toBe(true);
  expect(result.notices.find(n=>n.targetId==='locked-x').read).toBe(true);
  expect(result.notices.find(n=>n.targetId==='hidden-x').read).toBe(false);
  expect(result.prompt).not.toContain('密碼解鎖正文');
  expect(result.prompt).not.toContain('隱藏帳號正文');
  expect(result.sends).toBe(0);
});

for(const viewport of [{width:320,height:568},{width:390,height:844}]){
  test('private phone complete discovery and six-app revisit journey at '+viewport.width+'px',async({page})=>{
    await page.setViewportSize(viewport);
    await ready(page);
    await page.evaluate(({OPEN,CLOSE})=>{
      App.activeCharacter.phone_ui.userName='玩家';
      App.activeCharacter.phone_ui.contacts=[{id:'xia',name:'小夏'},{id:'man',name:'林曼'}];
      window.__deviceSends=0;App.sendMessage=()=>{window.__deviceSends++;};
      const rows=[
        ['message','訊息','DEVICE_MSG'],['voice','語音訊息','DEVICE_VOICE'],
        ['call','通話紀錄','DEVICE_CALL'],['note','手札','DEVICE_NOTE_OLD'],
        ['search','搜尋紀錄','DEVICE_SEARCH'],['schedule','日程','DEVICE_AGENDA'],
        ['photo','相簿','DEVICE_PHOTO']
      ].map(([kind,label,text])=>({ownerId:'xia',ownerName:'小夏',id:kind,kind,text,time:'21:30',quote:'小夏在手機上整理了'+label+'。'}));
      rows.push({ownerId:'man',ownerName:'林曼',id:'note',kind:'note',text:'OTHER_DEVICE',quote:'林曼在手機上寫了手札。'});
      for(let i=0;i<rows.length;i+=2){
        const batch=rows.slice(i,i+2);
        Chat.add('user','我留在房間看書。');
        Chat.add('assistant',batch.map(r=>r.quote).join('')+OPEN+JSON.stringify({privatePhoneUpdates:batch})+CLOSE);
      }
      App.saveStory(false);
      window.__deviceBefore=structuredClone(Storage.loadStory());
    },{OPEN,CLOSE});
    const overlay=page.locator('.bao-phone-overlay'),area=overlay.locator('.bp-app-page');
    const openHome=async()=>{
      await page.locator('#bao-phone-launch').click();await overlay.locator('.bp-home-handle').click();
    };
    const openList=async(history)=>{
      await openHome();
      await overlay.getByRole('button',{name:history?'查看過的角色手機':'探索角色手機',exact:true}).click();
    };
    const explore=async()=>overlay.getByRole('button',{name:'探索 小夏 的手機',exact:true}).click();
    const back=async()=>overlay.locator('.bp-back').click();
    const openDevice=async()=>overlay.getByRole('button',{name:'小夏 的手機',exact:true}).click();
    await openList(false);await explore();await back();
    await expect(overlay.getByRole('button',{name:'探索 林曼 的手機',exact:true})).toBeVisible();
    await explore();
    await overlay.getByRole('button',{name:'嘗試偷看手機',exact:true}).click();
    await expect(overlay).toHaveCount(0);
    const acquired=await page.evaluate(({OPEN,CLOSE})=>{
      const input=document.getElementById('user-input');
      const draft=input.value;input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));
      const access={ownerId:'xia',ownerName:'小夏',kinds:['message','voice','call','note','search','schedule','photo'],
        quote:'你打開小夏的手機，看到了訊息、語音訊息、通話紀錄、手札、搜尋紀錄、日程和相簿。'};
      Chat.add('user',draft);Chat.add('assistant','手機仍鎖住，未能看見。'+OPEN+JSON.stringify({privatePhoneAccess:[access]})+CLOSE);
      const denied=BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI);
      Chat.add('user',draft);Chat.add('assistant',access.quote+OPEN+JSON.stringify({privatePhoneAccess:[access]})+CLOSE);
      App.saveStory(false);window.__deviceAcquired=structuredClone(Storage.loadStory());
      return {denied,rows:BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI),prompt:App.buildSystemPrompt()};
    },{OPEN,CLOSE});
    expect(acquired.denied).toEqual([]);
    expect(acquired.rows).toHaveLength(7);
    expect(acquired.rows.every(r=>r.ownerId==='xia')).toBe(true);
    expect(acquired.prompt).not.toContain('DEVICE_');
    await openList(true);
    await expect(overlay.getByRole('button',{name:'林曼 的手機',exact:true})).toHaveCount(0);
    await explore();await back();
    // Existing history must not turn the list's Back into a desktop jump.
    await expect(overlay.getByRole('button',{name:'探索 林曼 的手機',exact:true})).toBeVisible();
    await openDevice();
    await expect(overlay.locator('.bp-revealed-apps button')).toHaveCount(6);
    await page.screenshot({path:'test-results/private-phone-journey-'+viewport.width+'.png'});
    for(const [label,body] of [['訊息','DEVICE_MSG'],['通話紀錄','DEVICE_CALL'],['手札','DEVICE_NOTE_OLD'],['搜尋紀錄','DEVICE_SEARCH'],['日程','DEVICE_AGENDA'],['相簿','DEVICE_PHOTO']]){
      await overlay.getByRole('button',{name:label,exact:true}).click();
      await expect(area).toContainText(body);await expect(area).not.toContainText('OTHER_DEVICE');
      if(label==='訊息'){
        await area.getByText('查看語音文字',{exact:true}).click();
        await expect(area.locator('.bp-voice-transcript .bp-document')).toBeVisible();
        await expect(area.locator('.bp-voice-transcript .bp-document')).toHaveText('DEVICE_VOICE');
      }
      expect(await area.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await back();
      await expect(overlay.locator('.bp-revealed-desktop')).toBeVisible();
    }
    await overlay.getByRole('button',{name:'在故事中再次查看',exact:true}).click();await back();
    await expect(overlay.locator('.bp-revealed-desktop')).toBeVisible();
    await overlay.getByRole('button',{name:'在故事中再次查看',exact:true}).click();
    await overlay.getByRole('button',{name:'詢問查看手機',exact:true}).click();
    await expect(page.locator('#user-input')).toHaveValue(/角色手機探索.*詢問/);
    await page.evaluate(({OPEN,CLOSE})=>{
      const input=document.getElementById('user-input');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));
      const row={ownerId:'xia',ownerName:'小夏',id:'note',kind:'note',text:'DEVICE_NOTE_NEW',quote:'小夏更新了手機手札。'};
      Chat.add('user','我繼續看書。');Chat.add('assistant',row.quote+OPEN+JSON.stringify({privatePhoneUpdates:[row]})+CLOSE);
      App.saveStory(false);
    },{OPEN,CLOSE});
    await openList(true);await openDevice();await overlay.getByRole('button',{name:'手札',exact:true}).click();
    await expect(area).toContainText('DEVICE_NOTE_OLD');await expect(area).not.toContainText('DEVICE_NOTE_NEW');
    await back();
    await overlay.getByRole('button',{name:'在故事中再次查看',exact:true}).click();
    await overlay.getByRole('button',{name:'詢問查看手機',exact:true}).click();
    await page.evaluate(({OPEN,CLOSE})=>{
      const input=document.getElementById('user-input'),draft=input.value;input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));
      const access={ownerId:'xia',ownerName:'小夏',kinds:['note'],quote:'小夏讓你再次看見手機手札。'};
      Chat.add('user',draft);Chat.add('assistant',access.quote+OPEN+JSON.stringify({privatePhoneAccess:[access]})+CLOSE);App.saveStory(false);
    },{OPEN,CLOSE});
    await openList(true);await openDevice();await overlay.getByRole('button',{name:'手札',exact:true}).click();
    await expect(area).toContainText('DEVICE_NOTE_NEW');await expect(area).not.toContainText('DEVICE_NOTE_OLD');
    await page.keyboard.press('Escape');
    // Restore the actual saved snapshots, not a reconstructed fixture.
    await page.evaluate(()=>{Storage.restoreStory(window.__deviceAcquired);App.renderChatShell(false);App.showView('chat');});
    await openList(true);await openDevice();await overlay.getByRole('button',{name:'手札',exact:true}).click();
    await expect(area).toContainText('DEVICE_NOTE_OLD');await expect(area).not.toContainText('DEVICE_NOTE_NEW');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{Storage.restoreStory(window.__deviceBefore);App.renderChatShell(false);App.showView('chat');});
    await openList(false);
    await expect(overlay.getByRole('button',{name:'小夏 的手機',exact:true})).toHaveCount(0);
    await expect(area).not.toContainText('DEVICE_');
    const result=await page.evaluate(()=>({count:BAOPhoneStoryCore.privatePhoneRecords(GameState.current.phoneUI).length,
      revealed:BAOPhoneStoryCore.revealedPhones(GameState.current.phoneUI),prompt:App.buildSystemPrompt(),sends:window.__deviceSends}));
    expect(result.count).toBe(8);expect(result.revealed).toEqual([]);expect(result.prompt).not.toContain('DEVICE_');expect(result.sends).toBe(0);
  });
}

test('ongoing account discovery gates generated social updates and survives save restoration',async({page})=>{
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,apps:['x','notes'],tweets:[
      {id:'night-seed',authorId:'alias',authorHandle:'@night',text:'HIDDEN_SEED'},
      {id:'day',authorId:'npc',authorHandle:'@day',text:'public'}
    ],notes:[{id:'clue',title:'線索',text:'發現帳號'}],interactions:{version:1,
      locks:[{target:{app:'x',id:'night-seed'},hidden:true}],
      events:[{id:'event-discover-account-live',when:{action:'read',target:{app:'notes',id:'clue'}},unlock:[{app:'x',id:'night-seed'}]}]}});
    App.saveStory(false);window.__gateBefore=structuredClone(Storage.loadStory());
    Chat.add('user','故事繼續。');Chat.add('assistant','有人發佈動態。'+OPEN+JSON.stringify({tweets:[
      {id:'night-new',authorId:'alias',authorHandle:'@night',text:'HIDDEN_LATER'},
      {id:'public-new',authorId:'other',authorHandle:'@night',text:'不同帳號公開動態'}
    ]})+CLOSE);
    Chat.add('user','故事時間再前進。');Chat.add('assistant','新的動態出現。'+OPEN+JSON.stringify({tweets:[
      {id:'night-id-only',authorId:'alias',text:'HIDDEN_ID_ONLY'},
      {id:'night-handle-only',authorHandle:'@night',text:'HIDDEN_HANDLE_ONLY'}
    ]})+CLOSE);App.saveStory(false);window.__gatePending=structuredClone(Storage.loadStory());
  },{OPEN,CLOSE});
  const overlay=page.locator('.bao-phone-overlay');
  await page.locator('#bao-phone-launch').click();
  await expect(overlay.locator('.bp-notification')).toHaveCount(1);
  await overlay.locator('.bp-home-handle').click();
  await overlay.locator('.bp-apps .bp-icon-x').click();
  await expect(overlay).not.toContainText('HIDDEN_');
  await expect(overlay).toContainText('不同帳號公開動態');
  const pendingPrompt=await page.evaluate(()=>App.buildSystemPrompt());
  for(const id of ['night-new','night-id-only','night-handle-only'])expect(pendingPrompt).not.toContain(id);
  await overlay.locator('.bp-home-handle').click();
  await overlay.locator('.bp-apps .bp-icon-notes').click();
  await overlay.locator('.bp-notes-list .bp-note-item').filter({has:page.getByText('線索',{exact:true})}).click();
  await expect(overlay.locator('.bp-document')).toHaveText('發現帳號');
  await overlay.locator('.bp-home-handle').click();
  await overlay.locator('.bp-apps .bp-icon-x').click();
  await expect(overlay).toContainText('HIDDEN_LATER');
  await expect(overlay).toContainText('HIDDEN_ID_ONLY');
  await expect(overlay).toContainText('HIDDEN_HANDLE_ONLY');
  // Visibility protection is not proof of shared account ownership: incomplete
  // posts remain separate instead of joining the exact-identity account page.
  await overlay.locator('[data-phone-action="x-account:night-seed"]').click();
  await expect(overlay.locator('.bp-tweet')).toHaveCount(2);
  await overlay.locator('[data-phone-action="x-post:night-new"]').click();
  await expect(overlay.locator('.bp-tweet').first()).toContainText('HIDDEN_LATER');
  expect(await page.evaluate(()=>App.buildSystemPrompt())).not.toContain('HIDDEN_LATER');
  await page.screenshot({path:'test-results/ongoing-account-discovery.png'});
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{Storage.restoreStory(window.__gatePending);App.renderChatShell(false);App.showView('chat');});
  await page.locator('#bao-phone-launch').click();
  await overlay.locator('.bp-home-handle').click();
  await overlay.locator('.bp-apps .bp-icon-x').click();
  await expect(overlay).not.toContainText('HIDDEN_');
});

test('player can explicitly reply with a story-only anonymous account and reuse it after restoration',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(()=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,apps:['x','notes'],userName:'玩家真名',twitterHandle:'@main',
      tweets:[{id:'public-root',authorId:'xia',authorName:'小夏',authorHandle:'@xia',text:'今天的日常'},
        {id:'hidden-root',authorId:'xia-secret',authorHandle:'@secret',text:'PRIVATE_ONLY'}],
      notes:[{id:'clue',title:'線索',text:'秘密'}],
      interactions:{version:1,locks:[{target:{app:'x',id:'hidden-root'},hidden:true}],events:[]}});
    App.saveStory(false);window.__aliasBefore=structuredClone(Storage.loadStory());
    window.BAOPhoneDMPhotos=undefined;
    window.__aliasSends=[];
    App.sendMessage=(_ticket,phoneTurn)=>{
      const input=document.getElementById('user-input'),text=phoneTurn?.text||input.value;
      window.__aliasSends.push(text);input.value='';
      Chat.add('user',text);Chat.add('assistant','小夏稍後才查看公開留言。');App.saveStory(false);
    };
  });
  const overlay=page.locator('.bao-phone-overlay');
  const openX=async()=>{
    await page.locator('#bao-phone-launch').click();
    await overlay.locator('.bp-home-handle').click();
    await overlay.locator('.bp-apps .bp-icon-x').click();
  };
  const reply=async(text)=>{
    await openX();
    await expect(overlay).not.toContainText('PRIVATE_ONLY');
    await overlay.locator('[data-phone-action="x-post:public-root"]').click();
    const form=overlay.locator('[data-phone-form="x-reply"]');
    const choice=form.getByRole('checkbox',{name:'以匿名小號留言（只送文字）'});
    await expect(choice).not.toBeChecked();
    const label=form.locator('.bp-x-anonymous-choice');
    const labelBox=await label.boundingBox(),box=await choice.boundingBox(),copy=await label.locator('span').boundingBox();
    expect(labelBox.height).toBeGreaterThanOrEqual(44);
    expect(copy.x).toBeGreaterThan(box.x+box.width);
    expect(Math.abs(copy.y+copy.height/2-box.y-box.height/2)).toBeLessThan(3);
    await choice.check();await form.locator('textarea').fill(text);
    await form.locator('button[type=submit]').click();
    await expect(overlay).toHaveCount(0);
  };
  await reply('晚安');
  await page.evaluate(()=>{window.__aliasAfter=structuredClone(Storage.loadStory());Storage.restoreStory(window.__aliasAfter);App.renderChatShell(false);App.showView('chat');});
  await reply('今天也辛苦了');
  const state=await page.evaluate(()=>({intents:window.__aliasSends.map(content=>BAOPhoneStoryCore.xPlayerIntent({role:'user',content})),
    posts:GameState.current.phoneUI.tweets.filter(t=>t.from==='me')}));
  expect(state.intents).toHaveLength(2);
  expect(state.intents[0].authorHandle).toMatch(/^@night_[a-f0-9]{12}$/);
  expect(state.intents[1].authorHandle).toBe(state.intents[0].authorHandle);
  expect(state.posts.map(t=>t.authorHandle)).toEqual(state.intents.map(t=>t.authorHandle));
  await openX();
  await overlay.getByRole('button',{name:'個人資料',exact:true}).click();
  await expect(overlay.locator('.bp-tweet')).toHaveCount(0);
  await expect(overlay).not.toContainText(state.intents[0].authorHandle);
  await overlay.getByRole('button',{name:'返回',exact:true}).click();
  await overlay.locator('[data-phone-action="x-post:public-root"]').click();
  await expect(overlay.locator('.bp-x-comment')).toHaveCount(2);
  await expect(overlay.locator('.bp-x-comment').first()).toContainText('匿名使用者');
  await expect(overlay.locator('.bp-x-comment').first()).not.toContainText('玩家真名');
  await page.screenshot({path:'test-results/player-anonymous-reply-390.png'});
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{Storage.restoreStory(window.__aliasBefore);App.renderChatShell(false);App.showView('chat');});
  await openX();await overlay.locator('[data-phone-action="x-post:public-root"]').click();
  await expect(overlay.locator('.bp-x-comment')).toHaveCount(0);
});

test('anonymous social reactions depend on accepted publication, not on a rejected player intent',async({page})=>{
  await ready(page);
  await page.waitForFunction(()=>Boolean(window.BAOStoryReader?.addVariant));
  const result=await page.evaluate(({OPEN,CLOSE})=>{
    const Core=BAOPhoneStoryCore,alias='@night_0123456789ab';
    const refused='player-x-11111111-2222-3333-4444-555555555555',accepted='player-x-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({enabled:true,apps:['x','notes'],userName:'玩家真名',twitterHandle:'@main',
      tweets:[{id:'hidden',authorId:'secret',authorHandle:'@secret',text:'HIDDEN_BODY'},
        {id:'root',authorId:'npc',authorName:'小夏',authorHandle:'@xia',text:'日常'}],
      notes:[{id:'clue',title:'線索',text:'秘密'}],
      interactions:{version:1,locks:[{target:{app:'x',id:'hidden'},hidden:true}],events:[]}});
    App.saveStory(false);
    Chat.add('user',Core.xPublishPrefix(refused,'hidden',alias)+'尚未發出的留言');
    const payload=OPEN+JSON.stringify({tweets:[
      {id:'nested',authorId:'npc-b',replyTo:'fake-reaction',text:'未成立的間接回覆'},
      {id:'fake-reaction',authorId:'npc-a',replyTo:refused,text:'未成立的直接回覆'},
      {id:'ordinary',authorId:'npc-c',text:'角色自己的日常'}
    ]})+CLOSE;
    const rejectedMessage=Chat.add('assistant','角色各自繼續日常。'+payload);
    const original=structuredClone(rejectedMessage.phonePatch);
    BAOStoryReader.addVariant(rejectedMessage,'角色稍後才查看手機。'+payload,'regenerate');
    const revised=structuredClone(rejectedMessage.variants[rejectedMessage.activeVariant].phonePatch);
    Chat.add('user',Core.xPublishPrefix(accepted,'root',alias)+'匿名晚安');
    Chat.add('assistant','角色讀到小號的公開留言。'+OPEN+JSON.stringify({tweets:[{id:'valid-reaction',authorId:'npc',replyTo:accepted,text:'晚安'}]})+CLOSE);
    App.saveStory(false);
    const saved=structuredClone(Storage.loadStory());
    Storage.restoreStory(saved);App.renderChatShell(false);App.showView('chat');
    return {original,revised,posts:GameState.current.phoneUI.tweets,prompt:App.buildSystemPrompt(),notices:GameState.current.phoneUI.notifications};
  },{OPEN,CLOSE});
  expect(result.original.tweets.map(t=>t.id)).toEqual(['ordinary']);
  expect(result.revised.tweets.map(t=>t.id)).toEqual(['ordinary']);
  expect(result.posts.map(t=>t.id)).toContain('valid-reaction');
  expect(result.posts.map(t=>t.id)).not.toContain('fake-reaction');
  expect(result.notices.map(n=>n.targetId)).not.toContain('nested');
  expect(result.prompt).toContain('"authorHandle":"@night_0123456789ab"');
  expect(result.prompt).not.toContain('HIDDEN_BODY');
  expect(result.prompt).not.toContain('@secret');
});

test('public Instagram story notifies on the lock screen and only explicit viewing reads it',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  const before=await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','我繼續走路。');
    const quote='林曼公開發布限時動態。';
    Chat.add('assistant',quote+OPEN+JSON.stringify({igStories:[{id:'ig-rain',authorId:'林曼',authorName:'林曼',visibility:'public',text:'雨夜的測試限動',quote,time:'21:15'}]})+CLOSE);
    App.saveStory(false);
    return {count:GameState.current.phoneUI.igStories.length,prompt:App.buildSystemPrompt(),unread:GameState.current.phoneUI.notifications[0].read};
  },{OPEN,CLOSE});
  expect(before.count).toBe(1);expect(before.unread).toBe(false);expect(before.prompt).not.toContain('雨夜的測試限動');
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-lock')).toBeVisible();
  await page.locator('.bp-notification').filter({hasText:'有新的限時動態'}).click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('雨夜的測試限動');
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications[0].read)).toBe(true);
  expect(await page.evaluate(()=>App.buildSystemPrompt())).toContain('雨夜的測試限動');
  await expect(page.locator('.bp-ig-story-progress span')).toHaveCount(1);
  await expect(page.getByRole('button',{name:'返回動態'})).toBeVisible();
  await expect(page.getByRole('button',{name:'傳送回覆'})).toBeVisible();
  for(const [width,height] of [[320,568],[390,844],[1280,800]]){
    await page.setViewportSize({width,height});
    const geometry=await page.locator('.bp-ig-story-view').evaluate(el=>{
      const view=el.getBoundingClientRect(),form=el.querySelector('form').getBoundingClientRect(),body=el.querySelector('.bp-ig-story-body').getBoundingClientRect();
      return {fits:form.bottom<=view.bottom+1&&body.height>0&&el.scrollWidth<=el.clientWidth+1};
    });
    expect(geometry.fits).toBe(true);
    await page.screenshot({path:'test-results/phone-ig-story-'+width+'.png'});
  }
  await page.getByRole('button',{name:'返回動態'}).click();
  await expect(page.getByRole('button',{name:'林曼的限時動態',exact:true})).toBeVisible();
  await page.screenshot({path:'test-results/phone-ig-home-1280.png'});
  await page.getByRole('button',{name:'林曼的限時動態',exact:true}).click();
  await page.evaluate(()=>{window.__igSend='';App.sendMessage=(_ticket,phoneTurn)=>{window.__igSend=phoneTurn?.text||document.getElementById('user-input').value;};});
  await page.getByRole('textbox',{name:'限動私人回覆'}).fill('晚安');
  await page.locator('.bp-ig-story-reply button').click();
  expect(await page.evaluate(()=>window.__igSend)).toBe('【Instagram｜限動回覆：["ig-rain","林曼","林曼"]】晚安');
});

test('Instagram story navigation preserves unread state until each story is opened',async({page})=>{
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','繼續故事');
    const quote='林曼公開發布限時動態。';
    Chat.add('assistant',quote+OPEN+JSON.stringify({igStories:['first','second'].map(id=>({id,authorId:'林曼',authorName:'林曼',visibility:'public',text:id,quote}))})+CLOSE);
    App.saveStory(false);
  },{OPEN,CLOSE});
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-instagram').click();
  await expect(page.locator('.bp-ig-story-entry')).toHaveCount(1);
  await expect(page.locator('.bp-ig-unread')).toHaveCount(1);
  await page.locator('.bp-ig-story-entry').first().click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('first');
  await expect(page.locator('.bp-ig-story-progress span')).toHaveCount(2);
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications.filter(n=>!n.read).map(n=>n.targetId))).toEqual(['second']);
  await page.getByRole('button',{name:'返回動態'}).click();
  await expect(page.locator('.bp-ig-unread')).toHaveCount(1);
  await page.locator('.bp-ig-story-entry').click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('second');
  await page.getByRole('button',{name:'上一則限動'}).click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('first');
  await page.getByRole('button',{name:'下一則限動'}).click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('second');
  await page.getByRole('button',{name:'返回動態'}).click();
  await expect(page.locator('.bp-ig-unread')).toHaveCount(0);
});

test('Instagram photo stories require explicit generation and retain the selected source',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','繼續走路');
    const quote='林曼公開發布照片限時動態。';
    Chat.add('assistant',quote+OPEN+JSON.stringify({igStories:[{id:'ig-photo',authorId:'林曼',authorName:'林曼',visibility:'public',text:'夜景',quote,photoDescription:'雨夜街景'}]})+CLOSE);
    App.saveStory(false);
    const messageId=Chat.messages.at(-1).id;
    const original=window.BAOImageAssets;
    window.__igPhotoScope={storyId:'ig-test',chapterId:'chapter-test',messageIds:[messageId]};
    window.BAOImageAssets={...original,scope:()=>window.__igPhotoScope,list:async()=>[]};
    const generation=window.BAOImageGeneration;
    window.__igPhotoAttach=0;
    window.BAOImageGeneration={...generation,attach:(view,options)=>{window.__igPhotoAttach++;window.__igPhotoOptions=options;}};
  },{OPEN,CLOSE});
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-notification').filter({hasText:'有新的限時動態'}).click();
  const action=page.getByRole('button',{name:'生成限動照片'});
  await expect(action).toBeVisible();
  await expect(page.locator('.bp-ig-photo-description')).toHaveText('雨夜街景');
  await expect(page.locator('.bp-ig-story-text')).toHaveText('夜景');
  expect(await page.evaluate(()=>window.__igPhotoAttach)).toBe(0);
  await page.screenshot({path:'test-results/phone-ig-photo-offer-390.png'});
  await action.click();
  const info=await page.evaluate(()=>({count:window.__igPhotoAttach,ig:window.__igPhotoOptions.dm.ig,valid:window.__igPhotoOptions.dm.valid(),prompt:window.__igPhotoOptions.output().image_prompt,key:window.__igPhotoOptions.dm.key}));
  expect(info).toEqual({count:1,ig:true,valid:true,prompt:'雨夜街景',key:'["ig-story-photo","林曼","ig-photo"]'});
  expect(await page.evaluate(()=>{window.__igPhotoScope={...window.__igPhotoScope,chapterId:'other'};return window.__igPhotoOptions.dm.valid();})).toBe(false);
});

test('saved Instagram photo loads locally without generating again and respects chapter scope',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(async({OPEN,CLOSE})=>{
    Chat.add('user','繼續走路');
    const quote='林曼公開發布照片限時動態。';
    Chat.add('assistant',quote+OPEN+JSON.stringify({igStories:[{id:'ig-local',authorId:'林曼',authorName:'林曼',visibility:'public',text:'街景',quote,photoDescription:'遠處的一盞街燈'}]})+CLOSE);
    App.saveStory(false);
    const row=GameState.current.phoneUI.igStories[0];
    const ref=BAOPhoneStoryCore.igPhotoRef(row,Chat.messages);
    const assets=window.BAOImageAssets;
    window.__igLocalScope={storyId:'ig-local-test',chapterId:'chapter-a',messageIds:[ref.messageId]};
    window.BAOImageAssets={...assets,scope:()=>window.__igLocalScope};
    const canvas=document.createElement('canvas');canvas.width=32;canvas.height=48;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#353044';ctx.fillRect(0,0,32,48);ctx.fillStyle='#edbc77';ctx.fillRect(12,8,8,12);
    const asset=await assets.prepare(await new Promise(resolve=>canvas.toBlob(resolve,'image/png')));
    window.__igLocalAsset=asset;
    window.__igLocalLink={...window.__igLocalScope,messageId:ref.messageId,dmKey:ref.key,dmOffer:ref.signature,title:'合成測試圖片',createdAt:'2026-12-07T00:00:00Z',inStory:false,inPhone:false};
    await assets.save(asset,{...window.__igLocalLink,chapterId:'chapter-b'});
    window.__igLocalGenerate=0;
    const gen=window.BAOImageGeneration;
    window.BAOImageGeneration={...gen,attach:()=>{window.__igLocalGenerate++;}};
  },{OPEN,CLOSE});
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-notification').filter({hasText:'有新的限時動態'}).click();
  await expect(page.locator('.bp-ig-photo-description')).toHaveText('遠處的一盞街燈');
  await expect(page.getByRole('button',{name:'生成限動照片'})).toBeVisible();
  await expect(page.locator('.bp-ig-photo-image')).toHaveCount(0);
  await page.evaluate(async()=>{await BAOImageAssets.save(window.__igLocalAsset,window.__igLocalLink);});
  await page.getByRole('button',{name:'返回動態'}).click();
  await page.getByRole('button',{name:'林曼的限時動態',exact:true}).click();
  await expect(page.locator('.bp-ig-photo-image.bp-ig-photo-ready')).toBeVisible();
  await expect(page.locator('.bp-ig-photo-description')).toBeHidden();
  await expect(page.getByRole('button',{name:'生成限動照片'})).toHaveCount(0);
  expect(await page.evaluate(()=>window.__igLocalGenerate)).toBe(0);
  expect(await page.locator('.bp-ig-photo-image').evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight,local:img.src.startsWith('blob:')}))).toEqual({width:32,height:48,local:true});
  await page.screenshot({path:'test-results/phone-ig-photo-saved-390.png'});
  await expect(page.getByRole('textbox',{name:'限動私人回覆'})).toBeVisible();
});

test('public Instagram post opens separately from same-ID story and preserves unread boundaries',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  const prompt=await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','繼續故事');
    const base={id:'same',authorId:'林曼',authorName:'林曼',visibility:'public'};
    const story={...base,text:'未讀的限動',quote:'林曼公開發布限時動態。'};
    const post={...base,text:'今天的街景貼文',quote:'林曼公開發布貼文。',time:'21:20'};
    Chat.add('assistant',story.quote+post.quote+OPEN+JSON.stringify({igStories:[story],igPosts:[post]})+CLOSE);
    App.saveStory(false);return App.buildSystemPrompt();
  },{OPEN,CLOSE});
  expect(prompt).not.toContain('今天的街景貼文');
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-notification').filter({hasText:'有新的 Instagram 貼文'}).click();
  await expect(page.locator('.bp-ig-post-text')).toHaveText('今天的街景貼文');
  await expect(page.locator('.bp-ig-story-progress')).toHaveCount(0);
  expect(await page.evaluate(()=>GameState.current.phoneUI.notifications.filter(n=>!n.read).map(n=>n.targetId))).toEqual(['same']);
  const after=await page.evaluate(()=>App.buildSystemPrompt());
  expect(after).toContain('今天的街景貼文');expect(after).not.toContain('未讀的限動');
  await page.screenshot({path:'test-results/phone-ig-post-390.png'});
  await page.locator('.bp-ig-post-detail .bp-app-header button').first().click();
  await expect(page.locator('.bp-ig-post-entry')).toHaveCount(1);
  await expect(page.locator('.bp-ig-unread')).toHaveCount(1);
  await page.screenshot({path:'test-results/phone-ig-feed-390.png'});
  await page.locator('.bp-ig-story-entry').click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('未讀的限動');
});

test('friend requests stay on the existing phone and only explicit choices establish a contact',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','我與兩位新朋友交換聯絡方式。');
    const rows=[{id:'friend-a',name:'阿青',quote:'阿青向你發出好友申請。',time:'18:20'},{id:'friend-b',name:'阿禾',quote:'阿禾向你發出好友申請。',time:'18:21'}];
    Chat.add('assistant',rows.map(r=>r.quote).join('')+OPEN+JSON.stringify({friendRequests:rows,contacts:[{id:'friend-a',name:'阿青'}]})+CLOSE);
    App.saveStory(false);
    window.__friendSends=[];
    App.sendMessage=async(_ticket,phoneTurn)=>{
      const input=document.getElementById('user-input'),content=phoneTurn?.text||input.value;if(!phoneTurn)input.value='';
      window.__friendSends.push(content);
      Chat.add('user',content);Chat.add('assistant','手機上的選擇已完成。');App.saveStory(false);
    };
  },{OPEN,CLOSE});
  expect(await page.evaluate(()=>GameState.current.phoneUI.contacts.some(c=>c.id==='friend-a'))).toBe(false);
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-notification').filter({hasText:'收到新的好友申請'})).toHaveCount(2);
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await expect(page.getByRole('button',{name:'查看 阿青 的好友申請'})).toBeVisible();
  await expect(page.getByRole('button',{name:'查看 阿禾 的好友申請'})).toBeVisible();
  await page.screenshot({path:'test-results/phone-friend-requests-390.png'});
  await page.getByRole('button',{name:'查看 阿青 的好友申請'}).click();
  await expect(page.locator('.bp-friend-request-detail')).toContainText('阿青');
  for(const [width,height] of [[320,568],[390,844]]){
    await page.setViewportSize({width,height});
    await expect(page.getByRole('button',{name:'接受',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'拒絕',exact:true})).toBeVisible();
    await page.screenshot({path:'test-results/phone-friend-request-'+width+'.png'});
  }
  expect(await page.evaluate(()=>window.__friendSends.length)).toBe(0);
  await page.getByRole('button',{name:'接受',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>GameState.current.phoneUI.contacts.some(c=>c.id==='friend-a'))).toBe(true);
  expect(await page.evaluate(()=>GameState.current.phoneUI.threads.find(t=>t.id==='friend-chat-friend-a').messages.length)).toBe(0);
  await page.locator('#bao-phone-launch').click();
  await page.locator('.bp-notification').filter({hasText:'收到新的好友申請'}).click();
  await expect(page.locator('.bp-friend-request-detail')).toContainText('阿禾');
  await page.getByRole('button',{name:'拒絕',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>GameState.current.phoneUI.friendDecisions.length)).toBe(2);
  expect(await page.evaluate(()=>GameState.current.phoneUI.contacts.some(c=>c.id==='friend-b'))).toBe(false);
  expect(await page.evaluate(()=>window.__friendSends)).toEqual(['【KakaoTalk｜好友申請】接受「阿青」的好友申請。','【KakaoTalk｜好友申請】拒絕「阿禾」的好友申請。']);
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-notification').filter({hasText:'收到新的好友申請'})).toHaveCount(0);
  await page.locator('.bp-home-handle').click();
  await page.locator('.bp-apps .bp-icon-kakao').click();
  await expect(page.locator('.bp-friend').filter({hasText:'阿青'})).toBeVisible();
  await expect(page.locator('.bp-friend').filter({hasText:'阿禾'})).toHaveCount(0);
});

test('X likes update only the selected control, persist locally and never send a model request',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','繼續故事');
    Chat.add('assistant','林曼發布了貼文。'+OPEN+JSON.stringify({tweets:[{id:'like-post',authorId:'npc-a',authorName:'林曼',authorHandle:'@lin',text:'今日街景',likes:'5'}]})+CLOSE);
    App.saveStory(false);
    window.__likeSends=0;App.sendMessage=()=>{window.__likeSends++;};
  },{OPEN,CLOSE});
  const openX=async()=>{
    await page.locator('#bao-phone-launch').click();
    await page.locator('.bp-home-handle').click();
    await page.locator('.bp-apps .bp-icon-x').click();
  };
  await openX();
  const like=page.locator('[data-phone-action="x-like:like-post"]');
  await expect(like).toHaveAttribute('aria-pressed','false');
  await expect(like).toHaveText('5');
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed','true');
  await expect(like).toHaveText('6');
  await expect(page.locator('[data-phone-action="x-post:like-post"]')).toBeVisible();
  expect(await page.evaluate(()=>window.__likeSends)).toBe(0);
  await page.screenshot({path:'test-results/phone-x-like-390.png'});
  await page.locator('[data-phone-action="close"]').first().click();
  await openX();
  await expect(like).toHaveAttribute('aria-pressed','true');
  await page.evaluate(()=>{window.__realLikeSave=App.saveStory;App.saveStory=()=>false;});
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed','true');
  await page.evaluate(()=>{App.saveStory=window.__realLikeSave;});
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed','false');
  await expect(like).toHaveText('5');
  expect(await page.evaluate(()=>window.__likeSends)).toBe(0);
});

test('X reposts preserve the original author and are reversible without extra requests',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','繼續故事');
    Chat.add('assistant','林曼發布了貼文。'+OPEN+JSON.stringify({tweets:[{id:'repost-test',authorId:'npc-a',authorName:'林曼',authorHandle:'@lin',text:'今日街景',likes:'5',reposts:'3'}]})+CLOSE);
    App.saveStory(false);
    window.__repostSends=0;App.sendMessage=()=>{window.__repostSends++;};
  },{OPEN,CLOSE});
  const openX=async()=>{
    await page.locator('#bao-phone-launch').click();
    await page.locator('.bp-home-handle').click();
    await page.locator('.bp-apps .bp-icon-x').click();
  };
  await openX();
  const control=page.locator('[data-phone-action="x-repost:repost-test"]');
  const like=page.locator('[data-phone-action="x-like:repost-test"]');
  const card=page.locator('.bp-tweet').filter({hasText:'今日街景'});
  await expect(control).toHaveText('3');
  await control.click();
  await expect(control).toHaveAttribute('aria-pressed','true');
  await expect(control).toHaveText('4');
  await expect(card.locator('.bp-x-repost-note')).toBeVisible();
  await expect(card).toContainText('@lin');
  await expect(like).toHaveText('5');
  expect(await page.evaluate(()=>window.__repostSends)).toBe(0);
  await page.screenshot({path:'test-results/phone-x-repost-390.png'});
  await page.locator('[data-phone-action="close"]').first().click();
  await openX();
  await expect(control).toHaveAttribute('aria-pressed','true');
  await control.click();
  await expect(control).toHaveText('3');
  await expect(card.locator('.bp-x-repost-note')).toBeHidden();
  expect(await page.evaluate(()=>window.__repostSends)).toBe(0);
});

test('selected Instagram publications only reach the named phone owner',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','繼續故事');
    const base={authorId:'林曼',authorName:'林曼',visibility:'selected'};
    const own={...base,id:'own-selected',audience:{owner:'小夏',npcIds:[]},text:'只給小夏看的動態',quote:'林曼發布限時動態，僅小夏可見。'};
    const other={...base,id:'other-selected',audience:{owner:'另一人',npcIds:[]},text:'不可顯示的私密內容',quote:'林曼發布限時動態，僅另一人可見。'};
    Chat.add('assistant',own.quote+other.quote+OPEN+JSON.stringify({igStories:[own,other]})+CLOSE);
    App.saveStory(false);
  },{OPEN,CLOSE});
  expect(await page.evaluate(()=>GameState.current.phoneUI.igStories.map(row=>row.id))).toEqual(['own-selected']);
  await page.locator('#bao-phone-launch').click();
  await expect(page.locator('.bp-notification').filter({hasText:'有新的限時動態'})).toHaveCount(1);
  await page.locator('.bp-notification').filter({hasText:'有新的限時動態'}).click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('只給小夏看的動態');
  await expect(page.locator('.bp-ig-audience')).toHaveText('指定對象可見');
  await expect(page.locator('#bao-phone-stage')).not.toContainText('不可顯示的私密內容');
  expect(await page.evaluate(()=>App.buildSystemPrompt())).not.toContain('只給小夏看的動態');
  await page.screenshot({path:'test-results/phone-ig-selected-390.png'});
});

test('Instagram public comments use the existing story action and remain on the exact post',async({page})=>{
 await page.setViewportSize({width:390,height:844});await ready(page);
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續故事');
   const row={id:'comment-post',authorId:'林曼',authorName:'林曼',visibility:'public',text:'街景',quote:'林曼公開發布貼文。'};
   Chat.add('assistant',row.quote+OPEN+JSON.stringify({igPosts:[row]})+CLOSE);App.saveStory(false);
   window.__igCommentSends=0;
   App.sendMessage=async(_ticket,phoneTurn)=>{const input=document.getElementById('user-input'),content=phoneTurn?.text||input.value;if(!phoneTurn)input.value='';window.__igCommentSends++;Chat.add('user',content);Chat.add('assistant','她看見了留言。');App.saveStory(false);};
 },{OPEN,CLOSE});
 await page.locator('#bao-phone-launch').click();
 await page.locator('.bp-notification').filter({hasText:'有新的 Instagram 貼文'}).click();
 await page.getByRole('textbox',{name:'公開貼文留言'}).fill('好漂亮');
 expect(await page.evaluate(()=>window.__igCommentSends)).toBe(0);
 await page.getByRole('button',{name:'發送公開留言'}).click();
 await expect.poll(()=>page.evaluate(()=>GameState.current.phoneUI.igComments?.[0]?.text)).toBe('好漂亮');
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-instagram').click();
 await page.locator('.bp-ig-post-entry').click();
 await expect(page.locator('.bp-ig-comment')).toContainText('好漂亮');
 expect(await page.evaluate(()=>window.__igCommentSends)).toBe(1);
 await page.screenshot({path:'test-results/phone-ig-comment-390.png'});
});

test('NPC comments reach the existing public post through normal story turns',async({page})=>{
 await page.setViewportSize({width:390,height:844});await ready(page);
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續故事');
   const post={id:'npc-comment-post',authorId:'林曼',authorName:'林曼',visibility:'public',text:'街景',quote:'林曼公開發布貼文。'};
   Chat.add('assistant',post.quote+OPEN+JSON.stringify({igPosts:[post]})+CLOSE);
   Chat.add('user','繼續散步');
   const row={id:'npc-reply-a',postId:post.id,authorId:'林曼',authorName:'林曼',text:'今天的天氣真好',quote:'林曼在林曼的公開貼文留言。'};
   Chat.add('assistant',row.quote+OPEN+JSON.stringify({igNpcComments:[row]})+CLOSE);App.saveStory(false);
   window.__npcCommentSends=0;App.sendMessage=()=>{window.__npcCommentSends++;};
 },{OPEN,CLOSE});
 await page.locator('#bao-phone-launch').click();
 await page.locator('.bp-notification').filter({hasText:'Instagram 有新留言'}).click();
 await expect(page.locator('.bp-ig-comment')).toContainText('今天的天氣真好');
 await expect(page.locator('.bp-ig-comment')).toContainText('林曼');
 await expect(page.getByRole('textbox',{name:'公開貼文留言'})).toBeVisible();
 expect(await page.evaluate(()=>window.__npcCommentSends)).toBe(0);
 await page.screenshot({path:'test-results/phone-ig-npc-comment-390.png'});
});

test('incoming calls notify without interrupting the story and reuse the existing voice dialog',async({page})=>{
 await page.setViewportSize({width:390,height:844});await ready(page);
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續散步。');
   const row={id:'call-a',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
   Chat.add('assistant',row.quote+OPEN+JSON.stringify({incomingCalls:[row,{...row,id:'call-b',time:'18:21'}]})+CLOSE);App.saveStory(false);
   window.__callSends=0;App.sendMessage=()=>{window.__callSends++;};
 },{OPEN,CLOSE});
 await expect(page.locator('dialog.yoru-voice-call[open]')).toHaveCount(0);
 await page.locator('#bao-phone-launch').click();
 await expect(page.locator('.bp-notification').filter({hasText:'林曼 來電'})).toHaveCount(2);
 await page.locator('.bp-notification').filter({hasText:'林曼 來電'}).first().click();
 await expect(page.locator('.bp-incoming-call')).toContainText('林曼');
 await expect(page.getByRole('button',{name:'接聽',exact:true})).toBeVisible();
 for(const [width,height] of [[320,568],[390,844],[1280,800]]){
   await page.setViewportSize({width,height});
   await expect(page.getByRole('button',{name:'拒接',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'接聽',exact:true})).toBeVisible();
   await page.screenshot({path:'test-results/phone-incoming-call-'+width+'.png'});
 }
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'稍後處理'}).click();
 await expect(page.locator('.bp-incoming-history')).toHaveCount(2);
 await page.locator('.bp-incoming-history').first().click();
 await page.getByRole('button',{name:'拒接',exact:true}).click();
 await expect(page.locator('.bp-incoming-history').filter({hasText:'已拒接'})).toHaveCount(1);
 await page.locator('.bp-incoming-history').filter({hasText:'待接來電'}).click();
 await page.getByRole('button',{name:'接聽',exact:true}).click();
 await expect(page.locator('dialog.yoru-voice-call[open]')).toBeVisible();
 expect(await page.evaluate(()=>window.__callSends)).toBe(0);
 expect(await page.evaluate(()=>GameState.current.phoneInteractions.incomingChoices.length)).toBe(2);
});

test('callback from a resolved incoming call preserves its original outcome and opens only the existing voice dialog',async({page})=>{
 await page.setViewportSize({width:390,height:844});await ready(page);
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續散步。');
   const row={id:'callback-a',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
   Chat.add('assistant',row.quote+OPEN+JSON.stringify({incomingCalls:[row]})+CLOSE);App.saveStory(false);
   window.__callbackSends=0;App.sendMessage=()=>{window.__callbackSends++;};
 },{OPEN,CLOSE});
 await page.locator('#bao-phone-launch').click();
 await page.locator('.bp-notification').filter({hasText:'林曼 來電'}).click();
 await expect(page.getByRole('button',{name:'回撥',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'拒接',exact:true}).click();
 await page.locator('.bp-incoming-history').filter({hasText:'已拒接'}).click();
 await expect(page.getByRole('button',{name:'回撥',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'接聽',exact:true})).toHaveCount(0);
 for(const [width,height] of [[320,568],[390,844]]){
   await page.setViewportSize({width,height});
   await expect(page.getByRole('button',{name:'回撥',exact:true})).toBeVisible();
   await page.screenshot({path:'test-results/phone-incoming-callback-'+width+'.png'});
 }
 const before=await page.evaluate(()=>JSON.stringify(GameState.current.phoneInteractions.incomingChoices));
 await page.getByRole('button',{name:'回撥',exact:true}).click();
 await expect(page.locator('dialog.yoru-voice-call[open]')).toBeVisible();
 expect(await page.evaluate(()=>JSON.stringify(GameState.current.phoneInteractions.incomingChoices))).toBe(before);
 expect(await page.evaluate(()=>window.__callbackSends)).toBe(0);
});

test('a missed call follows explicit story evidence, retains a notice and offers callback',async({page})=>{
 await page.setViewportSize({width:390,height:844});await ready(page);
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續散步。');
   const call={id:'missed-a',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
   Chat.add('assistant',call.quote+OPEN+JSON.stringify({incomingCalls:[call]})+CLOSE);App.saveStory(false);
   window.__missedSends=0;App.sendMessage=()=>{window.__missedSends++;};
 },{OPEN,CLOSE});
 await page.locator('#bao-phone-launch').click();
 await page.locator('.bp-notification').filter({hasText:'林曼 來電'}).click();
 await page.getByRole('button',{name:'稍後處理'}).click();
 await expect(page.locator('.bp-incoming-history')).toContainText('待接來電');
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續走路。');
   const missed={id:'missed-a',quote:'林曼打給小夏的電話無人接聽，響鈴結束。'};
   Chat.add('assistant',missed.quote+OPEN+JSON.stringify({missedIncoming:[missed]})+CLOSE);App.saveStory(false);
 },{OPEN,CLOSE});
 await expect(page.locator('.bp-incoming-history')).toContainText('未接來電');
 await page.locator('[data-phone-action="close"]').first().click();
 await page.locator('#bao-phone-launch').click();
 await expect(page.locator('.bp-notification').filter({hasText:'林曼 未接來電'})).toHaveCount(1);
 await page.locator('.bp-notification').filter({hasText:'林曼 未接來電'}).click();
 await expect(page.getByRole('button',{name:'接聽',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'回撥',exact:true})).toBeVisible();
 await expect(page.locator('.bp-incoming-call')).toContainText('未接來電');
 await page.screenshot({path:'test-results/phone-missed-call-390.png'});
 expect(await page.evaluate(()=>window.__missedSends)).toBe(0);
});

test('optional voicemail is visible on the missed call and never plays automatically',async({page})=>{
 await page.setViewportSize({width:390,height:844});await ready(page);
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續散步。');
   const call={id:'voice-a',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
   Chat.add('assistant',call.quote+OPEN+JSON.stringify({incomingCalls:[call]})+CLOSE);
   Chat.add('user','繼續走路。');
   const missed={id:call.id,quote:'林曼打給小夏的電話無人接聽，留下語音留言。',voicemail:'晚點見。'};
   Chat.add('assistant',missed.quote+OPEN+JSON.stringify({missedIncoming:[missed]})+CLOSE);App.saveStory(false);
   window.__voicemailPlays=[];window.__voicemailStops=0;
   window.BAOStoryVoice={...window.BAOStoryVoice,playPhoneMessage:args=>{
     window.__voicemailPlays.push({text:args.text,senderId:args.senderId,valid:args.active(),voiceMessage:args.voiceMessage});args.onPlaybackState(true);
     return ()=>{window.__voicemailStops++;};
   }};
 },{OPEN,CLOSE});
 await page.locator('#bao-phone-launch').click();
 await page.locator('.bp-notification').filter({hasText:'林曼 未接來電'}).click();
 const card=page.locator('.bp-incoming-voicemail');
 await expect(card).toBeVisible();
 await expect(card.getByText('晚點見。',{exact:true})).toBeHidden();
 expect(await page.evaluate(()=>window.__voicemailPlays.length)).toBe(0);
 await card.getByText('查看留言文字').click();
 await expect(card.getByText('晚點見。',{exact:true})).toBeVisible();
 for(const [width,height] of [[320,568],[390,844]]){
   await page.setViewportSize({width,height});
   const detail=page.locator('.bp-incoming-call');
   const avatar=detail.locator('.bp-incoming-avatar');
   const play=card.getByRole('button',{name:'播放語音',exact:true}),stop=card.getByRole('button',{name:'停止播放',exact:true});
   await detail.evaluate(node=>{node.scrollTop=0;});
   await expect(avatar).toBeInViewport({ratio:1});
   await page.screenshot({path:'test-results/phone-voicemail-'+width+'.png'});
   await card.locator('.bp-voice-read-controls').evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
   await expect(play).toBeInViewport({ratio:1});
   await expect(stop).toBeInViewport({ratio:1});
   const bounds=await detail.evaluate(node=>{
     const rect=node.getBoundingClientRect(),controls=[...node.querySelectorAll('.bp-voice-read-controls button')];
     return {count:controls.length,allReachable:controls.every(c=>{const r=c.getBoundingClientRect();return r.top>=rect.top+2&&r.bottom<=rect.bottom-2&&r.left>=rect.left-1&&r.right<=rect.right+1&&r.height>=44;})};
   });
   expect(bounds).toEqual({count:2,allReachable:true});
   await page.screenshot({path:'test-results/phone-voicemail-controls-'+width+'.png'});
 }
 await card.getByRole('button',{name:'播放語音',exact:true}).click();
 expect(await page.evaluate(()=>window.__voicemailPlays)).toEqual([{text:'晚點見。',senderId:'林曼',valid:true,voiceMessage:true}]);
 await card.getByRole('button',{name:'停止播放',exact:true}).click();
 expect(await page.evaluate(()=>window.__voicemailStops)).toBe(1);
 await card.getByRole('button',{name:'播放語音',exact:true}).click();
 await page.locator('[data-phone-action="close"]').first().click();
 expect(await page.evaluate(()=>window.__voicemailStops)).toBe(2);
});

test('mixed Instagram comments stay in story order across phone reopening',async({page})=>{
 await page.setViewportSize({width:390,height:844});await ready(page);
 await page.evaluate(({OPEN,CLOSE})=>{
   Chat.add('user','繼續故事');
   const post={id:'order-post',authorId:'林曼',authorName:'林曼',visibility:'public',text:'街景',quote:'林曼公開發布貼文。'};
   Chat.add('assistant',post.quote+OPEN+JSON.stringify({igPosts:[post]})+CLOSE);
   Chat.add('user','繼續走路');
   const first={id:'first-comment',postId:post.id,authorId:'林曼',authorName:'林曼',text:'第一則留言',quote:'林曼在林曼的公開貼文留言。'};
   Chat.add('assistant',first.quote+OPEN+JSON.stringify({igNpcComments:[first]})+CLOSE);App.saveStory(false);
   window.__orderSends=0;
   App.sendMessage=async(_ticket,phoneTurn)=>{const input=document.getElementById('user-input'),content=phoneTurn?.text||input.value;if(!phoneTurn)input.value='';window.__orderSends++;Chat.add('user',content);const next={...first,id:'last-comment',text:'第三則留言'};Chat.add('assistant',next.quote+OPEN+JSON.stringify({igNpcComments:[next]})+CLOSE);App.saveStory(false);};
 },{OPEN,CLOSE});
 await page.locator('#bao-phone-launch').click();
 await page.locator('.bp-notification').filter({hasText:'Instagram 有新留言'}).click();
 await expect(page.locator('.bp-ig-comment p')).toHaveText(['第一則留言']);
 await page.getByRole('textbox',{name:'公開貼文留言'}).fill('第二則留言');
 await page.getByRole('button',{name:'發送公開留言'}).click();
 await expect.poll(()=>page.evaluate(()=>GameState.current.phoneUI.igCommentOrder?.length)).toBe(3);
 await page.locator('#bao-phone-launch').click();await page.locator('.bp-home-handle').click();await page.locator('.bp-apps .bp-icon-instagram').click();
 await page.locator('.bp-ig-post-entry').click();
 await expect(page.locator('.bp-ig-comment p')).toHaveText(['第一則留言','第二則留言','第三則留言']);
 expect(await page.evaluate(()=>window.__orderSends)).toBe(1);
 await page.screenshot({path:'test-results/phone-ig-comment-order-390.png'});
});

test('independent phone activities coexist during an ordinary story turn',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({...App.activeCharacter.phone_ui,
      contacts:[{id:'qing',name:'阿青'}],
      threads:[{id:'qing-chat',name:'阿青',participants:['qing'],messages:[]}]});
    App.renderChatShell(false);
    GameState.current.time='18:20';
    window.__mixedPhoneSends=0;
    App.sendMessage=()=>{window.__mixedPhoneSends++;};
    Chat.add('user','我和另一位朋友繼續吃晚餐。');
    const story={id:'mixed-story',authorId:'qing',authorName:'阿青',visibility:'public',text:'今天的海景',quote:'阿青公開發布限時動態。'};
    const hidden={...story,id:'mixed-hidden',visibility:'selected',audience:{owner:'其他人',npcIds:[]},text:'未授權的動態',quote:'阿青發布限時動態，僅其他人可見。'};
    const call={id:'mixed-call',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
    const friend={id:'mixed-friend',name:'阿禾',quote:'阿禾向你發出好友申請。',time:'18:20'};
    Chat.add('assistant','晚餐繼續進行。'+[story,hidden,call,friend].map(row=>row.quote).join('')+OPEN+JSON.stringify({
      igStories:[story,hidden],incomingCalls:[call],friendRequests:[friend],
      threads:[{id:'qing-chat',messages:[{senderId:'qing',text:'明天再聊。',time:'18:20'}]}]
    })+CLOSE);
    App.saveStory(false);
  },{OPEN,CLOSE});
  const pending=()=>page.evaluate(()=>BAOPhoneStoryCore.notifications(GameState.current.phoneUI).filter(row=>!row.read).map(row=>row.targetId).sort());
  expect(await pending()).toEqual(['friend-request:mixed-friend','incoming:mixed-call','mixed-story','qing-chat']);
  expect(await page.evaluate(()=>GameState.current.phoneUI.igStories.map(row=>row.id))).toEqual(['mixed-story']);
  expect(await page.evaluate(()=>App.buildSystemPrompt())).not.toContain('未授權的動態');
  await expect(page.locator('dialog.yoru-voice-call[open]')).toHaveCount(0);
  await expect(page.locator('#bao-phone-stage')).toHaveCount(0);
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','4');
  await page.locator('#user-input').fill('尚未送出的晚餐行動');
  const open=async()=>{
    await page.locator('#bao-phone-launch').click();
    if(await page.locator('.bp-thread').isVisible()){
      await page.locator('.bp-home-handle').click();
      await page.locator('[data-phone-action="notifications"]').click();
    }
  };
  const close=()=>page.locator('[data-phone-action="close"]').first().click();
  await open();
  await expect(page.locator('.bp-notification')).toHaveCount(4);
  await page.screenshot({path:'test-results/phone-mixed-notices-390.png',animations:'disabled'});
  await page.locator('.bp-notification').filter({hasText:'有新的限時動態'}).click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('今天的海景');
  expect(await pending()).toEqual(['friend-request:mixed-friend','incoming:mixed-call','qing-chat']);
  await close();
  await expect(page.locator('#user-input')).toHaveValue('尚未送出的晚餐行動');
  await open();
  await expect(page.locator('.bp-notification')).toHaveCount(3);
  await page.locator('.bp-notification').filter({hasText:'傳來一則文字訊息'}).click();
  await expect(page.locator('.bp-thread')).toContainText('明天再聊。');
  expect(await pending()).toEqual(['friend-request:mixed-friend','incoming:mixed-call']);
  await close();
  await open();
  await page.locator('.bp-notification').filter({hasText:'收到新的好友申請'}).click();
  await expect(page.locator('.bp-friend-request-detail')).toContainText('阿禾');
  expect(await pending()).toEqual(['incoming:mixed-call']);
  expect(await page.evaluate(()=>(GameState.current.phoneUI.contacts||[]).some(c=>c.id==='mixed-friend'))).toBe(false);
  await close();
  await open();
  await page.locator('.bp-notification').filter({hasText:'林曼 來電'}).click();
  await expect(page.getByRole('button',{name:'接聽',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'稍後處理'}).click();
  await expect(page.locator('.bp-incoming-history')).toContainText('待接來電');
  await close();
  await expect(page.locator('#user-input')).toHaveValue('尚未送出的晚餐行動');
  await expect(page.locator('dialog.yoru-voice-call[open]')).toHaveCount(0);
  expect(await pending()).toEqual(['incoming:mixed-call']);
  expect(await page.evaluate(()=>({sends:window.__mixedPhoneSends,choices:GameState.current.phoneInteractions?.incomingChoices||[],friends:GameState.current.phoneUI.friendDecisions||[]}))).toEqual({sends:0,choices:[],friends:[]});
  const saved=await page.evaluate(()=>Storage.loadStory());
  await page.evaluate(saved=>{Storage.restoreStory(saved);App.renderChatShell(false);App.showView('chat');},saved);
  await expect(page.locator('#bao-phone-launch')).toHaveAttribute('data-unread','1');
  await open();
  await expect(page.locator('.bp-notification')).toHaveCount(1);
  await expect(page.locator('.bp-notification')).toContainText('林曼 來電');
});

test('rebuilt Instagram publications retain read state only for the same content',async({page})=>{
  await page.setViewportSize({width:390,height:844});await ready(page);
  await page.evaluate(({OPEN,CLOSE})=>{
    Chat.add('user','繼續故事。');
    const story={id:'revision-social',authorId:'林曼',authorName:'林曼',visibility:'public',text:'原本的限動',quote:'林曼公開發布限時動態照片。',photoDescription:'原本的海景'};
    const post={...story,text:'原本的貼文',quote:'林曼公開發布貼文。'};delete post.photoDescription;
    const message=Chat.add('assistant',story.quote+post.quote+OPEN+JSON.stringify({igStories:[story],igPosts:[post]})+CLOSE);
    window.__publicationHistory={id:message.id,role:'assistant',revisionBase:{state:{}},phonePatch:structuredClone(message.phonePatch)};
    App.saveStory(false);
    window.__revisionSends=0;App.sendMessage=()=>{window.__revisionSends++;};
  },{OPEN,CLOSE});
  const open=()=>page.locator('#bao-phone-launch').click();
  const close=()=>page.locator('[data-phone-action="close"]').first().click();
  await open();
  await page.locator('.bp-notification').filter({hasText:'有新的限時動態'}).click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('原本的限動');
  await close();await open();
  await page.locator('.bp-notification').filter({hasText:'有新的 Instagram 貼文'}).click();
  await expect(page.locator('.bp-ig-post-detail')).toContainText('原本的貼文');
  await close();
  const result=await page.evaluate(()=>{
    const state=GameState.current,Bridge=BAOPhoneStoryBridge,Core=BAOPhoneStoryCore;
    const entry=window.__publicationHistory;
    const unread=()=>Core.notifications(state.phoneUI).filter(n=>!n.read).map(n=>n.targetId).sort();
    const unchanged=Bridge.rebuildFromHistory(state,[entry]);
    const preserved=unread();
    const revised=structuredClone(entry);
    revised.phonePatch.igStories[0].text='更新的限動';
    revised.phonePatch.igPosts[0].text='更新的貼文';
    const rebuilt=Bridge.rebuildFromHistory(state,[revised]);
    const pending=unread(),prompt=App.buildSystemPrompt();
    App.saveStory(false);BAOPhoneUI.refreshFromState();
    return {unchanged,preserved,rebuilt,pending,prompt};
  });
  expect(result.unchanged).toEqual({applied:true,unconfirmed:false});
  expect(result.preserved).toEqual([]);
  expect(result.rebuilt).toEqual({applied:true,unconfirmed:false});
  expect(result.pending).toEqual(['post:revision-social','revision-social']);
  expect(result.prompt).not.toContain('更新的限動');
  expect(result.prompt).not.toContain('更新的貼文');
  await open();
  await expect(page.locator('.bp-notification')).toHaveCount(2);
  await page.screenshot({path:'test-results/phone-revised-publications-390.png',animations:'disabled'});
  await page.locator('.bp-notification').filter({hasText:'有新的限時動態'}).click();
  await expect(page.locator('.bp-ig-story-text')).toHaveText('更新的限動');
  expect(await page.evaluate(()=>App.buildSystemPrompt())).toContain('更新的限動');
  expect(await page.evaluate(()=>App.buildSystemPrompt())).not.toContain('更新的貼文');
  expect(await page.evaluate(()=>window.__revisionSends)).toBe(0);
});

test.describe('Instagram notification navigation',()=>{
  test.use({hasTouch:true});
  test('public Instagram notifications distinguish publishers without revealing content or private audiences',async({page})=>{
    await page.setViewportSize({width:320,height:568});await ready(page);
    await page.evaluate(({OPEN,CLOSE})=>{
      App.activeCharacter.phone_ui=BAOPhoneUICore.normalize({...App.activeCharacter.phone_ui,
        contacts:[{id:'qing',name:'阿青'}]});
      App.renderChatShell(false);
      const a={id:'notice-lin',authorId:'林曼',authorName:'林曼',visibility:'public',text:'海邊的風景',quote:'林曼公開發布限時動態。'};
      const b={id:'notice-qing',authorId:'qing',authorName:'阿青',visibility:'public',text:'咖啡店的風景',quote:'阿青公開發布限時動態。'};
      Chat.add('user','我繼續散步。');
      Chat.add('assistant',a.quote+b.quote+OPEN+JSON.stringify({igStories:[a,b]})+CLOSE);
      const post={...b,id:'notice-post',text:'公開貼文正文',quote:'阿青公開發布貼文。'};
      const privateStory={...b,id:'notice-selected',visibility:'selected',audience:{owner:'小夏',npcIds:[]},text:'只給小夏看的文字',quote:'阿青發布限時動態，僅小夏可見。'};
      Chat.add('user','繼續走。');
      Chat.add('assistant',post.quote+privateStory.quote+OPEN+JSON.stringify({igStories:[privateStory],igPosts:[post]})+CLOSE);
      App.saveStory(false);
      window.__noticeSends=0;App.sendMessage=()=>{window.__noticeSends++;};
    },{OPEN,CLOSE});
    await page.locator('#bao-phone-launch').click();
    const list=page.getByRole('region',{name:'手機新動態'});
    const notices=list.locator('.bp-notification');
    await expect(notices).toHaveCount(4);
    await expect(notices.filter({hasText:'林曼 有新的限時動態'})).toHaveCount(1);
    await expect(notices.filter({hasText:'阿青 有新的限時動態'})).toHaveCount(1);
    await expect(notices.filter({hasText:'阿青 有新的 Instagram 貼文'})).toHaveCount(1);
    await expect(notices.filter({hasText:'有新的限時動態'}).filter({hasNotText:/林曼|阿青/})).toHaveCount(1);
    await expect(list).not.toContainText(/海邊的風景|咖啡店的風景|公開貼文正文|只給小夏看的文字/);
    for(const [width,height] of [[320,568],[360,740],[390,844],[430,932],[1280,800]]){
      await page.setViewportSize({width,height});
      expect(await list.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      expect(await notices.evaluateAll(rows=>rows.every(row=>row.getBoundingClientRect().height>=44))).toBe(true);
      await page.screenshot({path:'test-results/phone-public-notice-publisher-'+width+'.png',animations:'disabled'});
    }
    await page.setViewportSize({width:320,height:568});
    await notices.filter({hasText:'阿青 有新的限時動態'}).tap();
    await expect(page.locator('.bp-ig-story-text')).toHaveText('咖啡店的風景');
    const read=()=>page.evaluate(()=>BAOPhoneStoryCore.notifications(GameState.current.phoneUI).filter(n=>n.read).map(n=>n.targetId));
    expect(await read()).toEqual(['notice-qing']);
    await page.goBack();
    await expect(page.locator('.bp-ig-home')).toBeVisible();
    await page.locator('.bp-home-handle').tap();
    await page.getByRole('button',{name:'查看新動態 · 3'}).tap();
    await expect(notices).toHaveCount(3);
    await expect(notices.filter({hasText:'有新的限時動態'}).filter({hasNotText:/林曼|阿青/})).toHaveCount(1);
    await expect(list).not.toContainText(/海邊的風景|公開貼文正文|只給小夏看的文字/);
    await notices.filter({hasText:'阿青 有新的 Instagram 貼文'}).press('Enter');
    await expect(page.locator('.bp-ig-post-text')).toHaveText('公開貼文正文');
    expect((await read()).sort()).toEqual(['notice-qing','post:notice-post']);
    await page.keyboard.press('Escape');
    await expect(page.locator('.bao-phone-overlay')).toHaveCount(0);
    expect(await page.evaluate(()=>window.__noticeSends)).toBe(0);
  });
});

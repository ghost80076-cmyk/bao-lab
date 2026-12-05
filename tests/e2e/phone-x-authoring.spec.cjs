const {test,expect}=require('@playwright/test');

test('studio X form creates multi-author posts, replies and retains old data on export',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('[name=name]').fill('校慶社群');
  await page.locator('[name=id]').fill('x-posts-e2e');
  await page.locator('[name=system_prompt]').fill('校園群像設定');
  await page.locator('[name=greeting]').fill('校慶開始。');
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('.studio-phone-raw > summary').click();
  await page.locator('[name=phone_ui_json]').fill(JSON.stringify({
    userName:'玩家',tweets:['既有舊貼文'],weather:{place:'基隆'}
  }));
  await page.locator('[data-phone-x-author]').fill('目擊同學');
  await page.locator('[data-phone-x-handle]').fill('@witness');
  await page.locator('[data-phone-x-text]').fill('舞台上有爭執。');
  await page.getByText('資訊來源與世界事件（選填）',{exact:true}).click();
  await page.locator('[data-phone-x-source]').selectOption('witness');
  await page.locator('[data-phone-x-event]').fill('festival-1');
  await page.locator('[data-phone-add-x-post]').click();
  const first=await page.evaluate(()=>JSON.parse(document.querySelector('[name=phone_ui_json]').value).tweets[1]);
  expect(first).toMatchObject({authorName:'目擊同學',authorHandle:'@witness',sourceKind:'witness',eventId:'festival-1'});
  await page.locator('[data-phone-x-author]').fill('另一位學生');
  await page.locator('[data-phone-x-text]').fill('我聽說的不一樣。');
  await page.locator('[data-phone-x-reply]').selectOption(first.id);
  await page.locator('[data-phone-add-x-post]').click();
  await expect(page.locator('[data-phone-x-list] li')).toHaveCount(3);
  const before=await page.evaluate(()=>BAOCharacterStudio.toExport().presentation.phone_ui);
  expect(before.tweets[0].text).toBe('既有舊貼文');
  expect(before.tweets[2].replyTo).toBe(first.id);
  expect(before.weather.place).toBe('基隆');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await page.locator('#studio-save-draft').click();
  await expect(page.locator('#studio-status')).toContainText('草稿已儲存');
  await page.reload();
  await page.waitForFunction(()=>window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('#studio-jump-library').click();
  await page.locator('.studio-draft').filter({hasText:'校慶社群'}).click();
  // Selecting a draft awaits IndexedDB before showCard restores the form.
  await expect(page.locator('[name=id]')).toHaveValue('x-posts-e2e');
  await expect(page.locator('[name=phone_ui_enabled]')).toBeChecked();
  const after=await page.evaluate(()=>BAOCharacterStudio.toExport().presentation.phone_ui);
  expect(after.tweets[2].replyTo).toBe(first.id);
  expect(after.tweets[1].sourceKind).toBe('witness');
});

test('deleting a post also removes descendant replies and related read locks',async({page})=>{
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('.studio-phone-raw > summary').click();
  await page.locator('[name=phone_ui_json]').fill(JSON.stringify({
    userName:'故事主人',tweets:[
      '原有貼文',
      {id:'root-1',authorName:'社團',text:'開場公告'},
      {id:'reply-1',replyTo:'root-1',authorName:'學生',text:'第一層回覆'},
      {id:'reply-2',replyTo:'reply-1',authorName:'朋友',text:'第二層回覆'},
      {id:'root-2',authorName:'校方',text:'其他內容'}
    ],notes:[{id:'keep',title:'備忘錄',text:'保留'}],
    interactions:{version:1,locks:[{target:{app:'x',id:'reply-1'},code:'0427'}],
      events:[{id:'ref-post',when:{action:'read',target:{app:'x',id:'root-1'}},
        unlock:[{app:'x',id:'reply-1'}],notification:'更新'}]}
  }));
  await expect(page.locator('[data-phone-x-list] li')).toHaveCount(5);
  await page.locator('[data-phone-x-list] li').filter({hasText:'開場公告'}).getByRole('button',{name:/移除/}).click();
  const raw=JSON.parse(await page.locator('[name=phone_ui_json]').inputValue());
  expect(raw.tweets.map(item=>typeof item==='string'?item:item.id)).toEqual(['原有貼文','root-2']);
  expect(raw.interactions.locks).toHaveLength(0);
  expect(raw.interactions.events).toHaveLength(0);
  expect(raw.notes).toHaveLength(1);
  const normalized=await page.evaluate(()=>BAOCharacterStudio.toExport().presentation.phone_ui);
  expect(normalized.tweets.map(tweet=>tweet.text)).toEqual(['原有貼文','其他內容']);
});

test('studio X composer may reply to an existing reply without rewriting earlier posts',async({page})=>{
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('.studio-phone-raw > summary').click();
  await page.locator('[name=phone_ui_json]').fill(JSON.stringify({
    apps:['x'],tweets:[
      {id:'parent',authorName:'社團',text:'原貼文'},
      {id:'comment',replyTo:'parent',authorName:'同學甲',text:'第一層留言'}
    ]
  }));
  await expect(page.locator('[data-phone-x-reply] option[value="comment"]')).toHaveCount(1);
  await page.locator('[data-phone-x-author]').fill('同學乙');
  await page.locator('[data-phone-x-text]').fill('回覆第一層的意見');
  await page.locator('[data-phone-x-reply]').selectOption('comment');
  await page.locator('[data-phone-add-x-post]').click();
  const phone=await page.evaluate(()=>BAOCharacterStudio.toExport().presentation.phone_ui);
  expect(phone.tweets).toHaveLength(3);
  expect(phone.tweets[0].text).toBe('原貼文');
  expect(phone.tweets[1].replyTo).toBe('parent');
  expect(phone.tweets[2]).toMatchObject({authorName:'同學乙',replyTo:'comment',text:'回覆第一層的意見'});
});


test('studio account discovery batches existing hidden posts into one original story clue',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('[name=name]').fill('帳號探索');
  await page.locator('[name=id]').fill('social-discovery-e2e');
  await page.locator('[name=system_prompt]').fill('故事角色擁有自己的生活。');
  await page.locator('[name=greeting]').fill('故事開始。');
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('.studio-phone-raw > summary').click();
  await page.locator('[name=phone_ui_json]').fill(JSON.stringify({
    apps:['x','notes'],tweets:[
      {id:'day',authorId:'npc',authorHandle:'@day',text:'公開生活'},
      {id:'night-1',authorId:'alias',authorHandle:'@night',text:'第一則私密貼文'},
      {id:'night-2',authorId:'alias',authorHandle:'@night',text:'第二則私密貼文'},
      {id:'other',authorId:'other',authorHandle:'@night',text:'不同人物同名帳號'}
    ],notes:[{id:'clue',title:'線索',text:'發現帳號的線索'}],
    weather:{place:'基隆'}
  }));
  await page.getByText('讓裏帳隨故事被發現（選填）',{exact:true}).click();
  await page.locator('[data-phone-discovery-account]').selectOption(JSON.stringify(['alias','@night']));
  await expect(page.locator('[data-phone-discovery-account] option:checked')).toHaveText('@night（2 則）');
  await page.locator('[data-phone-discovery-source]').selectOption('notes|clue');
  await page.locator('[data-phone-add-discovery]').click();
  const raw=await page.locator('[name=phone_ui_json]').inputValue();
  const result=await page.evaluate(()=>{
    const phone=BAOCharacterStudio.toExport().presentation.phone_ui;
    const P=BAOPhoneInteractionCore;
    const before=P.visibleItems(phone,null,'x').map(p=>p.id);
    const opened=P.open(phone,null,{app:'notes',id:'clue'});
    return {before,after:P.visibleItems(phone,opened.progress,'x').map(p=>p.id),
      ok:opened.ok,read:opened.progress.read,phone,errors:P.validate(phone)};
  });
  expect(result.errors).toEqual([]);
  expect(result.before).toEqual(['day','other']);
  expect(result.ok).toBe(true);
  expect(result.after).toEqual(['day','night-1','night-2','other']);
  expect(result.read).not.toContain('x:night-1');
  expect(result.phone.interactions.events).toHaveLength(1);
  expect(result.phone.interactions.locks).toHaveLength(2);
  expect(result.phone.weather.place).toBe('基隆');
  await page.locator('[data-phone-add-discovery]').click();
  expect(await page.locator('[name=phone_ui_json]').inputValue()).toBe(raw);
  await page.screenshot({path:'test-results/studio-account-discovery-390.png'});
  await page.locator('#studio-save-draft').click();
  await expect(page.locator('#studio-status')).toContainText('草稿已儲存');
  await page.reload();
  await page.waitForFunction(()=>window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('#studio-jump-library').click();
  await page.locator('.studio-draft').filter({hasText:'帳號探索'}).click();
  await expect(page.locator('[name=id]')).toHaveValue('social-discovery-e2e');
  expect(await page.evaluate(()=>BAOCharacterStudio.toExport().presentation.phone_ui.interactions)).toEqual(result.phone.interactions);
});

test('Studio ongoing account discovery is an explicit optional choice using the existing event format',async({page})=>{
  await page.goto('/character-studio.html');
  await page.waitForFunction(()=>window.BAOCharacterStudioPhoneBuilder && window.BAOStudioSimpleCreate);
  await page.getByRole('button',{name:'全部欄位'}).click();
  await page.locator('[name=phone_ui_enabled]').check();
  await page.locator('.studio-phone-raw > summary').click();
  await page.locator('[name=phone_ui_json]').fill(JSON.stringify({apps:['x','notes'],tweets:[
    {id:'night',authorId:'alias',authorHandle:'@night',text:'隱藏'}
  ],notes:[{id:'clue',title:'線索',text:'發現'}]}));
  await page.getByText('讓裏帳隨故事被發現（選填）',{exact:true}).click();
  await page.locator('[data-phone-discovery-account]').selectOption(JSON.stringify(['alias','@night']));
  await page.locator('[data-phone-discovery-source]').selectOption('notes|clue');
  await expect(page.locator('[data-phone-discovery-live]')).not.toBeChecked();
  await page.locator('[data-phone-discovery-live]').check();
  await page.locator('[data-phone-add-discovery]').click();
  const raw=JSON.parse(await page.locator('[name=phone_ui_json]').inputValue());
  expect(raw.interactions.events[0].id).toBe('event-discover-account-live');
  expect(raw.interactions.locks[0].hidden).toBe(true);
  expect(await page.evaluate(raw=>BAOPhoneInteractionCore.validate(raw),raw)).toEqual([]);
});

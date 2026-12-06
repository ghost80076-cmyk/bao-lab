const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/phone-player-core.js');
const Phone = require('../js/phone-ui-core.js');

test('legacy stories start without phone and explicit opt-in enables a blank surface', () => {
  const state={time:'23:00'};
  assert.equal(Core.resolve(null,state),null);
  assert.equal(Core.write(state,{version:1,enabled:true,userName:'未知手機',contactName:'同事'}),true);
  const resolved=Core.resolve(null,state);
  assert.equal(resolved.userName,'未知手機');
  assert.equal(resolved.contactName,'同事');
  assert.deepEqual(resolved.chat,[]);
  assert.deepEqual(resolved.tweets,[]);
  assert.equal(state.time,'23:00');
});
test('author defaults survive until a story-specific override changes visibility', () => {
  const card={userName:'作者手機主人',contactName:'作者聯絡人',chat:[{text:'作者訊息'}]};
  const story={};
  assert.equal(Core.resolve(card,story).userName,'作者手機主人');
  assert.equal(Core.write(story,{version:1,enabled:false}),true);
  assert.equal(Core.resolve(card,story),null);
  assert.equal(card.userName,'作者手機主人');
  assert.equal(card.chat[0].text,'作者訊息');
  delete story.phoneSurface;
  assert.equal(Core.resolve(card,story).chat[0].text,'作者訊息');
});
test('player override stays within the owning story and clamps input', () => {
  const author={userName:'預設',contactName:'原始人物',tweets:['作者貼文']};
  const first={};
  const second={};
  Core.write(first,{version:1,enabled:true,userName:'a'.repeat(200),contactName:'陌生人',twitterHandle:'@x'});
  assert.equal(Core.resolve(author,first).userName.length,80);
  assert.equal(Core.resolve(author,first).contactName,'陌生人');
  assert.equal(Core.resolve(author,second).contactName,'原始人物');
  assert.equal(Core.resolve(author,first).tweets[0].text,'作者貼文');
});
test('partial JSON seeds preserve author data while overriding selected fields', () => {
  const author={wallpaper:'https://example.com/bg.png',userName:'原人物',
    chat:[{text:'作者舊訊息'}],tweets:['作者推文'],
    instagram:{callerName:'作者專屬來電人',avatar:'https://example.com/avatar.png'}};
  const state={};
  Core.write(state,{version:1,enabled:true,userName:'新主人',contactName:'新聯絡人',
    data:{tweets:['玩家自訂貼文'],weather:{place:'基隆'},spotify:{playlistName:'玩家歌單'}}});
  const result=Core.resolve(author,state);
  assert.equal(result.userName,'新主人');
  assert.equal(result.weather.place,'基隆');
  assert.equal(result.wallpaper,'https://example.com/bg.png');
  assert.equal(result.chat[0].text,'作者舊訊息');
  assert.equal(result.tweets[0].text,'玩家自訂貼文');
  assert.equal(result.instagram.callerName,'作者專屬來電人');
  assert.equal(result.instagram.avatar,'https://example.com/avatar.png');
  assert.equal(result.spotify.playlistName,'玩家歌單');
  assert.equal(author.tweets[0],'作者推文');
});
test('player-provided HTML is inert text and does not change card defaults', () => {
  const state={};
  Core.write(state,{version:1,enabled:true,userName:'<script>alert(1)</script>',
    data:{chat:[{text:'<img onerror=alert(1)>',from:'them'}],wallpaper:'javascript:alert(1)'}});
  const phone=Core.resolve(null,state);
  assert.equal(phone.userName,'<script>alert(1)</script>');
  assert.equal(phone.chat[0].text,'<img onerror=alert(1)>');
  assert.equal(phone.wallpaper,'');
  assert.equal(Core.read({version:8,enabled:true}),null);
  assert.equal(Core.resolve(null,{phoneSurface:{enabled:true}}),null);
  assert.equal(Phone.normalize(null),null);
});
test('prompt describes only the selected current story and does not assume phone owner', () => {
  const story={};
  Core.write(story,{version:1,enabled:true,userName:'',contactName:'林曼'});
  const prompt=Core.ownerDescription(story,null);
  assert.match(prompt,/手機主人：未指定/);
  assert.match(prompt,/主要聯絡人：林曼/);
  assert.match(prompt,/不得推定是玩家/);
  Core.write(story,{version:1,enabled:false});
  assert.equal(Core.ownerDescription(story,null),'');
});


test('phone context snapshot is bounded, read-aware and never leaks locked or unread content', () => {
  const phone={
    enabled:true,userName:'林曼',apps:['kakao','notes','photos'],
    contacts:[{id:'xia',name:'小夏'},{id:'manman',name:'曼曼'}],
    threads:[{id:'group',name:'今晚去哪？',participants:['xia','manman'],messages:[
      {from:'them',senderId:'xia',text:'我五分鐘後到。',time:'23:41'},
      {from:'me',text:'我已經在門口。',time:'23:42'}
    ]}],
    notes:[
      {id:'memo',title:'碼頭線索',text:'置物櫃的號碼是 0427。'},
      {id:'secret',title:'秘密筆記',text:'這段內容不應該提前進入模型。'},
      {id:'vault',title:'已解鎖保護筆記',text:'即使解鎖，這段機關正文也不應送到 provider。'}
    ],
    photos:[{id:'rain',title:'雨夜碼頭',src:'https://example.com/rain.jpg',caption:'港口只剩一盞燈。'}],
    interactions:{version:1,locks:[
      {target:{app:'notes',id:'secret'},hidden:true},
      {target:{app:'notes',id:'vault'},code:'0427'}
    ]}
  };
  const story={
    phoneInteractions:{version:1,read:['kakao:group','notes:memo','notes:vault','photos:rain'],unlocked:['notes:vault'],fired:[]},
    phoneUI:{version:1,notifications:[
      {id:'n1',app:'kakao',targetId:'group',label:'聊天室有新訊息',read:true},
      {id:'n2',app:'notes',targetId:'memo',label:'筆記已更新',read:true},
      {id:'n3',app:'notes',targetId:'secret',label:'不應顯示',read:false},
      {id:'n4',app:'photos',targetId:'rain',label:'收到新的照片',read:true}
    ]}
  };
  const snapshot=Core.contextSnapshot(story,phone);
  assert.match(snapshot,/【手機近期狀態】/);
  assert.match(snapshot,/小夏：我五分鐘後到/);
  assert.match(snapshot,/林曼：我已經在門口/);
  assert.match(snapshot,/碼頭線索.*置物櫃的號碼是 0427/);
  assert.match(snapshot,/雨夜碼頭.*港口只剩一盞燈/);
  assert.doesNotMatch(snapshot,/秘密筆記/);
  assert.doesNotMatch(snapshot,/不應該提前/);
  assert.doesNotMatch(snapshot,/即使解鎖，這段機關正文也不應送到 provider/);
  assert.equal(snapshot.length < 1800,true);
});

test('unread incoming content stays out of the snapshot while explicit outgoing text remains', () => {
  const phone={
    enabled:true,userName:'玩家',apps:['kakao','notes'],
    contacts:[{id:'xia',name:'小夏'}],
    threads:[{id:'group',name:'群組',participants:['xia'],messages:[
      {from:'them',senderId:'xia',text:'這句還沒被玩家讀到。'},
      {from:'me',text:'玩家明確傳出的文字。'}
    ]}],
    notes:[{id:'memo',title:'未讀筆記',text:'這份筆記也還沒讀。'}]
  };
  const story={phoneUI:{version:1,notifications:[
    {id:'n1',app:'kakao',targetId:'group',label:'聊天室有新訊息',read:false},
    {id:'n2',app:'notes',targetId:'memo',label:'筆記已更新',read:false}
  ]}};
  const snapshot=Core.contextSnapshot(story,phone);
  assert.match(snapshot,/未讀新動態：2/);
  assert.match(snapshot,/玩家明確傳出的文字/);
  assert.doesNotMatch(snapshot,/這句還沒被玩家讀到/);
  assert.doesNotMatch(snapshot,/這份筆記也還沒讀/);
});


test('X context includes only an opened post, not all posts when a notification was read', () => {
  const phone={enabled:true,userName:'手機主人',apps:['x'],
    tweets:[
      {id:'seen',authorName:'目擊者',text:'我親眼看到校慶舞台'},
      {id:'unread',authorName:'路人',text:'不該提前透露的細節'}
    ]};
  const story={phoneUI:{version:1,notifications:[{id:'notice',app:'x',targetId:'',read:true}]}};
  const before=Core.contextSnapshot(story,phone);
  assert.doesNotMatch(before,/我親眼看到校慶舞台/);
  assert.doesNotMatch(before,/不該提前透露的細節/);
  story.phoneInteractions={version:1,read:['x:seen'],unlocked:[],fired:[]};
  const after=Core.contextSnapshot(story,phone);
  assert.match(after,/目擊者：我親眼看到校慶舞台/);
  assert.doesNotMatch(after,/不該提前透露的細節/);
  const meta=Core.ownerDescription(story,phone);
  assert.match(meta,/X 貼文 ID/);
  assert.match(meta,/"id":"seen"/);
  assert.doesNotMatch(meta,/不該提前透露的細節/);
});

test('author-locked X post body remains outside model context even after local unlock', () => {
  const phone={enabled:true,apps:['x'],tweets:[
    {id:'private-tweet',text:'ONLY_LOCAL_SECRET',authorName:'角色'}
  ],interactions:{version:1,locks:[{target:{app:'x',id:'private-tweet'},code:'1234'}]}};
  const story={phoneInteractions:{version:1,read:['x:private-tweet'],unlocked:['x:private-tweet'],fired:[]}};
  const result=Core.ownerDescription(story,phone);
  assert.doesNotMatch(result,/ONLY_LOCAL_SECRET/);
});


test('phone clock projects story time without inventing a calendar or private schedule',()=>{
  const config=Phone.normalize({enabled:true});
  const story={time:'第七天 23:17',worldClock:{tickMinutes:320},npcTimeline:{schedules:[{text:'PRIVATE_SCHEDULE'}]}};
  const before=JSON.stringify(story);
  assert.deepEqual(Core.clockDisplay(config,story),{time:'23:17',date:'第七天 23:17',source:'world'});
  assert.deepEqual(Core.clockDisplay(config,{time:'未設定',worldClock:{tickMinutes:320}}),{time:'—',date:'故事已過 320 分鐘',source:'relative'});
  assert.equal(Core.clockDisplay(config,{}),null);
  assert.equal(Core.clockDisplay({...config,storyTime:'00:05',storyDate:'第八天'},story).time,'23:17');
  assert.equal(Core.clockDisplay({...config,storyTime:'00:05',storyDate:'第八天'},{time:'未設定'}).time,'00:05');
  assert.equal(Core.clockDisplay({...config,storyTime:'00:05',storyDate:'第八天'},story).date,'第八天');
  const prompt=Core.ownerDescription(story,config);
  assert.match(prompt,/故事手機時間：23:17 第七天/);
  assert.doesNotMatch(prompt,/PRIVATE_SCHEDULE/);
  assert.equal(JSON.stringify(story),before);
});

test('visible X identity stays distinct in the prompt and snapshot without exposing hidden accounts',()=>{
  const alias='@night_0123456789ab',id='player-x-11111111-2222-3333-4444-555555555555';
  const phone={enabled:true,userName:'玩家真名',twitterHandle:'@main',apps:['x'],tweets:[
    {id:'hidden',authorId:'secret',authorName:'秘密帳號',authorHandle:'@secret',text:'HIDDEN_BODY'},
    {id:'root',authorId:'npc',authorName:'小夏',authorHandle:'@xia',text:'公開貼文'},
    {id,from:'me',authorId:'x-alias-0123456789ab',authorName:'匿名使用者',authorHandle:alias,replyTo:'root',text:'公開匿名留言'}
  ],interactions:{version:1,locks:[{target:{app:'x',id:'hidden'},hidden:true}],events:[]}};
  const story={phoneInteractions:{version:1,read:['x:'+id],unlocked:[],fired:[]}};
  const before=JSON.stringify(story);
  const prompt=Core.ownerDescription(story,phone),snapshot=Core.contextSnapshot(story,phone);
  assert.match(prompt,/"authorHandle":"@night_0123456789ab"/);
  assert.match(prompt,/不是角色真身、角色在場或已知情的證據/);
  assert.match(snapshot,/匿名使用者（@night_0123456789ab）：公開匿名留言/);
  assert.doesNotMatch(snapshot,/玩家真名：公開匿名留言/);
  assert.doesNotMatch(prompt,/@secret|HIDDEN_BODY|秘密帳號/);
  assert.equal(JSON.stringify(story),before);
});

test('visible social replies do not expose hidden, locked, or missing parent IDs in the prompt',()=>{
  const phone=Phone.normalize({enabled:true,apps:['x','notes'],notes:[{id:'clue',text:'線索'}],
    tweets:[
      {id:'PRIVATE_PARENT_REF',authorId:'hidden-npc',authorHandle:'@hidden',text:'PRIVATE_PARENT_BODY'},
      {id:'LOCKED_PARENT_REF',text:'LOCKED_PARENT_BODY'},
      {id:'public-child',replyTo:'PRIVATE_PARENT_REF',text:'public reply'},
      {id:'locked-child',replyTo:'LOCKED_PARENT_REF',text:'second reply'},
      {id:'orphan',replyTo:'MISSING_PARENT_REF',text:'old reply'},
      {id:'normal-child',replyTo:'public-child',text:'visible reply'}
    ],interactions:{version:1,locks:[
      {target:{app:'x',id:'PRIVATE_PARENT_REF'},hidden:true},
      {target:{app:'x',id:'LOCKED_PARENT_REF'},code:'0427'}
    ],events:[{id:'discover',when:{action:'read',target:{app:'notes',id:'clue'}},unlock:[{app:'x',id:'PRIVATE_PARENT_REF'}]}]}});
  const story={phoneInteractions:{version:1,read:['x:public-child'],unlocked:[],fired:[]}};
  const original=JSON.stringify(phone);
  const prompt=Core.ownerDescription(story,phone);
  assert.doesNotMatch(prompt,/PRIVATE_PARENT_REF|LOCKED_PARENT_REF|MISSING_PARENT_REF|PRIVATE_PARENT_BODY|LOCKED_PARENT_BODY|@hidden/);
  assert.match(prompt,/"id":"public-child"/);
  assert.match(prompt,/"replyTo":"public-child"/);
  assert.match(prompt,/public reply/);
  story.phoneInteractions={version:1,read:['notes:clue','x:PRIVATE_PARENT_REF'],unlocked:['x:PRIVATE_PARENT_REF'],fired:['discover']};
  const discovered=Core.ownerDescription(story,phone);
  assert.match(discovered,/"replyTo":"PRIVATE_PARENT_REF"/);
  assert.doesNotMatch(discovered,/PRIVATE_PARENT_BODY|LOCKED_PARENT_REF|MISSING_PARENT_REF/);
  assert.equal(JSON.stringify(phone),original);
});


test('ordinary enabled phone defaults to the story persona without changing authored ownership or enabling a disabled phone',()=>{
  const story={config:{persona:{name:'Player'}}};
  const card={enabled:true,contactName:'NPC'};
  assert.equal(Core.resolve(card,story).userName,'Player');
  assert.equal(Core.resolve({...card,userName:'特殊故事手機'},story).userName,'特殊故事手機');
  assert.equal(Core.resolve(null,story),null);
  Core.write(story,{version:1,enabled:true,userName:'',contactName:'NPC'});
  assert.equal(Core.resolve(card,story).userName,'Player');
  assert.equal(Core.resolve({...card,userName:'特殊故事手機'},story).userName,'特殊故事手機');
  Core.write(story,{version:1,enabled:true,userName:'自訂主人'});
  assert.equal(Core.resolve(card,story).userName,'自訂主人');
  assert.equal(card.userName,undefined);
});
test('phone snapshot omits only accepted rows already in the actual selected model history',()=>{
  const player={from:'me',text:'已送出的多行\n玩家原文',time:'23:44'};
  const npc={from:'them',text:'確定有在正文的回覆',time:'23:45',senderId:'A'};
  const phoneOnly={from:'them',text:'只有手機才有的回覆',time:'23:46',senderId:'A'};
  const phone=Phone.normalize({enabled:true,userName:'Player',contactName:'A',apps:['kakao'],chat:[player,npc,phoneOnly]});
  const story={phoneUI:{version:1,notifications:[{id:'n',app:'kakao',targetId:'',read:true}]}};
  const user={role:'user',content:'【KakaoTalk｜對 A 發送訊息】'+player.text};
  const assistant={role:'assistant',content:npc.text,phonePatch:{chat:[player,npc,phoneOnly]}};
  const context=[user,assistant];
  const original=Core.contextSnapshot(story,phone);
  assert.match(original,/確定有在正文的回覆/);
  const reduced=Core.contextSnapshot(story,phone,phone,context);
  assert.doesNotMatch(reduced,/確定有在正文的回覆/);
  assert.match(reduced,/只有手機才有的回覆/);
  assert.match(Core.contextSnapshot(story,phone,phone,[]),/確定有在正文的回覆/);
  const distinct=Phone.normalize({...phone,chat:[player,npc,npc]});
  assert.match(Core.contextSnapshot(story,distinct,distinct,context),/確定有在正文的回覆/);
  const solePlayer=Phone.normalize({...phone,chat:[player]});
  assert.doesNotMatch(Core.contextSnapshot(story,solePlayer,solePlayer,context),/玩家原文/);
  assert.match(Core.contextSnapshot(story,solePlayer,solePlayer,[{...user,content:'【KakaoTalk｜對 B 發送訊息】'+player.text},assistant]),/玩家原文/);
});

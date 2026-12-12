const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/phone-story-core.js');

test('only valid tagged JSON at the end of an opt-in story turn is interpreted', () => {
  const raw='她看著螢幕。\n'+Core.OPEN+'\n'+JSON.stringify({
    chat:[{from:'them',time:'23:41',text:'你睡了嗎？'}],
    tweets:[{text:'夜裡下雨了',date:'23:50'}],
    calls:[{group:'今天',items:[{name:'未知',type:'未接',time:'23:55',count:1}]}]
  })+'\n'+Core.CLOSE;
  const result=Core.extract(raw);
  assert.equal(result.text,'她看著螢幕。');
  assert.equal(result.patch.chat[0].text,'你睡了嗎？');
  assert.equal(result.patch.tweets[0].text,'夜裡下雨了');
  assert.equal(result.patch.calls[0].items[0].type,'未接');
  assert.equal(Core.extract(raw+'extra').patch,null);
  assert.equal(Core.extract('普通角色說了訊息，但沒有事件區塊').patch,null);
});
test('a declared voice with an omitted sender survives only for an existing unambiguous one-to-one recipient', () => {
  const display={apps:['kakao'],contactName:'周敘白 · 阿夜',contacts:[{id:'zhou',name:'周敘白'}],threads:[{id:'dm',participants:['zhou']},{id:'group',participants:['zhou','other']}]};
  const voice={from:'them',kind:'voice',text:'剛把程式碼存好。'};
  const body=Core.OPEN+JSON.stringify({chat:[voice],threads:[{id:'dm',messages:[voice]},{id:'group',messages:[voice]},{id:'new',participants:['zhou'],messages:[voice]}]})+Core.CLOSE;
  const parsed=Core.extract(body,display).patch;
  assert.equal(parsed.chat[0].kind,'voice');assert.equal(parsed.chat[0].senderId,'周敘白 · 阿夜');
  assert.equal(parsed.threads[0].messages[0].kind,'voice');assert.equal(parsed.threads[0].messages[0].senderId,'zhou');
  assert.equal(parsed.threads[1].messages[0].kind,undefined);assert.equal(parsed.threads[2].messages[0].kind,undefined);
  assert.equal(Core.extract(body).patch.chat[0].kind,undefined,'no identity without existing context');
  const conflict=Core.extract(Core.OPEN+JSON.stringify({threads:[{id:'dm',participants:['other'],messages:[voice]}],chat:[{...voice,senderName:'其他人'}]})+Core.CLOSE,display).patch;
  assert.equal(conflict.threads[0].messages[0].kind,undefined);assert.equal(conflict.chat[0].kind,undefined);
  const saved={};Core.apply(saved,parsed,'real-voice-replay');
  assert.equal(Core.notifications(saved.phoneUI)[0].label,'傳來一則語音訊息');
});

test('invalid or irrelevant content never mutates a story or removes prose', () => {
  for (const raw of [
    '普通正文'+Core.OPEN+'{"chat":['+Core.CLOSE,
    '普通正文'+Core.OPEN+'{"arbitrary":"value"}'+Core.CLOSE,
    '普通正文'+Core.OPEN+'{"chat":[{"text":""}]}'+Core.CLOSE
  ]) {
    const parsed=Core.extract(raw);
    assert.equal(parsed.patch,null);
    assert.equal(parsed.text,raw);
  }
  const state={time:'今天'};
  assert.equal(Core.apply(state,null,'msg-1'),false);
  assert.equal(state.phoneUI,undefined);
});
test('story state append is bounded, idempotent and keeps user-owned initial config', () => {
  const base={enabled:true,userName:'지연',chat:[{text:'舊資料'}],tweets:['第一篇']};
  const state={};
  const patch=Core.normalizePatch({chat:[{text:'新增訊息',from:'them'}],
    tweets:['第二篇'],instagram:{messages:[{text:'視訊你好',from:'them'}]},
    events:[{time:'20:00',title:'吃飯'}]});
  assert.equal(Core.apply(state,patch,'msg-1'),true);
  assert.equal(Core.apply(state,patch,'msg-1'),false);
  assert.equal(state.phoneUI.chat.length,1);
  const display=Core.mergeDisplay(base,state.phoneUI);
  assert.equal(display.chat.length,2);
  assert.equal(display.chat[0].text,'舊資料');
  assert.equal(display.chat[1].text,'新增訊息');
  assert.equal(display.tweets.length,2);
  assert.equal(display.instagram.messages[0].text,'視訊你好');
  assert.equal(display.userName,'지연');
  assert.equal(Core.mergeDisplay(base,{}).chat.length,1);
  assert.equal(Core.mergeDisplay(null,state.phoneUI),null);
});
test('malformed and huge payloads cannot grow the saved story without bounds', () => {
  const input=Core.extract('story'+Core.OPEN+JSON.stringify({tweets:Array.from({length:500},(_,i)=>'post'+i)})+Core.CLOSE);
  assert.equal(input.patch.tweets.length,3);
  const huge='x'.repeat(9000);
  assert.equal(Core.extract('story'+Core.OPEN+huge+Core.CLOSE).patch,null);
  const state={};
  for(let i=0;i<120;i++) Core.apply(state,{chat:[{text:'a'+i}],tweets:[{text:'t'+i}],events:[{title:'e'+i}],instagram:{messages:[{text:'m'+i}]}},'m'+i);
  assert.equal(state.phoneUI.chat.length,120);
  assert.equal(state.phoneUI.tweets.length,80);
  assert.equal(state.phoneUI.events.length,8);
  assert.equal(state.phoneUI.seenIds.length,60);
});
test('update instructions are fixed and do not require extra model calls', () => {
  assert.match(Core.PROMPT,/增加事件密度/);
  assert.match(Core.PROMPT,/不得.*玩家/);
  assert.match(Core.PROMPT,/沒有變動時/);
  assert.ok(Core.PROMPT.includes(Core.OPEN));
  assert.ok(Core.PROMPT.includes(Core.CLOSE));
});

test('thread updates keep recipients and authorship separate, upsert documents and persist safely', () => {
  const base={contacts:[{id:'a',name:'小夏'}],threads:[{id:'group',name:'朋友群',participants:['a'],messages:[{senderId:'a',text:'開場'}]}],
    notes:[{id:'memo',title:'待辦',text:'舊筆記'}]};
  const state={};
  const patch=Core.normalizePatch({threads:[{id:'group',messages:[{senderId:'a',text:'新訊息'}]}],
    notes:[{id:'memo',title:'待辦',text:'新筆記'}],photos:[{id:'rain',src:'https://example.com/rain.jpg',caption:'收到的照片'}],storyTime:'23:17'});
  assert.equal(Core.apply(state,patch,'reply-1'),true);
  assert.equal(Core.apply(state,patch,'reply-1'),false);
  const loaded=JSON.parse(JSON.stringify(state));
  const display=Core.mergeDisplay(base,loaded.phoneUI);
  assert.equal(display.threads[0].name,'朋友群');
  assert.deepEqual(display.threads[0].participants,['a']);
  assert.deepEqual(display.threads[0].messages.map(x=>x.text),['開場','新訊息']);
  assert.equal(display.chat.length,0);
  assert.equal(display.notes.length,1);
  assert.equal(display.notes[0].text,'新筆記');
  assert.equal(display.photos[0].caption,'收到的照片');
  assert.equal(display.storyTime,'23:17');
  assert.equal(Core.apply(state,{enabled:false,threads:[{id:'x'}]},'bad'),false);
});

test('chat notices retain actual message type and sender through saves without duplicate deliveries', () => {
  const state={};
  const patch={chat:[{from:'them',senderId:'a',kind:'voice',text:'晚點見。'}],threads:[
    {id:'mixed',messages:[{from:'me',text:'不通知玩家自己'},{from:'them',senderId:'a',text:'文字'},{from:'them',senderId:'b',kind:'voice',text:'語音'}]},
    {id:'text',messages:[{from:'them',senderId:'b',text:'到了。'}]}
  ]};
  assert.equal(Core.apply(state,patch,'typed-reply'),true);
  const notices=Core.notifications(JSON.parse(JSON.stringify(state.phoneUI)));
  assert.equal(notices[0].label,'傳來一則語音訊息');assert.equal(notices[0].senderId,'a');
  assert.equal(notices[1].label,'傳來 2 則訊息（含語音）');assert.equal(notices[1].senderId,undefined);
  assert.equal(notices[2].label,'傳來一則文字訊息');assert.equal(notices[2].senderId,'b');
  assert.equal(Core.apply(state,patch,'typed-reply'),false);assert.equal(Core.notifications(state.phoneUI).length,3);
  assert.equal(Core.notifications({version:1,notifications:[{id:'old',app:'kakao',label:'收到新的手機訊息'}]})[0].label,'收到新的手機訊息');
});

test('only accepted incoming updates create bounded notifications with stable targets', () => {
  const state={};
  Core.apply(state,{chat:[{from:'me',text:'玩家的訊息'}],threads:[{id:'me-only',messages:[{from:'me',text:'我說的'}]}],instagram:{messages:[{text:'既有視訊字幕'}]}},'outgoing');
  assert.deepEqual(Core.notifications(state.phoneUI),[]);
  const patch={threads:[{id:'group',messages:[{from:'them',text:'新訊息'}]}],notes:[{id:'memo',text:'下一步線索'}]};
  Core.apply(state,patch,'incoming');
  assert.deepEqual(Core.notifications(state.phoneUI).map(x=>[x.app,x.targetId]),[['kakao','group'],['notes','memo']]);
  assert.equal(Core.apply(state,patch,'incoming'),false);
  assert.equal(Core.notifications(state.phoneUI).length,2);
  state.phoneUI.notifications[0].read=true;
  const restored=JSON.parse(JSON.stringify(state));
  Core.apply(restored,{tweets:['下一篇']},'next-turn');
  assert.equal(Core.notifications(restored.phoneUI)[0].read,true);
  assert.equal(Core.notifications(restored.phoneUI).at(-1).read,false);
  for(let i=0;i<60;i++)Core.apply(restored,{notes:[{id:'memo',text:'更新'+i}]},'update-'+i);
  assert.equal(Core.notifications(restored.phoneUI).length,40);
  assert.equal(Core.notifications({version:1,notifications:[{id:'bad',app:'javascript:alert(1)'}]}).length,0);
});


test('X social events keep independent authors, replies and shared story event references', () => {
  const state={};
  const patch=Core.normalizePatch({tweets:[
    {id:'campus-1',authorId:'npc-a',authorName:'同學 A',authorHandle:'@first',
      eventId:'festival-1',sourceKind:'witness',text:'舞台上的事情我看到了',date:'週日'},
    {id:'reply-1',replyTo:'campus-1',authorId:'npc-b',authorName:'同學 B',
      sourceKind:'hearsay',text:'我聽說不是那樣',date:'週日'}
  ]});
  assert.equal(Core.apply(state,patch,'msg-social-1'),true);
  assert.equal(Core.apply(state,patch,'msg-social-1'),false);
  const saved=JSON.parse(JSON.stringify(state));
  const all=Core.mergeDisplay({enabled:true,userName:'手機主人',tweets:['舊版貼文']},saved.phoneUI).tweets;
  assert.equal(all.length,3);
  assert.equal(all[0].text,'舊版貼文');
  assert.equal(all[0].id,'legacy-1');
  assert.equal(all[1].authorHandle,'@first');
  assert.equal(all[1].eventId,'festival-1');
  assert.equal(all[1].sourceKind,'witness');
  assert.equal(all[2].replyTo,'campus-1');
  assert.equal(all[2].authorName,'同學 B');
  assert.deepEqual(Core.notifications(state.phoneUI).map(n=>[n.app,n.targetId]),[['x','campus-1'],['x','reply-1']]);
});

test('X auto-IDs stay stable on replay and outgoing replies do not create incoming notifications', () => {
  const state={};
  const patch={tweets:[{text:'沒有 ID 的貼文',authorName:'路人'}]};
  assert.equal(Core.apply(state,patch,'message-7'),true);
  const first=state.phoneUI.tweets[0].id;
  assert.match(first,/^turn-message-7-0$/);
  assert.equal(Core.notifications(state.phoneUI)[0].targetId,first);
  assert.equal(Core.apply(state,patch,'message-7'),false);
  const rebuilt={};
  assert.equal(Core.apply(rebuilt,patch,'message-7'),true);
  assert.equal(rebuilt.phoneUI.tweets[0].id,first);
  const own={};
  assert.equal(Core.apply(own,{tweets:[{id:'my-reply',replyTo:'post-1',text:'我的回覆',from:'me'}]},'outgoing-1'),true);
  assert.deepEqual(Core.notifications(own.phoneUI),[]);
  assert.equal(own.phoneUI.tweets[0].replyTo,'post-1');
});

test('group photo target binds exact membership and uses sender-owned replies only',()=>{
  const thread={id:'g',name:'群組',participants:['b','a']};
  const target=Core.groupPhotoTarget(thread,'群組',[{id:'a',name:'小夏'}]);
  assert.equal(target.key,Core.groupPhotoTarget({...thread,participants:['a','b']},'群組').key);
  assert.notEqual(target.key,Core.groupPhotoTarget({...thread,participants:['a','c']},'群組').key);
  assert.equal(Core.groupPhotoTarget({...thread,participants:['a']},'群組'),null);
  assert.equal(target.memberNames.a,'小夏');
  const image={data:'fixture'};
  const user={role:'user',content:target.prefix+'晚餐',storyImage:image};
  const reply={role:'assistant',id:'reply',phonePatch:{threads:[{id:'g',messages:[{from:'them',senderId:'a',text:'看到了'},{from:'them',senderId:'b',text:'看到了'}]}],photoOffer:{threadId:'g',senderId:'b',kind:'selfie',description:'晚餐照'}}};
  const rows=Core.groupPhotoExchanges([user,reply],target);
  assert.equal(rows.length,2);
  assert.equal(rows[0].image,image);
  assert.equal(rows[1].senderId,'b');
  assert.equal(rows[1].anchor.senderId,'b');
  const different=Core.groupPhotoTarget({...thread,participants:['a','c']},'群組');
  assert.deepEqual(Core.groupPhotoExchanges([user,reply],different),[]);
  const other=Core.groupPhotoTarget({...thread,id:'other'},'群組');
  assert.deepEqual(Core.groupPhotoExchanges([user,reply],other),[]);
  assert.deepEqual(Core.groupPhotoExchanges([{...user,content:'【KakaoTalk｜對 群組 發送訊息｜聊天室 ID：g】晚餐'},reply],target),[]);
  for(const senderId of ['outsider','',undefined]){
    const invalid={...reply,phonePatch:{...reply.phonePatch,photoOffer:{...reply.phonePatch.photoOffer,senderId}}};
    assert.equal(Core.groupPhotoExchanges([user,invalid],target).length,1);
  }
  const changed={...reply,phonePatch:{...reply.phonePatch,threads:[{...reply.phonePatch.threads[0],participants:['a','c']}]}};
  assert.equal(Core.groupPhotoExchanges([user,changed],target).length,1);
  const revised={...reply,variants:[{phonePatch:{...reply.phonePatch,photoOffer:{...reply.phonePatch.photoOffer,description:'新版照片'}}}],activeVariant:0};
  assert.notEqual(Core.groupPhotoExchanges([user,revised],target)[1].signature,rows[1].signature);
  assert.equal(Core.groupPhotoExchanges([user,reply,{role:'assistant',id:'extra',phonePatch:reply.phonePatch}],target).length,2);
});

test('X publication uses explicit player intent and public post ownership, never DM assets',()=>{
  const id='player-x-12345678-1234-1234-1234-123456789abc';
  const root={id:'root',from:'them',authorId:'a',text:'公開的貼文',replyTo:''};
  const user={role:'user',content:Core.xPublishPrefix(id,'root')+'我的午餐',storyImage:{data:'fixture'}};
  assert.deepEqual(Core.xPlayerIntent(user),{id,replyTo:'root',text:'我的午餐',from:'me'});
  const incoming={tweets:[{id,from:'me',text:'偽造文字'},{id:'npc-post',from:'them',authorId:'b',replyTo:id,text:'我也分享'}],xPhotoOffer:{postId:'npc-post',senderId:'b',kind:'scene',description:'公園'}};
  const patch=Core.withXPlayerPost(Core.normalizePatch(incoming),user,[root],()=>true);
  assert.equal(patch.tweets[0].text,'我的午餐');
  assert.equal(patch.tweets[0].from,'me');
  assert.equal(patch.tweets[0].authorId,'');
  const reply={role:'assistant',id:'reply',phonePatch:patch};
  const tweets=[root,...patch.tweets];
  const rows=Core.xPhotoRows([user,reply],tweets);
  assert.equal(rows.length,2);
  assert.equal(rows[0].image,user.storyImage);
  assert.equal(rows[1].senderId,'b');
  assert.equal(rows[1].key,JSON.stringify(['x','npc-post']));
  assert.deepEqual(Core.xPhotoRows([user,reply],tweets,id=>id!=='root'),[]);
  assert.deepEqual(Core.xPhotoRows([user,reply],[...tweets,root]),[]);
  assert.deepEqual(Core.xPhotoRows([{...user,content:'【KakaoTalk｜對 A 發送訊息】私訊'},reply],tweets),[]);
  assert.deepEqual(Core.xPhotoRows([{...user,content:'故事內的私人照片'},reply],tweets),[]);
  assert.deepEqual(Core.xPhotoRows([user,{...reply,variants:[{phonePatch:null}],activeVariant:0}],tweets),[]);
  assert.equal(Core.xPublicPost([{...root,replyTo:'root'}],'root'),null);
  assert.equal(Core.xPublicPost([{...root,replyTo:'missing'}],'root'),null);
  assert.equal(Core.withXPlayerPost(null,user,[root],()=>false),null);
  assert.equal(Core.withXPlayerPost(null,user,[...tweets],()=>true),null);
  assert.equal(Core.normalizePatch({...incoming,xPhotoOffer:{...incoming.xPhotoOffer,senderId:'a'}}).xPhotoOffer,undefined);
  assert.equal(Core.normalizePatch({xPhotoOffer:incoming.xPhotoOffer}),null);
});

test('X root posts need no model echo; ordinary text-only and private turns do not publish attachments',()=>{
 const id='player-x-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 const user={role:'user',content:Core.xPublishPrefix(id)+'今天的晚餐',storyImage:{data:'fixture'}};
 const patch=Core.withXPlayerPost(null,user,[]);
 assert.equal(patch.tweets[0].id,id);
 assert.equal(patch.tweets[0].replyTo,'');
 const message={role:'assistant',id:'m',phonePatch:patch};
 assert.equal(Core.xPhotoRows([user,message],patch.tweets).length,1);
 assert.equal(Core.xPhotoRows([{...user,content:'【X｜回覆貼文 ID：old】舊文字路徑'},message],patch.tweets).length,0);
 assert.equal(Core.xPhotoRows([user,message],[{...patch.tweets[0],text:'改寫'}]).length,0);
 assert.equal(Core.xPhotoRows([user,message],[{...patch.tweets[0],authorId:'npc'}]).length,0);
});

test('invalid X reply cannot publish model-echoed player attachment after target locks',()=>{
 const id='player-x-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 const root={id:'root',from:'them',authorId:'a',text:'root',replyTo:''};
 const user={role:'user',content:Core.xPublishPrefix(id,'root')+'照片',storyImage:{data:'fixture'}};
 const echo=Core.normalizePatch({tweets:[{id,replyTo:'root',from:'me',text:'照片'},{id:'other',from:'them',authorId:'a',text:'別的貼文'}]});
 const blocked=Core.withXPlayerPost(echo,user,[root],()=>false);
 assert.equal(blocked.tweets.length,1);
 assert.equal(blocked.tweets[0].id,'other');
 assert.equal(Core.xPhotoRows([user,{role:'assistant',id:'m',phonePatch:blocked}],[root,...blocked.tweets]).length,0);
});


test('NPC voice message transcript survives patch, revision replay and save without accepting media or player voice',()=>{
 const state={};const patch=Core.normalizePatch({threads:[{id:'g',participants:['a','b'],messages:[{from:'them',senderId:'a',kind:'voice',text:'晚安。',url:'https://example.invalid/audio.mp3',voiceId:'fake'},{from:'me',senderId:'a',kind:'voice',text:'玩家'},{from:'them',kind:'voice',text:'未知'},{from:'them',senderId:'b',kind:'voice',text:'x'.repeat(1201)},{from:'them',senderId:'b',text:'普通文字'}]}]});
 assert.equal(patch.threads[0].messages[0].kind,'voice');assert.equal(patch.threads[0].messages[0].url,undefined);assert.equal(patch.threads[0].messages[0].voiceId,undefined);
 assert.ok(patch.threads[0].messages.slice(1).every(m=>m.kind===undefined));
 assert.equal(Core.apply(state,patch,'voice-turn'),true);assert.equal(Core.apply(state,patch,'voice-turn'),false);
 const saved=JSON.parse(JSON.stringify(state));const view=Core.mergeDisplay({threads:[{id:'g',participants:['a','b']}]},saved.phoneUI);
 assert.equal(view.threads[0].messages[0].kind,'voice');assert.equal(view.threads[0].messages[0].text,'晚安。');
 const scoped=Core.restrictVoiceReply(patch,{id:'g',members:['a']});assert.equal(scoped.threads[0].messages[0].kind,'voice');
 assert.match(Core.PROMPT,/kind:"voice"/);
});


test('one-to-one call intent binds exact recipient and cannot change group or public state',()=>{
 const prefix=Core.callPrefix('private-a','a'),user={role:'user',content:prefix+'晚安。'};
 const display={apps:['kakao'],contactName:'A',threads:[{id:'private-a',participants:['a']},{id:'g',participants:['a','b']}]};
 assert.deepEqual(Core.callScope(user,display),{id:'private-a',members:['a']});
 assert.equal(Core.callScope(user,display,()=>false),null);
 assert.equal(Core.callScope({role:'user',content:Core.callPrefix('g','a')+'晚安'},display),null);
 assert.equal(Core.callPrefix('bad】','a'),'');
 assert.equal(Core.callScope({role:'user',content:Core.callPrefix('','A')+'晚安'},display).id,'');
 const patch=Core.normalizePatch({threads:[{id:'private-a',messages:[{from:'them',senderId:'a',kind:'voice',text:'晚安。'},{from:'them',senderId:'b',text:'不應收到'}]},{id:'g',messages:[{from:'them',senderId:'a',text:'不應收到'}]}],tweets:[{text:'不應公開'}]});
 const scoped=Core.restrictVoiceReply(patch,Core.callScope(user,display));
 assert.equal(scoped.threads.length,1);assert.equal(scoped.threads[0].messages.length,1);assert.equal(scoped.threads[0].messages[0].kind,'voice');assert.equal(scoped.tweets,undefined);
});


test('contact presence is bounded, recipient-scoped and not an incoming message',()=>{
  const display=Core.mergeDisplay({enabled:true,contactName:'林曼',apps:['kakao'],threads:[
    {id:'a',participants:['npc-a']},{id:'g',participants:['npc-a','npc-b']},{id:'locked',participants:['npc-b']}
  ]});
  const row=(threadId,senderId,status='busy')=>({threadId,senderId,status});
  const patch=Core.normalizePatch({presence:[row('a','npc-a'),row('g','npc-a'),row('locked','npc-b')]});
  const scoped=Core.visiblePresence(patch,display,id=>id!=='locked');
  assert.deepEqual(scoped.presence,[row('a','npc-a')]);
  assert.equal(Core.visiblePresence({presence:[row('a','npc-b')]},display),null);
  const state={};
  assert.equal(Core.apply(state,scoped,'msg-1'),true);
  assert.equal(Core.apply(state,scoped,'msg-1'),false);
  assert.equal(Core.contactPresence(state.phoneUI,{threadId:'a',senderId:'npc-a'}),'忙碌');
  assert.equal(Core.contactPresence(state.phoneUI,{threadId:'a',senderId:'npc-b'}),'');
  assert.equal(Core.contactPresence(state.phoneUI,{threadId:'a',senderId:'npc-a',group:true}),'');
  assert.equal(Core.notifications(state.phoneUI).length,0);
  Core.apply(state,{chat:[{from:'them',text:'晚點見'}]},'msg-2');
  assert.equal(Core.contactPresence(state.phoneUI,{threadId:'a',senderId:'npc-a'}),'忙碌');
  const saved=JSON.parse(JSON.stringify(state));
  Core.apply(state,{presence:[row('a','npc-a','unknown')]},'msg-3');
  assert.equal(Core.contactPresence(state.phoneUI,{threadId:'a',senderId:'npc-a'}),'');
  assert.equal(Core.contactPresence(saved.phoneUI,{threadId:'a',senderId:'npc-a'}),'忙碌');
  assert.equal(Core.normalizePatch({presence:[row('a','npc-a','__proto__')]}),null);
  assert.equal(Core.visiblePresence({presence:[row('','林曼')]},display).presence.length,1);
  assert.equal(Core.visiblePresence({presence:[row('','其他人')]},display),null);
});


test('scheduled activity uses eligible identities, explicit prose and idempotent story delivery',()=>{
  const display=Core.mergeDisplay({enabled:true,contactName:'林曼',apps:['kakao'],
    contacts:[{id:'a',name:'艾琳'},{id:'b',name:'守衛'}],
    threads:[{id:'a-thread',participants:['a']},{id:'b-thread',participants:['b']},{id:'g',participants:['a','b']}]});
  const candidates=[{id:'nt-1',npc_id:'a',actor:'艾琳',task:'PRIVATE_TASK'},{id:'nt-2',npc_id:'b',actor:'守衛'},{id:'nt-3',npc_id:'main',actor:'林曼'}];
  const state={};
  const targets=Core.scheduleTargets(display,candidates,state.phoneUI,id=>id==='a-thread');
  assert.deepEqual(targets.map(t=>t.scheduleId),['nt-1','nt-3']);
  assert.doesNotMatch(JSON.stringify(targets),/PRIVATE_TASK/);
  const row={scheduleId:'nt-1',threadId:'a-thread',senderId:'a',text:'晚點見',quote:'艾琳傳來訊息：「晚點見」'};
  const raw=Core.normalizePatch({scheduledMessages:[row]});
  assert.equal(Core.visibleScheduled(raw,targets,'沒有發生'),null);
  assert.equal(Core.visibleScheduled({scheduledMessages:[{...row,senderId:'b'}]},targets,row.quote),null);
  assert.equal(Core.visibleScheduled({scheduledMessages:[{...row,scheduleId:'nt-2'}]},targets,row.quote),null);
  const mutated=Core.visibleScheduled({...raw,threads:[{id:'a-thread',participants:['a','b'],messages:[]}]},targets,row.quote);
  assert.equal(mutated.scheduledMessages,undefined);
  const accepted=Core.visibleScheduled(raw,targets,row.quote);
  assert.equal(Core.apply(state,accepted,'reply-1'),true);
  assert.equal(state.phoneUI.threads[0].messages[0].text,'晚點見');
  assert.equal(Core.notifications(state.phoneUI).length,1);
  assert.equal(Core.apply(state,accepted,'reply-2'),false);
  assert.equal(Core.apply(state,{chat:[{text:'另有新訊息'}],scheduledMessages:[row]},'reply-3'),true);
  assert.equal(state.phoneUI.threads[0].messages.length,1);
  assert.deepEqual(Core.scheduleTargets(display,candidates,state.phoneUI,id=>id==='a-thread').map(t=>t.scheduleId),['nt-3']);
  const restored={};Core.apply(restored,accepted,'reply-1');
  assert.deepEqual(restored.phoneUI.deliveredSchedules,['nt-1']);
  assert.equal(Core.apply(restored,accepted,'reply-4'),false);
});

test('reviewed realtime recap uses exact one-to-one identity and remains distinct from live call',()=>{
  const marker=Core.recapPrefix('private-a','a'),user={role:'user',content:marker+'玩家：晚安'};
  assert.equal(Core.isRecap(user),true);
  assert.equal(Core.isCall(user),true);
  assert.deepEqual(Core.callIntent(user),{id:'private-a',members:['a']});
  const display={apps:['kakao'],threads:[{id:'private-a',participants:['a']}]};
  assert.deepEqual(Core.callScope(user,display),{id:'private-a',members:['a']});
  assert.equal(Core.callScope(user,display,()=>false),null);
  assert.equal(Core.callScope(user,{...display,threads:[{id:'private-a',participants:['a','b']}]}),null);
  assert.equal(Core.callIntent({...user,content:marker+'甲'.repeat(1201)}),null);
  assert.equal(Core.isRecap({role:'user',content:Core.callPrefix('private-a','a')+'晚安'}),false);
});

test('ordinary story NPC group photo offer requires matching members and sender',()=>{
  const target=Core.groupPhotoTarget({id:'g',participants:['a','b']},'AB');
  const user={role:'user',content:'我在辦公室繼續工作。'};
  const reply={role:'assistant',id:'ordinary-reply',phonePatch:{threads:[{id:'g',participants:['a','b'],messages:[{from:'them',senderId:'b',text:'給你看窗外。'}]}],photoOffer:{threadId:'g',senderId:'b',kind:'scene',description:'窗外夜景'}}};
  assert.equal(Core.groupPhotoExchanges([user,reply],target).length,1);
  const other=Core.groupPhotoTarget({id:'g',participants:['a','c']},'AC');
  assert.deepEqual(Core.groupPhotoExchanges([user,reply],other),[]);
  assert.deepEqual(Core.groupPhotoExchanges([{...user,content:'【KakaoTalk｜對 C 發送訊息】你好'},reply],target),[]);
  const missing={...reply,phonePatch:{...reply.phonePatch,threads:[{id:'g',messages:reply.phonePatch.threads[0].messages}]}};
  assert.deepEqual(Core.groupPhotoExchanges([user,missing],target),[]);
});


test('revealed NPC phone observations remain separate and require exact visible identity and prose',()=>{
  const display={userName:'玩家',contactName:'林曼',contacts:[{id:'xia',name:'小夏'}]};
  const row={ownerId:'xia',ownerName:'小夏',id:'n1',kind:'search',text:'雨港咖啡',quote:'小夏讓你看手機搜尋紀錄：雨港咖啡。'};
  const patch=Core.normalizePatch({revealedPhones:[row]});
  assert.ok(patch);
  assert.equal(Core.visibleRevealed(patch,display,'未看見任何手機',true),null);
  assert.equal(Core.visibleRevealed(patch,display,row.quote,false),null);
  assert.equal(Core.visibleRevealed(patch,{...display,contacts:[]},row.quote,true),null);
  const state={};
  assert.equal(Core.apply(state,Core.visibleRevealed(patch,display,row.quote,true),'r1'),true);
  assert.equal(Core.apply(state,patch,'r1'),false);
  assert.equal(Core.revealedPhones(state.phoneUI)[0].text,row.text);
  assert.deepEqual(state.phoneUI.chat,[]);
  assert.deepEqual(state.phoneUI.notes,[]);
  assert.deepEqual(Core.notifications(state.phoneUI),[]);
  Core.apply(state,{chat:[{text:'普通訊息'}]},'r2');
  assert.equal(Core.revealedPhones(state.phoneUI).length,1);
  Core.apply(state,patch,'r3');
  assert.equal(Core.revealedPhones(state.phoneUI).length,1);
  assert.deepEqual(Core.revealedPhones(JSON.parse(JSON.stringify(state.phoneUI))),Core.revealedPhones(state.phoneUI));
});


test('witnessed note and schedule updates retain identity and restore from an older phone snapshot',()=>{
  const display={userName:'玩家',contacts:[{id:'xia',name:'小夏'},{id:'man',name:'林曼'}]};
  const row={ownerId:'xia',ownerName:'小夏',id:'n1',kind:'note',text:'週末買書',quote:'小夏讓你看手機筆記：週末買書。'};
  const state={};
  const apply=(record,id,prose=record.quote)=>Core.apply(state,
    Core.visibleRevealed(Core.normalizePatch({revealedPhones:[record]}),display,prose,true),id);
  assert.equal(apply(row,'before'),true);
  const snapshot=structuredClone(state.phoneUI);
  const changed={...row,text:'週日買書',quote:'小夏再次讓你看手機筆記：週日買書。'};
  assert.equal(apply(changed,'not-seen','小夏收起手機。'),false);
  assert.equal(apply(changed,'after'),true);
  assert.equal(Core.revealedPhones(state.phoneUI)[0].text,'週日買書');
  assert.equal(Core.revealedPhones(snapshot)[0].text,'週末買書');
  const collision={...row,kind:'search',text:'雨港',quote:'小夏讓你看手機搜尋：雨港。'};
  apply(collision,'collision');
  assert.equal(Core.revealedPhones(state.phoneUI)[0].kind,'note');
  const other={...row,ownerId:'man',ownerName:'林曼',quote:'林曼讓你看手機筆記：週末買書。'};
  apply(other,'other');
  assert.equal(Core.revealedPhones(state.phoneUI).length,2);
  assert.deepEqual(Core.revealedIndex(state.phoneUI,display),[
    {ownerId:'xia',ownerName:'小夏',id:'n1',kind:'note'},
    {ownerId:'man',ownerName:'林曼',id:'n1',kind:'note'}
  ]);
  assert.equal(Core.revealedIndex(state.phoneUI,{...display,contacts:[display.contacts[1]]}).length,1);
  assert.deepEqual(Core.revealedIndex(state.phoneUI,null),[]);
});


test('player-directed fictional phone inspection binds the exact target, not permission or success',()=>{
  const display={userName:'玩家',contactName:'小夏',contacts:[
    {id:'xia',name:'小夏'},{id:'man',name:'林曼'},{id:'player',name:'玩家'}
  ]};
  assert.deepEqual(Core.inspectionOwners(display),[{ownerId:'xia',ownerName:'小夏'},{ownerId:'man',ownerName:'林曼'}]);
  const owner=Core.inspectionOwners(display)[0];
  const user={role:'user',content:Core.inspectionDraft(owner,'peek')};
  assert.match(user.content,/偷看/);
  assert.deepEqual(Core.inspectionIntent(user,display),{...owner,mode:'peek'});
  const a={...owner,id:'one',kind:'note',text:'雨港見面',quote:'小夏的手機筆記：雨港見面。'};
  const b={ownerId:'man',ownerName:'林曼',id:'one',kind:'note',text:'買書',quote:'林曼的手機筆記：買書。'};
  const patch=Core.normalizePatch({revealedPhones:[a,b]});
  assert.equal(Core.visibleRevealed(patch,display,'手機仍鎖住。',true,user),null);
  assert.deepEqual(Core.visibleRevealed(patch,display,a.quote+b.quote,true,user).revealedPhones,[{...a,time:''}]);
  assert.equal(Core.visibleRevealed(patch,display,a.quote+b.quote,false,user),null);
  assert.equal(Core.visibleRevealed(patch,{...display,contacts:[display.contacts[1]],contactName:''},a.quote,true,user),null);
  assert.equal(Core.visibleRevealed(patch,display,a.quote,true,{role:'user',content:'【角色手機探索｜錯誤】嘗試'}),null);
  assert.equal(Core.inspectionDraft(owner,'unknown'),'');
  assert.deepEqual(Core.inspectionOwners({userName:'玩家',contactName:'林曼',contacts:[]}),[{ownerId:'林曼',ownerName:'林曼'}]);
  assert.deepEqual(Core.inspectionOwners({contacts:[{id:'1',name:'同名'},{id:'2',name:'同名'}]}),[]);
});


test('private device activity persists without becoming player knowledge until a matching inspection',()=>{
  const display={userName:'玩家',contacts:[{id:'xia',name:'小夏'},{id:'man',name:'林曼'}]};
  const owner={ownerId:'xia',ownerName:'小夏'};
  const a={...owner,id:'daily',kind:'note',text:'PRIVATE_A',quote:'小夏低頭在手機上寫了一段筆記。'};
  const b={ownerId:'man',ownerName:'林曼',id:'daily',kind:'note',text:'PRIVATE_B',quote:'林曼拿出手機寫了備忘錄。'};
  const state={},ordinary={role:'user',content:'我在咖啡廳看書。'};
  const scoped=(raw,prose,user=ordinary,normal=true)=>Core.visiblePrivateActivity(Core.normalizePatch(raw),display,prose,normal,user,state.phoneUI);
  const first=scoped({privatePhoneUpdates:[a,b]},a.quote+b.quote);
  assert.equal(first.privatePhoneUpdates.length,2);
  assert.equal(Core.apply(state,first,'first'),true);
  assert.equal(Core.privatePhoneRecords(state.phoneUI).length,2);
  assert.deepEqual(Core.revealedPhones(state.phoneUI),[]);
  assert.deepEqual(Core.notifications(state.phoneUI),[]);
  assert.doesNotMatch(JSON.stringify(Core.mergeDisplay(display,state.phoneUI)),/PRIVATE_/);
  assert.deepEqual(Core.revealedIndex(state.phoneUI,display),[]);
  const attempt={role:'user',content:Core.inspectionDraft(owner,'peek')};
  const access={...owner,kinds:['note','search'],quote:'你打開小夏的手機，看到了備忘錄。'};
  assert.equal(scoped({privatePhoneAccess:[access]},'手機仍鎖住。',attempt),null);
  assert.equal(scoped({privatePhoneAccess:[access]},access.quote,ordinary),null);
  assert.equal(scoped({privatePhoneAccess:[access]},access.quote,attempt,false),null);
  assert.equal(scoped({privatePhoneUpdates:[a]},a.quote,attempt),null);
  const wrong={...access,ownerId:'man',ownerName:'林曼',quote:'你看到林曼的手機備忘錄。'};
  assert.equal(scoped({privatePhoneAccess:[wrong]},wrong.quote,attempt),null);
  const accepted=scoped({privatePhoneAccess:[access]},access.quote,attempt);
  assert.deepEqual(accepted.privatePhoneAccess[0].kinds,['note']);
  assert.equal(Core.apply(state,accepted,'inspect'),true);
  assert.deepEqual(Core.revealedPhones(state.phoneUI).map(r=>[r.ownerId,r.text,r.source]),[['xia','PRIVATE_A','device']]);
  assert.deepEqual(Core.revealedIndex(state.phoneUI,display),[]);
  const previous=structuredClone(state.phoneUI);
  const changed={...a,text:'PRIVATE_NEW',quote:'小夏再次修改了手機筆記。'};
  assert.equal(Core.apply(state,scoped({privatePhoneUpdates:[changed]},changed.quote),'update'),true);
  assert.equal(Core.revealedPhones(state.phoneUI)[0].text,'PRIVATE_A');
  const forged={...changed,text:'FORGED',quote:'小夏手機筆記：FORGED。'};
  assert.equal(Core.visibleRevealed(Core.normalizePatch({revealedPhones:[forged]}),display,forged.quote,true,attempt,state.phoneUI),null);
  assert.equal(Core.apply(state,scoped({privatePhoneAccess:[access]},access.quote,attempt),'inspect2'),true);
  assert.equal(Core.revealedPhones(state.phoneUI)[0].text,'PRIVATE_NEW');
  assert.equal(Core.revealedPhones(previous)[0].text,'PRIVATE_A');
  assert.equal(Core.privatePhoneRecords(previous).find(r=>r.ownerId==='xia').text,'PRIVATE_A');
  const malformed='她走開了。'+Core.OPEN+'{"privatePhoneUpdates":[{"text":"PRIVATE_SECRET"';
  assert.deepEqual(Core.extract(malformed),{text:'她走開了。',patch:null});
  const invalid='她走開了。'+Core.OPEN+JSON.stringify({privatePhoneUpdates:[{text:'PRIVATE_SECRET'}]})+Core.CLOSE;
  assert.deepEqual(Core.extract(invalid),{text:'她走開了。',patch:null});
});


test('private photo records require acquisition and exact selected source before visualizing',()=>{
  const display={userName:'玩家',contacts:[{id:'xia',name:'小夏'},{id:'man',name:'林曼'}]};
  const owner={ownerId:'xia',ownerName:'小夏'};
  const photo={...owner,id:'p1',kind:'photo',text:'雨夜窗邊的灰色外套',quote:'小夏用手機拍下一張照片。',time:'晚上'};
  const state={};
  const first=Core.visiblePrivateActivity(Core.normalizePatch({privatePhoneUpdates:[{...photo,src:'https://invalid.test/secret.png'}]}),display,photo.quote,true,{role:'user',content:'我看書。'},state.phoneUI);
  assert.equal(Core.apply(state,first,'original'),true);
  assert.equal(Core.privatePhoneRecords(state.phoneUI)[0].src,undefined);
  assert.deepEqual(Core.revealedPhones(state.phoneUI),[]);
  const access={...owner,kinds:['photo'],quote:'你打開小夏的手機相簿。'};
  const attempt={role:'user',content:Core.inspectionDraft(owner,'peek')};
  const patch=Core.visiblePrivateActivity(Core.normalizePatch({privatePhoneAccess:[access]}),display,access.quote,true,attempt,state.phoneUI);
  assert.equal(Core.apply(state,patch,'inspect'),true);
  const row=Core.revealedPhones(state.phoneUI)[0];
  const messages=[{role:'assistant',id:'original',phonePatch:first}];
  const ref=Core.privatePhotoRef(row,messages);
  assert.equal(ref.messageId,'original');
  assert.equal(Core.isPrivatePhotoLink({dmKey:ref.key}),true);
  assert.equal(Core.isPrivatePhotoLink({dmKey:'ordinary'}),false);
  assert.equal(Core.privatePhotoRef({...row,ownerId:'man',ownerName:'林曼'},messages),null);
  assert.equal(Core.privatePhotoRef({...row,text:'替換的照片'},messages),null);
  assert.equal(Core.privatePhotoRef(row,[{...messages[0],variants:[{phonePatch:null}],activeVariant:0}]),null);
  assert.equal(Core.privatePhotoRef(row,[]),null);
});


test('private voice is an append-only owner recording, not an ordinary text message or autoplay grant',()=>{
  const display={userName:'玩家',contacts:[{id:'a',name:'小夏'},{id:'b',name:'林曼'}]};
  const owner={ownerId:'a',ownerName:'小夏'};
  const voice={...owner,id:'v1',kind:'voice',text:'明天見。',quote:'小夏對自己的手機錄下了一段語音留言。'};
  const other={...voice,ownerId:'b',ownerName:'林曼',text:'OTHER_VOICE',quote:'林曼對自己的手機錄下了一段語音留言。'};
  const state={},ordinary={role:'user',content:'我繼續看書。'};
  const accept=(raw,prose,user=ordinary)=>Core.visiblePrivateActivity(Core.normalizePatch(raw),display,prose,true,user,state.phoneUI);
  const original=accept({privatePhoneUpdates:[{...voice,url:'https://example.invalid/audio.mp3'},other]},voice.quote+other.quote);
  assert.equal(Core.apply(state,original,'record'),true);
  assert.equal(Core.privatePhoneRecords(state.phoneUI)[0].url,undefined);
  assert.deepEqual(Core.revealedPhones(state.phoneUI),[]);
  assert.doesNotMatch(JSON.stringify(Core.mergeDisplay(display,state.phoneUI)),/OTHER_VOICE|明天見/);
  const attempt={role:'user',content:Core.inspectionDraft(owner,'peek')};
  const textOnly={...owner,kinds:['voice'],quote:'你讀到小夏的文字訊息。'};
  assert.equal(accept({privatePhoneAccess:[textOnly]},textOnly.quote,attempt),null);
  const access={...owner,kinds:['voice'],quote:'你打開小夏的手機，取得語音留言。'};
  assert.equal(accept({privatePhoneAccess:[access]},'小夏收起手機。',attempt),null);
  const snapshot=structuredClone(state.phoneUI);
  assert.equal(Core.apply(state,accept({privatePhoneAccess:[access]},access.quote,attempt),'inspect'),true);
  assert.deepEqual(Core.revealedPhones(state.phoneUI).map(r=>[r.ownerId,r.kind,r.text]),[['a','voice','明天見。']]);
  const rewrite={...voice,text:'不一樣的錄音',quote:'小夏重新錄了一段語音留言。'};
  assert.equal(accept({privatePhoneUpdates:[rewrite]},rewrite.quote),null);
  assert.deepEqual(Core.revealedPhones(snapshot),[]);
  assert.equal(Core.privatePhoneRecords(snapshot).length,2);
});

test('X reply revision retains only a previously accepted explicit player publication',()=>{
 const id='player-x-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 const root={id:'root',from:'them',authorId:'a',text:'公開貼文',replyTo:''};
 const user={role:'user',content:Core.xPublishPrefix(id,'root')+'我的原始留言'};
 const accepted=Core.withXPlayerPost(null,user,[root],()=>true);
 const revised=Core.normalizePatch({tweets:[{id,from:'me',text:'假冒內容'},{id:'fake',from:'me',text:'假冒另一則'},{id:'npc',from:'them',authorId:'b',replyTo:id,text:'新的角色回應'}]});
 const preserved=Core.retainXPlayerPost(revised,user,accepted);
 assert.deepEqual(preserved.tweets.map(t=>[t.id,t.text]),[[id,'我的原始留言'],['npc','新的角色回應']]);
 assert.deepEqual(Core.retainXPlayerPost(null,user,accepted).tweets,accepted.tweets);
 assert.equal(Core.retainXPlayerPost(null,user,null),null);
 assert.deepEqual(Core.retainXPlayerPost(revised,user,null).tweets.map(t=>t.id),['npc']);
 assert.deepEqual(Core.retainXPlayerPost(revised,user,{tweets:[{...accepted.tweets[0],replyTo:'other'}]}).tweets.map(t=>t.id),['npc']);
 assert.equal(Core.retainXPlayerPost(revised,{role:'user',content:'一般故事'},accepted),revised);
 const state={phoneUI:Core.empty()};
 assert.equal(Core.apply(state,preserved,'reply'),true);
 assert.equal(Core.apply(state,preserved,'reply'),false);
 assert.equal(state.phoneUI.tweets.filter(t=>t.id===id).length,1);
});

test('anonymous X replies use a separate explicit story identity and retain only accepted player evidence',()=>{
 const id='player-x-11111111-2222-3333-4444-555555555555',alias='@night_0123456789ab';
 const target={id:'root',from:'them',authorId:'npc',text:'日常'};
 const user={role:'user',content:Core.xPublishPrefix(id,'root',alias)+'匿名留言'};
 const intent=Core.xPlayerIntent(user);
 assert.equal(intent.authorHandle,alias);
 assert.equal(intent.authorId,'x-alias-0123456789ab');
 assert.equal(intent.authorName,'匿名使用者');
 assert.equal(Core.xPublishPrefix(id,'',alias),'');
 assert.equal(Core.xPlayerIntent({...user,storyImage:{data:'fixture'}}),null);
 assert.equal(Core.withXPlayerPost(null,user,[target],()=>false),null);
 assert.equal(Core.withXPlayerPost(null,user,[target,{id:'npc-alias',from:'them',authorHandle:alias,text:'另一帳號'}]),null);
 assert.equal(Core.withXPlayerPost(null,user,[target],()=>true,alias),null);
 const accepted=Core.withXPlayerPost(null,user,[target],()=>true);
 assert.equal(accepted.tweets[0].authorHandle,alias);
 assert.equal(accepted.tweets[0].from,'me');
 assert.deepEqual(Core.retainXPlayerPost(null,user,accepted).tweets,accepted.tweets);
 const forged={tweets:[{...accepted.tweets[0],authorHandle:'@night_aaaaaaaaaaaa'}]};
 assert.equal(Core.retainXPlayerPost(null,user,forged),null);
 assert.equal(Core.xAliasFromHistory([user,{role:'assistant',phonePatch:accepted}],[]),alias);
 assert.equal(Core.xAliasFromHistory([user,{role:'assistant',phonePatch:accepted,variants:[{phonePatch:null}],activeVariant:0}],[]),'');
 assert.equal(Core.xAliasFromHistory([],accepted.tweets),alias);
 assert.equal(Core.xAliasFromHistory([],[]),'');
 const shadow={phoneUI:Core.empty()};Core.apply(shadow,accepted,'turn-1');
 assert.equal(Core.xAliasFromHistory([],structuredClone(shadow.phoneUI).tweets),alias);
 assert.equal(Core.xPhotoRows([user,{role:'assistant',phonePatch:accepted}],accepted.tweets).length,0);
 const payload=Core.extract('角色讀到公開留言。'+Core.OPEN+JSON.stringify({tweets:[
   {...accepted.tweets[0],text:'冒名'},
   {id:' '+id+' ',from:'them',text:'空白前綴冒名'},
   {id:'npc-post',from:'them',authorId:'npc',replyTo:id,text:'合理的回覆'}
 ]})+Core.CLOSE);
 assert.equal(payload.text,'角色讀到公開留言。');
 assert.deepEqual(payload.patch.tweets.map(t=>t.id),['npc-post']);
 const onlyFake=Core.extract('沒有其他公開動態。'+Core.OPEN+JSON.stringify({tweets:[{...accepted.tweets[0],id:'forged'}]})+Core.CLOSE);
 assert.equal(onlyFake.text,'沒有其他公開動態。');
 assert.equal(onlyFake.patch,null);
 for(const forged of [
   {id:'other',authorId:'  X-ALIAS-0123456789ab',text:'偽造身份'},
   {id:'other',authorHandle:alias+' '.repeat(90)+'X',text:'截斷後偽造帳號'},
   {id:' '+id+' ',text:'偽造貼文ID'}
 ]){
   const result=Core.extract('正常正文'+Core.OPEN+JSON.stringify({tweets:[forged]})+Core.CLOSE);
   assert.equal(result.text,'正常正文');assert.equal(result.patch,null);
 }
});

test('a refused anonymous publication cannot acquire dependent NPC replies in either original or revised turns',()=>{
  const id='player-x-11111111-2222-3333-4444-555555555555',alias='@night_0123456789ab';
  const user={role:'user',content:Core.xPublishPrefix(id,'root',alias)+'我的匿名留言'};
  const root={id:'root',from:'them',authorId:'npc',text:'日常'};
  const patch=Core.normalizePatch({tweets:[
    {id:'nested',authorId:'npc-b',replyTo:'reaction',text:'未成立留言的間接回覆'},
    {id:'reaction',authorId:'npc-a',replyTo:id,text:'未成立留言的直接回覆'},
    {id:'independent',authorId:'npc-c',text:'獨立日常'}
  ],events:[{time:'明天',title:'原本的行程'}],xPhotoOffer:{postId:'reaction',senderId:'npc-a',kind:'scene',description:'不存在留言的照片'}});
  const denied=Core.withXPlayerPost(patch,user,[root],()=>false);
  assert.deepEqual(denied.tweets.map(t=>t.id),['independent']);
  assert.equal(denied.events[0].title,'原本的行程');
  assert.equal(denied.xPhotoOffer,undefined);
  const revised=Core.retainXPlayerPost(patch,user,denied);
  assert.deepEqual(revised.tweets.map(t=>t.id),['independent']);
  assert.equal(revised.xPhotoOffer,undefined);
  const accepted=Core.withXPlayerPost(null,user,[root],()=>true);
  const reply=Core.normalizePatch({tweets:[{id:'reaction',authorId:'npc-a',replyTo:id,text:'有效公開回覆'}]});
  assert.deepEqual(Core.retainXPlayerPost(reply,user,accepted).tweets.map(t=>t.id),[id,'reaction']);
  const onlyDependent=Core.normalizePatch({tweets:[{id:'reaction',replyTo:id,text:'不存在的回覆'}]});
  assert.equal(Core.withXPlayerPost(onlyDependent,user,[root],()=>false),null);
  assert.equal(Core.retainXPlayerPost(onlyDependent,user,null),null);
});


test('accepted player text is retained once, including when the model omitted it, and all eight replies survive',()=>{
  const display=require('../js/phone-ui-core.js').normalize({enabled:true,contactName:'A',apps:['kakao']});
  const user={role:'user',content:'【KakaoTalk｜對 A 發送訊息】第一行\n第二行'};
  const reply=Core.extract('story'+Core.OPEN+JSON.stringify({chat:[{from:'me',text:'invented copy'},...Array.from({length:8},(_,i)=>({from:'them',text:'reply '+i}))]})+Core.CLOSE);
  const patch=Core.withDMPlayerMessage(reply.patch,user,display,()=>true,'23:44');
  assert.equal(patch.chat.length,9);
  assert.equal(patch.chat[0].text,'第一行\n第二行');
  assert.equal(patch.chat.filter(m=>m.from==='me').length,1);
  const state={};assert.equal(Core.apply(state,patch,'reply-id'),true);
  assert.equal(Core.mergeDisplay(display,state.phoneUI).chat.at(-1).text,'reply 7');
  assert.equal(Core.apply(state,patch,'reply-id'),false);
  const revision=Core.withDMPlayerMessage(null,user,display,()=>true,'23:59',patch);
  assert.equal(revision.chat.length,1);assert.equal(revision.chat[0].time,'23:44');
  assert.equal(Core.withDMPlayerMessage(null,{role:'user',content:'普通故事文字'},display,()=>true),null);
});
test('group outgoing text requires the original visible recipient set',()=>{
  const display=require('../js/phone-ui-core.js').normalize({enabled:true,apps:['kakao'],contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[{id:'ab',name:'AB',participants:['a','b']}]});
  const target=Core.groupPhotoTarget(display.threads[0],'AB',display.contacts);
  const user={role:'user',content:target.prefix+'群組訊息'};
  assert.equal(Core.withDMPlayerMessage(null,user,display,()=>false),null);
  const patch=Core.withDMPlayerMessage(null,user,display,()=>true);
  assert.equal(patch.threads[0].id,'ab');assert.equal(patch.threads[0].messages[0].from,'me');
  assert.equal(Core.withDMPlayerMessage(null,user,{...display,threads:[{...display.threads[0],participants:['a','c']}]},()=>true),null);
});

test('public IG story requires known publisher and public story evidence; replay deduplicates',()=>{
  const UI=require('../js/phone-ui-core.js');
  const display=UI.normalize({contactName:'林曼',userName:'玩家',apps:['instagram']});
  const quote='林曼公開發布限時動態。';
  const row={id:'ig-1',authorId:'林曼',authorName:'林曼',visibility:'public',text:'雨夜',quote,time:'21:10'};
  const patch=Core.normalizePatch({igStories:[row]});
  assert.equal(Core.scopedIgStories(patch,display,'沒有發布',true),null);
  assert.equal(Core.scopedIgStories(patch,display,quote,false),null);
  assert.equal(Core.scopedIgStories(patch,{...display,apps:['x']},quote,true),null);
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igStories:[{...row,authorId:'unknown'}]}),display,quote,true),null);
  assert.equal(Core.normalizePatch({igStories:[{...row,visibility:'private'}]}),null);
  const state={};assert.equal(Core.apply(state,Core.scopedIgStories(patch,display,quote,true),'ig-turn'),true);
  assert.equal(Core.apply(state,patch,'ig-turn'),false);
  assert.equal(Core.scopedIgStories(patch,display,quote,true,state.phoneUI),null);
  assert.equal(Core.notifications(state.phoneUI)[0].targetId,'ig-1');
  assert.equal(Core.mergeDisplay(display,state.phoneUI).igStories[0].text,'雨夜');
  assert.equal(Core.mergeDisplay(display,state.phoneUI).instagram.messages.length,0);
  Core.apply(state,{chat:[{text:'next'}]},'next-turn');
  assert.equal(state.phoneUI.igStories.length,1);
});

test('IG photo visualization is bound to exact public publication and selected reply',()=>{
  const UI=require('../js/phone-ui-core.js');
  const display=UI.normalize({contactName:'林曼',userName:'玩家',apps:['instagram']});
  const quote='林曼公開發布照片限時動態。';
  const row={id:'ig-photo',authorId:'林曼',authorName:'林曼',visibility:'public',text:'雨夜',quote,time:'21:10',photoDescription:'窗外雨夜，路燈照亮街道',src:'https://invalid.example/never-fetch.png'};
  const patch=Core.scopedIgStories(Core.normalizePatch({igStories:[row]}),display,quote,true);
  assert.equal(patch.igStories[0].photoDescription,row.photoDescription);
  assert.equal(patch.igStories[0].src,undefined);
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igStories:[row]}),display,'沒發布',true),null);
  assert.equal(Core.normalizePatch({igStories:[{...row,quote:'林曼公開發布限時動態。'}]}).igStories[0].photoDescription,undefined);
  assert.equal(Core.normalizePatch({igStories:[{...row,visibility:'private'}]}),null);
  const state={};Core.apply(state,patch,'photo-turn');
  const saved=Core.mergeDisplay(display,state.phoneUI).igStories[0];
  const source={role:'assistant',id:'photo-turn',phonePatch:patch};
  const ref=Core.igPhotoRef(saved,[source]);
  assert.equal(ref.messageId,'photo-turn');
  assert.equal(ref.key,JSON.stringify(['ig-story-photo','林曼','ig-photo']));
  assert.equal(Core.igPhotoRef({...saved,photoDescription:'不同照片'},[source]),null);
  assert.equal(Core.igPhotoRef(saved,[{...source,variants:[{phonePatch:patch},{phonePatch:null}],activeVariant:1}]),null);
  assert.equal(Core.igPhotoRef(saved,[{...source,role:'user'}]),null);
});

test('public Instagram posts have independent identity, notices, storage and photo links',()=>{
  const UI=require('../js/phone-ui-core.js');
  const display=UI.normalize({contactName:'林曼',userName:'玩家',apps:['instagram']});
  const story={id:'same',authorId:'林曼',authorName:'林曼',visibility:'public',text:'短暫動態',quote:'林曼公開發布限時動態。'};
  const post={...story,text:'一般貼文',quote:'林曼公開發布照片貼文。',photoDescription:'海邊'};
  const patch=Core.normalizePatch({igPosts:[post],igStories:[story]});
  const accepted=Core.scopedIgStories(patch,display,story.quote+post.quote,true);
  assert.equal(accepted.igPosts.length,1);
  assert.equal(accepted.igStories.length,1);
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igPosts:[{...post,quote:story.quote}]}),display,story.quote,true),null);
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igPosts:[{...post,authorId:'unknown'}]}),display,post.quote,true),null);
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igPosts:[post]}),display,post.quote,false),null);
  assert.equal(Core.normalizePatch({igPosts:[{...post,visibility:'private'}]}),null);
  const state={};Core.apply(state,accepted,'ig-both');
  const merged=Core.mergeDisplay(display,state.phoneUI);
  assert.deepEqual(Core.notifications(state.phoneUI).map(n=>n.targetId),['same','post:same']);
  assert.equal(merged.igPosts[0].text,'一般貼文');
  assert.equal(merged.igStories[0].text,'短暫動態');
  const message={role:'assistant',id:'ig-both',phonePatch:accepted};
  assert.equal(Core.igPhotoRef(merged.igPosts[0],[message]),null);
  assert.equal(Core.igPhotoRef(merged.igPosts[0],[message],'post').key,'["ig-post-photo","林曼","same"]');
  Core.apply(state,{chat:[{text:'later'}]},'later');
  assert.equal(state.phoneUI.igPosts.length,1);
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igPosts:[post]}),display,post.quote,true,state.phoneUI),null);
});

test('fictional friend proposals require story evidence and explicit player decision',()=>{
  const UI=require('../js/phone-ui-core.js');
  const base=UI.normalize({contactName:'林曼',userName:'小夏',apps:['kakao'],contacts:[{id:'old',name:'原有好友'}]});
  const row={id:'new-person',name:'阿青',quote:'阿青向你發出好友申請。',time:'18:20'};
  const raw=Core.normalizePatch({friendRequests:[row],contacts:[{id:row.id,name:row.name},{id:'other',name:'另一人'}],threads:[{id:'premature',name:row.name,participants:[row.id],messages:[{text:'不應提前收到'}]}]});
  const accepted=Core.scopedFriendActivity(raw,base,row.quote,true,{role:'user',content:'繼續故事'});
  assert.equal(accepted.friendRequests.length,1);
  assert.deepEqual(accepted.contacts.map(c=>c.id),['other']);
  assert.equal(accepted.threads.length,0);
  const only=Core.normalizePatch({friendRequests:[row]});
  assert.equal(Core.scopedFriendActivity(only,base,'她看著你。',true,{role:'user',content:'繼續故事'}),null);
  assert.equal(Core.scopedFriendActivity(only,base,row.quote,false,{role:'user',content:'繼續故事'}),null);
  assert.equal(Core.scopedFriendActivity(only,{...base,apps:['x']},row.quote,true,{role:'user',content:'繼續故事'}),null);
  assert.equal(Core.scopedFriendActivity(only,{...base,contacts:[{id:row.id,name:'既有人物'}]},row.quote,true,{role:'user',content:'繼續故事'}),null);
  const fake=Core.extract('普通正文。'+Core.OPEN+JSON.stringify({friendDecisions:[{id:row.id,name:row.name,choice:'accept'}]})+Core.CLOSE);
  assert.equal(fake.patch,null);assert.equal(fake.text,'普通正文。');
  const state={};Core.apply(state,accepted,'friend-proposal');
  let display=Core.mergeDisplay(base,state.phoneUI);
  assert.deepEqual(UI.visibleFriendRequests(display).map(r=>r.id),[row.id]);
  assert.equal(display.contacts.some(c=>c.id===row.id),false);
  assert.equal(display.threads.some(t=>t.name===row.name),false);
  assert.deepEqual(Core.notifications(state.phoneUI).map(n=>n.targetId),['friend-request:'+row.id]);
  assert.equal(Core.scopedFriendActivity(only,display,row.quote,true,{role:'user',content:'繼續故事'},state.phoneUI),null);
  assert.equal(Core.scopedFriendActivity(null,display,'',false,{role:'user',content:'隨便說說'},state.phoneUI),null);
  const user={role:'user',content:Core.friendChoiceText(row,'accept')};
  const decision=Core.scopedFriendActivity(null,display,'已接受。',false,user,state.phoneUI);
  assert.deepEqual(decision.friendDecisions,[{id:row.id,name:row.name,choice:'accept'}]);
  Core.apply(state,decision,'friend-accept');
  display=Core.mergeDisplay(base,state.phoneUI);
  assert.equal(UI.visibleFriendRequests(display).length,0);
  assert.deepEqual(display.contacts.map(c=>c.id),['old','other',row.id]);
  const thread=display.threads.find(t=>t.id===UI.friendThreadId(row.id));
  assert.deepEqual(thread.participants,[row.id]);assert.equal(thread.messages.length,0);
  assert.equal(Core.notifications(state.phoneUI)[0].read,true);
  assert.equal(Core.scopedFriendActivity(null,display,'再次接受。',false,user,state.phoneUI),null);
  const revised=Core.scopedFriendActivity(null,display,'不同回覆。',false,user,state.phoneUI,decision);
  assert.deepEqual(revised.friendDecisions,decision.friendDecisions);
  assert.equal(Core.scopedFriendActivity(null,display,'',false,{role:'user',content:Core.friendChoiceText(row,'decline')},state.phoneUI,decision),null);
  const declined={};Core.apply(declined,only,'proposal');
  const rejection=Core.scopedFriendActivity(null,Core.mergeDisplay(base,declined.phoneUI),'拒絕。',false,{role:'user',content:Core.friendChoiceText(row,'decline')},declined.phoneUI);
  Core.apply(declined,rejection,'decline');
  const rejected=Core.mergeDisplay(base,declined.phoneUI);
  assert.equal(UI.visibleFriendRequests(rejected).length,0);
  assert.equal(rejected.contacts.some(c=>c.id===row.id),false);
  assert.equal(rejected.threads.length,0);
  assert.equal(Core.scopedFriendActivity(only,rejected,row.quote,true,{role:'user',content:'繼續故事'},declined.phoneUI),null);
});

test('Instagram selected audience is explicit and bound to this phone owner',()=>{
  const UI=require('../js/phone-ui-core.js'),Player=require('../js/phone-player-core.js');
  const base=UI.normalize({contactName:'林曼',userName:'小夏',apps:['instagram'],contacts:[{id:'friend-a',name:'阿青'}]});
  const row={id:'selected',authorId:'林曼',authorName:'林曼',visibility:'selected',audience:{owner:'小夏',npcIds:['friend-a']},text:'僅指定對象的內容',quote:'林曼發布照片限時動態，僅小夏與阿青可見。',photoDescription:'一張窗景'};
  const patch=Core.normalizePatch({igStories:[row]});
  assert.deepEqual(patch.igStories[0].audience,row.audience);
  assert.equal(Core.scopedIgStories(patch,base,row.quote,true).igStories.length,1);
  assert.equal(Core.scopedIgStories(patch,{...base,userName:'其他玩家'},row.quote,true),null);
  assert.equal(Core.scopedIgStories(patch,base,'沒有發布。',true),null);
  const other={...row,audience:{owner:'',npcIds:['friend-a']},quote:'林曼發布限時動態，僅阿青可見。'};
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igStories:[other]}),base,other.quote,true),null);
  const missing={...row,quote:'林曼發布照片限時動態，僅小夏可見。'};
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igStories:[missing]}),base,missing.quote,true),null);
  assert.equal(Core.normalizePatch({igStories:[{...row,visibility:'public'}]}),null);
  const state={};Core.apply(state,patch,'selected-turn');
  const display=Core.mergeDisplay(base,state.phoneUI);
  assert.equal(UI.visibleIgStories(display).length,1);
  assert.equal(UI.visibleIgStories({...display,userName:'其他玩家'}).length,0);
  state.phoneUI.notifications[0].read=true;
  assert.equal(Player.ownerDescription(state,base,display).includes(row.text),false);
  const message={role:'assistant',id:'selected-turn',phonePatch:patch};
  assert.ok(Core.igPhotoRef(row,[message]));
  assert.equal(Core.igPhotoRef({...row,audience:{owner:'小夏',npcIds:[]}},[message]),null);
  const post={...row,id:'selected-post',quote:'林曼發布照片貼文，僅小夏與阿青可見。'};
  const postPatch=Core.scopedIgStories(Core.normalizePatch({igPosts:[post]}),base,post.quote,true);
  assert.equal(postPatch.igPosts.length,1);
  assert.equal(Core.scopedIgStories(Core.normalizePatch({igPosts:[post]}),{...base,userName:'其他玩家'},post.quote,true),null);
  Core.apply(state,postPatch,'selected-post-turn');
  const merged=Core.mergeDisplay(base,state.phoneUI);
  assert.equal(UI.visibleIgPosts(merged).length,1);
  assert.equal(UI.visibleIgPosts({...merged,userName:'其他玩家'}).length,0);
  state.phoneUI.notifications.forEach(n=>{n.read=true;});
  assert.equal(Player.ownerDescription(state,base,merged).includes(post.text),false);
});

test('public Instagram comments retain only explicit player actions and exact public post identity',()=>{
 const UI=require('../js/phone-ui-core.js');
 const row={id:'post-a',authorId:'林曼',authorName:'林曼',visibility:'public',text:'街景',quote:'林曼公開發布貼文。',time:''};
 const base=UI.normalize({userName:'小夏',contactName:'林曼',apps:['instagram']});
 const state={};Core.apply(state,{igPosts:[row]},'post-turn');
 const display=Core.mergeDisplay(base,state.phoneUI),post=display.igPosts[0];
 const id='player-ig-12345678-1234-4123-8123-123456789abc';
 const user={role:'user',content:Core.igCommentPrefix(id,post,'小夏')+'好漂亮'};
 const patch=Core.withIgComment(null,user,display);
 assert.equal(patch.igComments[0].text,'好漂亮');
 assert.equal(Core.extract('正文'+Core.OPEN+JSON.stringify(patch)+Core.CLOSE).patch,null);
 assert.equal(Core.withIgComment(null,user,{...display,userName:'別人'}),null);
 assert.equal(Core.withIgComment(null,user,{...display,igPosts:[{...post,visibility:'selected',audience:{owner:'小夏',npcIds:[]}}]}),null);
 Core.apply(state,patch,'comment-turn');
 const merged=Core.mergeDisplay(base,state.phoneUI);
 assert.equal(UI.visibleIgComments(merged,post).length,1);
 assert.equal(Core.withIgComment(null,user,merged),null);
 assert.deepEqual(Core.withIgComment(null,user,merged,patch),patch);
 assert.equal(Core.withIgComment(null,user,merged,{}),null);
 assert.equal(UI.visibleIgComments({...merged,userName:'別人'},post).length,0);
 const revised={...post,text:'新版'};
 assert.equal(UI.visibleIgComments({...merged,igPosts:[revised]},revised).length,0);
});

test('NPC Instagram comments require known author, exact public parent and story evidence',()=>{
 const UI=require('../js/phone-ui-core.js');
 const base=UI.normalize({userName:'小夏',contactName:'林曼',apps:['instagram'],contacts:[{id:'a',name:'阿青'}]});
 const post={id:'p',authorId:'林曼',authorName:'林曼',visibility:'public',text:'街景',quote:'林曼公開發布貼文。'};
 const row={id:'npc-comment',postId:'p',authorId:'a',authorName:'阿青',text:'好看',quote:'阿青在林曼的公開貼文留言。'};
 const state={};Core.apply(state,{igPosts:[post]},'post');
 const display=Core.mergeDisplay(base,state.phoneUI);
 const raw=Core.normalizePatch({igNpcComments:[row]});
 const accepted=Core.scopedIgNpcComments(raw,display,row.quote,true,{role:'user',content:'繼續'});
 assert.equal(accepted.igNpcComments[0].postKey,UI.igPostKey(display.igPosts[0]));
 assert.equal(Core.scopedIgNpcComments(raw,display,'無留言',true),null);
 assert.equal(Core.scopedIgNpcComments(raw,display,row.quote,false,{role:'user',content:'其他私訊'}),null);
 assert.equal(Core.scopedIgNpcComments(Core.normalizePatch({igNpcComments:[{...row,authorId:'unknown'}]}),display,row.quote,true),null);
 assert.equal(Core.scopedIgNpcComments(raw,{...display,igPosts:[{...display.igPosts[0],visibility:'selected',audience:{owner:'小夏',npcIds:[]}}]},row.quote,true),null);
 const id='player-ig-12345678-1234-4123-8123-123456789abc';
 const user={role:'user',content:Core.igCommentPrefix(id,display.igPosts[0],'小夏')+'晚安'};
 assert.ok(Core.scopedIgNpcComments(raw,display,row.quote,false,user));
 Core.apply(state,accepted,'comment');
 const merged=Core.mergeDisplay(base,state.phoneUI);
 assert.equal(UI.visibleIgNpcComments(merged,merged.igPosts[0])[0].authorName,'阿青');
 assert.equal(Core.notifications(state.phoneUI).at(-1).targetId,'post:p');
 assert.equal(Core.scopedIgNpcComments(raw,merged,row.quote,true),null);
 const changed={...merged.igPosts[0],text:'不同版本'};
 assert.equal(UI.visibleIgNpcComments({...merged,igPosts:[changed]},changed).length,0);
 assert.equal(UI.visibleIgNpcComments({...merged,contacts:[]},merged.igPosts[0]).length,0);
});

test('incoming call evidence is scoped to an exact known caller and phone owner',()=>{
 const UI=require('../js/phone-ui-core.js'),I=require('../js/phone-interaction-core.js');
 const display=UI.normalize({userName:'小夏',contactName:'林曼',apps:['phone','kakao']});
 const row={id:'call-1',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
 const raw=Core.normalizePatch({incomingCalls:[row]});
 const patch=Core.scopedIncomingCalls(raw,display,row.quote,true);
 assert.equal(patch.incomingCalls.length,1);
 assert.equal(Core.scopedIncomingCalls(raw,display,'她沒有來電。',true),null);
 assert.equal(Core.scopedIncomingCalls(raw,{...display,userName:'其他人'},row.quote,true),null);
 assert.equal(Core.scopedIncomingCalls(raw,display,row.quote,false),null);
 assert.equal(Core.scopedIncomingCalls(raw,{...display,apps:['phone']},row.quote,true),null);
 const state={};Core.apply(state,patch,'incoming');
 const phone=Core.mergeDisplay(display,state.phoneUI);
 assert.equal(Core.notifications(state.phoneUI)[0].targetId,'incoming:call-1');
 assert.equal(Core.scopedIncomingCalls(raw,phone,row.quote,true,state.phoneUI),null);
 const choice=I.chooseIncoming(phone,null,row,'decline');
 assert.equal(I.incomingChoices(phone,choice)[0].choice,'decline');
 assert.equal(I.chooseIncoming(phone,choice,row,'answer'),null);
 assert.equal(I.incomingChoices({...phone,incomingCalls:[{...row,time:'19:00'}]},choice).length,0);
 Core.apply(state,{chat:[{text:'later'}]},'later');
 assert.equal(state.phoneUI.incomingCalls.length,1);
});

test('missed calls are explicit story outcomes for an existing exact pending call',()=>{
 const UI=require('../js/phone-ui-core.js'),I=require('../js/phone-interaction-core.js'),Player=require('../js/phone-player-core.js');
 const base=UI.normalize({userName:'小夏',contactName:'林曼',apps:['phone','kakao']});
 const call={id:'call-1',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
 const state={};Core.apply(state,Core.scopedIncomingCalls(Core.normalizePatch({incomingCalls:[call]}),base,call.quote,true),'call-turn');
 const phone=Core.mergeDisplay(base,state.phoneUI);
 const row={id:call.id,quote:'林曼打給小夏的電話無人接聽，響鈴結束。'};
 const raw=Core.normalizePatch({missedIncoming:[row]});
 assert.equal(Core.scopedMissedIncoming(raw,phone,'繼續散步。',true),null);
 assert.equal(Core.scopedMissedIncoming(raw,phone,row.quote,false),null);
 assert.equal(Core.scopedMissedIncoming(raw,{...phone,userName:'其他人'},row.quote,true),null);
 assert.equal(Core.scopedMissedIncoming(raw,phone,row.quote,true,I.chooseIncoming(phone,null,call,'decline')),null);
 const patch=Core.scopedMissedIncoming(raw,phone,row.quote,true);
 assert.equal(patch.missedIncoming[0].fingerprint,I.incomingFingerprint(call));
 assert.ok(Player.ownerDescription(state,base,phone).includes('"status":"pending"'));
 Core.apply(state,patch,'missed-turn');
 const merged=Core.mergeDisplay(base,state.phoneUI);
 assert.equal(UI.visibleMissedIncoming(merged).length,1);
 assert.equal(UI.visibleMissedIncoming({...merged,incomingCalls:[{...call,time:'19:00'}]}).length,0);
 assert.deepEqual(Core.notifications(state.phoneUI).map(n=>[n.label,n.read]),[['林曼 來電',true],['未接來電',false]]);
 assert.equal(Core.scopedMissedIncoming(raw,merged,row.quote,true),null);
 assert.ok(Player.ownerDescription(state,base,merged).includes('"status":"missed"'));
 Core.apply(state,patch,'duplicate');
 assert.equal(Core.notifications(state.phoneUI).filter(n=>n.label==='未接來電').length,1);
});

test('voicemail is optional, attached to an exact missed call and never implied by silence',()=>{
 const UI=require('../js/phone-ui-core.js'),I=require('../js/phone-interaction-core.js'),Player=require('../js/phone-player-core.js');
 const base=UI.normalize({userName:'小夏',contactName:'林曼',apps:['phone','kakao']});
 const call={id:'voice-a',authorId:'林曼',authorName:'林曼',owner:'小夏',threadId:'',time:'18:20',quote:'林曼打電話給小夏。'};
 const state={};Core.apply(state,Core.scopedIncomingCalls(Core.normalizePatch({incomingCalls:[call]}),base,call.quote,true),'call');
 const phone=Core.mergeDisplay(base,state.phoneUI);
 const missed={id:call.id,quote:'林曼打給小夏的電話無人接聽，響鈴結束。',voicemail:'晚點見。'};
 const raw=Core.normalizePatch({missedIncoming:[missed]});
 assert.equal(Core.scopedMissedIncoming(raw,phone,missed.quote,true).missedIncoming[0].voicemail,undefined);
 const left={...missed,quote:'林曼打給小夏的電話無人接聽，留下語音留言。'};
 const negative={...missed,quote:'林曼打給小夏的電話無人接聽，沒有留下語音留言。'};
 assert.equal(Core.scopedMissedIncoming(Core.normalizePatch({missedIncoming:[negative]}),phone,negative.quote,true).missedIncoming[0].voicemail,undefined);
 const candidate=Core.normalizePatch({missedIncoming:[left]});
 assert.equal(Core.scopedMissedIncoming(candidate,phone,left.quote,true,I.chooseIncoming(phone,null,call,'decline')),null);
 assert.equal(Core.scopedMissedIncoming(candidate,{...phone,userName:'其他人'},left.quote,true),null);
 const patch=Core.scopedMissedIncoming(candidate,phone,left.quote,true);
 assert.equal(patch.missedIncoming[0].voicemail,'晚點見。');
 Core.apply(state,patch,'missed');
 const merged=Core.mergeDisplay(base,state.phoneUI);
 assert.equal(UI.visibleMissedIncoming(merged)[0].voicemail,'晚點見。');
 assert.equal(UI.visibleMissedIncoming({...merged,incomingCalls:[{...call,time:'19:00'}]}).length,0);
 assert.equal(Player.ownerDescription(state,base,merged).includes('晚點見。'),false);
 assert.equal(Core.scopedMissedIncoming(candidate,merged,left.quote,true),null);
});

test('Instagram comments preserve accepted turn order without inventing legacy chronology',()=>{
 const UI=require('../js/phone-ui-core.js');
 const base=UI.normalize({userName:'小夏',contactName:'林曼',apps:['instagram']});
 const post={id:'p-order',authorId:'林曼',authorName:'林曼',visibility:'public',text:'街景',quote:'林曼公開發布貼文。'};
 const state={};Core.apply(state,{igPosts:[post]},'post');
 const display=()=>Core.mergeDisplay(base,state.phoneUI);
 const npc=(id,text)=>({id,postId:post.id,authorId:'林曼',authorName:'林曼',text,quote:'林曼在林曼的公開貼文留言。',postKey:UI.igPostKey(display().igPosts[0])});
 const first=npc('npc-first','先留言');
 Core.apply(state,{igNpcComments:[first]},'npc-first');
 const player={id:'player-ig-12345678-1234-4123-8123-123456789abc',postId:post.id,owner:'小夏',text:'玩家回應',postKey:UI.igPostKey(display().igPosts[0])};
 const second=npc('npc-second','再回應');
 Core.apply(state,{igComments:[player],igNpcComments:[second]},'response');
 const ordered=()=>UI.orderedIgComments(display(),display().igPosts[0]).map(row=>row.id);
 assert.deepEqual(ordered(),[first.id,player.id,second.id]);
 Core.apply(state,{chat:[{text:'later'}]},'later');
 assert.deepEqual(ordered(),[first.id,player.id,second.id]);
 const copied=JSON.parse(JSON.stringify(display()));
 assert.deepEqual(UI.orderedIgComments(copied,copied.igPosts[0]).map(row=>row.id),ordered());
 assert.deepEqual(UI.orderedIgComments({...copied,userName:'其他玩家'},copied.igPosts[0]).map(row=>row.id),[first.id,second.id]);
 assert.deepEqual(UI.orderedIgComments({...copied,igCommentOrder:undefined},copied.igPosts[0]).map(row=>row.id),[player.id,first.id,second.id]);
 assert.deepEqual(UI.igCommentOrder(['unknown',first.id,first.id],copied.igComments,copied.igNpcComments),[first.id,player.id,second.id]);
});

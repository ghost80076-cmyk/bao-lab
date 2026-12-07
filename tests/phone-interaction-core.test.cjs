const {test}=require('node:test');
const assert=require('node:assert/strict');
const Core=require('../js/phone-interaction-core.js');
const Phone=require('../js/phone-ui-core.js');
const Player=require('../js/phone-player-core.js');
const target=(app,id)=>({app,id});
function fixture(){return Phone.normalize({userName:'玩家',apps:['notes','photos','kakao'],
  contacts:[{id:'friend',name:'好友'}],threads:[{id:'secret-chat',name:'秘密聊天室',messages:[{text:'未公開訊息'}]}],
  notes:[{id:'clue',title:'線索',text:'相簿密碼是 0427。'},{id:'safe',title:'保險箱',text:'秘密筆記'}],
  photos:[{id:'photo',title:'隱藏照片',src:'assets/rain.jpg',caption:'秘密照片內容'}],
  interactions:{version:1,locks:[{target:target('notes','safe'),code:'0427',hint:'四位數'},
    {target:target('photos','photo'),hidden:true},{target:target('kakao','secret-chat'),hidden:true}],
    events:[{id:'read-clue',when:{action:'read',target:target('notes','clue')},unlock:[],notification:'找到密碼線索'},
      {id:'open-safe',when:{action:'unlock',target:target('notes','safe')},requires:[{action:'read',target:target('notes','clue')}],unlock:[target('photos','photo')],notification:'相簿新增照片'},
      {id:'read-photo',when:{action:'read',target:target('photos','photo')},unlock:[target('kakao','secret-chat')],notification:'聊天室已解鎖'}]}});}
test('reading, exact passwords, prerequisites and cross-App chains persist once',()=>{
  const phone=fixture(), original=JSON.stringify(phone);
  assert.deepEqual(Core.validate(phone),[]);
  assert.deepEqual(Core.visibleItems(phone,null,'photos'),[]);
  assert.equal(Core.open(phone,null,target('photos','photo'),'0427').ok,false);
  assert.equal(Core.open(phone,null,target('notes','safe'),'wrong').ok,false);
  const first=Core.open(phone,null,target('notes','clue'));
  assert.deepEqual(first.notifications,['找到密碼線索']);
  assert.equal(Core.open(phone,first.progress,target('notes','clue')).changed,false);
  const unlocked=Core.open(phone,first.progress,target('notes','safe'),'0427');
  assert.deepEqual(unlocked.notifications,['相簿新增照片']);
  assert.equal(Core.access(phone,unlocked.progress,target('photos','photo')).hidden,false);
  assert.equal(Core.access(phone,unlocked.progress,target('kakao','secret-chat')).hidden,true);
  const read=Core.open(phone,JSON.parse(JSON.stringify(unlocked.progress)),target('photos','photo'));
  assert.equal(Core.access(phone,read.progress,target('kakao','secret-chat')).locked,false);
  assert.deepEqual(Core.open(phone,read.progress,target('photos','photo')).notifications,[]);
  assert.equal(JSON.stringify(phone),original);
});
test('a prerequisite fulfilled later resolves pending events without reentering the password',()=>{
  const phone=fixture();
  const opened=Core.open(phone,null,target('notes','safe'),'0427');
  assert.equal(Core.access(phone,opened.progress,target('photos','photo')).hidden,true);
  const clue=Core.open(phone,opened.progress,target('notes','clue'));
  assert.equal(Core.access(phone,clue.progress,target('photos','photo')).locked,false);
});
test('cycles terminate and each authored event runs once',()=>{
  const phone=fixture();
  phone.interactions.events.push({id:'cycle',when:{action:'unlock',target:target('photos','photo')},requires:[],unlock:[target('notes','safe')],notification:'連鎖'});
  const clue=Core.open(phone,null,target('notes','clue'));
  const result=Core.open(phone,clue.progress,target('notes','safe'),'0427');
  assert.deepEqual(result.progress.fired,['read-clue','open-safe','cycle']);
  assert.equal(Core.open(phone,result.progress,target('notes','safe')).changed,false);
});
test('locked and hidden payloads and passwords are absent from prompt descriptions',()=>{
  const phone=fixture();
  phone.contacts.push({id:'hidden-person',name:'NEVER_CONTACT'});
  phone.threads[0].participants=['hidden-person'];
  const visible=Core.forPrompt(phone,null);
  assert.deepEqual(visible.notes.map(x=>x.id),['clue']);
  assert.deepEqual(visible.photos,[]);assert.deepEqual(visible.threads,[]);
  const prompt=Player.ownerDescription({},phone);
  for(const secret of ['0427','秘密筆記','隱藏照片','秘密聊天室','read-photo','NEVER_CONTACT'])assert.equal(prompt.includes(secret),false,secret);
  const state={};state.phoneInteractions=Core.open(phone,null,target('notes','safe'),'0427').progress;
  assert.ok(Player.ownerDescription(state,phone).includes('保險箱'));
  assert.equal(Player.ownerDescription(state,phone).includes('0427'),false);
});
test('invalid references, unsupported effects and malformed input fail without mutating progress',()=>{
  const variants=[
    p=>p.interactions.locks.push({target:target('notes','missing')}),
    p=>p.interactions.events[0].unlock=[target('notes','clue')],
    p=>p.interactions.events[0].script='alert(1)',
    p=>p.interactions.events[0].notification=42,
    p=>p.interactions.locks.push(p.interactions.locks[0]),
    p=>p.interactions.events.push(p.interactions.events[0]),
    p=>p.interactions.version=2
  ];
  for(const mutate of variants){
    const phone=fixture();mutate(phone);const before=JSON.stringify(phone);
    assert.ok(Core.validate(phone).length);
    assert.equal(Core.open(phone,null,target('notes','clue')).ok,false);
    assert.equal(JSON.stringify(phone),before);
  }
  const p=Core.progress(fixture(),{version:1,read:['notes:clue','notes:clue','notes:missing'],unlocked:['photos:photo','notes:clue'],fired:['missing']});
  assert.deepEqual(p,{version:1,read:['notes:clue'],unlocked:['photos:photo'],fired:[]});
});
test('legacy phone surfaces remain unchanged and player JSON preserves authored mechanisms',()=>{
  const legacy=Phone.normalize({chat:[{text:'舊訊息'}]});
  assert.equal(legacy.interactions,null);
  assert.deepEqual(Core.forPrompt(legacy,null),legacy);
  const phone=fixture();
  const state={phoneSurface:{version:1,enabled:true,data:{interactions:phone.interactions}}};
  assert.deepEqual(Player.resolve(phone,state).interactions,phone.interactions);
  const badState={phoneInteractions:{version:1,unlocked:[],read:[],fired:[]}};
  Core.open(phone,badState.phoneInteractions,target('notes','safe'),'incorrect');
  assert.deepEqual(badState.phoneInteractions,{version:1,unlocked:[],read:[],fired:[]});
});

test('invalid conditions remain closed after normalization instead of dropping requirements',()=>{
  for(const corrupt of [
    p=>p.interactions.events[1].requires=[{action:'script',target:{app:'notes',id:'clue'}}],
    p=>p.interactions.version=2,
    p=>p.interactions.events[1].requires='broken'
  ]){
    const source=fixture();corrupt(source);
    const phone=Phone.normalize(source);
    assert.equal(phone.interactions.invalid,true);
    assert.deepEqual(Core.visibleItems(phone,null,'notes'),[]);
    assert.deepEqual(Core.forPrompt(phone,null).notes,[]);
    assert.equal(Core.open(phone,null,{app:'notes',id:'safe'},'0427').ok,false);
    assert.equal(Phone.normalize(phone).interactions.invalid,true);
  }
});


test('reading a specific X post can unlock a cross-App clue without a new model call',()=>{
  const phone=Phone.normalize({apps:['x','notes'],
    tweets:[{id:'witness-post',authorName:'目擊者',text:'剛剛發生的事'}],
    notes:[{id:'clue',title:'後續資料',text:'隱藏線索'}],
    interactions:{version:1,
      locks:[{target:{app:'notes',id:'clue'},hidden:true}],
      events:[{id:'social-unlock',when:{action:'read',target:{app:'x',id:'witness-post'}},
        unlock:[{app:'notes',id:'clue'}],notification:'線索已開啟'}]
    }});
  assert.deepEqual(Core.validate(phone),[]);
  assert.equal(Core.access(phone,null,{app:'notes',id:'clue'}).hidden,true);
  const result=Core.open(phone,null,{app:'x',id:'witness-post'});
  assert.equal(result.ok,true);
  assert.deepEqual(result.progress.read,['x:witness-post']);
  assert.deepEqual(result.notifications,['線索已開啟']);
  assert.equal(Core.access(phone,result.progress,{app:'notes',id:'clue'}).hidden,false);
  assert.equal(Core.open(phone,result.progress,{app:'x',id:'witness-post'}).changed,false);
});

test('explicit ongoing discovery gates same-account later posts but not legacy initial-only rules',()=>{
  const Story=require('../js/phone-story-core.js');
  const seed={id:'night-seed',authorId:'alias',authorHandle:'@night',text:'SEED_LOCAL'};
  const later={id:'night-new',authorId:'alias',authorHandle:'@night',text:'LATER_LOCAL'};
  const other={id:'other',authorId:'other',authorHandle:'@night',text:'other person'};
  const original=Phone.normalize({apps:['x','notes'],notes:[{id:'clue',text:'clue'}],tweets:[seed],
    interactions:{version:1,locks:[{target:target('x','night-seed'),hidden:true}],events:[
      {id:'event-discover-account-live',when:{action:'read',target:target('notes','clue')},unlock:[target('x','night-seed')]}
    ]}});
  const overlay={version:1,tweets:[later,other]};
  const display=Story.mergeDisplay(original,overlay);
  assert.deepEqual(Core.visibleItems(display,null,'x').map(t=>t.id),['other']);
  assert.equal(Core.open(display,null,target('x','night-new')).ok,false);
  assert.equal(Player.ownerDescription({phoneUI:overlay},original,display).includes('night-new'),false);
  const state=Core.open(display,null,target('notes','clue')).progress;
  assert.deepEqual(Core.visibleItems(display,state,'x').map(t=>t.id),['night-seed','night-new','other']);
  const opened=Core.open(display,state,target('x','night-new'));
  assert.equal(opened.ok,true);
  assert.equal(Player.ownerDescription({phoneInteractions:opened.progress,phoneUI:overlay},original,display).includes('LATER_LOCAL'),false);
  assert.equal(Core.visibleItems(display,null,'x').length,1);
  const saturated=Story.mergeDisplay(original,{version:1,tweets:[...Array.from({length:80},(_,i)=>({id:'new-'+i,text:'public'})),{...seed,text:'forged'}]});
  assert.equal(saturated.tweets.length,80);
  assert.equal(saturated.tweets.find(t=>t.id===seed.id).text,seed.text);
  assert.equal(Core.validate(saturated).length,0);
  assert.equal(Core.access(saturated,null,target('x',seed.id)).hidden,true);
  const legacy=structuredClone(original);legacy.interactions.events[0].id='event-discover-account';
  assert.equal(Core.access(Story.mergeDisplay(legacy,overlay),null,target('x','night-new')).hidden,false);
  const invalid=structuredClone(original);invalid.interactions.events[0].unlock=[target('x','other')];
  assert.ok(Core.validate(invalid).length);
});

test('an incomplete social identity cannot bypass any matching opted-in discovery boundary',()=>{
  const Story=require('../js/phone-story-core.js');
  const authored=Phone.normalize({apps:['x','notes'],
    notes:[{id:'clue-a',text:'線索 A'},{id:'clue-b',text:'線索 B'}],
    tweets:[
      {id:'seed-a',authorId:'npc',authorHandle:'@night_a',text:'SECRET_A'},
      {id:'seed-b',authorId:'npc',authorHandle:'@night_b',text:'SECRET_B'}
    ],
    interactions:{version:1,locks:[
      {target:target('x','seed-a'),hidden:true},{target:target('x','seed-b'),hidden:true}
    ],events:[
      {id:'event-discover-account-live',when:{action:'read',target:target('notes','clue-a')},unlock:[target('x','seed-a')]},
      {id:'event-discover-account-live-2',when:{action:'read',target:target('notes','clue-b')},unlock:[target('x','seed-b')]}
    ]}});
  const overlay={version:1,tweets:[
    {id:'id-only',authorId:'npc',text:'SECRET_ID_ONLY'},
    {id:'handle-only',authorHandle:'@night_a',text:'SECRET_HANDLE_ONLY'},
    {id:'whitespace',authorId:'npc',authorHandle:' @night_a ',text:'SECRET_WHITESPACE'},
    {id:'public-handle',authorId:'npc',authorHandle:'@day',text:'public day'},
    {id:'public-id',authorId:'other',authorHandle:'@night_a',text:'different explicit account'},
    {id:'legacy',text:'legacy post'},
    {id:'player',from:'me',authorId:'npc',text:'explicit player post'}
  ]};
  const phone=Story.mergeDisplay(authored,overlay),before=JSON.stringify(phone);
  assert.deepEqual(Core.validate(phone),[]);
  const ids=state=>Core.visibleItems(phone,state,'x').map(t=>t.id);
  assert.deepEqual(ids(null),['public-handle','public-id','legacy','player']);
  for(const id of ['id-only','handle-only','whitespace']){
    assert.equal(Core.open(phone,null,target('x',id)).ok,false);
    assert.equal(Core.accountProtected(phone,phone.tweets.find(t=>t.id===id)),true);
    assert.equal(Core.forPrompt(phone,null).tweets.some(t=>t.id===id),false);
  }
  const a=Core.open(phone,null,target('notes','clue-a')).progress;
  assert.ok(ids(a).includes('handle-only'));assert.ok(ids(a).includes('whitespace'));
  assert.ok(!ids(a).includes('id-only'));
  const b=Core.open(phone,a,target('notes','clue-b')).progress;
  assert.ok(ids(b).includes('id-only'));
  const read=Core.open(phone,b,target('x','id-only')).progress;
  assert.ok(!Player.ownerDescription({phoneInteractions:read,phoneUI:overlay},authored,phone).includes('SECRET_ID_ONLY'));
  assert.deepEqual(ids(null),['public-handle','public-id','legacy','player']);
  assert.equal(JSON.stringify(phone),before);
  const legacy=structuredClone(authored);
  legacy.interactions.events[0].id='event-discover-account';
  legacy.interactions.events[1].id='event-discover-account-2';
  const previous=Story.mergeDisplay(legacy,overlay);
  assert.equal(Core.access(previous,null,target('x','id-only')).hidden,false);
  assert.equal(Core.access(previous,null,target('x','handle-only')).hidden,false);
});

test('handle-only protected seeds do not silently lose their boundary when a later post adds an ID',()=>{
  const phone=Phone.normalize({apps:['x','notes'],notes:[{id:'clue',text:'線索'}],
    tweets:[{id:'seed',authorHandle:'@night',text:'secret'},{id:'later',authorId:'npc',authorHandle:'@night',text:'secret later'}],
    interactions:{version:1,locks:[{target:target('x','seed'),hidden:true}],events:[
      {id:'event-discover-account-live',when:{action:'read',target:target('notes','clue')},unlock:[target('x','seed')]}
    ]}});
  assert.deepEqual(Core.validate(phone),[]);
  assert.equal(Core.access(phone,null,target('x','later')).hidden,true);
  assert.equal(Core.access(phone,Core.open(phone,null,target('notes','clue')).progress,target('x','later')).hidden,false);
});

test('X likes are explicit, reversible and scoped to the exact public post',()=>{
  const phone=Phone.normalize({userName:'玩家',apps:['x','notes'],tweets:[
    {id:'public',authorId:'npc-a',authorHandle:'@a',text:'今日街景',likes:'5'},
    {id:'secret',authorId:'npc-b',text:'隱藏秘密'},
    {id:'reply',replyTo:'secret',text:'公開回覆'},
    {id:'mine',from:'me',text:'自己的留言'}
  ],notes:[{id:'clue',text:'線索'}],interactions:{version:1,locks:[{target:target('x','secret'),code:'1234'}],events:[]}});
  const post=Core.likeTarget(phone,null,'public');
  const state=Core.toggleLike(phone,null,'public',Core.likeFingerprint(post));
  assert.equal(Core.likedPosts(phone,state).length,1);
  assert.deepEqual(Core.progress(phone,null),{version:1,read:[],unlocked:[],fired:[]});
  assert.equal(Core.likedPosts(phone,Core.open(phone,state,target('notes','clue')).progress).length,1);
  assert.equal(Core.likeTarget(phone,state,'reply'),null);
  assert.equal(Core.likeTarget(phone,state,'mine'),null);
  const unlocked=Core.open(phone,state,target('x','secret'),'1234').progress;
  assert.equal(Core.likeTarget(phone,unlocked,'secret'),null);
  const revised={...phone,tweets:phone.tweets.map(p=>p.id==='public'?{...p,text:'不同正文'}:p)};
  assert.equal(Core.likedPosts(revised,state).length,0);
  assert.equal(Core.toggleLike(revised,state,'public',Core.likeFingerprint(post)),null);
  const prompt=Player.ownerDescription({phoneInteractions:state},phone,phone);
  assert.ok(prompt.includes('玩家目前的 X 按讚狀態'));
  assert.ok(prompt.includes('"id":"public","authorHandle":"@a"'));
  assert.equal(prompt.includes('今日街景'),false);
  assert.equal(prompt.includes('隱藏秘密'),false);
  assert.equal(prompt.includes('fingerprint'),false);
  const removed=Core.toggleLike(phone,state,'public',Core.likeFingerprint(post));
  assert.equal(Core.likedPosts(phone,removed).length,0);
  assert.ok(Player.ownerDescription({phoneInteractions:removed},phone,phone).includes('角色不因此自動知情）：[]'));
});

test('X reposts preserve authorship and are independent of likes and protected posts',()=>{
  const phone=Phone.normalize({userName:'玩家',apps:['x','notes'],tweets:[
    {id:'public',authorId:'npc-a',authorHandle:'@a',text:'今日街景',reposts:'3'},
    {id:'secret',authorId:'npc-b',text:'秘密原文'},
    {id:'reply',replyTo:'secret',text:'公開回覆'}
  ],notes:[{id:'clue',text:'線索'}],interactions:{version:1,locks:[{target:target('x','secret'),code:'1234'}],events:[]}});
  const before=JSON.stringify(phone);
  const fingerprint=Core.likeFingerprint(phone.tweets[0]);
  let state=Core.toggleLike(phone,null,'public',fingerprint);
  state=Core.toggleRepost(phone,state,'public',fingerprint);
  assert.equal(Core.repostedPosts(phone,state)[0].authorHandle,'@a');
  assert.equal(Core.likedPosts(phone,state).length,1);
  assert.equal(Core.repostedPosts(phone,Core.open(phone,state,target('notes','clue')).progress).length,1);
  assert.equal(Core.toggleRepost(phone,state,'secret',Core.likeFingerprint(phone.tweets[1])),null);
  assert.equal(Core.toggleRepost(phone,state,'reply',Core.likeFingerprint(phone.tweets[2])),null);
  const revised={...phone,tweets:phone.tweets.map(p=>p.id==='public'?{...p,text:'新版本'}:p)};
  assert.equal(Core.repostedPosts(revised,state).length,0);
  const prompt=Player.ownerDescription({phoneInteractions:state},phone,phone);
  assert.ok(prompt.includes('故事手機主人目前公開轉發的 X 貼文'));
  assert.ok(prompt.includes('"id":"public","authorHandle":"@a"'));
  assert.equal(prompt.includes('秘密原文'),false);
  assert.equal(prompt.includes('fingerprint'),false);
  state=Core.toggleRepost(phone,state,'public',fingerprint);
  assert.equal(Core.repostedPosts(phone,state).length,0);
  assert.equal(Core.likedPosts(phone,state).length,1);
  assert.equal(JSON.stringify(phone),before);
});

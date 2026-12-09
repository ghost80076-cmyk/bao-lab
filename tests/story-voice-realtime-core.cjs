const test=require('node:test');
const assert=require('node:assert/strict');
const Core=require('../js/story-voice-realtime.js');
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
test('session requires explicit consent and closes a stale late transport',async()=>{
  let connects=0,closes=0,active=true;
  const gate=deferred(),adapter={duplex:true,connect:async()=>{connects++;return gate.promise;}};
  const denied=Core.createSession({adapter,active:()=>true});
  assert.equal(await denied.start(),false);assert.equal(connects,0);
  const session=Core.createSession({adapter,consent:true,active:()=>active});
  const running=session.start();active=false;session.close('scope-changed');
  gate.resolve({close(){closes++;},setMuted(){},interrupt(){return true;}});
  assert.equal(await running,false);assert.equal(closes,1);assert.equal(session.status,'closed');
  assert.equal(await session.start(),false);assert.equal(connects,1);
});
test('generic session starts muted, expires, and never falls back or retries',async()=>{
  let time=0,callback,closed=0,muted,events=[];
  const adapter={duplex:true,connect:async({emit})=>({close(){closed++;},setMuted(v){muted=v;},interrupt(){emit({type:'playback-cleared'});return true;}})};
  const s=Core.createSession({adapter,active:()=>true,consent:true,durationMs:1000,clock:()=>time,
    setTimer(fn){callback=fn;return 1;},clearTimer(){callback=null;},onEvent:e=>events.push(e)});
  assert.equal(await s.start(),true);assert.equal(muted,true);assert.equal(s.setMuted(false),true);assert.equal(muted,false);
  assert.equal(s.interrupt(),true);assert.deepEqual(events,[{type:'playback-cleared'}]);
  time=1001;callback();assert.equal(s.status,'closed');assert.equal(closed,1);
  assert.equal(s.setMuted(false),false);assert.equal(await s.start(),false);
});
function fixture(){
  const track={kind:'audio',enabled:true,stopped:0,stop(){this.stopped++;}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const remoteTrack={kind:'audio',stopped:0,stop(){this.stopped++;}};
  const remote={getTracks:()=>[remoteTrack]};
  const audio={srcObject:null,played:0,paused:0,play(){this.played++;return Promise.resolve();},pause(){this.paused++;}};
  const messages=[],requests=[],events=[];
  const dc={readyState:'open',closed:0,send(raw){const message=JSON.parse(raw);messages.push(message);
      if(message.type==='session.update')queueMicrotask(()=>dc.onmessage?.({data:JSON.stringify({type:'session.updated',session:message.session})}));},
    close(){this.closed++;}};
  const pc={connectionState:'connected',closed:0,addTrack(t,s){assert.equal(t,track);assert.equal(s,stream);assert.equal(t.enabled,false);},
    createDataChannel(name){assert.equal(name,'oai-events');return dc;},async createOffer(){return {type:'offer',sdp:'v=0 offer'};},
    async setLocalDescription(){},async setRemoteDescription(answer){assert.equal(answer.sdp,'v=0 answer');
      pc.ontrack({track:remoteTrack,streams:[remote]});dc.onopen();},close(){this.closed++;}};
  const env={now:()=>1000,media:async()=>stream,peer:()=>pc,fetch:async(url,init)=>{requests.push({url,init});return {ok:true,text:async()=>'v=0 answer'};}};
  const make=(overrides={})=>Core.openAIWebRTC({getClientSecret:async()=>({value:'ek_fixture123456789',expires_at:61}),instructions:'Only the selected NPC.',audio,env,...overrides});
  const emit=e=>dc.onmessage?.({data:JSON.stringify(e)});
  return {track,stream,remoteTrack,audio,dc,pc,requests,messages,events,make,emit,env};
}
test('WebRTC uses real bidirectional media contract, bounded events and immediate cleanup (mock)',async()=>{
  const f=fixture(),s=Core.createSession({adapter:f.make(),active:()=>true,consent:true,onEvent:e=>f.events.push(e)});
  try{
    assert.equal(await s.start(),true);assert.equal(f.track.enabled,false);assert.equal(f.audio.played,1);
    assert.equal(f.requests.length,1);assert.equal(f.requests[0].url,'https://api.openai.com/v1/realtime/calls');
    assert.equal(f.requests[0].init.redirect,'error');assert.equal(f.requests[0].init.headers.Authorization,'Bearer ek_fixture123456789');
    assert.equal(s.setMuted(false),true);assert.equal(f.track.enabled,true);
    f.emit({type:'response.created',response:{id:'r1'}});
    f.emit({type:'output_audio_buffer.started'});
    f.emit({type:'response.output_audio_transcript.done',item_id:'i1',response_id:'r1',transcript:'你好'});
    assert.equal(s.interrupt(),true);
    assert.deepEqual(f.messages.slice(-2),[{type:'response.cancel',response_id:'r1'},{type:'output_audio_buffer.clear'}]);
    assert.equal(f.events.at(-1).text,'你好');
    f.emit({type:'arbitrary.secret',key:'never forward'});assert.equal(f.events.length,3);
  }finally{s.close();}
  assert.equal(f.track.stopped,1);assert.equal(f.remoteTrack.stopped,1);assert.equal(f.dc.closed,1);
  assert.equal(f.pc.closed,1);assert.equal(f.audio.srcObject,null);assert.equal(f.audio.paused,1);
});
test('reject standard key and stop microphone even when permission resolves after hangup',async()=>{
  const f=fixture(),s=Core.createSession({adapter:f.make({getClientSecret:async()=>({value:'sk-not-a-client-secret',expires_at:61})}),active:()=>true,consent:true});
  assert.equal(await s.start(),false);assert.equal(f.requests.length,0);assert.equal(f.track.stopped,1);
  const g=fixture(),gate=deferred(),late=g.make({env:{media:()=>gate.promise,now:()=>1000}});
  const closed=Core.createSession({adapter:late,active:()=>true,consent:true});const pending=closed.start();closed.close();gate.resolve(g.stream);
  assert.equal(await pending,false);assert.equal(g.track.stopped,1);assert.equal(g.requests.length,0);
});

test('issuer response must be short-lived and declare a realtime model',()=>{
  const good={value:'ek_fixture123456789',expires_at:61,session:{type:'realtime',model:'fixture-realtime'}};
  assert.deepEqual(Core.parseClientSecret(JSON.stringify(good),1000),{value:good.value,expires_at:61,model:'fixture-realtime'});
  for(const bad of [{...good,value:'sk-secret'},{...good,expires_at:1},{...good,expires_at:1000},{...good,session:{type:'transcription',model:'fixture'}},{...good,session:{type:'realtime'}}])
    assert.throws(()=>Core.parseClientSecret(JSON.stringify(bad),1000));
});
test('model mismatch fails closed before microphone can be enabled',async()=>{
  const f=fixture(),s=Core.createSession({adapter:f.make({expectedModel:'reviewed-model'}),active:()=>true,consent:true});
  assert.equal(await s.start(),false);assert.equal(f.track.stopped,1);assert.equal(f.pc.closed,1);
});

test('recap requires committed input and complete matching playback evidence',()=>{
  const l=Core.createRecapLedger(),emit=e=>l.record(Core.normalizeEvent(e));
  emit({type:'input_audio_buffer.committed',item_id:'u1'});
  emit({type:'conversation.item.input_audio_transcription.completed',item_id:'u1',transcript:'玩家說話'});
  emit({type:'conversation.item.input_audio_transcription.completed',item_id:'fake',transcript:'未提交'});
  const start=id=>{emit({type:'response.created',response:{id}});emit({type:'output_audio_buffer.started',response_id:id});};
  const line=(id,text)=>emit({type:'response.output_audio_transcript.done',response_id:id,item_id:'i-'+id,transcript:text});
  const end=(id,status='completed')=>emit({type:'response.done',response:{id,status}});
  const stop=id=>emit({type:'output_audio_buffer.stopped',response_id:id});
  start('r1');line('r1','完整角色台詞');end('r1');stop('r1');
  start('r2');line('r2','被打斷');l.interrupt();end('r2');stop('r2');
  start('r3');line('r3','已取消');end('r3','cancelled');stop('r3');
  start('r4');line('r4','未播放完');end('r4');
  start('r5');line('r5','錯誤順序');stop('r5');end('r5');
  start('r6');line('r6','已清除');end('r6');emit({type:'output_audio_buffer.cleared',response_id:'r6'});stop('r6');
  assert.deepEqual(l.candidates(),[{speaker:'player',text:'玩家說話'},{speaker:'npc',text:'完整角色台詞'}]);
  assert.equal(l.draft(),'玩家：玩家說話\n角色：完整角色台詞');
});
test('recap bounds text and excludes ambiguous output items',()=>{
  const l=Core.createRecapLedger(),record=e=>l.record(e);
  for(let i=0;i<3;i++){record({type:'input-committed',id:'u'+i});record({type:'transcript',speaker:'player',id:'u'+i,text:'甲'.repeat(700)});}
  assert.ok(l.draft().length<=1200);assert.equal(l.draft(),'玩家：'+'甲'.repeat(700));
  record({type:'response-start',id:'r'});record({type:'playback-start',id:'r'});
  record({type:'transcript',speaker:'npc',id:'i1',responseId:'r',text:'第一項'});
  record({type:'transcript',speaker:'npc',id:'i2',responseId:'r',text:'第二項'});
  record({type:'response-end',id:'r',status:'completed'});record({type:'playback-stop',id:'r'});
  assert.equal(l.candidates().some(r=>r.speaker==='npc'),false);
});

test('local recap is bounded, idempotent, recipient-specific and tied to exact history',async()=>{
  const messages=[{id:'u1',role:'user',content:'開始'},{id:'a1',role:'assistant',content:'晚安',activeVariant:0}];
  if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
  const anchor=await Core.recapAnchor(messages);
  assert.ok(anchor?.digest);
  const record={version:1,id:'recap-12345678-1234-1234-1234-123456789abc',threadId:'a-thread',senderId:'a',text:'已確認的紀錄',after:anchor,createdAt:'2026-11-29T00:00:00.000Z'};
  const rows=Core.appendRecap(undefined,record);
  assert.deepEqual(Core.appendRecap(rows,record),rows);
  assert.throws(()=>Core.appendRecap(rows,{...record,text:'不同文字'}));
  assert.equal(Core.recapRecord({...record,text:'字'.repeat(1201)}),null);
  assert.throws(()=>Core.recapRecords(Array(41).fill(record)));
  const target={threadId:'a-thread',senderId:'a'};
  assert.deepEqual(await Core.recentRecaps(rows,messages,target),rows);
  assert.deepEqual(await Core.recentRecaps(rows,[...messages,{id:'u2',role:'user',content:'繼續'}],target),rows);
  for(const changed of [messages.slice(0,1),[{...messages[0],content:'改寫'},messages[1]],[messages[0],{...messages[1],activeVariant:1}]])
    assert.deepEqual(await Core.recentRecaps(rows,changed,target),[]);
  for(const other of [{...target,senderId:'b'},{...target,threadId:'b-thread'},{...target,group:true}])
    assert.deepEqual(await Core.recentRecaps(rows,messages,other),[]);
});

test('call context is actor-scoped, bounded and does not export protected chats or full author state',()=>{
  const a={id:'a',npc_id:'npc-1',name:'A',personality:'A_PERSONALITY',location:'A_LOCATION',notes:'A_PRIVATE_NOTES'};
  const b={id:'b',npc_id:'npc-2',name:'B',personality:'B_PRIVATE'};
  const target={threadId:'ta',senderId:'a'};
  const display={apps:['kakao'],contacts:[{id:'a',name:'A'},{id:'b',name:'B'}],threads:[
    {id:'ta',participants:['a'],messages:[{from:'them',senderId:'a',text:'A_DM'},{from:'them',senderId:'b',text:'WRONG_SENDER'}]},
    {id:'tb',participants:['b'],messages:[{from:'them',senderId:'b',text:'B_DM'}]}]};
  const state={npcs:[a,b],memory:['GLOBAL_PRIVATE'],location:'PLAYER_PRIVATE'};
  const card={name:'World',system_prompt:'AUTHOR_PRIVATE',profile:{personality:'WRONG_PROFILE'}};
  const args={target,display,state,card,clock:{time:'09:00',date:'故事日期'},resolveActor:n=>n,
    readTimeline:id=>({npcId:id,name:'A',events:[
      {actor:'A',text:'A_KNOWN',mode:'told',certainty:'confirmed',evidence:[{id:'u1'}]},
      {actor:'A',text:'STALE',mode:'told',evidence:[]},{actor:'B',text:'B_KNOWN',mode:'told',evidence:[{id:'u2'}]}],
      schedules:[{npcId:id,actor:'A',text:'A_SCHEDULE',status:'ready',due:90,resolution:{quote:'PRIVATE_QUOTE'}},
        {npcId:'npc-2',actor:'B',text:'B_SCHEDULE',status:'ready'}]})};
  const data=Core.actorContext(args),prompt=Core.callInstructions(data);
  for(const key of ['A_PERSONALITY','A_LOCATION','A_DM','A_KNOWN','A_SCHEDULE','09:00'])assert.ok(prompt.includes(key),key);
  for(const key of ['B_PRIVATE','B_DM','WRONG_SENDER','GLOBAL_PRIVATE','PLAYER_PRIVATE','AUTHOR_PRIVATE','WRONG_PROFILE','A_PRIVATE_NOTES','STALE','B_KNOWN','B_SCHEDULE','PRIVATE_QUOTE'])assert.ok(!prompt.includes(key),key);
  assert.equal(Core.actorContext({...args,details:false}).knowledge,undefined);
  assert.equal(Core.actorContext({...args,state:{npcs:[a,b,{name:'A',npc_id:'npc-3'}]}}).actor,undefined);
  assert.equal(Core.actorContext({...args,display:{...display,interactions:{locks:[{target:{app:'kakao',id:'ta'}}]}}}),null);
  assert.equal(Core.actorContext({...args,target:{...target,group:true}}),null);
});

test('story recall requires explicit consent, matching stable actor, intact prefix and single audience',async()=>{
  if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
  const messages=[{id:'a1',role:'assistant',content:'晚安'}],after=await Core.recapAnchor(messages);
  const identity={kind:'npc',id:'npc-1',name:'A'},target={threadId:'ta',senderId:'a'};
  const record={version:1,id:'recap-12345678-1234-1234-1234-123456789abc',threadId:'ta',senderId:'a',text:'約定晚餐',after,createdAt:'2026-11-29T00:00:00.000Z',storyActor:identity};
  const args={records:[record],messages,target,identity,audience:['A'],input:'繼續'};
  assert.equal((await Core.storyRecap(args)).text,'約定晚餐');
  for(const delta of [{records:[{...record,storyActor:undefined}]},{identity:{...identity,id:'npc-2'}},{audience:['A','B']},{audience:['B']},{audience:[]},{input:'【X｜發文】秘密'},{messages:[{...messages[0],content:'改寫'}]}])
    assert.equal(await Core.storyRecap({...args,...delta}),null);
  assert.equal((await Core.storyRecap({...args,explicit:true,audience:[],input:'【電話】晚安'})).text,'約定晚餐');
  assert.equal(await Core.storyRecap({...args,target:{...target,senderId:'b'},explicit:true}),null);
});

test('realtime reuses original NPC personality and only authorized public worldbook snapshots',()=>{
  const worldbookCore=require('../js/worldbook-library-core.js');
  const target={threadId:'ta',senderId:'a'};
  const display={apps:['kakao'],contacts:[{id:'a',name:'A'}],threads:[{id:'ta',participants:['a'],messages:[]}]};
  const entry=(id,extra={})=>({id,title:id,mode:'foundation',content:id.toUpperCase(),knowledge_scope:'actors',known_by:['A'],...extra});
  const pack=(id,entries,extra={})=>({schema:'yorubay-worldbook-pack',version:1,meta:{id,name:id,visibility:'public',world:'general',...extra},entries});
  const publicPack=pack('public-pack',[entry('a-lore'),entry('locked',{requires:['key']}),entry('wrong',{known_by:['B']}),entry('shared',{knowledge_scope:'shared'}),entry('disabled',{enabled:false}),entry('review',{review_required:true}),entry('keyword',{mode:'keyword',keywords:['A']})]);
  const privatePack=pack('private-pack',[entry('private')],{visibility:'private'});
  const state={npcs:[{name:'A',npc_id:'npc-1',personality:'現時人格',location:'現時位置'}],worldbookLibrary:{version:1,installed:[publicPack,privatePack],enabled:['public-pack','private-pack']}};
  const card={name:'World',system_prompt:'NEVER_COPY',initial_state:{npcs:[{name:'A',personality:'作者原始人格',location:'舊位置',speech_style:'原始口吻',notes:'PRIVATE_NOTE'},{name:'B',personality:'OTHER_NPC'}]}};
  const args={target,display,state,card,resolveActor:n=>n,worldbookCore,canReadActors:(e,actors)=>actors.every(a=>e.known_by.includes(a))};
  const data=Core.actorContext(args),prompt=Core.callInstructions(data);
  for(const value of ['作者原始人格','現時人格','現時位置','原始口吻','A-LORE'])assert.ok(prompt.includes(value),value);
  for(const value of ['NEVER_COPY','舊位置','PRIVATE_NOTE','OTHER_NPC','LOCKED','WRONG','SHARED','DISABLED','REVIEW','KEYWORD','PRIVATE'])assert.ok(!prompt.includes(value),value);
  assert.equal(Core.actorContext({...args,details:false}).actorLore,undefined);
  assert.equal(Core.actorContext({...args,state:{...state,worldbookLibrary:{...state.worldbookLibrary,enabled:['public-pack','missing']}}}).actorLore,undefined);
  assert.equal(Core.actorContext({...args,card:{...card,prompt_options:{include_npcs:false}}}).actor.fields.authoredPersonality,undefined);
  assert.equal(Core.actorContext({...args,card:{...card,initial_state:{npcs:[...card.initial_state.npcs,{name:'A',personality:'duplicate'}]}}}).actor.fields.authoredPersonality,undefined);
  const primary=Core.actorContext({...args,target:{threadId:'',senderId:'A'},display:{apps:['kakao'],contactName:'A',chat:[]},state:{npcs:[{name:'B'}]},card:{id:'card-a',name:'A',profile:{'說話方式':'簡短','性格':'冷靜'},system_prompt:'PRIVATE'},config:{narrativeMode:'immersive'}});
  assert.equal(primary.actor.fields['說話方式'],'簡短');
  assert.equal(primary.actor.identity.id,'card-a');
});

test('confirmed schedule plan is an exact bounded recap excerpt with a specific NPC and relative delay',()=>{
  const actor={kind:'npc',id:'npc-1',name:'A'},text='確認：明天晚餐';
  const plan={actor,text:'明天晚餐',inMinutes:60};
  assert.deepEqual(Core.recapSchedule(plan,text),plan);
  for(const bad of [{...plan,text:'未確認'},{...plan,inMinutes:0},{...plan,inMinutes:1.5},{...plan,actor:{...actor,kind:'primary'}}])
    assert.equal(Core.recapSchedule(bad,text),null);
  const signature=m=>m.content;
  const history=[{id:'u1',role:'user',content:'前文'},{id:'a1',role:'assistant',content:'晚安'}];
  const proof=Core.recapTimelineProof(history,1,signature);
  assert.equal(Core.recapTimelineProof([...history,{id:'u2',role:'user',content:'繼續'}],1,signature),proof);
  assert.notEqual(Core.recapTimelineProof([{...history[0],content:'改寫'},history[1]],1,signature),proof);
  assert.notEqual(Core.recapTimelineProof([history[0],{...history[1],activeVariant:1}],1,signature),proof);
});

test('personal issuer validates destination and model; only sends the model with explicit scoped authorization',async()=>{
  const cfg={endpoint:'https://issuer.example.invalid/call',model:'fixture-realtime',token:'personal-fixture'};
  for(const endpoint of ['http://issuer.example.invalid/call','https://user:pass@issuer.example.invalid/call','https://issuer.example.invalid/call?token=x','https://issuer.example.invalid/call#x','https://api.openai.com/v1/realtime/client_secrets'])assert.throws(()=>Core.issuerConfig({...cfg,endpoint}));
  const signal=new AbortController().signal,requests=[];
  const request=async(url,init)=>{requests.push({url,init});return {ok:true,text:async()=>JSON.stringify({value:'ek_fixture123456789',expires_at:61,session:{type:'realtime',model:'fixture-realtime'}})};};
  const result=await Core.requestIssuerSecret(cfg,{signal,request,now:()=>1000});
  assert.equal(result.model,cfg.model);assert.equal(requests.length,1);assert.equal(requests[0].url,cfg.endpoint);
  assert.equal(requests[0].init.credentials,'omit');assert.equal(requests[0].init.redirect,'error');
  assert.deepEqual(JSON.parse(requests[0].init.body),{model:cfg.model});assert.equal(requests[0].init.headers.Authorization,'Bearer personal-fixture');
  await assert.rejects(Core.requestIssuerSecret({...cfg,token:'sk-not-a-personal-token'},{signal,request,now:()=>1000}));
  const controller=new AbortController();controller.abort();await assert.rejects(Core.requestIssuerSecret(cfg,{signal:controller.signal,request}));
  assert.equal(requests.length,1);
  await assert.rejects(Core.requestIssuerSecret({...cfg,model:'other-model'},{signal,request,now:()=>1000}));
});

test('call selection uses account membership, 1000 Lanterns, or saved personal service without hidden fallback',()=>{
  const profile=n=>({membership:{active:true},wallet_balance_microusd:n});
  assert.equal(Core.chooseCallService({hasAccount:true,profile:profile(1000000),personal:true}),'hosted');
  assert.equal(Core.chooseCallService({hasAccount:true,profile:profile(999999),personal:true}),'insufficient');
  assert.equal(Core.chooseCallService({hasAccount:true,profile:{membership:{active:false}},personal:true}),'personal');
  assert.equal(Core.chooseCallService({personal:false}),'setup');
  assert.equal(Core.chooseCallService({hasAccount:true,profile:null,personal:true}),'unavailable');
});
test('managed WebRTC negotiates with YoruBay only, no provider data channel or credential (mock)',async()=>{
  const f=fixture(),encoder=new TextEncoder();let controller,offers=0;
  const stream=new ReadableStream({start(c){controller=c;c.enqueue(encoder.encode(JSON.stringify({type:'answer',sdp:'v=0 answer'})+'\n'));}});
  f.pc.createDataChannel=()=>{throw Error('managed call must not expose provider control');};
  f.pc.setRemoteDescription=async answer=>{assert.equal(answer.sdp,'v=0 answer');f.pc.ontrack({track:f.remoteTrack,streams:[{getTracks:()=>[f.remoteTrack]}]});};
  const adapter=Core.hostedWebRTC({audio:f.audio,instructions:'Only selected role.',env:f.env,connectCall:async args=>{
    offers++;assert.equal(args.sdp,'v=0 offer');assert.equal(args.instructions,'Only selected role.');assert.ok(args.signal);return stream;
  }});
  const session=Core.createSession({adapter,active:()=>true,consent:true});
  try{
    assert.equal(await session.start(),true);assert.equal(offers,1);assert.equal(f.requests.length,0);
    assert.equal(session.setMuted(false),true);assert.equal(f.track.enabled,true);
    assert.equal(session.interrupt(),false);
  }finally{session.close();}
  assert.equal(f.track.stopped,1);assert.equal(f.pc.closed,1);
});

test('member hangs up before server answer: cancel late stream and do not leave a billed call open',async()=>{
  const f=fixture(),entered=deferred(),answer=deferred();let cancelled=0;
  const stream=new ReadableStream({cancel(){cancelled++;}});
  const adapter=Core.hostedWebRTC({audio:f.audio,instructions:'Only selected role.',env:f.env,
    connectCall:async()=>{entered.resolve();return answer.promise;}});
  const session=Core.createSession({adapter,active:()=>true,consent:true});
  const running=session.start();
  await entered.promise;
  session.close();
  answer.resolve(stream);
  assert.equal(await running,false);
  assert.equal(cancelled,1);
  assert.equal(f.track.stopped,1);
  assert.equal(f.pc.closed,1);
  assert.equal(session.status,'closed');
});

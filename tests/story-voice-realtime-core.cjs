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
  return {track,stream,remoteTrack,audio,dc,pc,requests,messages,events,make,emit};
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

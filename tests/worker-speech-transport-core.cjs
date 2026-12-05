const {test}=require('node:test');
const assert=require('node:assert/strict');
async function exerciseSpeechTransport(prepare,call){
  let count=0,calls=0;
  const check=(ok)=>{if(!ok)throw Error("speech transport fixture mismatch "+count);count++;};
  const cfg={provider:"openrouter",model:"example/speech",speech_upstream:"fixture/us",voices:["one"],format:"mp3",maxInputBytes:12,maxAudioBytes:10};
  const body={model:cfg.model,voice:"one",input:"你好"};
  const id="gen-fixture1234";
  const sig={aborted:false};
  function mock({status=200,mime="audio/mpeg",gen=id,bytes=[73,68,51,4],length=null,failRead=false}={}){
    return async(url,init)=>{
      calls++;
      if(url!=="https://openrouter.ai/api/v1/audio/speech" || init.method!=="POST" || init.redirect!=="error" ||
         init.headers.authorization!=="Bearer fake" || JSON.stringify(JSON.parse(init.body))!==JSON.stringify({...body,response_format:"mp3",provider:{only:[cfg.speech_upstream],allow_fallbacks:false}}) ||
         init.signal!==sig)throw Error("bad outbound request");
      let sent=false;
      const headers={"content-type":mime,"x-generation-id":gen,"content-length":length};
      return {ok:status>=200&&status<300,headers:{get:k=>headers[k]??null},body:{
        cancel:async()=>{},getReader:()=>({read:async()=>{if(failRead)throw Error("stream interrupted");if(sent)return {done:true};sent=true;return {done:false,value:new Uint8Array(bytes)};},cancel:async()=>{},releaseLock(){}})
      }};
    };
  }
  const run=(fetcher,extra={})=>call({config:cfg,body,key:"fake",signal:sig,fetcher,...extra});
  check(prepare(cfg,body).inputBytes===6);
  for(const invalid of [{...body,voice:"two"},{...body,model:"example/other"},{...body,input:"你好你好你"},{...body,input:" "},{...body,input:"\ud800"},{...body,provider:{}}])check(prepare(cfg,invalid)===null);
  check(prepare({...cfg,maxAudioBytes:99e6},body)===null);
  for(const invalid of [undefined,"","https://example.test","fixture,other"])check(prepare({...cfg,speech_upstream:invalid},body)===null);
  check((await run(mock(),{key:""})).dispatched===false && calls===0);
  check((await run(mock(),{signal:{aborted:true}})).dispatched===false && calls===0);
  const good=await run(mock());check(good.ok&&good.generationId===id&&good.audio.length===4);
  const rejected=await run(mock({status:402,mime:"application/json"}));check(!rejected.ok&&rejected.dispatched&&rejected.generationId===id);
  const missing=await run(mock({gen:null}));check(!missing.ok&&missing.error==="speech_cost_unverified");
  const wrong=await run(mock({mime:"application/json"}));check(!wrong.ok&&wrong.error==="speech_invalid_audio");
  const empty=await run(mock({bytes:[]}));check(!empty.ok);
  const large=await run(mock({bytes:Array(11).fill(1)}));check(!large.ok);
  const declared=await run(mock({length:"11"}));check(!declared.ok);
  const malformed=await run(mock({bytes:[1,2,3,4]}));check(!malformed.ok);
  const read=await run(mock({failRead:true}));check(!read.ok&&read.dispatched&&read.generationId===id);
  const network=await run(async()=>{calls++;throw Error("network");});check(!network.ok&&network.dispatched&&network.generationId===null);
  check(calls===10);
  return count;
}
test('speech transport uses bounded audio and no automatic retry',async()=>{
 const {prepareSpeechRequest,callSpeechTransport}=await import('../workers/bao-lab-credits-api/modules/speech-transport.js');
 assert.equal(await exerciseSpeechTransport(prepareSpeechRequest,callSpeechTransport),25);
});

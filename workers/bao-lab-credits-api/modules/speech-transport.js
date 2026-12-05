// Hosted speech adapter; the shared media release, wallet, and route checks run before dispatch.
// Callers must provide a trusted model contract, deadline signal and an authorized fetch.
// The result is not a billing confirmation and must not be delivered before settlement.
// API: https://openrouter.ai/blog/tutorials/text-to-speech/
export function prepareSpeechRequest(config,body){
  if(!config || config.provider!=="openrouter" || typeof config.model!=="string" ||
     !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+$/.test(config.model) ||
     typeof config.speech_upstream!=="string" || !/^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)?$/.test(config.speech_upstream) ||
     config.speech_upstream.length>100 ||
     !Array.isArray(config.voices) || !Number.isSafeInteger(config.maxInputBytes) ||
     config.maxInputBytes<1 || config.maxInputBytes>12000 ||
     !Number.isSafeInteger(config.maxAudioBytes) || config.maxAudioBytes<1 ||
     config.maxAudioBytes>16*1024*1024 || config.format!=="mp3") return null;
  if(!body || Object.keys(body).some(k=>!["model","voice","input"].includes(k)) ||
     body.model!==config.model || typeof body.voice!=="string" || !body.voice ||
     body.voice.length>200 || !config.voices.includes(body.voice) ||
     typeof body.input!=="string" || !body.input.trim() ||
     body.input.length>config.maxInputBytes) return null;
  let size;
  try {size=encodeURIComponent(body.input).replace(/%[0-9A-F]{2}/g,"x").length;}
  catch{return null;}
  if(size>config.maxInputBytes)return null;
  return {payload:{model:config.model,voice:body.voice,input:body.input,response_format:"mp3",provider:{only:[config.speech_upstream],allow_fallbacks:false}},
    maxAudioBytes:config.maxAudioBytes,inputBytes:size};
}
async function boundedSpeechBytes(response,limit){
  const declared=response.headers.get("content-length");
  if(declared!==null && (!/^\d+$/.test(declared) || Number(declared)>limit)){
    await response.body?.cancel().catch(()=>{});
    return null;
  }
  if(!response.body)return null;
  const reader=response.body.getReader(),chunks=[];
  let length=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(!(value instanceof Uint8Array) || value.length>limit-length){
        await reader.cancel().catch(()=>{});return null;
      }
      if(value.length){chunks.push(value);length+=value.length;}
    }
    if(!length)return null;
    const data=new Uint8Array(length);let offset=0;
    for(const c of chunks){data.set(c,offset);offset+=c.length;}
    return data;
  }catch{await reader.cancel().catch(()=>{});return null;}
  finally{reader.releaseLock();}
}
export async function callSpeechTransport({config,body,key,fetcher,signal}){
  const prepared=prepareSpeechRequest(config,body);
  if(!prepared || typeof key!=="string" || !key.trim() ||
     typeof fetcher!=="function" || !signal || signal.aborted)
    return {ok:false,dispatched:false,generationId:null,error:"speech_not_dispatched"};
  let generationId=null;
  try{
    const response=await fetcher("https://openrouter.ai/api/v1/audio/speech",{
      method:"POST",headers:{authorization:"Bearer "+key,"content-type":"application/json",accept:"audio/mpeg"},
      body:JSON.stringify(prepared.payload),redirect:"error",signal
    });
    const id=response.headers.get("x-generation-id");
    if(typeof id==="string" && /^gen-[A-Za-z0-9_-]{8,200}$/.test(id))generationId=id;
    const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if(!response.ok || mime!=="audio/mpeg"){
      await response.body?.cancel().catch(()=>{});
      return {ok:false,dispatched:true,generationId,error:response.ok?"speech_invalid_audio":"speech_provider_error"};
    }
    const audio=await boundedSpeechBytes(response,prepared.maxAudioBytes);
    // Only a format signature check, not proof of successful audio decoding.
    const signature=audio && audio.length>=4 &&
      ((audio[0]===73 && audio[1]===68 && audio[2]===51) ||
       (audio[0]===255 && (audio[1]&224)===224 && (audio[1]&24)!==8 && (audio[1]&6)!==0));
    if(!signature || !generationId)
      return {ok:false,dispatched:true,generationId,error:signature?"speech_cost_unverified":"speech_invalid_audio"};
    return {ok:true,dispatched:true,generationId,audio,mime:"audio/mpeg"};
  }catch{return {ok:false,dispatched:true,generationId,error:"speech_transport_unknown"};}
}

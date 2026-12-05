// OpenRouter speech generation metadata adapter; not connected to any public route.
// No assumption that speech billing has been verified against the provider invoice.
export function speechCostCandidate(payload, expected) {
  const data = payload?.data;
  if (!expected || typeof expected.id !== "string" ||
      !/^gen-[A-Za-z0-9_-]{8,200}$/.test(expected.id) ||
      typeof expected.model !== "string" || !expected.model ||
      !data || data.id !== expected.id || data.model !== expected.model ||
      data.is_byok !== false ||
      typeof data.total_cost !== "number" ||
      !Number.isFinite(data.total_cost) || data.total_cost < 0 ||
      !Number.isSafeInteger(Math.round(data.total_cost * 1e6))) return null;
  // Candidate only: a matching metadata record is not proof of final TTS billing.
  // The live release gate and existing wallet settlement must remain independent.
  return { generationId: data.id, model: data.model, providerCostUsd: data.total_cost };
}

// Read-only cost lookup; a missing, delayed or mismatched record remains unknown.
export async function lookupSpeechCostCandidate({generationId,model,key,fetcher,signal}){
  if(typeof generationId!=="string" || !/^gen-[A-Za-z0-9_-]{8,200}$/.test(generationId) ||
     typeof model!=="string" || !model || typeof key!=="string" || !key.trim() ||
     typeof fetcher!=="function" || !signal || signal.aborted) return null;
  let reader;
  try{
    const response=await fetcher("https://openrouter.ai/api/v1/generation?id="+encodeURIComponent(generationId),{
      method:"GET",headers:{authorization:"Bearer "+key,accept:"application/json"},redirect:"error",signal
    });
    const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if(!response.ok || mime!=="application/json" || !response.body){
      await response.body?.cancel().catch(()=>{});return null;
    }
    const limit=65536;
    const declared=response.headers.get("content-length");
    if(declared!==null && (!/^\d+$/.test(declared) || Number(declared)>limit)){
      await response.body.cancel().catch(()=>{});return null;
    }
    reader=response.body.getReader();
    let length=0,raw="";
    // The decoder is streaming so multi-byte UTF-8 at chunk boundaries is preserved.
    const decoder=new TextDecoder("utf-8",{fatal:true});
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(!(value instanceof Uint8Array)||value.length>limit-length){
        await reader.cancel().catch(()=>{});return null;
      }
      length+=value.length;raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
    return speechCostCandidate(JSON.parse(raw),{id:generationId,model});
  }catch{
    if(reader)await reader.cancel().catch(()=>{});
    return null;
  }finally{if(reader)reader.releaseLock();}
}

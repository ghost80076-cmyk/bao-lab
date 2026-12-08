// Server-side accounting only. This is not an upstream limit or a public route.
// Keep raw provider events, transcripts, audio and credentials out of the ledger.
const rtLIMIT=1_000_000_000_000;
const rtCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=1_000_000_000;
const rtMoney=n=>Number.isSafeInteger(n)&&n>=0&&n<=rtLIMIT;
const rtRateKeys=Object.freeze(["text_input","audio_input","cached_text_input","cached_audio_input","text_output","audio_output"]);
export function realtimePriceContract(config) {
  return config?.media_kind==="realtime_call"&&config.provider==="openai"&&
    typeof config.model==="string"&&/^[a-zA-Z0-9._:-]{1,128}$/.test(config.model)&&
    config.realtime_cost_verified===true&&rtMoney(config.realtime_max_cost_microusd)&&config.realtime_max_cost_microusd>0&&
    rtRateKeys.every(k=>rtMoney(config.realtime_rates?.[k]))&&
    config.realtime_rates.cached_text_input<=config.realtime_rates.text_input&&
    config.realtime_rates.cached_audio_input<=config.realtime_rates.audio_input&&
    // First verified path must disable separately billed ASR; never infer its cost.
    config.realtime_input_transcription===false;
}
export function realtimePricingSnapshot(config){
  if(!realtimePriceContract(config))return null;
  return {provider:config.provider,model:config.model,media_kind:"realtime_call",
    realtime_cost_verified:true,realtime_max_cost_microusd:config.realtime_max_cost_microusd,
    realtime_input_transcription:false,realtime_rates:Object.fromEntries(rtRateKeys.map(k=>[k,config.realtime_rates[k]]))};
}
function rtResponseBuckets(u){
  const i=u?.input_token_details,o=u?.output_token_details,c=i?.cached_tokens_details;
  const cached=i?.cached_tokens;
  if(!i||!o||!rtCount(cached)||!rtCount(u.input_tokens)||!rtCount(u.output_tokens)||!rtCount(u.total_tokens))return null;
  const cachedText=c?.text_tokens??(cached===0?0:undefined),cachedAudio=c?.audio_tokens??(cached===0?0:undefined);
  const values=[i.text_tokens,i.audio_tokens,o.text_tokens,o.audio_tokens,cachedText,cachedAudio];
  if(!values.every(rtCount)||(i.image_tokens??0)!==0||(c?.image_tokens??0)!==0||
    cachedText+cachedAudio!==cached||cachedText>i.text_tokens||cachedAudio>i.audio_tokens||
    i.text_tokens+i.audio_tokens!==u.input_tokens||o.text_tokens+o.audio_tokens!==u.output_tokens||
    u.input_tokens+u.output_tokens!==u.total_tokens)return null;
  return [i.text_tokens-cachedText,i.audio_tokens-cachedAudio,cachedText,cachedAudio,o.text_tokens,o.audio_tokens];
}
// Use a whole-call exact numerator, rounding up only once to microUSD.
export function realtimeUsageCost(config,buckets){
  if(!realtimePriceContract(config)||!Array.isArray(buckets)||buckets.length!==6||!buckets.every(rtCount))return null;
  const numerator=buckets.reduce((sum,n,i)=>sum+BigInt(n)*BigInt(config.realtime_rates[rtRateKeys[i]]),0n);
  const cost=(numerator+999999n)/1000000n;
  return cost<=BigInt(rtLIMIT)?Number(cost):null;
}
export function createRealtimeUsageLedger(config){
  if(!realtimePriceContract(config))throw Error("realtime_pricing_unverified");
  // Call-local, trusted provider stream only; no persistence or browser input.
  const rows=new Map(),created=new Set();let incomplete=false,sealed=false;
  const idOk=id=>typeof id==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(id);
  function totals(){
    const result=[0,0,0,0,0,0];
    for(const row of rows.values())for(let i=0;i<6;i++)result[i]+=row[i];
    return result.every(rtCount)?result:null;
  }
  return Object.freeze({
    record(event){
      if(sealed)return false;
      if(typeof event?.type!=="string"){incomplete=true;return false;}
      // This exact contract excludes separately billed transcription.
      if(event.type.startsWith("conversation.item.input_audio_transcription.")){incomplete=true;return false;}
      if(event.type!=="response.created"&&event.type!=="response.done")return true;
      const id=event.response?.id;
      if(!idOk(id)||(!created.has(id)&&created.size>=10000)){incomplete=true;return false;}
      if(event.type==="response.created"){created.add(id);return true;}
      const row=rtResponseBuckets(event.response?.usage);
      if(!created.has(id)||!row||!["completed","cancelled","failed","incomplete"].includes(event.response?.status)){
        incomplete=true;return false;
      }
      if(rows.has(id)){
        if(rows.get(id).some((n,i)=>n!==row[i])){incomplete=true;return false;}
        return true;
      }
      rows.set(id,row);
      if(!totals()){incomplete=true;return false;}
      return true;
    },
    // Provisional observed cost is for the controller's stop decision, NOT final billing.
    observed(){const b=totals();return b?realtimeUsageCost(config,b):null;},
    finish({terminated=false,completeProviderEvidence=false}={}){
      // A disconnected/expired client or missing websocket event is not proof.
      if(sealed||terminated!==true||completeProviderEvidence!==true||incomplete||created.size!==rows.size)return null;
      const b=totals(),cost=b&&realtimeUsageCost(config,b);
      if(cost===null)return null;
      sealed=true;
      return {buckets:b,providerCostMicrousd:cost};
    }
  });
}

// Managed calls use the existing wallet and a server-owned Realtime control
// connection. The browser receives SDP/audio and display events, never a key
// or a provider data channel that can create additional billable responses.
import { fail, readJsonWithLimit } from "./http.js";
import { playerFor, accountMembership } from "./session-rtAuth.js";
import { COST_BILLING_MODE } from "./billing-constants.js";
import { modelConfigs } from "./model-pricing.js";
import { sha256Hex } from "./crypto.js";
import { reserveUsdMediaRequest, settleUsdMediaRequest } from "./cost-chat-settlement.js";
import { realtimePriceContract, createRealtimeUsageLedger } from "./realtime-call-usage.js";

const rtCALLS="https://api.openai.com/v1/realtime/calls";
const rtCONTROL="https://api.openai.com/v1/realtime";
const rtMIN_LIGHTS_MICROUSD=1_000_000;
const rtUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const rtCallIdPattern=/^rtc_[A-Za-z0-9_-]{1,196}$/;
const rtInteger=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const rtAuth=key=>({Authorization:"Bearer "+key});
const rtEncode=new TextEncoder();
const rtPause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// This is a production gate, not a new product approval. A provider-verified
// per-response maximum and lifecycle/recovery evidence are necessary before
// any live paid dispatch. No test values or browser inputs can open this gate.
export function hostedRealtimeConfig(env) {
  if(env?.HOSTED_REALTIME_ENABLED!=="1"||typeof env.OPENAI_API_KEY!=="string"||
      !env.OPENAI_API_KEY||/[\r\n]/.test(env.OPENAI_API_KEY))return null;
  const budget=Number(env.HOSTED_REALTIME_BUDGET_MICROUSD);
  if(!/^\d+$/.test(String(env.HOSTED_REALTIME_BUDGET_MICROUSD??""))||
      !rtInteger(budget,1,1_000_000_000_000))return null;
  const choices=modelConfigs(env).filter(c=>realtimePriceContract(c)&&c.media_live_verified===true&&
    c.realtime_provider_bounds_verified===true&&c.realtime_recovery_verified===true&&
    c.media_verified_transports?.includes("server_controlled_webrtc")&&
    typeof c.media_pricing_version==="string"&&c.media_pricing_version.length>0&&c.media_pricing_version.length<=80&&
    rtInteger(c.realtime_max_turn_cost_microusd,1,c.realtime_max_cost_microusd)&&
    rtInteger(c.realtime_max_turns,1,100)&&rtInteger(c.realtime_max_output_tokens,1,4096)&&
    rtInteger(c.realtime_session_ms,1000,300000)&&
    budget>=c.realtime_max_cost_microusd);
  return choices.length===1?{config:choices[0],budget}:null;
}

export function validRealtimeOffer(body) {
  if(!body||!rtUuid.test(body.request_id||"")||typeof body.instructions!=="string"||
    !body.instructions.trim()||rtEncode.encode(body.instructions).length>48000||
    body.instructions.length>12000||typeof body.sdp!=="string"||
    body.sdp.length>262144||!/^v=0(?:\r?\n)/.test(body.sdp))return false;
  // Only an audio media section is allowed. The provider control/data channel
  // is exclusively server-owned, rather than trusting a cooperative browser.
  const media=body.sdp.split(/\r?\n/).filter(line=>line.startsWith("m="));
  return media.length===1&&/^m=audio\s/.test(media[0]);
}
function rtCallIdFrom(location) {
  try {
    const url=new URL(location,rtCALLS);
    if(url.origin!=="https://api.openai.com"||url.search||url.hash)return null;
    const id=url.pathname.match(/^\/v1\/realtime\/calls\/([^/]+)$/)?.[1];
    return rtCallIdPattern.test(id||"")?id:null;
  }catch{return null;}
}
export async function hangupRealtime(key,id,fetcher=fetch) {
  if(!rtCallIdPattern.test(id||""))return false;
  try{
    const response=await fetcher(rtCALLS+"/"+id+"/hangup",{method:"POST",headers:rtAuth(key),
      redirect:"error",signal:AbortSignal.timeout(10000)});
    return response.ok;
  }catch{return false;}
}
export async function startRealtimeProvider({key,config,body,identity,fetcher=fetch,onCallId}) {
  const form=new FormData();
  form.set("sdp",body.sdp);
  form.set("session",JSON.stringify({type:"realtime",model:config.model,instructions:body.instructions,
    output_modalities:["audio"],tools:[],tool_choice:"none",max_output_tokens:config.realtime_max_output_tokens,
    audio:{input:{turn_detection:{type:"server_vad",create_response:false,interrupt_response:true}},
      ...(config.realtime_voice?{output:{voice:config.realtime_voice}}:{})}}));
  const response=await fetcher(rtCALLS,{method:"POST",headers:{...rtAuth(key),"OpenAI-Safety-Identifier":identity},
    body:form,redirect:"error",signal:AbortSignal.timeout(15000)});
  const id=rtCallIdFrom(response.headers.get("location"));
  if(id)await onCallId(id);
  if(!response.ok||!id)throw Error("realtime_upstream_unconfirmed");
  const sdp=await response.text();
  if(!/^v=0(?:\r?\n)/.test(sdp)||sdp.length>262144)throw Error("realtime_invalid_answer");
  const sideband=await fetcher(rtCONTROL+"?call_id="+encodeURIComponent(id),{
    headers:{...rtAuth(key),Upgrade:"websocket"},redirect:"error",signal:AbortSignal.timeout(10000)});
  if(sideband.status!==101||!sideband.webSocket)throw Error("realtime_control_unavailable");
  return {id,sdp,ws:sideband.webSocket};
}

const rtDisplayTypes=new Set(["input_audio_buffer.speech_started","input_audio_buffer.speech_stopped",
  "input_audio_buffer.committed","response.created","response.done","response.output_audio_transcript.done",
  "output_audio_buffer.started","output_audio_buffer.stopped","output_audio_buffer.cleared"]);
function rtDisplayEvent(event) {
  if(!rtDisplayTypes.has(event?.type))return null;
  // Do not return raw usage, session objects, credentials or provider tools.
  const out={type:event.type};
  for(const key of ["item_id","response_id","transcript"])
    if(typeof event[key]==="string")out[key]=event[key].slice(0,key==="transcript"?4000:128);
  if(event.response)out.response={id:String(event.response.id||"").slice(0,128),status:event.response.status};
  return out;
}

// Stream the negotiated answer and minimal live display events. The upstream
// websocket is the only source of usage and generation commands.
export function controlledRealtimeStream({config,transport,terminate,settle,waitUntil=()=>{},signal}) {
  const {ws,sdp}=transport;
  const ledger=createRealtimeUsageLedger(config);
  let controller,timer,started=false,stopping=false,closed=false,trust=true,requested=0,activeId="",waiting=false;
  const seen=new Set(),done=new Set();
  let stopPromise=null;
  const send=e=>ws.send(JSON.stringify(e));
  const emit=e=>{if(!closed)try{controller.enqueue(rtEncode.encode(JSON.stringify(e)+"\n"));}catch{closed=true;}};
  const finish=()=>{if(!closed){closed=true;try{controller.close();}catch{}}};
  const stop=(reason="ended")=>{
    if(stopPromise)return stopPromise;
    stopping=true;clearTimeout(timer);signal?.removeEventListener("abort",onAbort);
    stopPromise=(async()=>{
      // Stop new model responses; allow a bounded final usage event from an
      // already-dispatched response before explicitly ending the provider call.
      if(activeId)try{send({type:"response.cancel",response_id:activeId});}catch{trust=false;}
      const until=Date.now()+1500;
      while((activeId||seen.size<requested)&&Date.now()<until)await rtPause(30);
      let terminated=false;try{terminated=await terminate();}catch{trust=false;}
      const complete=trust&&started&&requested===seen.size&&seen.size===done.size&&!activeId;
      const usage=ledger.finish({terminated,completeProviderEvidence:complete});
      try{
        const result=await settle({terminated,usage,complete:!!usage,reason});
        emit({type:"ended",settled:result?.ok===true,charged_microusd:result?.charged_microusd??null});
      }catch{emit({type:"ended",settled:false});}
      finally{finish();try{ws.close();}catch{}}
    })();
    waitUntil(stopPromise);return stopPromise;
  };
  const onAbort=()=>{void stop("cancelled");};
  const maybeRespond=()=>{
    if(stopping||!started||!waiting||activeId||seen.size<requested)return;
    const cost=ledger.observed();
    if(cost===null||requested>=config.realtime_max_turns||
      cost+config.realtime_max_turn_cost_microusd>config.realtime_max_cost_microusd){
      void stop("budget");return;
    }
    waiting=false;requested++;
    try{send({type:"response.create",response:{output_modalities:["audio"],max_output_tokens:config.realtime_max_output_tokens}});}
    catch{trust=false;void stop("provider_error");}
  };
  const message=event=>{
    if(typeof event.data!=="string"||event.data.length>262144){trust=false;void stop("provider_error");return;}
    let e;try{e=JSON.parse(event.data);}catch{trust=false;void stop("provider_error");return;}
    if(!ledger.record(e)){trust=false;void stop("provider_error");return;}
    if(e.type==="error"){trust=false;void stop("provider_error");return;}
    if(e.type==="session.created"&&!started&&!stopping){
      const session=e.session,vad=session?.audio?.input?.turn_detection;
      if(session?.model!==config.model||vad?.create_response!==false||vad?.type!=="server_vad"||
          session?.audio?.input?.transcription||session?.tools?.length!==0||
          session?.max_output_tokens!==config.realtime_max_output_tokens){
        trust=false;void stop("provider_error");return;
      }
      started=true;clearTimeout(timer);emit({type:"answer",sdp});
      timer=setTimeout(()=>void stop("duration"),config.realtime_session_ms);
    }
    if(e.type==="response.created"){
      const id=e.response?.id;
      if(!seen.has(id)){seen.add(id);if(seen.size>requested||activeId){trust=false;void stop("provider_error");}activeId=id;}
    }
    if(e.type==="response.done"){
      const id=e.response?.id;done.add(id);if(activeId===id)activeId="";
    }
    if(started){const visible=rtDisplayEvent(e);if(visible)emit(visible);}
    if(!stopping&&e.type==="input_audio_buffer.committed"){waiting=true;maybeRespond();}
    if(!stopping&&e.type==="response.done")maybeRespond();
  };
  return new ReadableStream({
    start(c){
      controller=c;
      ws.addEventListener("message",message);
      ws.addEventListener("close",()=>{if(!stopping){trust=false;void stop("provider_error");}});
      ws.addEventListener("error",()=>{trust=false;void stop("provider_error");});
      signal?.addEventListener("abort",onAbort,{once:true});
      timer=setTimeout(()=>{trust=false;void stop("provider_error");},12000);
      try{ws.accept();if(signal?.aborted)onAbort();}catch{trust=false;void stop("provider_error");}
    },
    cancel(){closed=true;return stop("cancelled");}
  });
}

export function createHostedRealtimeRoute({fetcher=fetch,configured=hostedRealtimeConfig}={}) {
  return async function realtimeRoute(request,env,db,context) {
    const player=await playerFor(request,db);
    if(!player||!player.enabled||player.auth_type!=="session")return fail("unauthorized",401);
    if(!(await accountMembership(db,player)).active)return fail("media_membership_required",403);
    if(!player.wallet_enabled||player.wallet_billing_mode!==COST_BILLING_MODE)return fail("wallet_disabled",403);
    if(!rtInteger(player.wallet_balance_microusd,rtMIN_LIGHTS_MICROUSD,Number.MAX_SAFE_INTEGER))
      return fail("media_minimum_lights",402);
    const selected=configured(env);
    if(!selected)return fail("hosted_realtime_unavailable",503);
    const body=await readJsonWithLimit(request,320000);
    if(!validRealtimeOffer(body))return fail("invalid_realtime_offer",400);
    const {config,budget}=selected,pricingVersion=config.media_pricing_version,requestId=player.id+":"+body.request_id;
    const held=await reserveUsdMediaRequest(db,{player,memberAuthorized:true,routeVerified:true,
      requestId,kind:"realtime_call",config,pricingVersion,realtimeBudget:budget});
    if(!held.ok)return fail(held.error,["media_minimum_lights","insufficient_wallet_balance"].includes(held.error)?402:409);
    const settle=({terminated=false,usage=null,complete=false,reason="provider_error",notDispatched=false}={})=>
      settleUsdMediaRequest(db,{requestId,playerId:player.id,config,pricingVersion,usage,
        outcome:notDispatched?"not_dispatched":reason==="provider_error"?"provider_error":
          reason==="cancelled"?"cancelled":"success",confirmedUnbilled:notDispatched,
        evidenceRef:id,realtimeTerminated:terminated,realtimeUsageComplete:complete});
    let id=null,dispatched=false;
    try{
      if(request.signal?.aborted){await settle({notDispatched:true});return fail("realtime_cancelled",409);}
      const identity=await sha256Hex("yorubay:"+player.id);
      if(request.signal?.aborted){await settle({notDispatched:true});return fail("realtime_cancelled",409);}
      dispatched=true;
      const transport=await startRealtimeProvider({key:env.OPENAI_API_KEY,config,body,identity,fetcher,
        onCallId:async callId=>{
          id=callId;
          await db.prepare("UPDATE wallet_media_accounting SET evidence_ref=?,resolution='realtime_open',deadline_at=datetime('now',?) WHERE request_id=? AND player_id=?")
            .bind(id,"+"+Math.ceil(config.realtime_session_ms/1000+40)+" seconds",requestId,player.id).run();
        }});
      const terminate=async()=>{
        const ok=await hangupRealtime(env.OPENAI_API_KEY,id,fetcher);
        if(ok)await db.prepare("UPDATE wallet_media_accounting SET resolution='realtime_terminated_pending' WHERE request_id=? AND player_id=? AND resolution='realtime_open'")
          .bind(requestId,player.id).run();
        return ok;
      };
      const stream=controlledRealtimeStream({config,transport,terminate,settle,signal:request.signal,
        waitUntil:promise=>context?.waitUntil?.(promise)});
      return new Response(stream,{headers:{"content-type":"application/x-ndjson","cache-control":"no-store"}});
    }catch{
      if(id&&await hangupRealtime(env.OPENAI_API_KEY,id,fetcher))
        await db.prepare("UPDATE wallet_media_accounting SET resolution='realtime_terminated_pending' WHERE request_id=? AND player_id=?")
          .bind(requestId,player.id).run();
      if(!dispatched)await settle({notDispatched:true});
      // An ambiguous provider dispatch cannot be represented as a zero charge.
      return fail(dispatched?"media_reconciliation_pending":"hosted_realtime_unavailable",502);
    }
  };
}
// Recovery attempts only hangup; it never fabricates complete usage or refunds
// an unresolved call. The existing held wallet entry blocks another call for
// that account. Recovery evidence is still required before production release.
export async function recoverExpiredRealtimeCalls(db,env,fetcher=fetch){
  if(typeof env?.OPENAI_API_KEY!=="string"||!env.OPENAI_API_KEY)return 0;
  const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='wallet_media_accounting'").first();
  if(!table)return 0;
  const rows=await db.prepare("SELECT request_id,player_id,evidence_ref FROM wallet_media_accounting WHERE resolution='realtime_open' AND deadline_at<=datetime('now') LIMIT 100").all();
  let count=0;
  for(const row of rows.results||[]){
    if(!await hangupRealtime(env.OPENAI_API_KEY,row.evidence_ref,fetcher))continue;
    await db.prepare("UPDATE wallet_media_accounting SET resolution='realtime_terminated_pending' WHERE request_id=? AND player_id=? AND resolution='realtime_open'")
      .bind(row.request_id,row.player_id).run();
    count++;
  }
  return count;
}
export const realtimeRoute=createHostedRealtimeRoute();

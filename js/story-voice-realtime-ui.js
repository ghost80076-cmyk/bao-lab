/* One-tap realtime call inside the existing Phone dialog. */
(()=>{
 'use strict';
 const Core=window.BAOStoryRealtimeVoice;
 if(!Core||window.BAOStoryRealtimeCallUI)return;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const btn=(text,fn)=>{const n=el('button',text);n.type='button';n.addEventListener('click',fn);return n;};
 const field=(text,tag='input')=>{const wrap=el('label',text),input=el(tag);input.setAttribute('aria-label',text);wrap.append(input);return {wrap,input};};
 const ISSUER_STORE='yorubay-personal-realtime-v1';
 const CONSENT_STORE='yorubay-personal-realtime-consent-v1';
 let personalToken=null;
 const personalConfig=()=>{try{return Core.issuerConfig(JSON.parse(localStorage.getItem(ISSUER_STORE)||'null'));}catch(_){return null;}};
 const personalIdentity=cfg=>JSON.stringify(cfg);
 const personalConnection=()=>{const cfg=personalConfig();try{if(!cfg||localStorage.getItem(CONSENT_STORE)!==personalIdentity(cfg))return null;}catch(_){return null;}return {...cfg,token:personalToken?.identity===personalIdentity(cfg)?personalToken.value:''};};
 function openPersonal(trigger,{returnTo}={}){
   if(!document.querySelector('#me-view.active'))return false;
   const modal=el('dialog');modal.className='yoru-voice-dialog';modal.setAttribute('aria-label','我的即時通話服務');
   const endpoint=field('自己的通話服務網址');endpoint.input.type='url';endpoint.input.placeholder='https://…';endpoint.input.maxLength=2048;
   const model=field('即時語音模型');model.input.maxLength=128;
   const token=field('服務授權（選填，本頁有效）');token.input.type='password';token.input.autocomplete='off';token.input.maxLength=4096;
   const permission=field('使用此服務通話時，角色資料與麥克風音訊會傳給 OpenAI，並由我的服務計費。');permission.input.type='checkbox';permission.input.required=true;
   const status=el('p');status.setAttribute('role','status');
   const previous=personalConfig();if(previous){endpoint.input.value=previous.endpoint;model.input.value=previous.model;permission.input.checked=!!personalConnection();}
   token.input.placeholder='自己的服務授權，不是 OpenAI 或夜灣金鑰';
   const form=el('form');form.autocomplete='off';
   let closed=false;
   const close=()=>{if(closed)return;closed=true;token.input.value='';modal.close();modal.remove();if(typeof returnTo==='function')returnTo();else trigger?.focus();};
   const save=el('button','保存設定');save.type='submit';
   form.addEventListener('submit',event=>{event.preventDefault();try{
     const cfg=Core.issuerConfig({endpoint:endpoint.input.value,model:model.input.value}),value=token.input.value.trim();
     if(value.length>4096||/[\r\n]/.test(value)||/^(?:sk-|yb_s_|__YORUBAY_ACCOUNT__|BAO_LOCAL_NO_AUTH)/.test(value))throw Error('請使用自己的通話服務授權，不是一般 API 金鑰。');
     if(!permission.input.checked)throw Error('請先確認通話服務的資料與費用。');
     const identity=personalIdentity(cfg);
     localStorage.setItem(ISSUER_STORE,JSON.stringify(cfg));localStorage.setItem(CONSENT_STORE,identity);
     personalToken=value?{identity,value}:null;close();
   }catch(e){status.textContent=e.message||'無法保存通話設定。';}});
   const clear=btn('清除設定',()=>{try{localStorage.removeItem(ISSUER_STORE);localStorage.removeItem(CONSENT_STORE);personalToken=null;close();}catch(_){status.textContent='無法清除設定。';}});
   form.append(endpoint.wrap,model.wrap,token.wrap,permission.wrap,status,save,clear,btn('返回',close));
   modal.append(el('h2','我的即時通話服務'),el('p','進階自備服務：使用自己管理的 HTTPS 通話授權服務，每次接通取得新的 OpenAI Realtime 短效授權。網址與模型留在本機，選填授權僅留在本頁記憶體。保存時不連線、不收費。請勿填入含有秘密的網址。'),form);
   modal.addEventListener('cancel',e=>{e.preventDefault();close();});
   document.body.append(modal);modal.showModal();window.BAOBackNavigation?.track(modal,close);endpoint.input.focus();return true;
 }
 function mount({host,legacy,target,context,canEnter,active,anchor,reviewAnchor,onDraft,onSave,onRecent,canSchedule,onEnter,onExit,onCallState}){
   if(!target||target.group||typeof context!=='function')return null;
   let selected=false,disposed=false,session=null,captured='',source='',rows=[],reviewSource='',fullSource='',ledger=Core.createRecapLedger(),saving=false,saved=false,accepted=false,recordId='',recordDate='',loadEpoch=0,recentText='',connectedOnce=false,recallAvailable=false,scheduleActor=null;
   let personal=null,callInstructions='',profileAbort=null,managed=false;
   const panel=el('div');panel.className='yoru-call-realtime';
   const status=el('p','正在撥號…');status.setAttribute('role','status');
   const log=el('div');log.hidden=true;log.dataset.realtimeLog='1';log.setAttribute('aria-label','暫存通話逐字稿');
   const review=field('確認通話紀錄（可修改）','textarea');review.input.rows=5;review.input.maxLength=1200;review.wrap.hidden=true;
   const staleReview=el('p','故事或角色內容已變更，這次通話紀錄不能保存至目前故事。');staleReview.hidden=true;staleReview.setAttribute('role','status');
   const reviewHint=el('p','僅預填近期有完整緩衝區證據的角色台詞及已提交的玩家轉錄；不保證實際聽見或辨識正確。請自行核對，不確定的內容刪除。最多 1200 字。');reviewHint.hidden=true;
   const recall=field('後續與此角色單獨互動時可帶入原故事模型（原模型可能計費）');recall.input.type='checkbox';recall.wrap.hidden=true;
   const schedule=el('details');schedule.hidden=true;schedule.append(el('summary','選配：將通話約定加入既有 NPC 日程'));
   const task=field('約定原文（從確認紀錄複製）');task.input.maxLength=300;
   const delay=field('幾個故事分鐘後');delay.input.type='number';delay.input.min='1';delay.input.max='52560000';delay.input.step='1';delay.input.placeholder='例如 60';
   const scheduleNote=el('p','填寫兩欄才建立待判定日程，留空則只保存紀錄。日程依故事時間到期，不表示約定已發生；事項文字將依既有日程的故事與狀態模型請求、權限及計費方式處理。');
   schedule.append(scheduleNote,task.wrap,delay.wrap);
   const planInput=()=>task.input.value.trim()||delay.input.value!==''?Core.recapSchedule({actor:scheduleActor,text:task.input.value,inMinutes:Number(delay.input.value)},review.input.value.trim()):undefined;
   const audio=el('audio');audio.hidden=true;audio.autoplay=false;audio.muted=true;
   const supported=()=>typeof window.RTCPeerConnection==='function'&&typeof navigator.mediaDevices?.getUserMedia==='function';
   const eligible=()=>{try{return !disposed&&selected&&host.isConnected&&!document.hidden&&active()&&anchor()===captured&&JSON.stringify(context(false))===source;}catch(_){return false;}};
   const reviewEligible=()=>{try{return eligible()&&typeof reviewAnchor==='function'&&reviewAnchor()===reviewSource;}catch(_){return false;}};
   const renderRows=()=>{log.replaceChildren(...rows.map(row=>el('p',(row.speaker==='player'?'玩家':'角色（生成文字，未確認完整播放）')+'：'+row.text)));};
   const reportEvent=e=>{
     if(!eligible())return;
     ledger.record(e);
     if(session?.status==='connected'&&!session.muted){
       if(e.type==='speech-start')status.textContent='正在聆聽…';
       else if(e.type==='speech-stop')status.textContent='等待對方回應…';
       else if(e.type==='playback-start')status.textContent='對方正在說話';
       else if(['playback-stop','playback-cleared'].includes(e.type))status.textContent='通話中';
     }
     if(e.type==='transcript'&&['player','npc'].includes(e.speaker)&&typeof e.text==='string'&&e.text.trim()){
       const id=e.speaker+':'+e.id;rows=rows.filter(r=>r.id!==id);rows.push({id,speaker:e.speaker,text:e.text.slice(0,1000)});rows=rows.slice(-30);renderRows();
     }
   };
   const sync=()=>{
     const state=session?.status||'idle';
     liveActions.hidden=state!=='connected';
     log.hidden=state!=='connected'||captions.getAttribute('aria-pressed')!=='true';
     onCallState?.(state);
     mute.disabled=state!=='connected';mute.textContent=session?.muted===false?'靜音':'取消靜音';mute.setAttribute('aria-pressed',String(session?.muted===true));
     interrupt.hidden=managed;interrupt.disabled=state!=='connected';
     const ended=state==='closed'&&connectedOnce;
     const reviewing=ended&&reviewEligible()&&typeof onDraft==='function';
     staleReview.hidden=!ended||reviewing;
     review.wrap.hidden=reviewHint.hidden=handoff.hidden=!reviewing;
     const validText=!!review.input.value.trim()&&review.input.value.trim().length<=1200;
     review.input.readOnly=saving||accepted||saved;
     recall.wrap.hidden=!reviewing||!recallAvailable;recall.input.disabled=saving||accepted||saved;
     handoff.disabled=!reviewing||saving||!validText;
     saveLocal.hidden=!reviewing||typeof onSave!=='function';
     schedule.hidden=!reviewing||!scheduleActor;task.input.disabled=delay.input.disabled=saving||accepted||saved;
     saveLocal.disabled=!reviewing||saving||saved||!validText||planInput()===null;
     saveLocal.textContent=saving?'正在保存…':saved?'已確認保存':accepted?'重試本機保存':'確認並保存通話紀錄';

   };
   const clear=()=>{profileAbort?.abort();profileAbort=null;managed=false;personal=null;callInstructions='';loadEpoch++;saving=saved=accepted=connectedOnce=recallAvailable=false;recall.input.checked=false;scheduleActor=null;schedule.open=false;task.input.value=delay.input.value='';recordId=recordDate=recentText=fullSource='';rows=[];ledger=Core.createRecapLedger();review.input.value='';reviewSource='';log.replaceChildren();captions.setAttribute('aria-pressed','false');};
   const readContext=details=>{try{return context(details);}catch(_){return null;}};
   const dial=async()=>{
     if(disposed||selected||!canEnter())return;
     selected=true;legacy.hidden=true;
     if(!supported()){status.textContent='這個瀏覽器無法使用語音通話。';return;}
     const issuer=personalConnection();
     const data=readContext(true),light=readContext(false);
     if(!data||!light){status.textContent='目前無法撥通，請稍後再試。';return;}
     const initial=Core.callInstructions(data);
     if(!initial||initial.length>10800){status.textContent='目前無法撥通，請稍後再試。';return;}
     personal=issuer;captured=anchor();source=JSON.stringify(light);fullSource=JSON.stringify(data);reviewSource=typeof reviewAnchor==='function'?reviewAnchor():'';
     callInstructions=initial;recallAvailable=!!data.actor?.identity;
     scheduleActor=data.actor?.identity?.kind==='npc'&&canSchedule?.()===true?data.actor.identity:null;
     onEnter?.();status.textContent='正在撥號…';
     if(!reviewEligible()||JSON.stringify(readContext(true))!==fullSource){status.textContent='故事內容已變更，請重新撥打。';return;}
     const pilot=window.BAOCreditsPilot,hasAccount=pilot?.hasAccountSession?.()===true;
     profileAbort=new AbortController();let profile=null;
     if(hasAccount)try{profile=await pilot.readAccountProfile(profileAbort.signal);}catch(_){}
     if(disposed||profileAbort.signal.aborted||!reviewEligible()||JSON.stringify(readContext(true))!==fullSource)return;
     profileAbort=null;
     const route=Core.chooseCallService({hasAccount,profile,personal:!!issuer});
     if(route==='insufficient'){status.textContent='燈火不足，至少需要 1,000 燈火。';return;}
     if(route==='unavailable'){status.textContent='目前無法確認通話服務，請稍後再試。';return;}
     if(route==='setup'){status.textContent='尚未設定通話服務，請前往「我的」設定。';return;}
     managed=route==='hosted';let failureMessage='';
     recordId='recap-'+crypto.randomUUID();recordDate=new Date().toISOString();
     try{
       const adapter=managed?Core.hostedWebRTC({instructions:callInstructions,audio,
         connectCall:async args=>{try{return await pilot.connectRealtimeCall(args);}catch(error){failureMessage=error?.message||'';throw error;}}}):
         Core.openAIWebRTC({expectedModel:issuer.model,instructions:callInstructions,audio,
         getClientSecret:async({signal})=>Core.requestIssuerSecret(issuer,{signal})});
       const current=Core.createSession({adapter,consent:true,active:eligible,onEvent:reportEvent,onStatus:e=>{
         if(disposed)return;
         if(e.status==='closed'){review.input.value=ledger.draft();status.textContent=connectedOnce?'即時通話已停止。可選擇保存紀錄。':failureMessage||'未能接通，請返回後重試。';}
         else if(e.status==='connecting')status.textContent='正在接通…';
         else {connectedOnce=true;status.textContent=e.muted?'已靜音':'通話中';}
         sync();
       }});
       session=current;sync();
       // The connect button explicitly authorizes opening the microphone once
       // the existing transport and reviewed story scope are confirmed.
       if(await current.start()&&eligible())current.setMuted(false);
       if(current.status==='idle')current.close('scope-changed');
     }catch(_){status.textContent='未能接通，請稍後再試。';}
     finally{sync();}
   };
   const mute=btn('靜音',()=>{if(eligible())session?.setMuted(!session.muted);});
   const interrupt=btn('打斷角色',()=>{if(eligible()&&session?.interrupt())ledger.interrupt();});
   const captions=btn('字幕',()=>{captions.setAttribute('aria-pressed',String(captions.getAttribute('aria-pressed')!=='true'));sync();});
   captions.setAttribute('aria-pressed','false');
   const handoff=btn('確認並帶回故事草稿',()=>{
     if(handoff.disabled||session?.status!=='closed'||!reviewEligible()){status.textContent='故事或收件範圍已變更，未帶回草稿。';return;}
     if(onDraft(review.input.value.trim())!==true)status.textContent='無法帶回草稿，原通話紀錄仍保留。';
   });
   const saveLocal=btn('確認並保存通話紀錄',async()=>{
     if(saveLocal.disabled||session?.status!=='closed'||!reviewEligible()||!recordId||!recordDate)return;
     saving=true;sync();
     try{
       const result=await onSave({id:recordId,createdAt:recordDate,text:review.input.value.trim(),storyRecall:recallAvailable&&recall.input.checked,...(planInput()?{callSchedule:planInput()}:{})},reviewEligible);
       if(disposed||!selected)return;
       accepted=accepted||result?.accepted===true;saved=result?.ok===true;
       status.textContent=result?.message||'未確認寫入，請保留本頁。';
     }catch(_){if(!disposed&&selected)status.textContent='未確認寫入，請保留本頁並重試。';}
     finally{saving=false;if(!disposed&&selected)sync();}
   });
   const liveActions=el('div');liveActions.className='yoru-call-actions yoru-call-live-actions';liveActions.append(mute,interrupt,captions);
   panel.append(status,liveActions,log,staleReview,reviewHint,review.wrap,recall.wrap,schedule,saveLocal,handoff,audio);
   for(const input of [review.input,task.input,delay.input])input.addEventListener('input',sync);
   legacy.hidden=true;
   host.append(panel);sync();
   return Object.freeze({get selected(){return selected;},dial,refresh:sync,hangup(){if(!session||!['connecting','connected'].includes(session.status))return false;session.close();return true;},close(){if(disposed)return;disposed=true;session?.close();session=null;clear();}});
 }
 window.BAOStoryRealtimeCallUI=Object.freeze({mount,openPersonal,hasPersonal:()=>!!personalConnection()});
})();

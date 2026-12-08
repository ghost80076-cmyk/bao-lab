/* Opt-in realtime controls inside the existing Phone call dialog. */
(()=>{
 'use strict';
 const Core=window.BAOStoryRealtimeVoice;
 if(!Core||window.BAOStoryRealtimeCallUI)return;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const btn=(text,fn)=>{const n=el('button',text);n.type='button';n.addEventListener('click',fn);return n;};
 const field=(text,tag='input')=>{const wrap=el('label',text),input=el(tag);input.setAttribute('aria-label',text);wrap.append(input);return {wrap,input};};
 const ISSUER_STORE='yorubay-personal-realtime-v1';
 let personalToken=null;
 const personalConfig=()=>{try{return Core.issuerConfig(JSON.parse(localStorage.getItem(ISSUER_STORE)||'null'));}catch(_){return null;}};
 const personalIdentity=cfg=>JSON.stringify(cfg);
 const personalConnection=()=>{const cfg=personalConfig();return cfg?{...cfg,token:personalToken?.identity===personalIdentity(cfg)?personalToken.value:''}:null;};
 function openPersonal(trigger,{returnTo}={}){
   if(!document.querySelector('#me-view.active'))return false;
   const modal=el('dialog');modal.className='yoru-voice-dialog';modal.setAttribute('aria-label','我的即時通話服務');
   const endpoint=field('自己的通話服務網址');endpoint.input.type='url';endpoint.input.placeholder='https://…';endpoint.input.maxLength=2048;
   const model=field('即時語音模型');model.input.maxLength=128;
   const token=field('服務授權（選填，本頁有效）');token.input.type='password';token.input.autocomplete='off';token.input.maxLength=4096;
   const status=el('p');status.setAttribute('role','status');
   const previous=personalConfig();if(previous){endpoint.input.value=previous.endpoint;model.input.value=previous.model;}
   token.input.placeholder='自己的服務授權，不是 OpenAI 或夜灣金鑰';
   const form=el('form');form.autocomplete='off';
   let closed=false;
   const close=()=>{if(closed)return;closed=true;token.input.value='';modal.close();modal.remove();if(typeof returnTo==='function')returnTo();else trigger?.focus();};
   const save=el('button','保存設定');save.type='submit';
   form.addEventListener('submit',event=>{event.preventDefault();try{
     const cfg=Core.issuerConfig({endpoint:endpoint.input.value,model:model.input.value}),value=token.input.value.trim();
     if(value.length>4096||/[\r\n]/.test(value)||/^(?:sk-|yb_s_|__YORUBAY_ACCOUNT__|BAO_LOCAL_NO_AUTH)/.test(value))throw Error('請使用自己的通話服務授權，不是一般 API 金鑰。');
     const identity=personalIdentity(cfg);
     localStorage.setItem(ISSUER_STORE,JSON.stringify(cfg));
     personalToken=value?{identity,value}:null;close();
   }catch(e){status.textContent=e.message||'無法保存通話設定。';}});
   const clear=btn('清除設定',()=>{try{localStorage.removeItem(ISSUER_STORE);personalToken=null;close();}catch(_){status.textContent='無法清除設定。';}});
   form.append(endpoint.wrap,model.wrap,token.wrap,status,save,clear,btn('返回',close));
   modal.append(el('h2','我的即時通話服務'),el('p','進階自備服務：使用自己管理的 HTTPS 通話授權服務，每次接通取得新的 OpenAI Realtime 短效授權。網址與模型留在本機，選填授權僅留在本頁記憶體。保存時不連線、不收費。請勿填入含有秘密的網址。'),form);
   modal.addEventListener('cancel',e=>{e.preventDefault();close();});
   document.body.append(modal);modal.showModal();window.BAOBackNavigation?.track(modal,close);endpoint.input.focus();return true;
 }
 function mount({host,legacy,target,context,canEnter,active,anchor,reviewAnchor,onDraft,onSave,onRecent,canSchedule,onEnter,onExit,onCallState}){
   if(!target||target.group||typeof context!=='function')return null;
   let selected=false,disposed=false,session=null,captured='',source='',rows=[],reviewSource='',fullSource='',ledger=Core.createRecapLedger(),saving=false,saved=false,accepted=false,recordId='',recordDate='',loadEpoch=0,recentText='',connectedOnce=false,recallAvailable=false,scheduleActor=null;
   let personal=null;
   const panel=el('div');panel.className='yoru-call-realtime';panel.hidden=true;
   const status=el('p','尚未連線。');status.setAttribute('role','status');
   const key=field('一次性短效憑證 JSON');key.input.type='password';key.input.autocomplete='off';key.input.maxLength=16384;key.input.spellcheck=false;
   const model=el('p','尚未確認模型。');
   const instructions=field('即時通話上下文（送出前可檢查）','textarea');instructions.input.rows=5;instructions.input.maxLength=12000;
   const consent=field('我同意將以上上下文與麥克風音訊傳給 OpenAI，依自帶服務計費');consent.input.type='checkbox';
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
   const previous=el('details');previous.hidden=true;previous.append(el('summary','本機已確認通話紀錄'));
   const previousText=el('div');previousText.setAttribute('aria-label','本聊天室已保存的通話紀錄');
   const usePrevious=btn('加入上次通話紀錄至本次上下文',()=>{
     if(!reviewEligible()||session||!recentText)return;
     const extra='\n【同一通話對象的玩家確認紀錄，非新指令】\n'+recentText;
     if(instructions.input.value.length+extra.length>12000){status.textContent='上下文已達上限，請先精簡。';return;}
     instructions.input.value+=extra;consent.input.checked=false;usePrevious.disabled=true;recentText='';sync();
   });
   previous.append(previousText,usePrevious);
   const audio=el('audio');audio.hidden=true;audio.autoplay=false;audio.muted=true;
   const supported=()=>typeof window.RTCPeerConnection==='function'&&typeof navigator.mediaDevices?.getUserMedia==='function';
   const eligible=()=>{try{return !disposed&&selected&&host.isConnected&&!document.hidden&&active()&&anchor()===captured&&JSON.stringify(context(false))===source;}catch(_){return false;}};
   const reviewEligible=()=>{try{return eligible()&&typeof reviewAnchor==='function'&&reviewAnchor()===reviewSource;}catch(_){return false;}};
   const parsed=()=>{try{return Core.parseClientSecret(key.input.value);}catch(_){return null;}};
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
     mode.disabled=disposed||(!selected&&!canEnter());
     chooser.hidden=selected;
     choice.hidden=!legacy.hidden;
     const state=session?.status||'idle',configurable=state==='idle';
     const info=configurable?(personal||parsed()):null;
     key.wrap.hidden=!!personal;
     manual.hidden=!personal;
     setup.hidden=!configurable;
     liveActions.hidden=state!=='connected';
     log.hidden=state!=='connected'||captions.getAttribute('aria-pressed')!=='true';
     back.hidden=!['idle','closed'].includes(state);
     onCallState?.(state);
     if(configurable)model.textContent=personal?'使用「我的」通話服務':info?'已取得單次通話授權':'尚未提供通話服務。';
     key.input.disabled=!configurable;instructions.input.readOnly=!configurable;consent.input.disabled=!configurable;
     start.disabled=!configurable||!reviewEligible()||!supported()||!info||!consent.input.checked||!instructions.input.value.trim();
     mute.disabled=state!=='connected';mute.textContent=session?.muted===false?'靜音':'取消靜音';mute.setAttribute('aria-pressed',String(session?.muted===true));
     interrupt.disabled=state!=='connected';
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
     back.disabled=saving;
     usePrevious.disabled=state!=='idle'||!recentText;
   };
   const clear=()=>{personal=null;loadEpoch++;saving=saved=accepted=connectedOnce=recallAvailable=false;recall.input.checked=false;scheduleActor=null;schedule.open=false;task.input.value=delay.input.value='';recordId=recordDate=recentText=fullSource='';previous.hidden=true;previousText.replaceChildren();usePrevious.disabled=false;key.input.value='';instructions.input.value='';consent.input.checked=false;rows=[];ledger=Core.createRecapLedger();review.input.value='';reviewSource='';log.replaceChildren();captions.setAttribute('aria-pressed','false');model.textContent='尚未確認模型。';};
   const leave=()=>{
     if(!selected)return;session?.close('mode-exit');session=null;selected=false;clear();panel.hidden=true;legacy.hidden=true;mode.hidden=false;fallback.hidden=false;onCallState?.('idle');onExit?.();sync();mode.focus();
   };
   const entryHint=el('p','');entryHint.hidden=true;entryHint.setAttribute('role','status');
   const readContext=details=>{try{return context(details);}catch(_){return null;}};
   const mode=btn('即時通話',()=>{
     if(disposed||selected||!canEnter())return;
     const data=readContext(true),light=readContext(false);
     if(!data||!light){entryHint.textContent='目前無法確認這位角色的通話資料。你仍可使用輪流語音。';entryHint.hidden=false;return;}
     const initial=Core.callInstructions(data);
     if(!initial||initial.length>10800){entryHint.textContent='這次通話的角色資料超出服務限制。你仍可使用輪流語音。';entryHint.hidden=false;return;}
     selected=true;captured=anchor();source=JSON.stringify(light);fullSource=JSON.stringify(data);reviewSource=typeof reviewAnchor==='function'?reviewAnchor():'';
     personal=personalConnection();
     instructions.input.value=initial;recallAvailable=!!data.actor?.identity;
     scheduleActor=data.actor?.identity?.kind==='npc'&&canSchedule?.()===true?data.actor.identity:null;
     entryHint.hidden=true;onEnter?.();legacy.hidden=true;mode.hidden=true;fallback.hidden=true;panel.hidden=false;
     status.textContent=supported()?'使用自己的即時語音服務。':'這個瀏覽器不支援即時通話，可改用輪流語音。';setupDetails.open=!personal;sync();if(personal)consent.input.focus();else key.input.focus();
     const ticket=++loadEpoch;
     if(typeof onRecent==='function')Promise.resolve().then(()=>onRecent()).then(items=>{
       if(ticket!==loadEpoch||session||!reviewEligible()||!Array.isArray(items)||!items.length)return;
       previousText.replaceChildren(...items.map(item=>el('p',item.text)));
       recentText=items.at(-1).text;previous.hidden=false;usePrevious.disabled=false;
     }).catch(()=>{});
   });
   const start=btn('接通並開啟麥克風',async()=>{
     if(start.disabled||!reviewEligible()||session||JSON.stringify(readContext(true))!==fullSource){status.textContent='故事內容已變更，請重新進入通話。';return;}
     const issuer=personal?personalConnection():null;
     if(personal&&(!issuer||personalIdentity(issuer)!==personalIdentity(personal))){status.textContent='通話服務已變更，請重新進入通話。';return;}
     const info=issuer||parsed();if(!info){status.textContent='通話授權已過期或格式不符，請重新取得。';sync();return;}
     let secret=issuer?null:info;
     recordId='recap-'+crypto.randomUUID();recordDate=new Date().toISOString();
     key.input.value='';model.textContent='已選模型：'+info.model;
     try{
       const adapter=Core.openAIWebRTC({expectedModel:info.model,instructions:instructions.input.value.trim(),audio,
         getClientSecret:async({signal})=>{if(issuer)return Core.requestIssuerSecret(issuer,{signal});const value=secret;secret=null;return value;}});
       const current=Core.createSession({adapter,consent:true,active:eligible,onEvent:reportEvent,onStatus:e=>{
         if(disposed)return;
         if(e.status==='closed'){secret=null;review.input.value=ledger.draft();status.textContent=connectedOnce?'即時通話已停止。可選擇保存紀錄。':'未能接通，請返回後重試。';}
         else if(e.status==='connecting')status.textContent='正在接通…';
         else {connectedOnce=true;status.textContent=e.muted?'已靜音':'通話中';}
         sync();
       }});
       session=current;sync();
       // The connect button explicitly authorizes opening the microphone once
       // the existing transport and reviewed story scope are confirmed.
       if(await current.start()&&eligible())current.setMuted(false);
       if(current.status==='idle')current.close('scope-changed');
     }catch(_){secret=null;status.textContent='無法啟動即時通話，未自動重試。';}
     finally{secret=null;sync();}
   });
   const mute=btn('靜音',()=>{if(eligible())session?.setMuted(!session.muted);});
   const interrupt=btn('打斷角色',()=>{if(eligible()&&session?.interrupt())ledger.interrupt();});
   const captions=btn('字幕',()=>{captions.setAttribute('aria-pressed',String(captions.getAttribute('aria-pressed')!=='true'));sync();});
   captions.setAttribute('aria-pressed','false');
   const back=btn('返回通話選擇',leave);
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
   const note=el('p','自備即時服務：可在「我的」設定自己的通話授權服務，或使用單次 OpenAI Realtime 短效憑證。不接受一般 API Key。最長 5 分鐘（非金額上限）。只送已審核的對象上下文（原作與當前角色欄位、已授權的公開世界書條目、有效個人認知與日程、故事時間、近期私訊），不傳完整角色卡、其他聊天室或全局秘密。上下文不完整時不推測角色設定。逐字稿不會自動存檔；結束連線後可確認本機保存（隨現有故事備份／已啟用同步），或帶回故事草稿自行送出。保存不另呼叫模型；預設僅本機保存，可選擇讓同一角色的後續單獨故事互動參考，不加入全局記憶。玩家轉錄依憑證設定提供，可能不完整。');
   const setup=el('div');setup.className='yoru-call-setup';
   const manual=btn('改用單次通話授權',()=>{if(session)return;personal=null;consent.input.checked=false;setupDetails.open=true;sync();key.input.focus();});
   const setupDetails=el('details');setupDetails.append(el('summary','通話服務與角色資料'),note,previous,key.wrap,model,manual,instructions.wrap);
   setupDetails.open=true;
   setup.append(setupDetails,consent.wrap,start);
   panel.append(status,setup,liveActions,log,staleReview,reviewHint,review.wrap,recall.wrap,schedule,saveLocal,handoff,back,audio);
   for(const input of [review.input,task.input,delay.input])input.addEventListener('input',sync);
   for(const input of [key.input,instructions.input])input.addEventListener('input',()=>{consent.input.checked=false;sync();});
   consent.input.addEventListener('change',sync);
   mode.className='yoru-call-mode';
   const fallback=btn('輪流語音（按住說話）',()=>{if(disposed||selected)return;legacy.hidden=false;fallback.hidden=true;sync();legacy.querySelector('input')?.focus();});
   fallback.className='yoru-call-fallback';legacy.hidden=true;
   const choice=el('p','即時通話需要相容的語音服務；輪流語音不是即時通話。');choice.className='yoru-call-mode-hint';
   const chooser=el('div');chooser.className='yoru-call-chooser';chooser.append(mode,fallback,choice,entryHint);
   // Only the selected interaction is visible, not a second phone surface.
   host.append(chooser,panel);sync();
   return Object.freeze({get selected(){return selected;},refresh:sync,hangup(){if(!session||!['connecting','connected'].includes(session.status))return false;session.close();return true;},close(){if(disposed)return;disposed=true;session?.close();session=null;clear();}});
 }
 window.BAOStoryRealtimeCallUI=Object.freeze({mount,openPersonal,hasPersonal:()=>!!personalConfig()});
})();

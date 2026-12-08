/* Opt-in realtime controls inside the existing Phone call dialog. */
(()=>{
 'use strict';
 const Core=window.BAOStoryRealtimeVoice;
 if(!Core||window.BAOStoryRealtimeCallUI)return;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const btn=(text,fn)=>{const n=el('button',text);n.type='button';n.addEventListener('click',fn);return n;};
 const field=(text,tag='input')=>{const wrap=el('label',text),input=el(tag);input.setAttribute('aria-label',text);wrap.append(input);return {wrap,input};};
 function mount({host,legacy,target,context,canEnter,active,anchor,reviewAnchor,onDraft,onSave,onRecent,canSchedule,onEnter,onExit}){
   if(!target||target.group||typeof context!=='function')return null;
   let selected=false,disposed=false,session=null,captured='',source='',rows=[],reviewSource='',fullSource='',ledger=Core.createRecapLedger(),saving=false,saved=false,accepted=false,recordId='',recordDate='',loadEpoch=0,recentText='',connectedOnce=false,recallAvailable=false,scheduleActor=null;
   const panel=el('section');panel.className='yoru-call-realtime';panel.hidden=true;
   const status=el('p','尚未連線。');status.setAttribute('role','status');
   const key=field('一次性短效憑證 JSON');key.input.type='password';key.input.autocomplete='off';key.input.maxLength=16384;key.input.spellcheck=false;
   const model=el('p','尚未確認模型。');
   const instructions=field('即時通話上下文（送出前可檢查）','textarea');instructions.input.rows=5;instructions.input.maxLength=12000;
   const consent=field('我同意將以上上下文與麥克風音訊傳給 OpenAI，依自帶服務計費');consent.input.type='checkbox';
   const log=el('div');log.dataset.realtimeLog='1';log.setAttribute('aria-label','暫存通話逐字稿');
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
     if(e.type==='transcript'&&['player','npc'].includes(e.speaker)&&typeof e.text==='string'&&e.text.trim()){
       const id=e.speaker+':'+e.id;rows=rows.filter(r=>r.id!==id);rows.push({id,speaker:e.speaker,text:e.text.slice(0,1000)});rows=rows.slice(-30);renderRows();
     }
   };
   const sync=()=>{
     mode.disabled=disposed||(!selected&&!canEnter());
     const state=session?.status||'idle',configurable=state==='idle';
     const info=configurable?parsed():null;
     if(configurable)model.textContent=info?'憑證模型：'+info.model:'尚未確認模型。';
     key.input.disabled=!configurable;instructions.input.readOnly=!configurable;consent.input.disabled=!configurable;
     start.disabled=!configurable||!reviewEligible()||!supported()||!info||!consent.input.checked||!instructions.input.value.trim();
     mute.disabled=state!=='connected';mute.textContent=session?.muted===false?'關閉麥克風':'開啟麥克風';
     interrupt.disabled=state!=='connected';stop.disabled=!['connecting','connected'].includes(state);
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
   const clear=()=>{loadEpoch++;saving=saved=accepted=connectedOnce=recallAvailable=false;recall.input.checked=false;scheduleActor=null;schedule.open=false;task.input.value=delay.input.value='';recordId=recordDate=recentText=fullSource='';previous.hidden=true;previousText.replaceChildren();usePrevious.disabled=false;key.input.value='';instructions.input.value='';consent.input.checked=false;rows=[];ledger=Core.createRecapLedger();review.input.value='';reviewSource='';log.replaceChildren();model.textContent='尚未確認模型。';};
   const leave=()=>{
     if(!selected)return;session?.close('mode-exit');session=null;selected=false;clear();panel.hidden=true;legacy.hidden=false;mode.hidden=false;onExit?.();mode.focus();
   };
   const entryHint=el('p','');entryHint.hidden=true;entryHint.setAttribute('role','status');
   const readContext=details=>{try{return context(details);}catch(_){return null;}};
   const mode=btn('即時通話（需相容服務）',()=>{
     if(disposed||selected||!canEnter())return;
     const data=readContext(true),light=readContext(false);
     if(!data||!light){entryHint.textContent='無法安全確認即時通話的上下文；請使用既有輪流通話。';entryHint.hidden=false;return;}
     const initial=Core.callInstructions(data);
     if(!initial||initial.length>10800){entryHint.textContent='通話上下文超出限制，請使用既有輪流通話。';entryHint.hidden=false;return;}
     selected=true;captured=anchor();source=JSON.stringify(light);fullSource=JSON.stringify(data);reviewSource=typeof reviewAnchor==='function'?reviewAnchor():'';
     instructions.input.value=initial;recallAvailable=!!data.actor?.identity;
     scheduleActor=data.actor?.identity?.kind==='npc'&&canSchedule?.()===true?data.actor.identity:null;
     entryHint.hidden=true;onEnter?.();legacy.hidden=true;mode.hidden=true;panel.hidden=false;
     status.textContent=supported()?'請使用自行取得的短效憑證，確認上下文後連線。':'此瀏覽器不支援即時音訊；可返回輪流通話。';sync();key.input.focus();
     const ticket=++loadEpoch;
     if(typeof onRecent==='function')Promise.resolve().then(()=>onRecent()).then(items=>{
       if(ticket!==loadEpoch||session||!reviewEligible()||!Array.isArray(items)||!items.length)return;
       previousText.replaceChildren(...items.map(item=>el('p',item.text)));
       recentText=items.at(-1).text;previous.hidden=false;usePrevious.disabled=false;
     }).catch(()=>{});
   });
   const start=btn('開始即時通話',async()=>{
     if(start.disabled||!reviewEligible()||session||JSON.stringify(readContext(true))!==fullSource){status.textContent='故事內容已變更，請重新進入通話。';return;}
     const info=parsed();if(!info){status.textContent='憑證已過期或格式不符，請重新取得。';sync();return;}
     let secret=info;
     recordId='recap-'+crypto.randomUUID();recordDate=new Date().toISOString();
     key.input.value='';model.textContent='已選模型：'+info.model;
     try{
       const adapter=Core.openAIWebRTC({expectedModel:info.model,instructions:instructions.input.value.trim(),audio,
         getClientSecret:async()=>{const value=secret;secret=null;return value;}});
       const current=Core.createSession({adapter,consent:true,active:eligible,onEvent:reportEvent,onStatus:e=>{
         if(disposed)return;
         if(e.status==='closed'){secret=null;review.input.value=ledger.draft();status.textContent='即時通話已停止；不自動重試。逐字稿僅暫存。';}
         else if(e.status==='connecting')status.textContent='正在連線（麥克風保持靜音）…';
         else {connectedOnce=true;status.textContent=e.muted?'已連線，麥克風靜音。':'即時通話中。';}
         sync();
       }});
       session=current;sync();
       await current.start();
       if(current.status==='idle')current.close('scope-changed');
     }catch(_){secret=null;status.textContent='無法啟動即時通話，未自動重試。';}
     finally{secret=null;sync();}
   });
   const mute=btn('開啟麥克風',()=>{if(eligible())session?.setMuted(!session.muted);});
   const interrupt=btn('打斷角色',()=>{if(eligible()&&session?.interrupt())ledger.interrupt();});
   const stop=btn('結束即時連線',()=>session?.close());
   const back=btn('返回輪流通話',leave);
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
   const actions=el('div');actions.className='yoru-call-actions';actions.append(start,mute,interrupt,stop,back);
   const note=el('p','實驗性功能：需自備相容 OpenAI Realtime 短效憑證，不接受一般 API Key。最長 5 分鐘（非金額上限）。只送已審核的對象上下文（原作與當前角色欄位、已授權的公開世界書條目、有效個人認知與日程、故事時間、近期私訊），不傳完整角色卡、其他聊天室或全局秘密。上下文不完整時不推測角色設定。逐字稿不會自動存檔；結束連線後可確認本機保存（隨現有故事備份／已啟用同步），或帶回故事草稿自行送出。保存不另呼叫模型；預設僅本機保存，可選擇讓同一角色的後續單獨故事互動參考，不加入全局記憶。玩家轉錄依憑證設定提供，可能不完整。');
   panel.append(note,previous,key.wrap,model,instructions.wrap,consent.wrap,status,actions,log,staleReview,reviewHint,review.wrap,recall.wrap,schedule,saveLocal,handoff,audio);
   for(const input of [review.input,task.input,delay.input])input.addEventListener('input',sync);
   for(const input of [key.input,instructions.input])input.addEventListener('input',()=>{consent.input.checked=false;sync();});
   consent.input.addEventListener('change',sync);
   mode.className='yoru-call-mode';
   host.append(mode,entryHint,panel);sync();
   return Object.freeze({get selected(){return selected;},refresh:sync,close(){if(disposed)return;disposed=true;session?.close();session=null;clear();}});
 }
 window.BAOStoryRealtimeCallUI=Object.freeze({mount});
})();

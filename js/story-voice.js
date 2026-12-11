/* Explicit opt-in voice tools. Device or explicitly authorized chapter-only custom TTS. */
(()=>{
 'use strict';
 const Core=window.BAOStoryVoiceCore;
 if(!Core||typeof App==='undefined'||typeof Chat==='undefined'||window.BAOStoryVoice)return;
 const STORE='yorubay-device-voice-v1',CUSTOM_STORE='yorubay-custom-voice-v1',HOSTED_ROLE_STORE='yorubay-hosted-role-voice-v1';
 const hostedCatalog=pilot=>(pilot?.hostedSpeechModels?.()||[]).filter(m=>m?.provider==='openrouter'&&typeof m.model==='string'&&Array.isArray(m.voices)&&m.voices.length&&m.voices.every(x=>typeof x==='string'&&x));
 const hostedRoleKey=(cardId,actorId)=>Core.profileKey(cardId,actorId);
 function hostedRoleChoices(){
   try{const data=JSON.parse(localStorage.getItem(HOSTED_ROLE_STORE)||'{}');return data&&typeof data==='object'&&!Array.isArray(data)?data:{};}catch(_){return {};}
 }
 function rememberHostedRole(cardId,actorId,model,voice){
   if(!actorId||!model?.voices.includes(voice))return;
   try{const data=hostedRoleChoices(),key=hostedRoleKey(cardId,actorId);delete data[key];data[key]={model:model.model,voice};localStorage.setItem(HOSTED_ROLE_STORE,JSON.stringify(Object.fromEntries(Object.entries(data).slice(-100))));}catch(_){}
 }
 function hostedRoleSelection(models,cardId,actorId,modelId){
   const key=hostedRoleKey(cardId,actorId),stored=hostedRoleChoices()[key];
   const model=models.find(m=>m.model===modelId)||models.find(m=>m.model===stored?.model)||models[0];
   if(!model)return null;
   if(stored?.model===model.model&&model.voices.includes(stored.voice))return {model,voice:stored.voice};
   // The server catalog has IDs, not verified style/gender metadata. A stable
   // role-specific default is preferable to inventing a semantic match.
   let hash=2166136261;
   for(const char of key)hash=Math.imul(hash^char.charCodeAt(0),16777619);
   const voices=[...new Set(model.voices)].sort();
   return {model,voice:voices[(hash>>>0)%voices.length]};
 }
 function readCustom(){
   try{
     const o=JSON.parse(localStorage.getItem(CUSTOM_STORE)||'{}'),out=Object.create(null);
     if(!o||typeof o!=='object'||Array.isArray(o))return out;
     for(const [id,p] of Object.entries(o).slice(-102)){
       try{if(id==='stt')out[id]=Core.savedSTT(p);else if(id==='ttsService')out[id]=savedTTSService(p);else if(id.startsWith('tts:'))out[id]=Core.savedTTS(p,p?.voices);}catch(_){}
     }
     return out;
   }catch(_){return Object.create(null);}
 }
 function writeCustom(id,value){
   const data=readCustom();delete data[id];if(value)data[id]=value;
   const stt=data.stt,ttsService=data.ttsService;delete data.stt;delete data.ttsService;
   localStorage.setItem(CUSTOM_STORE,JSON.stringify({...Object.fromEntries(Object.entries(data).slice(-100)),...(stt?{stt}:{}),...(ttsService?{ttsService}:{})}));
 }
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const btn=(text,fn)=>{const n=el('button',text);n.type='button';n.addEventListener('click',fn);return n;};
 const field=(label,tag='select')=>{const wrap=el('label',label),input=el(tag);input.setAttribute('aria-label',label);wrap.append(input);return {wrap,input};};
 const options=(select,rows)=>select.replaceChildren(...rows.map(([v,t])=>{const n=el('option',t);n.value=v;return n;}));
 const makeRecognition=(Recognition,language)=>{const rec=new Recognition();rec.lang=language;rec.continuous=false;rec.interimResults=false;rec.maxAlternatives=1;return rec;};
 const languageOptions=[['zh-TW','繁體中文／華語'],['ja-JP','日本語'],['ko-KR','한국어'],['en-US','English']];
 // Existing CUSTOM_STORE owns nonsecret STT settings. No new storage key.
 // Optional personal credential is page-only and never exposed by a getter.
 let personalSTTKey=null,personalSTTDialog=null;
 const sttIdentity=raw=>{
   try{const cfg=Core.savedSTT(raw);return JSON.stringify([cfg.endpoint,cfg.model]);}catch(_){return null;}
 };
 const validPersonalSTTKey=key=>key!=='__YORUBAY_ACCOUNT__'&&key!=='BAO_LOCAL_NO_AUTH'&&!/^yb_s_/.test(key);
 const personalSTTMatches=raw=>Boolean(personalSTTKey&&personalSTTKey.identity===sttIdentity(raw)&&personalSTTKey.identity===sttIdentity(readCustom().stt));
 const hasPersonalSTT=()=>Boolean(readCustom().stt);
 function closePersonalSTT(restore = false){
   if(!personalSTTDialog)return;
   const {modal,trigger,key,returnTo}=personalSTTDialog;personalSTTDialog=null;
   key.value='';if(modal.open)modal.close();modal.remove();
   if(trigger?.isConnected&&trigger.closest('#me-view.active'))trigger.focus({preventScroll:true});
   if (restore === true) returnTo?.();
 }
 function openPersonalSTT(trigger, navigationOptions = {}){
   if(active||!document.querySelector('#me-view.active'))return false;
   closePersonalSTT();
   const modal=el('dialog');modal.id='bao-personal-stt';modal.className='yoru-voice-dialog';
   modal.setAttribute('aria-labelledby','bao-personal-stt-title');
   const title=el('h2','我的語音輸入服務');title.id='bao-personal-stt-title';
   const form=el('form');form.autocomplete='off';
   const section=el('section');
   const endpoint=field('STT 接口網址','input');endpoint.input.type='url';
   endpoint.input.placeholder='https://服務網址/v1/audio/transcriptions';
   const model=field('STT 模型 ID','input');model.input.maxLength=200;
   const lang=field('輸入語言');options(lang.input,languageOptions);
   const key=field('STT API Key（選填）','input');key.input.type='password';key.input.autocomplete='off';key.input.maxLength=4096;
   const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   const saved=readCustom().stt;
   if(saved){endpoint.input.value=saved.endpoint;model.input.value=saved.model;lang.input.value=saved.language;}
   const raw=()=>({endpoint:endpoint.input.value,model:model.input.value,language:lang.input.value,key:key.input.value});
   let allowReuse=true;
   const hint=()=>{key.input.placeholder=allowReuse&&personalSTTMatches(raw())?'留空沿用本頁 STT 金鑰':'免驗證服務可留空';};
   for(const input of [endpoint.input,model.input])input.addEventListener('input',()=>{allowReuse=false;key.input.value='';hint();});
   hint();
   const saveButton=el('button','保存 STT 接口設定');saveButton.type='submit';
   form.addEventListener('submit',event=>{
     event.preventDefault();
     try{
       const draft=raw(),candidate=Core.sttConfig(draft),savedConfig=Core.savedSTT(draft);
       if(!validPersonalSTTKey(candidate.key))throw Error('請使用自己的 STT 金鑰。');
       const inherited=allowReuse&&personalSTTMatches(draft)?personalSTTKey.key:'';
       const value=candidate.key||inherited;
       writeCustom('stt',savedConfig);
       personalSTTKey=value?{identity:sttIdentity(savedConfig),key:value}:null;
       quickInputConsent=null;closePersonalSTT();
     }catch(e){status.textContent=e.message||'無法保存設定。';}
   });
   const clearKey=btn('清除本頁 STT 金鑰',()=>{personalSTTKey=null;allowReuse=false;key.input.value='';hint();status.textContent='已清除本頁金鑰；網址、模型與語言未變更。';});
   const clear=btn('清除已保存 STT 設定',()=>{try{writeCustom('stt',null);personalSTTKey=null;quickInputConsent=null;closePersonalSTT();}catch(_){status.textContent='無法清除設定。';}});
   section.append(endpoint.wrap,model.wrap,lang.wrap,key.wrap,saveButton,clearKey,clear,status,btn('取消',()=>closePersonalSTT(true)));
   form.append(section);
   modal.append(title,el('p','裝置語音辨識仍為預設，可能連網。自訂 STT 只在故事內明確選用並同意錄音傳送時使用。網址、模型、語言保存於本機；選填金鑰只留本頁。此處不錄音、不測試連線。'),form);
   modal.addEventListener('cancel',e=>{e.preventDefault();closePersonalSTT(true);});
   personalSTTDialog={modal,trigger,key:key.input,returnTo:navigationOptions.returnTo};document.body.append(modal);modal.showModal();window.BAOBackNavigation?.track(modal,()=>closePersonalSTT(true));endpoint.input.focus();return true;
 }

 // Service preset is separate from the existing per-work voice mappings.
 // Only endpoint/model persist. Key and opt-in authorization are page/session only.
 function savedTTSService(raw){
   const cfg=Core.ttsConfig({...raw,key:'',voice:'validation-only'});
   return {endpoint:cfg.endpoint,model:cfg.model};
 }
 let personalTTSKey=null,personalTTSDialog=null;
 const ttsIdentity=raw=>{try{const cfg=savedTTSService(raw);return JSON.stringify([cfg.endpoint,cfg.model]);}catch(_){return null;}};
 const personalTTSMatches=raw=>Boolean(personalTTSKey&&personalTTSKey.identity===ttsIdentity(raw)&&personalTTSKey.identity===ttsIdentity(readCustom().ttsService));
 const hasPersonalTTS=()=>Boolean(readCustom().ttsService);
 function revokePersonalTTS(){
   personalTTSKey=null;
   if(automatic?.custom?.personalCredential)disableAutomatic();
 }
 function closePersonalTTS(restore = false){
   if(!personalTTSDialog)return;
   const {modal,trigger,key,returnTo}=personalTTSDialog;personalTTSDialog=null;
   key.value='';if(modal.open)modal.close();modal.remove();
   if(trigger?.isConnected&&trigger.closest('#me-view.active'))trigger.focus({preventScroll:true});
   if (restore === true) returnTo?.();
 }
 function openPersonalTTS(trigger, navigationOptions = {}){
   if(active||!document.querySelector('#me-view.active'))return false;
   closePersonalTTS();
   const modal=el('dialog');modal.id='bao-personal-tts';modal.className='yoru-voice-dialog';
   modal.setAttribute('aria-labelledby','bao-personal-tts-title');
   const title=el('h2','我的角色配音服務');title.id='bao-personal-tts-title';
   const form=el('form');form.autocomplete='off';const section=el('section');
   const endpoint=field('TTS 接口網址','input');endpoint.input.type='url';endpoint.input.placeholder='https://服務網址/v1/audio/speech';
   const model=field('TTS 模型 ID','input');model.input.maxLength=200;
   const key=field('TTS API Key（選填）','input');key.input.type='password';key.input.autocomplete='off';key.input.maxLength=4096;
   const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   const saved=readCustom().ttsService;if(saved){endpoint.input.value=saved.endpoint;model.input.value=saved.model;}
   const raw=()=>({endpoint:endpoint.input.value,model:model.input.value,key:key.input.value});
   let allowReuse=true;
   const hint=()=>{key.input.placeholder=allowReuse&&personalTTSMatches(raw())?'留空沿用本頁 TTS 金鑰':'免驗證服務可留空';};
   for(const input of [endpoint.input,model.input])input.addEventListener('input',()=>{allowReuse=false;key.input.value='';hint();});
   hint();
   const saveButton=el('button','保存 TTS 接口設定');saveButton.type='submit';
   form.addEventListener('submit',event=>{
     event.preventDefault();
     try{
       const draft=raw(),candidate=Core.ttsConfig({...draft,voice:'validation-only'}),savedConfig=savedTTSService(draft);
       if(!validPersonalSTTKey(candidate.key))throw Error('請使用自己的 TTS 金鑰。');
       const inherited=allowReuse&&personalTTSMatches(draft)?personalTTSKey.key:'';
       const value=candidate.key||inherited;
       writeCustom('ttsService',savedConfig);revokePersonalTTS();
       personalTTSKey=value?{identity:ttsIdentity(savedConfig),key:value}:null;closePersonalTTS();
     }catch(e){status.textContent=e.message||'無法保存設定。';}
   });
   const clearKey=btn('清除本頁 TTS 金鑰',()=>{revokePersonalTTS();allowReuse=false;key.input.value='';hint();status.textContent='已清除本頁金鑰；網址與模型未變更。';});
   const clear=btn('清除我的 TTS 設定',()=>{try{writeCustom('ttsService',null);revokePersonalTTS();closePersonalTTS();}catch(_){status.textContent='無法清除設定。';}});
   section.append(endpoint.wrap,model.wrap,key.wrap,saveButton,clearKey,clear,status,btn('取消',()=>closePersonalTTS(true)));
   form.append(section);
   modal.append(title,el('p','裝置聲線仍為預設。這裡只保存自訂 TTS 網址、模型及本頁選填金鑰，不設定角色聲線、不生成或測試。故事內須明確選用連線、指定聲線及確認傳送費用；參考音訊仍獨立設定。'),form);
   modal.addEventListener('cancel',e=>{e.preventDefault();closePersonalTTS(true);});
   personalTTSDialog={modal,trigger,key:key.input,returnTo:navigationOptions.returnTo};document.body.append(modal);modal.showModal();window.BAOBackNavigation?.track(modal,()=>closePersonalTTS(true));endpoint.input.focus();return true;
 }
 const refs=()=>window.BAOStoryLibrary?.refs?.()||{};
 const scope=()=>({owner:GameState.current,card:App.activeCharacter,...refs()});
 const same=s=>{const n=scope();return !!s.owner&&s.owner===n.owner&&s.card===n.card&&s.storyId===n.storyId&&s.chapterId===n.chapterId;};
 const read=()=>{try{const data=JSON.parse(localStorage.getItem(STORE)||'{}');return data&&typeof data==='object'&&!Array.isArray(data)?data:{};}catch(_){return {};}};
 const save=(id,p)=>{const data=read();delete data[id];data[id]=Core.profile(p);localStorage.setItem(STORE,JSON.stringify(Object.fromEntries(Object.entries(data).slice(-100))));};
 let active=null;
 let quickInputJob=null,quickInputConsent=null;
 // A session belongs to this open story/chapter. Only successful story turns
 // enter the queue. Repainting history and reopening a save never enqueue it.
 let automatic=null, sequence=null, notice='', notify=null;
 const tell=t=>{notice=t;notify?.(t);syncQuick();};
 const inStory=()=>!document.hidden&&document.getElementById('chat-view')?.classList.contains('active');
 const customStoreId=s=>'tts:'+JSON.stringify(String(s.card.id||s.card.name));
 const sharedSession=()=>automatic?.shared&&same(automatic)&&inStory()?automatic:null;
 const sharedConfigCurrent=s=>!s.shared||JSON.stringify(readCustom()[customStoreId(s)])===s.savedIdentity;
 const storyAuto=()=>Boolean(automatic&&(!automatic.shared||automatic.autoStory));
 function playbackSource(){return sharedSession()?'自訂':'裝置';}
 function releaseRemote(seq){
   seq.controller?.abort();seq.controller=null;
   if(seq.audio){seq.audio.onended=seq.audio.onerror=null;seq.audio.pause();seq.audio.removeAttribute('src');seq.audio.load();seq.audio=null;}
   if(seq.url){URL.revokeObjectURL(seq.url);seq.url=null;}
 }
 function stopSequence(){
   const seq=sequence;
   sequence=null;
   if(!seq)return;
   clearInterval(seq.watch);
   clearTimeout(seq.timeout);releaseRemote(seq);
   if(seq.utterance){
     seq.utterance.onend=seq.utterance.onerror=null;
     window.speechSynthesis?.cancel();
   }
   seq.onPlaybackState?.(false);
 }
 // Recording pauses the playback queue, not the saved shared TTS authorization.
 function pauseForInput(){if(sharedSession())stopSequence();else disableAutomatic();}
 function disableAutomatic(){
   clearTimeout(automatic?.custom?.expiry);clearInterval(automatic?.custom?.watch);
   automatic?.custom?.replay?.clear();
   automatic=null;
   stopSequence();
   tell('');
 }
 function castFor(current){
   const people=new Map();
   const card=current.card;
   const cardId=String(card.id||card.name);
   const add=(id,name,aliases=[])=>{
     if(id&&name)people.set(String(id),{id:String(id),name,aliases:Array.isArray(aliases)?aliases:[]});
   };
   add(cardId,card.name);
   const cast=Array.isArray(card.dialogue?.cast)?card.dialogue.cast:[];
   const npcs=current.owner.npcs||card.initial_state?.npcs||[];
   for(const n of npcs){
     if(!n?.name)continue;
     const duplicate=npcs.some(other=>other!==n&&other?.name===n.name);
     add(n.id||(duplicate?n.npc_id:n.name),n.name,n.aliases);
   }
   for(const p of cast){
     const matches=[...people.values()].filter(n=>n.name===p.name);
     const id=matches.length===1&&cast.filter(n=>n.name===p.name).length===1?matches[0].id:'author:'+p.id;
     add(id,p.name,[...(people.get(id)?.aliases||[]),...(p.aliases||[])]);
   }
   // The title of a cast-based work is not an extra speaker.
   const actors=[...people.values()].filter(p=>p.id!==cardId);
   const duplicateMain=actors.find(p=>p.name===card.name);
   const speakers=[...people.values()].filter(p=>p.id!==cardId||(!duplicateMain&&(!cast.length||cast.some(n=>n.name===card.name))));
   const solo=App.config?.narrativeMode==='immersive'||!card.supported_modes?.world;
   const defaultId=solo&&speakers.length===1?speakers[0].id:null;
   return {people,speakers,defaultId,cardId};
 }
 function replyDialogue(current,message,cast=castFor(current)){
   if(message?.role!=='assistant'||!message.id||(message.greeting&&current.card.opening?.posts?.length))return [];
   const visible=window.BAOChatPresentationCore?.stripStatusAppendix?.(message.content)??message.content;
   return Core.directDialogue(visible,cast.speakers,cast.defaultId,App.config?.persona?.name);
 }
 function playReply(message,manual=false){
   const session=manual?(sharedSession()||scope()):automatic;
   if(!session||!same(session)||!inStory()||message?.role!=='assistant'||!message.id)return;
   const cast=castFor(session),version=Core.storyVoiceSource(message);
   const current=()=>same(session)&&inStory()&&(!manual||!App.__requestPending)&&!document.getElementById('bao-phone-stage')&&(!session.shared||(automatic===session&&sharedConfigCurrent(session)))&&
     (manual?Chat.messages.some(m=>m.id===message.id&&Core.storyVoiceSource(m)===version):automatic===session&&Core.storyVoiceSource(Chat.messages.at(-1))===version);
   playLines(session,replyDialogue(session,message,cast),current,undefined,['story',message.id,version]);
 }
 function playLines(session,lines,current,report,replayIdentity=null,onPlaybackState=null){
   const say=t=>{tell(t);report?.(t);};
   stopSequence();
   if(!current())return;
   const {cardId}=castFor(session);
   if(!lines.length){say('這則回覆沒有可辨識的角色台詞。'+(session.custom?' 自訂配音仍啟用。':''));return;}
   if(!session.custom&&(!window.speechSynthesis||typeof window.SpeechSynthesisUtterance!=='function')){say('此裝置不支援語音播放。');return;}
   const seq={utterance:null,watch:null,timeout:null,controller:null,audio:null,url:null,onPlaybackState};
   sequence=seq;
   onPlaybackState?.(true);
   const synth=window.speechSynthesis;
   const available=synth?.getVoices?.()||[],profiles=read();
   let index=0,skipped=0;
   function remoteFailure(msg){
     if(sequence!==seq||automatic!==session)return;
     const visible=current();disableAutomatic();tell(msg);if(visible)report?.(msg);
   }
   async function remoteLine(text,voice,speakerId){
     const custom=session.custom;
     if(custom.personalCredential&&(custom.personalCredential!==personalTTSKey||!personalTTSMatches(custom.cfg))){remoteFailure('本頁 TTS 金鑰已變更，請重新授權。');return;}
     if(!current()){stopSequence();return;}
     const key=custom.replay&&replayIdentity?JSON.stringify([replayIdentity,speakerId,text,custom.cfg.endpoint,custom.cfg.model,custom.cfg.speed,voice]):null;
     const cached=key?custom.replay.get(key):null;
     if(!cached){
       try{if(!custom.budget.reserve(text)){remoteFailure('已達本次自訂配音上限，需重新授權。');return;}}catch(_){remoteFailure('台詞長度超過配音限制，已停止。');return;}
     }
     const remaining=custom.budget.remaining(),controller=new AbortController();seq.controller=controller;
     if(!cached){say('自訂配音生成中；剩餘 '+remaining.requests+' 次、'+remaining.characters+' 字元。');seq.timeout=setTimeout(()=>remoteFailure('自訂配音連線逾時，已停止；不自動重試。'),60000);}
     try{
       const blob=cached||await Core.synthesize({...custom.cfg,voice},text,{signal:controller.signal});
       if(sequence!==seq||!current())return;
       clearTimeout(seq.timeout);seq.controller=null;
       seq.url=URL.createObjectURL(blob);const audio=new Audio(seq.url);seq.audio=audio;
       audio.onended=()=>{
         if(sequence!==seq||seq.audio!==audio)return;
         if(key&&current()&&automatic===session&&blob.size<=16*1024*1024){
           const cache=custom.replay;
           cache.delete(key);cache.set(key,blob);
           let bytes=[...cache.values()].reduce((sum,value)=>sum+value.size,0);
           while(cache.size>8||bytes>16*1024*1024){const oldest=cache.keys().next().value;bytes-=cache.get(oldest).size;cache.delete(oldest);}
         }
         next();
       };
       audio.onerror=()=>remoteFailure('自訂語音無法解碼，已停止。');
       seq.timeout=setTimeout(()=>remoteFailure('自訂配音播放逾時，已停止。'),180000);
       await audio.play();
       if(sequence===seq&&seq.audio===audio&&current())say((cached?'正在重播本機暫存語音（未新增請求）；':'正在播放自訂角色語音；')+'剩餘 '+remaining.requests+' 次、'+remaining.characters+' 字元。');
     }catch(_){remoteFailure('自訂配音失敗或瀏覽器阻擋播放，已停止；請手動確認服務及播放權限。');}
   }
   function next(){
     if(sequence!==seq)return;
     clearTimeout(seq.timeout);releaseRemote(seq);
     seq.utterance=null;
     if(!current()){stopSequence();return;}
     while(index<lines.length){
       const {speakerId,text}=lines[index++];
       if(session.custom){
         const voice=session.custom.voices.get(speakerId);
         if(!voice){skipped++;continue;}
         void remoteLine(text,voice,speakerId);return;
       }
       const p=Core.profile(profiles[Core.profileKey(cardId,speakerId)]);
       const voice=Core.selectVoice(available,p);
       if(voice?.localService!==true){skipped++;continue;}
       const u=new SpeechSynthesisUtterance(text);
       Object.assign(u,{voice,lang:p.language,rate:p.rate,pitch:p.pitch,volume:p.volume});
       seq.utterance=u;
       u.onend=()=>{if(seq.utterance===u)next();};
       u.onerror=()=>{if(sequence===seq){stopSequence();say('裝置無法播放這則回覆。');}};
       seq.timeout=setTimeout(()=>{if(sequence===seq){stopSequence();say('播放已逾時。');}},180000);
       say('正在播放角色台詞…');
       try{synth.speak(u);}catch(_){stopSequence();say('裝置無法播放這則回覆。');}
       return;
     }
     stopSequence();
     if(session.custom){
       const left=session.custom.budget.remaining();
       if(!left.requests||!left.characters){disableAutomatic();say('已達本次自訂配音上限，需重新授權。');}
       else say((skipped?'未設定聲線的角色已略過。':'播放完成。')+' 自訂配音仍啟用；剩餘 '+left.requests+' 次、'+left.characters+' 字元。');
     }else say(skipped?'部分台詞缺少可用的本地聲線。可調整角色聲線，或手動使用遠端聲線。':'播放完成。');
   }
   seq.watch=setInterval(()=>{if(!current())stopSequence();},250);
   next();
   return ()=>{if(sequence===seq)stopSequence();};
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelQuickInput();quickInputConsent=null;disableAutomatic();}});
 window.addEventListener('pagehide',()=>{cancelQuickInput();quickInputConsent=null;disableAutomatic();});
 App.wrapShowView('story-voice:leave',function(next,name,...args){
   if(name!=='chat'){cancelQuickInput();quickInputConsent=null;disableAutomatic();}
   return next(name,...args);
 });
 App.wrapSendMessage('story-voice:read-dialogue',async function(next,...args){
   cancelQuickInput();
   const session=automatic;
   if(sequence)stopSequence();
   const turn=await next(...args);
   if(inStory())mountQuick();
   if(session&&session===automatic&&(!session.shared||session.autoStory)&&turn?.complete&&turn.isCurrent?.()&&same(session)){
     const latest=Chat.messages.at(-1);
     if(latest?.id===turn.assistantId)playReply(latest);
   }
   return turn;
 });
 function open(settings={}){
   const phone=settings.phoneVoice,quick=settings.quickVoice,settingsContext=settings.settingsContext;
   const inline=!!phone?.inlineHost;
   if(inline&&(!phone.inlineHost.isConnected||!phone.active()))return;
   if(active||!GameState.current||!App.activeCharacter)return;
   cancelQuickInput();
   const current=scope(),sourceInput=document.getElementById('user-input');
   if(!sourceInput)return;
   const synth=window.speechSynthesis,Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
   const modal=el(inline?'section':'dialog');modal.className=inline?'yoru-voice-dialog yoru-voice-inline':'yoru-voice-dialog';modal.setAttribute('aria-label',phone?'語音訊息':'角色語音與語音輸入');
   if(inline)modal.setAttribute('role','region');
   else if(typeof modal.showModal!=='function')return;
   const focus=document.activeElement;
   const title=el('h2',phone?'語音訊息':quick==='input'?'語音輸入':quick==='settings'?'角色語音設定':quick==='custom'?'自訂角色配音':'角色語音與語音輸入');
   const note=el('p',phone
     ? '傳給 '+phone.target.name+(phone.target.group?'（'+phone.target.audience+'）':'')+'。'
     : '選配工具。語音輸入只填入文字，不會送出；可開啟角色台詞自動配音。語音與故事原文互不改寫。');
   const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   const setStatus=t=>{status.textContent=t;};
   let recognition=null,recognitionTimer=null,utterance=null,playTimer=null,closed=false,externalJob=null,ttsJob=null,localJob=null,localURL=null,localEpoch=0;
   const inlineAnchor=inline?JSON.stringify([Chat.messages.length,Core.storyVoiceSource(Chat.messages.at(-1))]):null;
   const valid=()=>!closed&&modal.isConnected&&same(current)&&(!phone||phone.active())&&(!settingsContext||settingsContext.active())&&document.getElementById('user-input')===sourceInput&&(!inline||(!document.hidden&&inlineAnchor===JSON.stringify([Chat.messages.length,Core.storyVoiceSource(Chat.messages.at(-1))])));
   const cancelSpeech=()=>{if(utterance){utterance.onend=utterance.onerror=null;synth?.cancel();utterance=null;}clearTimeout(playTimer);cancelTTS();};
   const cancelRecognition=()=>{if(recognition){const rec=recognition;recognition=null;rec.onresult=rec.onerror=rec.onend=null;try{rec.abort();}catch(_){}}clearTimeout(recognitionTimer);cancelExternal();};
   const cleanup=()=>{if(closed)return;closed=true;notify=null;window.removeEventListener('pagehide',close);document.removeEventListener('visibilitychange',onVisibility);cancelSpeech();cancelRecognition();clearReference();clearLocal();clearInterval(watch);synth?.removeEventListener?.('voiceschanged',refreshVoices);modal.remove();active=null;if(inline)phone.onInlineClose?.();if(focus?.isConnected)focus.focus({preventScroll:inline});};
   const close=()=>{if(closed)return;if(!inline)modal.close();cleanup();};
   const onVisibility=()=>{if(document.hidden)close();};
   const inputSection=el('section');inputSection.append(el('h3','玩家語音轉文字（STT）'));
   const inputLang=field('輸入語言');options(inputLang.input,languageOptions);
   const disclosure=el('p','裝置／瀏覽器語音辨識可能將錄音送往其雲端服務，不一定離線；夜灣不保存錄音、不將音訊傳給 RP 模型。');
   const consent=field('我同意使用瀏覽器語音辨識服務','input');consent.input.type='checkbox';
   const draft=field('辨識文字預覽（可修改）','textarea');draft.input.rows=4;draft.input.maxLength=12000;
   let startingText=sourceInput.value;
   const provider=field('語音辨識來源');options(provider.input,[['device','裝置語音辨識（預設）'],['custom','自訂 STT 接口（進階）']]);
   const advanced=el('div');advanced.hidden=true;
   const endpoint=field('STT 接口網址','input');endpoint.input.type='url';endpoint.input.placeholder='https://服務網址/v1/audio/transcriptions';
   const model=field('STT 模型 ID','input');model.input.maxLength=200;
   const apiKey=field('STT API Key（選填）','input');apiKey.input.type='password';apiKey.input.autocomplete='off';apiKey.input.maxLength=4096;
   const customConsent=field('我同意將本次錄音傳至上述接口，可能由該服務收費','input');customConsent.input.type='checkbox';
   const usePersonalSTT=field('使用本頁 STT 金鑰','input');usePersonalSTT.input.type='checkbox';
   const sttRaw=()=>({endpoint:endpoint.input.value,model:model.input.value,key:apiKey.input.value,language:inputLang.input.value});
   let borrowedSTT=null,initialSTTChoice=true;
   const resetBorrow=()=>{borrowedSTT=null;usePersonalSTT.input.checked=false;};
   const syncBorrow=()=>{usePersonalSTT.wrap.hidden=!personalSTTMatches(sttRaw());if(usePersonalSTT.wrap.hidden)resetBorrow();};
   usePersonalSTT.input.addEventListener('change',()=>{
     customConsent.input.checked=false;
     if(usePersonalSTT.input.checked&&personalSTTMatches(sttRaw())){borrowedSTT=personalSTTKey;apiKey.input.value='';}
     else resetBorrow();
   });
   const supported=()=>Boolean(navigator.mediaDevices?.getUserMedia&&typeof window.MediaRecorder==='function');
   const selected=()=>provider.input.value==='custom';
   function cancelExternal(){
     const job=externalJob;externalJob=null;if(!job)return;
     clearTimeout(job.timer);job.controller.abort();
     if(job.rec){job.rec.ondataavailable=job.rec.onstop=job.rec.onerror=null;try{if(job.rec.state!=='inactive')job.rec.stop();}catch(_){}}
     job.stream?.getTracks().forEach(t=>t.stop());job.chunks.length=0;
   }
   function syncControls(){
     const busy=Boolean(externalJob);start.disabled=selected()?!supported()||busy:!Recognition||Boolean(recognition);
     provider.input.disabled=busy||Boolean(recognition);for(const n of [endpoint.input,model.input,apiKey.input,inputLang.input,customConsent.input,usePersonalSTT.input])n.disabled=busy;
     stop.disabled=selected()?externalJob?.phase!=='recording':!recognition;
     abortButton.hidden=!busy&&!recognition;
   }
   async function startExternal(){
     if(!supported()){setStatus('裝置不支援錄音，可使用鍵盤輸入。');return;}
     if(!customConsent.input.checked){setStatus('請先確認錄音傳送及可能費用。');return;}
     const raw=sttRaw();
     if(usePersonalSTT.input.checked){
       if(borrowedSTT!==personalSTTKey||!personalSTTMatches(raw)||raw.key){resetBorrow();syncBorrow();customConsent.input.checked=false;setStatus('本頁 STT 金鑰已變更，請重新確認。');return;}
       raw.key=borrowedSTT.key;
     }
     try{Core.sttConfig(raw);if(!validPersonalSTTKey(raw.key.trim()))throw Error('請使用自己的 STT 金鑰。');}catch(e){setStatus(e.message);return;}
     pauseForInput();cancelSpeech();cancelRecognition();clearLocal();
     const capturedDraft=sourceInput.value;customConsent.input.checked=false;
     const job={controller:new AbortController(),chunks:[],bytes:0,phase:'permission',stream:null,rec:null,timer:null,borrowed:usePersonalSTT.input.checked?borrowedSTT:null};externalJob=job;syncControls();
     const live=()=>externalJob===job&&valid()&&inStory()&&!App.__requestPending;
     const fail=msg=>{if(externalJob===job){cancelExternal();syncControls();if(valid())setStatus(msg);}};
     job.timer=setTimeout(()=>fail('錄音已逾時，未自動傳送。'),60000);
     setStatus('等待麥克風權限…');
     try{
       const stream=await navigator.mediaDevices.getUserMedia({audio:true});
       if(!live()){stream.getTracks().forEach(t=>t.stop());return;}
       job.stream=stream;const types=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'];
       const mime=types.find(t=>MediaRecorder.isTypeSupported?.(t));
       const rec=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);job.rec=rec;
       rec.ondataavailable=e=>{if(!live()||!e.data?.size)return;job.bytes+=e.data.size;if(job.bytes>Core.STT_MAX_BYTES){fail('錄音超過 8 MiB，未傳送。');return;}job.chunks.push(e.data);};
       rec.onerror=()=>fail('錄音失敗，未傳送。');
       rec.onstop=async()=>{
         if(!live())return;
         if(job.phase!=='sending'){fail('錄音意外停止，未傳送。');return;}
         stream.getTracks().forEach(t=>t.stop());clearTimeout(job.timer);
         const blob=new Blob(job.chunks,{type:rec.mimeType||job.chunks[0]?.type});job.chunks.length=0;
         job.timer=setTimeout(()=>fail('STT 連線逾時，請手動重試或打字。'),60000);
         setStatus('正在使用指定 STT 接口辨識…');
         if(job.borrowed&&(job.borrowed!==personalSTTKey||!personalSTTMatches(raw))){fail('本頁 STT 金鑰已變更，未傳送錄音。');return;}
         try{const result=await Core.transcribe(raw,blob,{signal:job.controller.signal});if(live()){startingText=capturedDraft;draft.input.value=result;cancelExternal();syncControls();setStatus('辨識完成，請確認文字後填入。');}else if(externalJob===job){fail('故事狀態已變更，已捨棄辨識結果。');}}
         catch(_){fail('STT 辨識失敗，請檢查服務網址、CORS、音訊格式或額度；可繼續打字。');}
       };
       job.phase='recording';rec.start(250);syncControls();setStatus('錄音中；按停止辨識才傳送至指定接口。');
     }catch(_){fail('無法啟動錄音，請確認麥克風權限或使用鍵盤輸入。');}
   }
   const savedInput=readCustom().stt;
   if(savedInput){endpoint.input.value=savedInput.endpoint;model.input.value=savedInput.model;inputLang.input.value=savedInput.language;}
   syncBorrow();
   const saveSTT=btn('保存 STT 接口設定',()=>{
     if(!valid()||externalJob||recognition)return;
     try{const next=Core.savedSTT(sttRaw());writeCustom('stt',next);if(personalSTTKey&&!personalSTTMatches(next))personalSTTKey=null;resetBorrow();syncBorrow();customConsent.input.checked=false;setStatus('已保存 STT 網址、模型與語言；不保存金鑰或授權。');}catch(e){setStatus(e.message||'無法保存設定。');}
   });
   const forgetSTT=btn('清除已保存 STT 設定',()=>{
     if(!valid()||externalJob||recognition)return;
     try{writeCustom('stt',null);personalSTTKey=null;endpoint.input.value=model.input.value=apiKey.input.value='';resetBorrow();syncBorrow();customConsent.input.checked=false;setStatus('已清除 STT 設定。');}catch(_){setStatus('無法清除設定。');}
   });
   for(const input of [endpoint.input,model.input])input.addEventListener('input',()=>{apiKey.input.value='';resetBorrow();syncBorrow();customConsent.input.checked=false;});
   apiKey.input.addEventListener('input',resetBorrow);
   advanced.append(el('p','只支援相容 /audio/transcriptions 的服務。玩家自行申請或架設、確認格式與費用；需 HTTPS（本機可用 loopback HTTP）、CORS 與瀏覽器權限。可保存網址與模型；金鑰和傳送授權不保存。'),endpoint.wrap,model.wrap,apiKey.wrap,usePersonalSTT.wrap,saveSTT,forgetSTT,customConsent.wrap);
   const start=btn('開始語音辨識',()=>{
     if(!valid()||App.__requestPending||externalJob||recognition||localJob)return;
     if(selected()){void startExternal();return;}
     if(!Recognition){setStatus('此瀏覽器不支援語音辨識，可使用裝置鍵盤的語音輸入。');return;}
     if(!consent.input.checked){setStatus('請先確認瀏覽器語音辨識的資料傳送說明。');return;}
     pauseForInput();cancelSpeech();cancelRecognition();clearLocal();
     startingText=sourceInput.value;consent.input.checked=false;
     const rec=makeRecognition(Recognition,inputLang.input.value);recognition=rec;
     rec.onresult=e=>{if(recognition===rec&&valid())draft.input.value=Core.finalTranscript(e.results);};
     rec.onerror=()=>{if(recognition===rec&&valid())setStatus('語音辨識未完成，請檢查麥克風權限、網路或語言支援。');};
     rec.onend=()=>{if(recognition!==rec)return;recognition=null;clearTimeout(recognitionTimer);syncControls();if(valid()&&draft.input.value)setStatus('辨識完成，請確認文字後填入。');};
     try{rec.start();syncControls();setStatus('正在辨識語音…');recognitionTimer=setTimeout(()=>{cancelRecognition();syncControls();setStatus('辨識已逾時，請確認現有文字。');},60000);}
     catch(_){cancelRecognition();syncControls();setStatus('無法啟動語音辨識。');}
   });
   const stop=btn('停止辨識',()=>{
     if(externalJob?.phase==='recording'){
       if(!valid()||!inStory()||App.__requestPending){cancelExternal();syncControls();setStatus('故事狀態已變更，未傳送錄音。');return;}
       const job=externalJob;job.phase='sending';syncControls();
       try{job.rec.stop();}catch(_){cancelExternal();syncControls();setStatus('錄音停止失敗，未傳送。');}
       return;
     }
     if(recognition)try{recognition.stop();}catch(_){cancelRecognition();syncControls();}
   });
   const abortButton=btn('取消本次錄音／辨識',()=>{cancelRecognition();syncControls();setStatus('已取消。');});
   provider.input.addEventListener('change',()=>{
     cancelRecognition();resetBorrow();syncBorrow();
     // Selecting the existing custom source is enough to reuse its exact page key.
     // The recording/data-transfer consent is still required for every attempt.
     if(selected()&&initialSTTChoice){
       initialSTTChoice=false;
       if(!apiKey.input.value.trim()&&personalSTTMatches(sttRaw())){
         borrowedSTT=personalSTTKey;usePersonalSTT.input.checked=true;
       }
     }
     consent.input.checked=false;customConsent.input.checked=false;advanced.hidden=!selected();disclosure.hidden=consent.wrap.hidden=selected();syncControls();
   });
   for(const n of [endpoint.input,model.input,apiKey.input,inputLang.input])n.addEventListener('input',()=>{customConsent.input.checked=false;});
   syncControls();
   const apply=btn('將文字填入故事輸入框',()=>{
     if(!valid()||App.__requestPending)return;
     if(recognition||externalJob){setStatus('請先停止辨識。');return;}
     if(!draft.input.value.trim()){setStatus('沒有可填入的文字。');return;}
     if(sourceInput.value!==startingText){setStatus('原輸入框已變更，請複製辨識文字並手動合併，避免覆蓋。');return;}
     if(window.BAOStoryImages?.hasDraft?.()){setStatus('故事有待送圖片，請先處理附件，避免改變照片收件範圍。');return;}
     try{sourceInput.value=Core.mergeDraft(startingText,draft.input.value,sourceInput.maxLength>0?sourceInput.maxLength:12000);sourceInput.dispatchEvent(new Event('input',{bubbles:true}));close();sourceInput.focus();}catch(e){setStatus(e.message);}
   });
   inputSection.append(provider.wrap,inputLang.wrap,disclosure,consent.wrap,advanced,start,stop,abortButton,draft.wrap,apply);
   if(!Recognition)inputSection.append(el('small','不支援此 API 時，仍可使用系統鍵盤語音輸入。'));
   const output=el('section');output.append(el('h3','角色台詞配音（TTS）'));
   if(automatic&&!same(automatic))disableAutomatic();
   const auto=field('自動朗讀角色台詞','input');auto.input.type='checkbox';
   auto.input.checked=automatic?.shared?storyAuto():Boolean(automatic&&!automatic.custom);
   auto.input.disabled=!sharedSession()&&(!synth||typeof window.SpeechSynthesisUtterance!=='function');
   const autoStatus=el('p',notice);autoStatus.setAttribute('aria-live','polite');
   notify=t=>{autoStatus.textContent=t;auto.input.checked=automatic?.shared?storyAuto():Boolean(automatic&&!automatic.custom);if(quick==='settings'){auto.input.disabled=!sharedSession()&&(!synth||typeof window.SpeechSynthesisUtterance!=='function');const source=modal.querySelector('[data-voice-source]');if(source)source.textContent='目前播放來源：'+playbackSource();}};
   auto.input.addEventListener('change',()=>{
     if(!valid()||localJob){disableAutomatic();return;}
     const shared=sharedSession();if(shared){shared.autoStory=auto.input.checked;if(!shared.autoStory)stopSequence();tell(shared.autoStory?'已開啟故事自動配音；只讀後續成功回覆。':'已關閉故事自動配音；共用自訂聲線仍可手動播放。');return;}
     if(!auto.input.checked){disableAutomatic();return;}
     cancelRecognition();syncControls();cancelSpeech();clearLocal();
     disableAutomatic();automatic=current;
     tell('已開啟本章節角色配音。');
     playReply(Chat.messages.at(-1));
   });
   output.append(auto.wrap,el('small','開啟後，以已保存的本地聲線朗讀目前及後續回覆中的角色台詞。關閉工具後繼續播放。'),autoStatus,btn('停止所有自動配音',()=>{disableAutomatic();setStatus('已關閉自動配音。');}));
   const speaker=field('配音角色'),{people}=castFor(current);
   options(speaker.input,[['','選擇角色'],...[...people.values()].slice(0,100).map(p=>[p.id,p.name])]);
   const lang=field('配音語言');options(lang.input,languageOptions);
   const voice=field('裝置聲線');
   const sliders=[['rate','語速',.5,1.5,1],['pitch','音高',.5,1.5,1],['volume','音量',0,1,1]].map(([name,label,min,max,value])=>{
     const x=field(label,'input');x.input.type='range';x.input.min=min;x.input.max=max;x.input.step=.05;x.input.value=value;const val=el('output',String(value));x.wrap.append(val);x.input.addEventListener('input',()=>{val.value=x.input.value;});return {name,...x,val};
   });
   const key=()=>Core.profileKey(current.card.id||current.card.name,speaker.input.value);
   let selectedURI='';
   function refreshVoices(){
     const list=Core.voicesFor(synth?.getVoices?.()||[],lang.input.value);
     options(voice.input,[['','自動（僅裝置本地聲線）'],...list.map(v=>[v.voiceURI,v.name+' · '+v.lang+(v.localService===true?'（本地）':'（可能連網）')])]);
     if(selectedURI&&!list.some(v=>v.voiceURI===selectedURI)){const missing=el('option','原聲線目前不可用，請重新選擇');missing.value=selectedURI;voice.input.append(missing);}
     voice.input.value=selectedURI;
   }
   const profile=()=>Core.profile({language:lang.input.value,voiceURI:selectedURI,...Object.fromEntries(sliders.map(s=>[s.name,Number(s.input.value)]))});
   const showProfile=p=>{cancelSpeech();lang.input.value=p.language;selectedURI=p.voiceURI;for(const s of sliders){s.input.value=p[s.name];s.val.value=s.input.value;}refreshVoices();};
   const load=()=>showProfile(Core.profile(read()[key()]));
   speaker.input.addEventListener('change',load);lang.input.addEventListener('change',()=>{cancelSpeech();selectedURI='';refreshVoices();});
   voice.input.addEventListener('change',()=>{cancelSpeech();selectedURI=voice.input.value;});
   const remember=btn('保存角色聲線設定',()=>{if(!valid()||!speaker.input.value){setStatus('請先選擇角色。');return;}try{save(key(),profile());setStatus('已保存本機聲線設定。');}catch(_){setStatus('本機聲線設定無法保存。');}});
   const messages=Chat.messages.filter(m=>m.role==='assistant'&&m.id).slice(-20).reverse();
   const source=field('選擇故事回覆');options(source.input,[['','手動輸入台詞'],...messages.map((m,i)=>[String(i),'回覆 '+(messages.length-i)+' · '+String(m.content||'').replace(/\s+/g,' ').slice(0,36)])]);
   const quotes=field('可能的台詞（須手動確認）');
   const text=field('實際配音台詞（可編輯／貼上翻譯）','textarea');text.input.maxLength=Core.MAX_TEXT;text.input.rows=4;
   let suggestions=[];
   const refreshQuotes=()=>{const m=source.input.value===''?null:messages[Number(source.input.value)];suggestions=Core.candidates(m?.content);options(quotes.input,[['','選擇台詞，不自動朗讀'],...suggestions.map((t,i)=>[String(i),t])]);};
   source.input.addEventListener('change',()=>{cancelSpeech();text.input.value='';refreshQuotes();});quotes.input.addEventListener('change',()=>{cancelSpeech();if(quotes.input.value!=='')text.input.value=suggestions[Number(quotes.input.value)];});
   const remote=field('我同意此聲線可能將台詞傳給裝置／瀏覽器語音服務','input');remote.input.type='checkbox';
   for(const n of [speaker.input,lang.input,voice.input,text.input,source.input,quotes.input,...sliders.map(s=>s.input)])n.addEventListener('input',()=>{remote.input.checked=false;cancelSpeech();});
   const pack=el('details');pack.append(el('summary','聲線設定包（匯入／匯出）'),el('p','只包含裝置聲線識別及語言、語速、音高、音量。不是音訊、模型或聲音複製；其他裝置可能沒有同一聲線。匯入先預覽，另按保存才寫入選定角色。'));
   const packFile=field('選擇聲線設定包 JSON','input');packFile.input.type='file';packFile.input.accept='.json,application/json';
   let importEpoch=0;
   for(const n of [speaker.input,lang.input,voice.input,...sliders.map(s=>s.input)])n.addEventListener('input',()=>{importEpoch++;});
   packFile.input.addEventListener('change',async()=>{
     const file=packFile.input.files?.[0];packFile.input.value='';
     const epoch=++importEpoch,selected=speaker.input.value;
     if(!file||!valid())return;
     if(!selected){setStatus('請先選擇要套用聲線的角色。');return;}
     if(file.size>Core.PACK_LIMIT){setStatus('聲線設定包超過大小限制。');return;}
     try{
       const p=Core.importPack(await file.text());
       if(!valid()||epoch!==importEpoch||selected!==speaker.input.value)return;
       remote.input.checked=false;showProfile(p);
       setStatus('已預覽匯入聲線，尚未保存。請確認語言及聲線後另按保存角色聲線設定。');
     }catch(e){if(valid()&&epoch===importEpoch)setStatus(e.message||'無法讀取聲線設定包。');}
   });
   const exportVoice=btn('匯出目前聲線設定包',()=>{
     if(!valid()||!speaker.input.value){setStatus('請先選擇角色。');return;}
     const url=URL.createObjectURL(new Blob([Core.exportPack(profile())],{type:'application/json'})),a=el('a');
     a.href=url;a.download='yorubay-voice-profile.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
     setStatus('已準備匯出目前聲線設定，不含角色資料、台詞、API Key 或音訊。');
   });
   pack.append(packFile.wrap,exportVoice);
   const ttsProvider=field('配音來源');options(ttsProvider.input,[['device','裝置聲線（預設）'],['custom','自訂 TTS 接口（進階）']]);
   const ttsAdvanced=el('div');ttsAdvanced.hidden=true;
   const ttsEndpoint=field('TTS 接口網址','input');ttsEndpoint.input.type='url';ttsEndpoint.input.placeholder='https://服務網址/v1/audio/speech';
   const ttsModel=field('TTS 模型 ID','input');ttsModel.input.maxLength=200;
   const ttsVoice=field('TTS 聲線 ID','input');ttsVoice.input.maxLength=200;
   const ttsKey=field('TTS API Key（選填）','input');ttsKey.input.type='password';ttsKey.input.autocomplete='off';ttsKey.input.maxLength=4096;
   const ttsConsent=field('我同意將本次確認的台詞傳至指定 TTS 接口，可能收費','input');ttsConsent.input.type='checkbox';
   const autoConsent=field('我同意本章節後續角色台詞自動傳至指定 TTS 接口，可能收費','input');autoConsent.input.type='checkbox';
   const refPanel=el('details');refPanel.append(el('summary','參考音訊配音（進階／Qwen3-TTS Base）'));
   const refMode=field('使用有權使用的參考音訊生成聲線','input');refMode.input.type='checkbox';
   const refFile=field('選擇參考音訊','input');refFile.input.type='file';refFile.input.accept='audio/wav,audio/x-wav,audio/mpeg,.wav,.mp3';
   const refText=field('參考音訊實際逐字稿','textarea');refText.input.maxLength=2000;refText.input.rows=3;
   const refLang=field('參考配音輸出語言');options(refLang.input,[['auto','自動辨識'],...languageOptions]);
   const refRights=field('我有權使用這段聲音生成語音，不用於冒充他人','input');refRights.input.type='checkbox';
   const refConsent=field('我同意將本次參考音訊、逐字稿與台詞傳至指定 TTS 接口，可能收費','input');refConsent.input.type='checkbox';
   const refAudio=el('audio');refAudio.controls=true;refAudio.preload='metadata';refAudio.hidden=true;refAudio.setAttribute('aria-label','參考音訊預覽');
   const refStatus=el('p');refStatus.setAttribute('aria-live','polite');
   let refBlob=null,refDuration=null,refURL=null,refEpoch=0,refTimer=null;
   function clearReference(){
     refEpoch++;clearTimeout(refTimer);refTimer=null;refBlob=null;refDuration=null;
     refRights.input.checked=refConsent.input.checked=false;refFile.input.value='';
     refAudio.onloadedmetadata=refAudio.onerror=null;refAudio.pause();refAudio.removeAttribute('src');refAudio.load();refAudio.hidden=true;
     if(refURL)URL.revokeObjectURL(refURL);refURL=null;refStatus.textContent='';
   }
   refFile.input.addEventListener('change',async()=>{
     const file=refFile.input.files?.[0];clearReference();cancelTTS();
     if(!file||!valid()||!referenceMode()||!speaker.input.value)return;
     const epoch=refEpoch,actor=speaker.input.value;
     try{
       const blob=await Core.referenceAudio(file);
       if(!valid()||!referenceMode()||epoch!==refEpoch||speaker.input.value!==actor)return;
       refURL=URL.createObjectURL(blob);
       const fail=()=>{if(epoch===refEpoch){clearReference();refStatus.textContent='無法確認參考音訊格式或長度（最多 30 秒）。';}};
       refAudio.onloadedmetadata=()=>{
         if(epoch!==refEpoch||!valid())return;
         const duration=refAudio.duration;
         if(!Number.isFinite(duration)||duration<=0||duration>Core.REFERENCE_MAX_SECONDS){fail();return;}
         clearTimeout(refTimer);refTimer=null;refBlob=blob;refDuration=duration;refAudio.hidden=false;
         refStatus.textContent='參考音訊已就緒，尚未傳送。請核對逐字稿及聲音使用權。';
       };
       refAudio.onerror=fail;refTimer=setTimeout(fail,10000);refAudio.src=refURL;refAudio.load();
     }catch(e){if(valid()&&epoch===refEpoch)refStatus.textContent=e.message;}
   });
   const refClear=btn('移除參考音訊',()=>{clearReference();refText.input.value='';cancelTTS();});
   refPanel.append(el('p','僅支援自行架設或取得的 vLLM-Omni Qwen3-TTS Base 相容服務。模型 ID 選 Base（不是 CustomVoice）。WAV／MP3，最多 4 MiB、30 秒。音訊只暫存此工具，不進入聲線設定包、故事備份或自動配音。每次生成須確認傳送；服務可能保留資料。'),refMode.wrap,refFile.wrap,refAudio,refText.wrap,refLang.wrap,refRights.wrap,refConsent.wrap,refClear,refStatus);

   const audio=el('audio');audio.controls=true;audio.preload='none';audio.hidden=true;audio.setAttribute('aria-label','生成的角色語音');
   let audioURL=null,generated=null;
   function cancelTTS(){
     const job=ttsJob;ttsJob=null;if(job){clearTimeout(job.timer);job.controller.abort();}
     if(audioURL){audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(audioURL);audioURL=null;}
     audio.hidden=true;generated=null;saveGenerated.hidden=true;saveGenerated.disabled=true;
   }
   const customTTS=()=>ttsProvider.input.value==='custom';
   const hostedTTS=()=>ttsProvider.input.value==='lantern';
   const hostedPanel=el('div');hostedPanel.hidden=true;
   const hostedModel=field('語音模型'),hostedVoice=field('角色聲線');
   const hostedConsent=field('我同意將確認的台詞送至夜灣及 OpenRouter 取得語音，實際費用由燈火支付','input');
   hostedConsent.input.type='checkbox';
   const hostedHint=el('p','生成前確認最高費用；播放已生成的語音不會再次扣除燈火。');
   const hostedAdvanced=el('details');
   hostedAdvanced.append(el('summary','調整語音模型與聲線'),hostedModel.wrap,hostedVoice.wrap);
   hostedPanel.append(el('p','夜灣會為角色選擇可用聲線，也可以自行調整。'),hostedConsent.wrap,hostedHint,hostedAdvanced);
   let hostedModels=[],ttsSourceTouched=false;
   const hostedSelection=()=>hostedModels.find(m=>m.model===hostedModel.input.value);
   const hostedCardId=String(current.card.id||current.card.name);
   function syncHostedVoices(modelId){
     const chosen=hostedRoleSelection(hostedModels,hostedCardId,speaker.input.value,modelId);
     if(chosen)hostedModel.input.value=chosen.model.model;
     options(hostedVoice.input,[['','選擇聲線'],...(hostedSelection()?.voices||[]).map(id=>[id,id])]);
     if(chosen&&speaker.input.value)hostedVoice.input.value=chosen.voice;
   }
   hostedModel.input.addEventListener('change',()=>{hostedConsent.input.checked=false;cancelTTS();syncHostedVoices(hostedModel.input.value);});
   hostedVoice.input.addEventListener('change',()=>{hostedConsent.input.checked=false;cancelTTS();});
   speaker.input.addEventListener('change',()=>{hostedConsent.input.checked=false;cancelTTS();syncHostedVoices();});
   ttsProvider.input.addEventListener('change',()=>{ttsSourceTouched=true;});
   for(const node of [lang.input,voice.input,...sliders.map(s=>s.input)])node.addEventListener('input',()=>{ttsSourceTouched=true;});
   for(const node of [speaker.input,text.input,source.input,quotes.input])node.addEventListener('input',()=>{hostedConsent.input.checked=false;});
   async function refreshHostedSpeech(){
     const pilot=window.BAOCreditsPilot;
     if(!pilot?.refreshMediaAccess||!pilot?.hostedSpeechModels)return;
     await pilot.refreshMediaAccess();
     if(!valid())return;
     hostedModels=hostedCatalog(pilot);
     if(!hostedModels.length)return;
     if(![...ttsProvider.input.options].some(o=>o.value==='lantern')){
       const opt=el('option','夜灣語音 · 會員專屬');opt.value='lantern';ttsProvider.input.append(opt);
     }
     options(hostedModel.input,[['','選擇語音模型'],...hostedModels.map(m=>[m.model,m.model])]);
     if(!speaker.input.value){const id=castFor(current).defaultId;if(id&&people.has(id)){speaker.input.value=id;load();}}
     syncHostedVoices();
     // Keep an explicit BYOK or device selection; selection never sends audio.
     if(!ttsSourceTouched&&quick!=='custom'&&!storedTTS&&!hasPersonalTTS()&&!sharedSession()){
       ttsProvider.input.value='lantern';syncTTS();
     }
   }
   const referenceMode=()=>customTTS()&&refMode.input.checked;
   // Temporary per-character voice selection; credentials and endpoint stay
   // in the dialog and are never serialized into story or profile packs.
   const customId=customStoreId(current);
   const storedTTS=readCustom()[customId];
   const customVoices=new Map((storedTTS?.voices||[]).filter(([id])=>people.has(id)));
   let lastSpeaker=speaker.input.value,customSpeed=storedTTS?.speed??1;
   let restoredIdentity=storedTTS?JSON.stringify([storedTTS.endpoint,storedTTS.model]):null;
   if(storedTTS){ttsEndpoint.input.value=storedTTS.endpoint;ttsModel.input.value=storedTTS.model;}
   let borrowedTTS=null,initialTTSChoice=true;
   const personalRoute=()=>({endpoint:ttsEndpoint.input.value,model:ttsModel.input.value});
   const resetTTSBorrow=()=>{borrowedTTS=null;usePersonalTTS.setAttribute('aria-pressed','false');};
   const applyTTSRoute=()=>{
     if(!valid()||referenceMode()||!customTTS())return;
     const saved=readCustom().ttsService;if(!saved)return;
     if(ttsIdentity(personalRoute())!==ttsIdentity(saved)){
       ttsEndpoint.input.value=saved.endpoint;ttsModel.input.value=saved.model;
       ttsEndpoint.input.dispatchEvent(new Event('input',{bubbles:true}));
       ttsModel.input.dispatchEvent(new Event('input',{bubbles:true}));
       customVoices.clear();ttsVoice.input.value='';restoredIdentity=null;
     }
     ttsKey.input.value='';ttsKey.input.dispatchEvent(new Event('input',{bubbles:true}));
     borrowedTTS=personalTTSMatches(saved)?personalTTSKey:null;
     usePersonalTTS.setAttribute('aria-pressed',String(Boolean(borrowedTTS)));
     setStatus(borrowedTTS?'已選用本頁 TTS 連線，請確認角色聲線與費用。':'已套用 TTS 網址及模型；如需驗證請填入金鑰。');
   };
   const usePersonalTTS=btn('使用我的 TTS 連線',applyTTSRoute);
   usePersonalTTS.hidden=!hasPersonalTTS();usePersonalTTS.setAttribute('aria-pressed','false');
   const defaultTTSRoute=()=>{
     if(!initialTTSChoice||!customTTS()||referenceMode())return;
     initialTTSChoice=false;
     const saved=readCustom().ttsService;
     if(!saved||ttsKey.input.value.trim())return;
     // A story-specific route wins over the personal default. Never change a
     // stored role mapping or silently fall back after a manual route edit.
     if(storedTTS&&ttsIdentity(storedTTS)!==ttsIdentity(saved))return;
     if(ttsEndpoint.input.value||ttsModel.input.value){
       if(ttsIdentity(personalRoute())!==ttsIdentity(saved))return;
     }else{
       ttsEndpoint.input.value=saved.endpoint;ttsModel.input.value=saved.model;
     }
     borrowedTTS=personalTTSMatches(saved)?personalTTSKey:null;
     usePersonalTTS.setAttribute('aria-pressed',String(Boolean(borrowedTTS)));
     if(borrowedTTS)setStatus('已沿用本頁 TTS 連線，請確認角色聲線與費用。');
   };
   function resolveTTSKey(raw,credential=borrowedTTS){
     if(credential){
       if(credential!==personalTTSKey||!personalTTSMatches(raw)||raw.key)throw Error('本頁 TTS 金鑰已變更，請重新選用連線。');
       return credential.key;
     }
     const key=String(raw.key||'').trim();
     if(!validPersonalSTTKey(key))throw Error('請使用自己的 TTS 金鑰。');
     return key;
   }
   for(const input of [ttsEndpoint.input,ttsModel.input,ttsKey.input])input.addEventListener('input',resetTTSBorrow);
   const grant=field('自動配音使用上限');
   options(grant.input,[['standard','一般：20 次／6,000 字／30 分鐘'],['extended','延長：100 次／30,000 字／2 小時'],['long','長時間：300 次／90,000 字／4 小時']]);
   const rateSlider=sliders[0];
   const showCustomSpeed=()=>{rateSlider.input.value=customSpeed;rateSlider.val.value=rateSlider.input.value;};
   rateSlider.input.addEventListener('input',()=>{if(customTTS())customSpeed=Number(rateSlider.input.value);});
   for(const input of [ttsEndpoint.input,ttsModel.input])input.addEventListener('input',()=>{ttsKey.input.value='';});
   for(const n of [ttsEndpoint.input,ttsModel.input])n.addEventListener('input',()=>{
     if(restoredIdentity&&restoredIdentity!==JSON.stringify([ttsEndpoint.input.value,ttsModel.input.value])){
       restoredIdentity=null;customVoices.clear();ttsVoice.input.value='';ttsKey.input.value='';
       setStatus('服務已變更，請重新指定角色聲線與金鑰。');
     }
   });
   const selectedVoices=()=>{
     const values=new Map(customVoices);values.set(speaker.input.value,ttsVoice.input.value);
     return [...values].filter(([id,v])=>id&&people.has(id)&&v.trim());
   };
   const saveTTS=btn('保存自訂 TTS 與角色聲線',()=>{
     if(!valid()||!customTTS())return;
     try{
       const cfg=Core.savedTTS({endpoint:ttsEndpoint.input.value,model:ttsModel.input.value,speed:customSpeed},selectedVoices());
       if(automatic?.shared)disableAutomatic();
       writeCustom(customId,cfg);restoredIdentity=JSON.stringify([cfg.endpoint,cfg.model]);
       setStatus('已保存本機 TTS 設定與角色聲線；不保存金鑰或授權。');
     }catch(e){setStatus(e.message||'無法保存設定。');}
   });
   const forgetTTS=btn('清除已保存 TTS 設定',()=>{
     if(!valid())return;
     try{writeCustom(customId,null);disableAutomatic();cancelSpeech();customVoices.clear();restoredIdentity=null;ttsEndpoint.input.value=ttsModel.input.value=ttsVoice.input.value=ttsKey.input.value='';customSpeed=1;showCustomSpeed();ttsConsent.input.checked=autoConsent.input.checked=false;setStatus('已清除 TTS 設定及自動配音授權。');}catch(_){setStatus('無法清除設定。');}
   });
   speaker.input.addEventListener('change',()=>{
     customVoices.set(lastSpeaker,ttsVoice.input.value);
     lastSpeaker=speaker.input.value;ttsVoice.input.value=customVoices.get(lastSpeaker)||'';if(customTTS())showCustomSpeed();
     ttsConsent.input.checked=false;cancelTTS();
   });
   function syncTTS(){
     ttsAdvanced.hidden=!customTTS();hostedPanel.hidden=!hostedTTS();remote.wrap.hidden=customTTS()||hostedTTS();voice.wrap.hidden=lang.wrap.hidden=customTTS()||hostedTTS();
     ttsVoice.wrap.hidden=referenceMode();saveTTS.disabled=referenceMode();forgetTTS.disabled=referenceMode();
     usePersonalTTS.hidden=referenceMode()||!hasPersonalTTS();
     ttsConsent.wrap.hidden=referenceMode();grant.wrap.hidden=autoConsent.wrap.hidden=startAutoTTS.hidden=referenceMode();
     for(const node of [refFile.wrap,refText.wrap,refLang.wrap,refRights.wrap,refConsent.wrap,refClear])node.hidden=!referenceMode();
     auto.input.disabled=customTTS()||hostedTTS()||!synth||typeof window.SpeechSynthesisUtterance!=='function';
     for(const slider of sliders)slider.wrap.hidden=hostedTTS()||(customTTS()&&slider.name!=='rate');
     remember.hidden=pack.hidden=customTTS()||hostedTTS();
     speak.disabled=!customTTS()&&!hostedTTS()&&(!synth||typeof window.SpeechSynthesisUtterance!=='function');
     speak.textContent=hostedTTS()?'確認費用並生成語音':customTTS()?'生成確認的台詞':'播放確認的台詞';
   }
   refMode.input.addEventListener('change',()=>{resetTTSBorrow();clearReference();refText.input.value='';cancelTTS();disableAutomatic();ttsConsent.input.checked=autoConsent.input.checked=false;syncTTS();});
   for(const node of [refText.input,refLang.input,ttsEndpoint.input,ttsModel.input,ttsKey.input,speaker.input,text.input,source.input,quotes.input,sliders[0].input])node.addEventListener('input',()=>{refConsent.input.checked=false;cancelTTS();});
   for(const node of [ttsEndpoint.input,ttsModel.input,ttsKey.input,speaker.input])node.addEventListener('input',()=>{clearReference();refText.input.value='';});
   refRights.input.addEventListener('change',()=>{refConsent.input.checked=false;cancelTTS();});
   refPanel.addEventListener('toggle',()=>{if(!refPanel.open){clearReference();refText.input.value='';refMode.input.checked=false;cancelTTS();syncTTS();}});
   ttsProvider.input.addEventListener('change',()=>{resetTTSBorrow();clearReference();refText.input.value='';refMode.input.checked=false;cancelSpeech();if(customTTS()||hostedTTS()||automatic?.custom)disableAutomatic();hostedConsent.input.checked=false;remote.input.checked=false;ttsConsent.input.checked=false;autoConsent.input.checked=false;syncTTS();if(customTTS()){defaultTTSRoute();showCustomSpeed();}else if(!hostedTTS())load();});
   for(const n of [ttsEndpoint.input,ttsModel.input,ttsVoice.input,ttsKey.input,speaker.input,lang.input,text.input,source.input,quotes.input,...sliders.map(s=>s.input)])n.addEventListener('input',()=>{ttsConsent.input.checked=false;cancelTTS();});
   for(const n of [ttsEndpoint.input,ttsModel.input,ttsVoice.input,ttsKey.input,speaker.input,sliders[0].input,grant.input])n.addEventListener('input',()=>{autoConsent.input.checked=false;if(automatic?.custom&&quick!=='settings'){disableAutomatic();tell('配音設定已變更，請重新授權。');}});
   function generatedIsCurrent(draft){
     const reply=Chat.messages.find(message=>message.id===draft.messageId);
     return valid()&&inStory()&&!App.__requestPending&&
       Core.storyVoiceSource(reply)===draft.version&&speaker.input.value===draft.actor.id&&
       text.input.value.trim()===draft.line&&replyDialogue(current,reply).some(item=>item.speakerId===draft.actor.id&&item.text===draft.line);
   }
   const saveGenerated=btn('加入故事角色配音',async()=>{
     const draft=generated;
     if(!draft||!generatedIsCurrent(draft))return;
     saveGenerated.disabled=true;
     try{
       await window.BAOStoryVoiceMessages.saveGenerated(draft,()=>generated===draft&&generatedIsCurrent(draft));
       if(generated===draft){cancelTTS();setStatus('角色配音已加入本機故事。');}
     }catch(e){
       if(generated===draft){saveGenerated.disabled=false;setStatus(e.message||'無法保存角色配音。');}
     }
   });
   saveGenerated.hidden=true;saveGenerated.disabled=true;
   audio.addEventListener('loadedmetadata',()=>{
     if(!generated||audio.currentSrc!==audioURL)return;
     const duration=audio.duration;
     if(!Number.isFinite(duration)||duration<=0||duration>Core.AUDIO_DRAFT_MAX_SECONDS)return;
     generated.duration=duration;saveGenerated.hidden=false;saveGenerated.disabled=false;
   });
   audio.addEventListener('error',()=>{if(audioURL){cancelTTS();setStatus('裝置無法解碼此語音，請確認服務回傳格式。');}});
   async function generateHostedTTS(){
     if(ttsJob||!valid()||!inStory()||App.__requestPending||!hostedTTS())return;
     const model=hostedSelection(),voiceId=hostedVoice.input.value,pilot=window.BAOCreditsPilot;
     if(!model||!model.voices.includes(voiceId)||!speaker.input.value){setStatus('請先選擇角色、語音模型與聲線。');return;}
     if(!hostedConsent.input.checked){setStatus('請先確認台詞傳送及燈火費用。');return;}
     let line;try{line=Core.script(text.input.value);}catch(e){setStatus(e.message);return;}
     const reply=source.input.value===''?null:messages[Number(source.input.value)];
     const actor=people.get(speaker.input.value);
     const draft=reply&&actor?{messageId:reply.id,version:Core.storyVoiceSource(reply),actor,line}:null;
     const request={provider:model.provider,model:model.model,voice:voiceId,input:line};
     disableAutomatic();cancelSpeech();clearLocal();hostedConsent.input.checked=false;
     const job={controller:new AbortController(),timer:null};ttsJob=job;
     job.timer=setTimeout(()=>{if(ttsJob===job){cancelTTS();setStatus('已停止等待語音，請先核對燈火紀錄，不要重複生成。');}},80000);
     const currentJob=()=>ttsJob===job&&valid()&&inStory()&&!App.__requestPending&&hostedTTS();
     try{
       setStatus('正在確認本次語音費用…');
       const quote=await pilot.mediaQuote('speech_generation',request,job.controller.signal);
       if(!currentJob()){if(ttsJob===job)cancelTTS();return;}
       if(!pilot.confirmMedia(quote)){cancelTTS();setStatus('已取消，未生成語音。');return;}
       if(!currentJob()){if(ttsJob===job)cancelTTS();return;}
       rememberHostedRole(hostedCardId,actor?.id,model,voiceId);
       setStatus('正在生成角色語音…');
       const result=await pilot.mediaExecute('speech_generation',request,quote,job.controller.signal);
       if(!currentJob()){if(ttsJob===job)cancelTTS();return;}
       const a=result.audio;
       if(a?.mime!=='audio/mpeg'||typeof a.data!=='string'||a.data.length>Math.ceil(Core.TTS_MAX_BYTES/3)*4)throw Error('語音格式不符，請核對燈火紀錄。');
       const raw=atob(a.data);
       if(!raw.length||raw.length>Core.TTS_MAX_BYTES)throw Error('語音大小不符，請核對燈火紀錄。');
       const blob=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'audio/mpeg'});
       clearTimeout(job.timer);ttsJob=null;
       generated=draft&&blob.size<=Core.AUDIO_DRAFT_MAX_BYTES&&generatedIsCurrent(draft)?{...draft,blob}:null;
       audio.preload=generated?'metadata':'none';audioURL=URL.createObjectURL(blob);audio.src=audioURL;audio.hidden=false;
       const fee=result.usage?.charged_microusd;
       setStatus('語音已生成，請按播放器播放。'+(Number.isSafeInteger(fee)?' 已消耗 '+(fee/1000).toLocaleString('zh-TW')+' 點燈火。':''));
     }catch(e){if(ttsJob===job){cancelTTS();setStatus(e?.message||'無法確認語音結果，請先核對燈火紀錄。');}}
   }
   async function generateTTS(){
     if(ttsJob||!valid()||!inStory()||App.__requestPending)return;
     const reference=referenceMode();
     if(reference?(!refConsent.input.checked||!refRights.input.checked||!refBlob||!refDuration):!ttsConsent.input.checked){setStatus(reference?'請先選擇參考音訊、核對逐字稿及使用權，再確認本次傳送。':'請先確認台詞傳送及可能費用。');return;}
     const raw={endpoint:ttsEndpoint.input.value,model:ttsModel.input.value,voice:ttsVoice.input.value,key:ttsKey.input.value,speed:Number(sliders[0].input.value)};
     let line;const sample=reference?{blob:refBlob,duration:refDuration,epoch:refEpoch}:null;
     if(reference)Object.assign(raw,{refText:refText.input.value,language:refLang.input.value});
     try{raw.key=resolveTTSKey(raw,reference?null:borrowedTTS);if(reference)Core.referenceTTSConfig(raw);else Core.ttsConfig(raw);line=Core.script(text.input.value);}catch(e){setStatus(e.message);return;}
     const reply=source.input.value===''?null:messages[Number(source.input.value)];
     const actor=people.get(speaker.input.value);
     const draft=reply&&actor?{messageId:reply.id,version:Core.storyVoiceSource(reply),actor,line}:null;
     disableAutomatic();cancelSpeech();clearLocal();ttsConsent.input.checked=false;refConsent.input.checked=false;refAudio.pause();
     const job={controller:new AbortController(),timer:null};ttsJob=job;
     job.timer=setTimeout(()=>{if(ttsJob===job){cancelTTS();setStatus('TTS 連線逾時，請手動重試。');}},60000);
     setStatus('正在生成指定角色語音…');
     try{
       const blob=reference?await Core.synthesizeReference(raw,line,sample.blob,sample.duration,{signal:job.controller.signal,confirmed:true,rights:true,isCurrent:()=>ttsJob===job&&valid()&&inStory()&&sample.epoch===refEpoch&&referenceMode()&&!App.__requestPending}):await Core.synthesize(raw,line,{signal:job.controller.signal});
       if(ttsJob!==job)return;
       if(!valid()||!inStory()||App.__requestPending){cancelTTS();return;}
       clearTimeout(job.timer);ttsJob=null;
       generated=draft&&blob.size<=Core.AUDIO_DRAFT_MAX_BYTES&&generatedIsCurrent(draft)?{...draft,blob}:null;
       audio.preload=generated?'metadata':'none';
       audioURL=URL.createObjectURL(blob);audio.src=audioURL;audio.hidden=false;
       setStatus('語音已生成，請按播放器播放。');
     }catch(_){if(ttsJob===job){cancelTTS();setStatus('TTS 生成失敗，請檢查接口、CORS、聲線或額度；可手動切回裝置聲線。');}}
   }
   const startAutoTTS=btn('啟用本章節自訂自動配音',()=>{
     if(!valid()||!inStory()||App.__requestPending||recognition||externalJob||localJob||!customTTS()||referenceMode())return;
     if(automatic?.custom){setStatus('自訂自動配音已啟用，請先停止。');return;}
     if(!autoConsent.input.checked){setStatus('請先確認自動傳送台詞及可能費用。');return;}
     const raw={endpoint:ttsEndpoint.input.value,model:ttsModel.input.value,key:ttsKey.input.value,speed:Number(sliders[0].input.value)};
     const voices=new Map(customVoices);voices.set(speaker.input.value,ttsVoice.input.value);
     const selected=new Map();let cfg;
     try{
       raw.key=resolveTTSKey(raw);
       for(const [id,voice] of voices){if(!id||!people.has(id)||!voice.trim())continue;cfg=Core.ttsConfig({...raw,voice});selected.set(id,cfg.voice);}
       if(!cfg||!selected.size)throw Error('請至少為一個角色設定有效聲線 ID。');
     }catch(e){setStatus(e.message);return;}
     disableAutomatic();cancelSpeech();clearLocal();autoConsent.input.checked=false;ttsConsent.input.checked=false;
     const preset=grant.input.value,limits=Core.autoTTSLimits(preset);
     const custom={cfg,voices:selected,budget:Core.autoTTSBudget(preset),expiry:null,watch:null,personalCredential:borrowedTTS};
     const session={...current,custom};automatic=session;
     custom.expiry=setTimeout(()=>{if(automatic===session){disableAutomatic();tell('本次自訂配音授權已到期。');}},limits.durationMs);
     custom.watch=setInterval(()=>{if(automatic===session&&(!same(session)||!inStory()))disableAutomatic();},250);
     tell('本章節自訂自動配音已啟用；只讀後續成功回覆中的角色台詞。');
     setStatus('已授權後續自動配音；尚未送出請求。');
   });
   ttsAdvanced.append(el('p','相容 /audio/speech 的自架或自帶 API。手動生成只傳確認台詞；聲線 ID 與語速由服務處理。設定可明確保存於本機，金鑰及授權僅暫存。'),ttsEndpoint.wrap,ttsModel.wrap,usePersonalTTS,ttsVoice.wrap,ttsKey.wrap,saveTTS,forgetTTS,refPanel,ttsConsent.wrap,el('p','自動配音僅讀後續成功回覆的已映射台詞。自選用量上限，不代表實際費用；本機接口也不保證免費。關閉工具可繼續播放，切換故事／章節、離開、背景化或停止即失效。'),grant.wrap,autoConsent.wrap,startAutoTTS);
   const speak=btn('播放確認的台詞',()=>{
     if(!valid()||recognition||externalJob||localJob)return;
     if(hostedTTS()){void generateHostedTTS();return;}
     if(customTTS()){if(!speaker.input.value){setStatus('請先選擇角色。');return;}void generateTTS();return;}
     if(!synth||typeof window.SpeechSynthesisUtterance!=='function'){setStatus('此瀏覽器不支援語音播放。');return;}
     if(!speaker.input.value){setStatus('請先選擇角色。');return;}
     const p=profile();let script;try{script=Core.script(text.input.value);}catch(e){setStatus(e.message);return;}
     const v=Core.selectVoice(synth.getVoices(),p);
     if(!v){setStatus('此語言沒有可用的本地或指定聲線。請安裝語言包或手動選擇聲線，不會自動改用其他語言。');return;}
     if(v.localService!==true&&!remote.input.checked){setStatus('此聲線可能連網，請先確認資料傳送。');return;}
     remote.input.checked=false;disableAutomatic();cancelSpeech();clearLocal();
     const u=new SpeechSynthesisUtterance(script);utterance=u;u.voice=v;u.lang=p.language;u.rate=p.rate;u.pitch=p.pitch;u.volume=p.volume;
     u.onend=()=>{if(utterance===u){utterance=null;clearTimeout(playTimer);setStatus('播放完成。');}};
     u.onerror=()=>{if(utterance===u){utterance=null;clearTimeout(playTimer);setStatus('語音播放失敗，請確認裝置聲線。');}};
     try{synth.speak(u);setStatus('正在播放角色台詞…');playTimer=setTimeout(()=>{cancelSpeech();setStatus('播放已逾時。');},180000);}catch(_){cancelSpeech();setStatus('無法播放語音。');}
   });
   output.append(ttsProvider.wrap,speaker.wrap,lang.wrap,voice.wrap,...sliders.map(s=>s.wrap),remember,pack,source.wrap,quotes.wrap,text.wrap,el('small','手動配音可選句、編輯或貼上翻譯。'),remote.wrap,ttsAdvanced,hostedPanel,audio,saveGenerated,speak,btn('停止播放',()=>{if(automatic?.custom)disableAutomatic();else stopSequence();cancelSpeech();setStatus('已停止播放。');}));
   syncTTS();
   load();refreshQuotes();synth?.addEventListener?.('voiceschanged',refreshVoices);
   const localSection=el('details');localSection.append(el('summary',phone?'錄音與音檔':'玩家錄音／音檔預覽（本機）'),el('p',phone?'錄音或選擇音檔，最多 60 秒、8 MiB。「儲存到對話」只留在此裝置，不會觸發回覆。要讓角色聽見，請展開「傳送語音給角色」。':'錄音與語音轉文字分開。可明確保存至本章節音訊庫，未保存的音檔關閉工具即捨棄。可將預覽音檔加入本機故事對話。只留在此裝置，模型不會收到音訊，也不會觸發回覆。最多 60 秒、8 MiB。'));
   const localFile=field('選擇本機音檔','input');localFile.input.type='file';localFile.input.accept='audio/wav,audio/x-wav,audio/mpeg,audio/mp4,audio/ogg,audio/webm,.wav,.mp3,.m4a,.ogg,.webm';
   const localAudio=el('audio');localAudio.controls=true;localAudio.preload='metadata';localAudio.hidden=true;localAudio.setAttribute('aria-label','本機音檔預覽');
   const localInfo=el('p');localInfo.setAttribute('aria-live','polite');
   let localReady=false,localDuration=null,localExtension='',metadataTimer=null,localBlob=null,localSaving=false,collectionEpoch=0,nativeJob=null;
   let holdPointer=null,holdY=0;
   let nativeRoute=null;
   try{nativeRoute=Core.nativeAudioRoute(App.config?.api);}catch(_){}
   const routeStillCurrent=()=>{
     try{const next=Core.nativeAudioRoute(App.config?.api);return !!nativeRoute&&next.endpoint===nativeRoute.endpoint&&next.provider===nativeRoute.provider&&next.model===nativeRoute.model&&next.key===nativeRoute.key;}catch(_){return false;}
   };
   function releaseRecording(){
     const job=localJob;localJob=null;if(!job)return;
     clearTimeout(job.timer);
     if(job.rec){job.rec.ondataavailable=job.rec.onstop=job.rec.onerror=null;try{if(job.rec.state!=='inactive')job.rec.stop();}catch(_){}}
     job.stream?.getTracks().forEach(t=>t.stop());job.chunks.length=0;
   }
   function clearLocal(){
     localEpoch++;holdPointer=null;cancelNative();nativeConsent.input.checked=false;storyConsent.input.checked=false;nativeResult.input.value='';nativeStatus.textContent='';releaseRecording();clearTimeout(metadataTimer);
     localAudio.onloadedmetadata=localAudio.onerror=null;localAudio.pause();
     localAudio.removeAttribute('src');localAudio.load();
     if(localURL)URL.revokeObjectURL(localURL);localURL=null;
     localAudio.hidden=true;localReady=false;localDuration=null;localExtension='';localBlob=null;localInfo.textContent='';
     syncLocal();
   }
   function syncLocal(){
     localStart.disabled=Boolean(localJob)||localSaving||!supported();
     localStop.disabled=localJob?.phase!=='recording'||!!localJob?.held;
     localFile.input.disabled=Boolean(localJob)||localSaving;
     hold.disabled=localSaving||!supported()||!!(localJob&&!localJob.held);
     hold.setAttribute('aria-pressed',String(!!localJob?.held&&localJob.phase!=='stopping'));
     localDownload.disabled=!localReady;
     localSave.disabled=!localReady||localSaving||Boolean(nativeJob)||!window.BAOStoryVoiceAssets||!current.storyId||!current.chapterId;
     localSend.disabled=localSave.disabled||!window.BAOStoryVoiceMessages||!Chat.messages.at(-1)?.id;
     nativeAnalyze.disabled=!!phone||!localReady||localSaving||Boolean(nativeJob)||!routeStillCurrent()||!Core.nativeAudioFormats(nativeRoute).includes(localBlob?.type);
     stageStory.disabled=!window.BAOStoryNativeTurn||!localReady||localSaving||Boolean(nativeJob)||!routeStillCurrent()||!Core.nativeAudioFormats(nativeRoute).includes(localBlob?.type);
     nativeCancel.hidden=!nativeJob;
     nativeConsent.input.disabled=Boolean(nativeJob)||!routeStillCurrent();
   }
   const localLive=()=>valid()&&inStory()&&!App.__requestPending;
   function localFail(message){clearLocal();if(valid())localInfo.textContent=message;}
   async function previewLocal(blob,epoch,recordedSeconds=null,sendOnRelease=false){
     try{
       const result=await Core.localAudioDraft(blob);
       if(epoch!==localEpoch||!localLive())return;
       localBlob=result.blob;localURL=URL.createObjectURL(result.blob);localExtension=result.extension;
       localAudio.onloadedmetadata=()=>{
         if(epoch!==localEpoch||!localLive()||localReady)return;
         const seconds=Number.isFinite(localAudio.duration)?localAudio.duration:recordedSeconds;
         if(!Number.isFinite(seconds)||seconds<=0||seconds>Core.AUDIO_DRAFT_MAX_SECONDS){localFail('音檔須為可辨識長度且不超過 60 秒。');return;}
         clearTimeout(metadataTimer);localDuration=seconds;localReady=true;localAudio.hidden=false;
         localInfo.textContent='本機音檔已就緒（'+Math.ceil(localDuration)+' 秒）；尚未傳送。';syncLocal();
         if(sendOnRelease&&inline&&!localSend.disabled)localSend.click();
       };
       localAudio.onerror=()=>{if(epoch===localEpoch)localFail('瀏覽器無法解碼此音檔。');};
       metadataTimer=setTimeout(()=>{if(epoch===localEpoch&&!localReady)localFail('無法讀取音檔長度或格式。');},10000);
       localAudio.src=localURL;localAudio.load();
     }catch(e){if(epoch===localEpoch&&localLive())localFail(e.message||'無法讀取本機音檔。');}
   }
   function beginLocal(){
     if(!localLive()||recognition||externalJob||ttsJob||localJob||localSaving)return false;
     pauseForInput();cancelSpeech();clearLocal();return true;
   }
   async function startLocal(held=false){
     if(!supported()||!beginLocal())return;
     const epoch=localEpoch,job={phase:'permission',chunks:[],bytes:0,rec:null,stream:null,timer:null,start:0,held,sendOnRelease:false};
     localJob=job;syncLocal();localInfo.textContent='等待麥克風權限…';
     const live=()=>localJob===job&&epoch===localEpoch&&localLive();
     job.timer=setTimeout(()=>{if(localJob===job)localFail('麥克風權限等待逾時。');},60000);
     try{
       const stream=await navigator.mediaDevices.getUserMedia({audio:true});
       if(!live()){stream.getTracks().forEach(t=>t.stop());return;}
       job.stream=stream;
       const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported?.(t));
       const rec=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);job.rec=rec;
       rec.ondataavailable=e=>{if(!live()||!e.data?.size)return;job.bytes+=e.data.size;if(job.bytes>Core.AUDIO_DRAFT_MAX_BYTES){localFail('錄音超過 8 MiB，已捨棄。');return;}job.chunks.push(e.data);};
       rec.onerror=()=>{if(live())localFail('本機錄音失敗。');};
       rec.onstop=()=>{
         if(!live())return;
         if(job.phase!=='stopping'){localFail('錄音意外停止，已捨棄。');return;}
         const seconds=job.seconds;
         const blob=new Blob(job.chunks,{type:rec.mimeType||job.chunks[0]?.type});
         releaseRecording();syncLocal();localInfo.textContent='正在驗證本機音檔…';
         void previewLocal(blob,epoch,seconds,job.sendOnRelease);
       };
       clearTimeout(job.timer);job.phase='recording';job.start=performance.now();rec.start(250);syncLocal();
       localInfo.textContent=held?'本機錄音中；放開保存，上滑取消。':'本機錄音中；停止後可預覽，不會傳送。';
       job.timer=setTimeout(()=>{if(live()){if(held)localFail('錄音已達 60 秒上限，未送出。');else finishLocal();}},Core.AUDIO_DRAFT_MAX_SECONDS*1000-250);
     }catch(_){if(localJob===job)localFail('無法啟動本機錄音，請確認麥克風權限。');}
   }
   const localStart=btn('開始本機錄音',()=>void startLocal());
   const hold=btn('按住錄音 · 放開保存本機語音',()=>{});hold.className='yoru-phone-hold';hold.setAttribute('aria-pressed','false');
   function cancelHold(){if(localJob?.held)localFail('已取消本機錄音，未送出。');holdPointer=null;}
   hold.addEventListener('pointerdown',e=>{
     if(!inline||e.button!==0||e.isPrimary===false||holdPointer!==null||localJob||localSaving||hold.disabled)return;
     e.preventDefault();void startLocal(true);
     if(!localJob?.held)return;
     holdPointer=e.pointerId;holdY=e.clientY;
     try{hold.setPointerCapture(e.pointerId);}catch(_){cancelHold();}
   });
   hold.addEventListener('pointermove',e=>{if(holdPointer===e.pointerId&&holdY-e.clientY>=48)cancelHold();});
   hold.addEventListener('pointerup',e=>{
     if(holdPointer!==e.pointerId)return;
     holdPointer=null;
     if(localJob?.phase!=='recording'||!localJob.held){cancelHold();return;}
     localJob.sendOnRelease=true;finishLocal();
   });
   for(const type of ['pointercancel','lostpointercapture'])hold.addEventListener(type,e=>{if(holdPointer===e.pointerId)cancelHold();});
   hold.addEventListener('contextmenu',e=>e.preventDefault());
   // Keyboard/assistive activation uses explicit start/stop and manual send.
   hold.addEventListener('click',e=>{if(e.detail===0){if(localJob?.phase==='recording'&&!localJob.held)finishLocal();else if(!localJob)void startLocal();}});
   function finishLocal(){
     const job=localJob;if(!job||job.phase!=='recording')return;
     clearTimeout(job.timer);job.seconds=Math.max(.001,(performance.now()-job.start)/1000);job.phase='stopping';syncLocal();
     job.timer=setTimeout(()=>{if(localJob===job)localFail('錄音停止逾時，已捨棄。');},5000);
     try{job.rec.stop();}catch(_){localFail('無法停止錄音。');}
   }
   const localStop=btn('停止本機錄音',finishLocal);
   const localDownload=btn('下載本機音檔',()=>{
     if(!localLive()||!localReady||!localURL)return;
     const a=el('a');a.href=localURL;a.download='yorubay-recording.'+localExtension;document.body.append(a);a.click();a.remove();
   });
   localFile.input.addEventListener('change',()=>{
     const file=localFile.input.files?.[0];localFile.input.value='';if(!file||!beginLocal())return;
     localInfo.textContent='正在驗證本機音檔…';void previewLocal(file,localEpoch);
   });
   localInfo.dataset.localAudioStatus='1';
   const collection=el('details');
   collection.append(el('summary','本章節已保存音訊'),el('p','管理本機收藏和已加入故事的語音。每章最多 32 段，全站音訊庫 128 MiB；可另外下載故事＋音訊備份。刪除故事或章節會清理相應音訊；保留的分支不受影響。'));
   const collectionList=el('div');collectionList.setAttribute('aria-label','本章節音訊清單');
   const collectionInfo=el('p');collectionInfo.setAttribute('aria-live','polite');
   async function refreshCollection(){
     const ticket=++collectionEpoch;
     if(!localLive()||!collection.open)return;
     collectionList.replaceChildren();collectionInfo.textContent='讀取本機音訊…';
     try{
       const rows=await window.BAOStoryVoiceAssets.list(current);
       if(ticket!==collectionEpoch||!localLive()||!collection.open)return;
       collectionInfo.textContent=rows.length?'已保存 '+rows.length+' 段音訊。':'本章節尚無已保存音訊。';
       for(const [index,row] of rows.entries()){
         const item=el('section');
         item.append(el('p',(row.delivery?'故事語音 ':'音訊 ')+(index+1)+' · '+Math.ceil(row.duration)+' 秒 · '+Math.ceil(row.size/1024)+' KiB'));
         item.append(btn('預覽音訊 '+(index+1),async()=>{
           if(!beginLocal())return;
           const epoch=localEpoch;
           try{
             const asset=await window.BAOStoryVoiceAssets.get(current,row.id);
             if(epoch===localEpoch&&localLive()){localSection.open=true;await previewLocal(asset.blob,epoch,asset.row.duration);}
           }catch(e){if(epoch===localEpoch&&localLive())localFail(e.message);}
         }));
         const confirmDelete=field('確認刪除音訊 '+(index+1),'input');confirmDelete.input.type='checkbox';
         const remove=btn('刪除音訊 '+(index+1),async()=>{
           if(!localLive()||!confirmDelete.input.checked)return;
           remove.disabled=true;
           try{await window.BAOStoryVoiceAssets.remove(current,row.id);void window.BAOStoryVoiceMessages?.refresh();if(localLive()){clearLocal();await refreshCollection();}}
           catch(e){if(localLive()){collectionInfo.textContent=e.message;remove.disabled=false;}}
         });remove.disabled=true;confirmDelete.input.addEventListener('change',()=>{remove.disabled=!confirmDelete.input.checked;});
         item.append(confirmDelete.wrap,remove);collectionList.append(item);
       }
     }catch(e){if(ticket===collectionEpoch&&localLive())collectionInfo.textContent=e.message||'無法讀取本機音訊。';}
   }
   const localSave=btn('保存至本章節音訊庫',async()=>{
     if(!localLive()||!localReady||localSaving||!localBlob)return;
     const epoch=localEpoch,blob=localBlob,duration=localDuration;localSaving=true;syncLocal();
     try{
       await window.BAOStoryVoiceAssets.save(current,blob,duration,()=>localLive()&&epoch===localEpoch);
       if(localLive()&&epoch===localEpoch){localInfo.textContent='已保存本機音訊，尚未傳送給角色。';collection.open=true;await refreshCollection();}
     }catch(e){if(localLive()&&epoch===localEpoch)localInfo.textContent=e.message||'保存失敗，音檔仍可下載。';}
     finally{localSaving=false;if(valid())syncLocal();}
   });
   const localSend=btn(phone?'儲存到對話':'加入故事語音訊息',async()=>{
     if(!localLive()||!localReady||localSaving||!localBlob)return;
     const epoch=localEpoch,blob=localBlob,duration=localDuration;localSaving=true;syncLocal();
     try{
       await window.BAOStoryVoiceMessages.send(blob,duration,()=>localLive()&&epoch===localEpoch,phone?.target);
       if(phone&&localLive()){void phone.refresh();close();return;}
       if(localLive()&&epoch===localEpoch){clearLocal();localInfo.textContent='語音訊息已加入本機故事。';}
     }catch(e){if(localLive()&&epoch===localEpoch)localInfo.textContent=e.message||'無法加入，本機音檔仍可下載。';}
     finally{localSaving=false;if(valid())syncLocal();}
   });
   const nativeSection=el('details');
   nativeSection.append(el('summary','原始音訊理解（進階 BYOK）'),el('p',nativeRoute?'目前模型：'+nativeRoute.model+'。只有你明確確認後，原始音檔才會送到 '+Core.nativeAudioLabel(nativeRoute)+'，可能收費。不傳送故事正文、角色設定、記憶或 Phone 對話。此處是獨立分析預覽，不是角色已聽見的訊息。':'目前未使用符合條件的 Gemini、OpenAI 或 OpenRouter 自帶 API。仍可使用裝置語音轉文字、本機音訊和既有配音。'),el('p','支援 WAV、MP3；Gemini 另支援 OGG（8 MiB／60 秒以內）。模型能力依實際供應商版本；錄音為其他格式時，可自行轉檔。'));
   const nativeConsent=field('我已確認目前模型支援音訊輸入，並同意本次原始音檔傳送與可能費用','input');nativeConsent.input.type='checkbox';
   const nativeResult=field('音訊理解結果（可編輯，不會自動送出）','textarea');nativeResult.input.rows=5;nativeResult.input.maxLength=12000;
   const nativeStatus=el('p');nativeStatus.setAttribute('aria-live','polite');nativeStatus.dataset.nativeAudioStatus='1';
   function cancelNative(){const job=nativeJob;nativeJob=null;if(job){clearTimeout(job.timer);job.controller.abort();}}
   const nativeCancel=btn('取消原始音訊理解',()=>{
     cancelNative();nativeConsent.input.checked=false;nativeStatus.textContent='已取消；若請求已送出，供應商仍可能計費。';syncLocal();
   });
   const nativeAnalyze=btn('分析原始音訊',async()=>{
     if(phone||!localLive()||!localReady||localSaving||nativeJob||!localBlob||!routeStillCurrent())return;
     if(!nativeConsent.input.checked){nativeStatus.textContent='請先確認音訊能力及本次傳送。';return;}
     nativeConsent.input.checked=false;
     disableAutomatic();cancelSpeech();cancelRecognition();syncControls();localAudio.pause();
     const epoch=localEpoch,blob=localBlob,duration=localDuration;
     const job={controller:new AbortController(),timer:null};nativeJob=job;
     const live=()=>nativeJob===job&&localLive()&&epoch===localEpoch&&routeStillCurrent();
     nativeResult.input.value='';nativeStatus.textContent='正在使用目前模型 API 理解原始音訊…';syncLocal();
     job.timer=setTimeout(()=>{if(nativeJob===job){cancelNative();nativeStatus.textContent='音訊理解逾時，請自行決定是否重試；已送出的請求可能計費。';syncLocal();}},60000);
     try{
       const result=await Core.understandAudio(App.config.api,blob,duration,{signal:job.controller.signal,isCurrent:live,confirmed:true});
       if(live()){nativeResult.input.value=result;nativeStatus.textContent='音訊理解完成，請自行核對。尚未送出故事訊息。';}
     }catch(_){if(live())nativeStatus.textContent='音訊理解失敗，請確認模型能力、音訊格式、連線或額度；未自動重試。';}
     finally{if(nativeJob===job){cancelNative();if(valid())syncLocal();}}
   });
   const storyConsent=field('我已確認模型支援音訊輸入，並同意將原始音訊與本輪故事上下文送至目前模型供應商及可能費用','input');storyConsent.input.type='checkbox';
   const phoneCaption=field('語音附註（選填）','textarea');phoneCaption.input.maxLength=1600;phoneCaption.input.rows=2;
   const stageStory=btn(phone?'傳送並取得回覆':'準備故事原始音訊',async()=>{
     if(!storyConsent.input.checked||!localLive()||!localReady||localSaving||nativeJob||!routeStillCurrent()){nativeStatus.textContent='請確認音訊及故事傳送授權。';return;}
     const epoch=localEpoch;storyConsent.input.checked=false;localSaving=true;syncLocal();
     try{
       const live=()=>localLive()&&localEpoch===epoch&&routeStillCurrent();
       if(phone){
         if(!App.phoneNativeTickets||!window.BAOStoryNativeTurn?.phoneTickets)throw Error('語音功能尚未完整載入，請重新整理後再試。');
         if(!phone.draftClear?.())throw Error('請先處理這個聊天室未送出的文字或照片；語音附註可在此填寫。');
         const authorization=await window.BAOStoryNativeTurn.stagePhone(localBlob,localDuration,{ticketed:true,target:phone.target,valid:phone.recipientValid,caption:phoneCaption.input.value},()=>live()&&phone.draftClear(),true);
         if(valid())close();
         const completed=await window.BAOStoryNativeTurn.send(authorization);
         phone.refreshPhone?.();
         if(!completed)window.BAOFeedback?.notify?.('未收到回覆，音檔已保留。可重開語音訊息再試；先前請求仍可能計費。','error');
       }else{
         await window.BAOStoryNativeTurn.stage(localBlob,localDuration,live,true);
         if(valid())close();
       }
     }catch(e){if(valid())nativeStatus.textContent=e.message||'無法準備本輪音訊。';}
     finally{localSaving=false;if(valid())syncLocal();}
   });
   if(phone)nativeSection.replaceChildren(el('summary','傳送語音給角色'),el('p',nativeRoute?'使用 '+nativeRoute.model+'，音訊與本輪故事內容會送至 '+Core.nativeAudioLabel(nativeRoute)+'，可能產生費用。角色回覆只留在此聊天室。':'目前模型連線不支援語音回覆。仍可將音檔儲存到對話。'),el('p','支援 WAV、MP3（Gemini 另支援 OGG）。正文草稿會保留；請先傳送或清除聊天室中的文字、照片。'),phoneCaption.wrap,storyConsent.wrap,stageStory,nativeStatus);
   else nativeSection.append(nativeConsent.wrap,nativeAnalyze,nativeCancel,nativeResult.wrap,
     el('p','也可附到故事本輪，而非獨立分析。先在故事輸入框寫明誰能聽見及本輪行動，再選擇音檔、確認模型支援與可能費用。準備後回到故事，按專用送出才會傳送。沿用既有故事上下文；本輪不使用顯式快取或自動重試。成功後才保存音訊。'),
     storyConsent.wrap,stageStory,nativeStatus);
   nativeSection.addEventListener('toggle',()=>{if(!nativeSection.open){cancelNative();nativeConsent.input.checked=false;storyConsent.input.checked=false;syncLocal();}});
   const backup=el('details');
   backup.append(el('summary','故事＋本機音訊備份'),el('p','備份包含所有仍存在章節的本機音訊與故事資料，可能包含私人錄音。普通 JSON／TXT／Drive 及生成圖集備份不含音訊；此備份也不含生成圖集。請妥善保存。匯入建立新故事副本。'));
   const backupStatus=el('p');backupStatus.setAttribute('aria-live','polite');
   const exportAudio=btn('下載故事＋音訊備份',async()=>{
     if(!localLive())return;
     exportAudio.disabled=true;
     try{
       const bundle=await window.BAOStoryVoiceBackup.exportStory(current.storyId);
       if(!localLive())return;
       const blob=new Blob([JSON.stringify(bundle)],{type:'application/json'});
       if(blob.size>window.BAOStoryVoiceBackup.MAX_FILE)throw Error('完整備份超過 192 MiB，請先下載並整理音訊。');
       const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='yorubay-voiced-story.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
       backupStatus.textContent='已交給瀏覽器下載，請確認備份檔案。';
     }catch(e){if(valid())backupStatus.textContent=e.message||'備份失敗。';}
     finally{exportAudio.disabled=false;}
   });
   const restoreAudio=field('匯入故事＋音訊備份','input');restoreAudio.input.type='file';restoreAudio.input.accept='.json,application/json';
   restoreAudio.input.addEventListener('change',async()=>{
     const file=restoreAudio.input.files?.[0];restoreAudio.input.value='';
     if(!file||!localLive())return;
     restoreAudio.input.disabled=true;
     try{
       if(file.size>window.BAOStoryVoiceBackup.MAX_FILE)throw Error('備份超過 192 MiB。');
       const value=JSON.parse(await file.text());if(!localLive())return;
       const imported=await window.BAOStoryVoiceBackup.importStory(value);
       if(valid())backupStatus.textContent='已匯入 '+imported.chapterCount+' 個章節的故事與音訊，請從故事書庫開啟副本。';
     }catch(e){if(valid())backupStatus.textContent=e.message||'匯入失敗。';}
     finally{restoreAudio.input.disabled=false;}
   });
   const retryCleanup=btn('重試已刪除故事音訊清理',async()=>{
     if(!localLive())return;
     retryCleanup.disabled=true;
     try{const ok=await window.BAOStoryLibrary.cleanupDeletedVoiceAssets();if(valid())backupStatus.textContent=ok?'已清理已刪除故事及章節的音訊。':'音訊清理仍未完成，請稍後重試。';}
     finally{retryCleanup.disabled=false;}
   });
   backup.append(exportAudio,restoreAudio.wrap,retryCleanup,backupStatus);
   collection.append(collectionInfo,collectionList,backup);
   collection.addEventListener('toggle',()=>{if(collection.open&&localSection.open)void refreshCollection();else if(!collection.open)collectionEpoch++;});
   localSection.append(localFile.wrap,localStart,localStop,btn('捨棄本機音檔／取消錄音',()=>{if(phone)window.BAOStoryNativeTurn?.discardPhone?.(phone.target);clearLocal();localInfo.textContent='已捨棄本機音檔。';}),localAudio,localDownload,localSave,localSend,localInfo,collection);
   localSection.append(nativeSection);
   localSection.addEventListener('toggle',()=>{if(!localSection.open){if(localJob){clearLocal();localInfo.textContent='已停止並捨棄本機錄音。';}else localAudio.pause();cancelNative();nativeConsent.input.checked=false;storyConsent.input.checked=false;syncLocal();}});
   syncLocal();
   if(phone){
     localSection.open=true;
     localSave.remove();
     collection.remove();
     if(inline)localSection.querySelector('summary').after(hold,el('small','也可用下方按鈕開始、停止錄音。'));
     const pending=window.BAOStoryNativeTurn?.pendingPhone?.(phone.target);
     if(pending){phoneCaption.input.value=pending.caption;nativeSection.open=true;queueMicrotask(()=>{if(localLive())void previewLocal(pending.blob,localEpoch,pending.duration);});}
   }
   modal.append(title);
   if(quick==='input'&&!phone){
     modal.append(el('p','說話轉成文字，確認後填入原本輸入框，不會自動送出。'));
     provider.wrap.hidden=true;
     modal.append(inputSection);
     modal.append(btn('進階語音工具',()=>{close();open();}));
   }else if(quick==='settings'&&!phone){
     modal.append(el('p','故事、手機私訊、群聊與通話共用角色聲線。預設使用裝置聲線，不需要 API。進階自訂服務由玩家自行提供，須確認授權及費用。'));
     const basic=el('section');
     auto.input.disabled=!sharedSession()&&(!synth||typeof window.SpeechSynthesisUtterance!=='function');
     const cast=castFor(current),initialActor=settingsContext?.actorId||cast.defaultId;
     if(initialActor&&people.has(initialActor)){speaker.input.value=initialActor;load();}
     const sourceStatus=el('p','目前播放來源：'+playbackSource());sourceStatus.dataset.voiceSource='1';sourceStatus.setAttribute('aria-live','polite');
     basic.append(sourceStatus,speaker.wrap,lang.wrap,voice.wrap,...sliders.map(s=>s.wrap),remember);
     if(!settingsContext)basic.append(auto.wrap,autoStatus);
     const device=btn('使用裝置聲線',()=>{if(!valid())return;disableAutomatic();sourceStatus.textContent='目前播放來源：裝置';setStatus('已停止自訂服務授權。');});
     basic.append(device);
     if(storedTTS){
       const sharedConsent=field('我同意本章節故事及手機私訊／群聊的已選角色文字送至上述 TTS 接口，可能收費','input');sharedConsent.input.type='checkbox';
       const replayConsent=field('本章節暫存已播放的自訂語音，重播不重新生成（最多 8 段／16 MiB，授權失效即清除）','input');replayConsent.input.type='checkbox';
       for(const node of [ttsKey.input,grant.input])node.addEventListener('input',()=>{sharedConsent.input.checked=false;});
       let sharedBorrow=personalTTSMatches(storedTTS)?personalTTSKey:null;
       const sharePersonal=field('使用本頁 TTS 金鑰','input');sharePersonal.input.type='checkbox';
       sharePersonal.input.checked=Boolean(sharedBorrow);
       sharePersonal.wrap.hidden=!sharedBorrow;
       sharePersonal.input.addEventListener('change',()=>{
         sharedConsent.input.checked=false;
         sharedBorrow=sharePersonal.input.checked&&personalTTSMatches(storedTTS)?personalTTSKey:null;
         sharePersonal.input.checked=Boolean(sharedBorrow);
         if(sharedBorrow)ttsKey.input.value='';
       });
       ttsKey.input.addEventListener('input',()=>{sharedBorrow=null;sharePersonal.input.checked=false;});
       const details=el('details');details.append(el('summary','使用已保存的自訂聲線（BYOK）'),el('p',storedTTS.endpoint+' · '+storedTTS.model+' · '+storedTTS.voices.length+' 個角色聲線。只傳送明確播放的角色文字；開啟故事自動配音後才會自動朗讀新故事回覆。不自動朗讀手機歷史訊息。'),ttsKey.wrap,sharePersonal.wrap,grant.wrap,sharedConsent.wrap,replayConsent.wrap);
       const enable=btn('啟用共用自訂聲線',()=>{
         if(!valid()||!inStory()||App.__requestPending||!sharedConsent.input.checked){setStatus('請先確認自訂服務傳送範圍及可能費用。');return;}
         const live=readCustom()[customId];
         if(JSON.stringify(live)!==JSON.stringify(storedTTS)){setStatus('已保存設定變更，請重新開啟語音設定。');return;}
         try{
           const selected=new Map();let cfg;
           const key=resolveTTSKey({...live,key:ttsKey.input.value},sharedBorrow);
           for(const [id,voice] of live.voices){if(!people.has(id))continue;cfg=Core.ttsConfig({...live,voice,key});selected.set(id,cfg.voice);}
           if(!cfg||!selected.size)throw Error('沒有可用的角色聲線。');
           const preset=grant.input.value,limits=Core.autoTTSLimits(preset);
           disableAutomatic();cancelSpeech();clearLocal();
           const custom={cfg,voices:selected,budget:Core.autoTTSBudget(preset),expiry:null,watch:null,replay:replayConsent.input.checked?new Map():null,personalCredential:sharedBorrow};
           const session={...current,custom,shared:true,autoStory:false,savedIdentity:JSON.stringify(live)};automatic=session;
           custom.expiry=setTimeout(()=>{if(automatic===session){disableAutomatic();tell('共用自訂聲線授權已到期。');}},limits.durationMs);
           custom.watch=setInterval(()=>{if(automatic===session&&(!same(session)||!inStory()||!sharedConfigCurrent(session)))disableAutomatic();},250);
           ttsKey.input.value='';sharedBorrow=null;sharePersonal.input.checked=false;sharedConsent.input.checked=false;replayConsent.input.checked=false;sourceStatus.textContent='目前播放來源：自訂';
           tell('已啟用共用自訂聲線；尚未送出請求。');setStatus('已啟用共用自訂聲線；尚未送出請求。');
         }catch(e){setStatus(e.message||'無法啟用自訂聲線。');}
       });
       details.append(enable);basic.append(details);
     }
     modal.append(basic,btn('自訂角色配音（BYOK）',()=>{close();open({quickVoice:'custom',settingsContext});}),btn('進階語音工具',()=>{close();open({settingsContext});}));
   }else if(quick==='custom'&&!phone){
     // Reuse the existing one-shot and chapter authorization paths. Merely
     // opening this shortcut must not grant permission or contact a service.
     const latest=Chat.messages.at(-1),index=messages.indexOf(latest);
     const line=!settingsContext&&index>=0?replyDialogue(current,latest).find(item=>people.has(item.speakerId)):null;
     if(settingsContext?.actorId&&people.has(settingsContext.actorId)){speaker.input.value=settingsContext.actorId;speaker.input.dispatchEvent(new Event('change'));}
     if(line){
       speaker.input.value=line.speakerId;speaker.input.dispatchEvent(new Event('change'));
       source.input.value=String(index);refreshQuotes();text.input.value=line.text;
     }
     ttsProvider.input.value='custom';defaultTTSRoute();syncTTS();showCustomSpeed();
     modal.append(el('p','使用自己取得的 TTS 服務。已辨識的角色台詞可直接確認；尚未送出任何請求。每次生成仍須確認資料與可能費用。'),output,btn('返回共用語音設定',()=>{close();open({quickVoice:'settings',settingsContext});}),btn('進階語音工具',()=>{close();open({settingsContext});}));
   }else{
     modal.append(note);
     if(settingsContext)modal.append(output);
     else{if(!phone)modal.append(inputSection,output);modal.append(localSection);}
   }
   modal.append(status,btn('關閉',close));
   (inline?phone.inlineHost:document.body).append(modal);active=modal;
   window.addEventListener('pagehide',close);document.addEventListener('visibilitychange',onVisibility);modal.addEventListener('cancel',e=>{e.preventDefault();close();});modal.addEventListener('close',cleanup);
   const watch=setInterval(()=>{if(!valid()||!inStory()||((externalJob||ttsJob||audioURL||localJob||localURL||nativeJob)&&App.__requestPending)){close();return;}if(nativeJob&&!routeStillCurrent()){cancelNative();nativeStatus.textContent='模型或金鑰已變更，理解請求已取消。';syncLocal();}},250);
   if(!inline)try{modal.showModal();}catch(_){cleanup();}
   else localStart.focus({preventScroll:true});
   if(!phone&&quick!=='input'&&quick!=='settings')void refreshHostedSpeech();
   return close;
 }
 function mount(){
   // Keep the existing mobile composer geometry untouched. The Control Center
   // mirrors sidebar actions into its searchable drawer on every viewport.
   const sidebar=document.querySelector('#chat-view .chat-layout > aside');
   if(!sidebar)return;
   const host=sidebar.querySelector('[data-chat-tool-body="scene"]')||sidebar;
   let b=sidebar.querySelector('[data-bao-voice-tools]');
   if(!b){
     b=btn('語音工具',open);b.className='secondary yoru-voice-trigger';b.dataset.baoVoiceTools='1';
     b.dataset.searchKeywords='語音 配音 聲線 麥克風 日語 韓語 TTS STT';
     b.setAttribute('aria-label','語音工具');
   }
   if(b.parentElement!==host)host.append(b);
   mountQuick();
 }
 App.wrapRenderChatShell('story-voice:optional-tools',function(next,...args){const result=next(...args);if(automatic&&!same(automatic))disableAutomatic();if(quickInputConsent&&!same(quickInputConsent.scope))quickInputConsent=null;if(quickInputJob&&!quickInputValid(quickInputJob))cancelQuickInput();mount();return result;});
 function syncQuick(){
   const source=playbackSource();
   document.querySelectorAll('[data-voice-phone-play]').forEach(b=>{
     const playing=b.dataset.voicePhonePlaying==='1';
     b.setAttribute('aria-label',playing?'停止朗讀':(b.dataset.voicePhoneLabel||'朗讀角色訊息')+'（'+source+'）');
     b.title=playing?'停止朗讀':'使用目前共用角色聲線（'+source+'）';
   });
   const bar=document.getElementById('yoru-voice-quick-reply');
   if(!bar)return;
   const toggle=bar.querySelector('[data-voice-auto]'),status=bar.querySelector('[role="status"]'),play=bar.querySelector('[data-voice-play]');
   if(play){play.setAttribute('aria-label','播放角色台詞（'+source+'）');play.title='使用目前共用角色聲線（'+source+'）';}
   if(toggle){toggle.textContent=storyAuto()?'關閉自動配音':'開啟自動配音';toggle.setAttribute('aria-pressed',String(storyAuto()));}
   if(status)status.textContent=notice;
 }
 // Desktop dictation is an input method, never a story turn.
 function quickInputReady(input){
   return !!input&&input.isConnected&&!input.disabled&&!input.readOnly&&inStory()&&
     window.innerWidth>820&&!active&&!App.__requestPending&&!!GameState.current&&!!App.activeCharacter&&
     !document.getElementById('bao-phone-stage')&&!window.BAOStoryImages?.hasDraft?.()&&!window.BAOStoryNativeTurn?.hasDraft?.();
 }
 function quickInputValid(job){
   return quickInputJob===job&&same(job.scope)&&quickInputReady(job.input)&&
     document.getElementById('user-input')===job.input&&job.input.value===job.draft&&
     Chat.messages.length===job.count&&Core.storyVoiceSource(Chat.messages.at(-1))===job.last;
 }
 function syncInputMic(){
   const mic=document.getElementById('yoru-voice-mic');if(!mic)return;
   const running=!!quickInputJob;
   mic.textContent=running?'■':'🎙';
   mic.title=running?'停止語音輸入（Esc 取消）':'語音輸入';
   mic.setAttribute('aria-label',running?'停止語音輸入':'語音輸入');
   mic.setAttribute('aria-pressed',String(running));
 }
 function cancelQuickInput(message='',abort=true){
   const job=quickInputJob;quickInputJob=null;
   if(!job)return;
   clearTimeout(job.timer);clearInterval(job.watch);
   job.input.removeEventListener('input',job.edited);
   document.removeEventListener('keydown',job.escape,true);
   job.rec.onresult=job.rec.onerror=job.rec.onend=null;
   if(abort)try{job.rec.abort();}catch(_){}
   syncInputMic();
   if(message)window.BAOFeedback?.notify?.(message);
 }
 function openInput(){
   if(quickInputJob){
     const job=quickInputJob;
     if(!quickInputValid(job)){cancelQuickInput();return;}
     try{job.rec.stop();}catch(_){cancelQuickInput('無法停止語音辨識，未變更草稿。');}
     return;
   }
   const input=document.getElementById('user-input'),Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
   if(!Recognition||!quickInputReady(input)){
     window.BAOFeedback?.notify?.('請使用鍵盤輸入，或先完成目前的回覆與待送附件。','error');return;
   }
   const current=scope(),preferred=readCustom().stt?.language;
   const language=languageOptions.some(([id])=>id===preferred)?preferred:
     (languageOptions.find(([id])=>id.split('-')[0]===String(navigator.language||'').split('-')[0])?.[0]||'zh-TW');
   if(!quickInputConsent||!same(quickInputConsent.scope)||quickInputConsent.language!==language){
     if(!window.confirm('使用瀏覽器語音辨識（'+language+'，可能連網）？本章節內可直接聽寫，文字只會填入草稿，不會自動送出。'))return;
     if(!same(current)||!quickInputReady(input))return;
     quickInputConsent={scope:current,language};
   }
   let rec;try{rec=makeRecognition(Recognition,language);}catch(_){quickInputConsent=null;window.BAOFeedback?.notify?.('無法啟動語音辨識。','error');return;}
   const job={rec,scope:current,input,draft:input.value,count:Chat.messages.length,last:Core.storyVoiceSource(Chat.messages.at(-1)),text:'',timer:null,watch:null};
   job.edited=()=>cancelQuickInput('草稿已變更，本次語音辨識已取消。');
   job.escape=e=>{if(e.key==='Escape'){e.preventDefault();cancelQuickInput('已取消語音輸入。');}};
   quickInputJob=job;input.addEventListener('input',job.edited);document.addEventListener('keydown',job.escape,true);
   rec.onresult=e=>{if(quickInputValid(job))job.text=Core.finalTranscript(e.results);else if(quickInputJob===job)cancelQuickInput();};
   rec.onerror=()=>{if(quickInputJob===job){quickInputConsent=null;cancelQuickInput('語音辨識失敗，請確認麥克風權限或使用鍵盤。');}};
   rec.onend=()=>{
     if(quickInputJob!==job)return;
     if(!quickInputValid(job)){cancelQuickInput();return;}
     const text=job.text.trim();cancelQuickInput('',false);
     if(!text){window.BAOFeedback?.notify?.('未辨識到語句，原草稿未變更。');return;}
     try{
       input.value=Core.mergeDraft(job.draft,text,input.maxLength>0?input.maxLength:12000);
       input.dispatchEvent(new Event('input',{bubbles:true}));
       if(document.activeElement===document.getElementById('yoru-voice-mic'))input.focus();
     }catch(e){window.BAOFeedback?.notify?.(e.message||'無法填入辨識文字。','error');}
   };
   pauseForInput();syncInputMic();
   try{
     job.timer=setTimeout(()=>{if(quickInputJob===job)cancelQuickInput('語音辨識已逾時，原草稿未變更。');},60000);
     job.watch=setInterval(()=>{if(!quickInputValid(job))cancelQuickInput();},200);
     rec.start();
   }catch(_){quickInputConsent=null;cancelQuickInput('無法啟動語音辨識。');}
 }
 function mountQuick(){
   const composer=document.querySelector('#chat-view .composer'),input=document.getElementById('user-input');
   if(!composer||!input)return;
   let mic=document.getElementById('yoru-voice-mic');
   if(!window.SpeechRecognition&&!window.webkitSpeechRecognition){mic?.remove();}
   else if(!mic){
     mic=btn('🎙',openInput);
     mic.id='yoru-voice-mic';mic.className='secondary yoru-voice-quick-mic';
     input.before(mic);
   }
   syncInputMic();
   const latest=Chat.messages.at(-1),stream=document.getElementById('chat-stream');
   const row=stream?.querySelector('.message.assistant:last-child')||Array.from(stream?.querySelectorAll('.message.assistant')||[]).at(-1);
   const old=document.getElementById('yoru-voice-quick-reply');
   if(!row||latest?.role!=='assistant'||!latest.id){old?.remove();return;}
   const version=Core.storyVoiceSource(latest),current=scope();
   if(old?.parentElement===row&&old._voiceVersion===version&&old._voiceOwner===current.owner){syncQuick();return;}
   old?.remove();
   const bar=el('div');bar.id='yoru-voice-quick-reply';bar.className='yoru-voice-quick-reply';bar._voiceVersion=version;bar._voiceOwner=current.owner;
   const still=()=>inStory()&&same(current)&&!App.__requestPending&&Core.storyVoiceSource(Chat.messages.at(-1))===version;
   const play=btn('播放台詞',()=>{if(!still())return;if(sequence){stopSequence();tell('已停止播放。');return;}playReply(latest,true);});
   play.dataset.voicePlay='1';
   const toggle=btn('開啟自動配音',()=>{if(!still())return;const shared=sharedSession();
     if(shared){shared.autoStory=!shared.autoStory;if(!shared.autoStory){stopSequence();tell('已關閉故事自動配音；共用自訂聲線仍可手動播放。');}else{tell('已開啟故事自動配音；只讀後續成功回覆。');}return;}
     if(automatic){disableAutomatic();tell('已關閉自動配音。');return;}
     if(!window.speechSynthesis||typeof window.SpeechSynthesisUtterance!=='function'){tell('此裝置不支援語音播放。');return;}
     automatic=current;tell('已開啟本章節角色配音。');playReply(latest);
   });toggle.dataset.voiceAuto='1';
   const settings=btn('聲線',()=>{if(still())open({quickVoice:'settings'});});settings.setAttribute('aria-label','角色語音設定');
   const status=el('span');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   for(const button of [play,toggle,settings])button.className='secondary';
   bar.append(play,toggle,settings,status);row.append(bar);syncQuick();
 }
 // A call uses the existing story transport and shared voice playback. No
 // continuous microphone, additional RP model, or background conversation.
 function openCall({target,portrait,active:targetActive,draftClear,refreshPhone,realtimeContext,closePhone}){
   if(active||target.group||!inStory()||App.__requestPending||!targetActive()||!draftClear())return;
   cancelQuickInput();
   const current=scope(),sourceInput=document.getElementById('user-input');
   const prefix=window.BAOPhoneStoryCore?.callPrefix(target.threadId,target.senderId);
   if(!sourceInput||!prefix||sourceInput.value.trim()||window.BAOStoryImages?.hasDraft?.()||window.BAOStoryNativeTurn?.hasDraft?.()){
     window.BAOFeedback?.notify?.('請先處理待送草稿，再開始通話。','error');return;
   }
   const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
   const modal=el('dialog');modal.className='yoru-voice-dialog yoru-voice-call';modal.setAttribute('aria-label','角色語音通話');
   if(typeof modal.showModal!=='function')return;
   const title=el('h2',target.name),status=el('p','通話就緒，尚未啟用麥克風。');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   const language=field('通話輸入語言');options(language.input,languageOptions);
   const micConsent=field('我同意使用瀏覽器語音辨識服務（可能連網）','input');micConsent.input.type='checkbox';
   const autoPlay=field('通話回覆自動播放（使用已授權聲線；自訂服務可能收費）','input');autoPlay.input.type='checkbox';
   const autoSend=field('放開即送出辨識文字（依原故事模型計費）','input');autoSend.input.type='checkbox';
   const draft=field('通話逐字稿（可修改）','textarea');draft.input.rows=3;draft.input.maxLength=1200;
   const answer=el('p','');answer.setAttribute('aria-live','polite');
   let rec=null,timer=null,watch=null,closed=false,busy=false,reply=null,speechTurn=null,pointer=null,realtime=null;
   const valid=()=>!closed&&modal.isConnected&&same(current)&&inStory()&&targetActive()&&document.getElementById('user-input')===sourceInput;
   const ready=()=>valid()&&!realtime?.selected&&!busy&&!App.__requestPending&&draftClear()&&!sourceInput.value.trim()&&!window.BAOStoryImages?.hasDraft?.()&&!window.BAOStoryNativeTurn?.hasDraft?.();
   const report=t=>{if(valid())status.textContent=t;};
   const replyVersion=m=>JSON.stringify([Core.storyVoiceSource(m),m?.phonePatch||null]);
   const historyAnchor=()=>JSON.stringify([Chat.messages.length,replyVersion(Chat.messages.at(-1))]);
   const replyCurrent=()=>valid()&&!realtime?.selected&&!busy&&!speechTurn&&!!reply&&replyVersion(Chat.messages.at(-1))===reply.version;
   const cancelMic=()=>{
     const old=rec,job=speechTurn;rec=null;speechTurn=null;pointer=null;clearTimeout(timer);
     if(old){old.onresult=old.onerror=old.onend=null;try{old.abort();}catch(_){}}
     if(job)draft.input.value='';
   };
   const sync=()=>{
     hold.disabled=!!realtime?.selected||!Recognition||busy||!micConsent.input.checked;
     hold.setAttribute('aria-pressed',String(!!speechTurn));
     hold.textContent=speechTurn?(speechTurn.finished?'辨識完成 · 放開送出或確認':'正在聆聽 · 放開停止'):'按住說話';
     send.disabled=busy||!!speechTurn||!draft.input.value.trim();replay.disabled=!replyCurrent();
     draft.input.readOnly=busy||!!speechTurn;language.input.disabled=!!speechTurn||busy;
     autoSend.input.disabled=!!speechTurn||busy;autoPlay.input.disabled=!!speechTurn||busy;
     realtime?.refresh();
   };
   const finish=()=>{
     if(closed)return;closed=true;realtime?.close();cancelMic();clearInterval(watch);stopSequence();window.removeEventListener('pagehide',finish);document.removeEventListener('visibilitychange',hide);
     modal.remove();active=null;
     if(targetActive())refreshPhone?.();
   };
   const hide=()=>{if(document.hidden)finish();};
   const speechValid=job=>speechTurn===job&&ready()&&micConsent.input.checked&&job.anchor===historyAnchor();
   function completeSpeech(job){
     if(speechTurn!==job||!job.released||!job.finished)return;
     if(!speechValid(job)){cancelMic();sync();report('通話範圍已變更，未送出。');return;}
     const text=job.text.trim();speechTurn=null;pointer=null;clearTimeout(timer);
     draft.input.value=text;sync();
     if(!text){report('未辨識到語句。');return;}
     if(job.auto&&autoSend.input.checked){send.click();}
     else{transcript.open=true;report('辨識完成，確認後送出。');}
   }
   const stop=()=>{
     const job=speechTurn;if(!job||job.released)return;
     if(!speechValid(job)){cancelMic();sync();report('通話範圍已變更，未送出。');return;}
     job.released=true;
     if(rec)try{rec.stop();}catch(_){cancelMic();sync();report('停止辨識失敗，未送出。');return;}
     completeSpeech(job);
   };
   const begin=()=>{
     if(!ready()||speechTurn||!Recognition||!micConsent.input.checked||draft.input.value.trim()){report('請先確認語音辨識授權，並送出或清除現有逐字稿。');return false;}
     stopSequence();
     const job={anchor:historyAnchor(),auto:autoSend.input.checked,released:false,finished:false,text:''};speechTurn=job;
     try{
       const recognition=makeRecognition(Recognition,language.input.value);rec=recognition;
       recognition.onresult=e=>{if(rec===recognition&&speechValid(job)){job.text=Core.finalTranscript(e.results).slice(0,1200);draft.input.value=job.text;sync();}};
       recognition.onerror=()=>{if(speechTurn===job){cancelMic();sync();report('語音辨識失敗，未送出；可使用文字輸入。');}};
       recognition.onend=()=>{
         if(rec!==recognition||speechTurn!==job)return;
         if(!speechValid(job)){cancelMic();sync();report('通話範圍已變更，未送出。');return;}
         rec=null;job.finished=true;sync();completeSpeech(job);
       };
       timer=setTimeout(()=>{if(speechTurn===job){cancelMic();sync();report('已達本次辨識時間上限，未送出。');}},60000);
       recognition.start();sync();report('正在聆聽；放開即可停止。');return true;
     }catch(_){cancelMic();sync();report('無法啟動語音辨識。');return false;}
   };
   const hold=btn('按住說話',()=>{});
   hold.className='yoru-call-hold';
   hold.addEventListener('pointerdown',e=>{if(e.button!==0||e.isPrimary===false||speechTurn)return;e.preventDefault();if(!begin())return;pointer=e.pointerId;try{hold.setPointerCapture(e.pointerId);}catch(_){cancelMic();sync();}});
   hold.addEventListener('pointerup',e=>{if(pointer!==e.pointerId)return;pointer=null;stop();});
   const cancelSpeechGesture=()=>{if(speechTurn){cancelMic();sync();report('已取消本次辨識，未送出。');}};
   for(const type of ['pointercancel','lostpointercapture'])hold.addEventListener(type,e=>{if(pointer===e.pointerId)cancelSpeechGesture();});
   hold.addEventListener('keydown',e=>{if(e.key==='Escape'){cancelSpeechGesture();return;}if(![' ','Enter'].includes(e.key)||e.repeat)return;e.preventDefault();begin();});
   hold.addEventListener('keyup',e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();if(pointer===null)stop();}});
   hold.addEventListener('blur',cancelSpeechGesture);
   const replay=btn('播放角色回覆',()=>{
     if(!replyCurrent())return;
     playPhoneMessage({...reply,target,active:replyCurrent,status:report});
   });
   const send=btn('送出這句話',async()=>{
     if(!ready()||speechTurn)return;
     const text=draft.input.value.trim();if(!text||text.length>1200)return;
     const previous=Chat.messages.at(-1)?.id,submitted=prefix+text,source=playbackSource(),grant=sharedSession(),shouldPlay=autoPlay.input.checked;
     stopSequence();busy=true;reply=null;answer.textContent='';sync();report('等待角色回覆…');
     sourceInput.value=submitted;sourceInput.dispatchEvent(new Event('input',{bubbles:true}));
     let turn;
     try{turn=await App.sendMessage();}catch(_){}
     // Failed story sends normally leave the recoverable composer draft.
     // Move back only our exact untouched call draft, never another user's text.
     if(same(current)&&document.getElementById('user-input')===sourceInput&&sourceInput.value===submitted&&valid()){
       sourceInput.value='';sourceInput.dispatchEvent(new Event('input',{bubbles:true}));
     }
     busy=false;if(!valid())return;
     const message=Chat.messages.at(-1);
     if(!turn?.complete||!turn.isCurrent?.()||message?.id!==turn.assistantId||message.id===previous||turn.playerText!==submitted){
       transcript.open=true;report('通話回合未完成；原逐字稿保留，請自行確認是否重送。');sync();return;
     }
     draft.input.value='';
     const patch=window.BAOPhoneStoryCore.restrictVoiceReply(message.phonePatch,{id:target.threadId,members:[target.senderId]});
     const rows=target.threadId?patch?.threads?.[0]?.messages:patch?.chat;
     const spoken=(rows||[]).map(m=>m.text).join('\n');
     if(!spoken||spoken.length>1200){report('角色未提供可播放的通話台詞，故事回合已保留。');sync();return;}
     reply={senderId:target.senderId,senderName:target.name,text:spoken,messageId:message.id,version:replyVersion(message),replayIdentity:['call',message.id,replyVersion(message)]};answer.textContent=spoken;
     report('角色已回覆。');sync();
     if(shouldPlay&&autoPlay.input.checked&&playbackSource()===source&&sharedSession()===grant)playPhoneMessage({...reply,target,active:replyCurrent,status:report});
   });
   draft.input.addEventListener('input',sync);micConsent.input.addEventListener('change',()=>{if(!micConsent.input.checked)cancelMic();sync();});
   autoSend.input.addEventListener('change',()=>{transcript.open=!autoSend.input.checked||!!draft.input.value.trim();});
   const hangup=btn('掛斷',()=>{if(!realtime?.hangup())finish();});hangup.className='yoru-call-hangup';
   const header=el('div');header.className='yoru-call-header';header.append(title);
   const settings=el('details');settings.append(el('summary','通話設定'),language.wrap,autoSend.wrap,autoPlay.wrap,el('p','逐字稿送往原故事模型，依原模型計費。掛斷停止錄音與播放，已送出的回合仍可能完成。未送出的逐字稿會捨棄。'));
   for(const choice of [micConsent,autoSend,autoPlay]){
     choice.wrap.classList.add('yoru-call-choice');choice.wrap.prepend(choice.input);
   }
   const initial=String(target.name||'角色').slice(0,1);
   const avatar=el('div',initial);avatar.className='yoru-call-avatar';avatar.setAttribute('aria-hidden','true');
   const url=window.BAOPhoneUICore?.media(portrait);
   if(url){
     const picture=el('img');picture.alt='';picture.addEventListener('error',()=>{avatar.textContent=initial;},{once:true});
     avatar.replaceChildren(picture);picture.src=url;
   }
   const transcript=el('details');transcript.className='yoru-call-transcript';transcript.append(el('summary','文字與通話紀錄'),draft.wrap);
   answer.className='yoru-call-answer';
   const controls=el('div');controls.className='yoru-call-actions';controls.append(send,replay,btn('停止播放',()=>{stopSequence();report('已停止播放。');}));
   transcript.append(controls,answer);
   const modeHint=el('p','輪流語音：按住說話，角色會逐句回覆。');modeHint.className='yoru-call-mode-hint';
   const legacy=el('div');legacy.className='yoru-call-legacy';legacy.append(status,modeHint,micConsent.wrap,hold,transcript,settings);
   if(!Recognition)legacy.append(el('p','此瀏覽器不支援語音辨識，仍可使用鍵盤語音輸入或直接打字。'));
   // Keep the end-call control outside the scrolling content. A focus/blur
   // during push-to-talk must not move its hit target under the pointer.
   const callBody=el('div');callBody.className='yoru-call-body';callBody.append(avatar,header);
   modal.append(callBody,hangup);
   realtime=window.BAOStoryRealtimeCallUI?.mount({host:callBody,legacy,target,context:realtimeContext,
     canSchedule:()=>!!window.BAONPCTimeline?.scheduleFromRecap&&Number.isSafeInteger(GameState.current?.worldClock?.tickMinutes)&&GameState.current.worldClock.tickMinutes>=0,
     canEnter:()=>ready()&&!speechTurn&&!draft.input.value.trim(),
     active:()=>valid()&&!busy&&!App.__requestPending&&draftClear()&&!sourceInput.value.trim()&&!window.BAOStoryImages?.hasDraft?.()&&!window.BAOStoryNativeTurn?.hasDraft?.(),
     anchor:historyAnchor,
     reviewAnchor:()=>JSON.stringify(Chat.messages.map(m=>[m.id,m.role,m.content,m.context_content||'',m.activeVariant||0,m.phonePatch||null])),
     onRecent:async()=>{
       if(!valid())return [];
       return window.BAOStoryRealtimeVoice?.recentRecaps(GameState.current.phoneCallRecaps,Chat.messages,target)||[];
     },
     onSave:async(record,reviewValid)=>{
       const R=window.BAOStoryRealtimeVoice,guard=window.BAOStorageWriteGuard,library=window.BAOStoryLibrary;
       const activeScope=()=>valid()&&reviewValid()&&!App.__requestPending&&!Chat.summarizing&&!window.BAOStoryMaintenanceLock?.has?.(GameState.current)
         &&!busy&&draftClear()&&!sourceInput.value.trim()&&!window.BAOStoryImages?.hasDraft?.()&&!window.BAOStoryNativeTurn?.hasDraft?.();
       if(!R||!guard?.whenIdle||!library||!current.storyId||!current.chapterId||!activeScope())return {ok:false,accepted:false,message:'目前故事或儲存範圍不可用，紀錄未提交。'};
       const owner=GameState.current;
       let accepted=false;
       try{
         const anchor=await R.recapAnchor(Chat.messages);
         if(!anchor||!activeScope()||GameState.current!==owner)return {ok:false,accepted:false,message:'故事已變更，紀錄未提交。'};
         const identity=(record.storyRecall||record.callSchedule)?R.callActorIdentity(realtimeContext(false)?.actor?.identity):null;
         if((record.storyRecall||record.callSchedule)&&!identity)return {ok:false,accepted:false,message:'角色身分無法確認，請取消故事召回或日程選項後保存。'};
         if(record.callSchedule&&JSON.stringify(identity)!==JSON.stringify(record.callSchedule.actor))return {ok:false,accepted:false,message:'日程人物已變更，紀錄未提交。'};
         const row=R.recapRecord({version:1,...record,threadId:target.threadId,senderId:target.senderId,after:anchor,...(record.storyRecall&&identity?{storyActor:identity}:{})});
         const prior=owner.phoneCallRecaps,next=R.appendRecap(prior,row);
         owner.phoneCallRecaps=next;
         let scheduled=null;
         if(row.callSchedule){
           try{scheduled=window.BAONPCTimeline?.scheduleFromRecap(row)||null;}catch(_){}
           if(!scheduled){
             if(prior===undefined)delete owner.phoneCallRecaps;else owner.phoneCallRecaps=prior;
             return {ok:false,accepted:false,message:'無法加入日程，請確認故事時間、角色及未完成日程容量，或清空日程欄位後保存。'};
           }
         }
         accepted=true;
         if(App.saveStory(false)===false||!await guard.whenIdle())return {ok:false,accepted,message:'紀錄仍保留於本頁，尚未確認寫入；請重試本機保存。'};
         if(!activeScope()||GameState.current!==owner)return {ok:false,accepted,message:'故事已切換，未確認本次保存結果。'};
         const stored=await library.reconstruct(current.storyId,current.chapterId);
         if(!activeScope()||GameState.current!==owner)return {ok:false,accepted,message:'故事已切換，未確認本次保存結果。'};
         const verified=R.recapRecords(stored?.state?.phoneCallRecaps).find(item=>item.id===row.id);
         if(JSON.stringify(verified)!==JSON.stringify(row))return {ok:false,accepted,message:'故事庫尚未核對到紀錄，請重試本機保存。'};
         if(scheduled&&!stored?.state?.npcTimeline?.schedules?.some(task=>JSON.stringify(task)===JSON.stringify(scheduled)))return {ok:false,accepted,message:'故事庫尚未核對到通話日程，請重試本機保存。'};
         return {ok:true,accepted,message:scheduled?'通話紀錄及待判定日程已確認保存到本機，未呼叫額外模型。':'通話紀錄已確認保存到本機，未呼叫額外模型。'};
       }catch(error){return {ok:false,accepted,message:accepted?'紀錄仍保留於本頁，尚未確認寫入；請重試本機保存。':String(error?.message||'無法保存通話紀錄。')};}
     },
     onDraft:text=>{
       if(!valid()||busy||App.__requestPending||!draftClear()||sourceInput.value.trim()||window.BAOStoryImages?.hasDraft?.()||window.BAOStoryNativeTurn?.hasDraft?.())return false;
       const marker=window.BAOPhoneStoryCore?.recapPrefix(target.threadId,target.senderId);
       if(!marker||typeof text!=='string'||!text.trim()||text.length>1200)return false;
       sourceInput.value=marker+text.trim();sourceInput.dispatchEvent(new Event('input',{bubbles:true}));
       finish();closePhone?.();sourceInput.focus();return true;
     },onEnter:()=>{cancelMic();stopSequence();reply=null;answer.textContent='';sync();},onExit:sync,onCallState:state=>{const label=state==='closed'?'返回':'掛斷';if(hangup.textContent!==label)hangup.textContent=label;}});
   callBody.append(legacy);
   settings.open=false;
   document.body.append(modal);active=modal;stopSequence();
   window.addEventListener('pagehide',finish);document.addEventListener('visibilitychange',hide);modal.addEventListener('cancel',e=>{e.preventDefault();finish();});modal.addEventListener('close',finish);
   watch=setInterval(()=>{if(!valid()){finish();return;}if(speechTurn&&!speechValid(speechTurn)){cancelMic();report('通話範圍已變更，未送出。');}if(reply&&!replyCurrent()&&!busy&&!speechTurn){reply=null;answer.textContent='';stopSequence();report('回覆已變更，請重新確認。');}sync();},250);sync();
   try{modal.showModal();}catch(_){finish();return;}
   window.BAOBackNavigation?.track(modal,finish);
   realtime?.dial();
 }
 let hostedPhoneCacheScope=null;
 const hostedPhoneCache=new Map(),hostedPhoneUncertain=new Set();
 function clearHostedPhoneCache(){hostedPhoneCache.clear();hostedPhoneUncertain.clear();hostedPhoneCacheScope=null;}
 function playHostedPhoneMessage({current,actor,line,target,replayIdentity,valid,report,onPlaybackState,playLocal}){
   const pilot=window.BAOCreditsPilot;
   if(!pilot?.hasAccountSession?.()||!replayIdentity||!current.storyId||!current.chapterId)return playLocal();
   const cacheScope=JSON.stringify([current.storyId,current.chapterId,String(current.card.id||current.card.name)]);
   if(hostedPhoneCacheScope!==cacheScope){clearHostedPhoneCache();hostedPhoneCacheScope=cacheScope;}
   const key=JSON.stringify([target.threadId||'',target.group?[...target.members].sort():target.senderId,actor.id,replayIdentity]);
   stopSequence();
   const seq={utterance:null,watch:null,timeout:null,controller:new AbortController(),audio:null,url:null,onPlaybackState};
   sequence=seq;onPlaybackState?.(true);
   const live=()=>sequence===seq&&same(current)&&inStory()&&!App.__requestPending&&valid()&&pilot.hasAccountSession();
   const finish=(message)=>{if(sequence===seq){stopSequence();if(valid())report(message);}};
   const fallback=()=>{if(live()){stopSequence();playLocal();}};
   seq.watch=setInterval(()=>{if(!live())stopSequence();},250);
   seq.timeout=setTimeout(()=>finish('語音請求已停止等待，請先核對燈火紀錄，不要重複生成。'),80000);
   const play=async blob=>{
     if(!live())return;
     clearTimeout(seq.timeout);seq.controller=null;
     seq.url=URL.createObjectURL(blob);const audio=new Audio(seq.url);seq.audio=audio;
     audio.onended=()=>finish('播放完成。');
     audio.onerror=()=>finish('無法播放已生成的語音；請核對燈火紀錄。');
     seq.timeout=setTimeout(()=>finish('播放已停止。'),180000);
     await audio.play();
     if(live())report('正在播放角色語音。');
   };
   void (async()=>{
     try{
       const cached=hostedPhoneCache.get(key);
       if(cached){await play(cached);return;}
       if(hostedPhoneUncertain.has(key)){finish('此語音已送出但結果未確認，請先核對燈火紀錄。');return;}
       report('正在確認可用的會員語音服務…');
       await pilot.refreshMediaAccess(seq.controller.signal);
       if(!live())return;
       const cardId=String(current.card.id||current.card.name),chosen=hostedRoleSelection(hostedCatalog(pilot),cardId,actor.id);
       if(!chosen){fallback();return;}
       if(!window.confirm('使用夜灣語音？\n這則訊息會送至夜灣查詢費用；確認燈火費用後才交給語音服務生成。取消則使用裝置聲音。')){fallback();return;}
       if(!live())return;
       const request={provider:chosen.model.provider,model:chosen.model.model,voice:chosen.voice,input:line};
       report('正在確認本次語音費用…');
       const quote=await pilot.mediaQuote('speech_generation',request,seq.controller.signal);
       if(!live())return;
       if(!pilot.confirmMedia(quote)){finish('已取消，未生成語音。');return;}
       if(!live())return;
       if(hostedPhoneUncertain.size>=32){finish('請先核對尚未確認的語音費用。');return;}
       rememberHostedRole(cardId,actor.id,chosen.model,chosen.voice);
       hostedPhoneUncertain.add(key);
       report('正在生成角色語音…');
       const result=await pilot.mediaExecute('speech_generation',request,quote,seq.controller.signal);
       if(!live())return;
       const a=result.audio;
       if(a?.mime!=='audio/mpeg'||typeof a.data!=='string'||a.data.length>Math.ceil(Core.TTS_MAX_BYTES/3)*4)throw Error('語音格式不符，請核對燈火紀錄。');
       const raw=atob(a.data);
       if(!raw.length||raw.length>Core.TTS_MAX_BYTES)throw Error('語音大小不符，請核對燈火紀錄。');
       const blob=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'audio/mpeg'});
       // Bounded local page cache; a replay never issues another paid request.
       if(blob.size>16*1024*1024)throw Error('音檔超出暫存限制，請核對燈火紀錄。');
       hostedPhoneCache.set(key,blob);hostedPhoneUncertain.delete(key);
       let bytes=[...hostedPhoneCache.values()].reduce((n,b)=>n+b.size,0);
       while(hostedPhoneCache.size>8||bytes>16*1024*1024){const oldest=hostedPhoneCache.keys().next().value;bytes-=hostedPhoneCache.get(oldest).size;hostedPhoneCache.delete(oldest);}
       const fee=result.usage?.charged_microusd;
       if(Number.isSafeInteger(fee))report('語音已生成，已消耗 '+(fee/1000).toLocaleString('zh-TW')+' 點燈火。');
       await play(blob);
     }catch(e){finish(e?.message||'語音未完成，請先核對燈火紀錄，不要重複生成。');}
   })();
   return ()=>{if(sequence===seq)stopSequence();};
 }
 function playPhoneMessage({senderId,senderName,text,target,active:valid,status,replayIdentity,deviceOnly=false,voiceMessage=false,onPlaybackState}){
   if(!inStory()||App.__requestPending||!valid?.())return;
   const current=scope(),cast=castFor(current),session=deviceOnly?current:sharedSession()||current;
   const report=t=>{if(valid())status?.(t);};
   const allowed=target.group?target.members:[target.senderId];
   const id=senderId||(!target.group?target.senderId:'');
   if(!id||!allowed.includes(id))return;
   let actor=cast.people.get(id);
   if(!actor&&!session.shared){
     const matches=[...cast.people.values()].filter(p=>p.name===(senderName||id));
     if(matches.length===1)actor=matches[0];
   }
   if(deviceOnly&&actor&&actor.name!==senderName)actor=null;
   if(!actor){report('找不到此角色的聲線設定。');window.BAOFeedback?.notify?.('找不到此角色的聲線設定。','error');return;}
   let line;try{line=Core.script(text);}catch(_){window.BAOFeedback?.notify?.('此訊息不適合直接朗讀。','error');return;}
   const playLocal=()=>{
     const profile=Core.profile(read()[Core.profileKey(cast.cardId,actor.id)]);
     if(session.shared&&!session.custom.voices.has(actor.id)){report('此角色未設定自訂聲線；請調整設定或切換裝置聲線。');return;}
     if(!session.shared&&Core.selectVoice(window.speechSynthesis?.getVoices?.()||[],profile)?.localService!==true){report('此角色沒有可用的本地聲線，請在角色語音設定中調整。');return;}
     const identity=replayIdentity?['phone',target.threadId,[...allowed].sort(),replayIdentity,Chat.messages.length,Core.storyVoiceSource(Chat.messages.at(-1))]:null;
     return playLines(session,[{speakerId:actor.id,text:line}],()=>same(current)&&inStory()&&!App.__requestPending&&valid()&&(!session.shared||(automatic===session&&sharedConfigCurrent(session))),report,identity,onPlaybackState);
   };
   if(voiceMessage&&!deviceOnly&&!session.shared&&!readCustom()[customStoreId(current)]&&!hasPersonalTTS()){
     return playHostedPhoneMessage({current,actor,line,target,replayIdentity,valid,report,onPlaybackState,playLocal});
   }
   return playLocal();
 }
 // Private device playback reuses the existing actor profiles and speech
 // lifecycle, but never inherits an external TTS grant for normal chats.
 function playPrivatePhoneVoice({row,active,status}){
   const current=scope();
   const matches=()=>window.BAOPhoneStoryCore?.revealedPhones(current.owner?.phoneUI).some(item=>
     item.kind==='voice'&&['ownerId','ownerName','id','text','time','quote','source'].every(k=>item[k]===row?.[k]));
   const valid=()=>Boolean(same(current)&&active?.()&&matches());
   if(!valid())return;
   return playPhoneMessage({senderId:row.ownerId,senderName:row.ownerName,text:row.text,
     target:{group:false,senderId:row.ownerId},active:valid,status,deviceOnly:true});
 }
 document.getElementById('chat-view')?.addEventListener('bao:phone-stage-visibility',()=>{cancelQuickInput();stopSequence();});
 window.addEventListener('storage',event=>{
   if(event.key===null||event.key==='yorubay:session'||event.key==='yorubay:session:active'){clearHostedPhoneCache();stopSequence();}
   if(event.key===CUSTOM_STORE){
   if(personalTTSKey&&!personalTTSMatches(readCustom().ttsService))revokePersonalTTS();
   if(automatic?.shared&&!sharedConfigCurrent(automatic))disableAutomatic();
 }});
 window.BAOStoryVoice=Object.freeze({open,openInput,openCall,mount,playPhoneMessage,playPrivatePhoneVoice,playbackSource,openPersonalSTT,closePersonalSTT,hasPersonalSTT,openPersonalTTS,closePersonalTTS,hasPersonalTTS,openSettings:settingsContext=>{if(inStory()&&!App.__requestPending&&(!settingsContext||settingsContext.active()))open({quickVoice:'settings',settingsContext});},stopPlayback:()=>{stopSequence();tell('已停止播放。');}});
})();

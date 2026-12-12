/* Opt-in phone events from the existing main-story response; never a second model request. */
(() => {
  'use strict';
  const Core = window.BAOPhoneStoryCore;
  if (!Core || !window.BAOPhoneUICore || typeof App === 'undefined' || typeof Chat === 'undefined' || window.BAOPhoneStoryBridge) return;
  const activePhone = () => window.BAOPhonePlayerCore?.resolve(App.activeCharacter?.phone_ui,window.GameState?.current)
    || (!window.BAOPhonePlayerCore ? window.BAOPhoneUICore.normalize(App.activeCharacter?.phone_ui) : null);
  const enabled = () => !!window.GameState?.current && !!activePhone();
  // Match UI and story reply validation to the same access-filtered identities.
  const inspectionDisplay=()=>{
    const state=window.GameState?.current;
    if(!state||!enabled())return null;
    return window.BAOPhoneInteractionCore?.forPrompt(Core.mergeDisplay(activePhone(),state.phoneUI),state.phoneInteractions)||null;
  };
  const inspectionOwners=()=>Core.inspectionOwners(inspectionDisplay());
  const callPatch=(patch,user)=>{
    if(!Core.isCall(user))return patch;
    // A reviewed past call is not a new phone action. No replayed phone patch.
    if(Core.isRecap(user))return null;
    const state=GameState.current,display=Core.mergeDisplay(activePhone(),state?.phoneUI);
    const scope=Core.callScope(user,display,id=>{
      const access=window.BAOPhoneInteractionCore?.access(display,state?.phoneInteractions,{app:'kakao',id});
      return !access || (access.exists&&!access.locked&&!access.hidden);
    });
    return scope?Core.restrictVoiceReply(patch,scope):null;
  };
  const scopedPresence=patch=>{
    if(!patch?.presence)return patch;
    const state=GameState.current,display=Core.mergeDisplay(activePhone(),state?.phoneUI);
    return Core.visiblePresence(patch,display,id=>{
      const access=window.BAOPhoneInteractionCore?.access(display,state?.phoneInteractions,{app:'kakao',id});
      return !!access&&access.exists&&!access.locked&&!access.hidden;
    });
  };
  const scheduleTargets=()=>{
    const state=GameState.current,display=Core.mergeDisplay(activePhone(),state?.phoneUI);
    const tick=state?.worldClock?.tickMinutes;
    const due=(window.BAONPCTimeline?.pendingContext?.()||[]).filter(task=>Number.isSafeInteger(tick)&&Number.isSafeInteger(task.due_minutes)&&task.due_minutes<=tick);
    return Core.scheduleTargets(display,due,state?.phoneUI,id=>{
      const access=window.BAOPhoneInteractionCore?.access(display,state?.phoneInteractions,{app:'kakao',id});
      return !!access&&access.exists&&!access.locked&&!access.hidden;
    });
  };
  const scopedActivity=(patch,user,prose,voiceScope,originalPatch)=>{
    const ordinary=user?.role==='user'&&!/^【(?:KakaoTalk|Instagram|X｜)/.test(String(user.content||'').trim())&&!voiceScope;
    let candidate=scopedPresence(patch);
    if(candidate?.igStories||candidate?.igPosts)candidate=Core.scopedIgStories(candidate,inspectionDisplay(),prose,ordinary,GameState.current?.phoneUI);
    if(candidate?.incomingCalls)candidate=Core.scopedIncomingCalls(candidate,inspectionDisplay(),prose,ordinary,GameState.current?.phoneUI);
    if(candidate?.missedIncoming)candidate=Core.scopedMissedIncoming(candidate,inspectionDisplay(),prose,ordinary,GameState.current?.phoneInteractions,originalPatch);
    if(candidate?.igNpcComments)candidate=voiceScope?Core.scopedIgNpcComments(candidate,inspectionDisplay(),prose,false,null):Core.scopedIgNpcComments(candidate,inspectionDisplay(),prose,ordinary,user,originalPatch);
    if(candidate?.revealedPhones||candidate?.privatePhoneUpdates||candidate?.privatePhoneAccess){
      const display=inspectionDisplay(),overlay=GameState.current?.phoneUI;
      candidate=Core.visibleRevealed(candidate,display,prose,ordinary,user,overlay);
      candidate=Core.visiblePrivateActivity(candidate,display,prose,ordinary,user,overlay);
    }
    if(!candidate?.scheduledMessages)return candidate;
    return Core.visibleScheduled(candidate,ordinary?scheduleTargets():[],prose);
  };
  const retainDM=(patch,user,originalPatch=null)=>{
    const state=GameState.current,display=Core.mergeDisplay(activePhone(),state?.phoneUI);
    return Core.withDMPlayerMessage(patch,user,display,id=>{
      const access=window.BAOPhoneInteractionCore?.access(display,state?.phoneInteractions,{app:'kakao',id});
      return !access||(access.exists&&!access.locked&&!access.hidden);
    },window.BAOPhonePlayerCore?.clockDisplay(display,state)?.time||'',originalPatch);
  };
  const originalAdd = Chat.add.bind(Chat);
  // Called by App only AFTER its in-flight story / message-signature guard.
  // Invalid, empty or non-phone updates leave the original prose untouched.
  Chat.add = function(role, content) {
    if (role !== 'assistant' || !enabled() || !window.GameState?.current ||
        this.messages.at(-1)?.role !== 'user') return originalAdd(role, content);
    const parsed = Core.extract(content,inspectionDisplay());
    const user=this.messages.at(-1);
    const source=Core.xPlayerIntent(user) ? Core.mergeDisplay(activePhone(),GameState.current.phoneUI) : null;
    const voiceScope=window.BAOStoryNativeTurn?.phoneReplyScope?.();
    const candidate=Core.isCall(user) ? callPatch(parsed.patch,user) : voiceScope ? Core.restrictVoiceReply(parsed.patch,voiceScope) : source?.apps.includes('x') ? Core.withXPlayerPost(parsed.patch,user,source.tweets,id=>{
      const access=window.BAOPhoneInteractionCore?.access(source,GameState.current.phoneInteractions,{app:'x',id});
      return !access || (access.exists && !access.locked && !access.hidden);
    },source.twitterHandle) : Core.xPlayerIntent(user)?.authorHandle
      ? Core.withXPlayerPost(parsed.patch,user,[],()=>false)
      : parsed.patch;
    const scoped=scopedActivity(candidate,user,parsed.text,voiceScope);
    const retained=voiceScope?scoped:retainDM(scoped,user);
    const ordinary=user?.role==='user'&&!/^【(?:KakaoTalk|Instagram|X｜)/.test(String(user.content||'').trim())&&!voiceScope;
    const friendPatch=voiceScope?retained:Core.scopedFriendActivity(retained,Core.mergeDisplay(activePhone(),GameState.current?.phoneUI),parsed.text,ordinary,user,GameState.current?.phoneUI);
    const patch=voiceScope?friendPatch:Core.withIgComment(friendPatch,user,inspectionDisplay());
    const message = originalAdd(role, parsed.text);
    if (patch) {
      message.phonePatch = patch;
      Core.apply(GameState.current, patch, message.id);
    }
    // Prose can advance without a phone patch. Keep the existing reader link
    // informed of every accepted turn, never infer messages from narration.
    window.BAOPhoneUI?.refreshFromState?.();
    return message;
  };
  const oldRender = App.renderStoryMessage.bind(App);
  const userDisplayText=content=>{
    if(!enabled())return content;
    const action=/^【(KakaoTalk|Instagram|X)｜[^】\r\n]+】([\s\S]*)$/.exec(String(content||''));
    return action ? action[1]+'：'+action[2].replace(/（這段(?:群聊|私訊)之前已收到照片：[^\n]*）$/,'') : content;
  };
  App.renderStoryMessage = function(content, role='assistant', greeting=false, ...rest) {
    // Keep routing/recipient evidence in saved history and model requests,
    // while the reader sees the player's actual message, including old saves.
    if(role==='user')return oldRender(userDisplayText(content),role,greeting,...rest);
    const clean = enabled() && role === 'assistant' && !greeting
      ? Core.extract(content).text : content;
    return oldRender(clean, role, greeting, ...rest);
  };
  // The prompt builder selects the actual history before building the system
  // prompt. Scope this evidence to its synchronous build only, not all saves.
  let promptHistory=null;
  const withRequestContext=(history,build)=>{
    const prior=promptHistory;
    promptHistory=Array.isArray(history)?history:null;
    try{return build();}finally{promptHistory=prior;}
  };
  const coveredPhoneRows=(history,display,state)=>{
    const covered=new Set(),player=window.BAOPhonePlayerCore;
    if(!player||!display||!Array.isArray(history))return covered;
    const rows=(patch,id)=>id?(patch?.threads||[]).find(t=>t.id===id)?.messages||[]:patch?.chat||[];
    const quoteIn=(body,text)=>body===text||body.length>=4&&['「'+body+'」','『'+body+'』','“'+body+'”','"'+body+'"'].some(q=>text.includes(q));
    let previous=null;
    for(const message of history){
      if(message?.role==='user'){previous=message;continue;}
      if(message?.role!=='assistant')continue;
      const selected=message.variants?.[message.activeVariant||0];
      const patch=Core.normalizePatch(selected?selected.phonePatch:message.phonePatch);
      const outgoing=previous&&patch?Core.withDMPlayerMessage(null,previous,display,()=>true,'',patch):null;
      previous=null;
      if(!patch)continue;
      const ids=['',...(patch.threads||[]).map(t=>t.id)];
      for(const id of ids){
        const current=rows(state?.phoneUI,id);
        const represented=rows(outgoing,id);
        for(const row of rows(patch,id)){
          const key=player.messageKey(id,row);
          if(!current.some(item=>player.messageKey(id,item)===key))continue;
          if(row.from==='me'){
            if(represented.some(item=>player.messageKey(id,item)===key))covered.add(key);
          }else if(row.text&&quoteIn(row.text,String(message.content||'')))covered.add(key);
        }
      }
    }
    return covered;
  };
  if (typeof App.wrapBuildSystemPrompt === 'function') {
    App.wrapBuildSystemPrompt('phone-ui:optional-event-contract', function(next,...args) {
      const text=next(...args);
      if (!enabled()) return text;
      const state=GameState.current,display=Core.mergeDisplay(activePhone(),state?.phoneUI);
      const detail=window.BAOPhonePlayerCore?.ownerDescription(state,App.activeCharacter?.phone_ui,display,coveredPhoneRows(promptHistory,display,state)) || '';
      // Phone contract is stable; the story owner's editable identity is a
      // dynamic prompt-cache partition rather than part of the stable prefix.
      const targets=scheduleTargets();
      const visible=window.BAOPhoneInteractionCore?.forPrompt(display,state?.phoneInteractions);
      const observed=Core.revealedIndex(state?.phoneUI,visible);
      return text + '\n\n' + Core.PROMPT + (display?.apps.includes('instagram')?'\n'+Core.IG_PROMPT+'\n'+Core.IG_POST_PROMPT:'') + (display?.apps.includes('kakao')?'\n'+Core.FRIEND_PROMPT:'') + (display?.apps.includes('phone')&&display.apps.includes('kakao')?'\n'+Core.INCOMING_PROMPT:'') +
        (detail ? '\n\n【本輪人物覆寫】\n'+detail : '')+
        (targets.length?'\n\n【可引用的日程手機活動】（僅 ID 對應，非事件已發生）\n'+JSON.stringify(targets.map(({actor,...row})=>row)):'')+
        (observed.length?'\n\n【已查看角色手機紀錄索引】（僅 ID，非持續查看權限）\n'+JSON.stringify(observed):'');
    });
  }
  // Rebuild only from stored, selected reply evidence. The status model must
  // never invent messages, photos or calls to make a phone page look current.
  const rebuildFromHistory = (owner, messages) => {
    if (owner !== window.GameState?.current || !enabled()) return { applied: false, unconfirmed: false };
    const entries = (messages || []).filter(message => message?.role === 'assistant').flatMap(message => {
      const selected = Array.isArray(message.variants) && message.variants.length ? message.variants[message.activeVariant || 0] : null;
      const patch = Core.normalizePatch(selected ? selected.phonePatch : message.phonePatch);
      return patch ? [{ message, patch }] : [];
    });
    if (!entries.length) return { applied: false, unconfirmed: Boolean(owner.phoneUI) };
    const base = entries[0].message.revisionBase?.state;
    if (!base || base.phoneUI && base.phoneUI.version !== 1) return { applied: false, unconfirmed: true };
    const covered = new Set([...(base.phoneUI?.seenIds || []), ...entries.map(entry => entry.message.id)]);
    if ((owner.phoneUI?.seenIds || []).some(id => !covered.has(id))) return { applied: false, unconfirmed: true };
    const shadow = { phoneUI: base.phoneUI ? structuredClone(base.phoneUI) : Core.empty() };
    for (const { message, patch } of entries) Core.apply(shadow, patch, message.id);
    const previousNotices=Core.notifications(owner.phoneUI);
    const read = new Map(previousNotices.map(item => [item.id, item.read]));
    // A regenerated publication can keep its event ID while changing its
    // content, author, audience or photo description. Reading the old
    // version is not evidence that the replacement has been read.
    const publicationKeys=overlay=>new Map([
      ...window.BAOPhoneUICore.normalizeIgStories(overlay?.igStories).map(row=>[row.id,JSON.stringify(row)]),
      ...window.BAOPhoneUICore.normalizeIgPosts(overlay?.igPosts).map(row=>['post:'+row.id,JSON.stringify(row)])
    ]);
    const oldPublications=publicationKeys(owner.phoneUI);
    const rebuiltPublications=publicationKeys(shadow.phoneUI);
    const legacyX=new Map(previousNotices.filter(item=>item.app==='x'&&!item.targetId).map(item=>[item.id,item]));
    const retainedLegacy=new Set();
    shadow.phoneUI.notifications=(shadow.phoneUI.notifications||[]).flatMap(item=>{
      // Opening an older generic feed notice never proved that an individual
      // post was read. Keep that notice generic on history reconstruction.
      const legacyId=item.app==='x'&&item.targetId?item.id.slice(0,-item.targetId.length):'';
      if(legacyX.has(legacyId)){
        if(retainedLegacy.has(legacyId))return [];
        retainedLegacy.add(legacyId);return [legacyX.get(legacyId)];
      }
      const previousRead=read.has(item.id)?read.get(item.id):item.read;
      const replacedPublication=item.app==='instagram'&&item.targetId&&read.has(item.id)&&
        (!oldPublications.has(item.targetId)||oldPublications.get(item.targetId)!==rebuiltPublications.get(item.targetId));
      return [{...item,read:replacedPublication?false:previousRead}];
    });
    owner.phoneUI = shadow.phoneUI;
    return { applied: true, unconfirmed: false };
  };
  window.BAOPhoneStoryBridge = Object.freeze({enabled, userDisplayText, inspectionOwners, withRequestContext, coveredPhoneRows, rebuildFromHistory, extractRevision: (content,user,originalPatch) => {
    if(!enabled())return {text:String(content||''),patch:null};
    const parsed=Core.extract(content,inspectionDisplay());
    const preceding=user===undefined?Chat.messages.slice().reverse().find(m=>m.role==='user'):user;
    const candidate=Core.retainXPlayerPost(callPatch(parsed.patch,preceding),preceding,originalPatch);
    const voiceScope=window.BAOStoryNativeTurn?.phoneReplyScope?.();
    const scoped=scopedActivity(candidate,preceding,parsed.text,voiceScope,originalPatch??{});
    const retained=voiceScope?scoped:retainDM(scoped,preceding,originalPatch);
    const ordinary=preceding?.role==='user'&&!/^【(?:KakaoTalk|Instagram|X｜)/.test(String(preceding.content||'').trim())&&!voiceScope;
    const friendPatch=voiceScope?retained:Core.scopedFriendActivity(retained,Core.mergeDisplay(activePhone(),GameState.current?.phoneUI),parsed.text,ordinary,preceding,GameState.current?.phoneUI,originalPatch??{});
    return {...parsed,patch:voiceScope?friendPatch:Core.withIgComment(friendPatch,preceding,inspectionDisplay(),originalPatch??{})};
  }});
})();

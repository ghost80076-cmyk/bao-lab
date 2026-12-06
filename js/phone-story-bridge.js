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
  const scopedActivity=(patch,user,prose,voiceScope)=>{
    const ordinary=user?.role==='user'&&!/^【(?:KakaoTalk|Instagram|X｜)/.test(String(user.content||'').trim())&&!voiceScope;
    let candidate=scopedPresence(patch);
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
    const parsed = Core.extract(content);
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
    const patch=voiceScope?scoped:retainDM(scoped,user);
    const message = originalAdd(role, parsed.text);
    if (patch) {
      message.phonePatch = patch;
      Core.apply(GameState.current, patch, message.id);
      window.BAOPhoneUI?.refreshFromState?.();
    }
    return message;
  };
  const oldRender = App.renderStoryMessage.bind(App);
  App.renderStoryMessage = function(content, role='assistant', greeting=false, ...rest) {
    const clean = enabled() && role === 'assistant' && !greeting
      ? Core.extract(content).text : content;
    return oldRender(clean, role, greeting, ...rest);
  };
  if (typeof App.wrapBuildSystemPrompt === 'function') {
    App.wrapBuildSystemPrompt('phone-ui:optional-event-contract', function(next,...args) {
      const text=next(...args);
      if (!enabled()) return text;
      const detail=window.BAOPhonePlayerCore?.ownerDescription(GameState.current,App.activeCharacter?.phone_ui,Core.mergeDisplay(activePhone(),GameState.current.phoneUI)) || '';
      // Phone contract is stable; the story owner's editable identity is a
      // dynamic prompt-cache partition rather than part of the stable prefix.
      const targets=scheduleTargets();
      const state=GameState.current,display=Core.mergeDisplay(activePhone(),state?.phoneUI);
      const visible=window.BAOPhoneInteractionCore?.forPrompt(display,state?.phoneInteractions);
      const observed=Core.revealedIndex(state?.phoneUI,visible);
      return text + '\n\n' + Core.PROMPT +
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
      return [{...item,read:read.has(item.id)?read.get(item.id):item.read}];
    });
    owner.phoneUI = shadow.phoneUI;
    return { applied: true, unconfirmed: false };
  };
  // The cache assembler supplies exactly the history it is about to send.
  // Replace only our complete, uniquely identified snapshot, not author prose.
  const deduplicateContext=(section,context)=>{
    if(!enabled()||!section||!Array.isArray(context))return section;
    const state=GameState.current,display=Core.mergeDisplay(activePhone(),state.phoneUI);
    const Player=window.BAOPhonePlayerCore;
    if(typeof Player?.contextSnapshot!=='function')return section;
    const original=Player.contextSnapshot(state,App.activeCharacter?.phone_ui,display);
    if(!original||section.split(original).length!==2)return section;
    const reduced=Player.contextSnapshot(state,App.activeCharacter?.phone_ui,display,context);
    return section.replace(original,()=>reduced);
  };
  window.BAOPhoneStoryBridge = Object.freeze({enabled, inspectionOwners, rebuildFromHistory, deduplicateContext, extractRevision: (content,user,originalPatch) => {
    if(!enabled())return {text:String(content||''),patch:null};
    const parsed=Core.extract(content);
    const preceding=user===undefined?Chat.messages.slice().reverse().find(m=>m.role==='user'):user;
    const candidate=Core.retainXPlayerPost(callPatch(parsed.patch,preceding),preceding,originalPatch);
    const voiceScope=window.BAOStoryNativeTurn?.phoneReplyScope?.();
    const scoped=scopedActivity(candidate,preceding,parsed.text,voiceScope);
    return {...parsed,patch:voiceScope?scoped:retainDM(scoped,preceding,originalPatch)};
  }});
})();

/* YoruBay phone surface. Optional story presentation, not a separate simulation engine. */
(() => {
  'use strict';
  const Core = window.BAOPhoneUICore;
  const Puzzles = window.BAOPhoneInteractionCore;
  if (!Core || typeof App === 'undefined' || window.BAOPhoneUI) return;
  let dmPhotos=null, xPhotosCleanup=()=>{}, voicePanel=null, phoneSending=false;
  let imageCollectionCleanup = () => {};
  let root = null, screen = null, config = null, page = 'lock', subpage = '';
  let clock = null, callTimer = null, callStart = 0, messageTimers = [], messageFade = null;
  let audio = null, trackIndex = -1, playing = false, position = 0, expanded = false, shuffle = false, loop = false;
  const backgroundInert = new Map();
  let prevFocus = null, selfDragging = null, activeThread = '';
  let ownerState=null, ownerCharacter=null, eventNotice='';
  // Reading positions and drafts are local to the current story and exact recipient set.
  // Never serialize it into story state or carry it across chapters/works.
  const readingPositions=new Map();
  const textDrafts=new Map();
  let cacheState=null,cacheCharacter=null;
  let resumeChat=null,storyReadSignature='';
  const storySignature=()=>{
    const last=Chat.messages.filter(row=>row.role==='assistant'&&String(row.content||'').trim()).at(-1);
    return last?JSON.stringify([last.id,last.content]):'';
  };
  const sessionScope=(source=config)=>{
    const refs=window.BAOStoryLibrary?.refs?.()||{};
    return JSON.stringify([refs.storyId,refs.chapterId,source?.userName]);
  };
  function resumableChat(source=config){
    if(!resumeChat||cacheState!==window.GameState?.current||cacheCharacter!==App.activeCharacter||resumeChat.scope!==sessionScope(source))return null;
    const target=chatPhotoTarget(source,resumeChat.id,window.GameState?.current);
    return target&&target.key===resumeChat.key&&target.prefix===resumeChat.prefix?target:null;
  }
  function updateStoryLink(){
    const dismiss=root?.querySelector('.bp-close');
    if(!dismiss)return;
    const signature=storySignature();
    const fresh=!!signature&&signature!==storyReadSignature;
    root.classList.toggle('bp-story-unread',fresh);
    dismiss.textContent=fresh?'閱讀新正文':'×';
    dismiss.setAttribute('aria-label',fresh?'閱讀新正文':'關閉手機');
    dismiss.title=fresh?'故事有新進展':'關閉手機';
  }
  function readStory(){
    storyReadSignature=storySignature();
    close();
    // The existing reader owns rendering (including author HTML and regex).
    // Jump to the beginning of the accepted reply, without making a copy.
    const reply=[...document.querySelectorAll('#chat-stream .message.assistant')].at(-1);
    if(reply){reply.tabIndex=-1;reply.focus({preventScroll:true});reply.scrollIntoView({block:'start',behavior:'instant'});}
  }
  function rememberDrafts(){
    root?.querySelectorAll('textarea[data-phone-draft-key]').forEach(input=>{
      const key=input.dataset.phoneDraftKey;
      const anonymous=input.form?.elements.namedItem('anonymous')?.checked===true;
      const previous=textDrafts.get(key);
      if(input.value||anonymous){
        if(previous?.text!==input.value||previous?.anonymous!==anonymous)textDrafts.set(key,{text:input.value,anonymous});
      }else textDrafts.delete(key);
    });
    while(textDrafts.size>31)textDrafts.delete(textDrafts.keys().next().value);
  }
  let readingThread=null;
  const HISTORY_PAGE_SIZE=50;
  let previousView='', revealedKind='', xAccountReturn='', inspectionReturn='';
  let xDraftScope='';
  function rememberReading(){
    const view=readingThread;readingThread=null;
    view?.cleanup?.();
    if(!view?.node.isConnected||!view.key)return;
    const thread=view.node;
    const max=Math.max(0,thread.scrollHeight-thread.clientHeight);
    readingPositions.delete(view.key);
    readingPositions.set(view.key,{top:thread.scrollTop,bottom:max-thread.scrollTop<=24,start:view.start,count:view.count,heights:view.heights,fullHistory:view.fullHistory});
    while(readingPositions.size>31)readingPositions.delete(readingPositions.keys().next().value);
  }
  function restoreReading(){
    const view=readingThread;
    if(!view?.node.isConnected)return;
    const previous=view.key?readingPositions.get(view.key):null;
    const thread=view.node;
    view.layout?.();
    thread.scrollTop=previous&&!previous.bottom?previous.top:thread.scrollHeight;
  }
  const itemsFor = app => Puzzles?.visibleItems(config,ownerState?.phoneInteractions,app) || config[app==='kakao'?'threads':app];
  const accessFor = target => Puzzles?.access(config,ownerState?.phoneInteractions,target) || {exists:true,locked:false,hidden:false};
  const selectedThread = () => config.threads.find(item => item.id === activeThread);
  const threadName = thread => thread?.name || thread?.participants.map(id => config.contacts.find(c => c.id === id)?.name || id).join('、') || displayName();
  const $ = (tag, cls = '', value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value !== undefined) node.textContent = String(value ?? '');
    return node;
  };
  const add = (parent, ...children) => { children.filter(Boolean).forEach(child => parent.append(child)); return parent; };
  const button = (label, action, cls = '') => {
    const el = $('button', cls, label);
    el.type = 'button'; el.dataset.phoneAction = action; return el;
  };
  const image = (src, cls, fallback = '♪') => {
    const url = Core.media(src);
    if (!url) return $('div', cls + ' bp-image-fallback', fallback);
    const el = $('img', cls); el.src = url; el.alt = ''; el.loading = 'lazy'; el.addEventListener('error', () => el.replaceWith($('div', cls + ' bp-image-fallback', fallback)), {once:true}); return el;
  };
  const displayName = () => config.contactName || config.instagram.callerName || '聯絡人';
  // A configured phone owner is not necessarily the player. Never borrow
  // the incoming video caller's portrait for the owner's own profile.
  const ownerName = () => config.userName.trim();
  function ownerAvatar() {
    const persona=ownerState?.config?.persona;
    const name=ownerName();
    if(!name)return '';
    if(name!==String(persona?.name||'').trim())return contactAvatar(name,true);
    if(config.contacts.some(contact=>contact.name.trim()===name) ||
      config.contactName.trim()===name || config.instagram.callerName.trim()===name)return '';
    const actor=(window.BAOAvatarChat?.people?.()||[]).find(item=>item.id==='player'&&item.name===name);
    return Core.media(actor?.avatar||persona?.avatar);
  }
  function contactAvatar(contactName=displayName(),forOwner=false) {
    const name=String(contactName||'').trim();
    if(!name || !forOwner&&name===ownerName())return '';
    const matches=config.contacts.filter(contact=>contact.name.trim()===name);
    if(matches.length>1)return '';
    if(matches.length===1 && matches[0].avatar)return matches[0].avatar;
    if(config.instagram.callerName.trim()===name&&config.instagram.avatar)return config.instagram.avatar;
    const actors=(window.BAOAvatarChat?.people?.()||[]).filter(actor=>actor.id!=='player'&&(actor.name===name||actor.aliases?.includes(name)));
    return actors.length===1?Core.media(actors[0].avatar):'';
  }
  const phoneSource = () => {
    const state = window.GameState?.current;
    if (!state || !App.activeCharacter) return null;
    const source = window.BAOPhonePlayerCore?.resolve(App.activeCharacter.phone_ui, state)
      || (!window.BAOPhonePlayerCore ? Core.normalize(App.activeCharacter.phone_ui) : null);
    if (!source) return null;
    const extra = state.modules?.phone_ui;
    const dynamic = state.phoneUI;
    const combine = value => window.BAOPhoneStoryCore?.mergeDisplay(value, dynamic) || Core.normalize(value);
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      return combine({ ...source, ...extra, interactions:source.interactions, weather: { ...source.weather, ...extra.weather },
        instagram: { ...source.instagram, ...extra.instagram }, spotify: { ...source.spotify, ...extra.spotify } });
    }
    return combine(source);
  };
  // Resolve the same target for mounting, initial send and a retry after the
  // Phone overlay has closed. Do not depend on mutable overlay navigation.
  function chatPhotoTarget(source,threadId,state) {
    if(!source?.apps.includes('kakao'))return null;
    const thread=threadId ? source.threads.find(t=>t.id===threadId) : null;
    if(threadId){
      const access=Puzzles?.access(source,state?.phoneInteractions,{app:'kakao',id:threadId});
      if(!thread || access?.locked || access?.hidden)return null;
    }
    const name=thread?.name || thread?.participants.map(id=>source.contacts.find(c=>c.id===id)?.name || id).join('、') || source.contactName || source.instagram.callerName || '聯絡人';
    if(thread?.participants.length>1)return window.BAOPhoneStoryCore?.groupPhotoTarget(thread,name,source.contacts);
    if(thread ? thread.participants.length!==1 : !source.contactName)return null;
    const senderId=thread?.participants[0] || name;
    return {threadId,name,senderId,prefix:'【KakaoTalk｜對 '+name+' 發送訊息'+(threadId?'｜聊天室 ID：'+threadId:'')+'】',key:JSON.stringify([threadId,senderId])};
  }
  function updateContactPresence(node,source,state,threadId){
    if(!node)return;
    const target=chatPhotoTarget(source,threadId,state);
    const label=window.BAOPhoneStoryCore?.contactPresence(state?.phoneUI,target)||'';
    node.hidden=!label;
    node.textContent=label?'最近公開狀態：'+label:'';
  }
  const igStoriesFor=(source,state)=>source&&(!source.interactions||!Puzzles?.validate(source).length)
    ?Core.visibleIgStories(Puzzles?.forPrompt(source,state?.phoneInteractions)||source):[];
  const igPostsFor=(source,state)=>source&&(!source.interactions||!Puzzles?.validate(source).length)
    ?Core.visibleIgPosts(Puzzles?.forPrompt(source,state?.phoneInteractions)||source):[];
  const incomingFor=(source,state)=>source&&(!source.interactions||!Puzzles?.validate(source).length)?Core.visibleIncomingCalls(Puzzles?.forPrompt(source,state?.phoneInteractions)||source):[];
  const incomingChoice=(source,state,id)=>Puzzles?.incomingChoices(source,state?.phoneInteractions).find(row=>row.id===id)?.choice||(Core.visibleMissedIncoming(Puzzles?.forPrompt(source,state?.phoneInteractions)||source).some(row=>row.id===id)?'missed':'');
  const noticesFor = (source, state) => (window.BAOPhoneStoryCore?.notifications?.(state?.phoneUI) || []).filter(item => {
    if (!source?.apps.includes(item.app)) return false;
    if (!item.targetId) return true;
    if(item.app==='phone'&&item.targetId.startsWith('incoming:'))return incomingFor(source,state).some(row=>{
      const choice=incomingChoice(source,state,row.id);
      return 'incoming:'+row.id===item.targetId&&(!choice||choice==='missed'&&item.label==='未接來電');
    });
    if(item.app==='kakao'&&item.targetId.startsWith('friend-request:')&&Core.visibleFriendRequests(source).some(row=>'friend-request:'+row.id===item.targetId))return true;
    if(item.app==='instagram')return item.targetId.startsWith('post:')?igPostsFor(source,state).some(row=>'post:'+row.id===item.targetId):igStoriesFor(source,state).some(row=>row.id===item.targetId);
    const access=Puzzles?.access(source,state?.phoneInteractions,{app:item.app,id:item.targetId});
    return !access || (access.exists && !access.hidden);
  });
  const currentNotices = () => noticesFor(config,ownerState);
  function markNotices(predicate) {
    if (ownerState !== window.GameState?.current || ownerCharacter !== App.activeCharacter || App.__requestPending) return false;
    const before=ownerState.phoneUI;
    const items=window.BAOPhoneStoryCore?.notifications?.(before) || [];
    if (!items.some(item=>!item.read && predicate(item))) return true;
    ownerState.phoneUI={...before,notifications:items.map(item=>predicate(item)?{...item,read:true}:item)};
    try { if(App.saveStory(false)===false)throw new Error('save'); }
    catch (_) { ownerState.phoneUI=before; window.BAOFeedback?.notify?.('故事儲存失敗，這次已讀狀態沒有保存。','error');return false; }
    makeLauncher();return true;
  }
  function renderNotices(parent,{preview=false}={}) {
    const items=currentNotices().filter(item=>!item.read);
    if (!items.length) return;
    const section=preview?parent:$('section','bp-notifications');
    if(!preview){
      section.setAttribute('aria-label','手機新動態');
      section.append($('strong','','新動態 · '+items.length));
    }
    (preview?items.slice(-1):page==='notifications'?items:items.slice(-6)).slice().reverse().forEach(item=>{
      const request=item.app==='kakao'&&Core.visibleFriendRequests(config).some(row=>'friend-request:'+row.id===item.targetId);
      const locked=!request&&item.app!=='instagram' && item.app!=='phone' && item.targetId && accessFor({app:item.app,id:item.targetId}).locked;
      const entry=button('','notice:'+item.id,'bp-notification'+(preview?' bp-home-preview':''));
      const icon=$('span','bp-notification-icon');icon.append(storyHomeIcon(locked?'lock':Object.hasOwn(homeIconPaths,item.app)?item.app:'bell'));
      const missed=item.app==='phone'&&item.label==='未接來電'?incomingFor(config,ownerState).find(row=>'incoming:'+row.id===item.targetId):null;
      // Only already-visible public publications may identify their publisher
      // on the lock screen. Never expose the publication body or selected audience.
      const publication=item.app==='instagram'&&item.label==='有新的限時動態'
        ?igStoriesFor(config,ownerState).find(row=>row.id===item.targetId&&row.visibility==='public')
        :item.app==='instagram'&&item.label==='有新的 Instagram 貼文'
          ?igPostsFor(config,ownerState).find(row=>'post:'+row.id===item.targetId&&row.visibility==='public'):null;
      const thread=item.app==='kakao'&&config.threads.find(t=>t.id===item.targetId);
      const sender=item.senderId&&config.contacts.find(c=>c.id===item.senderId&&(!thread||thread.participants.includes(c.id)))?.name;
      const chatName=thread?(thread.name||thread.participants.map(id=>config.contacts.find(c=>c.id===id)?.name).filter(Boolean).join('、')||'聊天室'):displayName();
      const chatLabel=item.app==='kakao'&&item.label.startsWith('傳來')
        ?(sender||chatName)+item.label:item.label;
      const label=locked?'有一項鎖定內容更新':missed?missed.authorName+' 未接來電':publication?publication.authorName+' '+item.label:chatLabel;
      add(entry,icon,$('span','bp-notification-copy',label));section.append(entry);
    });
    if(!preview)parent.append(section);
  }
  function openNotice(id) {
    const item=currentNotices().find(item=>item.id===id);
    if(!item)return;
    if(item.app==='phone'&&item.targetId.startsWith('incoming:'))return openIncoming(item.targetId.slice(9));
    if(item.app==='instagram'&&item.targetId){if(item.targetId.startsWith('post:'))openIgPost(item.targetId.slice(5));else openIgStory(item.targetId);return;}
    if(item.app==='kakao'&&Core.visibleFriendRequests(config).some(row=>'friend-request:'+row.id===item.targetId)){openFriendRequest(item.targetId.slice(15));return;}
    if(item.targetId){enterTarget(item.app,item.targetId);return;}
    if(!markNotices(notice=>notice.app===item.app && !notice.targetId))return;
    clearTimers();stopMedia();page=item.app;subpage='';
    if(item.app==='kakao'){activeThread='';subpage='chat';}
    render();
  }
  function emptyState(area,title,copy) {
    const box=$('section','bp-empty');
    add(box,$('h3','',title),$('p','bp-muted',copy),button('回到故事繼續','return-story','bp-empty-action'));
    area.append(box);
  }
  const visible = () => !!phoneSource();
  const notifyStageVisibility = open => {
    document.getElementById('chat-view')?.dispatchEvent(new CustomEvent(
      'bao:phone-stage-visibility',
      { detail:{ open:Boolean(open) } }
    ));
  };
  function updateLauncher(launch, unread) {
    const count = String(unread);
    const resume=resumableChat(phoneSource());
    const label = (resume?'返回'+resume.name+'的聊天室':'開啟作品手機介面') + (unread ? '，' + count + ' 則新動態' : '');
    launch.dataset.unread = count;
    launch.setAttribute('aria-label', label);
    launch.title = label;
    if (launch.querySelector('.bp-launch-icon') && launch.dataset.renderedLabel === label) return;
    launch.dataset.renderedLabel = label;
    const icon = document.createElement('span');
    icon.className = 'bp-launch-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '📱';
    const text = document.createElement('span');
    text.className = 'bp-launch-label';
    text.textContent = (resume?'返回聊天室':'手機介面') + (unread ? ' · ' + count + ' 則新動態' : '');
    const badge = document.createElement('span');
    badge.className = 'bp-launch-unread';
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = unread > 99 ? '99+' : count;
    badge.hidden = !unread;
    launch.replaceChildren(icon, text, badge);
  }
  function makeLauncher() {
    if(root && (ownerState!==window.GameState?.current || ownerCharacter!==App.activeCharacter))close();
    const existing = document.getElementById('bao-phone-launch');
    const enabled = visible() && document.getElementById('chat-view')?.classList.contains('active');
    if (!enabled) { existing?.remove(); if (root) close(); return; }
    const source=phoneSource();
    const unread=noticesFor(source,window.GameState?.current).filter(item=>!item.read).length;
    if (existing) { updateLauncher(existing, unread); return; }
    const main = document.querySelector('#chat-view .chat-main');
    if (!main) return;
    const launch = button('', 'launch', 'bao-phone-launch secondary');
    launch.id = 'bao-phone-launch';
    updateLauncher(launch, unread);
    launch.addEventListener('click', open);
    const host = main.querySelector('.chat-topline') || main;
    host.prepend(launch);
  }
  function commitOpen(target,password,status) {
    if(!Puzzles)return true;
    const hasRules=!!config.interactions;
    const fail=text=>{if(status)status.textContent=text;else window.BAOFeedback?.notify?.(text,'error');return false;};
    if(ownerState!==window.GameState?.current || ownerCharacter!==App.activeCharacter)return fail('故事已切換，請重新開啟手機。');
    if(App.__requestPending)return fail('故事仍在回覆中，請稍後再操作機關。');
    const result=Puzzles.open(config,ownerState.phoneInteractions,target,password);
    if(!result.ok)return fail(result.error);
    if(!result.changed)return true;
    const had=Object.prototype.hasOwnProperty.call(ownerState,'phoneInteractions'),before=ownerState.phoneInteractions;
    ownerState.phoneInteractions=result.progress;
    try {
      if(App.saveStory(false)===false)throw new Error('save');
    } catch (_) {
      if(had)ownerState.phoneInteractions=before;else delete ownerState.phoneInteractions;
      if(hasRules || target.app==='x')return fail('故事儲存失敗，這次已讀與解鎖沒有生效，請重試。');
      return true;
    }
    eventNotice=result.notifications.join('；');
    return true;
  }
  function enterTarget(app,id) {
    const target={app,id},access=accessFor(target);
    if(!access.exists || access.hidden)return;
    if(!access.locked && !commitOpen(target))return;
    if(!access.locked && !markNotices(item=>item.app===app && item.targetId===id))return;
    page=app;
    if(app==='kakao'){activeThread=id;subpage='chat';}
    else if(app==='x'){xAccountReturn='';subpage='post:'+id;}
    else subpage=id;
    render();
  }
  function renderGate(area,target) {
    const access=accessFor(target);
    if(!access.locked)return false;
    if(!area.querySelector('.bp-app-header'))area.append(appHeader('已鎖定'));
    add(area,$('h1','','🔒 已鎖定'),$('p','bp-document',access.hint || '找到線索後再來看看。'));
    if(access.password){
      const form=$('form','bp-unlock-form');form.dataset.phoneForm='unlock';form.dataset.targetApp=target.app;form.dataset.targetId=target.id;
      const label=$('label','','故事密碼');
      const input=$('input');input.type='password';input.name='password';input.maxLength=128;input.required=true;input.autocomplete='off';input.setAttribute('aria-label','故事密碼');
      label.append(input);const submit=$('button','','解鎖');submit.type='submit';
      const status=$('p','bp-unlock-status');status.setAttribute('role','status');
      add(form,label,submit,status);area.append(form);
    }else add(area,$('p','bp-muted','需要先讀取其他線索，才能開啟這份內容。'));
    return true;
  }
  function clearTimers() {
    window.clearInterval(clock); window.clearInterval(callTimer); clock = null; callTimer = null;
    messageTimers.forEach(id => window.clearTimeout(id)); messageTimers = [];
    window.clearTimeout(messageFade); messageFade = null;
  }
  function stopMedia() {
    if (audio) { audio.pause(); audio.src = ''; audio = null; }
    if (root) root.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); });
    playing = false; position = 0; trackIndex = -1; expanded = false;
  }
  function close() {
    if(root){
      const target=page==='kakao'&&subpage==='chat'?chatPhotoTarget(config,activeThread,ownerState):null;
      resumeChat=target?{id:activeThread,key:target.key,prefix:target.prefix,scope:sessionScope()}:null;
    }
    rememberDrafts();rememberReading();previousView='';revealedKind='';xAccountReturn='';inspectionReturn='';
    xDraftScope='';
    dmPhotos?.cleanup(); dmPhotos=null;xPhotosCleanup();xPhotosCleanup=()=>{};
    voicePanel?.cleanup();voicePanel=null;
    imageCollectionCleanup(); imageCollectionCleanup=()=>{};
    const wasOpen = Boolean(root);
    clearTimers(); stopMedia(); root?.remove(); root = null; screen = null;ownerState=null;ownerCharacter=null;eventNotice='';
    backgroundInert.forEach((value, node) => { node.inert = value; });
    backgroundInert.clear();
    if (wasOpen) notifyStageVisibility(false);
    if (prevFocus?.isConnected) prevFocus.focus(); prevFocus = null;
    if(wasOpen)makeLauncher();
  }
  function enterHome() {
    clearTimers(); stopMedia(); page = 'home'; subpage = ''; revealedKind='';xAccountReturn='';inspectionReturn=''; render();
  }
  function open() {
    config = phoneSource();
    if (!config) return;
    close(); config = phoneSource();
    if (!config) return;
    ownerState=window.GameState?.current;ownerCharacter=App.activeCharacter;eventNotice=Puzzles?.validate(config).length?'這份作品的手機機關設定有誤，請作者檢查條件與引用。':'';
    if(cacheState!==ownerState||cacheCharacter!==ownerCharacter){readingPositions.clear();textDrafts.clear();resumeChat=null;storyReadSignature=storySignature();cacheState=ownerState;cacheCharacter=ownerCharacter;}
    prevFocus = document.activeElement; page = 'lock'; subpage = ''; activeThread = '';
    if(resumableChat()){page='kakao';subpage='chat';activeThread=resumeChat.id;}
    const overlay = $('div', 'bao-phone-overlay');
    overlay.id = 'bao-phone-stage';
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', '作品手機介面');
    const frame = $('div', 'bp-frame');
    screen = $('div', 'bp-screen');
    const dismiss=button('×','close','bp-close');dismiss.setAttribute('aria-label','關閉手機');
    dismiss.setAttribute('aria-live','polite');
    add(frame, screen, dismiss); add(overlay, frame); document.body.append(overlay); root = overlay;
    window.BAOBackNavigation?.track(overlay, () => {
      if (root !== overlay || document.querySelector('[data-image-dialog],.yoru-voice-dialog[open]')) return;
      if (page === 'home' || page === 'lock') close(); else goBack();
    });
    for (const node of document.body.children) {
      if (node === overlay) continue;
      backgroundInert.set(node, node.inert);
      node.inert = true;
    }
    overlay.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const items = [...overlay.querySelectorAll('button,input,textarea,select,a[href],[tabindex]')]
        .filter(node => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length);
      const first = items[0], last = items[items.length - 1];
      if (!first) return;
      if (event.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    });
    notifyStageVisibility(true);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('click', onAction);
    overlay.addEventListener('submit', onSubmit);
    let lockSwipe=null,suppressLockClick=false;
    // Keep the wallpaper and status bar stationary while the lock content
    // follows the finger. A cancelled gesture never unlocks or reads notices.
    const lockParts=()=>screen?.querySelectorAll(':scope > .bp-lock-main,:scope > .bp-lock-hint,:scope > .bp-notifications')||[];
    const lockOffset=()=>{
      const part=screen?.querySelector('.bp-lock-main');
      if(!part)return 0;
      const transform=getComputedStyle(part).transform;
      try{return Math.max(0,-new DOMMatrixReadOnly(transform==='none'?'matrix(1,0,0,1,0,0)':transform).m42);}catch(_){return 0;}
    };
    const moveLock=(distance,settle=false)=>{
      if(page!=='lock')return;
      const motion=settle&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      for(const part of lockParts()){
        part.style.transition=motion?'transform 140ms ease-out':'none';
        part.style.transform=distance>0?'translateY('+(-distance)+'px)':'';
      }
    };
    overlay.addEventListener('click',e=>{
      if(suppressLockClick&&e.detail>0&&e.target.closest('.bp-home-handle')){
        e.preventDefault();e.stopImmediatePropagation();
      }
    },true);
    overlay.addEventListener('pointerdown',e=>{
      if(!e.isPrimary||e.button!==0)return;
      suppressLockClick=false;
      if(page!=='lock'||!screen.contains(e.target)||
        e.target.closest('.bp-notifications,button:not(.bp-home-handle),a,input,textarea,select,summary'))return;
      const offset=lockOffset();
      lockSwipe={id:e.pointerId,x:e.clientX,y:e.clientY,offset,moved:false};
      if(offset)moveLock(offset);
    });
    overlay.addEventListener('pointermove',e=>{
      const start=lockSwipe;
      if(page!=='lock'||!start||e.pointerId!==start.id)return;
      const dy=start.y-e.clientY,dx=Math.abs(e.clientX-start.x);
      if(!start.moved&&Math.max(Math.abs(dy),dx)>=8){
        start.moved=true;suppressLockClick=true;
        // Capture only after motion, so the accessible tap still works.
        try{screen.setPointerCapture(e.pointerId);}catch(_){}
      }
      if(!start.moved)return;
      moveLock(dx<=Math.abs(dy)*1.5?Math.max(0,start.offset+dy):0);
    });
    const cancelLock=e=>{
      if(lockSwipe?.id!==e.pointerId)return;
      lockSwipe=null;moveLock(0,true);
    };
    overlay.addEventListener('pointercancel',cancelLock);
    overlay.addEventListener('lostpointercapture',cancelLock);
    overlay.addEventListener('pointerup',e=>{
      const start=lockSwipe;
      if(!start||e.pointerId!==start.id)return;
      lockSwipe=null;
      if(page!=='lock')return;
      const dy=start.y-e.clientY,dx=Math.abs(e.clientX-start.x);
      if(Math.max(Math.abs(dy),dx)>=8)suppressLockClick=true;
      if(dy>=48&&dy>dx*1.5)enterHome();
      else moveLock(0,true);
    });
    // Right-swipe on a non-interactive app header only. Never steal a
    // scroll, recorder gesture, draft, or an active call from the player.
    let backSwipe=null;
    const viewKey=()=>JSON.stringify([page,subpage,activeThread]);
    const canSwipeBack=()=>root===overlay&&['phone','kakao','photos','notes','x','notifications'].includes(page)&&!(page==='kakao'&&subpage==='chat')&&!screen.querySelector('form')&&!document.querySelector('[data-image-dialog],.yoru-voice-dialog[open]');
    overlay.addEventListener('pointerdown',e=>{
      backSwipe=null;
      if(e.pointerType!=='touch'||!e.isPrimary||!canSwipeBack()||!e.target.closest('.bp-app-header')||e.target.closest('button,input,textarea,select,a,summary,[contenteditable]'))return;
      backSwipe={id:e.pointerId,x:e.clientX,y:e.clientY,view:viewKey()};
    });
    overlay.addEventListener('pointercancel',()=>{backSwipe=null;});
    overlay.addEventListener('pointerup',e=>{
      const start=backSwipe;backSwipe=null;
      if(!start||e.pointerId!==start.id||start.view!==viewKey()||!canSwipeBack())return;
      const dx=e.clientX-start.x,dy=Math.abs(e.clientY-start.y);
      if(dx>=64&&dx>dy*1.8&&dy<=36)goBack();
    });
    clock = window.setInterval(updateClock, 1000);
    render(); dismiss.focus({preventScroll:true});
  }
  function updateClock() {
    if (!root || document.hidden) return;
    const now = new Date();
    const storyClock=window.BAOPhonePlayerCore?.clockDisplay(config,GameState.current);
    const time = storyClock?.time || config.storyTime || now.toLocaleTimeString(config.locale, {hour:'2-digit',minute:'2-digit',hour12:false});
    const date = storyClock?.date || config.storyDate || new Intl.DateTimeFormat(config.locale, {month:'long',day:'numeric',weekday:'long'}).format(now);
    root.querySelectorAll('[data-phone-clock]').forEach(node => { if (node.textContent !== time) node.textContent = time; });
    const sourceLabel = storyClock || config.storyTime || config.storyDate ? '故事時間' : '裝置時間';
    root.querySelectorAll('[data-phone-date]').forEach(node => {
      // A source placeholder is not a calendar date. Keep the source label
      // but never show the same placeholder twice or invent a story date.
      const displayed = date === sourceLabel ? '' : date;
      if (node.textContent !== displayed) node.textContent = displayed;
      node.hidden = !displayed;
    });
    root.querySelectorAll('[data-phone-clock-source]').forEach(node => { if (node.textContent !== sourceLabel) node.textContent = sourceLabel; });
  }
  const wallpaper = node => {
    node.classList.add('bp-wallpaper');
    if (config.wallpaper) node.style.backgroundImage = (page === 'home' ? 'linear-gradient(180deg,rgba(15,13,30,.52),rgba(12,12,26,.25) 45%,rgba(12,12,26,.78))' : 'linear-gradient(180deg,rgba(14,17,27,.16),rgba(10,16,33,.48))') + ',url("' + config.wallpaper + '")';
  };
  function statusbar(dark = false) {
    const bar = $('div', 'bp-statusbar' + (dark ? ' bp-status-dark' : ''));
    const time = $('span', '', ''); time.dataset.phoneClock = '';
    const icons=$('span','bp-status-icons');
    add(icons,storyHomeIcon('signal'),storyHomeIcon('wifi'),storyHomeIcon('battery'));
    add(bar,time,icons);return bar;
  }
  function handle() { const node=button('', 'home', 'bp-home-handle');node.setAttribute('aria-label',page==='lock'?'解鎖手機':'返回手機桌面');return node; }
  function render() {
    rememberDrafts();
    rememberReading();
    xDraftScope='';
    dmPhotos?.cleanup(); dmPhotos=null;xPhotosCleanup();xPhotosCleanup=()=>{};
    voicePanel?.cleanup();voicePanel=null;
    imageCollectionCleanup(); imageCollectionCleanup=()=>{};
    if (!screen || !config) return;
    const view=JSON.stringify([page,subpage,activeThread,page==='revealed'?revealedKind:'']);
    const navigating=!!previousView&&previousView!==view;
    previousView=view;
    screen.replaceChildren();
    screen.style.backgroundImage='';
    screen.className = 'bp-screen bp-' + page+(navigating?' bp-nav-enter':'');
    if (page === 'lock') renderLock();
    else if (page === 'home') renderHome();
    else if (page === 'instagram') renderInstagram();
    else if (page === 'spotify') renderSpotify();
    else renderBasicApp();
    if (page !== 'instagram' || subpage !== 'video') add(screen, handle());
    root.querySelector('.bp-event-notice')?.remove();
    if(eventNotice){const notice=$('div','bp-event-notice'+(page==='kakao' && subpage==='chat'?' bp-chat-notice':''));notice.setAttribute('role','status');
      const dismiss=button('×','dismiss-notice');dismiss.setAttribute('aria-label','關閉手機通知');add(notice,$('span','',eventNotice),dismiss);root.querySelector('.bp-frame').append(notice);}
    const storyScope=window.BAOStoryLibrary?.refs?.()||{};
    const draftScope=JSON.stringify([storyScope.storyId,storyScope.chapterId,config.userName,config.twitterHandle,page,subpage,activeThread,selectedThread()?.participants||[]]);
    screen.querySelectorAll('form[data-phone-form] textarea[name=text]').forEach(input=>{
      input.dataset.phoneDraftKey=draftScope;
      const draft=textDrafts.get(draftScope);
      const anonymous=input.form?.elements.namedItem('anonymous');
      if(draft){input.value=draft.text;if(anonymous)anonymous.checked=draft.anonymous;input.dispatchEvent(new Event('input'));}
      input.addEventListener('input',rememberDrafts);
      anonymous?.addEventListener('change',rememberDrafts);
    });
    restoreReading();
    updateStoryLink();
    updateClock();
    if (!clock) clock=window.setInterval(updateClock,1000);
  }
  function renderLock() {
    wallpaper(screen); add(screen, statusbar());
    const stack = $('div', 'bp-lock-main');
    const stamp = $('div', 'bp-lock-clock'); stamp.dataset.phoneClock = '';
    const date = $('div', 'bp-lock-date'); date.dataset.phoneDate = '';
    const source=$('span','bp-home-clock-source');source.dataset.phoneClockSource='';
    add(stack, date, stamp, source, $('div', 'bp-lock-label', config.userName));
    add(screen, stack, $('div', 'bp-lock-hint', '向上滑動解鎖'));
    renderNotices(screen);
  }
  // The story phone is a desktop, not a world-state dashboard. Reuse the
  // existing author-controlled apps, clock and access-filtered notification list.
  const homeIconPaths = Object.freeze({
    signal:['M4 20v-3 M9 20v-7 M14 20V9 M19 20V5'],
    wifi:['M2 8a15 15 0 0 1 20 0 M5 12a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M12 20h.01'],
    back:['M15 5l-7 7 7 7'],
    heart:['M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z'],
    repost:['M4 7h12a3 3 0 0 1 3 3v2 M1 10l3-3-3-3','M20 17H8a3 3 0 0 1-3-3v-2 M23 14l-3 3 3 3'],
    bell:['M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9','M10 21h4'],
    lock:['M5 10h14v11H5z','M8 10V7a4 4 0 0 1 8 0v3'],
    menu:['M4 6h16 M4 12h16 M4 18h16'],
    plus:['M12 5v14 M5 12h14'],
    user:['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2','M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'],
    mic:['M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z','M5 11v1a7 7 0 0 0 14 0v-1 M12 19v3 M8 22h8'],
    battery:['M3 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z','M23 10v4 M4 10h14 M4 12h14 M4 14h14'],
    speaker:['M3 9h4l5-4v14l-5-4H3z','M16 9a5 5 0 0 1 0 6 M19 6a9 9 0 0 1 0 12'],
    play:['M8 5l12 7-12 7z'],
    stop:['M6 6h12v12H6z'],
    send:['M22 2 9 15 M22 2l-7 20-6-7-7-6z'],
    phone:['M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.7 3a2 2 0 0 1-.5 2L8 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2-.5l3 .7a2 2 0 0 1 1.7 2z'],
    kakao:['M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-3-.5L4 21l1.5-5a8.5 8.5 0 1 1 15-4.5z','M8 11.5h.01 M12 11.5h.01 M16 11.5h.01'],
    x:['M5 4h4l10 16h-4L5 4z','M19 4 5 20'],
    instagram:['M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z','M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z','M17.5 6.5h.01'],
    spotify:['M9 18V5l11-2v13','M9 18c0 1.7-1.8 3-4 3s-3-1.3-3-3 1.8-3 4-3 3 1.3 3 3z','M20 16c0 1.7-1.8 3-4 3s-3-1.3-3-3 1.8-3 4-3 3 1.3 3 3z'],
    photos:['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z','M3 17l5-5 4 4 3-3 6 6','M16 7a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z'],
    notes:['M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z','M8 7h8 M8 11h8 M8 15h5'],
    search:['M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z','M15 15l6 6'],
    calendar:['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z','M7 3v4 M17 3v4 M3 10h18','M8 14h2 M14 14h2 M8 17h2']
  });
  function storyHomeIcon(id) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.5');svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    homeIconPaths[id].forEach(d=>{
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',d);svg.append(path);
    });
    return svg;
  }
  function renderHome() {
    wallpaper(screen);add(screen,statusbar());
    const content=$('div','bp-home-content');
    const brand=$('div','bp-home-brand','YoruOS');
    const stamp=$('div','bp-home-clock');stamp.dataset.phoneClock='';
    const date=$('div','bp-home-date');date.dataset.phoneDate='';
    const clockSource=$('span','bp-home-clock-source');clockSource.dataset.phoneClockSource='';
    const clockGroup=$('div','bp-home-time');
    add(clockGroup,stamp,date,clockSource);
    const top=$('div','bp-home-top');
    const unreadItems=currentNotices().filter(item=>!item.read);
    const unread=unreadItems.length;
    const notice=button('','notifications','bp-notification-entry'+(unread?' bp-notification-summary':''));
    notice.setAttribute('aria-label',unread?'查看新動態 · '+unread:'通知中心');notice.append(storyHomeIcon('bell'));
    if(unread)notice.append($('span','bp-notification-badge',String(unread)));
    add(top,brand,notice);add(content,top,clockGroup);
    renderNotices(content,{preview:true});

    const grid=$('div','bp-apps');
    const apps=[
      ['phone','電話'],['kakao','KakaoTalk'],['x','X'],['instagram','Instagram'],
      ['spotify','Spotify'],['photos','相簿'],['notes','備忘錄']
    ].filter(([id])=>config.apps.includes(id));
    apps.forEach(([id,label])=>{
      const wrap=$('div','bp-app-wrap');
      const icon=button('','app:'+id,'bp-icon bp-icon-'+id);
      icon.setAttribute('aria-label',label);
      icon.append(storyHomeIcon(id));
      const count=unreadItems.filter(item=>item.app===id).length;
      if(count){
        const badge=$('span','bp-notification-badge',String(count));
        badge.setAttribute('aria-hidden','true');
        icon.setAttribute('aria-description',count+' 則新動態');
        icon.append(badge);
      }
      add(wrap,icon,$('span','bp-app-name',label));grid.append(wrap);
    });
    content.append(grid);
    const hasRevealed=window.BAOPhoneStoryCore?.revealedPhones(ownerState?.phoneUI).length;
    if(hasRevealed||inspectionOwners().length){
      content.append(button(hasRevealed?'查看過的角色手機':'探索角色手機','revealed','bp-inspection-entry'));
    }

    // Keep authored weather and agenda available without turning the
    // desktop into a mandatory summary of the character's life.
    const widgets=$('div','bp-widgets');
    const weather=$('section','bp-widget');
    add(weather,$('div','bp-widget-label','天氣 · '+(config.weather.place||'—')),
      $('div','bp-temp',config.weather.temp||'—'),
      $('div','',config.weather.desc||' '),
      $('div','bp-muted','最高 '+(config.weather.high||'—')+'  最低 '+(config.weather.low||'—')));
    const agenda=$('section','bp-widget');
    add(agenda,$('div','bp-widget-label','行程'));
    (config.events.length?config.events:[{time:'—',title:'沒有行程'}]).forEach(ev=>
      add(agenda,$('div','bp-agenda',(ev.time||'')+'  '+(ev.title||''))));
    add(widgets,weather,agenda);
    const details=$('details','bp-home-details');
    add(details,$('summary','','天氣與行程'),widgets);
    content.append(details);
    screen.append(content);
  }
  function appHeader(title, dark=false) {
    const header = $('header','bp-app-header');
    const back=button('','back','bp-back');back.setAttribute('aria-label','返回');back.append(storyHomeIcon('back'));
    add(header,back,$('strong','',title));
    return header;
  }
  const revealedApps=Object.freeze([
    ['message','訊息','kakao'],['call','通話紀錄','phone'],['note','手札','notes'],
    ['search','搜尋紀錄','search'],['schedule','日程','calendar'],['photo','相簿','photos']
  ]);
  const revealedAppMatches=(row,kind)=>row.kind===kind||(kind==='message'&&row.kind==='voice');
  const revealedRows=()=>window.BAOPhoneStoryCore?.revealedPhones(ownerState?.phoneUI)||[];
  const inspectionOwners=()=>window.BAOPhoneStoryBridge?.inspectionOwners?.()||[];
  function stageInspection(mode){
    if(!root||page!=='revealed'||revealedKind!=='inspect'||
      ownerState!==window.GameState?.current||ownerCharacter!==App.activeCharacter)return;
    const owner=inspectionOwners().find(row=>row.ownerId===subpage);
    const draft=window.BAOPhoneStoryCore?.inspectionDraft?.(owner,mode);
    const composer=document.getElementById('user-input');
    if(!draft||!composer)return;
    const error=message=>{eventNotice=message;render();};
    if(App.__requestPending)return error('故事仍在回覆中，請在回覆完成後再探索。');
    if(composer.value.trim()||window.BAOStoryNativeTurn?.hasDraft?.()||window.BAOStoryImages?.hasDraft?.())
      return error('故事輸入框已有未送出的內容，請先處理原本的草稿。');
    close();
    composer.value=draft;
    composer.dispatchEvent(new Event('input',{bubbles:true}));
    composer.focus();
  }
  function mountPrivatePhoto(card,row,scope,records,cleanups){
    const Story=window.BAOPhoneStoryCore,Assets=window.BAOImageAssets,Generation=window.BAOImageGeneration;
    const ref=Story?.privatePhotoRef(row,Chat.messages);
    if(!ref||!scope?.storyId||!scope?.chapterId||!scope.messageIds.includes(ref.messageId)||!Assets||!Generation){
      card.append($('p','bp-revealed-hint','保留照片的故事描述；需保存故事並保留有效的來源回覆，才能生成畫面。'));return;
    }
    const state=ownerState,character=ownerCharacter;
    const valid=()=>{
      if(!root||page!=='revealed'||revealedKind!=='photo'||subpage!==row.ownerId||
        ownerState!==state||GameState.current!==state||App.activeCharacter!==character)return false;
      const current=Assets.scope();
      if(current.storyId!==scope.storyId||current.chapterId!==scope.chapterId)return false;
      return revealedRows().some(item=>{
        const now=Story.privatePhotoRef(item,Chat.messages);
        return now?.key===ref.key&&now.signature===ref.signature&&now.messageId===ref.messageId;
      });
    };
    let dead=false;cleanups.push(()=>{dead=true;});
    const status=$('p','bp-revealed-hint','正在讀取本機相簿…');card.append(status);
    void records.then(all=>{
      if(dead||!card.isConnected||!valid())return;
      const record=Assets.visible(all,scope).find(r=>r.messageId===ref.messageId&&r.dmKey===ref.key&&r.dmOffer===ref.signature);
      if(record){
        status.textContent='已生成的故事照片 · 本機保存';
        const thumb=Generation.thumbnail(record,true);cleanups.push(thumb.cleanup);card.append(thumb.img);
        const remove=$('button','bp-empty-action','刪除此照片畫面');remove.type='button';
        remove.onclick=async()=>{if(!valid()||!confirm('刪除這張已生成的照片畫面？原本故事紀錄會保留。'))return;
          remove.disabled=true;try{await Assets.remove(record.id);}catch(error){status.textContent=error.message;remove.disabled=false;}};
        card.append(remove);return;
      }
      status.textContent='照片故事紀錄已取得，尚未生成圖片。';
      const generate=$('button','bp-empty-action','生成這張照片');generate.type='button';
      generate.onclick=()=>{
        if(!valid()||!window.BAOStoryImagePrompts)return;
        const view=BAOStoryImagePrompts.dialog(row.ownerName+' 的相簿照片','僅將已取得的故事照片描述視覺化。確認本次圖片費用及資料傳送後才生成，不會發布、傳送給 NPC 或加入玩家相簿。');
        view.overlay.style.zIndex='2147482100';
        Generation.attach(view,{scene:{id:ref.messageId,context:row.text},card:character,
          output:()=>({image_prompt:row.text}),profile:{value:''},
          dm:{privateDevice:true,key:ref.key,signature:ref.signature,senderId:row.ownerId,name:row.ownerName,
            offer:{kind:'scene',description:row.text},valid,delivered:()=>window.BAOPhoneUI?.refreshFromState?.()}});
        view.panel.append(view.status,view.close);
      };
      card.append(generate);
    }).catch(()=>{if(!dead&&card.isConnected)status.textContent='本機圖片庫讀取失敗，請重新開啟相簿。';});
  }
  function mountPrivateVoice(card,row,cleanups){
    const voice=window.BAOStoryVoice,state=ownerState,character=ownerCharacter;
    add(card,$('strong','bp-voice-bubble-title','語音訊息'),
      $('p','bp-revealed-hint','以角色的裝置聲線合成 · 並非原始錄音'));
    const transcript=$('details','bp-voice-transcript');
    add(transcript,$('summary','','查看語音文字'),$('div','bp-document',row.text));
    card.append(transcript);
    if(!voice?.playPrivatePhoneVoice){card.append($('p','bp-revealed-hint','目前無法播放，仍可閱讀語音文字。'));return;}
    const status=$('small','bp-revealed-hint');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const play=$('button','bp-empty-action','播放語音（裝置）'),stop=$('button','bp-empty-action','停止播放');
    play.type=stop.type='button';
    const controls=$('div','bp-voice-read-controls');add(controls,play,stop);add(card,controls,status);
    let cancel=null,dead=false;
    const active=()=>!dead&&card.isConnected&&root&&page==='revealed'&&revealedKind==='message'&&subpage===row.ownerId&&
      ownerState===state&&GameState.current===state&&App.activeCharacter===character;
    play.onclick=()=>{if(!active())return;cancel?.();cancel=voice.playPrivatePhoneVoice({row,active,status:t=>{if(active())status.textContent=t;}})||null;};
    stop.onclick=()=>{cancel?.();cancel=null;status.textContent='已停止播放。';};
    cleanups.push(()=>{dead=true;cancel?.();cancel=null;});
  }
  function renderRevealed(area){
    const candidates=inspectionOwners();
    if(revealedKind==='inspect'){
      const owner=candidates.find(row=>row.ownerId===subpage);
      if(owner){
        add(area,appHeader(owner.ownerName+' · 手機探索'),
          $('p','bp-revealed-hint','依目前劇情提出行動，由故事決定是否能接觸、是否被發現，以及實際看見的內容。'),
          button('詢問查看手機','inspect-mode:ask','bp-friend bp-revealed-owner'),
          button('嘗試偷看手機','inspect-mode:peek','bp-friend bp-revealed-owner'),
          $('p','bp-revealed-hint','行動會先放入故事輸入框，由你編輯並送出。這不會立即解鎖手機或發送模型請求。'));
        return;
      }
      revealedKind='';subpage='';inspectionReturn='';
    }
    const rows=revealedRows();
    const owners=[...new Map(rows.map(row=>[row.ownerId,row.ownerName])).entries()];
    const selected=owners.find(([id])=>id===subpage);
    if(!selected){
      subpage='';revealedKind='';
      add(area,appHeader('查看過的角色手機'));
      for(const [id,name] of owners){
        const entry=button(name+' 的手機','revealed:'+id,'bp-friend bp-revealed-owner');
        area.append(entry);
      }
      if(candidates.length){
        area.append($('h4','bp-group-heading','在故事中探索角色手機'));
        for(const owner of candidates)area.append(button('探索 '+owner.ownerName+' 的手機','inspect-owner:'+owner.ownerId,'bp-friend bp-revealed-owner'));
        area.append($('p','bp-revealed-hint','已知角色不代表當下能取得手機，實際機會由故事決定。'));
      }
      if(!owners.length&&!candidates.length)emptyState(area,'目前沒有查看紀錄','只有故事中實際看見的角色手機內容才會留在這裡。');
      return;
    }
    const ownRows=rows.filter(row=>row.ownerId===selected[0]);
    const apps=revealedApps.filter(([kind])=>ownRows.some(row=>revealedAppMatches(row,kind)));
    const active=apps.find(([kind])=>kind===revealedKind);
    if(active){
      add(area,appHeader(selected[1]+' · '+active[1]),
        $('p','bp-revealed-hint','先前在故事中取得的內容 · 非即時存取'));
      const cleanups=[],photoScope=active[0]==='photo'?window.BAOImageAssets?.scope():null;
      const photoRecords=photoScope?.storyId?window.BAOImageAssets.list(photoScope.storyId):Promise.resolve([]);
      // Dispose local media playback and image handles whenever this view
      // is replaced or closed; no private audio continues in the background.
      if(active[0]==='photo'||active[0]==='message')imageCollectionCleanup=()=>cleanups.forEach(fn=>fn());
      if(active[0]==='photo')void photoRecords.catch(()=>{});
      for(const row of ownRows.filter(item=>revealedAppMatches(item,active[0])).reverse()){
        const card=$('section','bp-note-item bp-revealed-record');
        if(row.time)card.append($('small','bp-revealed-hint',row.time));
        if(row.kind==='voice')mountPrivateVoice(card,row,cleanups);
        else card.append($('p','bp-document',row.text));
        area.append(card);
        if(active[0]==='photo')mountPrivatePhoto(card,row,photoScope,photoRecords,cleanups);
      }
      return;
    }
    revealedKind='';
    area.classList.add('bp-revealed-desktop');
    add(area,appHeader(selected[1]+' 的手機'));
    const identity=$('div','bp-revealed-identity');
    add(identity,$('div','bp-home-brand','YoruOS'),
      $('div','bp-revealed-name',selected[1]),
      $('p','bp-revealed-hint','曾取得的手機內容 · 非即時存取'));
    const grid=$('div','bp-apps bp-revealed-apps');
    for(const [kind,label,glyph] of apps){
      const wrap=$('div','bp-app-wrap');
      const icon=button('','revealed-app:'+kind,'bp-icon');
      icon.setAttribute('aria-label',label);
      icon.append(storyHomeIcon(glyph));
      add(wrap,icon,$('span','bp-app-name',label));grid.append(wrap);
    }
    add(area,identity,grid);
    if(candidates.some(row=>row.ownerId===selected[0]&&row.ownerName===selected[1]))
      area.append(button('在故事中再次查看','inspect-owner:'+selected[0],'bp-empty-action'));
  }
  function openIncoming(id){
    if(ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||!incomingFor(phoneSource(),ownerState).some(row=>row.id===id))return;
    if(incomingChoice(phoneSource(),ownerState,id)==='missed'&&!markNotices(n=>n.app==='phone'&&n.targetId==='incoming:'+id))return;
    config=phoneSource();page='phone';subpage='incoming:'+id;render();
  }
  function openIncomingVoice(live,row){
    const target=chatPhotoTarget(live,row.threadId,ownerState);
    if(!target||target.group||target.senderId!==row.authorId||!window.BAOStoryVoice?.openCall||document.querySelector('dialog.yoru-voice-call[open]'))return false;
    config=live;page='kakao';subpage='chat';activeThread=row.threadId;render();
    root.querySelector('[aria-label="開始角色語音通話"]')?.click();
    // Opening the existing call UI is not a connected audio session.
    if(!document.querySelector('dialog.yoru-voice-call[open]')){page='phone';subpage='incoming:'+row.id;render();return false;}
    return true;
  }
  function callbackIncoming(id){
    if(page!=='phone'||subpage!=='incoming:'+id||ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||App.__requestPending||phoneSending)return;
    const live=phoneSource(),shown=incomingFor(config,ownerState).find(row=>row.id===id);
    const row=incomingFor(live,ownerState).find(item=>shown&&Puzzles.incomingFingerprint(item)===Puzzles.incomingFingerprint(shown));
    if(!row||!incomingChoice(live,ownerState,id))return;
    // A new outgoing call must not rewrite the previous incoming outcome.
    openIncomingVoice(live,row);
  }
  function decideIncoming(id,choice){
    if(ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||App.__requestPending||phoneSending)return;
    const live=phoneSource(),shown=incomingFor(config,ownerState).find(row=>row.id===id);
    const row=incomingFor(live,ownerState).find(item=>shown&&Puzzles.incomingFingerprint(item)===Puzzles.incomingFingerprint(shown));
    if(!row||incomingChoice(live,ownerState,id))return;
    const next=Puzzles.chooseIncoming(live,ownerState.phoneInteractions,row,choice);
    if(!next)return;
    if(choice==='answer'&&!openIncomingVoice(live,row))return;
    const before=ownerState.phoneInteractions,priorUI=ownerState.phoneUI,had=Object.hasOwn(ownerState,'phoneInteractions');
    ownerState.phoneInteractions=next;
    ownerState.phoneUI={...priorUI,notifications:window.BAOPhoneStoryCore.notifications(priorUI).map(n=>n.app==='phone'&&n.targetId==='incoming:'+id?{...n,read:true}:n)};
    try{if(App.saveStory(false)===false)throw Error('save');}
    catch(_){if(had)ownerState.phoneInteractions=before;else delete ownerState.phoneInteractions;ownerState.phoneUI=priorUI;window.BAOFeedback?.notify?.('來電選擇尚未保存，請再試一次。','error');return;}
    makeLauncher();
    if(choice==='decline'){config=phoneSource();subpage='';render();}
  }
  function mountIncomingVoicemail(view,call){
    const message=Core.visibleMissedIncoming(Puzzles?.forPrompt(config,ownerState?.phoneInteractions)||config).find(row=>row.id===call.id&&row.voicemail);
    if(!message)return;
    const state=ownerState,character=ownerCharacter,voice=window.BAOStoryVoice;
    const card=$('section','bp-incoming-voicemail');
    add(card,$('strong','','語音留言'),$('p','bp-muted','角色留下的留言，可用目前的聲線播放。'));
    const transcript=$('details','bp-voice-transcript');
    add(transcript,$('summary','','查看留言文字'),$('div','bp-document',message.voicemail));
    card.append(transcript);
    const status=$('small','bp-muted');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    if(!voice?.playPhoneMessage){add(card,$('p','bp-muted','目前無法播放，仍可查看留言文字。'));view.append(card);return;}
    const play=$('button','bp-empty-action','播放語音'),stop=$('button','bp-empty-action','停止播放');
    play.type=stop.type='button';stop.disabled=true;
    const controls=$('div','bp-voice-read-controls');add(controls,play,stop);add(card,controls,status);view.append(card);
    let cancel=null,dead=false;
    const active=()=>{
      if(dead||!card.isConnected||!root||page!=='phone'||subpage!=='incoming:'+call.id||ownerState!==state||GameState.current!==state||App.activeCharacter!==character||App.__requestPending)return false;
      const live=phoneSource();
      if(!live||incomingChoice(live,state,call.id)!=='missed')return false;
      const exact=incomingFor(live,state).find(row=>row.id===call.id&&Puzzles.incomingFingerprint(row)===Puzzles.incomingFingerprint(call));
      if(!exact)return false;
      return Core.visibleMissedIncoming(Puzzles?.forPrompt(live,state.phoneInteractions)||live).some(row=>row.id===message.id&&row.fingerprint===message.fingerprint&&row.quote===message.quote&&row.voicemail===message.voicemail);
    };
    const playbackState=playing=>{if(active()){play.disabled=playing;stop.disabled=!playing;}};
    play.onclick=()=>{
      if(!active())return;
      const target=chatPhotoTarget(phoneSource(),call.threadId,state);
      if(!target||target.group||target.senderId!==call.authorId)return;
      cancel?.();
      cancel=voice.playPhoneMessage({senderId:call.authorId,senderName:call.authorName,text:message.voicemail,target,
        active,status:t=>{if(active())status.textContent=t;},voiceMessage:true,
        replayIdentity:['voicemail',message.fingerprint,message.quote,message.voicemail],onPlaybackState:playbackState})||null;
    };
    stop.onclick=()=>{cancel?.();cancel=null;play.disabled=false;stop.disabled=true;status.textContent='已停止播放。';};
    imageCollectionCleanup=()=>{dead=true;cancel?.();cancel=null;};
  }
  function renderBasicApp() {
    const conversation=page==='kakao'&&subpage==='chat';
    const nativeApp=['notifications','phone','kakao','photos','notes'].includes(page);
    const dark = page === 'x'||nativeApp;
    if(dark)screen.classList.add('bp-dark-screen');
    if(conversation)screen.classList.add('bp-conversation-screen');
    if(page!=='revealed')add(screen,statusbar(dark));
    const area = $('div','bp-app-page '+(dark?'bp-dark-app':'')+(nativeApp?' bp-native-app':''));
    if (page === 'revealed') {
      renderRevealed(area);
    } else if (page === 'notifications') {
      add(area,appHeader('手機新動態'));
      if(currentNotices().some(item=>!item.read))renderNotices(area);
      else{const blank=$('div','bp-notification-empty');blank.append(storyHomeIcon('bell'),$('p','','目前沒有未讀通知'));area.append(blank);}
    } else if (page === 'phone') {
      area.classList.add('bp-recent-calls');
      const incoming=incomingFor(config,ownerState),selected=incoming.find(row=>subpage==='incoming:'+row.id);
      if(selected){
        const choice=incomingChoice(config,ownerState,selected.id);
        add(area,appHeader('電話'));
        const view=$('section','bp-incoming-call');
        const contact=config.contacts.find(c=>c.id===selected.authorId);
        const portrait=contact?.avatar||(selected.authorName===config.contactName?contactAvatar():'');
        add(view,image(portrait,'bp-incoming-avatar',selected.authorName.slice(0,1)),$('h2','',selected.authorName),$('p','',choice==='answer'?'已開啟通話':choice==='decline'?'已拒接':choice==='missed'?'未接來電':'語音來電'),selected.time?$('small','bp-muted',selected.time):null);
        if(!choice){
          const actions=$('div','bp-incoming-actions');
          const control=(label,action,cls)=>{const b=button('',action+selected.id,'bp-incoming-control '+cls);b.setAttribute('aria-label',label);add(b,storyHomeIcon('phone'),$('span','',label));return b;};
          const decline=control('拒接','incoming-decline:','bp-incoming-decline'),accept=control('接聽','incoming-answer:','bp-incoming-answer');
          accept.disabled=!window.BAOStoryVoice?.openCall;add(actions,decline,accept);view.append(actions);
          view.append(button('稍後處理','back','bp-incoming-later'));
        }else{
          const actions=$('div','bp-incoming-actions');
          const callback=button('','incoming-callback:'+selected.id,'bp-incoming-control bp-incoming-answer');
          callback.setAttribute('aria-label','回撥');
          callback.disabled=!window.BAOStoryVoice?.openCall;
          add(callback,storyHomeIcon('phone'),$('span','','回撥'));actions.append(callback);view.append(actions);
        }
        if(choice==='missed')mountIncomingVoicemail(view,selected);
        area.append(view);add(screen,area);return;
      }
      if(subpage.startsWith('incoming:'))subpage='';
      add(area,appHeader('最近通話'));
      const calls=$('div','bp-call-list');area.append(calls);
      for(const row of incoming.slice().reverse()){
        const choice=incomingChoice(config,ownerState,row.id),entry=button('','incoming-open:'+row.id,'bp-list-row bp-incoming-history');
        const contact=config.contacts.find(c=>c.id===row.authorId);
        add(entry,image(contact?.avatar||(row.authorName===config.contactName?contactAvatar():''),'bp-call-avatar',row.authorName.slice(0,1)),add($('div','bp-flex bp-call-info'),$('strong','',row.authorName),$('small',choice==='decline'||choice==='missed'?'bp-missed-call':'bp-muted',choice==='decline'?'已拒接':choice==='answer'?'已開啟通話':choice==='missed'?'未接來電':'待接來電')),$('small','bp-muted',row.time));calls.append(entry);
      }
      if(!config.calls.length&&!incoming.length)calls.append($('p','bp-muted bp-list-empty','目前沒有通話紀錄'));
      config.calls.forEach(group => {
        add(calls,$('h4','bp-group-heading',group.group));
        group.items.forEach(call => {
          const row = $('div','bp-list-row');
          const missed = /未接|miss|부재중/.test(call.type);
          const name=call.name||displayName()||'未知';
          const matches=config.contacts.filter(contact=>contact.name===name);
          const portrait=image(matches.length===1?matches[0].avatar:'','bp-call-avatar',name.slice(0,1));
          const info=add($('div','bp-flex bp-call-info'),$('strong','',name),$('small','bp-muted',call.type||'通話'));
          if(missed)info.classList.add('bp-missed-call');
          add(row,portrait,info,$('small','bp-muted',(call.count ? '('+call.count+') ' : '') + call.time));
          calls.append(row);
        });
      });
      const tabs = $('div','bp-phone-tabs');
      const recent=add($('span','bp-current-tab'),storyHomeIcon('phone'),$('span','','最近通話'));recent.setAttribute('aria-current','page');tabs.append(recent);
      if(config.apps.includes('kakao'))tabs.append(add(button('','app:kakao','bp-phone-tab'),storyHomeIcon('kakao'),$('span','','聯絡人')));
      area.append(tabs);
    } else if (page === 'kakao') {
      const request=Core.visibleFriendRequests(config).find(row=>subpage==='friend:'+row.id);
      if(subpage.startsWith('friend:')&&!request)subpage='';
      const chat = subpage === 'chat', profile = subpage === 'profile';
      if(request){
        add(area,appHeader('好友申請'));
        const detail=$('section','bp-friend-request-detail');
        add(detail,image('','bp-friend-request-avatar',request.name.slice(0,1)),
          $('h2','',request.name),$('p','bp-muted','想加你為好友'),request.time?$('small','bp-muted',request.time):null);
        const choices=$('div','bp-friend-request-actions');
        const decline=button('拒絕','friend-decline:'+request.id,'bp-friend-decline');
        const accept=button('接受','friend-accept:'+request.id,'bp-friend-accept');
        accept.disabled=config.contacts.length>=30||config.threads.length>=30;
        add(choices,decline,accept);detail.append(choices);
        if(accept.disabled)detail.append($('p','bp-muted','目前聯絡人或聊天室已滿。'));
        detail.append($('small','bp-muted','選擇後會在故事中繼續。'));area.append(detail);
      }else if (chat && selectedThread() && renderGate(area,{app:'kakao',id:activeThread})) {
        // Locked threads never mount messages or a composer.
      } else if (chat) {
        const header=appHeader(threadName(selectedThread()));
        const back=header.querySelector('.bp-back');back.replaceChildren(storyHomeIcon('back'));back.setAttribute('aria-label','返回聯絡人');
        const more=$('details','bp-conversation-more');
        const moreToggle=$('summary','bp-conversation-icon');moreToggle.setAttribute('aria-label','聊天室選單');moreToggle.append(storyHomeIcon('menu'));
        const moreActions=$('div','bp-conversation-menu');add(more,moreToggle,moreActions);more.hidden=true;header.append(more);
        const addMore=control=>{more.hidden=false;moreActions.append(control);};
        add(area,header,$('div','bp-thread'));
        area.classList.add('bp-chat-page');
        const thread = area.querySelector('.bp-thread');
        const presence=$('small','bp-contact-presence');
        presence.dataset.phonePresence='';presence.setAttribute('aria-live','polite');
        updateContactPresence(presence,config,ownerState,selectedThread()?.id||'');
        thread.before(presence);
        const readingTarget=chatPhotoTarget(config,selectedThread()?.id||'',ownerState);
        const readingScope=window.BAOStoryLibrary?.refs?.()||{};
        readingThread={node:thread,key:readingTarget?JSON.stringify([readingScope.storyId,readingScope.chapterId,readingTarget.key,readingTarget.prefix]):null};
        if(!(selectedThread()?.messages || config.chat).length)emptyState(thread,'目前沒有訊息','傳個訊息，開始聊天吧。');
        const phoneRows=selectedThread()?.messages || config.chat;
        const previous=readingThread.key?readingPositions.get(readingThread.key):null;
        // Plan media against the complete, immutable render snapshot, not
        // against decorated or currently mounted bubbles.
        const historyPlan=readingTarget&&window.BAOPhoneDMPhotos?.planHistory?.(readingTarget,phoneRows);
        const windowed=historyPlan?.canPage===true;
        let start=windowed?Math.max(0,phoneRows.length-HISTORY_PAGE_SIZE):0;
        if(windowed&&previous&&Number.isInteger(previous.start)){
          start=previous.count===phoneRows.length?Math.min(start,previous.start):previous.bottom?start:0;
        }
        const view=readingThread;
        const virtualEligible=windowed&&phoneRows.length>=100;
        let virtual=virtualEligible&&!previous?.fullHistory;
        if(virtual&&previous?.bottom)start=Math.max(0,phoneRows.length-HISTORY_PAGE_SIZE);
        if(virtualEligible&&previous?.fullHistory)start=0;
        view.fullHistory=virtualEligible&&!!previous?.fullHistory;
        view.start=start;view.count=phoneRows.length;
        let decorateRow=()=>{};
        function makeMessageRow(item,index){
          const row = $('div','bp-chat-row '+(item.from === 'me'?'bp-mine':''));
          const contact=config.contacts.find(c=>c.id===item.senderId);
          const legacy=!selectedThread()&&(!item.senderId||item.senderId===displayName());
          const sender=item.senderName||contact?.name||item.senderId||(legacy?displayName():'');
          row.dataset.phoneMessageIndex=String(index);
          if(item.senderId)row.dataset.photoSenderId=item.senderId;
          const body=$('div','bp-message-body');
          if(item.from!=='me'){
            const portrait=image(contact?.avatar||(legacy?contactAvatar():''),'bp-message-avatar',sender.slice(0,1)||'●');
            row.append(portrait);
            if(sender)body.append($('small','bp-sender',sender));
          }
          body.append($('span','bp-bubble',item.text));
          add(row,body,$('small','bp-message-time',item.time||''));
          decorateRow(row,item,index);
          return row;
        }
        function insertRows(from,to,before=null){
          const fragment=document.createDocumentFragment();
          for(let i=from;i<to;i++)fragment.append(makeMessageRow(phoneRows[i],i));
          thread.insertBefore(fragment,before);
        }
        const earlier=$('button','bp-history-more','載入較早訊息');earlier.type='button';
        const updateEarlier=()=>{earlier.textContent='載入較早訊息（尚有 '+start+' 則）';};
        const topSpacer=$('div','bp-history-spacer'),bottomSpacer=$('div','bp-history-spacer');
        topSpacer.setAttribute('aria-hidden','true');bottomSpacer.setAttribute('aria-hidden','true');
        const full=$('button','bp-history-full','完整歷史');full.type='button';
        full.dataset.phoneHistoryFull='1';full.setAttribute('aria-label','顯示完整歷史訊息');
        let end=virtual?Math.min(phoneRows.length,start+HISTORY_PAGE_SIZE):phoneRows.length;
        let raf=0;
        const heights=virtual&&previous?.count===phoneRows.length&&previous.heights?.length===phoneRows.length
          ?previous.heights.slice():Array(phoneRows.length).fill(96);
        const rows=()=>[...thread.querySelectorAll(':scope > [data-phone-message-index]')];
        const sum=(from,to)=>{let total=0;for(let i=from;i<to;i++)total+=heights[i];return total;};
        const rowHeight=row=>row.getBoundingClientRect().height+parseFloat(getComputedStyle(row).marginBottom||0);
        function measure(){
          let changed=false;
          const mounted=rows();
          const extra=new Map();
          for(const media of thread.querySelectorAll(':scope > [data-phone-photo-index],:scope > [data-phone-voice-index]')){
            const i=Number(media.dataset.phonePhotoIndex??media.dataset.phoneVoiceIndex);
            extra.set(i,(extra.get(i)||0)+rowHeight(media));
          }
          for(const row of mounted){
            const i=Number(row.dataset.phoneMessageIndex);
            const h=rowHeight(row)+(extra.get(i)||0);
            if(Number.isFinite(h)&&h>0&&Math.abs(heights[i]-h)>.5){heights[i]=h;changed=true;}
          }
          return changed;
        }
        function spacers(){
          topSpacer.style.height=sum(0,start)+'px';
          bottomSpacer.style.height=sum(end,phoneRows.length)+'px';
        }
        function anchorPosition(){
          const pos=Math.max(0,thread.getBoundingClientRect().top-topSpacer.getBoundingClientRect().top);
          let i=0,offset=pos;
          while(i<heights.length-1&&offset>=heights[i]){offset-=heights[i++];}
          return {i,offset};
        }
        function reconcile(next,nextEnd){
          const existing=new Map(rows().map(row=>[Number(row.dataset.phoneMessageIndex),row]));
          for(const [i,row] of existing)if(i<next||i>=nextEnd)row.remove();
          let before=bottomSpacer;
          for(let i=nextEnd-1;i>=next;i--){
            const row=existing.get(i)||makeMessageRow(phoneRows[i],i);
            // Retained rows are already in chronological order. Do not move
            // them (or their focused controls) just because a photo intervenes.
            if(!row.isConnected)thread.insertBefore(row,before);
            before=row;
            while(before.previousElementSibling&&(before.previousElementSibling.dataset.phonePhotoIndex===String(i)||before.previousElementSibling.dataset.phoneVoiceIndex===String(i)))before=before.previousElementSibling;
          }
          start=next;end=nextEnd;view.start=start;
          dmPhotos?.refreshHistory?.();
          voicePanel?.refreshHistory?.();
          measure();spacers();
        }
        function restoreAnchor(anchor){
          const node=thread.querySelector('[data-phone-message-index="'+anchor.i+'"]');
          if(node){
            let first=node;
            while(first.previousElementSibling&&(first.previousElementSibling.dataset.phonePhotoIndex===String(anchor.i)||first.previousElementSibling.dataset.phoneVoiceIndex===String(anchor.i)))first=first.previousElementSibling;
            const delta=first.getBoundingClientRect().top-thread.getBoundingClientRect().top+anchor.offset;
            if(Math.abs(delta)>1)thread.scrollTop+=delta;
          }
        }
        function scrollWindow(){
          raf=0;
          if(!virtual||readingThread!==view||!thread.isConnected)return;
          const atBottom=thread.scrollHeight-thread.clientHeight-thread.scrollTop<=24;
          const anchor=anchorPosition();
          const changed=measure();if(changed)spacers();
          const lastStart=Math.max(0,phoneRows.length-HISTORY_PAGE_SIZE);
          if(!atBottom&&anchor.i>=start+8&&anchor.i<end-12){if(changed)restoreAnchor(anchor);return;}
          const next=atBottom?lastStart:Math.min(lastStart,Math.max(0,anchor.i-16));
          if(next===start){if(changed){if(atBottom)thread.scrollTop=thread.scrollHeight;else restoreAnchor(anchor);}return;}
          reconcile(next,Math.min(phoneRows.length,next+HISTORY_PAGE_SIZE));
          if(atBottom)thread.scrollTop=thread.scrollHeight;else restoreAnchor(anchor);
        }
        const schedule=()=>{if(virtual&&!raf)raf=requestAnimationFrame(scrollWindow);};
        function expandHistory(focus=false){
          if(!virtual)return;
          measure();const anchor=anchorPosition();
          const bottom=thread.scrollHeight-thread.clientHeight-thread.scrollTop<=24;
          virtual=false;view.fullHistory=true;view.heights=undefined;
          view.cleanup?.();
          reconcile(0,phoneRows.length);
          topSpacer.remove();bottomSpacer.remove();
          thread.removeAttribute('data-virtual-history');full.remove();
          if(bottom)thread.scrollTop=thread.scrollHeight;else restoreAnchor(anchor);
          if(focus){thread.tabIndex=-1;thread.focus({preventScroll:true});}
        }
        // Never detach a row while its interactive control is being used.
        // The complete accessible history is also available without scrolling.
        const onFocus=e=>{if(e.target.closest?.('[data-phone-message-index],[data-phone-photo-index],[data-phone-voice-index]'))expandHistory();};
        const onPointer=e=>{if(e.target.closest?.('[data-phone-message-index] button,[data-phone-message-index] summary,[data-phone-message-index] a,[data-phone-photo-index] button,[data-phone-photo-index] a,[data-phone-voice-index]'))expandHistory();};
        if(virtual){
          view.heights=heights;
          thread.dataset.virtualHistory='1';
          thread.append(topSpacer);insertRows(start,end);thread.append(bottomSpacer);spacers();
          addMore(full);full.onclick=()=>{more.open=false;expandHistory(true);};
          thread.addEventListener('scroll',schedule,{passive:true});
          thread.addEventListener('focusin',onFocus);
          thread.addEventListener('pointerdown',onPointer);
          view.layout=()=>{if(virtual){measure();spacers();}};
          const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>schedule()):null;
          observer?.observe(thread);
          thread.addEventListener('load',schedule,true);
          thread.addEventListener('error',schedule,true);
          view.cleanup=()=>{if(raf)cancelAnimationFrame(raf);raf=0;observer?.disconnect();thread.removeEventListener('load',schedule,true);thread.removeEventListener('error',schedule,true);thread.removeEventListener('scroll',schedule);thread.removeEventListener('focusin',onFocus);thread.removeEventListener('pointerdown',onPointer);};
        }else{
          if(start>0){updateEarlier();thread.append(earlier);}
          insertRows(start,phoneRows.length);
        }
        earlier.onclick=()=>{
          if(!thread.isConnected||readingThread?.node!==thread||start<=0)return;
          const anchor=earlier.nextElementSibling;
          const top=anchor?.getBoundingClientRect().top;
          const next=Math.max(0,start-HISTORY_PAGE_SIZE);
          insertRows(next,start,anchor);
          start=next;readingThread.start=start;
          dmPhotos?.refreshHistory?.();
          voicePanel?.refreshHistory?.();
          if(start>0)updateEarlier();else{earlier.remove();thread.tabIndex=-1;thread.focus({preventScroll:true});}
          if(anchor&&Number.isFinite(top))thread.scrollTop+=anchor.getBoundingClientRect().top-top;
        };
        const form = $('form','bp-composer'); form.dataset.phoneForm = 'message';
        const input = $('textarea'); input.name='text'; input.rows=1; input.maxLength=1600; input.placeholder='輸入訊息'; input.setAttribute('aria-label','手機訊息'); input.required=true;
        const resizeInput=()=>{input.style.height='auto';input.style.height=Math.min(112,Math.max(42,input.scrollHeight))+'px';};
        input.addEventListener('input',resizeInput);
        const send = $('button','bp-message-send');send.type='submit';send.setAttribute('aria-label','傳送訊息');send.append(storyHomeIcon('send'));
        add(form,input,send); area.append(form);
        const selected=selectedThread();
        if(window.BAOPhoneDMPhotos || window.BAOStoryVoiceMessages){
          const threadId=selected?.id || '',target=chatPhotoTarget(config,threadId,ownerState);
          if(target){
            const active=()=>{
              if(!root || ownerState!==GameState.current || ownerCharacter!==App.activeCharacter || page!=='kakao' || subpage!=='chat' || activeThread!==threadId)return false;
              const live=chatPhotoTarget(phoneSource(),threadId,GameState.current);
              return live?.key===target.key && live?.prefix===target.prefix;
            };
            if(window.BAOStoryVoice?.playPhoneMessage){
              const voiceStatus=$('small','bp-muted');voiceStatus.setAttribute('role','status');voiceStatus.setAttribute('aria-live','polite');voiceStatus.classList.add('bp-voice-status');
              const settings=$('button','','聲音設定');settings.type='button';settings.setAttribute('aria-label','角色語音設定');
              settings.onclick=()=>{more.open=false;window.BAOStoryVoice.openSettings({actorId:target.group?null:target.senderId,active});};
              addMore(settings);
              area.insertBefore(voiceStatus,form);
              decorateRow=(row,item,index)=>{
                if(item.from==='me'||!item.text?.trim())return;
                const senderId=item.senderId||(!target.group?target.senderId:'');
                if(!senderId||!(target.group?target.members:[target.senderId]).includes(senderId))return;
                const play=$('button','bp-message-playback');
                const voiceMessage=item.kind==='voice';
                if(voiceMessage){
                  const bubble=row.querySelector('.bp-bubble');
                  const label=$('strong','bp-voice-bubble-title','語音訊息');
                  const hint=$('small','bp-muted bp-voice-bubble-hint','點按播放');
                  const transcript=$('details','bp-voice-transcript');
                  transcript.append($('summary','','查看文字'),$('div','',item.text),$('small','bp-voice-source-note','尚未生成的語音可能消耗燈火，確認後才會播放。'));
                  bubble.replaceChildren(label,hint,transcript);
                  bubble.classList.add('bp-voice-bubble');
                  row.dataset.voiceMessage='1';
                }
                play.type='button';play.dataset.voicePhonePlay='1';play.dataset.voicePhoneLabel=voiceMessage?'播放語音訊息':'朗讀角色訊息';
                let playing=false;
                const playbackState=state=>{
                  playing=state;play.dataset.voicePhonePlaying=state?'1':'0';
                  play.replaceChildren(storyHomeIcon(state?'stop':voiceMessage?'play':'speaker'));
                  if(!voiceMessage)play.append($('span','',state?'停止朗讀':'朗讀訊息'));
                  play.setAttribute('aria-label',state?'停止朗讀':play.dataset.voicePhoneLabel+'（'+(voiceMessage&&window.BAOCreditsPilot?.hasAccountSession?.()&&window.BAOStoryVoice.playbackSource()==='裝置'?'夜灣語音或裝置聲音':window.BAOStoryVoice.playbackSource())+'）');
                  play.title=state?'停止朗讀':play.dataset.voicePhoneLabel;
                };
                playbackState(false);
                const valid=()=>{
                  if(!active()||!row.isConnected)return false;
                  const live=phoneSource(),messages=threadId?live?.threads.find(t=>t.id===threadId)?.messages:live?.chat;
                  const current=messages?.[index];
                  return !!current&&current.from===item.from&&current.senderId===item.senderId&&current.senderName===item.senderName&&current.text===item.text&&current.time===item.time&&current.kind===item.kind;
                };
                play.onclick=()=>{
                  if(playing){window.BAOStoryVoice.stopPlayback();voiceStatus.textContent='已停止播放。';return;}
                  window.BAOStoryVoice.playPhoneMessage({senderId,senderName:item.senderName||config.contacts.find(c=>c.id===senderId)?.name||senderId,text:item.text,target,active:valid,voiceMessage,replayIdentity:['message',index,item.from,item.senderId,item.senderName,item.text,item.time,item.kind],status:t=>{voiceStatus.textContent=t;},onPlaybackState:playbackState});
                };
                if(voiceMessage)row.querySelector('.bp-bubble').prepend(play);
                else{
                  const bubble=row.querySelector('.bp-bubble');
                  const menu=$('details','bp-message-menu');
                  const summary=$('summary','bp-message-summary');summary.title='訊息操作';
                  bubble.replaceWith(menu);summary.append(bubble);
                  play.classList.add('bp-message-menu-action');
                  add(menu,summary,play);
                  summary.addEventListener('contextmenu',e=>{e.preventDefault();menu.open=true;});
                  menu.addEventListener('toggle',()=>{if(!menu.open&&playing)window.BAOStoryVoice.stopPlayback();});
                }
              };
              rows().forEach(row=>{const index=Number(row.dataset.phoneMessageIndex);decorateRow(row,phoneRows[index],index);});
            }
            dmPhotos=window.BAOPhoneDMPhotos?.mount({form,thread,target,active,refresh:render,historyPlan,onHistoryChange:()=>view.layout?.(),composerIcon:storyHomeIcon('plus')});
            const state=ownerState,card=ownerCharacter,photoDraft=dmPhotos;
            const recipientValid=()=>{
              if(GameState.current!==state||App.activeCharacter!==card)return false;
              const live=chatPhotoTarget(phoneSource(),threadId,state);
              return live?.key===target.key&&live?.prefix===target.prefix;
            };
            const draftClear=()=>!input.value.trim()&&!photoDraft?.image&&!photoDraft?.busy;
            if(!target.group&&window.BAOStoryVoice?.openCall){
              const call=$('button','bp-conversation-icon');call.type='button';call.setAttribute('aria-label','開始角色語音通話');call.append(storyHomeIcon('phone'));
              call.onclick=()=>window.BAOStoryVoice.openCall({target,portrait:contactAvatar(config.contacts.find(c=>c.id===target.senderId)?.name||(!threadId?displayName():'')),active,draftClear,closePhone:()=>{if(active())close();},
                realtimeContext:(details=true)=>{
                  if(!active())return null;
                  const live=phoneSource(),state=GameState.current;
                  const access=threadId?Puzzles?.access(live,state?.phoneInteractions,{app:'kakao',id:threadId}):null;
                  if(threadId&&(!access?.exists||access.locked||access.hidden))return null;
                  return window.BAOStoryRealtimeVoice?.actorContext({target,display:live,state,card:App.activeCharacter,config:App.config,details,
                    clock:window.BAOPhonePlayerCore?.clockDisplay(live,state),
                    resolveActor:name=>window.BAOEpisodicMemory?.resolveActor(state,name),
                    readTimeline:id=>window.BAONPCTimeline?.snapshot(id),
                    worldbookCore:window.YoruWorldbookLibraryCore,
                    canReadActors:(entry,actors)=>window.BAOEpisodicMemory?.canRead(entry,actors,state)===true})||null;
                },refreshPhone:()=>{
                  if(!active())return;
                  config=phoneSource();render();
                  // Rendering replaces the button that opened the call.
                  screen.querySelector('[aria-label="開始角色語音通話"]')?.focus({preventScroll:true});
                }});
              header.insertBefore(call,more);
            }
            voicePanel=window.BAOStoryVoiceMessages?.mountPhone({form,thread,target,messages:phoneRows,active,recipientValid,draftClear,composerIcon:storyHomeIcon('mic'),
              onHistoryChange:()=>view.layout?.(),onUncertainHistory:()=>expandHistory(),
              refreshPhone:()=>{if(active()){config=phoneSource();render();}},closePhone:()=>{if(active())close();}});

          }
        }
        // Restore only after the chat is attached; do not force a later scroll
        // while the player may already be reading or handling a draft.
      } else if (profile) {
        add(area,appHeader('個人檔案'),image(ownerAvatar(),'bp-profile-avatar',ownerName().slice(0,1)||'●'),
          $('h2','bp-centered',ownerName() || '手機主人未指定'));
      } else {
        add(area,appHeader('聯絡人'));
        const mine = button('', 'kakao-profile','bp-friend');
        add(mine,image(ownerAvatar(),'bp-friend-avatar',ownerName().slice(0,1)||'●'),
          $('span','',ownerName() || '手機主人未指定')); area.append(mine);
        const requests=Core.visibleFriendRequests(config);
        if(requests.length){
          add(area,$('h4','bp-group-heading','好友申請'));
          for(const row of requests){
            const entry=button('','friend-open:'+row.id,'bp-friend');
            entry.setAttribute('aria-label','查看 '+row.name+' 的好友申請');
            add(entry,image('','bp-friend-avatar',row.name.slice(0,1)),add($('span','bp-track-meta'),$('strong','',row.name),$('small','bp-muted','想加你為好友')),$('small','bp-list-time',row.time||''));area.append(entry);
          }
        }
        add(area,$('h4','bp-group-heading','聯絡人'));
        if (config.chat.length || config.contactName || !config.threads.length) {
          const friend = button('', 'kakao-chat','bp-friend');
          const last=config.chat.at(-1);
          const meta=add($('span','bp-track-meta'),$('strong','',displayName()),$('small','bp-muted',last?.kind==='voice'?'語音訊息':last?.text||'尚無訊息'));
          add(friend,image(contactAvatar(),'bp-friend-avatar',displayName().slice(0,1)||'●'),meta,$('small','bp-list-time',last?.time||''));area.append(friend);
        }
        itemsFor('kakao').forEach((thread,index) => {
          const locked=accessFor({app:'kakao',id:thread.id}).locked;
          const friend=button('', 'thread:'+index,'bp-friend');
          const contact=thread.participants.length===1?config.contacts.find(item=>item.id===thread.participants[0]):null;
          const last=locked?null:thread.messages.at(-1);
          add(friend,image(locked?'':contact?.avatar||contactAvatar(contact?.name||''),'bp-friend-avatar',thread.participants.length>1?'群':threadName(thread).slice(0,1)),
            add($('span','bp-track-meta'),$('strong','',threadName(thread)),
              $('small','bp-muted',locked?'已鎖定':last?.kind==='voice'?'語音訊息':last?.text||'尚無訊息')),$('small','bp-list-time',last?.time||''));
          area.append(friend);
        });
      }
    } else if (page === 'photos' || page === 'notes') {
      const photos = page === 'photos';
      const items = itemsFor(page);
      add(area,appHeader(photos ? '相簿' : '備忘錄'));
      const selected = subpage ? items.find(item=>item.id===subpage) : null;
      if(selected && renderGate(area,{app:page,id:selected.id})){
        // Do not mount locked text or request locked images.
      } else if (selected) {
        add(area,$('h1','',selected.title || (photos?'照片':'筆記')));
        if (photos) add(area,image(selected.src,'bp-photo-full','照片'),$('p','bp-document',selected.caption),$('small','bp-muted',ownerState?.phoneUI?.photos?.some(item=>item.id===selected.id)?'故事事件取得':'作者預先提供'));
        else add(area,$('p','bp-document',selected.text));
      } else {
        const list=$('div',photos?'bp-photo-grid':'bp-notes-list');
        if (!items.length) emptyState(list,photos?'尚無照片':'尚無筆記',photos?'故事中實際收到的照片會出現在這裡。':'故事中實際取得或更新的筆記會出現在這裡。');
        items.forEach((item,index)=>{
          const row=button('', 'document:'+index,photos?'bp-photo-item':'bp-note-item');
          const locked=accessFor({app:page,id:item.id}).locked;
          if (photos) row.append(locked?$('div','bp-photo-thumb bp-image-fallback','🔒'):image(item.src,'bp-photo-thumb','照片'));
          add(row,$('strong','',item.title || (photos?'照片':'筆記')));
          if (!photos || locked) row.append($('small','bp-muted',locked?'🔒 已鎖定':item.text.slice(0,100)));
          list.append(row);
        });
        area.append(list);
        if(photos && window.BAOImageGeneration){
          const folder=$('details','bp-player-photo-folder');
          const collection=$('section','image-generation');add(folder,$('summary','','我的收藏'),collection);area.append(folder);
          imageCollectionCleanup=window.BAOImageGeneration.mountCollection(collection,{phone:true});
        }
      }
    } else if (page === 'x') {
      renderX(area);
    }
    add(screen,area);
  }
  // A visible social account is not proof of the NPC behind it. Use only
  // explicitly supplied handles and existing author IDs; never infer a link
  // from contact names, matching avatars or hidden posts.
  const xAccountKey = post => post?.from==='them' && post.authorHandle
    ? JSON.stringify([post.authorId || '',post.authorHandle]) : '';
  const xAccountAnchor = id => {
    const post=itemsFor('x').find(item=>item.id===id);
    const access=post && accessFor({app:'x',id});
    return xAccountKey(post) && access?.exists && !access.hidden && !access.locked ? post : null;
  };
  function paintXReaction(control,post,selected,repost=false){
    control.setAttribute('aria-pressed',String(selected));
    control.setAttribute('aria-label',repost?(selected?'取消轉發':'轉發'):(selected?'取消讚':'按讚'));
    const raw=(repost?post.reposts:post.likes)||'0';
    const n=/^[0-9]+$/.test(raw)?Number(raw):NaN;
    control.querySelector(repost?'.bp-x-repost-count':'.bp-x-like-count').textContent=Number.isSafeInteger(n)&&n<Number.MAX_SAFE_INTEGER?String(n+(selected?1:0)):raw;
  }
  const paintXLike=(control,post,liked)=>paintXReaction(control,post,liked);
  function toggleXReaction(id,repost=false){
    if(page!=='x'||ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||App.__requestPending||phoneSending)return;
    const shown=Puzzles?.likeTarget(config,ownerState.phoneInteractions,id),live=phoneSource();
    if(!shown||!live)return;
    const next=(repost?Puzzles.toggleRepost:Puzzles.toggleLike)(live,ownerState.phoneInteractions,id,Puzzles.likeFingerprint(shown));
    if(!next)return;
    const before=ownerState.phoneInteractions,had=Object.hasOwn(ownerState,'phoneInteractions');
    ownerState.phoneInteractions=next;
    try{if(App.saveStory(false)===false)throw Error('save');}
    catch(_){
      if(had)ownerState.phoneInteractions=before;else delete ownerState.phoneInteractions;
      window.BAOFeedback?.notify?.(repost?'這次轉發變更沒有保存，請再試一次。':'這次按讚沒有保存，請再試一次。','error');return;
    }
    const selected=(repost?Puzzles.repostedPosts:Puzzles.likedPosts)(live,next).some(post=>post.id===id);
    for(const control of root.querySelectorAll(repost?'.bp-x-repost':'.bp-x-like')){
      if(control.dataset.phoneAction===(repost?'x-repost:':'x-like:')+id){
        paintXReaction(control,shown,selected,repost);
        if(repost){const note=control.closest('.bp-tweet')?.querySelector('.bp-x-repost-note');if(note)note.hidden=!selected;}
      }
    }
  }
  function xComposeScope(source){
    const refs=window.BAOStoryLibrary?.refs?.()||{};
    return JSON.stringify([refs.storyId,refs.chapterId,source.userName,source.twitterHandle]);
  }
  function renderX(area) {
    const items=itemsFor('x');
    // An invisible parent must not swallow replies that are visible on their own.
    const ids=new Set(items.map(item=>item.id));
    const lookup=id=>items.find(item=>item.id===id);
    const opened=subpage.startsWith('post:') ? lookup(subpage.slice(5)) : null;
    const postLabel=tweet=>tweet.authorName || config.contacts.find(c=>c.id===tweet.authorId)?.name || tweet.authorId || ((tweet.from==='me'||config.twitterHandle.trim())?ownerName():'') || '使用者';
    const postHandle=tweet=>tweet.authorHandle || (!tweet.authorId&&(tweet.from==='me'||(!tweet.authorName&&config.twitterHandle.trim()))?config.twitterHandle:'');
    const postByline=tweet=>[postHandle(tweet),tweet.date].filter(Boolean).join(' · ');
    const repliesFor=tweet=>items.filter(item=>item.replyTo===tweet.id);
    const countFor=tweet=>{
      const actual=repliesFor(tweet).length;
      return actual ? String(Math.max(actual,Number(tweet.replies)||0)) : (tweet.replies || '0');
    };
    const cards=new Map(),Story=window.BAOPhoneStoryCore,photos=window.BAOPhoneDMPhotos;
    const publicPost=(source,id)=>source && Story?.xPublicPost(source.tweets,id,postId=>{
      const access=Puzzles?.access(source,ownerState?.phoneInteractions,{app:'x',id:postId});
      return !access || (access.exists && !access.locked && !access.hidden);
    });
    const active=()=>root && ownerState===GameState.current && ownerCharacter===App.activeCharacter && page==='x';
    const photoRows=()=>{
      if(!active() || !Story)return [];
      const live=phoneSource();
      return Story.xPhotoRows(Chat.messages,live?.tweets||[],id=>!!publicPost(live,id)).map(row=>{
        const post=live.tweets.find(t=>t.id===row.postId);
        return {...row,senderName:postLabel(post)};
      });
    };
    const mountPosts=()=>{if(photos?.mountXPosts)xPhotosCleanup=photos.mountXPosts({cards,rows:photoRows,
      active:row=>active() && photoRows().some(now=>now.postId===row.postId && now.message.id===row.message.id && now.signature===row.signature),refresh:render});};
    const composer=(post=null)=>{
      const form=$('form','bp-x-composer');form.dataset.phoneForm=post?'x-reply':'x-publish';
      const input=$('textarea');input.name='text';input.rows=2;input.maxLength=1200;
      input.placeholder=post?'回覆這則貼文…':'分享故事中的生活…';
      input.setAttribute('aria-label',post?'回覆 X 貼文':'發布 X 貼文');input.required=true;
      const send=$('button','',post?'回覆':'發布');send.type='submit';
      if(!post)xDraftScope=xComposeScope(config);
      form.append(input);
      if(post && publicPost(config,post.id)){
        const choice=$('label','bp-x-anonymous-choice');const anonymous=$('input');
        anonymous.type='checkbox';anonymous.name='anonymous';
        add(choice,anonymous,$('span','','以匿名小號留言（只送文字）'));
        form.append(choice);
      }
      form.append(send);area.append(form);
      if(photos && (!post || publicPost(config,post.id))){
        const location=subpage;
        dmPhotos=photos.mount({form,thread:area,target:{x:true,replyTo:post?.id||'',key:JSON.stringify(['x',xComposeScope(config),post?.id||'',post?.text||''])},composerIcon:storyHomeIcon('photos'),
          active:()=>active() && subpage===location && (!post || !!publicPost(phoneSource(),post.id)),refresh:render});
      }
    };
    const renderPost=(tweet,reply=false,openButton=false)=>{
      const row=$('article','bp-tweet'+(reply?' bp-x-comment':''));
      const name=postLabel(tweet);
      const byline=$('div','bp-x-byline');
      const account=xAccountAnchor(tweet.id);
      if(account && !subpage.startsWith('account:')){
        const profile=button('','x-account:'+tweet.id,'bp-x-account-link');
        profile.setAttribute('aria-label','查看 '+account.authorHandle+' 的帳號');
        add(profile,$('strong','',name),$('small','bp-muted',postByline(tweet)));
        byline.append(profile);
      }else add(byline,$('strong','',name),$('small','bp-muted',postByline(tweet)));
      const head=$('div','bp-x-post-header');
      add(head,image(tweet.avatar || (tweet.authorId && config.contacts.find(c=>c.id===tweet.authorId)?.avatar),'bp-x-avatar',name.slice(0,1)||'X'),byline);
      row.append(head);
      if(accessFor({app:'x',id:tweet.id}).locked){
        add(row,$('p','bp-muted','🔒 這則貼文尚未解鎖'));
      } else {
        const stats=$('div','bp-muted bp-x-stats');
        if(Puzzles?.likeTarget(config,ownerState?.phoneInteractions,tweet.id)){
          const like=button('','x-like:'+tweet.id,'bp-x-like');
          add(like,storyHomeIcon('heart'),$('span','bp-x-like-count'));
          paintXLike(like,tweet,Puzzles.likedPosts(config,ownerState?.phoneInteractions).some(post=>post.id===tweet.id));
          stats.append(like);
        }else stats.append($('span','','♡ '+(tweet.likes||'0')));
        stats.append($('span','','↩ '+countFor(tweet)));
        if(Puzzles?.likeTarget(config,ownerState?.phoneInteractions,tweet.id)){
          const selected=Puzzles.repostedPosts(config,ownerState?.phoneInteractions).some(post=>post.id===tweet.id);
          const repost=button('','x-repost:'+tweet.id,'bp-x-repost');
          add(repost,storyHomeIcon('repost'),$('span','bp-x-repost-count'));
          paintXReaction(repost,tweet,selected,true);stats.append(repost);
          const note=$('small','bp-x-repost-note','你已轉發');note.hidden=!selected;
          row.prepend(note);
        }else stats.append($('span','','↻ '+(tweet.reposts||'0')));
        add(row,$('p','bp-x-post-body',tweet.text),stats);
        const source={witness:'目擊者敘述',media:'媒體資訊',hearsay:'轉述／傳聞',unknown:'來源未明'}[tweet.sourceKind];
        if(source)row.append($('small','bp-x-source',source));
        if(publicPost(config,tweet.id))cards.set(tweet.id,row);
      }
      if(openButton)row.append(button((reply?'查看這則回覆及後續留言 · ':'查看貼文與留言 · ')+countFor(tweet),'x-post:'+tweet.id,'bp-x-open'));
      return row;
    };
    if(subpage.startsWith('account:')){
      const anchor=xAccountAnchor(subpage.slice(8));
      if(anchor){
        const accountKey=xAccountKey(anchor);
        const profile=$('div','bp-x-profile bp-x-account-profile');
        add(area,appHeader('帳號動態',true),profile);
        add(profile,$('h2','',anchor.authorName || anchor.authorHandle),
          $('div','bp-muted',anchor.authorHandle));
        const posts=items.filter(item=>xAccountKey(item)===accountKey && !!xAccountAnchor(item.id));
        posts.forEach(tweet=>area.append(renderPost(tweet,false,true)));
        mountPosts();return;
      }
      // The source may disappear or become locked after a rewind. Never
      // retain the previous profile or derive its existence from hidden data.
      subpage='';xAccountReturn='';
    }
    if(subpage.startsWith('post:') && opened){
      add(area,appHeader('貼文與回覆',true),renderPost(opened,false,false));
      const responses=repliesFor(opened);
      const heading=$('h3','bp-x-feed-heading','回覆 · '+responses.length);
      area.append(heading);
      if(!responses.length)area.append($('p','bp-muted bp-x-no-replies','目前還沒有回覆。'));
      // Every reply is addressable, including replies to replies. Opening it
      // records only that specific post as read through the existing save flow.
      responses.forEach(item=>area.append(renderPost(item,true,true)));
      if(!accessFor({app:'x',id:opened.id}).locked){
        composer(opened);
      }else renderGate(area,{app:'x',id:opened.id});
      mountPosts();return;
    }
    if(subpage==='compose'){
      area.append(appHeader('發文',true));composer();return;
    }
    if(subpage==='profile'){
      const profile=$('div','bp-x-profile');
      add(profile,image(ownerAvatar(),'bp-profile-avatar',ownerName().slice(0,1)||'X'),
        $('h2','',ownerName() || '帳號'),$('div','bp-muted',config.twitterHandle || '尚未設定帳號'));
      add(area,appHeader('個人資料',true),$('div','bp-x-banner'),profile);
      const own=items.filter(item=>item.from==='me'&&!item.authorId&&(!item.authorHandle||item.authorHandle===config.twitterHandle));
      if(!own.length)area.append($('p','bp-muted bp-x-empty','目前沒有自己的貼文'));
      own.forEach(tweet=>area.append(renderPost(tweet,false,true)));mountPosts();return;
    }
    const header=appHeader('X',true);
    const profileButton=button('','x-profile','bp-x-header-action');
    profileButton.setAttribute('aria-label','個人資料');profileButton.append(storyHomeIcon('user'));
    const composeButton=button('','x-compose','bp-x-header-action');
    composeButton.setAttribute('aria-label','發文');composeButton.append(storyHomeIcon('plus'));
    add(header,profileButton,composeButton);area.append(header);
    const roots=items.filter(item=>!item.replyTo || !ids.has(item.replyTo));
    if(!roots.length)area.append($('p','bp-muted bp-x-empty','目前沒有貼文'));
    roots.forEach(tweet=>area.append(renderPost(tweet,false,true)));
    mountPosts();
  }
  function openFriendRequest(id){
    if(ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||!Core.visibleFriendRequests(phoneSource()).some(row=>row.id===id))return;
    if(!markNotices(item=>item.app==='kakao'&&item.targetId==='friend-request:'+id))return;
    page='kakao';subpage='friend:'+id;render();
  }
  function openIgStory(id){
    if(ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||!igStoriesFor(phoneSource(),ownerState).some(row=>row.id===id))return;
    if(!markNotices(item=>item.app==='instagram'&&item.targetId===id))return;
    page='instagram';subpage='story:'+id;render();
  }
  function openIgPost(id){
    if(ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||!igPostsFor(phoneSource(),ownerState).some(row=>row.id===id))return;
    if(!markNotices(item=>item.app==='instagram'&&item.targetId==='post:'+id))return;
    page='instagram';subpage='post:'+id;render();
  }
  function mountIgPhoto(container,row,kind='story'){
    const isPost=kind==='post',label=isPost?'貼文':'限動';
    const Story=window.BAOPhoneStoryCore,Assets=window.BAOImageAssets,Generation=window.BAOImageGeneration;
    const ref=Story?.igPhotoRef(row,Chat.messages,kind);
    const scope=Assets?.scope();
    // Preserve the already published photo description without requiring
    // the player to purchase or configure a visual rendering.
    const fallback=$('div','bp-ig-photo-fallback');
    const description=$('p','bp-ig-photo-description',row.photoDescription);
    const hint=$('small','bp-ig-photo-hint');
    add(fallback,description,hint);container.append(fallback);
    if(!ref||!scope?.storyId||!scope?.chapterId||!scope.messageIds.includes(ref.messageId)||!Generation){
      hint.textContent='目前僅能查看照片描述';return;
    }
    const state=ownerState,character=ownerCharacter;
    let dead=false,clean=()=>{};
    imageCollectionCleanup=()=>{dead=true;clean();};
    const valid=()=>{
      if(dead||!container.isConnected||!root||page!=='instagram'||subpage!==kind+':'+row.id||
        ownerState!==state||GameState.current!==state||App.activeCharacter!==character)return false;
      const current=Assets.scope();
      if(current.storyId!==scope.storyId||current.chapterId!==scope.chapterId||!current.messageIds.includes(ref.messageId))return false;
      const live=(isPost?igPostsFor:igStoriesFor)(phoneSource(),state).find(item=>item.id===row.id);
      const now=live&&Story.igPhotoRef(live,Chat.messages,kind);
      return now?.key===ref.key&&now.signature===ref.signature&&now.messageId===ref.messageId;
    };
    hint.textContent='讀取照片…';
    void Promise.resolve().then(()=>Assets.list(scope.storyId)).then(all=>{
      if(!valid())return;
      const record=Assets.visible(all,scope).find(r=>r.messageId===ref.messageId&&r.dmKey===ref.key&&r.dmOffer===ref.signature);
      if(record){
        const thumb=Generation.thumbnail(record,true);clean=thumb.cleanup;
        thumb.img.classList.add('bp-ig-photo-image');
        thumb.img.alt=row.photoDescription;
        hint.textContent='讀取照片…';
        thumb.img.addEventListener('load',()=>{
          if(!valid()||!thumb.img.naturalWidth)return;
          thumb.img.classList.add('bp-ig-photo-ready');fallback.hidden=true;
        },{once:true});
        thumb.img.addEventListener('error',()=>{
          if(valid())hint.textContent='照片無法顯示，仍可閱讀描述。';
        },{once:true});
        // The shared thumbnail helper may replace a missing image with a
        // message instead of emitting an error; keep the description visible.
        container.append(thumb.img);
        if(thumb.img.complete&&thumb.img.naturalWidth){thumb.img.classList.add('bp-ig-photo-ready');fallback.hidden=true;}
        return;
      }
      const generate=$('button','bp-ig-photo-action');
      generate.type='button';generate.setAttribute('aria-label','生成'+label+'照片');
      add(generate,storyHomeIcon('photos'),$('span','','生成照片'));
      generate.onclick=()=>{
        if(!valid()||!window.BAOStoryImagePrompts)return;
        const view=BAOStoryImagePrompts.dialog(row.authorName+' 的'+label+'照片','將故事中已發布的照片描述視覺化。確認本次費用及資料傳送後才生成，預覽確認後保存在這則'+label+'，不會發布至現實社群。');
        view.overlay.style.zIndex='2147482100';
        Generation.attach(view,{scene:{id:ref.messageId,context:row.photoDescription},card:character,
          output:()=>({image_prompt:row.photoDescription}),profile:{value:''},
          dm:{ig:true,igPost:isPost,key:ref.key,signature:ref.signature,senderId:row.authorId,name:row.authorName,
            offer:{kind:'scene',description:row.photoDescription},valid,delivered:()=>{if(valid())render();}}});
        view.panel.append(view.status,view.close);
      };
      hint.replaceWith(generate);
    }).catch(()=>{if(valid())hint.textContent='照片讀取失敗，重新開啟'+label+'再試。';});
  }
  function renderInstagram() {
    // One circle per verified author. Keep navigation order independent of
    // read state so viewing a story never moves the next/previous target.
    const unreadIds=new Set(currentNotices().filter(item=>item.app==='instagram'&&item.targetId&&!item.read).map(item=>item.targetId));
    const byAuthor=new Map();
    for(const row of igStoriesFor(config,ownerState)){
      const key=JSON.stringify([row.authorId,row.authorName]);
      if(!byAuthor.has(key))byAuthor.set(key,[]);
      byAuthor.get(key).push(row);
    }
    const posts=igPostsFor(config,ownerState).slice().reverse();
    const selectedPost=posts.find(row=>subpage==='post:'+row.id);
    if(subpage.startsWith('post:')&&!selectedPost)subpage='';
    const groups=[...byAuthor.values()].reverse();
    const stories=groups.flat();
    const index=stories.findIndex(row=>subpage==='story:'+row.id);
    if(subpage.startsWith('story:')&&index<0)subpage='';
    add(screen,statusbar(true));
    const area=$('div','bp-insta');
    if(selectedPost){
      const row=selectedPost,detail=$('section','bp-ig-home bp-ig-post-detail');
      const heading=appHeader('貼文',true);
      const author=config.contacts.find(c=>c.id===row.authorId);
      const portrait=author?.avatar||(row.authorName===config.contactName?contactAvatar():'');
      const identity=$('div','bp-ig-post-identity');
      add(identity,image(portrait,'bp-ig-story-avatar',row.authorName.slice(0,1)), $('strong','',row.authorName),row.time?$('small','',row.time):null);
      if(row.visibility==='selected')identity.append($('small','bp-ig-audience','指定對象可見'));
      const article=$('article','bp-ig-post-content');
      if(row.photoDescription){const photo=$('div','bp-ig-photo bp-ig-post-photo');article.append(photo);mountIgPhoto(photo,row,'post');}
      article.append($('p','bp-ig-post-text',row.text));
      add(detail,heading,identity,article);
      if(row.visibility==='public'){
        const comments=$('section','bp-ig-comments');comments.setAttribute('aria-label','留言');
        const display=Puzzles?.forPrompt(config,ownerState?.phoneInteractions)||config;
        const rows=Core.orderedIgComments(display,row);
        comments.append($('h3','','留言'));
        for(const comment of rows){
          const line=$('div','bp-ig-comment');
          const name=comment.owner||comment.authorName;
          const avatar=comment.owner?ownerAvatar():config.contacts.find(c=>c.id===comment.authorId)?.avatar||(comment.authorName===config.contactName?contactAvatar():'');
          add(line,image(avatar,'bp-ig-story-avatar',name.slice(0,1)),add($('div','bp-ig-comment-copy'),$('strong','',name),$('p','',comment.text)));
          comments.append(line);
        }
        const form=$('form','bp-ig-story-reply bp-ig-comment-form');form.dataset.phoneForm='ig-post-comment';
        const input=$('textarea');input.name='text';input.required=true;input.maxLength=1000;input.rows=1;input.placeholder='新增留言…';input.setAttribute('aria-label','公開貼文留言');
        const submit=$('button','bp-ig-icon-button');submit.type='submit';submit.setAttribute('aria-label','發送公開留言');submit.append(storyHomeIcon('send'));
        add(form,input,submit);comments.append(form);detail.append(comments);
      }
      add(screen,detail);return;
    }
    if(subpage.startsWith('story:')){
      const row=stories[index];
      screen.classList.add('bp-ig-story-screen');
      const detail=$('section','bp-ig-story-view');
      detail.setAttribute('aria-label','限時動態');
      const progress=$('div','bp-ig-story-progress');
      progress.setAttribute('role','img');
      const authorStories=byAuthor.get(JSON.stringify([row.authorId,row.authorName]))||[row];
      const authorIndex=authorStories.findIndex(item=>item.id===row.id);
      progress.setAttribute('aria-label','第 '+(authorIndex+1)+' 則，共 '+authorStories.length+' 則');
      authorStories.forEach((item,i)=>{const segment=$('span',i===authorIndex?'bp-ig-progress-current':unreadIds.has(item.id)?'':'bp-ig-progress-past');segment.setAttribute('aria-hidden','true');progress.append(segment);});
      const author=config.contacts.find(c=>c.id===row.authorId);
      const portrait=author?.avatar||(row.authorName===config.contactName?contactAvatar():'');
      const heading=$('header','bp-ig-story-heading');
      const identity=$('div','bp-ig-story-identity');
      add(identity,$('strong','',row.authorName),row.time?$('small','',row.time):null);
      if(row.visibility==='selected')identity.append($('small','bp-ig-audience','指定對象可見'));
      const dismiss=button('','back','bp-ig-icon-button bp-ig-story-close');dismiss.setAttribute('aria-label','返回動態');dismiss.append(storyHomeIcon('back'));
      add(heading,dismiss,image(portrait,'bp-ig-story-avatar',row.authorName.slice(0,1)),identity);
      const body=$('div','bp-ig-story-body');
      const navButton=(offset,label)=>{
        const target=stories[index+offset];if(!target)return $('span','bp-ig-story-spacer');
        const control=button('','ig-story:'+target.id,'bp-ig-icon-button bp-ig-story-arrow'+(offset>0?' bp-ig-next':''));
        control.setAttribute('aria-label',label);control.append(storyHomeIcon('back'));return control;
      };
      const copy=$('div','bp-ig-story-copy');copy.tabIndex=0;copy.setAttribute('aria-label','限動內容');
      if(row.photoDescription){const photo=$('div','bp-ig-photo');copy.classList.add('bp-ig-with-photo');copy.append(photo);mountIgPhoto(photo,row);}
      copy.append($('p','bp-ig-story-text',row.text));
      add(body,navButton(-1,'上一則限動'),copy,navButton(1,'下一則限動'));
      const form=$('form','bp-ig-story-reply');form.dataset.phoneForm='ig-story-reply';
      const input=$('textarea');input.name='text';input.required=true;input.maxLength=1000;input.rows=1;input.placeholder='回覆 '+row.authorName+'…';input.setAttribute('aria-label','限動私人回覆');
      const submit=$('button','bp-ig-icon-button');submit.type='submit';submit.setAttribute('aria-label','傳送回覆');submit.append(storyHomeIcon('send'));
      const resizeReply=()=>{input.style.height='auto';input.style.height=Math.min(88,Math.max(44,input.scrollHeight))+'px';};
      input.addEventListener('input',resizeReply);add(form,input,submit);
      add(detail,progress,heading,body,form);add(area,detail);add(screen,area);
      dismiss.focus({preventScroll:true});return;
    }
    if(!subpage){
      const home=$('div','bp-ig-home');
      const header=appHeader('Instagram',true);
      const profile=$('div','bp-ig-owner');
      add(profile,image(ownerAvatar(),'bp-ig-profile',ownerName().slice(0,1)||'●'),$('h2','',ownerName()||'手機主人未指定'));
      add(home,header,profile);
      if(stories.length){
        const list=$('div','bp-ig-story-list');
        list.setAttribute('aria-label','限時動態');
        groups.forEach(group=>{
          const firstUnread=group.find(item=>unreadIds.has(item.id));
          const row=firstUnread||group[0],unread=Boolean(firstUnread);
          const entry=button('','ig-story:'+row.id,'bp-ig-story-entry'+(unread?' bp-ig-unread':''));
          entry.setAttribute('aria-label',row.authorName+'的限時動態'+(unread?'，未讀':''));
          const actor=config.contacts.find(c=>c.id===row.authorId);
          const portrait=actor?.avatar||(row.authorName===config.contactName?contactAvatar():'');
          const ring=$('span','bp-ig-story-ring');
          ring.append(image(portrait,'bp-ig-story-avatar',row.authorName.slice(0,1)));
          add(entry,ring,$('span','bp-ig-story-name',row.authorName));
          list.append(entry);
        });
        home.append(list);
      }else home.append($('p','bp-muted bp-ig-empty',posts.length?'目前沒有限時動態':'目前沒有新的動態'));
      if(posts.length){
        const feed=$('section','bp-ig-post-feed');feed.setAttribute('aria-label','貼文');
        for(const row of posts){
          const unread=unreadIds.has('post:'+row.id),entry=button('','ig-post:'+row.id,'bp-ig-post-entry');
          entry.setAttribute('aria-label',row.authorName+'的貼文'+(unread?'，未讀':''));
          const actor=config.contacts.find(c=>c.id===row.authorId),portrait=actor?.avatar||(row.authorName===config.contactName?contactAvatar():'');
          const identity=$('span','bp-ig-post-identity');
          add(identity,image(portrait,'bp-ig-story-avatar',row.authorName.slice(0,1)), $('strong','',row.authorName),row.time?$('small','',row.time):null);
          if(row.visibility==='selected')identity.append($('small','bp-ig-audience','指定對象可見'));
          const summary=$('span','bp-ig-post-summary',unread?(row.photoDescription?'新照片貼文':'新貼文'):row.text);
          add(entry,identity,summary);feed.append(entry);
        }
        home.append(feed);
      }
      if(config.instagram.video||config.instagram.selfVideo||config.instagram.messages.length){
        const call=button('視訊通話','ig-call','bp-ig-call-entry');
        const callRow=$('div','bp-ig-call-row');
        add(callRow,$('span','',config.instagram.callerName||displayName()),call);home.append(callRow);
      }
      add(screen,home);return;
    }
    if (subpage !== 'video') {
      add(area,image(config.instagram.avatar,'bp-insta-avatar',config.instagram.callerName.slice(0,1)||'●'),
        $('h2','',config.instagram.callerName || displayName()),
        $('p','','Instagram 視訊通話'),$('p','bp-call-ringing','來電中…'));
      const actions=$('div','bp-call-actions');
      add(actions,button('✕','hangup','bp-round bp-danger'),button('✓','accept','bp-round bp-accept'));
      area.append(actions);
    } else {
      if (config.instagram.video) {
        const video=$('video','bp-call-video');
        video.src=config.instagram.video; video.autoplay=true; video.loop=true; video.muted=true; video.playsInline=true;
        video.setAttribute('playsinline','');
        video.addEventListener('click',()=>{video.muted=false; void video.play().catch(()=>{});});
        area.append(video);
        void video.play().catch(()=>{});
      }
      const name=$('div','bp-video-heading');
      const timer=$('span','', '00:00'); timer.dataset.phoneDuration='';
      add(name,$('strong','',config.instagram.callerName || displayName()),timer);
      area.append(name);
      const self=$('div','bp-self-video'); self.setAttribute('aria-label','我的畫面');
      if(config.instagram.selfVideo) {
        const video=$('video');video.src=config.instagram.selfVideo;video.muted=true;video.loop=true;video.autoplay=true;video.playsInline=true;
        self.append(video);void video.play().catch(()=>{});
      } else self.textContent='我';
      self.addEventListener('pointerdown',startDrag);
      area.append(self);
      const float=$('div','bp-video-messages');float.setAttribute('aria-live','polite');
      area.append(float);
      const actions=$('div','bp-video-actions');
      [['⇄','flip'],['🎤','mute'],['▣','camera'],['✕','hangup']].forEach(([glyph,action])=>actions.append(button(glyph,action,'bp-round'+(action==='hangup'?' bp-danger':''))));
      area.append(actions);
      const form=$('form','bp-video-form');form.dataset.phoneForm='video';
      const input=$('input'); input.name='text'; input.placeholder='輸入訊息…';input.setAttribute('aria-label','視訊文字訊息');input.maxLength=1000;input.required=true;
      const send=$('button','', '➤');send.type='submit';add(form,input,send);area.append(form);
      callStart=Date.now(); callTimer=window.setInterval(()=>{
        if (!root || !root.querySelector('[data-phone-duration]')) return;
        const sec=Math.floor((Date.now()-callStart)/1000);
        root.querySelector('[data-phone-duration]').textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');
      },1000);
      let total=0;
      config.instagram.messages.forEach(msg=>{total+=msg.delay * 1000;
        messageTimers.push(window.setTimeout(()=>pushVideoMessage(msg.text,msg.from),total));
      });
    }
    add(screen,area);
  }
  function pushVideoMessage(text,from) {
    const host=root?.querySelector('.bp-video-messages');
    if (!host) return;
    const el=$('p','bp-video-msg', (from==='me'?'我: ':config.instagram.callerName+': ')+text);
    host.append(el);
    while(host.childElementCount>3) host.firstElementChild.remove();
    messageTimers.push(window.setTimeout(()=>el.remove(),6500));
  }
  function startDrag(e) {
    if (e.button !== 0 || !e.currentTarget) return;
    const node=e.currentTarget, box=node.getBoundingClientRect(), parent=node.parentElement.getBoundingClientRect();
    selfDragging={node,offsetX:e.clientX-box.left,offsetY:e.clientY-box.top,parent};
    node.setPointerCapture(e.pointerId);
    node.addEventListener('pointermove',dragSelf); node.addEventListener('pointerup',endDrag,{once:true});
    node.addEventListener('pointercancel',endDrag,{once:true});
  }
  function dragSelf(e) {
    if (!selfDragging || e.currentTarget!==selfDragging.node) return;
    const {node,parent,offsetX,offsetY}=selfDragging;
    const left=Math.max(0,Math.min(parent.width-node.offsetWidth,e.clientX-parent.left-offsetX));
    const top=Math.max(0,Math.min(parent.height-node.offsetHeight,e.clientY-parent.top-offsetY));
    node.style.left=left+'px';node.style.top=top+'px';node.style.right='auto';
  }
  function endDrag(e) {e.currentTarget.removeEventListener('pointermove',dragSelf);selfDragging=null;}
  function renderSpotify() {
    add(screen,statusbar(true));
    const area=$('div','bp-spotify');
    if (expanded && trackIndex>=0) {
      add(area,appHeader('正在播放'),image(currentTrack().cover || config.spotify.cover,'bp-now-cover','♫'));
      add(area,$('h2','',currentTrack().title),$('p','bp-muted',currentTrack().artist));
      const seek=$('input','bp-seek');seek.type='range';seek.min='0';seek.max=String(currentTrack().duration);seek.value=String(Math.floor(position));seek.dataset.phoneSeek='';
      area.append(seek);
      const progress=$('div','bp-progress-time');
      add(progress,$('span','bp-current-time',fmtTime(position)),$('span','',fmtTime(currentTrack().duration)));
      area.append(progress);
      const controls=$('div','bp-player-actions');
      [['⤨','shuffle'],['⏮','previous'],[playing?'❚❚':'▶','toggle'],['⏭','next'],['↻','loop']].forEach(([glyph,action])=>controls.append(button(glyph,action,'bp-player-button'+(action==='toggle'?' bp-play-main':''))));
      area.append(controls);
    } else {
      const cover=image(config.spotify.cover,'bp-playlist-cover','♫');
      add(area,cover,$('h1','',config.spotify.playlistName || '我的播放清單'),
        $('p','bp-muted',(config.spotify.creator||config.userName||'我')+' · '+config.spotify.tracks.length+' 首'));
      const controls=$('div','bp-spotify-tools');
      add(controls,$('span','', '↓   ↗   ···'),button('▶','play-first','bp-spotify-play'));area.append(controls);
      config.spotify.tracks.forEach((track,i) => {
        const row=button('','track:'+i,'bp-track'+(trackIndex===i?' bp-track-current':''));
        add(row,$('span','bp-track-icon',trackIndex===i?'♫':'♪'),
          add($('span','bp-track-meta'),$('strong','',track.title),$('small','bp-muted',track.artist)),
          $('span','bp-muted','···'));
        area.append(row);
      });
      if(trackIndex>=0) {
        const mini=$('div','bp-mini');
        const launch=button('', 'expand','bp-mini-open');
        add(launch,image(currentTrack().cover || config.spotify.cover,'bp-mini-cover','♫'),
          add($('span','bp-track-meta'),$('strong','',currentTrack().title),$('small','',currentTrack().artist)));
        add(mini,launch,button(playing?'❚❚':'▶','toggle','bp-mini-toggle'));
        const bar=$('div','bp-mini-progress');
        const fill=$('div','bp-mini-fill');fill.style.width=(position/currentTrack().duration*100)+'%';
        bar.append(fill);mini.append(bar);area.append(mini);
      }
    }
    add(screen,area);
  }
  function currentTrack() { return config.spotify.tracks[trackIndex] || {title:'',artist:'',duration:180}; }
  function fmtTime(s) { const sec=Math.max(0,Math.floor(s||0));return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'); }
  function updateProgress() {
    if (!root || page!=='spotify') return;
    const track=currentTrack();
    root.querySelectorAll('[data-phone-seek]').forEach(x=>{ if(document.activeElement!==x) x.value=String(Math.floor(position)); });
    const text=root.querySelector('.bp-current-time');if(text) text.textContent=fmtTime(position);
    const fill=root.querySelector('.bp-mini-fill');if(fill) fill.style.width=(position/track.duration*100)+'%';
  }
  function selectTrack(index, autoplay = true) {
    if (!config.spotify.tracks.length) return;
    trackIndex=(index+config.spotify.tracks.length)%config.spotify.tracks.length;
    const track=currentTrack();if(audio) {audio.pause();audio.src='';audio=null;}
    position=0;playing=autoplay;
    if(track.audio) {
      audio=new Audio(track.audio);audio.preload='metadata';audio.loop=loop;
      audio.addEventListener('ended',()=>nextTrack());
      audio.addEventListener('timeupdate',()=>{position=audio.currentTime;updateProgress();});
      if(autoplay) void audio.play().catch(()=>{playing=false;render();});
    } else if(autoplay) {
      // Simulate progress for tracks without audio; never call a provider.
    }
    window.clearInterval(messageFade);
    messageFade=window.setInterval(()=>{
      if(!playing || !root || page!=='spotify') return;
      if(!audio) {position+=1;if(position>=currentTrack().duration) nextTrack();else updateProgress();}
    },1000);
    render();
  }
  function nextTrack(direction=1) {
    if(!config.spotify.tracks.length)return;
    if(loop && direction===1 && position>=currentTrack().duration) {position=0;if(audio){audio.currentTime=0;void audio.play().catch(()=>{});} updateProgress();return;}
    const index=shuffle?Math.floor(Math.random()*config.spotify.tracks.length):(trackIndex+direction+config.spotify.tracks.length)%config.spotify.tracks.length;
    selectTrack(index,true);
  }
  function toggleTrack() {
    if(trackIndex<0){selectTrack(0,true);return;}
    playing=!playing;
    if(audio){if(playing) void audio.play().catch(()=>{playing=false;render();});else audio.pause();}
    render();
  }
  function sendToStory(text, medium, post=null, dm=null, anonymous=false) {
    if (!App.config || typeof App.sendMessage !== 'function' || (dm && !dm.current())) return;
    if (App.__requestPending || phoneSending) { window.BAOFeedback?.notify?.('故事仍在回覆中，請稍後再傳送。','error');return; }
    if (!document.getElementById('user-input')) return;
    const outgoingImage=dm?.image;
    if(outgoingImage && (!App.phoneImageTickets || !window.BAOStoryImages?.preparePhone)){
      dm.error('照片功能尚未完整載入，請重新整理後再試。');return;
    }
    if(outgoingImage && dm.imageRoute!==BAOStoryImagesCore.routeKey(App.config.api)){
      dm.error('照片的 Vision 路徑已改變，請重新選圖並確認。');return;
    }
    let xPrefix='';
    // Fully public text replies and image posts share the same explicit
    // player-owned publication. A visible reply with a hidden ancestor
    // retains its existing text-only path; never expand photo permissions.
    const publicTarget=medium==='X' && post && window.BAOPhoneStoryCore?.xPublicPost(
      config.tweets,post.id,id=>{
        const access=accessFor({app:'x',id});
        return access.exists && !access.locked && !access.hidden;
      });
    if(anonymous && (medium!=='X'||!post||!publicTarget||dm?.image)){
      window.BAOFeedback?.notify?.('這則留言目前無法使用小號，請重新開啟貼文。','error');return;
    }
    if(medium==='X' && (dm?.image || !post || publicTarget)){
      const Story=window.BAOPhoneStoryCore;
      const alias=anonymous?(Story.xAliasFromHistory(Chat.messages,GameState.current.phoneUI?.tweets)||
        '@night_'+crypto.randomUUID().replace(/-/g,'').slice(0,12)):'';
      if(alias&&!Story.xAliasAvailable(config.tweets,alias,config.twitterHandle)){
        window.BAOFeedback?.notify?.('目前無法使用這個小號，請返回故事後再試。','error');return;
      }
      xPrefix=Story.xPublishPrefix('player-x-'+crypto.randomUUID(),post?.id||'',alias);
      if(!xPrefix){(dm?.error || window.alert)('無法識別公開貼文，請重新開啟 X。');return;}
    }
    let nextText='';
    if(xPrefix){nextText=xPrefix+text;}
    else if(medium==='好友申請'){
      const live=phoneSource(),row=Core.visibleFriendRequests(live).find(item=>item.id===post?.id&&item.name===post?.name);
      if(!row||ownerState!==GameState.current||ownerCharacter!==App.activeCharacter||!['accept','decline'].includes(post.choice))return;
      if(post.choice==='accept'&&(live.contacts.length>=30||live.threads.length>=30))return;
      nextText=window.BAOPhoneStoryCore.friendChoiceText(row,post.choice);
    }
    else if(medium==='Instagram 公開留言'){
      const row=igPostsFor(phoneSource(),ownerState).find(item=>item.visibility==='public'&&Core.igPostKey(item)===Core.igPostKey(post));
      if(!row||ownerState!==GameState.current||ownerCharacter!==App.activeCharacter)return;
      const prefix=window.BAOPhoneStoryCore.igCommentPrefix('player-ig-'+crypto.randomUUID(),row,ownerName());
      if(!prefix)return;
      nextText=prefix+text;
    }
    else if(medium==='Instagram 限動'){
      const row=igStoriesFor(phoneSource(),ownerState).find(item=>item.id===post?.id&&item.authorId===post?.authorId&&item.authorName===post?.authorName&&item.text===post?.text&&item.visibility===post?.visibility&&JSON.stringify(item.audience||null)===JSON.stringify(post?.audience||null));
      if(!row||ownerState!==GameState.current||ownerCharacter!==App.activeCharacter)return;
      nextText='【Instagram｜限動回覆：'+JSON.stringify([row.id,row.authorId,row.authorName])+'】'+text;
    }
    else if(medium==='X' && post){
      const author=post.authorName || post.authorHandle || config.userName || '使用者';
      const quoted=post.text.replace(/\s+/g,' ').slice(0,120);
      nextText='【X｜回覆貼文 ID：'+post.id+'｜發文者：'+author+'｜原文：'+quoted+'】'+text;
    }else{
      const recipient=medium.startsWith('Instagram') ? (config.instagram.callerName||displayName()) : threadName(selectedThread());
      const threadContext=medium==='KakaoTalk' && selectedThread() ? '｜聊天室 ID：'+selectedThread().id : '';
      nextText=(dm?.group ? dm.prefix : '【'+medium+'｜對 '+recipient+' 發送訊息'+threadContext+'】')+text+(dm?.receipt || '');
    }
    let imageTicket;
    if(outgoingImage){
      const state=GameState.current,card=App.activeCharacter,threadId=activeThread;
      const originalTarget=medium==='KakaoTalk'?chatPhotoTarget(phoneSource(),threadId,state):null;
      if(medium==='KakaoTalk'&&(!originalTarget||originalTarget.key!==dm.key||originalTarget.prefix!==dm.prefix)){
        dm.error('照片的原收件範圍已改變，請回到對話重新選圖。');return;
      }
      const originalXScope=xComposeScope(config);
      const postFingerprint=t=>JSON.stringify([t.id,t.authorId,t.authorName,t.from,t.replyTo,t.text]);
      const originalPost=post && postFingerprint(post);
      const valid=()=>{
        if(GameState.current!==state || App.activeCharacter!==card)return false;
        const live=phoneSource();
        if(medium==='X'){
          if(!live?.apps.includes('x')||xComposeScope(live)!==originalXScope)return false;
          if(!post)return true;
          const target=window.BAOPhoneStoryCore.xPublicPost(live.tweets,post.id,id=>{
            const access=Puzzles?.access(live,state.phoneInteractions,{app:'x',id});
            return !access || (access.exists && !access.locked && !access.hidden);
          });
          return !!target && postFingerprint(target)===originalPost;
        }
        const target=chatPhotoTarget(live,threadId,state);
        return !!originalTarget && target?.key===originalTarget.key && target?.prefix===originalTarget.prefix;
      };
      try{
        if(dm.confirmedRoute && dm.confirmedRoute===BAOStoryImagesCore.routeKey(App.config.api))
          App.config.api.visionConfirmedRoute=dm.confirmedRoute;
        imageTicket=window.BAOStoryImages.stagePhoneImage(outgoingImage,{text:nextText,valid,delivered:()=>dm.delivered?.(outgoingImage)});
      }catch(error){dm.error(error.message);return;}
    }
    // Phone actions use the existing story request lifecycle directly. The
    // story composer's draft is a different interaction, never a transport.
    const draftInput=root?.querySelector('textarea[data-phone-draft-key]');
    const draftKey=draftInput?.dataset.phoneDraftKey;
    const submittedDraft=textDrafts.get(draftKey);
    const draftState=ownerState,draftCharacter=ownerCharacter;
    const sendingView=JSON.stringify([page,subpage,activeThread]);
    const send=async()=>{
      const before=Chat.messages.at(-1)?.id;
      const result=await App.sendMessage(undefined,{kind:'phone',text:nextText,imageTicket});
      if(GameState.current===draftState&&App.activeCharacter===draftCharacter&&Chat.messages.at(-1)?.role==='assistant'&&Chat.messages.at(-1).id!==before){
        if(textDrafts.get(draftKey)===submittedDraft){
          if(draftInput?.isConnected&&draftInput.value.trim()===text.trim())draftInput.value='';
          textDrafts.delete(draftKey);
        }
      }
      return result;
    };
    if(medium==='KakaoTalk'&&!outgoingImage){
      const input=root?.querySelector('.bp-composer textarea[name=text]'),thread=root?.querySelector('.bp-thread');
      const state=ownerState,card=ownerCharacter,threadId=activeThread;
      const sameView=()=>root&&ownerState===state&&GameState.current===state&&ownerCharacter===card&&App.activeCharacter===card&&page==='kakao'&&subpage==='chat'&&activeThread===threadId;
      const before=Chat.messages.at(-1)?.id;
      phoneSending=true;
      const bubble=$('div','bp-chat-row bp-mine bp-pending-message');add(bubble,$('div','bp-message-body')).firstElementChild.append($('span','bp-bubble',text),$('small','bp-muted','傳送中…'));
      if(input){input.value='';input.disabled=true;}if(thread){thread.append(bubble);thread.scrollTop=thread.scrollHeight;}
      const submit=root?.querySelector('.bp-composer button[type=submit]');if(submit)submit.disabled=true;
      const finish=()=>{
        phoneSending=false;
        if(!sameView())return;
        if(Chat.messages.at(-1)?.role==='assistant'&&Chat.messages.at(-1).id!==before){config=phoneSource();render();return;}
        bubble.remove();if(input?.isConnected){input.disabled=false;if(!input.value)input.value=text;input.dispatchEvent(new Event('input'));}
        if(submit?.isConnected)submit.disabled=false;
        dm?.error('未完成回覆，訊息已保留，可再次傳送。');
      };
      void Promise.resolve().then(send).then(finish,finish);
    }else if(dm){
      const before=Chat.messages.at(-1)?.id;
      dm.error(dm.x?'等待公開貼文回覆…':dm.group?'等待群聊回覆…':'等待私訊回覆…');
      const finish=()=>{
        if(!root||ownerState!==draftState||GameState.current!==draftState||App.activeCharacter!==draftCharacter||JSON.stringify([page,subpage,activeThread])!==sendingView)return;
        if(Chat.messages.at(-1)?.role==='assistant' && Chat.messages.at(-1).id!==before){
          if(medium==='X'&&!post&&subpage==='compose')subpage='';
          config=phoneSource();render();
        }else{
          (dmPhotos||dm).error(outgoingImage?'未完成回覆，照片與文字已保留，可確認後再次傳送。':'未完成回覆，文字已保留，可確認後再次傳送。');
        }
      };
      void Promise.resolve().then(send).then(finish,finish);
    }else{
      close();
      void send();
    }
  }
  function onSubmit(e) {
    const form=e.target.closest('form[data-phone-form]');
    if (!form)return;
    e.preventDefault();
    if(form.dataset.phoneForm==='unlock'){
      const target={app:form.dataset.targetApp,id:form.dataset.targetId};
      if(commitOpen(target,form.elements.namedItem('password').value,form.querySelector('.bp-unlock-status'))){markNotices(item=>item.app===target.app && item.targetId===target.id);render();}
      return;
    }
    const input=form.elements.namedItem('text');const value=input?.value.trim();
    if(form.dataset.phoneForm==='message' && dmPhotos){
      const pending=dmPhotos;
      if(pending.busy){pending.error('請等照片處理完成。');return;}
      if(!value && !pending.image)return;
      void pending.ready.then(()=>{
        if(pending!==dmPhotos)return;
        if(!pending.current()){pending.error('原收件範圍已改變，請重新開啟對話後確認。');return;}
        sendToStory(value || (pending.group?'傳給群組一張照片。':'傳給你一張照片。'),'KakaoTalk',null,pending);
      });
      return;
    }
    if(form.dataset.phoneForm==='x-reply'&&form.elements.namedItem('anonymous')?.checked){
      if(!value)return;
      if(dmPhotos?.x&&(dmPhotos.busy||dmPhotos.image)){
        dmPhotos.error('匿名小號只傳文字，請先移除待送照片。');return;
      }
      const post=config.tweets.find(item=>subpage==='post:'+item.id);
      if(post)sendToStory(value,'X',post,null,true);
      return;
    }
    if(['x-reply','x-publish'].includes(form.dataset.phoneForm) && dmPhotos?.x){
      const pending=dmPhotos;
      if(pending.busy){pending.error('請等照片處理完成。');return;}
      if(!value && !pending.image)return;
      const post=form.dataset.phoneForm==='x-reply'?config.tweets.find(item=>subpage==='post:'+item.id):null;
      if(form.dataset.phoneForm==='x-reply' && (!post || post.id!==pending.replyTo))return;
      void pending.ready.then(()=>{
        if(pending!==dmPhotos)return;
        if(!pending.current()){pending.error('貼文或帳號已改變，請重新開啟貼文後確認。');return;}
        sendToStory(value || '分享一張照片。','X',post,post && !pending.image?null:pending);
      });return;
    }
    if(!value)return;
    if(form.dataset.phoneForm==='ig-post-comment'){
      const row=igPostsFor(config,ownerState).find(item=>subpage==='post:'+item.id&&item.visibility==='public');
      if(row)sendToStory(value,'Instagram 公開留言',row);
      return;
    }
    if(form.dataset.phoneForm==='ig-story-reply'){
      const row=igStoriesFor(config,ownerState).find(item=>subpage==='story:'+item.id);
      if(row)sendToStory(value,'Instagram 限動',row);
      return;
    }
    if(form.dataset.phoneForm==='x-publish'){
      sendToStory(value,'X');
      return;
    }
    if(form.dataset.phoneForm==='x-reply'){
      const post=config.tweets.find(item=>subpage==='post:'+item.id);
      if(post && !accessFor({app:'x',id:post.id}).locked)sendToStory(value,'X',post);
      return;
    }
    sendToStory(value,form.dataset.phoneForm==='video'?'Instagram 視訊':'KakaoTalk');
  }
  function goBack(){
    if(page==='spotify' && expanded){expanded=false;return render();}
    if(page==='phone'&&subpage.startsWith('incoming:')){subpage='';return render();}
    if(page==='instagram'&&subpage){clearTimers();subpage='';return render();}
    if(page==='revealed'&&revealedKind==='inspect'){
      // An inspection opened from the role list returns to that list even
      // when the role already has an acquired desktop. A retry opened from
      // the desktop returns to that same desktop; neither action acquires data.
      subpage=inspectionReturn;inspectionReturn='';revealedKind='';return render();
    }
    if(page==='revealed'&&revealedKind){revealedKind='';return render();}
    if(page==='x' && subpage.startsWith('post:') && xAccountReturn){
      const origin=xAccountReturn;xAccountReturn='';
      if(origin==='profile'){subpage='profile';return render();}
      const anchor=xAccountAnchor(origin.slice(8));
      if(origin.startsWith('account:')&&anchor){subpage=origin;return render();}
    }
    if(['kakao','photos','notes','x','revealed'].includes(page) && subpage){subpage='';xAccountReturn='';return render();}
    return enterHome();
  }
  function onAction(e) {
    const target=e.target.closest('[data-phone-action]');if(!target || target.disabled)return;
    const action=target.dataset.phoneAction;
    if(action.startsWith('x-like:')&&page==='x')return toggleXReaction(action.slice(7));
    if(action.startsWith('x-repost:')&&page==='x')return toggleXReaction(action.slice(9),true);
    if (action==='launch')return open();
    if (action==='close')return root?.classList.contains('bp-story-unread')?readStory():close();
    if (action==='return-story'){close();document.getElementById('user-input')?.focus();return;}
    if (action.startsWith('notice:'))return openNotice(action.slice(7));
    if (action==='dismiss-notice'){eventNotice='';root?.querySelector('.bp-event-notice')?.remove();return;}
    if (action==='unlock')return enterHome();
    if (action==='home')return enterHome();
    if (action==='notifications'){page='notifications';subpage='';render();return;}
    if(action==='revealed'){page='revealed';subpage='';revealedKind='';inspectionReturn='';render();return;}
    if(action.startsWith('revealed:')&&page==='revealed'){
      const id=action.slice(9);
      if(revealedRows().some(row=>row.ownerId===id)){subpage=id;revealedKind='';render();}return;
    }
    if(action.startsWith('inspect-owner:')&&page==='revealed'){
      const id=action.slice('inspect-owner:'.length);
      if(inspectionOwners().some(row=>row.ownerId===id)){
        inspectionReturn=revealedKind===''&&subpage===id&&revealedRows().some(row=>row.ownerId===id)?id:'';
        subpage=id;revealedKind='inspect';render();
      }return;
    }
    if(action.startsWith('inspect-mode:')&&page==='revealed'){
      return stageInspection(action.slice('inspect-mode:'.length));
    }
    if(action.startsWith('revealed-app:')&&page==='revealed'){
      const kind=action.slice(13);
      if(revealedApps.some(([app])=>app===kind)&&revealedRows().some(row=>row.ownerId===subpage&&revealedAppMatches(row,kind))){revealedKind=kind;render();}return;
    }
    if (action==='back') return goBack();
    if (action.startsWith('app:')) {
      const next=action.slice(4);
      if(!config.apps.includes(next))return;
      if(['x','phone','instagram'].includes(next) && !markNotices(item=>item.app===next && !item.targetId))return;
      page=next;subpage='';render();return;
    }
    if(action.startsWith('incoming-open:')&&page==='phone')return openIncoming(action.slice(14));
    if(action.startsWith('incoming-callback:')&&page==='phone')return callbackIncoming(action.slice(18));
    if(page==='phone'&&(action.startsWith('incoming-answer:')||action.startsWith('incoming-decline:'))){
      const choice=action.startsWith('incoming-answer:')?'answer':'decline',id=action.slice(choice==='answer'?16:17);
      if(subpage==='incoming:'+id)return decideIncoming(id,choice);
      return;
    }
    if(action.startsWith('friend-open:')&&page==='kakao')return openFriendRequest(action.slice(12));
    if(page==='kakao'&&(action.startsWith('friend-accept:')||action.startsWith('friend-decline:'))){
      const choice=action.startsWith('friend-accept:')?'accept':'decline',id=action.slice(choice==='accept'?14:15);
      const row=Core.visibleFriendRequests(config).find(item=>item.id===id&&subpage==='friend:'+id);
      if(row)sendToStory('','好友申請',{...row,choice});
      return;
    }
    if (action==='kakao-profile'){subpage='profile';return render();}
    if (action==='kakao-chat'){if(!markNotices(item=>item.app==='kakao' && !item.targetId))return;activeThread='';subpage='chat';return render();}
    if (action.startsWith('thread:')) {
      const thread=itemsFor('kakao')[Number(action.slice(7))];
      if(thread)enterTarget('kakao',thread.id);return;
    }
    if (action.startsWith('document:') && ['photos','notes'].includes(page)) {
      const item=itemsFor(page)[Number(action.slice(9))];
      if(item)enterTarget(page,item.id);return;
    }
    if(page==='x'&&(action==='x-profile'||action==='x-compose')){subpage=action==='x-profile'?'profile':'compose';xAccountReturn='';render();return;}
    if(action.startsWith('x-account:') && page==='x'){
      const anchor=xAccountAnchor(action.slice(10));
      if(anchor){subpage='account:'+anchor.id;xAccountReturn='';render();}
      return;
    }
    if (action.startsWith('x-post:')){
      const accountOrigin=page==='x' && (subpage.startsWith('account:')||subpage==='profile') ? subpage : '';
      const id=action.slice(7);
      const post=itemsFor('x').find(item=>item.id===id);
      if(!post)return;
      const access=accessFor({app:'x',id});
      if(!access.locked && !commitOpen({app:'x',id}))return;
      if(!access.locked && !markNotices(item=>item.app==='x'&&item.targetId===id))return;
      xAccountReturn=accountOrigin;
      page='x';subpage='post:'+id;render();return;
    }
    if(action.startsWith('ig-story:')&&page==='instagram')return openIgStory(action.slice(9));
    if(action.startsWith('ig-post:')&&page==='instagram')return openIgPost(action.slice(8));
    if(action==='ig-call'&&page==='instagram'&&!subpage){subpage='ringing';return render();}
    if (action==='hangup'){if(page==='instagram'){clearTimers();subpage='';return render();}return enterHome();}
    if (action==='accept'){clearTimers(); subpage='video';return render();}
    if (action==='flip'){const self=root?.querySelector('.bp-self-video');if(self)self.classList.toggle('bp-self-flipped');return;}
    if (action==='mute') {root?.querySelectorAll('.bp-call-video').forEach(v=>v.muted=!v.muted);target.classList.toggle('bp-selected');return;}
    if (action==='camera'){root?.querySelector('.bp-self-video')?.classList.toggle('bp-video-hidden');target.classList.toggle('bp-selected');return;}
    if (action==='play-first'){selectTrack(0,true);return;}
    if (action.startsWith('track:')){selectTrack(Number(action.slice(6)),true);return;}
    if (action==='expand'){expanded=true;return render();}
    if (action==='toggle'){toggleTrack();return;}
    if (action==='previous'){nextTrack(-1);return;}
    if (action==='next'){nextTrack(1);return;}
    if (action==='shuffle'){shuffle=!shuffle;target.classList.toggle('bp-selected');return;}
    if (action==='loop'){loop=!loop;if(audio)audio.loop=loop;target.classList.toggle('bp-selected');}
  }
  document.addEventListener('keydown', e => {if(e.key==='Escape'&&!e.defaultPrevented&&root&&!document.querySelector('[data-image-dialog],.yoru-voice-dialog[open]')){e.preventDefault();close();}});
  document.addEventListener('input', e => {
    if(e.target?.matches?.('[data-phone-seek]') && trackIndex>=0){
      position=Math.min(currentTrack().duration,Math.max(0,Number(e.target.value)||0));
      if(audio)audio.currentTime=position;updateProgress();
    }
  });
  if (typeof App.wrapRenderChatShell === 'function') {
    App.wrapRenderChatShell('phone-ui:launcher', function(next,...args){
      const result=next(...args);
      if(root)refreshFromState();
      else makeLauncher();
      return result;
    });
  }
  if (typeof App.wrapShowView === 'function') {
    App.wrapShowView('phone-ui:close-on-exit', function(next,...args){
      if(args[0] !== 'chat') close();
      const result=next(...args);
      window.setTimeout(makeLauncher,0);
      return result;
    });
  }
  const refreshFromState = () => {
    makeLauncher();
    if (!root) return;
    if(ownerState!==window.GameState?.current || ownerCharacter!==App.activeCharacter){close();return;}
    const updated = phoneSource();
    if (!updated) { close(); return; }
    const igChanged=page==='instagram'&&!['video','ringing'].includes(subpage)&&
      JSON.stringify([igStoriesFor(config,ownerState),igPostsFor(config,ownerState)])!==JSON.stringify([igStoriesFor(updated,ownerState),igPostsFor(updated,ownerState)]);
    config = updated;
    updateStoryLink();
    if(igChanged){render();return;}
    if((dmPhotos && !dmPhotos.x && !dmPhotos.current()) || (voicePanel && !voicePanel.current())){render();return;}
    void voicePanel?.refresh();
    if(page==='kakao'&&subpage==='chat')updateContactPresence(root.querySelector('[data-phone-presence]'),config,ownerState,activeThread);
    // Text drafts also exist without the optional photo controls. Keep the
    // live form (including selection) only for this chapter and account.
    if(page==='x' && subpage==='compose' && config.apps.includes('x')){
      if(xDraftScope===xComposeScope(config) && (!dmPhotos || dmPhotos.current()))return;
    }
    // Keep active media and focused messaging surfaces intact.
    if ((page === 'photos' || page === 'notes') || page === 'home' || page === 'lock' || page === 'phone' || page === 'x' || page === 'revealed' ||
        (page === 'kakao' && subpage !== 'chat')) render();
  };
  // Read-only exact recipient check for a previously confirmed call
  // agreement. No extra prompt, no mutation, no fallback to display names.
  const callScheduleTarget=(record,input)=>{
    const R=window.BAOStoryRealtimeVoice,phone=window.BAOPhoneStoryCore,state=GameState.current;
    if(!R||!phone||!state||typeof input!=='string')return false;
    const row=R.recapRecord(record),plan=row?.callSchedule;
    if(!plan)return false;
    const display=phoneSource(),target=chatPhotoTarget(display,row.threadId,state);
    if(!target||target.group||target.senderId!==row.senderId)return false;
    if(row.threadId){
      const access=Puzzles?.access(display,state.phoneInteractions,{app:'kakao',id:row.threadId});
      if(!access?.exists||access.hidden||access.locked)return false;
    }
    const message={role:'user',content:input};
    if(phone.isRecap(message))return false;
    if(phone.isCall(message)){
      const intent=phone.callScope(message,display);
      if(!intent||intent.id!==row.threadId||intent.members[0]!==row.senderId)return false;
    }else if(!input.startsWith(target.prefix)||!input.slice(target.prefix.length).trim())return false;
    const identity=R.actorContext({target,display,state,card:App.activeCharacter,config:App.config,details:false,
      resolveActor:name=>window.BAOEpisodicMemory?.resolveActor(state,name)})?.actor?.identity;
    return JSON.stringify(identity)===JSON.stringify(plan.actor);
  };
  // Read-only projection for the existing story turn; no additional request.
  const storyCallRecall=async({owner,card,config,messages,input,audience})=>{
    const R=window.BAOStoryRealtimeVoice,phone=window.BAOPhoneStoryCore;
    if(!R||!phone||owner!==GameState.current||card!==App.activeCharacter||!owner?.phoneCallRecaps?.length||
      !config?.api?.key||config.api.type==='bao-credits'||config.api.route==='bao-credits'||window.BAOCreditsPilot?.isAccountConnection?.(config.api))return null;
    if(typeof input!=='string'||!Array.isArray(audience))return null;
    let records;try{records=R.recapRecords(owner.phoneCallRecaps);}catch(_){return null;}
    if(!records.some(r=>r.storyActor))return null;
    const resolveActor=name=>window.BAOEpisodicMemory?.resolveActor(owner,name);
    const select=()=>{
      const current=phoneSource();if(!current?.apps?.includes('kakao'))return [];
      const explicit=phone.isCall({role:'user',content:input});
      if(phone.isRecap({role:'user',content:input}))return [];
      const targets=[];
      const intent=explicit?phone.callScope({role:'user',content:input},current):null;
      for(const id of ['',...(current.threads||[]).map(t=>t.id)]){
        const target=chatPhotoTarget(current,id,owner);
        if(!target||target.group)continue;
        if(id){
          const access=Puzzles?.access(current,owner.phoneInteractions,{app:'kakao',id});
          if(!access?.exists||access.locked||access.hidden)continue;
        }
        const dm=input.startsWith(target.prefix)&&input.length>target.prefix.length;
        if(explicit&&(!intent||intent.id!==id||intent.members[0]!==target.senderId))continue;
        if(!explicit&&!dm&&/^\s*【/.test(input))continue;
        if(!records.some(r=>r.storyActor&&r.threadId===id&&r.senderId===target.senderId))continue;
        const data=R.actorContext({target,display:current,state:owner,card,config,details:false,resolveActor});
        const identity=data?.actor?.identity;
        if(!identity)continue;
        const currentAudience=window.BAOEpisodicMemory?.audience({state:owner,config,primary:card.name})||[];
        if(!explicit&&!dm&&(audience.length!==1||audience[0]!==identity.name||currentAudience.length!==1||currentAudience[0]!==identity.name))continue;
        targets.push({target,identity,explicit:explicit||dm});
      }
      return targets;
    };
    const candidates=select();
    if(candidates.some(c=>c.explicit)&&candidates.length!==1)return null;
    const signature=JSON.stringify(candidates),snapshot=JSON.stringify(owner.phoneCallRecaps);
    const matches=[];
    for(const candidate of candidates){
      const hit=await R.storyRecap({records,messages,input,audience,...candidate});
      if(hit)matches.push(hit);
    }
    if(owner!==GameState.current||card!==App.activeCharacter||JSON.stringify(owner.phoneCallRecaps)!==snapshot||JSON.stringify(select())!==signature)return null;
    const selected=records.slice().reverse().find(r=>matches.some(m=>m.id===r.id));
    return selected?matches.find(m=>m.id===selected.id):null;
  };
  window.BAOPhoneUI=Object.freeze({open,close,refresh:makeLauncher,refreshFromState,storyCallRecall,callScheduleTarget});
})();

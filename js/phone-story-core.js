/* Pure phone event extraction and story-owned append-only update. */
(function(root, factory) {
  const api = factory(typeof module === 'object' && module.exports
    ? require('./phone-ui-core.js') : root?.BAOPhoneUICore,
    typeof module === 'object' && module.exports ? require('./phone-interaction-core.js') : root?.BAOPhoneInteractionCore);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BAOPhoneStoryCore = api;
})(typeof window !== 'undefined' ? window : null, function(PhoneCore,Interactions) {
  'use strict';
  const OPEN = '[[YORUBAY_PHONE_V1]]';
  const CLOSE = '[[/YORUBAY_PHONE_V1]]';
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const LIMIT = 8192;
  const empty = () => ({ version:1, contacts:[], threads:[], photos:[], notes:[], storyTime:'', storyDate:'', chat:[], tweets:[], calls:[], events:[], instagram:{messages:[]}, seenIds:[] });
  const safeEvents = list => Array.isArray(list) ? list.slice(0, 3).filter(object).map(item => ({
    time: String(item.time ?? '').slice(0,24),
    title: String(item.title ?? '').slice(0,120)
  })).filter(item => item.title.trim()) : [];
  // Last observed fictional contact status, not a live presence service.
  const presenceLabels=Object.freeze({available:'可聯絡',busy:'忙碌',away:'暫時離開',offline:'離線',unknown:''});
  function normalizePresence(list,max=30){
    if(!Array.isArray(list))return [];
    const rows=new Map();
    for(const item of list.slice(-max)){
      if(!object(item)||typeof item.threadId!=='string'||item.threadId.length>80||
        typeof item.senderId!=='string'||!item.senderId.trim()||item.senderId.length>80||
        typeof item.status!=='string'||!Object.prototype.hasOwnProperty.call(presenceLabels,item.status))continue;
      const row={threadId:item.threadId,senderId:item.senderId,status:item.status};
      rows.delete(row.threadId);rows.set(row.threadId,row);
    }
    return [...rows.values()];
  }
  function visiblePresence(patch,display,allowed=()=>true){
    if(!patch?.presence)return patch;
    const {presence,...rest}=patch;
    const accepted=normalizePresence(presence,3).filter(row=>{
      if(!display?.apps?.includes('kakao'))return false;
      if(!row.threadId)return display.contactName===row.senderId;
      const thread=display.threads?.find(t=>t.id===row.threadId);
      return thread?.participants?.length===1&&thread.participants[0]===row.senderId&&allowed(row.threadId);
    });
    return accepted.length?{...rest,presence:accepted}:Object.keys(rest).length?rest:null;
  }
  function contactPresence(overlay,target){
    if(overlay?.version!==1||!target||target.group)return '';
    const row=normalizePresence(overlay.presence).find(item=>item.threadId===target.threadId&&item.senderId===target.senderId);
    return row?presenceLabels[row.status]:'';
  }
  // A scheduled message is an optional, source-owned delivery, not a timer.
  const scheduleId=value=>typeof value==='string'&&/^nt-[1-9][0-9]{0,14}$/.test(value);
  const deliveredSchedules=overlay=>Array.isArray(overlay?.deliveredSchedules)?
    [...new Set(overlay.deliveredSchedules.filter(scheduleId))].slice(-120):[];
  function normalizeScheduled(list){
    if(!Array.isArray(list))return [];
    const seen=new Set(),out=[];
    for(const item of list.slice(0,2)){
      if(!object(item)||!scheduleId(item.scheduleId)||seen.has(item.scheduleId)||
        typeof item.threadId!=='string'||item.threadId.length>80||
        typeof item.senderId!=='string'||!item.senderId.trim()||item.senderId.length>80||
        typeof item.text!=='string'||!item.text.trim()||item.text.length>300||
        typeof item.quote!=='string'||item.quote.trim().length<8||item.quote.length>600)continue;
      const text=item.text.trim(),quote=item.quote.trim();
      if(!quote.includes(text))continue;
      seen.add(item.scheduleId);
      out.push({scheduleId:item.scheduleId,threadId:item.threadId,senderId:item.senderId,text,quote,time:typeof item.time==='string'?item.time.slice(0,24):''});
    }
    return out;
  }
  function scheduleTargets(display,candidates,overlay,allowed=()=>false){
    if(!display?.apps?.includes('kakao')||!Array.isArray(candidates))return [];
    const sent=new Set(deliveredSchedules(overlay)),out=[];
    for(const task of candidates.slice(-6)){
      if(!scheduleId(task?.id)||sent.has(task.id)||typeof task.actor!=='string'||!task.actor.trim())continue;
      // Only unambiguous exact identities; do not infer from similar names.
      const matches=(display.contacts||[]).filter(c=>c.id===task.npc_id||c.name===task.actor);
      const threads=(display.threads||[]).filter(t=>t.participants?.length===1&&allowed(t.id)&&
        (t.participants[0]===task.npc_id||(matches.length===1&&t.participants[0]===matches[0].id)));
      const main=display.contactName===task.actor;
      if(threads.length+(main?1:0)!==1)continue;
      const thread=threads[0];
      out.push({scheduleId:task.id,threadId:thread?.id||'',senderId:thread?.participants[0]||display.contactName,actor:task.actor});
    }
    return out;
  }
  function visibleScheduled(patch,targets,prose){
    if(!patch?.scheduledMessages)return patch;
    const {scheduledMessages,...rest}=patch;
    const accepted=normalizeScheduled(scheduledMessages).filter(row=>{
      const target=targets.find(t=>t.scheduleId===row.scheduleId&&t.threadId===row.threadId&&t.senderId===row.senderId);
      const mutation=(rest.threads||[]).find(t=>t.id===row.threadId);
      if(mutation?.participants&&(mutation.participants.length!==1||mutation.participants[0]!==row.senderId))return false;
      return target&&typeof prose==='string'&&prose.includes(row.quote)&&row.quote.includes(target.actor);
    });
    return accepted.length?{...rest,scheduledMessages:accepted}:Object.keys(rest).length?rest:null;
  }
  // A revealed private phone record is a historical observation, not access
  // to the NPC's live device or permission to act as that NPC.
  const privateKinds=['message','note','call','search','schedule','photo','voice'];
  function normalizeRevealed(list,max=2,storedDevice=false){
    if(!Array.isArray(list))return [];
    const out=[];
    for(const row of list.slice(-max)){
      if(!object(row)||!privateKinds.includes(row.kind))continue;
      const fields=['ownerId','ownerName','id','text','quote'];
      const limits=[80,80,80,300,600];
      if(fields.some((k,i)=>typeof row[k]!=='string'||!row[k].trim()||row[k].length>limits[i]))continue;
      const item={kind:row.kind,time:typeof row.time==='string'?row.time.slice(0,30):''};
      for(const k of fields)item[k]=row[k].trim();
      const device=storedDevice&&row.source==='device';
      if(item.quote.length<8||!item.quote.includes(item.ownerName)||(!device&&!item.quote.includes(item.text)))continue;
      if(device)item.source='device';
      if(out.some(x=>x.ownerId===item.ownerId&&x.id===item.id))continue;
      out.push(item);
    }
    return out;
  }
  function revealedPhones(overlay){
    return overlay?.version===1?normalizeRevealed(overlay.revealedPhones,24,true):[];
  }
  function knownRevealedOwner(row,display){
    if(!display||row.ownerName===display.userName)return false;
    const contacts=(display.contacts||[]).filter(c=>c.id===row.ownerId);
    return contacts.length===1?contacts[0].name===row.ownerName:
      !contacts.length&&display.contactName===row.ownerId&&row.ownerId===row.ownerName;
  }
  function revealedIndex(overlay,display){
    return revealedPhones(overlay).filter(row=>row.source!=='device'&&knownRevealedOwner(row,display)).slice(-8)
      .map(({ownerId,ownerName,id,kind})=>({ownerId,ownerName,id,kind}));
  }
  // The player may explicitly propose an in-story inspection (including a
  // covert attempt). It is not proof that the device was obtained/unlocked.
  const INSPECT_MARKER='【角色手機探索｜';
  const inspectionModes=Object.freeze({ask:'詢問是否能查看手機',peek:'嘗試趁對方沒注意時查看手機'});
  const safeIdentity=value=>typeof value==='string'&&!!value.trim()&&value.length<=80&&!/[\x00-\x1f\x7f】]/.test(value);
  function inspectionOwners(display){
    if(!display)return [];
    const contacts=(display.contacts||[]).filter(c=>safeIdentity(c.id)&&safeIdentity(c.name));
    const candidates=contacts.map(c=>({ownerId:c.id,ownerName:c.name}));
    if(safeIdentity(display.contactName)&&!contacts.some(c=>c.name===display.contactName))
      candidates.push({ownerId:display.contactName,ownerName:display.contactName});
    return candidates.filter(row=>knownRevealedOwner(row,display)&&
      candidates.filter(c=>c.ownerId===row.ownerId).length===1&&
      candidates.filter(c=>c.ownerName===row.ownerName).length===1);
  }
  function inspectionPrefix(owner,mode){
    if(!safeIdentity(owner?.ownerId)||!safeIdentity(owner?.ownerName)||
      !Object.prototype.hasOwnProperty.call(inspectionModes,mode))return '';
    return INSPECT_MARKER+JSON.stringify([owner.ownerId,owner.ownerName,mode])+'】';
  }
  function inspectionDraft(owner,mode){
    const prefix=inspectionPrefix(owner,mode);
    return prefix?prefix+'我想依目前情境'+(mode==='peek'?'找機會偷看':'詢問能否查看')+owner.ownerName+'的手機。由故事判定能否接觸、是否被發現以及實際看見的內容。':'';
  }
  function isInspection(user){
    return user?.role==='user'&&typeof user.content==='string'&&user.content.trimStart().startsWith(INSPECT_MARKER);
  }
  function inspectionIntent(user,display){
    if(!isInspection(user))return null;
    const content=user.content.trimStart();
    const end=content.indexOf('】',INSPECT_MARKER.length);
    if(end<0)return null;
    try{
      const row=JSON.parse(content.slice(INSPECT_MARKER.length,end));
      if(!Array.isArray(row)||row.length!==3)return null;
      const [ownerId,ownerName,mode]=row,owner={ownerId,ownerName};
      const prefix=inspectionPrefix(owner,mode),body=content.slice(end+1);
      if(!prefix||!body.trim()||body.length>1200||content!==prefix+body)return null;
      return inspectionOwners(display).some(c=>c.ownerId===ownerId&&c.ownerName===ownerName)?
        {...owner,mode}:null;
    }catch(_){return null;}
  }
  // The same accepted story reply may contain fictional device activity.
  // Keep it in the existing story-owned overlay, not in a player's inbox.
  // Source quotes identify activity, not knowledge of its private text.
  function normalizePrivateRecords(list,max=2){
    if(!Array.isArray(list))return [];
    const out=[];
    for(const row of list.slice(-max)){
      if(!object(row)||!privateKinds.includes(row.kind)||
        !safeIdentity(row.ownerId)||!safeIdentity(row.ownerName)||!safeIdentity(row.id)||
        typeof row.text!=='string'||!row.text.trim()||row.text.length>300||
        typeof row.quote!=='string'||row.quote.length>600||row.quote.trim().length<8)continue;
      const item={ownerId:row.ownerId.trim(),ownerName:row.ownerName.trim(),id:row.id.trim(),
        kind:row.kind,text:row.text.trim(),quote:row.quote.trim(),time:typeof row.time==='string'?row.time.slice(0,30):''};
      if(!item.quote.includes(item.ownerName)||out.some(x=>x.ownerId===item.ownerId&&x.id===item.id))continue;
      out.push(item);
    }
    return out;
  }
  function privatePhoneRecords(overlay){
    return overlay?.version===1?normalizePrivateRecords(overlay.privatePhones,80):[];
  }
  const sameOwner=(a,b)=>a.ownerId===b.ownerId&&a.ownerName===b.ownerName;
  const kindWords={message:/訊息|私訊|聊天|簡訊/,note:/筆記|手札|備忘錄/,call:/通話|來電|去電/,search:/搜尋|瀏覽紀錄|搜索/,schedule:/日程|行程|行事曆/,photo:/相簿|照片|相片/,voice:/語音訊息|語音留言|錄音|語音/};
  function normalizePrivateAccess(list){
    if(!Array.isArray(list))return [];
    const row=list[0];
    if(!object(row)||!safeIdentity(row.ownerId)||!safeIdentity(row.ownerName)||
      !Array.isArray(row.kinds)||typeof row.quote!=='string'||row.quote.length>600||row.quote.trim().length<8)return [];
    const quote=row.quote.trim(),ownerName=row.ownerName.trim();
    if(!quote.includes(ownerName))return [];
    const kinds=[...new Set(row.kinds.filter(k=>privateKinds.includes(k)&&kindWords[k].test(quote)))];
    return kinds.length?[{ownerId:row.ownerId.trim(),ownerName,kinds,quote}]:[];
  }
  function visiblePrivateActivity(patch,display,prose,ordinary,user,overlay){
    if(!patch?.privatePhoneUpdates&&!patch?.privatePhoneAccess)return patch;
    const {privatePhoneUpdates,privatePhoneAccess,...rest}=patch;
    if(!ordinary||typeof prose!=='string')return Object.keys(rest).length?rest:null;
    const owners=inspectionOwners(display),prior=privatePhoneRecords(overlay);
    const known=row=>owners.some(owner=>sameOwner(owner,row));
    const directed=isInspection(user),scope=directed?inspectionIntent(user,display):null;
    // Inspection is a read of the prior device, never an occasion to
    // retroactively create its hidden history. Newly witnessed prose can
    // still use the legacy revealedPhones path.
    const updates=directed?[]:normalizePrivateRecords(privatePhoneUpdates).filter(row=>{
      const old=prior.find(item=>item.ownerId===row.ownerId&&item.id===row.id);
      const witnessed=revealedPhones(overlay).find(item=>item.ownerId===row.ownerId&&item.id===row.id);
      const compatible=item=>!item||(sameOwner(item,row)&&item.kind===row.kind&&
        (['note','schedule'].includes(row.kind)||item.text===row.text));
      return known(row)&&prose.includes(row.quote)&&compatible(old)&&compatible(witnessed);
    });
    const access=scope?normalizePrivateAccess(privatePhoneAccess).filter(row=>
      sameOwner(row,scope)&&known(row)&&prose.includes(row.quote)&&
      prior.some(item=>sameOwner(item,row)&&row.kinds.includes(item.kind))):[];
    if(updates.length)rest.privatePhoneUpdates=updates;
    if(access.length)rest.privatePhoneAccess=access;
    return Object.keys(rest).length?rest:null;
  }
  // A generated illustration belongs to an acquired photo record and its
  // selected source reply, never an arbitrary model URL or another device.
  function privatePhotoRef(row,messages){
    const photo=normalizeRevealed([row],1,true)[0];
    if(photo?.kind!=='photo'||!Array.isArray(messages))return null;
    for(const message of messages.slice().reverse()){
      if(message?.role!=='assistant'||typeof message.id!=='string'||!message.id)continue;
      const selected=message.variants?.[message.activeVariant||0];
      const patch=selected?selected.phonePatch:message.phonePatch;
      const rows=photo.source==='device'?normalizePrivateRecords(patch?.privatePhoneUpdates):normalizeRevealed(patch?.revealedPhones);
      if(rows.some(r=>sameOwner(r,photo)&&r.id===photo.id&&r.kind==='photo'&&r.text===photo.text&&r.time===photo.time&&
        (photo.source==='device'||r.quote===photo.quote))){
        return {messageId:message.id,key:JSON.stringify(['npc-device-photo',photo.ownerId,photo.ownerName,photo.id]),
          signature:JSON.stringify(['photo',photo.text,photo.time])};
      }
    }
    return null;
  }
  const isPrivatePhotoLink=record=>typeof record?.dmKey==='string'&&record.dmKey.startsWith('["npc-device-photo",');
  function visibleRevealed(patch,display,prose,ordinary,user,overlay){
    if(!patch?.revealedPhones)return patch;
    const {revealedPhones:rows,...rest}=patch;
    const directed=isInspection(user),scope=directed?inspectionIntent(user,display):null;
    const accepted=ordinary&&typeof prose==='string'&&(!directed||scope)?normalizeRevealed(rows).filter(row=>{
      const existing=privatePhoneRecords(overlay).find(item=>item.ownerId===row.ownerId&&item.id===row.id);
      return knownRevealedOwner(row,display)&&prose.includes(row.quote)&&
        (!scope||sameOwner(row,scope))&&
        (!existing||(sameOwner(existing,row)&&existing.kind===row.kind&&existing.text===row.text));
    }):[];
    return accepted.length?{...rest,revealedPhones:accepted}:Object.keys(rest).length?rest:null;
  }
  function normalizePatch(raw) {
    if (!PhoneCore || !object(raw) || raw.version && raw.version !== 1) return null;
    const patch = {};
    const offer = raw.photoOffer;
    if (object(offer) && typeof offer.description === 'string' && offer.description.trim()
        && typeof offer.threadId === 'string' && offer.threadId.length <= 80) {
      patch.photoOffer = {threadId:offer.threadId.trim(), description:offer.description.trim().slice(0,600),
        kind:offer.kind === 'selfie' ? 'selfie' : 'scene',
        ...(typeof offer.senderId === 'string' && offer.senderId.trim() && offer.senderId.length <= 80 ? {senderId:offer.senderId.trim()} : {})};
    }
    const normalized = PhoneCore.normalize(raw);
    if (!normalized) return null;
    for (const key of ['contacts','threads','photos','notes']) {
      if (Array.isArray(raw[key])) patch[key] = normalized[key].slice(0,3);
    }
    if (patch.threads) patch.threads = patch.threads.map(item => {
      const source = raw.threads.find(thread => String(thread?.id ?? '').trim().slice(0,80) === item.id) || {};
      const next = {...item, messages:item.messages};
      for (const key of ['name','participants']) if (!(key in source)) delete next[key];
      return next;
    });
    for (const key of ['storyTime','storyDate']) if (normalized[key].trim()) patch[key] = normalized[key];
    if (Array.isArray(raw.chat)) patch.chat = PhoneCore.normalize({chat:raw.chat}).chat.filter(item => item.text.trim());
    if (Array.isArray(raw.tweets)) patch.tweets = PhoneCore.normalize({tweets:raw.tweets}).tweets.slice(0,3)
      .map((tweet,index) => ({...tweet,
        // Missing IDs receive a stable message-owned ID at apply-time.
        id:raw.tweets[index] && typeof raw.tweets[index] === 'object' && raw.tweets[index].id ? tweet.id : ''
      })).filter(item => item.text.trim());
    const xOffer=raw.xPhotoOffer;
    if (object(xOffer) && typeof xOffer.postId==='string' && xOffer.postId.length<=80 &&
        typeof xOffer.senderId==='string' && xOffer.senderId.length<=80 && xOffer.senderId.trim() &&
        typeof xOffer.description==='string' && xOffer.description.trim()) {
      const matches=(patch.tweets || []).filter(t=>t.id===xOffer.postId && t.from==='them' && t.authorId===xOffer.senderId);
      if(matches.length===1 && patch.tweets.filter(t=>t.id===xOffer.postId).length===1)
        patch.xPhotoOffer={postId:xOffer.postId,senderId:xOffer.senderId,kind:xOffer.kind==='selfie'?'selfie':'scene',description:xOffer.description.trim().slice(0,600)};
    }
    const igStories=PhoneCore.normalizeIgStories(raw.igStories,2);
    if(igStories.length)patch.igStories=igStories;
    const igPosts=PhoneCore.normalizeIgPosts(raw.igPosts,2);
    if(igPosts.length)patch.igPosts=igPosts;
    const igComments=PhoneCore.normalizeIgComments(raw.igComments,1);
    if(igComments.length)patch.igComments=igComments;
    const igNpcComments=PhoneCore.normalizeIgNpcComments(raw.igNpcComments,2);
    if(igNpcComments.length)patch.igNpcComments=igNpcComments;
    const friendRequests=PhoneCore.normalizeFriendRequests(raw.friendRequests,2);
    if(friendRequests.length)patch.friendRequests=friendRequests;
    const friendDecisions=normalizeFriendDecisions(raw.friendDecisions);
    if(friendDecisions.length)patch.friendDecisions=friendDecisions.slice(0,1);
    const scheduled=normalizeScheduled(raw.scheduledMessages);
    if(scheduled.length)patch.scheduledMessages=scheduled;
    const revealed=normalizeRevealed(raw.revealedPhones);
    if(revealed.length)patch.revealedPhones=revealed;
    const privateUpdates=normalizePrivateRecords(raw.privatePhoneUpdates);
    if(privateUpdates.length)patch.privatePhoneUpdates=privateUpdates;
    const privateAccess=normalizePrivateAccess(raw.privatePhoneAccess);
    if(privateAccess.length)patch.privatePhoneAccess=privateAccess;
    const presence=normalizePresence(raw.presence,3);
    if(presence.length)patch.presence=presence;
    const incomingCalls=PhoneCore.normalizeIncomingCalls(raw.incomingCalls,2);
    if(incomingCalls.length)patch.incomingCalls=incomingCalls;
    const missedIncoming=PhoneCore.normalizeMissedIncoming(raw.missedIncoming,2);
    if(missedIncoming.length)patch.missedIncoming=missedIncoming;
    if (Array.isArray(raw.calls)) patch.calls = PhoneCore.normalize({calls:raw.calls}).calls.slice(0,3).filter(item => item.items.length);
    if (Array.isArray(raw.events)) patch.events = safeEvents(raw.events);
    if (object(raw.instagram) && Array.isArray(raw.instagram.messages)) {
      patch.instagram = {messages:PhoneCore.normalize({instagram:{messages:raw.instagram.messages}}).instagram.messages.slice(0,4).filter(item=>item.text.trim())};
    }
    if (!patch.photoOffer && !Object.values(patch).some(x => typeof x === 'string' ? x.length : Array.isArray(x) ? x.length : x?.messages?.length)) return null;
    return patch;
  }
  // A native private/group audio reply may update only its original recipient.
  // Do not trust model-generated membership, public posts or player messages.
  function restrictVoiceReply(patch,scope){
    if(!patch||!scope||typeof scope.id!=='string'||!Array.isArray(scope.members)||!scope.members.length)return null;
    const members=new Set(scope.members);
    const replies=messages=>(messages||[]).filter(m=>m.from==='them'&&m.text?.trim()&&(members.has(m.senderId)||(!m.senderId&&members.size===1)))
      .map(m=>({...m,senderId:m.senderId||scope.members[0]}));
    if(!scope.id){const chat=replies(patch.chat);return chat.length?{chat}:null;}
    const messages=(patch.threads||[]).filter(t=>t.id===scope.id).flatMap(t=>replies(t.messages)).slice(0,5);
    return messages.length?{threads:[{id:scope.id,messages}]}:null;
  }
  const CALL_MARKER='【KakaoTalk 語音通話｜對象：', RECAP_MARKER='【KakaoTalk 已結束即時通話紀錄｜對象：';
  function callPrefix(threadId,senderId){
    if(typeof threadId!=='string'||typeof senderId!=='string'||!senderId.trim()||threadId.length>80||senderId.length>80||/[\x00-\x1f\x7f】]/.test(threadId+senderId))return '';
    return CALL_MARKER+JSON.stringify([threadId,senderId])+'】';
  }
  function recapPrefix(threadId,senderId){const prefix=callPrefix(threadId,senderId);return prefix?RECAP_MARKER+prefix.slice(CALL_MARKER.length):'';}
  function isRecap(message){return message?.role==='user'&&typeof message.content==='string'&&message.content.startsWith(RECAP_MARKER);}
  function callIntent(message){
    if(message?.role!=='user'||typeof message.content!=='string'||!isCall(message))return null;
    const marker=isRecap(message)?RECAP_MARKER:CALL_MARKER;
    const end=message.content.indexOf('】',marker.length);if(end<0)return null;
    try{
      const value=JSON.parse(message.content.slice(marker.length,end));
      if(!Array.isArray(value)||value.length!==2)return null;
      const [id,senderId]=value,prefix=isRecap(message)?recapPrefix(id,senderId):callPrefix(id,senderId),text=message.content.slice(end+1);
      if(!prefix||!text.trim()||text.length>1200||message.content!==prefix+text)return null;
      return {id,members:[senderId]};
    }catch(_){return null;}
  }
  function isCall(message){return message?.role==='user'&&typeof message.content==='string'&&(message.content.startsWith(CALL_MARKER)||isRecap(message));}
  function callScope(message,display,allowed=()=>true){
    const intent=callIntent(message);if(!intent||!display?.apps?.includes('kakao'))return null;
    if(!intent.id)return display.contactName===intent.members[0]?intent:null;
    const thread=display.threads.find(t=>t.id===intent.id);
    return thread?.participants.length===1&&thread.participants[0]===intent.members[0]&&allowed(intent.id)?intent:null;
  }
  function extract(text,display=null) {
    const source = String(text ?? '');
    const start = source.lastIndexOf(OPEN),first=source.indexOf(OPEN);
    // A malformed or oversized private envelope must never become visible
    // prose merely because its structured records could not be accepted.
    const privateEnvelope=first>=0&&/"(?:privatePhone(?:Updates|Access)|igStories|igPosts|igComments|igNpcComments|friendRequests|friendDecisions|incomingCalls|missedIncoming)"/.test(source.slice(first));
    const rejected=()=>({text:privateEnvelope?source.slice(0,first).trimEnd():source,patch:null});
    if(start<0||source.length-start>LIMIT+OPEN.length+CLOSE.length+8||(privateEnvelope&&first!==start))return rejected();
    const after = source.slice(start + OPEN.length);
    const end = after.indexOf(CLOSE);
    if (end < 0 || after.slice(end + CLOSE.length).trim()) return rejected();
    let raw;
    try { raw = JSON.parse(after.slice(0,end).trim()); }
    catch (_) { return rejected(); }
    // Only an explicit player-owned intent can create a player publication or
    // anonymous identity. NPCs may reference these IDs as replyTo, not forge them.
    let stripped=false;
    if(Array.isArray(raw?.tweets)){
      // Match the adapter's truncation and trimming before testing reserved IDs.
      const normalizedId=value=>String(value??'').slice(0,80).trim().toLowerCase();
      const safe=raw.tweets.filter(t=>!object(t)||(!xIdPattern.test(normalizedId(t.id))&&
        !normalizedId(t.authorId).startsWith('x-alias-')&&
        !xAliasPattern.test(normalizedId(t.authorHandle))));
      stripped=safe.length!==raw.tweets.length;
      if(stripped)raw={...raw,tweets:safe};
    }
    if(object(raw)&&Object.hasOwn(raw,'friendDecisions')){
      // Only a verified player choice may create a relationship decision.
      const {friendDecisions,...safe}=raw;raw=safe;stripped=true;
    }
    if(object(raw)&&Object.hasOwn(raw,'igComments')){const {igComments,...safe}=raw;raw=safe;stripped=true;}
    // Text messages already inherit an unambiguous one-to-one recipient.
    // Preserve a declared voice type before normalization when the model
    // omits that same known identity. Never guess a group speaker, accept a
    // model-created recipient, or overwrite an explicit sender/membership.
    const voiceSenders=(rows,senderId,senderName='')=>!Array.isArray(rows)||!senderId?rows:rows.map(row=>
      object(row)&&row.kind==='voice'&&row.from==='them'&&!row.senderId&&
      (!row.senderName||row.senderName===senderName)
        ?{...row,senderId}:row);
    if(object(raw)&&display?.apps?.includes('kakao')){
      raw={...raw,chat:voiceSenders(raw.chat,display.contactName,display.contactName)};
      if(Array.isArray(raw.threads))raw.threads=raw.threads.map(thread=>{
        const known=object(thread)&&display.threads?.find(t=>t.id===thread.id&&t.participants?.length===1);
        if(!known||thread.participants&&JSON.stringify(thread.participants)!==JSON.stringify(known.participants))return thread;
        const senderId=known.participants[0],senderName=display.contacts?.find(c=>c.id===senderId)?.name||'';
        return {...thread,messages:voiceSenders(thread.messages,senderId,senderName)};
      });
    }
    const patch = normalizePatch(raw);
    if (!patch&&!stripped) return rejected();
    const clean = source.slice(0,start).trimEnd();
    return {text:clean || (privateEnvelope?'（未提供故事正文）':'（手機收到新動態）'), patch};
  }
  const bound = (list,max) => Array.isArray(list) ? list.slice(-max) : [];
  // Notifications are derived from accepted story updates, never authored by a second model.
  const noticeApps = ['kakao','x','phone','instagram','photos','notes'];
  function notifications(overlay) {
    if (!object(overlay) || overlay.version !== 1) return [];
    return bound(overlay.notifications,40).filter(item => object(item) && noticeApps.includes(item.app) && typeof item.id === 'string').map(item => ({
      id:item.id.slice(0,220), app:item.app, targetId:String(item.targetId || '').slice(0,item.app==='instagram'&&String(item.targetId||'').startsWith('post:')?85:80),
      label:String(item.label || '新動態').slice(0,100), read:item.read === true,
      ...(typeof item.senderId==='string'&&item.senderId.trim()?{senderId:item.senderId.trim().slice(0,80)}:{})
    }));
  }
  function scopedIgStories(patch,display,prose,ordinary,prior){
    if(!patch?.igStories&&!patch?.igPosts)return patch;
    const {igStories,igPosts,...rest}=patch;
    for(const [key,rows,visible,publication] of [
      ['igStories',igStories,PhoneCore.visibleIgStories,'限時動態'],
      ['igPosts',igPosts,PhoneCore.visibleIgPosts,'貼文']
    ]){
      const known=new Set(PhoneCore.normalizeIgStories(prior?.[key]).map(row=>row.id));
      const accepted=ordinary?visible({...display,[key]:rows}).filter(row=>
        !known.has(row.id)&&row.quote.includes(row.authorName)&&igPublicationEvidence(row,display)&&row.quote.includes(publication)&&
        (key!=='igPosts'||!row.quote.includes('限時動態'))&&
        typeof prose==='string'&&prose.includes(row.quote)):[];
      if(accepted.length)rest[key]=accepted;
    }
    return Object.keys(rest).length?rest:null;
  }
  // The selected audience must be stated in the accepted event itself.
  // Contact-book membership alone is not evidence of audience membership.
  function igPublicationEvidence(row,display){
    if(row.visibility==='public')return row.quote.includes('公開');
    if(row.visibility!=='selected'||!row.audience?.owner||
      row.quote.includes('公開')||!/僅|只/.test(row.quote)||!row.quote.includes('可見')||
      !row.quote.includes(row.audience.owner))return false;
    return row.audience.npcIds.every(id=>{
      const matches=(display.contacts||[]).filter(c=>c.id===id);
      return matches.length===1&&row.quote.includes(matches[0].name);
    });
  }
  const igPhotoSignature=photo=>JSON.stringify([photo.authorId,photo.authorName,photo.id,photo.text,photo.quote,photo.time,photo.photoDescription,
    ...(photo.visibility==='selected'?[photo.visibility,photo.audience]:[])]);
  // A visualized story photo must belong to the exact accepted
  // publication and selected source reply, not another phone or variant.
  function igPhotoRef(row,messages,kind='story'){
    const post=kind==='post';
    const photo=PhoneCore.normalizeIgStories([row],1)[0];
    if(!photo?.photoDescription||!Array.isArray(messages))return null;
    const signature=igPhotoSignature(photo);
    for(const message of messages.slice().reverse()){
      if(message?.role!=='assistant'||typeof message.id!=='string'||!message.id)continue;
      const selected=message.variants?.[message.activeVariant||0];
      const patch=selected?selected.phonePatch:message.phonePatch;
      if(PhoneCore.normalizeIgStories(post?patch?.igPosts:patch?.igStories).some(item=>igPhotoSignature(item)===signature))
        return {messageId:message.id,key:JSON.stringify([post?'ig-post-photo':'ig-story-photo',photo.authorId,photo.id]),signature};
    }
    return null;
  }
  const IG_PROMPT='Instagram 已啟用時，NPC 在一般故事回合若確實公開發布限時動態，可附 igStories:[{id:"穩定新ID（英數_-）",authorId:"既有聯絡人ID，主要聯絡人無ID時用姓名",authorName:"對應姓名",visibility:"public",text:"公開限動文字",time:"故事時間",quote:"逐字引用正文中該姓名公開發布限時動態的敘述"}]。每輪最多兩則；不為填欄位編造活動，不代玩家發文，不使用私人內容或隱藏身份，不提供圖片網址。若本輪確實公開發布照片限動，且 quote 明確包含發布照片／圖片／相片的敘述，可選附 photoDescription（該照片的具體可見畫面，最多600字）。純文字限動不附；不額外呼叫模型或聲稱圖片已生成。正文只需呈現發布事實，不必揭露尚未閱讀的限動文字。收到【Instagram｜限動回覆：…】為玩家明確傳給該限動發布者的私人回覆，不是公開留言；其他 NPC 不自動知情，不代玩家續發訊息。';
  const IG_POST_PROMPT='若 NPC 在一般故事回合確實公開發布 Instagram 一般貼文（非限時動態），可附 igPosts，格式與 igStories 相同，但 quote 須逐字引用正文中該姓名公開發布貼文的敘述。最多兩則，不與限動重複，不代玩家發布；可選 photoDescription 只限正文確實公開發布照片的貼文。無發布事件時省略。另若正文確實記載已知發布者將限動或貼文僅設為指定對象可見，且此手機主人明確在受眾內，可用 visibility:"selected",audience:{owner:"目前手機主人完整姓名",npcIds:["同樣獲准可見的既有聯絡人 ID"]}。quote 須逐字包含發布者、手機主人、其他指定對象姓名、僅／只及可見的敘述，不寫公開。不以聯絡人名單推測受眾；玩家不在受眾時省略此手機的該筆更新。指定對象內容不是公開資訊，其他角色不能自動知情。不改既有裏帳及手機機關。收到【Instagram｜公開貼文留言：…】代表手機主人明確在該公開貼文留言，按角色知情範圍延續故事；不要代玩家新增留言或輸出 igComments。若一般故事回合中 NPC 確實在已存在的公開 Instagram 貼文留言，或回應玩家本輪公開留言，可選附 igNpcComments:[{id:"穩定英數ID",postId:"既有公開貼文ID",authorId:"既有聯絡人ID或主要聯絡人姓名",authorName:"對應姓名",text:"實際公開留言",quote:"逐字引用正文中留言者在該發布者公開貼文留言的敘述"}]，最多兩則。沒有事件就省略；不可代玩家留言，不用於限定受眾、私人手機或匿名帳號，不推定所有角色已看見。';
  const IG_COMMENT_MARKER='【Instagram｜公開貼文留言：';
  function igCommentPrefix(id,post,owner){
    if(typeof id!=='string'||!/^player-ig-[a-f0-9-]{36}$/.test(id)||post?.visibility!=='public'||!owner)return '';
    try{return IG_COMMENT_MARKER+id+'｜'+encodeURIComponent(JSON.stringify([post.id,post.authorId,post.authorName,owner]))+'】';}catch(_){return '';}
  }
  function withIgComment(patch,user,display,originalPatch){
    if(user?.role!=='user'||typeof user.content!=='string'||!user.content.startsWith(IG_COMMENT_MARKER))return patch;
    const rest={...patch};delete rest.igComments;
    const end=user.content.indexOf('】',IG_COMMENT_MARKER.length);
    if(end<0)return normalizePatch(rest);
    try{
      const header=user.content.slice(IG_COMMENT_MARKER.length,end),split=header.indexOf('｜');
      if(split<0)return normalizePatch(rest);
      const id=header.slice(0,split),target=JSON.parse(decodeURIComponent(header.slice(split+1))),text=user.content.slice(end+1).trim();
      if(!Array.isArray(target)||target.length!==4||!text||text.length>1000)return normalizePatch(rest);
      if(originalPatch!==undefined){
        const prior=PhoneCore.normalizeIgComments(originalPatch?.igComments,1)[0];
        if(!prior||prior.id!==id||prior.owner!==target[3]||prior.postId!==target[0]||prior.text!==text)return normalizePatch(rest);
        const key=JSON.parse(prior.postKey);
        if(key[6]!=='public'||key[0]!==target[0]||key[1]!==target[1]||key[2]!==target[2]||user.content!==IG_COMMENT_MARKER+id+'｜'+encodeURIComponent(JSON.stringify(target))+'】'+text)return normalizePatch(rest);
        return normalizePatch({...rest,igComments:[prior]});
      }
      const post=PhoneCore.visibleIgPosts(display).find(row=>row.id===target[0]&&row.authorId===target[1]&&row.authorName===target[2]&&row.visibility==='public');
      if(!post||display.userName!==target[3]||user.content!==igCommentPrefix(id,post,display.userName)+text||
        (display.igComments||[]).some(row=>row.id===id))return normalizePatch(rest);
      return normalizePatch({...rest,igComments:[{id,postId:post.id,owner:display.userName,postKey:PhoneCore.igPostKey(post),text}]});
    }catch(_){return normalizePatch(rest);}
  }
  function scopedIgNpcComments(patch,display,prose,ordinary,user,originalPatch){
    if(!patch?.igNpcComments)return patch;
    const {igNpcComments,...rest}=patch;
    const action=ordinary?null:withIgComment(null,user,display,originalPatch)?.igComments?.[0];
    const existing=PhoneCore.normalizeIgNpcComments(display?.igNpcComments);
    const posts=PhoneCore.visibleIgPosts(display);
    const accepted=[];
    for(const row of igNpcComments){
      if(!ordinary&&!action||existing.some(old=>old.id===row.id)&&
        !(originalPatch?.igNpcComments||[]).some(old=>old.id===row.id))continue;
      const post=posts.find(item=>item.id===row.postId&&item.visibility==='public');
      if(!post||!PhoneCore.knownIgCommenter(display,row)||action&&action.postKey!==PhoneCore.igPostKey(post)||
        typeof prose!=='string'||!prose.includes(row.quote)||!row.quote.includes(row.authorName)||
        !row.quote.includes(post.authorName)||!row.quote.includes('公開')||!row.quote.includes('貼文')||
        !/留言|評論/.test(row.quote))continue;
      accepted.push({...row,postKey:PhoneCore.igPostKey(post)});
    }
    if(accepted.length)rest.igNpcComments=accepted;
    return normalizePatch(rest);
  }
  function normalizeFriendDecisions(value){
    const out=[];
    for(const row of Array.isArray(value)?value.slice(-30):[]){
      if(!object(row)||!['accept','decline'].includes(row.choice)||
        !PhoneCore.normalizeFriendRequests([{id:row.id,name:row.name,quote:'decision'}]).length||
        out.some(item=>item.id===row.id))continue;
      out.push({id:row.id,name:row.name,choice:row.choice});
    }
    return out;
  }
  const friendChoiceText=(row,choice)=>'【KakaoTalk｜好友申請】'+(choice==='accept'?'接受':'拒絕')+'「'+row.name+'」的好友申請。';
  function scopedFriendActivity(patch,display,prose,ordinary,user,prior,originalPatch){
    if(!patch?.friendRequests&&!patch?.friendDecisions&&!prior?.friendRequests?.length&&!originalPatch?.friendDecisions?.length)return patch;
    const {friendRequests,friendDecisions,...rest}=patch||{};
    const decisions=normalizeFriendDecisions(prior?.friendDecisions);
    const recorded=PhoneCore.normalizeFriendRequests(prior?.friendRequests);
    const pending=recorded.filter(row=>!decisions.some(item=>item.id===row.id));
    const available=pending.filter(row=>PhoneCore.friendAvailable(display,row));
    const text=String(user?.content||'').trim();
    let decision=null;
    if(user?.role==='user'&&display?.apps?.includes('kakao')){
      // Regenerating the reply retains only the verified original choice,
      // never a new choice manufactured by the model.
      const choices=originalPatch!==undefined&&originalPatch!==null?
        normalizeFriendDecisions(originalPatch.friendDecisions):available.flatMap(row=>['accept','decline'].map(choice=>({id:row.id,name:row.name,choice})));
      decision=choices.find(row=>text===friendChoiceText(row,row.choice))||null;
      if(decision?.choice==='accept'&&!originalPatch&&((display.contacts||[]).length>=30||(display.threads||[]).length>=30))decision=null;
    }
    const proposed=ordinary&&!decision?PhoneCore.normalizeFriendRequests(friendRequests,2).filter(row=>
      PhoneCore.friendAvailable(display,row)&&!recorded.some(old=>old.id===row.id||old.name===row.name)&&
      !decisions.some(old=>old.id===row.id||old.name===row.name)&&typeof prose==='string'&&
      row.quote.includes(row.name)&&/好友申請|好友邀請/.test(row.quote)&&prose.includes(row.quote)):[];
    const accepted=proposed.slice(0,Math.max(0,30-pending.length));
    // A pending applicant cannot also be silently installed as a contact
    // or chat in the same reply. Preserve unrelated legacy phone updates.
    const held=[...available,...accepted,...(decision?[decision]:[])];
    if(!held.length&&!friendRequests&&!friendDecisions)return patch;
    if(held.length){
      const matches=(id,name)=>held.some(row=>id===row.id||name===row.name);
      if(rest.contacts)rest.contacts=rest.contacts.filter(row=>!matches(row.id,row.name));
      if(rest.threads)rest.threads=rest.threads.filter(row=>!held.some(item=>row.id===item.id||row.id===PhoneCore.friendThreadId(item.id)||row.id==='friend-request:'+item.id||row.name===item.name||
        (row.participants||[]).includes(item.id)||(row.messages||[]).some(m=>matches(m.senderId,m.senderName))));
      if(rest.chat)rest.chat=rest.chat.filter(row=>!matches(row.senderId,row.senderName));
    }
    if(accepted.length)rest.friendRequests=accepted;
    if(decision)rest.friendDecisions=[decision];
    return normalizePatch(rest);
  }
  const FRIEND_PROMPT='KakaoTalk 已啟用且一般故事回合中，只有 NPC 與玩家確實相識、並實際向此手機發出好友申請，才可選附 friendRequests:[{id:"新聯絡人穩定英數ID（最多48字）",name:"角色姓名",quote:"逐字引用本輪正文中該角色已發出好友申請的敘述",time:"故事時間"}]，每輪最多兩筆。出現在角色名單、世界書、開場介紹或同一地點不代表相識或申請；不得為填欄位而編造活動。申請未被玩家接受前，不把該人寫入 contacts、threads 或 chat。收到【KakaoTalk｜好友申請】接受／拒絕某人的明確玩家行動時，照其選擇延續故事；夜灣直接記錄決定，模型不輸出 friendDecisions、不重複新增對應聯絡人及聊天室、不代玩家傳訊。原本作者提供或已有劇情依據的聯絡人保持原行為，不要求所有作品重新申請。';
  const INCOMING_PROMPT='電話與 KakaoTalk 皆啟用時，若 NPC 在一般故事回合確實主動打電話給此手機主人，可選附 incomingCalls:[{id:"穩定英數ID（最多64字）",authorId:"既有一對一聊天室的對方ID；主要聊天用主要聯絡人姓名",authorName:"對應角色姓名",owner:"此手機主人姓名",threadId:"既有一對一聊天室ID；主要聊天用空字串",time:"故事時間",quote:"逐字引用正文中來電者向手機主人打電話的敘述"}]。每輪最多兩筆；未實際來電、未知人物、群聊或仍鎖定的聊天室不得附。正文只呈現來電，不代玩家接聽或拒接，不同時把同一通來電寫成已接／未接通話紀錄，不要求每輪來電。若後續一般故事回合確實敘述一通仍待接的既有來電響鈴結束且未接通，可選附 missedIncoming:[{id:"既有待接來電ID",quote:"逐字引用本輪正文中來電者與手機主人之間響鈴結束且未接通的敘述"}]，最多兩筆；不從現實時間或玩家關閉手機推定未接，不改已接聽／拒接的來電，不代玩家決定，不重複加入普通通話紀錄。只有該次未接事件正文同時確實敘述原來電者留下語音留言時，才在同一 missedIncoming 項目選填 voicemail（實際留言文字，最多600字），quote 必須包含留下語音留言的敘述；沒有留下則省略。語音留言是來電者傳給該手機主人的私人內容，不代表其他 NPC 知道，不代玩家聽取。';
  function scopedIncomingCalls(patch,display,prose,ordinary,prior){
    if(!patch?.incomingCalls)return patch;
    const {incomingCalls,...rest}=patch;
    const known=PhoneCore.normalizeIncomingCalls(prior?.incomingCalls);
    const rows=ordinary?PhoneCore.visibleIncomingCalls({...display,incomingCalls}).filter(row=>
      !known.some(old=>old.id===row.id)&&typeof prose==='string'&&prose.includes(row.quote)&&
      row.quote.includes(row.authorName)&&row.quote.includes(row.owner)&&/來電|打電話|撥打/.test(row.quote)):[];
    if(rows.length)rest.incomingCalls=rows;
    return normalizePatch(rest);
  }
  function scopedMissedIncoming(patch,display,prose,ordinary,choices,originalPatch){
    if(!patch?.missedIncoming)return patch;
    const {missedIncoming,...rest}=patch;
    const calls=PhoneCore.visibleIncomingCalls(display),decided=Interactions?.incomingChoices(display,choices)||[];
    const prior=PhoneCore.visibleMissedIncoming(display);
    const rows=[];
    if(ordinary)for(const row of missedIncoming){
      const call=calls.find(c=>c.id===row.id);
      if(!call||decided.some(c=>c.id===row.id)||prior.some(c=>c.id===row.id)&&
        !(originalPatch?.missedIncoming||[]).some(old=>old.id===row.id&&old.fingerprint===Interactions.incomingFingerprint(call))||
        typeof prose!=='string'||!prose.includes(row.quote)||
        !row.quote.includes(call.authorName)||!row.quote.includes(call.owner)||
        !/未接通|未能接通|無人接聽|未接來電|沒有接通/.test(row.quote))continue;
      const {voicemail,...outcome}=row;
      const leftVoicemail=typeof voicemail==='string'&&/留(?:下|了|下一段|了一段|下了一段)?(?:一段)?(?:語音留言|語音信箱留言)/.test(row.quote)&&!/(?:沒有|未曾|並未|沒有要|沒有留下|不曾|打算|準備|想要|是否|要不要|沒有選擇).{0,12}(?:留|語音留言)/.test(row.quote);
      rows.push({...outcome,...(leftVoicemail?{voicemail}:{}),fingerprint:Interactions.incomingFingerprint(call)});
    }
    if(rows.length)rest.missedIncoming=rows;
    return normalizePatch(rest);
  }
  function newNotifications(patch, sourceId) {
    const items=[];
    const add=(app,targetId,label)=>items.push({id:sourceId+':'+app+':'+targetId,app,targetId,label:String(label).slice(0,100),read:false});
    const chatNotice=(rows,targetId)=>{
      const incoming=(rows||[]).filter(row=>row.from!=='me');
      if(!incoming.length)return;
      const voices=incoming.filter(row=>row.kind==='voice').length;
      const label=incoming.length===1?'傳來一則'+(voices?'語音':'文字')+'訊息'
        :'傳來 '+incoming.length+' 則'+(voices===incoming.length?'語音':'')+'訊息'+(voices&&voices<incoming.length?'（含語音）':'');
      add('kakao',targetId,label);
      const senders=new Set(incoming.map(row=>row.senderId||''));
      if(senders.size===1&&incoming[0].senderId)items.at(-1).senderId=incoming[0].senderId;
    };
    chatNotice(patch.chat,'');
    for (const thread of patch.threads || []) chatNotice(thread.messages,thread.id);
    const notifiedPosts=new Set();
    for(const tweet of patch.tweets || []){
      if(tweet.from==='me' || !tweet.id || notifiedPosts.has(tweet.id))continue;
      notifiedPosts.add(tweet.id);
      add('x',tweet.id,tweet.replyTo?'有新的留言':'有新的貼文');
    }
    for(const row of patch.igStories||[])add('instagram',row.id,'有新的限時動態');
    for(const row of patch.igPosts||[])add('instagram','post:'+row.id,'有新的 Instagram 貼文');
    const newIgPostIds=new Set((patch.igPosts||[]).map(row=>row.id));
    for(const postId of new Set((patch.igNpcComments||[]).map(row=>row.postId)))if(!newIgPostIds.has(postId))add('instagram','post:'+postId,'Instagram 有新留言');
    for(const row of patch.friendRequests||[])add('kakao','friend-request:'+row.id,'收到新的好友申請');
    for(const row of patch.incomingCalls||[])add('phone','incoming:'+row.id,row.authorName+' 來電');
    for(const row of patch.missedIncoming||[])add('phone','incoming:'+row.id,'未接來電');
    if (patch.calls?.length) add('phone','','通話紀錄已更新');
    // Instagram currently presents scripted video overlays, not an inbox.
    // Overlay captions must not imply a new incoming call or message.
    for (const item of patch.photos || []) add('photos',item.id,'收到新的照片');
    for (const item of patch.notes || []) add('notes',item.id,'筆記已更新');
    return items;
  }
  function apply(state, patch, messageId) {
    if (!object(state) || !patch || !object(patch)) return false;
    patch = normalizePatch(patch);
    if (!patch) return false;
    const id=String(messageId || '').slice(0,120);
    if (!id) return false;
    const prior = object(state.phoneUI) && state.phoneUI.version===1 ? state.phoneUI : empty();
    const seenIds = bound(prior.seenIds,60);
    if (seenIds.includes(id)) return false;
    const sent=deliveredSchedules(prior);
    const scheduled=(patch.scheduledMessages||[]).filter(row=>!sent.includes(row.scheduleId));
    const {scheduledMessages,...ordinary}=patch;
    if(!scheduled.length&&!Object.keys(ordinary).length)return false;
    // Materialize only once into the normal incoming-message pipeline.
    patch={...ordinary};
    for(const row of scheduled){
      const item={from:'them',senderId:row.senderId,text:row.text,time:row.time};
      if(!row.threadId){
        if(!(patch.chat||[]).some(m=>m.from==='them'&&m.text===item.text))patch.chat=[...(patch.chat||[]),item];
      }else{
        const threads=patch.threads||[];
        const thread=threads.find(t=>t.id===row.threadId);
        if(!thread)patch.threads=[...threads,{id:row.threadId,messages:[item]}];
        else if(!thread.messages.some(m=>m.from==='them'&&m.senderId===item.senderId&&m.text===item.text))
          patch.threads=threads.map(t=>t===thread?{...t,messages:[...t.messages,item]}:t);
      }
    }
    const result = empty();
    const delivered=deliveredSchedules({deliveredSchedules:[...sent,...scheduled.map(row=>row.scheduleId)]});
    if(delivered.length)result.deliveredSchedules=delivered;
    result.seenIds = bound([...seenIds,id],60);
    const sourceKey = id.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,48) || 'message';
    const newTweets=(patch.tweets || []).map((tweet,index)=>({
      ...tweet,id:tweet.id || 'turn-' + sourceKey + '-' + index
    }));
    const previousStories=PhoneCore.normalizeIgStories(prior.igStories);
    const newStories=(patch.igStories||[]).filter(row=>!previousStories.some(old=>old.id===row.id));
    if(previousStories.length||newStories.length)result.igStories=bound([...previousStories,...newStories],40);
    const previousPosts=PhoneCore.normalizeIgPosts(prior.igPosts);
    const newPosts=(patch.igPosts||[]).filter(row=>!previousPosts.some(old=>old.id===row.id));
    if(previousPosts.length||newPosts.length)result.igPosts=bound([...previousPosts,...newPosts],40);
    const priorComments=PhoneCore.normalizeIgComments(prior.igComments);
    const comments=(patch.igComments||[]).filter(row=>!priorComments.some(old=>old.id===row.id));
    if(priorComments.length||comments.length)result.igComments=bound([...priorComments,...comments],80);
    const previousNpcComments=PhoneCore.normalizeIgNpcComments(prior.igNpcComments);
    const newNpcComments=(patch.igNpcComments||[]).filter(row=>row.postKey&&!previousNpcComments.some(old=>old.id===row.id));
    if(previousNpcComments.length||newNpcComments.length)result.igNpcComments=bound([...previousNpcComments,...newNpcComments],80);
    const previousCommentOrder=PhoneCore.igCommentOrder(prior.igCommentOrder,priorComments,previousNpcComments);
    const commentOrder=PhoneCore.igCommentOrder([...previousCommentOrder.filter(id=>(result.igComments||[]).some(row=>row.id===id)||(result.igNpcComments||[]).some(row=>row.id===id)),...comments.map(row=>row.id),...newNpcComments.map(row=>row.id)],result.igComments,result.igNpcComments);
    if(commentOrder.length)result.igCommentOrder=commentOrder;
    const oldIncoming=PhoneCore.normalizeIncomingCalls(prior.incomingCalls);
    const newIncoming=(patch.incomingCalls||[]).filter(row=>!oldIncoming.some(old=>old.id===row.id));
    if(oldIncoming.length||newIncoming.length)result.incomingCalls=bound([...oldIncoming,...newIncoming],30);
    const oldMissed=PhoneCore.normalizeMissedIncoming(prior.missedIncoming);
    const chosen=Interactions?.incomingChoices({incomingCalls:oldIncoming},state.phoneInteractions)||[];
    const newMissed=(patch.missedIncoming||[]).filter(row=>!oldMissed.some(old=>old.id===row.id)&&!chosen.some(c=>c.id===row.id)&&
      oldIncoming.some(call=>call.id===row.id&&row.fingerprint===Interactions.incomingFingerprint(call)));
    const keptMissed=[...oldMissed,...newMissed].filter(row=>(result.incomingCalls||[]).some(call=>call.id===row.id&&row.fingerprint===Interactions.incomingFingerprint(call)));
    if(keptMissed.length)result.missedIncoming=bound(keptMissed,30);
    const priorRequests=PhoneCore.normalizeFriendRequests(prior.friendRequests);
    const priorDecisions=normalizeFriendDecisions(prior.friendDecisions);
    const newRequests=(patch.friendRequests||[]).filter(row=>!priorRequests.some(old=>old.id===row.id||old.name===row.name)&&!priorDecisions.some(old=>old.id===row.id||old.name===row.name));
    const requests=[...priorRequests,...newRequests];
    const newDecisions=normalizeFriendDecisions(patch.friendDecisions).filter(row=>
      priorRequests.some(item=>item.id===row.id&&item.name===row.name)&&!priorDecisions.some(item=>item.id===row.id));
    const decisions=bound([...priorDecisions,...newDecisions],30);
    while(requests.length>30){
      const oldestResolved=requests.findIndex(row=>decisions.some(item=>item.id===row.id));
      requests.splice(oldestResolved>=0?oldestResolved:0,1);
    }
    if(requests.length)result.friendRequests=requests;
    if(decisions.length)result.friendDecisions=decisions;
    // Only a stored, exact player acceptance materializes a contact and
    // an empty private thread, with no invented greeting or media.
    for(const row of newDecisions.filter(item=>item.choice==='accept')){
      if((prior.contacts||[]).some(c=>c.id===row.id||c.name===row.name)||(prior.threads||[]).some(t=>t.id===PhoneCore.friendThreadId(row.id)))continue;
      patch.contacts=[...(patch.contacts||[]),{id:row.id,name:row.name,avatar:''}];
      patch.threads=[...(patch.threads||[]),{id:PhoneCore.friendThreadId(row.id),name:row.name,participants:[row.id],messages:[]}];
    }
    const resolved=new Set(newDecisions.map(row=>'friend-request:'+row.id));
    const missedTargets=new Set(newMissed.map(row=>'incoming:'+row.id));
    result.notifications = bound([...notifications(prior).map(n=>(n.app==='kakao'&&resolved.has(n.targetId)||n.app==='phone'&&missedTargets.has(n.targetId))?{...n,read:true}:n),...newNotifications({...patch,tweets:newTweets,igStories:newStories,igPosts:newPosts,igNpcComments:newNpcComments,friendRequests:newRequests,incomingCalls:newIncoming,missedIncoming:newMissed},id)],40);
    const privateRows=privatePhoneRecords(prior);
    // Take a snapshot of already-existing entries in the apps which the
    // story actually allowed the player to access. No new unlock state or
    // permanent access; subsequent activity cannot change this snapshot.
    const acquired=(patch.privatePhoneAccess||[]).flatMap(access=>privateRows
      .filter(row=>sameOwner(row,access)&&access.kinds.includes(row.kind))
      .map(row=>({...row,quote:access.quote,source:'device'}))).slice(-24);
    for(const row of patch.privatePhoneUpdates||[]){
      if(privateRows.some(old=>old.ownerId===row.ownerId&&old.ownerName!==row.ownerName))continue;
      const index=privateRows.findIndex(old=>old.ownerId===row.ownerId&&old.id===row.id);
      if(index>=0){
        const old=privateRows[index];
        if(old.kind!==row.kind||!['note','schedule'].includes(row.kind)||
          (old.text===row.text&&old.time===row.time))continue;
        privateRows.splice(index,1);
      }
      privateRows.push(row);
    }
    if(privateRows.length)result.privatePhones=privateRows.slice(-80);
    const revealed= revealedPhones(prior);
    for(const row of [...acquired,...(patch.revealedPhones||[])]){
      if(revealed.some(old=>old.ownerId===row.ownerId&&old.ownerName!==row.ownerName))continue;
      const index=revealed.findIndex(old=>old.ownerId===row.ownerId&&old.id===row.id);
      if(index>=0){
        const old=revealed[index];
        // A new witnessed version of a note or appointment can replace its
        // prior projection. Messages, calls and searches are append-only.
        if(old.kind!==row.kind||!['note','schedule'].includes(row.kind)||
          (old.text===row.text&&old.time===row.time))continue;
        revealed.splice(index,1);
      }
      revealed.push(row);
    }
    if(revealed.length)result.revealedPhones=revealed.slice(-24);
    const presence=normalizePresence([...normalizePresence(prior.presence),...(patch.presence||[])],33).slice(-30);
    if(presence.length)result.presence=presence;
    for (const [key,max] of [['chat',150],['calls',25],['events',8]]) {
      result[key] = bound([...(Array.isArray(prior[key]) ? prior[key] : []), ...(Array.isArray(patch[key]) ? patch[key] : [])],max);
    }
    result.tweets = bound([...(Array.isArray(prior.tweets) ? prior.tweets : []),...newTweets],80);
    result.instagram.messages = bound([
      ...(Array.isArray(prior.instagram?.messages) ? prior.instagram.messages : []),
      ...(Array.isArray(patch.instagram?.messages) ? patch.instagram.messages : [])
    ],80);
    for (const [key,max] of [['contacts',30],['threads',30],['photos',80],['notes',80]]) {
      result[key] = PhoneCore.mergeRecords(prior[key],patch[key],max,key==='threads');
    }
    for (const key of ['storyTime','storyDate']) result[key] = patch[key] || prior[key] || '';
    state.phoneUI = result;
    return true;
  }
  function mergeDisplay(card, overlay) {
    const base = PhoneCore?.normalize(card);
    if(!base)return base;
    if(!object(overlay)||overlay.version!==1){const {friendRequests,incomingCalls,missedIncoming,...original}=base;return original;}
    const pinned=Interactions?.pinnedSocialIds(base)||new Set();
    const seeds=base.tweets.filter(post=>pinned.has(post.id));
    const stream=[...base.tweets,...(Array.isArray(overlay.tweets)?overlay.tweets:[])];
    const tweets=pinned.size?[...seeds,...bound(stream.filter(post=>!pinned.has(post.id)),80-seeds.length)].slice(0,80):bound(stream,80);
    // If all 80 initial slots are pinned, no dynamic post can replace them.
    const input = {
      ...base,
      ...(Array.isArray(overlay.igStories)?{igStories:PhoneCore.normalizeIgStories(overlay.igStories)}:{}),
      ...(Array.isArray(overlay.igPosts)?{igPosts:PhoneCore.normalizeIgPosts(overlay.igPosts)}:{}),
      igComments:PhoneCore.normalizeIgComments(overlay.igComments),
      igNpcComments:PhoneCore.normalizeIgNpcComments(overlay.igNpcComments),
      igCommentOrder:PhoneCore.igCommentOrder(overlay.igCommentOrder,overlay.igComments,overlay.igNpcComments),
      ...(Array.isArray(overlay.incomingCalls)?{incomingCalls:PhoneCore.normalizeIncomingCalls(overlay.incomingCalls)}:{incomingCalls:undefined}),
      missedIncoming:PhoneCore.normalizeMissedIncoming(overlay.missedIncoming),
      ...(Array.isArray(overlay.friendRequests)?{friendRequests:PhoneCore.normalizeFriendRequests(overlay.friendRequests).filter(row=>!normalizeFriendDecisions(overlay.friendDecisions).some(item=>item.id===row.id))}:{friendRequests:undefined}),
      chat:bound([...base.chat,...(Array.isArray(overlay.chat)?overlay.chat:[])],150),
      tweets:seeds.length===80?seeds:tweets,
      calls:bound([...base.calls,...(Array.isArray(overlay.calls)?overlay.calls:[])],25),
      events:bound([...base.events,...(Array.isArray(overlay.events)?overlay.events:[])],8),
      instagram:{...base.instagram,messages:bound([
        ...base.instagram.messages,...(Array.isArray(overlay.instagram?.messages)?overlay.instagram.messages:[])
      ],80)}
    };
    for (const [key,max] of [['contacts',30],['threads',30],['photos',80],['notes',80]]) {
      input[key] = PhoneCore.mergeRecords(base[key],overlay[key],max,key==='threads');
    }
    for (const key of ['storyTime','storyDate']) input[key] = overlay[key] || base[key];
    return PhoneCore.normalize(input);
  }
  // Group media is scoped to the exact set of participants at the addressed turn.
  // No group photo can be inferred from a legacy text-only or one-to-one prefix.
  function groupPhotoTarget(thread, name, contacts=[]) {
    if (!thread?.id || !Array.isArray(thread.participants)) return null;
    const members = [...new Set(thread.participants)].sort();
    if (members.length < 2 || members.length > 30 ||
        members.some(id=>typeof id !== 'string' || !id || id.length>80)) return null;
    const threadId=thread.id, key=JSON.stringify(['group',threadId,members]);
    if(key.length>3000)return null; // fail closed rather than truncate an audience key
    const prefix='【KakaoTalk｜對 '+name+' 發送訊息｜聊天室 ID：'+threadId+'｜群聊成員 ID：'+JSON.stringify(members)+'】';
    return {group:true,threadId,name,members,key,prefix,
      audience:members.map(id=>contacts.find(c=>c.id===id)?.name || id).join('、'),
      memberNames:Object.fromEntries(members.map(id=>[id,contacts.find(c=>c.id===id)?.name || id]))};
  }
  // The accepted story input, not the model, owns the player's DM.
  // Match the exact currently visible thread and group audience.
  function withDMPlayerMessage(patch,user,display,allowed=()=>false,time='',originalPatch=null){
    if(user?.role!=='user'||typeof user.content!=='string'||!display?.apps.includes('kakao'))return patch;
    const targets=[];
    if(display.contactName)targets.push({threadId:'',prefix:'【KakaoTalk｜對 '+display.contactName+' 發送訊息】'});
    for(const thread of display.threads||[]){
      if(!allowed(thread.id)||!thread.participants?.length)continue;
      const name=thread.name||thread.participants.map(id=>display.contacts.find(c=>c.id===id)?.name||id).join('、');
      const target=thread.participants.length>1?groupPhotoTarget(thread,name,display.contacts):{threadId:thread.id,prefix:'【KakaoTalk｜對 '+name+' 發送訊息｜聊天室 ID：'+thread.id+'】'};
      if(target)targets.push(target);
    }
    const matches=targets.filter(target=>user.content.startsWith(target.prefix));
    if(matches.length!==1)return patch;
    const target=matches[0];
    const text=user.content.slice(target.prefix.length).replace(/（這段(?:群聊|私訊)之前已收到照片：[^\n]*）$/,'').trim();
    if(!text||text.length>1600)return patch;
    const previous=target.threadId?originalPatch?.threads?.find(t=>t.id===target.threadId)?.messages:originalPatch?.chat;
    const stamp=previous?.find(m=>m.from==='me'&&m.text===text)?.time||time;
    const player={from:'me',text,time:/^\d{2}:\d{2}$/.test(stamp)?stamp:''};
    const next={...(patch||{})};
    if(!target.threadId)next.chat=[player,...(next.chat||[]).filter(m=>m.from!=='me').slice(0,149)];
    else{
      const existing=(next.threads||[]).find(t=>t.id===target.threadId);
      const thread=display.threads.find(t=>t.id===target.threadId);
      const sameAudience=!existing?.participants||JSON.stringify([...existing.participants].sort())===JSON.stringify([...thread.participants].sort());
      const replies=sameAudience?(existing?.messages||[]).filter(m=>m.from!=='me'):[];
      next.threads=[{id:target.threadId,messages:[player,...replies.slice(0,149)]},...(next.threads||[]).filter(t=>t.id!==target.threadId)].slice(0,3);
    }
    return normalizePatch(next);
  }
  function groupPhotoExchanges(messages,target) {
    if(!target?.group)return [];
    const rows=[];let addressed=false,ordinary=false,sent=null;
    for(const message of messages || []){
      if(message.role==='user'){
        addressed=typeof message.content==='string' && message.content.startsWith(target.prefix);
        ordinary=!/^【(?:KakaoTalk|Instagram|X｜)/.test(String(message.content||'').trim());
        sent=addressed && message.storyImage ? {message,image:message.storyImage} : null;
        if(sent)rows.push(sent);
      }else if(message.role==='assistant' && (addressed||ordinary)){
        const selected=message.variants?.[message.activeVariant || 0];
        const patch=normalizePatch(selected ? selected.phonePatch : message.phonePatch);
        const thread=patch?.threads?.find(t=>t.id===target.threadId);
        const validMembership=!thread?.participants || JSON.stringify([...new Set(thread.participants)].sort())===JSON.stringify(target.members);
        const replies=validMembership ? (thread?.messages || []).filter(m=>m.from!=='me' && m.text.trim() && target.members.includes(m.senderId)) : [];
        const anchor=reply=>reply && {messageId:message.id,text:reply.text,senderId:reply.senderId};
        if(sent)sent.anchor=anchor(replies.at(-1));
        const offer=patch?.photoOffer;
        const reply=offer?.threadId===target.threadId && replies.findLast(m=>m.senderId===offer.senderId);
        if(reply && (addressed || (ordinary && Array.isArray(thread?.participants) && validMembership)))rows.push({message,offer,anchor:anchor(reply),senderId:offer.senderId,
          signature:JSON.stringify([offer.senderId,offer.kind,offer.description])});
        addressed=false;ordinary=false;sent=null;
      }
    }
    return rows;
  }
  // Public X photos are never inferred from DM/group attachments, galleries,
  // or arbitrary image URLs in a model patch. An explicit player action owns its ID.
  const xIdPattern=/^player-x-[a-f0-9-]{36}$/;
  const xAliasPattern=/^@night_[a-f0-9]{12}$/;
  function xAliasIdentity(handle){
    if(typeof handle!=='string'||!xAliasPattern.test(handle))return null;
    return {authorId:'x-alias-'+handle.slice(7),authorName:'匿名使用者',authorHandle:handle};
  }
  const isAliasPost=post=>{
    const identity=xAliasIdentity(post?.authorHandle);
    return !!identity&&post.from==='me'&&xIdPattern.test(post.id)&&
      post.authorId===identity.authorId&&post.authorName===identity.authorName;
  };
  function xAliasAvailable(tweets,handle,primaryHandle=''){
    const identity=xAliasIdentity(handle);
    if(!identity||String(primaryHandle).trim().toLowerCase()===handle)return false;
    return !(tweets||[]).some(post=>(post.authorId===identity.authorId||
      String(post.authorHandle||'').trim().toLowerCase()===handle)&&!isAliasPost(post));
  }
  function xPublishPrefix(id,replyTo='',alias='') {
    if(!xIdPattern.test(id) || typeof replyTo!=='string' || replyTo.length>80||
      (alias!==''&&(!replyTo||!xAliasIdentity(alias))))return '';
    try{return '【X｜公開發佈｜貼文 ID：'+id+'｜回覆 ID：'+encodeURIComponent(replyTo)+(alias?'｜匿名帳號：'+alias:'')+'】';}catch(_){return '';}
  }
  function xPlayerIntent(message) {
    if(message?.role!=='user' || typeof message.content!=='string')return null;
    const m=/^【X｜公開發佈｜貼文 ID：(player-x-[a-f0-9-]{36})｜回覆 ID：([^｜】]*)(?:｜匿名帳號：(@night_[a-f0-9]{12}))?】([\s\S]+)$/.exec(message.content);
    if(!m)return null;
    try{
      const replyTo=decodeURIComponent(m[2]),alias=m[3]||'',text=m[4].trim();
      if(!text || text.length>1200 || (alias&&(!replyTo||message.storyImage)) ||
        message.content!==xPublishPrefix(m[1],replyTo,alias)+m[4])return null;
      return {id:m[1],replyTo,text,from:'me',...(alias?xAliasIdentity(alias):{})};
    }catch(_){return null;}
  }
  function matchesXIntent(post,intent){
    if(!post||!intent||post.id!==intent.id||post.from!=='me'||
      post.replyTo!==intent.replyTo||post.text!==intent.text)return false;
    return intent.authorId?isAliasPost(post)&&post.authorId===intent.authorId&&
      post.authorHandle===intent.authorHandle:!post.authorId;
  }
  // Recover an accepted alias only from this story's selected history or its
  // own saved posts. Never use a platform account, device ID, or another story.
  function xAliasFromHistory(messages,tweets){
    let user=null,handle='';
    for(const message of messages||[]){
      if(message.role==='user'){user=message;continue;}
      if(message.role!=='assistant'||!user)continue;
      const intent=xPlayerIntent(user);user=null;
      const selected=message.variants?.[message.activeVariant||0];
      const patch=selected?selected.phonePatch:message.phonePatch;
      if(intent?.authorHandle&&(patch?.tweets||[]).filter(t=>matchesXIntent(t,intent)).length===1)
        handle=intent.authorHandle;
    }
    return handle||(tweets||[]).slice().reverse().find(isAliasPost)?.authorHandle||'';
  }
  function xPublicPost(tweets,id,allowed=()=>true) {
    const seen=new Set();let next=id,post=null;
    while(next){
      if(seen.has(next) || seen.size>=80)return null;
      seen.add(next);
      const found=(tweets || []).filter(t=>t.id===next);
      if(found.length!==1 || !allowed(next))return null;
      if(!post)post=found[0];
      next=found[0].replyTo;
    }
    return post;
  }
  // A rejected alias action never became public. Its dependent replies are
  // therefore not evidence that a character saw it. Keep independent updates,
  // including unrelated NPC posts and activity in other apps.
  function withoutUnacceptedAliasReplies(rows, intent){
    if(!intent?.authorHandle)return rows;
    const rejected=new Set([intent.id]);
    let changed=true;
    while(changed){
      changed=false;
      for(const row of rows){
        if(row.id&&rejected.has(row.replyTo)&&!rejected.has(row.id)){
          rejected.add(row.id);changed=true;
        }
      }
    }
    return rows.filter(row=>!rejected.has(row.id)&&!rejected.has(row.replyTo));
  }
  function withXPlayerPost(patch,user,tweets,allowed,primaryHandle='') {
    const intent=xPlayerIntent(user);
    if(!intent)return patch;
    // Even if the target disappeared or locked during the request, never let
    // the model's echo bypass the platform's explicit-publication gate.
    const other=(patch?.tweets || []).filter(t=>t.id!==intent.id && t.from!=='me');
    if((tweets || []).some(t=>t.id===intent.id) ||
       (intent.authorHandle&&!xAliasAvailable(tweets,intent.authorHandle,primaryHandle)) ||
       (intent.replyTo && !xPublicPost(tweets,intent.replyTo,allowed)))
      return patch ? normalizePatch({...patch,tweets:withoutUnacceptedAliasReplies(other,intent).slice(0,2)}) : null;
    return normalizePatch({...patch,tweets:[intent,...other.slice(0,2)]});
  }
  // A reply revision may change NPC reactions, not the player's already
  // accepted publication. Never infer a successful publication from the
  // model's revised output or resurrect a rejected original action.
  function retainXPlayerPost(patch,user,originalPatch) {
    const intent=xPlayerIntent(user);
    if(!intent)return patch;
    const prior=(originalPatch?.tweets||[]).filter(t=>t.id===intent.id);
    const accepted=prior.length===1&&matchesXIntent(prior[0],intent);
    const other=(patch?.tweets||[]).filter(t=>t.id!==intent.id&&t.from!=='me');
    return normalizePatch({...patch,tweets:accepted?[intent,...other.slice(0,2)]:withoutUnacceptedAliasReplies(other,intent).slice(0,3)});
  }
  const xFingerprint=t=>JSON.stringify([t.id,t.replyTo || '',t.from,t.authorId || '',t.text]);
  function xPhotoRows(messages,tweets,allowed=()=>true) {
    const rows=[];let user=null;
    for(const message of messages || []){
      if(message.role==='user'){user=message;continue;}
      if(message.role!=='assistant' || !user)continue;
      const preceding=user;user=null;
      const selected=message.variants?.[message.activeVariant || 0];
      const patch=normalizePatch(selected ? selected.phonePatch : message.phonePatch);
      if(!patch)continue;
      const intent=xPlayerIntent(preceding);
      const match=t=>{
        const live=t && xPublicPost(tweets,t.id,allowed);
        return live && xFingerprint(live)===xFingerprint(t);
      };
      if(intent && preceding.storyImage){
        const post=patch.tweets?.find(t=>t.id===intent.id && t.from==='me' && !t.authorId && t.replyTo===intent.replyTo && t.text===intent.text);
        if(match(post))rows.push({postId:post.id,message,image:preceding.storyImage,signature:xFingerprint(post)});
      }
      // Do not make a private/phone turn into a public photo offer. Ordinary
      // story turns with a player image are excluded too unless explicitly X.
      const content=typeof preceding.content==='string'?preceding.content.trim():'';
      if(/^【(?:KakaoTalk|Instagram)/.test(content) ||
         (preceding.storyImage && !intent))continue;
      const offer=patch.xPhotoOffer;
      const post=offer && patch.tweets?.find(t=>t.id===offer.postId && t.authorId===offer.senderId && t.from==='them');
      if(match(post)){
        const signature=JSON.stringify([xFingerprint(post),offer.senderId,offer.kind,offer.description]);
        if(signature.length<=4500)rows.push({postId:post.id,message,offer,senderId:offer.senderId,key:JSON.stringify(['x',post.id]),signature});
      }
    }
    return rows;
  }
  const PROMPT = [
    '【作品手機動態（僅此卡啟用）】',
    '手機 UI 是既有故事的呈現方式，不是新世界。不得為了更新手機而增加事件密度、讓 NPC 全知，或代玩家編造未說過的話。',
    '只有本輪故事確實產生手機主人可合理取得的新內容，或下述已發生的 NPC 私人手機活動／取得機會時，才在故事正文結束後附加一次下列資料區塊；沒有變動時絕對不要輸出。',
    'NPC 可在一般故事回合依自己的作息、既有日程、所在地、關係與知情範圍主動聯絡、參與群聊或公開發文，不必等玩家開啟手機。忙碌、睡眠、無訊號或不願回覆均可合理成立；不可把沉默當成必須補發訊息的理由。時間推進與日程到期只是機會，不代表事件已發生，不替玩家行動，不複製 NPC 私人日程至手機。只有確實已送達此手機、或已公開且可見的活動才寫入區塊。沿用故事時間，不使用裝置時間推算 NPC 行為；沒有時間依據就省略時間欄位。',
    OPEN,
    '{"chat":[{"from":"them","time":"23:41","text":"..."}],"tweets":[{"id":"school-event-1","authorId":"npc-a","authorName":"某同學","authorHandle":"@someone","text":"...","date":"今天","eventId":"已知事件ID","sourceKind":"hearsay"},{"id":"school-reply-1","replyTo":"school-event-1","authorId":"npc-b","authorName":"另一位同學","text":"我看到的不是這樣","date":"今天"}],"calls":[{"group":"今天","items":[{"name":"...","type":"未接","time":"23:40","count":"1"}]}],"events":[{"time":"明天","title":"..."}],"instagram":{"messages":[{"from":"them","text":"...","delay":0}]}}',
    CLOSE,
    '可選擴充：contacts:[{id,name,avatar}]；threads:[{id,name,participants:[聯絡人ID],messages:[{from,senderId,time,text}]}]；photos:[{id,src,title,caption}]；notes:[{id,title,text}]；storyTime、storyDate 為故事內顯示時間與日期。',
    '一般故事回合若玩家已明確選擇查看另一位 NPC 的手機，而且故事正文確實揭露了手機上的內容，可附 revealedPhones:[{ownerId,ownerName,id,kind:"message/note/call/search/schedule/photo/voice",text,quote,time}]，每輪最多兩筆。ownerId 使用已知聯絡人 ID（主要聯絡人沒有 ID 時使用其名稱），ownerName 必須完全相符；quote 逐字引用本輪正文中包含姓名及 text 的可見內容。只記錄已實際看見的片段，不提供整支手機、不自動取得權限、不代玩家查看、不將其他角色未公開的活動、鎖定內容或內心想法寫入。不因玩家要求就必定成功；玩家可依劇情取得機會、偷看或發現秘密，不要求 NPC 必須主動同意。尊重作者條件、角色行為、世界狀態與後果。不得放入手機私訊、通話或社群回合，不要把這些紀錄混入原手機 chat、notes 或 events；此欄僅為已揭露內容的歷史回看。沒有實際揭露就省略。',
    '收到【角色手機探索｜[角色ID,角色姓名,ask/peek]】開頭的玩家行動時，只是玩家提出當前故事內的查看或偷看嘗試，不代表成功、已拿到手機、已破解密碼或角色已知情。依目前故事位置、角色、鎖定條件及合理機會敘述成功、失敗或被發現；只在正文確實看見內容時附 revealedPhones，限這次明確指定的手機主人，不能跨角色寫入。既有作者機關仍由本機控制，模型不能解鎖。玩家自由文字行動仍照常處理。不得據此操作任何現實裝置。',
    '一般故事回合，NPC 若依自身生活與已發生的劇情實際使用自己的手機，可在同一區塊附 privatePhoneUpdates:[{ownerId,ownerName,id,kind:"message/note/call/search/schedule/photo/voice",text,quote,time}]，每輪最多兩筆。已知角色 ID 與姓名必須相符；quote 逐字引用正文中該 NPC 已發生的手機活動，正文不需要也不得為填欄位而揭露私人 text。只寫角色自己的實際手機紀錄，不複製玩家手機、作者鎖定內容、未發生的日程或其他角色秘密。不能為了填紀錄編造額外事件。筆記、日程可用同一 ID 更新，訊息、通話、搜尋新增 ID；這些資料只存在該故事本機私人裝置，不進入通知、玩家手機或自動提示詞。', 
    '玩家以角色手機探索行動指定主人後，若本輪正文確實讓玩家取得該 NPC 手機並有機會看到特定 App，可附 privatePhoneAccess:[{ownerId,ownerName,kinds:["note","search"],quote}]，最多一項；quote 必須逐字包含主人姓名與成功查看的 App 名稱，例如筆記、搜尋紀錄。只選當下確實可查看的種類；仍鎖定、未接觸、被阻止或只是嘗試就不附。夜灣僅取該主人原先已存在的紀錄，不由模型在探索回合補寫秘密，也不代表永久持有手機。正文只描述玩家確實看見的情境；不得說出未提供的既存私密正文，也不得繞過作者機關。', 
    '私人相簿使用 kind:"photo"，text 為該張已拍攝照片的具體可見畫面描述（人物、服裝、地點、光線、視角，最多300字），以穩定 ID 記錄，像訊息一樣只新增不覆寫。quote 依上述私人活動或已揭露規則提供。只有成功查看相簿時才允許 privatePhoneAccess.kinds 包含 photo；不要為了填相簿補造拍攝、傳送或公開事件。不得輸出圖片網址、素材 ID 或聲稱圖像已生成。取得紀錄後，玩家可自行決定是否使用現有圖片服務將畫面視覺化；不會自動生成或分享。',
    '私人語音訊息使用 kind:"voice"，只保存手機主人本人在故事中確實錄製或發出的語音台詞（text 為逐字台詞，不含旁白、內心或其他說話者），每則穩定 ID，不得覆寫或虛構錄製事件。不提供音檔網址或素材 ID；privatePhoneAccess.kinds 只有正文確實能取得該語音訊息時才含 voice。一般訊息、未讀通知與通話紀錄不等同已取得語音。玩家取得後可自行選擇裝置聲線合成播放，並非原始錄音；不自動朗讀、不加入原手機或其他角色的對話。',
    '已查看手機的索引僅供同一角色的同一紀錄識別，不代表目前仍可看手機，也不是其他角色的知情範圍。只有再次實際看見變更後的筆記或行程，才能沿用原 ownerId/id/kind 更新；訊息、通話與搜尋是新增紀錄，使用新 ID。沒有再次揭露時保留之前看見的內容，不補造資料。',
    '以上欄位同樣放進該 JSON 區塊。沿用人物覆寫中的 ID；多人或群聊請用 threads，勿混入主要聯絡人的 chat。新聊天室須提供 name 與 participants；既有聊天室只附新訊息。照片與筆記依 ID 更新，照片只能使用故事已提供的真實圖片網址，不得編造網址。照片與筆記只屬於手機主人可取得的資料。',
    '收到一對一 KakaoTalk 私訊時，角色若以私訊回覆，將回覆文字放在同一個 chat 或 threads 的 messages。偶爾可隨角色意願在同一區塊附 photoOffer:{threadId:"聊天室 ID（主要聯絡人填空字串）",kind:"scene 或 selfie",description:"角色想分享的具體畫面"}。自然適合才提議，不必每輪提供。一般故事回合也可主動提出：同一區塊須含該聊天室的 NPC 新訊息及 photoOffer.senderId（主要聯絡人填手機聯絡人名稱，其他單人聊天室填成員 ID），不得在其他手機私訊或通話回合跨聊天室提出。提議尚未傳送照片，不得描寫已收到、看到或分享；玩家傳來的私訊圖片只有該私訊對象可見。',
    '收到含「群聊成員 ID」的 KakaoTalk 群聊訊息時，附件只屬於該聊天室及所列成員，不可透露給其他聊天室、X 或未列出的 NPC。若群內某成員自然想分享照片，photoOffer 必須填同一 threadId、senderId（必須是列出的成員 ID）、kind、description，並在該 threads.messages 中提供同一 senderId 的實際回覆。一般故事回合可自然主動提出，並在同一 threads 項明確列出既有完整 participants；不得更改成員來提出照片。最多一個提議，不需每輪提供；未確認送達前不可敘述已分享。群組成員變更不代表新成員已看到先前照片。',
    '收到【KakaoTalk 已結束即時通話紀錄｜對象：...】時，後文是玩家確認的過去通話紀錄，不是當前正在說的台詞。只讓該通話雙方合理知道紀錄，不重演通話、不虛構其他角色知情、不另發手機訊息、不輸出手機動態區塊。依故事自然延續；不把轉錄當成絕對客觀事實。',
    '收到【KakaoTalk 語音通話｜對象：[聊天室ID,角色ID]】開頭的玩家逐字稿時，這是已接通的一對一輪流通話。只將該角色直接說出口的簡短回覆放入原 chat（空聊天室 ID）或原 threads.messages，from:"them"、明確 senderId、kind:"voice"、text；不得代玩家說話、換對象、加入其他手機動態或敘述已播放音訊。區塊外可保留簡短故事情境。不要自行開始下一輪通話。',
    '只有本輪另有「可引用的日程手機活動」清單時，才可在一般故事回合附 scheduledMessages:[{scheduleId,threadId,senderId,text,quote,time}]，最多兩則。必須完全使用清單中的 ID，quote 逐字引用本輪正文中含該角色姓名及實際已送達的 text，不能只是計畫、假設或私人日程。不要在 chat/threads 重複同一訊息，不必為日程補造聯絡；此欄不會結案日程。',
    '只有角色在故事內明確對此手機公開可聯絡狀態時，才可附 presence:[{threadId:"既有一對一聊天室 ID，主要聯絡人填空字串",senderId:"該聯絡人 ID，主要聯絡人用名稱",status:"available/busy/away/offline/unknown"}]，每輪最多三筆。這是最近公開狀態而非真實在線監測，不得從私人日程推斷、不得用於群聊或鎖定聊天室，不因狀態代玩家決定是否聯絡。沒有變更就省略；不再顯示時用 unknown。',
    '角色可依情境自主選擇傳文字或語音，不需要玩家要求，也不必每輪傳語音。在既有 chat 或 threads.messages 的該則角色訊息加 kind:"voice"、from:"them"、明確 senderId 與 text（真正會說出口的台詞，最多 1200 字，不含動作、內心描寫或音效）。主要聯絡人 chat 使用手機主要聯絡人 ID／名稱；threads 使用該聊天室的成員 ID。不替玩家傳語音，不虛構音訊網址、聲線 ID、秒數、已播放或已聽見。夜灣在玩家點擊時依其共用聲線播放；不增加額外故事事件。',
    'X 的 tweets 使用 id 指向貼文，replyTo 引用已存在的貼文 ID 即為留言；每個 NPC 可有各自的 authorId、authorName、authorHandle。eventId 僅引用故事已確認的事件 ID；sourceKind 可用 witness/media/hearsay/unknown，沒有根據就省略。不可讓角色知道沒接觸過的私密事件、不可把傳聞當成事實，也不必讓所有貼文圍繞玩家。舊版只有 text/date/replies 數字的貼文仍有效。',
    '收到【X｜公開發佈｜貼文 ID：…｜回覆 ID：…】時，這是玩家明確選擇故事內公開的貼文或留言，只有這次傳送的附件可作為公開照片。玩家貼文 ID、文字與 replyTo 由夜灣記錄；模型只需提供其他 NPC 的合理反應，不要再代玩家發文。不要把私訊、群聊、收藏相簿或未公開的照片帶入 X。',
    '若公開留言標記另含「匿名帳號」，該次文字只以指定故事小號公開；NPC 能接觸的只有可見帳號、留言及合理已知的公開資訊。小號與玩家真身的對應是玩家操作資訊，不是任何 NPC 自動知道的事。不得從玩家身分、手機主人、過去私訊、模型上下文或內部 ID 推定小號真身，不得讓 NPC 自動揭穿、稱呼真名、跨帳號傳訊或建立知情關係。只有故事中有獨立且已發生的合理證據才可形成角色知情；不得代玩家揭露。小號不附照片，模型不得偽造 player-x 或 x-alias 開頭的身分或貼文。',
    'NPC 可偶爾提出公開照片：同一區塊的 tweets 必須含明確 id、authorId、文字及必要 replyTo；另填 xPhotoOffer:{postId:"該貼文 ID",senderId:"相同 authorId",kind:"scene 或 selfie",description:"公開照片的具體畫面"}。只限公開、來源合理的貼文，不在私訊／群聊／視訊回合提出，不每輪提出，未經玩家確認生成及發布前不能敘述照片已公開或被看見。不得使用相簿 ID、私訊 ID 或編造照片網址。每輪最多一張提議。',
    'photoOffer／xPhotoOffer 的 description 就是本輪直接供圖片模型使用的畫面描述（最多 600 字），不是一句模糊標題。依照片用途描述實際可見人物、當下服裝、姿勢／表情、地點、光線、拍攝視角與構圖；只取該 NPC 合理知道且願意分享的內容。沒有照片意願就不輸出，不另呼叫文字模型，也不虛構已生成圖片。',
    '只保留真正新增的欄位和紀錄；不要重複既有內容。上述是 JSON 格式範例，不是實際事件。X 的 from=me 和聊天 from=me 都只能記錄玩家明確提供過的訊息；KakaoTalk 玩家本輪送出的文字由夜灣直接記錄，不要重複寫入 from=me；本輪實際送出的每一則角色私訊都要完整放在對應聊天室，不能只將部分回覆寫入手機資料。玩家在 X 發送的回覆須依所給的貼文 ID、內容建立對應 replyTo，不能偽造玩家發言。區塊外照常寫故事，且不要附任何 HTML/JavaScript。'
  ].join('\n');
  return Object.freeze({OPEN,CLOSE,extract,normalizePatch,revealedPhones,revealedIndex,visibleRevealed,privatePhoneRecords,visiblePrivateActivity,privatePhotoRef,isPrivatePhotoLink,inspectionOwners,inspectionDraft,isInspection,inspectionIntent,visiblePresence,contactPresence,scheduleTargets,visibleScheduled,deliveredSchedules,restrictVoiceReply,callPrefix,recapPrefix,callIntent,isCall,isRecap,callScope,apply,mergeDisplay,notifications,empty,PROMPT,IG_PROMPT,IG_POST_PROMPT,INCOMING_PROMPT,scopedIncomingCalls,scopedMissedIncoming,igCommentPrefix,withIgComment,scopedIgNpcComments,FRIEND_PROMPT,friendChoiceText,scopedFriendActivity,scopedIgStories,igPhotoRef,groupPhotoTarget,withDMPlayerMessage,groupPhotoExchanges,xPublishPrefix,xPlayerIntent,xPublicPost,withXPlayerPost,retainXPlayerPost,xPhotoRows,xAliasFromHistory,xAliasAvailable});
});

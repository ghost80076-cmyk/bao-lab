/* Optional phone presentation data adapter. No model calls, storage or HTML execution. */
(function(root, factory) {
  const api = factory(typeof module === 'object' && module.exports
    ? require('./phone-interaction-core.js') : root?.BAOPhoneInteractionCore);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BAOPhoneUICore = api;
})(typeof window !== 'undefined' ? window : null, function(Interactions) {
  'use strict';
  const obj = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const txt = (value, max = 300) => String(value ?? '').slice(0, max);
  const arr = (value, max = 30) => Array.isArray(value) ? value.slice(0, max) : [];
  const allowedApps = ['phone', 'kakao', 'x', 'instagram', 'spotify', 'photos', 'notes'];
  // No active content, executable URLs, or arbitrary remote HTTP media.
  function media(value) {
    const url = String(value ?? '').trim();
    if (url.length > 350000) return '';
    if (url.length <= 2048 && /^https:\/\/[^\s<>"']+$/i.test(url)) return url;
    if (/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(url) && url.length <= 350000) return url;
    if (url.length <= 2048 && /^(?:(?:assets|media|uploads)\/)?[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp|gif|mp3|m4a|ogg|wav|mp4|webm)$/i.test(url) && !url.split('/').includes('..')) return url;
    return '';
  }
  const id = value => txt(value, 80).trim();
  const unique = list => list.filter((item, index) => item.id && list.findIndex(other => other.id === item.id) === index);
  const messages = value => arr(value, 150).filter(obj).map(item => ({
    from: ['me', '我', '나'].includes(item.from) ? 'me' : 'them',
    time: txt(item.time, 30), text: txt(item.text, 1600),
    senderId: id(item.senderId), senderName: txt(item.senderName, 80),
    // Voice is an incoming fictional message with a spoken transcript, not a media URL.
    ...(item.kind==='voice' && item.from==='them' && typeof item.senderId==='string' && item.senderId.trim() && item.senderId.trim().length<=80 && typeof item.text==='string' && item.text.trim() && item.text.trim().length<=1200 ? {kind:'voice'} : {})
  }));
  // Public or explicitly addressed fictional publications. No media URLs or inferred private account identity.
  const storyId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value);
  const storyIdentity=value=>typeof value==='string'&&value.trim()===value&&!!value&&value.length<=80&&!/[\x00-\x1f\x7f】]/.test(value);
  function normalizeIgAudience(row){
    if(row.visibility!=='selected'||!obj(row.audience))return null;
    const {owner,npcIds}=row.audience;
    if(typeof owner!=='string'||(owner!==''&&!storyIdentity(owner))||
      !Array.isArray(npcIds)||npcIds.length>12||npcIds.some(id=>!storyIdentity(id))||
      new Set(npcIds).size!==npcIds.length||(!owner&&!npcIds.length))return null;
    return {owner,npcIds:npcIds.slice()};
  }
  function igAudienceVisible(display,row){
    if(row.visibility==='public')return true;
    const audience=normalizeIgAudience(row);
    if(!audience?.owner||audience.owner!==display.userName)return false;
    return audience.npcIds.every(id=>{
      const matches=(display.contacts||[]).filter(c=>c.id===id);
      return matches.length===1&&storyIdentity(matches[0].name)&&matches[0].name!==display.userName&&id!==row.authorId;
    });
  }
  function normalizeIgStories(value,max=40){
    const out=[];
    for(const row of arr(value,40)){
      if(!obj(row)||!['public','selected'].includes(row.visibility)||!storyId(row.id)||!storyIdentity(row.authorId)||!storyIdentity(row.authorName)||
        typeof row.text!=='string'||!row.text.trim()||row.text.length>600||
        typeof row.quote!=='string'||!row.quote.trim()||row.quote.length>300||
        out.some(item=>item.id===row.id))continue;
      const audience=normalizeIgAudience(row);
      if(row.visibility==='selected'&&!audience||row.visibility==='public'&&row.audience!=null)continue;
      const photoDescription=typeof row.photoDescription==='string'&&row.photoDescription.length<=600&&/照片|圖片|相片/.test(row.quote)
        ?row.photoDescription.trim():'';
      out.push({id:row.id,authorId:row.authorId,authorName:row.authorName,visibility:row.visibility,...(audience?{audience}:{}),text:row.text.trim(),quote:row.quote,time:txt(row.time,30),
        ...(photoDescription?{photoDescription}:{})});
      if(out.length>=max)break;
    }
    return out;
  }
  function visibleIgStories(display){
    if(!display?.apps?.includes('instagram')||display.interactions?.invalid)return [];
    return normalizeIgStories(display.igStories).filter(row=>{
      if(row.authorName===display.userName||!igAudienceVisible(display,row))return false;
      const contacts=display.contacts||[],matches=contacts.filter(c=>c.id===row.authorId);
      const names=contacts.filter(c=>c.name===row.authorName);
      return matches.length===1&&names.length===1&&matches[0].name===row.authorName||
        !matches.length&&!names.length&&row.authorId===display.contactName&&row.authorName===display.contactName;
    });
  }
  // Keep permanent public posts separate from the story collection so
  // publishing posts does not displace a character's existing stories.
  const normalizeIgPosts=(value,max=40)=>normalizeIgStories(value,max);
  const visibleIgPosts=display=>visibleIgStories({...display,igStories:display?.igPosts});
  const igPostKey=row=>JSON.stringify([row.id,row.authorId,row.authorName,row.text,row.quote,row.time,row.visibility,row.audience||null]);
  function normalizeIgComments(value,max=80){
    const out=[];
    for(const row of arr(value,80)){
      if(!obj(row)||typeof row.id!=='string'||!/^player-ig-[a-f0-9-]{36}$/.test(row.id)||
        !storyId(row.postId)||!storyIdentity(row.owner)||typeof row.postKey!=='string'||row.postKey.length>1800||
        typeof row.text!=='string'||!row.text.trim()||row.text.length>1000||out.some(c=>c.id===row.id))continue;
      out.push({id:row.id,postId:row.postId,owner:row.owner,postKey:row.postKey,text:row.text.trim()});
      if(out.length>=max)break;
    }
    return out;
  }
  function visibleIgComments(display,post){
    if(!post||post.visibility!=='public'||!visibleIgPosts(display).some(row=>igPostKey(row)===igPostKey(post)))return [];
    return normalizeIgComments(display.igComments).filter(row=>row.postId===post.id&&row.owner===display.userName&&row.postKey===igPostKey(post));
  }
  function normalizeIgNpcComments(value,max=80){
    const out=[];
    for(const row of arr(value,80)){
      if(!obj(row)||!storyId(row.id)||row.id.startsWith('player-ig-')||!storyId(row.postId)||
        !storyIdentity(row.authorId)||!storyIdentity(row.authorName)||
        typeof row.quote!=='string'||!row.quote.trim()||row.quote.length>300||
        typeof row.text!=='string'||!row.text.trim()||row.text.length>600||out.some(c=>c.id===row.id))continue;
      const postKey=typeof row.postKey==='string'&&row.postKey.length<=1800?row.postKey:'';
      out.push({id:row.id,postId:row.postId,authorId:row.authorId,authorName:row.authorName,quote:row.quote,text:row.text.trim(),postKey});
      if(out.length>=max)break;
    }
    return out;
  }
  function knownIgCommenter(display,row){
    if(!display||row.authorName===display.userName||row.authorId===display.userName)return false;
    const contacts=display.contacts||[],ids=contacts.filter(c=>c.id===row.authorId),names=contacts.filter(c=>c.name===row.authorName);
    return ids.length===1&&names.length===1&&ids[0].name===row.authorName||
      !ids.length&&!names.length&&row.authorId===display.contactName&&row.authorName===display.contactName;
  }
  function visibleIgNpcComments(display,post){
    if(!post||post.visibility!=='public'||!visibleIgPosts(display).some(row=>igPostKey(row)===igPostKey(post)))return [];
    return normalizeIgNpcComments(display.igNpcComments).filter(row=>row.postId===post.id&&row.postKey===igPostKey(post)&&knownIgCommenter(display,row));
  }
  // Existing saves have no cross-author chronology; preserve their former
  // display order and append subsequent accepted events in actual turn order.
  function igCommentOrder(value,players,npcs){
    const known=[...normalizeIgComments(players),...normalizeIgNpcComments(npcs)].map(row=>row.id);
    const allowed=new Set(known),seen=new Set(),out=[];
    for(const id of [...arr(value,160),...known]){
      if(typeof id!=='string'||!allowed.has(id)||seen.has(id))continue;
      seen.add(id);out.push(id);
    }
    return out;
  }
  function orderedIgComments(display,post){
    const rows=[...visibleIgComments(display,post),...visibleIgNpcComments(display,post)];
    const byId=new Map(rows.map(row=>[row.id,row]));
    return igCommentOrder(display?.igCommentOrder,display?.igComments,display?.igNpcComments).map(id=>byId.get(id)).filter(Boolean);
  }
  function normalizeIncomingCalls(value,max=30){
    const out=[];
    for(const row of arr(value,30)){
      if(!obj(row)||!storyId(row.id)||row.id.length>64||!storyIdentity(row.authorId)||!storyIdentity(row.authorName)||!storyIdentity(row.owner)||
        typeof row.threadId!=='string'||(row.threadId!==''&&!storyIdentity(row.threadId))||
        typeof row.quote!=='string'||!row.quote.trim()||row.quote.length>300||out.some(r=>r.id===row.id))continue;
      out.push({id:row.id,authorId:row.authorId,authorName:row.authorName,owner:row.owner,threadId:row.threadId,time:txt(row.time,30),quote:row.quote});
      if(out.length>=max)break;
    }
    return out;
  }
  function incomingCaller(display,row){
    if(!display?.apps?.includes('phone')||!display.apps.includes('kakao')||display.interactions?.invalid||
      row.owner!==display.userName||!knownIgCommenter(display,row))return false;
    if(!row.threadId)return row.authorId===display.contactName&&row.authorName===display.contactName;
    const threads=(display.threads||[]).filter(t=>t.id===row.threadId);
    return threads.length===1&&threads[0].participants.length===1&&threads[0].participants[0]===row.authorId;
  }
  const visibleIncomingCalls=display=>normalizeIncomingCalls(display?.incomingCalls).filter(row=>incomingCaller(display,row));
  function normalizeMissedIncoming(value,max=30){
    const out=[];
    for(const row of arr(value,30)){
      if(!obj(row)||!storyId(row.id)||row.id.length>64||
        typeof row.quote!=='string'||!row.quote.trim()||row.quote.length>300||out.some(r=>r.id===row.id))continue;
      const fingerprint=typeof row.fingerprint==='string'&&row.fingerprint.length<=1800?row.fingerprint:'';
      const voicemail=typeof row.voicemail==='string'&&row.voicemail.trim()&&row.voicemail.length<=600?row.voicemail.trim():'';
      out.push({id:row.id,quote:row.quote,fingerprint,...(voicemail?{voicemail}:{})});
      if(out.length>=max)break;
    }
    return out;
  }
  const incomingKey=row=>JSON.stringify([row.id,row.authorId,row.authorName,row.owner,row.threadId,row.time,row.quote]);
  function visibleMissedIncoming(display){
    const calls=visibleIncomingCalls(display);
    return normalizeMissedIncoming(display?.missedIncoming).filter(row=>calls.some(call=>call.id===row.id&&incomingKey(call)===row.fingerprint));
  }
  // Requests are fictional proposals, not contacts. Preserve the author's
  // existing address book and never infer friendship from a role name.
  const friendThreadId=id=>'friend-chat-'+id;
  function normalizeFriendRequests(value,max=30){
    const out=[];
    for(const row of arr(value,30)){
      if(!obj(row)||!storyId(row.id)||row.id.length>48||!storyIdentity(row.name)||
        typeof row.quote!=='string'||!row.quote.trim()||row.quote.length>300||
        out.some(item=>item.id===row.id||item.name===row.name))continue;
      out.push({id:row.id,name:row.name,quote:row.quote,time:txt(row.time,30)});
      if(out.length>=max)break;
    }
    return out;
  }
  function friendAvailable(display,row){
    if(!display?.apps?.includes('kakao')||display.interactions?.invalid||!row||
      row.name===display.userName||row.name===display.contactName||row.id===display.contactName||row.id===display.userName)return false;
    if((display.contacts||[]).some(c=>c.id===row.id||c.name===row.name))return false;
    if((display.threads||[]).some(t=>t.id===friendThreadId(row.id)||t.id==='friend-request:'+row.id||t.id===row.id||t.name===row.name||(t.participants||[]).includes(row.id)||
      (t.messages||[]).some(m=>m.senderId===row.id||m.senderName===row.name)))return false;
    return !(display.chat||[]).some(m=>m.senderId===row.id||m.senderName===row.name);
  }
  const visibleFriendRequests=display=>normalizeFriendRequests(display?.friendRequests).filter(row=>friendAvailable(display,row));
  // IDs are compared as values, never used as object properties or HTML.
  function mergeRecords(base, updates, max, thread = false) {
    const result = arr(base, max).map(item => ({...item}));
    for (const item of arr(updates, max)) {
      const index = result.findIndex(old => old.id === item.id);
      if (index < 0) result.push(item);
      else result[index] = {...result[index], ...item,
        ...(thread ? {messages: [...(result[index].messages || []), ...(item.messages || [])].slice(-150)} : {})};
    }
    return result.slice(-max);
  }
  const defaultConfig = () => ({
    enabled: true, wallpaper: '', userName: '', contactName: '', twitterHandle: '',
    weather: { place: '', temp: '', desc: '', high: '', low: '' },
    locale: 'zh-TW', storyTime: '', storyDate: '', apps: [...allowedApps],
    contacts: [], threads: [], photos: [], notes: [], interactions:null,
    events: [], calls: [], chat: [], tweets: [],
    instagram: { callerName: '', avatar: '', video: '', selfVideo: '', messages: [] },
    spotify: { cover: '', playlistName: '', creator: '', tracks: [] }
  });
  function normalize(value) {
    if (!obj(value) || value.enabled === false) return null;
    const weather = obj(value.weather) ? value.weather : {};
    const ig = obj(value.instagram) ? value.instagram : {};
    const sp = obj(value.spotify) ? value.spotify : {};
    return {
      enabled: true,
      interactions: Interactions?.normalize(value.interactions,value) || null,
      locale: ['zh-TW', 'ko-KR', 'ja-JP', 'en-US'].includes(value.locale) ? value.locale : 'zh-TW',
      storyTime: txt(value.storyTime, 30), storyDate: txt(value.storyDate, 80),
      contacts: unique(arr(value.contacts, 30).filter(obj).map(item => ({
        id: id(item.id), name: txt(item.name, 80), avatar: media(item.avatar)
      }))),
      threads: unique(arr(value.threads, 30).filter(obj).map(item => ({
        id: id(item.id), name: txt(item.name, 80),
        participants: [...new Set(arr(item.participants, 30).map(id).filter(Boolean))],
        messages: messages(item.messages)
      }))),
      photos: unique(arr(value.photos, 80).filter(obj).map(item => ({
        id: id(item.id), src: media(item.src), title: txt(item.title, 120), caption: txt(item.caption, 1600)
      })).filter(item => item.src)),
      notes: unique(arr(value.notes, 80).filter(obj).map(item => ({
        id: id(item.id), title: txt(item.title, 120), text: txt(item.text, 6000)
      }))),
      wallpaper: media(value.wallpaper),
      userName: txt(value.userName, 80),
      contactName: txt(value.contactName, 80),
      twitterHandle: txt(value.twitterHandle, 80),
      weather: Object.fromEntries(['place', 'temp', 'desc', 'high', 'low'].map(k => [k, txt(weather[k], 60)])),
      events: arr(value.events, 8).filter(obj).map(item => ({ time: txt(item.time, 24), title: txt(item.title, 120) })),
      calls: arr(value.calls, 25).filter(obj).map(group => ({
        group: txt(group.group, 64),
        items: arr(group.items, 30).filter(obj).map(item => ({
          name: txt(item.name || value.contactName, 80), type: txt(item.type, 30),
          time: txt(item.time, 32), count: txt(item.count, 10)
        }))
      })),
      chat: messages(value.chat),
      // Old string/count-only tweets remain valid. A reply is a separate tweet
      // referencing its parent ID, so story updates stay append-only.
      tweets: arr(value.tweets, 80).map((entry, index) => {
        const item = typeof entry === 'string' ? {text:entry} : obj(entry) ? entry : null;
        if (!item) return null;
        return {
          id:id(item.id) || 'legacy-' + (index + 1),
          authorId:id(item.authorId), authorName:txt(item.authorName, 80),
          authorHandle:txt(item.authorHandle, 80), avatar:media(item.avatar),
          replyTo:id(item.replyTo), eventId:id(item.eventId),
          sourceKind:['witness','media','hearsay','unknown'].includes(item.sourceKind) ? item.sourceKind : '',
          from:['me','我','나'].includes(item.from) ? 'me' : 'them',
          text:txt(item.text, 2000), date:txt(item.date, 40),
          likes:txt(item.likes, 20), replies:txt(item.replies, 20),
          reposts:txt(item.reposts, 20)
        };
      }).filter(item => item && item.text.trim()),
      ...(Array.isArray(value.igStories)?{igStories:normalizeIgStories(value.igStories)}:{}),
      ...(Array.isArray(value.igPosts)?{igPosts:normalizeIgPosts(value.igPosts)}:{}),
      ...(Array.isArray(value.igComments)?{igComments:normalizeIgComments(value.igComments)}:{}),
      ...(Array.isArray(value.igNpcComments)?{igNpcComments:normalizeIgNpcComments(value.igNpcComments)}:{}),
      ...(Array.isArray(value.igCommentOrder)?{igCommentOrder:igCommentOrder(value.igCommentOrder,value.igComments,value.igNpcComments)}:{}),
      ...(Array.isArray(value.friendRequests)?{friendRequests:normalizeFriendRequests(value.friendRequests)}:{}),
      ...(Array.isArray(value.incomingCalls)?{incomingCalls:normalizeIncomingCalls(value.incomingCalls)}:{}),
      ...(Array.isArray(value.missedIncoming)?{missedIncoming:normalizeMissedIncoming(value.missedIncoming)}:{}),
      instagram: {
        callerName: txt(ig.callerName || value.contactName, 80), avatar: media(ig.avatar),
        video: media(ig.video), selfVideo: media(ig.selfVideo),
        messages: arr(ig.messages, 80).filter(obj).map(item => ({
          from: ['me', '我', '나'].includes(item.from) ? 'me' : 'them',
          text: txt(item.text, 1000),
          delay: Math.max(0, Math.min(600, Number(item.delay) || 0))
        }))
      },
      spotify: {
        cover: media(sp.cover), playlistName: txt(sp.playlistName, 120),
        creator: txt(sp.creator || value.userName, 80),
        tracks: arr(sp.tracks || sp.songs, 80).filter(obj).map(item => ({
          title: txt(item.title, 120), artist: txt(item.artist, 100),
          audio: media(item.audio), cover: media(item.cover || sp.cover),
          duration: Math.max(1, Math.min(36000, Number(item.duration) || 180))
        }))
      },
      // Earlier studio exports wrote apps:[] even when no selection was made.
      apps: Array.isArray(value.apps) && value.apps.some(item => allowedApps.includes(item))
        ? [...new Set(arr(value.apps, 12).map(item => txt(item, 30)).filter(item => allowedApps.includes(item)))] : [...allowedApps]
    };
  }
  return Object.freeze({ normalize, defaultConfig, media, allowedApps, mergeRecords, normalizeIgStories, visibleIgStories, normalizeIgPosts, visibleIgPosts, igPostKey, normalizeIgComments, visibleIgComments, normalizeIgNpcComments, knownIgCommenter, visibleIgNpcComments, igCommentOrder, orderedIgComments, normalizeFriendRequests, visibleFriendRequests, friendAvailable, friendThreadId, normalizeIncomingCalls, incomingCaller, visibleIncomingCalls, normalizeMissedIncoming, visibleMissedIncoming });
});

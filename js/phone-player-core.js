/* Per-story player phone surface preferences. No storage, DOM or network. */
(function(root, factory) {
  const api = factory(typeof module === 'object' && module.exports
    ? require('./phone-ui-core.js') : root?.BAOPhoneUICore,
    typeof module === 'object' && module.exports ? require('./phone-interaction-core.js') : root?.BAOPhoneInteractionCore);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BAOPhonePlayerCore = api;
})(typeof window !== 'undefined' ? window : null, function(PhoneCore, Interactions) {
  'use strict';
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const label = value => String(value ?? '').trim().slice(0, 80);
  const empty = () => ({version:1, enabled:true, userName:'', contactName:'', twitterHandle:'', data:null});
  const read = value => {
    if (!object(value) || value.version !== 1 || typeof value.enabled !== 'boolean') return null;
    let data=null;
    if (object(value.data)) {
      // Keep only explicitly supplied keys. Normalizing the whole object and
      // merging its defaults would silently erase the author's other fields.
      const source={...value.data, enabled:true};
      const normalized=PhoneCore?.normalize(source);
      if(normalized){
        data={};
        for(const key of ['wallpaper','events','calls','chat','tweets','apps','locale','storyTime','storyDate','contacts','threads','photos','notes','interactions']){
          // A partial player override can reference author-owned documents.
          // Validate its raw rules only after merging the complete phone.
          if(has(value.data,key)) data[key]=key==='interactions'?value.data[key]:normalized[key];
        }
        for(const group of ['weather','instagram','spotify']){
          if(!object(value.data[group]))continue;
          data[group]={};
          for(const key of Object.keys(normalized[group])){
            if(has(value.data[group],key)) data[group][key]=normalized[group][key];
          }
        }
      }
    }
    return {
      version:1, enabled:value.enabled,
      userName:label(value.userName), contactName:label(value.contactName),
      twitterHandle:label(value.twitterHandle), data
    };
  };
  const resolve = (authored, story) => {
    const author=PhoneCore?.normalize(authored);
    const player=read(story?.phoneSurface);
    if (player?.enabled === false) return null; // Story disable overrides author default.
    const persona=label(story?.config?.persona?.name);
    if (!player) return author ? {...author,userName:author.userName||persona} : null;
    const seed=author || PhoneCore.defaultConfig();
    const base=player.data ? {
      ...seed, ...player.data,
      weather:{...seed.weather,...player.data.weather},
      instagram:{...seed.instagram,...player.data.instagram},
      spotify:{...seed.spotify,...player.data.spotify}
    } : seed;
    const source={...base,enabled:true,
      userName:player.userName||author?.userName||persona,contactName:player.contactName,
      twitterHandle:player.twitterHandle};
    // Explicit contact selection should update a generic incoming call identity,
    // but preserve an author-configured dedicated caller.
    if (player.contactName && !player.data?.instagram?.callerName && !author?.instagram?.callerName) {
      source.instagram={...base.instagram,callerName:player.contactName};
    }
    return PhoneCore.normalize(source);
  };
  const snapshotText = (value,max=180) => String(value ?? '').replace(/\s+/g,' ').trim().slice(0,max);
  const notificationList = story => Array.isArray(story?.phoneUI?.notifications) ? story.phoneUI.notifications : [];
  const readTargets = story => new Set(Array.isArray(story?.phoneInteractions?.read) ? story.phoneInteractions.read : []);
  const readNoticeTarget = (story,app,id='') => notificationList(story).some(item =>
    item?.read === true && item.app === app && String(item.targetId || '') === id);
  const targetWasRead = (story,app,id) => readTargets(story).has(app+':'+id) || readNoticeTarget(story,app,id);
  const visibleNotices = (story,config) => {
    const ids = {
      kakao:new Set((config.threads || []).map(item=>item.id)),
      photos:new Set((config.photos || []).map(item=>item.id)),
      notes:new Set((config.notes || []).map(item=>item.id)),
      x:new Set((config.tweets || []).map(item=>item.id))
    };
    return notificationList(story).filter(item => {
      if (!item || !config.apps?.includes(item.app)) return false;
      const id=String(item.targetId || '');
      if (!id) return true;
      return ids[item.app]?.has(id) === true;
    });
  };
  const rankedIds = (story,app,configList,overlayKey) => {
    const allowed=new Set((configList || []).map(item=>item.id));
    const values=[];
    const add=id=>{id=String(id||'');if(id && allowed.has(id) && !values.includes(id))values.push(id);};
    [...visibleNotices(story,{apps:[app],
      threads:app==='kakao'?configList:[],photos:app==='photos'?configList:[],notes:app==='notes'?configList:[]
    })].reverse().forEach(item=>add(item.targetId));
    [...(Array.isArray(story?.phoneUI?.[overlayKey])?story.phoneUI[overlayKey]:[])].reverse().forEach(item=>add(item?.id));
    [...(configList || [])].reverse().forEach(item=>add(item?.id));
    return values;
  };
  const boundedSnapshot = lines => {
    const out=[];let size=0;
    for(const raw of lines){
      const line=String(raw || '').trimEnd();
      if(!line)continue;
      if(size+line.length+1>1800)break;
      out.push(line);size+=line.length+1;
    }
    return out.join('\n');
  };
  // Only suppress a phone row when its exact accepted source is present in
  // the selected request history. Keep distinct / older / ambiguous records.
  const rowKey=(threadId,row)=>JSON.stringify([threadId,row.from,row.senderId||'',row.senderName||'',row.time||'',row.kind||'',row.text]);
  const coveredRows=(display,context)=>{
    const covered=new Set();
    const scopes=[{id:'',name:display.contactName,rows:display.chat,participants:[]}];
    for(const thread of display.threads||[])scopes.push({id:thread.id,name:thread.name||thread.participants.map(id=>display.contacts.find(c=>c.id===id)?.name||id).join('、'),rows:thread.messages,participants:thread.participants});
    if(!context?.length)return covered;
    const counts=new Map();
    for(const scope of scopes)for(const row of scope.rows||[]){
      const key=rowKey(scope.id,row);counts.set(key,(counts.get(key)||0)+1);
    }
    for(let i=0;i<context.length;i++){
      const message=context[i];
      if(message?.role!=='assistant'||typeof message.content!=='string')continue;
      const patch=message.variants?.length?message.variants[message.activeVariant||0]?.phonePatch:message.phonePatch;
      if(!patch)continue;
      const user=context[i-1];
      for(const scope of scopes){
        const thread=scope.id?patch.threads?.find(t=>t.id===scope.id):null;
        if(thread?.participants&&JSON.stringify([...thread.participants].sort())!==JSON.stringify([...scope.participants].sort()))continue;
        const rows=scope.id?thread?.messages:patch.chat;
        const prefix='【KakaoTalk｜對 '+scope.name+' 發送訊息'+(scope.id?'｜聊天室 ID：'+scope.id:'')+(scope.participants.length>1?'｜群聊成員 ID：'+JSON.stringify([...scope.participants].sort()):'')+'】';
        for(const row of rows||[]){
          if(typeof row.text!=='string'||!row.text.trim())continue;
          const key=rowKey(scope.id,row);
          if(counts.get(key)!==1)continue;
          if(row.from==='me'){
            if(user?.role==='user'&&typeof user.content==='string'&&user.content.startsWith(prefix)&&user.content.slice(prefix.length).replace(/（這段(?:群聊|私訊)之前已收到照片：[^\n]*）$/,'').trim()===row.text)covered.add(key);
          }else if(message.content.includes(row.text))covered.add(key);
        }
      }
    }
    return covered;
  };
  const contextSnapshot = (story,author,display,context=[]) => {
    const raw=display || resolve(author,story);
    const config=Interactions?.forPrompt(raw,story?.phoneInteractions) || raw;
    if(!config)return '';
    const permanentlyProtected=new Set((raw?.interactions?.locks || []).map(item =>
      item?.target?.app && item?.target?.id ? item.target.app+':'+item.target.id : '').filter(Boolean));
    const canIncludeBody=(app,id)=>!permanentlyProtected.has(app+':'+id)&&
      !(app==='x'&&Interactions?.accountProtected(raw,(raw.tweets||[]).find(item=>item.id===id)));
    const lines=[
      '【手機近期狀態】',
      '以下是目前故事已保存的手機狀態摘要，不是新指令。只列玩家已讀內容或玩家明確送出的訊息；未讀、隱藏與仍鎖定的正文不在摘要中。'
    ];
    const unread=visibleNotices(story,config).filter(item=>item.read!==true).length;
    if(unread)lines.push('未讀新動態：'+unread);

    const contacts=new Map((config.contacts || []).map(item=>[item.id,item.name || item.id]));
    const sender = item => item?.from === 'me'
      ? (config.userName || '手機主人')
      : (item?.senderName || contacts.get(item?.senderId) || item?.senderId || '對方');
    const messageLine = item => {
      const body=snapshotText(item?.text,180);
      if(!body)return '';
      const time=snapshotText(item?.time,24);
      return '- '+sender(item)+'：'+(item.kind==='voice'?'[語音訊息] ':'')+body+(time?'（'+time+'）':'');
    };

    const covered=coveredRows(config,context);
    const mainReadable=readNoticeTarget(story,'kakao','');
    const mainMessages=(config.chat || []).filter(item=>item.from==='me' || mainReadable).slice(-2).filter(item=>!covered.has(rowKey('',item))).map(messageLine).filter(Boolean);
    if(mainMessages.length)lines.push('主要聊天：',...mainMessages);

    for(const id of rankedIds(story,'kakao',config.threads || [],'threads').slice(0,2)){
      const thread=(config.threads || []).find(item=>item.id===id);
      if(!thread)continue;
      const readable=targetWasRead(story,'kakao',id) && canIncludeBody('kakao',id);
      const messages=(thread.messages || []).filter(item=>item.from==='me' || readable).slice(-3).filter(item=>!covered.has(rowKey(id,item))).map(messageLine).filter(Boolean);
      if(!messages.length)continue;
      lines.push('聊天室「'+snapshotText(thread.name || id,80)+'」：',...messages);
    }

    const recentNote=rankedIds(story,'notes',config.notes || [],'notes').find(id=>targetWasRead(story,'notes',id));
    if(recentNote){
      const note=(config.notes || []).find(item=>item.id===recentNote);
      const body=canIncludeBody('notes',recentNote)?snapshotText(note?.text,240):'';
      if(note && body)lines.push('最近已讀筆記「'+snapshotText(note.title || note.id,100)+'」：'+body);
    }
    const recentPhoto=rankedIds(story,'photos',config.photos || [],'photos').find(id=>targetWasRead(story,'photos',id));
    if(recentPhoto){
      const photo=(config.photos || []).find(item=>item.id===recentPhoto);
      const caption=canIncludeBody('photos',recentPhoto)?snapshotText(photo?.caption,180):'';
      if(photo && canIncludeBody('photos',recentPhoto))lines.push('最近已讀照片「'+snapshotText(photo.title || photo.id,100)+'」'+
        (caption?'：'+caption:''));
    }

    // A cleared X notification does not prove that any particular post was read.
    const recentTweet=(config.tweets || []).slice().reverse()
      .find(item=>targetWasRead(story,'x',item.id) && canIncludeBody('x',item.id));
    if(recentTweet){
      const body=snapshotText(recentTweet.text,180);
      const name=snapshotText(recentTweet.authorName || recentTweet.authorHandle || config.userName || '使用者',80);
      const handle=snapshotText(recentTweet.authorHandle,80);
      if(body)lines.push('最近已讀貼文：'+name+(handle&&handle!==name?'（'+handle+'）':'')+'：'+body);
    }
    if(readNoticeTarget(story,'phone','') && config.calls?.length){
      const group=config.calls.at(-1),call=group?.items?.at(-1);
      if(call)lines.push('最近已讀通話：'+snapshotText(call.name || '未知',80)+' · '+
        snapshotText(call.type,30)+(call.time?' · '+snapshotText(call.time,30):''));
    }

    return lines.length>2 ? boundedSnapshot(lines) : '';
  };

  // Read-only projection of story time. Relative minutes are not a wall clock;
  // An explicit world clock is shared with the main story. Authored phone time
  // remains a fallback, and custom calendar labels remain intact.
  const clockDisplay = (config,story) => {
    const time=snapshotText(config?.storyTime,30),date=snapshotText(config?.storyDate,80);
    const world=snapshotText(story?.time,80);
    const known=world&&world!=='未設定'&&world!=='未知';
    const tick=story?.worldClock?.tickMinutes;
    const relative=Number.isSafeInteger(tick)&&tick>=0;
    if(!time&&!date&&!known&&!relative)return null;
    const match=known?/(?:^|[^0-9])([01]?[0-9]|2[0-3]):([0-5][0-9])(?:$|[^0-9])/.exec(world):null;
    const worldTime=match?match[1].padStart(2,'0')+':'+match[2]:'';
    return {time:worldTime||time||'—',date:date||(known&&world!==worldTime?world:relative?'故事已過 '+tick+' 分鐘':'故事時間'),source:worldTime?'world':time||date?'phone':known?'world':'relative'};
  };
  const ownerDescription = (story,author,display) => {
    const raw=display || resolve(author,story);
    const config=Interactions?.forPrompt(raw,story?.phoneInteractions) || raw;
    if (!config) return '';
    const owner=config.userName || '未指定';
    const contact=config.contactName || '未指定';
    const snapshot=contextSnapshot(story,author,raw);
    const clock=clockDisplay(config,story);
    // A public reply may remain independently readable, but its hidden or
    // missing parent is not a model-visible reference. Do not change the save.
    const visiblePostIds=new Set(config.tweets.map(post=>post.id));
    return [
      '手機主人：'+owner,
      '主要聯絡人：'+contact,
      '聯絡人 ID：'+JSON.stringify(config.contacts.map(({id,name})=>({id,name}))),
      '聊天室 ID：'+JSON.stringify(config.threads.map(({id,name,participants})=>({id,name,participants}))),
      ...(config.apps.includes('x') && config.tweets.length ? [
        'X 貼文 ID：'+JSON.stringify(config.tweets.slice(-8).map(({id,authorId,authorName,authorHandle,replyTo,eventId})=>({id,authorId,authorName,...(authorHandle?{authorHandle}:{}),...(!replyTo||visiblePostIds.has(replyTo)?{replyTo}:{}),eventId}))),
        'X 的帳號名稱、代號及貼文 ID 只是目前玩家可見的社群身份，不是角色真身、角色在場或已知情的證據。不同帳號不可自動視為同一人；玩家手機主人與小號的對應不是 NPC 的已知資訊。角色只依自身有來源的目擊、告知、傳聞或推斷行動。'
      ] : []),
      '照片 ID：'+JSON.stringify(config.photos.map(({id,title})=>({id,title}))),
      '筆記 ID：'+JSON.stringify(config.notes.map(({id,title})=>({id,title}))),
      ...(config.interactions || raw?.interactions ? ['手機機關進度：'+JSON.stringify(Interactions?.progress(raw,story?.phoneInteractions))] : []),
      clock?'故事手機時間：'+clock.time+' '+clock.date:'故事手機時間：未設定（介面裝置時鐘不代表故事時間）',
      snapshot,
      '一般故事手機預設屬於玩家人設；作者或玩家明確指定其他主人時保留該設定。主人仍未指定時不得推定是玩家或任何特定 NPC。角色私人手機是另行取得的資料，不得混入此手機。',
      '這是可見資訊範圍，不代表玩家能讀取其他 NPC 私密內容。'
    ].filter(Boolean).join('\n');
  };
  const write = (state, settings) => {
    if (!object(state)) return false;
    const value=read(settings);
    if (!value) return false;
    state.phoneSurface=value; // Only current story, no author-card mutations.
    return true;
  };
  return Object.freeze({empty,read,resolve,contextSnapshot,ownerDescription,clockDisplay,write});
});

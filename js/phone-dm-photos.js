/* KakaoTalk and X photo exchange. The story reply owns the offer;
   only a committed local image reference means the photo was delivered. */
(() => {
  'use strict';
  const assets = window.BAOImageAssets;
  const generation = window.BAOImageGeneration;
  // Unsent previews remain in memory, keyed by their story and destination.
  // Reuse the existing attachment limits; never evict a player's draft silently.
  const pendingPhotos=new WeakMap();
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
  function exchanges(target) {
    if(target.group)return window.BAOPhoneStoryCore.groupPhotoExchanges(Chat.messages,target);
    const rows = [];
    let addressed = false, ordinary = false, sent = null;
    for (const message of Chat.messages) {
      if (message.role === 'user') {
        addressed = typeof message.content === 'string' && message.content.startsWith(target.prefix);
        ordinary = !/^【(?:KakaoTalk|Instagram|X｜)/.test(String(message.content||'').trim());
        sent = addressed && message.storyImage ? {message,image:message.storyImage} : null;
        if (sent) rows.push(sent);
      } else if (message.role === 'assistant' && (addressed || ordinary)) {
        const selected = message.variants?.[message.activeVariant || 0];
        const patch = selected ? selected.phonePatch : message.phonePatch;
        const messages = target.threadId ? patch?.threads?.find(t=>t.id===target.threadId)?.messages : patch?.chat;
        const reply = messages?.findLast(m=>m.from!=='me');
        const anchor = reply && {messageId:message.id,text:reply.text};
        if(sent)sent.anchor=anchor;
        const offer = patch?.photoOffer;
        const autonomous = ordinary && offer?.senderId === target.senderId && !!reply &&
          (!reply.senderId || reply.senderId === target.senderId);
        if (offer?.threadId === target.threadId && typeof offer.description === 'string' &&
          (addressed || autonomous) && (!offer.senderId || offer.senderId === target.senderId)) {
          rows.push({message,offer,anchor,signature:offer.kind+'|'+offer.description});
        }
        addressed = false; ordinary = false; sent = null;
      }
    }
    return rows;
  }
  // A render-local index, never a persisted message ID. Group sender and
  // original reply text participate in matching; duplicate candidates keep
  // the existing full-history presentation instead of hiding uncertain rows.
  function planHistory(target,messages){
    if(!target||!Array.isArray(messages)||!Array.isArray(Chat.messages))return null;
    try{
      const history=exchanges(target).slice(-50);
      const anchors=new Map(),used=new Set();
      let cursor=messages.length-1,canPage=true;
      const keyOf=anchor=>JSON.stringify([anchor.messageId,anchor.senderId||'',anchor.text]);
      for(const row of history.slice().reverse()){
        if(!row.anchor){canPage=false;continue;}
        const key=keyOf(row.anchor);
        if(anchors.has(key))continue;
        const candidates=[];
        for(let i=0;i<messages.length;i++){
          const item=messages[i];
          if(item.from!=='me'&&item.text===row.anchor.text&&(!target.group||item.senderId===row.anchor.senderId))candidates.push(i);
        }
        const index=candidates.findLast(i=>i<=cursor);
        if(index===undefined){canPage=false;continue;}
        if(candidates.length!==1||used.has(index))canPage=false;
        anchors.set(key,index);used.add(index);cursor=index-1;
      }
      const entries=history.map(row=>({row,index:row.anchor?anchors.get(keyOf(row.anchor)):undefined}));
      if(entries.some(entry=>entry.index===undefined))canPage=false;
      return {entries,canPage};
    }catch(_){return null;}
  }
  function mount({form,thread,target,active,refresh,historyPlan,onHistoryChange,composerIcon}) {
    const scope = assets.scope();
    const owner=GameState.current;
    let pending=owner&&pendingPhotos.get(owner);
    if(!pending){pending=new Map();if(owner)pendingPhotos.set(owner,pending);}
    const draftKey=JSON.stringify([scope.storyId,scope.chapterId,target.key,target.prefix||'']);
    const previous=pending.get(draftKey);
    const controls = node('div');
    controls.className='bp-dm-photo-controls';
    if(composerIcon&&!target.x)form.before(controls);else form.after(controls);
    const file=node('input'),pick=node('button','附照片'),preview=node('img'),status=node('small');
    file.type='file';file.accept='image/jpeg,image/png,image/webp';file.hidden=true;
    pick.type='button';preview.alt=target.x?'待公開發布的 X 照片':target.group?'待傳送群聊照片':'待傳送私訊照片';preview.hidden=true;
    status.setAttribute('role','status');
    const remove=node('button','移除照片');remove.type='button';remove.hidden=true;
    const confirmRoute=node('label'), confirmed=node('input');
    confirmed.type='checkbox';confirmRoute.append(confirmed,document.createTextNode('我已確認此模型與端點支援 Vision'));
    let routeKey=previous?.route||BAOStoryImagesCore.routeKey(App.config.api);
    confirmRoute.hidden=true;
    controls.append(file,pick,preview,remove,confirmRoute,status);
    if(composerIcon){
      pick.className=target.x?'bp-x-attach':'bp-conversation-icon';pick.setAttribute('aria-label','附照片');pick.replaceChildren(composerIcon);
      if(target.x)form.insertBefore(pick,form.querySelector('button[type=submit]'));
      else form.prepend(pick);
    }
    const caption=form.elements.namedItem('text');
    let draft=previous?.image||null,busy=false,dead=false,ticket=0;
    const cleanups=[];
    const current=()=>!dead && active() && form.isConnected &&
      GameState.current===owner &&
      assets.scope().storyId===scope.storyId && assets.scope().chapterId===scope.chapterId;
    function showDraft(){
      preview.hidden=remove.hidden=!draft;caption.required=!draft;
      if(!draft){preview.removeAttribute('src');return;}
      preview.src=draft.data;
      confirmRoute.hidden=BAOStoryImagesCore.capability(App.config.api)!=='unknown';
      status.textContent='傳送後，照片隨故事保存並交給目前的 Vision 模型。可能產生費用。'+(target.x?'範圍：故事內公開 X '+(target.replyTo?'留言':'貼文')+'，不會發到現實社群。':target.group?'收件群組：'+target.name+'（'+target.audience+'）':'收件人：'+target.name);
    }
    function reset(){
      ++ticket;busy=false;draft=null;preview.removeAttribute('src');preview.hidden=remove.hidden=true;
      pending.delete(draftKey);
      file.value='';confirmed.checked=false;confirmRoute.hidden=true;caption.required=true;status.textContent='';
    }
    pick.onclick=()=>{if(!App.__requestPending)file.click();};
    remove.onclick=()=>{if(!App.__requestPending)reset();};
    confirmed.checked=previous?.confirmed===true;
    confirmed.onchange=()=>{const record=pending.get(draftKey);if(record?.image===draft)record.confirmed=confirmed.checked;};
    showDraft();
    file.onchange=async()=>{
      const selected=file.files[0];if(!selected||App.__requestPending)return;
      file.value='';
      const selectedRoute=BAOStoryImagesCore.routeKey(App.config.api);
      const attempt=++ticket;busy=true;status.textContent='正在處理照片…';
      try{
        const image=await BAOStoryImages.encode(selected);
        const space=await navigator.storage?.estimate?.();
        if(space?.quota && space.quota-space.usage < image.data.length*12+1024*1024)
          throw new Error('本機空間不足，請先備份並清理空間。');
        if(!current() || attempt!==ticket)return;
        if(selectedRoute!==BAOStoryImagesCore.routeKey(App.config.api))throw new Error('圖片服務已改變，請重新選圖並確認。');
        const others=[...pending].filter(([key])=>key!==draftKey).map(([,record])=>record.image.data.length);
        if(others.length>=BAOStoryImagesCore.MAX_COUNT||others.reduce((sum,n)=>sum+n,0)+image.data.length>BAOStoryImagesCore.MAX_TOTAL)
          throw new Error('待送照片已達本機上限，請先傳送或移除其他對話的照片。');
        draft=Object.freeze(image);routeKey=selectedRoute;confirmed.checked=false;
        pending.set(draftKey,{image:draft,route:routeKey,confirmed:false});showDraft();
      }catch(error){if(current() && attempt===ticket)status.textContent=error.message;}
      finally{if(attempt===ticket)busy=false;}
    };
    let receipts=[];
    const delivery = target.x?Promise.resolve([]):assets.list(scope.storyId).then(all=>assets.visible(all,scope).filter(r=>r.dmKey===target.key));
    let saved=null;
    const mounted=new Map(),collected=new Set();
    function release(entry,record){
      record.cleanup?.();record.node.remove();mounted.delete(entry);
    }
    function place(row,bubble,anchor){
      if(!anchor){if(!bubble.isConnected)thread.append(bubble);return;}
      if(row.image){if(bubble.nextSibling!==anchor)anchor.before(bubble);}
      else if(bubble.previousSibling!==anchor)anchor.after(bubble);
    }
    function paintVisible(){
      if(target.x||!saved||!current()||!historyPlan)return;
      const anchors=new Map([...thread.querySelectorAll(':scope > [data-phone-message-index]')].map(node=>[Number(node.dataset.phoneMessageIndex),node]));
      for(const [entry,record] of mounted){
        if(entry.index!==undefined&&!anchors.has(entry.index))release(entry,record);
      }
      for(const entry of historyPlan.entries){
        const {row,index}=entry;
        const anchor=anchors.get(index);
        if(index!==undefined&&!anchor)continue;
        const prior=mounted.get(entry);
        if(prior)continue; // retained anchors never move during window reconciliation
        const bubble=node('div');bubble.className='bp-chat-row'+(row.image?' bp-mine':'');
        if(index!==undefined)bubble.dataset.phonePhotoIndex=String(index);
        let cleanup=null;
        if(row.image){
          const img=node('img');img.alt='你傳給'+target.name+'的照片';img.loading='lazy';
          const validImage=BAOStoryImagesCore.validate(row.image);
          img.src=validImage.data;img.width=validImage.width;img.height=validImage.height;bubble.append(img);
          cleanup=()=>img.removeAttribute('src');
        }else{
          const senderId=target.group?row.senderId:target.senderId;
          const senderName=target.group?(target.memberNames?.[senderId] || senderId):target.name;
          const record=saved.find(r=>r.messageId===row.message.id && r.dmOffer===row.signature);
          if(record){
            const thumb=generation.thumbnail(record);cleanup=thumb.cleanup;
            bubble.append(node('small',senderName+' 已傳送照片'),thumb.img,node('span',record.title));
            if(!record.inPhone&&!collected.has(record.id)){
              const collect=node('button','收藏至 Phone 相簿');collect.type='button';
              collect.onclick=async()=>{
                if(!current())return;
                collect.disabled=true;
                try{
                  await assets.collect(record.id);collected.add(record.id);collect.remove();
                }catch(error){status.textContent=error.message;collect.disabled=false;}
              };
              bubble.append(collect);
            }
          }else{
            const action=node('button','查看照片提議');action.type='button';
            action.onclick=()=>{
              const valid=()=>current() && exchanges(target).some(r=>r.message.id===row.message.id && r.signature===row.signature);
              if(!valid())return;
              const view=BAOStoryImagePrompts.dialog(senderName+' 想傳一張照片',target.group?'確認費用後才生成，成功後直接顯示在 '+target.name+'（'+target.audience+'）。':'確認費用後才生成，成功後直接顯示在這段私訊。');
              view.overlay.style.zIndex='2147482100';
              generation.attach(view,{scene:{id:row.message.id,context:row.offer.description},card:App.activeCharacter,
                output:()=>({image_prompt:row.offer.description}),profile:{value:BAOStoryImagePrompts.profileOf(App.activeCharacter)},
                dm:{...target,senderId,name:senderName,offer:row.offer,signature:row.signature,valid,delivered:refresh}});
              view.panel.append(view.status,view.close);
            };
            bubble.append(node('small',senderName+' 提議分享照片'),node('span',row.offer.description),action);
          }
        }
        bubble.classList.add('bp-dm-photo');
        place(row,bubble,anchor);
        mounted.set(entry,{node:bubble,cleanup});
      }
    }
    const refreshHistory=()=>{try{paintVisible();}catch(_){if(current())status.textContent='無法讀取私訊照片。';}};
    async function paint(){
      if(target.x)return;
      saved=await delivery;if(!current())return;
      if(!historyPlan){status.textContent='無法確認私訊照片位置。';return;}
      // Receipts describe the full verified exchange history, even when
      // earlier thumbnails have not been mounted.
      receipts=historyPlan.entries.flatMap(({row})=>{
        const record=!row.image&&saved.find(r=>r.messageId===row.message.id&&r.dmOffer===row.signature);
        return record?[record.title]:[];
      });
      const bottom=thread.scrollHeight-thread.clientHeight-thread.scrollTop<=24;
      const bounds=thread.getBoundingClientRect();
      const anchor=[...thread.querySelectorAll(':scope > [data-phone-message-index]')].find(n=>n.getBoundingClientRect().bottom>bounds.top);
      const top=anchor?.getBoundingClientRect().top;
      paintVisible();
      onHistoryChange?.();
      if(bottom)thread.scrollTop=thread.scrollHeight;
      else if(anchor&&Number.isFinite(top))thread.scrollTop+=anchor.getBoundingClientRect().top-top;
    }
    const ready=paint().catch(()=>{if(current())status.textContent='無法讀取私訊照片。';});
    return {ready, current, refreshHistory, group:target.group===true,x:target.x===true,replyTo:target.replyTo||'',key:target.key,prefix:target.prefix,get image(){return draft;}, get busy(){return busy;},
      get imageRoute(){return draft?routeKey:'';},
      delivered(image){
        if(pending.get(draftKey)?.image===image)pending.delete(draftKey);
        if(draft===image&&current())reset();
      },
      get confirmedRoute(){return !confirmRoute.hidden && confirmed.checked?routeKey:'';},
      get receipt(){return receipts.length?'（這段'+(target.group?'群聊':'私訊')+'之前已收到照片：'+receipts.slice(-3).join('、')+'）':'';},
      error:text=>{status.textContent=text;},cleanup(){dead=true;for(const [entry,record] of mounted)release(entry,record);cleanups.forEach(fn=>fn());}};
  }
  function mountXPosts({cards,rows,active,refresh}) {
    const scope=assets.scope(),cleanups=[];let dead=false;
    const current=()=>!dead && assets.scope().storyId===scope.storyId && assets.scope().chapterId===scope.chapterId;
    const paint=async()=>{
      const saved=assets.visible(await assets.list(scope.storyId),scope);
      if(!current())return;
      for(const row of rows()){
        const card=cards.get(row.postId);
        if(!card?.isConnected)continue;
        const box=node('div');box.className='bp-x-photo';
        if(row.image){
          try{const img=node('img');img.src=BAOStoryImagesCore.validate(row.image).data;img.alt='你公開發布的 X 照片';img.loading='lazy';box.append(img);}catch(_){continue;}
        }else{
          const record=saved.find(r=>r.dmKey===row.key && r.messageId===row.message.id && r.dmOffer===row.signature);
          if(record){
            const thumb=generation.thumbnail(record);cleanups.push(thumb.cleanup);
            box.append(node('small','已公開發布照片'),thumb.img,node('span',record.title));
            if(!record.inPhone){
              const collect=node('button','收藏至 Phone 相簿');collect.type='button';
              collect.onclick=async()=>{if(!current() || !active(row))return;collect.disabled=true;try{await assets.collect(record.id);collect.remove();}catch(error){collect.disabled=false;collect.textContent=error.message;}};
              box.append(collect);
            }
          }else{
            const action=node('button','查看公開照片提議');action.type='button';
            action.onclick=()=>{
              const valid=()=>current() && card.isConnected && active(row);
              if(!valid())return;
              const senderName=row.senderName || row.senderId;
              const view=BAOStoryImagePrompts.dialog(senderName+' 想在 X 分享照片','僅限故事內公開貼文或留言。確認費用後生成，預覽後必須再確認發布。');
              view.overlay.style.zIndex='2147482100';
              generation.attach(view,{scene:{id:row.message.id,context:row.offer.description},card:App.activeCharacter,
                output:()=>({image_prompt:row.offer.description}),profile:{value:BAOStoryImagePrompts.profileOf(App.activeCharacter)},
                dm:{x:true,key:row.key,senderId:row.senderId,name:senderName,offer:row.offer,signature:row.signature,valid,delivered:refresh}});
              view.panel.append(view.status,view.close);
            };
            box.append(node('small','尚未公開的照片提議'),node('span',row.offer.description),action);
          }
        }
        card.append(box);
      }
    };
    void paint().catch(()=>{if(current())for(const card of cards.values())if(card.isConnected)card.append(node('small','無法讀取本機公開照片。'));});
    return ()=>{dead=true;cleanups.forEach(fn=>fn());};
  }
  // Conservative, read-only check; if history is unavailable keep all anchors mounted.
  function hasExchanges(target){try{return !target||!Array.isArray(Chat.messages)||exchanges(target).length>0;}catch(_){return true;}}
  window.BAOPhoneDMPhotos=Object.freeze({mount,mountXPosts,hasExchanges,planHistory});
})();

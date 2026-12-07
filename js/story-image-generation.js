/* Player-driven image generation and local visual collection; never updates GameState. */
(() => {
  'use strict';
  const Core=window.BAOImageGenerationCore,Assets=window.BAOImageAssets;
  if(!Core || !Assets)return;
  const client=Core.createClient();
  const defaults=()=>({provider:'openai',model:Core.OPENAI[0],key:'',endpoint:''});
  const settings=defaults(); // Single page-only image settings owner.
  let settingsRevision=0,settingsExplicit=false;
  const hasPersonal=()=>Boolean(settings.key || (settings.provider==='lantern' && window.BAOCreditsPilot?.hostedImageModels?.().some(m=>m.model===settings.model)));
  const validKey=key=>Boolean(typeof key==='string'&&key.trim()&&!/[\r\n]/.test(key)&&
    key!=='__YORUBAY_ACCOUNT__'&&key!=='BAO_LOCAL_NO_AUTH'&&!/^yb_s_/.test(key));
  let catalog=[],renderRevision=0,storyCleanup=()=>{};
  const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  const button=(text,fn)=>{const node=el('button',text);node.type='button';node.addEventListener('click',fn);return node;};
  const field=(title,tag='input')=>{const wrap=el('label'),input=el(tag);input.setAttribute('aria-label',title);wrap.append(el('span',title),input);return {wrap,input};};
  const options=(select,values)=>{select.replaceChildren(...values.map(value=>{const o=el('option',Array.isArray(value)?value[1]:value||'供應商預設');o.value=Array.isArray(value)?value[0]:value;return o;}));};
  const check=title=>{const f=field(title);f.input.type='checkbox';f.wrap.className='image-gen-check';return f;};
  const statusError=node=>error=>{node.textContent=error?.message || '操作失敗，請重試。';};

  // Shared connection controls; an inherited credential is never put into
  // a password field and is invalidated by provider or custom route edits.
  function connectionFields(status,onChange=()=>{}) {
    const provider=field('圖片供應商','select');
    const byokProviders=[['openai','OpenAI Images'],['gemini','Google Gemini Image'],['openrouter','OpenRouter Images'],['custom','自訂 OpenAI Images 中轉（未驗證）']];
    const pilot=window.BAOCreditsPilot;
    let hosted=pilot?.hostedImageModels?.()||[];
    const providerOptions=()=>[...(hosted.length?[['lantern','夜灣燈火（會員）']]:[]),...byokProviders];
    options(provider.input,providerOptions());
    provider.input.value=settings.provider==='lantern'&&!hosted.length?'openai':settings.provider;
    const model=field('圖片模型','select'),customModel=field('中轉圖片 Model ID'),endpoint=field('中轉完整 Images 端點');
    endpoint.input.type='url';endpoint.input.value=settings.endpoint;
    customModel.input.value=settings.provider==='custom'?settings.model:'';
    const customConsent=check('我已查閱此中轉文件，確認所填模型及端點支援 OpenAI Images；金鑰會交給此中轉。');
    const key=field('圖片 API Key（只留在本頁，重載後需重填）');
    key.input.type='password';key.input.autocomplete='off';key.input.spellcheck=false;
    let revision=settingsRevision,allowSaved=true,dead=false,discovery=null,providerEpoch=0;
    const sameRoute=()=>provider.input.value===settings.provider&&(provider.input.value!=='custom'||
      (endpoint.input.value.trim()===settings.endpoint&&customModel.input.value.trim()===settings.model));
    const reusable=()=>allowSaved&&revision===settingsRevision&&sameRoute()&&validKey(settings.key);
    // A saved custom route was validated by Core.capability/request before
    // commit. Reuse only that page-lifetime route confirmation; actual
    // generation, data transfer and price confirmation are still per request.
    customConsent.input.checked=provider.input.value==='custom'&&reusable();
    const hint=()=>{key.input.placeholder=reusable()?'留空沿用本頁圖片金鑰':'貼上自己的圖片 API Key';};
    const config=()=>({provider:provider.input.value==='lantern'?hosted.find(m=>m.model===model.input.value)?.provider:provider.input.value,
      hosted:provider.input.value==='lantern',hostedModes:provider.input.value==='lantern'?(hosted.find(m=>m.model===model.input.value)?.modes||[]):[],model:provider.input.value==='custom'?customModel.input.value.trim():model.input.value,
      endpoint:provider.input.value==='custom'?endpoint.input.value.trim():'',key:provider.input.value==='lantern'?'':key.input.value.trim()||(reusable()?settings.key:''),catalog,
      confirmedRoute:customConsent.input.checked?endpoint.input.value.trim()+'|'+customModel.input.value.trim():''});
    const refresh=()=>{
      const p=provider.input.value,prior=model.input.value;
      options(model.input,p==='lantern'?hosted.map(m=>[m.model,m.model]):p==='openai'?Core.OPENAI:p==='gemini'?Core.GEMINI:p==='openrouter'?catalog.map(m=>[m.id,m.name||m.id]):[]);
      if(p==='lantern'&&settings.provider==='lantern'&&[...model.input.options].some(o=>o.value===settings.model)&&!hosted.some(m=>m.model===prior))model.input.value=settings.model;
      else if([...model.input.options].some(o=>o.value===prior))model.input.value=prior;
      else if(p===settings.provider&&[...model.input.options].some(o=>o.value===settings.model))model.input.value=settings.model;
      model.wrap.hidden=p==='custom';customModel.wrap.hidden=endpoint.wrap.hidden=customConsent.wrap.hidden=p!=='custom';
      key.wrap.hidden=p==='lantern';discover.hidden=p==='lantern';
      hint();onChange();
    };
    const invalidate=()=>{allowSaved=false;key.input.value='';customConsent.input.checked=false;hint();};
    provider.input.addEventListener('change',()=>{providerEpoch++;invalidate();refresh();});
    model.input.addEventListener('change',()=>{providerEpoch++;onChange();});
    for(const input of [endpoint.input,customModel.input])input.addEventListener('input',()=>{providerEpoch++;invalidate();onChange();});
    customConsent.input.addEventListener('change',onChange);
    key.input.addEventListener('input',()=>{providerEpoch++;onChange();});
    const discover=button('讀取 OpenRouter 生圖目錄',async()=>{
      if(discovery||dead)return;
      discover.disabled=true;status.textContent='正在讀取公開模型能力目錄（不生成圖片）…';
      const controller=new AbortController();discovery=controller;const timer=setTimeout(()=>controller.abort(),15000);
      const epoch=providerEpoch;
      try{
        const res=await fetch('https://openrouter.ai/api/v1/images/models',{signal:controller.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
        if(!res.ok)throw new Error();
        const parsed=JSON.parse(new TextDecoder().decode(await Core.readBounded(res,2*1024*1024)));
        if(dead||controller.signal.aborted||epoch!==providerEpoch)return;
        const found=(parsed.data||[]).filter(m=>typeof m.id==='string'&&m.architecture?.output_modalities?.includes('image')).slice(0,500);
        if(!found.length)throw new Error();
        catalog=found;
        if(provider.input.value!=='openrouter'){
          provider.input.value='openrouter';provider.input.dispatchEvent(new Event('change'));
        }else refresh();
        status.textContent='目錄已更新；品質選項只列目錄宣告能力，實際供應商可能有額外限制。';
      }catch(_){if(!dead)status.textContent='無法讀取 OpenRouter 生圖目錄，請稍後手動重試。';}
      finally{clearTimeout(timer);discovery=null;discover.disabled=false;}
    });
    const commit=chosen=>{
      Object.assign(settings,{provider:chosen.hosted?'lantern':chosen.provider,model:chosen.model,key:chosen.hosted?'':chosen.key,endpoint:chosen.provider==='custom'?chosen.endpoint:''});
      settingsExplicit=true;revision=++settingsRevision;allowSaved=true;key.input.value='';hint();
    };
    const dispose=()=>{dead=true;discovery?.abort();key.input.value='';};
    // A read-only account lookup on opening the existing panel; never sends a
    // prompt, reference image or key. Do not switch a player's chosen BYOK.
    const refreshHosted=async()=>{
      await pilot?.refreshMediaAccess?.();if(dead)return;
      const next=pilot?.hostedImageModels?.()||[];
      const preferLantern=next.length&&providerEpoch===0&&(settings.provider==='lantern'||(!settingsExplicit&&!settings.key));
      if(JSON.stringify(next)===JSON.stringify(hosted)&&(!preferLantern||provider.input.value==='lantern'))return;
      hosted=next;const previous=provider.input.value;
      options(provider.input,providerOptions());provider.input.value=previous==='lantern'&&!hosted.length?'openai':previous;
      if(preferLantern)provider.input.value='lantern';
      if(provider.input.value==='lantern'||previous==='lantern')refresh();
    };
    return {provider,model,customModel,endpoint,customConsent,key,discover,config,refresh,commit,dispose,refreshHosted};
  }
  let personalDialog=null;
  function closePersonal(restore = false){
    if(!personalDialog)return;
    const current=personalDialog;personalDialog=null;current.connection.dispose();
    if(current.dialog.open)current.dialog.close();current.dialog.remove();
    if(current.trigger?.isConnected&&current.trigger.closest('#me-view.active'))current.trigger.focus({preventScroll:true});
    if (restore === true) current.returnTo?.();
  }
  function openPersonal(trigger, options = {}){
    if(!document.querySelector('#me-view.active'))return false;
    closePersonal();
    const dialog=el('dialog');dialog.id='bao-personal-image-settings';dialog.className='image-generation';
    dialog.setAttribute('aria-labelledby','bao-personal-image-title');
    const title=el('h2','我的圖片生成服務');title.id='bao-personal-image-title';
    const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const connection=connectionFields(status);
    void connection.refreshHosted();
    const {provider,model,customModel,endpoint,customConsent,key,discover}=connection;
    const form=el('form');form.autocomplete='off';form.className='image-personal-form';
    const save=el('button','保存本頁設定');save.type='submit';
    const clear=button('清除本頁設定',()=>{Object.assign(settings,defaults());settingsExplicit=false;settingsRevision++;closePersonal();});
    form.append(provider.wrap,model.wrap,discover,customModel.wrap,endpoint.wrap,customConsent.wrap,key.wrap,status,save,clear,button('取消',()=>closePersonal(true)));
    form.addEventListener('submit',event=>{
      event.preventDefault();
      try{
        const chosen=connection.config();Core.capability(chosen);
        if(!chosen.hosted&&!validKey(chosen.key))throw new Error('請輸入自己的圖片 API Key。');
        connection.commit(chosen);closePersonal();
      }catch(error){statusError(status)(error);}
    });
    dialog.append(title,el('p','此設定供故事場景、角色照片與手機相簿共用。保存不會生成圖片；每次生成仍須確認提示詞與費用。金鑰只留在本頁，與文字模型分開。'),form);
    dialog.addEventListener('cancel',event=>{event.preventDefault();closePersonal(true);});
    personalDialog={dialog,connection,trigger,returnTo:options.returnTo};document.body.append(dialog);connection.refresh();dialog.showModal();window.BAOBackNavigation?.track(dialog,()=>closePersonal(true));provider.input.focus();
    return true;
  }
  function download(blob,name) {
    const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  const sameScope=current=>{const now=Assets.scope();return now.storyId===current.storyId && now.chapterId===current.chapterId && current.messageId && now.messageIds.includes(current.messageId);};
  function cast(card) {
    const base=Array.isArray(card.initial_state?.npcs)?card.initial_state.npcs:[];
    const combined=[...base];
    for(const npc of window.GameState?.current?.npcs || [])if(!combined.some(n=>String(n.id||n.name)===String(npc.id||npc.name)))combined.push(npc);
    const people=combined.slice(0,50).map(n=>({id:String(n.id||n.name),name:String(n.name||n.id),appearance:Core.txt(n.appearance,6000),outfit:Core.txt(n.outfit,1000)}));
    if(!people.length)people.push({id:String(card.id||''),name:String(card.name||'角色'),appearance:Core.txt(card.content?.profile?.appearance || card.appearance || window.BAOStoryImagePrompts?.profileOf(card),6000),outfit:''});
    return people;
  }
  function thumbnail(record,full=false) {
    const img=el('img');img.alt=record.title||'已保存的生成圖片';img.loading='lazy';img.decoding='async';
    img.className=full?'image-gen-full':'image-gen-thumb';
    let url='',dead=false;
    const load=async()=>{try{
      const asset=await (full?Assets.get(record.assetId):Assets.getThumbnail(record.assetId));
      if(dead || !img.isConnected)return;
      if(!asset){img.replaceWith(el('p','圖片檔案遺失，請匯入圖片備份。'));return;}
      url=URL.createObjectURL(new Blob([asset.bytes],{type:full?asset.type:'image/jpeg'}));img.src=url;
    }catch(_){if(!dead)img.replaceWith(el('p','圖片讀取失敗。'));}};
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void load();}});
    observer.observe(img);
    return {img,cleanup:()=>{dead=true;observer.disconnect();if(url)URL.revokeObjectURL(url);}};
  }
  function mountCollection(container,{phone=false,scene=null}={}) {
    let dead=false,offset=0,cleanups=[];
    const current=Assets.scope(),status=el('p'),grid=el('div'),heading=el('h3',phone?'玩家生成收藏':'已保存的生成圖片');
    status.setAttribute('role','status');grid.className='image-gen-gallery';
    const help=el('p',phone?'這些照片由玩家手動生成，角色不會因收藏而自動知情。':'圖片按章節與回覆保存；其他章節／已回溯圖片可在完整圖集中管理。');
    const all=check('顯示本故事所有章節與已回溯圖片');
    const more=button('載入更多',()=>{offset+=12;void paint();});
    const cleanup=()=>{cleanups.forEach(fn=>fn());cleanups=[];};
    const paint=async()=>{
      try{
        const records=(await Assets.list(current.storyId)).filter(r=>!window.BAOPhoneStoryCore?.isPrivatePhotoLink(r));
        if(dead || !container.isConnected)return;
        cleanup();grid.replaceChildren();
        const rows=all.input.checked&&!phone?records:Assets.visible(records,current,phone?'inPhone':null).filter(r=>!scene || r.messageId===scene.id);
        for(const record of rows.slice(0,offset+12)){
          const card=el('article'),thumb=thumbnail(record);cleanups.push(thumb.cleanup);
          const title=el('strong',record.title||'生成圖片');
          const note=el('small',`${record.chapterLabel||'章節'}${record.archived?'（已封存）':''} · ${record.characterName||record.kind} · ${record.createdAt} · 玩家生成`);
          const preview=button('檢視／下載',async()=>{
            try{const asset=await Assets.get(record.assetId);if(!asset)throw new Error('圖片遺失，請匯入備份。');
              const view=window.BAOStoryImagePrompts.dialog(record.title||'生成圖片',record.description||'玩家生成的視覺素材，不會改寫故事。');
              const url=URL.createObjectURL(new Blob([asset.bytes],{type:asset.type}));view.urls.add(url);
              const image=el('img');image.className='image-gen-full';image.src=url;image.alt=record.title;
              view.panel.append(image,button('下載圖片',()=>{try{download(new Blob([asset.bytes],{type:asset.type}),'yorubay-image.'+asset.type.split('/')[1]);view.status.textContent='已交給瀏覽器下載；請確認下載紀錄。';}catch(_){view.status.textContent='下載啟動失敗，請檢查瀏覽器設定。';}}),view.status,view.close);
            }catch(error){statusError(status)(error);}
          });
          const remove=button('刪除此章圖片',async()=>{
            if(!confirm('刪除這個章節的圖片引用？其他章節仍使用的圖片會保留。'))return;
            try{await Assets.remove(record.id);await paint();}catch(error){statusError(status)(error);}
          });
          card.append(thumb.img,title,note,preview);
          if(!phone){
            const copy=button('保存到目前回覆／相簿',async()=>{
              try{if(!sameScope({...current,messageId:scene?.id}))throw new Error('故事或回覆已改變，請重新開啟畫面工具。');
                const asset=await Assets.get(record.assetId);if(!asset)throw new Error('圖片遺失。');
                await Assets.save(asset,{...record,...current,dmKey:null,dmOffer:null,messageId:scene.id,archived:false,inStory:true,inPhone:true});await paint();
              }catch(error){statusError(status)(error);}
            });
            card.append(copy,remove);
          }
          grid.append(card);
        }
        more.hidden=rows.length<=offset+12;
        if(!rows.length)grid.append(el('p','尚未保存圖片。'));
      }catch(error){statusError(status)(error);}
    };
    all.input.addEventListener('change',()=>{offset=0;void paint();});
    container.append(heading,help);if(!phone)container.append(all.wrap);container.append(grid,more,status);
    const changed=()=>{void paint();};window.addEventListener('bao:generated-images-changed',changed);void paint();
    return ()=>{dead=true;cleanup();window.removeEventListener('bao:generated-images-changed',changed);};
  }
  async function exportStory() {
    const current=Assets.scope();
    const story=await window.BAOStoryBackup.buildBundle(current.storyId);
    const images=await Assets.exportPack(current.storyId);
    images.links=images.links.map(link=>({...link,archived:link.archived || !story.chapters.some(chapter=>chapter.chapterId===link.chapterId)}));
    if(Assets.scope().storyId!==current.storyId)throw new Error('故事已切換，請重新匯出。');
    return {schema:'yorubay-illustrated-story',version:1,story,images};
  }
  async function importStory(bundle) {
    if(bundle?.schema!=='yorubay-illustrated-story'||bundle.version!==1)throw new Error('請選擇「故事＋生成圖片」備份。');
    const pack=await Assets.validatePack(bundle.images);
    const story=window.BAOStoryBackup.sanitizeBundle(bundle.story);
    for(const link of pack.links){
      const chapter=story.chapters.find(c=>c.chapterId===link.chapterId);
      // Rolled-back image records intentionally remain archived; chapter must exist.
      if(!chapter && !link.archived)throw new Error('備份中的圖片章節不存在。');
    }
    const imported=await window.BAOStoryBackup.importBundle(story);
    try{await Assets.importPack(pack,imported.storyId,imported.chapterMap);}
    catch(error){
      try{if(!await window.BAOStoryLibrary.deleteStory(imported.storyId))throw new Error();}
      catch(_){throw new Error('圖片匯入失敗，且無法清除這次新匯入的故事；請在故事書庫檢查匯入副本。原故事及備份仍保留。');}
      throw error;
    }
    return imported;
  }
  function attach(view,{scene,card,output,profile,dm=null}) {
    const {panel,status}=view,current={...Assets.scope(),messageId:scene.id};
    const section=el('details');section.className='image-generation';section.open=true;
    section.append(el('summary','生成場景圖片／角色照片'));
    const kind=field('圖片類型','select');options(kind.input,[['scene','故事場景'],['selfie','角色自拍／生活照']]);
    const castList=cast(card);
    const people=dm?[castList.find(p=>p.id===dm.senderId || p.name===dm.name) ||
      {id:dm.senderId,name:dm.name,appearance:'',outfit:''}]:castList;
    const character=field('角色','select');options(character.input,people.map(p=>[p.id,p.name]));
    const appearance=field('角色外貌（只用於這張照片）','textarea');appearance.input.rows=3;
    const refreshPerson=()=>{const p=people.find(p=>p.id===character.input.value);appearance.input.value=[p?.appearance,p?.outfit].filter(Boolean).join('\n');};
    const kindChanged=()=>{character.wrap.hidden=appearance.wrap.hidden=kind.input.value!=='selfie';consent.input.checked=false;};
    kind.input.addEventListener('change',kindChanged);
    refreshPerson();character.input.addEventListener('change',refreshPerson);
    const photo=field('拍攝場景、服裝、表情、構圖與風格','textarea');photo.input.rows=2;photo.input.placeholder='例如：窗邊、微笑、半身自拍、自然光';
    let syncDmSummary=()=>{};
    const connection=connectionFields(status,()=>{updateCaps();syncDmSummary();});
    const {provider,model,customModel,endpoint,customConsent,key,discover}=connection;
    const ratio=field('圖片比例','select'),quality=field('品質／解析度','select');
    const reference=field('選用已授權的角色參考圖');reference.input.type='file';reference.input.accept='image/png,image/jpeg,image/webp';
    const authorized=check('我有權將此參考圖片送給所選供應商。');let referenceData='',referenceBusy=false,referenceEpoch=0;
    const consistency=el('p');
    const consent=check('我確認本次圖片請求可能收費，並同意將以下完整提示詞及已選參考圖送給此供應商。');
    const prompt=field('即將送出的完整圖片提示詞（可修改）','textarea');prompt.input.rows=7;
    const compile=()=>{const out=output(),person=people.find(p=>p.id===character.input.value);
      prompt.input.value=Core.composePrompt({kind:kind.input.value,visual:out.image_prompt,context:scene.context,focus:scene.focus,
        person:person?.name,appearance:appearance.input.value,shot:photo.input.value,
        continuity:out.continuity_prompt||profile.value,negative:out.negative_prompt});
      consent.input.checked=false;};
    for(const input of [prompt.input,appearance.input,photo.input,character.input,kind.input])input.addEventListener('input',()=>{consent.input.checked=false;});
    if(dm){
      kind.input.value=dm.offer.kind;
      const sender=people.find(p=>p.id===dm.senderId || p.name===dm.name);
      if(sender)character.input.value=sender.id;
      refreshPerson();
      if(!sender)appearance.input.value='';
    }
    compile();kindChanged();
    const config=()=>({...connection.config(),ratio:ratio.input.value,quality:quality.input.value,
      referenceAuthorized:authorized.input.checked});
    const updateCaps=()=>{
      try{const chosen=config(),caps=Core.capability(chosen),oldRatio=ratio.input.value,oldQuality=quality.input.value;
        const modes=chosen.hosted?chosen.hostedModes:[];
        if(chosen.hosted){
          caps.ratios=caps.ratios.filter(r=>modes.some(m=>m.startsWith(r+"|")));
          if(!caps.ratios.length)throw Error("此圖片模型尚未開放規格。");
          caps.reference=modes.some(m=>m.endsWith("|reference"));
        }
        options(ratio.input,caps.ratios);if(caps.ratios.includes(oldRatio))ratio.input.value=oldRatio;
        const availableQuality=chosen.hosted?caps.qualities.filter(q=>modes.some(m=>m.startsWith(ratio.input.value+"|"+q+"|"))):caps.qualities;
        options(quality.input,availableQuality);if(availableQuality.includes(oldQuality))quality.input.value=oldQuality;
        reference.wrap.hidden=authorized.wrap.hidden=!caps.reference;
        if(!caps.reference){referenceEpoch++;referenceBusy=false;referenceData='';reference.input.value='';authorized.input.checked=false;}
        consistency.textContent=caps.reference?'未選參考圖時僅為文字外觀近似；選擇並授權參考圖可加強一致性，不能保證同一張臉。':'此路徑使用文字外觀近似，不傳送參考圖，也不保證同一張臉。';
      }catch(error){options(ratio.input,['']);options(quality.input,['']);consistency.textContent=error.message;}
      consent.input.checked=false;
    };
    ratio.input.addEventListener('change',updateCaps);quality.input.addEventListener('change',()=>{consent.input.checked=false;});
    provider.input.addEventListener('change',()=>{referenceEpoch++;referenceBusy=false;referenceData='';reference.input.value='';authorized.input.checked=false;updateCaps();});
    reference.input.addEventListener('change',async()=>{
      const epoch=++referenceEpoch;referenceData='';referenceBusy=false;authorized.input.checked=false;const file=reference.input.files?.[0];if(!file)return;
      referenceBusy=true;
      try{const encoded=await window.BAOStoryImages.encode(file);if(epoch!==referenceEpoch)return;referenceData=encoded.data;status.textContent='參考圖已在本機縮圖；只有主動生成時才傳送。';}catch(error){if(epoch===referenceEpoch){statusError(status)(error);reference.input.value='';}}finally{if(epoch===referenceEpoch)referenceBusy=false;}
    });
    connection.refresh();void connection.refreshHosted();
    const price=el('p','每次只生成 1 張。費用依模型、品質、尺寸與輸入計算；取消或逾時不保證免收費。不自動重試或換模型。OpenAI 可能要求組織驗證；中轉需允許瀏覽器 CORS。');
    const links=el('p');for(const [label,url] of [['OpenAI 價格','https://developers.openai.com/api/docs/pricing'],['Google 價格','https://ai.google.dev/gemini-api/docs/pricing'],['OpenRouter 模型價格','https://openrouter.ai/models?output_modalities=image']]){const a=el('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';links.append(a,document.createTextNode('　'));}
    const result=el('section'),busyStatus=el('p');result.className='image-gen-result';busyStatus.setAttribute('role','status');let controller=null,resultUrl='';
    const generate=button('確認並生成 1 張圖片',async()=>{
      if(controller)return;
      if(dm && !dm.valid()){status.textContent='分享位置或照片提議已改變，請重新開啟。';return;}
      if(!sameScope(current)){status.textContent='請先保存故事，並從有效 AI 回覆開啟畫面工具。';return;}
      if(referenceBusy){status.textContent='參考圖片仍在處理中。';return;}
      if(!consent.input.checked){status.textContent='請先核對完整提示詞、模型及費用，勾選本次確認。';return;}
      const chosen=config(),snapshot={kind:kind.input.value,characterId:kind.input.value==='selfie'?character.input.value:'',characterName:kind.input.value==='selfie'?people.find(p=>p.id===character.input.value)?.name:'',description:photo.input.value};
      const promptText=prompt.input.value,referenceSnapshot=referenceData;
      try{if(chosen.hosted){Core.capability(chosen);if(!chosen.hostedModes.includes(chosen.ratio+'|'+chosen.quality+'|'+(referenceSnapshot?'reference':'text')))throw new Error('目前選擇的比例／品質／參考圖模式尚未開放。請改選已開放規格。');if(!promptText.trim()||promptText.length>24000||(referenceSnapshot&&!chosen.referenceAuthorized))throw new Error('請確認提示詞及參考圖授權。');}
        else{if(!validKey(chosen.key))throw new Error('請輸入自己的圖片 API Key。');Core.request(chosen,promptText,referenceSnapshot);}}catch(error){statusError(status)(error);return;}
      connection.commit(chosen);
      controller=new AbortController();generate.disabled=true;cancel.hidden=false;consent.input.checked=false;
      busyStatus.textContent='正在生成圖片…請保持此頁開啟。';status.textContent='';
      try{
        let blob;
        if(chosen.hosted){
          const pilot=window.BAOCreditsPilot,body={provider:chosen.provider,model:chosen.model,prompt:promptText,ratio:chosen.ratio,quality:chosen.quality,
            reference:referenceSnapshot||null,referenceAuthorized:chosen.referenceAuthorized};
          busyStatus.textContent='正在確認本次燈火費用（尚未生成）…';
          const quote=await pilot.mediaQuote('image_generation',body,controller.signal);
          if(controller.signal.aborted||!sameScope(current)||(dm&&!dm.valid())||!pilot.confirmMedia(quote)){busyStatus.textContent='已取消，尚未生成或扣款。';return;}
          busyStatus.textContent='正在生成圖片…';
          const response=await pilot.mediaExecute('image_generation',body,quote,controller.signal);
          blob=Core.base64(response.image?.data,response.image?.mime_type);
          const fee=response.usage?.charged_microusd,left=response.usage?.wallet_balance_microusd;
          if(Number.isSafeInteger(fee)&&Number.isSafeInteger(left))status.textContent='本次消耗 '+(fee/1000).toLocaleString('zh-TW')+' 點燈火，剩餘 '+(left/1000).toLocaleString('zh-TW')+' 點。';
        }else blob=await client.generate(chosen,promptText,{reference:referenceSnapshot,signal:controller.signal});
        const prepared=await Assets.prepare(blob);
        if(controller.signal.aborted || !view.overlay.isConnected){busyStatus.textContent='操作已取消，未自動保存結果；請核對供應商帳單。';return;}
        if(resultUrl)URL.revokeObjectURL(resultUrl);resultUrl=URL.createObjectURL(blob);view.urls.add(resultUrl);
        result.replaceChildren();const img=el('img');img.src=resultUrl;img.alt='本次生成結果';img.className='image-gen-full';
        const title=field('圖片標題');title.input.value=dm?dm.offer.description.slice(0,100):snapshot.kind==='selfie'?`${snapshot.characterName}的照片`:'故事場景';
        const story=check('加入指定回覆的故事畫面'),phone=check('加入本章 Phone 相簿');story.input.checked=true;
        const autoDeliver=!!dm&&!dm.x&&!dm.ig;
         const save=button(dm?(dm.x?'確認發布至 X':dm.ig?(dm.igPost?'保存貼文照片':'保存限動照片'):'重試保存照片'):'保存圖片',async()=>{
          save.disabled=true;
          try{if(!sameScope(current))throw new Error('故事已改變，請下載圖片後在正確故事匯入。');
            if(dm && !dm.valid())throw new Error('分享位置或照片提議已改變。');
            await Assets.save(prepared,{...current,...snapshot,...(dm?{dmKey:dm.key,dmOffer:dm.signature,characterName:dm.name,characterId:dm.senderId}:{}),title:title.input.value,createdAt:new Date().toISOString(),provider:chosen.provider,model:chosen.model,inStory:!dm?.privateDevice&&!dm?.ig&&story.input.checked,inPhone:!dm?.privateDevice&&!dm?.ig&&phone.input.checked});
            if(dm){dm.delivered();view.dismiss();return;}
            status.textContent='圖片與引用已保存到本機。跨裝置請使用「故事＋生成圖片」備份。';
          }catch(error){statusError(status)(error);}finally{save.disabled=false;}
        });
        if(dm){story.input.checked=false;story.wrap.hidden=true;if(dm.privateDevice||dm.ig){phone.input.checked=false;phone.wrap.hidden=true;}}
         if(autoDeliver){
           // Persist before displaying delivery; on a local write failure keep the paid result for retry/download.
           try{
             if(!sameScope(current)||!dm.valid())throw new Error('照片位置已變更，請下載保留圖片。');
             await Assets.save(prepared,{...current,...snapshot,dmKey:dm.key,dmOffer:dm.signature,characterName:dm.name,characterId:dm.senderId,title:title.input.value,createdAt:new Date().toISOString(),provider:chosen.provider,model:chosen.model,inStory:false,inPhone:false});
             dm.delivered();view.dismiss();return;
           }catch(error){statusError(status)(error);}
         }
        result.append(img,title.wrap,story.wrap,phone.wrap,save,button('下載圖片',()=>{try{download(blob,'yorubay-image.'+blob.type.split('/')[1]);status.textContent='已交給瀏覽器下載；請確認下載紀錄。';}catch(_){status.textContent='下載啟動失敗，請檢查瀏覽器設定。';}}),button('捨棄此結果',()=>{URL.revokeObjectURL(resultUrl);resultUrl='';result.replaceChildren();}));
        busyStatus.textContent=sameScope(current)?'圖片已生成，尚未保存。重新生成需再次勾選費用確認。':'圖片已生成，但故事已切換；請先下載保留圖片。';
      }catch(error){busyStatus.textContent=error.message||'圖片生成失敗。';}finally{controller=null;generate.disabled=false;cancel.hidden=true;}
    });
    generate.className='image-gen-generate';
    const cancel=button('取消等待',()=>controller?.abort());cancel.hidden=true;
    const controls=[kind.wrap,character.wrap,appearance.wrap,photo.wrap,button('套用現有 Prompt／角色與拍攝設定',compile),prompt.wrap,
      provider.wrap,model.wrap,discover,customModel.wrap,endpoint.wrap,customConsent.wrap,key.wrap,ratio.wrap,quality.wrap,
      reference.wrap,authorized.wrap,consistency];
    if(dm&&!dm.x){
      const advanced=el('details');advanced.open=!(connection.config().hosted||validKey(connection.config().key));
      const advancedTitle=el('summary','圖片服務與進階設定');
      const summary=el('p');let interacted=false;
      advancedTitle.addEventListener('click',()=>{interacted=true;});
      for(const event of ['input','change'])advanced.addEventListener(event,()=>{interacted=true;syncDmSummary();});
      advanced.append(advancedTitle,...controls,price,links);
      syncDmSummary=()=>{
        const c=config();
        summary.textContent=c.hosted?'使用夜灣圖片，確認燈火費用後即可查看照片。':validKey(c.key)?'使用自己的圖片服務，確認後生成。':'請選擇圖片服務後查看照片。';
        if(c.hosted&&!interacted)advanced.open=false;
      };
      syncDmSummary();
      section.append(summary,advanced,consent.wrap,generate,cancel,busyStatus,result);
    }else section.append(...controls,price,links,consent.wrap,generate,cancel,busyStatus,result);
    const gallery=el('details');gallery.append(el('summary','生成圖集與完整備份'));const body=el('div');gallery.append(body);
    const cleanupCollection=mountCollection(body,{scene});
    const backup=button('下載故事＋生成圖片備份',async()=>{backup.disabled=true;try{const bundle=await exportStory();download(new Blob([JSON.stringify(bundle)],{type:'application/json'}),'yorubay-illustrated-story.json');status.textContent='已交給瀏覽器下載；請確認備份檔案。';}catch(error){statusError(status)(error);}finally{backup.disabled=false;}});
    const restore=field('匯入故事＋生成圖片備份');restore.input.type='file';restore.input.accept='.json,application/json';
    restore.input.addEventListener('change',async()=>{const file=restore.input.files?.[0];if(!file)return;
      restore.input.disabled=true;try{
        if(file.size>360*1024*1024)throw new Error('備份超過 360 MiB，無法匯入。');
        const value=JSON.parse(await file.text());const imported=await importStory(value);
        status.textContent=`已匯入 ${imported.chapterCount} 個章節及圖片，請從故事書庫開啟「${imported.title}」。`;
      }catch(error){statusError(status)(error);}finally{restore.input.disabled=false;restore.input.value='';}
    });
    body.prepend(el('p','一般故事 JSON／TXT／Drive 備份不包含生成圖片。請用此處的完整備份攜帶圖片；備份含私人圖片與故事，請自行保管。'),backup,restore.wrap);
    panel.append(section);if(!dm)panel.append(gallery);
    view.onDismiss(()=>{referenceEpoch++;controller?.abort();connection.dispose();cleanupCollection();});
  }
  async function renderStory() {
    const revision=++renderRevision,current=Assets.scope();if(!current.storyId){storyCleanup();return;}
    let records;try{records=Assets.visible(await Assets.list(current.storyId),current,'inStory');}catch(_){return;}
    if(revision!==renderRevision || Assets.scope().chapterId!==current.chapterId)return;
    const stream=document.getElementById('chat-stream'),top=stream?.getBoundingClientRect().top;
    const anchor=stream && [...stream.querySelectorAll('.message')].find(node=>node.getBoundingClientRect().bottom>top);
    const offset=anchor?.getBoundingClientRect().top;
    const opened=new Set([...document.querySelectorAll('.generated-story-pictures[open]')].map(node=>node.dataset.messageId));
    storyCleanup();const cleanup=[];
    document.querySelectorAll('.generated-story-pictures').forEach(node=>node.remove());
    for(const node of document.querySelectorAll('[data-bao-scene-prompt]')){
      const messageId=node.dataset.messageId,items=records.filter(r=>r.messageId===messageId);if(!items.length)continue;
      const strip=el('details');strip.className='generated-story-pictures';strip.dataset.messageId=messageId;strip.open=opened.has(messageId);strip.append(el('summary',`已保存畫面 · ${items.length}`));
      for(const record of items){const thumb=thumbnail(record);strip.append(thumb.img,el('small',record.title));cleanup.push(thumb.cleanup);}
      node.parentNode.append(strip);
    }
    if(anchor?.isConnected)stream.scrollTop+=anchor.getBoundingClientRect().top-offset;
    storyCleanup=()=>cleanup.forEach(fn=>fn());
  }
  window.addEventListener('bao:generated-images-changed',()=>{void renderStory();window.BAOPhoneUI?.refreshFromState();});
  window.BAOImageGeneration=Object.freeze({thumbnail,attach,renderStory,mountCollection,exportStory,importStory,openPersonal,closePersonal,hasPersonal});
})();

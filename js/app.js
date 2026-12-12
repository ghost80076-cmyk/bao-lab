const App = {
  storyTurnReceipts: true,
  phoneImageTickets: true,
  phoneNativeTickets: true,
  characters: [], characterManifest: [], characterCache: new Map(), communityCatalogManifest: null, communityCatalogCursor: -1, communityCatalogLoaded: new Set(), activeCharacter: null, prompts: {}, modelRegistry: null, modelPresets: [], currentStep: 1, config: {},
  wrapSendMessage(id, wrapper){
    const key=String(id||"").trim();
    if(!key)throw new Error("App sendMessage wrapper 需要唯一識別碼。");
    if(typeof wrapper!=="function")throw new Error(`App sendMessage wrapper ${key} 必須是函式。`);
    if(!this.__sendMessageWrapperIds)this.__sendMessageWrapperIds=new Set();
    if(this.__sendMessageWrapperIds.has(key))return false;
    const next=this.sendMessage.bind(this);
    this.sendMessage=(...args)=>{
      if(this.__exitHandoff)return Promise.resolve();
      const task=(async()=>wrapper.call(this,next,...args))();
      // Keep every layer until it settles; async preflight can start inner layers later.
      if(!this.__sendMessageTasks)this.__sendMessageTasks=new Set();
      this.__sendMessageTasks.add(task);
      task.then(() => this.__sendMessageTasks.delete(task),
        () => this.__sendMessageTasks.delete(task));
      return task;
    };
    this.__sendMessageWrapperIds.add(key);
    return true;
  },
  wrapRenderChatShell(id, wrapper){
    const key=String(id||"").trim();
    if(!key)throw new Error("App renderChatShell wrapper 需要唯一識別碼。");
    if(typeof wrapper!=="function")throw new Error(`App renderChatShell wrapper ${key} 必須是函式。`);
    if(!this.__renderChatShellWrapperIds)this.__renderChatShellWrapperIds=new Set();
    if(this.__renderChatShellWrapperIds.has(key))return false;
    const next=this.renderChatShell.bind(this);
    this.renderChatShell=(...args)=>wrapper.call(this,next,...args);
    this.__renderChatShellWrapperIds.add(key);
    return true;
  },
  wrapRenderUIPanel(id, wrapper){
    const key=String(id||"").trim();
    if(!key)throw new Error("App renderUIPanel wrapper 需要唯一識別碼。");
    if(typeof wrapper!=="function")throw new Error(`App renderUIPanel wrapper ${key} 必須是函式。`);
    if(!this.__renderUIPanelWrapperIds)this.__renderUIPanelWrapperIds=new Set();
    if(this.__renderUIPanelWrapperIds.has(key))return false;
    const next=this.renderUIPanel.bind(this);
    this.renderUIPanel=(...args)=>wrapper.call(this,next,...args);
    this.__renderUIPanelWrapperIds.add(key);
    return true;
  },
  wrapOpenCharacter(id, wrapper){
    const key=String(id||"").trim();
    if(!key)throw new Error("App openCharacter wrapper 需要唯一識別碼。");
    if(typeof wrapper!=="function")throw new Error(`App openCharacter wrapper ${key} 必須是函式。`);
    if(!this.__openCharacterWrapperIds)this.__openCharacterWrapperIds=new Set();
    if(this.__openCharacterWrapperIds.has(key))return false;
    const next=this.openCharacter.bind(this);
    this.openCharacter=async(...args)=>wrapper.call(this,next,...args);
    this.__openCharacterWrapperIds.add(key);
    return true;
  },
  wrapShowView(id, wrapper){
    const key=String(id||"").trim();
    if(!key)throw new Error("App showView wrapper 需要唯一識別碼。");
    if(typeof wrapper!=="function")throw new Error(`App showView wrapper ${key} 必須是函式。`);
    if(!this.__showViewWrapperIds)this.__showViewWrapperIds=new Set();
    if(this.__showViewWrapperIds.has(key))return false;
    const next=this.showView.bind(this);
    this.showView=(...args)=>wrapper.call(this,next,...args);
    this.__showViewWrapperIds.add(key);
    return true;
  },
  wrapBuildSystemPrompt(id, wrapper){
    const key=String(id||"").trim();
    if(!key)throw new Error("App buildSystemPrompt wrapper 需要唯一識別碼。");
    if(typeof wrapper!=="function")throw new Error(`App buildSystemPrompt wrapper ${key} 必須是函式。`);
    if(!this.__buildSystemPromptWrapperIds)this.__buildSystemPromptWrapperIds=new Set();
    if(this.__buildSystemPromptWrapperIds.has(key))return false;
    const next=this.buildSystemPrompt.bind(this);
    this.buildSystemPrompt=(...args)=>wrapper.call(this,next,...args);
    this.__buildSystemPromptWrapperIds.add(key);
    return true;
  },
  wrapBuildMessages(id, wrapper){
    const key=String(id||"").trim();
    if(!key)throw new Error("App buildMessages wrapper 需要唯一識別碼。");
    if(typeof wrapper!=="function")throw new Error(`App buildMessages wrapper ${key} 必須是函式。`);
    if(!this.__buildMessagesWrapperIds)this.__buildMessagesWrapperIds=new Set();
    if(this.__buildMessagesWrapperIds.has(key))return false;
    const next=this.buildMessages.bind(this);
    this.buildMessages=async(...args)=>wrapper.call(this,next,...args);
    this.__buildMessagesWrapperIds.add(key);
    return true;
  },
  async init(){ this.bindNavigation(); this.bindBuilder(); await Promise.all([this.loadCharacters(),this.loadPrompts(),this.loadModels()]); this.populateAPIControls(); const activeView=document.querySelector(".view.active"); if(!activeView||activeView.id==="home-view")this.showView("home"); setTimeout(()=>window.BAORefreshSaveUI?.(),0); },
  bindNavigation(){ document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",event=>{if(b.matches("a")){if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault()}this.showView(b.dataset.view)})); document.querySelectorAll(".filter").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".filter").forEach(x=>x.classList.remove("active"));b.classList.add("active");this.renderCharacters(b.dataset.filter)})); },
  bindBuilder(){ document.querySelectorAll('input[name="narrative-mode"],input[name="display-mode"]').forEach(r=>r.addEventListener("change",()=>{document.querySelectorAll(`input[name="${r.name}"]`).forEach(x=>x.closest(".choice-card").classList.remove("selected"));r.closest(".choice-card").classList.add("selected")})); document.querySelectorAll(".step").forEach(s=>s.addEventListener("click",()=>this.setStep(Number(s.dataset.step)))); document.querySelectorAll(".ui-tab").forEach(t=>t.addEventListener("click",()=>{document.querySelectorAll(".ui-tab").forEach(x=>x.classList.remove("active"));t.classList.add("active");this.renderUIPanel(t.dataset.panel)})); document.getElementById("api-type").addEventListener("change",()=>this.populateModelOptions()); document.getElementById("model-select").addEventListener("change",()=>this.syncSelectedPreset()); document.getElementById("user-input").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();this.sendMessage()}}); },
  catalogCharacter(item={}){const raw={...item,source:"built-in"},c=typeof CharacterEngine!=="undefined"?CharacterEngine.normalize(raw):raw;c.source="built-in";c.catalog_only=true;c.catalog_file=String(item.file||"");return c},
  // Catalog pages contain reviewed discovery metadata, never full cards/worldbooks.
  async loadCommunityCatalogManifest(){
    try {
      const response=await fetch("data/character-catalog/community/manifest.json",{cache:"no-store"});
      if(!response.ok)throw new Error(`作品目錄載入失敗（HTTP ${response.status}）`);
      const manifest=await response.json();
      if(!manifest||!Array.isArray(manifest.pages))throw new Error("作品目錄格式錯誤");
      this.communityCatalogError=null;
      return manifest;
    } catch(error) { this.communityCatalogError=error; throw error; }
  },
  async loadCommunityCatalogPage(index){
    const meta=this.communityCatalogManifest?.pages?.[index];
    if(!meta?.file)throw new Error("作品分頁資料缺失");
    if(this.communityCatalogLoaded.has(meta.file))return [];
    const response=await fetch(meta.file,{cache:"no-store"});
    if(!response.ok)throw new Error(`作品分頁載入失敗（HTTP ${response.status}）`);
    const list=await response.json();
    if(!Array.isArray(list))throw new Error("作品分頁格式錯誤");
    this.communityCatalogLoaded.add(meta.file);
    return list.slice().reverse();
  },
  mergeCharacterCatalog(entries=[]){const existing=new Set(this.characterManifest.map(x=>String(x?.id||"")));const fresh=entries.filter(item=>item?.id&&!existing.has(String(item.id))).map(item=>{existing.add(String(item.id));return item});if(fresh.length)this.characterManifest.push(...fresh);const seen=new Set(this.characters.map(x=>String(x?.id||"")));for(const item of fresh){const c=this.catalogCharacter(item);if(c?.id&&!seen.has(c.id)){seen.add(c.id);this.characters.push(c)}}return fresh.length},
  hasMoreCharacterCatalog(){return this.communityCatalogCursor>=0||Boolean(this.communityCatalogError)},
  async loadMoreCharacters(){
    if(this.communityCatalogPageTask)return this.communityCatalogPageTask;
    const task=(async()=>{
      if(!this.communityCatalogManifest){
        this.communityCatalogManifest=await this.loadCommunityCatalogManifest();
        this.communityCatalogCursor=this.communityCatalogManifest.pages.length-1;
      }
      if(this.communityCatalogCursor<0)return 0;
      const index=this.communityCatalogCursor;
      const entries=await this.loadCommunityCatalogPage(index);
      const added=this.mergeCharacterCatalog(entries);
      // Commit the cursor only after a successful fetch and merge; retry the same page.
      this.communityCatalogCursor=index-1;
      this.communityCatalogError=null;
      return added;
    })();
    this.communityCatalogPageTask=task;
    try{return await task}catch(error){this.communityCatalogError=error;throw error}
    finally{this.communityCatalogPageTask=null}
  },
  async ensureCompleteCharacterCatalog(){
    if(this.completeCharacterCatalogTask)return this.completeCharacterCatalogTask;
    const task=(async()=>{
      // Sequential, bounded by the existing manifest. All callers share each page request.
      while(this.hasMoreCharacterCatalog())await this.loadMoreCharacters();
    })();
    this.completeCharacterCatalogTask=task;
    try{await task}finally{this.completeCharacterCatalogTask=null}
  },
  async loadCharacters(){
    this.characterCatalogReady=false;
    this.characterCatalogError=null;
    try {
    const [response,community]=await Promise.all([fetch("data/characters.json"),this.loadCommunityCatalogManifest().catch(()=>null)]);
    if(!response.ok)throw new Error(`作品目錄載入失敗（HTTP ${response.status}）`);
    const official=await response.json();
    this.characterManifest=Array.isArray(official)?official:[];
    this.communityCatalogManifest=community;
    this.communityCatalogLoaded=new Set();
    this.communityCatalogCursor=Array.isArray(community?.pages)?community.pages.length-1:-1;
    const builtIn=this.characterManifest.map(item=>this.catalogCharacter(item)),custom=typeof CharacterEngine!=="undefined"?CharacterEngine.loadCustom():[],seen=new Set();
    this.characters=[...custom,...builtIn].filter(c=>c?.id&&!seen.has(c.id)&&seen.add(c.id));
    if(this.communityCatalogCursor>=0){try{await this.loadMoreCharacters()}catch(error){console.warn("作品分頁尚未載入:",error)}}
    this.characterCatalogReady=true;
    this.renderCharacters("all");
    } catch(error) {
      this.characterCatalogError=error;
      this.renderCharacters("all");
    }
  },
  async loadCharacter(id){const key=String(id||"");if(!key)return null;let current=this.characters.find(c=>c.id===key);if(current&&current.source!=="built-in")return current;if(current&&!current.catalog_only)return current;if(this.characterCache.has(key))return this.characterCache.get(key);let item=this.characterManifest.find(entry=>String(entry.id||"")===key);while(!item?.file&&this.hasMoreCharacterCatalog()){await this.loadMoreCharacters();current=this.characters.find(c=>c.id===key);if(current&&current.source!=="built-in")return current;if(current&&!current.catalog_only)return current;item=this.characterManifest.find(entry=>String(entry.id||"")===key)}if(!item?.file)return current||null;const task=(async()=>{const response=await fetch(item.file);if(!response.ok)throw new Error(`作品載入失敗（HTTP ${response.status}）`);const raw=await response.json();raw.discovery=item.discovery;const character=typeof CharacterEngine!=="undefined"?CharacterEngine.normalize(raw):raw;if(String(character?.id||character?.meta?.id||"").trim()!==key)throw new Error("作品識別不符，已停止載入。");character.source="built-in";character.catalog_only=false;character.catalog_file=item.file;const index=this.characters.findIndex(c=>c.id===key&&c.source==="built-in");if(index>=0)this.characters[index]=character;else this.characters.push(character);return character})();this.characterCache.set(key,task);try{return await task}catch(error){this.characterCache.delete(key);throw error}},
  async loadPrompts(){const [a,b]=await Promise.all([fetch("data/prompts/immersive.json").then(r=>r.json()),fetch("data/prompts/world.json").then(r=>r.json())]);this.prompts={immersive:a,world:b}},
  flattenModelRegistry(registry){
    if(Array.isArray(registry))return registry;
    const models=Array.isArray(registry?.models)?registry.models:[];
    return models.flatMap(model=>(Array.isArray(model?.routes)?model.routes:[]).filter(route=>route?.byok!==false).map(route=>({
      ...route,
      provider:route.provider||"custom",
      provider_label:route.provider_label||route.provider||"其他",
      route:route.route||"official",
      protocol:route.protocol||"openai",
      label:route.label||model.name||model.id||"未命名模型",
      model:route.model??"",
      base_url:route.base_url||"",
      badge:route.badge||model.badge,
      use_case:route.use_case||model.use_case||"",
      cache:route.cache||model.cache||"unknown",
      explicit_cache:route.explicit_cache??model.explicit_cache,
      get pricing(){const p=route.pricing??model.pricing??null;const next=p?.next;return next&&Date.now()>=Date.parse(next.effective_from)?{...p,...next}:p},
      docs_url:route.docs_url||model.docs_url||null,
      capabilities:route.capabilities??model.capabilities??null,
      memory_policy:route.memory_policy??model.memory_policy??null,
      registry_id:model.id||"",
      registry_route_id:route.id||route.provider||""
    })));
  },
  async loadModels(){const registry=await(await fetch("data/presets/models.json")).json();this.modelRegistry=Array.isArray(registry)?null:registry;this.modelPresets=this.flattenModelRegistry(registry)},
  populateAPIControls(){const e=document.getElementById("api-type"),p=[...new Set(this.modelPresets.map(x=>x.provider))];e.innerHTML=p.map(v=>`<option value="${this.escapeAttr(v)}">${this.escapeHTML(this.modelPresets.find(x=>x.provider===v)?.provider_label||v)}</option>`).join("");this.populateModelOptions()}, populateModelOptions(){const t=document.getElementById("api-type").value,s=document.getElementById("model-select"),a=this.modelPresets.map((item,index)=>({item,index})).filter(x=>x.item.provider===t);s.innerHTML=a.map(x=>`<option value="${x.index}">${this.escapeHTML(x.item.label)}</option>`).join("");this.syncSelectedPreset()}, syncSelectedPreset(){const p=this.getSelectedPreset(),m=document.getElementById("model-id"),b=document.getElementById("base-url");if(m)m.value=p?.model||"";if(b)b.value=p?.base_url||"";document.getElementById("api-protocol-badge").textContent=(p?.protocol||"openai").toUpperCase();document.getElementById("api-hint").textContent=p?.model?"預設已填好 Model ID 與 Base URL，你只需要貼上自己的 API Key。":"自訂連線：請依服務商文件填入 Model ID、Base URL 與 API Key。"}, getSelectedPreset(){return this.modelPresets[Number(document.getElementById("model-select").value)]||null},
  characterGender(c){const vals=[...(c.audience||[]),...(c.categories||[]),c.gender||""].map(x=>String(x).toLowerCase());if(vals.some(x=>["male","man","男性"].includes(x)))return"male";if(vals.some(x=>["female","woman","女性"].includes(x)))return"female";return""},
  renderCharacters(filter="all"){const list=document.getElementById("character-list");let cs=this.characters;if(filter==="male")cs=cs.filter(c=>c.rating!=="adult"&&this.characterGender(c)==="male");else if(filter==="female")cs=cs.filter(c=>c.rating!=="adult"&&this.characterGender(c)==="female");else if(filter==="adult-male")cs=cs.filter(c=>c.rating==="adult"&&this.characterGender(c)==="male");else if(filter==="adult-female")cs=cs.filter(c=>c.rating==="adult"&&this.characterGender(c)==="female");list.innerHTML=cs.length?cs.map(c=>`<article class="character-card" onclick="App.openCharacter('${c.id}')"><img src="${this.escapeAttr(c.avatar)}" alt="${this.escapeAttr(c.name)}"><div class="character-content"><div class="eyebrow">${c.rating==="adult"?"18+ / ADULT":"ORIGINAL CHARACTER"}</div><h3>${this.escapeHTML(c.name)}</h3><p>${this.escapeHTML(c.description)}</p><div class="tags">${(c.tags||[]).map(t=>`<span class="tag">#${this.escapeHTML(t)}</span>`).join("")}</div></div></article>`).join(""):`<p class="note">這個分類目前還沒有作品。</p>`},
  ensureDetailFirstRunLink(){const root=document.getElementById("character-detail");if(!root)return;let link=root.querySelector(".detail-first-run");if(!link){const start=root.querySelector("#detail-start,.detail-start,[data-magic-start],[data-idol-start],[data-hostsim-start]");if(!start)return;link=document.createElement("a");link.className="detail-first-run";link.textContent="第一次來？三步開始 ↗";start.insertAdjacentElement("afterend",link)}link.href="quick-start";link.setAttribute("data-bao-open-guide","")}, async openCharacter(id){try{const character=await this.loadCharacter(id);if(!character)return;this.activeCharacter=character;this.renderDetail();this.ensureDetailFirstRunLink();this.showView("detail")}catch(error){console.error("BAO/LAB character load failed:",error);alert("作品載入失敗，請檢查網路後再試一次。")}}, renderDetail(){const c=this.activeCharacter;document.getElementById("character-detail").innerHTML=`<div class="detail-layout"><img class="detail-image" src="${this.escapeAttr(c.avatar)}" alt="${this.escapeAttr(c.name)}"><div class="detail-copy"><div class="eyebrow">${c.rating==="adult"?"18+ CHARACTER":"ORIGINAL CHARACTER"}</div><h1>${this.escapeHTML(c.name)}</h1><div class="tags">${(c.tags||[]).map(t=>`<span class="tag">#${this.escapeHTML(t)}</span>`).join("")}</div><p>${this.escapeHTML(c.description)}</p><div class="quote">${this.escapeHTML(c.quote||"")}</div><div class="detail-actions"><button class="primary detail-start" id="detail-start" onclick="App.openBuilder()">開始故事</button><a class="detail-first-run" href="quick-start.html">第一次來？三步開始 ↗</a></div></div></div>`}, openBuilder(){document.getElementById("builder-character-chip").textContent=this.activeCharacter.name;this.setStep(1);this.showView("builder")},showCharacterDetail(){this.showView("detail")},
  setStep(n){this.currentStep=Math.max(1,Math.min(5,n));document.querySelectorAll(".builder-step").forEach(p=>p.classList.toggle("active",Number(p.dataset.stepPanel)===this.currentStep));document.querySelectorAll(".step").forEach(s=>s.classList.toggle("active",Number(s.dataset.step)===this.currentStep));document.getElementById("prev-step").classList.toggle("hidden",this.currentStep===1);document.getElementById("next-step").classList.toggle("hidden",this.currentStep===5);document.getElementById("start-story").classList.toggle("hidden",this.currentStep!==5)},nextStep(){this.setStep(this.currentStep+1)},prevStep(){this.setStep(this.currentStep-1)},
  collectConfig(){const p=this.getSelectedPreset();return{narrativeMode:document.querySelector('input[name="narrative-mode"]:checked').value,displayMode:document.querySelector('input[name="display-mode"]:checked').value,persona:{name:document.getElementById("persona-name").value.trim()||"未命名玩家",gender:document.getElementById("persona-gender").value,identity:document.getElementById("persona-identity").value.trim(),relationship:document.getElementById("persona-relationship").value.trim(),personality:document.getElementById("persona-personality").value.trim(),extra:document.getElementById("persona-extra").value.trim()},api:{type:p?.provider||"custom",protocol:p?.protocol||"openai",model:document.getElementById("model-id").value.trim(),baseUrl:document.getElementById("base-url").value.trim(),key:document.getElementById("api-key").value.trim()},memory:{mode:document.getElementById("memory-mode").value,maxRounds:Number(document.getElementById("max-rounds").value||20),maxContext:Number(document.getElementById("max-context").value||64000),cache:document.getElementById("cache-enabled").checked}}},
  canDeferStoryConnection(config){const c=this.activeCharacter,api=config?.api,provider=document.getElementById("api-type")?.value;return Boolean(document.getElementById("builder-view")?.dataset.baoSetup==="quick"&&window.BAOChatAPISettings?.open&&c?.rating==="general"&&window.BAOContentPreferences?.canExpose?.(c)===true&&window.BAOContentPreferences?.isDiscoveryAdult?.(c)===false&&c.id!=="autonomous-npc-world"&&c.category!=="world"&&!c.story_startup&&!c.opening&&!c.gameplay_ui&&!c.phone_ui&&!c.actor_mode?.enabled&&config?.demoMode!==true&&api&&provider&&!["bao-credits","lmstudio"].includes(provider)&&!["bao-credits","lmstudio"].includes(api.type)&&api.route!=="bao-credits"&&api.local!==true&&!String(api.key||"").trim()&&typeof c.greeting==="string"&&c.greeting.trim()&&!/[<>{}]|【\/?YB:|\[\[/i.test(c.greeting))},
  startStory(options){const config=this.collectConfig();const deferred=options?.deferConnection===true&&this.canDeferStoryConnection(config);this.config=config;if(!deferred)window.BAOCreditsPilot?.prepareAccountConfig?.(this.config.api);if(!deferred&&(!this.config.api.model||!this.config.api.baseUrl||(!this.config.api.key&&!window.BAOCreditsPilot?.isAccountReady?.(this.config.api)))){alert("請先完成模型連線設定；使用夜灣燈火時只需要先登入帳號。");this.setStep(4);return}Chat.reset();GameState.create(this.activeCharacter,this.config);if(this.activeCharacter?.greeting){const greetingMessage=Chat.add("assistant",this.activeCharacter.greeting);greetingMessage.greeting=true;if(this.activeCharacter.greeting_context)greetingMessage.context_content=this.activeCharacter.greeting_context;}this.renderChatShell(true);this.showView("chat");this.saveStory(false)},
  renderStoryMessage(content,role="assistant",greeting=false){const source=String(content||"");if(role!=="assistant")return window.BAOAvatarChat?.enabled?.()?window.BAOAvatarChat.render(source,role):this.formatMessage(source);const scene=typeof window!=="undefined"?window.BAOSceneHTML:null;if(scene?.render)return scene.render(source,Boolean(greeting));const markup=typeof window!=="undefined"?window.BAOChatMarkup:null;if(markup?.sanitize&&/<[a-z!/]/i.test(source))return markup.sanitize(source);return this.formatMessage(source)},
  renderChatShell(fresh=false){const c=this.activeCharacter;document.getElementById("chat-title").textContent=c.name;document.getElementById("chat-narrative").textContent=this.config.narrativeMode==="world"?"世界模擬":"單角色沉浸";document.getElementById("chat-display").textContent=this.config.displayMode==="ui"?"互動 UI":"純文本";document.getElementById("chat-persona").textContent=this.config.persona.name;document.getElementById("chat-model").textContent=this.config.api.model;document.getElementById("chat-character-card").innerHTML=`<div class="eyebrow">ACTIVE CHARACTER</div><h3>${this.escapeHTML(c.name)}</h3>`;const stream=document.getElementById("chat-stream");if(fresh||!Chat.messages.length)stream.innerHTML=`<div class="message assistant"><div class="bubble">${this.renderStoryMessage(c.greeting,"assistant",true)}</div></div>`;else stream.innerHTML=Chat.messages.map(m=>`<div class="message ${m.role==="user"?"user":"assistant"}"><div class="bubble">${this.renderStoryMessage(m.content,m.role,Boolean(m.greeting))}${window.BAOStoryImages?.html?.(m.storyImage) || ""}</div></div>`).join("");document.getElementById("game-ui").classList.toggle("hidden",this.config.displayMode!=="ui");document.getElementById("usage-memory").textContent=Chat.memoryStatus(this.config.memory.maxRounds);Chat.renderUsage({});this.renderUIPanel("npc");setTimeout(()=>{stream.scrollTop=stream.scrollHeight},0)}, saveStory(notify=false){const ok=Storage.saveStory();window.BAORefreshSaveUI?.();if(notify)alert(ok?"進度已儲存在這台裝置的瀏覽器中。":"目前沒有可儲存的故事。");return ok}, async resumeSavedStory(){const save=Storage.loadStory();if(!save){alert("目前沒有存檔。");return}try{await this.loadCharacter?.(save.characterId)}catch(error){console.warn("BAO/LAB saved character preload failed; falling back to story snapshot:",error)}if(!Storage.restoreStory(save)){alert("無法讀取這份存檔，角色資料可能已變更。");return}if(!window.BAOCreditsPilot?.prepareAccountConfig?.(this.config.api)){const key=window.prompt("為了安全，API Key 不會存進故事存檔。請重新貼上 API Key 才能繼續：","");if(key===null)return;this.config.api.key=key.trim()}if(GameState.current)GameState.current.config=this.config;this.renderChatShell(false);this.showView("chat")},
  renderUIPanel(panel){const s=GameState.current;if(!s)return;const ui=document.getElementById("ui-panel");if(panel==="npc")ui.innerHTML=`<div class="npc-grid">${(s.npcs||[]).map(n=>`<div class="npc-card"><strong>${this.escapeHTML(n.name)}</strong><br><span>${this.escapeHTML(n.role||"NPC")}</span><br><span>情緒：${this.escapeHTML(this.displayStatusValue(n.mood||"未知"))}</span><br><span>位置：${this.escapeHTML(this.displayStatusValue(n.location||"未知"))}</span><br><span>關係：${this.escapeHTML(this.displayStatusValue(String(n.relationship??"未設定")))}</span></div>`).join("")||"目前沒有 NPC。"}</div>`;else if(panel==="status")ui.innerHTML=`<div class="state-grid"><div class="state-box"><small>時間</small><b>${this.escapeHTML(this.displayStatusValue(s.time))}</b></div><div class="state-box"><small>地點</small><b>${this.escapeHTML(this.displayStatusValue(s.location))}</b></div><div class="state-box"><small>敘事</small><b>${this.config.narrativeMode==="world"?"世界模擬":"單角色沉浸"}</b></div></div>`;else if(panel==="events")ui.innerHTML=(s.events||[]).map(x=>`• ${this.escapeHTML(x)}`).join("<br>");else if(panel==="memory")ui.innerHTML=this.config.memory.mode==="smart"?(Chat.summary?`<b>長期記憶摘要</b><div style="margin-top:8px">${this.formatMessage(Chat.summary)}</div>`:`<span class="note">智慧記憶已啟用，舊內容會自動整理。</span>`):(s.memory?.length?s.memory.map(x=>`• ${this.escapeHTML(x)}`).join("<br>"):`目前尚無長期記憶。`)}, buildSystemPrompt(){const c=this.activeCharacter,p=this.config.persona,m=this.prompts[this.config.narrativeMode];return[c.system_prompt,"","【敘事模式】",m.prompt,"","【玩家 Persona】",`名稱：${p.name}`,`性別：${p.gender}`,`身分：${p.identity||"未指定"}`,`個性：${p.personality||"未指定"}`,`與角色的初始關係：${p.relationship||"未指定"}`,`其他設定：${p.extra||"無"}`,"",window.BAONarrativeSettings ? "玩家角色的日常演繹依本故事授權，重要決策仍由玩家決定。" : "不得替玩家決定台詞、心理或行動。",this.config.displayMode==="ui"?"目前使用互動 UI。不要每輪重新輸出完整 UI HTML，敘事正常輸出即可。":"目前使用純文本模式。不要輸出 RPG 狀態面板。"].join("\n")},
  async sendMessage(nativeTicket, phoneTurn) {
    const input = document.getElementById("user-input");
    const fromPhone = phoneTurn?.kind === 'phone' && typeof phoneTurn.text === 'string';
    const originalText = (fromPhone ? phoneTurn.text : input.value).trim();
    let image;
    try { image = fromPhone ? window.BAOStoryImages?.preparePhone?.(phoneTurn.imageTicket,originalText) : window.BAOStoryImages?.prepare?.(); }
    catch (error) { window.BAOStoryImages?.sync?.(); window.BAOStoryImages?.status?.(error.message, true); return; }
    const text = originalText || (image ? '【玩家提供一張圖片】' : '');
    let nativeAudio;
    try { nativeAudio = fromPhone && !nativeTicket ? null : window.BAOStoryNativeTurn?.prepare(nativeTicket, originalText, image); }
    catch (error) { window.BAOStoryNativeTurn?.status(error.message); return; }
    if (!text) return;
    const owner = GameState.current, config = this.config, requestSignal = API.activeSignal;
    window.BAOCreditsPilot?.prepareAccountConfig?.(config.api);
    if (!config.api.key && !window.BAOCreditsPilot?.isAccountReady?.(config.api)) {
      API.noteRequest?.('story','not-connected');
      alert("連線金鑰沒有儲存在存檔中；若使用夜灣燈火，請先登入帳號。");
      return;
    }
    window.BAOChatSystemNotices?.clearCompletion?.();
    const stream = document.getElementById("chat-stream");
    stream.insertAdjacentHTML("beforeend", `<div class="message user"><div class="bubble">${this.renderStoryMessage(text,"user")}${window.BAOStoryImages?.html?.(image) || ""}</div></div>`);
    const userNode = stream.lastElementChild;
    if (!fromPhone) input.value = "";
    const pendingUser = Chat.add("user", text);
    if (image) pendingUser.storyImage = image;
    const signature = () => JSON.stringify(Chat.messages.map(m => [m.id, m.role, m.content, m.context_content || ""]));
    let expected = signature();
    // Do not commit into another story, restored branch, or edited source.
    // IDs survive message normalization; object/array identity does not.
    const isCurrent = () => GameState.current === owner && this.config === config && signature() === expected;
    const loading = document.createElement("div");
    loading.className = "message assistant";
    loading.innerHTML = `<div class="bubble">正在生成……</div>`;
    stream.appendChild(loading);
    stream.scrollTop = stream.scrollHeight;
    try {
      const messages = this.buildMessages ? await this.buildMessages(config)
        : [{ role: "system", content: this.buildSystemPrompt() }, ...await Chat.context(config)];
      if (requestSignal?.aborted) throw Object.assign(new Error("已取消生成。"), { code: "BAO_ABORTED" });
      if (!isCurrent()) return;
      const apiConfig = this.applyProviderContext ? this.applyProviderContext(config.api) : config.api;
      const imageConfig = window.BAOStoryImages?.bindRequest?.(apiConfig, image, fromPhone ? phoneTurn.imageTicket : undefined) || apiConfig;
      const requestConfig = nativeAudio ? window.BAOStoryNativeTurn.bind(imageConfig, nativeAudio, pendingUser) : imageConfig;
      const result = await API.send(requestConfig, messages);
      if (!isCurrent()) return;
      if (nativeAudio) window.BAOStoryNativeTurn.assertDelivered(nativeAudio);
      const assistant = Chat.add("assistant", result.text);
      if (image && fromPhone) window.BAOStoryImages?.finishPhone?.(phoneTurn.imageTicket);
      if (image && !fromPhone) window.BAOStoryImages?.finish?.(image);
      window.BAOChatSystemNotices?.reportCompletion?.(result, owner);
      expected = signature();
      loading.innerHTML = `<div class="bubble">${this.renderStoryMessage(result.text, "assistant", false)}</div>`;
      GameState.addEvent(`玩家與 ${this.activeCharacter.name} 完成一輪互動。`);
      Chat.renderTurnUsage?.(result.usage || {});
      document.getElementById("usage-memory").textContent = Chat.memoryStatus(config.memory.maxRounds);
      if (config.displayMode === "ui" && document.querySelector('.ui-tab[data-panel="memory"]')?.classList.contains("active")) this.renderUIPanel("memory");
      this.saveStory(false);
      if (nativeAudio) await window.BAOStoryNativeTurn.finish(nativeAudio, pendingUser.id, isCurrent);
      stream.scrollTop = stream.scrollHeight;
      const previousSummary = Chat.summary, previousEpisodes = owner?.episodicMemory;
      try {
        await Chat.afterTurn?.(config);
      } catch (memoryError) {
        if (!isCurrent()) return;
        Chat.memoryHealth = {
          ...(Chat.memoryHealth || {}), phase: "failed",
          message: String(memoryError?.message || "記憶整理失敗；原始對話仍完整保留。").slice(0, 220),
          lastFailureAt: new Date().toISOString(),
          lastModel: config?.memory?.summaryApi?.model || config?.memory?.summaryModel || config?.api?.model || ""
        };
        console.warn("BAO/LAB post-turn memory failed:", memoryError);
      }
      if (!isCurrent()) return;
      if (previousSummary !== Chat.summary || previousEpisodes !== owner?.episodicMemory || Chat.memoryHealth?.phase === "failed") this.saveStory(false);
      const memoryLabel = document.getElementById("usage-memory");
      if (memoryLabel) memoryLabel.textContent = Chat.memoryStatus(config.memory.maxRounds);
      const completedLength = Chat.messages.length, completedSignature = expected;
      return Object.freeze({
        kind: "bao:story-turn", owner, config,
        complete: Boolean(result.text?.trim() && window.BAOMemoryCore?.completionError && !window.BAOMemoryCore.completionError(result)),
        playerId: pendingUser.id, assistantId: assistant.id,
        playerText: pendingUser.content, assistantText: assistant.content,
        isCurrent: () => GameState.current === owner && this.config === config
          && JSON.stringify(Chat.messages.slice(0, completedLength).map(m => [m.id, m.role, m.content, m.context_content || ""])) === completedSignature
      });
    } catch (err) {
      if (!isCurrent()) return;
      if (Chat.messages.at(-1)?.id === pendingUser?.id) Chat.messages.pop();
      userNode?.remove();
      if (!fromPhone && !input.value.trim()) input.value = originalText;
      const prefix = (err?.code === "BAO_ABORTED" || err?.code === "BAO_PROVIDER_BLOCKED") ? "" : "連線失敗：";
      loading.innerHTML = `<div class="bubble">${prefix}${this.escapeHTML(err.message)}</div>`;
    }
  }, async exitChat(){
    const owner=GameState.current, config=this.config;
    if(this.saveStory(false)===false)return false;
    try {
      if(window.BAOStorageWriteGuard?.whenIdle){
        if(!await window.BAOStorageWriteGuard.whenIdle())return false;
      }else{
        // The guard is dynamically loaded. A missing script must not turn an
        // accepted in-memory save into permission to leave before it is durable.
        await Storage.flush();
        const save=Storage.loadStory();
        if(!Storage.validateStory(save))throw new Error("故事存檔無法確認。");
        if(Storage.status().mode==="localStorage"){
          const durable=Storage._readFallbackSnapshot()?.autosave;
          const canonical=value=>JSON.stringify(Storage.sanitizeImportedStory(value));
          if(!durable || canonical(durable)!==canonical(save))throw new Error("備援故事存檔與目前內容不一致。");
        }
        const library=window.BAOStoryLibrary;
        if(library && (!save._library?.storyId || !await library.flush(save._library.storyId)))
          throw new Error("故事庫章節尚未完成儲存。");
      }
    }catch(error){
      console.warn("BAO/LAB exit story save confirmation failed:",error);
      const message=error?.code==="BAO_FALLBACK_WRITE_UNSAFE" ? error.message
        : "故事尚未確認儲存，已留在本頁。請重試儲存或匯出完整故事備份。";
      if(window.BAOFeedback?.notify)window.BAOFeedback.notify(message,"error");
      else alert(message);
      return false;
    }
    if(GameState.current!==owner || this.config!==config)return false;
    this.showView("detail");return true;
  },showView(name){
    const destination = document.getElementById(name + "-view");
    document.querySelectorAll(".view.active").forEach(view => {
      if (view !== destination) view.classList.remove("active");
    });
    if (destination && !destination.classList.contains("active")) destination.classList.add("active");
    document.body.classList.toggle("bao-mobile-nav-visible", name !== "builder" && name !== "chat");
    window.scrollTo({ top:0, behavior:"instant" });
  },formatMessage(s=""){return this.escapeHTML(s).replace(/\n/g,"<br>")},displayStatusValue(s=""){const mod=window.BAOPlayerTextReplace;return mod?.applyStatus?mod.applyStatus(String(s??""),mod.get?.()):String(s??"")},escapeHTML(s=""){return String(s).replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[x]))},escapeAttr(s=""){return this.escapeHTML(s)}
}; window.addEventListener("DOMContentLoaded",()=>App.init());

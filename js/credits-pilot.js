/* YoruBay account wallet bridge. Session secrets use HttpOnly cookies; old localStorage tokens are read only for migration. */
(() => {
  "use strict";
  if (typeof App === "undefined" || typeof API === "undefined" || window.BAOCreditsPilot) return;

  const BASE = "https://api.yorubay.com";
  const ENDPOINT = `${BASE}/chat`;
  const PROVIDER = "bao-credits";
  // YoruBay Hosted uses the same logical model registry as BYOK.
  // The Worker MODELS_JSON still remains an independent server-side allowlist.
  const registryModels = () => Array.isArray(App.modelRegistry?.models) ? App.modelRegistry.models : [];
  const hostedEntries = () => registryModels()
    .filter(model => model?.hosted && Array.isArray(model?.routes))
    .map(model => {
      const hosted = model.hosted || {};
      const upstreamRoute = model.routes.find(route => route?.id === hosted.route_id);
      if (!upstreamRoute?.provider || !upstreamRoute?.model) return null;
      return {
        registryId: model.id || "",
        upstreamProvider: upstreamRoute.provider,
        routeId: upstreamRoute.id || "",
        order: Number(hosted.order || 9999),
        preset: {
          provider: PROVIDER,
          provider_label: "夜灣燈火",
          tier: hosted.tier || "",
          label: hosted.label || model.name || model.id || upstreamRoute.model,
          model: upstreamRoute.model,
          base_url: ENDPOINT,
          protocol: "openai",
          route: PROVIDER,
          use_case: hosted.use_case || model.use_case || upstreamRoute.use_case || "",
          registry_id: model.id || "",
          upstream_route_id: upstreamRoute.id || "",
          capabilities: upstreamRoute.capabilities || model.capabilities || null,
          memory_policy: upstreamRoute.memory_policy || model.memory_policy || null
        }
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);
  const hostedPresets = () => hostedEntries().map(entry => entry.preset);
  const hostedModels = () => hostedPresets().map(preset => preset.model);
  const hostedProviderFor = model => hostedEntries().find(entry => entry.preset.model === model)?.upstreamProvider || null;
  const isEndpoint = value => String(value || "").trim().replace(/\/+$/, "") === ENDPOINT;
  const encoder = new TextEncoder();
  // The soft target keeps normal hosted story calls compact. The hard ceiling is
  // only a transport / abuse guard; it is deliberately not treated as a model
  // context-window limit.
  const HOSTED_SOFT_PROMPT_BYTES = 88_000;
  const HOSTED_HARD_PROMPT_BYTES = 192_000;
  const HOSTED_MAX_SUMMARY_PASSES = 12;
  const promptBytes = messages => encoder.encode(JSON.stringify(messages)).length;
  const cleanMessages = messages => messages.map(m => ({ role: m.role, content: API.contentToText(m.content) }));
  const hostedStorySessionId = () => {
    const cacheId = window.BAOPromptCache?.storySessionId?.();
    const existing = String(cacheId || window.GameState?.current?.storySessionId || "").trim();
    if (existing) return existing;
    const story = window.GameState?.current;
    if (!story) return "";
    const random = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    story.storySessionId = `bao-lab:${random}`;
    return story.storySessionId;
  };
  const hostedSessionId = kind => {
    const base = hostedStorySessionId();
    if (!base) return "";
    const suffix = ["chat", "summary", "status"].includes(kind) ? kind : "chat";
    const safeBase = base.replace(/[^A-Za-z0-9._:-]/g, "-");
    const baseLimit = Math.max(1, 256 - suffix.length - 1);
    return `${safeBase.slice(0, baseLimit)}:${suffix}`;
  };
  let lastContextBudget = null;
  const messageFormatValid = messages => (
    Array.isArray(messages) &&
    messages.length > 0 &&
    messages.some(m => m.role === "user") &&
    !messages.some(m => !["user", "assistant", "system"].includes(m.role) || !m.content)
  );
  const basicMessagesValid = messages => messageFormatValid(messages)
    && messages.length <= 100
    && messages.every(m => m.content.length <= 80000);
  const rebuildForRounds = async rounds => {
    if (typeof App.buildMessages !== "function") return null;
    const source = App.config || {};
    const scoped = {
      ...source,
      memory: { ...(source.memory || {}), maxRounds: rounds }
    };
    const rebuilt = await App.buildMessages(scoped);
    const cleaned = Array.isArray(rebuilt) ? cleanMessages(rebuilt) : null;
    return basicMessagesValid(cleaned) ? cleaned : null;
  };
  const adaptHostedContext = async (config, input) => {
    let cleaned = input;
    const initialBytes = promptBytes(cleaned);
    let finalBytes = initialBytes;
    let rounds = null;
    let summaryPasses = 0;
    const isStoryChat = !config?.__memoryTask && !config?.__stateTask && !config?.__auxiliaryTask
      && !config?.__storyTool && !config?.__connectionTest;
    const smart = App.config?.memory?.mode === "smart";
    const chat = window.Chat;
    const owner = window.GameState?.current;
    const storyConfig = App.config;
    const assertCurrent = () => {
      if (window.GameState?.current !== owner || App.config !== storyConfig || window.Chat !== chat) {
        throw new Error("故事已切換，已停止這次送出；請在目前故事重新操作。");
      }
      if (config.signal?.aborted || API.activeSignal?.aborted) {
        throw new Error("已停止這次送出；完成的記憶整理仍保留。");
      }
    };
    let stopReason = "";
    if ((initialBytes > HOSTED_SOFT_PROMPT_BYTES || !basicMessagesValid(cleaned)) && isStoryChat && smart
        && chat?.maybeSummarize && typeof App.buildMessages === "function") {
      const configured = Math.max(4, Number(App.config?.memory?.maxRounds || 20));
      const candidates = [...new Set([Math.min(configured, 8), 4])];
      const progress = window.BAOChatSystemNotices?.beginMemoryProgress?.('正在檢查較早劇情，已完成 0 批整理。原始對話仍保留。', owner);
      try {
        recovery: for (const candidateRounds of candidates) {
          rounds = candidateRounds;
          // A summary covers only one bounded batch. Drain the backlog while
          // coverage advances, rebuilding after EVERY batch, without dropping
          // uncovered turns or raising the transport ceiling.
          let candidate = await rebuildForRounds(candidateRounds);
          assertCurrent();
          if (candidate) {
            cleaned = candidate;
            finalBytes = promptBytes(cleaned);
            if (finalBytes <= HOSTED_SOFT_PROMPT_BYTES) break;
          }
          while (summaryPasses < HOSTED_MAX_SUMMARY_PASSES) {
            assertCurrent();
            window.BAOChatSystemNotices?.updateMemoryProgress?.(progress, `正在整理較早劇情，已完成 ${summaryPasses} 批；每批成功後會保存進度。`);
            const before = Number(chat.summarizedUntil || 0);
            await chat.maybeSummarize(storyConfig, true, candidateRounds);
            assertCurrent();
            const after = Number(chat.summarizedUntil || 0);
            if (after > before) {
              summaryPasses += 1;
              // Checkpoint paid progress even when the eventual chat is blocked.
              App.saveStory?.();
            }
            candidate = await rebuildForRounds(candidateRounds);
            assertCurrent();
            if (candidate) {
              cleaned = candidate;
              finalBytes = promptBytes(cleaned);
              if (finalBytes <= HOSTED_SOFT_PROMPT_BYTES) break recovery;
            }
            if (after <= before) {
              if (chat.memoryHealth?.phase === "failed" || chat.summarizing) {
                stopReason = chat.memoryHealth?.message || "記憶整理仍在進行中。";
                break recovery;
              }
              break; // No eligible old turns at this window; try four rounds.
            }
          }
          if (summaryPasses >= HOSTED_MAX_SUMMARY_PASSES) {
            stopReason = "本次分批整理已達 12 批，已保存完成進度；請再次送出以接續整理。";
            break;
          }
        }
      } finally {
        window.BAOChatSystemNotices?.endMemoryProgress?.(progress);
      }
    }
    lastContextBudget = {
      at: new Date().toISOString(),
      initialBytes,
      finalBytes,
      softBytes: HOSTED_SOFT_PROMPT_BYTES,
      hardBytes: HOSTED_HARD_PROMPT_BYTES,
      adaptive: finalBytes < initialBytes,
      smart,
      rounds,
      summaryPasses,
      stopReason
    };
    return cleaned;
  };
  const LEGACY_SESSION_KEY = "yorubay:session";
  const SESSION_HINT_KEY = "yorubay:session:active";
  const accountToken = () => String(window.localStorage?.getItem?.(LEGACY_SESSION_KEY) || "").trim();
  const accountCookieHint = () => {
    try {
      return window.localStorage?.getItem?.(SESSION_HINT_KEY) === "1";
    } catch (_) {
      return false;
    }
  };
  const clearAccountSessionHint = () => {
    try {
      window.localStorage?.removeItem?.(SESSION_HINT_KEY);
      window.localStorage?.removeItem?.(LEGACY_SESSION_KEY);
    } catch (_) {}
  };
  const accountSentinel = "__YORUBAY_ACCOUNT__";
  const validLegacySession = () => /^yb_s_[A-Za-z0-9_-]{30,}$/.test(accountToken());
  const validAccountSession = () => validLegacySession() || accountCookieHint();
  // Authenticated media requests use the same account session; no BYOK key.
  // Never automatically retry a billable request or fall back to another model.
  let mediaAccess=null;
  // Read-only account profile; the server remains the authority for entitlement.
  const readAccountProfile=async(signal)=>{
    try{
      if(!validAccountSession())return null;
      const token=accountToken(),hint=accountCookieHint(),legacy=/^yb_s_[A-Za-z0-9_-]{30,}$/.test(token);
      const response=await fetch(BASE+"/me",{credentials:legacy?"omit":"include",
        headers:legacy?{Authorization:"Bearer "+token}:{},redirect:"error",signal});
      if(!response.ok)return null;
      const profile=await response.json();
      if(signal?.aborted||token!==accountToken()||hint!==accountCookieHint()||!validAccountSession())return null;
      return profile&&typeof profile==="object"&&!Array.isArray(profile)?profile:null;
    }catch{return null;}
  };
  const refreshMediaAccess=async(signal)=>{
    mediaAccess=null;
    try{
      const profile=await readAccountProfile(signal);
      if(profile?.membership?.active!==true || profile.hosted_media_available!==true)return null;
      mediaAccess={visionModels:Array.isArray(profile.hosted_vision_models)?profile.hosted_vision_models:[],
        imageModels:Array.isArray(profile.hosted_image_models)?profile.hosted_image_models:[],
        speechModels:Array.isArray(profile.hosted_speech_models)?profile.hosted_speech_models:[]};
      return mediaAccess;
    }catch{return null;}
  };
  const hostedVisionAvailable=config=>validAccountSession() && isAccountConnection(config) &&
    mediaAccess?.visionModels.some(m=>m?.provider===hostedProviderFor(config.model)&&m?.model===config.model)===true;
  const hostedImageModels=()=>validAccountSession()?(mediaAccess?.imageModels||[]):[];
  const hostedSpeechModels=()=>validAccountSession()?(mediaAccess?.speechModels||[]):[];
  const mediaErrorText={
    unauthorized:"請先登入夜灣帳號。",media_membership_required:"燈火圖片服務需要有效會員資格。",
    hosted_media_unavailable:"燈火圖片服務尚未開放，仍可使用自己的圖片 API。",
    media_route_unverified:"目前模型的燈火圖片路線尚未開放。",
    media_pricing_unverified:"此圖片規格的費用尚未核實。",
    insufficient_wallet_balance:"夜灣燈火不足，本次未呼叫模型。",
    media_minimum_lights:"至少需要 1,000 燈火才能使用此服務，請先補充燈火。",
    media_quote_unconfirmed:"費用或模型已改變，請重新確認。",
    media_reconciliation_pending:"本次費用待核對（最長預留期限 72 小時；期限後由維護排程解除未能確認的預留），請勿重複送出。",
    duplicate_media_request:"此請求已送出，請勿重複生成。"
  };
  const mediaRequest=async(path,body,signal)=>{
    if (!validAccountSession()) throw new Error(mediaErrorText.unauthorized);
    const headers={"Content-Type":"application/json"};
    const token=accountToken(),legacy=/^yb_s_[A-Za-z0-9_-]{30,}$/.test(token);
    if(legacy)headers.Authorization="Bearer "+token;
    const response=await fetch(BASE+path,{method:"POST",headers,credentials:legacy?"omit":"include",
      body:JSON.stringify(body),signal,redirect:"error"});
    let data;try{data=await response.json();}catch{throw new Error("無法確認本次請求結果，請先檢查燈火紀錄。");}
    if(!response.ok || data?.ok===false || data?.error){
      if(response.status===401)clearAccountSessionHint();
      const fee=data?.usage?.charged_microusd;
      const detail=Number.isSafeInteger(fee)?" 已消耗 "+(fee/1000).toLocaleString("zh-TW")+" 點燈火。":"";
      const id=/^[a-f0-9-]{36}$/i.test(data?.request_id||"")?"（請求 "+data.request_id+"）":"";
      const speech=path==="/media/speech"||body.kind==="speech_generation";
      const message=mediaErrorText[data?.error]||"圖片請求未完成，請先核對消耗紀錄。";
      const error=new Error((speech?message.replaceAll("圖片","語音").replace("自己的語音 API","自己的語音服務"):message)+detail+id);
      error.usage=data?.usage;error.code="BAO_HOSTED_MEDIA_ERROR";throw error;
    }
    return data;
  };
  const connectRealtimeCall=async({sdp,instructions,signal})=>{
    if(!validAccountSession())throw Error("請先登入夜灣帳號。");
    const token=accountToken(),legacy=/^yb_s_[A-Za-z0-9_-]{30,}$/.test(token);
    const response=await fetch(BASE+"/media/realtime/connect",{method:"POST",credentials:legacy?"omit":"include",
      headers:{"Content-Type":"application/json",...(legacy?{Authorization:"Bearer "+token}:{})},
      body:JSON.stringify({request_id:crypto.randomUUID(),sdp,instructions}),signal,redirect:"error"});
    if(response.ok&&response.headers.get("content-type")?.includes("application/x-ndjson")&&response.body)return response.body;
    let data;try{data=await response.json();}catch{}
    if(response.status===401)clearAccountSessionHint();
    const messages={media_minimum_lights:"燈火不足，至少需要 1,000 燈火。",
      insufficient_wallet_balance:"燈火不足，請補充後再撥打。",media_membership_required:"請先開通會員或設定自己的通話服務。",
      unauthorized:"請先登入夜灣帳號。",hosted_realtime_unavailable:"通話服務目前無法使用。",
      media_reconciliation_pending:"通話未接通，費用仍在核對中，請勿重複撥打。"};
    throw Error(messages[data?.error]||"未能接通，請稍後再試。");
  };
  const mediaQuote=async(kind,body,signal)=>{
    const quote=await mediaRequest("/media/quote",{...body,kind},signal);
    if(!/^[a-f0-9]{64}$/.test(quote?.quote_id||"") || !Number.isSafeInteger(quote.max_microusd) || quote.max_microusd<0 ||
       !Number.isSafeInteger(quote.wallet_balance_microusd))throw new Error(kind==="speech_generation"?"無法確認本次費用，未生成語音。":"無法確認本次費用，未送出圖片。");
    return quote;
  };
  const confirmMedia=quote=>window.confirm("模型："+quote.model+"\n本次最高預留 "+(quote.max_microusd/1000).toLocaleString("zh-TW")+" 點燈火\n可用 "+(quote.wallet_balance_microusd/1000).toLocaleString("zh-TW")+" 點\n依實際可驗證消耗結算，拒絕或逾時仍可能計費。確認送出？");
  const mediaExecute=async(kind,body,quote,signal)=>{
    const requestId=crypto.randomUUID();
    try{return await mediaRequest(kind==="vision"?"/media/vision":kind==="speech_generation"?"/media/speech":"/media/generate",{
      ...body,request_id:requestId,quote_id:quote.quote_id,confirmed_max_microusd:quote.max_microusd
    },signal);}
    catch(error){
      if(error?.code==="BAO_HOSTED_MEDIA_ERROR")throw error;
      const safe=new Error("本次"+(kind==="speech_generation"?"語音":"圖片")+"請求已停止等待，供應商仍可能收費。請先核對費用，勿重複送出。（請求 "+requestId+"）");
      safe.code="BAO_HOSTED_MEDIA_ERROR";throw safe;
    }
  };
  const isAccountConnection = config => isEndpoint(config?.baseUrl) && Boolean(hostedProviderFor(config?.model));
  const isPilot = config => config?.type === PROVIDER || config?.route === PROVIDER || isAccountConnection(config);
  const isAccountReady = config => validAccountSession() && isAccountConnection(config);
  const prepareAccountConfig = config => {
    if (!config || !isAccountReady(config)) return false;
    config.type = PROVIDER;
    config.route = PROVIDER;
    config.protocol = "openai";
    config.key = accountSentinel;
    return true;
  };
  const providerBlockReasons = new Set(["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY", "CONTENT_FILTER"]);
  const providerBlockedStage = data => ["input", "output"].includes(data?.blocked_stage) ? data.blocked_stage : "";
  const emptyTextMessage = (name, data) => {
    const reason = String(data?.finish_reason || "").trim().toUpperCase();
    const blockedStage = providerBlockedStage(data);
    if (data?.response_shape === "thought_only" && data?.failure_type !== "policy_block") {
      return `${name} 僅回傳思考內容、沒有可顯示正文（原因：${reason || '未提供'}）。請回報診斷編號，並可在記憶設定改用其他整理模型；不要連續重送相同請求。`;
    }
    if (data?.failure_type === "output_truncated" || /^(?:MAX_TOKENS|LENGTH|MAX_OUTPUT_TOKENS|MAX_COMPLETION_TOKENS)$/.test(reason)) {
      return `${name} 未產生文字（原因：${reason}）。本次輸出預算可能不足，請提高「回覆輸出上限」後重試。`;
    }
    if (data?.failure_type === "policy_block" || providerBlockReasons.has(reason)) {
      if (blockedStage === "input") {
        return `${name} 未接受本次內容（原因：${reason}；階段：輸入內容）。Google 在讀取本次故事脈絡時停止請求；可修改最近內容或故事脈絡後重新生成。`;
      }
      if (blockedStage === "output") {
        return `${name} 中止本次生成（原因：${reason}；階段：生成輸出）。請求已送達供應商；可重新生成，或調整近期劇情。`;
      }
      return `${name} 在供應商端停止本次生成（原因：${reason}）。可重新生成或調整本次內容。`;
    }
    if (data?.response_shape === "no_candidates") {
      return `${name} 的上游回應沒有候選文字（原因：${reason || "未提供"}）。請回報診斷編號；這不代表已超過上下文上限。`;
    }
    if (reason) {
      return `${name} 已回應，但沒有可顯示文字（原因：${reason}）。若持續發生，請回報診斷編號。`;
    }
    return `${name} 已回應，但沒有可顯示文字。請先重新生成；若持續發生，再回報診斷編號。`;
  };

  const ensurePresets = () => {
    if (!Array.isArray(App.modelPresets) || !App.modelPresets.length) return false;
    for (const preset of hostedPresets()) {
      if (!App.modelPresets.some(p => p.provider === PROVIDER && p.model === preset.model)) App.modelPresets.push(preset);
    }
    const types = document.getElementById("api-type");
    if (types && !types.querySelector(`option[value="${PROVIDER}"]`)) {
      const option = document.createElement("option");
      option.value = PROVIDER;
      option.textContent = "夜灣燈火";
      types.appendChild(option);
    }
    return true;
  };
  const originalPopulate = App.populateAPIControls;
  App.populateAPIControls = function(...args) {
    ensurePresets();
    return originalPopulate.apply(this, args);
  };
  const setFieldLabel = (field, label) => {
    const parent = field?.closest("label");
    if (parent?.firstChild?.nodeType === 3) parent.firstChild.nodeValue = label;
  };
  const setLabelHidden = (field, hidden) => {
    const label = field?.closest?.("label");
    if (label) label.hidden = Boolean(hidden);
  };
  const refreshBuilderFields = enabled => {
    const loggedIn = validAccountSession();
    setLabelHidden(document.getElementById("model-id"), enabled);
    setLabelHidden(document.getElementById("base-url"), enabled);
    setLabelHidden(document.getElementById("api-key"), enabled && loggedIn);
  };
  const selectedPilotModel = () => {
    const select = document.getElementById("model-select");
    const preset = App.getSelectedPreset?.() || App.modelPresets?.[Number(select?.value)];
    return preset?.provider === PROVIDER ? preset.model : null;
  };
  const pilotHint = model => {
    if (validAccountSession()) {
      const route = hostedProviderFor(model) === "openrouter" ? "OpenRouter" : "Google Gemini";
      return `已登入夜灣。這個模型會由夜灣代為連接 ${route}，不需要自己的連線金鑰；成功生成會依實際使用量消耗燈火。故事內容不會寫入帳號資料庫。`;
    }
    return "請先點上方「夜灣帳號」使用邀請碼註冊或登入。夜灣燈火僅供登入帳號使用。";
  };
  const refreshBuilder = () => {
    const enabled = document.getElementById("api-type")?.value === PROVIDER;
    const keyField = document.getElementById("api-key");
    const loggedIn = validAccountSession();
    setFieldLabel(keyField, enabled ? "YoruBay 帳號" : "連線金鑰（API Key）");
    if (keyField) {
      if (enabled && loggedIn) {
        keyField.value = accountSentinel;
        keyField.readOnly = true;
        keyField.placeholder = "已使用目前登入的 YoruBay 帳號";
      } else {
        if (keyField.value === accountSentinel) keyField.value = "";
        keyField.readOnly = enabled;
        keyField.placeholder = enabled ? "請先登入 YoruBay 帳號" : "貼上自己的 API Key";
      }
    }
    const hint = document.getElementById("api-hint");
    if (enabled && hint) hint.textContent = pilotHint(selectedPilotModel());
    const badge = document.getElementById("api-protocol-badge");
    if (enabled && badge) badge.textContent = "夜灣燈火";
    refreshBuilderFields(enabled);
  };
  const originalSync = App.syncSelectedPreset;
  App.syncSelectedPreset = function(...args) {
    const result = originalSync.apply(this, args);
    refreshBuilder();
    return result;
  };

  const hostedCreditsWrapper = async (next, config, messages, ...rest) => {
    const chatUsage = window.Chat;
    const usageContext = chatUsage?.captureUsageContext?.();
    const storyConfig = App?.config;
    if (!isPilot(config)) {
      const main = App.config?.api;
      if (isPilot(main) && main.key && config?.key === main.key && !isEndpoint(config?.baseUrl)) {
        throw new Error("輔助模型使用不同服務商時，必須另外填入自己的 API Key；不可沿用 YoruBay 帳號 Session。");
      }
      return next(config, messages, ...rest);
    }
    const upstreamProvider = hostedProviderFor(config.model);
    if (!isEndpoint(config.baseUrl) || !upstreamProvider) {
      throw new Error("夜灣燈火目前僅支援已開放模型及固定連線路線。請重新選擇模型預設。");
    }
    const token = accountToken();
    const legacySession = /^yb_s_[A-Za-z0-9_-]{30,}$/.test(token);
    if (!legacySession && !accountCookieHint()) throw new Error("請先登入夜灣帳號。舊版 bao_ 玩家金鑰已停止用於夜灣燈火。");
    if (!Array.isArray(messages) || !messages.length || messages.some(m => !m || typeof m !== "object")) {
      throw new Error("本次訊息格式無效；故事不會刪除。");
    }
    const hasImage=messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p?.type==='image_url'));
    if(hasImage){
      if(!config.__storyImageTicket || config.__memoryTask || config.__stateTask || config.__auxiliaryTask || config.__storyTool || config.__connectionTest)throw new Error('只有本輪玩家圖片可以使用燈火讀圖。');
      const maxOutput=Math.max(1,Math.min(8192,Math.floor(Number(config.maxOutputTokens)||6144)));
      const body={provider:upstreamProvider,model:config.model,messages,request_kind:'chat',max_output_tokens:maxOutput,
        ...(upstreamProvider==='openrouter'?{session_id:hostedSessionId('chat')}:{})};
      const signal=config.signal||API.activeSignal;
      const owner=window.GameState?.current;
      const quote=await mediaQuote('vision',body,signal);
      if(signal?.aborted || App.config!==storyConfig || window.GameState?.current!==owner || !confirmMedia(quote))throw new Error('已取消圖片請求，未呼叫模型。');
      const data=await mediaExecute('vision',body,quote,signal);
      if(typeof data.content!=='string'||!data.content.trim())throw new Error('未收到圖片回覆，請先核對消耗紀錄。');
      const result={text:data.content,provider:data.provider,model:data.model,finishReason:data.finish_reason||null,
        usage:API.normalizeUsage({},'openai'),credits:{...data.usage,request_id:data.request_id}};
      chatUsage?.recordRequestUsage?.(config,result,usageContext);return result;
    }
    let cleaned = cleanMessages(messages);
    if (!messageFormatValid(cleaned)) {
      throw new Error("本次內容包含無法安全送出的訊息格式或單則內容過大；故事不會刪除。");
    }
    cleaned = await adaptHostedContext(config, cleaned);
    const recoveryReason = lastContextBudget?.stopReason ? `整理狀態：${lastContextBudget.stopReason}\n` : "";
    if (!basicMessagesValid(cleaned)) {
      throw new Error(recoveryReason + "本次送出的上下文仍超過 100 則訊息或單則 80,000 字元的限制。智慧記憶會先嘗試整理；若仍超限，請確認摘要是否成功，或使用記憶工作台整理。完整故事紀錄不會刪除。");
    }
    const hostedBytes = promptBytes(cleaned);
    if (hostedBytes > HOSTED_HARD_PROMPT_BYTES) {
      if (App.config?.memory?.mode === "smart") {
        throw new Error(recoveryReason + `本次送出內容仍過大（約 ${Math.ceil(hostedBytes / 1000)} KB，上限 192 KB）。夜灣已嘗試分批整理較早故事脈絡，剩餘內容仍超過安全上限。` + "故事不會刪除；請開啟「記憶 → 記憶狀態」查看失敗原因，並使用「重試自動記憶整理」。若摘要成功後仍超限，請回報作品設定過大，或改用自己的 API Key。");
      }
      throw new Error("本次送出內容過大，而且目前不是智慧記憶模式。切換智慧記憶可讓 夜灣 自動整理較早脈絡，或改用自己的 API Key；故事不會刪除。");
    }
    const kind = config.__memoryTask ? "summary" : config.__stateTask ? "status" : "chat";
    const sessionId = upstreamProvider === "openrouter" ? hostedSessionId(kind) : "";
    const requested = Number(config.maxOutputTokens || (config.__connectionTest ? 16 : 6144));
    // Keep YoruBay frontend and Worker ceilings aligned. Auxiliary tasks still
    // pass their own smaller maxOutputTokens values, so this is only a hard cap.
    const outputCap = kind === 'summary' && upstreamProvider === 'gemini' ? 16384 : 8192;
    const maxOutput = Number.isFinite(requested) ? Math.max(1, Math.min(outputCap, Math.floor(requested))) : Math.min(6144, outputCap);
    const responseFormat = upstreamProvider === "gemini" ? API.memoryResponseFormat?.(config) : undefined;
    const task = API.requestTask?.(config);
    const streaming = config.stream === true && typeof config.onDelta === "function" &&
      kind === "chat" && ["story", "regenerate", "rewrite"].includes(task);
    let response;
    try {
      const headers = { "Content-Type": "application/json" };
      if (legacySession) headers.Authorization = `Bearer ${token}`;
      API.observeRequest?.(config, 'attempt', { transport: 'hosted' });
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers,
        credentials: legacySession ? "omit" : "include",
        body: JSON.stringify({
          provider: upstreamProvider,
          model: config.model,
          request_kind: kind,
          request_task: task,
          ...(streaming ? { stream: true } : {}),
          messages: cleaned,
          max_output_tokens: maxOutput,
          ...(responseFormat ? { response_format: responseFormat } : {}),
          ...(sessionId ? { session_id: sessionId } : {})
        }),
        signal: config.signal || API.activeSignal
      });
      API.observeRequest?.(config, 'http', { status: response.status });
    } catch (error) { API.observeRequest?.(config, 'network', { aborted: error?.name === 'AbortError' }); throw API.networkError(error); }
    let data;
    let status = response.status;
    if (streaming && response.ok && API.isEventStream(response)) {
      let fullText = "";
      let final;
      await API.readSSE(response, ({ event, data: raw }) => {
        if (final || !["delta", "result"].includes(event)) return;
        const payload = API.parseStreamJSON(raw, "夜灣燈火");
        if (event === "delta" && typeof payload === "string") {
          fullText += payload;
          config.onDelta(payload, fullText);
        } else if (event === "result" && payload && Number.isInteger(payload.status) &&
          payload.status >= 200 && payload.status <= 599 && payload.body &&
          typeof payload.body === "object") {
          final = payload;
        }
      });
      API.assertStreamComplete(final, "夜灣燈火");
      ({ status, body: data } = final);
    } else {
      try { data = await response.json(); }
      catch { throw new Error(`夜灣後端回傳了無法解析的內容（HTTP ${status}）。`); }
    }
    if (status < 200 || status >= 300) {
      if (status === 401 && data?.error === "unauthorized") clearAccountSessionHint();
      // Only a server-reported direct route identifies the actual provider.
      // The model catalog describes defaults; an admin override can change them.
      const name = data?.route === "direct_openrouter" ? "OpenRouter"
        : data?.route === "direct_gemini" ? "Google Gemini"
        : data?.route === "direct_anthropic" ? "Anthropic" : "夜灣模型服務";
      const rateLimitScope = ["rate", "quota", "provider", "unknown"].includes(data?.rate_limit_scope)
        ? data.rate_limit_scope : "unknown";
      const rateLimitMessage = rateLimitScope === "quota"
        ? `${name} 回報 API 配額、預算或帳戶限制，與你的夜灣燈火餘額無關。`
        : rateLimitScope === "rate"
          ? `${name} 暫時要求降低請求速率，與你的夜灣燈火餘額無關。`
          : rateLimitScope === "provider"
            ? `${name} 的上游供應商目前限流或容量不足，與你的夜灣燈火餘額無關。`
            : `${name} 回報速率或配額限制，與你的夜灣燈火餘額無關。`;
      const errors = {
        hosted_stream_failed: "夜灣燈火的串流中途結束，請先確認消耗紀錄。",
        unauthorized: "登入已失效，請重新登入夜灣帳號。",
        insufficient_credits: "舊版測試額度不足，請向管理員補充額度。",
        insufficient_wallet_balance: "夜灣燈火不足，請添燈後再試。",
        insufficient_wallet_balance_for_summary: "可用燈火不足以預留完整摘要輸出額度，本次尚未呼叫模型。可改用較便宜的記憶整理模型，或補充燈火後再試；完整故事仍保留。",
        wallet_disabled: "這個帳號的夜灣燈火功能已停用，請聯絡管理員。",
        daily_limit_or_insufficient_balance: "後端仍在使用舊的每日次數限制；請管理員更新 Worker。",
        insufficient_balance: "玩家測試額度不足，請管理員更新 Worker。",
        invalid_request_or_model_not_allowed: "模型未開放或故事內容不符合測試版限制；請確認 Worker 的 MODELS_JSON 已包含此模型。",
        invalid_max_output_tokens: "本次輸出上限超過後端設定，請管理員更新 Worker。",
        request_too_large: "本次故事內容超過後端大小限制。",
        relay_request_too_large: "夜灣 AWS 中繼拒絕了這個過大的請求（HTTP 413）。這是請求大小限制，不是內容審查。",
        provider_request_too_large: `${name} 拒絕了這個過大的請求（HTTP 413）。這是請求大小限制，不是內容審查。`,
        provider_rate_limited: rateLimitMessage,
        provider_usage_unverified: data?.billing_refunded
          ? `夜灣與 ${name} 的連線結果無法完整確認；本次預留燈火已全數退回，請重新生成。`
          : `夜灣暫時無法確認 ${name} 的本次使用量；請稍後重試。若燈火餘額異常，請回報診斷編號。`,
        provider_empty_text: emptyTextMessage(name, data),
        provider_http_error: [401, 403].includes(Number(data?.upstream_http_status))
          ? `夜灣模型服務驗證或授權失敗（HTTP ${data.upstream_http_status}）。請向管理員回報診斷編號，無須填寫自己的 API Key。`
          : Number(data?.upstream_http_status) >= 500
          ? `夜灣連線鏈路暫時異常（HTTP ${data.upstream_http_status}）。可能是中轉或供應商服務暫時故障，請稍後重試。`
          : `${name} 拒絕本次請求${data?.upstream_http_status ? `（HTTP ${data.upstream_http_status}）` : ""}。`,
        provider_network_error: `夜灣 後端連到 ${name} 時發生網路或逾時問題。`,
        provider_invalid_json: `${name} 回覆無法解析，請向管理員回報。`,
        provider_not_configured: "夜灣 後端尚未設定此模型金鑰。",
        provider_request_failed: `${name} 暫時無法回覆；請管理員檢查上游服務及配額。`,
        google_bad_request_region: "Google Gemini 回報目前請求來源區域不受支援。",
        google_bad_request_billing: "Google Gemini 回報此專案的付費／Billing 條件尚未滿足。",
        google_bad_request_model_not_allowed: "Gemini 模型請求遭拒：可能是中繼模型允許清單或上游模型支援限制，請向管理員回報診斷編號以確認。",
        google_bad_request_model_unavailable: "Google Gemini 回報此模型不存在、不可用或已停用。",
        google_bad_request_permission: "Google Gemini 回報目前 API 專案沒有使用此模型的權限。",
        google_bad_request_api_key: "Google Gemini 回報 API Key 或驗證設定有問題。",
        google_bad_request_generation_config: "Google Gemini 不接受目前的生成參數設定。",
        google_bad_request_system_instruction: "Google Gemini 不接受目前的 system instruction 格式。",
        google_bad_request_message_format: "Google Gemini 不接受目前的對話訊息格式。",
        google_bad_request_context_limit: "本次內容超過 Google Gemini 可接受的上下文或請求大小。",
        google_bad_request_invalid_argument: "Google Gemini 回報請求參數無效。",
        google_bad_request_precondition: "Google Gemini 回報目前專案或模型尚未滿足必要條件。",
        google_bad_request_quota: "Google Gemini 回報供應商配額不足或已達限制。",
        google_bad_request_unavailable: "Google Gemini 目前暫時不可用。",
        google_bad_request_thought_signature: "Google Gemini 回報 thought signature 格式不符合要求。",
        google_bad_request_invalid_error_payload: "AWS Gemini 中繼回傳了無法辨識的錯誤格式，請管理員檢查 Relay 日誌。",
        origin_not_allowed: "目前網站網址不在 Worker 的允許來源清單。"
      };
      const detail = errors[data?.error] || `夜灣 後端錯誤（HTTP ${status}；${String(data?.error || 'unknown').slice(0, 80)}）。`;
      const diagnosticId = /^[0-9a-f-]{36}$/.test(data?.request_id || '') ? `（診斷編號：${data.request_id}）` : '';
      const googleStatus = ['INVALID_ARGUMENT', 'FAILED_PRECONDITION', 'PERMISSION_DENIED', 'UNAUTHENTICATED',
        'RESOURCE_EXHAUSTED', 'NOT_FOUND', 'UNAVAILABLE'].includes(data?.provider_status)
        ? `（供應商：${data.provider_status}）` : '';
      const isSizeFailure = data?.error === 'relay_request_too_large' || data?.error === 'provider_request_too_large';
      const routeLabel = data?.route === 'aws_relay'
        ? '夜灣 AWS 中繼'
        : data?.route === 'direct_openrouter'
          ? 'OpenRouter 直連'
          : data?.route === 'direct_anthropic'
            ? 'Anthropic 直連'
            : '';
      const requestBytes = Number.isInteger(data?.request_bytes) && data.request_bytes > 0 ? data.request_bytes : 0;
      const sizeDiagnostic = isSizeFailure && (routeLabel || requestBytes)
        ? `（${[routeLabel ? `路徑：${routeLabel}` : '', requestBytes ? `送出大小：約 ${(requestBytes / 1024).toFixed(1)} KB` : ''].filter(Boolean).join('；')}）`
        : '';
      const retryAfterSeconds = Number.isInteger(data?.retry_after_seconds) && data.retry_after_seconds > 0
        ? Math.min(3600, data.retry_after_seconds) : 0;
      const rateDiagnostic = data?.error === 'provider_rate_limited' && (routeLabel || retryAfterSeconds)
        ? `（${[routeLabel ? `路徑：${routeLabel}` : '', retryAfterSeconds ? `建議 ${retryAfterSeconds} 秒後再試` : ''].filter(Boolean).join('；')}）`
        : '';
      const elapsedMs = Number.isInteger(data?.elapsed_ms) && data.elapsed_ms >= 0
        ? Math.min(600000, data.elapsed_ms) : 0;
      const timeoutMs = Number.isInteger(data?.timeout_ms) && data.timeout_ms > 0
        ? Math.min(600000, data.timeout_ms) : 0;
      const transportFailure = ['timeout', 'network'].includes(data?.transport_failure)
        ? data.transport_failure : '';
      const transportDiagnostic = data?.error === 'provider_usage_unverified' &&
        (routeLabel || requestBytes || elapsedMs || timeoutMs || transportFailure)
        ? `（${[
            routeLabel ? `路徑：${routeLabel}` : '',
            requestBytes ? `送出大小：約 ${(requestBytes / 1024).toFixed(1)} KB` : '',
            elapsedMs ? `約 ${(elapsedMs / 1000).toFixed(1)} 秒後中斷` : '',
            transportFailure === 'timeout' ? '判定：逾時' : transportFailure === 'network' ? '判定：網路中斷' : '',
            timeoutMs ? `截止：${(timeoutMs / 1000).toFixed(0)} 秒` : ''
          ].filter(Boolean).join('；')}）`
        : '';
      const isUpstreamServerError = data?.error === 'provider_http_error' &&
        Number(data?.upstream_http_status) >= 500;
      const upstreamTiming = isUpstreamServerError
        ? `（${[
            routeLabel ? `路徑：${routeLabel}` : '',
            requestBytes ? `送出大小：約 ${(requestBytes / 1024).toFixed(1)} KB` : '',
            Number.isInteger(data?.elapsed_ms) && data.elapsed_ms >= 0
              ? `約 ${(data.elapsed_ms / 1000).toFixed(1)} 秒後收到 HTTP 錯誤` : '',
            timeoutMs ? `Worker 逾時設定：${(timeoutMs / 1000).toFixed(0)} 秒` : ''
          ].filter(Boolean).join('；')}）`
        : '';
      const diagnosticDetail = data?.failure_type === "policy_block" && data?.error !== "provider_empty_text"
        ? `${name} 回報內容政策阻擋。`
        : data?.failure_type === "provider_refusal" ? `${name} 回報模型拒絕回覆。` : detail;
      const upstreamError = new Error(`${diagnosticDetail}${upstreamTiming}${transportDiagnostic}${sizeDiagnostic}${rateDiagnostic}${googleStatus}${diagnosticId}`);
      const finishReason = String(data?.finish_reason || "").trim().toUpperCase();
      const blockReason = data?.prompt_block_reason || null;
      const isBlocked = data?.failure_type === "policy_block" || (data?.error === "provider_empty_text" && providerBlockReasons.has(finishReason));
      if (isBlocked) {
        upstreamError.code = "BAO_PROVIDER_BLOCKED";
        upstreamError.blockedStage = providerBlockedStage(data) || null;
      } else if (data?.error === "provider_empty_text") upstreamError.code = "BAO_PROVIDER_EMPTY";
      Object.assign(upstreamError, {
        provider: data?.provider || upstreamProvider,
        model: data?.model || config.model,
        finishReason: finishReason || null,
        candidateFinishReason: data?.candidate_finish_reason ?? (blockReason ? null : finishReason || null),
        blockReason,
        providerErrorType: data?.failure_type === "provider_refusal" ? "refusal" : null,
        promptSafetyRatings: data?.safety_ratings?.prompt,
        safetyRatings: data?.safety_ratings?.candidate,
        usage: { input_tokens: data?.observed_input_tokens ?? null }
      });
      throw upstreamError;
    }
    if (typeof data?.content !== "string" || !data.content.trim()) throw new Error("夜灣模型服務沒有回傳可顯示的文字內容。");
    const input = Number.isInteger(data.usage?.input_tokens) ? data.usage.input_tokens : null;
    const output = Number.isInteger(data.usage?.output_tokens) ? data.usage.output_tokens : null;
    const cached = Number.isInteger(data.usage?.cached_tokens) ? data.usage.cached_tokens : null;
    const cacheWrite = Number.isInteger(data.usage?.cache_write_tokens) ? data.usage.cache_write_tokens : null;
    const result = {
      text: data.content,
      provider: data.provider || upstreamProvider,
      model: data.model || config.model,
      finishReason: data.finish_reason || null,
      outputBudget: {
        requested: Number.isInteger(data.usage?.requested_max_output_tokens) ? data.usage.requested_max_output_tokens : maxOutput,
        effective: Number.isInteger(data.usage?.effective_max_output_tokens) ? data.usage.effective_max_output_tokens : null,
        source: 'hosted-worker'
      },
      usage: API.normalizeUsage({
        input_tokens: input,
        output_tokens: output,
        reasoning_tokens: data.usage?.reasoning_tokens ?? null,
        cached_tokens: cached,
        cache_write_tokens: cacheWrite,
        new_input_tokens: input != null && cached != null ? Math.max(0, input - cached) : null,
        total_tokens: input != null && output != null ? input + output : null
      }, "openai"),
      credits: {
        charged_credits: data.usage?.charged_credits ?? null,
        charged_usd: data.usage?.charged_usd ?? null,
        charged_microusd: data.usage?.charged_microusd ?? null,
        wallet_balance_usd: data.usage?.wallet_balance_usd ?? null,
        request_id: data.request_id,
        provider_cost_usd: data.usage?.provider_cost_usd ?? null,
        actual_cost_usd: data.usage?.actual_cost_usd ?? null,
        reasoning_tokens: data.usage?.reasoning_tokens ?? null,
        billing_mode: data.usage?.billing_mode ?? null,
        settlement_status: data.usage?.settlement_status ?? null
      }
    };
    // This route bypasses the base API transport, so account usage here as well.
    // recordRequestUsage is idempotent: an outer wrapper may safely see the same result.
    if (!config.__connectionTest && chatUsage) {
      chatUsage.recordRequestUsage?.(config, result, usageContext);
      if (!chatUsage.isUsageContextCurrent || chatUsage.isUsageContextCurrent(usageContext)) {
        chatUsage.renderUsage?.(result.usage || {});
        if (!config.__memoryTask && !config.__stateTask && !config.__auxiliaryTask && !config.__storyTool) {
          chatUsage.recordStoryUsage?.(result.usage || {}, storyConfig);
        }
      }
    }
    return result;
  };

  if (typeof API.wrapSend === "function") {
    API.wrapSend("credits-pilot:hosted-transport", hostedCreditsWrapper);
  } else {
    // Compatibility fallback for a mixed-cache page where credits-pilot is newer than api.js.
    const originalSend = API.send.bind(API);
    API.send = (config, messages, ...rest) => hostedCreditsWrapper(originalSend, config, messages, ...rest);
  }

  const refreshDialog = backdrop => {
    // The mode-aware picker owns its filtered indices and credential fields.
    // Keep the old adapter only for mixed-cache pages with the previous picker.
    if (backdrop.querySelector('select[name="connectionMode"]')) return;
    const preset = backdrop.querySelector('select[name="preset"]');
    const modelField = backdrop.querySelector('input[name="model"]');
    const baseUrlField = backdrop.querySelector('input[name="baseUrl"]');
    const protocolField = backdrop.querySelector('select[name="protocol"]');
    const key = backdrop.querySelector('input[name="key"]');
    let selected = App.modelPresets?.[Number(preset?.value)];

    if ((!selected || preset?.value === "custom") && isEndpoint(baseUrlField?.value) && hostedProviderFor(modelField?.value)) {
      const walletIndex = App.modelPresets?.findIndex(p => p.provider === PROVIDER && p.model === modelField.value);
      if (Number.isInteger(walletIndex) && walletIndex >= 0) {
        preset.value = String(walletIndex);
        selected = App.modelPresets[walletIndex];
        protocolField.value = selected.protocol || "openai";
        modelField.value = selected.model || "";
        baseUrlField.value = selected.base_url || "";
      }
    }

    const pilot = selected?.provider === PROVIDER && preset?.value !== "custom";
    const loggedIn = validAccountSession();
    if (pilot) {
      protocolField.value = selected.protocol || "openai";
      modelField.value = selected.model || "";
      baseUrlField.value = selected.base_url || "";
    }
    setFieldLabel(key, pilot ? "YoruBay 帳號" : "連線金鑰（API Key）");
    if (key) {
      if (pilot && loggedIn) {
        key.value = accountSentinel;
        key.readOnly = true;
        key.placeholder = "已使用目前登入的 YoruBay 帳號";
      } else {
        if (key.value === accountSentinel) key.value = "";
        key.readOnly = pilot;
        key.placeholder = pilot ? "請先登入 YoruBay 帳號" : "貼上自己的 API Key";
      }
    }

    setLabelHidden(protocolField, pilot);
    setLabelHidden(modelField, pilot);
    setLabelHidden(baseUrlField, pilot);
    setLabelHidden(key, pilot && loggedIn);

    const hint = backdrop.querySelector(".bao-chat-api-hint");
    if (pilot && hint) hint.textContent = pilotHint(selected.model);
    else if (hint) hint.textContent = "連線金鑰（API Key）只保留在目前開啟的頁面記憶體，不寫入故事存檔或備份。更換 AI 服務商或連線網址時，必須輸入新的金鑰。";
  };
  const watchDialog = () => {
    const observer = new MutationObserver(mutations => {
      for (const mutation of mutations) for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        const backdrop = node.id === "bao-chat-api-backdrop" ? node : node.querySelector?.("#bao-chat-api-backdrop");
        if (!backdrop || backdrop.dataset.creditsPilotReady) continue;
        backdrop.dataset.creditsPilotReady = "true";
        backdrop.querySelector('select[name="preset"]')?.addEventListener("change", () => refreshDialog(backdrop));
        refreshDialog(backdrop);
      }
    });
    observer.observe(document.body, { childList: true });
  };
  const init = () => {
    ensurePresets();
    refreshBuilder();
    const type = document.getElementById("api-type");
    const key = document.getElementById("api-key");
    type?.addEventListener("change", () => { if (key && key.value !== accountSentinel) key.value = ""; }, true);
    type?.addEventListener("change", refreshBuilder);
    watchDialog();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  window.BAOCreditsPilot = Object.freeze({
    endpoint: ENDPOINT,
    provider: PROVIDER,
    get models() { return hostedModels(); },
    isAccountConnection,
    isAccountReady,
    prepareAccountConfig,
    mediaQuote,confirmMedia,mediaExecute,connectRealtimeCall,readAccountProfile,hasAccountSession:validAccountSession,refreshMediaAccess,hostedVisionAvailable,hostedImageModels,hostedSpeechModels,
    contextBudget: () => lastContextBudget ? { ...lastContextBudget } : null
  });
})();

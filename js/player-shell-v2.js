/* BAO/LAB Player 2.0 shell.
   Player-facing navigation only: do not move story data, API keys or engine state. */
(() => {
  "use strict";
  if (window.BAOPlayerShellV2 || !window.App) return;

  const LEGACY_ACCOUNT_SESSION_KEY = "yorubay:session";
  const ACCOUNT_SESSION_HINT_KEY = "yorubay:session:active";
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const validAccountSession = () => {
    try {
      const legacy = String(localStorage.getItem(LEGACY_ACCOUNT_SESSION_KEY) || "").trim();
      return /^yb_s_[A-Za-z0-9_-]{30,}$/.test(legacy) || localStorage.getItem(ACCOUNT_SESSION_HINT_KEY) === "1";
    } catch (_) {
      return false;
    }
  };
  const plainText = value => {
    const node = document.createElement("template");
    node.innerHTML = String(value || "");
    return String(node.content.textContent || "").replace(/\s+/g, " ").trim();
  };

  const ensureStyles = () => {
    if (document.querySelector('link[href^="css/player-shell-v2.css"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "css/player-shell-v2.css?v=16";
    document.head.appendChild(link);
  };

  const waitFor = async getter => {
    for (let i = 0; i < 12; i++) {
      const value = getter();
      if (value) return value;
      await wait(100);
    }
    return null;
  };

  let personalLaunchEpoch = 0;
  const personalTrigger = event => {
    const target = event?.currentTarget;
    return target?.matches?.("#me-view .bao-personal-app") ? target : null;
  };
  const focusPersonal = trigger => {
    if (trigger?.isConnected && trigger.closest("#me-view.active") && trigger.getClientRects().length) {
      trigger.focus({ preventScroll: true });
    }
  };
  // A slow module must not open a stale overlay after navigation or a newer
  // launcher action. Keep the existing non-personal entry behavior unchanged.
  const launchPersonal = async (event, getter, invoke, missing) => {
    const trigger = personalTrigger(event);
    const epoch = trigger ? ++personalLaunchEpoch : null;
    const target = await waitFor(getter);
    if (trigger && (epoch !== personalLaunchEpoch || !trigger.closest("#me-view.active"))) return;
    if (target) return invoke(target, trigger);
    alert(missing);
  };
  const openStoryLibrary = event => launchPersonal(event, () => window.BAOStoryTools?.openLibrary,
    (open, returnFocus) => open({ returnFocus }), "故事書庫仍在載入，請稍後再試。");
  const openPeople = event => launchPersonal(event, () => window.BAOStoryActors?.openLibrary,
    (open, returnFocus) => open("player", { returnFocus }), "人物庫仍在載入，請稍後再試。");
  const openDrive = event => launchPersonal(event, () => $("bao-drive-button"), (button, trigger) => {
    const panel = $("bao-drive-panel");
    if (panel?.open) return;
    button.click();
    if (trigger && panel?.open) panel.addEventListener("close", () => focusPersonal(trigger), { once: true });
  }, "跨裝置同步仍在載入，請稍後再試。");

  const resumeStory = () => {
    if (!window.Storage?.hasStory?.()) {
      App.showView("home");
      return;
    }
    if (typeof App.resumeSavedStory === "function") App.resumeSavedStory();
  };

  const syncAppearanceSummary = () => {
    const target = document.querySelector('[data-bao-experience-state]');
    if (!target) return;
    const prefs = window.YoruExperience?.get?.() || {};
    const theme = ({night:'夜港',mist:'月白',dawn:'晨霧',dusk:'暮霞',sunset:'夕燈'})[prefs.theme] || '夜港';
    const level = ({easy:'輕鬆',standard:'標準',pro:'專業'})[prefs.level] || '輕鬆';
    target.textContent = theme + ' · ' + level;
  };

  // Public notices are first-party Pages content, never story Phone messages.
  // Fetch only when opened, without credentials; read receipts stay on-device.
  const NOTICE_READ_KEY = "yorubay:public-notices-read-v1";
  const noticeRead = () => {
    try {
      const ids = JSON.parse(localStorage.getItem(NOTICE_READ_KEY) || "[]");
      return new Set(Array.isArray(ids) ? ids.filter(x => typeof x === "string").slice(-200) : []);
    } catch (_) { return new Set(); }
  };
  const normalizeNotices = data => {
    if (data?.version !== 1 || !Array.isArray(data.items) || data.items.length > 50) throw Error("invalid notice feed");
    const ids = new Set();
    return data.items.map(item => {
      if (!item || typeof item.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id) || ids.has(item.id)
        || typeof item.title !== "string" || !item.title.trim() || item.title.length > 120
        || typeof item.body !== "string" || !item.body.trim() || item.body.length > 4000
        || typeof item.publishedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(item.publishedAt)
        || !Number.isFinite(Date.parse(item.publishedAt))) throw Error("invalid notice");
      ids.add(item.id);
      return {id:item.id,title:item.title,body:item.body,publishedAt:item.publishedAt};
    }).filter(item=>Date.parse(item.publishedAt)<=Date.now()).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
  };
  const bindPublicNotices = section => {
    const launcher = section.querySelector('[data-bao-player-action="notices"]');
    const modal = $("bao-public-notices");
    window.BAOOfficialInbox?.mount(modal.querySelector("[data-official-inbox]"));
    const status = modal.querySelector("[data-notice-status]");
    const list = modal.querySelector("[data-notice-list]");
    let generation = 0, pending = null;
    const cancel = () => { generation++; pending?.abort(); pending = null; };
    const load = async () => {
      cancel();
      const mine = generation;
      const controller = new AbortController();
      pending = controller;
      list.replaceChildren();
      status.textContent = "正在載入公開公告…";
      const active = () => mine === generation && modal.open && section.classList.contains("active");
      try {
        const response = await fetch("https://api.yorubay.com/public/notices",{credentials:"omit",cache:"no-store",redirect:"error",signal:controller.signal});
        if (!response.ok) throw Error("notice fetch failed");
        const raw = await response.text();
        if(raw.length > 250000) throw Error("notice feed too large");
        const items = normalizeNotices(JSON.parse(raw));
        if (!active()) return;
        status.textContent = items.length ? "已讀狀態只留在這台裝置。" : "目前沒有公告。";
        for (const item of items) {
          const row = document.createElement("div");
          const title = document.createElement("dt"); title.textContent = item.title;
          const body = document.createElement("dd"); body.textContent = item.body; body.style.whiteSpace = "pre-wrap";
          const date = document.createElement("p"); date.textContent = new Date(item.publishedAt).toLocaleString("zh-TW");
          const button = document.createElement("button"); button.type = "button"; button.className = "secondary";
          const sync = () => {const read = noticeRead().has(item.id);button.textContent = read ? "已讀" : "標記已讀";button.disabled = read;};
          sync();
          button.onclick = () => {
            const read = noticeRead();
            read.add(item.id);
            try {localStorage.setItem(NOTICE_READ_KEY,JSON.stringify([...read].slice(-200)));sync();}
            catch (_) {status.textContent = "無法保存本機已讀狀態，請重試。";}
          };
          row.append(title,date,body,button);list.append(row);
        }
      } catch (_) {
        if (active()) status.textContent = "公告暫時無法載入，請重新整理公告。";
      } finally { if (mine===generation) pending=null; }
    };
    launcher.onclick = () => {
      if (!section.classList.contains("active") || modal.open) return;
      personalLaunchEpoch++;
      modal.querySelector("[data-official-inbox]")?.dispatchEvent(new Event("official-inbox-refresh"));
      modal.showModal();
      window.BAOBackNavigation?.track(modal, () => modal.close());
      modal.querySelector("[data-notice-close]").focus({preventScroll:true});
      void load();
    };
    modal.querySelector("[data-notice-reload]").onclick = () => {if(modal.open)void load();};
    modal.querySelector("[data-notice-close]").onclick = () => modal.close();
    modal.addEventListener("close",()=>{if(!modal.open){cancel();list.replaceChildren();focusPersonal(launcher);}});
  };

  const bindMeView = () => {
    const section = $("me-view");
    if (!section) return;
    window.BAOUsageSignals?.syncControls?.();

    section.querySelector('[data-bao-player-action="stories"]')?.addEventListener("click", openStoryLibrary);
    section.querySelector('[data-bao-player-action="resume"]')?.addEventListener("click", resumeStory);
    section.querySelector('[data-bao-player-action="drive"]')?.addEventListener("click", openDrive);
    section.querySelector('[data-bao-player-action="people"]')?.addEventListener("click", openPeople);
    const serviceLauncher = section.querySelector('[data-bao-player-action="services"]');
    const serviceDialog = $("bao-personal-services");
    bindPublicNotices(section);
    serviceLauncher?.addEventListener("click", () => {
      personalLaunchEpoch++;
      if (!section.classList.contains("active") || serviceDialog.open) return;
      const note = serviceDialog.querySelector(".bao-personal-services-note");
      const api = window.BAOChatAPISettings;
      note.textContent = api?.canUsePersonal?.() ? "本頁已有設定，可在新故事選用；尚未驗證連線。" :
        api?.hasPersonal?.() ? "本頁已有設定，尚未驗證；此連線仍須在故事內設定。" : "尚未在此驗證連線";
      renderMemberServices();
      serviceDialog.querySelector("[data-bao-stt-status]").textContent = window.BAOStoryVoice?.hasPersonalSTT?.()
        ? "已有自訂語音輸入設定，尚未驗證連線。" : "預設使用裝置語音輸入";
      const media = api?.personalMediaCapabilities?.() || {vision:"unavailable",audio:"unavailable"};
      const visionLabels = {unset:"尚未設定個人故事模型。",supported:"個人模型符合既有 Vision 規則；尚未驗證服務。",confirmed:"個人模型符合已確認的 Vision 路徑；尚未驗證服務。",unknown:"個人模型的 Vision 能力須在故事內確認。",unsupported:"個人模型不符合既有 Vision 支援規則。",protocol:"個人模型的協議尚未支援 Vision。",hosted:"此代管路徑目前不支援 Vision。",unavailable:"尚無法判斷個人模型的 Vision 能力。"};
      const audioLabels = {unset:"尚未設定個人故事模型。",eligible:"個人模型符合原生音訊路徑規則；仍須在故事內確認實際能力。",ineligible:"個人模型不符合既有原生音訊路徑規則。",unavailable:"尚無法判斷個人模型的原生音訊能力。"};
      serviceDialog.querySelector("[data-bao-vision-status]").textContent=visionLabels[media.vision]||visionLabels.unavailable;
      serviceDialog.querySelector("[data-bao-audio-status]").textContent=audioLabels[media.audio]||audioLabels.unavailable;
      serviceDialog.querySelector("[data-bao-ptt-status]").textContent=typeof (window.SpeechRecognition||window.webkitSpeechRecognition)==="function"
        ? "此瀏覽器提供語音辨識接口；尚未測試麥克風或服務。" : "此瀏覽器沒有語音辨識接口；可使用逐字稿。";
      serviceDialog.querySelector("[data-bao-realtime-status]").textContent=typeof window.RTCPeerConnection==="function"&&typeof navigator.mediaDevices?.getUserMedia==="function"
        ? "此瀏覽器提供即時通話所需接口；尚未驗證權限或服務。" : "此瀏覽器缺少即時通話所需接口；可使用輪流通話。";
      serviceDialog.querySelector("[data-bao-personal-realtime-status]").textContent=window.BAOStoryRealtimeCallUI?.hasPersonal?.()?"已有自備通話服務設定；接通時取得新授權。":"尚未設定自備即時通話服務。";
      serviceDialog.showModal();
      window.BAOBackNavigation?.track(serviceDialog, () => serviceDialog.close());
      serviceDialog.querySelector("[data-bao-services-close]").focus({ preventScroll: true });
    });
    const returnServices = () => { if (section.classList.contains("active") && !serviceDialog.open) serviceLauncher.click(); };
    serviceDialog.querySelector("[data-bao-personal-api]").addEventListener("click", () => {
      const editor = window.BAOChatAPISettings;
      if (!editor?.openPersonal) {
        serviceDialog.querySelector(".bao-personal-services-note").textContent = "模型設定仍在載入，請稍後再試。";
        return;
      }
      serviceDialog.close();
      editor.openPersonal(serviceLauncher, {returnTo:returnServices});
    });
    serviceDialog.querySelector("[data-bao-personal-image]").addEventListener("click", () => {
      const editor=window.BAOImageGeneration;
      if(!editor?.openPersonal){
        serviceDialog.querySelector("[data-bao-image-status]").textContent="圖片設定仍在載入，請稍後再試。";
        return;
      }
      serviceDialog.close();editor.openPersonal(serviceLauncher, {returnTo:returnServices});
    });
    serviceDialog.querySelector("[data-bao-personal-stt]").addEventListener("click", () => {
      const editor=window.BAOStoryVoice;
      if(!editor?.openPersonalSTT){
        serviceDialog.querySelector("[data-bao-stt-status]").textContent="語音設定仍在載入，請稍後再試。";return;
      }
      serviceDialog.close();editor.openPersonalSTT(serviceLauncher, {returnTo:returnServices});
    });
    serviceDialog.querySelector("[data-bao-personal-tts]").addEventListener("click", () => {
      const editor=window.BAOStoryVoice;
      if(!editor?.openPersonalTTS){
        serviceDialog.querySelector("[data-bao-tts-status]").textContent="語音設定仍在載入，請稍後再試。";return;
      }
      serviceDialog.close();editor.openPersonalTTS(serviceLauncher, {returnTo:returnServices});
    });
    serviceDialog.querySelector("[data-bao-personal-realtime]").addEventListener("click",()=>{
      const editor=window.BAOStoryRealtimeCallUI;
      if(!editor?.openPersonal){serviceDialog.querySelector("[data-bao-personal-realtime-status]").textContent="通話設定仍在載入，請稍後再試。";return;}
      serviceDialog.close();editor.openPersonal(serviceLauncher,{returnTo:returnServices});
    });
    serviceDialog.querySelector("[data-bao-media-library]").addEventListener("click", () => {
      if(!section.classList.contains("active")||!serviceDialog.open)return;
      serviceDialog.close();
      const epoch = ++personalLaunchEpoch;
      void waitFor(() => window.BAOStoryTools?.openLibrary).then(open => {
        if (epoch !== personalLaunchEpoch || !section.classList.contains("active")) return;
        if (open) open({returnFocus:serviceLauncher, returnTo:returnServices});
        else returnServices();
      });
    });
    serviceDialog.querySelector("[data-bao-services-close]").addEventListener("click", () => serviceDialog.close());
    serviceDialog.addEventListener("close", () => {
      if (!serviceDialog.open && !document.activeElement?.closest(".story-tools-backdrop")) {
        focusPersonal(serviceLauncher);
      }
    });
    section.querySelector('[data-bao-player-action="experience"]')?.addEventListener("click", () => {
      if (typeof window.YoruExperience?.open === 'function') window.YoruExperience.open();
      else document.getElementById("yoru-experience-open")?.click();
    });
    // Disclosure is presentation-only. Respect a player's manual choice until the page is rebuilt.
    const more = section.querySelector('[data-bao-player-more]');
    const syncMore = () => {
      if (more && more.dataset.userToggled !== 'true') {
        more.open = window.YoruExperience?.get?.().level === 'pro';
      }
    };
    more?.querySelector('summary')?.addEventListener('click', () => {
      more.dataset.userToggled = 'true';
    });
    window.addEventListener('yoru:experience-change', () => {
      syncAppearanceSummary();
      syncMore();
    });
    syncAppearanceSummary();
    syncMore();
    section.querySelector('[data-bao-player-action="explore"]')?.addEventListener("click", () => App.showView("explore"));
    section.querySelector('[data-bao-player-action="about"]')?.addEventListener("click", () => App.showView("about"));
    section.querySelector('[data-bao-player-action="install"]')?.addEventListener("click", () => window.YoruBayInstall?.open?.());

    const adultToggle = section.querySelector("[data-bao-adult-content-toggle]");
    const syncAdultContent = () => {
      const api = window.BAOContentPreferences;
      const enabled = Boolean(api?.isAdultContentEnabled?.());
      if (adultToggle) {
        adultToggle.checked = enabled;
        adultToggle.disabled = !api;
      }
      const state = section.querySelector("[data-bao-adult-content-state]");
      if (state) state.textContent = enabled
        ? "成人內容已顯示；作品區與成人 MOD 入口現在可見。"
        : "成人內容目前隱藏。";
    };
    adultToggle?.addEventListener("change", event => {
      const api = window.BAOContentPreferences;
      if (!api) {
        event.currentTarget.checked = false;
        return;
      }
      const requested = Boolean(event.currentTarget.checked);
      const changed = api.setAdultContentEnabled(requested, { confirmAge: true });
      if (!changed) event.currentTarget.checked = api.isAdultContentEnabled();
      syncAdultContent();
    });
    window.addEventListener("yorubay:content-preferences-changed", syncAdultContent);
    syncAdultContent();
    return section;
  };

  let membershipEpoch=0,memberProfile=null;
  const renderMemberServices=()=>{
    const dialog=$("bao-personal-services");if(!dialog)return;
    const profile=validAccountSession()?memberProfile:null;
    const active=profile?.membership?.active===true&&profile.hosted_media_available===true;
    const image=active&&Array.isArray(profile.hosted_image_models)&&profile.hosted_image_models.length>0;
    const voice=active&&Array.isArray(profile.hosted_speech_models)&&profile.hosted_speech_models.length>0;
    dialog.querySelector("[data-bao-image-status]").textContent=window.BAOImageGeneration?.hasPersonal?.()
      ? "已有圖片服務設定，可在故事中使用。":image?"會員可使用夜灣圖片，生成前確認燈火費用。":"可使用自己的圖片服務。";
    dialog.querySelector("[data-bao-tts-status]").textContent=window.BAOStoryVoice?.hasPersonalTTS?.()
      ? "已有自訂配音設定，尚未驗證連線。":voice?"會員可使用夜灣語音，生成前確認燈火費用。":"預設使用裝置聲線";
  };
  const refreshMembership=async()=>{
    const target=$("bao-player-membership"),epoch=++membershipEpoch;
    if(!target)return;
    const name=target.querySelector("[data-bao-member-name]"),founderLabel=target.querySelector("[data-bao-member-founder]"),status=target.querySelector("[data-bao-member-status]");
    const wallet=document.querySelector("#me-view [data-bao-wallet-summary]");
    memberProfile=null;renderMemberServices();
    target.hidden=true;name.textContent="";founderLabel.hidden=true;founderLabel.textContent="";status.textContent="";
    if(wallet)wallet.textContent="會員與燈火";
    if(!$("me-view")?.classList.contains("active")||!validAccountSession())return;
    target.hidden=false;status.textContent="正在確認會員身分…";
    const current=()=>epoch===membershipEpoch&&target.isConnected&&$("me-view")?.classList.contains("active")&&validAccountSession();
    try{
      const read=await waitFor(()=>window.BAOCreditsPilot?.readAccountProfile);
      if(!current())return;
      const profile=await read?.();
      if(!current())return;
      if(!profile){status.textContent="暫時無法確認會員身分";return;}
      memberProfile=profile;renderMemberServices();
      name.textContent=typeof profile.display_name==="string"?profile.display_name.trim():"";
      const founder=Number(profile.founder_number);
      if(Number.isInteger(founder)&&founder>=1&&founder<=100){
        founderLabel.textContent="創始會員 No. "+String(founder).padStart(3,"0");founderLabel.hidden=false;
      }
      if(profile.membership?.active===true){
        const expiry=new Date(profile.membership.expires_at);
        status.textContent="會員"+(Number.isFinite(expiry.getTime())&&profile.membership.expires_at?" · 有效至 "+expiry.toLocaleDateString("zh-TW",{timeZone:"Asia/Taipei"}):"");
      }else status.textContent=profile.membership?.active===false?"未具有效會員資格":"會員資格尚未確認";
      if(wallet&&profile.billing_mode==="cost_usd_v2"&&Number.isSafeInteger(profile.wallet_balance_microusd)&&profile.wallet_balance_microusd>=0)
        wallet.textContent=(profile.wallet_balance_microusd/1000).toLocaleString("zh-TW",{maximumFractionDigits:3})+" 燈火";
    }catch(_){if(current())status.textContent="暫時無法確認會員身分";}
  };
  let personalClockTimer=null;
  const refreshPersonalClock=()=>{
    const now=new Date(),clock=document.querySelector('[data-bao-personal-clock]'),date=document.querySelector('[data-bao-personal-date]');
    if(clock){clock.dateTime=now.toISOString();clock.textContent=new Intl.DateTimeFormat('zh-TW',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);}
    if(date)date.textContent=new Intl.DateTimeFormat('zh-TW',{month:'long',day:'numeric',weekday:'long'}).format(now);
  };
  const refreshMeView = () => {
    refreshPersonalClock();
    void refreshMembership();
    syncAppearanceSummary();
    const adultToggle = document.querySelector("[data-bao-adult-content-toggle]");
    const adultState = document.querySelector("[data-bao-adult-content-state]");
    const adultEnabled = Boolean(window.BAOContentPreferences?.isAdultContentEnabled?.());
    if (adultToggle) {
      adultToggle.checked = adultEnabled;
      adultToggle.disabled = !window.BAOContentPreferences;
    }
    if (adultState) adultState.textContent = adultEnabled
      ? "成人內容已顯示；作品區與成人 MOD 入口現在可見。"
      : "成人內容目前隱藏。";
    const account = $("bao-player-account-state");
    if (account) {
      account.textContent = validAccountSession()
        ? "已登入，也可使用自己的模型。"
        : "目前未登入。你仍可遊玩本機故事。";
    }

    const storyState = $("bao-player-story-state");
    const resume = document.querySelector('[data-bao-player-action="resume"]');
    const hasStory = Boolean(window.Storage?.hasStory?.());
    if (resume) resume.hidden = !hasStory;
    if (!storyState) return;
    if (!hasStory) {
      storyState.textContent = "這台裝置目前還沒有最近故事。";
      return;
    }

    const save = window.Storage?.loadStory?.();
    const messages = Array.isArray(save?.chat?.messages) ? save.chat.messages : [];
    const last = [...messages].reverse().find(message => String(message?.content || "").trim());
    const name = String(save?.characterName || save?.character?.name || "最近故事").trim();
    const fullPreview = plainText(last?.content);
    const preview = fullPreview.slice(0, 72);
    storyState.textContent = preview ? `${name} · ${preview}${fullPreview.length > 72 ? "…" : ""}` : `${name} · 可以從上次的位置繼續。`;
  };

  const declutterDesktopServices = () => {
    const nav = document.querySelector(".topbar nav");
    if (!nav) return;
    [
      'a[href="account.html"]',
      'a[href*="ko-fi.com"]',
      '[data-bao-regex-link]',
      '#bao-drive-button'
    ].forEach(selector => nav.querySelector(selector)?.setAttribute("hidden", ""));
  };

  const compactLocalTools = () => {
    const tools = document.querySelector("#explore-view .character-tools");
    if (!tools) return;
    // BAOGalleryFocus already owns the disclosure and preserves the existing
    // import/template handlers. Reuse that surface instead of nesting another drawer.
    const stale = document.getElementById("bao-local-tools");
    if (stale && stale.contains(tools)) {
      stale.parentNode?.insertBefore(tools, stale);
      stale.remove();
    }
    window.BAOGalleryFocus?.sync?.();
    const more = tools.querySelector(":scope > details.bao-gallery-more");
    if (!more) return;
    if (more.dataset.playerLabel !== "local-tools") more.dataset.playerLabel = "local-tools";
    const summary = more.querySelector(":scope > summary");
    if (summary && summary.dataset.baoPlayerStyled !== "yes") {
      summary.dataset.baoPlayerStyled = "yes";
      summary.innerHTML = '本機角色與匯入 <span>進階</span>';
      summary.setAttribute("aria-label", "展開本機角色匯入與管理工具");
    }
  };

  const applyExploreSearch = () => {
    const list = $("character-list");
    const input = $("bao-work-search");
    if (!list || !input) return;
    const query = input.value.trim().toLocaleLowerCase("zh-Hant");
    let visible = 0;
    list.querySelectorAll(".character-card").forEach(card => {
      const character = (App.characters || []).find(item => String(item?.id || "") === String(card.dataset.characterId || ""));
      const haystack = [
        card.textContent,
        character?.name,
        character?.title,
        character?.description,
        ...(Array.isArray(character?.tags) ? character.tags : [])
      ].filter(Boolean).join(" ").toLocaleLowerCase("zh-Hant");
      const matches = !query || haystack.includes(query);
      card.hidden = !matches;
      if (matches) visible += 1;
    });
    const count = $("bao-work-result-count");
    if (count) count.textContent = query ? `找到 ${visible} 個作品` : `目前顯示 ${visible} 個作品`;
    const empty = $("bao-work-search-empty");
    if (empty) empty.hidden = !query || visible > 0;
  };

  const decorateExploreCards = () => {
    const list = $("character-list");
    if (!list) return;
    list.querySelectorAll(".character-card").forEach(card => {
      card.classList.add("bao-work-card-v2");
      if (card.querySelector(".bao-work-capabilities")) return;
      const character = (App.characters || []).find(item => String(item?.id || "") === String(card.dataset.characterId || ""));
      if (!character) return;
      const labels = [];
      if (character.supported_modes?.world) labels.push("世界模擬");
      if (character.supported_display?.ui) labels.push("互動 UI");
      if (character.category === "r18" || character.rating === "adult") labels.push("18+");
      if (!labels.length) labels.push("角色互動");
      const row = document.createElement("div");
      row.className = "bao-work-capabilities";
      row.innerHTML = labels.slice(0, 3).map(label => `<span>${App.escapeHTML(label)}</span>`).join("");
      card.querySelector(".character-content")?.appendChild(row);
    });
    applyExploreSearch();
  };

  const installExploreDiscovery = () => {
    const explore = $("explore-view");
    const head = explore?.querySelector(".section-head");
    const list = $("character-list");
    if (!explore || !head || !list) return;
    const title = head.querySelector("h2");
    if (title) title.textContent = "今晚想走進哪個故事？";
    const lead = explore.querySelector(".explore-lead");
    if (lead) lead.textContent = "先看故事，再決定今晚要怎麼繼續。可以搜尋角色、作品名稱或標籤。";

    // The full discovery toolbar already owns search, filters and result counts.
    // Keep the older search only as a fallback, rather than showing both toolbars.
    const discoveryTools = $("explore-discovery-tools");
    if (discoveryTools) {
      $("bao-explore-discovery")?.remove();
      $("bao-work-search-empty")?.remove();
    }
    if (!discoveryTools && !$("bao-explore-discovery")) {
      const bar = document.createElement("section");
      bar.id = "bao-explore-discovery";
      bar.className = "bao-explore-discovery";
      bar.setAttribute("aria-label", "作品搜尋");
      bar.innerHTML = `
        <label class="bao-work-search">
          <span aria-hidden="true">⌕</span>
          <input id="bao-work-search" type="search" autocomplete="off" placeholder="搜尋作品、角色或標籤">
        </label>
        <span id="bao-work-result-count" class="bao-work-result-count" aria-live="polite"></span>
        <button id="bao-work-search-clear" class="text-button" type="button">清除</button>`;
      head.insertAdjacentElement("afterend", bar);
      $("bao-work-search")?.addEventListener("input", applyExploreSearch);
      $("bao-work-search-clear")?.addEventListener("click", () => {
        const input = $("bao-work-search");
        if (!input) return;
        input.value = "";
        input.focus();
        applyExploreSearch();
      });
    }

    if (!discoveryTools && !$("bao-work-search-empty")) {
      const empty = document.createElement("div");
      empty.id = "bao-work-search-empty";
      empty.className = "bao-work-search-empty";
      empty.hidden = true;
      empty.innerHTML = "<b>沒有找到符合的作品。</b><span>換個角色名、作品名或標籤再試一次。</span>";
      list.insertAdjacentElement("afterend", empty);
    }

    if (!list.dataset.baoPlayerObserved) {
      list.dataset.baoPlayerObserved = "yes";
      new MutationObserver(() => decorateExploreCards()).observe(list, { childList: true, subtree: false });
    }
    if (!explore.dataset.baoPlayerObserved) {
      explore.dataset.baoPlayerObserved = "yes";
      new MutationObserver(() => compactLocalTools()).observe(explore, { childList: true, subtree: true });
    }
    compactLocalTools();
    decorateExploreCards();
  };


  // Read only the author's public-facing static greeting. This is not a
  // story session, and does not run the story/HTML/regex render pipeline.
  const decorateOpeningPreview = (copy, actions, character) => {
    const existing = copy.querySelector(".bao-detail-opening-preview");
    const greeting = typeof character.greeting === "string" ? character.greeting.trim() : "";
    const eligible = character.rating === "general" &&
      window.BAOContentPreferences?.canExpose?.(character) === true &&
      window.BAOContentPreferences?.isDiscoveryAdult?.(character) === false &&
      character.id !== "autonomous-npc-world" && character.category !== "world" &&
      !character.story_startup && !character.opening && !character.gameplay_ui &&
      !character.phone_ui && !character.actor_mode?.enabled &&
      actions.querySelector("#detail-start") && greeting &&
      !/[<>{}]|【\/?YB:|\[\[|<BAO_/i.test(greeting);
    if (!eligible) { existing?.remove(); return; }
    if (existing) return;
    const preview = document.createElement("details");
    preview.className = "bao-detail-opening-preview";
    const summary = document.createElement("summary");
    summary.textContent = "先讀故事開場";
    const hint = document.createElement("p");
    hint.className = "bao-detail-opening-hint";
    hint.textContent = "作者提供的開場試讀 · 不需登入或模型連線，不會建立存檔。";
    const body = document.createElement("p");
    body.className = "bao-detail-opening-text";
    body.textContent = greeting.length > 8000 ? greeting.slice(0, 8000) + "…（試讀節錄）" : greeting;
    preview.append(summary, hint, body);
    actions.before(preview);
  };

  const decorateDetail = () => {
    const detail = $("detail-view");
    const shell = detail?.querySelector(".detail-theme-shell");
    const copy = shell?.querySelector(".detail-copy");
    const actions = shell?.querySelector(".detail-actions");
    const character = App.activeCharacter;
    if (!detail || !shell || !copy || !actions || !character) return;

    shell.classList.add("bao-work-detail-v2");
    const line = copy.querySelector(".detail-category-line span");
    if (line && !line.dataset.baoPlayerCopy) {
      line.dataset.baoPlayerCopy = "yes";
      line.textContent = `YORUBAY ORIGINAL · ${line.textContent}`;
    }

    let strip = copy.querySelector(".bao-detail-feature-strip");
    if (!strip) {
      const features = [
        character.supported_modes?.world ? ["世界", "世界模擬"] : ["敘事", "角色沉浸"],
        character.supported_display?.ui ? ["介面", "互動 UI"] : ["介面", "純文字"],
        ["保存", "故事留在本機"]
      ];
      strip = document.createElement("div");
      strip.className = "bao-detail-feature-strip";
      strip.innerHTML = features.map(([label, value]) =>
        `<span><small>${App.escapeHTML(label)}</small><b>${App.escapeHTML(value)}</b></span>`).join("");
      const tags = copy.querySelector(".tags");
      (tags || actions).insertAdjacentElement("beforebegin", strip);
    }

    if (!copy.querySelector(".bao-detail-start-note")) {
      const note = document.createElement("div");
      note.className = "bao-detail-start-note";
      note.innerHTML = "<b>先選故事，再決定用哪盞燈。</b><span>可以使用夜灣燈火，也可以使用自己的模型連線；換模型不會讓故事消失。</span>";
      actions.insertAdjacentElement("beforebegin", note);
    }

    decorateOpeningPreview(copy, actions, character);
    const start = actions.querySelector("#detail-start");
    if (start) {
      start.classList.add("bao-detail-primary");
      start.setAttribute("aria-describedby", "bao-detail-start-help");
      if (start.hasAttribute("data-bao-standard-start") &&
          !actions.querySelector("#bao-detail-custom-start") &&
          new URLSearchParams(location.search).get("rehearsal") !== "1") {
        const custom = document.createElement("button");
        custom.type = "button";
        custom.id = "bao-detail-custom-start";
        custom.className = "secondary";
        custom.textContent = "自訂開局";
        custom.addEventListener("click", () => {
          if (window.BAOQuickSetup?.openCustom) window.BAOQuickSetup.openCustom();
          else App.openBuilder();
        });
        start.insertAdjacentElement("afterend", custom);
      }
    }
    let help = actions.querySelector("#bao-detail-start-help");
    if (!help) {
      help = document.createElement("small");
      help.id = "bao-detail-start-help";
      help.className = "bao-detail-start-help";
      help.textContent = "沿用作品與個人設定；已準備好連線即可直接開始。需要自訂時再開啟完整設定。";
      actions.appendChild(help);
    }
  };


  const installReadingHierarchy = () => {
    const root = $("chat-view");
    if (!root || root.dataset.baoPlayerReading === "v2") return;
    root.dataset.baoPlayerReading = "v2";
    root.classList.add("bao-player-reading-v2");

    const sync = () => {
      const controls = $("bao-surface-controls");
      controls?.setAttribute("aria-label", "故事、舞臺與控制中心");
      const stage = $("bao-play-status-toggle");
      if (stage && !stage.title) stage.setAttribute("title", "開啟舞臺");
      $("bao-surface-mode-toggle")?.setAttribute("title", "開啟控制中心");
      const stream = $("chat-stream");
      stream?.setAttribute("aria-label", "故事內容");
      const input = $("user-input");
      input?.setAttribute("aria-label", "寫下你的下一句");
    };

    let queued = false;
    const schedule = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; sync(); });
    };
    new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
    schedule();
  };

  const dismissNavigationSurfaces = () => {
    document.querySelectorAll(".story-tools-backdrop").forEach(node => node.remove());
    window.BAOChatToolNavigation?.closeDrawer?.();
    window.BAOChatExperience?.closeStatus?.();
    window.BAOStorySurface?.closeStatus?.();
    document.getElementById("bao-chat-cost-backdrop")?.remove();
    document.querySelector("#chat-view .chat-main")?.classList.remove("bao-mobile-panel-open");
    window.BAOChatAPISettings?.closePersonal?.();
    window.BAOImageGeneration?.closePersonal?.();
    window.BAOStoryVoice?.closePersonalSTT?.();
    window.BAOStoryVoice?.closePersonalTTS?.();
    const services = $("bao-personal-services");
    if (services?.open) services.close();
    const notices = $("bao-public-notices");
    if (notices?.open) notices.close();
    const drive = $("bao-drive-panel");
    if (drive?.open) {
      try { drive.close?.(); }
      catch (_) { drive.removeAttribute("open"); }
    }
  };

  const activeView = () => document.querySelector(".app-shell > main > .view.active")?.id?.replace(/-view$/, "") || "home";

  const syncNavigation = view => {
    const current = String(view || activeView());
    const nav = $("bao-mobile-nav");

    const key = current === "me" ? "me"
      : current === "chat" ? "stories"
      : ["home", "explore", "detail"].includes(current) ? "home"
      : "";
    nav?.querySelectorAll("[data-player-nav]").forEach(button => {
      const active = button.dataset.playerNav === key;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    $("bao-me-nav")?.classList.toggle("active", current === "me");
  };

  const playerShellViewWrapper = function(next, view, ...args) {
    personalLaunchEpoch++;
    dismissNavigationSurfaces();
    const result = next(view, ...args);
    if(personalClockTimer){clearInterval(personalClockTimer);personalClockTimer=null;}
    if (view === "me") {refreshMeView();personalClockTimer=setInterval(refreshPersonalClock,15000);}
    if (view === "detail") requestAnimationFrame(decorateDetail);
    syncNavigation(view);
    if (view !== "chat") requestAnimationFrame(() => window.BAOMobileReadingLayout?.sync?.());
    return result;
  };

  const patchViews = () => {
    if (App.__baoPlayerShellViewWrapped) return;
    if (typeof App.wrapShowView === "function") {
      App.wrapShowView("player-shell-v2:navigation", playerShellViewWrapper);
    } else {
      // Compatibility fallback for a mixed-cache page where player-shell-v2 is newer than app.js.
      const previous = App.showView.bind(App);
      App.showView = (view, ...args) => playerShellViewWrapper.call(App, previous, view, ...args);
    }
    App.__baoPlayerShellViewWrapped = true;
  };

  const init = () => {
    ensureStyles();
    bindMeView();
    installExploreDiscovery();
    const topNav = document.querySelector(".topbar nav");
    if (topNav && !topNav.dataset.baoPlayerObserved) {
      topNav.dataset.baoPlayerObserved = "yes";
      new MutationObserver(declutterDesktopServices).observe(topNav, { childList: true });
    }
    declutterDesktopServices();
    decorateDetail();
    installReadingHierarchy();
    patchViews();
    refreshMeView();
    syncNavigation();
    setTimeout(() => {
      installExploreDiscovery();
      compactLocalTools();
      decorateExploreCards();
    }, 360);
    window.addEventListener("storage", event => {
      if ([LEGACY_ACCOUNT_SESSION_KEY, ACCOUNT_SESSION_HINT_KEY].includes(event.key)) refreshMeView();
    });
  };

  window.BAOPlayerShellV2 = Object.freeze({ refresh: refreshMeView, openStoryLibrary, syncNavigation, dismissNavigationSurfaces });
  init();
})();

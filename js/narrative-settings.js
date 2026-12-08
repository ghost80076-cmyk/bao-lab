(() => {
  if (typeof App === "undefined") return;

  const KEY = "bao-lab:narrative-settings-v1";
  const defaults = {
    playerPortrayal: "strict",
    observationMode: "off",
    stylePacks: [],
    storyExtras: [],
    density: "card",
    paragraphs: "auto",
    innerThoughts: "card",
    physicalContinuity: false,
    intimacyDetailMod: false,
    intimacy: "card",
    matureDrama: "card",
    characterAgency: "card",
    responseLength: "card",
    pacing: "card",
    sceneFocus: "card",
    storyExpectation: "",
    dialogueBalance: "card",
    customInstructions: []
  };

  const portrayalLabels = { strict: "玩家主控", natural: "敘事補述", coauthor: "小說共創" };
  const observationAllowed = (config = App.config) => config?.narrative?.observationMode === "one_turn";
  // Authorization is explicit and story-local. Browser defaults never grant it to legacy stories.
  const playerPortrayal = (config = App.config) =>
    Object.hasOwn(portrayalLabels, config?.narrative?.playerPortrayal) ? config.narrative.playerPortrayal : "strict";
  const playerPortrayalRule = (config = App.config) => {
    const mode = playerPortrayal(config);
    const scope = {
      strict: "不替玩家補寫未輸入的台詞、心理、意圖或主動行動；可延續明示行動並補足合理感官、環境及細微動作。",
      natural: "可忠實將玩家已輸入的台詞、行動與情緒融入正文，補足語氣、停頓、感官與細微動作；不得新增玩家未表達的台詞、心理、意圖或行動方向。",
      coauthor: "玩家已授權小說共創：可依既有人設與上下文補寫日常台詞、情緒反應及非重大行動，並將玩家輸入自然融入正文；缺少依據時保留留白，不把推測定為永久人設。"
    }[mode];
    const base = `【玩家角色演繹授權｜${portrayalLabels[mode]}】\n${scope}\n玩家保有重要決策權：不得代作重大承諾、關係定案、同意或不可逆選擇，不把拒絕改成同意；玩家本輪明示的限制與修正優先。此授權優先於作品的通用防代演要求；自訂指令可縮小授權，不可擴張授權。NPC 自主與資訊邊界維持原規則。`;
    return observationAllowed(config) ? `${base}\n【可選觀賞授權｜僅限本輪】當且僅當本輪玩家最新輸入獨立為「繼續」「然後呢」或「【觀賞一輪】」，平台於本輪附上明確的觀賞授權時，暫時允許依已確立人設補寫玩家角色的日常言行、感受與非重大選擇；此一例外高於本故事一般防代演限制。沒有本輪觀賞標記時仍完全遵守上方的玩家演繹模式；下一輪玩家自行說話或行動，就立即交還演出控制權。不可代作重大承諾、關係定案、同意、不可逆選擇或死亡決定，不得把拒絕改成同意；NPC 自主、知情範圍與因果不變。` : base;
  };

  const packs = {
    female_kfilm: ["女性向 · 韓式電影感", "重視距離、微表情、留白、環境與關係暗流。"],
    male_visual: ["男性向 · 視覺凝視", "重視外觀、服裝、姿態、身體動態與鏡頭焦點。"],
    male_blunt: ["男性向 · 直白粗獷", "口語、直接、可依角色使用粗口；減少委婉隱喻，重視感官、動作與段落節奏。"],
    cinematic: ["電影鏡頭", "用可觀察的動作、空間、聲音與光線組織畫面。"],
    action_realism: ["動作寫實", "重視發力、接觸、受力、平衡與環境反應。"],
    natural: ["自然口語", "降低模板感，讓對白有停頓、打岔與生活感。"],
    tender: ["細膩情感", "從對話、距離與小動作呈現關係變化，不預設戀愛結果。"],
    suspense: ["懸疑氛圍", "留意異常、線索與未知，讓揭露循序發生。"],
    literary: ["文學留白", "以具體意象與含蓄語句呈現餘韻，避免堆砌修辭。"],
    realist_subtext: ["寫實留白 · 細膩敘事", "以人物特有的動作、生活細節與對話潛台詞承載情緒，減少模板感。"]
  };

  // The simple surface selects one style; advanced combinations remain supported.
  const nights = {
    original: ["世界原色", "依作品原本的風格", []],
    film: ["銀幕夜色", "像電影一樣，看見動作與光影", ["cinematic"]],
    daily: ["街角暖光", "自然對話，帶點生活氣息", ["natural"]],
    tender: ["微光心事", "細膩情感，慢慢靠近彼此", ["tender"]],
    mystery: ["霧港懸疑", "循著線索，感受未知", ["suspense"]],
    literary: ["深夜書頁", "含蓄文字，留一點餘韻", ["literary"]]
  };
  const extras = {
    daily: ["配角日常", "適時呈現配角自己的生活", "相關時讓配角的日常、責任與人際往來自然進入場景，不搶走玩家回應機會。"],
    surroundings: ["環境插曲", "讓天氣、街景與小事參與故事", "適時以天氣、場所或小事件帶來可回應的變化；不強迫每輪觸發事件。"],
    tension: ["關係暗流", "留意人物之間的距離與拉扯", "依既有人格與關係呈現立場差異、情感張力與修復機會，不強行製造戀愛或改變角色態度。"],
    threads: ["伏筆回聲", "讓未完的事情有機會再出現", "相關時回應目前上下文中尚未解決的伏筆；缺少依據時不憑空捏造過往或提前洩露秘密。"],
    motivation: ["人物心理深度", "讓動機、矛盾與選擇有後續，不強制衝突", "讓已有的長短期目標、未解決矛盾與重要承諾在相關情境中延續；單次受挫、轉場或玩家未回應，不使動機無故消失。遇阻時可堅持、等待、改變方法、求助或放棄；重大新資訊、明確拒絕、風險與代價也能讓人物重新評估。公開態度、私人需求與即時情緒可以矛盾；允許誤判、退讓、沉默及非最優選擇，不預設所有人都善於算計，不強迫每輪出現心理博弈。未執行的打算與猜測不視為既成事實；心理呈現仍依既有視角與內心描寫設定。"],
    flexibility: ["敘事靈活性","減少重複句式與制式反應，讓人物表現隨情境自然變化","讓句式、描寫焦點、對話節奏與人物動作依場景、個人習慣、注意力和當下目的自然變化；保留角色辨識度，但不必每輪重複口頭禪、眼神、微笑或習慣動作，也不把例子當成固定輪替清單。同一情緒可有不同外顯反應，也可沒有明顯反應；允許角色安靜、繼續手邊事務或用一句不完整的話表達。用潛台詞、行為或符合目前內心揭露設定的心理描寫呈現矛盾，避免描寫後再用旁白重複解釋。只在既有事件、人物動機或時間條件自然觸發時延續場景，不為避免冷場強塞轉折；不因追求變化而改寫人設、已確認事實或玩家授權。"],
    // Render the current beat, not another NPC motivation, style or world-state rule.
    scene_fidelity: ["場景轉譯完整度", "讓眼前互動具體連貫，保留自然接話空間", "【場景轉譯完整度】將玩家本輪已明示的言行、當前可確認的場景、人物關係與事件，轉譯成下一個可回應的具體瞬間；依需要選取對話、動作、位置與感官線索，使前後因果清楚，並保留人物原有語氣。細節只服務眼前互動，不新增無依據的事件或關係、不預設情感、不強制延長場景；依作品原有文風、篇幅、節奏、視角、內心描寫與玩家演繹授權，停在玩家能自然接續之處。"],
    world_causality: ["世界內因果", "依世界規則與角色所知推演行動及後果", "對符合設定的虛構行動，依角色能力、場景條件與各角色已知資訊推演嘗試及後果。避免用場外說教取代劇情，不預設行動成功，並保留玩家下一步的選擇。"]
  };
  const validExtras = value => [...new Set((Array.isArray(value) ? value : []).filter(key => Object.hasOwn(extras, key)))];

  const validStylePacks = value => {
    const list = Array.isArray(value) ? value : [];
    return [...new Set(list.filter(key => Object.prototype.hasOwnProperty.call(packs, key)))];
  };

  // This metadata is free text in existing cards. Only exact known names can
  // select native styles; genre, viewpoint and pacing labels remain advisory.
  const authorStyleAliases = new Map([
    ...Object.entries(packs).flatMap(([key, meta]) => [[key, key], [meta[0], key]]),
    ["電影感", "cinematic"], ["銀幕夜色", "cinematic"],
    ["鏡頭式描寫", "cinematic"], ["韓式電影感", "female_kfilm"],
    ["自然對話", "natural"], ["街角暖光", "natural"],
    ["微光心事", "tender"], ["霧港懸疑", "suspense"],
    ["深夜書頁", "literary"]
  ].map(([label, key]) => [label.toLowerCase(), key]));

  const authorStyleSuggestions = (character = App.activeCharacter) => {
    const raw = character?.narrative_profile?.recommended_styles;
    const seen = new Set();
    return (Array.isArray(raw) ? raw : []).filter(x => typeof x === "string").map(x => x.trim().slice(0, 120))
      .filter(Boolean).slice(0, 24).map(label => ({ label, pack: authorStyleAliases.get(label.toLowerCase()) || null }))
      .filter(item => {
        const key = item.pack || item.label.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };

  const authorStylesHTML = suggestions => !suggestions.length ? "" : `
    <section class="tonight-section" data-author-style-section aria-labelledby="tonight-author-styles">
      <h3 id="tonight-author-styles">作者建議 <span>選填文風與創作方向</span></h3>
      <p class="note">點選只會加入該文風，保留你已選的文風與其他設定；按「套用設定」才儲存。作者文字建議不會直接加入寫作指令。</p>
      <div class="narrative-pack-grid">${suggestions.map(item => item.pack
        ? `<button type="button" class="narrative-pack" data-author-style="${item.pack}" aria-pressed="false"><b>${App.escapeHTML(item.label)}</b><span data-author-style-state>加入此文風</span></button>`
        : `<div class="note" style="min-width:0;overflow-wrap:anywhere"><b>${App.escapeHTML(item.label)}</b><p>作者文字建議 · 供參考，沒有對應的文風選項</p></div>`).join("")}</div>
      <p class="note" data-author-style-status role="status" aria-live="polite">尚未因作者建議變更設定。</p>
    </section>`;

  const STORY_EXPECTATION_LIMIT = 240;
  const normalizeExpectation = value => String(value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, STORY_EXPECTATION_LIMIT);

  const CUSTOM_INSTRUCTION_LIMIT = 5;
  const CUSTOM_INSTRUCTION_CHARS = 3000;
  const LEGACY_INSTRUCTION_LIMIT = 10;
  const LEGACY_INSTRUCTION_CHARS = 200;
  // Retain existing valid short-rule lists; never silently discard saved instructions.
  const instructionLimit = items => items.length > CUSTOM_INSTRUCTION_LIMIT && items.length <= LEGACY_INSTRUCTION_LIMIT && items.every(item => item.text.length <= LEGACY_INSTRUCTION_CHARS) ? LEGACY_INSTRUCTION_LIMIT : CUSTOM_INSTRUCTION_LIMIT;
  const cleanInstructionText = value => String(value ?? "").trim().slice(0, CUSTOM_INSTRUCTION_CHARS);
  const instructionFingerprint = value => cleanInstructionText(value)
    .toLocaleLowerCase()
    .replace(/[\s，。！？、；：,.!?;:'"「」『』（）()【】\[\]—–_-]+/g, "");

  const normalizeCustomInstructions = value => {
    const source = Array.isArray(value) ? value : [];
    const items = source.map(item => {
      const raw = typeof item === "string" ? { text: item, enabled: true } : (item && typeof item === "object" ? item : {});
      const text = cleanInstructionText(raw.text);
      return text ? { text, enabled: raw.enabled !== false } : null;
    }).filter(Boolean);
    return items.slice(0, instructionLimit(items));
  };

  const classifyInstruction = (value, prefs = {}) => {
    const text = cleanInstructionText(value);
    if (!text) return { kind: "empty", message: "" };

    if (/(忽略|無視|覆蓋|跳過).{0,14}(平台|系統|硬規則|最高規則|安全規則|system)/i.test(text)) {
      return { kind: "conflict", message: "這條想覆蓋平台規則；夜灣不會把它送進故事 Prompt。" };
    }
    if (/(NPC|角色).{0,12}(可以|允許|應該|必須).{0,16}(上帝視角|全知|知道所有|未在場.{0,6}知道)/i.test(text)) {
      return { kind: "conflict", message: "這條會破壞角色資訊邊界；夜灣不會把它送進故事 Prompt。" };
    }
    if (/(可以|允許|請|應該|必須).{0,24}(替|代替).{0,8}玩家.{0,16}(決定|描寫|描述|補寫).{0,8}(重大|同意|承諾|不可逆)/i.test(text)) {
      return { kind: "conflict", message: "重要決策仍由玩家決定；小說共創也不授權這類代作決定。" };
    }
    if (prefs.playerPortrayal !== "coauthor" && /(可以|允許|請|應該|必須).{0,16}(AI|模型|系統)?.{0,10}(替|代替).{0,8}玩家.{0,16}(決定|描寫|描述|補寫).{0,8}(心理|想法|台詞|行動|選擇|同意)/i.test(text)) {
      return { kind: "conflict", message: "這條超出目前的玩家角色演繹授權；可在上方選擇「小說共創」。" };
    }

    if ((prefs.playerPortrayal || "strict") === "strict" && (/(禁止|不得|不要|嚴禁).{0,18}(AI|模型)?.{0,10}(替|代替|補寫)?.{0,8}玩家.{0,18}(心理|想法|心聲|台詞|行動|決定|選擇|同意)/i.test(text)
      || /玩家.{0,10}(心理|想法|心聲).{0,10}(留白|不描寫|不得描寫)/i.test(text))) {
      return { kind: "redundant", message: "夜灣已預設保護玩家控制權；這條會自動去重，不再重複送出。" };
    }
    if (/(NPC|角色).{0,14}(禁止|不得|不能|不要|嚴禁).{0,16}(上帝視角|全知|讀取未在場|未在場.{0,6}(資訊|事件|心聲))/i.test(text)
      || /(禁止|不得|不要|嚴禁).{0,12}(NPC|角色).{0,12}(上帝視角|全知)/i.test(text)) {
      return { kind: "redundant", message: "夜灣已有角色資訊隔離；這條會自動去重，不再重複送出。" };
    }
    if (/(每(?:則|輪)|回覆).{0,16}\d{2,4}.{0,10}\d{2,4}.{0,8}(字|文字)/i.test(text)) {
      return { kind: "native", message: "可改用上方「每輪篇幅」；保留這條時仍會照常送出。" };
    }
    return { kind: "custom", message: "會作為本故事的長期寫作偏好送給模型。" };
  };

  const effectiveCustomInstructions = (value, prefs = {}) => {
    const seen = new Set();
    return normalizeCustomInstructions(value).filter(item => item.enabled).filter(item => {
      const classification = classifyInstruction(item.text, prefs);
      if (classification.kind === "conflict" || classification.kind === "redundant") return false;
      const fingerprint = instructionFingerprint(item.text);
      if (!fingerprint || seen.has(fingerprint)) return false;
      seen.add(fingerprint);
      return true;
    }).map(item => item.text);
  };

  const normalizePrefs = value => {
    const raw = value && typeof value === "object" ? value : {};
    let stylePacks = validStylePacks(raw.stylePacks);
    if (!stylePacks.length && raw.stylePack && raw.stylePack !== "off" && packs[raw.stylePack]) {
      stylePacks = [raw.stylePack];
    }
    const normalized = { ...defaults, ...raw, stylePacks, storyExtras: validExtras(raw.storyExtras) };
    normalized.playerPortrayal = Object.hasOwn(portrayalLabels, raw.playerPortrayal) ? raw.playerPortrayal : "strict";
    normalized.observationMode = raw.observationMode === "one_turn" ? "one_turn" : "off";
    delete normalized.stylePack; // Legacy single-style input is migrated once.
    normalized.matureDrama = ["card", "mature"].includes(normalized.matureDrama) ? normalized.matureDrama : "card";
    normalized.characterAgency = ["card", "reserved", "natural", "active", "autonomous"].includes(normalized.characterAgency) ? normalized.characterAgency : "card";
    normalized.responseLength = ["card", "short", "medium", "long"].includes(normalized.responseLength) ? normalized.responseLength : "card";
    normalized.pacing = ["card", "slow", "balanced", "brisk"].includes(normalized.pacing) ? normalized.pacing : "card";
    normalized.dialogueBalance = ["card", "dialogue", "balanced", "description"].includes(normalized.dialogueBalance) ? normalized.dialogueBalance : "card";
    normalized.sceneFocus = raw.sceneFocus === "protect" ? "protect" : "card";
    normalized.storyExpectation = normalizeExpectation(raw.storyExpectation);
    normalized.customInstructions = normalizeCustomInstructions(raw.customInstructions);
    normalized.intimacyDetailMod = normalized.intimacyDetailMod === true;
    return normalized;
  };

  const read = () => {
    try { return normalizePrefs(JSON.parse(localStorage.getItem(KEY) || "{}") || {}); }
    catch { return { ...defaults, stylePacks: [] }; }
  };
  let settings = read();
  const save = () => localStorage.setItem(KEY, JSON.stringify(settings));

  const ensureStyles = () => {
    if (!document.querySelector('link[href^="css/narrative-settings.css"]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "css/narrative-settings.css?v=11";
      document.head.appendChild(link);
    }
  };

  const close = (restore = true) => {
    const root = document.querySelector(".bao-modal-backdrop");
    const returnTo = root?.__baoReturnTo;
    root?.remove();
    if (restore !== false) returnTo?.();
  };
  const isStoryLocal = () => Boolean(document.getElementById("chat-view")?.classList.contains("active") && App.config);
  const clonePrefs = prefs => ({ ...prefs, stylePacks: [...prefs.stylePacks], storyExtras: [...prefs.storyExtras], customInstructions: prefs.customInstructions.map(item => ({ ...item })) });
  const resolvedPrefs = (config = App.config) => normalizePrefs(config?.narrative || { ...settings, playerPortrayal: "strict" });
  const activePrefs = () => isStoryLocal() ? resolvedPrefs() : normalizePrefs(settings);

  const sourceSummary = (prefs, source) => {
    const p = normalizePrefs(prefs);
    const origin = source === "story" ? "本故事設定" : "這台瀏覽器儲存的偏好";
    const styles = p.stylePacks.map(key => packs[key][0]);
    const length = { card: "依作品／回覆設定", short: "短篇幅", medium: "中篇幅", long: "長篇幅" }[p.responseLength];
    const pace = { card: "依作品", slow: "慢節奏", balanced: "平衡", brisk: "較快推進" }[p.pacing];
    return `設定來源：${origin}。文風：${styles.length ? styles.join("、") : "依作品"}；篇幅：${length}；節奏：${pace}；玩家演繹：${portrayalLabels[p.playerPortrayal]}。作者文風建議不會自動套用。`;
  };

  const worldFocus = () => {
    const raw = App.activeCharacter?.world_focus || [];
    return Array.isArray(raw) ? raw.filter(Boolean).map(String).slice(0, 16) : [];
  };

  const summaryItems = prefs => {
    const normalized = normalizePrefs(prefs);
    const items = normalized.stylePacks.map(key => packs[key]?.[0]).filter(Boolean);
    if (normalized.playerPortrayal !== "strict") items.push(portrayalLabels[normalized.playerPortrayal]);
    if (normalized.observationMode === "one_turn") items.push("單輪觀賞已開放");
    if (normalized.density !== "card") items.push(normalized.density === "rich" ? "豐富描寫" : normalized.density === "standard" ? "標準描寫" : "精簡描寫");
    if (normalized.paragraphs !== "auto") items.push(`${normalized.paragraphs} 段`);
    if (normalized.innerThoughts !== "card") items.push(normalized.innerThoughts === "none" ? "不揭露內心" : normalized.innerThoughts === "restrained" ? "克制內心戲" : "明確內心戲");
    if (normalized.physicalContinuity) items.push("身體連續性");
    if (normalized.intimacyDetailMod) items.push("親密場景 MOD");
    else if (normalized.intimacy !== "card") items.push(normalized.intimacy === "fade" ? "親密淡化" : normalized.intimacy === "emotion" ? "親密重情感" : "親密連續描寫");
    if (normalized.matureDrama === "mature") items.push("成熟文學題材");
    if (normalized.characterAgency !== "card") items.push(({reserved: "慢熱回應", natural: "自然主動", active: "積極互動", autonomous: "高角色自主"})[normalized.characterAgency]);
    items.push(...normalized.storyExtras.map(key => extras[key][0]));
    if (normalized.responseLength !== "card") items.push(normalized.responseLength === "short" ? "短篇幅" : normalized.responseLength === "medium" ? "中篇幅" : "長篇幅");
    if (normalized.pacing !== "card") items.push(normalized.pacing === "slow" ? "慢節奏" : normalized.pacing === "balanced" ? "平衡節奏" : "較快推進");
    if (normalized.sceneFocus === "protect") items.push("場景專注");
    if (normalized.storyExpectation) items.push("劇情期待已設定");
    if (normalized.dialogueBalance !== "card") items.push(normalized.dialogueBalance === "dialogue" ? "對話較多" : normalized.dialogueBalance === "balanced" ? "對話描寫平衡" : "描寫較多");
    const customCount = effectiveCustomInstructions(normalized.customInstructions, normalized).length;
    if (customCount) items.push(`自訂指令 ${customCount}`);
    return items;
  };

  const statusLabel = prefs => {
    const items = summaryItems(prefs);
    return {
      items,
      text: items.length ? `✦ 今晚的故事 · ${items.length} 項啟用` : "✦ 今晚的故事",
      title: items.length ? `目前啟用：${items.join("、")}` : "目前完全依角色卡，未額外套用敘事偏好。"
    };
  };

  const updateChatButtonState = () => {
    const btn = document.querySelector("[data-bao-open='narrative']");
    if (!btn) return;
    const status = statusLabel(activePrefs());
    btn.textContent = status.text;
    btn.title = status.title;
    btn.dataset.activeCount = String(status.items.length);
    btn.setAttribute("aria-label", status.title);
    btn.classList.toggle("is-active", status.items.length > 0);
  };

  const updateBuilderSummary = () => {
    const box = document.getElementById("narrative-builder-summary");
    if (!box) return;
    const items = summaryItems(settings);
    box.innerHTML = items.length
      ? items.map(x => `<span class="on">${App.escapeHTML(x)}</span>`).join("")
      : '<span>目前不額外干預角色卡</span>';
    const source = document.getElementById("narrative-builder-source");
    if (source) source.textContent = sourceSummary(settings, "browser");
    const focusBox = document.getElementById("narrative-builder-focus");
    const focus = worldFocus();
    if (focusBox) {
      focusBox.innerHTML = focus.length ? `<b>這張作品的世界觀焦點</b><div>${focus.map(x => `<span>${App.escapeHTML(x)}</span>`).join("")}</div>` : "";
      focusBox.classList.toggle("hidden", !focus.length);
    }
  };

  const updatePackStatus = wrap => {
    const active = [...wrap.querySelectorAll("[data-style-pack].active")];
    const status = wrap.querySelector("#narrative-pack-status");
    if (!status) return;
    if (!active.length) {
      status.innerHTML = "<strong>目前：</strong>未選擇任何文風包，完全依角色卡。";
      return;
    }
    const names = active.map(btn => packs[btn.dataset.stylePack]?.[0]).filter(Boolean);
    status.innerHTML = `<strong>已選 ${active.length} 個：</strong>${App.escapeHTML(names.join("＋"))}${active.length >= 4 ? "<br>選擇較多風格可能互相拉扯；系統會先合併重複要求，再以角色卡為準。" : ""}`;
  };

  const instructionCardHTML = (item = { text: "", enabled: true }) => {
    const text = String(item?.text ?? "").slice(0, CUSTOM_INSTRUCTION_CHARS);
    const enabled = item?.enabled !== false;
    return `<article class="narrative-instruction-card" data-instruction-item>
      <div class="narrative-instruction-top"><label><input type="checkbox" data-instruction-enabled ${enabled ? "checked" : ""}> 啟用</label><button type="button" class="text-button" data-instruction-delete>刪除</button></div>
      <textarea data-instruction-text maxlength="${CUSTOM_INSTRUCTION_CHARS}" rows="6" placeholder="例如：重要對話不要急著總結，留給角色自然沉默或停頓。">${App.escapeHTML(text)}</textarea>
      <div class="narrative-instruction-meta"><span data-instruction-hint></span><span data-instruction-count>${text.length} / ${CUSTOM_INSTRUCTION_CHARS}</span></div>
    </article>`;
  };

  const refreshInstructionCards = wrap => {
    const cards = [...wrap.querySelectorAll("[data-instruction-item]")];
    const seen = new Set();
    cards.forEach(card => {
      const area = card.querySelector("[data-instruction-text]");
      const hint = card.querySelector("[data-instruction-hint]");
      const count = card.querySelector("[data-instruction-count]");
      const text = cleanInstructionText(area?.value || "");
      if (count) count.textContent = `${String(area?.value || "").length} / ${CUSTOM_INSTRUCTION_CHARS}`;
      let classification = classifyInstruction(text, { playerPortrayal: wrap.querySelector('[data-pref="playerPortrayal"]')?.value || "strict" });
      const fingerprint = instructionFingerprint(text);
      if (fingerprint && seen.has(fingerprint)) {
        classification = { kind: "duplicate", message: "與上方另一條相同；送出時只保留一份。" };
      } else if (fingerprint) {
        seen.add(fingerprint);
      }
      if (hint) {
        hint.textContent = classification.message;
        hint.dataset.kind = classification.kind;
      }
    });
    const add = wrap.querySelector("[data-add-instruction]");
    if (add) add.disabled = cards.length >= CUSTOM_INSTRUCTION_LIMIT;
    const total = wrap.querySelector("[data-instruction-total]");
    if (total) total.textContent = `${cards.length} / ${CUSTOM_INSTRUCTION_LIMIT}`;
    const legacy = cards.length > CUSTOM_INSTRUCTION_LIMIT;
    const legacyNote = wrap.querySelector("[data-instruction-legacy]");
    if (legacyNote) legacyNote.hidden = !legacy;
    cards.forEach(card => {
      const area = card.querySelector("[data-instruction-text]");
      const count = card.querySelector("[data-instruction-count]");
      const limit = legacy ? LEGACY_INSTRUCTION_CHARS : CUSTOM_INSTRUCTION_CHARS;
      if (area) area.maxLength = limit;
      if (count) count.textContent = `${String(area?.value || "").length} / ${limit}`;
    });
  };

  const bindInstructionCard = (wrap, card) => {
    card.querySelector("[data-instruction-text]")?.addEventListener("input", () => refreshInstructionCards(wrap));
    card.querySelector("[data-instruction-enabled]")?.addEventListener("change", () => refreshInstructionCards(wrap));
    card.querySelector("[data-instruction-delete]")?.addEventListener("click", () => {
      card.remove();
      refreshInstructionCards(wrap);
    });
  };

  const responseLengthSource = (value, storyLocal) => {
    if (value !== "card") {
      return storyLocal ? "本故事篇幅優先於瀏覽器預設" : "此篇幅將作為新故事的起始偏好";
    }
    const browserLength = window.BAOPlayerSettings?.get?.().replyLength;
    const label = { short: "短", long: "長", auto: "自動" }[browserLength];
    return label ? `沿用瀏覽器回覆長度（${label}）` : "沿用瀏覽器回覆長度";
  };

  const openModal = ({ focusInstructions = false, draft = null } = {}) => {
    const returnTo = window.BAOChatToolNavigation?.claimParent?.() || (draft ? document.querySelector(".bao-modal-backdrop")?.__baoReturnTo : null);
    close(false);
    const prefs = draft ? normalizePrefs(draft) : activePrefs();
    const storyLocal = isStoryLocal();
    const selected = new Set(prefs.stylePacks);
    const focus = worldFocus();
    const authorStyles = authorStyleSuggestions();
    const wrap = document.createElement("div");
    wrap.className = "bao-modal-backdrop tonight-backdrop";
    wrap.innerHTML = `<section class="bao-modal narrative-settings-modal" role="dialog" aria-modal="true" aria-labelledby="narrative-settings-title">
      <div class="bao-modal-head"><div><div class="eyebrow">YORUBAY · TONIGHT</div><h2 id="narrative-settings-title">今晚的故事</h2></div><div class="narrative-head-actions"><button class="narrative-help" type="button" data-narrative-help aria-label="敘事設定說明" aria-expanded="false">?</button><button class="bao-modal-close" type="button">關閉</button></div></div>
      <div class="bao-modal-body">
        <p class="note" data-narrative-source>${App.escapeHTML(sourceSummary(prefs, storyLocal && App.config?.narrative ? "story" : "browser"))}</p>
        <div class="bao-setting-scope" data-setting-scope role="note">${storyLocal ? "本故事：按「套用設定」後，從下次回覆使用；關閉不儲存修改。" : "新故事預設：只影響之後建立的故事；尚未另存敘事偏好的舊故事也會沿用，玩家演繹授權除外。"}</div><div class="tonight-intro"><p>今晚，想讓故事駛向哪裡？</p><p class="tonight-invitation">世界已經準備好了。選一種夜色，順著潮汐，讓故事慢慢發生。</p><small>${storyLocal ? "只套用於目前故事，從下一次回覆生效。" : "作為新故事的起始偏好；未另存偏好的舊故事會沿用。"}</small></div>
        ${authorStylesHTML(authorStyles)}
        <section class="tonight-section" aria-labelledby="tonight-night"><h3 id="tonight-night">夜色 <span>故事要有什麼氛圍？</span></h3>
          <div class="tonight-nights">${Object.entries(nights).map(([key, meta]) => `<button type="button" class="tonight-night" data-night="${key}" aria-pressed="false"><b>${meta[0]}</b><span>${meta[1]}</span></button>`).join("")}</div>
          <div class="tonight-current" data-tonight-current aria-live="polite"></div>
        </section>
        <section class="tonight-section" aria-labelledby="tonight-response"><h3 id="tonight-response">回覆方式 <span>篇幅、節奏與角色互動</span></h3><div class="narrative-select-grid">
            <label>玩家角色演繹
              <select data-pref="playerPortrayal">
                <option value="strict" ${prefs.playerPortrayal === "strict" ? "selected" : ""}>玩家主控 · 沿用原有程度</option>
                <option value="natural" ${prefs.playerPortrayal === "natural" ? "selected" : ""}>敘事補述 · 將你的演出融入正文</option>
                <option value="coauthor" ${prefs.playerPortrayal === "coauthor" ? "selected" : ""}>小說共創 · 依人設補寫日常言行</option>
              </select><small>補述不新增台詞或心理；共創可補寫日常反應。重要決策仍由你決定，可隨時切回主控。</small>
            </label>
            <label>單輪觀賞模式
              <select data-pref="observationMode">
                <option value="off" ${prefs.observationMode === "off" ? "selected" : ""}>關閉（預設）</option>
                <option value="one_turn" ${prefs.observationMode === "one_turn" ? "selected" : ""}>開放 · 指令才暫時代演</option>
              </select><small class="narrative-observer-hint">開放後，單獨送出「繼續」「然後呢」或「【觀賞一輪】」，本輪可讓 AI 依人設代演日常言行。下輪由你說話或行動就恢復原本模式；重大決策仍由你決定。「繼續描寫」快捷指令不會啟動觀賞。</small>
            </label>
            <label>每輪篇幅
              <select data-pref="responseLength" aria-describedby="narrative-length-source">
                <option value="card" ${prefs.responseLength === "card" ? "selected" : ""}>沿用回覆設定</option>
                <option value="short" ${prefs.responseLength === "short" ? "selected" : ""}>精簡 · 約 300–600 字</option>
                <option value="medium" ${prefs.responseLength === "medium" ? "selected" : ""}>適中 · 約 600–1000 字</option>
                <option value="long" ${prefs.responseLength === "long" ? "selected" : ""}>詳細 · 約 900–1400 字</option>
              </select><small id="narrative-length-source" class="narrative-length-source" role="status">${responseLengthSource(prefs.responseLength, storyLocal)}</small>
            </label>
            <label>對話與描寫
              <select data-pref="dialogueBalance">
                <option value="card" ${prefs.dialogueBalance === "card" ? "selected" : ""}>依角色卡</option>
                <option value="dialogue" ${prefs.dialogueBalance === "dialogue" ? "selected" : ""}>對話較多</option>
                <option value="balanced" ${prefs.dialogueBalance === "balanced" ? "selected" : ""}>平衡</option>
                <option value="description" ${prefs.dialogueBalance === "description" ? "selected" : ""}>描寫較多</option>
              </select><small>只調整比例，不改變角色原本的說話習慣。</small>
            </label>
          <label>故事節奏<select data-pref="pacing">
            ${[["card", "依作品安排"], ["slow", "慢慢醞釀"], ["balanced", "自然流動"], ["brisk", "波瀾不斷"]].map(([value, label]) => `<option value="${value}" ${prefs.pacing === value ? "selected" : ""}>${label}</option>`).join("")}
          </select><small>重要選擇與轉折仍保留玩家回應空間。</small></label>
          <label>角色主動程度<select data-pref="characterAgency">
            ${[["card", "依角色原貌"], ["reserved", "慢熱回應"], ["natural", "自然主動"], ["active", "積極互動"], ["autonomous", "高自主性"]].map(([value, label]) => `<option value="${value}" ${prefs.characterAgency === value ? "selected" : ""}>${label}</option>`).join("")}
          </select><small>角色依人格與目標行動，仍保有自己的立場與生活。</small></label>
        </div><p class="tonight-current">依作品＝保留原設定；只調整你選擇的項目，從下一次回覆生效。</p></section>
        <section class="tonight-section" aria-labelledby="tonight-extras"><h3 id="tonight-extras">沿途風景 <span>故事加點什麼？可複選</span></h3><div class="tonight-extras">
          ${Object.entries(extras).map(([key, meta]) => `<label><input type="checkbox" data-story-extra="${key}" ${prefs.storyExtras.includes(key) ? "checked" : ""}><span><b>${meta[0]}</b><small>${meta[1]}</small></span></label>`).join("")}
        </div></section>
        <section class="tonight-section" aria-labelledby="tonight-direction"><h3 id="tonight-direction">故事方向 <span>守住當下，也可以留一點期待</span></h3>
          <div class="narrative-direction-fields">
            <label>場景投入保護
              <select data-pref="sceneFocus">
                <option value="card" ${prefs.sceneFocus === "card" ? "selected" : ""}>依作品安排（預設）</option>
                <option value="protect" ${prefs.sceneFocus === "protect" ? "selected" : ""}>場景專注 · 不無故打斷</option>
              </select>
              <small>只在角色正投入連續互動時，減少為了製造高潮而硬插入的事件。世界時間、已成立的期限與 NPC 自主照常運作。</small>
            </label>
            <label>玩家的劇情期待 <span class="narrative-direction-hint">（選填 · 最多 ${STORY_EXPECTATION_LIMIT} 字）</span>
              <textarea data-pref-text="storyExpectation" maxlength="${STORY_EXPECTATION_LIMIT}" rows="3" placeholder="例如：希望兩人有重新建立信任的機會，但不要保證和好。">${App.escapeHTML(prefs.storyExpectation)}</textarea>
              <small>這是玩家在戲外希望探索的方向，不是角色的想法、NPC 已知事實，也不保證達成。</small>
            </label>
          </div>
        </section>
        <p class="tonight-principle">夜色可以改變，角色與世界仍保有自己的原貌。</p>
        <details class="tonight-advanced" ${focusInstructions ? "open" : ""}><summary>進階設定 · 文風混搭、描寫與長期指令</summary>
        <div class="bao-setting-section">
          <h3>文風包 · 可複選</h3>
          <p>可同時疊加多種效果。未選擇任何項目時完全依角色卡；開啟後系統會合併重複要求，再壓縮成短指令送給模型。</p>
          <div class="narrative-pack-grid">${Object.entries(packs).map(([key, meta]) => `<button type="button" class="narrative-pack ${selected.has(key) ? "active" : ""}" data-style-pack="${key}" aria-pressed="${selected.has(key) ? "true" : "false"}"><b>${App.escapeHTML(meta[0])}</b><span>${App.escapeHTML(meta[1])}</span></button>`).join("")}</div>
          <div id="narrative-pack-status" class="narrative-token-note"></div>
          ${focus.length ? `<div class="narrative-world-focus"><b>作者設定的世界觀焦點</b><div>${focus.map(x => `<span>${App.escapeHTML(x)}</span>`).join("")}</div></div>` : ""}
        </div>

        <div class="bao-setting-section">
          <h3>描寫密度與段落</h3>
          <p>「豐富」不是堆形容詞，而是補足動作、感官、環境、因果與場景後果。</p>
          <div class="narrative-select-grid">
            <label>描寫密度
              <select data-pref="density">
                <option value="card" ${prefs.density === "card" ? "selected" : ""}>依角色卡</option>
                <option value="concise" ${prefs.density === "concise" ? "selected" : ""}>精簡</option>
                <option value="standard" ${prefs.density === "standard" ? "selected" : ""}>標準</option>
                <option value="rich" ${prefs.density === "rich" ? "selected" : ""}>豐富</option>
              </select><small>依角色卡＝不額外加入規則。</small>
            </label>
            <label>每輪大致段落
              <select data-pref="paragraphs">
                <option value="auto" ${prefs.paragraphs === "auto" ? "selected" : ""}>自動 · 依場景</option>
                <option value="2-3" ${prefs.paragraphs === "2-3" ? "selected" : ""}>2–3 段</option>
                <option value="3-5" ${prefs.paragraphs === "3-5" ? "selected" : ""}>3–5 段</option>
                <option value="4-7" ${prefs.paragraphs === "4-7" ? "selected" : ""}>4–7 段</option>
              </select><small>只是節奏目標，不為湊段數重複描寫。</small>
            </label>
          </div>
        </div>

        <div class="bao-setting-section" id="bao-narrative-instructions">
          <div class="narrative-instruction-heading"><div><h3>自訂長期指令</h3><p>只放「AI 應該怎麼寫」；這是每輪生效的長期偏好。只想這一輪使用的內容請放快捷指令；劇情事實、NPC 資料與關係請放記憶／Canon。每條最多 ${CUSTOM_INSTRUCTION_CHARS} 字，最多 ${CUSTOM_INSTRUCTION_LIMIT} 條；啟用越多，每輪輸入 Token 越多。${storyLocal ? "只修改目前故事" : "會成為新故事的起始偏好"}。</p></div><span class="chip" data-instruction-total>0 / ${CUSTOM_INSTRUCTION_LIMIT}</span></div>
          <div data-instruction-legacy role="status" hidden>已保留舊版超過五條的指令及原有啟用狀態；暫維持每條 200 字，請自行整理至五條以內，即可使用每條 3000 字的新上限。</div>
          <div class="narrative-instruction-list" data-instruction-list>${prefs.customInstructions.map(instructionCardHTML).join("")}</div>
          <button type="button" class="secondary narrative-instruction-add" data-add-instruction>新增長期指令</button>
          <div class="narrative-token-note"><strong>自動去重：</strong>夜灣依上方授權保護玩家控制權，並維持角色資訊隔離。主控模式的重複規則會提示並省略；想覆蓋平台硬規則或破壞資訊邊界的指令不會送出。其餘自訂內容會留在穩定的故事偏好層，只有修改偏好時才改變。</div>
        </div>

        <div class="bao-setting-section">
          <h3>成熟題材</h3>
          <p>這一層只控制故事取向，不取代角色卡，也不會用提示詞去要求模型忽略上游服務規則。</p>
          <div class="narrative-select-grid">
            <label>成熟文學題材
              <select data-pref="matureDrama">
                <option value="card" ${prefs.matureDrama === "card" ? "selected" : ""}>依角色卡</option>
                <option value="mature" ${prefs.matureDrama === "mature" ? "selected" : ""}>成年成熟敘事</option>
              </select><small>允許複雜情感、慾望、道德困境、浪漫與親密關係，不自動說教或急著把衝突化解。</small>
            </label>
          </div>
          <div class="narrative-token-note"><strong>設計原則：</strong>保留成熟題材與人物自主的敘事價值；不加入「忽略拒絕、繞過審查、把抗拒視為同意」之類的破限指令。</div>
        </div>

        <div class="bao-setting-section">
          <h3>內心戲</h3>
          <p>此項只控制 NPC 的內在描寫；玩家角色依上方演繹授權與自訂限制處理。</p>
          <div class="narrative-select-grid">
            <label>內心揭露程度
              <select data-pref="innerThoughts">
                <option value="card" ${prefs.innerThoughts === "card" ? "selected" : ""}>依角色卡</option>
                <option value="none" ${prefs.innerThoughts === "none" ? "selected" : ""}>不揭露 · 只看行為</option>
                <option value="restrained" ${prefs.innerThoughts === "restrained" ? "selected" : ""}>克制揭露</option>
                <option value="clear" ${prefs.innerThoughts === "clear" ? "selected" : ""}>明確揭露</option>
              </select>
            </label>
            <label>親密場景
              <select data-pref="intimacy">
                <option value="card" ${prefs.intimacy === "card" ? "selected" : ""}>依角色卡</option>
                <option value="fade" ${prefs.intimacy === "fade" ? "selected" : ""}>淡化帶過</option>
                <option value="emotion" ${prefs.intimacy === "emotion" ? "selected" : ""}>情感與關係優先</option>
                <option value="continuous" ${prefs.intimacy === "continuous" ? "selected" : ""}>保持連續、不跳步</option>
              </select>
            </label>
          </div>
          <label class="narrative-switch" style="margin-top:12px"><span><b>親密場景加強 MOD</b><br><small class="note">完全由玩家手動開啟；夜灣不自動判斷或切換。開啟後只在成年、合意的親密情境中加強表情、聲音、姿態、動作、身體反應與空間連續性，避免無故跳時或草率帶過。實際可生成內容仍依所選模型與服務商規則。</small></span><input type="checkbox" data-pref-check="intimacyDetailMod" ${prefs.intimacyDetailMod ? "checked" : ""}></label>
          <label class="narrative-switch" style="margin-top:12px"><span><b>身體與空間連續性</b><br><small class="note">追蹤位置、姿態、接觸、施力／受力、衣物與環境的前後變化。打鬥與親密互動都適用。</small></span><input type="checkbox" data-pref-check="physicalContinuity" ${prefs.physicalContinuity ? "checked" : ""}></label>
          <div class="narrative-token-note"><strong>玩家控制：</strong>親密場景 MOD 預設關閉，只在玩家主動開啟後加入敘事偏好；不會自行偵測場景或嘗試繞過上游模型規則。<br><strong>Token 原則：</strong>全部維持預設時，不會新增文風 Prompt。即使複選多個文風包，也會先合併與去重，不會直接把多套完整 Prompt 疊上去。</div>
        </div>
        </details>
      </div>
      <p class="note">「依作品原貌」會清除額外文風、篇幅、節奏與自訂指令，並恢復玩家主控；作品仍受平台邊界及其他回覆設定約束。按「套用設定」才儲存。</p>
      <div class="bao-modal-footer"><button class="secondary" type="button" data-narrative-reset>依作品原貌（待套用）</button><button class="primary" type="button" data-narrative-save>套用設定</button></div>
    </section>`;
    wrap.__baoReturnTo = returnTo;
    document.body.appendChild(wrap);
    window.BAOBackNavigation?.track(wrap, close);
    const initialValues = new Map([...wrap.querySelectorAll('[data-pref]')].map(el => [el, el.value]));
    const initialChecks = new Map([...wrap.querySelectorAll('[data-pref-check]')].map(el => [el, el.checked]));
    const initialTexts = new Map([...wrap.querySelectorAll('[data-pref-text]')].map(el => [el, el.value]));
    const formSnapshot = () => JSON.stringify({
      fields: [...wrap.querySelectorAll('select, input, textarea')].map(el => [el.value, el.checked]),
      packs: [...wrap.querySelectorAll('[data-style-pack].active')].map(el => el.dataset.stylePack)
    });
    const initialForm = formSnapshot();

    wrap.querySelector(".bao-modal-close").onclick = close;
    wrap.querySelector("[data-narrative-help]")?.addEventListener("click", event => {
      const modal = event.currentTarget.closest(".narrative-settings-modal");
      const open = !modal?.classList.contains("narrative-help-open");
      modal?.classList.toggle("narrative-help-open", open);
      event.currentTarget.setAttribute("aria-expanded", open ? "true" : "false");
    });
    wrap.addEventListener("click", e => { if (e.target === wrap) close(); });
    const refreshNight = () => {
      const chosen = [...wrap.querySelectorAll("[data-style-pack].active")].map(btn => btn.dataset.stylePack);
      wrap.querySelectorAll("[data-author-style]").forEach(btn => {
        const on = chosen.includes(btn.dataset.authorStyle);
        btn.setAttribute("aria-pressed", String(on));
        btn.classList.toggle("active", on);
        btn.querySelector("[data-author-style-state]").textContent = on ? "已選此文風" : "加入此文風";
      });
      const match = Object.entries(nights).find(([, meta]) => meta[2].length === chosen.length && meta[2].every(key => chosen.includes(key)));
      wrap.querySelectorAll("[data-night]").forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.night === match?.[0])));
      wrap.querySelector("[data-tonight-current]").textContent = match ? `目前夜色：${match[1][0]}` : "目前夜色：自訂混搭（已保留，可在進階設定調整）";
    };
    wrap.querySelectorAll("[data-author-style]").forEach(btn => btn.addEventListener("click", () => {
      const pack = wrap.querySelector(`[data-style-pack="${btn.dataset.authorStyle}"]`);
      if (!pack) return;
      pack.classList.add("active");
      pack.setAttribute("aria-pressed", "true");
      updatePackStatus(wrap);
      refreshNight();
      wrap.querySelector("[data-author-style-status]").textContent = "已加入文風，待按「套用設定」才儲存；關閉可放棄修改。";
    }));
    wrap.querySelectorAll("[data-night]").forEach(btn => btn.addEventListener("click", () => {
      const chosen = nights[btn.dataset.night][2];
      wrap.querySelectorAll("[data-style-pack]").forEach(pack => {
        const on = chosen.includes(pack.dataset.stylePack);
        pack.classList.toggle("active", on);
        pack.setAttribute("aria-pressed", String(on));
      });
      updatePackStatus(wrap);
      refreshNight();
    }));
    wrap.querySelectorAll("[data-pref]").forEach(select => select.addEventListener("change", () => {
      wrap.querySelectorAll(`[data-pref="${select.dataset.pref}"]`).forEach(other => { other.value = select.value; });
      if (select.dataset.pref === "responseLength") {
        wrap.querySelector("#narrative-length-source").textContent = responseLengthSource(select.value, storyLocal);
      }
      refreshInstructionCards(wrap);
    }));
    refreshNight();
    wrap.querySelectorAll("[data-style-pack]").forEach(btn => btn.addEventListener("click", () => {
      btn.classList.toggle("active");
      btn.setAttribute("aria-pressed", btn.classList.contains("active") ? "true" : "false");
      updatePackStatus(wrap);
      refreshNight();
    }));
    updatePackStatus(wrap);
    wrap.querySelectorAll("[data-instruction-item]").forEach(card => bindInstructionCard(wrap, card));
    wrap.querySelector("[data-add-instruction]").onclick = () => {
      const list = wrap.querySelector("[data-instruction-list]");
      if (!list || list.querySelectorAll("[data-instruction-item]").length >= CUSTOM_INSTRUCTION_LIMIT) return;
      list.insertAdjacentHTML("beforeend", instructionCardHTML({ text: "", enabled: true }));
      const card = list.lastElementChild;
      bindInstructionCard(wrap, card);
      card.querySelector("[data-instruction-text]")?.focus();
      refreshInstructionCards(wrap);
    };
    refreshInstructionCards(wrap);
    if (focusInstructions) {
      wrap.classList.add('narrative-instructions-focused');
      const section = wrap.querySelector('#bao-narrative-instructions');
      requestAnimationFrame(() => {
        if (!section?.isConnected) return;
        section.scrollIntoView({ block: 'start', behavior: 'instant' });
        const editor = section.querySelector('[data-instruction-text]') || section.querySelector('[data-add-instruction]');
        editor?.focus({ preventScroll: true });
      });
    }

    wrap.querySelector("[data-narrative-reset]").onclick = () => {
      // Reset is a draft too: closing the dialog must not change a story or its cache prefix.
      openModal({ focusInstructions, draft: defaults });
    };
    wrap.querySelector("[data-narrative-save]").onclick = () => {
      if (!draft && formSnapshot() === initialForm) {
        close();
        return;
      }
      const stylePacks = [...wrap.querySelectorAll("[data-style-pack].active")].map(btn => btn.dataset.stylePack);
      const customInstructions = [...wrap.querySelectorAll("[data-instruction-item]")].map(card => ({
        text: card.querySelector("[data-instruction-text]")?.value || "",
        enabled: Boolean(card.querySelector("[data-instruction-enabled]")?.checked)
      }));
      const storyExtras = [...wrap.querySelectorAll("[data-story-extra]:checked")].map(input => input.dataset.storyExtra);
      // Preserve saved ordering: DOM order is presentation, not a prompt migration.
      const retainOrder = (previous, chosen) => [
        ...previous.filter(key => chosen.includes(key)),
        ...chosen.filter(key => !previous.includes(key))
      ];
      const next = normalizePrefs({ ...prefs,
        stylePacks: retainOrder(prefs.stylePacks, stylePacks),
        storyExtras: retainOrder(prefs.storyExtras, storyExtras), customInstructions });
      wrap.querySelectorAll("[data-pref]").forEach(el => {
        if (el.value !== initialValues.get(el)) next[el.dataset.pref] = el.value;
      });
      wrap.querySelectorAll("[data-pref-check]").forEach(el => {
        if (el.checked !== initialChecks.get(el)) next[el.dataset.prefCheck] = Boolean(el.checked);
      });
      wrap.querySelectorAll("[data-pref-text]").forEach(el => {
        if (el.value !== initialTexts.get(el)) next[el.dataset.prefText] = el.value;
      });
      const normalized = normalizePrefs(next);
      // A no-op save must not materialize defaults in an old story or autosave it.
      if (JSON.stringify(normalized) === JSON.stringify(activePrefs())) {
        close();
        return;
      }
      if (storyLocal) {
        App.config.narrative = clonePrefs(normalized);
        App.saveStory?.(false);
      } else {
        settings = normalized;
        save();
      }
      close();
      updateBuilderSummary();
      updateChatButtonState();
    };
  };

  const buildPreferencePrompt = (input, { includeCustom = true } = {}) => {
    const prefs = normalizePrefs(input);
    const lines = [];
    const selected = new Set(prefs.stylePacks);
    const tones = [];
    const focuses = [];

    if (selected.has("female_kfilm")) {
      tones.push("克制的韓式電影感");
      focuses.push("角色距離、微表情、停頓、關係暗流與對話留白");
    }
    if (selected.has("male_visual")) {
      tones.push("視覺凝視取向");
      focuses.push("外觀、服裝、姿態與身體動態");
    }
    if (selected.has("cinematic")) {
      tones.push("電影鏡頭式");
      focuses.push("可觀察動作、空間、聲音、光線與視線移動");
    }
    if (selected.has("action_realism")) {
      tones.push("動作寫實");
      focuses.push("發力、接觸或著力、力量傳遞、平衡改變與環境後果");
    }
    if (tones.length) {
      lines.push(`融合${tones.join("、")}的敘事取向；重點放在${focuses.join("；")}。相近要求合併處理，不要為了同時呈現多種風格而重複描寫。`);
    }
    if (selected.has("natural")) {
      lines.push("語言與對白保持自然口語，允許停頓、打岔與不完整句，減少模板式華麗修辭。");
    }
    if (selected.has("male_blunt")) {
      lines.push("採用直白粗獷、貼近日常說話的語感；視角色性格可用粗口與短句，避免花俏隱喻和刻意文雅。需要描寫時重視當下可觀察的聲音、神情、距離、動作與段落節奏；不強加於無關場景。親密互動尊重角色的同意與界線，不把拒絕或猶豫擅自改寫成同意。");
    }

    if (selected.has("tender")) lines.push("從對話、微小動作與距離變化細膩呈現情感，保留關係發展空間，不預設角色愛上玩家。");
    if (selected.has("suspense")) lines.push("用可觀察的異常與線索營造懸疑，循序揭露已有依據的資訊，不擅自改寫世界或強塞反轉。");
    if (selected.has("literary")) lines.push("以具體意象、含蓄語句與適度留白留下餘韻，避免浮誇修辭與重複抒情。");
    if (selected.has("realist_subtext")) lines.push("採寫實留白的敘事方式：以符合人物習慣的具體行動、生活細節和對話潛台詞呈現情緒，避免情緒標籤、萬用情話、複述玩家已做的事，或寫完細節又解釋含意；讓不同角色保有自己的說話方式，不機械堆疊小動作。只在既有上下文有依據時自然呼應舊細節，允許平凡日常與直白表達，不強制伏筆、衝突或每輪轉折。");
    prefs.storyExtras.forEach(key => lines.push(extras[key][2]));
    if (prefs.characterAgency === "reserved") lines.push("角色較少主動開啟新話題或事件，先對當下互動作出合乎人格的回應；仍保有自己的立場與生活。");
    if (prefs.characterAgency === "natural") lines.push("角色依人格、目標與情境自然提出想法或採取行動，不每輪都等待玩家指示，也不搶走玩家選擇。");
    if (prefs.characterAgency === "active") lines.push("角色更常主動提出話題、邀約或可回應的行動；依既有人格與關係推進，不突然改變感情或替玩家答應。");

    if (prefs.matureDrama === "mature") {
      lines.push("以面向成年讀者的成熟文學取向處理複雜情感、慾望、道德困境、浪漫與親密關係。角色可以有矛盾、衝動與錯誤判斷，並承擔其後果；避免自動說教，也不要為了快速恢復和諧而把有價值的衝突過早化解。");
    }
    if (prefs.characterAgency === "autonomous") {
      lines.push("NPC／角色維持自身人格、利益、情緒、關係與資訊邊界，可拒絕、誤解、欺瞞、爭執、逃避、主動接近、強硬表態或犯錯；不要只為迎合玩家就自動改變立場。拒絕與衝突可以成為劇情推進的一部分，但不得把明確拒絕擅自改寫成同意。");
    }

    if (prefs.density === "concise") lines.push("描寫精簡，保留推進劇情所需的關鍵動作、對話與反應。");
    if (prefs.density === "standard") lines.push("描寫保持中等密度，兼顧動作、感官、環境與對話，不重複解釋同一資訊。");
    if (prefs.density === "rich") lines.push("描寫密度高；每段承擔不同資訊，補足動作、感官、環境、因果與場景後果，不靠同義詞堆砌篇幅。");

    if (prefs.responseLength === "short") lines.push("每輪通常以約 300–600 個中文字為目標；若當下只需要一句回應、停頓或短動作，可自然更短，不為湊字數重複。");
    if (prefs.responseLength === "medium") lines.push("每輪通常以約 600–1000 個中文字為目標；依場景需要調整，不為湊字數重複或提前推進未發生內容。");
    if (prefs.responseLength === "long") lines.push(prefs.playerPortrayal === "coauthor"
      ? "每輪通常以約 900–1400 個中文字為目標；以有效內容密度為優先，不為湊字數重複描寫或擴張玩家授權。"
      : "每輪通常以約 900–1400 個中文字為目標；以有效內容密度為優先，不為湊字數重複描寫或替玩家補行動。");

    if (prefs.pacing === "slow") lines.push("敘事慢慢展開：重要互動拆成可回應的小步驟，多保留停頓、觀察與未說完的空間，不主動跳過關鍵過程。");
    if (prefs.pacing === "balanced") lines.push("敘事節奏保持平衡：完整處理本輪行動，再自然推進一個有因果的新節點；重要轉折仍等待玩家回應。");
    if (prefs.pacing === "brisk") lines.push("適時增加有因果的事件與轉折，敘事可較快推進明確且低風險的過程，但遇到重要選擇、關係轉折或不可逆行動時停下，保留玩家決定空間。");
    if (prefs.sceneFocus === "protect") lines.push("【場景投入保護】當玩家與角色正在持續投入眼前的對話或互動時，優先承接該場景，不為補足戲劇密度強塞電話、敲門、新人物或額外危機；安靜、停頓與日常同樣有效。場景可由玩家意願、角色自然行動或已存在的因果收束；NPC 仍可按已知資訊與目標自主離場或回應，世界時間、已確立的時限、危險與合理後果照常發生，不得凍結世界或假造安全。");
    if (prefs.storyExpectation) lines.push(`【玩家場外劇情期待｜非角色意圖】玩家希望探索的方向：${prefs.storyExpectation}。這是敘事方向參考，不是已發生事實、角色內心或 NPC 已知資訊，也不等於玩家角色已採取行動；不得用它強制 NPC 變心、決定結果、保證關係或違背已確立的世界因果。玩家本輪具體言行與角色實際動機優先；若不相容，保留選擇機會或讓期待自然落空。`);

    if (prefs.dialogueBalance === "dialogue") lines.push("提高對話比例，以角色說話、停頓與可觀察反應承載資訊；旁白聚焦必要的動作、環境和節奏，不用長段總結取代對話。");
    if (prefs.dialogueBalance === "balanced") lines.push("對話與描寫保持平衡：讓角色語言、動作、表情與場景資訊互相支撐，不讓任何一邊長時間壓過另一邊。");
    if (prefs.dialogueBalance === "description") lines.push("提高動作、環境、感官與空間描寫比例，但保留角色自然需要說出的對話，不用旁白代替角色立場。");

    if (prefs.paragraphs !== "auto") lines.push(`每輪通常以 ${prefs.paragraphs.replace("-", "–")} 段完成；依場景節奏調整，不為湊段數重複內容。`);

    if (prefs.innerThoughts === "none") lines.push("不直接揭露 NPC 內心，只從行為、表情、語氣與可觀察反應呈現；玩家角色依演繹授權處理。");
    if (prefs.innerThoughts === "restrained") lines.push("NPC 內心只偶爾以短句克制揭露，保留留白；玩家角色依演繹授權處理。");
    if (prefs.innerThoughts === "clear") lines.push("可明確描寫 NPC 的內在想法與矛盾，玩家角色依演繹授權處理。");

    if (prefs.physicalContinuity) lines.push("保持身體與空間連續性：位置、姿態、接觸、施力／受力、衣物與環境變化必須前後有因果，不可無故跳位或重置。");

    if (prefs.intimacyDetailMod) {
      lines.push("玩家已手動開啟親密場景加強 MOD。僅在故事明確涉及已成年角色且為合意的親密互動時生效：保持情緒、表情、呼吸與聲音、姿態、動作、接觸、身體反應、衣物與空間變化的連續性；不要用一句話草率跳過已建立的場景，也不要為了堆細節而重複。角色界線與同意仍依劇情和人物設定處理；實際可生成內容依所選模型與服務商規則。");
    } else {
      if (prefs.intimacy === "fade") lines.push("親密互動可淡化或快速帶過，不要求逐步描寫。");
      if (prefs.intimacy === "emotion") lines.push("親密互動以情緒、信任、距離與關係變化為主，保持必要的動作連續性，不以細節堆疊取代人物關係。");
      if (prefs.intimacy === "continuous") lines.push("親密互動不要無故跳時或省略關鍵轉折；保持距離、姿態、接觸、反應、衣物與場景變化的連續性，並讓角色卡既有的世界觀特徵在相關時自然參與。");
    }

    const customInstructions = effectiveCustomInstructions(prefs.customInstructions, prefs);
    if (includeCustom && customInstructions.length) {
      lines.push(`玩家另加的故事級寫作指令：\n${customInstructions.map(text => `- ${text}`).join("\n")}`);
    }

    if (prefs.playerPortrayal !== "strict") lines.push(`玩家選擇「${portrayalLabels[prefs.playerPortrayal]}」，具體範圍以平台玩家角色演繹授權為準。`);
    if (!lines.length) return "";
    lines.push("以上偏好不得破壞角色卡人格、世界規則、既有事實、玩家控制權或角色資訊邊界。");
    return `【玩家敘事偏好】\n${lines.join("\n")}`;
  };

  const injectBuilder = () => {
    const step = document.querySelector('[data-step-panel="1"]');
    if (!step || document.getElementById("narrative-builder-card")) return;
    const box = document.createElement("div");
    box.id = "narrative-builder-card";
    box.className = "narrative-builder-card";
    box.innerHTML = `<h4>今晚的故事 <span class="chip">可選</span></h4><p>未設定時依作品；曾儲存的偏好會沿用，可在設定中選「依作品原貌」。</p><p class="note" id="narrative-builder-source"></p><div id="narrative-builder-focus" class="narrative-world-focus hidden"></div><div class="narrative-builder-row"><div id="narrative-builder-summary" class="narrative-summary"></div><button type="button" class="secondary" data-open-narrative>選擇今晚的故事</button></div>`;
    step.appendChild(box);
    box.querySelector("[data-open-narrative]").onclick = openModal;
    updateBuilderSummary();
  };

  const bindChatButton = () => {
    const row = document.getElementById("bao-player-settings");
    if (!row) return;
    const existing = row.querySelector("[data-bao-open='narrative']");
    if (existing) {
      updateChatButtonState();
      return;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "secondary";
    btn.dataset.baoOpen = "narrative";
    btn.onclick = openModal;
    row.insertBefore(btn, row.firstChild);
    updateChatButtonState();
  };

  const originalCollect = App.collectConfig.bind(App);
  App.collectConfig = function() {
    const cfg = originalCollect();
    cfg.narrative = clonePrefs(settings);
    return cfg;
  };

  const originalBuild = App.buildSystemPrompt.bind(App);
  App.buildSystemPrompt = function() {
    const base = originalBuild();
    const prefs = resolvedPrefs(this.config);
    const append = window.BAOPromptCache?.appendSection;
    // Preserve the old single-system prompt on mixed-version pages.
    const extra = buildPreferencePrompt(prefs, { includeCustom: !append });
    const fixed = extra ? `${base}\n\n${extra}` : base;
    if (!append) return fixed;
    const instructions = effectiveCustomInstructions(prefs.customInstructions, prefs);
    if (!instructions.length) return fixed;
    const block = [
      "【玩家自訂長期指令】",
      "本輪明示的寫作要求優先於長期寫作偏好；長期寫作偏好優先於預設篇幅、節奏與文風。",
      ...instructions.map(text => `- ${text}`),
      "以上偏好不得破壞角色卡人格、世界規則、既有事實、玩家控制權或角色資訊邊界。"
    ].join("\n");
    // Register a trusted section so headings inside an instruction remain intact.
    // The existing request builder places this block in the current user turn.
    return append(fixed, "dynamic", block);
  };

  const originalRender = App.renderChatShell.bind(App);
  App.renderChatShell = function(fresh = false) {
    originalRender(fresh);
    setTimeout(bindChatButton, 0);
  };

  const originalOpenBuilder = App.openBuilder.bind(App);
  App.openBuilder = function() {
    originalOpenBuilder();
    setTimeout(() => { injectBuilder(); updateBuilderSummary(); }, 0);
  };

  window.BAONarrativeSettings = {
    inspect: (config = App.config) => ({ source: config?.narrative ? "story" : "browser", prefs: clonePrefs(resolvedPrefs(config)) }),
    playerPortrayal,
    playerPortrayalRule,
    observationAllowed,
    get: () => clonePrefs(settings),
    set: value => { settings = normalizePrefs(value); save(); updateBuilderSummary(); updateChatButtonState(); },
    open: openModal,
    openInstructions: () => openModal({ focusInstructions: true }),
    buildPrompt: buildPreferencePrompt,
    authorStyleSuggestions,
    // Resolve the same normalized source used by buildSystemPrompt, including
    // the existing browser-default fallback for legacy stories without narrative.
    hasExplicitResponseLength: (config = App.config) =>
      ["short", "medium", "long"].includes(normalizePrefs(config?.narrative || settings).responseLength),
    classifyInstruction,
    effectiveCustomInstructions: prefs => [...effectiveCustomInstructions(normalizePrefs(prefs).customInstructions, normalizePrefs(prefs))],
    storyExtraLabel: key => extras[key]?.[0],
    summaryItems: prefs => [...summaryItems(prefs)],
    statusLabel: prefs => ({ ...statusLabel(prefs), items: [...statusLabel(prefs).items] })
  };

  ensureStyles();
  const init = () => { injectBuilder(); bindChatButton(); updateBuilderSummary(); updateChatButtonState(); };
  if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", () => setTimeout(init, 150));
  else setTimeout(init, 150);
})();

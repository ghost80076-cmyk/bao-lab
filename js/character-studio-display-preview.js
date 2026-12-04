/* The display preview is a read-only projection of existing overview fields.
   It never reads private prompt data, commits a card, or invokes a model. */
(() => {
  "use strict";
  const form = document.getElementById("studio-form");
  const root = document.getElementById("studio-display-preview");
  if (!form || !root || root.dataset.ready === "true") return;
  const names = new Set(["name","description","avatar","tags","quote","category","rating","mode"]);
  const value = name => String(form.elements.namedItem(name)?.value || "").trim();
  const node = name => root.querySelector("[data-display-" + name + "]");
  const fallback = "assets/bao-bun.svg";
  const image = node("cover");
  const load = node("load-cover");
  const status = node("cover-status");
  let lastCover = null;
  let loadedCover = null;
  let loadingImage = null;
  let coverState = "";

  function externalURL(raw) {
    try {
      if (!/^https:\/\/[^\s]+$/.test(raw)) return null;
      const url = new URL(raw);
      if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
      return url.href;
    } catch (_) { return null; }
  }
  function localURL(raw) {
    return /^assets\/[a-zA-Z0-9_./-]+$/.test(raw)
      && !raw.split("/").includes("..") ? raw : null;
  }
  function setCoverState(message) {
    if (coverState === message) return;
    coverState = message;
    status.textContent = message;
  }
  function cancelImage() {
    if (loadingImage) {
      loadingImage.onload = null;
      loadingImage.onerror = null;
      loadingImage = null;
    }
  }
  function placeholder() {
    if (image.getAttribute("src") !== fallback) image.src = fallback;
    image.alt = "預設作品封面";
  }
  function requestCover(raw, src) {
    cancelImage();
    const next = new Image();
    next.referrerPolicy = "no-referrer";
    loadingImage = next;
    load.hidden = true;
    setCoverState("封面載入中…");
    next.onload = () => {
      if (loadingImage !== next || lastCover !== raw) return;
      loadingImage = null;
      loadedCover = raw;
      image.src = src;
      image.alt = value("name") || "作品封面";
      setCoverState("封面已載入。");
    };
    next.onerror = () => {
      if (loadingImage !== next || lastCover !== raw) return;
      loadingImage = null;
      placeholder();
      load.hidden = !externalURL(raw);
      load.textContent = "重新載入封面";
      setCoverState("封面無法載入，請確認圖片網址。");
    };
    next.src = src;
  }
  function updateCover(raw) {
    if (raw === lastCover) {
      if (loadedCover === raw) image.alt = value("name") || "作品封面";
      return;
    }
    cancelImage();
    lastCover = raw;
    loadedCover = null;
    placeholder();
    load.hidden = true;
    load.textContent = "載入封面圖片";
    if (!raw) { setCoverState("未設定封面，使用預設圖片。"); return; }
    const local = localURL(raw);
    if (local) { requestCover(raw, local); return; }
    if (externalURL(raw)) {
      load.hidden = false;
      setCoverState("外部圖片由你選擇載入；圖片網站可能取得連線資訊。");
      return;
    }
    setCoverState("請使用有效的 HTTPS 圖片網址，或既有作品圖片。");
  }

  function render() {
    node("name").textContent = value("name") || "未命名作品";
    node("description").textContent = value("description") || "這個作品尚未提供簡介。";
    const quote = value("quote");
    node("quote").textContent = quote;
    node("quote").hidden = !quote;
    const category = value("mode") === "world" ? "世界作品" :
      ({female:"女性向",male:"男性向",general:"一般向"})[value("category")] || "一般向";
    node("category").textContent = category;
    const adult = value("rating") === "adult";
    node("rating").textContent = adult ? "成熟內容" : "一般展示";
    node("rating").dataset.kind = adult ? "adult" : "general";
    // Same tag parsing and display limit as the existing card/export and exploration preview.
    const tags = value("tags").split(/[,，\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 8);
    const tagList = node("tags");
    tagList.replaceChildren(...tags.map(tag => {
      const span = document.createElement("span");
      span.textContent = "#" + tag;
      return span;
    }));
    tagList.hidden = !tags.length;
    updateCover(value("avatar"));
  }
  load.addEventListener("click", () => {
    const raw = value("avatar");
    const src = externalURL(raw);
    if (src && raw === lastCover && !loadingImage) requestCover(raw, src);
  });
  for (const event of ["input","change"]) {
    form.addEventListener(event, e => {
      if (names.has(e.target?.name)) render();
    });
  }
  window.addEventListener("bao:character-studio-card-shown", () => {
    // Reset external image consent when the underlying work changes.
    cancelImage();
    lastCover = null;
    loadedCover = null;
    render();
  });
  render();
  root.dataset.ready = "true";
})();

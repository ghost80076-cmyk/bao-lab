/* Same-document history: view records and explicitly owned transient layers.
 * Browser state contains only opaque per-document IDs, never story data or keys.
 */
(() => {
  'use strict';
  if (window.BAOBackNavigation || typeof App === 'undefined' || !App.wrapShowView) return;
  const KEY = '__yoruBack';
  const session = String(Date.now()) + ':' + Math.random().toString(36).slice(2);
  const views = new Map();
  const identities = new WeakMap();
  let identitySeq = 0;
  const identity = value => {
    if (!value || (typeof value !== 'object' && typeof value !== 'function')) return null;
    if (!identities.has(value)) identities.set(value, ++identitySeq);
    return identities.get(value);
  };
  const layers = new Map();
  let seq = 0, current = null, replaying = false, releasing = false, scheduled = false, exiting = false;
  const activeView = () => document.querySelector('.app-shell > main > .view.active')?.id?.replace(/-view$/, '') || '';
  const marker = state => state?.[KEY]?.session === session ? state[KEY] : null;
  const write = (kind, id, replace = false) => {
    try {
      const state = history.state && typeof history.state === 'object' && !Array.isArray(history.state) ? history.state : {};
      history[replace ? 'replaceState' : 'pushState']({...state, [KEY]: {session, kind, id}}, '');
      return true;
    } catch (_) { return false; }
  };
  const capture = view => ({view, character: identity(App.activeCharacter), config: identity(App.config),
    story: identity(window.GameState?.current), scroll: window.scrollY || 0});
  const valid = entry => {
    if (!entry || !document.getElementById(entry.view + '-view')) return false;
    if (['detail','builder','chat'].includes(entry.view) && entry.character !== identity(App.activeCharacter)) return false;
    if (['builder','chat'].includes(entry.view) && entry.config !== identity(App.config)) return false;
    if (entry.view === 'chat' && (!entry.story || entry.story !== identity(window.GameState?.current))) return false;
    return true;
  };
  const init = () => {
    if (current !== null) return;
    const view = activeView();
    if (!view) return;
    current = ++seq; views.set(current, capture(view)); write('view', current, true);
  };
  const live = () => {
    for (const [node, item] of layers) {
      if (!node.isConnected || (node.tagName === 'DIALOG' && !node.open) || item.view !== activeView() ||
          (item.view === 'chat' && item.story !== window.GameState?.current)) layers.delete(node);
    }
    return [...layers.values()].at(-1);
  };
  const sync = () => {
    scheduled = false;
    init();
    if (current === null || releasing || replaying || exiting) return;
    const state = marker(history.state), top = live();
    if (top && state?.kind === 'view' && state.id === current) write('layer', current);
    else if (!top && state?.kind === 'layer' && state.id === current) {
      releasing = true; history.back();
    }
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true; queueMicrotask(sync);
  };
  const track = (node, back) => {
    if (!node?.isConnected || typeof back !== 'function') return;
    init();
    layers.delete(node);
    layers.set(node, {view:activeView(), story:window.GameState?.current, back});
    if (node.tagName === 'DIALOG') node.addEventListener('close', schedule, {once:true});
    schedule();
  };
  // Removal observation is limited to registered owners, not inferred dialogs.
  const observe = () => {
    if (document.body) new MutationObserver(schedule).observe(document.body, {childList:true});
    init();
  };
  if (document.body) observe(); else document.addEventListener('DOMContentLoaded', observe, {once:true});
  const restore = (entry, id) => {
    replaying = true;
    try {
      App.showView(entry.view);
      current = id;
      requestAnimationFrame(() => { if (current === id && activeView() === entry.view) window.scrollTo(0, entry.scroll); });
    } finally { replaying = false; schedule(); }
  };
  const keepCurrent = (replace = false) => {
    const view = activeView();
    if (!view) return;
    current = ++seq; views.set(current, capture(view)); write('view', current, replace);
  };
  let replacingInitialWorkView = false;
  const openInitialWorkView = () => {
    init();
    // A direct work URL has no real home visit in this document. Replace the
    // initial home entry only; subsequent navigation retains normal history.
    replacingInitialWorkView = current === 1 && activeView() === 'home';
    try { return App.showView('explore'); }
    finally { replacingInitialWorkView = false; }
  };
  App.wrapShowView('back-navigation:views', function(next, view, ...args) {
    init();
    const previous = activeView(), oldId = current;
    const old = views.get(oldId);
    if (old && old.view === previous && view !== previous) old.scroll = window.scrollY || 0;
    const result = next(view, ...args);
    const after = activeView();
    if (!replaying && after && previous !== after) {
      const state = marker(history.state);
      current = ++seq; views.set(current, capture(after));
      write('view', current, (replacingInitialWorkView && previous === 'home' && after === 'explore') || (state?.kind === 'layer' && state.id === oldId));
      schedule();
    }
    return result;
  });
  window.addEventListener('popstate', async event => {
    const state = marker(event.state);
    if (!state) { releasing = false; return; } // never trap foreign document history
    const wasReleasing = releasing; releasing = false;
    if (state.id === current) {
      if (state.kind === 'view' && !wasReleasing) {
        const top = live();
        if (top) { try { top.back(); } finally { schedule(); } }
      } else if (state.kind === 'layer' && !live()) write('view', current, true);
      schedule(); return;
    }
    if (exiting) { keepCurrent(); return; }
    // A history jump can skip the layer marker. Preserve the current view
    // and give its registered owner the first back action instead.
    const owner = live();
    if (owner) {
      write('view', current);
      try { owner.back(); } finally { schedule(); }
      return;
    }
    const entry = views.get(state.id);
    if (!valid(entry)) {
      // Do not replay a stale character, builder or story. Consume that old
      // history record instead of repeatedly pushing a new trap entry.
      keepCurrent(true); schedule(); return;
    }
    if (activeView() === 'chat' && entry.view !== 'chat') {
      // Never bypass the existing durable-save exit gate. A draft must remain
      // in the current story rather than being discarded by hardware back.
      if (live() || document.getElementById('user-input')?.value.trim()) {
        window.BAOFeedback?.notify?.('目前故事仍有未完成的操作，請先關閉工具或處理輸入草稿。', 'info');
        keepCurrent(); schedule(); return;
      }
      exiting = true; replaying = true;
      let ok = false;
      try { ok = await App.exitChat(); }
      catch (_) { ok = false; }
      finally { exiting = false; replaying = false; }
      if (!ok) { keepCurrent(); schedule(); return; }
    }
    if (state.kind === 'layer') write('view', state.id, true);
    restore(entry, state.id);
  });
  window.BAOBackNavigation = Object.freeze({track, openInitialWorkView});
})();

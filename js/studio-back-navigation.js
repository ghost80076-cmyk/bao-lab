/* Local studio presentation history; never serialize draft text or credentials. */
(() => {
  'use strict';
  const key = '__yoruStudioBack';
  const session = String(Date.now()) + ':' + Math.random().toString(36).slice(2);
  const routes = new Map(), layers = new Map();
  let id = 0, current = null, replay = false, releasing = false, queued = false;
  const marker = state => state?.[key]?.session === session ? state[key] : null;
  const write = (kind, route, replace = false) => {
    try { history[replace?'replaceState':'pushState']({...history.state,[key]:{session,kind,route}},''); return true; }
    catch (_) { return false; }
  };
  const top = () => {
    for (const [node, action] of layers) if (!node.isConnected || !node.open) layers.delete(node);
    return [...layers.values()].at(-1);
  };
  const sync = () => {
    queued=false;
    if (replay || releasing || current === null) return;
    const state=marker(history.state);
    if (!state || state.route !== current) return;
    if (top() && state.kind==='route') write('layer',current);
    else if (!top() && state.kind==='layer') { releasing=true; history.back(); }
  };
  const schedule=()=>{ if (!queued) {queued=true;queueMicrotask(sync);} };
  const record=(name, restore)=>{
    if (replay || typeof restore!=='function') return;
    if (routes.get(current)?.name===name) return;
    const first=current===null;
    current=++id;routes.set(current,{name,restore});
    const previous=marker(history.state);
    write('route',current,first||previous?.kind==='layer');
    schedule();
  };
  const track=(dialog, back)=>{
    if (!dialog?.open || typeof back!=='function') return;
    layers.delete(dialog);layers.set(dialog,back);
    dialog.addEventListener('close',schedule,{once:true});schedule();
  };
  window.addEventListener('popstate',event=>{
    const state=marker(event.state), wasReleasing=releasing;releasing=false;
    if (!state) return;
    if (state.route===current) {
      if (!wasReleasing && state.kind==='route') top()?.();
      if (state.kind==='layer' && !top()) write('route',current,true);
      schedule();return;
    }
    const route=routes.get(state.route);
    if (!route) return;
    if (top()) { write('route',current);schedule();return; }
    current=state.route;
    if (state.kind==='layer') write('route',current,true);
    replay=true;
    try {route.restore();} finally {replay=false;schedule();}
  });
  window.BAOStudioBackNavigation=Object.freeze({record,track});
})();

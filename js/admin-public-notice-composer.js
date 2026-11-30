/* Official public announcements: local draft, authenticated direct publication. */
(function(root) {
  'use strict';
  const MAX = 50;
  function validate(data) {
    if (data?.version !== 1 || !Array.isArray(data.items) || data.items.length > MAX) throw Error('公告清單格式錯誤或超過 50 筆。');
    const ids = new Set();
    return {version:1,items:data.items.map(item=>{
      if(!item || typeof item.id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id) || ids.has(item.id)
        || typeof item.title!=='string' || !item.title.trim() || item.title.length>120
        || typeof item.body!=='string' || !item.body.trim() || item.body.length>4000
        || typeof item.publishedAt!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(item.publishedAt)
        || !Number.isFinite(Date.parse(item.publishedAt)) || new Date(item.publishedAt).toISOString().replace('.000Z','Z')!==item.publishedAt)
        throw Error('公告 ID、標題、內文或發布時間無效。');
      if(Object.keys(item).some(key=>!['id','title','body','publishedAt'].includes(key)))throw Error('公告含有未支援欄位。');
      ids.add(item.id);
      return {id:item.id,title:item.title,body:item.body,publishedAt:item.publishedAt};
    })};
  }
  function add(data,fields,id,now=new Date()) {
    const current=validate(data);
    const time=fields.publishedAt ? new Date(fields.publishedAt) : now;
    if(!Number.isFinite(time.getTime()))throw Error('發布時間無效。');
    return validate({version:1,items:[{id,title:String(fields.title??'').trim(),body:String(fields.body??'').trim(),publishedAt:time.toISOString().replace(/\.\d{3}Z$/,'Z')},...current.items]});
  }
  function remove(data,id) {
    const current=validate(data);
    if(!current.items.some(item=>item.id===id))throw Error('找不到公告。');
    return {version:1,items:current.items.filter(item=>item.id!==id)};
  }
  if(typeof module==='object'&&module.exports)module.exports={validate,add,remove};
  if(!root?.document)return;
  const doc=root.document,$=id=>doc.getElementById(id);
  const load=$('notice-load'),form=$('notice-compose'),list=$('notice-draft-list'),status=$('notice-status'),download=$('notice-export');
  if(!load||!form||!list||!status||!download)return;
  const submit=form.querySelector('[type=submit]');
  const publish=$('notice-publish-direct'),result=$('notice-publish-result');
  let draft=null,revision=null,busy=false,dirty=false,submitted=false;
  function sync(){
    submit.disabled=busy||!draft||draft.items.length>=MAX;
    download.disabled=busy||!draft||!dirty;
    if(publish)publish.disabled=busy||!draft||!dirty||submitted;
    load.disabled=busy;
    list.replaceChildren();
    if(!draft)return;
    for(const item of draft.items){
      const article=doc.createElement('article');article.className='summary';
      const title=doc.createElement('strong');title.textContent=item.title;
      const body=doc.createElement('p');body.textContent=item.body;body.style.whiteSpace='pre-wrap';body.style.overflowWrap='anywhere';
      const time=doc.createElement('p');time.className='note';time.textContent=item.publishedAt+' · '+(Date.parse(item.publishedAt)>Date.now()?'預定發布':'已到發布時間');
      const button=doc.createElement('button');button.type='button';button.className='secondary';button.textContent='從草稿清單撤下';
      button.onclick=()=>{if(busy||!root.confirm('從待發布清單撤下「'+item.title+'」？不會立即修改正式站。'))return;draft=remove(draft,item.id);dirty=true;sync();status.textContent='已修改本頁草稿；尚未發布。';};
      article.append(title,time,body,button);list.append(article);
    }
  }
  load.onclick=async()=>{
    if(!root.YoruBayAdmin?.isAuthenticated()){status.textContent='請先完成管理員驗證。';return;}
    if(busy||((dirty||form.elements.title.value||form.elements.body.value||form.elements.publishedAt.value)&&!root.confirm('重新讀取會捨棄本頁未發布草稿，確定繼續？')))return;
    busy=true;sync();status.textContent='正在讀取公開公告…';
    try{
      const response=await root.YoruBayAdmin.api('/admin/notices/public',{method:'GET'});
      if(!Number.isSafeInteger(response?.revision)||response.revision<0)throw Error('invalid revision');
      draft=validate(response.feed);revision=response.revision;dirty=false;submitted=false;if(result)result.replaceChildren();form.reset();status.textContent='已讀取 '+draft.items.length+' 筆公告；可新增、撤下及發布。';
    }catch(_){draft=null;revision=null;dirty=false;status.textContent='無法確認目前公告清單，請檢查管理員連線後重試。';}
    finally{busy=false;sync();}
  };
  form.onsubmit=event=>{
    event.preventDefault();if(busy||!draft)return;
    try{
      draft=add(draft,{title:form.elements.title.value,body:form.elements.body.value,publishedAt:form.elements.publishedAt.value},'notice-'+root.crypto.randomUUID());
      dirty=true;form.reset();sync();status.textContent='已加入本頁草稿；尚未發布。';
    }catch(error){status.textContent=error.message;}
  };
  download.onclick=()=>{
    if(busy||!draft||!dirty)return;
    try{
      const raw=JSON.stringify(validate(draft),null,2)+'\n';
      if(raw.length>250000)throw Error('匯出檔案過大，請減少公告。');
      const url=root.URL.createObjectURL(new Blob([raw],{type:'application/json'}));
      const link=doc.createElement('a');link.href=url;link.download='platform-notices.json';link.click();root.setTimeout(()=>root.URL.revokeObjectURL(url),1000);
      status.textContent='已下載公告備份；未變更線上公告。';
    }catch(error){status.textContent=error.message;}
  };
  if(publish&&result)publish.onclick=async()=>{
    if(busy||!draft||revision===null||!dirty||submitted)return;
    if(!root.YoruBayAdmin?.isAuthenticated()){status.textContent='請先完成管理員驗證。';return;}
    if(!root.confirm('確認公告可公開，無玩家個資、私訊或金鑰？發布後，已到發布時間的公告將對所有玩家可見，撤下的公告將停止顯示。'))return;
    busy=true;sync();result.replaceChildren();status.textContent='正在發布官方公告…';
    try{
      const response=await root.YoruBayAdmin.api('/admin/notices/public',{method:'POST',body:JSON.stringify({base_revision:revision,feed:validate(draft),public_confirmed:true})});
      if(!response?.saved||!Number.isSafeInteger(response.revision)||response.revision<revision||JSON.stringify(validate(response.feed))!==JSON.stringify(draft))throw Error('notice_save_unknown');
      revision=response.revision;dirty=false;submitted=false;status.textContent='公告已儲存；已到發布時間的公告可供玩家讀取。';
      result.textContent='目前版本：'+revision;
    }catch(error){
      const code=String(error?.message||'');
      if(code==='notice_base_changed')status.textContent='公告已被其他管理員更新，請先下載草稿備份，再重新讀取核對。';
      else if(code==='notice_id_reused')status.textContent='更新公告內容須使用新 ID，請撤下原公告並新增。';
      else {submitted=true;status.textContent='公告儲存結果未確認，請先下載草稿備份，再重新讀取線上狀態。';}
    }finally{busy=false;sync();}
  };
  sync();
})(typeof window!=='undefined'?window:null);

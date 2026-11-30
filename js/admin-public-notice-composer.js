/* Public notice drafts only. Actual publication remains a reviewed GitHub change. */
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
  const publish=$('notice-publish-pr'),result=$('notice-publish-result');
  let draft=null,baseline=null,busy=false,dirty=false,submitted=false;
  const digest=async feed=>[...new Uint8Array(await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(feed))))].map(n=>n.toString(16).padStart(2,'0')).join('');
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
    if(busy||((dirty||form.elements.title.value||form.elements.body.value||form.elements.publishedAt.value)&&!root.confirm('重新讀取會捨棄本頁未發布草稿，確定繼續？')))return;
    busy=true;sync();status.textContent='正在讀取公開公告…';
    try{
      const response=await root.fetch('data/platform-notices.json',{credentials:'omit',cache:'no-store',redirect:'error'});
      if(!response.ok)throw Error('公告讀取失敗');
      const raw=await response.text();if(raw.length>250000)throw Error('公告檔案過大');
      draft=validate(JSON.parse(raw));baseline=validate(draft);dirty=false;submitted=false;if(result)result.replaceChildren();form.reset();status.textContent='已讀取 '+draft.items.length+' 筆公開公告；尚未發布任何變更。';
    }catch(_){draft=null;baseline=null;dirty=false;status.textContent='無法確認目前公開清單，已停用匯出。請重試。';}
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
      status.textContent='已下載完整公告 JSON；請核對最新 main 並建立 PR，尚未發布。';
    }catch(error){status.textContent=error.message;}
  };
  if(publish&&result)publish.onclick=async()=>{
    if(busy||!draft||!baseline||!dirty||submitted)return;
    if(!root.YoruBayAdmin?.isAuthenticated()){status.textContent='請先完成管理員驗證。';return;}
    if(!root.confirm('確認全部內容可公開，沒有玩家個資、私訊或金鑰？只建立審核 PR，不直接發布。'))return;
    busy=true;sync();result.replaceChildren();status.textContent='正在建立公告審核 PR…';
    try{
      const payload={base_digest:await digest(baseline),feed:validate(draft),public_confirmed:true};
      const response=await root.YoruBayAdmin.api('/admin/notices/publish-pr',{method:'POST',body:JSON.stringify(payload)});
      if(!response?.created||!Number.isSafeInteger(response.pr_number)||response.pr_number<1)throw Error('notice_review_outcome_unknown');
      const link=doc.createElement('a');link.href='https://github.com/ghost80076-cmyk/bao-lab/pull/'+response.pr_number;link.target='_blank';link.rel='noopener noreferrer';link.textContent='審核 PR #'+response.pr_number;result.append(link);
      submitted=true;status.textContent='已建立審核 PR，尚未發布。請核對差異後再合併。';
    }catch(error){
      const code=String(error?.message||'');
      if(code==='notice_base_changed')status.textContent='公開公告已變更，請先下載本頁草稿備份，再重新讀取並核對差異。';
      else if(code==='notice_review_exists_or_reserved'||code==='notice_review_outcome_unknown'){submitted=true;status.textContent='同一草稿可能已建立 PR 或保留分支。請先到 GitHub 核對，勿重複送出。';}
      else if(/not_found|HTTP 404/.test(code))status.textContent='Worker 尚未提供發布接口；可沿用 JSON 匯出與 GitHub 審核。';
      else {submitted=true;status.textContent='建立 PR 未確認成功，請先到 GitHub 核對，再決定是否重新讀取或重試。';}
    }finally{busy=false;sync();}
  };
  sync();
})(typeof window!=='undefined'?window:null);

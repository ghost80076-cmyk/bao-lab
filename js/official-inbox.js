/* Official account inbox. No story APIs, state, storage, or model requests. */
(()=>{
  "use strict";
  const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const button=(text,fn)=>{const n=make("button",text);n.type="button";n.className="secondary";n.addEventListener("click",fn);return n;};
  function mount(root){
    if(!root||root.dataset.inboxMounted)return;
    root.dataset.inboxMounted="1";
    const admin=root.hasAttribute("data-official-admin");
    const path=admin?"/admin/official-inbox":"/me/official-inbox";
    const status=make("p","按需讀取官方帳號訊息，不會傳送故事資料。");status.setAttribute("role","status");
    const list=make("div"),detail=make("div"),heading=make("h3","帳號通知與客服");
    const target=make("input");target.placeholder="公開玩家編號";target.maxLength=80;
    const subject=make("input");subject.placeholder="主旨";subject.maxLength=120;subject.required=true;
    const body=make("textarea");body.placeholder="請勿填寫金鑰、密碼或私人故事內容";body.maxLength=2000;body.required=true;
    const kind=make("select");for(const [value,label] of [["support","客服私訊"],["notice","指定帳號通知"]]){const op=make("option",label);op.value=value;kind.append(op);}
    const label=(text,input)=>{const n=make("label",text);n.append(input);return n;};
    let generation=0,active=false,busy=false,page=0;
    // Keep an identical submission's id across an uncertain network result.
    // Never persist message drafts, credentials or request identifiers.
    let createAttempt=null,replyAttempt=null;
    const attempt=(prior,payload,idField)=>{
      const fingerprint=JSON.stringify(payload);
      return prior?.fingerprint===fingerprint?prior:{fingerprint,data:{...payload,[idField]:crypto.randomUUID()}};
    };
    const reset=()=>{generation++;active=false;busy=false;createAttempt=replyAttempt=null;list.replaceChildren();detail.replaceChildren();subject.value=body.value=target.value="";status.textContent="按需讀取官方帳號訊息。";};
    const api=async(query="",data)=>{
      if(admin)return window.YoruBayAdmin.api(path+query,data?{method:"POST",body:JSON.stringify(data)}:{method:"GET"});
      const headers=new Headers();
      try{const token=String(localStorage.getItem("yorubay:session")||"");if(/^yb_s_[A-Za-z0-9_-]{30,}$/.test(token))headers.set("Authorization","Bearer "+token);}catch(_){}
      if(data)headers.set("Content-Type","application/json");
      const res=await fetch("https://api.yorubay.com"+path+query,{method:data?"POST":"GET",headers,credentials:"include",cache:"no-store",redirect:"error",...(data?{body:JSON.stringify(data)}:{})});
      if(res.status===401)throw Error("請先登入夜灣帳號。");
      if(res.status===503)throw Error("官方帳號通訊暫未開放或服務暫時無法使用。");
      if(!res.ok)throw Error("操作未完成，請重新讀取確認。");
      return res.json();
    };
    const run=async(fn)=>{
      if(busy)return;active=true;busy=true;const mine=++generation;
      const current=()=>active&&generation===mine&&root.isConnected&&(!dialog||dialog.open);
      try{await fn(current);}catch(_){if(current())status.textContent="結果未確認或服務尚未開放，請登入／重新讀取確認；相同內容重送沿用原識別碼，不會自動重送。";}
      finally{if(current())busy=false;}
    };
    async function showList(current){
      const data=await api("?page="+page+(admin&&target.value.trim()?"&player="+encodeURIComponent(target.value.trim()):""));
      if(!current())return;
      list.replaceChildren();detail.replaceChildren();
      status.textContent=data.items.length?"官方帳號訊息（按需更新）":"目前沒有訊息。";
      for(const item of data.items){
        const row=make("div"),title=make("b",(item.unread?"未讀 · ":"")+(item.kind==="notice"?"通知":"客服")+" · "+item.subject);
        row.append(title,make("p",(admin?item.public_id+" · ":"")+(item.closed_at?"已結案／通知":"進行中")+" · "+new Date(item.updated_at).toLocaleString()),button("查看",()=>run(c=>showItem(item.id,c))));list.append(row);
      }
      if(page>0)list.append(button("上一頁",()=>run(async c=>{page--;await showList(c);})));
      if(data.more)list.append(button("下一頁",()=>run(async c=>{page++;await showList(c);})));
    }
    async function showItem(id,current){
      const {item}=await api("?id="+encodeURIComponent(id));
      if(!current())return;
      detail.replaceChildren();
      detail.append(make("h4",item.subject),make("p",item.closed_at?"已結案／通知":"處理中"));
      for(const msg of item.messages){const p=make("p",(msg.actor==="official"?"夜灣官方":"玩家")+" · "+new Date(msg.at).toLocaleString()+"\n"+msg.text);p.style.whiteSpace="pre-wrap";detail.append(p);}
      const mutate=(action,extra={})=>run(async c=>{
        const payload={action,id,revision:item.revision,...extra};
        if(action==="reply"){
          replyAttempt=attempt(replyAttempt,payload,"message_id");
          await api("",replyAttempt.data);
          if(!c())return;
          replyAttempt=null;
        }else await api("",payload);
        if(!c())return;
        await showList(c);
        if(action!=="delete"&&c())await showItem(id,c);
      });
      if(item.unread)detail.append(button("標記已讀",()=>mutate("read")));
      if(item.kind==="support"&&!item.closed_at){
        const reply=make("textarea");reply.maxLength=2000;
        detail.append(label("回覆",reply),button("送出回覆",()=>{if(reply.value.trim()&&confirm("確認傳送這段官方客服文字？"))mutate("reply",{text:reply.value,confirmed:true});}),button("結案",()=>{if(confirm("結案後 90 天清理；確認結案？"))mutate("close");}));
      }
      detail.append(button("刪除整個案件",()=>{if(confirm("確認從正式資料庫刪除此案件與所有回覆？歷史還原資料可能仍暫時保留。"))mutate("delete",{confirmed:true});}));
    }
    const form=make("form");form.autocomplete="off";
    if(admin)form.append(label("收件玩家公開編號（也可用於篩選）",target),label("訊息類型",kind));
    form.append(label("主旨",subject),label("內文",body));
    const send=make("button","送出");send.type="submit";form.append(send);
    form.addEventListener("submit",e=>{e.preventDefault();if(!subject.value.trim()||!body.value.trim()||(admin&&!target.value.trim())||!confirm("確認送出官方通訊？不會傳入 RP。"))return;
      run(async c=>{
        const payload={action:"create",kind:admin?kind.value:"support",subject:subject.value,text:body.value,confirmed:true,...(admin?{player:target.value.trim()}:{})};
        createAttempt=attempt(createAttempt,payload,"id");
        const {item}=await api("",createAttempt.data);
        if(!c())return;
        createAttempt=null;subject.value=body.value="";
        await showList(c);
        if(c())await showItem(item.id,c);
      });
    });
    root.append(heading,make("p","官方通知自發送、客服自結案起保留 90 天。可刪除案件；不含故事紀錄。"),button("讀取帳號通知與客服",()=>run(async c=>{page=0;await showList(c);})),status,list,detail,form);
    const dialog=root.closest("dialog");dialog?.addEventListener("close",()=>{if(!dialog.open)reset();});
    if(!admin){window.addEventListener("storage",e=>{if(e.key==="yorubay:session"||e.key==="yorubay:session:active"||e.key===null)reset();});document.addEventListener("visibilitychange",()=>{if(document.hidden)reset();});}
  }
  window.BAOOfficialInbox=Object.freeze({mount});
  document.querySelectorAll("[data-official-inbox]").forEach(mount);
})();
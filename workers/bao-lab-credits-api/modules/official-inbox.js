import { fail, json, readJsonWithLimit } from "./http.js";
import { playerFor } from "./session-auth.js";
import { adminAuthorized } from "./admin-auth.js";
import { accountAuthAllowed, authNetworkIdentity } from "./account-rate-limit.js";

// Official account communications only. No story, model, media or billing data.
const OFFICIAL_LIMITS = Object.freeze({total:1000, owner:20, messages:30, text:2000, subject:120, retentionDays:90, page:20});
const officialId = value => typeof value==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const officialText = (value,limit) => typeof value==="string" && value.trim().length>0 && value.length<=limit;
const officialMissing = error => /no such table: (?:main\.)?official_cases\b/i.test(String(error?.message));
const officialNow = () => new Date().toISOString();
const officialExpiry = () => new Date(Date.now()+OFFICIAL_LIMITS.retentionDays*86400000).toISOString();
const officialLive = "(expires_at IS NULL OR expires_at > ?)";
const officialColumns = "c.id,c.kind,c.subject,c.revision,c.player_seen,c.admin_seen,c.created_at,c.updated_at,c.closed_at,c.expires_at";
async function ensureOfficialCases(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS official_cases (id TEXT PRIMARY KEY, player_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('notice','support')), subject TEXT NOT NULL, messages_json TEXT NOT NULL, revision INTEGER NOT NULL, player_seen INTEGER NOT NULL, admin_seen INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT, expires_at TEXT)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS official_cases_owner ON official_cases(player_id,updated_at,id)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS official_cases_expiry ON official_cases(expires_at)").run();
}
async function purgeOfficialCases(db){
  // Bounded storage; one daily invocation removes expired cases and accounts
  // that no longer exist. Never touch account, wallet or RP records.
  try{
    await db.prepare("DELETE FROM official_cases WHERE id IN (SELECT c.id FROM official_cases c WHERE c.expires_at<=? OR NOT EXISTS(SELECT 1 FROM accounts a WHERE a.player_id=c.player_id) LIMIT 1000)").bind(officialNow()).run();
  }catch(error){if(!officialMissing(error))throw error;}
}
async function officialOwner(db,id){
  return db.prepare("SELECT p.id,p.public_id FROM players p JOIN accounts a ON a.player_id=p.id WHERE p.id=? AND p.enabled=1 AND a.enabled=1 LIMIT 1").bind(id).first();
}
function officialView(row,admin,detail=false){
  const {id,kind,subject,revision,created_at,updated_at,closed_at,expires_at}=row;
  return {id,kind,subject,revision,created_at,updated_at,closed_at,expires_at,unread:revision>Number(admin?row.admin_seen:row.player_seen),
    ...(admin?{public_id:row.public_id}:{}),...(detail?{messages:JSON.parse(row.messages_json)}:{})};
}
async function officialAccountRoute(request,url,env,db,admin=false){
  const prefix=admin?"/admin/official-inbox":"/me/official-inbox";
  if(url.pathname!==prefix)return null;
  if(!["GET","POST"].includes(request.method))return fail("method_not_allowed",405);
  // Production enablement requires verified cleanup schedule and budget.
  // This gate is server-side, not a player setting.
  if(String(env.OFFICIAL_INBOX_ENABLED||"")!=="1")return fail("official_inbox_unavailable",503);
  let owner=null;
  if(admin){if(!adminAuthorized(request,env))return fail("unauthorized",401);}
  else{
    const session=await playerFor(request,db);
    if(session?.auth_type!=="session"||!session.enabled||!(owner=await officialOwner(db,session.id)))return fail("unauthorized",401);
  }
  if(!await accountAuthAllowed(env,"official-inbox-"+request.method,[admin?"official-admin":owner.id,authNetworkIdentity(request)]))return fail("official_rate_limited",429);
  const now=officialNow(),actor=admin?"official":"player";
  const load=async id=>{
    if(!officialId(id))return null;
    try{return await db.prepare("SELECT "+officialColumns+",messages_json,c.player_id,p.public_id FROM official_cases c JOIN players p ON p.id=c.player_id WHERE c.id=? AND "+officialLive+(admin?"":" AND c.player_id=?")).bind(id,now,...(admin?[]:[owner.id])).first();}
    catch(error){if(officialMissing(error))return null;throw error;}
  };
  try{
    if(request.method==="GET"){
      const id=url.searchParams.get("id");
      if(id){const row=await load(id);return row?json({item:officialView(row,admin,true)}):fail("official_not_found",404);}
      const page=Number(url.searchParams.get("page")||0);
      if(!Number.isInteger(page)||page<0||page>=50)return fail("invalid_official_page",400);
      const target=admin?(url.searchParams.get("player")||"").trim():"";
      if(target.length>80)return fail("invalid_official_player",400);
      let rows;
      try{rows=await db.prepare("SELECT "+officialColumns+",p.public_id FROM official_cases c JOIN players p ON p.id=c.player_id WHERE "+officialLive+(admin?(target?" AND p.public_id=?":""):" AND c.player_id=?")+" ORDER BY c.updated_at DESC,c.id DESC LIMIT 21 OFFSET ?").bind(now,...(admin?(target?[target]:[]):[owner.id]),page*OFFICIAL_LIMITS.page).all();}
      catch(error){if(!officialMissing(error))throw error;rows={results:[]};}
      return json({items:rows.results.slice(0,OFFICIAL_LIMITS.page).map(row=>officialView(row,admin)),more:rows.results.length>OFFICIAL_LIMITS.page});
    }
    const body=await readJsonWithLimit(request,12000);
    if(!body||Array.isArray(body)||typeof body!=="object")return fail("invalid_official_request",400);
    const {action,id,revision}=body;
    if(!officialId(id))return fail("invalid_official_id",400);
    const allowed={create:["action","id","kind","subject","text","player","confirmed"],reply:["action","id","revision","message_id","text","confirmed"],read:["action","id","revision"],close:["action","id","revision"],delete:["action","id","revision","confirmed"]};
    if(!Object.hasOwn(allowed,action)||Object.keys(body).some(key=>!allowed[action].includes(key)))return fail("invalid_official_request",400);
    if(action==="create"){
      const {kind,subject,text,confirmed}=body;
      if(!["notice","support"].includes(kind)||(!admin&&kind!=="support")||(!admin&&body.player!==undefined)||!officialText(subject,120)||!officialText(text,2000)||confirmed!==true)return fail("invalid_official_message",400);
      if(admin){
        if(typeof body.player!=="string"||!body.player.trim()||body.player.length>80)return fail("invalid_official_player",400);
        owner=await db.prepare("SELECT p.id,p.public_id FROM players p JOIN accounts a ON a.player_id=p.id WHERE p.public_id=? AND p.enabled=1 AND a.enabled=1 LIMIT 1").bind(body.player.trim()).first();
        if(!owner)return fail("official_player_not_found",404);
      }
      await ensureOfficialCases(db);
      const prior=await load(id);
      if(prior){
        const first=JSON.parse(prior.messages_json)[0];
        return prior.player_id===owner.id&&prior.kind===kind&&prior.subject===subject.trim()&&first?.actor===actor&&first.text===text.trim()?json({item:officialView(prior,admin,true)}):fail("official_conflict",409);
      }
      const messages=JSON.stringify([{id,actor,text:text.trim(),at:now}]);
      const result=await db.prepare("INSERT OR IGNORE INTO official_cases(id,player_id,kind,subject,messages_json,revision,player_seen,admin_seen,created_at,updated_at,closed_at,expires_at) SELECT ?,?,?,?,?,1,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM official_cases)<1000 AND (SELECT COUNT(*) FROM official_cases WHERE player_id=?)<20").bind(id,owner.id,kind,subject.trim(),messages,admin?0:1,admin?1:0,now,now,kind==="notice"?now:null,kind==="notice"?officialExpiry():null,owner.id).run();
      if(result.meta?.changes!==1)return fail("official_capacity_or_conflict",409);
      return json({item:officialView(await load(id),admin,true)},201);
    }
    if(!Number.isSafeInteger(revision)||revision<1)return fail("invalid_official_revision",400);
    const row=await load(id);
    if(!row)return fail("official_not_found",404);
    const messages=JSON.parse(row.messages_json);
    if(action==="reply"){
      if(body.confirmed!==true||!officialId(body.message_id)||!officialText(body.text,2000))return fail("invalid_official_message",400);
      const prior=messages.find(m=>m.id===body.message_id);
      if(prior)return prior.actor===actor&&prior.text===body.text.trim()?json({item:officialView(row,admin,true)}):fail("official_conflict",409);
    }
    if(row.revision!==revision)return fail("official_conflict",409);
    if(action==="read"){
      const seen=admin?"admin_seen":"player_seen";
      await db.prepare("UPDATE official_cases SET "+seen+"=? WHERE id=? AND player_id=? AND revision=?").bind(revision,id,row.player_id,revision).run();
      return json({item:officialView(await load(id),admin,true)});
    }
    if(action==="delete"){
      if(body.confirmed!==true)return fail("invalid_official_request",400);
      const result=await db.prepare("DELETE FROM official_cases WHERE id=? AND player_id=? AND revision=?").bind(id,row.player_id,revision).run();
      return result.meta?.changes===1?json({deleted:true}):fail("official_conflict",409);
    }
    if(row.kind!=="support"||row.closed_at)return fail("official_case_closed",409);
    let result;
    if(action==="close"){
      result=await db.prepare("UPDATE official_cases SET closed_at=?,expires_at=?,updated_at=?,revision=revision+1 WHERE id=? AND player_id=? AND revision=? AND closed_at IS NULL").bind(now,officialExpiry(),now,id,row.player_id,revision).run();
    }else{
      if(messages.length>=OFFICIAL_LIMITS.messages)return fail("official_case_limit",409);
      messages.push({id:body.message_id,actor,text:body.text.trim(),at:now});
      const seen=admin?"admin_seen":"player_seen";
      result=await db.prepare("UPDATE official_cases SET messages_json=?,updated_at=?,revision=revision+1,"+seen+"=revision+1 WHERE id=? AND player_id=? AND revision=? AND closed_at IS NULL").bind(JSON.stringify(messages),now,id,row.player_id,revision).run();
    }
    return result.meta?.changes===1?json({item:officialView(await load(id),admin,true)}):fail("official_conflict",409);
  }catch(error){
    if(["empty_body","invalid_json","request_too_large"].includes(error?.message))return fail("invalid_official_request",error.message==="request_too_large"?413:400);
    // Avoid dumping message contents, account identifiers or SQL bindings.
    return fail("official_storage_unavailable",503);
  }
}
export { officialAccountRoute, purgeOfficialCases };

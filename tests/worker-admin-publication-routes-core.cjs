const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const workerEntrySource = fs.readFileSync(
  path.join(__dirname, "../workers/bao-lab-credits-api/worker.js"),
  "utf8"
);
const modulePath = path.join(
  __dirname,
  "../workers/bao-lab-credits-api/modules/admin-publication-routes.js"
);
const moduleSource = fs.readFileSync(
  modulePath,
  "utf8"
);

assert.match(
  workerEntrySource,
  /from "\.\/modules\/admin-publication-routes\.js";/,
  "the Worker entry must import the extracted admin publication routes module"
);
assert.doesNotMatch(
  workerEntrySource,
  /function adminPublicationRoute\(/,
  "admin publication route implementation must not remain duplicated in worker.js"
);
assert.match(
  moduleSource,
  /const WorkerAdminPublicationRoutes = \(\(\) => \{/,
  "admin publication endpoints must stay behind their own subroute boundary"
);

const boundaryStart = moduleSource.indexOf(
  "const WorkerAdminPublicationRoutes = (() => {"
);
const boundaryEnd = moduleSource.indexOf(
  "const {\n  adminPublicationRoute,\n} = WorkerAdminPublicationRoutes;"
);
const boundary = moduleSource.slice(
  boundaryStart,
  boundaryEnd
);

for (const route of [
  "/admin/notices/publish-pr",
  "/admin/characters/publish-status",
  "/admin/authors/profile-pr",
  "/admin/characters/publish-pr",
]) {
  assert.ok(boundary.includes(route), `missing publication route: ${route}`);
}

assert.doesNotMatch(
  boundary,
  /"\/admin\/provider-control|"\/admin\/players"|"\/admin\/usage"/,
  "publication subroutes must not absorb provider, player or usage administration"
);

(async () => {
  const {
    WorkerAdminPublicationRoutes,
    adminPublicationRoute,
  } = await import(pathToFileURL(modulePath).href);

  assert.equal(
    WorkerAdminPublicationRoutes.adminPublicationRoute,
    adminPublicationRoute
  );

  const unmatched = await adminPublicationRoute(
    new Request("https://worker.test/admin/players"),
    "/admin/players",
    {}
  );
  assert.equal(unmatched, null);

  const status = await adminPublicationRoute(
    new Request("https://worker.test/admin/characters/publish-status"),
    "/admin/characters/publish-status",
    {}
  );

  assert.equal(status.status, 200);
  const payload = await status.json();
  assert.equal(payload.configured, false);
  assert.equal(payload.mode, "pull_request_only");

  const {adminRoute}=await import(pathToFileURL(path.join(__dirname,"../workers/bao-lab-credits-api/modules/admin-routes.js")).href);
  const {createHash}=require("node:crypto");
  const env={ADMIN_TOKEN:"fixture-admin",GITHUB_TOKEN:"fixture-github",GITHUB_REPO:"ghost80076-cmyk/bao-lab",GITHUB_BASE_BRANCH:"main"};
  const endpoint="https://worker.test/admin/notices/publish-pr";
  const empty={version:1,items:[]}, feed={version:1,items:[{id:"notice-fixture",title:"測試",body:"公開測試",publishedAt:"2026-11-30T00:00:00Z"}]};
  const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const draft={base_digest:hash(empty),feed,public_confirmed:true};
  const db={prepare(){throw Error("notice route must not touch D1");}};
  const request=(body,token="fixture-admin",method="POST")=>new Request(endpoint,{method,headers:{authorization:"Bearer "+token,"content-type":"application/json"},...(method==="POST"?{body:JSON.stringify(body)}:{})});
  const invoke=(body,token,method)=>adminRoute(request(body,token,method),new URL(endpoint),env,db);
  const oldFetch=globalThis.fetch,calls=[];let current=empty,reserved=false,ambiguous=false;
  const sha="a".repeat(40),blob="b".repeat(40);
  globalThis.fetch=async(url,options={})=>{
    const u=new URL(url),p=u.pathname.replace("/repos/"+env.GITHUB_REPO,""),method=options.method||"GET";
    const body=options.body?JSON.parse(options.body):null;calls.push({p,method,body});
    assert.equal(u.origin,"https://api.github.com");
    assert.equal(new Headers(options.headers).get("authorization"),"Bearer fixture-github");
    const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
    if(p==="/git/ref/heads/main")return response({object:{sha}});
    if(p==="/contents/data/platform-notices.json"&&method==="GET"){assert.equal(u.searchParams.get("ref"),sha);return response({sha:blob,content:Buffer.from(JSON.stringify(current)).toString("base64")});}
    if(p==="/git/refs"&&method==="POST"){if(reserved)return response({},422);reserved=true;return response({},201);}
    if(p==="/contents/data/platform-notices.json"&&method==="PUT"){assert.equal(body.sha,blob);assert.match(body.branch,/^notice\/review-[a-f0-9]{40}$/);assert.deepEqual(JSON.parse(Buffer.from(body.content,"base64").toString("utf8")),feed);return response({},201);}
    if(p==="/pulls"&&method==="POST"){assert.equal(body.base,"main");if(ambiguous)throw Error("timeout after possible PR creation");return response({number:123},201);}
    throw Error("unexpected "+method+" "+p);
  };
  try{
    assert.equal((await invoke(draft,"player-token")).status,401);
    assert.equal((await invoke(draft,undefined,"GET")).status,405);
    assert.equal((await invoke({...draft,public_confirmed:false})).status,400);
    assert.equal((await invoke({...draft,feed:{...feed,items:[{...feed.items[0],player_id:"private"}]}})).status,400);
    assert.equal(calls.length,0);
    assert.equal((await invoke({...draft,base_digest:"0".repeat(64)})).status,409);
    assert.equal(calls.filter(c=>c.method!=="GET").length,0);
    const created=await invoke(draft);assert.equal(created.status,201);assert.equal((await created.json()).pr_number,123);
    assert.deepEqual(calls.filter(c=>c.method!=="GET").map(c=>c.p),["/git/refs","/contents/data/platform-notices.json","/pulls"]);
    assert.equal((await invoke(draft)).status,409);assert.equal(calls.filter(c=>c.p==="/pulls").length,1);
    current=feed;
    const changed={...feed,items:[{...feed.items[0],title:"改字"}]};
    assert.equal((await invoke({base_digest:hash(feed),feed:changed,public_confirmed:true})).status,409);
    current=empty;reserved=false;ambiguous=true;
    const uncertain=await invoke(draft);assert.equal(uncertain.status,502);assert.equal((await uncertain.json()).error,"notice_review_outcome_unknown");
    assert.equal(calls.some(c=>c.method==="DELETE"),false);
  }finally{globalThis.fetch=oldFetch;}
  console.log("worker admin publication routes core test passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

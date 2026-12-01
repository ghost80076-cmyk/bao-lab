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
  "/admin/notices/public",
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
  const {publicOfficialNotices}=await import(pathToFileURL(modulePath).href);
  const env={ADMIN_TOKEN:"fixture-admin"};
  const endpoint="https://worker.test/admin/notices/public";
  const empty={version:1,items:[]},feed={version:1,items:[{id:"notice-fixture",title:"測試",body:"公開測試",publishedAt:"2020-01-01T00:00:00Z"},{id:"future",title:"未到時間",body:"不可公開",publishedAt:"2099-01-01T00:00:00Z"}]};
  let row=null,table=false,failRead=false,race=false;const calls=[];
  const db={prepare(sql){const args=[];return {bind(...values){args.push(...values);return this;},
    async first(){calls.push({sql,args});assert.match(sql,/SELECT revision, feed_json FROM official_public_notices/);if(failRead)throw Error("unavailable");if(!table)throw Error("D1_ERROR: no such table: official_public_notices");return row;},
    async run(){calls.push({sql,args});if(sql.startsWith("CREATE TABLE")){table=true;return {success:true,meta:{changes:0}};}
      if(race){race=false;return {success:true,meta:{changes:0}};}
      if(sql.startsWith("INSERT OR IGNORE")&&!row){row={revision:1,feed_json:args[0]};return {success:true,meta:{changes:1}};}
      if(sql.startsWith("UPDATE official_public_notices")&&row?.revision===args[1]){row={revision:row.revision+1,feed_json:args[0]};return {success:true,meta:{changes:1}};}
      return {success:true,meta:{changes:0}};}};}};
  const invoke=(body,token="fixture-admin",method="POST")=>adminRoute(new Request(endpoint,{method,headers:{authorization:"Bearer "+token,"content-type":"application/json"},...(method==="POST"?{body:JSON.stringify(body)}:{})}),new URL(endpoint),env,db);
  const publicRead=()=>publicOfficialNotices(new Request("https://worker.test/public/notices"),db);
  const draft={base_revision:0,feed,public_confirmed:true};
  assert.equal((await invoke(draft,"player-token")).status,401);assert.equal(calls.length,0);
  assert.equal((await invoke({...draft,public_confirmed:false})).status,400);assert.equal(calls.length,0);
  assert.equal((await invoke({...draft,feed:{...feed,items:[{...feed.items[0],player_id:"private"}]}})).status,400);assert.equal(calls.length,0);
  assert.deepEqual(await (await publicRead()).json(),empty);assert.equal(table,false);
  assert.deepEqual(await (await invoke(null,undefined,"GET")).json(),{revision:0,feed:empty});assert.equal(table,false);
  assert.equal((await invoke({...draft,base_revision:1})).status,409);assert.equal(table,false);
  const saved=await invoke(draft);assert.equal(saved.status,200);assert.equal((await saved.json()).revision,1);
  assert.deepEqual(await (await publicRead()).json(),{version:1,items:[feed.items[0]]});
  assert.deepEqual(await (await invoke(null,undefined,"GET")).json(),{revision:1,feed});
  const before=calls.filter(c=>!c.sql.startsWith("SELECT")).length;
  assert.equal((await (await invoke(draft)).json()).revision,1);assert.equal(calls.filter(c=>!c.sql.startsWith("SELECT")).length,before);
  assert.equal((await invoke({...draft,feed:empty})).status,409);
  assert.equal((await invoke({base_revision:1,feed:{version:1,items:[{...feed.items[0],title:"改字"}]},public_confirmed:true})).status,409);
  race=true;assert.equal((await invoke({base_revision:1,feed:empty,public_confirmed:true})).status,409);
  assert.equal((await invoke({base_revision:1,feed:empty,public_confirmed:true})).status,200);
  assert.deepEqual(await (await publicRead()).json(),empty);assert.equal(row.revision,2);
  failRead=true;assert.equal((await publicRead()).status,503);
  assert.equal((await invoke(null,undefined,"GET")).status,503);
  const retired=new URL("https://worker.test/admin/notices/publish-pr");
  assert.equal((await adminRoute(new Request(retired,{method:"POST",headers:{authorization:"Bearer fixture-admin"}}),retired,env,db)).status,410);
  console.log("worker admin publication routes core test passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

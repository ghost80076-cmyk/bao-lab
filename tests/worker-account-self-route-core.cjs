const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const workerEntrySource = fs.readFileSync(
  path.join(__dirname, "../workers/bao-lab-credits-api/worker.js"),
  "utf8"
);
const selfRouteModulePath = path.join(
  __dirname,
  "../workers/bao-lab-credits-api/modules/account-self-route.js"
);
const billingConstantsModulePath = path.join(
  __dirname,
  "../workers/bao-lab-credits-api/modules/billing-constants.js"
);
const selfRouteModuleSource = fs.readFileSync(
  selfRouteModulePath,
  "utf8"
);

assert.match(
  workerEntrySource,
  /from "\.\/modules\/account-self-route\.js";/,
  "the Worker entry must import the extracted account self route module"
);
assert.doesNotMatch(
  workerEntrySource,
  /const WorkerAccountSelfRoute = \(\(\) => \{/,
  "account self route implementation must not remain duplicated in worker.js"
);
assert.match(
  selfRouteModuleSource,
  /const WorkerAccountSelfRoute = \(\(\) => \{/,
  "account self route implementation must live in its module"
);

(async () => {
  const {
    WorkerAccountSelfRoute,
    meRoute,
  } = await import(pathToFileURL(selfRouteModulePath).href);
  const {
    COST_BILLING_MODE,
  } = await import(pathToFileURL(billingConstantsModulePath).href);

  assert.equal(WorkerAccountSelfRoute.meRoute, meRoute);

  let unauthorizedDbCalls = 0;
  const unauthorized = await meRoute(
    new Request("https://api.example.test/me"),
    {},
    {
      prepare() {
        unauthorizedDbCalls += 1;
        throw new Error("unauthenticated requests should stop before the database");
      },
    }
  );
  assert.equal(unauthorized.status, 401);
  assert.deepEqual(await unauthorized.json(), { error: "unauthorized" });
  assert.equal(unauthorizedDbCalls, 0);

  const sessionToken = "yb_s_" + "a".repeat(30);
  const calls = [];
  const db = {
    prepare(sql) {
      const query = String(sql);
      const call = { query, args: [] };
      calls.push(call);
      return {
        bind(...args) {
          call.args = args;
          return this;
        },
        async first() {
          if (/FROM auth_sessions s/.test(query)) {
            return {
              id: "player-1",
              public_id: "YR-PLAYER-1",
              balance_microusd: 765,
              enabled: 1,
              wallet_balance_microusd: 2_500_000,
              wallet_currency: "USD",
              wallet_billing_mode: COST_BILLING_MODE,
              username: "nightpilot",
              display_name: "Night Pilot",
              expires_at: "2099-01-01T00:00:00.000Z",
            };
          }
          if (/FROM api_usage/.test(query)) return { n: 7 };
          if (/FROM account_memberships/.test(query)) return {active:1,expires_at:'2099-01-01T00:00:00.000Z'};
          if (/WHERE founder_number=0/.test(query)) return {founder_number:0};
          if (/FROM account_founders f/.test(query)) return {founder_number:7};
          throw new Error("unexpected query: " + query);
        },
      };
    },
  };

  const response = await meRoute(
    new Request("https://api.example.test/me", {
      headers: { authorization: "Bearer " + sessionToken },
    }),
    {},
    db
  );
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.deepEqual(payload, {
    public_id: "YR-PLAYER-1",
    username: "nightpilot",
    display_name: "Night Pilot",
    auth_type: "session",
    membership:{active:true,expires_at:"2099-01-01T00:00:00.000Z"},
    founder_number:7,
    hosted_media_available:false,
    billing_mode: COST_BILLING_MODE,
    legacy_balance_credits: 765,
    legacy_credit_unit: "100_tokens",
    wallet_balance_microusd: 2_500_000,
    wallet_balance_usd: 2.5,
    wallet_currency: "USD",
    daily_chat_limit: null,
    chat_used_today_utc: 7,
  });
  assert.match(
    response.headers.get("set-cookie") || "",
    new RegExp("^__Host-yorubay_session=" + sessionToken.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"))
  );
  assert.equal(calls.length, 5);
  assert.match(calls[2].query,/datetime\(m.expires_at\)>datetime\('now'\)/);
  assert.deepEqual(calls[2].args,['player-1']);
  assert.match(calls[1].query, /request_kind\s*=\s*'chat'/);
  assert.deepEqual(calls[1].args, ["player-1"]);

  const { DatabaseSync }=require("node:sqlite");
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE players(id TEXT PRIMARY KEY,enabled INTEGER); CREATE TABLE accounts(player_id TEXT PRIMARY KEY,created_at TEXT,enabled INTEGER);");
  const add=(id,date,enabled=1)=>{sqlite.prepare("INSERT INTO players VALUES(?,?)").run(id,enabled);sqlite.prepare("INSERT INTO accounts VALUES(?,?,?)").run(id,date,enabled);};
  add("disabled","2026-01-01",0); add("deleted","2026-01-02"); sqlite.exec("DELETE FROM accounts WHERE player_id='deleted'");
  add("second","2026-02-02"); add("first","2026-02-01"); add("future","2026-12-02T13:58:00Z");
  for(let i=0;i<101;i++) add("extra"+String(i).padStart(3,"0"),"2026-03-01");
  const adapt={prepare(sql){let args=[];return {bind(...a){args=a;return this},first(){return sqlite.prepare(sql).get(...args)},run(){return sqlite.prepare(sql).run(...args)}}},async batch(statements){sqlite.exec("BEGIN");try{for(const stmt of statements)stmt.run();sqlite.exec("COMMIT")}catch(e){sqlite.exec("ROLLBACK");throw e}}};
  const {ensureFounderSnapshot,accountFounderNumber}=await import(pathToFileURL(path.join(__dirname,"../workers/bao-lab-credits-api/modules/session-auth.js")).href);
  const founder=id=>accountFounderNumber(adapt,{id,auth_type:"session",enabled:1});
  await ensureFounderSnapshot(adapt);
  assert.equal(await founder("first"),1);assert.equal(await founder("second"),2);
  assert.equal(await founder("extra097"),100);assert.equal(await founder("extra098"),null);
  for(const id of ["disabled","deleted","future"])assert.equal(await founder(id),null);
  sqlite.exec("DELETE FROM accounts WHERE player_id='first'");add("later-backdated","2026-01-01");
  await ensureFounderSnapshot(adapt);
  assert.equal(await founder("first"),null);assert.equal(await founder("second"),2);assert.equal(await founder("later-backdated"),null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM account_founders WHERE founder_number>0").get().n,100);
  assert.equal(await accountFounderNumber(adapt,{id:"second",auth_type:"legacy",enabled:1}),null);
  sqlite.close();
  console.log("worker account self route core test passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

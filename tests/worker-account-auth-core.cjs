const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const modulePath = path.join(
  __dirname,
  "../workers/bao-lab-credits-api/modules/account-auth.js"
);
const source = fs.readFileSync(modulePath, "utf8");

assert.match(
  source,
  /const WorkerAccountAuth = \(\(\) => \{/,
  "account auth route handlers must stay grouped behind WorkerAccountAuth"
);
for (const helper of [
  "authRegister",
  "authLogin",
  "authLogout",
  "authRecover",
]) {
  assert.match(source, new RegExp("\\b" + helper + "\\b"), "WorkerAccountAuth is missing " + helper);
}

const request = body => new Request("https://api.example.test/auth", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

(async () => {
  const {
    WorkerAccountAuth,
    authRegister,
    authLogin,
    authLogout,
    authRecover,
  } = await import(pathToFileURL(modulePath).href);

  assert.equal(WorkerAccountAuth.authRegister, authRegister);
  assert.equal(WorkerAccountAuth.authLogin, authLogin);
  assert.equal(WorkerAccountAuth.authLogout, authLogout);
  assert.equal(WorkerAccountAuth.authRecover, authRecover);

  const noDb = {
    prepare() {
      throw new Error("database must not be touched for invalid input");
    },
    batch() {
      throw new Error("database must not be touched for invalid input");
    },
  };

  const badRegister = await authRegister(
    request({ username: "x", password: "short" }),
    { REGISTRATION_MODE: "open" },
    noDb
  );
  assert.equal(badRegister.status, 400);
  assert.equal((await badRegister.json()).error, "invalid_registration");

  const badLogin = await authLogin(
    request({ username: "x", password: "short" }),
    {},
    noDb
  );
  assert.equal(badLogin.status, 401);
  assert.equal((await badLogin.json()).error, "invalid_credentials");

  const badRecover = await authRecover(
    request({
      public_id: "bad",
      recovery_code: "short",
      new_password: "short",
    }),
    {},
    noDb
  );
  assert.equal(badRecover.status, 400);
  assert.equal((await badRecover.json()).error, "invalid_recovery_request");

  const deniedEnv = {
    REGISTRATION_MODE: "open",
    AUTH_RATE_LIMITER: {
      async limit() {
        return { success: false };
      },
    },
  };
  const deniedRegister = await authRegister(
    request({
      username: "new-reader",
      display_name: "New Reader",
      password: "long-enough-password",
    }),
    deniedEnv,
    noDb
  );
  assert.equal(deniedRegister.status, 429);
  assert.equal((await deniedRegister.json()).error, "auth_rate_limited");

  const deniedLogin = await authLogin(
    request({
      username: "valid-reader",
      password: "long-enough-password",
    }),
    deniedEnv,
    noDb
  );
  assert.equal(deniedLogin.status, 429);
  assert.equal((await deniedLogin.json()).error, "auth_rate_limited");

  const deniedRecovery = await authRecover(
    request({
      public_id: "YR-ABCD-1234",
      recovery_code: "A".repeat(20),
      new_password: "long-enough-password",
    }),
    deniedEnv,
    noDb
  );
  assert.equal(deniedRecovery.status, 429);
  assert.equal((await deniedRecovery.json()).error, "auth_rate_limited");

  const logout = await authLogout(
    new Request("https://api.example.test/logout", { method: "POST" }),
    noDb
  );
  assert.equal(logout.status, 200);
  assert.equal((await logout.clone().json()).logged_out, true);
  const setCookie = logout.headers.get("set-cookie");
  assert.match(setCookie, /^__Host-yorubay_session=/);
  assert.match(setCookie, /Max-Age=0/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);

  // Real SQLite semantics for the D1 statement, using only synthetic sessions.
  const { DatabaseSync } = require("node:sqlite");
  const { sha256Hex } = await import(pathToFileURL(path.join(path.dirname(modulePath), "crypto.js")).href);
  const sql = new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY, player_id TEXT NOT NULL, revoked_at TEXT, expires_at TEXT NOT NULL)");
  const insert = sql.prepare("INSERT INTO auth_sessions VALUES (?, ?, ?, ?)");
  for (const [token, player, revoked, expiry] of [
    ["device-a", "p1", null, "2099-01-01"], ["device-b", "p1", null, "2099-01-01"],
    ["device-c", "p2", null, "2099-01-01"], ["expired", "p2", null, "2000-01-01"],
    ["revoked", "p2", "2020-01-01", "2099-01-01"],
  ]) insert.run(await sha256Hex(token), player, revoked, expiry);
  const db = { prepare(query) { return { bind(...args) { return { async run() {
    const result = sql.prepare(query).run(...args);
    return { meta: { changes: Number(result.changes) } };
  } }; } }; } };
  const req = token => new Request("https://api.example.test/auth/logout-all", {method:"POST", headers:token?{authorization:"Bearer "+token}:{}});
  for (const token of ["", "unknown", "expired", "revoked"]) {
    assert.equal((await authLogout(req(token),db,true)).status,401);
  }
  const single = await authLogout(req("device-a"),db);
  assert.equal((await single.json()).logged_out,true);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM auth_sessions WHERE player_id='p1' AND revoked_at IS NULL").get().n,1);
  assert.equal((await authLogout(req("device-a"),db,true)).status,401);
  // Recreate the first device, then revoke both sessions.
  insert.run(await sha256Hex("device-a-new"),"p1",null,"2099-01-01");
  const all = await authLogout(req("device-a-new"),db,true);
  assert.deepEqual(await all.json(),{logged_out:true,all_devices:true});
  assert.match(all.headers.get("set-cookie"),/Max-Age=0/);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM auth_sessions WHERE player_id='p1' AND revoked_at IS NULL").get().n,0);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM auth_sessions WHERE player_id='p2' AND revoked_at IS NULL").get().n,2);
  assert.equal((await authLogout(req("device-a-new"),db,true)).status,401);
  sql.close();

  // Execute the actual inline logout handler with a synthetic transport/UI.
  const accountSource=fs.readFileSync(path.join(__dirname,"../account.html"),"utf8");
  const handlerStart = accountSource.indexOf("  var logoutPending=false;");
  assert.notEqual(handlerStart, -1, "logout handler start must exist");
  const handlerEnd = accountSource.indexOf('  document.querySelectorAll("[data-tab]")', handlerStart);
  assert.ok(handlerEnd > handlerStart, "tab event bindings must follow the logout handler");
  const handler = accountSource.slice(handlerStart, handlerEnd);
  assert.ok(handler.includes("async function logout"));
  const vm=require("node:vm");
  const status={textContent:"",isConnected:true};
  const buttons={logout:{}, "logout-all":{}, refresh:{}, "logout-status":status};
  let signedOut=0, shown="", mode="fail", requestPath="";
  const context={legacyToken:"",profile:{id:"test"},authorIdentity:{},authorProfiles:{},
    document:{getElementById:id=>buttons[id]},window:{alert:()=>{}},
    call:async p=>{requestPath=p;if(mode==="fail")throw Error("offline");return mode==="bad"?{}:{logged_out:true,all_devices:mode==="all"};},
    markSignedOut:()=>signedOut++,show:v=>shown=v};
  vm.createContext(context);
  vm.runInContext(handler,context);
  await context.logout(false);
  assert.equal(signedOut,0);assert.equal(shown,"");assert.ok(context.profile);assert.match(status.textContent,/尚未確認/);
  mode="bad";await context.logout(false);assert.equal(signedOut,0);
  mode="single";await context.logout(true);assert.equal(signedOut,0);assert.equal(requestPath,"/auth/logout-all");
  mode="all";await context.logout(true);assert.equal(signedOut,1);assert.equal(shown,"login");assert.equal(context.profile,null);
  console.log("worker account auth standalone ES module test passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

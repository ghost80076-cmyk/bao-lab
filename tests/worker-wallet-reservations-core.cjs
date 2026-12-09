const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

// Execute the production SQL against SQLite, including transaction rollback.
const sqlite = new DatabaseSync(':memory:');
let failLedger = false;
const db = {
  prepare(sql) {
    let values = [];
    const query = {
      bind(...args) { values = args; return query; },
      async first() { return sqlite.prepare(sql).get(...values) ?? null; },
      async all() { return { results: sqlite.prepare(sql).all(...values) }; },
      async run() {
        if (failLedger && sql.includes('INSERT INTO wallet_ledger')) {
          throw new Error('injected ledger failure');
        }
        const result = sqlite.prepare(sql).run(...values);
        return { meta: { changes: Number(result.changes) } };
      },
    };
    return query;
  },
  async batch(queries) {
    sqlite.exec('BEGIN');
    try {
      const results = [];
      for (const query of queries) results.push(await query.run());
      sqlite.exec('COMMIT');
      return results;
    } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  },
};
sqlite.exec(`
  CREATE TABLE wallets(player_id TEXT PRIMARY KEY, balance_microusd INTEGER,
    enabled INTEGER, updated_at TEXT);
  CREATE TABLE api_usage(request_id TEXT PRIMARY KEY, player_id TEXT, status TEXT,
    billing_mode TEXT, pricing_version TEXT, provider TEXT, model TEXT,
    input_tokens INTEGER, fresh_input_tokens INTEGER, cached_tokens INTEGER,
    cache_write_tokens INTEGER, output_tokens INTEGER, reasoning_tokens INTEGER,
    provider_cost_microusd INTEGER, cost_microusd INTEGER, settled_cost_microusd INTEGER,
    balance_before_microusd INTEGER, balance_after_microusd INTEGER);
  CREATE TABLE wallet_ledger(ledger_id TEXT PRIMARY KEY, player_id TEXT, entry_type TEXT,
    amount_microusd INTEGER, balance_before_microusd INTEGER, balance_after_microusd INTEGER,
    request_id TEXT UNIQUE, reference_id TEXT, note TEXT);
  INSERT INTO wallets VALUES ('p', 1000, 1, NULL);
`);
const balance = () => sqlite.prepare('SELECT balance_microusd AS b FROM wallets').get().b;
function pending(id) {
  sqlite.prepare(`INSERT INTO api_usage(request_id, player_id, status, billing_mode,
    pricing_version, provider, model) VALUES (?, 'p', 'pending', 'cost_usd_v2', 'v1', 'g', 'm')`).run(id);
}

(async () => {
  const { ensureWalletReservations, reserveWallet, settleWallet, recoverExpiredWalletReservations } =
    await import(pathToFileURL(path.join(__dirname,
      '../workers/bao-lab-credits-api/modules/wallet-reservations.js')).href);
  await ensureWalletReservations(db);
  await ensureWalletReservations(db);
  const settle = (requestId, actualCost, extra = {}) => settleWallet(db, {
    requestId, playerId: 'p', actualCost, billingMode: 'cost_usd_v2',
    pricingVersion: 'v1', provider: 'g', model: 'm', ...extra,
  });
  await assert.rejects(reserveWallet(db, 'bad', 'p', -1), /invalid_wallet_reservation_amount/);
  await assert.rejects(reserveWallet(db, 'bad', 'p', 1.5), /invalid_wallet_reservation_amount/);
  await assert.rejects(settle('bad', -1), /invalid_wallet_settlement_amount/);
  await assert.rejects(settle('bad', Number.NaN), /invalid_wallet_settlement_amount/);
  pending('a'); pending('b');
  assert.equal(await reserveWallet(db, 'a', 'p', 200), true);
  assert.equal(await reserveWallet(db, 'a', 'p', 200), false);
  assert.equal(await reserveWallet(db, 'b', 'p', 300), true);
  assert.equal(balance(), 500);
  let result = await settle('a', 150);
  assert.equal(result.charged_microusd, 150);
  assert.equal(balance(), 550);
  await settle('a', 150); // Retried settlement cannot debit or add a ledger twice.
  assert.equal(balance(), 550);
  result = await settle('b', 350);
  assert.equal(balance(), 500);
  assert.equal(result.balance_before_microusd - result.balance_after_microusd, 350);
  assert.equal(sqlite.prepare('SELECT SUM(amount_microusd) AS n FROM wallet_ledger').get().n, -500);

  pending('denied');
  assert.equal(await reserveWallet(db, 'denied', 'p', 501), false);
  assert.equal(balance(), 500);
  pending('free');
  assert.equal(await reserveWallet(db, 'free', 'p', 0), true);
  await settle('free', 0);
  assert.equal(balance(), 500);

  pending('rollback');
  await reserveWallet(db, 'rollback', 'p', 100);
  failLedger = true;
  await assert.rejects(settle('rollback', 50), /injected ledger failure/);
  assert.equal(balance(), 400);
  assert.equal(sqlite.prepare("SELECT state FROM wallet_reservations WHERE request_id='rollback'").get().state, 'held');
  assert.equal(sqlite.prepare("SELECT status FROM api_usage WHERE request_id='rollback'").get().status, 'pending');
  failLedger = false;
  await settle('rollback', 0, { refund: true, status: 'failed' });
  await settle('rollback', 0, { refund: true, status: 'failed' });
  assert.equal(balance(), 500);

  pending('expired'); pending('active'); pending('historical');
  await reserveWallet(db, 'expired', 'p', 80);
  await reserveWallet(db, 'active', 'p', 20);
  sqlite.exec("UPDATE wallet_reservations SET created_at=datetime('now','-31 minutes') WHERE request_id='expired'");
  await recoverExpiredWalletReservations(db, 'p');
  await recoverExpiredWalletReservations(db, 'p');
  assert.equal(balance(), 480);
  assert.equal(sqlite.prepare("SELECT status FROM api_usage WHERE request_id='historical'").get().status, 'pending');
  assert.equal(sqlite.prepare("SELECT state FROM wallet_reservations WHERE request_id='active'").get().state, 'held');
  result = await settle('expired', 60); // A late provider response cannot charge after recovery.
  assert.equal(result.state, 'refunded');
  assert.equal(balance(), 480);
  await settle('active', 0, { refund: true, status: 'unverified_refunded' });
  pending('over');
  await reserveWallet(db, 'over', 'p', 100);
  result = await settle('over', 900);
  assert.equal(result.charged_microusd, 500);
  assert.equal(result.settlement_status, 'over_budget');
  assert.equal(balance(), 0);
  assert.equal(sqlite.prepare('SELECT SUM(amount_microusd) AS n FROM wallet_ledger').get().n, -1000);

  // Exercise the real route and Gemini relay parser, without external calls.
  sqlite.exec(`ALTER TABLE api_usage ADD COLUMN request_kind TEXT;
    UPDATE wallets SET balance_microusd = 1000`);
  const { costUsdChatRoute } = await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/cost-chat-settlement.js')).href);
  const env = {
    AWS_RELAY_URL: 'https://relay.test', BAO_INTERNAL_TOKEN: 'test-only',
    MODELS_JSON: JSON.stringify([{ provider: 'gemini', model: 'test-model',
      input_microusd_per_million: 1000000, output_microusd_per_million: 2000000 }]),
  };
  const player = { id: 'p', wallet_enabled: 1, wallet_balance_microusd: 1000 };
  const body = { provider: 'gemini', model: 'test-model', max_output_tokens: 100,
    messages: [{ role: 'user', content: 'hello' }] };
  const call = async () => {
    const response = await costUsdChatRoute(new Request('https://worker.test/v1/chat'), env, db, player, body);
    return { status: response.status, body: await response.json() };
  };
  const originalFetch = global.fetch;
  try {
    global.fetch = async () => Response.json({
      candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 },
    });
    let response = await call();
    assert.equal(response.status, 200);
    assert.equal(response.body.usage.charged_microusd, 30);
    assert.equal(response.body.usage.wallet_balance_microusd, 970);
    assert.equal(balance(), 970);
    // Provider may charge input even when no visible answer is returned.
    global.fetch = async () => Response.json({promptFeedback:{blockReason:"SAFETY"},
      usageMetadata:{promptTokenCount:10,candidatesTokenCount:0,totalTokenCount:10}});
    const refused = await call();
    assert.equal(refused.status,502);
    assert.equal(refused.body.usage.actual_cost_microusd,10);
    assert.equal(refused.body.usage.charged_microusd,10);
    assert.equal(refused.body.usage.settlement_status,"failed_charged");
    assert.equal(balance(),960);
    global.fetch = async () => Response.json({error:{code:400},
      usageMetadata:{promptTokenCount:5,candidatesTokenCount:0,totalTokenCount:5}},{status:400});
    const httpRefused=await call();
    assert.equal(httpRefused.status,502);
    assert.equal(httpRefused.body.usage.charged_microusd,5);
    assert.equal(balance(),955);
    // Keep legacy unknown-cost fallback expectations isolated from new cases.
    sqlite.exec("UPDATE wallets SET balance_microusd=970 WHERE player_id='p'");
    global.fetch = async () => Response.json({
      candidates: [{ content: { parts: [{ text: 'OK' }] } }],
    });
    response = await call();
    assert.equal(response.status, 200);
    assert.equal(response.body.usage.settlement_status, 'unverified_refunded');
    assert.equal(balance(), 970);
    assert.equal(response.body.usage.wallet_balance_microusd, 970);
    global.fetch = async () => { throw new Error('network interruption'); };
    response = await call();
    assert.equal(response.status, 502);
    assert.equal(response.body.billing_refunded, true);
    assert.equal(balance(), 970);
    delete env.BAO_INTERNAL_TOKEN;
    response = await call();
    assert.equal(response.status, 502);
    assert.equal(balance(), 970);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM wallet_reservations WHERE state='held'").get().n, 0);
  } finally { global.fetch = originalFetch; }
  // Real wallet SQL + isolated media service boundary. No live transport.
  const {reserveUsdMediaRequest,settleUsdMediaRequest,runUsdVisionRequest,runUsdImageRequest}=await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/cost-chat-settlement.js')).href);
  sqlite.exec("UPDATE wallets SET balance_microusd=100000 WHERE player_id='p'");
  const mediaConfig={provider:'openai',model:'gpt-image-test',
    text_input_microusd_per_million:5000000,image_input_microusd_per_million:8000000,
    text_output_microusd_per_million:0,image_output_microusd_per_million:30000000};
  const bound={textInput:1000,imageInput:0,textOutput:0,imageOutput:1000};
  const mediaRequest=(id,extra={})=>reserveUsdMediaRequest(db,{
    player,memberAuthorized:true,routeVerified:true,requestId:id,kind:'image_generation',
    config:mediaConfig,pricingVersion:'media-test-v1',trustedUpperBound:bound,...extra,
  });
  const mediaSettle=(id,extra={})=>settleUsdMediaRequest(db,{
    requestId:id,playerId:'p',config:mediaConfig,pricingVersion:'media-test-v1',
    outcome:'success',usage:bound,...extra,
  });
  assert.equal((await mediaRequest('not-member',{memberAuthorized:false})).error,'media_membership_required');
  assert.equal((await mediaRequest('unknown-route',{routeVerified:false})).error,'media_route_unverified');
  assert.equal((await mediaRequest('no-bound',{trustedUpperBound:null})).error,'media_pricing_unverified');
  assert.equal((await mediaRequest('too-expensive',{trustedUpperBound:{...bound,imageOutput:100000}})).error,'insufficient_wallet_balance');
  assert.equal(balance(),100000);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM api_usage WHERE request_kind='image_generation'").get().n,0);

  const first=await mediaRequest('media-refused');
  assert.equal(first.ok,true);
  assert.equal(first.plan.reserveMicrousd,35000);
  assert.match(first.pricingVersion,/^media-v1:[a-f0-9]{64}$/);
  assert.equal(sqlite.prepare("SELECT pricing_version FROM api_usage WHERE request_id='media-refused'").get().pricing_version,first.pricingVersion);
  assert.equal(balance(),65000);
  assert.equal((await mediaSettle('media-refused',{config:{...mediaConfig,text_input_microusd_per_million:9000000}})).error,'media_reservation_mismatch');
  assert.equal((await mediaSettle('media-refused',{config:{...mediaConfig,image_output_microusd_per_million:0}})).error,'media_reservation_mismatch');
  assert.equal(balance(),65000,"changed rates cannot settle an existing hold");
  assert.equal((await mediaRequest('media-invalid-rate',{config:{...mediaConfig,text_output_microusd_per_million:null}})).error,'media_pricing_unverified');
  assert.equal((await mediaRequest('media-refused')).error,'duplicate_media_request');
  assert.equal(balance(),65000);
  assert.equal((await mediaSettle('media-refused',{playerId:'another'})).error,'media_reservation_mismatch');
  assert.equal((await mediaSettle('media-refused',{pricingVersion:'wrong'})).error,'media_reservation_mismatch');
  assert.equal((await mediaSettle('media-refused',{outcome:'provider_rejected',usage:null})).settlement_status,'media_reconciliation_pending');
  assert.equal(balance(),65000);
  sqlite.exec("UPDATE wallet_reservations SET created_at=datetime('now','-31 minutes') WHERE request_id='media-refused'");
  await recoverExpiredWalletReservations(db,'p');
  assert.equal(sqlite.prepare("SELECT state FROM wallet_reservations WHERE request_id='media-refused'").get().state,'media_held');
  assert.equal(balance(),65000,'legacy timeout must not refund media');
  await settle('media-refused',0,{refund:true,status:'failed'});
  assert.equal(balance(),65000,'legacy settlement cannot consume media hold');
  const rejected=await mediaSettle('media-refused',{outcome:'provider_rejected',usage:{...bound,imageOutput:0}});
  assert.equal(rejected.charged_microusd,5000);
  assert.equal(rejected.actual_cost_microusd,5000);
  assert.equal(rejected.settlement_status,'media_failed_charged');
  assert.equal(rejected.pricing_version,first.pricingVersion);
  assert.equal(balance(),95000);
  assert.deepEqual(await mediaSettle('media-refused',{usage:{providerCostMicrousd:10000}}),rejected);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM wallet_ledger WHERE request_id='media-refused'").get().n,1);

  assert.equal((await mediaRequest('media-success')).ok,true);
  assert.equal(balance(),60000);
  const success=await mediaSettle('media-success');
  assert.equal(success.charged_microusd,35000);
  assert.equal(success.settlement_status,'ok');
  assert.equal(balance(),60000);

  await mediaRequest('media-over');
  const over=await mediaSettle('media-over',{usage:{providerCostMicrousd:40000}});
  assert.equal(over.actual_cost_microusd,40000);
  assert.equal(over.charged_microusd,35000,'never exceed authorized reservation');
  assert.equal(over.settlement_status,'over_budget');
  assert.equal(balance(),25000);
  sqlite.exec("UPDATE wallets SET balance_microusd=100000 WHERE player_id='p'");

  await mediaRequest('media-unbilled');
  assert.equal((await mediaSettle('media-unbilled',{confirmedUnbilled:true})).error,'conflicting_media_usage');
  const free=await mediaSettle('media-unbilled',{outcome:'provider_error',usage:null,confirmedUnbilled:true});
  assert.equal(free.charged_microusd,0);
  assert.equal(free.settlement_status,'media_failed_no_charge');
  assert.equal(balance(),100000);

  await mediaRequest('media-platform');
  const platform=await mediaSettle('media-platform',{outcome:'platform_fault'});
  assert.equal(platform.actual_cost_microusd,35000);
  assert.equal(platform.charged_microusd,0);
  assert.equal(balance(),100000);

  await mediaRequest('media-rollback');
  failLedger=true;
  await assert.rejects(mediaSettle('media-rollback'),/injected ledger failure/);
  assert.equal(balance(),65000);
  assert.equal(sqlite.prepare("SELECT state FROM wallet_reservations WHERE request_id='media-rollback'").get().state,'media_held');
  failLedger=false;
  await mediaSettle('media-rollback');
  assert.equal(balance(),65000);

  const visionConfig={provider:'gemini',model:'vision-test',vision_shared_input_rate_verified:true,
    input_microusd_per_million:1000000,output_microusd_per_million:2000000};
  const vision=await mediaRequest('media-vision',{kind:'vision',config:visionConfig,
    trustedUpperBound:2000,requestedMaxOutput:1000});
  assert.equal(vision.plan.reserveMicrousd,4000);
  assert.equal(balance(),61000);
  const visionUsage={input:1000,freshInput:1000,cached:0,cacheWrite:0,output:100,reasoning:0};
  assert.equal((await mediaSettle('media-vision',{config:visionConfig,usage:{...visionUsage,input:999}})).settlement_status,'media_reconciliation_pending');
  const visionResult=await mediaSettle('media-vision',{config:visionConfig,usage:visionUsage});
  assert.equal(visionResult.charged_microusd,1200);
  assert.equal(balance(),63800);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM wallet_reservations WHERE state='media_held'").get().n,0);

  await mediaRequest('media-free-success');
  assert.equal((await mediaSettle('media-free-success',{outcome:'not_dispatched'})).error,'conflicting_media_usage');
  const freeSuccess=await mediaSettle('media-free-success',{usage:{providerCostMicrousd:0}});
  assert.equal(freeSuccess.settlement_status,'ok');
  assert.equal(freeSuccess.charged_microusd,0);
  assert.equal(balance(),63800);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM wallet_ledger WHERE request_id='media-free-success'").get().n,1);
  assert.equal(sqlite.prepare("SELECT state FROM wallet_reservations WHERE request_id='media-free-success'").get().state,'settled');

  // Full internal Vision journey: authenticated session -> exact model ->
  // one mocked upstream generation -> actual transaction -> safe response.
  const visionPlayer={...player,enabled:1,auth_type:'session'};
  const {ensureAccountMemberships,accountMembership}=await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/session-auth.js')).href);
  sqlite.exec("CREATE TABLE players(id TEXT PRIMARY KEY,enabled INTEGER); CREATE TABLE accounts(player_id TEXT PRIMARY KEY,enabled INTEGER); INSERT INTO players VALUES('p',1); INSERT INTO accounts VALUES('p',1)");
  await ensureAccountMemberships(db);
  assert.equal((await accountMembership(db,visionPlayer)).active,false);
  sqlite.exec("INSERT INTO account_memberships(player_id,expires_at) VALUES('p','2099-01-01T00:00:00.000Z')");
  assert.equal((await accountMembership(db,visionPlayer)).active,true);
  assert.equal((await accountMembership(db,{...visionPlayer,auth_type:'legacy'})).active,false);
  const image="data:image/jpeg;base64,"+Buffer.from([
    255,216,255,192,0,11,8,0,64,0,64,1,1,17,0,255,218,0,8,1,1,0,0,63,0,0,255,217,
  ]).toString("base64");
  const visionBody={provider:"gemini",model:"vision-test",max_output_tokens:1000,
    messages:[{role:"user",content:[{type:"text",text:"Look"},{type:"image_url",image_url:{url:image}}]}]};
  const trustedVision=id=>({memberAuthorized:true,routeVerified:true,config:visionConfig,
    pricingVersion:"vision-test-v1",requestId:id,trustedUpperBound:2000});
  const venv={AWS_RELAY_URL:"https://relay.test",BAO_INTERNAL_TOKEN:"test-only"};
  let calls=0;
  const beforeVisionFetch=global.fetch;
  try {
    global.fetch=async (url,init)=>{
      calls++;
      assert.equal(String(url),"https://relay.test/v1/chat");
      const upstream=JSON.parse(init.body);
      assert.equal(upstream.model,"vision-test");
      assert.equal(upstream.payload.contents[0].parts[1].inlineData.data,image.split(",")[1]);
      return Response.json({candidates:[{content:{parts:[{text:"I see it"}]}}],
        usageMetadata:{promptTokenCount:1000,candidatesTokenCount:100,totalTokenCount:1100}});
    };
    const nonMember=await runUsdVisionRequest(venv,db,visionPlayer,{...visionBody,memberAuthorized:true},
      {...trustedVision("nonmember"),memberAuthorized:false});
    assert.equal(nonMember.error,"media_membership_required");
    assert.equal(calls,0);
    sqlite.exec("UPDATE account_memberships SET expires_at='2000-01-01T00:00:00.000Z' WHERE player_id='p'");
    const expiredMember=await runUsdVisionRequest(venv,db,visionPlayer,visionBody,trustedVision("expired-member"));
    assert.equal(expiredMember.error,"media_membership_required");
    sqlite.exec("UPDATE account_memberships SET expires_at='2099-01-01T00:00:00.000Z' WHERE player_id='p'");
    sqlite.exec("UPDATE accounts SET enabled=0 WHERE player_id='p'");
    const disabledMember=await runUsdVisionRequest(venv,db,visionPlayer,visionBody,trustedVision("disabled-member"));
    assert.equal(disabledMember.error,"media_membership_required");
    sqlite.exec("UPDATE accounts SET enabled=1 WHERE player_id='p'");
    assert.equal(calls,0);
    const wrong=await runUsdVisionRequest(venv,db,visionPlayer,{...visionBody,model:"other-model"},trustedVision("wrong-route"));
    assert.equal(wrong.error,"media_route_unverified");
    assert.equal(calls,0);
    const done=await runUsdVisionRequest(venv,db,visionPlayer,visionBody,trustedVision("vision-e2e"));
    assert.equal(done.ok,true);
    assert.equal(done.content,"I see it");
    assert.equal(done.usage.charged_microusd,1200);
    assert.equal(balance(),62600);
    assert.equal(calls,1);
    const duplicate=await runUsdVisionRequest(venv,db,visionPlayer,visionBody,trustedVision("vision-e2e"));
    assert.equal(duplicate.error,"duplicate_media_request");
    assert.equal(calls,1);
    global.fetch=async()=>{calls++;return Response.json({promptFeedback:{blockReason:"SAFETY"},
      usageMetadata:{promptTokenCount:1000,totalTokenCount:1000}})};
    const blocked=await runUsdVisionRequest(venv,db,visionPlayer,visionBody,trustedVision("vision-blocked"));
    assert.equal(blocked.ok,false);
    assert.equal(blocked.usage.charged_microusd,1000);
    assert.equal(blocked.usage.settlement_status,"media_failed_charged");
    assert.equal(balance(),61600);
    global.fetch=async()=>{calls++;throw new Error("simulated timeout");};
    const unknown=await runUsdVisionRequest(venv,db,visionPlayer,visionBody,trustedVision("vision-timeout"));
    assert.equal(unknown.ok,false);
    assert.equal(unknown.usage.settlement_status,"media_reconciliation_pending");
    assert.equal(unknown.usage.charged_microusd,null);
    assert.equal(balance(),57600);
    const settled=await settleUsdMediaRequest(db,{requestId:"vision-timeout",playerId:"p",config:visionConfig,
      pricingVersion:"vision-test-v1",usage:{providerCostMicrousd:750},outcome:"provider_error"});
    assert.equal(settled.charged_microusd,750);
    assert.equal(balance(),60850);
    const notSent=await runUsdVisionRequest({},db,visionPlayer,visionBody,trustedVision("vision-missing-key"));
    assert.equal(notSent.model_called,false);
    assert.equal(notSent.usage.charged_microusd,0);
    assert.equal(balance(),60850);
    assert.equal(calls,3);
  } finally { global.fetch=beforeVisionFetch; }

  // Complete generation service, one upstream call and actual SQLite wallet.
  sqlite.exec("UPDATE wallets SET balance_microusd=1200000 WHERE player_id='p'");
  const flareConfig={...mediaConfig,model:"gpt-image-2.6-flare",image_generation_verified:true};
  const imgBody={provider:"openai",model:flareConfig.model,prompt:"A quiet park",ratio:"1:1",quality:"medium"};
  const imgTrusted=id=>({memberAuthorized:true,routeVerified:true,config:flareConfig,
    pricingVersion:"image-test-v1",requestId:id,trustedUpperBound:bound,confirmedMaxMicrousd:35000});
  const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
  const ou={input_tokens:1000,input_tokens_details:{text_tokens:1000,image_tokens:0},output_tokens:1000,total_tokens:2000};
  const ienv={OPENAI_API_KEY:"test-key"};
  let imageCalls=0;
  const beforeImageFetch=global.fetch;
  try {
    global.fetch=async(url,init)=>{
      imageCalls++;
      assert.equal(String(url),"https://api.openai.com/v1/images/generations");
      assert.equal(init.headers.authorization,"Bearer test-key");
      assert.equal(init.redirect,"error");
      const payload=JSON.parse(init.body);
      assert.deepEqual(payload,{model:flareConfig.model,prompt:"A quiet park",n:1,size:"1024x1024",quality:"medium",output_format:"png"});
      return Response.json({data:[{b64_json:png}],usage:ou});
    };
    const noMember=await runUsdImageRequest(ienv,db,visionPlayer,imgBody,{...imgTrusted("image-no-member"),memberAuthorized:false});
    assert.equal(noMember.error,"media_membership_required");
    const unconfirmed=await runUsdImageRequest(ienv,db,visionPlayer,imgBody,{...imgTrusted("image-unconfirmed"),confirmedMaxMicrousd:1});
    assert.equal(unconfirmed.error,"media_quote_unconfirmed");
    const invalid=await runUsdImageRequest(ienv,db,visionPlayer,{...imgBody,reference:"https://evil.test/image",referenceAuthorized:true},imgTrusted("image-url"));
    assert.equal(invalid.error,"invalid_media_request_or_route");
    const noKey=await runUsdImageRequest({},db,visionPlayer,imgBody,imgTrusted("image-no-key"));
    assert.equal(noKey.model_called,false);
    assert.equal(imageCalls,0);
    assert.equal(balance(),1200000);
    const generated=await runUsdImageRequest(ienv,db,visionPlayer,imgBody,imgTrusted("image-e2e"));
    assert.equal(generated.ok,true);
    assert.deepEqual(generated.image,{mime_type:"image/png",data:png});
    assert.equal(generated.usage.charged_microusd,35000);
    assert.equal(balance(),1165000);
    assert.equal(imageCalls,1);
    const dup=await runUsdImageRequest(ienv,db,visionPlayer,imgBody,imgTrusted("image-e2e"));
    assert.equal(dup.error,"duplicate_media_request");
    assert.equal(imageCalls,1);
    global.fetch=async()=>{imageCalls++;return Response.json({error:{code:"moderation_blocked",message:"private upstream text"},
      usage:{...ou,output_tokens:0,total_tokens:1000}},{status:400});};
    const reject=await runUsdImageRequest(ienv,db,visionPlayer,imgBody,imgTrusted("image-refused-e2e"));
    assert.equal(reject.ok,false);
    assert.equal(reject.usage.charged_microusd,5000);
    assert.equal(reject.usage.settlement_status,"media_failed_charged");
    assert.equal(balance(),1160000);
    assert.doesNotMatch(JSON.stringify(reject),/private upstream text/);
    global.fetch=async()=>{imageCalls++;return Response.json({data:[{url:"https://evil.test/image"}],usage:ou});};
    const unavailable=await runUsdImageRequest(ienv,db,visionPlayer,imgBody,imgTrusted("image-no-download"));
    assert.equal(unavailable.ok,false);
    assert.equal(unavailable.usage.charged_microusd,35000);
    assert.equal(imageCalls,3,"no arbitrary upstream download");
    assert.equal(balance(),1125000);
    global.fetch=async()=>{imageCalls++;throw Error("network");};
    const timeout=await runUsdImageRequest(ienv,db,visionPlayer,imgBody,imgTrusted("image-timeout-e2e"));
    assert.equal(timeout.usage.settlement_status,"media_reconciliation_pending");
    assert.equal(timeout.usage.charged_microusd,null);
    assert.equal(balance(),1090000);
    await settleUsdMediaRequest(db,{requestId:"image-timeout-e2e",playerId:"p",config:flareConfig,
      pricingVersion:"image-test-v1",usage:{providerCostMicrousd:1000},outcome:"provider_error"});
    assert.equal(balance(),1124000);

    const flashConfig={provider:"gemini",model:"gemini-3.1-flash-lite-image",image_generation_verified:true,
      text_input_microusd_per_million:250000,image_input_microusd_per_million:250000,
      text_output_microusd_per_million:1500000,image_output_microusd_per_million:30000000};
    const gBound={textInput:1000,imageInput:0,textOutput:200,imageOutput:1120};
    const gBody={provider:"gemini",model:flashConfig.model,prompt:"A quiet park",ratio:"16:9",quality:"1K"};
    global.fetch=async(url,init)=>{
      imageCalls++;
      assert.equal(String(url),"https://relay.test/v1/chat");
      assert.equal(init.headers["X-YoruBay-Media"],"image_generation");
      assert.deepEqual(JSON.parse(init.body),{model:flashConfig.model,payload:{
        contents:[{role:"user",parts:[{text:"A quiet park"}]}],
        generationConfig:{responseModalities:["TEXT","IMAGE"],imageConfig:{aspectRatio:"16:9",imageSize:"1K"}}}});
      return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:"image/png",data:png}}]}}],
        usageMetadata:{promptTokenCount:1000,promptTokensDetails:[{modality:"TEXT",tokenCount:1000}],
          candidatesTokenCount:1120,candidatesTokensDetails:[{modality:"IMAGE",tokenCount:1120}],
          thoughtsTokenCount:200,totalTokenCount:2320}});
    };
    const gemini=await runUsdImageRequest(venv,db,visionPlayer,gBody,{...imgTrusted("image-gemini"),
      config:flashConfig,trustedUpperBound:gBound,confirmedMaxMicrousd:34150});
    assert.equal(gemini.ok,true);
    assert.equal(gemini.usage.charged_microusd,34150);
    assert.equal(balance(),1089850);
    assert.equal(imageCalls,5);

    const editBound={...bound,imageInput:1000};
    const editTrusted=id=>({...imgTrusted(id),trustedUpperBound:editBound,confirmedMaxMicrousd:43000});
    const noReferenceConsent=await runUsdImageRequest(ienv,db,visionPlayer,{...imgBody,reference:image},editTrusted("edit-no-consent"));
    assert.equal(noReferenceConsent.model_called,false);
    assert.equal(imageCalls,5);
    global.fetch=async(url,init)=>{
      imageCalls++;
      assert.equal(String(url),"https://api.openai.com/v1/images/edits");
      assert.equal(init.headers["content-type"],undefined,"multipart boundary is provided by fetch");
      assert.equal(init.body.get("model"),flareConfig.model);
      assert.equal(init.body.get("n"),"1");
      assert.equal(init.body.get("image[]").type,"image/jpeg");
      return Response.json({data:[{b64_json:png}],usage:{input_tokens:2000,input_tokens_details:{text_tokens:1000,image_tokens:1000},output_tokens:1000,total_tokens:3000}});
    };
    const edited=await runUsdImageRequest(ienv,db,visionPlayer,{...imgBody,reference:image,referenceAuthorized:true},editTrusted("image-edit"));
    assert.equal(edited.ok,true);
    assert.equal(edited.usage.charged_microusd,43000);
    assert.equal(balance(),1046850);
    assert.equal(imageCalls,6);
  } finally {global.fetch=beforeImageFetch;}

  // OpenRouter image requests use the existing key and direct dedicated API,
  // independently of AWS chat routing and OpenAI credentials.
  const routerConfig={...flareConfig,provider:"openrouter",model:"openai/gpt-image-2.6-flare"};
  const routerEnv={OPENROUTER_API_KEY:"router-test-key"};
  const routerBody={...imgBody,provider:"openrouter",model:routerConfig.model};
  const routerTrusted=id=>({...imgTrusted(id),config:routerConfig,pricingVersion:"router-image-test-v1"});
  sqlite.exec("UPDATE wallets SET balance_microusd=1200000 WHERE player_id='p'");
  let routerCalls=0;
  const priorRouterFetch=global.fetch;
  try {
    global.fetch=async(url,init)=>{
      routerCalls++;
      assert.equal(String(url),"https://openrouter.ai/api/v1/images");
      assert.equal(init.headers.authorization,"Bearer router-test-key");
      assert.equal(init.redirect,"error");
      assert.deepEqual(JSON.parse(init.body),{model:routerConfig.model,prompt:"A quiet park",n:1,
        aspect_ratio:"1:1",quality:"medium",output_format:"png",response_format:"b64_json",
        provider:{only:["openai"],allow_fallbacks:false}});
      return Response.json({id:"gen-image-test",data:[{b64_json:png,media_type:"image/png"}],usage:{cost:0.0123}});
    };
    const noKey=await runUsdImageRequest({},db,visionPlayer,routerBody,routerTrusted("router-image-no-key"));
    assert.equal(noKey.model_called,false);
    assert.equal(routerCalls,0);
    const noMember=await runUsdImageRequest(routerEnv,db,visionPlayer,routerBody,{...routerTrusted("router-image-no-member"),memberAuthorized:false});
    assert.equal(noMember.model_called,false);
    const generated=await runUsdImageRequest(routerEnv,db,visionPlayer,routerBody,routerTrusted("router-image-ok"));
    assert.equal(generated.ok,true);
    assert.deepEqual(generated.image,{mime_type:"image/png",data:png});
    assert.equal(generated.usage.charged_microusd,12300);
    assert.equal(balance(),1187700);
    assert.equal(routerCalls,1);
    const duplicate=await runUsdImageRequest(routerEnv,db,visionPlayer,routerBody,routerTrusted("router-image-ok"));
    assert.equal(duplicate.error,"duplicate_media_request");assert.equal(routerCalls,1);
    const trace=sqlite.prepare("SELECT generation_id,route FROM api_request_traces WHERE request_id=?").get("router-image-ok");
    assert.deepEqual({...trace},{generation_id:"gen-image-test",route:"direct_openrouter"});
    const sunConfig={...routerConfig,model:"openai/gpt-image-2.6-sunburst"};
    const sunBody={...routerBody,model:sunConfig.model,reference:image,referenceAuthorized:true};
    const sunTrusted=id=>({...routerTrusted(id),config:sunConfig,trustedUpperBound:{...bound,imageInput:1000},confirmedMaxMicrousd:43000});
    const noConsent=await runUsdImageRequest(routerEnv,db,visionPlayer,{...sunBody,referenceAuthorized:false},sunTrusted("router-image-no-consent"));
    assert.equal(noConsent.model_called,false);assert.equal(routerCalls,1);
    global.fetch=async(url,init)=>{
      routerCalls++;const wire=JSON.parse(init.body);
      assert.equal(wire.model,sunConfig.model);
      assert.deepEqual(wire.input_references,[{type:"image_url",image_url:{url:image}}]);
      assert.equal(wire.n,1);
      return Response.json({data:[{b64_json:png}],usage:{cost:0.02}});
    };
    const edit=await runUsdImageRequest(routerEnv,db,visionPlayer,sunBody,sunTrusted("router-image-edit"));
    assert.equal(edit.ok,true);assert.equal(edit.usage.charged_microusd,20000);assert.equal(balance(),1167700);
    global.fetch=async()=>{routerCalls++;return Response.json({error:{code:"moderation_blocked",message:"private"},usage:{cost:0.005}},{status:400});};
    const refusal=await runUsdImageRequest(routerEnv,db,visionPlayer,routerBody,routerTrusted("router-image-refusal"));
    assert.equal(refusal.ok,false);assert.equal(refusal.usage.charged_microusd,5000);assert.equal(balance(),1162700);
    global.fetch=async()=>{routerCalls++;return Response.json({data:[{url:"https://evil.test/image"}],usage:{cost:0}});};
    const urlOnly=await runUsdImageRequest(routerEnv,db,visionPlayer,routerBody,routerTrusted("router-image-url"));
    assert.equal(urlOnly.ok,false);assert.equal(urlOnly.usage.charged_microusd,0);assert.equal(balance(),1162700);
    for (const [suffix,cost] of [["missing",undefined],["null",null],["string","0"],["negative",-1]]) {
      global.fetch=async()=>{routerCalls++;return Response.json({data:[{b64_json:png}],usage:{cost}});};
      const id="router-image-"+suffix;
      const unknown=await runUsdImageRequest(routerEnv,db,visionPlayer,routerBody,routerTrusted(id));
      assert.equal(unknown.ok,false);assert.equal(unknown.usage.settlement_status,"media_reconciliation_pending");
      assert.equal(unknown.usage.charged_microusd,null);
      await settleUsdMediaRequest(db,{requestId:id,playerId:"p",config:routerConfig,pricingVersion:"router-image-test-v1",
        usage:{providerCostMicrousd:1000},outcome:"provider_error"});
    }
    assert.equal(balance(),1158700);assert.equal(routerCalls,8);
  } finally {global.fetch=priorRouterFetch;}

  // HTTP journey: the production entry stays closed. A server-only test
  // dependency permits the same route to exercise real SQL and mock upstream.
  const {mediaRoute,createHostedMediaRoute}=await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/chat-dispatch.js')).href);
  const {modelConfig}=await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/model-pricing.js')).href);
  const httpPlayer={...visionPlayer,wallet_billing_mode:"cost_usd_v2"};
  const authDb={...db,prepare(sql){if(sql.includes("FROM auth_sessions s"))return {bind(){return this;},async first(){return httpPlayer;}};
    return db.prepare(sql);}};
  const imageRouteConfig={...flareConfig,media_kind:"image_generation",media_pricing_version:"http-test-v1",
    media_live_verified:true,media_verified_transports:["provider_direct"],
    image_verified_bounds:{"1:1|medium|text":bound}};
  const nativeRouteConfig={...visionConfig,media_pricing_version:"http-vision-v1",
    media_live_verified:true,media_verified_transports:["aws_relay"],
    vision_verified_input_upper_bound:2000,vision_verified_request_bytes:10000};
  const httpEnv={...ienv,...venv,MODELS_JSON:JSON.stringify([imageRouteConfig,nativeRouteConfig])};
  assert.equal(modelConfig(httpEnv,"openai",flareConfig.model),null,"image-only models cannot enter text billing");
  sqlite.exec("UPDATE wallets SET balance_microusd=1100000 WHERE player_id='p'");
  const enabledRoute=createHostedMediaRoute({releaseReady:()=>true});
  const {hostedMediaCatalog,reconcileUsdMediaRequest}=await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/cost-chat-settlement.js')).href);
  const {recoverExpiredMediaReservations}=await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/wallet-reservations.js')).href);
  assert.deepEqual(await hostedMediaCatalog(httpEnv,db,httpPlayer,{active:true}),{hosted_media_available:false});
  const releaseEnv={...httpEnv,HOSTED_MEDIA_ENABLED:'1'};
  const released=await hostedMediaCatalog(releaseEnv,db,httpPlayer,{active:true});
  assert.equal(released.hosted_media_available,true);
  assert.deepEqual(released.hosted_image_models,[{provider:'openai',model:flareConfig.model,modes:['1:1|medium|text']}]);
  assert.deepEqual(released.hosted_vision_models,[{provider:visionConfig.provider,model:visionConfig.model}]);
  assert.deepEqual(await hostedMediaCatalog(releaseEnv,db,httpPlayer,{active:false}),{hosted_media_available:false});
  const withoutKey=await hostedMediaCatalog({...releaseEnv,OPENAI_API_KEY:''},db,httpPlayer,{active:true});
  assert.equal(withoutKey.hosted_image_models.length,0);assert.equal(withoutKey.hosted_vision_models.length,1);
  const routerRouteConfig={...routerConfig,media_kind:"image_generation",media_pricing_version:"router-release-test",
    media_live_verified:true,media_verified_transports:["direct_openrouter"],image_verified_bounds:{"1:1|medium|text":bound}};
  const routerReleaseEnv={...releaseEnv,OPENAI_API_KEY:"",AWS_RELAY_URL:"",BAO_INTERNAL_TOKEN:"",
    OPENROUTER_API_KEY:"router-test-key",MODELS_JSON:JSON.stringify([imageRouteConfig,nativeRouteConfig,routerRouteConfig])};
  const routerCatalog=await hostedMediaCatalog(routerReleaseEnv,db,httpPlayer,{active:true});
  assert.deepEqual(routerCatalog.hosted_image_models,[{provider:"openrouter",model:routerConfig.model,modes:["1:1|medium|text"]}]);
  assert.deepEqual(routerCatalog.hosted_vision_models,[]);
  assert.deepEqual(await hostedMediaCatalog({...routerReleaseEnv,OPENROUTER_API_KEY:""},db,httpPlayer,{active:true}),{hosted_media_available:false});
  const postMedia=(handler,route,body)=>handler(new Request("https://worker.test"+route,{
    method:"POST",headers:{authorization:"Bearer test-session","content-type":"application/json"},body:JSON.stringify(body)
  }),httpEnv,authDb);
  let httpCalls=0;
  const httpFetch=global.fetch;
  try {
    global.fetch=async(url,init)=>{httpCalls++;return Response.json({data:[{b64_json:png}],usage:ou});};
    const closed=await postMedia(mediaRoute,"/media/quote",{...imgBody,kind:"image_generation",releaseReady:true});
    assert.equal(closed.status,503);
    assert.equal(httpCalls,0);
    sqlite.exec("UPDATE wallets SET balance_microusd=999999 WHERE player_id='p'");
    const below=await postMedia(enabledRoute,"/media/quote",{...imgBody,kind:"image_generation"});
    assert.equal((await below.json()).error,"media_minimum_lights");
    assert.equal(httpCalls,0);
    sqlite.exec("UPDATE wallets SET balance_microusd=1000000 WHERE player_id='p'");
    assert.equal((await postMedia(enabledRoute,"/media/quote",{...imgBody,kind:"image_generation"})).status,200);
    sqlite.exec("UPDATE wallets SET balance_microusd=1100000 WHERE player_id='p'");
    const quoteResponse=await postMedia(enabledRoute,"/media/quote",{...imgBody,kind:"image_generation",trustedUpperBound:0});
    assert.equal(quoteResponse.status,200);
    const quote=await quoteResponse.json();
    assert.equal(quote.max_microusd,35000);
    assert.equal(quote.wallet_balance_microusd,1100000);
    assert.doesNotMatch(JSON.stringify(quote),/quiet park|test-key/);
    assert.equal(httpCalls,0);
    const confirmed={...imgBody,request_id:"12345678-1234-4123-8123-123456789012",
      quote_id:quote.quote_id,confirmed_max_microusd:quote.max_microusd};
    const changed=await postMedia(enabledRoute,"/media/generate",{...confirmed,prompt:"different"});
    assert.equal(changed.status,409);
    assert.equal(httpCalls,0);
    const fakePrice=await postMedia(enabledRoute,"/media/generate",{...confirmed,confirmed_max_microusd:1});
    assert.equal(fakePrice.status,409);
    assert.equal(httpCalls,0);
    const imageResult=await postMedia(enabledRoute,"/media/generate",confirmed);
    assert.equal(imageResult.status,200);
    const imageJson=await imageResult.json();
    assert.equal(imageJson.image.data,png);
    assert.equal(imageJson.usage.charged_microusd,35000);
    assert.equal(imageJson.usage.wallet_balance_usd,1.065);
    assert.equal(httpCalls,1);
    const replay=await postMedia(enabledRoute,"/media/generate",confirmed);
    assert.equal(replay.status,409);
    assert.equal(httpCalls,1);
    const vq=await postMedia(enabledRoute,"/media/quote",{...visionBody,kind:"vision"});
    assert.equal(vq.status,200);
    const vquote=await vq.json();
    assert.equal(vquote.max_microusd,4000);
    global.fetch=async()=>{httpCalls++;return Response.json({candidates:[{content:{parts:[{text:"I see it"}]}}],
      usageMetadata:{promptTokenCount:1000,candidatesTokenCount:100,totalTokenCount:1100}});};
    const vr=await postMedia(enabledRoute,"/media/vision",{...visionBody,request_id:"12345678-1234-4123-8123-123456789013",
      quote_id:vquote.quote_id,confirmed_max_microusd:vquote.max_microusd});
    assert.equal(vr.status,200);
    assert.equal((await vr.json()).content,"I see it");
    assert.equal(balance(),1063800);
    // Unknown charge is held, then resolved only against its original rate
    // snapshot and independently reviewed evidence. No automatic provider retry.
    global.fetch=async()=>{httpCalls++;throw Error("timeout");};
    const pendingId="12345678-1234-4123-8123-123456789014";
    const pending=await postMedia(enabledRoute,"/media/generate",{...confirmed,request_id:pendingId});
    assert.equal(pending.status,202);
    assert.equal(balance(),1028800);
    const fullId="p:"+pendingId;
    const snapshot=sqlite.prepare("SELECT * FROM wallet_media_accounting WHERE request_id=?").get(fullId);
    assert.ok(snapshot.deadline_at);assert.doesNotMatch(snapshot.pricing_snapshot,/quiet park|test-key/);
    assert.equal((await reconcileUsdMediaRequest(db,{requestId:fullId,playerId:"p",usage:{providerCostMicrousd:2000},outcome:"provider_error"})).ok,false);
    const reconciled=await reconcileUsdMediaRequest(db,{requestId:fullId,playerId:"p",usage:{providerCostMicrousd:2000},
      outcome:"provider_error",evidenceRef:"invoice:test-123"});
    assert.equal(reconciled.charged_microusd,2000);assert.equal(balance(),1061800);
    assert.equal(sqlite.prepare("SELECT evidence_ref FROM wallet_media_accounting WHERE request_id=?").get(fullId).evidence_ref,"invoice:test-123");
    const repeat=await reconcileUsdMediaRequest(db,{requestId:fullId,playerId:"p",usage:{providerCostMicrousd:2000},
      outcome:"provider_error",evidenceRef:"invoice:test-123"});
    assert.equal(repeat.charged_microusd,2000);assert.equal(balance(),1061800);
    const expireId="12345678-1234-4123-8123-123456789015";
    const expiring=await postMedia(enabledRoute,"/media/generate",{...confirmed,request_id:expireId});
    assert.equal(expiring.status,202);assert.equal(balance(),1026800);
    sqlite.prepare("UPDATE wallet_media_accounting SET deadline_at=datetime('now','-1 minute') WHERE request_id=?").run("p:"+expireId);
    await recoverExpiredMediaReservations(db,"p");
    assert.equal(balance(),1061800);
    const expired=sqlite.prepare("SELECT status,cost_microusd,settled_cost_microusd FROM api_usage WHERE request_id=?").get("p:"+expireId);
    assert.equal(expired.status,"media_unverified_released");assert.equal(expired.cost_microusd,null);assert.equal(expired.settled_cost_microusd,0);
    await recoverExpiredMediaReservations(db,"p");assert.equal(balance(),1061800);
    sqlite.exec("UPDATE account_memberships SET expires_at=NULL WHERE player_id='p'");
    const revoked=await postMedia(enabledRoute,"/media/quote",{...imgBody,kind:"image_generation"});
    assert.equal(revoked.status,403);
    assert.equal(httpCalls,4);
  } finally {global.fetch=httpFetch;}


  // Hosted voice shares the exact same SQL wallet and media quote boundary.
  sqlite.exec("UPDATE account_memberships SET expires_at='2099-01-01T00:00:00Z' WHERE player_id='p'; UPDATE wallets SET balance_microusd=100000 WHERE player_id='p'");
  const speechConfig={provider:"openrouter",model:"example/speech",media_kind:"speech_generation",
    media_pricing_version:"speech-mock-v1",media_live_verified:true,speech_cost_verified:true,
    speech_upstream:"fixture/us",voices:["fixture"],format:"mp3",maxInputBytes:100,maxAudioBytes:1024,speech_max_cost_microusd:5000};
  const speechEnv={...releaseEnv,HOSTED_SPEECH_ENABLED:"1",HOSTED_SPEECH_BUDGET_MICROUSD:"20000",OPENROUTER_API_KEY:"synthetic",
    MODELS_JSON:JSON.stringify([speechConfig])};
  const speechBody={provider:"openrouter",model:speechConfig.model,voice:"fixture",input:"測試"};
  const postSpeech=(route,body,env=speechEnv)=>mediaRoute(new Request("https://worker.test"+route,{
    method:"POST",headers:{authorization:"Bearer test-session","content-type":"application/json"},body:JSON.stringify(body)
  }),env,authDb);
  let generatedSpeech=0,lookups=0,missingCost=false;
  const gid="gen-speechtest1234";
  try {
    global.fetch=async(url,init)=>{
      if(url==="https://openrouter.ai/api/v1/audio/speech"){
        generatedSpeech++;
        assert.deepEqual(JSON.parse(init.body),{model:speechBody.model,voice:speechBody.voice,input:speechBody.input,response_format:"mp3",provider:{only:["fixture/us"],allow_fallbacks:false}});
        return new Response(Uint8Array.of(73,68,51,4),{headers:{"content-type":"audio/mpeg","x-generation-id":gid}});
      }
      assert.equal(url,"https://openrouter.ai/api/v1/generation?id="+gid);
      lookups++;
      return Response.json({data:{id:gid,model:speechConfig.model,is_byok:false,total_cost:missingCost?null:0.0015}});
    };
    assert.equal(modelConfig(speechEnv,"openrouter",speechConfig.model),null);
    const disabled=await postSpeech("/media/quote",{...speechBody,kind:"speech_generation"},{...speechEnv,HOSTED_SPEECH_ENABLED:""});
    assert.equal(disabled.status,400);
    assert.equal(generatedSpeech,0);
    const speechCatalog=await hostedMediaCatalog(speechEnv,db,httpPlayer,{active:true});
    assert.deepEqual(speechCatalog.hosted_speech_models,[{provider:"openrouter",model:speechConfig.model,voices:["fixture"]}]);
    const quoted=await postSpeech("/media/quote",{...speechBody,kind:"speech_generation"});
    assert.equal(quoted.status,200);
    const sq=await quoted.json();
    assert.equal(sq.max_microusd,5000);
    assert.equal(generatedSpeech,0);
    const confirmedSpeech={...speechBody,request_id:"12345678-1234-4123-8123-123456789021",
      quote_id:sq.quote_id,confirmed_max_microusd:sq.max_microusd};
    assert.equal((await postSpeech("/media/speech",{...confirmedSpeech,input:"changed"})).status,409);
    assert.equal((await postSpeech("/media/speech",{...confirmedSpeech,confirmed_max_microusd:1})).status,409);
    assert.equal((await postSpeech("/media/speech",confirmedSpeech,{...speechEnv,MODELS_JSON:JSON.stringify([{...speechConfig,speech_upstream:"other/us"}])})).status,409);
    assert.equal(generatedSpeech,0);
    const speechResult=await postSpeech("/media/speech",confirmedSpeech);
    assert.equal(speechResult.status,200);
    const sj=await speechResult.json();
    assert.equal(sj.audio.data,"SUQzBA==");
    assert.equal(sj.usage.charged_microusd,1500);
    assert.equal(balance(),98500);
    assert.equal(generatedSpeech,1);assert.equal(lookups,1);
    assert.equal((await postSpeech("/media/speech",confirmedSpeech)).status,409);
    assert.equal(generatedSpeech,1);
    missingCost=true;
    const pendingSpeech=await postSpeech("/media/speech",{...confirmedSpeech,request_id:"12345678-1234-4123-8123-123456789022"});
    assert.equal(pendingSpeech.status,202);
    assert.equal((await pendingSpeech.json()).audio,undefined);
    assert.equal(balance(),93500);
    assert.equal(generatedSpeech,2);
    assert.equal(sqlite.prepare("SELECT evidence_ref FROM wallet_media_accounting WHERE request_id=?").get("p:12345678-1234-4123-8123-123456789022").evidence_ref,gid);
    assert.notEqual((await postSpeech("/media/speech",{...confirmedSpeech,request_id:"12345678-1234-4123-8123-123456789023"})).status,200);
    assert.equal(generatedSpeech,2);
    sqlite.exec("UPDATE account_memberships SET expires_at=NULL WHERE player_id='p'");
    assert.equal((await postSpeech("/media/quote",{...speechBody,kind:"speech_generation"})).status,403);
    assert.equal(generatedSpeech,2);
  } finally {global.fetch=httpFetch;}

  // Realtime is a separate accounting class, not an alias for speech generation.
  // Synthetic rates and server evidence only; no live call or public route.
  const {createRealtimeUsageLedger,realtimeUsageCost}=await import(pathToFileURL(path.join(__dirname,
    '../workers/bao-lab-credits-api/modules/realtime-call-usage.js')).href);
  const rtConfig={provider:"openai",model:"fixture-realtime",media_kind:"realtime_call",
    realtime_cost_verified:true,realtime_input_transcription:false,realtime_max_cost_microusd:5000,
    realtime_rates:{text_input:1000000,audio_input:2000000,cached_text_input:500000,cached_audio_input:1000000,text_output:3000000,audio_output:4000000}};
  const usage={total_tokens:22,input_tokens:15,output_tokens:7,
    input_token_details:{text_tokens:10,audio_tokens:5,cached_tokens:5,cached_tokens_details:{text_tokens:3,audio_tokens:2}},
    output_token_details:{text_tokens:2,audio_tokens:5}};
  const created={type:"response.created",response:{id:"resp_fixture"}};
  const done={type:"response.done",response:{id:"resp_fixture",status:"cancelled",usage}};
  const ledger=createRealtimeUsageLedger(rtConfig);
  assert.equal(ledger.record(created),true);
  assert.equal(ledger.finish({terminated:true,completeProviderEvidence:true}),null);
  assert.equal(ledger.record(done),true);
  assert.equal(ledger.record(done),true);
  assert.equal(ledger.finish({terminated:false,completeProviderEvidence:true}),null);
  assert.equal(ledger.finish({terminated:true,completeProviderEvidence:false}),null);
  const actual=ledger.finish({terminated:true,completeProviderEvidence:true});
  assert.deepEqual(actual,{buckets:[7,3,3,2,2,5],providerCostMicrousd:43});
  assert.equal(realtimeUsageCost(rtConfig,actual.buckets),43);
  const incomplete=createRealtimeUsageLedger(rtConfig);incomplete.record(created);
  incomplete.record({...done,response:{...done.response,usage:null}});
  assert.equal(incomplete.finish({terminated:true,completeProviderEvidence:true}),null);
  const conflicting=createRealtimeUsageLedger(rtConfig);conflicting.record(created);conflicting.record(done);
  conflicting.record({...done,response:{...done.response,usage:{...usage,total_tokens:999}}});
  assert.equal(conflicting.finish({terminated:true,completeProviderEvidence:true}),null);
  const asr=createRealtimeUsageLedger(rtConfig);asr.record({type:"conversation.item.input_audio_transcription.completed"});
  assert.equal(asr.finish({terminated:true,completeProviderEvidence:true}),null);
  sqlite.exec("UPDATE wallets SET balance_microusd=1100000 WHERE player_id='p'");
  const rtReserve=(id,extra={})=>reserveUsdMediaRequest(db,{player,memberAuthorized:true,routeVerified:true,
    requestId:id,kind:"realtime_call",config:rtConfig,pricingVersion:"fixture-v1",realtimeBudget:10000,...extra});
  const rtSettle=(id,extra={})=>settleUsdMediaRequest(db,{requestId:id,playerId:"p",config:rtConfig,
    pricingVersion:"fixture-v1",usage:actual,outcome:"cancelled",evidenceRef:"rtc_fixture",
    realtimeTerminated:true,realtimeUsageComplete:true,...extra});
  assert.equal((await rtReserve("rt-no-member",{memberAuthorized:false})).error,"media_membership_required");
  assert.equal((await rtReserve("rt-no-bound",{routeVerified:false})).error,"media_route_unverified");
  assert.equal((await rtReserve("rt-no-budget",{realtimeBudget:null})).error,"media_route_unverified");
  sqlite.exec("UPDATE wallets SET balance_microusd=999999 WHERE player_id='p'");
  assert.equal((await rtReserve("rt-below")).error,"media_minimum_lights");
  sqlite.exec("UPDATE wallets SET balance_microusd=1100000 WHERE player_id='p'");
  assert.equal((await rtReserve("rt-a")).ok,true);assert.equal(balance(),1095000);
  assert.equal((await rtReserve("rt-a")).error,"duplicate_media_request");
  assert.equal((await rtReserve("rt-concurrent")).ok,false);assert.equal(balance(),1095000);
  assert.equal((await rtSettle("rt-a",{realtimeTerminated:false})).settlement_status,"media_reconciliation_pending");
  assert.equal((await rtSettle("rt-a",{usage:null})).settlement_status,"media_reconciliation_pending");
  sqlite.prepare("UPDATE wallet_media_accounting SET deadline_at=datetime('now','-1 minute') WHERE request_id='rt-a'").run();
  await recoverExpiredMediaReservations(db,"p");assert.equal(balance(),1095000);
  assert.equal((await rtSettle("rt-a")).charged_microusd,43);assert.equal(balance(),1099957);
  assert.equal((await rtSettle("rt-a")).charged_microusd,43);assert.equal(balance(),1099957);
  assert.equal((await rtReserve("rt-b")).ok,true);
  assert.equal((await rtSettle("rt-b",{outcome:"not_dispatched",usage:null,confirmedUnbilled:true,
    realtimeTerminated:false,realtimeUsageComplete:false,evidenceRef:null})).charged_microusd,0);
  assert.equal(balance(),1099957);
  const rtEnv={...speechEnv,MODELS_JSON:JSON.stringify([rtConfig])};
  assert.equal(modelConfig(rtEnv,"openai",rtConfig.model),null);
  assert.equal((await hostedMediaCatalog(rtEnv,db,httpPlayer,{active:true})).hosted_media_available,false);
  sqlite.exec("UPDATE account_memberships SET expires_at='2099-01-01T00:00:00Z' WHERE player_id='p'");
  assert.equal((await postSpeech("/media/quote",{kind:"realtime_call",provider:"openai",model:rtConfig.model},rtEnv)).status,400);

  {
    // Same authenticated route and SQL wallet, with a synthetic provider
    // handshake. No real credentials or network request in these fixtures.
    const {createHostedRealtimeRoute,hostedRealtimeConfig,validRealtimeOffer}=await import(pathToFileURL(path.join(__dirname,
      '../workers/bao-lab-credits-api/modules/realtime-call-transport.js')).href);
    const liveFixture={...rtConfig,media_pricing_version:"fixture-v1",media_live_verified:true,
      realtime_provider_bounds_verified:true,realtime_recovery_verified:true,media_verified_transports:["server_controlled_webrtc"],
      realtime_max_turn_cost_microusd:1000,realtime_max_turns:3,realtime_max_output_tokens:128,realtime_session_ms:60000};
    const callEnv={...rtEnv,HOSTED_REALTIME_ENABLED:"1",HOSTED_REALTIME_BUDGET_MICROUSD:"20000",
      OPENAI_API_KEY:"synthetic",MODELS_JSON:JSON.stringify([liveFixture])};
    const callBody={request_id:"12345678-1234-4123-8123-123456789031",sdp:"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n",instructions:"Synthetic selected role"};
    assert.equal(validRealtimeOffer(callBody),true);
    assert.equal(validRealtimeOffer({...callBody,sdp:callBody.sdp+"m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"}),false);
    assert.equal(hostedRealtimeConfig({...callEnv,HOSTED_REALTIME_ENABLED:""}),null);
    assert.equal(hostedRealtimeConfig({...callEnv,MODELS_JSON:JSON.stringify([{...liveFixture,realtime_recovery_verified:false}])}),null);
    const handlers=new Map(),commands=[],calls=[];
    const ws={addEventListener(type,fn){handlers.set(type,fn);},send(raw){commands.push(JSON.parse(raw));},
      accept(){queueMicrotask(()=>handlers.get("message")({data:JSON.stringify({type:"session.created",session:{
        model:liveFixture.model,tools:[],max_output_tokens:128,audio:{input:{turn_detection:{type:"server_vad",create_response:false}}}}})}));},
      close(){}};
    const emit=e=>handlers.get("message")({data:JSON.stringify(e)});
    const route=createHostedRealtimeRoute({fetcher:async(url,init)=>{
      calls.push(url);
      if(url==="https://api.openai.com/v1/realtime/calls"){
        const session=JSON.parse(init.body.get("session"));
        assert.equal(session.audio.input.turn_detection.create_response,false);
        assert.equal(session.model,liveFixture.model);
        assert.equal(init.body.get("sdp"),callBody.sdp);
        return new Response("v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n",{headers:{location:"/v1/realtime/calls/rtc_fixture_route"}});
      }
      if(url.includes("?call_id="))return {status:101,webSocket:ws};
      assert.equal(url,"https://api.openai.com/v1/realtime/calls/rtc_fixture_route/hangup");
      return new Response(null,{status:200});
    }});
    const callAuthDb={...db,prepare(sql){if(sql.includes("FROM auth_sessions s"))return {bind(){return this;},async first(){return {...httpPlayer,wallet_balance_microusd:balance()};}};return db.prepare(sql);}};
    const postCall=(body=callBody,env=callEnv)=>route(new Request("https://worker.test/media/realtime/connect",{
      method:"POST",headers:{authorization:"Bearer test-session","content-type":"application/json"},body:JSON.stringify(body)
    }),env,callAuthDb,{waitUntil(){}});
    sqlite.exec("UPDATE wallets SET balance_microusd=999999 WHERE player_id='p'");
    assert.equal((await postCall()).status,402);assert.equal(calls.length,0);
    sqlite.exec("UPDATE wallets SET balance_microusd=1100000 WHERE player_id='p'");
    assert.equal((await postCall(callBody,{...callEnv,HOSTED_REALTIME_ENABLED:""})).status,503);
    assert.equal((await postCall({...callBody,sdp:callBody.sdp+"m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"})).status,400);
    assert.equal(calls.length,0);
    const connected=await postCall();assert.equal(connected.status,200);
    assert.equal(balance(),1095000);
    const reader=connected.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value),/"type":"answer"/);
    emit({type:"input_audio_buffer.committed",item_id:"fixture_input"});
    assert.equal(commands[0].type,"response.create");
    emit(created);emit(done);
    await reader.cancel();
    assert.equal(calls.at(-1),"https://api.openai.com/v1/realtime/calls/rtc_fixture_route/hangup");
    assert.equal(balance(),1099957);
    assert.equal(sqlite.prepare("SELECT status FROM api_usage WHERE request_id=?").get("p:"+callBody.request_id).status,"media_failed_charged");
    assert.equal((await postCall()).status,409);
    assert.equal(calls.length,3);
  }
  console.log('wallet reservation SQL transaction tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });

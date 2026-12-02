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
  const {reserveUsdMediaRequest,settleUsdMediaRequest}=await import(pathToFileURL(path.join(__dirname,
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
  assert.equal(balance(),65000);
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

  console.log('wallet reservation SQL transaction tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });

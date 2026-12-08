// Every money transition and its audit record commit in one D1 batch.
// Historical pending rows without a reservation are deliberately excluded.
async function ensureWalletReservations(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS wallet_reservations (
      request_id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      reserved_microusd INTEGER NOT NULL CHECK(reserved_microusd >= 0),
      charged_microusd INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL,
      operation_id TEXT,
      balance_before_microusd INTEGER,
      balance_after_microusd INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS wallet_reservations_player_state
      ON wallet_reservations(player_id, state, created_at)`),
  ]);
}

// Paid-media accounting metadata only: never prompts, images, credentials or
// raw upstream responses. Existing text reservations remain unchanged.
async function ensureMediaAccounting(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS wallet_media_accounting (
    request_id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    pricing_snapshot TEXT NOT NULL,
    deadline_at TEXT NOT NULL,
    evidence_ref TEXT,
    resolution TEXT
  )`).run();
}

async function reserveWallet(db, requestId, playerId, amount, { media = false, mediaSnapshot = null, speechBudget = null, realtimeBudget = null, minBalance = 0 } = {}) {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000_000_000) {
    throw new RangeError("invalid_wallet_reservation_amount");
  }
  if(!Number.isSafeInteger(minBalance)||minBalance<0||minBalance>1_000_000_000_000)throw new RangeError('invalid_wallet_minimum');
  if (mediaSnapshot!==null) {
    if (!media || typeof mediaSnapshot!=="string" || mediaSnapshot.length>12000)
      throw new RangeError("invalid_media_snapshot");
    await ensureMediaAccounting(db);
  }
  if(speechBudget!==null && (!media || !Number.isSafeInteger(speechBudget) || speechBudget<amount || speechBudget>1_000_000_000_000))
    throw new RangeError("invalid_speech_budget");
  if(realtimeBudget!==null && (!media || speechBudget!==null || !Number.isSafeInteger(realtimeBudget) || realtimeBudget<amount || realtimeBudget>1_000_000_000_000))
    throw new RangeError("invalid_realtime_budget");
  const budget=speechBudget??realtimeBudget;
  const budgetKind=realtimeBudget===null?'speech_generation':'realtime_call';
  // Same D1 transaction as the wallet debit; pending/unknown reservations are
  // counted against the aggregate speech budget, including expired unknown costs.
  const budgetGuard=budget===null?"":`
    AND NOT EXISTS (SELECT 1 FROM api_usage u JOIN wallet_reservations r ON r.request_id=u.request_id
      WHERE u.request_kind=? AND (u.status='over_budget' OR
      (r.player_id=? AND r.state='media_held')))
    AND COALESCE((SELECT SUM(CASE
      WHEN u.provider_cost_microusd IS NOT NULL THEN u.provider_cost_microusd
      WHEN u.cost_microusd IS NOT NULL THEN u.cost_microusd
      ELSE r.reserved_microusd END)
      FROM wallet_reservations r JOIN api_usage u ON u.request_id=r.request_id
      WHERE u.request_kind=?),0)<=?`;
  const operationId = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`INSERT INTO wallet_reservations
      (request_id, player_id, reserved_microusd, state, operation_id)
      SELECT ?, player_id, ?, 'reserving', ? FROM wallets
      WHERE player_id = ? AND enabled = 1 AND balance_microusd >= ?
        AND EXISTS (SELECT 1 FROM api_usage WHERE request_id = ? AND player_id = ? AND status = 'pending')
        ${budgetGuard}
      ON CONFLICT(request_id) DO NOTHING`)
      .bind(requestId, amount, operationId, playerId, Math.max(amount,minBalance), requestId, playerId,...(budget===null?[]:[budgetKind,playerId,budgetKind,budget-amount])),
    db.prepare(`UPDATE wallets SET balance_microusd = balance_microusd - ?,
      updated_at = CURRENT_TIMESTAMP WHERE player_id = ?
      AND EXISTS (SELECT 1 FROM wallet_reservations WHERE request_id = ?
        AND state = 'reserving' AND operation_id = ?) AND ? > 0`)
      .bind(amount, playerId, requestId, operationId, amount),
    ...(mediaSnapshot===null?[]:[db.prepare(`INSERT INTO wallet_media_accounting
      (request_id,player_id,pricing_snapshot,deadline_at)
      SELECT request_id,player_id,?,datetime('now','+72 hours') FROM wallet_reservations
      WHERE request_id=? AND state='reserving' AND operation_id=?`)
      .bind(mediaSnapshot,requestId,operationId)]),
    db.prepare(`UPDATE wallet_reservations SET state = ?, operation_id = NULL
      WHERE request_id = ? AND state = 'reserving' AND operation_id = ?`)
      .bind(media ? 'media_held' : 'held', requestId, operationId),
  ]);
  return results[0].meta.changes > 0;
}

async function settleWallet(db, {
  requestId, playerId, actualCost, stored = {}, status = 'ok',
  billingMode, pricingVersion, provider, model, refund = false, media = false,
  mediaEvidence = null, unverifiedMediaRelease = false,
}) {
  if (!Number.isSafeInteger(actualCost) || actualCost < 0 ||
      actualCost > 1_000_000_000_000) {
    throw new RangeError("invalid_wallet_settlement_amount");
  }
  const operationId = crypto.randomUUID();
  if (unverifiedMediaRelease && (!media || !refund || actualCost!==0)) throw new RangeError('invalid_media_release');
  const charge = refund ? 0 : actualCost;
  const active = `request_id = ? AND state = 'settling' AND operation_id = ?`;
  await db.batch([
    db.prepare(`UPDATE wallet_reservations SET state = 'settling', operation_id = ?,
      charged_microusd = MIN(?, reserved_microusd + CASE WHEN ? = 1 THEN 0 ELSE
        COALESCE((SELECT CASE WHEN enabled = 1 THEN MAX(balance_microusd, 0)
          ELSE 0 END FROM wallets WHERE player_id = ?), 0) END),
      balance_before_microusd = (SELECT balance_microusd FROM wallets WHERE player_id = ?)
        + reserved_microusd,
      updated_at = CURRENT_TIMESTAMP
      WHERE request_id = ? AND player_id = ? AND state = ?
        AND EXISTS (SELECT 1 FROM api_usage WHERE request_id = ? AND player_id = ? AND status = 'pending')`)
      .bind(operationId, charge, media ? 1 : 0, playerId, playerId, requestId, playerId,
        media ? 'media_held' : 'held', requestId, playerId),
    db.prepare(`UPDATE wallet_reservations
      SET balance_after_microusd = balance_before_microusd - charged_microusd
      WHERE ${active}`).bind(requestId, operationId),
    db.prepare(`UPDATE wallets SET balance_microusd = balance_microusd +
      (SELECT reserved_microusd - charged_microusd FROM wallet_reservations WHERE ${active}),
      updated_at = CURRENT_TIMESTAMP WHERE player_id = ?
      AND EXISTS (SELECT 1 FROM wallet_reservations WHERE ${active})`)
      .bind(requestId, operationId, playerId, requestId, operationId),
    db.prepare(`UPDATE api_usage SET input_tokens = ?, fresh_input_tokens = ?,
      cached_tokens = ?, cache_write_tokens = ?, output_tokens = ?, reasoning_tokens = ?,
      provider_cost_microusd = ?, cost_microusd = ?,
      settled_cost_microusd = (SELECT charged_microusd FROM wallet_reservations WHERE ${active}),
      balance_before_microusd = (SELECT balance_before_microusd FROM wallet_reservations WHERE ${active}),
      balance_after_microusd = (SELECT balance_after_microusd FROM wallet_reservations WHERE ${active}),
      billing_mode = ?, pricing_version = ?,
      status = CASE WHEN ? = 0 AND
        (SELECT charged_microusd FROM wallet_reservations WHERE ${active}) < ?
        THEN 'over_budget' ELSE ? END
      WHERE request_id = ? AND status = 'pending'
        AND EXISTS (SELECT 1 FROM wallet_reservations WHERE ${active})`)
      .bind(stored.input ?? 0, stored.freshInput ?? 0, stored.cached ?? 0,
        stored.cacheWrite ?? 0, stored.output ?? 0, stored.reasoning ?? 0,
        stored.providerCostMicrousd ?? null, unverifiedMediaRelease ? null : actualCost,
        requestId, operationId, requestId, operationId, requestId, operationId,
        billingMode, pricingVersion, refund ? 1 : 0,
        requestId, operationId, actualCost, status, requestId, requestId, operationId),
    db.prepare(`INSERT INTO wallet_ledger (ledger_id, player_id, entry_type, amount_microusd,
      balance_before_microusd, balance_after_microusd, request_id, reference_id, note)
      SELECT ?, r.player_id, 'usage', -r.charged_microusd,
        r.balance_before_microusd, r.balance_after_microusd, r.request_id, ?, u.status
      FROM wallet_reservations r JOIN api_usage u ON u.request_id = r.request_id
      WHERE r.request_id = ? AND r.state = 'settling' AND r.operation_id = ? AND ? = 0`)
      .bind(crypto.randomUUID(), `${provider}:${model}`, requestId, operationId, refund ? 1 : 0),
    ...(mediaEvidence===null?[]:[db.prepare(`UPDATE wallet_media_accounting
      SET evidence_ref=?, resolution=? WHERE request_id=? AND player_id=?
      AND EXISTS (SELECT 1 FROM wallet_reservations WHERE ${active})`)
      .bind(mediaEvidence.ref??null,mediaEvidence.resolution,requestId,playerId,requestId,operationId)]),
    db.prepare(`UPDATE wallet_reservations SET state = ?, operation_id = NULL,
      updated_at = CURRENT_TIMESTAMP WHERE ${active}`)
      .bind(refund ? 'refunded' : 'settled', requestId, operationId),
  ]);
  return db.prepare(`SELECT r.*, u.status AS settlement_status, u.cost_microusd AS actual_cost_microusd
    FROM wallet_reservations r JOIN api_usage u ON u.request_id = r.request_id
    WHERE r.request_id = ? AND r.player_id = ?`).bind(requestId, playerId).first();
}

async function recoverExpiredWalletReservations(db, playerId) {
  // Provider transport is bounded well below thirty minutes. A late response
  // cannot charge a reservation once recovery has claimed/refunded it.
  // Dedicated media reservations have state media_held and are deliberately
  // excluded. Do not enable a media route until its bounded reconciliation
  // policy and provider evidence have been approved and implemented.
  const stale = await db.prepare(`SELECT r.request_id, u.billing_mode, u.pricing_version,
      u.provider, u.model FROM wallet_reservations r
    JOIN api_usage u ON u.request_id = r.request_id
    WHERE r.player_id = ? AND r.state = 'held' AND u.status = 'pending'
      AND r.created_at < datetime('now', '-30 minutes') LIMIT 20`)
    .bind(playerId).all();
  for (const row of stale.results) {
    await settleWallet(db, {
      requestId: row.request_id, playerId, actualCost: 0,
      status: 'unverified_refunded', billingMode: row.billing_mode,
      pricingVersion: row.pricing_version, provider: row.provider, model: row.model,
      refund: true,
    });
  }
}

// Unverified expiry is not a claim of a free provider request: record NULL
// actual cost, never deduct the reserved maximum. Known charges use settlement.
async function recoverExpiredMediaReservations(db, playerId=null) {
  let stale;
  try {
    stale=await db.prepare(`SELECT r.request_id,r.player_id,u.billing_mode,u.pricing_version,u.provider,u.model
      FROM wallet_media_accounting a JOIN wallet_reservations r ON r.request_id=a.request_id
      JOIN api_usage u ON u.request_id=r.request_id AND u.player_id=r.player_id
      WHERE r.state='media_held' AND u.status='pending'
        AND COALESCE(u.request_kind,'')<>'realtime_call'
        AND a.deadline_at<=datetime('now') AND (? IS NULL OR r.player_id=?)
      ORDER BY a.deadline_at LIMIT 100`).bind(playerId,playerId).all();
  } catch (error) {
    if (/no such table/i.test(String(error?.message||error))) return 0;
    throw error;
  }
  for(const row of stale.results||[]) await settleWallet(db,{
    requestId:row.request_id,playerId:row.player_id,actualCost:0,
    status:'media_unverified_released',billingMode:row.billing_mode,pricingVersion:row.pricing_version,
    provider:row.provider,model:row.model,refund:true,media:true,unverifiedMediaRelease:true,
    mediaEvidence:{resolution:'deadline_unverified',ref:null}
  });
  return stale.results?.length||0;
}

export { ensureWalletReservations, ensureMediaAccounting, reserveWallet, settleWallet, recoverExpiredWalletReservations, recoverExpiredMediaReservations };

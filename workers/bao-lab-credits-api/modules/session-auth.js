import {
  newOpaqueToken,
  sha256Hex,
} from "./crypto.js";

import {
  SESSION_COOKIE_NAME,
} from "./http.js";

import {
  sessionTtlDays,
} from "./runtime-config.js";

const SESSION_COOKIE_FALLBACK_TTL_DAYS = 30;

// Internal session/authentication boundary. It owns credential extraction,
// session-cookie handling, authenticated player lookup and session creation.
// Registration/login/recovery route policy stays outside this block.
const WorkerSessionAuth = (() => {
  function tokenFrom(
    request
  ) {
    const header =
      request.headers.get(
        "authorization"
      ) || "";
  
    return header.startsWith(
      "Bearer "
    )
      ? header.slice(7)
      : "";
  }
  
  function cookieFrom(
    request,
    name
  ) {
    const raw =
      request.headers.get(
        "cookie"
      ) || "";
  
    for (
      const part of
        raw.split(";")
    ) {
      const item =
        part.trim();
  
      const prefix =
        `${name}=`;
  
      if (
        item.startsWith(
          prefix
        )
      ) {
        try {
          return decodeURIComponent(
            item.slice(
              prefix.length
            )
          );
        } catch (_) {
          return "";
        }
      }
    }
  
    return "";
  }
  
  function sessionTokenFrom(
    request
  ) {
    return (
      tokenFrom(
        request
      ) ||
      cookieFrom(
        request,
        SESSION_COOKIE_NAME
      )
    );
  }
  
  function responseWithCookie(
    response,
    cookie
  ) {
    const headers =
      new Headers(
        response.headers
      );
  
    headers.append(
      "set-cookie",
      cookie
    );
  
    return new Response(
      response.body,
      {
        status:
          response.status,
  
        headers,
      }
    );
  }
  
  function withSessionCookie(
    response,
    token,
    expiresAt
  ) {
    const expires =
      new Date(
        expiresAt
      );
  
    const maxAge =
      Number.isFinite(
        expires.getTime()
      )
        ? Math.max(
            0,
            Math.floor(
              (
                expires.getTime() -
                Date.now()
              ) /
                1000
            )
          )
        : SESSION_COOKIE_FALLBACK_TTL_DAYS *
          86400;
  
    return responseWithCookie(
      response,
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
    );
  }
  
  function clearSessionCookie(
    response
  ) {
    return responseWithCookie(
      response,
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
    );
  }

  async function playerFor(
    request,
    db
  ) {
    const token =
      sessionTokenFrom(
        request
      );
  
    if (
      !token ||
      token.length >
        512
    ) {
      return null;
    }
  
    const tokenHash =
      await sha256Hex(
        token
      );
  
    const sessionPlayer =
      await db
        .prepare(
          `
          SELECT
            p.id,
            p.public_id,
            p.balance_microusd,
            p.daily_chat_limit,
            p.enabled,
  
            w.balance_microusd
              AS wallet_balance_microusd,
  
            w.currency
              AS wallet_currency,
  
            w.billing_mode
              AS wallet_billing_mode,
  
            w.enabled
              AS wallet_enabled,
  
            a.username,
            a.display_name,
  
            s.session_id,
            s.expires_at
  
          FROM auth_sessions s
  
          JOIN players p
            ON p.id =
              s.player_id
  
          LEFT JOIN wallets w
            ON w.player_id =
              p.id
  
          LEFT JOIN accounts a
            ON a.player_id =
              p.id
  
          WHERE
            s.token_hash = ?
  
            AND
            s.revoked_at
              IS NULL
  
            AND
            datetime(
              s.expires_at
            ) >
            datetime('now')
  
          LIMIT 1
          `
        )
        .bind(
          tokenHash
        )
        .first();
  
    if (
      sessionPlayer
    ) {
      return {
        ...sessionPlayer,
  
        auth_type:
          "session",
      };
    }
  
    const legacyPlayer =
      await db
        .prepare(
          `
          SELECT
            p.id,
            p.public_id,
            p.balance_microusd,
            p.daily_chat_limit,
            p.enabled,
  
            w.balance_microusd
              AS wallet_balance_microusd,
  
            w.currency
              AS wallet_currency,
  
            w.billing_mode
              AS wallet_billing_mode,
  
            w.enabled
              AS wallet_enabled,
  
            a.username,
            a.display_name
  
          FROM players p
  
          LEFT JOIN wallets w
            ON w.player_id =
              p.id
  
          LEFT JOIN accounts a
            ON a.player_id =
              p.id
  
          WHERE
            p.token_hash = ?
  
          LIMIT 1
          `
        )
        .bind(
          tokenHash
        )
        .first();
  
    return legacyPlayer
      ? {
          ...legacyPlayer,
  
          auth_type:
            "legacy",
        }
      : null;
  }
  
  // One account entitlement, independent of wallet balance and legacy tokens.
  // The admin path initializes the table; existing accounts default to no grant.
  async function ensureAccountMemberships(db) {
    await db.prepare(`CREATE TABLE IF NOT EXISTS account_memberships (
      player_id TEXT PRIMARY KEY,
      expires_at TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reason TEXT
    )`).run();
  }

  async function accountMembership(db, player) {
    if (player?.auth_type!=="session" || !player.enabled || !player.id)
      return {active:false,expires_at:null};
    let row;
    try {
      row=await db.prepare(`SELECT m.expires_at,
        CASE WHEN p.enabled=1 AND a.enabled=1 AND datetime(m.expires_at)>datetime('now')
          THEN 1 ELSE 0 END AS active
        FROM account_memberships m
        JOIN accounts a ON a.player_id=m.player_id
        JOIN players p ON p.id=m.player_id
        WHERE m.player_id=?`).bind(player.id).first();
    } catch (error) {
      // Older/uninitialized deployments remain nonmembers. Fail closed on any
      // other DB fault as well; don't interrupt existing account/text use.
      return {active:false,expires_at:null};
    }
    return {active:row?.active===1,expires_at:row?.expires_at??null};
  }

  // A one-time historical cohort, separate from paid membership. Slot zero seals it.
  const FOUNDER_CUTOFF = "2026-12-02T13:58:00Z";
  async function ensureFounderSnapshot(db) {
    try {
      if (await db.prepare("SELECT founder_number FROM account_founders WHERE founder_number=0").first()) return;
    } catch (error) {
      if (!/no such table/i.test(String(error))) throw error;
    }
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS account_founders (
        founder_number INTEGER PRIMARY KEY CHECK(founder_number BETWEEN 0 AND 100),
        player_id TEXT UNIQUE,
        CHECK((founder_number=0 AND player_id IS NULL) OR (founder_number>0 AND player_id IS NOT NULL))
      )`),
      db.prepare(`INSERT INTO account_founders(founder_number,player_id)
        SELECT ROW_NUMBER() OVER (ORDER BY julianday(a.created_at),a.player_id),a.player_id
        FROM accounts a JOIN players p ON p.id=a.player_id
        WHERE a.enabled=1 AND p.enabled=1 AND julianday(a.created_at)<julianday(?)
          AND NOT EXISTS (SELECT 1 FROM account_founders WHERE founder_number=0)
        ORDER BY julianday(a.created_at),a.player_id LIMIT 100`).bind(FOUNDER_CUTOFF),
      db.prepare("INSERT OR IGNORE INTO account_founders(founder_number,player_id) VALUES(0,NULL)")
    ]);
  }
  async function accountFounderNumber(db, player) {
    if (player?.auth_type!=="session" || !player.enabled || !player.id) return null;
    try {
      await ensureFounderSnapshot(db);
      const row=await db.prepare(`SELECT f.founder_number FROM account_founders f
        JOIN accounts a ON a.player_id=f.player_id WHERE f.player_id=? AND f.founder_number>0`).bind(player.id).first();
      return row?.founder_number ?? null;
    } catch (error) { return null; }
  }

  async function createSession(
    db,
    playerId,
    env
  ) {
    const sessionToken =
      newOpaqueToken(
        "yb_s_",
        32
      );
  
    const sessionId =
      crypto.randomUUID();
  
    const expires =
      new Date(
        Date.now() +
        sessionTtlDays(
          env
        ) *
        86400_000
      ).toISOString();
  
    await db
      .prepare(
        `
        INSERT INTO auth_sessions (
          session_id,
          player_id,
          token_hash,
          expires_at,
          created_at,
          last_seen_at
        )
  
        VALUES (
          ?,
          ?,
          ?,
          ?,
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP
        )
        `
      )
      .bind(
        sessionId,
        playerId,
        await sha256Hex(
          sessionToken
        ),
        expires
      )
      .run();
  
    return {
      sessionToken,
      sessionId,
  
      expiresAt:
        expires,
    };
  }

  return Object.freeze({
    tokenFrom,
    cookieFrom,
    sessionTokenFrom,
    responseWithCookie,
    withSessionCookie,
    clearSessionCookie,
    playerFor,
    ensureAccountMemberships,
    accountMembership,
    ensureFounderSnapshot,
    accountFounderNumber,
    createSession,
  });
})();

const {
  tokenFrom,
  cookieFrom,
  sessionTokenFrom,
  responseWithCookie,
  withSessionCookie,
  clearSessionCookie,
  playerFor,
  ensureAccountMemberships,
  accountMembership,
  ensureFounderSnapshot,
  accountFounderNumber,
  createSession,
} = WorkerSessionAuth;

export {
  WorkerSessionAuth,
  accountMembership,
  ensureFounderSnapshot,
  accountFounderNumber,
  ensureAccountMemberships,
  clearSessionCookie,
  cookieFrom,
  createSession,
  playerFor,
  responseWithCookie,
  sessionTokenFrom,
  tokenFrom,
  withSessionCookie,
};


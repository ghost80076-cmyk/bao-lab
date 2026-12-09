import { streamChat } from "./chat-stream.js";

import {
  COST_BILLING_MODE,
} from "./billing-constants.js";

import {
  costUsdChatRoute,
  prepareUsdMediaQuote,
  runUsdImageRequest,
  runUsdSpeechRequest,
  runUsdVisionRequest,
} from "./cost-chat-settlement.js";

import {
  fail,
  readJson,
  readJsonWithLimit,
  json,
} from "./http.js";

import {
  legacyChatRoute,
} from "./legacy-chat-settlement.js";

import {
  billingModeForPlayer,
} from "./runtime-config.js";
import { hostedMediaReleased } from "./model-pricing.js";

import {
  playerFor,
  accountMembership,
} from "./session-auth.js";

// The outer chat route owns only authentication, body parsing and billing-mode
// dispatch. Reservation and settlement remain in their dedicated boundaries.
const WorkerChatDispatch = (() => {
async function chatRoute(
  request,
  env,
  db,
  context
) {
  const player =
    await playerFor(
      request,
      db
    );

  if (
    !player ||
    !player.enabled
  ) {
    return fail(
      "unauthorized",
      401
    );
  }

  const body =
    await readJson(
      request
    );

  const useWallet = billingModeForPlayer(env, player) === COST_BILLING_MODE;
  const run = emit => useWallet
    ? costUsdChatRoute(request, env, db, player, body, emit)
    : legacyChatRoute(request, env, db, player, body, emit);
  const stream = body?.stream === true && body.request_kind === "chat" &&
    ["story", "regenerate", "rewrite"].includes(body.request_task);
  if (stream && context?.waitUntil) {
    return streamChat(run, context);
  }
  return run();
}

  // The public handler is intentionally fail-closed until the real provider
  // cost/bounds and bounded reconciliation acceptance are complete. The
  // dispatcher is exercised with an explicit server-only test dependency.
  // Production also requires per-route verified evidence in the pricing registry.
  // Browser parameters cannot enable the server switch.
  function createHostedMediaRoute({releaseReady=env=>hostedMediaReleased(env)}={}) {
    return async function mediaRoute(request,env,db) {
      const player=await playerFor(request,db);
      if (!player || !player.enabled || player.auth_type!=="session")
        return fail("unauthorized",401);
      if (!(await accountMembership(db,player)).active)
        return fail("media_membership_required",403);
      if (!releaseReady(env)) return fail("hosted_media_unavailable",503);
      const action=new URL(request.url).pathname;
      if (request.method!=="POST" || !["/media/quote","/media/generate","/media/vision","/media/speech"].includes(action))
        return fail("not_found",404);
      const body=await readJsonWithLimit(request,500000);
      const kind=action==="/media/quote"?body?.kind:action==="/media/generate"?"image_generation":action==="/media/speech"?"speech_generation":"vision";
      const prepared=await prepareUsdMediaQuote(env,db,player,kind,body);
      if (!prepared.ok) return fail(prepared.error,["insufficient_wallet_balance","media_minimum_lights"].includes(prepared.error)?402:400);
      if (action==="/media/quote") return json(prepared.quote);
      if (typeof body.request_id!=="string" ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.request_id) ||
          body.quote_id!==prepared.quote.quote_id ||
          body.confirmed_max_microusd!==prepared.quote.max_microusd)
        return fail("media_quote_unconfirmed",409,{model_called:false});
      // Namespace idempotency to the authenticated account. Never resend an
      // ambiguous network failure automatically.
      const trusted={...prepared.trusted,requestId:player.id+":"+body.request_id};
      const result=kind==="vision"?await runUsdVisionRequest(env,db,player,prepared.normalized,trusted):
        kind==="speech_generation"?await runUsdSpeechRequest(env,db,player,prepared.normalized,trusted):await runUsdImageRequest(env,db,player,prepared.normalized,trusted);
      if (result.usage) {
        const u=result.usage;
        result.usage={...u,charged_usd:Number.isSafeInteger(u.charged_microusd)?u.charged_microusd/1e6:null,
          wallet_balance_usd:Number.isSafeInteger(u.wallet_balance_microusd)?u.wallet_balance_microusd/1e6:null,
          billing_mode:COST_BILLING_MODE};
      }
      return json({...result,request_id:body.request_id},result.ok?200:
        result.error==="duplicate_media_request"?409:result.error==="media_reconciliation_pending"?202:502);
    };
  }
  const mediaRoute=createHostedMediaRoute();

  return Object.freeze({
    chatRoute,
    mediaRoute,
    createHostedMediaRoute,
  });
})();

const {
  chatRoute,
  mediaRoute,
  createHostedMediaRoute,
} = WorkerChatDispatch;

export {
  WorkerChatDispatch,
  chatRoute,
  mediaRoute,
  createHostedMediaRoute,
};

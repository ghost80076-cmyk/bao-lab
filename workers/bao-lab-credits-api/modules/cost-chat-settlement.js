import { realtimePriceContract, realtimePricingSnapshot, realtimeUsageCost } from "./realtime-call-usage.js";
import { prepareSpeechRequest, callSpeechTransport } from "./speech-transport.js";
import { lookupSpeechCostCandidate } from "./speech-cost-candidate.js";
import { recordRequestTrace } from "./request-trace.js";
import { sha256Hex } from "./crypto.js";
import { accountMembership } from "./session-auth.js";
import { playerUsesAwsOpenRouter } from "./runtime-config.js";

import {
  ensureWalletReservations,
  reserveWallet,
  settleWallet,
  recoverExpiredWalletReservations,
  recoverExpiredMediaReservations,
} from "./wallet-reservations.js";

import {
  COST_BILLING_MODE,
} from "./billing-constants.js";

import {
  maxOutputForRequest,
  normalizeHostedSessionId,
  normalizeMessages,
  normalizeVisionMessages,
  normalizeResponseFormat,
} from "./chat-input.js";

import {
  fail,
  json,
} from "./http.js";

import {
  DEFAULT_PRICING_VERSION,
  actualUsageCostMicrousd,
  actualImageCostMicrousd,
  reserveImagePlan,
  reserveVisionPlan,
  modelConfig,
  imageModelConfig,
  modelConfigs,
  hostedMediaReleased,
  reservePlan,
  usageForStorage,
} from "./model-pricing.js";

import {
  integer,
  safeMoneyInt,
} from "./number-utils.js";

import {
  resolveHostedRoute,
} from "./provider-routing.js";

import {
  providerCall,
  prepareHostedImageRequest,
  hostedImageCall,
  providerFailureCode,
  providerFailureResponse,
} from "./provider-transport.js";

import {
  recordUsageFailure,
  usageFailureType,
} from "./usage-diagnostics.js";

// USD wallet reservation and settlement are kept separate from legacy credits,
// provider transport and the outer chat dispatcher so money state has one owner.
const WorkerCostChatSettlement = (() => {
async function costUsdChatRoute(
  request,
  env,
  db,
  player,
  body,
  emit
) {
  if (
    !player
      .wallet_enabled
  ) {
    return fail(
      "wallet_disabled",
      403
    );
  }

  const kind =
    body
      ?.request_kind ||
    "chat";

  const responseFormat = normalizeResponseFormat(body?.response_format);
  if (responseFormat === null) return fail("invalid_response_format");

  const requestedProvider =
    body?.provider;

  const requestedModel =
    body?.model;

  const resolvedRoute =
    await resolveHostedRoute(
      db,
      env,
      requestedProvider,
      requestedModel
    );

  const provider =
    resolvedRoute.provider;

  const model =
    resolvedRoute.model;

  const messages =
    normalizeMessages(
      body?.messages
    );

  const sessionId =
    normalizeHostedSessionId(
      body?.session_id
    );

  if (
    sessionId ===
      null
  ) {
    return fail(
      "invalid_session_id"
    );
  }

  const config =
    modelConfig(
      env,
      provider,
      model
    );

  if (
    ![
      "chat",
      "status",
      "summary",
    ].includes(
      kind
    ) ||
    !messages ||
    !config
  ) {
    return fail(
      "invalid_request_or_model_not_allowed"
    );
  }

  const requestedMaxOutput =
    body
      ?.max_output_tokens ??
    2048;

  if (
    !integer(
      requestedMaxOutput,
      1,
      maxOutputForRequest(requestedProvider, kind)
    )
  ) {
    return fail(
      "invalid_max_output_tokens"
    );
  }

  // Validate the submitted contract, then budget the actual admin-selected transport.
  const routedMaxOutput = Math.min(requestedMaxOutput, maxOutputForRequest(provider, kind));

  let walletBalance = safeMoneyInt(player.wallet_balance_microusd);

  let plan =
    reservePlan(
      config,
      messages,
      routedMaxOutput,
      walletBalance
    );

  if (!plan) {
    return fail(
      "pricing_not_configured",
      503
    );
  }

  await ensureWalletReservations(db);
  await recoverExpiredWalletReservations(db, player.id);
  const currentWallet = await db.prepare(
    'SELECT balance_microusd FROM wallets WHERE player_id = ?'
  ).bind(player.id).first();
  walletBalance = safeMoneyInt(currentWallet?.balance_microusd);
  plan = reservePlan(config, messages, routedMaxOutput, walletBalance);

  if (!plan.ok) {
    return fail(
      "insufficient_wallet_balance",
      402,
      {
        wallet_balance_microusd:
          walletBalance,

        wallet_balance_usd:
          walletBalance /
          1_000_000,

        estimated_input_tokens:
          plan
            .estimatedInputTokens,

        affordable_output_tokens:
          plan
            .affordableOutputTokens ??
          0,
      }
    );
  }

  // A shortened JSON summary can consume money without producing valid memory.
  // Reserve the full routed output or stop before creating a paid request.
  if (kind === 'summary' && plan.effectiveMaxOutput < routedMaxOutput) {
    return fail('insufficient_wallet_balance_for_summary', 402, {
      requested_max_output_tokens: requestedMaxOutput,
      effective_max_output_tokens: plan.effectiveMaxOutput,
      affordable_output_tokens: plan.effectiveMaxOutput,
      wallet_balance_microusd: walletBalance,
      model_called: false
    });
  }

  const requestId =
    crypto.randomUUID();

  const pricingVersion =
    String(
      config.pricing_effective_from
        ? "2027-01-01-gemini-38-standard"
        : (env.PRICING_VERSION || DEFAULT_PRICING_VERSION)
    ).slice(
      0,
      80
    );

  const inserted =
    await db
      .prepare(
        `
        INSERT INTO api_usage (
          request_id,
          player_id,
          provider,
          model,
          request_kind,
          status,
          billing_mode,
          pricing_version
        )

        VALUES (
          ?,
          ?,
          ?,
          ?,
          ?,
          'pending',
          ?,
          ?
        )
        `
      )
      .bind(
        requestId,
        player.id,
        provider,
        model,
        kind,
        COST_BILLING_MODE,
        pricingVersion
      )
      .run();

  if (
    !inserted
      .meta
      .changes
  ) {
    return fail(
      "usage_reservation_failed",
      500
    );
  }

  const reserved = await reserveWallet(db, requestId, player.id, plan.reserveMicrousd);
  if (!reserved) {
    await db.prepare("UPDATE api_usage SET status = 'denied' WHERE request_id = ?")
      .bind(requestId).run();
    return fail("insufficient_wallet_balance", 402);
  }

  const refundReservation = (status, stored = {}) => settleWallet(db, {
    requestId, playerId: player.id, actualCost: 0, stored, status,
    billingMode: COST_BILLING_MODE, pricingVersion, provider, model, refund: true,
  });

  const result =
    await providerCall(
      env,
      provider,
      model,
      messages,
      plan
        .effectiveMaxOutput,
      player,
      sessionId,
      kind,
      responseFormat,
      config,
      undefined,
      emit
    );

  result.requestTask = body?.request_task;
  result.estimatedInputTokens = plan.estimatedInputTokens;
  await recordRequestTrace(db, requestId, result);

  // A provider refusal is not evidence of a free request. Only normalized
  // upstream usage from a single dispatch qualifies here. Never infer cost
  // from missing counts, the reservation maximum or the HTTP status.
  const billed = result.attemptCount === 1 && result.billingUsage
    ? actualUsageCostMicrousd(config, result.billingUsage) : null;
  const billedVerified = Number.isSafeInteger(billed) && billed >= 0 && billed <= 1_000_000_000_000;

  if (
    !result.ok
  ) {
    if (billedVerified) {
      const settled = await settleWallet(db, {requestId, playerId:player.id, actualCost:billed,
        stored:result.billingUsage, status:billed===0?"failed":"failed_charged",
        billingMode:COST_BILLING_MODE, pricingVersion, provider, model});
      await recordUsageFailure(db,requestId,providerFailureCode(result),result);
      if (settled?.state !== "settled") return fail("reservation_already_refunded",409,{request_id:requestId});
      return providerFailureResponse(result,requestId,{provider,model,settlement:{
        actual_cost_microusd:billed, charged_microusd:settled.charged_microusd,
        wallet_balance_microusd:settled.balance_after_microusd,
        wallet_balance_usd:settled.balance_after_microusd/1_000_000,
        billing_mode:COST_BILLING_MODE,pricing_version:pricingVersion,
        settlement_status:settled.settlement_status,
      }});
    }
    const ambiguousTransportFailure =
      result.category ===
        "relay_network_error" ||
      result.category ===
        "provider_network_error";

    if (
      ambiguousTransportFailure
    ) {
      await refundReservation("unverified_refunded");

      await recordUsageFailure(
        db,
        requestId,
        providerFailureCode(
          result
        ),
        result
      );

      return fail(
        "provider_usage_unverified",
        502,
        {
          request_id:
            requestId,

          billing_refunded:
            true,

          route:
            [
              "aws_relay",
              "direct_openrouter",
              "direct_anthropic",
              "provider_direct",
            ].includes(
              result.route
            )
              ? result.route
              : undefined,

          request_bytes:
            integer(
              result.requestBytes,
              1,
              10_000_000
            )
              ? result.requestBytes
              : undefined,

          elapsed_ms:
            integer(
              result.elapsedMs,
              0,
              600_000
            )
              ? result.elapsedMs
              : undefined,

          timeout_ms:
            integer(
              result.transportTimeoutMs,
              1,
              600_000
            )
              ? result.transportTimeoutMs
              : undefined,

          transport_failure:
            [
              "timeout",
              "network",
            ].includes(
              result.transportFailure
            )
              ? result.transportFailure
              : undefined,
        }
      );
    }

    await refundReservation("failed");

    await recordUsageFailure(
      db,
      requestId,
      providerFailureCode(
        result
      ),
      result
    );

    return providerFailureResponse(
      result,
      requestId,
      { provider, model }
    );
  }

  const verified =
    integer(
      result.input,
      0,
      1e9
    ) &&
    integer(
      result.output,
      0,
      1e9
    );

  const stored = billedVerified && !verified ? result.billingUsage : usageForStorage(result);

  if (!verified && !billedVerified) {
    const refunded = await refundReservation("unverified_refunded", stored);

    await recordUsageFailure(
      db,
      requestId,
      "usage_metadata_unverified",
      result
    );

    return json({
      request_id:
        requestId,

      provider,
      model,

      hosted_route: {
        logical_model_id:
          resolvedRoute
            .logical_model_id,

        route_id:
          resolvedRoute
            .route_id,

        overridden:
          resolvedRoute
            .overridden,

        fallback:
          resolvedRoute
            .fallback,
      },

      content:
        result.text,
      finish_reason: result.finishReason || null,

      usage: {
        input_tokens:
          null,

        fresh_input_tokens:
          null,

        cached_tokens:
          null,

        cache_write_tokens:
          null,

        output_tokens:
          null,

        reasoning_tokens:
          null,

        provider_cost_microusd:
          stored
            .providerCostMicrousd,

        provider_cost_usd:
          stored
            .providerCostMicrousd ==
          null
            ? null
            : stored
                .providerCostMicrousd /
              1_000_000,

        actual_cost_microusd:
          0,

        actual_cost_usd:
          0,

        charged_microusd:
          0,

        charged_usd:
          0,

        wallet_balance_microusd:
          safeMoneyInt(refunded?.balance_after_microusd),

        wallet_balance_usd:
          safeMoneyInt(refunded?.balance_after_microusd) /
          1_000_000,

        billing_mode:
          COST_BILLING_MODE,

        pricing_version:
          pricingVersion,

        settlement_status:
          "unverified_refunded",

        estimated_or_unverified:
          true,
      },
    });
  }

  const actualCost =
    actualUsageCostMicrousd(
      config,
      stored
    );

  if (
    actualCost === null ||
    !integer(
      actualCost,
      0,
      1_000_000_000_000
    )
  ) {
    await refundReservation("pricing_error", stored);

    await recordUsageFailure(
      db,
      requestId,
      "pricing_calculation_failed",
      result
    );

    return fail(
      "pricing_calculation_failed",
      503,
      {
        request_id:
          requestId,
      }
    );
  }

  const settlement = await settleWallet(db, {
    requestId, playerId: player.id, actualCost, stored,
    billingMode: COST_BILLING_MODE, pricingVersion, provider, model,
  });
  if (settlement?.state !== 'settled') {
    return fail('reservation_already_refunded', 409, {
      request_id: requestId, billing_refunded: true,
    });
  }
  const charged = settlement.charged_microusd;
  const settlementStatus = settlement.settlement_status;
  const balanceAfter = settlement.balance_after_microusd;

  const incompleteType = usageFailureType("usage_metadata_unverified", result);
  if (verified && ["policy_block", "output_truncated"].includes(incompleteType)) {
    await recordUsageFailure(db, requestId, "provider_incomplete_output", result);
  }

  return json({
    request_id:
      requestId,

    provider,
    model,

    hosted_route: {
      logical_model_id:
        resolvedRoute
          .logical_model_id,

      route_id:
        resolvedRoute
          .route_id,

      overridden:
        resolvedRoute
          .overridden,

      fallback:
        resolvedRoute
          .fallback,
    },

    content:
      result.text,
    finish_reason: result.finishReason || null,

    usage: {
      input_tokens:
        stored.input ?? null,

      fresh_input_tokens:
        stored.freshInput ?? null,

      cached_tokens:
        stored.cached ?? null,

      cache_write_tokens:
        stored.cacheWrite ?? null,

      output_tokens:
        stored.output ?? null,

      reasoning_tokens:
        stored.reasoning ?? null,

      provider_cost_microusd:
        stored
          .providerCostMicrousd,

      provider_cost_usd:
        stored
          .providerCostMicrousd ==
        null
          ? null
          : stored
              .providerCostMicrousd /
            1_000_000,

      actual_cost_microusd:
        actualCost,

      actual_cost_usd:
        actualCost /
        1_000_000,

      charged_microusd:
        charged,

      charged_usd:
        charged /
        1_000_000,

      wallet_balance_microusd:
        balanceAfter,

      wallet_balance_usd:
        balanceAfter /
        1_000_000,

      requested_max_output_tokens:
        requestedMaxOutput,

      effective_max_output_tokens:
        plan
          .effectiveMaxOutput,

      estimated_input_tokens_for_reserve:
        plan
          .estimatedInputTokens,

      reserve_microusd:
        plan
          .reserveMicrousd,

      pricing_tier:
        plan
          .pricingTier ||
        "standard",

      openrouter_max_prompt_usd_per_million:
        plan
          .openRouterMaxPromptMicrousdPerMillion ==
        null
          ? null
          : plan
              .openRouterMaxPromptMicrousdPerMillion /
            1_000_000,

      openrouter_max_completion_usd_per_million:
        plan
          .openRouterMaxCompletionMicrousdPerMillion ==
        null
          ? null
          : plan
              .openRouterMaxCompletionMicrousdPerMillion /
            1_000_000,

      billing_mode:
        COST_BILLING_MODE,

      pricing_version:
        pricingVersion,

      settlement_status:
        settlementStatus,

      estimated_or_unverified:
        !verified || settlementStatus !==
        "ok",
    },
  });
}

// Bind an immutable server price contract to the existing ledger version field.
// Keep the full SHA-256 within the existing 80-character version contract;
// no schema change, prompt, image, credential or player data is included.
// 1,000 Lights = 1,000,000 microUSD. Entry minimum only, never a fee.
const MIN_HOSTED_IMAGE_CALL_BALANCE=1_000_000;
const mediaEntryMinimum=kind=>['image_generation','realtime_call'].includes(kind)?MIN_HOSTED_IMAGE_CALL_BALANCE:0;
const mediaRateKeys = Object.freeze([
  "input_microusd_per_million","output_microusd_per_million",
  "cache_read_microusd_per_million","cache_write_microusd_per_million",
  "openrouter_max_prompt_microusd_per_million","openrouter_max_completion_microusd_per_million",
  "long_context_threshold_tokens","long_context_input_microusd_per_million",
  "long_context_output_microusd_per_million","long_context_cache_read_microusd_per_million",
  "long_context_cache_write_microusd_per_million","long_context_openrouter_max_prompt_microusd_per_million",
  "long_context_openrouter_max_completion_microusd_per_million",
  "text_input_microusd_per_million","image_input_microusd_per_million",
  "text_output_microusd_per_million","image_output_microusd_per_million",
]);
async function boundMediaPricingVersion(config, version, kind) {
  if (!config || typeof version!=="string" || !version || version.length>80 ||
      !["vision","image_generation","speech_generation","realtime_call"].includes(kind)) return null;
  if (kind==="realtime_call") {
    const snapshot=realtimePricingSnapshot(config);
    return snapshot?"media-v1:"+await sha256Hex(JSON.stringify([version,kind,snapshot])):null;
  }
  if (kind==="speech_generation") {
    if (!speechContract(config)) return null;
    return "media-v1:"+await sha256Hex(JSON.stringify([version,kind,config.provider,config.model,config.speech_upstream,config.voices,config.format,config.maxInputBytes,config.maxAudioBytes,config.speech_max_cost_microusd]));
  }
  const rates=mediaRateKeys.map(key=>config[key]===undefined?null:config[key]);
  // Avoid the legacy text price coercion (null -> 0, numeric strings -> number)
  // for any explicitly supplied media rate. Missing optional rates stay absent.
  if (mediaRateKeys.some(key=>config[key]!==undefined &&
      (!Number.isSafeInteger(config[key]) || config[key]<0))) return null;
  const required=kind==="vision"?
    ["input_microusd_per_million","output_microusd_per_million"]:
    ["text_input_microusd_per_million","image_input_microusd_per_million",
      "text_output_microusd_per_million","image_output_microusd_per_million"];
  if (required.some(key=>!Number.isSafeInteger(config[key]) || config[key]<0)) return null;
  return "media-v1:"+await sha256Hex(JSON.stringify([version,kind,config.provider,config.model,
    config.vision_shared_input_rate_verified===true,
    config.vision_openrouter_price_guard_verified===true,
    config.image_generation_verified===true,rates]));
}

// Internal paid-media transaction boundary. No HTTP handler calls this yet.
// All authorization, route, price version, bounds and usage MUST originate
// from trusted server-side checks/adapters, never the browser request body.
async function reserveUsdMediaRequest(db, {
  player, memberAuthorized, routeVerified, requestId, kind, config,
  pricingVersion, trustedUpperBound, requestedMaxOutput, speechBudget=null, realtimeBudget=null, enforceEntryMinimum=false,
}) {
  if (!player?.id || !player.wallet_enabled || memberAuthorized !== true)
    return {ok:false,error:"media_membership_required"};
  if (routeVerified !== true || !["vision","image_generation","speech_generation","realtime_call"].includes(kind) ||
      !config || typeof config.provider !== "string" || !config.provider ||
      typeof config.model !== "string" || !config.model ||
      typeof pricingVersion !== "string" || !pricingVersion || pricingVersion.length>80 ||
      typeof requestId !== "string" || !requestId || requestId.length>120)
    return {ok:false,error:"media_route_unverified"};
  if(kind==="speech_generation" && (!mediaMoney(speechBudget)||speechBudget<config.speech_max_cost_microusd))
    return {ok:false,error:"media_route_unverified"};
  if(kind==="realtime_call" && (!realtimePriceContract(config)||!mediaMoney(realtimeBudget)||realtimeBudget<config.realtime_max_cost_microusd))
    return {ok:false,error:"media_route_unverified"};
  const boundVersion=await boundMediaPricingVersion(config,pricingVersion,kind);
  if (!boundVersion) return {ok:false,error:"media_pricing_unverified"};
  await ensureWalletReservations(db);
  const wallet=await db.prepare("SELECT balance_microusd, enabled FROM wallets WHERE player_id = ?")
    .bind(player.id).first();
  if (!wallet || wallet.enabled !== 1 || !Number.isSafeInteger(wallet.balance_microusd) ||
      wallet.balance_microusd<0) return {ok:false,error:"wallet_disabled"};
  const minBalance=kind==='realtime_call'||enforceEntryMinimum?mediaEntryMinimum(kind):0;
  if(wallet.balance_microusd<minBalance)return {ok:false,error:'media_minimum_lights'};
  const plan=kind==="realtime_call" ? (wallet.balance_microusd>=config.realtime_max_cost_microusd?{ok:true,reserveMicrousd:config.realtime_max_cost_microusd}:{ok:false}) : kind==="speech_generation" ? speechReservePlan(config,wallet.balance_microusd) : kind==="vision"
    ? reserveVisionPlan(config,trustedUpperBound,requestedMaxOutput,wallet.balance_microusd)
    : reserveImagePlan(config,trustedUpperBound,wallet.balance_microusd);
  if (!plan || (plan.ok && (!Number.isSafeInteger(plan.reserveMicrousd) ||
      plan.reserveMicrousd>1_000_000_000_000))) return {ok:false,error:"media_pricing_unverified"};
  if (!plan.ok) return {ok:false,error:"insufficient_wallet_balance"};
  const inserted=await db.prepare(`INSERT INTO api_usage
    (request_id,player_id,provider,model,request_kind,status,billing_mode,pricing_version)
    VALUES (?,?,?,?,?,'pending',?,?) ON CONFLICT(request_id) DO NOTHING`)
    .bind(requestId,player.id,config.provider,config.model,kind,COST_BILLING_MODE,boundVersion).run();
  // A duplicate ID must not dispatch the upstream request again.
  if (!inserted.meta.changes) return {ok:false,error:"duplicate_media_request"};
  const snapshot={version:pricingVersion,kind,config:{
    provider:config.provider,model:config.model,
    ...(kind==="realtime_call"?realtimePricingSnapshot(config):{}),
    ...(kind==="speech_generation"?{media_kind:kind,speech_upstream:config.speech_upstream,voices:config.voices,format:config.format,maxInputBytes:config.maxInputBytes,maxAudioBytes:config.maxAudioBytes,speech_max_cost_microusd:config.speech_max_cost_microusd,speech_cost_verified:true}:{}),
    vision_shared_input_rate_verified:config.vision_shared_input_rate_verified===true,
    vision_openrouter_price_guard_verified:config.vision_openrouter_price_guard_verified===true,
    image_generation_verified:config.image_generation_verified===true,
    ...Object.fromEntries(mediaRateKeys.filter(key=>config[key]!==undefined).map(key=>[key,config[key]]))
  }};
  const reserved=await reserveWallet(db,requestId,player.id,plan.reserveMicrousd,
    {media:true,mediaSnapshot:JSON.stringify(snapshot),minBalance,...(kind==="speech_generation"?{speechBudget}:{}),...(kind==="realtime_call"?{realtimeBudget}:{})});
  if (!reserved) {
    await db.prepare("UPDATE api_usage SET status='denied' WHERE request_id=? AND player_id=? AND status='pending'")
      .bind(requestId,player.id).run();
    return {ok:false,error:"insufficient_wallet_balance"};
  }
  return {ok:true,requestId,plan,pricingVersion:boundVersion};
}

const mediaMoney = n => Number.isSafeInteger(n) && n>=0 && n<=1_000_000_000_000;
const mediaTokens = n => Number.isSafeInteger(n) && n>=0 && n<=1_000_000_000;

function mediaUsageForWallet(kind, config, usage) {
  if (!usage || typeof usage!=="object") return null;
  const cost=usage.providerCostMicrousd;
  if (cost!=null && !mediaMoney(cost)) return null;
  if (kind==="realtime_call") {
    const exact=realtimeUsageCost(config,usage.buckets);
    return exact!==null&&exact===cost?{actualCost:exact,stored:{providerCostMicrousd:exact}}:null;
  }
  if (kind==="speech_generation") {
    if (!speechContract(config) || !mediaMoney(cost)) return null;
    return {actualCost:cost,stored:{providerCostMicrousd:cost}};
  }
  if (kind==="image_generation") {
    const counts=[usage.textInput,usage.imageInput,usage.textOutput,usage.imageOutput];
    const hasCounts=counts.every(mediaTokens) &&
      mediaTokens(counts[0]+counts[1]) && mediaTokens(counts[2]+counts[3]);
    if (!hasCounts && (cost==null || counts.some(n=>n!==undefined))) return null;
    const actualCost=actualImageCostMicrousd(config,usage);
    if (!mediaMoney(actualCost)) return null;
    return {actualCost,stored:hasCounts?{
      input:counts[0]+counts[1],freshInput:counts[0]+counts[1],output:counts[2]+counts[3],
      providerCostMicrousd:cost??null,
    }:{providerCostMicrousd:cost}};
  }
  if (config?.vision_shared_input_rate_verified!==true) return null;
  const counts=[usage.input,usage.freshInput,usage.cached,usage.cacheWrite,usage.output,usage.reasoning];
  const hasCounts=counts.every(mediaTokens) && counts[0]===counts[1]+counts[2]+counts[3] &&
    counts[5]<=counts[4];
  if (!hasCounts && (cost==null || counts.some(n=>n!==undefined))) return null;
  const stored=hasCounts?{
    input:counts[0],freshInput:counts[1],cached:counts[2],cacheWrite:counts[3],
    output:counts[4],reasoning:counts[5],providerCostMicrousd:cost??null,
  }:{providerCostMicrousd:cost};
  const actualCost=actualUsageCostMicrousd(config,stored);
  return mediaMoney(actualCost)?{actualCost,stored}:null;
}

async function settleUsdMediaRequest(db, {
  requestId, playerId, config, pricingVersion, usage,
  outcome, confirmedUnbilled=false, evidenceRef=null, realtimeTerminated=false, realtimeUsageComplete=false,
}) {
  const row=await db.prepare(`SELECT r.*,u.status AS settlement_status,u.cost_microusd AS actual_cost_microusd,
    u.request_kind,u.provider,u.model,u.billing_mode,u.pricing_version
    FROM wallet_reservations r JOIN api_usage u ON u.request_id=r.request_id AND u.player_id=r.player_id
    WHERE r.request_id=? AND r.player_id=?`).bind(requestId,playerId).first();
  if (!row || !["vision","image_generation","speech_generation","realtime_call"].includes(row.request_kind) ||
      row.billing_mode!==COST_BILLING_MODE || config?.provider!==row.provider ||
      config?.model!==row.model || !row.pricing_version ||
      (await boundMediaPricingVersion(config,pricingVersion,row.request_kind))!==row.pricing_version)
    return {ok:false,error:"media_reservation_mismatch"};
  const report=settlement=>({
    ok:true,request_id:requestId,settlement_status:settlement.settlement_status,
    actual_cost_microusd:settlement.actual_cost_microusd,
    charged_microusd:settlement.charged_microusd,
    wallet_balance_microusd:settlement.balance_after_microusd,
    pricing_version:row.pricing_version,
  });
  if (["settled","refunded"].includes(row.state)) return report(row);
  if (row.state!=="media_held" || row.settlement_status!=="pending" ||
      !["success","provider_rejected","provider_error","cancelled","platform_fault","not_dispatched"].includes(outcome))
    return {ok:false,error:"invalid_media_settlement"};
  if(row.request_kind==="realtime_call" && outcome!=="not_dispatched" &&
      (realtimeTerminated!==true||realtimeUsageComplete!==true||typeof evidenceRef!=="string"||!/^rtc_[A-Za-z0-9_-]{1,196}$/.test(evidenceRef)))
    return {ok:false,request_id:requestId,settlement_status:"media_reconciliation_pending",actual_cost_microusd:null,charged_microusd:null};
  let verified=mediaUsageForWallet(row.request_kind,config,usage);
  // An explicit upstream no-charge confirmation is distinct from missing usage.
  if (confirmedUnbilled===true) {
    if (verified && verified.actualCost!==0) return {ok:false,error:"conflicting_media_usage"};
    if (usage!=null && !verified) return {ok:false,error:"conflicting_media_usage"};
    verified=verified??{actualCost:0,stored:{}};
  }
  if (!verified) return {
    ok:false,request_id:requestId,settlement_status:"media_reconciliation_pending",
    actual_cost_microusd:null,charged_microusd:null,
  };
  const {actualCost,stored}=verified;
  if (outcome==="not_dispatched" && actualCost!==0)
    return {ok:false,error:"conflicting_media_usage"};
  const refund=outcome==="platform_fault" || (actualCost===0 && outcome!=="success");
  const status=outcome==="platform_fault"?"media_platform_fault":
    outcome==="success"?"ok":actualCost===0?"media_failed_no_charge":"media_failed_charged";
  const settlement=await settleWallet(db,{
    requestId,playerId,actualCost,stored,status,refund,media:true,
    billingMode:COST_BILLING_MODE,pricingVersion:row.pricing_version,provider:row.provider,model:row.model,
    mediaEvidence:{ref:evidenceRef,resolution:outcome},
  });
  if (!settlement || !["settled","refunded"].includes(settlement.state))
    return {ok:false,error:"media_settlement_not_committed"};
  return report(settlement);
}

  // An authenticated admin may reconcile a specific pending request using
  // independently verified provider evidence, at its original price contract.
  // A screenshot/estimate or reservation maximum is not billing evidence.
  async function reconcileUsdMediaRequest(db,{requestId,playerId,usage,confirmedUnbilled,evidenceRef,outcome}) {
    if (typeof requestId!=="string" || !requestId || requestId.length>120 ||
        typeof playerId!=="string" || !playerId ||
        typeof evidenceRef!=="string" || !/^[A-Za-z0-9._:/-]{1,200}$/.test(evidenceRef) ||
        !["provider_error","provider_rejected","cancelled","success","platform_fault"].includes(outcome) ||
        (confirmedUnbilled!==true && !usage))
      return {ok:false,error:"invalid_media_evidence"};
    const row=await db.prepare(`SELECT pricing_snapshot FROM wallet_media_accounting
      WHERE request_id=? AND player_id=?`).bind(requestId,playerId).first();
    if (!row) return {ok:false,error:"media_reservation_mismatch"};
    let snapshot;try {snapshot=JSON.parse(row.pricing_snapshot);}catch{return {ok:false,error:"media_pricing_unverified"};}
    if(snapshot?.kind==="realtime_call")return {ok:false,error:"realtime_termination_evidence_required"};
    if (!snapshot?.config || typeof snapshot.version!=="string")
      return {ok:false,error:"media_pricing_unverified"};
    return settleUsdMediaRequest(db,{requestId,playerId,config:snapshot.config,
      pricingVersion:snapshot.version,usage,outcome,confirmedUnbilled,evidenceRef});
  }

  // Server-only end-to-end Vision service. HTTP dispatch remains closed until
  // a real membership entitlement, provider-backed input bound, exact pricing
  // snapshot and bounded reconciliation policy are wired. The trusted argument
  // is NEVER request JSON. No automatic model or provider substitution.
  async function runUsdVisionRequest(env, db, player, body, trusted) {
    if (!trusted || trusted.memberAuthorized !== true || !(await accountMembership(db,player)).active)
      return {ok:false,error:'media_membership_required',model_called:false};
    const {config,pricingVersion,requestId,trustedUpperBound,routeVerified}=trusted;
    const prepared=normalizeVisionMessages(body?.messages);
    const maxOutput=body?.max_output_tokens ?? 2048;
    if (!prepared || (body.request_kind!==undefined && body.request_kind!=='chat') ||
        body.response_format!==undefined || !integer(maxOutput,1,maxOutputForRequest(body.provider,'chat')))
      return {ok:false,error:'invalid_media_request',model_called:false};
    const sessionId=normalizeHostedSessionId(body.session_id);
    if (sessionId===null) return {ok:false,error:'invalid_session_id',model_called:false};
    if (routeVerified!==true || !config || config.provider!==body.provider || config.model!==body.model ||
        !['gemini','openrouter'].includes(config.provider) || config.vision_shared_input_rate_verified!==true ||
        (config.provider==='openrouter' && config.vision_openrouter_price_guard_verified!==true))
      return {ok:false,error:'media_route_unverified',model_called:false};
    // Reject before reserving if credentials for the EXISTING selected route
    // are missing. The provider adapter remains responsible for transport checks.
    const held=await reserveUsdMediaRequest(db,{player,memberAuthorized:true,routeVerified,requestId,
      kind:'vision',config,pricingVersion,trustedUpperBound,requestedMaxOutput:maxOutput});
    if (!held.ok) return {...held,model_called:false};
    let result;
    try {
      result=await providerCall(env,config.provider,config.model,prepared.messages,
        held.plan.effectiveMaxOutput,player,sessionId,'vision',undefined,config,held.plan);
    } catch {
      // A transport exception may occur after dispatch: no automatic refund.
      result={ok:false,category:'provider_network_error',attemptCount:null,mediaUsage:null};
    }
    const notDispatched=result.attemptCount===0 || (result.attemptCount===undefined &&
      ['relay_not_configured','provider_not_configured','invalid_model','invalid_provider','media_route_unverified'].includes(result.category));
    const outcome=notDispatched?'not_dispatched':result.ok?'success':
      result.blockedStage || result.providerErrorType?'provider_rejected':'provider_error';
    await recordRequestTrace(db,requestId,result);
    const settlement=await settleUsdMediaRequest(db,{requestId,playerId:player.id,config,pricingVersion,
      usage:result.mediaUsage??null,outcome,confirmedUnbilled:notDispatched});
    // Only safe response metadata; never expose upstream errors, raw payloads,
    // image bytes, hidden thoughts or credentials in settlement or diagnostics.
    return {ok:result.ok===true && settlement.ok===true,request_id:requestId,
      provider:config.provider,model:config.model,model_called:!notDispatched,
      ...(result.ok && settlement.ok ? {content:result.text} :
        {error:settlement.ok?providerFailureCode(result):settlement.error||'media_reconciliation_pending'}),
      finish_reason:result.finishReason||null,usage:settlement};
  }

  // Public-route preflight uses only server-reviewed exact-route bounds. A
  // quote contains no prompt/image and must be recomputed before dispatch.
  // A reviewed whole-request bound is required, independent of text token pricing.
  function speechContract(config) {
    return config?.media_kind==="speech_generation" && config.provider==="openrouter" &&
      config.speech_cost_verified===true && Array.isArray(config.voices) && config.voices.length>0 &&
      config.voices.length<=100 && config.voices.every(v=>typeof v==="string"&&v.length>0&&v.length<=200) &&
      mediaMoney(config.speech_max_cost_microusd) && config.speech_max_cost_microusd>0 &&
      !!prepareSpeechRequest(config,{model:config.model,voice:config.voices[0],input:"a"});
  }
  function speechReservePlan(config,balance) {
    if(!speechContract(config))return null;
    return balance>=config.speech_max_cost_microusd?{ok:true,reserveMicrousd:config.speech_max_cost_microusd}:{ok:false};
  }
  function speechBudgetLimit(env){
    const raw=env.HOSTED_SPEECH_BUDGET_MICROUSD;
    if(!/^\d+$/.test(String(raw??"")))return null;
    const amount=Number(raw);return mediaMoney(amount)&&amount>0?amount:null;
  }
  function speechRouteReady(env,config) {
    return env.HOSTED_SPEECH_ENABLED==="1" && !!env.OPENROUTER_API_KEY &&
      config?.media_live_verified===true && config.speech_cost_verified===true &&
      typeof config.media_pricing_version==="string" && speechContract(config) &&
      speechBudgetLimit(env)!==null && speechBudgetLimit(env)>=config.speech_max_cost_microusd;
  }
  function mediaRouteReady(env,player,config,kind) {
    if (kind==="speech_generation") return speechRouteReady(env,config);
    if (!config || config.media_live_verified!==true ||
        typeof config.media_pricing_version!=="string" || !config.media_pricing_version) return false;
    let transport;
    if (config.provider==="gemini") transport="aws_relay";
    else if (config.provider==="openai" && kind==="image_generation") transport="provider_direct";
    else if (config.provider==="openrouter" && kind==="image_generation" &&
      ["openai/gpt-image-2.6-flare","openai/gpt-image-2.6-sunburst"].includes(config.model)) transport="direct_openrouter";
    else if (config.provider==="openrouter" && kind==="vision")
      transport=playerUsesAwsOpenRouter(env,player)?"aws_relay":"direct_openrouter";
    else return false;
    if (!Array.isArray(config.media_verified_transports) || !config.media_verified_transports.includes(transport))
      return false;
    if (transport==="aws_relay") {
      try {const u=new URL(env.AWS_RELAY_URL);if(u.protocol!=="https:"||u.username||u.password||!env.BAO_INTERNAL_TOKEN)return false;}
      catch {return false;}
    } else if (transport==="provider_direct" ? !env.OPENAI_API_KEY : !env.OPENROUTER_API_KEY) return false;
    if (kind==="vision") return config.vision_shared_input_rate_verified===true &&
      (config.provider!=="openrouter"||config.vision_openrouter_price_guard_verified===true) &&
      Number.isSafeInteger(config.vision_verified_input_upper_bound) && config.vision_verified_input_upper_bound>0 &&
      Number.isSafeInteger(config.vision_verified_request_bytes) && config.vision_verified_request_bytes>0;
    return config.image_generation_verified===true && !!config.image_verified_bounds &&
      Object.values(config.image_verified_bounds).some(bound=>["textInput","imageInput","textOutput","imageOutput"].every(k=>mediaTokens(bound?.[k])));
  }

  async function hostedMediaCatalog(env,db,player,membership) {
    const empty={hosted_media_available:false};
    if (!hostedMediaReleased(env) || membership?.active!==true ||
        !player.wallet_enabled || player.wallet_billing_mode!==COST_BILLING_MODE) return empty;
    const vision=[],images=[],speech=[];
    for(const entry of modelConfigs(env)) {
      if (!entry?.provider || !entry?.model) continue;
      if(entry.media_kind==="realtime_call")continue;
      if(entry.media_kind==="speech_generation"){
        if(speechRouteReady(env,entry)&&await boundMediaPricingVersion(entry,entry.media_pricing_version,"speech_generation"))
          speech.push({provider:entry.provider,model:entry.model,voices:entry.voices});
      }else if(entry.media_kind==="image_generation") {
        const config=imageModelConfig(env,entry.provider,entry.model);
        if(!mediaRouteReady(env,player,config,"image_generation") ||
           !await boundMediaPricingVersion(config,config.media_pricing_version,"image_generation"))continue;
        const modes=Object.entries(config.image_verified_bounds).filter(([key,bound])=>
          /^[^|]{1,12}\\|[^|]{1,12}\\|(text|reference)$/.test(key) &&
          ["textInput","imageInput","textOutput","imageOutput"].every(k=>mediaTokens(bound?.[k])) &&
          (!key.endsWith("|reference")||bound.imageInput>0) &&
          !!reserveImagePlan(config,bound,Number.MAX_SAFE_INTEGER)?.ok).map(([key])=>key);
        if(modes.length)images.push({provider:entry.provider,model:entry.model,modes});
      }else{
        const route=await resolveHostedRoute(db,env,entry.provider,entry.model);
        const config=modelConfig(env,route.provider,route.model);
        if(!route.fallback && mediaRouteReady(env,player,config,"vision") &&
           await boundMediaPricingVersion(config,config.media_pricing_version,"vision"))
          vision.push({provider:entry.provider,model:entry.model});
      }
    }
    const preferred=["openai/gpt-image-2.6-flare","openai/gpt-image-2.6-sunburst"];
    const priority=m=>m.provider==="openrouter"&&preferred.includes(m.model)?preferred.indexOf(m.model):2;
    images.sort((a,b)=>priority(a)-priority(b));
    return vision.length||images.length||speech.length?{hosted_media_available:true,hosted_vision_models:vision,hosted_image_models:images,...(speech.length?{hosted_speech_models:speech}:{})}:empty;
  }

  async function prepareUsdMediaQuote(env,db,player,kind,body) {
    if (!(await accountMembership(db,player)).active)
      return {ok:false,error:"media_membership_required"};
    if (!player.wallet_enabled || player.wallet_billing_mode!==COST_BILLING_MODE)
      return {ok:false,error:"wallet_disabled"};
    if (!body || typeof body!=="object" || !["vision","image_generation","speech_generation"].includes(kind) ||
        typeof body.provider!=="string" || typeof body.model!=="string")
      return {ok:false,error:"invalid_media_request"};
    let config, trustedUpperBound, requestedMaxOutput, normalized;
    if (kind==="speech_generation") {
      const matches=modelConfigs(env).filter(e=>e?.media_kind===kind&&e.provider===body.provider&&e.model===body.model);
      config=matches.length===1?matches[0]:null;
      if(!speechRouteReady(env,config))return {ok:false,error:"media_route_unverified"};
      const spec=prepareSpeechRequest(config,{model:body.model,voice:body.voice,input:body.input});
      if(!spec)return {ok:false,error:"invalid_media_request"};
      normalized={provider:config.provider,model:config.model,voice:body.voice,input:body.input};
      trustedUpperBound=config.speech_max_cost_microusd;
    } else if (kind==="vision") {
      const selected=await resolveHostedRoute(db,env,body.provider,body.model);
      if (selected.fallback) return {ok:false,error:"media_route_unverified"};
      config=modelConfig(env,selected.provider,selected.model);
      const prepared=normalizeVisionMessages(body.messages);
      requestedMaxOutput=body.max_output_tokens;
      const sessionId=normalizeHostedSessionId(body.session_id);
      if (!prepared || sessionId===null || !integer(requestedMaxOutput,1,8192) ||
          body.response_format!==undefined ||
          (body.request_kind!==undefined && body.request_kind!=="chat"))
        return {ok:false,error:"invalid_media_request"};
      if (!config || config.vision_shared_input_rate_verified!==true ||
          !["gemini","openrouter"].includes(config.provider) ||
          (config.provider==="openrouter" && config.vision_openrouter_price_guard_verified!==true) ||
          !Number.isSafeInteger(config.vision_verified_input_upper_bound) ||
          config.vision_verified_input_upper_bound<=0 ||
          !Number.isSafeInteger(config.vision_verified_request_bytes) ||
          prepared.bytes>config.vision_verified_request_bytes)
        return {ok:false,error:"media_route_unverified"};
      // Bound is a reviewed whole-request upper limit, not base64/token math.
      trustedUpperBound=config.vision_verified_input_upper_bound;
      normalized={provider:config.provider,model:config.model,messages:prepared.messages,
        request_kind:"chat",max_output_tokens:requestedMaxOutput,...(sessionId?{session_id:sessionId}:{})};
    } else {
      config=imageModelConfig(env,body.provider,body.model);
      if (!config || config.image_generation_verified!==true)
        return {ok:false,error:"media_route_unverified"};
      normalized={provider:body.provider,model:body.model,prompt:body.prompt,ratio:body.ratio,
        quality:body.quality,reference:body.reference??null,referenceAuthorized:body.referenceAuthorized===true};
      if (!prepareHostedImageRequest(env,config,normalized))
        return {ok:false,error:"invalid_media_request_or_route"};
      // Exact quality/size/reference-mode bound, not a fixed average image price.
      const key=body.ratio+"|"+body.quality+"|"+(normalized.reference?"reference":"text");
      trustedUpperBound=config.image_verified_bounds?.[key];
      if (!trustedUpperBound || !["textInput","imageInput","textOutput","imageOutput"].every(k=>mediaTokens(trustedUpperBound[k])))
        return {ok:false,error:"media_pricing_unverified"};
      if (normalized.reference && trustedUpperBound.imageInput===0)
        return {ok:false,error:"media_pricing_unverified"};
    }
    if(!mediaRouteReady(env,player,config,kind))return {ok:false,error:"media_route_unverified"};
    const pricingVersion=config.media_pricing_version;
    const priceHash=await boundMediaPricingVersion(config,pricingVersion,kind);
    if (!priceHash) return {ok:false,error:"media_pricing_unverified"};
    const plan=kind==="speech_generation"?speechReservePlan(config,Number.MAX_SAFE_INTEGER):kind==="vision"?reserveVisionPlan(config,trustedUpperBound,requestedMaxOutput,Number.MAX_SAFE_INTEGER):
      reserveImagePlan(config,trustedUpperBound,Number.MAX_SAFE_INTEGER);
    if (!plan?.ok || !mediaMoney(plan.reserveMicrousd)) return {ok:false,error:"media_pricing_unverified"};
    await recoverExpiredMediaReservations(db,player.id);
    const wallet=await db.prepare("SELECT balance_microusd, enabled FROM wallets WHERE player_id=?")
      .bind(player.id).first();
    if (!wallet || wallet.enabled!==1 || !mediaMoney(wallet.balance_microusd))
      return {ok:false,error:"wallet_disabled"};
    if(wallet.balance_microusd<mediaEntryMinimum(kind))return {ok:false,error:'media_minimum_lights'};
    if (wallet.balance_microusd<plan.reserveMicrousd)
      return {ok:false,error:"insufficient_wallet_balance"};
    const quoteId=await sha256Hex(JSON.stringify([player.id,kind,priceHash,normalized,trustedUpperBound,plan.reserveMicrousd]));
    return {ok:true,quote:{quote_id:quoteId,provider:config.provider,model:config.model,
      max_microusd:plan.reserveMicrousd,wallet_balance_microusd:wallet.balance_microusd,pricing_version:priceHash},
      normalized,trusted:{memberAuthorized:true,routeVerified:true,config,pricingVersion,trustedUpperBound,
        confirmedMaxMicrousd:plan.reserveMicrousd}};
  }

  // Server-only image service: the trusted quote must cover the exact prompt,
  // reference, dimensions and quality. Never accept a client-supplied bound.
  async function runUsdImageRequest(env, db, player, body, trusted) {
    if (!trusted || trusted.memberAuthorized!==true || !(await accountMembership(db,player)).active)
      return {ok:false,error:"media_membership_required",model_called:false};
    const {config,pricingVersion,requestId,trustedUpperBound,routeVerified}=trusted;
    if (routeVerified!==true || !config || config.image_generation_verified!==true ||
        config.provider!==body?.provider || config.model!==body?.model)
      return {ok:false,error:"media_route_unverified",model_called:false};
    const spec=prepareHostedImageRequest(env,config,body);
    if (!spec) return {ok:false,error:"invalid_media_request_or_route",model_called:false};
    // Explicit confirmation of an exact server-side quote, not a blanket
    // permission to charge an amount supplied by the browser.
    const quote=reserveImagePlan(config,trustedUpperBound,Number.MAX_SAFE_INTEGER);
    if (!quote?.ok || !mediaMoney(quote.reserveMicrousd) ||
        trusted.confirmedMaxMicrousd!==quote.reserveMicrousd)
      return {ok:false,error:"media_quote_unconfirmed",model_called:false};
    const held=await reserveUsdMediaRequest(db,{player,memberAuthorized:true,routeVerified,requestId,
      kind:"image_generation",config,pricingVersion,trustedUpperBound,enforceEntryMinimum:true});
    if (!held.ok) return {...held,model_called:false};
    const result=await hostedImageCall(spec);
    const notDispatched=result.attemptCount===0;
    const outcome=notDispatched?"not_dispatched":result.ok?"success":
      result.blockedStage?"provider_rejected":"provider_error";
    await recordRequestTrace(db,requestId,result);
    const settlement=await settleUsdMediaRequest(db,{requestId,playerId:player.id,config,pricingVersion,
      usage:result.mediaUsage??null,outcome,confirmedUnbilled:notDispatched});
    // The generated image travels only in the response, never the ledger.
    return {ok:result.ok===true && settlement.ok===true,request_id:requestId,
      provider:config.provider,model:config.model,model_called:!notDispatched,
      ...(result.ok && settlement.ok ? {image:result.image} :
        {error:settlement.ok?result.category:settlement.error||"media_reconciliation_pending"}),
      usage:settlement};
  }

  async function runUsdSpeechRequest(env,db,player,body,trusted) {
    if(!trusted || trusted.memberAuthorized!==true || !(await accountMembership(db,player)).active)
      return {ok:false,error:"media_membership_required",model_called:false};
    const {config,pricingVersion,requestId,routeVerified,confirmedMaxMicrousd}=trusted;
    if(routeVerified!==true||!speechRouteReady(env,config)||confirmedMaxMicrousd!==config.speech_max_cost_microusd||
       body.provider!==config.provider||!prepareSpeechRequest(config,{model:body.model,voice:body.voice,input:body.input}))
      return {ok:false,error:"media_route_unverified",model_called:false};
    const held=await reserveUsdMediaRequest(db,{player,memberAuthorized:true,routeVerified,requestId,kind:"speech_generation",config,pricingVersion,speechBudget:speechBudgetLimit(env)});
    if(!held.ok)return {...held,model_called:false};
    const result=await callSpeechTransport({config,body:{model:body.model,voice:body.voice,input:body.input},
      key:env.OPENROUTER_API_KEY,fetcher:fetch,signal:AbortSignal.timeout(60000)});
    const cost=result.generationId?await lookupSpeechCostCandidate({generationId:result.generationId,model:config.model,
      key:env.OPENROUTER_API_KEY,fetcher:fetch,signal:AbortSignal.timeout(5000)}):null;
    const micro=cost?Math.round(cost.providerCostUsd*1e6):null;
    const usage=mediaMoney(micro)?{providerCostMicrousd:micro}:null;
    if(!usage && result.generationId){
      await db.prepare("UPDATE wallet_media_accounting SET evidence_ref=? WHERE request_id=? AND player_id=?")
        .bind(result.generationId,requestId,player.id).run();
    }
    const outcome=!result.dispatched?"not_dispatched":result.ok?"success":"provider_error";
    const settlement=await settleUsdMediaRequest(db,{requestId,playerId:player.id,config,pricingVersion,
      usage,outcome,confirmedUnbilled:!result.dispatched,evidenceRef:result.generationId});
    const ok=result.ok&&settlement.ok&&["ok","over_budget"].includes(settlement.settlement_status);
    // Keep audio out of the ledger and deliver only after successful settlement.
    let audio;
    if(ok){
      let binary="";
      for(let i=0;i<result.audio.length;i+=8192)binary+=String.fromCharCode(...result.audio.subarray(i,i+8192));
      audio={mime:"audio/mpeg",data:btoa(binary)};
    }
    return {ok,request_id:requestId,provider:config.provider,model:config.model,model_called:result.dispatched,
      ...(ok?{audio}:{error:settlement.ok?(result.error||"media_settlement_not_committed"):(settlement.error||"media_reconciliation_pending")}),usage:settlement};
  }

  return Object.freeze({
    runUsdSpeechRequest,
    costUsdChatRoute,
    runUsdImageRequest,
    runUsdVisionRequest,
    prepareUsdMediaQuote,
    reconcileUsdMediaRequest,
    hostedMediaCatalog,
    reserveUsdMediaRequest,
    settleUsdMediaRequest,
  });
})();

const {
  runUsdSpeechRequest,
  costUsdChatRoute,
  runUsdImageRequest,
  runUsdVisionRequest,
  prepareUsdMediaQuote,
    reconcileUsdMediaRequest,
    hostedMediaCatalog,
  reserveUsdMediaRequest,
  settleUsdMediaRequest,
} = WorkerCostChatSettlement;

export {
  runUsdSpeechRequest,
  WorkerCostChatSettlement,
  costUsdChatRoute,
  runUsdImageRequest,
  runUsdVisionRequest,
  prepareUsdMediaQuote,
    reconcileUsdMediaRequest,
    hostedMediaCatalog,
  reserveUsdMediaRequest,
  settleUsdMediaRequest,
};

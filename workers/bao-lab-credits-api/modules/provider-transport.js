import { readProviderChatStream } from "./chat-stream.js";

import {
  fail,
} from "./http.js";

import {
  estimatedPromptTokens,
  modelConfig,
  openRouterPriceGuard,
  providerCostMicrousd,
  normalizeOpenAIImageUsage,
  normalizeGeminiImageUsage,
} from "./model-pricing.js";

import {
  integer,
  safeInt,
  usageInt,
} from "./number-utils.js";

import { normalizeVisionMessages, hostedVisionGeminiParts } from "./chat-input.js";

import {
  playerUsesAwsOpenRouter,
} from "./runtime-config.js";

import {
  diagnosticSafetyRatings,
  usageFailureType,
} from "./usage-diagnostics.js";

function openRouterErrorType(data) {
  const type = data?.error?.metadata?.error_type;
  return ["content_policy_violation", "refusal"].includes(type) ? type : null;
}

const enc = new TextEncoder();

// Internal provider network-transport boundary. It owns provider payloads,
// upstream HTTP calls, response normalization and provider-facing error mapping.
// Route selection, pricing and wallet settlement stay outside this block.
const WorkerProviderTransport = (() => {
  // Hosted OpenRouter requests keep the stable system prefix as the first
  // system message. Claude requires an explicit cache breakpoint when the
  // selected endpoint may be Bedrock or Vertex; top-level automatic caching
  // would exclude those endpoints. Keep the rest of the conversation as plain
  // strings so only the stable prefix is cached.
  function openRouterExplicitCacheMessages(
    model,
    messages
  ) {
    if (
      !/^anthropic\/claude-/i.test(
        String(model || "")
      ) ||
      !Array.isArray(messages)
    ) {
      return messages;
    }

    const stableIndex =
      messages.findIndex(
        (message) =>
          message?.role ===
            "system" &&
          typeof message
            ?.content ===
            "string" &&
          message.content.trim()
      );

    if (
      stableIndex <
      0
    ) {
      return messages;
    }

    return messages.map(
      (message, index) =>
        index ===
        stableIndex
          ? {
              ...message,

              content: [
                {
                  type:
                    "text",

                  text:
                    message
                      .content,

                  cache_control: {
                    type:
                      "ephemeral",

                    ttl:
                      "1h",
                  },
                },
              ],
            }
          : message
    );
  }

  async function geminiErrorHint(
    response
  ) {
    try {
      const payload =
        await response.json();
  
      // Gemini errors may arrive either directly from Google or wrapped by the
      // AWS Sydney relay. Build one internal diagnostic string from known wrapper
      // locations. It is used only for classification and is never returned to
      // the player.
      const diagnosticParts =
        [
          payload?.error
            ?.message,
          typeof payload?.error ===
            "string"
            ? payload.error
            : null,
          payload?.message,
          payload?.detail,
          payload?.reason,
          payload?.hint,
          payload?.category,
          payload?.body?.error
            ?.message,
          payload?.body?.message,
          payload?.google?.error
            ?.message,
          payload?.google?.message,
          payload?.upstream?.error
            ?.message,
          payload?.upstream?.message,
          payload?.provider_error
            ?.message,
          payload?.response?.error
            ?.message,
          payload?.data?.error
            ?.message,
          payload?.cause?.message,
        ]
          .filter(
            (value) =>
              typeof value ===
                "string" &&
              value.trim()
          )
          .join(" ");
  
      let serialized =
        "";
  
      try {
        serialized =
          JSON.stringify(
            payload
          );
      }
  
      catch {
        serialized =
          "";
      }
  
      const message =
        `${diagnosticParts} ${serialized}`
          .toLowerCase()
          .slice(
            0,
            12000
          );
  
      const knownStatuses =
        new Set(
          [
            "INVALID_ARGUMENT",
            "FAILED_PRECONDITION",
            "PERMISSION_DENIED",
            "UNAUTHENTICATED",
            "RESOURCE_EXHAUSTED",
            "NOT_FOUND",
            "UNAVAILABLE",
          ]
        );
  
      const statusCandidates =
        [
          payload?.error
            ?.status,
          payload?.status,
          payload?.provider_status,
          payload?.providerStatus,
          payload?.body?.error
            ?.status,
          payload?.google?.error
            ?.status,
          payload?.upstream?.error
            ?.status,
          payload?.response?.error
            ?.status,
          payload?.data?.error
            ?.status,
        ];
  
      const providerStatus =
        statusCandidates
          .map(
            (value) =>
              String(
                value ||
                ""
              )
                .trim()
                .toUpperCase()
          )
          .find(
            (value) =>
              knownStatuses.has(
                value
              )
          ) ||
        null;
  
      if (
        /user location is not supported|location is not supported for (the )?api|not available in your (location|region|country)|unsupported (location|region|country)/.test(
          message
        )
      ) {
        return {
          hint:
            "region",
  
          providerStatus,
        };
      }
  
      if (
        /billing|billing account|enable billing|paid tier|paid plan|payment|required payment|prepay|prepaid|purchase|credit balance|insufficient provider credit/.test(
          message
        )
      ) {
        return {
          hint:
            "billing",
  
          providerStatus,
        };
      }
  
      if (
        /model[_ -]?not[_ -]?allowed|model[^a-z0-9]{0,8}(is )?not allowed|allowlist|whitelist|unsupported model/.test(
          message
        )
      ) {
        return {
          hint:
            "model_not_allowed",
  
          providerStatus,
        };
      }
  
      if (
        /thought.?signature|thought_signature/.test(
          message
        )
      ) {
        return {
          hint:
            "thought_signature",
  
          providerStatus,
        };
      }
  
      if (
        /max.?output.?tokens|generation.?config|thinking.?budget|thinking.?level/.test(
          message
        )
      ) {
        return {
          hint:
            "generation_config",
  
          providerStatus,
        };
      }
  
      if (
        /system.?instruction/.test(
          message
        )
      ) {
        return {
          hint:
            "system_instruction",
  
          providerStatus,
        };
      }
  
      if (
        /contents|turns?|parts?|roles?|conversation/.test(
          message
        )
      ) {
        return {
          hint:
            "message_format",
  
          providerStatus,
        };
      }
  
      if (
        /context.length|token.limit|too.many.tokens|input.too.long|request.too.large/.test(
          message
        )
      ) {
        return {
          hint:
            "context_limit",
  
          providerStatus,
        };
      }
  
      if (
        /(model.{0,80}(not.found|not.supported|not.available|deprecated|does not exist|unknown))|((not.found|not.supported|not.available|deprecated).{0,80}model)/.test(
          message
        ) ||
        providerStatus ===
          "NOT_FOUND"
      ) {
        return {
          hint:
            "model_unavailable",
  
          providerStatus,
        };
      }
  
      if (
        /api.?key|api_key|invalid key|key invalid|authentication|unauthenticated/.test(
          message
        ) ||
        providerStatus ===
          "UNAUTHENTICATED"
      ) {
        return {
          hint:
            "api_key",
  
          providerStatus,
        };
      }
  
      if (
        /permission denied|permission_denied|forbidden|not authorized|access denied|access not configured/.test(
          message
        ) ||
        providerStatus ===
          "PERMISSION_DENIED"
      ) {
        return {
          hint:
            "permission",
  
          providerStatus,
        };
      }
  
      if (
        /quota|resource exhausted|resource_exhausted|rate limit/.test(
          message
        ) ||
        providerStatus ===
          "RESOURCE_EXHAUSTED"
      ) {
        return {
          hint:
            "quota",
  
          providerStatus,
        };
      }
  
      if (
        /invalid.argument|invalid.request|bad request/.test(
          message
        ) ||
        providerStatus ===
          "INVALID_ARGUMENT"
      ) {
        return {
          hint:
            "invalid_argument",
  
          providerStatus,
        };
      }
  
      if (
        providerStatus ===
          "FAILED_PRECONDITION"
      ) {
        return {
          hint:
            "precondition",
  
          providerStatus,
        };
      }
  
      if (
        providerStatus ===
          "UNAVAILABLE"
      ) {
        return {
          hint:
            "unavailable",
  
          providerStatus,
        };
      }
  
      return {
        hint:
          "unknown",
  
        providerStatus,
      };
    }
  
    catch {
      return {
        hint:
          "invalid_error_payload",
  
        providerStatus:
          null,
      };
    }
  }
  
  function anthropicPayload(
    messages,
    model,
    maxOutput
  ) {
    const systemParts =
      messages
        .filter(
          (m) =>
            m.role ===
            "system"
        )
        .map(
          (m) => ({
            type:
              "text",
  
            text:
              m.content,
          })
        );
  
    const conversation =
      messages
        .filter(
          (m) =>
            m.role !==
            "system"
        )
        .map(
          (m) => ({
            role:
              m.role ===
                "assistant"
                ? "assistant"
                : "user",
  
            content:
              m.content,
          })
        );
  
    const payload = {
      model,
  
      max_tokens:
        maxOutput,
  
      messages:
        conversation,
  
      stream:
        false,
    };
  
    if (
      systemParts.length
    ) {
      payload.system =
        systemParts;
    }
  
    return payload;
  }
  
  async function recoverOpenRouterUsage(
    env,
    generationId
  ) {
    const id =
      String(
        generationId ||
        ""
      ).trim();

    if (
      !env.OPENROUTER_API_KEY ||
      !/^gen-[A-Za-z0-9_-]{8,200}$/.test(
        id
      )
    ) {
      return null;
    }

    try {
      const response =
        await fetch(
          "https://openrouter.ai/api/v1/generation?id=" +
            encodeURIComponent(
              id
            ),
          {
            method:
              "GET",

            headers: {
              authorization:
                `Bearer ${env.OPENROUTER_API_KEY}`,

              accept:
                "application/json",
            },

            signal:
              AbortSignal.timeout(
                5_000
              ),
          }
        );

      if (
        !response.ok
      ) {
        return null;
      }

      const payload =
        await response.json();

      const data =
        payload?.data ||
        {};

      const input =
        usageInt(
          data.tokens_prompt ??
          data.native_tokens_prompt
        );

      const output =
        usageInt(
          data.tokens_completion ??
          data.native_tokens_completion
        );

      if (
        input === null ||
        output === null
      ) {
        return null;
      }

      const costValue = data.total_cost ?? data.usage;
      const rawCost = costValue == null || costValue === '' ? NaN : Number(costValue);

      return {
        input,
        output,

        cached:
          safeInt(
            data.native_tokens_cached
          ),

        cacheWrite:
          0,

        reasoning:
          safeInt(
            data.native_tokens_reasoning
          ),

        providerCost:
          Number.isFinite(
            rawCost
          ) &&
          rawCost >= 0
            ? rawCost
            : null,
      };
    }

    catch {
      return null;
    }
  }

  function retryAfterSeconds(
    response
  ) {
    const raw =
      String(
        response?.headers?.get?.(
          "retry-after"
        ) ||
        ""
      ).trim();

    if (
      !raw
    ) {
      return null;
    }

    const numeric =
      Number(
        raw
      );

    if (
      Number.isFinite(
        numeric
      ) &&
      numeric >= 0
    ) {
      return Math.min(
        3600,
        Math.ceil(
          numeric
        )
      );
    }

    const timestamp =
      Date.parse(
        raw
      );

    if (
      !Number.isFinite(
        timestamp
      )
    ) {
      return null;
    }

    return Math.min(
      3600,
      Math.max(
        0,
        Math.ceil(
          (
            timestamp -
            Date.now()
          ) /
          1000
        )
      )
    );
  }

  async function rateLimitDiagnostic(
    response
  ) {
    let scope =
      "unknown";

    try {
      const payload =
        await response
          .clone()
          .json();

      const raw =
        [
          payload?.error?.message,
          payload?.message,
          payload?.error?.code,
          payload?.code,
          typeof payload?.error === "string"
            ? payload.error
            : "",
        ]
          .filter(
            value =>
              typeof value ===
                "string" ||
              typeof value ===
                "number"
          )
          .join(
            " "
          )
          .toLowerCase()
          .slice(
            0,
            1200
          );

      if (
        /insufficient|quota|credit|balance|budget|spend(?:ing)?|daily|weekly|monthly/.test(
          raw
        )
      ) {
        scope =
          "quota";
      }

      else if (
        /rate.?limit|too many requests|\brpm\b|\btpm\b|requests per|tokens per/.test(
          raw
        )
      ) {
        scope =
          "rate";
      }

      else if (
        /provider|upstream|capacity|overload|temporar(?:y|ily)|unavailable/.test(
          raw
        )
      ) {
        scope =
          "provider";
      }
    }

    catch {
      // Do not forward raw upstream error bodies. Only the safe enum below
      // leaves the Worker.
    }

    return {
      scope,

      retryAfterSeconds:
        retryAfterSeconds(
          response
        ),
    };
  }

  // Only trusted upstream usage, not an estimated amount or the HTTP outcome.
  // OpenRouter requires its complete reported cost; a text-only rate estimate
  // cannot account for additional image/provider charges.
  function normalizeHostedVisionUsage(provider, payload) {
    const count = n => Number.isSafeInteger(n) && n>=0 && n<=1_000_000_000;
    if (provider === "openrouter") {
      const u=payload?.usage;
      if (!u || typeof u.cost!=="number" || !Number.isFinite(u.cost) || u.cost<0) return null;
      const cost=providerCostMicrousd(u.cost);
      if (!Number.isSafeInteger(cost) || cost>1_000_000_000_000) return null;
      const input=u.prompt_tokens,output=u.completion_tokens,
        cached=u.prompt_tokens_details?.cached_tokens??0,
        cacheWrite=u.prompt_tokens_details?.cache_write_tokens??0,
        reasoning=u.completion_tokens_details?.reasoning_tokens??0;
      if (![input,output,cached,cacheWrite,reasoning].every(count) ||
          cached+cacheWrite>input || reasoning>output) return {providerCostMicrousd:cost};
      return {input,freshInput:input-cached-cacheWrite,cached,cacheWrite,output,reasoning,providerCostMicrousd:cost};
    }
    if (provider !== "gemini") return null;
    const u=payload?.usageMetadata;
    if (!u || (u.toolUsePromptTokenCount??0)!==0 ||
        (u.toolUsePromptTokensDetails?.length??0)!==0 ||
        (u.serviceTier!==undefined && !["standard","unspecified"].includes(u.serviceTier))) return null;
    const input=u.promptTokenCount,cached=u.cachedContentTokenCount??0,
      reasoning=u.thoughtsTokenCount??0,candidates=u.candidatesTokenCount??0,
      total=u.totalTokenCount;
    const output=candidates+reasoning;
    if (![input,cached,reasoning,candidates,total,output].every(count) ||
        cached>input || input+output!==total) return null;
    return {input,freshInput:input-cached,cached,cacheWrite:0,output,reasoning};
  }

  async function providerCall(
    env,
    provider,
    model,
    messages,
    maxOutput,
    player = null,
    sessionId = "",
    requestKind = "chat",
    responseFormat = undefined,
    pricingSnapshot = undefined,
    visionPlan = undefined,
    emit = undefined
  ) {
    let attemptCount = 0;
    const fetchGeneration = (...args) => { attemptCount += 1; return fetch(...args); };
    let endpoint;
    let init;
    let usingAwsRelay =
      false;
  
    const configuredModel =
      pricingSnapshot ?? modelConfig(
        env,
        provider,
        model
      );
  
    const streaming = requestKind === "chat" && typeof emit === "function";
    const vision = requestKind === "vision";
    // The HTTP route is not enabled yet. This internal transport is usable
    // only after a server-verified reservation for the exact selected route.
    if (vision) {
      const prepared=normalizeVisionMessages(messages);
      if (!prepared || !pricingSnapshot || pricingSnapshot.provider!==provider ||
          pricingSnapshot.model!==model || pricingSnapshot.vision_shared_input_rate_verified!==true ||
          !visionPlan || visionPlan.ok!==true ||
          !Number.isSafeInteger(visionPlan.estimatedInputTokens) || visionPlan.estimatedInputTokens<=0 ||
          visionPlan.effectiveMaxOutput!==maxOutput || responseFormat!==undefined ||
          !["gemini","openrouter"].includes(provider) ||
          (provider==="openrouter" && pricingSnapshot.vision_openrouter_price_guard_verified!==true))
        return {ok:false,category:"media_route_unverified",attemptCount:0,mediaUsage:null};
      messages=prepared.messages;
    } else if (visionPlan!==undefined) {
      return {ok:false,category:"media_route_unverified",attemptCount:0,mediaUsage:null};
    }

    const openRouterGuard =
      provider ===
        "openrouter"
        ? openRouterPriceGuard(
            configuredModel,
            vision ? visionPlan.estimatedInputTokens : estimatedPromptTokens(
              messages
            )
          )
        : null;

    if (vision && provider==="openrouter" && !openRouterGuard)
      return {ok:false,category:"media_route_unverified",attemptCount:0,mediaUsage:null};

    const openRouterMessages =
      provider ===
        "openrouter"
        ? openRouterExplicitCacheMessages(
            model,
            messages
          )
        : messages;
  
    if (
      provider ===
      "openrouter"
    ) {
      const useAwsRelay =
        playerUsesAwsOpenRouter(
          env,
          player
        );
  
      if (
        useAwsRelay
      ) {
        if (
          !env.AWS_RELAY_URL ||
          !env.BAO_INTERNAL_TOKEN
        ) {
          return {
            ok:
              false,
  
            category:
              "relay_not_configured",
          };
        }
  
        let relayBase;
  
        try {
          relayBase =
            new URL(
              env.AWS_RELAY_URL
            );
  
          if (
            relayBase.protocol !==
              "https:" ||
            relayBase.username ||
            relayBase.password
          ) {
            throw new Error(
              "bad_relay"
            );
          }
        }
  
        catch {
          return {
            ok:
              false,
  
            category:
              "relay_not_configured",
          };
        }
  
        endpoint =
          new URL(
            "/v1/chat",
            relayBase
          ).toString();
  
        usingAwsRelay =
          true;
  
        init = {
          method:
            "POST",
  
          headers: {
            authorization:
              `Bearer ${env.BAO_INTERNAL_TOKEN}`,
  
            "content-type":
              "application/json",
          },
  
          body:
            JSON.stringify(
              {
                provider:
                  "openrouter",
  
                model,
                messages:
                  openRouterMessages,
  
                max_output_tokens:
                  maxOutput,
                ...(streaming ? { stream: true } : {}),
  
                openrouter_provider:
                  openRouterGuard
                    ?.provider,
                ...(vision ? { openrouter_provider: {...openRouterGuard.provider,allow_fallbacks:false} } : {}),
  
                ...(sessionId
                  ? {
                      session_id:
                        sessionId,
                    }
                  : {}),
              }
            ),
        };
      }
  
      else {
        if (
          !env.OPENROUTER_API_KEY
        ) {
          return {
            ok:
              false,
  
            category:
              "provider_not_configured",
          };
        }
  
        endpoint =
          "https://openrouter.ai/api/v1/chat/completions";
  
        init = {
          method:
            "POST",
  
          headers: {
            authorization:
              `Bearer ${env.OPENROUTER_API_KEY}`,
  
            "content-type":
              "application/json",
          },
  
          body:
            JSON.stringify(
              {
                model,
                messages:
                  openRouterMessages,
  
                max_tokens:
                  maxOutput,
  
                stream:
                  streaming,
  
                provider:
                  openRouterGuard
                    ?.provider,
                ...(vision ? { provider: {...openRouterGuard.provider,allow_fallbacks:false} } : {}),
  
                ...(sessionId
                  ? {
                      session_id:
                        sessionId,
                    }
                  : {}),
  
                usage: {
                  include:
                    true,
                },
              }
            ),
        };
      }
    }
  
    else if (
      provider ===
      "gemini"
    ) {
      if (
        !env.AWS_RELAY_URL ||
        !env.BAO_INTERNAL_TOKEN
      ) {
        return {
          ok:
            false,
  
          category:
            "provider_not_configured",
        };
      }
  
      if (
        !/^[a-zA-Z0-9._-]{1,100}$/.test(
          model
        )
      ) {
        return {
          ok:
            false,
  
          category:
            "invalid_model",
        };
      }
  
      let relayBase;
  
      try {
        relayBase =
          new URL(
            env.AWS_RELAY_URL
          );
  
        if (
          relayBase.protocol !==
            "https:" ||
          relayBase.username ||
          relayBase.password
        ) {
          throw new Error(
            "bad_relay"
          );
        }
      }
  
      catch {
        return {
          ok:
            false,
  
          category:
            "relay_not_configured",
        };
      }
  
      endpoint =
        new URL(
          "/v1/chat",
          relayBase
        ).toString();
  
      const system =
        messages
          .filter(
            (m) =>
              m.role ===
              "system"
          )
          .map(
            (m) =>
              m.content
          )
          .join(
            "\n\n"
          );
  
      const contents =
        messages
          .filter(
            (m) =>
              m.role !==
              "system"
          )
          .map(
            (m) => ({
              role:
                m.role ===
                  "assistant"
                  ? "model"
                  : "user",
  
              parts: vision && Array.isArray(m.content)
                ? hostedVisionGeminiParts(m.content)
                : [
                  {
                    text:
                      m.content,
                  },
                ],
            })
          );
  
      const payload = {
        contents,
  
        generationConfig: {
          maxOutputTokens:
            maxOutput,
        },
      };
  
      if (responseFormat) payload.generationConfig.responseFormat = responseFormat;

      // Bounded JSON helpers share output space with reasoning. Keep their
      // thinking low so summary/status text can finish; story defaults stay intact.
      if ((requestKind === "status" || requestKind === "summary") && /^gemini-3(?:[.-])/.test(model)) {
        payload.generationConfig.thinkingConfig = { thinkingLevel: "low" };
      }

      if (system) {
        payload.systemInstruction =
          {
            parts: [
              {
                text:
                  system,
              },
            ],
          };
      }
  
      init = {
        method:
          "POST",
  
        headers: {
          authorization:
            `Bearer ${env.BAO_INTERNAL_TOKEN}`,
  
          "content-type":
            "application/json",
        },
  
        body:
          JSON.stringify(
            {
              model,
              payload,
              ...(streaming ? { stream: true } : {}),
            }
          ),
      };
    }
  
    else if (
      provider ===
      "anthropic"
    ) {
      if (
        !env.ANTHROPIC_API_KEY
      ) {
        return {
          ok:
            false,
  
          category:
            "provider_not_configured",
        };
      }
  
      if (
        !/^[a-zA-Z0-9._-]{1,120}$/.test(
          model
        )
      ) {
        return {
          ok:
            false,
  
          category:
            "invalid_model",
        };
      }
  
      endpoint =
        "https://api.anthropic.com/v1/messages";
  
      init = {
        method:
          "POST",
  
        headers: {
          "x-api-key":
            env.ANTHROPIC_API_KEY,
  
          "anthropic-version":
            "2023-06-01",
  
          "content-type":
            "application/json",
        },
  
        body:
          JSON.stringify(
            { ...anthropicPayload(messages, model, maxOutput), stream: streaming }
          ),
      };
    }
  
    else {
      return {
        ok:
          false,
  
        category:
          "invalid_provider",
      };
    }
  
    const route =
      (
        provider ===
          "gemini" ||
        usingAwsRelay
      )
        ? "aws_relay"
        : provider ===
            "openrouter"
          ? "direct_openrouter"
          : provider ===
              "anthropic"
            ? "direct_anthropic"
            : "provider_direct";
  
    const requestBytes =
      enc.encode(
        String(
          init?.body ||
          ""
        )
      ).length;

    // AWS relay adds another network hop and can legitimately need more
    // wall-clock time than direct provider calls. Keep this below the
    // current 180s Gunicorn timeout so the relay still owns the outer cutoff.
    const transportTimeoutMs =
      route ===
        "aws_relay"
        ? 170_000
        : 75_000;
  
    let response;
    const transportStartedAt =
      Date.now();
  
    try {
      response =
        await fetchGeneration(
          endpoint,
          {          ...init,
            ...(vision ? {redirect:"error", ...(route==="aws_relay"?{headers:{...init.headers,"X-YoruBay-Media":"vision"}}:{})} : {}),
  
            signal:
              AbortSignal.timeout(
                transportTimeoutMs
              ),
          }
        );
    }
  
    catch (error) {
      const elapsedMs =
        Math.max(
          0,
          Date.now() -
            transportStartedAt
        );

      return {
        attemptCount,
        ok:
          false,
  
        category:
          (
            provider ===
              "gemini" ||
            usingAwsRelay
          )
            ? "relay_network_error"
            : "provider_network_error",
  
        route,
        requestBytes,

        elapsedMs,
        transportTimeoutMs,

        transportFailure:
          error?.name ===
            "TimeoutError" ||
          elapsedMs >=
            Math.max(
              0,
              transportTimeoutMs -
                1_000
            )
            ? "timeout"
            : "network",
      };
    }
  
    if (
      !vision && !response.ok &&
      provider ===
        "openrouter" &&
      usingAwsRelay &&
      response.status ===
        400 &&
      openRouterMessages !==
        messages
    ) {
      let relayError =
        null;

      try {
        relayError =
          await response
            .clone()
            .json();
      }

      catch {
        relayError =
          null;
      }

      if (
        relayError
          ?.error ===
        "invalid_messages"
      ) {
        let fallbackBody;

        try {
          fallbackBody =
            JSON.parse(
              init.body
            );
        }

        catch {
          fallbackBody =
            null;
        }

        if (
          fallbackBody &&
          typeof fallbackBody ===
            "object"
        ) {
          fallbackBody.messages =
            messages;

          init = {
            ...init,

            body:
              JSON.stringify(
                fallbackBody
              ),
          };

          try {
            response =
              await fetchGeneration(
                endpoint,
                {
                  ...init,

                  signal:
                    AbortSignal.timeout(
                transportTimeoutMs
              ),
                }
              );
          }

          catch (error) {
            const elapsedMs =
              Math.max(
                0,
                Date.now() -
                  transportStartedAt
              );

            return {
              attemptCount,
              ok:
                false,

              category:
                "relay_network_error",

              route,
              requestBytes,

              elapsedMs,
              transportTimeoutMs,

              transportFailure:
                error?.name ===
                  "TimeoutError" ||
                elapsedMs >=
                  Math.max(
                    0,
                    transportTimeoutMs -
                      1_000
                  )
                  ? "timeout"
                  : "network",
            };
          }
        }
      }
    }

    if (
      !response.ok
    ) {
      const normalizedBillingUsage = normalizeHostedVisionUsage(provider, await response.clone().json().catch(()=>null));
      const mediaUsage = vision ? normalizedBillingUsage : undefined;
      const providerErrorType = provider === "openrouter" && response.status === 403
        ? openRouterErrorType(await response.clone().json().catch(() => null))
        : null;
      const rateLimit =
        response.status ===
          429
          ? await rateLimitDiagnostic(
              response
            )
          : null;

      const diagnostic =
        provider ===
          "gemini" &&
        response.status !==
          413
          ? await geminiErrorHint(
              response
            )
          : {
              hint:
                "unknown",
  
              providerStatus:
                null,
            };
  
      const category =
        response.status ===
          413
          ? route ===
              "aws_relay"
            ? "relay_request_too_large"
            : "provider_request_too_large"
          : provider ===
              "gemini" &&
            response.status ===
              400
            ? `google_bad_request_${diagnostic.hint}`
            : "provider_http_error";
  
      return {
        route,
        attemptCount,
        elapsedMs: Math.max(0, Date.now() - transportStartedAt),
        ok:
          false,
  
        category,
        providerErrorType,
        ...(vision ? {mediaUsage} : {billingUsage:normalizedBillingUsage}),
  
        upstreamStatus:
          response.status,
  
        providerStatus:
          diagnostic
            .providerStatus,

        rateLimitScope:
          rateLimit
            ?.scope,

        retryAfterSeconds: rateLimit?.retryAfterSeconds,
        route,
        requestBytes,
        transportTimeoutMs,
      };
    }
  
    let data;
    let incomplete = false;
    try {
      if (streaming && response.body && /^text\/event-stream\b/i.test(response.headers.get("content-type") || "")) {
        ({ data, incomplete } = await readProviderChatStream(response, provider, emit));
      } else {
        data = await response.json();
      }
    } catch {
      return {
        route, attemptCount, elapsedMs: Math.max(0, Date.now() - transportStartedAt),
        ok: false, category: "provider_invalid_json",
      };
    }
    const failureCategory = incomplete ? "provider_network_error" : "provider_empty_text";

    if (
      provider ===
      "openrouter"
    ) {
      if (data?.error) {
        return {
          ok: false, route, attemptCount, elapsedMs: Math.max(0, Date.now() - transportStartedAt),
          requestBytes, transportTimeoutMs, category: "provider_request_failed",
          providerErrorType: openRouterErrorType(data),
          ...(vision ? {mediaUsage:normalizeHostedVisionUsage(provider,data)} : {billingUsage:normalizeHostedVisionUsage(provider,data)}),
          input: usageInt(data.usage?.prompt_tokens),
          output: usageInt(data.usage?.completion_tokens),
        };
      }
      const text =
        data.choices?.[0]
          ?.message
          ?.content;

      // OpenRouter may reject completion content on a successful HTTP 200
      // response. Preserve its exact finish_reason for blocked-output
      // diagnostics and the frontend policy circuit; no billing change here.
      const finishReason = String(data.choices?.[0]?.finish_reason || "")
        .replace(/[^a-zA-Z_]/g, "").slice(0, 32).toUpperCase();

      const usage =
        data.usage ||
        {};

      let input =
        usageInt(
          usage.prompt_tokens
        );

      let output =
        usageInt(
          usage
            .completion_tokens
        );

      let cached =
        safeInt(
          usage
            .prompt_tokens_details
            ?.cached_tokens
        );

      let cacheWrite =
        safeInt(
          usage
            .prompt_tokens_details
            ?.cache_write_tokens
        );

      let reasoning =
        safeInt(
          usage
            .completion_tokens_details
            ?.reasoning_tokens
        );

      let providerCost =
        usage.cost == null || usage.cost === "" ? NaN : Number(usage.cost);

      providerCost =
        Number.isFinite(
          providerCost
        ) &&
        providerCost >= 0
          ? providerCost
          : null;

      const generationId =
        String(
          data.id ||
          response.headers.get(
            "x-generation-id"
          ) ||
          ""
        ).trim();

      if (
        (
          input === null ||
          output === null
        ) &&
        generationId
      ) {
        const recovered =
          await recoverOpenRouterUsage(
            env,
            generationId
          );

        if (recovered) {
          input =
            input ??
            recovered.input;

          output =
            output ??
            recovered.output;

          cached =
            recovered.cached;

          cacheWrite =
            recovered.cacheWrite;

          reasoning =
            recovered.reasoning;

          providerCost =
            providerCost ??
            recovered.providerCost;
        }
      }

      return {
        route,
        attemptCount,
        elapsedMs: Math.max(0, Date.now() - transportStartedAt),
        ok:
          typeof text ===
            "string" &&
          !!text.trim(),

        text,
        input,
        output,
        cached,
        cacheWrite,
        reasoning,
        providerCost,

        generationId:
          generationId ||
          null,
        ...(vision ? {mediaUsage:normalizeHostedVisionUsage(provider,data)} : {billingUsage:normalizeHostedVisionUsage(provider,data)}),

        category: failureCategory,
        finishReason: finishReason || null,
        candidateFinishReason: finishReason || null,
        blockedStage: ["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "CONTENT_FILTER"].includes(finishReason)
          ? "output" : null,
      };
    }

    if (
      provider ===
      "anthropic"
    ) {
      const text =
        Array.isArray(
          data.content
        )
          ? data.content
              .filter(
                (b) =>
                  b?.type ===
                    "text" &&
                  typeof b.text ===
                    "string"
              )
              .map(
                (b) =>
                  b.text
              )
              .join("")
          : "";
  
      const usage =
        data.usage ||
        {};
  
      const freshInput =
        usageInt(
          usage.input_tokens
        );
  
      const cacheWrite =
        safeInt(
          usage
            .cache_creation_input_tokens
        );
  
      const cached =
        safeInt(
          usage
            .cache_read_input_tokens
        );
  
      const input =
        freshInput === null
          ? null
          : freshInput +
            cacheWrite +
            cached;
  
      const output =
        usageInt(
          usage.output_tokens
        );
  
      const reasoning =
        safeInt(
          usage
            .output_tokens_details
            ?.thinking_tokens
        );
  
      return {
        route,
        attemptCount,
        elapsedMs: Math.max(0, Date.now() - transportStartedAt),
        ok:
          typeof text ===
            "string" &&
          !!text.trim(),
  
        generationId: data.id || null,
        ...(streaming && [input, freshInput, cached, cacheWrite, output, reasoning].every(Number.isSafeInteger)
          ? { billingUsage: { input, freshInput, cached, cacheWrite, output, reasoning } } : {}),
        text,
        input,
        freshInput,
        output,
        cached,
        cacheWrite,
        reasoning,
  
        providerCost:
          null,
  
        category: failureCategory,
  
        finishReason:
          String(
            data.stop_reason ||
            ""
          )
            .replace(
              /[^a-zA-Z0-9_-]/g,
              ""
            )
            .slice(
              0,
              40
            ),
      };
    }
  
    // Only visible model text is user content; thought parts are not displayable.
    // A 200 response with no candidate/only thoughts is a distinct diagnostic.
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    const candidate = candidates[0] || null;
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const visibleParts = parts.filter((part) =>
      typeof part?.text === "string" && part.thought !== true
    );
    const text = visibleParts.map((part) => part.text).join("");
    const candidateFinishReason = String(candidate?.finishReason || "")
      .replace(/[^A-Z_]/g, "").slice(0, 32);
    const promptBlockCode = String(data.promptFeedback?.blockReason || "")
      .replace(/[^A-Z_]/g, "").slice(0, 32);
    const promptBlockReason = promptBlockCode === "BLOCK_REASON_UNSPECIFIED" ? "" : promptBlockCode;
    const safetyRatings = diagnosticSafetyRatings(data.promptFeedback?.safetyRatings, candidate?.safetyRatings);
    const responseShape = candidates.length === 0
      ? "no_candidates"
      : !Array.isArray(candidate?.content?.parts)
        ? "no_parts"
        : parts.length === 0
          ? "empty_parts"
          : parts.every((part) => part?.thought === true)
            ? "thought_only"
            : visibleParts.length === 0
              ? "no_text_parts"
              : !text.trim()
                ? "blank_text"
                : "visible_text";
  
    const usage =
      data.usageMetadata ||
      {};
  
    const input =
      usageInt(
        usage.promptTokenCount
      );
  
    const cached =
      safeInt(
        usage
          .cachedContentTokenCount
      );
  
    const reasoning =
      safeInt(
        usage.thoughtsTokenCount
      );
  
    const total =
      usageInt(
        usage.totalTokenCount
      );

    const candidateOutput =
      usageInt(
        usage
          .candidatesTokenCount
      );

    const output =
      total !== null &&
      input !== null
        ? Math.max(
            0,
            total -
            input
          )
        : candidateOutput ===
            null
          ? null
          : candidateOutput +
            reasoning;
  
    return {
      route,
      attemptCount,
      elapsedMs: Math.max(0, Date.now() - transportStartedAt),
      ok:
        typeof text ===
          "string" &&
        !!text.trim(),
  
      generationId: data.responseId || null,
      ...(vision ? {mediaUsage:normalizeHostedVisionUsage(provider,data)} : {billingUsage:normalizeHostedVisionUsage(provider,data)}),
      text,
  
      input,
  
      freshInput:
        input === null
          ? null
          : Math.max(
              0,
              input -
              cached
            ),
  
      output,
      cached,
  
      cacheWrite:
        0,
  
      reasoning,
  
      providerCost:
        null,
  
      category: failureCategory,
      requestBytes,
      transportTimeoutMs,
      responseShape,
      candidateCount: candidates.length,
      candidateFinishReason,
      promptBlockReason,
      safetyRatings,
      blockedStage: /^(SAFETY|BLOCKLIST|PROHIBITED_CONTENT|SPII|IMAGE_SAFETY|CONTENT_FILTER)$/.test(candidateFinishReason)
        ? "output"
        : promptBlockReason
          ? "input"
          : null,
      finishReason: candidateFinishReason || promptBlockReason,
    };
  }
  
  // Dedicated image generation, matching the existing browser BYOK request
  // shapes. Only fixed official endpoints or the existing trusted Gemini relay.
  // No client key/URL, text-model call, auto-retry or fallback.
  function prepareHostedImageRequest(env, config, body) {
    if (!config || config.image_generation_verified!==true ||
        config.provider!==body?.provider || config.model!==body?.model ||
        typeof body.prompt!=="string" || !body.prompt.trim() || body.prompt.length>24000)
      return null;
    const {provider,model}=config;
    const ratio=body.ratio, quality=body.quality;
    const openai=provider==="openai" && model==="gpt-image-2.6-flare";
    const gemini=provider==="gemini" && ["gemini-3.1-flash-lite-image","gemini-3.1-flash-image"].includes(model);
    const openrouter=provider==="openrouter" && ["openai/gpt-image-2.6-flare","openai/gpt-image-2.6-sunburst"].includes(model);
    if (!openai && !gemini && !openrouter) return null;
    // Only approved initial models; higher-cost candidates remain BYOK.
    const sizes={"1:1":"1024x1024","3:2":"1536x1024","2:3":"1024x1536"};
    if ((openai || openrouter) && (!Object.hasOwn(sizes,ratio) || !["low","medium","high"].includes(quality))) return null;
    if (gemini && (!["1:1","16:9","9:16","4:3","3:4"].includes(ratio) ||
        !(model==="gemini-3.1-flash-lite-image"?["1K"]:["1K","2K","4K"]).includes(quality))) return null;
    let reference=null;
    if (body.reference!==undefined && body.reference!==null && body.reference!=="") {
      if (body.referenceAuthorized!==true) return null;
      const checked=normalizeVisionMessages([{role:"user",content:[
        {type:"text",text:"reference"},{type:"image_url",image_url:{url:body.reference}}
      ]}]);
      if (!checked) return null;
      reference=body.reference.slice("data:image/jpeg;base64,".length);
    }
    if (openai) {
      if (!env.OPENAI_API_KEY || typeof env.OPENAI_API_KEY!=="string" || /[\r\n]/.test(env.OPENAI_API_KEY)) return null;
      const headers={authorization:"Bearer "+env.OPENAI_API_KEY,"content-type":"application/json"};
      const payload={model,prompt:body.prompt,n:1,size:sizes[ratio],quality,output_format:"png"};
      let data=JSON.stringify(payload), endpoint="https://api.openai.com/v1/images/generations";
      if (reference) {
        const form=new FormData();
        for (const [key,value] of Object.entries(payload)) form.append(key,String(value));
        form.append("image[]",new Blob([Uint8Array.from(atob(reference),ch=>ch.charCodeAt(0))],{type:"image/jpeg"}),"reference.jpg");
        delete headers["content-type"];
        data=form; endpoint="https://api.openai.com/v1/images/edits";
      }
      return {endpoint,init:{method:"POST",headers,body:data,redirect:"error"},provider,model};
    }
    // The dedicated OpenRouter image endpoint is independent of chat/EC2.
    // Only the exact approved GPT model, one PNG, no provider fallback,
    // no user-controlled endpoint, passthrough parameters or external URLs.
    if (openrouter) {
      if (typeof env.OPENROUTER_API_KEY!=="string" || !env.OPENROUTER_API_KEY.trim() || /[\r\n]/.test(env.OPENROUTER_API_KEY)) return null;
      const payload={model,prompt:body.prompt,n:1,aspect_ratio:ratio,quality,output_format:"png",
        response_format:"b64_json",provider:{only:["openai"],allow_fallbacks:false},
        ...(reference?{input_references:[{type:"image_url",image_url:{url:"data:image/jpeg;base64,"+reference}}]}:{})};
      return {endpoint:"https://openrouter.ai/api/v1/images",provider,model,
        init:{method:"POST",headers:{authorization:"Bearer "+env.OPENROUTER_API_KEY,"content-type":"application/json"},
          body:JSON.stringify(payload),redirect:"error"}};
    }
    // Gemini currently uses the same AWS relay as hosted text. Do not create
    // an independent Google credential path just for image generation.
    if (!env.AWS_RELAY_URL || !env.BAO_INTERNAL_TOKEN) return null;
    let base;
    try {base=new URL(env.AWS_RELAY_URL);} catch {return null;}
    if (base.protocol!=="https:" || base.username || base.password) return null;
    const payload={contents:[{role:"user",parts:[{text:body.prompt},...(reference?[{inlineData:{mimeType:"image/jpeg",data:reference}}]:[])]}],
      generationConfig:{responseModalities:["TEXT","IMAGE"],imageConfig:{aspectRatio:ratio,imageSize:quality}}};
    return {endpoint:new URL("/v1/chat",base).href,provider,model,
      init:{method:"POST",headers:{authorization:"Bearer "+env.BAO_INTERNAL_TOKEN,"content-type":"application/json","X-YoruBay-Media":"image_generation"},
        body:JSON.stringify({model,payload}),redirect:"error"}};
  }

  async function readHostedImageJson(response) {
    const limit=24*1024*1024;
    if (Number(response.headers.get("content-length"))>limit || !response.body ||
        !/application\/json/i.test(response.headers.get("content-type")||"")) return null;
    const reader=response.body.getReader(), decoder=new TextDecoder();
    let size=0,text="";
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        size+=value.byteLength;
        if (size>limit) {await reader.cancel();return null;}
        text+=decoder.decode(value,{stream:true});
      }
      return JSON.parse(text+decoder.decode());
    } catch {return null;} finally {reader.releaseLock();}
  }

  function hostedGeneratedImage(payload, provider) {
    const candidates=provider==="gemini" ? payload?.candidates : null;
    if (provider==="gemini" && (!Array.isArray(candidates) || candidates.length!==1 ||
        !Array.isArray(candidates[0]?.content?.parts))) return null;
    const records=provider==="gemini" ? candidates[0].content.parts
      .filter(p=>!p?.thought && p?.inlineData).map(p=>({data:p.inlineData.data,mime:p.inlineData.mimeType}))
      : Array.isArray(payload?.data)?payload.data.map(p=>({data:p?.b64_json,mime:provider==="openrouter"?(p?.media_type??"image/png"):"image/png"})):null;
    if (!records || records.length!==1 || (provider==="openrouter" && records[0].mime!=="image/png")) return null;
    const {data,mime}=records[0], limit=16*1024*1024;
    if (!["image/png","image/jpeg","image/webp"].includes(mime) || typeof data!=="string" ||
        !data.length || data.length>Math.ceil(limit/3)*4 || data.length%4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
    let raw;
    try {raw=atob(data);if(btoa(raw)!==data)return null;} catch{return null;}
    if (raw.length>limit) return null;
    const png=raw.startsWith("\x89PNG\r\n\x1a\n");
    const jpeg=raw.startsWith("\xff\xd8\xff") && raw.endsWith("\xff\xd9");
    const webp=raw.startsWith("RIFF") && raw.slice(8,12)==="WEBP";
    if ((mime==="image/png"&&!png)||(mime==="image/jpeg"&&!jpeg)||(mime==="image/webp"&&!webp)) return null;
    return {mime_type:mime,data};
  }

  async function hostedImageCall(spec) {
    if (!spec) return {ok:false,attemptCount:0,category:"media_route_unverified",mediaUsage:null};
    let response;
    try {
      response=await fetch(spec.endpoint,{...spec.init,signal:AbortSignal.timeout(170_000)});
      const payload=await readHostedImageJson(response);
      // For OpenRouter the reported USD cost is authoritative; do not
      // infer charge from OpenAI/Gemini usage or an absent/null/string cost.
      const cost=payload?.usage?.cost;
      const routerCost=typeof cost==="number" && Number.isFinite(cost) && cost>=0 ? providerCostMicrousd(cost) : null;
      const mediaUsage=spec.provider==="openrouter"?
        (routerCost===null?null:{providerCostMicrousd:routerCost}):
        spec.provider==="openai"?normalizeOpenAIImageUsage(payload):normalizeGeminiImageUsage(payload);
      const image=response.ok && (spec.provider!=="openrouter" || (payload?.model===undefined || payload.model===spec.model))?hostedGeneratedImage(payload,spec.provider):null;
      const blocked=Boolean(payload?.promptFeedback?.blockReason ||
        ["SAFETY","IMAGE_SAFETY","PROHIBITED_CONTENT","BLOCKLIST"].includes(payload?.candidates?.[0]?.finishReason) ||
        ["content_policy_violation","moderation_blocked"].includes(payload?.error?.code) ||
        (spec.provider==="openrouter" && openRouterErrorType(payload)));
      return {ok:!!image,attemptCount:1,route:spec.provider==="gemini"?"aws_relay":spec.provider==="openrouter"?"direct_openrouter":"provider_direct",
        generationId:(spec.provider==="openrouter"?payload?.id:null)||response.headers.get("x-request-id")||payload?.responseId||null,
        category:image?null:blocked?"provider_content_rejected":"provider_image_unavailable",
        blockedStage:blocked?"output":null,mediaUsage,...(image?{image}:{})};
    } catch {
      return {ok:false,attemptCount:1,category:"provider_network_error",mediaUsage:null};
    }
  }

  function providerFailureCode(
    result
  ) {
    return (
      result?.category ===
        "provider_http_error" &&
      result?.upstreamStatus ===
        429
    )
      ? "provider_rate_limited"
      : (
          result?.category ||
          "provider_request_failed"
        );
  }

  function providerFailureResponse(
    result,
    requestId,
    identity = {}
  ) {
    const extra = {
      request_id:
        requestId,
    };
  
    if (
      [
        "aws_relay",
        "direct_openrouter",
        "direct_anthropic",
        "provider_direct",
      ].includes(
        result.route
      )
    ) {
      extra.route =
        result.route;
    }
  
    if (
      integer(
        result
          .requestBytes,
        1,
        10_000_000
      )
    ) {
      extra.request_bytes =
        result.requestBytes;
    }
  
    if (
      integer(
        result
          .upstreamStatus,
        400,
        599
      )
    ) {
      extra.upstream_http_status =
        result
          .upstreamStatus;
    }
  
    if (
      result
        .providerStatus
    ) {
      extra.provider_status =
        result
          .providerStatus;
    }

    if (
      [
        "rate",
        "quota",
        "provider",
        "unknown",
      ].includes(
        result
          .rateLimitScope
      )
    ) {
      extra.rate_limit_scope =
        result
          .rateLimitScope;
    }

    if (
      integer(
        result
          .retryAfterSeconds,
        1,
        3600
      )
    ) {
      extra.retry_after_seconds =
        result
          .retryAfterSeconds;
    }
  
    extra.failure_type = usageFailureType(providerFailureCode(result), result);
    if (identity.provider) extra.provider = identity.provider;
    if (identity.model) extra.model = identity.model;
    if (identity.settlement) extra.usage = identity.settlement;
    if (result.finishReason) extra.finish_reason = result.finishReason;
    if (result.candidateFinishReason) extra.candidate_finish_reason = result.candidateFinishReason;
    if (result.safetyRatings) extra.safety_ratings = result.safetyRatings;
    if (Number.isInteger(result.elapsedMs) && result.elapsedMs >= 0 && result.elapsedMs <= 600_000) {
      extra.elapsed_ms = result.elapsedMs;
    }
    if (Number.isInteger(result.transportTimeoutMs) && result.transportTimeoutMs > 0 && result.transportTimeoutMs <= 600_000) {
      extra.timeout_ms = result.transportTimeoutMs;
    }
    if (["no_candidates", "no_parts", "empty_parts", "thought_only", "no_text_parts", "blank_text"].includes(result.responseShape)) {
      extra.response_shape = result.responseShape;
    }
    if (Number.isInteger(result.candidateCount) && result.candidateCount >= 0 && result.candidateCount <= 100) {
      extra.candidate_count = result.candidateCount;
    }
    if (result.promptBlockReason) {
      extra.prompt_block_reason = result.promptBlockReason;
    }
    if (["input", "output"].includes(result.blockedStage)) {
      extra.blocked_stage = result.blockedStage;
    }
    if (Number.isInteger(result.input) && result.input >= 0 && result.input <= 1e9) {
      extra.observed_input_tokens = result.input;
    }
    if (Number.isInteger(result.output) && result.output >= 0 && result.output <= 1e9) {
      extra.observed_output_tokens = result.output;
    }
  
    return fail(
      providerFailureCode(
        result
      ),
      502,
      extra
    );
  }

  return Object.freeze({
    geminiErrorHint,
    anthropicPayload,
    recoverOpenRouterUsage,
    providerCall,
    prepareHostedImageRequest,
    hostedImageCall,
    providerFailureCode,
    providerFailureResponse,
  });
})();

const {
  geminiErrorHint,
  anthropicPayload,
  recoverOpenRouterUsage,
  providerCall,
  prepareHostedImageRequest,
  hostedImageCall,
  providerFailureCode,
  providerFailureResponse,
} = WorkerProviderTransport;

export {
  WorkerProviderTransport,
  anthropicPayload,
  geminiErrorHint,
  providerCall,
  prepareHostedImageRequest,
  hostedImageCall,
  providerFailureCode,
  providerFailureResponse,
  recoverOpenRouterUsage,
};

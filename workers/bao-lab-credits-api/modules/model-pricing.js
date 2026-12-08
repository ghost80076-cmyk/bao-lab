// Pure hosted-model allowlist, pricing and reservation calculations.
// Keep this module independent of storage, sessions, HTTP and provider transport.
const DEFAULT_PRICING_VERSION = "2026-09-25-v1";
const MODEL_PRICING_MAX_OUTPUT = 16384;
const MODEL_PRICING_MIN_AFFORDABLE_OUTPUT_TOKENS = 64;

const modelPricingSafeInt = (n) =>
  Number.isSafeInteger(n) &&
  n >= 0 &&
  n <= 1_000_000_000
    ? n
    : 0;

const WorkerModelPricing = (() => {
  function modelConfigs(
    env
  ) {
    const configs =
      [];
  
    for (
      const raw
      of [
        env.MODELS_JSON,
        env.MODELS_JSON_EXTRA,
      ]
    ) {
      if (!raw) {
        continue;
      }
  
      try {
        const parsed =
          JSON.parse(
            raw
          );
  
        if (
          Array.isArray(
            parsed
          )
        ) {
          configs.push(
            ...parsed
          );
        }
      }
  
      catch {
        // Ignore one malformed shard instead of discarding the other
        // valid allowlist shard.
      }
    }
  
    return configs;
  }
  
  // One reviewed provider promotion expires at the published date.
  // Keep the existing binding shape and respect later manually reviewed prices.
  // UTC is the explicit platform boundary; the provider may use another billing timezone.
  function modelConfig(
    env,
    provider,
    model,
    now = Date.now()
  ) {
    const config = (
      modelConfigs(
        env
      ).find(
        (m) =>
          !["image_generation","speech_generation","realtime_call"].includes(m?.media_kind) &&
          m?.provider ===
            provider &&
          m?.model ===
            model
      ) ||
      null
    );
    if (!config || now < Date.parse("2027-01-01T00:00:00Z")) return config;
    const direct = provider === "gemini" && model === "gemini-3.8-flash";
    const router = provider === "openrouter" && model === "google/gemini-3.8-flash";
    if ((!direct && !router) ||
        config.input_microusd_per_million !== 750000 ||
        config.output_microusd_per_million !== 3750000 ||
        config.cache_read_microusd_per_million !== 75000 ||
        (router && (config.openrouter_max_prompt_microusd_per_million !== 750000 ||
                    config.openrouter_max_completion_microusd_per_million !== 3750000))) return config;
    return {
      ...config,
      input_microusd_per_million: 1500000,
      output_microusd_per_million: 7500000,
      cache_read_microusd_per_million: 150000,
      ...(router ? {
        openrouter_max_prompt_microusd_per_million: 1500000,
        openrouter_max_completion_microusd_per_million: 7500000,
      } : {}),
      pricing_effective_from: "2027-01-01T00:00:00Z",
    };
  }
  
  function imageModelConfig(env,provider,model) {
    return modelConfigs(env).find(m=>m?.media_kind==="image_generation" && m.provider===provider && m.model===model) || null;
  }

  // Release requires an explicit server switch and per-route verified evidence.
  // Existing text configurations remain untouched; no model is enabled by default.
  function hostedMediaReleased(env) { return env?.HOSTED_MEDIA_ENABLED==="1"; }

  function modelAllowed(
    env,
    provider,
    model
  ) {
    return Boolean(
      modelConfig(
        env,
        provider,
        model
      )
    );
  }
  
  function pricingRate(
    config,
    key
  ) {
    const value =
      Number(
        config?.[key]
      );
  
    return (
      Number.isSafeInteger(
        value
      ) &&
      value >= 0
    )
      ? value
      : null;
  }
  
  function longContextActive(
    config,
    inputTokens
  ) {
    const threshold =
      pricingRate(
        config,
        "long_context_threshold_tokens"
      );
  
    return (
      threshold !== null &&
      threshold > 0 &&
      Number.isSafeInteger(
        inputTokens
      ) &&
      inputTokens >
        threshold
    );
  }
  
  function resolvedPricingRates(
    config,
    inputTokens
  ) {
    const longContext =
      longContextActive(
        config,
        inputTokens
      );
  
    const rate = (
      key
    ) => {
      if (longContext) {
        const tiered =
          pricingRate(
            config,
            `long_context_${key}`
          );
  
        if (
          tiered !== null
        ) {
          return tiered;
        }
      }
  
      return pricingRate(
        config,
        key
      );
    };
  
    const inputRate =
      rate(
        "input_microusd_per_million"
      );
  
    const outputRate =
      rate(
        "output_microusd_per_million"
      );
  
    return {
      longContext,
      inputRate,
      outputRate,
  
      cacheReadRate:
        rate(
          "cache_read_microusd_per_million"
        ) ??
        inputRate,
  
      cacheWriteRate:
        rate(
          "cache_write_microusd_per_million"
        ) ??
        inputRate,
    };
  }
  
  function openRouterPriceGuard(
    config,
    inputTokens
  ) {
    if (
      config?.provider !==
        "openrouter"
    ) {
      return null;
    }
  
    const rates =
      resolvedPricingRates(
        config,
        inputTokens
      );
  
    if (
      rates.inputRate ===
        null ||
      rates.outputRate ===
        null
    ) {
      return null;
    }
  
    const longPrefix =
      rates.longContext
        ? "long_context_"
        : "";
  
    const promptRate =
      pricingRate(
        config,
        `${longPrefix}openrouter_max_prompt_microusd_per_million`
      ) ??
      pricingRate(
        config,
        "openrouter_max_prompt_microusd_per_million"
      ) ??
      rates.inputRate;
  
    const completionRate =
      pricingRate(
        config,
        `${longPrefix}openrouter_max_completion_microusd_per_million`
      ) ??
      pricingRate(
        config,
        "openrouter_max_completion_microusd_per_million"
      ) ??
      rates.outputRate;
  
    return {
      promptRate,
      completionRate,
  
      longContext:
        rates.longContext,
  
      provider: {
        max_price: {
          prompt:
            promptRate /
            1_000_000,
  
          completion:
            completionRate /
            1_000_000,
        },
      },
    };
  }
  
  function ceilDivBigInt(
    n,
    d
  ) {
    return (
      (
        n +
        d -
        1n
      ) /
      d
    );
  }
  
  function costBucketsMicrousd(
    buckets
  ) {
    let numerator =
      0n;
  
    for (
      const [
        tokens,
        rate,
      ]
      of buckets
    ) {
      if (
        !Number.isSafeInteger(
          tokens
        ) ||
        tokens < 0 ||
        !Number.isSafeInteger(
          rate
        ) ||
        rate < 0
      ) {
        return null;
      }
  
      numerator +=
        BigInt(
          tokens
        ) *
        BigInt(
          rate
        );
    }
  
    const value =
      ceilDivBigInt(
        numerator,
        1_000_000n
      );
  
    if (
      value >
      BigInt(
        Number.MAX_SAFE_INTEGER
      )
    ) {
      return null;
    }
  
    return Number(
      value
    );
  }
  
  function providerCostMicrousd(
    value
  ) {
    if (
      value === null ||
      value === undefined ||
      value === ""
    ) {
      return null;
    }
  
    const cost =
      Number(
        value
      );
  
    if (
      !Number.isFinite(
        cost
      ) ||
      cost < 0
    ) {
      return null;
    }
  
    const microusd =
      Math.round(
        cost *
        1_000_000
      );
  
    return Number.isSafeInteger(
      microusd
    )
      ? microusd
      : null;
  }
  
  function usageForStorage(
    result
  ) {
    const input =
      modelPricingSafeInt(
        result?.input
      );
  
    const cached =
      modelPricingSafeInt(
        result?.cached
      );
  
    const cacheWrite =
      modelPricingSafeInt(
        result
          ?.cacheWrite
      );
  
    const reasoning =
      modelPricingSafeInt(
        result
          ?.reasoning
      );
  
    const output =
      modelPricingSafeInt(
        result?.output
      );
  
    const freshInput =
      modelPricingSafeInt(
        result?.freshInput ??
        Math.max(
          0,
          input -
          cached -
          cacheWrite
        )
      );
  
    return {
      input,
      freshInput,
      cached,
      cacheWrite,
      reasoning,
      output,
  
      providerCostMicrousd:
        providerCostMicrousd(
          result
            ?.providerCost
        ),
    };
  }
  
  function computedUsageCostMicrousd(
    config,
    stored
  ) {
    const rates =
      resolvedPricingRates(
        config,
        stored.input
      );
  
    if (
      rates.inputRate ===
        null ||
      rates.outputRate ===
        null
    ) {
      return null;
    }
  
    return costBucketsMicrousd(
      [
        [
          stored.freshInput,
          rates.inputRate,
        ],
  
        [
          stored.cached,
          rates.cacheReadRate,
        ],
  
        [
          stored.cacheWrite,
          rates.cacheWriteRate,
        ],
  
        [
          stored.output,
          rates.outputRate,
        ],
      ]
    );
  }
  
  function actualUsageCostMicrousd(
    config,
    stored
  ) {
    return (
      stored
        .providerCostMicrousd !==
          null &&
      stored
        .providerCostMicrousd !==
          undefined
    )
      ? stored
          .providerCostMicrousd
      : computedUsageCostMicrousd(
          config,
          stored
        );
  }
  
  // Dedicated image generation only. Counts are mutually exclusive, normalized
  // by a trusted provider adapter, never copied from a client quote.
  // Unknown usage/rates are not zero. No runtime route is enabled here.
  const imageCostFields = Object.freeze([
    ["textInput", "text_input_microusd_per_million"],
    ["imageInput", "image_input_microusd_per_million"],
    ["textOutput", "text_output_microusd_per_million"],
    ["imageOutput", "image_output_microusd_per_million"],
  ]);

  // Exact direct Images / generateContent usage schemas; no billing inferred
  // from HTTP status, presence of an image, or the client. Null = reconcile.
  const validMediaCount = n => Number.isSafeInteger(n) && n >= 0;
  const mediaSumMatches = (total, ...counts) =>
    validMediaCount(total) && counts.every(validMediaCount) &&
    counts.reduce((s,n)=>s+BigInt(n),0n)===BigInt(total);

  function normalizeOpenAIImageUsage(payload) {
    const u=payload?.usage;
    // SVG authoring has its own billing and is not part of this contract.
    if (!u || payload.svg_usage != null) return null;
    const i=u.input_tokens_details, o=u.output_tokens_details;
    if (!i || !mediaSumMatches(u.input_tokens,i.text_tokens,i.image_tokens) ||
        !mediaSumMatches(u.total_tokens,u.input_tokens,u.output_tokens)) return null;
    // The dedicated Images API documents output_tokens as image output when
    // output details are absent; if supplied, reconcile both buckets.
    const textOutput=o===undefined || o===null ? 0 : o.text_tokens;
    const imageOutput=o===undefined || o===null ? u.output_tokens : o.image_tokens;
    if (!mediaSumMatches(u.output_tokens,textOutput,imageOutput)) return null;
    // New cache/other billable dimensions require their own reviewed rates.
    if (Object.keys(i).some(k=>!["text_tokens","image_tokens"].includes(k)) ||
        (o && Object.keys(o).some(k=>!["text_tokens","image_tokens"].includes(k)))) return null;
    return {textInput:i.text_tokens,imageInput:i.image_tokens,textOutput,imageOutput};
  }

  function splitGeminiImageModalities(total, details) {
    if (!validMediaCount(total)) return null;
    if (details===undefined && total===0) return {TEXT:0,IMAGE:0};
    if (!Array.isArray(details) || details.length>2) return null;
    const counts={TEXT:0,IMAGE:0}, seen=new Set();
    for (const part of details) {
      if (!part || !["TEXT","IMAGE"].includes(part.modality) ||
          seen.has(part.modality) || !validMediaCount(part.tokenCount)) return null;
      seen.add(part.modality); counts[part.modality]=part.tokenCount;
    }
    return mediaSumMatches(total,counts.TEXT,counts.IMAGE) ? counts : null;
  }

  function normalizeGeminiImageUsage(payload) {
    const u=payload?.usageMetadata;
    if (!u) return null;
    // Direct, non-cached, non-tool generateContent only. Never substitute
    // a standard rate for cache, tool, continuation or alternate service tier.
    if ((u.cachedContentTokenCount??0)!==0 || (u.toolUsePromptTokenCount??0)!==0 ||
        (u.cacheTokensDetails?.length??0)!==0 || (u.toolUsePromptTokensDetails?.length??0)!==0 ||
        (u.serviceTier!==undefined && !["standard","unspecified"].includes(u.serviceTier)) ||
        payload.continuationToken != null) return null;
    const candidates=u.candidatesTokenCount===undefined ? 0 : u.candidatesTokenCount;
    const thoughts=u.thoughtsTokenCount===undefined ? 0 : u.thoughtsTokenCount;
    if (!mediaSumMatches(u.totalTokenCount,u.promptTokenCount,candidates,thoughts)) return null;
    const input=splitGeminiImageModalities(u.promptTokenCount,u.promptTokensDetails);
    const output=splitGeminiImageModalities(candidates,u.candidatesTokensDetails);
    if (!input || !output || !Number.isSafeInteger(output.TEXT+thoughts)) return null;
    return {textInput:input.TEXT,imageInput:input.IMAGE,
      textOutput:output.TEXT+thoughts,imageOutput:output.IMAGE};
  }

  function imageUsageCostMicrousd(config, usage) {
    if (!config || !usage || typeof usage !== "object") return null;
    const buckets = [];
    for (const [countKey, rateKey] of imageCostFields) {
      const count = usage[countKey];
      const rate = config[rateKey];
      if (!Number.isSafeInteger(count) || count < 0 ||
          !Number.isSafeInteger(rate) || rate < 0) return null;
      buckets.push([count, rate]);
    }
    return costBucketsMicrousd(buckets);
  }

  function actualImageCostMicrousd(config, usage) {
    if (!usage || typeof usage !== "object") return null;
    // A verified, complete upstream cost (including explicit zero) supersedes
    // token buckets. Missing/invalid upstream cost must not be treated as zero.
    const cost = usage.providerCostMicrousd;
    if (cost !== null && cost !== undefined) {
      return Number.isSafeInteger(cost) && cost >= 0 ? cost : null;
    }
    return imageUsageCostMicrousd(config, usage);
  }

  function reserveImagePlan(config, trustedUpperBound, walletBalance) {
    if (!Number.isSafeInteger(walletBalance) || walletBalance < 0) return null;
    // Bounds must cover all billable dimensions, including reference images
    // and text/thought output where applicable. Do not use a per-image average.
    const reserveMicrousd = imageUsageCostMicrousd(config, trustedUpperBound);
    if (reserveMicrousd === null) return null;
    return { ok: walletBalance >= reserveMicrousd, reserveMicrousd };
  }

  function estimatedPromptTokens(
    messages
  ) {
    let ascii =
      0;
  
    let nonAscii =
      0;
  
    for (
      const message
      of messages
    ) {    for (
        const ch
        of message.content
      ) {
        if (
          ch.codePointAt(0) <=
          0x7f
        ) {
          ascii += 1;
        }
  
        else {
          nonAscii += 1;
        }
      }
    }
  
    const estimate =
      ascii / 4 +
      nonAscii *
        1.15 +
      messages.length *
        10 +
      96;
  
    return Math.max(
      1,
      Math.ceil(
        estimate *
        1.20
      )
    );
  }
  
  function reservePlan(
    config,
    messages,
    requestedMaxOutput,
    walletBalance
  ) {
    return reservePlanForInput(config, estimatedPromptTokens(messages), requestedMaxOutput, walletBalance);
  }

  // Native Vision with verified shared text/image input-token pricing only.
  // The caller must obtain a conservative total input bound (including all
  // text, image and provider overhead) from the exact authorized route.
  // Routes with distinct image pricing need an explicit multimodal plan.
  function reserveVisionPlan(config, trustedTotalInputUpperBound, requestedMaxOutput, walletBalance) {
    if (config?.vision_shared_input_rate_verified !== true ||
        !Number.isSafeInteger(trustedTotalInputUpperBound) || trustedTotalInputUpperBound <= 0 ||
        !Number.isSafeInteger(requestedMaxOutput) || requestedMaxOutput <= 0 ||
        requestedMaxOutput > MODEL_PRICING_MAX_OUTPUT ||
        !Number.isSafeInteger(walletBalance) || walletBalance < 0) return null;
    // Do not let a missing price coerce to zero in the legacy text helper.
    if (!Number.isSafeInteger(config.input_microusd_per_million) || config.input_microusd_per_million < 0 ||
        !Number.isSafeInteger(config.output_microusd_per_million) || config.output_microusd_per_million < 0) return null;
    return reservePlanForInput(config, trustedTotalInputUpperBound, requestedMaxOutput, walletBalance);
  }

  function reservePlanForInput(config, estimatedInputTokens, requestedMaxOutput, walletBalance) {
    const rates =
      resolvedPricingRates(
        config,
        estimatedInputTokens
      );
  
    if (
      rates.inputRate ===
        null ||
      rates.outputRate ===
        null
    ) {
      return null;
    }
  
    const guard =
      openRouterPriceGuard(
        config,
        estimatedInputTokens
      );
  
    const reserveInputRate =
      Math.max(
        rates.inputRate,
        rates.cacheWriteRate ?? 0,
        guard?.promptRate ?? 0
      );
  
    const reserveOutputRate =
      Math.max(
        rates.outputRate,
        guard?.completionRate ?? 0
      );
  
    const inputReserveMicrousd =
      costBucketsMicrousd(
        [
          [
            estimatedInputTokens,
            reserveInputRate,
          ],
        ]
      );
  
    if (
      inputReserveMicrousd ===
      null
    ) {
      return null;
    }
  
    if (
      walletBalance <
      inputReserveMicrousd
    ) {
      return {
        ok:
          false,
  
        estimatedInputTokens,
        inputReserveMicrousd,
  
        affordableOutputTokens:
          0,
  
        pricingTier:
          rates.longContext
            ? "long_context"
            : "standard",
      };
    }
  
    if (
      reserveOutputRate ===
        0
    ) {
      return {
        ok:
          true,
  
        estimatedInputTokens,
        inputReserveMicrousd,
  
        outputReserveMicrousd:
          0,
  
        reserveMicrousd:
          inputReserveMicrousd,
  
        effectiveMaxOutput:
          requestedMaxOutput,
  
        pricingTier:
          rates.longContext
            ? "long_context"
            : "standard",
  
        openRouterMaxPromptMicrousdPerMillion:
          guard?.promptRate ??
          null,
  
        openRouterMaxCompletionMicrousdPerMillion:
          guard?.completionRate ??
          null,
      };
    }
  
    const outputBudget =
      walletBalance -
      inputReserveMicrousd;
  
    const affordableBig =
      (
        BigInt(
          outputBudget
        ) *
        1_000_000n
      ) /
      BigInt(
        reserveOutputRate
      );
  
    const affordableOutputTokens =
      affordableBig >
        BigInt(
          MODEL_PRICING_MAX_OUTPUT
        )
        ? MODEL_PRICING_MAX_OUTPUT
        : Number(
            affordableBig
          );
  
    const effectiveMaxOutput =
      Math.min(
        requestedMaxOutput,
        Math.max(
          0,
          affordableOutputTokens
        )
      );
  
    const minimumNeeded =
      Math.min(
        requestedMaxOutput,
        MODEL_PRICING_MIN_AFFORDABLE_OUTPUT_TOKENS
      );
  
    if (
      effectiveMaxOutput <
      minimumNeeded
    ) {
      return {
        ok:
          false,
  
        estimatedInputTokens,
        inputReserveMicrousd,
        affordableOutputTokens:
          effectiveMaxOutput,
  
        pricingTier:
          rates.longContext
            ? "long_context"
            : "standard",
      };
    }
  
    const outputReserveMicrousd =
      costBucketsMicrousd(
        [
          [
            effectiveMaxOutput,
            reserveOutputRate,
          ],
        ]
      );
  
    if (
      outputReserveMicrousd ===
      null
    ) {
      return null;
    }
  
    const reserveMicrousd =
      inputReserveMicrousd +
      outputReserveMicrousd;
  
    if (
      !Number.isSafeInteger(
        reserveMicrousd
      )
    ) {
      return null;
    }
  
    return {
      ok:
        true,
  
      estimatedInputTokens,
      inputReserveMicrousd,
      outputReserveMicrousd,
      reserveMicrousd,
      effectiveMaxOutput,
  
      pricingTier:
        rates.longContext
          ? "long_context"
          : "standard",
  
      openRouterMaxPromptMicrousdPerMillion:
        guard?.promptRate ??
        null,
  
      openRouterMaxCompletionMicrousdPerMillion:
        guard?.completionRate ??
        null,
    };
  }

  return Object.freeze({
    modelConfigs,
    modelConfig,
    imageModelConfig,
    hostedMediaReleased,
    modelAllowed,
    pricingRate,
    longContextActive,
    resolvedPricingRates,
    openRouterPriceGuard,
    ceilDivBigInt,
    costBucketsMicrousd,
    providerCostMicrousd,
    usageForStorage,
    computedUsageCostMicrousd,
    actualUsageCostMicrousd,
    estimatedPromptTokens,
    normalizeOpenAIImageUsage,
    normalizeGeminiImageUsage,
    imageUsageCostMicrousd,
    actualImageCostMicrousd,
    reserveImagePlan,
    reserveVisionPlan,
    reservePlan,
  });
})();

const {
  modelConfigs,
  modelConfig,
  imageModelConfig,
  hostedMediaReleased,
  modelAllowed,
  pricingRate,
  longContextActive,
  resolvedPricingRates,
  openRouterPriceGuard,
  ceilDivBigInt,
  costBucketsMicrousd,
  providerCostMicrousd,
  usageForStorage,
  computedUsageCostMicrousd,
  actualUsageCostMicrousd,
  estimatedPromptTokens,
  normalizeOpenAIImageUsage,
  normalizeGeminiImageUsage,
  imageUsageCostMicrousd,
  actualImageCostMicrousd,
  reserveImagePlan,
  reserveVisionPlan,
  reservePlan,
} = WorkerModelPricing;

export {
  DEFAULT_PRICING_VERSION,
  WorkerModelPricing,
  actualUsageCostMicrousd,
  ceilDivBigInt,
  computedUsageCostMicrousd,
  costBucketsMicrousd,
  estimatedPromptTokens,
  normalizeOpenAIImageUsage,
  normalizeGeminiImageUsage,
  imageUsageCostMicrousd,
  actualImageCostMicrousd,
  reserveImagePlan,
  reserveVisionPlan,
  longContextActive,
  modelAllowed,
  modelConfig,
  imageModelConfig,
  hostedMediaReleased,
  modelConfigs,
  openRouterPriceGuard,
  pricingRate,
  providerCostMicrousd,
  reservePlan,
  resolvedPricingRates,
  usageForStorage,
};

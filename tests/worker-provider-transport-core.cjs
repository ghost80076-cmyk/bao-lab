const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const modulePath = path.join(
  __dirname,
  "../workers/bao-lab-credits-api/modules/provider-transport.js"
);
const costSettlementPath = path.join(
  __dirname,
  "../workers/bao-lab-credits-api/modules/cost-chat-settlement.js"
);
const source = fs.readFileSync(modulePath, "utf8");
const costSettlementSource = fs.readFileSync(costSettlementPath, "utf8");

assert.match(
  source,
  /const WorkerProviderTransport = \(\(\) => \{/,
  "provider network helpers must stay grouped behind WorkerProviderTransport"
);
for (const helper of [
  "geminiErrorHint",
  "anthropicPayload",
  "recoverOpenRouterUsage",
  "providerCall",
  "providerFailureCode",
  "providerFailureResponse",
]) {
  assert.match(source, new RegExp("\\b" + helper + "\\b"), "WorkerProviderTransport is missing " + helper);
}

assert.match(
  source,
  /const transportTimeoutMs\s*=\s*route\s*===\s*"aws_relay"\s*\?\s*170_000\s*:\s*75_000/,
  "AWS relay must have more timeout headroom than direct provider calls"
);

assert.match(
  source,
  /transportFailure:\s*error\?\.name\s*===\s*"TimeoutError"/,
  "provider transport failures must distinguish timeout from network interruption"
);
assert.match(
  costSettlementSource,
  /elapsed_ms:\s*integer\(\s*result\.elapsedMs/,
  "ambiguous refunded responses must expose safe elapsed timing"
);
assert.match(
  costSettlementSource,
  /transport_failure:\s*\[\s*"timeout",\s*"network",/,
  "ambiguous refunded responses must expose a safe failure kind"
);

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

(async () => {
  const {
    WorkerProviderTransport,
    providerCall,
    providerFailureCode,
    providerFailureResponse,
    anthropicPayload,
  } = await import(pathToFileURL(modulePath).href);

  assert.equal(WorkerProviderTransport.providerCall, providerCall);
  assert.equal(WorkerProviderTransport.providerFailureCode, providerFailureCode);
  assert.equal(WorkerProviderTransport.providerFailureResponse, providerFailureResponse);
  assert.equal(WorkerProviderTransport.anthropicPayload, anthropicPayload);

  const originalFetch = globalThis.fetch;
  const requests = [];

  try {
    globalThis.fetch = async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      requests.push({ url: String(url), init, body });

      if (String(url).startsWith("https://openrouter.ai/api/v1/generation?id=")) {
        return jsonResponse({
          data: {
            id: "gen-recovery123",
            tokens_prompt: 77,
            tokens_completion: 11,
            native_tokens_cached: 7,
            native_tokens_reasoning: 3,
            total_cost: 0.000456,
          },
        });
      }

      if (String(url) === "https://openrouter.ai/api/v1/chat/completions") {
        if (body?.model === "openai/error-envelope") {
          return jsonResponse({ error: { message: "private provider detail", metadata: { error_type: "content_policy_violation" } } });
        }
        if (body?.model === "openai/content-filter") {
          return jsonResponse({
            choices: [{ message: { content: null }, finish_reason: "content_filter" }],
            usage: { prompt_tokens: 80, completion_tokens: 0, cost: 0 },
          });
        }
        if (body?.model === "openai/usage-recovery") {
          return jsonResponse({
            id: "gen-recovery123",
            choices: [{ message: { content: "Recovered usage" } }],
          });
        }
        if (body?.model === "openai/too-large") {
          return jsonResponse({ error: { message: "payload too large" } }, 413);
        }
        if (body?.model === "openai/rate-limited") {
          return new Response(JSON.stringify({
            error: { message: "Rate limit exceeded: 20 requests per minute" },
          }), {
            status: 429,
            headers: {
              "content-type": "application/json",
              "retry-after": "7",
            },
          });
        }
        return jsonResponse({
          choices: [{ message: { content: "OpenRouter OK" } }],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 20,
            prompt_tokens_details: { cached_tokens: 30, cache_write_tokens: 5 },
            completion_tokens_details: { reasoning_tokens: 4 },
            cost: 0.000123,
          },
        });
      }

      if (String(url) === "https://relay.example/v1/chat") {
        if (body?.model === "gemini-http500") {
          return jsonResponse({error: "gateway error"}, 500);
        }
        if (body?.model === "gemini-no-candidates") {
          return jsonResponse({responseId: "gemini-empty-1", usageMetadata: {promptTokenCount: 100, totalTokenCount: 100}});
        }
        if (body?.model === "gemini-thought-only") {
          return jsonResponse({
            responseId: "gemini-thinking-1",
            candidates: [{content: {parts: [{thought: true, text: "private reasoning"}]}, finishReason: "MAX_TOKENS"}],
            usageMetadata: {promptTokenCount: 115, totalTokenCount: 125, thoughtsTokenCount: 10}
          });
        }
        if (body?.model === "gemini-blocked") {
          return jsonResponse({responseId: "gemini-block-1", promptFeedback: {
            blockReason: "SAFETY",
            safetyRatings: [{category: "HARM_CATEGORY_HATE_SPEECH", probability: "HIGH", blocked: true, details: "private provider detail"}],
          }});
        }
        if (body?.model === "gemini-mixed") {
          return jsonResponse({
            candidates: [{content: {parts: [{thought: true, text: "private reasoning"}, {text: "Visible output"}]}, finishReason: "STOP"}],
            usageMetadata: {promptTokenCount: 115, totalTokenCount: 120}
          });
        }
        if (
          body?.provider === "openrouter" &&
          body?.model === "anthropic/claude-sonnet-4.5"
        ) {
          const firstContent = body?.messages?.[0]?.content;
          if (Array.isArray(firstContent)) {
            return jsonResponse({ error: "invalid_messages" }, 400);
          }
          return jsonResponse({
            choices: [{ message: { content: "Relay Claude OK" } }],
            usage: {
              prompt_tokens: 90,
              completion_tokens: 18,
              prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
              completion_tokens_details: { reasoning_tokens: 0 },
              cost: 0.000321,
            },
          });
        }
        if (body?.provider === "openrouter") {
          return jsonResponse({ error: "request_too_large" }, 413);
        }
        return jsonResponse({
          candidates: [{ content: { parts: [{ text: "Gemini OK" }] }, finishReason: "STOP" }],
          usageMetadata: {
            promptTokenCount: 120,
            cachedContentTokenCount: 40,
            candidatesTokenCount: 25,
            thoughtsTokenCount: 5,
            totalTokenCount: 150,
          },
        });
      }

      if (String(url) === "https://api.anthropic.com/v1/messages") {
        return jsonResponse({
          content: [{ type: "text", text: "Claude OK" }],
          usage: {
            input_tokens: 80,
            cache_creation_input_tokens: 10,
            cache_read_input_tokens: 20,
            output_tokens: 30,
          },
          stop_reason: "end_turn",
        });
      }

      throw new Error("Unexpected provider request: " + url);
    };

    const messages = [
      { role: "system", content: "system" },
      { role: "user", content: "hello" },
    ];

    const openRouter = await providerCall(
      {
        OPENROUTER_API_KEY: "or-secret",
        MODELS_JSON: JSON.stringify([{
          provider: "openrouter",
          model: "openai/test-model",
          input_microusd_per_million: 100000,
          output_microusd_per_million: 200000,
        }]),
      },
      "openrouter",
      "openai/test-model",
      messages,
      512,
      null,
      "story:session-1"
    );

    assert.equal(openRouter.ok, true);
    assert.equal(openRouter.text, "OpenRouter OK");
    assert.equal(openRouter.input, 100);
    assert.equal(openRouter.output, 20);
    assert.equal(openRouter.cached, 30);
    assert.equal(openRouter.cacheWrite, 5);
    assert.equal(openRouter.reasoning, 4);
    assert.equal(openRouter.providerCost, 0.000123);

    // HTTP 200 can still represent content filtering with no delivered text.
    const filtered = await providerCall({
      OPENROUTER_API_KEY: "or-secret",
      MODELS_JSON: JSON.stringify([{ provider: "openrouter", model: "openai/content-filter",
        input_microusd_per_million: 100000, output_microusd_per_million: 200000 }])
    }, "openrouter", "openai/content-filter", messages, 512);
    assert.equal(filtered.ok, false);
    assert.equal(filtered.finishReason, "CONTENT_FILTER");
    assert.equal(filtered.blockedStage, "output");
    const filteredBody = await providerFailureResponse(filtered, "request-or-filtered").json();
    assert.equal(filteredBody.finish_reason, "CONTENT_FILTER");
    assert.equal(filteredBody.blocked_stage, "output");
    assert.equal(filteredBody.failure_type, "policy_block");
    const envelope = await providerCall({
      OPENROUTER_API_KEY: "or-secret",
      MODELS_JSON: JSON.stringify([{ provider: "openrouter", model: "openai/error-envelope",
        input_microusd_per_million: 100000, output_microusd_per_million: 200000 }])
    }, "openrouter", "openai/error-envelope", messages, 512);
    const envelopeBody = await providerFailureResponse(envelope, "request-or-error").json();
    assert.equal(envelopeBody.failure_type, "policy_block");
    assert.doesNotMatch(JSON.stringify(envelopeBody), /private provider detail/);


    const recoveredUsage = await providerCall(
      {
        OPENROUTER_API_KEY: "or-secret",
        MODELS_JSON: JSON.stringify([{
          provider: "openrouter",
          model: "openai/usage-recovery",
          input_microusd_per_million: 100000,
          output_microusd_per_million: 200000,
        }]),
      },
      "openrouter",
      "openai/usage-recovery",
      messages,
      512
    );

    assert.equal(recoveredUsage.ok, true);
    assert.equal(recoveredUsage.text, "Recovered usage");
    assert.equal(recoveredUsage.input, 77);
    assert.equal(recoveredUsage.output, 11);
    assert.equal(recoveredUsage.cached, 7);
    assert.equal(recoveredUsage.reasoning, 3);
    assert.equal(recoveredUsage.providerCost, 0.000456);

    const recoveryRequest = requests.find(
      item => item.url.includes("/api/v1/generation?id=gen-recovery123")
    );
    assert.ok(recoveryRequest);
    assert.equal(recoveryRequest.init.method, "GET");
    assert.equal(recoveryRequest.init.headers.authorization, "Bearer or-secret");

    const orRequest = requests.find(
      item => item.url === "https://openrouter.ai/api/v1/chat/completions" &&
        item.body?.model === "openai/test-model"
    );
    assert.ok(orRequest);
    assert.equal(orRequest.init.headers.authorization, "Bearer or-secret");
    assert.equal(orRequest.body.model, "openai/test-model");
    assert.equal(orRequest.body.session_id, "story:session-1");
    assert.equal(orRequest.body.messages[0].content, "system");
    assert.equal(orRequest.body.max_tokens, 512);
    assert.equal(orRequest.body.stream, false);
    assert.deepEqual(orRequest.body.usage, { include: true });
    assert.equal(orRequest.body.provider.max_price.prompt, 0.1);
    assert.equal(orRequest.body.provider.max_price.completion, 0.2);

    const claudeDirect = await providerCall(
      {
        OPENROUTER_API_KEY: "or-secret",
        MODELS_JSON: JSON.stringify([{
          provider: "openrouter",
          model: "anthropic/claude-sonnet-4.5",
          input_microusd_per_million: 3000000,
          output_microusd_per_million: 15000000,
        }]),
      },
      "openrouter",
      "anthropic/claude-sonnet-4.5",
      messages,
      512,
      null,
      "story:claude-cache"
    );

    assert.equal(claudeDirect.ok, true);

    const claudeRequest = requests.find(
      item => item.url === "https://openrouter.ai/api/v1/chat/completions" &&
        item.body?.model === "anthropic/claude-sonnet-4.5"
    );
    assert.ok(claudeRequest);
    assert.equal(claudeRequest.body.session_id, "story:claude-cache");
    assert.deepEqual(
      claudeRequest.body.messages[0].content,
      [{
        type: "text",
        text: "system",
        cache_control: { type: "ephemeral", ttl: "1h" },
      }]
    );
    assert.equal(claudeRequest.body.messages[1].content, "hello");

    const relayCompatibility = await providerCall(
      {
        AWS_RELAY_URL: "https://relay.example",
        BAO_INTERNAL_TOKEN: "relay-secret",
        AWS_OPENROUTER_PLAYERS: "P1",
      },
      "openrouter",
      "anthropic/claude-sonnet-4.5",
      messages,
      512,
      { id: "P1" },
      "story:relay-cache-fallback"
    );

    assert.equal(relayCompatibility.ok, true);
    assert.equal(relayCompatibility.text, "Relay Claude OK");

    const relayCompatibilityRequests = requests.filter(
      item =>
        item.url === "https://relay.example/v1/chat" &&
        item.body?.provider === "openrouter" &&
        item.body?.model === "anthropic/claude-sonnet-4.5"
    );

    assert.equal(relayCompatibilityRequests.length, 2);
    assert.deepEqual(
      relayCompatibilityRequests[0].body.messages[0].content,
      [{
        type: "text",
        text: "system",
        cache_control: { type: "ephemeral", ttl: "1h" },
      }]
    );
    assert.equal(
      relayCompatibilityRequests[1].body.messages[0].content,
      "system"
    );

    const directTooLarge = await providerCall(
      {
        OPENROUTER_API_KEY: "or-secret",
      },
      "openrouter",
      "openai/too-large",
      messages,
      512
    );

    assert.equal(directTooLarge.ok, false);
    assert.equal(directTooLarge.category, "provider_request_too_large");
    assert.equal(directTooLarge.upstreamStatus, 413);
    assert.equal(directTooLarge.route, "direct_openrouter");
    assert.ok(directTooLarge.requestBytes > 0);

    const directFailure = providerFailureResponse(
      directTooLarge,
      "req-direct-413"
    );
    const directFailureBody = await directFailure.json();
    assert.equal(directFailure.status, 502);
    assert.equal(directFailureBody.error, "provider_request_too_large");
    assert.equal(directFailureBody.route, "direct_openrouter");
    assert.equal(directFailureBody.upstream_http_status, 413);
    assert.equal(directFailureBody.request_bytes, directTooLarge.requestBytes);
    assert.equal(directFailureBody.request_id, "req-direct-413");

    const directRateLimited = await providerCall(
      {
        OPENROUTER_API_KEY: "or-secret",
      },
      "openrouter",
      "openai/rate-limited",
      messages,
      512
    );

    assert.equal(directRateLimited.ok, false);
    assert.equal(directRateLimited.category, "provider_http_error");
    assert.equal(directRateLimited.upstreamStatus, 429);
    assert.equal(directRateLimited.rateLimitScope, "rate");
    assert.equal(directRateLimited.retryAfterSeconds, 7);

    assert.equal(
      providerFailureCode(directRateLimited),
      "provider_rate_limited"
    );
    assert.equal(
      providerFailureCode({ category: "google_bad_request_quota", upstreamStatus: 400 }),
      "google_bad_request_quota"
    );

    const directRateFailure = providerFailureResponse(
      directRateLimited,
      "req-direct-429"
    );
    const directRateFailureBody = await directRateFailure.json();
    assert.equal(directRateFailure.status, 502);
    assert.equal(directRateFailureBody.error, "provider_rate_limited");
    assert.equal(directRateFailureBody.route, "direct_openrouter");
    assert.equal(directRateFailureBody.rate_limit_scope, "rate");
    assert.equal(directRateFailureBody.retry_after_seconds, 7);
    assert.equal(directRateFailureBody.request_id, "req-direct-429");

    const relayTooLarge = await providerCall(
      {
        AWS_RELAY_URL: "https://relay.example",
        BAO_INTERNAL_TOKEN: "relay-secret",
        AWS_OPENROUTER_PLAYERS: "P1",
      },
      "openrouter",
      "anthropic/claude-sonnet-4.6",
      messages,
      512,
      { id: "P1" },
      "story:session-413"
    );

    assert.equal(relayTooLarge.ok, false);
    assert.equal(relayTooLarge.category, "relay_request_too_large");
    assert.equal(relayTooLarge.upstreamStatus, 413);
    assert.equal(relayTooLarge.route, "aws_relay");
    assert.ok(relayTooLarge.requestBytes > 0);

    const relayClaudeRequest = requests.find(
      item => item.url === "https://relay.example/v1/chat" &&
        item.body?.provider === "openrouter" &&
        item.body?.model === "anthropic/claude-sonnet-4.6"
    );
    assert.ok(relayClaudeRequest);
    assert.equal(relayClaudeRequest.body.session_id, "story:session-413");
    assert.deepEqual(
      relayClaudeRequest.body.messages[0].content,
      [{
        type: "text",
        text: "system",
        cache_control: { type: "ephemeral", ttl: "1h" },
      }]
    );
    assert.equal(relayClaudeRequest.body.messages[1].content, "hello");

    const relayFailure = providerFailureResponse(
      relayTooLarge,
      "req-relay-413"
    );
    const relayFailureBody = await relayFailure.json();
    assert.equal(relayFailure.status, 502);
    assert.equal(relayFailureBody.error, "relay_request_too_large");
    assert.equal(relayFailureBody.route, "aws_relay");
    assert.equal(relayFailureBody.upstream_http_status, 413);
    assert.equal(relayFailureBody.request_bytes, relayTooLarge.requestBytes);
    assert.equal(relayFailureBody.request_id, "req-relay-413");

    const gemini = await providerCall(
      {
        AWS_RELAY_URL: "https://relay.example",
        BAO_INTERNAL_TOKEN: "relay-secret",
        MODELS_JSON: JSON.stringify([{
          provider: "gemini",
          model: "gemini-test",
          input_microusd_per_million: 100000,
          output_microusd_per_million: 200000,
        }]),
      },
      "gemini",
      "gemini-test",
      messages,
      256
    );

    assert.equal(gemini.ok, true);
    assert.equal(gemini.text, "Gemini OK");
    assert.equal(gemini.input, 120);
    assert.equal(gemini.cached, 40);
    assert.equal(gemini.reasoning, 5);
    assert.equal(gemini.output, 30);
    assert.equal(gemini.finishReason, "STOP");

    const geminiRequest = requests.find(
      item =>
        item.url === "https://relay.example/v1/chat" &&
        item.body?.model === "gemini-test"
    );
    assert.ok(geminiRequest);
    assert.equal(geminiRequest.init.headers.authorization, "Bearer relay-secret");
    assert.equal(geminiRequest.body.model, "gemini-test");
    assert.equal(geminiRequest.body.payload.generationConfig.maxOutputTokens, 256);
    assert.equal(geminiRequest.body.payload.systemInstruction.parts[0].text, "system");
    assert.equal(geminiRequest.body.payload.contents[0].role, "user");

    for (const [model, kind, expected] of [
      ["gemini-3.1-pro-preview", "status", "low"],
      ["gemini-3.1-pro-preview", "summary", "low"],
      ["gemini-3.1-pro-preview", "chat", undefined],
      ["gemini-2.5-pro", "status", undefined],
      ["gemini-2.5-pro", "summary", undefined]
    ]) {
      await providerCall({ AWS_RELAY_URL: "https://relay.example", BAO_INTERNAL_TOKEN: "relay-secret" },
        "gemini", model, messages, 2400, null, "", kind);
      const payload = requests.at(-1).body.payload;
      assert.equal(payload.generationConfig.thinkingConfig?.thinkingLevel, expected);
    }

    await providerCall({ AWS_RELAY_URL: "https://relay.example", BAO_INTERNAL_TOKEN: "relay-secret" },
      "gemini", "gemini-3.1-pro-preview", messages, 8192, null, "", "summary");
    assert.equal(requests.at(-1).body.payload.generationConfig.maxOutputTokens, 8192,
      "summary allowance must reach the Gemini provider payload unchanged");

    await providerCall({ AWS_RELAY_URL:'https://relay.example', BAO_INTERNAL_TOKEN:'relay-secret' },
      'gemini','gemini-3.1-pro-preview',messages,16384,null,'','summary');
    assert.equal(requests.at(-1).body.payload.generationConfig.maxOutputTokens,16384,'16K summary budget reaches the AWS relay unchanged');
    assert.equal(requests.at(-1).body.payload.generationConfig.thinkingConfig.thinkingLevel,'low');

    // The 2026-10-31 production incident mixes ~65s HTTP 500 and
    // ~1s Gemini empty responses: preserve their separate diagnostic causes.
    const geminiEnv = { AWS_RELAY_URL: "https://relay.example", BAO_INTERNAL_TOKEN: "relay-secret" };
    const relayHttp500 = await providerCall(geminiEnv, "gemini", "gemini-http500", messages, 8192);
    assert.equal(relayHttp500.category, "provider_http_error");
    assert.equal(relayHttp500.upstreamStatus, 500);
    assert.equal(relayHttp500.transportTimeoutMs, 170000);
    assert.ok(relayHttp500.requestBytes > 0);
    const http500Body = await providerFailureResponse(relayHttp500, "request-500").json();
    assert.equal(http500Body.upstream_http_status, 500);
    assert.equal(http500Body.timeout_ms, 170000);
    assert.equal(http500Body.request_bytes, relayHttp500.requestBytes);
    assert.ok(Number.isInteger(http500Body.elapsed_ms));
    assert.equal(http500Body.error, "provider_http_error");
    assert.equal(http500Body.failure_type, "api_error");

    const noCandidates = await providerCall(geminiEnv, "gemini", "gemini-no-candidates", messages, 8192);
    assert.equal(noCandidates.ok, false);
    assert.equal(noCandidates.responseShape, "no_candidates");
    assert.equal(noCandidates.candidateCount, 0);
    assert.equal(noCandidates.input, 100);
    assert.equal(noCandidates.output, 0);
    assert.equal(noCandidates.generationId, "gemini-empty-1");
    const noCandidatesBody = await providerFailureResponse(noCandidates, "request-empty").json();
    assert.equal(noCandidatesBody.response_shape, "no_candidates");
    assert.equal(noCandidatesBody.failure_type, "empty_response");
    assert.equal(noCandidatesBody.candidate_count, 0);
    assert.equal(noCandidatesBody.observed_input_tokens, 100);
    assert.equal(noCandidatesBody.observed_output_tokens, 0);

    const thoughtOnly = await providerCall(geminiEnv, "gemini", "gemini-thought-only", messages, 8192, null, "", "summary");
    assert.equal(thoughtOnly.ok, false);
    assert.equal(thoughtOnly.responseShape, "thought_only");
    assert.equal(thoughtOnly.finishReason, "MAX_TOKENS");
    assert.equal(thoughtOnly.output, 10);
    assert.equal(thoughtOnly.text, "");
    const thoughtOnlyBody = await providerFailureResponse(thoughtOnly, "request-thought").json();
    assert.equal(thoughtOnlyBody.finish_reason, "MAX_TOKENS");
    assert.equal(thoughtOnlyBody.failure_type, "output_truncated");
    assert.equal(thoughtOnlyBody.response_shape, "thought_only");
    assert.equal(JSON.stringify(thoughtOnlyBody).includes("private reasoning"), false);

    const blocked = await providerCall(geminiEnv, "gemini", "gemini-blocked", messages, 8192);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.promptBlockReason, "SAFETY");
    assert.equal(blocked.blockedStage, "input");
    const blockedBody = await providerFailureResponse(blocked, "request-block").json();
    assert.equal(blockedBody.prompt_block_reason, "SAFETY");
    assert.equal(blockedBody.blocked_stage, "input");
    assert.equal(blockedBody.candidate_finish_reason, undefined);
    assert.equal(blockedBody.failure_type, "policy_block");
    assert.deepEqual(blockedBody.safety_ratings, { prompt: [
      {category: "HARM_CATEGORY_HATE_SPEECH", probability: "HIGH", blocked: true},
    ], candidate: [] });
    assert.doesNotMatch(JSON.stringify(blockedBody), /private provider detail/);

    const mixed = await providerCall(geminiEnv, "gemini", "gemini-mixed", messages, 8192);
    assert.equal(mixed.ok, true);
    assert.equal(mixed.text, "Visible output", "reasoning parts must never become visible story text");

    const anthropic = await providerCall(
      {
        ANTHROPIC_API_KEY: "anthropic-secret",
        MODELS_JSON: JSON.stringify([{
          provider: "anthropic",
          model: "claude-test",
          input_microusd_per_million: 100000,
          output_microusd_per_million: 200000,
        }]),
      },
      "anthropic",
      "claude-test",
      messages,
      300
    );

    assert.equal(anthropic.ok, true);
    assert.equal(anthropic.text, "Claude OK");
    assert.equal(anthropic.input, 110);
    assert.equal(anthropic.freshInput, 80);
    assert.equal(anthropic.cached, 20);
    assert.equal(anthropic.cacheWrite, 10);
    assert.equal(anthropic.output, 30);
    assert.equal(anthropic.finishReason, "end_turn");

    const anthropicRequest = requests.find(item => item.url.includes("api.anthropic.com"));
    assert.ok(anthropicRequest);
    assert.equal(anthropicRequest.init.headers["x-api-key"], "anthropic-secret");
    assert.equal(anthropicRequest.body.model, "claude-test");
    assert.equal(anthropicRequest.body.max_tokens, 300);
    assert.equal(anthropicRequest.body.system[0].text, "system");

    // Native Vision uses exactly the selected RP model and one generation.
    const image="data:image/jpeg;base64,"+Buffer.from([
      255,216,255,192,0,11,8,0,64,0,64,1,1,17,0,255,218,0,8,1,1,0,0,63,0,0,255,217,
    ]).toString("base64");
    const visionMessages=[messages[0],{role:"user",content:[
      {type:"text",text:"Look"},{type:"image_url",image_url:{url:image}}
    ]}];
    const vplan={ok:true,estimatedInputTokens:4000,effectiveMaxOutput:512};
    const vconfig={provider:"gemini",model:"gemini-3-flash-preview",vision_shared_input_rate_verified:true,
      input_microusd_per_million:500000,output_microusd_per_million:3000000};
    const before=requests.length;
    const denied=await providerCall(geminiEnv,"gemini",vconfig.model,visionMessages,512,null,"","vision",undefined,vconfig);
    assert.equal(denied.category,"media_route_unverified");
    assert.equal(requests.length,before);
    const vgemini=await providerCall(geminiEnv,"gemini",vconfig.model,visionMessages,512,null,"","vision",undefined,vconfig,vplan);
    assert.equal(vgemini.ok,true);
    assert.equal(requests.length,before+1);
    assert.equal(requests.at(-1).body.model,vconfig.model);
    assert.deepEqual(requests.at(-1).body.payload.contents[0].parts,[
      {text:"Look"},{inlineData:{mimeType:"image/jpeg",data:image.split(",")[1]}}
    ]);
    assert.equal(requests.at(-1).init.redirect,"error");
    assert.equal(requests.at(-1).init.headers["X-YoruBay-Media"],"vision");
    assert.deepEqual(vgemini.mediaUsage,{input:120,freshInput:80,cached:40,cacheWrite:0,output:30,reasoning:5});
    const emptyConfig={...vconfig,model:"gemini-no-candidates"};
    const vempty=await providerCall(geminiEnv,"gemini",emptyConfig.model,visionMessages,512,null,"","vision",undefined,emptyConfig,vplan);
    assert.equal(vempty.ok,false);
    assert.equal(vempty.mediaUsage.input,100);
    assert.equal(vempty.mediaUsage.output,0);
    const blockedConfig={...vconfig,model:"gemini-blocked"};
    const vblocked=await providerCall(geminiEnv,"gemini",blockedConfig.model,visionMessages,512,null,"","vision",undefined,blockedConfig,vplan);
    assert.equal(vblocked.mediaUsage,null,"missing usage is not zero");
    const orConfig={provider:"openrouter",model:"openai/test-model",vision_shared_input_rate_verified:true,
      vision_openrouter_price_guard_verified:true,input_microusd_per_million:100000,output_microusd_per_million:200000,
      long_context_threshold_tokens:1000,long_context_input_microusd_per_million:300000,long_context_output_microusd_per_million:400000};
    const vrouter=await providerCall({OPENROUTER_API_KEY:"or-secret"},"openrouter",orConfig.model,visionMessages,512,null,"","vision",undefined,orConfig,vplan);
    assert.equal(vrouter.ok,true);
    assert.equal(vrouter.mediaUsage.providerCostMicrousd,123);
    assert.deepEqual(requests.at(-1).body.messages,visionMessages);
    assert.equal(requests.at(-1).init.headers["X-YoruBay-Media"],undefined,"no private relay marker sent to OpenRouter");
    assert.deepEqual(requests.at(-1).body.provider,{max_price:{prompt:0.3,completion:0.4},allow_fallbacks:false});
    const orBlocked={...orConfig,model:"openai/content-filter"};
    const vb=await providerCall({OPENROUTER_API_KEY:"or-secret"},"openrouter",orBlocked.model,visionMessages,512,null,"","vision",undefined,orBlocked,vplan);
    assert.equal(vb.ok,false);
    assert.equal(vb.mediaUsage.providerCostMicrousd,0);
    const relayClaude={...orConfig,model:"anthropic/claude-sonnet-4.5"};
    const countBefore=requests.length;
    const vclaude=await providerCall({...geminiEnv,AWS_OPENROUTER_PLAYERS:"p"},"openrouter",relayClaude.model,visionMessages,512,{id:"p"},"","vision",undefined,relayClaude,vplan);
    assert.equal(vclaude.ok,false);
    assert.equal(requests.length,countBefore+1,"no automatic retry on the paid Vision path");
    assert.equal(vclaude.mediaUsage,null);
    assert.equal(requests.at(-1).body.messages.at(-1).content[1].image_url.url,image);
    assert.equal(requests.at(-1).init.headers["X-YoruBay-Media"],"vision");


    const {streamChat} = await import(pathToFileURL(path.join(path.dirname(modulePath),"chat-stream.js")).href);
    const toEvents = records => records.map(record =>
      "data: " + (record === "[DONE]" ? record : JSON.stringify(record)) + "\r\n\r\n").join("");
    const fixtures = [
      {provider:"openrouter",model:orConfig.model,env:{OPENROUTER_API_KEY:"test"},
        records:[
          {choices:[{delta:{content:"第一段",reasoning:"隱藏"}}]},
          {choices:[{delta:{content:"第二段"},finish_reason:"stop"}]},
          {choices:[],usage:{prompt_tokens:10,completion_tokens:5,cost:0.000321}},
          "[DONE]",
        ]},
      {provider:"gemini",model:"gemini-3-flash-preview",env:geminiEnv,
        records:[
          {candidates:[{content:{parts:[{text:"隱藏",thought:true},{text:"第一段"}]}}]},
          {candidates:[{content:{parts:[{text:"第二段"}]},finishReason:"STOP"}],
            usageMetadata:{promptTokenCount:10,candidatesTokenCount:5,totalTokenCount:15}},
        ]},
      {provider:"anthropic",model:"claude-test",env:{ANTHROPIC_API_KEY:"test"},
        records:[
          {type:"message_start",message:{usage:{input_tokens:10,output_tokens:0}}},
          {type:"content_block_delta",delta:{type:"thinking_delta",thinking:"隱藏"}},
          {type:"content_block_delta",delta:{type:"text_delta",text:"第一段"}},
          {type:"content_block_delta",delta:{type:"text_delta",text:"第二段"}},
          {type:"message_delta",delta:{stop_reason:"end_turn"},usage:{output_tokens:5}},
          {type:"message_stop"},
        ]},
    ];
    for (const {provider,model,env,records} of fixtures) {
      globalThis.fetch = async (_url, init) => {
        assert.equal(JSON.parse(init.body).stream,true);
        return new Response(toEvents(records),{headers:{"content-type":"text/event-stream"}});
      };
      const deltas=[];
      const streamed=await providerCall(env,provider,model,messages,100,null,"","chat",
        undefined,undefined,undefined,delta=>deltas.push(delta));
      assert.deepEqual(deltas,["第一段","第二段"]);
      assert.equal(streamed.text,"第一段第二段");
      assert.equal(streamed.input,10);
      assert.equal(streamed.output,5);
      assert.equal(streamed.ok,true);
    }
    const openrouter = fixtures[0];
    globalThis.fetch = async () => new Response(toEvents(openrouter.records.slice(0,-1)),
      {headers:{"content-type":"text/event-stream"}});
    const interrupted=await providerCall(openrouter.env,openrouter.provider,openrouter.model,messages,
      100,null,"","chat",undefined,undefined,undefined,()=>{});
    assert.equal(interrupted.ok,false);
    assert.equal(interrupted.text,"");
    assert.equal(interrupted.billingUsage.providerCostMicrousd,321);
    assert.equal(interrupted.attemptCount,1);

    let continueAfterCancel;
    let waitUntil;
    const disconnected=streamChat(async emit=>{
      emit("第一段");
      await new Promise(resolve=>{continueAfterCancel=resolve;});
      emit("第二段");
      return jsonResponse({content:"第一段第二段",usage:{charged_microusd:321}});
    },{waitUntil(pending){waitUntil=pending;}});
    const browser=disconnected.body.getReader();
    const preview=new TextDecoder().decode((await browser.read()).value);
    assert.match(preview,/event: delta\ndata: "第一段"/);
    await browser.cancel();
    continueAfterCancel();
    await waitUntil;

    const failure = providerFailureResponse(
      { category: "provider_http_error", upstreamStatus: 429 },
      "req-test"
    );
    assert.equal(failure.status, 502);
    const failureBody = await failure.json();
    assert.equal(failureBody.error, "provider_rate_limited");
    assert.equal(failureBody.request_id, "req-test");
    assert.equal(failureBody.upstream_http_status, 429);

    const payload = anthropicPayload(messages, "claude-test", 123);
    assert.equal(payload.model, "claude-test");
    assert.equal(payload.max_tokens, 123);
    assert.equal(payload.system[0].text, "system");
    assert.equal(payload.messages[0].role, "user");
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log("worker provider transport core test passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

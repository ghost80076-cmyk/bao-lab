const assert = require("node:assert/strict");
const { loadWorkerTestSource } = require("./helpers/worker-test-source.cjs");
const fs = require("node:fs");
const path = require("node:path");

const source = loadWorkerTestSource();
const workerEntrySource = fs.readFileSync(
  path.join(__dirname, "../workers/bao-lab-credits-api/worker.js"),
  "utf8"
);
const moduleSource = fs.readFileSync(
  path.join(
    __dirname,
    "../workers/bao-lab-credits-api/modules/model-pricing.js"
  ),
  "utf8"
);

assert.match(
  workerEntrySource,
  /from "\.\/modules\/model-pricing\.js";/,
  "the Worker entry must import the extracted model pricing module"
);
assert.doesNotMatch(
  workerEntrySource,
  /const WorkerModelPricing =/,
  "model pricing implementation must not remain duplicated in worker.js"
);
assert.match(
  moduleSource,
  /const WorkerModelPricing = \(\(\) => \{/,
  "model allowlist and pricing helpers must stay grouped behind WorkerModelPricing"
);
for (const helper of [
  "modelConfigs",
  "modelConfig",
  "modelAllowed",
  "pricingRate",
  "longContextActive",
  "resolvedPricingRates",
  "openRouterPriceGuard",
  "costBucketsMicrousd",
  "usageForStorage",
  "computedUsageCostMicrousd",
  "actualUsageCostMicrousd",
  "estimatedPromptTokens",
  "reservePlan",
]) {
  assert.match(source, new RegExp("\\b" + helper + "\\b"), "WorkerModelPricing boundary is missing " + helper);
}

const instrumented =
  source.replace(
    /export\s+default\s+\{/,
    "const __workerDefault = {"
  ) +
  "\nreturn { modelConfigs, modelConfig, modelAllowed };";

const {
  modelConfigs,
  modelConfig,
  modelAllowed,
} = new Function(instrumented)();

const base = [
  {
    provider: "gemini",
    model: "gemini-3-flash-preview",
  },
];

const extra = [
  {
    provider: "openrouter",
    model: "anthropic/claude-haiku-4.5",
  },
  {
    provider: "openrouter",
    model: "openai/gpt-5.6-luna",
  },
];

const env = {
  MODELS_JSON: JSON.stringify(base),
  MODELS_JSON_EXTRA: JSON.stringify(extra),
};

assert.equal(modelConfigs(env).length, 3);
assert.equal(
  modelAllowed(env, "gemini", "gemini-3-flash-preview"),
  true
);
assert.equal(
  modelAllowed(env, "openrouter", "anthropic/claude-haiku-4.5"),
  true
);
assert.equal(
  modelConfig(env, "openrouter", "openai/gpt-5.6-luna")?.model,
  "openai/gpt-5.6-luna"
);

// A malformed extra shard must not erase a valid base allowlist.
assert.equal(
  modelConfigs({
    MODELS_JSON: JSON.stringify(base),
    MODELS_JSON_EXTRA: "{bad-json",
  }).length,
  1
);

// Boundary checks use an injected clock, never the CI runner's current date.
const registry = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/presets/models.json"), "utf8"));
const flash = registry.models.find(m => m.id === "gemini-3.8-flash");
const flashEntries = flash.routes.map(route => ({
  provider: route.provider, model: route.model,
  input_microusd_per_million: Math.round(route.worker.pricing.input * 1e6),
  output_microusd_per_million: Math.round(route.worker.pricing.output * 1e6),
  cache_read_microusd_per_million: Math.round(route.worker.pricing.cache * 1e6),
  ...(route.worker.openrouter_max_price ? {
    openrouter_max_prompt_microusd_per_million: Math.round(route.worker.openrouter_max_price.prompt * 1e6),
    openrouter_max_completion_microusd_per_million: Math.round(route.worker.openrouter_max_price.completion * 1e6),
  } : {}),
}));
const flashEnv = { MODELS_JSON_EXTRA: JSON.stringify(flashEntries) };
const boundary = Date.parse("2027-01-01T00:00:00Z");
for (const route of flash.routes) {
  const before = modelConfig(flashEnv, route.provider, route.model, boundary - 1);
  const after = modelConfig(flashEnv, route.provider, route.model, boundary);
  assert.deepEqual([before.input_microusd_per_million, before.output_microusd_per_million, before.cache_read_microusd_per_million], [750000,3750000,75000]);
  assert.deepEqual([after.input_microusd_per_million, after.output_microusd_per_million, after.cache_read_microusd_per_million], [route.pricing.next.input, route.pricing.next.output, route.pricing.next.cache].map(n=>Math.round(n*1e6)));
  if (route.provider === "openrouter") {
    assert.equal(before.openrouter_max_prompt_microusd_per_million, 750000);
    assert.equal(after.openrouter_max_prompt_microusd_per_million, 1500000);
    assert.equal(after.openrouter_max_completion_microusd_per_million, 7500000);
  }
  assert.equal(before.input_microusd_per_million, 750000, "in-flight snapshot stays unchanged");
}
assert.equal(modelConfig(flashEnv, "gemini", "not-allowlisted", boundary), null);
const reviewed = {...flashEntries[0], input_microusd_per_million: 2000000};
assert.deepEqual(modelConfig({MODELS_JSON: JSON.stringify([reviewed])}, reviewed.provider, reviewed.model, boundary), reviewed);
console.log("worker model config shard core test passed");

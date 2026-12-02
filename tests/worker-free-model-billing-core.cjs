const assert = require("node:assert/strict");
const { loadWorkerTestSource } = require("./helpers/worker-test-source.cjs");
const fs = require("node:fs");
const path = require("node:path");

const source = loadWorkerTestSource();

const instrumented =
  source.replace(
    /export\s+default\s+\{/,
    "const __workerDefault = {"
  ) +
  "\nreturn { reservePlan, actualUsageCostMicrousd, computedUsageCostMicrousd, imageUsageCostMicrousd, actualImageCostMicrousd, reserveImagePlan, reserveVisionPlan };";

const {
  reservePlan,
  actualUsageCostMicrousd,
  computedUsageCostMicrousd,
  imageUsageCostMicrousd,
  actualImageCostMicrousd,
  reserveImagePlan,
  reserveVisionPlan,
} = new Function(instrumented)();

const messages = [
  {
    role: "user",
    content: "free model billing test",
  },
];

const freeConfig = {
  input_microusd_per_million: 0,
  output_microusd_per_million: 0,
  cache_read_microusd_per_million: 0,
  cache_write_microusd_per_million: 0,
};

const freePlan = reservePlan(
  freeConfig,
  messages,
  2048,
  0
);

assert.equal(freePlan.ok, true);
assert.equal(freePlan.inputReserveMicrousd, 0);
assert.equal(freePlan.outputReserveMicrousd, 0);
assert.equal(freePlan.reserveMicrousd, 0);
assert.equal(freePlan.effectiveMaxOutput, 2048);

const storedFreeUsage = {
  freshInput: 5000,
  cached: 0,
  cacheWrite: 0,
  output: 1000,
  providerCostMicrousd: 0,
};

assert.equal(
  actualUsageCostMicrousd(
    freeConfig,
    storedFreeUsage
  ),
  0,
  "explicit upstream usage.cost=0 must remain zero"
);

assert.equal(
  computedUsageCostMicrousd(
    freeConfig,
    {
      ...storedFreeUsage,
      providerCostMicrousd: null,
    }
  ),
  0,
  "zero configured rates must also compute to zero"
);

const inputOnlyConfig = {
  input_microusd_per_million: 1_000_000,
  output_microusd_per_million: 0,
  cache_read_microusd_per_million: 1_000_000,
  cache_write_microusd_per_million: 1_000_000,
};

const inputOnlyPlan = reservePlan(
  inputOnlyConfig,
  messages,
  1024,
  10_000_000
);

assert.equal(inputOnlyPlan.ok, true);
assert.equal(inputOnlyPlan.outputReserveMicrousd, 0);
assert.equal(inputOnlyPlan.effectiveMaxOutput, 1024);
assert.ok(inputOnlyPlan.inputReserveMicrousd > 0);

const paidConfig = {
  input_microusd_per_million: 2_000_000,
  output_microusd_per_million: 12_000_000,
};

const paidNoBalance = reservePlan(
  paidConfig,
  messages,
  1024,
  0
);

assert.equal(paidNoBalance.ok, false);

// Zero-cost reservation and settlement are exercised against SQLite in
// worker-wallet-reservations-core.cjs; success does not depend on a no-op debit.

// Synthetic cost fixtures from the commercial roadmap. Not live price config.
const flare = {
  text_input_microusd_per_million: 5_000_000,
  image_input_microusd_per_million: 8_000_000,
  text_output_microusd_per_million: 0,
  image_output_microusd_per_million: 30_000_000,
};
const usage = { textInput: 1000, imageInput: 0, textOutput: 0, imageOutput: 1000 };
assert.equal(imageUsageCostMicrousd(flare, usage), 35_000);
assert.equal(imageUsageCostMicrousd(flare, {...usage, imageInput: 1000}), 43_000);
const lite = {
  text_input_microusd_per_million: 250_000,
  image_input_microusd_per_million: 250_000,
  text_output_microusd_per_million: 1_500_000,
  image_output_microusd_per_million: 30_000_000,
};
const geminiUsage = {textInput: 1000, imageInput: 0, textOutput: 200, imageOutput: 1120};
assert.equal(imageUsageCostMicrousd(lite, geminiUsage), 34_150);
const flash = Object.fromEntries(Object.entries(lite).map(([k,v])=>[k,v*2]));
assert.equal(imageUsageCostMicrousd(flash, geminiUsage), 68_300);
assert.equal(imageUsageCostMicrousd(lite, {textInput:1,imageInput:1,textOutput:0,imageOutput:0}), 1, "round combined cost only once");
assert.equal(actualImageCostMicrousd(flare, {providerCostMicrousd:0}), 0);
assert.equal(actualImageCostMicrousd(flare, {providerCostMicrousd:15000}), 15000, "billable refusal without image output");
assert.equal(actualImageCostMicrousd(flare, {...usage, providerCostMicrousd:15000}), 15000, "never add token estimate to provider cost");
assert.equal(actualImageCostMicrousd(flare, {...usage, providerCostMicrousd:null}), 35000);
for (const bad of [undefined, null, {}, {imageOutput:0}, {...usage,textInput:-1}, {...usage,imageOutput:1.5}, {...usage,imageInput:"0"}]) {
  assert.equal(imageUsageCostMicrousd(flare,bad), null);
  assert.equal(actualImageCostMicrousd(flare,bad), null);
}
for (const bad of [-1, 1.5, "0", NaN, Infinity]) {
  assert.equal(actualImageCostMicrousd(flare,{...usage,providerCostMicrousd:bad}), null);
}
assert.equal(imageUsageCostMicrousd({...flare,image_output_microusd_per_million:null},usage),null);
assert.equal(imageUsageCostMicrousd({...flare,image_output_microusd_per_million:Number.MAX_SAFE_INTEGER},{...usage,imageOutput:Number.MAX_SAFE_INTEGER}),null);
assert.deepEqual(reserveImagePlan(flare,usage,35000),{ok:true,reserveMicrousd:35000});
assert.deepEqual(reserveImagePlan(flare,usage,34999),{ok:false,reserveMicrousd:35000});
assert.equal(reserveImagePlan(flare,{},100000),null);
assert.equal(reserveImagePlan(flare,usage,-1),null);

const vision = {...paidConfig, vision_shared_input_rate_verified:true};
const native = reserveVisionPlan(vision, 2000, 1000, 100000);
assert.equal(native.ok,true);
assert.equal(native.inputReserveMicrousd,4000);
assert.equal(native.reserveMicrousd,16000);
assert.equal(reserveVisionPlan(vision,2000,1000,3999).ok,false);
assert.equal(reserveVisionPlan(paidConfig,2000,1000,100000),null);
assert.equal(reserveVisionPlan(vision,undefined,1000,100000),null);
assert.equal(reserveVisionPlan(vision,0,1000,100000),null);
assert.equal(reserveVisionPlan({...vision,input_microusd_per_million:null},2000,1000,100000),null);
const long = {...vision,long_context_threshold_tokens:1000,long_context_input_microusd_per_million:4_000_000,long_context_output_microusd_per_million:18_000_000};
assert.equal(reserveVisionPlan(long,2000,1000,100000).reserveMicrousd,26000);
assert.equal(reserveVisionPlan({...vision,provider:"openrouter",openrouter_max_prompt_microusd_per_million:3_000_000},2000,1000,100000).inputReserveMicrousd,6000);

console.log("worker free-model billing core test passed");

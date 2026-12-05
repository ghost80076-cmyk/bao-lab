const {test} = require('node:test');
const assert = require('node:assert/strict');
function checkSpeechCostCandidate(parse) {
  const expected = {id:"gen-test123456",model:"example/speech"};
  const data = {...expected,is_byok:false,total_cost:0.0015};
  let passed = 0;
  function check(value, want) {
    if (JSON.stringify(value) !== JSON.stringify(want)) throw Error("speech cost fixture mismatch");
    passed++;
  }
  check(parse({data},expected),{generationId:expected.id,model:expected.model,providerCostUsd:0.0015});
  check(parse({data:{...data,total_cost:0}},expected),{generationId:expected.id,model:expected.model,providerCostUsd:0});
  for (const total_cost of [null,undefined,"",false,"0",NaN,Infinity,-1,1e20])
    check(parse({data:{...data,total_cost}},expected),null);
  check(parse({data:{...data,total_cost:undefined,usage:0}},expected),null);
  for (const diff of [{id:"gen-other1234"},{model:"example/other"},{is_byok:true},{is_byok:undefined}])
    check(parse({data:{...data,...diff}},expected),null);
  check(parse(null,expected),null);
  check(parse({data},null),null);
  check(parse({data},{...expected,id:"invalid"}),null);
  return passed;
}
test('speech cost metadata distinguishes missing from zero and matches generation identity', async () => {
  const {speechCostCandidate} = await import('../workers/bao-lab-credits-api/modules/speech-cost-candidate.js');
  assert.equal(checkSpeechCostCandidate(speechCostCandidate), 19);
});

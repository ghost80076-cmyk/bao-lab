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

test('speech cost lookup is bounded, read-only and fail-closed', async () => {
  const {lookupSpeechCostCandidate} = await import('../workers/bao-lab-credits-api/modules/speech-cost-candidate.js');
  const generationId='gen-test123456',model='example/speech';
  const signal=new AbortController().signal;
  const data={id:generationId,model,is_byok:false,total_cost:0.0015};
  const options={generationId,model,key:'synthetic-key',signal};
  let calls=0;
  const run=(factory,overrides={})=>lookupSpeechCostCandidate({...options,...overrides,fetcher:async(url,init)=>{
    calls++;
    assert.equal(url,'https://openrouter.ai/api/v1/generation?id='+generationId);
    assert.equal(init.method,'GET');
    assert.equal(init.headers.authorization,'Bearer synthetic-key');
    assert.equal(init.redirect,'error');
    assert.equal(init.signal,signal);
    return factory();
  }});
  const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...headers}});
  const expected={generationId,model,providerCostUsd:0.0015};
  assert.equal(await run(()=>{throw Error('unexpected')},{generationId:'bad'}),null);
  assert.equal(await run(()=>{throw Error('unexpected')},{key:''}),null);
  assert.equal(await run(()=>{throw Error('unexpected')},{signal:AbortSignal.abort()}),null);
  assert.equal(calls,0);
  assert.deepEqual(await run(()=>json({data})),expected);
  assert.deepEqual(await run(()=>json({data:{...data,total_cost:0}})),{...expected,providerCostUsd:0});
  for(const diff of [{id:'gen-other1234'},{model:'example/other'},{is_byok:true},{total_cost:null}])
    assert.equal(await run(()=>json({data:{...data,...diff}})),null);
  assert.equal(await run(()=>json({data},404)),null);
  assert.equal(await run(()=>json({data},429)),null);
  assert.equal(await run(()=>new Response('not json',{headers:{'content-type':'text/plain'}})),null);
  assert.equal(await run(()=>new Response('{',{headers:{'content-type':'application/json'}})),null);
  assert.equal(await run(()=>json({data},200,{'content-length':'65537'})),null);
  assert.equal(await run(()=>new Response(' '.repeat(65537),{headers:{'content-type':'application/json'}})),null);
  assert.equal(await run(()=>new Response(Uint8Array.of(255),{headers:{'content-type':'application/json'}})),null);
  assert.equal(await run(()=>{throw Error('network');}),null);
  const bytes=new TextEncoder().encode(JSON.stringify({data,extra:'測試'}));
  assert.deepEqual(await run(()=>new Response(new ReadableStream({start(controller){
    for(const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  }}),{headers:{'content-type':'application/json; charset=utf-8'}})),expected);
  assert.equal(calls,15);
});

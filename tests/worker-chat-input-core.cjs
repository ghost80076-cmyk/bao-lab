const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const workerSource = fs.readFileSync(
  path.join(__dirname, "../workers/bao-lab-credits-api/worker.js"),
  "utf8"
);
const modulePath = path.join(
  __dirname,
  "../workers/bao-lab-credits-api/modules/chat-input.js"
);
const moduleSource = fs.readFileSync(
  modulePath,
  "utf8"
);

assert.match(
  workerSource,
  /from "\.\/modules\/chat-input\.js";/,
  "the Worker entry must import the extracted chat input module"
);
assert.doesNotMatch(
  workerSource,
  /function normalizeMessages\(/,
  "chat input implementation must not remain duplicated in worker.js"
);
assert.match(
  moduleSource,
  /const WorkerChatInput = Object\.freeze\(/,
  "chat payload validation must stay behind WorkerChatInput"
);

(async () => {
  const {
    WorkerChatInput,
    maxOutputForRequest,
    normalizeMessages,
    normalizeVisionMessages,
    hostedVisionGeminiParts,
    normalizeHostedSessionId,
  } = await import(pathToFileURL(modulePath).href);

  assert.equal(WorkerChatInput.normalizeMessages, normalizeMessages);
  assert.equal(maxOutputForRequest('gemini','summary'),16384);
  assert.equal(maxOutputForRequest('gemini','chat'),8192);
  assert.equal(maxOutputForRequest('gemini','status'),8192);
  assert.equal(maxOutputForRequest('openrouter','summary'),8192);
  assert.equal(
    WorkerChatInput.normalizeHostedSessionId,
    normalizeHostedSessionId
  );

  const input = [
    { role: "system", content: "Stay concise.", ignored: "not forwarded" },
    { role: "user", content: "Hello", metadata: { private: true } },
    { role: "assistant", content: "Hi" },
  ];
  assert.deepEqual(normalizeMessages(input), [
    { role: "system", content: "Stay concise." },
    { role: "user", content: "Hello" },
    { role: "assistant", content: "Hi" },
  ]);
  assert.equal(normalizeMessages(null), null);
  assert.equal(normalizeMessages([]), null);
  assert.equal(
    normalizeMessages(Array.from({ length: 101 }, () => ({
      role: "user",
      content: "x",
    }))),
    null
  );
  assert.equal(normalizeMessages([{ role: "tool", content: "x" }]), null);
  assert.equal(normalizeMessages([{ role: "user", content: "" }]), null);
  assert.equal(
    normalizeMessages([{ role: "user", content: "x".repeat(80_001) }]),
    null
  );
  assert.equal(normalizeMessages([{ role: "system", content: "only system" }]), null);
  assert.equal(
    normalizeMessages([
      { role: "user", content: "x".repeat(70_000) },
      { role: "assistant", content: "x".repeat(70_000) },
      { role: "user", content: "x".repeat(70_000) },
    ]),
    null,
    "the serialized prompt byte ceiling must still apply"
  );

  assert.equal(normalizeHostedSessionId(undefined), "");
  assert.equal(normalizeHostedSessionId(null), "");
  assert.equal(normalizeHostedSessionId(""), "");
  assert.equal(
    normalizeHostedSessionId("  bao-lab:story_1.chat-2  "),
    "bao-lab:story_1.chat-2"
  );
  assert.equal(normalizeHostedSessionId(123), null);
  assert.equal(normalizeHostedSessionId("   "), null);
  assert.equal(normalizeHostedSessionId("bad/session"), null);
  assert.equal(normalizeHostedSessionId("x".repeat(256)), "x".repeat(256));
  assert.equal(normalizeHostedSessionId("x".repeat(257)), null);

  const { normalizeResponseFormat } = await import(pathToFileURL(modulePath).href);
  assert.equal(normalizeResponseFormat(undefined), undefined);
  const valid = { text: { mimeType: 'application/json', schema: { type: 'object' } } };
  assert.deepEqual(normalizeResponseFormat(valid), valid);
  for (const invalid of [null, [], {}, { text: { mimeType: 'text/plain' } },
    { ...valid, safetySettings: [] }, { text: { ...valid.text, schema: [] } },
    { text: { mimeType: 'application/json', schema: { description: 'x'.repeat(16384) } } }]) {
    assert.equal(normalizeResponseFormat(invalid), null);
  }
  let deep = {};
  for (let i = 0; i < 25; i++) deep = { items: deep };
  assert.equal(normalizeResponseFormat({ text: { mimeType: 'application/json', schema: deep } }), null);
  // Synthetic JPEG marker fixture exercises structural preflight only.
  // Browser decoding and real provider decoding are separate acceptance tests.
  const jpeg = (width=1280,height=720) => "data:image/jpeg;base64," + Buffer.from([
    255,216,255,192,0,11,8,height>>8,height&255,width>>8,width&255,1,1,17,0,
    255,218,0,8,1,1,0,0,63,0,0,255,217,
  ]).toString("base64");
  const image=jpeg();
  const visionMessage=(url=image) => ({role:"user",content:[
    {type:"text",text:"看這張照片"},{type:"image_url",image_url:{url}}
  ]});
  const vision=[{role:"system",content:"Stay concise."},visionMessage()];
  const prepared=normalizeVisionMessages(vision);
  assert.deepEqual(prepared.messages,vision);
  assert.deepEqual(prepared.image,{width:1280,height:720});
  assert.deepEqual(prepared.textMessages,[vision[0],{role:"user",content:"看這張照片"}]);
  assert.equal(prepared.bytes,Buffer.byteLength(JSON.stringify(vision)));
  assert.equal(normalizeMessages(vision),null,"old text-only route remains closed to images");
  assert.deepEqual(hostedVisionGeminiParts(vision[1].content),[
    {text:"看這張照片"},{inlineData:{mimeType:"image/jpeg",data:image.split(",")[1]}}
  ]);
  for (const bad of [null,[],[vision[0]], [visionMessage(),visionMessage()],
    [visionMessage(),{role:"assistant",content:"old reply"}],
    [{...visionMessage(),role:"system"}],
    [{...visionMessage(),role:"assistant"}],
    [visionMessage("https://example.com/photo.jpg")],
    [visionMessage("data:image/png;base64,AAAA")],
    [visionMessage("data:image/jpeg;base64,AAAA")],
    [visionMessage(jpeg(1281,720))], [visionMessage(jpeg(720,1281))],
    [visionMessage(jpeg(0,1))], [visionMessage(image+"=")],
    [visionMessage("data:image/jpeg;base64,"+"A".repeat(270000))],
    [{role:"user",content:[...visionMessage().content,{type:"text",text:"extra"}]}],
    [{role:"user",content:[{type:"text",text:"x"},{type:"image_url",image_url:{url:image,detail:"high"}}]}],
    [{role:"user",content:[{type:"text",text:"x".repeat(80001)},visionMessage().content[1]]}],
    [...Array.from({length:3},()=>({role:"system",content:"x".repeat(70000)})),visionMessage()]
  ]) assert.equal(normalizeVisionMessages(bad),null);
  assert.equal(hostedVisionGeminiParts("text only"),null);
  assert.equal(hostedVisionGeminiParts(visionMessage("https://example.com").content),null);

  console.log("worker chat input core test passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

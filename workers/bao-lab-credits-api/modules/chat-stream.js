const streamHeaders = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store, no-transform",
};
const MAX_STREAM_CHARS = 2_000_000;

export function streamChat(run, context) {
  const encoder = new TextEncoder();
  let controller;
  const body = new ReadableStream({
    start(output) { controller = output; },
    cancel() { controller = null; },
  });
  function send(event, data) {
    controller?.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  }

  const settled = (async () => {
    try {
      const response = await run(text => send("delta", text));
      send("result", { status: response.status, body: await response.json() });
    } catch {
      send("result", { status: 500, body: { error: "hosted_stream_failed" } });
    } finally {
      controller?.close();
      controller = null;
    }
  })();
  context.waitUntil(settled);
  return new Response(body, { headers: streamHeaders });
}

export async function readProviderChatStream(response, provider, emit) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", characters = 0, text = "", id, finishReason, promptFeedback, safetyRatings;
  let usage, complete = false, failed = false, usageFinal = false;

  function consume(record) {
    const raw = record.split(/\r?\n/).filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trimStart()).join("\n");
    if (!raw) return;
    if (provider === "openrouter" && raw === "[DONE]") {
      complete = !!finishReason;
      return;
    }
    const event = JSON.parse(raw);
    if (event.error || event.type === "error") {
      if (provider === "openrouter") {
        id = event.id ?? id;
        if (event.usage?.cost != null) {
          usage = event.usage;
          usageFinal = true;
        }
      }
      failed = true;
      return;
    }
    let delta;
    if (provider === "openrouter") {
      id = event.id ?? id;
      if (event.usage && (finishReason || !event.choices?.length || event.choices[0]?.finish_reason)) {
        usage = event.usage;
        usageFinal = true;
      }
      const choice = event.choices?.[0];
      delta = choice?.delta?.content;
      finishReason = choice?.finish_reason ?? finishReason;
      if (finishReason === "error") failed = true;
    } else if (provider === "anthropic") {
      if (event.type === "message_start") {
        id = event.message?.id;
        usage = event.message?.usage;
      }
      if (event.type === "content_block_start" && event.content_block?.type === "text")
        delta = event.content_block.text;
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta")
        delta = event.delta.text;
      if (event.type === "message_delta") {
        finishReason = event.delta?.stop_reason ?? finishReason;
        if (event.usage?.output_tokens != null && finishReason) {
          usage = { ...usage, ...event.usage };
          usageFinal = true;
        }
      }
      if (event.type === "message_stop") complete = true;
    } else {
      id = event.responseId ?? id;
      const candidate = event.candidates?.[0];
      delta = (candidate?.content?.parts ?? [])
        .filter(part => part.thought !== true && typeof part.text === "string")
        .map(part => part.text).join("");
      finishReason = candidate?.finishReason ?? finishReason;
      safetyRatings = candidate?.safetyRatings ?? safetyRatings;
      promptFeedback = event.promptFeedback ?? promptFeedback;
      complete = !!finishReason || (!!promptFeedback?.blockReason &&
        promptFeedback.blockReason !== "BLOCK_REASON_UNSPECIFIED");
      if (event.usageMetadata && complete) {
        usage = event.usageMetadata;
        usageFinal = true;
      }
    }
    if (typeof delta === "string" && delta && !failed) {
      text += delta;
      emit(delta);
    }
  }

  let eof = false;
  try {
    while (!eof) {
      const { value, done } = await reader.read();
      eof = done;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      characters += value?.byteLength ?? 0;
      if (characters > MAX_STREAM_CHARS) throw new Error("provider stream too large");
      const records = buffer.split(/\r?\n\r?\n/);
      buffer = records.pop();
      for (const record of records) consume(record);
    }
    if (buffer.trim()) consume(buffer);
  } catch {
    failed = true;
  } finally {
    if (!eof) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  if (!usageFinal) usage = undefined;
  const blocked = /^(SAFETY|BLOCKLIST|PROHIBITED_CONTENT|SPII|IMAGE_SAFETY|CONTENT_FILTER|REFUSAL)$/i.test(finishReason ?? "");
  const content = complete && !failed && !blocked ? text : "";
  const incomplete = failed || !complete;
  if (provider === "openrouter") {
    return { incomplete, data: { id, usage, choices: [{ message: { content }, finish_reason: finishReason }] } };
  }
  if (provider === "anthropic") {
    return { incomplete, data: { id, usage, content: [{ type: "text", text: content }], stop_reason: finishReason } };
  }
  return {
    incomplete,
    data: {
      responseId: id, usageMetadata: usage, promptFeedback,
      candidates: finishReason || content
        ? [{ content: { parts: [{ text: content }] }, finishReason, safetyRatings }] : [],
    },
  };
}

// Pure hosted chat input normalization shared by provider dispatch paths.
// Keep this module independent of runtime bindings, storage, billing and providers.
// Output limits are transport / abuse guards, not model context-window limits.
const MAX_OUTPUT = 8192;
// Gemini reasoning and text share this ceiling. Other task/provider limits stay unchanged.
const maxOutputForRequest = (provider, kind) => provider === 'gemini' && kind === 'summary' ? 16384 : MAX_OUTPUT;
const MAX_PROMPT_BYTES = 192_000;
const MAX_MESSAGES = 100;
const chatInputEncoder = new TextEncoder();

function normalizeMessages(
  messages
) {
  if (
    !Array.isArray(
      messages
    ) ||
    !messages.length ||
    messages.length >
      MAX_MESSAGES
  ) {
    return null;
  }

  if (
    !messages.every(
      (m) =>
        m &&
        [
          "system",
          "user",
          "assistant",
        ].includes(
          m.role
        ) &&
        typeof m.content ===
          "string" &&
        m.content.length >
          0 &&
        m.content.length <=
          80_000
    )
  ) {
    return null;
  }

  if (
    !messages.some(
      (m) =>
        m.role ===
        "user"
    )
  ) {
    return null;
  }

  const simple =
    messages.map(
      ({
        role,
        content,
      }) => ({
        role,
        content,
      })
    );

  const bytes =
    chatInputEncoder.encode(
      JSON.stringify(
        simple
      )
    ).length;

  return (
    bytes <=
    MAX_PROMPT_BYTES
  )
    ? simple
    : null;
}

// Separate preflight for a single current-turn image. Existing normalizeMessages
// continues rejecting content arrays. This is not authorization or dispatch.
const MAX_VISION_DATA_CHARS = 270_000;
const MAX_VISION_EDGE = 1280;

// Read dimensions from bounded JPEG marker segments, never trust client metadata.
// This is structural preflight, not a full image decoder.
function hostedJpegDimensions(data) {
  if (typeof data !== "string" || data.length > MAX_VISION_DATA_CHARS) return null;
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || match[1].length % 4 !== 0) return null;
  let bytes;
  try {
    bytes = atob(match[1]);
    if (btoa(bytes) !== match[1]) return null;
  } catch { return null; }
  const b = i => bytes.charCodeAt(i);
  if (bytes.length < 12 || b(0) !== 255 || b(1) !== 216 ||
      b(bytes.length-2) !== 255 || b(bytes.length-1) !== 217) return null;
  let dims = null;
  let i = 2;
  while (i < bytes.length-2) {
    if (b(i++) !== 255) return null;
    while (b(i) === 255) i++;
    const marker = b(i++);
    if (i+2 > bytes.length-2) return null;
    const size = b(i)*256+b(i+1);
    if (size < 2 || i+size > bytes.length-2) return null;
    if ([192,193,194].includes(marker)) {
      if (dims || size < 8 || b(i+2) !== 8) return null;
      const height=b(i+3)*256+b(i+4), width=b(i+5)*256+b(i+6), components=b(i+7);
      if (!width || !height || width>MAX_VISION_EDGE || height>MAX_VISION_EDGE ||
          ![1,3].includes(components) || size!==8+3*components) return null;
      dims={width,height};
    } else if (marker>=192 && marker<=207 && ![196,204].includes(marker)) {
      return null; // only baseline/extended sequential/progressive SOF
    }
    if (marker === 218) return dims; // provider still validates full decode
    i += size;
  }
  return null;
}

function normalizeVisionMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length>MAX_MESSAGES) return null;
  let image = null;
  const text = [];
  const lastUser = messages.findLastIndex(m => m?.role==="user");
  // Only the latest message can carry the attachment; never resend old images.
  if (lastUser!==messages.length-1) return null;
  for (let i=0;i<messages.length;i++) {
    const m=messages[i];
    if (Array.isArray(m?.content)) {
      if (i!==lastUser || image || m.content.length!==2) return null;
      const [t,p]=m.content;
      if (!t || t.type!=="text" || typeof t.text!=="string" ||
          !p || p.type!=="image_url" || !p.image_url ||
          Object.keys(t).some(k=>!["type","text"].includes(k)) ||
          Object.keys(p).some(k=>!["type","image_url"].includes(k)) ||
          Object.keys(p.image_url).some(k=>k!=="url")) return null;
      const data=p.image_url.url, dims=hostedJpegDimensions(data);
      if (!dims) return null;
      image={data,...dims};
      text.push({role:m.role,content:t.text});
    } else {
      text.push(m);
    }
  }
  const textMessages=normalizeMessages(text);
  if (!image || !textMessages) return null;
  const normalized=textMessages.map((m,i)=>i===lastUser ?
    {role:"user",content:[{type:"text",text:m.content},{type:"image_url",image_url:{url:image.data}}]} : m);
  const bytes=chatInputEncoder.encode(JSON.stringify(normalized)).length;
  if (bytes>MAX_PROMPT_BYTES+MAX_VISION_DATA_CHARS+256) return null;
  return {messages:normalized,textMessages,image:{width:image.width,height:image.height},bytes};
}

// Only serialize an already preflighted user message. The existing Gemini
// transport remains the owner of system instructions and all other parameters.
function hostedVisionGeminiParts(content) {
  if (!Array.isArray(content)) return null;
  const checked=normalizeVisionMessages([{role:"user",content}]);
  if (!checked) return null;
  const [text,image]=checked.messages[0].content;
  return [{text:text.text},{inlineData:{mimeType:"image/jpeg",data:image.image_url.url.slice("data:image/jpeg;base64,".length)}}];
}

function normalizeHostedSessionId(
  value
) {
  if (
    value ===
      undefined ||
    value ===
      null ||
    value ===
      ""
  ) {
    return "";
  }

  if (
    typeof value !==
      "string"
  ) {
    return null;
  }

  const normalized =
    value.trim();

  if (
    !normalized ||
    normalized.length >
      256 ||
    !/^[A-Za-z0-9._:-]+$/.test(
      normalized
    )
  ) {
    return null;
  }

  return normalized;
}

// Only a bounded JSON response contract crosses the client/Worker boundary.
// Omitted means legacy behavior; null means invalid, rejected before reservation.
function normalizeResponseFormat(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (Object.keys(value).some(key => key !== "text")) return null;
  const text = value.text;
  if (!text || typeof text !== "object" || Array.isArray(text) ||
      text.mimeType !== "application/json" ||
      Object.keys(text).some(key => !["mimeType", "schema"].includes(key))) return null;
  if (text.schema !== undefined && (!text.schema || typeof text.schema !== "object" || Array.isArray(text.schema))) return null;
  try {
    const encoded = JSON.stringify(value);
    if (chatInputEncoder.encode(encoded).length > 16_384) return null;
    const bounded = (node, depth = 0) => depth <= 20 &&
      (!node || typeof node !== "object" || Object.values(node).every(child => bounded(child, depth + 1)));
    if (!bounded(value)) return null;
    return JSON.parse(encoded);
  } catch { return null; }
}

const WorkerChatInput = Object.freeze({
  MAX_OUTPUT,
  normalizeResponseFormat,
  maxOutputForRequest,
  normalizeMessages,
  normalizeVisionMessages,
  hostedVisionGeminiParts,
  normalizeHostedSessionId,
});

export {
  MAX_OUTPUT,
  normalizeResponseFormat,
  maxOutputForRequest,
  WorkerChatInput,
  normalizeHostedSessionId,
  normalizeMessages,
  normalizeVisionMessages,
  hostedVisionGeminiParts,
};

// OpenRouter speech generation metadata adapter; not connected to any public route.
// No assumption that speech billing has been verified against the provider invoice.
export function speechCostCandidate(payload, expected) {
  const data = payload?.data;
  if (!expected || typeof expected.id !== "string" ||
      !/^gen-[A-Za-z0-9_-]{8,200}$/.test(expected.id) ||
      typeof expected.model !== "string" || !expected.model ||
      !data || data.id !== expected.id || data.model !== expected.model ||
      data.is_byok !== false ||
      typeof data.total_cost !== "number" ||
      !Number.isFinite(data.total_cost) || data.total_cost < 0 ||
      !Number.isSafeInteger(Math.round(data.total_cost * 1e6))) return null;
  // Candidate only: a matching metadata record is not proof of final TTS billing.
  // The live release gate and existing wallet settlement must remain independent.
  return { generationId: data.id, model: data.model, providerCostUsd: data.total_cost };
}

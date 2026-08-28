function toCount(value) {
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

/**
 * `afterAgentResponse` et `stop` exposent la consommation réelle du tour. C'est la
 * vérité terrain la plus fiable : elle évite le tokenizer local et l'API billing.
 */
export function extractUsage(payload = {}) {
  const inputTokens = toCount(payload.input_tokens ?? payload.inputTokens);
  const outputTokens = toCount(payload.output_tokens ?? payload.outputTokens);
  const cacheReadTokens = toCount(payload.cache_read_tokens ?? payload.cacheReadTokens) ?? 0;
  const cacheWriteTokens = toCount(payload.cache_write_tokens ?? payload.cacheWriteTokens) ?? 0;
  if (inputTokens === null && outputTokens === null) return null;
  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    cacheReadTokens,
    cacheWriteTokens,
    available: true
  };
}

/**
 * `input_tokens` inclut les tokens mis en cache ; le reste est facturé au tarif plein.
 */
export function usageCostUsd(usage, pricing, includeCursorTokenRate = false) {
  if (!usage || !pricing) return null;
  const uncached = Math.max(0, usage.inputTokens - usage.cacheReadTokens - usage.cacheWriteTokens);
  const perMillion = (tokens, rate) => (tokens * (rate ?? 0)) / 1_000_000;
  let total =
    perMillion(uncached, pricing.inputPerMillion) +
    perMillion(usage.cacheReadTokens, pricing.cacheReadPerMillion ?? pricing.inputPerMillion) +
    perMillion(usage.cacheWriteTokens, pricing.cacheWritePerMillion ?? pricing.inputPerMillion) +
    perMillion(usage.outputTokens, pricing.outputPerMillion);
  if (includeCursorTokenRate && pricing.cursorTokenRatePerMillion) {
    const billed = usage.inputTokens + usage.outputTokens;
    total += perMillion(billed, pricing.cursorTokenRatePerMillion);
  }
  return total;
}

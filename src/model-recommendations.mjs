import { rankModelsByCost } from "./auto-pricing.mjs";
import { usd } from "./format-message.mjs";

export async function recommendModels(estimate) {
  const { config, inputTokens, output, costs } = estimate;
  const threshold = config.warnThresholdUsd ?? Infinity;
  const ranked = await rankModelsByCost(inputTokens, output, {
    limit: config.recommendModelCount ?? 3,
    includeCursorTokenRate: config.includeCursorTokenRate,
    warnThresholdUsd: threshold
  });
  if (!ranked.length) return null;
  return {
    models: ranked,
    line: ranked.map((m) => `${m.modelId} (~${usd(m.totalMaxUsd)})`).join(" | ")
  };
}

export function formatRecommendations(recommendations) {
  if (!recommendations?.line) return null;
  return `Alternatives sous le seuil : ${recommendations.line}`;
}

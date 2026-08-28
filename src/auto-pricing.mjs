import { calculateCosts, loadPricing, lookupPricing } from "./pricing.mjs";

export function isAutoModel(modelId) {
  const id = String(modelId ?? "").toLowerCase();
  return id === "auto" || id.includes("auto") || id.includes("smart");
}

function displayModelName(modelId) {
  return String(modelId).replace(/-/g, " ");
}

/**
 * Calcule min/max sur les modèles plausibles en mode Auto (worst-case pour blocage).
 */
export async function computeAutoRange(
  inputTokens,
  output,
  config,
  { includeCursorTokenRate = false } = {}
) {
  const models = config.autoRoutedModels ?? [];
  if (!models.length) return null;

  const priced = [];
  for (const modelKey of models) {
    const price = await lookupPricing(modelKey);
    const costs = calculateCosts(
      inputTokens,
      output.min,
      output.max,
      price.pricing,
      includeCursorTokenRate
    );
    priced.push({ modelId: price.modelId, costs });
  }
  if (!priced.length) return null;

  priced.sort((a, b) => a.costs.totalMinUsd - b.costs.totalMinUsd);
  const cheapest = priced[0];
  const mostExpensive = priced.at(-1);

  return {
    minModel: cheapest.modelId,
    maxModel: mostExpensive.modelId,
    totalMinUsd: cheapest.costs.totalMinUsd,
    totalMaxUsd: mostExpensive.costs.totalMaxUsd,
    inputUsd: mostExpensive.costs.inputUsd,
    outputMinUsd: cheapest.costs.outputMinUsd,
    outputMaxUsd: mostExpensive.costs.outputMaxUsd,
    scenarios: priced.map(({ modelId, costs }) => ({
      modelId,
      totalMinUsd: costs.totalMinUsd,
      totalMaxUsd: costs.totalMaxUsd
    }))
  };
}

/**
 * Classe les modèles (hors Auto) par coût total max croissant.
 */
export async function rankModelsByCost(
  inputTokens,
  output,
  { limit = 3, excludeAuto = true, includeCursorTokenRate = false, warnThresholdUsd = Infinity } = {}
) {
  const prices = await loadPricing();
  const entries = Object.keys(prices).filter((key) => !excludeAuto || !isAutoModel(key));

  const ranked = [];
  for (const modelKey of entries) {
    const price = await lookupPricing(modelKey);
    const costs = calculateCosts(
      inputTokens,
      output.min,
      output.max,
      price.pricing,
      includeCursorTokenRate
    );
    if (costs.totalMaxUsd <= warnThresholdUsd) {
      ranked.push({
        modelId: price.modelId,
        totalMaxUsd: costs.totalMaxUsd,
        totalMinUsd: costs.totalMinUsd,
        label: displayModelName(price.modelId)
      });
    }
  }
  ranked.sort((a, b) => a.totalMaxUsd - b.totalMaxUsd);
  return ranked.slice(0, limit);
}

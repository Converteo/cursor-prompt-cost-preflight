import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let pricingCache;

export async function loadPricing() {
  pricingCache ??= JSON.parse(
    await readFile(path.join(root, "config", "model-pricing.json"), "utf8")
  );
  return pricingCache;
}

function normalize(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export async function lookupPricing(modelId) {
  const prices = await loadPricing();
  const id = normalize(modelId);
  const entries = Object.entries(prices).map(([key, pricing]) => ({
    key,
    normalized: normalize(key),
    pricing
  }));
  const exact = entries.find(({ normalized }) => normalized === id);
  if (exact) return { modelId: exact.key, pricing: exact.pricing, confidence: "exact" };
  const fuzzy = entries
    .sort((a, b) => b.normalized.length - a.normalized.length)
    .find(({ normalized }) => id.includes(normalized) || normalized.includes(id));
  if (fuzzy) {
    return {
      modelId: fuzzy.key,
      pricing: fuzzy.pricing,
      confidence: "fuzzy",
      // En mode Auto, Cursor choisit le modèle pendant l'exécution : le tarif est indicatif.
      warning: fuzzy.pricing.routed
        ? "Mode Auto : le modèle est choisi à l'exécution, tarif indicatif."
        : undefined
    };
  }
  const values = Object.values(prices);
  const median = (field) =>
    [...values].map((p) => p[field]).sort((a, b) => a - b)[Math.floor(values.length / 2)];
  return {
    modelId: id || "inconnu",
    confidence: "fallback",
    warning: "Tarif médian utilisé : modèle non reconnu.",
    pricing: {
      inputPerMillion: median("inputPerMillion"),
      outputPerMillion: median("outputPerMillion"),
      cacheReadPerMillion: median("cacheReadPerMillion"),
      cacheWritePerMillion: median("cacheWritePerMillion"),
      cursorTokenRatePerMillion: 0.25
    }
  };
}

export function calculateCosts(
  inputTokens,
  outputMin,
  outputMax,
  pricing,
  includeCursorRate = false,
  cacheReadTokens = 0,
  cacheWriteTokens = 0
) {
  const cursorRate = includeCursorRate ? pricing.cursorTokenRatePerMillion ?? 0 : 0;
  const inputUsd = (inputTokens * (pricing.inputPerMillion + cursorRate)) / 1_000_000;
  const cacheReadUsd = (cacheReadTokens * (pricing.cacheReadPerMillion ?? 0)) / 1_000_000;
  const cacheWriteUsd = (cacheWriteTokens * (pricing.cacheWritePerMillion ?? 0)) / 1_000_000;
  const outputMinUsd = (outputMin * (pricing.outputPerMillion + cursorRate)) / 1_000_000;
  const outputMaxUsd = (outputMax * (pricing.outputPerMillion + cursorRate)) / 1_000_000;
  return {
    inputUsd,
    cacheReadUsd,
    cacheWriteUsd,
    outputMinUsd,
    outputMaxUsd,
    totalMinUsd: inputUsd + cacheReadUsd + cacheWriteUsd + outputMinUsd,
    totalMaxUsd: inputUsd + cacheReadUsd + cacheWriteUsd + outputMaxUsd
  };
}

import { formatStats } from "./calibration/stats.mjs";
import { isAutoModel } from "./auto-pricing.mjs";

const integer = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });

function tokens(value) {
  return integer.format(Math.round(value ?? 0));
}

export function usd(value) {
  if (value == null || Number.isNaN(value)) return "n/d";
  if (value < 0.005) return "< 0,01 $";
  return `${value.toFixed(2).replace(".", ",")} $`;
}

function totalLine(estimate) {
  const { costs, modelId, autoRange } = estimate;
  if (autoRange && isAutoModel(modelId)) {
    return `Total (Auto)        : ~${usd(autoRange.totalMinUsd)}–${usd(autoRange.totalMaxUsd)} (${autoRange.minModel} → ${autoRange.maxModel})`;
  }
  return `Total               : ~${usd(costs.totalMinUsd)}–${usd(costs.totalMaxUsd)}`;
}

export function formatMessage(estimate, { recommendations = null, shouldBlock = false } = {}) {
  const { layers, costs, output, config, calibration, composerMode } = estimate;
  const threshold = config.warnThresholdUsd ?? 0;
  const blockMax = costs.autoRange?.totalMaxUsd ?? costs.totalMaxUsd;
  const warning = blockMax >= threshold ? "⚠ " : "";
  const pricingWarning = estimate.pricing.warning ? `\n${estimate.pricing.warning}` : "";
  const autoNote =
    estimate.autoRange && isAutoModel(estimate.modelId)
      ? "Mode Auto : blocage sur le scénario le plus cher du pool configuré."
      : null;
  const factor = calibration?.inputFactor ?? 1;
  const calibratedLine = calibration?.applied
    ? `Input calibré (×${factor.toFixed(1).replace(".", ",")}, après ${calibration.inputSamples} tours) : ~${tokens(estimate.inputTokens)} tokens (~${usd(costs.inputUsd)})`
    : `Total input estimé  : ~${tokens(estimate.inputTokens)} tokens (~${usd(costs.inputUsd)})`;
  const rawLine = calibration?.applied
    ? `Input brut (transcript) : ~${tokens(estimate.rawInputTokens ?? estimate.inputTokens)} tokens`
    : null;
  const modeLine = composerMode ? `Mode composer      : ${composerMode}` : null;
  const recoLine =
    shouldBlock && recommendations?.line
      ? `Alternatives sous le seuil : ${recommendations.line}`
      : null;
  const forceNote = shouldBlock
    ? `Note : ${config.forceKeyword ?? "!force"} est envoyé au modèle si vous forcez l'envoi.`
    : null;
  return [
    `${warning}Estimation preflight (~approximative)`,
    `Modèle : ${estimate.modelId}`,
    modeLine,
    "",
    `Prompt saisi        : ~${tokens(estimate.promptTokens)} tokens`,
    `Contexte Cursor est.: ~${tokens(estimate.contextTokens)} tokens`,
    `  └ Pièces jointes ~${tokens(layers.attachments)} | Rules ~${tokens(layers.rules)} | Skills ~${tokens(layers.skills)} | MCP ~${tokens(layers.mcp)} | Historique ~${tokens(layers.history)} | Baseline ~${tokens(layers.baseline)}`,
    rawLine,
    calibratedLine,
    "",
    `Output (fourchette) : ~${tokens(output.min)}–${tokens(output.max)} tokens (~${usd(costs.outputMinUsd)}–${usd(costs.outputMaxUsd)})`,
    totalLine(estimate),
    "",
    formatStats(estimate.stats, config.learning?.minSamplesBeforeApply),
    "Note : le coût réel peut être plus élevé (outils, cache, sous-agents).",
    autoNote,
    recoLine,
    forceNote,
    pricingWarning
  ]
    .filter((line) => line != null)
    .filter((line, index, lines) => line !== "" || lines[index - 1] !== "")
    .join("\n")
    .trim();
}

import { formatStats } from "./calibration/stats.mjs";

const integer = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });

function tokens(value) {
  return integer.format(Math.round(value ?? 0));
}

function usd(value) {
  if (value < 0.005) return "< 0,01 $";
  return `${value.toFixed(2).replace(".", ",")} $`;
}

export function formatMessage(estimate) {
  const { layers, costs, output, config } = estimate;
  const warning = costs.totalMaxUsd >= config.warnThresholdUsd ? "⚠ " : "";
  const pricingWarning = estimate.pricing.warning ? `\n${estimate.pricing.warning}` : "";
  return [
    `${warning}Estimation preflight (~approximative)`,
    `Modèle : ${estimate.modelId}`,
    "",
    `Prompt saisi        : ~${tokens(estimate.promptTokens)} tokens`,
    `Contexte Cursor est.: ~${tokens(estimate.contextTokens)} tokens`,
    `  └ Pièces jointes ~${tokens(layers.attachments)} | Rules ~${tokens(layers.rules)} | Skills ~${tokens(layers.skills)} | MCP ~${tokens(layers.mcp)} | Historique ~${tokens(layers.history)} | Baseline ~${tokens(layers.baseline)}`,
    `Total input estimé  : ~${tokens(estimate.inputTokens)} tokens (~${usd(costs.inputUsd)})`,
    "",
    `Output (fourchette) : ~${tokens(output.min)}–${tokens(output.max)} tokens (~${usd(costs.outputMinUsd)}–${usd(costs.outputMaxUsd)})`,
    `Total               : ~${usd(costs.totalMinUsd)}–${usd(costs.totalMaxUsd)}`,
    "",
    formatStats(estimate.stats),
    "Note : le coût réel peut être plus élevé (outils, cache, sous-agents).",
    pricingWarning
  ].filter((line, index, lines) => line !== "" || lines[index - 1] !== "").join("\n").trim();
}

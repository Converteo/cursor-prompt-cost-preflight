import { loadConfig } from "./config.mjs";
import { readCalibration, readJsonl } from "./calibration/store.mjs";
import { computeStats, formatStats } from "./calibration/stats.mjs";
import { usd } from "./format-message.mjs";

function formatFactor(record) {
  if (!record) return "n/d";
  return `×${record.factor.toFixed(1).replace(".", ",")} (${record.samples} tours)`;
}

export async function formatStatus(workspaceRoot) {
  const config = await loadConfig(workspaceRoot);
  const calibration = await readCalibration(workspaceRoot);
  const resolutions = await readJsonl(workspaceRoot, "resolutions.jsonl");
  const stats = computeStats(resolutions, 20);
  const factors = Object.entries(calibration.factors ?? {});
  const inputFactors = factors.filter(([key]) => key.endsWith(":inputTotal"));
  const contextFactors = factors.filter(([key]) => key.endsWith(":contextOverhead"));
  const lines = [
    "Configuration Prompt Cost Preflight",
    `Seuil actuel : ${usd(config.warnThresholdUsd)} | mode : ${config.mode}`,
    `Bypass : ${config.forceKeyword ?? "!force"}`,
    "",
    formatStats(stats, config.learning.minSamplesBeforeApply),
    `Tours résolus : ${resolutions.length} | calibration dès ${config.learning.minSamplesBeforeApply} échantillons`,
    "",
    "Facteurs EMA (input)",
    ...(inputFactors.length
      ? inputFactors.map(([key, value]) => `• ${key} : ${formatFactor(value)}`)
      : ["• aucun pour l’instant — les premiers tours apprennent le biais agent/cache"]),
    "",
    "Facteurs EMA (contexte)",
    ...(contextFactors.length
      ? contextFactors.map(([key, value]) => `• ${key} : ${formatFactor(value)}`)
      : ["• aucun pour l’instant"]),
    "",
    "Commandes disponibles :",
    "• !cost 0.25 — fixer le seuil à 0,25 $ et activer le blocage",
    "• !cost status — afficher la configuration",
    "• !cost on — activer le blocage",
    "• !cost off — désactiver le blocage",
    `• ${config.forceKeyword ?? "!force"} — forcer ponctuellement un prompt bloqué`
  ];
  return lines.join("\n");
}

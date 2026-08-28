import { loadConfig, updateProjectConfig } from "./config.mjs";
import { formatStatus } from "./status.mjs";
import { resetCalibration } from "./calibration/reset.mjs";
import { readCalibration } from "./calibration/store.mjs";
import { generateDashboard } from "./dashboard.mjs";

const commandPattern = /^\s*!cost(?:\s+(.+?))?\s*$/i;

function usd(value) {
  return `${value.toFixed(2).replace(".", ",")} $`;
}

function parseBytes(value) {
  const match = String(value ?? "")
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:[.,]\d+)?)\s*(b|kb|kib|mb|mib|gb|gib)?$/);
  if (!match) return null;
  const amount = Number(match[1].replace(",", "."));
  const unit = match[2] ?? "b";
  const multipliers = {
    b: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3
  };
  return Math.round(amount * (multipliers[unit] ?? 1));
}

function shortHelp(config) {
  return [
    "Commandes : !cost 0.25 | !cost status | !cost factor | !cost reset | !cost attachments 2mb | !cost dashboard | !cost on | !cost off",
    `Bypass : ${config.forceKeyword ?? "!force"}`
  ].join("\n");
}

function formatFactors(workspaceRoot) {
  return readCalibration(workspaceRoot).then((calibration) => {
    const factors = Object.entries(calibration.factors ?? {});
    if (!factors.length) return "Aucun facteur EMA enregistré.";
    return factors
      .map(([key, record]) => `${key} : ×${(record.factor ?? 1).toFixed(2)} (${record.samples ?? 0} tours)`)
      .join("\n");
  });
}

/**
 * Commande locale interceptée avant tout appel au modèle. `handled: true` implique
 * `continue: false` : Cursor affiche le message sans facturer une requête inutile.
 */
export async function handleCostCommand(prompt, workspaceRoot) {
  const match = commandPattern.exec(prompt ?? "");
  if (!match) return { handled: false };

  const argument = match[1]?.trim().toLowerCase();
  let config = await loadConfig(workspaceRoot);
  if (!argument || argument === "status" || argument === "help" || argument === "aide") {
    return { handled: true, message: await formatStatus(workspaceRoot) };
  }
  if (argument === "on") {
    config = await updateProjectConfig(workspaceRoot, { mode: "block" });
    return {
      handled: true,
      message: `Blocage conditionnel activé. Seuil actuel : ${usd(config.warnThresholdUsd)}.\n\n${await formatStatus(workspaceRoot)}`
    };
  }
  if (argument === "off") {
    config = await updateProjectConfig(workspaceRoot, { mode: "info" });
    return {
      handled: true,
      message: `Blocage conditionnel désactivé. Les estimations restent journalisées.\n\n${await formatStatus(workspaceRoot)}`
    };
  }
  if (argument === "factor" || argument === "factors") {
    return {
      handled: true,
      message: `Facteurs EMA\n\n${await formatFactors(workspaceRoot)}`
    };
  }
  if (argument === "reset" || argument === "reset keep") {
    const keepHistory = argument.endsWith("keep");
    await resetCalibration(workspaceRoot, { keepHistory });
    return {
      handled: true,
      message: keepHistory
        ? "Calibration réinitialisée (historique conservé)."
        : "Calibration et historiques locaux réinitialisés."
    };
  }
  if (argument.startsWith("attachments ")) {
    const size = parseBytes(argument.replace(/^attachments\s+/, ""));
    if (size === null) {
      return { handled: true, message: `Taille invalide.\n\n${shortHelp(config)}` };
    }
    config = await updateProjectConfig(workspaceRoot, { maxAttachmentBytes: size });
    return {
      handled: true,
      message: `Limite pièces jointes : ${size} octets (${Math.round(size / 1024)} Kio).`
    };
  }
  if (argument === "dashboard") {
    const target = await generateDashboard(workspaceRoot);
    return {
      handled: true,
      message: `Dashboard généré : ${target}\nOuvrez ce fichier dans un navigateur.`
    };
  }

  const threshold = Number(argument.replace(",", ".").replace(/\s*\$$/, ""));
  if (!Number.isFinite(threshold) || threshold < 0) {
    return {
      handled: true,
      message: `Seuil invalide : « ${match[1]} ».\n\n${shortHelp(config)}`
    };
  }
  config = await updateProjectConfig(workspaceRoot, {
    mode: "block",
    warnThresholdUsd: threshold
  });
  return {
    handled: true,
    message: `Seuil mis à jour : ${usd(threshold)}. Le blocage conditionnel est actif.\n\n${await formatStatus(workspaceRoot)}`
  };
}

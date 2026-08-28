import { loadConfig, updateProjectConfig } from "./config.mjs";

const commandPattern = /^\s*!cost(?:\s+(.+?))?\s*$/i;

function usd(value) {
  return `${value.toFixed(2).replace(".", ",")} $`;
}

function help(config) {
  return [
    "Configuration Prompt Cost Preflight",
    `Seuil actuel : ${usd(config.warnThresholdUsd)} | mode : ${config.mode}`,
    "",
    "Commandes disponibles :",
    "• !cost 0.25 — fixer le seuil à 0,25 $ et activer le blocage",
    "• !cost status — afficher la configuration",
    "• !cost on — activer le blocage",
    "• !cost off — désactiver le blocage",
    `• ${config.forceKeyword ?? "!force"} — forcer ponctuellement un prompt bloqué`
  ].join("\n");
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
    return { handled: true, message: help(config) };
  }
  if (argument === "on") {
    config = await updateProjectConfig(workspaceRoot, { mode: "block" });
    return {
      handled: true,
      message: `Blocage conditionnel activé. Seuil actuel : ${usd(config.warnThresholdUsd)}.\n\n${help(config)}`
    };
  }
  if (argument === "off") {
    config = await updateProjectConfig(workspaceRoot, { mode: "info" });
    return {
      handled: true,
      message: `Blocage conditionnel désactivé. Les estimations restent journalisées.\n\n${help(config)}`
    };
  }

  const threshold = Number(argument.replace(",", ".").replace(/\s*\$$/, ""));
  if (!Number.isFinite(threshold) || threshold < 0) {
    return {
      handled: true,
      message: `Seuil invalide : « ${match[1]} ».\n\n${help(config)}`
    };
  }
  config = await updateProjectConfig(workspaceRoot, {
    mode: "block",
    warnThresholdUsd: threshold
  });
  return {
    handled: true,
    message: `Seuil mis à jour : ${usd(threshold)}. Le blocage conditionnel est actif.\n\n${help(config)}`
  };
}

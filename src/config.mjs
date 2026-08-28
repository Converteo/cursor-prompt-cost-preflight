import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function merge(base, override) {
  const result = { ...base };
  for (const [key, value] of Object.entries(override ?? {})) {
    result[key] =
      value && typeof value === "object" && !Array.isArray(value)
        ? merge(base[key] ?? {}, value)
        : value;
  }
  return result;
}

async function readJson(file, fallback = {}) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

export async function loadConfig(workspaceRoot = process.cwd()) {
  const defaults = await readJson(path.join(root, "config", "defaults.json"));
  const local = await readJson(
    path.join(workspaceRoot, ".cursor", "prompt-cost-preflight.json")
  );
  const config = merge(defaults, local);
  if (!["info", "notify", "block"].includes(config.mode)) config.mode = "info";
  if (!Number.isFinite(config.warnThresholdUsd) || config.warnThresholdUsd < 0) {
    config.warnThresholdUsd = defaults.warnThresholdUsd;
  }
  if (typeof config.forceKeyword !== "string" || !config.forceKeyword.trim()) {
    config.forceKeyword = defaults.forceKeyword;
  }
  if (!Array.isArray(config.autoRoutedModels) || !config.autoRoutedModels.length) {
    config.autoRoutedModels = defaults.autoRoutedModels ?? ["composer-2.5"];
  }
  if (!Number.isFinite(config.binaryAttachmentTokens) || config.binaryAttachmentTokens < 0) {
    config.binaryAttachmentTokens = defaults.binaryAttachmentTokens ?? 1500;
  }
  if (!Number.isFinite(config.recommendModelCount) || config.recommendModelCount < 1) {
    config.recommendModelCount = defaults.recommendModelCount ?? 3;
  }
  if (!config.composerModeFactors || typeof config.composerModeFactors !== "object") {
    config.composerModeFactors = defaults.composerModeFactors ?? { default: 1 };
  }
  if (!["reparse", "factor"].includes(config.postCompactionStrategy)) {
    config.postCompactionStrategy = defaults.postCompactionStrategy ?? "reparse";
  }
  if (!config.notify || typeof config.notify !== "object") {
    config.notify = defaults.notify ?? { enabled: false, minThresholdUsd: 0.1 };
  }
  return config;
}

export function dataDirectory(workspaceRoot) {
  return path.join(workspaceRoot, ".cursor", "prompt-cost-preflight");
}

export async function updateProjectConfig(workspaceRoot, patch) {
  const directory = path.join(workspaceRoot, ".cursor");
  const target = path.join(directory, "prompt-cost-preflight.json");
  const current = await readJson(target);
  const updated = merge(current, patch);
  await mkdir(directory, { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
  await rename(temporary, target);
  return loadConfig(workspaceRoot);
}

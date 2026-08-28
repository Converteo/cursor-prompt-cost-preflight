import { unlink } from "node:fs/promises";
import path from "node:path";
import { dataDirectory, loadConfig } from "../config.mjs";
import { writeJsonAtomic } from "./store.mjs";

export async function resetCalibration(workspaceRoot, { keepHistory = false } = {}) {
  const directory = dataDirectory(workspaceRoot);
  const targets = keepHistory
    ? ["calibration.json", "stats.json"]
    : [
        "calibration.json",
        "stats.json",
        "predictions.jsonl",
        "resolutions.jsonl",
        "response-observations.jsonl",
        "subagent-usage.jsonl"
      ];
  for (const name of targets) {
    try {
      await unlink(path.join(directory, name));
    } catch {
      // Absent : ignorer.
    }
  }
  await writeJsonAtomic(workspaceRoot, "calibration.json", { version: 1, factors: {} });
  await writeJsonAtomic(workspaceRoot, "stats.json", {
    samples: 0,
    inputMaeRatio: null,
    outputCoverage: null
  });
  return loadConfig(workspaceRoot);
}

export async function readSharedCalibration(config) {
  const sharedPath = config.sharedCalibrationPath;
  if (!sharedPath || typeof sharedPath !== "string") return null;
  try {
    const { readFile } = await import("node:fs/promises");
    return JSON.parse(await readFile(sharedPath, "utf8"));
  } catch {
    return null;
  }
}

export function mergeCalibrations(local = {}, shared = {}) {
  const merged = {
    version: Math.max(local.version ?? 1, shared.version ?? 1),
    factors: { ...(local.factors ?? {}) }
  };
  for (const [key, sharedRecord] of Object.entries(shared.factors ?? {})) {
    const localRecord = merged.factors[key];
    if (!localRecord) {
      merged.factors[key] = { ...sharedRecord };
      continue;
    }
    const localSamples = localRecord.samples ?? 0;
    const sharedSamples = sharedRecord.samples ?? 0;
    merged.factors[key] =
      sharedSamples > localSamples
        ? { ...sharedRecord }
        : { ...localRecord };
  }
  return merged;
}

import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDirectory } from "../config.mjs";

async function ensure(workspaceRoot) {
  const directory = dataDirectory(workspaceRoot);
  await mkdir(directory, { recursive: true });
  return directory;
}

export async function appendJsonl(workspaceRoot, name, value) {
  const directory = await ensure(workspaceRoot);
  await appendFile(path.join(directory, name), `${JSON.stringify(value)}\n`, "utf8");
}

export async function appendPrediction(workspaceRoot, prediction) {
  const value = {
    status: "pending",
    timestamp: new Date().toISOString(),
    ...prediction
  };
  await appendJsonl(workspaceRoot, "predictions.jsonl", value);
  return value;
}

export async function resolvePrediction(workspaceRoot, predictionId, resolution) {
  const value = {
    timestamp: new Date().toISOString(),
    predictionId,
    ...resolution
  };
  await appendJsonl(workspaceRoot, "resolutions.jsonl", value);
  return value;
}

export async function readJsonl(workspaceRoot, name) {
  try {
    return (await readFile(path.join(dataDirectory(workspaceRoot), name), "utf8"))
      .split(/\r?\n/)
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

export async function readCalibration(workspaceRoot) {
  try {
    return JSON.parse(await readFile(path.join(dataDirectory(workspaceRoot), "calibration.json"), "utf8"));
  } catch {
    return { version: 1, factors: {} };
  }
}

export async function writeJsonAtomic(workspaceRoot, name, value) {
  const directory = await ensure(workspaceRoot);
  const target = path.join(directory, name);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, target);
}

export async function writeCalibration(workspaceRoot, value) {
  return writeJsonAtomic(workspaceRoot, "calibration.json", value);
}

export async function latestPending(workspaceRoot, criteria = {}) {
  const predictions = await readJsonl(workspaceRoot, "predictions.jsonl");
  const resolved = new Set(
    (await readJsonl(workspaceRoot, "resolutions.jsonl")).map((item) => item.predictionId)
  );
  return predictions
    .filter((item) => !resolved.has(item.id))
    .filter((item) => !criteria.conversationId || !item.conversationId || item.conversationId === criteria.conversationId)
    .at(-1) ?? null;
}

export async function rotateJsonl(workspaceRoot, name, retainDays = 90) {
  const values = await readJsonl(workspaceRoot, name);
  const cutoff = Date.now() - retainDays * 86_400_000;
  const retained = values.filter((value) => Date.parse(value.timestamp ?? 0) >= cutoff);
  const directory = await ensure(workspaceRoot);
  await writeFile(
    path.join(directory, name),
    retained.map((value) => JSON.stringify(value)).join("\n") + (retained.length ? "\n" : ""),
    "utf8"
  );
}

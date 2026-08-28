import { loadConfig } from "../src/config.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";
import { matchPrediction } from "../src/calibration/matcher.mjs";
import { readJsonl } from "../src/calibration/store.mjs";
import { resolveTurn } from "../src/calibration/resolve-turn.mjs";

try {
  const payload = await readHookInput();
  const workspaceRoot = workspaceRootFrom(payload);
  const config = await loadConfig(workspaceRoot);
  const predictions = await readJsonl(workspaceRoot, "predictions.jsonl");
  const existingResolutions = await readJsonl(workspaceRoot, "resolutions.jsonl");
  const resolvedIds = new Set(existingResolutions.map((item) => item.predictionId));
  const unresolvedPredictions = predictions.filter((item) => !resolvedIds.has(item.id));
  const criteria = {
    timestamp: payload.timestamp ?? new Date().toISOString(),
    generationId: payload.generation_id ?? payload.generationId,
    conversationId: payload.conversation_id ?? payload.conversationId
  };
  let pending = matchPrediction(unresolvedPredictions, criteria);
  if (!pending) pending = unresolvedPredictions.at(-1);
  if (pending) {
    const observations = await readJsonl(workspaceRoot, "response-observations.jsonl");
    await resolveTurn({
      workspaceRoot,
      payload,
      config,
      pending,
      observations,
      includeSubagents: true
    });
  }
  process.stdout.write("{}");
} catch (error) {
  logHookError("stop", error, { cwd: process.cwd() });
  process.stdout.write("{}");
}

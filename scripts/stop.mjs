import { loadConfig } from "../src/config.mjs";
import { pollBillingUsage } from "../src/billing-api.mjs";
import { readTranscript } from "../src/transcript.mjs";
import { lookupPricing } from "../src/pricing.mjs";
import { extractUsage, usageCostUsd } from "../src/usage.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";
import { matchPrediction } from "../src/calibration/matcher.mjs";
import { updateCalibration } from "../src/calibration/ema.mjs";
import { computeStats } from "../src/calibration/stats.mjs";
import {
  appendJsonl,
  readCalibration,
  readJsonl,
  rotateJsonl,
  writeCalibration,
  writeJsonAtomic
} from "../src/calibration/store.mjs";

function observedUsage(observation) {
  if (!observation || observation.source !== "hook-usage") return null;
  if (!Number.isFinite(observation.inputTokens)) return null;
  return {
    inputTokens: observation.inputTokens,
    outputTokens: observation.outputTokens ?? 0,
    cacheReadTokens: observation.cacheReadTokens ?? 0,
    cacheWriteTokens: observation.cacheWriteTokens ?? 0,
    available: true
  };
}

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
    const observed = observations.filter((item) => item.predictionId === pending.id).at(-1);
    // Cursor fournit la consommation réelle dans le payload : c'est la source la plus fiable.
    const usage = extractUsage(payload) ?? observedUsage(observed);
    const billing =
      !usage && config.learning.useBillingApi
        ? await pollBillingUsage({
            ...criteria,
            generationId: criteria.generationId ?? pending.generationId
          })
        : null;
    const transcriptPath = payload.transcript_path ?? pending.transcriptPath;
    const transcript =
      usage || billing ? null : await readTranscript(transcriptPath, pending.modelId);
    const actualInputTokens = usage
      ? usage.inputTokens
      : Number.isFinite(billing?.inputTokens)
        ? billing.inputTokens
        : transcript?.available
          ? transcript.tokens
          : pending.predictedInputTokens;
    const actualOutputTokens = usage
      ? usage.outputTokens
      : Number.isFinite(billing?.outputTokens)
        ? billing.outputTokens
        : observed?.outputTokens ?? 0;
    let actualCostUsd = null;
    if (usage) {
      const price = await lookupPricing(pending.modelId);
      actualCostUsd = usageCostUsd(usage, price.pricing, config.includeCursorTokenRate);
    }
    const source = usage
      ? "hook-usage"
      : billing
        ? "billing"
        : transcript?.available
          ? "transcript"
          : observed
            ? "response"
            : "prediction";
    const resolution = {
      timestamp: new Date().toISOString(),
      predictionId: pending.id,
      generationId: pending.generationId,
      conversationId: pending.conversationId,
      modelId: pending.modelId,
      taskType: pending.taskType,
      predictedInputTokens: pending.predictedInputTokens,
      predictedContextTokens: pending.predictedContextTokens,
      outputMin: pending.outputMin,
      outputMax: pending.outputMax,
      actualInputTokens,
      actualOutputTokens,
      cacheReadTokens: usage?.cacheReadTokens ?? null,
      cacheWriteTokens: usage?.cacheWriteTokens ?? null,
      predictedCostMinUsd: pending.costs?.totalMinUsd ?? null,
      predictedCostMaxUsd: pending.costs?.totalMaxUsd ?? null,
      actualCostUsd,
      totalCents: billing?.totalCents ?? (actualCostUsd === null ? null : actualCostUsd * 100),
      source
    };
    await appendJsonl(workspaceRoot, "resolutions.jsonl", resolution);
    if (config.learning.enabled && resolution.source !== "prediction") {
      let calibration = await readCalibration(workspaceRoot);
      const options = {
        alpha: config.learning.emaAlpha,
        minFactor: config.learning.minFactor,
        maxFactor: config.learning.maxFactor
      };
      calibration = updateCalibration(
        calibration,
        `${pending.modelId}:inputTotal`,
        pending.predictedInputTokens,
        actualInputTokens,
        options
      ).calibration;
      const promptTokens = pending.breakdown?.promptTokens ?? 0;
      calibration = updateCalibration(
        calibration,
        `${pending.modelId}:contextOverhead`,
        pending.predictedContextTokens,
        Math.max(0, actualInputTokens - promptTokens),
        options
      ).calibration;
      if (actualOutputTokens > 0) {
        const midpoint = (pending.outputMin + pending.outputMax) / 2;
        calibration = updateCalibration(
          calibration,
          `${pending.modelId}:output:${pending.taskType}`,
          midpoint,
          actualOutputTokens,
          options
        ).calibration;
      }
      await writeCalibration(workspaceRoot, calibration);
    }
    const resolutions = await readJsonl(workspaceRoot, "resolutions.jsonl");
    await writeJsonAtomic(workspaceRoot, "stats.json", computeStats(resolutions));
    await Promise.all([
      rotateJsonl(workspaceRoot, "predictions.jsonl", config.learning.retainDays),
      rotateJsonl(workspaceRoot, "resolutions.jsonl", config.learning.retainDays),
      rotateJsonl(workspaceRoot, "response-observations.jsonl", config.learning.retainDays)
    ]);
  }
  process.stdout.write("{}");
} catch (error) {
  logHookError("stop", error, { cwd: process.cwd() });
  process.stdout.write("{}");
}

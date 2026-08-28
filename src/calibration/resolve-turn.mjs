import { loadConfig } from "../config.mjs";
import { pollBillingUsage } from "../billing-api.mjs";
import { readTranscript } from "../transcript.mjs";
import { lookupPricing } from "../pricing.mjs";
import { extractUsage, usageCostUsd } from "../usage.mjs";
import { updateCalibration } from "./ema.mjs";
import { computeStats } from "./stats.mjs";
import {
  appendJsonl,
  readCalibration,
  readJsonl,
  rotateJsonl,
  sumSubagentUsage,
  writeCalibration,
  writeJsonAtomic
} from "./store.mjs";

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

function mergeUsage(primary, secondary) {
  if (!secondary?.available && !secondary?.inputTokens) return primary;
  if (!primary) return secondary;
  return {
    inputTokens: (primary.inputTokens ?? 0) + (secondary.inputTokens ?? 0),
    outputTokens: (primary.outputTokens ?? 0) + (secondary.outputTokens ?? 0),
    cacheReadTokens: (primary.cacheReadTokens ?? 0) + (secondary.cacheReadTokens ?? 0),
    cacheWriteTokens: (primary.cacheWriteTokens ?? 0) + (secondary.cacheWriteTokens ?? 0),
    available: true
  };
}

export async function resolveTurn({
  workspaceRoot,
  payload,
  config,
  pending,
  observations = [],
  includeSubagents = true
}) {
  const criteria = {
    timestamp: payload.timestamp ?? new Date().toISOString(),
    generationId: payload.generation_id ?? payload.generationId,
    conversationId: payload.conversation_id ?? payload.conversationId
  };
  const observed = observations.filter((item) => item.predictionId === pending.id).at(-1);
  let usage = extractUsage(payload) ?? observedUsage(observed);
  if (includeSubagents) {
    const subagentTotals = await sumSubagentUsage(workspaceRoot, {
      generationId: criteria.generationId ?? pending.generationId,
      conversationId: criteria.conversationId ?? pending.conversationId
    });
    if (subagentTotals.count > 0) {
      usage = mergeUsage(usage, subagentTotals);
    }
  }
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
    ? includeSubagents && (await sumSubagentUsage(workspaceRoot, criteria)).count > 0
      ? "hook-usage+subagents"
      : "hook-usage"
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
    predictedCostMaxUsd: pending.costs?.autoRange?.totalMaxUsd ?? pending.costs?.totalMaxUsd ?? null,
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
      maxFactor: config.learning.maxFactor,
      outlierLimit: config.learning.outlierLimit
    };
    const rawInput = pending.rawInputTokens ?? pending.predictedInputTokens;
    calibration = updateCalibration(
      calibration,
      `${pending.modelId}:inputTotal`,
      rawInput,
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
    rotateJsonl(workspaceRoot, "response-observations.jsonl", config.learning.retainDays),
    rotateJsonl(workspaceRoot, "subagent-usage.jsonl", config.learning.retainDays)
  ]);
  return resolution;
}

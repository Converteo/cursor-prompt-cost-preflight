import { loadConfig } from "./config.mjs";
import { tokenize } from "./tokenize.mjs";
import { readAttachments } from "./read-attachments.mjs";
import { readContextCache } from "./context-cache.mjs";
import { readTranscript } from "./transcript.mjs";
import { aggregateOverhead } from "./overhead.mjs";
import { estimateOutputRange } from "./output-heuristics.mjs";
import { calculateCosts, lookupPricing } from "./pricing.mjs";
import { computeAutoRange, isAutoModel } from "./auto-pricing.mjs";
import { factorFor, samplesFor } from "./calibration/ema.mjs";
import { computeStats } from "./calibration/stats.mjs";
import { readCalibration, readJsonl } from "./calibration/store.mjs";
import { normalizeWorkspaceRoot, workspaceRootFrom } from "./workspace.mjs";

export async function estimatePrompt(payload = {}, options = {}) {
  const workspaceRoot = options.workspaceRoot
    ? normalizeWorkspaceRoot(options.workspaceRoot)
    : workspaceRootFrom(payload);
  const config = options.config ?? (await loadConfig(workspaceRoot));
  const modelId = options.modelId ?? payload.model ?? payload.model_id ?? "auto";
  const prompt = options.prompt ?? payload.prompt ?? payload.input ?? "";
  const composerMode = payload.composer_mode ?? payload.composerMode ?? options.composerMode;
  const cache = await readContextCache(workspaceRoot);
  const calibration = config.learning.enabled
    ? await readCalibration(workspaceRoot)
    : { factors: {} };
  const minSamples = config.learning.minSamplesBeforeApply;
  const inputFactor = factorFor(calibration, `${modelId}:inputTotal`, minSamples);
  const contextFactor = factorFor(calibration, `${modelId}:contextOverhead`, minSamples);
  const promptResult = tokenize(prompt, modelId);
  const attachments = await readAttachments(options.files ?? payload.attachments ?? [], {
    workspaceRoot,
    maxAttachmentBytes: config.maxAttachmentBytes,
    binaryAttachmentTokens: config.binaryAttachmentTokens,
    modelId
  });
  const transcriptPath = options.transcriptPath ?? payload.transcript_path;
  const compaction = cache.compaction ?? {};
  const transcript = await readTranscript(transcriptPath, modelId, {
    reductionFactor: compaction.factor ?? 1,
    postCompactionStrategy: config.postCompactionStrategy,
    compaction
  });
  const baseOverhead = aggregateOverhead({
    rulesTokens: cache.layers?.rulesAlwaysOn?.tokens,
    skillsTokens: cache.layers?.skillsCatalog?.tokens,
    mcpTokens: cache.layers?.mcpTools?.tokens,
    transcriptTokens: transcript.tokens,
    baselineTokens: config.baselineOverheadTokens,
    attachmentTokens: attachments.attachmentTokens
  });
  const rawInputTokens = promptResult.tokens + baseOverhead.total;
  const inputTokens = Math.round(rawInputTokens * inputFactor);
  const outputBase = estimateOutputRange(prompt, {
    thinking: Boolean(payload.thinking ?? options.thinking),
    composerMode,
    composerModeFactors: config.composerModeFactors
  });
  const outputFactor = factorFor(calibration, `${modelId}:output:${outputBase.taskType}`, minSamples);
  const output = estimateOutputRange(prompt, {
    thinking: Boolean(payload.thinking ?? options.thinking),
    factor: outputFactor,
    composerMode,
    composerModeFactors: config.composerModeFactors
  });
  const price = await lookupPricing(modelId);
  const baseCosts = calculateCosts(
    inputTokens,
    output.min,
    output.max,
    price.pricing,
    config.includeCursorTokenRate
  );
  let costs = { ...baseCosts };
  let autoRange = null;
  if (isAutoModel(modelId)) {
    autoRange = await computeAutoRange(inputTokens, output, config, {
      includeCursorTokenRate: config.includeCursorTokenRate
    });
    if (autoRange) {
      costs = {
        ...costs,
        autoRange,
        totalMinUsd: autoRange.totalMinUsd,
        totalMaxUsd: autoRange.totalMaxUsd,
        outputMinUsd: autoRange.outputMinUsd,
        outputMaxUsd: autoRange.outputMaxUsd
      };
    }
  }
  const resolutions = await readJsonl(workspaceRoot, "resolutions.jsonl");
  const inputSamples = Math.max(
    samplesFor(calibration, `${modelId}:inputTotal`),
    ...Object.entries(calibration.factors ?? {})
      .filter(([key]) => key.endsWith(":inputTotal"))
      .map(([, value]) => value.samples ?? 0),
    0
  );
  return {
    workspaceRoot,
    modelId,
    composerMode,
    promptTokens: promptResult.tokens,
    contextTokens: baseOverhead.total,
    rawInputTokens,
    inputTokens,
    layers: baseOverhead.layers,
    output,
    costs,
    autoRange,
    pricing: price,
    attachments,
    transcript,
    calibration: {
      inputFactor,
      contextFactor,
      outputFactor,
      inputSamples,
      applied: inputFactor !== 1
    },
    stats: computeStats(resolutions, 20),
    config
  };
}

export function effectiveTotalMaxUsd(estimate) {
  return estimate.costs?.autoRange?.totalMaxUsd ?? estimate.costs?.totalMaxUsd ?? 0;
}

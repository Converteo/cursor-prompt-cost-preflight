import { loadConfig } from "./config.mjs";
import { tokenize } from "./tokenize.mjs";
import { readAttachments } from "./read-attachments.mjs";
import { readContextCache } from "./context-cache.mjs";
import { readTranscript } from "./transcript.mjs";
import { aggregateOverhead } from "./overhead.mjs";
import { estimateOutputRange } from "./output-heuristics.mjs";
import { calculateCosts, lookupPricing } from "./pricing.mjs";
import { factorFor } from "./calibration/ema.mjs";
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
    modelId
  });
  const compactionFactor = cache.compaction?.factor ?? 1;
  const transcript = await readTranscript(
    options.transcriptPath ?? payload.transcript_path,
    modelId,
    compactionFactor
  );
  const baseOverhead = aggregateOverhead({
    rulesTokens: cache.layers?.rulesAlwaysOn?.tokens,
    skillsTokens: cache.layers?.skillsCatalog?.tokens,
    mcpTokens: cache.layers?.mcpTools?.tokens,
    transcriptTokens: transcript.tokens,
    baselineTokens: config.baselineOverheadTokens,
    attachmentTokens: attachments.attachmentTokens
  });
  const calibratedLayers = Object.fromEntries(
    Object.entries(baseOverhead.layers).map(([key, value]) => [
      key,
      key === "attachments" ? value : Math.round(value * contextFactor)
    ])
  );
  const contextTokens = Object.values(calibratedLayers).reduce((sum, value) => sum + value, 0);
  const inputTokens = Math.round((promptResult.tokens + contextTokens) * inputFactor);
  const taskType = estimateOutputRange(prompt).taskType;
  const outputFactor = factorFor(calibration, `${modelId}:output:${taskType}`, minSamples);
  const output = estimateOutputRange(prompt, {
    thinking: Boolean(payload.thinking ?? options.thinking),
    factor: outputFactor
  });
  const price = await lookupPricing(modelId);
  const costs = calculateCosts(
    inputTokens,
    output.min,
    output.max,
    price.pricing,
    config.includeCursorTokenRate
  );
  const resolutions = await readJsonl(workspaceRoot, "resolutions.jsonl");
  return {
    workspaceRoot,
    modelId,
    promptTokens: promptResult.tokens,
    contextTokens,
    inputTokens,
    layers: calibratedLayers,
    output,
    costs,
    pricing: price,
    attachments,
    transcript,
    calibration: { inputFactor, contextFactor, outputFactor },
    stats: computeStats(resolutions, 20),
    config
  };
}

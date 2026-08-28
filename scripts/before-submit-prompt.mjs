import crypto from "node:crypto";
import { estimatePrompt, effectiveTotalMaxUsd } from "../src/estimate.mjs";
import { formatMessage } from "../src/format-message.mjs";
import { recommendModels } from "../src/model-recommendations.mjs";
import { appendJsonl } from "../src/calibration/store.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";
import { handleCostCommand } from "../src/chat-command.mjs";
import { maybeNotifyToast } from "../src/notify-toast.mjs";

async function run() {
  const payload = await readHookInput();
  const workspaceRoot = workspaceRootFrom(payload);
  const command = await handleCostCommand(payload.prompt, workspaceRoot);
  if (command.handled) {
    return { continue: false, user_message: command.message };
  }
  const estimate = await estimatePrompt(payload, { workspaceRoot });
  const prediction = {
    id: crypto.randomUUID(),
    status: "pending",
    timestamp: new Date().toISOString(),
    generationId: payload.generation_id ?? payload.generationId ?? null,
    conversationId: payload.conversation_id ?? payload.conversationId ?? null,
    transcriptPath: payload.transcript_path ?? null,
    modelId: estimate.modelId,
    composerMode: estimate.composerMode ?? null,
    taskType: estimate.output.taskType,
    predictedInputTokens: estimate.inputTokens,
    rawInputTokens: estimate.rawInputTokens,
    predictedContextTokens: estimate.contextTokens,
    outputMin: estimate.output.min,
    outputMax: estimate.output.max,
    costs: estimate.costs,
    autoRange: estimate.autoRange ?? null,
    breakdown: { promptTokens: estimate.promptTokens, layers: estimate.layers }
  };
  if (estimate.config.logToFile) {
    await appendJsonl(workspaceRoot, "predictions.jsonl", prediction);
  }
  const exceedsThreshold = effectiveTotalMaxUsd(estimate) >= estimate.config.warnThresholdUsd;
  const forceKeyword = estimate.config.forceKeyword ?? "!force";
  const isForced = payload.prompt?.includes(forceKeyword) ?? false;
  const shouldBlock = estimate.config.mode === "block" && exceedsThreshold && !isForced;
  const recommendations = shouldBlock ? await recommendModels(estimate) : null;
  const message = shouldBlock
    ? `${formatMessage(estimate, { recommendations, shouldBlock: true })}\n\nEnvoi bloqué : la borne haute dépasse ${estimate.config.warnThresholdUsd.toFixed(2).replace(".", ",")} $. Réduisez le contexte, changez de modèle, augmentez le seuil ou ajoutez ${forceKeyword} au prompt pour forcer cet envoi.`
    : formatMessage(estimate);
  if (!shouldBlock) {
    await maybeNotifyToast(estimate, { exceedsThreshold });
  }
  return { continue: !shouldBlock, user_message: message };
}

try {
  process.stdout.write(JSON.stringify(await run()));
} catch (error) {
  logHookError("beforeSubmitPrompt", error, { cwd: process.cwd() });
  process.stdout.write(JSON.stringify({ continue: true }));
}

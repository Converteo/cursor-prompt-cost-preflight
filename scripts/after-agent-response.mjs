import { tokenize } from "../src/tokenize.mjs";
import { appendJsonl, latestPending } from "../src/calibration/store.mjs";
import { extractUsage } from "../src/usage.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";

try {
  const payload = await readHookInput();
  const workspaceRoot = workspaceRootFrom(payload);
  const conversationId = payload.conversation_id ?? payload.conversationId ?? null;
  const pending = await latestPending(workspaceRoot, { conversationId });
  const text =
    payload.response ?? payload.text ?? payload.agent_response ?? payload.message ?? "";
  const usage = extractUsage(payload);
  if (pending && (usage || text)) {
    await appendJsonl(workspaceRoot, "response-observations.jsonl", {
      timestamp: new Date().toISOString(),
      predictionId: pending.id,
      generationId: payload.generation_id ?? payload.generationId ?? pending.generationId,
      conversationId,
      outputTokens: usage?.outputTokens ?? tokenize(text, pending.modelId).tokens,
      inputTokens: usage?.inputTokens ?? null,
      cacheReadTokens: usage?.cacheReadTokens ?? null,
      cacheWriteTokens: usage?.cacheWriteTokens ?? null,
      source: usage ? "hook-usage" : "tokenizer"
    });
  }
  process.stdout.write("{}");
} catch (error) {
  logHookError("afterAgentResponse", error, { cwd: process.cwd() });
  process.stdout.write("{}");
}

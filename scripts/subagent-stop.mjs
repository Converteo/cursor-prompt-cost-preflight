import { extractUsage } from "../src/usage.mjs";
import { appendJsonl } from "../src/calibration/store.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";

try {
  const payload = await readHookInput();
  const workspaceRoot = workspaceRootFrom(payload);
  const usage = extractUsage(payload);
  if (usage) {
    await appendJsonl(workspaceRoot, "subagent-usage.jsonl", {
      timestamp: new Date().toISOString(),
      hook: "subagentStop",
      subagentType: payload.subagent_type ?? payload.subagentType ?? null,
      generationId: payload.generation_id ?? payload.generationId ?? null,
      conversationId: payload.conversation_id ?? payload.conversationId ?? null,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens
    });
  }
  process.stdout.write("{}");
} catch (error) {
  logHookError("subagentStop", error, { cwd: process.cwd() });
  process.stdout.write("{}");
}

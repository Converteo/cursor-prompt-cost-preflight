import { loadConfig } from "../src/config.mjs";
import { markCompacted } from "../src/context-cache.mjs";
import { appendJsonl } from "../src/calibration/store.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";

try {
  const payload = await readHookInput();
  const workspaceRoot = workspaceRootFrom(payload);
  const config = await loadConfig(workspaceRoot);
  await markCompacted(workspaceRoot, config.compactionReductionFactor);
  await appendJsonl(workspaceRoot, "events.jsonl", {
    type: "preCompact",
    timestamp: new Date().toISOString(),
    conversationId: payload.conversation_id ?? payload.conversationId ?? null,
    reductionFactor: config.compactionReductionFactor
  });
  process.stdout.write("{}");
} catch (error) {
  logHookError("preCompact", error, { cwd: process.cwd() });
  process.stdout.write("{}");
}

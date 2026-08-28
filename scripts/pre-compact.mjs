import { stat } from "node:fs/promises";
import { loadConfig } from "../src/config.mjs";
import { markCompacted } from "../src/context-cache.mjs";
import { appendJsonl } from "../src/calibration/store.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";

try {
  const payload = await readHookInput();
  const workspaceRoot = workspaceRootFrom(payload);
  const config = await loadConfig(workspaceRoot);
  const transcriptPath = payload.transcript_path ?? payload.transcriptPath ?? null;
  let transcriptMtime = null;
  if (transcriptPath) {
    try {
      transcriptMtime = (await stat(transcriptPath)).mtimeMs;
    } catch {
      // Transcript absent ou illisible : le facteur seul suffit.
    }
  }
  await markCompacted(workspaceRoot, config.compactionReductionFactor, {
    transcriptPath,
    transcriptMtime
  });
  await appendJsonl(workspaceRoot, "events.jsonl", {
    type: "preCompact",
    timestamp: new Date().toISOString(),
    conversationId: payload.conversation_id ?? payload.conversationId ?? null,
    reductionFactor: config.compactionReductionFactor,
    transcriptPath,
    transcriptMtime
  });
  process.stdout.write("{}");
} catch (error) {
  logHookError("preCompact", error, { cwd: process.cwd() });
  process.stdout.write("{}");
}

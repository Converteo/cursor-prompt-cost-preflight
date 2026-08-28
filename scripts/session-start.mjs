import { buildContextCache } from "../src/context-cache.mjs";
import { workspaceRootFrom } from "../src/workspace.mjs";
import { logHookError, readHookInput } from "../src/hook-io.mjs";

try {
  const payload = await readHookInput();
  const workspaceRoot = workspaceRootFrom(payload);
  await buildContextCache(workspaceRoot, payload.model ?? payload.model_id ?? "");
  process.stdout.write("{}");
} catch (error) {
  logHookError("sessionStart", error, { cwd: process.cwd() });
  process.stdout.write("{}");
}

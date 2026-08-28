import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Cursor écrit le payload sur stdin. L'encodage explicite évite qu'un caractère
 * multi-octets soit coupé entre deux chunks, ce qui casserait JSON.parse.
 */
export async function readHookInput() {
  process.stdin.setEncoding("utf8");
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const text = raw.replace(/^\uFEFF/, "").trim();
  return text ? JSON.parse(text) : {};
}

/**
 * Les hooks sont fail-open : sans trace écrite, une erreur reste invisible puisque
 * Cursor n'affiche que la sortie JSON.
 */
export function logHookError(hookName, error, extra = {}) {
  if (process.env.PREFLIGHT_SILENCE_ERRORS === "1") return;
  try {
    const entry = {
      timestamp: new Date().toISOString(),
      hook: hookName,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      ...extra
    };
    appendFileSync(path.join(pluginRoot, "hook-errors.log"), `${JSON.stringify(entry)}\n`, "utf8");
  } catch {
    // Le diagnostic ne doit jamais faire échouer le hook.
  }
}

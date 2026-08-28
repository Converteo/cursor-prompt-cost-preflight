import { access } from "node:fs/promises";
import path from "node:path";

export function cursorStateDatabasePath(env = process.env) {
  if (process.platform === "win32" && env.APPDATA) {
    return path.join(env.APPDATA, "Cursor", "User", "globalStorage", "state.vscdb");
  }
  if (process.platform === "darwin") {
    return path.join(env.HOME ?? "", "Library", "Application Support", "Cursor", "User", "globalStorage", "state.vscdb");
  }
  return path.join(env.HOME ?? "", ".config", "Cursor", "User", "globalStorage", "state.vscdb");
}

export async function canDiscoverCursorState() {
  try {
    await access(cursorStateDatabasePath());
    return true;
  } catch {
    return false;
  }
}

export async function pollBillingUsage(
  criteria,
  { endpoint = process.env.CURSOR_USAGE_ENDPOINT, token = process.env.CURSOR_SESSION_TOKEN, timeoutMs = 3000 } = {}
) {
  // state.vscdb est détecté, mais jamais interrogé sans pilote SQLite : cela évite
  // d'exposer ou de copier des jetons de session. L'interface reste prête pour une API stable.
  await canDiscoverCursorState();
  if (!endpoint || !token || typeof fetch !== "function") return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = new URL(endpoint);
    if (criteria.generationId) url.searchParams.set("generation_id", criteria.generationId);
    if (criteria.timestamp) url.searchParams.set("timestamp", criteria.timestamp);
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok) return null;
    const value = await response.json();
    return {
      inputTokens: Number(value.inputTokens ?? value.input_tokens),
      outputTokens: Number(value.outputTokens ?? value.output_tokens),
      cacheReadTokens: Number(value.cacheReadTokens ?? value.cache_read_tokens ?? 0),
      cacheWriteTokens: Number(value.cacheWriteTokens ?? value.cache_write_tokens ?? 0),
      totalCents: Number(value.totalCents ?? value.total_cents),
      timestamp: value.timestamp ?? criteria.timestamp,
      generationId: value.generationId ?? value.generation_id ?? criteria.generationId,
      source: "billing"
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

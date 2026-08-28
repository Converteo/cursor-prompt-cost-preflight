import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { normalizeWorkspaceRoot, workspaceRootFrom } from "../src/workspace.mjs";
import { extractUsage, usageCostUsd } from "../src/usage.mjs";

test("normalise les racines de workspace transmises par Cursor", () => {
  assert.equal(
    normalizeWorkspaceRoot("/C:/Users/example/Desktop/projet"),
    path.normalize("C:/Users/example/Desktop/projet")
  );
  assert.equal(
    normalizeWorkspaceRoot("file:///c%3A/Users/example/projet"),
    path.normalize("c:/Users/example/projet")
  );
  assert.equal(normalizeWorkspaceRoot("", "/fallback"), "/fallback");
  assert.equal(normalizeWorkspaceRoot(undefined, "/fallback"), "/fallback");
});

test("workspaceRootFrom lit le payload hook réel", () => {
  const root = workspaceRootFrom({ workspace_roots: ["/C:/Users/example/Desktop/projet"] });
  assert.equal(root, path.normalize("C:/Users/example/Desktop/projet"));
  assert.ok(!root.startsWith("/"));
});

test("extractUsage lit la consommation réelle des hooks post-run", () => {
  const usage = extractUsage({
    input_tokens: 161786,
    output_tokens: 1315,
    cache_read_tokens: 0,
    cache_write_tokens: 161784
  });
  assert.equal(usage.inputTokens, 161786);
  assert.equal(usage.outputTokens, 1315);
  assert.equal(usage.cacheWriteTokens, 161784);
  assert.equal(extractUsage({}), null);
});

test("usageCostUsd facture le cache séparément du plein tarif", () => {
  const pricing = {
    inputPerMillion: 3,
    outputPerMillion: 15,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75
  };
  const cost = usageCostUsd(
    { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 500_000, cacheWriteTokens: 0 },
    pricing
  );
  // 500k plein tarif (1,50 $) + 500k en lecture de cache (0,15 $)
  assert.ok(Math.abs(cost - 1.65) < 1e-9);
  assert.equal(usageCostUsd(null, pricing), null);
});

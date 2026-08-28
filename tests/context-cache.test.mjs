import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildContextCache, markCompacted, readContextCache } from "../src/context-cache.mjs";
import { tokenize } from "../src/tokenize.mjs";

test("cache scanne rules alwaysApply, skills et MCP", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-context-"));
  await mkdir(path.join(root, ".cursor", "rules"), { recursive: true });
  await mkdir(path.join(root, ".cursor", "skills", "demo"), { recursive: true });
  await writeFile(
    path.join(root, ".cursor", "rules", "always.mdc"),
    "---\nalwaysApply: true\n---\nToujours répondre clairement."
  );
  await writeFile(
    path.join(root, ".cursor", "rules", "manual.mdc"),
    "---\nalwaysApply: false\n---\nNe pas inclure."
  );
  await writeFile(
    path.join(root, ".cursor", "skills", "demo", "SKILL.md"),
    "---\nname: demo\ndescription: Compétence de démonstration.\n---\nCorps ignoré ".repeat(100)
  );
  await writeFile(
    path.join(root, ".cursor", "mcp.json"),
    JSON.stringify({ mcpServers: { warehouse: { command: "node", args: ["server.js"] } } })
  );
  const cache = await buildContextCache(root, "claude-4.6-sonnet", {
    skillRoots: [path.join(root, ".cursor", "skills")]
  });
  assert.equal(cache.layers.rulesAlwaysOn.files.length, 1);
  assert.ok(cache.layers.rulesAlwaysOn.tokens > 0);
  assert.ok(cache.layers.skillsCatalog.skills.includes("demo"));
  assert.equal(
    cache.layers.skillsCatalog.tokens,
    tokenize("demo: Compétence de démonstration.", "claude-4.6-sonnet").tokens
  );
  assert.ok(cache.layers.mcpTools.tokens > 0);
  assert.deepEqual(cache.layers.mcpTools.servers, ["warehouse"]);
  const persisted = JSON.parse(
    await readFile(path.join(root, ".cursor", "prompt-cost-preflight", "context-cache.json"), "utf8")
  );
  assert.equal(persisted.sourceHash, cache.sourceHash);
  const cacheFiles = await readdir(path.join(root, ".cursor", "prompt-cost-preflight"));
  assert.deepEqual(cacheFiles, ["context-cache.json"]);
});

test("preCompact persiste le facteur de réduction", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-compact-"));
  await buildContextCache(root);
  await markCompacted(root, 0.4);
  const cache = await readContextCache(root);
  assert.equal(cache.compaction.factor, 0.4);
  assert.ok(cache.compaction.markedAt);
});

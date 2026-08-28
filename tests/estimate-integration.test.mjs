import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildContextCache } from "../src/context-cache.mjs";
import { estimatePrompt } from "../src/estimate.mjs";
import { loadConfig } from "../src/config.mjs";
import { writeCalibration } from "../src/calibration/store.mjs";

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-estimate-"));
  await mkdir(path.join(root, ".cursor", "rules"), { recursive: true });
  await mkdir(path.join(root, ".cursor", "skills", "demo"), { recursive: true });
  await writeFile(
    path.join(root, ".cursor", "rules", "always.mdc"),
    "---\nalwaysApply: true\n---\nRègle persistante."
  );
  await writeFile(
    path.join(root, ".cursor", "skills", "demo", "SKILL.md"),
    "---\nname: demo\ndescription: Sait tester les estimations.\n---\nCorps."
  );
  await writeFile(
    path.join(root, ".cursor", "mcp.json"),
    JSON.stringify({ mcpServers: { demo: { command: "demo", tools: ["query"] } } })
  );
  const attachment = path.join(root, "attachment.txt");
  const transcript = path.join(root, "transcript.jsonl");
  await writeFile(attachment, "Contenu de pièce jointe.");
  await writeFile(transcript, '{"role":"user","text":"Historique de conversation."}\n');
  await writeFile(
    path.join(root, ".cursor", "prompt-cost-preflight.json"),
    JSON.stringify({
      baselineOverheadTokens: 123,
      warnThresholdUsd: 9,
      learning: { minSamplesBeforeApply: 5 }
    })
  );
  await buildContextCache(root, "claude-4.6-sonnet", {
    skillRoots: [path.join(root, ".cursor", "skills")]
  });
  return { root, attachment, transcript };
}

test("config fusionne defaults et override workspace", async () => {
  const { root } = await fixture();
  const config = await loadConfig(root);
  assert.equal(config.baselineOverheadTokens, 123);
  assert.equal(config.mode, "block");
  assert.equal(config.learning.emaAlpha, 0.15);
  assert.equal(config.learning.minSamplesBeforeApply, 5);
});

test("estimate décompose toutes les couches et conserve les totaux", async () => {
  const { root, attachment, transcript } = await fixture();
  const result = await estimatePrompt(
    {
      prompt: "Implémente le test",
      model: "claude-4.6-sonnet",
      attachments: [attachment],
      transcript_path: transcript
    },
    { workspaceRoot: root }
  );
  assert.ok(result.promptTokens > 0);
  assert.ok(result.layers.attachments > 0);
  assert.ok(result.layers.rules > 0);
  assert.ok(result.layers.skills > 0);
  assert.ok(result.layers.mcp > 0);
  assert.ok(result.layers.history > 0);
  assert.equal(result.layers.baseline, 123);
  assert.equal(
    result.contextTokens,
    Object.values(result.layers).reduce((sum, value) => sum + value, 0)
  );
  assert.equal(result.inputTokens, result.promptTokens + result.contextTokens);
});

test("le coût calibré s'applique dès minSamples et sert au seuil", async () => {
  const { root } = await fixture();
  await writeFile(
    path.join(root, ".cursor", "prompt-cost-preflight.json"),
    JSON.stringify({
      baselineOverheadTokens: 123,
      warnThresholdUsd: 0.01,
      learning: { minSamplesBeforeApply: 2 }
    })
  );
  await writeCalibration(root, {
    version: 1,
    factors: { "claude-4.6-sonnet:inputTotal": { factor: 10, samples: 2 } }
  });
  const result = await estimatePrompt(
    { prompt: "Bonjour", model: "claude-4.6-sonnet" },
    { workspaceRoot: root }
  );
  assert.equal(result.calibration.inputFactor, 10);
  assert.equal(result.inputTokens, Math.round(result.rawInputTokens * 10));
  assert.ok(result.costs.totalMaxUsd > result.rawInputTokens / 1_000_000);
});

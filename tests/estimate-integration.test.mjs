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

test("calibration ne s'applique qu'après minSamples", async () => {
  const { root } = await fixture();
  const key = "claude-4.6-sonnet:inputTotal";
  await writeCalibration(root, {
    version: 1,
    factors: { [key]: { factor: 1.5, samples: 4 } }
  });
  const cold = await estimatePrompt(
    { prompt: "Bonjour", model: "claude-4.6-sonnet" },
    { workspaceRoot: root }
  );
  assert.equal(cold.calibration.inputFactor, 1);
  await writeCalibration(root, {
    version: 1,
    factors: { [key]: { factor: 1.5, samples: 5 } }
  });
  const warm = await estimatePrompt(
    { prompt: "Bonjour", model: "claude-4.6-sonnet" },
    { workspaceRoot: root }
  );
  assert.equal(warm.calibration.inputFactor, 1.5);
  assert.equal(warm.inputTokens, Math.round((warm.promptTokens + warm.contextTokens) * 1.5));
});

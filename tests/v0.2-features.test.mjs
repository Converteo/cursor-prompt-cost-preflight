import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mergeCalibrations } from "../src/calibration/reset.mjs";
import { sumSubagentUsage } from "../src/calibration/store.mjs";
import { composerModeFactor, estimateOutputRange } from "../src/output-heuristics.mjs";
import { readTranscript } from "../src/transcript.mjs";

test("composerModeFactor applique les facteurs par mode", () => {
  assert.equal(composerModeFactor("agent", { agent: 1.5, default: 1 }), 1.5);
  assert.equal(composerModeFactor("unknown", { default: 1.1 }), 1.1);
});

test("estimateOutputRange augmente en mode agent", () => {
  const chat = estimateOutputRange("Question", {
    composerMode: "chat",
    composerModeFactors: { agent: 1.5, chat: 1, default: 1 }
  });
  const agent = estimateOutputRange("Question", {
    composerMode: "agent",
    composerModeFactors: { agent: 1.5, chat: 1, default: 1 }
  });
  assert.ok(agent.max > chat.max);
});

test("mergeCalibrations préfère le facteur avec plus d'échantillons", () => {
  const merged = mergeCalibrations(
    { factors: { "auto:inputTotal": { factor: 2, samples: 1 } } },
    { factors: { "auto:inputTotal": { factor: 12, samples: 8 } } }
  );
  assert.equal(merged.factors["auto:inputTotal"].factor, 12);
});

test("readTranscript repasse en reparse après compaction", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-compact-"));
  const file = path.join(root, "transcript.jsonl");
  await writeFile(file, '{"role":"user","text":"bonjour monde"}\n');
  const factorOnly = await readTranscript(file, "gpt-5.2", {
    reductionFactor: 0.35,
    postCompactionStrategy: "factor",
    compaction: {}
  });
  const reparse = await readTranscript(file, "gpt-5.2", {
    reductionFactor: 0.35,
    postCompactionStrategy: "reparse",
    compaction: { markedAt: "2026-01-01T00:00:00Z", transcriptMtime: 0 }
  });
  assert.ok(reparse.tokens > factorOnly.tokens);
  assert.equal(reparse.reparseApplied, true);
});

test("sumSubagentUsage agrège les sous-agents", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-subagent-"));
  await mkdir(path.join(root, ".cursor", "prompt-cost-preflight"), { recursive: true });
  const log = path.join(root, ".cursor", "prompt-cost-preflight", "subagent-usage.jsonl");
  await writeFile(
    log,
    [
      JSON.stringify({
        generationId: "g1",
        inputTokens: 1000,
        outputTokens: 200,
        cacheReadTokens: 0,
        cacheWriteTokens: 0
      }),
      JSON.stringify({
        generationId: "g2",
        inputTokens: 500,
        outputTokens: 100,
        cacheReadTokens: 0,
        cacheWriteTokens: 0
      })
    ].join("\n") + "\n"
  );
  const total = await sumSubagentUsage(root, { generationId: "g1" });
  assert.equal(total.inputTokens, 1000);
  assert.equal(total.count, 1);
});

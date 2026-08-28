import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { tokenize } from "../src/tokenize.mjs";
import { calculateCosts, lookupPricing } from "../src/pricing.mjs";
import { readAttachments } from "../src/read-attachments.mjs";
import { readTranscript } from "../src/transcript.mjs";
import { estimateOutputRange } from "../src/output-heuristics.mjs";
import { aggregateOverhead } from "../src/overhead.mjs";
import { formatMessage } from "../src/format-message.mjs";

test("tokenize retourne un comptage stable et positif", () => {
  const first = tokenize("Bonjour Cursor", "claude-4.6-sonnet");
  const second = tokenize("Bonjour Cursor", "claude-4.6-sonnet");
  assert.equal(first.tokens, second.tokens);
  assert.ok(first.tokens > 0);
  assert.equal(first.encoding, "cl100k_base");
  assert.equal(first.confidence, "estimated");
  const fallback = tokenize("abc", "modèle-inconnu");
  assert.equal(fallback.encoding, "cl100k_base");
  assert.equal(fallback.confidence, "approx");
});

test("pricing trouve un modèle exact et un fallback", async () => {
  const exact = await lookupPricing("claude-4.6-sonnet");
  assert.equal(exact.confidence, "exact");
  assert.equal(exact.pricing.inputPerMillion, 3);
  const unknown = await lookupPricing("modele-inconnu");
  assert.equal(unknown.confidence, "fallback");
  assert.ok(unknown.warning);
});

test("pricing reconnaît un slug flou et calcule input/output/cache", async () => {
  const fuzzy = await lookupPricing("cursor/claude-4.6-sonnet-thinking");
  assert.equal(fuzzy.confidence, "fuzzy");
  const costs = calculateCosts(
    1_000_000,
    100_000,
    200_000,
    {
      inputPerMillion: 2,
      outputPerMillion: 10,
      cacheReadPerMillion: 0.2,
      cacheWritePerMillion: 2,
      cursorTokenRatePerMillion: 0.25
    },
    false,
    500_000,
    100_000
  );
  assert.equal(costs.inputUsd, 2);
  assert.equal(costs.cacheReadUsd, 0.1);
  assert.equal(costs.cacheWriteUsd, 0.2);
  assert.equal(costs.outputMinUsd, 1);
  assert.ok(Math.abs(costs.totalMaxUsd - 4.3) < Number.EPSILON * 10);
});

test("attachments ignore les gros fichiers et comptent les binaires au forfait", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-attachments-"));
  await writeFile(path.join(root, "small.txt"), "texte utile");
  await writeFile(path.join(root, "large.txt"), "x".repeat(100));
  await writeFile(path.join(root, "image.png"), "not really an image");
  const result = await readAttachments(["small.txt", "large.txt", "image.png", "absent.txt"], {
    workspaceRoot: root,
    maxAttachmentBytes: 20,
    binaryAttachmentTokens: 1500
  });
  assert.equal(result.files.length, 2);
  assert.equal(result.skipped.length, 2);
  assert.deepEqual(
    result.skipped.map(({ reason }) => reason).sort(),
    ["too-large", "unreadable"]
  );
  assert.ok(result.attachmentTokens > 1500);
});

test("transcript absent ou vide est géré", async () => {
  const missing = await readTranscript("fichier-qui-n-existe-pas");
  assert.deepEqual(missing, { tokens: 0, rawTokens: 0, available: false });
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-transcript-empty-"));
  const file = path.join(root, "empty.jsonl");
  await writeFile(file, "");
  const empty = await readTranscript(file);
  assert.equal(empty.available, true);
  assert.equal(empty.tokens, 0);
});

test("transcript est tokenisé quand il existe", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-transcript-"));
  const file = path.join(root, "transcript.jsonl");
  await writeFile(file, '{"role":"user","text":"bonjour"}\n');
  const result = await readTranscript(file, "gpt-5.2", 0.5);
  assert.equal(result.available, true);
  assert.equal(result.tokens, Math.round(result.rawTokens * 0.5));
});

test("heuristiques reconnaissent une implémentation", () => {
  const result = estimateOutputRange("Implémente cette fonctionnalité");
  assert.equal(result.taskType, "implementation");
  assert.equal(result.min, 1500);
});

test("heuristiques couvrent FR/EN, analyse repo et thinking", () => {
  assert.equal(estimateOutputRange("Comment faire ceci ?").taskType, "short-question");
  assert.equal(estimateOutputRange("How does it work?").taskType, "short-question");
  assert.equal(estimateOutputRange("Refactor this module").taskType, "implementation");
  assert.equal(
    estimateOutputRange("Analyse tout le repo").taskType,
    "repository-analysis"
  );
  const normal = estimateOutputRange("Question quelconque");
  const thinking = estimateOutputRange("Question quelconque", { thinking: true });
  assert.ok(thinking.min > normal.min);
  assert.ok(thinking.max > normal.max);
});

test("overhead additionne baseline et chaque couche", () => {
  const result = aggregateOverhead({
    rulesTokens: 1,
    skillsTokens: 2,
    mcpTokens: 3,
    transcriptTokens: 4,
    baselineTokens: 5,
    attachmentTokens: 6
  });
  assert.equal(result.total, 21);
  assert.deepEqual(result.layers, {
    attachments: 6,
    rules: 1,
    skills: 2,
    mcp: 3,
    history: 4,
    baseline: 5
  });
});

test("message français contient la décomposition", () => {
  const message = formatMessage({
    modelId: "test",
    promptTokens: 10,
    contextTokens: 20,
    inputTokens: 30,
    layers: { attachments: 1, rules: 2, skills: 3, mcp: 4, history: 5, baseline: 5 },
    output: { min: 100, max: 200 },
    costs: { inputUsd: 0.001, outputMinUsd: 0.002, outputMaxUsd: 0.004, totalMinUsd: 0.003, totalMaxUsd: 0.005 },
    pricing: {},
    stats: { samples: 0 },
    config: { warnThresholdUsd: 0.5 }
  });
  assert.match(message, /Prompt saisi/);
  assert.match(message, /Contexte Cursor/);
  assert.match(message, /calibration en attente/);
});

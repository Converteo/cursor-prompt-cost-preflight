import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { updateEma, updateCalibration, factorFor } from "../src/calibration/ema.mjs";
import { matchPrediction } from "../src/calibration/matcher.mjs";
import { computeStats } from "../src/calibration/stats.mjs";
import {
  appendJsonl,
  appendPrediction,
  latestPending,
  readJsonl,
  resolvePrediction,
  rotateJsonl
} from "../src/calibration/store.mjs";

test("EMA applique alpha et clamp", () => {
  const result = updateEma(1, 100, 200, { alpha: 0.15, maxFactor: 2 });
  assert.equal(result.applied, true);
  assert.equal(result.factor, 1.15);
  const clamped = updateEma(1.9, 100, 500, { alpha: 1, maxFactor: 2 });
  assert.equal(clamped.factor, 2);
});

test("EMA rejette les outliers au-delà de outlierLimit", () => {
  const result = updateEma(1, 100, 501, { outlierLimit: 5 });
  assert.equal(result.applied, false);
  assert.equal(result.reason, "outlier");
  assert.equal(result.factor, 1);
});

test("EMA apprend un biais agent élevé (transcript vs tokens réels)", () => {
  const result = updateEma(1, 50_000, 4_800_000, { alpha: 0.15, maxFactor: 50, outlierLimit: 200 });
  assert.equal(result.applied, true);
  assert.ok(result.factor > 10);
  assert.ok(result.factor <= 50);
});

test("EMA borne aussi le facteur minimum à 0,5", () => {
  const result = updateEma(0.6, 100, 20, { alpha: 1, minFactor: 0.5 });
  assert.equal(result.applied, true);
  assert.equal(result.factor, 0.5);
});

test("cold start attend le nombre d'échantillons demandé", () => {
  let calibration = {};
  calibration = updateCalibration(calibration, "model:inputTotal", 100, 120).calibration;
  assert.equal(factorFor(calibration, "model:inputTotal", 2), 1);
  calibration = updateCalibration(calibration, "model:inputTotal", 100, 120).calibration;
  assert.notEqual(factorFor(calibration, "model:inputTotal", 2), 1);
});

test("factorFor replie sur un autre modèle du même type de facteur", () => {
  const calibration = {
    factors: {
      "auto-smart:inputTotal": { factor: 12, samples: 3 }
    }
  };
  assert.equal(factorFor(calibration, "claude-4.6-sonnet:inputTotal", 2), 12);
});

test("matcher préfère generation_id puis timestamp ±30s", () => {
  const predictions = [
    { id: "a", generationId: "one", timestamp: "2026-01-01T00:00:00.000Z" },
    { id: "b", generationId: "two", timestamp: "2026-01-01T00:00:20.000Z" }
  ];
  assert.equal(matchPrediction(predictions, { generationId: "two" }).id, "b");
  assert.equal(
    matchPrediction(predictions, { timestamp: "2026-01-01T00:00:02.000Z" }).id,
    "a"
  );
  assert.equal(
    matchPrediction(predictions, { timestamp: "2026-01-01T00:02:00.000Z" }),
    null
  );
});

test("stats calcule MAE et couverture output", () => {
  const stats = computeStats([
    { predictedInputTokens: 90, actualInputTokens: 100, outputMin: 10, outputMax: 20, actualOutputTokens: 15 },
    { predictedInputTokens: 110, actualInputTokens: 100, outputMin: 10, outputMax: 20, actualOutputTokens: 30 }
  ]);
  assert.equal(Math.round(stats.inputMaePercent), 10);
  assert.equal(stats.outputInRangePercent, 50);
});

test("stats ne considère que les 20 dernières résolutions", () => {
  const oldWrong = {
    predictedInputTokens: 0,
    actualInputTokens: 100,
    outputMin: 10,
    outputMax: 20,
    actualOutputTokens: 30
  };
  const correct = {
    predictedInputTokens: 100,
    actualInputTokens: 100,
    outputMin: 10,
    outputMax: 20,
    actualOutputTokens: 15
  };
  const stats = computeStats([oldWrong, ...Array.from({ length: 20 }, () => correct)], 20);
  assert.equal(stats.samples, 20);
  assert.equal(stats.inputMaePercent, 0);
  assert.equal(stats.outputInRangePercent, 100);
});

test("store écrit pending, résout et applique retainDays", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pcp-store-"));
  await appendPrediction(root, {
    id: "pending",
    timestamp: new Date().toISOString(),
    predictedInputTokens: 10
  });
  assert.equal((await latestPending(root)).id, "pending");
  await resolvePrediction(root, "pending", { actualInputTokens: 12 });
  assert.equal(await latestPending(root), null);

  await appendJsonl(root, "events.jsonl", {
    id: "old",
    timestamp: "2000-01-01T00:00:00.000Z"
  });
  await appendJsonl(root, "events.jsonl", {
    id: "new",
    timestamp: new Date().toISOString()
  });
  await rotateJsonl(root, "events.jsonl", 30);
  assert.deepEqual((await readJsonl(root, "events.jsonl")).map(({ id }) => id), ["new"]);
});

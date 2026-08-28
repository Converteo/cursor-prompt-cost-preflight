import test from "node:test";
import assert from "node:assert/strict";
import { isAutoModel, computeAutoRange, rankModelsByCost } from "../src/auto-pricing.mjs";

test("isAutoModel détecte auto et auto-smart", () => {
  assert.equal(isAutoModel("auto"), true);
  assert.equal(isAutoModel("auto-smart"), true);
  assert.equal(isAutoModel("claude-4.6-sonnet"), false);
});

test("computeAutoRange retourne min et max sur le pool Auto", async () => {
  const config = {
    autoRoutedModels: ["composer-2.5", "claude-4.6-opus"]
  };
  const output = { min: 500, max: 3000 };
  const range = await computeAutoRange(100_000, output, config);
  assert.ok(range.totalMinUsd < range.totalMaxUsd);
  assert.equal(range.minModel, "composer-2.5");
  assert.equal(range.maxModel, "claude-4.6-opus");
});

test("rankModelsByCost filtre sous le seuil", async () => {
  const ranked = await rankModelsByCost(
    10_000,
    { min: 200, max: 800 },
    { limit: 5, warnThresholdUsd: 1 }
  );
  assert.ok(ranked.length > 0);
  assert.ok(ranked.every((item) => item.totalMaxUsd <= 1));
});

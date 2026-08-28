import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { handleCostCommand } from "../src/chat-command.mjs";

test("ignore un prompt utilisateur ordinaire", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  assert.deepEqual(await handleCostCommand("Explique ce code", workspace), {
    handled: false
  });
});

test("!cost 0.25 configure le seuil sans appel au modèle", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  const result = await handleCostCommand("!cost 0.25", workspace);
  assert.equal(result.handled, true);
  assert.match(result.message, /0,25 \$/);
  const config = JSON.parse(
    await readFile(path.join(workspace, ".cursor", "prompt-cost-preflight.json"), "utf8")
  );
  assert.equal(config.mode, "block");
  assert.equal(config.warnThresholdUsd, 0.25);
});

test("!cost accepte virgule, status, on et off", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  await handleCostCommand("!cost 0,30", workspace);
  assert.match((await handleCostCommand("!cost status", workspace)).message, /0,30 \$/);
  assert.match((await handleCostCommand("!cost off", workspace)).message, /désactivé/);
  assert.match((await handleCostCommand("!cost on", workspace)).message, /activé/);
});

test("!cost status affiche les facteurs EMA et le nombre de tours", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  const { writeCalibration } = await import("../src/calibration/store.mjs");
  await writeCalibration(workspace, {
    version: 1,
    factors: { "auto-smart:inputTotal": { factor: 12.3, samples: 8 } }
  });
  const result = await handleCostCommand("!cost status", workspace);
  assert.match(result.message, /Seuil actuel/);
  assert.match(result.message, /auto-smart:inputTotal/);
  assert.match(result.message, /12,3/);
  assert.match(result.message, /8 tours/);
});

test("une valeur invalide affiche l'aide sans modifier le seuil", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  const result = await handleCostCommand("!cost beaucoup", workspace);
  assert.equal(result.handled, true);
  assert.match(result.message, /Seuil invalide/);
});

test("!cost reset et factor", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  const { writeCalibration } = await import("../src/calibration/store.mjs");
  await writeCalibration(workspace, {
    version: 1,
    factors: { "auto:inputTotal": { factor: 5, samples: 3 } }
  });
  assert.match((await handleCostCommand("!cost factor", workspace)).message, /auto:inputTotal/);
  assert.match((await handleCostCommand("!cost reset", workspace)).message, /réinitialis/);
});

test("!cost attachments met à jour la limite", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  const result = await handleCostCommand("!cost attachments 2mb", workspace);
  assert.match(result.message, /octets/);
  const config = JSON.parse(
    await readFile(path.join(workspace, ".cursor", "prompt-cost-preflight.json"), "utf8")
  );
  assert.equal(config.maxAttachmentBytes, 2 * 1024 * 1024);
});

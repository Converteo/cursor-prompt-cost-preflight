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

test("une valeur invalide affiche l'aide sans modifier le seuil", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-"));
  const result = await handleCostCommand("!cost beaucoup", workspace);
  assert.equal(result.handled, true);
  assert.match(result.message, /Seuil invalide/);
});

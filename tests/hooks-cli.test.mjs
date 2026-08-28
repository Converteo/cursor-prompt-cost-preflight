import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function run(script, stdin, cwd = root, args = []) {
  return spawnSync(process.execPath, [path.join(root, "scripts", script), ...args], {
    cwd,
    input: stdin,
    encoding: "utf8",
    timeout: 15_000,
    // Les tests provoquent volontairement des erreurs ; ne pas polluer le journal réel.
    env: { ...process.env, PREFLIGHT_SILENCE_ERRORS: "1" }
  });
}

test("beforeSubmitPrompt est fail-open sur stdin invalide", () => {
  const result = run("before-submit-prompt.mjs", "{invalide");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { continue: true });
});

test("tous les autres hooks tolèrent un stdin invalide", () => {
  for (const script of [
    "session-start.mjs",
    "after-agent-response.mjs",
    "pre-compact.mjs",
    "subagent-stop.mjs",
    "stop.mjs"
  ]) {
    const result = run(script, "{invalide");
    assert.equal(result.status, 0, `${script}: ${result.stderr}`);
    assert.doesNotThrow(() => JSON.parse(result.stdout), script);
  }
});

test("beforeSubmitPrompt valide continue toujours en mode info", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-hook-"));
  const result = run(
    "before-submit-prompt.mjs",
    JSON.stringify({
      prompt: "Bonjour",
      model: "claude-4.6-sonnet",
      workspace_roots: [workspace]
    })
  );
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.continue, true);
  assert.match(output.user_message, /Estimation preflight/);
});

test("beforeSubmitPrompt bloque au-dessus du seuil et affiche la marche à suivre", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-block-"));
  await mkdir(path.join(workspace, ".cursor"), { recursive: true });
  await writeFile(
    path.join(workspace, ".cursor", "prompt-cost-preflight.json"),
    JSON.stringify({ mode: "block", warnThresholdUsd: 0, forceKeyword: "!force" })
  );
  const result = run(
    "before-submit-prompt.mjs",
    JSON.stringify({
      prompt: "Analyse ce projet",
      model: "claude-4.6-sonnet",
      workspace_roots: [workspace]
    })
  );
  const output = JSON.parse(result.stdout);
  assert.equal(output.continue, false);
  assert.match(output.user_message, /Envoi bloqué/);
  assert.match(output.user_message, /!force/);
});

test("le mot-clé !force contourne ponctuellement le blocage", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-force-"));
  await mkdir(path.join(workspace, ".cursor"), { recursive: true });
  await writeFile(
    path.join(workspace, ".cursor", "prompt-cost-preflight.json"),
    JSON.stringify({ mode: "block", warnThresholdUsd: 0, forceKeyword: "!force" })
  );
  const result = run(
    "before-submit-prompt.mjs",
    JSON.stringify({
      prompt: "Analyse ce projet !force",
      model: "claude-4.6-sonnet",
      workspace_roots: [workspace]
    })
  );
  assert.equal(JSON.parse(result.stdout).continue, true);
});

test("la commande threshold configure facilement le seuil du projet", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-threshold-"));
  const result = run("set-threshold.mjs", "", workspace, ["0,25"]);
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(
    await readFile(path.join(workspace, ".cursor", "prompt-cost-preflight.json"), "utf8")
  );
  assert.equal(config.mode, "block");
  assert.equal(config.warnThresholdUsd, 0.25);
  assert.equal(config.forceKeyword, "!force");
});

test("!cost status est intercepté et affiché sans lancer l'agent", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-chat-hook-"));
  const result = run(
    "before-submit-prompt.mjs",
    JSON.stringify({ prompt: "!cost status", workspace_roots: [workspace] })
  );
  const output = JSON.parse(result.stdout);
  assert.equal(output.continue, false);
  assert.match(output.user_message, /Seuil actuel/);
  await assert.rejects(
    readFile(path.join(workspace, ".cursor", "prompt-cost-preflight", "predictions.jsonl"))
  );
});

test("CLI estime un prompt et un modèle", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-cli-"));
  const result = run("cli-estimate.mjs", "", workspace, [
    "--prompt",
    "Implémente un test",
    "--model",
    "claude-4.6-sonnet"
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Estimation preflight/);
  assert.match(result.stdout, /claude-4\.6-sonnet/);
});

test("cycle hooks écrit prédiction, observation et résolution", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pcp-cycle-"));
  const common = {
    workspace_roots: [workspace],
    generation_id: "generation-test",
    conversation_id: "conversation-test"
  };
  assert.equal(
    run(
      "before-submit-prompt.mjs",
      JSON.stringify({ ...common, prompt: "Bonjour", model: "claude-4.6-sonnet" })
    ).status,
    0
  );
  assert.equal(
    run(
      "after-agent-response.mjs",
      JSON.stringify({ ...common, response: "Réponse observée." })
    ).status,
    0
  );
  assert.equal(run("stop.mjs", JSON.stringify(common)).status, 0);
  const directory = path.join(workspace, ".cursor", "prompt-cost-preflight");
  const predictions = await readFile(path.join(directory, "predictions.jsonl"), "utf8");
  const observations = await readFile(
    path.join(directory, "response-observations.jsonl"),
    "utf8"
  );
  const resolutions = await readFile(path.join(directory, "resolutions.jsonl"), "utf8");
  assert.match(predictions, /generation-test/);
  assert.match(observations, /outputTokens/);
  assert.match(resolutions, /"source":"response"/);
});

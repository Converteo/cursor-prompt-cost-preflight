import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const rawValue = process.argv[2]?.replace(",", ".");
const threshold = Number(rawValue);

if (!Number.isFinite(threshold) || threshold < 0) {
  process.stderr.write(
    "Usage : npm run threshold -- <montant USD>\nExemple : npm run threshold -- 0.25\n"
  );
  process.exitCode = 1;
} else {
  const workspaceRoot = process.cwd();
  const cursorDirectory = path.join(workspaceRoot, ".cursor");
  const target = path.join(cursorDirectory, "prompt-cost-preflight.json");
  let current = {};
  try {
    current = JSON.parse(await readFile(target, "utf8"));
  } catch {
    // Le fichier sera créé avec les options minimales.
  }
  const updated = {
    ...current,
    mode: "block",
    warnThresholdUsd: threshold,
    forceKeyword: current.forceKeyword ?? "!force"
  };
  await mkdir(cursorDirectory, { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
  await rename(temporary, target);
  process.stdout.write(
    `Seuil Prompt Cost Preflight : ${threshold.toFixed(2)} $ (mode block, bypass ${updated.forceKeyword}).\n`
  );
}

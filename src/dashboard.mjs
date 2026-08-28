import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataDirectory } from "./config.mjs";
import { readJsonl } from "./calibration/store.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function groupByDay(resolutions) {
  const map = new Map();
  for (const item of resolutions) {
    const day = (item.timestamp ?? "").slice(0, 10);
    if (!day) continue;
    map.set(day, (map.get(day) ?? 0) + (item.actualCostUsd ?? 0));
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export async function generateDashboard(workspaceRoot) {
  const resolutions = await readJsonl(workspaceRoot, "resolutions.jsonl");
  let stats = {};
  try {
    stats = JSON.parse(await readFile(path.join(dataDirectory(workspaceRoot), "stats.json"), "utf8"));
  } catch {
    // stats absent
  }
  const byDay = groupByDay(resolutions);
  const maxCost = Math.max(...byDay.map(([, cost]) => cost), 0.01);
  const bars = byDay
    .map(([day, cost]) => {
      const height = Math.round((cost / maxCost) * 120);
      return `<div class="bar"><div class="fill" style="height:${height}px"></div><span>${escapeHtml(day.slice(5))}</span><em>${cost.toFixed(2)} $</em></div>`;
    })
    .join("\n");
  const rows = resolutions
    .slice(-30)
    .reverse()
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.timestamp?.slice(0, 19))}</td><td>${escapeHtml(item.modelId)}</td><td>${item.predictedInputTokens ?? ""}</td><td>${item.actualInputTokens ?? ""}</td><td>${item.actualCostUsd?.toFixed(3) ?? ""}</td><td>${escapeHtml(item.source)}</td></tr>`
    )
    .join("\n");
  const template = await readFile(path.join(root, "scripts", "dashboard-template.html"), "utf8");
  const html = template
    .replace("{{generatedAt}}", new Date().toISOString())
    .replace("{{samples}}", String(stats.samples ?? resolutions.length))
    .replace("{{inputMae}}", stats.inputMaeRatio == null ? "n/d" : `${Math.round(stats.inputMaeRatio * 100)} %`)
    .replace("{{outputCoverage}}", stats.outputCoverage == null ? "n/d" : `${Math.round(stats.outputCoverage * 100)} %`)
    .replace("{{bars}}", bars || "<p>Aucune donnée</p>")
    .replace("{{rows}}", rows || "<tr><td colspan='6'>Aucune résolution</td></tr>");
  const target = path.join(dataDirectory(workspaceRoot), "dashboard.html");
  await writeFile(target, html, "utf8");
  return target;
}

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pricingPath = path.join(root, "config", "model-pricing.json");
const docsUrl = "https://cursor.com/docs/models-and-pricing.md";

function parsePricingMarkdown(markdown) {
  const prices = {};
  const lines = markdown.split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\|\s*`([^`]+)`\s*\|\s*\$?([\d.]+)\s*\|\s*\$?([\d.]+)/);
    if (!match) continue;
    const slug = match[1].toLowerCase().replace(/\s+/g, "-");
    prices[slug] = {
      provider: "cursor",
      inputPerMillion: Number(match[2]),
      outputPerMillion: Number(match[3]),
      cacheReadPerMillion: Number(match[2]) * 0.1,
      cacheWritePerMillion: Number(match[2]) * 1.25,
      cursorTokenRatePerMillion: 0.25
    };
  }
  return prices;
}

const dryRun = process.argv.includes("--dry-run");
let markdown;
try {
  const response = await fetch(docsUrl);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  markdown = await response.text();
} catch (error) {
  console.error(`Impossible de récupérer ${docsUrl}: ${error.message}`);
  process.exit(1);
}

const parsed = parsePricingMarkdown(markdown);
if (!Object.keys(parsed).length) {
  console.error("Aucun tarif extrait — la page Cursor a peut-être changé de format.");
  process.exit(1);
}

const current = JSON.parse(await readFile(pricingPath, "utf8"));
const merged = { ...current, ...parsed };
if (!merged.auto) {
  merged.auto = {
    provider: "cursor",
    inputPerMillion: 3,
    outputPerMillion: 15,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75,
    cursorTokenRatePerMillion: 0.25,
    routed: true
  };
}

if (dryRun) {
  console.log(JSON.stringify({ added: Object.keys(parsed).length, keys: Object.keys(parsed) }, null, 2));
} else {
  await writeFile(pricingPath, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  console.log(`Mis à jour ${pricingPath} (${Object.keys(parsed).length} entrées parsées).`);
}

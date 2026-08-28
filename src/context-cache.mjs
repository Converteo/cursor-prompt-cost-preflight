import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { dataDirectory } from "./config.mjs";
import { tokenize } from "./tokenize.mjs";

async function walk(directory, predicate, output = []) {
  try {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(fullPath, predicate, output);
      else if (predicate(fullPath)) output.push(fullPath);
    }
  } catch {
    // Une source absente ne doit jamais interrompre le hook.
  }
  return output;
}

async function sourceRecord(file) {
  const info = await stat(file);
  return `${file}:${info.mtimeMs}:${info.size}`;
}

function frontmatter(content) {
  const match = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  return match?.[1] ?? "";
}

function field(content, name) {
  const match = frontmatter(content).match(new RegExp(`^${name}:\\s*(.+)$`, "mi"));
  if (!match) return "";
  const value = match[1].trim();
  if (value === ">" || value === "|") {
    const lines = frontmatter(content).split(/\r?\n/);
    const index = lines.findIndex((line) => line.match(new RegExp(`^${name}:`)));
    return lines.slice(index + 1).filter((line) => /^\s+/.test(line)).map((line) => line.trim()).join(" ");
  }
  return value.replace(/^["']|["']$/g, "");
}

export async function buildContextCache(workspaceRoot, modelId = "", options = {}) {
  const ruleFiles = await walk(path.join(workspaceRoot, ".cursor", "rules"), (file) => file.endsWith(".mdc"));
  const skillRoots = options.skillRoots ?? [
    path.join(workspaceRoot, ".cursor", "skills"),
    path.join(os.homedir(), ".cursor", "skills")
  ];
  const skillFiles = [];
  for (const root of skillRoots) await walk(root, (file) => path.basename(file) === "SKILL.md", skillFiles);

  const rules = [];
  for (const file of ruleFiles) {
    const content = await readFile(file, "utf8");
    if (/^alwaysApply:\s*true\s*$/mi.test(frontmatter(content))) rules.push({ file, content });
  }
  const skills = [];
  for (const file of skillFiles) {
    const content = await readFile(file, "utf8");
    const description = field(content, "description");
    if (description) skills.push({ file, name: field(content, "name") || path.dirname(file), description });
  }

  const mcpFiles = [
    path.join(workspaceRoot, ".cursor", "mcp.json"),
    path.join(workspaceRoot, "mcp.json")
  ];
  const mcp = [];
  for (const file of mcpFiles) {
    try {
      const value = JSON.parse(await readFile(file, "utf8"));
      mcp.push({ file, value });
    } catch {
      // Fichier absent ou invalide : ignorer.
    }
  }

  const ruleText = rules.map(({ content }) => content).join("\n");
  const skillText = skills.map(({ name, description }) => `${name}: ${description}`).join("\n");
  const mcpText = mcp.map(({ value }) => JSON.stringify(value)).join("\n");
  const sources = [...ruleFiles, ...skillFiles, ...mcp.map(({ file }) => file)];
  const signatures = await Promise.all(sources.map(sourceRecord));
  const cache = {
    version: 1,
    computedAt: new Date().toISOString(),
    workspaceRoot,
    sourceHash: crypto.createHash("sha256").update(signatures.sort().join("\n")).digest("hex"),
    layers: {
      rulesAlwaysOn: { tokens: tokenize(ruleText, modelId).tokens, files: rules.map(({ file }) => file) },
      skillsCatalog: { tokens: tokenize(skillText, modelId).tokens, skills: skills.map(({ name }) => name) },
      mcpTools: {
        tokens: tokenize(mcpText, modelId).tokens,
        servers: mcp.flatMap(({ value }) => Object.keys(value.mcpServers ?? value.servers ?? {}))
      }
    },
    compaction: { factor: 1, markedAt: null }
  };
  const directory = dataDirectory(workspaceRoot);
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, "context-cache.json");
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(cache, null, 2)}\n`, "utf8");
  await rename(temporary, target);
  return cache;
}

export async function readContextCache(workspaceRoot) {
  try {
    return JSON.parse(await readFile(path.join(dataDirectory(workspaceRoot), "context-cache.json"), "utf8"));
  } catch {
    return buildContextCache(workspaceRoot);
  }
}

export async function markCompacted(workspaceRoot, factor = 0.35, { transcriptPath = null, transcriptMtime = null } = {}) {
  const cache = await readContextCache(workspaceRoot);
  cache.compaction = {
    factor,
    markedAt: new Date().toISOString(),
    transcriptPath,
    transcriptMtime
  };
  const directory = dataDirectory(workspaceRoot);
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, "context-cache.json");
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(cache, null, 2)}\n`, "utf8");
  await rename(temporary, target);
  return cache;
}

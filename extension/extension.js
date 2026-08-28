const vscode = require("vscode");
const fs = require("fs");
const path = require("path");

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function refreshStatusBar(item, workspaceRoot) {
  const stats = readJson(path.join(workspaceRoot, ".cursor", "prompt-cost-preflight", "stats.json"));
  const config = readJson(path.join(workspaceRoot, ".cursor", "prompt-cost-preflight.json"));
  let last = null;
  try {
    const resolutionsPath = path.join(workspaceRoot, ".cursor", "prompt-cost-preflight", "resolutions.jsonl");
    const lines = fs.readFileSync(resolutionsPath, "utf8").trim().split(/\r?\n/).filter(Boolean);
    last = lines.length ? JSON.parse(lines.at(-1)) : null;
  } catch {
    // Pas encore de résolutions.
  }
  const threshold = config?.warnThresholdUsd ?? 0.5;
  const cost = last?.actualCostUsd != null ? `${last.actualCostUsd.toFixed(2)} $` : "n/d";
  const mae =
    stats?.inputMaeRatio != null ? `±${Math.round(stats.inputMaeRatio * 100)}%` : "…";
  item.text = `$(pulse) Preflight: ${cost} | seuil ${threshold.toFixed(2)} $ | ${mae}`;
  item.tooltip = "Prompt Cost Preflight — dernière résolution locale";
}

function activate(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.show();
  context.subscriptions.push(item);

  const update = () => {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (folder) refreshStatusBar(item, folder);
  };
  update();
  const watcher = vscode.workspace.createFileSystemWatcher("**/.cursor/prompt-cost-preflight/**");
  watcher.onDidChange(update);
  watcher.onDidCreate(update);
  context.subscriptions.push(watcher);
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(update));
}

function deactivate() {}

module.exports = { activate, deactivate };

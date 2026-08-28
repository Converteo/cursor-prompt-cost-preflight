import path from "node:path";
import { fileURLToPath } from "node:url";

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Cursor transmet les racines de workspace sous forme d'URI, par exemple
 * `/C:/Users/x/projet` ou `file:///c%3A/Users/x/projet`. Ces formes cassent les
 * opérations de chemin sous Windows, il faut donc les ramener en chemin natif.
 */
export function normalizeWorkspaceRoot(value, fallback = process.cwd()) {
  if (typeof value !== "string" || !value.trim()) return fallback;
  let candidate = value.trim();
  if (candidate.startsWith("file:")) {
    try {
      candidate = fileURLToPath(candidate);
    } catch {
      candidate = decode(candidate.replace(/^file:\/*/, "/"));
    }
  }
  candidate = decode(candidate);
  const windowsDrive = /^[/\\]+([a-zA-Z]:[/\\].*)$/.exec(candidate);
  if (windowsDrive) candidate = windowsDrive[1];
  return path.normalize(candidate);
}

export function workspaceRootFrom(payload = {}, fallback = process.cwd()) {
  const roots = payload.workspace_roots ?? payload.workspaceRoots;
  const first = Array.isArray(roots) ? roots[0] : roots;
  return normalizeWorkspaceRoot(first ?? payload.workspaceRoot, fallback);
}

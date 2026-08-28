import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { tokenize } from "./tokenize.mjs";

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz",
  ".exe", ".dll", ".so", ".woff", ".woff2", ".ttf", ".mp3", ".mp4", ".mov"
]);

function attachmentPath(value) {
  return typeof value === "string"
    ? value
    : value?.path ?? value?.file_path ?? value?.filePath ?? null;
}

export async function readAttachments(
  attachments = [],
  {
    workspaceRoot = process.cwd(),
    maxAttachmentBytes = 524288,
    binaryAttachmentTokens = 1500,
    modelId = ""
  } = {}
) {
  const files = [];
  const skipped = [];
  let attachmentTokens = 0;
  for (const attachment of attachments) {
    const rawPath = attachmentPath(attachment);
    if (!rawPath) continue;
    const file = path.isAbsolute(rawPath) ? rawPath : path.resolve(workspaceRoot, rawPath);
    try {
      const info = await stat(file);
      if (info.size > maxAttachmentBytes) {
        skipped.push({ path: file, reason: "too-large" });
        continue;
      }
      if (BINARY_EXTENSIONS.has(path.extname(file).toLowerCase())) {
        attachmentTokens += binaryAttachmentTokens;
        files.push({ path: file, tokens: binaryAttachmentTokens, bytes: info.size, reason: "binary-flat-fee" });
        continue;
      }
      const content = await readFile(file, "utf8");
      if (content.includes("\u0000")) {
        attachmentTokens += binaryAttachmentTokens;
        files.push({ path: file, tokens: binaryAttachmentTokens, bytes: info.size, reason: "binary-flat-fee" });
        continue;
      }
      const { tokens } = tokenize(content, modelId);
      attachmentTokens += tokens;
      files.push({ path: file, tokens, bytes: info.size });
    } catch {
      skipped.push({ path: file, reason: "unreadable" });
    }
  }
  return { attachmentTokens, files, skipped };
}

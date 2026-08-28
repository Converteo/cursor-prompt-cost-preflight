import { readFile } from "node:fs/promises";
import { tokenize } from "./tokenize.mjs";

export async function readTranscript(transcriptPath, modelId = "", reductionFactor = 1) {
  if (!transcriptPath) return { tokens: 0, rawTokens: 0, available: false };
  try {
    const content = await readFile(transcriptPath, "utf8");
    const rawTokens = tokenize(content, modelId).tokens;
    return {
      tokens: Math.round(rawTokens * reductionFactor),
      rawTokens,
      available: true
    };
  } catch {
    return { tokens: 0, rawTokens: 0, available: false };
  }
}

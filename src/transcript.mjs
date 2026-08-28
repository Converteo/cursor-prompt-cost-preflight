import { stat } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { tokenize } from "./tokenize.mjs";

export async function readTranscript(
  transcriptPath,
  modelId = "",
  options = {}
) {
  const reductionFactor =
    typeof options === "number" ? options : (options.reductionFactor ?? 1);
  const strategy =
    typeof options === "object" && options !== null
      ? options.postCompactionStrategy ?? "factor"
      : "factor";
  const compaction =
    typeof options === "object" && options !== null ? options.compaction ?? {} : {};

  if (!transcriptPath) return { tokens: 0, rawTokens: 0, available: false };

  try {
    const info = await stat(transcriptPath);
    const content = await readFile(transcriptPath, "utf8");
    const rawTokens = tokenize(content, modelId).tokens;

    let factor = reductionFactor;
    if (
      strategy === "reparse" &&
      compaction.markedAt &&
      compaction.transcriptMtime != null &&
      info.mtimeMs >= compaction.transcriptMtime
    ) {
      factor = 1;
    }

    return {
      tokens: Math.round(rawTokens * factor),
      rawTokens,
      available: true,
      reparseApplied: factor === 1 && reductionFactor !== 1
    };
  } catch {
    return { tokens: 0, rawTokens: 0, available: false };
  }
}

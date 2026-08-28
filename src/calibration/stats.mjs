export function computeStats(resolutions = [], limit = 20) {
  const recent = resolutions.slice(-limit);
  if (!recent.length) return { samples: 0, inputMaePercent: null, outputInRangePercent: null };
  const inputErrors = recent
    .filter((item) => item.actualInputTokens > 0 && item.predictedInputTokens >= 0)
    .map((item) => Math.abs(item.actualInputTokens - item.predictedInputTokens) / item.actualInputTokens);
  const ranges = recent.filter(
    (item) => item.actualOutputTokens >= 0 && item.outputMin >= 0 && item.outputMax >= 0
  );
  return {
    samples: recent.length,
    inputMaePercent: inputErrors.length
      ? (inputErrors.reduce((sum, value) => sum + value, 0) / inputErrors.length) * 100
      : null,
    outputInRangePercent: ranges.length
      ? (ranges.filter((item) => item.actualOutputTokens >= item.outputMin && item.actualOutputTokens <= item.outputMax).length /
          ranges.length) *
        100
      : null
  };
}

export function formatStats(stats, minSamples = 2) {
  if (!stats?.samples) {
    return `Précision : calibration en attente (minimum ${minSamples} exécutions).`;
  }
  const input = stats.inputMaePercent == null ? "n/d" : `±${Math.round(stats.inputMaePercent)} %`;
  const output =
    stats.outputInRangePercent == null ? "n/d" : `${Math.round(stats.outputInRangePercent)} %`;
  return `Précision (${stats.samples} dernières) : input ${input} | output dans fourchette ${output}`;
}

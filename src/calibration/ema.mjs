export function clamp(value, min = 0.5, max = 50) {
  return Math.min(max, Math.max(min, value));
}

export function updateEma(
  oldFactor,
  predicted,
  actual,
  { alpha = 0.15, minFactor = 0.5, maxFactor = 50, outlierLimit = 200 } = {}
) {
  if (!(predicted > 0) || !(actual >= 0)) return { factor: oldFactor, applied: false, reason: "invalid" };
  const ratio = actual / predicted;
  if (ratio > outlierLimit || ratio < 1 / outlierLimit) {
    return { factor: oldFactor, applied: false, reason: "outlier", ratio };
  }
  return {
    factor: clamp(alpha * ratio + (1 - alpha) * oldFactor, minFactor, maxFactor),
    applied: true,
    ratio
  };
}

export function factorFor(calibration, key, minSamples = 2) {
  const record = calibration?.factors?.[key];
  if (record?.samples >= minSamples) return record.factor;
  const suffix = key.includes(":") ? key.slice(key.indexOf(":")) : null;
  if (!suffix) return 1;
  const fallback = Object.entries(calibration?.factors ?? {})
    .filter(([name, value]) => name.endsWith(suffix) && value.samples >= minSamples)
    .sort((a, b) => b[1].samples - a[1].samples)[0];
  return fallback?.[1].factor ?? 1;
}

export function samplesFor(calibration, key) {
  return calibration?.factors?.[key]?.samples ?? 0;
}

export function updateCalibration(calibration = {}, key, predicted, actual, options = {}) {
  calibration.version ??= 1;
  calibration.factors ??= {};
  const record = calibration.factors[key] ?? { factor: 1, samples: 0 };
  const update = updateEma(record.factor, predicted, actual, options);
  if (update.applied) {
    calibration.factors[key] = {
      factor: update.factor,
      samples: record.samples + 1,
      updatedAt: new Date().toISOString()
    };
  }
  return { calibration, update };
}

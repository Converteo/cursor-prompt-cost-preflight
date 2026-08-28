export function clamp(value, min = 0.5, max = 2) {
  return Math.min(max, Math.max(min, value));
}

export function updateEma(
  oldFactor,
  predicted,
  actual,
  { alpha = 0.15, minFactor = 0.5, maxFactor = 2, outlierLimit = 5 } = {}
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

export function factorFor(calibration, key, minSamples = 5) {
  const record = calibration?.factors?.[key];
  return record?.samples >= minSamples ? record.factor : 1;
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

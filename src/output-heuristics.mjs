const SIGNALS = [
  {
    type: "repository-analysis",
    pattern: /\b(analy[sz]e|analyse|audit|review|revue).*(repo|repository|codebase|projet|project)\b/i,
    min: 3000,
    max: 20000
  },
  {
    type: "implementation",
    pattern: /\b(implement|impl[ée]mente|refactor|refactorise|build|construis|cr[ée]e|fix|corrige)\b/i,
    min: 1500,
    max: 8000
  },
  {
    type: "short-question",
    pattern: /^(what|why|how|is|are|can|qu['’]?est|pourquoi|comment|est-ce|peux-tu)\b/i,
    min: 200,
    max: 800
  }
];

export function estimateOutputRange(prompt = "", { thinking = false, factor = 1 } = {}) {
  const signal = SIGNALS.find(({ pattern }) => pattern.test(prompt));
  const base = signal ?? { type: "default", min: 500, max: 3000 };
  const thinkingFactor = thinking ? 1.4 : 1;
  return {
    taskType: base.type,
    min: Math.round(base.min * thinkingFactor * factor),
    max: Math.round(base.max * thinkingFactor * factor)
  };
}

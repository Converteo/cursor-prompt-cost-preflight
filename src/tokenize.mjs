import { getEncoding } from "js-tiktoken";

const MODEL_ENCODINGS = new Map([
  ["gpt", "o200k_base"],
  ["composer", "cl100k_base"],
  ["claude", "cl100k_base"],
  ["gemini", "cl100k_base"],
  ["grok", "cl100k_base"]
]);

const encoders = new Map();

function encoder(name) {
  if (!encoders.has(name)) encoders.set(name, getEncoding(name));
  return encoders.get(name);
}

export function tokenize(text = "", modelId = "") {
  const normalized = String(modelId).toLowerCase();
  const match = [...MODEL_ENCODINGS].find(([prefix]) => normalized.includes(prefix));
  const encoding = match?.[1] ?? "cl100k_base";
  try {
    return {
      tokens: encoder(encoding).encode(String(text)).length,
      encoding,
      confidence: match ? "estimated" : "approx"
    };
  } catch {
    return {
      tokens: Math.ceil(Buffer.byteLength(String(text), "utf8") / 4),
      encoding: "bytes/4",
      confidence: "approx"
    };
  }
}

export function closeTokenizers() {
  for (const value of encoders.values()) value.free?.();
  encoders.clear();
}

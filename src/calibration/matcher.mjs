export function matchPrediction(predictions, actual, windowMs = 30_000) {
  const pending = predictions.filter((item) => item.status !== "resolved");
  if (actual.generationId || actual.generation_id) {
    const generationId = actual.generationId ?? actual.generation_id;
    const exact = pending.find(
      (item) => (item.generationId ?? item.generation_id) === generationId
    );
    if (exact) return exact;
  }
  const actualTime = Date.parse(actual.timestamp ?? actual.createdAt ?? new Date().toISOString());
  return pending
    .map((item) => ({ item, delta: Math.abs(Date.parse(item.timestamp) - actualTime) }))
    .filter(({ item, delta }) =>
      delta <= windowMs &&
      (!actual.conversationId ||
        !item.conversationId ||
        actual.conversationId === item.conversationId)
    )
    .sort((a, b) => a.delta - b.delta)[0]?.item ?? null;
}

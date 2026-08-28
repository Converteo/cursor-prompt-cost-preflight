export function aggregateOverhead({
  rulesTokens = 0,
  skillsTokens = 0,
  mcpTokens = 0,
  transcriptTokens = 0,
  baselineTokens = 0,
  attachmentTokens = 0
}) {
  const layers = {
    attachments: attachmentTokens,
    rules: rulesTokens,
    skills: skillsTokens,
    mcp: mcpTokens,
    history: transcriptTokens,
    baseline: baselineTokens
  };
  return {
    layers,
    total: Object.values(layers).reduce((sum, value) => sum + Number(value || 0), 0)
  };
}

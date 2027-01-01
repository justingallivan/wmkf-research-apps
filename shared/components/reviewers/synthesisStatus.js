export function synthesisStatus(state, synthesis, updating = false, inTrack = false) {
  const automaticInFlight = state?.status === 'queued' || state?.status === 'running';
  if (automaticInFlight) {
    return state.status === 'running'
      ? 'Automatic synthesis is generating.'
      : 'Automatic synthesis is queued.';
  }
  if (updating) return 'Refreshing reviews…';
  if (state?.status === 'failed') {
    return state.lastError
      ? `Latest generation failed: ${state.lastError}`
      : 'Latest generation failed.';
  }
  if (synthesis && state?.current) return inTrack ? 'Synthesis is current.' : 'Current for the participating reviews shown below.';
  if (synthesis) return 'Stored synthesis is stale or predates lifecycle tracking.';
  if (inTrack && state?.blockingCount > 0) return 'Synthesis is waiting for outstanding reviewers.';
  if (state?.ready) return 'All participating reviewers are resolved; synthesis is ready.';
  if (state?.canRunManually) {
    return `${state.blockingCount || 0} participating reviewer(s) remain unresolved. Early generation requires confirmation.`;
  }
  if (inTrack) return 'Check synthesis status in Reviews.';
  return 'At least one submitted review is required before synthesis.';
}

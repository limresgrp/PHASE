// Display annotations are separate from the frozen group used for statistics.
export function stateLabels(state, currentStates, snapshot = {}) {
  const current = Array.isArray(currentStates) ? currentStates.find((s) => s.state_id === state.state_id) : currentStates?.[state.state_id];
  if (Array.isArray(current?.labels)) return current.labels;
  if (Array.isArray(state.labels)) return state.labels;
  if (Array.isArray(snapshot[state.state_id])) return snapshot[state.state_id];
  return null;
}

export const labelsText = (labels) => labels === null || labels === undefined ? 'Not recorded' : labels.join(', ') || 'None';
export const plotText = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

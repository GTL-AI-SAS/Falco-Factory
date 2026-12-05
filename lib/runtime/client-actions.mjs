export { MAX_ACTION_BYTES, normalizeActions as normalizeClientActions } from '../../templates/worker/src/action-contract.mjs';

// A small, generic UI action used by the contract tests and examples. API-backed
// actions live in examples/workspace-assistant/actions.json and the frontend kit.
export const WORKSPACE_ACTIONS = [{
  id: 'workspace.open_view',
  description: 'Open a named view in the connected workspace interface when the user requests it.',
  parameters: { view: { type: 'string', enum: ['overview', 'projects', 'support'] } }
}];

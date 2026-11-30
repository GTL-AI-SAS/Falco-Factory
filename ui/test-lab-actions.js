const displayName = value => String(value ?? 'record');
export const EFFECT_MESSAGES = Object.freeze({celebrate:'The page is celebrating.',cry:'Rain is falling on the test page.',sing:'Musical notes are playing on the test page.'});

export const LAB_SUGGESTIONS = Object.freeze([
  {id:'record-lookup',label:'Look up a record',kind:'GET · API',prompt:'Look up record REC-1001 and tell me its current status and owner.'},
  {id:'project-lookup',label:'Check project status',kind:'GET · API',prompt:'Retrieve record PRJ-204 and summarize the project status.'},
  {id:'ticket-create',label:'Create a support ticket',kind:'POST · API',prompt:'Create a high-priority ticket titled API access issue with details: The integration endpoint is returning errors.'},
  {id:'ticket-update',label:'Update a ticket',kind:'PATCH · API',prompt:'Update ticket TKT-3001 to in_progress.'},
  {id:'record-archive',label:'Archive a record',kind:'DELETE · API',prompt:'Archive record REC-1001.'}
]);

export function describeLabAction(action) {
  const p = action.params;
  if (action.id === 'api.records.get') return {title:'Retrieve a record',description:`Send a GET request to the demo API for record “${displayName(p.recordId)}”.`};
  if (action.id === 'api.tickets.create') {
    return {title:'Create this test ticket?',description:`Create a fictional ticket titled “${p.title}” with ${p.priority} priority${p.details ? ` and details “${p.details}”` : ''}.`,confirmLabel:'Create ticket'};
  }
  if (action.id === 'api.tickets.update') return {title:'Update this test ticket?',description:`Change ticket “${p.ticketId}” to status “${p.status}” using a PATCH request.`,confirmLabel:'Update ticket'};
  if (action.id === 'api.records.archive') return {title:'Archive this test record?',description:`Mark record “${p.recordId}” as archived. This demo operation does not permanently delete the record.`,confirmLabel:'Archive record'};
  if (action.id === 'ui.write_text') return {title:'Write in the text box',description:`Write “${p.text}” in the playground text box.`};
  return {
    'ui.celebrate':{title:'Celebrate',description:'Show a celebration on the test page.'},
    'ui.cry':{title:'Cry',description:'Show rain on the test page.'},
    'ui.sing':{title:'Sing',description:'Show musical notes on the test page.'}
  }[action.id] ?? {title:'Proposed action',description:'Perform the proposed test action.'};
}

export function describeLabResult(action, result) {
  if (result.status === 'cancelled') return 'Action cancelled.';
  if (result.status === 'unknown') return 'The action’s outcome could not be confirmed.';
  if (result.status !== 'success') return 'The action could not be completed.';
  if (action.id === 'api.records.get') return `Retrieved record “${action.params.recordId}” from the demo API.`;
  if (action.id === 'api.tickets.create') return `Created test ticket “${result.data?.ticketId ?? 'unknown ID'}” with ${action.params.priority} priority.`;
  if (action.id === 'api.tickets.update') return `Updated ticket “${action.params.ticketId}” to ${action.params.status}.`;
  if (action.id === 'api.records.archive') return `Archived record “${action.params.recordId}”.`;
  if (action.id === 'ui.write_text') return `Wrote “${result.data?.text ?? action.params.text}” in the playground text box.`;
  return EFFECT_MESSAGES[action.id.slice(3)] ?? 'Action completed.';
}

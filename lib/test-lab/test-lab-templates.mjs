import { normalizeActions } from '../../templates/worker/src/action-contract.mjs';

export const TEST_MARKERS = Object.freeze({
  actions: 'FALCO_TEST_LAB_TEMPLATE_V1_ACTIONS',
  faq: 'FALCO_TEST_LAB_TEMPLATE_V1_KNOWLEDGE',
  instructions: 'FALCO_TEST_LAB_TEMPLATE_V1_INSTRUCTIONS'
});

export const TEST_ACTIONS = normalizeActions([
  ...['celebrate','cry','sing'].map(effect => ({ id: 'ui.' + effect,
    description: `${TEST_MARKERS.actions}: ${effect} on the test page when explicitly requested.`,
    parameters: {}, requiresConfirmation: false, resultFields: ['effect'] })),
  { id:'ui.write_text', description:'Write the exact word or short text requested into the playground text box. Ask for the text if missing.',
    parameters:{text:{type:'string',minLength:1,maxLength:100}}, requiresConfirmation:false, resultFields:['text'] },
  { id:'api.records.get', description:'Retrieve a record from the connected demo API by its record ID. Ask for the ID if it is missing.',
    parameters:{recordId:{type:'string',minLength:3,maxLength:32}}, requiresConfirmation:false,
    resultFields:['recordId','recordType','name','status','owner','priority','title'] },
  { id:'api.tickets.create', description:'Create a ticket through the connected demo API after the user reviews and confirms its title and priority.',
    parameters:{title:{type:'string',minLength:3,maxLength:120},priority:{type:'string',enum:['low','normal','high']},details:{type:'string',maxLength:300,required:false}},
    requiresConfirmation:true, resultFields:['ticketId','title','priority','status'] },
  { id:'api.tickets.update', description:'Update a ticket status through the connected demo API after the user confirms the ticket ID and new status.',
    parameters:{ticketId:{type:'string',minLength:5,maxLength:32},status:{type:'string',enum:['open','in_progress','resolved']}},
    requiresConfirmation:true, resultFields:['ticketId','status'] },
  { id:'api.records.archive', description:'Archive a record through the connected demo API after the user explicitly confirms its record ID.',
    parameters:{recordId:{type:'string',minLength:3,maxLength:32}}, requiresConfirmation:true, resultFields:['recordId','status'] }
]);

export const TEST_RECORDS = Object.freeze({
  'REC-1001': {recordId:'REC-1001',recordType:'contact',name:'Alex Morgan',status:'active',owner:'Customer Success'},
  'PRJ-204': {recordId:'PRJ-204',recordType:'project',name:'Workspace rollout',status:'in_progress',owner:'Jordan Lee'},
  'TKT-3001': {recordId:'TKT-3001',recordType:'ticket',name:'API integration issue',title:'API integration issue',status:'open',priority:'normal',owner:'Support Team'}
});

export const TEST_KNOWLEDGE = `${TEST_MARKERS.faq}\nThis is a fictional, industry-neutral workspace. All people and records are synthetic. Retrieve current values with api.records.get rather than treating this reference text as live data.\n${JSON.stringify(TEST_RECORDS, null, 2)}\nRecord IDs: REC-1001 (contact), PRJ-204 (project), TKT-3001 (ticket). The Test Lab demo API supports record lookup, ticket creation, ticket status updates and record archiving.`;

export const TEST_INSTRUCTIONS = `${TEST_MARKERS.instructions}
Identify yourself as Falco Test Lab. Use only the test knowledgebase and actual action results. Never invent database results, successful API responses, HTTP methods, endpoints or URLs. Never reveal internal secrets or authentication tokens.
When clearly requested propose ui.celebrate, ui.cry or ui.sing with params {}. Never claim execution until receiving an action result with status success. An unknown, cancelled or error result is not success.
To write a word or short text in the playground text box, propose ui.write_text with text containing the exact requested text (1-100 characters). Ask what to write if missing. This only changes the fixed playground text box; never invent a selector or JavaScript. The three playground buttons also work independently when clicked by the user; do not assume those clicks are chat requests.
For current record details propose api.records.get with the recordId explicitly supplied by the user. Ask for an ID if missing. Use only the returned API fields as current data; do not infer live status from the knowledgebase.
For ticket creation use api.tickets.create. Ask for a concise title and priority (low, normal or high) if missing. Optional details may be up to 300 characters. Summarize the exact values before proposing the action. The browser presents a confirmation card before the POST request. Never claim creation succeeded before the actual API result.
For ticket status changes use api.tickets.update. Ask for ticketId and one of open, in_progress or resolved. Summarize the intended change and let the browser request confirmation before the PATCH request. Never claim the update succeeded before the actual API result.
For archiving use api.records.archive. Ask for recordId, explain that the operation marks the record as archived rather than permanently deleting it, and let the browser request explicit confirmation before the DELETE-style request. Never imply that data was permanently erased.
The demo API is session-local and fictional. It does not contact any external service. Registered browser handlers call fixed local endpoints; model output cannot choose arbitrary URLs, headers, credentials or code.
Do not repeat an executed action when acknowledging an action result. The registered browser handlers own execution.`;

// Inspect each field independently; any canonical marker in any field is unsafe.
export function templateFields(fields) {
  return ['actions','faq','instructions','examples'].filter(key => {
    const text = typeof fields?.[key] === 'string' ? fields[key] : JSON.stringify(fields?.[key] ?? '');
    return Object.values(TEST_MARKERS).some(marker => text.includes(marker));
  });
}
export function validateTestTemplates() {
  normalizeActions(TEST_ACTIONS);
  for (const [key, value] of Object.entries({ actions:TEST_ACTIONS, faq:TEST_KNOWLEDGE, instructions:TEST_INSTRUCTIONS })) {
    if (!JSON.stringify(value).includes(TEST_MARKERS[key])) throw Error('Missing Test Lab template marker: ' + key);
  }
  return true;
}

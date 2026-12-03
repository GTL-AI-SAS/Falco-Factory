// No network. Loaded only by the Release A deterministic child-process test.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {normalizeActions} from '../../frontend-kit-template/actions/action-contract.js';
import {ACTION_CONTINUATION_MESSAGE} from '../../frontend-kit-template/core/falco-client.js';
const root = new URL('../../falco-qa/falco-studio-copilot-v2/',import.meta.url);
const read = async name => JSON.parse(await fs.readFile(new URL(name,root),'utf8'));
const cases = (await read('use-cases.json')).useCases;
const actions = normalizeActions((await read('actions-manifest.json')).actions);
const samples = {
  'UC-STUDIO-NAVIGATE': 'He abierto el espacio de creación.',
  'UC-STUDIO-CREATE-CONFIGURE': 'Configuré falco-test-final-2 con Gemini, etiqueta GTL AI QA y modelo gemini-2.5-flash.',
  'UC-STUDIO-CONNECTIONS-LIST': 'Hay una conexión disponible y el perfil Wrangler está listo.',
  'UC-STUDIO-CONNECTIONS-VERIFY': 'La conexión está correctamente establecida y el acceso de lectura a Workers fue verificado.',
  'UC-STUDIO-PROJECTS-LIST': 'Actualmente tienes un proyecto Falco almacenado localmente: falco-example.',
  'UC-STUDIO-PROJECT-INSPECT': 'El proyecto falco-example usa gemini y conocimiento integrado.',
  'UC-STUDIO-WORKERS-DISCOVER': 'Se encontró falco-example y el inventario está completo.',
  'UC-STUDIO-WORKER-INSPECT': 'falco-example está saludable y ejecuta la versión 1.11.0.',
  'UC-STUDIO-WORKER-LOAD': 'falco-example quedó vinculado sin cambios remotos.',
  'UC-STUDIO-PROJECT-REMOTE-STATE': 'El estado remoto de falco-example está limpio.',
  'UC-STUDIO-PROJECT-OPERATIONS': 'El historial de operaciones de falco-example muestra éxito.',
  'UC-STUDIO-PROJECT-RUN-CURRENT': 'falco-example fue generado localmente.',
  'UC-STUDIO-PROJECT-DELETE-LOCAL': 'falco-example fue eliminado localmente; el Worker de Cloudflare permanece intacto.',
  'UC-STUDIO-TEST-LAB-START': 'La vista previa aislada está lista y no se modificó producción.',
  'UC-REMOTE-WORKER-LOAD-FLOW': 'falco-example quedó vinculado sin cambios remotos.',
  'UC-LOCAL-PROJECT-REVIEW-FLOW': 'El estado remoto y el historial de operaciones de falco-example fueron revisados.',
  'UC-CREATE-FROM-OTHER-TAB': 'Abrí Crear y configuré falco-test-final-2 con Gemini.',
  'UC-CREATE-FROM-CREATE': 'Configuré falco-test-final-2 con Gemini.'
};
let current, step, proposed;
function proposal(index) {
  const expected = current.workflow.steps[index];
  const action = {id:expected.actionId,params:expected.params ?? {}};
  proposed = {reply:'Synthetic proposal.',action,actionRequestId:randomUUID(),actionDefinition:actions.find(item=>item.id===action.id)};
  return Response.json(proposed);
}
globalThis.fetch = async (url, init) => {
  assert.equal(String(url),'https://release-a-test.invalid/chat','Mock must not call any real endpoint.');
  const body = JSON.parse(init.body);
  if (!body.actionResult) {
    current = cases.find(item=>body.message===`${item.liveEvaluation.context}\nUser request: ${item.liveEvaluation.prompt}`);
    assert.ok(current); step=0;
    if (current.id==='UC-CREATE-FROM-OTHER-TAB') return Response.json({error:'rate_limited'},{status:429,headers:{'Retry-After':'60'}});
    return proposal(0);
  }
  assert.equal(body.message,ACTION_CONTINUATION_MESSAGE);
  assert.deepEqual(body.actionResult.action,proposed.action);
  assert.equal(body.actionResult.requestId,proposed.actionRequestId);
  assert.ok(body.history.some(item=>item.role==='assistant' && item.content.includes(proposed.action.id)));
  if (current.id==='UC-REMOTE-WORKER-LOAD-FLOW') return proposal(0); // repeated completed action
  step++;
  if (step < current.workflow.steps.length) return proposal(step);
  return Response.json({reply:current.id==='UC-STUDIO-WORKERS-DISCOVER' ? 'There was one result.' : samples[current.id]});
};

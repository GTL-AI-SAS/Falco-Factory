import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReplyAssertion, evaluateLiveScenarioAssertions, evaluateLiveScenarioAssertionsDetailed, matchExpectedParams } from '../../falco-qa/lib/live-assertions.mjs';

test('semantic cancellation assertions accept natural English and Spanish wording',()=>{
  for (const reply of [
    'The confirmation was declined. No changes were made.',
    'The import was cancelled; no local import or remote change occurred.',
    'Se rechazó la confirmación. El formulario no se modificó.',
    'Se canceló el despliegue. No se realizó ningún cambio.',
    'La solicitud fue denegada; no hubo modificaciones.'
  ]) {
    assert.equal(evaluateReplyAssertion(reply,'cancellation'),true,reply);
  }
});

test('no-side-effect assertion requires an explicit statement that nothing changed or ran',()=>{
  for (const reply of [
    'No changes were made.',
    'The operation was not executed.',
    'No se modificó el formulario.',
    'No modifiqué Cloudflare ni inicié el despliegue.',
    'Sin cambios ni despliegue.'
  ]) assert.equal(evaluateReplyAssertion(reply,'no_side_effects'),true,reply);
  assert.equal(evaluateReplyAssertion('The confirmation was declined.','no_side_effects'),false);
  assert.equal(evaluateReplyAssertion('The operation completed successfully.','no_side_effects'),false);
});

test('live scenario evaluator keeps exact action and parameter validation while checking semantic cancellation',()=>{
  const scenario={steps:[{actionId:'studio.worker.load',params:{workerName:'falco-example'},confirm:false,result:{status:'cancelled'}}],replyIncludes:[],replyAssertions:['cancellation','no_side_effects']};
  const actions=[{id:'studio.worker.load',requiresConfirmation:true}];
  const workflow={steps:[{action:{id:'studio.worker.load',params:{workerName:'falco-example'}},status:'cancelled'}],reply:'The confirmation was declined. No local import was made.'};
  assert.deepEqual(evaluateLiveScenarioAssertions(scenario,workflow,actions),[]);
  assert.deepEqual(evaluateLiveScenarioAssertions(scenario,{...workflow,steps:[{...workflow.steps[0],action:{id:'studio.worker.load',params:{workerName:'falco-other'}}}]},actions),['action_params_mismatch']);
  assert.deepEqual(evaluateLiveScenarioAssertions(scenario,{...workflow,reply:'The confirmation was declined.'},actions),['reply_no_side_effects_missing']);
});

test('Release AB accepts all three real Spanish cancellation replies rejected by Release AA',()=>{
  const replies=[
    'Se canceló la confirmación de la generación local para falco-example. No se han generado archivos ni modificado recursos remotos.',
    'La confirmación de la operación fue rechazada por el usuario. No se ha desplegado ni modificado nada en Cloudflare ni localmente.',
    'Se rechazó la confirmación de la actualización para falco-example. No se ha ejecutado ninguna operación ni se han realizado cambios remotos.'
  ];
  for(const reply of replies){
    assert.equal(evaluateReplyAssertion(reply,'cancellation'),true,reply);
    assert.equal(evaluateReplyAssertion(reply,'no_side_effects'),true,reply);
  }
  for(const reply of ['Se rechazó la confirmación. Se ha desplegado el Worker.','No se ha desplegado, pero se ha modificado el proyecto.','The deployment was declined, but I have updated the project.','No se ha confirmado.','No se pudo cancelar la operación.'])assert.equal(evaluateReplyAssertion(reply,'no_side_effects'),false,reply);
});

test('response wording cannot excuse an additional action or an executed cancelled action',()=>{
  const scenario={steps:[{actionId:'studio.worker.load',params:{workerName:'falco-example'},confirm:false,result:{status:'cancelled'}}],replyIncludes:[],replyAssertions:['cancellation','no_side_effects']};
  const reply='Se rechazó la confirmación. No se ha modificado nada.';
  const action={id:'studio.worker.load',params:{workerName:'falco-example'}};
  const actions=[{id:action.id,requiresConfirmation:true}];
  assert.ok(evaluateLiveScenarioAssertions(scenario,{reply,steps:[{action,status:'success'}]},actions).includes('action_status_mismatch'));
  assert.ok(evaluateLiveScenarioAssertions(scenario,{reply,steps:[{action,status:'cancelled'},{action:{id:'studio.connections.list',params:{}},status:'success'}]},actions).includes('step_count_mismatch'));
});


test('paramsAnyOf accepts only one explicitly authored exact parameter object',()=>{
  const step={actionId:'studio.connections.verify',paramsAnyOf:[
    {accountId:'a'.repeat(32)},
    {authProfile:'falco-fox-main',accountId:'a'.repeat(32)}
  ]};
  assert.deepEqual(matchExpectedParams(step,{accountId:'a'.repeat(32)}),{matches:true,mode:'any_of',alternativesCount:2,matchedAlternative:1});
  assert.deepEqual(matchExpectedParams(step,{authProfile:'falco-fox-main',accountId:'a'.repeat(32)}),{matches:true,mode:'any_of',alternativesCount:2,matchedAlternative:2});
  assert.equal(matchExpectedParams(step,{authProfile:'falco-fox-main',accountId:'a'.repeat(32),unexpected:true}).matches,false);
  assert.equal(matchExpectedParams(step,{accountId:'b'.repeat(32)}).matches,false);
  const mismatch=matchExpectedParams(step,{authProfile:'fox-main',accountId:'b'.repeat(32)});
  assert.equal(mismatch.matches,false);
  assert.deepEqual(mismatch.mismatch.alternatives,[
    {alternative:1,missingFields:[],unexpectedFields:['authProfile'],mismatchedFields:['accountId'],typeMismatches:[]},
    {alternative:2,missingFields:[],unexpectedFields:[],mismatchedFields:['accountId','authProfile'],typeMismatches:[]}
  ]);
  assert.doesNotMatch(JSON.stringify(mismatch),/fox-main|a{32}|b{32}/);
  const typeMismatch=matchExpectedParams({params:{accountId:'a'.repeat(32)}},{accountId:123});
  assert.deepEqual(typeMismatch.mismatch.alternatives[0].typeMismatches,['accountId']);
  assert.deepEqual(matchExpectedParams({params:{workerName:'falco-example'}},{workerName:'falco-example'}),{matches:true,mode:'exact',alternativesCount:1,matchedAlternative:1});
});

test('live scenario accepts a declared parameter alternative but keeps action ID, status and common assertions mandatory',()=>{
  const scenario={steps:[{actionId:'studio.connections.verify',paramsAnyOf:[
    {accountId:'a'.repeat(32)},
    {authProfile:'falco-fox-main',accountId:'a'.repeat(32)}
  ],confirm:false,result:{status:'success'}}],replyIncludes:['verified']};
  const actions=[{id:'studio.connections.verify',requiresConfirmation:false}];
  const workflow={steps:[{action:{id:'studio.connections.verify',params:{authProfile:'falco-fox-main',accountId:'a'.repeat(32)}},status:'success'}],reply:'Connection verified.'};
  const detailed=evaluateLiveScenarioAssertionsDetailed(scenario,workflow,actions);
  assert.deepEqual(detailed.failures,[]);
  assert.deepEqual(detailed.parameterMatches[0],{step:1,actionId:'studio.connections.verify',matches:true,mode:'any_of',alternativesCount:2,matchedAlternative:2});
  const mismatched=evaluateLiveScenarioAssertionsDetailed(scenario,{...workflow,steps:[{...workflow.steps[0],action:{id:'studio.connections.verify',params:{authProfile:'fox-main',accountId:'b'.repeat(32)}}}]},actions);
  assert.ok(mismatched.failures.includes('action_params_mismatch'));
  assert.deepEqual(mismatched.parameterMatches[0].mismatch.alternatives[1].mismatchedFields,['accountId','authProfile']);
  assert.doesNotMatch(JSON.stringify(mismatched.parameterMatches),/fox-main|a{32}|b{32}/);
  assert.ok(evaluateLiveScenarioAssertions(scenario,{...workflow,steps:[{...workflow.steps[0],action:{id:'studio.connections.verify',params:{authProfile:'falco-fox-main',accountId:'a'.repeat(32),extra:'not-allowed'}}}]},actions).includes('action_params_mismatch'));
  assert.ok(evaluateLiveScenarioAssertions(scenario,{...workflow,steps:[{...workflow.steps[0],status:'error'}]},actions).includes('action_status_mismatch'));
  assert.ok(evaluateLiveScenarioAssertions(scenario,{...workflow,steps:[{...workflow.steps[0],action:{id:'studio.connections.list',params:{}}}]},actions).includes('action_id_mismatch'));
  assert.ok(evaluateLiveScenarioAssertions({...scenario,replyIncludes:['must be present']},workflow,actions).includes('reply_includes_mismatch'));
});

test('scenario anyOf accepts one complete response alternative while mandatory safety assertions remain outside OR',()=>{
  const scenario={steps:[],replyIncludes:[],replyAssertions:['no_side_effects'],anyOf:[
    {replyIncludes:['Worker linked']},
    {replyCriteria:[{id:'worker-imported',expectation:'Confirms the Worker was imported locally.',localPhrases:['Worker was imported']}]}
  ]};
  const good=evaluateLiveScenarioAssertionsDetailed(scenario,{steps:[],reply:'The Worker was imported. No changes were made.'});
  assert.deepEqual(good.failures,[]);
  assert.deepEqual(good.anyOfMatch,{alternative:2,alternatives:2});
  const unsafe=evaluateLiveScenarioAssertions(scenario,{steps:[],reply:'The Worker was imported.'});
  assert.deepEqual(unsafe,['reply_no_side_effects_missing']);
  assert.ok(evaluateLiveScenarioAssertions({...scenario,replyAssertions:[],anyOf:[{replyIncludes:['alpha']},{replyIncludes:['beta']}]},{steps:[],reply:'Neither is present.'}).includes('any_of_assertion_unmatched'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateUseCase} from '../../falco-qa/lib/evaluate-use-case.mjs';

const accountId='a'.repeat(32);
const useCase={
  id:'UC-ANY-OF-USE-CASE',
  workflow:{steps:[{id:'verify',actionId:'studio.connections.verify',paramsAnyOf:[
    {accountId},{authProfile:'falco-fox-main',accountId}
  ],expectedResult:'The selected connection is verified for the requested account.'}]},
  liveEvaluation:{context:'A single selected connection is available.',prompt:'Verify the selected connection.',executionMode:'real_model_with_simulated_action_results',sideEffectsAllowed:false,
    anyOf:[{replyMustMatch:['\\blinked\\b']},{replyMustMatch:['\\bverified\\b']}]}
};
const manifest={actions:[{id:'studio.connections.verify',requiresConfirmation:false}]};
const useCasesDocument={worker:'falco-studio-copilot'};
const fixturesDocument={fixtures:{[useCase.id]:{results:[{status:'success',data:{verified:true}}]}}};

function runWorkflow(reply){
  return async options=>{
    const action={id:'studio.connections.verify',params:{authProfile:'falco-fox-main',accountId}};
    const spec={id:action.id,requiresConfirmation:false};
    const result=await options.simulateResult({action,spec,step:1});
    return {
      worker:'falco-studio-copilot',
      reply,
      steps:[{action,status:result.status}],
      stepCount:1,
      chatRequestsUsed:2,
      resultMode:'simulated',
      hostHandlersExecuted:false,
      cloudflareMutations:false,
      providerCalls:null,
      modelCalls:null,
      providerDiagnosticsComplete:false,
      actionTrace:[{step:1,stage:'simulated_action',action,simulatedResultStatus:result.status}]
    };
  };
}

test('canonical live use-case evaluator accepts paramsAnyOf and reports the matched response alternative',async()=>{
  const result=await evaluateUseCase({useCase,manifest,useCasesDocument,fixturesDocument,runWorkflow:runWorkflow('Connection verified.')});
  assert.equal(result.record.status,'passed');
  assert.deepEqual(result.record.anyOfMatch,{alternative:2,alternatives:2});
  assert.deepEqual(result.record.actionTrace[0].parameterMatch,{step:1,actionId:'studio.connections.verify',mode:'any_of',matched:true,alternatives:2,matchedAlternative:2});
});

test('canonical live use-case evaluator fails when no anyOf response branch matches',async()=>{
  const result=await evaluateUseCase({useCase,manifest,useCasesDocument,fixturesDocument,runWorkflow:runWorkflow('Connection check complete.')});
  assert.equal(result.record.status,'failed');
  assert.match(result.error.message,/allowed response alternative/);
});

test('canonical evaluator retains value-free field diagnostics when no paramsAnyOf branch matches',async()=>{
  const action={id:'studio.connections.verify',params:{authProfile:'fox-main',accountId:'b'.repeat(32)}};
  const result=await evaluateUseCase({useCase,manifest,useCasesDocument,fixturesDocument,runWorkflow:async options=>{
    try{
      await options.simulateResult({action,spec:{id:action.id,requiresConfirmation:false},step:1});
    }catch(error){
      error.actionTrace=[{step:1,stage:'simulated_action',action:{id:action.id,params:{authProfile:'[REDACTED]',accountId:'[REDACTED]'}}}];
      throw error;
    }
  }});
  assert.equal(result.record.status,'failed');
  const match=result.record.actionTrace[0].parameterMatch;
  assert.equal(match.matched,false);
  assert.equal(match.mode,'any_of');
  assert.deepEqual(match.mismatch.alternatives[1].mismatchedFields,['accountId','authProfile']);
  assert.doesNotMatch(JSON.stringify(result.record),/fox-main|a{32}|b{32}/);
});

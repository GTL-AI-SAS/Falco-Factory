import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioCopilotHandlers } from '../../ui/copilot-actions.js';
import { runSequentialActionWorkflow } from '../../frontend-kit-template/core/falco-workflow.js';
import fs from 'node:fs/promises';
const account='a'.repeat(32);
const verify=(handlers,params)=>handlers['studio.connections.verify'](params);
test('REG-L-001: explicit Legacy default never becomes a named profile; exact account is preserved', async()=>{
  const calls=[];
  const h=createStudioCopilotHandlers({getSelectedAuthProfile:()=> 'other',api:async (route,options)=>{calls.push([route,options.data]);return {connected:true,selectedAccount:account,permissions:{workersRead:{status:'passed'}}};}});
  const result=await verify(h,{authProfile:'Legacy default',accountId:account});
  assert.equal(result.ok,true);assert.equal(result.data.authProfile,'Legacy default');
  assert.deepEqual(calls,[['/api/connections/verify',{authProfile:'',accountId:account}]]);
});
test('REG-L-002: verification rejects mismatched account and invalid explicit profile',async()=>{
  let calls=0;
  const h=createStudioCopilotHandlers({api:async()=>{calls++;return {connected:true,selectedAccount:'b'.repeat(32),permissions:{workersRead:{status:'passed'}}};}});
  assert.equal((await verify(h,{authProfile:'unresolved label',accountId:account})).code,'invalid_connection_target');
  assert.equal(calls,0);
  assert.equal((await verify(h,{authProfile:'Legacy default',accountId:account})).code,'account_mismatch');assert.equal(calls,1);
});
test('REG-L-003: discovery preserves an explicitly selected empty profile',async()=>{
  let route;
  const h=createStudioCopilotHandlers({getSelectedCloudflareContext:()=>({authProfile:'',accountId:account}),getSelectedAuthProfile:()=> 'wrong-profile',api:async r=>{route=r;return {accountId:account,workers:[],inventoryComplete:true};}});
  assert.equal((await h['studio.workers.discover']({})).ok,true);
  assert.equal(route,`/api/cloudflare/workers?accountId=${account}`);
});
test('REG-L-004: cancellation abandons once and never sends a provider continuation',async()=>{
  const action={id:'studio.worker.load',params:{workerName:'falco-demo'}};
  const result={action,requestId:'request-1',status:'cancelled',message:'Cancelled before execution'};
  const abandoned=[];
  const final=await runSequentialActionWorkflow({action,requestId:result.requestId,execute:async()=>({result}),complete:async()=>assert.fail('cancelled action must not call continuation'),abandon:async r=>abandoned.push(r)});
  assert.equal(final.status,'stopped');assert.equal(final.steps,1);assert.deepEqual(abandoned,[result]);
});
test('REG-L-005: launcher reports package version rather than an embedded stale banner',async()=>{
  const launcher=await fs.readFile(new URL('../../main.cmd',import.meta.url),'utf8');
  assert.match(launcher,/package\.json/);assert.doesNotMatch(launcher,/Falco Factory Studio v1\.8\.0/);
});

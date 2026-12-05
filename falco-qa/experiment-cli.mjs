#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {atomicJson} from '../lib/projects/project-files.mjs';
import {experimentPlan,loadExperiment,runExperiment} from './lib/experiment.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function parseExperimentArgs(args){
  const values={};
  for(let i=0;i<args.length;i++){
    const token=args[i];if(!token.startsWith('--'))throw Error('Unexpected experiment argument.');
    const key=token.slice(2);if(Object.hasOwn(values,key))throw Error('Duplicate experiment option.');
    if(['reference','plan','confirm-live','help'].includes(key)){values[key]=true;continue;}
    if(!['project','provider','model','library','suite','arms','repeats','context-budget','max-requests','interval-ms'].includes(key))throw Error('Unknown experiment option. Production endpoint overrides are not supported.');
    const v=args[++i];if(!v||v.startsWith('--'))throw Error(`--${key} requires a value.`);values[key]=v;
  }
  const number=(key,defaultValue)=>{if(values[key]===undefined)return defaultValue;if(!/^\d+$/.test(values[key]))throw Error(`Invalid --${key}.`);return Number(values[key]);};
  if(values.arms&&!/^[0135](?:,[0135]){1,3}$/.test(values.arms))throw Error('Use comma-separated example counts 0,1,3,5.');
  if(values.library&&!['bundled','project','spanish-candidate'].includes(values.library))throw Error('Choose bundled, project or spanish-candidate for --library.');
  return {help:values.help===true,planOnly:values.plan===true,confirmLive:values['confirm-live']===true,
    source:{folder:values.project,reference:values.reference===true,provider:values.provider,model:values.model,librarySource:values.library??'bundled',suite:values.suite??'canonical'},
    options:{arms:values.arms?.split(',').map(Number)??[0,1,3,5],repeats:number('repeats',1),contextBudget:number('context-budget',2000),maxRequests:number('max-requests'),intervalMs:number('interval-ms',8500)}};
}
const help=`Local Copilot intelligence experiments (no production Worker calls).
  npm run falco:qa:experiment -- --project falco-studio-copilot --arms 0,1,3,5 --repeats 1 --context-budget 2000 --max-requests 180 --plan
  Replace --plan with --confirm-live and type LOCAL PROVIDER CALLS to run.
  Alternatively: --reference --provider gemini --model <exact model> (instead of --project).
  --library bundled (default) or project; --suite canonical (default) or held-out. Set FALCO_TEST_LAB_API_KEY in this terminal only.
  --library spanish-candidate uses copilot/examples.es.json (Spanish-first, local candidate).
  Reports: falco-qa/falco-studio-copilot-v2/reports/*-experiment-*.json. Ctrl+C stops after cancelling the current request.`;
export async function experimentCli(args,{input=process.stdin,output=process.stdout,env=process.env,workspaceRoot=root,log=console.log}={}){
  const parsed=parseExperimentArgs(args);if(parsed.help){log(help);return;}
  const loaded=await loadExperiment(workspaceRoot,parsed.source);
  const plan=experimentPlan(loaded.data.cases,parsed.options);
  if(plan.intervalMs<8500)throw Error('Minimum provider spacing is 8500 ms.');
  log(JSON.stringify({identity:loaded.identity,plan},null,2));
  if(parsed.planOnly){log('PLAN ONLY: no provider calls, no Cloudflare calls.');return {plan,identity:loaded.identity};}
  if(!parsed.confirmLive||!input.isTTY||!output.isTTY)throw Error('Use --confirm-live in an interactive terminal or --plan for a quota-free preview.');
  const apiKey=env.FALCO_TEST_LAB_API_KEY;
  if(typeof apiKey!=='string'||!apiKey.trim()||apiKey.length>1024||/[\r\n\0]/.test(apiKey))throw Error('Set the dedicated FALCO_TEST_LAB_API_KEY in this terminal.');
  const rl=createInterface({input,output});let answer;
  try{answer=(await rl.question(`This will send up to ${plan.worstCaseRequests} real requests to ${loaded.identity.provider}/${loaded.identity.model} using the selected local knowledge and examples. Charges may apply. No Cloudflare or Studio actions will run. Type LOCAL PROVIDER CALLS: `)).trim();}finally{rl.close();}
  if(answer!=='LOCAL PROVIDER CALLS')throw Error('Experiment cancelled; no model requests sent.');
  const reportDir=path.join(workspaceRoot,'falco-qa/falco-studio-copilot-v2/reports');
  await fs.mkdir(reportDir,{recursive:true,mode:0o700});
  if(!(await fs.lstat(reportDir)).isDirectory()||(await fs.lstat(reportDir)).isSymbolicLink())throw Error('Unsafe experiment report directory.');
  const file=path.join(reportDir,`${new Date().toISOString().replace(/[:.]/g,'-')}-experiment-${randomUUID().slice(0,8)}.json`);
  const controller=new AbortController();const stop=()=>controller.abort();process.once('SIGINT',stop);
  log('Report (checkpointed after every scenario): '+file);
  try{
    const report=await runExperiment({root:workspaceRoot,loaded,plan,apiKey,authorized:true,signal:controller.signal,
      onProgress:r=>log(`Repeat ${r.repeat} · arm ${r.arm} · ${r.useCaseId} · ${r.status}${r.category?' ('+r.category+')':''} · ${r.requestsUsed}/${plan.maxRequests} requests`),checkpoint:r=>atomicJson(file,r)});
    log(JSON.stringify({complete:report.complete,haltReason:report.haltReason,requestsUsed:report.requestsUsed,summary:report.summary},null,2));
    if(!report.complete)process.exitCode=1;
    return report;
  }finally{process.removeListener('SIGINT',stop);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await experimentCli(process.argv.slice(2));}catch(e){console.error('Falco experiment: '+e.message);process.exitCode=1;}
}

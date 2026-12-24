import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicJson } from '../projects/project-files.mjs';

const REQUEST_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JOB_STATUSES=new Set(['queued','working','generated','deployed','updated','restored','ready','checked','failed','partial','cancelled','interrupted']);
const STAGES=new Set(['action_proposed','workflow_step_started','workflow_step_result','confirmation_displayed','user_confirmed','user_cancelled','context_validated','handler_invoked','handler_result','backend_request_started','backend_response_received','project_preflight','final_state','workflow_completed','provider_attempts','provider_attempt','continuation_failed','proposal_repaired','chat_request_failed']);
const STATUS=new Set(['success','failed','error','cancelled','unknown','complete','stopped']);
const PROVIDER=new Set(['openai','gemini','anthropic','mock']);
const MODEL=/^[\w.:-]{2,100}$/;
const REASON=/^[a-z][a-z0-9_]{1,47}$/;
const writes=new Map();

function optionalString(value,pattern,max=128){return typeof value==='string'&&value.length<=max&&pattern.test(value)?value:undefined;}

export async function recordCopilotLifecycleEvent(root,input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Object.assign(new Error('Invalid Copilot telemetry event.'),{statusCode:400});
  if(!STAGES.has(input.stage)||!REQUEST_ID.test(input.requestId||'')||!optionalString(input.actionId,/^studio\.[a-z0-9_.]+$/,96)){
    throw Object.assign(new Error('Copilot telemetry requires an allowed stage, action ID and request ID.'),{statusCode:400});
  }
  const at=typeof input.at==='string'&&Number.isFinite(Date.parse(input.at))?new Date(input.at).toISOString():new Date().toISOString();
  const event={stage:input.stage,at,actionId:input.actionId,requestId:input.requestId};
  if(REQUEST_ID.test(input.workflowId||''))event.workflowId=input.workflowId;
  const stringFields={workerName:/^(?:falco|fox)-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/i,mode:/^(?:generate|deploy|update)$/,reason:REASON,
    method:/^(?:GET|POST)$/,endpoint:/^\/api\/jobs(?:\/:id)?$/,outcome:/^(?:rejected|unknown)$/,folder:/^[a-zA-Z0-9_-]{1,64}$/,
    revision:/^[a-f0-9]{64}$/i,accountIdMasked:/^[a-f0-9]{6}…[a-f0-9]{4}$/i,authProfile:/^[a-zA-Z0-9 _.-]{1,80}$/};
  for(const [key,pattern] of Object.entries(stringFields)){
    const value=optionalString(input[key],pattern,key==='authProfile'?80:160);
    if(value!==undefined)event[key]=value;
  }
  if(Number.isInteger(input.step)&&input.step>=1&&input.step<=5)event.step=input.step;
  if(Number.isInteger(input.steps)&&input.steps>=0&&input.steps<=5)event.steps=input.steps;
  if(typeof input.approved==='boolean')event.approved=input.approved;
  if(PROVIDER.has(input.provider))event.provider=input.provider;
  if(typeof input.model==='string'&&MODEL.test(input.model))event.model=input.model;
  if(Number.isInteger(input.attemptCount)&&input.attemptCount>=0&&input.attemptCount<=4)event.attemptCount=input.attemptCount;
  if(Number.isInteger(input.attemptNumber)&&input.attemptNumber>=1&&input.attemptNumber<=4)event.attemptNumber=input.attemptNumber;
  if(Number.isInteger(input.tier)&&input.tier>=0&&input.tier<=3)event.tier=input.tier;
  if(REQUEST_ID.test(input.attemptId||''))event.attemptId=input.attemptId;
  if(REQUEST_ID.test(input.workerRequestId||''))event.workerRequestId=input.workerRequestId;
  if(typeof input.fallback==='boolean')event.fallback=input.fallback;
  if(typeof input.fallbackUsed==='boolean')event.fallbackUsed=input.fallbackUsed;
  if(typeof input.retryable==='boolean')event.retryable=input.retryable;
  if(typeof input.repairAttempted==='boolean')event.repairAttempted=input.repairAttempted;
  if(['success','failed','retryable','repaired'].includes(input.continuationStatus))event.continuationStatus=input.continuationStatus;
  if(Number.isInteger(input.durationMs)&&input.durationMs>=0&&input.durationMs<=120000)event.durationMs=input.durationMs;
  if(Number.isInteger(input.timeoutMs)&&input.timeoutMs>=1000&&input.timeoutMs<=60000)event.timeoutMs=input.timeoutMs;
  if(Number.isInteger(input.upstreamStatus)&&input.upstreamStatus>=100&&input.upstreamStatus<=599)event.upstreamStatus=input.upstreamStatus;
  if(typeof input.errorCode==='string'&&REASON.test(input.errorCode))event.errorCode=input.errorCode;
  if(typeof input.proposedActionId==='string'&&/^studio\.[a-z0-9_.-]{2,80}$/.test(input.proposedActionId))event.proposedActionId=input.proposedActionId;
  if(typeof input.repairedActionId==='string'&&/^studio\.[a-z0-9_.-]{2,80}$/.test(input.repairedActionId))event.repairedActionId=input.repairedActionId;
  if(Array.isArray(input.validation))event.validation=input.validation.filter(item=>typeof item==='string'&&REASON.test(item)).slice(0,8);
  if(Array.isArray(input.initialValidation))event.initialValidation=input.initialValidation.filter(item=>typeof item==='string'&&REASON.test(item)).slice(0,8);
  if(typeof input.repairSucceeded==='boolean')event.repairSucceeded=input.repairSucceeded;
  if(Number.isInteger(input.httpStatus)&&input.httpStatus>=100&&input.httpStatus<=599)event.httpStatus=input.httpStatus;
  if(REQUEST_ID.test(input.jobId||''))event.jobId=input.jobId;
  if(JOB_STATUSES.has(input.jobStatus))event.jobStatus=input.jobStatus;
  if(STATUS.has(input.status))event.status=input.status;

  const file=path.join(root,'.falco-operations','copilot-lifecycle.json');
  const key=path.resolve(file);
  const previous=writes.get(key)||Promise.resolve();
  const current=previous.then(async()=>{
    let entries=[];
    try{
      const parsed=JSON.parse(await fs.readFile(file,'utf8'));
      if(!Array.isArray(parsed))throw new Error('Telemetry history is not an array.');
      entries=parsed;
    }catch(error){if(error.code!=='ENOENT')throw Object.assign(new Error('Copilot telemetry history is unavailable.'),{statusCode:503});}
    const cutoff=Date.now()-30*24*60*60*1000;
    entries=entries.filter(item=>REQUEST_ID.test(item?.requestId||'')&&Number.isFinite(Date.parse(item?.at))&&Date.parse(item.at)>=cutoff).slice(-9999);
    entries.push(event);
    await fs.mkdir(path.dirname(file),{recursive:true});
    await atomicJson(file,entries);
    return event;
  });
  writes.set(key,current.catch(()=>{}));
  return current;
}

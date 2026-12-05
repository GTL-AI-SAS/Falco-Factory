import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { atomicWrite } from '../projects/project-files.mjs';
import { TEST_ACTIONS, TEST_RECORDS } from './test-lab-templates.mjs';
import { validateAction, requestIdValid, plain } from '../../templates/worker/src/action-contract.mjs';

export const MAX_API_RECORDS = 200;
export function redactLab(value, secrets = []) {
  if (typeof value === 'string') {
    let clean = value.replace(/Bearer\s+[^\s"]+/gi, '[REDACTED]').replace(/(?:sk-|AIza)[a-zA-Z0-9_-]{12,}/g, '[REDACTED]');
    for (const secret of secrets.filter(Boolean)) clean = clean.split(secret).join('[REDACTED]');
    return clean.slice(0, 8000);
  }
  if (Array.isArray(value)) return value.slice(0,200).map(item => redactLab(item,secrets));
  if (plain(value)) return Object.fromEntries(Object.entries(value).slice(0,50).map(([key,item]) => [key,
    /token|key|secret|authorization|cookie|password/i.test(key) && key !== 'idempotencyKey' ? '[REDACTED]' : redactLab(item,secrets)]));
  return value;
}

export function createDemoApi(workspace, { secrets = [], maxRecords = MAX_API_RECORDS } = {}) {
  const records = new Map(Object.entries(TEST_RECORDS).map(([id,value]) => [id,structuredClone(value)]));
  const calls = [], writes = new Map();
  let ticketSerial = 9000;
  return {
    records: () => structuredClone(calls),
    async request({ method, query = {}, payload, requestId, actionId, resource = 'records', recordId }) {
      const started = performance.now();
      let status = 200, body;
      const fail = (code, error) => { status = code; body = {ok:false,error}; };
      const expected = method === 'GET' ? 'api.records.get'
        : method === 'POST' ? 'api.tickets.create'
        : method === 'PATCH' ? 'api.tickets.update'
        : method === 'DELETE' ? 'api.records.archive' : '';
      const isRead = method === 'GET';
      if (!expected || !requestIdValid(requestId) || actionId !== expected) fail(400,'Invalid API action, method or request ID.');
      else if (isRead && (resource !== 'records' || recordId !== undefined)) fail(400,'GET supports record lookup only.');
      else if (method === 'POST' && (resource !== 'tickets' || recordId !== undefined)) fail(400,'POST supports ticket creation only.');
      else if (method === 'PATCH' && (resource !== 'tickets' || typeof recordId !== 'string')) fail(400,'PATCH requires a ticket ID.');
      else if (method === 'DELETE' && (resource !== 'records' || typeof recordId !== 'string')) fail(400,'DELETE requires a record ID.');
      else if (method === 'GET') {
        const valid = plain(query) && Object.keys(query).length === 1 ? validateAction({id:expected,params:query},TEST_ACTIONS) : null;
        if (!valid) fail(400,'Provide a valid recordId only.');
        else if (!records.has(valid.params.recordId)) fail(404,'Record not found in the fictional demo API.');
        else body = {ok:true,data:structuredClone(records.get(valid.params.recordId))};
      } else if (method === 'POST') {
        const valid = validateAction({id:expected,params:payload},TEST_ACTIONS);
        const signature = valid ? JSON.stringify({actionId:expected,params:valid.params}) : null;
        const prior = writes.get(requestId);
        if (!valid) fail(400,'A ticket requires a valid title and priority; optional details must be under 300 characters.');
        else if (prior && prior.signature !== signature) fail(409,'Idempotency key already belongs to another API write.');
        else if (prior) { status = prior.status; body = prior.body; }
        else if (writes.size >= 100) fail(429,'Session API write limit reached.');
        else {
          const ticketId = `TKT-${String(++ticketSerial)}`;
          const record = {recordId:ticketId,recordType:'ticket',name:valid.params.title,title:valid.params.title,
            priority:valid.params.priority,status:'open',...(valid.params.details ? {details:valid.params.details} : {})};
          records.set(ticketId,record);
          body = {ok:true,data:{ticketId,title:record.title,priority:record.priority,status:record.status}};
          status = 201; writes.set(requestId,{signature,status,body});
        }
      } else if (method === 'PATCH') {
        const params = plain(payload) ? {...payload,ticketId:recordId} : null;
        const valid = params ? validateAction({id:expected,params},TEST_ACTIONS) : null;
        const signature = valid ? JSON.stringify({actionId:expected,params:valid.params}) : null;
        const prior = writes.get(requestId);
        if (!valid || Object.keys(payload ?? {}).some(key => key !== 'status')) fail(400,'PATCH accepts only a valid ticket status.');
        else if (prior && prior.signature !== signature) fail(409,'Idempotency key already belongs to another API write.');
        else if (prior) { status = prior.status; body = prior.body; }
        else if (writes.size >= 100) fail(429,'Session API write limit reached.');
        else {
          const record = records.get(recordId);
          if (!record || record.recordType !== 'ticket') fail(404,'Ticket not found in the fictional demo API.');
          else {
            record.status = valid.params.status;
            body = {ok:true,data:{ticketId:recordId,status:record.status}};
            writes.set(requestId,{signature,status,body});
          }
        }
      } else if (method === 'DELETE') {
        const valid = validateAction({id:expected,params:{recordId}},TEST_ACTIONS);
        const signature = valid ? JSON.stringify({actionId:expected,params:valid.params}) : null;
        const prior = writes.get(requestId);
        if (!valid) fail(400,'A valid recordId is required.');
        else if (prior && prior.signature !== signature) fail(409,'Idempotency key already belongs to another API write.');
        else if (prior) { status = prior.status; body = prior.body; }
        else if (writes.size >= 100) fail(429,'Session API write limit reached.');
        else {
          const record = records.get(recordId);
          if (!record) fail(404,'Record not found in the fictional demo API.');
          else {
            record.status = 'archived';
            body = {ok:true,data:{recordId,status:'archived'},message:'Record archived; no permanent deletion occurred.'};
            writes.set(requestId,{signature,status,body});
          }
        }
      }
      const endpoint = '/api/test-lab/sessions/' + path.basename(workspace) + '/demo-api/' + resource + (recordId ? '/' + recordId : '');
      const entry = redactLab({ timestamp:new Date().toISOString(), actionId, requestId, method, endpoint,
        query, requestPayload:payload ?? null, responseStatus:status, responsePayload:body,
        durationMs:Math.round((performance.now()-started)*100)/100, success:status < 400,
        ...(!isRead ? {idempotencyKey:requestId} : {}) }, secrets);
      calls.push(entry);
      if (calls.length > maxRecords) calls.splice(0,calls.length-maxRecords);
      await atomicWrite(path.join(workspace,'api-calls.jsonl'), calls.map(record => JSON.stringify(record)).join('\n') + '\n');
      return {status,body:redactLab(body,secrets)};
    }
  };
}

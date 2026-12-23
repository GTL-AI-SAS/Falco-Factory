#!/usr/bin/env node
// Verify Cloudflare evidence exported through Studio (include content). No network calls.
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
export function verifyInteractionEvidence(events, expectedIds) {
  const issues=[], summaries=[];
  if(!Array.isArray(events)||!Array.isArray(expectedIds)||!expectedIds.length)throw Error('Provide events and expected request IDs from the qualification run.');
  for(const requestId of new Set(expectedIds)){
    const scoped=events.filter(e=>e.requestId===requestId), docs=new Map();
    const fail=reason=>issues.push({requestId,reason});
    if(scoped.some(e=>e.event==='falco_telemetry_failure'))fail('capture_failure_event');
    for(const e of scoped.filter(e=>e.event==='falco_interaction_chunk')){
      if(typeof e.content!=='string'){fail('content_not_exported');continue;}
      if(!docs.has(e.documentId))docs.set(e.documentId,{kind:e.kind,chunkCount:e.chunkCount,textLength:e.textLength,parts:new Map(),meta:e});
      const d=docs.get(e.documentId);
      if(d.kind!==e.kind||d.chunkCount!==e.chunkCount||d.textLength!==e.textLength||d.meta.providerRequestId!==e.providerRequestId||e.chunkIndex<0||e.chunkIndex>=e.chunkCount){fail('inconsistent_chunk');continue;}
      if(d.parts.has(e.chunkIndex)&&d.parts.get(e.chunkIndex)!==e.content)fail('conflicting_duplicate_chunk');
      d.parts.set(e.chunkIndex,e.content);
    }
    for(const d of docs.values()){
      if(d.parts.size!==d.chunkCount){fail('missing_chunks');continue;}
      d.text=Array.from({length:d.chunkCount},(_,i)=>d.parts.get(i)).join('');
      if(d.text.length!==d.textLength)fail('document_length_mismatch');
    }
    const manifests=[...docs.values()].filter(d=>d.kind==='interaction_manifest');
    if(manifests.length!==1||manifests[0].text===undefined){fail('missing_or_duplicate_manifest');continue;}
    let manifest;try{manifest=JSON.parse(manifests[0].text);}catch{fail('invalid_manifest');continue;}
    if(manifest.captureFailures!==0)fail('manifest_capture_failure');
    if(!Array.isArray(manifest.documents)){fail('invalid_document_inventory');continue;}
    for(const entry of manifest.documents){const d=docs.get(entry.documentId);if(!d||d.kind!==entry.kind||d.chunkCount!==entry.chunkCount||d.text===undefined)fail('manifest_document_missing');}
    const inventory=new Set(manifest.documents.map(x=>x.documentId));
    for(const [docId,d] of docs)if(d.kind!=='interaction_manifest'&&!inventory.has(docId))fail('unlisted_document');
    for(const kind of ['user_request','assistant_response'])if([...docs.values()].filter(d=>d.kind===kind).length!==1)fail('missing_or_duplicate_'+kind);
    const providerRequests=[...docs.values()].filter(d=>d.kind==='provider_request');
    for(const d of providerRequests){
      const requestDocs=[...docs.values()].filter(x=>x.meta.providerRequestId===d.meta.providerRequestId);
      if(!d.meta.providerRequestId){fail('missing_provider_request_id');continue;}
      const result=requestDocs.filter(x=>['provider_response','provider_transport_failure'].includes(x.kind));
      if(result.length!==1){fail('missing_or_duplicate_provider_outcome');continue;}
      if(result[0].kind==='provider_response'){
        const usages=requestDocs.filter(x=>x.kind==='provider_usage');
        if(usages.length!==1){fail('missing_or_duplicate_provider_usage');continue;}
        try{const u=JSON.parse(usages[0].text);if(result[0].meta.httpStatus>=200&&result[0].meta.httpStatus<300&&!u.available)fail('successful_provider_usage_missing');}catch{fail('invalid_usage_record');}
      }
    }
    if(!scoped.some(e=>e.event==='falco_chat'))fail('missing_chat_summary');
    if(manifest.status==='ok'&&manifest.providers?.providerRequestCount>providerRequests.length)fail('provider_request_count_mismatch');
    summaries.push({requestId,status:manifest.status,documents:docs.size,providerRequests:providerRequests.length,usage:manifest.usage});
  }
  return {status:issues.length?'FAIL':'PASS',expectedInteractions:new Set(expectedIds).size,issues,summaries};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [file,...ids]=process.argv.slice(2);
  if(!file||!ids.length){console.error('Usage: node scripts/check-interaction-evidence.mjs <studio-telemetry.json> <expected-request-id> [...]');process.exitCode=2;}
  else{try{const input=JSON.parse(await fs.readFile(file,'utf8'));const result=verifyInteractionEvidence(Array.isArray(input)?input:input.events,ids);console.log(JSON.stringify(result,null,2));if(result.status!=='PASS')process.exitCode=1;}catch(e){console.error('Evidence verification failed: '+e.message);process.exitCode=2;}}
}

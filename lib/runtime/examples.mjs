import fs from 'node:fs/promises';
import path from 'node:path';
import { sha256 } from './runtime-manifest.mjs';
import { applyProjectFiles } from '../projects/project-files.mjs';
import { normalizeExamples, emptyExamples, exampleSource, assertExampleBudget } from '../../templates/worker/src/examples.mjs';
export {normalizeExamples,emptyExamples,exampleSource,assertExampleBudget};
export const EXAMPLES_FILE='src/examples-data.mjs';
export const EXAMPLES_BINDING='FALCO_EXAMPLES_SHA';
export function exampleHash(library){return sha256(JSON.stringify(library));}
export function applyExamplesBinding(config,library){
  if(JSON.stringify(library)===JSON.stringify(emptyExamples()) && config.vars[EXAMPLES_BINDING]===undefined)delete config.vars[EXAMPLES_BINDING];
  else config.vars[EXAMPLES_BINDING]=exampleHash(library);
}
export async function readProjectExamples(output,config,actions,content){
  let source;
  try {const p=path.join(output,EXAMPLES_FILE), st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink()||st.size>256000)throw Error('Invalid Examples source file.');source=await fs.readFile(p,'utf8');}
  catch(e){if(e.code!=='ENOENT')throw e;}
  let library=emptyExamples();
  if(source!==undefined){const match=source.match(/^export const falcoExamplesJson = (.+);\r?$/m);if(!match)throw Error('Examples source is not Factory-generated.');let raw;try{raw=JSON.parse(match[1]);}catch{throw Error('Examples source is invalid.');}if(typeof raw!=='string')throw Error('Examples source must be a JSON string.');library=normalizeExamples(raw,actions);}
  const expected=config.vars?.[EXAMPLES_BINDING];
  if(expected!==undefined ? expected!==exampleHash(library) : JSON.stringify(library)!==JSON.stringify(emptyExamples()))throw Error('Examples source and configuration checksum differ. Restore or reload the matching source.');
  assertExampleBudget(content.knowledgeMode,content,library);
  return library;
}
export async function writeExamples(project,library){
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  if(config.name!==project.name||config.account_id!== (project.accountId||undefined) && (config.account_id||'')!== (project.accountId||''))throw Error('Worker target changed; Examples update refused.');
  applyExamplesBinding(config,library);
  await applyProjectFiles(project.output,new Map([[EXAMPLES_FILE,exampleSource(library)],['wrangler.json',JSON.stringify(config,null,2)+'\n']]),{reason:'before-examples-update'});
}

// A recovered library is not silently deployed through a pre-Examples runtime.
export async function assertExamplesRuntime(project,config){
  if(config.vars?.[EXAMPLES_BINDING]===undefined)return;
  const source=await fs.readFile(path.join(project.output,'src/index.mjs'),'utf8');
  if(!source.includes("from './examples.mjs'")||!source.includes("from './examples-data.mjs'"))throw Error('Upgrade the Worker runtime before deploying Examples.');
  const actions=JSON.parse(config.vars.CLIENT_ACTIONS_JSON??'[]');
  await readProjectExamples(project.output,config,actions,{...project,knowledgeMode:config.vars.KNOWLEDGE_MODE??project.knowledgeMode??'embedded'});
}

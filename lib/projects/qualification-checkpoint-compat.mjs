import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256} from '../runtime/runtime-manifest.mjs';

const factoryRoot=fileURLToPath(new URL('../../',import.meta.url));
const LEGACY_MANIFESTS=[
  {path:'samy-qa/compatibility/factory-1.12.25-checkpoint-manifest.json',sha256:'a37e23a27c45ebb6318d5ab728d8e2f82aa21b058b57d8e9d5a86e278e714439',version:'1.12.25',algorithm:'candidateHash-v1.12.25',fileCount:141},
  {path:'samy-qa/compatibility/factory-1.12.31-checkpoint-manifest.json',sha256:'430066bee11355342edcd186ac5f450d91a73dbfe91fea41c4fddd819e1eb01d',version:'1.12.31',algorithm:'candidateHash-v1.12.31',fileCount:148}
];
const PROJECT_CONFIG_FILES=['wrangler.json','package.json','package-lock.json','.falco-generated.json','.falco-runtime.json','.falco-knowledge.json','.falco-sections.json'];

async function safeFile(file){
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4*1024*1024)throw new Error('Unsafe checkpoint compatibility input.');
  return fs.readFile(file);
}
async function projectTree(directory,prefix=''){
  const stat=await fs.lstat(directory);
  if(!stat.isDirectory()||stat.isSymbolicLink())throw new Error('Unsafe project source directory.');
  const output=[];
  for(const entry of (await fs.readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
    const name=prefix+entry.name,file=path.join(directory,entry.name);
    if(entry.isDirectory())output.push(...await projectTree(file,name+'/'));
    else if(entry.isFile())output.push([name,sha256(await safeFile(file))]);
    else throw new Error('Unsafe project source entry.');
  }
  return output;
}

/**
 * Narrowly-scoped bridges for interrupted v1.12.25 and v1.12.31 Copilot runs.
 * It only returns an alias when all scenario-semantic files remain byte-identical
 * and the generated Worker source/configuration reproduces the old candidate hash.
 * This is not a general cross-version checkpoint bypass.
 */
export async function legacyCheckpointArtifactHashes(project){
  if(project?.name!=='falco-studio-copilot'||typeof project.output!=='string')return [];
  const aliases=[];
  for(const legacy of LEGACY_MANIFESTS){
    try{
      const raw=await safeFile(path.join(factoryRoot,legacy.path));
      if(sha256(raw)!==legacy.sha256)continue;
      const manifest=JSON.parse(raw.toString('utf8'));
      if(manifest?.schemaVersion!==1||manifest.factoryVersion!==legacy.version||manifest.algorithm!==legacy.algorithm||
        !Array.isArray(manifest.files)||manifest.files.length!==legacy.fileCount||!manifest.resumeSemantics||typeof manifest.resumeSemantics!=='object')continue;
      let semanticsMatch=true;
      for(const [relative,expected] of Object.entries(manifest.resumeSemantics)){
        if(typeof relative!=='string'||typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)){semanticsMatch=false;break;}
        const actual=sha256(await safeFile(path.join(factoryRoot,relative.replace(/^falco-qa\//,'samy-qa/'))));
        if(actual!==expected){semanticsMatch=false;break;}
      }
      if(!semanticsMatch)continue;
      const files=await projectTree(path.join(project.output,'src'),'src/');
      for(const name of PROJECT_CONFIG_FILES){
        const file=path.join(project.output,name);
        let stat;try{stat=await fs.lstat(file);}catch(error){if(error.code==='ENOENT')continue;throw error;}
        if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Unsafe project configuration file.');
        files.push([name,sha256(await safeFile(file))]);
      }
      files.push(...manifest.files);
      const artifactHash=sha256(JSON.stringify({name:project.name,accountId:project.accountId,authProfile:project.authProfile||'',files}));
      aliases.push({artifactHash,factoryVersion:legacy.version});
    }catch{/* An invalid or incomplete legacy manifest must fail closed. */}
  }
  return aliases;
}

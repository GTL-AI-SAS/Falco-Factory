import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';

const BINDING=/^[A-Z][A-Z0-9_]{2,63}$/;
const DPAPI_TIMEOUT_MS=15_000;
const DPAPI_MAX_STDOUT_BYTES=64*1024;
const validSecret=value=>typeof value==='string'&&value.length>=8&&value.length<=1024&&value.trim()===value&&!/[\u0000-\u001f\u007f]/.test(value);
const profileDir=(root,folder)=>path.join(root,'.falco-operations','qualification-runs',folder);

/** Run one bounded Windows DPAPI operation. The injectable process options keep
 * stream wiring, EOF delivery and timeout cleanup testable without Windows. */
export function runPowerShell(mode,input,{
  platform=process.platform,
  spawnProcess=spawn,
  timeoutMs=DPAPI_TIMEOUT_MS,
  maxStdoutBytes=DPAPI_MAX_STDOUT_BYTES
}={}){
  if(platform!=='win32')throw new Error('Secure Live credential storage is currently supported on Windows through the current-user DPAPI vault.');
  if(mode!=='protect'&&mode!=='unprotect')throw new Error('Unsupported Windows DPAPI operation.');
  if(!Buffer.isBuffer(input))throw new Error('Windows DPAPI input must be a Buffer.');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60_000)throw new Error('Windows DPAPI timeout must be between 1 and 60000 milliseconds.');
  if(!Number.isSafeInteger(maxStdoutBytes)||maxStdoutBytes<1||maxStdoutBytes>1024*1024)throw new Error('Windows DPAPI output limit is invalid.');

  const script=`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $raw=[Console]::In.ReadToEnd(); $bytes=[Convert]::FromBase64String($raw); $entropy=[Text.Encoding]::UTF8.GetBytes('GTL-AI-FALCO-LIVE-CREDENTIALS-v1'); if('${mode}' -eq 'protect'){$out=[Security.Cryptography.ProtectedData]::Protect($bytes,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)}else{$out=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)}; [Console]::Out.Write([Convert]::ToBase64String($out));`;

  return new Promise((resolve,reject)=>{
    let child;
    try{
      child=spawnProcess('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
        windowsHide:true,
        // stderr must be piped and drained: ignore would make child.stderr null.
        stdio:['pipe','pipe','pipe']
      });
    }catch{
      reject(new Error('Windows DPAPI secure credential storage is unavailable.'));
      return;
    }

    if(!child?.stdin||!child?.stdout||!child?.stderr){
      try{child?.kill?.();}catch{}
      reject(new Error('Windows DPAPI secure credential storage could not initialize its process streams.'));
      return;
    }

    let stdout='',stdoutBytes=0,settled=false,timer;
    const cleanup=()=>{
      clearTimeout(timer);
      child.removeListener('error',onChildError);
      child.removeListener('close',onClose);
      child.stdin.removeListener('error',onStreamError);
      child.stdout.removeListener('data',onStdout);
      child.stdout.removeListener('error',onStreamError);
      child.stderr.removeListener('data',onStderr);
      child.stderr.removeListener('error',onStreamError);
    };
    const finish=(error,value,{terminate=false}={})=>{
      if(settled)return;
      settled=true;
      cleanup();
      if(terminate){
        try{child.kill();}catch{}
        try{child.stdin.destroy();}catch{}
      }
      if(error)reject(error);else resolve(value);
    };
    const onChildError=()=>finish(new Error('Windows DPAPI secure credential storage is unavailable.'),undefined,{terminate:true});
    const onStreamError=()=>finish(new Error('Windows DPAPI credential exchange failed.'),undefined,{terminate:true});
    const onStdout=chunk=>{
      stdoutBytes+=Buffer.byteLength(chunk,'utf8');
      if(stdoutBytes>maxStdoutBytes){
        finish(new Error('Windows DPAPI returned more data than the allowed output limit.'),undefined,{terminate:true});
        return;
      }
      stdout+=chunk;
    };
    // Drain stderr to prevent a verbose child from blocking on a full pipe.
    const onStderr=()=>{};
    const onClose=code=>{
      if(code!==0){
        finish(new Error('Windows DPAPI could not access the current-user credential vault.'));
        return;
      }
      const encoded=stdout.trim();
      if(!encoded||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)){
        finish(new Error('Windows DPAPI returned an invalid credential payload.'));
        return;
      }
      const output=Buffer.from(encoded,'base64');
      if(output.toString('base64')!==encoded){
        output.fill(0);
        finish(new Error('Windows DPAPI returned an invalid credential payload.'));
        return;
      }
      finish(null,output);
    };

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.on('error',onChildError);
    child.on('close',onClose);
    child.stdin.on('error',onStreamError);
    child.stdout.on('data',onStdout);
    child.stdout.on('error',onStreamError);
    child.stderr.on('data',onStderr);
    child.stderr.on('error',onStreamError);

    timer=setTimeout(()=>finish(new Error('Windows DPAPI credential operation timed out.'),undefined,{terminate:true}),timeoutMs);
    try{
      // PowerShell reads stdin to EOF. Calling end() is required; merely writing
      // the base64 payload leaves ReadToEnd() blocked forever.
      child.stdin.end(Buffer.from(input).toString('base64'));
    }catch{
      finish(new Error('Windows DPAPI credential input could not be delivered.'),undefined,{terminate:true});
    }
  });
}

export function liveResumeProfileSignature(project){
  return JSON.stringify({worker:project?.name,provider:project?.provider,model:project?.model,fallbackEnabled:project?.fallbackEnabled===true,
    fallbackProvider:project?.fallbackProvider??null,fallbackModel:project?.fallbackModel??null,fallbackOnRateLimit:project?.fallbackOnRateLimit===true,
    fallbackChain:Array.isArray(project?.fallbackChain)?project.fallbackChain.map(({provider,model,secretBinding,onRateLimit})=>({provider,model,secretBinding,onRateLimit:onRateLimit===true})):[]});
}

export async function saveLiveResumeProfile({root,folder,project,settings,credentials,requestCap}){
  if(!/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(folder||''))throw new Error('Invalid project folder for Live resume profile.');
  if(!settings||typeof settings!=='object'||Array.isArray(settings))throw new Error('Live resume settings are invalid.');
  if(!credentials||typeof credentials!=='object'||Array.isArray(credentials))throw new Error('Live resume credentials are invalid.');
  const safeCredentials={};for(const [binding,value] of Object.entries(credentials)){if(!BINDING.test(binding)||!validSecret(value))throw new Error('A Live provider credential is invalid.');safeCredentials[binding]=value;}
  if(!Object.keys(safeCredentials).length)throw new Error('No provider credentials were supplied for secure saving.');
  const dir=profileDir(root,folder);await fs.mkdir(dir,{recursive:true});
  const plaintext=Buffer.from(JSON.stringify(safeCredentials),'utf8');
  let encrypted;
  try{encrypted=await runPowerShell('protect',plaintext);}finally{plaintext.fill(0);}
  const temp=path.join(dir,`.credentials-${process.pid}-${Date.now()}.tmp`),vault=path.join(dir,'live-credentials.dpapi');
  try{
    await fs.writeFile(temp,encrypted,{mode:0o600});
    await fs.rename(temp,vault);
  }catch(error){
    await fs.rm(temp,{force:true}).catch(()=>{});
    throw error;
  }finally{encrypted.fill(0);}
  const profile={schemaVersion:1,worker:project.name,signature:liveResumeProfileSignature(project),settings:{
    scenarioDelayMs:settings.scenarioDelayMs,turnDelayMs:settings.turnDelayMs,fallbackDelayMs:settings.fallbackDelayMs,
    adaptiveQuotaHandling:settings.adaptiveQuotaHandling,maxRateLimitRetries:settings.maxRateLimitRetries,
    evaluator:settings.evaluator,requestCap},savedAt:new Date().toISOString(),credentialBindings:Object.keys(safeCredentials)};
  await fs.writeFile(path.join(dir,'live-resume-profile.json'),JSON.stringify(profile,null,2),{mode:0o600});
  return {saved:true,credentialBindings:Object.keys(safeCredentials)};
}

export async function loadLiveResumeProfile({root,folder,project}){
  const dir=profileDir(root,folder);let profile;
  try{profile=JSON.parse(await fs.readFile(path.join(dir,'live-resume-profile.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return {available:false,reason:'No saved Live resume configuration.'};throw new Error('Saved Live resume configuration is unreadable.');}
  if(profile.schemaVersion!==1||profile.worker!==project?.name||profile.signature!==liveResumeProfileSignature(project))return {available:false,reason:'Saved Live configuration no longer matches this Worker. Start a fresh run.'};
  let encrypted;try{encrypted=await fs.readFile(path.join(dir,'live-credentials.dpapi'));}catch{return {available:false,reason:'Securely saved provider credentials are unavailable. Re-enter them to start a fresh run.'};}
  let credentials;
  try{
    const plaintext=await runPowerShell('unprotect',encrypted);
    try{credentials=JSON.parse(plaintext.toString('utf8'));}finally{plaintext.fill(0);}
  }catch{return {available:false,reason:'Windows could not unlock the saved credentials for this user. Re-enter them to start a fresh run.'};}
  if(!credentials||typeof credentials!=='object'||Array.isArray(credentials)||Object.entries(credentials).some(([key,value])=>!BINDING.test(key)||!validSecret(value)))return {available:false,reason:'Saved credential vault failed validation.'};
  return {available:true,profile,credentials};
}

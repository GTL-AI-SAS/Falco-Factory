import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough,Writable} from 'node:stream';
import {liveResumeProfileSignature,loadLiveResumeProfile,runPowerShell,saveLiveResumeProfile} from '../../falco-qa/lib/live-resume-profile.mjs';

const project={name:'falco-example',provider:'gemini',model:'gemini-3.5-flash-lite',fallbackEnabled:true,fallbackChain:[
  {provider:'openai',model:'gpt-4.1-mini',secretBinding:'FALCO_FALLBACK_1_API_KEY',onRateLimit:true}
]};
const settings={scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRateLimitRetries:3,evaluator:{enabled:false}};

async function withTemporaryRoot(run){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-resume-profile-'));
  try{return await run(root);}finally{await fs.rm(root,{recursive:true,force:true});}
}


function fakePowerShellChild(){
  let input='';
  let stdinEnded=false;
  const child=new EventEmitter();
  child.stdin=new Writable({
    write(chunk,encoding,callback){input+=chunk.toString();callback();},
    final(callback){stdinEnded=true;callback();}
  });
  child.stdout=new PassThrough();
  child.stderr=new PassThrough();
  child.kill=()=>{child.killed=true;return true;};
  return {child,get input(){return input;},get stdinEnded(){return stdinEnded;}};
}

test('Windows DPAPI subprocess pipes stderr and closes stdin after sending the payload',async()=>{
  const fake=fakePowerShellChild();let spawnOptions;
  const result=await runPowerShell('protect',Buffer.from('secret'),{
    platform:'win32',timeoutMs:1000,
    spawnProcess:(command,args,options)=>{
      assert.equal(command,'powershell.exe');
      assert.ok(args.includes('-NonInteractive'));
      spawnOptions=options;
      setImmediate(()=>{
        fake.child.stdout.end('YWJj');
        fake.child.stderr.end();
        fake.child.emit('close',0,null);
      });
      return fake.child;
    }
  });
  assert.deepEqual(spawnOptions.stdio,['pipe','pipe','pipe']);
  assert.equal(fake.input,'c2VjcmV0');
  assert.equal(fake.stdinEnded,true);
  assert.deepEqual(result,Buffer.from('abc'));
});

test('Windows DPAPI subprocess is terminated when its bounded execution timeout expires',async()=>{
  const fake=fakePowerShellChild();
  await assert.rejects(runPowerShell('unprotect',Buffer.from('ciphertext'),{
    platform:'win32',timeoutMs:10,spawnProcess:()=>fake.child
  }),/timed out/);
  assert.equal(fake.child.killed,true);
  assert.equal(fake.child.stdin.destroyed,true);
});

test('Windows DPAPI subprocess rejects oversized stdout and terminates the child',async()=>{
  const fake=fakePowerShellChild();
  const pending=runPowerShell('protect',Buffer.from('secret'),{
    platform:'win32',timeoutMs:1000,maxStdoutBytes:4,spawnProcess:()=>{
      setImmediate(()=>fake.child.stdout.write('QUJDRA=='));
      return fake.child;
    }
  });
  await assert.rejects(pending,/output limit/);
  assert.equal(fake.child.killed,true);
});

test('Windows DPAPI subprocess rejects spawn errors without leaving a child running',async()=>{
  const fake=fakePowerShellChild();
  const pending=runPowerShell('protect',Buffer.from('secret'),{
    platform:'win32',timeoutMs:1000,spawnProcess:()=>{
      setImmediate(()=>fake.child.emit('error',new Error('spawn failed')));
      return fake.child;
    }
  });
  await assert.rejects(pending,/unavailable/);
  assert.equal(fake.child.killed,true);
});

test('Live resume profile signature changes when provider configuration changes',()=>{
  assert.equal(liveResumeProfileSignature(project),liveResumeProfileSignature(structuredClone(project)));
  assert.notEqual(liveResumeProfileSignature(project),liveResumeProfileSignature({...project,model:'gemini-new'}));
  assert.notEqual(liveResumeProfileSignature(project),liveResumeProfileSignature({...project,fallbackChain:[]}));
});

if(process.platform==='win32'){
  test('Live resume credentials round-trip through current-user Windows DPAPI without plaintext persistence',async()=>withTemporaryRoot(async root=>{
    const credentials={GEMINI_API_KEY:'test-provider-key-123456',FALCO_FALLBACK_1_API_KEY:'test-fallback-key-abcdef'};
    await saveLiveResumeProfile({root,folder:'falco-example',project,settings,credentials,requestCap:144});

    const dir=path.join(root,'.falco-operations','qualification-runs','falco-example');
    const vault=await fs.readFile(path.join(dir,'live-credentials.dpapi'));
    const profileText=await fs.readFile(path.join(dir,'live-resume-profile.json'),'utf8');
    for(const secret of Object.values(credentials)){
      assert.equal(vault.includes(Buffer.from(secret)),false,'DPAPI vault must not contain plaintext credentials');
      assert.equal(profileText.includes(secret),false,'profile JSON must not contain plaintext credentials');
    }

    const restored=await loadLiveResumeProfile({root,folder:'falco-example',project});
    assert.equal(restored.available,true);
    assert.deepEqual(restored.credentials,credentials);
    assert.equal(restored.profile.settings.requestCap,144);
    assert.equal(restored.profile.settings.scenarioDelayMs,60000);
  }));
}else{
  test('Live resume profile fails closed without an OS-protected credential backend',async()=>withTemporaryRoot(async root=>{
    await assert.rejects(saveLiveResumeProfile({root,folder:'falco-example',project,settings,
      credentials:{GEMINI_API_KEY:'test-provider-key-123456'},requestCap:144}),/supported on Windows/);
    assert.deepEqual(await loadLiveResumeProfile({root,folder:'falco-example',project}),
      {available:false,reason:'No saved Live resume configuration.'});
    const dir=path.join(root,'.falco-operations','qualification-runs','falco-example');
    await assert.rejects(fs.access(path.join(dir,'live-credentials.dpapi')));
    await assert.rejects(fs.access(path.join(dir,'live-resume-profile.json')));
  }));
}

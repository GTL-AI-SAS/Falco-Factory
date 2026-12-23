/** Safe in-place runtime upgrade to the official v1.16.2 runtime. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { recoveryPath } from '../projects/recovery.mjs';
import { runtimeFiles, runtimeManifest } from './runtime-manifest.mjs';
import { atomicJson, optionalStat } from '../projects/project-files.mjs';
import { sameSource, sourceFingerprint } from './source-text.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Exact fingerprints from published Factory releases and reviewed legacy module sets.
// Never use substring matching to authorize overwriting developer-customized code.
const known = Object.freeze({
  "src/telemetry.mjs": ["529e8c2ac070467f01fda481502795c70feb565967b60e8c731606b872265b8e","637b02ee342c92bacea77006e4fe7dad79b11f5a37017e870811fa9eaece30d0"],
  "src/examples.mjs": ["87fdb15680aceb6dac382ba9cc60bba2def07f4e761c14e2add066128a8f226d"],
  "src/entry.mjs": ["55bc457bc14ef9aec9f4667fa4bae831be8512744863e8fef09790da43ac45f0"],
  "src/budget-object.mjs": ["781e2e57b2a104bde209475b846725aedae953af26e895a4904b2836210144fd"],
  "src/action-contract.mjs": ["0b7c0bab357688bbd8d8114c5dd6b51427c8b7184a4e53389b3dcd8fafebbeb3","3ff4bac821bba4361c939434c17ba8923a8a583256c6b2e78b5f664a7a9553d2"],
  // Exact Worker runtime 1.15.0/1.16.0 source, before split long goals were rejoined.
  "src/context-retrieval.mjs": ["59bcce1eca8f1670e8360ed390d7ee3611b80accd75c863caf2019a0033a4a54"],
  "src/index.mjs": [
    // Exact Worker runtime 1.16.1 source, before structured Gemini output and format repair.
    "9956260c9737b62d099f98d1d747f6ebfb271ce5ec74c0fe854e5bb523664859",
    // Exact Worker runtime 1.16.0 source.
    "348c32a45f3827a3c4d42c6915a90c11ca2f9d41663594375d53a34a3e2a7826",
    "be5814a1e02550143893999f716c9ad93173b8f3f256bcb7fe330b6b7f641023",
    "18a2d81dfa2fa8b67da0b5b4f61e74d43f7bb1f13122820f8621eb5d46f8dbd8",
    "dd7078d32a9b62c49a1f508842bf198a8298ddd7d5d685735de84a98e9bbf6a6",
    "a86722dc6b9202c037c6c321f3a29aca6c4bec415d4aa26f1cf98987486fdb56",
    "3c57678579ad4c5b2e2e0e237d3f867863cb363ae8e07b76041a8e24a3849234",
    "b3adebaa48e13a376e066e2f03135d5edae1d1a69e2ace5d4efe98d76fd81f9c",
    "346024374e9431d370815af078207da52f7b977e1490b7c33ea59e657e033ad9",
    "611fed099761f2e3dd67916035581db2ea832e32565c900f4d525ecfdb8c703c",
    "97ca03ffe8b9f86eda3f7a2f2b1eec6d913d7da04abdbd3e82853af3b7294df5",
    "770723c0ae941962a1bb6e0f66101ab2574488875455be63b2efadc0064a9266",
    "43ab112804c5dd0e48303981dfed94eba119a4e874e9c2c8ec88aae941dda021",
    "fd358c485b89dfc8dd57b9c0dee2ea470fe10082b60782c4ea6f1d7d811eba48",
    // Exact pre-quota-classification source observed in the v1.12.9-generated
    // falco-studio-copilot. Diff review showed only the canonical quota telemetry delta.
    "f496ee45e25e55125c483b2cf5136c39caf927ab342218342b847f426c6c12eb",
    // Exact Factory 1.12.40 / Worker runtime 1.14.0 source, before context planning.
    "34b48a5465bfc12a6ea373b46448c9cfbc0c31bb11decb90744242dab7db855f"
  ],
  "src/operations.mjs": ["607ccaaaf4efd76ad83a28d3c4322aee0fb64b451156f9cac86e1b5f067222ed","6dde1b76ffc4beeeb76ae5cb913639a483f994f4d777800f7b65b2641ad295c2"],
  "src/knowledge-store.mjs": [
    "eaba3d75dbc95ce818dfda71c550178b0a6f6123049f888b23ebdfedb3451840",
    "69b7aa3aaa8e16aad419ca0a50bf6e4102aaf2b38e9ac6a00093fd1ac39abd54",
    "b96a1a90f8b61ce951c559325b563bad405644121ce7e8d14c28e75c0694d3be"
  ],
  "src/client-actions.mjs": [
    // Exact Worker runtime 1.15.0/1.16.0/1.16.1 source.
    "33ae7b8b5929f1fc6f4e4e634e0007e528c4bc9c489b1028a279e7a26e91db22",
    "bd3383986904b3f00144a951ccc294efeb558318b8b14a7967cc825bfe0ebaea",
    "5f54dfe4f11693a61ddc8526c001f930c9d1eea7ef761372e13d36acf7b223a1",
    "b3480ccf31d3a9961ed924afd92ee40a0df6c4d71ccc1d70d1e1e7525c2161c1",
    "47a21a7c3d40fd97052533b4a25c7c6e5b19f4b7913091bc0325100e21ba6978",
    "4c3544934c26a41ca7ca07c0d218316c582ea64bc08a45e28b90ce55a250cf1d",
    "a9df34ab2c8e4f97b55341084044314e9bf1e9ab3a52091829c8f36184f8bf22",
    "269ff25981bbd4e3a2dd623579557fc6d4812bf4eaa411d70747709a03c93a41",
    // Exact Factory 1.12.40 / Worker runtime 1.14.0 action-prompt source.
    "12ecffca67a62dbeadada5e6c07ef62ee4eecfa55649a78a36a88f8ffa8229c1"
  ],
  "src/providers/index.mjs": [
    "1b99ea9ea2d4559d0b9333a946126b7a674127f7904f3ad9f88af893388a1434",
    "ed05f97672649de4333202e0ab7ea5cee1f3adb2d4ac8a071ae898f4ef18bb93"
  ],
  "src/providers/orchestrator.mjs": [
    // Exact Worker runtime 1.16.0/1.16.1 source.
    "4ed8bb32f21a5b5f8b814e34046c2c99b196775c6fd452e7eecd790adc8882ca",
    "3660d448fd3ecbbaf9d8d61a4fb54a3b36851c364066259b0e6437333be8fb64",
    "460d170cf8ac54224f6b5dda069509d35ef2b524edc4978716b916bb08235d26",
    // Exact pre-quota-classification source paired with the legacy index/shared modules.
    "27c0d997a59008483ea42576e186154e02497e008da937ebce01c5a9500bcac6",
    // Exact canonical Factory 1.12.31 source, before the local-QA timeout profile.
    "dc6a3d856e4d2dd612ca21d8e979ffbc24171ac7539aca488bfc5732e264b644",
    // Exact Factory 1.12.40 / Worker runtime 1.14.0 provider-attempt source.
    "a04d5b3b22cd06edaec23b709bc39f55813f311f22f10432f21886a5c1a38cae"
  ],
  "src/providers/mock.mjs": [
    "787fcf53b1bf15c77daf7ad589492d523195d1e870f3f71f18c7af5f98ffe6c3"
  ],
  "src/providers/gemini.mjs": [
    "20ea83897ecd54c511ad656e8cc6b8f3b44d2b4f2dd10d71723884e7937c1655",
    "7fad82f0e27c5a0c94bddf6f3159b208ba0b383460018f181f00f59441afe3ce",
    "2d3b976359cf0ca6e68a37a6ff77f3e643cd0f99a2e7358d9eaf5beab26dd64e",
    "1abb71c1b90c5282a90bf02f61e9cf0f3f22d89125885c77e3b69d9c8faf4d61"
  ],
  "src/providers/openai.mjs": [
    "ee0b5315cc5d438029fc00b549354b5b3a3720a18eaa708210807aedc1c466bc",
    "69a3290eed97b91ae747b555bcd61f8a6b89ec6527ae57019b56eb41c93a2bd8",
    "68b9a0997749ea136674c162a460ae81b15380e0b2736e4f42485738d287029f",
    "a611fa6ed11bbc1608d531a28f61ba805ab3ed54fa57a010290646b429b0870e"
  ],
  "src/providers/anthropic.mjs": [
    "a6fb71627331f2f836908aa3f73af74e38a7cbabe1880fc0c3d8f051ad878931",
    "1b143b2f534a86bb6bdeccf0d3ba0ad8fef4076d934723ecb77495fe084d2352"
  ],
  "src/providers/shared.mjs": [
    "eb983273b29340345ecc5db77bedca1546ef553978b7665d4e30f0d36fa099a2",
    "9ad005e070937871be8a955f9997f620456702005eea5423c48446b9f7cc3f30",
    "eb983273b29340345ecc5db77bedca1546ef553978b7665d4e30f0d36fa099a2",
    "5dde8ef4a6b0a114f99432504ac4d52878298b57e04a5cefa93aefd638b6b315",
    // Exact pre-quota-classification source paired with the legacy index/orchestrator modules.
    "c1fb1498eecb0b64bd31c03edae46a2168f2be7308fbcf01ce55fdd1fdf548ee",
    // Exact canonical Factory 1.12.31 source, before the extended local-QA timeout cap.
    "f972a3006469090dfbd1ae18019fcb709a8901f739d0d03d3e200d967ace26b8"
  ]
});

export function isKnownRuntimeFingerprint(file, fingerprint) {
  return typeof fingerprint === 'string' && known[file]?.includes(fingerprint) === true;
}

// Exact, paired source sets accepted by the local-only falco-studio-copilot
// repair command. Pairing prevents a mixture of individually-known but
// unrelated historical modules from being treated as a reviewed release.
const localCopilotRepairProfiles = Object.freeze([
  Object.freeze({
    id: 'runtime-1.16.1-response-format',
    files: Object.freeze({
      'src/index.mjs': '9956260c9737b62d099f98d1d747f6ebfb271ce5ec74c0fe854e5bb523664859',
      'src/client-actions.mjs': '33ae7b8b5929f1fc6f4e4e634e0007e528c4bc9c489b1028a279e7a26e91db22',
      'src/providers/orchestrator.mjs': '4ed8bb32f21a5b5f8b814e34046c2c99b196775c6fd452e7eecd790adc8882ca'
    })
  }),
  Object.freeze({
    id: 'runtime-1.16.0-split-goal',
    files: Object.freeze({
      'src/index.mjs': '348c32a45f3827a3c4d42c6915a90c11ca2f9d41663594375d53a34a3e2a7826',
      'src/context-retrieval.mjs': '59bcce1eca8f1670e8360ed390d7ee3611b80accd75c863caf2019a0033a4a54',
      'src/client-actions.mjs': '33ae7b8b5929f1fc6f4e4e634e0007e528c4bc9c489b1028a279e7a26e91db22',
      'src/providers/orchestrator.mjs': '4ed8bb32f21a5b5f8b814e34046c2c99b196775c6fd452e7eecd790adc8882ca'
    })
  }),
  Object.freeze({id:"factory-1.12.42-full-observability",files:Object.freeze({"src/index.mjs": "be5814a1e02550143893999f716c9ad93173b8f3f256bcb7fe330b6b7f641023", "src/telemetry.mjs": "529e8c2ac070467f01fda481502795c70feb565967b60e8c731606b872265b8e", "src/providers/orchestrator.mjs": "3660d448fd3ecbbaf9d8d61a4fb54a3b36851c364066259b0e6437333be8fb64", "src/context-retrieval.mjs": "59bcce1eca8f1670e8360ed390d7ee3611b80accd75c863caf2019a0033a4a54", "src/client-actions.mjs": "33ae7b8b5929f1fc6f4e4e634e0007e528c4bc9c489b1028a279e7a26e91db22"})}),
  Object.freeze({
    id: 'legacy-pre-quota-three-file',
    files: Object.freeze({
      'src/index.mjs': 'f496ee45e25e55125c483b2cf5136c39caf927ab342218342b847f426c6c12eb',
      'src/providers/orchestrator.mjs': '27c0d997a59008483ea42576e186154e02497e008da937ebce01c5a9500bcac6',
      'src/providers/shared.mjs': 'c1fb1498eecb0b64bd31c03edae46a2168f2be7308fbcf01ce55fdd1fdf548ee'
    })
  }),
  Object.freeze({
    id: 'factory-1.12.31-provider-runtime',
    files: Object.freeze({
      'src/providers/orchestrator.mjs': 'dc6a3d856e4d2dd612ca21d8e979ffbc24171ac7539aca488bfc5732e264b644',
      'src/providers/shared.mjs': 'f972a3006469090dfbd1ae18019fcb709a8901f739d0d03d3e200d967ace26b8'
    })
  }),
  Object.freeze({
    id: 'factory-1.12.40-context-optimization',
    files: Object.freeze({
      'src/index.mjs': '34b48a5465bfc12a6ea373b46448c9cfbc0c31bb11decb90744242dab7db855f',
      'src/client-actions.mjs': '12ecffca67a62dbeadada5e6c07ef62ee4eecfa55649a78a36a88f8ffa8229c1',
      'src/examples.mjs': '87fdb15680aceb6dac382ba9cc60bba2def07f4e761c14e2add066128a8f226d',
      'src/providers/orchestrator.mjs': 'a04d5b3b22cd06edaec23b709bc39f55813f311f22f10432f21886a5c1a38cae',
      'src/telemetry.mjs': '637b02ee342c92bacea77006e4fe7dad79b11f5a37017e870811fa9eaece30d0'
    }),
    addedFiles: Object.freeze(['src/context-builder.mjs','src/context-retrieval.mjs'])
  })
]);

export function reviewedLocalCopilotRepairProfile(changes) {
  if (!Array.isArray(changes) || !changes.length) return null;
  const byFile = new Map(changes.map(change => [change?.file, change]));
  if (byFile.size !== changes.length) return null;

  for (const profile of localCopilotRepairProfiles) {
    const expectedFiles = Object.keys(profile.files);
    const addedFiles = profile.addedFiles ?? [];
    const requiredFiles = [...expectedFiles,...addedFiles];
    const missing = requiredFiles.some(file => !byFile.has(file));
    const invalid = expectedFiles.some(file => {
      const change = byFile.get(file);
      return typeof change?.oldSource !== 'string' || sourceFingerprint(change.oldSource) !== profile.files[file];
    });
    const invalidAddition = addedFiles.some(file => byFile.get(file)?.oldSource !== null);
    const unexpected = changes.some(change =>
      !requiredFiles.includes(change.file) &&
      !(change.file === 'src/examples-data.mjs' && change.oldSource === null)
    );
    if (missing || invalid || invalidAddition || unexpected) continue;
    return {
      id: profile.id,
      files: expectedFiles,
      ...(addedFiles.length ? { addedFiles } : {}),
      exactFingerprintsVerified: expectedFiles.length,
      optionalExamplesDataAddition: byFile.has('src/examples-data.mjs')
    };
  }
  return null;
}

async function readSource(dir, file) {
  const target = path.join(dir,file);
  const st = await fs.lstat(target).catch(() => null);
  if (!st?.isFile() || st.isSymbolicLink()) throw new Error(`Missing or non-regular Worker file: ${file}. Upgrade refused.`);
  return fs.readFile(target,'utf8');
}
export async function planRuntimeUpgrade(project) {
  const changes=[];
  for (const file of runtimeFiles) {
    const current = await optionalStat(path.join(project.output, file)) ? await readSource(project.output, file) : null;
    if (current === null && !['src/telemetry.mjs','src/knowledge-store.mjs','src/operations.mjs','src/entry.mjs','src/budget-object.mjs','src/action-contract.mjs','src/providers/anthropic.mjs','src/providers/orchestrator.mjs','src/examples.mjs','src/context-builder.mjs','src/context-retrieval.mjs'].includes(file)) throw new Error(`Missing protected runtime file ${file}.`);
    const next=await readSource(path.join(root,'templates/worker'),file);
    if (current !== null && sameSource(current, next)) continue;
    if (current !== null && !isKnownRuntimeFingerprint(file, sourceFingerprint(current))) throw new Error(`Customized or unknown Worker file ${file}. Automatic runtime upgrade refused; no files modified.`);
    changes.push({file,oldSource:current,newSource:next});
  }
  const dataFile='src/examples-data.mjs';
  if (!(await optionalStat(path.join(project.output,dataFile)))) changes.push({file:dataFile,oldSource:null,newSource:await readSource(path.join(root,'templates/worker'),dataFile)});
  return {needed:changes.length>0,changes};
}

// Preview-only planning: preserve custom modules, upgrade only recognized legacy
// modules in the snapshot. This does not authorize an in-place production upgrade.
export async function planPreviewRuntime(snapshot) {
  const sources = new Map(snapshot);
  for (const file of runtimeFiles) {
    const current = sources.get(file);
    const next = await readSource(path.join(root,'templates/worker'),file);
    if (current === undefined && ['src/telemetry.mjs','src/knowledge-store.mjs','src/operations.mjs','src/entry.mjs','src/budget-object.mjs','src/action-contract.mjs','src/providers/anthropic.mjs','src/providers/orchestrator.mjs','src/examples.mjs','src/context-builder.mjs','src/context-retrieval.mjs'].includes(file)) sources.set(file,next);
    else if (current !== undefined && isKnownRuntimeFingerprint(file, sourceFingerprint(current))) sources.set(file,next);
  }
  // Test Lab uses fictional actions and knowledge, never production demonstrations.
  sources.set('src/examples-data.mjs',await readSource(path.join(root,'templates/worker'),'src/examples-data.mjs'));
  return sources;
}
async function atomicWrite(target, text) {
  const temp = target+'.'+randomUUID()+'.tmp';
  try { await fs.writeFile(temp,text,{flag:'wx'}); await fs.rename(temp,target); }
  finally { await fs.rm(temp,{force:true}); }
}
export async function applyRuntimeUpgrade(project, plan, snapshotId) {
  if (!plan.needed) return {upgraded:false,files:[]};
  if (!/^[a-f0-9-]{36}$/i.test(snapshotId)) throw new Error('Invalid backup identifier.');
  // Revalidate ALL hashes before mutating ANY managed source.
  for (const entry of plan.changes) {
    const current=entry.oldSource===null ? await fs.readFile(path.join(project.output,entry.file),'utf8').catch(e=>e.code==='ENOENT'?null:Promise.reject(e)) : await readSource(project.output,entry.file);
    if (current !== entry.oldSource) throw new Error(`Source changed during preflight (${entry.file}). Reload Worker before retrying.`);
  }
  const backupDir=await recoveryPath(project.output,snapshotId,'.runtime-source');
  await fs.mkdir(backupDir,{recursive:false,mode:0o700});
  for (const entry of plan.changes) {
    const backup=path.join(backupDir,entry.file);
    await fs.mkdir(path.dirname(backup),{recursive:true});
    if (entry.oldSource !== null) await fs.writeFile(backup,entry.oldSource,{flag:'wx',mode:0o600});
  }
  for (const entry of plan.changes) await atomicWrite(path.join(project.output,entry.file),entry.newSource);
  const sources = await Promise.all(runtimeFiles.map(async file => [file, await readSource(project.output, file)]));
  await atomicJson(path.join(project.output, '.falco-runtime.json'), runtimeManifest(sources));
  return {upgraded:true,files:plan.changes.map(x=>x.file),backupDir};
}

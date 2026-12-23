// A diagnostic subset never changes the gate. A counted subset goes through runCountedRerun,
// which needs three consecutive passes per failed scenario. Neither uses the full checkpoint.
export const COUNTED_REPEATS=3;
export function normalizeDiagnosticSelection(raw){
  if(!raw||!Array.isArray(raw.ids)||raw.ids.length<1||raw.ids.length>100||raw.ids.some(id=>typeof id!=='string'||!/^[A-Z0-9][A-Z0-9_-]{1,99}$/i.test(id))||new Set(raw.ids).size!==raw.ids.length||!Number.isInteger(raw.repeats)||raw.repeats<1||raw.repeats>5)throw Error('Select 1–100 unique scenario IDs and 1–5 repetitions.');
  if(raw.counted!==undefined&&typeof raw.counted!=='boolean')throw Error('The counted selection must be a boolean.');
  return raw.counted===true?{ids:[...raw.ids],repeats:COUNTED_REPEATS,counted:true}:{ids:[...raw.ids],repeats:raw.repeats};
}
export function selectDiagnosticSuite(suite,raw){
  const selection=normalizeDiagnosticSelection(raw);const live=suite.live.filter(c=>selection.ids.includes(c.id));
  if(live.length!==selection.ids.length)throw Error('Selected scenario is not in the current qualification suite.');
  return {...suite,live,repeats:selection.repeats};
}

export async function runDiagnosticOnly({selection,readStatus,run}){
  const current=await readStatus();
  if(!current.suite||current.status==='STALE')throw Error('Import the qualification suite for the current candidate first.');
  const suite=selectDiagnosticSuite(current.suite,selection);
  const evidence=await run(suite,{artifactHash:current.artifactHash,suiteHash:current.suiteHash});
  const after=await readStatus();
  if(after.artifactHash!==current.artifactHash||after.suiteHash!==current.suiteHash)throw Error('Candidate changed during diagnostic run.');
  return {status:'DIAGNOSTIC_ONLY',productionReady:after.productionReady,artifactHash:after.artifactHash,live:evidence};
}

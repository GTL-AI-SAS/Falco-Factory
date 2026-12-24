import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLiveResumeDialogHarness,liveResumeBrowserScenario} from './live-resume-dialog-harness.mjs';
let chromium;
try { ({chromium}=await import('playwright')); } catch {}
test('Live resume browser scenario is exported as an executable function',()=>{
  assert.equal(typeof liveResumeBrowserScenario,'function','browser scenario must be passed to Playwright as an executable function, not a source string');
});
test('Live AI authorization dialog submits saved-vault resume and restores validation for fresh and diagnostic runs',async t=>{
  if(!chromium)return t.skip('Playwright is not installed. Run npm ci before browser QA.');
  let browser;
  try{browser=await chromium.launch({headless:true,...(process.env.FALCO_CHROMIUM?{executablePath:process.env.FALCO_CHROMIUM}:{})});}
  catch(error){return t.skip(`Playwright browser binary unavailable: ${error.message}`);}
  try{
    const page=await browser.newPage();
    const {html,script}=await buildLiveResumeDialogHarness();
    await page.setContent(html);await page.evaluate(script);
    assert.deepEqual(await page.evaluate(liveResumeBrowserScenario),{passed:true,submittedRequests:2});
  }finally{await browser.close();}
});

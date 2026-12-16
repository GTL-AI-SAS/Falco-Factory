/**
 * EDITABLE PRESENTATION CONTROLLER. Replace the markup and CSS however you wish.
 * Keep the transport (../core/falco-client.js) intact and preserve its API contract.
 * To build a completely custom UI, import createFalcoClient directly (see AGENT_GUIDE.md).
 */
import { createFalcoClient } from '../core/falco-client.js';
import { runSequentialActionWorkflow, confirmBoundActionDetailed } from '../core/falco-workflow.js';
import { falcoConfig } from '../config/falco.config.js';
import { createActionController } from '../actions/action-controller.js';
import { falcoActions } from '../actions/actions.manifest.js';

let instanceCount = 0;
export async function mountFalcoWidget(target, overrides = {}) {
  const mount = typeof target === 'string' ? document.querySelector(target) : target;
  if (!(mount instanceof Element)) throw new Error('Falco mount target not found.');
  const config = { ...falcoConfig, ...overrides };
  const templateUrl = new URL('./falco-widget.html', import.meta.url);
  const templateResponse = await fetch(templateUrl);
  if (!templateResponse.ok) throw new Error(`Cannot load Falco HTML template (HTTP ${templateResponse.status}).`);
  const html = await templateResponse.text();
  const holder = document.createElement('template');
  holder.innerHTML = html; // Trusted, same-origin local source file — never user/provider text.
  const root = holder.content.querySelector('[data-falco-widget]');
  if (!root) throw new Error('Missing [data-falco-widget] in falco-widget.html');
  const find = key => {
    const el = root.querySelector(`[data-falco-${key}]`);
    if (!el) throw new Error(`Missing data-falco-${key} hook in HTML template.`);
    return el;
  };
  const panel = find('panel');
  const launcher = find('launcher');
  const close = find('close');
  const form = find('form');
  const input = find('input');
  const messages = find('messages');
  const status = find('status');
  const submit = find('send');
  const lifecycle = new AbortController();
  const id = `falco-panel-${++instanceCount}`;
  const inputId = `falco-input-${instanceCount}`;
  panel.id = id;
  launcher.setAttribute('aria-controls', id);
  input.id = inputId;
  find('input-label').setAttribute('for', inputId);
  find('title').textContent = config.assistantName || 'Assistant';
  find('launch-label').textContent = config.launcherLabel || 'Chat';
  panel.setAttribute('aria-label', config.panelLabel || panel.getAttribute('aria-label') || 'Chat assistant');
  const hint = root.querySelector('[data-falco-hint]');
  if (hint) hint.textContent = config.hintText || hint.textContent;
  close.setAttribute('aria-label', config.closeLabel || close.getAttribute('aria-label') || 'Close chat');
  messages.setAttribute('aria-label', config.conversationLabel || messages.getAttribute('aria-label') || 'Conversation');
  find('input-label').textContent = config.inputLabel || find('input-label').textContent;
  submit.textContent = config.sendLabel || submit.textContent;
  const formatMessage = (template, values = {}) => Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), String(template ?? ''));
  const privacy = root.querySelector('[data-falco-privacy]');
  if (privacy) {
    const { url, notice } = config.privacy ?? {};
    if (typeof notice === 'string' && notice.trim()) privacy.textContent = notice;
    if (url) {
      try {
        const page = new URL(url);
        if (page.protocol === 'https:' && !page.username && !page.password) {
          const link = document.createElement('a');
          link.href = page.href; link.textContent = 'Privacy policy'; link.rel = 'noopener noreferrer';
          privacy.append(document.createTextNode(' '), link);
        }
      } catch { /* A client-provided malformed policy link is discarded. */ }
    }
    privacy.hidden = !privacy.textContent.trim();
  }
  input.placeholder = config.placeholder || 'Write a message';
  const client = createFalcoClient({ endpoint: config.endpoint, timeoutMs: config.timeoutMs, maxHistory: config.maxHistory, actions:falcoActions, fetchImpl:config.fetchImpl, actionProtocol:config.actionProtocol ?? 2, maxWorkflowSteps:config.maxWorkflowSteps ?? 5 });
  const emitLifecycle = (stage, details = {}) => {
    const event = { stage, at:new Date().toISOString(), ...details };
    try { config.onActionLifecycle?.(event); } catch { /* Observability must never affect the workflow. */ }
  };
  const emitProviderDiagnostics = (result, diagnostics, continuationStatus) => {
    if (!diagnostics || typeof diagnostics !== 'object') return;
    const attempts = Array.isArray(diagnostics.attempts) ? diagnostics.attempts : [];
    for (const attempt of attempts) {
      emitLifecycle('provider_attempt', {
        actionId:result?.action?.id, requestId:result?.requestId,
        workflowId:diagnostics.workflowId, step:diagnostics.step,
        provider:attempt.provider, model:attempt.model,
        attemptNumber:attempt.attempt, attemptId:attempt.attemptId, workerRequestId:attempt.requestId,
        tier:attempt.tier, fallback:attempt.fallback, status:attempt.status==='success'?'success':'failed',
        errorCode:attempt.errorCode, retryable:attempt.retryable, durationMs:attempt.durationMs,
        upstreamStatus:attempt.upstreamStatus, repairAttempted:attempt.repairAttempted,
        continuationStatus
      });
    }
    emitLifecycle('provider_attempts',{actionId:result?.action?.id,requestId:result?.requestId,
      workflowId:diagnostics.workflowId,step:diagnostics.step,
      provider:diagnostics.finalProvider || diagnostics.primaryProvider,model:diagnostics.primaryModel,
      attemptCount:attempts.length,fallbackUsed:diagnostics.fallbackUsed===true,continuationStatus});
  };
  const emitContinuationFailure = (result, diagnostics) => {
    if (!diagnostics || typeof diagnostics !== 'object') return;
    emitLifecycle('continuation_failed',{actionId:result?.action?.id,requestId:result?.requestId,
      workflowId:diagnostics.workflowId,step:diagnostics.step,status:'failed',
      errorCode:diagnostics.errorCode,retryable:diagnostics.retryable,attemptNumber:diagnostics.attempt,
      timeoutMs:diagnostics.timeoutMs,durationMs:diagnostics.elapsedMs,continuationStatus:'failed',outcome:diagnostics.outcome,
      proposedActionId:diagnostics.proposedActionId,repairedActionId:diagnostics.repairedActionId,
      validation:diagnostics.validation,initialValidation:diagnostics.initialValidation,
      repairAttempted:diagnostics.repairAttempted,repairSucceeded:diagnostics.repairSucceeded});
  };
  const emitChatRequestFailure = (requestId, diagnostics) => {
    if (!diagnostics || typeof diagnostics !== 'object') return;
    emitLifecycle('chat_request_failed',{actionId:'studio.copilot.chat',requestId,status:'failed',
      errorCode:diagnostics.errorCode,retryable:diagnostics.retryable,attemptNumber:diagnostics.attempt,
      timeoutMs:diagnostics.timeoutMs,durationMs:diagnostics.elapsedMs,outcome:diagnostics.outcome});
  };
  const actions = createActionController(falcoActions, overrides.actionHandlers ?? {}, { onLifecycleEvent:event => {
    const {stage,...details}=event ?? {}; emitLifecycle(stage || 'handler_event',details);
  }});
  let destroyed = false;
  let busy = false;
  let cancelConfirmation;

  function confirmAction(action, spec, requestId, step) {
    return new Promise(resolve => {
      const card = document.createElement('div'); card.className = 'falco__confirmation'; card.dataset.falcoConfirmation = ''; card.setAttribute('role','group'); card.setAttribute('aria-label',config.confirmationAriaLabel || 'Confirm action');
      const title = document.createElement('strong'); title.textContent = config.confirmationTitle || 'Confirm this operation';
      const description = document.createElement('p'); description.textContent = spec.description;
      const contextText = typeof config.confirmationContext === 'function' ? config.confirmationContext(action,spec) : '';
      const context = contextText ? document.createElement('p') : null;
      if (context) { context.className = 'falco__context'; context.textContent = String(contextText).slice(0,800); }
      const values = document.createElement('dl');
      for (const [key,value] of Object.entries(action.params)) {
        const label = document.createElement('dt'); label.textContent = spec.parameters[key].description || key;
        const text = document.createElement('dd'); text.textContent = String(value); values.append(label,text);
      }
      const controls = document.createElement('div'); controls.className = 'falco__confirmation-buttons';
      const yes = document.createElement('button'); yes.type='button';yes.textContent=config.confirmLabel || 'Confirm';yes.dataset.falcoConfirm='';
      const no = document.createElement('button'); no.type='button';no.textContent=config.cancelLabel || 'Cancel';no.dataset.falcoCancel='';
      controls.append(yes,no); card.append(title,description); if(context) card.append(context); card.append(values,controls);messages.append(card);messages.scrollTop=messages.scrollHeight;
      emitLifecycle('confirmation_displayed',{actionId:action.id,requestId,step,workerName:typeof action.params?.workerName==='string'?action.params.workerName:undefined,mode:typeof action.params?.mode==='string'?action.params.mode:undefined});
      let settled=false, expiryTimer;
      const done = (approved, reason) => {
        if(settled)return;settled=true;yes.disabled=true;no.disabled=true;
        clearTimeout(expiryTimer);
        lifecycle.signal.removeEventListener('abort',abort);cancelConfirmation=null;
        const outcome=document.createElement('p');outcome.textContent=approved?(config.confirmingMessage || 'Running…'):(reason==='confirmation_expired'?'La confirmación venció; no se ejecutó la operación.':reason==='widget_aborted'?'La sesión de Studio se cerró; no se confirmó la operación.':(config.cancelledMessage || 'Action cancelled; nothing was changed.'));card.append(outcome);
        emitLifecycle(approved?'user_confirmed':'user_cancelled',{actionId:action.id,requestId,step,reason,workerName:typeof action.params?.workerName==='string'?action.params.workerName:undefined,mode:typeof action.params?.mode==='string'?action.params.mode:undefined});
        resolve({approved,reason});
      };
      const abort=()=>done(false,'widget_aborted');
      cancelConfirmation=()=>done(false,'widget_aborted');
      yes.addEventListener('click',()=>done(true,'user_confirmed'),{once:true});
      no.addEventListener('click',()=>done(false,'user_declined'),{once:true});
      lifecycle.signal.addEventListener('abort',abort,{once:true});
      const timeoutMs=Number.isInteger(config.confirmationTimeoutMs)?Math.max(1000,Math.min(600000,config.confirmationTimeoutMs)):120000;
      expiryTimer=setTimeout(()=>done(false,'confirmation_expired'),timeoutMs);
      if(lifecycle.signal.aborted)abort();else yes.focus();
    });
  }

  async function runInteractiveAction(action, requestId, resume = null) {
    const maxSteps = Number.isInteger(config.maxWorkflowSteps) ? Math.max(1, Math.min(5, config.maxWorkflowSteps)) : 5;
    const workflow = await runSequentialActionWorkflow({
      ...(resume ? { initialResult:resume.result, previousResults:resume.results, initialSteps:Math.max(0,resume.steps-1) } : { action, requestId }),
      maxSteps,
      execute: async (currentAction, currentRequestId, stepIndex) => {
        const step=stepIndex+1;
        emitLifecycle('action_proposed',{actionId:currentAction.id,requestId:currentRequestId,step,
          workerName:typeof currentAction.params?.workerName==='string'?currentAction.params.workerName:undefined,
          mode:typeof currentAction.params?.mode==='string'?currentAction.params.mode:undefined});
        const spec = actions.definition(currentAction.id);
        if (!spec) throw new Error(config.unconfiguredActionMessage || 'This Studio action is not configured in the local application.');
        let confirmation={approved:false,reason:'not_required'};
        if(typeof config.prepareAction==='function'){
          const prepared=await config.prepareAction(currentAction);
          if(prepared?.ok!==true){
            const code=prepared?.code || 'precondition_failed';
            const detail=prepared?.message || 'No se verificó la precondición. No se ejecutó la operación.';
            emitLifecycle('final_state',{actionId:currentAction.id,requestId:currentRequestId,step,status:'cancelled',reason:code});
            return {result:{requestId:currentRequestId,action:currentAction,status:'cancelled',code,message:detail}};
          }
          if(prepared.recovered===true)emitLifecycle('context_validated',{actionId:currentAction.id,requestId:currentRequestId,step,reason:'create_view_recovered'});
        }
        if (spec.requiresConfirmation) {
          confirmation=await confirmBoundActionDetailed({action:currentAction, requestId:currentRequestId,
            getContext:config.confirmationSnapshot || (action => config.confirmationContext?.(action,spec) ?? null),
            maxAgeMs:config.confirmationTimeoutMs ?? 120000,
            confirm:action => confirmAction(action,spec,currentRequestId,step)});
          emitLifecycle('context_validated',{actionId:currentAction.id,requestId:currentRequestId,step,
            approved:confirmation.approved,reason:confirmation.reason,
            workerName:typeof currentAction.params?.workerName==='string'?currentAction.params.workerName:undefined,
            mode:typeof currentAction.params?.mode==='string'?currentAction.params.mode:undefined});
        }
        if (destroyed) return { stop: true };
        if(spec.requiresConfirmation && !confirmation.approved) {
          const status=confirmation.reason==='user_declined'||confirmation.reason==='confirmation_expired'||confirmation.reason==='widget_aborted'
            ? 'cancelled' : 'cancelled';
          emitLifecycle('final_state',{actionId:currentAction.id,requestId:currentRequestId,step,status,reason:confirmation.reason});
          return { result: { requestId: currentRequestId, action: currentAction, status,
            code:confirmation.reason==='context_changed'?'confirmation_context_changed':confirmation.reason,
            message:confirmation.reason==='context_changed'
              ? 'El contexto local cambió mientras la confirmación estaba abierta. No se ejecutó la operación; revisa el destino y vuelve a solicitarla.'
              : confirmation.reason==='context_unavailable_before'||confirmation.reason==='context_unavailable_after'
                ? 'No se pudo verificar el contexto local de la operación. No se ejecutó.'
                : confirmation.reason==='confirmation_expired'
                  ? 'La confirmación venció antes de ejecutarse. No se realizó ningún cambio.'
                  : confirmation.reason==='widget_aborted'
                    ? 'La sesión de Studio se cerró antes de ejecutar la operación.'
                    : (config.confirmationDeclinedMessage || 'Operación no ejecutada: se rechazó la confirmación.')} };
        }
        const execution=await actions.dispatch(currentAction, { requestId: currentRequestId, confirmed:spec.requiresConfirmation?true:false,
          signal: lifecycle.signal, timeoutMs: config.actionTimeoutMs ?? 30000 });
        if(execution?.result) emitLifecycle('final_state',{actionId:currentAction.id,requestId:currentRequestId,step,
          status:execution.result.status,reason:execution.reason || null,
          workerName:typeof currentAction.params?.workerName==='string'?currentAction.params.workerName:undefined,
          mode:typeof currentAction.params?.mode==='string'?currentAction.params.mode:undefined});
        return execution;
      },
      complete: async (result, steps) => {
        status.textContent = config.preparingResultMessage || 'Preparing the result…';
        const turnstileToken = typeof config.getTurnstileToken === 'function' ? await config.getTurnstileToken() : undefined;
        const response = await client.completeAction(result, { signal: lifecycle.signal, turnstileToken });
        if (response?.providerDiagnostics) emitProviderDiagnostics(result,response.providerDiagnostics,'success');
        if (response?.diagnostics) {
          appendProviderDiagnostics(response.diagnostics);
          if (response.diagnostics.repairAttempted === true) emitLifecycle('proposal_repaired',{
            actionId:result.action.id,requestId:result.requestId,workflowId:response.diagnostics.workflowId,
            step:response.diagnostics.step,proposedActionId:response.diagnostics.proposedActionId,
            repairedActionId:response.diagnostics.repairedActionId,validation:response.diagnostics.validation,
            repairAttempted:true,repairSucceeded:response.diagnostics.repairSucceeded===true
          });
        }
        return response;
      },
      abandon: result => client.abandonActionResult(result),
      onStep: event => {
        if(event.phase==='execute') emitLifecycle('workflow_step_started',{actionId:event.action?.id,requestId:event.requestId,step:event.step});
        if(event.phase==='result') {
          emitLifecycle('workflow_step_result',{actionId:event.action?.id,requestId:event.requestId,step:event.step,status:event.result?.status});
          appendActionTrace(event.action,event.result,event.step);
        }
        if (!destroyed && event.phase === 'execute' && event.step > 1) status.textContent = formatMessage(config.continuingWorkflowMessage || 'Continuing workflow · step {step} of {maxSteps}…', {step:event.step,maxSteps});
      }
    });
    if (destroyed || workflow.status === 'aborted') return;
    const lastResult=workflow.results?.[workflow.results.length-1];
    emitLifecycle('workflow_completed',{status:workflow.status,steps:workflow.steps,requestId:lastResult?.requestId,actionId:lastResult?.action?.id});
    if (workflow.status === 'complete' || workflow.status === 'stopped') {
      message('assistant', workflow.reply);
      status.textContent = '';
      status.dataset.error = 'false';
      if (workflow.status === 'stopped' && lastResult?.status !== 'cancelled') {
        status.dataset.error = 'true';
        status.textContent = lastResult?.message || 'Workflow stopped. Check the action result before retrying.';
      }
      return;
    }
    if (workflow.status === 'limit') {
      const detail=formatMessage(config.workflowLimitMessage || 'The workflow reached its safety limit of {maxSteps} actions. No additional action was executed.', {maxSteps});
      message('assistant',detail);
      status.textContent=detail;status.dataset.error = 'true';
      return;
    }
    if (workflow.status === 'repeated_action') {
      const detail=config.repeatedActionMessage || 'Falco proposed the same action twice in one workflow. The duplicate was not executed. Review the current state before continuing.';
      message('assistant',detail);status.textContent=detail;status.dataset.error = 'true';
      return;
    }
    if (workflow.status === 'unvalidated_next_action') {
      const detail=config.unvalidatedNextActionMessage || 'A further action was not executed because it did not include validated execution metadata.';
      message('assistant',workflow.reply+' '+detail);status.textContent=detail;status.dataset.error = 'true';
      return;
    }
    if (workflow.status === 'completion_error') {
      const result = workflow.results.at(-1);
      const summary = result?.status === 'success'
        ? 'Studio completed the action, but Falco could not finish the next reasoning step.'
        : result?.status === 'cancelled'
          ? (config.completionCancelledMessage || 'The operation was cancelled.')
          : result?.status === 'unknown'
            ? (config.completionUnknownMessage || 'The outcome could not be confirmed. Check its state before trying again.')
            : (config.completionFailureMessage || 'Studio reported that the operation did not complete.');
      const detail = workflow.error?.message || 'The continuation request failed.';
      const safeMessage = result?.message ? ' ' + redactDiagnosticValue(result.message,'message') : '';
      const safeData = result?.data ? ' ' + JSON.stringify(redactDiagnosticValue(result.data)) : '';
      message('assistant', summary + safeMessage + safeData + '\n\n' + detail);
      if (workflow.error?.providerDiagnostics) {
        appendProviderDiagnostics(workflow.error.providerDiagnostics);
        emitProviderDiagnostics(result,workflow.error.providerDiagnostics,'failed');
      }
      if (workflow.error?.diagnostics) {
        appendProviderDiagnostics(workflow.error.diagnostics);
        emitContinuationFailure(result,workflow.error.diagnostics);
      }
      if (result?.status === 'success') {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'falco__retry';
        retry.textContent = 'Retry continuation only';
        retry.title = 'Retries the Copilot model request using the stored action result. The completed Studio action will not run again.';
        retry.addEventListener('click', async () => {
          if (busy || destroyed) return;
          busy = true;
          retry.disabled = true;
          submit.disabled = true;
          input.disabled = true;
          status.dataset.error = 'false';
          status.textContent = 'Retrying Copilot continuation. The completed Studio action will not be repeated…';
          try {
            await runInteractiveAction(null, null, { result, results:workflow.results, steps:workflow.steps });
          } finally {
            busy = false;
            if (!destroyed) {
              submit.disabled = false;
              input.disabled = false;
              if (status.dataset.error !== 'true') status.textContent = '';
              if (!panel.hidden) input.focus();
            }
          }
        });
        messages.append(retry);
        messages.scrollTop = messages.scrollHeight;
      }
      status.dataset.error = 'true';
      if(result?.status!=='success'){
        client.abandonActionResult(result);
        status.textContent = summary;
      } else status.textContent = config.completionErrorStatusMessage || 'The action result is preserved. Retry continuation when the provider or contract issue is resolved.';
      return;
    }
    const detail = workflow.error?.message ?? (workflow.status === 'missing_result' ? (config.missingActionResultMessage || 'Studio did not return an action result.') : (config.workflowErrorMessage || 'The workflow could not be completed.'));
    message('assistant', detail);
    status.textContent=detail;status.dataset.error = 'true';
  }

  function redactDiagnosticValue(value,key='') {
    if (/api.?key|secret|password|authorization|bearer|token|credential/i.test(key)) return '[redacted]';
    if (/account.?id/i.test(key) && typeof value==='string' && /^[a-f0-9]{32}$/i.test(value)) return `${value.slice(0,6)}…${value.slice(-4)}`;
    if (Array.isArray(value)) return value.slice(0,20).map(item=>redactDiagnosticValue(item));
    if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).slice(0,30).map(([childKey,child])=>[childKey,redactDiagnosticValue(child,childKey)]));
    if (typeof value==='string') return value.slice(0,500).replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+/gi,'$1[redacted]').replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g,'[redacted]');
    return value;
  }

  function appendActionTrace(action, result, step) {
    if (!action || !result) return;
    const safe = {step,proposal:{id:action.id,params:redactDiagnosticValue(action.params || {})},
      result:{status:result.status,...(result.code?{code:result.code}:{}),...(result.message?{message:redactDiagnosticValue(result.message,'message')}:{}),
        ...(result.data?{data:redactDiagnosticValue(result.data)}:{})}};
    const details=document.createElement('details');
    details.className='falco__diagnostics';
    const summary=document.createElement('summary');
    summary.textContent=`Step ${step} · ${action.id} · ${result.status}`;
    const pre=document.createElement('pre');
    pre.textContent=JSON.stringify(safe,null,2);
    details.append(summary,pre);
    messages.append(details);
    messages.scrollTop=messages.scrollHeight;
  }

  function appendProviderDiagnostics(diagnostics) {
    if (!diagnostics || typeof diagnostics !== 'object') return;
    const allowed = ['workflowId','actionRequestId','step','maxSteps','primaryProvider','primaryModel','finalProvider',
      'fallbackEnabled','fallbackAttempted','fallbackUsed','fallbackCount','fallbackTier','fallbackReason','fallbackSkipped','totalDurationMs','attempts',
      'requestId','error','stage','errorCode','retryable','attempt','timeoutMs','elapsedMs','continuation','outcome','proposedActionId','repairedActionId','validation','initialValidation','repairAttempted','repairSucceeded'];
    const safe = Object.fromEntries(allowed.filter(key => diagnostics[key] !== undefined).map(key => [key, diagnostics[key]]));
    if (!Object.keys(safe).length) return;
    const details = document.createElement('details');
    details.className = 'falco__diagnostics';
    const summary = document.createElement('summary');
    summary.textContent = 'Technical diagnostics';
    const pre = document.createElement('pre');
    pre.textContent = JSON.stringify(safe, null, 2);
    details.append(summary, pre);
    messages.append(details);
    messages.scrollTop = messages.scrollHeight;
  }

  function message(role, content) {
    const el = document.createElement('div');
    el.className = `falco__bubble falco__bubble--${role}`;
    el.textContent = content; // Never inject provider/user text as HTML.
    messages.append(el);
    messages.scrollTop = messages.scrollHeight;
  }
  function setOpen(isOpen) {
    if (destroyed) return;
    if (!isOpen) cancelConfirmation?.();
    panel.hidden = !isOpen;
    launcher.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) input.focus(); else launcher.focus();
  }
  function onKeydown(e) { if (e.key === 'Escape' && !panel.hidden) {if(cancelConfirmation){e.preventDefault();cancelConfirmation();}else setOpen(false);} }
  async function onSubmit(e) {
    e.preventDefault();
    if (destroyed || busy) return;
    const text = input.value.trim();
    if (!text) return;
    busy = true;
    submit.disabled = true;
    input.disabled = true;
    status.dataset.error = 'false';
    status.textContent = config.respondingMessage || 'Responding…';
    message('user', text);
    input.value = '';
    const chatRequestId = globalThis.crypto?.randomUUID?.();
    try {
      const turnstileToken = typeof config.getTurnstileToken === 'function' ? await config.getTurnstileToken() : undefined;
      const response = await client.send(text, { turnstileToken, signal: lifecycle.signal });
      const { reply, action, actionRequestId } = response;
      const telemetryResult={action:{id:action?.id || 'studio.copilot.chat'},requestId:actionRequestId || chatRequestId};
      if (response?.providerDiagnostics) emitProviderDiagnostics(telemetryResult,response.providerDiagnostics,'success');
      if (response?.diagnostics) {
        appendProviderDiagnostics(response.diagnostics);
        if (response.diagnostics.repairAttempted === true) emitLifecycle('proposal_repaired',{
          actionId:telemetryResult.action.id,requestId:telemetryResult.requestId,workflowId:response.diagnostics.workflowId,
          step:response.diagnostics.step,proposedActionId:response.diagnostics.proposedActionId,
          repairedActionId:response.diagnostics.repairedActionId,validation:response.diagnostics.validation,
          repairAttempted:true,repairSucceeded:response.diagnostics.repairSucceeded===true
        });
      }
      if (!destroyed) {
        status.textContent = '';
        if (action && actionRequestId) {
          await runInteractiveAction(action,actionRequestId);
        } else if (action) {
          message('assistant', config.actionAttemptMessage ?? 'I am preparing the requested action.');
          const result = await actions.dispatch(action);
          if (result.executed && !destroyed) {
            message('assistant', config.actionCompletedMessage ?? 'Action completed.');
          } else if (!destroyed) {
            status.dataset.error = 'true';
            status.textContent = result.reason === 'handler_missing' ? (config.actionHandlerMissingMessage || 'This page does not have a handler registered for that action.') : (config.actionExecutionFailedMessage || 'The action could not be completed in this Studio session.');
          }
        } else message('assistant', reply);
      }
    } catch (err) {
      if (err?.providerDiagnostics && chatRequestId) emitProviderDiagnostics({action:{id:'studio.copilot.chat'},requestId:chatRequestId},err.providerDiagnostics,'failed');
      if (err?.diagnostics && chatRequestId) emitChatRequestFailure(chatRequestId,err.diagnostics);
      if (!destroyed) {
        status.dataset.error = 'true';
        status.textContent = (err.message || 'The message could not be sent.') + (err.requestId ? ` · ${config.diagnosticPrefix || 'Diagnostic'}: ${err.requestId}` : '');
      }
    } finally {
      busy = false;
      if (!destroyed) {
        submit.disabled = false;
        input.disabled = false;
        if (status.dataset.error !== 'true') status.textContent = '';
        if (!panel.hidden && (document.activeElement === document.body || root.contains(document.activeElement))) input.focus();
      }
    }
  }
  launcher.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => setOpen(false));
  form.addEventListener('submit', onSubmit);
  root.addEventListener('keydown', onKeydown);
  if (config.welcomeMessage) message('assistant', config.welcomeMessage);
  mount.append(root);
  return {
    client,
    root,
    open() { setOpen(true); },
    close() { setOpen(false); },
    destroy() { destroyed = true; lifecycle.abort(); root.remove(); },
  };
}

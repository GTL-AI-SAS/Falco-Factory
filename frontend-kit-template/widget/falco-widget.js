/**
 * EDITABLE PRESENTATION CONTROLLER. Replace the markup and CSS however you wish.
 * Keep the transport (../core/falco-client.js) intact and preserve its API contract.
 * To build a completely custom UI, import createFalcoClient directly (see AGENT_GUIDE.md).
 */
import { createFalcoClient } from '../core/falco-client.js';
import { runSequentialActionWorkflow, confirmBoundAction } from '../core/falco-workflow.js';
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
  const actions = createActionController(falcoActions, overrides.actionHandlers ?? {});
  let destroyed = false;
  let busy = false;
  let cancelConfirmation;

  function confirmAction(action, spec) {
    return new Promise(resolve => {
      const card = document.createElement('div'); card.className = 'falco__confirmation'; card.setAttribute('role','group'); card.setAttribute('aria-label','Confirm action');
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
      let settled=false;
      const done = accepted => {
        if(settled)return;settled=true;yes.disabled=true;no.disabled=true;
        lifecycle.signal.removeEventListener('abort',cancel);cancelConfirmation=null;
        const outcome=document.createElement('p');outcome.textContent=accepted?(config.confirmingMessage || 'Running…'):(config.cancelledMessage || 'Action cancelled; nothing was changed.');card.append(outcome);
        resolve(accepted);
      };
      const cancel=()=>done(false);cancelConfirmation=cancel;
      yes.addEventListener('click',()=>done(true),{once:true});no.addEventListener('click',cancel,{once:true});
      lifecycle.signal.addEventListener('abort',cancel,{once:true});
      if(lifecycle.signal.aborted)cancel();else yes.focus();
    });
  }

  async function runInteractiveAction(action, requestId) {
    const maxSteps = Number.isInteger(config.maxWorkflowSteps) ? Math.max(1, Math.min(5, config.maxWorkflowSteps)) : 5;
    const workflow = await runSequentialActionWorkflow({
      action,
      requestId,
      maxSteps,
      execute: async (currentAction, currentRequestId) => {
        const spec = actions.definition(currentAction.id);
        if (!spec) throw new Error('This Studio action is not configured in the local application.');
        const confirmed = spec.requiresConfirmation ? await confirmBoundAction({action:currentAction, requestId:currentRequestId,
          getContext:config.confirmationSnapshot || (action => config.confirmationContext?.(action,spec) ?? null),
          confirm:action => confirmAction(action,spec)}) : false;
        if (destroyed) return { stop: true };
        return spec.requiresConfirmation && !confirmed
          ? { result: { requestId: currentRequestId, action: currentAction, status: 'cancelled', message:'Operation not executed: confirmation was declined or the local operation context changed.' } }
          : actions.dispatch(currentAction, { requestId: currentRequestId, confirmed, signal: lifecycle.signal, timeoutMs: config.actionTimeoutMs ?? 30000 });
      },
      complete: async result => {
        status.textContent = 'Preparing the result…';
        const turnstileToken = typeof config.getTurnstileToken === 'function' ? await config.getTurnstileToken() : undefined;
        return client.completeAction(result, { signal: lifecycle.signal, turnstileToken });
      },
      abandon: result => client.abandonActionResult(result),
      onStep: event => {
        if (!destroyed && event.phase === 'execute' && event.step > 1) status.textContent = `Continuing workflow · step ${event.step} of ${maxSteps}…`;
      }
    });
    if (destroyed || workflow.status === 'aborted') return;
    if (workflow.status === 'complete' || workflow.status === 'stopped') {
      message('assistant', workflow.reply);
      if (workflow.status === 'stopped') status.dataset.error = 'true';
      return;
    }
    if (workflow.status === 'limit') {
      message('assistant', `The workflow reached its safety limit of ${maxSteps} actions. No additional action was executed.`);
      status.dataset.error = 'true';
      return;
    }
    if (workflow.status === 'repeated_action') {
      message('assistant', 'Falco proposed the same action twice in one workflow. The duplicate was not executed. Review the current state before continuing.');
      status.dataset.error = 'true';
      return;
    }
    if (workflow.status === 'unvalidated_next_action') {
      message('assistant', workflow.reply + ' A further action was not executed because it did not include validated execution metadata.');
      status.dataset.error = 'true';
      return;
    }
    if (workflow.status === 'completion_error') {
      const result = workflow.results.at(-1);
      const summary = result?.status === 'success' ? 'Studio confirmed the operation.' : result?.status === 'cancelled' ? 'The operation was cancelled.' : result?.status === 'unknown' ? 'The outcome could not be confirmed. Check its state before trying again.' : 'Studio reported that the operation did not complete.';
      message('assistant', summary + (result?.message ? ' ' + result.message : '') + (result?.data ? ' ' + JSON.stringify(result.data) : ''));
      status.dataset.error = 'true';
      status.textContent = 'Falco could not continue the workflow; the actual action result is shown above.';
      return;
    }
    const detail = workflow.error?.message ?? (workflow.status === 'missing_result' ? 'Studio did not return an action result.' : 'The workflow could not be completed.');
    message('assistant', detail);
    status.dataset.error = 'true';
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
    status.textContent = 'Responding…';
    message('user', text);
    input.value = '';
    try {
      const turnstileToken = typeof config.getTurnstileToken === 'function' ? await config.getTurnstileToken() : undefined;
      const { reply, action, actionRequestId } = await client.send(text, { turnstileToken, signal: lifecycle.signal });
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
            status.textContent = result.reason === 'handler_missing' ? 'This page does not have a handler registered for that action.' : 'The action could not be completed in this Studio session.';
          }
        } else message('assistant', reply);
      }
    } catch (err) {
      if (!destroyed) {
        status.dataset.error = 'true';
        status.textContent = (err.message || 'The message could not be sent.') + (err.requestId ? ` · Diagnostic: ${err.requestId}` : '');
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

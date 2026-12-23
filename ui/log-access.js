/* One-time log access setup per Cloudflare account. The token goes to the local Studio process and is never kept in the page. */
export function createLogAccessUi({ api }) {
  const $ = id => document.getElementById(id);
  const mask = id => id.slice(0, 6) + '…' + id.slice(-4);
  const status = ({ accountId, authProfile = '' }) => api('/api/cloudflare/log-access?' + new URLSearchParams({ accountId, authProfile }));
  const remove = ({ accountId, authProfile = '' }) => api('/api/cloudflare/log-access', { method:'POST', data:{ accountId, authProfile, remove:true } });

  /** Resolves to the new log access status, or null when the operator cancels. */
  function setup({ accountId, authProfile = '', accountName = '', workerName = '', persistent = true, problem = '' }) {
    const dialog = $('logTokenDialog'), form = $('logTokenForm'), input = $('logTokenInput'), submit = $('logTokenSubmit');
    const showError = message => { $('logTokenError').textContent = message; $('logTokenError').hidden = !message; };
    $('logTokenTarget').textContent = `${workerName ? workerName + ' · ' : ''}${accountName || 'Cloudflare account'} · ${mask(accountId)}`;
    $('logTokenStorage').textContent = persistent
      ? 'Studio checks the token with Cloudflare, then saves it encrypted by Windows for your user. It is never stored in the project folder.'
      : 'Studio checks the token with Cloudflare and keeps it in memory until Studio closes. Encrypted saving is only available on Windows.';
    $('logTokenPrivacy').hidden = !workerName;
    const label = workerName ? 'Save and download logs' : 'Save log access';
    submit.textContent = label;
    submit.disabled = false;
    input.value = '';
    showError(problem);
    return new Promise(resolve => {
      let result = null, open = true;
      const save = async event => {
        if (event.submitter?.value === 'cancel') return;
        event.preventDefault();
        const logToken = input.value.trim();
        if (!logToken) { showError('Paste the token first.'); input.focus(); return; }
        submit.disabled = true;
        submit.textContent = 'Checking with Cloudflare…';
        showError('');
        try {
          const saved = await api('/api/cloudflare/log-access', { method:'POST', data:{ accountId, authProfile, logToken } });
          if (open) { result = saved; dialog.close(); }
        } catch (error) {
          if (open) { showError(error.message); submit.disabled = false; submit.textContent = label; input.focus(); }
        }
      };
      form.addEventListener('submit', save);
      dialog.addEventListener('close', () => {
        open = false;
        form.removeEventListener('submit', save);
        input.value = '';
        resolve(result);
      }, { once:true });
      dialog.showModal();
      input.focus();
    });
  }
  return { status, setup, remove };
}

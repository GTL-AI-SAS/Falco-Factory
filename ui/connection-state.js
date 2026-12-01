// Shared connection-state rules ported from FOX Factory's Cloudflare Connections manager.
// A connection is usable only after live Wrangler diagnostics and secure OAuth storage verification.
export const usable = status => Boolean(
  status?.connected && status.factoryCompatible && status.status === 'connected'
  && (status.authMethod !== 'oauth' || status.secureStorage)
);

export const readVerified = (status, accountId) => Boolean(
  usable(status) && accountId
  && status.selectedAccount?.toLowerCase() === accountId.toLowerCase()
  && status.permissions?.workersRead?.status === 'passed'
);

export function summarizeConnections(profiles, cache) {
  const accounts = new Map();
  const identities = new Set();
  let authenticated = 0;
  for (const profile of profiles) {
    const status = cache.get(profile.authProfile);
    if (!profile.available || !usable(status)) continue;
    authenticated++;
    if (status.identity) identities.add(status.identity);
    for (const account of status.accounts || []) accounts.set(account.id.toLowerCase(), account);
  }
  return { authenticated, accounts: [...accounts.values()], identities: [...identities] };
}

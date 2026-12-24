/** Samy Studio manages two assistant families. The Worker-name prefix is the only difference between them. */
export const WORKER_PREFIX = /^(?:falco|fox)-/;
const REPEATED_PREFIX = /^(?:(?:falco|fox)-)+/i;

export const isStudioWorkerName = name => typeof name === 'string' && WORKER_PREFIX.test(name);

/** Collapse typed or repeated prefixes to exactly one. The first prefix decides the family; Falco is the default. */
export function canonicalWorkerName(value, fallback = 'falco') {
  const text = typeof value === 'string' ? value.trim() : '';
  const family = /^(falco|fox)-/i.exec(text)?.[1].toLowerCase() ?? fallback;
  return `${family}-${text.replace(REPEATED_PREFIX, '')}`;
}

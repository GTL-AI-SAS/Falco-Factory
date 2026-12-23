import path from 'node:path';
import { validateAuthProfile } from '../cloudflare/cloudflare-auth.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { normalizeOrigins } from '../runtime/origins.mjs';
import { normalizeClientActions } from '../runtime/client-actions.mjs';
import { MAX_ACTION_INPUT_BYTES } from '../../templates/worker/src/action-contract.mjs';
import { checkKnowledge, validateMode, limitsForMode } from '../runtime/knowledge-kv.mjs';

export const VERSION = '1.12.47';
export const WRANGLER_VERSION = '4.166.0';
export const DEFAULT_MODELS = Object.freeze({ mock: 'mock-v1', openai: 'gpt-5.4-mini', gemini: 'gemini-3.5-flash-lite', anthropic: 'claude-sonnet-5-5' });
const VALUE_FLAGS = new Set(['name','business','provider','model','origin','origins','faq','instructions','output','account-id','auth-profile','mock-reply','rate-limit','rate-namespace','actions','knowledge-mode','examples','fallback-provider','fallback-model']);
const BOOLEAN_FLAGS = new Set(['deploy','dry-run','force','help','clear-faq','clear-instructions','check-provider','observability','fallback-enabled','fallback-on-rate-limit']);
export function parseArgs(args) {
  const values = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) throw new Error(`Unexpected argument: ${a}`);
    const split = a.indexOf('=');
    const key = a.slice(2, split < 0 ? undefined : split);
    const inline = split < 0 ? undefined : a.slice(split + 1);
    if (BOOLEAN_FLAGS.has(key)) {
      if (inline !== undefined) throw new Error(`--${key} does not take a value`);
      values[key] = true;
    } else if (VALUE_FLAGS.has(key)) {
      const value = inline ?? args[++i];
      if (!value || value.startsWith('--')) throw new Error(`--${key} requires a value`);
      if (key in values) throw new Error(`Duplicate flag --${key}`);
      values[key] = value;
    } else throw new Error(`Unknown option: --${key}`);
  }
  return values;
}
export function normalizeConfig(opts, cwd = process.cwd()) {
  if (!opts.name || !/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(opts.name)) {
    throw new Error('--name must be 3-63 lowercase letters, digits, hyphens; start with a letter and end alphanumeric');
  }
  if (!opts.business || opts.business.trim().length < 2 || opts.business.length > 100) throw new Error('--business must be between 2 and 100 characters');
  const provider = opts.provider ?? 'anthropic';
  if (!Object.hasOwn(DEFAULT_MODELS, provider) || (provider === 'mock' && opts.allowLegacyMock !== true)) throw new Error('--provider must be openai, gemini or anthropic. Mock is available only when loading an existing legacy project.');
  const model = opts.model ?? DEFAULT_MODELS[provider];
  if (!/^[\w.:-]{2,100}$/.test(model)) throw new Error('Invalid --model identifier');
  const fallbackEnabled = Boolean(opts['fallback-enabled']);
  const alternateProvider = ({openai:'anthropic',gemini:'openai',anthropic:'gemini'})[provider] ?? 'gemini';
  const fallbackProvider = opts['fallback-provider'] ?? alternateProvider;
  const fallbackModel = opts['fallback-model'] ?? ''; 
  if (fallbackEnabled && (!opts['fallback-provider'] || !['openai','gemini','anthropic'].includes(fallbackProvider) || !/^[\w.:-]{2,100}$/.test(fallbackModel))) {
    throw new Error('Fallback requires --fallback-provider and a valid --fallback-model.');
  }
  if (opts['fallback-on-rate-limit'] && !fallbackEnabled) throw new Error('--fallback-on-rate-limit requires --fallback-enabled.');
  if (opts.origin !== undefined && opts.origins !== undefined) throw new Error('Use either --origin or --origins, not both.');
  const origins = normalizeOrigins(opts.origins ?? opts.origin ?? 'http://localhost:3000');
  const origin = origins[0]; // Retained for backward compatibility with v0.1-v0.6 projects.
  const output = path.resolve(cwd, opts.output ?? path.join('.generated', opts.name));
  const knowledgeMode = validateMode(opts['knowledge-mode'] ?? 'embedded');
  const limits=limitsForMode(knowledgeMode);
  for (const key of ['faq', 'instructions']) {
    if (opts[key] && opts['clear-' + key]) throw new Error(`Use either --${key} or --clear-${key}.`);
  }
  const faq = opts.faq ? readText(opts.faq, cwd, limits.faq, '--faq') : '';
  const instructions = opts.instructions ? readText(opts.instructions, cwd, limits.instructions, '--instructions') : '';
  checkKnowledge(knowledgeMode,{faq,instructions});
  const rateLimit = opts['rate-limit'] ? Number(opts['rate-limit']) : 10;
  if (!Number.isInteger(rateLimit) || rateLimit < 1 || rateLimit > 1000) throw new Error('--rate-limit must be an integer from 1 to 1000 requests/min/IP/PoP');
  const namespaceId = opts['rate-namespace'] ?? String(createHash('sha256').update(`falco:${opts.name}`).digest().readUInt32BE(0) + 1000);
  if (!/^[1-9]\d{0,13}$/.test(namespaceId)) throw new Error('--rate-namespace must be a positive integer string');
  const examples = opts.examples ? readText(opts.examples,cwd,1_000_000,'--examples') : undefined;
  const actions = opts.actions ? normalizeClientActions(readText(opts.actions, cwd, MAX_ACTION_INPUT_BYTES, '--actions')) : [];
  const mockReply = opts['mock-reply'] ?? `¡Hola! Soy Falco, el asistente de ${opts.business.trim()}. ¿En qué puedo ayudarte?`;
  if (mockReply.length > 400) throw new Error('--mock-reply is too long');
  const accountId = opts['account-id'] ?? process.env.CLOUDFLARE_ACCOUNT_ID ?? null;
  if (accountId && !/^[0-9a-f]{32}$/i.test(accountId)) throw new Error('--account-id / CLOUDFLARE_ACCOUNT_ID must be a 32-character hexadecimal ID');
  if (opts['dry-run'] && opts.deploy) throw new Error('--dry-run and --deploy are mutually exclusive');
  return { name: opts.name, business: opts.business.trim(), provider, model, origin, origins, output, faq, knowledgeMode,
    instructions, actions, ...(examples!==undefined?{examples}:{}), mockReply, rateLimit, namespaceId, accountId, authProfile: validateAuthProfile(opts['auth-profile'] ?? ''), deploy: Boolean(opts.deploy),
    dryRun: Boolean(opts['dry-run']), force: Boolean(opts.force), fallbackEnabled,
    fallbackProvider, fallbackModel, fallbackOnRateLimit:Boolean(opts['fallback-on-rate-limit']), fallbackSecretConfigured:false,
    source: "cli", specified: Object.keys(opts), clearFaq: Boolean(opts['clear-faq']), clearInstructions: Boolean(opts['clear-instructions']),
    checkProvider: Boolean(opts['check-provider']), observability: opts.observability===true ? true : undefined };
}
function readText(file, cwd, maxBytes, flag) {
  const data = readFileSync(path.resolve(cwd, file));
  if (data.byteLength > maxBytes) throw new Error(`${flag} exceeds ${maxBytes} bytes; shorten the document`);
  try { return new TextDecoder('utf-8',{fatal:true}).decode(data); } catch { throw Error(`${flag} must contain valid UTF-8 text.`); }
}

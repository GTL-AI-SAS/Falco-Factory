import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { atomicJson } from '../projects/project-files.mjs';

/**
 * Read-only log tokens, one per Cloudflare account.
 * Wrangler's OAuth login cannot request a log permission, so Factory keeps this one credential itself:
 * outside the project folder, encrypted by Windows (DPAPI) for the current Windows user.
 * Where that encryption is unavailable the token stays in memory. It is never written unencrypted.
 */
const ACCOUNT = /^[a-f0-9]{32}$/;
const TIMEOUT_MS = 20_000;

/** Run Windows data protection. The secret travels through stdin/stdout, never the command line. */
function windowsProtection(operation, account, base64) {
  const entropy = Buffer.from('falco-factory-log-token:' + account).toString('base64');
  const script = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';Add-Type -AssemblyName System.Security;` +
    `$data=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());$entropy=[Convert]::FromBase64String('${entropy}');` +
    `[Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::${operation}($data,$entropy,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)))`;
  const program = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, reject) => {
    const unavailable = () => reject(new Error('Windows credential encryption is unavailable.'));
    const child = spawn(program, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide:true, stdio:['pipe', 'pipe', 'ignore'], timeout:TIMEOUT_MS });
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { output += chunk; });
    child.stdin.on('error', unavailable);
    child.on('error', unavailable);
    child.on('close', code => code === 0 && /^[A-Za-z0-9+/]+=*$/.test(output.trim()) ? resolve(output.trim()) : unavailable());
    child.stdin.end(base64);
  });
}
const windowsProtector = {
  encrypt:(account, token) => windowsProtection('Protect', account, Buffer.from(token, 'utf8').toString('base64')),
  decrypt:async (account, cipher) => Buffer.from(await windowsProtection('Unprotect', account, cipher), 'base64').toString('utf8')
};

export function createLogTokenStore({ file = path.join(os.homedir(), '.falco-factory', 'log-tokens.json'),
  protector = process.platform === 'win32' ? windowsProtector : null } = {}) {
  const memory = new Map();
  const unreadable = new Set();
  let queue = Promise.resolve();
  const key = accountId => {
    const account = String(accountId ?? '').toLowerCase();
    if (!ACCOUNT.test(account)) throw new Error('Select a valid Cloudflare account.');
    return account;
  };
  const read = async () => {
    try {
      const data = JSON.parse(await fs.readFile(file, 'utf8'));
      return data?.version === 1 && data.tokens && typeof data.tokens === 'object' && !Array.isArray(data.tokens) ? data.tokens : {};
    } catch { return {}; }
  };
  const write = change => {
    const next = queue.then(async () => {
      const tokens = await read();
      if (change(tokens) === false) return;
      await fs.mkdir(path.dirname(file), { recursive:true, mode:0o700 });
      await atomicJson(file, { version:1, tokens });
    });
    queue = next.catch(() => {});
    return next;
  };
  const savedCipher = async account => {
    const cipher = protector && !unreadable.has(account) ? (await read())[account]?.cipher : undefined;
    return typeof cipher === 'string' && cipher ? cipher : null;
  };
  return {
    persistent:Boolean(protector),
    /** 'saved' (survives a restart), 'session' (until Studio closes) or null. */
    async state(accountId) {
      const account = key(accountId);
      return await savedCipher(account) ? 'saved' : memory.has(account) ? 'session' : null;
    },
    async states() {
      const accounts = new Set([...memory.keys(), ...(protector ? Object.keys(await read()).filter(account => ACCOUNT.test(account)) : [])]);
      const entries = await Promise.all([...accounts].map(async account => [account, await this.state(account)]));
      return Object.fromEntries(entries.filter(([, state]) => state));
    },
    async get(accountId) {
      const account = key(accountId);
      if (memory.has(account)) return memory.get(account);
      const cipher = await savedCipher(account);
      if (!cipher) return null;
      try {
        const token = await protector.decrypt(account, cipher);
        memory.set(account, token);
        return token;
      } catch { unreadable.add(account); return null; }
    },
    async save(accountId, token) {
      const account = key(accountId);
      memory.set(account, token);
      if (!protector) return 'session';
      try {
        const cipher = await protector.encrypt(account, token);
        // Only claim the token is saved after proving that it can be read back.
        if (cipher.includes(token) || await protector.decrypt(account, cipher) !== token) throw new Error('Encryption check failed.');
        await write(tokens => { tokens[account] = { cipher, savedAt:new Date().toISOString() }; });
        unreadable.delete(account);
        return 'saved';
      } catch {
        // Never leave an older token on disk that would silently come back after a restart.
        await write(tokens => { if (!(account in tokens)) return false; delete tokens[account]; }).catch(() => {});
        return 'session';
      }
    },
    async remove(accountId) {
      const account = key(accountId);
      memory.delete(account);
      await write(tokens => { if (!(account in tokens)) return false; delete tokens[account]; });
    }
  };
}

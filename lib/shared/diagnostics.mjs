import os from 'node:os';

export const MAX_DIAGNOSTIC_OUTPUT_BYTES = 48 * 1024;
export const MAX_DIAGNOSTIC_ERROR_BYTES = 8 * 1024;
const SECRET_ENV_NAME = /(?:API[_-]?KEY|ACCESS[_-]?TOKEN|TOKEN|SECRET|PASSWORD|AUTHORIZATION|COOKIE|CREDENTIAL)/i;
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;

function envSecrets(env = process.env) {
  return Object.entries(env ?? {})
    .filter(([name, value]) => SECRET_ENV_NAME.test(name) && typeof value === 'string' && value.length >= 6)
    .map(([, value]) => value)
    .sort((a, b) => b.length - a.length);
}

function clipUtf8(value, maxBytes) {
  const text = String(value ?? '');
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return { text, truncated: false };
  let output = '';
  for (const char of text) {
    if (Buffer.byteLength(output + char, 'utf8') > maxBytes - 24) break;
    output += char;
  }
  return { text: output + '\n[output truncated by Falco Studio]', truncated: true };
}

export function redactDiagnosticText(value, { env = process.env, secrets = [], maxBytes = MAX_DIAGNOSTIC_OUTPUT_BYTES } = {}) {
  let text = String(value ?? '').replace(ANSI, '').replace(/\r\n?/g, '\n');
  for (const secret of [...envSecrets(env), ...secrets].filter(item => typeof item === 'string' && item.length >= 6).sort((a, b) => b.length - a.length)) {
    text = text.split(secret).join('[REDACTED]');
  }
  text = text
    .replace(/((?:"|')?(?:authorization|proxy-authorization)(?:"|')?\s*[:=]\s*)(?:Bearer\s+)?[^\s,;]+/gi, '$1[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/=:-]+/gi, 'Bearer [REDACTED]')
    .replace(/((?:"|')?[A-Z0-9_.-]*(?:API[_-]?KEY|ACCESS[_-]?TOKEN|TOKEN|SECRET|PASSWORD|AUTHORIZATION|COOKIE|CREDENTIAL)[A-Z0-9_.-]*(?:"|')?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|\[[^\]]*\]|[^\s,;}]+)/gi, '$1[REDACTED]')
    .replace(/(--(?:api-key|access-token|token|secret|password)\s+)(?:"[^"]*"|'[^']*'|[^\s]+)/gi, '$1[REDACTED]')
    .replace(/([?&](?:api[_-]?key|access[_-]?token|token|secret|password)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\b(?:sk-(?:ant|proj)?-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, '[REDACTED]')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  return clipUtf8(text, maxBytes);
}

export function normalizeDiagnostics(value, options = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const stdout = redactDiagnosticText(value.stdout, { ...options, maxBytes: MAX_DIAGNOSTIC_OUTPUT_BYTES });
  const stderr = redactDiagnosticText(value.stderr, { ...options, maxBytes: MAX_DIAGNOSTIC_OUTPUT_BYTES });
  const error = redactDiagnosticText(value.error, { ...options, maxBytes: MAX_DIAGNOSTIC_ERROR_BYTES });
  const command = redactDiagnosticText(value.command, { ...options, maxBytes: 4096 });
  const cwd = redactDiagnosticText(value.cwd, { ...options, maxBytes: 4096 });
  const stage = /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(value.stage ?? '') ? value.stage : 'operation';
  const tool = /^[a-z0-9][a-z0-9 ._-]{0,39}$/i.test(value.tool ?? '') ? value.tool : 'Falco Studio';
  const capturedAt = Number.isFinite(Date.parse(value.capturedAt ?? '')) ? new Date(value.capturedAt).toISOString() : new Date().toISOString();
  return {
    version: 1,
    tool,
    stage,
    command: command.text,
    cwd: cwd.text,
    exitCode: Number.isInteger(value.exitCode) ? value.exitCode : null,
    durationMs: Number.isFinite(value.durationMs) ? Math.max(0, Math.min(600000, Math.round(value.durationMs))) : null,
    capturedAt,
    nodeVersion: typeof value.nodeVersion === 'string' ? value.nodeVersion.slice(0, 80) : process.version,
    platform: typeof value.platform === 'string' ? value.platform.slice(0, 80) : `${process.platform} ${os.arch()}`,
    stdout: stdout.text,
    stderr: stderr.text,
    error: error.text,
    truncated: Boolean(value.truncated || stdout.truncated || stderr.truncated || error.truncated || command.truncated || cwd.truncated)
  };
}

export function createCommandDiagnostics({ tool = 'Wrangler', stage = 'command', command = '', cwd = '', result = null,
  error = '', durationMs = null, env = process.env } = {}) {
  return normalizeDiagnostics({
    tool, stage, command, cwd,
    exitCode: Number.isInteger(result?.code) ? result.code : null,
    durationMs,
    capturedAt: new Date().toISOString(),
    nodeVersion: process.version,
    platform: `${process.platform} ${os.arch()}`,
    stdout: result?.stdout ?? '',
    stderr: result?.stderr ?? '',
    error,
    truncated: Boolean(result?.truncated)
  }, { env });
}

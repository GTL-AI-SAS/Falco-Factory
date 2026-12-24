const SUMMARY = /^# (?:tests|pass|fail|cancelled|skipped|todo)\b/;

/** Extract concise actionable details from Node's TAP reporter without copying full test output. */
export function parseTapFailures(output, { maxFailures = 8, maxLines = 18, maxChars = 2400 } = {}) {
  const lines = String(output ?? '').split(/\r?\n/);
  const failures = [];
  for (let index = 0; index < lines.length && failures.length < maxFailures; index++) {
    const match = lines[index].match(/^not ok (\d+)(?: - (.*))?$/);
    if (!match) continue;
    let name = match[2]?.trim() || '';
    for (let prior = index - 1; prior >= Math.max(0, index - 5); prior--) {
      const subtest = lines[prior].match(/^# Subtest: (.+)$/);
      if (subtest) { name ||= subtest[1].trim(); break; }
    }
    const detail = [];
    for (let cursor = index + 1; cursor < lines.length && detail.length < maxLines; cursor++) {
      const line = lines[cursor];
      if (/^(?:not ok|ok) \d+\b/.test(line) || SUMMARY.test(line) || /^1\.\.\d+/.test(line)) break;
      if (/^# Subtest: /.test(line)) break;
      if (line.trim()) detail.push(line);
    }
    failures.push({ testNumber: Number(match[1]), name: name || `Test ${match[1]}`,
      diagnostic: detail.join('\n').slice(0, maxChars) });
  }
  return failures;
}

/** Keep TAP diagnostics useful while redacting common secret-shaped values. */
export function sanitizeTapDiagnostics(value) {
  return String(value ?? '')
    .replace(/\bBearer\s+[^\s"'`]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,})\b/g, '[REDACTED_KEY]')
    .replace(/((?:api[_-]?key|access[_-]?token|password|secret|credential)\s*[:=]\s*["']?)[^\s,"'}`]+/gi, '$1[REDACTED]');
}

export function tapSummary(output) {
  const text = String(output ?? '');
  const number = key => Number(text.match(new RegExp(`^# ${key} (\\d+)$`, 'm'))?.[1] ?? -1);
  return { total:number('tests'), passed:number('pass'), failed:number('fail'), skipped:number('skipped'), cancelled:number('cancelled') };
}

/** Render the default Studio result as a compact summary plus failures only. */
export function formatTapResult(output, { label = 'Test suite', status = 'unknown', durationMs, logFile, maxFailures = 25, truncated = false } = {}) {
  const text = String(output ?? '');
  const summary = tapSummary(text);
  const failures = parseTapFailures(text, { maxFailures, maxLines:18, maxChars:1600 });
  const lines = [`${label}: ${String(status).toUpperCase()}`];

  if (summary.total >= 0) {
    lines.push(`Tests: ${summary.total} · Passed: ${summary.passed} · Failed: ${summary.failed} · Skipped: ${Math.max(0, summary.skipped)} · Cancelled: ${Math.max(0, summary.cancelled)}`);
  }
  if (Number.isFinite(durationMs)) lines.push(`Duration: ${(durationMs / 1000).toFixed(1)} s`);

  if (failures.length) {
    lines.push('', `Failures (${summary.failed >= 0 ? summary.failed : failures.length}):`);
    for (const failure of failures) {
      lines.push('', `[${failure.testNumber}] ${failure.name}`);
      if (failure.diagnostic) lines.push(failure.diagnostic);
    }
    if (summary.failed > failures.length) lines.push('', `Showing the first ${failures.length} failure details.`);
  } else if (summary.failed > 0) {
    lines.push('', 'The TAP summary reports failures, but no individual failure details could be parsed.');
  } else if (summary.total >= 0) {
    lines.push('', 'No failing tests.');
  } else if (text.trim()) {
    lines.push('', 'Runner diagnostics:', sanitizeTapDiagnostics(text).slice(-6000));
  } else {
    lines.push('', 'The test process produced no output.');
  }

  if (logFile) lines.push('', `Full TAP log saved: ${logFile}`);
  if (truncated) lines.push('Warning: TAP output exceeded the 2 MB capture limit; the saved log contains only the most recent output.');
  return lines.join('\n');
}

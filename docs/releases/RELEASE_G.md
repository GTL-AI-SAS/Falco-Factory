# Release G — Factory 1.12.3: In-app Studio diagnostics

## Summary

Falco Studio now exposes bounded, redacted process diagnostics directly from Create and Manage Release Logs. Users no longer need to launch the Windows executable from a terminal or inspect process trees merely to retrieve a Wrangler build error.

## What changed

- Wrangler dry-run bundle validation preserves exit code, stdout, stderr, command, working directory, duration and capture timestamp when it fails.
- Wrangler publish failures attach the same structured diagnostic format.
- Other managed/Create job failures retain a sanitized Studio error/stack report when no process-specific output is available.
- Create and Manage Release Logs expose a **Raw diagnostics** viewer with Copy and Download actions.
- Manage adds **Validate local bundle · no deploy**, a standalone Wrangler dry-run that exercises the saved local source without Cloudflare preflight or deployment.
- Operations History can reopen diagnostics for retained jobs.
- Normal job polling exposes only a `hasDiagnostics` flag; raw output is served by a separate local-token-protected endpoint.
- Redacted diagnostic payloads are stored separately from operation metadata when local operation history is enabled.

## Security and limits

- Redacts known secret environment values, bearer credentials, common provider/API token formats and credential-like assignments.
- Does not capture environment dumps, provider request bodies, Wrangler credential stores or temporary secret-file contents.
- Caps stdout and stderr at 48 KiB each and error/stack text at 8 KiB.
- Uses the existing private `.falco-operations/<worker>/` history retention: maximum 10 records per Worker, three days.
- When operation history is disabled, diagnostics are available only while the current Studio process retains the job.

## Known limitation

This release improves observability; it does not claim to fix the specific `falco-studio-copilot` runtime-upgrade dry-run failure reported during manual acceptance. The next run can now expose the exact Wrangler diagnostic so the underlying build issue can be fixed from evidence.

## Validation

Automated tests cover Wrangler dry-run error capture, credential redaction, token-protected diagnostics retrieval, history persistence, and the Create/Manage UI controls. No Cloudflare deployment or remote Worker mutation is required for this feature.

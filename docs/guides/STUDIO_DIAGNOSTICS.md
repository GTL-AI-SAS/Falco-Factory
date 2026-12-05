# Falco Studio diagnostics

## Validate a saved local bundle without deploying

In **Manage → Runtime diagnostics**, choose **Validate local bundle · no deploy**. Studio runs Wrangler `deploy --dry-run` against the saved project files, captures the build output and checks the uncompressed bundle size. It does not run the Cloudflare managed preflight, upload a Worker, change a deployment, or write Worker secrets. If validation fails, the Release Log exposes **Raw diagnostics**.

## Open raw process output

When a Create or Manage operation fails, its Release Log shows a **Raw diagnostics** control if detailed output was captured. Open it to inspect:

- Tool and operation stage.
- Command and working directory.
- Exit code and elapsed time.
- Node.js version and operating-system context.
- Standard output (`stdout`) and standard error (`stderr`).
- Error/stack details when a process could not start or complete.
- Whether output was truncated.

Use **Copy diagnostics** to paste a report into an issue or **Download .txt** to attach it. The Operations History also offers the report for retained jobs.

## Security and retention

“Raw” means the process output is preserved for diagnosis, not that secrets are shown. Falco redacts known credential values from the Studio environment, bearer credentials, common API-key/token formats, and values assigned to credential-like fields. It never intentionally captures a full environment dump, provider request body, Wrangler credential store or secret-file contents. Always inspect a report before sharing it externally.

Each stdout/stderr stream is capped at 48 KiB; error/stack text is capped at 8 KiB. The diagnostics endpoint is restricted to the loopback Studio host and requires the current local Studio token. Normal job polling returns only a `hasDiagnostics` flag.

If local operation history is enabled, the redacted diagnostic payload is stored separately from the operation timeline under `.falco-operations/<worker>/`. It follows the existing maximum of 10 records per Worker and three-day retention. If operation history is disabled, diagnostics remain available for the current Studio process only.

## What diagnostics do not mean

A captured error is evidence about the local process stage. A Wrangler dry-run failure occurs before deployment; it does not prove Cloudflare rejected an upload. Conversely, a failed post-deployment health check does not mean the deployment itself failed. Check the operation stage, exit code and remote verification separately.

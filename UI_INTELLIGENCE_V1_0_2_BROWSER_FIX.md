# UI Intelligence v1.0.2 — browser qualification launcher correction

Factory version stays 1.12.33. No Worker runtime, configuration, action contract, qualification fixture, or gate policy changes.

The new UI navigation browser test previously searched only for standalone Chrome/Chromium executables, even when the existing Playwright suite was fully operational. The Technical Gate does not forward FALCO_CHROMIUM from the parent environment. The navigation test now uses the same Playwright import and chromium.launch behavior as the existing ten browser tests, including default Playwright-managed browser discovery. All existing navigation assertions are preserved; real missing dependencies still cause an explicit skip, and the Technical Gate still blocks skipped tests.

Validation here: Node 22.16.0, navigation unit suite 11/11; updated browser test 1/1 against real system Chromium using the available Playwright core driver (1.57 beta) and explicit local browser path. The ten existing browser tests were attempted but the container browser policy blocked localhost navigation (ERR_BLOCKED_BY_ADMINISTRATOR). The exact locked Playwright 1.62.1 installation and native Windows Technical Gate were not validated here. No Cloudflare calls or deployments were performed.

Install: close Studio, back up the existing Factory, overlay the contents of this ZIP (merge directories, replace files). Alternatively replace only falco-qa/falco-studio-copilot-v2/tests/browser/ui-navigation.test.mjs. Restart Studio and rerun Technical Qualification. There is no need to reimport Copilot configuration or recreate the Worker for this fix. If a browser dependency really is missing, run npm ci and npx playwright install chromium from the Factory root.

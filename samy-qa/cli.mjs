#!/usr/bin/env node
import { runQaCli } from './lib/cli.mjs';

try {
  await runQaCli(process.argv.slice(2));
} catch (error) {
  console.error(`Falco QA: ${error.message}`);
  process.exitCode = 1;
}

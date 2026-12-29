#!/usr/bin/env node
/**
 * taskgrid CLI entry point. All logic lives in `src/cli.js` so it can be
 * tested in-process; this wrapper only wires process IO to it.
 *
 * Ctrl-C is handled gracefully: the first interrupt cancels the run (running
 * handlers observe the abort, the partial report is printed, exit code 1),
 * a second interrupt forces an exit with code 130.
 */
import { main } from '../src/cli.js';
import { createInterruptToken } from '../src/cancellation.js';

const { token, dispose } = createInterruptToken({ target: process });
try {
  process.exitCode = await main(process.argv.slice(2), { token });
} finally {
  dispose();
}

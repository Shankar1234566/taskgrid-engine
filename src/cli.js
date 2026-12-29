/**
 * Command line interface for taskgrid-engine.
 *
 * ```text
 * taskgrid run <config.json>       execute a schedule (exit 0 ok / 1 failed / 2 usage)
 * taskgrid plan <config.json>      dry-run: order, waves, critical path
 * taskgrid inspect <config.json>   structure stats + ASCII dependency tree
 * taskgrid validate <config.json>  check config + handler modules, run nothing
 * ```
 *
 * The entry point is {@link main}: it takes an argv array and an IO bag so
 * tests can drive it in-process without spawning a shell. `bin/taskgrid.js`
 * is a five-line wrapper around it.
 */

import { isAbsolute, resolve as resolvePath } from 'node:path';
import process from 'node:process';

import { TaskGridError, ValidationError, TaskExecutionError, TaskCancelledError } from './errors.js';
import { VERSION } from './version.js';
import {
  loadScheduleConfig,
  parseScheduleConfig,
  buildGraph,
  resolveHandlerModules,
  runOptionsFromConfig,
} from './config.js';
import { runSchedule } from './runner.js';
import { formatText, formatJson } from './report.js';
import { createPlan, formatPlan } from './plan.js';
import { renderDag, renderWaves } from './visualize.js';

/** Exit code: success. */
export const EXIT_OK = 0;
/** Exit code: the schedule ran but tasks failed (or the run was cancelled). */
export const EXIT_RUN_FAILED = 1;
/** Exit code: bad usage, bad config or unreadable input. */
export const EXIT_USAGE = 2;

/** Usage text printed by `--help` and on usage errors. */
export const USAGE = `taskgrid - dependency-aware task runner

Usage:
  taskgrid run <config.json> [options]    Execute the schedule
  taskgrid plan <config.json>             Show the execution plan (dry run)
  taskgrid inspect <config.json>          Show structure and dependency tree
  taskgrid validate <config.json>         Validate config and handler modules
  taskgrid help                           Show this help

Options:
  -c, --concurrency <n>   Maximum parallel tasks (overrides config defaults)
      --timeout <ms>      Default per-task timeout in milliseconds
      --continue-on-error Resolve with ok:false instead of rejecting
      --no-fail-fast      Keep independent branches running after a failure
      --json              Machine readable output (run, plan, inspect)
      --no-resolve        validate: skip importing handler modules
  -h, --help              Show this help
  -V, --version           Show the version

Use "-" as the config path to read the schedule from stdin.
Exit codes: 0 success, 1 run failed, 2 usage or configuration error.
`;

/**
 * Parse an argv array (without the node/script prefix).
 *
 * @param {string[]} argv
 * @returns {{command: string|null, target: string|null, flags: Record<string, any>, errors: string[]}}
 */
export function parseArgs(argv) {
  const result = { command: null, target: null, flags: {}, errors: [] };
  let index = 0;

  const valueOf = (flag, inline) => {
    if (inline !== undefined) return inline;
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('-')) {
      result.errors.push(`Option "${flag}" requires a value`);
      return undefined;
    }
    index += 1;
    return next;
  };

  while (index < argv.length) {
    const token = argv[index];
    if (token === '--help' || token === '-h') result.flags.help = true;
    else if (token === '--version' || token === '-V') result.flags.version = true;
    else if (token === '--json') result.flags.json = true;
    else if (token === '--no-resolve') result.flags.noResolve = true;
    else if (token === '--continue-on-error') result.flags.continueOnError = true;
    else if (token === '--no-fail-fast') result.flags.failFast = false;
    else if (token.startsWith('--concurrency=')) {
      result.flags.concurrency = valueOf('--concurrency', token.slice(14));
    } else if (token === '--concurrency' || token === '-c') {
      result.flags.concurrency = valueOf(token);
    } else if (token.startsWith('--timeout=')) {
      result.flags.timeout = valueOf('--timeout', token.slice(10));
    } else if (token === '--timeout') {
      result.flags.timeout = valueOf(token);
    } else if (token.startsWith('-') && token.length > 1) {
      result.errors.push(`Unknown option "${token}"`);
    } else if (result.command === null) {
      result.command = token;
    } else if (result.target === null) {
      result.target = token;
    } else {
      result.errors.push(`Unexpected argument "${token}"`);
    }
    index += 1;
  }
  return result;
}

/**
 * Run the CLI.
 *
 * @param {string[]} argv Arguments after the executable name.
 * @param {{stdout?: (text: string) => void, stderr?: (text: string) => void,
 *          stdinText?: string|null, cwd?: string}} [io] Injection points for tests.
 * @returns {Promise<number>} Process exit code (0 / 1 / 2).
 */
export async function main(argv, io = {}) {
  const out = io.stdout ?? ((text) => process.stdout.write(text));
  const err = io.stderr ?? ((text) => process.stderr.write(text));
  const cwd = io.cwd ?? process.cwd();

  const args = parseArgs(argv);

  if (args.flags.version) {
    out(`${VERSION}\n`);
    return EXIT_OK;
  }
  if (args.flags.help || args.command === 'help') {
    out(USAGE);
    return EXIT_OK;
  }
  if (args.errors.length > 0) {
    for (const message of args.errors) err(`error: ${message}\n`);
    err(`\nRun "taskgrid help" for usage.\n`);
    return EXIT_USAGE;
  }
  if (args.command === null) {
    err('error: missing command\n');
    err(`\nRun "taskgrid help" for usage.\n`);
    return EXIT_USAGE;
  }
  if (!['run', 'plan', 'inspect', 'validate'].includes(args.command)) {
    err(`error: unknown command "${args.command}"\n`);
    err(`\nRun "taskgrid help" for usage.\n`);
    return EXIT_USAGE;
  }
  if (args.target === null) {
    err(`error: missing config file for "${args.command}"\n`);
    err(`\nRun "taskgrid help" for usage.\n`);
    return EXIT_USAGE;
  }

  try {
    const ioOverrides = buildRunOverrides(args.flags);
    // An injected token lets the bin wrapper turn Ctrl-C into a graceful
    // cancellation (partial report, exit 1) instead of a hard kill.
    if (io.token) ioOverrides.token = io.token;
    switch (args.command) {
      case 'validate':
        return await commandValidate(args, { out, err, cwd, io });
      case 'plan':
        return await commandPlan(args, { out, err, cwd, io });
      case 'inspect':
        return await commandInspect(args, { out, err, cwd, io });
      case 'run':
        return await commandRun(args, { out, err, cwd, io }, ioOverrides);
      default:
        return EXIT_USAGE;
    }
  } catch (error) {
    if (error instanceof TaskExecutionError || error instanceof TaskCancelledError) {
      // Run failures are reported by commandRun; if one escapes, fall through.
      err(`error: ${error.message}\n`);
      return EXIT_RUN_FAILED;
    }
    if (error instanceof TaskGridError || error instanceof TypeError) {
      err(`error: ${error.message}\n`);
      return EXIT_USAGE;
    }
    throw error;
  }
}

/**
 * Translate CLI flags into `runSchedule` option overrides.
 *
 * @param {Record<string, any>} flags
 * @returns {object}
 */
function buildRunOverrides(flags) {
  const overrides = {};
  if (flags.concurrency !== undefined) overrides.concurrency = Number(flags.concurrency);
  if (flags.timeout !== undefined) overrides.defaultTimeoutMs = Number(flags.timeout);
  if (flags.continueOnError !== undefined) overrides.continueOnError = flags.continueOnError;
  if (flags.failFast !== undefined) overrides.failFast = flags.failFast;
  return overrides;
}

/**
 * Load the config from a path, a file URL, or stdin (`-`).
 *
 * @param {string} target
 * @param {{out: Function, err: Function, cwd: string, io: object}} ctx
 * @returns {Promise<{config: object, warnings: string[], baseDir: string}>}
 */
async function loadConfig(target, ctx) {
  if (target === '-') {
    const text = ctx.io.stdinText;
    if (typeof text !== 'string') {
      throw new ValidationError(
        'Reading the config from stdin requires piped input ("-" with no data received)',
        { path: 'config' },
      );
    }
    const { config, warnings } = parseScheduleConfig(text);
    return { config, warnings, baseDir: ctx.cwd };
  }
  const loaded = await loadScheduleConfig(resolveUserPath(target, ctx.cwd));
  return loaded;
}

/**
 * @param {string} target User supplied path.
 * @param {string} cwd
 * @returns {string} Absolute path (relative targets resolve against `cwd`).
 */
function resolveUserPath(target, cwd) {
  return isAbsolute(target) ? target : resolvePath(cwd, target);
}

/** `validate` command: parse + optional handler resolution, run nothing. */
async function commandValidate(args, ctx) {
  const { out } = ctx;
  const { config, warnings, baseDir } = await loadConfig(args.target, ctx);
  const notes = [...warnings];
  if (!args.flags.noResolve) {
    const { handlers, missing } = await resolveHandlerModules(config, { baseDir });
    const resolvedCount = Object.keys(handlers).length;
    notes.push(`${resolvedCount} handler module(s) resolved`);
    if (missing.length > 0) {
      notes.push(`tasks without handlers (will be skipped): ${missing.join(', ')}`);
    }
  } else {
    notes.push('handler modules not resolved (--no-resolve)');
  }
  const { graph } = buildGraph(config);
  notes.push(`graph ok: ${graph.size} task(s), ${graph.executionOrder().length} executable`);

  for (const note of notes) out(`ok: ${note}\n`);
  out(`config is valid: ${config.tasks.length} task(s)`);
  if (config.name) out(` for "${config.name}"`);
  out('\n');
  return EXIT_OK;
}

/** `plan` command: dry-run execution plan. */
async function commandPlan(args, ctx) {
  const { out, err } = ctx;
  // In JSON mode stdout must stay parseable: warnings go to stderr.
  const warn = args.flags.json ? err : out;
  const { config, warnings } = await loadConfig(args.target, ctx);
  for (const warning of warnings) warn(`warning: ${warning}\n`);
  // Handler resolution is intentionally out of scope for a dry run, so only
  // structural warnings from the config are shown here.
  const { graph } = buildGraph(config);
  const plan = createPlan(graph);
  if (args.flags.json) {
    out(`${JSON.stringify(plan, null, 2)}\n`);
  } else {
    out(formatPlan(plan));
  }
  return EXIT_OK;
}

/** `inspect` command: structure stats plus the ASCII tree. */
async function commandInspect(args, ctx) {
  const { out, err } = ctx;
  const warn = args.flags.json ? err : out;
  const { config, warnings } = await loadConfig(args.target, ctx);
  for (const warning of warnings) warn(`warning: ${warning}\n`);
  const { graph } = buildGraph(config);
  const plan = createPlan(graph);
  if (args.flags.json) {
    out(`${JSON.stringify({ ...plan, dag: renderDag(graph).trimEnd() }, null, 2)}\n`);
    return EXIT_OK;
  }
  out(formatPlan(plan));
  out(renderWaves(plan));
  out('\ndependency tree:\n');
  out(renderDag(graph));
  return EXIT_OK;
}

/** `run` command: execute the schedule and print the report. */
async function commandRun(args, ctx, overrides) {
  const { out, err } = ctx;
  // In JSON mode stdout must stay parseable: warnings go to stderr.
  const warn = args.flags.json ? err : out;
  const { config, warnings, baseDir } = await loadConfig(args.target, ctx);
  for (const warning of warnings) warn(`warning: ${warning}\n`);

  const { handlers, missing } = await resolveHandlerModules(config, { baseDir });
  if (missing.length > 0) {
    warn(`warning: tasks without handlers (will be skipped): ${missing.join(', ')}\n`);
  }
  const { graph, warnings: buildWarnings } = buildGraph(config, { handlers });
  for (const warning of buildWarnings) warn(`warning: ${warning}\n`);

  const options = runOptionsFromConfig(config, overrides);
  try {
    const summary = await runSchedule(graph, {}, options);
    out(
      args.flags.json
        ? formatJson(summary, { includeResults: true })
        : formatText(summary, { showResults: true }),
    );
    return summary.ok ? EXIT_OK : EXIT_RUN_FAILED;
  } catch (error) {
    if (error instanceof TaskExecutionError || error instanceof TaskCancelledError) {
      const summary = error.summary;
      out(
        args.flags.json
          ? formatJson(summary, { includeResults: true })
          : formatText(summary, { showResults: true }),
      );
      return EXIT_RUN_FAILED;
    }
    throw error;
  }
}

# TaskGrid Engine

A zero-dependency, dependency-aware task runner for Node.js: build a DAG of tasks, run them concurrently with retries, timeouts and cancellation, drive it all from a JSON pipeline file, and get a text, JSON or Markdown report back. Ships with a CLI.

- **Zero runtime dependencies** - only the Node.js standard library.
- **Real execution engine** - concurrency limits, per-task retries with backoff, timeouts, priorities, graceful Ctrl-C, lifecycle hooks, structured logging.
- **Declarative pipelines** - versioned JSON config with strict, aggregated validation and external handler modules.
- **Tested** - 345 tests across 30 test files; 2,577 lines of production code (2,568 `src/` + 9 `bin/`) plus 4,029 lines of tests; 99% line coverage overall.

## Overview

TaskGrid turns a pipeline description into a validated dependency graph and executes it. Parsing, graph building, scheduling and reporting are separate modules, so each stage can be used, tested and replaced on its own.

```
JSON config -> config loader -> TaskGraph -> planner (waves, critical path)
                                    |
                                    v
                              runSchedule() -> RunSummary -> text / JSON / Markdown
                                    ^
                              handlers + hooks + logger + cancellation token
```

You can use the engine as a library (`runSchedule`), drive it from the CLI (`taskgrid run pipeline.json`), or mix both.

## Key Features

- **Dependency graph** - topological ordering with deterministic tie-breaking by priority and insertion order, cycle detection with the cycle path, missing-dependency detection, diamond/duplicate dependency handling, subgraphs (weakly connected components) for partitioning large pipelines.
- **Execution** - configurable concurrency, per-task timeouts, retries with exponential backoff and jitter, priorities, fail-fast vs continue-on-error, dependents of a failed task are skipped (never run on a broken foundation).
- **Cancellation** - cooperative cancellation via `AbortSignal` or a `CancellationToken`; the CLI maps Ctrl-C to a graceful stop with a partial report (exit 1), a second Ctrl-C forces exit 130.
- **Configuration** - a versioned JSON schedule file with aggregated validation (all problems reported at once), defaults inheritance, and handler specs like `"./tasks/build.js#build"` resolved relative to the config file.
- **Observability** - pluggable structured logger, lifecycle hooks (start, success, failure, retry, skip, finish) with hook-failure isolation, and reports as aligned text, stable JSON or a Markdown table for CI job summaries.
- **CLI** - `run`, `plan`, `inspect`, `validate`, `--json`, `-c/--concurrency`, `--timeout`, `--continue-on-error`, `--no-fail-fast`, clear exit codes (`0` clean, `1` run failed, `2` usage/config error).

## Installation

Requires Node.js >= 18.17.0. The project has no dependencies.

```bash
git clone https://github.com/Shankar1234566/taskgrid-engine.git
cd taskgrid-engine
npm install --no-audit --no-fund   # installs nothing; verifies the tree is empty
npm test
```

To use it from another project, clone it next to your code and import from the path, or link it with `npm link`.

## Quick Start (library)

```js
import { TaskGraph, runSchedule, formatText } from 'taskgrid-engine';

const graph = new TaskGraph();
graph.addTasks([
  { id: 'build', handler: async () => 'dist' },
  { id: 'lint', handler: async () => 'clean' },
  { id: 'test', deps: ['build'], handler: async () => '12 passed' },
  { id: 'pack', deps: ['test', 'lint'], handler: async () => 'pkg.tgz' },
]);

const summary = await runSchedule(graph, {}, { concurrency: 2 });
console.log(formatText(summary, { showResults: true }));
// TaskGrid run: OK (4 tasks, 4 ok, 0 failed, 0 skipped, 0 cancelled) in 1ms
//
// task                         state      attempts  time
// ----------------------------------------------------------
// build                        ok         1         0ms
// lint                         ok         1         0ms
// test                         ok         1         0ms
// pack                         ok         1         0ms
//
// results:
//   build: dist
//   lint: clean
//   test: 12 passed
//   pack: pkg.tgz
console.log(summary.results.pack); // 'pkg.tgz'
```

Every handler receives `(context)` with `{ taskId, dependencies, results, attempt, signal, logger, meta, graph }` - `results` maps upstream task ids to their return values (e.g. `results.build`), `signal` is an `AbortSignal` that lets long work observe cancellation, and `meta` carries the task's free-form `meta` field from the config.

## Quick Start (JSON pipeline)

```json
{
  "version": 1,
  "name": "release",
  "defaults": { "concurrency": 2, "retries": 1, "timeoutMs": 30000 },
  "tasks": [
    { "id": "build", "handler": "./tasks/build.js#build" },
    { "id": "lint", "handler": "./tasks/lint.js" },
    { "id": "test", "deps": ["build"], "handler": "./tasks/test.js" },
    { "id": "pack", "deps": ["test", "lint"], "handler": "./tasks/pack.js#pack", "priority": 10 }
  ]
}
```

- `handler` is either `"./relative/path.js"` (uses the module's default export) or `"./relative/path.js#namedExport"`, resolved relative to the config file.
- `defaults` applies to every task; per-task keys (`deps`, `timeoutMs`, `retries`, `priority`, `meta`, ...) win.
- Unknown keys, duplicate ids, missing dependencies and bad types are all reported together in one `ValidationError` with structured `context.errors`.
- Handler modules are imported when you `run` or `validate`; `validate --no-resolve` checks the structure only. Tasks without a resolvable handler are skipped with a warning (or fail the run with `requireHandlers: true`).
- Handler files are ES modules (this package is `"type": "module"`): use `export default` or a named export matching the `#name` suffix.

## CLI

```bash
node bin/taskgrid.js run pipeline.json            # execute and print the report
node bin/taskgrid.js plan pipeline.json           # dry run: waves + critical path
node bin/taskgrid.js inspect pipeline.json        # structure stats + dependency tree
node bin/taskgrid.js validate pipeline.json       # exit 0/2 without running (--no-resolve to skip handlers)
node bin/taskgrid.js run pipeline.json --json     # machine-readable summary on stdout
node bin/taskgrid.js run pipeline.json -c 4 --timeout 5000
node bin/taskgrid.js run pipeline.json --continue-on-error
node bin/taskgrid.js run pipeline.json --no-fail-fast
node bin/taskgrid.js help | --version
```

Exit codes: `0` clean run, `1` run failed/cancelled, `2` usage or configuration error. In `--json` mode stdout contains exactly one JSON document (warnings go to stderr). Use `-` as the config path to read the schedule from stdin.

Example `plan` output:

```text
Schedule plan: 4 tasks, 3 dependencies, 3 waves, max depth 2
critical path (3): build > test > pack
roots: build, lint | leaves: pack

wave 0 (2 tasks)
  build
  lint
wave 1 (1 task)
  test
wave 2 (1 task)
  pack
```

## Failure Handling

| failFast | continueOnError | behaviour |
| --- | --- | --- |
| `true` (default) | `false` (default) | first failure stops scheduling; already-running tasks finish; `runSchedule` throws `TaskExecutionError` (with `error.summary`); exit 1 |
| `true` | `true` | scheduling still stops at the first failure, but the run resolves with `ok: false` instead of throwing; exit 1 |
| `false` | `false` | every independent task gets its chance; each failure is recorded and dependents are skipped; throws `TaskExecutionError` at the end; exit 1 |
| `false` | `true` | maximal isolation: failures never stop unrelated tasks; returns `ok: false`; exit 1 |

In all four modes, dependents of a failed task are **skipped**, never executed on a broken foundation, and the summary reports `ok / failed / skipped / cancelled` counts plus per-task durations, attempts and error codes.

## Hooks and Logging

```js
import { runSchedule, createLogger } from 'taskgrid-engine';

const logger = createLogger({ level: 'info' });   // levels: trace, debug, info, warn, error, silent
const summary = await runSchedule(graph, {
  onTaskStart({ taskId, attempt }) { logger.debug(`starting ${taskId} (attempt ${attempt})`); },
  onTaskRetry({ taskId, attempt, delayMs }) { logger.warn(`${taskId} retry ${attempt} in ${delayMs}ms`); },
  onTaskEnd({ taskId, state, error }) { if (state === 'FAILED') logger.error(`${taskId} failed: ${error.message}`); },
}, { logger });
```

Supported hooks: `onRunStart`, `onTaskStart`, `onTaskRetry`, `onTaskEnd`, `onTaskSkip`, `onTaskCancel` and `onRunEnd`. Hook failures are isolated: a throwing hook is recorded in `summary.hookFailures` and never crashes the run.

## Cancellation

```js
import { runSchedule, createInterruptToken } from 'taskgrid-engine';

const { token, dispose } = createInterruptToken(); // SIGINT/SIGTERM -> token
try {
  const summary = await runSchedule(graph, {}, { token });
  console.log(summary.ok); // true if nothing failed or was cancelled
} catch (error) {
  // Cancellation rejects with TaskCancelledError; the partial report is on
  // error.summary: pending tasks have state 'cancelled', running ones finish.
  console.log(error.summary.states);
} finally {
  dispose();
}
```

Handlers observe `context.signal` (an `AbortSignal`) and should stop early; tasks that have not started are marked `cancelled` instead of running.

## Reporting

```js
import { formatText, formatJson, formatMarkdown, exitCodeFor } from 'taskgrid-engine';

formatText(summary, { showResults: true }); // aligned human report
formatJson(summary);                        // stable machine-readable object
formatMarkdown(summary);                    // Markdown table for CI job summaries
exitCodeFor(summary);                       // 0 | 1 - same convention as the CLI
```

## Testing

```bash
npm test                  # node --test, runs all 30 test files
npm run test:coverage     # built-in Node coverage
npm run check             # syntax check + full suite
```

The suite covers graph construction, ordering determinism, cycle/missing-dependency errors, the full failure matrix, retries/backoff, timeouts, cancellation (including interrupt wiring), config validation and CLI exit codes. Tests are written with `node:test` and `node:assert` - no test framework dependency. Current numbers: 345 tests, 99% line / 96% branch coverage across all files.

## Project Structure

```text
taskgrid-engine/
  bin/taskgrid.js        CLI entry point (wires process IO + Ctrl-C to src/cli.js)
  src/
    index.js             public API surface
    errors.js            typed error hierarchy with stable codes
    validation.js        shared input validation helpers
    task.js              task records and defaults
    graph.js             TaskGraph: ordering, waves, depth, subgraphs, JSON
    retry.js             retry policies (backoff, jitter, retryIf)
    cancellation.js      CancellationToken, AbortSignal interop, interrupt wiring
    timeout.js           per-task deadline enforcement
    hooks.js             lifecycle hook dispatch with failure isolation
    logger.js            leveled structured logger
    runner.js            runSchedule: concurrency, scheduling, summary
    report.js            text / JSON / Markdown formatters, exit codes
    config.js            JSON schedule loading, validation, handler resolution
    plan.js              dry-run plans: waves, critical path
    visualize.js         ASCII tree, wave list, Graphviz DOT output
    cli.js               argument parsing and command implementations
    version.js           single source of truth for the version string
  tests/                 345 tests in 30 files + JSON/handler fixtures
  .github/workflows/ci.yml   CI: Node 20 & 22, syntax check, tests, coverage, CLI smoke test
```

## License

MIT - see [LICENSE](LICENSE).

---
Developed by [Dasari Bhavani Shankar](https://github.com/Shankar1234566)

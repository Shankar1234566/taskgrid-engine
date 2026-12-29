/**
 * TaskGrid Engine - public API.
 *
 * A dependency-aware task runner for Node.js:
 *
 * ```js
 * import { TaskGraph, runSchedule, formatText } from 'taskgrid-engine';
 *
 * const graph = new TaskGraph();
 * graph.addTasks([
 *   { id: 'build', handler: async () => 'dist/' },
 *   { id: 'test', deps: ['build'], handler: async ({ results }) => results.build },
 * ]);
 *
 * const summary = await runSchedule(graph, {}, { concurrency: 2 });
 * console.log(formatText(summary));
 * ```
 *
 * Everything exported here is covered by the test suite; internal modules may
 * change without notice, this surface follows semver.
 */

import { VERSION } from './version.js';
export { VERSION };

// Core engine
export { TaskGraph } from './graph.js';
export { runSchedule } from './runner.js';
export {
  TaskState,
  TaskRunState,
  TERMINAL_STATES,
  createTask,
  resolveRetries,
  resolveTimeout,
} from './task.js';

// Errors
export {
  TaskGridError,
  ValidationError,
  DuplicateTaskError,
  MissingDependencyError,
  SelfDependencyError,
  CycleError,
  DependentsExistError,
  TaskExecutionError,
  TaskTimeoutError,
  TaskCancelledError,
  HookError,
} from './errors.js';

// Retries
export {
  BackoffStrategy,
  createRetryPolicy,
  delayFor,
  shouldRetry,
} from './retry.js';

// Cancellation
export {
  CancellationToken,
  resolveCancellation,
  cancellationPromise,
  createInterruptToken,
} from './cancellation.js';

// Hooks
export { HOOK_NAMES, createHookRegistry, activeHookCount } from './hooks.js';

// Logging
export { LogLevel, LEVEL_NAMES, createLogger, createNullLogger, createMemoryLogger, resolveLevel } from './logger.js';

// Reporting
export { formatText, formatJson, formatVerdict, formatMarkdown, exitCodeFor } from './report.js';

// Schedule configuration (JSON pipelines)
export {
  CONFIG_VERSION,
  CONFIG_KEYS,
  DEFAULT_KEYS,
  TASK_CONFIG_KEYS,
  validateScheduleConfig,
  parseScheduleConfig,
  loadScheduleConfig,
  buildGraph,
  runOptionsFromConfig,
  splitHandlerSpec,
  resolveHandlerModules,
} from './config.js';

// Dry-run planning and visualisation
export { createPlan, formatPlan } from './plan.js';
export { renderDag, renderWaves, renderDot, DOT_RANK_DIRS, DEFAULT_SYMBOLS } from './visualize.js';

// CLI (also usable programmatically)
export { main as runCli, parseArgs as parseCliArgs, USAGE, EXIT_OK, EXIT_RUN_FAILED, EXIT_USAGE } from './cli.js';

// Timeout helpers
export { withTimeout, sleep } from './timeout.js';

// Validation helpers (useful for CLI argument parsing)
export {
  RUN_OPTION_KEYS,
  MAX_TASK_ID_LENGTH,
  MAX_DEPENDENCIES,
  MAX_CONCURRENCY,
  normalizeRunOptions,
  assertTaskId,
  assertDependencies,
  assertHandler,
  assertInteger,
  assertBoolean,
  assertObject,
  describe as describeValue,
} from './validation.js';

import { TaskGraph as _TaskGraph } from './graph.js';
import { runSchedule as _runSchedule } from './runner.js';
import { formatText as _formatText, formatJson as _formatJson } from './report.js';

export default {
  VERSION,
  TaskGraph: _TaskGraph,
  runSchedule: _runSchedule,
  formatText: _formatText,
  formatJson: _formatJson,
};

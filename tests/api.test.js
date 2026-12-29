import test from 'node:test';
import assert from 'node:assert/strict';
import api, * as named from '../src/index.js';

test('VERSION is a semantic version string', () => {
  assert.match(named.VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(api.VERSION, named.VERSION);
});

test('the core engine is exported', () => {
  assert.equal(typeof named.TaskGraph, 'function');
  assert.equal(typeof named.runSchedule, 'function');
  assert.equal(typeof named.createTask, 'function');
  assert.equal(named.TaskGraph.name, 'TaskGraph');
});

test('the state model is exported', () => {
  assert.equal(typeof named.TaskState, 'object');
  assert.equal(typeof named.TaskRunState, 'function');
  assert.ok(Array.isArray(named.TERMINAL_STATES));
  assert.equal(typeof named.resolveRetries, 'function');
  assert.equal(typeof named.resolveTimeout, 'function');
});

test('every error class is exported', () => {
  const classes = [
    'TaskGridError',
    'ValidationError',
    'DuplicateTaskError',
    'MissingDependencyError',
    'SelfDependencyError',
    'CycleError',
    'DependentsExistError',
    'TaskExecutionError',
    'TaskTimeoutError',
    'TaskCancelledError',
    'HookError',
  ];
  for (const name of classes) {
    assert.equal(typeof named[name], 'function', `${name} is exported`);
    assert.ok(named[name].prototype instanceof Error || name === 'TaskGridError');
  }
});

test('retry helpers are exported', () => {
  assert.equal(typeof named.createRetryPolicy, 'function');
  assert.equal(typeof named.delayFor, 'function');
  assert.equal(typeof named.shouldRetry, 'function');
  assert.equal(typeof named.BackoffStrategy, 'object');
  assert.equal(named.BackoffStrategy.EXPONENTIAL, 'exponential');
});

test('cancellation, hooks and logging are exported', () => {
  assert.equal(typeof named.CancellationToken, 'function');
  assert.equal(typeof named.resolveCancellation, 'function');
  assert.equal(typeof named.cancellationPromise, 'function');
  assert.ok(Array.isArray(named.HOOK_NAMES));
  assert.equal(typeof named.createHookRegistry, 'function');
  assert.equal(typeof named.activeHookCount, 'function');
  assert.equal(typeof named.createLogger, 'function');
  assert.equal(typeof named.createNullLogger, 'function');
  assert.equal(typeof named.createMemoryLogger, 'function');
  assert.equal(typeof named.resolveLevel, 'function');
  assert.equal(typeof named.LogLevel, 'object');
  assert.ok(Array.isArray(named.LEVEL_NAMES));
});

test('reporting and validation helpers are exported', () => {
  assert.equal(typeof named.formatText, 'function');
  assert.equal(typeof named.formatJson, 'function');
  assert.equal(typeof named.formatVerdict, 'function');
  assert.equal(typeof named.exitCodeFor, 'function');
  assert.equal(typeof named.normalizeRunOptions, 'function');
  assert.ok(Array.isArray(named.RUN_OPTION_KEYS));
  assert.equal(typeof named.MAX_TASK_ID_LENGTH, 'number');
  assert.equal(typeof named.MAX_CONCURRENCY, 'number');
});

test('the default export mirrors the named exports', () => {
  assert.equal(typeof api, 'object');
  assert.equal(api.TaskGraph, named.TaskGraph);
  assert.equal(api.runSchedule, named.runSchedule);
  assert.equal(api.formatText, named.formatText);
  assert.equal(api.formatJson, named.formatJson);
  assert.equal(api.VERSION, named.VERSION);
});

test('the public API is enough to run a complete workflow', async () => {
  const graph = new named.TaskGraph();
  graph.addTasks([
    { id: 'fetch', handler: async () => ({ items: [1, 2, 3] }) },
    {
      id: 'sum',
      deps: ['fetch'],
      handler: async ({ results }) => results.fetch.items.reduce((a, b) => a + b, 0),
    },
  ]);
  const summary = await named.runSchedule(graph, {}, { concurrency: 2 });
  assert.equal(summary.ok, true);
  assert.equal(summary.results.sum, 6);
  const report = named.formatText(summary);
  assert.match(report, /TaskGrid run: OK/);
  assert.equal(named.exitCodeFor(summary), 0);
  const parsed = JSON.parse(named.formatJson(summary, { includeResults: true }));
  assert.equal(parsed.results.sum, 6);
});

test('no internal-only surprises: exports are all functions, objects or numbers', () => {
  for (const [name, value] of Object.entries(named)) {
    const type = typeof value;
    assert.ok(
      type === 'function' || type === 'object' || type === 'number' || type === 'string',
      `export ${name} should be function/object/number/string, got ${type}`,
    );
  }
});

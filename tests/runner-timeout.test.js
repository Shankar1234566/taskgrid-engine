import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGraph,
  runSchedule,
  TaskExecutionError,
  TaskState,
} from '../src/index.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a task that exceeds its timeout fails with TASK_TIMEOUT', async () => {
  const graph = new TaskGraph();
  graph.addTask('slow', {
    timeoutMs: 15,
    handler: async () => sleep(200),
  });
  const summary = await runSchedule(graph, {}, { continueOnError: true });
  assert.equal(summary.ok, false);
  assert.equal(summary.states.slow, TaskState.FAILED);
  assert.equal(summary.errors[0].code, 'TASK_TIMEOUT');
  assert.match(summary.errors[0].message, /exceeded its timeout of 15ms/);
  assert.equal(summary.attempts.slow, 1);
});

test('timeouts can be retried like any failure', async () => {
  const graph = new TaskGraph();
  let calls = 0;
  graph.addTask('slow-then-fast', {
    timeoutMs: 15,
    retries: { maxAttempts: 2, delayMs: 1 },
    handler: async ({ attempt }) => {
      calls += 1;
      if (attempt === 1) return sleep(200);
      return 'fast enough';
    },
  });
  const summary = await runSchedule(graph);
  assert.equal(summary.ok, true);
  assert.equal(summary.results['slow-then-fast'], 'fast enough');
  assert.equal(calls, 2);
  assert.equal(summary.attempts['slow-then-fast'], 2);
});

test('fast tasks are unaffected by a generous timeout', async () => {
  const graph = new TaskGraph();
  graph.addTask('quick', {
    timeoutMs: 5_000,
    handler: async () => 'instant',
  });
  const summary = await runSchedule(graph);
  assert.equal(summary.ok, true);
  assert.equal(summary.results.quick, 'instant');
});

test('defaultTimeoutMs applies when the task has no timeout', async () => {
  const graph = new TaskGraph();
  graph.addTask('lazy', {
    handler: async () => sleep(200),
  });
  const summary = await runSchedule(graph, {}, {
    defaultTimeoutMs: 15,
    continueOnError: true,
  });
  assert.equal(summary.ok, false);
  assert.equal(summary.errors[0].code, 'TASK_TIMEOUT');
});

test('a per-task timeout overrides defaultTimeoutMs', async () => {
  const graph = new TaskGraph();
  graph.addTask('medium', {
    timeoutMs: 250,
    handler: async () => sleep(30),
  });
  const summary = await runSchedule(graph, {}, { defaultTimeoutMs: 5 });
  assert.equal(summary.ok, true, 'the longer per-task timeout wins');
});

test('a synchronous throw inside a timed task is reported normally', async () => {
  const graph = new TaskGraph();
  graph.addTask('throws', {
    timeoutMs: 1000,
    handler: () => {
      throw new Error('sync boom');
    },
  });
  const summary = await runSchedule(graph, {}, { continueOnError: true });
  assert.equal(summary.errors[0].code, 'TASK_FAILED');
  assert.match(summary.errors[0].message, /sync boom/);
});

test('timeout failures propagate to dependents like any failure', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'slow', timeoutMs: 10, handler: async () => sleep(200) },
    { id: 'after', deps: ['slow'], handler: async () => 'never' },
  ]);
  const error = await runSchedule(graph, {}, { continueOnError: true }).catch((e) => e);
  assert.equal(error.states.after, TaskState.SKIPPED);
  assert.equal(error.states.slow, TaskState.FAILED);
});

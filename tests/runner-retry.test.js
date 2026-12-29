import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, runSchedule, TaskExecutionError, TaskState } from '../src/index.js';

test('a flaky task succeeds after retries', async () => {
  const graph = new TaskGraph();
  let calls = 0;
  graph.addTask('flaky', {
    retries: { maxAttempts: 3, delayMs: 1 },
    handler: async () => {
      calls += 1;
      if (calls < 3) throw new Error(`attempt ${calls} failed`);
      return 'recovered';
    },
  });
  const summary = await runSchedule(graph);
  assert.equal(summary.ok, true);
  assert.equal(summary.results.flaky, 'recovered');
  assert.equal(summary.attempts.flaky, 3);
  assert.equal(calls, 3);
});

test('retries are exhausted and the last error wins', async () => {
  const graph = new TaskGraph();
  let calls = 0;
  graph.addTask('doomed', {
    retries: { maxAttempts: 3, delayMs: 1 },
    handler: async () => {
      calls += 1;
      throw new Error(`failure ${calls}`);
    },
  });
  const error = await runSchedule(graph).catch((e) => e);
  assert.ok(error instanceof TaskExecutionError);
  assert.equal(calls, 3);
  assert.equal(error.summary.attempts.doomed, 3);
  assert.match(error.summary.errors[0].message, /failure 3/);
});

test('defaultRetries applies to tasks without their own policy', async () => {
  const graph = new TaskGraph();
  let calls = 0;
  graph.addTask('inherits', {
    handler: async () => {
      calls += 1;
      if (calls < 2) throw new Error('once more');
      return 'ok';
    },
  });
  const summary = await runSchedule(graph, {}, {
    defaultRetries: { maxAttempts: 2, delayMs: 1 },
  });
  assert.equal(summary.ok, true);
  assert.equal(summary.attempts.inherits, 2);
});

test('a per-task policy overrides defaultRetries', async () => {
  const graph = new TaskGraph();
  let calls = 0;
  graph.addTask('strict', {
    retries: { maxAttempts: 1 },
    handler: async () => {
      calls += 1;
      throw new Error('no retries allowed');
    },
  });
  const error = await runSchedule(graph, {}, {
    defaultRetries: { maxAttempts: 5, delayMs: 1 },
  }).catch((e) => e);
  assert.ok(error instanceof TaskExecutionError);
  assert.equal(calls, 1, 'per-task maxAttempts 1 must win');
});

test('retryIf can veto retries for selected errors', async () => {
  const graph = new TaskGraph();
  let calls = 0;
  graph.addTask('selective', {
    retries: {
      maxAttempts: 5,
      delayMs: 1,
      retryIf: (error) => /transient/.test(error.message),
    },
    handler: async ({ attempt }) => {
      calls += 1;
      if (attempt === 1) throw new Error('transient blip');
      return 'recovered';
    },
  });
  const summary = await runSchedule(graph);
  assert.equal(summary.ok, true, 'transient error was retried and succeeded');
  assert.equal(summary.attempts.selective, 2);
  assert.equal(calls, 2);

  const graph2 = new TaskGraph();
  let calls2 = 0;
  graph2.addTask('selective2', {
    retries: {
      maxAttempts: 5,
      delayMs: 1,
      retryIf: (error) => /transient/.test(error.message),
    },
    handler: async () => {
      calls2 += 1;
      throw new Error('permanent damage');
    },
  });
  await assert.rejects(() => runSchedule(graph2), TaskExecutionError);
  assert.equal(calls2, 1, 'permanent errors are not retried');
});

test('a throwing retryIf predicate stops retries instead of crashing', async () => {
  const graph = new TaskGraph();
  let calls = 0;
  graph.addTask('broken-predicate', {
    retries: {
      maxAttempts: 4,
      delayMs: 1,
      retryIf: () => {
        throw new Error('predicate exploded');
      },
    },
    handler: async () => {
      calls += 1;
      throw new Error('task failed');
    },
  });
  const error = await runSchedule(graph).catch((e) => e);
  assert.ok(error instanceof TaskExecutionError);
  assert.equal(calls, 1, 'no retry after the predicate threw');
});

test('the onTaskRetry hook reports attempt and delay', async () => {
  const graph = new TaskGraph();
  const retries = [];
  graph.addTask('observed', {
    retries: { maxAttempts: 2, delayMs: 7, strategy: 'exponential' },
    handler: async ({ attempt }) => {
      if (attempt === 1) throw new Error('again');
      return 'done';
    },
  });
  const summary = await runSchedule(graph, {}, {
    hooks: { onTaskRetry: (event) => retries.push(event) },
  });
  assert.equal(summary.ok, true);
  assert.equal(retries.length, 1);
  assert.equal(retries[0].taskId, 'observed');
  assert.equal(retries[0].attempt, 1);
  assert.equal(retries[0].delayMs, 7);
  assert.match(retries[0].error.message, /again/);
});

test('skipped-after-failure tasks are not retried', async () => {
  const graph = new TaskGraph();
  const attempts = [];
  graph.addTasks([
    {
      id: 'fails',
      retries: { maxAttempts: 2, delayMs: 1 },
      handler: async ({ attempt }) => {
        attempts.push(attempt);
        throw new Error('nope');
      },
    },
    { id: 'after', deps: ['fails'], handler: async () => 'never' },
  ]);
  const error = await runSchedule(graph).catch((e) => e);
  assert.deepEqual(attempts, [1, 2]);
  assert.equal(error.summary.states.after, TaskState.SKIPPED);
  assert.equal(error.summary.attempts.after, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGraph,
  runSchedule,
  TaskCancelledError,
  TaskState,
  CancellationToken,
} from '../src/index.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('cancelling before the run starts cancels every task', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', handler: async () => 'a' },
    { id: 'b', deps: ['a'], handler: async () => 'b' },
  ]);
  const token = new CancellationToken();
  token.cancel('operator stopped the run');
  await assert.rejects(
    () => runSchedule(graph, {}, { token }),
    (error) => {
      assert.ok(error instanceof TaskCancelledError);
      assert.equal(error.code, 'CANCELLED');
      assert.match(error.message, /operator stopped the run/);
      assert.ok(error.summary, 'partial summary attached');
      assert.equal(error.summary.stats.cancelled, 2);
      assert.equal(error.summary.states.a, TaskState.CANCELLED);
      assert.equal(error.summary.states.b, TaskState.CANCELLED);
      return true;
    },
  );
});

test('cancelling mid-run stops running and pending tasks', async () => {
  const graph = new TaskGraph();
  const token = new CancellationToken();
  graph.addTasks([
    {
      id: 'slow',
      handler: ({ signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(new Error('interrupted')),
            { once: true },
          );
        }),
    },
    { id: 'after', deps: ['slow'], handler: async () => 'never' },
    { id: 'sideline', handler: async () => sleep(50) },
  ]);
  setTimeout(() => token.cancel('user pressed ctrl-c'), 15);
  const error = await runSchedule(graph, {}, { token, concurrency: 1 }).catch((e) => e);
  assert.ok(error instanceof TaskCancelledError);
  assert.equal(error.summary.states.slow, TaskState.CANCELLED);
  assert.equal(error.summary.states.after, TaskState.CANCELLED);
  assert.equal(error.summary.states.sideline, TaskState.CANCELLED);
  assert.equal(error.summary.stats.cancelled, 3);
  assert.equal(error.summary.ok, false);
});

test('the cancellation reason is recorded per task', async () => {
  const graph = new TaskGraph();
  const token = new CancellationToken();
  graph.addTask('waiting', {
    handler: ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('stop')), { once: true });
      }),
  });
  setTimeout(() => token.cancel('deadline reached'), 10);
  const error = await runSchedule(graph, {}, { token }).catch((e) => e);
  assert.equal(error.summary.reasons.waiting, 'deadline reached');
  assert.equal(error.summary.reasons.after ?? null, null);
});

test('token.cancel is idempotent and reports the transition', () => {
  const token = new CancellationToken();
  assert.equal(token.aborted, false);
  assert.equal(token.cancel('first'), true);
  assert.equal(token.cancel('second'), false);
  assert.equal(token.reason, 'first');
});

test('an external AbortSignal cancels the run', async () => {
  const controller = new AbortController();
  const graph = new TaskGraph();
  graph.addTask('hangs', {
    handler: ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
  });
  setTimeout(() => controller.abort('external signal'), 10);
  const error = await runSchedule(graph, {}, { signal: controller.signal }).catch((e) => e);
  assert.ok(error instanceof TaskCancelledError);
  assert.equal(error.summary.states.hangs, TaskState.CANCELLED);
});

test('an already-aborted signal cancels before any handler runs', async () => {
  const controller = new AbortController();
  controller.abort('pre-aborted');
  const graph = new TaskGraph();
  let ran = false;
  graph.addTask('never', {
    handler: async () => {
      ran = true;
    },
  });
  const error = await runSchedule(graph, {}, { signal: controller.signal }).catch((e) => e);
  assert.ok(error instanceof TaskCancelledError);
  assert.equal(ran, false);
  assert.equal(error.summary.stats.cancelled, 1);
});

test('a handler that observes cancellation can finish and record its value', async () => {
  const graph = new TaskGraph();
  const token = new CancellationToken();
  graph.addTask('cooperative', {
    handler: async ({ signal }) => {
      await new Promise((resolve) => {
        if (signal.aborted) resolve();
        else signal.addEventListener('abort', resolve, { once: true });
      });
      return signal.aborted ? 'stopped early' : 'finished';
    },
  });
  setTimeout(() => token.cancel('shutting down'), 10);
  // Every task reached a terminal state, so the run resolves: cancellation is
  // cooperative and this handler chose to return a value.
  const summary = await runSchedule(graph, {}, { token });
  assert.equal(summary.states.cooperative, TaskState.SUCCEEDED);
  assert.equal(summary.results.cooperative, 'stopped early');
  assert.equal(summary.ok, true);
});

test('tasks that finished before cancellation keep their results', async () => {
  const graph = new TaskGraph();
  const token = new CancellationToken();
  graph.addTasks([
    { id: 'quick', handler: async () => 'value' },
    {
      id: 'slow',
      handler: ({ signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('stop')), { once: true });
        }),
    },
  ]);
  setTimeout(() => token.cancel('stop now'), 25);
  const error = await runSchedule(graph, {}, { token, concurrency: 1 }).catch((e) => e);
  assert.ok(error instanceof TaskCancelledError);
  assert.equal(error.summary.results.quick, 'value');
  assert.equal(error.summary.states.quick, TaskState.SUCCEEDED);
  assert.equal(error.summary.states.slow, TaskState.CANCELLED);
});

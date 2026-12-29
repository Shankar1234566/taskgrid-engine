import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGraph,
  runSchedule,
  TaskExecutionError,
  TaskState,
} from '../src/index.js';

/** Graph: `boom` fails, `down`/`down2` depend on it, `free` is independent. */
function buildFailingGraph(failFastHandler) {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'boom', handler: failFastHandler },
    { id: 'down', deps: ['boom'], handler: async () => 'never' },
    { id: 'down2', deps: ['down'], handler: async () => 'never' },
    { id: 'free', handler: async () => 'ran' },
  ]);
  return graph;
}

const thrower = async () => {
  throw new Error('kaboom');
};

test('the default run rejects with TaskExecutionError carrying a summary', async () => {
  const graph = buildFailingGraph(thrower);
  await assert.rejects(
    () => runSchedule(graph, {}, { concurrency: 1 }),
    (error) => {
      assert.ok(error instanceof TaskExecutionError);
      assert.equal(error.code, 'TASK_FAILED');
      assert.equal(error.taskId, 'boom');
      assert.match(error.message, /Task "boom" failed in handler: kaboom/);
      assert.ok(error.summary, 'partial summary attached');
      assert.equal(error.summary.ok, false);
      assert.equal(error.summary.states.boom, TaskState.FAILED);
      return true;
    },
  );
});

test('dependents of the failed task are skipped with an upstream reason', async () => {
  const graph = buildFailingGraph(thrower);
  const error = await runSchedule(graph, {}, { concurrency: 1, failFast: false }).catch((e) => e);
  assert.equal(error.summary.states.down, TaskState.SKIPPED);
  assert.equal(error.summary.states.down2, TaskState.SKIPPED);
  assert.match(error.summary.reasons.down, /upstream task "boom" failed/);
  assert.equal(error.summary.stats.skipped, 2);
});

test('failFast stops independent work from starting', async () => {
  const graph = buildFailingGraph(thrower);
  const error = await runSchedule(graph, {}, { concurrency: 1, failFast: true }).catch((e) => e);
  // With concurrency 1 the failing task runs first, so `free` never starts.
  assert.equal(error.summary.states.free, TaskState.SKIPPED);
  assert.match(error.summary.reasons.free, /run aborted after a failure/);
});

test('failFast false keeps independent branches running', async () => {
  const graph = buildFailingGraph(thrower);
  const error = await runSchedule(graph, {}, { concurrency: 1, failFast: false }).catch((e) => e);
  assert.equal(error.summary.states.free, TaskState.SUCCEEDED);
  assert.equal(error.summary.results.free, 'ran');
  // Downstream of the failure is still skipped.
  assert.equal(error.summary.states.down, TaskState.SKIPPED);
  // continueOnError is false, so the run still rejects at the end.
  assert.ok(error instanceof TaskExecutionError);
});

test('continueOnError true resolves with ok false instead of rejecting', async () => {
  const graph = buildFailingGraph(thrower);
  const summary = await runSchedule(graph, {}, {
    concurrency: 1,
    failFast: false,
    continueOnError: true,
  });
  assert.equal(summary.ok, false);
  assert.equal(summary.states.boom, TaskState.FAILED);
  assert.equal(summary.states.down, TaskState.SKIPPED);
  assert.equal(summary.states.free, TaskState.SUCCEEDED);
  assert.equal(summary.errors.length, 1);
  assert.equal(summary.errors[0].attempt, 1);
});

test('failFast true with continueOnError true stops scheduling but resolves', async () => {
  const graph = buildFailingGraph(thrower);
  const summary = await runSchedule(graph, {}, { concurrency: 1, continueOnError: true });
  assert.equal(summary.ok, false);
  assert.equal(summary.stats.failed, 1);
  assert.ok(summary.stats.skipped >= 2);
  assert.equal(summary.errors[0].taskId, 'boom');
});

test('the error context records the failing phase and attempt', async () => {
  const graph = new TaskGraph();
  graph.addTask('flaky', {
    retries: { maxAttempts: 2, delayMs: 1 },
    handler: async () => {
      throw new Error('always broken');
    },
  });
  const error = await runSchedule(graph).catch((e) => e);
  assert.ok(error instanceof TaskExecutionError);
  assert.equal(error.attempt, 2);
  assert.equal(error.phase, 'handler');
  assert.equal(error.summary.attempts.flaky, 2);
  assert.equal(error.summary.errors[0].attempt, 2);
});

test('multiple independent failures are all recorded with continueOnError', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'e1', handler: async () => { throw new Error('first'); } },
    { id: 'e2', handler: async () => { throw new Error('second'); } },
    { id: 'ok', handler: async () => 'fine' },
  ]);
  const summary = await runSchedule(graph, {}, { continueOnError: true, failFast: false });
  assert.equal(summary.errors.length, 2);
  assert.deepEqual(summary.errors.map((e) => e.taskId).sort(), ['e1', 'e2']);
  assert.equal(summary.states.ok, TaskState.SUCCEEDED);
  assert.equal(summary.stats.failed, 2);
});

test('a non-Error throw is normalised', async () => {
  const graph = new TaskGraph();
  graph.addTask('stringy', {
    handler: async () => {
      throw 'plain string failure'; // eslint-disable-line no-throw-literal
    },
  });
  const summary = await runSchedule(graph, {}, { continueOnError: true });
  assert.equal(summary.ok, false);
  assert.match(summary.errors[0].message, /plain string failure/);
});

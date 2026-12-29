import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGraph,
  runSchedule,
  ValidationError,
  CancellationToken,
} from '../src/index.js';

test('a non-graph first argument is rejected', async () => {
  await assert.rejects(() => runSchedule(null), ValidationError);
  await assert.rejects(() => runSchedule({}), ValidationError);
  await assert.rejects(() => runSchedule('graph'), ValidationError);
  await assert.rejects(() => runSchedule(new Map()), ValidationError);
});

test('handlers must be a plain object map', async () => {
  const graph = new TaskGraph();
  graph.addTask('t', { handler: async () => 1 });
  await assert.rejects(() => runSchedule(graph, null), ValidationError);
  await assert.rejects(() => runSchedule(graph, ['not', 'a', 'map']), ValidationError);
  await assert.rejects(() => runSchedule(graph, 'nope'), ValidationError);
});

test('each handler must be a function', async () => {
  const graph = new TaskGraph();
  graph.addTask('t', { handler: async () => 1 });
  await assert.rejects(
    () => runSchedule(graph, { t: 'not-a-function' }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /Handler for "t" must be a function/);
      return true;
    },
  );
});

test('unknown options are rejected with the supported list', async () => {
  const graph = new TaskGraph();
  await assert.rejects(
    () => runSchedule(graph, {}, { concurency: 2 }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /Unknown option "concurency"/);
      assert.match(error.message, /concurrency/);
      return true;
    },
  );
});

test('concurrency must be an integer within bounds', async () => {
  const graph = new TaskGraph();
  for (const value of [0, -1, 1.5, '4', 1000]) {
    await assert.rejects(
      () => runSchedule(graph, {}, { concurrency: value }),
      ValidationError,
      `concurrency ${String(value)} must be rejected`,
    );
  }
});

test('boolean and timeout options are validated', async () => {
  const graph = new TaskGraph();
  await assert.rejects(() => runSchedule(graph, {}, { continueOnError: 'yes' }), ValidationError);
  await assert.rejects(() => runSchedule(graph, {}, { failFast: 1 }), ValidationError);
  await assert.rejects(() => runSchedule(graph, {}, { defaultTimeoutMs: -5 }), ValidationError);
  await assert.rejects(() => runSchedule(graph, {}, { defaultTimeoutMs: 1.5 }), ValidationError);
  await assert.rejects(() => runSchedule(graph, {}, { hooks: 'all' }), ValidationError);
  await assert.rejects(() => runSchedule(graph, {}, { logger: 42 }), ValidationError);
  await assert.rejects(
    () => runSchedule(graph, {}, { token: { notAToken: true } }),
    ValidationError,
  );
  await assert.rejects(() => runSchedule(graph, {}, { signal: 'abort-ish' }), ValidationError);
});

test('an invalid defaultRetries policy is rejected up front', async () => {
  const graph = new TaskGraph();
  await assert.rejects(
    () => runSchedule(graph, {}, { defaultRetries: { maxAttempts: 0 } }),
    ValidationError,
  );
  await assert.rejects(
    () => runSchedule(graph, {}, { defaultRetries: { strategy: 'sideways' } }),
    ValidationError,
  );
});

test('a bad clock option is rejected', async () => {
  const graph = new TaskGraph();
  await assert.rejects(() => runSchedule(graph, {}, { clock: {} }), ValidationError);
  await assert.rejects(() => runSchedule(graph, {}, { clock: 'now' }), ValidationError);
});

test('validation happens before any handler runs', async () => {
  const graph = new TaskGraph();
  let ran = false;
  graph.addTask('guard', {
    handler: async () => {
      ran = true;
    },
  });
  await assert.rejects(() => runSchedule(graph, {}, { concurrency: 0 }), ValidationError);
  assert.equal(ran, false, 'no handler may run when validation fails');
});

test('graph structural errors surface before execution too', async () => {
  const broken = new TaskGraph();
  broken.addTask('needs-ghost', ['ghost']);
  let ran = false;
  await assert.rejects(
    () => runSchedule(broken, { 'needs-ghost': async () => { ran = true; } }),
    (error) => {
      assert.equal(error.code, 'MISSING_DEPENDENCY');
      return true;
    },
  );
  assert.equal(ran, false);
});

test('a cancellation token of the wrong type is rejected', async () => {
  const graph = new TaskGraph();
  assert.ok(new CancellationToken() instanceof CancellationToken);
  await assert.rejects(
    () => runSchedule(graph, {}, { token: Promise.resolve() }),
    ValidationError,
  );
});

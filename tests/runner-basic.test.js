import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, runSchedule, TaskState } from '../src/index.js';

test('runs a linear chain and returns results', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'fetch', handler: async () => ({ rows: 3 }) },
    { id: 'transform', deps: ['fetch'], handler: async ({ results }) => results.fetch.rows * 2 },
    { id: 'save', deps: ['transform'], handler: async ({ results }) => `saved ${results.transform}` },
  ]);
  const summary = await runSchedule(graph);
  assert.equal(summary.ok, true);
  assert.equal(summary.results.save, 'saved 6');
  assert.deepEqual(summary.order, ['fetch', 'transform', 'save']);
  assert.deepEqual(summary.completed, ['fetch', 'transform', 'save']);
  assert.equal(summary.stats.total, 3);
  assert.equal(summary.stats.succeeded, 3);
  assert.equal(summary.stats.failed, 0);
  assert.deepEqual(summary.errors, []);
  assert.equal(summary.states.save, TaskState.SUCCEEDED);
});

test('handlers receive the documented context', async () => {
  const graph = new TaskGraph();
  let seen = null;
  graph.addTask('probe', {
    deps: [],
    meta: { region: 'eu' },
    handler: async (context) => {
      seen = context;
      return 'done';
    },
  });
  graph.addTask('down', { deps: ['probe'], handler: async () => 1 });
  await runSchedule(graph);

  assert.equal(seen.taskId, 'probe');
  assert.deepEqual(seen.dependencies, []);
  assert.equal(seen.attempt, 1);
  assert.ok(seen.signal instanceof AbortSignal, 'signal is an AbortSignal');
  assert.equal(seen.signal.aborted, false);
  assert.equal(seen.meta.region, 'eu');
  assert.ok(seen.logger, 'logger present');
  assert.ok(seen.graph === graph || typeof seen.graph.executionOrder === 'function');
  assert.equal(typeof seen.results, 'object');
});

test('results are visible live to dependent handlers', async () => {
  const graph = new TaskGraph();
  const seen = [];
  graph.addTasks([
    { id: 'a', handler: async () => 'A' },
    { id: 'b', handler: async () => 'B' },
    {
      id: 'join',
      deps: ['a', 'b'],
      handler: async ({ results }) => {
        seen.push({ ...results });
        return `${results.a}+${results.b}`;
      },
    },
  ]);
  const summary = await runSchedule(graph);
  assert.equal(summary.results.join, 'A+B');
  assert.deepEqual(seen[0], { a: 'A', b: 'B' });
});

test('synchronous handlers work like async ones', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'sync-a', handler: () => 10 },
    { id: 'sync-b', deps: ['sync-a'], handler: ({ results }) => results['sync-a'] + 5 },
  ]);
  const summary = await runSchedule(graph);
  assert.equal(summary.results['sync-b'], 15);
  assert.equal(summary.ok, true);
});

test('graph-registered handlers are used when the map omits them', async () => {
  const graph = new TaskGraph();
  graph.addTask('builtin', { handler: async () => 'from-graph' });
  graph.addTask('mapped', { handler: async () => 'from-map' });
  const summary = await runSchedule(graph, { mapped: async () => 'override' });
  assert.equal(summary.results.builtin, 'from-graph');
  assert.equal(summary.results.mapped, 'override');
});

test('an empty graph produces a clean empty summary', async () => {
  const summary = await runSchedule(new TaskGraph());
  assert.equal(summary.ok, true);
  assert.equal(summary.stats.total, 0);
  assert.deepEqual(summary.order, []);
  assert.deepEqual(summary.completed, []);
  assert.deepEqual(summary.results, {});
});

test('the summary exposes attempts, durations, reasons and hookFailures', async () => {
  const graph = new TaskGraph();
  graph.addTask('solo', { handler: async () => 'ok' });
  const summary = await runSchedule(graph);
  assert.equal(summary.attempts.solo, 1);
  assert.equal(typeof summary.durations.solo, 'number');
  assert.deepEqual(summary.reasons, {});
  assert.deepEqual(summary.hookFailures, []);
  assert.equal(typeof summary.stats.durationMs, 'number');
  assert.ok(summary.stats.finishedAt >= summary.stats.startedAt);
});

test('a task with a throwing handler records its error message', async () => {
  const graph = new TaskGraph();
  graph.addTask('bad', {
    handler: async () => {
      throw new RangeError('index out of bounds');
    },
  });
  const summary = await runSchedule(graph, {}, { continueOnError: true, failFast: false });
  assert.equal(summary.ok, false);
  assert.equal(summary.errors.length, 1);
  assert.equal(summary.errors[0].taskId, 'bad');
  assert.match(summary.errors[0].message, /index out of bounds/);
  assert.equal(summary.states.bad, TaskState.FAILED);
});

test('handler return values survive even when they are undefined', async () => {
  const graph = new TaskGraph();
  graph.addTask('void', { handler: async () => undefined });
  const summary = await runSchedule(graph);
  assert.equal(summary.ok, true);
  assert.equal('void' in summary.results, true);
  assert.equal(summary.results.void, undefined);
});

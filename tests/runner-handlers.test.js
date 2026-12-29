import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGraph,
  runSchedule,
  ValidationError,
  TaskState,
} from '../src/index.js';

test('requireHandlers rejects a graph with unhandled tasks before running', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'covered', handler: async () => 'ok' },
    { id: 'uncovered' },
  ]);
  let ran = false;
  await assert.rejects(
    () => runSchedule(graph, { covered: async () => { ran = true; } }, { requireHandlers: true }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /Missing handlers for: uncovered/);
      return true;
    },
  );
  assert.equal(ran, false);
});

test('requireHandlers passes when every task is covered by the map', async () => {
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'a' }, { id: 'b', deps: ['a'] }]);
  const summary = await runSchedule(
    graph,
    { a: async () => 'A', b: async ({ results }) => `${results.a}!` },
    { requireHandlers: true },
  );
  assert.equal(summary.ok, true);
  assert.equal(summary.results.b, 'A!');
});

test('requireHandlers counts graph-level handlers as coverage', async () => {
  const graph = new TaskGraph();
  graph.addTask('built-in', { handler: async () => 1 });
  const summary = await runSchedule(graph, {}, { requireHandlers: true });
  assert.equal(summary.ok, true);
});

test('the map overrides a graph-level handler for the same id', async () => {
  const graph = new TaskGraph();
  graph.addTask('x', { handler: async () => 'graph' });
  const summary = await runSchedule(graph, { x: async () => 'map' });
  assert.equal(summary.results.x, 'map');
});

test('handlers for ids that are not in the graph are ignored', async () => {
  const graph = new TaskGraph();
  graph.addTask('real', { handler: async () => 'yes' });
  const summary = await runSchedule(graph, {
    real: async () => 'yes',
    phantom: async () => 'never',
  });
  assert.equal(summary.ok, true);
  assert.equal('phantom' in summary.results, false);
});

test('the handler context carries the task id, meta and dependencies', async () => {
  const graph = new TaskGraph();
  graph.addTask('base', { meta: { layer: 0 }, handler: async () => 'base' });
  let captured = null;
  graph.addTask('child', {
    deps: ['base'],
    meta: { layer: 1 },
    handler: async (context) => {
      captured = context;
      return 'child';
    },
  });
  const summary = await runSchedule(graph);
  assert.equal(captured.taskId, 'child');
  assert.deepEqual(captured.dependencies, ['base']);
  assert.equal(captured.meta.layer, 1);
  assert.equal(captured.attempt, 1);
  assert.equal(captured.results.base, 'base');
  assert.ok(captured.logger);
  assert.equal(typeof captured.graph.executionOrder, 'function');
  assert.equal(summary.ok, true);
});

test('results grow as tasks complete', async () => {
  const graph = new TaskGraph();
  const snapshots = [];
  graph.addTasks([
    { id: 'one', handler: async () => 1 },
    { id: 'two', handler: async () => 2 },
    {
      id: 'observe',
      deps: ['one', 'two'],
      handler: async ({ results }) => {
        snapshots.push(Object.keys(results).sort());
        return true;
      },
    },
  ]);
  await runSchedule(graph);
  assert.deepEqual(snapshots[0], ['one', 'two']);
});

test('running does not mutate the graph or the handler map', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', handler: async () => 'A' },
    { id: 'b', deps: ['a'], handler: async () => 'B' },
    { id: 'c', handler: async () => 'C' },
  ]);
  const handlers = { a: async () => 'A2' };
  const graphBefore = JSON.stringify(graph.toJSON());
  const handlersBefore = JSON.stringify(Object.keys(handlers));
  await runSchedule(graph, handlers);
  assert.equal(JSON.stringify(graph.toJSON()), graphBefore);
  assert.equal(JSON.stringify(Object.keys(handlers)), handlersBefore);
  assert.equal(graph.size, 3);
});

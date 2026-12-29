import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, runSchedule, ValidationError, CycleError } from '../src/index.js';

// Regression suite: behaviours the original repository relied on, plus defects
// found while building the engine. Keep these green.

test('regression: addTask(id, deps) still works like the original API', () => {
  const graph = new TaskGraph();
  graph.addTask('a');
  graph.addTask('b', ['a']);
  assert.deepEqual(graph.executionOrder(), ['a', 'b']);
});

test('regression: executionOrder throws on a cycle with a readable message', () => {
  const graph = new TaskGraph();
  graph.addTask('a', ['b']);
  graph.addTask('b', ['a']);
  assert.throws(
    () => graph.executionOrder(),
    (error) => {
      assert.ok(error instanceof CycleError);
      assert.match(error.message, /Circular dependency detected/);
      return true;
    },
  );
});

test('regression: executionOrder throws on a missing dependency', () => {
  const graph = new TaskGraph();
  graph.addTask('a', ['missing']);
  assert.throws(
    () => graph.executionOrder(),
    (error) => {
      assert.match(error.message, /Missing dependency: missing|does not exist/);
      return true;
    },
  );
});

test('regression: an empty task id is rejected', () => {
  const graph = new TaskGraph();
  assert.throws(() => graph.addTask(''), ValidationError);
});

test('regression: runSchedule executes handlers in dependency order', async () => {
  const graph = new TaskGraph();
  const calls = [];
  graph.addTask('first', { handler: async () => calls.push('first') });
  graph.addTask('second', { deps: ['first'], handler: async () => calls.push('second') });
  graph.addTask('third', { deps: ['second'], handler: async () => calls.push('third') });
  const summary = await runSchedule(graph);
  assert.deepEqual(calls, ['first', 'second', 'third']);
  assert.equal(summary.ok, true);
});

test('regression: results are keyed by task id', async () => {
  const graph = new TaskGraph();
  graph.addTask('value', { handler: async () => 42 });
  graph.addTask('double', {
    deps: ['value'],
    handler: async ({ results }) => results.value * 2,
  });
  const summary = await runSchedule(graph);
  assert.equal(summary.results.value, 42);
  assert.equal(summary.results.double, 84);
});

test('regression: a failure in the middle of the chain skips the rest', async () => {
  const graph = new TaskGraph();
  graph.addTask('ok', { handler: async () => 'ok' });
  graph.addTask('breaks', { deps: ['ok'], handler: async () => { throw new Error('mid'); } });
  graph.addTask('after', { deps: ['breaks'], handler: async () => 'never' });
  const error = await runSchedule(graph).catch((e) => e);
  assert.match(error.message, /breaks/);
  assert.equal(error.summary.states.ok, 'succeeded');
  assert.equal(error.summary.states.breaks, 'failed');
  assert.equal(error.summary.states.after, 'skipped');
});

test('regression: two independent tasks both run even with default options', async () => {
  const graph = new TaskGraph();
  graph.addTask('a', { handler: async () => 'a' });
  graph.addTask('b', { handler: async () => 'b' });
  const summary = await runSchedule(graph, {}, { concurrency: 2 });
  assert.deepEqual(summary.completed.sort(), ['a', 'b']);
  assert.equal(summary.ok, true);
});

test('regression: handlers that reject with non-Errors still fail cleanly', async () => {
  const graph = new TaskGraph();
  graph.addTask('weird', {
    handler: async () => {
      throw { message: 'object throw' }; // eslint-disable-line no-throw-literal
    },
  });
  const summary = await runSchedule(graph, {}, { continueOnError: true });
  assert.equal(summary.ok, false);
  assert.match(summary.errors[0].message, /object throw/);
  assert.equal(summary.states.weird, 'failed');
});

test('regression: deep dependency chains execute without stack overflow', async () => {
  const graph = new TaskGraph();
  const depth = 400;
  graph.addTask('n0', { handler: async () => 0 });
  for (let index = 1; index < depth; index += 1) {
    graph.addTask(`n${index}`, {
      deps: [`n${index - 1}`],
      handler: async ({ results, dependencies }) => results[dependencies[0]] + 1,
    });
  }
  const summary = await runSchedule(graph, {}, { concurrency: 8 });
  assert.equal(summary.ok, true);
  assert.equal(summary.results[`n${depth - 1}`], depth - 1);
});

test('regression: the same task id cannot be added twice', () => {
  const graph = new TaskGraph();
  graph.addTask('dup');
  assert.throws(() => graph.addTask('dup'), /already exists/);
});

test('regression: concurrent runs of the same graph shape stay isolated', async () => {
  const build = () => {
    const graph = new TaskGraph();
    graph.addTask('a', { handler: async () => 'shared' });
    graph.addTask('b', { deps: ['a'], handler: async ({ results }) => results.a });
    return graph;
  };
  const [first, second] = await Promise.all([runSchedule(build()), runSchedule(build())]);
  assert.equal(first.results.b, 'shared');
  assert.equal(second.results.b, 'shared');
  assert.notEqual(first.results, second.results, 'no shared result objects');
});

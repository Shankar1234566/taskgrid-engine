import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, runSchedule, createMemoryLogger } from '../src/index.js';

test('the full lifecycle fires in a predictable order', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', handler: async () => 'a' },
    { id: 'b', deps: ['a'], handler: async () => 'b' },
  ]);
  const events = [];
  const hooks = {
    onRunStart: () => events.push('run:start'),
    onTaskStart: (e) => events.push(`task:start:${e.taskId}:${e.attempt}`),
    onTaskEnd: (e) => events.push(`task:end:${e.taskId}:${e.state}`),
    onTaskSkip: (e) => events.push(`task:skip:${e.taskId}`),
    onTaskRetry: (e) => events.push(`task:retry:${e.taskId}`),
    onTaskCancel: (e) => events.push(`task:cancel:${e.taskId}`),
    onRunEnd: () => events.push('run:end'),
  };
  const summary = await runSchedule(graph, {}, { hooks });
  assert.deepEqual(events, [
    'run:start',
    'task:start:a:1',
    'task:end:a:succeeded',
    'task:start:b:1',
    'task:end:b:succeeded',
    'run:end',
  ]);
  assert.equal(summary.ok, true);
});

test('onRunStart receives the graph, order and normalised options', async () => {
  const graph = new TaskGraph();
  graph.addTask('only', { handler: async () => 1 });
  let payload = null;
  await runSchedule(graph, {}, {
    concurrency: 2,
    hooks: { onRunStart: (event) => { payload = event; } },
  });
  assert.ok(payload.graph === graph);
  assert.deepEqual(payload.order, ['only']);
  assert.equal(payload.options.concurrency, 2);
});

test('onRunEnd always sees the final summary, even on failure', async () => {
  const graph = new TaskGraph();
  graph.addTask('fails', { handler: async () => { throw new Error('x'); } });
  let ended = null;
  await runSchedule(graph, {}, {
    hooks: { onRunEnd: (summary) => { ended = summary; } },
  }).catch(() => {});
  assert.ok(ended, 'onRunEnd fired despite the rejection');
  assert.equal(ended.ok, false);
  assert.equal(ended.states.fails, 'failed');
});

test('a throwing hook is isolated and reported, not fatal', async () => {
  const graph = new TaskGraph();
  const { logger, records } = createMemoryLogger();
  const seen = [];
  graph.addTask('a', { handler: async () => 'a' });
  const summary = await runSchedule(graph, {}, {
    logger,
    hooks: {
      onTaskEnd: () => {
        throw new Error('observer exploded');
      },
      onRunEnd: (event) => seen.push(event.ok),
    },
  });
  assert.equal(summary.ok, true, 'the run completes despite the broken hook');
  assert.equal(summary.hookFailures.length, 1);
  assert.match(summary.hookFailures[0].message, /observer exploded/);
  assert.equal(summary.hookFailures[0].name, 'HookError');
  assert.ok(records.some((record) => record.msg === 'hook onTaskEnd failed'));
  assert.deepEqual(seen, [true]);
});

test('multiple hooks for different tasks all fire', async () => {
  const graph = new TaskGraph();
  const starts = [];
  graph.addTasks([
    { id: 'x', handler: async () => 1 },
    { id: 'y', handler: async () => 2 },
    { id: 'z', handler: async () => 3 },
  ]);
  await runSchedule(graph, {}, {
    concurrency: 3,
    hooks: { onTaskStart: (e) => starts.push(e.taskId) },
  });
  assert.deepEqual(starts.sort(), ['x', 'y', 'z']);
});

test('retry hooks fire between attempts', async () => {
  const graph = new TaskGraph();
  const flow = [];
  graph.addTask('r', {
    retries: { maxAttempts: 2, delayMs: 1 },
    handler: async ({ attempt }) => {
      flow.push(`attempt${attempt}`);
      if (attempt === 1) throw new Error('again');
      return 'ok';
    },
  });
  await runSchedule(graph, {}, {
    hooks: {
      onTaskStart: (e) => flow.push(`start${e.attempt}`),
      onTaskRetry: (e) => flow.push(`retry${e.attempt}`),
      onTaskEnd: (e) => flow.push(`end:${e.state}`),
    },
  });
  assert.deepEqual(flow, ['start1', 'attempt1', 'retry1', 'start2', 'attempt2', 'end:succeeded']);
});

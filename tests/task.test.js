import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskState,
  TaskRunState,
  TERMINAL_STATES,
  createTask,
  resolveRetries,
  resolveTimeout,
  ValidationError,
  SelfDependencyError,
} from '../src/index.js';

test('createTask builds a frozen descriptor with defaults', () => {
  const task = createTask({ id: 'job' });
  assert.equal(task.id, 'job');
  assert.deepEqual([...task.dependencies], []);
  assert.equal(task.handler, null);
  assert.deepEqual({ ...task.meta }, {});
  assert.equal(task.timeoutMs, null);
  assert.equal(task.retries, null);
  assert.equal(task.priority, 0);
  assert.equal(typeof task.createdAt, 'number');
  assert.equal(Object.isFrozen(task), true);
  assert.equal(Object.isFrozen(task.dependencies), true);
  assert.equal(Object.isFrozen(task.meta), true);
});

test('createTask uses an injected clock for createdAt', () => {
  const task = createTask({ id: 'x' }, { now: () => 1234567890 });
  assert.equal(task.createdAt, 1234567890);
});

test('createTask accepts both deps and dependencies keys', () => {
  assert.deepEqual([...createTask({ id: 'a', deps: ['x'] }).dependencies], ['x']);
  assert.deepEqual([...createTask({ id: 'a', dependencies: ['y'] }).dependencies], ['y']);
});

test('createTask validates ids', () => {
  assert.throws(() => createTask({}), ValidationError);
  assert.throws(() => createTask({ id: '' }), ValidationError);
  assert.throws(() => createTask({ id: 7 }), ValidationError);
  assert.throws(() => createTask({ id: 'x'.repeat(201) }), ValidationError);
  assert.throws(() => createTask({ id: `bad${String.fromCharCode(1)}id` }), ValidationError);
  assert.throws(() => createTask({ id: `bad${String.fromCharCode(127)}id` }), ValidationError);
});

test('createTask validates dependencies', () => {
  assert.throws(() => createTask({ id: 'a', deps: 'b' }), ValidationError);
  assert.throws(() => createTask({ id: 'a', deps: [1, 2] }), ValidationError);
  assert.throws(() => createTask({ id: 'a', deps: ['a'] }), SelfDependencyError);
  assert.throws(() => createTask({ id: 'a', deps: ['x', 'x'] }), ValidationError);
});

test('createTask validates handler, timeout, retries, priority and meta', () => {
  assert.throws(() => createTask({ id: 'a', handler: 'go' }), ValidationError);
  assert.throws(() => createTask({ id: 'a', timeoutMs: 0 }), ValidationError);
  assert.throws(() => createTask({ id: 'a', timeoutMs: -5 }), ValidationError);
  assert.throws(() => createTask({ id: 'a', timeoutMs: 1.5 }), ValidationError);
  assert.throws(() => createTask({ id: 'a', retries: 'often' }), ValidationError);
  assert.throws(() => createTask({ id: 'a', retries: { maxAttempts: 0 } }), ValidationError);
  assert.throws(() => createTask({ id: 'a', priority: 'high' }), ValidationError);
  assert.throws(() => createTask({ id: 'a', meta: [] }), ValidationError);
  assert.throws(() => createTask('not-an-object'), ValidationError);
});

test('createTask normalises retries into a full policy', () => {
  const task = createTask({ id: 'a', retries: { maxAttempts: 4 } });
  assert.equal(task.retries.maxAttempts, 4);
  assert.equal(task.retries.delayMs, 0);
  assert.equal(task.retries.strategy, 'fixed');
  assert.equal(Object.isFrozen(task.retries), true);
});

test('TaskState and TERMINAL_STATES are consistent', () => {
  assert.deepEqual(Object.values(TaskState).sort(), [
    'cancelled',
    'failed',
    'pending',
    'ready',
    'retrying',
    'running',
    'skipped',
    'succeeded',
  ]);
  for (const state of TERMINAL_STATES) {
    assert.ok(Object.values(TaskState).includes(state));
  }
  assert.equal(TERMINAL_STATES.includes(TaskState.RUNNING), false);
});

test('TaskRunState records transitions with timestamps', () => {
  const state = new TaskRunState('t1');
  assert.equal(state.state, TaskState.PENDING);
  assert.equal(state.attempts, 0);
  state.transition(TaskState.READY, {}, 1000);
  state.transition(TaskState.RUNNING, { attempt: 1 }, 1010);
  state.transition(TaskState.SUCCEEDED, {}, 1050);
  assert.equal(state.state, TaskState.SUCCEEDED);
  assert.deepEqual(state.history.map((entry) => entry.to), [
    'ready',
    'running',
    'succeeded',
  ]);
  assert.equal(state.history[1].from, 'ready');
  assert.equal(state.history[1].at, 1010);
});

test('TaskRunState rejects unknown states', () => {
  const state = new TaskRunState('t');
  assert.throws(() => state.transition('exploded'), ValidationError);
});

test('TaskRunState serialises to a safe JSON shape', () => {
  const state = new TaskRunState('t');
  state.transition(TaskState.RUNNING, {}, 1);
  state.error = Object.assign(new Error('bad'), { code: 'X' });
  state.transition(TaskState.FAILED, {}, 2);
  const json = state.toJSON();
  assert.equal(json.taskId, 't');
  assert.equal(json.state, 'failed');
  assert.deepEqual(json.error, { message: 'bad', code: 'X' });
  assert.equal(JSON.stringify(json).length > 0, true);
});

test('resolveRetries prefers the task policy over the default', () => {
  const fallback = { maxAttempts: 2 };
  assert.equal(resolveRetries(createTask({ id: 'a' }), fallback), fallback);
  const own = resolveRetries(createTask({ id: 'a', retries: { maxAttempts: 9 } }), fallback);
  assert.equal(own.maxAttempts, 9);
  assert.equal(resolveRetries(createTask({ id: 'a' }), null), null);
});

test('resolveTimeout prefers the task timeout over the default', () => {
  assert.equal(resolveTimeout(createTask({ id: 'a', timeoutMs: 500 }), 100), 500);
  assert.equal(resolveTimeout(createTask({ id: 'a' }), 100), 100);
  assert.equal(resolveTimeout(createTask({ id: 'a' }), undefined), null);
  assert.equal(resolveTimeout(createTask({ id: 'a', timeoutMs: 500 }), undefined), 500);
});

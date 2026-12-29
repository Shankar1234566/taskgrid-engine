import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGridError,
  ValidationError,
  DuplicateTaskError,
  MissingDependencyError,
  SelfDependencyError,
  CycleError,
  DependentsExistError,
  TaskExecutionError,
  TaskTimeoutError,
  TaskCancelledError,
  HookError,
} from '../src/index.js';

test('every error derives from TaskGridError and Error', () => {
  // Each class is constructed with arguments matching its real signature.
  const cases = [
    [ValidationError, ['msg']],
    [DuplicateTaskError, ['job']],
    [MissingDependencyError, ['job', 'ghost']],
    [SelfDependencyError, ['loop']],
    [CycleError, [['a', 'a']]],
    [DependentsExistError, ['job', []]],
    [TaskExecutionError, ['job', new Error('c')]],
    [TaskTimeoutError, ['slow', 100]],
    [TaskCancelledError, []],
    [HookError, ['onRunEnd', new Error('c')]],
  ];
  for (const [ErrorClass, args] of cases) {
    const error = new ErrorClass(...args);
    assert.ok(error instanceof Error, `${ErrorClass.name} extends Error`);
    assert.ok(error instanceof TaskGridError, `${ErrorClass.name} extends TaskGridError`);
    assert.equal(error.name, ErrorClass.name);
    assert.equal(typeof error.code, 'string');
    assert.equal(typeof error.toJSON, 'function');
  }
});

test('TaskGridError carries code, taskId and context', () => {
  const cause = new Error('root');
  const error = new TaskGridError('wrapped', {
    code: 'CUSTOM',
    taskId: 't1',
    cause,
    context: { phase: 'setup' },
  });
  assert.equal(error.code, 'CUSTOM');
  assert.equal(error.taskId, 't1');
  assert.equal(error.cause, cause);
  assert.deepEqual(error.context, { phase: 'setup' });
  assert.deepEqual(error.toJSON(), {
    name: 'TaskGridError',
    code: 'CUSTOM',
    message: 'wrapped',
    taskId: 't1',
    context: { phase: 'setup' },
  });
});

test('defaults apply when no options are given', () => {
  const error = new TaskGridError('plain');
  assert.equal(error.code, 'TASKGRID_ERROR');
  assert.equal(error.taskId, null);
  assert.deepEqual(error.context, {});
  assert.equal(error.cause, undefined);
});

test('ValidationError records the offending path', () => {
  const error = new ValidationError('bad value', { path: 'options.concurrency' });
  assert.equal(error.code, 'VALIDATION_ERROR');
  assert.equal(error.path, 'options.concurrency');
  assert.equal(error.taskId, null);
});

test('DuplicateTaskError lists existing dependencies', () => {
  const error = new DuplicateTaskError('job', ['a', 'b']);
  assert.match(error.message, /Task "job" already exists/);
  assert.match(error.message, /a, b/);
  assert.deepEqual(error.existingDependencies, ['a', 'b']);
  assert.equal(error.code, 'DUPLICATE_TASK');
  const empty = new DuplicateTaskError('job');
  assert.match(empty.message, /none/);
});

test('MissingDependencyError names the dependency and known tasks', () => {
  const error = new MissingDependencyError('job', 'ghost', ['a', 'b']);
  assert.equal(error.dependency, 'ghost');
  assert.deepEqual(error.available, ['a', 'b']);
  assert.match(error.message, /depends on "ghost", which does not exist/);
  assert.match(error.message, /Known tasks: a, b/);
  assert.equal(error.code, 'MISSING_DEPENDENCY');
  const bare = new MissingDependencyError('job', 'ghost');
  assert.doesNotMatch(bare.message, /Known tasks/);
});

test('SelfDependencyError explains the problem', () => {
  const error = new SelfDependencyError('loop');
  assert.equal(error.dependency, 'loop');
  assert.match(error.message, /cannot depend on itself/);
  assert.equal(error.code, 'SELF_DEPENDENCY');
});

test('CycleError exposes the cycle path', () => {
  const error = new CycleError(['a', 'b', 'a']);
  assert.match(error.message, /a -> b -> a/);
  assert.deepEqual(error.cycle, ['a', 'b', 'a']);
  assert.equal(error.code, 'CYCLE');
});

test('DependentsExistError lists blocking dependents', () => {
  const error = new DependentsExistError('base', ['mid', 'top']);
  assert.match(error.message, /still required by mid, top/);
  assert.deepEqual(error.dependents, ['mid', 'top']);
  assert.equal(error.code, 'DEPENDENTS_EXIST');
});

test('TaskExecutionError wraps the cause with execution context', () => {
  const cause = new Error('handler blew up');
  const summary = { ok: false };
  const error = new TaskExecutionError('job', cause, {
    phase: 'timeout',
    attempt: 3,
    dependencies: ['prep'],
    summary,
  });
  assert.match(error.message, /Task "job" failed in timeout: handler blew up/);
  assert.equal(error.cause, cause);
  assert.equal(error.phase, 'timeout');
  assert.equal(error.attempt, 3);
  assert.deepEqual(error.dependencies, ['prep']);
  assert.equal(error.summary, summary);
  assert.equal(error.code, 'TASK_FAILED');
  assert.equal(error.taskId, 'job');
});

test('TaskExecutionError defaults phase and attempt', () => {
  const error = new TaskExecutionError('job', 'string cause');
  assert.equal(error.phase, 'handler');
  assert.equal(error.attempt, 1);
  assert.match(error.message, /string cause/);
  assert.equal(error.summary, null);
});

test('TaskTimeoutError records the budget', () => {
  const error = new TaskTimeoutError('slow', 250, 2);
  assert.match(error.message, /exceeded its timeout of 250ms/);
  assert.equal(error.timeoutMs, 250);
  assert.equal(error.attempt, 2);
  assert.equal(error.code, 'TASK_TIMEOUT');
  assert.deepEqual(error.context, { timeoutMs: 250, attempt: 2 });
});

test('TaskCancelledError carries the reason and partial summary', () => {
  const summary = { ok: false };
  const error = new TaskCancelledError('user stopped it', { summary, taskId: 't' });
  assert.equal(error.message, 'user stopped it');
  assert.equal(error.code, 'CANCELLED');
  assert.equal(error.taskId, 't');
  assert.equal(error.summary, summary);
  const bare = new TaskCancelledError();
  assert.equal(bare.message, 'Execution cancelled');
  assert.equal(bare.taskId, null);
});

test('HookError reports which hook failed and why', () => {
  const error = new HookError('onRunEnd', new Error('reporter crashed'));
  assert.equal(error.hookName, 'onRunEnd');
  assert.match(error.message, /Hook "onRunEnd" threw: reporter crashed/);
  assert.equal(error.code, 'HOOK_ERROR');
  assert.ok(error.cause instanceof Error);
  const nonError = new HookError('onTaskStart', 'plain failure');
  assert.match(nonError.message, /plain failure/);
});

test('error toJSON output is JSON-safe', () => {
  const error = new MissingDependencyError('job', 'ghost', ['a']);
  const roundTrip = JSON.parse(JSON.stringify(error));
  assert.equal(roundTrip.code, 'MISSING_DEPENDENCY');
  assert.equal(roundTrip.name, 'MissingDependencyError');
  assert.equal(typeof roundTrip.message, 'string');
});

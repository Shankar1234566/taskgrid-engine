import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHookRegistry,
  activeHookCount,
  HOOK_NAMES,
  ValidationError,
  HookError,
} from '../src/index.js';

test('HOOK_NAMES lists every supported hook', () => {
  assert.deepEqual([...HOOK_NAMES], [
    'onRunStart',
    'onRunEnd',
    'onTaskStart',
    'onTaskRetry',
    'onTaskEnd',
    'onTaskSkip',
    'onTaskCancel',
  ]);
  assert.equal(Object.isFrozen(HOOK_NAMES), true);
});

test('an empty registry is valid and emits nothing', () => {
  const registry = createHookRegistry();
  registry.emit('onRunStart', { anything: true });
  assert.deepEqual(registry.failures, []);
  assert.deepEqual(registry.hooks, {});
});

test('unknown hook names are rejected with a helpful message', () => {
  assert.throws(
    () => createHookRegistry({ onTaskExplode: () => {} }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /Unknown hook "onTaskExplode"/);
      assert.match(error.message, /onTaskEnd/);
      return true;
    },
  );
});

test('hooks must be functions', () => {
  assert.throws(() => createHookRegistry({ onRunStart: 'now' }), ValidationError);
  assert.throws(() => createHookRegistry({ onRunEnd: 42 }), ValidationError);
  assert.throws(() => createHookRegistry('all'), ValidationError);
  assert.throws(() => createHookRegistry(null), ValidationError);
});

test('emit calls the matching hook with the payload', () => {
  const seen = [];
  const registry = createHookRegistry({
    onTaskStart: (payload) => seen.push(payload.taskId),
  });
  registry.emit('onTaskStart', { taskId: 'a' });
  registry.emit('onTaskEnd', { taskId: 'a' }); // not registered: ignored
  assert.deepEqual(seen, ['a']);
});

test('a throwing hook is captured, logged and does not stop other hooks', () => {
  const warnings = [];
  const registry = createHookRegistry(
    {
      onTaskEnd: () => {
        throw new Error('metric backend down');
      },
    },
    { warn: (msg, fields) => warnings.push({ msg, fields }) },
  );
  registry.emit('onTaskEnd', { taskId: 'x' });
  assert.equal(registry.failures.length, 1);
  assert.equal(registry.failures[0].name, 'HookError');
  assert.equal(registry.failures[0].code, 'HOOK_ERROR');
  assert.match(registry.failures[0].message, /metric backend down/);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].msg, 'hook onTaskEnd failed');
  assert.equal(warnings[0].fields.hook, 'onTaskEnd');
});

test('repeated failures are all recorded', () => {
  const registry = createHookRegistry({
    onRunStart: () => {
      throw new Error('boom');
    },
  });
  registry.emit('onRunStart', {});
  registry.emit('onRunStart', {});
  assert.equal(registry.failures.length, 2);
});

test('a registry without a logger swallows hook errors silently', () => {
  const registry = createHookRegistry({
    onRunEnd: () => {
      throw new Error('ignored');
    },
  });
  assert.doesNotThrow(() => registry.emit('onRunEnd', {}));
  assert.equal(registry.failures.length, 1);
});

test('activeHookCount counts only defined functions', () => {
  assert.equal(activeHookCount(null), 0);
  assert.equal(activeHookCount({}), 0);
  assert.equal(activeHookCount({ onRunStart: () => {}, onTaskSkip: () => {} }), 2);
  assert.equal(activeHookCount({ onRunStart: () => {}, onTaskEnd: 'no' }), 1);
});

test('HookError exposes the hook name and structured form', () => {
  const error = new HookError('onTaskRetry', new Error('inner failure'));
  assert.ok(error instanceof HookError);
  assert.equal(error.hookName, 'onTaskRetry');
  assert.equal(error.code, 'HOOK_ERROR');
  assert.match(error.message, /Hook "onTaskRetry" threw: inner failure/);
  assert.equal(error.toJSON().name, 'HookError');
  assert.ok(error.cause instanceof Error);
});

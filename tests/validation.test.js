import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertTaskId,
  assertDependencies,
  assertHandler,
  assertInteger,
  assertBoolean,
  assertObject,
  normalizeRunOptions,
  describeValue,
  RUN_OPTION_KEYS,
  MAX_TASK_ID_LENGTH,
  MAX_CONCURRENCY,
  ValidationError,
  SelfDependencyError,
  CancellationToken,
} from '../src/index.js';

test('assertTaskId accepts good ids and rejects bad ones', () => {
  assert.equal(assertTaskId('build-1'), 'build-1');
  assert.equal(assertTaskId('x'.repeat(MAX_TASK_ID_LENGTH)), 'x'.repeat(MAX_TASK_ID_LENGTH));
  assert.throws(() => assertTaskId(''), ValidationError);
  assert.throws(() => assertTaskId(123), ValidationError);
  assert.throws(() => assertTaskId(null), ValidationError);
  assert.throws(() => assertTaskId('x'.repeat(MAX_TASK_ID_LENGTH + 1)), ValidationError);
  assert.throws(() => assertTaskId(`bad${String.fromCharCode(0)}id`), ValidationError);
  assert.throws(() => assertTaskId(`bad${String.fromCharCode(127)}id`), ValidationError);
  assert.throws(() => assertTaskId('line\nbreak'), ValidationError);
});

test('assertDependencies normalises and validates lists', () => {
  assert.deepEqual(assertDependencies(undefined, 't'), []);
  assert.deepEqual(assertDependencies(null, 't'), []);
  assert.deepEqual(assertDependencies(['a', 'b'], 't'), ['a', 'b']);
  assert.throws(() => assertDependencies('a', 't'), ValidationError);
  assert.throws(() => assertDependencies([1], 't'), ValidationError);
  assert.throws(() => assertDependencies(['a', 'a'], 't'), ValidationError);
  assert.throws(() => assertDependencies(['t'], 't'), SelfDependencyError);
  // The returned array is a fresh copy.
  const input = ['a'];
  const output = assertDependencies(input, 't');
  assert.notEqual(output, input);
});

test('assertHandler allows nullish and functions only', () => {
  const fn = () => {};
  assert.equal(assertHandler(fn, 't'), fn);
  assert.equal(assertHandler(null, 't'), null);
  assert.equal(assertHandler(undefined, 't'), null);
  assert.throws(() => assertHandler('fn', 't'), ValidationError);
  assert.throws(() => assertHandler({}, 't'), ValidationError);
});

test('assertInteger enforces bounds', () => {
  assert.equal(assertInteger(5, 'x', { min: 1, max: 10 }), 5);
  assert.equal(assertInteger(undefined, 'x', { allowUndefined: true }), undefined);
  assert.throws(() => assertInteger(0, 'x', { min: 1 }), ValidationError);
  assert.throws(() => assertInteger(11, 'x', { min: 1, max: 10 }), ValidationError);
  assert.throws(() => assertInteger(1.5, 'x'), ValidationError);
  assert.throws(() => assertInteger('3', 'x'), ValidationError);
});

test('assertBoolean accepts booleans and optionally undefined', () => {
  assert.equal(assertBoolean(true, 'x'), true);
  assert.equal(assertBoolean(false, 'x'), false);
  assert.equal(assertBoolean(undefined, 'x'), undefined);
  assert.throws(() => assertBoolean(undefined, 'x', false), ValidationError);
  assert.throws(() => assertBoolean('true', 'x'), ValidationError);
});

test('assertObject rejects arrays and primitives', () => {
  assert.deepEqual(assertObject({}, 'x'), {});
  assert.equal(assertObject(undefined, 'x'), undefined);
  assert.throws(() => assertObject([], 'x'), ValidationError);
  assert.throws(() => assertObject('obj', 'x'), ValidationError);
  assert.throws(() => assertObject(null, 'x', false), ValidationError);
});

test('normalizeRunOptions applies defaults', () => {
  const options = normalizeRunOptions();
  assert.equal(options.concurrency, 1);
  assert.equal(options.continueOnError, false);
  assert.equal(options.failFast, true);
  assert.equal(options.requireHandlers, false);
  assert.equal(options.defaultTimeoutMs, undefined);
  assert.equal(options.defaultRetries, undefined);
  assert.equal(normalizeRunOptions(null).concurrency, 1);
});

test('normalizeRunOptions rejects unknown keys and bad values', () => {
  assert.throws(() => normalizeRunOptions({ nope: 1 }), (error) => {
    assert.ok(error instanceof ValidationError);
    assert.match(error.message, /Unknown option "nope"/);
    return true;
  });
  assert.throws(() => normalizeRunOptions({ concurrency: 0 }), ValidationError);
  assert.throws(() => normalizeRunOptions({ concurrency: MAX_CONCURRENCY + 1 }), ValidationError);
  assert.throws(() => normalizeRunOptions('options'), ValidationError);
  assert.throws(() => normalizeRunOptions([]), ValidationError);
});

test('normalizeRunOptions converts defaultRetries into a full policy', () => {
  const options = normalizeRunOptions({ defaultRetries: { maxAttempts: 3, delayMs: 5 } });
  assert.ok(Object.isFrozen(options.defaultRetries));
  assert.equal(options.defaultRetries.maxAttempts, 3);
  assert.equal(options.defaultRetries.delayMs, 5);
  assert.equal(options.defaultRetries.strategy, 'fixed');
});

test('normalizeRunOptions validates clocks and tokens', () => {
  assert.equal(typeof normalizeRunOptions({ clock: () => 0 }).clock, 'function');
  const clock = { now: () => 0 };
  assert.equal(normalizeRunOptions({ clock }).clock, clock);
  assert.throws(() => normalizeRunOptions({ clock: {} }), ValidationError);
  assert.throws(() => normalizeRunOptions({ clock: 17 }), ValidationError);
  const token = new CancellationToken();
  assert.equal(normalizeRunOptions({ token }).token, token);
  assert.throws(() => normalizeRunOptions({ token: {} }), ValidationError);
});

test('RUN_OPTION_KEYS documents the supported surface', () => {
  assert.ok(RUN_OPTION_KEYS.includes('concurrency'));
  assert.ok(RUN_OPTION_KEYS.includes('continueOnError'));
  assert.ok(RUN_OPTION_KEYS.includes('hooks'));
  assert.ok(RUN_OPTION_KEYS.includes('defaultRetries'));
  assert.equal(new Set(RUN_OPTION_KEYS).size, RUN_OPTION_KEYS.length, 'no duplicates');
  // Every documented key is accepted.
  const values = {
    concurrency: 2,
    continueOnError: true,
    requireHandlers: false,
    failFast: false,
    defaultTimeoutMs: 100,
    defaultRetries: { maxAttempts: 2 },
    hooks: {},
    logger: {},
    signal: undefined,
    token: undefined,
    clock: undefined,
  };
  const picked = {};
  for (const key of RUN_OPTION_KEYS) picked[key] = values[key];
  assert.doesNotThrow(() => normalizeRunOptions(picked));
});

test('describe renders compact type hints for messages', () => {
  assert.equal(describeValue(null), 'null');
  assert.equal(describeValue(undefined), 'undefined');
  assert.equal(describeValue([1]), 'an array');
  assert.equal(describeValue({}), 'an object');
  assert.equal(describeValue('hi'), '"hi"');
  // Long strings are clipped to 40 characters plus an ellipsis, inside quotes.
  assert.match(describeValue('x'.repeat(50)), /^"x{40}\.\.\."$/);
  assert.equal(describeValue(3), 'number (3)');
  assert.equal(describeValue(true), 'boolean (true)');
});

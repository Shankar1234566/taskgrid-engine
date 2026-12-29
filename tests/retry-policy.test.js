import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRetryPolicy,
  delayFor,
  shouldRetry,
  BackoffStrategy,
  ValidationError,
} from '../src/index.js';

test('createRetryPolicy fills in defaults', () => {
  const policy = createRetryPolicy();
  assert.equal(policy.maxAttempts, 1);
  assert.equal(policy.delayMs, 0);
  assert.equal(policy.strategy, BackoffStrategy.FIXED);
  assert.equal(policy.maxDelayMs, 30_000);
  assert.equal(policy.jitter, 0);
  assert.equal(policy.retryIf, null);
  assert.equal(Object.isFrozen(policy), true);
});

test('createRetryPolicy validates every field', () => {
  assert.throws(() => createRetryPolicy(null), ValidationError);
  assert.throws(() => createRetryPolicy('retry'), ValidationError);
  assert.throws(() => createRetryPolicy({ maxAttempts: 0 }), ValidationError);
  assert.throws(() => createRetryPolicy({ maxAttempts: 1.5 }), ValidationError);
  assert.throws(() => createRetryPolicy({ maxAttempts: 101 }), ValidationError);
  assert.throws(() => createRetryPolicy({ delayMs: -1 }), ValidationError);
  assert.throws(() => createRetryPolicy({ delayMs: Infinity }), ValidationError);
  assert.throws(() => createRetryPolicy({ strategy: 'random' }), ValidationError);
  assert.throws(() => createRetryPolicy({ maxDelayMs: -5 }), ValidationError);
  assert.throws(() => createRetryPolicy({ jitter: 1.5 }), ValidationError);
  assert.throws(() => createRetryPolicy({ jitter: -0.1 }), ValidationError);
  assert.throws(() => createRetryPolicy({ retryIf: 'yes' }), ValidationError);
  // Valid extremes are accepted.
  assert.doesNotThrow(() => createRetryPolicy({ maxAttempts: 1 }));
  assert.doesNotThrow(() => createRetryPolicy({ maxAttempts: 100, jitter: 1 }));
  assert.doesNotThrow(() => createRetryPolicy({ strategy: 'exponential' }));
});

test('createRetryPolicy accepts a plain number of retries', () => {
  // Shorthand: the number of retries after the first (failed) attempt.
  assert.equal(createRetryPolicy(0).maxAttempts, 1);
  assert.equal(createRetryPolicy(1).maxAttempts, 2);
  assert.equal(createRetryPolicy(2).maxAttempts, 3);
  assert.equal(createRetryPolicy(99).maxAttempts, 100);
  // Re-validating a normalised policy stays idempotent.
  const policy = createRetryPolicy(2);
  assert.deepEqual(createRetryPolicy(policy), policy);
  // Invalid numbers report what is expected instead of "must be an object".
  for (const bad of [-1, 1.5, 100, NaN, Infinity]) {
    assert.throws(() => createRetryPolicy(bad), (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /non-negative integer/);
      return true;
    });
  }
});

test('fixed strategy returns the same delay each attempt', () => {
  const policy = createRetryPolicy({ delayMs: 100 });
  assert.equal(delayFor(policy, 1), 100);
  assert.equal(delayFor(policy, 2), 100);
  assert.equal(delayFor(policy, 9), 100);
});

test('exponential strategy doubles and respects maxDelayMs', () => {
  const policy = createRetryPolicy({ delayMs: 100, strategy: 'exponential', maxDelayMs: 350 });
  assert.equal(delayFor(policy, 1), 100);
  assert.equal(delayFor(policy, 2), 200);
  assert.equal(delayFor(policy, 3), 350, 'capped at maxDelayMs');
  assert.equal(delayFor(policy, 10), 350);
});

test('jitter scales the delay using the injected random source', () => {
  const policy = createRetryPolicy({ delayMs: 100, jitter: 0.5 });
  // random() = 0   -> delay - spread = 50
  assert.equal(delayFor(policy, 1, () => 0), 50);
  // random() = 0.5 -> delay stays in the middle = 100
  assert.equal(delayFor(policy, 1, () => 0.5), 100);
  // random() = 1   -> delay + spread = 150
  assert.equal(delayFor(policy, 1, () => 1), 150);
  // Randomised delays are never negative.
  const policyMax = createRetryPolicy({ delayMs: 10, jitter: 1 });
  assert.equal(delayFor(policyMax, 1, () => 0), 0);
});

test('attempt 0 or below produces no delay', () => {
  const policy = createRetryPolicy({ delayMs: 50 });
  assert.equal(delayFor(policy, 0), 0);
  assert.equal(delayFor(policy, -3), 0);
});

test('shouldRetry stops at maxAttempts', () => {
  const policy = createRetryPolicy({ maxAttempts: 3 });
  assert.equal(shouldRetry(policy, 1, new Error('x')), true);
  assert.equal(shouldRetry(policy, 2, new Error('x')), true);
  assert.equal(shouldRetry(policy, 3, new Error('x')), false);
  assert.equal(shouldRetry(policy, 4, new Error('x')), false);
});

test('shouldRetry consults retryIf and treats a throwing predicate as no', () => {
  const policy = createRetryPolicy({
    maxAttempts: 5,
    retryIf: (error, attempt) => error.message === 'go' && attempt === 1,
  });
  assert.equal(shouldRetry(policy, 1, new Error('go')), true);
  assert.equal(shouldRetry(policy, 2, new Error('go')), false);
  assert.equal(shouldRetry(policy, 1, new Error('stop')), false);

  const broken = createRetryPolicy({
    maxAttempts: 5,
    retryIf: () => {
      throw new Error('bad predicate');
    },
  });
  assert.equal(shouldRetry(broken, 1, new Error('x')), false);
});

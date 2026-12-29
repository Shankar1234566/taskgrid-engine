/**
 * Retry policies.
 *
 * A policy decides *whether* to retry a failed attempt and *how long* to wait.
 * Policies are plain objects so they can be serialised into configuration and
 * shared between the default runner options and per-task overrides.
 */

import { ValidationError } from './errors.js';

/** Supported backoff strategies. */
export const BackoffStrategy = Object.freeze({
  FIXED: 'fixed',
  EXPONENTIAL: 'exponential',
});

/**
 * @typedef {object} RetryPolicy
 * @property {number} maxAttempts Total attempts including the first one (>= 1).
 * @property {number} delayMs Base delay between attempts.
 * @property {'fixed'|'exponential'} strategy
 * @property {number} maxDelayMs Upper bound for the computed delay.
 * @property {number} jitter Ratio in [0, 1] of randomised delay.
 * @property {(error: unknown, attempt: number) => boolean} retryIf
 */

/**
 * Build and validate a retry policy.
 *
 * A plain non-negative integer is accepted as a shorthand for "retries after
 * the first attempt": `createRetryPolicy(2)` equals
 * `createRetryPolicy({ maxAttempts: 3 })`. This is what makes config entries
 * like `"retries": 1` work.
 *
 * @param {object|number} [input]
 * @param {number} [input.maxAttempts=1] 1 means "no retry".
 * @param {number} [input.delayMs=0]
 * @param {'fixed'|'exponential'} [input.strategy='fixed']
 * @param {number} [input.maxDelayMs=30_000]
 * @param {number} [input.jitter=0] 0 disables jitter; 0.5 means +/-50%.
 * @param {(error: unknown, attempt: number) => boolean} [input.retryIf]
 * @returns {RetryPolicy}
 * @throws {ValidationError} On invalid values.
 */
export function createRetryPolicy(input = {}) {
  if (typeof input === 'number') {
    // Shorthand: number of retries after the first (failed) attempt.
    if (!Number.isInteger(input) || input < 0 || input > 99) {
      throw new ValidationError(
        `retries must be a non-negative integer (number of retries) or a policy object, got ${input}`,
        { path: 'retries' },
      );
    }
    input = { maxAttempts: input + 1 };
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Retry policy must be an object', { path: 'retries' });
  }
  const {
    maxAttempts = 1,
    delayMs = 0,
    strategy = BackoffStrategy.FIXED,
    maxDelayMs = 30_000,
    jitter = 0,
    retryIf,
  } = input;

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 100) {
    throw new ValidationError(`retries.maxAttempts must be an integer in [1, 100], got ${maxAttempts}`, {
      path: 'retries.maxAttempts',
    });
  }
  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw new ValidationError(`retries.delayMs must be a non-negative number, got ${delayMs}`, {
      path: 'retries.delayMs',
    });
  }
  if (strategy !== BackoffStrategy.FIXED && strategy !== BackoffStrategy.EXPONENTIAL) {
    throw new ValidationError(
      `retries.strategy must be "${BackoffStrategy.FIXED}" or "${BackoffStrategy.EXPONENTIAL}", got ${strategy}`,
      { path: 'retries.strategy' },
    );
  }
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < 0) {
    throw new ValidationError(`retries.maxDelayMs must be a non-negative number, got ${maxDelayMs}`, {
      path: 'retries.maxDelayMs',
    });
  }
  if (!Number.isFinite(jitter) || jitter < 0 || jitter > 1) {
    throw new ValidationError(`retries.jitter must be between 0 and 1, got ${jitter}`, {
      path: 'retries.jitter',
    });
  }
  // `null` is accepted because a normalised policy carries `retryIf: null`;
  // re-validating an already-built policy must stay idempotent.
  if (retryIf !== undefined && retryIf !== null && typeof retryIf !== 'function') {
    throw new ValidationError('retries.retryIf must be a function', { path: 'retries.retryIf' });
  }

  return Object.freeze({
    maxAttempts,
    delayMs,
    strategy,
    maxDelayMs,
    jitter,
    retryIf: retryIf ?? null,
  });
}

/**
 * Delay before retry number `attempt` (1-based: the delay *after* attempt 1).
 *
 * @param {RetryPolicy} policy
 * @param {number} attempt The attempt that just failed (>= 1).
 * @param {() => number} [random] Random source (injectable for tests).
 * @returns {number} Milliseconds to wait.
 */
export function delayFor(policy, attempt, random = Math.random) {
  if (attempt < 1) return 0;
  let delay =
    policy.strategy === BackoffStrategy.EXPONENTIAL
      ? policy.delayMs * 2 ** (attempt - 1)
      : policy.delayMs;
  delay = Math.min(delay, policy.maxDelayMs);
  if (policy.jitter > 0) {
    const spread = delay * policy.jitter;
    delay = delay - spread + random() * spread * 2;
  }
  return Math.max(0, Math.round(delay));
}

/**
 * Should a failed attempt be retried?
 *
 * @param {RetryPolicy} policy
 * @param {number} attempt The attempt that just failed (>= 1).
 * @param {unknown} error The error thrown by the handler.
 * @returns {boolean}
 */
export function shouldRetry(policy, attempt, error) {
  if (attempt >= policy.maxAttempts) return false;
  if (policy.retryIf) {
    try {
      return policy.retryIf(error, attempt) === true;
    } catch {
      // A broken predicate must not swallow the original failure.
      return false;
    }
  }
  return true;
}

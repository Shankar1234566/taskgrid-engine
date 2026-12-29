/**
 * Execution engine: runs a {@link TaskGraph} with concurrency, retries,
 * timeouts, cancellation, failure propagation and lifecycle hooks.
 *
 * Behaviour matrix for failures:
 *
 * | failFast | continueOnError | effect                                                          |
 * | -------- | --------------- | ---------------------------------------------------------------- |
 * | true     | false (default) | stop scheduling after the first failure, reject TaskExecutionError |
 * | true     | true            | stop scheduling, resolve the summary with `ok: false`             |
 * | false    | true            | keep running independent branches, resolve with `ok: false`       |
 * | false    | false           | keep running independent branches, reject at the end              |
 *
 * In every case the dependents of a failed task (and only those) are marked
 * `skipped`; a `CancellationToken` / `AbortSignal` cancels the whole run and
 * rejects with `TaskCancelledError` carrying the partial summary.
 */

import {
  TaskCancelledError,
  TaskExecutionError,
  ValidationError,
} from './errors.js';
import { createHookRegistry } from './hooks.js';
import { createNullLogger } from './logger.js';
import { resolveCancellation } from './cancellation.js';
import { withTimeout, sleep } from './timeout.js';
import { delayFor, shouldRetry } from './retry.js';
import { normalizeRunOptions } from './validation.js';
import {
  TaskState,
  TaskRunState,
  TERMINAL_STATES,
  resolveRetries,
  resolveTimeout,
} from './task.js';

/**
 * @typedef {object} RunSummary
 * @property {boolean} ok True when every task succeeded.
 * @property {string[]} order Planned topological execution order.
 * @property {string[]} completed Tasks in the order they reached a terminal state.
 * @property {Record<string, any>} results Task id -> handler return value.
 * @property {Record<string, string>} states Task id -> final state.
 * @property {Record<string, number>} attempts Task id -> attempts used.
 * @property {Record<string, number|null>} durations Task id -> wall time.
 * @property {Record<string, string>} reasons Task id -> skip/cancel reason.
 * @property {object} stats Counts plus wall-clock timing.
 * @property {object[]} errors One entry per failed task.
 * @property {object[]} hookFailures Errors thrown by user hooks (never fatal).
 */

/**
 * Run a task graph.
 *
 * @param {import('./graph.js').TaskGraph} graph Validated dependency graph.
 * @param {Record<string, Function>} [handlers] Map of task id -> handler.
 *   Falls back to the handler registered on the task itself.
 * @param {object} [options] See `validation.normalizeRunOptions`.
 * @returns {Promise<RunSummary>}
 * @throws {ValidationError} Bad graph, handlers or options (before running).
 * @throws {TaskExecutionError} A task failed and `continueOnError` is false.
 * @throws {TaskCancelledError} The run was cancelled; `error.summary` is partial.
 */
export async function runSchedule(graph, handlers = {}, options = {}) {
  // ---- input validation (nothing runs until everything checks out) --------
  if (!graph || typeof graph.executionOrder !== 'function' || typeof graph.getTask !== 'function') {
    throw new ValidationError('runSchedule expects a TaskGraph', { path: 'graph' });
  }
  if (handlers === null || typeof handlers !== 'object' || Array.isArray(handlers)) {
    throw new ValidationError('handlers must be an object map of taskId -> function', {
      path: 'handlers',
    });
  }
  for (const [id, fn] of Object.entries(handlers)) {
    if (typeof fn !== 'function') {
      throw new ValidationError(`Handler for "${id}" must be a function`, {
        path: `handlers.${id}`,
        taskId: id,
      });
    }
  }

  const opts = normalizeRunOptions(options);
  const order = graph.executionOrder(); // validates missing deps and cycles

  const now = resolveClock(opts.clock);
  const logger = opts.logger ?? createNullLogger();
  const hooks = createHookRegistry(opts.hooks ?? {}, logger);
  const { token, signal, dispose } = resolveCancellation({
    signal: opts.signal,
    token: opts.token,
  });

  try {
    // ---- handler resolution ------------------------------------------------
    const effective = new Map();
    const missing = [];
    for (const id of order) {
      const fn = handlers[id] ?? graph.getTask(id).handler ?? null;
      if (fn) effective.set(id, fn);
      else missing.push(id);
    }
    if (opts.requireHandlers && missing.length > 0) {
      throw new ValidationError(`Missing handlers for: ${missing.join(', ')}`, {
        path: 'handlers',
      });
    }

    // ---- run state --------------------------------------------------------
    const states = new Map(order.map((id) => [id, new TaskRunState(id)]));
    const results = {};
    const completed = [];
    const errors = [];
    const reasons = {};
    const rank = new Map(order.map((id, index) => [id, index]));
    const indegree = new Map(
      order.map((id) => [id, graph.getTask(id).dependencies.length]),
    );

    /** Ready queue ordered by priority (desc) then insertion rank (asc). */
    const ready = [];
    const insertReady = (id) => {
      // Defensive: a task that already reached a terminal state (for example
      // skipped by upstream failure propagation) must never be scheduled.
      if (TERMINAL_STATES.includes(states.get(id).state)) return;
      const task = graph.getTask(id);
      states.get(id).transition(TaskState.READY, {}, now());
      let index = ready.length;
      while (index > 0) {
        const prevId = ready[index - 1];
        const prev = graph.getTask(prevId);
        const prevGoesLast =
          prev.priority < task.priority ||
          (prev.priority === task.priority && rank.get(prevId) > rank.get(id));
        if (!prevGoesLast) break;
        index -= 1;
      }
      ready.splice(index, 0, id);
    };
    for (const id of order) if (indegree.get(id) === 0) insertReady(id);

    let abortScheduling = false;
    let activeTasks = 0;
    let wakeResolve = null;
    let wakePromise = null;
    const wake = () => {
      if (wakeResolve) {
        const resolve = wakeResolve;
        wakeResolve = null;
        wakePromise = null;
        resolve();
      }
    };
    const waitWake = () => {
      if (!wakePromise) {
        wakePromise = new Promise((resolve) => {
          wakeResolve = resolve;
        });
      }
      return wakePromise;
    };

    const isTerminal = (id) => TERMINAL_STATES.includes(states.get(id).state);

    /** Mark every transitive dependent of `id` as skipped. */
    const skipDependents = (id, reason) => {
      const stack = [...graph.dependentsOf(id)];
      const seen = new Set();
      while (stack.length > 0) {
        const dependentId = stack.pop();
        if (seen.has(dependentId) || isTerminal(dependentId)) continue;
        seen.add(dependentId);
        const state = states.get(dependentId);
        reasons[dependentId] = reason;
        state.skipReason = reason;
        state.transition(TaskState.SKIPPED, { reason }, now());
        completed.push(dependentId);
        hooks.emit('onTaskSkip', { taskId: dependentId, reason });
        logger.debug?.('task skipped', { taskId: dependentId, reason });
        stack.push(...graph.dependentsOf(dependentId));
      }
    };

    /** Record a failed attempt (after retries are exhausted). */
    const recordFailure = (id, error) => {
      const state = states.get(id);
      const reason = `upstream task "${id}" failed`;
      state.error = normaliseThrown(error);
      state.transition(TaskState.FAILED, { message: state.error.message }, now());
      completed.push(id);
      errors.push({
        taskId: id,
        code: state.error.code ?? 'TASK_FAILED',
        message: state.error.message,
        attempt: state.attempts,
        phase: state.error.phase ?? 'handler',
      });
      hooks.emit('onTaskEnd', {
        taskId: id,
        state: TaskState.FAILED,
        durationMs: state.durationMs,
        attempts: state.attempts,
        error: state.error,
      });
      logger.error?.('task failed', {
        taskId: id,
        attempts: state.attempts,
        error: state.error.message,
      });
      skipDependents(id, reason);
      if (opts.failFast) {
        abortScheduling = true;
        wake();
      }
    };

    /** Execute one task, including its retry loop. */
    const runTask = async (id) => {
      const task = graph.getTask(id);
      const state = states.get(id);
      const handler = effective.get(id);

      if (!handler) {
        // No handler registered and requireHandlers is off: skip the task and
        // everything downstream of it rather than failing with a TypeError.
        const reason = `no handler configured for task "${id}"`;
        reasons[id] = reason;
        state.skipReason = reason;
        state.endedAt = now();
        state.transition(TaskState.SKIPPED, { reason }, now());
        completed.push(id);
        hooks.emit('onTaskSkip', { taskId: id, reason });
        logger.debug?.('task skipped', { taskId: id, reason });
        skipDependents(id, reason);
        return;
      }

      const policy = resolveRetries(task, opts.defaultRetries);
      const timeoutMs = resolveTimeout(task, opts.defaultTimeoutMs);
      const taskLogger =
        typeof logger.child === 'function' ? logger.child({ taskId: id }) : logger;
      const startedAt = now();
      state.startedAt = startedAt;

      for (;;) {
        state.attempts += 1;
        const attempt = state.attempts;
        state.transition(TaskState.RUNNING, { attempt }, now());
        hooks.emit('onTaskStart', {
          taskId: id,
          attempt,
          dependencies: [...task.dependencies],
        });
        taskLogger.debug?.('task started', { taskId: id, attempt });

        try {
          const context = {
            taskId: id,
            dependencies: [...task.dependencies],
            results,
            attempt,
            signal,
            logger: taskLogger,
            meta: task.meta,
            graph,
          };
          const value = timeoutMs
            ? await withTimeout(() => handler(context), { timeoutMs, taskId: id, attempt, signal })
            : await handler(context);
          state.result = value;
          results[id] = value;
          state.endedAt = now();
          state.durationMs = state.endedAt - startedAt;
          state.transition(TaskState.SUCCEEDED, {}, now());
          completed.push(id);
          hooks.emit('onTaskEnd', {
            taskId: id,
            state: TaskState.SUCCEEDED,
            durationMs: state.durationMs,
            attempts: state.attempts,
            error: null,
          });
          taskLogger.debug?.('task succeeded', {
            taskId: id,
            durationMs: state.durationMs,
            attempts: state.attempts,
          });
          // Release dependents.
          for (const dependent of graph.dependentsOf(id)) {
            const remaining = indegree.get(dependent) - 1;
            indegree.set(dependent, remaining);
            if (remaining === 0 && !abortScheduling && !token.aborted) insertReady(dependent);
          }
          return;
        } catch (error) {
          if (token.aborted || isCancellation(error)) {
            const reason = token.aborted ? token.reason : String(error?.message ?? error);
            reasons[id] = reason;
            state.skipReason = reason;
            state.endedAt = now();
            state.durationMs = state.endedAt - startedAt;
            state.transition(TaskState.CANCELLED, { reason }, now());
            completed.push(id);
            hooks.emit('onTaskCancel', { taskId: id, reason });
            abortScheduling = true;
            wake();
            return;
          }

          const canRetry = policy && shouldRetry(policy, attempt, error);
          if (canRetry) {
            const delayMs = delayFor(policy, attempt);
            state.transition(
              TaskState.RETRYING,
              { attempt, delayMs, message: error?.message ?? String(error) },
              now(),
            );
            hooks.emit('onTaskRetry', { taskId: id, attempt, delayMs, error });
            taskLogger.warn?.('task retrying', {
              taskId: id,
              attempt,
              delayMs,
              error: error?.message ?? String(error),
            });
            try {
              await sleep(delayMs, signal);
            } catch (cancelError) {
              const reason = String(cancelError?.message ?? cancelError);
              reasons[id] = reason;
              state.skipReason = reason;
              state.endedAt = now();
              state.durationMs = state.endedAt - startedAt;
              state.transition(TaskState.CANCELLED, { reason }, now());
              completed.push(id);
              hooks.emit('onTaskCancel', { taskId: id, reason });
              abortScheduling = true;
              wake();
              return;
            }
            continue;
          }

          state.endedAt = now();
          state.durationMs = state.endedAt - startedAt;
          recordFailure(id, error);
          return;
        }
      }
    };

    // ---- worker pool ------------------------------------------------------
    const worker = async () => {
      for (;;) {
        if (abortScheduling || token.aborted) return;
        const id = ready.shift();
        if (id !== undefined) {
          activeTasks += 1;
          try {
            await runTask(id);
          } finally {
            activeTasks -= 1;
            wake();
          }
          continue;
        }
        if (activeTasks === 0) return; // nothing ready, nothing running: done
        await waitWake();
      }
    };

    const startedAt = now();
    hooks.emit('onRunStart', { graph, order, options: opts });
    logger.info?.('run started', { tasks: order.length, concurrency: opts.concurrency });

    const poolSize = Math.min(opts.concurrency, Math.max(1, order.length));
    await Promise.all(Array.from({ length: poolSize }, () => worker()));

    // ---- cleanup: anything still pending after an abort --------------------
    for (const id of order) {
      const state = states.get(id);
      if (TERMINAL_STATES.includes(state.state)) continue;
      const cancelled = token.aborted;
      const reason = cancelled
        ? String(token.reason ?? 'Execution cancelled')
        : `run aborted after a failure (failFast)`;
      reasons[id] = reason;
      state.skipReason = reason;
      state.transition(cancelled ? TaskState.CANCELLED : TaskState.SKIPPED, { reason }, now());
      completed.push(id);
      hooks.emit(cancelled ? 'onTaskCancel' : 'onTaskSkip', { taskId: id, reason });
    }

    // ---- summary ----------------------------------------------------------
    const finishedAt = now();
    const counts = { succeeded: 0, failed: 0, skipped: 0, cancelled: 0, retried: 0 };
    for (const state of states.values()) {
      if (state.state === TaskState.SUCCEEDED) counts.succeeded += 1;
      else if (state.state === TaskState.FAILED) counts.failed += 1;
      else if (state.state === TaskState.SKIPPED) counts.skipped += 1;
      else if (state.state === TaskState.CANCELLED) counts.cancelled += 1;
      if (state.attempts > 1) counts.retried += 1;
    }

    /** @type {RunSummary} */
    const summary = {
      ok: counts.failed === 0 && counts.cancelled === 0,
      order: [...order],
      completed,
      results,
      states: Object.fromEntries([...states].map(([id, state]) => [id, state.state])),
      attempts: Object.fromEntries([...states].map(([id, state]) => [id, state.attempts])),
      durations: Object.fromEntries(
        [...states].map(([id, state]) => [id, state.durationMs ?? 0]),
      ),
      reasons,
      stats: {
        total: order.length,
        ...counts,
        concurrency: opts.concurrency,
        startedAt,
        finishedAt,
        durationMs: finishedAt - startedAt,
      },
      errors,
      hookFailures: [...hooks.failures],
    };

    hooks.emit('onRunEnd', summary);
    // The run-end hook may itself have failed; refresh so callers see it.
    summary.hookFailures = [...hooks.failures];
    logger.info?.('run finished', {
      ok: summary.ok,
      ...counts,
      durationMs: summary.stats.durationMs,
    });

    if (counts.cancelled > 0) {
      throw new TaskCancelledError(String(token.reason ?? 'Execution cancelled'), { summary });
    }
    if (errors.length > 0 && !opts.continueOnError) {
      const first = errors[0];
      throw new TaskExecutionError(
        first.taskId,
        states.get(first.taskId).error ?? new Error(first.message),
        { summary, phase: first.phase, attempt: first.attempt },
      );
    }
    return summary;
  } finally {
    dispose();
  }
}

/**
 * Coerce whatever a handler threw into an Error without losing information.
 *
 * @param {unknown} value
 * @returns {Error}
 */
function normaliseThrown(value) {
  if (value instanceof Error) return value;
  if (value && typeof value === 'object' && typeof value.message === 'string') {
    const error = new Error(value.message);
    if (value.code !== undefined) error.code = value.code;
    return error;
  }
  return new Error(String(value));
}

/**
 * @param {unknown} error
 * @returns {boolean} True when the error represents cancellation.
 */
function isCancellation(error) {
  if (error instanceof TaskCancelledError) return true;
  return Boolean(error && typeof error === 'object' && error.code === 'CANCELLED');
}

/**
 * @param {unknown} clock `() => number`, `{ now() }` or undefined.
 * @returns {() => number}
 */
function resolveClock(clock) {
  if (typeof clock === 'function') return clock;
  if (clock && typeof clock.now === 'function') return () => clock.now();
  return Date.now;
}

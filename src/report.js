/**
 * Run reporting: turn a {@link RunSummary} into human readable text or
 * machine readable JSON.  Kept separate from the runner so the engine never
 * formats strings it does not need.
 */

import { TaskState } from './task.js';

/** Width of the task id column in the text report. */
const ID_WIDTH = 28;

/** Short state labels used in the text table. */
const STATE_LABEL = Object.freeze({
  [TaskState.SUCCEEDED]: 'ok',
  [TaskState.FAILED]: 'FAILED',
  [TaskState.SKIPPED]: 'skipped',
  [TaskState.CANCELLED]: 'cancelled',
  [TaskState.RUNNING]: 'running',
  [TaskState.READY]: 'ready',
  [TaskState.PENDING]: 'pending',
  [TaskState.RETRYING]: 'retrying',
});

/**
 * Render a summary as a text report.
 *
 * ```text
 * TaskGrid run: FAILED (3 tasks, 2 ok, 1 failed, 0 skipped) in 12ms
 *   build      ok        1 attempt   4ms
 *   test       FAILED    3 attempts  8ms   boom
 * ```
 *
 * @param {import('./runner.js').RunSummary} summary
 * @param {{showResults?: boolean, width?: number}} [options]
 * @returns {string} Multi-line report ending with a newline.
 * @throws {TypeError} When `summary` is not a run summary.
 */
export function formatText(summary, options = {}) {
  assertSummary(summary);
  const width = options.width ?? ID_WIDTH;
  const { stats } = summary;

  const headline = summary.ok ? 'OK' : summary.stats.cancelled > 0 ? 'CANCELLED' : 'FAILED';
  const lines = [
    `TaskGrid run: ${headline} (${stats.total} tasks, ${stats.succeeded} ok, ` +
      `${stats.failed} failed, ${stats.skipped} skipped, ${stats.cancelled} cancelled) ` +
      `in ${stats.durationMs}ms`,
    '',
  ];

  const header = `${'task'.padEnd(width)} ${'state'.padEnd(10)} ${'attempts'.padEnd(9)} ${'time'.padEnd(8)}`;
  lines.push(header);
  lines.push('-'.repeat(header.length));

  for (const id of summary.completed) {
    const state = summary.states[id];
    const label = STATE_LABEL[state] ?? state;
    const attempts = summary.attempts?.[id];
    const duration = summary.durations?.[id];
    const detail = summary.reasons?.[id] ?? summary.errors?.find((e) => e.taskId === id)?.message ?? '';
    lines.push(
      `${truncate(id, width).padEnd(width)} ${label.padEnd(10)} ` +
        `${(attempts !== undefined ? String(attempts) : '-').padEnd(9)} ` +
        `${(duration !== undefined ? `${duration}ms` : '-').padEnd(8)}` +
        (detail ? ` ${truncate(detail, 60)}` : ''),
    );
  }

  if (summary.errors.length > 0) {
    lines.push('');
    lines.push('errors:');
    for (const error of summary.errors) {
      lines.push(`  - ${error.taskId}: ${error.message} (${error.code}, attempt ${error.attempt})`);
    }
  }
  if (summary.hookFailures.length > 0) {
    lines.push('');
    lines.push(`hook failures: ${summary.hookFailures.length}`);
    for (const failure of summary.hookFailures) {
      lines.push(`  - ${failure.message}`);
    }
  }
  if (options.showResults) {
    lines.push('');
    lines.push('results:');
    for (const [id, value] of Object.entries(summary.results)) {
      lines.push(`  ${id}: ${stringify(value)}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Render a summary as pretty JSON.
 *
 * Results are included only when `options.includeResults` is true, because
 * they may contain large or sensitive values.
 *
 * @param {import('./runner.js').RunSummary} summary
 * @param {{includeResults?: boolean, indent?: number}} [options]
 * @returns {string} JSON text.
 */
export function formatJson(summary, options = {}) {
  assertSummary(summary);
  const { includeResults = false, indent = 2 } = options;
  const payload = {
    ok: summary.ok,
    stats: summary.stats,
    order: summary.order,
    completed: summary.completed,
    states: summary.states,
    reasons: summary.reasons,
    errors: summary.errors,
    ...(includeResults ? { results: summary.results } : {}),
    ...(summary.hookFailures.length > 0 ? { hookFailures: summary.hookFailures } : {}),
  };
  return `${JSON.stringify(payload, null, indent)}\n`;
}

/**
 * One-line verdict, useful for CLI status output.
 *
 * @param {import('./runner.js').RunSummary} summary
 * @returns {string}
 */
export function formatVerdict(summary) {
  assertSummary(summary);
  const { stats } = summary;
  if (summary.ok) return `ok: ${stats.succeeded}/${stats.total} tasks in ${stats.durationMs}ms`;
  if (stats.cancelled > 0) {
    return `cancelled: ${stats.succeeded}/${stats.total} done, ${stats.cancelled} cancelled`;
  }
  return `failed: ${stats.failed} of ${stats.total} tasks failed, ${stats.skipped} skipped`;
}

/**
 * Exit code convention shared by the CLI and CI integrations.
 *
 * @param {import('./runner.js').RunSummary} summary
 * @returns {0|1} 0 when the run was clean, 1 otherwise.
 */
export function exitCodeFor(summary) {
  assertSummary(summary);
  return summary.ok ? 0 : 1;
}

/**
 * Render a summary as Markdown, e.g. for a GitHub Actions job summary or a
 * pipeline report page.
 *
 * ```markdown
 * ## TaskGrid run: OK
 *
 * **4 tasks** · 4 ok · 0 failed · 0 skipped · 0 cancelled · in 12ms
 *
 * | task | state | attempts | time | detail |
 * | --- | --- | --- | --- | --- |
 * | build | ok | 1 | 4ms |  |
 * ```
 *
 * Task ids and messages are escaped so pipes in values cannot break the table.
 *
 * @param {import('./runner.js').RunSummary} summary
 * @param {{showResults?: boolean, title?: string}} [options]
 * @returns {string} Markdown text ending with a newline.
 * @throws {TypeError} When `summary` is not a run summary.
 */
export function formatMarkdown(summary, options = {}) {
  assertSummary(summary);
  const { stats } = summary;
  const headline = summary.ok ? 'OK' : stats.cancelled > 0 ? 'CANCELLED' : 'FAILED';
  const title = options.title ?? `TaskGrid run: ${headline}`;

  const lines = [
    `## ${escapeMarkdown(title)}`,
    '',
    `**${stats.total} tasks** · ${stats.succeeded} ok · ${stats.failed} failed · ` +
      `${stats.skipped} skipped · ${stats.cancelled} cancelled · in ${stats.durationMs}ms`,
    '',
    '| task | state | attempts | time | detail |',
    '| --- | --- | --- | --- | --- |',
  ];

  for (const id of summary.completed) {
    const state = summary.states[id];
    const label = STATE_LABEL[state] ?? state;
    const attempts = summary.attempts?.[id];
    const duration = summary.durations?.[id];
    const detail =
      summary.reasons?.[id] ??
      summary.errors?.find((error) => error.taskId === id)?.message ??
      '';
    lines.push(
      `| ${escapeMarkdown(id)} | ${escapeMarkdown(label)} | ` +
        `${attempts !== undefined ? attempts : '-'} | ` +
        `${duration !== undefined ? `${duration}ms` : '-'} | ` +
        `${escapeMarkdown(detail)} |`,
    );
  }

  if (summary.errors.length > 0) {
    lines.push('', '### Errors', '');
    for (const error of summary.errors) {
      lines.push(
        `- \`${escapeMarkdown(error.taskId)}\`: ${escapeMarkdown(error.message)} ` +
          `(${error.code}, attempt ${error.attempt})`,
      );
    }
  }
  if (summary.hookFailures.length > 0) {
    lines.push('', `### Hook failures (${summary.hookFailures.length})`, '');
    for (const failure of summary.hookFailures) {
      lines.push(`- ${escapeMarkdown(failure.message)}`);
    }
  }
  if (options.showResults) {
    lines.push('', '### Results', '');
    for (const [id, value] of Object.entries(summary.results)) {
      lines.push(`- \`${escapeMarkdown(id)}\`: ${escapeMarkdown(stringify(value))}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Escape the characters that would otherwise break Markdown tables or code
 * spans.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeMarkdown(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, '\\`');
}

/**
 * @param {unknown} summary
 * @throws {TypeError} When the value is not a summary object.
 */
function assertSummary(summary) {
  if (
    !summary ||
    typeof summary !== 'object' ||
    typeof summary.ok !== 'boolean' ||
    !Array.isArray(summary.completed) ||
    !summary.stats
  ) {
    throw new TypeError('formatText expects a run summary produced by runSchedule()');
  }
}

/**
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1)}~`;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function stringify(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

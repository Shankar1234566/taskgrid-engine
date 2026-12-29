/**
 * ASCII visualisation of a task graph. Pure string building - no dependencies,
 * deterministic output, safe for terminals and CI logs.
 *
 * ```text
 * build
 * ├─ test
 * │  └─ pack
 * └─ lint
 * ```
 *
 * Because a task can have several parents, it is rendered under each parent;
 * the first expansion is marked and later repeats print `(shown above)` so the
 * output stays linear instead of exploding combinatorially.
 */

import { ValidationError } from './errors.js';

/** Default box-drawing symbols. */
export const DEFAULT_SYMBOLS = Object.freeze({
  tee: '├─ ',
  elbow: '└─ ',
  pipe: '│  ',
  gap: '   ',
  repeat: ' (shown above)',
});

/**
 * Render the graph as an indented tree starting from the roots.
 *
 * @param {import('./graph.js').TaskGraph} graph Validated dependency graph.
 * @param {{symbols?: Partial<typeof DEFAULT_SYMBOLS>, maxDepth?: number}} [options]
 *   `maxDepth` limits how deep the tree expands (default: unlimited).
 * @returns {string} Multi-line text ending with a newline (empty graph -> empty string).
 * @throws {ValidationError} When the argument is not a graph.
 */
export function renderDag(graph, options = {}) {
  if (!graph || typeof graph.taskIds !== 'function' || typeof graph.dependentsOf !== 'function') {
    throw new ValidationError('renderDag expects a TaskGraph', { path: 'graph' });
  }
  const symbols = { ...DEFAULT_SYMBOLS, ...(options.symbols ?? {}) };
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY;
  if (maxDepth < 0) {
    throw new ValidationError('maxDepth must be >= 0', { path: 'maxDepth' });
  }

  const ids = graph.taskIds();
  if (ids.length === 0) return '';

  const roots = ids.filter((id) => graph.dependenciesOf(id).length === 0);
  const lines = [];
  const expanded = new Set();

  const walk = (id, prefix, connector, wasLast, depth) => {
    const repeated = expanded.has(id);
    lines.push(`${prefix}${connector}${id}${repeated ? symbols.repeat : ''}`);
    if (repeated || depth >= maxDepth) return;
    expanded.add(id);
    const children = graph.dependentsOf(id);
    const nextPrefix = prefix + (connector === '' ? '' : wasLast ? symbols.gap : symbols.pipe);
    children.forEach((child, index) => {
      const isLast = index === children.length - 1;
      walk(child, nextPrefix, isLast ? symbols.elbow : symbols.tee, isLast, depth + 1);
    });
  };

  if (roots.length === 0) {
    // Every node has a dependency: the graph is cyclic (executionOrder would
    // throw). Render from the first task so callers still get useful output.
    walk(ids[0], '', '', true, 0);
  } else {
    for (const root of roots) walk(root, '', '', true, 0);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Render the waves of a plan (or any object with a `waves` array) as one line
 * per wave.
 *
 * ```text
 * wave 0 · 2 tasks: build, lint
 * wave 1 · 1 task: test
 * ```
 *
 * @param {{waves: string[][]}} plan Output of `plan.createPlan`, or `{waves}`.
 * @param {{separator?: string}} [options] Separator between ids (default `", "`).
 * @returns {string} Multi-line text ending with a newline (empty waves -> empty string).
 * @throws {TypeError} When `plan.waves` is missing or not an array.
 */
export function renderWaves(plan, options = {}) {
  if (!plan || !Array.isArray(plan.waves)) {
    throw new TypeError('renderWaves expects a plan with a waves array');
  }
  const separator = options.separator ?? ', ';
  const lines = plan.waves.map((wave, index) => {
    const noun = wave.length === 1 ? 'task' : 'tasks';
    return `wave ${index} · ${wave.length} ${noun}: ${wave.join(separator)}`;
  });
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

/** Layout directions accepted by {@link renderDot}. */
export const DOT_RANK_DIRS = Object.freeze(['LR', 'RL', 'TB', 'BT']);

/**
 * Render the graph as Graphviz DOT, ready for `dot -Tsvg pipeline.dot`.
 *
 * ```dot
 * digraph taskgrid {
 *   rankdir=LR; node [shape=box];
 *   "build";
 *   "build" -> "test";
 * }
 * ```
 *
 * @param {import('./graph.js').TaskGraph} graph Validated dependency graph.
 * @param {{name?: string, rankdir?: string, shape?: string}} [options]
 *   `rankdir` must be one of {@link DOT_RANK_DIRS}.
 * @returns {string} DOT source ending with a newline (empty graph -> empty string).
 * @throws {ValidationError} On a bad graph or invalid options.
 */
export function renderDot(graph, options = {}) {
  if (!graph || typeof graph.taskIds !== 'function' || typeof graph.dependenciesOf !== 'function') {
    throw new ValidationError('renderDot expects a TaskGraph', { path: 'graph' });
  }
  const name = options.name ?? 'taskgrid';
  const rankdir = options.rankdir ?? 'LR';
  const shape = options.shape ?? 'box';
  if (!DOT_RANK_DIRS.includes(rankdir)) {
    throw new ValidationError(`rankdir must be one of: ${DOT_RANK_DIRS.join(', ')}`, {
      path: 'rankdir',
    });
  }
  if (typeof name !== 'string' || name === '' || typeof shape !== 'string' || shape === '') {
    throw new ValidationError('name and shape must be non-empty strings', { path: 'name' });
  }

  const ids = graph.taskIds();
  if (ids.length === 0) return '';

  const quote = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const lines = [`digraph ${quote(name)} {`, `  rankdir=${rankdir}; node [shape=${shape}];`];
  for (const id of ids) lines.push(`  ${quote(id)};`);
  for (const id of ids) {
    for (const dep of graph.dependenciesOf(id)) {
      lines.push(`  ${quote(dep)} -> ${quote(id)};`);
    }
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

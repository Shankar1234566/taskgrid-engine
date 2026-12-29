/**
 * Dry-run planner: describes how a graph *would* run without executing
 * anything. Used by the CLI (`taskgrid plan`) and useful for CI checks that
 * want to fail fast on structural problems before spending build minutes.
 *
 * The planner never fabricates timings - it reports structure only
 * (order, waves, depths, critical path).
 */

import { ValidationError } from './errors.js';

/**
 * @typedef {object} SchedulePlan
 * @property {string[]} order Topological execution order.
 * @property {string[][]} waves Tasks grouped by dependency level.
 * @property {string[]} roots Tasks with no dependencies.
 * @property {string[]} leaves Tasks nothing depends on.
 * @property {Record<string, number>} depth Task id -> longest distance from a root.
 * @property {string[]} criticalPath Longest dependency chain, root first.
 * @property {object} counts Structural counters.
 * @property {number} maxDepth Maximum value in `depth`.
 */

/**
 * Compute a plan for `graph`.
 *
 * @param {import('./graph.js').TaskGraph} graph Validated dependency graph.
 * @returns {SchedulePlan}
 * @throws {ValidationError} When the argument is not a graph.
 * @throws {import('./errors.js').CycleError} When the graph has a cycle.
 * @throws {import('./errors.js').MissingDependencyError} On unknown deps.
 */
export function createPlan(graph) {
  if (!graph || typeof graph.executionOrder !== 'function' || typeof graph.waves !== 'function') {
    throw new ValidationError('createPlan expects a TaskGraph', { path: 'graph' });
  }
  const order = graph.executionOrder();
  const waves = graph.waves();

  // Longest-path pass over the topological order; the predecessor that
  // achieved the maximum becomes part of the critical path.
  const depth = new Map();
  const bestParent = new Map();
  for (const id of order) {
    let best = 0;
    let parent = null;
    for (const dep of graph.dependenciesOf(id)) {
      const candidate = (depth.get(dep) ?? 0) + 1;
      if (candidate > best) {
        best = candidate;
        parent = dep;
      }
    }
    depth.set(id, best);
    if (parent !== null) bestParent.set(id, parent);
  }

  let tail;
  let maxDepth = -1;
  for (const id of order) {
    const value = depth.get(id);
    if (value > maxDepth) {
      maxDepth = value;
      tail = id;
    }
  }

  const criticalPath = [];
  for (let current = tail; current !== undefined; current = bestParent.get(current)) {
    criticalPath.unshift(current);
  }

  let edgeCount = 0;
  const roots = [];
  const leaves = [];
  for (const id of order) {
    const dependencies = graph.dependenciesOf(id);
    const dependents = graph.dependentsOf(id);
    edgeCount += dependencies.length;
    if (dependencies.length === 0) roots.push(id);
    if (dependents.length === 0) leaves.push(id);
  }

  return {
    order: [...order],
    waves,
    roots,
    leaves,
    depth: Object.fromEntries(depth),
    criticalPath,
    counts: {
      tasks: order.length,
      edges: edgeCount,
      waves: waves.length,
      roots: roots.length,
      leaves: leaves.length,
    },
    maxDepth: maxDepth < 0 ? 0 : maxDepth,
  };
}

/**
 * Render a plan as human readable text.
 *
 * ```text
 * Schedule plan: 4 tasks, 4 dependencies, 3 waves, max depth 2
 * critical path (3): build > test > pack
 *
 * wave 0 (2 tasks)
 *   build
 *   lint
 * ...
 * ```
 *
 * @param {SchedulePlan} plan Output of {@link createPlan}.
 * @param {{listSeparator?: string, indent?: string}} [options]
 * @returns {string} Multi-line text ending with a newline (empty plan -> short line).
 * @throws {TypeError} When `plan` is not a plan object.
 */
export function formatPlan(plan, options = {}) {
  if (!plan || !Array.isArray(plan.order) || !Array.isArray(plan.waves) || !plan.counts) {
    throw new TypeError('formatPlan expects a plan produced by createPlan()');
  }
  const indent = options.indent ?? '  ';
  const separator = options.listSeparator ?? ', ';

  if (plan.counts.tasks === 0) {
    return 'Schedule plan: empty graph, nothing to run\n';
  }

  const lines = [
    `Schedule plan: ${plan.counts.tasks} tasks, ${plan.counts.edges} dependencies, ` +
      `${plan.counts.waves} waves, max depth ${plan.maxDepth}`,
    `critical path (${plan.criticalPath.length}): ${plan.criticalPath.join(' > ')}`,
    `roots: ${plan.roots.join(separator)} | leaves: ${plan.leaves.join(separator)}`,
    '',
  ];

  plan.waves.forEach((wave, index) => {
    const noun = wave.length === 1 ? 'task' : 'tasks';
    lines.push(`wave ${index} (${wave.length} ${noun})`);
    for (const id of wave) lines.push(`${indent}${id}`);
  });

  return `${lines.join('\n')}\n`;
}

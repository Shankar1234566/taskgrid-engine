import test from 'node:test';
import assert from 'node:assert/strict';

import { renderDag, renderWaves, renderDot, TaskGraph, ValidationError } from '../src/index.js';

function pipelineGraph() {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'build' },
    { id: 'lint' },
    { id: 'test', deps: ['build'] },
    { id: 'pack', deps: ['test', 'lint'] },
  ]);
  return graph;
}

test('renderDag draws a linear chain', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
  ]);
  assert.equal(renderDag(graph), 'a\n└─ b\n   └─ c\n');
});

test('renderDag expands siblings with tee and elbow connectors', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['a'] },
    { id: 'd', deps: ['a'] },
  ]);
  assert.equal(renderDag(graph), 'a\n├─ b\n├─ c\n└─ d\n');
});

test('renderDag marks a diamond member shown twice', () => {
  const text = renderDag(pipelineGraph());
  assert.equal(
    text,
    [
      'build',
      '└─ test',
      '   └─ pack',
      'lint',
      '└─ pack (shown above)',
      '',
    ].join('\n'),
  );
});

test('renderDag renders an empty graph as an empty string', () => {
  assert.equal(renderDag(new TaskGraph()), '');
});

test('renderDag honours maxDepth', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
  ]);
  assert.equal(renderDag(graph, { maxDepth: 1 }), 'a\n└─ b\n');
  assert.equal(renderDag(graph, { maxDepth: 0 }), 'a\n');
});

test('renderDag accepts custom symbols', () => {
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'a' }, { id: 'b', deps: ['a'] }]);
  const text = renderDag(graph, {
    symbols: { elbow: '+- ', repeat: ' (dup)' },
  });
  assert.equal(text, 'a\n+- b\n');
  const graph2 = pipelineGraph();
  assert.match(renderDag(graph2, { symbols: { repeat: ' (dup)' } }), /pack \(dup\)/);
});

test('renderDag does not hang on a cyclic graph', () => {
  const graph = new TaskGraph();
  graph.addTask('a', ['b']);
  graph.addTask('b', ['a']);
  const text = renderDag(graph);
  assert.match(text, /a\n/);
  assert.match(text, /shown above/);
});

test('renderDag rejects bad arguments', () => {
  assert.throws(() => renderDag(null), ValidationError);
  assert.throws(() => renderDag({}), ValidationError);
  assert.throws(() => renderDag(new TaskGraph(), { maxDepth: -1 }), ValidationError);
});

test('renderDag output is deterministic', () => {
  assert.equal(renderDag(pipelineGraph()), renderDag(pipelineGraph()));
});

test('renderWaves renders one line per wave with singular/plural nouns', () => {
  const graph = pipelineGraph();
  const waves = [['build', 'lint'], ['test'], ['pack']];
  const text = renderWaves({ waves });
  assert.equal(
    text,
    'wave 0 · 2 tasks: build, lint\nwave 1 · 1 task: test\nwave 2 · 1 task: pack\n',
  );
  // Uses the real waves from a plan-shaped object.
  assert.match(renderWaves({ waves: graph.waves() }), /wave 0 · 2 tasks: build, lint/);
});

test('renderWaves supports a custom separator and empty waves', () => {
  assert.equal(renderWaves({ waves: [['a', 'b']] }, { separator: ' -> ' }), 'wave 0 · 2 tasks: a -> b\n');
  assert.equal(renderWaves({ waves: [] }), '');
});

test('renderWaves rejects a missing waves array', () => {
  assert.throws(() => renderWaves(null), TypeError);
  assert.throws(() => renderWaves({}), TypeError);
  assert.throws(() => renderWaves({ waves: 'nope' }), TypeError);
});

test('renderDot emits valid DOT for a pipeline', () => {
  const dot = renderDot(pipelineGraph());
  assert.equal(
    dot,
    [
      'digraph "taskgrid" {',
      '  rankdir=LR; node [shape=box];',
      '  "build";',
      '  "lint";',
      '  "test";',
      '  "pack";',
      '  "build" -> "test";',
      '  "test" -> "pack";',
      '  "lint" -> "pack";',
      '}',
      '',
    ].join('\n'),
  );
});

test('renderDot honours name, rankdir and shape', () => {
  const graph = new TaskGraph();
  graph.addTask('a');
  const dot = renderDot(graph, { name: 'release pipeline', rankdir: 'TB', shape: 'ellipse' });
  assert.match(dot, /digraph "release pipeline" \{/);
  assert.match(dot, /rankdir=TB; node \[shape=ellipse\];/);
});

test('renderDot escapes quotes and backslashes in ids', () => {
  const graph = new TaskGraph();
  graph.addTask('weird "id"');
  const dot = renderDot(graph);
  assert.match(dot, /"weird \\"id\\"";/);
});

test('renderDot returns an empty string for an empty graph', () => {
  assert.equal(renderDot(new TaskGraph()), '');
});

test('renderDot rejects bad arguments', () => {
  assert.throws(() => renderDot(null), ValidationError);
  assert.throws(() => renderDot({}), ValidationError);
  assert.throws(() => renderDot(new TaskGraph(), { rankdir: 'up' }), (error) => {
    assert.ok(error instanceof ValidationError);
    assert.match(error.message, /rankdir must be one of/);
    return true;
  });
  assert.throws(() => renderDot(new TaskGraph(), { name: '' }), ValidationError);
});

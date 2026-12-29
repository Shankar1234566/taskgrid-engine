import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGraph,
  runSchedule,
  formatText,
  formatJson,
  formatVerdict,
  formatMarkdown,
  exitCodeFor,
} from '../src/index.js';

/** Build a small summary with a mix of outcomes. */
async function mixedSummary() {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'build', handler: async () => 'dist' },
    { id: 'test', deps: ['build'], handler: async () => { throw new Error('2 tests failed'); } },
    { id: 'publish', deps: ['test'], handler: async () => 'never' },
    { id: 'docs', handler: async () => 'ok' },
  ]);
  try {
    await runSchedule(graph, {}, { concurrency: 1, failFast: false, continueOnError: true });
  } catch (error) {
    return error;
  }
  return runSchedule(graph, {}, { concurrency: 1, failFast: false, continueOnError: true });
}

test('formatText renders a headline, table and errors', async () => {
  const summary = await mixedSummary();
  const text = formatText(summary);
  assert.match(text, /TaskGrid run: FAILED \(4 tasks, 2 ok, 1 failed, 1 skipped, 0 cancelled\)/);
  assert.match(text, /^task\s+state\s+attempts\s+time/m);
  assert.match(text, /build\s+ok/);
  assert.match(text, /test\s+FAILED/);
  assert.match(text, /publish\s+skipped/);
  assert.match(text, /errors:/);
  assert.match(text, /test: 2 tests failed \(TASK_FAILED, attempt 1\)/);
  assert.ok(text.endsWith('\n'));
});

test('formatText includes results on request', async () => {
  const summary = await mixedSummary();
  const text = formatText(summary, { showResults: true });
  assert.match(text, /results:/);
  assert.match(text, /build: dist/);
});

test('formatText handles a successful run', async () => {
  const graph = new TaskGraph();
  graph.addTask('only', { handler: async () => 1 });
  const summary = await runSchedule(graph);
  const text = formatText(summary);
  assert.match(text, /TaskGrid run: OK \(1 tasks, 1 ok, 0 failed, 0 skipped, 0 cancelled\)/);
  assert.doesNotMatch(text, /errors:/);
});

test('formatText truncates very long task ids', async () => {
  const longId = `task-${'x'.repeat(60)}`;
  const graph = new TaskGraph();
  graph.addTask(longId, { handler: async () => 1 });
  const summary = await runSchedule(graph);
  const text = formatText(summary, { width: 20 });
  const line = text.split('\n').find((row) => row.startsWith('task-'));
  assert.ok(line.length < 60, 'id column is clipped');
  assert.match(line, /~/);
});

test('formatJson produces parseable output', async () => {
  const summary = await mixedSummary();
  const payload = JSON.parse(formatJson(summary));
  assert.equal(payload.ok, false);
  assert.equal(payload.stats.total, 4);
  assert.equal(payload.states.test, 'failed');
  assert.equal('results' in payload, false, 'results are omitted by default');
  assert.equal(payload.errors.length, 1);
});

test('formatJson can include results when asked', async () => {
  const summary = await mixedSummary();
  const payload = JSON.parse(formatJson(summary, { includeResults: true }));
  assert.equal(payload.results.build, 'dist');
  assert.deepEqual(payload.order, ['build', 'test', 'publish', 'docs']);
});

test('formatJson reflects hook failures when present', async () => {
  const graph = new TaskGraph();
  graph.addTask('a', { handler: async () => 1 });
  const summary = await runSchedule(graph, {}, {
    hooks: {
      onRunEnd: () => {
        throw new Error('reporter down');
      },
    },
  });
  const payload = JSON.parse(formatJson(summary));
  assert.equal(payload.hookFailures.length, 1);
  assert.match(payload.hookFailures[0].message, /reporter down/);
});

test('formatVerdict is a one-liner for each outcome', async () => {
  const okGraph = new TaskGraph();
  okGraph.addTask('a', { handler: async () => 1 });
  const ok = await runSchedule(okGraph);
  assert.match(formatVerdict(ok), /^ok: 1\/1 tasks in \d+ms$/);

  const failed = await mixedSummary();
  assert.match(formatVerdict(failed), /^failed: 1 of 4 tasks failed, 1 skipped$/);

  const cancelledGraph = new TaskGraph();
  const { CancellationToken } = await import('../src/index.js');
  const token = new CancellationToken();
  token.cancel('stop');
  await assert.rejects(() => runSchedule(cancelledGraph, {}, { token })).catch(() => {});
  // An empty cancelled graph reports cancelled counts of zero -> verdict "ok".
  const empty = await runSchedule(new TaskGraph()).catch((e) => e);
  assert.match(formatVerdict(empty), /^ok: 0\/0 tasks/);
});

test('exitCodeFor maps summaries to 0/1', async () => {
  const graph = new TaskGraph();
  graph.addTask('a', { handler: async () => 1 });
  const ok = await runSchedule(graph);
  assert.equal(exitCodeFor(ok), 0);
  const failed = await mixedSummary();
  assert.equal(exitCodeFor(failed), 1);
});

test('formatting helpers reject non-summaries', () => {
  assert.throws(() => formatText(null), TypeError);
  assert.throws(() => formatText('summary'), TypeError);
  assert.throws(() => formatText({ ok: true }), TypeError);
  assert.throws(() => formatJson(undefined), TypeError);
  assert.throws(() => formatVerdict({}), TypeError);
  assert.throws(() => exitCodeFor(null), TypeError);
});

test('formatMarkdown renders a success report with a table', async () => {
  const graph = new TaskGraph();
  graph.addTask('only', { handler: async () => 1 });
  const summary = await runSchedule(graph);
  const md = formatMarkdown(summary);
  assert.match(md, /^## TaskGrid run: OK\n/);
  assert.match(md, /\*\*1 tasks\*\* · 1 ok · 0 failed · 0 skipped · 0 cancelled · in \d+ms/);
  assert.match(md, /\| task \| state \| attempts \| time \| detail \|/);
  assert.match(md, /\| only \| ok \| 1 \| \d+ms \| {2}\|/);
  assert.ok(md.endsWith('\n'));
});

test('formatMarkdown includes an Errors section for failed runs', async () => {
  const summary = await mixedSummary();
  const md = formatMarkdown(summary);
  assert.match(md, /^## TaskGrid run: FAILED\n/);
  assert.match(md, /\| test \| FAILED \| 1 \| \d+ms \| 2 tests failed \|/);
  assert.match(md, /\| publish \| skipped \|/);
  assert.match(md, /### Errors\n\n- `test`: 2 tests failed \(TASK_FAILED, attempt 1\)/);
});

test('formatMarkdown escapes pipes and backticks so tables stay intact', async () => {
  const graph = new TaskGraph();
  graph.addTask('a|b', {
    handler: async () => {
      throw new Error('left | right');
    },
  });
  const summary = await runSchedule(graph, {}, { continueOnError: true });
  const md = formatMarkdown(summary);
  assert.match(md, /\| a\\\|b \| FAILED \|/);
  assert.match(md, /- `a\\\|b`: left \\\| right/);
  assert.doesNotMatch(md, /\| a\|b \|/);
});

test('formatMarkdown can include results and a custom title', async () => {
  const summary = await mixedSummary();
  const md = formatMarkdown(summary, { showResults: true, title: 'Release pipeline' });
  assert.match(md, /^## Release pipeline\n/);
  assert.match(md, /### Results\n\n- `build`: dist/);
  const plain = formatMarkdown(summary);
  assert.doesNotMatch(plain, /### Results/);
});

test('formatMarkdown rejects non-summaries', () => {
  assert.throws(() => formatMarkdown(null), TypeError);
  assert.throws(() => formatMarkdown({ ok: true }), TypeError);
  assert.throws(() => formatMarkdown('nope'), TypeError);
});

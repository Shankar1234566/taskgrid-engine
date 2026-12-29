import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import {
  CONFIG_VERSION,
  validateScheduleConfig,
  parseScheduleConfig,
  loadScheduleConfig,
  buildGraph,
  runOptionsFromConfig,
  splitHandlerSpec,
  resolveHandlerModules,
  ValidationError,
} from '../src/index.js';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

const minimal = { tasks: [{ id: 'a' }] };

test('validateScheduleConfig accepts a minimal config and fills defaults', () => {
  const result = validateScheduleConfig(minimal);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.config.version, CONFIG_VERSION);
  assert.equal(result.config.name, null);
  assert.deepEqual(result.config.defaults, {});
  assert.equal(result.config.tasks.length, 1);
  assert.equal(result.config.tasks[0].id, 'a');
  assert.deepEqual(result.config.tasks[0].deps, []);
  assert.equal(result.config.tasks[0].handler, null);
  assert.equal(result.config.tasks[0].priority, 0);
  assert.deepEqual(result.warnings, ['task "a" has no handler and will be skipped when the schedule runs']);
});

test('retries accepts a plain number of retries at every level', () => {
  const result = validateScheduleConfig({
    defaults: { retries: 1 },
    tasks: [
      { id: 'a', handler: './a.js' },
      { id: 'b', deps: ['a'], retries: 2, handler: './b.js' },
    ],
  });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  // "retries: 1" means one retry after the first attempt -> 2 attempts total.
  assert.equal(result.config.defaults.retries.maxAttempts, 2);
  assert.equal(result.config.tasks[1].retries.maxAttempts, 3);
  // A task-level object policy still wins over the numeric default.
  const objectForm = validateScheduleConfig({
    defaults: { retries: 1 },
    tasks: [{ id: 'a', retries: { maxAttempts: 5 }, handler: './a.js' }],
  });
  assert.equal(objectForm.config.tasks[0].retries.maxAttempts, 5);

  const bad = validateScheduleConfig({ defaults: { retries: -1 }, tasks: [{ id: 'a' }] });
  assert.equal(bad.ok, false);
  const error = bad.errors.find((e) => e.path === 'defaults.retries');
  assert.ok(error, `expected a defaults.retries error, got ${JSON.stringify(bad.errors)}`);
  assert.match(error.message, /non-negative integer/);
});

test('validateScheduleConfig rejects non-objects', () => {
  for (const value of [null, 'text', 42, [], true]) {
    const result = validateScheduleConfig(value);
    assert.equal(result.ok, false);
    assert.equal(result.config, null);
    assert.match(result.errors[0].message, /must be a JSON object/);
  }
});

test('validateScheduleConfig rejects unknown keys at every level', () => {
  const result = validateScheduleConfig({
    tasks: [{ id: 'a', hndler: './x.js' }],
    concurency: 2,
  });
  assert.equal(result.ok, false);
  const paths = result.errors.map((e) => e.path);
  assert.ok(paths.includes('concurency'));
  assert.ok(paths.includes('tasks[0].hndler'));
  assert.match(result.errors.find((e) => e.path === 'tasks[0].hndler').message, /Supported: id, deps/);

  const badDefault = validateScheduleConfig({ defaults: { paralellism: 2 }, tasks: [{ id: 'a' }] });
  assert.equal(badDefault.ok, false);
  assert.match(badDefault.errors[0].message, /Unknown default "paralellism"/);
});

test('validateScheduleConfig rejects an unsupported version', () => {
  const result = validateScheduleConfig({ version: 99, tasks: [{ id: 'a' }] });
  assert.equal(result.ok, false);
  assert.match(result.errors[0].message, /Unsupported config version 99/);
});

test('validateScheduleConfig rejects empty or non-array tasks', () => {
  assert.match(validateScheduleConfig({ tasks: [] }).errors[0].message, /at least one task/);
  assert.match(validateScheduleConfig({ tasks: { a: {} } }).errors[0].message, /must be an array/);
  assert.match(validateScheduleConfig({}).errors[0].message, /must be an array/);
});

test('validateScheduleConfig collects duplicate ids, self-deps and unknown deps', () => {
  const result = validateScheduleConfig({
    tasks: [
      { id: 'a' },
      { id: 'a' },
      { id: 'b', deps: ['b'] },
      { id: 'c', deps: ['missing'] },
    ],
  });
  assert.equal(result.ok, false);
  const messages = result.errors.map((e) => e.message).join(' | ');
  assert.match(messages, /Duplicate task id "a"/);
  assert.match(messages, /cannot depend on itself/);
  assert.match(messages, /depends on "missing", which is not defined/);
});

test('validateScheduleConfig rejects bad field values with paths', () => {
  const result = validateScheduleConfig({
    defaults: { concurrency: 0, timeoutMs: -1, retries: { maxAttempts: 0 }, failFast: 'yes' },
    tasks: [{ id: 'a', priority: 'high', timeoutMs: 0, handler: 42, meta: [] }],
  });
  assert.equal(result.ok, false);
  const paths = result.errors.map((e) => e.path);
  assert.ok(paths.includes('defaults.concurrency'));
  assert.ok(paths.includes('defaults.timeoutMs'));
  assert.ok(paths.includes('defaults.retries'));
  assert.ok(paths.includes('defaults.failFast'));
  assert.ok(paths.includes('tasks[0].priority'));
  assert.ok(paths.includes('tasks[0].timeoutMs'));
  assert.ok(paths.includes('tasks[0].handler'));
  assert.ok(paths.includes('tasks[0].meta'));
});

test('a normalised config passes validation again (round trip)', () => {
  const first = validateScheduleConfig({
    version: 1,
    name: 'round-trip',
    defaults: { concurrency: 3, retries: { maxAttempts: 2 }, failFast: false },
    tasks: [
      { id: 'a', handler: './h.js#run', priority: 2, timeoutMs: 500, meta: { team: 'x' } },
      { id: 'b', deps: ['a'] },
    ],
  });
  assert.equal(first.ok, true);
  const second = validateScheduleConfig(first.config);
  assert.equal(second.ok, true, JSON.stringify(second.errors));
  assert.deepEqual(second.config, first.config);
});

test('parseScheduleConfig returns config plus warnings', () => {
  const { config, warnings } = parseScheduleConfig(
    JSON.stringify({ name: 'demo', tasks: [{ id: 'a' }, { id: 'b', deps: ['a'], handler: './h.js' }] }),
  );
  assert.equal(config.name, 'demo');
  assert.equal(config.tasks.length, 2);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /task "a" has no handler/);
});

test('parseScheduleConfig throws a single aggregated ValidationError', () => {
  assert.throws(() => parseScheduleConfig('{ not json'), (error) => {
    assert.ok(error instanceof ValidationError);
    assert.match(error.message, /Invalid JSON/);
    return true;
  });
  assert.throws(
    () => parseScheduleConfig(JSON.stringify({ version: 3, tasks: [{ id: '' }] })),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /Invalid schedule config/);
      assert.match(error.message, /version/);
      assert.match(error.message, /tasks\[0\]\.id/);
      assert.ok(Array.isArray(error.context.errors));
      assert.ok(error.context.errors.length >= 2, 'every problem is listed');
      return true;
    },
  );
  assert.throws(() => parseScheduleConfig(123), /expects JSON text/);
});

test('loadScheduleConfig reads a fixture and reports its baseDir', async () => {
  const loaded = await loadScheduleConfig(fixture('pipeline.json'));
  assert.equal(loaded.config.name, 'pipeline');
  assert.equal(loaded.config.tasks.length, 4);
  assert.equal(loaded.warnings.length, 0);
  assert.match(loaded.baseDir, /fixtures$/);
  assert.match(loaded.path, /pipeline\.json$/);
});

test('loadScheduleConfig reports unreadable files as ValidationError', async () => {
  await assert.rejects(() => loadScheduleConfig(fixture('does-not-exist.json')), (error) => {
    assert.ok(error instanceof ValidationError);
    assert.match(error.message, /Cannot read config file/);
    return true;
  });
  await assert.rejects(() => loadScheduleConfig(''), ValidationError);
});

test('splitHandlerSpec splits module and export', () => {
  assert.deepEqual(splitHandlerSpec('./tasks/build.js'), ['./tasks/build.js', 'default']);
  assert.deepEqual(splitHandlerSpec('./tasks/build.js#run'), ['./tasks/build.js', 'run']);
  assert.deepEqual(splitHandlerSpec('./tasks/build.js#'), ['./tasks/build.js', 'default']);
  assert.deepEqual(splitHandlerSpec('C:/mod.js#go'), ['C:/mod.js', 'go']);
});

test('buildGraph wires dependencies and applies the handler map', async () => {
  const { config } = await loadScheduleConfig(fixture('pipeline.json'));
  const { handlers } = await resolveHandlerModules(config, { baseDir: fixture('.') });
  const { graph, warnings } = buildGraph(config, { handlers });
  assert.equal(graph.size, 4);
  assert.deepEqual(graph.executionOrder(), ['build', 'lint', 'test', 'pack']);
  assert.equal(typeof graph.getTask('pack').handler, 'function');
  assert.equal(graph.getTask('build').priority, 0);
  assert.deepEqual(warnings, []);
});

test('buildGraph warns about unresolved handler references', async () => {
  const { config } = await loadScheduleConfig(fixture('pipeline.json'));
  const { graph, warnings } = buildGraph(config);
  assert.equal(graph.size, 4);
  assert.equal(warnings.length, 4);
  assert.match(warnings[0], /references handler ".\/handlers\.mjs#build" that was not resolved/);
});

test('buildGraph rejects an invalid config defensively', () => {
  assert.throws(() => buildGraph({ tasks: [] }), ValidationError);
  assert.throws(() => buildGraph(null), ValidationError);
});

test('runOptionsFromConfig maps defaults and lets overrides win', async () => {
  const { config } = await loadScheduleConfig(fixture('pipeline.json'));
  const options = runOptionsFromConfig(config);
  assert.equal(options.concurrency, 2);
  assert.equal('defaultTimeoutMs' in options, false);

  const overridden = runOptionsFromConfig(config, { concurrency: 8, failFast: false });
  assert.equal(overridden.concurrency, 8);
  assert.equal(overridden.failFast, false);

  const full = runOptionsFromConfig({
    defaults: { timeoutMs: 1000, retries: { maxAttempts: 3 }, continueOnError: true, requireHandlers: true },
  });
  assert.equal(full.defaultTimeoutMs, 1000);
  assert.equal(full.defaultRetries.maxAttempts, 3);
  assert.equal(full.continueOnError, true);
  assert.equal(full.requireHandlers, true);
});

test('resolveHandlerModules imports fixture modules', async () => {
  const { config } = await loadScheduleConfig(fixture('pipeline.json'));
  const { handlers, missing } = await resolveHandlerModules(config, { baseDir: fixture('.') });
  assert.deepEqual(missing, []);
  assert.equal(Object.keys(handlers).length, 4);
  assert.equal(typeof handlers.build, 'function');
  const value = await handlers.test({ results: { build: { artifacts: 2 } } });
  assert.equal(value, 'tested 2 artifacts');
});

test('resolveHandlerModules lists tasks with no handler at all', async () => {
  const { config } = await loadScheduleConfig(fixture('no-handlers.json'));
  const { handlers, missing } = await resolveHandlerModules(config, { baseDir: fixture('.') });
  assert.deepEqual(missing, ['solo']);
  assert.equal(typeof handlers['with-handler'], 'function');
});

test('resolveHandlerModules reports missing modules and missing exports', async () => {
  const { config: badExport } = await loadScheduleConfig(fixture('bad-export.json'));
  await assert.rejects(
    () => resolveHandlerModules(badExport, { baseDir: fixture('.') }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /export "doesNotExist"/);
      assert.match(error.message, /expected a function/);
      return true;
    },
  );

  const { config } = parseScheduleConfig(
    JSON.stringify({ tasks: [{ id: 'x', handler: './nope.mjs' }] }),
  );
  await assert.rejects(
    () => resolveHandlerModules(config, { baseDir: fixture('.') }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.match(error.message, /Cannot load handler module/);
      assert.match(error.message, /for task "x"/);
      return true;
    },
  );
});

test('resolveHandlerModules honours pre-supplied handlers', async () => {
  const { config } = await loadScheduleConfig(fixture('pipeline.json'));
  const supplied = { build: async () => 'injected' };
  const { handlers } = await resolveHandlerModules(config, {
    baseDir: fixture('.'),
    handlers: supplied,
  });
  assert.equal(handlers.build, supplied.build);
  // The remaining tasks are still imported.
  assert.equal(typeof handlers.lint, 'function');
});

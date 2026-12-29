import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import {
  runCli as main,
  parseCliArgs,
  USAGE,
  EXIT_OK,
  EXIT_RUN_FAILED,
  EXIT_USAGE,
  VERSION,
  CancellationToken,
} from '../src/index.js';

const fixtureDir = fileURLToPath(new URL('./fixtures/', import.meta.url));
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** Run the CLI in-process and capture both streams. */
async function run(argv, io = {}) {
  const stdout = [];
  const stderr = [];
  const code = await main(argv, {
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
    cwd: fixtureDir,
    ...io,
  });
  return { code, out: stdout.join(''), err: stderr.join('') };
}

test('parseCliArgs understands commands, targets and flags', () => {
  const args = parseCliArgs(['run', 'cfg.json', '-c', '4', '--json', '--no-fail-fast']);
  assert.equal(args.command, 'run');
  assert.equal(args.target, 'cfg.json');
  assert.equal(args.flags.concurrency, '4');
  assert.equal(args.flags.json, true);
  assert.equal(args.flags.failFast, false);
  assert.deepEqual(args.errors, []);

  const inline = parseCliArgs(['plan', 'x.json', '--concurrency=8', '--timeout=250']);
  assert.equal(inline.flags.concurrency, '8');
  assert.equal(inline.flags.timeout, '250');
});

test('parseCliArgs records unknown options, missing values and extra args', () => {
  assert.deepEqual(parseCliArgs(['--bogus']).errors, ['Unknown option "--bogus"']);
  assert.deepEqual(parseCliArgs(['run', 'x.json', '-c']).errors, ['Option "-c" requires a value']);
  assert.deepEqual(parseCliArgs(['run', 'a.json', 'b.json']).errors, ['Unexpected argument "b.json"']);
  const help = parseCliArgs(['help']);
  assert.equal(help.command, 'help');
  assert.equal(parseCliArgs(['-h']).flags.help, true);
  assert.equal(parseCliArgs(['--version']).flags.version, true);
});

test('--help prints usage and exits 0', async () => {
  const { code, out, err } = await run(['--help']);
  assert.equal(code, EXIT_OK);
  assert.equal(out, USAGE);
  assert.equal(err, '');
  const viaCommand = await run(['help']);
  assert.equal(viaCommand.code, EXIT_OK);
  assert.match(viaCommand.out, /Usage:/);
});

test('--version prints the version and exits 0', async () => {
  const { code, out } = await run(['--version']);
  assert.equal(code, EXIT_OK);
  assert.equal(out, `${VERSION}\n`);
});

test('missing or bad usage exits 2 with a pointer to help', async () => {
  const noCommand = await run([]);
  assert.equal(noCommand.code, EXIT_USAGE);
  assert.match(noCommand.err, /missing command/);
  assert.match(noCommand.err, /taskgrid help/);

  const unknown = await run(['frobnicate']);
  assert.equal(unknown.code, EXIT_USAGE);
  assert.match(unknown.err, /unknown command "frobnicate"/);

  const noConfig = await run(['run']);
  assert.equal(noConfig.code, EXIT_USAGE);
  assert.match(noConfig.err, /missing config file for "run"/);

  const badFlag = await run(['plan', 'x.json', '--nope']);
  assert.equal(badFlag.code, EXIT_USAGE);
  assert.match(badFlag.err, /Unknown option "--nope"/);
});

test('validate accepts a good config and reports what it checked', async () => {
  const { code, out, err } = await run(['validate', 'pipeline.json']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /ok: 4 handler module\(s\) resolved/);
  assert.match(out, /ok: graph ok: 4 task\(s\)/);
  assert.match(out, /config is valid: 4 task\(s\) for "pipeline"/);
  assert.equal(err, '');
});

test('validate --no-resolve skips module imports', async () => {
  const { code, out } = await run(['validate', 'pipeline.json', '--no-resolve']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /handler modules not resolved/);
  assert.doesNotMatch(out, /handler module\(s\) resolved/);
});

test('validate reports every problem in an invalid config and exits 2', async () => {
  const { code, out, err } = await run(['validate', 'invalid.json']);
  assert.equal(code, EXIT_USAGE);
  assert.match(err, /error: Invalid schedule config/);
  assert.match(err, /Unsupported config version 99/);
  assert.match(err, /Unknown config key "extra"/);
  assert.match(err, /Duplicate task id "a"/);
  assert.equal(out, '');
});

test('validate fails when a handler export does not exist', async () => {
  const { code, err } = await run(['validate', 'bad-export.json']);
  assert.equal(code, EXIT_USAGE);
  assert.match(err, /export "doesNotExist"/);
});

test('validate surfaces warnings for handler-less tasks', async () => {
  const { code, out } = await run(['validate', 'no-handlers.json']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /will be skipped/);
  assert.match(out, /tasks without handlers \(will be skipped\): solo/);
});

test('plan prints the dry-run plan without running anything', async () => {
  const { code, out } = await run(['plan', 'pipeline.json']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /Schedule plan: 4 tasks, 3 dependencies, 3 waves, max depth 2/);
  assert.match(out, /critical path \(3\): build > test > pack/);
  assert.match(out, /wave 0 \(2 tasks\)\n {2}build\n {2}lint/);
  assert.doesNotMatch(out, /TaskGrid run/);
});

test('plan --json emits a parseable plan', async () => {
  const { code, out } = await run(['plan', 'pipeline.json', '--json']);
  assert.equal(code, EXIT_OK);
  const plan = JSON.parse(out);
  assert.equal(plan.counts.tasks, 4);
  assert.deepEqual(plan.criticalPath, ['build', 'test', 'pack']);
  assert.deepEqual(plan.waves[0], ['build', 'lint']);
});

test('plan prints warnings for unresolved handlers', async () => {
  const { code, out } = await run(['plan', 'no-handlers.json']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /warning: task "solo" has no handler/);
});

test('inspect shows structure, waves and the ASCII tree', async () => {
  const { code, out } = await run(['inspect', 'pipeline.json']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /Schedule plan: 4 tasks/);
  assert.match(out, /wave 0 · 2 tasks: build, lint/);
  assert.match(out, /dependency tree:\nbuild\n/);
  assert.match(out, /lint\n└─ pack \(shown above\)/);
});

test('inspect --json includes the rendered dag', async () => {
  const { code, out } = await run(['inspect', 'pipeline.json', '--json']);
  assert.equal(code, EXIT_OK);
  const payload = JSON.parse(out);
  assert.equal(payload.counts.tasks, 4);
  assert.match(payload.dag, /build\n/);
});

test('run executes the pipeline and prints the run report', async () => {
  const { code, out, err } = await run(['run', 'pipeline.json']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /TaskGrid run: OK \(4 tasks, 4 ok, 0 failed, 0 skipped, 0 cancelled\)/);
  assert.match(out, /pack\s+ok/);
  assert.match(out, /packed: tested 2 artifacts \/ lint clean/);
  assert.equal(err, '');
});

test('run --json emits a parseable summary with results', async () => {
  const { code, out } = await run(['run', 'pipeline.json', '--json']);
  assert.equal(code, EXIT_OK);
  const summary = JSON.parse(out);
  assert.equal(summary.ok, true);
  assert.equal(summary.results.pack, 'packed: tested 2 artifacts / lint clean');
});

test('run exits 1 when tasks fail and still prints the report', async () => {
  const { code, out } = await run(['run', 'failing.json']);
  assert.equal(code, EXIT_RUN_FAILED);
  assert.match(out, /TaskGrid run: FAILED/);
  assert.match(out, /boom\s+FAILED/);
  assert.match(out, /intentional fixture failure/);
  assert.match(out, /after\s+skipped/);
});

test('run continues past failures with --continue-on-error (still exit 1)', async () => {
  const { code, out } = await run(['run', 'failing.json', '--continue-on-error', '--no-fail-fast']);
  assert.equal(code, EXIT_RUN_FAILED);
  assert.match(out, /TaskGrid run: FAILED/);
});

test('run skips tasks without handlers and still succeeds', async () => {
  const { code, out } = await run(['run', 'no-handlers.json']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /warning: tasks without handlers \(will be skipped\): solo/);
  assert.match(out, /solo\s+skipped/);
  assert.match(out, /TaskGrid run: OK \(2 tasks, 1 ok, 0 failed, 1 skipped, 0 cancelled\)/);
});

test('run rejects an invalid config with exit 2', async () => {
  const { code, err } = await run(['run', 'invalid.json']);
  assert.equal(code, EXIT_USAGE);
  assert.match(err, /error: Invalid schedule config/);
});

test('run fails with exit 2 when a handler module is missing', async () => {
  const { code, err } = await run(['run', 'bad-export.json']);
  assert.equal(code, EXIT_USAGE);
  assert.match(err, /export "doesNotExist"/);
});

test('run rejects a missing config file with exit 2', async () => {
  const { code, err } = await run(['run', 'no-such-file.json']);
  assert.equal(code, EXIT_USAGE);
  assert.match(err, /Cannot read config file/);
});

test('CLI flags override config defaults', async () => {
  const { code, out } = await run(['run', 'pipeline.json', '--concurrency', '1']);
  assert.equal(code, EXIT_OK);
  assert.match(out, /TaskGrid run: OK/);
  // The plan is unaffected by concurrency flags.
  const plan = await run(['plan', 'pipeline.json', '--concurrency', '9']);
  assert.equal(plan.code, EXIT_OK);
});

test('the config can be read from stdin with "-"', async () => {
  const text = JSON.stringify({
    version: 1,
    tasks: [
      { id: 'a', handler: './handlers.mjs#build' },
      { id: 'b', deps: ['a'], handler: './handlers.mjs#lint' },
    ],
  });
  const { code, out } = await run(['run', '-', '--json'], { stdinText: text });
  assert.equal(code, EXIT_OK);
  const summary = JSON.parse(out);
  assert.equal(summary.ok, true);
  assert.deepEqual(summary.order, ['a', 'b']);
});

test('stdin without piped data is a usage error', async () => {
  const { code, err } = await run(['run', '-']);
  assert.equal(code, EXIT_USAGE);
  assert.match(err, /requires piped input/);
});

test('an unknown top-level command argument is rejected', async () => {
  const { code, err } = await run(['plan', 'pipeline.json', 'extra']);
  assert.equal(code, EXIT_USAGE);
  assert.match(err, /Unexpected argument "extra"/);
});

test('an injected cancellation token turns a run into a graceful cancel', async () => {
  // This is what bin/taskgrid.js wires to Ctrl-C: the run stops, a partial
  // report is printed and the exit code is 1.
  const token = new CancellationToken();
  token.cancel('user pressed ctrl-c');
  const { code, out } = await run(['run', 'pipeline.json'], { token });
  assert.equal(code, EXIT_RUN_FAILED);
  assert.match(out, /TaskGrid run: CANCELLED/);
  assert.match(out, /user pressed ctrl-c/);
  assert.match(out, /4 cancelled\)/);
});

test('a live injected token lets the run complete', async () => {
  const token = new CancellationToken();
  const { code, out } = await run(['run', 'pipeline.json'], { token });
  assert.equal(code, EXIT_OK);
  assert.match(out, /TaskGrid run: OK/);
});

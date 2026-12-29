import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLogger,
  createNullLogger,
  createMemoryLogger,
  resolveLevel,
  LogLevel,
  LEVEL_NAMES,
} from '../src/index.js';

test('levels are ordered and names are stable', () => {
  assert.ok(LogLevel.TRACE < LogLevel.DEBUG);
  assert.ok(LogLevel.DEBUG < LogLevel.INFO);
  assert.ok(LogLevel.INFO < LogLevel.WARN);
  assert.ok(LogLevel.WARN < LogLevel.ERROR);
  assert.ok(LogLevel.ERROR < LogLevel.SILENT);
  assert.deepEqual([...LEVEL_NAMES], ['trace', 'debug', 'info', 'warn', 'error', 'silent']);
});

test('resolveLevel maps names and numbers, and rejects unknown names', () => {
  assert.equal(resolveLevel('info'), LogLevel.INFO);
  assert.equal(resolveLevel('WARN'), LogLevel.WARN);
  assert.equal(resolveLevel('silent'), LogLevel.SILENT);
  assert.equal(resolveLevel(LogLevel.ERROR), LogLevel.ERROR);
  assert.throws(() => resolveLevel('chatty'), /Unknown log level/);
  assert.throws(() => resolveLevel(null), /Unknown log level/);
});

test('records below the threshold are dropped', () => {
  const records = [];
  const logger = createLogger({ level: 'warn', sink: (record) => records.push(record) });
  logger.trace('t');
  logger.debug('d');
  logger.info('i');
  logger.warn('w');
  logger.error('e');
  assert.deepEqual(records.map((record) => record.level), ['warn', 'error']);
});

test('records carry an ISO timestamp, message and bindings', () => {
  const records = [];
  const logger = createLogger({
    level: 'info',
    bindings: { component: 'runner' },
    sink: (record) => records.push(record),
    now: () => Date.parse('2026-01-02T03:04:05.000Z'),
  });
  logger.info('hello', { taskId: 'a' });
  assert.equal(records.length, 1);
  assert.equal(records[0].time, '2026-01-02T03:04:05.000Z');
  assert.equal(records[0].level, 'info');
  assert.equal(records[0].msg, 'hello');
  assert.equal(records[0].component, 'runner');
  assert.equal(records[0].taskId, 'a');
});

test('child loggers merge bindings and share the sink', () => {
  const records = [];
  const logger = createLogger({
    level: 'debug',
    bindings: { run: 7 },
    sink: (record) => records.push(record),
  });
  const child = logger.child({ taskId: 'alpha' });
  child.debug('working');
  logger.debug('parent too');
  assert.equal(records.length, 2);
  assert.equal(records[0].run, 7);
  assert.equal(records[0].taskId, 'alpha');
  assert.equal(records[1].taskId, undefined);
  assert.equal(logger.child({ taskId: 'alpha' }), child, 'children are cached');
});

test('a null logger discards everything', () => {
  const logger = createNullLogger();
  assert.doesNotThrow(() => {
    logger.trace('x');
    logger.info('y');
    logger.error('z');
  });
});

test('a broken sink never breaks the caller', () => {
  const logger = createLogger({
    level: 'trace',
    sink: () => {
      throw new Error('disk full');
    },
  });
  assert.doesNotThrow(() => logger.error('still fine'));
});

test('memory logger collects records for assertions', () => {
  const { logger, records } = createMemoryLogger();
  logger.info('one');
  logger.warn('two', { code: 42 });
  assert.equal(records.length, 2);
  assert.equal(records[1].code, 42);
});

test('isLevelEnabled reports against the configured threshold', () => {
  const logger = createLogger({ level: 'info', sink: () => {} });
  assert.equal(logger.isLevelEnabled('error'), true);
  assert.equal(logger.isLevelEnabled('info'), true);
  assert.equal(logger.isLevelEnabled('debug'), false);
  assert.equal(logger.level, LogLevel.INFO);
});

test('numeric levels are accepted', () => {
  const records = [];
  const logger = createLogger({ level: LogLevel.WARN, sink: (record) => records.push(record) });
  logger.info('dropped');
  logger.error('kept');
  assert.deepEqual(records.map((record) => record.level), ['error']);
});

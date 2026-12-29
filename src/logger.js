/**
 * Structured logging.
 *
 * A minimal, dependency-free logger with levels, named child loggers and
 * pluggable sinks.  The default sink writes JSON lines to stderr so the CLI
 * output (stdout) stays machine readable while diagnostics remain available.
 *
 * Log records are plain objects: `{ time, level, msg, ...fields }`.
 */

/** Severity levels, ordered. */
export const LogLevel = Object.freeze({
  TRACE: 10,
  DEBUG: 20,
  INFO: 30,
  WARN: 40,
  ERROR: 50,
  SILENT: 100,
});

/** Level names usable in configuration. */
export const LEVEL_NAMES = Object.freeze(['trace', 'debug', 'info', 'warn', 'error', 'silent']);

/**
 * @typedef {object} Logger
 * @property {(msg: string, fields?: object) => void} trace
 * @property {(msg: string, fields?: object) => void} debug
 * @property {(msg: string, fields?: object) => void} info
 * @property {(msg: string, fields?: object) => void} warn
 * @property {(msg: string, fields?: object) => void} error
 * @property {(bindings: object) => Logger} child
 * @property {number} level
 */

/**
 * Create a logger.
 *
 * @param {object} [options]
 * @param {'trace'|'debug'|'info'|'warn'|'error'|'silent'} [options.level='info']
 * @param {(record: object) => void} [options.sink] Receives each record.
 * @param {object} [options.bindings] Fields added to every record.
 * @param {() => number} [options.now] Clock (injectable for tests).
 * @returns {Logger}
 */
export function createLogger(options = {}) {
  const { level = 'info', bindings = {}, now = () => Date.now() } = options;
  const sink =
    options.sink ??
    ((record) => {
      process.stderr.write(`${JSON.stringify(record)}\n`);
    });

  const threshold = resolveLevel(level);
  const loggers = new Map();

  function write(recordLevel, msg, fields) {
    if (recordLevel < threshold) return;
    const record = {
      time: new Date(now()).toISOString(),
      level: levelName(recordLevel),
      msg: String(msg),
      ...bindings,
      ...(fields ?? {}),
    };
    try {
      sink(record);
    } catch {
      // A broken sink must never break the run.
    }
  }

  const logger = {
    level: threshold,
    trace: (msg, fields) => write(LogLevel.TRACE, msg, fields),
    debug: (msg, fields) => write(LogLevel.DEBUG, msg, fields),
    info: (msg, fields) => write(LogLevel.INFO, msg, fields),
    warn: (msg, fields) => write(LogLevel.WARN, msg, fields),
    error: (msg, fields) => write(LogLevel.ERROR, msg, fields),
    child(extraBindings = {}) {
      const key = JSON.stringify(extraBindings);
      if (!loggers.has(key)) {
        loggers.set(key, createLogger({ ...options, level: levelName(threshold), bindings: { ...bindings, ...extraBindings } }));
      }
      return loggers.get(key);
    },
    isLevelEnabled(name) {
      return resolveLevel(name) >= threshold;
    },
  };
  return logger;
}

/**
 * A logger that discards everything (useful in tests).
 *
 * @returns {Logger}
 */
export function createNullLogger() {
  return createLogger({ level: 'silent', sink: () => {} });
}

/**
 * Collect log records in memory (useful in tests).
 *
 * @param {object} [options]
 * @returns {{logger: Logger, records: object[]}}
 */
export function createMemoryLogger(options = {}) {
  const records = [];
  const logger = createLogger({ level: 'trace', sink: (record) => records.push(record), ...options });
  return { logger, records };
}

/**
 * @param {string|number} name
 * @returns {number}
 * @throws {Error} On an unknown level name.
 */
export function resolveLevel(name) {
  if (typeof name === 'number') return name;
  const key = String(name).toLowerCase();
  if (LEVEL_NAMES.includes(key)) return LogLevel[key.toUpperCase()];
  throw new Error(`Unknown log level "${name}". Use one of: ${LEVEL_NAMES.join(', ')}`);
}

/**
 * @param {number} value
 * @returns {string}
 */
function levelName(value) {
  for (const name of LEVEL_NAMES) {
    if (LogLevel[name.toUpperCase()] === value) return name;
  }
  return String(value);
}

import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppLogger, StructuredLogEntry } from './app-logger';
import { RequestContext } from '../context/request-context';

describe('AppLogger', () => {
  const testDir = path.resolve(__dirname, '../../../test-logs');
  const testLogFile = path.join(testDir, 'test-app.log.json');

  beforeEach(() => {
    if (fs.existsSync(testLogFile)) {
      fs.unlinkSync(testLogFile);
    }
    AppLogger.setLogFilePath(testLogFile);
  });

  afterEach(() => {
    AppLogger.setLogFilePath(null);
    if (fs.existsSync(testLogFile)) {
      fs.unlinkSync(testLogFile);
    }
    if (fs.existsSync(testDir)) {
      try {
        fs.rmdirSync(testDir);
      } catch {
        // ignore if not empty
      }
    }
  });

  it('should initialize and resolve log file path', () => {
    expect(AppLogger.getLogFilePath()).toBe(testLogFile);
  });

  it('should append structured JSON lines to the configured log file', () => {
    const logger = new AppLogger('TestService');

    logger.log('Hello world message');

    expect(fs.existsSync(testLogFile)).toBe(true);
    const content = fs.readFileSync(testLogFile, 'utf8').trim();
    const lines = content.split('\n');
    expect(lines).toHaveLength(1);

    const entry = JSON.parse(lines[0]) as StructuredLogEntry;
    expect(entry).toMatchObject({
      level: 'log',
      context: 'TestService',
      message: 'Hello world message',
      traceId: null,
    });
    expect(entry.pid).toBe(process.pid);
    expect(entry.timestamp).toBeDefined();
    expect(new Date(entry.timestamp).toISOString()).toBe(entry.timestamp);
  });

  it('should capture traceId from RequestContext in the JSON record', () => {
    const logger = new AppLogger('WorkerService');

    RequestContext.run('test-trace-999', () => {
      logger.warn('Warning inside trace context');
    });

    const content = fs.readFileSync(testLogFile, 'utf8').trim();
    const entry = JSON.parse(content) as StructuredLogEntry;

    expect(entry.level).toBe('warn');
    expect(entry.context).toBe('WorkerService');
    expect(entry.message).toBe('Warning inside trace context');
    expect(entry.traceId).toBe('test-trace-999');
  });

  it('should capture stack traces in error logs', () => {
    const logger = new AppLogger('ErrorContext');

    logger.error('Database connection failed', 'Error: connection timed out\n  at db.connect()');

    const content = fs.readFileSync(testLogFile, 'utf8').trim();
    const entry = JSON.parse(content) as StructuredLogEntry;

    expect(entry.level).toBe('error');
    expect(entry.message).toBe('Database connection failed');
    expect(entry.stack).toContain('Error: connection timed out');
  });

  it('should capture Error instances passed as the first parameter', () => {
    const logger = new AppLogger('ErrorContext');
    const err = new Error('Socket closed unexpectedly');

    logger.error(err);

    const content = fs.readFileSync(testLogFile, 'utf8').trim();
    const entry = JSON.parse(content) as StructuredLogEntry;

    expect(entry.level).toBe('error');
    expect(entry.message).toBe('Socket closed unexpectedly');
    expect(entry.stack).toContain('Socket closed unexpectedly');
  });

  it('should serialize object messages into JSON string in message field', () => {
    const logger = new AppLogger('PayloadContext');

    logger.debug({ status: 'ok', processed: 42 });

    const content = fs.readFileSync(testLogFile, 'utf8').trim();
    const entry = JSON.parse(content) as StructuredLogEntry;

    expect(entry.level).toBe('debug');
    expect(entry.message).toBe(JSON.stringify({ status: 'ok', processed: 42 }));
  });

  it('should not write to file if logFilePath is set to null', () => {
    AppLogger.setLogFilePath(null);
    const logger = new AppLogger('DisabledFileLogger');

    logger.log('This will not be written to disk');

    expect(fs.existsSync(testLogFile)).toBe(false);
  });

  it('should redact sensitive credentials and tokens in structured log output', () => {
    const logger = new AppLogger('SecurityContext');

    logger.log({
      action: 'login_attempt',
      email: 'user@example.com',
      password: 'MySecretPassword123!',
      token:
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHclp_k0ne_t9s0X_W8iY32G2fIs',
    });

    const content = fs.readFileSync(testLogFile, 'utf8').trim();
    const entry = JSON.parse(content) as StructuredLogEntry;

    expect(entry.message).toContain('"password":"[REDACTED]"');
    expect(entry.message).toContain('"token":"[REDACTED]"');
    expect(entry.message).not.toContain('MySecretPassword123!');
  });
});

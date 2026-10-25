import { ConsoleLogger, Injectable, LogLevel, Scope } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { RequestContext } from '../context/request-context';
import { DataRedactor } from './data-redactor';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  context: string;
  traceId: string | null;
  message: string;
  pid: number;
  stack?: string;
}

/**
 * AppLogger — custom NestJS logger that:
 * 1. Automatically enriches console messages with the active RequestContext traceId.
 * 2. Scans and redacts sensitive data (passwords, JWTs, API keys, credentials) before printing or writing.
 * 3. Appends structured JSON log records to a configured file (default: logs/app.log.json)
 *    similar to Laravel / modern production structured logging.
 */
@Injectable({ scope: Scope.TRANSIENT })
export class AppLogger extends ConsoleLogger {
  private static logFilePath: string | null = null;

  /**
   * Configures the destination file path for structured JSON logs.
   * Creates parent directories automatically if they do not exist.
   */
  static setLogFilePath(filePath: string | null): void {
    if (!filePath) {
      this.logFilePath = null;
      return;
    }

    try {
      let resolved = filePath;
      if (!path.isAbsolute(filePath)) {
        let current = process.cwd();
        let foundRoot: string | null = null;
        for (let i = 0; i < 4; i++) {
          if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
            foundRoot = current;
            break;
          }
          const parent = path.dirname(current);
          if (parent === current) break;
          current = parent;
        }
        resolved = path.resolve(foundRoot ?? process.cwd(), filePath);
      } else {
        resolved = path.resolve(filePath);
      }

      const dir = path.dirname(resolved);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      this.logFilePath = resolved;
    } catch {
      // In case directory creation fails (e.g. read-only fs), continue without crashing
      this.logFilePath = null;
    }
  }

  static getLogFilePath(): string | null {
    return this.logFilePath;
  }

  protected formatMessage(
    logLevel: LogLevel,
    message: unknown,
    pidMessage: string,
    formattedLogLevel: string,
    contextMessage: string,
    timestampDiff: string,
  ): string {
    const traceId = RequestContext.getTraceId();
    const tracePrefix = traceId ? `[${traceId}] ` : '';
    const redactedMessage = DataRedactor.redact(message);

    return super.formatMessage(
      logLevel,
      redactedMessage,
      pidMessage,
      formattedLogLevel,
      `${tracePrefix}${contextMessage}`,
      timestampDiff,
    );
  }

  private pendingErrorStack?: string;

  protected printMessages(
    messages: unknown[],
    context = '',
    logLevel: LogLevel = 'log',
    writeStreamType?: 'stdout' | 'stderr',
  ): void {
    const redactedMessages = messages.map((m) => DataRedactor.redact(m));
    const redactedStack = this.pendingErrorStack
      ? DataRedactor.redactString(this.pendingErrorStack)
      : undefined;

    super.printMessages(redactedMessages, context, logLevel, writeStreamType);
    this.writeJsonLog(redactedMessages, context, logLevel, redactedStack);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    if (message instanceof Error && !optionalParams.some((p) => typeof p === 'string')) {
      this.pendingErrorStack = message.stack;
    } else if (optionalParams.length > 0 && typeof optionalParams[0] === 'string') {
      this.pendingErrorStack = optionalParams[0];
    }

    try {
      super.error(message, ...optionalParams);
    } finally {
      this.pendingErrorStack = undefined;
    }
  }

  private writeJsonLog(
    messages: unknown[],
    context = '',
    logLevel: LogLevel = 'log',
    stack?: string,
  ): void {
    const targetFile = AppLogger.logFilePath;
    if (!targetFile) {
      return;
    }

    const traceId = RequestContext.getTraceId() || null;
    const resolvedContext = context || this.context || 'Application';
    const timestamp = new Date().toISOString();

    for (const msg of messages) {
      const isError = msg instanceof Error;
      const rawText = isError
        ? msg.message
        : typeof msg === 'object'
          ? JSON.stringify(DataRedactor.redact(msg))
          : String(msg);
      const messageText = DataRedactor.redactString(rawText);
      const resolvedStack = stack ?? (isError ? msg.stack : undefined);
      const sanitizedStack = resolvedStack ? DataRedactor.redactString(resolvedStack) : undefined;

      const entry: StructuredLogEntry = {
        timestamp,
        level: logLevel,
        context: resolvedContext,
        traceId,
        message: messageText,
        pid: process.pid,
        ...(sanitizedStack ? { stack: sanitizedStack } : {}),
      };

      try {
        fs.appendFileSync(targetFile, JSON.stringify(entry) + '\n', 'utf8');
      } catch {
        // Fail silently so file I/O errors never crash logging
      }
    }
  }
}

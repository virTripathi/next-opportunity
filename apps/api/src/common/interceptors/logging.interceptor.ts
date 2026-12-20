import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Request, Response } from 'express';
import { DataRedactor } from '../logger/data-redactor';

/**
 * LoggingInterceptor — logs all incoming HTTP requests (with sanitized payloads, query params,
 * and multipart upload metadata) and their completion/error with duration in milliseconds.
 */
const BODY_PII_KEYS = new Set([
  'email',
  'workemail',
  'content',
  'extractedtext',
  'mobilephone',
  'homephone',
  'phone',
  'addressline1',
  'addressline2',
  'postalcode',
  'eeopreferences',
  'eeoencrypted',
]);

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const httpContext = context.switchToHttp();
    const req = httpContext.getRequest<Request>();
    const res = httpContext.getResponse<Response>();

    const { method, originalUrl, url } = req;
    const targetUrl = DataRedactor.redactUrl(originalUrl || url || '/');
    const startMs = Date.now();

    const payloadLog = req.path?.startsWith('/internal/mail-events/')
      ? ''
      : this.formatPayload(req);
    this.logger.log(`--> [${method} ${targetUrl}] received${payloadLog}`);

    return next.handle().pipe(
      tap({
        next: () => {
          const duration = Date.now() - startMs;
          const statusCode = res.statusCode || 200;
          this.logger.log(`<-- [${method} ${targetUrl}] ${statusCode} +${duration}ms`);
        },
        error: (err: unknown) => {
          const duration = Date.now() - startMs;
          const status =
            err instanceof HttpException ? err.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
          const msg = err instanceof Error ? err.message : String(err);
          const sanitizedMsg = DataRedactor.redactString(msg);
          this.logger.error(
            `<-- [${method} ${targetUrl}] ${status} +${duration}ms - ${sanitizedMsg}`,
          );
        },
      }),
    );
  }

  private formatPayload(req: Request): string {
    const parts: string[] = [];

    // 1. Query parameters
    if (req.query && typeof req.query === 'object' && Object.keys(req.query).length > 0) {
      const sanitizedQuery = DataRedactor.redact(req.query);
      parts.push(`Query: ${JSON.stringify(sanitizedQuery)}`);
    }

    // 2. Multipart file uploads
    const reqAny = req as unknown as Record<string, unknown>;
    if (reqAny.file && typeof reqAny.file === 'object') {
      const f = reqAny.file as { originalname?: string; size?: number; mimetype?: string };
      parts.push(
        `File: [${f.originalname || 'file'}, ${f.size ?? 0} bytes, ${f.mimetype || 'unknown'}]`,
      );
    } else if (Array.isArray(reqAny.files) && reqAny.files.length > 0) {
      const fileSummaries = (reqAny.files as Array<{ originalname?: string; size?: number }>).map(
        (f) => `${f.originalname || 'file'} (${f.size ?? 0}B)`,
      );
      parts.push(`Files: [${fileSummaries.join(', ')}]`);
    }

    // 3. Body
    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
      const sanitizedBody = this.sanitizeAndSummarizeBody(req.body as Record<string, unknown>);
      const serialized = JSON.stringify(sanitizedBody);
      const capped =
        serialized.length > 2048 ? `${serialized.slice(0, 2048)}... [truncated]` : serialized;
      parts.push(`Body: ${capped}`);
    } else if (typeof req.body === 'string' && req.body.length > 0) {
      const sanitized = DataRedactor.redactString(req.body);
      const capped =
        sanitized.length > 512 ? `${sanitized.slice(0, 512)}... [truncated]` : sanitized;
      parts.push(`Body: ${capped}`);
    }

    return parts.length > 0 ? ` | ${parts.join(' | ')}` : '';
  }

  private sanitizeAndSummarizeBody(body: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [key, val] of Object.entries(body)) {
      if (
        DataRedactor.isSensitiveKey(key) ||
        BODY_PII_KEYS.has(key.toLowerCase().replace(/[-_\s]/g, ''))
      ) {
        result[key] = '[REDACTED]';
        continue;
      }

      // Summarize large base64 strings or buffers
      if (
        (key.toLowerCase().includes('base64') || key === 'fileBase64') &&
        typeof val === 'string' &&
        val.length > 64
      ) {
        result[key] = `[Base64: ${val.length} chars]`;
        continue;
      }

      // Truncate very long document texts in inbound request logs
      if (typeof val === 'string' && val.length > 500) {
        result[key] =
          `${DataRedactor.redactString(val.slice(0, 500))}... [truncated: ${val.length} chars]`;
        continue;
      }

      result[key] = DataRedactor.redact(val);
    }

    return result;
  }
}

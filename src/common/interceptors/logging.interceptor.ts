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

/**
 * LoggingInterceptor — logs all incoming HTTP requests and their completion/error
 * with execution duration in milliseconds and the correlated traceId.
 */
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
    const targetUrl = originalUrl || url;
    const startMs = Date.now();

    this.logger.log(`--> [${method} ${targetUrl}] received`);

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
          this.logger.error(`<-- [${method} ${targetUrl}] ${status} +${duration}ms - ${msg}`);
        },
      }),
    );
  }
}

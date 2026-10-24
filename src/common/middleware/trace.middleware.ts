import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { RequestContext } from '../context/request-context';

/**
 * TraceMiddleware — intercepts all incoming HTTP requests to initialize
 * or propagate the request traceId through AsyncLocalStorage.
 *
 * Sets the 'x-trace-id' header on the response for end-to-end client observability.
 */
@Injectable()
export class TraceMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const rawHeader = req.headers['x-trace-id'] || req.headers['x-request-id'];
    const traceId =
      typeof rawHeader === 'string' && rawHeader.trim().length > 0
        ? rawHeader.trim()
        : RequestContext.generateTraceId('req');

    // Attach to response headers
    res.setHeader('x-trace-id', traceId);

    // Enter AsyncLocalStorage context for downstream handlers and services
    RequestContext.run(
      {
        traceId,
        source: 'http',
        metadata: {
          method: req.method,
          url: req.originalUrl || req.url,
          ip: req.ip,
        },
      },
      () => {
        next();
      },
    );
  }
}

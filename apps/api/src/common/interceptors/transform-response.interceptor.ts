import {
  CallHandler,
  ExecutionContext,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Response } from 'express';
import { RequestContext } from '../context/request-context';
import { ApiMeta, ApiSuccessResponse } from '@next-opportunity/shared-types';
import { BYPASS_RESPONSE_ENVELOPE_KEY } from '../decorators/response.decorator';

/**
 * TransformResponseInterceptor enforces the unified ApiSuccessResponse envelope
 * across all successful HTTP responses in the application.
 */
@Injectable()
export class TransformResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const isBypassed = this.reflector.getAllAndOverride<boolean>(BYPASS_RESPONSE_ENVELOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isBypassed) {
      return next.handle();
    }

    return next.handle().pipe(
      map((data: unknown) => {
        const http = context.switchToHttp();
        const response = http.getResponse<Response>();
        const statusCode = response.statusCode || HttpStatus.OK;

        // 1. HTTP 204 No Content must have no body per RFC 9110 Section 15.3.5
        if (statusCode === HttpStatus.NO_CONTENT) {
          return data;
        }

        // 2. Prevent double-wrapping if the handler explicitly returned an ApiResponse envelope
        if (
          data &&
          typeof data === 'object' &&
          'success' in data &&
          'statusCode' in data &&
          'timestamp' in data
        ) {
          return data;
        }

        const traceId = RequestContext.getTraceId();
        const timestamp = new Date().toISOString();

        let responseData: unknown = data;
        let responseMessage: string | undefined = undefined;
        let responseMeta: ApiMeta | undefined = undefined;

        if (data && typeof data === 'object' && !Array.isArray(data)) {
          const obj = data as Record<string, unknown>;

          // Single message object, e.g. { message: 'Logged out successfully' }
          if (
            'message' in obj &&
            typeof obj.message === 'string' &&
            Object.keys(obj).length === 1
          ) {
            const envelope: ApiSuccessResponse<null> = {
              success: true,
              statusCode,
              traceId: traceId ?? null,
              timestamp,
              data: null,
              message: obj.message,
            };
            return envelope;
          }

          // Unpack structured data with metadata, e.g. { data: [...], meta: { total: 50 } }
          if ('data' in obj && ('meta' in obj || 'message' in obj)) {
            responseData = obj.data;
            if (typeof obj.message === 'string') {
              responseMessage = obj.message;
            }
            if (typeof obj.meta === 'object' && obj.meta !== null) {
              responseMeta = obj.meta as ApiMeta;
            }
          }
        }

        const envelope: ApiSuccessResponse<unknown> = {
          success: true,
          statusCode,
          traceId: traceId ?? null,
          timestamp,
          data: responseData ?? null,
          ...(responseMessage ? { message: responseMessage } : {}),
          ...(responseMeta ? { meta: responseMeta } : {}),
        };

        return envelope;
      }),
    );
  }
}

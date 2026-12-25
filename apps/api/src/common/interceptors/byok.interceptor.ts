import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { BYOK_HEADER_NAME, decodeByokHeader } from '@runglane/shared-types';
import { RequestContext } from '../context/request-context';

/**
 * Extracts and validates per-request browser BYOK credentials strictly for authenticated
 * HTTP requests, keeping them in AsyncLocalStorage memory only for the active request.
 */
@Injectable()
export class ByokInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<Request & { user?: { id?: string } }>();
    const rawHeader = req.headers[BYOK_HEADER_NAME];
    const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (typeof headerValue === 'string' && headerValue.trim().length > 0 && req.user?.id) {
      try {
        const credentials = decodeByokHeader(headerValue);
        RequestContext.setByokCredentials(credentials);
      } catch {
        throw new BadRequestException('Invalid BYOK credentials header');
      }
    }

    return next.handle().pipe(
      finalize(() => {
        RequestContext.setByokCredentials(undefined);
      }),
    );
  }
}

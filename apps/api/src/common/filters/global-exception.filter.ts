import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { ZodError } from 'zod';
import { RequestContext } from '../context/request-context';
import { NotFoundError } from '../errors';
import { ApiErrorResponse, ApiValidationIssue } from '@next-opportunity/shared-types';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const traceId = RequestContext.getTraceId();
    const timestamp = new Date().toISOString();

    // 1. Zod schema validation errors -> 400 Bad Request
    if (exception instanceof ZodError) {
      const issues: ApiValidationIssue[] = exception.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code,
      }));

      const body: ApiErrorResponse = {
        success: false,
        statusCode: HttpStatus.BAD_REQUEST,
        traceId: traceId ?? null,
        timestamp,
        data: null,
        error: 'Bad Request',
        message: 'Validation failed',
        issues,
      };

      response.status(HttpStatus.BAD_REQUEST).json(body);
      return;
    }

    // 2. Domain resource not found -> 404 Not Found
    if (exception instanceof NotFoundError) {
      const body: ApiErrorResponse = {
        success: false,
        statusCode: HttpStatus.NOT_FOUND,
        traceId: traceId ?? null,
        timestamp,
        data: null,
        error: 'Not Found',
        message: exception.message,
      };

      response.status(HttpStatus.NOT_FOUND).json(body);
      return;
    }

    // 3. NestJS built-in HttpExceptions (NotFoundException, BadRequestException, etc.)
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();

      let error = HttpStatus[status]
        ? HttpStatus[status]
            .replace(/_/g, ' ')
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase())
        : exception.name.replace(/Exception$/, '');
      let message = exception.message;
      let issues: ApiValidationIssue[] | undefined = undefined;

      if (typeof res === 'object' && res !== null) {
        const resObj = res as Record<string, unknown>;
        if (typeof resObj.error === 'string') {
          error = resObj.error;
        }
        if (typeof resObj.message === 'string') {
          message = resObj.message;
        } else if (Array.isArray(resObj.message)) {
          message = resObj.message.join('; ');
          issues = resObj.message.map((msg) => ({
            path: 'body',
            message: String(msg),
          }));
        }
        if (Array.isArray(resObj.issues)) {
          issues = resObj.issues as ApiValidationIssue[];
        }
      } else if (typeof res === 'string') {
        message = res;
      }

      // OWASP A05: Mask internal 5xx details while preserving intentional 503 Service Unavailable diagnostics
      if (status >= 500 && status !== HttpStatus.SERVICE_UNAVAILABLE) {
        this.logger.error(`HttpException 5xx: ${message}`, exception.stack);
        message = 'An unexpected internal error occurred';
        error = 'Internal Server Error';
      } else if (status === HttpStatus.SERVICE_UNAVAILABLE) {
        error = 'Service Unavailable';
        this.logger.warn(`HttpException 503: ${message}`);
      }

      const body: ApiErrorResponse = {
        success: false,
        statusCode: status,
        traceId: traceId ?? null,
        timestamp,
        data: null,
        error,
        message,
        ...(issues ? { issues } : {}),
      };

      response.status(status).json(body);
      return;
    }

    // 4. Uncaught server errors -> 500 Internal Server Error
    const rawMessage = exception instanceof Error ? exception.message : 'Internal server error';
    const stack = exception instanceof Error ? exception.stack : undefined;
    this.logger.error(`Unhandled error: ${rawMessage}`, stack);

    const body: ApiErrorResponse = {
      success: false,
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      traceId: traceId ?? null,
      timestamp,
      data: null,
      error: 'Internal Server Error',
      message: 'An unexpected internal error occurred',
    };

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }
}

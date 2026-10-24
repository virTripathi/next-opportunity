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

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const traceId = RequestContext.getTraceId();

    // 1. Zod schema validation errors -> 400 Bad Request
    if (exception instanceof ZodError) {
      const issues = exception.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code,
      }));

      response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'Bad Request',
        message: 'Validation failed',
        issues,
        traceId: traceId ?? null,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // 2. Domain resource not found -> 404 Not Found
    if (exception instanceof NotFoundError) {
      response.status(HttpStatus.NOT_FOUND).json({
        statusCode: HttpStatus.NOT_FOUND,
        error: 'Not Found',
        message: exception.message,
        traceId: traceId ?? null,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // 3. NestJS built-in HttpExceptions (NotFoundException, BadRequestException, etc.)
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();
      const body =
        typeof res === 'object' && res !== null
          ? (res as Record<string, unknown>)
          : { message: res };

      response.status(status).json({
        statusCode: status,
        ...body,
        traceId: traceId ?? null,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // 4. Uncaught server errors -> 500 Internal Server Error
    const message = exception instanceof Error ? exception.message : 'Internal server error';
    const stack = exception instanceof Error ? exception.stack : undefined;
    this.logger.error(`Unhandled error: ${message}`, stack);

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'An unexpected internal error occurred',
      traceId: traceId ?? null,
      timestamp: new Date().toISOString(),
    });
  }
}

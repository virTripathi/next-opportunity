import {
  ArgumentsHost,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z, ZodError } from 'zod';
import { GlobalExceptionFilter } from './global-exception.filter';
import { RequestContext } from '../context/request-context';
import { NotFoundError } from '../errors';

describe('GlobalExceptionFilter', () => {
  let filter: GlobalExceptionFilter;

  const mockJson = jest.fn();
  const mockStatus = jest.fn().mockReturnValue({ json: mockJson });
  const mockResponse = { status: mockStatus };

  const mockHost = {
    switchToHttp: () => ({
      getResponse: () => mockResponse,
    }),
  } as unknown as ArgumentsHost;

  beforeEach(() => {
    jest.clearAllMocks();
    filter = new GlobalExceptionFilter();
  });

  it('should transform ZodError into 400 Bad Request with structured issues', () => {
    const TestSchema = z.object({
      provider: z.enum(['google_drive', 's3', 'local']),
      accountIdentifier: z.string().min(1),
      credentials: z.record(z.unknown()),
    });

    let zodError: ZodError | null = null;
    try {
      TestSchema.parse({ provider: 's33' });
    } catch (err) {
      zodError = err as ZodError;
    }

    expect(zodError).not.toBeNull();

    RequestContext.run('req-test-trace', () => {
      filter.catch(zodError!, mockHost);
    });

    expect(mockStatus).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 400,
        data: null,
        error: 'Bad Request',
        message: 'Validation failed',
        traceId: 'req-test-trace',
        timestamp: expect.any(String),
        issues: expect.arrayContaining([
          expect.objectContaining({
            path: 'provider',
            code: 'invalid_enum_value',
          }),
          expect.objectContaining({
            path: 'accountIdentifier',
            code: 'invalid_type',
          }),
        ]),
      }),
    );
  });

  it('should transform NotFoundError into 404 Not Found', () => {
    const notFound = new NotFoundError('Job', '123');

    filter.catch(notFound, mockHost);

    expect(mockStatus).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 404,
        data: null,
        error: 'Not Found',
        message: 'Job with id "123" not found',
        timestamp: expect.any(String),
      }),
    );
  });

  it('should preserve standard HttpException status and response', () => {
    const httpEx = new HttpException('Forbidden resource', HttpStatus.FORBIDDEN);

    filter.catch(httpEx, mockHost);

    expect(mockStatus).toHaveBeenCalledWith(HttpStatus.FORBIDDEN);
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 403,
        data: null,
        message: 'Forbidden resource',
        timestamp: expect.any(String),
      }),
    );
  });

  it('should return 500 for unhandled exceptions without leaking stack trace to user', () => {
    const unhandled = new Error('Database disk image is malformed');

    filter.catch(unhandled, mockHost);

    expect(mockStatus).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 500,
        data: null,
        error: 'Internal Server Error',
        message: 'An unexpected internal error occurred',
        timestamp: expect.any(String),
      }),
    );
  });

  it('preserves intentional 503 ServiceUnavailableException error details instead of masking as 500', () => {
    const unavailable = new ServiceUnavailableException('Gemini API quota exhausted');

    filter.catch(unavailable, mockHost);

    expect(mockStatus).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 503,
        data: null,
        error: 'Service Unavailable',
        message: 'Gemini API quota exhausted',
      }),
    );
  });
});

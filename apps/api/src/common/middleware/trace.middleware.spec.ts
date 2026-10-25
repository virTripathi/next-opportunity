import { Request, Response } from 'express';
import { TraceMiddleware } from './trace.middleware';
import { RequestContext } from '../context/request-context';

describe('TraceMiddleware', () => {
  let middleware: TraceMiddleware;

  beforeEach(() => {
    middleware = new TraceMiddleware();
  });

  it('should generate a new traceId and set x-trace-id header when none provided', () => {
    const req = {
      headers: {},
      method: 'GET',
      url: '/test',
    } as unknown as Request;

    const headersSet: Record<string, string> = {};
    const res = {
      setHeader: jest.fn((key: string, val: string) => {
        headersSet[key] = val;
      }),
    } as unknown as Response;

    let activeTraceId: string | undefined;
    const next = jest.fn(() => {
      activeTraceId = RequestContext.getTraceId();
    });

    middleware.use(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.setHeader).toHaveBeenCalledWith(
      'x-trace-id',
      expect.stringMatching(/^req-[a-f0-9]{8}$/),
    );
    expect(activeTraceId).toBeDefined();
    expect(activeTraceId).toBe(headersSet['x-trace-id']);
  });

  it('should propagate incoming x-trace-id header', () => {
    const req = {
      headers: {
        'x-trace-id': 'incoming-trace-999',
      },
      method: 'POST',
      url: '/search/run',
    } as unknown as Request;

    const res = {
      setHeader: jest.fn(),
    } as unknown as Response;

    let activeTraceId: string | undefined;
    const next = jest.fn(() => {
      activeTraceId = RequestContext.getTraceId();
    });

    middleware.use(req, res, next);

    expect(res.setHeader).toHaveBeenCalledWith('x-trace-id', 'incoming-trace-999');
    expect(activeTraceId).toBe('incoming-trace-999');
  });
});

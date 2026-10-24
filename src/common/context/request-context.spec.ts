import { RequestContext } from './request-context';

describe('RequestContext', () => {
  it('should return undefined when outside an active context', () => {
    expect(RequestContext.getTraceId()).toBeUndefined();
    expect(RequestContext.getStore()).toBeUndefined();
  });

  it('should propagate traceId within RequestContext.run', async () => {
    await RequestContext.run({ traceId: 'test-trace-1', source: 'http' }, async () => {
      expect(RequestContext.getTraceId()).toBe('test-trace-1');
      expect(RequestContext.getStore()?.source).toBe('http');

      // Nested async promise
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(RequestContext.getTraceId()).toBe('test-trace-1');
    });

    expect(RequestContext.getTraceId()).toBeUndefined();
  });

  it('should maintain independent contexts in concurrent execution', async () => {
    const taskA = RequestContext.run({ traceId: 'trace-A', source: 'worker' }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return RequestContext.getTraceId();
    });

    const taskB = RequestContext.run({ traceId: 'trace-B', source: 'worker' }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return RequestContext.getTraceId();
    });

    const [resA, resB] = await Promise.all([taskA, taskB]);
    expect(resA).toBe('trace-A');
    expect(resB).toBe('trace-B');
  });

  it('should generate formatted trace IDs with prefix', () => {
    const id = RequestContext.generateTraceId('rank');
    expect(id).toMatch(/^rank-[a-f0-9]{8}$/);
  });
});

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export interface RequestStore {
  traceId: string;
  source: 'http' | 'worker' | 'system';
  metadata?: Record<string, unknown>;
}

/**
 * RequestContext — Continuation-Local Storage powered by Node.js native AsyncLocalStorage.
 *
 * Propagates traceId and execution context across asynchronous boundaries (Promises,
 * timers, microtasks, HTTP request handlers, and background queue workers) with zero
 * external dependencies.
 */
export class RequestContext {
  private static readonly storage = new AsyncLocalStorage<RequestStore>();

  /**
   * Runs the given callback within an active context store. Accepts either a full
   * RequestStore or a traceId string.
   */
  static run<T>(storeOrTraceId: RequestStore | string, fn: () => T): T {
    const store: RequestStore =
      typeof storeOrTraceId === 'string'
        ? { traceId: storeOrTraceId, source: 'system' }
        : storeOrTraceId;
    return this.storage.run(store, fn);
  }

  /**
   * Returns the current active traceId, or undefined if outside a context.
   */
  static getTraceId(): string | undefined {
    return this.storage.getStore()?.traceId;
  }

  /**
   * Returns the entire active context store, or undefined.
   */
  static getStore(): RequestStore | undefined {
    return this.storage.getStore();
  }

  /**
   * Generates a short, readable trace ID (e.g. "req-a1b2c3d4" or "rank-e5f6g7h8").
   */
  static generateTraceId(prefix = 'req'): string {
    return `${prefix}-${randomUUID().slice(0, 8)}`;
  }
}

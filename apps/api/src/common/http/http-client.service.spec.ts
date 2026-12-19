import { HttpClientError, HttpClientService } from './http-client.service';
import { RequestContext } from '../context/request-context';

describe('HttpClientService', () => {
  let service: HttpClientService;
  const originalFetch = global.fetch;

  beforeEach(() => {
    service = new HttpClientService();
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('should execute a successful GET request and return parsed JSON', async () => {
    const mockData = { id: 1, title: 'Engineer' };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'content-type': 'application/json' }),
      text: jest.fn().mockResolvedValue(JSON.stringify(mockData)),
    });

    const res = await service.get<{ id: number; title: string }>('https://api.example.com/jobs', {
      params: { category: 'tech' },
    });

    expect(res.status).toBe(200);
    expect(res.data).toEqual(mockData);
    expect(res.attempts).toBe(1);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.example.com/jobs?category=tech',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('should forward active RequestContext traceId in request headers', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      text: jest.fn().mockResolvedValue('{}'),
    });

    await RequestContext.run('trace-client-456', async () => {
      await service.get('https://api.example.com/test');
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.example.com/test',
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-trace-id': 'trace-client-456' }),
      }),
    );
  });

  it('should retry on HTTP 500 and succeed if subsequent attempt passes', async () => {
    const mockData = { recovered: true };
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        headers: new Headers(),
        text: jest.fn().mockResolvedValue('Server exploded'),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers(),
        text: jest.fn().mockResolvedValue(JSON.stringify(mockData)),
      });

    const res = await service.get('https://api.example.com/flaky', {
      maxRetries: 2,
      initialDelayMs: 10,
    });

    expect(res.status).toBe(200);
    expect(res.data).toEqual(mockData);
    expect(res.attempts).toBe(2);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('should fail fast without retrying on HTTP 400 Bad Request', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      headers: new Headers(),
      text: jest.fn().mockResolvedValue('Invalid payload parameters'),
    });

    await expect(
      service.post('https://api.example.com/bad', { foo: 'bar' }, { maxRetries: 3 }),
    ).rejects.toThrow(HttpClientError);

    // Should NOT have retried 400
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('should retry on network error up to maxRetries and throw HttpClientError', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('fetch failed: network offline'));

    await expect(
      service.get('https://api.example.com/offline', {
        maxRetries: 2,
        initialDelayMs: 10,
      }),
    ).rejects.toThrow(HttpClientError);

    // Initial attempt + 2 retries = 3 calls
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it('should redact sensitive query parameters in logs and URL', async () => {
    const logSpy = jest.spyOn((service as unknown as { logger: { log: jest.Mock } }).logger, 'log');

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      text: jest.fn().mockResolvedValue('{"status":"ok"}'),
    });

    await service.get('https://api.gemini.com/v1/models', {
      params: { key: 'AIzaSyA8B2C4D6E8F0G2H4J6K8L0M2N4P6Q8R0S' },
    });

    const firstLog = logSpy.mock.calls[0][0];
    expect(firstLog).toContain('key=[REDACTED]');
    expect(firstLog).not.toContain('AIzaSyA8B2C4D6E8F0G2H4J6K8L0M2N4P6Q8R0S');
  });

  it('should handle plain text response (like Slack "ok") without throwing unusable body error', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'content-type': 'text/plain' }),
      text: jest.fn().mockResolvedValue('ok'),
    });

    const res = await service.post('https://hooks.slack.com/services/test', { text: 'hello' });
    expect(res.status).toBe(200);
    expect(res.data).toBe('ok');
  });

  it('blocks SSRF metadata and private-network URLs by default while allowing opt-in loopback', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      text: jest.fn().mockResolvedValue('{"ok":true}'),
    });

    await expect(service.get('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(
      /blocked|unsafe/i,
    );

    await expect(service.get('http://127.0.0.1:8080/internal')).rejects.toThrow(/blocked|unsafe/i);

    await expect(
      service.post('http://localhost:11434/api/chat', { ok: true }, { allowPrivateNetwork: true }),
    ).resolves.toMatchObject({ status: 200 });

    await expect(
      service.get('http://169.254.169.254/latest/meta-data/', { allowPrivateNetwork: true }),
    ).rejects.toThrow(/blocked|unsafe/i);
  });

  it('uses manual redirect mode and blocks HTTP redirects targeting metadata or private IPs', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 302,
      statusText: 'Found',
      headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data/' }),
      text: jest.fn().mockResolvedValue(''),
    });

    await expect(service.get('https://api.example.com/redirect')).rejects.toThrow(
      /blocked|unsafe/i,
    );

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.example.com/redirect',
      expect.objectContaining({ redirect: 'manual' }),
    );
  });

  it('strips sensitive auth headers when following a safe cross-origin redirect', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 302,
        statusText: 'Found',
        headers: new Headers({ location: 'https://cdn.other.example.com/payload.json' }),
        text: jest.fn().mockResolvedValue(''),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'application/json' }),
        text: jest.fn().mockResolvedValue('{"ok":true}'),
      });

    const res = await service.get('https://api.example.com/resource', {
      headers: { Authorization: 'Bearer secret-token', 'x-api-key': 'secret-key' },
    });

    expect(res.data).toEqual({ ok: true });
    const secondCallInit = (global.fetch as jest.Mock).mock.calls[1][1] as RequestInit;
    const secondHeaders = secondCallInit.headers as Record<string, string>;
    expect(secondHeaders.Authorization).toBeUndefined();
    expect(secondHeaders['x-api-key']).toBeUndefined();
  });
});

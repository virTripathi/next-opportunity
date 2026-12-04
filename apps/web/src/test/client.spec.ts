import { describe, it, expect, vi, beforeEach } from 'vitest';
import { api } from '../api/client';

describe('ApiClient security & single-flight session refresh', () => {
  beforeEach(() => {
    localStorage.clear();
    api.setToken(null);
    api.setRefreshToken(null);
    vi.restoreAllMocks();
  });

  it('never writes accessToken or refreshToken to localStorage', () => {
    api.setToken('access-secret-jwt');
    api.setRefreshToken('refresh-secret-token');

    expect(api.getToken()).toBe('access-secret-jwt');
    expect(api.getRefreshToken()).toBe('refresh-secret-token');
    expect(localStorage.getItem('no_access_token')).toBeNull();
    expect(localStorage.getItem('no_refresh_token')).toBeNull();
  });

  it('deduplicates concurrent 401 refresh calls via a single /auth/refresh flight', async () => {
    api.setToken('expired-jwt');
    let refreshCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 10));
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: 'fresh-jwt', refreshToken: 'fresh-refresh' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (refreshCalls === 0) {
        return new Response(JSON.stringify({ success: false, message: 'Expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: { id: 'user-1', name: 'Alex' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const [p1, p2] = await Promise.all([api.getProfile(), api.getProfile()]);
    expect(p1).toEqual({ id: 'user-1', name: 'Alex' });
    expect(p2).toEqual({ id: 'user-1', name: 'Alex' });
    expect(refreshCalls).toBe(1);
  });

  it('calls POST /auth/logout with credentials and clears memory tokens on logout()', async () => {
    api.setToken('jwt-1');
    api.setRefreshToken('ref-1');
    localStorage.setItem('no_user', JSON.stringify({ id: 'user-1' }));

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: true, data: { message: 'ok' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await api.logout();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/logout'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
    expect(api.getToken()).toBeNull();
    expect(api.getRefreshToken()).toBeNull();
    expect(localStorage.getItem('no_user')).toBeNull();
  });
});

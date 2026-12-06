import { HttpClientError } from './http-client.service';
import { formatGoogleUpstreamError } from './google-error.util';

describe('formatGoogleUpstreamError', () => {
  it('formats Google accessNotConfigured 403 error into concise actionable guidance', () => {
    const rawGoogleJson = JSON.stringify({
      error: {
        code: 403,
        message:
          'Gmail API has not been used in project 959376411702 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/gmail.googleapis.com/overview?project=959376411702 then retry.',
        errors: [
          {
            message:
              'Gmail API has not been used in project 959376411702 before or it is disabled.',
            domain: 'usageLimits',
            reason: 'accessNotConfigured',
          },
        ],
        status: 'PERMISSION_DENIED',
      },
    });

    const err = new HttpClientError(
      `[Gmail-API] request failed with status 403: ${rawGoogleJson}`,
      403,
      'Forbidden',
      rawGoogleJson,
    );

    const formatted = formatGoogleUpstreamError(err, 'Gmail');
    expect(formatted).toContain('Gmail API is not enabled');
    expect(formatted).not.toContain('{ "error"');
    expect(formatted).not.toContain('{"error"');
  });

  it('formats revoked or expired OAuth token errors cleanly', () => {
    const err = new HttpClientError(
      '[Gmail-API] request failed with status 401: Unauthorized',
      401,
      'Unauthorized',
      JSON.stringify({ error: { code: 401, message: 'Invalid Credentials' } }),
    );

    const formatted = formatGoogleUpstreamError(err, 'Gmail');
    expect(formatted).toContain('authorization expired or was revoked');
  });

  it('parses Google error JSON inside HttpClientError without raw JSON dumps', () => {
    const err = new HttpClientError(
      '[Google-Drive] request failed with status 429',
      429,
      'Too Many Requests',
      JSON.stringify({ error: { code: 429, message: 'Rate Limit Exceeded' } }),
    );

    const formatted = formatGoogleUpstreamError(err, 'Google Drive');
    expect(formatted).toBe('Google Drive request failed (HTTP 429): Rate Limit Exceeded');
  });

  it('normalizes legacy truncated raw Google JSON strings persisted in the database', () => {
    const truncated =
      '[Gmail-API] request failed with status 403: { "error": { "code": 403, "message": "Gmail API has not been used in project 959376411702 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/gmail.googleapis.com/overview?project=959376411702 then retry.", "status": "PERMISSION_DENIED", "details": [ { "@ty';

    const formatted = formatGoogleUpstreamError(truncated, 'Gmail');
    expect(formatted).toContain('Gmail API is not enabled');
    expect(formatted).not.toContain('{ "error"');
    expect(formatted).not.toContain('"@ty');
  });
});

import { DataRedactor } from './data-redactor';

describe('DataRedactor', () => {
  describe('redactString', () => {
    it('should redact JWT tokens', () => {
      const sampleJwt =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
      const input = `User logged in with token: ${sampleJwt} successfully`;
      const output = DataRedactor.redactString(input);

      expect(output).toBe('User logged in with token: [REDACTED_JWT] successfully');
      expect(output).not.toContain(sampleJwt);
    });

    it('should redact Bearer authorization tokens', () => {
      const input = 'Authorization header: Bearer ya29.a0AfH6SMDh3489234789';
      const output = DataRedactor.redactString(input);

      expect(output).toBe('Authorization header: Bearer [REDACTED_TOKEN]');
    });

    it('should redact Google API keys (AIza...)', () => {
      const geminiKey = 'AIzaSyA8B2C4D6E8F0G2H4J6K8L0M2N4P6Q8R0S';
      const input = `Calling Gemini endpoint with key=${geminiKey}`;
      const output = DataRedactor.redactString(input);

      expect(output).toBe('Calling Gemini endpoint with key=[REDACTED_KEY]');
      expect(output).not.toContain(geminiKey);
    });

    it('should redact sensitive query parameters in URL strings', () => {
      const url =
        'https://generativelanguage.googleapis.com/v1beta/models/gemini?key=secret123&other=safe';
      const output = DataRedactor.redactString(url);

      expect(output).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini?key=[REDACTED]&other=safe',
      );
    });
  });

  describe('redactUrl', () => {
    it('should sanitize sensitive query parameters from valid URLs', () => {
      const url =
        'https://oauth2.googleapis.com/token?client_secret=supersecret123&code=4%2F0AeaYSHB';
      const output = DataRedactor.redactUrl(url);

      expect(output).toContain('client_secret=[REDACTED]');
      expect(output).not.toContain('supersecret123');
    });
  });

  describe('redactHeaders', () => {
    it('should mask authorization and cookie headers', () => {
      const headers = {
        'content-type': 'application/json',
        authorization: 'Bearer secret_token_xyz',
        cookie: 'session_id=12345',
        'x-trace-id': 'trace-abc-123',
      };

      const redacted = DataRedactor.redactHeaders(headers);

      expect(redacted['content-type']).toBe('application/json');
      expect(redacted['x-trace-id']).toBe('trace-abc-123');
      expect(redacted['authorization']).toBe('[REDACTED]');
      expect(redacted['cookie']).toBe('[REDACTED]');
    });
  });

  describe('redact (deep object)', () => {
    it('should recursively redact sensitive object fields', () => {
      const payload = {
        email: 'candidate@example.com',
        password: 'Password123!',
        credentials: {
          clientSecret: 'secret-xyz',
        },
        profile: {
          name: 'Jane Doe',
          secret: 'top_secret',
          authMetadata: {
            accessToken: 'token-abc',
            refreshToken: 'token-xyz',
            scopes: ['read', 'write'],
          },
        },
        roles: ['user'],
      };

      const result = DataRedactor.redact(payload) as typeof payload;

      expect(result.email).toBe('candidate@example.com');
      expect(result.password).toBe('[REDACTED]');
      expect(result.credentials).toBe('[REDACTED]');
      expect(result.profile.name).toBe('Jane Doe');
      expect(result.profile.secret).toBe('[REDACTED]');
      expect(result.profile.authMetadata.accessToken).toBe('[REDACTED]');
      expect(result.profile.authMetadata.refreshToken).toBe('[REDACTED]');
      expect(result.profile.authMetadata.scopes).toEqual(['read', 'write']);
      expect(result.roles).toEqual(['user']);

      // Ensure original object is not mutated
      expect(payload.password).toBe('Password123!');
    });

    it('should handle circular references gracefully without crashing', () => {
      const obj: Record<string, unknown> = {
        name: 'test',
        password: 'secretPassword',
      };
      obj['self'] = obj;

      const result = DataRedactor.redact(obj) as Record<string, unknown>;

      expect(result.name).toBe('test');
      expect(result.password).toBe('[REDACTED]');
      expect(result['self']).toBe('[Circular Reference]');
    });

    it('should redact Error objects', () => {
      const err = new Error(
        'Database failed with password: SuperSecretPassword and key: AIzaSyA8B2C4D6E8F0G2H4J6K8L0M2N4P6Q8R0S',
      );
      const sanitized = DataRedactor.redact(err);

      expect(sanitized.message).toContain('password: SuperSecretPassword and key: [REDACTED_KEY]');
      expect(sanitized.message).not.toContain('AIzaSyA8B2C4D6E8F0G2H4J6K8L0M2N4P6Q8R0S');
    });

    it('should mask buffers cleanly', () => {
      const buf = Buffer.from('hello world binary');
      const sanitized = DataRedactor.redact({ file: buf });

      expect(sanitized).toEqual({ file: `[Buffer: ${buf.length} bytes]` });
    });

    it('should redact set-cookie, x-extension-key, x-switch-key headers and Slack webhook URLs', () => {
      const redactedHeaders = DataRedactor.redactHeaders({
        'set-cookie': ['refresh_token=secret-jwt; HttpOnly'],
        'x-extension-key': 'ext-secret-value',
        'x-switch-key': 'switch-secret-value',
        'x-trace-id': 'trace-123',
      });

      expect(redactedHeaders['set-cookie']).toBe('[REDACTED]');
      expect(redactedHeaders['x-extension-key']).toBe('[REDACTED]');
      expect(redactedHeaders['x-switch-key']).toBe('[REDACTED]');
      expect(redactedHeaders['x-trace-id']).toBe('trace-123');

      const webhookLog = DataRedactor.redactString(
        'Posting to https://hooks.slack.com/services/T0123/B4567/SuperSecretTokenValue',
      );
      expect(webhookLog).not.toContain('SuperSecretTokenValue');
      expect(webhookLog).toContain('[REDACTED_WEBHOOK]');
    });

    it('should redact code, state, handoff params/keys and x-goog-api-key header', () => {
      const redactedUrl = DataRedactor.redactUrl(
        'https://api.example.com/documents/google/callback?code=oauth-secret&state=state-secret&handoff=h-secret&keep=ok',
      );
      expect(redactedUrl).not.toContain('oauth-secret');
      expect(redactedUrl).not.toContain('state-secret');
      expect(redactedUrl).not.toContain('h-secret');
      expect(redactedUrl).toContain('keep=ok');

      const redactedObj = DataRedactor.redact({
        code: 'handoff-123',
        state: 'state-123',
        handoff: 'h-456',
      }) as Record<string, unknown>;
      expect(redactedObj.code).toBe('[REDACTED]');
      expect(redactedObj.state).toBe('[REDACTED]');
      expect(redactedObj.handoff).toBe('[REDACTED]');

      const redactedHeaders = DataRedactor.redactHeaders({
        'x-goog-api-key': 'gemini-secret',
      });
      expect(redactedHeaders['x-goog-api-key']).toBe('[REDACTED]');
    });
  });
});

import {
  DEV_LOOPBACK_ORIGINS,
  isLoopbackHttpOrigin,
  normalizeExtensionOrigin,
  normalizeOrigin,
} from './origin-policy.util';

describe('origin-policy.util', () => {
  describe('normalizeOrigin', () => {
    it('normalizes standard HTTP and HTTPS origins', () => {
      expect(normalizeOrigin('https://App.Example.com/path?x=1')).toBe('https://app.example.com');
      expect(normalizeOrigin('  http://localhost:5173/  ')).toBe('http://localhost:5173');
    });

    it('normalizes chrome-extension origins to lowercase', () => {
      expect(normalizeOrigin('chrome-extension://ABCDef123456/sidepanel.html')).toBe(
        'chrome-extension://abcdef123456',
      );
    });

    it('rejects empty, invalid, or null-origin schemes', () => {
      expect(normalizeOrigin('')).toBeNull();
      expect(normalizeOrigin('   ')).toBeNull();
      expect(normalizeOrigin('not-a-url')).toBeNull();
      expect(normalizeOrigin('file:///etc/passwd')).toBeNull();
      expect(normalizeOrigin('data:text/html,<script>alert(1)</script>')).toBeNull();
    });
  });

  describe('normalizeExtensionOrigin', () => {
    it('normalizes raw IDs and chrome-extension URLs', () => {
      expect(normalizeExtensionOrigin('bdkbkphbladciffajpifhehagajcglpi')).toBe(
        'chrome-extension://bdkbkphbladciffajpifhehagajcglpi',
      );
      expect(normalizeExtensionOrigin('chrome-extension://ABC123/')).toBe(
        'chrome-extension://abc123',
      );
      expect(normalizeExtensionOrigin('   ')).toBeNull();
    });
  });

  describe('isLoopbackHttpOrigin', () => {
    it('accepts localhost and 127.0.0.1 over http/https', () => {
      for (const origin of DEV_LOOPBACK_ORIGINS) {
        expect(isLoopbackHttpOrigin(origin)).toBe(true);
      }
      expect(isLoopbackHttpOrigin('https://127.0.0.1:8443')).toBe(true);
    });

    it('rejects non-loopback hosts and non-http protocols', () => {
      expect(isLoopbackHttpOrigin('https://evil.com')).toBe(false);
      expect(isLoopbackHttpOrigin('chrome-extension://localhost')).toBe(false);
      expect(isLoopbackHttpOrigin('invalid')).toBe(false);
    });
  });
});

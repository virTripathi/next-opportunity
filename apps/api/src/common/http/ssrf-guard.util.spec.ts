import { assertSafeOutboundUrl, assertSafeOutboundUrlWithDns } from './ssrf-guard.util';

describe('ssrf-guard.util', () => {
  it('allows public https and http URLs', () => {
    expect(assertSafeOutboundUrl('https://api.arbeitnow.com/api/job-board-api').hostname).toBe(
      'api.arbeitnow.com',
    );
    expect(assertSafeOutboundUrl('http://example.com/jobs').protocol).toBe('http:');
  });

  it('blocks non-http protocols and malformed URLs', () => {
    expect(() => assertSafeOutboundUrl('file:///etc/passwd')).toThrow(/unsupported protocol/);
    expect(() => assertSafeOutboundUrl('ftp://example.com')).toThrow(/unsupported protocol/);
    expect(() => assertSafeOutboundUrl('not-a-url')).toThrow(/invalid URL/);
  });

  it('always blocks cloud metadata endpoints even when allowPrivateNetwork is true', () => {
    expect(() => assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data', true)).toThrow(
      /metadata\/link-local policy/,
    );
    expect(() =>
      assertSafeOutboundUrl('http://metadata.google.internal/computeMetadata', true),
    ).toThrow(/metadata policy/);
    expect(() => assertSafeOutboundUrl('http://[::ffff:169.254.169.254]/', true)).toThrow(
      /metadata\/link-local policy/,
    );
    expect(() => assertSafeOutboundUrl('http://[fd00:ec2::254]/latest/meta-data', true)).toThrow(
      /metadata\/link-local policy/,
    );
  });

  it('blocks loopback and private RFC1918 networks by default', () => {
    expect(() => assertSafeOutboundUrl('http://127.0.0.1:11434/api/tags')).toThrow(
      /private-network policy/,
    );
    expect(() => assertSafeOutboundUrl('http://10.0.0.1/internal')).toThrow(
      /private-network policy/,
    );
    expect(() => assertSafeOutboundUrl('http://192.168.1.10/admin')).toThrow(
      /private-network policy/,
    );
    expect(() => assertSafeOutboundUrl('http://localhost:3000/health')).toThrow(
      /internal-host policy/,
    );
    expect(() => assertSafeOutboundUrl('http://[::1]:11434/')).toThrow(/private-network policy/);
  });

  it('permits loopback/private networks only when allowPrivateNetwork is true', () => {
    expect(assertSafeOutboundUrl('http://127.0.0.1:11434/api/tags', true).hostname).toBe(
      '127.0.0.1',
    );
    expect(assertSafeOutboundUrl('http://localhost:11434/api/tags', true).hostname).toBe(
      'localhost',
    );
  });

  it('blocks hostnames whose DNS resolves to private, loopback, or metadata IPs', async () => {
    const loopbackDns = jest.fn().mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    await expect(
      assertSafeOutboundUrlWithDns('https://127.0.0.1.nip.io/api', false, loopbackDns),
    ).rejects.toThrow(/DNS.*private-network/i);

    const metadataDns = jest.fn().mockResolvedValue([{ address: '169.254.169.254', family: 4 }]);
    await expect(
      assertSafeOutboundUrlWithDns('https://169.254.169.254.nip.io/latest', true, metadataDns),
    ).rejects.toThrow(/DNS.*metadata\/link-local/i);

    const publicDns = jest.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    const resolved = await assertSafeOutboundUrlWithDns(
      'https://example.com/jobs',
      false,
      publicDns,
    );
    expect(resolved.hostname).toBe('example.com');
  });
});

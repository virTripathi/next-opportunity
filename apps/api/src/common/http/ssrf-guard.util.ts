import * as net from 'node:net';

const ALWAYS_BLOCKED_METADATA_HOSTS = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.aws.internal',
  'metadata.azure.com',
  'instance-data',
]);

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return [parts[0], parts[1], parts[2], parts[3]];
    }
  }
  return null;
}

function extractMappedIpv4FromIpv6(host: string): [number, number, number, number] | null {
  const dotted = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (dotted) {
    return parseIpv4Octets(dotted[1]);
  }
  const hex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
  }
  return null;
}

function isAlwaysBlockedIpv4([a, b]: [number, number, number, number]): boolean {
  // Link-local / cloud metadata (169.254.0.0/16) and unspecified network (0.0.0.0/8)
  return (a === 169 && b === 254) || a === 0;
}

function isPrivateOrLoopbackIpv4([a, b]: [number, number, number, number]): boolean {
  if (a === 127 || a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
  return false;
}

function isAlwaysBlockedIpv6(host: string): boolean {
  if (host === '::' || host === '0:0:0:0:0:0:0:0') return true;
  if (host === 'fd00:ec2::254') return true; // AWS IMDSv2 IPv6
  if (/^fe[89ab][0-9a-f]?:/i.test(host)) return true; // fe80::/10 link-local
  return false;
}

function isPrivateOrLoopbackIpv6(host: string): boolean {
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(host)) return true; // fc00::/7 ULA
  return false;
}

/**
 * Validates outbound HTTP(S) target URLs against SSRF targets (cloud metadata, loopback, and RFC1918 networks).
 */
export function assertSafeOutboundUrl(rawUrl: string, allowPrivateNetwork = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Outbound request blocked: invalid URL "${rawUrl}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Outbound request blocked: unsupported protocol "${parsed.protocol}"`);
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/%.*$/, '')
    .replace(/\.$/, '');

  if (!host) {
    throw new Error('Outbound request blocked: empty hostname');
  }

  if (ALWAYS_BLOCKED_METADATA_HOSTS.has(host)) {
    throw new Error(`Outbound request blocked by SSRF metadata policy for "${host}"`);
  }

  const ipv4 = parseIpv4Octets(host);
  if (ipv4) {
    if (isAlwaysBlockedIpv4(ipv4)) {
      throw new Error(`Outbound request blocked by SSRF metadata/link-local policy for "${host}"`);
    }
    if (!allowPrivateNetwork && isPrivateOrLoopbackIpv4(ipv4)) {
      throw new Error(`Outbound request blocked by SSRF private-network policy for "${host}"`);
    }
    return parsed;
  }

  if (net.isIPv6(host)) {
    const mappedIpv4 = extractMappedIpv4FromIpv6(host);
    if (mappedIpv4) {
      if (isAlwaysBlockedIpv4(mappedIpv4)) {
        throw new Error(
          `Outbound request blocked by SSRF metadata/link-local policy for "${host}"`,
        );
      }
      if (!allowPrivateNetwork && isPrivateOrLoopbackIpv4(mappedIpv4)) {
        throw new Error(`Outbound request blocked by SSRF private-network policy for "${host}"`);
      }
      return parsed;
    }

    if (isAlwaysBlockedIpv6(host)) {
      throw new Error(`Outbound request blocked by SSRF metadata/link-local policy for "${host}"`);
    }
    if (!allowPrivateNetwork && isPrivateOrLoopbackIpv6(host)) {
      throw new Error(`Outbound request blocked by SSRF private-network policy for "${host}"`);
    }
    return parsed;
  }

  if (
    !allowPrivateNetwork &&
    (host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localdomain') ||
      !host.includes('.'))
  ) {
    throw new Error(`Outbound request blocked by SSRF internal-host policy for "${host}"`);
  }

  return parsed;
}

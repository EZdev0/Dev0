/**
 * Outbound URL & SSRF Protection Utilities for Dev0 Server API Routes
 *
 * Blocks server-side requests to loopback, RFC 1918 private networks, link-local / cloud metadata
 * endpoints (169.254.169.254, metadata.google.internal, fd00::/8, fe80::/10, ::1), and non-HTTP(S)
 * schemes. Optionally allows explicit local LLM runtime ports (Ollama 11434, LM Studio 1234,
 * Local OpenAI-Compatible 8080) on localhost/127.0.0.1 for `/api/models` discovery only.
 */

export interface UrlSafetyOptions {
  /** Allow localhost / 127.0.0.1 ONLY on known local LLM server ports (1234, 11434, 8080). */
  allowLocalLlmPorts?: boolean;
}

export interface UrlSafetyResult {
  safe: boolean;
  normalizedUrl?: string;
  reason?: string;
}

const ALLOWED_LOCAL_LLM_PORTS = new Set(['1234', '11434', '8080']);

const BLOCKED_EXACT_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'metadata.goog',
  'instance-data',
  '169.254.169.254',
  '0.0.0.0',
  '::1',
  '[::1]',
  '::',
  '[::]',
]);

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function parseIpv4Octets(host: string): number[] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  const parts = host.split('.').map(p => Number(p));
  if (parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

/**
 * Detects decimal/hex/octal encoded IPv4 obfuscations like `2130706433` or `0x7f000001`.
 */
function isNumericOrObfuscatedIp(host: string): boolean {
  if (/^\d+$/.test(host)) return true;
  if (/^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^0\d+(\.0?\d+){1,3}$/.test(host)) return true;
  return false;
}

function isPrivateOrReservedIpv4(octets: number[]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(host: string): boolean {
  const lower = stripBrackets(host).toLowerCase();
  if (!lower.includes(':')) return false;
  if (lower === '::1' || lower === '::' || lower.startsWith('::ffff:')) {
    // Check IPv4-mapped IPv6 addresses such as ::ffff:127.0.0.1 or ::ffff:169.254.169.254
    const mappedV4 = lower.startsWith('::ffff:') ? lower.slice(7) : '';
    const v4Octets = mappedV4 ? parseIpv4Octets(mappedV4) : null;
    if (v4Octets) return isPrivateOrReservedIpv4(v4Octets);
    return true;
  }
  // fc00::/7 (Unique Local Addresses: fc.. or fd..)
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  // fe80::/10 (Link-local: fe80..febf)
  if (/^fe[89ab]/i.test(lower)) return true;
  // ff00::/8 (Multicast)
  if (lower.startsWith('ff')) return true;
  return false;
}

export function validateOutboundUrl(
  rawUrl: string,
  options: UrlSafetyOptions = {},
): UrlSafetyResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { safe: false, reason: 'URL is required.' };
  }

  let candidate = trimmed;
  if (candidate.startsWith('ttps://')) candidate = 'https://' + candidate.slice(7);
  else if (candidate.startsWith('ttp://')) candidate = 'http://' + candidate.slice(6);

  // Reject explicit non-HTTP(S) schemes (e.g. file://, ftp://, gopher://, javascript:, data:)
  // while still allowing bare host:port inputs like localhost:11434 or example.com:8443.
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate);
  const looksLikeBareHostPort = /^[a-zA-Z0-9.-]+:\d+(\/|$)/.test(candidate);
  if (hasExplicitScheme && !looksLikeBareHostPort) {
    const lowerScheme = candidate.slice(0, candidate.indexOf(':') + 1).toLowerCase();
    if (lowerScheme !== 'http:' && lowerScheme !== 'https:') {
      return { safe: false, reason: 'Only http and https URLs are permitted.' };
    }
  } else if (!candidate.startsWith('http://') && !candidate.startsWith('https://')) {
    candidate = 'https://' + candidate;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { safe: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only http and https URLs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'URLs with embedded credentials are not permitted.' };
  }

  const host = stripBrackets(parsed.hostname.toLowerCase());
  if (!host) {
    return { safe: false, reason: 'URL hostname is missing.' };
  }

  // Optional exception strictly for local Ollama / LM Studio model discovery ports
  if (
    options.allowLocalLlmPorts &&
    (host === 'localhost' || host === '127.0.0.1') &&
    ALLOWED_LOCAL_LLM_PORTS.has(parsed.port)
  ) {
    return { safe: true, normalizedUrl: parsed.toString() };
  }

  if (
    BLOCKED_EXACT_HOSTS.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return {
      safe: false,
      reason: 'Requests to local, internal, or cloud metadata hosts are blocked.',
    };
  }

  if (isNumericOrObfuscatedIp(host)) {
    return { safe: false, reason: 'Obfuscated IP addresses are not permitted.' };
  }

  const v4 = parseIpv4Octets(host);
  if (v4 && isPrivateOrReservedIpv4(v4)) {
    return {
      safe: false,
      reason: 'Requests to private, loopback, or link-local IP addresses are blocked.',
    };
  }

  if (isPrivateOrReservedIpv6(host)) {
    return {
      safe: false,
      reason: 'Requests to private, loopback, or link-local IPv6 addresses are blocked.',
    };
  }

  return { safe: true, normalizedUrl: parsed.toString() };
}

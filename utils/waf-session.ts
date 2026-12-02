/**
 * Ephemeral Memory-Only Host-Scoped WAF Clearance Store & Challenge Types
 *
 * Security Invariants:
 * 1. Clearance cookies are stored strictly in runtime memory (never written to
 *    AsyncStorage, IndexedDB, localStorage, or disk).
 * 2. Every entry is locked to an exact normalized lowercase hostname (never shared
 *    across subdomains or different origins) with a short default TTL (30 minutes).
 * 3. Input validation strictly blocks CR/LF, control characters, oversized headers,
 *    and malformed cookie syntax to prevent header injection.
 * 4. Clearance values are NEVER logged, returned in diagnostics, or forwarded across
 *    HTTP redirects.
 */

export const DEFAULT_WAF_CLEARANCE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_COOKIE_HEADER_LENGTH = 4096;

export interface WafChallengeDescriptor {
  isHtml: boolean;
  isWafChallenge: boolean;
  vendor: string;
  targetUrl: string;
  origin: string;
  hostname: string;
  suggestedAlternateUrls: string[];
  message: string;
}

export interface WafClearanceEntry {
  hostname: string;
  cookieHeader: string;
  vendor?: string;
  verifiedAt: number;
  expiresAt: number;
}

/**
 * Structured error thrown by AI service / chat runtime when an upstream provider
 * responds with an interactive WAF / Captcha HTML challenge instead of JSON.
 */
export class WafChallengeError extends Error {
  public readonly code = 'WAF_CHALLENGE_BLOCKED';
  public readonly challenge: WafChallengeDescriptor;

  constructor(challenge: WafChallengeDescriptor, message?: string) {
    super(
      message ||
        challenge.message ||
        `Blocked by ${challenge.vendor || 'Web Application Firewall'} at ${challenge.hostname}.`,
    );
    this.name = 'WafChallengeError';
    this.challenge = challenge;
  }
}

export function isWafChallengeError(err: unknown): err is WafChallengeError {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as Record<string, any>;
  return (
    err instanceof WafChallengeError ||
    candidate.code === 'WAF_CHALLENGE_BLOCKED' ||
    Boolean(candidate.challenge && candidate.challenge.isWafChallenge)
  );
}

/**
 * Extracts a strict lowercase hostname from any http(s) URL (returns '' on failure).
 */
export function extractExactHostname(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return '';
  }
}

/**
 * Extracts `scheme://host[:port]` origin from any http(s) URL (returns '' on failure).
 */
export function extractExactOrigin(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

/**
 * Validates and normalizes a user-supplied or WebView-captured Cookie header value.
 * Accepts either `name=value; name2=value2` or `Cookie: name=value` (strips leading `Cookie:`).
 * Rejects CR/LF, NUL/control characters, empty strings, or malformed pairs.
 */
export function sanitizeWafCookieHeader(rawCookie?: string | null): string | null {
  if (typeof rawCookie !== 'string') return null;
  // Reject any CR/LF or ASCII control characters immediately (prevents HTTP header injection)
  if (/[\r\n\0-\x1F\x7F]/.test(rawCookie)) {
    return null;
  }
  let cleaned = rawCookie.trim();
  if (!cleaned) return null;
  if (/^cookie\s*:/i.test(cleaned)) {
    cleaned = cleaned.replace(/^cookie\s*:/i, '').trim();
  }
  if (!cleaned || cleaned.length > MAX_COOKIE_HEADER_LENGTH) {
    return null;
  }

  const pairs = cleaned
    .split(';')
    .map(p => p.trim())
    .filter(Boolean);

  if (pairs.length === 0) return null;

  const validPairs: string[] = [];
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    // RFC 6265 token characters for cookie name
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) {
      return null;
    }
    if (/[\s;,]/.test(val)) {
      // Allow quoted or standard opaque values without whitespace/semicolons
      return null;
    }
    validPairs.push(`${name}=${val}`);
  }

  if (validPairs.length === 0) return null;
  return validPairs.join('; ');
}

/**
 * Builds a structured WAF challenge descriptor for UI modals without hardcoding vendor bypasses.
 */
export function buildWafChallengeDescriptor(params: {
  targetUrl: string;
  vendor?: string;
  message?: string;
  isHtml?: boolean;
  isWafChallenge?: boolean;
  alternateBaseUrls?: string[];
}): WafChallengeDescriptor {
  const targetUrl = String(params.targetUrl || '').trim();
  const hostname = extractExactHostname(targetUrl);
  const origin = extractExactOrigin(targetUrl);
  const alternates = Array.isArray(params.alternateBaseUrls)
    ? params.alternateBaseUrls.map(u => String(u || '').trim()).filter(Boolean)
    : [];

  return {
    isHtml: params.isHtml !== false,
    isWafChallenge: params.isWafChallenge !== false,
    vendor: params.vendor || 'Web Application Firewall (Captcha)',
    targetUrl,
    origin,
    hostname,
    suggestedAlternateUrls: [...new Set(alternates)],
    message:
      params.message ||
      `Upstream host "${hostname || targetUrl}" returned a ${params.vendor || 'WAF / Captcha'} verification page instead of JSON.`,
  };
}

// Runtime memory-only store — NEVER persisted to storage
const clearanceStore = new Map<string, WafClearanceEntry>();

export function setWafClearanceForUrl(
  rawUrl: string,
  rawCookie: string,
  vendor?: string,
  ttlMs: number = DEFAULT_WAF_CLEARANCE_TTL_MS,
): { ok: boolean; entry?: WafClearanceEntry; error?: string } {
  const hostname = extractExactHostname(rawUrl);
  if (!hostname) {
    return { ok: false, error: 'Cannot store WAF clearance: invalid endpoint URL.' };
  }
  const sanitized = sanitizeWafCookieHeader(rawCookie);
  if (!sanitized) {
    return {
      ok: false,
      error:
        'Invalid cookie format. Provide standard name=value pairs (e.g. acw_sc__v2=... or cf_clearance=...) with no line breaks.',
    };
  }
  const now = Date.now();
  const safeTtl = Math.max(60_000, Math.min(ttlMs, 2 * 60 * 60 * 1000)); // 1m..2h clamp
  const entry: WafClearanceEntry = {
    hostname,
    cookieHeader: sanitized,
    vendor,
    verifiedAt: now,
    expiresAt: now + safeTtl,
  };
  clearanceStore.set(hostname, entry);
  return { ok: true, entry };
}

/**
 * Retrieves an unexpired memory-only clearance Cookie header strictly matching the exact hostname.
 */
export function getWafClearanceForUrl(rawUrl: string): string | undefined {
  const hostname = extractExactHostname(rawUrl);
  if (!hostname) return undefined;
  const entry = clearanceStore.get(hostname);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    clearanceStore.delete(hostname);
    return undefined;
  }
  return entry.cookieHeader;
}

export function getWafClearanceMetadata(rawUrl: string): Omit<WafClearanceEntry, 'cookieHeader'> | null {
  const hostname = extractExactHostname(rawUrl);
  if (!hostname) return null;
  const entry = clearanceStore.get(hostname);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    clearanceStore.delete(hostname);
    return null;
  }
  return {
    hostname: entry.hostname,
    vendor: entry.vendor,
    verifiedAt: entry.verifiedAt,
    expiresAt: entry.expiresAt,
  };
}

export function clearWafClearance(rawUrlOrHostname?: string): void {
  if (!rawUrlOrHostname) {
    clearanceStore.clear();
    return;
  }
  const host = extractExactHostname(rawUrlOrHostname) || rawUrlOrHostname.trim().toLowerCase();
  clearanceStore.delete(host);
}

export function listActiveWafClearanceHosts(): string[] {
  const now = Date.now();
  const active: string[] = [];
  for (const [host, entry] of clearanceStore.entries()) {
    if (now > entry.expiresAt) {
      clearanceStore.delete(host);
    } else {
      active.push(host);
    }
  }
  return active;
}

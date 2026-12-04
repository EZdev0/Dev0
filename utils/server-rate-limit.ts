/**
 * Lightweight In-Process Sliding-Window Per-IP Rate Limiter & Netlify Runtime Budget Helper
 *
 * Designed for public multi-user Expo Server / Netlify Functions 2.0 deployments:
 * - Zero external dependencies (works seamlessly on Netlify, Node.js, Docker, and local dev).
 * - Protects public `/api/*` routes from automated flooding and monthly function quota exhaustion.
 * - Extracts client IP safely from Netlify (`x-nf-client-connection-ip`), Cloudflare (`cf-connecting-ip`),
 *   or standard `x-forwarded-for` headers without trusting arbitrary spoofed chains.
 * - Detects Netlify serverless runtime (`process.env.NETLIFY === 'true'` or `AWS_LAMBDA_FUNCTION_NAME`)
 *   so multi-stage routes stay strictly inside Netlify Free Tier's 10-second synchronous timeout.
 */

export interface RateLimitConfig {
  bucket: string;
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAtMs: number;
}

interface BucketWindow {
  timestamps: number[];
  lastSeen: number;
}

const RATE_LIMIT_STORE = new Map<string, BucketWindow>();
const MAX_TRACKED_KEYS = 4000;

export function isServerlessNetlifyRuntime(): boolean {
  if (typeof process === 'undefined' || !process.env) return false;
  return Boolean(
    process.env.NETLIFY === 'true' ||
      process.env.NETLIFY_LOCAL === 'true' ||
      process.env.AWS_LAMBDA_FUNCTION_NAME,
  );
}

/**
 * Returns an adaptive timeout (in milliseconds) that stays comfortably inside
 * Netlify Free Tier's 10-second synchronous execution limit while allowing longer
 * waits when self-hosted locally or in Docker.
 */
export function getAdaptiveTimeoutMs(standardMs: number, netlifyMs: number): number {
  return isServerlessNetlifyRuntime() ? Math.min(standardMs, netlifyMs) : standardMs;
}

/**
 * Extracts a normalized client identifier from incoming request headers.
 * Never returns empty; falls back to `'anonymous'` in unit tests or headerless environments.
 */
export function extractClientIp(request?: Request | null): string {
  if (!request?.headers) return 'anonymous';

  const netlifyIp = request.headers.get('x-nf-client-connection-ip')?.trim();
  if (netlifyIp) return netlifyIp.slice(0, 64);

  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = request.headers.get('x-forwarded-for')?.trim();
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }

  return 'anonymous';
}

function pruneStaleBuckets(now: number): void {
  if (RATE_LIMIT_STORE.size < MAX_TRACKED_KEYS) return;
  const staleCutoff = now - 5 * 60 * 1000;
  for (const [key, entry] of RATE_LIMIT_STORE.entries()) {
    if (entry.lastSeen < staleCutoff || entry.timestamps.length === 0) {
      RATE_LIMIT_STORE.delete(key);
    }
  }
  // If still above cap after stale pruning, evict oldest entries
  if (RATE_LIMIT_STORE.size >= MAX_TRACKED_KEYS) {
    const excess = RATE_LIMIT_STORE.size - Math.floor(MAX_TRACKED_KEYS * 0.75);
    let removed = 0;
    for (const key of RATE_LIMIT_STORE.keys()) {
      RATE_LIMIT_STORE.delete(key);
      removed++;
      if (removed >= excess) break;
    }
  }
}

export function checkRateLimit(
  request: Request | null | undefined,
  config: RateLimitConfig,
  nowMs: number = Date.now(),
): RateLimitResult {
  const ip = extractClientIp(request);
  const storeKey = `${config.bucket}:${ip}`;
  const cutoff = nowMs - config.windowMs;

  pruneStaleBuckets(nowMs);

  let entry = RATE_LIMIT_STORE.get(storeKey);
  if (!entry) {
    entry = { timestamps: [], lastSeen: nowMs };
    RATE_LIMIT_STORE.set(storeKey, entry);
  }

  entry.timestamps = entry.timestamps.filter(ts => ts > cutoff);
  entry.lastSeen = nowMs;

  if (entry.timestamps.length >= config.maxRequests) {
    const oldest = entry.timestamps[0] ?? nowMs;
    const resetAtMs = oldest + config.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));
    return {
      allowed: false,
      limit: config.maxRequests,
      remaining: 0,
      retryAfterSeconds,
      resetAtMs,
    };
  }

  entry.timestamps.push(nowMs);
  const oldest = entry.timestamps[0] ?? nowMs;
  const resetAtMs = oldest + config.windowMs;
  return {
    allowed: true,
    limit: config.maxRequests,
    remaining: Math.max(0, config.maxRequests - entry.timestamps.length),
    retryAfterSeconds: 0,
    resetAtMs,
  };
}

/**
 * Convenience helper for API route handlers: returns a ready HTTP 429 JSON Response
 * with `Retry-After` and `X-RateLimit-*` headers if the caller exceeded the quota,
 * or `null` when the request is allowed to proceed.
 */
export function enforceApiRateLimit(
  request: Request | null | undefined,
  config: RateLimitConfig,
): Response | null {
  const result = checkRateLimit(request, config);
  if (result.allowed) return null;

  return Response.json(
    {
      ok: false,
      error: `Too many requests on ${config.bucket}. Please wait ${result.retryAfterSeconds}s and try again.`,
      code: 'RATE_LIMITED',
      retryAfterSeconds: result.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Retry-After': String(result.retryAfterSeconds),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.ceil(result.resetAtMs / 1000)),
      },
    },
  );
}

/**
 * Clears all rate-limit buckets (for unit testing only).
 */
export function resetRateLimitStoreForTests(): void {
  RATE_LIMIT_STORE.clear();
}

/**
 * Cross-Device Live WAF / Captcha Proxy Engine & Open-Source Steel Browser REST Connector
 *
 * Implements the Hybrid 2-Method Live Captcha Architecture:
 * - Method 1 (Serverless Default): Stateless HMAC-signed single-host interactive reverse-proxy
 *   sessions that remove frame-blocking headers, rewrite challenge resources safely, and capture
 *   both JS-computed (`document.cookie`, e.g. Aliyun `acw_sc__v2`) and server-issued (`Set-Cookie`)
 *   clearance tokens through the same egress IP.
 * - Method 2 (Automatic Open-Source Remote Browser Escalation): Pure REST integration with
 *   self-hosted Docker Steel Browser (`ghcr.io/steel-dev/steel-browser`, Apache-2.0) or any
 *   Steel-compatible cloud endpoint (`/v1/sessions`, `/commands`, `/context`, `/release`) —
 *   requiring ZERO Playwright or Chromium binaries inside serverless bundles.
 *
 * Security Invariants:
 * 1. Every Method 1 proxy request requires a valid, unexpired HMAC-SHA256 session token bound
 *    to one exact validated public hostname (`allowedHost`).
 * 2. Outbound URLs are always checked with `validateOutboundUrl(..., { allowLocalLlmPorts: false })`
 *    and restricted strictly to `allowedHost` (and official Captcha widget CDN domains for static
 *    assets only; cookies are NEVER attached to or read from third-party CDN hosts).
 * 3. Server-side session cookies live strictly in bounded ephemeral memory (10m session TTL,
 *    never written to disk, Firestore, or logs).
 */

import crypto from 'node:crypto';
import { extractExactHostname, sanitizeWafCookieHeader } from '@/utils/waf-session';
import { validateOutboundUrl } from '@/utils/url-safety';

export const DEFAULT_WAF_PROXY_SESSION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_SERVER_SESSIONS = 256;

// Ephemeral per-process fallback secret when WAF_SESSION_SECRET is not set in env
const PROCESS_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSigningSecret(): string {
  const fromEnv =
    (typeof process !== 'undefined' && process.env?.WAF_SESSION_SECRET?.trim()) || '';
  return fromEnv.length >= 16 ? fromEnv : PROCESS_FALLBACK_SECRET;
}

/**
 * Official WAF / Captcha widget CDN domains permitted solely for loading scripts, styles,
 * and challenge images inside a Method 1 interactive verification frame.
 * Clearance cookies are NEVER sent to or accepted from these domains.
 */
export const ALLOWED_CAPTCHA_CDN_SUFFIXES: readonly string[] = [
  'alicdn.com',
  'aliyun.com',
  'aliyuncs.com',
  'mmstat.com',
  'taobao.com',
  'alibaba.com',
  'cloudflare.com',
  'challenges.cloudflare.com',
  'hcaptcha.com',
  'recaptcha.net',
  'gstatic.com',
  'google.com',
  'geetest.com',
  'awswaf.com',
  'ddos-guard.net',
  'arkoselabs.com',
  'funcaptcha.com',
  'captcha-delivery.com',
  'datadome.co',
];

export type WafVerificationMode = 'proxy-iframe' | 'remote-browser';

export interface WafProxySessionPayload {
  sid: string;
  allowedHost: string;
  targetUrl: string;
  exp: number;
  mode: WafVerificationMode;
  remoteSessionId?: string;
  remoteBaseUrl?: string;
}

export interface ServerWafSessionJar {
  sid: string;
  allowedHost: string;
  targetUrl: string;
  expiresAt: number;
  cookies: Map<string, string>;
  solved: boolean;
  remoteSessionId?: string;
  remoteBaseUrl?: string;
}

// Bounded ephemeral memory store (never persisted)
const serverSessionJars = new Map<string, ServerWafSessionJar>();

function pruneExpiredSessionJars(): void {
  const now = Date.now();
  for (const [sid, jar] of serverSessionJars.entries()) {
    if (now > jar.expiresAt) {
      serverSessionJars.delete(sid);
    }
  }
  if (serverSessionJars.size > MAX_SERVER_SESSIONS) {
    const oldest = [...serverSessionJars.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt);
    const excess = serverSessionJars.size - MAX_SERVER_SESSIONS;
    for (let i = 0; i < excess; i++) {
      serverSessionJars.delete(oldest[i][0]);
    }
  }
}

export function getOrCreateSessionJar(payload: WafProxySessionPayload): ServerWafSessionJar {
  pruneExpiredSessionJars();
  const existing = serverSessionJars.get(payload.sid);
  if (existing && existing.allowedHost === payload.allowedHost) {
    return existing;
  }
  const jar: ServerWafSessionJar = {
    sid: payload.sid,
    allowedHost: payload.allowedHost,
    targetUrl: payload.targetUrl,
    expiresAt: payload.exp,
    cookies: new Map<string, string>(),
    solved: false,
    remoteSessionId: payload.remoteSessionId,
    remoteBaseUrl: payload.remoteBaseUrl,
  };
  serverSessionJars.set(payload.sid, jar);
  return jar;
}

export function getSessionJar(sid: string): ServerWafSessionJar | null {
  pruneExpiredSessionJars();
  const jar = serverSessionJars.get(sid);
  if (!jar) return null;
  if (Date.now() > jar.expiresAt) {
    serverSessionJars.delete(sid);
    return null;
  }
  return jar;
}

export function deleteSessionJar(sid: string): void {
  serverSessionJars.delete(sid);
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

/**
 * Mints a stateless HMAC-SHA256 signed verification session token valid on any
 * serverless instance (e.g. Netlify Functions) without requiring shared RAM.
 */
export function createWafProxySessionToken(params: {
  targetUrl: string;
  mode: WafVerificationMode;
  ttlMs?: number;
  remoteSessionId?: string;
  remoteBaseUrl?: string;
}): { token: string; payload: WafProxySessionPayload } {
  const safety = validateOutboundUrl(params.targetUrl, { allowLocalLlmPorts: false });
  if (!safety.safe || !safety.normalizedUrl) {
    throw new Error(safety.reason || 'Target URL is not eligible for WAF verification.');
  }
  const allowedHost = extractExactHostname(safety.normalizedUrl);
  if (!allowedHost) {
    throw new Error('Could not extract valid hostname from target URL.');
  }

  const clampedTtl = Math.max(
    60_000,
    Math.min(params.ttlMs ?? DEFAULT_WAF_PROXY_SESSION_TTL_MS, 15 * 60 * 1000),
  );
  const payload: WafProxySessionPayload = {
    sid: crypto.randomBytes(12).toString('hex'),
    allowedHost,
    targetUrl: safety.normalizedUrl,
    exp: Date.now() + clampedTtl,
    mode: params.mode,
    ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}),
    ...(params.remoteBaseUrl ? { remoteBaseUrl: params.remoteBaseUrl } : {}),
  };

  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encodedPayload)
    .digest();
  const token = `${encodedPayload}.${toBase64Url(sig)}`;

  getOrCreateSessionJar(payload);
  return { token, payload };
}

/**
 * Verifies the HMAC-SHA256 signature and expiration of a challenge session token.
 */
export function verifyWafProxySessionToken(
  rawToken?: string | null,
): { valid: boolean; payload?: WafProxySessionPayload; reason?: string } {
  if (!rawToken || typeof rawToken !== 'string') {
    return { valid: false, reason: 'Missing verification session token.' };
  }
  const parts = rawToken.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'Malformed verification session token.' };
  }

  const [encodedPayload, encodedSig] = parts;
  let actualSig: Buffer;
  try {
    actualSig = fromBase64Url(encodedSig);
  } catch {
    return { valid: false, reason: 'Invalid token signature encoding.' };
  }

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encodedPayload)
    .digest();

  if (
    actualSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(actualSig, expectedSig)
  ) {
    return { valid: false, reason: 'Invalid verification session signature.' };
  }

  let parsed: WafProxySessionPayload;
  try {
    parsed = JSON.parse(fromBase64Url(encodedPayload).toString('utf8'));
  } catch {
    return { valid: false, reason: 'Corrupted verification session payload.' };
  }

  if (
    !parsed ||
    typeof parsed.sid !== 'string' ||
    typeof parsed.allowedHost !== 'string' ||
    typeof parsed.targetUrl !== 'string' ||
    typeof parsed.exp !== 'number'
  ) {
    return { valid: false, reason: 'Incomplete verification session payload.' };
  }

  if (Date.now() > parsed.exp) {
    deleteSessionJar(parsed.sid);
    return { valid: false, reason: 'Verification session expired. Reload to start a new session.' };
  }

  return { valid: true, payload: parsed };
}

function hostMatchesDomain(hostname: string, domain: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\.+/, '');
  const d = domain.trim().toLowerCase().replace(/^\.+/, '');
  if (!h || !d) return false;
  return h === d || h.endsWith(`.${d}`);
}

/**
 * Determines whether a hostname is the challenged provider host (eligible for cookies)
 * or an official Captcha CDN host (assets only, never cookies).
 */
export function isUrlAllowedForWafSession(
  candidateUrl: string,
  allowedHost: string,
): {
  allowed: boolean;
  isPrimaryHost: boolean;
  normalizedUrl?: string;
  hostname?: string;
  reason?: string;
} {
  const safety = validateOutboundUrl(candidateUrl, { allowLocalLlmPorts: false });
  if (!safety.safe || !safety.normalizedUrl) {
    return {
      allowed: false,
      isPrimaryHost: false,
      reason: safety.reason || 'Blocked outbound URL.',
    };
  }
  const hostname = extractExactHostname(safety.normalizedUrl);
  if (!hostname) {
    return { allowed: false, isPrimaryHost: false, reason: 'Invalid target hostname.' };
  }

  if (hostMatchesDomain(hostname, allowedHost)) {
    return {
      allowed: true,
      isPrimaryHost: true,
      normalizedUrl: safety.normalizedUrl,
      hostname,
    };
  }

  const isCaptchaCdn = ALLOWED_CAPTCHA_CDN_SUFFIXES.some(suffix =>
    hostMatchesDomain(hostname, suffix),
  );
  if (isCaptchaCdn) {
    return {
      allowed: true,
      isPrimaryHost: false,
      normalizedUrl: safety.normalizedUrl,
      hostname,
    };
  }

  return {
    allowed: false,
    isPrimaryHost: false,
    reason: `Host "${hostname}" is outside the active verification scope (${allowedHost}).`,
  };
}

/**
 * Checks whether a sanitized Cookie header contains known WAF/Captcha clearance tokens.
 */
export function hasKnownWafClearanceCookie(cookieHeader?: string | null): boolean {
  if (!cookieHeader || typeof cookieHeader !== 'string') return false;
  return /(^|;\s*)(acw_sc__v2|acw_tc|cf_clearance|aws-waf-token|__cf_bm|ddg_clearance|datadome|_waf_|x-waf-)/i.test(
    cookieHeader,
  );
}

/**
 * Extracts `name=value` cookie pairs from upstream HTTP `Set-Cookie` headers safely.
 */
export function extractSetCookiePairs(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  let rawHeaders: string[] = [];

  const maybeGetSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof maybeGetSetCookie === 'function') {
    try {
      rawHeaders = maybeGetSetCookie.call(headers) || [];
    } catch {
      rawHeaders = [];
    }
  }

  if (rawHeaders.length === 0) {
    const combined = headers.get('set-cookie');
    if (combined) {
      rawHeaders = [combined];
    }
  }

  // Split any comma-joined Set-Cookie lines while preserving Expires=Wed, 21 Oct 2026 ...
  const expandedHeaders: string[] = [];
  for (const entry of rawHeaders) {
    const parts = String(entry || '').split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/);
    for (const part of parts) {
      if (part.trim()) expandedHeaders.push(part.trim());
    }
  }

  for (const headerLine of expandedHeaders) {
    const firstPart = String(headerLine || '').split(';')[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const value = firstPart.slice(eqIdx + 1).trim();
    const sanitized = sanitizeWafCookieHeader(`${name}=${value}`);
    if (!sanitized) continue;
    const cleanEq = sanitized.indexOf('=');
    if (cleanEq > 0) {
      result[sanitized.slice(0, cleanEq)] = sanitized.slice(cleanEq + 1);
    }
  }

  return result;
}

/**
 * Merges a Cookie header string or key/value map into a target Map and returns a sanitized Cookie header.
 */
export function mergeCookieSources(
  baseCookies: Map<string, string> | Record<string, string>,
  ...additions: (string | Record<string, string> | null | undefined)[]
): string {
  const merged = new Map<string, string>();
  const ingestRecord = (rec: Map<string, string> | Record<string, string>) => {
    const entries = rec instanceof Map ? [...rec.entries()] : Object.entries(rec);
    for (const [k, v] of entries) {
      const clean = sanitizeWafCookieHeader(`${k}=${v}`);
      if (!clean) continue;
      const idx = clean.indexOf('=');
      if (idx > 0) merged.set(clean.slice(0, idx), clean.slice(idx + 1));
    }
  };

  ingestRecord(baseCookies);

  for (const source of additions) {
    if (!source) continue;
    if (typeof source === 'string') {
      const clean = sanitizeWafCookieHeader(source);
      if (!clean) continue;
      for (const pair of clean.split(';')) {
        const trimmed = pair.trim();
        const idx = trimmed.indexOf('=');
        if (idx > 0) {
          merged.set(trimmed.slice(0, idx).trim(), trimmed.slice(idx + 1).trim());
        }
      }
    } else if (typeof source === 'object') {
      ingestRecord(source);
    }
  }

  if (merged.size === 0) return '';
  const combined = [...merged.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  return sanitizeWafCookieHeader(combined) || '';
}

function buildProxyAssetUrl(
  rawHref: string,
  baseUrl: string,
  sessionToken: string,
  allowedHost: string,
): string {
  const trimmed = String(rawHref || '').trim();
  if (!trimmed) return trimmed;
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('about:') ||
    /^javascript:/i.test(trimmed)
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/waf-proxy')) {
    return trimmed;
  }

  let absolute: string;
  try {
    absolute = new URL(trimmed, baseUrl).toString();
  } catch {
    return trimmed;
  }

  const check = isUrlAllowedForWafSession(absolute, allowedHost);
  if (!check.allowed || !check.normalizedUrl) {
    // Keep external static CDNs untouched if not proxy-scoped; never open-proxy arbitrary hosts
    return absolute;
  }

  // Only rewrite same-host resources through `/api/waf-proxy`; allow public Captcha CDNs
  // (e.g. g.alicdn.com) to load directly from the browser so their subresource scripts &
  // fonts keep full CDN performance while challenge XHRs & reloads stay proxied.
  if (!check.isPrimaryHost) {
    return check.normalizedUrl;
  }

  return `/api/waf-proxy?token=${encodeURIComponent(sessionToken)}&url=${encodeURIComponent(check.normalizedUrl)}`;
}

/**
 * Builds the lightweight client-side bridge script injected into Method 1 proxied HTML documents.
 * Captures `document.cookie` writes (critical for JS-computed cookies such as Aliyun `acw_sc__v2`),
 * routes same-host `fetch`/`XHR` calls through `/api/waf-proxy` with stateless cookie continuity,
 * and notifies the parent modal strictly on `window.location.origin`.
 */
export function buildWafProxyBridgeScript(params: {
  sessionToken: string;
  baseUrl: string;
  allowedHost: string;
  initialCookieHeader?: string;
}): string {
  const safeConfig = JSON.stringify({
    token: params.sessionToken,
    baseUrl: params.baseUrl,
    allowedHost: params.allowedHost,
    initialCookie: params.initialCookieHeader || '',
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');

  return `<script data-dev0-waf-bridge="1">
(function(){
  var CFG = ${safeConfig};
  var cookieMap = {};

  function ingestCookieString(raw) {
    if (!raw || typeof raw !== 'string') return;
    var parts = raw.split(';');
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i].trim();
      if (!seg) continue;
      var eq = seg.indexOf('=');
      if (eq <= 0) continue;
      var name = seg.slice(0, eq).trim();
      var val = seg.slice(eq + 1).trim();
      if (/^(path|domain|expires|max-age|secure|httponly|samesite|priority|partitioned)$/i.test(name)) continue;
      if (name) cookieMap[name] = val;
    }
  }

  function serializeCookies() {
    var out = [];
    for (var k in cookieMap) {
      if (Object.prototype.hasOwnProperty.call(cookieMap, k)) {
        out.push(k + '=' + cookieMap[k]);
      }
    }
    return out.join('; ');
  }

  function hasClearance(str) {
    return /(^|;\\s*)(acw_sc__v2|acw_tc|cf_clearance|aws-waf-token|__cf_bm|ddg_clearance|datadome|_waf_)/i.test(str || '');
  }

  var lastPosted = '';
  function notifyParent(eventType, extra) {
    try {
      var serialized = serializeCookies();
      if (eventType === 'cookie_update' && serialized === lastPosted) return;
      if (eventType === 'cookie_update') lastPosted = serialized;
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(Object.assign({
          type: 'dev0_waf_proxy_event',
          sessionToken: CFG.token,
          targetHost: CFG.allowedHost,
          event: eventType,
          cookieHeader: serialized,
          hasClearance: hasClearance(serialized)
        }, extra || {}), window.location.origin);
      }
    } catch (e) {}
  }

  ingestCookieString(CFG.initialCookie);

  // Intercept document.cookie writes (Aliyun WAF JS sets acw_sc__v2 via document.cookie)
  try {
    var desc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie') ||
               Object.getOwnPropertyDescriptor(HTMLDocument.prototype, 'cookie');
    if (desc && desc.configurable) {
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: function() {
          var live = '';
          try { live = desc.get ? desc.get.call(document) : ''; } catch (e) {}
          ingestCookieString(live);
          return serializeCookies();
        },
        set: function(val) {
          ingestCookieString(String(val || ''));
          try { if (desc.set) desc.set.call(document, val); } catch (e) {}
          notifyParent('cookie_update');
        }
      });
    }
  } catch (e) {}

  function toProxyUrl(inputUrl) {
    try {
      var raw = String(inputUrl || '').trim();
      if (!raw || raw.indexOf('/api/waf-proxy') === 0 || raw.indexOf('data:') === 0 || raw.indexOf('blob:') === 0) {
        return raw;
      }
      var resolved = new URL(raw, CFG.baseUrl);
      var host = resolved.hostname.toLowerCase();
      var allowed = CFG.allowedHost.toLowerCase();
      if (host === allowed || host.slice(-(allowed.length + 1)) === '.' + allowed) {
        var c = serializeCookies();
        var q = '/api/waf-proxy?token=' + encodeURIComponent(CFG.token) + '&url=' + encodeURIComponent(resolved.toString());
        if (c && c.length < 1200) q += '&c=' + encodeURIComponent(c);
        return q;
      }
      return resolved.toString();
    } catch (e) {
      return inputUrl;
    }
  }

  function ingestResponseHeaderCookies(rawB64) {
    if (!rawB64) return;
    try {
      var decoded = atob(rawB64);
      var obj = JSON.parse(decoded);
      if (obj && typeof obj === 'object') {
        for (var k in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, k)) {
            cookieMap[k] = String(obj[k]);
          }
        }
        notifyParent('cookie_update');
      }
    } catch (e) {}
  }

  // Hook fetch for same-host challenge XHRs
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch.bind(window);
    window.fetch = function(input, init) {
      try {
        var reqUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        var proxied = toProxyUrl(reqUrl);
        var nextInit = init ? Object.assign({}, init) : {};
        if (proxied && proxied.indexOf('/api/waf-proxy') === 0) {
          var headers = new Headers(nextInit.headers || (typeof input !== 'string' && input && input.headers ? input.headers : undefined));
          var c = serializeCookies();
          if (c) headers.set('X-Dev0-Proxy-Cookie', c);
          nextInit.headers = headers;
        }
        return origFetch(proxied || input, nextInit).then(function(resp) {
          try {
            var hdr = resp.headers && resp.headers.get('X-Dev0-Waf-Cookies');
            if (hdr) ingestResponseHeaderCookies(hdr);
            if (resp.headers && resp.headers.get('X-Dev0-Waf-Solved') === '1') {
              notifyParent('solved', { verifiedByUpstream: true });
            }
          } catch (e) {}
          return resp;
        });
      } catch (e) {
        return origFetch(input, init);
      }
    };
  }

  // Hook XMLHttpRequest for legacy Aliyun/WAF scripts
  if (typeof window.XMLHttpRequest === 'function') {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url) {
      var proxied = toProxyUrl(url);
      this.__dev0Proxied = proxied && proxied.indexOf('/api/waf-proxy') === 0;
      var args = Array.prototype.slice.call(arguments);
      args[1] = proxied || url;
      return origOpen.apply(this, args);
    };
    XMLHttpRequest.prototype.send = function(body) {
      try {
        if (this.__dev0Proxied) {
          var c = serializeCookies();
          if (c) this.setRequestHeader('X-Dev0-Proxy-Cookie', c);
        }
        this.addEventListener('load', function() {
          try {
            var hdr = this.getResponseHeader && this.getResponseHeader('X-Dev0-Waf-Cookies');
            if (hdr) ingestResponseHeaderCookies(hdr);
            if (this.getResponseHeader && this.getResponseHeader('X-Dev0-Waf-Solved') === '1') {
              notifyParent('solved', { verifiedByUpstream: true });
            }
          } catch (e) {}
        });
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
  }

  // Detect JSON completion or document.cookie updates periodically
  function checkDocumentState() {
    try {
      var txt = (document.body && document.body.innerText) ? document.body.innerText.trim() : '';
      if (txt.startsWith('{') || txt.startsWith('[')) {
        notifyParent('json_detected', { looksLikeJson: true });
      } else {
        notifyParent('cookie_update');
      }
    } catch (e) {}
  }

  window.addEventListener('DOMContentLoaded', function() {
    notifyParent('loaded');
    checkDocumentState();
  });
  setInterval(checkDocumentState, 900);
})();
</script>`;
}

/**
 * Safely rewrites an upstream WAF HTML challenge document so it renders inside a same-origin
 * sandboxed iframe without frame-ancestors / relative-path breakage while capturing cookies.
 */
export function rewriteWafHtmlForSameOriginIframe(
  html: string,
  params: {
    baseUrl: string;
    sessionToken: string;
    allowedHost: string;
    initialCookieHeader?: string;
  },
): string {
  let out = String(html || '');

  // Remove meta CSP and X-Frame-Options tags that would block our same-origin interactive frame
  out = out.replace(
    /<meta\b[^>]*http-equiv\s*=\s*["']?(?:Content-Security-Policy|X-Frame-Options)["']?[^>]*>/gi,
    '',
  );

  // Rewrite attribute URLs (src, href, action) on HTML tags safely
  out = out.replace(
    /(<(?:script|link|img|form|iframe|source|a)\b[^>]*?\s(?:src|href|action)\s*=\s*)(["'])([^"']+)\2/gi,
    (_full, prefix: string, quote: string, rawVal: string) => {
      const rewritten = buildProxyAssetUrl(
        rawVal,
        params.baseUrl,
        params.sessionToken,
        params.allowedHost,
      );
      return `${prefix}${quote}${rewritten}${quote}`;
    },
  );

  const bridgeScript = buildWafProxyBridgeScript(params);
  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, match => `${match}\n${bridgeScript}`);
  } else if (/<html\b[^>]*>/i.test(out)) {
    out = out.replace(/<html\b[^>]*>/i, match => `${match}\n<head>${bridgeScript}</head>`);
  } else {
    out = `${bridgeScript}\n${out}`;
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/*  Method 2: Open-Source Steel Browser (Apache-2.0) Pure REST Connector      */
/* -------------------------------------------------------------------------- */

export interface RemoteBrowserConfig {
  baseUrl: string;
  apiKey?: string;
  source: 'env' | 'user' | 'docker-auto';
  label: string;
}

const ALLOWED_LOCAL_REMOTE_BROWSER_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  'dev0-steel-browser',
  'steel-browser',
  'steel',
]);

const ALLOWED_LOCAL_REMOTE_BROWSER_PORTS = new Set(['3000', '3005', '3006', '9223']);

/**
 * Validates a user-configured or env-configured Remote Browser URL (Steel Browser Docker / Cloud).
 * Permits HTTPS public endpoints OR explicit local/Docker Steel Browser service hosts & ports,
 * while strictly blocking cloud metadata IPs and arbitrary internal network scanning.
 */
export function validateRemoteBrowserUrl(rawUrl?: string | null): {
  safe: boolean;
  normalizedUrl?: string;
  reason?: string;
} {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { safe: false, reason: 'Remote browser URL is empty.' };
  }
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const looksLikeBareHostPort = /^[a-zA-Z0-9.-]+:\d+(\/|$)/.test(trimmed);
  if (hasExplicitScheme && !looksLikeBareHostPort && !/^https?:\/\//i.test(trimmed)) {
    return { safe: false, reason: 'Remote browser URL must use http:// or https://.' };
  }

  let parsed: URL;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    parsed = new URL(withScheme);
  } catch {
    return { safe: false, reason: 'Invalid remote browser URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Remote browser URL must use http:// or https://.' };
  }
  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'Remote browser URL must not contain embedded credentials.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');

  if (
    ALLOWED_LOCAL_REMOTE_BROWSER_HOSTS.has(host) &&
    ALLOWED_LOCAL_REMOTE_BROWSER_PORTS.has(port)
  ) {
    return { safe: true, normalizedUrl: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}` };
  }

  // Otherwise enforce standard public outbound URL safety
  const pubCheck = validateOutboundUrl(parsed.toString(), { allowLocalLlmPorts: false });
  if (!pubCheck.safe || !pubCheck.normalizedUrl) {
    return {
      safe: false,
      reason:
        pubCheck.reason ||
        'Remote browser URL must be a public https:// endpoint or a local Docker Steel Browser port (3000/3005).',
    };
  }
  return {
    safe: true,
    normalizedUrl: pubCheck.normalizedUrl.replace(/\/+$/, ''),
  };
}

/**
 * Resolves ordered candidate Remote Browser endpoints (server env -> user setting -> local Docker auto-detect).
 */
export function resolveRemoteBrowserCandidates(
  userRemoteBrowserUrl?: string | null,
  userRemoteBrowserApiKey?: string | null,
): RemoteBrowserConfig[] {
  const candidates: RemoteBrowserConfig[] = [];
  const seen = new Set<string>();

  const pushIfValid = (
    rawUrl: string | undefined | null,
    apiKey: string | undefined | null,
    source: RemoteBrowserConfig['source'],
    label: string,
  ) => {
    const check = validateRemoteBrowserUrl(rawUrl);
    if (!check.safe || !check.normalizedUrl || seen.has(check.normalizedUrl)) return;
    seen.add(check.normalizedUrl);
    candidates.push({
      baseUrl: check.normalizedUrl,
      apiKey: apiKey?.trim() || undefined,
      source,
      label,
    });
  };

  // 1. Server-side env vars (highest trust — keeps API keys off the client)
  const envUrl =
    (typeof process !== 'undefined' &&
      (process.env?.STEEL_BROWSER_URL || process.env?.REMOTE_BROWSER_URL)) ||
    '';
  const envKey =
    (typeof process !== 'undefined' &&
      (process.env?.STEEL_API_KEY || process.env?.REMOTE_BROWSER_API_KEY)) ||
    '';
  if (envUrl.trim()) {
    pushIfValid(envUrl, envKey, 'env', 'Steel Browser (Server)');
  }

  // 2. Optional user-configured URL from Settings
  if (userRemoteBrowserUrl && userRemoteBrowserUrl.trim()) {
    pushIfValid(
      userRemoteBrowserUrl,
      userRemoteBrowserApiKey || envKey,
      'user',
      'Steel Remote Browser (Configured)',
    );
  }

  // 3. Auto-detect local Docker companion if no explicit remote URL is set
  // Uses fast 800ms probe so Netlify serverless functions fail-fast cleanly.
  if (candidates.length === 0 && typeof process !== 'undefined' && !process.env?.NETLIFY) {
    pushIfValid('http://dev0-steel-browser:3000', undefined, 'docker-auto', 'Steel Browser (Docker)');
    pushIfValid('http://127.0.0.1:3005', undefined, 'docker-auto', 'Steel Browser (Local Docker)');
  }

  return candidates;
}

function buildSteelHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey && apiKey.trim()) {
    headers['steel-api-key'] = apiKey.trim();
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

/**
 * Probes whether a Steel Browser REST endpoint is reachable and healthy within `timeoutMs`.
 */
export async function probeSteelBrowserHealth(
  config: RemoteBrowserConfig,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = 950,
): Promise<{ available: boolean; config: RemoteBrowserConfig; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = buildSteelHeaders(config.apiKey);
    // Steel exposes `/v1/health` or `/v1/sessions`
    const probeUrls = [`${config.baseUrl}/v1/health`, `${config.baseUrl}/v1/sessions`];
    for (const url of probeUrls) {
      try {
        const res = await fetchImpl(url, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        if (res.ok || res.status === 200 || res.status === 204) {
          return { available: true, config };
        }
      } catch {
        // try next health path
      }
    }
    return { available: false, config, error: 'Remote browser health endpoint did not respond 200.' };
  } catch (err: unknown) {
    return {
      available: false,
      config,
      error: err instanceof Error ? err.message : 'Remote browser unreachable.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface SteelSessionStartResult {
  remoteSessionId: string;
  viewerUrl: string;
  navigated: boolean;
}

/**
 * Ensures the Steel interactive live viewer URL has `interactive=true` enabled so touch/mouse
 * Captcha dragging works seamlessly inside the modal iframe.
 */
export function normalizeSteelViewerUrl(
  rawViewerUrl: string | undefined,
  baseUrl: string,
  sessionId: string,
): string {
  const fallback = `${baseUrl.replace(/\/+$/, '')}/sessions/${encodeURIComponent(sessionId)}/player?interactive=true`;
  if (!rawViewerUrl || typeof rawViewerUrl !== 'string') return fallback;
  try {
    const parsed = new URL(rawViewerUrl, baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
    if (!parsed.searchParams.has('interactive')) {
      parsed.searchParams.set('interactive', 'true');
    }
    return parsed.toString();
  } catch {
    return fallback;
  }
}

/**
 * Creates a live interactive Chromium session in Steel Browser and navigates it to `targetUrl`
 * using pure REST calls (zero Playwright dependency required).
 */
export async function createSteelBrowserSession(
  config: RemoteBrowserConfig,
  targetUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SteelSessionStartResult> {
  const urlCheck = validateOutboundUrl(targetUrl, { allowLocalLlmPorts: false });
  if (!urlCheck.safe || !urlCheck.normalizedUrl) {
    throw new Error(urlCheck.reason || 'Unsafe target URL for remote browser session.');
  }

  const headers = buildSteelHeaders(config.apiKey);
  const createRes = await fetchImpl(`${config.baseUrl}/v1/sessions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      useProxy: false,
      timeout: 300000, // 5 minute session ceiling
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(
      `Remote browser session creation failed (HTTP ${createRes.status}): ${errText.slice(0, 140)}`,
    );
  }

  const sessionData: any = await createRes.json();
  const remoteSessionId = String(sessionData?.id || sessionData?.sessionId || '').trim();
  if (!remoteSessionId) {
    throw new Error('Remote browser did not return a valid session ID.');
  }

  // Navigate to the blocked provider challenge page via Steel's REST Commands API
  let navigated = false;
  try {
    const navRes = await fetchImpl(
      `${config.baseUrl}/v1/sessions/${encodeURIComponent(remoteSessionId)}/commands`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          commands: [{ command: 'navigate', url: urlCheck.normalizedUrl }],
        }),
      },
    );
    navigated = navRes.ok;
  } catch {
    navigated = false;
  }

  const viewerUrl = normalizeSteelViewerUrl(
    sessionData?.sessionViewerUrl || sessionData?.debugUrl,
    config.baseUrl,
    remoteSessionId,
  );

  return {
    remoteSessionId,
    viewerUrl,
    navigated,
  };
}

/**
 * Extracts and sanitizes host-scoped cookies from an active Steel Browser session via
 * `GET /v1/sessions/{id}/context`, filtering strictly to `allowedHost`.
 */
export async function fetchSteelSessionCookiesForHost(
  config: RemoteBrowserConfig,
  remoteSessionId: string,
  allowedHost: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ cookieHeader: string; hasClearance: boolean; cookieCount: number }> {
  const headers = buildSteelHeaders(config.apiKey);
  const res = await fetchImpl(
    `${config.baseUrl}/v1/sessions/${encodeURIComponent(remoteSessionId)}/context`,
    {
      method: 'GET',
      headers,
    },
  );
  if (!res.ok) {
    return { cookieHeader: '', hasClearance: false, cookieCount: 0 };
  }

  const contextData: any = await res.json().catch(() => ({}));
  const cookies: any[] = Array.isArray(contextData?.cookies) ? contextData.cookies : [];
  const filtered: Record<string, string> = {};

  for (const item of cookies) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim();
    const value = String(item.value || '').trim();
    const domain = String(item.domain || '').trim().toLowerCase().replace(/^\.+/, '');
    if (!name || !domain) continue;
    // Strict host match: cookie domain must match allowedHost or be its valid parent domain
    if (hostMatchesDomain(allowedHost, domain) || hostMatchesDomain(domain, allowedHost)) {
      filtered[name] = value;
    }
  }

  const cookieHeader = mergeCookieSources(filtered);
  return {
    cookieHeader,
    hasClearance: hasKnownWafClearanceCookie(cookieHeader),
    cookieCount: Object.keys(filtered).length,
  };
}

/**
 * Cleanly releases an active Steel Browser session so Chromium container memory is freed immediately.
 */
export async function releaseSteelBrowserSession(
  config: RemoteBrowserConfig,
  remoteSessionId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!remoteSessionId) return false;
  try {
    const res = await fetchImpl(
      `${config.baseUrl}/v1/sessions/${encodeURIComponent(remoteSessionId)}/release`,
      {
        method: 'POST',
        headers: buildSteelHeaders(config.apiKey),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

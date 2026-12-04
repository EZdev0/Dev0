/**
 * Same-Origin Interactive WAF / Captcha Reverse Proxy (`/api/waf-proxy`)
 *
 * Powers Method 1 (Zero-Config Serverless Default on Netlify & Localhost):
 * Renders the challenged upstream WAF HTML page (e.g. Aliyun WAF slider / JS challenge)
 * directly inside the modal's same-origin iframe on any desktop, mobile, or tablet browser.
 *
 * Security Invariants:
 * 1. Every request MUST supply a valid, unexpired HMAC-SHA256 `token` minted by `/api/waf-session`.
 * 2. Outbound URLs are strictly confined to the token's single `allowedHost` (and official Captcha
 *    CDN domains for static assets only). Private networks, localhost, and cloud metadata IPs
 *    are rejected on every initial request and redirect hop via `safeServerFetch`.
 * 3. Cookies are ONLY attached to and captured from `allowedHost` — never forwarded to third-party
 *    CDNs, and upstream `Set-Cookie` headers are NEVER forwarded to Dev0's browser origin.
 * 4. Upstream framing restrictions (`X-Frame-Options`, `Content-Security-Policy`) are stripped
 *    solely inside the sandboxed challenge frame so mobile/tablet browsers can render the slider.
 */

import { detectHtmlOrWafChallenge } from '@/utils/custom-adapter';
import { safeServerFetch } from '@/utils/url-safety';
import {
  extractSetCookiePairs,
  getOrCreateSessionJar,
  hasKnownWafClearanceCookie,
  isUrlAllowedForWafSession,
  mergeCookieSources,
  rewriteWafHtmlForSameOriginIframe,
  verifyWafProxySessionToken,
} from '@/utils/waf-proxy-engine';
import { sanitizeWafCookieHeader } from '@/utils/waf-session';
import {
  enforceApiRateLimit,
  getAdaptiveTimeoutMs,
} from '@/utils/server-rate-limit';

const MAX_PROXY_REQUEST_BYTES = 256 * 1024; // 256 KB cap for Captcha form/XHR payloads
const MAX_PROXY_RESPONSE_BYTES = 4 * 1024 * 1024; // 4 MB cap for proxied assets/HTML

const BROWSER_PROXY_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BASE_SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function renderFriendlyErrorHtml(title: string, detail: string): Response {
  const safeTitle = title.replace(/[<>&"]/g, '');
  const safeDetail = detail.replace(/[<>&"]/g, '');
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    body { margin:0; padding:24px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#0f172a; color:#e2e8f0; display:flex; align-items:center; justify-content:center; min-height:calc(100vh - 48px); }
    .card { max-width:440px; width:100%; background:#1e293b; border:1px solid #334155; border-radius:12px; padding:20px; }
    h1 { margin:0 0 8px 0; font-size:16px; color:#f8fafc; }
    p { margin:0; font-size:13px; line-height:1.55; color:#cbd5e1; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeTitle}</h1>
    <p>${safeDetail}</p>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 403,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...BASE_SECURITY_HEADERS,
    },
  });
}

async function handleWafProxyRequest(req: Request): Promise<Response> {
  const rateLimited = enforceApiRateLimit(req, {
    bucket: 'api_waf_proxy',
    maxRequests: 120,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  try {
    const reqUrl = new URL(req.url);
    const token = reqUrl.searchParams.get('token') || '';
    const verified = verifyWafProxySessionToken(token);
    if (!verified.valid || !verified.payload) {
      return renderFriendlyErrorHtml(
        'Verification Session Expired',
        verified.reason || 'Close and tap Reload Challenge to start a fresh verification session.',
      );
    }

    const payload = verified.payload;
    const jar = getOrCreateSessionJar(payload);

    // Resolve target URL (defaults to the challenged provider URL on initial iframe load)
    const rawSubUrl = reqUrl.searchParams.get('url');
    const candidateTarget = rawSubUrl ? rawSubUrl.trim() : payload.targetUrl;

    const scopeCheck = isUrlAllowedForWafSession(candidateTarget, payload.allowedHost);
    if (!scopeCheck.allowed || !scopeCheck.normalizedUrl) {
      return renderFriendlyErrorHtml(
        'Blocked Outside Verification Scope',
        scopeCheck.reason || 'This request targets a host outside the active provider verification scope.',
      );
    }

    const upstreamUrl = scopeCheck.normalizedUrl;
    const isPrimaryHost = scopeCheck.isPrimaryHost;

    // Gather ephemeral cookies ONLY for the challenged provider host (never for third-party CDNs)
    let outgoingCookieHeader = '';
    if (isPrimaryHost) {
      const headerCookie = sanitizeWafCookieHeader(req.headers.get('x-dev0-proxy-cookie'));
      const queryCookie = sanitizeWafCookieHeader(reqUrl.searchParams.get('c'));
      outgoingCookieHeader = mergeCookieSources(jar.cookies, headerCookie, queryCookie);
      // Persist merged pairs back into warm server jar
      if (outgoingCookieHeader) {
        for (const pair of outgoingCookieHeader.split(';')) {
          const trimmed = pair.trim();
          const eq = trimmed.indexOf('=');
          if (eq > 0) {
            jar.cookies.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
          }
        }
      }
    }

    const method = req.method.toUpperCase();
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': BROWSER_PROXY_UA,
      Accept:
        req.headers.get('accept') ||
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': req.headers.get('accept-language') || 'en-US,en;q=0.9',
    };

    if (isPrimaryHost) {
      try {
        const targetOrigin = new URL(payload.targetUrl).origin;
        upstreamHeaders.Origin = targetOrigin;
        upstreamHeaders.Referer = payload.targetUrl;
      } catch {
        // ignore
      }
      if (outgoingCookieHeader) {
        upstreamHeaders.Cookie = outgoingCookieHeader;
      }
    }

    const reqContentType = req.headers.get('content-type');
    if (reqContentType && method !== 'GET' && method !== 'HEAD') {
      upstreamHeaders['Content-Type'] = reqContentType;
    }

    let reqBody: string | undefined;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const textBody = await req.text().catch(() => '');
      if (textBody.length > MAX_PROXY_REQUEST_BYTES) {
        return Response.json(
          { error: 'Proxied verification payload exceeds limit.' },
          { status: 413, headers: BASE_SECURITY_HEADERS },
        );
      }
      reqBody = textBody;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), getAdaptiveTimeoutMs(14000, 8200));

    try {
      const upstreamRes = await safeServerFetch(
        upstreamUrl,
        {
          method,
          headers: upstreamHeaders,
          ...(reqBody !== undefined ? { body: reqBody } : {}),
          signal: controller.signal,
        },
        { allowLocalLlmPorts: false, maxRedirects: 3 },
      );

      // Extract upstream Set-Cookie pairs ONLY when talking to the primary provider host
      const newlyCaptured: Record<string, string> = isPrimaryHost
        ? extractSetCookiePairs(upstreamRes.headers)
        : {};
      if (isPrimaryHost && Object.keys(newlyCaptured).length > 0) {
        for (const [k, v] of Object.entries(newlyCaptured)) {
          jar.cookies.set(k, v);
        }
      }

      const combinedJarCookie = isPrimaryHost ? mergeCookieSources(jar.cookies) : '';
      const responseHeaders = new Headers(BASE_SECURITY_HEADERS);
      if (isPrimaryHost && Object.keys(newlyCaptured).length > 0) {
        responseHeaders.set(
          'X-Dev0-Waf-Cookies',
          Buffer.from(JSON.stringify(newlyCaptured), 'utf8').toString('base64'),
        );
      }

      const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
      const lowerCt = contentType.toLowerCase();

      // HTML document -> rewrite relative/same-host links & inject same-origin cookie bridge
      if (lowerCt.includes('text/html') || lowerCt.includes('application/xhtml+xml')) {
        const rawHtml = await upstreamRes.text();
        if (rawHtml.length > MAX_PROXY_RESPONSE_BYTES) {
          return renderFriendlyErrorHtml(
            'Challenge Page Too Large',
            'The upstream verification document exceeded the safe size limit.',
          );
        }
        const rewritten = rewriteWafHtmlForSameOriginIframe(rawHtml, {
          baseUrl: upstreamUrl,
          sessionToken: token,
          allowedHost: payload.allowedHost,
          initialCookieHeader: combinedJarCookie,
        });
        responseHeaders.set('Content-Type', 'text/html; charset=utf-8');
        return new Response(rewritten, {
          status: upstreamRes.status,
          headers: responseHeaders,
        });
      }

      // Text / JSON / JS / CSS responses
      if (
        lowerCt.includes('json') ||
        lowerCt.includes('javascript') ||
        lowerCt.includes('text/') ||
        lowerCt.includes('xml')
      ) {
        const text = await upstreamRes.text();
        const wafCheck = detectHtmlOrWafChallenge(text, contentType);
        const trimmed = text.trim();
        const looksJson =
          lowerCt.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[');

        // If the primary host returned clean JSON (even 401/403 without API key) -> WAF cleared!
        if (isPrimaryHost && !wafCheck.isWafChallenge && looksJson) {
          jar.solved = true;
          responseHeaders.set('X-Dev0-Waf-Solved', '1');
        } else if (isPrimaryHost && hasKnownWafClearanceCookie(combinedJarCookie) && !wafCheck.isWafChallenge) {
          jar.solved = true;
          responseHeaders.set('X-Dev0-Waf-Solved', '1');
        }

        // If this was the top-level document load (no `url` param) and upstream already returned JSON,
        // render a clean confirmation frame that immediately notifies the parent modal!
        if (!rawSubUrl && isPrimaryHost && looksJson && !wafCheck.isWafChallenge) {
          const solvedHtml = rewriteWafHtmlForSameOriginIframe(
            `<!doctype html><html><head><meta charset="utf-8" /></head><body style="margin:0;padding:24px;font-family:sans-serif;background:#0f172a;color:#4ade80;display:flex;align-items:center;justify-content:center;min-height:180px;"><div><strong>Verification Complete</strong><p style="color:#cbd5e1;font-size:13px;">Clearance accepted by ${payload.allowedHost}. Retrying your request...</p><pre style="display:none">${trimmed.slice(0, 120).replace(/</g, '&lt;')}</pre></div></body></html>`,
            {
              baseUrl: upstreamUrl,
              sessionToken: token,
              allowedHost: payload.allowedHost,
              initialCookieHeader: combinedJarCookie,
            },
          );
          responseHeaders.set('Content-Type', 'text/html; charset=utf-8');
          responseHeaders.set('X-Dev0-Waf-Solved', '1');
          return new Response(solvedHtml, {
            status: 200,
            headers: responseHeaders,
          });
        }

        responseHeaders.set('Content-Type', contentType);
        return new Response(text, {
          status: upstreamRes.status,
          headers: responseHeaders,
        });
      }

      // Binary assets (Captcha puzzle images, fonts, icons)
      const buf = await upstreamRes.arrayBuffer();
      if (buf.byteLength > MAX_PROXY_RESPONSE_BYTES) {
        return new Response('Asset exceeds safe size limit.', {
          status: 413,
          headers: BASE_SECURITY_HEADERS,
        });
      }
      responseHeaders.set('Content-Type', contentType);
      return new Response(buf, {
        status: upstreamRes.status,
        headers: responseHeaders,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to load verification challenge.';
    return renderFriendlyErrorHtml('Challenge Frame Unavailable', msg);
  }
}

export async function GET(req: Request): Promise<Response> {
  return handleWafProxyRequest(req);
}

export async function POST(req: Request): Promise<Response> {
  return handleWafProxyRequest(req);
}

export async function PUT(req: Request): Promise<Response> {
  return handleWafProxyRequest(req);
}

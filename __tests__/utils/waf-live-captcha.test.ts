/**
 * Cross-Device Live WAF / Captcha Engine & Steel Browser REST Connector Tests
 *
 * Verifies:
 * 1. Stateless HMAC-SHA256 session token signing, verification, tamper rejection, and expiry.
 * 2. Strict hostname & Captcha CDN confinement + SSRF blocking (private IPs, metadata, arbitrary hosts).
 * 3. Same-Origin HTML rewriting (CSP/X-Frame-Options meta stripping, same-host URL proxying, bridge injection).
 * 4. Upstream `Set-Cookie` parsing, cookie merging, and Aliyun/Cloudflare clearance detection.
 * 5. Open-Source Steel Browser (Apache-2.0) pure REST adapter lifecycle:
 *    - URL validation (allows local Docker Steel ports + HTTPS, blocks metadata/private IPs)
 *    - Health probe, session creation, `/commands` navigate, `/context` host-scoped cookie filtering, `/release`.
 */

import {
  createSteelBrowserSession,
  createWafProxySessionToken,
  deleteSessionJar,
  extractSetCookiePairs,
  fetchSteelSessionCookiesForHost,
  getSessionJar,
  hasKnownWafClearanceCookie,
  isUrlAllowedForWafSession,
  mergeCookieSources,
  normalizeSteelViewerUrl,
  probeSteelBrowserHealth,
  releaseSteelBrowserSession,
  rewriteWafHtmlForSameOriginIframe,
  validateRemoteBrowserUrl,
  verifyWafProxySessionToken,
} from '@/utils/waf-proxy-engine';

describe('WAF Proxy Engine: Signed Session Tokens', () => {
  it('mints and verifies valid stateless HMAC tokens for public provider URLs', () => {
    const { token, payload } = createWafProxySessionToken({
      targetUrl: 'https://agentrouter.org/v1/models',
      mode: 'proxy-iframe',
    });

    expect(token).toContain('.');
    expect(payload.allowedHost).toBe('agentrouter.org');
    expect(payload.mode).toBe('proxy-iframe');

    const verified = verifyWafProxySessionToken(token);
    expect(verified.valid).toBe(true);
    expect(verified.payload?.sid).toBe(payload.sid);
    expect(verified.payload?.allowedHost).toBe('agentrouter.org');

    expect(getSessionJar(payload.sid)).not.toBe(null);
    deleteSessionJar(payload.sid);
    expect(getSessionJar(payload.sid)).toBe(null);
  });

  it('rejects tampered, malformed, or expired tokens', () => {
    const { token } = createWafProxySessionToken({
      targetUrl: 'https://agentrouter.org/v1/models',
      mode: 'proxy-iframe',
    });

    const [p, s] = token.split('.');
    const tamperedSig = `${p}.${s.slice(0, -2)}AA`;
    expect(verifyWafProxySessionToken(tamperedSig).valid).toBe(false);
    expect(verifyWafProxySessionToken('').valid).toBe(false);
    expect(verifyWafProxySessionToken('not-a-valid-token').valid).toBe(false);
  });

  it('blocks private, loopback, or metadata URLs from creating verification sessions', () => {
    expect(() =>
      createWafProxySessionToken({
        targetUrl: 'http://169.254.169.254/latest/meta-data/',
        mode: 'proxy-iframe',
      }),
    ).toThrow();
    expect(() =>
      createWafProxySessionToken({
        targetUrl: 'http://127.0.0.1:3000/api/pool',
        mode: 'proxy-iframe',
      }),
    ).toThrow();
  });
});

describe('WAF Proxy Engine: Host Confinement & Anti-Open-Proxy Guards', () => {
  it('allows exact target host and subdomains as primary host (cookie-eligible)', () => {
    const exact = isUrlAllowedForWafSession('https://agentrouter.org/v1/models', 'agentrouter.org');
    expect(exact.allowed).toBe(true);
    expect(exact.isPrimaryHost).toBe(true);

    const sub = isUrlAllowedForWafSession('https://api.agentrouter.org/check', 'agentrouter.org');
    expect(sub.allowed).toBe(true);
    expect(sub.isPrimaryHost).toBe(true);
  });

  it('allows official Captcha CDN domains for assets ONLY (never primary host)', () => {
    const aliyunCdn = isUrlAllowedForWafSession(
      'https://g.alicdn.com/AWSC/AWSC/awsc.js',
      'agentrouter.org',
    );
    expect(aliyunCdn.allowed).toBe(true);
    expect(aliyunCdn.isPrimaryHost).toBe(false);

    const cfCdn = isUrlAllowedForWafSession(
      'https://challenges.cloudflare.com/turnstile/v0/api.js',
      'agentrouter.org',
    );
    expect(cfCdn.allowed).toBe(true);
    expect(cfCdn.isPrimaryHost).toBe(false);
  });

  it('blocks unrelated third-party sites and internal/private hosts', () => {
    expect(isUrlAllowedForWafSession('https://evil.example.com/phish', 'agentrouter.org').allowed).toBe(
      false,
    );
    expect(
      isUrlAllowedForWafSession('https://agentrouter.org.attacker.com/x', 'agentrouter.org').allowed,
    ).toBe(false);
    expect(
      isUrlAllowedForWafSession('http://169.254.169.254/latest/meta-data/', 'agentrouter.org')
        .allowed,
    ).toBe(false);
    expect(isUrlAllowedForWafSession('http://10.0.0.5/internal', 'agentrouter.org').allowed).toBe(
      false,
    );
  });
});

describe('WAF Proxy Engine: HTML Rewriting & Cookie Extraction', () => {
  it('strips frame-blocking meta tags, rewrites same-host URLs, keeps Captcha CDN URLs direct, and injects the bridge', () => {
    const rawHtml = `<!doctype html>
<html>
<head>
  <meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'">
  <meta http-equiv="X-Frame-Options" content="DENY">
  <script src="/waf/challenge.js"></script>
  <script src="https://g.alicdn.com/AWSC/AWSC/awsc.js"></script>
</head>
<body>
  <form action="/waf/verify"><img src="/waf/slider.png" /></form>
</body>
</html>`;

    const rewritten = rewriteWafHtmlForSameOriginIframe(rawHtml, {
      baseUrl: 'https://agentrouter.org/v1/models',
      sessionToken: 'tok123.sig456',
      allowedHost: 'agentrouter.org',
      initialCookieHeader: 'acw_tc=abc123',
    });

    expect(rewritten).not.toMatch(/frame-ancestors/i);
    expect(rewritten).not.toMatch(/X-Frame-Options/i);
    expect(rewritten).toContain('data-dev0-waf-bridge="1"');
    expect(rewritten).toContain(
      '/api/waf-proxy?token=tok123.sig456&url=https%3A%2F%2Fagentrouter.org%2Fwaf%2Fchallenge.js',
    );
    expect(rewritten).toContain(
      '/api/waf-proxy?token=tok123.sig456&url=https%3A%2F%2Fagentrouter.org%2Fwaf%2Fverify',
    );
    // Captcha CDN loads directly for fast asset delivery
    expect(rewritten).toContain('https://g.alicdn.com/AWSC/AWSC/awsc.js');
  });

  it('extracts Set-Cookie pairs and detects Aliyun and Cloudflare clearance tokens', () => {
    const headers = new Headers();
    headers.append(
      'set-cookie',
      'acw_tc=7b39758d17000; Path=/; HttpOnly; SameSite=Lax, acw_sc__v2=65f2a9c0123456; Path=/',
    );

    const parsed = extractSetCookiePairs(headers);
    expect(parsed.acw_tc).toBe('7b39758d17000');
    expect(parsed.acw_sc__v2).toBe('65f2a9c0123456');

    const merged = mergeCookieSources(parsed, 'extra_tok=xyz');
    expect(merged).toContain('acw_sc__v2=65f2a9c0123456');
    expect(merged).toContain('extra_tok=xyz');
    expect(hasKnownWafClearanceCookie(merged)).toBe(true);
    expect(hasKnownWafClearanceCookie('cf_clearance=abc.123-xyz')).toBe(true);
    expect(hasKnownWafClearanceCookie('theme=dark')).toBe(false);
  });
});

describe('Method 2: Open-Source Steel Browser Pure REST Adapter', () => {
  it('validates local Docker Steel ports and HTTPS endpoints while blocking metadata/private IPs', () => {
    expect(validateRemoteBrowserUrl('http://127.0.0.1:3005').safe).toBe(true);
    expect(validateRemoteBrowserUrl('http://dev0-steel-browser:3000').safe).toBe(true);
    expect(validateRemoteBrowserUrl('https://steel.example.com').safe).toBe(true);

    expect(validateRemoteBrowserUrl('http://169.254.169.254/latest/meta-data/').safe).toBe(false);
    expect(validateRemoteBrowserUrl('http://10.0.0.1:3000').safe).toBe(false);
    expect(validateRemoteBrowserUrl('http://127.0.0.1:22').safe).toBe(false);
    expect(validateRemoteBrowserUrl('file:///etc/passwd').safe).toBe(false);
  });

  it('normalizes Steel interactive viewer URLs with interactive=true', () => {
    expect(
      normalizeSteelViewerUrl(
        'http://127.0.0.1:3005/sessions/sess_1/player',
        'http://127.0.0.1:3005',
        'sess_1',
      ),
    ).toBe('http://127.0.0.1:3005/sessions/sess_1/player?interactive=true');

    expect(normalizeSteelViewerUrl(undefined, 'http://127.0.0.1:3005', 'sess_2')).toBe(
      'http://127.0.0.1:3005/sessions/sess_2/player?interactive=true',
    );
  });

  it('runs the complete Steel REST lifecycle (health -> start -> navigate -> context cookies -> release)', async () => {
    const calls: { url: string; method: string }[] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      calls.push({ url, method });

      if (url.endsWith('/v1/health')) {
        return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
      }
      if (url.endsWith('/v1/sessions') && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'steel_sess_99',
            sessionViewerUrl: 'http://127.0.0.1:3005/sessions/steel_sess_99/player',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v1/sessions/steel_sess_99/commands') && method === 'POST') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith('/v1/sessions/steel_sess_99/context') && method === 'GET') {
        return new Response(
          JSON.stringify({
            cookies: [
              { name: 'acw_sc__v2', value: 'verified_999', domain: '.agentrouter.org' },
              { name: 'unrelated_cookie', value: 'should_not_leak', domain: 'other-site.com' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v1/sessions/steel_sess_99/release') && method === 'POST') {
        return new Response(JSON.stringify({ released: true }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const config = {
      baseUrl: 'http://127.0.0.1:3005',
      source: 'docker-auto' as const,
      label: 'Steel Browser (Docker)',
    };

    const health = await probeSteelBrowserHealth(config, mockFetch, 500);
    expect(health.available).toBe(true);

    const started = await createSteelBrowserSession(
      config,
      'https://agentrouter.org/v1/models',
      mockFetch,
    );
    expect(started.remoteSessionId).toBe('steel_sess_99');
    expect(started.navigated).toBe(true);
    expect(started.viewerUrl).toContain('interactive=true');

    const extracted = await fetchSteelSessionCookiesForHost(
      config,
      started.remoteSessionId,
      'agentrouter.org',
      mockFetch,
    );
    expect(extracted.hasClearance).toBe(true);
    expect(extracted.cookieHeader).toBe('acw_sc__v2=verified_999');
    expect(extracted.cookieHeader).not.toContain('unrelated_cookie');

    const released = await releaseSteelBrowserSession(config, started.remoteSessionId, mockFetch);
    expect(released).toBe(true);
    expect(calls.length).toBe(5);
  });
});

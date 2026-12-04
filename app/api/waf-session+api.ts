/**
 * Cross-Device Live WAF Verification Session Orchestrator (`/api/waf-session`)
 *
 * Manages the Hybrid 2-Method Live Captcha lifecycle:
 * - `capabilities`: Fast readiness probe for Method 2 (open-source Steel Browser Docker/Cloud)
 *   and Method 1 (built-in Same-Origin Interactive Captcha Proxy).
 * - `start`: Auto-selects Method 2 when a healthy remote browser is available, otherwise
 *   launches Method 1 immediately with an HMAC-signed single-host 10-minute session token.
 * - `status`: Checks Method 2 Steel Browser `/context` cookies or Method 1 captured cookies,
 *   verifies clearance against the challenged upstream URL (confirming non-WAF JSON response),
 *   auto-releases finished remote browser sessions, and returns the sanitized host-scoped Cookie.
 * - `release`: Cleanly terminates active Steel Browser sessions and purges in-memory jars.
 *
 * Security:
 * - Strictly validates all outbound URLs against SSRF / private-IP / metadata ranges.
 * - Never persists cookies or API keys; always emits `Cache-Control: no-store` and `nosniff`.
 */

import { detectHtmlOrWafChallenge } from '@/utils/custom-adapter';
import { safeServerFetch, validateOutboundUrl } from '@/utils/url-safety';
import {
  createSteelBrowserSession,
  createWafProxySessionToken,
  deleteSessionJar,
  fetchSteelSessionCookiesForHost,
  getSessionJar,
  hasKnownWafClearanceCookie,
  mergeCookieSources,
  probeSteelBrowserHealth,
  releaseSteelBrowserSession,
  RemoteBrowserConfig,
  resolveRemoteBrowserCandidates,
  verifyWafProxySessionToken,
} from '@/utils/waf-proxy-engine';
import { sanitizeWafCookieHeader } from '@/utils/waf-session';
import {
  enforceApiRateLimit,
  getAdaptiveTimeoutMs,
} from '@/utils/server-rate-limit';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const BROWSER_PROBE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function findHealthyRemoteBrowser(
  userRemoteBrowserUrl?: string,
  userRemoteBrowserApiKey?: string,
): Promise<{ config: RemoteBrowserConfig | null; testedCount: number }> {
  const candidates = resolveRemoteBrowserCandidates(userRemoteBrowserUrl, userRemoteBrowserApiKey);
  if (candidates.length === 0) {
    return { config: null, testedCount: 0 };
  }
  const results = await Promise.all(
    candidates.map(cfg => probeSteelBrowserHealth(cfg, fetch, 950)),
  );
  const healthy = results.find(r => r.available);
  return {
    config: healthy ? healthy.config : null,
    testedCount: candidates.length,
  };
}

/**
 * Verifies whether a captured host-scoped cookie header actually clears the upstream WAF.
 * Note: An HTTP 401/403/404 JSON response (because the probe omits the user's API key)
 * proves the WAF/Captcha challenge has been passed cleanly!
 */
async function probeUpstreamWafClearance(
  targetUrl: string,
  cookieHeader: string,
): Promise<{ cleared: boolean; status: number; isWafStillActive: boolean }> {
  const cleanCookie = sanitizeWafCookieHeader(cookieHeader);
  if (!cleanCookie) {
    return { cleared: false, status: 0, isWafStillActive: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), getAdaptiveTimeoutMs(6000, 3500));
  try {
    const res = await safeServerFetch(
      targetUrl,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent': BROWSER_PROBE_UA,
          Cookie: cleanCookie,
        },
        signal: controller.signal,
      },
      { allowLocalLlmPorts: false, maxRedirects: 2 },
    );

    const contentType = res.headers.get('content-type') || '';
    const rawText = await res.text().catch(() => '');
    const wafCheck = detectHtmlOrWafChallenge(rawText, contentType);
    const trimmed = rawText.trim();
    const looksJson =
      contentType.toLowerCase().includes('json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[');

    const cleared = !wafCheck.isWafChallenge && (looksJson || !wafCheck.isHtml);
    return {
      cleared,
      status: res.status,
      isWafStillActive: wafCheck.isWafChallenge,
    };
  } catch {
    return { cleared: false, status: 0, isWafStillActive: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: Request): Promise<Response> {
  const rateLimited = enforceApiRateLimit(req, {
    bucket: 'api_waf_session',
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim() : '';
    const userRemoteUrl =
      typeof body?.remoteBrowserUrl === 'string' ? body.remoteBrowserUrl.trim() : undefined;
    const userRemoteApiKey =
      typeof body?.remoteBrowserApiKey === 'string' ? body.remoteBrowserApiKey.trim() : undefined;

    /* ---------------------------------------------------------------------- */
    /*  1. Capabilities Check                                                 */
    /* ---------------------------------------------------------------------- */
    if (action === 'capabilities') {
      const { config: healthyRemote } = await findHealthyRemoteBrowser(
        userRemoteUrl,
        userRemoteApiKey,
      );
      return Response.json(
        {
          ok: true,
          proxyAvailable: true,
          remoteBrowserAvailable: Boolean(healthyRemote),
          remoteBrowserLabel: healthyRemote?.label || null,
          remoteBrowserSource: healthyRemote?.source || null,
          recommendedMode: healthyRemote ? 'remote-browser' : 'proxy-iframe',
        },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    /* ---------------------------------------------------------------------- */
    /*  2. Start Verification Session (Method 2 auto-preferred -> Method 1)   */
    /* ---------------------------------------------------------------------- */
    if (action === 'start') {
      const rawTargetUrl = typeof body?.targetUrl === 'string' ? body.targetUrl.trim() : '';
      const preferredMode =
        body?.preferredMode === 'remote-browser' || body?.preferredMode === 'proxy-iframe'
          ? (body.preferredMode as 'remote-browser' | 'proxy-iframe')
          : 'auto';

      const urlCheck = validateOutboundUrl(rawTargetUrl, { allowLocalLlmPorts: false });
      if (!urlCheck.safe || !urlCheck.normalizedUrl) {
        return Response.json(
          {
            ok: false,
            error: urlCheck.reason || 'Blocked or invalid verification target URL.',
          },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }

      // Attempt Method 2 (Steel Browser Docker / Cloud) when preferred or auto-detected
      let remoteFallbackWarning: string | undefined;
      if (preferredMode === 'auto' || preferredMode === 'remote-browser') {
        const { config: healthyRemote } = await findHealthyRemoteBrowser(
          userRemoteUrl,
          userRemoteApiKey,
        );
        if (healthyRemote) {
          try {
            const started = await createSteelBrowserSession(healthyRemote, urlCheck.normalizedUrl);
            const { token, payload } = createWafProxySessionToken({
              targetUrl: urlCheck.normalizedUrl,
              mode: 'remote-browser',
              remoteSessionId: started.remoteSessionId,
              remoteBaseUrl: healthyRemote.baseUrl,
            });
            return Response.json(
              {
                ok: true,
                mode: 'remote-browser',
                sessionToken: token,
                remoteSessionId: started.remoteSessionId,
                viewerUrl: started.viewerUrl,
                navigated: started.navigated,
                allowedHost: payload.allowedHost,
                targetUrl: payload.targetUrl,
                expiresAt: payload.exp,
                engineLabel: healthyRemote.label,
              },
              { status: 200, headers: NO_STORE_HEADERS },
            );
          } catch (err: unknown) {
            remoteFallbackWarning =
              err instanceof Error ? err.message : 'Remote browser session could not start.';
            if (preferredMode === 'remote-browser') {
              return Response.json(
                {
                  ok: false,
                  error: remoteFallbackWarning,
                  proxyAvailable: true,
                },
                { status: 502, headers: NO_STORE_HEADERS },
              );
            }
          }
        } else if (preferredMode === 'remote-browser') {
          return Response.json(
            {
              ok: false,
              error:
                'No open-source Steel Browser instance is reachable. Start the Docker companion or configure a Steel URL in Settings, or use the Built-in Live Captcha Frame.',
              proxyAvailable: true,
            },
            { status: 503, headers: NO_STORE_HEADERS },
          );
        }
      }

      // Method 1 (Serverless Default): Built-in Same-Origin Interactive Captcha Proxy
      const { token, payload } = createWafProxySessionToken({
        targetUrl: urlCheck.normalizedUrl,
        mode: 'proxy-iframe',
      });

      return Response.json(
        {
          ok: true,
          mode: 'proxy-iframe',
          sessionToken: token,
          iframeUrl: `/api/waf-proxy?token=${encodeURIComponent(token)}`,
          allowedHost: payload.allowedHost,
          targetUrl: payload.targetUrl,
          expiresAt: payload.exp,
          engineLabel: 'Built-in Live Captcha Frame',
          ...(remoteFallbackWarning ? { note: remoteFallbackWarning } : {}),
        },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    /* ---------------------------------------------------------------------- */
    /*  3. Poll Session Status & Auto-Verify Clearance                        */
    /* ---------------------------------------------------------------------- */
    if (action === 'status' || action === 'verify') {
      const sessionToken = typeof body?.sessionToken === 'string' ? body.sessionToken.trim() : '';
      const clientCookieHeader =
        typeof body?.clientCookieHeader === 'string' ? body.clientCookieHeader.trim() : '';
      const forceVerify = action === 'verify' || body?.forceVerify === true;

      const verified = verifyWafProxySessionToken(sessionToken);
      if (!verified.valid || !verified.payload) {
        return Response.json(
          {
            ok: false,
            expired: true,
            error: verified.reason || 'Invalid or expired verification session.',
          },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }

      const payload = verified.payload;
      const jar = getSessionJar(payload.sid);

      // Method 2: Pull live host cookies from Steel Browser `/v1/sessions/{id}/context`
      if (payload.mode === 'remote-browser' && payload.remoteSessionId && payload.remoteBaseUrl) {
        const candidates = resolveRemoteBrowserCandidates(
          userRemoteUrl || payload.remoteBaseUrl,
          userRemoteApiKey,
        );
        const matchingConfig: RemoteBrowserConfig =
          candidates.find(c => c.baseUrl === payload.remoteBaseUrl) || {
            baseUrl: payload.remoteBaseUrl,
            apiKey: userRemoteApiKey,
            source: 'user',
            label: 'Steel Remote Browser',
          };

        const extracted = await fetchSteelSessionCookiesForHost(
          matchingConfig,
          payload.remoteSessionId,
          payload.allowedHost,
        );

        let solved = false;
        let verifiedByUpstream = false;
        let upstreamStatus = 0;

        if (extracted.cookieHeader && (extracted.hasClearance || forceVerify || extracted.cookieCount > 0)) {
          const probe = await probeUpstreamWafClearance(payload.targetUrl, extracted.cookieHeader);
          verifiedByUpstream = probe.cleared;
          upstreamStatus = probe.status;
          // Solved if upstream returned non-WAF JSON OR known clearance cookie was issued & not explicitly rejected as WAF
          solved = probe.cleared || (extracted.hasClearance && !probe.isWafStillActive);
        }

        if (solved && extracted.cookieHeader) {
          // Immediately free remote Chromium session memory once clearance is captured
          await releaseSteelBrowserSession(matchingConfig, payload.remoteSessionId);
          deleteSessionJar(payload.sid);
        }

        return Response.json(
          {
            ok: true,
            mode: 'remote-browser',
            solved,
            verifiedByUpstream,
            upstreamStatus,
            hasClearance: extracted.hasClearance,
            cookieCount: extracted.cookieCount,
            ...(solved && extracted.cookieHeader ? { cookieHeader: extracted.cookieHeader } : {}),
            expiresAt: payload.exp,
          },
          { status: 200, headers: NO_STORE_HEADERS },
        );
      }

      // Method 1: Combine server jar cookies + stateless client-bridge cookies
      const mergedCookie = mergeCookieSources(
        jar?.cookies || new Map<string, string>(),
        clientCookieHeader || undefined,
      );
      const hasClearance = hasKnownWafClearanceCookie(mergedCookie);

      let solved = Boolean(jar?.solved && mergedCookie);
      let verifiedByUpstream = Boolean(jar?.solved);
      let upstreamStatus = 0;

      if (mergedCookie && (hasClearance || forceVerify || jar?.solved)) {
        const probe = await probeUpstreamWafClearance(payload.targetUrl, mergedCookie);
        verifiedByUpstream = probe.cleared;
        upstreamStatus = probe.status;
        solved = probe.cleared || (hasClearance && !probe.isWafStillActive) || Boolean(jar?.solved);
        if (solved && jar) {
          jar.solved = true;
        }
      }

      return Response.json(
        {
          ok: true,
          mode: 'proxy-iframe',
          solved,
          verifiedByUpstream,
          upstreamStatus,
          hasClearance,
          ...(mergedCookie ? { cookieHeader: mergedCookie } : {}),
          expiresAt: payload.exp,
        },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    /* ---------------------------------------------------------------------- */
    /*  4. Release / Cleanup Session                                          */
    /* ---------------------------------------------------------------------- */
    if (action === 'release') {
      const sessionToken = typeof body?.sessionToken === 'string' ? body.sessionToken.trim() : '';
      const verified = verifyWafProxySessionToken(sessionToken);
      if (verified.valid && verified.payload) {
        const payload = verified.payload;
        if (payload.mode === 'remote-browser' && payload.remoteSessionId && payload.remoteBaseUrl) {
          const candidates = resolveRemoteBrowserCandidates(
            userRemoteUrl || payload.remoteBaseUrl,
            userRemoteApiKey,
          );
          const matchingConfig: RemoteBrowserConfig =
            candidates.find(c => c.baseUrl === payload.remoteBaseUrl) || {
              baseUrl: payload.remoteBaseUrl,
              apiKey: userRemoteApiKey,
              source: 'user',
              label: 'Steel Remote Browser',
            };
          await releaseSteelBrowserSession(matchingConfig, payload.remoteSessionId);
        }
        deleteSessionJar(payload.sid);
      }
      return Response.json({ ok: true, released: true }, { status: 200, headers: NO_STORE_HEADERS });
    }

    return Response.json(
      { ok: false, error: 'Unsupported action. Expected capabilities, start, status, verify, or release.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  } catch (err: unknown) {
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'WAF verification session error.',
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

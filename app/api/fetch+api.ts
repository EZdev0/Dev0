import { ExpoRequest } from 'expo-router/server';
import { safeServerFetch, validateOutboundUrl } from '@/utils/url-safety';
import {
  enforceApiRateLimit,
  getAdaptiveTimeoutMs,
  isServerlessNetlifyRuntime,
} from '@/utils/server-rate-limit';

export async function GET(request: ExpoRequest) {
  const rateLimited = enforceApiRateLimit(request, {
    bucket: 'api_fetch',
    maxRequests: 40,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const startedAt = Date.now();
  const maxTotalBudgetMs = isServerlessNetlifyRuntime() ? 8200 : 25000;
  const hasBudget = () => Date.now() - startedAt < maxTotalBudgetMs;

  try {
    const requestUrl = new URL(request.url);
    const targetUrl = requestUrl.searchParams.get('url');

    if (!targetUrl || !targetUrl.trim()) {
      return Response.json(
        { error: 'Query parameter url is required' },
        { status: 400, headers: { 'X-Content-Type-Options': 'nosniff' } },
      );
    }

    const urlCheck = validateOutboundUrl(targetUrl);
    if (!urlCheck.safe || !urlCheck.normalizedUrl) {
      return Response.json(
        { error: urlCheck.reason || 'Blocked or invalid target URL' },
        { status: 400 },
      );
    }

    const cleanUrl = urlCheck.normalizedUrl;

    // Stage 1: Jina AI Reader (returns clean Markdown/text)
    try {
      const jinaResp = await safeServerFetch(
        `https://r.jina.ai/${cleanUrl}`,
        {
          headers: {
            Accept: 'text/plain',
            'X-Return-Format': 'markdown',
          },
          signal: AbortSignal.timeout(getAdaptiveTimeoutMs(7000, 2700)),
        },
        { allowLocalLlmPorts: false, maxRedirects: 2 },
      );
      if (jinaResp.ok) {
        const jinaText = (await jinaResp.text()).trim();
        if (jinaText.length > 40) {
          return new Response(jinaText.slice(0, 12000), {
            status: 200,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'public, max-age=300',
              'X-Content-Type-Options': 'nosniff',
            },
          });
        }
      }
    } catch (e) {
      console.error('[fetch+api] Jina Reader fallback error:', e);
    }

    // Stage 2: Direct server-side fetch with hop-by-hop redirect validation
    if (hasBudget()) {
      try {
        const resp = await safeServerFetch(
          cleanUrl,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              Accept: 'text/html,text/plain,application/json,*/*',
            },
            signal: AbortSignal.timeout(getAdaptiveTimeoutMs(8000, 2700)),
          },
          { allowLocalLlmPorts: false, maxRedirects: 3 },
        );

        if (resp.ok) {
          const text = await resp.text();
          if (text && text.trim().length > 0) {
            return new Response(text, {
              status: 200,
              headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Cache-Control': 'public, max-age=300',
                'X-Content-Type-Options': 'nosniff',
              },
            });
          }
        }
      } catch (e) {
        console.error('[fetch+api] Direct fetch error:', e);
      }
    }

    // Stage 3: Rotating public CORS proxies
    const proxyUrls = [
      `https://api.allorigins.win/raw?url=${encodeURIComponent(cleanUrl)}`,
      `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(cleanUrl)}`,
    ];

    for (const proxyUrl of proxyUrls) {
      if (!hasBudget()) break;
      try {
        const proxyResp = await safeServerFetch(
          proxyUrl,
          {
            headers: { Accept: 'text/html,text/plain,*/*' },
            signal: AbortSignal.timeout(getAdaptiveTimeoutMs(7000, 2200)),
          },
          { allowLocalLlmPorts: false, maxRedirects: 2 },
        );
        if (proxyResp.ok) {
          const text = await proxyResp.text();
          if (text && text.trim().length > 20) {
            return new Response(text, {
              status: 200,
              headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Cache-Control': 'public, max-age=300',
                'X-Content-Type-Options': 'nosniff',
              },
            });
          }
        }
      } catch (e) {
        console.error('[fetch+api] Proxy error:', e);
      }
    }

    return Response.json({ error: 'All fetch strategies failed for target URL' }, { status: 502 });
  } catch (error: any) {
    console.error('[fetch+api] Server error:', error);
    return Response.json({ error: error.message || 'Internal Fetch Error' }, { status: 500 });
  }
}


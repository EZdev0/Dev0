/**
 * Universal CORS-Safe Multi-Protocol & Custom-Format AI Server Proxy (`/api/openai-proxy`)
 *
 * Supports ALL major AI protocols AND user-defined Custom Formats without browser CORS failures:
 * - `openai-chat` (`/v1/chat/completions` or Perplexity `/chat/completions`, `Authorization: Bearer`)
 * - `openai-responses` (`/v1/responses`, `Authorization: Bearer`)
 * - `anthropic` (`/v1/messages`, `x-api-key` + `anthropic-version`)
 * - `gemini` (`/v1beta/models/{model}:generateContent`, `x-goog-api-key`)
 * - `cohere` (`/v2/chat`, `Authorization: Bearer`)
 * - `ollama` (`/api/chat`, optional `Authorization: Bearer` for remote Ollama instances)
 * - `custom-format` (exact validated user `chatUrl`, custom auth header, sanitized extra headers)
 * - Optional `diagnosticMode: true` for live Settings connection testing with exact status,
 *   latency, resolved URL, auth header label, and secret-redacted raw response preview.
 *
 * Security Invariants:
 * 1. Strictly blocks loopback, localhost, RFC 1918 private networks, link-local / cloud metadata IPs,
 *    and non-HTTP(S) schemes via `validateOutboundUrl(..., { allowLocalLlmPorts: false })` + `safeServerFetch`.
 * 2. Normalizes endpoint paths cleanly via `resolveProviderChatUrl` so double `/v1/v1` never occurs.
 * 3. Strictly validates headers (blocking Cookie, Host, X-Forwarded-*, etc.), caps body size at 2 MB,
 *    redacts secrets from diagnostic payloads, and always returns `Cache-Control: no-store` +
 *    `X-Content-Type-Options: nosniff`.
 */

import { CustomAuthType } from '@/types';
import {
  detectHtmlOrWafChallenge,
  isAllowedCustomHeaderName,
  parseSseStreamResponse,
  redactSecretsForDiagnostics,
  sanitizeExtraHeaders,
} from '@/utils/custom-adapter';
import {
  detectEndpointProtocol,
  ResolvedProtocolType,
  resolveProviderChatUrl,
  safeServerFetch,
  validateOutboundUrl,
} from '@/utils/url-safety';
import {
  buildWafChallengeDescriptor,
  sanitizeWafCookieHeader,
} from '@/utils/waf-session';
import {
  enforceApiRateLimit,
  getAdaptiveTimeoutMs,
} from '@/utils/server-rate-limit';

const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB cap
const STANDARD_ALLOWED_EXTRA_HEADERS = new Set([
  'http-referer',
  'x-title',
  'anthropic-version',
  'anthropic-beta',
]);
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function applyAuthHeaders(
  headers: Record<string, string>,
  protocol: ResolvedProtocolType | 'custom-format',
  apiKey: string,
  customAuth?: {
    authType?: CustomAuthType;
    authHeaderName?: string;
    authPrefix?: string;
  },
): string {
  const cleanKey = apiKey && apiKey !== 'rork_builtin' ? apiKey : '';

  if (protocol === 'custom-format' && customAuth?.authType) {
    const authType = customAuth.authType;
    if (authType === 'none' || !cleanKey) return 'none';
    if (authType === 'x-api-key') {
      headers['x-api-key'] = cleanKey;
      return 'x-api-key';
    }
    if (authType === 'x-goog-api-key') {
      headers['x-goog-api-key'] = cleanKey;
      return 'x-goog-api-key';
    }
    if (
      authType === 'custom-header' &&
      customAuth.authHeaderName &&
      isAllowedCustomHeaderName(customAuth.authHeaderName)
    ) {
      const prefix = typeof customAuth.authPrefix === 'string' ? customAuth.authPrefix : '';
      headers[customAuth.authHeaderName] = `${prefix}${cleanKey}`;
      return customAuth.authHeaderName;
    }
    headers.Authorization = `Bearer ${cleanKey}`;
    return 'Authorization: Bearer';
  }

  if (protocol === 'anthropic') {
    headers['anthropic-version'] = headers['anthropic-version'] || '2023-06-01';
    if (cleanKey) {
      headers['x-api-key'] = cleanKey;
      return 'x-api-key';
    }
    return 'none';
  }

  if (protocol === 'gemini') {
    if (cleanKey) {
      headers['x-goog-api-key'] = cleanKey;
      return 'x-goog-api-key';
    }
    return 'none';
  }

  if (cleanKey) {
    headers.Authorization = `Bearer ${cleanKey}`;
    return 'Authorization: Bearer';
  }
  return 'none';
}

export async function POST(req: Request): Promise<Response> {
  const rateLimited = enforceApiRateLimit(req, {
    bucket: 'api_openai_proxy',
    maxRequests: 35,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const started = Date.now();
  try {
    const rawText = await req.text();
    if (rawText.length > MAX_PAYLOAD_BYTES) {
      return Response.json(
        { error: { message: 'Request payload exceeds 2 MB limit.' } },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return Response.json(
        { error: { message: 'Invalid JSON request body.' } },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const rawEndpoint = typeof parsed?.endpoint === 'string' ? parsed.endpoint.trim() : '';
    if (!rawEndpoint) {
      return Response.json(
        { error: { message: 'Missing endpoint URL.' } },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const modelName =
      typeof parsed?.model === 'string'
        ? parsed.model.trim()
        : String(parsed?.body?.model || '').trim();
    const rawProtocol = typeof parsed?.protocol === 'string' ? parsed.protocol.trim() : 'auto';
    const isCustomFormat = rawProtocol === 'custom-format';
    const diagnosticMode = parsed?.diagnosticMode === true;

    const expandedRawEndpoint = isCustomFormat
      ? rawEndpoint.replace(/\{\{model\}\}/g, encodeURIComponent(modelName || 'default'))
      : rawEndpoint;

    const preSafety = validateOutboundUrl(expandedRawEndpoint, { allowLocalLlmPorts: false });
    if (!preSafety.safe || !preSafety.normalizedUrl) {
      return Response.json(
        { error: { message: preSafety.reason || 'Blocked or invalid external endpoint URL.' } },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const resolvedProtocol: ResolvedProtocolType | 'custom-format' = isCustomFormat
      ? 'custom-format'
      : detectEndpointProtocol(preSafety.normalizedUrl, rawProtocol);

    const resolvedTarget = isCustomFormat
      ? preSafety.normalizedUrl
      : resolveProviderChatUrl(
          preSafety.normalizedUrl,
          resolvedProtocol as ResolvedProtocolType,
          modelName,
        );

    const safety = validateOutboundUrl(resolvedTarget, { allowLocalLlmPorts: false });
    if (!safety.safe || !safety.normalizedUrl) {
      return Response.json(
        { error: { message: safety.reason || 'Blocked or invalid external endpoint URL.' } },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const upstreamBody = parsed?.body;
    if (!upstreamBody || typeof upstreamBody !== 'object' || Array.isArray(upstreamBody)) {
      return Response.json(
        { error: { message: 'Missing or invalid upstream request payload.' } },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const apiKey = typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    if (parsed?.extraHeaders && typeof parsed.extraHeaders === 'object' && !Array.isArray(parsed.extraHeaders)) {
      if (isCustomFormat) {
        Object.assign(headers, sanitizeExtraHeaders(parsed.extraHeaders));
      } else {
        for (const [key, value] of Object.entries(parsed.extraHeaders)) {
          if (
            STANDARD_ALLOWED_EXTRA_HEADERS.has(key.toLowerCase()) &&
            typeof value === 'string' &&
            value.trim().length > 0 &&
            value.length <= 200
          ) {
            headers[key] = value.trim();
          }
        }
      }
    }

    const authHeaderUsed = applyAuthHeaders(
      headers,
      resolvedProtocol,
      apiKey,
      parsed?.customAuth && typeof parsed.customAuth === 'object' ? parsed.customAuth : undefined,
    );

    // Optional ephemeral host-scoped WAF clearance cookie (strictly validated; stripped on any redirect hop)
    const wafClearanceCookie = sanitizeWafCookieHeader(parsed?.wafClearanceCookie);
    if (wafClearanceCookie) {
      headers.Cookie = wafClearanceCookie;
    }

    const alternateBaseUrls = Array.isArray(parsed?.alternateBaseUrls)
      ? parsed.alternateBaseUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];

    const controller = new AbortController();
    const timeoutMs = diagnosticMode
      ? getAdaptiveTimeoutMs(25000, 8400)
      : getAdaptiveTimeoutMs(110000, 9200);
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const upstream = await safeServerFetch(
        safety.normalizedUrl,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(upstreamBody),
          signal: controller.signal,
        },
        { allowLocalLlmPorts: false, maxRedirects: 3 },
      );

      const responseText = await upstream.text();
      const contentType = upstream.headers.get('content-type') || 'application/json';
      const latencyMs = Date.now() - started;
      const wafCheck = detectHtmlOrWafChallenge(responseText, contentType);

      const wafDescriptor = wafCheck.isWafChallenge
        ? buildWafChallengeDescriptor({
            targetUrl: safety.normalizedUrl,
            vendor: wafCheck.vendor,
            message: wafCheck.message,
            isHtml: wafCheck.isHtml,
            isWafChallenge: true,
            alternateBaseUrls,
          })
        : null;

      if (diagnosticMode) {
        let parsedJson: any = null;
        let extractedSseReply: string | undefined;
        if (!wafCheck.isHtml && !wafCheck.isWafChallenge) {
          try {
            parsedJson = JSON.parse(responseText);
          } catch {
            const sse = parseSseStreamResponse(responseText);
            if (sse.isSse) {
              extractedSseReply = sse.content || sse.reasoning || '';
              parsedJson = sse.finalResponse || {
                output_text: sse.content,
                reasoning: sse.reasoning,
              };
            } else {
              parsedJson = null;
            }
          }
        }
        return Response.json(
          {
            ok: upstream.ok && !wafCheck.isHtml && !wafCheck.isWafChallenge,
            status: upstream.status,
            latencyMs,
            resolvedUrl: safety.normalizedUrl,
            protocol: resolvedProtocol,
            authHeaderUsed,
            contentType,
            wafChallenge: wafDescriptor || (wafCheck.isHtml ? wafCheck : null),
            rawPreview: redactSecretsForDiagnostics(responseText.slice(0, 1200), apiKey),
            parsedJson,
            ...(extractedSseReply ? { extractedReply: extractedSseReply } : {}),
          },
          { status: 200, headers: NO_STORE_HEADERS },
        );
      }

      if (wafCheck.isWafChallenge) {
        return Response.json(
          {
            error: {
              message:
                wafCheck.message ||
                `Blocked by ${wafCheck.vendor || 'WAF Captcha'} (HTML challenge returned instead of JSON).`,
              code: 'WAF_CHALLENGE_BLOCKED',
              vendor: wafCheck.vendor,
              wafChallenge: wafDescriptor,
            },
          },
          { status: 502, headers: NO_STORE_HEADERS },
        );
      }

      if (wafCheck.isHtml && !responseText.trim().startsWith('{')) {
        return Response.json(
          {
            error: {
              message:
                wafCheck.message ||
                'Endpoint returned a regular HTML webpage instead of API JSON (not a Captcha). Verify your endpoint path (e.g. /v1/responses or /v1/chat/completions) and Protocol setting.',
              code: 'HTML_NOT_JSON',
              vendor: 'HTML Web Page',
            },
          },
          { status: 502, headers: NO_STORE_HEADERS },
        );
      }

      return new Response(responseText, {
        status: upstream.status,
        headers: {
          'Content-Type': contentType,
          ...NO_STORE_HEADERS,
        },
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const message = isAbort
      ? 'Upstream AI endpoint timed out.'
      : err instanceof Error
        ? err.message
        : 'Upstream proxy request failed.';
    return Response.json(
      { error: { message } },
      { status: isAbort ? 504 : 502, headers: NO_STORE_HEADERS },
    );
  }
}

/**
 * Universal Multi-Protocol Model Discovery & Auto-Probe Proxy (`/api/models`)
 *
 * Supports live model discovery across ALL major AI protocols AND arbitrary custom formats:
 * - OpenAI-compatible (`/v1/models` or `/models` with `Authorization: Bearer`)
 * - Anthropic native (`/v1/models` with `x-api-key` + `anthropic-version`)
 * - Google Gemini native (`/v1beta/models` with `x-goog-api-key`, strips `models/` prefix)
 * - Cohere native (`/v1/models` with `Authorization: Bearer`, filters chat endpoints)
 * - Ollama native (`/api/tags` with automatic `/v1/models` fallback)
 * - Custom Format Adapter (custom `modelsUrl`, auth header, extra headers, dot-path extractor)
 * - Automatic Multi-Protocol Probe when pasting any unknown URL (`protocol: 'auto'`)
 *   returning full per-attempt diagnostics (URL, status, latency, redacted error preview, hint).
 *
 * Security:
 * - Validates every outbound URL and redirect hop via `validateOutboundUrl` + `safeServerFetch`.
 * - Allows localhost/127.0.0.1 ONLY on explicit local LLM ports (1234, 11434, 8080, 8000).
 * - Redacts secrets from all diagnostic previews, enforces header allowlist, and returns
 *   `Cache-Control: no-store` + `X-Content-Type-Options: nosniff`.
 */

import { CustomAuthType } from '@/types';
import {
  detectHtmlOrWafChallenge,
  extractModelsFromAnyResponse,
  isAllowedCustomHeaderName,
  NormalizedDiscoveredModel,
  redactSecretsForDiagnostics,
  sanitizeExtraHeaders,
} from '@/utils/custom-adapter';
import {
  detectEndpointProtocol,
  isLocalEndpointUrl,
  ResolvedProtocolType,
  resolveOpenAIModelsUrl,
  resolveProviderModelsUrl,
  resolveRelativeProviderUrl,
  safeServerFetch,
  validateOutboundUrl,
} from '@/utils/url-safety';
import {
  buildWafChallengeDescriptor,
  sanitizeWafCookieHeader,
  WafChallengeDescriptor,
} from '@/utils/waf-session';
import {
  enforceApiRateLimit,
  getAdaptiveTimeoutMs,
} from '@/utils/server-rate-limit';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export interface ModelProbeAttempt {
  url: string;
  protocol: string;
  authStyle: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  modelCount: number;
  wafVendor?: string;
  errorPreview?: string;
}

interface ProbeSpec {
  url: string;
  protocol: ResolvedProtocolType | 'custom-format';
  authType: CustomAuthType;
  authHeaderName?: string;
  authPrefix?: string;
  extraHeaders?: Record<string, string>;
  modelsResponsePath?: string;
  modelIdField?: string;
  modelNameField?: string;
}

function defaultAuthTypeForProtocol(protocol: ResolvedProtocolType): CustomAuthType {
  if (protocol === 'anthropic') return 'x-api-key';
  if (protocol === 'gemini') return 'x-goog-api-key';
  if (protocol === 'ollama') return 'none';
  return 'bearer';
}

function buildProbeHeaders(
  spec: ProbeSpec,
  apiKey: string,
  wafClearanceCookie?: string | null,
): { headers: Record<string, string>; authStyle: string } {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...sanitizeExtraHeaders(spec.extraHeaders),
  };
  if (wafClearanceCookie) {
    headers.Cookie = wafClearanceCookie;
  }
  const cleanKey = apiKey && apiKey !== 'rork_builtin' ? apiKey : '';

  if (spec.protocol === 'anthropic' || spec.authType === 'x-api-key') {
    headers['anthropic-version'] = headers['anthropic-version'] || '2023-06-01';
  }

  if (!cleanKey || spec.authType === 'none') {
    return { headers, authStyle: 'none' };
  }

  if (spec.authType === 'x-api-key') {
    headers['x-api-key'] = cleanKey;
    return { headers, authStyle: 'x-api-key' };
  }
  if (spec.authType === 'x-goog-api-key') {
    headers['x-goog-api-key'] = cleanKey;
    return { headers, authStyle: 'x-goog-api-key' };
  }
  if (spec.authType === 'custom-header' && spec.authHeaderName && isAllowedCustomHeaderName(spec.authHeaderName)) {
    const prefix = typeof spec.authPrefix === 'string' ? spec.authPrefix : '';
    headers[spec.authHeaderName] = `${prefix}${cleanKey}`;
    return { headers, authStyle: spec.authHeaderName };
  }

  headers.Authorization = `Bearer ${cleanKey}`;
  return { headers, authStyle: 'Authorization: Bearer' };
}

function buildRootModelsUrl(rawEndpoint: string): string {
  try {
    const parsed = new URL(rawEndpoint);
    return `${parsed.origin}/models`;
  } catch {
    return '';
  }
}

function buildDiagnosticHint(attempts: ModelProbeAttempt[]): string {
  if (attempts.length === 0) return 'Enter a valid https:// endpoint URL to discover models.';
  const realWafAttempt = attempts.find(a => a.wafVendor && a.wafVendor !== 'HTML Web Page');
  if (realWafAttempt) {
    return `Blocked by ${realWafAttempt.wafVendor}: the provider returned an HTML Captcha/WAF challenge instead of JSON. Try "Solve Captcha / Verify & Retry" or "Direct Browser Test".`;
  }
  const plainHtmlAttempt = attempts.find(a => a.wafVendor === 'HTML Web Page');
  if (plainHtmlAttempt) {
    return 'Endpoint returned a regular HTML webpage instead of JSON. Verify the exact API path (e.g. /v1/models or leave Models URL blank to auto-probe) — this is not a Captcha block.';
  }
  const statuses = attempts.map(a => a.status);
  if (statuses.includes(401)) {
    return 'HTTP 401 Unauthorized: API key missing, invalid, or wrong Auth Header (try switching between Bearer, x-api-key, or x-goog-api-key in Custom Format).';
  }
  if (statuses.includes(403)) {
    return 'HTTP 403 Forbidden: Your key lacks permission or the upstream gateway blocked the request (check region/key permissions or Custom Format headers).';
  }
  if (statuses.every(s => s === 404 || s === 405)) {
    return 'HTTP 404/405: This provider does not expose a standard /models listing endpoint. You can type your exact Model ID in the Model Picker or set a custom Models URL in Custom Format.';
  }
  if (statuses.includes(429)) {
    return 'HTTP 429 Rate Limited: The provider rate-limited this request. Wait a moment and retry.';
  }
  if (statuses.some(s => s === 0 || s >= 500)) {
    return 'Network/Server Error: Could not reach the upstream server. Verify the URL is online and reachable.';
  }
  return 'The endpoint returned 200 OK but no recognizable models array was found. Set a custom "Models JSON Path" in Custom Format.';
}

async function runSingleProbe(
  spec: ProbeSpec,
  apiKey: string,
  signal: AbortSignal,
  wafClearanceCookie?: string | null,
): Promise<{
  ok: boolean;
  status: number;
  data: NormalizedDiscoveredModel[];
  attempt: ModelProbeAttempt;
  rawPreview?: string;
  wafChallenge?: WafChallengeDescriptor;
}> {
  const started = Date.now();
  const urlCheck = validateOutboundUrl(spec.url, { allowLocalLlmPorts: true });
  if (!urlCheck.safe || !urlCheck.normalizedUrl) {
    const reason = urlCheck.reason || 'Blocked or invalid endpoint URL';
    return {
      ok: false,
      status: 400,
      data: [],
      attempt: {
        url: spec.url,
        protocol: spec.protocol,
        authStyle: spec.authType,
        status: 400,
        ok: false,
        latencyMs: Date.now() - started,
        modelCount: 0,
        errorPreview: reason,
      },
    };
  }

  const { headers, authStyle } = buildProbeHeaders(spec, apiKey, wafClearanceCookie);

  try {
    const upstream = await safeServerFetch(
      urlCheck.normalizedUrl,
      {
        method: 'GET',
        headers,
        signal,
      },
      { allowLocalLlmPorts: true, maxRedirects: 3 },
    );

    const latencyMs = Date.now() - started;
    const contentType = upstream.headers.get('content-type') || '';
    const rawText = await upstream.text().catch(() => '');
    const redactedPreview = redactSecretsForDiagnostics(rawText.slice(0, 320), apiKey);
    const wafCheck = detectHtmlOrWafChallenge(rawText, contentType);

    if (!upstream.ok) {
      return {
        ok: false,
        status: upstream.status,
        data: [],
        rawPreview: redactedPreview,
        attempt: {
          url: urlCheck.normalizedUrl,
          protocol: spec.protocol,
          authStyle,
          status: upstream.status,
          ok: false,
          latencyMs,
          modelCount: 0,
          ...(wafCheck.vendor ? { wafVendor: wafCheck.vendor } : {}),
          errorPreview: wafCheck.isWafChallenge
            ? `${wafCheck.vendor} (HTTP ${upstream.status}): blocked with HTML challenge`
            : `HTTP ${upstream.status}${redactedPreview ? `: ${redactedPreview.slice(0, 180)}` : ''}`,
        },
      };
    }

    if (wafCheck.isWafChallenge) {
      const wafChallenge = buildWafChallengeDescriptor({
        targetUrl: urlCheck.normalizedUrl,
        vendor: wafCheck.vendor,
        message: wafCheck.message,
        isHtml: wafCheck.isHtml,
        isWafChallenge: true,
      });
      return {
        ok: false,
        status: upstream.status,
        data: [],
        rawPreview: redactedPreview,
        wafChallenge,
        attempt: {
          url: urlCheck.normalizedUrl,
          protocol: spec.protocol,
          authStyle,
          status: upstream.status,
          ok: false,
          latencyMs,
          modelCount: 0,
          wafVendor: wafCheck.vendor || 'Web Application Firewall (Captcha)',
          errorPreview: wafCheck.message || `Blocked by ${wafCheck.vendor || 'WAF Captcha'}`,
        },
      };
    }

    if (wafCheck.isHtml) {
      return {
        ok: false,
        status: upstream.status,
        data: [],
        rawPreview: redactedPreview,
        attempt: {
          url: urlCheck.normalizedUrl,
          protocol: spec.protocol,
          authStyle,
          status: upstream.status,
          ok: false,
          latencyMs,
          modelCount: 0,
          wafVendor: 'HTML Web Page',
          errorPreview:
            'Endpoint returned website HTML instead of API JSON (not a Captcha). Check the API base path or leave Models URL blank to auto-probe.',
        },
      };
    }

    let parsedJson: any = null;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        status: upstream.status,
        data: [],
        rawPreview: redactedPreview,
        attempt: {
          url: urlCheck.normalizedUrl,
          protocol: spec.protocol,
          authStyle,
          status: upstream.status,
          ok: false,
          latencyMs,
          modelCount: 0,
          errorPreview: `Expected JSON response, received: ${redactedPreview.slice(0, 140)}`,
        },
      };
    }

    const models = extractModelsFromAnyResponse(
      parsedJson,
      spec.modelsResponsePath,
      spec.modelIdField,
      spec.modelNameField,
    );

    return {
      ok: true,
      status: upstream.status,
      data: models,
      rawPreview: redactedPreview,
      attempt: {
        url: urlCheck.normalizedUrl,
        protocol: spec.protocol,
        authStyle,
        status: upstream.status,
        ok: models.length > 0,
        latencyMs,
        modelCount: models.length,
        ...(models.length === 0 ? { errorPreview: '200 OK but 0 models matched in response JSON' } : {}),
      },
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - started;
    const errMsg = redactSecretsForDiagnostics(
      err instanceof Error ? err.message : 'Network error',
      apiKey,
    );
    return {
      ok: false,
      status: 0,
      data: [],
      attempt: {
        url: urlCheck.normalizedUrl,
        protocol: spec.protocol,
        authStyle,
        status: 0,
        ok: false,
        latencyMs,
        modelCount: 0,
        errorPreview: errMsg.slice(0, 180),
      },
    };
  }
}

export async function POST(req: Request): Promise<Response> {
  const rateLimited = enforceApiRateLimit(req, {
    bucket: 'api_models',
    maxRequests: 45,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  try {
    const body = await req.json().catch(() => ({}));
    const rawEndpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    const rawBaseUrl = typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : '';
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    const rawProtocol = typeof body?.protocol === 'string' ? body.protocol.trim() : 'auto';
    const customFormat =
      body?.customFormat && typeof body.customFormat === 'object' ? body.customFormat : null;
    const autoProbe = body?.autoProbe !== false;
    const wafClearanceCookie = sanitizeWafCookieHeader(body?.wafClearanceCookie);
    const alternateBaseUrls = Array.isArray(body?.alternateBaseUrls)
      ? body.alternateBaseUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];

    const anchorBase =
      rawBaseUrl ||
      (customFormat?.chatUrl ? String(customFormat.chatUrl).trim() : '') ||
      (/^https?:\/\//i.test(rawEndpoint) ? rawEndpoint : '');

    const resolvedCustomModelsUrl =
      rawProtocol === 'custom-format' && customFormat?.modelsUrl
        ? resolveRelativeProviderUrl(anchorBase, String(customFormat.modelsUrl).trim())
        : '';

    const resolvedEndpointInput = rawEndpoint.startsWith('/')
      ? resolveRelativeProviderUrl(anchorBase, rawEndpoint)
      : rawEndpoint;

    const effectiveEndpoint = resolvedCustomModelsUrl || resolvedEndpointInput || anchorBase;

    if (!effectiveEndpoint) {
      return Response.json(
        { data: [], diagnostics: { attempts: [], hint: 'No endpoint URL provided.' } },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    const preCheck = validateOutboundUrl(effectiveEndpoint, { allowLocalLlmPorts: true });
    if (!preCheck.safe || !preCheck.normalizedUrl) {
      return Response.json(
        {
          error: preCheck.reason || 'Blocked or invalid endpoint URL',
          data: [],
          diagnostics: {
            attempts: [],
            hint: preCheck.reason || 'Blocked or invalid endpoint URL',
          },
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const resolvedProtocol = detectEndpointProtocol(
      preCheck.normalizedUrl,
      rawProtocol === 'custom-format' ? 'auto' : rawProtocol,
    );
    const primaryUrl =
      rawProtocol === 'custom-format' && customFormat?.modelsUrl
        ? preCheck.normalizedUrl
        : resolveProviderModelsUrl(preCheck.normalizedUrl, resolvedProtocol);

    const urlCheck = validateOutboundUrl(primaryUrl, { allowLocalLlmPorts: true });
    if (!urlCheck.safe || !urlCheck.normalizedUrl) {
      return Response.json(
        {
          error: urlCheck.reason || 'Blocked or invalid endpoint URL',
          data: [],
          diagnostics: { attempts: [], hint: urlCheck.reason || 'Blocked or invalid endpoint URL' },
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const probeQueue: ProbeSpec[] = [];
    const seenKeys = new Set<string>();
    const enqueue = (spec: ProbeSpec) => {
      if (!spec.url) return;
      const key = `${spec.url}::${spec.authType}::${spec.authHeaderName || ''}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      probeQueue.push(spec);
    };

    // 1. Primary spec (explicit Custom Format or resolved protocol)
    if (customFormat && rawProtocol === 'custom-format') {
      enqueue({
        url: urlCheck.normalizedUrl,
        protocol: 'custom-format',
        authType: customFormat.authType || defaultAuthTypeForProtocol(resolvedProtocol),
        authHeaderName: customFormat.authHeaderName,
        authPrefix: customFormat.authPrefix,
        extraHeaders: customFormat.extraHeaders,
        modelsResponsePath: customFormat.modelsResponsePath,
        modelIdField: customFormat.modelIdField,
        modelNameField: customFormat.modelNameField,
      });
    } else {
      enqueue({
        url: urlCheck.normalizedUrl,
        protocol: resolvedProtocol,
        authType: defaultAuthTypeForProtocol(resolvedProtocol),
      });
    }

    // 2. Smart auto-probe fallbacks when protocol === 'auto' or Ollama/OpenAI hybrid
    const shouldMultiProbe =
      autoProbe &&
      (rawProtocol === 'auto' || rawProtocol === 'custom-format' || resolvedProtocol === 'ollama');

    if (shouldMultiProbe) {
      const openAiModelsUrl = resolveOpenAIModelsUrl(preCheck.normalizedUrl);
      enqueue({
        url: openAiModelsUrl,
        protocol: 'openai-chat',
        authType: 'bearer',
      });

      const rootModelsUrl = buildRootModelsUrl(preCheck.normalizedUrl);
      if (rootModelsUrl) {
        enqueue({
          url: rootModelsUrl,
          protocol: 'openai-chat',
          authType: 'bearer',
        });
      }

      if (apiKey && rawProtocol === 'auto') {
        enqueue({
          url: resolveProviderModelsUrl(preCheck.normalizedUrl, 'anthropic'),
          protocol: 'anthropic',
          authType: 'x-api-key',
        });
        enqueue({
          url: resolveProviderModelsUrl(preCheck.normalizedUrl, 'gemini'),
          protocol: 'gemini',
          authType: 'x-goog-api-key',
        });
      }

      if (isLocalEndpointUrl(preCheck.normalizedUrl) || preCheck.normalizedUrl.includes(':11434')) {
        enqueue({
          url: resolveProviderModelsUrl(preCheck.normalizedUrl, 'ollama'),
          protocol: 'ollama',
          authType: 'none',
        });
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), getAdaptiveTimeoutMs(16000, 8200));
    const attempts: ModelProbeAttempt[] = [];
    let lastRawPreview = '';
    let lastErrorStatus = 200;
    let lastErrorMessage = '';
    let detectedWafChallenge: WafChallengeDescriptor | undefined;

    try {
      // Cap total attempts at 5 so auto-probing always stays fast (< 3s typical)
      for (const spec of probeQueue.slice(0, 5)) {
        const res = await runSingleProbe(spec, apiKey, controller.signal, wafClearanceCookie);
        attempts.push(res.attempt);
        if (res.rawPreview) lastRawPreview = res.rawPreview;
        if (res.wafChallenge && !detectedWafChallenge) {
          detectedWafChallenge = {
            ...res.wafChallenge,
            suggestedAlternateUrls: alternateBaseUrls,
          };
        }

        if (res.ok && res.data.length > 0) {
          return Response.json(
            {
              data: res.data,
              modelsUrl: res.attempt.url,
              protocol: res.attempt.protocol,
              diagnostics: {
                attempts,
                detectedProtocol: res.attempt.protocol,
                detectedModelsUrl: res.attempt.url,
                authStyle: res.attempt.authStyle,
                hint: `Success: loaded ${res.data.length} models via ${res.attempt.protocol} (${res.attempt.latencyMs}ms).`,
              },
            },
            { status: 200, headers: NO_STORE_HEADERS },
          );
        }

        if (!res.ok) {
          lastErrorStatus = res.status;
          lastErrorMessage = res.attempt.errorPreview || `HTTP ${res.status}`;
        }
      }

      const hint = buildDiagnosticHint(attempts);
      return Response.json(
        {
          data: [],
          status: lastErrorStatus,
          modelsUrl: urlCheck.normalizedUrl,
          protocol: resolvedProtocol,
          error: lastErrorMessage || hint,
          ...(detectedWafChallenge ? { wafChallenge: detectedWafChallenge } : {}),
          diagnostics: {
            attempts,
            detectedProtocol: resolvedProtocol,
            detectedModelsUrl: urlCheck.normalizedUrl,
            hint,
            rawPreview: lastRawPreview || undefined,
            ...(detectedWafChallenge ? { wafChallenge: detectedWafChallenge } : {}),
          },
        },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Model discovery failed';
    return Response.json(
      {
        data: [],
        warning: msg,
        error: msg,
        diagnostics: { attempts: [], hint: msg },
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }
}

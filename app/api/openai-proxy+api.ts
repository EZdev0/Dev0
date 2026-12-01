/**
 * CORS-Safe Server-Side Proxy for External OpenAI-Compatible Endpoints (`/api/openai-proxy`)
 *
 * Security Invariants:
 * 1. Strictly blocks loopback, localhost, RFC 1918 private networks, link-local / cloud metadata IPs,
 *    and non-HTTP(S) schemes via `validateOutboundUrl(..., { allowLocalLlmPorts: false })`.
 * 2. Normalizes endpoint paths via `resolveOpenAIChatCompletionsUrl` so double `/v1/v1` or
 *    `/v1/chat/v1/chat/completions` URLs cannot occur.
 * 3. Never logs raw API keys or Authorization headers and returns `Cache-Control: no-store`.
 */

import { resolveOpenAIChatCompletionsUrl, safeServerFetch, validateOutboundUrl } from '@/utils/url-safety';

const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB cap
const ALLOWED_EXTRA_HEADERS = new Set(['http-referer', 'x-title']);

export async function POST(req: Request): Promise<Response> {
  try {
    const rawText = await req.text();
    if (rawText.length > MAX_PAYLOAD_BYTES) {
      return Response.json(
        { error: { message: 'Request payload exceeds 2 MB limit.' } },
        { status: 413, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return Response.json(
        { error: { message: 'Invalid JSON request body.' } },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const rawEndpoint = typeof parsed?.endpoint === 'string' ? parsed.endpoint.trim() : '';
    if (!rawEndpoint) {
      return Response.json(
        { error: { message: 'Missing endpoint URL.' } },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const preSafety = validateOutboundUrl(rawEndpoint, { allowLocalLlmPorts: false });
    if (!preSafety.safe || !preSafety.normalizedUrl) {
      return Response.json(
        { error: { message: preSafety.reason || 'Blocked or invalid external endpoint URL.' } },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const resolvedTarget = resolveOpenAIChatCompletionsUrl(preSafety.normalizedUrl);
    const safety = validateOutboundUrl(resolvedTarget, { allowLocalLlmPorts: false });
    if (!safety.safe || !safety.normalizedUrl) {
      return Response.json(
        { error: { message: safety.reason || 'Blocked or invalid external endpoint URL.' } },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const upstreamBody = parsed?.body;
    if (!upstreamBody || typeof upstreamBody !== 'object' || Array.isArray(upstreamBody)) {
      return Response.json(
        { error: { message: 'Missing or invalid upstream request payload.' } },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const apiKey = typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (apiKey && apiKey !== 'rork_builtin') {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    if (parsed?.extraHeaders && typeof parsed.extraHeaders === 'object' && !Array.isArray(parsed.extraHeaders)) {
      for (const [key, value] of Object.entries(parsed.extraHeaders)) {
        if (
          ALLOWED_EXTRA_HEADERS.has(key.toLowerCase()) &&
          typeof value === 'string' &&
          value.trim().length > 0 &&
          value.length <= 200
        ) {
          headers[key] = value.trim();
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 110000);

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
      return new Response(responseText, {
        status: upstream.status,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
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
      { status: isAbort ? 504 : 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

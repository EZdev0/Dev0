import { resolveOpenAIModelsUrl, safeServerFetch, validateOutboundUrl } from '@/utils/url-safety';

export async function POST(req: Request): Promise<Response> {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEndpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';

    if (!rawEndpoint) {
      return Response.json({ data: [] }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
    }

    const preCheck = validateOutboundUrl(rawEndpoint, { allowLocalLlmPorts: true });
    if (!preCheck.safe || !preCheck.normalizedUrl) {
      return Response.json(
        { error: preCheck.reason || 'Blocked or invalid endpoint URL', data: [] },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const modelsUrlCandidate = resolveOpenAIModelsUrl(preCheck.normalizedUrl);
    const urlCheck = validateOutboundUrl(modelsUrlCandidate, { allowLocalLlmPorts: true });
    if (!urlCheck.safe || !urlCheck.normalizedUrl) {
      return Response.json(
        { error: urlCheck.reason || 'Blocked or invalid endpoint URL', data: [] },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const modelsUrl = urlCheck.normalizedUrl;

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (apiKey && apiKey !== 'rork_builtin') {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    try {
      const upstream = await safeServerFetch(
        modelsUrl,
        {
          method: 'GET',
          headers,
          signal: controller.signal,
        },
        { allowLocalLlmPorts: true, maxRedirects: 3 },
      );

      if (!upstream.ok) {
        const errSnippet = (await upstream.text().catch(() => '')).slice(0, 200);
        return Response.json(
          {
            data: [],
            status: upstream.status,
            modelsUrl,
            error: `Endpoint returned HTTP ${upstream.status}${errSnippet ? `: ${errSnippet}` : ''}`,
          },
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      }

      const json = await upstream.json().catch(() => ({ data: [] }));
      const list = Array.isArray(json)
        ? json
        : Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.models)
            ? json.models
            : [];

      return Response.json(
        { data: list, modelsUrl },
        { status: 200, headers: { 'Cache-Control': 'no-store' } },
      );
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Model discovery failed';
    return Response.json(
      { data: [], warning: msg, error: msg },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

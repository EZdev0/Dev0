/**
 * Outbound URL & SSRF Protection Utilities for Dev0 Server API Routes
 *
 * Blocks server-side requests to loopback, RFC 1918 private networks, link-local / cloud metadata
 * endpoints (169.254.169.254, metadata.google.internal, fd00::/8, fe80::/10, ::1), and non-HTTP(S)
 * schemes. Optionally allows explicit local LLM runtime ports (Ollama 11434, LM Studio 1234,
 * Local OpenAI-Compatible 8080) on localhost/127.0.0.1 for `/api/models` discovery only.
 */

export interface UrlSafetyOptions {
  /** Allow localhost / 127.0.0.1 ONLY on known local LLM server ports (1234, 11434, 8080). */
  allowLocalLlmPorts?: boolean;
}

export interface UrlSafetyResult {
  safe: boolean;
  normalizedUrl?: string;
  reason?: string;
}

const ALLOWED_LOCAL_LLM_PORTS = new Set(['1234', '11434', '8080', '8000']);

const BLOCKED_EXACT_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'metadata.goog',
  'instance-data',
  '169.254.169.254',
  '0.0.0.0',
  '::1',
  '[::1]',
  '::',
  '[::]',
]);

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function parseIpv4Octets(host: string): number[] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  const parts = host.split('.').map(p => Number(p));
  if (parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

/**
 * Detects decimal/hex/octal encoded IPv4 obfuscations like `2130706433` or `0x7f000001`.
 */
function isNumericOrObfuscatedIp(host: string): boolean {
  if (/^\d+$/.test(host)) return true;
  if (/^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^0\d+(\.0?\d+){1,3}$/.test(host)) return true;
  return false;
}

function isPrivateOrReservedIpv4(octets: number[]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(host: string): boolean {
  const lower = stripBrackets(host).toLowerCase();
  if (!lower.includes(':')) return false;
  if (lower === '::1' || lower === '::' || lower.startsWith('::ffff:')) {
    // Check IPv4-mapped IPv6 addresses such as ::ffff:127.0.0.1 or ::ffff:169.254.169.254
    const mappedV4 = lower.startsWith('::ffff:') ? lower.slice(7) : '';
    const v4Octets = mappedV4 ? parseIpv4Octets(mappedV4) : null;
    if (v4Octets) return isPrivateOrReservedIpv4(v4Octets);
    return true;
  }
  // fc00::/7 (Unique Local Addresses: fc.. or fd..)
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  // fe80::/10 (Link-local: fe80..febf)
  if (/^fe[89ab]/i.test(lower)) return true;
  // ff00::/8 (Multicast)
  if (lower.startsWith('ff')) return true;
  return false;
}

function normalizeCandidateScheme(rawUrl: string): string {
  let candidate = (rawUrl || '').trim();
  if (!candidate) return '';
  if (candidate.startsWith('ttps://')) candidate = 'https://' + candidate.slice(7);
  else if (candidate.startsWith('ttp://')) candidate = 'http://' + candidate.slice(6);

  if (candidate.startsWith('/')) {
    return candidate;
  }

  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate);
  const looksLikeBareHostPort = /^[a-zA-Z0-9.-]+:\d+(\/|$)/.test(candidate);
  if (!hasExplicitScheme || looksLikeBareHostPort) {
    const lower = candidate.toLowerCase();
    const isBareLocal =
      lower.startsWith('localhost') ||
      lower.startsWith('127.0.0.1') ||
      lower.startsWith('0.0.0.0') ||
      lower.startsWith('[::1]');
    return (isBareLocal ? 'http://' : 'https://') + candidate;
  }
  return candidate;
}

/**
 * Returns true if the URL points to localhost, loopback, `.local`, or an RFC 1918 LAN IP.
 * Browser clients fetch these directly so local Ollama / LM Studio / vLLM servers work even
 * when Dev0 is hosted on Netlify or Cloud Run, while server-side proxies strictly block them.
 */
export function isLocalEndpointUrl(rawUrl: string): boolean {
  const candidate = normalizeCandidateScheme(rawUrl);
  if (!candidate || candidate.startsWith('/')) return false;
  try {
    const parsed = new URL(candidate);
    const host = stripBrackets(parsed.hostname.toLowerCase());
    if (
      host === 'localhost' ||
      host === 'localhost.localdomain' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local')
    ) {
      return true;
    }
    const v4 = parseIpv4Octets(host);
    if (v4) {
      const [a, b] = v4;
      if (a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Returns true when the URL targets loopback (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`).
 */
export function isLoopbackEndpointUrl(rawUrl: string): boolean {
  const candidate = normalizeCandidateScheme(rawUrl);
  if (!candidate || candidate.startsWith('/')) return false;
  try {
    const parsed = new URL(candidate);
    const host = stripBrackets(parsed.hostname.toLowerCase());
    return (
      host === 'localhost' ||
      host === 'localhost.localdomain' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.localhost')
    );
  } catch {
    return false;
  }
}

/**
 * Returns true when the URL targets a LAN / private-network host (e.g. `192.168.x.x`, `10.x.x.x`,
 * `172.16-31.x.x`, or `.local`) rather than loopback. Browsers strictly block `https://` pages
 * (such as Netlify deployments) from calling `http://192.168.x.x` as Mixed Active Content.
 */
export function isLanIpEndpointUrl(rawUrl: string): boolean {
  return isLocalEndpointUrl(rawUrl) && !isLoopbackEndpointUrl(rawUrl);
}

export interface LocalEndpointGuidance {
  isLocal: boolean;
  isLanIp: boolean;
  isLoopback: boolean;
  isRemoteHttpsOrigin: boolean;
  isMixedContentBlocked: boolean;
  port: string;
  engine: 'lmstudio' | 'ollama' | 'local';
  headline: string;
  explanation: string;
  quickCommands: { label: string; command: string }[];
}

/**
 * Produces actionable, browser-accurate diagnostics & copyable commands when connecting a
 * web browser (especially an HTTPS Netlify deployment) to local LM Studio / Ollama / vLLM servers.
 */
export function buildLocalEndpointGuidance(
  rawUrl: string,
  options?: {
    pageOrigin?: string;
    providerId?: string;
  },
): LocalEndpointGuidance {
  const candidate = normalizeCandidateScheme(rawUrl);
  const isLocal = isLocalEndpointUrl(candidate);
  const isLoopback = isLoopbackEndpointUrl(candidate);
  const isLanIp = isLocal && !isLoopback;

  let origin = options?.pageOrigin || '';
  if (!origin && typeof window !== 'undefined' && window.location?.origin) {
    origin = window.location.origin;
  }
  const isRemoteHttpsOrigin =
    origin.toLowerCase().startsWith('https://') && !isLocalEndpointUrl(origin);

  let parsedTarget: URL | null = null;
  try {
    if (candidate && !candidate.startsWith('/')) {
      parsedTarget = new URL(candidate);
    }
  } catch {
    parsedTarget = null;
  }

  const targetProtocol = parsedTarget?.protocol || 'http:';
  const port =
    parsedTarget?.port ||
    (options?.providerId === 'lmstudio' ? '1234' : options?.providerId === 'ollama' ? '11434' : '1234');
  const engine: 'lmstudio' | 'ollama' | 'local' =
    options?.providerId === 'lmstudio' || port === '1234'
      ? 'lmstudio'
      : options?.providerId === 'ollama' || port === '11434'
        ? 'ollama'
        : 'local';

  const isMixedContentBlocked = isRemoteHttpsOrigin && isLanIp && targetProtocol === 'http:';
  const tunnelTarget = parsedTarget
    ? `${parsedTarget.protocol}//${parsedTarget.host}`
    : `http://localhost:${port}`;

  const quickCommands: { label: string; command: string }[] = [];
  if (engine === 'lmstudio') {
    quickCommands.push({
      label: 'LM Studio: Start Server with CORS',
      command: 'lms server start --cors',
    });
  } else if (engine === 'ollama') {
    quickCommands.push({
      label: 'Ollama: Allow Browser CORS (macOS/Linux)',
      command: 'OLLAMA_ORIGINS="*" ollama serve',
    });
    quickCommands.push({
      label: 'Ollama: Allow Browser CORS (Windows PowerShell)',
      command: '$env:OLLAMA_ORIGINS="*"; ollama serve',
    });
  }

  quickCommands.push({
    label: 'Free HTTPS Tunnel via Cloudflare (Works on Netlify & Mobile)',
    command: `cloudflared tunnel --url ${tunnelTarget}`,
  });
  quickCommands.push({
    label: 'Private HTTPS via Tailscale Funnel',
    command: `tailscale funnel ${port}`,
  });

  if (isMixedContentBlocked) {
    return {
      isLocal,
      isLanIp,
      isLoopback,
      isRemoteHttpsOrigin,
      isMixedContentBlocked,
      port,
      engine,
      headline: 'Browser Mixed Content Blocked HTTP LAN IP on HTTPS',
      explanation: `Browsers block HTTPS pages (${origin}) from fetching plain HTTP LAN addresses (${tunnelTarget}), and cloud servers cannot reach private LAN IPs. Expose ${tunnelTarget} with a free HTTPS tunnel (cloudflared or Tailscale Funnel) and paste the https:// URL here, OR use http://localhost:${port} on the same computer with CORS enabled.`,
      quickCommands,
    };
  }

  if (isRemoteHttpsOrigin && isLoopback) {
    return {
      isLocal,
      isLanIp,
      isLoopback,
      isRemoteHttpsOrigin,
      isMixedContentBlocked: false,
      port,
      engine,
      headline:
        engine === 'lmstudio'
          ? 'Could Not Reach Local LM Studio (Check Server & CORS)'
          : engine === 'ollama'
            ? 'Could Not Reach Local Ollama (Check Server & OLLAMA_ORIGINS)'
            : 'Could Not Reach Local LLM Server (Check CORS or Use HTTPS Tunnel)',
      explanation:
        engine === 'lmstudio'
          ? `Make sure LM Studio Server is running on port ${port} with "Enable CORS" turned ON (Developer -> Server Settings, or run "lms server start --cors"). If Firefox still blocks HTTP localhost from HTTPS, run a free Cloudflare HTTPS tunnel and paste the https:// URL.`
          : engine === 'ollama'
            ? `Make sure Ollama is running on port ${port} with CORS allowed (OLLAMA_ORIGINS="*" ollama serve). If your browser still blocks HTTP localhost from HTTPS, run a free Cloudflare HTTPS tunnel and paste the https:// URL.`
            : `Make sure your local server is running on port ${port} with CORS enabled, or expose it via a free HTTPS tunnel (cloudflared / Tailscale Funnel) when using Netlify HTTPS.`,
      quickCommands,
    };
  }

  return {
    isLocal,
    isLanIp,
    isLoopback,
    isRemoteHttpsOrigin,
    isMixedContentBlocked: false,
    port,
    engine,
    headline: 'Local Server Unreachable',
    explanation: `Ensure your local ${engine === 'lmstudio' ? 'LM Studio' : engine === 'ollama' ? 'Ollama' : 'LLM'} server is running at ${tunnelTarget} and allows CORS requests.`,
    quickCommands,
  };
}

function normalizeOpenAIEndpointRoot(rawEndpoint: string): {
  isRelative: boolean;
  alreadyChatCompletions: boolean;
  base: string;
} {
  const candidate = normalizeCandidateScheme(rawEndpoint);
  if (!candidate) {
    return { isRelative: false, alreadyChatCompletions: false, base: '' };
  }
  if (candidate.startsWith('/')) {
    return { isRelative: true, alreadyChatCompletions: true, base: candidate.replace(/\/+$/, '') };
  }

  let cleanBase: string;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { isRelative: false, alreadyChatCompletions: true, base: candidate };
    }
    cleanBase = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    cleanBase = candidate.replace(/\/+$/, '');
  }

  // Self-heal accidental duplicated version/leaf segments such as:
  // .../v1/chat/v1/chat/completions, .../v1/models/v1/chat/completions, .../v1/v1/models
  cleanBase = cleanBase
    .replace(/\/(v\d+(?:beta|alpha)?)\/(?:chat|models|completions)\/\1(?=\/|$)/gi, '/$1')
    .replace(/\/(v\d+(?:beta|alpha)?)\/\1(?=\/|$)/gi, '/$1');

  const alreadyChatCompletions = /\/chat\/completions$/i.test(cleanBase);
  return { isRelative: false, alreadyChatCompletions, base: cleanBase };
}

/**
 * Resolves any user-provided OpenAI-compatible base or leaf URL cleanly to its
 * `/chat/completions` endpoint without EVER creating double `/v1/v1` or `/v1/chat/v1`.
 * Also handles Perplexity's `/chat/completions` root (no `/v1` segment).
 */
export function resolveOpenAIChatCompletionsUrl(rawEndpoint: string): string {
  const { isRelative, alreadyChatCompletions, base } = normalizeOpenAIEndpointRoot(rawEndpoint);
  if (!base) return 'https://api.openai.com/v1/chat/completions';
  if (isRelative || alreadyChatCompletions) return base;

  const stripped = base.replace(
    /\/(?:api\/(?:tags|chat|generate)|chat\/completions|chat|completions|models|responses)$/i,
    '',
  );

  // Perplexity serves directly at https://api.perplexity.ai/chat/completions (no /v1)
  try {
    const parsed = new URL(stripped);
    if (parsed.hostname.toLowerCase() === 'api.perplexity.ai' && (parsed.pathname === '' || parsed.pathname === '/')) {
      return `${stripped}/chat/completions`;
    }
  } catch {
    // ignore
  }

  if (/\/v\d+(?:beta|alpha)?(?:\/openai)?$/i.test(stripped)) {
    return `${stripped}/chat/completions`;
  }
  return `${stripped}/v1/chat/completions`;
}

/**
 * Resolves any user-provided OpenAI-compatible base or leaf URL cleanly to its
 * `/models` discovery endpoint without EVER creating double `/v1/v1`, `/v1/chat/v1`,
 * or `/api/tags/v1/models`.
 */
export function resolveOpenAIModelsUrl(rawEndpoint: string): string {
  const { isRelative, base } = normalizeOpenAIEndpointRoot(rawEndpoint);
  if (!base) return 'https://api.openai.com/v1/models';
  if (isRelative) return base;

  const stripped = base.replace(
    /\/(?:api\/(?:tags|chat|generate)|chat\/completions|chat|completions|models|responses)$/i,
    '',
  );
  if (/\/v\d+(?:beta|alpha)?(?:\/openai)?$/i.test(stripped)) {
    return `${stripped}/models`;
  }
  return `${stripped}/v1/models`;
}

/**
 * Resolves a provider's optional `modelsUrl` (or auxiliary path) against its `baseUrl`.
 * - Empty `candidateUrl` -> returns `''` (caller falls back to auto-probing `baseUrl`).
 * - Full `http://` or `https://` URL -> preserved verbatim (never truncated).
 * - Root-relative path (e.g. `/v1/models`) -> resolved against `baseUrl`'s origin.
 * - Relative path (e.g. `models`) -> resolved against `baseUrl`.
 */
export function resolveRelativeProviderUrl(
  baseUrl: string,
  candidateUrl?: string | null,
): string {
  const rawCandidate = String(candidateUrl || '').trim();
  if (!rawCandidate) return '';

  // Self-heal common typo prefixes
  if (rawCandidate.startsWith('ttps://')) return 'https://' + rawCandidate.slice(7);
  if (rawCandidate.startsWith('ttp://')) return 'http://' + rawCandidate.slice(6);

  // Full absolute http(s) URL -> preserve verbatim (never strip or truncate path/query!)
  if (/^https?:\/\//i.test(rawCandidate)) {
    return rawCandidate;
  }

  // Resolve relative path against baseUrl when available
  const cleanBase = normalizeCandidateScheme(baseUrl);
  if (cleanBase && /^https?:\/\//i.test(cleanBase)) {
    try {
      const parsedBase = new URL(cleanBase);
      if (rawCandidate.startsWith('/')) {
        return `${parsedBase.origin}${rawCandidate}`;
      }
      const baseWithSlash = cleanBase.endsWith('/') ? cleanBase : `${cleanBase}/`;
      return new URL(rawCandidate, baseWithSlash).toString();
    } catch {
      // Fall through
    }
  }

  return rawCandidate;
}

export type ResolvedProtocolType =
  | 'openai-chat'
  | 'openai-responses'
  | 'anthropic'
  | 'gemini'
  | 'cohere'
  | 'ollama';

/**
 * Infers the concrete API protocol for any endpoint URL when protocol is `'auto'` or omitted.
 */
export function detectEndpointProtocol(
  rawEndpoint: string,
  explicitProtocol?: string | null,
): ResolvedProtocolType {
  const explicit = String(explicitProtocol || '').trim().toLowerCase();
  if (
    explicit === 'openai-chat' ||
    explicit === 'openai-responses' ||
    explicit === 'anthropic' ||
    explicit === 'gemini' ||
    explicit === 'cohere' ||
    explicit === 'ollama'
  ) {
    return explicit;
  }

  const candidate = normalizeCandidateScheme(rawEndpoint);
  if (!candidate) return 'openai-chat';

  try {
    const parsed = new URL(candidate);
    const host = stripBrackets(parsed.hostname.toLowerCase());
    const pathname = parsed.pathname.toLowerCase();

    if (host.includes('anthropic.com') || /\/v\d+\/messages$/i.test(pathname) || pathname.endsWith('/messages')) {
      return 'anthropic';
    }
    if (
      host.includes('generativelanguage.googleapis.com') &&
      !pathname.includes('/openai')
    ) {
      return 'gemini';
    }
    if (pathname.includes(':generatecontent') || /\/v1beta\/models(\/|$)/i.test(pathname)) {
      return 'gemini';
    }
    if (host.includes('cohere.com') || host.includes('cohere.ai') || /\/v2\/chat$/i.test(pathname)) {
      return 'cohere';
    }
    if (/\/responses$/i.test(pathname)) {
      return 'openai-responses';
    }
    if (parsed.port === '1234') {
      return 'openai-chat';
    }
    if (
      pathname.endsWith('/api/chat') ||
      pathname.endsWith('/api/tags') ||
      pathname.endsWith('/api/generate') ||
      (parsed.port === '11434' && !pathname.includes('/v1'))
    ) {
      return 'ollama';
    }
  } catch {
    // fall through
  }

  return 'openai-chat';
}

/**
 * Resolves the exact chat/generation endpoint URL for ANY supported protocol type.
 */
export function resolveProviderChatUrl(
  rawEndpoint: string,
  protocol: ResolvedProtocolType,
  model?: string,
): string {
  const { isRelative, base } = normalizeOpenAIEndpointRoot(rawEndpoint);
  if (isRelative) return base;

  switch (protocol) {
    case 'openai-responses': {
      if (!base) return 'https://api.openai.com/v1/responses';
      if (/\/responses$/i.test(base)) return base;
      const stripped = base.replace(/\/(?:chat\/completions|chat|completions|models|messages)$/i, '');
      if (/\/v\d+(?:beta|alpha)?(?:\/openai)?$/i.test(stripped)) {
        return `${stripped}/responses`;
      }
      return `${stripped}/v1/responses`;
    }
    case 'anthropic': {
      if (!base) return 'https://api.anthropic.com/v1/messages';
      if (/\/messages$/i.test(base)) return base;
      const stripped = base.replace(/\/(?:chat\/completions|chat|completions|models|responses)$/i, '');
      if (/\/v\d+(?:beta|alpha)?$/i.test(stripped)) {
        return `${stripped}/messages`;
      }
      return `${stripped}/v1/messages`;
    }
    case 'gemini': {
      const safeModel = encodeURIComponent(
        String(model || 'gemini-2.5-flash')
          .trim()
          .replace(/^models\//i, ''),
      );
      if (!base) {
        return `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent`;
      }
      if (/:generateContent$/i.test(base)) return base;
      const stripped = base
        .replace(/\/models\/[^/]+(?::[a-zA-Z]+)?$/i, '')
        .replace(/\/models$/i, '');
      if (/\/v\d+(?:beta|alpha)?$/i.test(stripped)) {
        return `${stripped}/models/${safeModel}:generateContent`;
      }
      return `${stripped}/v1beta/models/${safeModel}:generateContent`;
    }
    case 'cohere': {
      if (!base) return 'https://api.cohere.com/v2/chat';
      if (/\/v2\/chat$/i.test(base)) return base;
      const stripped = base.replace(/\/(?:v\d+\/(?:chat|models)|chat|models)$/i, '');
      return `${stripped}/v2/chat`;
    }
    case 'ollama': {
      if (!base) return 'http://localhost:11434/api/chat';
      if (/\/api\/chat$/i.test(base)) return base;
      const stripped = base.replace(/\/(?:api\/(?:chat|tags|generate)|v1(?:\/(?:chat\/completions|models))?)$/i, '');
      return `${stripped}/api/chat`;
    }
    case 'openai-chat':
    default:
      return resolveOpenAIChatCompletionsUrl(rawEndpoint);
  }
}

/**
 * Resolves the exact model-discovery URL for ANY supported protocol type.
 */
export function resolveProviderModelsUrl(
  rawEndpoint: string,
  protocol: ResolvedProtocolType,
): string {
  const { isRelative, base } = normalizeOpenAIEndpointRoot(rawEndpoint);
  if (isRelative) return base;

  switch (protocol) {
    case 'anthropic': {
      if (!base) return 'https://api.anthropic.com/v1/models';
      const stripped = base.replace(/\/(?:messages|models|chat\/completions|responses)$/i, '');
      if (/\/v\d+(?:beta|alpha)?$/i.test(stripped)) {
        return `${stripped}/models`;
      }
      return `${stripped}/v1/models`;
    }
    case 'gemini': {
      if (!base) return 'https://generativelanguage.googleapis.com/v1beta/models';
      const stripped = base
        .replace(/\/models\/[^/]+(?::[a-zA-Z]+)?$/i, '')
        .replace(/\/models$/i, '');
      if (/\/v\d+(?:beta|alpha)?$/i.test(stripped)) {
        return `${stripped}/models`;
      }
      return `${stripped}/v1beta/models`;
    }
    case 'cohere': {
      if (!base) return 'https://api.cohere.com/v1/models';
      const stripped = base.replace(/\/(?:v\d+\/(?:chat|models)|chat|models)$/i, '');
      return `${stripped}/v1/models`;
    }
    case 'ollama': {
      if (!base) return 'http://localhost:11434/api/tags';
      const stripped = base.replace(/\/(?:api\/(?:chat|tags|generate)|v1(?:\/(?:chat\/completions|models))?)$/i, '');
      return `${stripped}/api/tags`;
    }
    case 'openai-responses':
    case 'openai-chat':
    default:
      return resolveOpenAIModelsUrl(rawEndpoint);
  }
}

export function validateOutboundUrl(
  rawUrl: string,
  options: UrlSafetyOptions = {},
): UrlSafetyResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { safe: false, reason: 'URL is required.' };
  }

  let candidate = trimmed;
  if (candidate.startsWith('ttps://')) candidate = 'https://' + candidate.slice(7);
  else if (candidate.startsWith('ttp://')) candidate = 'http://' + candidate.slice(6);

  // Reject explicit non-HTTP(S) schemes (e.g. file://, ftp://, gopher://, javascript:, data:)
  // while still allowing bare host:port inputs like localhost:11434 or example.com:8443.
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate);
  const looksLikeBareHostPort = /^[a-zA-Z0-9.-]+:\d+(\/|$)/.test(candidate);
  if (hasExplicitScheme && !looksLikeBareHostPort) {
    const lowerScheme = candidate.slice(0, candidate.indexOf(':') + 1).toLowerCase();
    if (lowerScheme !== 'http:' && lowerScheme !== 'https:') {
      return { safe: false, reason: 'Only http and https URLs are permitted.' };
    }
  } else if (!candidate.startsWith('http://') && !candidate.startsWith('https://')) {
    const lower = candidate.toLowerCase();
    const isBareLocal =
      lower.startsWith('localhost') ||
      lower.startsWith('127.0.0.1') ||
      lower.startsWith('0.0.0.0') ||
      lower.startsWith('[::1]');
    candidate = (isBareLocal ? 'http://' : 'https://') + candidate;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { safe: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only http and https URLs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'URLs with embedded credentials are not permitted.' };
  }

  const host = stripBrackets(parsed.hostname.toLowerCase());
  if (!host) {
    return { safe: false, reason: 'URL hostname is missing.' };
  }

  // Optional exception strictly for local Ollama / LM Studio / vLLM model discovery ports
  if (
    options.allowLocalLlmPorts &&
    (host === 'localhost' || host === '127.0.0.1') &&
    ALLOWED_LOCAL_LLM_PORTS.has(parsed.port)
  ) {
    return { safe: true, normalizedUrl: parsed.toString() };
  }

  if (
    BLOCKED_EXACT_HOSTS.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return {
      safe: false,
      reason: 'Requests to local, internal, or cloud metadata hosts are blocked.',
    };
  }

  if (isNumericOrObfuscatedIp(host)) {
    return { safe: false, reason: 'Obfuscated IP addresses are not permitted.' };
  }

  const v4 = parseIpv4Octets(host);
  if (v4 && isPrivateOrReservedIpv4(v4)) {
    return {
      safe: false,
      reason: 'Requests to private, loopback, or link-local IP addresses are blocked.',
    };
  }

  if (isPrivateOrReservedIpv6(host)) {
    return {
      safe: false,
      reason: 'Requests to private, loopback, or link-local IPv6 addresses are blocked.',
    };
  }

  return { safe: true, normalizedUrl: parsed.toString() };
}

export interface ExactHostCheckResult {
  allowed: boolean;
  normalizedUrl?: string;
  hostname?: string;
  reason?: string;
}

/**
 * Validates that a URL uses HTTPS and matches an exact allowlisted hostname
 * (preventing prefix bypasses like `https://toolkit.rork.com.attacker.com`).
 */
export function isAllowedExactHostUrl(
  rawUrl: string,
  allowedHosts: readonly string[],
): ExactHostCheckResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { allowed: false, reason: 'URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, reason: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'Only HTTPS URLs are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'URLs with embedded credentials are not permitted.' };
  }
  const host = stripBrackets(parsed.hostname.toLowerCase());
  const normalizedAllowed = new Set(allowedHosts.map(h => h.toLowerCase()));
  if (!normalizedAllowed.has(host)) {
    return { allowed: false, reason: `Host "${host}" is not in the allowlist.` };
  }
  return { allowed: true, normalizedUrl: parsed.toString(), hostname: host };
}

export interface SafeServerFetchOptions extends UrlSafetyOptions {
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
}

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

/**
 * Performs a server-side HTTP fetch with `redirect: 'manual'`, re-validating
 * every redirect hop against `validateOutboundUrl` and stripping Authorization/Cookie
 * headers when crossing origins.
 */
export async function safeServerFetch(
  rawUrl: string,
  init: RequestInit = {},
  options: SafeServerFetchOptions = {},
): Promise<Response> {
  const maxRedirects = typeof options.maxRedirects === 'number' ? Math.max(0, options.maxRedirects) : 3;
  const fetchFn = options.fetchImpl || fetch;

  const initialCheck = validateOutboundUrl(rawUrl, options);
  if (!initialCheck.safe || !initialCheck.normalizedUrl) {
    throw new Error(initialCheck.reason || 'Blocked or invalid outbound URL.');
  }

  let currentUrl = initialCheck.normalizedUrl;
  let currentInit: RequestInit = { ...init, redirect: 'manual' };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchFn(currentUrl, { ...currentInit, redirect: 'manual' });
    if (!REDIRECT_STATUS_CODES.has(response.status)) {
      return response;
    }

    const location = response.headers.get('location');
    if (!location) {
      return response;
    }

    if (hop >= maxRedirects) {
      throw new Error(`Blocked outbound request: exceeded maximum redirects (${maxRedirects}).`);
    }

    let resolvedNext: string;
    try {
      resolvedNext = new URL(location, currentUrl).toString();
    } catch {
      throw new Error('Blocked redirect: malformed Location header.');
    }

    const nextCheck = validateOutboundUrl(resolvedNext, options);
    if (!nextCheck.safe || !nextCheck.normalizedUrl) {
      throw new Error(`Blocked redirect target: ${nextCheck.reason || 'unsafe URL'}`);
    }

    // Strip sensitive credentials on redirect hops:
    // - Always strip Cookie on any redirect hop so host-scoped WAF clearance never leaks across redirects.
    // - Strip Authorization whenever crossing origins.
    const prevOrigin = new URL(currentUrl).origin;
    const nextOrigin = new URL(nextCheck.normalizedUrl).origin;
    const nextHeaders = new Headers(currentInit.headers || {});
    nextHeaders.delete('cookie');
    if (prevOrigin !== nextOrigin) {
      nextHeaders.delete('authorization');
    }

    const method = (currentInit.method || 'GET').toUpperCase();
    const shouldSwitchToGet =
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && method === 'POST');

    currentInit = {
      ...currentInit,
      method: shouldSwitchToGet ? 'GET' : currentInit.method,
      body: shouldSwitchToGet ? undefined : currentInit.body,
      headers: nextHeaders,
      redirect: 'manual',
    };
    currentUrl = nextCheck.normalizedUrl;
  }

  throw new Error('Blocked outbound request: redirect resolution failed.');
}


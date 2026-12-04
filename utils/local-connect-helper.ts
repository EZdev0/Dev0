/**
 * Simplified Local Provider Quick-Connect Engine (`LM Studio` & `Ollama`)
 *
 * Makes connecting a visitor's own local LM Studio or Ollama instance to the
 * public Netlify HTTPS deployment effortless, with zero Netlify account access:
 * 1. `extractAndNormalizeLocalOrTunnelUrl`: Smart-paste URL extractor that cleanly
 *    parses raw `cloudflared`, `ngrok`, or Tailscale terminal logs as well as bare
 *    `localhost:1234` / LAN IPs, normalizing `/v1` vs root paths automatically.
 * 2. `scanLocalServerEndpoints`: 1-click browser-side probe of `localhost` and
 *    `127.0.0.1` (plus optional custom URL) with 2026 Chrome Local Network Access
 *    (LNA), Firefox CORS, and Mixed Content diagnostics.
 * 3. `generateLocalLauncherScript`: Generates transparent, auditable `.bat` (Windows)
 *    and `.sh` (macOS/Linux) starter scripts for 1-click HTTPS Quick Tunnel setup.
 */

export type LocalEngineKind = 'lmstudio' | 'ollama';

export type LocalConnectUrlMode =
  | 'local-loopback'
  | 'lan-ip'
  | 'https-tunnel'
  | 'https-remote'
  | 'invalid';

export interface ExtractedLocalUrlResult {
  url: string;
  extracted: boolean;
  mode: LocalConnectUrlMode;
  warning?: string;
}

export interface BrowserEnvironmentInfo {
  browser: 'chrome' | 'edge' | 'firefox' | 'safari' | 'unknown';
  isMobile: boolean;
  isRemoteHttpsPage: boolean;
  pageOrigin: string;
}

export interface LocalLauncherScript {
  filename: string;
  content: string;
  instructions: string;
  tunnelCommand: string;
}

export interface LocalScanResult {
  status: 'connected' | 'mixed_content' | 'lna_or_cors' | 'offline';
  workingUrl?: string;
  models: string[];
  message: string;
  nextStep: string;
  checkedUrls: string[];
}

const KNOWN_TUNNEL_SUFFIXES = [
  '.trycloudflare.com',
  '.ts.net',
  '.ngrok-free.app',
  '.ngrok-free.dev',
  '.ngrok.io',
  '.loca.lt',
  '.lhr.life',
  '.serveo.net',
  '.bore.pub',
  '.pinggy.link',
  '.zrok.io',
];

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '0.0.0.0';
}

function isLanOrPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower.endsWith('.local') || lower.endsWith('.lan') || lower.endsWith('.home')) {
    return true;
  }
  const m = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isKnownHttpsTunnelHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return KNOWN_TUNNEL_SUFFIXES.some(suffix => lower.endsWith(suffix));
}

function stripTrailingNoise(raw: string): string {
  return raw.replace(/[|,.;:)"'`\]}>]+$/g, '').trim();
}

/**
 * Extracts and normalizes a local or HTTPS tunnel URL from user input — even if
 * the user pasted raw terminal output from `cloudflared`, `ngrok`, or Tailscale.
 */
export function extractAndNormalizeLocalOrTunnelUrl(
  rawInput: string,
  engine: LocalEngineKind,
): ExtractedLocalUrlResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      url: '',
      extracted: false,
      mode: 'invalid',
      warning: 'Enter a local server URL or paste a cloudflared / Tailscale HTTPS tunnel URL.',
    };
  }

  // Reject dangerous non-HTTP(S) schemes immediately when directly provided
  if (/^(file|javascript|data|vbscript|ftp):/i.test(trimmed)) {
    return {
      url: '',
      extracted: false,
      mode: 'invalid',
      warning: 'Only http:// and https:// URLs are supported.',
    };
  }

  let candidate = '';
  let extracted = false;

  // 1. Prefer HTTPS URLs found anywhere in pasted terminal logs (e.g. cloudflared output)
  const httpsMatches = trimmed.match(/https:\/\/[^\s|"'<>]+/gi);
  if (httpsMatches && httpsMatches.length > 0) {
    const cleanedMatches = httpsMatches.map(stripTrailingNoise).filter(Boolean);
    const tunnelHit = cleanedMatches.find(m => {
      try {
        return isKnownHttpsTunnelHost(new URL(m).hostname);
      } catch {
        return false;
      }
    });
    candidate = tunnelHit || cleanedMatches[0];
    extracted = candidate !== trimmed;
  }

  // 2. Next check explicit http:// URLs
  if (!candidate) {
    const httpMatches = trimmed.match(/http:\/\/[^\s|"'<>]+/gi);
    if (httpMatches && httpMatches.length > 0) {
      candidate = stripTrailingNoise(httpMatches[0]);
      extracted = candidate !== trimmed;
    }
  }

  // 3. Next check bare host:port (e.g. `localhost:1234`, `192.168.178.61:1234`, `127.0.0.1:11434`)
  if (!candidate) {
    const bareMatch = trimmed.match(
      /\b((?:localhost|127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3})(?::\d{2,5})?(?:\/[^\s|"'<>]*)?)/i,
    );
    if (bareMatch) {
      candidate = `http://${stripTrailingNoise(bareMatch[1])}`;
      extracted = true;
    }
  }

  // 4. Fallback: bare domain like `demo.trycloudflare.com`
  if (!candidate && /^[a-z0-9.-]+\.[a-z]{2,}(?::\d{2,5})?(?:\/[^\s]*)?$/i.test(trimmed)) {
    candidate = `https://${stripTrailingNoise(trimmed)}`;
    extracted = true;
  }

  if (!candidate) {
    return {
      url: '',
      extracted: false,
      mode: 'invalid',
      warning: 'Could not detect a valid http:// or https:// URL in the pasted text.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      url: '',
      extracted: false,
      mode: 'invalid',
      warning: 'URL format is invalid. Example: http://localhost:1234/v1 or https://name.trycloudflare.com',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      url: '',
      extracted: false,
      mode: 'invalid',
      warning: 'Only http:// and https:// URLs are supported.',
    };
  }

  // Normalize path by engine so users never hit `/api/tags/v1/models` or double `/v1/v1`
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  cleanPath = cleanPath
    .replace(/\/v1\/chat\/completions$/i, '/v1')
    .replace(/\/v1\/models$/i, '/v1')
    .replace(/\/api\/tags$/i, '')
    .replace(/\/api\/chat$/i, '')
    .replace(/\/api\/generate$/i, '');

  if (engine === 'lmstudio') {
    if (!cleanPath || cleanPath === '/') {
      cleanPath = '/v1';
    }
  } else {
    // Ollama expects base origin without `/v1` or `/api/tags`
    if (/^\/v1$/i.test(cleanPath)) {
      cleanPath = '';
    }
  }

  const normalizedUrl = `${parsed.origin}${cleanPath}`;
  const host = parsed.hostname;
  let mode: LocalConnectUrlMode;
  if (parsed.protocol === 'https:' && isKnownHttpsTunnelHost(host)) {
    mode = 'https-tunnel';
  } else if (isLoopbackHost(host)) {
    mode = 'local-loopback';
  } else if (isLanOrPrivateHost(host)) {
    mode = 'lan-ip';
  } else if (parsed.protocol === 'https:') {
    mode = 'https-remote';
  } else {
    mode = 'lan-ip';
  }

  const warning =
    mode === 'lan-ip' && parsed.protocol === 'http:'
      ? 'Browsers block plain http:// LAN IPs from HTTPS websites (Mixed Content). Use http://localhost on the same PC or an HTTPS Quick Tunnel for any device.'
      : undefined;

  return {
    url: normalizedUrl,
    extracted: extracted || normalizedUrl !== trimmed,
    mode,
    warning,
  };
}

export function detectBrowserEnvironment(
  ua?: string,
  pageUrl?: string,
): BrowserEnvironmentInfo {
  const resolvedUa =
    typeof ua === 'string'
      ? ua
      : typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
        ? navigator.userAgent
        : '';
  const resolvedHref =
    typeof pageUrl === 'string'
      ? pageUrl
      : typeof window !== 'undefined' && window.location?.href
        ? window.location.href
        : '';

  let browser: BrowserEnvironmentInfo['browser'] = 'unknown';
  if (/Edg\//i.test(resolvedUa)) {
    browser = 'edge';
  } else if (/Firefox\//i.test(resolvedUa)) {
    browser = 'firefox';
  } else if (/Chrome\//i.test(resolvedUa) || /CriOS\//i.test(resolvedUa)) {
    browser = 'chrome';
  } else if (/Safari\//i.test(resolvedUa)) {
    browser = 'safari';
  }

  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(resolvedUa);

  let isRemoteHttpsPage = false;
  let pageOrigin = '';
  if (resolvedHref) {
    try {
      const parsed = new URL(resolvedHref);
      pageOrigin = parsed.origin;
      isRemoteHttpsPage = parsed.protocol === 'https:' && !isLoopbackHost(parsed.hostname);
    } catch {
      // ignore invalid URL
    }
  }

  return {
    browser,
    isMobile,
    isRemoteHttpsPage,
    pageOrigin,
  };
}

/**
 * Generates a transparent, auditable `.bat` (Windows) or `.sh` (macOS/Linux) starter
 * script that exposes LM Studio or Ollama over a free HTTPS Cloudflare Quick Tunnel.
 */
export function generateLocalLauncherScript(
  engine: LocalEngineKind,
  os: 'windows' | 'unix',
  localPort?: number,
): LocalLauncherScript {
  const port = localPort || (engine === 'lmstudio' ? 1234 : 11434);
  const engineName = engine === 'lmstudio' ? 'LM Studio' : 'Ollama';
  const tunnelCommand =
    engine === 'ollama'
      ? `cloudflared tunnel --url http://localhost:${port} --http-host-header="localhost:${port}"`
      : `cloudflared tunnel --url http://localhost:${port}`;

  if (os === 'windows') {
    const filename =
      engine === 'lmstudio'
        ? 'dev0-connect-lmstudio.bat'
        : 'dev0-connect-ollama.bat';

    const lines =
      engine === 'ollama'
        ? [
            '@echo off',
            'title Dev0 Local Provider - Ollama HTTPS Tunnel',
            'echo ======================================================',
            'echo   Dev0 Quick-Connect: Ollama (Port ' + port + ')',
            'echo ======================================================',
            'echo.',
            'set OLLAMA_ORIGINS=*',
            'echo [1/2] Ensuring Ollama is running with CORS enabled...',
            'where ollama >nul 2>nul && (start /B ollama serve >nul 2>nul) || echo       Note: Start the Ollama desktop app if it is not already running.',
            'timeout /t 2 /nobreak >nul',
            'echo [2/2] Starting free HTTPS Quick Tunnel (no account required)...',
            'where cloudflared >nul 2>nul',
            'if %errorlevel% neq 0 (',
            '  echo.',
            '  echo cloudflared is not installed yet. Install it once with:',
            '  echo   winget install Cloudflare.cloudflared',
            '  echo Then run this script again.',
            '  pause',
            '  exit /b 1',
            ')',
            'echo Copy the https://*.trycloudflare.com URL below and paste it into Dev0 Settings.',
            'echo.',
            tunnelCommand,
            'pause',
          ]
        : [
            '@echo off',
            'title Dev0 Local Provider - LM Studio HTTPS Tunnel',
            'echo ======================================================',
            'echo   Dev0 Quick-Connect: LM Studio (Port ' + port + ')',
            'echo ======================================================',
            'echo.',
            'echo [1/2] Make sure LM Studio Local Server is running on port ' + port + ' with Enable CORS ON.',
            'where lms >nul 2>nul && (lms server start --cors >nul 2>nul)',
            'echo [2/2] Starting free HTTPS Quick Tunnel (no account required)...',
            'where cloudflared >nul 2>nul',
            'if %errorlevel% neq 0 (',
            '  echo.',
            '  echo cloudflared is not installed yet. Install it once with:',
            '  echo   winget install Cloudflare.cloudflared',
            '  echo Then run this script again.',
            '  pause',
            '  exit /b 1',
            ')',
            'echo Copy the https://*.trycloudflare.com URL below and paste it into Dev0 Settings.',
            'echo.',
            tunnelCommand,
            'pause',
          ];

    return {
      filename,
      content: lines.join('\r\n') + '\r\n',
      tunnelCommand,
      instructions: `Double-click ${filename} on Windows, copy the printed https://...trycloudflare.com URL, and paste it directly into the ${engineName} URL box above.`,
    };
  }

  const filename =
    engine === 'lmstudio'
      ? 'dev0-connect-lmstudio.sh'
      : 'dev0-connect-ollama.sh';

  const lines =
    engine === 'ollama'
      ? [
          '#!/usr/bin/env bash',
          'set -euo pipefail',
          'echo "======================================================"',
          `echo "  Dev0 Quick-Connect: Ollama (Port ${port})"`,
          'echo "======================================================"',
          'export OLLAMA_ORIGINS="*"',
          'if command -v ollama >/dev/null 2>&1; then',
          `  if ! curl -sf "http://localhost:${port}/api/tags" >/dev/null 2>&1; then`,
          '    echo "[1/2] Starting Ollama with OLLAMA_ORIGINS=* ..."',
          '    ollama serve >/tmp/dev0-ollama.log 2>&1 &',
          '    sleep 2',
          '  fi',
          'fi',
          'if ! command -v cloudflared >/dev/null 2>&1; then',
          '  echo "cloudflared is not installed yet. Install it once with:"',
          '  echo "  macOS:  brew install cloudflared"',
          '  echo "  Linux:  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"',
          '  exit 1',
          'fi',
          'echo "[2/2] Copy the https://*.trycloudflare.com URL below and paste it into Dev0 Settings."',
          `exec ${tunnelCommand}`,
        ]
      : [
          '#!/usr/bin/env bash',
          'set -euo pipefail',
          'echo "======================================================"',
          `echo "  Dev0 Quick-Connect: LM Studio (Port ${port})"`,
          'echo "======================================================"',
          `echo "[1/2] Ensure LM Studio Local Server is running on port ${port} with Enable CORS ON."`,
          'if command -v lms >/dev/null 2>&1; then',
          '  lms server start --cors >/dev/null 2>&1 || true',
          'fi',
          'if ! command -v cloudflared >/dev/null 2>&1; then',
          '  echo "cloudflared is not installed yet. Install it once with:"',
          '  echo "  macOS:  brew install cloudflared"',
          '  echo "  Linux:  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"',
          '  exit 1',
          'fi',
          'echo "[2/2] Copy the https://*.trycloudflare.com URL below and paste it into Dev0 Settings."',
          `exec ${tunnelCommand}`,
        ];

  return {
    filename,
    content: lines.join('\n') + '\n',
    tunnelCommand,
    instructions: `Run chmod +x ${filename} && ./${filename}, then copy the printed https://...trycloudflare.com URL and paste it directly into the ${engineName} URL box above.`,
  };
}

function parseDiscoveredModels(engine: LocalEngineKind, payload: any): string[] {
  if (!payload || typeof payload !== 'object') return [];
  if (engine === 'ollama' && Array.isArray(payload.models)) {
    return payload.models
      .map((m: any) => String(m?.name || m?.model || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(payload.data)) {
    return payload.data
      .map((m: any) => String(m?.id || m?.name || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(payload.models)) {
    return payload.models
      .map((m: any) => String(m?.id || m?.name || '').trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Probes local loopback ports (and any user-configured URL) directly from the visitor's
 * browser so local servers connect in 1 tap without any Netlify server dependency.
 */
export async function scanLocalServerEndpoints(
  engine: LocalEngineKind,
  options?: {
    customUrl?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    pageUrl?: string;
    userAgent?: string;
  },
): Promise<LocalScanResult> {
  const env = detectBrowserEnvironment(options?.userAgent, options?.pageUrl);
  const doFetch = options?.fetchImpl || fetch;
  const timeoutMs = Math.max(800, Math.min(8000, options?.timeoutMs ?? 2800));
  const defaultPort = engine === 'lmstudio' ? 1234 : 11434;
  const suffix = engine === 'lmstudio' ? '/v1' : '';

  const rawCandidates: string[] = [];
  let sawLanMixedContent = false;

  if (options?.customUrl?.trim()) {
    const parsedCustom = extractAndNormalizeLocalOrTunnelUrl(options.customUrl, engine);
    if (parsedCustom.url) {
      if (env.isRemoteHttpsPage && parsedCustom.mode === 'lan-ip' && parsedCustom.url.startsWith('http://')) {
        sawLanMixedContent = true;
      } else {
        rawCandidates.push(parsedCustom.url);
      }
    }
  }

  rawCandidates.push(`http://localhost:${defaultPort}${suffix}`);
  rawCandidates.push(`http://127.0.0.1:${defaultPort}${suffix}`);

  const candidates = Array.from(new Set(rawCandidates));
  const checkedUrls: string[] = [];
  let hadCorsOrNetworkBlock = false;

  for (const base of candidates) {
    const probeUrl =
      engine === 'lmstudio'
        ? `${base.replace(/\/+$/, '')}/models`
        : `${base.replace(/\/+$/, '')}/api/tags`;
    checkedUrls.push(probeUrl);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await doFetch(probeUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (res.ok) {
        const json = await res.json().catch(() => null);
        const models = parseDiscoveredModels(engine, json);
        return {
          status: 'connected',
          workingUrl: base,
          models,
          checkedUrls,
          message:
            models.length > 0
              ? `Connected to ${base} · ${models.length} model${models.length === 1 ? '' : 's'} ready.`
              : `Connected to ${base} · No models loaded yet.`,
          nextStep:
            models.length > 0
              ? 'Select a model below and start chatting.'
              : engine === 'lmstudio'
                ? 'Load a model inside LM Studio, then tap Fetch Models.'
                : 'Pull a model with `ollama pull qwen2.5-coder:7b`, then tap Fetch Models.',
        };
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        hadCorsOrNetworkBlock = true;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (sawLanMixedContent) {
    return {
      status: 'mixed_content',
      models: [],
      checkedUrls,
      message: 'Plain http:// LAN IPs are blocked by HTTPS browsers (Mixed Content).',
      nextStep:
        'Use http://localhost on the same PC, or switch to the HTTPS Tunnel tab below and paste a free cloudflared / Tailscale URL.',
    };
  }

  if (env.isRemoteHttpsPage && hadCorsOrNetworkBlock) {
    const browserHint =
      env.browser === 'chrome' || env.browser === 'edge'
        ? 'In Chrome/Edge, click Allow if the Local Network Access prompt appears, and verify CORS is enabled.'
        : env.browser === 'firefox'
          ? 'In Firefox, ensure CORS is enabled in your local server (or use the HTTPS Tunnel tab below).'
          : 'Enable CORS in your local server, or use the HTTPS Tunnel tab below for mobile/Safari.';
    return {
      status: 'lna_or_cors',
      models: [],
      checkedUrls,
      message: `Could not reach ${engine === 'lmstudio' ? 'LM Studio' : 'Ollama'} from this HTTPS site (CORS, Local Network Access, or server stopped).`,
      nextStep: browserHint,
    };
  }

  return {
    status: 'offline',
    models: [],
    checkedUrls,
    message: `No local ${engine === 'lmstudio' ? 'LM Studio' : 'Ollama'} server responded on port ${defaultPort}.`,
    nextStep:
      engine === 'lmstudio'
        ? 'Open LM Studio → Developer tab → Enable CORS → Start Server, then scan again.'
        : 'Start Ollama with OLLAMA_ORIGINS="*" (or use the HTTPS Tunnel tab below), then scan again.',
  };
}

import * as fs from 'fs';
import * as path from 'path';
import {
  checkRateLimit,
  enforceApiRateLimit,
  extractClientIp,
  getAdaptiveTimeoutMs,
  isServerlessNetlifyRuntime,
  resetRateLimitStoreForTests,
} from '@/utils/server-rate-limit';
import {
  detectBrowserEnvironment,
  extractAndNormalizeLocalOrTunnelUrl,
  generateLocalLauncherScript,
  scanLocalServerEndpoints,
} from '@/utils/local-connect-helper';

describe('Public Netlify Readiness, Rate Limiting & Local Quick-Connect', () => {
  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  it('extracts client IP prioritizing Netlify and Cloudflare headers safely', () => {
    const reqNf = new Request('https://ezdev-dev0.netlify.app/api/chat', {
      headers: {
        'x-nf-client-connection-ip': '203.0.113.10',
        'x-forwarded-for': '198.51.100.7, 10.0.0.1',
      },
    });
    expect(extractClientIp(reqNf)).toBe('203.0.113.10');

    const reqXff = new Request('https://ezdev-dev0.netlify.app/api/chat', {
      headers: { 'x-forwarded-for': '198.51.100.42, 10.0.0.2' },
    });
    expect(extractClientIp(reqXff)).toBe('198.51.100.42');

    expect(extractClientIp(null)).toBe('anonymous');
  });

  it('enforces per-IP sliding-window rate limits and emits HTTP 429 with Retry-After', async () => {
    const reqA = new Request('https://ezdev-dev0.netlify.app/api/chat', {
      headers: { 'x-nf-client-connection-ip': '203.0.113.55' },
    });
    const reqB = new Request('https://ezdev-dev0.netlify.app/api/chat', {
      headers: { 'x-nf-client-connection-ip': '203.0.113.99' },
    });

    const cfg = { bucket: 'test_chat_bucket', maxRequests: 2, windowMs: 60_000 };
    expect(enforceApiRateLimit(reqA, cfg)).toBe(null);
    expect(enforceApiRateLimit(reqA, cfg)).toBe(null);

    const blocked = enforceApiRateLimit(reqA, cfg);
    expect(blocked).toBeTruthy();
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(Number(blocked?.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    const json = await blocked!.json();
    expect(json.code).toBe('RATE_LIMITED');

    // Different visitor IP remains completely unaffected
    expect(enforceApiRateLimit(reqB, cfg)).toBe(null);

    // Window expiry allows requests again
    const futureAllowed = checkRateLimit(reqA, cfg, Date.now() + 65_000);
    expect(futureAllowed.allowed).toBe(true);
  });

  it('clamps timeouts on Netlify serverless runtime while preserving standard budgets locally', () => {
    const prevNetlify = process.env.NETLIFY;
    const prevLambda = process.env.AWS_LAMBDA_FUNCTION_NAME;
    try {
      delete process.env.NETLIFY;
      delete process.env.AWS_LAMBDA_FUNCTION_NAME;
      expect(isServerlessNetlifyRuntime()).toBe(false);
      expect(getAdaptiveTimeoutMs(25000, 4200)).toBe(25000);

      process.env.NETLIFY = 'true';
      expect(isServerlessNetlifyRuntime()).toBe(true);
      expect(getAdaptiveTimeoutMs(25000, 4200)).toBe(4200);
    } finally {
      if (prevNetlify === undefined) delete process.env.NETLIFY;
      else process.env.NETLIFY = prevNetlify;
      if (prevLambda === undefined) delete process.env.AWS_LAMBDA_FUNCTION_NAME;
      else process.env.AWS_LAMBDA_FUNCTION_NAME = prevLambda;
    }
  });

  it('extracts and normalizes cloudflared terminal logs, bare localhost, and blocks dangerous schemes', () => {
    const noisyCloudflaredPaste =
      '2026-12-04T10:15:00Z INF +------------------------------------------------------------+\n' +
      '2026-12-04T10:15:00Z INF |  https://solar-falcon-88.trycloudflare.com                |\n' +
      '2026-12-04T10:15:00Z INF +------------------------------------------------------------+';

    const lmsTunnel = extractAndNormalizeLocalOrTunnelUrl(noisyCloudflaredPaste, 'lmstudio');
    expect(lmsTunnel.url).toBe('https://solar-falcon-88.trycloudflare.com/v1');
    expect(lmsTunnel.mode).toBe('https-tunnel');
    expect(lmsTunnel.extracted).toBe(true);

    const ollamaTunnel = extractAndNormalizeLocalOrTunnelUrl(noisyCloudflaredPaste, 'ollama');
    expect(ollamaTunnel.url).toBe('https://solar-falcon-88.trycloudflare.com');
    expect(ollamaTunnel.mode).toBe('https-tunnel');

    const bareLocal = extractAndNormalizeLocalOrTunnelUrl('localhost:1234', 'lmstudio');
    expect(bareLocal.url).toBe('http://localhost:1234/v1');
    expect(bareLocal.mode).toBe('local-loopback');

    const mistakenlyPastedTags = extractAndNormalizeLocalOrTunnelUrl(
      'http://localhost:11434/api/tags',
      'ollama',
    );
    expect(mistakenlyPastedTags.url).toBe('http://localhost:11434');

    const lanHttp = extractAndNormalizeLocalOrTunnelUrl('http://192.168.178.61:1234', 'lmstudio');
    expect(lanHttp.mode).toBe('lan-ip');
    expect(lanHttp.warning).toContain('Mixed Content');

    const fileScheme = extractAndNormalizeLocalOrTunnelUrl('file:///etc/passwd', 'lmstudio');
    expect(fileScheme.mode).toBe('invalid');
    expect(fileScheme.url).toBe('');
  });

  it('generates transparent auditable .bat and .sh quick-tunnel launcher scripts', () => {
    const winLms = generateLocalLauncherScript('lmstudio', 'windows');
    expect(winLms.filename).toBe('dev0-connect-lmstudio.bat');
    expect(winLms.content).toContain('cloudflared tunnel --url http://localhost:1234');
    expect(winLms.content).not.toContain('curl |');

    const unixOllama = generateLocalLauncherScript('ollama', 'unix');
    expect(unixOllama.filename).toBe('dev0-connect-ollama.sh');
    expect(unixOllama.content).toContain('export OLLAMA_ORIGINS="*"');
    expect(unixOllama.content).toContain('cloudflared tunnel --url http://localhost:11434');
    expect(unixOllama.content).not.toContain('curl -fsSL');
  });

  it('detects browser environment and scans local LM Studio / Ollama servers cleanly', async () => {
    const chromeEnv = detectBrowserEnvironment(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36',
      'https://ezdev-dev0.netlify.app/settings',
    );
    expect(chromeEnv.browser).toBe('chrome');
    expect(chromeEnv.isMobile).toBe(false);
    expect(chromeEnv.isRemoteHttpsPage).toBe(true);

    // Mock successful LM Studio local scan
    const lmsHit = await scanLocalServerEndpoints('lmstudio', {
      pageUrl: 'https://ezdev-dev0.netlify.app/',
      fetchImpl: (async (url: any) => {
        if (String(url).includes('http://localhost:1234/v1/models')) {
          return new Response(
            JSON.stringify({ data: [{ id: 'qwen2.5-coder-7b-instruct' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        throw new Error('ECONNREFUSED');
      }) as typeof fetch,
    });
    expect(lmsHit.status).toBe('connected');
    expect(lmsHit.workingUrl).toBe('http://localhost:1234/v1');
    expect(lmsHit.models).toContain('qwen2.5-coder-7b-instruct');

    // Mock Mixed Content LAN IP on public HTTPS
    const mixedScan = await scanLocalServerEndpoints('lmstudio', {
      customUrl: 'http://192.168.178.61:1234',
      pageUrl: 'https://ezdev-dev0.netlify.app/',
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as typeof fetch,
    });
    expect(mixedScan.status).toBe('mixed_content');
  });

  it('enforces 2026 Netlify security headers and rate-limiting across all 9 API routes', () => {
    const rootDir = path.resolve(__dirname, '..', '..');
    const netlifyToml = fs.readFileSync(path.join(rootDir, 'netlify.toml'), 'utf8');

    expect(netlifyToml).toContain('Cross-Origin-Opener-Policy = "same-origin-allow-popups"');
    expect(netlifyToml).not.toContain('Cross-Origin-Opener-Policy = "same-origin"\n');
    expect(netlifyToml).toContain('X-Content-Type-Options = "nosniff"');
    expect(netlifyToml).toContain('Strict-Transport-Security');
    expect(netlifyToml).toContain('Cache-Control = "no-store"');

    const apiRoutes = [
      'app/api/chat+api.ts',
      'app/api/search+api.ts',
      'app/api/fetch+api.ts',
      'app/api/models+api.ts',
      'app/api/openai-proxy+api.ts',
      'app/api/pool+api.ts',
      'app/api/sandbox+api.ts',
      'app/api/waf-session+api.ts',
      'app/api/waf-proxy+api.ts',
    ];

    for (const relPath of apiRoutes) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      expect(content).toContain('enforceApiRateLimit');
    }
  });
});

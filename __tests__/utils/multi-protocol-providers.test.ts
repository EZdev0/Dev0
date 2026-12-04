import fs from 'fs';
import path from 'path';
import {
  AI_PROVIDERS,
  AIProviderType,
  DEFAULT_SETTINGS,
  getProviderApiKey,
  buildProviderKeyUpdate,
} from '../../types';
import {
  buildLocalEndpointGuidance,
  detectEndpointProtocol,
  resolveProviderChatUrl,
  resolveProviderModelsUrl,
  resolveRelativeProviderUrl,
  ResolvedProtocolType,
  safeServerFetch,
} from '../../utils/url-safety';
import {
  buildDiagnosticJsonReport,
  buildDiagnosticMarkdownReport,
  buildDiagnosticTextReport,
  detectHtmlOrWafChallenge,
  extractModelsFromAnyResponse,
  extractTextFromCustomResponse,
  getValueByDotPath,
  isAllowedCustomHeaderName,
  parseScriptOrConfigToCustomFormat,
  parseSseStreamResponse,
  redactSecretsForDiagnostics,
  renderCustomRequestBody,
  sanitizeExtraHeaders,
} from '../../utils/custom-adapter';
import {
  buildSystemPrompt,
  isChatCompletionsDisabledError,
  supportsNativeReasoning,
} from '../../utils/ai-service';
import {
  deleteProviderProfileFromSettings,
  exportProviderProfileJson,
  getEffectiveProviders,
  importProvidersFromAnySource,
  upsertProviderProfileInSettings,
} from '../../utils/provider-registry';
import {
  buildWafChallengeDescriptor,
  clearWafClearance,
  getWafClearanceForUrl,
  isWafChallengeError,
  sanitizeWafCookieHeader,
  setWafClearanceForUrl,
  WafChallengeError,
} from '../../utils/waf-session';
import { POST as modelsPOST } from '../../app/api/models+api';
import { POST as openaiProxyPOST } from '../../app/api/openai-proxy+api';

const ROOT = path.resolve(__dirname, '../..');

describe('Multi-Protocol AI Architecture & All 22 Providers', () => {
  describe('Provider Catalog & Backwards-Compatible API Key Resolution', () => {
    const expectedProviders: AIProviderType[] = [
      'rork',
      'groq',
      'gemini',
      'openrouter',
      'cerebras',
      'huggingface',
      'siliconflow',
      'openai',
      'anthropic',
      'deepseek',
      'mistral',
      'xai',
      'nvidia',
      'cohere',
      'together',
      'fireworks',
      'perplexity',
      'zhipu',
      'moonshot',
      'lmstudio',
      'ollama',
      'custom',
    ];

    it('includes all 22 providers with valid protocol, models, and clean URLs', () => {
      expect(AI_PROVIDERS.length).toBe(22);
      const ids = AI_PROVIDERS.map(p => p.id);
      for (const expectedId of expectedProviders) {
        expect(ids).toContain(expectedId);
      }
      const lmStudioProv = AI_PROVIDERS.find(p => p.id === 'lmstudio');
      const ollamaProv = AI_PROVIDERS.find(p => p.id === 'ollama');
      expect(lmStudioProv?.name).toBe('LM Studio (Local Provider)');
      expect(ollamaProv?.name).toBe('Ollama (Local Provider)');

      for (const prov of AI_PROVIDERS) {
        expect(prov.name.length).toBeGreaterThan(0);
        expect(prov.protocol).toBeDefined();
        expect(Array.isArray(prov.models)).toBe(true);
        expect(prov.models.length).toBeGreaterThan(0);
        if (prov.id !== 'rork' && prov.id !== 'custom') {
          expect(prov.baseUrl).toBeDefined();
          const resolvedProto = detectEndpointProtocol(prov.baseUrl!, prov.protocol);
          const chatUrl = resolveProviderChatUrl(prov.baseUrl!, resolvedProto, prov.models[0].id);
          const modelsUrl = resolveProviderModelsUrl(prov.baseUrl!, resolvedProto);
          expect(chatUrl).not.toContain('/v1/v1');
          expect(modelsUrl).not.toContain('/v1/v1');
          expect(chatUrl).not.toContain('/v1/models/v1');
        }
      }
    });

    it('syncs legacy key fields and providerKeys map seamlessly via getProviderApiKey & buildProviderKeyUpdate', () => {
      expect(DEFAULT_SETTINGS.customProtocol).toBe('auto');
      expect(DEFAULT_SETTINGS.providerKeys).toEqual({});

      // Legacy top-level key read
      const legacySettings = {
        ...DEFAULT_SETTINGS,
        openaiKey: 'sk-legacy-openai',
        groqKey: 'gsk_legacy_groq',
      };
      expect(getProviderApiKey(legacySettings, 'openai')).toBe('sk-legacy-openai');
      expect(getProviderApiKey(legacySettings, 'groq')).toBe('gsk_legacy_groq');

      // Writing a legacy provider updates both legacy field and providerKeys
      const openAiPatch = buildProviderKeyUpdate(legacySettings, 'openai', 'sk-new-openai');
      const afterOpenAi = { ...legacySettings, ...openAiPatch };
      expect(afterOpenAi.openaiKey).toBe('sk-new-openai');
      expect(afterOpenAi.providerKeys?.openai).toBe('sk-new-openai');
      expect(getProviderApiKey(afterOpenAi, 'openai')).toBe('sk-new-openai');

      // Writing new providers persists in providerKeys without overwriting others
      const deepSeekPatch = buildProviderKeyUpdate(afterOpenAi, 'deepseek', 'sk-ds-123');
      const afterDeepSeek = { ...afterOpenAi, ...deepSeekPatch };
      const coherePatch = buildProviderKeyUpdate(afterDeepSeek, 'cohere', 'co-key-456');
      const afterCohere = { ...afterDeepSeek, ...coherePatch };

      expect(getProviderApiKey(afterCohere, 'deepseek')).toBe('sk-ds-123');
      expect(getProviderApiKey(afterCohere, 'cohere')).toBe('co-key-456');
      expect(getProviderApiKey(afterCohere, 'openai')).toBe('sk-new-openai');
      expect(getProviderApiKey(afterCohere, 'groq')).toBe('gsk_legacy_groq');
    });
  });

  describe('Protocol Auto-Detection & Multi-Protocol URL Normalization', () => {
    it('auto-detects all 6 protocol families and honors explicit overrides', () => {
      expect(detectEndpointProtocol('https://api.anthropic.com/v1')).toBe('anthropic');
      expect(detectEndpointProtocol('https://my-proxy.example.com/v1/messages')).toBe('anthropic');
      expect(detectEndpointProtocol('https://generativelanguage.googleapis.com/v1beta')).toBe('gemini');
      expect(detectEndpointProtocol('https://api.cohere.com')).toBe('cohere');
      expect(detectEndpointProtocol('http://localhost:11434')).toBe('ollama');
      expect(detectEndpointProtocol('http://127.0.0.1:11434/api/chat')).toBe('ollama');
      expect(detectEndpointProtocol('https://api.openai.com/v1/responses')).toBe('openai-responses');
      expect(detectEndpointProtocol('https://api.xingchiapi.com/v1/models')).toBe('openai-chat');
      expect(detectEndpointProtocol('https://api.deepseek.com/v1')).toBe('openai-chat');

      // Explicit protocol override always wins over auto-detection
      expect(detectEndpointProtocol('https://relay.example.com', 'anthropic')).toBe('anthropic');
      expect(detectEndpointProtocol('https://relay.example.com', 'gemini')).toBe('gemini');
      expect(detectEndpointProtocol('https://relay.example.com', 'cohere')).toBe('cohere');
      expect(detectEndpointProtocol('https://relay.example.com', 'ollama')).toBe('ollama');
      expect(detectEndpointProtocol('https://relay.example.com', 'openai-responses')).toBe('openai-responses');
      expect(detectEndpointProtocol('https://api.anthropic.com/v1', 'openai-chat')).toBe('openai-chat');
    });

    it('resolves exact chat and models URLs for every protocol without duplicate /v1 segments', () => {
      // OpenAI Chat (including Perplexity root /chat/completions, Fireworks, Zhipu, pasted /v1/models)
      expect(resolveProviderChatUrl('https://api.xingchiapi.com/v1/models', 'openai-chat')).toBe(
        'https://api.xingchiapi.com/v1/chat/completions',
      );
      expect(resolveProviderChatUrl('https://api.perplexity.ai', 'openai-chat')).toBe(
        'https://api.perplexity.ai/chat/completions',
      );
      expect(resolveProviderChatUrl('https://api.fireworks.ai/inference/v1', 'openai-chat')).toBe(
        'https://api.fireworks.ai/inference/v1/chat/completions',
      );
      expect(resolveProviderChatUrl('https://open.bigmodel.cn/api/paas/v4', 'openai-chat')).toBe(
        'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      );
      expect(resolveProviderModelsUrl('https://api.fireworks.ai/inference/v1', 'openai-chat')).toBe(
        'https://api.fireworks.ai/inference/v1/models',
      );

      // OpenAI Responses
      expect(resolveProviderChatUrl('https://api.openai.com/v1', 'openai-responses')).toBe(
        'https://api.openai.com/v1/responses',
      );
      expect(resolveProviderChatUrl('https://api.openai.com/v1/chat/completions', 'openai-responses')).toBe(
        'https://api.openai.com/v1/responses',
      );
      expect(resolveProviderModelsUrl('https://api.openai.com/v1/responses', 'openai-responses')).toBe(
        'https://api.openai.com/v1/models',
      );

      // Anthropic Native
      expect(resolveProviderChatUrl('https://api.anthropic.com', 'anthropic')).toBe(
        'https://api.anthropic.com/v1/messages',
      );
      expect(resolveProviderChatUrl('https://api.anthropic.com/v1/messages', 'anthropic')).toBe(
        'https://api.anthropic.com/v1/messages',
      );
      expect(resolveProviderModelsUrl('https://api.anthropic.com/v1/messages', 'anthropic')).toBe(
        'https://api.anthropic.com/v1/models',
      );

      // Gemini Native
      expect(
        resolveProviderChatUrl('https://generativelanguage.googleapis.com/v1beta', 'gemini', 'gemini-2.5-flash'),
      ).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
      expect(
        resolveProviderModelsUrl('https://generativelanguage.googleapis.com/v1beta', 'gemini'),
      ).toBe('https://generativelanguage.googleapis.com/v1beta/models');

      // Cohere Native v2
      expect(resolveProviderChatUrl('https://api.cohere.com', 'cohere')).toBe('https://api.cohere.com/v2/chat');
      expect(resolveProviderChatUrl('https://api.cohere.com/v2/chat', 'cohere')).toBe('https://api.cohere.com/v2/chat');
      expect(resolveProviderModelsUrl('https://api.cohere.com', 'cohere')).toBe('https://api.cohere.com/v1/models');

      // Ollama Native & clean fallback from /api/tags -> /v1/models (never /api/tags/v1/models)
      expect(resolveProviderChatUrl('http://localhost:11434', 'ollama')).toBe('http://localhost:11434/api/chat');
      expect(resolveProviderChatUrl('http://localhost:11434/v1', 'ollama')).toBe('http://localhost:11434/api/chat');
      expect(resolveProviderModelsUrl('http://localhost:11434', 'ollama')).toBe('http://localhost:11434/api/tags');
      expect(resolveProviderModelsUrl('http://localhost:11434/api/tags', 'openai-chat')).toBe(
        'http://localhost:11434/v1/models',
      );
      expect(resolveProviderChatUrl('http://localhost:11434/api/tags', 'openai-chat')).toBe(
        'http://localhost:11434/v1/chat/completions',
      );

      // LM Studio on port 1234 must always detect as openai-chat (never ollama)
      expect(detectEndpointProtocol('http://192.168.178.61:1234')).toBe('openai-chat');
      expect(detectEndpointProtocol('http://localhost:1234/v1')).toBe('openai-chat');
      expect(resolveProviderModelsUrl('http://192.168.178.61:1234', 'openai-chat')).toBe(
        'http://192.168.178.61:1234/v1/models',
      );
    });

    it('builds exact Netlify HTTPS Mixed-Content / CORS / Tunnel guidance and applies localProviderUrls overrides', () => {
      // 1. HTTPS Netlify -> HTTP LAN IP (e.g. LM Studio on 192.168.178.61:1234)
      const lanGuide = buildLocalEndpointGuidance('http://192.168.178.61:1234/v1', {
        pageOrigin: 'https://ezdev-dev0.netlify.app',
        providerId: 'lmstudio',
      });
      expect(lanGuide.isMixedContentBlocked).toBe(true);
      expect(lanGuide.isLanIp).toBe(true);
      expect(lanGuide.isRemoteHttpsOrigin).toBe(true);
      expect(lanGuide.quickCommands.some(c => c.command.includes('cloudflared tunnel --url http://192.168.178.61:1234'))).toBe(true);
      expect(lanGuide.quickCommands.some(c => c.command.includes('tailscale funnel'))).toBe(true);

      // 2. HTTPS Netlify -> localhost LM Studio
      const lmLocalGuide = buildLocalEndpointGuidance('http://localhost:1234/v1', {
        pageOrigin: 'https://ezdev-dev0.netlify.app',
        providerId: 'lmstudio',
      });
      expect(lmLocalGuide.isMixedContentBlocked).toBe(false);
      expect(lmLocalGuide.isLoopback).toBe(true);
      expect(lmLocalGuide.quickCommands.some(c => c.command.includes('lms server start --cors'))).toBe(true);

      // 3. HTTPS Netlify -> localhost Ollama
      const ollamaGuide = buildLocalEndpointGuidance('http://localhost:11434', {
        pageOrigin: 'https://ezdev-dev0.netlify.app',
        providerId: 'ollama',
      });
      expect(ollamaGuide.isMixedContentBlocked).toBe(false);
      expect(ollamaGuide.quickCommands.some(c => c.command.includes('OLLAMA_ORIGINS="*" ollama serve'))).toBe(true);

      // 4. Local provider URL override to Cloudflare HTTPS tunnel automatically enables CORS-safe proxy
      const overridden = getEffectiveProviders({
        ...DEFAULT_SETTINGS,
        localProviderUrls: {
          lmstudio: 'https://demo-tunnel.trycloudflare.com/v1',
        },
      });
      const lmProf = overridden.find(p => p.id === 'lmstudio');
      expect(lmProf?.baseUrl).toBe('https://demo-tunnel.trycloudflare.com/v1');
      expect(lmProf?.modelsUrl).toBe('https://demo-tunnel.trycloudflare.com/v1/models');
      expect(lmProf?.preferProxyOnWeb).toBe(true);
    });
  });

  describe('/api/models Multi-Protocol Live Discovery & SSRF Guard', () => {
    it('blocks unsafe internal/metadata targets across all protocols with 400 + no-store', async () => {
      const protocols: ResolvedProtocolType[] = [
        'openai-chat',
        'openai-responses',
        'anthropic',
        'gemini',
        'cohere',
        'ollama',
      ];

      for (const protocol of protocols) {
        const req = new Request('http://localhost:3000/api/models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: 'http://169.254.169.254/latest/meta-data/',
            protocol,
          }),
        });
        const res = await modelsPOST(req);
        expect(res.status).toBe(400);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
      }
    });

    it('normalizes Anthropic, Gemini, Cohere, Ollama, and OpenAI model responses with correct auth headers', async () => {
      const origFetch = global.fetch;
      const captured: { url: string; headers: Record<string, string> }[] = [];

      global.fetch = (async (input: any, init?: any) => {
        const url = String(input);
        const headers = (init?.headers || {}) as Record<string, string>;
        captured.push({ url, headers });

        if (url.includes('api.anthropic.com')) {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'claude-sonnet-4-20250514', display_name: 'Claude Sonnet 4' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('generativelanguage.googleapis.com')) {
          return new Response(
            JSON.stringify({
              models: [
                {
                  name: 'models/gemini-2.5-flash',
                  displayName: 'Gemini 2.5 Flash',
                  supportedGenerationMethods: ['generateContent'],
                },
                {
                  name: 'models/text-embedding-004',
                  displayName: 'Text Embedding',
                  supportedGenerationMethods: ['embedContent'],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('api.cohere.com')) {
          return new Response(
            JSON.stringify({
              models: [
                { name: 'command-a-03-2025', endpoints: ['chat'] },
                { name: 'embed-v4', endpoints: ['embed'] },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('localhost:11434/api/tags')) {
          return new Response(
            JSON.stringify({
              models: [{ name: 'qwen2.5-coder:7b' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            data: [{ id: 'deepseek-chat', owned_by: 'deepseek' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      try {
        // 1. Anthropic
        const antRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://api.anthropic.com/v1',
              apiKey: 'sk-ant-test',
              protocol: 'anthropic',
            }),
          }),
        );
        const antJson = await antRes.json();
        expect(antRes.status).toBe(200);
        expect(antJson.protocol).toBe('anthropic');
        expect(antJson.data[0].id).toBe('claude-sonnet-4-20250514');
        expect(captured[0].headers['x-api-key']).toBe('sk-ant-test');
        expect(captured[0].headers['anthropic-version']).toBe('2023-06-01');

        // 2. Gemini (must send x-goog-api-key header and NEVER ?key= in URL)
        const gemRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://generativelanguage.googleapis.com/v1beta',
              apiKey: 'AIzaTestKey123',
              protocol: 'gemini',
            }),
          }),
        );
        const gemJson = await gemRes.json();
        expect(gemRes.status).toBe(200);
        expect(gemJson.data).toHaveLength(1);
        expect(gemJson.data[0].id).toBe('gemini-2.5-flash');
        expect(captured[1].url).not.toContain('?key=');
        expect(captured[1].headers['x-goog-api-key']).toBe('AIzaTestKey123');

        // 3. Cohere (filters out embed-only models)
        const cohRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://api.cohere.com',
              apiKey: 'co-test-key',
              protocol: 'cohere',
            }),
          }),
        );
        const cohJson = await cohRes.json();
        expect(cohRes.status).toBe(200);
        expect(cohJson.data).toHaveLength(1);
        expect(cohJson.data[0].id).toBe('command-a-03-2025');
        expect(captured[2].headers.Authorization).toBe('Bearer co-test-key');

        // 4. Ollama local native /api/tags
        const ollRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'http://localhost:11434',
              protocol: 'ollama',
            }),
          }),
        );
        const ollJson = await ollRes.json();
        expect(ollRes.status).toBe(200);
        expect(ollJson.data[0].id).toBe('qwen2.5-coder:7b');

        // 5. OpenAI-compatible (DeepSeek)
        const dsRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://api.deepseek.com/v1',
              apiKey: 'sk-ds-test',
              protocol: 'openai-chat',
            }),
          }),
        );
        const dsJson = await dsRes.json();
        expect(dsRes.status).toBe(200);
        expect(dsJson.data[0].id).toBe('deepseek-chat');
      } finally {
        global.fetch = origFetch;
      }
    });
  });

  describe('/api/openai-proxy Universal Multi-Protocol Routing & Security', () => {
    it('blocks private/loopback targets across all 6 protocols with HTTP 400 + no-store', async () => {
      const protocols: ResolvedProtocolType[] = [
        'openai-chat',
        'openai-responses',
        'anthropic',
        'gemini',
        'cohere',
        'ollama',
      ];
      for (const protocol of protocols) {
        const req = new Request('http://localhost:3000/api/openai-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: 'http://127.0.0.1:8080/v1',
            protocol,
            model: 'test-model',
            body: { model: 'test-model', messages: [] },
          }),
        });
        const res = await openaiProxyPOST(req);
        expect(res.status).toBe(400);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
      }
    });

    it('applies exact protocol auth headers and strips non-allowlisted extraHeaders', async () => {
      const origFetch = global.fetch;
      const calls: { url: string; headers: Record<string, string> }[] = [];
      global.fetch = (async (input: any, init?: any) => {
        calls.push({ url: String(input), headers: (init?.headers || {}) as Record<string, string> });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      try {
        // Anthropic proxy call with disallowed custom header attempt
        const antRes = await openaiProxyPOST(
          new Request('http://localhost:3000/api/openai-proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://api.anthropic.com/v1',
              protocol: 'anthropic',
              apiKey: 'sk-ant-secret',
              extraHeaders: {
                'anthropic-version': '2023-06-01',
                'x-forwarded-for': '127.0.0.1',
                cookie: 'session=stolen',
              },
              body: { model: 'claude-sonnet-4-20250514', max_tokens: 64, messages: [] },
            }),
          }),
        );
        expect(antRes.status).toBe(200);
        expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
        expect(calls[0].headers['x-api-key']).toBe('sk-ant-secret');
        expect(calls[0].headers['anthropic-version']).toBe('2023-06-01');
        expect(calls[0].headers['x-forwarded-for']).toBeUndefined();
        expect(calls[0].headers.cookie).toBeUndefined();

        // Gemini proxy call (uses x-goog-api-key header, never ?key=)
        const gemRes = await openaiProxyPOST(
          new Request('http://localhost:3000/api/openai-proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://generativelanguage.googleapis.com/v1beta',
              protocol: 'gemini',
              model: 'gemini-2.5-flash',
              apiKey: 'AIzaGeminiProxyKey',
              body: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
            }),
          }),
        );
        expect(gemRes.status).toBe(200);
        expect(calls[1].url).toBe(
          'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        );
        expect(calls[1].url).not.toContain('?key=');
        expect(calls[1].headers['x-goog-api-key']).toBe('AIzaGeminiProxyKey');
      } finally {
        global.fetch = origFetch;
      }
    });
  });

  describe('AI Service Multi-Protocol & Secret-Header Static Invariants', () => {
    it('implements all 6 protocol handlers, reasoning-model max_completion_tokens, and header-only Gemini auth', () => {
      const aiServiceSrc = fs.readFileSync(path.join(ROOT, 'utils/ai-service.ts'), 'utf8');
      expect(aiServiceSrc).toContain('async function callOpenAI(');
      expect(aiServiceSrc).toContain('async function callOpenAIResponses(');
      expect(aiServiceSrc).toContain('async function callAnthropic(');
      expect(aiServiceSrc).toContain('async function callGemini(');
      expect(aiServiceSrc).toContain('async function callCohere(');
      expect(aiServiceSrc).toContain('async function callOllama(');
      expect(aiServiceSrc).toContain('async function postUniversalProxy(');
      expect(aiServiceSrc).toContain('async function callCustomFormat(');
      expect(aiServiceSrc).toContain('max_completion_tokens');
      expect(aiServiceSrc).toContain("'x-goog-api-key': apiKey");
      expect(aiServiceSrc).not.toContain('generateContent?key=');
    });
  });

  describe('Custom Format Adapter, Safe Script Importer & Auto-Probe Diagnostics', () => {
    it('parses cURL, JS fetch, Python requests, and JSON format configs safely without eval', () => {
      // 1. cURL Anthropic snippet
      const curlRes = parseScriptOrConfigToCustomFormat(`
        curl https://my-claude-relay.example.com/v1/messages \\
          -H "x-api-key: sk-ant-real-demo-key-999" \\
          -H "anthropic-version: 2023-06-01" \\
          -d '{"model":"claude-sonnet-4-20250514","max_tokens":1024,"messages":[{"role":"user","content":"Hello"}]}'
      `);
      expect(curlRes.ok).toBe(true);
      expect(curlRes.sourceType).toBe('curl');
      expect(curlRes.detectedProtocol).toBe('anthropic');
      expect(curlRes.format.authType).toBe('x-api-key');
      expect(curlRes.format.extraHeaders?.['anthropic-version']).toBe('2023-06-01');
      expect(curlRes.detectedModel).toBe('claude-sonnet-4-20250514');
      expect(curlRes.format.requestBodyTemplate).toContain('{{model}}');
      expect(curlRes.format.requestBodyTemplate).toContain('{{messages}}');

      // 2. Python requests snippet
      const pyRes = parseScriptOrConfigToCustomFormat(`
        import requests
        requests.post(
          "https://api.custom-ai.example.com/generate",
          headers={"Authorization": "Bearer $MY_API_KEY", "X-Title": "Dev0"},
          json={"model": "fast-llm-v2", "prompt": "hi", "temperature": 0.5}
        )
      `);
      expect(pyRes.ok).toBe(true);
      expect(pyRes.sourceType).toBe('python');
      expect(pyRes.format.chatUrl).toBe('https://api.custom-ai.example.com/generate');
      expect(pyRes.format.authType).toBe('bearer');
      expect(pyRes.detectedApiKey).toBeUndefined(); // placeholder $MY_API_KEY must NOT be treated as a real key
      expect(pyRes.detectedModel).toBe('fast-llm-v2');
      expect(pyRes.format.requestBodyTemplate).toContain('{{prompt}}');

      // 3. Direct JSON Custom Format
      const jsonRes = parseScriptOrConfigToCustomFormat(
        JSON.stringify({
          name: 'Custom JSON Relay',
          chatUrl: 'https://relay.example.org/chat',
          modelsUrl: 'https://relay.example.org/catalog',
          authType: 'custom-header',
          authHeaderName: 'X-Relay-Token',
          authPrefix: 'Token ',
          responseTextPath: 'result.reply',
          modelsResponsePath: 'result.items',
          modelIdField: 'slug',
        }),
      );
      expect(jsonRes.ok).toBe(true);
      expect(jsonRes.sourceType).toBe('json-format');
      expect(jsonRes.format.authType).toBe('custom-header');
      expect(jsonRes.format.authHeaderName).toBe('X-Relay-Token');
      expect(jsonRes.format.modelsUrl).toBe('https://relay.example.org/catalog');
      expect(jsonRes.format.responseTextPath).toBe('result.reply');
    });

    it('renders declarative JSON templates safely and blocks prototype traversal & forbidden headers', () => {
      const rendered = renderCustomRequestBody(
        JSON.stringify({
          model: '{{model}}',
          messages: '{{messages}}',
          temperature: '{{temperature}}',
          max_tokens: '{{max_tokens}}',
          prompt: '{{prompt}}',
        }),
        {
          model: 'my-model-x',
          messages: [{ role: 'user', content: 'Hello' }],
          prompt: 'Hello',
          system: 'Be helpful',
          temperature: 0.2,
          maxTokens: 512,
        },
      );
      expect(rendered.model).toBe('my-model-x');
      expect(Array.isArray(rendered.messages)).toBe(true);
      expect(rendered.temperature).toBe(0.2);
      expect(rendered.max_tokens).toBe(512);

      // Prototype traversal protection
      expect(getValueByDotPath({ a: { b: 'ok' } }, 'a.b')).toBe('ok');
      expect(getValueByDotPath({ a: 1 }, '__proto__.polluted')).toBeUndefined();
      expect(getValueByDotPath({ a: 1 }, 'constructor.prototype')).toBeUndefined();

      // Header validation & secret redaction
      expect(isAllowedCustomHeaderName('X-Custom-Token')).toBe(true);
      expect(isAllowedCustomHeaderName('Cookie')).toBe(false);
      expect(isAllowedCustomHeaderName('X-Forwarded-For')).toBe(false);
      expect(isAllowedCustomHeaderName('Host')).toBe(false);
      const sanitized = sanitizeExtraHeaders({
        'X-Title': 'Dev0',
        Cookie: 'session=bad',
        Authorization: 'Bearer hijack',
      });
      expect(sanitized['X-Title']).toBe('Dev0');
      expect(sanitized.Cookie).toBeUndefined();
      expect(sanitized.Authorization).toBeUndefined();

      const redacted = redactSecretsForDiagnostics(
        'Invalid key sk-secret1234567890 with Bearer mytokenvalue1234',
        'sk-secret1234567890',
      );
      expect(redacted).not.toContain('sk-secret1234567890');
      expect(redacted).not.toContain('mytokenvalue1234');

      // Universal text & model extractors (including OpenRouter /api/v1/chat/completions endpoints)
      expect(extractTextFromCustomResponse({ nested: { answer: 'WORKS' } }, 'nested.answer')).toBe('WORKS');
      expect(extractTextFromCustomResponse({ output_text: 'Responses OK' })).toBe('Responses OK');
      const models = extractModelsFromAnyResponse(
        { result: { items: [{ slug: 'alpha-1', title: 'Alpha 1' }] } },
        'result.items',
        'slug',
        'title',
      );
      expect(models).toHaveLength(1);
      expect(models[0].id).toBe('alpha-1');

      const openRouterModels = extractModelsFromAnyResponse({
        data: [
          { id: 'openai/gpt-4o', name: 'GPT-4o', endpoints: ['/api/v1/chat/completions', '/api/v1/messages'] },
          { id: 'cohere/embed-v4', name: 'Embed', endpoints: ['embed'] },
        ],
      });
      expect(openRouterModels).toHaveLength(1);
      expect(openRouterModels[0].id).toBe('openai/gpt-4o');
    });

    it('auto-probes fallback /models paths in /api/models and returns full redacted diagnostics', async () => {
      const origFetch = global.fetch;
      global.fetch = (async (input: any) => {
        const url = String(input);
        if (url.endsWith('/v1/models')) {
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        }
        if (url.endsWith('/models')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'custom-pro-1', name: 'Custom Pro 1' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not Found', { status: 404 });
      }) as typeof fetch;

      try {
        const res = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://api.nonstandard-ai.example.com',
              apiKey: 'sk-probe-secret-9999',
              protocol: 'auto',
              autoProbe: true,
            }),
          }),
        );
        const json = await res.json();
        expect(res.status).toBe(200);
        expect(json.data).toHaveLength(1);
        expect(json.data[0].id).toBe('custom-pro-1');
        expect(json.diagnostics.attempts.length).toBeGreaterThanOrEqual(2);
        expect(json.diagnostics.attempts[0].status).toBe(404);
        expect(json.diagnostics.attempts[1].status).toBe(200);
      } finally {
        global.fetch = origFetch;
      }
    });

    it('supports custom-format & diagnosticMode in /api/openai-proxy with secret redaction', async () => {
      const origFetch = global.fetch;
      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};
      global.fetch = (async (input: any, init?: any) => {
        capturedUrl = String(input);
        capturedHeaders = (init?.headers || {}) as Record<string, string>;
        return new Response(
          JSON.stringify({
            result: { reply: 'OK from custom format' },
            echoedKeyLeak: 'sk-super-secret-token-42',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      try {
        const res = await openaiProxyPOST(
          new Request('http://localhost:3000/api/openai-proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://relay.example.org/v2/{{model}}/infer',
              protocol: 'custom-format',
              model: 'my-model',
              apiKey: 'sk-super-secret-token-42',
              diagnosticMode: true,
              customAuth: {
                authType: 'custom-header',
                authHeaderName: 'X-Relay-Key',
                authPrefix: 'Key ',
              },
              extraHeaders: {
                'X-Client': 'Dev0',
                Cookie: 'blocked=1',
              },
              body: { prompt: 'Reply with OK' },
            }),
          }),
        );
        const diag = await res.json();
        expect(res.status).toBe(200);
        expect(capturedUrl).toBe('https://relay.example.org/v2/my-model/infer');
        expect(capturedHeaders['X-Relay-Key']).toBe('Key sk-super-secret-token-42');
        expect(capturedHeaders['X-Client']).toBe('Dev0');
        expect(capturedHeaders.Cookie).toBeUndefined();
        expect(diag.ok).toBe(true);
        expect(diag.authHeaderUsed).toBe('X-Relay-Key');
        expect(diag.rawPreview).not.toContain('sk-super-secret-token-42');
      } finally {
        global.fetch = origFetch;
      }
    });

    it('detects Aliyun WAF & Cloudflare HTTP 200 HTML Captchas, prevents false-positive replies, and builds redacted MD/JSON diagnostic logs', async () => {
      const aliyunHtml =
        '<!doctype html><meta charset="UTF-8"><meta name="aliyun_waf_aa" content="ff926c7f"><div id="aliyunCaptcha-sliding-slider"></div>';

      const wafRes = detectHtmlOrWafChallenge(aliyunHtml, 'text/html; charset=utf-8');
      expect(wafRes.isHtml).toBe(true);
      expect(wafRes.isWafChallenge).toBe(true);
      expect(wafRes.vendor).toContain('Aliyun WAF');
      expect(extractTextFromCustomResponse(aliyunHtml)).toBe('');

      const cfRes = detectHtmlOrWafChallenge(
        '<!doctype html><html><title>Just a moment...</title><script>window.__cf_chl_opt={}</script></html>',
        'text/html',
      );
      expect(cfRes.isWafChallenge).toBe(true);
      expect(cfRes.vendor).toContain('Cloudflare');

      // /api/openai-proxy must mark diagnosticMode ok=false AND return 502 JSON error in chat mode
      const origFetch = global.fetch;
      global.fetch = (async () =>
        new Response(aliyunHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })) as typeof fetch;

      try {
        const diagRes = await openaiProxyPOST(
          new Request('http://localhost:3000/api/openai-proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://agentrouter.org/v1/chat/completions',
              protocol: 'openai-chat',
              apiKey: 'sk-my-real-secret-9999',
              diagnosticMode: true,
              body: { model: 'gpt-6.2-sol', messages: [{ role: 'user', content: 'hi' }] },
            }),
          }),
        );
        const diagJson = await diagRes.json();
        expect(diagRes.status).toBe(200);
        expect(diagJson.ok).toBe(false);
        expect(diagJson.wafChallenge?.isWafChallenge).toBe(true);
        expect(diagJson.wafChallenge?.vendor).toContain('Aliyun WAF');

        const chatRes = await openaiProxyPOST(
          new Request('http://localhost:3000/api/openai-proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://agentrouter.org/v1/chat/completions',
              protocol: 'openai-chat',
              apiKey: 'sk-my-real-secret-9999',
              body: { model: 'gpt-6.2-sol', messages: [{ role: 'user', content: 'hi' }] },
            }),
          }),
        );
        const chatJson = await chatRes.json();
        expect(chatRes.status).toBe(502);
        expect(chatJson.error?.code).toBe('WAF_CHALLENGE_BLOCKED');
      } finally {
        global.fetch = origFetch;
      }

      // Redacted Markdown & JSON diagnostic report export
      const reportInput = {
        providerId: 'custom',
        providerName: 'Custom Endpoint',
        modelId: 'gpt-6.2-sol',
        protocol: 'openai-chat',
        endpointUrl: 'https://agentrouter.org/v1/chat/completions',
        hasApiKey: true,
        apiKeyForRedaction: 'sk-my-real-secret-9999',
        chatTestResult: {
          ok: false,
          status: 200,
          latencyMs: 420,
          resolvedUrl: 'https://agentrouter.org/v1/chat/completions',
          protocol: 'openai-chat',
          authHeaderUsed: 'Authorization: Bearer',
          wafVendor: 'Aliyun WAF / Alibaba Cloud Captcha',
          extractedReply: '',
          rawPreview: 'Failed with key sk-my-real-secret-9999 on aliyun_waf_aa',
          hint: 'Blocked by Aliyun WAF',
        },
      };
      const md = buildDiagnosticMarkdownReport(reportInput);
      const jsonStr = buildDiagnosticJsonReport(reportInput);
      expect(md).toContain('# Dev0 AI Provider Diagnostic Log');
      expect(md).toContain('Aliyun WAF / Alibaba Cloud Captcha');
      expect(md).not.toContain('sk-my-real-secret-9999');
      expect(jsonStr).toContain('"schema": "dev0-provider-diagnostics/v1"');
      expect(jsonStr).not.toContain('sk-my-real-secret-9999');
    });
  });

  describe('Dynamic Provider Registry (Zero Hardcoding & Open Catalog Import)', () => {
    it('supports full CRUD (create, edit, export, delete) without breaking built-in starter presets', () => {
      const initial = getEffectiveProviders(DEFAULT_SETTINGS);
      expect(initial.length).toBe(AI_PROVIDERS.length);

      // Upsert a brand-new arbitrary custom provider
      const created = upsertProviderProfileInSettings(DEFAULT_SETTINGS, {
        name: 'My Relay Gateway',
        baseUrl: 'https://relay.custom-domain.example/v1',
        alternateBaseUrls: ['https://backup.custom-domain.example/v1'],
        protocol: 'openai-chat',
        authType: 'bearer',
        models: [{ id: 'relay-model-1', name: 'Relay Model 1' }],
      });
      const settingsWithCustom = { ...DEFAULT_SETTINGS, ...created.settingsPatch };
      const afterCreate = getEffectiveProviders(settingsWithCustom);
      expect(afterCreate.length).toBe(AI_PROVIDERS.length + 1);
      const found = afterCreate.find(p => p.id === created.profile.id);
      expect(found?.name).toBe('My Relay Gateway');
      expect(found?.isCustom).toBe(true);
      expect(found?.alternateBaseUrls).toEqual(['https://backup.custom-domain.example/v1']);

      // Export JSON must round-trip cleanly without secrets
      const exported = exportProviderProfileJson(created.profile);
      const reimported = importProvidersFromAnySource(exported);
      expect(reimported.ok).toBe(true);
      expect(reimported.profiles.length).toBe(1);
      expect(reimported.profiles[0].baseUrl).toBe('https://relay.custom-domain.example/v1');

      // Delete custom profile and verify active provider safely falls back to rork
      const selectedCustom = { ...settingsWithCustom, selectedProvider: created.profile.id };
      const delPatch = deleteProviderProfileFromSettings(selectedCustom, created.profile.id);
      expect(delPatch.selectedProvider).toBe('rork');
      const afterDelete = getEffectiveProviders({ ...selectedCustom, ...delPatch });
      expect(afterDelete.find(p => p.id === created.profile.id)).toBeUndefined();
    });

    it('imports arbitrary providers from models.dev catalogs, LiteLLM model_list, and cURL snippets', () => {
      // 1. models.dev / open catalog map
      const modelsDevImport = importProvidersFromAnySource(
        JSON.stringify({
          acmeai: {
            id: 'acmeai',
            name: 'Acme AI Cloud',
            api: 'https://api.acme-ai.example/v1',
            doc: 'https://docs.acme-ai.example',
            models: {
              'acme-pro-1': { id: 'acme-pro-1', name: 'Acme Pro 1' },
              'acme-fast-1': { id: 'acme-fast-1', name: 'Acme Fast 1' },
            },
          },
        }),
      );
      expect(modelsDevImport.ok).toBe(true);
      expect(modelsDevImport.sourceKind).toContain('models-dev');
      expect(modelsDevImport.profiles).toHaveLength(1);
      expect(modelsDevImport.profiles[0].name).toBe('Acme AI Cloud');
      expect(modelsDevImport.profiles[0].models.map(m => m.id)).toContain('acme-pro-1');

      // 2. LiteLLM model_list JSON
      const litellmImport = importProvidersFromAnySource(
        JSON.stringify({
          model_list: [
            {
              model_name: 'proxy-claude',
              litellm_params: {
                model: 'anthropic/claude-sonnet-4',
                api_base: 'https://litellm.example.org/v1',
              },
            },
            {
              model_name: 'proxy-gpt',
              litellm_params: {
                model: 'openai/gpt-4.1',
                api_base: 'https://litellm.example.org/v1',
              },
            },
          ],
        }),
      );
      expect(litellmImport.ok).toBe(true);
      expect(litellmImport.sourceKind).toBe('litellm-config');
      expect(litellmImport.profiles).toHaveLength(1);
      expect(litellmImport.profiles[0].models.length).toBe(2);

      // 3. Raw cURL snippet
      const curlImport = importProvidersFromAnySource(
        `curl https://gateway.example.net/v1/chat/completions -H "Authorization: Bearer $API_KEY" -d '{"model":"my-edge-llm","messages":[{"role":"user","content":"Hi"}]}'`,
      );
      expect(curlImport.ok).toBe(true);
      expect(curlImport.profiles).toHaveLength(1);
      expect(curlImport.profiles[0].baseUrl).toContain('gateway.example.net');
      expect(curlImport.profiles[0].models[0].id).toBe('my-edge-llm');
    });
  });

  describe('Interactive WAF / Captcha Clearance Security & Redirect Cookie Stripping', () => {
    beforeEach(() => {
      clearWafClearance();
    });

    it('enforces strict single-host isolation, clearability, CRLF rejection, and log redaction', () => {
      // Reject header injection / malformed cookies
      expect(sanitizeWafCookieHeader('acw_sc__v2=ok\r\nX-Evil: 1')).toBe(null);
      expect(sanitizeWafCookieHeader('no-equals-sign')).toBe(null);
      expect(sanitizeWafCookieHeader('Cookie: acw_sc__v2=abc123; cf_clearance=xyz789')).toBe(
        'acw_sc__v2=abc123; cf_clearance=xyz789',
      );

      // Store host-scoped clearance
      const stored = setWafClearanceForUrl(
        'https://gateway-a.example.org/v1/chat/completions',
        'acw_sc__v2=token-host-a',
        'Aliyun WAF',
        60_000,
      );
      expect(stored.ok).toBe(true);
      expect(getWafClearanceForUrl('https://gateway-a.example.org/v1/models')).toBe(
        'acw_sc__v2=token-host-a',
      );
      // Must NEVER match another host or parent domain
      expect(getWafClearanceForUrl('https://gateway-b.example.org/v1/models')).toBeUndefined();
      expect(getWafClearanceForUrl('https://example.org/v1/models')).toBeUndefined();

      // Explicit clear removes clearance cleanly
      clearWafClearance('https://gateway-a.example.org/v1/models');
      expect(getWafClearanceForUrl('https://gateway-a.example.org/v1/models')).toBeUndefined();

      // WafChallengeError type guard works
      const descriptor = buildWafChallengeDescriptor({
        targetUrl: 'https://gateway-a.example.org/v1/chat/completions',
        vendor: 'Aliyun WAF',
        isWafChallenge: true,
        isHtml: true,
      });
      const err = new WafChallengeError(descriptor);
      expect(isWafChallengeError(err)).toBe(true);
      expect(isWafChallengeError(new Error('normal error'))).toBe(false);

      // Diagnostic secret redaction must scrub Cookie headers and WAF clearance values
      const scrubbed = redactSecretsForDiagnostics(
        'Header Cookie: acw_sc__v2=secret999; cf_clearance=cfsecret888; aws-waf-token=awstoken777',
      );
      expect(scrubbed).not.toContain('secret999');
      expect(scrubbed).not.toContain('cfsecret888');
      expect(scrubbed).not.toContain('awstoken777');
    });

    it('strips Cookie header unconditionally across redirect hops in safeServerFetch', async () => {
      const origFetch = global.fetch;
      const seenHeaders: Record<string, string>[] = [];
      let callCount = 0;

      global.fetch = (async (_input: any, init?: any) => {
        callCount++;
        const hdrs: Record<string, string> = {};
        if (init?.headers) {
          for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
            hdrs[k.toLowerCase()] = String(v);
          }
        }
        seenHeaders.push(hdrs);
        if (callCount === 1) {
          return new Response('', {
            status: 302,
            headers: { Location: 'https://api.example.com/v2/models' },
          });
        }
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      try {
        const res = await safeServerFetch('https://api.example.com/v1/models', {
          method: 'GET',
          headers: {
            Cookie: 'acw_sc__v2=ephemeral-token',
            Accept: 'application/json',
          },
        });
        expect(res.status).toBe(200);
        expect(seenHeaders).toHaveLength(2);
        expect(seenHeaders[0].cookie).toBe('acw_sc__v2=ephemeral-token');
        // Redirect hop MUST NOT carry the Cookie header
        expect(seenHeaders[1].cookie).toBeUndefined();
      } finally {
        global.fetch = origFetch;
      }
    });

    it('forwards validated wafClearanceCookie in /api/models & /api/openai-proxy and emits structured wafChallenge on HTML block', async () => {
      const origFetch = global.fetch;
      const capturedHeaders: Record<string, string>[] = [];

      global.fetch = (async (_input: any, init?: any) => {
        const h = (init?.headers || {}) as Record<string, string>;
        capturedHeaders.push({ ...h });
        if (h.Cookie === 'acw_sc__v2=solved-token') {
          return new Response(
            JSON.stringify({ data: [{ id: 'verified-model-1', name: 'Verified Model 1' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          '<!doctype html><meta name="aliyun_waf_aa" content="abc"><div id="aliyunCaptcha-sliding-slider"></div>',
          { status: 200, headers: { 'Content-Type': 'text/html' } },
        );
      }) as typeof fetch;

      try {
        // Without clearance cookie -> structured wafChallenge returned
        const blockedRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://captcha-gateway.example.org/v1',
              apiKey: 'sk-test-1234',
              protocol: 'openai-chat',
              autoProbe: false,
            }),
          }),
        );
        const blockedJson = await blockedRes.json();
        expect(blockedJson.wafChallenge?.isWafChallenge).toBe(true);
        expect(blockedJson.wafChallenge?.hostname).toBe('captcha-gateway.example.org');

        // With valid host-scoped clearance cookie -> succeeds cleanly
        const okRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://captcha-gateway.example.org/v1',
              apiKey: 'sk-test-1234',
              protocol: 'openai-chat',
              autoProbe: false,
              wafClearanceCookie: 'acw_sc__v2=solved-token',
            }),
          }),
        );
        const okJson = await okRes.json();
        expect(okRes.status).toBe(200);
        expect(okJson.data).toHaveLength(1);
        expect(okJson.data[0].id).toBe('verified-model-1');
      } finally {
        global.fetch = origFetch;
      }
    });
  });

  describe('AAA Mobile & Desktop UI Regression Invariants', () => {
    it('enforces 100% English copy in SponsorBanner & Settings and scrollable non-overlapping empty state in Projects', () => {
      const sponsorSrc = fs.readFileSync(path.join(ROOT, 'components/SponsorBanner.tsx'), 'utf8');
      expect(sponsorSrc).not.toContain('Schau doch mal');
      expect(sponsorSrc).not.toContain('kontaktiere');
      expect(sponsorSrc).toContain('maxHeight');

      const homeSrc = fs.readFileSync(path.join(ROOT, 'app/(tabs)/(home)/index.tsx'), 'utf8');
      expect(homeSrc).toContain('emptyStateScrollContent');

      const settingsSrc = fs.readFileSync(path.join(ROOT, 'app/(tabs)/settings/index.tsx'), 'utf8');
      expect(settingsSrc).not.toContain('Kostenlos');
      expect(settingsSrc).toContain('DynamicProviderModal');
      expect(settingsSrc).toContain('WafChallengeModal');
      expect(settingsSrc).toContain('getEffectiveProviders');

      const chatSrc = fs.readFileSync(path.join(ROOT, 'app/(tabs)/chat/index.tsx'), 'utf8');
      expect(chatSrc).toContain('WafChallengeModal');

      // Diagnostics panel must ONLY export .txt / .json (never .md buttons)
      const diagSrc = fs.readFileSync(
        path.join(ROOT, 'components/AdvancedProviderDiagnostics.tsx'),
        'utf8',
      );
      expect(diagSrc).toContain('Download Log (.txt)');
      expect(diagSrc).toContain('Download Error (.json)');
      expect(diagSrc).not.toContain('Download Log (.md)');
      expect(diagSrc).not.toContain('Copy Report (.md)');
    });
  });

  describe('BUG-05 Fixes: Relative URLs, opencode/Codex Import, Responses SSE, Strict WAF, Reasoning & .txt Export', () => {
    it('resolves relative modelsUrl cleanly against baseUrl and preserves full pasted URLs verbatim', () => {
      expect(
        resolveRelativeProviderUrl('https://gateway.example.com/v1', '/v1/models'),
      ).toBe('https://gateway.example.com/v1/models');
      expect(
        resolveRelativeProviderUrl('https://gateway.example.com/api/v1/responses', '/v1/models'),
      ).toBe('https://gateway.example.com/v1/models');
      expect(
        resolveRelativeProviderUrl('https://gateway.example.com/v1', 'models'),
      ).toBe('https://gateway.example.com/v1/models');
      expect(
        resolveRelativeProviderUrl(
          'https://gateway.example.com/v1',
          'https://catalog.other.example/custom/v2/models?format=openai',
        ),
      ).toBe('https://catalog.other.example/custom/v2/models?format=openai');
      expect(resolveRelativeProviderUrl('https://gateway.example.com/v1', '')).toBe('');
    });

    it('imports opencode.json and Codex CLI TOML natively as permanent openai-responses profiles with storeResponses=false', () => {
      const openCodeJson = JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        provider: {
          my_codex_relay: {
            npm: '@ai-sdk/openai',
            name: 'My Codex Relay',
            options: {
              baseURL: 'https://codex-relay.example.org/v1',
              apiKey: 'sk-relay-demo-1234',
              store: false,
            },
            models: {
              'gpt-5.3-codex': {
                name: 'GPT-5.3 Codex',
                variants: {
                  low: { reasoningEffort: 'low' },
                  high: { reasoningEffort: 'high' },
                },
              },
            },
          },
        },
      });
      const ocRes = importProvidersFromAnySource(openCodeJson);
      expect(ocRes.ok).toBe(true);
      expect(ocRes.sourceKind).toBe('opencode-config');
      expect(ocRes.profiles).toHaveLength(1);
      expect(ocRes.profiles[0].protocol).toBe('openai-responses');
      expect(ocRes.profiles[0].baseUrl).toBe('https://codex-relay.example.org/v1');
      expect(ocRes.profiles[0].storeResponses).toBe(false);
      expect(ocRes.profiles[0].models[0].id).toBe('gpt-5.3-codex');
      expect(ocRes.profiles[0].reasoningVariants).toContain('low');
      expect(ocRes.profiles[0].reasoningVariants).toContain('high');

      const codexToml = `
model_provider = "team_codex"
model = "gpt-5.2-codex"
model_reasoning_effort = "high"

[model_providers.team_codex]
name = "Team Codex Gateway"
base_url = "https://team-codex.example.net/v1"
wire_api = "responses"
requires_openai_auth = true
`;
      const tomlRes = importProvidersFromAnySource(codexToml);
      expect(tomlRes.ok).toBe(true);
      expect(tomlRes.sourceKind).toBe('codex-toml');
      expect(tomlRes.profiles).toHaveLength(1);
      expect(tomlRes.profiles[0].name).toBe('Team Codex Gateway');
      expect(tomlRes.profiles[0].protocol).toBe('openai-responses');
      expect(tomlRes.profiles[0].baseUrl).toBe('https://team-codex.example.net/v1');
      expect(tomlRes.profiles[0].storeResponses).toBe(false);
      expect(tomlRes.profiles[0].models[0].id).toBe('gpt-5.2-codex');
    });

    it('parses OpenAI Responses SSE streams (text, reasoning summary, function calls) and Chat Completions SSE', () => {
      const responsesSse = [
        'event: response.reasoning_summary_text.delta',
        'data: {"type":"response.reasoning_summary_text.delta","delta":"Checking math..."}',
        '',
        'event: response.output_text.delta',
        'data: {"type":"response.output_text.delta","delta":"Hello "}',
        '',
        'event: response.output_text.delta',
        'data: {"type":"response.output_text.delta","delta":"world!"}',
        '',
        'event: response.completed',
        'data: {"type":"response.completed","response":{"id":"resp_1","output":[{"type":"function_call","call_id":"call_1","name":"read_file","arguments":"{\\"path\\":\\"README.md\\"}"}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}}',
        '',
      ].join('\n');

      const parsed = parseSseStreamResponse(responsesSse);
      expect(parsed.isSse).toBe(true);
      expect(parsed.content).toBe('Hello world!');
      expect(parsed.reasoning).toBe('Checking math...');
      expect(parsed.toolCalls).toHaveLength(1);
      expect(parsed.toolCalls[0].name).toBe('read_file');
      expect(parsed.usage?.total_tokens).toBe(15);
      expect(extractTextFromCustomResponse(responsesSse)).toBe('Hello world!');

      const chatSse = [
        'data: {"choices":[{"delta":{"content":"Hi "}}]}',
        'data: {"choices":[{"delta":{"content":"there"}}]}',
        'data: [DONE]',
      ].join('\n');
      const parsedChat = parseSseStreamResponse(chatSse);
      expect(parsedChat.isSse).toBe(true);
      expect(parsedChat.content).toBe('Hi there');
    });

    it('detects chat_completions_disabled errors (English & Chinese) for automatic Responses failover', () => {
      expect(
        isChatCompletionsDisabledError(
          400,
          '{"error":{"code":"chatcompletionsdisabled","message":"本站已停用 /v1/chat/completions 接口，请改用 /v1/responses"}}',
        ),
      ).toBe(true);
      expect(
        isChatCompletionsDisabledError(
          400,
          'Please use /v1/responses instead of /v1/chat/completions (disabled)',
        ),
      ).toBe(true);
      expect(isChatCompletionsDisabledError(401, 'HTTP 401: Invalid API key')).toBe(false);
    });

    it('emits HTML_NOT_JSON (without wafChallenge) for plain HTML pages in /api/models and /api/openai-proxy', async () => {
      const origFetch = global.fetch;
      const plainHtml = '<!doctype html><html><head><title>Welcome</title></head><body><h1>Dashboard</h1></body></html>';
      global.fetch = (async () =>
        new Response(plainHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })) as typeof fetch;

      try {
        const modelsRes = await modelsPOST(
          new Request('http://localhost:3000/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: '/v1/models',
              baseUrl: 'https://plain-html-site.example.org/v1',
              protocol: 'openai-chat',
              autoProbe: false,
            }),
          }),
        );
        const modelsJson = await modelsRes.json();
        expect(modelsJson.wafChallenge).toBeUndefined();
        expect(modelsJson.diagnostics?.wafChallenge).toBeUndefined();

        const proxyRes = await openaiProxyPOST(
          new Request('http://localhost:3000/api/openai-proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://plain-html-site.example.org/v1/chat/completions',
              protocol: 'openai-chat',
              body: { model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] },
            }),
          }),
        );
        const proxyJson = await proxyRes.json();
        expect(proxyRes.status).toBe(502);
        expect(proxyJson.error?.code).toBe('HTML_NOT_JSON');
        expect(proxyJson.error?.wafChallenge).toBeUndefined();
      } finally {
        global.fetch = origFetch;
      }
    });

    it('respects reasoningMode (off / auto / on), native reasoning detection, and redacted .txt diagnostic reports', () => {
      expect(supportsNativeReasoning('openai', 'gpt-5.3-codex')).toBe(true);
      expect(supportsNativeReasoning('openai', 'o3-mini')).toBe(true);
      expect(supportsNativeReasoning('deepseek', 'deepseek-reasoner')).toBe(true);
      expect(supportsNativeReasoning('anthropic', 'claude-sonnet-4-20250514')).toBe(true);
      expect(supportsNativeReasoning('gemini', 'gemini-2.5-pro')).toBe(true);
      expect(supportsNativeReasoning('groq', 'llama-3.1-8b-instant')).toBe(false);

      const promptOff = buildSystemPrompt({ persona: 'senior', reasoningMode: 'off' });
      const promptOn = buildSystemPrompt({ persona: 'senior', reasoningMode: 'on' });
      const promptAuto = buildSystemPrompt({ persona: 'senior', reasoningMode: 'auto' });
      expect(promptOff).not.toContain('MANDATORY EXTENDED THINKING');
      expect(promptOn).toContain('<think>');
      expect(promptAuto).toContain('<think>');

      const txt = buildDiagnosticTextReport({
        providerId: 'custom',
        providerName: 'Test Gateway',
        modelId: 'gpt-5.3-codex',
        protocol: 'openai-responses',
        endpointUrl: 'https://gateway.example.org/v1/responses',
        hasApiKey: true,
        apiKeyForRedaction: 'sk-top-secret-txt-987654321',
        chatTestResult: {
          ok: false,
          status: 400,
          latencyMs: 120,
          resolvedUrl: 'https://gateway.example.org/v1/responses',
          protocol: 'openai-responses',
          authHeaderUsed: 'Authorization: Bearer',
          extractedReply: '',
          rawPreview: 'Error echoing sk-top-secret-txt-987654321',
          hint: 'Check payload',
        },
      });
      expect(txt).toContain('DEV0 AI PROVIDER DIAGNOSTIC LOG');
      expect(txt).toContain('gpt-5.3-codex');
      expect(txt).not.toContain('sk-top-secret-txt-987654321');
    });
  });
});



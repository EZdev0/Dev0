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
  detectEndpointProtocol,
  resolveProviderChatUrl,
  resolveProviderModelsUrl,
  ResolvedProtocolType,
} from '../../utils/url-safety';
import {
  buildDiagnosticJsonReport,
  buildDiagnosticMarkdownReport,
  detectHtmlOrWafChallenge,
  extractModelsFromAnyResponse,
  extractTextFromCustomResponse,
  getValueByDotPath,
  isAllowedCustomHeaderName,
  parseScriptOrConfigToCustomFormat,
  redactSecretsForDiagnostics,
  renderCustomRequestBody,
  sanitizeExtraHeaders,
} from '../../utils/custom-adapter';
import { POST as modelsPOST } from '../../app/api/models+api';
import { POST as openaiProxyPOST } from '../../app/api/openai-proxy+api';

const ROOT = path.resolve(__dirname, '../..');

describe('Multi-Protocol AI Architecture & All 21 Providers', () => {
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
      'ollama',
      'custom',
    ];

    it('includes all 21 providers with valid protocol, models, and clean URLs', () => {
      expect(AI_PROVIDERS.length).toBe(21);
      const ids = AI_PROVIDERS.map(p => p.id);
      for (const expectedId of expectedProviders) {
        expect(ids).toContain(expectedId);
      }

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

      // Ollama Native
      expect(resolveProviderChatUrl('http://localhost:11434', 'ollama')).toBe('http://localhost:11434/api/chat');
      expect(resolveProviderChatUrl('http://localhost:11434/v1', 'ollama')).toBe('http://localhost:11434/api/chat');
      expect(resolveProviderModelsUrl('http://localhost:11434', 'ollama')).toBe('http://localhost:11434/api/tags');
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
});

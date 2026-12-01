/**
 * Dev0 Endpoint Normalization, CORS-Safe Proxy SSRF Guard, Tool Registry Parity & UI Label Audit Tests
 */
import fs from 'fs';
import path from 'path';
import {
  isLocalEndpointUrl,
  resolveOpenAIChatCompletionsUrl,
  resolveOpenAIModelsUrl,
  validateOutboundUrl,
} from '@/utils/url-safety';
import { POST as openaiProxyPost } from '@/app/api/openai-proxy+api';
import {
  TOOL_REGISTRY,
  PROJECT_FILESYSTEM_TOOL_NAMES,
  CHAT_MODE_ONLY_TOOL_NAMES,
  isProjectFilesystemOrAgentOnlyTool,
  isChatModeOnlyTool,
  formatModelDisplayLabel,
} from '@/types';
import { TOOL_DEFINITIONS } from '@/utils/ai-service';

describe('OpenAI-Compatible Endpoint URL Normalization', () => {
  it('never appends double /v1 or /v1/chat/v1 or /v1/models/v1 for chat completions', () => {
    const cases: [string, string][] = [
      ['https://api.xingchiapi.com', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/models', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/chat', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/completions', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/chat/completions', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/chat/v1/chat/completions', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/models/v1/chat/completions', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.xingchiapi.com/v1/v1/chat/completions', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['ttps://api.xingchiapi.com/v1', 'https://api.xingchiapi.com/v1/chat/completions'],
      ['https://api.groq.com/openai', 'https://api.groq.com/openai/v1/chat/completions'],
      ['https://api.groq.com/openai/v1', 'https://api.groq.com/openai/v1/chat/completions'],
      ['https://integrate.api.nvidia.com', 'https://integrate.api.nvidia.com/v1/chat/completions'],
      ['https://open.bigmodel.cn/api/paas/v4', 'https://open.bigmodel.cn/api/paas/v4/chat/completions'],
      ['https://generativelanguage.googleapis.com/v1beta/openai', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'],
      ['http://localhost:1234/v1', 'http://localhost:1234/v1/chat/completions'],
      ['http://localhost:11434/v1', 'http://localhost:11434/v1/chat/completions'],
      ['http://localhost:8000/v1', 'http://localhost:8000/v1/chat/completions'],
      ['localhost:11434', 'http://localhost:11434/v1/chat/completions'],
    ];

    for (const [input, expected] of cases) {
      expect(resolveOpenAIChatCompletionsUrl(input)).toBe(expected);
    }
  });

  it('resolves /models URLs cleanly without ever producing /v1/v1/models', () => {
    const cases: [string, string][] = [
      ['https://api.xingchiapi.com', 'https://api.xingchiapi.com/v1/models'],
      ['https://api.xingchiapi.com/v1', 'https://api.xingchiapi.com/v1/models'],
      ['https://api.xingchiapi.com/v1/', 'https://api.xingchiapi.com/v1/models'],
      ['https://api.xingchiapi.com/v1/models', 'https://api.xingchiapi.com/v1/models'],
      ['https://api.xingchiapi.com/v1/chat', 'https://api.xingchiapi.com/v1/models'],
      ['https://api.xingchiapi.com/v1/chat/completions', 'https://api.xingchiapi.com/v1/models'],
      ['https://api.xingchiapi.com/v1/v1/models', 'https://api.xingchiapi.com/v1/models'],
      ['http://localhost:1234/v1', 'http://localhost:1234/v1/models'],
      ['http://localhost:11434/v1', 'http://localhost:11434/v1/models'],
      ['http://localhost:8000/v1', 'http://localhost:8000/v1/models'],
      ['localhost:1234', 'http://localhost:1234/v1/models'],
      ['https://open.bigmodel.cn/api/paas/v4', 'https://open.bigmodel.cn/api/paas/v4/models'],
    ];

    for (const [input, expected] of cases) {
      expect(resolveOpenAIModelsUrl(input)).toBe(expected);
    }
  });

  it('distinguishes local LLM endpoints from public remote APIs and allows local vLLM port 8000 for /api/models', () => {
    expect(isLocalEndpointUrl('http://localhost:1234/v1')).toBe(true);
    expect(isLocalEndpointUrl('http://127.0.0.1:11434/v1')).toBe(true);
    expect(isLocalEndpointUrl('localhost:8000')).toBe(true);
    expect(isLocalEndpointUrl('http://192.168.1.42:11434/v1')).toBe(true);

    expect(isLocalEndpointUrl('https://api.xingchiapi.com/v1')).toBe(false);
    expect(isLocalEndpointUrl('https://integrate.api.nvidia.com/v1')).toBe(false);
    expect(isLocalEndpointUrl('https://agentrouter.org/v1')).toBe(false);

    expect(validateOutboundUrl('http://localhost:8000/v1/models', { allowLocalLlmPorts: true }).safe).toBe(true);
    expect(validateOutboundUrl('http://localhost:8000/v1/models', { allowLocalLlmPorts: false }).safe).toBe(false);
  });
});

describe('/api/openai-proxy SSRF & Input Validation Hardening', () => {
  it('blocks loopback, localhost, private LAN, cloud metadata, and non-HTTP schemes with HTTP 400', async () => {
    const blockedEndpoints = [
      'http://localhost:1234/v1',
      'http://127.0.0.1:8080/v1',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://10.0.0.1/v1',
      'http://192.168.1.1/v1',
      'file:///etc/passwd',
    ];

    for (const endpoint of blockedEndpoints) {
      const req = new Request('http://localhost:3000/api/openai-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint,
          apiKey: 'sk-test',
          body: { model: 'test', messages: [{ role: 'user', content: 'hi' }] },
        }),
      });
      const res = await openaiProxyPost(req);
      expect(res.status).toBe(400);
    }
  });

  it('rejects malformed JSON and missing upstream body with HTTP 400', async () => {
    const badJsonReq = new Request('http://localhost:3000/api/openai-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect((await openaiProxyPost(badJsonReq)).status).toBe(400);

    const missingBodyReq = new Request('http://localhost:3000/api/openai-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: 'https://api.openai.com/v1' }),
    });
    expect((await openaiProxyPost(missingBodyReq)).status).toBe(400);
  });
});

describe('Tool Registry Parity, Mode Isolation & UI Labels', () => {
  it('registers every tool in TOOL_DEFINITIONS inside TOOL_REGISTRY with System & Git tools present', () => {
    const registryNames = new Set(TOOL_REGISTRY.map(t => t.name));
    const missingFromRegistry = TOOL_DEFINITIONS.map(t => t.name).filter(name => !registryNames.has(name));
    expect(missingFromRegistry).toEqual([]);

    const requiredSystemGitTools = [
      'git_status',
      'git_create_restore_point',
      'git_list_restore_points',
      'git_restore_point',
      'propose_agent_mode',
      'get_active_tools',
      'think',
    ];
    for (const toolName of requiredSystemGitTools) {
      expect(registryNames.has(toolName)).toBe(true);
    }
  });

  it('keeps Project/Agent tools strictly disjoint from Chat-Mode-Only tools', () => {
    for (const name of PROJECT_FILESYSTEM_TOOL_NAMES) {
      expect(isProjectFilesystemOrAgentOnlyTool(name)).toBe(true);
      expect(isChatModeOnlyTool(name)).toBe(false);
    }
    for (const name of CHAT_MODE_ONLY_TOOL_NAMES) {
      expect(isChatModeOnlyTool(name)).toBe(true);
      expect(isProjectFilesystemOrAgentOnlyTool(name)).toBe(false);
    }
  });

  it('prevents duplicate model IDs in formatModelDisplayLabel', () => {
    expect(
      formatModelDisplayLabel('Llama 3.3 70B Versatile (llama-3.3-70b-versatile)', 'llama-3.3-70b-versatile'),
    ).toBe('Llama 3.3 70B Versatile (llama-3.3-70b-versatile)');

    expect(formatModelDisplayLabel('GPT-4o Mini', 'gpt-4o-mini')).toBe('GPT-4o Mini (gpt-4o-mini)');
    expect(formatModelDisplayLabel('gpt-6-astra', 'gpt-6-astra')).toBe('gpt-6-astra');
  });

  it('enforces static provider & key hygiene invariants across runtime modules', () => {
    const rootDir = path.resolve(__dirname, '..', '..');
    const aiServiceSrc = fs.readFileSync(path.join(rootDir, 'utils', 'ai-service.ts'), 'utf8');
    const chatProviderSrc = fs.readFileSync(path.join(rootDir, 'providers', 'ChatProvider.tsx'), 'utf8');
    const agentProviderSrc = fs.readFileSync(path.join(rootDir, 'providers', 'AgentProvider.tsx'), 'utf8');

    // NVIDIA NIM must route via /api/openai-proxy instead of the missing /api/nvidia route
    expect(aiServiceSrc).not.toContain("'/api/nvidia'");
    // Unconditional `|| 'rork_builtin'` fallback must not exist in ChatProvider or AgentProvider
    expect(chatProviderSrc).not.toMatch(/\|\|\s*'rork_builtin'/);
    expect(agentProviderSrc).not.toMatch(/\|\|\s*'rork_builtin'/);
  });
});

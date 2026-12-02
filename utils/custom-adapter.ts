/**
 * Declarative Custom Provider Format & Safe Script Importer
 *
 * Allows users to connect ANY AI provider or custom HTTP API without hardcoding
 * and without unsafe `eval()` / `new Function()` code execution:
 * - Parses cURL commands, JS `fetch(...)` / SDK snippets, Python `requests` / SDK snippets,
 *   or JSON format configs into a validated `CustomProviderFormat`.
 * - Interpolates request templates (`{{model}}`, `{{messages}}`, `{{prompt}}`, `{{system}}`,
 *   `{{temperature}}`, `{{max_tokens}}`) safely into valid JSON objects.
 * - Extracts assistant text and model catalogs via safe dot-paths with universal fallbacks.
 * - Redacts secrets from diagnostic logs and validates custom header names strictly.
 */

import { CustomAuthType, CustomProviderFormat } from '@/types';
import { detectEndpointProtocol, ResolvedProtocolType, resolveProviderModelsUrl } from '@/utils/url-safety';

const FORBIDDEN_HEADER_NAMES = new Set([
  'host',
  'cookie',
  'set-cookie',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'origin',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'cf-connecting-ip',
  'true-client-ip',
]);

const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isAllowedCustomHeaderName(name: string): boolean {
  const trimmed = String(name || '').trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (!/^[A-Za-z0-9-]+$/.test(trimmed)) return false;
  return !FORBIDDEN_HEADER_NAMES.has(trimmed.toLowerCase());
}

export function sanitizeExtraHeaders(
  headers?: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return out;
  let count = 0;
  for (const [k, v] of Object.entries(headers)) {
    if (count >= 12) break;
    const key = String(k || '').trim();
    const val = String(v ?? '').trim();
    if (!key || !val || val.length > 256) continue;
    const lower = key.toLowerCase();
    // Never pass auth or forbidden headers through extraHeaders
    if (
      lower === 'authorization' ||
      lower === 'x-api-key' ||
      lower === 'x-goog-api-key' ||
      lower === 'content-type' ||
      !isAllowedCustomHeaderName(key)
    ) {
      continue;
    }
    out[key] = val;
    count++;
  }
  return out;
}

export interface WafHtmlDetectionResult {
  isHtml: boolean;
  isWafChallenge: boolean;
  vendor?: string;
  message?: string;
}

/**
 * Detects HTML pages and WAF/Bot Captcha challenges (Aliyun WAF, Cloudflare, AWS WAF, etc.)
 * that many relays return with HTTP 200 OK instead of JSON.
 */
export function detectHtmlOrWafChallenge(
  rawText: string,
  contentType?: string | null,
): WafHtmlDetectionResult {
  const sample = String(rawText || '').slice(0, 4000);
  const trimmed = sample.trim();
  const lower = trimmed.toLowerCase();
  const ctLower = String(contentType || '').toLowerCase();

  const looksLikeHtml =
    ctLower.includes('text/html') ||
    lower.startsWith('<!doctype html') ||
    lower.startsWith('<html') ||
    lower.startsWith('<meta ') ||
    lower.startsWith('<head') ||
    (lower.includes('<html') && lower.includes('<script'));

  if (!looksLikeHtml) {
    return { isHtml: false, isWafChallenge: false };
  }

  if (lower.includes('aliyun_waf') || lower.includes('aliyuncaptcha') || lower.includes('aliyun-captcha')) {
    return {
      isHtml: true,
      isWafChallenge: true,
      vendor: 'Aliyun WAF / Alibaba Cloud Captcha',
      message:
        'Blocked by Aliyun WAF / Bot Captcha (server returned an HTTP 200 HTML slider captcha instead of JSON). The provider firewall is blocking automated/cloud server IPs. Try "Direct Browser Test" (uses your IP if CORS allows), use a relay without datacenter WAF blocks, or switch providers.',
    };
  }

  if (
    lower.includes('__cf_chl') ||
    lower.includes('cf-browser-verification') ||
    lower.includes('challenge-platform') ||
    (lower.includes('cloudflare') && lower.includes('just a moment'))
  ) {
    return {
      isHtml: true,
      isWafChallenge: true,
      vendor: 'Cloudflare Bot Challenge',
      message:
        'Blocked by Cloudflare Bot Challenge (HTML challenge page returned instead of JSON). The provider firewall blocked the proxy server IP.',
    };
  }

  if (lower.includes('awswaf') || lower.includes('aws-waf') || lower.includes('captcha.awswaf')) {
    return {
      isHtml: true,
      isWafChallenge: true,
      vendor: 'AWS WAF Captcha',
      message: 'Blocked by AWS WAF Captcha (HTML challenge page returned instead of JSON).',
    };
  }

  if (lower.includes('captcha') || lower.includes('ddos-guard') || lower.includes('bot verification')) {
    return {
      isHtml: true,
      isWafChallenge: true,
      vendor: 'Web Application Firewall (Captcha)',
      message:
        'Blocked by an upstream Bot/WAF Captcha (HTML challenge returned instead of JSON API response).',
    };
  }

  return {
    isHtml: true,
    isWafChallenge: false,
    vendor: 'HTML Web Page',
    message:
      'Endpoint returned an HTML webpage instead of a JSON API response. Verify the exact API path (e.g. /v1/chat/completions or /v1/models) or check if the host requires a different API subdomain.',
  };
}

export function redactSecretsForDiagnostics(text: string, apiKey?: string): string {
  let safe = String(text || '');
  if (apiKey && apiKey.trim().length >= 6) {
    safe = safe.split(apiKey.trim()).join('•••REDACTED•••');
  }
  safe = safe
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi, '$1•••REDACTED•••')
    .replace(/(Cookie\s*:\s*)[^\r\n]+/gi, '$1•••REDACTED•••')
    .replace(
      /\b((?:acw_sc__v2|cf_clearance|aws-waf-token|__cf_bm|aliyun_waf_[a-z0-9_]+)\s*=\s*)[^;\s"'<>]+/gi,
      '$1•••REDACTED•••',
    )
    .replace(/\b(sk-[A-Za-z0-9_-]{10,}|gsk_[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{15,}|nvapi-[A-Za-z0-9_-]{10,}|hf_[A-Za-z0-9_-]{10,})\b/g, '•••REDACTED•••');
  return safe;
}

export function getValueByDotPath(obj: any, rawPath?: string): any {
  if (!obj || !rawPath || typeof rawPath !== 'string') return undefined;
  const normalized = rawPath
    .trim()
    .replace(/\[(\d+)\]/g, '.$1')
    .replace(/^\.+|\.+$/g, '');
  if (!normalized) return obj;
  const segments = normalized.split('.').filter(Boolean);
  let current: any = obj;
  for (const seg of segments) {
    if (FORBIDDEN_PATH_KEYS.has(seg)) return undefined;
    if (current == null || typeof current !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, seg)) return undefined;
    current = current[seg];
  }
  return current;
}

export interface NormalizedDiscoveredModel {
  id: string;
  name: string;
  owned_by?: string;
}

export function extractModelsFromAnyResponse(
  json: any,
  preferredPath?: string,
  idField?: string,
  nameField?: string,
): NormalizedDiscoveredModel[] {
  const seen = new Set<string>();
  const out: NormalizedDiscoveredModel[] = [];

  const pushModel = (rawId: any, rawName?: any, ownedBy?: any) => {
    const cleanId = String(rawId || '')
      .trim()
      .replace(/^models\//i, '');
    if (!cleanId || seen.has(cleanId)) return;
    seen.add(cleanId);
    const cleanName = String(rawName || cleanId).trim() || cleanId;
    out.push({
      id: cleanId,
      name: cleanName,
      ...(ownedBy ? { owned_by: String(ownedBy) } : {}),
    });
  };

  let rawList: any = undefined;
  if (preferredPath && preferredPath.trim()) {
    const customCandidate = getValueByDotPath(json, preferredPath.trim());
    if (Array.isArray(customCandidate)) {
      rawList = customCandidate;
    }
  }

  if (!Array.isArray(rawList)) {
    const candidateArrays = [
      json,
      json?.data,
      json?.models,
      json?.items,
      json?.list,
      json?.result,
      json?.results,
      json?.result?.models,
      json?.result?.data,
      json?.data?.models,
      json?.data?.items,
    ];
    for (const candidate of candidateArrays) {
      if (Array.isArray(candidate) && candidate.length > 0) {
        rawList = candidate;
        break;
      }
    }
    if (!Array.isArray(rawList)) {
      for (const candidate of candidateArrays) {
        if (Array.isArray(candidate)) {
          rawList = candidate;
          break;
        }
      }
    }
  }

  if (!Array.isArray(rawList)) return out;

  for (const item of rawList) {
    if (typeof item === 'string') {
      pushModel(item, item);
      continue;
    }
    if (!item || typeof item !== 'object') continue;

    // Skip Gemini embedding-only models when supportedGenerationMethods is present
    if (
      Array.isArray(item.supportedGenerationMethods) &&
      !item.supportedGenerationMethods.includes('generateContent')
    ) {
      continue;
    }
    // Skip embed-only/rerank-only models when endpoints array is explicitly populated
    if (
      Array.isArray(item.endpoints) &&
      item.endpoints.length > 0 &&
      !item.endpoints.some((ep: any) => /chat|messages|responses|completions|generate/i.test(String(ep || '')))
    ) {
      continue;
    }

    const idVal =
      (idField ? getValueByDotPath(item, idField) : undefined) ??
      item.id ??
      item.model ??
      item.model_id ??
      item.name ??
      item.baseModelId;
    const nameVal =
      (nameField ? getValueByDotPath(item, nameField) : undefined) ??
      item.display_name ??
      item.displayName ??
      item.title ??
      item.name ??
      idVal;
    pushModel(idVal, nameVal, item.owned_by || item.provider || item.organization);
  }

  return out;
}

export function extractTextFromCustomResponse(json: any, preferredPath?: string): string {
  if (typeof json === 'string') {
    const htmlCheck = detectHtmlOrWafChallenge(json);
    if (htmlCheck.isHtml || htmlCheck.isWafChallenge) return '';
    return json;
  }
  if (!json || typeof json !== 'object') return '';

  if (preferredPath && preferredPath.trim()) {
    const val = getValueByDotPath(json, preferredPath.trim());
    if (typeof val === 'string' && val.trim()) return val;
    if (Array.isArray(val)) {
      const joined = val
        .map(part => (typeof part === 'string' ? part : part?.text || part?.content || ''))
        .filter(Boolean)
        .join('');
      if (joined.trim()) return joined;
    }
  }

  // OpenAI Chat Completions
  const openAiChoice = json?.choices?.[0]?.message?.content;
  if (typeof openAiChoice === 'string' && openAiChoice.length > 0) return openAiChoice;
  if (Array.isArray(openAiChoice)) {
    const joined = openAiChoice.map((p: any) => p?.text || '').filter(Boolean).join('');
    if (joined) return joined;
  }

  // OpenAI Responses API
  if (typeof json?.output_text === 'string' && json.output_text.length > 0) {
    return json.output_text;
  }
  if (Array.isArray(json?.output)) {
    const texts: string[] = [];
    for (const item of json.output) {
      if (item?.type === 'message' && Array.isArray(item.content)) {
        for (const block of item.content) {
          if (typeof block?.text === 'string') texts.push(block.text);
        }
      }
    }
    if (texts.length > 0) return texts.join('');
  }

  // Anthropic Messages API
  if (Array.isArray(json?.content)) {
    const texts = json.content
      .filter((b: any) => b?.type === 'text' && typeof b?.text === 'string')
      .map((b: any) => b.text);
    if (texts.length > 0) return texts.join('');
  }

  // Gemini generateContent
  const geminiParts = json?.candidates?.[0]?.content?.parts;
  if (Array.isArray(geminiParts)) {
    const texts = geminiParts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).filter(Boolean);
    if (texts.length > 0) return texts.join('');
  }

  // Cohere v2 / Ollama / Generic REST APIs
  const cohereContent = json?.message?.content;
  if (typeof cohereContent === 'string' && cohereContent.length > 0) return cohereContent;
  if (Array.isArray(cohereContent)) {
    const texts = cohereContent.map((b: any) => b?.text || '').filter(Boolean);
    if (texts.length > 0) return texts.join('');
  }

  const genericCandidates = [
    json?.choices?.[0]?.text,
    json?.response,
    json?.reply,
    json?.answer,
    json?.text,
    json?.content,
    json?.output,
    json?.result?.text,
    json?.result?.content,
    json?.data?.content,
    json?.data?.text,
  ];
  for (const c of genericCandidates) {
    if (typeof c === 'string' && c.trim().length > 0) return c;
  }

  return '';
}

export interface CustomRequestRenderVars {
  model: string;
  messages: { role: string; content: string }[];
  prompt: string;
  system: string;
  temperature: number;
  maxTokens: number;
}

/**
 * Safely renders a declarative JSON request template with typed placeholder substitution.
 * Zero `eval()` or code execution.
 */
export function renderCustomRequestBody(
  templateStr: string,
  vars: CustomRequestRenderVars,
): Record<string, any> {
  const fallbackTemplate = JSON.stringify({
    model: '{{model}}',
    messages: '{{messages}}',
    temperature: '{{temperature}}',
    max_tokens: '{{max_tokens}}',
  });
  const source = (templateStr || '').trim() || fallbackTemplate;

  let parsed: any;
  try {
    parsed = JSON.parse(source);
  } catch (err) {
    throw new Error(
      `Invalid Custom Request Body JSON template: ${err instanceof Error ? err.message : 'Syntax error'}`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Custom Request Body template must be a JSON object ({ ... }).');
  }

  const substitute = (node: any): any => {
    if (typeof node === 'string') {
      const trimmed = node.trim();
      if (trimmed === '{{messages}}') return vars.messages;
      if (trimmed === '{{temperature}}') return vars.temperature;
      if (trimmed === '{{max_tokens}}') return vars.maxTokens;
      if (trimmed === '{{model}}') return vars.model;
      if (trimmed === '{{prompt}}') return vars.prompt;
      if (trimmed === '{{system}}') return vars.system;

      return node
        .replace(/\{\{model\}\}/g, vars.model)
        .replace(/\{\{prompt\}\}/g, vars.prompt)
        .replace(/\{\{system\}\}/g, vars.system)
        .replace(/\{\{temperature\}\}/g, String(vars.temperature))
        .replace(/\{\{max_tokens\}\}/g, String(vars.maxTokens));
    }
    if (Array.isArray(node)) {
      return node.map(item => substitute(item));
    }
    if (node && typeof node === 'object') {
      const next: Record<string, any> = {};
      for (const [k, v] of Object.entries(node)) {
        if (FORBIDDEN_PATH_KEYS.has(k)) continue;
        next[k] = substitute(v);
      }
      return next;
    }
    return node;
  };

  return substitute(parsed);
}

export const CUSTOM_FORMAT_PRESETS: Record<string, CustomProviderFormat> = {
  'openai-chat': {
    enabled: true,
    name: 'OpenAI Chat Completions',
    chatUrl: 'https://api.openai.com/v1/chat/completions',
    modelsUrl: 'https://api.openai.com/v1/models',
    method: 'POST',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    authPrefix: 'Bearer ',
    extraHeaders: {},
    requestBodyTemplate: JSON.stringify(
      {
        model: '{{model}}',
        messages: '{{messages}}',
        temperature: '{{temperature}}',
        max_tokens: '{{max_tokens}}',
      },
      null,
      2,
    ),
    responseTextPath: 'choices.0.message.content',
    modelsResponsePath: 'data',
    modelIdField: 'id',
    modelNameField: 'id',
  },
  'openai-responses': {
    enabled: true,
    name: 'OpenAI Responses API',
    chatUrl: 'https://api.openai.com/v1/responses',
    modelsUrl: 'https://api.openai.com/v1/models',
    method: 'POST',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    authPrefix: 'Bearer ',
    extraHeaders: {},
    requestBodyTemplate: JSON.stringify(
      {
        model: '{{model}}',
        instructions: '{{system}}',
        input: '{{prompt}}',
        max_output_tokens: '{{max_tokens}}',
      },
      null,
      2,
    ),
    responseTextPath: 'output_text',
    modelsResponsePath: 'data',
    modelIdField: 'id',
    modelNameField: 'id',
  },
  anthropic: {
    enabled: true,
    name: 'Anthropic Messages API',
    chatUrl: 'https://api.anthropic.com/v1/messages',
    modelsUrl: 'https://api.anthropic.com/v1/models',
    method: 'POST',
    authType: 'x-api-key',
    authHeaderName: 'x-api-key',
    authPrefix: '',
    extraHeaders: {
      'anthropic-version': '2023-06-01',
    },
    requestBodyTemplate: JSON.stringify(
      {
        model: '{{model}}',
        max_tokens: '{{max_tokens}}',
        system: '{{system}}',
        messages: '{{messages}}',
      },
      null,
      2,
    ),
    responseTextPath: 'content.0.text',
    modelsResponsePath: 'data',
    modelIdField: 'id',
    modelNameField: 'display_name',
  },
  gemini: {
    enabled: true,
    name: 'Google Gemini Native',
    chatUrl: 'https://generativelanguage.googleapis.com/v1beta/models/{{model}}:generateContent',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    method: 'POST',
    authType: 'x-goog-api-key',
    authHeaderName: 'x-goog-api-key',
    authPrefix: '',
    extraHeaders: {},
    requestBodyTemplate: JSON.stringify(
      {
        contents: [
          {
            role: 'user',
            parts: [{ text: '{{prompt}}' }],
          },
        ],
        generationConfig: {
          temperature: '{{temperature}}',
          maxOutputTokens: '{{max_tokens}}',
        },
      },
      null,
      2,
    ),
    responseTextPath: 'candidates.0.content.parts.0.text',
    modelsResponsePath: 'models',
    modelIdField: 'name',
    modelNameField: 'displayName',
  },
  cohere: {
    enabled: true,
    name: 'Cohere v2 Chat API',
    chatUrl: 'https://api.cohere.com/v2/chat',
    modelsUrl: 'https://api.cohere.com/v1/models',
    method: 'POST',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    authPrefix: 'Bearer ',
    extraHeaders: {},
    requestBodyTemplate: JSON.stringify(
      {
        model: '{{model}}',
        messages: '{{messages}}',
        temperature: '{{temperature}}',
        max_tokens: '{{max_tokens}}',
      },
      null,
      2,
    ),
    responseTextPath: 'message.content.0.text',
    modelsResponsePath: 'models',
    modelIdField: 'name',
    modelNameField: 'name',
  },
  ollama: {
    enabled: true,
    name: 'Ollama Native Local',
    chatUrl: 'http://localhost:11434/api/chat',
    modelsUrl: 'http://localhost:11434/api/tags',
    method: 'POST',
    authType: 'none',
    extraHeaders: {},
    requestBodyTemplate: JSON.stringify(
      {
        model: '{{model}}',
        messages: '{{messages}}',
        stream: false,
      },
      null,
      2,
    ),
    responseTextPath: 'message.content',
    modelsResponsePath: 'models',
    modelIdField: 'name',
    modelNameField: 'name',
  },
  'generic-prompt': {
    enabled: true,
    name: 'Generic Prompt REST API',
    chatUrl: 'https://api.example.com/v1/generate',
    modelsUrl: 'https://api.example.com/v1/models',
    method: 'POST',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    authPrefix: 'Bearer ',
    extraHeaders: {},
    requestBodyTemplate: JSON.stringify(
      {
        model: '{{model}}',
        prompt: '{{prompt}}',
        system: '{{system}}',
        temperature: '{{temperature}}',
        max_tokens: '{{max_tokens}}',
      },
      null,
      2,
    ),
    responseTextPath: 'text',
    modelsResponsePath: 'data',
    modelIdField: 'id',
    modelNameField: 'name',
  },
};

export interface ParsedScriptImportResult {
  ok: boolean;
  sourceType: 'json-format' | 'curl' | 'js-fetch' | 'python' | 'url';
  format: CustomProviderFormat;
  detectedProtocol: ResolvedProtocolType;
  detectedModel?: string;
  detectedApiKey?: string;
  warnings: string[];
  error?: string;
}

function templatizeJsonBody(parsedBody: Record<string, any>): {
  template: string;
  detectedModel?: string;
} {
  const cloned = JSON.parse(JSON.stringify(parsedBody));
  let detectedModel: string | undefined;

  if (typeof cloned.model === 'string' && cloned.model.trim()) {
    if (!cloned.model.includes('{{')) {
      detectedModel = cloned.model.trim();
    }
    cloned.model = '{{model}}';
  }
  if (Array.isArray(cloned.messages)) {
    cloned.messages = '{{messages}}';
  }
  if (typeof cloned.prompt === 'string') {
    cloned.prompt = '{{prompt}}';
  }
  if (typeof cloned.input === 'string') {
    cloned.input = '{{prompt}}';
  }
  if (typeof cloned.system === 'string') {
    cloned.system = '{{system}}';
  }
  if (typeof cloned.instructions === 'string') {
    cloned.instructions = '{{system}}';
  }
  if (typeof cloned.temperature === 'number') {
    cloned.temperature = '{{temperature}}';
  }
  if (typeof cloned.max_tokens === 'number') {
    cloned.max_tokens = '{{max_tokens}}';
  }
  if (typeof cloned.max_completion_tokens === 'number') {
    cloned.max_completion_tokens = '{{max_tokens}}';
  }
  if (typeof cloned.max_output_tokens === 'number') {
    cloned.max_output_tokens = '{{max_tokens}}';
  }
  if (cloned.stream === true) {
    cloned.stream = false;
  }

  return {
    template: JSON.stringify(cloned, null, 2),
    detectedModel,
  };
}

function isPlaceholderSecret(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    !lower ||
    lower.includes('your_') ||
    lower.includes('your-') ||
    lower.includes('api_key') ||
    lower.includes('apikey') ||
    lower.includes('$') ||
    lower.includes('<') ||
    lower.includes('xxx') ||
    lower === 'sk-...'
  );
}

/**
 * Safely parses a pasted JSON Custom Format, cURL command, JavaScript fetch/SDK snippet,
 * Python requests/SDK snippet, or raw URL into a validated `CustomProviderFormat`.
 */
export function parseScriptOrConfigToCustomFormat(rawInput: string): ParsedScriptImportResult {
  const input = String(rawInput || '').trim();
  const warnings: string[] = [];

  if (!input) {
    return {
      ok: false,
      sourceType: 'json-format',
      format: { ...CUSTOM_FORMAT_PRESETS['openai-chat'] },
      detectedProtocol: 'openai-chat',
      warnings: [],
      error: 'Please paste a JSON format, cURL command, JS/Python snippet, or endpoint URL.',
    };
  }

  // 1. Direct JSON CustomProviderFormat config
  if (input.startsWith('{') && input.endsWith('}')) {
    try {
      const obj = JSON.parse(input);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const chatUrl = String(obj.chatUrl || obj.endpoint || obj.url || obj.baseUrl || '').trim();
        if (chatUrl || obj.requestBodyTemplate || obj.responseTextPath) {
          const detectedProtocol = detectEndpointProtocol(chatUrl || 'https://api.openai.com/v1');
          const preset = CUSTOM_FORMAT_PRESETS[detectedProtocol] || CUSTOM_FORMAT_PRESETS['openai-chat'];
          const rawTemplate =
            typeof obj.requestBodyTemplate === 'string'
              ? obj.requestBodyTemplate
              : obj.requestBodyTemplate && typeof obj.requestBodyTemplate === 'object'
                ? JSON.stringify(obj.requestBodyTemplate, null, 2)
                : obj.body && typeof obj.body === 'object'
                  ? templatizeJsonBody(obj.body).template
                  : preset.requestBodyTemplate;

          const authType: CustomAuthType =
            obj.authType === 'bearer' ||
            obj.authType === 'x-api-key' ||
            obj.authType === 'x-goog-api-key' ||
            obj.authType === 'custom-header' ||
            obj.authType === 'none'
              ? obj.authType
              : preset.authType;

          const modelsUrl =
            String(obj.modelsUrl || '').trim() ||
            (chatUrl ? resolveProviderModelsUrl(chatUrl, detectedProtocol) : preset.modelsUrl);

          return {
            ok: true,
            sourceType: 'json-format',
            detectedProtocol,
            detectedModel: typeof obj.model === 'string' ? obj.model.trim() : undefined,
            format: {
              enabled: true,
              name: String(obj.name || 'Imported JSON Format').trim().slice(0, 64),
              chatUrl: chatUrl || preset.chatUrl,
              modelsUrl,
              method: obj.method === 'GET' ? 'GET' : 'POST',
              authType,
              authHeaderName:
                typeof obj.authHeaderName === 'string' && isAllowedCustomHeaderName(obj.authHeaderName)
                  ? obj.authHeaderName.trim()
                  : preset.authHeaderName,
              authPrefix: typeof obj.authPrefix === 'string' ? obj.authPrefix : preset.authPrefix,
              extraHeaders: sanitizeExtraHeaders(obj.extraHeaders || obj.headers),
              requestBodyTemplate: rawTemplate,
              responseTextPath: String(obj.responseTextPath || preset.responseTextPath).trim(),
              modelsResponsePath: String(obj.modelsResponsePath || preset.modelsResponsePath || 'data').trim(),
              modelIdField: String(obj.modelIdField || preset.modelIdField || 'id').trim(),
              modelNameField: String(obj.modelNameField || preset.modelNameField || 'name').trim(),
            },
            warnings,
          };
        }
      }
    } catch {
      // Fall through to script parsers
    }
  }

  // 2. Detect script type (cURL / JS / Python / plain URL)
  const isCurl = /(^|\n)\s*curl\s+/i.test(input);
  const isPython = /\b(import\s+requests|requests\.post|from\s+openai\s+import|base_url\s*=)/i.test(input);
  const isJs = /\b(fetch\s*\(|axios\.post|new\s+OpenAI\s*\(|baseURL\s*:)/i.test(input);
  const sourceType: ParsedScriptImportResult['sourceType'] = isCurl
    ? 'curl'
    : isPython
      ? 'python'
      : isJs
        ? 'js-fetch'
        : 'url';

  // Extract first HTTP(S) URL
  const urlMatch = input.match(/https?:\/\/[^\s'"`\\),;>]+/i);
  const extractedUrl = urlMatch ? urlMatch[0].replace(/['"`),;]+$/, '') : '';
  if (!extractedUrl) {
    return {
      ok: false,
      sourceType,
      format: { ...CUSTOM_FORMAT_PRESETS['openai-chat'] },
      detectedProtocol: 'openai-chat',
      warnings: [],
      error: 'Could not find an http(s):// URL in the pasted script or config.',
    };
  }

  const detectedProtocol = detectEndpointProtocol(extractedUrl);
  const basePreset = CUSTOM_FORMAT_PRESETS[detectedProtocol] || CUSTOM_FORMAT_PRESETS['openai-chat'];

  let authType: CustomAuthType = basePreset.authType;
  let authHeaderName = basePreset.authHeaderName || 'Authorization';
  let authPrefix = basePreset.authPrefix ?? 'Bearer ';
  let detectedApiKey: string | undefined;
  const rawExtraHeaders: Record<string, string> = { ...(basePreset.extraHeaders || {}) };

  // Extract headers from cURL (-H / --header)
  const curlHeaderRegex = /(?:-H|--header)\s+['"]([^'"]+)['"]/gi;
  let match: RegExpExecArray | null;
  while ((match = curlHeaderRegex.exec(input)) !== null) {
    const line = match[1];
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const hKey = line.slice(0, colonIdx).trim();
    const hVal = line.slice(colonIdx + 1).trim();
    applyExtractedHeader(hKey, hVal);
  }

  // Extract headers from JS/Python object literals ("Header-Name": "value")
  const kvHeaderRegex = /['"]([A-Za-z][A-Za-z0-9-]*)['"]\s*:\s*['"]([^'"]+)['"]/g;
  while ((match = kvHeaderRegex.exec(input)) !== null) {
    const hKey = match[1].trim();
    const hVal = match[2].trim();
    const lower = hKey.toLowerCase();
    if (
      lower === 'authorization' ||
      lower === 'x-api-key' ||
      lower === 'x-goog-api-key' ||
      lower === 'anthropic-version' ||
      lower === 'anthropic-beta' ||
      lower === 'http-referer' ||
      lower === 'x-title' ||
      lower.startsWith('x-')
    ) {
      applyExtractedHeader(hKey, hVal);
    }
  }

  // Extract api_key / apiKey from SDK snippets
  const sdkKeyMatch = input.match(/\b(?:api_key|apiKey)\s*[:=]\s*['"]([^'"]+)['"]/);
  if (sdkKeyMatch && !isPlaceholderSecret(sdkKeyMatch[1])) {
    detectedApiKey = sdkKeyMatch[1].trim();
  }

  function applyExtractedHeader(hKey: string, hVal: string) {
    const lower = hKey.toLowerCase();
    if (lower === 'authorization') {
      const bearerMatch = hVal.match(/^Bearer\s+(.+)$/i);
      if (bearerMatch) {
        authType = 'bearer';
        authHeaderName = 'Authorization';
        authPrefix = 'Bearer ';
        if (!isPlaceholderSecret(bearerMatch[1])) {
          detectedApiKey = bearerMatch[1].trim();
        }
      } else {
        authType = 'custom-header';
        authHeaderName = 'Authorization';
        authPrefix = '';
        if (!isPlaceholderSecret(hVal)) {
          detectedApiKey = hVal.trim();
        }
      }
      return;
    }
    if (lower === 'x-api-key') {
      authType = 'x-api-key';
      authHeaderName = 'x-api-key';
      authPrefix = '';
      if (!isPlaceholderSecret(hVal)) detectedApiKey = hVal.trim();
      return;
    }
    if (lower === 'x-goog-api-key') {
      authType = 'x-goog-api-key';
      authHeaderName = 'x-goog-api-key';
      authPrefix = '';
      if (!isPlaceholderSecret(hVal)) detectedApiKey = hVal.trim();
      return;
    }
    if (lower === 'content-type' || lower === 'accept') return;
    if (isAllowedCustomHeaderName(hKey)) {
      rawExtraHeaders[hKey] = hVal;
    }
  }

  // Extract JSON body from cURL (-d / --data / --data-raw) or JS/Python snippets
  let requestBodyTemplate = basePreset.requestBodyTemplate;
  let detectedModel: string | undefined;

  const dataBlockPatterns = [
    /(?:-d|--data|--data-raw|--data-binary)\s+'([\s\S]+?)'/,
    /(?:-d|--data|--data-raw|--data-binary)\s+"(\{[\s\S]+?\})"/,
    /JSON\.stringify\s*\(\s*(\{[\s\S]+?\})\s*\)/,
    /\bjson\s*=\s*(\{[\s\S]+?\})/,
  ];

  for (const pat of dataBlockPatterns) {
    const m = input.match(pat);
    if (!m || !m[1]) continue;
    const candidateStr = m[1].trim().replace(/\\"/g, '"');
    try {
      const parsedBody = JSON.parse(candidateStr);
      if (parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
        const res = templatizeJsonBody(parsedBody);
        requestBodyTemplate = res.template;
        detectedModel = res.detectedModel;
        break;
      }
    } catch {
      // Try converting single-quoted Python/JS object to JSON
      try {
        const normalizedJson = candidateStr
          .replace(/'/g, '"')
          .replace(/\bTrue\b/g, 'true')
          .replace(/\bFalse\b/g, 'false')
          .replace(/\bNone\b/g, 'null')
          .replace(/,\s*([}\]])/g, '$1');
        const parsedBody = JSON.parse(normalizedJson);
        if (parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
          const res = templatizeJsonBody(parsedBody);
          requestBodyTemplate = res.template;
          detectedModel = res.detectedModel;
          break;
        }
      } catch {
        warnings.push('Could not parse request body from script — applied standard template for this protocol.');
      }
    }
  }

  if (!detectedModel) {
    const modelMatch = input.match(/['"]?model['"]?\s*[:=]\s*['"]([^'"]+)['"]/);
    if (modelMatch && modelMatch[1] && !modelMatch[1].includes('{{')) {
      detectedModel = modelMatch[1].trim();
    }
  }

  const hostLabel = (() => {
    try {
      return new URL(extractedUrl).hostname;
    } catch {
      return 'Custom API';
    }
  })();

  const modelsUrl = resolveProviderModelsUrl(extractedUrl, detectedProtocol);

  return {
    ok: true,
    sourceType,
    detectedProtocol,
    detectedModel,
    detectedApiKey,
    warnings,
    format: {
      enabled: true,
      name: `${hostLabel} (${sourceType.toUpperCase()})`,
      chatUrl: extractedUrl,
      modelsUrl,
      method: 'POST',
      authType,
      authHeaderName,
      authPrefix,
      extraHeaders: sanitizeExtraHeaders(rawExtraHeaders),
      requestBodyTemplate,
      responseTextPath: basePreset.responseTextPath,
      modelsResponsePath: basePreset.modelsResponsePath || 'data',
      modelIdField: basePreset.modelIdField || 'id',
      modelNameField: basePreset.modelNameField || 'name',
    },
  };
}

export interface DiagnosticReportInput {
  generatedAt?: string;
  providerId: string;
  providerName: string;
  modelId: string;
  protocol: string;
  endpointUrl: string;
  hasApiKey: boolean;
  customFormat?: CustomProviderFormat | null;
  discoveryDiagnostics?: {
    attempts: {
      url: string;
      protocol: string;
      authStyle: string;
      status: number;
      ok: boolean;
      latencyMs: number;
      modelCount: number;
      wafVendor?: string;
      errorPreview?: string;
    }[];
    detectedProtocol?: string;
    detectedModelsUrl?: string;
    hint?: string;
    rawPreview?: string;
  } | null;
  chatTestResult?: {
    ok: boolean;
    status: number;
    latencyMs: number;
    resolvedUrl: string;
    protocol: string;
    authHeaderUsed: string;
    transport?: string;
    wafVendor?: string;
    extractedReply: string;
    rawPreview: string;
    hint: string;
  } | null;
  apiKeyForRedaction?: string;
}

export function buildDiagnosticJsonReport(input: DiagnosticReportInput): string {
  const safeKey = input.apiKeyForRedaction || '';
  const payload = {
    schema: 'dev0-provider-diagnostics/v1',
    generatedAt: input.generatedAt || new Date().toISOString(),
    provider: {
      id: input.providerId,
      name: input.providerName,
      model: input.modelId,
      protocol: input.protocol,
      endpointUrl: redactSecretsForDiagnostics(input.endpointUrl, safeKey),
      apiKeyConfigured: input.hasApiKey,
    },
    customFormat: input.customFormat
      ? {
          enabled: input.customFormat.enabled,
          name: input.customFormat.name,
          chatUrl: input.customFormat.chatUrl,
          modelsUrl: input.customFormat.modelsUrl,
          authType: input.customFormat.authType,
          authHeaderName: input.customFormat.authHeaderName,
          responseTextPath: input.customFormat.responseTextPath,
          modelsResponsePath: input.customFormat.modelsResponsePath,
          modelIdField: input.customFormat.modelIdField,
        }
      : null,
    modelDiscovery: input.discoveryDiagnostics
      ? {
          detectedProtocol: input.discoveryDiagnostics.detectedProtocol,
          detectedModelsUrl: input.discoveryDiagnostics.detectedModelsUrl,
          hint: input.discoveryDiagnostics.hint,
          attempts: (input.discoveryDiagnostics.attempts || []).map(a => ({
            ...a,
            errorPreview: a.errorPreview
              ? redactSecretsForDiagnostics(a.errorPreview, safeKey)
              : undefined,
          })),
          rawPreview: input.discoveryDiagnostics.rawPreview
            ? redactSecretsForDiagnostics(input.discoveryDiagnostics.rawPreview, safeKey)
            : undefined,
        }
      : null,
    liveChatTest: input.chatTestResult
      ? {
          ...input.chatTestResult,
          extractedReply: redactSecretsForDiagnostics(input.chatTestResult.extractedReply, safeKey),
          rawPreview: redactSecretsForDiagnostics(input.chatTestResult.rawPreview, safeKey),
        }
      : null,
  };
  return JSON.stringify(payload, null, 2);
}

export function buildDiagnosticMarkdownReport(input: DiagnosticReportInput): string {
  const safeKey = input.apiKeyForRedaction || '';
  const ts = input.generatedAt || new Date().toISOString();
  const lines: string[] = [
    '# Dev0 AI Provider Diagnostic Log',
    '',
    `- **Generated:** ${ts}`,
    `- **Provider:** ${input.providerName} (\`${input.providerId}\`)`,
    `- **Model:** \`${input.modelId || '(none)'}\``,
    `- **Protocol:** \`${input.protocol}\``,
    `- **Endpoint URL:** \`${redactSecretsForDiagnostics(input.endpointUrl || '(none)', safeKey)}\``,
    `- **API Key Configured:** ${input.hasApiKey ? 'Yes (redacted)' : 'No'}`,
    `- **Custom Format Active:** ${input.customFormat?.enabled ? `Yes (\`${input.customFormat.name}\`)` : 'No'}`,
    '',
    '---',
    '',
    '## 1. Live Chat Test Result',
    '',
  ];

  if (input.chatTestResult) {
    const c = input.chatTestResult;
    lines.push(
      `- **Status:** ${c.ok ? 'PASS' : 'FAILED'} (HTTP \`${c.status || 'ERR'}\` in \`${c.latencyMs}ms\`)`,
      `- **Transport:** ${c.transport || 'CORS-safe Server Proxy'}`,
      `- **Resolved URL:** \`POST ${c.resolvedUrl}\``,
      `- **Protocol / Auth Header:** \`${c.protocol}\` / \`${c.authHeaderUsed}\``,
    );
    if (c.wafVendor) {
      lines.push(`- **WAF / HTML Detected:** **${c.wafVendor}**`);
    }
    lines.push(`- **Diagnosis Hint:** ${c.hint}`, '');
    if (c.extractedReply) {
      lines.push('### Extracted Reply', '```text', redactSecretsForDiagnostics(c.extractedReply, safeKey), '```', '');
    }
    if (c.rawPreview) {
      lines.push(
        '### Raw Provider Response (Secrets Redacted)',
        '```text',
        redactSecretsForDiagnostics(c.rawPreview, safeKey),
        '```',
        '',
      );
    }
  } else {
    lines.push('_No live chat test run yet._', '');
  }

  lines.push('---', '', '## 2. Model Discovery Probe Attempts', '');

  if (input.discoveryDiagnostics?.attempts?.length) {
    if (input.discoveryDiagnostics.hint) {
      lines.push(`**Summary Hint:** ${input.discoveryDiagnostics.hint}`, '');
    }
    lines.push('| # | Status | Protocol | Auth | Latency | Models | URL | Error / WAF |');
    lines.push('|---|---|---|---|---|---|---|---|');
    input.discoveryDiagnostics.attempts.forEach((a, i) => {
      const errCell = redactSecretsForDiagnostics(a.errorPreview || (a.wafVendor ? `WAF: ${a.wafVendor}` : '-'), safeKey)
        .replace(/\r?\n/g, ' ')
        .replace(/\|/g, '\\|')
        .slice(0, 140);
      lines.push(
        `| ${i + 1} | ${a.ok ? `OK (${a.status})` : `FAIL (${a.status || 'NET'})`} | \`${a.protocol}\` | \`${a.authStyle}\` | ${a.latencyMs}ms | ${a.modelCount} | \`${a.url}\` | ${errCell} |`,
      );
    });
    lines.push('');
  } else {
    lines.push('_No model discovery attempts recorded yet._', '');
  }

  if (input.customFormat) {
    lines.push(
      '---',
      '',
      '## 3. Custom Format Configuration (Secrets Redacted)',
      '',
      '```json',
      JSON.stringify(
        {
          enabled: input.customFormat.enabled,
          name: input.customFormat.name,
          chatUrl: input.customFormat.chatUrl,
          modelsUrl: input.customFormat.modelsUrl,
          authType: input.customFormat.authType,
          authHeaderName: input.customFormat.authHeaderName,
          responseTextPath: input.customFormat.responseTextPath,
          modelsResponsePath: input.customFormat.modelsResponsePath,
          modelIdField: input.customFormat.modelIdField,
        },
        null,
        2,
      ),
      '```',
      '',
    );
  }

  return lines.join('\n');
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileCode2,
  Globe,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { IDE } from '@/constants/colors';
import {
  AIProtocolType,
  AppSettings,
  buildProviderKeyUpdate,
  CustomAuthType,
  CustomProviderFormat,
  getProviderApiKey,
} from '@/types';
import {
  buildDiagnosticJsonReport,
  buildDiagnosticTextReport,
  CUSTOM_FORMAT_PRESETS,
  detectHtmlOrWafChallenge,
  extractTextFromCustomResponse,
  parseScriptOrConfigToCustomFormat,
  redactSecretsForDiagnostics,
  renderCustomRequestBody,
  sanitizeExtraHeaders,
} from '@/utils/custom-adapter';
import {
  getEffectiveProviders,
  importProvidersFromAnySource,
  upsertProviderProfileInSettings,
} from '@/utils/provider-registry';
import { isChatCompletionsDisabledError } from '@/utils/ai-service';
import {
  buildLocalEndpointGuidance,
  detectEndpointProtocol,
  isLocalEndpointUrl,
  ResolvedProtocolType,
  resolveProviderChatUrl,
} from '@/utils/url-safety';
import {
  buildWafChallengeDescriptor,
  getWafClearanceForUrl,
  WafChallengeDescriptor,
} from '@/utils/waf-session';
import WafChallengeModal from '@/components/WafChallengeModal';

export interface ModelProbeAttemptInfo {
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

export interface ModelDiscoveryDiagnostics {
  attempts: ModelProbeAttemptInfo[];
  detectedProtocol?: string;
  detectedModelsUrl?: string;
  authStyle?: string;
  hint?: string;
  rawPreview?: string;
  wafChallenge?: WafChallengeDescriptor;
}

interface ChatTestDiagnosticResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  resolvedUrl: string;
  protocol: string;
  authHeaderUsed: string;
  transport?: string;
  wafVendor?: string;
  wafChallenge?: WafChallengeDescriptor;
  isPlainHtml?: boolean;
  suggestResponsesSwitch?: boolean;
  extractedReply: string;
  rawPreview: string;
  hint: string;
}

interface AdvancedProviderDiagnosticsProps {
  settings: AppSettings;
  updateSettings: (partial: Partial<AppSettings>) => void;
  lastDiscoveryDiagnostics: ModelDiscoveryDiagnostics | null;
  lastModelsError?: string | null;
  isLoadingModels: boolean;
  onProbeModels: (
    providerId?: string,
    endpoint?: string,
    protocol?: AIProtocolType,
    customFormatOverride?: CustomProviderFormat | null,
  ) => Promise<void>;
  onNotify: (msg: string) => void;
}

const AUTH_TYPE_OPTIONS: { id: CustomAuthType; label: string }[] = [
  { id: 'bearer', label: 'Bearer' },
  { id: 'x-api-key', label: 'x-api-key' },
  { id: 'x-goog-api-key', label: 'x-goog-api-key' },
  { id: 'custom-header', label: 'Custom Header' },
  { id: 'none', label: 'None' },
];

function buildTestPayloadForProtocol(
  protocol: ResolvedProtocolType,
  model: string,
): Record<string, any> {
  switch (protocol) {
    case 'anthropic':
      return {
        model,
        max_tokens: 32,
        messages: [{ role: 'user', content: 'Reply with OK' }],
      };
    case 'gemini':
      return {
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
        generationConfig: { maxOutputTokens: 32, temperature: 0 },
      };
    case 'openai-responses':
      return {
        model,
        input: 'Reply with OK',
        max_output_tokens: 32,
        store: false,
      };
    case 'cohere':
      return {
        model,
        messages: [{ role: 'user', content: 'Reply with OK' }],
        max_tokens: 32,
      };
    case 'ollama':
      return {
        model,
        messages: [{ role: 'user', content: 'Reply with OK' }],
        stream: false,
      };
    case 'openai-chat':
    default: {
      const isReasoning = /^(o1|o3|o4|gpt-5)/i.test(model);
      return isReasoning
        ? {
            model,
            messages: [{ role: 'user', content: 'Reply with OK' }],
            max_completion_tokens: 64,
          }
        : {
            model,
            messages: [{ role: 'user', content: 'Reply with OK' }],
            max_tokens: 32,
            temperature: 0,
          };
    }
  }
}

function buildChatFailureHint(status: number, rawPreview: string): string {
  const lower = rawPreview.toLowerCase();
  if (status === 401) {
    return 'HTTP 401: Invalid or missing API key, or wrong Auth Header. Try switching Auth Style (Bearer / x-api-key / x-goog-api-key) in Custom Format.';
  }
  if (status === 403) {
    return 'HTTP 403: Key lacks permission, model not enabled on account, or provider blocks this region/gateway.';
  }
  if (status === 404) {
    return 'HTTP 404: Endpoint path or Model ID not found. Check the resolved URL path or switch Protocol / Custom Format Chat URL.';
  }
  if (isChatCompletionsDisabledError(status, rawPreview)) {
    return 'HTTP 400: This gateway disabled /v1/chat/completions and requires /v1/responses (Responses API). Tap "Switch to Responses API" below.';
  }
  if (status === 400 && (lower.includes('max_tokens') || lower.includes('temperature'))) {
    return 'HTTP 400: Parameter rejected by model (e.g. reasoning models require max_completion_tokens). Adjust Request Body Template in Custom Format.';
  }
  if (status === 429) {
    return 'HTTP 429: Rate limit or insufficient quota/credits on this provider account.';
  }
  if (status === 0 || status >= 500) {
    return 'Upstream unreachable or server error (5xx). Check endpoint URL and internet/local server status.';
  }
  return 'Check the raw provider response below to see the exact error field returned by the API.';
}

export default function AdvancedProviderDiagnostics({
  settings,
  updateSettings,
  lastDiscoveryDiagnostics,
  lastModelsError,
  isLoadingModels,
  onProbeModels,
  onNotify,
}: AdvancedProviderDiagnosticsProps) {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<'diagnostics' | 'format'>('diagnostics');

  const effectiveProviders = getEffectiveProviders(settings);
  const activeProviderConfig =
    effectiveProviders.find(p => p.id === settings.selectedProvider) ?? effectiveProviders[0];
  const defaultActiveUrl =
    settings.selectedProvider === 'custom'
      ? settings.customEndpoint || ''
      : activeProviderConfig.baseUrl || '';

  const [probeUrlInput, setProbeUrlInput] = useState(defaultActiveUrl);
  const [isTestingChat, setIsTestingChat] = useState(false);
  const [chatTestResult, setChatTestResult] = useState<ChatTestDiagnosticResult | null>(null);
  const [activeWafModal, setActiveWafModal] = useState<{
    challenge: WafChallengeDescriptor;
    retryMode: 'chat' | 'models';
  } | null>(null);

  // Script / cURL / JSON Importer state
  const [scriptInput, setScriptInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Custom Format editor state (never pre-fill api.openai.com as a silent fallback URL)
  const initialFormat: CustomProviderFormat = settings.customFormat ?? {
    ...CUSTOM_FORMAT_PRESETS['openai-chat'],
    enabled: false,
    chatUrl: settings.customEndpoint || '',
    modelsUrl: '',
  };
  const [draftFormat, setDraftFormat] = useState<CustomProviderFormat>(initialFormat);
  const [extraHeadersText, setExtraHeadersText] = useState(
    JSON.stringify(initialFormat.extraHeaders || {}, null, 2),
  );
  const [formatError, setFormatError] = useState<string | null>(null);

  const fileInputRef = useRef<any>(null);

  useEffect(() => {
    setProbeUrlInput(defaultActiveUrl);
  }, [defaultActiveUrl]);

  useEffect(() => {
    if (settings.customFormat) {
      setDraftFormat(settings.customFormat);
      setExtraHeadersText(JSON.stringify(settings.customFormat.extraHeaders || {}, null, 2));
    } else {
      setDraftFormat({
        ...CUSTOM_FORMAT_PRESETS['openai-chat'],
        enabled: false,
        chatUrl: settings.customEndpoint || '',
        modelsUrl: '',
      });
      setExtraHeadersText('{}');
    }
  }, [settings.customFormat, settings.customEndpoint]);

  const handleQuickUrlProbe = useCallback(async () => {
    const targetUrl = probeUrlInput.trim();
    if (!targetUrl) {
      onNotify('Enter an https:// or http://localhost:... URL first.');
      return;
    }

    const isDifferentFromCurrentProvider =
      settings.selectedProvider !== 'custom' &&
      targetUrl.replace(/\/+$/, '') !== (activeProviderConfig.baseUrl || '').replace(/\/+$/, '');

    if (isDifferentFromCurrentProvider) {
      updateSettings({
        selectedProvider: 'custom',
        customEndpoint: targetUrl,
        customProtocol: 'auto',
      });
      await onProbeModels('custom', targetUrl, 'auto', null);
    } else if (settings.selectedProvider === 'custom') {
      updateSettings({ customEndpoint: targetUrl });
      await onProbeModels(
        'custom',
        targetUrl,
        settings.customProtocol || 'auto',
        settings.customFormat?.enabled ? settings.customFormat : null,
      );
    } else {
      await onProbeModels(settings.selectedProvider, targetUrl);
    }
  }, [
    probeUrlInput,
    settings.selectedProvider,
    settings.customProtocol,
    settings.customFormat,
    activeProviderConfig.baseUrl,
    updateSettings,
    onProbeModels,
    onNotify,
  ]);

  const handleRunLiveChatTest = useCallback(
    async (
      formatOverride?: CustomProviderFormat | null,
      options?: { forceDirectBrowser?: boolean },
    ) => {
      const effectiveFormat =
        formatOverride !== undefined
          ? formatOverride
          : settings.customFormat?.enabled
            ? settings.customFormat
            : null;
      const useCustomFmt =
        Boolean(effectiveFormat?.enabled && effectiveFormat?.chatUrl) &&
        (settings.selectedProvider === 'custom' ||
          settings.customProtocol === 'custom-format' ||
          Boolean(formatOverride));

      const rawEndpoint = useCustomFmt
        ? (effectiveFormat!.chatUrl || '').trim()
        : (probeUrlInput.trim() || defaultActiveUrl).trim();

      if (!rawEndpoint) {
        onNotify('No endpoint URL configured. Select a provider or paste a URL first.');
        return;
      }

      const apiKey = getProviderApiKey(settings, settings.selectedProvider);
      const modelId = (settings.selectedModel || activeProviderConfig.models[0]?.id || 'gpt-4o-mini').trim();
      const explicitProto =
        settings.selectedProvider === 'custom'
          ? settings.customProtocol || 'auto'
          : activeProviderConfig.protocol;
      const resolvedProto: ResolvedProtocolType = detectEndpointProtocol(
        rawEndpoint,
        explicitProto === 'custom-format' ? 'auto' : explicitProto,
      );

      setIsTestingChat(true);
      setChatTestResult(null);

      try {
        let payloadBody: Record<string, any>;
        let protocolToSend: string = resolvedProto;
        let targetEndpoint = rawEndpoint;

        if (useCustomFmt && effectiveFormat) {
          protocolToSend = 'custom-format';
          targetEndpoint = effectiveFormat.chatUrl.replace(
            /\{\{model\}\}/g,
            encodeURIComponent(modelId),
          );
          payloadBody = renderCustomRequestBody(effectiveFormat.requestBodyTemplate, {
            model: modelId,
            messages: [{ role: 'user', content: 'Reply with OK' }],
            prompt: 'Reply with OK',
            system: 'You are a concise connection test assistant.',
            temperature: 0,
            maxTokens: 32,
          });
        } else {
          payloadBody = buildTestPayloadForProtocol(resolvedProto, modelId);
        }

        const isLocal = isLocalEndpointUrl(targetEndpoint);
        const useDirect = isLocal || Boolean(options?.forceDirectBrowser);
        const started = Date.now();

        if (useDirect) {
          const directUrl = useCustomFmt
            ? targetEndpoint
            : resolveProviderChatUrl(targetEndpoint, resolvedProto, modelId);
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(useCustomFmt && effectiveFormat ? sanitizeExtraHeaders(effectiveFormat.extraHeaders) : {}),
          };
          let authHeaderUsed = 'none';
          const cleanKey = apiKey && apiKey !== 'rork_builtin' ? apiKey : '';
          if (cleanKey) {
            if (useCustomFmt && effectiveFormat) {
              if (effectiveFormat.authType === 'x-api-key') {
                headers['x-api-key'] = cleanKey;
                authHeaderUsed = 'x-api-key';
              } else if (effectiveFormat.authType === 'x-goog-api-key') {
                headers['x-goog-api-key'] = cleanKey;
                authHeaderUsed = 'x-goog-api-key';
              } else if (effectiveFormat.authType === 'custom-header' && effectiveFormat.authHeaderName) {
                headers[effectiveFormat.authHeaderName] = `${effectiveFormat.authPrefix || ''}${cleanKey}`;
                authHeaderUsed = effectiveFormat.authHeaderName;
              } else if (effectiveFormat.authType !== 'none') {
                headers.Authorization = `Bearer ${cleanKey}`;
                authHeaderUsed = 'Authorization: Bearer';
              }
            } else if (resolvedProto === 'anthropic') {
              headers['x-api-key'] = cleanKey;
              headers['anthropic-version'] = '2023-06-01';
              authHeaderUsed = 'x-api-key';
            } else if (resolvedProto === 'gemini') {
              headers['x-goog-api-key'] = cleanKey;
              authHeaderUsed = 'x-goog-api-key';
            } else {
              headers.Authorization = `Bearer ${cleanKey}`;
              authHeaderUsed = 'Authorization: Bearer';
            }
          }

          if (isLocal) {
            const localGuide = buildLocalEndpointGuidance(directUrl, {
              providerId: settings.selectedProvider,
            });
            if (localGuide.isMixedContentBlocked) {
              setChatTestResult({
                ok: false,
                status: 0,
                latencyMs: Date.now() - started,
                resolvedUrl: directUrl,
                protocol: protocolToSend,
                authHeaderUsed,
                transport: 'Blocked by Browser Mixed Content (HTTPS -> HTTP LAN)',
                extractedReply: '',
                rawPreview: localGuide.headline,
                hint: `${localGuide.explanation}${localGuide.quickCommands[0] ? ` Quick command: ${localGuide.quickCommands[0].command}` : ''}`,
              });
              return;
            }
          }

          try {
            const res = await fetch(directUrl, {
              method: 'POST',
              headers,
              body: JSON.stringify(payloadBody),
            });
            const latencyMs = Date.now() - started;
            const contentType = res.headers.get('content-type') || '';
            const rawText = await res.text().catch(() => '');
            const wafCheck = detectHtmlOrWafChallenge(rawText, contentType);
            let parsedJson: any = null;
            if (!wafCheck.isHtml && !wafCheck.isWafChallenge) {
              try {
                parsedJson = JSON.parse(rawText);
              } catch {
                parsedJson = null;
              }
            }
            const extractedReply =
              wafCheck.isHtml || wafCheck.isWafChallenge
                ? ''
                : extractTextFromCustomResponse(
                    parsedJson ?? rawText,
                    useCustomFmt ? effectiveFormat?.responseTextPath : undefined,
                  );
            const isRealWaf = Boolean(wafCheck.isWafChallenge);
            const isPlainHtml = Boolean(wafCheck.isHtml && !isRealWaf);
            const safePreview = redactSecretsForDiagnostics(rawText.slice(0, 1000), apiKey);
            const ok = res.ok && !wafCheck.isHtml && !wafCheck.isWafChallenge && Boolean(extractedReply);
            const suggestResponsesSwitch = isChatCompletionsDisabledError(
              res.status,
              safePreview,
            );
            setChatTestResult({
              ok,
              status: res.status,
              latencyMs,
              resolvedUrl: directUrl,
              protocol: protocolToSend,
              authHeaderUsed,
              transport: isLocal ? 'Direct Localhost Fetch' : 'Direct Browser Fetch (Your IP)',
              wafVendor: isRealWaf ? wafCheck.vendor : undefined,
              isPlainHtml,
              suggestResponsesSwitch,
              extractedReply: extractedReply.slice(0, 260),
              rawPreview: safePreview,
              hint: isRealWaf
                ? wafCheck.message || `Blocked by ${wafCheck.vendor || 'WAF / Captcha'}.`
                : isPlainHtml
                  ? 'Endpoint returned a standard HTML web page instead of JSON (no Captcha detected). Verify the exact API path (e.g. /v1/chat/completions or /v1/responses).'
                  : res.ok
                    ? extractedReply
                      ? 'Direct browser connection works! Chat & reply extraction succeeded.'
                      : 'HTTP 200 OK, but no reply text matched. Adjust Response Text JSON Path in Custom Format.'
                    : buildChatFailureHint(res.status, safePreview),
            });
          } catch (directErr: any) {
            const msg = redactSecretsForDiagnostics(
              directErr?.message || 'Direct browser fetch blocked by CORS or network error',
              apiKey,
            );
            const localGuide = isLocal
              ? buildLocalEndpointGuidance(directUrl, { providerId: settings.selectedProvider })
              : null;
            setChatTestResult({
              ok: false,
              status: 0,
              latencyMs: Date.now() - started,
              resolvedUrl: directUrl,
              protocol: protocolToSend,
              authHeaderUsed,
              transport: isLocal ? 'Direct Localhost Fetch' : 'Direct Browser Fetch (Your IP)',
              extractedReply: '',
              rawPreview: msg,
              hint: localGuide
                ? `${localGuide.headline} — ${localGuide.explanation}${localGuide.quickCommands[0] ? ` Command: ${localGuide.quickCommands[0].command}` : ''}`
                : 'Direct Browser Fetch was blocked by browser CORS (the provider does not send Access-Control-Allow-Origin) AND its firewall blocked the cloud proxy IP. Use a provider that supports standard API calls without browser Captcha walls.',
            });
          }
          return;
        }

        // Remote provider: always go through CORS-safe server diagnostic proxy
        const wafCookie = getWafClearanceForUrl(targetEndpoint);
        const proxyRes = await fetch('/api/openai-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: targetEndpoint,
            protocol: protocolToSend,
            model: modelId,
            apiKey: apiKey === 'rork_builtin' ? '' : apiKey,
            diagnosticMode: true,
            ...(wafCookie ? { wafClearanceCookie: wafCookie } : {}),
            ...(activeProviderConfig.alternateBaseUrls?.length
              ? { alternateBaseUrls: activeProviderConfig.alternateBaseUrls }
              : {}),
            extraHeaders:
              useCustomFmt && effectiveFormat
                ? sanitizeExtraHeaders(effectiveFormat.extraHeaders)
                : undefined,
            customAuth:
              useCustomFmt && effectiveFormat
                ? {
                    authType: effectiveFormat.authType,
                    authHeaderName: effectiveFormat.authHeaderName,
                    authPrefix: effectiveFormat.authPrefix,
                  }
                : undefined,
            body: payloadBody,
          }),
        });

        const diag = await proxyRes.json().catch(() => null);
        if (!diag || typeof diag.status !== 'number') {
          const errMsg = diag?.error?.message || `Proxy returned HTTP ${proxyRes.status}`;
          setChatTestResult({
            ok: false,
            status: proxyRes.status,
            latencyMs: Date.now() - started,
            resolvedUrl: targetEndpoint,
            protocol: protocolToSend,
            authHeaderUsed: 'proxy',
            transport: 'CORS-Safe Server Proxy',
            extractedReply: '',
            rawPreview: redactSecretsForDiagnostics(errMsg, apiKey),
            hint: buildChatFailureHint(proxyRes.status, errMsg),
          });
          return;
        }

        const wafCheck =
          diag.wafChallenge ?? detectHtmlOrWafChallenge(diag.rawPreview || '', diag.contentType);
        const isRealWaf = Boolean(wafCheck?.isWafChallenge);
        const isPlainHtml = Boolean(wafCheck?.isHtml && !isRealWaf);
        const isHtmlOrWaf = isRealWaf || isPlainHtml;
        const extractedReply = isHtmlOrWaf
          ? ''
          : (typeof diag.extractedReply === 'string' && diag.extractedReply.trim()) ||
            extractTextFromCustomResponse(
              diag.parsedJson ?? diag.rawPreview,
              useCustomFmt ? effectiveFormat?.responseTextPath : undefined,
            );

        const wafDescriptor = isRealWaf
          ? buildWafChallengeDescriptor({
              targetUrl: diag.resolvedUrl || targetEndpoint,
              vendor: wafCheck?.vendor || 'Web Application Firewall',
              message: wafCheck?.message,
              isHtml: wafCheck?.isHtml,
              isWafChallenge: true,
              alternateBaseUrls:
                wafCheck?.suggestedAlternateUrls?.length > 0
                  ? wafCheck.suggestedAlternateUrls
                  : activeProviderConfig.alternateBaseUrls,
            })
          : undefined;

        const suggestResponsesSwitch = isChatCompletionsDisabledError(
          diag.status,
          diag.rawPreview || '',
        );

        setChatTestResult({
          ok: Boolean(diag.ok && !isHtmlOrWaf && extractedReply),
          status: diag.status,
          latencyMs: diag.latencyMs ?? Date.now() - started,
          resolvedUrl: diag.resolvedUrl || targetEndpoint,
          protocol: diag.protocol || protocolToSend,
          authHeaderUsed: diag.authHeaderUsed || 'none',
          transport: 'CORS-Safe Server Proxy',
          wafVendor: isRealWaf ? wafCheck?.vendor || 'Web Application Firewall' : undefined,
          wafChallenge: wafDescriptor,
          isPlainHtml,
          suggestResponsesSwitch,
          extractedReply: extractedReply.slice(0, 260),
          rawPreview: diag.rawPreview || '',
          hint: isRealWaf
            ? wafCheck?.message ||
              `Blocked by ${wafCheck?.vendor || 'WAF / Captcha'} (returned verification challenge).`
            : isPlainHtml
              ? 'Endpoint returned an HTML web page instead of JSON (no Captcha detected). Check that the URL includes the API path (e.g. /v1/chat/completions or /v1/responses).'
              : diag.ok
                ? extractedReply
                  ? 'Connection verified! Provider answered cleanly through CORS-safe proxy.'
                  : 'HTTP 200 OK, but reply text path did not match. Set Response Text JSON Path in Custom Format.'
                : buildChatFailureHint(diag.status, diag.rawPreview || ''),
        });
      } catch (err: any) {
        const msg = redactSecretsForDiagnostics(err?.message || 'Test request failed', apiKey);
        setChatTestResult({
          ok: false,
          status: 0,
          latencyMs: 0,
          resolvedUrl: rawEndpoint,
          protocol: resolvedProto,
          authHeaderUsed: 'unknown',
          transport: 'CORS-Safe Server Proxy',
          extractedReply: '',
          rawPreview: msg,
          hint: msg,
        });
      } finally {
        setIsTestingChat(false);
      }
    },
    [
      settings,
      probeUrlInput,
      defaultActiveUrl,
      activeProviderConfig,
      onNotify,
    ],
  );

  const triggerDownloadFile = useCallback(
    async (content: string, filename: string, mimeType: string) => {
      if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof Blob !== 'undefined') {
        try {
          const blob = new Blob([content], { type: mimeType });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          onNotify(`Downloaded ${filename}`);
          return;
        } catch {
          // fallback to clipboard
        }
      }
      await Clipboard.setStringAsync(content);
      onNotify(`Copied ${filename} to clipboard.`);
    },
    [onNotify],
  );

  const handleSwitchToResponsesAndRetry = useCallback(async () => {
    if (settings.selectedProvider === 'custom') {
      updateSettings({ customProtocol: 'openai-responses' });
    } else {
      const profiles = settings.customProviders || [];
      const match = profiles.find(p => p.id === settings.selectedProvider);
      if (match) {
        const { settingsPatch } = upsertProviderProfileInSettings(settings, {
          ...match,
          protocol: 'openai-responses',
          storeResponses: false,
        });
        updateSettings(settingsPatch);
      }
    }
    onNotify('Switched provider protocol to OpenAI Responses (/v1/responses).');
    setTimeout(() => {
      handleRunLiveChatTest(null);
    }, 150);
  }, [settings, updateSettings, onNotify, handleRunLiveChatTest]);

  const handleExportDiagnostics = useCallback(
    async (format: 'txt' | 'json' | 'copy-txt') => {
      const apiKey = getProviderApiKey(settings, settings.selectedProvider);
      const reportInput = {
        providerId: settings.selectedProvider,
        providerName: activeProviderConfig.name,
        modelId: settings.selectedModel || '',
        protocol:
          settings.selectedProvider === 'custom'
            ? settings.customProtocol || 'auto'
            : activeProviderConfig.protocol,
        endpointUrl: probeUrlInput.trim() || defaultActiveUrl,
        hasApiKey: Boolean(apiKey && apiKey !== 'rork_builtin'),
        customFormat: settings.customFormat,
        discoveryDiagnostics: lastDiscoveryDiagnostics,
        chatTestResult,
        apiKeyForRedaction: apiKey,
      };
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      if (format === 'copy-txt') {
        const txt = buildDiagnosticTextReport(reportInput);
        await Clipboard.setStringAsync(txt);
        onNotify('Diagnostic log (.txt) copied to clipboard.');
        return;
      }
      if (format === 'json') {
        const jsonStr = buildDiagnosticJsonReport(reportInput);
        await triggerDownloadFile(
          jsonStr,
          `dev0-provider-error-${stamp}.json`,
          'application/json;charset=utf-8',
        );
        return;
      }
      const txtStr = buildDiagnosticTextReport(reportInput);
      await triggerDownloadFile(
        txtStr,
        `dev0-provider-diagnostics-${stamp}.txt`,
        'text/plain;charset=utf-8',
      );
    },
    [
      settings,
      activeProviderConfig,
      probeUrlInput,
      defaultActiveUrl,
      lastDiscoveryDiagnostics,
      chatTestResult,
      triggerDownloadFile,
      onNotify,
    ],
  );

  const handleImportScript = useCallback(
    async (rawTextOverride?: string) => {
      const source = (rawTextOverride ?? scriptInput).trim();
      if (!source) {
        setImportFeedback({ ok: false, message: 'Paste an opencode.json, Codex TOML, cURL, JS, Python, or JSON config first.' });
        return;
      }

      // First try native multi-provider registry import (opencode.json, Codex CLI TOML, LiteLLM, models.dev)
      const registryImport = importProvidersFromAnySource(source);
      if (
        registryImport.ok &&
        registryImport.profiles.length > 0 &&
        (registryImport.sourceKind === 'opencode-config' ||
          registryImport.sourceKind === 'codex-toml' ||
          registryImport.sourceKind === 'dev0-profile' ||
          registryImport.sourceKind === 'dev0-profile-list' ||
          registryImport.sourceKind.startsWith('models-dev') ||
          registryImport.sourceKind === 'litellm-config')
      ) {
        let nextSettings = settings;
        let lastPatch: Partial<AppSettings> = {};
        for (const prof of registryImport.profiles) {
          const { settingsPatch } = upsertProviderProfileInSettings(nextSettings, prof);
          nextSettings = { ...nextSettings, ...settingsPatch };
          lastPatch = { ...lastPatch, ...settingsPatch };
        }
        const first = registryImport.profiles[0];
        const finalPatch: Partial<AppSettings> = {
          ...lastPatch,
          selectedProvider: first.id,
          ...(first.models?.[0]?.id ? { selectedModel: first.models[0].id } : {}),
        };
        updateSettings(finalPatch);
        setProbeUrlInput(first.baseUrl || '');
        setImportFeedback({
          ok: true,
          message: `Saved ${registryImport.profiles.length} provider(s) from ${registryImport.sourceKind} (${first.protocol})${
            first.models?.[0]?.id ? ` • Model: ${first.models[0].id}` : ''
          }. Probing models...`,
        });
        onNotify(`Provider "${first.name}" saved permanently!`);
        await onProbeModels(first.id, first.modelsUrl || first.baseUrl, first.protocol, null);
        return;
      }

      const result = parseScriptOrConfigToCustomFormat(source);
      if (!result.ok) {
        setImportFeedback({ ok: false, message: result.error || 'Could not parse script.' });
        return;
      }

      setDraftFormat(result.format);
      setExtraHeadersText(JSON.stringify(result.format.extraHeaders || {}, null, 2));
      setFormatError(null);

      const patch: Partial<AppSettings> = {
        selectedProvider: 'custom',
        customEndpoint: result.format.chatUrl,
        customProtocol: 'custom-format',
        customFormat: result.format,
      };
      if (result.detectedModel) {
        patch.selectedModel = result.detectedModel;
      }
      if (result.detectedApiKey) {
        Object.assign(patch, buildProviderKeyUpdate(settings, 'custom', result.detectedApiKey));
      }

      updateSettings(patch);
      setProbeUrlInput(result.format.chatUrl);
      setImportFeedback({
        ok: true,
        message: `Imported ${result.sourceType.toUpperCase()} (${result.detectedProtocol})${
          result.detectedModel ? ` • Model: ${result.detectedModel}` : ''
        }. Probing models...`,
      });
      onNotify(`Custom format "${result.format.name}" applied!`);

      await onProbeModels(
        'custom',
        result.format.modelsUrl || result.format.chatUrl,
        'custom-format',
        result.format,
      );
    },
    [scriptInput, settings, updateSettings, onProbeModels, onNotify],
  );

  const handleResetCustomFormat = useCallback(() => {
    const cleanBlank: CustomProviderFormat = {
      ...CUSTOM_FORMAT_PRESETS['openai-chat'],
      enabled: false,
      name: 'Custom Format',
      chatUrl: '',
      modelsUrl: '',
      extraHeaders: {},
    };
    setDraftFormat(cleanBlank);
    setExtraHeadersText('{}');
    setScriptInput('');
    setImportFeedback(null);
    setFormatError(null);
    updateSettings({
      customFormat: null,
      ...(settings.customProtocol === 'custom-format' ? { customProtocol: 'auto' } : {}),
    });
    onNotify('Custom format cleared and reset.');
  }, [settings.customProtocol, updateSettings, onNotify]);

  const handleWebFileUpload = useCallback(
    (event: any) => {
      const file = event?.target?.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        if (text.trim()) {
          setScriptInput(text);
          handleImportScript(text);
        }
      };
      reader.readAsText(file);
      if (event?.target) event.target.value = '';
    },
    [handleImportScript],
  );

  const validateAndBuildDraftFormat = useCallback((): CustomProviderFormat | null => {
    try {
      JSON.parse(draftFormat.requestBodyTemplate || '{}');
    } catch (e: any) {
      setFormatError(`Request Body Template JSON error: ${e?.message || 'Invalid JSON'}`);
      return null;
    }
    let parsedHeaders: Record<string, string> = {};
    if (extraHeadersText.trim()) {
      try {
        const h = JSON.parse(extraHeadersText);
        if (!h || typeof h !== 'object' || Array.isArray(h)) {
          setFormatError('Extra Headers must be a JSON object, e.g. {"anthropic-version":"2023-06-01"}');
          return null;
        }
        parsedHeaders = sanitizeExtraHeaders(h);
      } catch (e: any) {
        setFormatError(`Extra Headers JSON error: ${e?.message || 'Invalid JSON'}`);
        return null;
      }
    }
    setFormatError(null);
    return {
      ...draftFormat,
      chatUrl: draftFormat.chatUrl.trim(),
      modelsUrl: draftFormat.modelsUrl.trim(),
      responseTextPath: draftFormat.responseTextPath.trim() || 'choices.0.message.content',
      modelsResponsePath: (draftFormat.modelsResponsePath || 'data').trim(),
      modelIdField: (draftFormat.modelIdField || 'id').trim(),
      extraHeaders: parsedHeaders,
    };
  }, [draftFormat, extraHeadersText]);

  const handleSaveCustomFormat = useCallback(
    async (alsoTestChat: boolean) => {
      const built = validateAndBuildDraftFormat();
      if (!built) return;
      const nextPatch: Partial<AppSettings> = {
        customFormat: built,
      };
      if (built.enabled) {
        nextPatch.selectedProvider = 'custom';
        nextPatch.customEndpoint = built.chatUrl;
        nextPatch.customProtocol = 'custom-format';
      }
      updateSettings(nextPatch);
      onNotify(built.enabled ? 'Custom Format saved & enabled!' : 'Custom Format saved (disabled).');

      if (built.enabled) {
        await onProbeModels(
          'custom',
          built.modelsUrl || built.chatUrl,
          'custom-format',
          built,
        );
        if (alsoTestChat) {
          setActiveTab('diagnostics');
          await handleRunLiveChatTest(built);
        }
      }
    },
    [validateAndBuildDraftFormat, updateSettings, onNotify, onProbeModels, handleRunLiveChatTest],
  );

  const handleCopyFormatJson = useCallback(async () => {
    const built = validateAndBuildDraftFormat();
    if (!built) return;
    await Clipboard.setStringAsync(JSON.stringify(built, null, 2));
    onNotify('Custom Format JSON copied to clipboard.');
  }, [validateAndBuildDraftFormat, onNotify]);

  const hasDiagnosticError = Boolean(
    lastModelsError ||
      (chatTestResult && !chatTestResult.ok) ||
      (lastDiscoveryDiagnostics &&
        lastDiscoveryDiagnostics.attempts.length > 0 &&
        lastDiscoveryDiagnostics.attempts.every(a => !a.ok)),
  );

  return (
    <View style={styles.container}>
      {/* Toggle Header */}
      <TouchableOpacity
        style={[
          styles.headerBar,
          hasDiagnosticError && styles.headerBarWarn,
          settings.customFormat?.enabled && styles.headerBarCustomActive,
        ]}
        onPress={() => setExpanded(prev => !prev)}
        activeOpacity={0.75}
      >
        <View style={styles.headerLeft}>
          <Wrench size={14} color={hasDiagnosticError ? IDE.warning : IDE.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>
              Advanced: Live Diagnostics, Auto-Probe & Custom Format
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {settings.customFormat?.enabled
                ? `Custom Format active: ${settings.customFormat.name}`
                : hasDiagnosticError
                  ? 'Tap to inspect exact HTTP errors, auto-probe URLs, or load a custom script/format'
                  : 'Paste any URL to auto-fetch models, test chat live, or import cURL / JS / Python / JSON format'}
            </Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          {settings.customFormat?.enabled && (
            <View style={styles.activeBadge}>
              <Text style={styles.activeBadgeText}>FORMAT</Text>
            </View>
          )}
          {expanded ? (
            <ChevronUp size={15} color={IDE.muted} />
          ) : (
            <ChevronDown size={15} color={IDE.muted} />
          )}
        </View>
      </TouchableOpacity>

      {expanded && (
        <View style={styles.body}>
          {/* Sub-tabs */}
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'diagnostics' && styles.tabBtnActive]}
              onPress={() => setActiveTab('diagnostics')}
            >
              <Activity size={13} color={activeTab === 'diagnostics' ? IDE.primary : IDE.muted} />
              <Text
                style={[styles.tabText, activeTab === 'diagnostics' && styles.tabTextActive]}
              >
                URL Auto-Probe & Error Inspector
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'format' && styles.tabBtnActive]}
              onPress={() => setActiveTab('format')}
            >
              <FileCode2 size={13} color={activeTab === 'format' ? IDE.primary : IDE.muted} />
              <Text style={[styles.tabText, activeTab === 'format' && styles.tabTextActive]}>
                Custom Format & Script Loader
              </Text>
            </TouchableOpacity>
          </View>

          {activeTab === 'diagnostics' ? (
            <View style={styles.tabContent}>
              {/* 1. Universal URL Paste -> Auto-Probe All Models */}
              <Text style={styles.label}>
                1. Paste Any Provider URL — Auto-Probe Protocol & Fetch All Models
              </Text>
              <View style={styles.rowGap}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={probeUrlInput}
                  onChangeText={setProbeUrlInput}
                  placeholder="https://api.provider.com/v1 or http://localhost:11434"
                  placeholderTextColor={IDE.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {probeUrlInput.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearIconBtn}
                    onPress={() => setProbeUrlInput('')}
                    accessibilityLabel="Clear probe URL"
                  >
                    <X size={13} color={IDE.muted} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleQuickUrlProbe}
                  disabled={isLoadingModels}
                >
                  {isLoadingModels ? (
                    <ActivityIndicator size="small" color={IDE.primary} />
                  ) : (
                    <RefreshCw size={12} color={IDE.primary} />
                  )}
                  <Text style={styles.primaryBtnText}>
                    {isLoadingModels ? 'Probing...' : 'Auto-Probe'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Action row: Test Live Chat Request + Direct Browser Bypass + Export Logs */}
              <View style={[styles.rowGap, { marginTop: 8, flexWrap: 'wrap' }]}>
                <TouchableOpacity
                  style={[styles.accentBtn, { flex: 1, minWidth: 150 }]}
                  onPress={() => handleRunLiveChatTest()}
                  disabled={isTestingChat}
                >
                  {isTestingChat ? (
                    <ActivityIndicator size="small" color={IDE.accent} />
                  ) : (
                    <Play size={12} color={IDE.accent} />
                  )}
                  <Text style={styles.accentBtnText}>
                    {isTestingChat
                      ? 'Testing Proxy...'
                      : `Test Live Chat (${settings.selectedModel || 'model'})`}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => handleRunLiveChatTest(undefined, { forceDirectBrowser: true })}
                  disabled={isTestingChat}
                >
                  <Globe size={12} color={IDE.primary} />
                  <Text style={styles.secondaryBtnText}>Direct Browser Test</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => setActiveTab('format')}
                >
                  <Code2 size={12} color={IDE.text} />
                  <Text style={styles.secondaryBtnText}>Load Script</Text>
                </TouchableOpacity>
              </View>

              {/* Download Diagnostic Log Bar (.txt / .json only) */}
              <View style={[styles.rowGap, { marginTop: 6, flexWrap: 'wrap' }]}>
                <TouchableOpacity
                  style={styles.smallOutlineBtn}
                  onPress={() => handleExportDiagnostics('txt')}
                >
                  <Download size={11} color={IDE.primary} />
                  <Text style={styles.smallOutlineBtnText}>Download Log (.txt)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.smallOutlineBtn}
                  onPress={() => handleExportDiagnostics('json')}
                >
                  <Download size={11} color={IDE.primary} />
                  <Text style={styles.smallOutlineBtnText}>Download Error (.json)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.smallOutlineBtn}
                  onPress={() => handleExportDiagnostics('copy-txt')}
                >
                  <Copy size={11} color={IDE.primary} />
                  <Text style={styles.smallOutlineBtnText}>Copy Log (.txt)</Text>
                </TouchableOpacity>
              </View>

              {/* Live Chat Diagnostic Card */}
              {chatTestResult && (
                <View
                  style={[
                    styles.diagCard,
                    chatTestResult.ok ? styles.diagCardOk : styles.diagCardErr,
                  ]}
                >
                  <View style={styles.diagTitleRow}>
                    {chatTestResult.ok ? (
                      <CheckCircle2 size={14} color={IDE.accent} />
                    ) : (
                      <AlertTriangle size={14} color={IDE.warning} />
                    )}
                    <Text
                      style={[
                        styles.diagTitle,
                        { color: chatTestResult.ok ? IDE.accent : IDE.warning },
                      ]}
                    >
                      {chatTestResult.wafVendor
                        ? `WAF / CAPTCHA BLOCKED: ${chatTestResult.wafVendor} (HTTP ${chatTestResult.status})`
                        : chatTestResult.isPlainHtml
                          ? `HTML Page Returned (HTTP ${chatTestResult.status}) — Check API Path`
                          : `Live Chat Test: ${chatTestResult.ok ? 'PASS' : 'FAILED'} • HTTP ${chatTestResult.status || 'ERR'} • ${chatTestResult.latencyMs}ms (${chatTestResult.protocol})`}
                    </Text>
                  </View>
                  <Text style={styles.monoLine} selectable>
                    URL: POST {chatTestResult.resolvedUrl}
                  </Text>
                  <Text style={styles.monoLine}>
                    Auth Header: {chatTestResult.authHeaderUsed}
                    {chatTestResult.transport ? ` • ${chatTestResult.transport}` : ''}
                  </Text>
                  {Boolean(chatTestResult.extractedReply) && (
                    <View style={styles.replyBox}>
                      <Text style={styles.replyLabel}>Extracted Assistant Reply:</Text>
                      <Text style={styles.replyText} selectable>
                        {chatTestResult.extractedReply}
                      </Text>
                    </View>
                  )}
                  <Text style={styles.hintText}>{chatTestResult.hint}</Text>
                  {Boolean(chatTestResult.suggestResponsesSwitch) && (
                    <TouchableOpacity
                      style={styles.wafSolveBtn}
                      onPress={handleSwitchToResponsesAndRetry}
                    >
                      <RefreshCw size={14} color="#fff" />
                      <Text style={styles.wafSolveBtnText}>
                        Switch to OpenAI Responses (/v1/responses) &amp; Retry
                      </Text>
                    </TouchableOpacity>
                  )}
                  {Boolean(chatTestResult.wafChallenge?.isWafChallenge) && (
                    <TouchableOpacity
                      style={styles.wafSolveBtn}
                      onPress={() =>
                        setActiveWafModal({
                          challenge: chatTestResult.wafChallenge!,
                          retryMode: 'chat',
                        })
                      }
                    >
                      <ShieldAlert size={15} color="#fff" />
                      <Text style={styles.wafSolveBtnText}>
                        Solve Captcha / Verify &amp; Retry Chat
                      </Text>
                    </TouchableOpacity>
                  )}
                  {Boolean(chatTestResult.rawPreview) && (
                    <View style={styles.rawBox}>
                      <Text style={styles.rawLabel}>Raw Provider Response (secrets redacted):</Text>
                      <Text style={styles.rawText} selectable>
                        {chatTestResult.rawPreview}
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {/* Model Discovery Probe Log */}
              <View style={styles.probeSection}>
                <Text style={styles.label}>
                  2. Model Discovery Probe Log ({lastDiscoveryDiagnostics?.attempts?.length ?? 0}{' '}
                  attempt{lastDiscoveryDiagnostics?.attempts?.length === 1 ? '' : 's'})
                </Text>

                {lastDiscoveryDiagnostics?.hint && (
                  <View
                    style={[
                      styles.hintBanner,
                      lastDiscoveryDiagnostics.attempts.some(a => a.ok)
                        ? styles.hintBannerOk
                        : styles.hintBannerWarn,
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '600',
                        color: lastDiscoveryDiagnostics.attempts.some(a => a.ok)
                          ? IDE.accent
                          : IDE.warning,
                      }}
                    >
                      {lastDiscoveryDiagnostics.hint}
                    </Text>
                    {Boolean(lastDiscoveryDiagnostics.wafChallenge?.isWafChallenge) && (
                      <TouchableOpacity
                        style={[styles.wafSolveBtn, { marginTop: 8 }]}
                        onPress={() => {
                          setActiveWafModal({
                            challenge: lastDiscoveryDiagnostics.wafChallenge!,
                            retryMode: 'models',
                          });
                        }}
                      >
                        <ShieldAlert size={15} color="#fff" />
                        <Text style={styles.wafSolveBtnText}>
                          Solve Captcha / Verify &amp; Retry Models
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {lastDiscoveryDiagnostics?.attempts?.length ? (
                  lastDiscoveryDiagnostics.attempts.map((att, idx) => (
                    <View key={`${att.url}-${idx}`} style={styles.attemptRow}>
                      <View style={styles.attemptHeader}>
                        <View
                          style={[
                            styles.statusPill,
                            {
                              backgroundColor: att.ok
                                ? IDE.accent + '22'
                                : att.status === 401 || att.status === 403
                                  ? '#ef444425'
                                  : IDE.warning + '22',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              {
                                color: att.ok
                                  ? IDE.accent
                                  : att.status === 401 || att.status === 403
                                    ? '#f87171'
                                    : IDE.warning,
                              },
                            ]}
                          >
                            {att.status || 'NET'}
                          </Text>
                        </View>
                        <Text style={styles.attemptMeta} numberOfLines={1}>
                          {att.protocol} • {att.authStyle} • {att.latencyMs}ms • {att.modelCount}{' '}
                          models
                        </Text>
                      </View>
                      <Text style={styles.monoLine} selectable>
                        GET {att.url}
                      </Text>
                      {Boolean(att.errorPreview) && (
                        <Text style={styles.attemptErr} selectable>
                          {att.errorPreview}
                        </Text>
                      )}
                    </View>
                  ))
                ) : (
                  <Text style={styles.emptyProbeText}>
                    Click &quot;Auto-Probe&quot; above to inspect live HTTP requests, headers, and
                    exact provider responses.
                  </Text>
                )}
              </View>
            </View>
          ) : (
            <View style={styles.tabContent}>
              {/* 1. Script / opencode.json / Codex TOML / cURL / JSON Importer */}
              <View style={styles.sectionHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Terminal size={13} color={IDE.primary} />
                  <Text style={styles.labelNoMargin}>
                    Import opencode.json / Codex TOML / cURL / JS / Python
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {scriptInput.length > 0 && (
                    <TouchableOpacity
                      style={styles.smallOutlineBtn}
                      onPress={() => {
                        setScriptInput('');
                        setImportFeedback(null);
                      }}
                    >
                      <X size={11} color={IDE.muted} />
                      <Text style={[styles.smallOutlineBtnText, { color: IDE.muted }]}>Clear</Text>
                    </TouchableOpacity>
                  )}
                  {Platform.OS === 'web' && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,.toml,.sh,.txt,.js,.ts,.py,.curl"
                        style={{ display: 'none' }}
                        onChange={handleWebFileUpload}
                      />
                      <TouchableOpacity
                        style={styles.smallOutlineBtn}
                        onPress={() => fileInputRef.current?.click()}
                      >
                        <Upload size={11} color={IDE.primary} />
                        <Text style={styles.smallOutlineBtnText}>Load File</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>

              <TextInput
                style={styles.codeArea}
                value={scriptInput}
                onChangeText={setScriptInput}
                multiline
                numberOfLines={5}
                placeholder={`Paste opencode.json, Codex CLI TOML, cURL, JS fetch, Python, or JSON config here:\n\nmodel_provider = "my_gateway"\n[model_providers.my_gateway]\nbase_url = "https://api.provider.com/v1"\nwire_api = "responses"`}
                placeholderTextColor={IDE.muted}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <View style={[styles.rowGap, { marginTop: 6 }]}>
                <TouchableOpacity
                  style={[styles.primaryBtn, { flex: 1, justifyContent: 'center' }]}
                  onPress={() => handleImportScript()}
                >
                  <FileCode2 size={12} color={IDE.primary} />
                  <Text style={styles.primaryBtnText}>Parse, Save Permanently &amp; Probe</Text>
                </TouchableOpacity>
              </View>

              {importFeedback && (
                <View
                  style={[
                    styles.hintBanner,
                    importFeedback.ok ? styles.hintBannerOk : styles.hintBannerWarn,
                    { marginTop: 6 },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '600',
                      color: importFeedback.ok ? IDE.accent : IDE.warning,
                    }}
                  >
                    {importFeedback.ok ? '✓ ' : '⚠ '}
                    {importFeedback.message}
                  </Text>
                </View>
              )}

              {/* 2. Quick Format Presets */}
              <Text style={[styles.label, { marginTop: 12 }]}>Load Standard Format Preset</Text>
              <View style={styles.chipWrap}>
                {Object.entries(CUSTOM_FORMAT_PRESETS).map(([presetId, preset]) => (
                  <TouchableOpacity
                    key={presetId}
                    style={styles.chip}
                    onPress={() => {
                      setDraftFormat({ ...preset });
                      setExtraHeadersText(JSON.stringify(preset.extraHeaders || {}, null, 2));
                      setFormatError(null);
                    }}
                  >
                    <Text style={styles.chipText}>{preset.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* 3. Custom Format Adapter Toggle & Fields */}
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleTitle}>Enable Custom Format Adapter</Text>
                  <Text style={styles.toggleSub}>
                    Uses your exact URLs, auth headers, body template & JSON paths instead of
                    hardcoded provider presets.
                  </Text>
                </View>
                <Switch
                  value={draftFormat.enabled}
                  onValueChange={val => setDraftFormat(prev => ({ ...prev, enabled: val }))}
                  trackColor={{ false: IDE.border, true: IDE.primary + '70' }}
                  thumbColor={draftFormat.enabled ? IDE.primary : IDE.muted}
                />
              </View>

              <Text style={styles.label}>Format Name</Text>
              <TextInput
                style={styles.input}
                value={draftFormat.name}
                onChangeText={v => setDraftFormat(prev => ({ ...prev, name: v }))}
                placeholder="My Custom Relay"
                placeholderTextColor={IDE.muted}
              />

              <Text style={styles.label}>Chat Endpoint URL (supports {'{{model}}'})</Text>
              <View style={styles.rowGap}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={draftFormat.chatUrl}
                  onChangeText={v => setDraftFormat(prev => ({ ...prev, chatUrl: v }))}
                  placeholder="https://api.example.com/v1/chat/completions"
                  placeholderTextColor={IDE.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {draftFormat.chatUrl.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearIconBtn}
                    onPress={() => setDraftFormat(prev => ({ ...prev, chatUrl: '' }))}
                    accessibilityLabel="Clear Chat Endpoint URL"
                  >
                    <X size={13} color={IDE.muted} />
                  </TouchableOpacity>
                )}
              </View>

              <Text style={styles.label}>Models Endpoint URL (blank = auto-probe)</Text>
              <View style={styles.rowGap}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={draftFormat.modelsUrl}
                  onChangeText={v => setDraftFormat(prev => ({ ...prev, modelsUrl: v }))}
                  placeholder="https://api.example.com/v1/models (or leave empty)"
                  placeholderTextColor={IDE.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {draftFormat.modelsUrl.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearIconBtn}
                    onPress={() => setDraftFormat(prev => ({ ...prev, modelsUrl: '' }))}
                    accessibilityLabel="Clear Models Endpoint URL"
                  >
                    <X size={13} color={IDE.muted} />
                  </TouchableOpacity>
                )}
              </View>

              <Text style={styles.label}>Auth Header Type</Text>
              <View style={styles.chipWrap}>
                {AUTH_TYPE_OPTIONS.map(opt => {
                  const selected = draftFormat.authType === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.chip, selected && styles.chipActive]}
                      onPress={() => setDraftFormat(prev => ({ ...prev, authType: opt.id }))}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {draftFormat.authType === 'custom-header' && (
                <View style={[styles.rowGap, { marginTop: 6 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Header Name</Text>
                    <TextInput
                      style={styles.input}
                      value={draftFormat.authHeaderName || ''}
                      onChangeText={v =>
                        setDraftFormat(prev => ({ ...prev, authHeaderName: v }))
                      }
                      placeholder="X-Custom-Key"
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Value Prefix (optional)</Text>
                    <TextInput
                      style={styles.input}
                      value={draftFormat.authPrefix || ''}
                      onChangeText={v => setDraftFormat(prev => ({ ...prev, authPrefix: v }))}
                      placeholder="Token "
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                    />
                  </View>
                </View>
              )}

              <View style={[styles.rowGap, { marginTop: 6 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Response Text JSON Path</Text>
                  <TextInput
                    style={styles.input}
                    value={draftFormat.responseTextPath}
                    onChangeText={v =>
                      setDraftFormat(prev => ({ ...prev, responseTextPath: v }))
                    }
                    placeholder="choices.0.message.content"
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Models Array Path / ID Field</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      value={draftFormat.modelsResponsePath || ''}
                      onChangeText={v =>
                        setDraftFormat(prev => ({ ...prev, modelsResponsePath: v }))
                      }
                      placeholder="data"
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                    />
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      value={draftFormat.modelIdField || ''}
                      onChangeText={v =>
                        setDraftFormat(prev => ({ ...prev, modelIdField: v }))
                      }
                      placeholder="id"
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                    />
                  </View>
                </View>
              </View>

              <Text style={styles.label}>
                Request Body Template (placeholders: {'{{model}}'}, {'{{messages}}'}, {'{{prompt}}'},{' '}
                {'{{system}}'}, {'{{temperature}}'}, {'{{max_tokens}}'})
              </Text>
              <TextInput
                style={styles.codeArea}
                value={draftFormat.requestBodyTemplate}
                onChangeText={v =>
                  setDraftFormat(prev => ({ ...prev, requestBodyTemplate: v }))
                }
                multiline
                numberOfLines={6}
                placeholderTextColor={IDE.muted}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.label}>Extra Headers (JSON object, optional)</Text>
              <TextInput
                style={[styles.codeArea, { minHeight: 54 }]}
                value={extraHeadersText}
                onChangeText={setExtraHeadersText}
                multiline
                numberOfLines={2}
                placeholder='{"anthropic-version": "2023-06-01"}'
                placeholderTextColor={IDE.muted}
                autoCapitalize="none"
                autoCorrect={false}
              />

              {formatError && (
                <View style={[styles.hintBanner, styles.hintBannerWarn, { marginTop: 6 }]}>
                  <Text style={{ fontSize: 11, fontWeight: '600', color: IDE.warning }}>
                    ⚠ {formatError}
                  </Text>
                </View>
              )}

              <View style={[styles.rowGap, { marginTop: 10, flexWrap: 'wrap' }]}>
                <TouchableOpacity
                  style={[styles.primaryBtn, { flex: 1, justifyContent: 'center' }]}
                  onPress={() => handleSaveCustomFormat(false)}
                >
                  <CheckCircle2 size={12} color={IDE.primary} />
                  <Text style={styles.primaryBtnText}>Save &amp; Probe Models</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.accentBtn, { flex: 1, justifyContent: 'center' }]}
                  onPress={() => handleSaveCustomFormat(true)}
                >
                  <Play size={12} color={IDE.accent} />
                  <Text style={styles.accentBtnText}>Save &amp; Test Chat</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondaryBtn} onPress={handleCopyFormatJson}>
                  <Copy size={12} color={IDE.text} />
                  <Text style={styles.secondaryBtnText}>Copy JSON</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.dangerBtn} onPress={handleResetCustomFormat}>
                  <Trash2 size={12} color="#f87171" />
                  <Text style={styles.dangerBtnText}>Clear / Reset</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      )}
      <WafChallengeModal
        visible={Boolean(activeWafModal)}
        challenge={activeWafModal?.challenge ?? null}
        onClose={() => setActiveWafModal(null)}
        onVerifiedRetry={async options => {
          const current = activeWafModal;
          if (!current) return;
          if (options?.alternateBaseUrl) {
            setProbeUrlInput(options.alternateBaseUrl);
            if (settings.selectedProvider === 'custom') {
              updateSettings({ customEndpoint: options.alternateBaseUrl });
            }
          }
          if (current.retryMode === 'chat') {
            await handleRunLiveChatTest(undefined, {
              forceDirectBrowser: Boolean(options?.useDirectBrowser),
            });
          } else {
            await onProbeModels(
              settings.selectedProvider,
              options?.alternateBaseUrl || probeUrlInput.trim() || defaultActiveUrl,
            );
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: IDE.bg,
    overflow: 'hidden',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: IDE.surface,
    gap: 8,
  },
  headerBarWarn: {
    backgroundColor: IDE.warning + '10',
  },
  headerBarCustomActive: {
    backgroundColor: IDE.accent + '10',
  },
  wafSolveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: IDE.primary,
    marginTop: 4,
  },
  wafSolveBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: IDE.text,
  },
  headerSub: {
    fontSize: 10,
    color: IDE.muted,
    marginTop: 1,
  },
  activeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: IDE.accent + '25',
    borderWidth: 1,
    borderColor: IDE.accent + '60',
  },
  activeBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: IDE.accent,
  },
  body: {
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  tabBtnActive: {
    backgroundColor: IDE.primary + '18',
    borderColor: IDE.primary,
  },
  tabText: {
    fontSize: 11,
    fontWeight: '600',
    color: IDE.muted,
  },
  tabTextActive: {
    color: IDE.primary,
    fontWeight: '700',
  },
  tabContent: {
    gap: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: IDE.text,
    marginTop: 8,
    marginBottom: 4,
  },
  labelNoMargin: {
    fontSize: 11,
    fontWeight: '700',
    color: IDE.text,
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: IDE.text,
    fontSize: 12,
  },
  codeArea: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: IDE.text,
    fontSize: 11,
    fontFamily: 'monospace',
    minHeight: 88,
    textAlignVertical: 'top',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: IDE.primary + '20',
    borderWidth: 1,
    borderColor: IDE.primary,
  },
  primaryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: IDE.primary,
  },
  accentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: IDE.accent + '18',
    borderWidth: 1,
    borderColor: IDE.accent + '70',
  },
  accentBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: IDE.accent,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  secondaryBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: IDE.text,
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#ef444418',
    borderWidth: 1,
    borderColor: '#ef444455',
  },
  dangerBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#f87171',
  },
  clearIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: IDE.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: IDE.primary + '80',
    backgroundColor: IDE.primary + '15',
  },
  smallOutlineBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: IDE.primary,
  },
  diagCard: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    gap: 5,
  },
  diagCardOk: {
    backgroundColor: IDE.accent + '10',
    borderColor: IDE.accent + '50',
  },
  diagCardErr: {
    backgroundColor: IDE.warning + '10',
    borderColor: IDE.warning + '60',
  },
  diagTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  diagTitle: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  monoLine: {
    fontSize: 10,
    color: IDE.muted,
    fontFamily: 'monospace',
  },
  replyBox: {
    backgroundColor: IDE.surface,
    borderRadius: 6,
    padding: 8,
    borderWidth: 1,
    borderColor: IDE.accent + '40',
  },
  replyLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: IDE.accent,
    marginBottom: 2,
  },
  replyText: {
    fontSize: 11,
    color: IDE.text,
  },
  hintText: {
    fontSize: 11,
    color: IDE.text,
    lineHeight: 16,
  },
  rawBox: {
    backgroundColor: IDE.surface,
    borderRadius: 6,
    padding: 8,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  rawLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: IDE.muted,
    marginBottom: 3,
  },
  rawText: {
    fontSize: 10,
    color: IDE.muted,
    fontFamily: 'monospace',
  },
  probeSection: {
    marginTop: 8,
    gap: 6,
  },
  hintBanner: {
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderWidth: 1,
  },
  hintBannerOk: {
    backgroundColor: IDE.accent + '14',
    borderColor: IDE.accent + '45',
  },
  hintBannerWarn: {
    backgroundColor: IDE.warning + '14',
    borderColor: IDE.warning + '50',
  },
  attemptRow: {
    backgroundColor: IDE.surface,
    borderRadius: 7,
    padding: 8,
    borderWidth: 1,
    borderColor: IDE.border,
    gap: 3,
  },
  attemptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  attemptMeta: {
    fontSize: 11,
    color: IDE.text,
    fontWeight: '600',
    flex: 1,
  },
  attemptErr: {
    fontSize: 10,
    color: IDE.warning,
    fontFamily: 'monospace',
  },
  emptyProbeText: {
    fontSize: 11,
    color: IDE.muted,
    fontStyle: 'italic',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  chipActive: {
    backgroundColor: IDE.primary + '20',
    borderColor: IDE.primary,
  },
  chipText: {
    fontSize: 10,
    fontWeight: '600',
    color: IDE.muted,
  },
  chipTextActive: {
    color: IDE.primary,
    fontWeight: '700',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    padding: 10,
    borderRadius: 8,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  toggleTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: IDE.text,
  },
  toggleSub: {
    fontSize: 10,
    color: IDE.muted,
    marginTop: 2,
  },
});

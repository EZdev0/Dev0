import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, Switch, Linking, Modal,
} from 'react-native';
import {
  Key, Eye, EyeOff, ChevronDown, ChevronUp, ExternalLink,
  Minus, Plus, Zap, Globe, Shield, ShieldAlert, RefreshCw, FlaskConical,
  Info, Check, Sparkles, Star, Copy, CircleCheck, Circle,
  Brain, FileText, Pencil, Trash2, X,
  Heart, LayoutDashboard } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { IDE } from '@/constants/colors';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import {
  PRODUCT_NAME,
  APP_VERSION_LABEL,
  FREE_PROVIDER_LABEL,
  getModelDisplayName,
  providerSupportsReasoningEffort,
  resolveAiAccessStatus,
} from '@/constants/branding';
import { maskKeyLast4 } from '@/utils/context-security';
import { useApp } from '@/providers/AppProvider';
import SponsorBanner from '@/components/SponsorBanner';
import LegalFooterLinks from '@/components/LegalFooterLinks';
import AdvancedProviderDiagnostics, {
  ModelDiscoveryDiagnostics,
} from '@/components/AdvancedProviderDiagnostics';
import DynamicProviderModal from '@/components/DynamicProviderModal';
import WafChallengeModal from '@/components/WafChallengeModal';
import LocalProviderQuickConnect from '@/components/LocalProviderQuickConnect';
import { extractAndNormalizeLocalOrTunnelUrl } from '@/utils/local-connect-helper';
import {
  AI_PROVIDERS,
  AIProtocolType,
  buildProviderKeyUpdate,
  CustomProviderFormat,
  DynamicProviderProfile,
  getProviderApiKey,
  PERSONAS,
  ReasoningEffort,
  ReasoningMode,
} from '@/types';
import {
  buildLocalEndpointGuidance,
  detectEndpointProtocol,
  isLocalEndpointUrl,
  LocalEndpointGuidance,
  resolveProviderChatUrl,
  resolveProviderModelsUrl,
  resolveRelativeProviderUrl,
} from '@/utils/url-safety';
import {
  deleteProviderProfileFromSettings,
  getEffectiveProviders,
  profileToCustomFormat,
  upsertProviderProfileInSettings,
} from '@/utils/provider-registry';
import {
  getWafClearanceForUrl,
  WafChallengeDescriptor,
} from '@/utils/waf-session';

const PROTOCOL_OPTIONS: { id: AIProtocolType; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto-Detect', hint: 'Auto-probes protocol & paths' },
  { id: 'openai-chat', label: 'OpenAI Chat', hint: '/v1/chat/completions' },
  { id: 'openai-responses', label: 'OpenAI Responses', hint: '/v1/responses' },
  { id: 'anthropic', label: 'Anthropic', hint: '/v1/messages (x-api-key)' },
  { id: 'gemini', label: 'Gemini Native', hint: '/v1beta/models' },
  { id: 'cohere', label: 'Cohere v2', hint: '/v2/chat' },
  { id: 'ollama', label: 'Ollama Native', hint: '/api/chat & /api/tags' },
  { id: 'custom-format', label: 'Custom Format', hint: 'Custom Script / JSON Adapter' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const {
    settings,
    updateSettings,
    freePoolState,
    setShowFreePoolModal,
    customSubAgents,
    setShowSubAgentStudioModal,
    setShowTutorialModal,
    setShowMasterConceptModal,
  } = useApp();

  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [providerModelsCache, setProviderModelsCache] = useState<
    Record<string, { endpoint: string; protocol: string; models: { id: string; name: string }[] }>
  >({});
  const [modelsFetchStatus, setModelsFetchStatus] = useState<{
    ok: boolean;
    count?: number;
    protocol?: string;
    message: string;
    wafChallenge?: WafChallengeDescriptor | null;
    localGuidance?: LocalEndpointGuidance | null;
  } | null>(null);
  const [lastDiscoveryDiagnostics, setLastDiscoveryDiagnostics] =
    useState<ModelDiscoveryDiagnostics | null>(null);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [showProviderPicker, setShowProviderPicker] = useState<boolean>(false);
  const [providerSearchQuery, setProviderSearchQuery] = useState<string>('');
  const [showModelPicker, setShowModelPicker] = useState<boolean>(false);
  const [modelSearchQuery, setModelSearchQuery] = useState<string>('');
  const [activeSection, setActiveSection] = useState<'main' | 'beta'>('main');
  const [settingsViewMode, setSettingsViewMode] = useState<'simple' | 'advanced'>('simple');
  const [settingsCategory, setSettingsCategory] = useState<
    'all' | 'ai' | 'providers' | 'agent' | 'editor' | 'advanced' | 'about'
  >('all');
  const [providerPickerTab, setProviderPickerTab] = useState<'free' | 'own'>('free');
  const [showPoolDiagnostics, setShowPoolDiagnostics] = useState<boolean>(false);
  const [showAutonomousConfirmModal, setShowAutonomousConfirmModal] = useState<boolean>(false);
  const [expandedProviderInfo, setExpandedProviderInfo] = useState<string | null>(null);
  const [backupKeysSearch, setBackupKeysSearch] = useState<string>('');
  const [backupKeysExpanded, setBackupKeysExpanded] = useState<boolean>(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [showDynamicProviderModal, setShowDynamicProviderModal] = useState<boolean>(false);
  const [editingProviderProfile, setEditingProviderProfile] = useState<DynamicProviderProfile | null>(null);
  const [pendingModelsWafChallenge, setPendingModelsWafChallenge] = useState<WafChallengeDescriptor | null>(null);
  const { contentMaxWidth, pagePadding, isTwoColumnLayout, isCompactLandscape } = useBreakpoint();
  const [remoteBrowserProbe, setRemoteBrowserProbe] = useState<{
    testing: boolean;
    ok?: boolean;
    message?: string;
  }>({ testing: false });

  const handleTestRemoteBrowser = useCallback(async () => {
    setRemoteBrowserProbe({ testing: true });
    try {
      const res = await fetch('/api/waf-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'capabilities',
          remoteBrowserUrl: settings.remoteBrowserUrl?.trim() || undefined,
          remoteBrowserApiKey: settings.remoteBrowserApiKey?.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.remoteBrowserAvailable) {
        setRemoteBrowserProbe({
          testing: false,
          ok: true,
          message: `Connected: ${data.remoteBrowserLabel || 'Steel Remote Browser'} ready for strict WAF challenges.`,
        });
      } else {
        setRemoteBrowserProbe({
          testing: false,
          ok: false,
          message:
            'No remote browser reachable. Built-in Live Captcha Frame (Method 1) remains active automatically with zero setup.',
        });
      }
    } catch {
      setRemoteBrowserProbe({
        testing: false,
        ok: false,
        message: 'Could not reach /api/waf-session to test remote browser capabilities.',
      });
    }
  }, [settings.remoteBrowserApiKey, settings.remoteBrowserUrl]);

  const effectiveProviders = useMemo(
    () => getEffectiveProviders(settings),
    [settings],
  );

  const renderYellowHighlightedText = useCallback(
    (text: string, query: string, baseStyle: any) => {
      const cleanQuery = query.trim();
      if (!cleanQuery) {
        return <Text style={baseStyle}>{text}</Text>;
      }
      const lowerText = text.toLowerCase();
      const lowerQuery = cleanQuery.toLowerCase();
      const idx = lowerText.indexOf(lowerQuery);
      if (idx === -1) {
        return <Text style={[baseStyle, { color: '#FACC15' }]}>{text}</Text>;
      }
      const before = text.slice(0, idx);
      const match = text.slice(idx, idx + cleanQuery.length);
      const after = text.slice(idx + cleanQuery.length);
      return (
        <Text style={baseStyle}>
          {before}
          <Text
            style={{
              color: '#FACC15',
              fontWeight: '900',
              backgroundColor: 'rgba(250, 204, 21, 0.18)',
            }}
          >
            {match}
          </Text>
          {after}
        </Text>
      );
    },
    [],
  );

  const builtInLocalPlaceholderIds = useMemo(
    () =>
      new Set(
        (AI_PROVIDERS.find(p => p.id === 'custom')?.models || []).map(m => m.id),
      ),
    [],
  );

  const isRemoteCustomEndpoint = useMemo(() => {
    const ep = (settings.customEndpoint || '').trim();
    return Boolean(ep) && !isLocalEndpointUrl(ep);
  }, [settings.customEndpoint]);

  const activeProviderConfig = useMemo(
    () =>
      effectiveProviders.find(p => p.id === settings.selectedProvider) ??
      effectiveProviders[0],
    [effectiveProviders, settings.selectedProvider],
  );

  const activeEndpointForProvider = useMemo(() => {
    if (settings.selectedProvider === 'custom') {
      return (settings.customEndpoint || '').trim();
    }
    return (activeProviderConfig.baseUrl || '').trim();
  }, [settings.selectedProvider, settings.customEndpoint, activeProviderConfig.baseUrl]);

  const activeProtocolForProvider = useMemo(() => {
    const explicit =
      settings.selectedProvider === 'custom'
        ? settings.customProtocol || 'auto'
        : activeProviderConfig.protocol || 'openai-chat';
    return detectEndpointProtocol(activeEndpointForProvider, explicit);
  }, [settings.selectedProvider, settings.customProtocol, activeProviderConfig.protocol, activeEndpointForProvider]);

  const currentProvider = useMemo(() => {
    const base = activeProviderConfig;
    const cached = providerModelsCache[base.id];
    const hasFreshModels =
      Boolean(cached) &&
      cached.models.length > 0 &&
      ((base.id !== 'custom' && base.id !== 'lmstudio' && base.id !== 'ollama') ||
        cached.endpoint === activeEndpointForProvider);

    if (base.id === 'custom') {
      if (hasFreshModels) {
        if (isRemoteCustomEndpoint) {
          return { ...base, models: cached.models };
        }
        const mergedMap = new Map<string, { id: string; name: string }>();
        for (const m of cached.models) mergedMap.set(m.id, m);
        for (const m of base.models) {
          if (!mergedMap.has(m.id)) mergedMap.set(m.id, m);
        }
        return { ...base, models: Array.from(mergedMap.values()) };
      }

      if (isRemoteCustomEndpoint) {
        const manualId = (settings.selectedModel || '').trim();
        const manualList =
          manualId && !builtInLocalPlaceholderIds.has(manualId)
            ? [{ id: manualId, name: manualId }]
            : [];
        return { ...base, models: manualList };
      }
      return base;
    }

    if (hasFreshModels) {
      // Show live models from the provider first, then append curated defaults if not duplicated
      const mergedMap = new Map<string, { id: string; name: string }>();
      for (const m of cached.models) mergedMap.set(m.id, m);
      for (const m of base.models) {
        if (!mergedMap.has(m.id)) mergedMap.set(m.id, m);
      }
      return { ...base, models: Array.from(mergedMap.values()) };
    }

    return base;
  }, [
    activeProviderConfig,
    activeEndpointForProvider,
    providerModelsCache,
    isRemoteCustomEndpoint,
    settings.selectedModel,
    builtInLocalPlaceholderIds,
  ]);

  const currentModel = useMemo(
    () =>
      currentProvider?.models?.find(m => m.id === settings.selectedModel) ??
      (settings.selectedModel ? { id: settings.selectedModel, name: settings.selectedModel } : currentProvider?.models?.[0]),
    [currentProvider, settings.selectedModel]
  );

  const filteredProviderModels = useMemo(() => {
    const allModels = currentProvider?.models ?? [];
    const q = modelSearchQuery.trim().toLowerCase();
    if (!q) return allModels;
    return allModels.filter(
      m => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
    );
  }, [currentProvider, modelSearchQuery]);

  const filteredProviders = useMemo(() => {
    const q = providerSearchQuery.trim().toLowerCase();
    if (!q) return effectiveProviders;
    return effectiveProviders.filter(
      p =>
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.protocol.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q),
    );
  }, [effectiveProviders, providerSearchQuery]);

  const refreshProviderModels = useCallback(
    async (
      providerIdOverride?: string,
      endpointOverride?: string,
      protocolOverride?: AIProtocolType,
      customFormatOverride?: CustomProviderFormat | null,
    ) => {
      const targetProviderId = providerIdOverride ?? settings.selectedProvider;
      const provConfig = effectiveProviders.find(p => p.id === targetProviderId);
      if (!provConfig || provConfig.supportsModelDiscovery === false) {
        setModelsFetchStatus(null);
        return;
      }

      const activeCustomFmt =
        customFormatOverride !== undefined
          ? customFormatOverride
          : targetProviderId === 'custom'
            ? settings.customFormat?.enabled
              ? settings.customFormat
              : null
            : profileToCustomFormat(provConfig);

      const providerBaseUrl =
        targetProviderId === 'custom'
          ? (settings.customEndpoint || '').trim()
          : (provConfig.baseUrl || '').trim();

      const rawEpCandidate = (
        endpointOverride ??
        (targetProviderId === 'custom'
          ? activeCustomFmt?.modelsUrl || settings.customEndpoint
          : provConfig.modelsUrl || provConfig.baseUrl) ??
        ''
      ).trim();

      const ep = resolveRelativeProviderUrl(providerBaseUrl, rawEpCandidate);

      if (!ep) {
        setModelsFetchStatus(null);
        return;
      }

      const explicitProtocol =
        protocolOverride ??
        (targetProviderId === 'custom' ? settings.customProtocol || 'auto' : provConfig.protocol);
      const resolvedProtocol = detectEndpointProtocol(
        ep,
        explicitProtocol === 'custom-format' ? 'auto' : explicitProtocol,
      );
      const apiKey = getProviderApiKey(settings, targetProviderId);
      const isLocal = isLocalEndpointUrl(ep);

      setIsLoadingModels(true);
      setModelsFetchStatus(null);

      const normalizeRawModels = (rawList: any[]): { id: string; name: string }[] => {
        const seen = new Set<string>();
        const out: { id: string; name: string }[] = [];
        for (const item of rawList) {
          const rawId = String(
            typeof item === 'string' ? item : (item?.id || item?.model || item?.name || ''),
          ).trim();
          const id = rawId.replace(/^models\//i, '');
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const name = String(
            typeof item === 'string'
              ? item
              : (item?.display_name || item?.displayName || item?.name || id),
          ).trim();
          out.push({ id, name });
        }
        return out.sort((a, b) => a.id.localeCompare(b.id));
      };

      try {
        let rawList: any[] = [];
        let errorMsg = '';
        let detectedProto = resolvedProtocol;
        let detectedWafChallenge: WafChallengeDescriptor | null = null;
        let detectedLocalGuidance: LocalEndpointGuidance | null = null;

        // For local Ollama / LM Studio / vLLM, analyze browser HTTPS / Mixed Content / CORS first
        if (isLocal) {
          const localGuidance = buildLocalEndpointGuidance(ep, { providerId: targetProviderId });

          // Browser blocks HTTP LAN IPs (e.g. http://192.168.x.x) from HTTPS pages (Netlify) as Mixed Active Content.
          // Do NOT fire a doomed mixed-content fetch or fall through to Netlify's cloud /api/models (which blocks private IPs).
          if (localGuidance.isMixedContentBlocked) {
            setModelsFetchStatus({
              ok: false,
              protocol: resolvedProtocol,
              wafChallenge: null,
              localGuidance,
              message: localGuidance.headline,
            });
            return;
          }

          const isLmStudioTarget = targetProviderId === 'lmstudio' || ep.includes(':1234');
          const localCandidates: { url: string; proto: string }[] =
            resolvedProtocol === 'ollama' && !isLmStudioTarget
              ? [
                  { url: resolveProviderModelsUrl(ep, 'ollama'), proto: 'ollama' },
                  { url: resolveProviderModelsUrl(ep, 'openai-chat'), proto: 'openai-chat' },
                ]
              : [
                  { url: resolveProviderModelsUrl(ep, resolvedProtocol), proto: resolvedProtocol },
                  ...(ep.includes(':11434') && !isLmStudioTarget
                    ? [{ url: resolveProviderModelsUrl(ep, 'ollama'), proto: 'ollama' }]
                    : []),
                ];

          for (const candidate of localCandidates) {
            if (rawList.length > 0) break;
            try {
              const directHeaders: Record<string, string> = { Accept: 'application/json' };
              if (apiKey && apiKey !== 'rork_builtin') {
                directHeaders.Authorization = `Bearer ${apiKey}`;
              }
              const directRes = await fetch(candidate.url, { method: 'GET', headers: directHeaders });
              if (directRes.ok) {
                const directJson = await directRes.json().catch(() => null);
                rawList = Array.isArray(directJson)
                  ? directJson
                  : Array.isArray(directJson?.data)
                    ? directJson.data
                    : Array.isArray(directJson?.models)
                      ? directJson.models
                      : [];
                if (rawList.length > 0) {
                  detectedProto = candidate.proto as typeof resolvedProtocol;
                }
              } else {
                errorMsg = `Local server returned HTTP ${directRes.status}`;
              }
            } catch {
              // Direct local browser fetch failed (server offline or CORS blocked)
            }
          }

          // When hosted on remote HTTPS (e.g. Netlify), never send private/localhost IPs to cloud /api/models
          if (rawList.length === 0 && localGuidance.isRemoteHttpsOrigin) {
            detectedLocalGuidance = localGuidance;
            setModelsFetchStatus({
              ok: false,
              protocol: detectedProto,
              wafChallenge: null,
              localGuidance,
              message: errorMsg ? `${localGuidance.headline} (${errorMsg})` : localGuidance.headline,
            });
            return;
          }
        }

        // Universal CORS-safe multi-protocol discovery & auto-probe via /api/models
        if (rawList.length === 0) {
          const wafClearanceCookie = getWafClearanceForUrl(ep);
          const proxyRes = await fetch('/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: ep,
              baseUrl: providerBaseUrl || undefined,
              apiKey: apiKey === 'rork_builtin' ? '' : apiKey,
              protocol: explicitProtocol,
              autoProbe: true,
              wafClearanceCookie: wafClearanceCookie || undefined,
              alternateBaseUrls: provConfig.alternateBaseUrls,
              customFormat:
                activeCustomFmt &&
                (explicitProtocol === 'custom-format' || targetProviderId === 'custom' || provConfig.isCustom)
                  ? activeCustomFmt
                  : undefined,
            }),
          });
          const data = await proxyRes.json().catch(() => ({ data: [] }));
          if (data?.diagnostics) {
            setLastDiscoveryDiagnostics(data.diagnostics as ModelDiscoveryDiagnostics);
          }
          const wafCandidate = (data?.wafChallenge || data?.diagnostics?.wafChallenge) as
            | WafChallengeDescriptor
            | undefined;
          if (wafCandidate?.isWafChallenge) {
            detectedWafChallenge = wafCandidate;
          }
          if (data?.protocol) {
            detectedProto = data.protocol;
          }
          if (Array.isArray(data?.data) && data.data.length > 0) {
            rawList = data.data;
          } else if (data?.error) {
            errorMsg = String(data.error);
          } else if (data?.warning) {
            errorMsg = String(data.warning);
          }
        }

        // Direct fallback for OpenRouter if static hosting lacks /api/models
        if (rawList.length === 0 && targetProviderId === 'openrouter') {
          try {
            const directOr = await fetch('https://openrouter.ai/api/v1/models');
            if (directOr.ok) {
              const orJson = await directOr.json().catch(() => ({ data: [] }));
              if (Array.isArray(orJson?.data)) rawList = orJson.data;
            }
          } catch {
            // ignore
          }
        }

        const normalized = normalizeRawModels(rawList);
        setProviderModelsCache(prev => ({
          ...prev,
          [targetProviderId]: {
            endpoint: providerBaseUrl || ep,
            protocol: detectedProto,
            models: normalized,
          },
        }));

        if (normalized.length > 0) {
          setModelsFetchStatus({
            ok: true,
            count: normalized.length,
            protocol: detectedProto,
            message: `Loaded ${normalized.length} live model${normalized.length === 1 ? '' : 's'} (${detectedProto})`,
            wafChallenge: null,
            localGuidance: null,
          });
          if (targetProviderId === settings.selectedProvider) {
            const currentSelected = (settings.selectedModel || '').trim();
            const shouldAutoSelect =
              !currentSelected ||
              (targetProviderId === 'custom' && !isLocal && builtInLocalPlaceholderIds.has(currentSelected));
            if (shouldAutoSelect) {
              updateSettings({ selectedModel: normalized[0].id });
            }
          }
        } else {
          setModelsFetchStatus({
            ok: false,
            protocol: detectedProto,
            wafChallenge: detectedWafChallenge,
            localGuidance:
              detectedLocalGuidance ||
              (isLocal ? buildLocalEndpointGuidance(ep, { providerId: targetProviderId }) : null),
            message:
              errorMsg ||
              'No live models returned. Verify your API key/endpoint or enter a Model ID manually.',
          });
        }
      } catch (e: any) {
        setModelsFetchStatus({
          ok: false,
          wafChallenge: null,
          message: e?.message || 'Could not fetch models from provider endpoint.',
        });
      } finally {
        setIsLoadingModels(false);
      }
    },
    [
      settings,
      effectiveProviders,
      builtInLocalPlaceholderIds,
      updateSettings,
    ],
  );

  const currentKeyValue = getProviderApiKey(settings, settings.selectedProvider);

  useEffect(() => {
    let active = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const provId = settings.selectedProvider;
    const provConfig = effectiveProviders.find(p => p.id === provId);
    if (!provConfig || provConfig.supportsModelDiscovery === false) {
      setModelsFetchStatus(null);
      return;
    }

    const canFetchWithoutKey =
      provId === 'openrouter' ||
      provId === 'ollama' ||
      provId === 'lmstudio' ||
      provConfig.authType === 'none' ||
      (provId === 'custom' && Boolean(settings.customEndpoint?.trim())) ||
      Boolean(provConfig.isCustom && provConfig.baseUrl && isLocalEndpointUrl(provConfig.baseUrl));
    const hasKeyForDiscovery = Boolean(currentKeyValue && currentKeyValue !== 'rork_builtin');

    if (canFetchWithoutKey || hasKeyForDiscovery) {
      debounceTimer = setTimeout(() => {
        if (active) {
          refreshProviderModels(provId);
        }
      }, 650);
    } else {
      setModelsFetchStatus(null);
    }

    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [
    settings.selectedProvider,
    settings.customEndpoint,
    settings.customProtocol,
    settings.localProviderUrls,
    effectiveProviders,
    currentKeyValue,
    refreshProviderModels,
  ]);

  const toggleKeyVisibility = useCallback((key: string) => {
    setShowKeys(prev => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleProviderChange = useCallback((providerId: string) => {
    const provider = effectiveProviders.find(p => p.id === providerId);
    if (provider) {
      const nextModel =
        provider.models && provider.models.length > 0
          ? provider.models[0].id
          : settings.selectedModel || '';
      updateSettings({
        selectedProvider: providerId,
        selectedModel: nextModel,
      });
    }
    setModelSearchQuery('');
    setModelsFetchStatus(null);
    setShowProviderPicker(false);
  }, [effectiveProviders, settings.selectedModel, updateSettings]);

  const handleSaveDynamicProfiles = useCallback(
    (
      profiles: DynamicProviderProfile[],
      options?: { detectedApiKey?: string; selectFirst?: boolean },
    ) => {
      if (!profiles.length) return;
      let workingSettings = { ...settings };
      let firstSaved: DynamicProviderProfile | null = null;

      for (const draft of profiles) {
        const { settingsPatch, profile } = upsertProviderProfileInSettings(workingSettings, draft);
        workingSettings = { ...workingSettings, ...settingsPatch };
        if (!firstSaved) firstSaved = profile;
      }

      if (firstSaved && options?.detectedApiKey) {
        const keyPatch = buildProviderKeyUpdate(
          workingSettings,
          firstSaved.id,
          options.detectedApiKey,
        );
        workingSettings = { ...workingSettings, ...keyPatch };
      }

      if (firstSaved && options?.selectFirst !== false) {
        workingSettings = {
          ...workingSettings,
          selectedProvider: firstSaved.id,
          selectedModel:
            firstSaved.models?.[0]?.id ||
            workingSettings.selectedModel ||
            '',
        };
      }

      updateSettings({
        customProviders: workingSettings.customProviders,
        disabledBuiltInProviderIds: workingSettings.disabledBuiltInProviderIds,
        providerKeys: workingSettings.providerKeys,
        selectedProvider: workingSettings.selectedProvider,
        selectedModel: workingSettings.selectedModel,
      });

      setShowDynamicProviderModal(false);
      setEditingProviderProfile(null);
      setCopyFeedback(
        profiles.length === 1
          ? `Saved provider "${firstSaved?.name || 'Custom'}".`
          : `Imported ${profiles.length} providers into registry.`,
      );
      setTimeout(() => setCopyFeedback(null), 2800);

      if (firstSaved?.baseUrl) {
        setTimeout(() => {
          refreshProviderModels(
            firstSaved!.id,
            firstSaved!.modelsUrl || firstSaved!.baseUrl,
            firstSaved!.protocol,
            profileToCustomFormat(firstSaved!),
          );
        }, 180);
      }
    },
    [settings, updateSettings, refreshProviderModels],
  );

  const handleDeleteProviderProfile = useCallback(
    (providerId: string, providerName: string) => {
      const patch = deleteProviderProfileFromSettings(settings, providerId);
      if (Object.keys(patch).length > 0) {
        updateSettings(patch);
        setCopyFeedback(`Removed "${providerName}" from provider list.`);
        setTimeout(() => setCopyFeedback(null), 2600);
      }
    },
    [settings, updateSettings],
  );

  const handleModelChange = useCallback((modelId: string) => {
    updateSettings({ selectedModel: modelId });
    setShowModelPicker(false);
  }, [updateSettings]);

  const handleCopyEndpoint = useCallback(async (text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      setCopyFeedback('Copied to clipboard.');
      setTimeout(() => setCopyFeedback(null), 2400);
    } catch {
      // ignore
    }
  }, []);

  const openSafeExternalUrl = useCallback((rawUrl?: string) => {
    const clean = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(clean)) return;
    Linking.openURL(clean).catch(() => {});
  }, []);

  const renderLocalGuidanceCard = useCallback(
    (guidance: LocalEndpointGuidance) => (
      <View
        style={{
          backgroundColor: IDE.bg,
          borderWidth: 1,
          borderColor: IDE.border,
          borderRadius: 8,
          padding: 10,
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 11, color: IDE.text, lineHeight: 16 }}>
          {guidance.explanation}
        </Text>
        <View style={{ gap: 6 }}>
          {guidance.quickCommands.map((cmd) => (
            <View
              key={`${cmd.label}-${cmd.command}`}
              style={{
                backgroundColor: IDE.surface,
                borderWidth: 1,
                borderColor: IDE.border,
                borderRadius: 7,
                padding: 8,
                gap: 4,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: IDE.primary, flex: 1 }}>
                  {cmd.label}
                </Text>
                <TouchableOpacity
                  onPress={() => handleCopyEndpoint(cmd.command)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: IDE.primary + '20',
                    borderWidth: 1,
                    borderColor: IDE.primary + '60',
                  }}
                  activeOpacity={0.75}
                >
                  <Copy size={10} color={IDE.primary} />
                  <Text style={{ fontSize: 10, fontWeight: '700', color: IDE.primary }}>Copy</Text>
                </TouchableOpacity>
              </View>
              <Text
                selectable
                style={{
                  fontSize: 11,
                  fontFamily: 'monospace',
                  color: '#FACC15',
                }}
              >
                {cmd.command}
              </Text>
            </View>
          ))}
        </View>
      </View>
    ),
    [handleCopyEndpoint],
  );

  const needsApiKey = settings.selectedProvider !== 'rork';

  const configuredProviderCount = useMemo(() => {
    let count = 1; // Studio AI Free
    for (const p of effectiveProviders) {
      if (p.id === 'rork') continue;
      if (p.id === 'custom') {
        if (settings.customEndpoint?.trim()) count++;
      } else if (p.id === 'ollama' || p.id === 'lmstudio') {
        continue;
      } else if (p.isCustom && (p.authType === 'none' || Boolean(p.baseUrl))) {
        count++;
      } else if (getProviderApiKey(settings, p.id)) {
        count++;
      }
    }
    return count;
  }, [effectiveProviders, settings]);

  const aiAccessStatus = useMemo(() => {
    const isLocal =
      settings.selectedProvider === 'lmstudio' ||
      settings.selectedProvider === 'ollama' ||
      Boolean(currentProvider?.baseUrl && isLocalEndpointUrl(currentProvider.baseUrl));
    const hasPersonalKey = Boolean(currentKeyValue && currentKeyValue.trim().length > 0);
    const hasCustomKeyOrLocalReady =
      isLocal || hasPersonalKey || Boolean(settings.selectedProvider === 'custom' && settings.customEndpoint?.trim());
    const providerUnavailable = settings.selectedProvider !== 'rork' && !hasCustomKeyOrLocalReady;

    return resolveAiAccessStatus({
      isLoading: false,
      selectedProvider: settings.selectedProvider,
      providerDisplayName: currentProvider?.name,
      hasCustomKeyOrLocalReady,
      isAuthenticated: Boolean(freePoolState.isAuthenticatedGoogle),
      providerUnavailable,
    });
  }, [
    settings.selectedProvider,
    settings.customEndpoint,
    currentProvider,
    currentKeyValue,
    freePoolState.isAuthenticatedGoogle,
  ]);

  const supportsReasoningEffort = useMemo(
    () => providerSupportsReasoningEffort(settings.selectedProvider),
    [settings.selectedProvider],
  );

  const showSectionAi =
    activeSection === 'main' && (settingsCategory === 'all' || settingsCategory === 'ai');
  const showSectionProviders =
    activeSection === 'main' &&
    (settingsCategory === 'providers' ||
      (settingsCategory === 'all' && settingsViewMode === 'advanced'));
  const showSectionAgent =
    activeSection === 'main' && (settingsCategory === 'all' || settingsCategory === 'agent');
  const showSectionEditor =
    activeSection === 'main' && (settingsCategory === 'all' || settingsCategory === 'editor');
  const showSectionAbout =
    activeSection === 'main' && (settingsCategory === 'all' || settingsCategory === 'about');

  const tabFilteredProviders = useMemo(() => {
    if (providerSearchQuery.trim()) return filteredProviders;
    if (providerPickerTab === 'free') {
      return filteredProviders.filter((p) => Boolean(p.free));
    }
    return filteredProviders.filter((p) => !p.free);
  }, [filteredProviders, providerPickerTab, providerSearchQuery]);

  const statusAccentColor =
    aiAccessStatus.tone === 'ok'
      ? IDE.accent
      : aiAccessStatus.tone === 'warning'
        ? IDE.warning
        : aiAccessStatus.tone === 'error'
          ? IDE.danger
          : IDE.primary;

  return (
    <View style={{ flex: 1, backgroundColor: IDE.bg }}>
      <Head>
        <title>Settings · {PRODUCT_NAME}</title>
        <meta
          name="description"
          content="Configure AI providers, local LM Studio and Ollama connections, Agent Behaviour, and Editor preferences in EZdev."
        />
      </Head>
      {copyFeedback ? (
        <View
          style={{
            marginHorizontal: 16,
            marginTop: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 8,
            backgroundColor: IDE.accent + '20',
            borderWidth: 1,
            borderColor: IDE.accent + '60',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Check size={14} color={IDE.accent} />
          <Text style={{ fontSize: 12, fontWeight: '600', color: IDE.accent }}>
            {copyFeedback}
          </Text>
        </View>
      ) : null}
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: pagePadding,
            paddingTop: isCompactLandscape ? 10 : 14,
            paddingBottom: isCompactLandscape ? 48 : 80,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
      <View
        style={{
          width: '100%',
          maxWidth: contentMaxWidth ?? 1080,
          alignSelf: 'center',
        }}
      >
      {/* Compact Toolbar: Mode Summary + Simple / Advanced Switch */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: isCompactLandscape ? 8 : 12,
        }}
      >
        <Text style={{ fontSize: 12, color: IDE.muted, flex: 1, minWidth: 160 }}>
          {settingsViewMode === 'simple'
            ? 'Essential workspace & AI settings'
            : 'All providers, live diagnostics & beta controls'}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: IDE.surface,
            borderWidth: 1,
            borderColor: IDE.border,
            borderRadius: 10,
            padding: 3,
            gap: 4,
          }}
        >
          <TouchableOpacity
            onPress={() => {
              setSettingsViewMode('simple');
              if (activeSection === 'beta' || settingsCategory === 'advanced') {
                setActiveSection('main');
                setSettingsCategory('all');
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Simple settings view"
            style={{
              minHeight: 34,
              paddingHorizontal: 12,
              borderRadius: 7,
              justifyContent: 'center',
              alignItems: 'center',
              backgroundColor: settingsViewMode === 'simple' ? IDE.primary : 'transparent',
            }}
            activeOpacity={0.8}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: settingsViewMode === 'simple' ? '#FFFFFF' : IDE.textSecondary,
              }}
            >
              Simple
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSettingsViewMode('advanced')}
            accessibilityRole="button"
            accessibilityLabel="Advanced settings view"
            style={{
              minHeight: 34,
              paddingHorizontal: 12,
              borderRadius: 7,
              justifyContent: 'center',
              alignItems: 'center',
              backgroundColor: settingsViewMode === 'advanced' ? IDE.primary : 'transparent',
            }}
            activeOpacity={0.8}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: settingsViewMode === 'advanced' ? '#FFFFFF' : IDE.textSecondary,
              }}
            >
              Advanced
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Single-line Horizontal Category Tabs (zero horizontal page overflow on 320px) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginBottom: isCompactLandscape ? 10 : 16 }}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      >
        {(
          [
            { id: 'all', label: 'All', mode: 'main' as const },
            { id: 'ai', label: 'AI & Provider', mode: 'main' as const },
            { id: 'providers', label: 'Backup Keys', mode: 'main' as const },
            { id: 'agent', label: 'Agent', mode: 'main' as const },
            { id: 'editor', label: 'Editor', mode: 'main' as const },
            { id: 'advanced', label: 'Beta & Tools', mode: 'beta' as const },
            { id: 'about', label: 'About', mode: 'main' as const },
          ] as const
        ).map((tab) => {
          const isActive =
            tab.mode === 'beta'
              ? activeSection === 'beta'
              : activeSection === 'main' && settingsCategory === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              style={[
                styles.sectionTab,
                isActive && styles.sectionTabActive,
                { minHeight: isCompactLandscape ? 36 : 40 },
              ]}
              onPress={() => {
                if (tab.mode === 'beta') {
                  setSettingsViewMode('advanced');
                  setActiveSection('beta');
                  setSettingsCategory('advanced');
                } else {
                  setActiveSection('main');
                  setSettingsCategory(tab.id);
                }
              }}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              activeOpacity={0.75}
            >
              {tab.id === 'advanced' && (
                <FlaskConical size={13} color={isActive ? IDE.warning : IDE.muted} />
              )}
              <Text
                style={[
                  styles.sectionTabText,
                  isActive && (tab.id === 'advanced' ? styles.sectionTabTextBeta : styles.sectionTabTextActive),
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {activeSection === 'main' ? (
        <>
          {showSectionAi && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>AI PROVIDER &amp; ACCESS</Text>
              <Text style={{ fontSize: 11, color: IDE.muted }}>
                {configuredProviderCount} configured
              </Text>
            </View>

            {/* Responsive 2-column container on Landscape / Tablet / Desktop */}
            <View
              style={{
                flexDirection: isTwoColumnLayout ? 'row' : 'column',
                gap: 12,
                alignItems: isTwoColumnLayout ? 'stretch' : 'stretch',
                marginBottom: 12,
              }}
            >
            {/* Canonical 8-State AI Access Card */}
            <View
              style={{
                flex: isTwoColumnLayout ? 1 : undefined,
                backgroundColor: IDE.surface,
                borderWidth: 1,
                borderColor: statusAccentColor + '55',
                borderRadius: 12,
                padding: 14,
                gap: 10,
                justifyContent: 'space-between',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    backgroundColor: statusAccentColor + '22',
                    borderWidth: 1,
                    borderColor: statusAccentColor + '50',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Sparkles size={18} color={statusAccentColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: IDE.text }}>
                    {aiAccessStatus.headline}
                  </Text>
                  <Text style={{ fontSize: 12, color: IDE.textSecondary, marginTop: 3, lineHeight: 17 }}>
                    {aiAccessStatus.explanation}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => setShowFreePoolModal(true)}
                  accessibilityRole="button"
                  accessibilityLabel={aiAccessStatus.ctaLabel}
                  style={{
                    minHeight: 40,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 8,
                    backgroundColor: IDE.primary,
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                    {aiAccessStatus.ctaLabel}
                  </Text>
                </TouchableOpacity>

                {settingsViewMode === 'advanced' && (
                  <TouchableOpacity
                    onPress={() => setShowPoolDiagnostics((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityLabel="Toggle advanced pool diagnostics"
                    style={{
                      minHeight: 40,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 8,
                      backgroundColor: IDE.bg,
                      borderWidth: 1,
                      borderColor: IDE.border,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                    }}
                    activeOpacity={0.75}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: IDE.textSecondary }}>
                      Pool Stats
                    </Text>
                    {showPoolDiagnostics ? (
                      <ChevronUp size={13} color={IDE.muted} />
                    ) : (
                      <ChevronDown size={13} color={IDE.muted} />
                    )}
                  </TouchableOpacity>
                )}
              </View>

              {settingsViewMode === 'advanced' && showPoolDiagnostics && (
                <View
                  style={{
                    backgroundColor: IDE.bg,
                    borderWidth: 1,
                    borderColor: IDE.border,
                    borderRadius: 8,
                    padding: 10,
                    gap: 4,
                  }}
                >
                  <Text style={{ fontSize: 11, color: IDE.textSecondary, fontFamily: 'monospace' }}>
                    Access State: {aiAccessStatus.kind} · Configured Providers: {configuredProviderCount}
                  </Text>
                  <Text style={{ fontSize: 11, color: IDE.muted, fontFamily: 'monospace' }}>
                    Shared Pool: {freePoolState.sharedKeys.length} masked pool keys · {freePoolState.sessionTokens.total.toLocaleString()} session tokens
                  </Text>
                </View>
              )}
            </View>

            <View style={[styles.activeProviderCard, isTwoColumnLayout && { flex: 1.35 }]}>
              <View style={styles.activeProviderTop}>
                <View style={[styles.providerIconLarge, currentProvider?.free ? styles.providerIconFree : styles.providerIconPaid]}>
                  {currentProvider?.free ? <Sparkles size={18} color="#fff" /> : <Globe size={18} color="#fff" />}
                </View>
                <View style={styles.activeProviderInfo}>
                  <View style={styles.providerNameRow}>
                    <Text style={styles.activeProviderName}>{currentProvider?.name ?? FREE_PROVIDER_LABEL}</Text>
                  </View>
                  <Text style={styles.activeProviderModel}>
                    {getModelDisplayName(
                      currentModel?.id ?? settings.selectedModel,
                      currentModel?.name,
                    )}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    {activeProviderConfig.pricing && (
                      <View style={[
                        styles.pricingBadge,
                        currentProvider?.free ? styles.pricingBadgeFree : styles.pricingBadgePaid,
                      ]}>
                        <Text style={[
                          styles.pricingBadgeText,
                          currentProvider?.free ? styles.pricingTextFree : styles.pricingTextPaid,
                        ]}>
                          {activeProviderConfig.pricing}
                        </Text>
                      </View>
                    )}
                    {settingsViewMode === 'advanced' && (
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 6,
                          backgroundColor: IDE.primary + '1A',
                          borderWidth: 1,
                          borderColor: IDE.primary + '40',
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '700', color: IDE.primary }}>
                          Protocol: {activeProtocolForProvider}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              </View>

              {!needsApiKey && (
                <View style={styles.freeNotice}>
                  <CircleCheck size={14} color={IDE.accent} />
                  <Text style={styles.freeNoticeText}>
                    Built-in {FREE_PROVIDER_LABEL} — free within shared usage limits, no API key required.
                  </Text>
                </View>
              )}

              {needsApiKey && (
                <View style={styles.keySection}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <Shield size={12} color={IDE.primary} />
                    <Text style={{ fontSize: 11, color: IDE.textSecondary, flex: 1 }}>
                      API keys are stored only in this browser and sent directly to the chosen provider.
                    </Text>
                  </View>
                  <View style={styles.keyInputRow}>
                    <Key size={14} color={IDE.muted} />
                    <TextInput
                      style={styles.keyInput}
                      value={currentKeyValue}
                      onChangeText={(v) => {
                        updateSettings(buildProviderKeyUpdate(settings, settings.selectedProvider, v));
                      }}
                      placeholder={activeProviderConfig.keyPlaceholder || 'API Key'}
                      placeholderTextColor={IDE.muted}
                      secureTextEntry={!showKeys[settings.selectedProvider]}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity
                      onPress={() => toggleKeyVisibility(settings.selectedProvider)}
                      style={styles.eyeBtn}
                      accessibilityRole="button"
                      accessibilityLabel={showKeys[settings.selectedProvider] ? 'Hide API key' : 'Show API key'}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      {showKeys[settings.selectedProvider] ? (
                        <EyeOff size={16} color={IDE.muted} />
                      ) : (
                        <Eye size={16} color={IDE.muted} />
                      )}
                    </TouchableOpacity>
                  </View>
                  <View style={styles.keyActions}>
                    {currentKeyValue ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <View style={styles.keyConfigured}>
                          <CircleCheck size={12} color={IDE.accent} />
                          <Text style={styles.keyConfiguredText}>
                            Saved ({maskKeyLast4(currentKeyValue)})
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            updateSettings(buildProviderKeyUpdate(settings, settings.selectedProvider, ''));
                            setCopyFeedback('API key removed from this browser.');
                            setTimeout(() => setCopyFeedback(null), 2400);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Remove saved API key"
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            minHeight: 34,
                            paddingHorizontal: 8,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: IDE.danger + '55',
                            backgroundColor: IDE.danger + '14',
                          }}
                          activeOpacity={0.75}
                        >
                          <Trash2 size={11} color={IDE.danger} />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.danger }}>
                            Remove Key
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : settings.selectedProvider === 'ollama' || settings.selectedProvider === 'lmstudio' ? (
                      <View style={styles.keyConfigured}>
                        <CircleCheck size={12} color={IDE.accent} />
                        <Text style={styles.keyConfiguredText}>Local Provider (Key Optional)</Text>
                      </View>
                    ) : (
                      <View style={styles.keyMissing}>
                        <Circle size={12} color={IDE.muted} />
                        <Text style={styles.keyMissingText}>Not configured</Text>
                      </View>
                    )}

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {activeProviderConfig.supportsModelDiscovery !== false && settings.selectedProvider !== 'custom' && (
                        <TouchableOpacity
                          onPress={() => refreshProviderModels(settings.selectedProvider)}
                          disabled={isLoadingModels}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 9,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: IDE.primary + '1A',
                            borderWidth: 1,
                            borderColor: IDE.primary + '60',
                            opacity: isLoadingModels ? 0.6 : 1,
                          }}
                          activeOpacity={0.7}
                        >
                          <RefreshCw size={10} color={IDE.primary} />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.primary }}>
                            {isLoadingModels ? 'Loading...' : 'Fetch Models'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {activeProviderConfig.docsUrl && (
                        <TouchableOpacity
                          style={styles.getKeyBtn}
                          onPress={() => openSafeExternalUrl(activeProviderConfig.docsUrl)}
                          activeOpacity={0.7}
                        >
                          <ExternalLink size={11} color={IDE.primary} />
                          <Text style={styles.getKeyBtnText}>
                            {settings.selectedProvider === 'lmstudio' || settings.selectedProvider === 'ollama'
                              ? 'Docs'
                              : 'Get Key'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </View>
              )}

              {(settings.selectedProvider === 'lmstudio' || settings.selectedProvider === 'ollama') && (
                <View style={styles.customSection}>
                  <Text style={styles.fieldLabel}>
                    Local / HTTPS Tunnel Endpoint URL ({settings.selectedProvider === 'lmstudio' ? 'LM Studio' : 'Ollama'})
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                    <TextInput
                      style={[styles.inputField, { flex: 1 }]}
                      value={
                        settings.localProviderUrls?.[settings.selectedProvider] ??
                        (settings.selectedProvider === 'lmstudio'
                          ? 'http://localhost:1234/v1'
                          : 'http://localhost:11434')
                      }
                      onChangeText={(v) => {
                        const engine = settings.selectedProvider as 'lmstudio' | 'ollama';
                        const shouldSmartExtract =
                          v.includes('\n') ||
                          v.includes('|') ||
                          v.includes('trycloudflare.com') ||
                          v.includes('.ts.net') ||
                          v.includes('ngrok');
                        const extracted = shouldSmartExtract
                          ? extractAndNormalizeLocalOrTunnelUrl(v, engine)
                          : null;
                        const finalValue = extracted && extracted.url ? extracted.url : v;
                        const nextMap = {
                          ...(settings.localProviderUrls || {}),
                          [engine]: finalValue,
                        };
                        updateSettings({ localProviderUrls: nextMap });
                        if (extracted && extracted.url && extracted.mode === 'https-tunnel') {
                          refreshProviderModels(engine, extracted.url);
                        }
                      }}
                      onBlur={() => {
                        const engine = settings.selectedProvider as 'lmstudio' | 'ollama';
                        const rawVal = settings.localProviderUrls?.[engine] || '';
                        if (!rawVal.trim()) return;
                        const extracted = extractAndNormalizeLocalOrTunnelUrl(rawVal, engine);
                        if (extracted.url && extracted.url !== rawVal) {
                          updateSettings({
                            localProviderUrls: {
                              ...(settings.localProviderUrls || {}),
                              [engine]: extracted.url,
                            },
                          });
                        }
                      }}
                      placeholder={
                        settings.selectedProvider === 'lmstudio'
                          ? 'http://localhost:1234/v1 or paste cloudflared URL'
                          : 'http://localhost:11434 or paste cloudflared URL'
                      }
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity
                      onPress={() => {
                        const defaultUrl =
                          settings.selectedProvider === 'lmstudio'
                            ? 'http://localhost:1234/v1'
                            : 'http://localhost:11434';
                        const nextMap = { ...(settings.localProviderUrls || {}) };
                        delete nextMap[settings.selectedProvider];
                        updateSettings({ localProviderUrls: nextMap });
                        refreshProviderModels(settings.selectedProvider, defaultUrl);
                      }}
                      style={{
                        paddingHorizontal: 9,
                        paddingVertical: 10,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: IDE.border,
                        backgroundColor: IDE.bg,
                      }}
                      activeOpacity={0.75}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.muted }}>Reset</Text>
                    </TouchableOpacity>
                  </View>

                  <View
                    style={{
                      backgroundColor: IDE.bg,
                      borderWidth: 1,
                      borderColor: IDE.border,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      gap: 3,
                    }}
                  >
                    <Text style={{ fontSize: 10, color: IDE.muted, fontFamily: 'monospace' }} numberOfLines={1}>
                      Chat: POST {resolveProviderChatUrl(activeEndpointForProvider, activeProtocolForProvider, settings.selectedModel)}
                    </Text>
                    <Text style={{ fontSize: 10, color: IDE.muted, fontFamily: 'monospace' }} numberOfLines={1}>
                      Models: GET {resolveProviderModelsUrl(activeEndpointForProvider, activeProtocolForProvider)}
                    </Text>
                    <Text style={{ fontSize: 10, color: IDE.accent }}>
                      {isLocalEndpointUrl(activeEndpointForProvider)
                        ? 'Direct Localhost Mode · Talks directly from your browser to your PC'
                        : 'HTTPS Tunnel Mode · Works from Netlify on any desktop, phone, or tablet'}
                    </Text>
                  </View>

                  <LocalProviderQuickConnect
                    engine={settings.selectedProvider as 'lmstudio' | 'ollama'}
                    currentUrl={activeEndpointForProvider}
                    onApplyUrl={(normalizedUrl, shouldFetch) => {
                      const engine = settings.selectedProvider as 'lmstudio' | 'ollama';
                      updateSettings({
                        localProviderUrls: {
                          ...(settings.localProviderUrls || {}),
                          [engine]: normalizedUrl,
                        },
                      });
                      if (shouldFetch) {
                        refreshProviderModels(engine, normalizedUrl);
                      }
                    }}
                  />
                </View>
              )}

              {settings.selectedProvider !== 'custom' && modelsFetchStatus && (
                <View
                  style={{
                    backgroundColor: modelsFetchStatus.ok ? IDE.accent + '18' : IDE.warning + '18',
                    borderWidth: 1,
                    borderColor: modelsFetchStatus.ok ? IDE.accent + '50' : IDE.warning + '60',
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    marginHorizontal: 12,
                    marginBottom: 12,
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '600',
                      color: modelsFetchStatus.ok ? IDE.accent : IDE.warning,
                    }}
                  >
                    {modelsFetchStatus.ok ? '✓ ' : '⚠ '}
                    {modelsFetchStatus.message}
                  </Text>
                  {modelsFetchStatus.localGuidance &&
                    renderLocalGuidanceCard(modelsFetchStatus.localGuidance)}
                  {Boolean(modelsFetchStatus.wafChallenge?.isWafChallenge) && (
                    <TouchableOpacity
                      onPress={() => setPendingModelsWafChallenge(modelsFetchStatus.wafChallenge || null)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        minHeight: 40,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        backgroundColor: IDE.warning,
                      }}
                      activeOpacity={0.8}
                    >
                      <ShieldAlert size={14} color="#000" />
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#000' }}>
                        Solve Captcha / Verify &amp; Retry
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {settings.selectedProvider === 'custom' && (
                <View style={styles.customSection}>
                  <Text style={styles.fieldLabel}>Protocol Type (All Protocols Supported)</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    {PROTOCOL_OPTIONS.map((proto) => {
                      const active = (settings.customProtocol || 'auto') === proto.id;
                      return (
                        <TouchableOpacity
                          key={proto.id}
                          onPress={() => {
                            updateSettings({ customProtocol: proto.id });
                            if (settings.customEndpoint?.trim()) {
                              refreshProviderModels('custom', settings.customEndpoint, proto.id);
                            }
                          }}
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 6,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: active ? IDE.primary : IDE.border,
                            backgroundColor: active ? IDE.primary + '22' : IDE.bg,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: active ? IDE.primary : IDE.text,
                            }}
                          >
                            {proto.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <Text style={styles.fieldLabel}>Quick Endpoint Presets</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                    {[
                      {
                        label: 'LM Studio (1234)',
                        endpoint: 'http://localhost:1234/v1',
                        protocol: 'openai-chat' as AIProtocolType,
                        model: 'lmstudio-local',
                      },
                      {
                        label: 'Ollama Native (11434)',
                        endpoint: 'http://localhost:11434',
                        protocol: 'ollama' as AIProtocolType,
                        model: 'qwen2.5-coder:7b',
                      },
                      {
                        label: 'vLLM / Local (8000)',
                        endpoint: 'http://localhost:8000/v1',
                        protocol: 'openai-chat' as AIProtocolType,
                        model: 'local-model',
                      },
                      {
                        label: 'OpenAI Responses',
                        endpoint: 'https://api.openai.com/v1/responses',
                        protocol: 'openai-responses' as AIProtocolType,
                        model: 'gpt-4.1',
                      },
                      {
                        label: 'Anthropic Relay',
                        endpoint: 'https://api.anthropic.com/v1',
                        protocol: 'anthropic' as AIProtocolType,
                        model: 'claude-sonnet-4-20250514',
                      },
                    ].map((preset) => {
                      const activePreset = settings.customEndpoint === preset.endpoint;
                      return (
                        <TouchableOpacity
                          key={preset.label}
                          onPress={() => {
                            updateSettings({
                              customEndpoint: preset.endpoint,
                              customProtocol: preset.protocol,
                              selectedModel: preset.model,
                            });
                            refreshProviderModels('custom', preset.endpoint, preset.protocol);
                          }}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: activePreset ? '#FACC15' : IDE.border,
                            backgroundColor: activePreset ? 'rgba(250, 204, 21, 0.14)' : IDE.bg,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: activePreset ? '#FACC15' : IDE.text,
                            }}
                          >
                            {preset.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <Text style={styles.fieldLabel}>Endpoint URL (Any OpenAI / Anthropic / Gemini / Cohere / Ollama API)</Text>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                    <TextInput
                      style={[styles.inputField, { flex: 1 }]}
                      value={settings.customEndpoint}
                      onChangeText={(v) => updateSettings({ customEndpoint: v })}
                      placeholder="https://api.example.com/v1 or http://localhost:11434"
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    {Boolean(settings.customEndpoint) && (
                      <TouchableOpacity
                        onPress={() => updateSettings({ customEndpoint: '' })}
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: IDE.border,
                          backgroundColor: IDE.bg,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        accessibilityLabel="Clear endpoint URL"
                      >
                        <X size={14} color={IDE.muted} />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      onPress={() => refreshProviderModels('custom', settings.customEndpoint, settings.customProtocol || 'auto')}
                      disabled={isLoadingModels}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 5,
                        paddingHorizontal: 11,
                        paddingVertical: 10,
                        borderRadius: 8,
                        backgroundColor: IDE.primary + '20',
                        borderWidth: 1,
                        borderColor: IDE.primary,
                        opacity: isLoadingModels ? 0.6 : 1,
                      }}
                    >
                      <RefreshCw size={12} color={IDE.primary} />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.primary }}>
                        {isLoadingModels ? 'Loading...' : 'Fetch Models'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {Boolean(settings.customEndpoint?.trim()) && (
                    <View
                      style={{
                        backgroundColor: IDE.bg,
                        borderWidth: 1,
                        borderColor: IDE.border,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        marginBottom: 8,
                        gap: 3,
                      }}
                    >
                      <Text style={{ fontSize: 10, color: IDE.muted, fontFamily: 'monospace' }} numberOfLines={1}>
                        Chat: POST {resolveProviderChatUrl(settings.customEndpoint, activeProtocolForProvider, settings.selectedModel)}
                      </Text>
                      <Text style={{ fontSize: 10, color: IDE.muted, fontFamily: 'monospace' }} numberOfLines={1}>
                        Models: GET {resolveProviderModelsUrl(settings.customEndpoint, activeProtocolForProvider)}
                      </Text>
                      <Text style={{ fontSize: 10, color: IDE.accent }}>
                        Protocol: {activeProtocolForProvider} •{' '}
                        {isLocalEndpointUrl(settings.customEndpoint)
                          ? 'Direct browser fetch (Local LLM)'
                          : 'CORS-safe server proxy (External API)'}
                      </Text>
                    </View>
                  )}

                  {modelsFetchStatus && (
                    <View
                      style={{
                        backgroundColor: modelsFetchStatus.ok ? IDE.accent + '18' : IDE.warning + '18',
                        borderWidth: 1,
                        borderColor: modelsFetchStatus.ok ? IDE.accent + '50' : IDE.warning + '60',
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        marginBottom: 8,
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: modelsFetchStatus.ok ? IDE.accent : IDE.warning,
                        }}
                      >
                        {modelsFetchStatus.ok ? '✓ ' : '⚠ '}
                        {modelsFetchStatus.message}
                      </Text>
                      {modelsFetchStatus.localGuidance &&
                        renderLocalGuidanceCard(modelsFetchStatus.localGuidance)}
                      {Boolean(modelsFetchStatus.wafChallenge?.isWafChallenge) && (
                        <TouchableOpacity
                          onPress={() => setPendingModelsWafChallenge(modelsFetchStatus.wafChallenge || null)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            minHeight: 40,
                            paddingHorizontal: 12,
                            borderRadius: 8,
                            backgroundColor: IDE.warning,
                          }}
                          activeOpacity={0.8}
                        >
                          <ShieldAlert size={14} color="#000" />
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#000' }}>
                            Solve Captcha / Verify &amp; Retry
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}

                  <Text style={styles.fieldLabel}>Model ID (Fetched or Custom)</Text>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <TextInput
                      style={[styles.inputField, { flex: 1 }]}
                      value={settings.selectedModel}
                      onChangeText={(v) => updateSettings({ selectedModel: v })}
                      placeholder="e.g., gpt-4.1, claude-sonnet-4-20250514, gemini-2.5-flash, qwen2.5-coder:7b"
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    {Boolean(settings.selectedModel) && (
                      <TouchableOpacity
                        onPress={() => updateSettings({ selectedModel: '' })}
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: IDE.border,
                          backgroundColor: IDE.bg,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        accessibilityLabel="Clear Model ID"
                      >
                        <X size={14} color={IDE.muted} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
            </View>
            </View>

            <View style={styles.providerActions}>
              <TouchableOpacity
                style={styles.changeProviderBtn}
                onPress={() => {
                  setShowProviderPicker(!showProviderPicker);
                  if (!showProviderPicker) setShowModelPicker(false);
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.changeProviderBtnText}>
                  {showProviderPicker ? 'Hide Providers' : 'Switch Provider'}
                </Text>
                {showProviderPicker ? (
                  <ChevronUp size={14} color={IDE.primary} />
                ) : (
                  <ChevronDown size={14} color={IDE.primary} />
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modelSelectBtn}
                onPress={() => {
                  setShowModelPicker(!showModelPicker);
                  if (!showModelPicker) setShowProviderPicker(false);
                }}
                activeOpacity={0.7}
              >
                <Zap size={13} color={IDE.accent} />
                <Text style={styles.modelSelectText} numberOfLines={1}>{isLoadingModels ? 'Loading...' : (currentModel?.name ?? 'Model')}</Text>
                {showModelPicker ? (
                  <ChevronUp size={14} color={IDE.muted} />
                ) : (
                  <ChevronDown size={14} color={IDE.muted} />
                )}
              </TouchableOpacity>
            </View>

            {showProviderPicker && (
              <View style={styles.providerList}>
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: IDE.border,
                    backgroundColor: IDE.bg,
                    gap: 8,
                  }}
                >
                  <TextInput
                    style={{
                      backgroundColor: IDE.surface,
                      borderWidth: 1,
                      borderColor: providerSearchQuery.trim() ? IDE.primary : IDE.border,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 10,
                      color: IDE.text,
                      fontSize: 12,
                    }}
                    value={providerSearchQuery}
                    onChangeText={setProviderSearchQuery}
                    placeholder={`Search ${effectiveProviders.length} providers (OpenAI, Claude, Gemini, Custom...)`}
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
                    <TouchableOpacity
                      onPress={() => setProviderPickerTab('free')}
                      style={{
                        flex: 1,
                        minHeight: 38,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: providerPickerTab === 'free' ? IDE.accent : IDE.border,
                        backgroundColor: providerPickerTab === 'free' ? IDE.accent + '1E' : IDE.surface,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: providerPickerTab === 'free' ? IDE.accent : IDE.textSecondary,
                        }}
                      >
                        Start Free (Free Tier)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setProviderPickerTab('own')}
                      style={{
                        flex: 1,
                        minHeight: 38,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: providerPickerTab === 'own' ? IDE.primary : IDE.border,
                        backgroundColor: providerPickerTab === 'own' ? IDE.primary + '1E' : IDE.surface,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: providerPickerTab === 'own' ? IDE.primary : IDE.textSecondary,
                        }}
                      >
                        Own Key &amp; Local
                      </Text>
                    </TouchableOpacity>
                  </View>
                  {/* Single unified Add Custom Provider action inside the Provider Picker */}
                  <TouchableOpacity
                    onPress={() => {
                      setEditingProviderProfile(null);
                      setShowDynamicProviderModal(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Add custom AI provider"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      minHeight: 40,
                      paddingHorizontal: 12,
                      borderRadius: 8,
                      backgroundColor: IDE.primary + '16',
                      borderWidth: 1,
                      borderColor: IDE.primary + '50',
                    }}
                    activeOpacity={0.75}
                  >
                    <Plus size={13} color={IDE.primary} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: IDE.primary }}>
                      Add Custom Provider (URL, JSON, models.dev, or cURL)
                    </Text>
                  </TouchableOpacity>
                </View>
                {tabFilteredProviders.map(p => {
                  const isActive = settings.selectedProvider === p.id;
                  const isExpanded = expandedProviderInfo === p.id;
                  const canEditOrDelete = p.id !== 'rork' && p.id !== 'custom';
                  return (
                    <View key={p.id} style={[styles.providerListItem, isActive && styles.providerListItemActive]}>
                      <TouchableOpacity
                        style={styles.providerListItemMain}
                        onPress={() => handleProviderChange(p.id)}
                        activeOpacity={0.7}
                      >
                        <View style={styles.providerListLeft}>
                          <View style={[
                            styles.providerDot,
                            isActive ? styles.providerDotActive : styles.providerDotInactive,
                          ]}>
                            {isActive && <Check size={10} color="#fff" />}
                          </View>
                          <View style={styles.providerListInfo}>
                            <View style={styles.providerListNameRow}>
                              <Text style={[styles.providerListName, isActive && styles.providerListNameActive]}>
                                {p.name ?? p.id}
                              </Text>
                              {p.isCustom && (
                                <View
                                  style={{
                                    backgroundColor: IDE.primary + '22',
                                    paddingHorizontal: 5,
                                    paddingVertical: 1,
                                    borderRadius: 4,
                                  }}
                                >
                                  <Text style={{ fontSize: 9, fontWeight: '800', color: IDE.primary }}>
                                    CUSTOM
                                  </Text>
                                </View>
                              )}
                              {p.free && (
                                <View style={styles.freePill}>
                                  <Text style={styles.freePillText}>FREE</Text>
                                </View>
                              )}
                            </View>
                            <Text style={styles.providerListPricing}>
                              {p.pricing ? `${p.pricing} • ` : ''}Protocol: {p.protocol}
                            </Text>
                          </View>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                          {canEditOrDelete && (
                            <TouchableOpacity
                              onPress={() => {
                                setEditingProviderProfile(p);
                                setShowDynamicProviderModal(true);
                              }}
                              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                              style={styles.providerInfoToggle}
                              accessibilityLabel={`Edit ${p.name}`}
                            >
                              <Pencil size={13} color={IDE.primary} />
                            </TouchableOpacity>
                          )}
                          {p.isCustom && (
                            <TouchableOpacity
                              onPress={() => handleDeleteProviderProfile(p.id, p.name)}
                              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                              style={styles.providerInfoToggle}
                              accessibilityLabel={`Delete ${p.name}`}
                            >
                              <Trash2 size={13} color={IDE.danger} />
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            onPress={() => setExpandedProviderInfo(isExpanded ? null : p.id)}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                            style={styles.providerInfoToggle}
                            accessibilityLabel={`Info for ${p.name}`}
                          >
                            <Info size={14} color={IDE.muted} />
                          </TouchableOpacity>
                        </View>
                      </TouchableOpacity>

                      {isExpanded && (
                        <View style={styles.providerInfoExpanded}>
                          {p.description ? <Text style={styles.providerInfoDesc}>{p.description}</Text> : null}
                          {p.baseUrl && (
                            <TouchableOpacity
                              style={styles.providerInfoEndpoint}
                              onPress={() => handleCopyEndpoint(p.baseUrl!)}
                              activeOpacity={0.7}
                            >
                              <Copy size={10} color={IDE.muted} />
                              <Text style={styles.providerInfoEndpointText} numberOfLines={1}>
                                {p.baseUrl}
                              </Text>
                            </TouchableOpacity>
                          )}
                          {p.docsUrl && (
                            <TouchableOpacity
                              style={styles.providerInfoEndpoint}
                              onPress={() => openSafeExternalUrl(p.docsUrl)}
                              activeOpacity={0.7}
                            >
                              <ExternalLink size={10} color={IDE.primary} />
                              <Text style={[styles.providerInfoEndpointText, { color: IDE.primary }]} numberOfLines={1}>
                                {p.docsUrl}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {showModelPicker && (
              <View style={styles.modelList}>
                {/* Search input with yellow results indicator */}
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: IDE.border,
                    backgroundColor: IDE.bg,
                    gap: 6,
                  }}
                >
                  <TextInput
                    style={{
                      backgroundColor: IDE.surface,
                      borderWidth: 1,
                      borderColor: modelSearchQuery.trim() ? '#FACC15' : IDE.border,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      color: IDE.text,
                      fontSize: 12,
                    }}
                    value={modelSearchQuery}
                    onChangeText={setModelSearchQuery}
                    placeholder={`Search ${currentProvider?.models?.length ?? 0} models or type any Model ID...`}
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {modelSearchQuery.trim().length > 0 && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#FACC15', flex: 1 }}>
                        Found {filteredProviderModels.length} matching model{filteredProviderModels.length === 1 ? '' : 's'}
                      </Text>
                      <TouchableOpacity
                        onPress={() => handleModelChange(modelSearchQuery.trim())}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: IDE.primary + '20',
                          borderWidth: 1,
                          borderColor: IDE.primary,
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '700', color: IDE.primary }}>
                          Use &quot;{modelSearchQuery.trim()}&quot;
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {filteredProviderModels.length === 0 ? (
                  <View style={{ padding: 14, alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 12, color: '#FACC15', fontWeight: '700', textAlign: 'center' }}>
                      {modelSearchQuery.trim()
                        ? `No listed models matched "${modelSearchQuery}". Tap "Use" above to select it directly.`
                        : 'No live models loaded yet for this provider.'}
                    </Text>
                    {!modelSearchQuery.trim() && activeProviderConfig.supportsModelDiscovery !== false && (
                      <TouchableOpacity
                        onPress={() => refreshProviderModels(settings.selectedProvider)}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 7,
                          borderRadius: 8,
                          backgroundColor: IDE.primary + '20',
                          borderWidth: 1,
                          borderColor: IDE.primary,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.primary }}>
                          Fetch Live Models
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : (
                  filteredProviderModels.map(m => {
                    const isSelected = settings.selectedModel === m.id;
                    const hasQuery = modelSearchQuery.trim().length > 0;
                    return (
                      <TouchableOpacity
                        key={m.id}
                        style={[styles.modelListItem, isSelected && styles.modelListItemActive]}
                        onPress={() => handleModelChange(m.id)}
                        activeOpacity={0.7}
                      >
                        <View style={{ flex: 1 }}>
                          {renderYellowHighlightedText(
                            m.name,
                            modelSearchQuery,
                            [
                              styles.modelListName,
                              isSelected && styles.modelListNameActive,
                              hasQuery && { color: '#FACC15' },
                            ],
                          )}
                          {renderYellowHighlightedText(
                            `Provider ID: ${m.id}`,
                            modelSearchQuery,
                            {
                              fontSize: 10,
                              color: hasQuery ? '#FACC15' : IDE.muted,
                              marginTop: 2,
                              fontFamily: 'monospace',
                            },
                          )}
                        </View>
                        {isSelected && <Check size={14} color={IDE.primary} />}
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            )}

            {/* Show Advanced Diagnostics cleanly AFTER pickers, only in Advanced mode, when a custom format is active, or when a fetch error occurs */}
            {(settingsViewMode === 'advanced' ||
              Boolean(modelsFetchStatus && !modelsFetchStatus.ok) ||
              Boolean(settings.customFormat?.enabled)) && (
              <AdvancedProviderDiagnostics
                settings={settings}
                updateSettings={updateSettings}
                lastDiscoveryDiagnostics={lastDiscoveryDiagnostics}
                lastModelsError={modelsFetchStatus && !modelsFetchStatus.ok ? modelsFetchStatus.message : null}
                isLoadingModels={isLoadingModels}
                onProbeModels={refreshProviderModels}
                onNotify={(msg) => {
                  setCopyFeedback(msg);
                  setTimeout(() => setCopyFeedback(null), 2600);
                }}
              />
            )}
          </View>
          )}

          {showSectionAi && (
          <View style={styles.section}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <Brain size={14} color={IDE.primary} />
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                REASONING &amp; EXTENDED THINKING
              </Text>
            </View>
            <Text style={styles.sectionSubtitle}>
              Choose whether models use native reasoning or &lt;think&gt; blocks. Auto uses native reasoning whenever the model supports it.
            </Text>

            <View
              style={{
                backgroundColor: IDE.surface,
                borderWidth: 1,
                borderColor: IDE.border,
                borderRadius: 10,
                padding: 12,
                gap: 12,
              }}
            >
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.text }}>
                  Reasoning Mode
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(
                    [
                      { id: 'auto', label: 'Auto (Recommended)', desc: 'Native when supported' },
                      { id: 'on', label: 'Always On', desc: 'Force deep thinking' },
                      { id: 'off', label: 'Off', desc: 'Fastest direct reply' },
                    ] as { id: ReasoningMode; label: string; desc: string }[]
                  ).map(opt => {
                    const active = (settings.reasoningMode || 'auto') === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => updateSettings({ reasoningMode: opt.id })}
                        style={{
                          flex: 1,
                          minHeight: 48,
                          paddingHorizontal: 8,
                          paddingVertical: 8,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: active ? IDE.primary : IDE.border,
                          backgroundColor: active ? IDE.primary + '1C' : IDE.bg,
                          justifyContent: 'center',
                        }}
                        activeOpacity={0.75}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: active ? IDE.primary : IDE.text,
                            textAlign: 'center',
                          }}
                        >
                          {opt.label}
                        </Text>
                        <Text
                          style={{
                            fontSize: 10,
                            color: IDE.muted,
                            textAlign: 'center',
                            marginTop: 2,
                          }}
                        >
                          {opt.desc}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {(settings.reasoningMode || 'auto') !== 'off' && (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.text }}>
                    Reasoning Effort (OpenAI o-series / GPT-5 / Claude / Gemini)
                  </Text>
                  {!supportsReasoningEffort && (
                    <Text style={{ fontSize: 11, color: IDE.muted, lineHeight: 16 }}>
                      Not supported by {FREE_PROVIDER_LABEL} — select a reasoning-capable provider to configure effort.
                    </Text>
                  )}
                  <View style={{ flexDirection: 'row', gap: 8, opacity: supportsReasoningEffort ? 1 : 0.45 }}>
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'low', label: 'Low' },
                        { id: 'medium', label: 'Medium' },
                        { id: 'high', label: 'High' },
                      ] as { id: ReasoningEffort; label: string }[]
                    ).map(eff => {
                      const active = (settings.reasoningEffort || 'auto') === eff.id;
                      return (
                        <TouchableOpacity
                          key={eff.id}
                          disabled={!supportsReasoningEffort}
                          onPress={() => updateSettings({ reasoningEffort: eff.id })}
                          style={{
                            flex: 1,
                            minHeight: 44,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: active && supportsReasoningEffort ? IDE.accent : IDE.border,
                            backgroundColor: active && supportsReasoningEffort ? IDE.accent + '1A' : IDE.bg,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          activeOpacity={0.75}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: active && supportsReasoningEffort ? IDE.accent : IDE.text,
                            }}
                          >
                            {eff.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>
          </View>
          )}

          {showSectionProviders && (() => {
            const backupCandidates = effectiveProviders.filter(
              p =>
                p.id !== 'rork' &&
                p.id !== 'custom' &&
                p.id !== 'ollama' &&
                p.id !== 'lmstudio' &&
                p.id !== settings.selectedProvider,
            );
            const configuredBackupCount = backupCandidates.filter(p => Boolean(getProviderApiKey(settings, p.id))).length;
            const query = backupKeysSearch.trim().toLowerCase();
            const filteredBackupProviders = query
              ? backupCandidates.filter(
                  p =>
                    (p.name ?? p.id).toLowerCase().includes(query) ||
                    p.id.toLowerCase().includes(query),
                )
              : backupCandidates;
            const isListOpen = settingsCategory === 'providers' || backupKeysExpanded;

            return (
              <View style={styles.section}>
                <TouchableOpacity
                  onPress={() => {
                    if (settingsCategory !== 'providers') {
                      setBackupKeysExpanded(prev => !prev);
                    }
                  }}
                  activeOpacity={settingsCategory === 'providers' ? 1 : 0.75}
                  style={styles.sectionHeader}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.sectionTitle, { marginBottom: 2 }]}>
                      BACKUP API KEYS ({configuredBackupCount} CONFIGURED)
                    </Text>
                    <Text style={[styles.sectionSubtitle, { marginBottom: 0 }]}>
                      API keys are stored only in this browser. Add backup keys for automatic fallback on rate limits.
                    </Text>
                  </View>
                  {settingsCategory !== 'providers' && (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: IDE.surface,
                        borderWidth: 1,
                        borderColor: IDE.border,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '600', color: IDE.textSecondary }}>
                        {isListOpen ? 'Collapse' : 'Show All'}
                      </Text>
                      {isListOpen ? (
                        <ChevronUp size={13} color={IDE.muted} />
                      ) : (
                        <ChevronDown size={13} color={IDE.muted} />
                      )}
                    </View>
                  )}
                </TouchableOpacity>

                {isListOpen && (
                  <>
                    <TextInput
                      style={{
                        backgroundColor: IDE.surface,
                        borderWidth: 1,
                        borderColor: backupKeysSearch.trim() ? IDE.primary : IDE.border,
                        borderRadius: 8,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        color: IDE.text,
                        fontSize: 12,
                        marginBottom: 10,
                      }}
                      value={backupKeysSearch}
                      onChangeText={setBackupKeysSearch}
                      placeholder={`Filter ${backupCandidates.length} backup providers...`}
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <View
                      style={{
                        flexDirection: isTwoColumnLayout ? 'row' : 'column',
                        flexWrap: isTwoColumnLayout ? 'wrap' : 'nowrap',
                        gap: 10,
                      }}
                    >
                      {filteredBackupProviders.map(p => {
                        const keyValue = getProviderApiKey(settings, p.id);
                        return (
                          <View
                            key={p.id}
                            style={[
                              styles.extraKeyCard,
                              { marginBottom: 0 },
                              isTwoColumnLayout && { width: '48.8%' as any },
                            ]}
                          >
                            <View style={styles.extraKeyHeader}>
                              <View style={styles.extraKeyLeft}>
                                <Text style={styles.extraKeyName}>{p.name ?? p.id}</Text>
                                {p.free && <View style={styles.freePillSm}><Text style={styles.freePillSmText}>FREE</Text></View>}
                              </View>
                              {keyValue ? (
                                <View style={styles.keyConfiguredSm}>
                                  <CircleCheck size={10} color={IDE.accent} />
                                  <Text style={styles.keyConfiguredSmText}>OK</Text>
                                </View>
                              ) : null}
                            </View>
                            <View style={styles.keyInputRowSm}>
                              <Key size={12} color={IDE.muted} />
                              <TextInput
                                style={styles.keyInputSm}
                                value={keyValue}
                                onChangeText={(v) => updateSettings(buildProviderKeyUpdate(settings, p.id, v))}
                                placeholder={p.keyPlaceholder || '...'}
                                placeholderTextColor={IDE.muted}
                                secureTextEntry={!showKeys[p.id]}
                                autoCapitalize="none"
                                autoCorrect={false}
                              />
                              <TouchableOpacity
                                onPress={() => toggleKeyVisibility(p.id)}
                                style={styles.eyeBtn}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              >
                                {showKeys[p.id] ? <EyeOff size={14} color={IDE.muted} /> : <Eye size={14} color={IDE.muted} />}
                              </TouchableOpacity>
                            </View>
                            {p.docsUrl && !keyValue && (
                              <TouchableOpacity
                                style={styles.getKeyLinkSm}
                                onPress={() => openSafeExternalUrl(p.docsUrl)}
                                activeOpacity={0.7}
                              >
                                <ExternalLink size={10} color={IDE.primary} />
                                <Text style={styles.getKeyLinkSmText}>{p.free ? 'Get free key' : 'Get key'}</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  </>
                )}
              </View>
            );
          })()}

          {showSectionAgent && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>PERSONA</Text>
            <View
              style={[
                styles.personaGrid,
                isTwoColumnLayout && { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
              ]}
            >
              {PERSONAS.map(p => (
                <TouchableOpacity
                  key={p.id}
                  style={[
                    styles.personaCard,
                    settings.persona === p.id && styles.personaCardActive,
                    isTwoColumnLayout && { width: '48.8%' as any },
                  ]}
                  onPress={() => updateSettings({ persona: p.id })}
                  activeOpacity={0.7}
                >
                  <View style={styles.personaRow}>
                    <View style={[styles.personaRadio, settings.persona === p.id && styles.personaRadioActive]}>
                      {settings.persona === p.id && <View style={styles.personaRadioDot} />}
                    </View>
                    <View style={styles.personaContent}>
                      <Text style={[styles.personaName, settings.persona === p.id && styles.personaNameActive]}>
                        {p.name}
                      </Text>
                      <Text style={styles.personaDesc}>{p.description}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          )}

          {showSectionEditor && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>EDITOR</Text>
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>Font Size</Text>
              <View style={styles.stepper}>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Decrease editor font size"
                  onPress={() => updateSettings({ fontSize: Math.max(10, settings.fontSize - 1) })}
                >
                  <Minus size={14} color={IDE.text} />
                </TouchableOpacity>
                <Text style={styles.stepperValue}>{settings.fontSize}px</Text>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Increase editor font size"
                  onPress={() => updateSettings({ fontSize: Math.min(24, settings.fontSize + 1) })}
                >
                  <Plus size={14} color={IDE.text} />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>Line Numbers</Text>
              <Switch
                value={settings.showLineNumbers}
                onValueChange={(v) => updateSettings({ showLineNumbers: v })}
                trackColor={{ false: IDE.border, true: IDE.primary + '60' }}
                thumbColor={settings.showLineNumbers ? IDE.primary : IDE.muted}
              />
            </View>
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>Word Wrap</Text>
              <Switch
                value={settings.wordWrap}
                onValueChange={(v) => updateSettings({ wordWrap: v })}
                trackColor={{ false: IDE.border, true: IDE.primary + '60' }}
                thumbColor={settings.wordWrap ? IDE.primary : IDE.muted}
              />
            </View>
          </View>
          )}

          {showSectionAgent && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>AGENT BEHAVIOUR &amp; SAFETY</Text>
            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Zap size={14} color={IDE.warning} />
                <Text style={styles.settingLabel}>Autonomous Edit Mode</Text>
              </View>
              <Switch
                value={settings.yoloMode}
                onValueChange={(v) => {
                  if (v) {
                    setShowAutonomousConfirmModal(true);
                  } else {
                    updateSettings({ yoloMode: false });
                  }
                }}
                trackColor={{ false: IDE.border, true: IDE.warning + '60' }}
                thumbColor={settings.yoloMode ? IDE.warning : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>
              Dev0 Agent edits files inside the active sandbox without asking per file. An automatic Restore Point is created before autonomous edits run.
            </Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <RefreshCw size={14} color={IDE.primary} />
                <Text style={styles.settingLabel}>Auto-Retry</Text>
              </View>
              <Switch
                value={settings.autoRetry}
                onValueChange={(v) => updateSettings({ autoRetry: v })}
                trackColor={{ false: IDE.border, true: IDE.primary + '60' }}
                thumbColor={settings.autoRetry ? IDE.primary : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>Automatically retry on rate limits (429).</Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Shield size={14} color={IDE.accent} />
                <Text style={styles.settingLabel}>Auto-Fallback</Text>
              </View>
              <Switch
                value={settings.autoFallback}
                onValueChange={(v) => updateSettings({ autoFallback: v })}
                trackColor={{ false: IDE.border, true: IDE.accent + '60' }}
                thumbColor={settings.autoFallback ? IDE.accent : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>Switch to another provider on rate limit.</Text>
          </View>
          )}

          {showSectionAbout && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>ABOUT &amp; SUPPORT</Text>
            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <FileText size={14} color={IDE.accent} />
                <Text style={styles.settingLabel}>Watch 2-Minute Tutorial</Text>
              </View>
              <TouchableOpacity
                style={[styles.openDashboardButton, { backgroundColor: IDE.accent }]}
                onPress={() => setShowTutorialModal(true)}
                activeOpacity={0.75}
              >
                <Text style={[styles.openDashboardButtonText, { color: '#000' }]}>Open Tutorial</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Globe size={14} color={IDE.primary} />
                <Text style={styles.settingLabel}>Architecture &amp; Vision</Text>
              </View>
              <TouchableOpacity
                style={styles.openDashboardButton}
                onPress={() => setShowMasterConceptModal(true)}
                activeOpacity={0.75}
              >
                <Text style={styles.openDashboardButtonText}>Open Overview</Text>
              </TouchableOpacity>
            </View>
            <SponsorBanner style={{ marginTop: 10, marginBottom: 4 }} />
          </View>
          )}
        </>
      ) : (
        <>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>BETA FEATURES</Text>
            <View style={styles.betaWarning}>
              <Text style={styles.betaWarningText}>
                Beta features can be unstable and may change at any time.
              </Text>
            </View>

            <View style={styles.dashboardSectionCard}>
              <View style={styles.dashboardSectionLeft}>
                <View style={styles.dashboardSectionIcon}>
                  <LayoutDashboard size={18} color={IDE.primary} />
                </View>
                <View style={styles.dashboardSectionText}>
                  <Text style={styles.dashboardSectionTitle}>Agent Dashboard</Text>
                  <Text style={styles.dashboardSectionSubtitle}>Super-Agent Mode • Multi-Agent Swarm Manager</Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.openDashboardButton}
                onPress={() => router.push({ pathname: '/(tabs)/tools', params: { tab: 'dashboard' } } as any)}
                activeOpacity={0.7}
              >
                <Text style={styles.openDashboardButtonText}>Open</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.dashboardSectionCard, { marginTop: 10 }]}>
              <View style={styles.dashboardSectionLeft}>
                <View style={[styles.dashboardSectionIcon, { backgroundColor: IDE.accent + '20' }]}>
                  <Brain size={18} color={IDE.accent} />
                </View>
                <View style={styles.dashboardSectionText}>
                  <Text style={styles.dashboardSectionTitle}>Sub-Agent Studio & YAML Skills</Text>
                  <Text style={styles.dashboardSectionSubtitle}>
                    {customSubAgents.length} Custom Sub-Agent Templates • .qoder/rules YAML Loader
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={[styles.openDashboardButton, { backgroundColor: IDE.accent }]}
                onPress={() => setShowSubAgentStudioModal(true)}
                activeOpacity={0.7}
              >
                <Text style={[styles.openDashboardButtonText, { color: '#000' }]}>Configure</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <FlaskConical size={14} color={IDE.warning} />
                <Text style={styles.settingLabel}>HTML Preview</Text>
              </View>
              <Switch
                value={settings.betaHtmlPreview}
                onValueChange={(v) => updateSettings({ betaHtmlPreview: v })}
                trackColor={{ false: IDE.border, true: IDE.warning + '60' }}
                thumbColor={settings.betaHtmlPreview ? IDE.warning : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>HTML preview for .html files in the editor.</Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Globe size={14} color={IDE.warning} />
                <Text style={styles.settingLabel}>Web Search</Text>
              </View>
              <Switch
                value={settings.betaWebSearch}
                onValueChange={(v) => updateSettings({ betaWebSearch: v })}
                trackColor={{ false: IDE.border, true: IDE.warning + '60' }}
                thumbColor={settings.betaWebSearch ? IDE.warning : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>AI can search the web (DuckDuckGo).</Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Globe size={14} color={IDE.warning} />
                <Text style={styles.settingLabel}>Web Fetch</Text>
              </View>
              <Switch
                value={settings.betaWebFetch}
                onValueChange={(v) => updateSettings({ betaWebFetch: v })}
                trackColor={{ false: IDE.border, true: IDE.warning + '60' }}
                thumbColor={settings.betaWebFetch ? IDE.warning : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>AI can load and read website content.</Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Star size={14} color={IDE.warning} />
                <Text style={styles.settingLabel}>Extra YAML Learning & AGENTS.md Engine</Text>
              </View>
              <TouchableOpacity
                style={styles.openDashboardButton}
                onPress={() => setShowSubAgentStudioModal(true)}
                activeOpacity={0.75}
              >
                <Text style={styles.openDashboardButtonText}>Open YAML Skill Studio</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.settingHint}>
              Legacy 5 Identity Files (SOUL.md / IDENTITY.md / USER.md / MEMORY.md) have been removed. Upload .md, .yml, AGENTS.md, or .zip skill packs with YAML frontmatter (--- ... ---), repair broken YAML with AI (!), and configure Background vs. Custom Trigger Words in YAML Skill Studio.
            </Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Globe size={14} color={IDE.primary} />
                <Text style={styles.settingLabel}>Master Concept & Vision (DE / EN)</Text>
              </View>
              <TouchableOpacity
                style={styles.openDashboardButton}
                onPress={() => setShowMasterConceptModal(true)}
                activeOpacity={0.75}
              >
                <Text style={styles.openDashboardButtonText}>Open Concept</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.settingHint}>
              Bilingual (German & English) Master Concept showcasing what Dev0 stands for, who it serves, and all 6 architectural pillars.
            </Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <FileText size={14} color={IDE.accent} />
                <Text style={styles.settingLabel}>Watch 2-Minute Tutorial</Text>
              </View>
              <TouchableOpacity
                style={[styles.openDashboardButton, { backgroundColor: IDE.accent }]}
                onPress={() => setShowTutorialModal(true)}
                activeOpacity={0.75}
              >
                <Text style={[styles.openDashboardButtonText, { color: '#000' }]}>Open Tutorial</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.settingHint}>
              Step-by-step guide to Normal Chat Mode vs. Dev0 Agent Mode, YAML Skills, Synapse Graph, and Dual Git Restore Points.
            </Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Sparkles size={14} color={IDE.warning} />
                <Text style={styles.settingLabel}>Super Agent Mode</Text>
              </View>
              <Switch
                value={settings.betaSuperAgent}
                onValueChange={(v) => updateSettings({ betaSuperAgent: v })}
                trackColor={{ false: IDE.border, true: IDE.warning + '60' }}
                thumbColor={settings.betaSuperAgent ? IDE.warning : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>
              Main agent can autonomously create tasks and control sub-agents.
            </Text>

            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Brain size={14} color={IDE.primary} />
                <Text style={styles.settingLabel}>Agent Mode</Text>
              </View>
              <Switch
                value={settings.agentMode}
                onValueChange={(v) => updateSettings({ agentMode: v })}
                trackColor={{ false: IDE.border, true: IDE.primary + '60' }}
                thumbColor={settings.agentMode ? IDE.primary : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>
              Show todo graphics before execution. With Super Agent: interactive question phase.
            </Text>
          </View>

          <View style={styles.section}>
            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Heart size={14} color={IDE.primary} />
                <Text style={styles.settingLabel}>Hide Sponsor Message</Text>
              </View>
              <Switch
                value={settings.hideSponsor}
                onValueChange={(v) => updateSettings({ hideSponsor: v })}
                trackColor={{ false: IDE.border, true: IDE.primary + '60' }}
                thumbColor={settings.hideSponsor ? IDE.primary : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>
              Hide the occasional sponsor message in the chat.
            </Text>
          </View>


          <View style={styles.section}>
            <Text style={styles.sectionTitle}>LIVE CAPTCHA REMOTE BROWSER (OPTIONAL)</Text>
            <Text style={styles.sectionSubtitle}>
              Built-in Live Captcha Frame works automatically on all devices with zero setup. Optionally connect an open-source Steel Browser Docker container (port 3005) or cloud endpoint for strict origin-locked WAFs.
            </Text>
            <View style={styles.keyInputRow}>
              <TextInput
                style={styles.keyInput}
                value={settings.remoteBrowserUrl || ''}
                onChangeText={(text) => updateSettings({ remoteBrowserUrl: text })}
                placeholder="http://127.0.0.1:3005 or https://your-steel-host"
                placeholderTextColor={IDE.muted}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <View style={[styles.keyInputRow, { marginTop: 8 }]}>
              <TextInput
                style={styles.keyInput}
                value={settings.remoteBrowserApiKey || ''}
                onChangeText={(text) => updateSettings({ remoteBrowserApiKey: text })}
                placeholder="Optional Remote Browser API Key"
                placeholderTextColor={IDE.muted}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
              <TouchableOpacity
                style={styles.openDashboardButton}
                onPress={handleTestRemoteBrowser}
                disabled={remoteBrowserProbe.testing}
              >
                <Text style={styles.openDashboardButtonText}>
                  {remoteBrowserProbe.testing ? 'Checking...' : 'Test Remote Browser'}
                </Text>
              </TouchableOpacity>
              {Boolean(settings.remoteBrowserUrl || settings.remoteBrowserApiKey) && (
                <TouchableOpacity
                  style={[styles.openDashboardButton, { backgroundColor: IDE.surface, borderWidth: 1, borderColor: IDE.border }]}
                  onPress={() => {
                    updateSettings({ remoteBrowserUrl: '', remoteBrowserApiKey: '' });
                    setRemoteBrowserProbe({ testing: false });
                  }}
                >
                  <Text style={[styles.openDashboardButtonText, { color: IDE.textSecondary }]}>Clear</Text>
                </TouchableOpacity>
              )}
            </View>
            {remoteBrowserProbe.message && (
              <Text
                style={[
                  styles.settingHint,
                  { color: remoteBrowserProbe.ok ? IDE.accent : IDE.warning, marginTop: 8 },
                ]}
              >
                {remoteBrowserProbe.message}
              </Text>
            )}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>TOOL MANAGEMENT</Text>
            <Text style={styles.sectionSubtitle}>
              Manage tool permissions in the Tools tab.
            </Text>
            <View style={styles.toolNote}>
              <Info size={12} color={IDE.accent} />
              <Text style={styles.toolNoteText}>
                All providers support tool calls. Dev0 AI (Free) uses tools automatically.
              </Text>
            </View>
          </View>
        </>
      )}

      <View style={styles.footer}>
        <Text style={styles.footerText}>{APP_VERSION_LABEL}</Text>
        <Text style={styles.footerSubtext}>AI Code Workspace, Dev0 Agent &amp; Synapse Graph</Text>
        <LegalFooterLinks />
      </View>
      </View>
    </ScrollView>

      {/* Autonomous Edit Mode Confirmation Modal */}
      <Modal
        visible={showAutonomousConfirmModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAutonomousConfirmModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(2, 6, 23, 0.78)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 420,
              backgroundColor: IDE.surface,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: IDE.warning + '65',
              padding: 18,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <ShieldAlert size={20} color={IDE.warning} />
              <Text style={{ fontSize: 16, fontWeight: '800', color: IDE.text, flex: 1 }}>
                Enable Autonomous Edit Mode?
              </Text>
            </View>
            <Text style={{ fontSize: 13, color: IDE.textSecondary, lineHeight: 19 }}>
              Dev0 Agent will create, edit, and delete files inside your active sandbox project without asking for confirmation on each file.
            </Text>
            <View
              style={{
                backgroundColor: IDE.bg,
                borderWidth: 1,
                borderColor: IDE.border,
                borderRadius: 10,
                padding: 10,
                gap: 5,
              }}
            >
              <Text style={{ fontSize: 12, color: IDE.accent, fontWeight: '700' }}>
                Built-in Safeguards:
              </Text>
              <Text style={{ fontSize: 12, color: IDE.textSecondary, lineHeight: 17 }}>
                • An automatic Git Restore Point is saved before autonomous edits run.
              </Text>
              <Text style={{ fontSize: 12, color: IDE.textSecondary, lineHeight: 17 }}>
                • Edits are strictly confined to the active sandbox project.
              </Text>
              <Text style={{ fontSize: 12, color: IDE.textSecondary, lineHeight: 17 }}>
                • You can pause or disable Autonomous Edit Mode at any time.
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                onPress={() => setShowAutonomousConfirmModal(false)}
                accessibilityRole="button"
                accessibilityLabel="Cancel enabling Autonomous Edit Mode"
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: IDE.border,
                  backgroundColor: IDE.bg,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: IDE.textSecondary }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  updateSettings({ yoloMode: true });
                  setShowAutonomousConfirmModal(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Confirm and enable Autonomous Edit Mode"
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 10,
                  backgroundColor: IDE.warning,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 10,
                }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#000000' }}>
                  Enable Autonomous Mode
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <DynamicProviderModal
        visible={showDynamicProviderModal}
        editingProfile={editingProviderProfile}
        existingIds={effectiveProviders.map(p => p.id)}
        onClose={() => {
          setShowDynamicProviderModal(false);
          setEditingProviderProfile(null);
        }}
        onSaveProfiles={handleSaveDynamicProfiles}
        onNotify={(msg) => {
          setCopyFeedback(msg);
          setTimeout(() => setCopyFeedback(null), 2600);
        }}
      />

      <WafChallengeModal
        visible={Boolean(pendingModelsWafChallenge)}
        challenge={pendingModelsWafChallenge}
        onClose={() => setPendingModelsWafChallenge(null)}
        onVerifiedRetry={async (opts) => {
          const overrideUrl = opts?.alternateBaseUrl;
          setPendingModelsWafChallenge(null);
          if (overrideUrl && settings.selectedProvider === 'custom') {
            updateSettings({ customEndpoint: overrideUrl });
          }
          await refreshProviderModels(
            settings.selectedProvider,
            overrideUrl || activeEndpointForProvider,
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: IDE.bg },
  content: { padding: 16, paddingBottom: 80 },
  sectionTabs: {
    flexDirection: 'row' as const,
    gap: 8,
    marginBottom: 20,
  },
  sectionTab: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  sectionTabActive: {
    backgroundColor: IDE.primary + '18',
    borderColor: IDE.primary + '50',
  },
  sectionTabText: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: IDE.muted,
  },
  sectionTabTextActive: {
    color: IDE.primary,
  },
  sectionTabTextBeta: {
    color: IDE.warning,
  },
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700' as const,
    color: IDE.muted,
    letterSpacing: 1,
    marginBottom: 8,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: IDE.muted,
    marginBottom: 10,
  },
  providerCountBadge: {
    backgroundColor: IDE.primary + '15',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  providerCountText: {
    fontSize: 10,
    fontWeight: '600' as const,
    color: IDE.primary,
  },

  activeProviderCard: {
    backgroundColor: IDE.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: IDE.border,
    overflow: 'hidden' as const,
  },
  activeProviderTop: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    padding: 14,
    gap: 12,
  },
  providerIconLarge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  providerIconFree: {
    backgroundColor: IDE.accent,
  },
  providerIconPaid: {
    backgroundColor: IDE.primary,
  },
  activeProviderInfo: {
    flex: 1,
  },
  providerNameRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
  },
  activeProviderName: {
    fontSize: 16,
    fontWeight: '700' as const,
    color: IDE.text,
  },
  activeProviderModel: {
    fontSize: 12,
    color: IDE.muted,
    marginTop: 2,
  },
  pricingBadge: {
    alignSelf: 'flex-start' as const,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 4,
  },
  pricingBadgeFree: {
    backgroundColor: IDE.accent + '20',
  },
  pricingBadgePaid: {
    backgroundColor: IDE.warning + '15',
  },
  pricingBadgeText: {
    fontSize: 10,
    fontWeight: '700' as const,
    letterSpacing: 0.3,
  },
  pricingTextFree: {
    color: IDE.accent,
  },
  pricingTextPaid: {
    color: IDE.warning,
  },

  freeNotice: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    backgroundColor: IDE.accent + '0D',
    borderTopWidth: 1,
    borderTopColor: IDE.accent + '20',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  freeNoticeText: {
    fontSize: 12,
    color: IDE.accent,
    fontWeight: '600' as const,
  },
  keySection: {
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    padding: 12,
  },
  keyInputRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    paddingHorizontal: 10,
  },
  keyInput: {
    flex: 1,
    fontSize: 13,
    color: IDE.text,
    paddingVertical: 10,
    fontFamily: 'monospace',
  },
  eyeBtn: { padding: 4 },
  keyActions: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginTop: 8,
  },
  keyConfigured: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
  },
  keyConfiguredText: {
    fontSize: 11,
    color: IDE.accent,
    fontWeight: '600' as const,
  },
  keyMissing: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
  },
  keyMissingText: {
    fontSize: 11,
    color: IDE.muted,
  },
  getKeyBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    backgroundColor: IDE.primary + '12',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  getKeyBtnText: {
    fontSize: 11,
    color: IDE.primary,
    fontWeight: '600' as const,
  },
  customSection: {
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    padding: 12,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600' as const,
    color: IDE.muted,
    marginBottom: 6,
  },
  inputField: {
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: IDE.text,
    fontFamily: 'monospace',
  },

  providerActions: {
    flexDirection: 'row' as const,
    gap: 8,
    marginTop: 10,
  },
  changeProviderBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    paddingVertical: 10,
    backgroundColor: IDE.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.primary + '30',
  },
  changeProviderBtnText: {
    fontSize: 12,
    color: IDE.primary,
    fontWeight: '600' as const,
  },
  modelSelectBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    paddingVertical: 10,
    backgroundColor: IDE.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  modelSelectText: {
    fontSize: 12,
    color: IDE.text,
    fontWeight: '500' as const,
    flexShrink: 1,
  },

  providerList: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    marginTop: 8,
    overflow: 'hidden' as const,
  },
  providerListItem: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: IDE.border,
  },
  providerListItemActive: {
    backgroundColor: IDE.primary + '08',
  },
  providerListItemMain: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    padding: 12,
  },
  providerListLeft: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    flex: 1,
  },
  providerDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderWidth: 2,
  },
  providerDotActive: {
    backgroundColor: IDE.primary,
    borderColor: IDE.primary,
  },
  providerDotInactive: {
    backgroundColor: 'transparent',
    borderColor: IDE.border,
  },
  providerListInfo: {
    flex: 1,
  },
  providerListNameRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
  },
  providerListName: {
    fontSize: 14,
    color: IDE.textSecondary,
    fontWeight: '500' as const,
  },
  providerListNameActive: {
    color: IDE.primary,
    fontWeight: '700' as const,
  },
  providerListPricing: {
    fontSize: 10,
    color: IDE.muted,
    marginTop: 1,
  },
  providerInfoToggle: {
    padding: 6,
  },
  providerInfoExpanded: {
    backgroundColor: IDE.bg,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  providerInfoDesc: {
    fontSize: 12,
    color: IDE.textSecondary,
    lineHeight: 18,
  },
  providerInfoEndpoint: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    marginTop: 6,
    backgroundColor: IDE.surface,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  providerInfoEndpointText: {
    fontSize: 11,
    color: IDE.muted,
    fontFamily: 'monospace',
    flex: 1,
  },
  providerInfoHint: {
    fontSize: 11,
    color: IDE.muted,
    marginTop: 6,
    fontStyle: 'italic' as const,
  },
  freePill: {
    backgroundColor: IDE.accent + '20',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  freePillText: {
    fontSize: 9,
    fontWeight: '700' as const,
    color: IDE.accent,
    letterSpacing: 0.5,
  },
  freePillSm: {
    backgroundColor: IDE.accent + '20',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 3,
  },
  freePillSmText: {
    fontSize: 8,
    fontWeight: '700' as const,
    color: IDE.accent,
    letterSpacing: 0.5,
  },

  modelList: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    marginTop: 8,
    overflow: 'hidden' as const,
  },
  modelListItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: IDE.border,
  },
  modelListItemActive: {
    backgroundColor: IDE.primary + '10',
  },
  modelListName: {
    fontSize: 14,
    color: IDE.textSecondary,
  },
  modelListNameActive: {
    color: IDE.primary,
    fontWeight: '600' as const,
  },

  extraKeyCard: {
    backgroundColor: IDE.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.border,
    padding: 10,
    marginBottom: 8,
  },
  extraKeyHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginBottom: 6,
  },
  extraKeyLeft: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
  },
  extraKeyName: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: IDE.text,
  },
  keyConfiguredSm: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 3,
  },
  keyConfiguredSmText: {
    fontSize: 10,
    color: IDE.accent,
    fontWeight: '600' as const,
  },
  keyInputRowSm: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 6,
    paddingHorizontal: 8,
  },
  keyInputSm: {
    flex: 1,
    fontSize: 12,
    color: IDE.text,
    paddingVertical: 8,
    fontFamily: 'monospace',
  },
  getKeyLinkSm: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    marginTop: 6,
  },
  getKeyLinkSmText: {
    fontSize: 11,
    color: IDE.primary,
  },

  betaWarning: {
    backgroundColor: IDE.warning + '12',
    borderRadius: 8,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: IDE.warning + '25',
  },
  betaWarningText: {
    fontSize: 12,
    color: IDE.warning,
  },

  personaGrid: { gap: 6 },
  personaCard: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    padding: 12,
  },
  personaCardActive: { borderColor: IDE.primary, backgroundColor: IDE.primary + '08' },
  personaRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
  },
  personaRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: IDE.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  personaRadioActive: {
    borderColor: IDE.primary,
  },
  personaRadioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: IDE.primary,
  },
  personaContent: {
    flex: 1,
  },
  personaName: { fontSize: 14, fontWeight: '600' as const, color: IDE.text },
  personaNameActive: { color: IDE.primary },
  personaDesc: { fontSize: 12, color: IDE.muted, marginTop: 2 },

  settingRow: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'center' as const,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: IDE.border,
  },
  settingLabelRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6 },
  settingLabel: { fontSize: 14, color: IDE.text },
  settingHint: { fontSize: 12, color: IDE.muted, marginTop: 4, marginBottom: 4 },
  stepper: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  stepperValue: { fontSize: 14, color: IDE.text, fontWeight: '600' as const, minWidth: 40, textAlign: 'center' as const },

  toolItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    backgroundColor: IDE.surface,
    borderRadius: 8,
    padding: 10,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  toolIcon: {
    fontSize: 14,
    width: 22,
    textAlign: 'center' as const,
  },
  toolInfo: {
    flex: 1,
  },
  toolName: {
    fontSize: 11,
    fontWeight: '600' as const,
    color: IDE.primary,
    fontFamily: 'monospace',
  },
  toolDesc: {
    fontSize: 11,
    color: IDE.muted,
    marginTop: 1,
  },
  toolNote: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: 8,
    backgroundColor: IDE.primary + '0A',
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: IDE.primary + '20',
  },
  toolNoteText: {
    fontSize: 11,
    color: IDE.textSecondary,
    flex: 1,
    lineHeight: 16,
  },

  footer: { alignItems: 'center' as const, paddingVertical: 24 },
  footerText: { fontSize: 13, color: IDE.muted, fontWeight: '600' as const },
  footerSubtext: { fontSize: 11, color: IDE.muted, marginTop: 2 },

  identityFilesSection: {
    marginTop: 12,
    marginBottom: 8,
  },
  identityFilesHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginBottom: 6,
  },
  identityFilesTitle: {
    fontSize: 13,
    fontWeight: '700' as const,
    color: IDE.text,
  },
  identityFilesDesc: {
    fontSize: 11,
    color: IDE.muted,
    marginBottom: 10,
    lineHeight: 16,
  },
  identityFileCard: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    marginBottom: 6,
    overflow: 'hidden' as const,
  },
  identityFileHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    padding: 10,
  },
  identityFileLeft: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    flex: 1,
  },
  identityFileName: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: IDE.text,
    fontFamily: 'monospace',
  },
  identityFileDesc: {
    fontSize: 10,
    color: IDE.muted,
    marginTop: 1,
  },
  identityFileRight: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
  },
  identityFileBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  identityFileBadgeActive: {
    backgroundColor: IDE.accent + '20',
  },
  identityFileBadgeEmpty: {
    backgroundColor: IDE.border,
  },
  identityFileBadgeText: {
    fontSize: 9,
    fontWeight: '600' as const,
  },
  identityFileBadgeTextActive: {
    color: IDE.accent,
  },
  identityFileBadgeTextEmpty: {
    color: IDE.muted,
  },
  identityFileEditor: {
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    padding: 10,
  },
  identityFileInput: {
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 6,
    padding: 10,
    fontSize: 12,
    color: IDE.text,
    fontFamily: 'monospace',
    minHeight: 120,
    maxHeight: 300,
  },
  identityFileActions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    gap: 8,
    marginTop: 8,
  },
  identityFileCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  identityFileCancelText: {
    fontSize: 12,
    color: IDE.muted,
    fontWeight: '500' as const,
  },
  identityFileSaveBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: IDE.primary,
  },
  identityFileSaveText: {
    fontSize: 12,
    color: '#fff',
    fontWeight: '600' as const,
  },
  dashboardSectionCard: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    backgroundColor: IDE.surface,
    padding: 14,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: IDE.primary + '40',
  },
  dashboardSectionLeft: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    flex: 1,
  },
  dashboardSectionIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: IDE.primary + '20',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  dashboardSectionText: {
    flex: 1,
  },
  dashboardSectionTitle: {
    fontSize: 15,
    fontWeight: '700' as const,
    color: IDE.text,
  },
  dashboardSectionSubtitle: {
    fontSize: 11,
    color: IDE.muted,
    marginTop: 2,
  },
  openDashboardButton: {
    backgroundColor: IDE.primary,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
  openDashboardButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700' as const,
  },
});

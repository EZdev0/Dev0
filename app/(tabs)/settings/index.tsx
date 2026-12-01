import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, Switch, Linking,
} from 'react-native';
import {
  Key, Eye, EyeOff, ChevronDown, ChevronUp, ExternalLink,
  Minus, Plus, Zap, Globe, Shield, RefreshCw, FlaskConical,
  Info, Check, Sparkles, Star, Copy, CircleCheck, Circle,
  Brain, FileText,
  Heart, LayoutDashboard } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { IDE } from '@/constants/colors';
import { useApp } from '@/providers/AppProvider';
import SponsorBanner from '@/components/SponsorBanner';
import { AI_PROVIDERS, PERSONAS } from '@/types';
import {
  isLocalEndpointUrl,
  resolveOpenAIChatCompletionsUrl,
  resolveOpenAIModelsUrl,
} from '@/utils/url-safety';

interface ProviderMeta {
  desc: string;
  endpoint?: string;
  modelHint?: string;
  pricing?: string;
}

const PROVIDER_INFO: Record<string, ProviderMeta> = {
  rork: {
    desc: 'Free AI directly in Dev0. No API key required.',
    pricing: 'Completely free',
  },
  groq: {
    desc: 'Extremely fast inference with Groq Hardware. Free API key available.',
    endpoint: 'https://console.groq.com/keys',
    modelHint: 'llama-3.3-70b-versatile',
    pricing: 'Free (with limits)',
  },
  gemini: {
    desc: 'Google AI models with generous free tier.',
    endpoint: 'https://aistudio.google.com/app/apikey',
    modelHint: 'gemini-2.0-flash',
    pricing: 'Free (with limits)',
  },
  openai: {
    desc: 'GPT-4o and GPT-4o Mini by OpenAI.',
    endpoint: 'https://platform.openai.com/api-keys',
    modelHint: 'gpt-4o',
    pricing: 'Paid',
  },
  anthropic: {
    desc: 'Claude Sonnet 4 and Claude 3.5 Haiku by Anthropic.',
    endpoint: 'https://console.anthropic.com/settings/keys',
    modelHint: 'claude-sonnet-4',
    pricing: 'Paid',
  },
  nvidia: {
    desc: 'High performance inference via NVIDIA NIM.',
    endpoint: 'https://build.nvidia.com/explore/discover',
    modelHint: 'Llama models running on NVIDIA infra.',
  },
  openrouter: {
    desc: 'Access to many models via one key. Free and paid options.',
    endpoint: 'https://openrouter.ai/keys',
    modelHint: 'llama-3.3-70b (Free)',
    pricing: 'Free + Paid',
  },
  custom: {
    desc: 'Custom OpenAI-compatible endpoint for local LLMs or other services.',
    pricing: 'Variable',
  },
};

const KEY_MAP: Record<string, string> = {
  groq: 'groqKey',
  gemini: 'geminiKey',
  openai: 'openaiKey',
  anthropic: 'anthropicKey',
  openrouter: 'openrouterKey',
  nvidia: 'nvidiaKey',
  custom: 'customKey',
};

const KEY_PLACEHOLDER: Record<string, string> = {
  groq: 'gsk_...',
  gemini: 'AIza...',
  openai: 'sk-...',
  anthropic: 'sk-ant-...',
  openrouter: 'sk-or-...',
  custom: 'Your API key',
};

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
  const [customModels, setCustomModels] = useState<{ id: string; name: string }[]>([]);
  const [customModelsEndpoint, setCustomModelsEndpoint] = useState<string>('');
  const [modelsFetchStatus, setModelsFetchStatus] = useState<{
    ok: boolean;
    count?: number;
    message: string;
  } | null>(null);
  const [openRouterModels, setOpenRouterModels] = useState<{ id: string; name: string }[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [showProviderPicker, setShowProviderPicker] = useState<boolean>(false);
  const [showModelPicker, setShowModelPicker] = useState<boolean>(false);
  const [modelSearchQuery, setModelSearchQuery] = useState<string>('');
  const [activeSection, setActiveSection] = useState<'main' | 'beta'>('main');
  const [expandedProviderInfo, setExpandedProviderInfo] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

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

  const currentProvider = useMemo(() => {
    const base = AI_PROVIDERS.find(p => p.id === settings.selectedProvider) ?? AI_PROVIDERS[0];
    if (settings.selectedProvider === 'custom') {
      const currentEp = (settings.customEndpoint || '').trim();
      const hasFreshModels = customModels.length > 0 && customModelsEndpoint === currentEp;

      if (hasFreshModels) {
        if (isRemoteCustomEndpoint) {
          // Remote API: show ONLY the endpoint's real models (never pollute with local Ollama/LM Studio presets)
          return { ...base, models: customModels };
        }
        const mergedMap = new Map<string, { id: string; name: string }>();
        for (const m of customModels) mergedMap.set(m.id, m);
        for (const m of base.models) {
          if (!mergedMap.has(m.id)) mergedMap.set(m.id, m);
        }
        return { ...base, models: Array.from(mergedMap.values()) };
      }

      if (isRemoteCustomEndpoint) {
        // Remote endpoint has not returned models yet: hide hardcoded local Ollama/LM Studio models
        const manualId = (settings.selectedModel || '').trim();
        const manualList =
          manualId && !builtInLocalPlaceholderIds.has(manualId)
            ? [{ id: manualId, name: manualId }]
            : [];
        return { ...base, models: manualList };
      }
    }
    if (settings.selectedProvider === 'openrouter' && openRouterModels.length > 0) {
      const mergedMap = new Map<string, { id: string; name: string }>();
      for (const m of base.models) mergedMap.set(m.id, m);
      for (const m of openRouterModels) {
        if (!mergedMap.has(m.id)) mergedMap.set(m.id, m);
      }
      return { ...base, models: Array.from(mergedMap.values()) };
    }
    return base;
  }, [
    settings.selectedProvider,
    settings.customEndpoint,
    settings.selectedModel,
    customModels,
    customModelsEndpoint,
    isRemoteCustomEndpoint,
    builtInLocalPlaceholderIds,
    openRouterModels,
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

  const refreshCustomEndpointModels = useCallback(async (endpointOverride?: string) => {
    const ep = (endpointOverride ?? settings.customEndpoint ?? '').trim();
    if (!ep) {
      setCustomModels([]);
      setCustomModelsEndpoint('');
      setModelsFetchStatus(null);
      return;
    }

    setIsLoadingModels(true);
    setModelsFetchStatus(null);

    const normalizeRawModels = (rawList: any[]): { id: string; name: string }[] => {
      const seen = new Set<string>();
      const out: { id: string; name: string }[] = [];
      for (const item of rawList) {
        const id = String(typeof item === 'string' ? item : (item?.id || item?.model || item?.name || '')).trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const name = String(typeof item === 'string' ? item : (item?.name || item?.id || id)).trim();
        out.push({ id, name });
      }
      return out.sort((a, b) => a.id.localeCompare(b.id));
    };

    try {
      let rawList: any[] = [];
      let errorMsg = '';
      const isLocal = isLocalEndpointUrl(ep);

      // For local Ollama / LM Studio / vLLM, try direct browser fetch first (works even when hosted on Netlify)
      if (isLocal) {
        try {
          const directUrl = resolveOpenAIModelsUrl(ep);
          const directHeaders: Record<string, string> = { Accept: 'application/json' };
          if (settings.customKey?.trim()) {
            directHeaders.Authorization = `Bearer ${settings.customKey.trim()}`;
          }
          const directRes = await fetch(directUrl, { method: 'GET', headers: directHeaders });
          if (directRes.ok) {
            const directJson = await directRes.json().catch(() => null);
            rawList = Array.isArray(directJson)
              ? directJson
              : Array.isArray(directJson?.data)
                ? directJson.data
                : Array.isArray(directJson?.models)
                  ? directJson.models
                  : [];
          } else {
            errorMsg = `Local server returned HTTP ${directRes.status}`;
          }
        } catch {
          // Fall through to /api/models for local dev server setups
        }
      }

      if (rawList.length === 0) {
        const proxyRes = await fetch('/api/models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: ep,
            apiKey: settings.customKey || '',
          }),
        });
        const data = await proxyRes.json().catch(() => ({ data: [] }));
        if (Array.isArray(data?.data) && data.data.length > 0) {
          rawList = data.data;
        } else if (data?.error) {
          errorMsg = String(data.error);
        } else if (data?.warning) {
          errorMsg = String(data.warning);
        }
      }

      const normalized = normalizeRawModels(rawList);
      setCustomModelsEndpoint(ep);
      setCustomModels(normalized);

      if (normalized.length > 0) {
        setModelsFetchStatus({
          ok: true,
          count: normalized.length,
          message: `Loaded ${normalized.length} model${normalized.length === 1 ? '' : 's'} from endpoint`,
        });
        const currentSelected = (settings.selectedModel || '').trim();
        const shouldAutoSelect =
          !currentSelected ||
          (!isLocal && builtInLocalPlaceholderIds.has(currentSelected));
        if (shouldAutoSelect) {
          updateSettings({ selectedModel: normalized[0].id });
        }
      } else {
        setModelsFetchStatus({
          ok: false,
          message:
            errorMsg ||
            'No models returned by /models. Check your API key/endpoint or type the Model ID manually below.',
        });
      }
    } catch (e: any) {
      setCustomModels([]);
      setCustomModelsEndpoint(ep);
      setModelsFetchStatus({
        ok: false,
        message: e?.message || 'Could not fetch models from endpoint.',
      });
    } finally {
      setIsLoadingModels(false);
    }
  }, [settings.customEndpoint, settings.customKey, settings.selectedModel, builtInLocalPlaceholderIds, updateSettings]);

  useEffect(() => {
    let active = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchOpenRouter = async () => {
      if (openRouterModels.length > 0) return;
      setIsLoadingModels(true);
      try {
        const res = await fetch('https://openrouter.ai/api/v1/models');
        const data = await res.json();
        if (active && data?.data) {
          setOpenRouterModels(data.data.map((m: any) => ({ id: m.id, name: m.name || m.id })));
        }
      } catch (e) {
        console.log('[Settings] Error fetching OpenRouter models:', e);
      } finally {
        if (active) setIsLoadingModels(false);
      }
    };

    if (settings.selectedProvider === 'openrouter') {
      fetchOpenRouter();
    } else if (settings.selectedProvider === 'custom' && settings.customEndpoint?.trim()) {
      debounceTimer = setTimeout(() => {
        if (active) {
          refreshCustomEndpointModels(settings.customEndpoint);
        }
      }, 600);
    }

    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [settings.selectedProvider, settings.customEndpoint, settings.customKey, openRouterModels.length, refreshCustomEndpointModels]);

  const toggleKeyVisibility = useCallback((key: string) => {
    setShowKeys(prev => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleProviderChange = useCallback((providerId: string) => {
    const provider = AI_PROVIDERS.find(p => p.id === providerId);
    if (provider && provider.models && provider.models.length > 0) {
      updateSettings({
        selectedProvider: providerId,
        selectedModel: provider.models[0].id,
      });
    }
    setModelSearchQuery('');
    setShowProviderPicker(false);
  }, [updateSettings]);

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

  const currentKeyField = KEY_MAP[settings.selectedProvider] as keyof typeof settings | undefined;
  const currentKeyValue = currentKeyField ? (settings[currentKeyField] as string) || '' : '';
  const needsApiKey = settings.selectedProvider !== 'rork';
  const providerInfo = PROVIDER_INFO[settings.selectedProvider] ?? PROVIDER_INFO.custom;

  const configuredProviderCount = useMemo(() => {
    let count = 1;
    if (settings.groqKey) count++;
    if (settings.geminiKey) count++;
    if (settings.openaiKey) count++;
    if (settings.anthropicKey) count++;
    if (settings.openrouterKey) count++;
    if (settings.nvidiaKey) count++;
    if (settings.customEndpoint?.trim()) count++;
    return count;
  }, [settings]);

  return (
    <View style={{ flex: 1, backgroundColor: IDE.bg }}>
      <SponsorBanner style={{ marginHorizontal: 16, marginTop: 16, marginBottom: 0 }} />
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
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.sectionTabs}>
        <TouchableOpacity
          style={[styles.sectionTab, activeSection === 'main' && styles.sectionTabActive]}
          onPress={() => setActiveSection('main')}
          activeOpacity={0.7}
        >
          <Text style={[styles.sectionTabText, activeSection === 'main' && styles.sectionTabTextActive]}>Settings</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.sectionTab, activeSection === 'beta' && styles.sectionTabActive]}
          onPress={() => setActiveSection('beta')}
          activeOpacity={0.7}
        >
          <FlaskConical size={13} color={activeSection === 'beta' ? IDE.warning : IDE.muted} />
          <Text style={[styles.sectionTabText, activeSection === 'beta' && styles.sectionTabTextBeta]}>Beta</Text>
        </TouchableOpacity>
      </View>

      {activeSection === 'main' ? (
        <>
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>AI PROVIDER</Text>
              <View style={styles.providerCountBadge}>
                <Text style={styles.providerCountText}>{configuredProviderCount} active</Text>
              </View>
            </View>

            {/* "AI for Free" Shared Key Pool & Quota Floating Window Trigger */}
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: IDE.accent + '14',
                borderWidth: 1,
                borderColor: IDE.accent + '45',
                borderRadius: 12,
                padding: 14,
                marginBottom: 12,
                gap: 12,
              }}
              onPress={() => setShowFreePoolModal(true)}
              activeOpacity={0.75}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    backgroundColor: IDE.accent,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Sparkles size={18} color="#000" />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: IDE.text }}>
                      AI for Free • Shared Key Pool
                    </Text>
                    <View
                      style={{
                        backgroundColor: IDE.accent + '28',
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                        borderRadius: 5,
                      }}
                    >
                      <Text style={{ fontSize: 9, fontWeight: '800', color: IDE.accent }}>
                        RECOMMENDED
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 11, color: IDE.textSecondary, marginTop: 2 }}>
                    {freePoolState.sharedKeys.length} masked pool keys • {freePoolState.sessionTokens.total.toLocaleString()} tokens tracked • User & Admin Quotas
                  </Text>
                </View>
              </View>
              <View
                style={{
                  backgroundColor: IDE.accent,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#000' }}>AI for Free</Text>
              </View>
            </TouchableOpacity>

            <View style={styles.activeProviderCard}>
              <View style={styles.activeProviderTop}>
                <View style={[styles.providerIconLarge, currentProvider?.free ? styles.providerIconFree : styles.providerIconPaid]}>
                  {currentProvider?.free ? <Sparkles size={18} color="#fff" /> : <Globe size={18} color="#fff" />}
                </View>
                <View style={styles.activeProviderInfo}>
                  <View style={styles.providerNameRow}>
                    <Text style={styles.activeProviderName}>{currentProvider?.name ?? 'Unknown'}</Text>
                  </View>
                  <Text style={styles.activeProviderModel}>
                    {currentModel?.name ?? 'No Model'} ({currentModel?.id ?? settings.selectedModel})
                  </Text>
                  {providerInfo?.pricing && (
                    <View style={[
                      styles.pricingBadge,
                      currentProvider?.free ? styles.pricingBadgeFree : styles.pricingBadgePaid,
                    ]}>
                      <Text style={[
                        styles.pricingBadgeText,
                        currentProvider?.free ? styles.pricingTextFree : styles.pricingTextPaid,
                      ]}>
                        {providerInfo.pricing}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              {!needsApiKey && (
                <View style={styles.freeNotice}>
                  <CircleCheck size={14} color={IDE.accent} />
                  <Text style={styles.freeNoticeText}>Ready to use — no key needed</Text>
                </View>
              )}

              {needsApiKey && (
                <View style={styles.keySection}>
                  <View style={styles.keyInputRow}>
                    <Key size={14} color={IDE.muted} />
                    <TextInput
                      style={styles.keyInput}
                      value={currentKeyValue}
                      onChangeText={(v) => {
                        if (currentKeyField) {
                          updateSettings({ [currentKeyField]: v } as any);
                        }
                      }}
                      placeholder={KEY_PLACEHOLDER[settings.selectedProvider] || 'API Key'}
                      placeholderTextColor={IDE.muted}
                      secureTextEntry={!showKeys[settings.selectedProvider]}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity
                      onPress={() => toggleKeyVisibility(settings.selectedProvider)}
                      style={styles.eyeBtn}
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
                      <View style={styles.keyConfigured}>
                        <CircleCheck size={12} color={IDE.accent} />
                        <Text style={styles.keyConfiguredText}>Configured</Text>
                      </View>
                    ) : (
                      <View style={styles.keyMissing}>
                        <Circle size={12} color={IDE.muted} />
                        <Text style={styles.keyMissingText}>Not configured</Text>
                      </View>
                    )}
                    {providerInfo?.endpoint && (
                      <TouchableOpacity
                        style={styles.getKeyBtn}
                        onPress={() => Linking.openURL(providerInfo.endpoint!)}
                        activeOpacity={0.7}
                      >
                        <ExternalLink size={11} color={IDE.primary} />
                        <Text style={styles.getKeyBtnText}>Get Key</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}

              {settings.selectedProvider === 'custom' && (
                <View style={styles.customSection}>
                  <Text style={styles.fieldLabel}>Local Model & LM Studio / Ollama Quick Presets</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                    {[
                      {
                        label: 'LM Studio (1234)',
                        endpoint: 'http://localhost:1234/v1',
                        model: 'lmstudio-community/qwen2.5-coder-14b-instruct',
                      },
                      {
                        label: 'Ollama Local (11434)',
                        endpoint: 'http://localhost:11434/v1',
                        model: 'ollama/qwen2.5-coder:14b',
                      },
                      {
                        label: 'Local Model / vLLM (8000)',
                        endpoint: 'http://localhost:8000/v1',
                        model: 'local-model',
                      },
                    ].map((preset) => {
                      const activePreset = settings.customEndpoint === preset.endpoint;
                      return (
                        <TouchableOpacity
                          key={preset.label}
                          onPress={() => {
                            updateSettings({
                              customEndpoint: preset.endpoint,
                              selectedModel: preset.model,
                            });
                            refreshCustomEndpointModels(preset.endpoint);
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

                  <Text style={styles.fieldLabel}>Endpoint URL (OpenAI /v1 compatible)</Text>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                    <TextInput
                      style={[styles.inputField, { flex: 1 }]}
                      value={settings.customEndpoint}
                      onChangeText={(v) => updateSettings({ customEndpoint: v })}
                      placeholder="https://api.example.com/v1 or http://localhost:1234/v1"
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity
                      onPress={() => refreshCustomEndpointModels(settings.customEndpoint)}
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
                        Chat: POST {resolveOpenAIChatCompletionsUrl(settings.customEndpoint)}
                      </Text>
                      <Text style={{ fontSize: 10, color: IDE.muted, fontFamily: 'monospace' }} numberOfLines={1}>
                        Models: GET {resolveOpenAIModelsUrl(settings.customEndpoint)}
                      </Text>
                      <Text style={{ fontSize: 10, color: IDE.accent }}>
                        {isLocalEndpointUrl(settings.customEndpoint)
                          ? 'Mode: Direct browser fetch (Local LLM)'
                          : 'Mode: CORS-safe server proxy (External API)'}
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
                        paddingVertical: 7,
                        marginBottom: 8,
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
                    </View>
                  )}

                  <Text style={styles.fieldLabel}>Model ID (Fetched or Custom)</Text>
                  <TextInput
                    style={styles.inputField}
                    value={settings.selectedModel}
                    onChangeText={(v) => updateSettings({ selectedModel: v })}
                    placeholder="e.g., gpt-4o, claude-3.7-sonnet, qwen2.5-coder:14b"
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              )}
            </View>

            <View style={styles.providerActions}>
              <TouchableOpacity
                style={styles.changeProviderBtn}
                onPress={() => setShowProviderPicker(!showProviderPicker)}
                activeOpacity={0.7}
              >
                <Text style={styles.changeProviderBtnText}>
                  {showProviderPicker ? 'Hide Providers' : 'Change Provider'}
                </Text>
                {showProviderPicker ? (
                  <ChevronUp size={14} color={IDE.primary} />
                ) : (
                  <ChevronDown size={14} color={IDE.primary} />
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modelSelectBtn}
                onPress={() => setShowModelPicker(!showModelPicker)}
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
                {AI_PROVIDERS.map(p => {
                  const isActive = settings.selectedProvider === p.id;
                  const pInfo = PROVIDER_INFO[p.id];
                  const isExpanded = expandedProviderInfo === p.id;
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
                                {(p.name ?? '').replace(' ★ Kostenlos', '')}
                              </Text>
                              {p.free && (
                                <View style={styles.freePill}>
                                  <Text style={styles.freePillText}>FREE</Text>
                                </View>
                              )}
                            </View>
                            {pInfo?.pricing && (
                              <Text style={styles.providerListPricing}>{pInfo.pricing}</Text>
                            )}
                          </View>
                        </View>
                        <TouchableOpacity
                          onPress={() => setExpandedProviderInfo(isExpanded ? null : p.id)}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          style={styles.providerInfoToggle}
                        >
                          <Info size={14} color={IDE.muted} />
                        </TouchableOpacity>
                      </TouchableOpacity>

                      {isExpanded && pInfo && (
                        <View style={styles.providerInfoExpanded}>
                          <Text style={styles.providerInfoDesc}>{pInfo.desc}</Text>
                          {pInfo.endpoint && (
                            <TouchableOpacity
                              style={styles.providerInfoEndpoint}
                              onPress={() => handleCopyEndpoint(pInfo.endpoint!)}
                              activeOpacity={0.7}
                            >
                              <Copy size={10} color={IDE.muted} />
                              <Text style={styles.providerInfoEndpointText} numberOfLines={1}>
                                {pInfo.endpoint}
                              </Text>
                            </TouchableOpacity>
                          )}
                          {pInfo.modelHint && (
                            <Text style={styles.providerInfoHint}>Recommended: {pInfo.modelHint}</Text>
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
                    placeholder={`Search ${currentProvider?.models?.length ?? 0} models by name or provider ID...`}
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {modelSearchQuery.trim().length > 0 && (
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#FACC15' }}>
                      Found {filteredProviderModels.length} matching model{filteredProviderModels.length === 1 ? '' : 's'} for &quot;{modelSearchQuery.trim()}&quot;
                    </Text>
                  )}
                </View>

                {filteredProviderModels.length === 0 ? (
                  <View style={{ padding: 14, alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 12, color: '#FACC15', fontWeight: '700', textAlign: 'center' }}>
                      {modelSearchQuery.trim()
                        ? `No models matched "${modelSearchQuery}".`
                        : 'No remote models loaded yet for this endpoint.'}
                    </Text>
                    {!modelSearchQuery.trim() && settings.selectedProvider === 'custom' && Boolean(settings.customEndpoint?.trim()) && (
                      <TouchableOpacity
                        onPress={() => refreshCustomEndpointModels(settings.customEndpoint)}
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
                          Fetch Models from Endpoint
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
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>ADDITIONAL API KEYS</Text>
            <Text style={styles.sectionSubtitle}>
              For auto-fallback on rate limits.
            </Text>

            {AI_PROVIDERS.filter(p => p.id !== 'rork' && p.id !== 'custom' && p.id !== settings.selectedProvider).map(p => {
              const keyField = KEY_MAP[p.id] as keyof typeof settings;
              const keyValue = keyField ? (settings[keyField] as string) || '' : '';
              const pInfo = PROVIDER_INFO[p.id];
              return (
                <View key={p.id} style={styles.extraKeyCard}>
                  <View style={styles.extraKeyHeader}>
                    <View style={styles.extraKeyLeft}>
                      <Text style={styles.extraKeyName}>{(p.name ?? '').replace(' ★ Kostenlos', '')}</Text>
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
                      onChangeText={(v) => updateSettings({ [keyField]: v } as any)}
                      placeholder={KEY_PLACEHOLDER[p.id] || '...'}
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
                  {pInfo?.endpoint && !keyValue && (
                    <TouchableOpacity
                      style={styles.getKeyLinkSm}
                      onPress={() => Linking.openURL(pInfo.endpoint!)}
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

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>PERSONA</Text>
            <View style={styles.personaGrid}>
              {PERSONAS.map(p => (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.personaCard, settings.persona === p.id && styles.personaCardActive]}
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

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>EDITOR</Text>
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>Font Size</Text>
              <View style={styles.stepper}>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  onPress={() => updateSettings({ fontSize: Math.max(10, settings.fontSize - 1) })}
                >
                  <Minus size={14} color={IDE.text} />
                </TouchableOpacity>
                <Text style={styles.stepperValue}>{settings.fontSize}px</Text>
                <TouchableOpacity
                  style={styles.stepperBtn}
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

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>BEHAVIOR</Text>
            <View style={styles.settingRow}>
              <View style={styles.settingLabelRow}>
                <Zap size={14} color={IDE.warning} />
                <Text style={styles.settingLabel}>YOLO Mode</Text>
              </View>
              <Switch
                value={settings.yoloMode}
                onValueChange={(v) => updateSettings({ yoloMode: v })}
                trackColor={{ false: IDE.border, true: IDE.warning + '60' }}
                thumbColor={settings.yoloMode ? IDE.warning : IDE.muted}
              />
            </View>
            <Text style={styles.settingHint}>AI creates/edits files without asking.</Text>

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
                <Text style={styles.settingLabel}>Interactive English System Tutorial</Text>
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
              Step-by-step English guide to Normal Chat Mode vs. Agent Mode, YAML Skills, Synapse Graph, and Dual Git.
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
        <Text style={styles.footerText}>Dev0 v1.9</Text>
        <Text style={styles.footerSubtext}>Autonomous AI Software Engineering Workspace & Multi-Agent IDE</Text>
      </View>
    </ScrollView>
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

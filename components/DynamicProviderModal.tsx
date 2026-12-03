import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  Plus,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { IDE } from '@/constants/colors';
import {
  AIProtocolType,
  CustomAuthType,
  DynamicProviderProfile,
} from '@/types';
import {
  exportProviderProfileJson,
  importProvidersFromAnySource,
} from '@/utils/provider-registry';
import { resolveRelativeProviderUrl } from '@/utils/url-safety';

interface DynamicProviderModalProps {
  visible: boolean;
  editingProfile?: DynamicProviderProfile | null;
  existingIds: string[];
  onClose: () => void;
  onSaveProfiles: (
    profiles: DynamicProviderProfile[],
    options?: { detectedApiKey?: string; selectFirst?: boolean },
  ) => void;
  onNotify: (msg: string) => void;
}

const PROTOCOL_OPTIONS: { id: AIProtocolType; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'openai-chat', label: 'OpenAI Chat' },
  { id: 'openai-responses', label: 'Responses' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'cohere', label: 'Cohere' },
  { id: 'ollama', label: 'Ollama' },
  { id: 'custom-format', label: 'Custom Format' },
];

const AUTH_OPTIONS: { id: CustomAuthType; label: string }[] = [
  { id: 'bearer', label: 'Bearer' },
  { id: 'x-api-key', label: 'x-api-key' },
  { id: 'x-goog-api-key', label: 'x-goog-api-key' },
  { id: 'custom-header', label: 'Custom Header' },
  { id: 'none', label: 'None' },
];

export default function DynamicProviderModal({
  visible,
  editingProfile,
  existingIds,
  onClose,
  onSaveProfiles,
  onNotify,
}: DynamicProviderModalProps) {
  const [mode, setMode] = useState<'manual' | 'import'>('manual');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [alternateUrlsText, setAlternateUrlsText] = useState('');
  const [modelsUrl, setModelsUrl] = useState('');
  const [protocol, setProtocol] = useState<AIProtocolType>('auto');
  const [authType, setAuthType] = useState<CustomAuthType>('bearer');
  const [authHeaderName, setAuthHeaderName] = useState('');
  const [authPrefix, setAuthPrefix] = useState('');
  const [defaultModel, setDefaultModel] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [description, setDescription] = useState('');
  const [statelessResponses, setStatelessResponses] = useState(true);

  // Import tab state
  const [importText, setImportText] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<any>(null);

  useEffect(() => {
    if (!visible) return;
    setFeedback(null);
    setImportText('');
    setApiKeyInput('');
    if (editingProfile) {
      setMode('manual');
      setName(editingProfile.name || '');
      setBaseUrl(editingProfile.baseUrl || '');
      setAlternateUrlsText((editingProfile.alternateBaseUrls || []).join(', '));
      setModelsUrl(editingProfile.modelsUrl || '');
      setProtocol(editingProfile.protocol || 'auto');
      setAuthType(editingProfile.authType || 'bearer');
      setAuthHeaderName(editingProfile.authHeaderName || '');
      setAuthPrefix(editingProfile.authPrefix || '');
      setDefaultModel(editingProfile.models?.[0]?.id || '');
      setDescription(editingProfile.description || '');
      setStatelessResponses(editingProfile.storeResponses !== true);
    } else {
      setMode('manual');
      setName('');
      setBaseUrl('');
      setAlternateUrlsText('');
      setModelsUrl('');
      setProtocol('auto');
      setAuthType('bearer');
      setAuthHeaderName('');
      setAuthPrefix('');
      setDefaultModel('');
      setDescription('');
      setStatelessResponses(true);
    }
  }, [visible, editingProfile]);

  const handleSaveManual = () => {
    const cleanName = name.trim();
    const cleanBase = baseUrl.trim();
    if (!cleanName) {
      setFeedback({ ok: false, text: 'Enter a display name for this provider profile.' });
      return;
    }
    if (!cleanBase) {
      setFeedback({ ok: false, text: 'Enter a base API URL (e.g. https://api.provider.com/v1).' });
      return;
    }
    const alternates = alternateUrlsText
      .split(/[\n,]+/)
      .map(s => s.trim())
      .filter(Boolean);

    const modelId = defaultModel.trim();
    const existingModels = editingProfile?.models || [];
    const models = modelId
      ? [
          { id: modelId, name: modelId },
          ...existingModels.filter(m => m.id !== modelId),
        ]
      : existingModels;

    const resolvedModelsUrl = modelsUrl.trim()
      ? resolveRelativeProviderUrl(cleanBase, modelsUrl.trim())
      : undefined;

    const draft: DynamicProviderProfile = {
      ...(editingProfile || {}),
      id: editingProfile?.id || '',
      name: cleanName,
      baseUrl: cleanBase,
      alternateBaseUrls: alternates,
      modelsUrl: resolvedModelsUrl,
      protocol,
      authType,
      authHeaderName: authType === 'custom-header' ? authHeaderName.trim() || undefined : undefined,
      authPrefix: authType === 'custom-header' ? authPrefix : undefined,
      models,
      description: description.trim() || undefined,
      storeResponses: protocol === 'openai-responses' ? !statelessResponses : editingProfile?.storeResponses,
      isCustom: editingProfile?.isCustom !== false,
      preferProxyOnWeb: true,
      supportsModelDiscovery: true,
    };

    onSaveProfiles([draft], {
      detectedApiKey: apiKeyInput.trim() || undefined,
      selectFirst: true,
    });
    onClose();
  };

  const handleImportSubmit = (rawOverride?: string) => {
    const raw = rawOverride ?? importText;
    const result = importProvidersFromAnySource(raw, existingIds);
    if (!result.ok || result.profiles.length === 0) {
      setFeedback({
        ok: false,
        text: result.error || 'Could not import provider profile from the pasted input.',
      });
      return;
    }
    onSaveProfiles(result.profiles, {
      detectedApiKey: result.detectedApiKey,
      selectFirst: true,
    });
    onNotify(
      `Imported ${result.profiles.length} provider profile${result.profiles.length === 1 ? '' : 's'} (${result.sourceKind}).`,
    );
    onClose();
  };

  const handleWebFileUpload = (event: any) => {
    const file = event?.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (text.trim()) {
        setImportText(text);
        handleImportSubmit(text);
      }
    };
    reader.readAsText(file);
    if (event?.target) event.target.value = '';
  };

  const handleExportCurrent = async () => {
    if (!editingProfile) return;
    await Clipboard.setStringAsync(exportProviderProfileJson(editingProfile));
    onNotify(`Copied "${editingProfile.name}" JSON profile to clipboard.`);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {editingProfile ? `Edit Provider · ${editingProfile.name}` : 'Dynamic Provider Registry'}
              </Text>
              <Text style={styles.subtitle}>
                Connect any AI gateway, protocol, or open catalog without hardcoding
              </Text>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel="Close provider registry modal"
            >
              <X size={20} color={IDE.muted} />
            </TouchableOpacity>
          </View>

          {/* Mode Tabs */}
          {!editingProfile && (
            <View style={styles.tabRow}>
              <TouchableOpacity
                style={[styles.tabBtn, mode === 'manual' && styles.tabBtnActive]}
                onPress={() => {
                  setMode('manual');
                  setFeedback(null);
                }}
              >
                <Plus size={14} color={mode === 'manual' ? IDE.primary : IDE.muted} />
                <Text style={[styles.tabText, mode === 'manual' && styles.tabTextActive]}>
                  Create Profile
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabBtn, mode === 'import' && styles.tabBtnActive]}
                onPress={() => {
                  setMode('import');
                  setFeedback(null);
                }}
              >
                <FileCode2 size={14} color={mode === 'import' ? IDE.primary : IDE.muted} />
                <Text style={[styles.tabText, mode === 'import' && styles.tabTextActive]}>
                  Import JSON / cURL / Catalog
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <ScrollView
            style={styles.scrollBody}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {mode === 'manual' ? (
              <View style={styles.formStack}>
                <Text style={styles.label}>Provider Name *</Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. My Gateway, vLLM Cluster, Regional Relay"
                  placeholderTextColor={IDE.muted}
                />

                <Text style={styles.label}>Primary Base / Chat URL *</Text>
                <View style={styles.inputClearRow}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={baseUrl}
                    onChangeText={setBaseUrl}
                    placeholder="https://api.example.com/v1"
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {Boolean(baseUrl) && (
                    <TouchableOpacity
                      style={styles.clearInlineBtn}
                      onPress={() => setBaseUrl('')}
                      accessibilityLabel="Clear Base URL"
                    >
                      <X size={15} color={IDE.muted} />
                    </TouchableOpacity>
                  )}
                </View>

                <Text style={styles.label}>Alternate Fallback URLs (optional, comma-separated)</Text>
                <TextInput
                  style={styles.input}
                  value={alternateUrlsText}
                  onChangeText={setAlternateUrlsText}
                  placeholder="https://alt.example.com/v1, https://eu.example.com/v1"
                  placeholderTextColor={IDE.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <Text style={styles.label}>Models Listing URL (optional — blank auto-probes)</Text>
                <View style={styles.inputClearRow}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={modelsUrl}
                    onChangeText={setModelsUrl}
                    placeholder="Leave blank to auto-probe, or enter full URL / /v1/models"
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {Boolean(modelsUrl) && (
                    <TouchableOpacity
                      style={styles.clearInlineBtn}
                      onPress={() => setModelsUrl('')}
                      accessibilityLabel="Clear Models Listing URL"
                    >
                      <X size={15} color={IDE.muted} />
                    </TouchableOpacity>
                  )}
                </View>

                <Text style={styles.label}>Protocol</Text>
                <View style={styles.chipWrap}>
                  {PROTOCOL_OPTIONS.map(opt => {
                    const active = protocol === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setProtocol(opt.id)}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {protocol === 'openai-responses' && (
                  <View style={styles.switchCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.switchTitle}>Stateless Responses (store: false)</Text>
                      <Text style={styles.switchSub}>
                        Required by Codex CLI and OpenCode gateways using /v1/responses.
                      </Text>
                    </View>
                    <Switch
                      value={statelessResponses}
                      onValueChange={setStatelessResponses}
                      trackColor={{ false: IDE.border, true: IDE.primary + '70' }}
                      thumbColor={statelessResponses ? IDE.primary : IDE.muted}
                    />
                  </View>
                )}

                <Text style={styles.label}>Authentication Header</Text>
                <View style={styles.chipWrap}>
                  {AUTH_OPTIONS.map(opt => {
                    const active = authType === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setAuthType(opt.id)}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {authType === 'custom-header' && (
                  <View style={styles.rowGap}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Header Name</Text>
                      <TextInput
                        style={styles.input}
                        value={authHeaderName}
                        onChangeText={setAuthHeaderName}
                        placeholder="X-API-Token"
                        placeholderTextColor={IDE.muted}
                        autoCapitalize="none"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Prefix (optional)</Text>
                      <TextInput
                        style={styles.input}
                        value={authPrefix}
                        onChangeText={setAuthPrefix}
                        placeholder="Token "
                        placeholderTextColor={IDE.muted}
                        autoCapitalize="none"
                      />
                    </View>
                  </View>
                )}

                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Default Model ID (optional)</Text>
                    <TextInput
                      style={styles.input}
                      value={defaultModel}
                      onChangeText={setDefaultModel}
                      placeholder="e.g. gpt-4o-mini"
                      placeholderTextColor={IDE.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                  {!editingProfile && (
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>API Key (optional)</Text>
                      <TextInput
                        style={styles.input}
                        value={apiKeyInput}
                        onChangeText={setApiKeyInput}
                        placeholder="sk-..."
                        placeholderTextColor={IDE.muted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        secureTextEntry
                      />
                    </View>
                  )}
                </View>

                <Text style={styles.label}>Notes / Description (optional)</Text>
                <TextInput
                  style={styles.input}
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Short description of this gateway"
                  placeholderTextColor={IDE.muted}
                />
              </View>
            ) : (
              <View style={styles.formStack}>
                <View style={styles.importHeaderRow}>
                  <Text style={styles.labelNoMargin}>
                    Paste opencode.json, Codex TOML, Dev0 JSON, cURL, JS, or Python
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {Boolean(importText) && (
                      <TouchableOpacity
                        style={styles.clearTextBtn}
                        onPress={() => {
                          setImportText('');
                          setFeedback(null);
                        }}
                      >
                        <RotateCcw size={13} color={IDE.muted} />
                        <Text style={styles.clearTextBtnLabel}>Clear</Text>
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
                          style={styles.uploadBtn}
                          onPress={() => fileInputRef.current?.click()}
                        >
                          <Upload size={14} color={IDE.primary} />
                          <Text style={styles.uploadBtnText}>Load File</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
                <Text style={styles.helperText}>
                  Supports opencode.json configs, Codex CLI TOML (wire_api = &quot;responses&quot;),
                  Dev0 profiles, models.dev registries, LiteLLM model_list, cURL, JavaScript fetch,
                  Python requests, or raw URLs. Safe declarative parsing only (zero code execution).
                </Text>
                <TextInput
                  style={styles.codeArea}
                  value={importText}
                  onChangeText={setImportText}
                  multiline
                  numberOfLines={8}
                  placeholder={`{\n  "provider": {\n    "openai": {\n      "options": { "baseURL": "https://api.example.com/v1" },\n      "models": { "gpt-5": { "options": { "store": false } } }\n    }\n  }\n}`}
                  placeholderTextColor={IDE.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
            )}

            {feedback && (
              <View style={[styles.feedbackBox, feedback.ok ? styles.feedbackOk : styles.feedbackErr]}>
                {feedback.ok ? (
                  <CheckCircle2 size={15} color={IDE.accent} />
                ) : (
                  <AlertTriangle size={15} color={IDE.warning} />
                )}
                <Text style={[styles.feedbackText, { color: feedback.ok ? IDE.accent : IDE.warning }]}>
                  {feedback.text}
                </Text>
              </View>
            )}
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            {editingProfile && (
              <TouchableOpacity style={styles.exportBtn} onPress={handleExportCurrent}>
                <Download size={15} color={IDE.primary} />
                <Text style={styles.exportBtnText}>Copy JSON</Text>
              </TouchableOpacity>
            )}
            <View style={{ flex: 1 }} />
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.saveBtn}
              onPress={() => (mode === 'manual' ? handleSaveManual() : handleImportSubmit())}
            >
              <Text style={styles.saveBtnText}>
                {mode === 'manual'
                  ? editingProfile
                    ? 'Save Changes'
                    : 'Add Provider'
                  : 'Import Profile(s)'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '88%',
    backgroundColor: IDE.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: IDE.border,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
    gap: 12,
  },
  title: {
    color: IDE.text,
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    color: IDE.muted,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    paddingHorizontal: 10,
  },
  tabBtnActive: {
    backgroundColor: IDE.primary + '1A',
    borderColor: IDE.primary,
  },
  tabText: {
    color: IDE.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextActive: {
    color: IDE.primary,
    fontWeight: '700',
  },
  scrollBody: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 10,
  },
  formStack: {
    gap: 6,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
  },
  label: {
    color: IDE.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  labelNoMargin: {
    color: IDE.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  helperText: {
    color: IDE.muted,
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 4,
  },
  input: {
    minHeight: 44,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: IDE.text,
    fontSize: 13,
  },
  codeArea: {
    minHeight: 148,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    padding: 12,
    color: IDE.text,
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    textAlignVertical: 'top',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: 12,
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  chipActive: {
    backgroundColor: IDE.primary + '20',
    borderColor: IDE.primary,
  },
  chipText: {
    color: IDE.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextActive: {
    color: IDE.primary,
    fontWeight: '700',
  },
  importHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: IDE.primary + '1A',
    borderWidth: 1,
    borderColor: IDE.primary,
  },
  uploadBtnText: {
    color: IDE.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  inputClearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  clearInlineBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  clearTextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  clearTextBtnLabel: {
    color: IDE.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  switchTitle: {
    color: IDE.text,
    fontSize: 13,
    fontWeight: '700',
  },
  switchSub: {
    color: IDE.muted,
    fontSize: 11,
    marginTop: 2,
    lineHeight: 16,
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 6,
  },
  feedbackOk: {
    backgroundColor: IDE.accent + '16',
    borderColor: IDE.accent + '60',
  },
  feedbackErr: {
    backgroundColor: IDE.warning + '16',
    borderColor: IDE.warning + '60',
  },
  feedbackText: {
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    backgroundColor: IDE.bg,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.primary + '60',
  },
  exportBtnText: {
    color: IDE.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  cancelBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  cancelBtnText: {
    color: IDE.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  saveBtn: {
    minHeight: 44,
    paddingHorizontal: 18,
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: IDE.primary,
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});

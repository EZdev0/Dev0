/**
 * Dynamic Zero-Hardcoding Provider Registry for Dev0
 *
 * Allows users to add, edit, duplicate, export, delete, and import ANY AI provider
 * profile at runtime (via raw URL, JSON profile, Open Registry catalog such as
 * models.dev / LiteLLM model_list, cURL, JavaScript, or Python snippets) while keeping
 * 100% backwards compatibility with existing starter profiles and stored API keys.
 */

import {
  AI_PROVIDERS,
  AIProtocolType,
  AIProviderConfig,
  AppSettings,
  CustomAuthType,
  CustomProviderFormat,
  DynamicProviderProfile,
} from '@/types';
import {
  CUSTOM_FORMAT_PRESETS,
  parseScriptOrConfigToCustomFormat,
  sanitizeExtraHeaders,
} from '@/utils/custom-adapter';
import {
  detectEndpointProtocol,
  isLocalEndpointUrl,
  resolveProviderChatUrl,
  resolveProviderModelsUrl,
  resolveRelativeProviderUrl,
} from '@/utils/url-safety';

const ALLOWED_PROTOCOLS = new Set<AIProtocolType>([
  'auto',
  'openai-chat',
  'openai-responses',
  'anthropic',
  'gemini',
  'cohere',
  'ollama',
  'custom-format',
]);

const ALLOWED_AUTH_TYPES = new Set<CustomAuthType>([
  'bearer',
  'x-api-key',
  'x-goog-api-key',
  'custom-header',
  'none',
]);

export function slugifyProviderId(name: string): string {
  const base = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base ? `custom-${base}` : `custom-provider-${Date.now().toString(36)}`;
}

/**
 * Converts a built-in starter `AIProviderConfig` into a `DynamicProviderProfile`.
 */
export function starterConfigToProfile(cfg: AIProviderConfig): DynamicProviderProfile {
  const authType: CustomAuthType =
    cfg.protocol === 'anthropic'
      ? 'x-api-key'
      : cfg.protocol === 'gemini'
        ? 'x-goog-api-key'
        : cfg.protocol === 'ollama' || cfg.id === 'lmstudio' || cfg.id === 'rork'
          ? 'none'
          : 'bearer';
  return {
    id: cfg.id,
    name: cfg.name,
    protocol: cfg.protocol,
    baseUrl: cfg.baseUrl,
    modelsUrl: cfg.modelsUrl,
    docsUrl: cfg.docsUrl,
    pricing: cfg.pricing,
    description: cfg.description,
    keyPlaceholder: cfg.keyPlaceholder,
    preferProxyOnWeb: cfg.preferProxyOnWeb,
    supportsModelDiscovery: cfg.supportsModelDiscovery,
    models: cfg.models || [],
    free: cfg.free,
    keyHint: cfg.keyHint,
    authType,
    isCustom: false,
  };
}

/**
 * Returns the complete unified provider list for Settings, Pickers, and AI Runtime:
 * - Built-in starter profiles (excluding any hidden in `disabledBuiltInProviderIds`,
 *   and overlaid with any user-edited overrides in `customProviders`)
 * - User-created / imported custom profiles from `settings.customProviders`.
 */
export function getEffectiveProviders(
  settings?: Partial<AppSettings> | null,
): DynamicProviderProfile[] {
  const disabledSet = new Set(settings?.disabledBuiltInProviderIds || []);
  const customList = Array.isArray(settings?.customProviders) ? settings!.customProviders : [];
  const customById = new Map<string, DynamicProviderProfile>();
  for (const cp of customList) {
    if (cp && typeof cp.id === 'string' && cp.id.trim()) {
      customById.set(cp.id.trim(), cp);
    }
  }

  const merged: DynamicProviderProfile[] = [];
  const seen = new Set<string>();

  for (const starter of AI_PROVIDERS) {
    if (disabledSet.has(starter.id) && starter.id !== 'rork' && starter.id !== 'custom') {
      continue;
    }
    const override = customById.get(starter.id);
    const baseProfile = override
      ? { ...starterConfigToProfile(starter), ...override, id: starter.id }
      : starterConfigToProfile(starter);

    const localUrlOverride = settings?.localProviderUrls?.[starter.id]?.trim();
    if (localUrlOverride) {
      const isStillLocal = isLocalEndpointUrl(localUrlOverride);
      merged.push({
        ...baseProfile,
        baseUrl: localUrlOverride,
        modelsUrl: resolveProviderModelsUrl(
          localUrlOverride,
          baseProfile.protocol === 'ollama' ? 'ollama' : 'openai-chat',
        ),
        preferProxyOnWeb: !isStillLocal,
      });
    } else {
      merged.push(baseProfile);
    }
    seen.add(starter.id);
  }

  for (const cp of customList) {
    if (!cp || !cp.id || seen.has(cp.id)) continue;
    merged.push({ ...cp, isCustom: true });
    seen.add(cp.id);
  }

  return merged;
}

/**
 * Resolves any provider ID (starter or dynamic custom profile) to its effective profile.
 */
export function resolveProviderProfile(
  settings: Partial<AppSettings> | null | undefined,
  providerId: string,
): DynamicProviderProfile | undefined {
  const all = getEffectiveProviders(settings);
  return all.find(p => p.id === providerId);
}

/**
 * Normalizes and validates a `DynamicProviderProfile` draft before persisting.
 */
export function normalizeProviderProfile(
  draft: Partial<DynamicProviderProfile>,
  existingIds: string[] = [],
): DynamicProviderProfile {
  const rawName = String(draft.name || 'Custom Provider').trim().slice(0, 64) || 'Custom Provider';
  let id = String(draft.id || '').trim();
  if (!id) {
    const candidate = slugifyProviderId(rawName);
    id = existingIds.includes(candidate)
      ? `${candidate}-${Date.now().toString(36).slice(-4)}`
      : candidate;
  }

  const baseUrl = String(draft.baseUrl || '').trim();
  const protocol: AIProtocolType =
    draft.protocol && ALLOWED_PROTOCOLS.has(draft.protocol)
      ? draft.protocol
      : baseUrl
        ? detectEndpointProtocol(baseUrl, 'auto')
        : 'auto';

  const authType: CustomAuthType =
    draft.authType && ALLOWED_AUTH_TYPES.has(draft.authType)
      ? draft.authType
      : protocol === 'anthropic'
        ? 'x-api-key'
        : protocol === 'gemini'
          ? 'x-goog-api-key'
          : protocol === 'ollama'
            ? 'none'
            : 'bearer';

  const alternateBaseUrls = Array.isArray(draft.alternateBaseUrls)
    ? draft.alternateBaseUrls
        .map(u => String(u || '').trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const models = Array.isArray(draft.models)
    ? draft.models
        .filter(m => m && typeof m.id === 'string' && m.id.trim())
        .map(m => ({
          id: m.id.trim(),
          name: String(m.name || m.id).trim(),
        }))
        .slice(0, 200)
    : [];

  const rawModelsUrl = String(draft.modelsUrl || '').trim();
  const resolvedModelsUrl = rawModelsUrl
    ? resolveRelativeProviderUrl(baseUrl, rawModelsUrl)
    : undefined;

  const reasoningVariants = Array.isArray(draft.reasoningVariants)
    ? [...new Set(draft.reasoningVariants.map(v => String(v || '').trim().toLowerCase()).filter(Boolean))].slice(0, 8)
    : undefined;

  const now = Date.now();
  return {
    id,
    name: rawName,
    protocol,
    baseUrl,
    alternateBaseUrls,
    modelsUrl: resolvedModelsUrl,
    docsUrl: String(draft.docsUrl || '').trim() || undefined,
    pricing: String(draft.pricing || 'Custom').trim().slice(0, 40),
    description:
      String(
        draft.description ||
          (baseUrl ? `Dynamic ${protocol} profile (${baseUrl})` : 'User-defined AI provider profile'),
      )
        .trim()
        .slice(0, 220),
    keyPlaceholder: String(draft.keyPlaceholder || 'API Key (optional for local servers)').trim(),
    preferProxyOnWeb: draft.preferProxyOnWeb !== false,
    supportsModelDiscovery: draft.supportsModelDiscovery !== false,
    models: models.length > 0 ? models : [{ id: 'default', name: 'Default Model (default)' }],
    free: Boolean(draft.free),
    keyHint: draft.keyHint,
    authType,
    authHeaderName: draft.authHeaderName ? String(draft.authHeaderName).trim() : undefined,
    authPrefix: typeof draft.authPrefix === 'string' ? draft.authPrefix : undefined,
    extraHeaders: draft.extraHeaders ? sanitizeExtraHeaders(draft.extraHeaders) : undefined,
    requestBodyTemplate: draft.requestBodyTemplate,
    responseTextPath: draft.responseTextPath,
    modelsResponsePath: draft.modelsResponsePath,
    modelIdField: draft.modelIdField,
    modelNameField: draft.modelNameField,
    ...(typeof draft.storeResponses === 'boolean' ? { storeResponses: draft.storeResponses } : {}),
    ...(reasoningVariants && reasoningVariants.length > 0 ? { reasoningVariants } : {}),
    isCustom: draft.isCustom !== false,
    createdAt: draft.createdAt || now,
    updatedAt: now,
  };
}

/**
 * Converts a `DynamicProviderProfile` with custom auth/template settings into a `CustomProviderFormat`
 * so the existing universal proxy and AI runtime can execute it natively.
 */
export function profileToCustomFormat(profile: DynamicProviderProfile): CustomProviderFormat | null {
  const needsCustomFormat =
    profile.protocol === 'custom-format' ||
    Boolean(profile.requestBodyTemplate) ||
    Boolean(profile.responseTextPath) ||
    profile.authType === 'custom-header' ||
    Boolean(profile.extraHeaders && Object.keys(profile.extraHeaders).length > 0);

  if (!needsCustomFormat || !profile.baseUrl) return null;

  const detectedProto = detectEndpointProtocol(
    profile.baseUrl,
    profile.protocol === 'custom-format' ? 'auto' : profile.protocol,
  );
  const preset = CUSTOM_FORMAT_PRESETS[detectedProto] || CUSTOM_FORMAT_PRESETS['openai-chat'];

  const resolvedModelsUrl = profile.modelsUrl
    ? resolveRelativeProviderUrl(profile.baseUrl, profile.modelsUrl)
    : resolveProviderModelsUrl(profile.baseUrl, detectedProto);

  return {
    enabled: true,
    name: profile.name,
    chatUrl:
      profile.protocol === 'custom-format'
        ? profile.baseUrl
        : resolveProviderChatUrl(profile.baseUrl, detectedProto),
    modelsUrl: resolvedModelsUrl,
    method: 'POST',
    authType: profile.authType || preset.authType,
    authHeaderName: profile.authHeaderName || preset.authHeaderName,
    authPrefix: profile.authPrefix ?? preset.authPrefix,
    extraHeaders: sanitizeExtraHeaders(profile.extraHeaders || preset.extraHeaders),
    requestBodyTemplate: profile.requestBodyTemplate || preset.requestBodyTemplate,
    responseTextPath: profile.responseTextPath || preset.responseTextPath,
    modelsResponsePath: profile.modelsResponsePath || preset.modelsResponsePath,
    modelIdField: profile.modelIdField || preset.modelIdField,
    modelNameField: profile.modelNameField || preset.modelNameField,
  };
}

export function upsertProviderProfileInSettings(
  settings: AppSettings,
  draft: Partial<DynamicProviderProfile>,
): { settingsPatch: Partial<AppSettings>; profile: DynamicProviderProfile } {
  const existing = Array.isArray(settings.customProviders) ? settings.customProviders : [];
  const existingIds = getEffectiveProviders(settings).map(p => p.id);
  const profile = normalizeProviderProfile(draft, existingIds);

  const idx = existing.findIndex(p => p.id === profile.id);
  const nextCustom =
    idx >= 0
      ? existing.map((p, i) => (i === idx ? profile : p))
      : [profile, ...existing];

  // If re-enabling a previously disabled starter profile, remove it from disabled list
  const nextDisabled = (settings.disabledBuiltInProviderIds || []).filter(id => id !== profile.id);

  return {
    profile,
    settingsPatch: {
      customProviders: nextCustom,
      disabledBuiltInProviderIds: nextDisabled,
    },
  };
}

export function deleteProviderProfileFromSettings(
  settings: AppSettings,
  providerId: string,
): Partial<AppSettings> {
  if (!providerId || providerId === 'rork' || providerId === 'custom') {
    return {};
  }
  const isBuiltIn = AI_PROVIDERS.some(p => p.id === providerId);
  const nextCustom = (settings.customProviders || []).filter(p => p.id !== providerId);
  const nextDisabled = isBuiltIn
    ? [...new Set([...(settings.disabledBuiltInProviderIds || []), providerId])]
    : settings.disabledBuiltInProviderIds || [];

  const patch: Partial<AppSettings> = {
    customProviders: nextCustom,
    disabledBuiltInProviderIds: nextDisabled,
  };
  if (settings.selectedProvider === providerId) {
    patch.selectedProvider = 'rork';
    patch.selectedModel = 'rork-default';
  }
  return patch;
}

export function exportProviderProfileJson(profile: DynamicProviderProfile): string {
  const { ...safe } = profile;
  return JSON.stringify(
    {
      schema: 'dev0-provider-profile/v1',
      ...safe,
    },
    null,
    2,
  );
}

export interface OpenCatalogImportResult {
  ok: boolean;
  profiles: DynamicProviderProfile[];
  detectedApiKey?: string;
  sourceKind:
    | 'dev0-profile'
    | 'dev0-profile-list'
    | 'opencode-config'
    | 'codex-toml'
    | 'models-dev-catalog'
    | 'litellm-config'
    | 'script-adapter';
  warnings: string[];
  error?: string;
}

function isPlaceholderConfigSecret(val: string): boolean {
  const clean = String(val || '').trim();
  const lower = clean.toLowerCase();
  return (
    !clean ||
    /^\{env:[^}]+\}$/i.test(clean) ||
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
 * Dynamically imports 1 or more provider profiles from ANY supported open format:
 * 1. Dev0 Provider Profile JSON (single object or array)
 * 2. Open Provider Registry JSON (`models.dev/api.json` schema: `{ id: { name, api, models: { ... } } }`)
 * 3. LiteLLM `model_list` JSON (`{ model_list: [{ model_name, litellm_params: { model, api_base } }] }`)
 * 4. cURL / JS fetch / Python requests / raw URL via `parseScriptOrConfigToCustomFormat`
 */
export function importProvidersFromAnySource(
  rawInput: string,
  existingIds: string[] = [],
): OpenCatalogImportResult {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      profiles: [],
      sourceKind: 'dev0-profile',
      warnings: [],
      error: 'Paste a provider URL, cURL/JS/Python snippet, Dev0 JSON profile, or Open Registry JSON.',
    };
  }

  // Try structured JSON catalogs first
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(trimmed);

      // A. Array of provider profiles
      if (Array.isArray(parsed)) {
        const profiles: DynamicProviderProfile[] = [];
        for (const item of parsed.slice(0, 50)) {
          if (item && typeof item === 'object' && (item.baseUrl || item.chatUrl || item.api)) {
            profiles.push(
              normalizeProviderProfile(
                {
                  ...item,
                  baseUrl: item.baseUrl || item.chatUrl || item.api,
                  isCustom: true,
                },
                [...existingIds, ...profiles.map(p => p.id)],
              ),
            );
          }
        }
        if (profiles.length > 0) {
          return {
            ok: true,
            profiles,
            sourceKind: 'dev0-profile-list',
            warnings: [],
          };
        }
      }

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        // A2. OpenCode config (`opencode.json`: `{ provider: { <key>: { npm, name, options: { baseURL, apiKey }, models: { ... } } } }`)
        if (parsed.provider && typeof parsed.provider === 'object' && !Array.isArray(parsed.provider)) {
          const openCodeProfiles: DynamicProviderProfile[] = [];
          let detectedApiKey: string | undefined;

          for (const [provKey, rawEntry] of Object.entries(parsed.provider)) {
            if (openCodeProfiles.length >= 30) break;
            if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
            const entry = rawEntry as Record<string, any>;
            const opts = (entry.options && typeof entry.options === 'object' ? entry.options : {}) as Record<string, any>;
            const rawBase = String(
              opts.baseURL || opts.baseUrl || opts.base_url || entry.baseURL || entry.baseUrl || entry.api || '',
            ).trim();
            if (!rawBase || !/^https?:\/\//i.test(rawBase)) continue;

            const rawKey = String(opts.apiKey || opts.api_key || entry.apiKey || '').trim();
            if (rawKey && !isPlaceholderConfigSecret(rawKey) && !detectedApiKey) {
              detectedApiKey = rawKey;
            }

            const modelsList: { id: string; name: string }[] = [];
            let inferredStoreResponses: boolean | undefined =
              typeof opts.store === 'boolean' ? opts.store : undefined;
            const variantSet = new Set<string>();

            if (entry.models && typeof entry.models === 'object' && !Array.isArray(entry.models)) {
              for (const [mId, mObj] of Object.entries(entry.models)) {
                if (modelsList.length >= 80) break;
                const mRec = (mObj && typeof mObj === 'object' ? mObj : {}) as Record<string, any>;
                const mName = typeof mRec.name === 'string' && mRec.name.trim() ? mRec.name.trim() : mId;
                modelsList.push({ id: mId, name: mName });
                if (mRec.options && typeof mRec.options.store === 'boolean' && inferredStoreResponses === undefined) {
                  inferredStoreResponses = mRec.options.store;
                }
                if (mRec.variants && typeof mRec.variants === 'object') {
                  for (const vk of Object.keys(mRec.variants)) {
                    variantSet.add(vk.toLowerCase());
                  }
                }
              }
            }

            const npmPkg = String(entry.npm || '').toLowerCase();
            let inferredProtocol: AIProtocolType;
            if (npmPkg.includes('anthropic')) {
              inferredProtocol = 'anthropic';
            } else if (npmPkg.includes('google') || npmPkg.includes('gemini')) {
              inferredProtocol = 'gemini';
            } else if (
              inferredStoreResponses === false ||
              /\/responses$/i.test(rawBase) ||
              (npmPkg === '@ai-sdk/openai' && !/\/chat\/completions$/i.test(rawBase))
            ) {
              inferredProtocol = 'openai-responses';
            } else {
              inferredProtocol = detectEndpointProtocol(rawBase, 'auto');
            }

            const hostName = (() => {
              try {
                return new URL(rawBase).hostname;
              } catch {
                return provKey;
              }
            })();

            openCodeProfiles.push(
              normalizeProviderProfile(
                {
                  name: String(entry.name || `${hostName} (${provKey})`).trim(),
                  baseUrl: rawBase,
                  protocol: inferredProtocol,
                  models: modelsList,
                  storeResponses: inferredStoreResponses,
                  reasoningVariants: variantSet.size > 0 ? Array.from(variantSet) : undefined,
                  description: `Imported from opencode.json (${inferredProtocol}, ${modelsList.length} model${modelsList.length === 1 ? '' : 's'})`,
                  isCustom: true,
                },
                [...existingIds, ...openCodeProfiles.map(p => p.id)],
              ),
            );
          }

          if (openCodeProfiles.length > 0) {
            return {
              ok: true,
              profiles: openCodeProfiles,
              detectedApiKey,
              sourceKind: 'opencode-config',
              warnings: [],
            };
          }
        }

        // B. LiteLLM `model_list` JSON format
        if (Array.isArray(parsed.model_list) && parsed.model_list.length > 0) {
          const groupedByBase = new Map<string, { name: string; models: { id: string; name: string }[] }>();
          for (const entry of parsed.model_list.slice(0, 100)) {
            const params = entry?.litellm_params || {};
            const base = String(params.api_base || params.base_url || '').trim();
            const rawModel = String(params.model || entry?.model_name || '').trim();
            if (!base || !rawModel) continue;
            const modelId = rawModel.includes('/') ? rawModel.split('/').slice(1).join('/') : rawModel;
            const existing = groupedByBase.get(base) || {
              name: (() => {
                try {
                  return new URL(base).hostname;
                } catch {
                  return 'LiteLLM Provider';
                }
              })(),
              models: [],
            };
            existing.models.push({ id: modelId, name: entry?.model_name || modelId });
            groupedByBase.set(base, existing);
          }
          const profiles: DynamicProviderProfile[] = [];
          for (const [baseUrl, info] of groupedByBase.entries()) {
            profiles.push(
              normalizeProviderProfile(
                {
                  name: info.name,
                  baseUrl,
                  protocol: detectEndpointProtocol(baseUrl, 'auto'),
                  models: info.models,
                  description: `Imported from LiteLLM model_list (${info.models.length} models)`,
                  isCustom: true,
                },
                [...existingIds, ...profiles.map(p => p.id)],
              ),
            );
          }
          if (profiles.length > 0) {
            return {
              ok: true,
              profiles,
              sourceKind: 'litellm-config',
              warnings: [],
            };
          }
        }

        // C. Single Dev0 Provider Profile JSON
        if (parsed.schema === 'dev0-provider-profile/v1' || parsed.baseUrl || parsed.chatUrl) {
          const single = normalizeProviderProfile(
            {
              ...parsed,
              baseUrl: parsed.baseUrl || parsed.chatUrl,
              isCustom: true,
            },
            existingIds,
          );
          return {
            ok: true,
            profiles: [single],
            sourceKind: 'dev0-profile',
            warnings: [],
          };
        }

        // D. `models.dev/api.json`-style open registry object: { providerKey: { name, api, doc, models: { id: { name } } } }
        const catalogProfiles: DynamicProviderProfile[] = [];
        for (const [key, val] of Object.entries(parsed)) {
          if (catalogProfiles.length >= 40) break;
          if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
          const entry = val as Record<string, any>;
          const apiUrl = String(entry.api || entry.baseUrl || entry.base_url || '').trim();
          if (!apiUrl || !/^https?:\/\//i.test(apiUrl)) continue;
          const modelsList: { id: string; name: string }[] = [];
          if (entry.models && typeof entry.models === 'object' && !Array.isArray(entry.models)) {
            for (const [mId, mObj] of Object.entries(entry.models)) {
              if (modelsList.length >= 60) break;
              const mName =
                mObj && typeof mObj === 'object' && typeof (mObj as any).name === 'string'
                  ? (mObj as any).name
                  : mId;
              modelsList.push({ id: mId, name: mName });
            }
          }
          catalogProfiles.push(
            normalizeProviderProfile(
              {
                name: String(entry.name || key).trim(),
                baseUrl: apiUrl,
                docsUrl: typeof entry.doc === 'string' ? entry.doc : undefined,
                protocol: detectEndpointProtocol(apiUrl, 'auto'),
                models: modelsList,
                description: `Imported from Open Registry (${modelsList.length} models)`,
                isCustom: true,
              },
              [...existingIds, ...catalogProfiles.map(p => p.id)],
            ),
          );
        }
        if (catalogProfiles.length > 0) {
          return {
            ok: true,
            profiles: catalogProfiles,
            sourceKind: 'models-dev-catalog',
            warnings: [],
          };
        }
      }
    } catch {
      // Fall through to TOML or cURL/JS/Python/URL parser
    }
  }

  // E. Codex CLI / TOML config parser (`base_url = "..."`, `wire_api = "responses"`, `[model_providers.*]`)
  const looksLikeCodexToml =
    /(?:^|\n)\s*(?:wire_api|base_url|model_provider|model_reasoning_effort|\[model_providers\.)/i.test(trimmed) &&
    !/(^|\n)\s*curl\s+/i.test(trimmed);

  if (looksLikeCodexToml) {
    const baseUrlMatch = trimmed.match(/(?:^|\n)\s*base_url\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    if (baseUrlMatch && baseUrlMatch[1]) {
      const baseUrl = baseUrlMatch[1].trim();
      const wireApiMatch = trimmed.match(/(?:^|\n)\s*wire_api\s*=\s*['"]([^'"]+)['"]/i);
      const nameMatch =
        trimmed.match(/(?:^|\n)\s*name\s*=\s*['"]([^'"]+)['"]/i) ||
        trimmed.match(/\[model_providers\.([^\]]+)\]/i);
      const modelMatch = trimmed.match(/(?:^|\n)\s*model\s*=\s*['"]([^'"]+)['"]/i);
      const reasoningMatch = trimmed.match(/(?:^|\n)\s*model_reasoning_effort\s*=\s*['"]([^'"]+)['"]/i);
      const apiKeyMatch = trimmed.match(/(?:^|\n)\s*(?:api_key|bearer_token)\s*=\s*['"]([^'"]+)['"]/i);

      const wireApi = (wireApiMatch?.[1] || '').trim().toLowerCase();
      const protocol: AIProtocolType =
        wireApi === 'responses'
          ? 'openai-responses'
          : wireApi === 'chat'
            ? 'openai-chat'
            : detectEndpointProtocol(baseUrl, 'auto');

      const hostName = (() => {
        try {
          return new URL(baseUrl).hostname;
        } catch {
          return 'Codex Gateway';
        }
      })();
      const detectedApiKey =
        apiKeyMatch?.[1] && !isPlaceholderConfigSecret(apiKeyMatch[1])
          ? apiKeyMatch[1].trim()
          : undefined;

      const profile = normalizeProviderProfile(
        {
          name: (nameMatch?.[1] || hostName).trim(),
          baseUrl,
          protocol,
          storeResponses: protocol === 'openai-responses' ? false : undefined,
          reasoningVariants: reasoningMatch?.[1] ? [reasoningMatch[1].trim().toLowerCase()] : undefined,
          models: modelMatch?.[1]
            ? [{ id: modelMatch[1].trim(), name: modelMatch[1].trim() }]
            : [],
          description: `Imported from Codex TOML (${protocol})`,
          isCustom: true,
        },
        existingIds,
      );

      return {
        ok: true,
        profiles: [profile],
        detectedApiKey,
        sourceKind: 'codex-toml',
        warnings: [],
      };
    }
  }

  // Fallback: parse cURL / JS fetch / Python requests / raw URL
  const parsedScript = parseScriptOrConfigToCustomFormat(trimmed);
  if (!parsedScript.ok) {
    return {
      ok: false,
      profiles: [],
      sourceKind: 'script-adapter',
      warnings: parsedScript.warnings,
      error: parsedScript.error || 'Could not parse provider profile or script.',
    };
  }

  const fmt = parsedScript.format;
  const profile = normalizeProviderProfile(
    {
      name: fmt.name,
      baseUrl: fmt.chatUrl,
      modelsUrl: fmt.modelsUrl,
      protocol:
        parsedScript.sourceType === 'url'
          ? parsedScript.detectedProtocol
          : 'custom-format',
      authType: fmt.authType,
      authHeaderName: fmt.authHeaderName,
      authPrefix: fmt.authPrefix,
      extraHeaders: fmt.extraHeaders,
      requestBodyTemplate:
        parsedScript.sourceType === 'url' ? undefined : fmt.requestBodyTemplate,
      responseTextPath:
        parsedScript.sourceType === 'url' ? undefined : fmt.responseTextPath,
      modelsResponsePath: fmt.modelsResponsePath,
      modelIdField: fmt.modelIdField,
      modelNameField: fmt.modelNameField,
      models: parsedScript.detectedModel
        ? [{ id: parsedScript.detectedModel, name: parsedScript.detectedModel }]
        : [],
      description: `Imported via ${parsedScript.sourceType.toUpperCase()} (${parsedScript.detectedProtocol})`,
      isCustom: true,
    },
    existingIds,
  );

  return {
    ok: true,
    profiles: [profile],
    detectedApiKey: parsedScript.detectedApiKey,
    sourceKind: 'script-adapter',
    warnings: parsedScript.warnings,
  };
}

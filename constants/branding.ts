/**
 * Canonical Brand Constants, Display-Name Mappers & 8-State AI Access Status Engine
 *
 * Single source of truth for EZdev branding:
 * - Public product name: EZdev
 * - Autonomous coding agent inside EZdev: Dev0 Agent
 * - Built-in zero-setup AI provider: EZdev Free AI
 * - Never exposes raw internal IDs like `rork-default` in user-facing surfaces.
 */

export const PRODUCT_NAME = 'EZdev';
export const AGENT_NAME = 'Dev0 Agent';
export const FREE_PROVIDER_LABEL = 'EZdev Free AI';
export const APP_VERSION_LABEL = 'EZdev 1.9';
export const SUPPORT_EMAIL = 'EZdev-info@proton.me';

/**
 * Maps internal provider IDs to clean, human-readable display names.
 */
export function getProviderDisplayName(providerId: string, fallbackName?: string): string {
  const id = (providerId || '').trim().toLowerCase();
  if (id === 'rork' || id === 'rork-default' || id === 'studio-ai') {
    return FREE_PROVIDER_LABEL;
  }
  if (fallbackName && fallbackName.trim()) {
    return fallbackName
      .replace(/Studio AI \(Dev0 Free\)/gi, FREE_PROVIDER_LABEL)
      .replace(/Dev0 Studio AI \(Free\)/gi, FREE_PROVIDER_LABEL)
      .trim();
  }
  return providerId || FREE_PROVIDER_LABEL;
}

/**
 * Formats model names cleanly without leaking raw internal identifiers such as `rork-default`.
 */
export function getModelDisplayName(modelId: string, fallbackName?: string): string {
  const cleanId = (modelId || '').trim();
  if (!cleanId || cleanId === 'rork-default') {
    return FREE_PROVIDER_LABEL;
  }
  if (fallbackName && fallbackName.trim()) {
    const cleaned = fallbackName
      .replace(/Dev0 Studio AI \(Free\)/gi, FREE_PROVIDER_LABEL)
      .replace(/Studio AI \(Dev0 Free\)/gi, FREE_PROVIDER_LABEL)
      .replace(/\(rork-default\)/gi, '')
      .trim();
    return cleaned || cleanId;
  }
  return cleanId;
}

/**
 * Returns whether the currently active provider supports configurable Reasoning Effort controls.
 */
export function providerSupportsReasoningEffort(providerId: string): boolean {
  const id = (providerId || '').trim().toLowerCase();
  return id !== 'rork';
}

export type AiAccessStatusKind =
  | 'loading'
  | 'guest_available'
  | 'guest_login_required'
  | 'authenticated_available'
  | 'quota_exhausted'
  | 'provider_unavailable'
  | 'custom_provider_ready'
  | 'error';

export interface AiAccessStatusInput {
  isLoading?: boolean;
  selectedProvider: string;
  providerDisplayName?: string;
  hasCustomKeyOrLocalReady: boolean;
  isAuthenticated: boolean;
  requiresLoginForFreeAi?: boolean;
  quotaExhausted?: boolean;
  providerUnavailable?: boolean;
  errorMessage?: string;
}

export interface AiAccessStatusDescriptor {
  kind: AiAccessStatusKind;
  tone: 'ok' | 'info' | 'warning' | 'error';
  headline: string;
  explanation: string;
  ctaLabel: string;
  ctaAction: 'none' | 'sign_in' | 'add_provider' | 'retry';
}

/**
 * Deterministic 8-state AI & Guest availability resolver shared by Chat and Settings.
 * Eliminates contradictory claims ("0 masked pool keys" vs "Completely free" vs "Ready").
 */
export function resolveAiAccessStatus(
  input: AiAccessStatusInput,
): AiAccessStatusDescriptor {
  if (input.isLoading) {
    return {
      kind: 'loading',
      tone: 'info',
      headline: 'Checking AI provider availability...',
      explanation: 'Verifying your active EZdev workspace configuration.',
      ctaLabel: 'Please wait',
      ctaAction: 'none',
    };
  }

  if (input.errorMessage) {
    return {
      kind: 'error',
      tone: 'error',
      headline: 'AI provider connection error',
      explanation: input.errorMessage,
      ctaLabel: 'Check provider settings',
      ctaAction: 'retry',
    };
  }

  if (input.quotaExhausted) {
    return {
      kind: 'quota_exhausted',
      tone: 'warning',
      headline: 'Free usage limit reached',
      explanation:
        'The shared free quota is temporarily exhausted. Wait a moment or connect your own API key or local LM Studio / Ollama server.',
      ctaLabel: 'Add Own Provider',
      ctaAction: 'add_provider',
    };
  }

  if (input.providerUnavailable) {
    return {
      kind: 'provider_unavailable',
      tone: 'warning',
      headline: 'Selected provider is not configured',
      explanation:
        'Enter an API key or local endpoint for the selected provider, or switch back to EZdev Free AI.',
      ctaLabel: 'Configure Provider',
      ctaAction: 'add_provider',
    };
  }

  const isBuiltInFree = input.selectedProvider === 'rork';

  if (!isBuiltInFree && input.hasCustomKeyOrLocalReady) {
    const label = getProviderDisplayName(input.selectedProvider, input.providerDisplayName);
    return {
      kind: 'custom_provider_ready',
      tone: 'ok',
      headline: `${label} is ready`,
      explanation:
        'Requests go through your configured provider. Personal API keys stay stored only in this browser.',
      ctaLabel: 'Manage Providers',
      ctaAction: 'none',
    };
  }

  if (isBuiltInFree && !input.isAuthenticated && input.requiresLoginForFreeAi) {
    return {
      kind: 'guest_login_required',
      tone: 'warning',
      headline: 'Sign in required for Free AI',
      explanation:
        'Sign in with Google to use EZdev Free AI and save your sandbox projects across sessions.',
      ctaLabel: 'Sign in with Google',
      ctaAction: 'sign_in',
    };
  }

  if (isBuiltInFree && input.isAuthenticated) {
    return {
      kind: 'authenticated_available',
      tone: 'ok',
      headline: `${FREE_PROVIDER_LABEL} is ready`,
      explanation:
        'Free within shared usage limits. Your sandbox projects sync to your signed-in account.',
      ctaLabel: 'Open AI Chat',
      ctaAction: 'none',
    };
  }

  return {
    kind: 'guest_available',
    tone: 'ok',
    headline: `${FREE_PROVIDER_LABEL} is ready (Guest Mode)`,
    explanation:
      'Free within shared usage limits — no API key needed. Guest projects stay only in this browser until you sign in with Google.',
    ctaLabel: 'Sign in to Save Projects',
    ctaAction: 'sign_in',
  };
}

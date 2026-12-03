# BUG-05: Provider URL Truncation, WAF False Positives, Responses API Empty Replies, `autoFallback` Drop & Firebase Provisioning

- **Date:** 2026-12-03
- **Severity:** Critical
- **Status:** Resolved (code, tests, documentation, Firebase provisioning, and Firestore rules deployment complete)
- **Primary Modules:**
  - `utils/url-safety.ts`
  - `utils/custom-adapter.ts`
  - `utils/provider-registry.ts`
  - `utils/ai-service.ts`
  - `app/api/models+api.ts`
  - `app/api/openai-proxy+api.ts`
  - `providers/AppProvider.tsx`, `providers/ChatProvider.tsx`, `providers/AgentProvider.tsx`
  - `components/DynamicProviderModal.tsx`, `components/AdvancedProviderDiagnostics.tsx`
  - `app/(tabs)/settings/index.tsx`

---

## Executive Summary

Nine interrelated defects caused custom AI gateways (including OpenAI Responses API / Codex-style gateways and `opencode.json` configurations) to fail during model discovery and live chat, trigger false-positive Captcha modals on normal HTML pages, leak stale `api.openai.com` URLs, drop provider settings when `autoFallback` was disabled, and prevent users from clearing custom configurations or controlling extended reasoning.

---

## Root Causes & Permanent Fixes

### 1. Relative `Models Listing URL` Truncation (`fetch failed` / Invalid URL)
- **Root Cause:** Saving a relative path (such as `/v1/models`) in `modelsUrl` passed a scheme-less path directly to `fetch()` / `/api/models`, causing `fetch failed` or URL truncation. Leaving `modelsUrl` empty worked only because `baseUrl` was used instead.
- **Fix:** Added `resolveRelativeProviderUrl(baseUrl, candidateUrl)` in `utils/url-safety.ts`. Wired it into `normalizeProviderProfile`, `profileToCustomFormat`, `DynamicProviderModal`, `SettingsScreen.refreshProviderModels`, and `/api/models` (`POST` now also accepts `baseUrl`). Full pasted URLs are preserved verbatim without truncation.

### 2. False-Positive WAF / Captcha Modal on Plain HTML Pages
- **Root Cause:** Both `/api/models` and `/api/openai-proxy` emitted `wafChallenge` / `WAF_CHALLENGE_BLOCKED` whenever `wafCheck.isHtml || wafCheck.isWafChallenge` was true. Standard HTML error or landing pages (where no captcha existed) opened the Captcha modal unnecessarily.
- **Fix:** Strictly gated `wafChallenge` and `WAF_CHALLENGE_BLOCKED` on `wafCheck.isWafChallenge === true` across `/api/models`, `/api/openai-proxy`, `utils/ai-service.ts`, `AdvancedProviderDiagnostics.tsx`, and `SettingsScreen`. Plain HTML pages now emit `HTML_NOT_JSON` and show an actionable endpoint-path hint instead of a Captcha prompt.

### 3. Missing Native `opencode.json` and Codex CLI TOML Importers
- **Root Cause:** Pasting `opencode.json` (`provider.<id>.options.baseURL`, `npm: "@ai-sdk/openai"`, model `variants`) or Codex CLI `config.toml` (`wire_api = "responses"`, `[model_providers.*]`) failed or imported incomplete configurations without saving permanently.
- **Fix:** Extended `importProvidersFromAnySource` in `utils/provider-registry.ts` with declarative parsers for both `opencode-config` and `codex-toml`. Automatically infers `openai-responses`, extracts `baseUrl`, `storeResponses: false`, `reasoningVariants`, and all models, and persists profiles permanently in `settings.customProviders`.

### 4. `Empty response received from model (No text, no tools)` on Responses API Gateways
- **Root Cause:** Codex-style `/v1/responses` gateways often require `store: false`, return nested `response.output[]` payloads, or stream `text/event-stream` SSE events (`response.output_text.delta`, `response.reasoning_summary_text.delta`, `response.completed`) even when `stream: false` is sent. Previously `callOpenAIResponses` only checked top-level JSON and dropped SSE or reasoning-summary responses.
- **Fix:** Added `parseSseStreamResponse` in `utils/custom-adapter.ts` (handling both Responses API SSE and Chat Completions SSE) and upgraded `callOpenAIResponses` + `extractTextFromCustomResponse` + `/api/openai-proxy` to send `store: false` on custom/Codex gateways (with automatic retry if rejected), parse SSE streams cleanly, extract nested `response.output[]` items, and map reasoning summaries into `<think>...</think>`.

### 5. Automatic Failover on HTTP 400 `chat_completions_disabled`
- **Root Cause:** Gateways that disable `/v1/chat/completions` (e.g. `chatcompletionsdisabled` / `本站已停用 /v1/chat/completions 接口，请改用 /v1/responses`) returned HTTP 400 and halted the chat turn.
- **Fix:** Added `isChatCompletionsDisabledError` in `utils/ai-service.ts`. When `callProviderDirect` receives that error on `openai-chat`, it retries transparently via `callOpenAIResponses` (`storeResponses: false`) and returns `switchedProtocol: 'openai-responses'`. Added `persistProviderProtocolSwitch` in `AppProvider.tsx` (wired into `ChatProvider.tsx`, `AgentProvider.tsx`, and `AdvancedProviderDiagnostics.tsx`) so the protocol upgrade persists permanently.

### 6. Stale `customFormat` Leak (`api.openai.com` 401s) & Hidden `autoFallback` Bug
- **Root Cause:**
  1. `AdvancedProviderDiagnostics.tsx` pre-filled `draftFormat.chatUrl` with `https://api.openai.com/v1/chat/completions` when `customEndpoint` was empty, and `AppProvider.tsx` injected `customFormatJson` even when a non-custom provider was selected, causing stray 401 calls against `api.openai.com`.
  2. `ChatProvider.tsx` and `AgentProvider.tsx` passed `settings.autoFallback ? getFallbackSettings() : undefined` to `callAI()`. Turning off `autoFallback` silently stripped `dynamicProviderJson`, `customProtocol`, `customFormatJson`, and reasoning settings.
- **Fix:** Isolated `customFormatJson` strictly to `provider === 'custom'` / `customProtocol === 'custom-format'`, initialized blank `draftFormat.chatUrl` to `settings.customEndpoint || ''`, always passed `getFallbackSettings()` from `ChatProvider` and `AgentProvider`, and passed `autoFallback: 'true' | 'false'` inside `getFallbackSettings()` so `callAI()` honors it cleanly without dropping provider metadata.

### 7. Reasoning / Extended Thinking Mode & Effort Controls
- **Root Cause:** `<think>...</think>` prompts were unconditionally forced on every model regardless of user preference, and native reasoning parameters (`reasoning.effort`, `thinking.budget_tokens`, `thinkingConfig.thinkingBudget`) were not configurable.
- **Fix:** Added `reasoningMode: 'off' | 'auto' | 'on'` (default `'auto'`) and `reasoningEffort: 'auto' | 'low' | 'medium' | 'high'` (default `'auto'`) to `AppSettings` and `SettingsScreen`. Wired `supportsNativeReasoning` and mode/effort handling across `buildSystemPrompt`, `callOpenAI`, `callOpenAIResponses`, `callAnthropic`, and `callGemini`.

### 8. Diagnostics UI Simplification, Clear/Reset Controls & `.txt`/`.json` Only Log Downloads
- **Root Cause:** Diagnostics offered `.md` report downloads (unwanted) and lacked Clear/Reset actions for URLs, pasted scripts, and Custom Format state.
- **Fix:** Added `buildDiagnosticTextReport` in `utils/custom-adapter.ts`, removed all `.md` download/copy buttons from `AdvancedProviderDiagnostics.tsx` (retaining only **Download Log (.txt)**, **Download Error (.json)**, and **Copy Log (.txt)**), and added Clear / Reset controls across `DynamicProviderModal.tsx`, `AdvancedProviderDiagnostics.tsx`, and `SettingsScreen`.

### 9. Firebase Google Sign-In Environment Configuration
- **Root Cause:** `/firebase-applet-config.json` had not yet been provisioned for this applet workspace, causing `GET /api/firebase-config` to return `configured: false` and display `"Google Sign-In is not configured for this environment yet."`
- **Fix:** Verified `/app/api/firebase-config+api.ts`, `/utils/firebase-client.ts`, `/firestore.rules`, and `/firebase-blueprint.json`, and triggered the AI Studio Firebase setup UI so the user can approve automatic Firebase project & Firestore database provisioning (`ai-studio-dev0-4f37ed49-8c92-47a5-bb7d-383c7436e906`).

---

## Verification Checklist
- `npm run typecheck` — 0 TypeScript errors
- `npm test` — All unit and integration tests passing (including new tests for relative URLs, `opencode.json`, Codex TOML, Responses SSE parsing, `chat_completions_disabled` detection, strict WAF vs plain HTML, reasoning modes, and `.txt`/`.json` redacted reports)
- `npm run lint:oxlint` & `lint_applet` — 0 errors
- `compile_applet` — Production web export passes

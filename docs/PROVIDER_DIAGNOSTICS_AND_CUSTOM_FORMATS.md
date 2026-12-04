# Dev0 — Dynamic Provider Registry, Interactive WAF / Captcha Verification & Custom Formats

This guide documents Dev0's **zero-hardcoding Dynamic Provider Registry**, universal **multi-protocol AI adapter**, **Interactive WAF / Captcha Verification Flow** (for Aliyun WAF, Cloudflare, AWS WAF, and similar bot challenges), **Advanced Live Diagnostics & Auto-Probe**, and **AAA Mobile & Desktop UI Standards**.

---

## 1. Dynamic Provider Registry (Zero Hardcoding)

Dev0 ships with starter presets for convenience, but **no provider is hardcoded as required or immutable**. Any AI provider or self-hosted gateway can be added, edited, duplicated, exported, deleted, or imported at runtime from **Settings → AI Provider → Add / Import Provider**.

### 1.1 Supported Import Sources
| Source Format | How to Import | What Dev0 Extracts |
|---|---|---|
| **Dev0 JSON Profile / Bundle** | Paste JSON or upload `.json` | Full `DynamicProviderProfile` (name, protocol, base URL, alternate fallback URLs, auth header, extra headers, custom body/response paths, default models) |
| **`opencode.json` Config** | Paste JSON or upload `opencode.json` | Provider base URL (`options.baseURL`), API key, `openai-responses` inference, `store: false`, model list, and `reasoningVariants` |
| **Codex CLI `config.toml`** | Paste TOML or upload `.toml` | `[model_providers.*]` `base_url`, `wire_api = "responses"`, `model`, and stateless Responses mode (`storeResponses: false`) |
| **Open Catalog (`models.dev/api.json`)** | Paste JSON or upload catalog export | Provider ID, display name, API base URL, model list, docs URL |
| **LiteLLM `model_list` JSON** | Paste JSON array or `{ "model_list": [...] }` | Groups models by `api_base`, infers protocol, creates clean provider profiles automatically |
| **cURL / JavaScript / Python / Raw URL** | Paste snippet or upload `.sh` / `.js` / `.py` / `.txt` | Declaratively parses endpoint URL, HTTP method, auth header style, extra headers, model ID, and JSON request body template without executing code |

### 1.2 `DynamicProviderProfile` JSON Schema
```json
{
  "id": "custom-my-gateway",
  "name": "My AI Gateway",
  "protocol": "openai-chat",
  "baseUrl": "https://api.example.com/v1",
  "alternateBaseUrls": ["https://backup.example.com/v1"],
  "modelsUrl": "https://api.example.com/v1/models",
  "authType": "bearer",
  "authHeaderName": "Authorization",
  "authPrefix": "Bearer ",
  "extraHeaders": {
    "X-Title": "Dev0"
  },
  "models": [
    { "id": "my-model-1", "name": "My Model 1" }
  ],
  "isCustom": true
}
```

---

## 2. Supported Wire Protocols (All Major APIs)

Dev0 supports all major AI wire protocols across both live model discovery (`/api/models`) and chat/tool execution (`/api/openai-proxy` + `utils/ai-service.ts`):

| Protocol ID | Chat Endpoint Pattern | Models Discovery Endpoint | Auth Header |
|---|---|---|---|
| `auto` | Auto-detected from URL | Auto-probes `/v1/models`, `/models`, `/v1beta/models`, `/api/tags` | Auto-matched |
| `openai-chat` | `/v1/chat/completions` (Perplexity: `/chat/completions`) | `/v1/models` | `Authorization: Bearer <key>` |
| `openai-responses` | `/v1/responses` | `/v1/models` | `Authorization: Bearer <key>` |
| `anthropic` | `/v1/messages` | `/v1/models` | `x-api-key` + `anthropic-version: 2023-06-01` |
| `gemini` | `/v1beta/models/{model}:generateContent` | `/v1beta/models` | `x-goog-api-key` (never in URL query string) |
| `cohere` | `/v2/chat` | `/v1/models` | `Authorization: Bearer <key>` |
| `ollama` | `/api/chat` (auto-fallback to `/v1/chat/completions`) | `/api/tags` (auto-fallback to `/v1/models`) | Optional / None |
| `custom-format` | User-defined `chatUrl` (supports `{{model}}`) | User-defined `modelsUrl` (or auto-probe) | `Bearer`, `x-api-key`, `x-goog-api-key`, custom header, or `None` |

> **URL Normalization & Relative Path Guarantee:** Pasting a full URL such as `https://api.example.com/v1/models` or `https://api.example.com/v1/chat/completions` preserves the full URL verbatim without truncation or duplicate `/v1/v1` segments. Relative `modelsUrl` paths such as `/v1/models` are resolved automatically against the provider's `baseUrl` origin via `resolveRelativeProviderUrl`.

### 2.1 Responses API (`openai-responses`) SSE Parsing & Automatic Failover
- **Stateless `store: false` & SSE Stream Parsing:** Custom and Codex-style `/v1/responses` gateways default to `store: false` (retrying automatically without `store` if rejected) and parse both JSON (`output_text`, `output[]`, nested `response.output[]`, reasoning summaries) and `text/event-stream` SSE (`response.output_text.delta`, `response.reasoning_summary_text.delta`, `response.function_call_arguments.*`, `response.completed`).
- **Automatic `chat_completions_disabled` Failover:** If an `openai-chat` gateway returns HTTP 400 indicating `/v1/chat/completions` is disabled in favor of `/v1/responses`, Dev0 transparently retries via `/v1/responses` and persists `protocol: "openai-responses"` on the active provider profile.

### 2.2 Reasoning & Extended Thinking Controls
Configure **Settings → Reasoning & Extended Thinking**:
- **Reasoning Mode:** `Auto (Recommended)` (uses native reasoning parameters whenever supported by the model/provider), `Always On` (forces extended thinking / `<think>` blocks), or `Off` (disables extended thinking prompts and native reasoning parameters for fastest responses).
- **Reasoning Effort:** `Auto`, `Low`, `Medium`, or `High` (mapped to OpenAI `reasoning.effort` / `reasoning_effort`, Anthropic `thinking.budget_tokens`, and Gemini `thinkingConfig.thinkingBudget`).

---

## 3. Interactive WAF & Captcha Verification Flow

Some third-party AI gateways sit behind bot-protection firewalls (such as **Aliyun WAF slider captchas** returning `HTTP 200` HTML with `aliyun_waf_aa` / `#aliyunCaptcha-sliding-slider`, **Cloudflare Turnstile / "Just a moment..."**, or **AWS WAF**).

### 3.1 Automatic Interception (Strict WAF vs. Plain HTML)
Whenever `/api/models`, `/api/openai-proxy`, or a live Chat turn receives an HTML response instead of JSON:
1. Dev0 **never** treats HTML as a valid model list or assistant reply.
2. **Real Bot / Captcha Challenge (`isWafChallenge: true`):** The proxy emits a structured `wafChallenge` descriptor (`providerHost`, `challengeUrl`, `vendor`, `summary`, `suggestedActions`, `alternateBaseUrls`) and returns `WAF_CHALLENGE_BLOCKED`, opening the interactive **Security Verification Required** modal (`WafChallengeModal`).
3. **Plain HTML Page (`isHtml: true, isWafChallenge: false`):** The proxy returns `HTML_NOT_JSON` **without** emitting `wafChallenge` or opening a Captcha modal, showing an endpoint-path hint instead.

### 3.2 Cross-Device Live Captcha Verification (Hybrid 2-Method Cascade)
Dev0 renders the real interactive Captcha directly inside `WafChallengeModal` across **every device** (desktop web, Android/iOS tablets and phones without DevTools, and native mobile apps):

- **Native iOS & Android (`react-native-webview`):**
  - Renders the provider's verification challenge directly inside an embedded WebView.
  - Once you complete the slider/captcha, Dev0 captures the host-scoped clearance cookie (`acw_sc__v2`, `cf_clearance`, `aws-waf-token`, etc.) into ephemeral in-memory storage and automatically retries your pending request.
- **Web Browser — Automatic 2-Method Cascade (`/api/waf-session` + `/api/waf-proxy`):**
  1. **Method 1 — Built-In Same-Origin Interactive Captcha Frame (Zero-Config Serverless Default):**
     - Works immediately on Netlify Functions and localhost with **zero extra server or Docker setup**.
     - Issues a short-lived (10-minute) HMAC-SHA256 session token locked to the single challenged provider host, strips framing blockers (`X-Frame-Options` / `CSP frame-ancestors`), rewrites same-host challenge assets safely inside a sandboxed iframe, and captures both JS-computed cookies (`document.cookie`, such as Aliyun's `acw_sc__v2`) and server-issued `Set-Cookie` headers over the exact same egress IP.
     - Automatically verifies clearance against the upstream endpoint and retries your blocked request immediately.
  2. **Method 2 — Open-Source Steel Browser Live View (Optional Docker / Cloud Upgrade for Strict WAFs):**
     - Automatically detected when running the included Apache-2.0 **Steel Browser** companion (`docker compose -f docker-compose.sandbox.yml --profile waf-browser up -d`, port `3005`) or when configured via `STEEL_BROWSER_URL` / **Settings → Beta → Live Captcha Remote Browser**.
     - Uses pure HTTP REST calls (`/v1/sessions`, `/commands`, `/context`, `/release`) — zero Playwright binary bundled into serverless functions — to stream a real interactive Chromium session inside the modal, extract host-scoped cookies automatically upon completion, release the container session, and retry immediately.
  3. **Zero-Dead-End Fallbacks (Collapsed under *More Options & Manual Clearance*):**
     - One-tap **Direct Retry** from your own IP, **Alternate Gateway** mirror switching, external tab opening, and optional manual host-scoped cookie paste remain available without cluttering mobile/tablet screens.

### 3.3 Ephemeral Security Guarantees for WAF Clearance & Interactive Proxy
- **No Open-Proxy Abuse:** Every `/api/waf-proxy` request requires a valid, unexpired HMAC-SHA256 session token bound to one validated public provider hostname (`allowedHost`). Private/loopback/cloud-metadata IPs and unrelated domains are blocked on every request and redirect hop.
- **Memory-Only & Auto-Expiring:** WAF clearance values live strictly in ephemeral memory (**30-minute TTL** client host map, **10-minute TTL** server session jar), never written to `localStorage`, `AsyncStorage`, `IndexedDB`, or Firestore, and cleared automatically on sign-out or via **Clear**.
- **Strict Single-Host Scoping & Redirect Hygiene:** Cookies are never attached to third-party Captcha CDN domains, upstream `Set-Cookie` headers are never set on Dev0's own origin, `safeServerFetch` strips `Cookie` unconditionally on every redirect hop, and all tokens are scrubbed from diagnostics and logs.


---

## 4. Advanced Diagnostics: URL Auto-Probe, Live Tests & Downloadable Logs

Open **Settings → AI Provider → Advanced: Live Diagnostics, Auto-Probe & Custom Format**.

- **URL Auto-Probe:** Paste any endpoint URL and tap **Auto-Probe** to test candidate model endpoints and view a complete attempt table (HTTP status, protocol, auth label, latency in ms, model count, and WAF/error details).
- **Live Chat Test & Direct Browser Test:** Verify a real `"Reply with OK"` completion through Dev0's server proxy or directly from the browser. If a real WAF challenge is returned, tap **Solve Captcha / Verify & Retry**; if `/v1/chat/completions` is disabled, tap **Switch to OpenAI Responses (/v1/responses) & Retry**.
- **Clear / Reset Controls:** Clear individual URL inputs, pasted scripts, or reset the entire Custom Format adapter in one click.
- **Downloadable Logs (`.txt` & `.json` Only):** Export secret-redacted plain-text logs (`.txt`) or structured error reports (`.json`) containing provider details, live chat probe results, model discovery tables, and custom format metadata.

---

## 5. Custom Format Template Placeholders

| Placeholder | Substituted Value |
|---|---|
| `{{model}}` | Active Model ID (also supported in `chatUrl`, e.g. Gemini `:generateContent`) |
| `{{messages}}` | Full JSON array of `{ role, content }` conversation messages |
| `{{prompt}}` | Latest user message text |
| `{{system}}` | Active system prompt |
| `{{temperature}}` | Numeric temperature (e.g. `0.3`) |
| `{{max_tokens}}` | Numeric max tokens cap (e.g. `4096`) |

---

## 6. Mobile & Desktop UI Standards

- **Zero Empty-State Overlap:** Projects empty state and Settings scroll cleanly with `SponsorBanner` inside the scrollable layout so content never collides on portrait mobile screens.
- **100% Consistent English Copy:** All UI labels, banners, modals, and diagnostics use clean, consistent English.
- **Accessible Touch Targets & Modals:** Primary interactive buttons enforce `>= 44px` touch height, toolbars scroll smoothly on a single horizontal row, and all modals enforce `maxHeight: '88%'` with internal `ScrollView` containers and hairline `1px` borders.

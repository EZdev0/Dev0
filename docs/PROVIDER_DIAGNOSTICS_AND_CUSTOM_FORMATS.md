# Dev0 — Dynamic Provider Registry, Interactive WAF / Captcha Verification & Custom Formats

This guide documents Dev0's **zero-hardcoding Dynamic Provider Registry**, universal **multi-protocol AI adapter**, **Interactive WAF / Captcha Verification Flow** (for Aliyun WAF, Cloudflare, AWS WAF, and similar bot challenges), **Advanced Live Diagnostics & Auto-Probe**, and **AAA Mobile & Desktop UI Standards**.

---

## 1. Dynamic Provider Registry (Zero Hardcoding)

Dev0 ships with starter presets for convenience, but **no provider is hardcoded as required or immutable**. Any AI provider or self-hosted gateway can be added, edited, duplicated, exported, deleted, or imported at runtime from **Settings → AI Provider → Add / Import Provider**.

### 1.1 Supported Import Sources
| Source Format | How to Import | What Dev0 Extracts |
|---|---|---|
| **Dev0 JSON Profile / Bundle** | Paste JSON or upload `.json` | Full `DynamicProviderProfile` (name, protocol, base URL, alternate fallback URLs, auth header, extra headers, custom body/response paths, default models) |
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

> **URL Normalization Guarantee:** Pasting a full URL such as `https://api.example.com/v1/models` or `https://api.example.com/v1/chat/completions` resolves cleanly to both chat and models endpoints without producing duplicate `/v1/v1` segments.

---

## 3. Interactive WAF & Captcha Verification Flow

Some third-party AI gateways sit behind bot-protection firewalls (such as **Aliyun WAF slider captchas** returning `HTTP 200` HTML with `aliyun_waf_aa` / `#aliyunCaptcha-sliding-slider`, **Cloudflare Turnstile / "Just a moment..."**, or **AWS WAF**).

### 3.1 Automatic Interception
Whenever `/api/models`, `/api/openai-proxy`, or a live Chat turn receives an HTML/WAF challenge instead of JSON:
1. Dev0 **never** treats the HTML page as a valid model list or assistant reply.
2. The proxy emits a structured `wafChallenge` descriptor (`providerHost`, `challengeUrl`, `vendor`, `summary`, `suggestedActions`, `alternateBaseUrls`).
3. Dev0 presents the interactive **Security Verification Required** modal (`WafChallengeModal`) in Chat, Settings Model Discovery, and Advanced Diagnostics.

### 3.2 Platform-Specific Verification
- **Native iOS & Android (`react-native-webview`):**
  - Renders the provider's verification challenge directly inside an embedded WebView.
  - Once you complete the slider/captcha, Dev0 captures the host-scoped clearance cookie (`acw_sc__v2`, `cf_clearance`, `aws-waf-token`, etc.) into ephemeral in-memory storage and automatically retries your pending request.
- **Web Browser (Iframe & CORS Safe):**
  - Because browsers block cross-origin third-party cookies inside sandboxes, Dev0 provides a guided verification workflow:
    1. **Alternate Gateway Retry** (one-tap switch if your provider profile defines `alternateBaseUrls`).
    2. **Open Verification Page** (opens the host in a browser tab via `Linking.openURL` so you can complete the captcha).
    3. **Direct Browser Retry** (retries from your own browser IP if the host permits CORS).
    4. **Host-Scoped Clearance Cookie (Memory-Only):** Optionally paste the verification cookie (e.g. `acw_sc__v2=...` or `cf_clearance=...`) scoped strictly to that single host, then tap **Verify & Retry**.

### 3.3 Ephemeral Security Guarantees for WAF Clearance
- **Memory-Only & Auto-Expiring:** WAF clearance values are stored strictly in a JavaScript `Map` in memory with a **30-minute TTL**, never written to `localStorage`, `AsyncStorage`, `IndexedDB`, or Firestore, and cleared automatically on sign-out or via **Clear**.
- **Strict Single-Host Scoping:** A clearance cookie stored for `api.host-a.example` is **never** sent to `host-b.example` or parent/sibling domains.
- **Redirect Stripping & Header Hygiene:** `safeServerFetch` strips `Cookie` headers unconditionally on every redirect hop, rejects CR/LF or control characters, and scrubs all WAF tokens and `Cookie:` headers from every diagnostic log and `.md`/`.json` export.

---

## 4. Advanced Diagnostics: URL Auto-Probe, Live Tests & Downloadable Logs

Open **Settings → AI Provider → Advanced: Live Diagnostics, Auto-Probe & Custom Format**.

- **URL Auto-Probe:** Paste any endpoint URL and tap **Auto-Probe** to test candidate model endpoints and view a complete attempt table (HTTP status, protocol, auth label, latency in ms, model count, and WAF/error details).
- **Live Chat Test & Direct Browser Test:** Verify a real `"Reply with OK"` completion through Dev0's server proxy or directly from the browser. If a WAF challenge is returned, tap **Solve Captcha / Verify & Retry** directly inside the diagnostics panel.
- **Downloadable Logs (`.md` & `.json`):** Export secret-redacted diagnostic reports containing provider details, live chat probe results, model discovery tables, and custom format metadata.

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

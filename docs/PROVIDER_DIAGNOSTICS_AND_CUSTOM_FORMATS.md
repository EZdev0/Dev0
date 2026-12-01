# Dev0 — AI Provider Diagnostics, Multi-Protocol Support & Custom Format Guide

This guide documents Dev0's universal multi-protocol AI provider engine, the **Advanced Live Diagnostics & Auto-Probe** inspector, **WAF / Captcha troubleshooting** (such as Aliyun WAF or Cloudflare HTML challenges), **downloadable diagnostic logs** (`.md` & `.json`), and the **Declarative Custom Format & Script Importer** (zero hardcoding, zero unsafe code execution).

---

## 1. Supported Protocols & Providers (21 Built-In + Unlimited Custom)

Dev0 supports **all major AI wire protocols** natively across both live model discovery (`/api/models`) and chat/tool execution (`/api/openai-proxy` + `utils/ai-service.ts`):

| Protocol ID | Chat Endpoint Pattern | Models Discovery Endpoint | Auth Header | Example Providers |
|---|---|---|---|---|
| `auto` | Auto-detected from URL | Auto-probes `/v1/models`, `/models`, `/v1beta/models`, `/api/tags` | Auto-matched | Any Custom Endpoint |
| `openai-chat` | `/v1/chat/completions` (Perplexity: `/chat/completions`) | `/v1/models` | `Authorization: Bearer <key>` | OpenAI, Groq, OpenRouter, DeepSeek, Mistral, xAI, Cerebras, Together, Fireworks, Perplexity, Hugging Face, Zhipu (GLM), Moonshot (Kimi), SiliconFlow, NVIDIA |
| `openai-responses` | `/v1/responses` | `/v1/models` | `Authorization: Bearer <key>` | OpenAI Responses API & compatible relays |
| `anthropic` | `/v1/messages` | `/v1/models` | `x-api-key` + `anthropic-version: 2023-06-01` | Anthropic Claude & Claude-compatible proxies |
| `gemini` | `/v1beta/models/{model}:generateContent` | `/v1beta/models` | `x-goog-api-key` (never in URL query string) | Google Gemini API |
| `cohere` | `/v2/chat` | `/v1/models` | `Authorization: Bearer <key>` | Cohere Command models |
| `ollama` | `/api/chat` (auto-fallback to `/v1/chat/completions`) | `/api/tags` (auto-fallback to `/v1/models`) | Optional / None | Local Ollama (`http://localhost:11434`) & remote Ollama |
| `custom-format` | User-defined `chatUrl` (supports `{{model}}`) | User-defined `modelsUrl` (or auto-probe) | `Bearer`, `x-api-key`, `x-goog-api-key`, custom header, or `None` | Any custom HTTP/JSON AI API |

> **URL Normalization Guarantee:** Pasting a full URL such as `https://api.example.com/v1/models` or `https://api.example.com/v1/chat/completions` automatically resolves to the clean chat and model paths without ever producing duplicate `/v1/v1` segments.

---

## 2. Advanced Diagnostics: URL Auto-Probe, Live Chat Test & Downloadable Logs

Open **Settings → AI Provider → Advanced: Live Diagnostics, Auto-Probe & Custom Format**.

### 2.1 URL Auto-Probe (Fetch All Models Automatically)
1. Paste **any** provider base URL or endpoint URL into **1. Paste Any Provider URL** and tap **Auto-Probe**.
2. Dev0 probes candidate endpoints and auth styles through the CORS-safe `/api/models` proxy and automatically extracts models from any standard JSON array (`data`, `models`, `items`, `result`, top-level arrays, or a custom JSON dot-path).
3. Every attempt is logged in **Model Discovery Probe Log** with:
   - Exact HTTP status (`200`, `401`, `403`, `404`, `429`, `NET`)
   - Protocol & Auth header used
   - Latency in milliseconds (`ms`)
   - Number of discovered models
   - Exact error or WAF/HTML detection summary

### 2.2 Live Chat Test vs. Direct Browser Test
- **Test Live Chat:** Sends a real `"Reply with OK"` probe through Dev0's CORS-safe server proxy (`/api/openai-proxy` in `diagnosticMode`) and reports:
  - Exact resolved `POST` URL, HTTP status, latency, protocol, and auth header label
  - Extracted assistant reply (verified not to be an HTML/WAF challenge page)
  - Redacted raw provider response and actionable fix hint
- **Direct Browser Test:** Sends the probe directly from your browser IP. Use this if a provider's firewall (e.g. Aliyun WAF or Cloudflare) challenges cloud datacenter proxy IPs. If the provider allows browser CORS, the direct test succeeds; if not, Dev0 explicitly reports the CORS block.

### 2.3 Downloadable Diagnostic Logs (`.md` & `.json`)
Tap **Download Log (.md)**, **Download Log (.json)**, or **Copy Report (.md)** to export a complete, **secret-redacted** diagnostic log containing:
- Active provider, model, protocol, and endpoint URL
- Live chat test status, resolved URL, latency, WAF detection, and redacted response snippet
- Full Markdown table of all model discovery probe attempts
- Active Custom Format configuration (without raw API keys)

---

## 3. Troubleshooting Common Provider Errors

| Symptom / Status | Root Cause | Recommended Fix |
|---|---|---|
| **HTTP 200** with `<!doctype html>`, `aliyun_waf_aa`, `#aliyunCaptcha-sliding-slider`, or Cloudflare *"Just a moment..."* | **WAF / Bot Captcha Block:** The upstream relay (e.g. `agentrouter.org`) is behind Aliyun WAF or Cloudflare and challenges cloud server IPs with an HTML slider captcha instead of JSON. | Dev0 detects this automatically as `WAF / HTML BLOCKED` (never as a valid reply). Tap **Direct Browser Test** to check if your own IP works with CORS; if both server IP (WAF) and browser (CORS) are blocked by the host, switch to an API provider without datacenter captcha walls (e.g. OpenRouter, Groq, DeepSeek, Gemini, OpenAI, Anthropic). |
| **HTTP 401 Unauthorized** | Missing/invalid API key or wrong auth header style. | Verify your API key or switch Auth Header (`Bearer` vs `x-api-key` vs `x-goog-api-key`) in Custom Format. |
| **HTTP 403 Forbidden** | Account/region restriction, missing permission, or WAF block. | Check provider dashboard billing/permissions or try a different endpoint region. |
| **HTTP 404 Not Found** | Provider does not expose `/v1/models` or uses a non-standard chat path. | Type your exact Model ID directly in the Model Picker (`Use "<model>"`) or define exact `Chat URL` / `Models URL` in Custom Format. |
| **HTTP 400 (`max_tokens` / `temperature`)** | Reasoning models (`o1`, `o3`, `o4`, `gpt-5`) reject `max_tokens` and `temperature`. | Dev0 automatically uses `max_completion_tokens` for built-in OpenAI reasoning models; for custom relays, update `Request Body Template` in Custom Format. |
| **Browser CORS Error** | External API lacks `Access-Control-Allow-Origin` for direct browser fetches. | All external requests route automatically through Dev0's server proxy (`/api/openai-proxy` & `/api/models`). Local LLMs (`localhost:11434`, `1234`, `8000`, `8080`) connect directly from the browser. |

---

## 4. Custom Format & Safe Script Importer (Zero Hardcoding)

Open **Advanced → Custom Format & Script Loader** to connect **any** custom HTTP AI API without touching source code.

### 4.1 Import from cURL, JavaScript, Python, or File Upload
Paste any provider documentation snippet (or click **Load File** to upload `.json`, `.sh`, `.txt`, `.js`, `.py`):
- **cURL:** `curl https://api.provider.com/v1/chat/completions -H "Authorization: Bearer $KEY" -d '{"model":"my-model","messages":[...]}'`
- **JavaScript / TypeScript:** `fetch("https://...", { headers: {...}, body: JSON.stringify({...}) })` or `new OpenAI({ baseURL: "..." })`
- **Python:** `requests.post("https://...", headers={...}, json={...})` or `OpenAI(base_url="...")`
- **JSON Format File:** Direct `CustomProviderFormat` JSON object

Click **Parse, Apply & Auto-Probe Models** — Dev0 safely extracts the URL, protocol, auth header style, extra headers, model ID, and templatized JSON request body (never executing arbitrary code).

### 4.2 Declarative `CustomProviderFormat` JSON Schema

```json
{
  "enabled": true,
  "name": "My Custom AI Gateway",
  "chatUrl": "https://api.example.com/v1/chat/completions",
  "modelsUrl": "https://api.example.com/v1/models",
  "method": "POST",
  "authType": "bearer",
  "authHeaderName": "Authorization",
  "authPrefix": "Bearer ",
  "extraHeaders": {
    "X-Title": "Dev0"
  },
  "requestBodyTemplate": "{\n  \"model\": \"{{model}}\",\n  \"messages\": \"{{messages}}\",\n  \"temperature\": \"{{temperature}}\",\n  \"max_tokens\": \"{{max_tokens}}\"\n}",
  "responseTextPath": "choices.0.message.content",
  "modelsResponsePath": "data",
  "modelIdField": "id",
  "modelNameField": "name"
}
```

### 4.3 Supported Template Placeholders
| Placeholder | Substituted Value |
|---|---|
| `{{model}}` | Active Model ID (also supported in `chatUrl`, e.g. Gemini `:generateContent`) |
| `{{messages}}` | Full JSON array of `{ role, content }` conversation messages |
| `{{prompt}}` | Latest user message text |
| `{{system}}` | Active system prompt |
| `{{temperature}}` | Numeric temperature (e.g. `0.3`) |
| `{{max_tokens}}` | Numeric max tokens cap (e.g. `4096`) |

---

## 5. Security Guarantees

- **Zero Arbitrary Code Execution:** Scripts (`cURL`, JS, Python) are parsed declaratively into JSON templates and dot-paths — `eval()` and `new Function()` are never used.
- **Outbound Target Validation:** All proxy requests validate target hosts and redirect hops, blocking private networks, loopback addresses, cloud metadata endpoints, and non-HTTP(S) schemes.
- **Strict Header & Path Hygiene:** Sensitive headers (`Cookie`, `Host`, `X-Forwarded-*`, etc.) and prototype keys (`__proto__`, `constructor`, `prototype`) are strictly rejected.
- **Automatic Secret Redaction:** API keys and bearer tokens are scrubbed from all diagnostic UI previews and downloaded `.md` / `.json` logs, and all proxy responses carry `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

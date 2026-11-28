# 🔒 Server-Side API Routes (`app/api/README.md`) — EN / DE (v1.9.1)

🇬🇧 **English** | 🇩🇪 **Deutsch (unten)** · [⬅ Main README](../../README.md) · [🌐 Master Concept](../../docs/MASTER_CONCEPT.md)

---

## 🇬🇧 English Overview

This directory contains Expo server-side API routes powering CORS-safe streaming, the Server Key Vault, secret-safe Firebase runtime config, server Owner verification, isolated Docker sandboxes, and SSRF-protected web/model proxies:

| Route File | Endpoint | Purpose |
| :--- | :--- | :--- |
| **`chat+api.ts`** | `POST /api/chat` | Proxies AI chat requests with header sanitization and keyless Pollinations fallback. |
| **`pool+api.ts`** | `GET/POST /api/pool` | **Server-Only Key Vault Proxy:** Stores shared API keys server-side, validates custom endpoints with SSRF guards (`utils/url-safety.ts`), blocks prompt-injection jailbreaks, clamps `max_tokens`, and enforces the `40%` warning / `50%` Emergency Auto-Cutoff without deleting keys. |
| **`firebase-config+api.ts`** | `GET /api/firebase-config` | **Secret-Safe Firebase Config Endpoint:** Resolves public Firebase Web SDK configuration from `FIREBASE_CONFIG_JSON`, `FIREBASE_*`, `EXPO_PUBLIC_FIREBASE_*`, or local `firebase-applet-config.json` (git-ignored) with `Cache-Control: no-store`. |
| **`owner-verify+api.ts`** | `POST /api/owner-verify` | **Permanently Disabled (`HTTP 410 Gone`):** Passphrase-based owner claiming is permanently retired; Owner privileges are exclusively locked to the single verified Owner Google account in Firebase Auth & Firestore rules. |
| **`sandbox+api.ts`** | `POST /api/sandbox` | Isolated per-user workspace filesystem and Dual Git commit backend (`/workspace/sandboxes/<userId>`). |
| **`models+api.ts`** | `GET/POST /api/models` | SSRF-guarded server-side proxy for discovering `/v1/models` from OpenRouter, Ollama (`11434`), LM Studio (`1234`), local OpenAI-compatible (`8080`), and public custom endpoints without browser CORS errors. |
| **`search+api.ts`** | `GET/POST /api/search` | Server-side keyless web search proxy supporting the 4-stage `web_search` cascade. |
| **`fetch+api.ts`** | `GET/POST /api/fetch` | SSRF-guarded keyless web page reader blocking loopback, private RFC 1918, link-local, cloud metadata, and non-HTTP(S) URLs. |

---

## 🇩🇪 Deutsche Übersicht

Dieses Verzeichnis enthält die serverseitigen Expo-API-Routen für CORS-freies Streaming, den Server-Key-Tresor, die Secret-sichere Firebase-Konfiguration, Owner-Verifikation, Docker-Sandboxes und SSRF-geschützte Web-/Modell-Proxys:

- **`chat+api.ts` (`/api/chat`)**: Leitet KI-Anfragen mit bereinigten Headern und Keyless-Fallback weiter.
- **`pool+api.ts` (`/api/pool`)**: **Server-Only Key-Tresor** mit SSRF-Endpoint-Validierung, Anti-Jailbreak-Prüfung, harter `max_tokens`-Begrenzung, `40-%`-Warnung und automatischem **`50-%`-Auto-Cutoff ohne Löschen von Schlüsseln**.
- **`firebase-config+api.ts` (`/api/firebase-config`)**: Liefert die öffentliche Firebase-Web-Konfiguration dynamisch aus Umgebungsvariablen (`FIREBASE_CONFIG_JSON`, `FIREBASE_*`) oder lokaler Konfiguration (`Cache-Control: no-store`), ohne Keys ins Repository einzubinden.
- **`owner-verify+api.ts` (`/api/owner-verify`)**: Dauerhaft deaktiviert (`HTTP 410 Gone`) — Owner-Rechte sind exklusiv und unveränderlich an den einzigen verifizierten Owner-Google-Account gebunden.
- **`sandbox+api.ts` (`/api/sandbox`)**: Isoliertes Pro-Benutzer-Dateisystem und Dual-Git-Commit-Backend.
- **`models+api.ts` (`/api/models`)**: SSRF-geschützter Proxy für `/v1/models` (OpenRouter, Ollama `11434`, LM Studio `1234`, lokal `8080` und öffentliche Endpunkte).
- **`search+api.ts` & `fetch+api.ts`**: Serverseitige Endpunkte für Keyless-`web_search` und SSRF-gehärtetes `web_fetch`.

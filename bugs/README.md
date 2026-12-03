# AI Mega Brain — Bug Audit & Architectural Remediation Directory

This directory documents all diagnosed bugs, token-consumption bottlenecks, deprecation warnings, network errors, and platform incompatibilities identified in the AI Mega Brain workspace, along with their permanent architectural fixes.

---

## Index of Documented Bugs & Fixes

| ID | Title | Severity | Status | Primary Modules |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | [Excessive Token Consumption & Local LLM Tool Parsing Failures](./BUG_01_TOKEN_BURN_AND_LOCAL_LLM_PARSING.md) | Critical | Resolved | `utils/ai-service.ts`, `utils/synapse-graph.ts`, `utils/chat-compression.ts` |
| **BUG-02** | [Rork Toolkit SDK Deprecation Warnings & Metro Disconnect (1006)](./BUG_02_RORK_DEPRECATION_AND_METRO_1006.md) | High | Resolved | `providers/ChatProvider.tsx`, `scripts/patch-modules.js` |
| **BUG-03** | [Custom Models CORS NetworkError & Cross-Platform WebView/Wasm Preview](./BUG_03_CUSTOM_MODELS_CORS_AND_WEBVIEW_WASM.md) | High | Resolved | `app/api/models+api.ts`, `app/(tabs)/settings/index.tsx`, `components/HTMLPreview.tsx` |
| **BUG-04** | [Question Tool Guard, Sub-Agent Relay & Netlify Build Hardening](./BUG_04_QUESTION_TOOL_AND_NETLIFY_BUILD.md) | Critical | Resolved | `utils/subagent-question-relay.ts`, `providers/ChatProvider.tsx`, `netlify.toml` |
| **BUG-05** | [Provider URL Truncation, WAF False Positives, Responses API SSE & Failover, Reasoning Controls & Firebase](./BUG_05_PROVIDER_RESPONSES_API_WAF_FALSE_POSITIVE_AND_FIREBASE.md) | Critical | Resolved | `utils/url-safety.ts`, `utils/custom-adapter.ts`, `utils/provider-registry.ts`, `utils/ai-service.ts`, `app/api/models+api.ts`, `app/api/openai-proxy+api.ts` |

> 📖 For the complete v1.9 Security & Architecture Audit in English and German, see **[docs/AUDIT_REPORT.md](../docs/AUDIT_REPORT.md)** (EN) and **[docs/AUDIT_REPORT.de.md](../docs/AUDIT_REPORT.de.md)** (DE).

---

## Summary of Architectural Improvements

1. **RepoGraph / LocAgent Synapse Memory Graph (`utils/synapse-graph.ts`, `components/SynapseGraphView.tsx`)**:
   - Replaces blind full-repository text dumps with AST/regex code localization.
   - Indexes Projects, Files, Functions/Components/Hooks, Imports, Call relationships, Memories, and YAML Skills into an interactive graph.
2. **3-Tier Hybrid Tool Parser for Local & Open-Weight Models (`utils/ai-service.ts`)**:
   - Tier 1: Native API `tool_calls` / `functionCall` extraction.
   - Tier 2: Lenient fenced JSON & inline tool block parser with automatic JSON syntax repair.
   - Tier 3: ReAct XML tag parser (`<tool>...</tool><args>...</args>`, `<tool_call>...</tool_call>`) so local models (Ollama, LM Studio, Llama.cpp) execute tools reliably.
3. **YAML Skill Auto-Loader & Manual Sub-Agent Templates (`utils/skill-loader.ts`)**:
   - Automatically parses YAML frontmatter (`trigger`, `alwaysApply`, `name`, `description`) from `.qoder/rules/*` and project `.md` files.
   - Enables user-defined and AI-callable Sub-Agent templates with strict file-scope and tool-permission enforcement.
4. **"AI for Free" Shared Key Pool & Real Token Accounting (`utils/free-ai-pool.ts`, `components/FreeAIPoolModal.tsx`)**:
   - Reads real API token usage (`usage` / `usageMetadata` + cl100k BPE subword tokenizer fallback).
   - Allows users to share masked keys with token quotas, time limits, and per-user ID routing, with automatic key switching and warning notifications.

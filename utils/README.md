# 🛠️ Core Engines & Utilities (`utils/README.md`) — EN / DE (v1.9.1)

🇬🇧 **English** | 🇩🇪 **Deutsch (unten)** · [⬅ Main README](../README.md) · [🌐 Master Concept](../docs/MASTER_CONCEPT.md)

---

## 🇬🇧 English Overview

This directory houses the core architectural engines of **Dev0 v1.9.1**:

| Module | Responsibility |
| :--- | :--- |
| **`ai-service.ts`** | Multi-provider AI gateway (OpenAI, Anthropic, Gemini, Groq, OpenRouter, NVIDIA NIM, Rork + Pollinations keyless fallback, Local Ollama/LM Studio), Forced Extended Thinking (`<think>...</think>`), 3-Tier Hybrid Tool Parser, and Gemini `thoughtSignature` self-healing. |
| **`url-safety.ts`** | **Outbound URL & SSRF Guard:** Validates server-side URLs (`validateOutboundUrl`), blocking loopback, RFC 1918 private networks, CGNAT, link-local / cloud metadata IPs (`169.254.169.254`, `metadata.google.internal`, `::1`, `fc00::/7`, `fe80::/10`, IPv4-mapped IPv6), obfuscated numeric/hex/octal IPs, embedded credentials, and non-HTTP(S) schemes, with explicit opt-in for local LLM ports (`1234`, `11434`, `8080`). |
| **`firebase-config.ts` & `firebase-client.ts`** | **Secret-Safe Firebase Auth & Firestore Client:** Resolves Firebase Web SDK configuration dynamically from env vars or `/api/firebase-config`, performs verified Google Sign-In (`signInWithPopup`), persists custom usernames (`updateFirestoreUsername`), syncs governance roles (`updateFirestoreUserGovernance`, `fetchFirestoreUsersForOwner`), and enforces the exclusive single-owner lock. |
| **`skill-loader.ts`** | **Extra YAML Learning & `AGENTS.md` Engine:** `.md`/`.yml`/`.zip` skill pack importer (`importSkillsFromZipOrFiles`), `.qoder/` prefix stripping, `! CORRUPTED YAML` detection, 1-click AI repair (`repairCorruptedSkillContent`), and dynamic background vs. trigger phrase matching (`matchActiveSkillsForTurn`). |
| **`synapse-graph.ts`** | **2D Synapse Memory & Codebase Graph:** Indexes files, exported symbols, imports, calls, memories, and YAML skills (`buildSynapseGraph`, `buildMemoryOnlySynapseGraph`, `localize_code_graph`, `cleanStaleMemoryGraphLinks`). |
| **`free-ai-pool.ts`** | **"AI for Free" Key Pool & Zero-PII 3-Tier RBAC:** Custom username validation (`validateUsername`), canonical Guest fallback (`GUEST_USER_ID`), exclusive single-owner lock (`isVerifiedOwnerIdentity`, `enforceSingleOwnerRole`, `canAssignGovernanceRole`, `canModerateGovernanceUser`), anti-jailbreak inspection (`inspectPromptForKeyJailbreak`), BPE token accounting, `40%` warning alerts, and non-destructive `50%` Emergency Auto-Cutoff. |
| **`git-restore.ts`** | **Built-in Dual Git & Restore Point Engine:** Snapshot diffing (`computeSnapshotDiff`), browser restore points, and Docker `/api/sandbox` Git commit mirroring. |
| **`chat-zip.ts` & `cross-chat-reader.ts`** | In-memory PKZIP archive creation/reading (`zip_create`, `zip_read`) and token-efficient (`< 1,750 chars`) BM25 cross-chat search (`read_other_chat_messages`). |
| **`subagent-workspace.ts` & `subagent-question-relay.ts`** | Hidden `.agents/<slug>/` workspace management, Cron workflows, strict `hasExplicitQuestionToolCall` guard, and `"AI Generate All"` helper. |

---

## 🇩🇪 Deutsche Übersicht

Dieses Verzeichnis enthält die technologischen Kernmodule von **Dev0 v1.9.1**:

- **`ai-service.ts`**: Multi-Provider-KI-Schnittstelle inklusive Keyless-Fallback, Forced Extended Thinking (`<think>...</think>`), 3-Stufen-Tool-Parser (JSON/XML/ReAct) und Gemini `thoughtSignature`-Self-Healing.
- **`url-safety.ts`**: **SSRF- & URL-Schutz (`validateOutboundUrl`)** für alle ausgehenden Server-Anfragen gegen Loopback, private Netze, Cloud-Metadaten, verschleierte IPs und Nicht-HTTP(S)-Schemas.
- **`firebase-config.ts` & `firebase-client.ts`**: **Secret-sicheres Firebase Auth & Firestore** über dynamische Laufzeitkonfiguration (`/api/firebase-config`), verifiziertes Google Sign-In, frei wählbare Usernames (`updateFirestoreUsername`), Firestore-Nutzerverzeichnis für den Owner und strikten Single-Owner-Lock.
- **`skill-loader.ts`**: **Extra YAML Learning & `AGENTS.md` Engine** mit `.zip`-Skill-Pack-Importer, `.qoder/`-Bereinigung, `! CORRUPTED YAML`-Erkennung, 1-Klick-Reparatur (`repairCorruptedSkillContent`) und Trigger-Wort-Matching (`matchActiveSkillsForTurn`).
- **`synapse-graph.ts`**: **2D Synapse Memory & Codebase Graph** (`buildSynapseGraph`, `buildMemoryOnlySynapseGraph`, `localize_code_graph`).
- **`free-ai-pool.ts`**: **Shared Key Pool & Zero-PII 3-Tier RBAC** mit Username-Validierung (`validateUsername`), striktem Single-Owner-Lock (`enforceSingleOwnerRole`, `canAssignGovernanceRole`, `canModerateGovernanceUser`), Anti-Jailbreak-Schutz, BPE-Token-Zähler, `40-%`-Warnung und nicht-destruktivem `50-%`-Auto-Cutoff.
- **`git-restore.ts`**: **Duales Git- & Wiederherstellungspunkt-System** (Browser + Docker `/api/sandbox`).
- **`chat-zip.ts` & `cross-chat-reader.ts`**: PKZIP-Erstellung im Chat (`zip_create`, `zip_read`) und BM25-Suche über andere Chats (`read_other_chat_messages`).

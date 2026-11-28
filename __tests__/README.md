# 🧪 Automated Test Suite (`__tests__/README.md`) — EN / DE (v1.9.1)

🇬🇧 **English** | 🇩🇪 **Deutsch (unten)** · [⬅ Main README](../README.md) · [🌐 Master Concept](../docs/MASTER_CONCEPT.md)

---

## 🇬🇧 English Overview

This directory contains **108 automated unit and integration tests** across 10 suites verifying every core subsystem of **Dev0 (v1.0 → v1.9.1)**:

- **`web-tools.test.ts` & `chat-compression.test.ts`:** Keyless `web_search` / `web_fetch` cascades, HTML cleaning, and token-saving chat history compression.
- **`multi-agent.test.ts`:** AI resilience, Rork -> Pollinations keyless fallback, `thoughtSignature` preservation, and 3-layer learning guards.
- **`synapse-and-pool.test.ts` & `subagent-question-and-pool.test.ts`:** 2D Synapse Graph indexing, 2-hop ego-subgraph localization, BPE token counting, 3-Tier RBAC, 3-Tier Hybrid Tool Parser, and Sub-Agent Floating Question Relay.
- **`v16-chat-zip-git-memory-graph.test.ts`:** PKZIP archive creation/reading (`zip_create` / `zip_read`), BM25 cross-chat search, Dual Git Restore Points, and standalone Memory Graph.
- **`v17-vault-cutoff-and-auth.test.ts`:** Firebase placeholder detection, anti-jailbreak prompt guard, `40%` warning / `50%` Emergency Auto-Cutoff without deletion, and mutual-exclusive tool isolation.
- **`v18-yaml-learning-graph-and-orb.test.ts`:** `.zip` skill pack extraction, `! CORRUPTED YAML` detection + 1-click AI repair, background vs. custom trigger matching, and Forced Extended Thinking (`<think>...</think>`).
- **`firebase-config-secret-safety.test.ts`:** Git hygiene (`.gitignore`), zero static bundling of `firebase-applet-config.json`, env/runtime config validation, and Firebase Auth error diagnostics.
- **`security-ssrf-and-owner.test.ts`:** Outbound SSRF protection (`validateOutboundUrl` across private IPs, metadata endpoints, IPv6, obfuscated IPs, and schemes), zero-backdoor Owner verification, and static `firestore.rules` security invariants.

```bash
npm test
```

---

## 🇩🇪 Deutsche Übersicht

Dieses Verzeichnis umfasst **108 automatisierte Unit- und Integrationstests** in 10 Suiten für alle Kernmodule von **Dev0 (v1.0 → v1.9.1)**:

- **`web-tools.test.ts` & `chat-compression.test.ts`**: Keyless-`web_search`/`web_fetch`-Kaskaden und Chat-Kompression.
- **`multi-agent.test.ts`**: Keyless-Fallback, `thoughtSignature`-Erhaltung und Lern-Guards.
- **`synapse-and-pool.test.ts` & `subagent-question-and-pool.test.ts`**: 2D Synapse-Graph, BPE-Token-Zähler, 3-Tier RBAC, 3-Stufen-Tool-Parser und Sub-Agent Question Relay.
- **`v16-chat-zip-git-memory-graph.test.ts`**: PKZIP-Erstellung, BM25 Cross-Chat-Suche, Dual-Git-Restore und eigenständiger Memory-Graph.
- **`v17-vault-cutoff-and-auth.test.ts`**: Platzhalter-Erkennung, Anti-Jailbreak-Schutz, `40-%`-Warnung / `50-%`-Auto-Cutoff ohne Löschen und wechselseitige Tool-Isolation.
- **`v18-yaml-learning-graph-and-orb.test.ts`**: `.zip`-Skill-Pack-Importer, `! CORRUPTED YAML`-Reparatur, Wort-/Satz-Trigger und Forced Extended Thinking (`<think>...</think>`).
- **`firebase-config-secret-safety.test.ts`**: Git-Hygiene (`.gitignore`), kein statisches Bundling von `firebase-applet-config.json`, Laufzeit-Config-Validierung und Auth-Fehlerdiagnose.
- **`security-ssrf-and-owner.test.ts`**: Ausgehender SSRF-Schutz (`validateOutboundUrl`), Zero-Backdoor Owner-Prüfung und statische Verifizierung der `firestore.rules`-Sicherheitsinvarianten.

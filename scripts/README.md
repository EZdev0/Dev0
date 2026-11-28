# ⚙️ Build, Patch & Test Runner Scripts (`scripts/README.md`) — EN / DE (v1.9.1)

🇬🇧 **English** | 🇩🇪 **Deutsch (unten)** · [⬅ Main README](../README.md) · [🌐 Master Concept](../docs/MASTER_CONCEPT.md)

---

## 🇬🇧 English Overview

This directory contains automation, module patching, and test execution scripts:
- **`scripts/patch-modules.js`:** Idempotently applies compatibility shims for `expo-router/internal/static` and `expo-router/internal/routing`, patches `metro-file-map` to ignore transient `.bun-tmp-*` directories, secures `braces` / `node-forge` edge cases, and stabilizes Web preview builds without noisy stdout output.
- **`scripts/test-runner.js`:** Executes the complete **108 automated unit and integration tests** across all 10 suites in `__tests__/utils/*`.

---

## 🇩🇪 Deutsche Übersicht

Dieses Verzeichnis enthält Build-, Patch- und Test-Skripte:
- **`scripts/patch-modules.js`:** Wendet idempotente Kompatibilitäts-Shims für `expo-router` an, schützt `metro-file-map` vor temporären `.bun-tmp-*`-Ordnern, härtet `braces`/`node-forge` ab und stabilisiert Web-Builds ohne störende Konsolenausgaben.
- **`scripts/test-runner.js`:** Führt alle **108 automatisierten Unit- und Integrationstests** aus allen 10 Test-Suiten unter `__tests__/utils/*` aus.

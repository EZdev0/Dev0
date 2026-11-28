# Changelog

All notable changes, bug fixes, architectural improvements, and audits for **Dev0 — Autonomous AI Software Engineering Workspace & Multi-Agent IDE** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [1.9.2] - 2026-11-28

### Added
- **Custom Username Onboarding & Permanent Unique User ID (`components/UsernameSetupModal.tsx`, `components/FreeAIPoolModal.tsx`, `utils/firebase-client.ts`, `utils/free-ai-pool.ts`, `providers/AppProvider.tsx`, `app/_layout.tsx`)**:
  - Eliminated email-prefix naming (`email.split('@')[0]`) on Google Sign-In. First-time Google users are greeted by a mandatory **Choose Your Username** dialog (`2–32` chars, freely selectable, editable anytime in Account settings) synced to Firestore (`username`, `displayName`, `usernameSet`) without ever overwriting saved custom usernames.
  - Every authenticated account is permanently anchored to its immutable **Unique User ID** (Firebase Auth UID), surfaced with 1-tap copy controls across onboarding, Account settings, and Owner Governance so renaming never affects projects, quotas, or shared pool keys.
- **Firestore User Directory Sync for Exclusive Owner (`utils/firebase-client.ts`, `providers/AppProvider.tsx`, `components/FreeAIPoolModal.tsx`)**:
  - Automatically syncs registered Firestore users (`fetchFirestoreUsersForOwner`) for the verified Owner and persists role promotions/demotions (`admin` <-> `user`) and moderation updates directly to Firestore (`updateFirestoreUserGovernance`).

### Security & Fixed
- **Exclusive Single-Owner Lock (`firestore.rules`, `firebase-blueprint.json`, `app/api/owner-verify+api.ts`, `utils/free-ai-pool.ts`, `providers/AppProvider.tsx`, `components/FreeAIPoolModal.tsx`)**:
  - Locked `owner` exclusively to the single verified Owner Google identity (`isExclusiveOwner()`) with zero document-role fallback, retired `/api/owner-verify` (`HTTP 410 Gone`), removed passphrase claiming UI/handlers, and restricted Owner role assignments on other accounts strictly to `'admin' | 'user'`.
- **Sign-Out Privilege Retention & Auth-Listener Reset (`providers/AppProvider.tsx`, `components/FreeAIPoolModal.tsx`, `utils/free-ai-pool.ts`)**:
  - Unified logout identity to canonical `usr_guest_local` (`GUEST_USER_ID`), replaced unsafe `users[0]` fallback with `createGuestUser()`, handled `fbUser === null` Firebase auth sign-outs, and stripped any unauthorized cached `'owner'` roles in `loadFreePoolState()`.
- **Cross-User Project Sandbox Isolation (`providers/ProjectProvider.tsx`, `utils/sandbox-workspace.ts`)**:
  - Stopped writing authenticated user projects to global `ide_projects` / `ide_current_project` and restricted one-time legacy migration strictly to the local Guest sandbox so User A's projects can never leak into User B's workspace.
- **Moderation Guards & Owner Prompt Synchronization (`providers/AppProvider.tsx`, `components/FreeAIPoolModal.tsx`)**:
  - Enforced `canAssignGovernanceRole` and `canModerateGovernanceUser` so Admins can moderate regular users only (never the Owner, other Admins, or themselves), and synced Owner system prompt drafts via `useEffect` when opening the modal or loading settings.

---

## [1.9.1] - 2026-11-28

### Security
- **Hardened Firestore Security Rules & Zero-Backdoor Owner Governance (`firestore.rules`, `firebase-blueprint.json`, `app/api/owner-verify+api.ts`, `utils/free-ai-pool.ts`, `utils/firebase-client.ts`, `providers/AppProvider.tsx`, `components/FreeAIPoolModal.tsx`)**:
  - Deployed least-privilege Firestore rules with a global default-deny catch-all, `email_verified == true` enforcement, strict document ID validation (`isValidId`), `hasAll`/`hasOnly` schema checks, action-gated `affectedKeys().hasOnly(...)` updates blocking role/quota self-escalation, safe `!('rawKey' in data)` checks, and corrected `/poolKeys/{keyId}` ownership rules.
  - Removed client-side hardcoded Owner passphrase prefixes (`DEV0-OWNER-*`), local first-user Owner auto-promotion, and unverified manual profile spoofing; added timing-safe server verification via `POST /api/owner-verify` (`OWNER_CLAIM_PASSPHRASE`).
- **Secret-Safe Runtime Firebase Configuration (`app/api/firebase-config+api.ts`, `utils/firebase-config.ts`, `.gitignore`)**:
  - Eliminated static bundling of `firebase-applet-config.json` and added runtime resolution via `FIREBASE_CONFIG_JSON`, `FIREBASE_*`, `EXPO_PUBLIC_FIREBASE_*`, or `/api/firebase-config` (`Cache-Control: no-store`).
- **Outbound SSRF Protection (`utils/url-safety.ts`, `app/api/fetch+api.ts`, `app/api/models+api.ts`, `app/api/pool+api.ts`)**:
  - Added shared `validateOutboundUrl` blocking loopback, RFC 1918 private networks, CGNAT, link-local / cloud metadata endpoints, IPv6 private/mapped ranges, obfuscated numeric/hex/octal IPs, embedded credentials, and non-HTTP(S) schemes, with explicit opt-in strictly for local LLM server ports (`1234`, `11434`, `8080`).

### Fixed
- **Server Key Vault Payload Alignment (`app/api/pool+api.ts`)**:
  - Aligned `register_key` (accepting both nested `body.key` and flat payloads) and `update_key_thresholds` with `AppProvider.tsx`.
- **React Hook Closures, Cross-Platform Web Safety & ESLint Cleanliness (`providers/ChatProvider.tsx`, `providers/AgentProvider.tsx`, `components/AgentPlanView.tsx`, `utils/download.ts`, `utils/memo-system.ts`, `app/(tabs)/settings/index.tsx`, `app/(tabs)/chat/index.tsx`, `app.json`)**:
  - Resolved missing hook dependencies, fixed `AgentPlanView` auto-collapse behavior, guarded Web `localStorage` and `Alert.alert` calls, replaced `Settings` clipboard alert with a cross-platform toast banner, standardized `app.json` branding (`Dev0` `1.9.0`), polished product copy across UI screens, and expanded automated tests to **108 passing tests**.

---

## [1.9.0] - 2026-11-10

### Added
- **Bilingual Master Concept & Architecture System (`docs/MASTER_CONCEPT.md`, `docs/MASTER_CONCEPT.de.md`, `components/MasterConceptModal.tsx`)**:
  - Authored complete English and German Master Concept whitepapers explaining Dev0's core philosophy, target audiences, and 6 technological pillars.
  - Added the interactive bilingual (`DE` / `EN`) **Master Concept & System Architecture Modal** (`MasterConceptModal.tsx`) accessible from the Projects toolbar and Settings.
- **Complete Bilingual (EN / DE) Documentation Suite (`docs/*.md`, `docs/*.de.md`, `README.md`, `README.de.md`, module `README.md`s)**:
  - Provided parallel English (`.md`) and German (`.de.md`) editions for `README`, `MASTER_CONCEPT`, `SYSTEM_OVERVIEW`, `MULTI_AGENT_IMPLEMENTATION`, `SYSTEM_START`, `AUDIT_REPORT`, and `IMPLEMENTATION_REPORT`, and updated all 11 module `README.md` files with bilingual EN/DE documentation.

### Removed
- **Duplicate & Obsolete Documentation Fragments**:
  - Removed 12 duplicate/fragment `.md` files in `docs/` (`FIXES_*.md`, `NULL_SAFETY_COMPLETE.md`, `QUESTIONS_PHASE_UI_COMPLETE.md`, `docs/AGENTS.md`, `docs/CLAUDE.md`, `docs/copilot-instructions.md`, `docs/README_changes.md`, `docs/info.md`), legacy `.qoder/rules/lessons_learned.md` and `user.md`, and root dummy files (`Update`, `Update2`).

---

## [1.8.0] - 2026-11-09

### Added
- **Extra YAML Learning Engine, `.ZIP` Skill Pack Importer & 1-Click AI Repair (`utils/skill-loader.ts`, `components/SubAgentStudioModal.tsx`, `providers/AppProvider.tsx`, `providers/ChatProvider.tsx`, `components/ChatBubble.tsx`)**:
  - Replaced the legacy 5 Identity Files (`SOUL.md`, `AGENTS.md`, `IDENTITY.md`, `USER.md`, `MEMORY.md`) with `.md`/`.yml`/`AGENTS.md`/`.zip` skill pack importing (`importSkillsFromZipOrFiles`), `.qoder/` prefix stripping (`formatSkillSourceForDisplay`), `! CORRUPTED YAML` flagging + 1-click **"Fix with AI"** repair (`repairCorruptedSkillContent`), **Always (Background)** vs. **Custom Trigger Words / Phrases / Letters** (`matchActiveSkillsForTurn`), and bottom-right `Loaded: <Skills / AGENTS.md>` badges in Chat.
- **Animated Reasoning Orb -> Single Text-Streaming Box (`components/ThinkingBlock.tsx`, `app/(tabs)/chat/index.tsx`, `utils/ai-service.ts`)**:
  - Enforced `<think>...</think>` extended thinking, rendered **only** the **Animated Reasoning Orb** when `isLive && !hasRealReasoning`, and transitioned into **one single text-streaming box** once reasoning tokens arrive.
- **Classic Projects View, 1-Click Project Deletion, Dashboard in Slot 1, Interactive Drag-and-Drop Synapse Graph & English Tutorial (`app/(tabs)/(home)/index.tsx`, `providers/ProjectProvider.tsx`, `app/(tabs)/tools/index.tsx`, `components/SynapseGraphView.tsx`, `components/TutorialModal.tsx`)**:
  - Restored classic File Tree default view (`viewMode = 'tree'`), fixed 1-click project deletion (`deleteProject`), placed `Dashboard` in Slot 1 of Tools (`[Dashboard, Tools, Plans, Graph, Search, Chat]`), added Node Drag-and-Drop and Left/Right-Click menus to `SynapseGraphView`, added Codebase & Graph Node search, and added the 5-step English System Tutorial.

---

## [1.7.0] - 2026-11-09

### Added
- **Real Free Firebase Google Sign-In & Zero-Placeholder Guard (`utils/firebase-client.ts`, `firebase-applet-config.json`, `firestore.rules`, `utils/free-ai-pool.ts`, `providers/AppProvider.tsx`, `components/FreeAIPoolModal.tsx`)**:
  - Provisioned real Firebase Authentication (`GoogleAuthProvider` + `signInWithPopup`) and Firestore persistence (`users`, `pool_keys`, `pool_logs`).
  - Added `detectAuthOrKeyPlaceholder` to reject simulated emails (`google.user@gmail.com`), built-in placeholder pool keys (`pool_builtin_studio_free`, `rork_builtin`), and dummy keys.
- **Server-Only API Key Vault Proxy (`/api/pool`) & 50% Emergency Auto-Cutoff (Not-Aus) Without Deletion (`app/api/pool+api.ts`, `utils/free-ai-pool.ts`, `utils/ai-service.ts`)**:
  - Added server-side `/api/pool` vault proxy that stores raw shared API keys off the client, enforces `clampMaxTokensForPoolKey`, and blocks key-extraction prompt jailbreaks (`inspectPromptForKeyJailbreak`).
  - Added configurable `notifyAtPercent` (default `40%`) and `emergencyCutoffPercent` (default `50%` Emergency Auto-Cutoff / Not-Aus) that pauses the key (`status: 'emergency_stop'`, `isActive: false`) and alerts the Owner **without deleting any key**.
- **Mutual-Exclusive Tool Isolation, Hidden Disabled Tools & Full Owner Governance (`types/index.ts`, `utils/ai-service.ts`, `providers/ChatProvider.tsx`, `app/(tabs)/tools/index.tsx`, `components/FreeAIPoolModal.tsx`)**:
  - Blocked `zip_create`, `zip_read`, and `draft_agent_plan` (`isChatModeOnlyTool`) in Agent Mode (`agentMode: true`) so the agent never creates ZIP archives when working inside a project.
  - Hid disabled/mode-excluded tools from standard users in `ToolsScreen` while adding an Owner/Admin toggle (`Owner: Show Disabled`).
  - Replaced the hardcoded `Cap 50k` button with a custom numeric token quota setter (`0` = Unlimited) and added a **Live Owner System Prompts & Agent Directives** controller (`customSystemPrompt`, `customChatModePrompt`, `customPlannerPrompt`).
- **AI YAML Skill Creator (`create_yaml_skill`) & Non-Destructive Memory Graph Cleanup (`utils/skill-loader.ts`, `utils/synapse-graph.ts`, `components/SynapseGraphView.tsx`, `.qoder/rules/Agent.md`)**:
  - Added `create_yaml_skill` (`createAndValidateYamlSkillFile`) so Dev0 can create validated `.qoder/rules/<slug>.md` or `.agents/skills/<slug>.md` files with proper YAML frontmatter.
  - Added `cleanStaleMemoryGraphLinks` to repair stale `[Synapse: <deleted_file>]` references without deleting any user memory.
  - Rewrote `.qoder/rules/Agent.md` in 100% English.

### Fixed
- **Metro Watcher `ENOENT` Crash on `@firebase/.bun-tmp-*` (`metro.config.js`, `scripts/patch-modules.js`)**:
  - Blocked `/\/\.bun-tmp-[^/]+/` in `metro.config.js` (`resolver.blockList`), cleaned leftover `.bun-tmp-*` directories in `scripts/patch-modules.js`, and patched `metro-file-map` watchers (`FallbackWatcher.js` / `NodeWatcher.js`) to ignore transient `ENOENT` errors.
- **Duplicate Live `ThinkingBlock` & Normal Chat Mode Sub-Agent Bar (`providers/ChatProvider.tsx`, `app/(tabs)/chat/index.tsx`)**:
  - Removed the duplicate `thinking_...` placeholder message in `ChatProvider.tsx` (`runManualLoop`) so only a single live `ThinkingBlock` renders in `ChatScreen`, and hid the Sub-Agents / Workflow bar when in Normal Chat Mode (`!agentMode`).

---

## [1.6.0] - 2026-10-27


### Added
- **Normal Chat Mode vs. Agent Mode Tool Isolation & Downloadable ZIP Bundles (`utils/chat-zip.ts`, `utils/ai-service.ts`, `providers/ChatProvider.tsx`, `components/ChatBubble.tsx`, `types/index.ts`)**:
  - Isolated Normal Chat Mode from direct project filesystem and `sub_agent` tools (`isProjectFilesystemOrAgentOnlyTool`).
  - Added `zip_create` and `zip_read` tools to package generated files in Normal Chat Mode into standards-compliant PKZIP archives rendered as interactive **ZIP Download Graphic Cards** (`ChatBubble.tsx`), and automatically converted stray `write_file`/`create_file` calls in Normal Chat Mode into downloadable `.zip` bundles.
  - Added `draft_agent_plan` to render interactive **Execution Plan Graphic Cards** in Chat with **Proceed in Agent Mode** and **Edit / Refine Plan** floating modal support.
  - Added `read_other_chat_messages` (`utils/cross-chat-reader.ts`) for token-efficient (< 1,750 chars) BM25 keyword search across stored chat sessions.
- **Standalone Memory Graph vs. Project Code Graph Tabs & Memory Graph AI Tools (`utils/synapse-graph.ts`, `components/SynapseGraphView.tsx`, `providers/ChatProvider.tsx`, `providers/AppProvider.tsx`)**:
  - Split `SynapseGraphView` into two tabs: **Memory Graph** (`buildMemoryOnlySynapseGraph`, works with or without an active project, with quick Add Memory and Delete Memory actions) and **Project Code Graph** (requires an active project).
  - Added `memory_search`, `memory_update`, `memory_delete`, and `memory_graph_query` tools so Dev0 can manage the Memory Graph even when no project is open.
- **Built-in Dual Git & Restore Point System (`utils/git-restore.ts`, `app/(tabs)/(home)/index.tsx`, `providers/ChatProvider.tsx`, `providers/ProjectProvider.tsx`)**:
  - Implemented dual restore points combining instant browser snapshots (`IndexedDB`/`AsyncStorage`) with Docker `/api/sandbox` Git commits.
  - Added `git_status`, `git_create_restore_point`, `git_list_restore_points`, and `git_restore_point` AI tools plus an interactive **Built-in Git & Restore Points** modal in `ProjectsScreen`.
- **100% English UI, "AI Generate All" Striped Lock Overlay, Live Read-Only Sub-Agent Viewer & Zero Hardcoded Templates (`components/SubAgentFloatingQuestionModal.tsx`, `app/(tabs)/chat/index.tsx`, `components/SubAgentStudioModal.tsx`, `utils/skill-loader.ts`, `utils/subagent-workspace.ts`)**:
  - Removed all hardcoded Sub-Agent templates (`DEFAULT_CUSTOM_SUB_AGENT_TEMPLATES = []`), hardcoded workspace skills (`BUILTIN_WORKSPACE_SKILL_FILES = []`), and default workflow/cron entries.
  - Added **"AI Generate All"** button with a diagonal striped lock overlay in `SubAgentFloatingQuestionModal` (`generateSmartSubAgentConfig`).
  - Added a **Live Read-Only Sub-Agent Stream Modal** with a disabled grayed-out input bar when clicking any Sub-Agent in Chat, and enabled deleting Sub-Agents in `SubAgentStudioModal`, `ChatScreen`, and `ToolsScreen`.
  - Translated all remaining German UI strings across modals, banners, and screens into English.

---

## [1.5.0] - 2026-10-27

### Added
- **Sandboxed User Workspaces & Optional Docker Container Backend (`utils/sandbox-workspace.ts`, `utils/sample-project.ts`, `app/api/sandbox+api.ts`, `Dockerfile.sandbox`, `docker-compose.sandbox.yml`, `providers/ProjectProvider.tsx`)**:
  - Replaced self-source project exposure (`studio-ide`) with isolated per-user IndexedDB/AsyncStorage workspaces (`dev0_sandbox_projects_v2_<userId>`) and an optional non-root Docker sandbox backend (`/api/sandbox`).
  - Added automatic self-source stripping (`sanitizeUserSandboxProjects`) so neither users nor AI tools can read or modify the host application's source code.
- **Zero-PII Google Sign-In, Owner Claim & 3-Tier RBAC in "AI for Free" (`utils/free-ai-pool.ts`, `components/FreeAIPoolModal.tsx`, `providers/AppProvider.tsx`)**:
  - Removed all hardcoded email addresses from the repository and added `maskEmailAddress` privacy protection.
  - Implemented 3-Tier RBAC: **Owner** (`canManageUsers: true`, `canViewUserChats: true`), **Admin** (`canManageUsers: true`, `canViewUserChats: false`), and **User** (`canManageUsers: false`, `canViewUserChats: false`).
  - Added Google Sign-In and Owner Passphrase Claim (`verifyOwnerClaimPassphrase`) directly in the "AI for Free" modal and Settings tab.
- **Real-Time Per-Chat Debug Telemetry & Automatic Free Pool Key Rotation (`utils/free-ai-pool.ts`, `providers/ChatProvider.tsx`, `components/FreeAIPoolModal.tsx`)**:
  - Initialized all token and request counters at `0` with zero fake numbers.
  - Recorded a verified `ChatDebugLogEntry` after every chat turn (latency in ms, exact API vs. BPE token source, prompt/completion/total tokens, tool calls, fallback, and pool key ID) and automatically rotated to the next active pool key upon reaching 100% of token or time quota.
- **Provider Model Catalog Search with Yellow Match Highlight & Local/LM Studio/Ollama Presets (`app/(tabs)/settings/index.tsx`, `types/index.ts`)**:
  - Added live model search across all providers that highlights matching model names and exact provider IDs in yellow (`#FACC15`) with a yellow match badge.
  - Added dedicated 1-tap presets and dynamic `/api/models` discovery for **LM Studio (`http://localhost:1234/v1`)**, **Ollama (`http://localhost:11434/v1`)**, and **Local OpenAI-Compatible (`http://localhost:8080/v1`)** endpoints under Custom Provider.
- **Hidden `.agents/<slug>/` Sub-Agent Workspaces, Mandatory `finish_task` Tool, Cron Jobs & Pause/Sleep Mode (`utils/subagent-workspace.ts`, `providers/ChatProvider.tsx`, `providers/AgentProvider.tsx`, `app/(tabs)/chat/index.tsx`)**:
  - Every Sub-Agent automatically maintains hidden English documentation files (`.agents/<slug>/README.md`, `RULES.md`, `STATUS.md`, `LOG.md`) hidden from the user file tree (`filterVisibleUserFiles`) and excluded via `.gitignore`.
  - Added `finish_task`, `create_cron_job`, `sleep_agent`, and `inspect_subagent_workspace` tools, plus an interactive **Sub-Agent Workflow, Cron & Pause Graph** card in ChatScreen.

### Fixed
- **Eliminated False-Positive `KI-Rückfragen offen (1)` Banner on Plain-Text Replies (`utils/subagent-question-relay.ts`, `providers/ChatProvider.tsx`)**:
  - Removed heuristic `detectSubAgentQuestionFromTurn` calls on normal plain-text assistant responses and required an explicit `ask_user_question` `toolCallId` in `hasExplicitQuestionToolCall`.

---

## [1.3.0] - 2026-10-27

### Added
- **Dedicated `ask_user_question` Tool & Sub-Agent Floating Question Window (`utils/subagent-question-relay.ts`, `components/SubAgentFloatingQuestionModal.tsx`, `utils/ai-service.ts`, `types/index.ts`)**:
  - Added the `ask_user_question` tool (`TOOL_DEFINITIONS` and `TOOL_REGISTRY`) for structured AI and Sub-Agent clarification questions.
  - Added `SubAgentFloatingQuestionModal` floating window that launches automatically when a question comes via/about a Sub-Agent, captures role, name, allowed file globs, and answers, relays all information back to the Main Creator Agent (`buildMainCreatorRelayPrompt`), and saves the Sub-Agent to the persistent Saved Sub-Agents list (`createSavedSubAgentFromQuestionResponse`).
- **Saved Sub-Agents Quick List in Chat & Agent Dashboard (`app/(tabs)/chat/index.tsx`, `components/MultiAgentUI.tsx`, `app/(tabs)/tools/index.tsx`)**:
  - Added a persistent Saved Sub-Agents bar in `ChatScreen` and a Saved Sub-Agents section in `AgentDashboard` so all saved Sub-Agents are immediately visible and launchable with one tap.
- **Expanded Unit & Integration Test Suite (`__tests__/utils/subagent-question-and-pool.test.ts`, `scripts/test-runner.js`)**:
  - Added automated tests verifying strict tool-only question detection, Sub-Agent floating question relay, saved Sub-Agent list persistence, and Free AI Key Pool multi-key quota rotation and user scoping.

### Fixed
- **Eliminated False-Positive `KI-Rückfragen offen / Überspringen & Direkt starten (Skip)` Banner (`providers/ChatProvider.tsx`, `utils/subagent-question-relay.ts`)**:
  - Replaced the naive plain-text `?` check in `hasPendingChatQuestions` with `hasExplicitQuestionToolCall`, ensuring the Skip banner only appears when the AI explicitly invokes `ask_user_question` (or when an `AgentPlan` is in `clarifying` status), never on normal conversational messages ending with `?`.
- **Netlify & GitHub Actions Build Hardening (`.npmrc`, `netlify.toml`, `package.json`, `.github/workflows/lint.yml`)**:
  - Added `.npmrc` (`legacy-peer-deps=true`, `engine-strict=false`), configured `NODE_VERSION = "20"`, `node_bundler = "esbuild"`, and `status = 200` redirects in `netlify.toml`, and ensured `npm run export-web` / `npm run build` always execute `node scripts/patch-modules.js` prior to `expo export -p web`.

---

## [1.2.0] - 2026-10-27

### Added
- **Interactive Synapse Memory Graph & Code Localization (`utils/synapse-graph.ts`, `components/SynapseGraphView.tsx`, `app/(tabs)/(home)/index.tsx`)**:
  - Inspired by *RepoGraph* (ICLR 2025) and *LocAgent* (ACL 2025), indexes all project files, exported functions/components/hooks/classes, import edges, call-graph relationships, persistent memories (`MemoEntry`), and YAML skills (`ParsedYamlSkill`) into an interactive 2D neural synapse network.
  - Integrated into the **Projects** screen (`Synapse Graph` vs. `Files` toggle) and renders a zero-project creation state when no project is open.
  - Added the `localize_code_graph` AI tool (`utils/ai-service.ts`, `ChatProvider.tsx`, `AgentProvider.tsx`) so agents can retrieve a 2-hop ego-subgraph of relevant files, callers/callees, and code snippets instead of reading entire files.
- **3-Tier Hybrid ReAct / XML / JSON Tool Parser (`utils/ai-service.ts`)**:
  - Added `parseToolCallsFromText` and `repairAndParseJSON` supporting Tier 1 (` ```tool ` / ` ```json ` fenced blocks), Tier 2 (`<tool_call>`, `<function_call>`, `<tool>...</tool><args>...</args>` XML tags), and Tier 3 (`Action:` / `Action Input:` ReAct blocks) for local models (Ollama, LM Studio, vLLM, Qwen, DeepSeek, Llama).
- **YAML Frontmatter Skill Loader & Custom Sub-Agent Studio (`utils/skill-loader.ts`, `components/SubAgentStudioModal.tsx`)**:
  - Parses YAML frontmatter (`name`, `description`, `trigger`, `alwaysApply`, `allowedTools`, `allowedFiles`) from `.qoder/rules/*.md`, `.agents/*.md`, and project files.
  - Added `SubAgentStudioModal` to create, edit, and run custom Sub-Agent templates (`CustomSubAgentTemplate`) with scoped file glob enforcement (`isFileAllowedForSubAgent`) and callable via the `sub_agent` tool.
- **"AI for Free" Shared Key Pool, Real BPE Token Reader & Zero-Config Admin Governance (`utils/free-ai-pool.ts`, `components/FreeAIPoolModal.tsx`, `providers/AppProvider.tsx`)**:
  - Added floating **"AI for Free"** modal accessible from Settings and Tools.
  - Users can share keys to the pool with **Token Limits** and/or **Time Limits**, optionally scoped to a specific `User ID` (`*` or `usr_...`). Raw keys are encrypted at rest (`encodePoolSecret`) and masked (`gsk_••••••••••••9a1f`) so no other user can ever view the secret key.
  - Added `extractActualTokenUsage` + `estimateTokensBPE` (cl100k BPE subword tokenizer) for real token accounting, automatic 80% quota warnings, and zero-downtime key rotation when quotas or time limits expire.
  - Zero-config local DB (`IndexedDB` + `AsyncStorage`) supports Owner & Admin user governance with user timeouts, suspensions, token quota management, and chat moderation.
- **CORS-Safe Custom Models Proxy & WebAssembly HTML Preview (`app/api/models+api.ts`, `components/HTMLPreview.tsx`, `types/index.ts`)**:
  - Added `/api/models` server proxy so custom OpenAI-compatible endpoints never fail with `NetworkError when attempting to fetch resource`.
  - Upgraded `HTMLPreview.tsx` with a cross-platform Web `<iframe srcDoc>` + native `WebView`, viewport switcher (`Mobile`, `Tablet`, `Desktop`), live console drawer, and `window.runWasmBytes` WebAssembly execution helper.
  - Added active 2026 Gemini models (`gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.0-flash`, `gemini-2.0-flash-lite`).
- **Root-Cause Bug Documentation (`bugs/README.md`, `bugs/BUG_01_*.md`, `bugs/BUG_02_*.md`, `bugs/BUG_03_*.md`)**:
  - Documented all diagnosed bugs, token burn causes, SDK deprecations, CORS model errors, and architectural fixes in English.

### Fixed
- **Eliminated `@rork-ai/toolkit-sdk` Deprecation Warnings (`providers/ChatProvider.tsx`)**:
  - Removed deprecated `createRorkTool` and `useRorkAgent` invocations and unified all providers onto the resilient `callAI` pipeline.

---

## [1.1.0] - 2026-10-27

### Fixed
- **Gemini / OpenRouter / OpenAI `thoughtSignature` HTTP 400 Error (`utils/ai-service.ts`, `utils/chat-compression.ts`, `providers/ChatProvider.tsx`, `providers/AgentProvider.tsx`, `types/index.ts`)**:
  - Resolved `HTTP 400: Function call is missing a thought_signature in functionCall parts (default_api:get_active_tools)` returned by Gemini 2.5 / 3 thinking models.
  - Extended `ToolCall` interface with `thoughtSignature?: string` and `extra_content?: Record<string, any>`.
  - Preserved `thoughtSignature` and `extra_content.google.thought_signature` across `callOpenAI`, `callOpenRouter`, `callGemini`, `extractNativeToolCalls`, `compressAndSanitizeMessagesForAPI`, `ChatProvider`, and `AgentProvider`.
  - Registered `get_active_tools` in `ChatProvider` Rork SDK tool definitions for parity with direct API tool schemas.
  - Implemented automatic self-healing fallback (`isThoughtSignatureError` + `flattenUnsignedToolCalls`) that retries failed requests in-place by serializing legacy or unsigned historical tool calls into structured text context.
- **Dashboard Tab-Lock Bug (`app/(tabs)/tools/index.tsx`, `components/MultiAgentUI.tsx`)**:
  - Fixed the `useEffect` dependency loop in `ToolsScreen` (`[params.tab, activeTab]`) that repeatedly forced `activeTab` back to `'dashboard'` whenever the user clicked `Tools`, `Plans`, `Memos`, or `Search` while `?tab=dashboard` remained in route params.
  - Added `handleSelectTab` in `ToolsScreen` to synchronize `router.setParams({ tab: resolvedTab })` on sub-tab selection.
  - Added a persistent **Quick-Return Navigation Bar** (`Tools Registry`, `Plans`, `AI Chat`, `Projects`) at the top of `AgentDashboard` so users can immediately switch views or tabs from inside the multi-agent dashboard.
- **Web Dev Server, `/api/chat` Content-Encoding Fix & Bundle Optimization (`package.json`, `app/api/chat+api.ts`, `metro.config.js`, `scripts/patch-modules.js`, `components/SponsorBanner.tsx`)**:
  - Added `"dev": "expo start --web --port 3000"` and `"build": "expo export -p web"` scripts to `package.json` for AI Studio preview compatibility on port 3000.
  - Stripped upstream `content-encoding: br` / `content-encoding: none` and hop-by-hop headers in `app/api/chat+api.ts` so decompressed proxy payloads do not trigger `ERR_CONTENT_DECODING_FAILED` (`A network error occurred.`) in browsers over HTTP/2.
  - Routed Web AI Chat `'rork'` requests through the unified `callAI` loop (`providers/ChatProvider.tsx`) and removed telemetry/error-hijacking wrapper injection in `metro.config.js`.
  - Patched `expo/src/async-require/hmr.ts` and tree-shook `lucide-react-native` ESM exports in `scripts/patch-modules.js` (reducing Web bundle size by ~4 MB) and pre-warmed the Metro server.
  - Added `SponsorButtonEmbed` with a `Platform.OS === 'web'` fallback button in `SponsorBanner.tsx` so Web builds do not fail on native `react-native-webview` iframes.
- **Cross-Platform Modals & Context Menus (`app/(tabs)/(home)/index.tsx`, `components/FileTreeItem.tsx`, `app/editor.tsx`, `app/(tabs)/tools/index.tsx`)**:
  - Replaced `Alert.alert` and iOS-only `Alert.prompt` calls with cross-platform React Native `Modal` dialogs for file/folder actions, renaming, deletion confirmation, unsaved editor changes, and system notices.
  - Added an explicit `MoreHorizontal` (`•••`) button on every `FileTreeItem` row so Web and desktop users can trigger file/folder actions without relying on mobile long-press gestures.
  - Enforced $\ge 40\text{–}44\text{px}$ touch targets across header actions, sub-tabs, and tool cards.

### Added
- **Modern Linter Suite (`biome.json`, `package.json`)**:
  - Installed and configured `@biomejs/biome` and `oxlint` alongside ESLint and TypeScript (`npm run lint:biome`, `npm run lint:oxlint`, `npm run lint:all`, `npm run typecheck`).
- **Automated Unit Tests (`__tests__/utils/chat-compression.test.ts`)**:
  - Added unit tests covering `thoughtSignature` and `extra_content` preservation in `compressAndSanitizeMessagesForAPI`, `formatMessagesForOpenAI`, `formatMessagesForGemini`, and `isThoughtSignatureError`.
- **Technical Audit & Documentation (`docs/AUDIT_REPORT.md`, `CHANGELOG.md`, `.qoder/rules/lessons_learned.md`, `AGENTS.md`)**:
  - Documented root causes, architectural fixes, linter audit results, and lessons learned.

### Removed
- Cleaned up 14 leftover patch, backup, and scratch files (`providers/ChatProvider.tsx.orig`, `providers/ChatProvider.tsx.rej`, `utils/ai-service.ts.orig`, `fix-*.patch`, `patch_chat_provider*`, `test-*.ts`, `fix-url.ts`).

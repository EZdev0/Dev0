import { useState, useEffect, useCallback, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import createContextHook from '@nkzw/create-context-hook';
import {
  AppSettings,
  TodoItem,
  MemoEntry,
  DEFAULT_SETTINGS,
  ToolPermission,
  TOOL_REGISTRY,
  AIProviderType,
  AIProtocolType,
  getProviderApiKey,
  isLearningTool,
  isLearningEnabled,
  syncLearningSettings,
} from '@/types';
import { setMemoSystemEnabled } from '@/utils/memo-system';
import {
  FreePoolState,
  SharedPoolKey,
  TokenUsageRecord,
  ChatDebugLogEntry,
  PoolUserRole,
  GUEST_USER_ID,
  GUEST_USER_EMAIL,
  NEUTRAL_UNSET_USERNAME,
  createDefaultFreePoolState,
  createGuestUser,
  loadFreePoolState,
  saveFreePoolState,
  encodePoolSecret,
  maskApiKey,
  maskEmailAddress,
  evaluatePoolKeyStatus,
  selectActivePoolKeyForUser,
  isVerifiedOwnerIdentity,
  enforceSingleOwnerRole,
  validateUsername,
  getUserDisplayLabel,
  canAssignGovernanceRole,
  canModerateGovernanceUser,
  createOwnerSecurityNotification,
  detectAuthOrKeyPlaceholder,
} from '@/utils/free-ai-pool';
import {
  fetchFirestoreUserProfile,
  fetchFirestoreUsersForOwner,
  updateFirestoreUsername,
  updateFirestoreUserGovernance,
  signInWithFirebaseGooglePopup,
  signOutFirebaseUser,
  subscribeToFirebaseAuth,
  testFirestoreConnection,
} from '@/utils/firebase-client';
import {
  CustomSubAgentTemplate,
  UploadedSkillFileEntry,
  DEFAULT_CUSTOM_SUB_AGENT_TEMPLATES,
  loadCustomSubAgentTemplates,
  saveCustomSubAgentTemplates,
  loadSkillEnabledOverrides,
  saveSkillEnabledOverrides,
  loadSkillTriggerOverrides,
  saveSkillTriggerOverrides,
  loadUploadedSkillFiles,
  saveUploadedSkillFiles,
} from '@/utils/skill-loader';
import { SkillTriggerOverrideConfig } from '@/types';
import {
  SubAgentWorkflowGraphState,
  SubAgentCronJob,
  createDefaultWorkflowGraphState,
  loadSubAgentWorkflowState,
  saveSubAgentWorkflowState,
  createSubAgentCronJob,
  normalizeSubAgentSlug,
} from '@/utils/subagent-workspace';
import { resolveProviderProfile } from '@/utils/provider-registry';
import { isLocalEndpointUrl } from '@/utils/url-safety';
import { clearWafClearance } from '@/utils/waf-session';

function uniqueId(prefix: string = ''): string {
  return prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

export interface ChatTurnDebugMeta {
  provider: AIProviderType;
  model: string;
  latencyMs: number;
  toolCalls?: string[];
  usedFallback?: boolean;
  fallbackProvider?: string;
  chatTurnId?: string;
}

export const [AppProvider, useApp] = createContextHook(() => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [memos, setMemos] = useState<MemoEntry[]>([]);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [showSponsorModal, setShowSponsorModal] = useState<boolean>(false);
  const [showFreePoolModal, setShowFreePoolModal] = useState<boolean>(false);
  const [showSubAgentStudioModal, setShowSubAgentStudioModal] = useState<boolean>(false);
  const [showTutorialModal, setShowTutorialModal] = useState<boolean>(false);
  const [showMasterConceptModal, setShowMasterConceptModal] = useState<boolean>(false);
  const sponsorInteractionCountRef = useRef<number>(0);

  // "AI for Free" Pool & Zero-PII 3-Tier RBAC Governance State
  const [freePoolState, setFreePoolState] = useState<FreePoolState>(() => createDefaultFreePoolState());
  const freePoolStateRef = useRef<FreePoolState>(freePoolState);
  freePoolStateRef.current = freePoolState;

  // Custom Sub-Agent Templates & YAML Skill Overrides + Uploaded Skill Files
  const [customSubAgents, setCustomSubAgents] = useState<CustomSubAgentTemplate[]>(
    DEFAULT_CUSTOM_SUB_AGENT_TEMPLATES,
  );
  const [skillEnabledOverrides, setSkillEnabledOverrides] = useState<Record<string, boolean>>({});
  const [skillTriggerOverrides, setSkillTriggerOverrides] = useState<Record<string, SkillTriggerOverrideConfig>>({});
  const [uploadedSkillFiles, setUploadedSkillFiles] = useState<UploadedSkillFileEntry[]>([]);

  // Dev0 Sub-Agent Workflow & Cron State (.agents/<slug>/)
  const [subAgentWorkflow, setSubAgentWorkflow] = useState<SubAgentWorkflowGraphState>(() =>
    createDefaultWorkflowGraphState(),
  );
  const subAgentWorkflowRef = useRef<SubAgentWorkflowGraphState>(subAgentWorkflow);
  subAgentWorkflowRef.current = subAgentWorkflow;

  const learningActive = isLearningEnabled(settings);

  useEffect(() => {
    setMemoSystemEnabled(true);
  }, [learningActive]);

  useEffect(() => {
    const load = async () => {
      try {
        const [
          settingsStr,
          todosStr,
          memosStr,
          loadedPool,
          loadedTemplates,
          loadedSkillOverrides,
          loadedTriggerOverrides,
          loadedUploadedSkills,
          loadedWorkflow,
        ] = await Promise.all([
          AsyncStorage.getItem('ide_settings'),
          AsyncStorage.getItem('ide_todos'),
          AsyncStorage.getItem('ide_memos'),
          loadFreePoolState(),
          loadCustomSubAgentTemplates(),
          loadSkillEnabledOverrides(),
          loadSkillTriggerOverrides(),
          loadUploadedSkillFiles(),
          loadSubAgentWorkflowState(),
        ]);
        if (settingsStr) {
          const parsed = JSON.parse(settingsStr);
          setSettings(prev => {
            const merged = syncLearningSettings(prev, parsed);
            setMemoSystemEnabled(true);
            return merged;
          });
        }
        if (todosStr) setTodos(JSON.parse(todosStr));
        if (memosStr) setMemos(JSON.parse(memosStr));
        if (loadedPool) {
          setFreePoolState(loadedPool);
          freePoolStateRef.current = loadedPool;
        }
        if (loadedTemplates) setCustomSubAgents(loadedTemplates);
        if (loadedSkillOverrides) setSkillEnabledOverrides(loadedSkillOverrides);
        if (loadedTriggerOverrides) setSkillTriggerOverrides(loadedTriggerOverrides);
        if (loadedUploadedSkills) setUploadedSkillFiles(loadedUploadedSkills);
        if (loadedWorkflow) {
          setSubAgentWorkflow(loadedWorkflow);
          subAgentWorkflowRef.current = loadedWorkflow;
        }
      } catch (e) {
        console.log('[App] Error loading settings:', e);
      } finally {
        setIsLoaded(true);
      }
    };
    load();
  }, []);

  const updateSubAgentWorkflow = useCallback(
    (updater: (prev: SubAgentWorkflowGraphState) => SubAgentWorkflowGraphState) => {
      setSubAgentWorkflow(prev => {
        const next = updater(prev);
        subAgentWorkflowRef.current = next;
        saveSubAgentWorkflowState(next).catch(console.log);
        return next;
      });
    },
    [],
  );

  const togglePauseSubAgent = useCallback(
    (slugOrRole: string, reason?: string) => {
      const slug = normalizeSubAgentSlug(slugOrRole);
      const now = Date.now();
      updateSubAgentWorkflow(prev => ({
        ...prev,
        updatedAt: now,
        nodes: prev.nodes.map(n => {
          if (n.slug !== slug && normalizeSubAgentSlug(n.role) !== slug) return n;
          const isSleeping = n.status === 'sleeping';
          return {
            ...n,
            status: isSleeping ? 'idle' : 'sleeping',
            sleepReason: isSleeping ? undefined : reason || 'Paused by user/Dev0',
            updatedAt: now,
          };
        }),
      }));
    },
    [updateSubAgentWorkflow],
  );

  const addSubAgentCronJob = useCallback(
    (params: {
      name: string;
      targetSubAgentSlug: string;
      targetRole: string;
      scheduleExpression: string;
      intervalMinutes?: number;
      triggerOnFinishOf?: string;
      taskInstruction: string;
      createdBy: 'dev0' | 'sub_agent' | 'user';
    }): SubAgentCronJob => {
      const job = createSubAgentCronJob(params);
      const now = Date.now();
      updateSubAgentWorkflow(prev => ({
        ...prev,
        updatedAt: now,
        cronJobs: [job, ...prev.cronJobs],
        nodes: prev.nodes.map(n =>
          n.slug === job.targetSubAgentSlug
            ? { ...n, cronJobIds: [...new Set([...n.cronJobIds, job.id])], updatedAt: now }
            : n,
        ),
      }));
      return job;
    },
    [updateSubAgentWorkflow],
  );

  const toggleSubAgentCronJob = useCallback(
    (cronId: string) => {
      updateSubAgentWorkflow(prev => ({
        ...prev,
        updatedAt: Date.now(),
        cronJobs: prev.cronJobs.map(c => (c.id === cronId ? { ...c, enabled: !c.enabled } : c)),
      }));
    },
    [updateSubAgentWorkflow],
  );

  const deleteSubAgentCronJob = useCallback(
    (cronId: string) => {
      updateSubAgentWorkflow(prev => ({
        ...prev,
        updatedAt: Date.now(),
        cronJobs: prev.cronJobs.filter(c => c.id !== cronId),
      }));
    },
    [updateSubAgentWorkflow],
  );

  const updateFreePoolState = useCallback((updater: (prev: FreePoolState) => FreePoolState) => {
    setFreePoolState(prev => {
      const next = updater(prev);
      freePoolStateRef.current = next;
      saveFreePoolState(next).catch(console.log);
      return next;
    });
  }, []);

  const togglePoolEnabled = useCallback((enabled: boolean) => {
    updateFreePoolState(prev => ({
      ...prev,
      poolEnabled: enabled,
    }));
  }, [updateFreePoolState]);

  const shareKeyToPool = useCallback((params: {
    provider: AIProviderType;
    model: string;
    rawKey: string;
    tokenLimit: number;
    durationMinutes: number | null;
    targetUserId: string;
    notifyAtPercent?: number;
    emergencyCutoffEnabled?: boolean;
    emergencyCutoffPercent?: number;
  }) => {
    const now = Date.now();
    const expiresAt = params.durationMinutes ? now + params.durationMinutes * 60 * 1000 : null;
    const notifyAtPercent = Math.min(99, Math.max(5, params.notifyAtPercent ?? 40));
    const emergencyCutoffEnabled = params.emergencyCutoffEnabled !== false;
    const emergencyCutoffPercent = Math.min(100, Math.max(10, params.emergencyCutoffPercent ?? 50));

    const activeSharer = freePoolStateRef.current.users.find(
      u => u.id === freePoolStateRef.current.currentUserId,
    );
    const newKey: SharedPoolKey = {
      id: uniqueId('pool_'),
      provider: params.provider,
      model: params.model,
      maskedKey: maskApiKey(params.rawKey),
      encodedSecret: encodePoolSecret(params.rawKey),
      ownerUserId: freePoolStateRef.current.currentUserId,
      ownerLabel: activeSharer
        ? getUserDisplayLabel(activeSharer)
        : maskEmailAddress(freePoolStateRef.current.currentUserEmail),
      targetUserId: params.targetUserId || '*',
      tokenLimit: Math.max(0, params.tokenLimit),
      tokensUsed: 0,
      promptTokensUsed: 0,
      completionTokensUsed: 0,
      createdAt: now,
      expiresAt,
      isActive: true,
      status: 'active',
      notifyAtPercent,
      emergencyCutoffEnabled,
      emergencyCutoffPercent,
      notifiedThreshold: false,
      notifiedEmergencyStop: false,
    };

    // Sync key into server-side /api/pool vault so raw keys are protected server-side
    if (typeof fetch !== 'undefined') {
      fetch('/api/pool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register_key',
          key: {
            id: newKey.id,
            provider: newKey.provider,
            model: newKey.model,
            rawKey: params.rawKey,
            ownerUserId: newKey.ownerUserId,
            targetUserId: newKey.targetUserId,
            tokenLimit: newKey.tokenLimit,
            expiresAt: newKey.expiresAt,
            notifyAtPercent,
            emergencyCutoffEnabled,
            emergencyCutoffPercent,
          },
        }),
      }).catch(() => {});
    }

    updateFreePoolState(prev => ({
      ...prev,
      poolEnabled: true,
      sharedKeys: [newKey, ...prev.sharedKeys],
      notifications: [
        {
          id: uniqueId('notif_'),
          level: 'success',
          title: 'Key Added to Server Vault & Free Pool',
          message: `Masked key (${newKey.maskedKey}) for ${params.provider.toUpperCase()} (${params.model}) is active. Alert at ${notifyAtPercent}%, Emergency Auto-Cutoff at ${emergencyCutoffEnabled ? emergencyCutoffPercent + '%' : 'OFF'}.`,
          timestamp: now,
          read: false,
        },
        ...prev.notifications.slice(0, 29),
      ],
    }));
  }, [updateFreePoolState]);

  const removePoolKey = useCallback((keyId: string) => {
    const current = freePoolStateRef.current;
    const activeUser = current.users.find(u => u.id === current.currentUserId);
    const callerIsOwner =
      activeUser?.role === 'owner' && isVerifiedOwnerIdentity(activeUser.email, true);

    if (typeof fetch !== 'undefined') {
      fetch('/api/pool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove_key',
          keyId,
          callerUserId: current.currentUserId,
          callerIsOwner,
        }),
      }).catch(() => {});
    }

    updateFreePoolState(prev => ({
      ...prev,
      sharedKeys: prev.sharedKeys.filter(k => k.id !== keyId),
    }));
  }, [updateFreePoolState]);

  const togglePoolKeyActive = useCallback((keyId: string) => {
    updateFreePoolState(prev => ({
      ...prev,
      sharedKeys: prev.sharedKeys.map(k => {
        if (k.id !== keyId) return k;
        const nextActive = !k.isActive;
        const updated: SharedPoolKey = {
          ...k,
          isActive: nextActive,
          notifiedEmergencyStop: nextActive ? false : k.notifiedEmergencyStop,
          emergencyStopReason: nextActive ? undefined : k.emergencyStopReason,
        };
        updated.status = evaluatePoolKeyStatus(updated);
        return updated;
      }),
    }));
  }, [updateFreePoolState]);

  const updatePoolKeyThresholds = useCallback(
    (
      keyId: string,
      updates: {
        notifyAtPercent?: number;
        emergencyCutoffEnabled?: boolean;
        emergencyCutoffPercent?: number;
        tokenLimit?: number;
        isActive?: boolean;
      },
    ) => {
      const current = freePoolStateRef.current;
      const activeUser = current.users.find(u => u.id === current.currentUserId);
      const callerIsOwner =
        activeUser?.role === 'owner' && isVerifiedOwnerIdentity(activeUser.email, true);

      updateFreePoolState(prev => ({
        ...prev,
        sharedKeys: prev.sharedKeys.map(k => {
          if (k.id !== keyId) return k;
          const updated: SharedPoolKey = {
            ...k,
            ...(updates.notifyAtPercent !== undefined
              ? { notifyAtPercent: Math.min(99, Math.max(5, updates.notifyAtPercent)), notifiedThreshold: false }
              : {}),
            ...(updates.emergencyCutoffEnabled !== undefined
              ? { emergencyCutoffEnabled: updates.emergencyCutoffEnabled }
              : {}),
            ...(updates.emergencyCutoffPercent !== undefined
              ? { emergencyCutoffPercent: Math.min(100, Math.max(10, updates.emergencyCutoffPercent)), notifiedEmergencyStop: false }
              : {}),
            ...(updates.tokenLimit !== undefined
              ? { tokenLimit: Math.max(0, updates.tokenLimit) }
              : {}),
            ...(updates.isActive !== undefined ? { isActive: updates.isActive } : {}),
          };
          updated.status = evaluatePoolKeyStatus(updated);
          if (typeof fetch !== 'undefined') {
            fetch('/api/pool', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'update_key_thresholds',
                keyId: updated.id,
                callerUserId: prev.currentUserId,
                callerIsOwner,
                notifyAtPercent: updated.notifyAtPercent,
                emergencyCutoffEnabled: updated.emergencyCutoffEnabled,
                emergencyCutoffPercent: updated.emergencyCutoffPercent,
                isActive: updated.isActive,
              }),
            }).catch(() => {});
          }
          return updated;
        }),
      }));
    },
    [updateFreePoolState],
  );

  const switchUserIdentity = useCallback(
    (
      email: string,
      displayName: string,
      authProviderOrOptions?:
        | 'google'
        | 'local'
        | 'guest'
        | {
            authProvider?: 'google' | 'local' | 'guest';
            verifiedRole?: PoolUserRole;
            firebaseUid?: string;
            emailVerified?: boolean;
            username?: string;
            usernameSet?: boolean;
            status?: 'active' | 'timeout' | 'suspended';
            tokenQuota?: number;
            tokensConsumed?: number;
          },
      verifiedRoleArg?: PoolUserRole,
    ) => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) return;
      const now = Date.now();
      const opts =
        typeof authProviderOrOptions === 'object' && authProviderOrOptions !== null
          ? authProviderOrOptions
          : {};
      const authProvider: 'google' | 'local' | 'guest' =
        typeof authProviderOrOptions === 'string'
          ? authProviderOrOptions
          : opts.authProvider || 'google';
      const emailVerified = Boolean(opts.emailVerified);
      const requestedRole: PoolUserRole | undefined = opts.verifiedRole || verifiedRoleArg;
      const enforcedRole: PoolUserRole = enforceSingleOwnerRole(
        requestedRole,
        cleanEmail,
        emailVerified,
        authProvider,
      );

      updateFreePoolState(prev => {
        const existing = prev.users.find(
          u =>
            (opts.firebaseUid && (u.id === opts.firebaseUid || u.firebaseUid === opts.firebaseUid)) ||
            u.email.toLowerCase() === cleanEmail,
        );

        const incomingValidUsername =
          typeof opts.username === 'string' && validateUsername(opts.username).valid
            ? validateUsername(opts.username).normalized
            : undefined;

        const ownerImpersonationBlocked = requestedRole === 'owner' && enforcedRole !== 'owner';
        const impersonationAlert = ownerImpersonationBlocked
          ? [
              createOwnerSecurityNotification({
                event: 'owner_impersonation_blocked',
                actorLabel: 'System Guard',
                targetUserId: opts.firebaseUid || existing?.id || cleanEmail,
                targetLabel: incomingValidUsername || existing?.username || displayName || NEUTRAL_UNSET_USERNAME,
                targetMaskedEmail: maskEmailAddress(cleanEmail),
                ownerUserId: prev.ownerClaimedByUserId || undefined,
                timestamp: now,
              }),
            ]
          : [];

        if (existing) {
          const nextRole: PoolUserRole = enforceSingleOwnerRole(
            requestedRole || existing.role,
            cleanEmail,
            emailVerified || existing.authProvider === 'google',
            authProvider,
          );
          const resolvedUsernameSet =
            authProvider === 'guest'
              ? true
              : opts.usernameSet !== undefined
                ? Boolean(opts.usernameSet && incomingValidUsername)
                : Boolean(existing.usernameSet && existing.username);
          const resolvedUsername = resolvedUsernameSet
            ? incomingValidUsername || existing.username
            : undefined;
          const resolvedDisplayName =
            authProvider === 'guest'
              ? 'Guest'
              : resolvedUsername ||
                (existing.usernameSet && existing.displayName && !existing.displayName.includes('@')
                  ? existing.displayName
                  : NEUTRAL_UNSET_USERNAME);
          // Migrate id to immutable firebaseUid if previously created locally
          const canonicalId = opts.firebaseUid || existing.id;

          return {
            ...prev,
            currentUserId: canonicalId,
            currentUserEmail: existing.email,
            isAuthenticated: authProvider !== 'guest',
            isAuthenticatedGoogle: authProvider === 'google',
            authProvider,
            ownerClaimedByUserId:
              nextRole === 'owner' ? canonicalId : prev.ownerClaimedByUserId,
            notifications:
              impersonationAlert.length > 0
                ? [...impersonationAlert, ...prev.notifications].slice(0, 30)
                : prev.notifications,
            users: prev.users.map(u =>
              u.id === existing.id
                ? {
                    ...u,
                    id: canonicalId,
                    firebaseUid: opts.firebaseUid || u.firebaseUid,
                    maskedEmail: maskEmailAddress(existing.email),
                    displayName: resolvedDisplayName,
                    username: resolvedUsername,
                    usernameSet: resolvedUsernameSet,
                    role: nextRole,
                    status: opts.status ?? u.status,
                    tokenQuota: opts.tokenQuota ?? u.tokenQuota,
                    tokensConsumed: Math.max(u.tokensConsumed, opts.tokensConsumed ?? 0),
                    authProvider,
                    lastActiveAt: now,
                  }
                : u,
            ),
          };
        }

        const newUserId =
          opts.firebaseUid || 'usr_' + cleanEmail.replace(/[^a-z0-9]/g, '_').slice(0, 16);
        const resolvedUsernameSet =
          authProvider === 'guest'
            ? true
            : Boolean(opts.usernameSet && incomingValidUsername);
        const resolvedUsername = resolvedUsernameSet ? incomingValidUsername : undefined;
        const safeFallbackDisplay =
          authProvider === 'guest'
            ? 'Guest'
            : resolvedUsername ||
              (displayName && !displayName.includes('@') && resolvedUsernameSet
                ? displayName.trim()
                : NEUTRAL_UNSET_USERNAME);

        const newUser = {
          id: newUserId,
          firebaseUid: opts.firebaseUid,
          email: cleanEmail,
          maskedEmail: maskEmailAddress(cleanEmail),
          displayName: safeFallbackDisplay,
          username: resolvedUsername,
          usernameSet: resolvedUsernameSet,
          role: enforcedRole,
          authProvider,
          status: opts.status || ('active' as const),
          timeoutUntil: null,
          tokenQuota: opts.tokenQuota ?? 0,
          tokensConsumed: opts.tokensConsumed ?? 0,
          createdAt: now,
          lastActiveAt: now,
          recentChatExcerpts: [],
        };
        return {
          ...prev,
          currentUserId: newUserId,
          currentUserEmail: cleanEmail,
          isAuthenticated: authProvider !== 'guest',
          isAuthenticatedGoogle: authProvider === 'google',
          authProvider,
          ownerClaimedByUserId:
            enforcedRole === 'owner' ? newUserId : prev.ownerClaimedByUserId,
          notifications:
            impersonationAlert.length > 0
              ? [...impersonationAlert, ...prev.notifications].slice(0, 30)
              : prev.notifications,
          users: [...prev.users, newUser],
        };
      });
    },
    [updateFreePoolState],
  );

  const resetToGuestSession = useCallback(() => {
    const now = Date.now();
    updateFreePoolState(prev => {
      const hasGuest = prev.users.some(u => u.id === GUEST_USER_ID);
      const nextUsers = hasGuest
        ? prev.users.map(u =>
            u.id === GUEST_USER_ID
              ? { ...u, role: 'user' as const, authProvider: 'guest' as const, usernameSet: true, lastActiveAt: now }
              : u,
          )
        : [createGuestUser(now), ...prev.users];
      return {
        ...prev,
        currentUserId: GUEST_USER_ID,
        currentUserEmail: GUEST_USER_EMAIL,
        isAuthenticated: false,
        isAuthenticatedGoogle: false,
        authProvider: 'guest',
        ownerClaimedByUserId: null,
        users: nextUsers,
      };
    });
  }, [updateFreePoolState]);

  const refreshFirestoreUsers = useCallback(async () => {
    const current = freePoolStateRef.current;
    const caller = current.users.find(u => u.id === current.currentUserId);
    if (
      !current.isAuthenticatedGoogle ||
      caller?.role !== 'owner' ||
      !isVerifiedOwnerIdentity(caller.email, true)
    ) {
      return;
    }
    const remoteUsers = await fetchFirestoreUsersForOwner();
    if (remoteUsers.length === 0) return;

    updateFreePoolState(prev => {
      const byId = new Map(prev.users.map(u => [u.id, u]));
      for (const remote of remoteUsers) {
        const local = byId.get(remote.id);
        const isSelfOwner = remote.id === prev.currentUserId;
        const safeRole: PoolUserRole = isSelfOwner
          ? 'owner'
          : remote.role === 'admin'
            ? 'admin'
            : 'user';
        byId.set(remote.id, {
          id: remote.id,
          firebaseUid: remote.id,
          email: local?.email || remote.maskedEmail,
          maskedEmail: remote.maskedEmail,
          displayName: remote.displayName,
          username: remote.username,
          usernameSet: remote.usernameSet,
          authProvider: remote.authProvider,
          role: safeRole,
          status: remote.status,
          timeoutUntil: local?.timeoutUntil ?? null,
          suspendReason: local?.suspendReason,
          tokenQuota: remote.tokenQuota,
          tokensConsumed: Math.max(local?.tokensConsumed ?? 0, remote.tokensConsumed),
          preferredProvider: local?.preferredProvider,
          createdAt: remote.createdAt,
          lastActiveAt: Math.max(local?.lastActiveAt ?? 0, remote.lastActiveAt),
          recentChatExcerpts: local?.recentChatExcerpts || [],
        });
      }
      if (!byId.has(GUEST_USER_ID)) {
        byId.set(GUEST_USER_ID, createGuestUser());
      }
      return {
        ...prev,
        users: Array.from(byId.values()),
      };
    });
  }, [updateFreePoolState]);

  const updateCurrentUsername = useCallback(
    async (
      rawUsername: string,
    ): Promise<{ success: boolean; message: string; username?: string }> => {
      const check = validateUsername(rawUsername);
      if (!check.valid) {
        return { success: false, message: check.error || 'Invalid username.' };
      }

      const current = freePoolStateRef.current;
      const activeUser = current.users.find(u => u.id === current.currentUserId);
      if (!activeUser || activeUser.id === GUEST_USER_ID) {
        return {
          success: false,
          message: 'Sign in with Google to save a persistent username.',
        };
      }

      const targetUid = activeUser.firebaseUid || activeUser.id;
      if (current.isAuthenticatedGoogle) {
        const res = await updateFirestoreUsername(
          targetUid,
          check.normalized,
          activeUser.email,
          true,
        );
        if (!res.success) {
          return {
            success: false,
            message: res.error || 'Could not save username. Please try again.',
          };
        }
      }

      const now = Date.now();
      updateFreePoolState(prev => ({
        ...prev,
        users: prev.users.map(u =>
          u.id === prev.currentUserId
            ? {
                ...u,
                username: check.normalized,
                displayName: check.normalized,
                usernameSet: true,
                lastActiveAt: now,
              }
            : u,
        ),
      }));

      return {
        success: true,
        username: check.normalized,
        message: `Username saved as "${check.normalized}".`,
      };
    },
    [updateFreePoolState],
  );

  // Firebase Google Sign-In Subscription & Startup Connectivity Check
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = subscribeToFirebaseAuth(fbUser => {
      if (fbUser && fbUser.email) {
        const check = detectAuthOrKeyPlaceholder({ email: fbUser.email });
        if (!check.isPlaceholder) {
          const email = fbUser.email;
          const emailVerified = Boolean(fbUser.emailVerified);
          const immediateRole: PoolUserRole = enforceSingleOwnerRole(
            'user',
            email,
            emailVerified,
            'google',
          );
          switchUserIdentity(email, NEUTRAL_UNSET_USERNAME, {
            authProvider: 'google',
            verifiedRole: immediateRole,
            firebaseUid: fbUser.uid,
            emailVerified,
          });
          // Sync authoritative custom username, usernameSet, role, and quotas from Firestore
          void fetchFirestoreUserProfile(fbUser.uid, email, emailVerified).then(profile => {
            if (profile) {
              switchUserIdentity(email, profile.displayName, {
                authProvider: 'google',
                verifiedRole: profile.role,
                firebaseUid: fbUser.uid,
                emailVerified,
                username: profile.username,
                usernameSet: profile.usernameSet,
                status: profile.status,
                tokenQuota: profile.tokenQuota,
                tokensConsumed: profile.tokensConsumed,
              });
            }
            if (immediateRole === 'owner') {
              void refreshFirestoreUsers();
            }
          });
        }
      } else if (fbUser === null && freePoolStateRef.current.isAuthenticatedGoogle) {
        // Ensure signed-out or expired Firebase sessions immediately drop back to Guest
        resetToGuestSession();
      }
    });
    return () => unsub();
  }, [switchUserIdentity, refreshFirestoreUsers, resetToGuestSession]);

  const signInWithRealGoogleFirebase = useCallback(
    async (): Promise<{ success: boolean; message: string }> => {
      try {
        const fbUser = await signInWithFirebaseGooglePopup();
        const emailStr = fbUser.email || '';
        const check = detectAuthOrKeyPlaceholder({ email: emailStr });
        if (check.isPlaceholder) {
          return { success: false, message: check.reasons.join(' ') };
        }
        switchUserIdentity(emailStr, fbUser.displayName, {
          authProvider: 'google',
          verifiedRole: fbUser.role,
          firebaseUid: fbUser.uid,
          emailVerified: fbUser.emailVerified,
          username: fbUser.username,
          usernameSet: fbUser.usernameSet,
        });
        if (fbUser.role === 'owner') {
          void refreshFirestoreUsers();
        }
        return {
          success: true,
          message:
            fbUser.usernameSet && fbUser.username
              ? `Signed in as ${fbUser.username}.`
              : 'Signed in with Google. Choose your username to continue.',
        };
      } catch (err: any) {
        return {
          success: false,
          message: err?.message || 'Google Sign-In could not be completed.',
        };
      }
    },
    [switchUserIdentity, refreshFirestoreUsers],
  );

  const signOutRealGoogleFirebase = useCallback(async () => {
    clearWafClearance();
    await signOutFirebaseUser();
    resetToGuestSession();
  }, [resetToGuestSession]);

  const setUserRole = useCallback(
    (userId: string, role: PoolUserRole) => {
      const current = freePoolStateRef.current;
      const caller = current.users.find(u => u.id === current.currentUserId);
      const target = current.users.find(u => u.id === userId);
      const ownerId =
        current.ownerClaimedByUserId ||
        current.users.find(u => u.role === 'owner')?.id;

      if (
        !target ||
        (role !== 'admin' && role !== 'user') ||
        !canAssignGovernanceRole({
          callerRole: caller?.role,
          callerEmail: caller?.email,
          callerAuthProvider: caller?.authProvider,
          callerUserId: caller?.id,
          targetUserId: target.id,
          targetCurrentRole: target.role,
          nextRole: role,
        })
      ) {
        const alertNotif = createOwnerSecurityNotification({
          event: role === 'owner' ? 'owner_impersonation_blocked' : 'unauthorized_role_attempt',
          actorLabel: caller ? `${getUserDisplayLabel(caller)} [${caller.id}]` : 'Unknown Caller',
          targetUserId: target?.id || userId,
          targetLabel: target ? getUserDisplayLabel(target) : userId,
          targetMaskedEmail: target ? maskEmailAddress(target.email) : undefined,
          ownerUserId: ownerId,
          detail: `Requested role "${role}" was denied by Exclusive Single-Owner Lock.`,
        });
        updateFreePoolState(prev => ({
          ...prev,
          notifications: [alertNotif, ...prev.notifications].slice(0, 30),
        }));
        return;
      }

      const auditNotif = createOwnerSecurityNotification({
        event: role === 'admin' ? 'admin_promoted' : 'admin_demoted',
        actorLabel: caller ? getUserDisplayLabel(caller) : 'Owner',
        targetUserId: target.id,
        targetLabel: getUserDisplayLabel(target),
        targetMaskedEmail: maskEmailAddress(target.email),
        ownerUserId: ownerId || caller?.id,
      });

      updateFreePoolState(prev => ({
        ...prev,
        users: prev.users.map(u => (u.id === userId ? { ...u, role } : u)),
        notifications: [auditNotif, ...prev.notifications].slice(0, 30),
      }));
      void updateFirestoreUserGovernance(target.firebaseUid || target.id, { role });
    },
    [updateFreePoolState],
  );

  const timeoutUser = useCallback((userId: string, minutes: number | null) => {
    const current = freePoolStateRef.current;
    const caller = current.users.find(u => u.id === current.currentUserId);
    const target = current.users.find(u => u.id === userId);
    if (
      !target ||
      !canModerateGovernanceUser({
        callerRole: caller?.role,
        callerUserId: caller?.id,
        targetUserId: target.id,
        targetCurrentRole: target.role,
      })
    ) {
      return;
    }

    const now = Date.now();
    const nextStatus = minutes ? 'timeout' : 'active';
    updateFreePoolState(prev => ({
      ...prev,
      users: prev.users.map(u => {
        if (u.id !== userId) return u;
        return {
          ...u,
          status: nextStatus,
          timeoutUntil: minutes ? now + minutes * 60 * 1000 : null,
        };
      }),
    }));
    void updateFirestoreUserGovernance(target.firebaseUid || target.id, { status: nextStatus });
  }, [updateFreePoolState]);

  const toggleSuspendUser = useCallback((userId: string, reason?: string) => {
    const current = freePoolStateRef.current;
    const caller = current.users.find(u => u.id === current.currentUserId);
    const target = current.users.find(u => u.id === userId);
    if (
      !target ||
      !canModerateGovernanceUser({
        callerRole: caller?.role,
        callerUserId: caller?.id,
        targetUserId: target.id,
        targetCurrentRole: target.role,
      })
    ) {
      return;
    }

    const nextStatus = target.status === 'suspended' ? 'active' : 'suspended';
    updateFreePoolState(prev => ({
      ...prev,
      users: prev.users.map(u => {
        if (u.id !== userId) return u;
        return {
          ...u,
          status: nextStatus,
          suspendReason: nextStatus === 'suspended' ? reason : undefined,
        };
      }),
    }));
    void updateFirestoreUserGovernance(target.firebaseUid || target.id, { status: nextStatus });
  }, [updateFreePoolState]);

  const updateUserTokenQuota = useCallback((userId: string, quota: number) => {
    const current = freePoolStateRef.current;
    const caller = current.users.find(u => u.id === current.currentUserId);
    const target = current.users.find(u => u.id === userId);
    if (!caller || !target) return;
    // Allow Owner to set any quota (including their own), Admins only on regular users
    const isSelfOwnerQuota =
      caller.role === 'owner' &&
      caller.id === target.id &&
      isVerifiedOwnerIdentity(caller.email, true);
    if (
      !isSelfOwnerQuota &&
      !canModerateGovernanceUser({
        callerRole: caller.role,
        callerUserId: caller.id,
        targetUserId: target.id,
        targetCurrentRole: target.role,
      })
    ) {
      return;
    }

    const safeQuota = Math.max(0, Math.min(1_000_000_000, Math.floor(Number(quota) || 0)));
    updateFreePoolState(prev => ({
      ...prev,
      users: prev.users.map(u => (u.id === userId ? { ...u, tokenQuota: safeQuota } : u)),
    }));
    void updateFirestoreUserGovernance(target.firebaseUid || target.id, { tokenQuota: safeQuota });
  }, [updateFreePoolState]);

  const clearPoolNotifications = useCallback(() => {
    updateFreePoolState(prev => ({
      ...prev,
      notifications: [],
    }));
  }, [updateFreePoolState]);

  const recordPoolTokenUsage = useCallback(
    (
      usage: TokenUsageRecord,
      poolKeyId?: string,
      userMessageExcerpt?: string,
      debugMeta?: ChatTurnDebugMeta,
    ) => {
      updateFreePoolState(prev => {
        const now = Date.now();
        const newAlerts = [...prev.notifications];
        let matchedKeyMask: string | undefined;

        const updatedKeys = prev.sharedKeys.map(k => {
          if (k.id !== poolKeyId) {
            return { ...k, status: evaluatePoolKeyStatus(k, now) };
          }
          matchedKeyMask = k.maskedKey;
          const prevStatus = evaluatePoolKeyStatus(k, now);
          const nextUsed = k.tokensUsed + usage.totalTokens;
          const updated: SharedPoolKey = {
            ...k,
            tokensUsed: nextUsed,
            promptTokensUsed: k.promptTokensUsed + usage.promptTokens,
            completionTokensUsed: k.completionTokensUsed + usage.completionTokens,
          };
          const nextStatus = evaluatePoolKeyStatus(updated, now);
          updated.status = nextStatus;

          const notifyPct = updated.notifyAtPercent ?? 40;
          const cutoffPct = updated.emergencyCutoffPercent ?? 50;
          const usagePct =
            updated.tokenLimit > 0 ? Math.round((updated.tokensUsed / updated.tokenLimit) * 100) : 0;

          if (nextStatus === 'emergency_stop') {
            // Pause key in-place without deleting it!
            updated.isActive = false;
            updated.emergencyStopReason = `Emergency Auto-Cutoff triggered at ${usagePct}% (threshold: ${cutoffPct}%).`;
            if (!updated.notifiedEmergencyStop) {
              updated.notifiedEmergencyStop = true;
              newAlerts.unshift({
                id: uniqueId('notif_'),
                level: 'critical',
                title: `Emergency Auto-Cutoff (${cutoffPct}%) — Key Paused`,
                message: `Owner Alert: Shared key ${k.maskedKey} (${k.provider.toUpperCase()}) reached ${usagePct}% (${updated.tokensUsed.toLocaleString()} / ${k.tokenLimit.toLocaleString()} tokens). Automatically paused to prevent over-billing without deleting the key.`,
                timestamp: now,
                read: false,
              });
            }
          } else if (nextStatus === 'warning' && !updated.notifiedThreshold) {
            updated.notifiedThreshold = true;
            newAlerts.unshift({
              id: uniqueId('notif_'),
              level: 'warning',
              title: `Owner Alert: Key Reached ${usagePct}% (Notify Threshold: ${notifyPct}%)`,
              message: `Key ${k.maskedKey} (${k.provider.toUpperCase()}) has consumed ${updated.tokensUsed.toLocaleString()} / ${k.tokenLimit.toLocaleString()} tokens (${usagePct}%).`,
              timestamp: now,
              read: false,
            });
          } else if (prevStatus !== 'exhausted' && nextStatus === 'exhausted') {
            updated.isActive = false;
            newAlerts.unshift({
              id: uniqueId('notif_'),
              level: 'critical',
              title: 'Pool Key 100% Quota Reached — Paused & Auto-Switched (Not Deleted)',
              message: `Key ${k.maskedKey} reached its ${k.tokenLimit.toLocaleString()} token limit. Key is preserved in the pool (paused) and requests rotated to the next available key.`,
              timestamp: now,
              read: false,
            });
          }
          return updated;
        });

        const updatedUsers = prev.users.map(u => {
          if (u.id !== prev.currentUserId) return u;
          const excerpts = userMessageExcerpt
            ? [
                {
                  id: uniqueId('ex_'),
                  text: userMessageExcerpt.slice(0, 200),
                  timestamp: now,
                  tokens: usage.totalTokens,
                  model: debugMeta?.model,
                  provider: debugMeta?.provider,
                },
                ...u.recentChatExcerpts.slice(0, 19),
              ]
            : u.recentChatExcerpts;
          return {
            ...u,
            tokensConsumed: u.tokensConsumed + usage.totalTokens,
            lastActiveAt: now,
            recentChatExcerpts: excerpts,
          };
        });

        const debugEntry: ChatDebugLogEntry = {
          id: uniqueId('dbg_'),
          chatTurnId: debugMeta?.chatTurnId || uniqueId('turn_'),
          userId: prev.currentUserId,
          provider: debugMeta?.provider || (settings.selectedProvider as AIProviderType) || 'rork',
          model: debugMeta?.model || settings.selectedModel || 'default',
          poolKeyId,
          maskedPoolKey: matchedKeyMask,
          maskedKeyUsed: matchedKeyMask,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          isExactFromAPI: Boolean(usage.isExactFromAPI ?? usage.isExactFromProvider),
          isExactFromProvider: Boolean(usage.isExactFromProvider ?? usage.isExactFromAPI),
          latencyMs: debugMeta?.latencyMs ?? 0,
          toolCalls: debugMeta?.toolCalls ?? [],
          usedFallback: Boolean(debugMeta?.usedFallback),
          fallbackProvider: debugMeta?.fallbackProvider,
          timestamp: now,
          promptPreview: (userMessageExcerpt || '').slice(0, 140),
          responsePreview: '',
        };

        const nextLogs = [debugEntry, ...(prev.chatDebugLogs || prev.debugLogs || []).slice(0, 49)];

        return {
          ...prev,
          sharedKeys: updatedKeys,
          users: updatedUsers,
          notifications: newAlerts.slice(0, 30),
          chatDebugLogs: nextLogs,
          debugLogs: nextLogs,
          sessionTokens: {
            prompt: prev.sessionTokens.prompt + usage.promptTokens,
            completion: prev.sessionTokens.completion + usage.completionTokens,
            total: prev.sessionTokens.total + usage.totalTokens,
            savedByCompression:
              prev.sessionTokens.savedByCompression + Math.round(usage.promptTokens * 0.35),
          },
        };
      });
    },
    [updateFreePoolState, settings.selectedProvider, settings.selectedModel],
  );

  const saveSubAgentTemplate = useCallback((template: CustomSubAgentTemplate) => {
    setCustomSubAgents(prev => {
      const exists = prev.some(t => t.id === template.id);
      const updated = exists
        ? prev.map(t => (t.id === template.id ? template : t))
        : [template, ...prev];
      saveCustomSubAgentTemplates(updated).catch(console.log);
      return updated;
    });
  }, []);

  const deleteSubAgentTemplate = useCallback((templateId: string) => {
    setCustomSubAgents(prev => {
      const updated = prev.filter(t => t.id !== templateId);
      saveCustomSubAgentTemplates(updated).catch(console.log);
      return updated;
    });
  }, []);

  const toggleYamlSkill = useCallback((skillId: string, enabled: boolean) => {
    setSkillEnabledOverrides(prev => {
      const updated = { ...prev, [skillId]: enabled };
      saveSkillEnabledOverrides(updated).catch(console.log);
      return updated;
    });
  }, []);

  const updateSkillTriggerConfig = useCallback(
    (skillId: string, config: SkillTriggerOverrideConfig) => {
      setSkillTriggerOverrides(prev => {
        const updated = { ...prev, [skillId]: config };
        saveSkillTriggerOverrides(updated).catch(console.log);
        return updated;
      });
    },
    [],
  );

  const addUploadedSkills = useCallback((entries: UploadedSkillFileEntry[]) => {
    setUploadedSkillFiles(prev => {
      const map = new Map<string, UploadedSkillFileEntry>();
      for (const p of prev) map.set(p.path, p);
      for (const e of entries) map.set(e.path, e);
      const updated = Array.from(map.values());
      saveUploadedSkillFiles(updated).catch(console.log);
      return updated;
    });
  }, []);

  const updateUploadedSkillContent = useCallback((path: string, content: string) => {
    setUploadedSkillFiles(prev => {
      const exists = prev.some(f => f.path === path);
      const updated = exists
        ? prev.map(f => (f.path === path ? { ...f, content, uploadedAt: Date.now() } : f))
        : [{ path, content, uploadedAt: Date.now() }, ...prev];
      saveUploadedSkillFiles(updated).catch(console.log);
      return updated;
    });
  }, []);

  const removeUploadedSkill = useCallback((path: string) => {
    setUploadedSkillFiles(prev => {
      const updated = prev.filter(f => f.path !== path);
      saveUploadedSkillFiles(updated).catch(console.log);
      return updated;
    });
  }, []);

  const updateSettings = useCallback((partial: Partial<AppSettings>) => {
    setSettings(prev => {
      const updated = syncLearningSettings(prev, partial);
      setMemoSystemEnabled(true);
      AsyncStorage.setItem('ide_settings', JSON.stringify(updated)).catch(e =>
        console.log('[App] Error saving settings:', e),
      );
      return updated;
    });
  }, []);

  const triggerSponsorInteraction = useCallback(() => {
    if (settings.hideSponsor) return;
    sponsorInteractionCountRef.current += 1;
    if (sponsorInteractionCountRef.current % 3 === 0) {
      setShowSponsorModal(true);
    }
  }, [settings.hideSponsor]);

  const closeSponsorModal = useCallback(() => {
    setShowSponsorModal(false);
  }, []);

  const addTodo = useCallback((text: string) => {
    const item: TodoItem = { id: uniqueId('td_'), text, completed: false, createdAt: Date.now() };
    setTodos(prev => {
      const updated = [...prev, item];
      AsyncStorage.setItem('ide_todos', JSON.stringify(updated)).catch(console.log);
      return updated;
    });
    return item.id;
  }, []);

  const updateTodoItem = useCallback((id: string, completed?: boolean, text?: string) => {
    setTodos(prev => {
      const updated = prev.map(t => {
        if (t.id !== id) return t;
        return {
          ...t,
          ...(completed !== undefined ? { completed } : {}),
          ...(text !== undefined ? { text } : {}),
        };
      });
      AsyncStorage.setItem('ide_todos', JSON.stringify(updated)).catch(console.log);
      return updated;
    });
  }, []);

  const deleteTodo = useCallback((id: string) => {
    setTodos(prev => {
      const updated = prev.filter(t => t.id !== id);
      AsyncStorage.setItem('ide_todos', JSON.stringify(updated)).catch(console.log);
      return updated;
    });
  }, []);

  const addMemo = useCallback((content: string) => {
    const item: MemoEntry = { id: uniqueId('mm_'), content, createdAt: Date.now() };
    setMemos(prev => {
      const updated = [...prev, item];
      AsyncStorage.setItem('ide_memos', JSON.stringify(updated)).catch(console.log);
      return updated;
    });
    return item.id;
  }, []);

  const updateMemo = useCallback((id: string, content: string) => {
    setMemos(prev => {
      const updated = prev.map(m => (m.id === id ? { ...m, content } : m));
      AsyncStorage.setItem('ide_memos', JSON.stringify(updated)).catch(console.log);
      return updated;
    });
    return true;
  }, []);

  const deleteMemo = useCallback((id: string) => {
    setMemos(prev => {
      const updated = prev.filter(m => m.id !== id);
      AsyncStorage.setItem('ide_memos', JSON.stringify(updated)).catch(console.log);
      return updated;
    });
  }, []);

  /**
   * Resolves the active API key and provider/model, seamlessly rotating through the
   * "AI for Free" Shared Pool when the user has no personal key or when Pool Mode is enabled!
   */
  const resolveEffectiveProviderAndKey = useCallback((): {
    provider: AIProviderType;
    apiKey: string;
    model: string;
    poolKeyId?: string;
    maskedPoolKey?: string;
  } => {
    const prov = settings.selectedProvider as AIProviderType;
    const directKey = getProviderApiKey(settings, prov);

    const pool = freePoolStateRef.current;
    // Check if user has a dedicated or shared Free Pool key available
    if (
      pool.poolEnabled &&
      (!directKey || prov === 'rork') &&
      prov !== 'ollama' &&
      prov !== 'lmstudio'
    ) {
      const match = selectActivePoolKeyForUser(pool.sharedKeys, pool.currentUserId, prov);
      if (match) {
        return {
          provider: match.selectedKey.provider,
          apiKey: match.decodedSecret,
          model: match.selectedKey.model || settings.selectedModel,
          poolKeyId: match.selectedKey.id,
          maskedPoolKey: match.selectedKey.maskedKey,
        };
      }
    }

    const activeProfile = resolveProviderProfile(settings, prov);
    const isKeylessDynamic = Boolean(
      activeProfile &&
        (activeProfile.authType === 'none' ||
          (activeProfile.baseUrl && isLocalEndpointUrl(activeProfile.baseUrl))),
    );

    if (directKey || prov === 'ollama' || prov === 'lmstudio' || isKeylessDynamic) {
      return { provider: prov, apiKey: directKey, model: settings.selectedModel };
    }

    // Fallback to any active pool key if direct key is missing
    const anyPoolMatch = selectActivePoolKeyForUser(pool.sharedKeys, pool.currentUserId);
    if (anyPoolMatch) {
      return {
        provider: anyPoolMatch.selectedKey.provider,
        apiKey: anyPoolMatch.decodedSecret,
        model: anyPoolMatch.selectedKey.model,
        poolKeyId: anyPoolMatch.selectedKey.id,
        maskedPoolKey: anyPoolMatch.selectedKey.maskedKey,
      };
    }

    return { provider: prov, apiKey: '', model: settings.selectedModel };
  }, [settings]);

  const getApiKey = useCallback((): string => {
    return resolveEffectiveProviderAndKey().apiKey;
  }, [resolveEffectiveProviderAndKey]);

  const getFallbackSettings = useCallback((): Record<string, string> => {
    const dynamicKeys: Record<string, string> = {};
    if (settings.providerKeys) {
      for (const [k, v] of Object.entries(settings.providerKeys)) {
        if (typeof v === 'string' && v.trim()) {
          dynamicKeys[k] = v.trim();
          dynamicKeys[`${k}Key`] = v.trim();
        }
      }
    }
    const activeDynamicProfile = (settings.customProviders || []).find(
      p => p.id === settings.selectedProvider,
    );
    const hasLocalUrlOverride = Boolean(
      settings.localProviderUrls?.[settings.selectedProvider]?.trim(),
    );
    const effectiveProfileForRuntime =
      activeDynamicProfile ||
      (hasLocalUrlOverride ? resolveProviderProfile(settings, settings.selectedProvider) : undefined);
    return {
      ...dynamicKeys,
      openaiKey: settings.openaiKey || dynamicKeys.openai || '',
      anthropicKey: settings.anthropicKey || dynamicKeys.anthropic || '',
      geminiKey: settings.geminiKey || dynamicKeys.gemini || '',
      groqKey: settings.groqKey || dynamicKeys.groq || '',
      openrouterKey: settings.openrouterKey || dynamicKeys.openrouter || '',
      nvidiaKey: settings.nvidiaKey || dynamicKeys.nvidia || '',
      customKey: settings.customKey || dynamicKeys.custom || '',
      autoFallback: settings.autoFallback ? 'true' : 'false',
      reasoningMode: settings.reasoningMode || 'auto',
      reasoningEffort: settings.reasoningEffort || 'auto',
      customProtocol: settings.customProtocol || 'auto',
      customFormatJson:
        settings.selectedProvider === 'custom' &&
        settings.customFormat &&
        settings.customFormat.enabled
          ? JSON.stringify(settings.customFormat)
          : '',
      dynamicProviderJson: effectiveProfileForRuntime
        ? JSON.stringify(effectiveProfileForRuntime)
        : '',
    };
  }, [settings]);

  const persistProviderProtocolSwitch = useCallback(
    (providerId: string, nextProtocol: AIProtocolType) => {
      if (!providerId || !nextProtocol) return;
      setSettings(prev => {
        if (providerId === 'custom') {
          if (prev.customProtocol === nextProtocol) return prev;
          const updated = { ...prev, customProtocol: nextProtocol };
          AsyncStorage.setItem('ide_settings', JSON.stringify(updated)).catch(console.log);
          return updated;
        }
        const profiles = prev.customProviders || [];
        const matchIdx = profiles.findIndex(p => p.id === providerId);
        if (matchIdx === -1) return prev;
        const current = profiles[matchIdx];
        if (current.protocol === nextProtocol) return prev;
        const updatedProfiles = profiles.map((p, idx) =>
          idx === matchIdx
            ? {
                ...p,
                protocol: nextProtocol,
                ...(nextProtocol === 'openai-responses' ? { storeResponses: false } : {}),
              }
            : p,
        );
        const updated = { ...prev, customProviders: updatedProfiles };
        AsyncStorage.setItem('ide_settings', JSON.stringify(updated)).catch(console.log);
        return updated;
      });
    },
    [],
  );

  const clearAllTodos = useCallback(() => {
    setTodos([]);
    AsyncStorage.removeItem('ide_todos').catch(console.log);
  }, []);

  const clearAllMemos = useCallback(() => {
    setMemos([]);
    AsyncStorage.removeItem('ide_memos').catch(console.log);
  }, []);

  const getToolPermission = useCallback((toolName: string): ToolPermission => {
    if (isLearningTool(toolName) && !isLearningEnabled(settings)) {
      return 'removed';
    }
    const reg = TOOL_REGISTRY.find(t => t.name === toolName);
    if (reg?.isBeta) {
      if (toolName === 'web_search' && !settings.betaWebSearch) return 'removed';
      if (toolName === 'web_fetch' && !settings.betaWebFetch) return 'removed';
    }
    const custom = settings.toolPermissions?.[toolName];
    if (custom === 'removed' || custom === 'blocked') return custom;
    if (settings.yoloMode) return 'always';
    if (custom) return custom;
    return reg?.defaultPermission ?? 'ask';
  }, [settings]);

  const setToolPermission = useCallback((toolName: string, permission: ToolPermission) => {
    setSettings(prev => {
      const updated = {
        ...prev,
        toolPermissions: { ...prev.toolPermissions, [toolName]: permission },
      };
      AsyncStorage.setItem('ide_settings', JSON.stringify(updated)).catch(console.log);
      return updated;
    });
  }, []);

  const [agentMd, setAgentMdState] = useState<string>('');
  const [soulMd, setSoulMdState] = useState<string>('');
  const [identityMd, setIdentityMdState] = useState<string>('');
  const [userMd, setUserMdState] = useState<string>('');
  const [memoryMd, setMemoryMdState] = useState<string>('');

  useEffect(() => {
    AsyncStorage.getItem('ide_agent_md').then(v => { if (v) setAgentMdState(v); }).catch(console.log);
    AsyncStorage.getItem('ide_soul_md').then(v => { if (v) setSoulMdState(v); }).catch(console.log);
    AsyncStorage.getItem('ide_identity_md').then(v => { if (v) setIdentityMdState(v); }).catch(console.log);
    AsyncStorage.getItem('ide_user_md').then(v => { if (v) setUserMdState(v); }).catch(console.log);
    AsyncStorage.getItem('ide_memory_md').then(v => { if (v) setMemoryMdState(v); }).catch(console.log);
  }, []);

  const setAgentMd = useCallback((content: string) => {
    setAgentMdState(content);
    AsyncStorage.setItem('ide_agent_md', content).catch(console.log);
  }, []);

  const setSoulMd = useCallback((content: string) => {
    setSoulMdState(content);
    AsyncStorage.setItem('ide_soul_md', content).catch(console.log);
  }, []);

  const setIdentityMd = useCallback((content: string) => {
    setIdentityMdState(content);
    AsyncStorage.setItem('ide_identity_md', content).catch(console.log);
  }, []);

  const setUserMd = useCallback((content: string) => {
    setUserMdState(content);
    AsyncStorage.setItem('ide_user_md', content).catch(console.log);
  }, []);

  const setMemoryMd = useCallback((content: string) => {
    setMemoryMdState(content);
    AsyncStorage.setItem('ide_memory_md', content).catch(console.log);
  }, []);

  const activePoolUser =
    freePoolState.users.find(u => u.id === freePoolState.currentUserId) || null;
  const needsUsernameSetup = Boolean(
    freePoolState.isAuthenticatedGoogle && activePoolUser && !activePoolUser.usernameSet,
  );

  return {
    settings, updateSettings, isLoaded, learningEnabled: learningActive,
    todos, addTodo, updateTodoItem, deleteTodo, clearAllTodos,
    memos, addMemo, updateMemo, deleteMemo, clearAllMemos,
    getApiKey, getFallbackSettings, resolveEffectiveProviderAndKey, persistProviderProtocolSwitch,
    getToolPermission, setToolPermission,
    agentMd, setAgentMd, soulMd, setSoulMd,
    identityMd, setIdentityMd, userMd, setUserMd, memoryMd, setMemoryMd,
    showSponsorModal, triggerSponsorInteraction, closeSponsorModal,
    // "AI for Free" Pool & Governance
    freePoolState,
    activePoolUser,
    needsUsernameSetup,
    togglePoolEnabled,
    shareKeyToPool,
    removePoolKey,
    togglePoolKeyActive,
    updatePoolKeyThresholds,
    switchUserIdentity,
    signInWithRealGoogleFirebase,
    signOutRealGoogleFirebase,
    updateCurrentUsername,
    refreshFirestoreUsers,
    setUserRole,
    timeoutUser,
    toggleSuspendUser,
    updateUserTokenQuota,
    clearPoolNotifications,
    recordPoolTokenUsage,
    showFreePoolModal,
    setShowFreePoolModal,
    // Custom Sub-Agents, YAML Skills & Dev0 Sub-Agent Workflow
    customSubAgents,
    saveSubAgentTemplate,
    deleteSubAgentTemplate,
    skillEnabledOverrides,
    toggleYamlSkill,
    skillTriggerOverrides,
    updateSkillTriggerConfig,
    uploadedSkillFiles,
    addUploadedSkills,
    updateUploadedSkillContent,
    removeUploadedSkill,
    showSubAgentStudioModal,
    setShowSubAgentStudioModal,
    showTutorialModal,
    setShowTutorialModal,
    showMasterConceptModal,
    setShowMasterConceptModal,
    subAgentWorkflow,
    updateSubAgentWorkflow,
    togglePauseSubAgent,
    addSubAgentCronJob,
    toggleSubAgentCronJob,
    deleteSubAgentCronJob,
  };
});

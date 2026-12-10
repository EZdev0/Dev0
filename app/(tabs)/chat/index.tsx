import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, ActivityIndicator, Modal, ScrollView,
  Keyboard, Animated,
} from 'react-native';
import {
  Send, Square, Paperclip, X, FileText, Sparkles, Brain, MessageSquare,
  Zap, Info, Trash2, ChevronRight, ShieldAlert, Check, Ban,
  FolderOpen, Code, Search, Lightbulb, PenTool, LayoutDashboard
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { IDE } from '@/constants/colors';
import { PRODUCT_NAME, AGENT_NAME, FREE_PROVIDER_LABEL } from '@/constants/branding';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useChat } from '@/providers/ChatProvider';
import { useAgent } from '@/providers/AgentProvider';
import { useProject } from '@/providers/ProjectProvider';
import { useApp } from '@/providers/AppProvider';
import { ChatMessage, getProviderApiKey } from '@/types';
import SponsorBanner from '@/components/SponsorBanner';
import ChatBubble from '@/components/ChatBubble';
import AgentPlanView from '@/components/AgentPlanView';
import ThinkingBlock from '@/components/ThinkingBlock';
import SubAgentFloatingQuestionModal from '@/components/SubAgentFloatingQuestionModal';
import WafChallengeModal from '@/components/WafChallengeModal';

export default function ChatScreen() {
  const router = useRouter();
  const { contentMaxWidth, isCompactLandscape, isTwoColumnLayout, pagePadding } = useBreakpoint();
  const {
    messages, isLoading, isThinking, thinkingPhase,
    sendMessage, updateDraftPlanOnMessage, proceedWithDraftPlan,
    stopGeneration, lastFallbackInfo,
    setIsChatAgentMode,
    pendingApproval, approvePendingTool,
    hasPendingChatQuestions, skipClarificationQuestions: skipChatClarification,
    pendingSubAgentQuestion,
    openSubAgentFloatingLauncher,
    submitSubAgentQuestionResponse,
    closeSubAgentQuestionModal,
    subAgentTranscripts,
    viewingSubAgentSlug,
    setViewingSubAgentSlug,
    deleteSubAgentTemplate,
    pendingWafChallenge,
    dismissWafChallenge,
    retryPendingWafChallenge,
  } = useChat();
  const {
    activePlan, isPlanning, isExecuting,
    createPlan, executePlan, stopExecution, dismissPlan,
    updateTaskDetails, addTaskToPlan, removeTaskFromPlan, reorderTasksInPlan, retryTask,
    plans, pendingToolApproval, approveAgentTool,
    clarificationQuestions,
    skipClarificationQuestions, submitClarificationAnswers,
  } = useAgent();
  const { allFilePaths, currentProject, getFileContent } = useProject();
  const {
    settings,
    updateSettings,
    customSubAgents,
    setShowSubAgentStudioModal,
    freePoolState,
    setShowFreePoolModal,
    subAgentWorkflow,
    togglePauseSubAgent,
    addSubAgentCronJob,
    toggleSubAgentCronJob,
  } = useApp();

  const [input, setInput] = useState<string>('');
  const [attachedFiles, setAttachedFiles] = useState<string[]>([]);
  const [showFilePicker, setShowFilePicker] = useState<boolean>(false);
  const [fileSearch, setFileSearch] = useState<string>('');
  const [showAtSuggestions, setShowAtSuggestions] = useState<boolean>(false);
  const [atQuery, setAtQuery] = useState<string>('');
  const [agentMode, setAgentModeState] = useState<boolean>(Boolean(settings?.agentMode));
  const [guestBannerDismissed, setGuestBannerDismissed] = useState<boolean>(false);
  const [showWorkflowGraphCard, setShowWorkflowGraphCard] = useState<boolean>(false);
  const [workflowChangeRequest, setWorkflowChangeRequest] = useState<string>('');
  const [cronNameInput, setCronNameInput] = useState<string>('');
  const [cronTargetSlug] = useState<string>('auditor');
  const [cronScheduleInput, setCronScheduleInput] = useState<string>('on_finish:developer');
  const [cronTaskInput] = useState<string>('Audit modified files and verify rules in .agents/auditor/STATUS.md');

  const setAgentMode = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    setAgentModeState(prev => {
      const next = typeof val === 'function' ? val(prev) : val;
      updateSettings({ agentMode: next });
      setIsChatAgentMode(next);
      return next;
    });
  }, [updateSettings, setIsChatAgentMode]);

  useEffect(() => {
    const next = Boolean(settings?.agentMode);
    setAgentModeState(next);
    setIsChatAgentMode(next);
  }, [settings?.agentMode, setIsChatAgentMode]);

  const [showAttachMenu, setShowAttachMenu] = useState<boolean>(false);
  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const breatheAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;
  const agentBadgeAnim = useRef(new Animated.Value(1)).current;
  const breatheAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const glowAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState<boolean>(false);

  const visibleMessages = useMemo(
    () => (messages ?? []).filter(m => m && m.role !== 'tool'),
    [messages]
  );

  const completedPlans = useMemo(
    () => (plans ?? []).filter(p => (p.status === 'completed' || p.status === 'error') && p.id !== activePlan?.id),
    [plans, activePlan]
  );

  const filteredPaths = useMemo(() => {
    const paths = allFilePaths ?? [];
    if (!fileSearch.trim()) return paths.slice(0, 50);
    const q = fileSearch.toLowerCase();
    return paths.filter(p => p?.toLowerCase()?.includes(q)).slice(0, 50);
  }, [allFilePaths, fileSearch]);

  const atFilteredPaths = useMemo(() => {
    const paths = allFilePaths ?? [];
    if (!atQuery) return paths.slice(0, 8);
    const q = atQuery.toLowerCase();
    return paths.filter(p => p?.toLowerCase()?.includes(q)).slice(0, 8);
  }, [allFilePaths, atQuery]);

  const handleInputChange = useCallback((text: string) => {
    setInput(text);
    const atMatch = text.match(/@(\S*)$/);
    if (atMatch) {
      setShowAtSuggestions(true);
      setAtQuery(atMatch[1]);
    } else {
      setShowAtSuggestions(false);
      setAtQuery('');
    }
  }, []);

  const handleAtSelect = useCallback((path: string) => {
    setInput(prev => prev.replace(/@\S*$/, ''));
    setAttachedFiles(prev => {
      if (prev.includes(path)) return prev;
      return [...prev, path];
    });
    setShowAtSuggestions(false);
    setAtQuery('');
  }, []);

  const handleSend = useCallback(async () => {
    if (!input.trim() && attachedFiles.length === 0) return;
    const textToSend = input.trim();
    const filesToSend = [...attachedFiles];
    setInput('');
    setAttachedFiles([]);
    setShowAtSuggestions(false);
    setShowAttachMenu(false);
    Keyboard.dismiss();

    if (agentMode && currentProject) {
      await createPlan(textToSend);
    } else {
      sendMessage(textToSend, filesToSend, agentMode && Boolean(currentProject));
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 300);
    }
  }, [input, attachedFiles, sendMessage, agentMode, currentProject, createPlan]);

  const handleAttachFile = useCallback((path: string) => {
    setAttachedFiles(prev => {
      if (prev.includes(path)) return prev;
      return [...prev, path];
    });
    setShowFilePicker(false);
    setFileSearch('');
  }, []);

  const removeAttachment = useCallback((path: string) => {
    setAttachedFiles(prev => prev.filter(p => p !== path));
  }, []);

  const handleExecutePlan = useCallback(() => {
    if (activePlan) executePlan(activePlan.id);
  }, [activePlan, executePlan]);

  const handleDismissPlan = useCallback(() => {
    if (activePlan) dismissPlan(activePlan.id);
  }, [activePlan, dismissPlan]);

  const handleUpdateTask = useCallback((taskId: string, title: string, desc: string) => {
    if (activePlan) updateTaskDetails(activePlan.id, taskId, title, desc);
  }, [activePlan, updateTaskDetails]);

  const handleRemoveTask = useCallback((taskId: string) => {
    if (activePlan) removeTaskFromPlan(activePlan.id, taskId);
  }, [activePlan, removeTaskFromPlan]);

  const handleAddTask = useCallback((title: string, desc: string, taskType?: any) => {
    if (activePlan) addTaskToPlan(activePlan.id, title, desc, taskType);
  }, [activePlan, addTaskToPlan]);

  const handleRetryTask = useCallback((taskId: string) => {
    if (activePlan) retryTask(activePlan.id, taskId);
  }, [activePlan, retryTask]);

  const handleReorderTasks = useCallback((fromIndex: number, toIndex: number) => {
    if (activePlan) reorderTasksInPlan(activePlan.id, fromIndex, toIndex);
  }, [activePlan, reorderTasksInPlan]);

  const handleSkipQuestions = useCallback(async () => {
    console.log('[Chat] Skipping clarification questions -> executing directly with best-practice assumptions');
    if ((clarificationQuestions && clarificationQuestions.length > 0) || activePlan?.status === 'clarifying') {
      await skipClarificationQuestions(activePlan?.id, true);
    } else if (hasPendingChatQuestions) {
      skipChatClarification();
    } else {
      await skipClarificationQuestions(activePlan?.id, true);
    }
  }, [activePlan?.id, activePlan?.status, clarificationQuestions, hasPendingChatQuestions, skipChatClarification, skipClarificationQuestions]);

  const handleAnswerQuestions = useCallback(async (answers: {question: string; answer: string}[]) => {
    console.log('[Chat] Questions answered:', answers);
    if (!answers || answers.length === 0 || answers.every(a => !a.answer || !a.answer.trim())) {
      await skipClarificationQuestions(activePlan?.id, true);
      return;
    }
    const formattedAnswers = answers
      .map((qa, i) => `${i + 1}. ${qa.question}\n   Answer: ${qa.answer?.trim() || 'Skipped — please make the most sensible best-practice assumption.'}`)
      .join('\n');
    await submitClarificationAnswers(formattedAnswers, activePlan?.id, false);
  }, [activePlan?.id, skipClarificationQuestions, submitClarificationAnswers]);

  const handleOpenFilePicker = useCallback(() => {
    setShowAttachMenu(false);
    setShowFilePicker(true);
  }, []);

  const handleToggleAgentMode = useCallback(() => {
    setAgentMode(p => !p);
    setShowAttachMenu(false);
  }, [setAgentMode]);

  const handleProceedWithDraftPlan = useCallback(
    async (plan: any) => {
      setAgentMode(true);
      await proceedWithDraftPlan(plan);
    },
    [setAgentMode, proceedWithDraftPlan],
  );

  const renderMessage = useCallback(({ item, index }: { item: ChatMessage, index: number }) => {
    if (!item) return null;
    return (
      <View>
        {index > 0 && index % 5 === 0 && <SponsorBanner />}
        <ChatBubble
          message={item}
          onProceedDraftPlan={handleProceedWithDraftPlan}
          onUpdateDraftPlan={(msgId, updated, aiInstruction) =>
            updateDraftPlanOnMessage(msgId, updated, aiInstruction)
          }
        />
      </View>
    );
  }, [handleProceedWithDraftPlan, updateDraftPlanOnMessage]);


  const hasApiKey = useMemo(() => {
    const prov = settings?.selectedProvider;
    if (!prov) return false;
    if (prov === 'rork' || prov === 'ollama' || prov === 'lmstudio') return true;
    if (prov === 'custom') return Boolean(settings?.customEndpoint?.trim());
    return Boolean(getProviderApiKey(settings, prov));
  }, [settings]);

  useEffect(() => {
    if (visibleMessages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 150);
    }
  }, [visibleMessages.length]);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardVisible(false)
    );
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  const isBusy = isLoading || isPlanning || isExecuting;
  const hasAttachments = attachedFiles.length > 0;

  useEffect(() => {
    const shouldHide = isBusy || hasAttachments || keyboardVisible;
    Animated.timing(agentBadgeAnim, {
      toValue: shouldHide ? 0 : 1,
      duration: 200,
      useNativeDriver: false,
    }).start();
  }, [isBusy, hasAttachments, keyboardVisible, agentBadgeAnim]);

  const handlePaperclipPressFixed = useCallback(() => {
    if (keyboardVisible) {
      Keyboard.dismiss();
      setTimeout(() => setShowAttachMenu(p => !p), 150);
    } else {
      setShowAttachMenu(p => !p);
    }
  }, [keyboardVisible]);

  useEffect(() => {
    if (isBusy) {
      breatheAnimRef.current = Animated.loop(
        Animated.sequence([
          Animated.timing(breatheAnim, { toValue: 1, duration: 1500, useNativeDriver: false }),
          Animated.timing(breatheAnim, { toValue: 0, duration: 1500, useNativeDriver: false }),
        ])
      );
      breatheAnimRef.current.start();
    } else {
      breatheAnimRef.current?.stop();
      Animated.timing(breatheAnim, { toValue: 0, duration: 300, useNativeDriver: false }).start();
    }
    return () => { breatheAnimRef.current?.stop(); };
  }, [isBusy, breatheAnim]);

  useEffect(() => {
    if (hasAttachments && !isBusy) {
      glowAnimRef.current = Animated.sequence([
        Animated.timing(glowAnim, { toValue: 1, duration: 600, useNativeDriver: false }),
        Animated.timing(glowAnim, { toValue: 0.4, duration: 400, useNativeDriver: false }),
      ]);
      glowAnimRef.current.start();
    } else if (!hasAttachments) {
      glowAnimRef.current?.stop();
      Animated.timing(glowAnim, { toValue: 0, duration: 200, useNativeDriver: false }).start();
    }
    return () => { glowAnimRef.current?.stop(); };
  }, [hasAttachments, isBusy, glowAnim]);

  const borderColor = breatheAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [IDE.border, isPlanning ? IDE.accent : IDE.primary],
  });

  const glowBorderColor = glowAnim.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [IDE.border, IDE.primary + '60', IDE.primary],
  });

  const activeBorderColor = isBusy ? borderColor : (hasAttachments ? glowBorderColor : IDE.border);
  const showAgentBadge = agentMode;

  const showEmptyState = visibleMessages.length === 0 && !activePlan && completedPlans.length === 0;
  const showPlanOnly = activePlan && visibleMessages.length === 0 && completedPlans.length === 0;

  const contextSuggestions = useMemo(() => {
    if (!currentProject) {
      return [
        { text: 'Start a React project with a login screen', icon: <FolderOpen size={14} color={IDE.primary} />, agent: false },
        { text: 'Explain this codebase with Synapse Graph', icon: <Search size={14} color={IDE.accent} />, agent: false },
        { text: 'Audit my uploaded ZIP for bugs', icon: <Code size={14} color={IDE.warning} />, agent: false },
        { text: 'Create an execution plan before editing files', icon: <Sparkles size={14} color={IDE.keyword} />, agent: false },
      ];
    }
    const paths = allFilePaths ?? [];
    if (paths.length === 0) {
      return [
        { text: 'Start a React project with a login screen', icon: <FolderOpen size={14} color={IDE.accent} />, agent: true },
        { text: 'Create an execution plan before editing files', icon: <Lightbulb size={14} color={IDE.warning} />, agent: false },
        { text: 'Create a README.md with setup instructions', icon: <FileText size={14} color={IDE.primary} />, agent: false },
      ];
    }
    return [
      { text: 'Explain this codebase with Synapse Graph', icon: <Search size={14} color={IDE.accent} />, agent: false },
      { text: 'Audit my uploaded ZIP for bugs', icon: <PenTool size={14} color={IDE.primary} />, agent: true },
      { text: 'Find all TODO comments and missing error handling', icon: <Search size={14} color={IDE.warning} />, agent: false },
      { text: 'Create an execution plan before editing files', icon: <Code size={14} color={IDE.keyword} />, agent: false },
    ];
  }, [currentProject, allFilePaths]);

  const planComponent = activePlan ? (
    <AgentPlanView
      plan={activePlan}
      isExecuting={isExecuting}
      onExecute={handleExecutePlan}
      onStop={stopExecution}
      onDismiss={handleDismissPlan}
      onUpdateTask={handleUpdateTask}
      onRemoveTask={handleRemoveTask}
      onAddTask={handleAddTask}
      onRetryTask={handleRetryTask}
      onReorderTasks={handleReorderTasks}
      clarificationQuestions={clarificationQuestions || []}
      onAnswerQuestions={handleAnswerQuestions}
      onSkipQuestions={handleSkipQuestions}
    />
  ) : null;

  const completedPlanComponents = completedPlans.map(p => (
    <AgentPlanView
      key={p.id}
      plan={p}
      isExecuting={false}
      onExecute={() => {}}
      onStop={() => {}}
      onDismiss={() => dismissPlan(p.id)}
      onUpdateTask={() => {}}
      onRemoveTask={() => {}}
      onAddTask={() => {}}
      onRetryTask={() => {}}
    />
  ));

  const workflowGraphBanner = showWorkflowGraphCard ? (
    <View
      style={{
        marginHorizontal: 12,
        marginTop: 10,
        marginBottom: 8,
        padding: 12,
        borderRadius: 12,
        backgroundColor: IDE.surface,
        borderWidth: 1,
        borderColor: IDE.primary + '55',
        gap: 10,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Brain size={15} color={IDE.accent} />
          <Text style={{ fontSize: 13, fontWeight: '800', color: IDE.text }}>
            Dev0 Sub-Agent Workflow & Cron Graph (.agents/)
          </Text>
        </View>
        <TouchableOpacity onPress={() => setShowWorkflowGraphCard(false)}>
          <X size={15} color={IDE.muted} />
        </TouchableOpacity>
      </View>

      <Text style={{ fontSize: 11, color: IDE.textSecondary }}>
        Dev0 orchestrates isolated Sub-Agents with hidden English docs (.agents/&lt;slug&gt;/README.md, RULES.md, STATUS.md, LOG.md), finish_task triggers, and Cron schedules.
      </Text>

      {/* Visual Dev0 -> Sub-Agent Nodes */}
      {subAgentWorkflow.nodes.length === 0 ? (
        <Text style={{ fontSize: 11, color: IDE.muted }}>
          No active Sub-Agent nodes running yet. Launch a Sub-Agent below or let Dev0 delegate tasks in Agent Mode.
        </Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={Platform.OS === 'web'} contentContainerStyle={{ gap: 8 }}>
          {subAgentWorkflow.nodes.map((node) => {
            const isRunning = node.status === 'running';
            const isSleeping = node.status === 'sleeping';
            const isCompleted = node.status === 'completed';
            const statusColor = isRunning
              ? IDE.accent
              : isSleeping
                ? IDE.warning
                : isCompleted
                  ? IDE.primary
                  : IDE.muted;
            return (
              <View
                key={node.id}
                style={{
                  width: 210,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: IDE.bg,
                  borderWidth: 1,
                  borderColor: statusColor + '65',
                  gap: 5,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: IDE.text }} numberOfLines={1}>
                    {node.name}
                  </Text>
                  <View
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 2,
                      borderRadius: 5,
                      backgroundColor: statusColor + '22',
                    }}
                  >
                    <Text style={{ fontSize: 9, fontWeight: '800', color: statusColor }}>
                      {node.status.toUpperCase()}
                    </Text>
                  </View>
                </View>
                <Text style={{ fontSize: 10, color: IDE.primary, fontFamily: 'monospace' }}>
                  {node.workspaceDir}/STATUS.md
                </Text>
                <Text style={{ fontSize: 10, color: IDE.textSecondary }} numberOfLines={2}>
                  {node.lastSummary || node.currentTask || `Role: ${node.role}`}
                </Text>
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                  <TouchableOpacity
                    onPress={() => togglePauseSubAgent(node.slug, 'Toggled from Dev0 Workflow Card')}
                    style={{
                      flex: 1,
                      paddingVertical: 5,
                      borderRadius: 6,
                      backgroundColor: isSleeping ? IDE.accent + '22' : IDE.warning + '22',
                      alignItems: 'center',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: '700',
                        color: isSleeping ? IDE.accent : IDE.warning,
                      }}
                    >
                      {isSleeping ? 'Wake Up' : 'Sleep'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setViewingSubAgentSlug(node.slug)}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 5,
                      borderRadius: 6,
                      backgroundColor: IDE.primary + '22',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '700', color: IDE.primary }}>
                      Live Stream
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      {/* Active Cron Jobs */}
      <View
        style={{
          padding: 9,
          borderRadius: 8,
          backgroundColor: IDE.bg,
          borderWidth: 1,
          borderColor: IDE.border,
          gap: 6,
        }}
      >
        <Text style={{ fontSize: 11, fontWeight: '800', color: IDE.text }}>
          Sub-Agent Cron Jobs & Event Triggers ({subAgentWorkflow.cronJobs.length})
        </Text>
        {subAgentWorkflow.cronJobs.map((cj) => (
          <View
            key={cj.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingVertical: 4,
              borderBottomWidth: 1,
              borderBottomColor: IDE.border,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: IDE.text }}>
                {cj.name} → <Text style={{ color: IDE.accent }}>.agents/{cj.targetSubAgentSlug}/</Text>
              </Text>
              <Text style={{ fontSize: 10, color: IDE.muted }}>
                Schedule: {cj.scheduleExpression} • Runs: {cj.runCount}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => toggleSubAgentCronJob(cj.id)}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 6,
                backgroundColor: cj.enabled ? IDE.accent + '22' : IDE.surface,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '800', color: cj.enabled ? IDE.accent : IDE.muted }}>
                {cj.enabled ? 'ACTIVE' : 'PAUSED'}
              </Text>
            </TouchableOpacity>
          </View>
        ))}

        {/* Quick Add Cron Job Row */}
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
          <TextInput
            style={{
              flex: 1,
              backgroundColor: IDE.surface,
              borderWidth: 1,
              borderColor: IDE.border,
              borderRadius: 6,
              paddingHorizontal: 8,
              paddingVertical: 5,
              color: IDE.text,
              fontSize: 11,
            }}
            value={cronNameInput}
            onChangeText={setCronNameInput}
            placeholder="New Cron name (e.g. Audit on finish)"
            placeholderTextColor={IDE.muted}
          />
          <TextInput
            style={{
              width: 115,
              backgroundColor: IDE.surface,
              borderWidth: 1,
              borderColor: IDE.border,
              borderRadius: 6,
              paddingHorizontal: 8,
              paddingVertical: 5,
              color: IDE.text,
              fontSize: 11,
            }}
            value={cronScheduleInput}
            onChangeText={setCronScheduleInput}
            placeholder="on_finish:developer"
            placeholderTextColor={IDE.muted}
          />
          <TouchableOpacity
            onPress={() => {
              if (!cronNameInput.trim()) return;
              addSubAgentCronJob({
                name: cronNameInput.trim(),
                targetSubAgentSlug: cronTargetSlug || 'auditor',
                targetRole: cronTargetSlug || 'auditor',
                scheduleExpression: cronScheduleInput.trim() || 'on_finish:developer',
                triggerOnFinishOf: cronScheduleInput.startsWith('on_finish:')
                  ? cronScheduleInput.replace('on_finish:', '').trim()
                  : undefined,
                taskInstruction: cronTaskInput,
                createdBy: 'user',
              });
              setCronNameInput('');
            }}
            style={{
              paddingHorizontal: 10,
              justifyContent: 'center',
              borderRadius: 6,
              backgroundColor: IDE.accent,
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: '800', color: '#000' }}>+ Cron</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Request Changes / Adjust Workflow directly to Dev0 */}
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
        <TextInput
          style={{
            flex: 1,
            backgroundColor: IDE.bg,
            borderWidth: 1,
            borderColor: IDE.border,
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 7,
            color: IDE.text,
            fontSize: 11,
          }}
          value={workflowChangeRequest}
          onChangeText={setWorkflowChangeRequest}
          placeholder="Request workflow/Sub-Agent changes from Dev0 (e.g. 'Add a Tester cron after Developer finishes')..."
          placeholderTextColor={IDE.muted}
        />
        <TouchableOpacity
          onPress={() => {
            if (!workflowChangeRequest.trim()) return;
            const reqText = workflowChangeRequest.trim();
            setWorkflowChangeRequest('');
            sendMessage(
              `[Dev0 Sub-Agent Workflow Change Request]\n${reqText}\nUpdate the relevant .agents/<slug>/ files or Cron jobs and call finish_task when done.`,
              [],
              true,
            );
          }}
          style={{
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 8,
            backgroundColor: IDE.primary,
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>Send to Dev0</Text>
        </TouchableOpacity>
      </View>
    </View>
  ) : null;

  const viewedSubAgentNode = useMemo(() => {
    if (!viewingSubAgentSlug) return null;
    const node = subAgentWorkflow.nodes.find((n) => n.slug === viewingSubAgentSlug);
    const tpl = customSubAgents.find(
      (t) =>
        t.role.toLowerCase().replace(/[^a-z0-9]+/g, '_') === viewingSubAgentSlug ||
        t.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') === viewingSubAgentSlug,
    );
    return {
      slug: viewingSubAgentSlug,
      name: node?.name || tpl?.name || `${viewingSubAgentSlug} Sub-Agent`,
      role: node?.role || tpl?.role || viewingSubAgentSlug,
      status: node?.status || 'idle',
      templateId: tpl?.id,
      statusMd: getFileContent(`.agents/${viewingSubAgentSlug}/STATUS.md`) || '',
      logMd: getFileContent(`.agents/${viewingSubAgentSlug}/LOG.md`) || '',
      messages: subAgentTranscripts[viewingSubAgentSlug] || [],
    };
  }, [viewingSubAgentSlug, subAgentWorkflow.nodes, customSubAgents, getFileContent, subAgentTranscripts]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 95 : 80}
    >
      <Head>
        <title>AI Chat · {PRODUCT_NAME}</title>
        <meta
          name="description"
          content="Chat with Dev0 Agent inside EZdev — generate downloadable ZIP bundles, draft execution plans, or edit sandbox projects safely."
        />
      </Head>

      {/* Guest Mode Banner with clear local-storage notice & 2 explicit actions */}
      {!freePoolState.isAuthenticatedGoogle && !guestBannerDismissed && (
        <View
          style={{
            backgroundColor: IDE.surface,
            borderBottomWidth: 1,
            borderBottomColor: IDE.border,
            paddingHorizontal: pagePadding,
            paddingVertical: isCompactLandscape ? 6 : 10,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: contentMaxWidth ?? 960,
              alignSelf: 'center',
              flexDirection: isTwoColumnLayout || isCompactLandscape ? 'row' : 'column',
              alignItems: isTwoColumnLayout || isCompactLandscape ? 'center' : 'stretch',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 12, color: IDE.text, lineHeight: 17, flex: isTwoColumnLayout || isCompactLandscape ? 1 : undefined }}>
              <Text style={{ fontWeight: '700', color: IDE.warning }}>Guest Mode: </Text>
              {isCompactLandscape
                ? 'Stored locally in this browser. Sign in with Google to sync & unlock shared pool keys.'
                : 'Projects and chats are stored locally in this browser. Sign in with Google to sync and unlock shared pool keys.'}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <TouchableOpacity
                onPress={() => setShowFreePoolModal(true)}
                accessibilityRole="button"
                accessibilityLabel="Sign in with Google"
                style={{
                  minHeight: isCompactLandscape ? 34 : 40,
                  paddingHorizontal: 12,
                  paddingVertical: isCompactLandscape ? 5 : 8,
                  borderRadius: 8,
                  backgroundColor: IDE.primary,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                  Sign in with Google
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setGuestBannerDismissed(true)}
                accessibilityRole="button"
                accessibilityLabel="Continue as Guest"
                style={{
                  minHeight: isCompactLandscape ? 34 : 40,
                  paddingHorizontal: 12,
                  paddingVertical: isCompactLandscape ? 5 : 8,
                  borderRadius: 8,
                  backgroundColor: IDE.bg,
                  borderWidth: 1,
                  borderColor: IDE.border,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: IDE.textSecondary }}>
                  Continue as Guest
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {workflowGraphBanner}

      {showEmptyState ? (
        <ScrollView
          style={styles.emptyScroll}
          contentContainerStyle={[
            styles.emptyState,
            {
              padding: isCompactLandscape ? 14 : 28,
              paddingHorizontal: pagePadding,
              paddingBottom: isCompactLandscape ? 20 : 40,
            },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={{
              width: '100%',
              maxWidth: contentMaxWidth ?? 860,
              alignSelf: 'center',
              alignItems: 'center',
            }}
          >
          {!isCompactLandscape && (
            <View style={styles.emptyIcon}>
              <Sparkles size={32} color={IDE.primary} />
            </View>
          )}
          <Text style={[styles.emptyTitle, isCompactLandscape && { fontSize: 17, marginBottom: 4 }]}>
            {PRODUCT_NAME} · {AGENT_NAME}
          </Text>
          <Text style={{ fontSize: 12, color: IDE.primary, fontWeight: '600', marginBottom: 4 }}>
            {AGENT_NAME} is the coding agent inside {PRODUCT_NAME}
          </Text>
          <Text
            style={[
              styles.emptySubtitle,
              { maxWidth: 640 },
              isCompactLandscape && { fontSize: 12, lineHeight: 17 },
            ]}
          >
            {currentProject
              ? 'Active Sandbox: "' + currentProject.name + '".\nNormal Chat Mode generates downloadable ZIP bundles & Draft Plans; switch to Agent Mode for direct file edits and Restore Points.'
              : 'Normal Chat Mode active — generate downloadable ZIP bundles, inspect Memory Graph, and draft execution plans before editing files.'}
          </Text>
          {!hasApiKey && (
            <View style={styles.warningBanner}>
              <Text style={styles.warningText}>
                No API key configured.{"\n"}
                Open Settings → AI &amp; Provider to use {FREE_PROVIDER_LABEL} or add your own key.
              </Text>
            </View>
          )}

          <View
            style={[
              styles.modeInfo,
              (isTwoColumnLayout || isCompactLandscape) && {
                flexDirection: 'row',
                marginTop: isCompactLandscape ? 12 : 20,
              },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.modeInfoItem,
                !agentMode && styles.modeInfoItemActive,
                (isTwoColumnLayout || isCompactLandscape) && { flex: 1 },
              ]}
              onPress={() => setAgentMode(false)}
              activeOpacity={0.7}
            >
              <MessageSquare size={16} color={!agentMode ? IDE.primary : IDE.muted} />
              <View style={styles.modeInfoText}>
                <Text style={[styles.modeInfoTitle, !agentMode && { color: IDE.primary }]}>Normal Chat Mode (Isolated)</Text>
                <Text style={styles.modeInfoDesc}>Creates downloadable ZIP bundles, Draft Plans, Cross-Chat recall &amp; Memory Graph</Text>
              </View>
              {!agentMode && <View style={styles.modeActiveIndicator} />}
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.modeInfoItem,
                agentMode && styles.modeInfoItemActive,
                (isTwoColumnLayout || isCompactLandscape) && { flex: 1 },
              ]}
              onPress={() => setAgentMode(true)}
              activeOpacity={0.7}
            >
              <Brain size={16} color={agentMode ? IDE.accent : IDE.muted} />
              <View style={styles.modeInfoText}>
                <Text style={[styles.modeInfoTitle, agentMode && { color: IDE.accent }]}>Dev0 Agent Mode (Full Tools &amp; Git)</Text>
                <Text style={styles.modeInfoDesc}>Full project filesystem, Git restore points &amp; Sub-Agent orchestration</Text>
              </View>
              {agentMode && <View style={[styles.modeActiveIndicator, { backgroundColor: IDE.accent }]} />}
            </TouchableOpacity>
          </View>

          <View
            style={[
              styles.suggestionList,
              (isTwoColumnLayout || isCompactLandscape) && {
                flexDirection: 'row',
                flexWrap: 'wrap',
                marginTop: isCompactLandscape ? 10 : 16,
              },
            ]}
          >
            {contextSuggestions.map((s, i) => (
              <TouchableOpacity
                key={i}
                style={[
                  styles.suggestion,
                  (isTwoColumnLayout || isCompactLandscape) && { width: '48.8%' as any },
                ]}
                onPress={() => { setInput(s.text); if (s.agent) setAgentMode(true); }}
                activeOpacity={0.7}
              >
                {s.icon}
                <Text style={styles.suggestionText}>{s.text}</Text>
              </TouchableOpacity>
            ))}
          </View>
          </View>
        </ScrollView>
      ) : showPlanOnly ? (
        <ScrollView
          style={styles.planOnlyScroll}
          contentContainerStyle={[
            styles.planOnlyContent,
            {
              width: '100%',
              maxWidth: contentMaxWidth ?? 920,
              alignSelf: 'center',
              paddingHorizontal: pagePadding,
            },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {planComponent}
        </ScrollView>
      ) : (
        <FlatList
          ref={flatListRef}
          data={visibleMessages}
          renderItem={renderMessage}
          keyExtractor={item => item?.id ?? Math.random().toString()}
          style={styles.messageList}
          contentContainerStyle={[
            styles.messageListContent,
            {
              width: '100%',
              maxWidth: contentMaxWidth ?? 920,
              alignSelf: 'center',
            },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onContentSizeChange={() => {
            flatListRef.current?.scrollToEnd({ animated: true });
          }}
          initialNumToRender={20}
          maxToRenderPerBatch={10}
          ListHeaderComponent={
            <View>
              {completedPlanComponents}
              {activePlan ? planComponent : null}
            </View>
          }
          ListFooterComponent={
            isThinking ? (
              <View style={styles.thinkingContainer}>
                <ThinkingBlock thinking="" isLive phase={thinkingPhase || 'Dev0 is thinking...'} />
              </View>
            ) : null
          }
        />
      )}

      {showAttachMenu && !keyboardVisible && (
        <TouchableOpacity
          style={styles.attachMenuOverlay}
          activeOpacity={1}
          onPress={() => setShowAttachMenu(false)}
        >
          <View style={styles.attachMenu}>
            <TouchableOpacity
              style={styles.attachMenuItem}
              onPress={handleOpenFilePicker}
              activeOpacity={0.7}
            >
              <FileText size={16} color={IDE.primary} />
              <Text style={styles.attachMenuText}>Attach file</Text>
            </TouchableOpacity>
            <View style={styles.attachMenuDivider} />
            <TouchableOpacity
              style={styles.attachMenuItem}
              onPress={handleToggleAgentMode}
              activeOpacity={0.7}
            >
              <Brain size={16} color={agentMode ? IDE.accent : IDE.muted} />
              <Text style={[styles.attachMenuText, agentMode && { color: IDE.accent }]}>
                {agentMode ? 'Switch to Normal Chat Mode' : 'Enable Agent Mode (Planning & Tools)'}
              </Text>
              {agentMode && (
                <View style={styles.attachMenuActiveBadge}>
                  <Text style={styles.attachMenuActiveBadgeText}>ON</Text>
                </View>
              )}
            </TouchableOpacity>
            <View style={styles.attachMenuDivider} />
            <TouchableOpacity
              style={styles.attachMenuItem}
              onPress={() => {
                setShowAttachMenu(false);
                router.push({ pathname: '/(tabs)/tools', params: { tab: 'dashboard' } } as any);
              }}
              activeOpacity={0.7}
            >
              <LayoutDashboard size={16} color={IDE.primary} />
              <Text style={styles.attachMenuText}>Agent Dashboard</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      )}

      {showAtSuggestions && atFilteredPaths.length > 0 && (
        <View style={styles.atSuggestions}>
          {atFilteredPaths.map(path => (
            <TouchableOpacity
              key={path}
              style={styles.atSuggestionItem}
              onPress={() => handleAtSelect(path)}
              activeOpacity={0.7}
            >
              <FileText size={12} color={IDE.primary} />
              <Text style={styles.atSuggestionText} numberOfLines={1}>{path}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {attachedFiles.length > 0 && (
        <View style={styles.attachments}>
          <ScrollView horizontal showsHorizontalScrollIndicator={Platform.OS === 'web'}>
            {attachedFiles.map(path => (
              <View key={path} style={styles.attachChip}>
                <FileText size={12} color={IDE.primary} />
                <Text style={styles.attachChipText} numberOfLines={1}>
                  {path?.split('/')?.pop() ?? path}
                </Text>
                <TouchableOpacity onPress={() => removeAttachment(path)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <X size={12} color={IDE.muted} />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {Boolean(lastFallbackInfo) ? (
        <View style={styles.fallbackBanner}>
          <Info size={12} color={IDE.warning} />
          <Text style={styles.fallbackText}>{lastFallbackInfo}</Text>
        </View>
      ) : null}

      {(pendingApproval || pendingToolApproval) && (
        <View style={styles.approvalBanner}>
          <View style={styles.approvalHeader}>
            <ShieldAlert size={16} color={IDE.warning} />
            <Text style={styles.approvalTitle}>Tool Approval Required</Text>
          </View>
          <View style={styles.approvalBody}>
            <Text style={styles.approvalToolName}>
              {(pendingApproval || pendingToolApproval)?.toolDisplayName}
            </Text>
            <Text style={styles.approvalArgs} numberOfLines={3}>
              {JSON.stringify((pendingApproval || pendingToolApproval)?.arguments ?? {}, null, 0).slice(0, 200)}
            </Text>
          </View>
          <View style={styles.approvalActions}>
            <TouchableOpacity
              style={styles.approvalRejectBtn}
              onPress={() => {
                if (pendingApproval) approvePendingTool(false);
                if (pendingToolApproval) approveAgentTool(false);
              }}
              activeOpacity={0.7}
            >
              <Ban size={14} color={IDE.danger} />
              <Text style={styles.approvalRejectText}>Reject</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.approvalAcceptBtn}
              onPress={() => {
                if (pendingApproval) approvePendingTool(true);
                if (pendingToolApproval) approveAgentTool(true);
              }}
              activeOpacity={0.7}
            >
              <Check size={14} color="#fff" />
              <Text style={styles.approvalAcceptText}>Allow</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {((clarificationQuestions && clarificationQuestions.length > 0) || activePlan?.status === 'clarifying' || hasPendingChatQuestions) && (
        <View style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: IDE.surface,
          borderTopWidth: 1,
          borderTopColor: IDE.accent + '60',
          paddingHorizontal: 12,
          paddingVertical: 10,
          gap: 8,
          zIndex: 9999,
          elevation: 20,
        }} pointerEvents="auto">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <MessageSquare size={15} color={IDE.warning} />
            <Text style={{ fontSize: 12, color: IDE.text, fontWeight: '600', flex: 1 }} numberOfLines={2}>
              AI Clarification Questions Open ({pendingSubAgentQuestion?.questions?.length || clarificationQuestions?.length || 1})
            </Text>
          </View>
          {pendingSubAgentQuestion && (
            <TouchableOpacity
              onPress={() => openSubAgentFloatingLauncher({
                role: pendingSubAgentQuestion.subAgentRole,
                name: pendingSubAgentQuestion.subAgentName,
                task: pendingSubAgentQuestion.suggestedTask,
                questions: pendingSubAgentQuestion.questions.map(q => q.question),
              })}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: IDE.primary,
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderRadius: 8,
              }}
              activeOpacity={0.75}
            >
              <Brain size={13} color="#fff" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>
                Floating Window
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={handleSkipQuestions}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: IDE.accent,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 8,
              zIndex: 9999,
              elevation: 20,
            }}
            activeOpacity={0.75}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Zap size={13} color="#fff" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>
              Skip & Start Immediately
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {(isLoading || isPlanning) && !isThinking && !pendingApproval && !pendingToolApproval && (
        <View style={styles.loadingBar}>
          <ActivityIndicator size="small" color={isPlanning ? IDE.accent : IDE.primary} />
          <Text style={styles.loadingText}>
            {isPlanning ? `${AGENT_NAME} planning tasks...` : settings?.selectedProvider === 'rork' ? `${FREE_PROVIDER_LABEL} processing...` : 'AI processing...'}
          </Text>
        </View>
      )}

      {/* Sub-Agents & Workflow Quick List Bar (Available in both Normal Chat Mode & Agent Mode; in Normal Chat Mode opens the Sub-Agent Configuration Menu) */}
      {!keyboardVisible ? (
        <View style={{
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          backgroundColor: IDE.bg,
          borderTopWidth: 1,
          borderTopColor: IDE.border,
          paddingHorizontal: 10,
          paddingVertical: 5,
          gap: 6,
        }}>
          <TouchableOpacity
            onPress={() => setShowSubAgentStudioModal(true)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: IDE.primary + '18',
              borderWidth: 1,
              borderColor: IDE.primary + '45',
              paddingHorizontal: 7,
              paddingVertical: 3,
              borderRadius: 6,
            }}
            activeOpacity={0.75}
          >
            <Brain size={11} color={IDE.primary} />
            <Text style={{ fontSize: 10, fontWeight: '700', color: IDE.primary }}>
              Sub-Agents ({customSubAgents?.length || 0})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              if (!freePoolState.isAuthenticatedGoogle) {
                setShowFreePoolModal(true);
                return;
              }
              setShowWorkflowGraphCard(prev => !prev);
            }}
            accessibilityRole="button"
            accessibilityLabel={
              freePoolState.isAuthenticatedGoogle
                ? `Toggle Workflow and Cron (${subAgentWorkflow.cronJobs.length})`
                : 'Workflow and Cron requires sign-in'
            }
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: !freePoolState.isAuthenticatedGoogle
                ? IDE.surface
                : showWorkflowGraphCard ? IDE.accent + '25' : IDE.surface,
              borderWidth: 1,
              borderColor: !freePoolState.isAuthenticatedGoogle
                ? IDE.border
                : showWorkflowGraphCard ? IDE.accent : IDE.border,
              paddingHorizontal: 7,
              paddingVertical: 3,
              borderRadius: 6,
              opacity: !freePoolState.isAuthenticatedGoogle ? 0.72 : 1,
            }}
            activeOpacity={0.75}
          >
            <Zap size={10} color={!freePoolState.isAuthenticatedGoogle ? IDE.muted : IDE.accent} />
            <Text style={{ fontSize: 10, fontWeight: '700', color: !freePoolState.isAuthenticatedGoogle ? IDE.muted : (showWorkflowGraphCard ? IDE.accent : IDE.textSecondary) }}>
              {freePoolState.isAuthenticatedGoogle
                ? `Workflow & Cron (${subAgentWorkflow.cronJobs.length})`
                : 'Workflow & Cron (Sign in required)'}
            </Text>
          </TouchableOpacity>

          <ScrollView horizontal showsHorizontalScrollIndicator={Platform.OS === 'web'} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
            {(customSubAgents || []).map(tpl => {
              const slug = tpl.role.toLowerCase().replace(/[^a-z0-9]+/g, '_');
              const isRunningNode = subAgentWorkflow.nodes.some(n => n.slug === slug && n.status === 'running');
              return (
                <View
                  key={tpl.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: isRunningNode ? IDE.accent + '18' : IDE.surface,
                    borderWidth: 1,
                    borderColor: isRunningNode ? IDE.accent : IDE.border,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 6,
                  }}
                >
                  <TouchableOpacity
                    onPress={() => setViewingSubAgentSlug(slug)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    activeOpacity={0.75}
                  >
                    <Sparkles size={10} color={IDE.accent} />
                    <Text style={{ fontSize: 10, fontWeight: '600', color: IDE.text }} numberOfLines={1}>
                      {tpl.name}
                    </Text>
                    <Text style={{ fontSize: 9, color: IDE.muted }}>
                      ({tpl.role})
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => deleteSubAgentTemplate(tpl.id)}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={{ marginLeft: 3 }}
                  >
                    <X size={11} color={IDE.danger} />
                  </TouchableOpacity>
                </View>
              );
            })}
            <TouchableOpacity
              onPress={() => openSubAgentFloatingLauncher()}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: IDE.accent + '18',
                borderWidth: 1,
                borderColor: IDE.accent + '45',
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 6,
              }}
              activeOpacity={0.75}
            >
              <Text style={{ fontSize: 10, fontWeight: '700', color: IDE.accent }}>
                + Configure / Launch Sub-Agent
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      ) : null}

      {showAgentBadge && (
        <TouchableOpacity
          onPress={() => router.push({ pathname: '/(tabs)/tools', params: { tab: 'dashboard' } } as any)}
          activeOpacity={0.7}
        >
          <Animated.View style={[styles.agentModeBadgeRow, { opacity: agentBadgeAnim, transform: [{ translateY: agentBadgeAnim.interpolate({ inputRange: [0, 1], outputRange: [-20, 0] }) }] }]} pointerEvents={isBusy || hasAttachments || keyboardVisible ? 'none' : 'auto'}>
            <Brain size={10} color={IDE.accent} />
            <Text style={styles.agentModeBadgeText}>AGENT</Text>
            <Text style={[styles.agentModeBadgeText, { opacity: 0.6, fontSize: 9, marginLeft: 4 }]}>• Dashboard</Text>
          </Animated.View>
        </TouchableOpacity>
      )}

      <Animated.View style={[styles.inputBar, { borderTopColor: activeBorderColor, borderTopWidth: isBusy || hasAttachments ? 2 : 1 }]}>
        <TouchableOpacity
          style={[styles.attachBtn, showAttachMenu && styles.attachBtnActive]}
          onPress={handlePaperclipPressFixed}
          accessibilityRole="button"
          accessibilityLabel="Attach files or switch mode"
          activeOpacity={0.7}
        >
          <Paperclip size={18} color={showAttachMenu ? IDE.primary : IDE.muted} />
        </TouchableOpacity>

        <TextInput
          style={styles.input}
          placeholder={agentMode ? 'Describe goal in Agent Mode... (@ for files)' : 'Ask Dev0 Agent in Normal Chat Mode (ZIP & Plans)...'}
          placeholderTextColor={IDE.muted}
          value={input}
          onChangeText={handleInputChange}
          multiline
          maxLength={10000}
          editable={!isBusy}
          onFocus={() => setShowAttachMenu(false)}
          onKeyPress={(e: any) => {
            if (Platform.OS === 'web') {
              if (e.nativeEvent?.key === 'Enter' && !e.nativeEvent?.shiftKey) {
                e.preventDefault?.();
                if ((input.trim() || attachedFiles.length > 0) && !isBusy) {
                  handleSend();
                }
              }
            }
          }}
          onSubmitEditing={() => {
            if (Platform.OS === 'web' && (input.trim() || attachedFiles.length > 0) && !isBusy) {
              handleSend();
            }
          }}
          blurOnSubmit={false}
        />

        {isBusy ? (
          <TouchableOpacity
            style={styles.stopBtn}
            onPress={isExecuting ? stopExecution : stopGeneration}
            accessibilityRole="button"
            accessibilityLabel="Stop generation"
            activeOpacity={0.7}
          >
            <Square size={16} color={IDE.danger} fill={IDE.danger} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.sendBtn, (!input.trim() && attachedFiles.length === 0) && styles.sendBtnDisabled,
              agentMode && input.trim().length > 0 && styles.sendBtnAgent]}
            onPress={handleSend}
            disabled={!input.trim() && attachedFiles.length === 0}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            activeOpacity={0.7}
          >
            {agentMode ? (
              <Zap size={16} color={input.trim() || attachedFiles.length > 0 ? '#fff' : IDE.muted} />
            ) : (
              <Send size={16} color={input.trim() || attachedFiles.length > 0 ? '#fff' : IDE.muted} />
            )}
          </TouchableOpacity>
        )}
      </Animated.View>

      <Modal visible={showFilePicker} transparent animationType="slide">
        <View style={fpStyles.overlay}>
          <TouchableOpacity
            style={fpStyles.backdrop}
            activeOpacity={1}
            onPress={() => { setShowFilePicker(false); setFileSearch(''); }}
          />
          <View style={fpStyles.container}>
            <View style={fpStyles.header}>
              <Text style={fpStyles.title}>Attach file (@)</Text>
              <TouchableOpacity onPress={() => { setShowFilePicker(false); setFileSearch(''); }}>
                <X size={20} color={IDE.muted} />
              </TouchableOpacity>
            </View>
            <View style={fpStyles.searchBar}>
              <TextInput
                style={fpStyles.searchInput}
                placeholder="Search file..."
                placeholderTextColor={IDE.muted}
                value={fileSearch}
                onChangeText={setFileSearch}
                autoFocus
              />
            </View>
            <FlatList
              data={filteredPaths}
              keyExtractor={item => item}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[fpStyles.fileItem, attachedFiles.includes(item) && fpStyles.fileItemActive]}
                  onPress={() => handleAttachFile(item)}
                  activeOpacity={0.7}
                >
                  <FileText size={14} color={attachedFiles.includes(item) ? IDE.primary : IDE.muted} />
                  <Text style={fpStyles.filePath} numberOfLines={1}>{item}</Text>
                </TouchableOpacity>
              )}
              style={fpStyles.list}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <Text style={fpStyles.emptyText}>No files found</Text>
              }
            />
          </View>
        </View>
      </Modal>

      {/* Live Read-Only Sub-Agent Stream Modal */}
      {viewedSubAgentNode && (
        <Modal
          visible={Boolean(viewedSubAgentNode)}
          transparent
          animationType="fade"
          onRequestClose={() => setViewingSubAgentSlug(null)}
        >
          <View style={fpStyles.overlay}>
            <View
              style={[
                fpStyles.container,
                { maxHeight: '85%', borderTopLeftRadius: 18, borderTopRightRadius: 18 },
              ]}
            >
              <View style={fpStyles.header}>
                <View style={{ flex: 1 }}>
                  <Text style={fpStyles.title}>
                    {viewedSubAgentNode.name} • Live Read-Only Stream
                  </Text>
                  <Text style={{ fontSize: 11, color: IDE.primary, fontFamily: 'monospace', marginTop: 2 }}>
                    Workspace: .agents/{viewedSubAgentNode.slug}/ • Status: {viewedSubAgentNode.status.toUpperCase()}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => {
                      const slug = viewedSubAgentNode.slug;
                      const name = viewedSubAgentNode.name;
                      setViewingSubAgentSlug(null);
                      openSubAgentFloatingLauncher({
                        role: slug,
                        name,
                        questions: [
                          `What task should Main Creator Dev0 assign to Sub-Agent "${name}" (${slug})?`,
                        ],
                      });
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 7,
                      backgroundColor: IDE.primary,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>
                      Relay Task via Dev0
                    </Text>
                  </TouchableOpacity>
                  {Boolean(viewedSubAgentNode.templateId) ? (
                    <TouchableOpacity
                      onPress={() => {
                        if (viewedSubAgentNode.templateId) {
                          deleteSubAgentTemplate(viewedSubAgentNode.templateId);
                        }
                        setViewingSubAgentSlug(null);
                      }}
                      style={{
                        padding: 6,
                        borderRadius: 7,
                        backgroundColor: IDE.danger + '22',
                      }}
                    >
                      <Trash2 size={15} color={IDE.danger} />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity onPress={() => setViewingSubAgentSlug(null)}>
                    <X size={20} color={IDE.muted} />
                  </TouchableOpacity>
                </View>
              </View>

              <ScrollView style={{ padding: 14, maxHeight: 420 }}>
                {viewedSubAgentNode.messages.length === 0 ? (
                  <View
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      backgroundColor: IDE.bg,
                      borderWidth: 1,
                      borderColor: IDE.border,
                      marginBottom: 12,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: IDE.text }}>
                      No live execution messages yet
                    </Text>
                    <Text style={{ fontSize: 11, color: IDE.muted, marginTop: 4 }}>
                      When Main Creator Dev0 delegates a task to this Sub-Agent, its live reasoning, tool calls, and output appear here in real time.
                    </Text>
                  </View>
                ) : (
                  viewedSubAgentNode.messages.map((m) => (
                    <ChatBubble key={m.id} message={m} />
                  ))
                )}

                {Boolean(viewedSubAgentNode.statusMd) && (
                  <View
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      backgroundColor: IDE.bg,
                      borderWidth: 1,
                      borderColor: IDE.border,
                      marginTop: 8,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: IDE.accent, marginBottom: 4 }}>
                      .agents/{viewedSubAgentNode.slug}/STATUS.md
                    </Text>
                    <Text style={{ fontSize: 11, color: IDE.textSecondary, fontFamily: 'monospace' }}>
                      {viewedSubAgentNode.statusMd}
                    </Text>
                  </View>
                )}
              </ScrollView>

              {/* Grayed-out Disabled Input Bar (Read-Only Sub-Agent Stream) */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  padding: 12,
                  backgroundColor: IDE.bg,
                  borderTopWidth: 1,
                  borderTopColor: IDE.border,
                  opacity: 0.55,
                  gap: 8,
                }}
              >
                <TextInput
                  style={{
                    flex: 1,
                    backgroundColor: IDE.surface,
                    borderWidth: 1,
                    borderColor: IDE.border,
                    borderRadius: 14,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    fontSize: 12,
                    color: IDE.muted,
                  }}
                  editable={false}
                  value="Read-only Sub-Agent stream — Only Main Creator Dev0 can send instructions to this Sub-Agent"
                />
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: IDE.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Send size={14} color={IDE.muted} />
                </View>
              </View>
            </View>
          </View>
        </Modal>
      )}

      <SubAgentFloatingQuestionModal
        visible={Boolean(pendingSubAgentQuestion)}
        request={pendingSubAgentQuestion}
        onSubmit={submitSubAgentQuestionResponse}
        onSkip={submitSubAgentQuestionResponse}
        onClose={closeSubAgentQuestionModal}
      />

      <WafChallengeModal
        visible={Boolean(pendingWafChallenge)}
        challenge={pendingWafChallenge?.challenge ?? null}
        onClose={dismissWafChallenge}
        onVerifiedRetry={retryPendingWafChallenge}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: IDE.bg,
  },
  emptyScroll: {
    flex: 1,
  },
  emptyState: {
    flexGrow: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    padding: 32,
    paddingBottom: 40,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: IDE.primary + '20',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700' as const,
    color: IDE.text,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: IDE.muted,
    textAlign: 'center' as const,
    lineHeight: 20,
  },
  warningBanner: {
    backgroundColor: IDE.warning + '15',
    borderWidth: 1,
    borderColor: IDE.warning + '40',
    borderRadius: 8,
    padding: 12,
    marginTop: 16,
    width: '100%',
  },
  warningText: {
    fontSize: 12,
    color: IDE.warning,
    lineHeight: 18,
  },
  modeInfo: {
    width: '100%',
    marginTop: 20,
    gap: 10,
  },
  modeInfoItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    backgroundColor: IDE.surface,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  modeInfoItemActive: {
    borderColor: IDE.primary + '60',
    backgroundColor: IDE.primary + '08',
  },
  modeActiveIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: IDE.primary,
  },
  modeInfoText: {
    flex: 1,
  },
  modeInfoTitle: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: IDE.text,
  },
  modeInfoDesc: {
    fontSize: 11,
    color: IDE.muted,
    marginTop: 1,
  },
  suggestionList: {
    marginTop: 16,
    gap: 8,
    width: '100%',
  },
  suggestion: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    padding: 12,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
  },
  suggestionText: {
    fontSize: 13,
    color: IDE.textSecondary,
    flex: 1,
  },
  messageList: {
    flex: 1,
  },
  messageListContent: {
    paddingTop: 12,
    paddingBottom: 8,
  },
  thinkingContainer: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  planOnlyScroll: {
    flex: 1,
  },
  planOnlyContent: {
    paddingTop: 12,
    paddingBottom: 8,
  },
  attachMenuOverlay: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    justifyContent: 'flex-end' as const,
    zIndex: 100,
    paddingBottom: 54,
  },
  attachMenu: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    paddingVertical: 4,
    borderRadius: 12,
    marginHorizontal: 8,
    marginBottom: 4,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: -2 }, shadowOpacity: 0.15, shadowRadius: 8 },
      android: { elevation: 8 },
      default: {},
    }),
  },
  attachMenuItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  attachMenuText: {
    fontSize: 14,
    color: IDE.text,
    flex: 1,
  },
  attachMenuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: IDE.border,
    marginHorizontal: 16,
  },
  attachMenuActiveBadge: {
    backgroundColor: IDE.accent + '25',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  attachMenuActiveBadgeText: {
    fontSize: 9,
    fontWeight: '700' as const,
    color: IDE.accent,
    letterSpacing: 0.5,
  },
  atSuggestions: {
    backgroundColor: IDE.surface,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    maxHeight: 200,
  },
  atSuggestionItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: IDE.border,
  },
  atSuggestionText: {
    fontSize: 13,
    color: IDE.textSecondary,
    flex: 1,
    fontFamily: 'monospace',
  },
  attachments: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: IDE.surface,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
  },
  attachChip: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    backgroundColor: IDE.primary + '20',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 6,
  },
  attachChipText: {
    fontSize: 11,
    color: IDE.primary,
    maxWidth: 100,
  },
  fallbackBanner: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    backgroundColor: IDE.warning + '15',
    borderTopWidth: 1,
    borderTopColor: IDE.warning + '30',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  fallbackText: {
    fontSize: 11,
    color: IDE.warning,
    flex: 1,
  },
  loadingBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    backgroundColor: IDE.surface,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  loadingText: {
    fontSize: 12,
    color: IDE.muted,
  },
  inputBar: {
    flexDirection: 'row' as const,
    alignItems: 'flex-end' as const,
    padding: 8,
    paddingHorizontal: 10,
    backgroundColor: IDE.surface,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    gap: 6,
  } as any,
  agentModeBadgeRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    backgroundColor: IDE.accent + '15',
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden' as const,
  },
  agentModeBadgeText: {
    fontSize: 9,
    fontWeight: '700' as const,
    color: IDE.accent,
    letterSpacing: 0.5,
  },
  attachBtn: {
    padding: 8,
    marginBottom: 2,
    borderRadius: 8,
  },
  attachBtnActive: {
    backgroundColor: IDE.primary + '15',
  },
  input: {
    flex: 1,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 14,
    color: IDE.text,
    maxHeight: 100,
    minHeight: 36,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: IDE.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  sendBtnDisabled: {
    backgroundColor: IDE.surface,
  },
  sendBtnAgent: {
    backgroundColor: IDE.accent,
  },
  stopBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: IDE.surface,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderWidth: 1,
    borderColor: IDE.danger + '40',
  },
  approvalBanner: {
    backgroundColor: IDE.surface,
    borderTopWidth: 1,
    borderTopColor: IDE.warning + '40',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  approvalHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginBottom: 8,
  },
  approvalTitle: {
    fontSize: 13,
    fontWeight: '700' as const,
    color: IDE.warning,
  },
  approvalBody: {
    backgroundColor: IDE.bg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.border,
    padding: 10,
    marginBottom: 10,
  },
  approvalToolName: {
    fontSize: 13,
    fontWeight: '700' as const,
    color: IDE.text,
    fontFamily: 'monospace',
    marginBottom: 4,
  },
  approvalArgs: {
    fontSize: 11,
    color: IDE.muted,
    fontFamily: 'monospace',
    lineHeight: 16,
  },
  approvalActions: {
    flexDirection: 'row' as const,
    gap: 10,
    justifyContent: 'flex-end' as const,
  },
  approvalRejectBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: IDE.danger + '15',
    borderWidth: 1,
    borderColor: IDE.danger + '30',
  },
  approvalRejectText: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: IDE.danger,
  },
  approvalAcceptBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: IDE.accent,
  },
  approvalAcceptText: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: '#fff',
  },
});

const fpStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end' as const,
  },
  backdrop: {
    flex: 1,
  },
  container: {
    backgroundColor: IDE.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '70%',
    borderWidth: 1,
    borderColor: IDE.border,
  },
  header: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'center' as const,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
  },
  title: {
    fontSize: 16,
    fontWeight: '600' as const,
    color: IDE.text,
  },
  searchBar: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
  },
  searchInput: {
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    color: IDE.text,
  },
  list: {
    maxHeight: 300,
  },
  fileItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: IDE.border,
  },
  fileItemActive: {
    backgroundColor: IDE.primary + '15',
  },
  filePath: {
    fontSize: 13,
    color: IDE.textSecondary,
    flex: 1,
    fontFamily: 'monospace',
  },
  emptyText: {
    fontSize: 13,
    color: IDE.muted,
    textAlign: 'center' as const,
    padding: 20,
  },
});

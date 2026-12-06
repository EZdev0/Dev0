/**
 * Multi-Agent UI Components for EZdev (Dev0 Agent)
 *
 * - AgentDashboard: Main overview and safe guided onboarding for Dev0 Agent & Sub-Agents
 * - SubAgentCard: Card for individual active sub-agents
 * - ToolPermissionDialog: Tool execution permission approval dialog
 * - MemoSection: Persistent project & global memo browser
 *
 * All icons use native SVG vectors from `lucide-react-native` (zero font-icon glyph fallbacks).
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Modal, TextInput, Platform } from 'react-native';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Code2,
  Cpu,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  GitBranch,
  Globe,
  Hammer,
  HelpCircle,
  Hourglass,
  Inbox,
  Lock,
  MessageSquare,
  Pause,
  Play,
  Plus,
  PlusCircle,
  Search,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { SubAgent, SubAgentType } from '@/utils/multi-agent-system';
import { Memo } from '@/utils/memo-system';
import { CustomSubAgentTemplate } from '@/utils/skill-loader';

// ==================== Agent Dashboard ====================

interface AgentDashboardProps {
  mainAgentStatus: 'idle' | 'planning' | 'executing' | 'completed';
  subAgents: SubAgent[];
  savedSubAgentTemplates?: CustomSubAgentTemplate[];
  onDeploySubAgent: (type: SubAgentType) => void;
  onLaunchSavedSubAgent?: (template: CustomSubAgentTemplate) => void;
  onDeleteSavedSubAgent?: (templateId: string) => void;
  onViewSubAgentResult: (agentId: string) => void;
  currentTask?: string;
  hasClarificationQuestions?: boolean;
  onSkipClarificationQuestions?: () => void;
  onNavigateToTools?: () => void;
  onNavigateToPlans?: () => void;
  onNavigateToChat?: () => void;
  onNavigateToProjects?: () => void;
}

export const AgentDashboard: React.FC<AgentDashboardProps> = ({
  mainAgentStatus,
  subAgents,
  savedSubAgentTemplates = [],
  onDeploySubAgent,
  onLaunchSavedSubAgent,
  onDeleteSavedSubAgent,
  onViewSubAgentResult,
  currentTask,
  hasClarificationQuestions,
  onSkipClarificationQuestions,
  onNavigateToTools,
  onNavigateToPlans,
  onNavigateToChat,
  onNavigateToProjects,
}) => {
  const [deployModalVisible, setDeployModalVisible] = useState(false);
  const [pendingAgentOption, setPendingAgentOption] = useState<SubAgentType | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<SubAgent | null>(null);

  const AGENT_OPTIONS: {
    type: SubAgentType;
    label: string;
    desc: string;
    permissionsSummary: string;
    color: string;
  }[] = [
    {
      type: 'analyst',
      label: 'Analyst Agent',
      desc: 'Read-only code inspection and architecture analysis',
      permissionsSummary: 'Read-only access inside the active sandbox project',
      color: '#3B82F6',
    },
    {
      type: 'developer',
      label: 'Developer Agent',
      desc: 'Feature implementation and code edits (Read-Before-Write)',
      permissionsSummary: 'Sandbox file read/write with approval or automatic Restore Point',
      color: '#10B981',
    },
    {
      type: 'tester',
      label: 'Tester Agent',
      desc: 'Checks logic, writes tests, and finds edge cases',
      permissionsSummary: 'Sandbox test inspection and verification only',
      color: '#F59E0B',
    },
    {
      type: 'researcher',
      label: 'Researcher Agent',
      desc: 'Researches framework documentation and technical patterns',
      permissionsSummary: 'Read-only workspace context + safe web documentation search',
      color: '#8B5CF6',
    },
    {
      type: 'critic',
      label: 'Critic Agent',
      desc: 'Quality review, bug hunting, and security audit checks',
      permissionsSummary: 'Read-only code review inside the active sandbox project',
      color: '#EF4444',
    },
  ];

  const selectedDeployOption = AGENT_OPTIONS.find(o => o.type === pendingAgentOption) || null;

  return (
    <View style={styles.dashboard}>
      {/* Quick-Return Navigation Bar */}
      {(onNavigateToTools || onNavigateToPlans || onNavigateToChat || onNavigateToProjects) && (
        <View style={styles.quickNavBar}>
          {onNavigateToTools && (
            <TouchableOpacity
              style={[styles.quickNavBtn, styles.quickNavBtnPrimary]}
              onPress={onNavigateToTools}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Open Tools Registry"
            >
              <Wrench size={15} color={IDE.primary} />
              <Text style={[styles.quickNavText, { color: IDE.primary }]}>Tools Registry</Text>
            </TouchableOpacity>
          )}
          {onNavigateToPlans && (
            <TouchableOpacity
              style={styles.quickNavBtn}
              onPress={onNavigateToPlans}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Open Execution Plans"
            >
              <GitBranch size={15} color={IDE.textSecondary} />
              <Text style={styles.quickNavText}>Plans</Text>
            </TouchableOpacity>
          )}
          {onNavigateToChat && (
            <TouchableOpacity
              style={styles.quickNavBtn}
              onPress={onNavigateToChat}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Open AI Chat"
            >
              <Sparkles size={15} color={IDE.accent} />
              <Text style={[styles.quickNavText, { color: IDE.accent }]}>AI Chat</Text>
            </TouchableOpacity>
          )}
          {onNavigateToProjects && (
            <TouchableOpacity
              style={styles.quickNavBtn}
              onPress={onNavigateToProjects}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Open Projects"
            >
              <FolderOpen size={15} color={IDE.textSecondary} />
              <Text style={styles.quickNavText}>Projects</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Main Agent Status */}
      <View style={styles.mainAgentSection} accessibilityLiveRegion="polite">
        <View style={styles.sectionHeader}>
          <Activity size={20} color={IDE.primary} />
          <Text style={styles.sectionTitle}>Dev0 Main Agent</Text>
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(mainAgentStatus) }]}>
            <Text style={styles.statusText}>{getStatusText(mainAgentStatus)}</Text>
          </View>
        </View>

        {currentTask ? (
          <View style={styles.currentTask}>
            <Text style={styles.taskLabel}>Current Task:</Text>
            <Text style={styles.taskContent}>{currentTask}</Text>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={{ color: IDE.textSecondary, fontSize: 13, lineHeight: 19 }}>
              Main Agent is ready. Dev0 Agent plans changes inside your sandbox project and delegates specialized tasks to sub-agents only when you launch them.
            </Text>
            <View style={{ gap: 6, paddingTop: 2 }}>
              <Text style={{ color: IDE.muted, fontSize: 12 }}>
                1. Select or create a sandbox project · 2. Describe your task in AI Chat · 3. Review the plan before changes apply.
              </Text>
            </View>
          </View>
        )}

        {hasClarificationQuestions && onSkipClarificationQuestions && (
          <View pointerEvents="auto">
            <TouchableOpacity
              onPress={onSkipClarificationQuestions}
              style={{
                marginTop: 12,
                backgroundColor: IDE.accent,
                minHeight: 44,
                paddingVertical: 11,
                paddingHorizontal: 14,
                borderRadius: 8,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                zIndex: 9999,
                elevation: 20,
              }}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Skip clarification questions and start immediately"
            >
              <SkipForward size={16} color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                Skip &amp; Start Immediately
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Sub-Agents Section */}
      <View style={styles.subAgentsSection}>
        <View style={styles.sectionHeader}>
          <Users size={20} color={IDE.text} />
          <Text style={styles.sectionTitle}>Sub-Agents</Text>
          <Text style={{ color: IDE.muted, fontSize: 12, fontFamily: 'monospace' }}>
            · {subAgents.length} active
          </Text>
        </View>

        {subAgents.length === 0 ? (
          <View
            style={{
              backgroundColor: IDE.surface,
              borderRadius: 10,
              padding: 16,
              alignItems: 'center',
              marginBottom: 8,
              borderWidth: 1,
              borderColor: IDE.border,
              gap: 8,
            }}
          >
            <Cpu size={28} color={IDE.muted} />
            <Text style={{ color: IDE.text, fontWeight: '700', fontSize: 14 }}>
              No sub-agents running
            </Text>
            <Text style={{ color: IDE.textSecondary, fontSize: 12, textAlign: 'center', lineHeight: 18, maxWidth: 360 }}>
              Sub-agents run strictly inside your active sandbox project and use your selected AI provider. Review role permissions before starting.
            </Text>
            <TouchableOpacity
              style={{
                marginTop: 4,
                minHeight: 44,
                backgroundColor: IDE.primary,
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
              }}
              onPress={() => {
                setPendingAgentOption(null);
                setDeployModalVisible(true);
              }}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Configure First Agent"
            >
              <PlusCircle size={16} color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                Configure First Agent
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={Platform.OS === 'web'} style={styles.agentsScroll}>
            {subAgents.map(agent => (
              <SubAgentCard
                key={agent.id}
                agent={agent}
                onPress={() => {
                  setSelectedAgent(agent);
                  onViewSubAgentResult(agent.id);
                }}
              />
            ))}

            <TouchableOpacity
              style={styles.deployButton}
              onPress={() => {
                setPendingAgentOption(null);
                setDeployModalVisible(true);
              }}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Configure another Sub-Agent"
            >
              <PlusCircle size={28} color={IDE.primary} />
              <Text style={styles.deployText}>Configure Agent</Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>

      {/* Saved Sub-Agent Templates List */}
      {savedSubAgentTemplates.length > 0 && (
        <View style={styles.subAgentsSection}>
          <View style={styles.sectionHeader}>
            <Bookmark size={20} color={IDE.accent} />
            <Text style={styles.sectionTitle}>Saved Sub-Agents</Text>
            <Text style={{ color: IDE.muted, fontSize: 12, fontFamily: 'monospace' }}>
              · {savedSubAgentTemplates.length}
            </Text>
          </View>
          {savedSubAgentTemplates.map(tpl => (
            <View
              key={tpl.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: IDE.surface,
                borderRadius: 10,
                padding: 12,
                marginBottom: 8,
                borderWidth: 1,
                borderColor: IDE.border,
              }}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: IDE.text }}>
                  {tpl.name} · <Text style={{ color: IDE.primary, fontSize: 11 }}>{tpl.role}</Text>
                </Text>
                <Text style={{ fontSize: 11, color: IDE.muted, marginTop: 2 }} numberOfLines={2}>
                  {tpl.description}
                </Text>
                <Text style={{ fontSize: 10, color: IDE.textSecondary, marginTop: 2 }}>
                  Allowed Files: {tpl.allowedFiles.join(', ')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {onLaunchSavedSubAgent && (
                  <TouchableOpacity
                    onPress={() => onLaunchSavedSubAgent(tpl)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      minHeight: 40,
                      backgroundColor: IDE.accent,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 8,
                    }}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Start saved agent ${tpl.name}`}
                  >
                    <Play size={13} color="#fff" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>Start</Text>
                  </TouchableOpacity>
                )}
                {onDeleteSavedSubAgent && (
                  <TouchableOpacity
                    onPress={() => onDeleteSavedSubAgent(tpl.id)}
                    style={{
                      minWidth: 40,
                      minHeight: 40,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: 8,
                      backgroundColor: 'rgba(239, 68, 68, 0.14)',
                      borderWidth: 1,
                      borderColor: 'rgba(239, 68, 68, 0.35)',
                    }}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete saved agent ${tpl.name}`}
                  >
                    <Trash2 size={15} color="#F87171" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Agent Coordination Section */}
      <View style={styles.coordinationSection}>
        <View style={styles.sectionHeader}>
          <MessageSquare size={20} color={IDE.text} />
          <Text style={styles.sectionTitle}>Agent Coordination</Text>
        </View>
        <View style={styles.coordinationContent}>
          <Text style={styles.coordinationPlaceholder}>
            Live handoffs between Dev0 Main Agent and active sub-agents appear here while a task is running.
          </Text>
        </View>
      </View>

      {/* Configure & Launch Sub-Agent Modal (with Pre-Launch Safety Summary) */}
      <Modal
        visible={deployModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPendingAgentOption(null);
          setDeployModalVisible(false);
        }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
          <View style={{ backgroundColor: IDE.surface, borderRadius: 12, padding: 20, width: '100%', maxWidth: 460, maxHeight: '90%', borderWidth: 1, borderColor: IDE.border }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: IDE.text }}>
                {selectedDeployOption ? `Confirm ${selectedDeployOption.label}` : 'Configure Sub-Agent'}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setPendingAgentOption(null);
                  setDeployModalVisible(false);
                }}
                style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}
                accessibilityRole="button"
                accessibilityLabel="Close Configure Sub-Agent modal"
              >
                <X size={20} color={IDE.muted} />
              </TouchableOpacity>
            </View>

            {selectedDeployOption ? (
              <View style={{ gap: 12 }}>
                <Text style={{ color: IDE.textSecondary, fontSize: 13, lineHeight: 19 }}>
                  {selectedDeployOption.desc}
                </Text>
                <View style={{ backgroundColor: IDE.bg, borderWidth: 1, borderColor: IDE.border, borderRadius: 8, padding: 12, gap: 6 }}>
                  <Text style={{ color: IDE.text, fontSize: 12, fontWeight: '700' }}>Before Starting</Text>
                  <Text style={{ color: IDE.textSecondary, fontSize: 12, lineHeight: 18 }}>
                    · Scope: {selectedDeployOption.permissionsSummary}
                  </Text>
                  <Text style={{ color: IDE.textSecondary, fontSize: 12, lineHeight: 18 }}>
                    · Quota: Uses your currently selected AI provider in Settings
                  </Text>
                  <Text style={{ color: IDE.textSecondary, fontSize: 12, lineHeight: 18 }}>
                    · Control: You can pause or stop execution anytime from Chat or Tools
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                  <TouchableOpacity
                    style={{ flex: 1, minHeight: 44, borderRadius: 8, borderWidth: 1, borderColor: IDE.border, backgroundColor: IDE.bg, alignItems: 'center', justifyContent: 'center' }}
                    onPress={() => setPendingAgentOption(null)}
                    accessibilityRole="button"
                    accessibilityLabel="Back to role selection"
                  >
                    <Text style={{ color: IDE.textSecondary, fontWeight: '600', fontSize: 13 }}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ flex: 1, minHeight: 44, borderRadius: 8, backgroundColor: IDE.primary, alignItems: 'center', justifyContent: 'center' }}
                    onPress={() => {
                      onDeploySubAgent(selectedDeployOption.type);
                      setPendingAgentOption(null);
                      setDeployModalVisible(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Start ${selectedDeployOption.label}`}
                  >
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Start Agent</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={{ color: IDE.textSecondary, fontSize: 13, marginBottom: 14, lineHeight: 19 }}>
                  Choose a role to preview its sandbox permissions before launching:
                </Text>

                {AGENT_OPTIONS.map(opt => (
                  <TouchableOpacity
                    key={opt.type}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: IDE.bg,
                      padding: 12,
                      minHeight: 56,
                      borderRadius: 10,
                      marginBottom: 8,
                      borderWidth: 1,
                      borderColor: IDE.border,
                    }}
                    onPress={() => setPendingAgentOption(opt.type)}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${opt.label}`}
                  >
                    <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: opt.color + '20', justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                      {renderAgentTypeIcon(opt.type, 18, opt.color)}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: IDE.text, fontWeight: '700', fontSize: 14 }}>{opt.label}</Text>
                      <Text style={{ color: IDE.muted, fontSize: 12, marginTop: 2 }}>{opt.desc}</Text>
                    </View>
                    <ChevronRight size={16} color={IDE.muted} />
                  </TouchableOpacity>
                ))}

                <TouchableOpacity
                  style={{ marginTop: 6, minHeight: 44, padding: 12, borderRadius: 8, backgroundColor: IDE.bg, borderWidth: 1, borderColor: IDE.border, alignItems: 'center', justifyContent: 'center' }}
                  onPress={() => setDeployModalVisible(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                >
                  <Text style={{ color: IDE.muted, fontWeight: '600', fontSize: 13 }}>Cancel</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Selected Agent Detail Modal */}
      {selectedAgent && (
        <Modal visible={!!selectedAgent} transparent animationType="fade" onRequestClose={() => setSelectedAgent(null)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
            <View style={{ backgroundColor: IDE.surface, borderRadius: 12, padding: 20, width: '100%', maxWidth: 440, borderWidth: 1, borderColor: IDE.border }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {renderAgentTypeIcon(selectedAgent.type, 20, getAgentStatusColor(selectedAgent.status))}
                  <Text style={{ fontSize: 17, fontWeight: '700', color: IDE.text }}>{selectedAgent.name}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSelectedAgent(null)}
                  style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}
                  accessibilityRole="button"
                  accessibilityLabel="Close agent details"
                >
                  <X size={20} color={IDE.muted} />
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                {renderAgentStatusIcon(selectedAgent.status, 14, getAgentStatusColor(selectedAgent.status))}
                <Text style={{ color: getAgentStatusColor(selectedAgent.status), fontSize: 12, fontWeight: '600' }}>
                  Status: {getAgentStatusText(selectedAgent.status)}
                </Text>
              </View>

              {selectedAgent.currentTask && (
                <View style={{ backgroundColor: IDE.bg, padding: 10, borderRadius: 8, marginBottom: 10 }}>
                  <Text style={{ color: IDE.muted, fontSize: 11, fontWeight: '700' }}>Task</Text>
                  <Text style={{ color: IDE.text, fontSize: 13, marginTop: 2 }}>{selectedAgent.currentTask.title}</Text>
                  <Text style={{ color: IDE.muted, fontSize: 12, marginTop: 2 }}>{selectedAgent.currentTask.description}</Text>
                </View>
              )}

              {selectedAgent.result && (
                <View style={{ backgroundColor: IDE.bg, padding: 10, borderRadius: 8, marginBottom: 10 }}>
                  <Text style={{ color: IDE.accent, fontSize: 11, fontWeight: '700' }}>Result</Text>
                  <Text style={{ color: IDE.text, fontSize: 13, marginTop: 2 }}>{selectedAgent.result.summary}</Text>
                </View>
              )}

              <View style={{ marginBottom: 16 }}>
                <Text style={{ color: IDE.muted, fontSize: 11, fontWeight: '700', marginBottom: 6 }}>Permissions</Text>
                <Text style={{ color: IDE.textSecondary, fontSize: 12 }}>
                  {selectedAgent.permissions.join(', ')}
                </Text>
              </View>

              <TouchableOpacity
                style={{ minHeight: 44, padding: 12, borderRadius: 8, backgroundColor: IDE.primary, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => setSelectedAgent(null)}
                accessibilityRole="button"
                accessibilityLabel="Close agent detail dialog"
              >
                <Text style={{ color: '#fff', fontWeight: '600' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
};

// ==================== Sub Agent Card ====================

interface SubAgentCardProps {
  agent: SubAgent;
  onPress: () => void;
}

export const SubAgentCard: React.FC<SubAgentCardProps> = ({ agent, onPress }) => {
  const statusColor = getAgentStatusColor(agent.status);

  return (
    <TouchableOpacity
      style={[styles.agentCard, { borderColor: IDE.border }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Inspect sub-agent ${agent.name}, status ${getAgentStatusText(agent.status)}`}
    >
      <View style={styles.cardHeader}>
        {renderAgentTypeIcon(agent.type, 22, statusColor)}
        <Text style={styles.agentName}>{agent.name}</Text>
      </View>

      <View style={styles.cardStatus}>
        {renderAgentStatusIcon(agent.status, 14, statusColor)}
        <Text style={[styles.statusText, { color: statusColor }]}>
          {getAgentStatusText(agent.status)}
        </Text>
      </View>

      {agent.currentTask && (
        <View style={styles.cardTask}>
          <Text style={styles.taskLabel}>Task:</Text>
          <Text style={styles.cardTaskText} numberOfLines={2}>
            {agent.currentTask.title}
          </Text>
        </View>
      )}

      {agent.result && (
        <View style={styles.cardResult}>
          <CheckCircle2 size={15} color={IDE.primary} />
          <Text style={styles.resultText}>Completed</Text>
        </View>
      )}

      {agent.error && (
        <View style={styles.cardError}>
          <AlertCircle size={15} color="#EF4444" />
          <Text style={styles.errorText}>Error occurred</Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

// ==================== Tool Permission Dialog ====================

interface ToolPermissionDialogProps {
  toolName: string;
  toolDisplayName: string;
  arguments: Record<string, any>;
  agentName?: string;
  riskLevel: 'low' | 'medium' | 'high';
  onApprove: () => void;
  onReject: () => void;
  onAlwaysAllow: () => void;
  onLater: () => void;
}

export const ToolPermissionDialog: React.FC<ToolPermissionDialogProps> = ({
  toolName: _toolName,
  toolDisplayName,
  arguments: args,
  agentName,
  riskLevel,
  onApprove,
  onReject,
  onAlwaysAllow,
  onLater,
}) => {
  return (
    <View style={styles.dialogOverlay}>
      <View style={styles.dialog}>
        <View style={styles.dialogHeader}>
          <Lock size={22} color={IDE.text} />
          <Text style={styles.dialogTitle}>Tool Permission Required</Text>
        </View>

        <View style={styles.dialogContent}>
          {agentName && (
            <View style={styles.infoRow}>
              <User size={15} color={IDE.muted} />
              <Text style={styles.infoText}>Agent: {agentName}</Text>
            </View>
          )}

          <View style={styles.infoRow}>
            <Hammer size={15} color={IDE.muted} />
            <Text style={styles.infoText}>Tool: {toolDisplayName}</Text>
          </View>

          <View style={styles.argsContainer}>
            <Text style={styles.argsLabel}>Arguments:</Text>
            <ScrollView style={styles.argsScroll}>
              {Object.entries(args).map(([key, value]) => (
                <View key={key} style={styles.argItem}>
                  <Text style={styles.argKey}>{key}:</Text>
                  <Text style={styles.argValue}>{JSON.stringify(value)}</Text>
                </View>
              ))}
            </ScrollView>
          </View>

          <View style={[styles.riskBadge, { backgroundColor: getRiskColor(riskLevel) }]}>
            <AlertTriangle size={15} color="#fff" />
            <Text style={styles.riskText}>Risk: {getRiskText(riskLevel)}</Text>
          </View>
        </View>

        <View style={styles.dialogActions}>
          <TouchableOpacity
            style={[styles.actionButton, styles.approveButton]}
            onPress={onApprove}
            accessibilityRole="button"
            accessibilityLabel="Approve and execute tool"
          >
            <Check size={18} color="#fff" />
            <Text style={styles.actionButtonText}>Execute</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.rejectButton]}
            onPress={onReject}
            accessibilityRole="button"
            accessibilityLabel="Reject tool call"
          >
            <X size={18} color="#fff" />
            <Text style={styles.actionButtonText}>Reject</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.dialogSecondaryActions}>
          <TouchableOpacity
            onPress={onAlwaysAllow}
            style={styles.secondaryButton}
            accessibilityRole="button"
            accessibilityLabel="Always allow this tool"
          >
            <Clock size={15} color={IDE.primary} />
            <Text style={styles.secondaryButtonText}>Always Allow</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onLater}
            style={styles.secondaryButton}
            accessibilityRole="button"
            accessibilityLabel="Decide later"
          >
            <Pause size={15} color={IDE.muted} />
            <Text style={styles.secondaryButtonText}>Later</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

// ==================== Memo Section ====================

interface MemoSectionProps {
  memos: Memo[];
  onCreateMemo: () => void;
  onViewMemo: (memoId: string) => void;
  onSearchMemo: (query: string) => void;
}

export const MemoSection: React.FC<MemoSectionProps> = ({
  memos,
  onCreateMemo,
  onViewMemo,
  onSearchMemo,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const globalMemos = memos.filter(m => m.type === 'global');
  const localMemos = memos.filter(m => m.type === 'local');

  return (
    <View style={styles.memoSection}>
      <View style={styles.memoHeader}>
        <View style={styles.memoTitleRow}>
          <BookOpen size={20} color={IDE.primary} />
          <Text style={styles.memoTitle}>Memos</Text>
        </View>

        <TouchableOpacity
          style={styles.createButton}
          onPress={onCreateMemo}
          accessibilityRole="button"
          accessibilityLabel="Create new memo"
        >
          <Plus size={18} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <Search size={16} color={IDE.muted} />
        <TextInput
          placeholder="Search memos..."
          placeholderTextColor={IDE.muted}
          value={searchQuery}
          onChangeText={(text) => {
            setSearchQuery(text);
            onSearchMemo(text);
          }}
          style={styles.searchInput}
          accessibilityLabel="Search memos"
        />
      </View>

      {/* Global Memos */}
      {globalMemos.length > 0 && (
        <View style={styles.memoGroup}>
          <View style={styles.memoGroupHeader}>
            <Globe size={15} color={IDE.primary} />
            <Text style={styles.memoGroupTitle}>Global ({globalMemos.length})</Text>
          </View>
          {globalMemos.slice(0, 5).map(memo => (
            <TouchableOpacity
              key={memo.id}
              style={styles.memoItem}
              onPress={() => onViewMemo(memo.id)}
              accessibilityRole="button"
              accessibilityLabel={`Open global memo ${memo.title}`}
            >
              <FileText size={15} color={IDE.muted} />
              <Text style={styles.memoItemTitle} numberOfLines={1}>{memo.title}</Text>
              <Text style={styles.memoItemDate}>
                {new Date(memo.createdAt).toLocaleDateString()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Local Memos */}
      {localMemos.length > 0 && (
        <View style={styles.memoGroup}>
          <View style={styles.memoGroupHeader}>
            <Folder size={15} color={IDE.text} />
            <Text style={styles.memoGroupTitle}>Project-specific ({localMemos.length})</Text>
          </View>
          {localMemos.slice(0, 5).map(memo => (
            <TouchableOpacity
              key={memo.id}
              style={styles.memoItem}
              onPress={() => onViewMemo(memo.id)}
              accessibilityRole="button"
              accessibilityLabel={`Open project memo ${memo.title}`}
            >
              <Inbox size={15} color={IDE.primary} />
              <Text style={styles.memoItemTitle} numberOfLines={1}>{memo.title}</Text>
              <Text style={styles.memoItemDate}>
                {new Date(memo.createdAt).toLocaleDateString()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {memos.length === 0 && (
        <View style={styles.emptyState}>
          <BookOpen size={40} color={IDE.muted} />
          <Text style={styles.emptyText}>No memos yet</Text>
          <Text style={styles.emptySubtext}>
            Dev0 Agent automatically saves key project findings here when Memory Learning is enabled.
          </Text>
        </View>
      )}
    </View>
  );
};

// ==================== Helper Functions ====================

function getStatusColor(status: string): string {
  switch (status) {
    case 'planning': return '#F59E0B';
    case 'executing': return '#3B82F6';
    case 'completed': return '#10B981';
    default: return '#10B981';
  }
}

function getStatusText(status: string): string {
  switch (status) {
    case 'planning': return 'Planning';
    case 'executing': return 'Working';
    case 'completed': return 'Completed';
    default: return 'Ready';
  }
}

function renderAgentTypeIcon(type: SubAgentType, size: number, color: string) {
  switch (type) {
    case 'analyst':
      return <Search size={size} color={color} />;
    case 'developer':
      return <Code2 size={size} color={color} />;
    case 'tester':
      return <FlaskConical size={size} color={color} />;
    case 'researcher':
      return <BookOpen size={size} color={color} />;
    case 'critic':
      return <ShieldCheck size={size} color={color} />;
    default:
      return <HelpCircle size={size} color={color} />;
  }
}

function renderAgentStatusIcon(status: SubAgent['status'], size: number, color: string) {
  switch (status) {
    case 'working':
      return <Hourglass size={size} color={color} />;
    case 'completed':
      return <CheckCircle2 size={size} color={color} />;
    case 'error':
      return <AlertCircle size={size} color={color} />;
    case 'waiting':
      return <Clock size={size} color={color} />;
    default:
      return <Circle size={size} color={color} />;
  }
}

function getAgentStatusColor(status: SubAgent['status']): string {
  switch (status) {
    case 'working': return '#F59E0B';
    case 'completed': return '#10B981';
    case 'error': return '#EF4444';
    case 'waiting': return '#6B7280';
    default: return '#9CA3AF';
  }
}

function getAgentStatusText(status: SubAgent['status']): string {
  switch (status) {
    case 'working': return 'Working';
    case 'completed': return 'Completed';
    case 'error': return 'Error';
    case 'waiting': return 'Waiting';
    default: return 'Ready';
  }
}

function getRiskColor(level: 'low' | 'medium' | 'high'): string {
  switch (level) {
    case 'low': return '#10B981';
    case 'medium': return '#F59E0B';
    case 'high': return '#EF4444';
  }
}

function getRiskText(level: 'low' | 'medium' | 'high'): string {
  switch (level) {
    case 'low': return 'Low';
    case 'medium': return 'Medium';
    case 'high': return 'High';
  }
}

// showDeployMenu replaced by interactive modal in AgentDashboard

// ==================== Styles ====================

const styles = StyleSheet.create({
  dashboard: {
    backgroundColor: IDE.bg,
    padding: 4,
    gap: 16
  },
  quickNavBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    backgroundColor: IDE.surface,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  quickNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  quickNavBtnPrimary: {
    borderColor: IDE.primary + '50',
    backgroundColor: IDE.primary + '14',
  },
  quickNavText: {
    fontSize: 12,
    fontWeight: '600',
    color: IDE.textSecondary,
  },
  mainAgentSection: {
    backgroundColor: IDE.surface,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: IDE.text
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 'auto'
  },
  statusText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600'
  },
  countBadge: {
    backgroundColor: IDE.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 'auto'
  },
  countText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600'
  },
  currentTask: {
    marginTop: 8
  },
  taskLabel: {
    fontSize: 12,
    color: IDE.muted,
    marginBottom: 4
  },
  taskContent: {
    fontSize: 14,
    color: IDE.text,
    lineHeight: 20
  },
  subAgentsSection: {
    backgroundColor: IDE.surface,
    borderRadius: 12,
    padding: 16
  },
  agentsScroll: {
    flexDirection: 'row'
  },
  agentCard: {
    width: 200,
    backgroundColor: IDE.bg,
    borderRadius: 8,
    padding: 12,
    marginRight: 12,
    borderLeftWidth: 3
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8
  },
  agentName: {
    fontSize: 14,
    fontWeight: '600',
    color: IDE.text
  },
  cardStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8
  },
  cardTask: {
    marginTop: 4
  },
  cardTaskText: {
    fontSize: 12,
    color: IDE.text,
    lineHeight: 16
  },
  cardResult: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8
  },
  resultText: {
    fontSize: 12,
    color: IDE.primary
  },
  cardError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8
  },
  errorText: {
    fontSize: 12,
    color: '#EF4444'
  },
  deployButton: {
    width: 150,
    height: 120,
    backgroundColor: IDE.surface,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: IDE.primary,
    borderStyle: 'dashed'
  },
  deployText: {
    color: IDE.primary,
    fontSize: 13,
    fontWeight: '600'
  },
  coordinationSection: {
    backgroundColor: IDE.surface,
    borderRadius: 12,
    padding: 16
  },
  coordinationContent: {
    minHeight: 100,
    justifyContent: 'center',
    alignItems: 'center'
  },
  coordinationPlaceholder: {
    color: IDE.muted,
    fontSize: 14,
    textAlign: 'center'
  },
  dialogOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999
  },
  dialog: {
    width: '90%',
    maxWidth: 500,
    backgroundColor: IDE.surface,
    borderRadius: 16,
    overflow: 'hidden'
  },
  dialogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border
  },
  dialogTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: IDE.text
  },
  dialogContent: {
    padding: 16,
    gap: 12
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  infoText: {
    fontSize: 14,
    color: IDE.text
  },
  argsContainer: {
    gap: 8
  },
  argsLabel: {
    fontSize: 12,
    color: IDE.muted,
    fontWeight: '600'
  },
  argsScroll: {
    maxHeight: 150,
    backgroundColor: IDE.bg,
    borderRadius: 8,
    padding: 8
  },
  argItem: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4
  },
  argKey: {
    fontSize: 12,
    color: IDE.primary,
    fontWeight: '600',
    width: 100
  },
  argValue: {
    fontSize: 12,
    color: IDE.text,
    flex: 1
  },
  riskBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 8
  },
  riskText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600'
  },
  dialogActions: {
    flexDirection: 'row',
    padding: 16,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: IDE.border
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 8
  },
  approveButton: {
    backgroundColor: '#10B981'
  },
  rejectButton: {
    backgroundColor: '#EF4444'
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600'
  },
  dialogSecondaryActions: {
    flexDirection: 'row',
    padding: 16,
    paddingTop: 0,
    gap: 12,
    justifyContent: 'center'
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 16
  },
  secondaryButtonText: {
    color: IDE.primary,
    fontSize: 13,
    fontWeight: '500'
  },
  memoSection: {
    backgroundColor: IDE.surface,
    borderRadius: 12,
    padding: 16
  },
  memoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  memoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  memoTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: IDE.text
  },
  createButton: {
    width: 36,
    height: 36,
    backgroundColor: IDE.primary,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center'
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: IDE.bg,
    borderRadius: 8,
    paddingHorizontal: 12,
    marginBottom: 16,
    gap: 8
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: IDE.text,
    paddingVertical: 8
  },
  memoGroup: {
    marginBottom: 16
  },
  memoGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8
  },
  memoGroupTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: IDE.text
  },
  memoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: IDE.bg,
    borderRadius: 8,
    marginBottom: 6
  },
  memoItemTitle: {
    flex: 1,
    fontSize: 13,
    color: IDE.text
  },
  memoItemDate: {
    fontSize: 11,
    color: IDE.muted
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    gap: 12
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    color: IDE.text
  },
  emptySubtext: {
    fontSize: 13,
    color: IDE.muted,
    textAlign: 'center'
  }
});

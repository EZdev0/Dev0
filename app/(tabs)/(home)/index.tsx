import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, Modal, FlatList, ActivityIndicator, Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import Head from 'expo-router/head';
import * as Clipboard from 'expo-clipboard';
import {
  Plus, FolderOpen, Search, X, FilePlus, FolderPlus,
  Download, FileJson, FileText, FolderArchive, CheckCircle, GitBranch, RotateCcw, Trash2, Sparkles,
} from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { PRODUCT_NAME, AGENT_NAME } from '@/constants/branding';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useProject } from '@/providers/ProjectProvider';
import { useApp } from '@/providers/AppProvider';
import { FileNode, PROJECT_TYPES } from '@/types';
import SponsorBanner from '@/components/SponsorBanner';
import LegalFooterLinks from '@/components/LegalFooterLinks';
import FileTreeItem from '@/components/FileTreeItem';
import { SynapseGraphView } from '@/components/SynapseGraphView';
import { discoverYamlSkills } from '@/utils/skill-loader';
import { isBinaryFile } from '@/utils/file-icons';
import { exportProjectAsZip, exportProjectAsText, exportProjectAsJson, countProjectFiles } from '@/utils/download';
import {
  GitRestorePoint,
  createRestorePoint,
  listRestorePoints,
  deleteRestorePoint,
  formatGitStatusReport,
} from '@/utils/git-restore';

export default function ProjectsScreen() {
  const router = useRouter();
  const { isCompactLandscape, isTwoColumnLayout, pagePadding } = useBreakpoint();
  const {
    projects, currentProject, files, selectProject, createProject, deleteProject,
    restoreProjectFiles, deleteFile, createFile, createDirectory, renameFile,
  } = useProject();
  const {
    memos,
    addMemo,
    deleteMemo,
    skillEnabledOverrides,
    skillTriggerOverrides,
    uploadedSkillFiles,
    setShowTutorialModal,
    setShowMasterConceptModal,
  } = useApp();
  const [viewMode] = useState<'synapse' | 'tree'>('tree');

  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [showNewProject, setShowNewProject] = useState<boolean>(false);
  const [newProjectName, setNewProjectName] = useState<string>('');
  const [newProjectType, setNewProjectType] = useState<string>('web');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showSearch, setShowSearch] = useState<boolean>(false);
  const [showNewFileModal, setShowNewFileModal] = useState<boolean>(false);
  const [newFileName, setNewFileName] = useState<string>('');
  const [newFileIsDir, setNewFileIsDir] = useState<boolean>(false);
  const [newFileBasePath, setNewFileBasePath] = useState<string>('');
  const [newFileContent, setNewFileContent] = useState<string>('');
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [fileActionTarget, setFileActionTarget] = useState<{ node: FileNode; path: string } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ node: FileNode; path: string; newName: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'file' | 'project'; idOrPath: string; name: string } | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<{ title: string; message: string } | null>(null);

  // Built-in Dual Git & Restore Points State
  const [showGitModal, setShowGitModal] = useState<boolean>(false);
  const [restorePoints, setRestorePoints] = useState<GitRestorePoint[]>([]);
  const [commitLabelInput, setCommitLabelInput] = useState<string>('');
  const [isGitBusy, setIsGitBusy] = useState<boolean>(false);

  const refreshRestorePoints = useCallback(async () => {
    if (!currentProject) {
      setRestorePoints([]);
      return;
    }
    const pts = await listRestorePoints(currentProject.id);
    setRestorePoints(pts);
  }, [currentProject]);

  useEffect(() => {
    refreshRestorePoints();
  }, [refreshRestorePoints]);

  const handleOpenGitModal = useCallback(async () => {
    await refreshRestorePoints();
    setShowGitModal(true);
  }, [refreshRestorePoints]);

  const handleCreateManualRestorePoint = useCallback(async () => {
    if (!currentProject) return;
    setIsGitBusy(true);
    try {
      await createRestorePoint({
        projectId: currentProject.id,
        label: commitLabelInput.trim() || 'Manual user restore point',
        filesTree: currentProject.files,
        author: 'user',
      });
      setCommitLabelInput('');
      await refreshRestorePoints();
    } finally {
      setIsGitBusy(false);
    }
  }, [currentProject, commitLabelInput, refreshRestorePoints]);

  const handleRollbackRestorePoint = useCallback(
    async (rp: GitRestorePoint) => {
      if (!currentProject) return;
      setIsGitBusy(true);
      try {
        await createRestorePoint({
          projectId: currentProject.id,
          label: `Auto-backup before rollback to ${rp.commitHash}`,
          filesTree: currentProject.files,
          author: 'auto',
        });
        restoreProjectFiles(rp.filesTree);
        await refreshRestorePoints();
        setNoticeMessage({
          title: 'Project Restored',
          message: `Rolled back to "${rp.label}" (${rp.commitHash}, ${rp.fileCount} files).`,
        });
      } finally {
        setIsGitBusy(false);
      }
    },
    [currentProject, restoreProjectFiles, refreshRestorePoints],
  );

  const handleDeleteRestorePointItem = useCallback(
    async (rpId: string) => {
      if (!currentProject) return;
      await deleteRestorePoint(currentProject.id, rpId);
      await refreshRestorePoints();
    },
    [currentProject, refreshRestorePoints],
  );

  const toggleDir = useCallback((node: FileNode) => {
    setExpandedDirs(prev => {
      const next = new Set(prev);
      if (next.has(node.id)) {
        next.delete(node.id);
      } else {
        next.add(node.id);
      }
      return next;
    });
  }, []);

  const openFile = useCallback((node: FileNode, path: string) => {
    if (isBinaryFile(node.name)) {
      setNoticeMessage({ title: 'Binary File', message: 'This file cannot be opened in the text editor.' });
      return;
    }
    setActiveFile(path);
    router.push({ pathname: '/editor' as any, params: { path } });
  }, [router]);

  const openNewFileModal = useCallback((basePath: string, isDir: boolean) => {
    setNewFileBasePath(basePath);
    setNewFileIsDir(isDir);
    setNewFileName('');
    setNewFileContent('');
    setShowNewFileModal(true);
  }, []);

  const handleCreateNewFile = useCallback(() => {
    if (!newFileName.trim()) {
      setNoticeMessage({ title: 'Error', message: 'Please enter a valid file or folder name.' });
      return;
    }
    const fullPath = newFileBasePath
      ? newFileBasePath + '/' + newFileName.trim()
      : newFileName.trim();

    if (newFileIsDir) {
      createDirectory(fullPath);
      console.log('[Projects] Directory created:', fullPath);
    } else {
      createFile(fullPath, newFileContent);
      console.log('[Projects] File created:', fullPath);
    }
    setShowNewFileModal(false);
    setNewFileName('');
    setNewFileContent('');
  }, [newFileName, newFileBasePath, newFileIsDir, newFileContent, createFile, createDirectory]);

  const handleLongPress = useCallback((node: FileNode, path: string) => {
    setFileActionTarget({ node, path });
  }, []);

  const handleConfirmRename = useCallback(() => {
    if (!renameTarget || !renameTarget.newName.trim()) return;
    const parts = renameTarget.path.split('/');
    parts[parts.length - 1] = renameTarget.newName.trim();
    renameFile(renameTarget.path, parts.join('/'));
    setRenameTarget(null);
  }, [renameTarget, renameFile]);

  const handleConfirmDelete = useCallback(() => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'project') {
      deleteProject(deleteTarget.idOrPath);
    } else {
      deleteFile(deleteTarget.idOrPath);
      if (activeFile === deleteTarget.idOrPath) {
        setActiveFile(null);
      }
    }
    setDeleteTarget(null);
  }, [deleteTarget, deleteProject, deleteFile, activeFile]);

  const handleExport = useCallback(async (format: 'zip' | 'text' | 'json') => {
    if (!currentProject) return;
    setIsExporting(true);
    try {
      let success = false;
      if (format === 'zip') {
        success = await exportProjectAsZip(currentProject);
      } else if (format === 'json') {
        success = await exportProjectAsJson(currentProject);
      } else {
        success = await exportProjectAsText(currentProject);
      }
      if (success) {
        console.log('[Projects] Export successful:', format);
        setShowExportModal(false);
      } else {
        setShowExportModal(false);
        setNoticeMessage({
          title: 'Export Unavailable',
          message:
            format === 'zip'
              ? 'This project has no files to export yet. Create at least one file before downloading a ZIP archive.'
              : 'Export could not be completed. Please try again.',
        });
      }
    } catch (e) {
      console.log('[Projects] Export error:', e);
      setNoticeMessage({ title: 'Export Error', message: 'An error occurred during export.' });
    } finally {
      setIsExporting(false);
    }
  }, [currentProject]);

  const projectStats = useMemo(() => {
    if (!currentProject) return null;
    return countProjectFiles(currentProject.files);
  }, [currentProject]);

  const handleCreateProject = useCallback(() => {
    if (!newProjectName.trim()) {
      setNoticeMessage({ title: 'Error', message: 'Please enter a project name.' });
      return;
    }
    createProject(newProjectName.trim(), newProjectType);
    setNewProjectName('');
    setShowNewProject(false);
  }, [newProjectName, newProjectType, createProject]);

  const handleQuickStartTemplate = useCallback(
    (template: 'blank' | 'react-starter' | 'import-zip') => {
      if (template === 'blank') {
        createProject(newProjectName.trim() || 'Blank Sandbox', 'empty');
        setNewProjectName('');
        setShowNewProject(false);
        return;
      }
      if (template === 'react-starter') {
        createProject(newProjectName.trim() || 'React Starter App', 'react-starter');
        setNewProjectName('');
        setShowNewProject(false);
        return;
      }
      setShowNewProject(false);
      router.push('/(tabs)/chat' as any);
    },
    [createProject, newProjectName, router],
  );

  const flattenTree = useCallback((nodes: FileNode[], depth: number, basePath: string): { node: FileNode; depth: number; path: string }[] => {
    const result: { node: FileNode; depth: number; path: string }[] = [];
    if (!nodes) return result;
    const sorted = [...nodes].sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (const node of sorted) {
      const path = basePath ? basePath + '/' + node.name : node.name;
      result.push({ node, depth, path });
      if (node.type === 'directory' && expandedDirs.has(node.id) && node.children) {
        result.push(...flattenTree(node.children, depth + 1, path));
      }
    }
    return result;
  }, [expandedDirs]);

  const flatFiles = useMemo(() => flattenTree(files, 0, ''), [files, flattenTree]);

  const filteredFiles = useMemo(() => {
    if (!searchQuery.trim()) return flatFiles;
    const q = searchQuery.toLowerCase();
    return flatFiles.filter(f => f.node.name.toLowerCase().includes(q));
  }, [flatFiles, searchQuery]);

  const discoveredSkills = useMemo(
    () =>
      discoverYamlSkills(
        currentProject?.files || [],
        skillEnabledOverrides,
        uploadedSkillFiles,
        skillTriggerOverrides,
      ),
    [currentProject?.files, uploadedSkillFiles, skillEnabledOverrides, skillTriggerOverrides],
  );

  if (projects.length === 0) {
    return (
      <View style={styles.container}>
        <Head>
          <title>Projects · {PRODUCT_NAME}</title>
          <meta
            name="description"
            content="Build and understand code with AI in EZdev — sandboxed projects, Synapse Graph, and automatic Restore Points."
          />
        </Head>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[
            styles.emptyStateScrollContent,
            { paddingHorizontal: pagePadding },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={[
              styles.emptyStateBody,
              {
                maxWidth: 760,
                width: '100%',
                alignSelf: 'center',
                paddingHorizontal: 0,
                paddingTop: isCompactLandscape ? 10 : 20,
                paddingBottom: isCompactLandscape ? 14 : 24,
              },
            ]}
          >
            <View
              style={[
                styles.emptyStateIconBox,
                isCompactLandscape && { width: 50, height: 50, borderRadius: 14, marginBottom: 10 },
              ]}
            >
              <FolderOpen size={isCompactLandscape ? 24 : 36} color={IDE.primary} />
            </View>
            <Text
              style={[
                styles.emptyStateTitle,
                isCompactLandscape && { fontSize: 18, marginBottom: 4 },
              ]}
            >
              Build and understand code with AI
            </Text>
            <Text
              style={[
                styles.emptyStateDescription,
                { maxWidth: 560 },
                isCompactLandscape && { fontSize: 12, lineHeight: 18, marginBottom: 12 },
              ]}
            >
              Launch a sandboxed project, inspect code dependencies in the interactive Synapse Graph,
              and collaborate safely with {AGENT_NAME} backed by automatic Restore Points.
            </Text>
            <View
              style={[
                styles.emptyStateActions,
                (isTwoColumnLayout || isCompactLandscape) && {
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  maxWidth: 720,
                },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.emptyPrimaryBtn,
                  (isTwoColumnLayout || isCompactLandscape) && { width: 'auto', paddingHorizontal: 18 },
                ]}
                onPress={() => setShowNewProject(true)}
                accessibilityRole="button"
                accessibilityLabel="Create First Project"
                activeOpacity={0.8}
              >
                <Plus size={16} color="#fff" />
                <Text style={styles.emptyPrimaryBtnText}>Create First Project</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.emptySecondaryBtn,
                  (isTwoColumnLayout || isCompactLandscape) && { width: 'auto', paddingHorizontal: 16 },
                ]}
                onPress={() => router.push('/(tabs)/tools?tab=graph' as any)}
                accessibilityRole="button"
                accessibilityLabel="Explore Synapse Graph"
                activeOpacity={0.8}
              >
                <GitBranch size={15} color={IDE.accent} />
                <Text style={styles.emptySecondaryBtnText}>Explore Synapse Graph</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.emptyTertiaryBtn,
                  (isTwoColumnLayout || isCompactLandscape) && { width: 'auto', paddingHorizontal: 16 },
                ]}
                onPress={() => setShowTutorialModal(true)}
                accessibilityRole="button"
                accessibilityLabel="Watch 2-Minute Tutorial"
                activeOpacity={0.8}
              >
                <FileText size={15} color={IDE.accent} />
                <Text style={styles.emptyTertiaryBtnText}>Watch 2-Minute Tutorial</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={{ maxWidth: 760, width: '100%', alignSelf: 'center' }}>
            <SponsorBanner style={{ marginTop: isCompactLandscape ? 8 : 18, marginBottom: 4 }} />
            <LegalFooterLinks showVersion />
          </View>
        </ScrollView>

        <NewProjectModal
          visible={showNewProject}
          name={newProjectName}
          type={newProjectType}
          onChangeName={setNewProjectName}
          onChangeType={setNewProjectType}
          onCreate={handleCreateProject}
          onQuickStart={handleQuickStartTemplate}
          onClose={() => setShowNewProject(false)}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Head>
        <title>{currentProject ? `${currentProject.name} · ${PRODUCT_NAME}` : `Projects · ${PRODUCT_NAME}`}</title>
        <meta
          name="description"
          content="Browse project files, restore checkpoints, and inspect the Synapse Code Graph in EZdev."
        />
      </Head>
      <View style={styles.projectHeader}>
        <ScrollView horizontal showsHorizontalScrollIndicator={Platform.OS === 'web'} style={styles.projectTabs}>
          {projects.map(p => (
            <View
              key={p.id}
              style={[
                styles.projectTab,
                currentProject?.id === p.id && styles.activeProjectTab,
                { flexDirection: 'row', alignItems: 'center', gap: 6 },
              ]}
            >
              <TouchableOpacity
                onPress={() => selectProject(p.id)}
                onLongPress={() => {
                  setDeleteTarget({ type: 'project', idOrPath: p.id, name: p.name });
                }}
                activeOpacity={0.7}
              >
                <Text style={[styles.projectTabText, currentProject?.id === p.id && styles.activeProjectTabText]}>
                  {p.name}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setDeleteTarget({ type: 'project', idOrPath: p.id, name: p.name })}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={`Delete project ${p.name}`}
              >
                <Trash2 size={12} color={currentProject?.id === p.id ? IDE.danger : IDE.muted} />
              </TouchableOpacity>
            </View>
          ))}
          <TouchableOpacity
            style={styles.addProjectBtn}
            onPress={() => setShowNewProject(true)}
            activeOpacity={0.7}
          >
            <Plus size={16} color={IDE.primary} />
          </TouchableOpacity>
        </ScrollView>

        <TouchableOpacity
          style={styles.searchToggle}
          onPress={() => setShowSearch(p => !p)}
          activeOpacity={0.7}
        >
          <Search size={18} color={IDE.muted} />
        </TouchableOpacity>
      </View>

      {showSearch ? (
        <View style={styles.searchBar}>
          <Search size={14} color={IDE.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search file..."
            placeholderTextColor={IDE.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoFocus
          />
          {searchQuery.length > 0 ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={14} color={IDE.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <View style={styles.actionBarWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.actionBar}
        >
          <TouchableOpacity
            style={styles.actionBarBtn}
            onPress={() => openNewFileModal('', false)}
            activeOpacity={0.7}
          >
            <FilePlus size={15} color={IDE.accent} />
            <Text style={styles.actionBarBtnText}>File</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBarBtn}
            onPress={() => openNewFileModal('', true)}
            activeOpacity={0.7}
          >
            <FolderPlus size={15} color={IDE.primary} />
            <Text style={styles.actionBarBtnText}>Folder</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBarBtn}
            onPress={handleOpenGitModal}
            activeOpacity={0.7}
          >
            <GitBranch size={15} color={IDE.accent} />
            <Text style={[styles.actionBarBtnText, { color: IDE.accent }]}>
              Git ({restorePoints.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBarBtn}
            onPress={() => router.push('/(tabs)/tools?tab=graph' as any)}
            activeOpacity={0.7}
          >
            <FolderArchive size={14} color={IDE.primary} />
            <Text style={[styles.actionBarBtnText, { color: IDE.primary }]}>
              Synapse Graph
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBarBtn}
            onPress={() => setShowMasterConceptModal(true)}
            activeOpacity={0.7}
          >
            <FileText size={14} color={IDE.primary} />
            <Text style={[styles.actionBarBtnText, { color: IDE.primary }]}>Concept</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBarBtn}
            onPress={() => setShowTutorialModal(true)}
            activeOpacity={0.7}
          >
            <FileText size={14} color={IDE.textSecondary} />
            <Text style={styles.actionBarBtnText}>Tutorial</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBarBtn, styles.exportBtn]}
            onPress={() => setShowExportModal(true)}
            activeOpacity={0.7}
          >
            <Download size={15} color={IDE.warning} />
            <Text style={[styles.actionBarBtnText, { color: IDE.warning }]}>Export</Text>
          </TouchableOpacity>
          {Boolean(currentProject) ? (
            <TouchableOpacity
              style={styles.actionBarBtn}
              onPress={() =>
                setDeleteTarget({
                  type: 'project',
                  idOrPath: currentProject!.id,
                  name: currentProject!.name,
                })
              }
              activeOpacity={0.7}
            >
              <Trash2 size={14} color={IDE.danger} />
              <Text style={[styles.actionBarBtnText, { color: IDE.danger }]}>Delete Project</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>

      <SponsorBanner style={{ marginHorizontal: 16, marginTop: 12, marginBottom: 0 }} />
      {viewMode === 'synapse' ? (
        <SynapseGraphView
          project={currentProject}
          projects={projects}
          memos={memos}
          skills={discoveredSkills}
          onSelectProject={selectProject}
          onOpenCreateProject={() => setShowNewProject(true)}
          onOpenFileInEditor={(filePath) => {
            setActiveFile(filePath);
            router.push({ pathname: '/editor' as any, params: { path: filePath } });
          }}
          onAddLinkedMemo={addMemo}
          onDeleteMemo={deleteMemo}
          onOpenGitRestore={handleOpenGitModal}
        />
      ) : (
        <FlatList
          data={filteredFiles}
          keyExtractor={(item) => item.node.id + '_' + item.path}
          renderItem={({ item }) => (
            <FileTreeItem
              node={item.node}
              depth={item.depth}
              expanded={expandedDirs.has(item.node.id)}
              isActive={activeFile === item.path}
              onPress={(n) => {
                if (n.type === 'directory') {
                  toggleDir(n);
                } else {
                  openFile(n, item.path);
                }
              }}
              onToggle={toggleDir}
              onLongPress={(n) => handleLongPress(n, item.path)}
            />
          )}
          style={styles.fileList}
          contentContainerStyle={styles.fileListContent}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <View style={styles.emptyList}>
              <Text style={styles.emptyListText}>Project is empty. Create files or folders.</Text>
            </View>
          }
          ListFooterComponent={<LegalFooterLinks />}
        />
      )}

      <View style={styles.statusBar}>
        <Text style={styles.statusText}>
          {currentProject?.projectType || 'custom'} • {projectStats ? `${projectStats.files} files, ${projectStats.dirs} folders` : `${files.length} items`}
        </Text>
        {projectStats && (
          <Text style={styles.statusText}>
            {projectStats.totalChars > 1024 ? Math.round(projectStats.totalChars / 1024) + ' KB' : projectStats.totalChars + ' B'}
          </Text>
        )}
      </View>

      {/* Built-in Dual Git & Restore Points Modal */}
      <Modal visible={showGitModal} transparent animationType="fade" onRequestClose={() => setShowGitModal(false)}>
        <View style={modalStyles.overlay}>
          <View style={[modalStyles.container, { maxWidth: 520, maxHeight: '85%' }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <GitBranch size={18} color={IDE.accent} />
                <Text style={[modalStyles.title, { marginBottom: 0 }]}>
                  Built-in Git & Restore Points
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowGitModal(false)}>
                <X size={18} color={IDE.muted} />
              </TouchableOpacity>
            </View>

            <Text style={{ fontSize: 11, color: IDE.muted, marginBottom: 10, lineHeight: 16 }}>
              Dual Git Engine: Creates instant browser snapshots AND syncs commits to the Docker sandbox when available. Both you and Dev0 (via git_create_restore_point / git_restore_point) can save and roll back restore points.
            </Text>

            {currentProject && (
              <View style={{ backgroundColor: IDE.bg, borderRadius: 8, padding: 10, borderWidth: 1, borderColor: IDE.border, marginBottom: 10 }}>
                <Text style={{ fontSize: 11, color: IDE.textSecondary, fontFamily: 'monospace' }}>
                  {formatGitStatusReport(currentProject.files, restorePoints[0] || null)}
                </Text>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <TextInput
                style={[modalStyles.input, { flex: 1, paddingVertical: 8, fontSize: 12 }]}
                placeholder="Commit message / Restore point label..."
                placeholderTextColor={IDE.muted}
                value={commitLabelInput}
                onChangeText={setCommitLabelInput}
              />
              <TouchableOpacity
                onPress={handleCreateManualRestorePoint}
                disabled={isGitBusy}
                style={[modalStyles.createBtn, { justifyContent: 'center', backgroundColor: IDE.accent }]}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#000' }}>
                  + Commit Snapshot
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 280 }}>
              {restorePoints.length === 0 ? (
                <Text style={{ fontSize: 12, color: IDE.muted, textAlign: 'center', paddingVertical: 20 }}>
                  No restore points saved yet. Click &quot;+ Commit Snapshot&quot; above to create one.
                </Text>
              ) : (
                restorePoints.map((rp) => (
                  <View
                    key={rp.id}
                    style={{
                      backgroundColor: IDE.bg,
                      borderRadius: 8,
                      padding: 10,
                      marginBottom: 8,
                      borderWidth: 1,
                      borderColor: IDE.border,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: IDE.text }}>
                        {rp.label}
                      </Text>
                      <Text style={{ fontSize: 10, color: IDE.primary, fontFamily: 'monospace', marginTop: 2 }}>
                        #{rp.commitHash} • {rp.author.toUpperCase()} • {rp.fileCount} files • {new Date(rp.timestamp).toLocaleString()}
                      </Text>
                      <Text style={{ fontSize: 10, color: IDE.muted, marginTop: 2 }}>
                        Diff: +{rp.diffSummary.added.length} added, ~{rp.diffSummary.modified.length} modified, -{rp.diffSummary.deleted.length} deleted
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => handleRollbackRestorePoint(rp)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 6,
                          backgroundColor: IDE.primary,
                        }}
                      >
                        <RotateCcw size={12} color="#fff" />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>
                          Restore
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleDeleteRestorePointItem(rp.id)}
                        style={{
                          padding: 6,
                          borderRadius: 6,
                          backgroundColor: IDE.danger + '20',
                        }}
                      >
                        <Trash2 size={13} color={IDE.danger} />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>

            <View style={modalStyles.actions}>
              <TouchableOpacity onPress={() => setShowGitModal(false)} style={modalStyles.cancelBtn}>
                <Text style={modalStyles.cancelText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <NewProjectModal
        visible={showNewProject}
        name={newProjectName}
        type={newProjectType}
        onChangeName={setNewProjectName}
        onChangeType={setNewProjectType}
        onCreate={handleCreateProject}
        onQuickStart={handleQuickStartTemplate}
        onClose={() => setShowNewProject(false)}
      />

      <NewFileModal
        visible={showNewFileModal}
        name={newFileName}
        isDir={newFileIsDir}
        basePath={newFileBasePath}
        content={newFileContent}
        onChangeName={setNewFileName}
        onChangeContent={setNewFileContent}
        onCreate={handleCreateNewFile}
        onClose={() => setShowNewFileModal(false)}
      />

      <ExportModal
        visible={showExportModal}
        projectName={currentProject?.name ?? ''}
        stats={projectStats}
        isExporting={isExporting}
        onExport={handleExport}
        onClose={() => setShowExportModal(false)}
      />

      {/* Cross-Platform File/Folder Context Menu Modal */}
      <Modal visible={!!fileActionTarget} transparent animationType="fade">
        <View style={modalStyles.overlay}>
          <View style={modalStyles.container}>
            <Text style={modalStyles.title}>{fileActionTarget?.node.name}</Text>
            <Text style={{ fontSize: 12, color: IDE.muted, marginBottom: 14, fontFamily: 'monospace' }}>
              {fileActionTarget?.node.type === 'directory' ? 'Folder: ' : 'File: '}{fileActionTarget?.path}
            </Text>

            {fileActionTarget?.node.type === 'directory' && (
              <>
                <TouchableOpacity
                  style={exportStyles.formatOption}
                  onPress={() => {
                    const targetPath = fileActionTarget.path;
                    setFileActionTarget(null);
                    openNewFileModal(targetPath, false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={exportStyles.formatTitle}>📄 New file here</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={exportStyles.formatOption}
                  onPress={() => {
                    const targetPath = fileActionTarget.path;
                    setFileActionTarget(null);
                    openNewFileModal(targetPath, true);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={exportStyles.formatTitle}>📁 New folder here</Text>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              style={exportStyles.formatOption}
              onPress={async () => {
                if (fileActionTarget) {
                  try {
                    await Clipboard.setStringAsync(fileActionTarget.path);
                  } catch (e) {
                    console.log('[Projects] Copy path error:', e);
                  }
                }
                setFileActionTarget(null);
              }}
              activeOpacity={0.7}
            >
              <Text style={exportStyles.formatTitle}>📋 Copy path</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={exportStyles.formatOption}
              onPress={() => {
                if (fileActionTarget) {
                  setRenameTarget({
                    node: fileActionTarget.node,
                    path: fileActionTarget.path,
                    newName: fileActionTarget.node.name,
                  });
                }
                setFileActionTarget(null);
              }}
              activeOpacity={0.7}
            >
              <Text style={exportStyles.formatTitle}>✏️ Rename</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[exportStyles.formatOption, { borderColor: IDE.danger + '40' }]}
              onPress={() => {
                if (fileActionTarget) {
                  setDeleteTarget({
                    type: 'file',
                    idOrPath: fileActionTarget.path,
                    name: fileActionTarget.node.name,
                  });
                }
                setFileActionTarget(null);
              }}
              activeOpacity={0.7}
            >
              <Text style={[exportStyles.formatTitle, { color: IDE.danger }]}>🗑️ Delete</Text>
            </TouchableOpacity>

            <View style={modalStyles.actions}>
              <TouchableOpacity onPress={() => setFileActionTarget(null)} style={modalStyles.cancelBtn}>
                <Text style={modalStyles.cancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Cross-Platform Rename Modal */}
      <Modal visible={!!renameTarget} transparent animationType="fade">
        <View style={modalStyles.overlay}>
          <View style={modalStyles.container}>
            <Text style={modalStyles.title}>Rename</Text>
            <Text style={modalStyles.label}>New name</Text>
            <TextInput
              style={modalStyles.input}
              value={renameTarget?.newName ?? ''}
              onChangeText={(text) => setRenameTarget(prev => prev ? { ...prev, newName: text } : null)}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={handleConfirmRename}
            />
            <View style={modalStyles.actions}>
              <TouchableOpacity onPress={() => setRenameTarget(null)} style={modalStyles.cancelBtn}>
                <Text style={modalStyles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleConfirmRename} style={modalStyles.createBtn}>
                <Text style={modalStyles.createText}>Rename</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Cross-Platform Delete Confirmation Modal */}
      <Modal visible={!!deleteTarget} transparent animationType="fade">
        <View style={modalStyles.overlay}>
          <View style={modalStyles.container}>
            <Text style={modalStyles.title}>
              {deleteTarget?.type === 'project' ? 'Delete Project' : 'Delete'}
            </Text>
            <Text style={{ fontSize: 14, color: IDE.textSecondary, lineHeight: 20, marginBottom: 8 }}>
              Really delete "{deleteTarget?.name}"?
            </Text>
            <View style={modalStyles.actions}>
              <TouchableOpacity onPress={() => setDeleteTarget(null)} style={modalStyles.cancelBtn}>
                <Text style={modalStyles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmDelete}
                style={[modalStyles.createBtn, { backgroundColor: IDE.danger }]}
              >
                <Text style={modalStyles.createText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Cross-Platform Notice Modal */}
      <Modal visible={!!noticeMessage} transparent animationType="fade">
        <View style={modalStyles.overlay}>
          <View style={modalStyles.container}>
            <Text style={modalStyles.title}>{noticeMessage?.title}</Text>
            <Text style={{ fontSize: 14, color: IDE.textSecondary, lineHeight: 20 }}>
              {noticeMessage?.message}
            </Text>
            <View style={modalStyles.actions}>
              <TouchableOpacity onPress={() => setNoticeMessage(null)} style={modalStyles.createBtn}>
                <Text style={modalStyles.createText}>OK</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function NewProjectModal({
  visible,
  name,
  type,
  onChangeName,
  onChangeType,
  onCreate,
  onQuickStart,
  onClose,
}: {
  visible: boolean;
  name: string;
  type: string;
  onChangeName: (v: string) => void;
  onChangeType: (v: string) => void;
  onCreate: () => void;
  onQuickStart?: (template: 'blank' | 'react-starter' | 'import-zip') => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={modalStyles.overlay}>
        <View style={modalStyles.container}>
          <Text style={modalStyles.title}>Create Project</Text>

          {onQuickStart && (
            <View style={{ marginBottom: 14, gap: 8 }}>
              <Text style={modalStyles.label}>Quick-Start Templates</Text>
              <View style={{ gap: 8 }}>
                <TouchableOpacity
                  onPress={() => onQuickStart('react-starter')}
                  accessibilityRole="button"
                  accessibilityLabel="Start React Starter App template"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    minHeight: 48,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: 10,
                    backgroundColor: IDE.primary + '1A',
                    borderWidth: 1,
                    borderColor: IDE.primary + '60',
                  }}
                  activeOpacity={0.8}
                >
                  <Sparkles size={16} color={IDE.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: IDE.text }}>
                      React Starter App (Recommended)
                    </Text>
                    <Text style={{ fontSize: 11, color: IDE.textSecondary }}>
                      Pre-populated TypeScript + React files ready for Synapse Graph
                    </Text>
                  </View>
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => onQuickStart('blank')}
                    accessibilityRole="button"
                    accessibilityLabel="Create Blank Sandbox"
                    style={{
                      flex: 1,
                      minHeight: 44,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 10,
                      backgroundColor: IDE.bg,
                      borderWidth: 1,
                      borderColor: IDE.border,
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: IDE.text }}>
                      Blank Sandbox
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onQuickStart('import-zip')}
                    accessibilityRole="button"
                    accessibilityLabel="Import ZIP in Chat Mode"
                    style={{
                      flex: 1,
                      minHeight: 44,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 10,
                      backgroundColor: IDE.bg,
                      borderWidth: 1,
                      borderColor: IDE.border,
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: IDE.text }}>
                      Import ZIP
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          <Text style={modalStyles.label}>Or custom project name</Text>
          <TextInput
            style={modalStyles.input}
            placeholder="MyProject"
            placeholderTextColor={IDE.muted}
            value={name}
            onChangeText={onChangeName}
          />

          <Text style={modalStyles.label}>Project type</Text>
          <View style={modalStyles.typeGrid}>
            {PROJECT_TYPES.map(pt => (
              <TouchableOpacity
                key={pt.id}
                style={[modalStyles.typeCard, type === pt.id && modalStyles.activeTypeCard]}
                onPress={() => onChangeType(pt.id)}
                activeOpacity={0.7}
              >
                <Text style={modalStyles.typeIcon}>{pt.icon}</Text>
                <Text style={[modalStyles.typeName, type === pt.id && modalStyles.activeTypeName]}>{pt.name}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={modalStyles.actions}>
            <TouchableOpacity onPress={onClose} style={modalStyles.cancelBtn}>
              <Text style={modalStyles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onCreate} style={modalStyles.createBtn}>
              <Text style={modalStyles.createText}>Create</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function NewFileModal({ visible, name, isDir, basePath, content, onChangeName, onChangeContent, onCreate, onClose }: {
  visible: boolean;
  name: string;
  isDir: boolean;
  basePath: string;
  content: string;
  onChangeName: (v: string) => void;
  onChangeContent: (v: string) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={modalStyles.overlay}>
        <View style={modalStyles.container}>
          <Text style={modalStyles.title}>
            {isDir ? '📁 New Folder' : '📄 New File'}
          </Text>

          {basePath ? (
            <View style={nfStyles.pathHint}>
              <Text style={nfStyles.pathHintText}>in: {basePath}/</Text>
            </View>
          ) : null}

          <Text style={modalStyles.label}>{isDir ? 'Folder name' : 'File name'}</Text>
          <TextInput
            style={modalStyles.input}
            placeholder={isDir ? 'new-folder' : 'file.kt'}
            placeholderTextColor={IDE.muted}
            value={name}
            onChangeText={onChangeName}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
          />

          {!isDir && (
            <>
              <Text style={modalStyles.label}>Content (optional)</Text>
              <TextInput
                style={[modalStyles.input, nfStyles.contentInput]}
                placeholder="// File content..."
                placeholderTextColor={IDE.muted}
                value={content}
                onChangeText={onChangeContent}
                multiline
                textAlignVertical="top"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </>
          )}

          <View style={modalStyles.actions}>
            <TouchableOpacity onPress={onClose} style={modalStyles.cancelBtn}>
              <Text style={modalStyles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onCreate} style={modalStyles.createBtn}>
              <Text style={modalStyles.createText}>Create</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ExportModal({ visible, projectName, stats, isExporting, onExport, onClose }: {
  visible: boolean;
  projectName: string;
  stats: { files: number; dirs: number; totalChars: number } | null;
  isExporting: boolean;
  onExport: (format: 'zip' | 'text' | 'json') => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={modalStyles.overlay}>
        <View style={modalStyles.container}>
          <Text style={modalStyles.title}>Export Project</Text>

          <View style={exportStyles.projectInfo}>
            <Download size={20} color={IDE.warning} />
            <View style={exportStyles.projectInfoText}>
              <Text style={exportStyles.projectName}>{projectName}</Text>
              {stats && (
                <Text style={exportStyles.projectStats}>
                  {stats.files} files · {stats.dirs} folders · {stats.totalChars > 1024 ? Math.round(stats.totalChars / 1024) + ' KB' : stats.totalChars + ' B'}
                </Text>
              )}
            </View>
          </View>

          <Text style={exportStyles.formatLabel}>Choose format</Text>

          <TouchableOpacity
            style={[exportStyles.formatOption, exportStyles.formatOptionPrimary]}
            onPress={() => onExport('zip')}
            disabled={isExporting}
            activeOpacity={0.7}
          >
            <View style={[exportStyles.formatIcon, { backgroundColor: IDE.warning + '20' }]}>
              <FolderArchive size={20} color={IDE.warning} />
            </View>
            <View style={exportStyles.formatInfo}>
              <View style={exportStyles.formatTitleRow}>
                <Text style={exportStyles.formatTitle}>ZIP Archive (.zip)</Text>
                <View style={exportStyles.recommendedBadge}>
                  <CheckCircle size={10} color={IDE.accent} />
                  <Text style={exportStyles.recommendedText}>Recommended</Text>
                </View>
              </View>
              <Text style={exportStyles.formatDesc}>
                Real folder structure with all files. Just unzip and go.
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={exportStyles.formatOption}
            onPress={() => onExport('json')}
            disabled={isExporting}
            activeOpacity={0.7}
          >
            <View style={[exportStyles.formatIcon, { backgroundColor: IDE.primary + '20' }]}>
              <FileJson size={18} color={IDE.primary} />
            </View>
            <View style={exportStyles.formatInfo}>
              <Text style={exportStyles.formatTitle}>JSON Export (.json)</Text>
              <Text style={exportStyles.formatDesc}>Machine readable format for re-importing.</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={exportStyles.formatOption}
            onPress={() => onExport('text')}
            disabled={isExporting}
            activeOpacity={0.7}
          >
            <View style={[exportStyles.formatIcon, { backgroundColor: IDE.accent + '20' }]}>
              <FileText size={18} color={IDE.accent} />
            </View>
            <View style={exportStyles.formatInfo}>
              <Text style={exportStyles.formatTitle}>Text Bundle (.txt)</Text>
              <Text style={exportStyles.formatDesc}>All files in one text file. Good for reading.</Text>
            </View>
          </TouchableOpacity>

          {isExporting && (
            <View style={exportStyles.loadingRow}>
              <ActivityIndicator size="small" color={IDE.primary} />
              <Text style={exportStyles.loadingText}>Exporting...</Text>
            </View>
          )}

          <View style={modalStyles.actions}>
            <TouchableOpacity onPress={onClose} style={modalStyles.cancelBtn} disabled={isExporting}>
              <Text style={modalStyles.cancelText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const exportStyles = StyleSheet.create({
  projectInfo: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    backgroundColor: IDE.warning + '10',
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: IDE.warning + '25',
  },
  projectInfoText: {
    flex: 1,
  },
  projectName: {
    fontSize: 15,
    fontWeight: '700' as const,
    color: IDE.text,
  },
  projectStats: {
    fontSize: 12,
    color: IDE.muted,
    marginTop: 2,
  },
  formatLabel: {
    fontSize: 11,
    fontWeight: '700' as const,
    color: IDE.muted,
    letterSpacing: 0.5,
    textTransform: 'uppercase' as const,
    marginBottom: 8,
  },
  formatOption: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    backgroundColor: IDE.bg,
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  formatOptionPrimary: {
    borderColor: IDE.warning + '50',
    backgroundColor: IDE.warning + '08',
  },
  formatTitleRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
  },
  recommendedBadge: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 3,
    backgroundColor: IDE.accent + '18',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  recommendedText: {
    fontSize: 9,
    fontWeight: '700' as const,
    color: IDE.accent,
    letterSpacing: 0.3,
  },
  formatIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  formatInfo: {
    flex: 1,
  },
  formatTitle: {
    fontSize: 14,
    fontWeight: '600' as const,
    color: IDE.text,
  },
  formatDesc: {
    fontSize: 11,
    color: IDE.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  loadingRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 8,
    paddingVertical: 10,
  },
  loadingText: {
    fontSize: 13,
    color: IDE.primary,
    fontWeight: '500' as const,
  },
});

const nfStyles = StyleSheet.create({
  pathHint: {
    backgroundColor: IDE.bg,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
  },
  pathHintText: {
    fontSize: 12,
    color: IDE.muted,
    fontFamily: 'monospace',
  },
  contentInput: {
    minHeight: 80,
    maxHeight: 160,
    fontFamily: 'monospace',
    fontSize: 13,
  },
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: IDE.bg,
  },
  emptyStateScrollContent: {
    flexGrow: 1,
    paddingBottom: 32,
  },
  emptyStateBody: {
    flexGrow: 1,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 24,
  },
  emptyStateIconBox: {
    width: 76,
    height: 76,
    borderRadius: 20,
    backgroundColor: IDE.primary + '16',
    borderWidth: 1,
    borderColor: IDE.primary + '45',
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    marginBottom: 16,
  },
  emptyStateTitle: {
    fontSize: 20,
    fontWeight: '800' as const,
    color: IDE.text,
    marginBottom: 8,
    textAlign: 'center' as const,
  },
  emptyStateDescription: {
    fontSize: 14,
    color: IDE.textSecondary,
    textAlign: 'center' as const,
    maxWidth: 420,
    lineHeight: 21,
    marginBottom: 22,
  },
  emptyStateActions: {
    width: '100%',
    maxWidth: 420,
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: 10,
    justifyContent: 'center' as const,
  },
  emptyPrimaryBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 8,
    minHeight: 46,
    backgroundColor: IDE.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  emptyPrimaryBtnText: {
    fontSize: 14,
    fontWeight: '700' as const,
    color: '#fff',
  },
  emptySecondaryBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 8,
    minHeight: 46,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 10,
  },
  emptySecondaryBtnText: {
    fontSize: 14,
    fontWeight: '600' as const,
    color: IDE.text,
  },
  emptyTertiaryBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 8,
    minHeight: 44,
    backgroundColor: IDE.accent + '18',
    borderWidth: 1,
    borderColor: IDE.accent + '50',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  emptyTertiaryBtnText: {
    fontSize: 13,
    fontWeight: '700' as const,
    color: IDE.accent,
  },
  emptyContainer: {
    flex: 1,
    backgroundColor: IDE.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600' as const,
    color: IDE.text,
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: 14,
    color: IDE.muted,
    textAlign: 'center' as const,
  },
  createButton: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    backgroundColor: IDE.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    minHeight: 44,
    borderRadius: 8,
    marginTop: 16,
  },
  createButtonText: {
    fontSize: 15,
    fontWeight: '600' as const,
    color: '#fff',
  },
  projectHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
    backgroundColor: IDE.surface,
  },
  projectTabs: {
    flex: 1,
    paddingHorizontal: 8,
  },
  projectTab: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center' as const,
    marginRight: 2,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeProjectTab: {
    borderBottomColor: IDE.primary,
  },
  projectTabText: {
    fontSize: 13,
    color: IDE.muted,
    fontWeight: '500' as const,
  },
  activeProjectTabText: {
    color: IDE.text,
    fontWeight: '600' as const,
  },
  addProjectBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  searchToggle: {
    padding: 10,
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  searchBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    backgroundColor: IDE.surface,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: IDE.text,
    padding: 0,
  },
  actionBarWrapper: {
    backgroundColor: IDE.surface,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
  },
  actionBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  actionBarBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: IDE.bg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  actionBarBtnText: {
    fontSize: 12,
    color: IDE.textSecondary,
    fontWeight: '600' as const,
  },
  actionBarSpacer: {
    flex: 1,
  },
  exportBtn: {
    borderColor: IDE.warning + '40',
    backgroundColor: IDE.warning + '08',
  },
  fileList: {
    flex: 1,
  },
  fileListContent: {
    paddingBottom: 20,
  },
  emptyList: {
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyListText: {
    fontSize: 13,
    color: IDE.muted,
    textAlign: 'center' as const,
  },
  statusBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: IDE.surface,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
  },
  statusText: {
    fontSize: 11,
    color: IDE.muted,
  },
});

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.76)',
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '88%',
    backgroundColor: IDE.surface,
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  title: {
    fontSize: 18,
    fontWeight: '700' as const,
    color: IDE.text,
    marginBottom: 14,
  },
  label: {
    fontSize: 12,
    fontWeight: '600' as const,
    color: IDE.muted,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.5,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    minHeight: 44,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: IDE.text,
  },
  typeGrid: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: 8,
    marginTop: 4,
  },
  typeCard: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: IDE.bg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  activeTypeCard: {
    borderColor: IDE.primary,
    backgroundColor: IDE.primary + '15',
  },
  typeIcon: {
    fontSize: 16,
  },
  typeName: {
    fontSize: 13,
    color: IDE.textSecondary,
    fontWeight: '500' as const,
  },
  activeTypeName: {
    color: IDE.primary,
  },
  actions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    gap: 10,
    marginTop: 20,
  },
  cancelBtn: {
    minHeight: 44,
    justifyContent: 'center' as const,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  cancelText: {
    fontSize: 14,
    color: IDE.muted,
    fontWeight: '600' as const,
  },
  createBtn: {
    minHeight: 44,
    justifyContent: 'center' as const,
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: IDE.primary,
    borderRadius: 8,
  },
  createText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '700' as const,
  },
});

/**
 * Yuna 主工作区壳
 * 组装 chrome 状态切片（useAppShellSlices）→ 注入 AppShellProviders → 渲染主工作区。
 * 窗口 surface（'agent' | 'editor'）通过 URL 查询参数读取，未指定时使用内嵌布局。
 */
import {
  Suspense,
  lazy,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
  type RefObject,
} from 'react';
import { message } from 'antd';
import type { editor as MonacoEditorNS } from 'monaco-editor';
// info 编码 CLI ACP 会话启动直连 nodeServer（T20；发送分流在 useStreamingChat）
import { axiosInstance } from '../../../config/setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';
// info ACP 启动超时按 CLI 握手预算派生的数据源（shared preset 单一来源）
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../shared/data/presets/codeCliTools';
import type { CodeCli } from '../../../../../../../shared/types/codeCli';

import { ChatMarkdown } from '../../../../../agent-chat/src/components/panel/ChatMarkdown';
import { type CfgApprovalDecision } from '../../../../../agent-chat/src/components/panel/CfgApprovalCard';
import { type ComposerAnchorSlot } from '../../../../../agent-chat/src/components/panel/ChatComposer';
import { ComposerLoopStatusBar } from '../../../../../agent-chat/src/components/panel/ComposerLoopStatusBar';
import { ComposerRetryStatusBar } from './panel/ComposerRetryStatusBar';
import { CleanseStatusCard } from './panel/CleanseStatusCard';
import { useThreadCost } from '../../../../../agent-chat/src/hooks/useThreadCost';
import { useLoopRunStatus } from '../../../../../agent-chat/src/hooks/loopRunStore';
import { useAutoRetryStatus } from '../../../../../agent-chat/src/hooks/autoRetryStore';
import { clearCleanseRunState, useCleanseRunStatus } from '../../../../../agent-chat/src/hooks/cleanseRunStore';
import { AgentSessionPanel } from '../../../../../agent-chat/src/components/panel/AgentSessionPanel';
import { useComposerSlashExtras } from '../../../../../agent-chat/src/components/panel/useComposerSlashExtras';
import { AppWorkspaceWelcome } from './shell/AppWorkspaceWelcome';
import { AgentAgentCenterColumn } from '../../../../../agent-chat/src/components/shell/AgentAgentCenterColumn';
import { AppProvider } from './shell/AppContext';
import { ComposerActionsProvider } from '../../../../../agent-chat/src/components/shell/ComposerActionsContext';
import { displayThreadTitle } from '../../../../../agent-chat/src/components/shell/threadRowUi';
import { runDesktopShellInit } from './shell/desktopShellInit';
import { TerminalWindowSurface } from './TerminalWindowSurface';
import { AgentBrowserWindowSurface } from './AgentBrowserWindowSurface';
import {
  DEFAULT_SHELL_LAYOUT_MODE_KEY,
  DEFAULT_SIDEBAR_LAYOUT_KEY,
  clampSidebarLayout,
  readSidebarLayout,
  readStoredShellLayoutModeFromKey,
  writeStoredShellLayoutMode,
  type ShellLayoutMode,
} from '../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import { readStartupWindowPreference } from '../../../../../agent-chat/src/utils/preferencesSettings';
import { dedupeToolPermissionRules } from '../../../../../agent-chat/src/utils/toolPermissionRules';
import { extractAssistantTextForDisplay } from '../../../../../agent-chat/src/utils/agentStructuredMessage';
import { usePluginSlotRegistrations } from '../../../../../agent-chat/src/extensions/usePluginSlotRegistrations';
import { createDshIdeSessionCatalog } from '../extensions/dshRuntime/sessions/dshSessionCatalog';
import { dshRetainedSessionService } from '../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshRetainedSessionService';
import { createDshSubagentCatalogProjection, DSH_OPEN_SUBAGENT_SESSION_EVENT, type DshSubagentAddress } from '../../../../../agent-chat/src/extensions/dshRuntime/dshSubagentProjection';
import { dshSessionStatusService } from '../extensions/dshRuntime/dshSessionStatusService';
import { syncIdePendingInteractions } from '../extensions/dshRuntime/dshUiSessionPendingService';
import { DshIdeSessionDriver } from '../extensions/dshRuntime/sessions/dshIdeSessionDriver';
import { getDshWorkspacesHostService } from '../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceHostAdapter';
import {
  publishDshWorkspaceNavigationSnapshot,
  registerDshWorkspaceNavigationHost,
} from '../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceNavigationBridge';
import { getDshSidebarRightService } from '../../../../../agent-chat/src/extensions/dshRuntime/dshSidebarRightService';
import {
  isLocalStoreHydrated,
  readLocal,
  writeLocal,
} from '../../../../../agent-chat/src/utils/localStore';
import { isEditorOpenEntryLayout } from '../utils/openEntryRouting';
import { revealWithTimeout } from '../utils/revealWithTimeout';
import { stripPlanFrontmatterForPreview } from '../../../../../agent-chat/src/utils/editorMarkdownView';
import { clearTabPendingReveal } from '../../../../../agent-chat/src/utils/pendingReveal';
import {
  AppShellProviders,
  useAppShellChromeCore,
  useAppShellChromeLayout,
  useAppShellChromeTheme,
  useAppShellWorkspace,
  useAppShellGitActions,
  useAppShellGitMeta,
  useAppShellGitFiles,
  useAppShellSettings,
} from '../../../../../agent-chat/src/components/shell/appShellContexts';
import { AppShellMenubar } from './shell/AppShellMenubar';
import { AppShellOverlays } from './shell/AppShellOverlays';
import { ArchiveSearchModal } from './archiveSearch/ArchiveSearchModal';
import { CloseDirtyConfirmDialog } from './editor/CloseDirtyConfirmDialog';
import { UntitledWorkspaceSaveDialog } from './shell/UntitledWorkspaceSaveDialog';
import { EditorTerminalFolderPickerModal } from './shell/EditorTerminalFolderPickerModal';
import type {
  ShellLeftRailGroupProps,
  ShellCenterRightGroupProps,
} from './shell/ShellWorkspaceColumns';
import { ShellWorkspaceGrid } from './shell/ShellWorkspaceGrid';
import { ThreadItem } from './shell/ThreadItem';
import { AgentSidebarThreadItem } from '../../../../../agent-chat/src/components/shell/AgentSidebarThreadItem';
import { useDshArchivedSessionIds } from '../hooks/useSessionArchiveState';
import { useSessionArchiveActions } from '../hooks/useSessionArchiveActions';
import {
  SessionArchiveUiProvider,
  type SessionArchiveUiContextValue,
} from '../contexts/SessionArchiveUiContext';
import { SessionArchiveConfirmModal } from './sessionArchive/SessionArchiveConfirmModal';
import { SessionArchiveNotice } from './sessionArchive/SessionArchiveNotice';
import {
  filterThreadRowsByArchive,
} from '../utils/sessionArchiveFilter';
import { useSessionArchiveFilter } from '../hooks/useSessionArchiveFilter';
import {
  isEditableSessionArchiveTarget,
  isSessionArchiveShortcut,
} from '../utils/sessionArchiveShortcut';
import {
  isAgentWorkspaceCollapsed,
  selectAgentSidebarThreadPaths,
} from './shell/agentSidebarWorkspaceList';
import {
  readStoredWorkspaceLauncher,
  type WorkspaceLauncherTool,
  workspaceLauncherLabel,
} from '../../../../../agent-chat/src/components/shell/workspaceLaunchers';
import { DevProfiler } from '../../../../../agent-chat/src/components/common/devProfiler';
import { MessagesScrollSync, UpdateReadyToast } from './AppMainWorkspace.parts';
import { CodiconFontGlobal } from '../../../../../agent-chat/src/styles/codiconFont';

const EditorMainPanel = lazy(async () => {
  // info 编辑器分包与扩展宿主引导并行下载：面板挂载由 editorMountAllowed 门禁把守
  // info（引导有 20s 超时降级），分包本身不等引导——避免冷启动时编辑区长时间空 div
  const m = await import('./editor/EditorMainPanel');
  return { default: m.EditorMainPanel };
});

// info 编辑器面板/合并编辑器含 Monaco：懒加载，让壳体在 Monaco 分包下载前先渲染
const EditorPane = lazy(async () => {
  // info 同上：分包并行下载，挂载门禁在面板层（editorMountAllowed）
  const m = await import('./editor/EditorPane');
  return { default: m.EditorPane };
});
const ScmMergeEditor = lazy(async () => {
  // info 同上：分包并行下载，挂载门禁在面板层（editorMountAllowed）
  const m = await import('./editor/ScmMergeEditor');
  return { default: m.ScmMergeEditor };
});

// chrome 级类型与工具
import {
  type AgentPendingPatch,
  type AutoUpdateStatus,
  type ChatPlanExecutePayload,
  type ThreadContextUsage,
  type TurnTokenUsage,
} from '../../../../../agent-chat/src/types/ipcTypes';
import {
  type SettingsNavRequest,
  isKnownSettingsNavRequest,
  type SettingsPageProps,
} from '../../../../../agent-chat/src/types/settingsNav';
import { agentChangeKeyFromDiff } from '../../../../../agent-chat/src/utils/agentChatSegments';
import {
  clearPersistedAgentFileChanges,
  hashAgentAssistantContent,
  readPersistedAgentFileChanges,
} from '../../../../../agent-chat/src/utils/agentFileChangesPersist';
import {
  normalizeWorkspaceRelPath,
  workspaceRelPathsEqual,
} from '../../../../../agent-chat/src/utils/agentFileChangesFromGit';
import { filterTabsForDiskReconcile } from '../utils/workspaceTabReconcile';
import { buildConversationRenderKey } from '../../../../../agent-chat/src/utils/agentTurnFocus';
import { writeStoredColorMode } from '../../../../../agent-chat/src/utils/colorMode';
import { debugLog } from '../../../../../agent-chat/src/utils/debugLog';
import { type ComposerMode } from '../../../../../agent-chat/src/components/menus/ComposerPlusMenu';
import {
  pendingPlanQuestionFromMessages,
  type PlanQuestion,
} from '../../../../../agent-chat/src/utils/planParser';
import {
  getLeadingWizardCommand,
  newSegmentId,
  segmentsToWireText,
  segmentsTrimmedEmpty,
  type ComposerSegment,
} from '../../../../../agent-chat/src/utils/composerSegments';
import { composerSegmentsActions } from '../../../../../agent-chat/src/utils/composerStore';
import { isImagePath, segmentsToParts, type UserMessagePart } from '../../../../../agent-chat/src/utils/messageParts';
import { buildRetryResendSegments, resolveRetryUserMessage, shouldResetInlineResendOnThreadChange } from '../../../../../agent-chat/src/utils/retryResend';
import {
  computeComposerDraftEstimate,
  computeMessageContextUsedEstimate,
  mergeContextEstimates,
  resolveContextWindowForMeter,
} from '../../../../../agent-chat/src/utils/contextMeterFormat';
import { getAtMentionRange, type ModelAtMenuSource } from '../../../../../agent-chat/src/utils/composerAtMention';
import { resolvePluginModelPillLabel } from '../../../../../agent-chat/src/utils/modelSelectorIndex';
import { projectModelSupportedSpeeds, type ModelSpeedId } from '../../../../../../../shared/ai/modelSpeedCapability';
import { domPlainPrefixForAt, textBeforeCaretForAt } from '../../../../../agent-chat/src/utils/composerRichDom';
import { insertComposerFileReference } from '../../../../../agent-chat/src/utils/composerInsertion';
import {
  buildTerminalSnapshotContent,
  buildTerminalSnapshotRelPath,
  type TerminalSelectionSnapshot,
} from '../../../../../agent-chat/src/utils/terminalSnapshot';
import {
  useComposerAtMention,
  type AtComposerSlot,
} from '../../../../../agent-chat/src/hooks/useComposerAtMention';
import { useComposerSlashCommand } from '../../../../../agent-chat/src/hooks/useComposerSlashCommand';
import { useComposerUrlCompletion } from '../../../../../agent-chat/src/hooks/useComposerUrlCompletion';
import { useUrlCompletionSchemes } from '../../../../../agent-chat/src/apis/urlCompletion';
import { extractInternalUrlContext } from '../../../../../agent-chat/src/utils/composerUrlToken';
import { buildSlashCommandListRows, knownSlashCommandNames } from '../../../../../agent-chat/src/utils/composerSlashCommands';
import { skillMenuDescription } from '../../../../../agent-chat/src/utils/composerSkillInvocations';

const EMPTY_AGENT_PENDING_PATCHES: AgentPendingPatch[] = [];
const EMPTY_SNAPSHOT_PATHS: ReadonlySet<string> = new Set<string>();

/** 截屏分析预设模式与展示标签映射 */
const CAPTURE_ANALYSIS_MODE_LABELS: Record<string, string> = {
  auto: 'Auto-detect',
  'api-reverse': 'API reverse',
  'security-audit': 'Security audit',
  performance: 'Performance',
  'crypto-reverse': 'Crypto reverse',
};

/** 从 URL 安全解析 host，非法地址返回空串 */
function safeHostFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
import { isPlanMdPath } from '../utils/planExecutedKey';
import { isEditorGroupsAllEmpty } from '../utils/editorGroupEmptiness';
import {
  pickCloseAllTargets,
  pickCloseOthersTargets,
  pickCloseSavedTargets,
  pickCloseToTheRightTargets,
  pickCloseUnmodifiedTargets,
} from '../utils/editorBatchCloseTargets';
// info tab 交互设置（独立存键 + 变更事件同步）与滚轮/悬停切换 hook
import {
  loadTabInteractionSettings,
  TAB_INTERACTION_SETTINGS_CHANGED_EVENT,
  type TabInteractionSettings,
} from '../../../../../agent-chat/src/utils/editorTabSettings';
import { useEditorTabInteractions } from '../hooks/useEditorTabInteractions';
import { useWorkspaceProblems } from '../../../../../agent-chat/src/hooks/useWorkspaceProblems';
// info 扩展宿主桥：保存脏状态广播、资源打开器与批量编辑落盘的装配入口
import { notifyIdeDocumentDirtyChanged, installIdeDocumentSaveWriter } from '../../../../../agent-chat/src/extensions/extDocumentSaveBridge';
import { installIdeEditorOpener } from '../../../../../agent-chat/src/extensions/extEditorServiceBridge';
import { installWorkspaceEditFsBridge } from '../../../../../agent-chat/src/extensions/extWorkspaceEditBridge';
import { installExtSyncDebugHooks } from '../extensions/extSyncDebugHooks';
// info 插件槽位出口与斜杠命令桥：输入框上方插件条 + 插件命令写入 composer
import { PluginSlotOutlet } from '../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import { usePluginSlashCommandBridge } from '../extensions/usePluginSlashCommandBridge';
// info 视图宿主桥：扩展视图服务与 IDE 面板/侧栏的显隐、聚焦联动
import {
  IDE_VIEW_ID_PROBLEMS,
  IDE_VIEW_ID_OUTPUT,
  IDE_VIEW_ID_TERMINAL,
  IDE_VIEW_ID_DEBUG,
  onIdeViewVisibilityChanged,
  registerIdeViewHostHandlers,
  requestIdeViewFocus,
} from '../../../../../agent-chat/src/utils/ideViewHostBridge';
// info Webview 宿主：扩展面板 tab 与视图容器承载
import { WebviewPanelHost } from './webview/WebviewPanelHost';
import { WebviewViewHost } from './webview/WebviewViewHost';
import { installIdeWebviewPanelOpener, disposeIdeWebviewPanel } from '../../../../../agent-chat/src/components/webview/webviewPanelService';
import type { IdeWebviewPanelOpenRequest } from '../../../../../agent-chat/src/components/webview/webviewPanelService';
import { registerIdeWebviewViewHost } from '../../../../../agent-chat/src/components/webview/webviewViewService';
import type { IdeWebviewViewDescriptor } from '../../../../../agent-chat/src/components/webview/webviewViewService';
import { installIdeWebviewResourceResolver } from '../../../../../agent-chat/src/components/webview/webviewElementTypes';
import { registerAuxViewContainer, removeAuxViewContainer } from '../../../../../agent-chat/src/components/auxbar/auxViewContainerRegistry';
import type { TabMarkerLike } from './editor/tabs/tabDecorations';
import { EditorQuickSwitcher } from './editor/tabs/EditorQuickSwitcher';
import type { QuickSwitchItem } from './editor/tabs/EditorQuickSwitcher';
import {
  EDITOR_MRU_MAX_LEN,
  nextMru,
  prevMru,
  pushMru,
} from '../utils/editorMru';
import {
  MAX_NAV_HISTORY_LEN,
  navBack,
  navForward,
  pushNavEntry,
  type NavHistoryEntry,
} from '../utils/editorNavHistory';
import { useSettings } from '../../../../../agent-chat/src/hooks/useSettings';
import { usePlanSystem } from '../hooks/usePlanSystem';
import {
  useStreamingChat,
  useStreamingChatControls,
  useStreamingChatSubscription,
  adoptRunningAgentTurn,
} from '../../../../../agent-chat/src/hooks/useStreamingChat';
import { useMenubarMenuReducer } from '../hooks/useMenubarMenuReducer';
import { useMcpStatusEvents } from '../../../../../agent-chat/src/hooks/useMcpStatusEvents';
import { useWizardPending } from '../../../../../agent-chat/src/hooks/useWizardPending';
import {
  gitErrorDocKeyOf,
  isGitErrorDocId,
  releaseGitErrorDoc,
} from '../../../../../agent-chat/src/hooks/useGitErrorDocs';
import { expandGitLogPanel } from '../../../../../agent-chat/src/hooks/useGitCommandLog';
import { useGitAutofetch } from '../../../../../agent-chat/src/hooks/useGitAutofetch';
import { ScmErrorToastHost } from './sidebar/ScmErrorToastHost';
import { ScmMultiDiffView } from './editor/ScmMultiDiffView';
import { ScmCommitMultiDiffView } from './sidebar/scm/graph/ScmCommitMultiDiffView';
import {
  useFileOperations,
  type AgentConversationFileOpenOptions,
} from '../../../../../agent-chat/src/hooks/useFileOperations';
import {
  EXTERNAL_ROOT_KEY,
  GIT_ERROR_ROOT_KEY,
  MAIN_ROOT_KEY,
  displayNameFor,
  externalFileIdFor,
  fileIdFor,
  parseFileId,
  resolveFileTarget,
  workspaceMainFolderMatches,
  type YunaFolder,
} from '../../../../../agent-chat/src/utils/workspaceFolders';
import type { BreadcrumbSymbol } from '../utils/breadcrumbSymbols';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import { useWorkspaceActions } from '../hooks/useWorkspaceActions';
import { useAgentChatPanelProps } from '../../../../../agent-chat/src/hooks/useAgentChatPanelProps';
import { useAgentRightSidebarProps } from '../../../../../agent-chat/src/hooks/useAgentRightSidebarProps';
import { useAgentLeftSidebarProps } from '../../../../../agent-chat/src/hooks/useAgentLeftSidebarProps';
import { useEditorMainPanelProps } from '../hooks/useEditorMainPanelProps';
// info 拖出编辑器开新窗接线（tab 右键 Move/Copy into New Window）
import { useEditorDragOutWindow } from '../hooks/useEditorDragOutWindow';
// info 辅助侧栏宿主与内置容器 props 注入（编辑器布局右缘）
import { AuxBarHost } from './auxbar/AuxBarHost';
import { installProblemsAuxPropsProvider } from './auxbar/auxBuiltinContainers';
import { useWorkspaceManager, WORKSPACE_BINDING_BLOCKED_EVENT, type WorkspaceFileSearchItem } from '../../../../../agent-chat/src/hooks/useWorkspaceManager';
import { isKnownBlankThread, useThreads } from '../../../../../agent-chat/src/hooks/useThreads';
import { useDshSettingsOnboarding } from '../extensions/dshRuntime/useDshSettingsOnboarding';
import {
  registerDshApplicationShortcuts,
  type DshApplicationShortcutActions,
} from '../extensions/dshRuntime/dshApplicationShortcuts';
import { type ChatMessage, type ThreadInfo } from '../../../../../agent-chat/src/types/threadTypes';
// info 侧边对话组合容器与命令式句柄（agent 三栏 / editor 覆盖层共用）
import {
  SideConversationArea,
  type SideConversationAreaHandle,
} from './side-conversation/SideConversationArea';
import type { SideConversationChatDeps } from '../hooks/sideConversationChat/useSideConversationChat';
import { normWorkspaceRootKey } from '../../../../../agent-chat/src/utils/workspaceRootKey';
import { useAgentFileReview } from '../../../../../agent-chat/src/hooks/useAgentFileReview';
import { useComposer, hasStoredComposerMode } from '../hooks/useComposer';
import { streamingStore } from '../../../../../agent-chat/src/utils/streamingStore';
import { ensureDraftHasLiveBlocks } from '../../../../../agent-chat/src/utils/streamInflightSnapshot';
import {
  buildReplayedLiveTurn,
  hasRestorableLiveTurn,
  shouldApplyReplayedText,
} from '../../../../../agent-chat/src/utils/liveTurnReplay';
import type { LiveTurnSnapshot } from '../../../../../../../shared/ide/liveTurn';
import {
  useEditorTabs,
  clampEditorTerminalHeight,
  type EditorPtySession,
} from '../../../../../agent-chat/src/hooks/useEditorTabs';
import {
  isEditorTerminalWorkspaceSwitch,
  killEditorTerminalSessionsForWorkspaceSwitch,
} from './editor/debugPanel/editorTerminalWorkspaceSwitch';
import { useEditorGroupsCore } from '../../../../../agent-chat/src/hooks/useEditorGroups';
import { useGridLayout } from '../../../../../agent-chat/src/components/editor/grid/useGridLayout';
import { deserializeGrid, serializeGrid } from './editor/grid/gridSerialization';
import {
  editorLayoutStorageKeyFor,
  loadEditorLayout,
  pruneSnapshotGhostTabs,
  saveEditorLayout,
  sanitizeSavedLayout,
  type SavedEditorLayout,
} from './editor/editorLayoutStorage';
import { shouldRetryTabContent, TAB_CONTENT_RETRY_DELAY_MS } from './editor/tabContentRetry';
import { EditorPartGrid } from './editor/EditorPartGrid';
import { externalFileUrlString, workspaceRelativeFileUrl } from '../../../../../agent-chat/src/utils/workspaceUri';
import { resolveExternalDropPaths } from '../utils/editorExternalDrop';
import { isMediaPreviewActive, isMediaPreviewPath, isSvgPreviewPath } from '../../../../../agent-chat/src/utils/mediaPreview';
import { disposeMonacoLiveModel, getMonacoLiveModel } from '../utils/monacoLiveModelRegistry';
import {
	clearAllEditorDiskBaselines,
	clearEditorDiskBaseline,
	setEditorDiskBaseline,
} from '../../../../../agent-chat/src/utils/editorDiskBaseline';
import { getMonacoRuntime, subscribeMonacoRuntime } from '../../../../../agent-chat/src/utils/monacoRuntime';
import { EditorEmptyStateOverlay } from './editor/EditorEmptyStateOverlay';
import { getDiffEditorInstance } from './editor/diffEditorRegistry';
import { EditorTitleActions } from './editor/groups/EditorTitleActions';
import type { EditorTitleMenuEntry } from './editor/groups/EditorTitleMenu';
import type { EditorTabContextAction } from './editor/groups/EditorTabContextMenu';
import { VoidSelect } from '../../../../../agent-chat/src/components/common/VoidSelect';
import { useEditorKeybindings } from './editor/grid/editorCommands';
import { useResizeRails } from '../../../../../agent-chat/src/hooks/useResizeRails';
import { useUiZoom } from '../hooks/useUiZoom';
import { useEditCommands } from '../hooks/useEditCommands';
import { useBlameGutter } from '../hooks/useBlameGutter';
import { useLayoutWindows } from '../hooks/useLayoutWindows';
import {
  getExtHostBootStatus,
  EXT_HOST_BOOT_TIMEOUT_MS,
  startExtHostBootstrap,
  subscribeExtHostBootStatus,
} from '../../../../../agent-chat/src/extensions/extHostBoot';
import { EditorPaneBoot } from './editor/EditorPaneBoot';
import { dockExtWorkbench, undockExtWorkbench } from '../../../../../agent-chat/src/extensions/extWorkbenchDockRuntime';
import { useWizardSends } from '../hooks/useWizardSends';
import { useMessagesScroll } from '../../../../../agent-chat/src/hooks/useMessagesScroll';
import { useAgentPatchActions } from '../hooks/useAgentPatchActions';
import { useAgentTurnFileChanges } from '../../../../../agent-chat/src/hooks/useAgentTurnFileChanges';
import type { AgentTurnFileChanges } from '../../../../../agent-chat/src/utils/agentTurnFileChanges';
import { useThreadActions } from '../hooks/useThreadActions';
import { useComposerAttachments } from '../../../../../agent-chat/src/hooks/useComposerAttachments';
import { useComposerKnowledgeBases } from '../../../../../agent-chat/src/hooks/useComposerKnowledgeBases';
import { useActivePersonaName } from '../hooks/useActivePersonaName';
// info 编码 CLI ACP 菜单数据源与选择器合成（T20 入口接线）
import { useAcpMenuSource } from '../hooks/codeCli/useAcpMenuSource';
import { useAcpCliMenu } from '../../../../../agent-chat/src/hooks/useAcpCliMenu';
// info ACP 流式外部 store（T22/T23：切线程同步可见线程 + 绑定快照写入，徽标/选择器订阅消费）
import { restoreAcpStreamSnapshot, setAcpVisibleThreadId, setAcpThreadBinding, removeAcpThreadBinding, markAcpSessionState, useAcpVisibleBound } from '../../../../../agent-chat/src/utils/acpStreamStore';
import { useComposerInputHistory } from '../../../../../agent-chat/src/hooks/useComposerInputHistory';
import { useSettingsPersistence } from '../hooks/useSettingsPersistence';
import { useWorkspaceFileWatcher } from '../hooks/useWorkspaceFileWatcher';
// info watcher paths → 受影响目录折算（纯函数，与 explorer 定向刷新通道共用语义）
import { dirsAffectedByPaths } from '../../../../../agent-chat/src/explorer/explorerFsRefreshTargets';
import { useExplorerSidebarState } from '../hooks/useExplorerSidebarState';
import { useExplorerFileOpenWiring } from '../hooks/useExplorerFileOpenWiring';
import { useExplorerReferenceWiring } from '../hooks/useExplorerReferenceWiring';
import { useExplorerActionsWiring } from '../hooks/useExplorerActionsWiring';
import { useExplorerReadonlyGlobs } from '../hooks/useExplorerReadonlyGlobs';
import { useExplorerSearchWiring } from '../hooks/useExplorerSearchWiring';
import { useOpenEditorsSaveWiring } from '../hooks/useOpenEditorsSaveWiring';
import { useOpenEditorsWiring } from '../hooks/useOpenEditorsWiring';
import { useExplorerCommandsWiring } from '../hooks/useExplorerCommandsWiring';
import { useEditorDropExplorerWiring } from '../hooks/useEditorDropExplorerWiring';
import { useEditorSidebarProps } from '../hooks/useEditorSidebarProps';
import { useAppShellSlices } from '../hooks/useAppShellSlices';
import type { TeamSessionSnapshot, TeamSessionState } from '../../../../../agent-chat/src/hooks/teamSessionTypes';
import { useAgentSessionActions } from '../hooks/useAgentSessionActions';
import { useEditorCenterDerived } from '../hooks/useEditorCenterDerived';
import { usePlanWizardActions } from '../hooks/usePlanWizardActions';
import { useAgentSidebarFilePreview } from '../hooks/useAgentSidebarFilePreview';
import { useAgentSession } from '../../../../../agent-chat/src/hooks/useAgentSession';
import { normalizeLocale } from '../../../../../agent-chat/src/i18n';
import {
  readPrefersDark,
  readStoredColorMode,
  resolveEffectiveScheme,
} from '../../../../../agent-chat/src/utils/colorMode';
import {
  appearanceToUiPatch,
  isSameAppearanceSettings,
  normalizeAppearanceSettings,
} from '../../../../../agent-chat/src/utils/appearanceSettings';
import { resolveAppearanceForScheme } from '../utils/appearanceScheme';
import type { AgentUserInputRequest } from '../../../../../agent-chat/src/types/agentSessionTypes';
import { buildTeamWorkflowItems } from '../../../../../agent-chat/src/utils/teamWorkflowItems';
import {
  loadTerminalSettings,
  subscribeTerminalSettings,
  syncTerminalSettingsToMain,
} from '../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';
import {
  readInitialWindowThemeSnapshot,
  readWindowThemeSearchString,
  type InitialWindowThemeSnapshot,
} from '../../../../../agent-chat/src/utils/initialWindowTheme';
import { useI18n } from '../../../../../agent-chat/src/i18n';
import { hideBootSplash } from '../utils/bootSplash';
import { readYunaQueryFlag, readYunaQueryText } from '../../../../../agent-chat/src/utils/yunaQueryParams';
import { readWindowStorageId } from '../utils/windowScopedStorage';
import { diffCreatesNewFile, sameStringArray } from '../utils/appDiffUtils';
import { usePlatformModelSync } from '../hooks/usePlatformModelSync';
import '../styles/editor-layout.css';

/** 布局模式（agent / editor）别名 */
type LayoutMode = ShellLayoutMode;
/** 右侧栏视图类型 */
type AgentRightSidebarView =
  'git' | 'plan' | 'file' | 'team' | 'browser' | 'agents' | 'ai-changes' | 'jobs' | 'session' | 'plugin-tab';
/** 编辑器左侧栏视图类型 */
type EditorLeftSidebarView = 'explorer' | 'search' | 'git' | 'extensions' | 'problems';

/** 工作区路径展示名（取最后一段） */
function workspacePathDisplayName(full: string): string {
  const norm = full.replace(/\\/g, '/');
  const parts = norm.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? full;
}

/** 工作区路径父目录 */
function workspacePathParent(full: string): string {
  const norm = full.replace(/\\/g, '/');
  const i = norm.lastIndexOf('/');
  if (i <= 0) {
    return '';
  }
  return norm.slice(0, i);
}

/** 读取注入的桌面壳 API */
function useYunaShell() {
  return window.yunaShell;
}

/** 判断 DOM 目标是否为可编辑元素（输入框/文本域/可编辑区） */
function isEditableDomTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || target.isContentEditable) {
    return true;
  }
  // info Monaco 编辑器焦点元素是 div.native-edit-context（EditContext 实现），
  // info 既非 input/textarea 也非 contenteditable，需按容器 class 识别，
  // info 否则 Ctrl+F 等快捷键会与应用层全局快捷键双触发
  return !!target.closest('.native-edit-context') || !!target.closest('.monaco-editor');
}

/** 发送消息附加选项 */
type OnSendOptions = {
  /** 指定本次发送使用的已模型化片段；未传时读取当前 Composer 草稿。 */
  segmentsOverride?: ComposerSegment[];
  threadId?: string;
  modeOverride?: ComposerMode;
  modelIdOverride?: string;
  planExecute?: ChatPlanExecutePayload;
  /** 非空时在本轮 stream 成功 done 后标记该计划文件已执行 Build */
  planBuildPathKey?: string;
};

/**
 * Yuna 主工作区入口壳：
 * 读取 surface 参数 → 组装 chrome slices → 注入 AppShellProviders → 渲染工作区内部。
 */
export function AppMainWorkspace() {
  /** 桌面壳 API */
  const shell = useYunaShell();
  /** 窗口 surface 参数（'agent' | 'editor'），未指定时使用内嵌布局 */
  const [appSurface] = useState<ShellLayoutMode | undefined>(() => {
    const raw = new URLSearchParams(window.location.search).get('surface');
    return raw === 'agent' || raw === 'editor' ? raw : undefined;
  });
  /** surface 指定时布局被固定，不允许切换 */
  const layoutPinnedBySurface = appSurface !== undefined;
  /** surface 专属存储前缀（editor 窗口隔离布局存储） */
  const shellLsPrefix = appSurface === 'editor' ? 'void-shell:editor:' : '';
  /** 布局模式存储 key */
  const shellLayoutStorageKey = `${shellLsPrefix}${DEFAULT_SHELL_LAYOUT_MODE_KEY}`;
  /** 侧栏宽度存储 key */
  const sidebarLayoutStorageKey = `${shellLsPrefix}${DEFAULT_SIDEBAR_LAYOUT_KEY}`;
  /** 初始窗口主题快照（查询参数或 localStorage 恢复，仅初始化一次；兼容 search 与 hash 段） */
  const [initialThemeSnapshot] = useState<InitialWindowThemeSnapshot | null>(
    () => readInitialWindowThemeSnapshot(readWindowThemeSearchString()),
  );

  /** 独立终端窗口标志（hash 查询参数 terminalWindow=1，仅初始化一次） */
  const [terminalWindowFlag] = useState<boolean>(() =>
    readYunaQueryFlag('terminalWindow'),
  );
  /** 终端窗口强制开始页标志（hash 查询参数 startPage=1，仅初始化一次） */
  const [terminalStartPageFlag] = useState<boolean>(() =>
    readYunaQueryFlag('startPage'),
  );
  /** 终端窗口缺省 cwd 种子（查询参数 projectPath：打开时由主进程传入的调用方工作区根） */
  const [terminalProjectPathFlag] = useState<string>(() =>
    readYunaQueryText('projectPath'),
  );
  /** 独立浏览器窗口标志（hash 查询参数 browserWindow=1，仅初始化一次） */
  const [browserWindowFlag] = useState<boolean>(() =>
    readYunaQueryFlag('browserWindow'),
  );

  /** 终端设置持久化到主进程（供编辑器终端 / 终端窗口共享） */
  useEffect(() => {
    if (!shell) {
      return;
    }
    syncTerminalSettingsToMain(loadTerminalSettings());
    return subscribeTerminalSettings(() => {
      syncTerminalSettingsToMain(loadTerminalSettings());
    });
  }, [shell]);

  /** 多语言状态 */
  const { t, setLocale, locale } = useI18n();
  /** 工作区管理（路径、文件索引、最近列表） */
  const workspaceManager = useWorkspaceManager(shell);
  /** 设置中心状态（感知工作区：项目切片/磁盘技能随项目切换重载） */
  const settings = useSettings(shell, t, workspaceManager.workspace);

  const {
    chromeCoreSlice,
    chromeLayoutSlice,
    chromeThemeSlice,
    workspaceSlice,
    settingsSlice,
  } = useAppShellSlices({
    shell,
    t,
    setLocale,
    locale,
    initialThemeSnapshot,
    layoutPinnedBySurface,
    appSurface,
    shellLayoutStorageKey,
    sidebarLayoutStorageKey,
    workspaceManager,
    settings,
  });

  return (
    <AppShellProviders
      chromeCore={chromeCoreSlice}
      chromeLayout={chromeLayoutSlice}
      chromeTheme={chromeThemeSlice}
      workspace={workspaceSlice}
      settings={settingsSlice}
    >
      {/* codicon 字模全局注入：SCM/分支弹框等图标不依赖资源管理器是否挂载 */}
      <CodiconFontGlobal />
      {terminalWindowFlag ? (
        <AppTerminalWindowSurface
          startPage={terminalStartPageFlag}
          projectPath={terminalProjectPathFlag}
        />
      ) : browserWindowFlag ? (
        <AppBrowserWindowSurface />
      ) : (
        <AppMainWorkspaceInner />
      )}
    </AppShellProviders>
  );
}

/**
 * 独立终端窗口 surface：复用 chrome slices 初始化，渲染 TerminalWindowSurface
 * @param projectPath 调用方工作区根，作为新终端会话的缺省工作目录
 */
function AppTerminalWindowSurface({
  startPage,
  projectPath,
}: {
  startPage: boolean;
  projectPath: string;
}) {
  /** 核心 chrome 上下文（shell/t/locale 等，已由 AppShellProviders 初始化） */
  const { shell, t, setLocale } = useAppShellChromeCore();
  /** 主题上下文（独立窗口加载时同步 settings 中的语言/配色） */
  const { setColorMode, setAppearanceSettings } = useAppShellChromeTheme();
  /**
   * 缺省 cwd 种子：初始取打开 URL 的 projectPath；
   * 主进程在「复用命中」的聚焦分支推送新根时刷新（已开终端会话不迁移，此后新建的终端落新项目）
   */
  const [terminalProjectPath, setTerminalProjectPath] = useState(projectPath);

  // info 订阅主进程推送的打开参数：终端窗口按 host+kind 唯一复用、聚焦命中时不重载页面，
  // info URL 参数只在建窗时生效，故必须靠推送刷新缺省 cwd 种子
  useEffect(() => {
    const subscribe = shell?.subscribeIdeOpenParams;
    if (!subscribe) {
      return undefined;
    }
    return subscribe((payload) => {
      const next = typeof payload?.projectPath === 'string' ? payload.projectPath.trim() : '';
      if (next) {
        setTerminalProjectPath(next);
      }
    });
  }, [shell]);

  // info 独立窗口加载时从 settings 拉取语言与配色，保持界面主题一致
  useEffect(() => {
    if (!shell) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const settings = (await shell.invoke('settings:get')) as {
          language?: string;
          ui?: { colorMode?: string } & Record<string, unknown>;
        };
        if (cancelled) {
          return;
        }
        setLocale(normalizeLocale(settings.language));
        const colorMode =
          settings.ui?.colorMode === 'light' ||
          settings.ui?.colorMode === 'dark' ||
          settings.ui?.colorMode === 'system'
            ? settings.ui.colorMode
            : readStoredColorMode();
        setColorMode(colorMode);
        const scheme = resolveEffectiveScheme(colorMode, readPrefersDark());
        setAppearanceSettings(normalizeAppearanceSettings(settings.ui, scheme));
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shell, setAppearanceSettings, setColorMode, setLocale]);

  return (
    <TerminalWindowSurface
      t={t}
      forceStartPage={startPage}
      projectPath={terminalProjectPath}
    />
  );
}

/** 独立浏览器窗口 surface：复用 chrome slices 初始化，渲染 AgentBrowserWindowSurface */
function AppBrowserWindowSurface() {
  /** 核心 chrome 上下文（shell/setLocale，已由 AppShellProviders 初始化） */
  const { shell, setLocale } = useAppShellChromeCore();
  /** 主题上下文（独立窗口加载时同步 settings 中的语言/配色） */
  const { setColorMode, setAppearanceSettings } = useAppShellChromeTheme();

  // info 独立窗口加载时从 settings 拉取语言与配色，保持界面主题一致
  useEffect(() => {
    if (!shell) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const settings = (await shell.invoke('settings:get')) as {
          language?: string;
          ui?: { colorMode?: string } & Record<string, unknown>;
        };
        if (cancelled) {
          return;
        }
        setLocale(normalizeLocale(settings.language));
        const colorMode =
          settings.ui?.colorMode === 'light' ||
          settings.ui?.colorMode === 'dark' ||
          settings.ui?.colorMode === 'system'
            ? settings.ui.colorMode
            : readStoredColorMode();
        setColorMode(colorMode);
        const scheme = resolveEffectiveScheme(colorMode, readPrefersDark());
        setAppearanceSettings(normalizeAppearanceSettings(settings.ui, scheme));
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shell, setAppearanceSettings, setColorMode, setLocale]);

  return <AgentBrowserWindowSurface />;
}

/** 主工作区内部实现：通过窄 context 订阅 chrome 状态 */
function AppMainWorkspaceInner() {
  const { shell, t, setLocale, locale } = useAppShellChromeCore();
  const {
    ipcOk,
    setIpcOk,
    layoutPinnedBySurface,
    appSurface,
    shellLayoutStorageKey,
    sidebarLayoutStorageKey,
  } = useAppShellChromeLayout();
  const {
    colorMode,
    setColorMode,
    appearanceSettings,
    setAppearanceSettings,
    effectiveScheme,
    setTransitionOrigin,
    monacoChromeTheme,
  } = useAppShellChromeTheme();

  const {
    workspace,
    setWorkspace,
    folders,
    /** folders 变更序号（参考项目增删成功后递增；untitled 态同步依赖此信号） */
    foldersVersion,
    /** 主动刷新 folder 列表（agent 侧栏刷新按钮数据源之一） */
    refreshFolders,
    /** 主动刷新最近列表与参考项目记忆（agent 侧栏刷新按钮数据源之一） */
    refreshWorkspaceRecents,
    reorderReferences,
    workspaceFileListRef,
    ensureWorkspaceFileListLoaded,
    searchFiles,
    homeRecents,
    setHomeRecents,
    folderRecents,
    setFolderRecents,
    recentEntries,
    clearRecents,
    removeRecentByPath,
    /** 最近列表中的 .yuna-workspace 文件条目（组合工作区身份） */
    workspaceFileRecents,
    /** 主项目 → 参考项目记忆（agent 侧栏树级展示） */
    refsByPath,
    workspaceAliases,
    setWorkspaceAliases,
    hiddenAgentWorkspacePaths,
    setHiddenAgentWorkspacePaths,
    collapsedAgentWorkspacePaths,
    setCollapsedAgentWorkspacePaths,
  } = useAppShellWorkspace();

  /** @ 文件索引就绪信号（工作区文件索引重建完成后递增） */
  const [atFileIndexReadyTick, setAtFileIndexReadyTick] = useState(0);
  /** 订阅工作区文件索引就绪事件，匹配当前工作区时递增 tick */
  useEffect(() => {
    const sub = shell?.subscribeWorkspaceFileIndexReady;
    if (!sub || !workspace) {
      return;
    }
    return sub((rootNorm) => {
      const a = workspace.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      const b = String(rootNorm)
        .replace(/\\/g, '/')
        .replace(/\/+$/, '')
        .toLowerCase();
      if (a === b) {
        setAtFileIndexReadyTick((k) => k + 1);
      }
    });
  }, [shell, workspace]);

  const { refreshGit, bumpTreeEpoch, refreshTreeDirs, setGitBranchPickerOpen } = useAppShellGitActions();
  const { gitStatusOk } = useAppShellGitMeta();
  const { gitChangedPaths, diffPreviews, gitPathStatus, referencePathStatus } =
    useAppShellGitFiles();

  /** Git 大对象经 ref 供长生命周期回调读取，避免 fullStatus 引用抖动连带 chat/composer props 失效 */
  const agentGitPackRef = useRef({
    gitStatusOk,
    gitChangedPaths,
    diffPreviews,
  });
  agentGitPackRef.current = { gitStatusOk, gitChangedPaths, diffPreviews };

  const {
    modelProviders,
    defaultModel,
    modelEntries,
    enabledModelIds,
    thinkingByModelId,
    setThinkingByModelId,
    speedByModelId,
    setSpeedByModelId,
    maxContextByModelId,
    setMaxContextByModelId,
    multimodalByModelId,
    setMultimodalByModelId,
    providerIdentity,
    providerIdentityOverrides,
    providerProxyOverrides,
    globalProxy,
    downloadProxy,
    providerPolicies,
    hasSelectedModel,
    modelPickerItems,
    modelPillLabel,
    pluginRuntimeState,
    isModelVisionEnabled,
    agentCustomization,
    refreshWorkspaceDiskSkills,
    refreshGlobalSkills,
    promptTemplates,
    mergedAgentCustomization,
    onChangeMergedAgentCustomization,
    editorSettings,
    mcpServers,
    setMcpServers,
    mcpStatuses,
    setMcpStatuses,
    ideMcpServers,
    ideMcpStatuses,
    mcpOverrides,
    settingsPageOpen,
    setSettingsPageOpen,
    settingsInitialNav,
    settingsOpenPending,
    openSettingsPageBase,
    onPickDefaultModel,
    onChangeModelEntries,
    onChangeModelProviders,
    onChangeProviderIdentity,
    onChangeProviderIdentityOverride,
    onChangeProviderProxyOverride,
    onChangeGlobalProxy,
    onChangeDownloadProxy,
    onChangeProviderPolicies,
    onChangeEditorSettings,
    onChangeTeamSettings,
    onChangeRoleModelSettings,
    onRefreshMcpStatuses,
    onRefreshMcpServers,
    onStartMcpServer,
    onStopMcpServer,
    onRestartMcpServer,
    onRefreshIdeMcpStatuses,
    onToggleInheritedMcp,
    mcpStartupTimeoutMs,
    onChangeMcpStartupTimeoutMs,
    onChangeIdeMcpServers,
    applyLoadedSettings,
    teamSettings,
    roleModelSettings,
    botIntegrations,
    setBotIntegrations,
    capabilitySettings,
    setCapabilitySettings,
    startupWindowPreference,
    onChangeStartupWindowPreference,
    chatAutoScrollEnabled,
    onChangeChatAutoScrollEnabled,
  } = useAppShellSettings();

  /** 平台模型同步信号：models 域广播计数（驱动平台桥接落库重跑） */
  const [platformModelsSyncTick, setPlatformModelsSyncTick] = useState(0);

  const {
    threads,
    setThreads,
    threadSearch,
    setThreadSearch,
    currentId,
    setCurrentId,
    currentIdRef,
    editingThreadId,
    setEditingThreadId,
    editingThreadTitleDraft,
    setEditingThreadTitleDraft,
    threadTitleDraftRef,
    threadTitleInputRef,
    confirmDeleteId,
    setConfirmDeleteId,
    confirmDeleteTimerRef,
    messages,
    setMessages,
    messagesRef,
    messagesThreadId,
    setMessagesThreadId,
    resendFromUserIndex,
    setResendFromUserIndex,
    resendIdxRef,
    resendMessageId,
    setResendMessageId,
    threadNavigation,
    setThreadNavigation,
    skipThreadNavigationRecordRef,
    refreshThreads,
    refreshAgentSidebarThreads,
    sidebarThreadsByPathKey,
    loadMessages,
    loadMoreMessages,
    cacheThreadStateForWorkspace,
    restoreThreadStateForWorkspace,
    getCachedThreadsForWorkspace,
    resetThreadState,
    threadDirectoryPhase,
    messageLoadState,
  } = useThreads(shell);

  const {
    sessionsByThread,
    restoreAgentSession,
    clearAgentSession,
    setSelectedAgent,
    getAgentSession,
  } = useAgentSession();
  /** IDE 原生线程目录与 DSH sessions 共用公开目录。 */
  // info 必须用 layout effect：子组件 composer 的 useEffect 会先于父级 passive effect 执行并 retain 会话，
  // info 驱动注册一旦滞后，就会生成无 driver 的代际，随后 getDriverSlot 抛 driver is not registered。
  useLayoutEffect(() => {
    const cwdByThreadId = new Map<string, string>();
    const catalogThreads = [...threads];
    const seenThreadIds = new Set(catalogThreads.map((thread) => thread.id));
    const actualPathByKey = new Map<string, string>();
    for (const candidate of [workspace, ...homeRecents, ...folderRecents, ...Object.keys(workspaceAliases)]) {
      if (candidate?.trim()) actualPathByKey.set(normWorkspaceRootKey(candidate), candidate);
    }
    for (const [workspaceKey, rows] of Object.entries(sidebarThreadsByPathKey)) {
      const workspacePath = actualPathByKey.get(normWorkspaceRootKey(workspaceKey)) ?? workspaceKey;
      for (const row of rows) {
        cwdByThreadId.set(row.id, workspacePath);
        if (!seenThreadIds.has(row.id)) {
          seenThreadIds.add(row.id);
          catalogThreads.push(row);
        }
      }
    }
    if (shell) {
      for (const thread of catalogThreads) {
        const driver = dshRetainedSessionService.getDriverSlot(
          thread.id,
          () => new DshIdeSessionDriver(thread.id, shell),
        );
        if (driver instanceof DshIdeSessionDriver) {
          driver.update({
            sessionId: thread.id,
            thread,
            messages: messagesThreadId === thread.id ? messages : undefined,
          });
        }
      }
    }
    const subagentProjection = createDshSubagentCatalogProjection(sessionsByThread, cwdByThreadId);
    const catalog = createDshIdeSessionCatalog(
      catalogThreads,
      currentId ?? undefined,
      workspace ?? undefined,
      cwdByThreadId,
      subagentProjection.projectionValuesBySessionId,
    );
    dshRetainedSessionService.syncCatalog({
      ...catalog,
      entries: [...catalog.entries, ...subagentProjection.entries],
    });
  }, [
    shell,
    threads,
    currentId,
    messages,
    messagesThreadId,
    workspace,
    sidebarThreadsByPathKey,
    homeRecents,
    folderRecents,
    workspaceAliases,
    sessionsByThread,
  ]);

  /** onSelectThread 内读取最新值：工作区打开路径已 loadMessages 后避免同线程重复 IPC */
  const messagesThreadIdRef = useRef(messagesThreadId);
  messagesThreadIdRef.current = messagesThreadId;

  /** 当前线程的模型覆盖（会话各自记忆；空 = 回落全局默认模型） */
  const rawThreadModelId = useMemo(
    () => threads.find((t) => t.id === currentId)?.modelId?.trim() ?? '',
    [threads, currentId],
  );

  /**
   * 会话覆盖失效回落（显示/发送/胶囊同口径）：覆盖的模型已不在全量模型列表
   * （被删除/平台账户已移除）时视为空，自动回落全局默认，设置变更即时生效。
   * 插件模型（plm-*）按当前插件模型目录校验：插件禁用或切换项目后目录已变，
   * 旧项目的插件模型覆盖回落全局默认，防止跨项目/跨启停残留。
   */
  const currentThreadModelId = useMemo(() => {
    if (!rawThreadModelId) {
      return '';
    }
    // info 平台模型条目不落本地模型列表，按前缀放行（与全局默认模型校验同口径）
    if (rawThreadModelId.startsWith('ocm-')) {
      return rawThreadModelId;
    }
    // info 插件模型条目由运行态聚合口透传：按选择器插件模型分组校验，
    //      目录缺席（插件禁用/项目已切换）视为失效，回落全局默认
    if (rawThreadModelId.startsWith('plm-')) {
      return modelPickerItems.some(
        (item) => item.id === rawThreadModelId && item.group === 'plugin',
      )
        ? rawThreadModelId
        : '';
    }
    return modelEntries.some((e) => e.id === rawThreadModelId) ? rawThreadModelId : '';
  }, [rawThreadModelId, modelEntries, modelPickerItems]);

  /** 会话级模型选择：乐观更新本地线程行并持久化（threads:setModelId）；无线程时回落全局默认 */
  const handleSelectThreadModel = useCallback(
    (modelId: string) => {
      const threadId = currentIdRef.current;
      if (!shell || !threadId) {
        onPickDefaultModel(modelId);
        return;
      }
      const normalized = modelId.trim();
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          if (!normalized) {
            // info 覆盖清除时移除字段，防止合并逻辑陈旧残留
            const rest: ThreadInfo = { ...t };
            delete rest.modelId;
            return rest;
          }
          return { ...t, modelId: normalized };
        }),
      );
      void shell
        .invoke('threads:setModelId', threadId, normalized)
        .catch((err: unknown) => {
          console.error('[threads:setModelId]', err);
          // info 持久化失败回滚：拉取服务端真实状态
          void refreshThreads();
        });
    },
    [shell, currentIdRef, setThreads, onPickDefaultModel, refreshThreads],
  );

  /** 平台模型落库完成通知：对照最终条目集清理失效会话覆盖与全局默认模型 */
  const handlePlatformModelsSettled = useCallback(
    (entries: { id?: string }[]) => {
      const validIds = entries.map((e) => String(e?.id ?? '').trim()).filter(Boolean);
      // info 全局默认模型失效（条目被平台同步清理等）：清空回落显式选择，避免胶囊显示原始 id
      if (defaultModel && !validIds.includes(defaultModel)) {
        void onPickDefaultModel('');
      }
      void shell
        ?.invoke('threads:clearStaleModelOverrides', validIds)
        .then((result) => {
          if ((result as { cleared?: boolean })?.cleared) {
            // info 有覆盖被清理：刷新线程行（当前会话覆盖回落后选择器/胶囊即时跟随）
            void refreshThreads();
          }
        })
        .catch(() => {
          /* 清理失败保持现状：显示层失效回落兜底 */
        });
    },
    [shell, refreshThreads, onPickDefaultModel, defaultModel],
  );

  // info 平台（OpenClaw）模型桥接落库：挂载与 models 域广播时同步，选择器/发送链即时跟随平台侧变更
  usePlatformModelSync({
    shell,
    syncTick: platformModelsSyncTick,
    onChangeModelProviders,
    onChangeModelEntries,
    onModelsSettled: handlePlatformModelsSettled,
  });

  /** 会话生效模型的胶囊标签：会话覆盖优先，缺省回落全局默认模型的标签 */
  const effectiveModelPillLabel = useMemo(() => {
    if (!currentThreadModelId) return modelPillLabel;
    // info 插件模型（plm-*）剥离 plm-<provider>: 路由前缀，胶囊只展示模型名
    if (currentThreadModelId.startsWith('plm-')) {
      return resolvePluginModelPillLabel(pluginRuntimeState.models, currentThreadModelId);
    }
    const entry = modelEntries.find((x) => x.id === currentThreadModelId);
    return entry
      ? (entry.displayName ?? '').trim() || entry.requestName || currentThreadModelId
      : currentThreadModelId;
  }, [currentThreadModelId, modelPillLabel, modelEntries, pluginRuntimeState.models]);

  /** 后台线程有新回复的未读集合 */
  const [unreadAgentThreadIds, setUnreadAgentThreadIds] = useState<Set<string>>(
    () => new Set(),
  );
  /** 标记线程未读 */
  const markAgentThreadUnread = useCallback((threadId: string) => {
    setUnreadAgentThreadIds((prev) => {
      if (prev.has(threadId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(threadId);
      return next;
    });
  }, []);
  /** 清除线程未读 */
  const clearAgentThreadUnread = useCallback((threadId: string) => {
    setUnreadAgentThreadIds((prev) => {
      if (!prev.has(threadId)) {
        return prev;
      }
      const next = new Set(prev);
      next.delete(threadId);
      return next;
    });
  }, []);
  /** 未读线程数同步到系统托盘/任务栏角标 */
  useEffect(() => {
    const shellApi = window.yunaShell;
    if (!shellApi) {
      return;
    }
    const count = unreadAgentThreadIds.size;
    void (
      shellApi.setUnreadBadgeCount?.(count) ??
      shellApi.invoke('app:setUnreadBadgeCount', count)
    ).catch(() => {});
  }, [unreadAgentThreadIds]);

  /** 未读线程集合同步到 DSH sessionStatus（插件经 useSessionStatus 读取 completionUnread） */
  useEffect(() => {
    dshSessionStatusService.syncIdeUnread(unreadAgentThreadIds);
  }, [unreadAgentThreadIds]);

  // 开发环境：记录阻塞主线程 ≥50ms 的任务（与窗口拖动卡顿强相关）
  useEffect(() => {
    if (!import.meta.env.DEV || typeof PerformanceObserver === 'undefined') {
      return;
    }
    try {
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration < 50) {
            continue;
          }
          const lt = entry as PerformanceEntry & {
            attribution?: ReadonlyArray<{
              name?: string;
              containerType?: string;
            }>;
          };
          const attr = lt.attribution?.[0];
          console.warn(
            `[perf] longtask ${entry.duration.toFixed(0)}ms name=${entry.name}` +
              (attr?.name ? ` src=${attr.name}` : ''),
          );
        }
      });
      obs.observe({
        type: 'longtask',
        buffered: true,
      } as PerformanceObserverInit);
      return () => obs.disconnect();
    } catch {
      /* Long Task API 不可用 */
    }
  }, []);

  /** 正在重命名标题的线程所属工作区路径 */
  const [editingThreadWorkspacePath, setEditingThreadWorkspacePath] = useState<
    string | null
  >(null);
  // ─────────────────────────────────────────────────────────────────────────

  const {
    awaitingReply,
    streamingThreadId,
    setStreamingThreadId,
    thoughtSecondsByThread,
    subAgentBgToast,
    showTransientToast,
    beginStream,
    markFirstToken,
    recordThoughtSeconds,
    resetStreamingSession,
    clearInFlightIpcRouting,
    streamThreadRef,
    ipcInFlightChatThreadIdRef,
    ipcStreamNonceRef,
    offThreadStreamDraftsRef,
    streamStartedAtRef,
    firstTokenAtRef,
    setStreaming,
    setAwaitingReply,
    awaitingAsyncWorkByThread,
    markAwaitingAsyncWork,
    continuationNoticeByThread,
    setContinuationNoticeByThread,
  } = useStreamingChat();
  /**
   * 当前线程是否处于「回合已结束、只剩后台任务在跑」。
   * 该状态下壳头显示「后台任务运行中」而非转圈「正在分析…」，发送键也恢复为「发送」。
   */
  const awaitingAsyncWork = currentId ? awaitingAsyncWorkByThread[currentId] === true : false;
  /** 当前线程通用续跑提示（续跑轮进行中）：输入栏上方流内系统提示数据源 */
  const continuationNotice = currentId ? continuationNoticeByThread[currentId] ?? null : null;
  // info Super Agent 工作区硬拦截：删除被绑定的最近工作区被拒时弹提示（hooks 里 dispatchEvent 到这里统一 toast）
  useEffect(() => {
    const onBlocked = (e: Event): void => {
      const detail = (e as CustomEvent<{ path?: string; bots?: string[] }>).detail || {};
      const name = detail.path?.split(/[\\/]/).pop() || detail.path || '';
      showTransientToast(
        false,
        detail.bots?.length
          ? t('workspace.boundByBotsBlocked', { name, bots: detail.bots.join('、') })
          : t('workspace.boundByBotsBlocked', { name, bots: 'Super Agent 助手' })
      );
    };
    window.addEventListener(WORKSPACE_BINDING_BLOCKED_EVENT, onBlocked);
    return () => window.removeEventListener(WORKSPACE_BINDING_BLOCKED_EVENT, onBlocked);
  }, [showTransientToast, t]);
  // LEGACY-v2：旧 Team UI 已下线，这里保留同名空操作占位以满足旧 props 类型（不再做任何团队状态操作）
  const applyTeamPayload = (..._args: unknown[]): void => undefined;
  const getTeamSession = (..._args: unknown[]): TeamSessionState | null => null;
  const clearTeamSession = (..._args: unknown[]): void => undefined;
  const clearTeamPendingQuestion = (..._args: unknown[]): void => undefined;
  const clearTeamPendingUserInput = (..._args: unknown[]): void => undefined;
  const abortTeamSession = (..._args: unknown[]): void => undefined;
  const startTeamSession = (..._args: unknown[]): void => undefined;
  const dismissTeamTaskPanel = (..._args: unknown[]): void => undefined;
  const getTeamTurns = (..._args: unknown[]): TeamSessionSnapshot[] => [];
  const restoreTeamSession = (..._args: unknown[]): void => undefined;
  const restoreTeamTurns = (..._args: unknown[]): void => undefined;
  const restoreTeamLiveTurn = (..._args: unknown[]): void => undefined;
  const syncTeamSessionIfDrifted = (..._args: unknown[]): boolean => false;

  const {
    agentReviewPendingByThread,
    setAgentReviewPendingByThread,
    agentReviewBusy,
    setAgentReviewBusy,
    setFileChangesDismissed,
    fileChangesDismissedRef,
    dismissedFiles,
    setDismissedFiles,
    dismissedFilesRef,
    revertedFiles,
    setRevertedFiles,
    revertedFilesRef,
    revertedChangeKeys,
    setRevertedChangeKeys,
    revertedChangeKeysRef,
    revertableSnapshotPaths,
    setRevertableSnapshotPaths,
    revertNotice,
    setRevertNotice,
    agentFilePreview,
    setAgentFilePreview,
    agentFilePreviewBusyPatch,
    setAgentFilePreviewBusyPatch,
    agentFilePreviewRequestRef,
    clearAgentReviewForThread,
    resetAgentReviewState,
  } = useAgentFileReview();

  /** 每线程待应用的 Agent 补丁（ref 供长生命周期回调读取） */
  const agentReviewPendingByThreadRef = useRef(agentReviewPendingByThread);
  agentReviewPendingByThreadRef.current = agentReviewPendingByThread;

  const {
    setParsedPlan,
    planFilePath,
    setPlanFilePath,
    planFileRelPath,
    setPlanFileRelPath,
    executedPlanKeys,
    setExecutedPlanKeys,
    planQuestion,
    setPlanQuestion,
    planQuestionRequestId,
    setPlanQuestionRequestId,
    planQuestionDismissedByThreadRef,
    agentPlanBuildModelId,
    setAgentPlanBuildModelId,
    editorPlanBuildModelId,
    setEditorPlanBuildModelId,
    editorPlanReviewDismissed,
    setEditorPlanReviewDismissed,
    planTodoDraftOpen,
    planTodoDraftText,
    setPlanTodoDraftText,
    planTodoDraftInputRef,
    planBuildPendingMarkerRef,
    agentPlanPreviewMarkdown,
    agentPlanEffectivePlan,
    agentPlanPreviewTitle,
    agentPlanDocumentMarkdown,
    agentPlanGoalMarkdown,
    agentPlanTodos,
    agentPlanTodoDoneCount,
    agentPlanGoalSummary,
    hasAgentPlanSidebarContent,
    planReviewIsBuilt,
    getLatestAgentPlan,
    reconcilePlanFromExecutionTodos,
    onPlanTodoToggle,
    onPlanAddTodo,
    onPlanAddTodoCancel,
    onPlanAddTodoSubmit,
    onPlanQuestionSkip: recordPlanQuestionDismissed,
    resetPlanState,
  } = usePlanSystem(
    shell,
    currentId,
    currentIdRef,
    messages,
    messagesThreadId,
    messagesRef,
    workspace,
    defaultModel,
  );

  /** 每线程待用户输入请求（agent:userInputRequest 驱动） */
  const [rootUserInputRequestsByThread, setRootUserInputRequestsByThread] =
    useState<Record<string, AgentUserInputRequest>>({});
  /** 挂起用户输入请求同步到 DSH uiSession.pendingInteractions（插件经 sessionStatus.pendingInteraction 读取） */
  useEffect(() => {
    syncIdePendingInteractions(
      Object.entries(rootUserInputRequestsByThread).map(([threadId, request]) => ({
        key: request.requestId || `ide-question-${threadId}`,
        kind: 'question',
        sessionId: threadId,
      })),
    );
  }, [rootUserInputRequestsByThread]);
  /** 向导待确认状态 */
  const { wizardPending, setWizardPending } = useWizardPending();
  /** 右侧栏展开状态 */
  const [agentRightSidebarOpen, setAgentRightSidebarOpen] = useState(false);
  /** 右侧栏当前视图 */
  const [agentRightSidebarView, setAgentRightSidebarView] =
    useState<AgentRightSidebarView>('git');
  /** DSH 插件发起、等待定位到 IDE 现有子代理抽屉的地址 */
  const [pendingDshSubagent, setPendingDshSubagent] = useState<DshSubagentAddress | null>(null);
  /** 右栏选中插件 tab 的插件 id（null 表示未选中，面板回落首个注册项） */
  const [pluginTabPluginId, setPluginTabPluginId] = useState<string | null>(null);
  // ai-changes 面板定位状态：从折叠条点击进入时写入（轮 id / 文件路径 / 重新定位序号）
  const [aiChangesActiveTurnId, setAiChangesActiveTurnId] = useState<string | null>(null);
  const [aiChangesFocusPath, setAiChangesFocusPath] = useState<string | null>(null);
  const [aiChangesFocusNonce, setAiChangesFocusNonce] = useState(0);
  /** 拖出编辑器开新窗入口（tab 右键 Move/Copy into New Window 调用） */
  const { openEditorInNewWindow } = useEditorDragOutWindow();
  /** 上一轮 token 用量统计 */
  const [lastTurnUsage, setLastTurnUsage] = useState<TurnTokenUsage | null>(
    null,
  );
  /**
   * 主进程权威上下文用量（按线程登记；每轮发送后由压缩判定处下发）
   * 计量条优先消费该值，未下发的线程回退本地字符级估算
   */
  const [contextUsageByThread, setContextUsageByThread] = useState<
    Record<string, ThreadContextUsage>
  >({});
  /** 布局切换 transition 进行中标记 */
  const [layoutSwitchPending] = useTransition();
  /** 布局切换目标模式（transition 期间显示提示） */
  const [layoutSwitchTarget, setLayoutSwitchTarget] =
    useState<LayoutMode | null>(null);
  /** 模型选择下拉是否展开 */
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  /** Plus 附加菜单是否展开 */
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  /** 本轮联网搜索开关（+ 菜单切换；仅开启时随发送透传 webSearch=true） */
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  /** Composer 知识库多选状态（+ 菜单展开时拉列表；已选 id 随 chat:send 透传注入 system 上下文） */
	const composerKnowledgeBases = useComposerKnowledgeBases(plusMenuOpen);
	/** 当前生效人设名称（+ 菜单悬浮展示，展开时懒加载） */
	const activePersonaName = useActivePersonaName(shell, plusMenuOpen, currentId);
  /** 编码 CLI ACP 绑定表（T20 发送分流：threadId → binding；随 loadMessages 与选择回调维护） */
  const codeCliAcpBindingsRef = useRef<Record<string, import('../../../../../../../shared/types/codeCliAcp').CodeCliAcpBinding>>({});
  /** 编码 CLI ACP 启动在途标记（threadId → 取消句柄：模式行切换时标记取消，阻止启动成功后固化绑定复活） */
  const codeCliAcpStartInFlightRef = useRef<Map<string, { cancelled: boolean }>>(new Map());
  /** ACP 菜单数据源（configs 快照 + 供应商启用态；菜单展开时刷新） */
  const codeCliAcpMenuConfigs = useAcpMenuSource(plusMenuOpen);
  /** ACP 选择器菜单项（三级条件链合成：安装 → 供应商启用 → ACP 开关；入口渲染由父层按 hasConversation 控制） */
  const codeCliMenuItems = useAcpCliMenu({
    configs: codeCliAcpMenuConfigs.configs,
    providerActiveMap: codeCliAcpMenuConfigs.providerActiveMap,
  });
  /** 当前可见线程 ACP 绑定（+ 菜单「智能体+」行选中态数据源） */
  const acpVisibleBound = useAcpVisibleBound();
  /** 自动更新状态 */
  const [updateStatus, setUpdateStatus] = useState<AutoUpdateStatus | null>(
    null,
  );
  /** 打开加号/模型菜单时收起分支选择下拉，避免三层弹层叠置 */
  useEffect(() => {
    if (plusMenuOpen || modelPickerOpen) {
      setGitBranchPickerOpen(false);
    }
  }, [plusMenuOpen, modelPickerOpen, setGitBranchPickerOpen]);
  /** 订阅自动更新状态，下载完成后提示 */
  useEffect(() => {
    const unsubscribe = shell?.subscribeAutoUpdateStatus?.((status) => {
      if (status?.state === 'downloaded') {
        setUpdateStatus(status as AutoUpdateStatus);
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, [shell]);
  /** 安装已下载的更新 */
  const onInstallUpdate = useCallback(() => {
    shell?.invoke('auto-update:install').catch(() => {
      /* ignore */
    });
  }, [shell]);
  /** 打开更新下载目录 */
  const onOpenUpdateFolder = useCallback(() => {
    shell?.invoke('auto-update:open-folder').catch(() => {
      /* ignore */
    });
  }, [shell]);
  const {
    getComposerSegments,
    setComposerSegments,
    getInlineResendSegments,
    setInlineResendSegments,
    composerMode,
    setComposerMode,
    composerAttachErr,
    setStreamingThinking,
    setStreamingToolPreview,
    streamingToolPreviewClearTimerRef,
    setLiveAssistantBlocks,
    toolApprovalRequest,
    setToolApprovalRequest,
    cfgApprovalRequest,
    setCfgApprovalRequest,
    mistakeLimitRequest,
    setMistakeLimitRequest,
    firstChunkGateRequest,
    setFirstChunkGateRequest,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    flashComposerAttachErr,
    resetComposerState,
  } = useComposer(currentId);
  /** 团队模式下收起模型选择下拉 */
  useEffect(() => {
    if (composerMode === 'team') {
      setModelPickerOpen(false);
    }
  }, [composerMode]);

  /**
   * 把主进程实时快照写入渲染态（正文/思考/工具卡片按实时流口径重放）。
   * 本地已累积同一段更新内容时保留本地，避免快照晚到导致正文倒退。
   */
  const applyLiveTurnSnapshot = useCallback(
    (threadId: string, liveTurn: LiveTurnSnapshot): boolean => {
      if (liveTurn.threadId !== threadId || !hasRestorableLiveTurn(liveTurn)) {
        return false;
      }
      // info 团队轮：内容按角色域恢复到专家工作流，主聊天侧无块级流
      if (liveTurn.roles.length > 0) {
        restoreTeamLiveTurn(threadId, liveTurn);
      } else {
        const current = streamingStore.getStreaming();
        const replayed = buildReplayedLiveTurn(liveTurn);
        // info 本地缓冲已含该快照（切回瞬间仍有增量到达）时保留本地，避免内容倒退
        if (shouldApplyReplayedText(current, replayed.streaming)) {
          streamingStore.flush();
          setStreaming(replayed.streaming);
          setStreamingThinking(replayed.streamingThinking);
          setLiveAssistantBlocks(() => structuredClone(replayed.liveBlocks));
        }
      }
      // info 计时锚点取主进程权威时刻：耗时与首 token 时刻不因窗口重进而归零
      streamStartedAtRef.current = liveTurn.startedAt;
      firstTokenAtRef.current = liveTurn.firstTokenAt;
      streamThreadRef.current = threadId;
      setAwaitingReply(true);
      setStreamingThreadId(threadId);
      return true;
    },
    [
      setStreaming,
      setStreamingThinking,
      setLiveAssistantBlocks,
      setAwaitingReply,
      setStreamingThreadId,
      streamStartedAtRef,
      firstTokenAtRef,
      streamThreadRef,
      restoreTeamLiveTurn,
    ],
  );

  /**
   * 无离屏草稿时从主进程补拉进行中轮次快照（新建会话离开后切回、窗口重进后切回）。
   * 快照为权威来源；确实无内容时才清空可见缓冲，避免残留其他线程的正文/思考/工具块。
   */
  const restoreInFlightLiveTurnFromMain = useCallback(
    async (threadId: string) => {
      if (!shell || !threadId) {
        return;
      }
      // info 离屏草稿存在时以草稿为准（累积到此的增量比快照更新）
      if (offThreadStreamDraftsRef.current[threadId]) {
        return;
      }
      let liveTurn: LiveTurnSnapshot | null = null;
      try {
        const r = (await shell.invoke('chat:liveTurn', threadId)) as {
          ok?: boolean;
          liveTurn?: LiveTurnSnapshot | null;
        };
        liveTurn = r?.liveTurn ?? null;
      } catch {
        liveTurn = null;
      }
      // info 拉取期间已切走：不动当前可见缓冲
      if (currentIdRef.current !== threadId) {
        return;
      }
      if (liveTurn && applyLiveTurnSnapshot(threadId, liveTurn)) {
        return;
      }
      // info 无快照可恢复：清空可见缓冲，避免残留其他线程的正文/思考/工具块
      streamingStore.flush();
      setStreaming('');
      setStreamingThinking('');
      resetLiveAgentBlocks();
    },
    [
      shell,
      applyLiveTurnSnapshot,
      currentIdRef,
      offThreadStreamDraftsRef,
      setStreaming,
      setStreamingThinking,
      resetLiveAgentBlocks,
    ],
  );

  /** 切回仍在后台运行的线程时，恢复暂停态；若有离屏累积草稿则一并铺回 UI */
  const restoreInFlightThreadUiIfNeeded = useCallback(
    (threadId: string) => {
      if (!ipcInFlightChatThreadIdRef.current.has(threadId)) {
        return;
      }
      const draft = offThreadStreamDraftsRef.current[threadId];
      if (draft) {
        streamingStore.flush();
        setStreaming(draft.streaming);
        setStreamingThinking(draft.streamingThinking);
        const normalized = ensureDraftHasLiveBlocks(draft);
        setLiveAssistantBlocks(() =>
          structuredClone(normalized.liveAssistantBlocks),
        );
        delete offThreadStreamDraftsRef.current[threadId];
        // 恢复本轮流计时：缺失时以当前时刻兜底，保证「正在思考」实时卡片与耗时可见
        streamStartedAtRef.current = draft.startedAt ?? Date.now();
        firstTokenAtRef.current = draft.firstTokenAt ?? null;
      }
      // info 主进程实时快照为权威来源：草稿只累积到离开时刻，切回后补齐期间的增量；
      // info 无草稿（新建会话离开 / 窗口重进）时同样据此恢复，不再无条件清空已恢复内容
      void restoreInFlightLiveTurnFromMain(threadId);
      streamThreadRef.current = threadId;
      setAwaitingReply(true);
      setStreamingThreadId(threadId);
    },
    [
      setStreaming,
      setStreamingThinking,
      setLiveAssistantBlocks,
      setAwaitingReply,
      setStreamingThreadId,
      streamStartedAtRef,
      firstTokenAtRef,
      streamThreadRef,
      ipcInFlightChatThreadIdRef,
      offThreadStreamDraftsRef,
      restoreInFlightLiveTurnFromMain,
    ],
  );

  /**
   * 切回/重开仍在生成的线程时，用主进程实时快照重放正文/思考/工具卡片。
   * 覆盖窗口关闭重进、切换会话两条路径（渲染层本地流式缓冲随窗口/会话切换丢失）。
   */
  const restoreLiveTurnIfNeeded = useCallback(
    (threadId: string, liveTurn?: LiveTurnSnapshot) => {
      if (!liveTurn || liveTurn.threadId !== threadId) {
        return;
      }
      // info 窗口内已有离屏草稿时优先用草稿（累积到此的增量比快照更新），避免内容倒退
      if (offThreadStreamDraftsRef.current[threadId]) {
        return;
      }
      applyLiveTurnSnapshot(threadId, liveTurn);
    },
    [applyLiveTurnSnapshot, offThreadStreamDraftsRef],
  );

  /** 设置某线程的用户输入请求 */
  const setRootUserInputRequest = useCallback(
    (threadId: string, request: AgentUserInputRequest | null) => {
      if (!threadId) {
        return;
      }
      setRootUserInputRequestsByThread((prev) => {
        if (!request) {
          if (!prev[threadId]) {
            return prev;
          }
          const next = { ...prev };
          delete next[threadId];
          return next;
        }
        return {
          ...prev,
          [threadId]: request,
        };
      });
    },
    [],
  );

  /** 清除指定（或全部）线程的用户输入请求 */
  const clearRootUserInputRequest = useCallback(
    (threadId?: string | null) => {
      if (!threadId) {
        setRootUserInputRequestsByThread({});
        return;
      }
      setRootUserInputRequest(threadId, null);
    },
    [setRootUserInputRequest],
  );

  /** 按请求 id 精确撤卡（主进程提问门落定/取消事件驱动，防误清同线程已更新的新请求） */
  const dismissRootUserInputRequest = useCallback(
    (threadId: string, requestId: string) => {
      if (!threadId) {
        return;
      }
      setRootUserInputRequestsByThread((prev) => {
        const current = prev[threadId];
        if (!current || current.requestId !== requestId) {
          return prev;
        }
        const next = { ...prev };
        delete next[threadId];
        return next;
      });
    },
    [],
  );

  /** 挂起交互门快照（与主进程 agentInteractionCore.PendingInteractionSnapshot 形状一致） */
  type PendingInteractionSnapshot =
    | {
        kind: 'tool_approval';
        id: string;
        threadId: string;
        createdAt: number;
        request: {
          approvalId: string;
          toolName: string;
          command?: string;
          path?: string;
        };
        agentId?: string;
        interrupted?: boolean;
        interruptedReason?: string;
      }
    | {
        kind: 'user_input';
        id: string;
        threadId: string;
        createdAt: number;
        request: import('../../../../../agent-chat/src/types/agentSessionTypes').AgentUserInputRequest;
        interrupted?: boolean;
        interruptedReason?: string;
      }
    | {
        kind: 'plan_question';
        id: string;
        threadId: string;
        createdAt: number;
        request: { requestId: string; question: PlanQuestion };
        interrupted?: boolean;
        interruptedReason?: string;
      }
    | {
        kind: 'mistake_limit';
        id: string;
        threadId: string;
        createdAt: number;
        request: {
          recoveryId: string;
          consecutiveFailures: number;
          threshold: number;
        };
        interrupted?: boolean;
        interruptedReason?: string;
      }
    | {
        kind: 'first_chunk_gate';
        id: string;
        threadId: string;
        createdAt: number;
        request: {
          gateId: string;
          warnMs: number;
          terminateMs: number;
        };
        interrupted?: boolean;
        interruptedReason?: string;
      };

  /**
   * 拉取并恢复当前线程的挂起交互门（跨线程切换/窗口刷新后审批卡重绘的数据源）。
   * 空档位时清上一线程残留卡；await 期间线程已切换时丢弃结果（与 loadMessages stale 语义一致）。
   */
  const hydratePendingInteractions = useCallback(
    async (threadId: string) => {
      if (!shell || !threadId) {
        return;
      }
      /** 门恢复态标注（interrupted/降级原因；仅快照恢复态条目携带，活 waiter 不带） */
      const interruptedFields = (item: PendingInteractionSnapshot) => ({
        ...(item.interrupted ? { interrupted: true } : {}),
        ...(item.interruptedReason
          ? { interruptedReason: item.interruptedReason }
          : {}),
      });
      let r: { ok?: boolean; items?: PendingInteractionSnapshot[] } | null =
        null;
      try {
        r = (await shell.invoke('chat:pendingInteractions', threadId)) as {
          ok?: boolean;
          items?: PendingInteractionSnapshot[];
        } | null;
      } catch {
        return;
      }
      if (!r?.ok || !Array.isArray(r.items)) {
        return;
      }
      if (currentIdRef.current !== threadId) {
        return;
      }
      const kinds = new Set<string>();
      for (const item of r.items) {
        kinds.add(item.kind);
        if (item.kind === 'tool_approval') {
          setToolApprovalRequest({
            approvalId: item.request.approvalId,
            toolName: item.request.toolName,
            ...(item.request.command ? { command: item.request.command } : {}),
            ...(item.request.path ? { path: item.request.path } : {}),
            ...(item.agentId ? { agentId: item.agentId } : {}),
            ...interruptedFields(item),
          });
        } else if (item.kind === 'plan_question') {
          setPlanQuestion({
            ...item.request.question,
            ...interruptedFields(item),
          });
          setPlanQuestionRequestId(item.request.requestId);
        } else if (item.kind === 'user_input') {
          setRootUserInputRequest(threadId, {
            ...item.request,
            ...interruptedFields(item),
          });
        } else if (item.kind === 'mistake_limit') {
          setMistakeLimitRequest({
            ...item.request,
            ...interruptedFields(item),
          });
        } else if (item.kind === 'first_chunk_gate') {
          setFirstChunkGateRequest({
            ...item.request,
            ...interruptedFields(item),
          });
        }
      }
      // info 竞态保护：查询响应返回时若本线程仍有活流（in-flight 路由表含本线程），跳过「清空缺失门」。
      // info 活流事件（审批/提问/错误上限）可能在查询发出后到达并置门，无条件清除会抹掉新置的门；
      // info 非活流场景（线程切换/窗口刷新/空闲线程）保留原「清上一线程残留卡」语义。
      if (!ipcInFlightChatThreadIdRef.current.has(threadId)) {
        if (!kinds.has('tool_approval')) {
          setToolApprovalRequest(null);
        }
        if (!kinds.has('plan_question')) {
          setPlanQuestion(null);
          setPlanQuestionRequestId(null);
        }
        if (!kinds.has('user_input')) {
          setRootUserInputRequest(threadId, null);
        }
        if (!kinds.has('mistake_limit')) {
          setMistakeLimitRequest(null);
        }
        if (!kinds.has('first_chunk_gate')) {
          setFirstChunkGateRequest(null);
        }
      }
    },
    [
      shell,
      currentIdRef,
      ipcInFlightChatThreadIdRef,
      setToolApprovalRequest,
      setPlanQuestion,
      setPlanQuestionRequestId,
      setRootUserInputRequest,
      setMistakeLimitRequest,
      setFirstChunkGateRequest,
    ],
  );

  /**
   * 外部焦点登记同步（threads_focus_changed 定向推送消费）：同步改写 currentIdRef
   * 让后续门事件立即命中门控，并更新 currentId 状态触发 loadMessages → 待决交互恢复；
   * 空值直接忽略（焦点清空登记不迁移本地展示），同值 setState 由 React bail out 幂等收敛
   */
  const applyExternalFocus = useCallback(
    (threadId: string | null) => {
      if (!threadId) {
        return;
      }
      // 是否发生真实切换（同线程焦点广播不得打断正在编辑的内联重发）
      const threadChanged = shouldResetInlineResendOnThreadChange(currentIdRef.current, threadId);
      currentIdRef.current = threadId;
      setCurrentId(threadId);
      if (threadChanged) {
        // info 外部切线程时重置内联编辑态，避免旧线程编辑胶囊残留在新线程消息区
        setResendFromUserIndex(null);
        setResendMessageId(null);
        setInlineResendSegments([]);
      }
    },
    [setCurrentId, currentIdRef, setInlineResendSegments, setResendFromUserIndex, setResendMessageId],
  );

  /** 待决交互兜底拉取（订阅层挂载时调用一次；hydrate 幂等可重复执行） */
  const recoverPendingInteractions = useCallback(
    (threadId: string | null) => {
      void hydratePendingInteractions(threadId ?? '');
    },
    [hydratePendingInteractions],
  );

  /** 清空 Plan 澄清问题及其请求 id */
  const clearPlanQuestion = useCallback(() => {
    setPlanQuestion(null);
    setPlanQuestionRequestId(null);
  }, [setPlanQuestion, setPlanQuestionRequestId]);

  const { sendMessage, abortActiveStream, continueTurn } = useStreamingChatControls({
    shell,
    currentId,
    setCurrentId,
    // info 中止目标解析与「等后台任务」标记：停止生成据此打到正确的线程并收敛壳头
    streamingThreadId,
    markAwaitingAsyncWork,
    loadMessages,
    refreshThreads,
    restoreAgentSession,
    defaultModel,
    // info 会话级模型覆盖透传：内层发送解析链与外层同口径，会话选择的模型不再被全局默认屏蔽
    currentThreadModelId,
    composerMode,
    selectedKnowledgeBaseIds: composerKnowledgeBases.selectedIds,
    teamSettings,
    modelEntries,
    speedByModelId,
    resendFromUserIndex,
    setResendFromUserIndex,
    resendMessageId,
    setResendMessageId,
    setInlineResendSegments,
    setComposerSegments,
    setMessages,
    setMessagesThreadId,
    // info 消息列表归属线程读取 ref（编辑重发按显示列表线程定位，防 currentId 错位）
    messagesThreadIdRef,
    setStreamingThinking,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    beginStream,
    resetStreamingSession,
    clearInFlightIpcRouting,
    ipcInFlightChatThreadIdRef,
    ipcStreamNonceRef,
    offThreadStreamDraftsRef,
    flashComposerAttachErr,
    t,
    clearAgentReviewForThread,
    clearRootUserInputRequest,
    startTeamSession,
    clearPlanQuestion,
    clearMistakeLimitRequest: () => setMistakeLimitRequest(null),
    planBuildPendingMarkerRef,
    setAwaitingReply,
    setStreamingThreadId,
    streamStartedAtRef,
    // info 编码 CLI ACP 绑定表（T20 发送分流数据源）
    codeCliAcpBindingsRef,
  });

  useStreamingChatSubscription({
    shell,
    composerMode,
    streamThreadRef,
    ipcInFlightChatThreadIdRef,
    ipcStreamNonceRef,
    offThreadStreamDraftsRef,
    streamingToolPreviewClearTimerRef,
    setStreamingToolPreview,
    setLiveAssistantBlocks,
    markFirstToken,
    setStreaming,
    setStreamingThinking,
    // info 后台任务续跑轮进行态恢复（async_job_update 事件重挂路由时使用）
    setAwaitingReply,
    setStreamingThreadId,
    // info 「等后台任务」标记写入：dart 的 done/async_job_update/queue_dispatched/error 据此收敛壳头
    markAwaitingAsyncWork,
    // info 通用续跑流内提示写入：continuation_scheduled 置位 / done 清除
    setContinuationNoticeByThread,
    setToolApprovalRequest,
    setCfgApprovalRequest,
    setRootUserInputRequest,
    dismissRootUserInputRequest,
    setPlanQuestion,
    setPlanQuestionRequestId,
    setMistakeLimitRequest,
    setFirstChunkGateRequest,
    t,
    showTransientToast,
    recordThoughtSeconds,
    setLastTurnUsage,
    setThreadContextUsage: setContextUsageByThread,
    resetStreamingSession,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    setFileChangesDismissed,
    setDismissedFiles,
    planBuildPendingMarkerRef,
    currentIdRef,
    setExecutedPlanKeys,
    setAgentReviewPendingByThread,
    setMessages,
    setMessagesThreadId,
    clearRootUserInputRequest,
    setParsedPlan,
    reconcilePlanFromExecutionTodos,
    setPlanFilePath,
    setPlanFileRelPath,
    loadMessages,
    refreshThreads,
    restoreAgentSession,
    applyTeamPayload,
    syncTeamSessionIfDrifted,
    markThreadUnread: markAgentThreadUnread,
    workspaceRoot: workspace,
    // info 外部焦点登记同步（threads_focus_changed 消费）与挂载待决交互兜底拉取
    applyExternalFocus,
    recoverPendingInteractions,
    // info 编码 CLI ACP 事件接入（T21：gen 门控初始值；折叠写入 acpStreamStore，T22 订阅组件消费）
    codeCliAcpBindingsRef,
  });

  /** 当前布局模式（agent / editor）：非 surface 窗口首帧按启动偏好同步解析（防首帧闪切） */
  const [layoutModeState, setLayoutModeState] = useState<LayoutMode>(() => {
    if (layoutPinnedBySurface && appSurface) {
      return appSurface;
    }
    const pref = readStartupWindowPreference();
    if (pref === 'agent' || pref === 'editor') {
      return pref;
    }
    // info system（跟随上次关闭）：读本地布局记录，无记录回落 agent
    return readStoredShellLayoutModeFromKey(shellLayoutStorageKey);
  });
  // info surface 窗口布局固定：任何运行时切换（打开文件/恢复会话等）在 surface 窗口一律不生效，
  // 修复「agent surface 窗口被启动期链路切成 editor 布局」的回归
  const setLayoutMode = useCallback<React.Dispatch<React.SetStateAction<LayoutMode>>>(
    (action) => {
      if (layoutPinnedBySurface) {
        return;
      }
      setLayoutModeState(action);
    },
    [layoutPinnedBySurface],
  );
  /** 生效布局（surface 窗口恒为 surface 值，兜底防御渲染路径旁路） */
  const layoutMode: LayoutMode = layoutPinnedBySurface && appSurface ? appSurface : layoutModeState;
  /** 首启布局决策是否已完成（避免水合前的宿主聚焦覆盖已保存布局） */
  const shellInitDoneRef = useRef(false);
  // info 宿主重新获得焦点时同步“上次布局”：独立 Editor 窗口关闭后不继续沿用 Editor
  useEffect(() => {
    if (layoutPinnedBySurface) {
      return;
    }
    const recordLayout = () => {
      if (!shellInitDoneRef.current || !isLocalStoreHydrated()) {
        return;
      }
      writeStoredShellLayoutMode(layoutMode, DEFAULT_SHELL_LAYOUT_MODE_KEY);
    };
    window.addEventListener('focus', recordLayout);
    return () => window.removeEventListener('focus', recordLayout);
  }, [layoutMode, layoutPinnedBySurface]);
  /** editor 布局分流：打开文件夹/最近文件夹新开独立 editor 窗口（按当前生效布局判定，替代原 surface 判定） */
  const isEditorLayout = isEditorOpenEntryLayout(layoutMode);
  /** 扩展宿主服务编排状态（编辑器区在 initialize 完成前不挂 Monaco 面板） */
  const extHostBootStatus = useSyncExternalStore(
    subscribeExtHostBootStatus,
    getExtHostBootStatus,
    getExtHostBootStatus,
  );
  // 进入编辑器布局时触发扩展服务编排（入口已触发的场景幂等短路）
  useEffect(() => {
    if (isEditorLayout) {
      void startExtHostBootstrap();
    }
  }, [isEditorLayout]);
  // 设置页打开或过渡中隐藏扩展底部状态栏，避免遮挡设置内容
  useEffect(() => {
    if (!isEditorLayout) {
      return;
    }
    if (settingsPageOpen || settingsOpenPending) {
      undockExtWorkbench();
      return;
    }
    dockExtWorkbench();
  }, [isEditorLayout, settingsPageOpen, settingsOpenPending]);
  // 服务就绪或失败降级后允许挂载编辑器；加载中显示占位，避免 Monaco 抢先初始化服务
  // info 门禁语义：服务图到达终态（官方 initialize 成功/失败落定）才放行编辑器挂载；
  // info 引导「failed」可能只是包装超时（initialize 仍在后台），由守卫模块轮询真实落定
  const [editorMountReady, setEditorMountReady] = useState(false);
  useEffect(() => {
    if (!isEditorLayout || extHostBootStatus === 'loading') {
      return undefined;
    }
    // info 订阅终态：落定即放行；悬挂超限保持骨架屏（创建编辑器有服务集合被桩冻结的风险）
    let unsubscribe: (() => void) | null = null;
    let disposed = false;
    void import('../extensions/monacoServiceGraphReady').then((mod) => {
      if (disposed) {
        return;
      }
      unsubscribe = mod.subscribeMonacoServiceGraphReady((ok) => {
        if (!disposed && ok) {
          setEditorMountReady(true);
        }
      });
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [isEditorLayout, extHostBootStatus]);
  // info 非 editor 布局（agent 主窗口等）不涉及编辑器挂载，直接视为就绪
  const editorMountAllowed = !isEditorLayout || editorMountReady;

  // info Monaco 运行时激活版本：monacoSetup 在官方服务图就绪后登记运行时，激活后重新应用当前外观主题
  const [monacoRuntimeVersion, setMonacoRuntimeVersion] = useState(0);
  useEffect(
    () => subscribeMonacoRuntime(() => setMonacoRuntimeVersion((value) => value + 1)),
    [],
  );

  // 外观变化时在 Monaco 运行时激活后注册派生主题（壳体只算主题名，defineTheme 必须留给 Monaco 模块）
  // info 未激活时不主动 import，保持首屏不拉 Monaco；激活后按当前外观补注册主题
  useEffect(() => {
    if (!getMonacoRuntime()) {
      return undefined;
    }
    let cancelled = false;
    const aligned = resolveAppearanceForScheme(appearanceSettings, effectiveScheme);
    void import('../../../../../agent-chat/src/utils/monacoSetup').then((setup) => {
      if (!cancelled) {
        setup.ensureEditorThemeForAppearance(aligned, effectiveScheme);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [appearanceSettings, effectiveScheme, monacoRuntimeVersion]);
  /** 双窗口布局可用性（agent/editor 布局窗口是否存在） */
  const [layoutWindowAvailability, setLayoutWindowAvailability] = useState<
    Record<LayoutMode, boolean>
  >({
    agent: false,
    editor: false,
  });
  /** 编辑器左侧栏当前视图 */
  const [editorLeftSidebarView, setEditorLeftSidebarView] =
    useState<EditorLeftSidebarView>('explorer');
  /** Agent 侧栏工作区排序 */
  const [agentWorkspaceOrder, setAgentWorkspaceOrder] = useState<string[]>([]);
  /** UI 缩放倍率 */
  const [uiZoom, setUiZoom] = useState(1);
  const {
    openTabs,
    setOpenTabs,
    filePath,
    setFilePath,
    getEditorValue,
    setEditorValue,
    editorInlineDiffByPath,
    setEditorInlineDiffByPath,
    saveToastKey,
    setSaveToastKey,
    saveToastVisible,
    setSaveToastVisible,
    editorTerminalVisible,
    setEditorTerminalVisible,
    editorTerminalHeightPx,
    setEditorTerminalHeightPx,
    editorTerminalSessions,
    setEditorTerminalSessions,
    activeEditorTerminalId,
    setActiveEditorTerminalId,
    monacoEditorRef,
    editorLoadRequestRef,
    pendingEditorHighlightRangeRef,
    revealTick,
    bumpReveal,
    editorTerminalHeightLsKey,
  } = useEditorTabs({ isolatedEditorSurface: appSurface === 'editor' });

  // ---- 编辑器分组网格：grid 布局 + 组服务（状态 owner，桥接旧全局 activeTabId 语义） ----
  const editorGridLayout = useGridLayout('g1');
  const editorGroupsApi = useEditorGroupsCore({
    openTabs,
    grid: editorGridLayout,
    // info closeEmptyGroups 接线：关闭组内最后一个编辑器后自动回收空组（VS Code 默认 true）
    closeEmptyGroups: editorSettings?.closeEmptyGroups,
  });

  // ---- 布局持久化：按工作区恢复/保存；切换工作区先落盘旧布局再清理 ----
  // info 恢复快照暂存 ref：tab 实体补建依赖 openFileInTab（声明于下方 useFileOperations），
  // info 由其后的独立 effect 消费，避免本 effect 直接引用造成使用先于声明
  const layoutRestoreRef = useRef(false);
  const layoutTabsRestoredRef = useRef(false);
  const pendingLayoutRestoreRef = useRef<SavedEditorLayout | null>(null);
  /** 恢复快照的待预载内容清单（tabId/rel/rootKey）：由 loadTabContent 消费，确定性落地面板内容 */
  const pendingRestorePreloadRef = useRef<Array<{ tabId: string; rel: string; rootKey: string | undefined }>>([]);
  /** 当前编辑器布局已归属的工作区键（null=欢迎页；切换时用于一次性恢复与旧布局落盘判定） */
  const layoutWorkspaceKeyRef = useRef<string | null>(null);
  /** 当前布局快照：工作区切换/卸载时在状态清理前落盘旧工作区标签布局 */
  const layoutGroupsSnapshotRef = useRef(editorGroupsApi.groups);
  const layoutGridSnapshotRef = useRef(editorGridLayout.root);
  const layoutActiveGroupSnapshotRef = useRef(editorGroupsApi.activeGroupId);
  layoutGroupsSnapshotRef.current = editorGroupsApi.groups;
  layoutGridSnapshotRef.current = editorGridLayout.root;
  layoutActiveGroupSnapshotRef.current = editorGroupsApi.activeGroupId;
  /** 旧工作区上下文（切换清理时按旧根/旧 folders 释放模型，避免按新根算出错误 URI） */
  const previousWorkspaceContextRef = useRef<{ root: string | null; folders: YunaFolder[] } | null>(null);
  useLayoutEffect(
    () => () => {
      previousWorkspaceContextRef.current = { root: workspace, folders };
    },
    [workspace, folders]
  );

  /** 将当前布局快照写到指定工作区根（切换/卸载时也复用清理前快照） */
  const persistEditorLayoutForRoot = useCallback((root: string | null | undefined) => {
    if (!root) {
      return;
    }
    const storageKey = editorLayoutStorageKeyFor(root);
    if (!storageKey) {
      return;
    }
    // info Git 错误虚拟文档不参与布局持久化（内容仅在内存，重启即失效）
    const groups = layoutGroupsSnapshotRef.current
      .map((g) => ({
        id: g.id,
        tabIds: g.tabIds.filter((tid) => !isGitErrorDocId(tid)),
        activeTabId: g.activeTabId,
        mru: g.mru,
        previewTabId: g.previewTabId ?? null,
        pinnedTabIds: g.pinnedTabIds ?? [],
        stickyTabIds: g.stickyTabIds ?? [],
        locked: g.locked === true,
      }))
      .filter((g) => g.tabIds.length > 0);
    const grid = serializeGrid(layoutGridSnapshotRef.current);
    // info 保存侧收敛：复用 load 端相同净化剪除无组孤儿叶并回退悬空活动组，写侧不再产出脏布局
    // info（组数据全空时净化返回 null，落原始快照交由 load 端兜底回落全新单组）
    const cleaned = sanitizeSavedLayout(grid, groups, layoutActiveGroupSnapshotRef.current);
    saveEditorLayout(storageKey, {
      version: 2,
      grid: cleaned?.grid ?? grid,
      activeGroupId: cleaned?.activeGroupId ?? layoutActiveGroupSnapshotRef.current,
      groups: (cleaned?.groups ?? groups) as typeof groups,
    });
  }, []);

  // 工作区切换/窗口卸载：先把旧工作区布局落盘，再由下方切换 effect 清理编辑器状态
  useEffect(() => {
    const rootAtMount = workspace;
    return () => {
      if (!rootAtMount) {
        return;
      }
      if (layoutWorkspaceKeyRef.current !== normWorkspaceRootKey(rootAtMount)) {
        return;
      }
      persistEditorLayoutForRoot(rootAtMount);
    };
  }, [workspace, persistEditorLayoutForRoot]);

  // 布局变化防抖 800ms 保存（多根序列化到窗口本地态）
  useEffect(() => {
    if (!workspace || !layoutRestoreRef.current) {
      return;
    }
    // info 保存键与恢复键同口径（按工作区根派生），保证「关窗后重开」命中同一份布局
    const timer = window.setTimeout(() => {
      persistEditorLayoutForRoot(workspace);
    }, 800);
    return () => {
      window.clearTimeout(timer);
    };
  }, [workspace, editorGridLayout.root, editorGroupsApi.activeGroupId, editorGroupsApi.groups, persistEditorLayoutForRoot]);
  /** 活动组的活动 tab（替代旧全局 activeTabId） */
  const activeTabId = editorGroupsApi.bridgeActiveTabId;
  /** 组感知的 tab 激活：写活动组 activeTabId + mru（替代旧全局 setActiveTabId） */
  const setActiveTabId = useCallback(
    (tabId: string | null) => {
      editorGroupsApi.setActiveTabId(tabId);
    },
    [editorGroupsApi],
  );
  /** Monaco diff 编辑器变更监听句柄 */
  const monacoDiffChangeDisposableRef = useRef<{ dispose(): void } | null>(
    null,
  );
  /** 卸载时释放 diff 监听句柄 */
  useEffect(() => () => monacoDiffChangeDisposableRef.current?.dispose(), []);

  /** 是否存在未保存标签（dirty 或持有 draft），驱动 beforeunload 拦截 */
  const hasDirtyEditorTabs = useMemo(
    () => openTabs.some((tab) => tab.dirty || typeof tab.draft === 'string'),
    [openTabs],
  );
  // info 任一标签未保存时拦截窗口关闭：渲染层 beforeunload 触发 Electron will-prevent-unload，阻止页面卸载（窗口不关闭）
  useEffect(() => {
    if (!hasDirtyEditorTabs) {
      return;
    }
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // info Chromium 要求 returnValue 赋值才稳定触发卸载拦截（含 web 预览环境）
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasDirtyEditorTabs]);

  /** 工作区选择器展开状态 */
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  /** 快速打开面板展开状态 */
  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  /** 快速打开初始关键字 */
  const [quickOpenSeed, setQuickOpenSeed] = useState('');
  /** 归档会话检索弹窗展开状态 */
  const [archiveSearchOpen, setArchiveSearchOpen] = useState(false);

  /** 快速打开面板打开时确保文件索引已加载 */
  useEffect(() => {
    if (!quickOpenOpen || !workspace) {
      return;
    }
    void ensureWorkspaceFileListLoaded();
  }, [quickOpenOpen, workspace, ensureWorkspaceFileListLoaded]);
  /** quickOpen % 模式注入的一次性侧栏搜索词（search 视图激活时消费并清空） */
  const [sidebarSearchDraft, setSidebarSearchDraft] = useState('');
  /** 终端创建防重入锁 */
  const editorTerminalCreateLockRef = useRef(false);
  // 待登记的 shell integration nonce（会话创建期间暂存，成功后按会话 id 登记）
  const pendingShellIntegrationNonceRef = useRef<string | null>(null);
  /** 当前窗口 editor 终端会话镜像（工作区切换时同步终止，避免闭包读取陈旧值） */
  const editorTerminalSessionsRef = useRef<EditorPtySession[]>([]);
  editorTerminalSessionsRef.current = editorTerminalSessions;
  /** editor 终端工作区代次（切换/关闭时递增，丢弃过期创建结果） */
  const editorTerminalWorkspaceEpochRef = useRef(0);
  const terminalMenuRef = useRef<HTMLDivElement>(null);
  const fileMenuRef = useRef<HTMLDivElement>(null);
  const editMenuRef = useRef<HTMLDivElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const windowMenuRef = useRef<HTMLDivElement>(null);
  const helpMenuRef = useRef<HTMLDivElement>(null);
  const {
    fileMenuOpen,
    editMenuOpen,
    viewMenuOpen,
    windowMenuOpen,
    terminalMenuOpen,
    helpMenuOpen,
    menus: menubarMenus,
    toggleMenubarMenu,
    setMenubarMenu,
    setTerminalMenuOpen,
  } = useMenubarMenuReducer();
  /** 窗口最大化状态 */
  const [windowMaximized, setWindowMaximized] = useState(false);
  /** 编辑器内聊天历史菜单展开状态 */
  const [editorThreadHistoryOpen, setEditorThreadHistoryOpen] = useState(false);
  /** 编辑器内"更多"菜单展开状态 */
  const [editorChatMoreOpen, setEditorChatMoreOpen] = useState(false);
  /** 编辑器布局后台任务抽屉展开状态 */
  const [asyncJobsDrawerOpen, setAsyncJobsDrawerOpen] = useState(false);
  /** 后台任务抽屉会话过滤（null 时跟随当前会话） */
  const [asyncJobsDrawerThreadId, setAsyncJobsDrawerThreadId] = useState<string | null>(null);
  /** 后台任务抽屉定位任务 id（从回复操作栏或 toast 打开时携带） */
  const [asyncJobsFocusJobId, setAsyncJobsFocusJobId] = useState<string | null>(null);
  const editorHistoryMenuRef = useRef<HTMLDivElement>(null);
  const editorMoreMenuRef = useRef<HTMLDivElement>(null);
  /** 用户主目录路径 */
  const [homePath, setHomePath] = useState('');
  /** 左右侧栏宽度 */
  const [railWidths, setRailWidths] = useState(() => {
    const s = readSidebarLayout(sidebarLayoutStorageKey);
    return clampSidebarLayout(s.left, s.right);
  });
  /** 左侧栏展开状态 */
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(true);
  useEffect(() => {
    const toggle = (): void => setLeftSidebarOpen((value) => !value);
    window.addEventListener('yuna:dsh-layout-toggle-sidebar', toggle);
    return () => window.removeEventListener('yuna:dsh-layout-toggle-sidebar', toggle);
  }, []);
  /** 新建线程回调 ref（供托盘命令等旁路触发） */
  const onNewThreadRef = useRef<() => Promise<void>>(async () => {});
  const composerRichHeroRef = useRef<HTMLDivElement>(null);
  const composerRichBottomRef = useRef<HTMLDivElement>(null);
  const composerRichInlineRef = useRef<HTMLDivElement>(null);
  /** 底部 composer 测高延后到 rAF，避免与虚拟列表等同步读布局挤在同一任务里触发 forced reflow */
  const composerRichAutoHeightRafRef = useRef<number | null>(null);
  const inlineResendRootRef = useRef<HTMLDivElement | null>(null);
  /** 关闭 @ 菜单最新回调（供外点关闭使用） */
  const closeAtMenuLatestRef = useRef<() => void>(() => {});
  const plusAnchorHeroRef = useRef<HTMLDivElement>(null);
  const plusAnchorBottomRef = useRef<HTMLDivElement>(null);
  const plusAnchorInlineRef = useRef<HTMLDivElement>(null);
  const modelPillHeroRef = useRef<HTMLDivElement>(null);
  const modelPillBottomRef = useRef<HTMLDivElement>(null);
  const modelPillInlineRef = useRef<HTMLDivElement>(null);
  const composerGitBranchAnchorRef = useRef<HTMLButtonElement>(null);
  /** Plus 菜单锚点槽位 */
  const [plusMenuAnchorSlot, setPlusMenuAnchorSlot] =
    useState<ComposerAnchorSlot>('bottom');
  /** 模型选择菜单锚点槽位 */
  const [modelPickerAnchorSlot, setModelPickerAnchorSlot] =
    useState<ComposerAnchorSlot>('bottom');

  /** 回应工具审批请求（同意/拒绝；scope 存在时主进程记录会话内同类操作免审批） */
  const respondToolApproval = useCallback(
    async (approved: boolean, scope?: 'session') => {
      if (!shell) {
        return;
      }
      const req = toolApprovalRequest;
      if (!req) {
        return;
      }
      try {
        const resp = (await shell.invoke('agent:toolApprovalRespond', {
          approvalId: req.approvalId,
          approved,
          ...(scope ? { scope } : {}),
        })) as { ok?: boolean } | null;
        // info 主进程确认响应成功后才清卡（函数式更新按 id 匹配，防误清活门提升后的新卡）；失败保留卡供重试
        if (resp?.ok !== false) {
          setToolApprovalRequest((cur) =>
            cur && cur.approvalId === req.approvalId ? null : cur,
          );
        }
      } catch {
        /* invoke 异常时保留卡片，用户可重试 */
      }
    },
    [shell, toolApprovalRequest, setToolApprovalRequest],
  );

  /** cfg 设置写审批提交中（禁用卡片按钮防重复提交） */
  const [cfgApprovalSubmitting, setCfgApprovalSubmitting] = useState(false);

  /** 回应 cfg 设置写审批（once/session/deny） */
  const respondCfgApproval = useCallback(
    async (decision: CfgApprovalDecision) => {
      if (!shell) {
        return;
      }
      const req = cfgApprovalRequest;
      if (!req) {
        return;
      }
      setCfgApprovalSubmitting(true);
      try {
        const resp = (await shell.invoke('agent:cfgApprovalRespond', {
          approvalId: req.approvalId,
          decision,
        })) as { ok?: boolean } | null;
        // info 主进程确认响应成功后才清卡（失败保留卡供重试）
        if (resp?.ok !== false) {
          setCfgApprovalRequest((cur) =>
            cur && cur.approvalId === req.approvalId ? null : cur,
          );
        }
      } catch {
        /* invoke 异常时保留卡片，用户可重试 */
      } finally {
        setCfgApprovalSubmitting(false);
      }
    },
    [shell, cfgApprovalRequest, setCfgApprovalRequest],
  );

  /** 审批卡「始终允许」：写入工具权限规则（allow）后放行本次调用 */
  const handleAllowAlwaysToolApproval = useCallback(async () => {
    const req = toolApprovalRequest;
    if (!shell || !req) {
      return;
    }
    try {
      const nextRules = [
        ...(mergedAgentCustomization.toolPermissionRules ?? []),
        {
          behavior: 'allow' as const,
          toolName: req.toolName,
          id: globalThis.crypto?.randomUUID?.() ?? `tpr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          ...(req.command ? { ruleContent: req.command } : {}),
          ...(req.path ? { ruleContent: req.path } : {}),
        },
      ];
      const rules = dedupeToolPermissionRules(nextRules);
      onChangeMergedAgentCustomization({
        ...mergedAgentCustomization,
        toolPermissionRules: rules,
      });
      // info 规则即时落盘（不依赖 500ms debounce）：主进程每次工具调用读磁盘快照判定，
      // info 防模型在窗口内立即重发同类命令时新规则尚未写入而再次弹卡
      await shell.invoke('settings:set', {
        agent: { toolPermissionRules: rules },
      });
      await respondToolApproval(true);
    } catch {
      /* 写入失败时保留卡片，用户可重试 */
    }
  }, [shell, toolApprovalRequest, mergedAgentCustomization, onChangeMergedAgentCustomization, respondToolApproval]);

  /** 回应错误上限恢复请求（继续/停止/提示） */
  const respondMistakeLimit = useCallback(
    async (action: 'continue' | 'stop' | 'hint', hint?: string) => {
      if (!shell) {
        return;
      }
      const req = mistakeLimitRequest;
      if (!req) {
        return;
      }
      setMistakeLimitRequest(null);
      try {
        await shell.invoke('agent:mistakeLimitRespond', {
          recoveryId: req.recoveryId,
          action,
          hint: hint ?? '',
        });
      } catch {
        /* ignore */
      }
    },
    [shell, mistakeLimitRequest, setMistakeLimitRequest],
  );

  /** 回应首包预警决策（继续等待/立即终止） */
  const respondFirstChunkGate = useCallback(
    async (action: 'continue' | 'stop') => {
      if (!shell) {
        return;
      }
      const req = firstChunkGateRequest;
      if (!req) {
        return;
      }
      setFirstChunkGateRequest(null);
      try {
        await shell.invoke('agent:firstChunkGateRespond', {
          gateId: req.gateId,
          action,
        });
      } catch {
        /* ignore */
      }
    },
    [shell, firstChunkGateRequest, setFirstChunkGateRequest],
  );

  /** 卸载时清理流式工具预览的延迟清除定时器（经 effect 内局部别名读取最新 timer 值） */
  useEffect(() => {
    const timerRef = streamingToolPreviewClearTimerRef;
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [streamingToolPreviewClearTimerRef]);

  // setComposerMode 已在 useComposer 内按会话槽持久化，直接别名复用
  const setComposerModePersist = setComposerMode;

  /** 打开设置页并收起弹出菜单（nav 可为新/旧导航 id，重定向在设置页内解析） */
  const openSettingsPage = useCallback(
    (nav: SettingsNavRequest) => {
      setModelPickerOpen(false);
      setPlusMenuOpen(false);
      openSettingsPageBase(nav);
    },
    [openSettingsPageBase],
  );

  /** 订阅外部（托盘/主进程）打开设置页指定导航的请求（新/旧 id 均接受，重定向在设置页内解析） */
  useEffect(() => {
    const unsub = window.yunaShell?.subscribeOpenSettingsNav?.((nav) => {
      if (typeof nav === 'string' && isKnownSettingsNavRequest(nav)) {
        openSettingsPage(nav);
      }
    });
    return () => {
      unsub?.();
    };
  }, [openSettingsPage]);

  /** 订阅托盘命令（新建会话 / 打开设置） */
  useEffect(() => {
    const unsub = window.yunaShell?.subscribeTrayCommand?.((payload) => {
      const command = payload?.command;
      if (command === 'newThread') {
        void onNewThreadRef.current();
        return;
      }
      if (command === 'openSettings') {
        openSettingsPage('general');
      }
    });
    return () => {
      unsub?.();
    };
  }, [openSettingsPage]);

  /** 打开浏览器设置页 */
  const openBrowserSettingsPage = useCallback(() => {
    openSettingsPage('browser');
  }, [openSettingsPage]);

  /** 当前工作区展示名（无工作区时显示未打开提示） */
  const workspaceBasename = useMemo(() => {
    if (!workspace) {
      return t('app.noWorkspace');
    }
    const norm = workspace.replace(/\\/g, '/');
    const parts = norm.split('/').filter(Boolean);
    return parts[parts.length - 1] ?? workspace;
  }, [workspace, t]);

  /** 快速打开最近文件列表（按打开时间倒序去重） */
  const quickOpenRecentFiles = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = openTabs.length - 1; i >= 0; i--) {
      const p = openTabs[i]?.filePath;
      if (p && !seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    }
    return out;
  }, [openTabs]);

  /** 有用户消息的会话列表 */
  const visibleThreads = useMemo(
    () => threads.filter((thread) => thread.hasUserMessages),
    [threads],
  );

  /** DSH 工作区归档集合的只读投影。 */
  const archivedIds = useDshArchivedSessionIds();

  /** 归档三态筛选；偏好存储持久化并跨窗口同步。 */
  const [archiveFilter, setArchiveFilter] = useSessionArchiveFilter();

  /** 主列表按当前归档筛选后的会话序列，搜索与日期分组都以它为输入。 */
  const archiveScopedThreads = useMemo(
    () => filterThreadRowsByArchive(visibleThreads, archivedIds, archiveFilter),
    [archivedIds, archiveFilter, visibleThreads],
  );

  /** 不含归档、可用于标签栏与前后切换的会话序列。 */
  const selectableThreads = useMemo(
    () => visibleThreads.filter((thread) => !archivedIds.has(thread.id)),
    [archivedIds, visibleThreads],
  );

  /** DSH 水位线关注集合：当前、运行中、后台工作与未读完成提醒。 */
  const attentionIds = useMemo(() => {
    /** 需要自动露出的会话 id */
    const ids = new Set<string>();
    if (currentId) {
      ids.add(currentId);
    }
    if (streamingThreadId) {
      ids.add(streamingThreadId);
    }
    for (const id of unreadAgentThreadIds) {
      ids.add(id);
    }
    for (const [id, awaiting] of Object.entries(awaitingAsyncWorkByThread)) {
      if (awaiting) {
        ids.add(id);
      }
    }
    for (const thread of visibleThreads) {
      if (thread.isAwaitingReply) {
        ids.add(thread.id);
      }
    }
    for (const id of archivedIds) {
      ids.delete(id);
    }
    return ids;
  }, [
    archivedIds,
    awaitingAsyncWorkByThread,
    currentId,
    streamingThreadId,
    unreadAgentThreadIds,
    visibleThreads,
  ]);

  /** 历史全文搜索命中（后端 threads:searchHistory 返回，按 threadId 关联线程条目） */
  const [historyHits, setHistoryHits] = useState<
    Array<{ threadId: string; snippet: string }>
  >([]);

  /** 搜索词变化后 300ms 防抖查询后端全文索引（<2 字符或无壳 API 时清空不查询） */
  useEffect(() => {
    const q = threadSearch.trim();
    if (q.length < 2 || !shell) {
      setHistoryHits([]);
      return;
    }
    /** 本轮 effect 失效标记（清理时置位，丢弃在途旧响应防止竞态覆盖） */
    let cancelled = false;
    /** 300ms 防抖定时器（重触发/卸载时清理，避免请求风暴） */
    const timer = setTimeout(() => {
      void (async () => {
        try {
          /** 响应形状：{ ok: true, hits: Array<{ threadId, threadTitle, messageId, role, snippet, at }> } */
          const r = (await shell.invoke('threads:searchHistory', q)) as {
            ok?: boolean;
            hits?: Array<{ threadId?: unknown; snippet?: unknown }>;
          };
          if (cancelled) {
            return;
          }
          /** 仅保留 threadId 合法的命中并归一化 snippet（不允许 any 进下游） */
          const hits = (r.hits ?? []).flatMap((h) =>
            typeof h.threadId === 'string'
              ? [
                  {
                    threadId: h.threadId,
                    snippet: typeof h.snippet === 'string' ? h.snippet : '',
                  },
                ]
              : [],
          );
          setHistoryHits(hits);
        } catch {
          if (!cancelled) {
            setHistoryHits([]);
          }
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [threadSearch, shell]);

  /** 按搜索关键字拆分的今日会话与更早会话（本地标题过滤在前，后端正文命中补充在后） */
  const { todayThreads, earlierThreads } = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    const list = q
      ? archiveScopedThreads.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            (t.subtitleFallback ?? '').toLowerCase().includes(q),
        )
      : archiveScopedThreads;
    /** 后端正文命中补充列表（仅本地过滤未覆盖的线程，去重后按列表顺序追加） */
    const extras: ThreadInfo[] = [];
    if (q && historyHits.length > 0) {
      /** 本地已命中的线程 id 集合（后端命中不再重复并入） */
      const localIds = new Set(list.map((t) => t.id));
      /** threadId → 首个命中片段（多消息命中同线程时取最新一条） */
      const snippetById = new Map<string, string>();
      for (const hit of historyHits) {
        if (!localIds.has(hit.threadId) && !snippetById.has(hit.threadId)) {
          snippetById.set(hit.threadId, hit.snippet);
        }
      }
      // info 命中片段挂到派生条目的 searchSnippet 展示（不污染全局 threads 状态，保留原副标题作回退）
      for (const t of archiveScopedThreads) {
        const snippet = snippetById.get(t.id);
        if (snippet) {
          extras.push({
            ...t,
            searchSnippet: snippet,
          });
        }
      }
    }
    const today: ThreadInfo[] = [];
    const earlier: ThreadInfo[] = [];
    for (const t of [...list, ...extras]) {
      if (t.isToday) {
        today.push(t);
      } else {
        earlier.push(t);
      }
    }
    return { todayThreads: today, earlierThreads: earlier };
  }, [archiveScopedThreads, threadSearch, historyHits]);

  /** 未归档会话按更新时间倒序（用于前后切换导航与顶部会话标签栏） */
  const threadsChrono = useMemo(
    () =>
      [...selectableThreads].sort(
        (a, b) =>
          b.updatedAt - a.updatedAt ||
          (b.createdAt ?? 0) - (a.createdAt ?? 0) ||
          a.title.localeCompare(b.title),
      ),
    [selectableThreads],
  );

  /** Agent 侧栏工作区候选列表（最近目录 + 当前工作区去重） */
  const agentSidebarWorkspaceCandidates = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const path of folderRecents) {
      if (!path || seen.has(path)) {
        continue;
      }
      seen.add(path);
      ordered.push(path);
    }
    if (workspace && !seen.has(workspace)) {
      ordered.push(workspace);
    }
    return ordered;
  }, [folderRecents, workspace]);

  // useLayoutEffect：commit 后同步执行，避免 useEffect 异步触发导致在两个 paint 帧间
  // 出现额外的 agentSidebarWorkspaces 无效渲染。
  useLayoutEffect(() => {
    setAgentWorkspaceOrder((prev) => {
      const candidateSet = new Set(agentSidebarWorkspaceCandidates);
      const next = prev.filter((path) => candidateSet.has(path));
      for (const path of agentSidebarWorkspaceCandidates) {
        if (!next.includes(path)) {
          next.push(path);
        }
      }
      return sameStringArray(prev, next) ? prev : next;
    });
  }, [agentSidebarWorkspaceCandidates]);

  /** Agent 侧栏展示的工作区路径列表 */
  const agentSidebarThreadPaths = useMemo(
    () =>
      selectAgentSidebarThreadPaths({
        orderedPaths: agentWorkspaceOrder,
        hiddenPaths: hiddenAgentWorkspacePaths,
        currentWorkspace: workspace,
      }),
    [agentWorkspaceOrder, hiddenAgentWorkspacePaths, workspace],
  );

  /** Agent 侧栏线程拉取路径列表 */
  const agentSidebarThreadFetchPaths = agentSidebarThreadPaths;

  /** 布局或路径变化时刷新侧栏各工作区的会话列表 */
  useEffect(() => {
    if (!shell) {
      return;
    }
    if (layoutMode !== 'agent') {
      void refreshAgentSidebarThreads([]);
      return;
    }
    void refreshAgentSidebarThreads(agentSidebarThreadFetchPaths);
  }, [
    shell,
    layoutMode,
    agentSidebarThreadFetchPaths,
    refreshAgentSidebarThreads,
  ]);

  // info 会话后台活动收尾刷新（流停止/停止按钮/后台任务完成）：列表 isAwaitingReply 来自后端快照，
  // info 无事件驱动会残留「进行中」徽标；活动信号（流线程/等待态/后台任务集）变化即重拉侧栏列表
  const prevSidebarWorkSignalRef = useRef('');
  useEffect(() => {
    const signal = `${streamingThreadId ?? ''}|${awaitingReply ? 1 : 0}|${Object.entries(
      awaitingAsyncWorkByThread
    )
      .filter(([, v]) => v === true)
      .map(([k]) => k)
      .sort()
      .join(',')}`;
    const prev = prevSidebarWorkSignalRef.current;
    prevSidebarWorkSignalRef.current = signal;
    // info 首跑不拉（上方路径变化 effect 已覆盖初始加载）；仅信号变化（活动收尾）时刷新
    if (prev === '' || prev === signal) {
      return;
    }
    if (layoutMode !== 'agent' || !shell) {
      return;
    }
    void refreshAgentSidebarThreads(agentSidebarThreadFetchPaths);
  }, [
    streamingThreadId,
    awaitingReply,
    awaitingAsyncWorkByThread,
    layoutMode,
    shell,
    agentSidebarThreadFetchPaths,
    refreshAgentSidebarThreads,
  ]);

  /** Agent 侧栏工作区分组数据（名称/折叠/今日与归档会话） */
  const agentSidebarWorkspaces = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return agentSidebarThreadPaths.map((path) => {
      const pathKey = normWorkspaceRootKey(path);
      const sidebarRows =
        sidebarThreadsByPathKey[pathKey] ??
        getCachedThreadsForWorkspace(path) ??
        [];
      const currentRows =
        workspace && pathKey === normWorkspaceRootKey(workspace)
          ? threads
          : null;
      const rowsSource =
        currentRows && currentRows.some((thread) => thread.hasUserMessages)
          ? currentRows
          : sidebarRows;
      const visible = filterThreadRowsByArchive(
        rowsSource.filter((thread) => thread.hasUserMessages),
        archivedIds,
        archiveFilter,
      );
      const list = q
        ? visible.filter(
            (t) =>
              t.title.toLowerCase().includes(q) ||
              (t.subtitleFallback ?? '').toLowerCase().includes(q),
          )
        : visible;
      const today: ThreadInfo[] = [];
      const earlier: ThreadInfo[] = [];
      for (const t of list) {
        if (t.isToday) {
          today.push(t);
        } else {
          earlier.push(t);
        }
      }
      // info 当前行判定（参考树数据源选择：当前行走 folders 实时数据）
      const isCurrentRow =
        !!workspace && pathKey === normWorkspaceRootKey(workspace);
      // info 行身份键（与主进程 normRootKey 同构：归一 + 尾斜杠剥离）
      const rowIdentityKey = pathKey.replace(/\/+$/, '');
      return {
        path,
        name: workspaceAliases[path]?.trim() || workspacePathDisplayName(path),
        parent: workspacePathParent(path),
        isCurrent: isCurrentRow,
        isCollapsed: isAgentWorkspaceCollapsed(
          path,
          collapsedAgentWorkspacePaths,
        ),
        /** .yuna-workspace 文件身份（组合工作区分组） */
        isWorkspaceFile: /\.yuna-workspace$/i.test(path),
        /** 参考项目树：当前行读 folders 实时数据（身份升级后 refsByPath 记忆键随身份迁移，行路径不可反查）；历史行按身份键查 refsByPath 记忆 */
        refs: isCurrentRow
          ? folders
              .filter((f) => f.kind === 'reference')
              .map((f) => ({ rootKey: f.rootKey, name: f.name }))
          : (
              refsByPath[`folder:${rowIdentityKey}`] ??
              refsByPath[`file:${rowIdentityKey}`] ??
              refsByPath[`untitled:${rowIdentityKey}`] ??
              refsByPath[rowIdentityKey] ??
              []
            ).map((refPath) => ({
              rootKey: refPath
                .replace(/\\/g, '/')
                .replace(/\/+$/, '')
                .toLowerCase(),
              name:
                refPath.replace(/\\/g, '/').split('/').filter(Boolean).pop() ??
                refPath,
            })),
        threadCount: list.length,
        todayThreads: today,
        earlierThreads: earlier,
      };
    }).filter(
      (group) => archiveFilter !== 'only'
        || group.todayThreads.length + group.earlierThreads.length > 0,
    );
  }, [
    agentSidebarThreadPaths,
    workspace,
    threads,
    sidebarThreadsByPathKey,
    getCachedThreadsForWorkspace,
    threadSearch,
    workspaceAliases,
    collapsedAgentWorkspacePaths,
    refsByPath,
    folders,
    archivedIds,
    archiveFilter,
  ]);

  /** 每个项目路径是否仍有未归档会话，用于禁用“归档所有会话”。 */
  const archivableWorkspaceKeys = useMemo(() => {
    /** 归一化项目路径键到可归档状态的映射 */
    const map = new Map<string, boolean>();
    for (const path of agentSidebarThreadPaths) {
      /** 归一化后的项目路径键 */
      const pathKey = normWorkspaceRootKey(path);
      /** 当前工作区使用内存焦点列表，其余工作区读侧栏列表或缓存 */
      const sidebarRows = sidebarThreadsByPathKey[pathKey]
        ?? getCachedThreadsForWorkspace(path)
        ?? [];
      const currentRows = workspace && pathKey === normWorkspaceRootKey(workspace)
        ? threads
        : null;
      /** 与侧栏数据源一致的会话来源 */
      const rowsSource = currentRows && currentRows.some((thread) => thread.hasUserMessages)
        ? currentRows
        : sidebarRows;
      map.set(
        pathKey,
        rowsSource.some((thread) => thread.hasUserMessages && !archivedIds.has(thread.id)),
      );
    }
    return map;
  }, [
    agentSidebarThreadPaths,
    archivedIds,
    getCachedThreadsForWorkspace,
    sidebarThreadsByPathKey,
    threads,
    workspace,
  ]);

  /** 查询指定项目是否仍有未归档会话。 */
  const hasArchivableSessions = useCallback(
    (workspacePath: string) => archivableWorkspaceKeys.get(normWorkspaceRootKey(workspacePath)) === true,
    [archivableWorkspaceKeys],
  );

  /** 是否已有会话内容（消息或等待回复） */
  const hasConversation = messages.length > 0 || awaitingReply;
  /** 编辑器侧栏当前选中文件相对路径 */
  const editorSidebarSelectedRel = filePath.trim().replace(/\\/g, '/');
  // info 激活 tab 归属根键（主根/参考根）：驱动资源管理器 reveal 定位下发到对应树
  const editorSidebarSelectedRootKey =
    openTabs.find((tab) => tab.filePath.trim() === filePath.trim())?.rootKey ?? MAIN_ROOT_KEY;
  /** 资源管理器侧栏局部状态（折叠/滚动/剪贴板/查找范围/定位目标） */
  const {
    editorExplorerCollapsed,
    toggleEditorExplorerCollapsed,
    editorExplorerScrollRef,
    effectiveExplorerRevealTarget,
    setExplorerRevealRequest,
    explorerClipboard,
    setExplorerClipboard,
    explorerFindScope,
    setExplorerFindScope,
  } = useExplorerSidebarState({
    layoutMode,
    workspace,
    editorSettings,
    openTabs,
    activeTabId,
    folders,
  });
  // info 发送键可用态改由 ChatComposer 内部基于片段计算（避免根组件高频读取片段）

  /** 订阅外部追加草稿请求（托盘/快捷入口注入文本到输入框） */
  useEffect(() => {
    const unsub = window.yunaShell?.subscribeComposerAppendDraft?.(
      (payload) => {
        const rawText =
          typeof payload === 'string'
            ? payload
            : payload &&
                typeof payload === 'object' &&
                typeof payload.text === 'string'
              ? payload.text
              : '';
        const text = rawText.replace(/\r/g, '').trim();
        if (!text) {
          return;
        }
        setComposerModePersist('agent');
        setComposerSegments((prev) => {
          const needsSeparator = segmentsToWireText(prev).trim().length > 0;
          return [
            ...prev,
            {
              id: newSegmentId(),
              kind: 'text',
              text: `${needsSeparator ? '\n\n' : ''}${text}`,
            },
          ];
        });
        window.requestAnimationFrame(() => {
          (hasConversation
            ? composerRichBottomRef.current
            : composerRichHeroRef.current
          )?.focus();
        });
      },
    );
    return () => {
      unsub?.();
    };
  }, [hasConversation, setComposerModePersist, setComposerSegments]);

  /** 当前会话标题（未命名回退工作区名） */
  const currentThreadTitle = useMemo(() => {
    const thread = threads.find((x) => x.id === currentId);
    return thread
      ? displayThreadTitle(thread.title, t('app.threadUntitled'))
      : workspaceBasename;
  }, [threads, currentId, workspaceBasename, t]);

  /** 当前会话待应用的 Agent 补丁列表 */
  const pendingAgentPatches = useMemo(() => {
    if (!currentId) {
      return EMPTY_AGENT_PENDING_PATCHES;
    }
    return agentReviewPendingByThread[currentId] ?? EMPTY_AGENT_PENDING_PATCHES;
  }, [currentId, agentReviewPendingByThread]);
  /** 是否允许切换终端面板（editor 布局且有工作区） */
  const canToggleTerminal = layoutMode === 'editor' && !!workspace;
  /** 是否允许切换 diff 面板（agent 布局） */
  const canToggleDiffPanel = layoutMode === 'agent';
  /** 当前会话在时间序中的下标 */
  const currentThreadIndex = currentId
    ? threadsChrono.findIndex((thread) => thread.id === currentId)
    : -1;
  /** 是否可切换到上一个会话 */
  const canGoPrevThread =
    currentThreadIndex >= 0 && currentThreadIndex < threadsChrono.length - 1;
  /** 是否可切换到下一个会话 */
  const canGoNextThread = currentThreadIndex > 0;
  /** 是否可回退会话历史 */
  const canGoBackThread = threadNavigation.index > 0;
  /** 是否可前进会话历史 */
  const canGoForwardThread =
    threadNavigation.index >= 0 &&
    threadNavigation.index < threadNavigation.history.length - 1;
  /** 当前焦点 DOM 是否可编辑 */
  const activeDomEditable =
    typeof document !== 'undefined' &&
    isEditableDomTarget(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : null;
  /** Monaco 是否持有焦点 */
  const monacoTextFocused = Boolean(
    monacoEditorRef.current?.hasTextFocus?.() ||
    monacoEditorRef.current?.hasWidgetFocus?.(),
  );
  /**
   * Monaco 焦点探测（快捷键放行用）。
   * info 读 ref.current 而非渲染态，保证 keydown 捕获阶段拿到的是实时焦点；
   * info 焦点编辑器引用（monacoEditorRef）随组激活切换，因此这里直接查全局引用。
   */
  const monacoHasFocus = useCallback(
    () =>
      Boolean(
        monacoEditorRef.current?.hasTextFocus?.() ||
          monacoEditorRef.current?.hasWidgetFocus?.(),
      ),
    [monacoEditorRef],
  );
  /** 页面选中文本 */
  const pageSelectionText =
    typeof window !== 'undefined'
      ? (window.getSelection?.()?.toString().trim() ?? '')
      : '';
  /** 编辑菜单可用性 */
  const canEditUndoRedo = monacoTextFocused || !!activeDomEditable;
  const canEditCut = monacoTextFocused || !!activeDomEditable;
  const canEditCopy =
    monacoTextFocused || !!activeDomEditable || pageSelectionText.length > 0;
  const canEditPaste = monacoTextFocused || !!activeDomEditable;
  const canEditSelectAll =
    monacoTextFocused || !!activeDomEditable || pageSelectionText.length > 0;

  /** UI 缩放应用到 body（卸载时复位；同步 --void-ui-zoom 供宿主 CSS 反向归一） */
  useEffect(() => {
    document.body.style.zoom = String(uiZoom);
    document.body.style.setProperty('--void-ui-zoom', String(uiZoom));
    return () => {
      document.body.style.zoom = '1';
      document.body.style.setProperty('--void-ui-zoom', '1');
    };
  }, [uiZoom]);

  const {
    workspaceMenuPath,
    workspaceMenuPosition,
    workspaceMenuRef,
    editingWorkspacePath,
    editingWorkspaceNameDraft,
    setEditingWorkspaceNameDraft,
    workspaceNameDraftRef,
    workspaceNameInputRef,
    closeWorkspaceMenu,
    openWorkspaceMenu,
    revealWorkspaceInOs,
    removeWorkspaceFromSidebar,
    beginWorkspaceAliasEdit,
    cancelWorkspaceAliasEdit,
    commitWorkspaceAliasEdit,
    handleWorkspacePrimaryAction: handleWorkspacePrimaryActionBase,
    toggleWorkspaceCollapsed,
  } = useWorkspaceActions({
    shell,
    t,
    flashComposerAttachErr,
    showTransientToast,
    workspaceAliases,
    setWorkspaceAliases,
    setCollapsedAgentWorkspacePaths,
    setHiddenAgentWorkspacePaths,
    setFolderRecents,
    setHomeRecents,
  });

  /** 工作区右键菜单对应的条目 */
  const activeWorkspaceMenuItem = useMemo(
    () =>
      agentSidebarWorkspaces.find((item) => item.path === workspaceMenuPath) ??
      null,
    [agentSidebarWorkspaces, workspaceMenuPath],
  );

  /** 切换工作区时重置会话与流式等临时状态（离开线程先快照，切回可无损恢复） */
  const resetWorkspaceEphemeralState = useCallback(() => {
    resetStreamingSession({ clearThread: true, snapshotThreadId: currentIdRef.current });
    planBuildPendingMarkerRef.current = null;
    resetAgentReviewState();
    resetComposerState();
    setLastTurnUsage(null);
    resetPlanState();
    cancelWorkspaceAliasEdit();
  }, [
    resetStreamingSession,
    resetAgentReviewState,
    resetComposerState,
    setLastTurnUsage,
    resetPlanState,
    cancelWorkspaceAliasEdit,
    planBuildPendingMarkerRef,
    currentIdRef,
  ]);

  /** 清空工作区会话状态（临时状态 + 线程状态） */
  const clearWorkspaceConversationState = useCallback(() => {
    resetWorkspaceEphemeralState();
    resetThreadState();
  }, [resetWorkspaceEphemeralState, resetThreadState]);

  const {
    executeSkillCreatorSend,
    executeRuleWizardSend,
    executeSubagentWizardSend,
  } = useWizardSends({
    shell,
    currentId,
    defaultModel,
    currentThreadModelId,
    t,
    setComposerModePersist,
    setCurrentId,
    loadMessages,
    clearAgentReviewForThread,
    setComposerSegments,
    setStreamingThinking,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    beginStream,
    setMessages,
    refreshThreads,
    resetStreamingSession,
    flashComposerAttachErr,
  });

  const {
    persistComposerAttachments,
    onChatPanelDropFiles,
    pickComposerImagesFromDialog,
    insertComposerSkillInvocation,
    toggleComposerMcpServerEnabled,
    focusPreferredComposerInput,
  } = useComposerAttachments({
    shell,
    workspace,
    t,
    flashComposerAttachErr,
    composerRichBottomRef,
    composerRichHeroRef,
    setComposerSegments,
    mcpServers,
    setMcpServers,
    setMcpStatuses,
    plusMenuOpen,
  });

  // info 插件斜杠命令桥：插件执行斜杠命令时把命令文本以文本片段追加进当前输入框并聚焦
  usePluginSlashCommandBridge((detail) => {
    setComposerSegments((prev) => [
      ...prev,
      {
        id: newSegmentId(),
        kind: 'text',
        text: detail.text.endsWith(' ') ? detail.text : `${detail.text} `,
      },
    ]);
    focusPreferredComposerInput();
  });

  // info 对话输入历史（↑/↓ 切换最近输入；发送成功时 push；keydown 时空态门控 + 浏览态切换）
  const composerInputHistory = useComposerInputHistory();

  // info 输入内容变更检测（底部/hero 槽 + 内联重发槽）：浏览历史期间用户编辑（打字/粘贴/chip 增删）
  // info 即退出浏览态，此后 ↑↓ 回到光标移动 / 重新从最新条目开始；与最近浏览写回键相同视为
  // info 浏览替换自身，不退出（否则连续 ↑/↓ 翻页会在首条后被误杀）
  const composerHistoryNotifyRef = useRef(composerInputHistory.notifyContentChanged);
  composerHistoryNotifyRef.current = composerInputHistory.notifyContentChanged;
  // info 草稿暂存动作镜像（捕获分发 effect 依赖为 []，经 ref 读取最新回调）
  const composerHistoryRememberDraftRef = useRef(composerInputHistory.rememberDraft);
  composerHistoryRememberDraftRef.current = composerInputHistory.rememberDraft;
  // info 底部/hero 槽输入内容键（wire 文本）；渲染期比对探测编辑，兼作捕获分发的草稿快照源
  const composerContentKeyRef = useRef('');
  const composerHistoryHadContentRef = useRef(false);
  // info 底部/hero 槽输入结构化镜像（捕获分发 rememberDraft 用，保留 chip 结构；由 store 订阅同步）
  const composerSegmentsMirrorRef = useRef<ComposerSegment[]>(composerSegmentsActions.getMain());
  // info 内联重发槽内容键镜像（检测器用）
  const composerHistoryInlineKeyRef = useRef('');
  const composerHistoryInlineHadRef = useRef(false);
  // info 内联重发槽结构化镜像（捕获分发 rememberDraft 用；由 store 订阅同步）
  const inlineResendSegmentsMirrorRef = useRef<ComposerSegment[]>(composerSegmentsActions.getInline());
  /**
   * 输入内容变更探测：订阅外部片段 store（不参与渲染）。
   * 浏览历史期间用户编辑（打字/粘贴/chip 增删）即退出浏览态；与最近浏览写回键相同视为浏览替换自身。
   */
  useEffect(() => {
    /** 主输入框片段变化处理 */
    const handleMain = (segments: ComposerSegment[]) => {
      composerSegmentsMirrorRef.current = segments;
      const key = segmentsToWireText(segments);
      if (composerContentKeyRef.current === key) {
        composerHistoryHadContentRef.current = key !== '';
        return;
      }
      composerContentKeyRef.current = key;
      // info 跳过首帧与空态重写（''→'' 不触发）；''→内容 / 内容→'' 均为真实编辑
      if (key !== '' || composerHistoryHadContentRef.current) {
        composerHistoryHadContentRef.current = key !== '';
        composerHistoryNotifyRef.current(key);
      }
    };
    /** 内联重发片段变化处理（与底部槽共用浏览态：同一输入域语义） */
    const handleInline = (segments: ComposerSegment[]) => {
      inlineResendSegmentsMirrorRef.current = segments;
      const key = segmentsToWireText(segments);
      if (composerHistoryInlineKeyRef.current === key) {
        composerHistoryInlineHadRef.current = key !== '';
        return;
      }
      composerHistoryInlineKeyRef.current = key;
      if (key !== '' || composerHistoryInlineHadRef.current) {
        composerHistoryInlineHadRef.current = key !== '';
        composerHistoryNotifyRef.current(key);
      }
    };
    handleMain(composerSegmentsActions.getMain());
    handleInline(composerSegmentsActions.getInline());
    const unsubMain = composerSegmentsActions.subscribeMain(() => handleMain(composerSegmentsActions.getMain()));
    const unsubInline = composerSegmentsActions.subscribeInline(() =>
      handleInline(composerSegmentsActions.getInline())
    );
    return () => {
      unsubMain();
      unsubInline();
    };
  }, []);

  /** 图片上传可用性：生效模型（线程覆盖优先，回落全局默认）启用多模态（视觉）时可用 */
  const imageUploadSupported = isModelVisionEnabled(
    (currentThreadModelId || defaultModel).trim(),
  );
  /** 图片选择防重入状态（hero/stacked 按钮 + 菜单共用） */
  const [pickingComposerImages, setPickingComposerImages] = useState(false);
  /** 门控入口：非多模态模型提示并拦截；多模态模型打开系统选择器 */
  const onPickComposerImages = useCallback(async () => {
    if (pickingComposerImages) {
      return;
    }
    if (!imageUploadSupported) {
      flashComposerAttachErr(t('composer.imageUnsupportedTitle'));
      return;
    }
    setPickingComposerImages(true);
    try {
      await pickComposerImagesFromDialog();
    } finally {
      setPickingComposerImages(false);
    }
  }, [pickingComposerImages, imageUploadSupported, pickComposerImagesFromDialog, flashComposerAttachErr, t]);

  const {
    onApplyAgentPatchOne,
    onApplyAgentPatchesAll,
    onDiscardAgentReview,
    dismissAgentChangedFile,
    markAgentConversationChangeReverted,
    onKeepTurnEdits,
    onRevertTurnEdits,
    turnReviewBusy,
    onKeepFileEdit,
    onRevertFileEdit,
    refreshRevertableSnapshots,
  } = useAgentPatchActions({
    shell,
    currentId,
    currentIdRef,
    t,
    messagesRef,
    agentReviewPendingByThreadRef,
    setAgentReviewBusy,
    setAgentReviewPendingByThread,
    setDismissedFiles,
    setRevertedFiles,
    setRevertedChangeKeys,
    setRevertableSnapshotPaths,
    setRevertNotice,
    dismissedFilesRef,
    revertedFilesRef,
    revertedChangeKeysRef,
    fileChangesDismissedRef,
    clearAgentReviewForThread,
    loadMessages,
    refreshGit,
  });

  /** 桌面壳首启初始化（无壳时仅隐藏启动屏） */
  useEffect(() => {
    if (!shell) {
      setIpcOk(t('app.ipcBrowserOnly'));
      hideBootSplash();
      return;
    }
    void runDesktopShellInit({
      shell,
      t,
      layoutPinnedBySurface,
      shellLayoutStorageKey,
      sidebarLayoutStorageKey,
      refreshThreads,
      refreshGit,
      setLocale,
      setIpcOk,
      setWorkspace,
      setHomePath,
      setRailWidths,
      setLayoutMode,
      applyLoadedSettings,
      setColorMode,
      setAppearanceSettings,
      setMcpServers,
      setMcpStatuses,
    }).finally(() => {
      shellInitDoneRef.current = true;
    });
  }, [
    shell,
    refreshThreads,
    refreshGit,
    t,
    setLocale,
    setIpcOk,
    layoutPinnedBySurface,
    shellLayoutStorageKey,
    sidebarLayoutStorageKey,
    setWorkspace,
    setHomePath,
    setRailWidths,
    setLayoutMode,
    applyLoadedSettings,
    setColorMode,
    setAppearanceSettings,
    setMcpServers,
    setMcpStatuses,
  ]);

  // info cfg:// 写后设置变更广播：重取设置快照并回显（设置面板/cfg 写结果跟随）
  // info models 域变更同时递增平台同步信号：驱动平台桥接重拉落库（平台提供商/模型增删改即时跟随）
  useEffect(() => {
    if (!shell?.subscribeSettingsChanged) {
      return;
    }
    // info 旧响应按序号丢弃，避免连续设置广播时早期快照覆盖最新语言
    let active = true;
    let requestSeq = 0;
    const unsubscribe = shell.subscribeSettingsChanged((payload) => {
      const path = typeof payload?.path === 'string' ? payload.path : '';
      if (path === 'models') {
        setPlatformModelsSyncTick((tick) => tick + 1);
      }
      const mySeq = ++requestSeq;
      void (async () => {
        try {
          const st = (await shell.invoke('settings:get')) as Parameters<typeof applyLoadedSettings>[0] & {
            language?: unknown;
          };
          if (!active || mySeq !== requestSeq) {
            return;
          }
          applyLoadedSettings(st);
          // info 语言域变更即时同步到本窗口（本地模型等独立窗口切换语言后主窗口跟随）
          if (typeof st.language === 'string') {
            setLocale(normalizeLocale(st.language));
          }
        } catch {
          /* 重取失败保持现状，下次广播再试 */
        }
      })();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [shell, applyLoadedSettings, setLocale]);

  /**
   * 会话变更跨窗口广播订阅：删除/新建/重命名/置顶/模型覆盖写后由主进程广播，
   * 侧栏分组（sidebarThreadsByPathKey）与主列表过去只由发起窗口本地刷新，
   * 其它视图会停留旧行（表现为「点了没反应，重开窗口才生效」）；此处统一补齐。
   */
  useEffect(() => {
    if (!shell?.subscribeThreadsChanged) {
      return;
    }
    return shell.subscribeThreadsChanged((payload) => {
      // info 发起窗口自身已有 performThreadDelete/refreshThreads 等既有刷新链，同口径广播忽略
      if (payload?.sourceWinId && payload.sourceWinId === readWindowStorageId()) {
        return;
      }
      void refreshThreads();
      void refreshAgentSidebarThreads(agentSidebarThreadFetchPaths);
    });
  }, [shell, refreshThreads, refreshAgentSidebarThreads, agentSidebarThreadFetchPaths]);

  /** 订阅主进程主题/外观变更通知（多窗口跟随；载荷含完整 ui 外观域） */
  useEffect(() => {
    if (!shell?.subscribeThemeMode) {
      return;
    }
    return shell.subscribeThemeMode((payload) => {
      const raw = payload as { colorMode?: unknown; ui?: unknown } | null;
      const next = raw?.colorMode;
      // info 亮/暗同步：跟随广播 colorMode（用户驱动与系统驱动同链路生效）
      if (
        (next === 'light' || next === 'dark' || next === 'system') &&
        next !== colorMode
      ) {
        setTransitionOrigin(undefined);
        setColorMode(next);
        writeStoredColorMode(next);
      }
      // info 外观域同步（主题预设/配色/字体）：补丁须与外观键有交集，纯布局键补丁不参与
      if (raw?.ui && typeof raw.ui === 'object') {
        const patch = raw.ui as Record<string, unknown>;
        // info 外观键交集基准与 appearanceToUiPatch 持久化字段同域，避免键列表漂移；hasOwn 防原型链键误放行
        const appearanceKeys = appearanceToUiPatch(
          appearanceSettings,
          colorMode,
        );
        if (Object.keys(patch).some((k) => Object.hasOwn(appearanceKeys, k))) {
          const incomingScheme = resolveEffectiveScheme(
            next === 'light' || next === 'dark' || next === 'system'
              ? next
              : colorMode,
            readPrefersDark(),
          );
          // info 以当前外观为基底叠加补丁外观键（缺失字段保留当前值，部分补丁不重置外观）
          const incoming = normalizeAppearanceSettings(
            { ...appearanceSettings, ...patch },
            incomingScheme,
          );
          if (
            !isSameAppearanceSettings(
              incoming,
              appearanceSettings,
              incomingScheme,
            )
          ) {
            setAppearanceSettings(incoming);
          }
        }
      }
    });
  }, [
    shell,
    setTransitionOrigin,
    colorMode,
    setColorMode,
    appearanceSettings,
    setAppearanceSettings,
  ]);

  /** quickOpen % 模式一次性 seed：search 视图激活时透传 draft 给搜索面板（seed 注入/聚焦/清空由面板处理） */
  const searchSeedQuery =
    layoutMode === 'editor' && editorLeftSidebarView === 'search' ? sidebarSearchDraft : '';
  const onSearchSeedConsumed = useCallback(() => {
    setSidebarSearchDraft('');
  }, []);

  /**
   * fileChanges 状态恢复：从 localStorage 读取已保留/撤销记录并同批写入 state。
   * 使用 ref 追踪上次计算的 {threadId, hash}，避免 streaming 期间重复计算。
   * 被 onMessagesLoaded（loadMessages 的 onLoad 回调）和后续 useEffect 共用。
   */
  const fileChangesLastHashRef = useRef<{
    threadId: string | null;
    hash: string;
  }>({ threadId: null, hash: '' });
  /** 按线程最后一条助手正文 hash 恢复已保留/已撤销记录 */
  const restoreFileChangesState = useCallback(
    (
      threadId: string | null,
      msgs: ChatMessage[],
      loadedThreadId: string | null,
    ) => {
      if (!threadId || loadedThreadId !== threadId) {
        if (
          fileChangesLastHashRef.current.threadId === null &&
          fileChangesLastHashRef.current.hash === ''
        )
          return;
        fileChangesLastHashRef.current = { threadId: null, hash: '' };
        setFileChangesDismissed(false);
        setDismissedFiles(new Set());
        setRevertedFiles(new Set());
        setRevertedChangeKeys(new Set());
        return;
      }
      const last = [...msgs].reverse().find((m) => m.role === 'assistant');
      const content = last?.content ?? '';
      if (!content.trim()) {
        if (
          fileChangesLastHashRef.current.threadId === threadId &&
          fileChangesLastHashRef.current.hash === ''
        )
          return;
        fileChangesLastHashRef.current = { threadId, hash: '' };
        setFileChangesDismissed(false);
        setDismissedFiles(new Set());
        setRevertedFiles(new Set());
        setRevertedChangeKeys(new Set());
        return;
      }
      const hash = hashAgentAssistantContent(content);
      if (
        fileChangesLastHashRef.current.threadId === threadId &&
        fileChangesLastHashRef.current.hash === hash
      ) {
        return; // 相同 hash，跳过重复计算
      }
      fileChangesLastHashRef.current = { threadId, hash };
      const stored = readPersistedAgentFileChanges(threadId);
      if (!stored || stored.contentHash !== hash) {
        if (stored) clearPersistedAgentFileChanges(threadId);
        setFileChangesDismissed(false);
        setDismissedFiles(new Set());
        setRevertedFiles(new Set());
        setRevertedChangeKeys(new Set());
        return;
      }
      setFileChangesDismissed(stored.fileChangesDismissed);
      setDismissedFiles(new Set(stored.dismissedPaths));
      setRevertedFiles(new Set(stored.revertedPaths));
      setRevertedChangeKeys(new Set(stored.revertedChangeKeys));
    },
    [
      setFileChangesDismissed,
      setDismissedFiles,
      setRevertedFiles,
      setRevertedChangeKeys,
    ],
  );

  /**
   * loadMessages 的 onLoad 回调：在 startTransition 内与 setMessages 同批执行，
   * 避免 messages 变化后 useEffect 级联触发额外 render 轮次。
   */
  // 上一轮 awaitingReply 状态：用来在 turn 结束（true → false）时同步一次真实快照集合。
  const prevAwaitingReplyRef = useRef(false);
  /** 回合结束后刷新可撤销快照集合 */
  useEffect(() => {
    const was = prevAwaitingReplyRef.current;
    prevAwaitingReplyRef.current = awaitingReply;
    if (was && !awaitingReply && currentId) {
      void refreshRevertableSnapshots(currentId);
    }
  }, [awaitingReply, currentId, refreshRevertableSnapshots]);

  /** 消息加载完成回调：恢复 fileChanges、撤销快照、Team/Agent 会话快照 */
  const onMessagesLoaded = useCallback(
    (
      msgs: ChatMessage[],
      threadId: string,
      extra?: {
        teamSession?: unknown;
        teamTurns?: unknown;
        agentSession?: unknown;
        codeCliAcpBinding?: unknown;
        liveTurn?: LiveTurnSnapshot;
      },
    ) => {
      // info T20：恢复本线程 ACP 绑定（发送分流数据源；无绑定时清除残留防止误分流）
      if (extra?.codeCliAcpBinding && typeof extra.codeCliAcpBinding === 'object') {
        const binding = extra.codeCliAcpBinding as import('../../../../../../../shared/types/codeCliAcp').CodeCliAcpBinding;
        codeCliAcpBindingsRef.current = {
          ...codeCliAcpBindingsRef.current,
          [threadId]: binding,
        };
        // info 绑定快照写入 store（T23 会话头徽标渲染门控；sessionInit 由 T24 state-snapshot 补齐；model 随恢复透传供重试复用）
        setAcpThreadBinding(threadId, { cliId: binding.cliId, ...(binding.model ? { model: binding.model } : {}) });
      } else if (codeCliAcpBindingsRef.current[threadId]) {
        const next = { ...codeCliAcpBindingsRef.current };
        delete next[threadId];
        codeCliAcpBindingsRef.current = next;
      }
      restoreFileChangesState(threadId, msgs, threadId);
      // 切换 thread / 启动加载消息后，同步一次"还能撤销"的真实集合，
      // 让对话流折叠条与右侧 ai-changes 面板的撤销按钮按真实快照状态置灰。
      void refreshRevertableSnapshots(threadId);
      setRevertNotice(null);
      if (extra?.teamSession && typeof extra.teamSession === 'object') {
        restoreTeamSession(
          threadId,
          extra.teamSession as import('../../../../../agent-chat/src/hooks/teamSessionTypes').TeamSessionSnapshot,
        );
      }
      // info 全部团队轮次快照：历史时间线按轮次锚定混排（跨 composerMode 保留）
      if (Array.isArray(extra?.teamTurns)) {
        restoreTeamTurns(
          threadId,
          extra.teamTurns as import('../../../../../agent-chat/src/hooks/teamSessionTypes').TeamSessionSnapshot[],
        );
      }
      if (extra?.agentSession && typeof extra.agentSession === 'object') {
        // info 会话快照已随消息载荷恢复；不再 void invoke agent:getSession（纯查询无副作用，
        // 丢弃结果属无效调用）
        restoreAgentSession(
          threadId,
          extra.agentSession as import('../../../../../agent-chat/src/types/agentSessionTypes').AgentSessionSnapshot,
        );
      }
      // info 挂起交互门恢复：线程展示时拉取主进程仍挂起的审批/提问/输入/错误上限门并重绘
      // （覆盖线程切换、窗口刷新、工作区切换全部展示路径；空档位清上一线程残留卡）
      void hydratePendingInteractions(threadId);
      // info 运行态对账：会话快照存在 running 轮次时恢复等待态（in-flight 路由 + awaitingReply +
      // info 流式线程标识），让 Stop 按钮可用、chat:abort 可达；幂等，不覆盖 restoreAgentSession 的会话状态
      if (
        extra?.agentSession &&
        typeof extra.agentSession === 'object' &&
        currentIdRef.current === threadId
      ) {
        adoptRunningAgentTurn(
          threadId,
          extra.agentSession as import('../../../../../agent-chat/src/types/agentSessionTypes').AgentSessionSnapshot,
          { ipcInFlightChatThreadIdRef, setAwaitingReply, setStreamingThreadId },
        );
      }
      // info 进行中轮次的正文/思考/工具卡片恢复：窗口关闭重进或切回会话时本地无流式缓冲，
      // info 只靠会话快照会出现「运行中但毫无内容」，用主进程实时快照重放补齐
      restoreLiveTurnIfNeeded(threadId, extra?.liveTurn);
    },
    [
      restoreFileChangesState,
      restoreTeamSession,
      restoreTeamTurns,
      restoreAgentSession,
      refreshRevertableSnapshots,
      setRevertNotice,
      hydratePendingInteractions,
      currentIdRef,
      ipcInFlightChatThreadIdRef,
      setAwaitingReply,
      setStreamingThreadId,
      restoreLiveTurnIfNeeded,
    ],
  );

  useEffect(() => {
    const openSubagent = (event: Event): void => {
      const detail = (event as CustomEvent<DshSubagentAddress>).detail;
      if (!detail || typeof detail.parentSessionId !== 'string' || typeof detail.childSessionId !== 'string') {
        return;
      }
      setPendingDshSubagent(detail);
    };
    window.addEventListener(DSH_OPEN_SUBAGENT_SESSION_EVENT, openSubagent);
    return () => window.removeEventListener(DSH_OPEN_SUBAGENT_SESSION_EVENT, openSubagent);
  }, []);
  useEffect(() => {
    if (!pendingDshSubagent || !shell) return;
    const { parentSessionId, childSessionId } = pendingDshSubagent;
    let cancelled = false;
    if (currentId !== parentSessionId) {
      void (async () => {
        await shell.invoke('threads:select', parentSessionId);
        if (cancelled) return;
        setCurrentId(parentSessionId);
        await loadMessages(parentSessionId, onMessagesLoaded);
      })().catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
    const parentSession = sessionsByThread[parentSessionId];
    if (!parentSession?.agentsById[childSessionId]) return;
    setSelectedAgent(parentSessionId, childSessionId, [childSessionId]);
    setAgentRightSidebarView('agents');
    setAgentRightSidebarOpen(true);
    setPendingDshSubagent(null);
    return () => {
      cancelled = true;
    };
  }, [
    currentId,
    getAgentSession,
    loadMessages,
    onMessagesLoaded,
    pendingDshSubagent,
    sessionsByThread,
    setCurrentId,
    setSelectedAgent,
    shell,
  ]);
  /** 会话切换后加载对应消息（与 onSelectThread 的手动调用去重） */
  useEffect(() => {
    if (!shell || !currentId) {
      return;
    }
    // info ACP 可见线程随切换同步（T22：store 驱动流式区/usage_bar 订阅组件）
    setAcpVisibleThreadId(currentId);
    // info T24 重载重建：STATE 对账恢复回合状态/队列/权限（sessionInit 由选择回调或 T24 state-snapshot 补齐）
    if (codeCliAcpBindingsRef.current[currentId]) {
      // info ensure-on-mount（打开绑定线程即后台预热会话）：
      // info 主进程幂等（存活返回现状/dormant 唤醒/无会话新建），
      // info 状态经 state_change 推送自然收敛到状态卡；失败静默（状态卡 error 态承载重试入口）
      const bindingCliId = codeCliAcpBindingsRef.current[currentId].cliId;
      // info 预热沿用启动语义：绑定中记录的期望模型随 ensure 透传（主进程按所选提供商解析凭证）；旧绑定无 model 沿用面板链路
      const bindingModel = codeCliAcpBindingsRef.current[currentId].model;
      void axiosInstance
        .post(
          NodeIPCServerUrl.CodeCliAcpStartSession,
          {
            threadId: currentId,
            cliId: bindingCliId,
            ...(bindingModel ? { model: bindingModel } : {}),
            ...(workspace ? { cwd: workspace } : {}),
          },
          // info 握手最坏链路（initialize×2 + session/new）覆盖默认 30s 超时
          { timeout: 480_000 },
        )
        .catch(() => {
          /* info 预热失败不打断消息加载；状态卡 error 态提供重试 */
        });
      void axiosInstance
        .post(NodeIPCServerUrl.CodeCliAcpState, { threadId: currentId })
        .then((res) => {
          const snap = (res.data as { snapshot?: { state: string; gen: number; turnActive: boolean; lastEventAt: number; turnStartedAt?: number; turnIdleTimeoutMs?: number; queue: { id: string; text: string }[]; pendingPermissions: unknown[]; supportsYolo?: boolean; yoloAutoAnswer?: boolean } | null }).snapshot;
          if (snap) {
            restoreAcpStreamSnapshot(currentId, snap);
            // info 服务端仍在回合中：恢复窗口等待态与停止键（重载/切线程后仍可中止）
            if (snap.turnActive) {
              setAwaitingReply(true);
              setStreamingThreadId(currentId);
            }
          }
        })
        .catch(() => {
          /* info 主进程不可达/无会话：留空待事件流自建 */
        });
    }
    // info T44：带绑定的历史会话，若无会话级模式记录则默认置 plan（保证「智能体+」可见）；无绑定回落 agent
    if (codeCliAcpBindingsRef.current[currentId] && !hasStoredComposerMode(currentId)) {
      setComposerModePersist('plan');
    }
    // 避免与 onSelectThread 中的手动调用重复
    if (messagesThreadId === currentId) return;
    void loadMessages(currentId, onMessagesLoaded);
  }, [shell, currentId, loadMessages, messagesThreadId, onMessagesLoaded, workspace, setAwaitingReply, setStreamingThreadId, setComposerModePersist]);

  /** 工作区切换序号（丢弃过期切换的后续处理） */
  const workspaceSwitchSeqRef = useRef(0);

  // ── untitled 组合工作区生命周期（保存询问）───────────────────────────────
  /** 主进程 untitled 临时文件路径（非空 = 存在未保存组合） */
  const [untitledConfigPath, setUntitledConfigPath] = useState<string | null>(
    null,
  );
  /** untitled 态同步引用（beforeunload 拦截判定用，规避 state 闭包旧值） */
  const untitledConfigPathRef = useRef<string | null>(null);
  /** 保存询问弹窗可见 */
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  /** 保存请求进行中（主按钮 loading） */
  const [saveDialogBusy, setSaveDialogBusy] = useState(false);
  /** 确认（保存/丢弃）后待执行的继续动作（如继续切换工作区/继续关闭窗口） */
  const pendingAfterSaveActionRef = useRef<(() => Promise<void> | void) | null>(
    null,
  );
  /** 「不再询问（本工作区）」勾选状态（弹窗 checkbox 驱动；保存/丢弃任一确认时写 settings） */
  const [noAskChecked, setNoAskChecked] = useState(false);
  /** confirmSaveUntitled 设置值（settings workspace 域；初始未加载完成按 true 处理拦截） */
  const [confirmSaveUntitled, setConfirmSaveUntitled] = useState(true);
  /** confirmSaveUntitled ref（beforeunload 拦截判定用，规避 state 闭包旧值） */
  const confirmSaveUntitledRef = useRef(true);

  // info 工作区变化后同步 untitled 标记（workspace:get 返回 untitledConfigPath）；
  // info foldersVersion 变化（绑定/移除子项目成功）时同步刷新，保证退出拦截判定拿到最新态
  useEffect(() => {
    if (!shell || !workspace) {
      setUntitledConfigPath(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const r = (await shell.invoke('workspace:get')) as {
        untitledConfigPath?: string | null;
      };
      if (!cancelled) {
        setUntitledConfigPath(r?.untitledConfigPath ?? null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shell, workspace, foldersVersion]);

  // info ref 与 state 同步：beforeunload 拦截判定读 ref（决策完成后立即清位，续行关闭不再被拦）
  useEffect(() => {
    untitledConfigPathRef.current = untitledConfigPath;
  }, [untitledConfigPath]);

  // info confirmSaveUntitled 从 settings workspace 域读取（主进程按当前工作区身份合并覆盖层）；
  // info 随 workspace 重读（每工作区覆盖层不同）；未加载完成/读取失败按 true 保持拦截，宁多问不丢数据
  useEffect(() => {
    if (!shell) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const s = (await shell.invoke('settings:get')) as {
          workspace?: { confirmSaveUntitled?: boolean };
        };
        if (!cancelled) {
          setConfirmSaveUntitled(s?.workspace?.confirmSaveUntitled !== false);
        }
      } catch {
        if (!cancelled) {
          setConfirmSaveUntitled(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shell, workspace]);

  // info ref 与 state 同步：beforeunload 拦截判定读 ref
  useEffect(() => {
    confirmSaveUntitledRef.current = confirmSaveUntitled;
  }, [confirmSaveUntitled]);

  // info 未保存组合存在时拦截窗口关闭（退出应用/关窗/菜单退出统一经 win.close() 到此）：
  // info 挂守卫标记供主进程 will-prevent-unload 分流（跳过 dirty 原生框），弹层内决策后续行关闭；
  // info confirmSaveUntitled=false（用户勾选「不再询问」）时不拦截直接放行（untitled 态保留，下次启动恢复询问）
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!untitledConfigPathRef.current || !confirmSaveUntitledRef.current) {
        return;
      }
      e.preventDefault();
      // info Chromium 要求 returnValue 赋值才稳定触发卸载拦截（含 web 预览环境）
      e.returnValue = true;
      (window as unknown as Record<string, unknown>).__YUNA_UNTITLED_GUARD__ =
        true;
      // info 关闭场景挂起续行动作：保存/丢弃成功后解除拦截并继续关闭
      pendingAfterSaveActionRef.current = () => {
        window.close();
      };
      setSaveDialogOpen(true);
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  /** 决策完成收尾：清 untitled 态 + 守卫标记，执行挂起的继续动作（切工作区/关窗口） */
  const finishSaveDialogDecision = useCallback(
    async (clearUntitled: boolean) => {
      setSaveDialogOpen(false);
      if (clearUntitled) {
        setUntitledConfigPath(null);
        untitledConfigPathRef.current = null;
      }
      (window as unknown as Record<string, unknown>).__YUNA_UNTITLED_GUARD__ =
        false;
      const pending = pendingAfterSaveActionRef.current;
      pendingAfterSaveActionRef.current = null;
      if (pending) {
        await pending();
      }
    },
    [],
  );

  /** 勾选「不再询问」时落地设置：scope:'workspace' 写入当前工作区身份覆盖层（每工作区独立记忆） */
  const persistNoAskIfChecked = useCallback(async () => {
    if (!shell || !noAskChecked) {
      return;
    }
    try {
      await shell.invoke(
        'settings:set',
        { workspace: { confirmSaveUntitled: false } },
        { scope: 'workspace' },
      );
    } catch {
      // info 设置写入失败不影响保存/丢弃主流程（下次仍会询问，行为安全侧）
    }
    setNoAskChecked(false);
  }, [shell, noAskChecked]);

  /** 保存确认：先弹原生对话框选保存路径（取消即中止），落盘 .yuna-workspace 后续行 */
  const handleSaveDialogSave = useCallback(async () => {
    if (!shell || saveDialogBusy) {
      return;
    }
    setSaveDialogBusy(true);
    try {
      const picked = (await shell.invoke('workspace:pickSaveUntitledPath')) as {
        ok?: boolean;
        canceled?: boolean;
        path?: string;
      };
      // info 用户取消保存对话框：保持弹窗与未保存态，不执行落盘
      if (!picked?.ok || !picked.path) {
        return;
      }
      // info shell.invoke 为变参语义：路径逐参传递，数组包裹会被主进程解析为空串并静默回落默认保存路径
      const r = (await shell.invoke('workspace:saveUntitled', picked.path)) as {
        ok?: boolean;
      };
      if (r?.ok) {
        await persistNoAskIfChecked();
        await finishSaveDialogDecision(true);
      }
    } finally {
      setSaveDialogBusy(false);
    }
  }, [shell, saveDialogBusy, finishSaveDialogDecision, persistNoAskIfChecked]);

  /** 不保存确认：丢弃组合（删临时文件）并执行挂起的继续动作 */
  const handleSaveDialogDiscard = useCallback(async () => {
    if (!shell || saveDialogBusy) {
      return;
    }
    setSaveDialogBusy(true);
    try {
      await shell.invoke('workspace:discardUntitled');
      await persistNoAskIfChecked();
      await finishSaveDialogDecision(true);
    } finally {
      setSaveDialogBusy(false);
    }
  }, [shell, saveDialogBusy, finishSaveDialogDecision, persistNoAskIfChecked]);

  /** 取消：仅关闭弹窗回到应用，挂起的继续动作一并放弃（不切工作区不关窗） */
  const handleSaveDialogCancel = useCallback(() => {
    if (saveDialogBusy) {
      return;
    }
    setSaveDialogOpen(false);
    (window as unknown as Record<string, unknown>).__YUNA_UNTITLED_GUARD__ =
      false;
    pendingAfterSaveActionRef.current = null;
  }, [saveDialogBusy]);

  /** 应用工作区路径：缓存/恢复线程状态并后台补齐消息 */
  const applyWorkspacePath = useCallback(
    async (next: string) => {
      // info 打开/切换工作区即取消其隐藏态：重新打开的项目应重新出现在 agent 侧栏
      setHiddenAgentWorkspacePaths((prev) =>
        prev.filter((item) => normWorkspaceRootKey(item) !== normWorkspaceRootKey(next)),
      );
      const seq = ++workspaceSwitchSeqRef.current;
      const mark = (suffix: string) => {
        try {
          performance.mark(`void-ws-${seq}-${suffix}`);
        } catch {
          /* ignore */
        }
      };
      const measure = (
        name: string,
        startSuffix: string,
        endSuffix: string,
      ) => {
        try {
          performance.measure(
            name,
            `void-ws-${seq}-${startSuffix}`,
            `void-ws-${seq}-${endSuffix}`,
          );
        } catch {
          /* ignore */
        }
      };
      const t0 = performance.now();
      debugLog(`[perf][renderer] workspace switch START → ${next}`);
      mark('start');
      if (
        workspace &&
        normWorkspaceRootKey(workspace) !== normWorkspaceRootKey(next)
      ) {
        cacheThreadStateForWorkspace(workspace);
        // 工作区切换即终止旧工作区 editor 终端，防止旧会话进入新工作区布局
        if (isEditorTerminalWorkspaceSwitch(workspace, next)) {
          editorTerminalWorkspaceEpochRef.current += 1;
          editorTerminalCreateLockRef.current = false;
          killEditorTerminalSessionsForWorkspaceSwitch({
            shell,
            sessions: editorTerminalSessionsRef.current,
            setSessions: setEditorTerminalSessions,
            setActiveSessionId: setActiveEditorTerminalId,
          });
          editorTerminalSessionsRef.current = [];
        }
      }
      resetWorkspaceEphemeralState();
      const restoredFromCache = restoreThreadStateForWorkspace(next);
      if (!restoredFromCache) {
        resetThreadState({ keepSidebarThreads: true });
      }
      setWorkspace(next);
      mark('workspace-set');
      debugLog(
        `[perf][renderer] workspace:openPath+setState done in ${(performance.now() - t0).toFixed(1)}ms` +
          (restoredFromCache ? ' (cache restored)' : ''),
      );
      // 后台补齐线程/消息：打开工作区的交互先完成，慢 IPC 不再卡住 workspace 切换。
      void (async () => {
        const isLatestWorkspaceSwitch = () =>
          workspaceSwitchSeqRef.current === seq;
        const threadId = await refreshThreads({
          shouldApply: isLatestWorkspaceSwitch,
        });
        if (!isLatestWorkspaceSwitch()) {
          return;
        }
        mark('threads-done');
        measure('void-ws:apply-path:threads', 'start', 'threads-done');
        debugLog(
          `[perf][renderer] refreshThreads IPC round-trip done in ${(performance.now() - t0).toFixed(1)}ms`,
        );
        if (threadId) {
          await loadMessages(threadId, onMessagesLoaded);
          if (!isLatestWorkspaceSwitch()) {
            return;
          }
          restoreInFlightThreadUiIfNeeded(threadId);
          mark('messages-done');
          measure(
            'void-ws:apply-path:messages',
            'threads-done',
            'messages-done',
          );
          debugLog(
            `[perf][renderer] loadMessages done in ${(performance.now() - t0).toFixed(1)}ms`,
          );
        }
      })();
    },
    [
      shell,
      workspace,
      cacheThreadStateForWorkspace,
      resetWorkspaceEphemeralState,
      restoreThreadStateForWorkspace,
      resetThreadState,
      setWorkspace,
      setHiddenAgentWorkspacePaths,
      setEditorTerminalSessions,
      setActiveEditorTerminalId,
      refreshThreads,
      loadMessages,
      onMessagesLoaded,
      restoreInFlightThreadUiIfNeeded,
    ],
  );

  /** 按绝对路径打开工作区（无壳时降级打开选择器；存在未保存组合时先走保存询问） */
  const openWorkspaceByPathDirect = useCallback(
    async (path: string): Promise<void> => {
      if (!shell) {
        setWorkspacePickerOpen(true);
        return;
      }
      const r = (await shell.invoke('workspace:openPath', path)) as {
        ok: boolean;
        path?: string;
        configPath?: string;
        error?: string;
      };
      if (r.ok && r.path) {
        const resolvedPath = r.path;
        // info 打开即取消隐藏态：命中当前工作区或切换工作区都应让该项目重新出现在 agent 侧栏
        setHiddenAgentWorkspacePaths((prev) =>
          prev.filter((item) => normWorkspaceRootKey(item) !== normWorkspaceRootKey(resolvedPath)),
        );
        // 主进程解析后的根路径与当前 workspace 相同时勿再 applyWorkspacePath，否则会 clearWorkspaceConversationState
        // 把消息清空（侧栏 threadWorkspaceRoot 与 workspace 字符串略不一致时易误触发）。
        // info 例外：响应携带 configPath 说明是 .yuna-workspace 文件挂载——即使主 root 相同，
        // 身份也已切换为 file（参考项目列表可能变化），必须刷新 folders 展示
        if (
          workspace &&
          normWorkspaceRootKey(resolvedPath) === normWorkspaceRootKey(workspace) &&
          !r.configPath
        ) {
          if (import.meta.env.DEV) {
            debugLog(
              '[perf] openWorkspaceByPath: skip apply (resolved path matches current workspace)',
            );
          }
          return;
        }
        await applyWorkspacePath(resolvedPath);
        return;
      }
      const guardRejected =
        r.error === 'workspace-in-user-data' ||
        r.error === 'workspace-contains-user-data' ||
        r.error === 'workspace-in-install-dir' ||
        r.error === 'workspace-contains-install-dir';
      showTransientToast(
        false,
        r.error === 'workspace-in-user-data'
          ? t('ws.errInUserData')
          : r.error === 'workspace-contains-user-data'
            ? t('ws.errContainsUserData')
            : r.error === 'workspace-in-install-dir'
              ? t('ws.errInInstallDir')
              : r.error === 'workspace-contains-install-dir'
                ? t('ws.errContainsInstallDir')
                : (r.error ?? t('ws.openFailed')),
      );
      // info 守卫拒绝时只弹提示，不再打开选择器遮盖提示
      if (!guardRejected) {
        setWorkspacePickerOpen(true);
      }
    },
    [shell, applyWorkspacePath, workspace, setHiddenAgentWorkspacePaths, showTransientToast, t],
  );

  const openWorkspaceByPath = useCallback(
    async (path: string): Promise<boolean> => {
      if (!shell) {
        setWorkspacePickerOpen(true);
        return false;
      }
      // info 未保存组合拦截：记录待执行切换，弹窗确认（保存/丢弃）后再继续
      if (untitledConfigPath && !saveDialogBusy) {
        pendingAfterSaveActionRef.current = async () => {
          await openWorkspaceByPathDirect(path);
        };
        setSaveDialogOpen(true);
        return false;
      }
      await openWorkspaceByPathDirect(path);
      return true;
    },
    [shell, untitledConfigPath, saveDialogBusy, openWorkspaceByPathDirect],
  );

  /** 打开工作区目标决策响应（workspace:openWorkspaceTarget） */
  type OpenWorkspaceTargetResp = {
    ok?: boolean;
    action?: 'current' | 'focus' | 'open';
    error?: string;
  };

  /**
   * 打开工作区入口（欢迎页/侧栏项目切换/弹窗/文件菜单最近共用，严格按当前窗口布局分流）：
   * editor 布局 → 决策（同根 no-op / 聚焦持有 editor 窗口 / 其余）并新开独立 editor 窗口承载；
   * agent 布局 → 在当前窗口切换工作区并选中。
   */
  const openWorkspacePathForSurface = useCallback(
    async (path: string): Promise<boolean> => {
      if (!isEditorLayout || !shell) {
        return openWorkspaceByPath(path);
      }
      const decision = (await shell.invoke('workspace:openWorkspaceTarget', path)) as OpenWorkspaceTargetResp;
      if (decision?.ok && decision.action === 'open') {
        // info create=true 始终新建：决策已排除持有窗口（current/focus），复用聚焦会丢弃种子
        await shell.invoke('app:newEditorWindow', { projectPath: path, create: true });
        return true;
      }
      if (decision?.ok === false) {
        const code = decision.error;
        showTransientToast(
          false,
          code === 'workspace-in-user-data'
            ? t('ws.errInUserData')
            : code === 'workspace-contains-user-data'
              ? t('ws.errContainsUserData')
              : code === 'workspace-in-install-dir'
                ? t('ws.errInInstallDir')
                : code === 'workspace-contains-install-dir'
                  ? t('ws.errContainsInstallDir')
                  : (code ?? t('ws.openFailed')),
        );
        return false;
      }
      return true;
    },
    [isEditorLayout, shell, openWorkspaceByPath, showTransientToast, t],
  );

  /**
   * OpenWorkspaceModal 打开前置决策（严格按当前窗口布局分流）：
   * agent 布局放行本窗口挂载；editor 布局一律交由新开独立窗口/聚焦/同根处理，跳过本窗口挂载。
   */
  const onBeforeOpenWorkspace = useCallback(
    async (path: string): Promise<boolean> => {
      if (!isEditorLayout || !shell) {
        return true;
      }
      await openWorkspacePathForSurface(path);
      return false;
    },
    [isEditorLayout, shell, openWorkspacePathForSurface],
  );

  /** 侧栏项目箭头：仅切换分组展开/收起，不切换工作区 */
  const handleWorkspaceDisclosureToggle = useCallback(
    (path: string) => {
      closeWorkspaceMenu();
      toggleWorkspaceCollapsed(path);
    },
    [closeWorkspaceMenu, toggleWorkspaceCollapsed],
  );

  /** 侧栏项目主操作：非当前项目=切换工作区并展开分组，当前项目=折叠/展开 */
  const handleWorkspacePrimaryAction = useCallback(
    (path: string) => {
      if (
        !workspace ||
        normWorkspaceRootKey(path) !== normWorkspaceRootKey(workspace)
      ) {
        closeWorkspaceMenu();
        const pathKey = normWorkspaceRootKey(path);
        setCollapsedAgentWorkspacePaths((prev) =>
          prev.filter((item) => normWorkspaceRootKey(item) !== pathKey),
        );
        // info 统一走 surface 决策入口（editor 窗口跨项目时同根 no-op/聚焦持有窗口/共存打开）
        void openWorkspacePathForSurface(path);
        return;
      }
      handleWorkspacePrimaryActionBase(path);
    },
    [
      workspace,
      closeWorkspaceMenu,
      setCollapsedAgentWorkspacePaths,
      openWorkspacePathForSurface,
      handleWorkspacePrimaryActionBase,
    ],
  );

  const { executeEditAction } = useEditCommands({
    shell,
    t,
    monacoEditorRef,
    flashComposerAttachErr,
  });

  /** 订阅主进程 IDE 打开参数推送（Dock 拖放项目 → 已开窗口切换工作区） */
  useEffect(() => {
    if (!shell?.subscribeIdeOpenParams) {
      return undefined;
    }
    return shell.subscribeIdeOpenParams((payload) => {
      const projectPath = payload?.projectPath;
      if (projectPath) {
        void openWorkspaceByPath(projectPath);
      }
    });
  }, [shell, openWorkspaceByPath]);

  // 优化的回调函数,避免 JSX 中创建内联函数
  const handleCloseWorkspacePicker = useCallback(
    () => setWorkspacePickerOpen(false),
    [],
  );
  const handleCloseQuickOpen = useCallback(() => {
    setQuickOpenOpen(false);
    setQuickOpenSeed('');
  }, []);
  /** 打开归档会话检索（先收起快速打开） */
  const openArchiveSearch = useCallback(() => {
    setQuickOpenOpen(false);
    setQuickOpenSeed('');
    setArchiveSearchOpen(true);
  }, []);
  /** 关闭归档会话检索 */
  const handleCloseArchiveSearch = useCallback(() => setArchiveSearchOpen(false), []);
  /** 打开后台任务抽屉：可携带会话过滤与需定位的任务 id */
  const openAsyncJobsDrawer = useCallback(
    (jobId?: string | null, threadId?: string | null) => {
      setAsyncJobsDrawerThreadId(threadId ?? null);
      setAsyncJobsFocusJobId(jobId ?? null);
      setAsyncJobsDrawerOpen(true);
    },
    [],
  );
  /** 关闭后台任务抽屉并清理定位状态 */
  const handleCloseAsyncJobsDrawer = useCallback(() => {
    setAsyncJobsDrawerOpen(false);
    setAsyncJobsDrawerThreadId(null);
    setAsyncJobsFocusJobId(null);
  }, []);
  const handleCloseModelPicker = useCallback(
    () => setModelPickerOpen(false),
    [],
  );
  const handleClosePlusMenu = useCallback(() => setPlusMenuOpen(false), []);
  const handleToggleFileMenu = useCallback(
    () => toggleMenubarMenu('file'),
    [toggleMenubarMenu],
  );
  const handleToggleEditMenu = useCallback(
    () => toggleMenubarMenu('edit'),
    [toggleMenubarMenu],
  );
  const handleCloseEditorChatMore = useCallback(
    () => setEditorChatMoreOpen(false),
    [],
  );
  const handleOpenSettingsGeneral = useCallback(
    () => openSettingsPage('general'),
    [openSettingsPage],
  );
  const handleOpenSettingsModels = useCallback(
    () => openSettingsPage('models'),
    [openSettingsPage],
  );
  const handleOpenSettingsRules = useCallback(
    () => openSettingsPage('ecosystem'),
    [openSettingsPage],
  );
  const handleOpenSettingsTools = useCallback(
    () => openSettingsPage('ecosystem'),
    [openSettingsPage],
  );
  /** 打开人设设置页（+ 菜单人设入口跳转） */
  const handleOpenSettingsPersona = useCallback(
    () => openSettingsPage('persona'),
    [openSettingsPage],
  );
  const handleOpenAutoUpdate = useCallback(
    () => openSettingsPage('autoUpdate'),
    [openSettingsPage],
  );

  /** 打开编码 CLI 设置页（+ 菜单 codecli 子菜单 footer 引导入口） */
  const handleOpenCodeCliSettings = useCallback(() => openSettingsPage('codeCli'), [openSettingsPage]);

  /** 选中编码 CLI 启动 ACP 会话（T20）：确保目标会话 → start-session → 绑定写 ref → 提示可发消息 */
  const handleSelectCodeCli = useCallback(
    async (cliId: string) => {
      if (!shell) {
        return;
      }
      // info 模型拦截：ACP 启动以对话框当前生效模型驱动（提供商凭证复用），未选模型直接提示不发请求
      const effectiveModelId = (currentThreadModelId || defaultModel || '').trim();
      if (!effectiveModelId) {
        showTransientToast(false, t('app.codeCliAcpModelRequired'));
        return;
      }
      // info 已有会话切换智能体需确认：换绑会结束旧 ACP 会话并开启新会话
      const existingBinding = currentId ? codeCliAcpBindingsRef.current[currentId] : null;
      if (hasConversation && existingBinding?.cliId !== cliId) {
        const confirmed = window.confirm(
          t('app.codeCliAcpSwitchConfirm', {
            from: existingBinding?.cliId ?? t('app.codeCliAcpBuiltinAgent'),
            to: cliId,
          }),
        );
        if (!confirmed) {
          return;
        }
      }
      // info 确保目标会话：无 currentId 时自动创建（已有会话按 T46 换绑语义重建）
      let targetThreadId = currentId;
      if (!targetThreadId) {
        try {
          const created = (await shell.invoke('threads:create')) as { id: string };
          if (!created?.id) {
            return;
          }
          targetThreadId = created.id;
          await refreshThreads();
          setCurrentId(created.id);
        } catch {
          return;
        }
      }
      // info 在途标记登记（令牌持有本 start 身份）：模式行切换标记取消；兄弟 start 顶替时以身份比较识别
      const inFlightToken = { cancelled: false };
      codeCliAcpStartInFlightRef.current.set(targetThreadId, inFlightToken);
      try {
        // info ACP 超时按 CLI 握手预算派生（≥3×handshake：initialize 重试×2 + session/new；上限 480s 防 claude 系长握手被 abort）
        const handshakeMs = CODE_CLI_TOOL_PRESET_MAP[cliId as CodeCli]?.acp?.handshakeTimeoutMs ?? 120_000;
        const startTimeoutMs = Math.min(handshakeMs * 3, 480_000);
        // info 占位绑定先于 start 写入（参考项目 conversation 先于 agent 启动的相同时序）：
        // info start 握手期间主进程即推送 state_change(active)/session_assigned 事件，
        // info handleAcpEvent 按绑定门控入库——绑定晚于事件会让 active 事件被丢弃，状态卡永久停在 connecting
        codeCliAcpBindingsRef.current = {
          ...codeCliAcpBindingsRef.current,
          [targetThreadId]: {
            threadId: targetThreadId,
            cliId: cliId as import('../../../../../../../shared/types/codeCliAcp').CodeCliAcpBinding['cliId'],
            acpSessionId: '',
            model: null,
            mode: null,
            gen: 0,
            cwd: workspace ?? '',
          },
        };
        setAcpThreadBinding(targetThreadId, { cliId, model: effectiveModelId });
        // info 选定即 connecting：状态卡即时反馈（成功/失败由 state_change 推送收敛）
        markAcpSessionState(targetThreadId, 'connecting');
        const res = await axiosInstance.post(NodeIPCServerUrl.CodeCliAcpStartSession, {
          threadId: targetThreadId,
          cliId,
          // info 对话框模型驱动：传入当前生效模型目录 id（providerId/apiModelId），主进程按所选提供商解析凭证
          model: effectiveModelId,
          // info 会话工作区：CLI 工具执行以当前工作区为根（缺省时主进程回落自身 cwd）
          ...(workspace ? { cwd: workspace } : {}),
        }, { timeout: startTimeoutMs });
        const data = res.data as {
          acpSessionId?: string;
          models?: unknown[];
          currentModelId?: string;
          modes?: unknown[];
          currentModeId?: string;
          configOptions?: unknown[];
          authMethods?: unknown[];
          error?: { message?: string };
        };
        if (data?.error || !data?.acpSessionId) {
          // info 启动失败：清理占位绑定（ref + store），状态卡 error 态承载重试
          const { [targetThreadId]: _removed, ...restBindings } = codeCliAcpBindingsRef.current;
          codeCliAcpBindingsRef.current = restBindings;
          removeAcpThreadBinding(targetThreadId);
          markAcpSessionState(targetThreadId, 'error');
          showTransientToast(false, data?.error?.message || t('app.codeCliAcpStartFailed'));
          return;
        }
        // info 用户已切回内置模式（取消/顶替）：占位绑定已被解绑或被新 start 接管，此处终止本次后端会话并放弃固化
        const inFlightCurrent = codeCliAcpStartInFlightRef.current.get(targetThreadId);
        if (inFlightCurrent !== inFlightToken || inFlightToken.cancelled) {
          void axiosInstance.post(NodeIPCServerUrl.CodeCliAcpStop, { threadId: targetThreadId }).catch(() => {});
          return;
        }
        // info 绑定固化 ref：acpSessionId 覆盖占位值，随后的 sendMessage 立即按 ACP 会话分流
        codeCliAcpBindingsRef.current = {
          ...codeCliAcpBindingsRef.current,
          [targetThreadId]: {
            threadId: targetThreadId,
            // info 菜单项 cliId 源自 CodeCli preset id（选择器数据源），此处收敛类型
            cliId: cliId as import('../../../../../../../shared/types/codeCliAcp').CodeCliAcpBinding['cliId'],
            acpSessionId: data.acpSessionId,
            // info 绑定固化携带本次启动的生效模型（预热唤醒路径透传主进程复用同一凭证来源）
            model: effectiveModelId,
            mode: null,
            gen: 0,
            cwd: workspace ?? '',
          },
        };
        // info 绑定快照写入 store（T23 会话头徽标/选择器渲染门控 + 候选列表数据源；model 供状态卡重试透传）
        setAcpThreadBinding(targetThreadId, {
          cliId,
          model: effectiveModelId,
          sessionInit: {
            acpSessionId: data.acpSessionId,
            models: data.models ?? [],
            ...(data.currentModelId ? { currentModelId: data.currentModelId } : {}),
            modes: data.modes ?? [],
            ...(data.currentModeId ? { currentModeId: data.currentModeId } : {}),
            configOptions: data.configOptions ?? [],
            authMethods: data.authMethods ?? [],
          } as import('../../../../../../../shared/types/codeCliAcp').AcpSessionInit,
        });
        // info STATE 快照兜底校准：start 期间推送的事件若因时序丢失，快照强制收敛 sessionState（active）
        void axiosInstance
          .post(NodeIPCServerUrl.CodeCliAcpState, { threadId: targetThreadId })
          .then((snapRes) => {
            const snap = (snapRes.data as { snapshot?: { state: string; gen: number; turnActive: boolean; lastEventAt: number; turnStartedAt?: number; turnIdleTimeoutMs?: number; queue: { id: string; text: string }[]; pendingPermissions: unknown[]; supportsYolo?: boolean; yoloAutoAnswer?: boolean } | null }).snapshot;
            if (snap) {
              restoreAcpStreamSnapshot(targetThreadId, snap);
            }
          })
          .catch(() => {
            /* info 快照失败静默：事件流已在占位绑定下正常入库 */
          });
        showTransientToast(true, t('app.codeCliAcpStarted'));
      } catch (e) {
        // info 请求异常（超时/网络）：清理占位绑定 + error 收敛
        const { [targetThreadId]: _removed, ...restBindings } = codeCliAcpBindingsRef.current;
        codeCliAcpBindingsRef.current = restBindings;
        removeAcpThreadBinding(targetThreadId);
        markAcpSessionState(targetThreadId, 'error');
        showTransientToast(false, e instanceof Error ? e.message : String(e));
      } finally {
        // info 在途标记注销：仅当 Map 中仍是本 start 令牌时删除，防止误删兄弟 start 的标记
        if (codeCliAcpStartInFlightRef.current.get(targetThreadId) === inFlightToken) {
          codeCliAcpStartInFlightRef.current.delete(targetThreadId);
        }
      }
    },
    [shell, currentId, hasConversation, refreshThreads, setCurrentId, showTransientToast, t, workspace, currentThreadModelId, defaultModel],
  );

  /** 模式行点击（+ 菜单）：新线程阶段存在 ACP 绑定时先解绑并终止后端会话，恢复内置模式选中态 */
  const handleSelectComposerMode = useCallback(
    (mode: ComposerMode) => {
      // info 仅新线程（无会话）允许解绑：进行中的 ACP 会话保持现状，避免误杀（有会话时入口已隐藏且仅切模式）
      if (!hasConversation && currentId && codeCliAcpBindingsRef.current[currentId]) {
        // info 标记取消：start 在途时成功固化分支据此放弃写入，防止绑定复活
        const inFlight = codeCliAcpStartInFlightRef.current.get(currentId);
        if (inFlight) {
          inFlight.cancelled = true;
        }
        // info 清理占位/固化绑定（ref + store）：勾选态与消息分流随即恢复内置模式
        const { [currentId]: _removed, ...restBindings } = codeCliAcpBindingsRef.current;
        codeCliAcpBindingsRef.current = restBindings;
        removeAcpThreadBinding(currentId);
        // info best-effort 终止后端启动中的 ACP 会话（失败静默：绑定已清，消息不会再误分流）
        void axiosInstance.post(NodeIPCServerUrl.CodeCliAcpStop, { threadId: currentId }).catch(() => {});
      }
      setComposerModePersist(mode);
    },
    [currentId, hasConversation, setComposerModePersist],
  );

  /** 切换左侧栏显隐 */
  const toggleSidebarVisibility = useCallback(() => {
    setLeftSidebarOpen((open) => !open);
  }, []);

  /** 切换终端面板显隐（仅 editor 布局） */
  const toggleTerminalVisibility = useCallback(() => {
    if (layoutMode !== 'editor' || !workspace) {
      return;
    }
    setEditorTerminalVisible((visible) => !visible);
  }, [layoutMode, workspace, setEditorTerminalVisible]);

  /** 打开编辑器终端面板并切到终端页（对话栏更多菜单与顶部终端共用同一面板/会话） */
  const openEditorTerminalPanel = useCallback(() => {
    if (layoutMode !== 'editor' || !workspace) {
      return;
    }
    setEditorTerminalVisible(true);
    requestIdeViewFocus(IDE_VIEW_ID_TERMINAL);
  }, [layoutMode, workspace, setEditorTerminalVisible]);

  /** 打开右侧栏指定视图 */
  const openAgentRightSidebarView = useCallback(
    (view: AgentRightSidebarView) => {
      setAgentRightSidebarView(view);
      setAgentRightSidebarOpen(true);
    },
    [],
  );

  /**
   * 打开 ai-changes 面板并定位到指定轮（可携带文件路径）。
   * focusNonce 自增确保重复点击同一文件也会重新触发滚动定位。
   */
  const openAiChangesTurn = useCallback(
    (turnId: string, relPath?: string) => {
      setAiChangesActiveTurnId(turnId);
      setAiChangesFocusPath(relPath ?? null);
      setAiChangesFocusNonce((n) => n + 1);
      setAgentRightSidebarView('ai-changes');
      setAgentRightSidebarOpen(true);
    },
    [],
  );

  /** 切换右侧栏视图（同视图再点则收起） */
  const toggleAgentRightSidebarView = useCallback(
    (view: AgentRightSidebarView) => {
      if (agentRightSidebarOpen && agentRightSidebarView === view) {
        setAgentRightSidebarOpen(false);
        return;
      }
      setAgentRightSidebarView(view);
      setAgentRightSidebarOpen(true);
    },
    [agentRightSidebarOpen, agentRightSidebarView],
  );

  /** 选择右栏插件 tab（记录选中插件 id；右栏未处于 plugin-tab 视图时切过去） */
  const onSelectPluginTab = useCallback(
    (pluginId: string) => {
      setPluginTabPluginId(pluginId);
      if (!(agentRightSidebarOpen && agentRightSidebarView === 'plugin-tab')) {
        toggleAgentRightSidebarView('plugin-tab');
      }
    },
    [agentRightSidebarOpen, agentRightSidebarView, toggleAgentRightSidebarView],
  );

  /** 切换 diff 面板（agent 布局的右侧栏 git 视图） */
  const toggleDiffPanelVisibility = useCallback(() => {
    if (layoutMode !== 'agent') {
      return;
    }
    toggleAgentRightSidebarView('git');
  }, [layoutMode, toggleAgentRightSidebarView]);

  /** 用外部工具（VS Code 等）打开工作区/文件 */
  const launchWorkspaceWithTool = useCallback(
    async (
      tool: WorkspaceLauncherTool,
      options?: {
        relPath?: string;
        revealLine?: number;
        revealEndLine?: number;
      },
    ) => {
      if (!shell || !workspace) {
        flashComposerAttachErr(t('app.noWorkspace'));
        return;
      }
      try {
        const r = (await shell.invoke('workspace:openInExternalTool', {
          tool,
          relPath: options?.relPath,
          revealLine: options?.revealLine,
          revealEndLine: options?.revealEndLine,
        })) as {
          ok?: boolean;
          code?: string;
          error?: string;
        };
        if (!r?.ok) {
          if (r?.code === 'tool-unavailable') {
            flashComposerAttachErr(
              t('app.workspaceLauncher.toolUnavailable', {
                app: workspaceLauncherLabel(t, tool),
              }),
            );
            return;
          }
          if (r?.code === 'no-workspace') {
            flashComposerAttachErr(t('app.noWorkspace'));
            return;
          }
          flashComposerAttachErr(
            r?.error ??
              t('app.workspaceLauncher.openFailed', {
                app: workspaceLauncherLabel(t, tool),
              }),
          );
        }
      } catch (e) {
        flashComposerAttachErr(e instanceof Error ? e.message : String(e));
      }
    },
    [shell, workspace, flashComposerAttachErr, t],
  );

  /** 在外部工具中打开会话文件预览对应文件 */
  const openAgentFilePreviewInWorkspaceLauncher = useCallback(
    (relPath: string, revealLine?: number, revealEndLine?: number) => {
      void launchWorkspaceWithTool(readStoredWorkspaceLauncher(), {
        relPath,
        revealLine,
        revealEndLine,
      });
    },
    [launchWorkspaceWithTool],
  );

  const {
    onNewThread,
    composerInvokeNewThread,
    onNewThreadForWorkspace,
    onSelectThread,
    goToPreviousThread,
    goToNextThread,
    goThreadBack,
    goThreadForward,
    commitThreadTitleEdit,
    cancelThreadTitleEdit,
    beginThreadTitleEdit,
    onToggleThreadPin,
  } = useThreadActions({
    shell,
    workspace,
    currentId,
    currentIdRef,
    awaitingReply,
    threads,
    threadsChrono,
    sidebarThreadsByPathKey,
    threadNavigation,
    setThreadNavigation,
    skipThreadNavigationRecordRef,
    messagesRef,
    messagesThreadIdRef,
    setCurrentId,
    setMessages,
    setMessagesThreadId,
    loadMessages,
    refreshThreads,
    onMessagesLoaded,
    restoreInFlightThreadUiIfNeeded,
    openWorkspaceByPath,
    closeWorkspaceMenu,
    setHiddenAgentWorkspacePaths,
    setLastTurnUsage,
    setAwaitingReply,
    setStreamingThreadId,
    setStreaming,
    setStreamingThinking,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    streamStartedAtRef,
    firstTokenAtRef,
    setComposerSegments,
    setInlineResendSegments,
    setResendFromUserIndex,
    composerRichBottomRef,
    composerRichHeroRef,
    setParsedPlan,
    setPlanFilePath,
    setPlanFileRelPath,
    planQuestionDismissedByThreadRef,
    setAgentFilePreview,
    editingThreadId,
    setEditingThreadId,
    editingThreadWorkspacePath,
    setEditingThreadWorkspacePath,
    setEditingThreadTitleDraft,
    threadTitleDraftRef,
    threadTitleInputRef,
    confirmDeleteId,
    setConfirmDeleteId,
    confirmDeleteTimerRef,
    clearTeamSession,
    clearAgentSession,
    ipcInFlightChatThreadIdRef,
    offThreadStreamDraftsRef,
    setEditorThreadHistoryOpen,
    onNewThreadRef,
  });

  /** 为 DSH uiWorkspace 提供稳定的 IDE 导航入口。 */
  useEffect(() => registerDshWorkspaceNavigationHost({
    openSession: async (sessionId, workspacePath) => {
      await onSelectThread(sessionId, workspacePath);
    },
    openWorkspace: async (path) => openWorkspaceByPath(path),
    createSession: async (workspacePath) => {
      if (!shell) {
        throw new Error('IDE shell is unavailable');
      }
      if (
        workspacePath &&
        (!workspace || normWorkspaceRootKey(workspacePath) !== normWorkspaceRootKey(workspace))
      ) {
        const opened = await openWorkspaceByPath(workspacePath);
        if (!opened) {
          throw new Error(`IDE could not open workspace: ${workspacePath}`);
        }
      }
      const created = (await shell.invoke('threads:create')) as { id?: string };
      if (!created?.id) {
        throw new Error('IDE did not return a created session id');
      }
      await refreshThreads();
      await onSelectThread(created.id, workspacePath);
      return created.id;
    },
    clearSession: (sessionId) => {
      if (currentId === sessionId || currentId === null) {
        setCurrentId(null);
        setMessages([]);
        setMessagesThreadId(null);
      }
    },
  }), [
    shell,
    workspace,
    currentId,
    openWorkspaceByPath,
    onSelectThread,
    refreshThreads,
    setCurrentId,
    setMessages,
    setMessagesThreadId,
  ]);

  /** 官方 sessions create/refresh/fork 使用 IDE 现有线程持久化与 JSONL fork。 */
  useEffect(() => dshRetainedSessionService.registerLifecycleHost({
    refresh: async () => {
      await Promise.all([refreshThreads(), refreshAgentSidebarThreads(agentSidebarThreadFetchPaths)]);
    },
    create: async (input) => {
      if (!shell) {
        throw new Error('IDE shell is unavailable');
      }
      const workspaces = getDshWorkspacesHostService().list.getSnapshot();
      const workspacePath = input.workspaceId
        ? workspaces.items.find((item) => item.workspaceId === input.workspaceId)?.path
        : input.cwd;
      if (input.workspaceId && !workspacePath) {
        throw new Error(`unknown workspace: ${input.workspaceId}`);
      }
      if (input.sessionId) {
        const reusable = dshRetainedSessionService.list.getSnapshot().byId[input.sessionId];
        if (
          reusable?.blank === true &&
          (!workspacePath || !reusable.cwd || normWorkspaceRootKey(reusable.cwd) === normWorkspaceRootKey(workspacePath))
        ) {
          return input.sessionId;
        }
      }
      if (
        workspacePath &&
        (!workspace || normWorkspaceRootKey(workspacePath) !== normWorkspaceRootKey(workspace))
      ) {
        const opened = await openWorkspaceByPath(workspacePath);
        if (!opened) {
          throw new Error(`IDE could not open workspace: ${workspacePath}`);
        }
      }
      const created = (await shell.invoke('threads:create', {
        ...(input.agentPreset ? { agentPreset: input.agentPreset } : {}),
      })) as { id?: string };
      if (!created?.id) {
        throw new Error('IDE did not return a created session id');
      }
      await refreshThreads();
      await refreshAgentSidebarThreads(agentSidebarThreadFetchPaths);
      return created.id;
    },
    fork: async (input) => {
      if (!shell) {
        throw new Error('IDE shell is unavailable');
      }
      const result = (await shell.invoke('chat:dshForkSession', input)) as {
        ok?: boolean;
        id?: string;
        error?: string;
      };
      if (!result.ok || !result.id) {
        throw new Error(result.error || 'IDE session fork failed');
      }
      await refreshThreads();
      await refreshAgentSidebarThreads(agentSidebarThreadFetchPaths);
      return result.id;
    },
  }), [shell, workspace, openWorkspaceByPath, refreshThreads, refreshAgentSidebarThreads, agentSidebarThreadFetchPaths]);

  /** 把 IDE 当前会话和它所属的 DSH 工作区同步给插件根 standard hooks。 */
  useEffect(() => {
    const workspaces = getDshWorkspacesHostService();
    const publish = (): void => {
      const workspacePath = workspace ?? undefined;
      const workspaceId = workspacePath
        ? workspaces.list.getSnapshot().items.find(
            (item) => normWorkspaceRootKey(item.path) === normWorkspaceRootKey(workspacePath),
          )?.workspaceId
        : undefined;
      publishDshWorkspaceNavigationSnapshot({
        ...(currentId ? { sessionId: currentId } : {}),
        ...(workspacePath ? { workspacePath } : {}),
        ...(workspaceId ? { workspaceId } : {}),
      });
    };
    publish();
    return workspaces.list.subscribe(publish);
  }, [currentId, workspace]);

  /** 首次接入 DSH 时把 IDE 已有工作区与别名迁入官方工作区登记。 */
  useEffect(() => {
    if (!shell) return;
    const normalized = (value: string): string => value.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const paths = new Set<string>();
    if (workspace) paths.add(workspace);
    for (const value of [...homeRecents, ...folderRecents, ...Object.keys(workspaceAliases)]) {
      if (value?.trim()) paths.add(value);
    }
    const entries = [...paths].map((pathValue) => ({
      identity: untitledConfigPath && pathValue === workspace
        ? `untitled:${normalized(untitledConfigPath)}`
        : `folder:${normalized(pathValue)}`,
      path: pathValue,
      title: workspaceAliases[pathValue]?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    }));
    if (entries.length === 0) return;
    void shell.invoke('workspace:dshImportLegacy', entries)
      .then(() => getDshWorkspacesHostService().refresh())
      .catch((error: unknown) => console.warn('DSH legacy workspace migration failed:', error));
  }, [shell, workspace, untitledConfigPath, homeRecents, folderRecents, workspaceAliases]);

  /** 发送回调 ref（避免依赖抖动） */
  const onSendRef = useRef<
    (textOverride?: string, opts?: OnSendOptions) => Promise<void>
  >(async () => {});

  onSendRef.current = async (textOverride?: string, opts?: OnSendOptions) => {
    const resendIdx = resendFromUserIndex;
    let segments =
      resendIdx !== null
        ? getInlineResendSegments()
        : opts?.segmentsOverride ?? getComposerSegments();
    // info 发送兜底（前置于 wire text 生成）：非多模态模型剥离图片 segment 并提示
    // info（防静默丢图无感知；content 与 parts 双侧一致剥离，防 @relPath 残留误导模型）
    // info 解析链用 ||：currentThreadModelId 恒为字符串，?? 会让空串阻断全局默认回落
    const effectiveModelIdEarly = (
      opts?.modelIdOverride || currentThreadModelId || defaultModel
    ).trim();
    if (effectiveModelIdEarly && !isModelVisionEnabled(effectiveModelIdEarly)) {
      const imageSegments = segments.filter(
        (s) => s.kind === 'file' && (s.imageMeta != null || isImagePath(s.path)),
      );
      if (imageSegments.length > 0) {
        segments = segments.filter(
          (s) => !(s.kind === 'file' && (s.imageMeta != null || isImagePath(s.path))),
        );
        flashComposerAttachErr(t('composer.imageDroppedToast', { n: imageSegments.length }));
      }
    }
    const fromSegments = segmentsToWireText(segments).trim();
    const text =
      resendIdx === null &&
      typeof textOverride === 'string' &&
      textOverride.trim().length > 0
        ? textOverride.trim()
        : fromSegments;
    if (!shell) {
      return;
    }
    let targetThreadId = opts?.threadId ?? currentId;
    /** 本轮发送是否自动创建了会话（新项目无会话时免去手动点击「新会话」） */
    let autoCreatedThreadId: string | null = null;
    /** 确保存在目标会话：无会话时先自动创建，再同步侧栏列表与选中态 */
    const ensureThreadId = async (): Promise<string | null> => {
      if (targetThreadId) {
        return targetThreadId;
      }
      try {
        const created = (await shell.invoke('threads:create')) as {
          id: string;
        };
        if (!created?.id) {
          return null;
        }
        targetThreadId = created.id;
        autoCreatedThreadId = created.id;
        await refreshThreads();
        setCurrentId(created.id);
        return created.id;
      } catch (err) {
        console.error('[composer-autocreate-thread]', err);
        return null;
      }
    };

    const wizardSlug =
      resendIdx === null &&
      opts?.segmentsOverride === undefined &&
      (typeof textOverride !== 'string' || textOverride.trim().length === 0)
        ? getLeadingWizardCommand(getComposerSegments())
        : null;
    if (wizardSlug) {
      if (segmentsTrimmedEmpty(getComposerSegments())) {
        return;
      }
      const ensuredThreadId = await ensureThreadId();
      if (!ensuredThreadId) {
        return;
      }
      /* 关闭 portaled 菜单（slash 等 z-index ~20001），否则会盖在内嵌向导上导致选项无法点击 */
      slashCommand.closeSlashMenu();
      atMention.closeAtMenu();
      setPlusMenuOpen(false);
      setModelPickerOpen(false);
      setWizardPending({
        kind: wizardSlug,
        targetThreadId: ensuredThreadId,
        tailSegments: getComposerSegments().slice(1),
      });
      return;
    }

    if (!text) {
      return;
    }
    // info 发送模型解析：显式覆盖 > 会话记忆 > 全局默认（会话互不串扰）
    // info 解析链用 ||：currentThreadModelId 恒为字符串，?? 会让空串阻断全局默认回落
    const effectiveModelId = (
      opts?.modelIdOverride || currentThreadModelId || defaultModel
    ).trim();
    if (!effectiveModelId) {
      flashComposerAttachErr(t('app.noModelSelected'));
      return;
    }
    const ensuredThreadId = await ensureThreadId();
    if (!ensuredThreadId) {
      return;
    }
    await sendMessage(text, {
      ...opts,
      ...(autoCreatedThreadId ? { threadId: autoCreatedThreadId } : null),
      // info 联网开关仅开启时透传 true（关闭保持既有工具面）
      ...(webSearchEnabled ? { webSearch: true } : {}),
      segments,
    });
    // info 发送成功记录输入历史（结构化 parts：chip 随历史恢复；内联重发不计入）
    if (resendIdx === null) {
      composerInputHistory.push(segmentsToParts(segments));
    }
  };

  /** 发送当前输入（支持文本覆盖与发送选项） */
  const onSend = useCallback(
    async (textOverride?: string, opts?: OnSendOptions) => {
      return onSendRef.current(textOverride, opts);
    },
    [],
  );

  /** 供快捷键上下文使用的发送动作 */
  const composerInvokeSend = useCallback(() => {
    return onSendRef.current();
  }, []);

  /** 以给定文本直接发送（语音转写等纯文本入口） */
  const composerInvokeSendText = useCallback(
    (text: string) => {
      void onSend(text);
    },
    [onSend],
  );

  /** DSH codec 已完成引用序列化，直接把该次模型化片段交给真实发送链。 */
  const composerInvokeSendSegments = useCallback(
    (segments: ComposerSegment[]) => onSendRef.current(undefined, { segmentsOverride: segments }),
    [],
  );

  /** 订阅聚焦指定会话事件（托盘/其他窗口发起） */
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ threadId?: string }>).detail;
      const threadId =
        typeof detail?.threadId === 'string' ? detail.threadId : '';
      if (!threadId) return;
      void (async () => {
        try {
          // info 事件到达时是否已在目标线程：先按进入 handler 的焦点判定，
          // info 避免 refreshThreads 的中间态把“同线程聚焦”误判成切线程而打断内联编辑
          const threadChanged = shouldResetInlineResendOnThreadChange(currentIdRef.current, threadId);
          await refreshThreads();
          // info 同步写入焦点 ref：loadMessages 的 stale 守卫按本次目标线程判定，
          // info 避免 refreshThreads 已知焦点、React 提交滞后时把目标线程消息丢弃
          currentIdRef.current = threadId;
          setCurrentId(threadId);
          if (threadChanged) {
            // info 外部聚焦/线程切换时退出内联编辑态，再加载目标线程消息
            setResendFromUserIndex(null);
            setResendMessageId(null);
            setInlineResendSegments([]);
          }
          await loadMessages(threadId);
        } catch (err) {
          console.error('[focus-thread]', err);
        }
      })();
    };
    window.addEventListener('yuna-shell:focusThread', handler);
    return () => {
      window.removeEventListener('yuna-shell:focusThread', handler);
    };
  }, [refreshThreads, setCurrentId, loadMessages, currentIdRef, setInlineResendSegments, setResendFromUserIndex, setResendMessageId]);

  /** 订阅桌宠跳转会话事件（主进程 petFocusThread 广播；转派相同 CustomEvent 复用既有聚焦逻辑） */
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      'pet:focus-thread',
      (payload: unknown) => {
        const threadId =
          typeof (payload as { threadId?: unknown })?.threadId === 'string'
            ? (payload as { threadId: string }).threadId
            : '';
        if (!threadId) return;
        window.dispatchEvent(
          new CustomEvent('yuna-shell:focusThread', { detail: { threadId } }),
        );
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  /** 订阅打开设置页事件（ACP 状态卡「打开编码 CLI 设置」等内嵌入口发起；旧 id 经重定向映射解析） */
  useEffect(() => {
    const handler = (event: Event) => {
      const nav = (event as CustomEvent<{ nav?: string }>).detail?.nav;
      if (!nav || !isKnownSettingsNavRequest(nav)) return;
      openSettingsPage(nav);
    };
    window.addEventListener('yuna-shell:openSettings', handler);
    return () => {
      window.removeEventListener('yuna-shell:openSettings', handler);
    };
  }, [openSettingsPage]);

  /** 订阅预览重试结果事件（appCast 浮层按钮无 loading，宿主给出可见反馈） */
  useEffect(() => {
    const handler = (event: Event) => {
      const ok = (event as CustomEvent<{ ok?: boolean }>).detail?.ok === true;
      void message.info(ok ? t('app.appCastRetryStarted') : t('app.appCastRetryFailed'));
    };
    window.addEventListener('yuna-shell:appCastRetry', handler);
    return () => {
      window.removeEventListener('yuna-shell:appCastRetry', handler);
    };
  }, [t]);

  /** 订阅打开后台任务抽屉事件（composer `/jobs` 等内嵌入口发起） */
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ threadId?: string }>).detail;
      openAsyncJobsDrawer(null, detail?.threadId ?? null);
    };
    window.addEventListener('yuna-shell:openAsyncJobs', handler);
    return () => {
      window.removeEventListener('yuna-shell:openAsyncJobs', handler);
    };
  }, [openAsyncJobsDrawer]);

  /** 订阅截屏分析派发：创建会话并自动发送分析提示词 */
  useEffect(() => {
    const unsub = window.yunaShell?.subscribeCaptureAnalysisDispatch?.(
      (payload) => {
        const prompt =
          typeof payload?.prompt === 'string' ? payload.prompt.trim() : '';
        if (!prompt || !shell) {
          return;
        }
        const mode = typeof payload?.mode === 'string' ? payload.mode : 'auto';
        const sourceUrl =
          typeof payload?.sourceUrl === 'string' ? payload.sourceUrl : '';
        const host = sourceUrl ? safeHostFromUrl(sourceUrl) : '';
        const modeLabel = CAPTURE_ANALYSIS_MODE_LABELS[mode] ?? mode;
        const title = host
          ? `Capture · ${modeLabel} · ${host}`
          : `Capture · ${modeLabel}`;
        void (async () => {
          try {
            const created = (await shell.invoke('threads:create')) as {
              id: string;
            };
            if (!created?.id) return;
            await shell
              .invoke('threads:rename', created.id, title)
              .catch(() => {});
            setComposerModePersist('agent');
            // info 捕获分发替换输入框内容前显式暂存草稿（结构化 parts 保留 chip；仅内存栈；↑ 可召回）
            composerHistoryRememberDraftRef.current(segmentsToParts(composerSegmentsMirrorRef.current));
            // info 内联编辑中的内容同样暂存后丢弃（inline 重发槽不归底部输入框管）
            composerHistoryRememberDraftRef.current(segmentsToParts(inlineResendSegmentsMirrorRef.current));
            setComposerSegments([]);
            setInlineResendSegments([]);
            setResendFromUserIndex(null);
            await refreshThreads();
            setCurrentId(created.id);
            await loadMessages(created.id);
            await shell
              .invoke('browserCapture:analysisRecord', {
                threadId: created.id,
                mode,
                title,
                sourceUrl,
              })
              .catch(() => {});
            window.requestAnimationFrame(() => {
              void onSend(prompt);
            });
          } catch (err) {
            console.error('[capture-analysis-dispatch]', err);
          }
        })();
      },
    );
    return () => {
      unsub?.();
    };
  }, [
    shell,
    refreshThreads,
    setCurrentId,
    loadMessages,
    setComposerModePersist,
    setComposerSegments,
    setInlineResendSegments,
    setResendFromUserIndex,
    onSend,
  ]);

  /** 中止回调 ref（避免依赖抖动） */
  const onAbortRef = useRef<() => Promise<void>>(async () => {});

  onAbortRef.current = abortActiveStream;

  /** 中止当前流（团队会话一并中止） */
  const onAbort = useCallback(async () => {
    if (currentId) {
      abortTeamSession(currentId);
    }
    return onAbortRef.current();
  }, [currentId, abortTeamSession]);

  // usePlanWizardActions 实际调用挪到下方 closeSettingsPage 解构之后

  /** 布局切换 transition 结束后清除目标提示 */
  useEffect(() => {
    if (!layoutSwitchPending) {
      setLayoutSwitchTarget(null);
    }
  }, [layoutSwitchPending]);

  const {
    onPersistLanguage,
    onChangeColorMode,
    refreshLayoutWindowAvailability,
    onChangeBotIntegrations,
    closeSettingsPage,
    isPersistingSettings,
  } = useSettingsPersistence({
    shell,
    setTransitionOrigin,
    setColorMode,
    setLayoutWindowAvailability,
    workspace,
    setSettingsPageOpen,
    locale,
    providerIdentity,
    defaultModel,
    modelProviders,
    modelEntries,
    enabledModelIds,
    thinkingByModelId,
    speedByModelId,
    maxContextByModelId,
    multimodalByModelId,
    agentCustomization,
    editorSettings,
    teamSettings,
    roleModelSettings,
    botIntegrations,
    setBotIntegrations,
    ideMcpServers,
    mcpOverrides,
    colorMode,
    appearanceSettings,
    layoutMode,
    layoutPinnedBySurface,
    startupWindowPreference,
    chatAutoScrollEnabled,
    showTransientToast,
    saveSuccessMessage: t('settings.persistence.saveSuccess'),
    saveFailureMessage: t('settings.persistence.saveFailure'),
  });

  const {
    onPlanQuestionSubmit,
    onPlanQuestionSkip,
    onUserInputSubmit,
    onPlanBuild,
    onExecutePlanFromEditor,
    onPlanReviewClose,
    startSkillCreatorFlow,
  } = usePlanWizardActions({
    shell,
    t,
    workspace,
    currentIdRef,
    composerMode,
    awaitingReply,
    hasConversation,
    layoutMode,
    agentRightSidebarView,
    planQuestion,
    planQuestionRequestId,
    setPlanQuestion,
    setPlanQuestionRequestId,
    recordPlanQuestionDismissed,
    planFilePath,
    planFileRelPath,
    executedPlanKeys,
    setParsedPlan,
    setPlanFilePath,
    setPlanFileRelPath,
    setEditorPlanReviewDismissed,
    getLatestAgentPlan,
    filePath,
    getEditorValue,
    getTeamSession,
    clearTeamPendingQuestion,
    clearTeamPendingUserInput,
    rootUserInputRequestsByThread,
    clearRootUserInputRequest,
    setAgentRightSidebarView,
    setAgentRightSidebarOpen,
    setComposerModePersist,
    setComposerSegments,
    setInlineResendSegments,
    setResendFromUserIndex,
    closeSettingsPage,
    refreshThreads,
    loadMessages,
    setCurrentId,
    setLastTurnUsage,
    setAwaitingReply,
    setStreamingThreadId,
    setStreaming,
    setStreamingThinking,
    clearStreamingToolPreviewNow,
    streamStartedAtRef,
    firstTokenAtRef,
    composerRichBottomRef,
    composerRichHeroRef,
    showTransientToast,
    onSend,
  });

  /** 各组面板的文件内容缓存（tabId → 磁盘读取快照；仅作共享模型的创建初值，编辑缓冲以模型本体为准） */
  const [tabFileContents, setTabFileContents] = useState<Map<string, string>>(() => new Map());
  /** 外部磁盘变更提示（tabId → 磁盘内容；工作区切换时清空，防旧工作区提示串台） */
  const [externalChangeTabs, setExternalChangeTabs] = useState<Record<string, { rel: string; rootKey: string; content: string }>>({});
  /** 媒体 tab 外部变更版本（tabId → 递增版本；驱动重新签发 token 并刷新预览） */
  const [mediaReloadVersions, setMediaReloadVersions] = useState<Record<string, number>>({});
  /** 媒体 tab 最近一次 size/mtime 快照（tabId → `${size}:${mtimeMs}`；避免无关文件变更触发媒体重载） */
  const mediaStatRef = useRef<Map<string, string>>(new Map());
  const tabContentLoadingRef = useRef<Set<string>>(new Set());
  /** 面板内容读取失败冷却（tabId → 失败时间戳；冷却期内不重试，防失败渲染风暴） */
  const tabContentFailAtRef = useRef<Map<string, number>>(new Map());
  /** 各组常驻面板的 Monaco 实例登记（groupId → 编辑器；焦点切换时同步全局引用） */
  const groupMonacoEditorsRef = useRef<Map<string, MonacoEditorNS.IStandaloneCodeEditor>>(new Map());

  /** 各 tab 最近保存/加载的缓冲版本号：脏标记基线（撤销回存点 alternativeVersionId 回落自动清脏） */
  const tabSavedVersionRef = useRef<Map<string, number>>(new Map());
  /** 各 tab 最近一次广播给扩展宿主的脏态（仅在变化时发事件，避免每次按键都通知扩展） */
  const tabDirtyNotifiedRef = useRef<Map<string, boolean>>(new Map());
  /** 主项目根绝对路径：文件挂载多根工作区时 workspace 是 .yuna-workspace 路径，主根须取 folders 主条目 */
  const mainRootAbs = useCallback(
    (): string | null => folders.find((f) => f.rootKey === MAIN_ROOT_KEY && f.absPath)?.absPath ?? workspace,
    [folders, workspace],
  );
  /** tab → 共享模型 uri 串（按归属根拼接，与面板 modelUri 同口径） */
  const modelUriForTab = useCallback(
    (
      tab: { filePath: string; rootKey?: string } | undefined,
      context?: { folders?: YunaFolder[]; root?: string | null }
    ): string | null => {
      if (!tab?.filePath?.trim()) {
        return null;
      }
      const contextFolders = context?.folders ?? folders;
      const contextRoot =
        context && 'root' in context ? (context.root ?? null) : mainRootAbs();
      // info 外部文件（工作区外拖入）：filePath 即绝对路径，直接转 file URL（无归属根可拼）
      if (tab.rootKey === EXTERNAL_ROOT_KEY) {
        return externalFileUrlString(tab.filePath.trim());
      }
      // info Git 错误虚拟文档：走独立 scheme，绝不回落工作区路径（否则会建出指向不存在文件的模型）
      if (tab.rootKey === GIT_ERROR_ROOT_KEY) {
        return `git-error:///${tab.filePath.trim()}`;
      }
      const folder = tab.rootKey ? contextFolders.find((f) => f.rootKey === tab.rootKey) : null;
      return workspaceRelativeFileUrl(folder?.absPath ?? contextRoot, tab.filePath);
    },
    [folders, mainRootAbs],
  );
  /** 按共享模型解析 tab 当前缓冲（内容真相源；无模型返回 null 走既有单值链路） */
  const resolveGroupModel = useCallback(
    (tabId: string): MonacoEditorNS.ITextModel | null => {
      const tab = openTabs.find((tb) => tb.id === tabId);
      const uri = modelUriForTab(tab);
      if (!uri) {
        return null;
      }
      return getMonacoLiveModel(uri);
    },
    [openTabs, modelUriForTab],
  );
  /** 保存成功后登记缓冲保存版本号（脏标记回存基线，下次脏判定以此为锚） */
  const markTabSavedVersion = useCallback(
    (tabId: string) => {
      const model = resolveGroupModel(tabId);
      if (model) {
        tabSavedVersionRef.current.set(tabId, model.getAlternativeVersionId());
      }
      // info 保存成功即失效面包屑符号缓存：下次激活该文件时按新内容重拉 documentSymbol
      setBreadcrumbSymbolsByPath((prev) => {
        if (prev.size === 0) {
          return prev;
        }
        const tab = openTabs.find((t2) => t2.id === tabId);
        if (!tab) {
          return prev;
        }
        const cacheKey = `${tab.rootKey ?? ''}:${tab.filePath.trim()}`;
        if (!prev.has(cacheKey)) {
          return prev;
        }
        const next = new Map(prev);
        next.delete(cacheKey);
        return next;
      });
    },
    [resolveGroupModel, openTabs],
  );
  /** 外部内容写回共享模型（磁盘刷新/还原语义）：未编辑缓冲才覆盖并重置保存基线，防清掉未保存修改 */
  const writeModelFromDisk = useCallback(
    (relPath: string, rootKey: string | undefined, content: string, opts?: { force?: boolean }) => {
      const folder = rootKey && rootKey !== MAIN_ROOT_KEY ? folders.find((f) => f.rootKey === rootKey) : null;
      // info 外部文件（工作区外拖入）：relPath 即绝对路径，直接转 file URL（无归属根可拼）
      const url =
        rootKey === EXTERNAL_ROOT_KEY
          ? externalFileUrlString(relPath)
          : workspaceRelativeFileUrl(folder?.absPath ?? mainRootAbs(), relPath);
      if (!url) {
        return;
      }
      const model = getMonacoLiveModel(url);
      if (!model || model.getValue() === content) {
        return;
      }
      // info tab 身份与文件标识三轨制一致：外部文件走 ext 标识，避免写错键导致脏态/缓存放空
      const tabId =
        rootKey === EXTERNAL_ROOT_KEY
          ? externalFileIdFor(relPath)
          : fileIdFor(rootKey ?? MAIN_ROOT_KEY, relPath);
      if (opts?.force !== true) {
        // info 脏保护：缓冲版本偏离保存基线（有未保存修改）时不覆盖
        const saved = tabSavedVersionRef.current.get(tabId);
        if (saved != null && model.getAlternativeVersionId() !== saved) {
          return;
        }
      }
      model.setValue(content);
      tabSavedVersionRef.current.set(tabId, model.getAlternativeVersionId());
      // info 外部内容成为新的磁盘基线：后续保存不会把本次自动刷新误判为过期
      setEditorDiskBaseline(tabId, content);
      // info 外部内容即干净态：同步清 dirty 与 draft（还原/刷新语义）
      setOpenTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, dirty: false, draft: undefined } : t)));
    },
    [folders, mainRootAbs, setOpenTabs],
  );
  /** tab 终关资源释放：清内容缓存与保存基线，延迟销毁共享模型（等编辑器实例卸载后再释放） */
  const releaseClosedTabResources = useCallback(
    (tabId: string, context?: { folders?: YunaFolder[]; root?: string | null }) => {
      const tab = openTabs.find((tb) => tb.id === tabId);
      setTabFileContents((m) => {
        if (!m.has(tabId)) {
          return m;
        }
        const next = new Map(m);
        next.delete(tabId);
        return next;
      });
      tabSavedVersionRef.current.delete(tabId);
      tabContentFailAtRef.current.delete(tabId);
      tabContentRetryCountRef.current.delete(tabId);
      mediaStatRef.current.delete(tabId);
      clearEditorDiskBaseline(tabId);
      // info Git 错误虚拟文档随 tab 终关从内存移除（内容用完即弃，不留残片）
      if (isGitErrorDocId(tabId)) {
        releaseGitErrorDoc(gitErrorDocKeyOf(tabId));
      }
      const uri = modelUriForTab(tab, context);
      if (uri) {
        window.setTimeout(() => {
          disposeMonacoLiveModel(uri);
        }, 0);
      }
    },
    [openTabs, modelUriForTab],
  );

  /** 保存链只读 glob 配置（随写盘请求下发主进程门禁） */
  const saveReadonlyGlobs = useExplorerReadonlyGlobs(
    editorSettings?.filesReadonlyInclude,
    editorSettings?.filesReadonlyExclude,
  );

  const {
    onLoadFile,
    onSaveFile,
    saveInProgress,
    openFileInTab,
    openVirtualDocInTab,
    activeTabReadonly,
    onCloseTab,
    reopenClosedEditor,
    clearRecentlyClosedEditors,
    onSelectTab,
    closeDirtyConfirmOpen,
    closeDirtyFileName,
    cancelCloseDirty,
    discardAndCloseDirty,
    saveAndCloseDirty,
    appendEditorTerminal,
    closeEditorTerminalPanel,
    closeWorkspaceFolder,
    fileMenuNewFile,
    fileMenuOpenFile,
    fileMenuOpenFolder,
    fileMenuSaveAs,
    fileMenuRevertFile,
    fileMenuCloseEditor,
    fileMenuNewWindow,
    fileMenuNewEditorWindow,
    fileMenuQuit,
    closeEditorTerminalSession,
  } = useFileOperations({
    shell,
    t,
    workspace,
    folders,
    layoutMode,
    setLayoutMode,
    isEditorLayout,
    currentId,
    refreshGit,
    refreshThreads,
    clearWorkspaceConversationState,
    setWorkspace,
    setWorkspacePickerOpen,
    applyWorkspacePath,
    openTabs,
    setOpenTabs,
    activeTabId,
    setActiveTabId,
    filePath,
    setFilePath,
    editorValue: getEditorValue(),
    setEditorValue,
    setEditorInlineDiffByPath,
    setSaveToastKey,
    setSaveToastVisible,
    editorLoadRequestRef,
    pendingEditorHighlightRangeRef,
    bumpReveal,
    editorTerminalCreateLockRef,
    pendingShellIntegrationNonceRef,
    editorTerminalWorkspaceEpochRef,
    editorTerminalSessionsRef,
    setEditorTerminalSessions,
    setActiveEditorTerminalId,
    setEditorTerminalVisible,
    setTerminalMenuOpen,
    editorGroups: editorGroupsApi,
    resolveGroupModel,
    onTabSaved: markTabSavedVersion,
    writeGroupModel: writeModelFromDisk,
    onTabClosed: releaseClosedTabResources,
    readonlyGlobs: saveReadonlyGlobs,
    enablePreview: editorSettings?.enablePreview ?? false,
    // info 锁定组打开回落按视觉叶序取第一个未锁定组
    openGroupLeafOrder: () => editorGridLayout.getAllLeafIds(),
  });

  /** Open Editors「保存全部」接线 */
  const { saveAllInProgress, onSaveAllOpenEditors } = useOpenEditorsSaveWiring({
    shell,
    resolveGroupModel,
    getEditorValue,
    markTabSavedVersion,
    refreshGit,
    setOpenTabs,
    setSaveToastKey,
    setSaveToastVisible,
  });

  /** 工作区切换/关闭时清理旧工作区编辑器状态（旧布局已由落盘 effect 在清理前保存） */
  const resetEditorWorkspaceState = useCallback(() => {
    // info 先按旧工作区上下文释放缓存/保存基线/共享模型，再清空池
    const previousContext = previousWorkspaceContextRef.current ?? undefined;
    for (const tab of openTabs) {
      releaseClosedTabResources(tab.id, previousContext);
    }
    setOpenTabs([]);
    setActiveTabId(null);
    setFilePath('');
    setEditorValue('');
    setEditorInlineDiffByPath({});
    setSaveToastVisible(false);
    setExternalChangeTabs({});
    setMediaReloadVersions({});
    mediaStatRef.current.clear();
    clearAllEditorDiskBaselines();
    clearRecentlyClosedEditors();
    pendingEditorHighlightRangeRef.current = null;
    editorGridLayout.replaceRoot(null);
    editorGroupsApi.resetGroups();
  }, [
    openTabs,
    releaseClosedTabResources,
    setOpenTabs,
    setActiveTabId,
    setFilePath,
    setEditorValue,
    setEditorInlineDiffByPath,
    setSaveToastVisible,
    setExternalChangeTabs,
    setMediaReloadVersions,
    clearRecentlyClosedEditors,
    pendingEditorHighlightRangeRef,
    editorGridLayout,
    editorGroupsApi,
  ]);

  /** 当前工作区规范化键（空串=欢迎页/未挂载） */
  const editorWorkspaceKey = normWorkspaceRootKey(workspace ?? '');

  // 工作区变化：重置一次性恢复标记并清空旧工作区标签/模型/分组，随后由下方恢复 effect 灌入新工作区布局
  useEffect(() => {
    if (layoutWorkspaceKeyRef.current === editorWorkspaceKey) {
      return;
    }
    layoutWorkspaceKeyRef.current = editorWorkspaceKey;
    layoutRestoreRef.current = false;
    layoutTabsRestoredRef.current = false;
    pendingLayoutRestoreRef.current = null;
    pendingRestorePreloadRef.current = [];
    resetEditorWorkspaceState();
  }, [editorWorkspaceKey, resetEditorWorkspaceState]);

  // 工作区布局恢复：等新工作区 folder 就绪后按工作区键恢复一次（旧工作区布局已在切换前落盘）
  useEffect(() => {
    if (layoutRestoreRef.current || !workspace) {
      return;
    }
    // info 布局键按工作区根隔离：folder 列表尚未切到新工作区时等待，避免参考项目 tab 被旧 folder 误剪
    if (!workspaceMainFolderMatches(folders, workspace)) {
      return;
    }
    const storageKey = editorLayoutStorageKeyFor(workspace);
    if (!storageKey) {
      return;
    }
    layoutRestoreRef.current = true;
    const saved = loadEditorLayout(storageKey);
    if (!saved) {
      return;
    }
    // 网格重建 + 组状态灌入；tab 实体补建由其后的 effect 处理
    // info（组状态只存 tabId 引用，实体缺失时 tab 栏与内容区渲染为空壳）
    const root = deserializeGrid(saved.grid);
    if (!root) {
      return;
    }
    // info 幽灵 tabId 剪除：git 虚拟文档与不可解析 id 在实体补建时会被跳过，
    // info 残留引用令组永久判非空、空白组无法自动回收；灌入前剪除并丢弃因此变空的组
    const pruned = pruneSnapshotGhostTabs(saved.groups, (tid) =>
      openTabs.some((t2) => t2.id === tid) || (!isGitErrorDocId(tid) && parseFileId(tid, folders) != null)
    );
    if (pruned.length === 0) {
      // info 全部组成员皆幽灵：放弃本次恢复，回落全新单组（防 0 组态与幽灵空壳组）
      return;
    }
    editorGridLayout.replaceRoot(root);
    editorGroupsApi.restoreGroups(pruned, saved.activeGroupId);
    pendingLayoutRestoreRef.current = { ...saved, groups: pruned };
  }, [workspace, folders, openTabs, editorGridLayout, editorGroupsApi]);

  // ---- 布局恢复的 tab 实体补建（消费上方暂存的恢复快照） ----
  useEffect(() => {
    const saved = pendingLayoutRestoreRef.current;
    if (!saved || layoutTabsRestoredRef.current || !workspace) {
      return;
    }
    // info 直接补建池实体：组归属 restoreGroups 已写好，不能走 openFileInTab
    // info（其组登记固定写活动组且预览替换会误吞 tab）
    setOpenTabs((prev) => {
      const missing: EditorTab[] = [];
      for (const g of saved.groups) {
        for (const tid of g.tabIds) {
          if (prev.some((t2) => t2.id === tid) || missing.some((t2) => t2.id === tid)) continue;
          // info Git 错误虚拟文档内容只在内存中：恢复时直接丢弃，不复活幽灵 tab
          if (isGitErrorDocId(tid)) continue;
          const parsed = parseFileId(tid, folders);
          if (!parsed) continue;
          const isRef = parsed.rootKey !== MAIN_ROOT_KEY;
          missing.push({
            id: tid,
            filePath: parsed.rel,
            dirty: false,
            ...(isRef ? { rootKey: parsed.rootKey, displayName: displayNameFor(folders, parsed.rootKey, parsed.rel) } : {}),
          });
        }
      }
      return missing.length > 0 ? [...prev, ...missing] : prev;
    });
    // info 各组活动 tab 的内容确定性预载清单：由后续 effect 直接填充 tabFileContents
    // info（不依赖渲染时序；writeModelFromDisk 无法创建模型，恢复内容必须走缓存落地）
    const preload: Array<{ tabId: string; rel: string; rootKey: string | undefined }> = [];
    for (const g of saved.groups) {
      const tid = g.activeTabId ?? g.tabIds[g.tabIds.length - 1] ?? null;
      if (!tid || isGitErrorDocId(tid)) continue;
      const parsed = parseFileId(tid, folders);
      if (parsed) preload.push({ tabId: tid, rel: parsed.rel, rootKey: parsed.rootKey });
    }
    pendingRestorePreloadRef.current = preload;
    // info 活动组的活动 tab 需真实激活（加载内容驱动 EditorPane 显示；
    // info revealLine=0 规避 enablePreview 的预览语义）
    const activeGroup = saved.groups.find((g) => g.id === saved.activeGroupId) ?? saved.groups[0];
    const restoreActive = activeGroup?.activeTabId ?? activeGroup?.tabIds[activeGroup.tabIds.length - 1] ?? null;
    if (restoreActive && !isGitErrorDocId(restoreActive)) {
      const parsed = parseFileId(restoreActive, folders);
      if (parsed) {
        // info 显式落恢复活动组：restoreGroups 后同批读到的 activeGroupId 仍是旧值（stale closure）
        // info 启动恢复激活活动 tab：不翻转布局（agent 偏好下保持 agent 布局，tab 仅后台补建）
        void openFileInTab(parsed.rel, 0, undefined, { rootKey: parsed.rootKey, targetGroupId: saved.activeGroupId, skipLayoutFlip: true });
      }
    }
    pendingLayoutRestoreRef.current = null;
    // info 一次性标记放末尾：中途失败不烧掉恢复机会
    layoutTabsRestoredRef.current = true;
  }, [workspace, folders, openFileInTab, setOpenTabs]);

  /** Agent 侧栏文件预览开启器 */
  const openAgentSidebarFilePreview = useAgentSidebarFilePreview({
    shell,
    layoutMode,
    currentId,
    openFileInTab,
    agentGitPackRef,
    setAgentRightSidebarView,
    setAgentRightSidebarOpen,
    setAgentFilePreview,
    agentFilePreviewRequestRef,
  });

  /**
   * 按绝对路径打开文件（跨窗口文件归属推送与初始种子共用）：
   * 经 resolveFileTarget 换算归属根与相对路径后开 tab；
   * 不在当前窗口任何根内（回落 ext 轨）时返回 false，交调用方决定
   */
  const openFileFromAbsPath = useCallback(
    (absPath: string, targetGroupId?: string): boolean => {
      if (!workspace || !absPath) {
        return false;
      }
      const target = resolveFileTarget(absPath, { folders, mainRootAbs: mainRootAbs() });
      if (target.rootKey === EXTERNAL_ROOT_KEY || !target.rel) {
        return false;
      }
      void Promise.resolve(
        openFileInTab(target.rel, undefined, undefined, {
          ...(target.rootKey !== MAIN_ROOT_KEY ? { rootKey: target.rootKey } : {}),
          ...(targetGroupId ? { targetGroupId } : {}),
        }),
      ).catch(() => {
        // info 打开失败静默降级（tab 加载自身已有错误态）
      });
      return true;
    },
    [workspace, folders, mainRootAbs, openFileInTab],
  );

  /** 订阅跨窗口文件打开推送：主进程聚焦本窗口并推送目标文件绝对路径（editor 窗口归属语义） */
  useEffect(() => {
    if (!shell?.subscribeIdeOpenParams) {
      return undefined;
    }
    return shell.subscribeIdeOpenParams((payload) => {
      const filePath = payload?.filePath;
      if (filePath && !payload?.projectPath) {
        openFileFromAbsPath(filePath);
      }
    });
  }, [shell, openFileFromAbsPath]);

  /** 初始种子文件：新 editor 窗口承载项目时按 URL filePath 打开指定文件（workspace 就绪后消费一次） */
  const initialSeedFileOpenedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!workspace || initialSeedFileOpenedRef.current) {
      return;
    }
    let seedAbs = '';
    try {
      seedAbs = new URLSearchParams(window.location.search).get('filePath') ?? '';
    } catch {
      seedAbs = '';
    }
    if (!seedAbs) {
      initialSeedFileOpenedRef.current = 'none';
      return;
    }
    const opened = openFileFromAbsPath(seedAbs);
    // info 主根未命中且参考根列表未就绪时保持待重试（folders 异步就绪后依赖变化触发重跑）
    if (opened) {
      initialSeedFileOpenedRef.current = seedAbs;
    }
  }, [workspace, openFileFromAbsPath]);

  /** 当前文件为 plan 文档时同步 Build 模型选择 */
  useEffect(() => {
    if (isPlanMdPath(filePath.trim())) {
      setEditorPlanBuildModelId(defaultModel);
    }
  }, [filePath, defaultModel, setEditorPlanBuildModelId]);

  /** Plan 模式下自动在编辑器打开对应 plan 文件 */
  useEffect(() => {
    if (
      layoutMode !== 'editor' ||
      composerMode !== 'plan' ||
      awaitingReply ||
      !planFileRelPath
    ) {
      return;
    }
    const current = filePath.trim().replace(/\\/g, '/');
    const target = planFileRelPath.replace(/\\/g, '/');
    if (current === target) {
      return;
    }
    void openFileInTab(target);
  }, [
    layoutMode,
    composerMode,
    awaitingReply,
    planFileRelPath,
    filePath,
    openFileInTab,
  ]);

  /** 加载当前会话已执行过的 plan Build 记录 */
  useEffect(() => {
    if (!shell || !currentId) {
      setExecutedPlanKeys([]);
      return;
    }
    let cancelled = false;
    void shell.invoke('threads:getExecutedPlanKeys', currentId).then((r) => {
      if (cancelled) {
        return;
      }
      const rec = r as { ok?: boolean; keys?: string[] };
      setExecutedPlanKeys(rec.ok && Array.isArray(rec.keys) ? rec.keys : []);
    });
    return () => {
      cancelled = true;
    };
  }, [shell, currentId, setExecutedPlanKeys]);

  /** 打开工作区技能文件（切到编辑器并打开 tab） */
  const handleOpenWorkspaceSkillFile = useCallback(
    (rel: string) => {
      setLayoutMode('editor');
      void openFileInTab(rel);
    },
    [openFileInTab, setLayoutMode],
  );

  const { handleOpenAgentLayoutWindow, handleOpenEditorLayoutWindow } =
    useLayoutWindows({
      shell,
      shellLayoutStorageKey,
      setLayoutMode,
      composerRichBottomRef,
      composerRichHeroRef,
      refreshLayoutWindowAvailability,
    });

  /** 从磁盘删除技能（项目级删工作区目录，user 级删用户主目录）并刷新列表 */
  const handleDeleteWorkspaceSkillDisk = useCallback(
    async (
      skillMdRel: string,
      origin: 'user' | 'project' = 'project',
    ): Promise<boolean> => {
      if (!shell) return false;
      try {
        const r = (await shell.invoke('workspace:deleteSkillFromDisk', {
          skillSourceRelPath: skillMdRel,
          origin,
        })) as { ok?: boolean };
        if (r?.ok) refreshWorkspaceDiskSkills();
        return !!r?.ok;
      } catch {
        return false;
      }
    },
    [shell, refreshWorkspaceDiskSkills],
  );

  /**
   * 会话内打开文件：agent 布局走侧栏预览，editor 布局走 tab。
   * 工具参数可能是绝对路径（参考项目 / 工作区外文件），必须先做归属解析：
   * 否则被当成工作区相对路径越界拒绝，编辑器只落到空白内容。
   */
  const onAgentConversationOpenFile = useCallback(
    async (
      rel: string,
      revealLine?: number,
      revealEndLine?: number,
      options?: AgentConversationFileOpenOptions,
    ) => {
      const target = resolveFileTarget(rel, {
        folders,
        mainRootAbs: mainRootAbs(),
        fallbackRootKey: options?.rootKey,
      });
      const openOptions: AgentConversationFileOpenOptions = {
        ...options,
        rootKey: target.rootKey,
      };
      const normalizedRel = normalizeWorkspaceRelPath(target.rel);
      const pathReverted = normalizedRel
        ? [...revertedFilesRef.current].some((path) =>
            workspaceRelPathsEqual(path, normalizedRel),
          )
        : false;
      if (pathReverted) {
        return;
      }
      const changeKey =
        typeof options?.diff === 'string' && options.diff.trim()
          ? agentChangeKeyFromDiff(options.diff)
          : '';
      if (changeKey && revertedChangeKeysRef.current.has(changeKey)) {
        return;
      }
      if (layoutMode === 'agent') {
        await openAgentSidebarFilePreview(
          normalizedRel,
          revealLine,
          revealEndLine,
          openOptions,
        );
        return;
      }
      await openFileInTab(normalizedRel, revealLine, revealEndLine, openOptions);
    },
    [
      folders,
      layoutMode,
      mainRootAbs,
      openAgentSidebarFilePreview,
      openFileInTab,
      revertedChangeKeysRef,
      revertedFilesRef,
    ],
  );

  /** 接受文件预览中的单个 hunk */
  const onAcceptAgentFilePreviewHunk = useCallback(
    async (patch: string) => {
      if (!shell || !currentId || !agentFilePreview || !patch.trim()) {
        return;
      }
      setAgentFilePreviewBusyPatch(patch);
      try {
        const result = (await shell.invoke('agent:acceptFileHunk', {
          threadId: currentId,
          relPath: agentFilePreview.relPath,
          chunk: patch,
        })) as { ok?: boolean; cleared?: boolean; error?: string };
        if (!result?.ok) {
          flashComposerAttachErr(
            result?.error ?? 'Unable to accept this change.',
          );
          return;
        }
        if (result.cleared) {
          dismissAgentChangedFile(agentFilePreview.relPath);
        }
        await openAgentSidebarFilePreview(
          agentFilePreview.relPath,
          agentFilePreview.revealLine,
          agentFilePreview.revealEndLine,
        );
      } finally {
        setAgentFilePreviewBusyPatch(null);
      }
    },
    [
      agentFilePreview,
      currentId,
      dismissAgentChangedFile,
      flashComposerAttachErr,
      openAgentSidebarFilePreview,
      setAgentFilePreviewBusyPatch,
      shell,
    ],
  );

  /** 撤销文件预览中的单个 hunk */
  const onRevertAgentFilePreviewHunk = useCallback(
    async (patch: string) => {
      if (!shell || !currentId || !agentFilePreview || !patch.trim()) {
        return;
      }
      if (diffCreatesNewFile(agentFilePreview.diff)) {
        const ok = window.confirm(
          t('app.filePreviewRevertNewFileConfirm', {
            path: agentFilePreview.relPath,
          }),
        );
        if (!ok) {
          return;
        }
      }
      setAgentFilePreviewBusyPatch(patch);
      try {
        const result = (await shell.invoke('agent:revertFileHunk', {
          threadId: currentId,
          relPath: agentFilePreview.relPath,
          chunk: patch,
        })) as { ok?: boolean; cleared?: boolean; error?: string };
        if (!result?.ok) {
          flashComposerAttachErr(
            result?.error ?? 'Unable to revert this change.',
          );
          return;
        }
        const revertedPatchKey = agentChangeKeyFromDiff(patch);
        const previewDiffKey = agentChangeKeyFromDiff(agentFilePreview.diff);
        const revertedRelPath = result.cleared
          ? agentFilePreview.relPath
          : undefined;
        markAgentConversationChangeReverted(revertedPatchKey, revertedRelPath);
        if (previewDiffKey && previewDiffKey !== revertedPatchKey) {
          markAgentConversationChangeReverted(previewDiffKey, revertedRelPath);
        }
        if (result.cleared) {
          dismissAgentChangedFile(agentFilePreview.relPath);
        }
        await refreshGit();
        await openAgentSidebarFilePreview(
          agentFilePreview.relPath,
          agentFilePreview.revealLine,
          agentFilePreview.revealEndLine,
        );
      } finally {
        setAgentFilePreviewBusyPatch(null);
      }
    },
    [
      agentFilePreview,
      currentId,
      dismissAgentChangedFile,
      flashComposerAttachErr,
      markAgentConversationChangeReverted,
      openAgentSidebarFilePreview,
      refreshGit,
      setAgentFilePreviewBusyPatch,
      shell,
      t,
    ],
  );

  /** 资源管理器文件打开接线（布局分流 + 参考根前缀解析 + 展示名映射） */
  const {
    onExplorerOpenFile,
    onExplorerReferenceOpenFile,
    composerExplorerOpenRel,
    onAtMentionFileChipPreview,
    rootNameOf,
    referenceNames,
  } = useExplorerFileOpenWiring({
    layoutMode,
    openFileInTab,
    openAgentSidebarFilePreview,
    workspaceBasename,
    folders,
  });

  /** 参考项目增删/绑定接线 */
  const {
    referenceActionBusy,
    onAddReferenceFolder,
    onRemoveReferenceFolder,
    onBindReferenceForWorkspace,
    onRemoveReferenceForWorkspace,
    refreshReferenceStatus,
  } = useExplorerReferenceWiring({ shell, t, showTransientToast });

  /** 订阅 SCM 关闭存储库广播：逐个关闭参考根（无效/已关闭的根由 removeReferenceFolder 静默返回失败并跳过） */
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ rootKeys?: unknown }>).detail;
      const rootKeys = Array.isArray(detail?.rootKeys)
        ? detail.rootKeys.filter((key): key is string => typeof key === 'string' && key.length > 0)
        : [];
      if (rootKeys.length === 0) {
        return;
      }
      void (async () => {
        for (const rootKey of rootKeys) {
          await onRemoveReferenceFolder(rootKey);
        }
      })();
    };
    window.addEventListener('yuna:scm-close-repository', handler);
    return () => {
      window.removeEventListener('yuna:scm-close-repository', handler);
    };
  }, [onRemoveReferenceFolder]);

  // ---- 跨位置跳转导航历史（Alt+←/→ 数据源；跳转前入栈 + 消费回退/前进） ----
  /** 导航栈（权威值 ref，渲染无需响应） */
  const navStackRef = useRef<NavHistoryEntry[]>([]);
  /** 导航游标（指向栈中当前位置下标） */
  const navCursorRef = useRef<number>(-1);
  /** 导航消费标记：回退/前进触发的跳转不再入栈（消费模式，防循环登记） */
  const navConsumingRef = useRef(false);

  /**
   * 把当前编辑器位置写入导航栈（跳转前调用）。
   * 从当前活动 tab 的承载实例读光标；拿不到（无 tab/无实例）时跳过不阻塞跳转。
   */
  const pushCurrentPositionToNavHistory = useCallback(() => {
    if (navConsumingRef.current) {
      return;
    }
    const tab = openTabs.find((t2) => t2.id === activeTabId);
    if (!tab) {
      return;
    }
    // 位置读取：全局编辑器引用即焦点组实例（多组布局下随组激活切换）
    const ed = monacoEditorRef.current;
    let line: number | null = null;
    let column: number | null = null;
    try {
      const pos = ed?.getPosition();
      if (pos) {
        line = pos.lineNumber;
        column = pos.column;
      }
    } catch {
      /* ignore */
    }
    if (line == null || column == null) {
      return;
    }
    const entry: NavHistoryEntry = {
      rel: tab.filePath.trim().replace(/\\/g, '/'),
      line,
      column,
      ...(tab.rootKey ? { rootKey: tab.rootKey } : {}),
    };
    const r = pushNavEntry(navStackRef.current, entry, navCursorRef.current, MAX_NAV_HISTORY_LEN);
    navStackRef.current = r.stack;
    navCursorRef.current = r.cursor;
  }, [openTabs, activeTabId, monacoEditorRef]);

  /** 回退/前进目标落定跳转：走 openFileInTab 既有打开链路（消费模式不再入栈） */
  const jumpToNavTarget = useCallback(
    (entry: NavHistoryEntry) => {
      navConsumingRef.current = true;
      try {
        void openFileInTab(entry.rel, entry.line, undefined, {
          revealColumn: entry.column,
          ...(entry.rootKey && entry.rootKey !== MAIN_ROOT_KEY ? { rootKey: entry.rootKey } : {}),
        });
      } finally {
        // openFileInTab 同步段先执行、异步段稍后续跑：标记仅覆盖同步窗口即可挡住其内的入栈点
        navConsumingRef.current = false;
      }
    },
    [openFileInTab],
  );

  /** 导航历史回退（Alt+←）：栈头/空栈静默无效 */
  const onNavBack = useCallback(() => {
    const r = navBack(navStackRef.current, navCursorRef.current);
    if (!r) {
      return;
    }
    navCursorRef.current = r.cursor;
    jumpToNavTarget(r.target);
  }, [jumpToNavTarget]);

  /** 导航历史前进（Alt+→）：栈尾/空栈静默无效 */
  const onNavForward = useCallback(() => {
    const r = navForward(navStackRef.current, navCursorRef.current);
    if (!r) {
      return;
    }
    navCursorRef.current = r.cursor;
    jumpToNavTarget(r.target);
  }, [jumpToNavTarget]);

  /** 导航历史统一入口（键位 glue 回调） */
  const onNavHistory = useCallback(
    (direction: 'back' | 'forward') => {
      if (direction === 'back') {
        onNavBack();
      } else {
        onNavForward();
      }
    },
    [onNavBack, onNavForward],
  );

  /** 跳转到编辑器指定行 */
  const goToLineInEditor = useCallback(
    (line: number) => {
      const ed = monacoEditorRef.current;
      if (!ed || !Number.isFinite(line) || line < 1) {
        return;
      }
      try {
        // info 跳行属跨位置导航：跳转前把当前位置入栈（Alt+← 可回跳）
        pushCurrentPositionToNavHistory();
        const model = ed.getModel();
        const lc = model?.getLineCount() ?? line;
        const ln = Math.max(1, Math.min(Math.floor(line), lc));
        ed.setPosition({ lineNumber: ln, column: 1 });
        ed.revealLineInCenter(ln);
      } catch {
        /* ignore */
      }
    },
    [monacoEditorRef, pushCurrentPositionToNavHistory],
  );

  /** 当前会话选中的团队任务 id */
  const teamSelectedTaskIdForCenter =
    getTeamSession(currentId)?.selectedTaskId ?? null;
  const {
    activeEditorInlineDiff,
    markdownPaneMode,
    setMarkdownPaneMode,
    monacoOriginalDocumentPath,
    editorPlanFileIsBuilt,
    showPlanFileEditorChrome,
    editorCenterPlanMarkdown,
    showEditorPlanDocumentInCenter,
    showEditorTeamWorkflowInCenter,
    editorCenterPlanCanBuild,
  } = useEditorCenterDerived({
    filePath,
    workspace,
    openTabs,
    setOpenTabs,
    editorInlineDiffByPath,
    executedPlanKeys,
    hasConversation,
    currentId,
    awaitingReply,
    t,
    composerMode,
    layoutMode,
    agentPlanPreviewMarkdown,
    agentPlanEffectivePlan,
    editorPlanBuildModelId,
    modelPickerItems,
    teamSelectedTaskId: teamSelectedTaskIdForCenter,
  });

  // info 只读 diff 现仅由显式入口产生（SCM/提交 diff、Agent 变更卡片），
  // info 不再随 git 状态变化自动清理，避免用户打开的对比视图被静默退出（只读与变更状态解耦）

  /** 当前会话的团队会话状态 */
  const teamSession = useMemo(
    () => getTeamSession(currentId),
    [getTeamSession, currentId],
  );
  /** 当前会话全部团队轮次快照（历史时间线混排） */
  const teamTurns = useMemo(
    () => getTeamTurns(currentId),
    [getTeamTurns, currentId],
  );
  /** 当前会话的 Agent 会话状态 */
  const agentSession = useMemo(
    () => getAgentSession(currentId),
    [getAgentSession, currentId],
  );
  /** 当前生效的 Plan 澄清问题（团队模式优先团队 pending） */
  const activePlanQuestion = useMemo(
    () =>
      resendFromUserIndex !== null
        ? null
        : composerMode === 'team'
          ? (teamSession?.pendingQuestion ?? planQuestion)
          : planQuestion,
    [composerMode, teamSession, planQuestion, resendFromUserIndex],
  );
  /** 当前生效的用户输入请求 */
  const activeUserInputRequest = useMemo(
    () =>
      resendFromUserIndex !== null
        ? null
        : composerMode === 'team'
          ? (teamSession?.pendingUserInput ?? null)
          : currentId
            ? (rootUserInputRequestsByThread[currentId] ?? null)
            : null,
    [
      composerMode,
      currentId,
      resendFromUserIndex,
      rootUserInputRequestsByThread,
      teamSession,
    ],
  );
  /** 团队工作流侧栏是否有内容 */
  const hasActiveTeamSidebarContent = useMemo(
    () =>
      composerMode === 'team' && buildTeamWorkflowItems(teamSession).length > 0,
    [composerMode, teamSession],
  );

  /** Plan 侧栏自动展开标记（避免反复触发） */
  const agentPlanSidebarAutopenRef = useRef(false);

  /** 编辑器中心展示 plan 文档时补默认 Build 模型 */
  useEffect(() => {
    if (!defaultModel.trim() || !showEditorPlanDocumentInCenter) {
      return;
    }
    setEditorPlanBuildModelId((prev) => (prev.trim() ? prev : defaultModel));
  }, [defaultModel, showEditorPlanDocumentInCenter, setEditorPlanBuildModelId]);

  /** 有 plan 侧栏内容时自动展开 plan 视图（仅 agent 布局：editor 布局右栏为 chat rail，展开无效） */
  useEffect(() => {
    if (layoutMode !== 'agent') {
      return;
    }
    if (!hasAgentPlanSidebarContent) {
      agentPlanSidebarAutopenRef.current = false;
      return;
    }
    if (!agentPlanSidebarAutopenRef.current) {
      setAgentRightSidebarView('plan');
      setAgentRightSidebarOpen(true);
    }
    agentPlanSidebarAutopenRef.current = true;
  }, [hasAgentPlanSidebarContent, layoutMode]);

  /** plan 视图内容清空后回退 git 视图 */
  useEffect(() => {
    if (agentRightSidebarView === 'plan' && !hasAgentPlanSidebarContent) {
      setAgentRightSidebarOpen(false);
      setAgentRightSidebarView('git');
    }
  }, [agentRightSidebarView, hasAgentPlanSidebarContent]);

  /** team 视图内容清空后回退 plan/git 视图 */
  useEffect(() => {
    if (agentRightSidebarView === 'team' && !hasActiveTeamSidebarContent) {
      setAgentRightSidebarOpen(false);
      setAgentRightSidebarView(hasAgentPlanSidebarContent ? 'plan' : 'git');
    }
  }, [
    agentRightSidebarView,
    hasActiveTeamSidebarContent,
    hasAgentPlanSidebarContent,
  ]);

  /** file 视图失去预览对象后回退，工作区关闭时清空预览 */
  useEffect(() => {
    if (!workspace && agentFilePreview) {
      setAgentFilePreview(null);
    }
    if (agentRightSidebarView === 'file' && !agentFilePreview?.relPath) {
      setAgentRightSidebarView(hasAgentPlanSidebarContent ? 'plan' : 'git');
    }
  }, [
    agentFilePreview,
    agentRightSidebarView,
    hasAgentPlanSidebarContent,
    workspace,
    setAgentFilePreview,
  ]);
  /** 当前工作区插件 tab 注册项（注册清空时用于关闭残留插件面板） */
  const pluginTabRegistrations = usePluginSlotRegistrations('sidebar.right.tab');
  /** 插件 tab 注册清空后关闭右栏并回退，避免切换工作区后残留空插件面板 */
  useEffect(() => {
    if (
      agentRightSidebarView === 'plugin-tab' &&
      pluginTabRegistrations.length === 0
    ) {
      setAgentRightSidebarOpen(false);
      setAgentRightSidebarView(hasAgentPlanSidebarContent ? 'plan' : 'git');
      setPluginTabPluginId(null);
    }
  }, [
    agentRightSidebarView,
    pluginTabRegistrations.length,
    hasAgentPlanSidebarContent,
  ]);

  /** DSH sidebarRight 页面打开动作落到 IDE 现有右侧栏插件 tab。 */
  useEffect(() => getDshSidebarRightService().registerHost({
    openTab: ({ kind, implementationId }) => {
      const registration = pluginTabRegistrations.find((item) => {
        const meta = item.meta && typeof item.meta === 'object'
          ? item.meta as { key?: unknown }
          : undefined;
        return item.pluginId === implementationId || item.entryId === implementationId
          || item.cellKey === implementationId || item.hocKey === implementationId
          || item.options?.key === implementationId || item.options?.id === implementationId
          || meta?.key === kind || meta?.key === implementationId
          || item.cellKey === kind || item.options?.key === kind;
      }) ?? pluginTabRegistrations[0];
      if (!registration) return;
      setPluginTabPluginId(registration.pluginId);
      setAgentRightSidebarView('plugin-tab');
      setAgentRightSidebarOpen(true);
    },
    closeTab: ({ implementationId }) => {
      if (pluginTabPluginId === implementationId) setAgentRightSidebarOpen(false);
    },
    setExpanded: (expanded) => setAgentRightSidebarOpen(expanded),
  }), [pluginTabRegistrations, pluginTabPluginId]);
  /** Monaco 编辑器挂载计数（blame gutter 等实例消费者绑定信号） */
  const [monacoMountedTick, setMonacoMountedTick] = useState(0);

  /** Monaco 单编辑器挂载回调 */
  const onMonacoMount = useCallback(
    (ed: MonacoEditorNS.IStandaloneCodeEditor) => {
      monacoDiffChangeDisposableRef.current?.dispose();
      monacoDiffChangeDisposableRef.current = null;
      monacoEditorRef.current = ed;
      // info 编辑器就绪后开启 TS/JS 语言智能（诊断/hover/跳转；幂等）
      void import('../../../../../agent-chat/src/utils/monacoSetup').then((m) =>
        m.ensureTsLanguageDefaults(),
      );
      // info 通知 blame gutter 等编辑器实例消费者重新绑定
      setMonacoMountedTick((t) => t + 1);
    },
    [monacoEditorRef],
  );

  // info blame gutter：行尾作者/摘要短标（编辑器设置开关；保存后重拉）
  const monacoActiveTab = openTabs.find((tab) => tab.id === activeTabId);
  useBlameGutter({
    shell,
    editorRef: monacoEditorRef,
    mountedTick: monacoMountedTick,
    filePath,
    rootKey: monacoActiveTab?.rootKey ?? MAIN_ROOT_KEY,
    enabled: editorSettings.blameEnabled === true,
    isDirty: monacoActiveTab?.dirty === true,
  });

  /** Monaco diff 编辑器挂载回调 */
  const onMonacoDiffMount = useCallback(
    (diffEditor: MonacoEditorNS.IStandaloneDiffEditor) => {
      monacoDiffChangeDisposableRef.current?.dispose();
      monacoDiffChangeDisposableRef.current = null;
      monacoEditorRef.current = diffEditor.getModifiedEditor();
    },
    [monacoEditorRef],
  );

  /** 各组 diff 变更有无（驱动标题栏上一处/下一处更改禁用态，键按组 id） */
  const [diffHasChangesByGroup, setDiffHasChangesByGroup] = useState<Record<string, boolean>>({});

  /** 各组面板 diff 变更有无上报 */
  const onGroupDiffHasChanges = useCallback((groupId: string, has: boolean) => {
    setDiffHasChangesByGroup((prev) => (prev[groupId] === has ? prev : { ...prev, [groupId]: has }));
  }, []);

  /** 退出 diff 只读对比：清除活动 tab 的行内 diff 状态（共享模型保留 modified 侧内容，自动切回可编辑编辑器） */
  const openWorkingFileFromDiff = useCallback(
    (groupId: string) => {
      const group = editorGroupsApi.getGroup(groupId);
      const tabId = group?.activeTabId ?? null;
      const tab = tabId ? openTabs.find((tb) => tb.id === tabId) : null;
      if (!tab) {
        return;
      }
      const rel = normalizeWorkspaceRelPath(tab.filePath.trim());
      setEditorInlineDiffByPath((prev) => {
        if (!(rel in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[rel];
        return next;
      });
    },
    [editorGroupsApi, openTabs, setEditorInlineDiffByPath],
  );

  /** 标题栏 diff 导航（上一处/下一处更改；目标组 diff 实例经注册表路由） */
  const navigateGroupDiff = useCallback((groupId: string, target: 'next' | 'previous') => {
    getDiffEditorInstance(groupId)?.goToDiff(target);
  }, []);

  /** 工作区符号搜索（快速打开 "@" 符号模式） */
  const searchWorkspaceSymbolsFn = useCallback(
    async (query: string) => {
      if (!shell) {
        return [];
      }
      const r = (await shell.invoke('workspace:searchSymbols', query)) as {
        ok?: boolean;
        hits?: { name: string; path: string; line: number; kind: string }[];
      };
      return r.ok && Array.isArray(r.hits) ? r.hits : [];
    },
    [shell],
  );

  /** 打开快速打开面板 */
  const openQuickOpen = useCallback((seed = '') => {
    setQuickOpenSeed(seed);
    setQuickOpenOpen(true);
  }, []);

  /** 从快速打开 % 模式跳转侧栏搜索：记录一次性 seed，切编辑器布局、展开左栏并进入 search 视图 */
  const focusSearchSidebarFromQuickOpen = useCallback((q: string) => {
    setSidebarSearchDraft(q);
    setLayoutMode('editor');
    setLeftSidebarOpen(true);
    setEditorLeftSidebarView('search');
  }, [setLayoutMode]);

  /** 资源管理器正向轻提示（仓外导入完成等）：与错误提示共用同一条 toast 通道 */
  const flashComposerInfo = useCallback(
    (msg: string) => {
      showTransientToast(true, msg);
    },
    [showTransientToast],
  );

  // info 大文件导入进度：主进程按百分比节流推送，复用轻提示通道展示
  useEffect(() => {
    if (!shell?.subscribeWorkspaceTransferProgress) {
      return undefined;
    }
    const unsubscribe = shell.subscribeWorkspaceTransferProgress((payload) => {
      if (!payload || typeof payload.percent !== 'number') {
        return;
      }
      const name = payload.name ?? '';
      if (payload.phase === 'done') {
        flashComposerInfo(t('explorer.transferDone', { name }));
        return;
      }
      flashComposerInfo(
        t('explorer.transferProgress', { name, percent: String(Math.round(payload.percent)) }),
      );
    });
    return () => {
      unsubscribe();
    };
  }, [flashComposerInfo, shell, t]);

  /** 资源管理器动作集接线（主树动作集 + 参考树工厂依赖 + 按 tab 取动作集） */
  const {
    workspaceExplorerActions,
    referenceActionDeps,
    actionsForActiveTab,
  } = useExplorerActionsWiring({
    shell, workspace, t, flashComposerAttachErr, flashComposerInfo, folders,
    openFileInTab, setOpenTabs, activeTabId, setActiveTabId, filePath, setFilePath,
    setEditorValue, setEditorInlineDiffByPath, appendEditorTerminal, setEditorTerminalVisible,
    setLayoutMode, setComposerSegments, composerRichBottomRef, composerRichHeroRef,
    refreshThreads, loadMessages, setCurrentId, setLastTurnUsage, setAwaitingReply,
    setStreamingThreadId, setStreaming, setStreamingThinking, clearStreamingToolPreviewNow,
    resetLiveAgentBlocks, streamStartedAtRef, firstTokenAtRef, setParsedPlan, setPlanFilePath,
    setPlanFileRelPath, setInlineResendSegments, setResendFromUserIndex, refreshGit,
    incrementalNaming: editorSettings?.explorerIncrementalNaming,
    copyPathSeparator: editorSettings?.explorerCopyPathSeparator,
    copyRelativePathSeparator: editorSettings?.explorerCopyRelativePathSeparator,
    readonlyInclude: editorSettings?.filesReadonlyInclude,
    readonlyExclude: editorSettings?.filesReadonlyExclude,
  });

  /**
   * 打开 tab 磁盘对账（VS Code 相同外部变更处理）：
   * - 缓冲与磁盘一致 → 清提示（无变化）；
   * - 本地无未保存修改 → 静默重载磁盘最新内容（共享模型即缓冲，刷新即生效）；
   * - 本地有未保存修改 → 不覆盖本地编辑，记入提示条由用户选择重新加载/忽略。
   * rootKey 限定对账根（watcher 单根事件透传），缺省全量对账。
   */
  const reconcileOpenTabsFromDisk = useCallback(
    async (rootKeyFilter?: string, changedPaths?: readonly string[]) => {
      if (!shell) {
        return;
      }
      // info watcher 带路径时按路径精确对账，避免 agent 写单文件触发全部打开 tab 重读
      const targets = filterTabsForDiskReconcile(
        openTabs,
        rootKeyFilter,
        changedPaths,
        MAIN_ROOT_KEY,
      );
      for (const tab of targets) {
        const rel = tab.filePath.trim();
        const rootKey = tab.rootKey ?? MAIN_ROOT_KEY;
        // info 媒体预览不参与文本对账：仅 size/mtime 变化时递增版本触发重新加载
        if (isMediaPreviewActive(tab)) {
          try {
            const stat = (await shell.invoke('fs:stat', rel, { rootKey })) as {
              ok?: boolean;
              size?: number;
              mtimeMs?: number;
            };
            if (stat?.ok) {
              const nextKey = `${stat.size ?? 0}:${stat.mtimeMs ?? 0}`;
              const prevKey = mediaStatRef.current.get(tab.id);
              mediaStatRef.current.set(tab.id, nextKey);
              // info 首次 watcher 事件没有基线：按变更处理（文件在打开后可能已被修改）
              if (prevKey !== nextKey) {
                setMediaReloadVersions((prev) => ({
                  ...prev,
                  [tab.id]: (prev[tab.id] ?? 0) + 1,
                }));
              }
            }
          } catch {
            /* 单 tab 元信息读取失败不影响其余对账 */
          }
          continue;
        }
        try {
          const r = (await shell.invoke('fs:readFile', rel, { rootKey })) as { ok?: boolean; content?: string };
          if (!r?.ok || r.content === undefined) {
            // info 读失败（已删除/超限/异常）：交资源管理器链路展示，tab 保持现状
            continue;
          }
          const diskContent = r.content;
          const modelUrlStr = modelUriForTab(tab) ?? rel.replace(/\\/g, '/');
          const model = getMonacoLiveModel(modelUrlStr);
          if (model && model.getValue() === diskContent) {
            // info 内容一致：清既有提示，无需动作
            setExternalChangeTabs((prev) => {
              if (!(tab.id in prev)) {
                return prev;
              }
              const next = { ...prev };
              delete next[tab.id];
              return next;
            });
            continue;
          }
          if (tab.dirty) {
            // info 脏缓冲：不覆盖本地编辑，入提示条
            setExternalChangeTabs((prev) => ({ ...prev, [tab.id]: { rel, rootKey, content: diskContent } }));
            continue;
          }
          // info 干净缓冲：静默重载磁盘最新内容（内部按保存基线保护异常脏态）
          writeModelFromDisk(rel, rootKey, diskContent);
          setExternalChangeTabs((prev) => {
            if (!(tab.id in prev)) {
              return prev;
            }
            const next = { ...prev };
            delete next[tab.id];
            return next;
          });
        } catch {
          // info 单 tab 对账失败不影响其余 tab
        }
      }
    },
    [shell, openTabs, writeModelFromDisk, modelUriForTab],
  );

  /** 提示条「放弃本地更改并重新加载」：force 覆盖为磁盘内容（同步清 dirty/draft）并清提示 */
  const reloadExternalChangedTab = useCallback(() => {
    if (!activeTabId) {
      return;
    }
    const entry = externalChangeTabs[activeTabId];
    if (!entry) {
      return;
    }
    writeModelFromDisk(entry.rel, entry.rootKey, entry.content, { force: true });
    setExternalChangeTabs((prev) => {
      if (!(activeTabId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[activeTabId];
      return next;
    });
  }, [activeTabId, externalChangeTabs, writeModelFromDisk]);

  /** 提示条「忽略」：保留本地编辑，仅移除提示 */
  const ignoreExternalChangedTab = useCallback(() => {
    if (!activeTabId) {
      return;
    }
    setExternalChangeTabs((prev) => {
      if (!(activeTabId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[activeTabId];
      return next;
    });
  }, [activeTabId]);

  /** 活动 tab 的外部变更提示（条带仅展示当前活动文件的变更） */
  const activeExternalChange = activeTabId ? externalChangeTabs[activeTabId] : undefined;
  const externalChangeBar = useMemo(() => {
    if (!activeExternalChange) {
      return null;
    }
    const name = activeExternalChange.rel.split(/[\\/]/).pop() ?? activeExternalChange.rel;
    return (
      <div className="ref-editor-external-change" role="status">
        <span className="ref-editor-external-change-text">{t('editor.externalChanged', { name })}</span>
        <button type="button" className="ref-editor-external-change-btn" onClick={reloadExternalChangedTab}>
          {t('editor.externalChangedReload')}
        </button>
        <button
          type="button"
          className="ref-editor-external-change-btn ref-editor-external-change-btn--ghost"
          onClick={ignoreExternalChangedTab}
        >
          {t('editor.externalChangedIgnore')}
        </button>
      </div>
    );
  }, [activeExternalChange, reloadExternalChangedTab, ignoreExternalChangedTab, t]);

  /** git 刷新静默合并计时器：agent 连续写文件时避免每次 watcher 都跑完整 git status */
  const gitRefreshTimerRef = useRef<number | null>(null);

  /** 静默窗口结束后刷新 git 状态（只保留最后一次） */
  const scheduleGitRefresh = useCallback(() => {
    if (gitRefreshTimerRef.current !== null) {
      window.clearTimeout(gitRefreshTimerRef.current);
    }
    gitRefreshTimerRef.current = window.setTimeout(() => {
      gitRefreshTimerRef.current = null;
      void refreshGit();
    }, 600);
  }, [refreshGit]);

  // info 卸载清理 git 静默刷新计时器
  useEffect(
    () => () => {
      if (gitRefreshTimerRef.current !== null) {
        window.clearTimeout(gitRefreshTimerRef.current);
        gitRefreshTimerRef.current = null;
      }
    },
    [],
  );

  // info 文件 watcher：外部变更 → 定向重拉受影响目录（paths 可用时跳过全量与 git 刷新）
  // info 路径缺失/超界/多根合并 → 回落全量 treeEpoch + 静默刷新 git；tab 对账两路都走（已按路径过滤）
  const onWorkspaceFsChanged = useCallback(
    (payload: { rootKey?: string; paths?: string[] }) => {
      /** 可精确归属单根且带有效路径清单（防抖层已保证超界时 paths 为空） */
      const precise = payload.rootKey != null && Array.isArray(payload.paths) && payload.paths.length > 0;
      if (precise) {
        // info 目录树定向刷新是后台更新，降为可中断渲染；不触发 git status（徽标等下次全量事件/手动刷新）
        startTransition(() => {
          refreshTreeDirs(dirsAffectedByPaths(payload.rootKey as string, payload.paths as string[]));
        });
      } else {
        // info 全量回退：目录树重拉所有已展开目录 + git 聚合状态刷新
        startTransition(() => {
          bumpTreeEpoch();
        });
        scheduleGitRefresh();
      }
      void reconcileOpenTabsFromDisk(payload.rootKey, payload.paths);
    },
    [refreshTreeDirs, bumpTreeEpoch, scheduleGitRefresh, reconcileOpenTabsFromDisk],
  );
  useWorkspaceFileWatcher({
    shell,
    folders,
    onFsChanged: onWorkspaceFsChanged,
  });

  /** 写入类工具名（模型落盘后主动对账，避免 watcher 丢事件导致 tab 不刷新） */
  const agentWriteToolNames = useMemo(
    () =>
      new Set([
        'write',
        'write_file',
        'edit',
        'edit_file',
        'str_replace',
        'create_file',
        'write_to_file',
        'apply_patch',
        'openclawApplyPatch',
      ]),
    []
  );

  // info 模型写文件工具完成后主动对账打开 tab：watcher 偶发丢事件时仍能刷新磁盘改动
  useEffect(() => {
    if (!shell?.subscribeChat) {
      return undefined;
    }
    return shell.subscribeChat((raw: unknown) => {
      const payload = raw as { type?: string; name?: string; success?: boolean } | null;
      if (payload?.type !== 'tool_result' || payload.success === false) {
        return;
      }
      if (!payload.name || !agentWriteToolNames.has(payload.name)) {
        return;
      }
      void reconcileOpenTabsFromDisk();
    });
  }, [shell, agentWriteToolNames, reconcileOpenTabsFromDisk]);

  // info 窗口重新获得焦点时全量对账：覆盖 IDE 后台期间被外部进程改写的情况
  useEffect(() => {
    const onFocus = (): void => {
      void reconcileOpenTabsFromDisk();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reconcileOpenTabsFromDisk]);

  /** SCM「打开变更」：HEAD 版本经 git:showFile 取原文后以 Monaco DiffEditor 内联 diff 呈现 */
  const onOpenScmDiff = useCallback(
    async (rel: string) => {
      if (!shell) {
        return;
      }
      // info rootKey 显式传 'main'（读通道以最后参数承载多根路由）
      const r = (await shell.invoke('git:showFile', 'HEAD', rel, MAIN_ROOT_KEY)) as {
        ok?: boolean;
        content?: string;
        isBinary?: boolean;
        error?: string;
      };
      // info HEAD 无此文件（新增文件）：以空串为 original 呈现全量新增
      const original = r?.ok && !r.isBinary ? (r.content ?? '') : '';
      setEditorInlineDiffByPath((prev) => ({
        ...prev,
        [normalizeWorkspaceRelPath(rel)]: { filePath: rel, originalContent: original, diff: '', reviewMode: 'readonly' },
      }));
      // info preserveInlineDiff：加载流程保留预注入的 HEAD diff（modified 侧取磁盘内容，只读对比）
      await openFileInTab(rel, undefined, undefined, { preserveInlineDiff: true });
    },
    [shell, setEditorInlineDiffByPath, openFileInTab],
  );

  /** SCM 参考组「打开变更」：同 onOpenScmDiff，rootKey 透传多根通道（diff 键与消费端一致取纯 rel） */
  const onOpenScmReferenceDiff = useCallback(
    async (rel: string, rootKey: string) => {
      if (!shell) {
        return;
      }
      const r = (await shell.invoke('git:showFile', 'HEAD', rel, rootKey)) as {
        ok?: boolean;
        content?: string;
        isBinary?: boolean;
        error?: string;
      };
      const original = r?.ok && !r.isBinary ? (r.content ?? '') : '';
      const normalizedRel = normalizeWorkspaceRelPath(rel);
      setEditorInlineDiffByPath((prev) => ({
        ...prev,
        [normalizedRel]: { filePath: normalizedRel, originalContent: original, diff: '', reviewMode: 'readonly' },
      }));
      // info preserveInlineDiff：加载流程保留预注入的 HEAD diff（modified 侧取磁盘内容，只读对比）
      await openFileInTab(normalizedRel, undefined, undefined, { rootKey, preserveInlineDiff: true });
    },
    [shell, setEditorInlineDiffByPath, openFileInTab],
  );

  /** 提交画布「打开文件 diff」：hash^ ↔ hash 双版本内容经内联 DiffEditor 在编辑器 tab 呈现（右侧与磁盘工作区无关） */
  const onOpenCommitFile = useCallback(
    async (rel: string, hash: string, rootKey: string) => {
      if (!shell) {
        return;
      }
      // info 父版本内容（首个提交无父：以空串呈现全量新增）
      const parent = (await shell.invoke('git:showFile', `${hash}^`, rel, rootKey)) as {
        ok?: boolean;
        content?: string;
        isBinary?: boolean;
        error?: string;
      };
      // info 提交版本内容（经 modifiedContent 注入 DiffEditor 右侧）
      const current = (await shell.invoke('git:showFile', hash, rel, rootKey)) as {
        ok?: boolean;
        content?: string;
        isBinary?: boolean;
        error?: string;
      };
      const original = parent?.ok && !parent.isBinary ? (parent.content ?? '') : '';
      const modified = current?.ok && !current.isBinary ? (current.content ?? '') : '';
      const normalizedRel = normalizeWorkspaceRelPath(rel);
      setEditorInlineDiffByPath((prev) => ({
        ...prev,
        [normalizedRel]: {
          filePath: normalizedRel,
          originalContent: original,
          diff: '',
          reviewMode: 'readonly',
          modifiedContent: modified,
        },
      }));
      // info preserveInlineDiff：加载流程保留预注入的提交 diff（不被磁盘内容覆盖）；
      // modifiedContent：编辑器缓冲同步为提交版本内容，保证 tab 内容与 diff 右侧一致
      if (rootKey === 'main') {
        await openFileInTab(normalizedRel, undefined, undefined, { preserveInlineDiff: true, modifiedContent: modified });
      } else {
        await openFileInTab(normalizedRel, undefined, undefined, { rootKey, preserveInlineDiff: true, modifiedContent: modified });
      }
    },
    [shell, setEditorInlineDiffByPath, openFileInTab],
  );

/** 打开 SCM 文件 HEAD 版本：git:showFile 取原文后在只读虚拟文档 tab 呈现（rootKey 缺省主项目） */
  const onOpenScmFileHead = useCallback(
    async (rel: string, rootKey = 'main') => {
      if (!shell) {
        return;
      }
      // info 读通道参数序固定为 ref、rel、rootKey
      const r = (await shell.invoke('git:showFile', 'HEAD', rel, rootKey)) as {
        ok?: boolean;
        content?: string;
        error?: string;
      };
      if (r?.ok !== true) {
        flashComposerAttachErr(r?.error || t('scm.errAction'));
        return;
      }
      openVirtualDocInTab(`tab:git-head:${rootKey}:${rel}`, String(r.content ?? ''), `${rel} (HEAD)`);
    },
    [shell, openVirtualDocInTab, flashComposerAttachErr, t]
  );

/** 侧栏搜索面板接线（缓冲替换/匹配行打开/多光标/替换后刷新） */
  const {
    replaceInActiveBuffer,
    onOpenMatchAtLine,
    onAddCursorsAtMatches,
    onAfterContentReplace,
  } = useExplorerSearchWiring({
    openTabs,
    activeTabId,
    getEditorValue,
    setEditorValue,
    setOpenTabs,
    resolveGroupModel,
    openFileInTab,
    pushCurrentPositionToNavHistory,
    monacoEditorRef,
    onExplorerOpenFile,
    refreshGit,
  });


  // info 多根工作区新建终端的文件夹选择弹窗（多根时让用户选择 cwd 所在文件夹）
  /** 弹窗可见性（appendEditorTerminalSmart 判定多根且未指定 cwd 时打开） */
  const [terminalFolderPickerOpen, setTerminalFolderPickerOpen] =
    useState(false);
  /** 弹窗打开时暂存的创建参数（选中文件夹后按 mise 标记继续创建） */
  const pendingTerminalCreateRef = useRef<{ mise?: boolean } | null>(null);

  /** 可作为终端 cwd 的 folder 数（主项目 + 可达参考项目；失联目录不能作为 cwd） */
  const terminalCwdFolderCount = useMemo(
    () => folders.filter((f) => f.exists !== false).length,
    [folders],
  );

  /**
   * editor 终端智能创建入口（EditorMainPanel「+」菜单与桌面终端菜单共用）：
   * 显式 cwd 或单根工作区直接创建；多根且未指定 cwd 时弹选择弹窗（VS Code 行为）。
   */
  const appendEditorTerminalSmart = useCallback(
    (opts?: { cwdRel?: string; mise?: boolean }) => {
      if (!opts?.cwdRel && terminalCwdFolderCount > 1) {
        pendingTerminalCreateRef.current = { mise: opts?.mise };
        setTerminalFolderPickerOpen(true);
        return;
      }
      void appendEditorTerminal(opts);
    },
    [appendEditorTerminal, terminalCwdFolderCount],
  );

  /** 弹窗选中文件夹：以绝对路径为 cwd 继续创建（绝对路径经主进程 resolveTerminalCwd 直通） */
  const handleTerminalFolderPick = useCallback(
    (folder: YunaFolder) => {
      setTerminalFolderPickerOpen(false);
      const pending = pendingTerminalCreateRef.current;
      pendingTerminalCreateRef.current = null;
      void appendEditorTerminal({
        cwdRel: folder.absPath,
        mise: pending?.mise,
      });
    },
    [appendEditorTerminal],
  );

  /** 弹窗取消：仅关闭并清空暂存参数，不创建终端 */
  const handleTerminalFolderPickerCancel = useCallback(() => {
    setTerminalFolderPickerOpen(false);
    pendingTerminalCreateRef.current = null;
  }, []);

  /** 桌面「终端」菜单新建入口：先显示终端面板，再走多根智能创建 */
  const spawnEditorTerminalSmart = useCallback(() => {
    setEditorTerminalVisible(true);
    setTerminalMenuOpen(false);
    appendEditorTerminalSmart();
  }, [
    appendEditorTerminalSmart,
    setEditorTerminalVisible,
    setTerminalMenuOpen,
  ]);

  /** 终端面板可见时确保至少一个终端会话 */
  useEffect(() => {
    if (!editorTerminalVisible || !workspace || layoutMode !== 'editor') {
      return;
    }
    if (editorTerminalSessions.length > 0) {
      return;
    }
    void appendEditorTerminal();
  }, [
    editorTerminalVisible,
    workspace,
    layoutMode,
    editorTerminalSessions.length,
    appendEditorTerminal,
  ]);

  /** 终端会话变化时校正活动会话 id */
  useEffect(() => {
    if (editorTerminalSessions.length === 0) {
      setActiveEditorTerminalId(null);
      return;
    }
    setActiveEditorTerminalId((cur) =>
      cur && editorTerminalSessions.some((s) => s.id === cur)
        ? cur
        : editorTerminalSessions[0]!.id,
    );
  }, [editorTerminalSessions, setActiveEditorTerminalId]);

  const {
    zoomInUi,
    zoomOutUi,
    resetUiZoom,
    toggleFullscreen,
    windowMenuMinimize,
    windowMenuToggleMaximize,
    windowMenuCloseWindow,
  } = useUiZoom({ shell, setUiZoom, setWindowMaximized });

  /** 终端会话退出：移除会话（面板保持打开，与扩展视图显隐解耦） */
  const onEditorTerminalSessionExit = useCallback(
    (id: string) => {
      setEditorTerminalSessions((prev) => prev.filter((s) => s.id !== id));
    },
    [setEditorTerminalSessions],
  );

  /** 菜单栏打开时点击外部收起菜单 */
  useEffect(() => {
    const entries: {
      id: 'file' | 'edit' | 'view' | 'window' | 'terminal' | 'help';
      ref: RefObject<HTMLDivElement | null>;
    }[] = [
      { id: 'file', ref: fileMenuRef },
      { id: 'edit', ref: editMenuRef },
      { id: 'view', ref: viewMenuRef },
      { id: 'window', ref: windowMenuRef },
      { id: 'terminal', ref: terminalMenuRef },
      { id: 'help', ref: helpMenuRef },
    ];
    const open = entries.find((e) => menubarMenus[e.id]);
    if (!open) {
      return;
    }
    const onDoc = (e: MouseEvent) => {
      if (open.ref.current?.contains(e.target as Node)) {
        return;
      }
      setMenubarMenu(open.id, false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menubarMenus, setMenubarMenu]);

  /** 打开窗口菜单时同步最大化状态 */
  useEffect(() => {
    if (!windowMenuOpen || !shell) {
      return;
    }
    let cancelled = false;
    void shell.invoke('app:windowGetState').then((r) => {
      if (cancelled) {
        return;
      }
      const o = r as { ok?: boolean; maximized?: boolean };
      if (o?.ok && typeof o.maximized === 'boolean') {
        setWindowMaximized(o.maximized);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [windowMenuOpen, shell]);

  /** 应用级快捷键最新动作面：命令只注册一次，每次按键读取最新 React 状态 */
  const applicationShortcutActionsRef = useRef<DshApplicationShortcutActions | null>(null);
  applicationShortcutActionsRef.current = {
    canOpenQuickOpen: () => !quickOpenOpen,
    openQuickOpen: (prefix) => openQuickOpen(prefix),
    toggleSidebar: toggleSidebarVisibility,
    canToggleTerminal: () => layoutMode === 'editor' && Boolean(workspace),
    toggleTerminal: toggleTerminalVisibility,
    canToggleDiff: () => layoutMode === 'agent',
    toggleDiff: toggleDiffPanelVisibility,
    canOpenSearch: (target) =>
      !isEditableDomTarget(target)
      && !monacoHasFocus()
      && !(target instanceof Element && target.closest('[data-explorer-tree]')),
    openSearch: () => openQuickOpen(''),
    saveActiveFile: () => {
      if (activeTabId) {
        void onSaveFile();
      }
    },
    newThread: () => void onNewThread(),
    previousThread: () => void goToPreviousThread(),
    nextThread: () => void goToNextThread(),
    threadBack: () => void goThreadBack(),
    threadForward: () => void goThreadForward(),
    zoomIn: zoomInUi,
    zoomOut: zoomOutUi,
    zoomReset: resetUiZoom,
  };

  /** 所有应用级快捷键共享一个捕获阶段窗口监听器 */
  useEffect(
    () =>
      registerDshApplicationShortcuts(() => {
        const current = applicationShortcutActionsRef.current;
        if (!current) {
          throw new Error('application shortcut actions are not ready');
        }
        return current;
      }),
    [],
  );

  /**
   * 打开/跳转后定位（兼容路径）：内容落模型后按待定位行列滚动并短暂标注。
   * 由 revealTick 驱动（文件内容加载完成后自增），不再依赖 editorValue/filePath——
   * 后者的中间态（新 filePath + 旧/空模型）会提前定位并清空待定位区间，导致点击结果不跳行。
   * info 尝试策略与主流编辑器语义一致：rAF 持续尝试，5 秒超时才清空待定位区间并告警
   * info（替代旧 60 帧静默清空——大文件/分组布局下模型就绪慢时跳转不再丢失）。
   */
  useEffect(() => {
    const range = pendingEditorHighlightRangeRef.current;
    const ed = monacoEditorRef.current;
    if (!range || !ed) {
      return;
    }
    /** 就绪判定：模型存在且行数覆盖目标行（内容已写入） */
    const target = {
      isReady: () => {
        const model = ed.getModel();
        return model != null && model.getLineCount() >= range.start;
      },
      lineCount: () => ed.getModel()?.getLineCount() ?? 0,
      apply: () => {
        try {
          const model = ed.getModel();
          if (!model) {
            return false;
          }
          const lc = model.getLineCount();
          const start = Math.max(1, Math.min(range.start, lc));
          const end = Math.max(start, Math.min(range.end, lc));
          const endLineMaxCol = model.getLineMaxColumn(end);
          if (range.startColumn != null || range.endColumn != null) {
            // info 提供列信息时选中匹配文本并滚动到可见（列缺省侧回落行首/行尾）
            const startCol = Math.max(1, Math.min(range.startColumn ?? 1, model.getLineMaxColumn(start)));
            const endCol = Math.max(startCol, Math.min(range.endColumn ?? endLineMaxCol, endLineMaxCol));
            const selection = {
              startLineNumber: start,
              startColumn: startCol,
              endLineNumber: end,
              endColumn: endCol,
            };
            ed.setSelection(selection);
            ed.revealRangeInCenterIfOutsideViewport(selection);
          } else {
            // info 无列信息（LSP 定义等仅行号）：定位到行首并居中
            ed.setPosition({ lineNumber: start, column: 1 });
            ed.revealLineInCenter(start);
          }
          const decorations = ed.deltaDecorations(
            [],
            [
              {
                range: {
                  startLineNumber: start,
                  startColumn: 1,
                  endLineNumber: end,
                  endColumn: endLineMaxCol,
                },
                options: {
                  isWholeLine: true,
                  className: 'ref-editor-highlight-line',
                  overviewRuler: { color: 'rgba(212,175,55,0.6)', position: 1 },
                },
              },
            ],
          );
          window.setTimeout(() => {
            try {
              ed.deltaDecorations(decorations, []);
            } catch {
              /* ignore */
            }
          }, 6500);
          pendingEditorHighlightRangeRef.current = null;
          return true;
        } catch {
          // 模型尚未就绪时忽略，继续下一帧尝试
          return false;
        }
      },
    };
    // info 钳制定位：行数稳定但不足目标行（内容加载完成）时按末行收尾，apply 内部已按实际行数钳制
    const targetWithClamp = { ...target, clampApply: () => target.apply() };
    const handle = revealWithTimeout(
      {
        requestFrame: (cb) => requestAnimationFrame(cb),
        cancelFrame: (id) => cancelAnimationFrame(id),
        now: () => performance.now(),
      },
      targetWithClamp,
      (success) => {
        // 超时放弃：清空全局待定位区间（告警由 revealWithTimeout 输出）
        if (!success) {
          pendingEditorHighlightRangeRef.current = null;
        }
      },
    );
    return () => {
      handle.cancel();
    };
  }, [revealTick, monacoEditorRef, pendingEditorHighlightRangeRef]);

  /** 富输入框三槽位 ref 集合（hero/bottom/inline） */
  const composerRichSurface = useMemo(
    () => ({
      hero: composerRichHeroRef,
      bottom: composerRichBottomRef,
      inline: composerRichInlineRef,
    }),
    [],
  );

  /** 勿每轮 render 新建箭头传入 slash/at hooks，否则 applySlashSelection/handle*KeyDown 全链抖动 → sharedComposerProps 永久失效 */
  const getComposerSegmentsSetter = useCallback(
    (slot: AtComposerSlot) =>
      slot === 'inline' && resendIdxRef.current !== null
        ? setInlineResendSegments
        : setComposerSegments,
    [setInlineResendSegments, setComposerSegments, resendIdxRef],
  );
  /** Plus 菜单技能列表（启用并按名称排序） */
  const composerPlusSkills = useMemo(
    () =>
      (mergedAgentCustomization.skills ?? [])
        .filter(
          (skill) => skill.enabled !== false && skill.slug.trim().length > 0,
        )
        .map((skill) => ({
          id: skill.id,
          name: skill.name,
          slug: skill.slug.trim(),
          description: skillMenuDescription({
            description: skill.description,
            content: skill.content,
          }),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [mergedAgentCustomization.skills],
  );

  /** 模型提及补全数据源：模型条目 + 角色分配；按提供商范式投影可用速度（未知=全允许） */
  const modelMentionSource = useMemo<ModelAtMenuSource>(() => {
    const providerById = new Map(modelProviders.map((provider) => [provider.id, provider]));
    return {
      models: modelEntries.map((entry) => {
        const supportedSpeeds = projectModelSupportedSpeeds(providerById.get(entry.providerId));
        return {
          id: entry.id,
          displayName: entry.displayName,
          ...(supportedSpeeds ? { supportedSpeeds } : {}),
        };
      }),
      roleModels: roleModelSettings,
    };
  }, [modelEntries, modelProviders, roleModelSettings]);

  /** 模型下拉速度选择器数据源：条目 id → 可用速度（未知=全允许；与模型提及补全同口径投影） */
  const speedsByModelEntryId = useMemo<Record<string, readonly ModelSpeedId[] | undefined>>(() => {
    const providerById = new Map(modelProviders.map((provider) => [provider.id, provider]));
    const out: Record<string, readonly ModelSpeedId[] | undefined> = {};
    for (const entry of modelEntries) {
      out[entry.id] = projectModelSupportedSpeeds(providerById.get(entry.providerId));
    }
    return out;
  }, [modelEntries, modelProviders]);

  const atMention = useComposerAtMention(
    getComposerSegmentsSetter,
    composerRichSurface,
    {
      gitChangedPaths,
      currentThreadTitle,
      workspaceOpen: !!workspace,
      searchFiles,
      // info 文件树数据源：根列表 + 按根读目录 + 项目内搜索
      folders,
      foldersVersion,
      listDir: async (rootKey, rel) => {
        if (!shell) {
          return null;
        }
        const response = (await shell.invoke('fs:listDir', rel, {
          rootKey,
          metadata: false,
          // info 用户选择「显示全部」：不隐藏 gitignore 项，也不套用 files.exclude
          ignored: false,
          excludePatterns: [],
        })) as
          | {
              ok?: boolean;
              entries?: Array<{ name: string; isDirectory: boolean; rel: string }>;
              truncated?: boolean;
              total?: number;
            }
          | undefined;
        if (!response || response.ok === false || !Array.isArray(response.entries)) {
          return null;
        }
        return {
          entries: response.entries,
          truncated: response.truncated === true,
          total: response.total ?? response.entries.length,
        };
      },
      searchFilesInRoot: async (query, rootKey, limit = 30) => {
        if (!shell) {
          return [];
        }
        const response = (await shell.invoke('workspace:searchFiles', {
          query,
          rootKey,
          limit,
        })) as { ok?: boolean; items?: WorkspaceFileSearchItem[] } | undefined;
        return response?.ok && Array.isArray(response.items) ? response.items : [];
      },
      onFileChipPreview: onAtMentionFileChipPreview,
      onKnowledgeChipRemove: (kind, id) => {
        if (kind === 'base') {
          composerKnowledgeBases.remove(Number(id));
        }
      },
      onKnowledgeBaseChipAdd: (id) => composerKnowledgeBases.add(id),
      fileIndexReadyTick: atFileIndexReadyTick,
      layoutMode,
      editorPreviewFile: editorSidebarSelectedRel,
      // info 外置浏览器引擎下 @Browser 跳过内置浏览器查询，直接提示模型走外置浏览器
      browserExternal: capabilitySettings.browserEngine === 'external',
      // info 模型与角色补全数据源（AH4）：设置快照模型条目 + 辅助角色模型分配两路合并
      modelMenuSource: modelMentionSource,
    },
  );
  /** 合并菜单分组标题（memo 化避免击穿 slashCommand 内部 memo 链） */
  const slashMenuSectionLabels = useMemo(
    () => ({
      commands: t('slashCmd.sectionCommands'),
      skills: t('slashCmd.sectionSkills'),
    }),
    [t],
  );
  /** 斜杠菜单扩展动作：客户端命令（/settings 等）/MCP 提示模板与资源，与面板路径同口径 */
  const slashExtras = useComposerSlashExtras({
    composerMode,
    onSelectMode: setComposerModePersist,
  });
  const slashCommand = useComposerSlashCommand(
    getComposerSegmentsSetter,
    composerRichSurface,
    {
      t,
      userCommands: mergedAgentCustomization.commands,
      promptTemplates,
      skills: composerPlusSkills,
      sectionLabels: slashMenuSectionLabels,
      onRunClientCommand: slashExtras.runClientCommand,
      onRunInlineCommand: composerInvokeSendText,
      mcpEntries: slashExtras.mcpEntries,
      onResolveMcpAsset: slashExtras.resolveMcpAsset,
    },
  );
  /** internal-URL 补全 scheme 列表（菜单门禁；装配时拉取一次，失败则不启用） */
  const [, fetchUrlSchemes] = useUrlCompletionSchemes();
  const [urlCompletionSchemes, setUrlCompletionSchemes] = useState<string[]>([]);
  const fetchUrlSchemesRef = useRef(fetchUrlSchemes);
  fetchUrlSchemesRef.current = fetchUrlSchemes;
  useEffect(() => {
    void (async () => {
      try {
        const resp = await fetchUrlSchemesRef.current();
        setUrlCompletionSchemes(resp?.data?.schemes ?? []);
      } catch {
        /* 拉取失败：URL 补全不启用 */
      }
    })();
  }, []);
  /** composer internal-URL 补全控制器（scheme:// 菜单） */
  const urlCompletion = useComposerUrlCompletion(getComposerSegmentsSetter, composerRichSurface, {
    threadId: currentId ?? undefined,
    schemes: urlCompletionSchemes,
  });

  /** 斜杠命令帮助弹层：开启状态与锚点（由 slash 菜单尾部「查看全部」入口触发） */
  const [slashHelpOpen, setSlashHelpOpen] = useState(false);
  const [slashHelpAnchorRect, setSlashHelpAnchorRect] =
    useState<DOMRect | null>(null);
  /** 帮助弹层数据源：全部内置+用户自定义命令行列表 */
  const slashHelpRows = useMemo(
    () => buildSlashCommandListRows(mergedAgentCustomization.commands, t),
    [mergedAgentCustomization.commands, t],
  );
  /** 打开帮助弹层并关闭 slash 菜单 */
  const openSlashHelp = useCallback((anchorRect: DOMRect) => {
    composerOverlayCtrlsRef.current.slashCommand.closeSlashMenu();
    setSlashHelpAnchorRect(anchorRect);
    setSlashHelpOpen(true);
  }, []);
  /** 关闭帮助弹层 */
  const closeSlashHelp = useCallback(() => setSlashHelpOpen(false), []);
  /** internal-URL scheme 列表 ref（供 syncComposerOverlays 稳定读取） */
  const urlSchemesRef = useRef(urlCompletionSchemes);
  urlSchemesRef.current = urlCompletionSchemes;
  /** at/合并/URL 菜单控制器经本地 ref 供回调读取：hook 返回对象每轮 render 新建，直接入依赖会破坏回调引用稳定 */
  const composerOverlayCtrlsRef = useRef({ atMention, slashCommand, urlCompletion });
  composerOverlayCtrlsRef.current = { atMention, slashCommand, urlCompletion };
  /** 富输入框焦点变化时同步弹出菜单（URL / @ / 合并菜单互斥；合并菜单 = 命令 + 技能分组） */
  const syncComposerOverlays = useCallback(
    (root: HTMLElement, slot: AtComposerSlot) => {
      const slice = textBeforeCaretForAt(root);
      const caret = slice.length;
      const ctrls = composerOverlayCtrlsRef.current;
      // info 快速路径：无 @ / URL / 斜杠候选且三个菜单都关闭时不进入控制器，
      // info 避免每键用新空数组写回菜单状态而触发根组件重渲染。
      const hasUrlCandidate = Boolean(extractInternalUrlContext(slice, urlSchemesRef.current));
      const hasAtCandidate = Boolean(getAtMentionRange(slice, caret));
      const maybeSlash = /[/／]/.test(domPlainPrefixForAt(root));
      const anyMenuOpen =
        ctrls.atMention.atMenuOpen || ctrls.slashCommand.slashMenuOpen || ctrls.urlCompletion.urlMenuOpen;
      if (!hasUrlCandidate && !hasAtCandidate && !maybeSlash && !anyMenuOpen) {
        return;
      }
      // info internal-URL 令牌优先：命中则只开 URL 菜单
      if (hasUrlCandidate) {
        composerOverlayCtrlsRef.current.slashCommand.closeSlashMenu();
        composerOverlayCtrlsRef.current.atMention.closeAtMenu();
        composerOverlayCtrlsRef.current.urlCompletion.syncUrlFromRich(root, slot);
        return;
      }
      composerOverlayCtrlsRef.current.urlCompletion.closeUrlMenu();
      if (getAtMentionRange(slice, caret)) {
        composerOverlayCtrlsRef.current.slashCommand.closeSlashMenu();
        composerOverlayCtrlsRef.current.atMention.syncAtFromRich(root, slot);
        return;
      }
      composerOverlayCtrlsRef.current.atMention.syncAtFromRich(root, slot);
      composerOverlayCtrlsRef.current.slashCommand.syncSlashFromRich(
        root,
        slot,
      );
    },
    [],
  );
  closeAtMenuLatestRef.current = atMention.closeAtMenu;

  /** 内联重发激活时点击外部（且不在弹出菜单内）取消重发态 */
  useEffect(() => {
    if (resendFromUserIndex === null) {
      return;
    }
    /** 防止刚进入内联编辑的首个点击（消息气泡）被 click-away 误清 */
    let ignoreNextDocPointerDown = true;
    const ignoreTimer = window.setTimeout(() => {
      ignoreNextDocPointerDown = false;
    }, 0);
    const onDocPointerDown = (ev: PointerEvent) => {
      if (ignoreNextDocPointerDown) {
        ignoreNextDocPointerDown = false;
        return;
      }
      const t = ev.target;
      if (!(t instanceof Node)) {
        return;
      }
      if (inlineResendRootRef.current?.contains(t)) {
        return;
      }
      if (
        t instanceof Element &&
        t.closest(
          '.ref-at-menu, .ref-slash-menu, .ref-skill-menu, .ref-model-dd, .ref-plus-menu, .ref-plus-submenu',
        )
      ) {
        return;
      }
      closeAtMenuLatestRef.current();
      composerOverlayCtrlsRef.current.slashCommand.closeSlashMenu();
      composerRichInlineRef.current?.blur();
      setResendFromUserIndex(null);
      setInlineResendSegments([]);
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    return () => {
      window.clearTimeout(ignoreTimer);
      document.removeEventListener('pointerdown', onDocPointerDown, true);
    };
  }, [resendFromUserIndex, setResendFromUserIndex, setInlineResendSegments]);

  /**
   * 从 localStorage 恢复「已保留/已撤销全部」或逐文件忽略，绑定当前线程最后一条助手正文。
   * 降级为 useEffect（不涉及 DOM 测量）：主路径已由 onMessagesLoaded 在 startTransition
   * 内同批设置，此处仅作为 streaming 期间和 currentId 变化的兜底。
   * hash 相同时 restoreFileChangesState 内部短路，不触发额外 setState。
   */
  useEffect(() => {
    restoreFileChangesState(currentId, messages, messagesThreadId);
  }, [currentId, messages, messagesThreadId, restoreFileChangesState]);

  /**
   * Plan：离开计划模式即暂停计划（主进程记录暂停边界并关闭待审提问），
   * 防暂停后旧待审卡仍可被拾起执行。
   */
  const prevComposerModeRef = useRef(composerMode);
  useEffect(() => {
    const previous = prevComposerModeRef.current;
    prevComposerModeRef.current = composerMode;
    if (previous === 'plan' && composerMode !== 'plan' && currentId) {
      void shell?.invoke('plan:pause', { threadId: currentId }).catch(() => undefined);
    }
  }, [composerMode, currentId, shell]);

  /**
   * Plan：切回线程或 loadMessages 完成后，若最后一条仍是带 QUESTIONS 的助手消息则恢复弹窗。
   * 降级为 useEffect（不涉及 DOM 测量/同步布局），消除 messages 变化引起的额外同步 render 轮次。
   */
  useEffect(() => {
    if (!currentId || messagesThreadId !== currentId) {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      return;
    }
    /* Team 模式：澄清题由 IPC plan_question_request 驱动，勿按 Plan 逻辑清空 */
    if (composerMode === 'team') {
      if (resendFromUserIndex !== null) {
        setPlanQuestion(null);
        setPlanQuestionRequestId(null);
      }
      return;
    }
    // info 离开计划模式即关闭待审提问（暂停语义；不保留跨模式待审卡）
    if (composerMode !== 'plan') {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      return;
    }
    if (resendFromUserIndex !== null) {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      return;
    }
    if (awaitingReply) {
      /* ask_plan_question 阻塞主进程时仍需保留弹窗与 requestId */
      if (!planQuestionRequestId) {
        setPlanQuestion(null);
        setPlanQuestionRequestId(null);
      }
      return;
    }
    const pending = pendingPlanQuestionFromMessages(messages);
    const lastAsst = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant');
    const hash = lastAsst ? hashAgentAssistantContent(lastAsst.content) : '';
    const dismissedHash =
      planQuestionDismissedByThreadRef.current.get(currentId);
    if (pending && dismissedHash === hash) {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      return;
    }
    if (pending) {
      setPlanQuestion(pending);
      setPlanQuestionRequestId(null);
    } else {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
    }
  }, [
    currentId,
    messagesThreadId,
    messages,
    composerMode,
    resendFromUserIndex,
    awaitingReply,
    planQuestionRequestId,
    planQuestionDismissedByThreadRef,
    setPlanQuestion,
    setPlanQuestionRequestId,
  ]);

  const {
    messagesViewportRef,
    messagesTrackRef,
    pinMessagesToBottomRef,
    showScrollToBottomButton,
    onMessagesScroll,
    scrollMessagesToBottom,
    scheduleMessagesScrollToBottom,
    registerProgrammaticBottomScrollWrite,
    syncMessagesScrollIndicators,
  } = useMessagesScroll({
    hasConversation,
    currentId,
    currentIdRef,
    messages,
    messagesThreadId,
    messagesThreadIdRef,
    awaitingReply,
    autoScrollEnabled: chatAutoScrollEnabled,
    trackKey: buildConversationRenderKey(messagesThreadId, composerMode),
    // info 滚近顶部触发历史翻页：长会话首屏只有尾部窗口，更早历史沿游标增量加载
    onNearTop: loadMoreMessages ? () => {
      if (currentIdRef.current) {
        void loadMoreMessages(currentIdRef.current);
      }
    } : undefined,
  });

  /**
   * 底部/内联输入框自适应高度（rAF 合帧测量）。
   * 由输入区自身事件/片段变更驱动，根组件不再因打字重渲染后再测量。
   */
  const syncComposerInputHeights = useCallback(() => {
    if (composerRichAutoHeightRafRef.current !== null) {
      cancelAnimationFrame(composerRichAutoHeightRafRef.current);
      composerRichAutoHeightRafRef.current = null;
    }
    const applyFollowupHeight = (el: HTMLDivElement | null) => {
      if (!el) {
        return;
      }
      el.style.height = '0px';
      const next = Math.min(140, Math.max(38, el.scrollHeight));
      el.style.height = `${next}px`;
    };
    const applyInlineEditHeight = (el: HTMLDivElement | null) => {
      if (!el) {
        return;
      }
      el.style.height = '0px';
      const next = Math.min(200, Math.max(72, el.scrollHeight));
      el.style.height = `${next}px`;
    };
    const run = () => {
      composerRichAutoHeightRafRef.current = null;
      if (!hasConversation) {
        const h = composerRichHeroRef.current;
        if (h) {
          h.style.height = '';
        }
      }
      applyFollowupHeight(composerRichBottomRef.current);
      applyInlineEditHeight(composerRichInlineRef.current);
    };
    composerRichAutoHeightRafRef.current = requestAnimationFrame(run);
  }, [hasConversation]);

  /** 会话/内联编辑切换时重新测量一次（打字期间由输入区事件触发） */
  useEffect(() => {
    syncComposerInputHeights();
    return () => {
      if (composerRichAutoHeightRafRef.current !== null) {
        cancelAnimationFrame(composerRichAutoHeightRafRef.current);
        composerRichAutoHeightRafRef.current = null;
      }
    };
  }, [syncComposerInputHeights, resendFromUserIndex]);

  /** 内联重发激活时聚焦内联输入框 */
  useEffect(() => {
    if (resendFromUserIndex === null) {
      return;
    }
    const id = requestAnimationFrame(() => {
      composerRichInlineRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [resendFromUserIndex]);

  /** 主输入框占位文案（按模式） */
  const composerPlaceholder = useMemo(() => {
    switch (composerMode) {
      case 'ask':
        return t('composer.placeholder.ask');
      case 'plan':
        return t('composer.placeholder.plan');
      case 'team':
        return t('composer.placeholder.team');
      case 'debug':
        return t('composer.placeholder.debug');
      case 'agent':
      default:
        return t('composer.placeholder.agent');
    }
  }, [composerMode, t]);

  /** 有会话时底部胶囊：Cursor 式短占位 */
  const followUpComposerPlaceholder = useMemo(() => {
    switch (composerMode) {
      case 'ask':
        return t('composer.followup.ask');
      case 'plan':
        return t('composer.followup.plan');
      case 'team':
        return t('composer.followup.team');
      case 'debug':
        return t('composer.followup.debug');
      case 'agent':
      default:
        return t('composer.followup.default');
    }
  }, [composerMode, t]);

  /** Plan 输入框 Shift+Tab 快捷新建 plan 会话 */
  const onPlanNewIdea = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        setComposerModePersist('plan');
        void onNewThread();
      }
    },
    [setComposerModePersist, onNewThread],
  );
  // LEGACY-v2：旧 Team UI 已下线，保留同名空操作占位（不再挂载旧 Team 协作/审批交互）
  const onSelectTeamTask = (..._args: unknown[]): void => undefined;
  const onTeamPlanApprove = (..._args: unknown[]): void => undefined;
  const onTeamPlanReject = (..._args: unknown[]): void => undefined;

  const {
    onSelectAgentSession,
    onSendAgentInput,
    onSubmitAgentUserInput,
    onWaitAgent,
    onResumeAgent,
    onCloseAgent,
    onOpenAgentTranscript,
    onRefreshAgentSession,
    onSubAgentToastClick,
  } = useAgentSessionActions({
    shell,
    currentId,
    currentIdRef,
    t,
    agentRightSidebarOpen,
    agentRightSidebarView,
    setSelectedAgent,
    getAgentSession,
    restoreAgentSession,
    setAgentRightSidebarView,
    setAgentRightSidebarOpen,
    setCurrentId,
    loadMessages,
    onMessagesLoaded,
    showTransientToast,
  });

  /** 子任务面板内导航 chips 点击：仅切换当前展示的子任务，不改右栏开合状态 */
  const handleSelectAgentInPanel = useCallback(
    (agentId: string) => {
      if (!currentIdRef.current) {
        return;
      }
      // info 面板内切换保持当前导航作用域，避免切一次后列表回弹到整会话
      const scope = getAgentSession(currentIdRef.current)?.navScopeAgentIds ?? undefined;
      setSelectedAgent(currentIdRef.current, agentId, scope);
    },
    [setSelectedAgent, currentIdRef, getAgentSession],
  );

  /** 后台任务/async job toast 跳转（仅 threadId）：切线程并打开该会话后台任务抽屉；
   *  带 jobId 时在抽屉内定位对应任务 */
  const onThreadToastClick = useCallback(
    async (threadId: string, jobId?: string) => {
      if (!shell) {
        return;
      }
      if (threadId !== currentIdRef.current) {
        await shell.invoke('threads:select', threadId);
        setCurrentId(threadId);
        await loadMessages(threadId, onMessagesLoaded);
      }
      openAsyncJobsDrawer(jobId ?? null, threadId);
    },
    [
      shell,
      currentIdRef,
      setCurrentId,
      loadMessages,
      onMessagesLoaded,
      openAsyncJobsDrawer,
    ],
  );

  /** 窗口尺寸变化时钳制侧栏与终端高度 */
  useEffect(() => {
    const onResize = () => {
      setRailWidths((prev) => {
        const next = clampSidebarLayout(prev.left, prev.right);
        return next.left === prev.left && next.right === prev.right
          ? prev
          : next;
      });
      setEditorTerminalHeightPx((h) => clampEditorTerminalHeight(h));
    };
    window.addEventListener('resize', onResize);
    const unsubLayout = window.yunaShell?.subscribeLayout?.(onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      unsubLayout?.();
    };
  }, [setRailWidths, setEditorTerminalHeightPx]);

  const {
    beginResizeLeft,
    beginResizeRight,
    beginResizeEditorTerminal,
    resetRailWidths,
  } = useResizeRails({
    shell,
    sidebarLayoutStorageKey,
    railWidths,
    setRailWidths,
    editorTerminalHeightPx,
    setEditorTerminalHeightPx,
    editorTerminalHeightLsKey,
  });

  /** 编辑器内历史/更多菜单外点关闭 */
  useEffect(() => {
    if (!editorThreadHistoryOpen && !editorChatMoreOpen) {
      return;
    }
    const onDoc = (e: MouseEvent) => {
      const node = e.target as Node;
      if (editorHistoryMenuRef.current?.contains(node)) {
        return;
      }
      if (editorMoreMenuRef.current?.contains(node)) {
        return;
      }
      setEditorThreadHistoryOpen(false);
      setEditorChatMoreOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [editorThreadHistoryOpen, editorChatMoreOpen]);

  /** 打开分支选择前先收起加号/模型菜单 */
  const onBeforeToggleGitBranchPicker = useCallback(() => {
    setPlusMenuOpen(false);
    setModelPickerOpen(false);
  }, []);

  /**
   * 上下文用量估算（上下文计量条数据）
   * 1) 窗口/阈值按「会话生效模型」解析（会话覆盖优先于全局默认，与实际发送链路同口径）
   * 2) 阈值复用主进程 computeCompactTokenLimit：已用到达上限 = 主进程即将触发压缩
   * 3) 已用优先取主进程下发的权威值（usage 锚定估算），未下发时才回退本地字符级估算
   */

  /** 历史消息 token 估算：仅在消息变化时重算，输入区每次按键只叠加当前草稿 */
  const messagesContextEstimate = useMemo(
    () => computeMessageContextUsedEstimate(messages),
    [messages],
  );

  const computeComposerContextMeter = useCallback(
    (segments: ComposerSegment[]) => {
      const effectiveModelId = currentThreadModelId || defaultModel;
      const resolved = resolveContextWindowForMeter({
        modelId: effectiveModelId,
        entries: modelEntries,
        maxContextEnabled: maxContextByModelId[effectiveModelId] === true,
      });
      // info 会话生效模型优先：会话已选模型时不因全局默认为空而隐藏计量条
      if (!resolved) {
        return null;
      }
      // info 历史估算按消息缓存，每次输入只重算当前草稿并叠加
      const draftEstimate = computeComposerDraftEstimate(segments);
      const localEstimate = mergeContextEstimates(messagesContextEstimate, draftEstimate);
      const draftTokens = draftEstimate.tokens;
      const authoritative = currentId ? contextUsageByThread[currentId] : undefined;
      // info 权威值必须与当前会话模型一致才可采信：会话内切换模型后旧阈值作废，回退本地解析
      const usableAuthoritative =
        authoritative && authoritative.modelId === effectiveModelId ? authoritative : undefined;
      const usedTokens = usableAuthoritative
        ? Math.max(0, usableAuthoritative.usedTokens + draftTokens)
        : localEstimate.tokens;
      return {
        maxTokens: usableAuthoritative?.thresholdTokens ?? resolved.thresholdTokens,
        windowTokens: usableAuthoritative?.windowTokens ?? resolved.windowTokens,
        usedEstimate: {
          tokens: usedTokens,
          // info 主进程权威值来自 usage 锚定估算，精度高于本地字符级估算
          confidence: usableAuthoritative ? ('high' as const) : localEstimate.confidence,
        },
        isDefaultMax: resolved.isDefaultMax,
        isMaxContext: resolved.isMaxContext,
        // info 本轮是否发生压缩（tooltip 标注压缩释放量，避免「已用回落」无解释）
        compactedThisTurn: usableAuthoritative
          ? usableAuthoritative.level !== 'none' && usableAuthoritative.preCompactTokens > usableAuthoritative.usedTokens
          : false,
        preCompactTokens: usableAuthoritative?.preCompactTokens ?? null,
      };
    },
    [
      currentId,
      currentThreadModelId,
      defaultModel,
      modelEntries,
      maxContextByModelId,
      contextUsageByThread,
      messagesContextEstimate,
    ],
  );


  // info 桌宠费用 pill（threadCost 轮询当前会话累计；统计关闭时为 null 自动隐藏）
  const composerCost = useThreadCost(currentId ?? '');

  // info 循环运行态订阅（AK5）：loop_state 推送写入外部 store，此处订阅当前线程驱动状态行
  const loopRunStatus = useLoopRunStatus(currentId);
  // info 自动重试进行态订阅：auto_retry 推送写入外部 store，此处订阅当前线程驱动状态行
  const autoRetryStatus = useAutoRetryStatus(currentId);
  // info 循环停止请求进行中（按钮禁用防重复提交）
  const [loopStopping, setLoopStopping] = useState(false);
  /** 停止循环：发送 /loop stop（主进程命令），请求期间禁用按钮 */
  const handleLoopStop = useCallback(() => {
    if (loopStopping) {
      return;
    }
    setLoopStopping(true);
    void onSend('/loop stop').finally(() => setLoopStopping(false));
  }, [loopStopping, onSend]);

  // info 清理修复运行态订阅（CL5）：进度/完成事件写入外部 store，状态卡与完成卡在此订阅
  const cleanseRunStatus = useCleanseRunStatus(currentId);
  // info 清理停止请求进行中（按钮禁用防重复提交）
  const [cleanseStopping, setCleanseStopping] = useState(false);
  /** 停止清理修复：发送 /cleanse stop（主进程命令），请求期间禁用按钮 */
  const handleCleanseStop = useCallback(() => {
    if (cleanseStopping) {
      return;
    }
    setCleanseStopping(true);
    void onSend('/cleanse stop').finally(() => setCleanseStopping(false));
  }, [cleanseStopping, onSend]);
  /** 关闭清理完成卡/失败卡（仅清除当前线程快照） */
  const handleCleanseDismiss = useCallback(() => {
    if (currentId) {
      clearCleanseRunState(currentId);
    }
  }, [currentId]);

  // 共享给 ChatComposer（send/abort/newThread/openFile 由 ComposerActionsContext 注入，避免对象整体因箭头函数重建）
  const sharedComposerProps = useMemo(
    () => ({
      // info 循环运行状态行（AK5）：无循环时组件渲染 null 零痕迹
      topSlot: (
        <>
          <ComposerLoopStatusBar loop={loopRunStatus} onStop={handleLoopStop} stopping={loopStopping} />
          <ComposerRetryStatusBar retry={autoRetryStatus} />
          <CleanseStatusCard
            cleanse={cleanseRunStatus}
            onStop={handleCleanseStop}
            onDismiss={handleCleanseDismiss}
            stopping={cleanseStopping}
          />
        </>
      ),
      composerRichHeroRef,
      composerRichBottomRef,
      composerRichInlineRef,
      plusAnchorHeroRef,
      plusAnchorBottomRef,
      plusAnchorInlineRef,
      modelPillHeroRef,
      modelPillBottomRef,
      modelPillInlineRef,
      composerMode,
      hasConversation,
      composerPlaceholder,
      followUpComposerPlaceholder,
      plusMenuOpen,
      modelPickerOpen,
      modelPillLabel: effectiveModelPillLabel,
      modelPillEntryId: currentThreadModelId || null,
      // info 「停止生成」为最高优先级动作：只要还有可停止的工作（生成中 或 在等后台任务）就保持停止键，
      // info 点击即取消该线程后台任务并收敛等待态。等后台期间若显示为「发送」，用户就失去了终止常驻任务的入口。
      awaitingReply: awaitingReply || awaitingAsyncWork,
      resendFromUserIndex,
      composerGitBranchAnchorRef,
      onBeforeToggleGitBranchPicker,
      computeContextMeter: computeComposerContextMeter,
      composerCost,
      // info 输入框自适应高度由输入区事件驱动（根组件不随打字重渲染）
      onInputHeight: syncComposerInputHeights,
      // info 发送键可用态由输入区按订阅片段计算
      canSendReady: hasSelectedModel,
      setPlusMenuAnchorSlot,
      setModelPickerOpen,
      setPlusMenuOpen,
      setModelPickerAnchorSlot,
      persistComposerAttachments,
      syncComposerOverlays,
      setResendFromUserIndex,
      setInlineResendSegments,
      slashCommandKeyDown: slashCommand.handleSlashKeyDown,
      slashConsumePendingSubmit: slashCommand.consumePendingCommandSubmit,
      atMentionKeyDown: atMention.handleAtKeyDown,
      urlCompletionKeyDown: urlCompletion.handleUrlKeyDown,
      onComposerHistory: composerInputHistory.browse,
      isBrowsingComposerHistory: composerInputHistory.isBrowsing,
      onPickImages: onPickComposerImages,
      imageUploadSupported,
      pickingImages: pickingComposerImages,
    }),
    [
      // info 状态行快照变化（轮次推进/出现/消失）需刷新 topSlot
      loopRunStatus,
      autoRetryStatus,
      handleLoopStop,
      loopStopping,
      cleanseRunStatus,
      handleCleanseStop,
      handleCleanseDismiss,
      cleanseStopping,
      composerRichHeroRef,
      composerRichBottomRef,
      composerRichInlineRef,
      plusAnchorHeroRef,
      plusAnchorBottomRef,
      plusAnchorInlineRef,
      modelPillHeroRef,
      modelPillBottomRef,
      modelPillInlineRef,
      composerMode,
      hasConversation,
      composerPlaceholder,
      followUpComposerPlaceholder,
      plusMenuOpen,
      modelPickerOpen,
      effectiveModelPillLabel,
      currentThreadModelId,
      awaitingReply,
      resendFromUserIndex,
      composerGitBranchAnchorRef,
      onBeforeToggleGitBranchPicker,
      computeComposerContextMeter,
      composerCost,
      syncComposerInputHeights,
      hasSelectedModel,
      setPlusMenuAnchorSlot,
      setModelPickerOpen,
      setPlusMenuOpen,
      setModelPickerAnchorSlot,
      persistComposerAttachments,
      syncComposerOverlays,
      setResendFromUserIndex,
      setInlineResendSegments,
      slashCommand.handleSlashKeyDown,
      slashCommand.consumePendingCommandSubmit,
      atMention.handleAtKeyDown,
      urlCompletion.handleUrlKeyDown,
      composerInputHistory,
      onPickComposerImages,
      imageUploadSupported,
      pickingComposerImages,
      // info 等后台任务标记参与发送键语义（awaitingReply && !awaitingAsyncWork）
      awaitingAsyncWork,
    ],
  );

  /** 内联编辑历史用户消息：v2 消息直接还原 parts；旧消息启发式解析 @ 引用（不拉全量路径列表） */
  const onStartInlineResend = useCallback(
    (userMessageIndex: number, content: string, parts?: UserMessagePart[], messageId?: string) => {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      if (currentId) {
        clearAgentSession(currentId);
      }
      if (agentRightSidebarView === 'agents') {
        setAgentRightSidebarOpen(false);
      }
      setResendFromUserIndex(userMessageIndex);
      // info 稳定锚点：后端优先按消息 id 定位，避免停止/压缩后索引漂移误报会话不存在
      setResendMessageId(messageId ?? null);
      // info 片段重建带防御：脏 parts/正文解析异常时回落纯文本，保证输入框与发送键存活
      setInlineResendSegments(
        buildRetryResendSegments({
          content,
          parts,
          knownSlashCommands: knownSlashCommandNames(mergedAgentCustomization.commands),
        }),
      );
    },
    [
      agentRightSidebarView,
      clearAgentSession,
      currentId,
      mergedAgentCustomization.commands,
      setPlanQuestion,
      setPlanQuestionRequestId,
      setResendFromUserIndex,
      setResendMessageId,
      setInlineResendSegments,
    ],
  );

  /** 打开分叉出的新会话：先刷新侧栏线程，再切到新 id */
  const onOpenForkedThread = useCallback(
    async (threadId: string) => {
      await refreshThreads();
      await onSelectThread(threadId);
    },
    [refreshThreads, onSelectThread]
  );

  /** 继续执行：不追加用户消息，让模型接着最近一轮产出继续（未回答 prompt 原样续跑） */
  const onContinueTurn = useCallback(() => {
    void continueTurn();
  }, [continueTurn]);

  /** 重试本轮：以用户消息为起点原样重发（轮次动作菜单复用内联重发覆盖语义） */
  const onRetryTurn = useCallback(
    (userMessageIndex: number, content: string, parts?: UserMessagePart[], messageId?: string) => {
      onStartInlineResend(userMessageIndex, content, parts, messageId);
      // info 内联重发态提交后自动发送（下一宏任务 onSendRef 已刷新为携带 resendIdx 的闭包）
      window.setTimeout(() => {
        void onSendRef.current().catch((err: unknown) => {
          // info 自动发送异常不得变成未处理拒绝：提示并保留输入供手动重试
          console.error('[retry-turn-send]', err);
          flashComposerAttachErr(err instanceof Error ? err.message : String(err));
        });
      }, 0);
    },
    [flashComposerAttachErr, onStartInlineResend]
  );

  /** 重试失败轮：定位失败 assistant 消息前最近的用户消息并原样重发（复用内联重发覆盖语义） */
  const onRetryFailedAssistant = useCallback(
    (assistantMessageIndex: number, assistantMessageId?: string) => {
      try {
        // info 重试线程：以消息列表归属优先，缺失时回落当前会话
        const retryThreadId = messagesThreadId ?? currentId;
        // info 仅本线程在途/等待才需要拦截；其他线程并行轮不得阻塞本线程重试
        const inFlightThisThread = retryThreadId
          ? ipcInFlightChatThreadIdRef.current.has(retryThreadId)
          : false;
        // info 按稳定 id 定位失败助手（展示列表与宿主列表下标可能错位），缺失时夹取下标
        const retryTarget = resolveRetryUserMessage({
          messages,
          assistantMessageIndex,
          assistantMessageId,
        });
        // info 失败助手状态（id 定位优先，id 在旧闭包里缺失时回落下标）
        const indexForStatus = Math.max(0, Math.min(assistantMessageIndex, messages.length - 1));
        // info 按下标回落的失败助手消息
        const byIndexAssistant = messages[indexForStatus] ?? null;
        // info 按稳定 id 命中的失败助手消息
        const byIdAssistant = assistantMessageId
          ? messages.find((message) => message?.id === assistantMessageId) ?? null
          : null;
        // info 最终用于判定 failed 状态的助手消息
        const failedAssistant = byIdAssistant ?? byIndexAssistant;
        // info 本线程残留等待态（失败终态事件先于运行态快照收敛）：失败轮可清残留后继续重试
        const failedTail = failedAssistant?.status === 'failed';
        if (awaitingReply || inFlightThisThread) {
          if (!failedTail || !retryThreadId) {
            return;
          }
          clearInFlightIpcRouting(retryThreadId);
          resetStreamingSession({ clearThread: false });
          setAwaitingReply(false);
          setStreamingThreadId(null);
        }
        if (!retryTarget) {
          flashComposerAttachErr(t('app.msgRetryNoTarget'));
          return;
        }
        onStartInlineResend(
          retryTarget.userIndex,
          retryTarget.userMessage.content,
          retryTarget.userMessage.parts,
          retryTarget.userMessage.id,
        );
        // info 内联重发态提交后自动发送（下一宏任务 onSendRef 已刷新为携带 resendIdx 的闭包）
        window.setTimeout(() => {
          void onSendRef.current().catch((err: unknown) => {
            // info 自动发送异常不得变成未处理拒绝：提示并保留输入供手动重试
            console.error('[retry-failed-assistant-send]', err);
            flashComposerAttachErr(err instanceof Error ? err.message : String(err));
            // info 发送链异常后强制回读消息，保证列表不被乐观截断长期占用
            if (retryThreadId) {
              void loadMessages(retryThreadId).catch(() => undefined);
            }
          });
        }, 0);
      } catch (err) {
        // info 重试入口任何同步异常都不得冒泡到 React 根（否则整窗白屏）
        console.error('[retry-failed-assistant]', err);
        flashComposerAttachErr(err instanceof Error ? err.message : String(err));
        setResendFromUserIndex(null);
        setResendMessageId(null);
        setInlineResendSegments([]);
      }
    },
    [
      awaitingReply,
      clearInFlightIpcRouting,
      currentId,
      flashComposerAttachErr,
      ipcInFlightChatThreadIdRef,
      loadMessages,
      messages,
      messagesThreadId,
      onStartInlineResend,
      resetStreamingSession,
      setAwaitingReply,
      setInlineResendSegments,
      setResendFromUserIndex,
      setResendMessageId,
      setStreamingThreadId,
      t,
    ],
  );

  /** Plus 菜单锚点 ref（按槽位选择） */
  const plusMenuAnchorRefForDropdown =
    plusMenuAnchorSlot === 'hero'
      ? plusAnchorHeroRef
      : plusMenuAnchorSlot === 'bottom'
        ? plusAnchorBottomRef
        : plusAnchorInlineRef;
  /** 模型菜单锚点 ref（按槽位选择） */
  const modelPickerAnchorRefForDropdown =
    modelPickerAnchorSlot === 'hero'
      ? modelPillHeroRef
      : modelPickerAnchorSlot === 'bottom'
        ? modelPillBottomRef
        : modelPillInlineRef;

  /** 会话标题按 id 索引（Fork 徽标父标题 tooltip 数据源，覆盖当前工作区与侧栏各分组） */
  const threadTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of threads) {
      map.set(row.id, row.title);
    }
    for (const ws of agentSidebarWorkspaces) {
      for (const row of [...ws.todayThreads, ...ws.earlierThreads]) {
        if (!map.has(row.id)) {
          map.set(row.id, row.title);
        }
      }
    }
    return map;
  }, [threads, agentSidebarWorkspaces]);

  /** 归档或取消归档后刷新当前工作区与侧栏会话。 */
  const refreshThreadListsForArchive = useCallback(async () => {
    await Promise.all([
      refreshThreads(),
      refreshAgentSidebarThreads(agentSidebarThreadFetchPaths),
    ]);
  }, [refreshThreads, refreshAgentSidebarThreads, agentSidebarThreadFetchPaths]);

  /** 按会话 id 读取归档提示与确认框所需的标题。 */
  const archiveTitleOf = useCallback((id: string): string => {
    const title = threadTitleById.get(id)?.trim();
    return title || id;
  }, [threadTitleById]);

  /** 当前会话被归档后创建新的空白会话，停留在新会话页。 */
  const handleArchivedCurrent = useCallback(async () => {
    await onNewThread();
  }, [onNewThread]);

  /** 把共享归档筛选切到显示归档。 */
  const showArchivedSessions = useCallback(() => {
    setArchiveFilter('show');
  }, [setArchiveFilter]);

  /** 两个入口共用的会话归档动作控制器。 */
  const sessionArchive = useSessionArchiveActions({
    currentId,
    titleOf: archiveTitleOf,
    refresh: refreshThreadListsForArchive,
    onArchivedCurrent: handleArchivedCurrent,
    onFilterShowArchived: showArchivedSessions,
  });

  /**
   * 行内归档/取消归档入口：阻止行点击冒泡，恢复操作与归档共用同一串行控制器。
   * @param event 点击事件
   * @param thread 目标会话
   */
  const handleToggleArchiveThread = useCallback(async (
    event: React.MouseEvent,
    thread: ThreadInfo,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (archivedIds.has(thread.id)) {
      await sessionArchive.unarchive(thread.id);
    } else {
      await sessionArchive.archive(thread);
    }
  }, [archivedIds, sessionArchive]);

  /** 归档行点击不打开会话，只提示恢复路径。 */
  const guardThreadSelection = useCallback(async (
    id: string,
    threadWorkspaceRoot?: string | null,
  ) => {
    if (archivedIds.has(id)) {
      sessionArchive.notifyArchivedNotOpenable();
      return;
    }
    await onSelectThread(id, threadWorkspaceRoot);
  }, [archivedIds, onSelectThread, sessionArchive]);

  /** 解析会话 Fork 父标题（非 fork 或父标题缺失时返回 undefined） */
  const resolveForkParentTitle = useCallback(
    (th: ThreadInfo): string | undefined => {
      if (!th.forkedFromThreadId) {
        return undefined;
      }
      const title = threadTitleById.get(th.forkedFromThreadId)?.trim();
      return title ? title : undefined;
    },
    [threadTitleById],
  );

  /** 会话列表行渲染器 */
  const renderThreadItem = useCallback(
    (th: ThreadInfo, threadListWorkspace?: string | null) => (
      <ThreadItem
        key={th.id}
        th={th}
        threadListWorkspace={threadListWorkspace}
        workspace={workspace}
        currentId={currentId}
        editingThreadId={editingThreadId}
        editingThreadTitleDraft={editingThreadTitleDraft}
        setEditingThreadTitleDraft={setEditingThreadTitleDraft}
        threadTitleDraftRef={threadTitleDraftRef}
        threadTitleInputRef={threadTitleInputRef}
        commitThreadTitleEdit={commitThreadTitleEdit}
        cancelThreadTitleEdit={cancelThreadTitleEdit}
        beginThreadTitleEdit={beginThreadTitleEdit}
        onSelectThread={guardThreadSelection}
        archived={archivedIds.has(th.id)}
        archiveBusy={sessionArchive.busyIds.has(th.id)}
        onToggleArchiveThread={handleToggleArchiveThread}
        onToggleThreadPin={onToggleThreadPin}
        t={t}
        forkParentTitle={resolveForkParentTitle(th)}
        searchQuery={threadSearch}
      />
    ),
    [
      currentId,
      editingThreadId,
      editingThreadTitleDraft,
      t,
      setEditingThreadTitleDraft,
      threadTitleDraftRef,
      threadTitleInputRef,
      commitThreadTitleEdit,
      cancelThreadTitleEdit,
      beginThreadTitleEdit,
      guardThreadSelection,
      archivedIds,
      sessionArchive.busyIds,
      handleToggleArchiveThread,
      onToggleThreadPin,
      workspace,
      resolveForkParentTitle,
      threadSearch,
    ],
  );

  /** Agent 侧栏会话行渲染器（含未读/流式标记） */
  const renderAgentSidebarThreadItem = useCallback(
    (th: ThreadInfo, threadListWorkspace?: string | null) => (
      <AgentSidebarThreadItem
        key={th.id}
        th={th}
        threadListWorkspace={threadListWorkspace}
        workspace={workspace}
        currentId={currentId}
        hasUnreadAgentReply={unreadAgentThreadIds.has(th.id)}
        streamingThreadId={awaitingReply ? streamingThreadId : null}
        awaitingReply={awaitingReply}
        editingThreadId={editingThreadId}
        editingThreadTitleDraft={editingThreadTitleDraft}
        setEditingThreadTitleDraft={setEditingThreadTitleDraft}
        threadTitleDraftRef={threadTitleDraftRef}
        threadTitleInputRef={threadTitleInputRef}
        commitThreadTitleEdit={commitThreadTitleEdit}
        cancelThreadTitleEdit={cancelThreadTitleEdit}
        beginThreadTitleEdit={beginThreadTitleEdit}
        onSelectThread={async (id, root) => {
          if (!archivedIds.has(id)) {
            clearAgentThreadUnread(id);
          }
          await guardThreadSelection(id, root);
        }}
        archived={archivedIds.has(th.id)}
        archiveBusy={sessionArchive.busyIds.has(th.id)}
        onToggleArchiveThread={handleToggleArchiveThread}
        onToggleThreadPin={onToggleThreadPin}
        t={t}
        forkParentTitle={resolveForkParentTitle(th)}
        searchQuery={threadSearch}
      />
    ),
    [
      currentId,
      unreadAgentThreadIds,
      awaitingReply,
      streamingThreadId,
      editingThreadId,
      editingThreadTitleDraft,
      t,
      setEditingThreadTitleDraft,
      threadTitleDraftRef,
      threadTitleInputRef,
      commitThreadTitleEdit,
      cancelThreadTitleEdit,
      beginThreadTitleEdit,
      clearAgentThreadUnread,
      archivedIds,
      guardThreadSelection,
      sessionArchive.busyIds,
      handleToggleArchiveThread,
      onToggleThreadPin,
      workspace,
      resolveForkParentTitle,
      threadSearch,
    ],
  );

  // info agent 侧栏刷新：并行刷新 folder 列表（当前行 refs 树）与最近列表（行列表 + refs 记忆）
  const onRefreshSidebarWorkspaces = useCallback(async () => {
    await Promise.all([refreshFolders(), refreshWorkspaceRecents()]);
  }, [refreshFolders, refreshWorkspaceRecents]);

  const onboardingActive =
    threadDirectoryPhase === 'ready'
    && isKnownBlankThread(currentId, messageLoadState, messages);
  const dshSettingsOnboarding = useDshSettingsOnboarding({
    onboardingActive,
    setSettingsPageOpen,
  });

  const agentLeftSidebarProps = useAgentLeftSidebarProps({
    t,
    agentSidebarWorkspaces,
    renderThreadItem: renderAgentSidebarThreadItem,
    editingWorkspacePath,
    editingWorkspaceNameDraft,
    setEditingWorkspaceNameDraft,
    workspaceNameDraftRef,
    workspaceNameInputRef,
    commitWorkspaceAliasEdit,
    cancelWorkspaceAliasEdit,
    handleWorkspacePrimaryAction,
    onWorkspaceDisclosureToggle: handleWorkspaceDisclosureToggle,
    workspaceMenuPath,
    closeWorkspaceMenu,
    openWorkspaceMenu,
    onNewThread: composerInvokeNewThread,
    onNewThreadForWorkspace,
    onBindReferenceForWorkspace,
    onRemoveReferenceForWorkspace,
    referenceActionBusy,
    setWorkspacePickerOpen,
    openQuickOpen,
    openSettingsPage,
    settingsPageOpen,
    openDshOnboarding: dshSettingsOnboarding.openOnboarding,
    onRefreshWorkspaces: onRefreshSidebarWorkspaces,
    openUniversalTerminal: () => {
      void shell?.invoke('terminalWindow:open', { startPage: true });
    },
  });

  /** 未打开工作区时：Agent / Editor 均显示同一套欢迎页（打开项目、最近项目等） */
  const isEditorHomeMode = !workspace;
  /** 斜杠命令名单（仅随命令集变化重建；避免渲染期新数组导致 chat panel props 组每轮失效） */
  const knownSlashCommands = useMemo(
    () => knownSlashCommandNames(mergedAgentCustomization.commands),
    [mergedAgentCustomization.commands],
  );
  /** 撤销提示关闭（稳定引用：chat panel 与右栏 props 共用，避免每轮渲染新函数） */
  const dismissRevertNotice = useCallback(() => setRevertNotice(null), [setRevertNotice]);

  /** Plan 摘要卡（plan 模式且非流式中显示） */
  const agentPlanSummaryCard = useMemo(
    () =>
      !awaitingReply && agentPlanEffectivePlan && composerMode === 'plan' ? (
        <section
          className="ref-plan-brief-card"
          aria-label={t('plan.review.label')}
        >
          <div className="ref-plan-brief-head">
            <div className="ref-plan-brief-title-stack">
              <span className="ref-plan-brief-kicker">
                {t('plan.review.label')}
              </span>
              <strong className="ref-plan-brief-title">
                {agentPlanEffectivePlan.name}
              </strong>
            </div>
            <div className="ref-plan-brief-actions">
              <button
                type="button"
                className="ref-plan-brief-review-btn"
                onClick={() => openAgentRightSidebarView('plan')}
              >
                {t('plan.review.reviewButton')}
              </button>
              <button
                type="button"
                className="ref-agent-plan-build-btn ref-agent-plan-build-btn--summary"
                disabled={
                  awaitingReply ||
                  !agentPlanEffectivePlan ||
                  !agentPlanBuildModelId.trim() ||
                  modelPickerItems.length === 0
                }
                onClick={() => onPlanBuild(agentPlanBuildModelId)}
              >
                {t('plan.review.build')}
              </button>
            </div>
          </div>
          <div className="ref-plan-brief-goal">
            <span className="ref-plan-brief-item-label">
              {t('plan.review.goal')}
            </span>
            <div className="ref-plan-brief-goal-markdown">
              <ChatMarkdown
                content={
                  agentPlanGoalMarkdown ||
                  agentPlanGoalSummary ||
                  agentPlanEffectivePlan.overview ||
                  t('plan.review.summaryEmpty')
                }
              />
            </div>
          </div>
        </section>
      ) : null,
    [
      awaitingReply,
      agentPlanEffectivePlan,
      composerMode,
      t,
      openAgentRightSidebarView,
      agentPlanBuildModelId,
      modelPickerItems,
      onPlanBuild,
      agentPlanGoalMarkdown,
      agentPlanGoalSummary,
    ],
  );

  // 按轮聚合文件改动（折叠条 + ai-changes 面板共用数据源；仅 agent/team 模式聚合）
  const aiChangesTurns: AgentTurnFileChanges[] = useAgentTurnFileChanges({
    displayMessages: messages,
    enabled: composerMode === 'agent' || composerMode === 'team',
    t,
    git: { gitStatusOk, gitChangedPaths, diffPreviews },
    snapshotPaths: EMPTY_SNAPSHOT_PATHS,
    dismissedFiles,
  }).turns;

  // ── 侧边对话接线（agent 三栏 / editor 覆盖层共用同一容器） ────────────────

  /** 侧边对话会话依赖（i18n / 默认模型 / 模型目录 / 当前线程模型覆盖） */
  const sideConversationDeps = useMemo<SideConversationChatDeps>(
    () => ({ t, defaultModel, modelEntries, currentThreadModelId }),
    [t, defaultModel, modelEntries, currentThreadModelId],
  );

  /** 侧边对话容器命令式句柄（外部入口回调经 ref 驱动） */
  const sideAreaRef = useRef<SideConversationAreaHandle>(null);

  /** 向主对话输入框追加一段文本（复用托盘注入范式：空行分隔 + 聚焦 composer） */
  const appendMainComposerText = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) {
        return;
      }
      setComposerSegments((prev) => {
        const needsSeparator = segmentsToWireText(prev).trim().length > 0;
        return [
          ...prev,
          {
            id: newSegmentId(),
            kind: 'text',
            text: `${needsSeparator ? '\n\n' : ''}${trimmed}`,
          },
        ];
      });
      window.requestAnimationFrame(() => {
        (hasConversation ? composerRichBottomRef.current : composerRichHeroRef.current)?.focus();
      });
    },
    [hasConversation, setComposerSegments],
  );

  /** 侧边对话助手正文内命令点击执行：复用终端执行通道 */
  const handleSideRunCommand = useCallback(
    (cmd: string) => {
      shell?.invoke('terminal:execLine', cmd).catch(console.error);
    },
    [shell],
  );

  /** 摘要回传：纯文本填入主对话输入框并提示 */
  const handleSideSummaryInsert = useCallback(
    (summary: string) => {
      appendMainComposerText(summary);
      showTransientToast(true, t('sideConversation.summaryInserted'));
    },
    [appendMainComposerText, showTransientToast, t],
  );

  /** 选区回传：markdown 引用块逐行前缀填入主对话输入框 */
  const handleSideAddSelectionToComposer = useCallback(
    (selectedText: string) => {
      const quoted = selectedText
        .replace(/\r/g, '')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
      appendMainComposerText(quoted);
    },
    [appendMainComposerText],
  );

  /** 消息工具栏入口：以该消息为锚点创建侧边对话并继承最近上下文 */
  const handleAskInSideConversation = useCallback(
    (message: ChatMessage, messageId: string | null) => {
      // info 引用文本提取：结构化 wire JSON 用现成工具还原纯文本；tool-only 无正文时为空串（杜绝 JSON 文本墙）
      const quoted = extractAssistantTextForDisplay(message.content)
        .trim()
        .slice(0, 600);
      void sideAreaRef.current?.openSide({
        ...(messageId ? { anchorMessageId: messageId } : {}),
        ...(quoted ? { initialContext: { selectedText: quoted } } : {}),
      });
    },
    [],
  );

  /** 侧边对话容器元素（memo 保证网格 props 引用稳定） */
  const sideAreaElement = useMemo(
    () => (
      <SideConversationArea
        ref={sideAreaRef}
        shell={shell}
        currentThreadId={currentId ?? ''}
        variant={layoutMode === 'editor' ? 'editor' : 'agent'}
        deps={sideConversationDeps}
        onSummaryInsert={handleSideSummaryInsert}
        // info 侧边对话消息内文件 chip 点击打开工作区文件（与主对话同一宿主回调）
        onFileClick={composerExplorerOpenRel}
        // info 助手正文内文件 chip / 命令点击：与主对话同一宿主回调
        onOpenAgentFile={onAgentConversationOpenFile}
        onRunCommand={handleSideRunCommand}
        // info 分叉成功后切换到新会话（与主对话分叉行为一致）
        onOpenThread={onSelectThread}
      />
    ),
    [
      shell,
      currentId,
      layoutMode,
      sideConversationDeps,
      handleSideSummaryInsert,
      composerExplorerOpenRel,
      onAgentConversationOpenFile,
      handleSideRunCommand,
      onSelectThread,
    ],
  );

  // info 插件槽位上下文：当前线程 id / 工作区根目录 / 工作流 id（缺省 null）/ 文案函数
  const pluginSlotContext = useMemo(
    () => ({ threadId: currentId, workspaceRoot: workspace, activeWorkflowId: null, t }),
    [currentId, workspace, t],
  );
  // info 输入框上方插件出口（chat.composer.above）：无贡献时 Outlet 渲染 null，不占布局
  const composerTopSlotOutlet = useMemo(
    () => <PluginSlotOutlet slotId="chat.composer.above" context={pluginSlotContext} />,
    [pluginSlotContext],
  );

  const agentChatPanelProps = useAgentChatPanelProps({
    t,
    hasConversation,
    // info 「等后台任务」标记与队列操作反馈：壳头文案/发送键语义与失败提示据此分离
    awaitingAsyncWork,
    // info 通用续跑进行中提示（续跑轮次/原因）：输入栏上方流内系统提示
    continuationNotice,
    // info 结束等待入口：等后台任务时壳头提供「停止等待」，复用中止链路取消该线程后台任务
    onStopAwaitingAsyncWork: abortActiveStream,
    onQueueActionFeedback: showTransientToast,
    persistedMessages: messages,
    messagesThreadId,
    currentId,
    messagesViewportRef,
    messagesTrackRef,
    inlineResendRootRef,
    onMessagesScroll,
    awaitingReply,
    streamStartedAtRef,
    firstTokenAtRef,
    thoughtSecondsByThread,
    lastTurnUsage,
    composerMode,
    workspace,
    workspaceBasename,
    knownSlashCommands: knownSlashCommands,
    revertedFiles,
    revertedChangeKeys,
    resendFromUserIndex,
    // info 输入片段改由 store 订阅：面板只接收「已选模型」门控，不再随打字重渲染
    composerSendReady: hasSelectedModel,
    sharedComposerProps,
    // info 输入框上方插件条（chat.composer.above）：经面板 topSlot 透传到 bottom 输入实例
    composerTopSlot: composerTopSlotOutlet,
    onChatPanelDropFiles,
    onStartInlineResend,
    onRetryFailedAssistant,
    onRetryTurn,
    onContinueTurn,
    onReloadThreadMessages: loadMessages,
    onOpenThread: onOpenForkedThread,
    onRefreshThreads: refreshThreads,
    shell,
    // info 按 useAgentChatPanelProps 的 (rel, lineRange?) 契约传入：复用现有适配器转换到 4 参 onExplorerOpenFile
    onExplorerOpenFile: composerExplorerOpenRel,
    onAgentConversationOpenFile,
    pendingAgentPatches,
    agentReviewBusy,
    onApplyAgentPatchOne,
    onApplyAgentPatchesAll,
    onDiscardAgentReview,
    planQuestion: activePlanQuestion,
    onPlanQuestionSubmit,
    onPlanQuestionSkip,
    userInputRequest: activeUserInputRequest,
    onUserInputSubmit,
    wizardPending,
    setWizardPending,
    executeSkillCreatorSend,
    executeRuleWizardSend,
    executeSubagentWizardSend,
    mistakeLimitRequest,
    respondMistakeLimit,
    firstChunkGateRequest,
    respondFirstChunkGate,
    agentPlanEffectivePlan,
    editorPlanReviewDismissed,
    planFileRelPath,
    planFilePath,
    defaultModel,
    modelPickerItems,
    planReviewIsBuilt,
    onPlanBuild,
    onPlanReviewClose,
    onPlanTodoToggle,
    toolApprovalRequest,
    respondToolApproval,
    cfgApprovalRequest,
    respondCfgApproval,
    cfgApprovalSubmitting,
    onAllowAlwaysToolApproval: handleAllowAlwaysToolApproval,
    snapshotPaths: EMPTY_SNAPSHOT_PATHS,
    revertableSnapshotPaths,
    revertNotice,
    onDismissRevertNotice: dismissRevertNotice,
    dismissedFiles,
    onKeepTurnEdits,
    onRevertTurnEdits,
    turnReviewBusy,
    onOpenAiChangesTurn: openAiChangesTurn,
    onKeepFileEdit,
    onRevertFileEdit,
    showScrollToBottomButton,
    scrollMessagesToBottom,
    scheduleMessagesScrollToBottom,
    registerProgrammaticBottomScrollWrite,
    autoScrollEnabled: chatAutoScrollEnabled,
    agentPlanSummaryCard,
    teamSession,
    teamTurns,
    agentSession,
    onSelectAgentSession,
    onSelectTeamExpert: onSelectTeamTask,
    onTeamPlanApprove,
    onTeamPlanReject,
    // info 侧边对话双入口：消息工具栏「在侧边对话中提问」+ 正文选区浮层「发送到主对话」
    onAskInSideConversation: handleAskInSideConversation,
    onOpenAsyncJobs: openAsyncJobsDrawer,
    onAddSelectionToComposer: handleSideAddSelectionToComposer,
  });
  /** 打开 Git 日志面板（错误提示动作）：切到 Git 视图并展开日志 dock */
  const openScmGitLog = useCallback(() => {
    setLayoutMode('editor');
    setLeftSidebarOpen(true);
    setEditorLeftSidebarView('git');
    expandGitLogPanel();
  }, [setLayoutMode]);

  /** 打开源代码管理面板（冲突类错误提示动作） */
  const openScmPanel = useCallback(() => {
    setLayoutMode('editor');
    setLeftSidebarOpen(true);
    setEditorLeftSidebarView('git');
  }, [setLayoutMode]);

  /** 打开只读虚拟文档承载本次命令输出（错误提示动作） */
  const openGitErrorDoc = useCallback(
    (tabId: string, content: string, label: string) => {
      openVirtualDocInTab(tabId, content, label);
    },
    [openVirtualDocInTab]
  );

  /** 打开合并编辑器（冲突文件三栏解决；rootKey 缺省主项目） */
  const [mergeTarget, setMergeTarget] = useState<{ relPath: string; rootKey: string } | null>(null);
  const openScmMergeEditor = useCallback((rel: string, rootKey = 'main') => {
    setMergeTarget({ relPath: rel, rootKey });
  }, []);

  /** 打开聚合多文件差异视图（编辑器区浮层；rootKey 缺省主项目） */
  const [multiDiffTarget, setMultiDiffTarget] = useState<{ rels: string[]; rootKey: string } | null>(null);
  const openScmMultiDiff = useCallback((rels: readonly string[], rootKey = 'main') => {
    setMultiDiffTarget({ rels: [...rels], rootKey });
  }, []);

  /** 打开提交级多文件差异视图（Graph 的「打开更改」） */
  const [commitDiffTarget, setCommitDiffTarget] = useState<{ hash: string; rootKey: string } | null>(null);
  const openScmCommitDiff = useCallback((hash: string, rootKey = 'main') => {
    setCommitDiffTarget({ hash, rootKey });
  }, []);

  // info 自动抓取：按作用域（关闭/所有仓库/仅当前仓库）周期静默 fetch（不触发进度条、不弹错误）
  // info 根键来源：主项目固定 main；参考项目取 folders 中已登记的 rootKey（不存在者剔除）
  const autofetchRefRootKeys = useMemo(
    () => folders.filter((f) => f.exists !== false).map((f) => f.rootKey).filter((k) => k && k !== MAIN_ROOT_KEY),
    [folders]
  );
  useGitAutofetch({
    shell,
    workspace,
    activeRootKey: MAIN_ROOT_KEY,
    referenceRootKeys: autofetchRefRootKeys,
    onFetched: refreshGit,
  });

  // info Git 面板桥接 props：AppMainWorkspace 统一组装，editor 左栏与 agent 右栏共用同一份（消灭重复实现）
  const scmPaneBridge = useMemo(
    () => ({
      shell,
      folders,
      hasShellAndWorkspace: Boolean(shell && workspace),
      onExplorerOpenFile,
      onExplorerReferenceOpenFile,
      setWorkspacePickerOpen,
      onGitActionError: flashComposerAttachErr,
      onGitActionInfo: (msg: string) => showTransientToast(true, msg),
      onOpenScmDiff,
      onOpenScmReferenceDiff,
      onOpenScmMergeEditor: openScmMergeEditor,
      onOpenCommitFile,
      onOpenScmFileHead,
      onOpenScmMultiDiff: openScmMultiDiff,
      onOpenScmCommitDiff: openScmCommitDiff,
      activeRel: editorSidebarSelectedRel,
      activeRootKey: editorSidebarSelectedRootKey,
    }),
    [
      shell,
      folders,
      workspace,
      onExplorerOpenFile,
      onExplorerReferenceOpenFile,
      flashComposerAttachErr,
      showTransientToast,
      onOpenScmDiff,
      onOpenScmReferenceDiff,
      openScmMergeEditor,
      onOpenCommitFile,
      onOpenScmFileHead,
      openScmMultiDiff,
      openScmCommitDiff,
      editorSidebarSelectedRel,
      editorSidebarSelectedRootKey,
    ],
  );

  /** 会话总览面板上下文计量：与输入框胶囊同口径（空草稿，仅统计历史与权威用量） */
  const sessionOverviewContextMeter = useMemo(
    () => (currentId ? computeComposerContextMeter([]) : null),
    [currentId, computeComposerContextMeter],
  );

  const agentRightSidebarProps = useAgentRightSidebarProps({
    open: agentRightSidebarOpen,
    view: agentRightSidebarView,
    hasAgentPlanSidebarContent,
    setAgentRightSidebarOpen,
    openAgentRightSidebarView,
    pluginTabPluginId,
    sessionModelLabel: effectiveModelPillLabel,
    sessionContextMeter: sessionOverviewContextMeter,
    onOpenBrowserSettings: openBrowserSettingsPage,
    onExplorerOpenFile,
    planPreviewTitle: agentPlanPreviewTitle ?? '',
    planPreviewMarkdown: agentPlanPreviewMarkdown,
    planDocumentMarkdown: agentPlanDocumentMarkdown,
    planFileRelPath,
    planFilePath,
    agentPlanBuildModelId,
    setAgentPlanBuildModelId,
    awaitingReply,
    agentPlanEffectivePlan,
    onPlanBuild,
    planReviewIsBuilt,
    agentPlanTodoDoneCount,
    agentPlanTodos,
    onPlanAddTodo,
    planTodoDraftOpen,
    planTodoDraftInputRef,
    planTodoDraftText,
    setPlanTodoDraftText,
    onPlanAddTodoSubmit,
    onPlanAddTodoCancel,
    onPlanTodoToggle,
    agentFilePreview,
    openFileInTab: openAgentFilePreviewInWorkspaceLauncher,
    onAcceptAgentFilePreviewHunk,
    onRevertAgentFilePreviewHunk,
    agentFilePreviewBusyPatch,
    teamSession,
    onSelectTeamExpert: onSelectTeamTask,
    workspaceRoot: workspace,
    onOpenTeamAgentFile: onAgentConversationOpenFile,
    revertedPaths: revertedFiles,
    revertedChangeKeys,
    agentSession,
    currentThreadId: currentId,
    onSelectAgentSession,
    onSelectAgent: handleSelectAgentInPanel,
    onSendAgentInput,
    onSubmitAgentUserInput,
    onWaitAgent,
    onResumeAgent,
    onCloseAgent,
    onOpenAgentTranscript,
    onRefreshAgentSession,
    // info Git 面板桥接 props（agent 右栏复用 editor 源代码管理，共用同一份 scmPaneBridge）
    scmPaneBridge,
    aiChangesTurns,
    aiChangesActiveTurnId,
    aiChangesFocusPath,
    aiChangesFocusNonce,
    revertableSnapshotPaths,
    revertNotice,
    onDismissRevertNotice: dismissRevertNotice,
    turnReviewBusy,
    onKeepTurnEdits,
    onRevertTurnEdits,
  });

  // 关闭中央专家面板：清空选中并抑制后续自动弹出，恢复编辑区操作
  const handleCloseTeamWorkflowPanel = useCallback(() => {
    if (currentId) {
      dismissTeamTaskPanel(currentId);
    }
  }, [currentId, dismissTeamTaskPanel]);

  // 编辑器单例中心视图（plan/team 工作流，覆盖整个编辑器区；在组网格之上）
  const editorSingletonOverlay = useMemo(() => {
    if (showEditorTeamWorkflowInCenter) {
      return (
        <div className="ref-editor-canvas ref-editor-canvas--team-workflow">
          null
        </div>
      );
    }
    if (showEditorPlanDocumentInCenter) {
      return (
        <div className="ref-editor-plan-overlay">
          <div className="ref-editor-bc-toolbar-row">
            <div className="ref-editor-bc-toolbar-inner">
              <div className="ref-editor-plan-draft-meta">
                <span className="ref-editor-plan-draft-label">{t('plan.review.label')}</span>
                <span className="ref-editor-plan-draft-path" title={planFileRelPath ?? planFilePath ?? undefined}>
                  {planFileRelPath ?? planFilePath ?? t('app.planSidebarWaiting')}
                </span>
              </div>
              <div className="ref-editor-bc-actions">
                <div className="ref-editor-plan-chrome">
                  <VoidSelect
                    variant="compact"
                    ariaLabel={t('plan.review.model')}
                    value={editorPlanBuildModelId}
                    disabled={planReviewIsBuilt || awaitingReply}
                    onChange={setEditorPlanBuildModelId}
                    options={[
                      { value: '', label: t('plan.review.pickModel'), disabled: true },
                      ...modelPickerItems.map((model) => ({ value: model.id, label: model.label })),
                    ]}
                  />
                  {planReviewIsBuilt ? (
                    <span className="ref-editor-plan-built" role="status">
                      {t('app.planEditorBuilt')}
                    </span>
                  ) : awaitingReply ? (
                    <span className="ref-editor-plan-built" role="status">
                      {t('app.planSidebarStreaming')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="ref-editor-plan-build-btn"
                      disabled={!editorCenterPlanCanBuild}
                      onClick={() => onPlanBuild(editorPlanBuildModelId)}
                    >
                      {t('plan.review.build')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="ref-editor-canvas">
            <div className="ref-editor-pane">
              <div className="ref-editor-plan-preview-scroll">
                <div className="ref-editor-plan-preview-surface">
                  <div className="ref-agent-plan-doc-markdown ref-agent-plan-preview-markdown">
                    <ChatMarkdown content={editorCenterPlanMarkdown} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return null;
  }, [
    t,
    teamSession,
    onSelectTeamTask,
    handleCloseTeamWorkflowPanel,
    workspace,
    onAgentConversationOpenFile,
    revertedFiles,
    revertedChangeKeys,
    showEditorTeamWorkflowInCenter,
    showEditorPlanDocumentInCenter,
    planFileRelPath,
    planFilePath,
    editorPlanBuildModelId,
    setEditorPlanBuildModelId,
    modelPickerItems,
    planReviewIsBuilt,
    awaitingReply,
    editorCenterPlanCanBuild,
    onPlanBuild,
    editorCenterPlanMarkdown,
  ]);

  /** 组面板内容读取重试计数（按 tab；终关时清理） */
  const tabContentRetryCountRef = useRef<Map<string, number>>(new Map());
  /** 组面板内容读取重试定时器（单例，防叠加） */
  const tabContentRetryTimerRef = useRef<number | null>(null);
  /** 安排一次延迟重渲染以重试失败的面板内容读取（有界计数 + 单例定时器） */
  const scheduleTabContentRetry = useCallback((tabId: string) => {
    const attempts = (tabContentRetryCountRef.current.get(tabId) ?? 0) + 1;
    tabContentRetryCountRef.current.set(tabId, attempts);
    if (!shouldRetryTabContent(attempts - 1) || tabContentRetryTimerRef.current != null) {
      return;
    }
    tabContentRetryTimerRef.current = window.setTimeout(() => {
      tabContentRetryTimerRef.current = null;
      // info 刷新缓存身份驱动重渲染：renderGroupPane 对未缓存 tab 重新发起 loadTabContent（冷却已过）
      setTabFileContents((m) => new Map(m));
    }, TAB_CONTENT_RETRY_DELAY_MS);
  }, []);
  // info 卸载清理重试定时器（防泄漏与卸载后 setState）
  useEffect(
    () => () => {
      if (tabContentRetryTimerRef.current != null) {
        window.clearTimeout(tabContentRetryTimerRef.current);
      }
    },
    [],
  );

  /** 组面板内容异步读取（按 tab 只读一次；非焦点组面板显示该组自己活动 tab 的文件内容） */
  const loadTabContent = useCallback(
    (tabId: string, relPath: string, rootKey?: string, opts?: { asText?: boolean }) => {
      // info 媒体预览 tab 不读文本内容；SVG 切到文本时才按普通文件加载
      if (!opts?.asText && isMediaPreviewPath(relPath)) {
        return;
      }
      if (!shell || tabContentLoadingRef.current.has(tabId)) {
        return;
      }
      // info 读取失败冷却：失败不落缓存（空串固化会让面板永久空白），改时间窗节流防逐帧重试
      const failedAt = tabContentFailAtRef.current.get(tabId);
      if (failedAt != null && Date.now() - failedAt < TAB_CONTENT_RETRY_DELAY_MS) {
        return;
      }
      tabContentLoadingRef.current.add(tabId);
      void (async () => {
        let text = '';
        // info 读取结果分类：成功/超限/二进制落占位文案进缓存，其余失败不落缓存（防空串固化永久空白）
        let resolved = false;
        try {
          const r = (await shell.invoke('fs:readFile', relPath, { rootKey: rootKey ?? MAIN_ROOT_KEY })) as {
            ok: boolean;
            content?: string;
            error?: string;
          };
          if (r.ok && r.content !== undefined) {
            text = r.content;
            resolved = true;
          } else if (r.error === 'file-too-large') {
            // info 超限占位：与主编辑器提示一致，避免面板空白
            text = t('editor.fileTooLarge');
            resolved = true;
          } else if (r.error === 'binary-file') {
            // info 二进制占位：与主编辑器提示一致，避免面板空白
            text = t('editor.binaryFile');
            resolved = true;
          }
        } catch {
          /* 读取失败不落缓存，走失败冷却重试 */
        }
        tabContentLoadingRef.current.delete(tabId);
        if (resolved) {
          tabContentFailAtRef.current.delete(tabId);
          tabContentRetryCountRef.current.delete(tabId);
          setTabFileContents((m) => new Map(m).set(tabId, text));
        } else {
          // info 失败自愈：冷却后触发一次重渲染重试（有界）；重试预算耗尽判定为不可读（不存在/被删/无权限），
          // info 落占位进缓存并标记 tab 加载失败（面板可见提示、保存被 loadError 拦截），避免静默永久空白
          const priorRetries = tabContentRetryCountRef.current.get(tabId) ?? 0;
          tabContentFailAtRef.current.set(tabId, Date.now());
          if (shouldRetryTabContent(priorRetries)) {
            scheduleTabContentRetry(tabId);
          } else {
            tabContentFailAtRef.current.delete(tabId);
            tabContentRetryCountRef.current.delete(tabId);
            setTabFileContents((m) => new Map(m).set(tabId, t('editor.fileUnavailable')));
            setOpenTabs((prev) => prev.map((tab) => (tab.id === tabId ? { ...tab, loadError: true } : tab)));
          }
        }
      })();
    },
    [shell, t, scheduleTabContentRetry, setOpenTabs]
  );

  // info 恢复快照的活动 tab 内容确定性预载：不依赖渲染时序，直接填充 tabFileContents（面板模型种子）
  useEffect(() => {
    const pending = pendingRestorePreloadRef.current;
    if (!pending || pending.length === 0) {
      return;
    }
    pendingRestorePreloadRef.current = [];
    for (const item of pending) {
      if (!tabFileContents.has(item.tabId)) {
        loadTabContent(item.tabId, item.rel, item.rootKey);
      }
    }
  }, [loadTabContent, tabFileContents]);

  /** tab 携带定位消费完成：清除该 tab 的 pendingReveal 字段（成功与超时都清除，避免残留重复消费） */
  const onConsumeTabReveal = useCallback(
    (tabId: string) => {
      setOpenTabs((prev) => clearTabPendingReveal(prev, tabId));
    },
    [setOpenTabs],
  );

  /** SVG 图片/文本互切：切换 tab 呈现方式（文本模式由面板按普通文件加载） */
  const toggleTabMediaAsText = useCallback(
    (tabId: string) => {
      setOpenTabs((prev) =>
        prev.map((tab) =>
          tab.id === tabId
            ? { ...tab, mediaAsText: tab.mediaAsText === true ? undefined : true }
            : tab
        )
      );
    },
    [setOpenTabs],
  );

  /**
   * 组感知激活（组焦点语义）：各组常驻面板，激活仅切焦点 + 同步全局缓冲
   * （保存/Agent 链路消费 filePath/editorValue 单值，需跟随焦点组的活动 tab）。
   * info 全局缓冲同步以共享模型为内容真相源，无模型时回落草稿/缓存/读盘。
   */
  const activateGroupInWorkspace = useCallback(
    (groupId: string) => {
      const group = editorGroupsApi.getGroup(groupId);
      editorGroupsApi.activateGroup(groupId);
      // info 焦点编辑器引用切换（blame/跳行/焦点探测消费全局引用）
      monacoEditorRef.current = groupMonacoEditorsRef.current.get(groupId) ?? null;
      const tabId = group?.activeTabId ?? group?.tabIds[group.tabIds.length - 1] ?? null;
      const tab = tabId ? openTabs.find((tb) => tb.id === tabId) : null;
      if (!tab || tabId == null || tabId === activeTabId) {
        return;
      }
      pendingEditorHighlightRangeRef.current = null;
      // info 全局桥接 tab 跟随焦点组：保存/Agent 链路消费全局单值，切组后必须同步
      setActiveTabId(tabId);
      setFilePath(tab.filePath);
      // info 媒体预览无文本缓冲：清空旧活动文件文本，内容由预览面板按 token 加载
      if (isMediaPreviewActive(tab)) {
        setEditorValue('');
        return;
      }
      // info 内容真相源：共享模型缓冲优先（模型本体即未保存内容），无模型回落草稿/缓存/读盘
      const bufferedModel = resolveGroupModel(tabId);
      if (bufferedModel) {
        setEditorValue(bufferedModel.getValue());
      } else {
        const buffered = typeof tab.draft === 'string' ? tab.draft : tabFileContents.get(tabId);
        if (typeof buffered === 'string') {
          setEditorValue(buffered);
        } else {
          loadTabContent(tabId, tab.filePath, tab.rootKey, { asText: tab.mediaAsText === true });
        }
      }
    },
    [editorGroupsApi, openTabs, activeTabId, tabFileContents, loadTabContent, resolveGroupModel, monacoEditorRef, pendingEditorHighlightRangeRef, setFilePath, setEditorValue, setActiveTabId],
  );

  /** 组感知 tab 激活（切组焦点 + 组内激活 + 既有加载链路） */
  const onSelectTabInGroup = useCallback(
    (groupId: string, tabId: string) => {
      editorGroupsApi.activateGroup(groupId);
      editorGroupsApi.setActiveEditor(groupId, tabId);
      void onSelectTab(tabId);
    },
    [editorGroupsApi, onSelectTab],
  );

  /** 组感知 tab 关闭（脏确认走既有链路；仅从发起组移除引用，最后持有组才出池） */
  const onCloseTabInGroup = useCallback(
    (groupId: string, tabId: string) => {
      onCloseTab(tabId, groupId);
    },
    [onCloseTab],
  );

  // ---- 最近使用标签 MRU 栈（Ctrl+Tab 切换数据源；激活登记 + 关闭清理 + 窗口重开恢复） ----
  /** MRU 持久化键（localStore，窗口重开后恢复最近使用顺序） */
  const TAB_MRU_STORAGE_KEY = 'yuna.editor.tabMru';
  /** 跨组全局 MRU 栈（首元素=最近激活；权威值，渲染无需响应；初值读持久化） */
  const tabMruStackRef = useRef<string[]>(
    (() => {
      try {
        const raw = readLocal<string[]>(TAB_MRU_STORAGE_KEY, []);
        return Array.isArray(raw) ? raw.filter((id) => typeof id === 'string') : [];
      } catch {
        return [];
      }
    })()
  );
  /** 上一次激活 tab id（ref 对比，规避 effect 依赖规范问题） */
  const prevActiveTabIdRef = useRef<string | null>(null);
  /** 激活变化登记到 MRU 栈顶（ref 对比去抖，同值不重复登记）并落盘持久化 */
  useEffect(() => {
    const prev = prevActiveTabIdRef.current;
    prevActiveTabIdRef.current = activeTabId;
    if (!activeTabId || activeTabId === prev) {
      return;
    }
    tabMruStackRef.current = pushMru(tabMruStackRef.current, activeTabId, EDITOR_MRU_MAX_LEN);
    writeLocal(TAB_MRU_STORAGE_KEY, tabMruStackRef.current);
  }, [activeTabId]);

  /** MRU 池剪枝（全部关闭路径统一出口）：tab 池中已不存在的 id 移出 MRU 栈，
   * 脏确认后仍保持打开的 tab 留在池中即自然保留（不误清）；剪枝结果同步落盘 */
  useEffect(() => {
    const live = new Set(openTabs.map((t2) => t2.id));
    const pruned = tabMruStackRef.current.filter((id) => live.has(id));
    if (pruned.length !== tabMruStackRef.current.length) {
      tabMruStackRef.current = pruned;
      writeLocal(TAB_MRU_STORAGE_KEY, pruned);
    }
  }, [openTabs]);

  /** MRU 循环切换（Ctrl+Tab 正向 / Ctrl+Shift+Tab 反向）：目标 tab 走组感知激活链路落定 */
  const onOpenRecentTab = useCallback(
    (direction: 1 | -1) => {
      const openIds = editorGroupsApi.groups.flatMap((g) => g.tabIds);
      const target =
        direction === 1
          ? nextMru(tabMruStackRef.current, activeTabId, openIds)
          : prevMru(tabMruStackRef.current, activeTabId, openIds);
      if (!target) {
        return;
      }
      // 目标 tab 归属组（跨组持有取先命中组；与本 tab 池 id 派生唯一性一致）
      const targetGroup = editorGroupsApi.groups.find((g) => g.tabIds.includes(target));
      if (!targetGroup) {
        return;
      }
      onSelectTabInGroup(targetGroup.id, target);
      // 切换反馈：轻量 toast 告知已落定到最近使用目标（文案走 i18n）
      const targetTab = openTabs.find((t2) => t2.id === target);
      if (targetTab) {
        showTransientToast(true, t('app.tabSwitchMru'));
      }
    },
    [editorGroupsApi, activeTabId, onSelectTabInGroup, openTabs, showTransientToast, t],
  );

  /**
   * 组内批量关闭统一入口：按 targetIds 逐个走关闭链
   * 走链而非组服务批量改状态，才能同步完成脏确认、tab 池清理、共享模型释放与最近关闭记录
   * 脏 tab 仅首个弹确认（确认弹窗为单槽），其余脏 tab 保持打开交由用户逐个处理
   */
  const closeTabsInGroupViaCloseChain = useCallback(
    (groupId: string, targetIds: readonly string[]) => {
      if (targetIds.length === 0) {
        return;
      }
      let dirtyPrompted = false;
      for (const tid of targetIds) {
        const tab = openTabs.find((t2) => t2.id === tid);
        const isDirty = tab ? tab.dirty || typeof tab.draft === 'string' : false;
        if (isDirty) {
          if (dirtyPrompted) {
            continue;
          }
          dirtyPrompted = true;
        }
        onCloseTabInGroup(groupId, tid);
      }
    },
    [onCloseTabInGroup, openTabs],
  );

  /** tab 脏判定（池中缺失的记录视为脏，避免误关未登记的编辑器） */
  const isTabDirty = useCallback(
    (tabId: string) => {
      const tab = openTabs.find((t2) => t2.id === tabId);
      return tab ? tab.dirty || typeof tab.draft === 'string' : true;
    },
    [openTabs],
  );

  /** 右键菜单动作分发：Close 系/拆分/复制路径/保持打开落具体命令 */
  const onTabDropAction = useCallback(
    (
      sourceGroupId: string,
      tabId: string,
      targetGroupId: string,
      opts: { toIndex?: number; zone?: 'left' | 'right' | 'up' | 'down' | 'center'; copy: boolean }
    ) => {
      const groupsApi = editorGroupsApi;
      // 组内拖放：仅重排（copy 忽略——同组复制无意义，与编辑器一致）
      if (sourceGroupId === targetGroupId && opts.zone == null) {
        if (opts.toIndex != null) {
          groupsApi.reorderTabInGroup(sourceGroupId, tabId, opts.toIndex);
        }
        return;
      }
      // 中部并入目标组（copy=复制，move=移动）
      if (opts.zone === 'center') {
        if (opts.copy) {
          groupsApi.copyEditorToGroup(tabId, targetGroupId);
        } else {
          groupsApi.moveEditorToGroup(tabId, { groupId: targetGroupId });
        }
        return;
      }
      // 边缘命中：以目标组为锚点按 zone 方向新建组并移入/复制
      const newId = groupsApi.addGroup(targetGroupId, opts.zone as 'left' | 'right' | 'up' | 'down', {});
      if (opts.copy) {
        groupsApi.copyEditorToGroup(tabId, newId);
      } else {
        groupsApi.moveEditorToGroup(tabId, { groupId: newId });
      }
    },
    [editorGroupsApi],
  );
  const onTabContextAction = useCallback(
    (groupId: string, tabId: string, action: EditorTabContextAction['id']) => {
      const groupsApi = editorGroupsApi;
      switch (action) {
        case 'close':
          onCloseTabInGroup(groupId, tabId);
          break;
        case 'closeOthers': {
          // 关闭其他：保留右键目标与 pinned
          const g = groupsApi.getGroup(groupId);
          if (g) {
            closeTabsInGroupViaCloseChain(groupId, pickCloseOthersTargets(g, tabId));
          }
          break;
        }
        case 'closeToTheRight': {
          // 关闭右侧：保留锚点左侧与 pinned
          const g = groupsApi.getGroup(groupId);
          if (g) {
            closeTabsInGroupViaCloseChain(groupId, pickCloseToTheRightTargets(g, tabId));
          }
          break;
        }
        case 'closeAll': {
          // 关闭全部：保留 pinned，其余走关闭链
          const g = groupsApi.getGroup(groupId);
          if (g) {
            closeTabsInGroupViaCloseChain(groupId, pickCloseAllTargets(g));
          }
          break;
        }
        case 'closeSaved': {
          // 关闭已保存：仅干净 tab（脏与 pinned 保留）
          const g = groupsApi.getGroup(groupId);
          if (g) {
            closeTabsInGroupViaCloseChain(groupId, pickCloseSavedTargets(g, isTabDirty));
          }
          break;
        }
        case 'splitRight':
          groupsApi.addGroup(groupId, 'right', { copy: true });
          break;
        case 'splitDown':
          groupsApi.addGroup(groupId, 'down', { copy: true });
          break;
        case 'splitLeft':
          groupsApi.addGroup(groupId, 'left', { copy: true });
          break;
        case 'splitUp':
          groupsApi.addGroup(groupId, 'up', { copy: true });
          break;
        case 'copyPath': {
          const tab = openTabs.find((t2) => t2.id === tabId);
          if (tab) {
            void navigator.clipboard?.writeText(tab.filePath).catch(() => {
              /* 剪贴板失败静默 */
            });
          }
          break;
        }
        case 'keepOpen':
          // 预览转正（keepEditor：tab 不再被后续预览替换）
          groupsApi.keepEditor(groupId, tabId);
          break;
        case 'moveToNewWindow':
        case 'copyToNewWindow': {
          // info 右键菜单开新窗：复用拖出窗口链路（菜单无释放点，显式跳过窗口内判定）
          const targetTab = openTabs.find((t2) => t2.id === tabId);
          if (!targetTab?.filePath || targetTab.virtualContent || targetTab.rootKey === EXTERNAL_ROOT_KEY) {
            break;
          }
          void openEditorInNewWindow({
            screenX: window.screenX + 80,
            screenY: window.screenY + 80,
            dragImage: { width: 240, height: 120 },
            relPaths: [targetTab.filePath],
            move: action === 'moveToNewWindow',
            workspaceRoot: mainRootAbs(),
            force: true,
          });
          break;
        }
        case 'addToChat':
        case 'addToNewChat': {
          // info 资源管理器右键相同：文件引用写入 composer（新对话先建线程再写入），根按 tab 归属解析
          const targetTab = openTabs.find((t2) => t2.id === tabId);
          if (!targetTab?.filePath || targetTab.virtualContent || targetTab.rootKey === EXTERNAL_ROOT_KEY) {
            break;
          }
          const tabActions = actionsForActiveTab(targetTab);
          if (!tabActions) {
            break;
          }
          if (action === 'addToNewChat') {
            void tabActions.addToNewChat(targetTab.filePath, false);
          } else {
            tabActions.addToChat(targetTab.filePath, false);
          }
          break;
        }
        case 'pin':
          groupsApi.pinTab(groupId, tabId);
          break;
        case 'unpin':
          groupsApi.unpinTab(groupId, tabId);
          break;
        case 'stick':
          // 钉住（stick = pin + 入钉住区，钉住区按插入顺序排列在 tab 栏最左）
          groupsApi.stickTab(groupId, tabId);
          break;
        case 'unstick':
          // 解除钉住（回普通区首，不解除 pin）
          groupsApi.unstickTab(groupId, tabId);
          break;
        case 'closeSelected': {
          // 多选批量关闭：走关闭链（脏确认 + 池清理 + 模型释放）
          const g = groupsApi.getGroup(groupId);
          const selection = groupsApi.getSelection(groupId);
          if (g && selection.length > 1) {
            closeTabsInGroupViaCloseChain(groupId, selection.filter((tid) => !(g.pinnedTabIds ?? []).includes(tid)));
          }
          break;
        }
        default:
          break;
      }
    },
    [editorGroupsApi, onCloseTabInGroup, openTabs, closeTabsInGroupViaCloseChain, isTabDirty, actionsForActiveTab, openEditorInNewWindow, mainRootAbs],
  );

  /** 各组面板内容变更：按 alternativeVersionId 与保存基线比较同步 dirty（模型即缓冲，不写草稿）；焦点组同步全局缓冲（保存/Agent 链路消费单值） */
  const onGroupEditorValueChange = useCallback(
    (groupId: string, tabId: string, value: string, isFocused: boolean) => {
      // info 脏标记（textFileEditorModel 语义）：当前缓冲版本号与最近保存基线比较；
      // info 撤销回保存点版本号自动回落 → 自动清脏；基线缺失（尚未登记）跳过脏同步
      const model = groupMonacoEditorsRef.current.get(groupId)?.getModel();
      const saved = tabSavedVersionRef.current.get(tabId);
      if (model && saved != null) {
        const isDirty = model.getAlternativeVersionId() !== saved;
        // info 仅脏态变化时广播扩展事件：每次按键转发会让扩展宿主空转
        if (tabDirtyNotifiedRef.current.get(tabId) !== isDirty) {
          tabDirtyNotifiedRef.current.set(tabId, isDirty);
          // info 广播官方 dirty 事件（扩展 onDidChangeTextDocument 脏标记数据源，按模型 uri 同口径）
          void notifyIdeDocumentDirtyChanged(model.uri.toString(), isDirty);
        }
        setOpenTabs((prev) => {
          let changed = false;
          const next = prev.map((t) => {
            if (t.id !== tabId) {
              return t;
            }
            if (t.dirty === isDirty && t.draft === undefined) {
              return t;
            }
            changed = true;
            // info 模型本体即未保存缓冲，不写草稿副本；dirty 仅由版本比较驱动
            return { ...t, dirty: isDirty, draft: undefined };
          });
          // info 无实际变化时返回原引用，避免每次按键触发根组件重渲染
          return changed ? next : prev;
        });
      }
      // info 写入外部缓冲 store：保存/计划执行读取最新值，但不触发根组件重渲染
      if (isFocused) {
        setEditorValue(value);
      }
    },
    [setOpenTabs, setEditorValue],
  );

  /** 各组面板 Monaco 挂载：登记组实例；焦点组走通用初始化并接管全局编辑器引用 */
  const onGroupMonacoMount = useCallback(
    (groupId: string) => (ed: MonacoEditorNS.IStandaloneCodeEditor, _monacoNs: typeof import('monaco-editor')) => {
      groupMonacoEditorsRef.current.set(groupId, ed);
      // info 初始保存基线：新模型版本号即干净态锚点（已有模型沿用当前版本，编辑起始点即基线）
      const mountedTabId = editorGroupsApi.getGroup(groupId)?.activeTabId ?? null;
      const mountedModel = ed.getModel();
      if (mountedTabId && mountedModel && !tabSavedVersionRef.current.has(mountedTabId)) {
        tabSavedVersionRef.current.set(mountedTabId, mountedModel.getAlternativeVersionId());
      }
      if (groupId === editorGroupsApi.activeGroupId) {
        // info 焦点组：通用挂载初始化（dispose/语言智能/重绑计数）+ 全局引用接管
        onMonacoMount(ed);
      } else {
        // info 非焦点组：仅需语言智能就绪（不抢占全局引用、不触发重绑计数）
        void import('../../../../../agent-chat/src/utils/monacoSetup').then((m) => m.ensureTsLanguageDefaults());
      }
    },
    [editorGroupsApi, onMonacoMount],
  );

  /** LSP 跳转落点打开（definition/import）：三参适配 openFileInTab，参考项目按归属 rootKey 打开 */
  const openFileAtLocation = useCallback(
    (rel: string, line: number, rootKey?: string) => {
      // 跨位置跳转前把当前位置写入导航历史（Alt+← 可回跳；拿不到光标时跳过不阻塞）
      pushCurrentPositionToNavHistory();
      void openFileInTab(
        rel,
        line,
        undefined,
        rootKey && rootKey !== MAIN_ROOT_KEY ? { rootKey } : undefined
      );
    },
    [openFileInTab, pushCurrentPositionToNavHistory]
  );

  // info 问题面板行跳转（Problems 侧栏 / 底部面板 / 辅助侧栏共用）
  const handleOpenProblem = useCallback(
    (rel: string, rootKey: string, line: number) => openFileAtLocation(rel, line, rootKey),
    [openFileAtLocation]
  );

  // info 辅助侧栏 Problems 容器 props 注入（问题数据与侧栏同域，行跳转复用 openFileAtLocation）
  installProblemsAuxPropsProvider(() => ({
    folders,
    workspace,
    onOpenMatchAtLine: handleOpenProblem,
  }));

  /** 面包屑 Alt+点击侧边组打开：活动组右侧新建组并以该组为目标落档 */
  const openFileAsideAtLocation = useCallback(
    (rel: string, line: number, rootKey?: string) => {
      // info 先建右组并激活，再显式指定 targetGroupId 打开（活动组 id 为渲染快照，不能依赖隐式落组）
      const targetGroupId = editorGroupsApi.addGroup(editorGroupsApi.activeGroupId, 'right', {});
      editorGroupsApi.activateGroup(targetGroupId);
      void openFileInTab(rel, line, undefined, {
        ...(rootKey && rootKey !== MAIN_ROOT_KEY ? { rootKey } : {}),
        targetGroupId,
      });
    },
    [editorGroupsApi, openFileInTab]
  );

  /** 面包屑符号列表缓存（键 = rootKey:rel；documentSymbol 拉取后按文件缓存） */
  const [breadcrumbSymbolsByPath, setBreadcrumbSymbolsByPath] = useState<
    Map<string, BreadcrumbSymbol[]>
  >(new Map());

  /** 活动文件变化后拉取符号列表（防抖 + 竞态丢弃；TS/JS 文件经 workspace:lsp:documentSymbol） */
  useEffect(() => {
    // 焦点 tab 与归属解析（无活动文件不查询）
    const group = editorGroupsApi.getGroup(editorGroupsApi.activeGroupId);
    const tabId = group?.activeTabId ?? null;
    const tab = tabId ? openTabs.find((tb) => tb.id === tabId) : null;
    const fp = tab?.filePath?.trim() ?? '';
    if (!fp || !tab) {
      return undefined;
    }
    const rootKey = tab.rootKey ?? '';
    const cacheKey = `${rootKey}:${fp}`;
    // 已有缓存：不重复拉取（文件内容变更场景靠编辑器保存链路失效，一期接受滞后）
    if (breadcrumbSymbolsByPath.has(cacheKey)) {
      return undefined;
    }
    const shellApi = window.yunaShell;
    if (!shellApi) {
      return undefined;
    }
    // 防抖 400ms（切 tab 快速掠过不打 RPC）
    const timer = window.setTimeout(() => {
      void shellApi
        .invoke(
          'workspace:lsp:documentSymbol',
          fp.replace(/\\/g, '/'),
          rootKey && rootKey !== MAIN_ROOT_KEY ? rootKey : ''
        )
        .then((raw) => {
          const resp = raw as { ok?: boolean; items?: BreadcrumbSymbol[] };
          const items = resp?.ok && Array.isArray(resp.items) ? resp.items : [];
          setBreadcrumbSymbolsByPath((prev) => {
            const next = new Map(prev);
            next.set(cacheKey, items);
            return next;
          });
        })
        .catch(() => {
          // 拉取失败缓存空列表（面包屑退化为无符号段）
          setBreadcrumbSymbolsByPath((prev) => {
            const next = new Map(prev);
            next.set(cacheKey, []);
            return next;
          });
        });
    }, 400);
    return () => {
      window.clearTimeout(timer);
    };
  }, [
    editorGroupsApi,
    openTabs,
    breadcrumbSymbolsByPath,
  ]);

  /** 面包屑符号定位（活动组编辑器揭示到目标行） */
  const onBreadcrumbSymbolReveal = useCallback(
    (line: number) => {
      const ed = monacoEditorRef.current;
      if (!ed) {
        return;
      }
      ed.revealLineInCenter(line);
      ed.setPosition({ lineNumber: line, column: 1 });
      ed.focus();
    },
    [monacoEditorRef],
  );

  /** 组内全部关闭（脏确认链路）：干净 tab 全关，脏 tab 仅首个触发确认（确认弹窗为单槽，多脏逐个处理防覆盖） */
  const closeAllInGroupViaCloseChain = useCallback(
    (groupId: string) => {
      const g = editorGroupsApi.getGroup(groupId);
      if (!g) {
        return;
      }
      // info VS Code closeAllEditors 语义：对已空分组执行「关闭全部」时直接移除该组
      // info（closeEmptyGroups 开启才移除；组数下限 1 由 removeGroup 兜底）
      if (g.tabIds.length === 0) {
        if (editorSettings?.closeEmptyGroups ?? true) {
          editorGroupsApi.removeGroup(groupId);
        }
        return;
      }
      closeTabsInGroupViaCloseChain(groupId, g.tabIds);
    },
    [editorGroupsApi, editorSettings, closeTabsInGroupViaCloseChain],
  );

  /**
   * 跨组关闭全部编辑器（Ctrl+K Ctrl+W）：逐组走关闭链后仅保留首组（组数下限 = 1）
   * 关闭链保证 tab 池与共享模型同步清空，全部关闭后编辑器区可回退到空态引导页
   */
  const onCloseAllGroupsEditors = useCallback(() => {
    for (const g of editorGroupsApi.groups) {
      closeTabsInGroupViaCloseChain(g.id, g.tabIds);
    }
    // info 叶序在关闭后可能变化（空组自动销毁），裁撤前重新读取
    for (const id of editorGridLayout.getAllLeafIds().slice(1)) {
      editorGroupsApi.removeGroup(id);
    }
  }, [editorGroupsApi, editorGridLayout, closeTabsInGroupViaCloseChain]);

  /** 标题栏「更多」菜单动作分发（diff 切换项走编辑器设置，组操作走分组服务） */
  const onTitleMenuAction = useCallback(
    (groupId: string, id: string) => {
      const group = editorGroupsApi.getGroup(groupId);
      switch (id) {
        case 'toggleDiffLayout':
          onChangeEditorSettings({ ...editorSettings, diffRenderSideBySide: !editorSettings.diffRenderSideBySide });
          break;
        case 'toggleShowMoves':
          onChangeEditorSettings({ ...editorSettings, diffShowMoves: !editorSettings.diffShowMoves });
          break;
        case 'toggleTrimWhitespace':
          onChangeEditorSettings({ ...editorSettings, diffIgnoreTrimWhitespace: !editorSettings.diffIgnoreTrimWhitespace });
          break;
        case 'toggleHideUnchanged':
          onChangeEditorSettings({ ...editorSettings, diffHideUnchangedRegions: !editorSettings.diffHideUnchangedRegions });
          break;
        case 'accessibleDiffViewer':
          getDiffEditorInstance(groupId)?.accessibleDiffViewerNext();
          break;
        case 'toggleBreadcrumbs':
          onChangeEditorSettings({ ...editorSettings, breadcrumbsEnabled: !editorSettings.breadcrumbsEnabled });
          break;
        case 'closeAll':
          closeAllInGroupViaCloseChain(groupId);
          break;
        case 'closeSaved': {
          // 关闭已保存：仅关闭干净 tab（脏与 pinned 保留）
          if (group) {
            closeTabsInGroupViaCloseChain(groupId, pickCloseSavedTargets(group, isTabDirty));
          }
          break;
        }
        case 'togglePreview':
          onChangeEditorSettings({ ...editorSettings, enablePreview: !editorSettings.enablePreview });
          break;
        case 'toggleLock':
          editorGroupsApi.toggleGroupLock(groupId);
          break;
        case 'configureEditors':
          openSettingsPage('editor');
          break;
        default:
          break;
      }
    },
    [editorGroupsApi, editorSettings, onChangeEditorSettings, openSettingsPage, closeAllInGroupViaCloseChain, closeTabsInGroupViaCloseChain, isTabDirty],
  );

  /** 各组标题动作栏渲染（标签条右侧：diff 导航/拆分/更多菜单） */
  const renderTitleActions = useCallback(
    (groupId: string): ReactNode => {
      const group = editorGroupsApi.getGroup(groupId);
      const tabId = group?.activeTabId ?? null;
      const tab = tabId ? openTabs.find((tb) => tb.id === tabId) : null;
      if (!tab) {
        return null;
      }
      const isActiveGroup = groupId === editorGroupsApi.activeGroupId;
      // info diff 态仅焦点组呈现（paneDiff 仅焦点组注入，与 EditorPane 渲染条件一致）
      const isDiffMode = isActiveGroup && activeEditorInlineDiff != null;
      // 普通态可打开更改：主项目 git 变更文件（参考项目 diff 键隔离，标题栏不做）
      const rel = normalizeWorkspaceRelPath(tab.filePath.trim());
      const canOpenChanges = !isDiffMode && tab.rootKey == null && gitChangedPaths.some((p) => workspaceRelPathsEqual(p, rel));
      // 「更多」菜单条目：diff 专属项 + 通用项（勾选态随编辑器设置/组状态）
      const diffEntries: EditorTitleMenuEntry[] = isDiffMode
        ? [
            {
              kind: 'item',
              id: 'toggleDiffLayout',
              label: editorSettings.diffRenderSideBySide
                ? t('editor.titleMenu.toggleInlineView')
                : t('editor.titleMenu.toggleSideBySideView'),
            },
            {
              kind: 'item',
              id: 'toggleShowMoves',
              label: t('editor.titleMenu.showMovedCodeBlocks'),
              checked: editorSettings.diffShowMoves,
            },
            {
              kind: 'item',
              id: 'toggleTrimWhitespace',
              label: t('editor.titleMenu.showWhitespaceDiffs'),
              checked: !editorSettings.diffIgnoreTrimWhitespace,
            },
            {
              kind: 'item',
              id: 'toggleHideUnchanged',
              label: t('editor.titleMenu.toggleCollapseUnchanged'),
              checked: editorSettings.diffHideUnchangedRegions,
            },
            {
              kind: 'item',
              id: 'accessibleDiffViewer',
              label: t('editor.titleMenu.accessibleDiffViewer'),
              keybinding: 'F7',
            },
            { kind: 'separator' },
          ]
        : [];
      const entries: EditorTitleMenuEntry[] = [
        ...diffEntries,
        {
          kind: 'item',
          id: 'toggleBreadcrumbs',
          label: t('editor.titleMenu.toggleBreadcrumbs'),
          checked: editorSettings.breadcrumbsEnabled,
        },
        { kind: 'item', id: 'showOpenedEditors', label: t('editor.titleMenu.showOpenedEditors') },
        { kind: 'separator' },
        { kind: 'item', id: 'closeAll', label: t('editor.titleMenu.closeAll'), keybinding: 'Ctrl+K W' },
        { kind: 'item', id: 'closeSaved', label: t('editor.titleMenu.closeSaved'), keybinding: 'Ctrl+K U' },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'togglePreview',
          label: t('editor.titleMenu.enablePreview'),
          checked: editorSettings.enablePreview,
        },
        { kind: 'separator' },
        { kind: 'item', id: 'toggleLock', label: t('editor.titleMenu.lockGroup'), checked: group?.locked === true },
        { kind: 'separator' },
        { kind: 'item', id: 'configureEditors', label: t('editor.titleMenu.configureEditors') },
      ];
      // 打开的编辑器列表（组内 tab，二级列表切换激活）
      const openedEditors = (group?.tabIds ?? [])
        .map((tid) => openTabs.find((tb) => tb.id === tid))
        .filter((tb): tb is EditorTab => tb != null)
        .map((tb) => ({
          id: tb.id,
          label: tb.displayName ?? (tb.filePath.split(/[\\/]/).pop() ?? tb.filePath),
          title: tb.filePath,
        }));
      return (
        <EditorTitleActions
          isDiffMode={isDiffMode}
          diffHasChanges={diffHasChangesByGroup[groupId] ?? false}
          canOpenChanges={canOpenChanges}
          moreEntries={entries}
          openedEditors={openedEditors}
          onOpenFile={() => openWorkingFileFromDiff(groupId)}
          onPrevChange={() => navigateGroupDiff(groupId, 'previous')}
          onNextChange={() => navigateGroupDiff(groupId, 'next')}
          onOpenChanges={() => {
            // info 非焦点组动作：先激活所在组，diff 打开链路按活动组落组
            editorGroupsApi.activateGroup(groupId);
            void onOpenScmDiff(tab.filePath.trim());
          }}
          onSplitRight={() => editorGroupsApi.addGroup(groupId, 'right', { copy: true })}
          onMenuAction={(id) => onTitleMenuAction(groupId, id)}
          onSelectOpenedEditor={(selTabId) => onSelectTabInGroup(groupId, selTabId)}
        />
      );
    },
    [
      t,
      editorGroupsApi,
      openTabs,
      activeEditorInlineDiff,
      editorSettings,
      diffHasChangesByGroup,
      gitChangedPaths,
      openWorkingFileFromDiff,
      navigateGroupDiff,
      onTitleMenuAction,
      onOpenScmDiff,
      onSelectTabInGroup,
    ],
  );

  /**
   * 编辑器区接收操作系统文件拖放（VS Code 资源投放语义）：
   * - 目录（含混合条目中的目录）→ 打开为工作区（此时不再逐个打开文件，交由工作区承载）
   * - 文件 → 原地打开进编辑器（工作区外文件走 ext 通道，不经导入复制，不产生副本；
   *   落在已打开工作区/参考根内的文件按普通/参考 tab 打开，避免同文件双 tab 共用同一模型）
   * zone 为落点命中分区：非 center 先按方向新建组承载（与编辑器拖放的分组语义一致）
   */
  const handleEditorDropExternalFiles = useCallback(
    (
      targetGroupId: string,
      zone: 'left' | 'right' | 'up' | 'down' | 'center',
      dropped: { files: File[]; directories: File[] }
    ) => {
      const firstDir = dropped.directories[0];
      if (firstDir) {
        const dirAbs = shell?.getPathForFile?.(firstDir) ?? null;
        if (dirAbs) {
          void openWorkspacePathForSurface(dirAbs);
        }
        return;
      }
      const absPaths = resolveExternalDropPaths(
        dropped.files.map((file) => ({ file, isDirectory: false })),
        (file) => shell?.getPathForFile?.(file) ?? null
      );
      if (absPaths.length === 0) {
        return;
      }
      // info 落点拆分：边缘命中先建同向组并激活（组焦点跟随新组）
      let openTargetId = targetGroupId;
      if (zone !== 'center') {
        openTargetId = editorGroupsApi.addGroup(targetGroupId, zone, {});
      }
      if (openTargetId !== editorGroupsApi.activeGroupId) {
        editorGroupsApi.activateGroup(openTargetId);
      }
      for (const abs of absPaths) {
        // info 归属优先：工作区内/参考根内文件按普通 tab 打开（同文件双 tab 会共用同一 Monaco 模型）
        if (openFileFromAbsPath(abs, openTargetId)) {
          continue;
        }
        void openFileInTab(abs, undefined, undefined, {
          rootKey: EXTERNAL_ROOT_KEY,
          targetGroupId: openTargetId,
        });
      }
    },
    [shell, openWorkspacePathForSurface, editorGroupsApi, openFileInTab, openFileFromAbsPath]
  );

  /** 编辑器区接收资源管理器/Open Editors 拖出投放接线 */
  const { handleEditorDropExplorerDragOut, handleEditorDropOpenEditorsDragOut } = useEditorDropExplorerWiring({
    editorGroupsApi,
    openFileInTab,
    openFileFromAbsPath,
  });

  /** 引导页（无工作区）拖入：同一投放链路，落点为当前活动组（空窗口拖入即打开编辑器） */
  const handleWelcomeExternalFilesDrop = useCallback(
    (dropped: { files: File[]; directories: File[] }) => {
      handleEditorDropExternalFiles(editorGroupsApi.activeGroupId, 'center', dropped);
    },
    [handleEditorDropExternalFiles, editorGroupsApi]
  );

  /** tab 交互设置（独立存键；设置卡写盘后经变更事件回读，保持 tab 栏即时生效） */
  const [tabInteractionSettings, setTabInteractionSettings] = useState<TabInteractionSettings>(loadTabInteractionSettings);
  useEffect(() => {
    /** 设置变更回读 */
    const reloadTabSettings = () => setTabInteractionSettings(loadTabInteractionSettings());
    window.addEventListener(TAB_INTERACTION_SETTINGS_CHANGED_EVENT, reloadTabSettings);
    return () => window.removeEventListener(TAB_INTERACTION_SETTINGS_CHANGED_EVENT, reloadTabSettings);
  }, []);

  /** 工作区问题（markers 同口径）：转为 tab 角标输入形态（severity 数值与 Monaco 诊断等级一致） */
  const workspaceProblemsState = useWorkspaceProblems(folders, workspace);
  const tabBadgeMarkers = useMemo<TabMarkerLike[]>(
    () =>
      workspaceProblemsState.problems.map((problem) => ({
        resource: { toString: () => problem.resource },
        severity: problem.severity === 'error' ? 8 : problem.severity === 'warning' ? 4 : 0,
      })),
    [workspaceProblemsState.problems],
  );

  /** 活动组 tab 顺序与活动 tab（滚轮/悬停切换数据源） */
  const activeGroupTabOrder = useMemo(() => {
    const activeGroup = editorGroupsApi.getGroup(editorGroupsApi.activeGroupId);
    return { tabIds: activeGroup?.tabIds ?? [], activeTabId: activeGroup?.activeTabId ?? null };
  }, [editorGroupsApi]);

  /** tab 单元交互 hook（滚轮节流/拖拽悬停 1.5s/Ctrl+Tab 状态机） */
  const tabInteractionsApi = useEditorTabInteractions({
    tabIds: activeGroupTabOrder.tabIds,
    activeTabId: activeGroupTabOrder.activeTabId,
    onActivateTab: (tabId) => onSelectTabInGroup(editorGroupsApi.activeGroupId, tabId),
    scrollToSwitchTabs: tabInteractionSettings.scrollToSwitchTabs,
  });

  /** Ctrl+Tab 按住预览态（keydown 循环 + Ctrl 松开确认；Esc 取消） */
  const quickSwitchHeldRef = useRef(false);
  useEffect(() => {
    /** keydown：Ctrl+Tab 进入/推进快速切换（Shift 反向） */
    const onQuickSwitchKeyDown = (e: KeyboardEvent): void => {
      // Esc 取消（仅预览态消费）
      if (quickSwitchHeldRef.current && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        quickSwitchHeldRef.current = false;
        tabInteractionsApi.cancelQuickSwitch();
        return;
      }
      if (!e.ctrlKey || e.key !== 'Tab') {
        return;
      }
      // 同一按键不再进入命令表直切通道
      e.preventDefault();
      e.stopPropagation();
      const activeGroup = editorGroupsApi.getGroup(editorGroupsApi.activeGroupId);
      const mruTabIds = activeGroup?.mru ?? [];
      if (!quickSwitchHeldRef.current) {
        if (mruTabIds.length === 0) {
          return;
        }
        quickSwitchHeldRef.current = true;
        tabInteractionsApi.beginQuickSwitch(mruTabIds);
        // 首次 Shift 反向：从 MRU 末位起（越过初始次位后回绕到末位）
        if (e.shiftKey) {
          tabInteractionsApi.navigateQuickSwitch(-1);
          tabInteractionsApi.navigateQuickSwitch(-1);
        }
        return;
      }
      tabInteractionsApi.navigateQuickSwitch(e.shiftKey ? -1 : 1);
    };
    /** keyup：Ctrl 释放确认当前项并激活 */
    const onQuickSwitchKeyUp = (e: KeyboardEvent): void => {
      if (e.key !== 'Control') {
        return;
      }
      if (!quickSwitchHeldRef.current) {
        return;
      }
      quickSwitchHeldRef.current = false;
      const acceptedTabId = tabInteractionsApi.commitQuickSwitch();
      if (acceptedTabId) {
        onSelectTabInGroup(editorGroupsApi.activeGroupId, acceptedTabId);
      }
    };
    window.addEventListener('keydown', onQuickSwitchKeyDown, true);
    window.addEventListener('keyup', onQuickSwitchKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onQuickSwitchKeyDown, true);
      window.removeEventListener('keyup', onQuickSwitchKeyUp, true);
    };
  }, [tabInteractionsApi, editorGroupsApi, onSelectTabInGroup]);

  /** 快速切换 overlay 列表项（MRU tab id → 展示记录） */
  const quickSwitchOverlayItems = useMemo<QuickSwitchItem[]>(() => {
    const items: QuickSwitchItem[] = [];
    for (const tabId of tabInteractionsApi.quickSwitchItems) {
      const tab = openTabs.find((t) => t.id === tabId);
      if (!tab) {
        continue;
      }
      items.push({
        id: tab.id,
        label: tab.filePath.split(/[\\/]/).pop() ?? tab.filePath,
        filePath: tab.filePath,
        dirty: tab.dirty === true,
        preview: tab.preview === true,
      });
    }
    return items;
  }, [tabInteractionsApi.quickSwitchItems, openTabs]);

  /** 扩展宿主装配：资源打开器（未打开资源 → IDE tab 链路）与批量编辑落盘 fs 通道 */
  useEffect(() => {
    if (!shell) {
      return;
    }
    const shellApi = shell;
    /** 资源串（file:// URL）转绝对文件路径（Windows 盘符前导斜杠剥离） */
    const resourceUriToAbsPath = (resourceUri: string): string | null => {
      try {
        const url = new URL(resourceUri);
        if (url.protocol !== 'file:') {
          return null;
        }
        let absPath = decodeURIComponent(url.pathname);
        if (/^\/[A-Za-z]:/.test(absPath)) {
          absPath = absPath.slice(1);
        }
        return absPath;
      } catch {
        return null;
      }
    };
    /** 绝对路径归属解析（工作区相对 + 根键；外部/越界返回 null） */
    const resolveWorkspaceRel = (absPath: string): { rel: string; rootKey: string } | null => {
      const target = resolveFileTarget(absPath, { folders, mainRootAbs: mainRootAbs() });
      if (!target.rel || target.rootKey === EXTERNAL_ROOT_KEY) {
        return null;
      }
      return { rel: target.rel, rootKey: target.rootKey };
    };
    installIdeEditorOpener({
      openResourceInIde: async (resourceUri) => {
        const absPath = resourceUriToAbsPath(resourceUri);
        if (!absPath) {
          return null;
        }
        // info 工作区内走相对路径打开链；工作区外按外部文件通道打开
        const rel = resolveWorkspaceRel(absPath);
        if (rel) {
          await openFileInTab(rel.rel, undefined, undefined, {
            ...(rel.rootKey !== MAIN_ROOT_KEY ? { rootKey: rel.rootKey } : {}),
          });
        } else {
          await openFileInTab(absPath, undefined, undefined, { rootKey: EXTERNAL_ROOT_KEY });
        }
        return null;
      },
    });
    installWorkspaceEditFsBridge({
      readFile: async (absPath) => {
        const rel = resolveWorkspaceRel(absPath);
        const r = (await shellApi.invoke('fs:readFile', rel ? rel.rel : absPath, {
          rootKey: rel ? rel.rootKey : EXTERNAL_ROOT_KEY,
        })) as { ok?: boolean; content?: string };
        return r?.ok && typeof r.content === 'string' ? r.content : null;
      },
      writeFile: async (absPath, content) => {
        const rel = resolveWorkspaceRel(absPath);
        const r = (await shellApi.invoke(
          'fs:writeFile',
          rel ? rel.rel : absPath,
          content,
          '',
          { rootKey: rel ? rel.rootKey : EXTERNAL_ROOT_KEY },
        )) as { ok?: boolean };
        return r?.ok === true;
      },
      createFile: async (absPath, content) => {
        const rel = resolveWorkspaceRel(absPath);
        if (!rel) {
          return false;
        }
        const r = (await shellApi.invoke('fs:createEntry', rel.rel, 'file', { rootKey: rel.rootKey })) as {
          ok?: boolean;
        };
        if (r?.ok !== true) {
          return false;
        }
        const w = (await shellApi.invoke('fs:writeFile', rel.rel, content, '', { rootKey: rel.rootKey })) as {
          ok?: boolean;
        };
        return w?.ok === true;
      },
      renameFile: async (oldAbsPath, newAbsPath) => {
        const from = resolveWorkspaceRel(oldAbsPath);
        const to = resolveWorkspaceRel(newAbsPath);
        // info 仅支持同根内移动：destDir + 新名（跨根/外部为当前通道能力边界）
        if (!from || !to || from.rootKey !== to.rootKey) {
          return false;
        }
        const slash = to.rel.lastIndexOf('/');
        const destDir = slash >= 0 ? to.rel.slice(0, slash) : '';
        const nextName = slash >= 0 ? to.rel.slice(slash + 1) : to.rel;
        const r = (await shellApi.invoke('fs:moveEntry', from.rel, destDir, nextName, {
          rootKey: to.rootKey,
        })) as { ok?: boolean };
        return r?.ok === true;
      },
      deleteFile: async (absPath) => {
        const rel = resolveWorkspaceRel(absPath);
        if (!rel) {
          return false;
        }
        const r = (await shellApi.invoke('fs:removeEntry', rel.rel, { rootKey: rel.rootKey })) as { ok?: boolean };
        return r?.ok === true;
      },
      exists: async (absPath) => {
        const rel = resolveWorkspaceRel(absPath);
        const r = (await shellApi.invoke('fs:stat', rel ? rel.rel : absPath, {
          rootKey: rel ? rel.rootKey : EXTERNAL_ROOT_KEY,
        })) as { ok?: boolean };
        return r?.ok === true;
      },
    });
    // info 文档保存桥写盘依赖：扩展 document.save() 落盘走 IDE fs 通道（与 WorkspaceEdit 落盘同口径）
    installIdeDocumentSaveWriter({
      writeFile: async (absPath, content) => {
        const rel = resolveWorkspaceRel(absPath);
        const r = (await shellApi.invoke(
          'fs:writeFile',
          rel ? rel.rel : absPath,
          content,
          '',
          { rootKey: rel ? rel.rootKey : EXTERNAL_ROOT_KEY },
        )) as { ok?: boolean };
        return r?.ok === true;
      },
    });
    // info Webview 资源解析：绝对路径转 file:// URL，已是 URL 的原样返回
    installIdeWebviewResourceResolver((uri) => {
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uri)) {
        return uri;
      }
      return `file:///${uri.replace(/\\/g, '/').replace(/^\//, '')}`;
    });
  }, [shell, folders, workspace, openFileInTab, mainRootAbs]);

  /** 扩展 Webview 面板登记表（panelId → 打开请求；渲染为合成 tab） */
  const [ideWebviewPanels, setIdeWebviewPanels] = useState<Record<string, IdeWebviewPanelOpenRequest>>({});
  /** 辅助侧栏容器版本号（扩展容器注册后重挂宿主以刷新容器列表） */
  const [auxContainerVersion, setAuxContainerVersion] = useState(0);
  /** Webview 面板合成 tab id 前缀 */
  const IDE_WEBVIEW_TAB_PREFIX = 'tab:webview-panel:';
  /** 底部面板视图 id 集合（视图服务联动范围） */
  const bottomPanelViewIds = useMemo(
    () => [IDE_VIEW_ID_PROBLEMS, IDE_VIEW_ID_OUTPUT, IDE_VIEW_ID_TERMINAL, IDE_VIEW_ID_DEBUG],
    [],
  );
  /** 当前可见的底部视图（宿主显隐上报维护） */
  const bottomVisibleViewRef = useRef<string | null>(null);

  // 底部视图显隐上报聚合（EditorBottomPanel → 视图服务 isViewVisible 数据源）
  useEffect(
    () =>
      onIdeViewVisibilityChanged((viewId, visible) => {
        if (!bottomPanelViewIds.includes(viewId)) {
          return;
        }
        if (visible) {
          bottomVisibleViewRef.current = viewId;
        } else if (bottomVisibleViewRef.current === viewId) {
          bottomVisibleViewRef.current = null;
        }
      }),
    [bottomPanelViewIds],
  );

  // 视图宿主回调注册：视图服务（扩展 openView/showChannel）→ IDE 底部面板显隐与 tab 切换
  useEffect(() => {
    registerIdeViewHostHandlers({
      isViewVisible: (viewId) => editorTerminalVisible && bottomVisibleViewRef.current === viewId,
      focusView: (viewId) => {
        if (!bottomPanelViewIds.includes(viewId)) {
          return;
        }
        setEditorTerminalVisible(true);
        requestIdeViewFocus(viewId);
      },
      closeView: (viewId) => {
        if (bottomPanelViewIds.includes(viewId)) {
          setEditorTerminalVisible(false);
        }
      },
    });
  }, [editorTerminalVisible, setEditorTerminalVisible, bottomPanelViewIds]);

  // 扩展 Webview 面板宿主：打开/关闭 → 合成 tab 与编辑器组联动
  useEffect(() => {
    installIdeWebviewPanelOpener({
      openPanelTab: (request) => {
        const tabId = `${IDE_WEBVIEW_TAB_PREFIX}${request.panelId}`;
        setIdeWebviewPanels((prev) => ({ ...prev, [request.panelId]: request }));
        setOpenTabs((prev) =>
          prev.some((tab) => tab.id === tabId)
            ? prev
            : [...prev, { id: tabId, filePath: request.title, dirty: false, readonly: true }],
        );
        editorGroupsApi.openEditorInGroup(editorGroupsApi.activeGroupId, tabId, {
          preview: request.preserveFocus === true,
        });
      },
      closePanelById: (panelId) => {
        const tabId = `${IDE_WEBVIEW_TAB_PREFIX}${panelId}`;
        for (const group of editorGroupsApi.groups) {
          if (group.tabIds.includes(tabId)) {
            editorGroupsApi.removeEditorFromGroup(group.id, tabId);
          }
        }
        setOpenTabs((prev) => prev.filter((tab) => tab.id !== tabId));
        setIdeWebviewPanels((prev) => {
          if (!(panelId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[panelId];
          return next;
        });
      },
    });
    return () => installIdeWebviewPanelOpener(null);
  }, [editorGroupsApi, setOpenTabs]);

  // 用户关闭 webview 合成 tab → 释放面板实例（幂等，服务侧再走 closePanelById）
  const webviewTabIdsRef = useRef<string[]>([]);
  useEffect(() => {
    const alive = new Set(openTabs.map((tab) => tab.id));
    const removedTabIds = webviewTabIdsRef.current.filter((tabId) => !alive.has(tabId));
    webviewTabIdsRef.current = openTabs
      .filter((tab) => tab.id.startsWith(IDE_WEBVIEW_TAB_PREFIX))
      .map((tab) => tab.id);
    if (removedTabIds.length === 0) {
      return;
    }
    for (const tabId of removedTabIds) {
      const panelId = tabId.slice(IDE_WEBVIEW_TAB_PREFIX.length);
      disposeIdeWebviewPanel(panelId);
      setIdeWebviewPanels((prev) => {
        if (!(panelId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[panelId];
        return next;
      });
    }
  }, [openTabs]);

  // 扩展 WebviewView 宿主：动态注册辅助侧栏容器承载
  useEffect(() => {
    registerIdeWebviewViewHost({
      mountWebviewView: (descriptor: IdeWebviewViewDescriptor) => {
        const containerId = `extension.webview.${descriptor.viewType}`;
        // 容器渲染组件（闭包捕获视图描述，标题/描述变更由视图内部订阅）
        const WebviewViewContainer = () => <WebviewViewHost descriptor={descriptor} />;
        registerAuxViewContainer({
          id: containerId,
          title: descriptor.title,
          // 扩展视图图标：主题化内联 SVG（浏览器/面板语义，随 currentColor 取色）
          icon: (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12.5v-9zM3.5 3a.5.5 0 0 0-.5.5v9c0 .28.22.5.5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-9zM5 5.5h6v1H5v-1zm0 2.5h6v1H5V8z" />
            </svg>
          ),
          render: WebviewViewContainer,
        });
        setAuxContainerVersion((version) => version + 1);
        // info 扩展视图仅登记容器，不自动弹出辅助侧栏（默认不展示；用户经活动栏 Move To 显式打开）
        return () => {
          removeAuxViewContainer(containerId);
          setAuxContainerVersion((version) => version + 1);
        };
      },
    });
    return () => registerIdeWebviewViewHost(null);
  }, []);

  // 扩展同步 CDP 调试钩子：仅开发环境挂载只读测试面（生产由模块内守卫跳过）
  useEffect(() => {
    installExtSyncDebugHooks({
      activateEditorLayout: () => setLayoutMode('editor'),
      getLayoutMode: () => layoutMode,
      openWorkspaceByPath: (path) => openWorkspaceByPathDirect(path),
      getWorkspaceRoot: () => workspace ?? '',
      setBottomPanelVisible: (visible) => setEditorTerminalVisible(visible),
      getBottomPanelVisible: () => editorTerminalVisible,
    });
  }, [
    setLayoutMode,
    layoutMode,
    openWorkspaceByPathDirect,
    workspace,
    setEditorTerminalVisible,
    editorTerminalVisible,
  ]);

  /** 编辑器分组网格装配节点（EditorPartGrid：GridView + 组视图 + 各组常驻编辑器面板） */
  const editorPartGrid = useMemo(
    () => (
      <>
        {/* info 外部磁盘变更提示条（活动 tab 脏态时展示；文件变更通知展示位） */}
        {externalChangeBar}
        {/* Ctrl+Tab 快速切换 overlay（按住 Ctrl 循环预览，松开确认） */}
        {tabInteractionsApi.quickSwitchVisible ? (
          <EditorQuickSwitcher
            items={quickSwitchOverlayItems}
            activeIndex={tabInteractionsApi.quickSwitchIndex}
            onPick={(tabId) => {
              tabInteractionsApi.cancelQuickSwitch();
              onSelectTabInGroup(editorGroupsApi.activeGroupId, tabId);
            }}
            onCancel={() => tabInteractionsApi.cancelQuickSwitch()}
          />
        ) : null}
        <EditorPartGrid
          t={t}
          grid={editorGridLayout}
          groupsApi={editorGroupsApi}
          openTabs={openTabs}
        renderGroupPane={(groupId) => {
          // info 每组常驻面板：显示该组活动 tab 的文件（同 path 跨组共享 model buffer，各组分头编辑互不干扰）
          const group = editorGroupsApi.getGroup(groupId);
          const tabId = group?.activeTabId ?? null;
          const tab = tabId ? openTabs.find((tb) => tb.id === tabId) : null;
          const fp = tab?.filePath?.trim() ?? '';
          if (!fp || !tabId || !tab) {
            return null;
          }
          // info 扩展 webview 面板 tab：渲染 iframe 承载组件而非文本编辑器
          if (tabId.startsWith(IDE_WEBVIEW_TAB_PREFIX)) {
            const panelId = tabId.slice(IDE_WEBVIEW_TAB_PREFIX.length);
            const panel = ideWebviewPanels[panelId];
            if (!panel) {
              return null;
            }
            return (
              <Suspense fallback={<div className="ref-editor-pane-boot" aria-busy="true" />}>
                <WebviewPanelHost webview={panel.webview} title={panel.title} />
              </Suspense>
            );
          }
          const isFocused = groupId === editorGroupsApi.activeGroupId;
          const mediaPreviewActive = isMediaPreviewActive(tab);
          // info 扩展服务 initialize 完成前不挂 Monaco 面板；媒体预览不依赖扩展，可直接显示
          if (!mediaPreviewActive && !editorMountAllowed) {
            // info 引导骨架屏：阶段进度文案 + 已等待时长（替换历史无信息空 div，
            // 消除冷启动数秒等待被感知为「页面卡死」的问题）
            return <EditorPaneBoot timeoutMs={EXT_HOST_BOOT_TIMEOUT_MS} />;
          }
          // info 面板模型标识与共享模型登记键同口径（modelUriForTab）：主项目按工作区拼接、
          // info 参考项目按其归属根、外部文件按其绝对路径，避免拼出指向不存在路径的 uri
          // info（那样会破坏内置 TS worker 跨文件解析与 LSP 桥的相对路径换算）
          const modelUrlStr = modelUriForTab(tab) ?? fp.replace(/\\/g, '/');
          const existingModel = getMonacoLiveModel(modelUrlStr);
          // info 内容未就绪不挂面板：无模型且无缓存时先读盘，防止空串作创建初值生成毒模型
          // info（模型建立后本链即按模型自持，缓存到达也无法再写入内容）；媒体预览不读文本
          if (!mediaPreviewActive && !existingModel && !tabFileContents.has(tabId)) {
            loadTabContent(tabId, fp, tab.rootKey, { asText: tab.mediaAsText === true });
            return null;
          }
          // info 内容真相源（共享模型语义）：模型已存在时 value 传 undefined，
          // info 缓冲由模型自持（空串/旧值推送会整段替换清空跨组共享模型）；模型缺失时以缓存作创建初值
          const paneDiff = isFocused ? activeEditorInlineDiff : null;
          const paneValue = existingModel
            ? // info DiffEditor 的 modified 侧不可为 undefined（库会按空串整段替换清空模型）：
              // info diff 打开瞬间物化模型快照传入（diff 只读展示，不会反写模型）
              paneDiff
              ? existingModel.getValue()
              : undefined
            : tabFileContents.get(tabId) ?? '';
          return (
            <Suspense fallback={<div className="ref-editor-pane-boot" aria-busy="true" />}>
            <EditorPane
              key={groupId}
              t={t}
              groupId={groupId}
              activeTabId={tabId}
              filePath={fp}
              breadcrumbSymbols={isFocused ? breadcrumbSymbolsByPath.get(`${tab.rootKey ?? ''}:${fp}`) : undefined}
              markdownPaneMode={isFocused ? markdownPaneMode : null}
              setMarkdownPaneMode={setMarkdownPaneMode}
              onLoadFile={onLoadFile}
              showPlanFileEditorChrome={isFocused ? showPlanFileEditorChrome : false}
              editorPlanFileIsBuilt={isFocused ? editorPlanFileIsBuilt : false}
              onExecutePlanFromEditor={onExecutePlanFromEditor}
              // info 预览正文只在预览态成形时从模型读取一次（预览态不接收打字），避免打字触发根组件重渲染
              markdownPreviewContent={
                isFocused && markdownPaneMode === 'preview'
                  ? stripPlanFrontmatterForPreview(fp, resolveGroupModel(tabId)?.getValue() ?? getEditorValue())
                  : ''
              }
              activeEditorInlineDiff={isFocused ? activeEditorInlineDiff : null}
              monacoChromeTheme={monacoChromeTheme}
              monacoOriginalDocumentPath={isFocused ? monacoOriginalDocumentPath : ''}
              monacoDocumentPath={modelUrlStr}
              editorValue={paneValue}
              onEditorValueChange={(value) => onGroupEditorValueChange(groupId, tabId, value, isFocused)}
              onBreadcrumbSymbolClick={onBreadcrumbSymbolReveal}
              onMonacoMount={onGroupMonacoMount(groupId)}
              onMonacoDiffMount={onMonacoDiffMount}
              editorSettings={editorSettings}
              modelPickerItems={isFocused ? modelPickerItems : []}
              editorPlanBuildModelId={isFocused ? editorPlanBuildModelId : ''}
              setEditorPlanBuildModelId={setEditorPlanBuildModelId}
              awaitingReply={isFocused ? awaitingReply : false}
              workspaceRoot={workspace}
              folders={folders}
              tabRootKey={tab.rootKey ?? ''}
              tabReadonly={tab.readonly === true}
              tabDirty={tab.dirty === true}
              onOpenFileAtLocation={openFileAtLocation}
              onOpenFileAside={openFileAsideAtLocation}
              onAddSelectionToChat={(rel, lineRange, rootKey) => {
                // info 编辑器选区添加：与资源管理器右键共用共享插入实现（光标感知，无光标回落末尾）
                insertComposerFileReference(
                  { composerRichBottomRef, composerRichHeroRef, setComposerSegments },
                  rel,
                  { lineRange, ...(rootKey && rootKey !== MAIN_ROOT_KEY ? { rootKey } : {}) },
                );
              }}
              editorLocked={!isFocused}
              // info 工具栏行所有组常驻渲染（面包屑+动作按钮占位）：切焦点行高稳定零闪烁，
              // info 非焦点组按钮禁用（editorLocked 联动），每组面包屑行均常驻
              showToolbar
              lspGetEditor={() => monacoEditorRef.current}
              breadcrumbsEnabled={editorSettings.breadcrumbsEnabled}
              onDiffHasChanges={onGroupDiffHasChanges}
              pendingReveal={tab.pendingReveal}
              onConsumeReveal={onConsumeTabReveal}
              mediaAsText={tab.mediaAsText === true}
              mediaReloadVersion={mediaReloadVersions[tabId] ?? 0}
              onToggleMediaAsText={isSvgPreviewPath(fp) ? () => toggleTabMediaAsText(tabId) : undefined}
            />
            </Suspense>
          );
        }}
        singletonOverlay={editorSingletonOverlay}
        onSelectTab={onSelectTabInGroup}
        onCloseTab={onCloseTabInGroup}
        onCloseEmptyGroup={(groupId) => editorGroupsApi.removeGroup(groupId)}
        onContextAction={onTabContextAction}
        onDropIntoGroup={onTabDropAction}
        onDropExternalFiles={handleEditorDropExternalFiles}
        onDropExplorerDragOut={handleEditorDropExplorerDragOut}
        // info Open Editors 行拖出到编辑器区：与树拖出同一开档通道（组内落点）
        onDropOpenEditorsDragOut={handleEditorDropOpenEditorsDragOut}
        renderTitleActions={renderTitleActions}
        onEmptyGroupAction={(groupId, action) => {
          if (action === 'closeGroup') {
            editorGroupsApi.removeGroup(groupId);
            return;
          }
          const dir = action === 'splitUp' ? 'up' : action === 'splitDown' ? 'down' : action === 'splitLeft' ? 'left' : 'right';
          editorGroupsApi.addGroup(groupId, dir, {});
        }}
        sideBySideDirection={editorSettings?.openSideBySideDirection ?? 'right'}
        onActivateGroup={activateGroupInWorkspace}
        showTabs={editorSettings?.showTabs ?? 'multiple'}
        highlightModifiedTabs={editorSettings?.highlightModifiedTabs ?? false}
        tabSizing={editorSettings?.tabSizing ?? 'fit'}
        pinnedTabSizing={editorSettings?.pinnedTabSizing ?? 'normal'}
        tabSizingFixedMinWidth={editorSettings?.tabSizingFixedMinWidth ?? 50}
        tabSizingFixedMaxWidth={editorSettings?.tabSizingFixedMaxWidth ?? 160}
        onToggleSelection={editorGroupsApi.toggleSelection}
        onRangeSelection={(groupId, tabId) => editorGroupsApi.rangeSelection(groupId, tabId)}
        onMouseUpClearSelection={(groupId) => {
          const g = editorGroupsApi.getGroup(groupId);
          if (g && (g.selectedTabIds ?? []).length > 1) {
            editorGroupsApi.clearSelection(groupId);
          }
        }}
        // info tab 单元交互装配：双击 pin / Alt 悬停 Close Others / 序号与换行设置 / 角标 markers /
        // info 滚轮与拖拽悬停切换 / 标签栏空白双击新建与右键菜单
        tabInteractions={{
          onDoubleClickTab: (groupId, tabId, isPinned) => {
            if (!isPinned) {
              editorGroupsApi.pinTab(groupId, tabId);
            }
          },
          onCloseOthers: (groupId, tabId) => {
            const g = editorGroupsApi.getGroup(groupId);
            if (g) {
              closeTabsInGroupViaCloseChain(groupId, pickCloseOthersTargets(g, tabId));
            }
          },
          showTabIndex: tabInteractionSettings.showTabIndex,
          wrapTabs: tabInteractionSettings.wrapTabs,
          resolveTabModelUri: (tab) => modelUriForTab(tab),
          markers: tabBadgeMarkers,
          onWheelSwitch: (direction, shiftKey) =>
            tabInteractionsApi.handleWheel({
              deltaX: 0,
              deltaY: direction,
              shiftKey,
              preventDefault: () => undefined,
            }),
          notifyDragHover: tabInteractionsApi.notifyDragHover,
          onDragHoverActivate: tabInteractionsApi.notifyDragHover,
          onBlankDoubleClick: () => {
            // info 标签栏空白双击：新建文件（工作区就绪时才可用，落点为打开链路默认组）
            if (workspace) {
              void fileMenuNewFile();
            }
          },
        }}
      />
      </>
    ),
    [
      externalChangeBar,
      t,
      editorGridLayout,
      editorGroupsApi,
      openTabs,
      markdownPaneMode,
      setMarkdownPaneMode,
      // info 预览正文/文件插入按需读取模型与缓冲：加入依赖避免命中过期快照
      resolveGroupModel,
      getEditorValue,
      setComposerSegments,
      onLoadFile,
      showPlanFileEditorChrome,
      editorPlanFileIsBuilt,
      onExecutePlanFromEditor,
      activeEditorInlineDiff,
      monacoChromeTheme,
      monacoOriginalDocumentPath,
      onMonacoDiffMount,
      editorSettings,
      modelPickerItems,
      editorPlanBuildModelId,
      setEditorPlanBuildModelId,
      awaitingReply,
      workspace,
      folders,
      openFileAtLocation,
      openFileAsideAtLocation,
      editorSingletonOverlay,
      onSelectTabInGroup,
      onCloseTabInGroup,
      activateGroupInWorkspace,
      tabFileContents,
      loadTabContent,
      mediaReloadVersions,
      toggleTabMediaAsText,
      editorMountAllowed,
      onGroupEditorValueChange,
      onGroupMonacoMount,
      monacoEditorRef,
      onTabContextAction,
      onTabDropAction,
      onGroupDiffHasChanges,
      renderTitleActions,
      handleEditorDropExternalFiles,
      handleEditorDropExplorerDragOut,
      handleEditorDropOpenEditorsDragOut,
      modelUriForTab,
      onConsumeTabReveal,
      breadcrumbSymbolsByPath,
      onBreadcrumbSymbolReveal,
      // info tab 单元交互装配依赖（设置/角标/滚轮切换/空白双击新建/快速切换 overlay）
      tabInteractionSettings,
      tabBadgeMarkers,
      tabInteractionsApi,
      closeTabsInGroupViaCloseChain,
      quickSwitchOverlayItems,
      fileMenuNewFile,
      // info 扩展 webview 面板 tab 渲染依赖
      ideWebviewPanels,
    ],
  );

  /** 组内标签导航（direction 相对 / index 绝对 / move 组内换位；走 onSelectTab 激活链路） */
  const onTabNavigate = useCallback(
    (opts: { direction?: 1 | -1; index?: number; move?: 1 | -1 }) => {
      const group = editorGroupsApi.getGroup(editorGroupsApi.activeGroupId);
      if (!group || group.tabIds.length === 0) return;
      const cur = group.activeTabId ? group.tabIds.indexOf(group.activeTabId) : -1;
      if (opts.index != null) {
        const target = group.tabIds[opts.index];
        if (target) onSelectTabInGroup(group.id, target);
        return;
      }
      if (opts.move != null) {
        // 组内换位：把活动 tab 移到相邻位
        if (cur >= 0) {
          const to = Math.max(0, Math.min(group.tabIds.length - 1, cur + opts.move));
          editorGroupsApi.reorderTabInGroup(group.id, group.tabIds[cur], to);
        }
        return;
      }
      if (opts.direction != null) {
        const next = (cur + opts.direction + group.tabIds.length) % group.tabIds.length;
        onSelectTabInGroup(group.id, group.tabIds[next]);
      }
    },
    [editorGroupsApi, onSelectTabInGroup],
  );

  // 编辑器分组键位（Ctrl+\ 拆分 / Ctrl+1..8 聚焦 / Ctrl+PageUp/Down 标签导航 / Alt+1..9 按位打开）
  useEditorKeybindings({
    grid: editorGridLayout,
    groupsApi: editorGroupsApi,
    openSideBySideDirection: editorSettings?.openSideBySideDirection ?? 'right',
    splitSizing: editorSettings?.splitSizing,
    onTabNavigate,
    onCloseActiveEditor: () => {
      if (activeTabId) onCloseTab(activeTabId);
    },
    onReopenClosedEditor: () => {
      reopenClosedEditor();
    },
    // diff 导航与可访问差异查看器（Alt+F5 / Alt+Shift+F5 / F7 / Shift+F7；路由到活动组 diff 实例）
    onDiffNavigate: (target) => {
      navigateGroupDiff(editorGroupsApi.activeGroupId, target);
    },
    onAccessibleDiffViewer: (next) => {
      const instance = getDiffEditorInstance(editorGroupsApi.activeGroupId);
      if (next) {
        instance?.accessibleDiffViewerNext();
      } else {
        instance?.accessibleDiffViewerPrev();
      }
    },
    // 关闭活动组未修改编辑器（Ctrl+K U，走既有关闭链路保留池同步）
    onCloseUnmodifiedEditors: () => {
      const group = editorGroupsApi.getGroup(editorGroupsApi.activeGroupId);
      if (!group) return;
      closeTabsInGroupViaCloseChain(group.id, pickCloseUnmodifiedTargets(group, isTabDirty));
    },
    // 关闭活动组全部编辑器（Ctrl+K W；跨组版本 Ctrl+K Ctrl+W 保留原键位语义）
    onCloseAllEditorsInActiveGroup: () => {
      closeAllInGroupViaCloseChain(editorGroupsApi.activeGroupId);
    },
    // 跨组关闭全部编辑器（Ctrl+K Ctrl+W；走关闭链保留池同步，避免池残留挡住空态引导）
    onCloseAllGroupsEditors: () => {
      onCloseAllGroupsEditors();
    },
    // 最近使用标签切换（Ctrl+Tab 正向 / Ctrl+Shift+Tab 反向；走 MRU 游标 + 组感知激活）
    onOpenRecentTab,
    // 导航历史回退/前进（Alt+← / Alt+→；消费导航栈 + openFileInTab 落定）
    onNavHistory,
  });

  /**
   * 编辑器区是否已无任何编辑器（空态引导判定）
   * 按组持有的 tab 总数判定而非 tab 池长度：池是渲染数据源之外的记录，残留时不应遮挡引导页
   */
  const editorGroupsAllEmpty = useMemo(
    () => isEditorGroupsAllEmpty(editorGroupsApi.groups),
    [editorGroupsApi.groups],
  );

  /** 空态覆盖：所有组均无编辑器且无单例视图时显示打开工作区引导 */
  const editorEmptyOverlay = useMemo(() => {
    if (!editorGroupsAllEmpty || editorSingletonOverlay != null) {
      return null;
    }
    return <EditorEmptyStateOverlay t={t} openWorkspacePicker={() => setWorkspacePickerOpen(true)} />;
  }, [editorGroupsAllEmpty, editorSingletonOverlay, t, setWorkspacePickerOpen]);

  const editorMainPanelProps = useEditorMainPanelProps({
    t,
    editorPartGrid,
    emptyStateOverlay: editorEmptyOverlay,
    editorTerminalVisible,
    beginResizeEditorTerminal,
    editorTerminalHeightPx,
    editorTerminalSessions,
    activeEditorTerminalId,
    setActiveEditorTerminalId,
    closeEditorTerminalSession,
    closeEditorTerminalPanel,
    onEditorTerminalSessionExit,
    setWorkspacePickerOpen,
    appendEditorTerminal: appendEditorTerminalSmart,
    onNewMiseTerminal: () => appendEditorTerminalSmart({ mise: true }),
    teamSession,
    selectedTeamTaskId: teamSession?.selectedTaskId ?? null,
    onSelectTeamTask,
    workspaceRoot: workspace,
    revertedPaths: revertedFiles,
    revertedChangeKeys,
    // info 底部 Problems 面板数据源与行跳转（与侧栏同域）
    folders,
    workspace,
    onOpenProblem: handleOpenProblem,
  });

  /** 编辑器布局右缘辅助侧栏（隐藏时组件返回 null，网格 auto 列自动收窄为 0；容器变更后重挂刷新列表） */
  const auxBarElement = useMemo(
    () => (layoutMode === 'editor' ? <AuxBarHost key={auxContainerVersion} t={t} /> : null),
    [layoutMode, t, auxContainerVersion],
  );

  /** Open Editors 接线（分组映射 + 行/组级动作） */
  const {
    onActivateOpenEditor,
    onCloseOpenEditor,
    onCloseAllOpenEditors,
    onReorderOpenEditors,
    openEditorGroups,
    onSaveOpenEditorGroup,
    savingOpenEditorGroupId,
    onCloseOpenEditorGroup,
    closingOpenEditorGroupId,
    onUnpinOpenEditor,
    onDropOpenEditorsExternal,
  } = useOpenEditorsWiring({
    editorGroupsApi,
    openTabs,
    t,
    onSelectTabInGroup,
    onCloseTabInGroup,
    closeTabsInGroupViaCloseChain,
    onSaveAllOpenEditors,
    handleEditorDropExplorerDragOut,
  });

  /** 资源管理器树句柄、命令注册与树策略回调接线 */
  const {
    explorerTreeRef,
    focusEditor: focusEditorAfterOpen,
    onToggleEditorGroupLayout,
    onDontAskExplorerDelete,
    isReadonlyRel: isExplorerReadonlyRel,
  } = useExplorerCommandsWiring({
    workspace,
    openTabs,
    activeTabId,
    folders,
    explorerAutoRevealExclude: editorSettings?.explorerAutoRevealExclude,
    t,
    actionsForActiveTab,
    refreshGit,
    setLayoutMode,
    setLeftSidebarOpen,
    setEditorLeftSidebarView,
    setExplorerRevealRequest,
    editorGroupsApi,
    groupMonacoEditorsRef,
    monacoEditorRef,
    editorSettings,
    onChangeEditorSettings,
    referencesEditable: mergedAgentCustomization.referencesEditable,
  });

  /** 编辑器左侧栏 props 组装 */
  const editorLeftSidebarProps = useEditorSidebarProps({
    shell, workspace, ipcOk, editorLeftSidebarView, setEditorLeftSidebarView,
    onToggleSidebarCollapsed: toggleSidebarVisibility,
    editorExplorerCollapsed, toggleEditorExplorerCollapsed,
    editorSidebarRevealTarget: effectiveExplorerRevealTarget, editorExplorerScrollRef,
    workspaceExplorerActions, referenceActionDeps,
    explorerClipboard, setExplorerClipboard, explorerFindScope, setExplorerFindScope,
    searchSeedQuery, onSearchSeedConsumed,
    openTabs, replaceInActiveBuffer, onOpenMatchAtLine, onAfterContentReplace, onAddCursorsAtMatches,
    showTransientToast, rootNameOf, fileMenuNewFile, revealWorkspaceInOs,
    onExplorerOpenFile, setWorkspacePickerOpen, openSettingsPage, folders,
    referenceActionBusy, onAddReferenceFolder, onRemoveReferenceFolder, reorderReferences,
    onExplorerReferenceOpenFile, referencePathStatus, refreshReferenceStatus,
    referencesEditable: mergedAgentCustomization.referencesEditable, gitPaneProps: scmPaneBridge,
    editorSettings, activeTabId,
    onActivateOpenEditor, onCloseOpenEditor, onCloseAllOpenEditors, onSaveAllOpenEditors,
    savingOpenEditors: saveAllInProgress || saveInProgress, onReorderOpenEditors,
    openEditorGroups, onSaveOpenEditorGroup,
    savingGroupId: savingOpenEditorGroupId, closingGroupId: closingOpenEditorGroupId,
    onCloseOpenEditorGroup, onUnpinOpenEditor, onDropOpenEditorsExternal,
    isReadonlyRel: isExplorerReadonlyRel, onToggleEditorGroupLayout,
    explorerTreeRef, onDontAskExplorerDelete, focusEditor: focusEditorAfterOpen,
  });

  /** 中心主区（agent 会话列 or 编辑器面板） */
  const shellWorkspaceCenterMain = useMemo(() => {
    if (layoutMode === 'agent') {
      return (
        <AgentAgentCenterColumn
          t={t}
          hasConversation={hasConversation}
          workspace={workspace}
          workspaceBasename={workspaceBasename}
          currentThreadTitle={currentThreadTitle}
          onPlanNewIdea={onPlanNewIdea}
          hasAgentPlanSidebarContent={hasAgentPlanSidebarContent}
          agentRightSidebarOpen={agentRightSidebarOpen}
          agentRightSidebarView={agentRightSidebarView}
          toggleAgentRightSidebarView={toggleAgentRightSidebarView}
          activePluginTabId={agentRightSidebarView === 'plugin-tab' ? pluginTabPluginId : null}
          onSelectPluginTab={onSelectPluginTab}
          onOpenWorkspaceFolder={revealWorkspaceInOs}
          onOpenBrowserWindow={() => {
            void shell?.invoke('browser:openWindow').catch(() => {
              /* ignore */
            });
          }}
          onLaunchWorkspaceWithTool={(tool) => {
            void launchWorkspaceWithTool(tool);
          }}
          chatPanelProps={agentChatPanelProps}
        />
      );
    }
    return (
      <Suspense
        fallback={
          <main
            className="ref-center ref-center--editor-workspace ref-center--editor-shell"
            aria-label={t('app.editorWorkspaceMainAria')}
            aria-busy="true"
          >
            <div className="ref-editor-center-split" />
          </main>
        }
      >
        <DevProfiler id="EditorMainPanel">
          <EditorMainPanel {...editorMainPanelProps} />
        </DevProfiler>
      </Suspense>
    );
  }, [
    layoutMode,
    t,
    hasConversation,
    currentThreadTitle,
    workspace,
    workspaceBasename,
    onPlanNewIdea,
    revealWorkspaceInOs,
    hasAgentPlanSidebarContent,
    agentRightSidebarOpen,
    agentRightSidebarView,
    toggleAgentRightSidebarView,
    pluginTabPluginId,
    onSelectPluginTab,
    shell,
    launchWorkspaceWithTool,
    agentChatPanelProps,
    editorMainPanelProps,
  ]);

  /** 左栏组 props（agent 左侧栏 or 编辑器侧栏） */
  const shellLeftRailGroupProps = useMemo(
    (): ShellLeftRailGroupProps => ({
      layoutMode,
      leftSidebarOpen,
      t,
      beginResizeLeft,
      resetRailWidths,
      agentLeftSidebarProps,
      editorLeftSidebarProps,
    }),
    [
      layoutMode,
      leftSidebarOpen,
      t,
      beginResizeLeft,
      resetRailWidths,
      agentLeftSidebarProps,
      editorLeftSidebarProps,
    ],
  );

  /** 中右组 props（中心主区 + 右侧栏 + 历史抽屉） */
  const shellCenterRightGroupProps = useMemo(
    (): ShellCenterRightGroupProps => ({
      layoutMode,
      agentRightSidebarOpen,
      t,
      centerMain: shellWorkspaceCenterMain,
      hasConversation,
      onPlanNewIdea,
      agentChatPanelProps,
      agentRightSidebarProps,
      beginResizeRight,
      resetRailWidths,
      threadsChrono,
      currentId,
      onSelectThread,
      editorThreadHistoryOpen,
      setEditorThreadHistoryOpen,
      editorChatMoreOpen,
      setEditorChatMoreOpen,
      editorHistoryMenuRef,
      editorMoreMenuRef,
      threadSearch,
      setThreadSearch,
      todayThreads,
      earlierThreads,
      renderThreadItem,
      setComposerModePersist,
      onNewThread,
      openEditorTerminal: openEditorTerminalPanel,
      openAsyncJobsDrawer,
      handleCloseEditorChatMore,
      handleOpenSettingsGeneral,
    }),
    [
      layoutMode,
      agentRightSidebarOpen,
      t,
      shellWorkspaceCenterMain,
      hasConversation,
      onPlanNewIdea,
      agentChatPanelProps,
      agentRightSidebarProps,
      beginResizeRight,
      resetRailWidths,
      threadsChrono,
      currentId,
      onSelectThread,
      editorThreadHistoryOpen,
      setEditorThreadHistoryOpen,
      editorChatMoreOpen,
      setEditorChatMoreOpen,
      editorHistoryMenuRef,
      editorMoreMenuRef,
      threadSearch,
      setThreadSearch,
      todayThreads,
      earlierThreads,
      renderThreadItem,
      setComposerModePersist,
      onNewThread,
      openEditorTerminalPanel,
      openAsyncJobsDrawer,
      handleCloseEditorChatMore,
      handleOpenSettingsGeneral,
    ],
  );

  /** 终端选区「添加到对话」：快照落盘为工作区文件后插入文件引用（与资源管理器右键同落位） */
  const insertTerminalSnapshot = useCallback(
    async (snapshot: TerminalSelectionSnapshot): Promise<void> => {
      if (!shell || !workspace) {
        return;
      }
      // info 快照落盘到工作区 .yuna/terminal-snapshots（.yuna 不进 git，且主进程注入沙箱可达）
      const relPath = buildTerminalSnapshotRelPath(Date.now(), Math.random().toString(36).slice(2, 8));
      const content = buildTerminalSnapshotContent(snapshot);
      const res = (await shell.invoke('fs:writeFile', relPath, content, 'utf8')) as {
        ok?: boolean;
        error?: string;
      };
      if (!res?.ok) {
        showTransientToast(false, res?.error ?? t('app.terminalSnapshotFailed'));
        return;
      }
      // info 插入位置与资源管理器右键/编辑器选区共用共享实现（光标感知，无光标回落末尾）
      insertComposerFileReference(
        { composerRichBottomRef, composerRichHeroRef, setComposerSegments },
        relPath,
        { label: t('app.terminalSnapshotChip', { lines: String(snapshot.lineCount) }) },
      );
    },
    [
      shell,
      workspace,
      showTransientToast,
      t,
      composerRichBottomRef,
      composerRichHeroRef,
      setComposerSegments,
    ],
  );

  /** Composer 动作集合（发送/中止/新建/打开文件/输入历史浏览/终端快照） */
  const composerActions = useMemo(
    () => ({
      onSend: composerInvokeSend,
      onSendText: composerInvokeSendText,
      onSendSegments: composerInvokeSendSegments,
      onAbort,
      onNewThread: composerInvokeNewThread,
      onExplorerOpenFile: composerExplorerOpenRel,
      onComposerHistory: composerInputHistory.browse,
      isBrowsingComposerHistory: composerInputHistory.isBrowsing,
      insertTerminalSnapshot,
    }),
    [
      composerInvokeSend,
      composerInvokeSendText,
      composerInvokeSendSegments,
      onAbort,
      composerInvokeNewThread,
      composerExplorerOpenRel,
      composerInputHistory,
      insertTerminalSnapshot,
    ],
  );

  // 开发环境下追踪切换后的渲染情况
  const appRenderCountRef = useRef(0);
  const lastThreadIdRef = useRef<string | null>(null);
  const threadSwitchTimeRef = useRef<number>(0);
  const appRenderStartRef = useRef<number>(0);
  if (import.meta.env.DEV && currentId !== lastThreadIdRef.current) {
    appRenderCountRef.current = 0;
    lastThreadIdRef.current = currentId;
    threadSwitchTimeRef.current = Date.now();
    debugLog(
      `[perf] ===== Thread changed to ${currentId}, starting render counter =====`,
    );
  }
  if (import.meta.env.DEV) {
    appRenderStartRef.current = performance.now();
    appRenderCountRef.current += 1;
    const elapsed = Date.now() - threadSwitchTimeRef.current;
    if (
      appRenderCountRef.current <= 5 ||
      appRenderCountRef.current % 10 === 0
    ) {
      debugLog(
        `[perf] App render #${appRenderCountRef.current} at +${elapsed}ms for currentId=${currentId ?? 'null'} msgsThread=${messagesThreadId ?? 'null'}`,
      );
    }
  }

  // 渲染完成后记录耗时并追踪触发源（必须无条件调用 hook，仅在 DEV 内记录）
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    const renderTime = performance.now() - appRenderStartRef.current;
    if (renderTime > 10) {
      const triggers = [];
      if (messagesThreadId) triggers.push(`thread=${messagesThreadId}`);
      if (messages.length > 0) triggers.push(`msgs=${messages.length}`);
      if (awaitingReply) triggers.push('awaiting');
      debugLog(
        `[perf] App render completed in ${renderTime.toFixed(1)}ms, count=${appRenderCountRef.current}, triggers: ${triggers.join(', ') || 'none'}`,
      );
    }
  });

  /** 设置页 props 集合 */
  const shellSettingsPageProps = useMemo(
    (): SettingsPageProps => ({
      initialNav: settingsInitialNav,
      threadId: currentId,
      threadTitle: currentThreadTitle,
      workspaceRoot: workspace,
      onClose: () => void closeSettingsPage(),
      isPersistingSettings,
      defaultModel,
      modelProviders,
      modelEntries,
      providerIdentity,
      providerIdentityOverrides,
      providerProxyOverrides,
      globalProxy,
      downloadProxy,
      providerPolicies,
      onChangeProviderIdentityOverride,
      onChangeProviderProxyOverride,
      onChangeProviderPolicies,
      onChangeModelProviders,
      onChangeModelEntries,
      onChangeProviderIdentity,
      onChangeGlobalProxy,
      onChangeDownloadProxy,
      onPickDefaultModel: (id) => void onPickDefaultModel(id),
      agentCustomization: mergedAgentCustomization,
      onChangeAgentCustomization: onChangeMergedAgentCustomization,
      teamSettings,
      onChangeTeamSettings,
      roleModelSettings,
      onChangeRoleModelSettings,
      botIntegrations,
      onChangeBotIntegrations,
      capabilitySettings,
      onChangeCapabilitySettings: setCapabilitySettings,
      startupWindowPreference,
      onChangeStartupWindowPreference,
      chatAutoScrollEnabled,
      onChangeChatAutoScrollEnabled,
      editorSettings,
      onChangeEditorSettings,
      onPersistLanguage: (loc) => void onPersistLanguage(loc),
      // info 洋葱圈分组：面板可编辑组 = IDE 专属列表；继承组 = 宿主全局列表
      mcpServers: ideMcpServers,
      onChangeMcpServers: onChangeIdeMcpServers,
      mcpStatuses: ideMcpStatuses,
      onRefreshMcpStatuses: onRefreshIdeMcpStatuses,
      onStartMcpServer,
      onStopMcpServer,
      onRestartMcpServer,
      inheritedMcpServers: mcpServers,
      inheritedMcpStatuses: mcpStatuses,
      inheritedMcpOverrides: mcpOverrides,
      onToggleInheritedMcpServer: onToggleInheritedMcp,
      mcpStartupTimeoutMs,
      onChangeMcpStartupTimeoutMs,
      onRefreshInheritedMcpStatuses: onRefreshMcpStatuses,
      onRefreshInheritedMcpServers: onRefreshMcpServers,
      shell: shell ?? null,
      workspaceOpen: !!workspace,
      onOpenSkillCreator: startSkillCreatorFlow,
      onOpenWorkspaceSkillFile: handleOpenWorkspaceSkillFile,
      onDeleteWorkspaceSkillDisk: handleDeleteWorkspaceSkillDisk,
      onRefreshDiskSkills: refreshWorkspaceDiskSkills,
      onRefreshGlobalSkills: refreshGlobalSkills,
      colorMode,
      onChangeColorMode: (m, origin) => void onChangeColorMode(m, origin),
      effectiveColorScheme: effectiveScheme,
      appearanceSettings,
      onChangeAppearanceSettings: setAppearanceSettings,
      showTransientToast,
    }),
    [
      settingsInitialNav,
      currentId,
      currentThreadTitle,
      closeSettingsPage,
      isPersistingSettings,
      defaultModel,
      modelProviders,
      modelEntries,
      providerIdentity,
      providerIdentityOverrides,
      providerProxyOverrides,
      globalProxy,
      downloadProxy,
      providerPolicies,
      onChangeProviderIdentityOverride,
      onChangeProviderProxyOverride,
      onChangeProviderPolicies,
      onChangeModelProviders,
      onChangeModelEntries,
      onChangeProviderIdentity,
      onChangeGlobalProxy,
      onChangeDownloadProxy,
      onPickDefaultModel,
      mergedAgentCustomization,
      onChangeMergedAgentCustomization,
      teamSettings,
      onChangeTeamSettings,
      onChangeRoleModelSettings,
      roleModelSettings,
      botIntegrations,
      capabilitySettings,
      setCapabilitySettings,
      startupWindowPreference,
      onChangeStartupWindowPreference,
      chatAutoScrollEnabled,
      onChangeChatAutoScrollEnabled,
      editorSettings,
      onChangeEditorSettings,
      onPersistLanguage,
      ideMcpServers,
      onChangeIdeMcpServers,
      ideMcpStatuses,
      onRefreshIdeMcpStatuses,
      onStartMcpServer,
      onStopMcpServer,
      onRestartMcpServer,
      mcpServers,
      mcpStatuses,
      mcpOverrides,
      mcpStartupTimeoutMs,
      onChangeMcpStartupTimeoutMs,
      onToggleInheritedMcp,
      onRefreshMcpStatuses,
      onRefreshMcpServers,
      shell,
      workspace,
      startSkillCreatorFlow,
      handleOpenWorkspaceSkillFile,
      handleDeleteWorkspaceSkillDisk,
      onChangeBotIntegrations,
      refreshWorkspaceDiskSkills,
      refreshGlobalSkills,
      colorMode,
      onChangeColorMode,
      effectiveScheme,
      appearanceSettings,
      setAppearanceSettings,
      showTransientToast,
    ],
  );

  /** MCP 连接状态实时事件订阅（SSE；首帧全量快照 + 增量 upsert，驱动侧栏状态点实时刷新） */
  const { statuses: liveMcpStatuses, retryServer: retryLiveMcpServer } = useMcpStatusEvents();

  /** Plus 菜单 MCP 服务器列表（洋葱圈合并：IDE 专属 + 继承带覆盖，均带运行状态） */
  const composerPlusMcpServers = useMemo(() => {
    const statusById = new Map(
      [...mcpStatuses, ...ideMcpStatuses].map((status) => [status.id, status]),
    );
    const toItem = (server: {
      id: string;
      name: string;
      enabled?: boolean;
      transport: 'stdio' | 'sse' | 'http';
    }) => {
      const status = statusById.get(server.id);
      const enabled = server.enabled !== false;
      // info SSE 实时状态优先于一次性轮询快照（连接/重连/错误变化即时反映到侧栏状态点）
      const live = liveMcpStatuses[server.id];
      return {
        id: server.id,
        name: server.name,
        enabled,
        transport: server.transport,
        status: live?.status ?? status?.status ?? (enabled ? 'not_started' : 'disabled'),
        error: live?.error ?? status?.error,
        toolsCount: live?.toolCount ?? status?.tools.length ?? 0,
      };
    };
    // info IDE 专属 server 直接映射
    const ideOwned = ideMcpServers.map((server) => toItem(server));
    // info 继承 server 应用 IDE 级覆盖：覆盖关闭时视为禁用
    const inherited = mcpServers.map((server) => {
      const enabled =
        server.id in mcpOverrides
          ? mcpOverrides[server.id]
          : server.enabled !== false;
      return toItem({ ...server, enabled });
    });
    return [...ideOwned, ...inherited];
  }, [mcpServers, mcpStatuses, mcpOverrides, ideMcpServers, ideMcpStatuses, liveMcpStatuses]);

  /** 稳定回调：内联函数会击穿 AppShellOverlays 的 memo，导致设置面板随流式渲染反复重绘 */
  const handleComposerPickImages = useCallback(() => {
    void onPickComposerImages();
  }, [onPickComposerImages]);
  /** 稳定回调：知识库勾选（同步 @ 提及 chip） */
  const handleToggleKnowledgeBase = useCallback(
    (id: number) => {
      const base = composerKnowledgeBases.bases.find((b) => b.id === id);
      const willSelect = !composerKnowledgeBases.selectedIds.includes(id);
      composerKnowledgeBases.toggle(id);
      if (base) {
        atMention.syncKnowledgeBaseChip(id, base.name, willSelect);
      }
    },
    [atMention, composerKnowledgeBases],
  );

  /** 归档后的空白新会话创建器；经 ref 读取避免 effect 依赖回调函数。 */
  const newThreadAfterArchiveRef = useRef(onNewThread);
  newThreadAfterArchiveRef.current = onNewThread;
  /** 当前正在处理的已归档会话 id，防止同一会话重复触发退场。 */
  const archivedCurrentRecoveryRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      !currentId
      || !archivedIds.has(currentId)
      || sessionArchive.busyIds.has(currentId)
      || sessionArchive.archiveAllBusy
    ) {
      return;
    }
    if (archivedCurrentRecoveryRef.current === currentId) {
      return;
    }
    archivedCurrentRecoveryRef.current = currentId;
    const archivedId = currentId;
    void newThreadAfterArchiveRef.current().catch((error: unknown) => {
      console.warn('[session-archive] 当前会话被其他窗口归档后退场失败', error);
    }).finally(() => {
      if (archivedCurrentRecoveryRef.current === archivedId) {
        archivedCurrentRecoveryRef.current = null;
      }
    });
  }, [archivedIds, currentId, sessionArchive.archiveAllBusy, sessionArchive.busyIds]);

  /** 归档快捷键当前需要的值；事件监听只在挂载时注册一次。 */
  const archiveShortcutStateRef = useRef({
    currentId,
    threads,
    archivedIds,
    confirmOpen: sessionArchive.confirmRequest !== null,
    archive: sessionArchive.archive,
  });
  archiveShortcutStateRef.current = {
    currentId,
    threads,
    archivedIds,
    confirmOpen: sessionArchive.confirmRequest !== null,
    archive: sessionArchive.archive,
  };

  useEffect(() => {
    const handleArchiveShortcut = (event: KeyboardEvent) => {
      if (!isSessionArchiveShortcut(event) || isEditableSessionArchiveTarget(event.target)) {
        return;
      }
      /** 当前可执行的归档上下文 */
      const current = archiveShortcutStateRef.current;
      if (current.confirmOpen || !current.currentId) {
        return;
      }
      /** 当前会话行 */
      const thread = current.threads.find((item) => item.id === current.currentId);
      if (!thread || current.archivedIds.has(thread.id)) {
        return;
      }
      event.preventDefault();
      void current.archive(thread);
    };
    window.addEventListener('keydown', handleArchiveShortcut, true);
    return () => window.removeEventListener('keydown', handleArchiveShortcut, true);
  }, []);

  /** 提供给两个会话入口的归档上下文值。 */
  const sessionArchiveUiValue = useMemo<SessionArchiveUiContextValue>(() => ({
    ...sessionArchive,
    currentId,
    archivedIds,
    attentionIds,
    archiveFilter,
    setArchiveFilter,
    searchActive: threadSearch.trim().length > 0,
    hasArchivableSessions,
  }), [
    archiveFilter,
    archivedIds,
    attentionIds,
    currentId,
    hasArchivableSessions,
    sessionArchive,
    setArchiveFilter,
    threadSearch,
  ]);

  return (
    <AppProvider shell={shell} workspace={workspace} t={t}>
      <ComposerActionsProvider value={composerActions}>
        <SessionArchiveUiProvider value={sessionArchiveUiValue}>
        <div
          className={`ref-shell ${layoutMode === 'agent' ? 'ref-shell--agent-layout' : ''}`}
        >
          <MessagesScrollSync
            hasConversation={hasConversation}
            pinMessagesToBottomRef={pinMessagesToBottomRef}
            scheduleMessagesScrollToBottom={scheduleMessagesScrollToBottom}
            syncMessagesScrollIndicators={syncMessagesScrollIndicators}
          />
          <AppShellMenubar
            layoutMode={layoutMode}
            hasAgentLayout={layoutWindowAvailability.agent}
            hasEditorLayout={layoutWindowAvailability.editor}
            t={t}
            shell={shell}
            workspace={workspace}
            folderRecents={folderRecents}
            recentEntries={recentEntries}
            removeRecentByPath={removeRecentByPath}
            clearRecents={clearRecents}
            activeTabId={activeTabId}
            activeTabReadonly={activeTabReadonly}
            windowMaximized={windowMaximized}
            fileMenuRef={fileMenuRef}
            editMenuRef={editMenuRef}
            viewMenuRef={viewMenuRef}
            windowMenuRef={windowMenuRef}
            terminalMenuRef={terminalMenuRef}
            helpMenuRef={helpMenuRef}
            fileMenuOpen={fileMenuOpen}
            editMenuOpen={editMenuOpen}
            viewMenuOpen={viewMenuOpen}
            windowMenuOpen={windowMenuOpen}
            terminalMenuOpen={terminalMenuOpen}
            helpMenuOpen={helpMenuOpen}
            handleToggleFileMenu={handleToggleFileMenu}
            handleToggleEditMenu={handleToggleEditMenu}
            setMenubarMenu={setMenubarMenu}
            toggleMenubarMenu={toggleMenubarMenu}
            fileMenuNewFile={fileMenuNewFile}
            fileMenuNewWindow={fileMenuNewWindow}
            fileMenuNewEditorWindow={fileMenuNewEditorWindow}
            fileMenuOpenFile={fileMenuOpenFile}
            fileMenuOpenFolder={fileMenuOpenFolder}
            openWorkspaceByPath={openWorkspacePathForSurface}
            onSaveFile={onSaveFile}
            fileMenuSaveAs={fileMenuSaveAs}
            fileMenuRevertFile={fileMenuRevertFile}
            fileMenuCloseEditor={fileMenuCloseEditor}
            closeWorkspaceFolder={closeWorkspaceFolder}
            fileMenuQuit={fileMenuQuit}
            canEditUndoRedo={canEditUndoRedo}
            canEditCut={canEditCut}
            canEditCopy={canEditCopy}
            canEditPaste={canEditPaste}
            canEditSelectAll={canEditSelectAll}
            executeEditAction={executeEditAction}
            toggleSidebarVisibility={toggleSidebarVisibility}
            canToggleTerminal={canToggleTerminal}
            toggleTerminalVisibility={toggleTerminalVisibility}
            canToggleDiffPanel={canToggleDiffPanel}
            toggleDiffPanelVisibility={toggleDiffPanelVisibility}
            openQuickOpen={openQuickOpen}
            canGoPrevThread={canGoPrevThread}
            goToPreviousThread={goToPreviousThread}
            canGoNextThread={canGoNextThread}
            goToNextThread={goToNextThread}
            canGoBackThread={canGoBackThread}
            goThreadBack={goThreadBack}
            canGoForwardThread={canGoForwardThread}
            goThreadForward={goThreadForward}
            zoomInUi={zoomInUi}
            zoomOutUi={zoomOutUi}
            resetUiZoom={resetUiZoom}
            toggleFullscreen={toggleFullscreen}
            windowMenuMinimize={windowMenuMinimize}
            windowMenuToggleMaximize={windowMenuToggleMaximize}
            windowMenuCloseWindow={windowMenuCloseWindow}
            spawnEditorTerminal={spawnEditorTerminalSmart}
            onReturnToAgentLayout={() => void handleOpenAgentLayoutWindow()}
            onEnterEditorLayout={() => void handleOpenEditorLayoutWindow()}
            handleOpenSettingsGeneral={handleOpenSettingsGeneral}
            handleOpenAutoUpdate={handleOpenAutoUpdate}
          />

          {isEditorHomeMode && openTabs.length === 0 ? (
            <AppWorkspaceWelcome
              t={t}
              homeRecents={homeRecents}
              workspaceFileRecents={workspaceFileRecents}
              onOpenWorkspacePicker={() => setWorkspacePickerOpen(true)}
              onOpenWorkspacePath={(p) => void openWorkspacePathForSurface(p)}
              onExternalFilesDrop={handleWelcomeExternalFilesDrop}
            />
          ) : !workspace ? (
            // info 无工作区但已有编辑器标签（空窗口拖入文件）：只渲染编辑器区，
            // info 即空窗口直接打开文件的工作台形态（无归属工作区的侧栏不参与渲染）
            <div
              className={`ref-body ${
                layoutMode === 'editor' ? 'ref-body--editor ref-body--editor-shell' : 'ref-body--agent-shell'
              }`}
              style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}
            >
              <Suspense
                fallback={
                  <main
                    className="ref-center ref-center--editor-workspace ref-center--editor-shell"
                    aria-label={t('app.editorWorkspaceMainAria')}
                    aria-busy="true"
                  >
                    <div className="ref-editor-center-split" />
                  </main>
                }
              >
                <DevProfiler id="EditorMainPanel[no-workspace]">
                  <EditorMainPanel {...editorMainPanelProps} />
                </DevProfiler>
              </Suspense>
            </div>
          ) : (
            <ShellWorkspaceGrid
              layoutMode={layoutMode}
              leftSidebarOpen={leftSidebarOpen}
              agentRightSidebarOpen={agentRightSidebarOpen}
              railWidths={railWidths}
              leftRail={shellLeftRailGroupProps}
              centerRight={shellCenterRightGroupProps}
              // info agent 三栏：侧边对话占用网格末列 auto；editor：作为覆盖层停靠
              auxBar={layoutMode === 'agent' ? sideAreaElement : (auxBarElement ?? undefined)}
              sideOverlay={layoutMode === 'editor' ? sideAreaElement : undefined}
            />
          )}

          {/* 合并编辑器：冲突文件三栏隔离模型解决（保存落盘 + 标记已解决暂存） */}
          {mergeTarget ? (
            <Suspense fallback={null}>
              <ScmMergeEditor
                shell={shell}
                rootKey={mergeTarget.rootKey}
                relPath={mergeTarget.relPath}
                t={t}
                onClose={() => setMergeTarget(null)}
                onResolved={() => void refreshGit()}
              />
            </Suspense>
          ) : null}

          {/* 聚合多文件差异视图：只读对比多选/单文件的变更内容 */}
          {multiDiffTarget ? (
            <ScmMultiDiffView
              shell={shell}
              rootKey={multiDiffTarget.rootKey}
              rels={multiDiffTarget.rels}
              pathStatus={multiDiffTarget.rootKey === 'main' ? gitPathStatus : referencePathStatus[multiDiffTarget.rootKey]}
              onClose={() => setMultiDiffTarget(null)}
            />
          ) : null}

          {/* 提交级多文件差异视图：Graph 打开更改时按提交展开全部文件 */}
          {commitDiffTarget ? (
            <ScmCommitMultiDiffView
              shell={shell}
              rootKey={commitDiffTarget.rootKey}
              hash={commitDiffTarget.hash}
              onClose={() => setCommitDiffTarget(null)}
            />
          ) : null}

          {/* SCM 错误提示：Git 写操作失败后的动作条（打开 Git 日志 / 查看命令输出虚拟文档） */}
          <ScmErrorToastHost
            t={t}
            onOpenGitLog={openScmGitLog}
            onOpenCommandOutput={openGitErrorDoc}
            onOpenScm={openScmPanel}
          />

          {/* 关闭未保存标签确认弹窗：内联渲染在当前窗口容器内，避免跨窗口遮挡 */}
          <CloseDirtyConfirmDialog
            open={closeDirtyConfirmOpen}
            fileName={closeDirtyFileName}
            t={t}
            onSaveAndClose={saveAndCloseDirty}
            onDiscard={discardAndCloseDirty}
            onCancel={cancelCloseDirty}
          />

          {/* untitled 组合工作区保存询问弹窗（切换工作区/关窗拦截；三键：保存选路径/不保存/取消） */}
          <UntitledWorkspaceSaveDialog
            open={saveDialogOpen}
            saveBusy={saveDialogBusy}
            noAskChecked={noAskChecked}
            onNoAskChange={setNoAskChecked}
            onSave={() => {
              void handleSaveDialogSave();
            }}
            onDiscard={() => {
              void handleSaveDialogDiscard();
            }}
            onCancel={handleSaveDialogCancel}
          />

          {/* 多根工作区新建终端的文件夹选择弹窗 */}
          <EditorTerminalFolderPickerModal
            open={terminalFolderPickerOpen}
            folders={folders}
            onPick={handleTerminalFolderPick}
            onCancel={handleTerminalFolderPickerCancel}
          />

          <AppShellOverlays
            t={t}
            shell={shell}
            workspace={workspace}
            homePath={homePath}
            workspaceFileList={workspaceFileListRef.current}
            referenceNames={referenceNames}
            homeRecents={homeRecents}
            filePath={filePath}
            searchWorkspaceSymbolsFn={searchWorkspaceSymbolsFn}
            applyWorkspacePath={applyWorkspacePath}
            openWorkspaceByPath={openWorkspacePathForSurface}
            onBeforeOpenWorkspace={onBeforeOpenWorkspace}
            workspaceMenuRef={workspaceMenuRef}
            activeWorkspaceMenuItem={activeWorkspaceMenuItem}
            workspaceMenuPosition={workspaceMenuPosition}
            closeWorkspaceMenu={closeWorkspaceMenu}
            revealWorkspaceInOs={revealWorkspaceInOs}
            beginWorkspaceAliasEdit={beginWorkspaceAliasEdit}
            removeWorkspaceFromSidebar={removeWorkspaceFromSidebar}
            onBindReferenceFromMenu={(p) => void onBindReferenceForWorkspace(p)}
            asyncJobsDrawerOpen={asyncJobsDrawerOpen}
            asyncJobsThreadId={asyncJobsDrawerThreadId ?? currentId ?? null}
            asyncJobsFocusJobId={asyncJobsFocusJobId}
            handleCloseAsyncJobsDrawer={handleCloseAsyncJobsDrawer}
            workspacePickerOpen={workspacePickerOpen}
            handleCloseWorkspacePicker={handleCloseWorkspacePicker}
            setWorkspacePickerOpen={setWorkspacePickerOpen}
            quickOpenOpen={quickOpenOpen}
            handleCloseQuickOpen={handleCloseQuickOpen}
            quickOpenRecentFiles={quickOpenRecentFiles}
            quickOpenSeed={quickOpenSeed}
            quickOpenSearchFiles={searchFiles}
            quickOpenGitChangedPaths={gitChangedPaths}
            onExplorerOpenFile={onExplorerOpenFile}
            handleOpenSettingsGeneral={handleOpenSettingsGeneral}
            onOpenArchiveSearch={openArchiveSearch}
            focusSearchSidebarFromQuickOpen={focusSearchSidebarFromQuickOpen}
            goToLineInEditor={goToLineInEditor}
            settingsPageOpen={settingsPageOpen}
            settingsOpenPending={settingsOpenPending}
            closeSettingsPage={closeSettingsPage}
            settingsPageProps={shellSettingsPageProps}
            onboardingActiveStep={dshSettingsOnboarding.activeStep}
            onboardingExplicit={dshSettingsOnboarding.explicit}
            onboardingComplete={dshSettingsOnboarding.complete}
            onboardingOpenSection={dshSettingsOnboarding.openSection}
            layoutSwitchPending={layoutSwitchPending}
            layoutSwitchTarget={layoutSwitchTarget}
            plusMenuOpen={plusMenuOpen}
            webSearchEnabled={webSearchEnabled}
            onToggleWebSearch={setWebSearchEnabled}
            handleClosePlusMenu={handleClosePlusMenu}
            plusMenuAnchorRefForDropdown={plusMenuAnchorRefForDropdown}
            composerMode={composerMode}
            // info 模式行点击经包装回调：新线程阶段解绑 ACP，恢复内置模式选中态
            setComposerModePersist={handleSelectComposerMode}
            onComposerPickImages={handleComposerPickImages}
            composerPlusSkills={composerPlusSkills}
            onComposerInsertSkill={insertComposerSkillInvocation}
            handleOpenSettingsRules={handleOpenSettingsRules}
            composerPlusMcpServers={composerPlusMcpServers}
            onComposerToggleMcpServer={toggleComposerMcpServerEnabled}
            onComposerRetryMcpServer={(id) => void retryLiveMcpServer(id)}
            handleOpenSettingsTools={handleOpenSettingsTools}
            composerKnowledgeBases={composerKnowledgeBases.bases}
            selectedKnowledgeBaseIds={composerKnowledgeBases.selectedIds}
            onToggleKnowledgeBase={handleToggleKnowledgeBase}
            // info 编码 CLI ACP 选择器（新会话直接进入；已有会话切换时由 handleSelectCodeCli 二次确认）
            codeCliItems={codeCliMenuItems}
            onSelectCodeCli={handleSelectCodeCli}
            onOpenCodeCliSettings={handleOpenCodeCliSettings}
            // info 绑定态由「智能体+」行承载选中态（有会话时入口隐藏，无需高亮）
            acpActiveCliId={hasConversation ? null : (acpVisibleBound?.cliId ?? null)}
            activePersonaName={activePersonaName}
            onOpenPersonaSettings={handleOpenSettingsPersona}
            composerGitBranchAnchorRef={composerGitBranchAnchorRef}
            showTransientToast={showTransientToast}
            modelPickerOpen={modelPickerOpen}
            handleCloseModelPicker={handleCloseModelPicker}
            modelPickerAnchorRefForDropdown={modelPickerAnchorRefForDropdown}
            modelPickerItems={modelPickerItems}
            // info 模型选择器按会话显示与写入：会话覆盖优先，缺省回落全局默认
            defaultModel={currentThreadModelId || defaultModel}
            onPickDefaultModel={handleSelectThreadModel}
            handleOpenSettingsModels={handleOpenSettingsModels}
            thinkingByModelId={thinkingByModelId}
            setThinkingByModelId={setThinkingByModelId}
            speedByModelId={speedByModelId}
            setSpeedByModelId={setSpeedByModelId}
            supportedSpeedsByModelId={speedsByModelEntryId}
            maxContextByModelId={maxContextByModelId}
            setMaxContextByModelId={setMaxContextByModelId}
            multimodalByModelId={multimodalByModelId}
            setMultimodalByModelId={setMultimodalByModelId}
            atMenuOpen={atMention.atMenuOpen}
            atMenuItems={atMention.atMenuItems}
            atMenuFileSearchLoading={atMention.atMenuFileSearchLoading}
            atMenuBreadcrumb={atMention.atMenuBreadcrumb}
            onAtSubmenu={atMention.openAtSubmenu}
            atMenuHighlight={atMention.atMenuHighlight}
            atCaretRect={atMention.atCaretRect}
            setAtMenuHighlight={atMention.setAtMenuHighlight}
            applyAtSelection={atMention.applyAtSelection}
            closeAtMenu={atMention.closeAtMenu}
            urlMenuOpen={urlCompletion.urlMenuOpen}
            urlMenuItems={urlCompletion.urlMenuItems}
            urlMenuHighlight={urlCompletion.urlMenuHighlight}
            urlCaretRect={urlCompletion.urlCaretRect}
            setUrlMenuHighlight={urlCompletion.setUrlMenuHighlight}
            applyUrlSelection={urlCompletion.applyUrlSelection}
            closeUrlMenu={urlCompletion.closeUrlMenu}
            slashMenuOpen={slashCommand.slashMenuOpen}
            slashQuery={slashCommand.slashQuery}
            slashMenuRows={slashCommand.slashMenuRows}
            slashMenuHighlight={slashCommand.slashMenuHighlight}
            slashCaretRect={slashCommand.slashCaretRect}
            setSlashMenuHighlight={slashCommand.setSlashMenuHighlight}
            applySlashSelection={slashCommand.applySlashSelection}
            closeSlashMenu={slashCommand.closeSlashMenu}
            onOpenManageSkills={handleOpenSettingsRules}
            slashHelpOpen={slashHelpOpen}
            slashHelpAnchorRect={slashHelpAnchorRect}
            slashHelpRows={slashHelpRows}
            onOpenSlashHelp={openSlashHelp}
            onCloseSlashHelp={closeSlashHelp}
            saveToastVisible={saveToastVisible}
            saveToastKey={saveToastKey}
            subAgentBgToast={subAgentBgToast}
            composerAttachErr={composerAttachErr}
            onSubAgentToastClick={onSubAgentToastClick}
            onThreadToastClick={onThreadToastClick}
          />

          {/* 归档会话检索：命中后跳转对应会话（跨工作区时先切换工作区） */}
          <ArchiveSearchModal
            open={archiveSearchOpen}
            onClose={handleCloseArchiveSearch}
            onSelectThread={(threadId, workspaceKey) => {
              void onSelectThread(threadId, workspaceKey);
            }}
          />

          {/* editor 布局子任务/团队详情降级出口：右侧栏仅在 agent 布局渲染（ShellWorkspaceColumns），
              editor 布局下子任务卡/toast 的「查看详情」以浮层抽屉承载同一面板（agents/team 两视图） */}
          {layoutMode === 'editor' &&
          agentRightSidebarOpen &&
          (agentRightSidebarView === 'agents' || agentRightSidebarView === 'team') ? (
            <div className="ref-editor-subagent-drawer">
              {agentRightSidebarView === 'agents' ? (
                <AgentSessionPanel
                  t={t}
                  session={agentSession}
                  threadId={currentId}
                  onClose={() => setAgentRightSidebarOpen(false)}
                  workspaceRoot={workspace}
                  onOpenAgentFile={onAgentConversationOpenFile}
                  revertedPaths={revertedFiles}
                  revertedChangeKeys={revertedChangeKeys}
                  onSendAgentInput={onSendAgentInput}
                  onWaitAgent={onWaitAgent}
                  onResumeAgent={onResumeAgent}
                  onCloseAgent={onCloseAgent}
                  onOpenAgentTranscript={onOpenAgentTranscript}
                  onRefreshAgentSession={onRefreshAgentSession}
                  onSelectAgent={handleSelectAgentInPanel}
                />
              ) : buildTeamWorkflowItems(teamSession).length ? (
                <div className="ref-team-sidebar-shell">
                  <div className="ref-team-right-sidebar-layout">
                    null
                  </div>
                </div>
              ) : (
                <div className="ref-team-sidebar-shell">
                  <div className="ref-team-sidebar-empty">
                    <div className="ref-agent-plan-status-main">
                      <div className="ref-agent-plan-status-title">{t('composer.mode.team')}</div>
                      <p className="ref-agent-plan-status-body">{t('settings.team.empty')}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {updateStatus?.state === 'downloaded' ? (
            <UpdateReadyToast
              updateStatus={updateStatus}
              onInstallUpdate={onInstallUpdate}
              onOpenUpdateFolder={onOpenUpdateFolder}
              t={t}
            />
          ) : null}
        </div>
        <SessionArchiveConfirmModal
          request={sessionArchive.confirmRequest}
          busy={sessionArchive.confirmBusy}
          error={sessionArchive.confirmError}
          onConfirm={sessionArchive.confirmArchive}
          onCancel={sessionArchive.cancelConfirm}
        />
        <SessionArchiveNotice
          notice={sessionArchive.notice}
          busy={sessionArchive.notice?.sessionId
            ? sessionArchive.busyIds.has(sessionArchive.notice.sessionId)
            : false}
          onUndo={(notice) => { void sessionArchive.undoArchive(notice); }}
          onShowArchived={sessionArchive.showArchivedFromNotice}
          onDismiss={sessionArchive.dismissNotice}
        />
        </SessionArchiveUiProvider>
      </ComposerActionsProvider>
    </AppProvider>
  );
}

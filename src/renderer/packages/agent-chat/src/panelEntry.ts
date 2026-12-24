import type { useI18n } from './i18n/I18nContext';

/* 主应用唯一允许引用的 Yuna 面板入口：仅做导出收敛，不引入 CSS 或执行副作用代码 */
export { AgentChatPanel } from './components/panel/AgentChatPanel';
export type { AgentChatPanelProps } from './components/panel/AgentChatPanel';
// 消息 Markdown 只读渲染（桌宠任务面板等只读场景复用）
export { ChatMarkdown } from './components/panel/ChatMarkdown';
// 嵌入宿主弹层作用域收敛与面板内 Composer 浮层能力（统一门面，避免深链）
export { getYunaPopupContainer, YUNA_SCOPE_CLASS_NAME } from './utils/yunaPopupContainer';
export { ComposerOverlays } from './components/panel/ComposerOverlays';
export type {
  ComposerKnowledgeBasesControl,
  ComposerOverlaysCapability,
  ComposerOverlaysConfig,
} from './components/panel/ComposerOverlays';
export { AgentLeftSidebar } from './components/sidebar/AgentLeftSidebar';
export { AgentAgentCenterColumn } from './components/shell/AgentAgentCenterColumn';
// info Agent 右栏：嵌入宿主按同一装配口径渲染 Git/浏览器/子代理等视图
export { AgentRightSidebar } from './components/sidebar/AgentRightSidebar';
export type { AgentRightSidebarProps } from './components/sidebar/AgentRightSidebar';
// info Agent 右栏视图枚举（plan/git/agents/browser/file/team/ai-changes）
export type { AgentRightSidebarView } from './components/shell/AgentAgentCenterColumn';
// info 三栏壳布局：侧栏宽度持久化、拖拽与默认四分位宽度
export { useResizeRails } from './hooks/useResizeRails';
export {
  AGENT_RESIZE_HANDLE_PX,
  DEFAULT_SIDEBAR_LAYOUT_KEY,
  clampSidebarLayout,
  defaultQuarterRailWidths,
  readSidebarLayout,
} from './components/shell/shellLayoutStorage';
export type { WorkspaceLauncherTool } from './components/shell/workspaceLaunchers';
// info 对话 Tab 栏：编辑器右抽屉与嵌入抽屉共用同一份 UI（数据与开合状态由宿主受控）
export { EditorChatRail } from './components/shell/EditorChatRail';
export type { EditorChatRailProps, EditorChatRailMenuItem } from './components/shell/EditorChatRail';
// info 单个线程行：标题编辑/删除二次确认由宿主注入，props 均为可公开的数据与回调
export { AgentSidebarThreadItem } from './components/shell/AgentSidebarThreadItem';
export type { AgentSidebarThreadItemProps } from './components/shell/AgentSidebarThreadItem';
export { I18nProvider, useI18n } from './i18n/I18nContext';
export type I18nContextValue = ReturnType<typeof useI18n>;
// 嵌入宿主所需的最小运行时能力：壳上下文、设置与工作区真实数据、输入片段转换、外观默认值
export { AppShellProviders, useAppShellSettings } from './components/shell/appShellContexts';
export { useSettings } from './hooks/useSettings';
export { useChatAutoScrollEnabled } from './hooks/useChatAutoScrollEnabled';
export { buildConversationRenderKey } from './utils/agentTurnFocus';
// info 知识库多选状态（宿主受控选择与嵌入面板 + 菜单共用同一实现）
export { useComposerKnowledgeBases } from './hooks/useComposerKnowledgeBases';
export type {
  ComposerKnowledgeBaseItem,
  UseComposerKnowledgeBasesResult,
} from './hooks/useComposerKnowledgeBases';
// info 嵌入面板复用附件落盘/粘贴拖拽/图片选择能力（宿主传入 shell 与目录）
export { useComposerAttachments } from './hooks/useComposerAttachments';
export type { UseComposerAttachmentsResult } from './hooks/useComposerAttachments';
export type { LoadedSettingsSnapshot } from './hooks/useSettings';
// 主应用嵌入桥复用平台模型目录桥接（避免深链 IDE 内部模块，保持同一实现口径）
export { fetchOpenClawModelBridge } from './components/settings/openclawModelBridge';
export type { OpenClawModelBridgeData } from './components/settings/openclawModelBridge';
export { useWorkspaceManager } from './hooks/useWorkspaceManager';
// 嵌入宿主模型桥接所需的最小模型目录能力（与设置页同一套解析语义）
export {
  coerceDefaultModel,
  mergeEnabledIdsWithAllModels,
  paradigmForModelEntry,
} from './utils/modelCatalog';
export type { UserLlmProvider, UserModelEntry } from './utils/modelCatalog';
export type { ModelPickerItem } from './components/menus/ModelPickerDropdown';
// info 模型编辑能力与思考档位：嵌入宿主装配编辑面板时复用同一契约
export type { ModelPickerOptionsCapability } from './components/panel/ModelPickerPopover';
export type { ThinkingLevel } from './types/ipcTypes';
export { THINKING_EFFORT_IDS } from './types/ipcTypes';
// info 交互门载荷：嵌入抽屉接线 cfg 审批/用户输入/错误上限/首包预警时复用同一契约
export type { CfgApprovalDecision, CfgApprovalPayload } from './components/panel/CfgApprovalCard';
export type { MistakeLimitPayload } from './components/panel/AgentMistakeLimitDialog';
export type { FirstChunkGatePayload } from './components/panel/AgentFirstChunkGateDialog';
export type {
  AgentUserInputRequest,
  AgentUserInputSubmission,
} from './types/agentSessionTypes';
export { segmentsToWireText, userMessageToSegments } from './utils/composerSegments';
export type { ComposerSegment } from './utils/composerSegments';
// 输入片段外部 store：IDE 与嵌入宿主共用实现、按作用域隔离数据，打字不再触发根组件重渲染
export {
  composerSegmentsActions,
  composerSegmentsStore,
  DEFAULT_COMPOSER_SCOPE,
  useComposerSegments,
} from './utils/composerStore';
export type { ComposerScope, ComposerSlot } from './utils/composerStore';
// info 消息 parts 还原为 Composer 片段（内联编辑重发入口复用）
export { partsToSegments } from './utils/messageParts';
export { defaultAppearanceSettingsForScheme } from './utils/appearanceSettings';
export { useMessagesScroll } from './hooks/useMessagesScroll';
// 嵌入宿主会话：线程/流式/事件订阅与流式状态仓库（终端入口切 yuna chat:send 复用）
export { useThreads } from './hooks/useThreads';
export type { ChatMessage, ThreadInfo } from './types/threadTypes';
export {
  useStreamingChat,
  useStreamingChatControls,
  useStreamingChatSubscription,
} from './hooks/useStreamingChat';
export { streamingStore } from './utils/streamingStore';
// 非 yuna 窗口（主窗口/终端集成窗口）安装平台壳，供嵌入面板调用 threads/chat 通道
export { installPlatformYunaShell } from './shell/platformYunaShell';

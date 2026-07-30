// info Messages 模块 barrel export — 统一导出消息相关组件
export { Prompt } from './Prompt';
export { Messages } from './Messages';
export { default as ChatNavigation } from './ChatNavigation';
export { BubbleContent } from './components/BubbleContent';
export { Markdown } from './Markdown/Markdown';
export { CodeBlock } from './Markdown/CodeBlock';
export { Link as MarkdownLink } from './Markdown/Link';
export * from './types';
// info Phase 2: ActionRegistry 基础设施
export { ActionRegistry } from './actions/actionRegistry';
export type {
  ActionSurface,
  ActionAvailability,
  ActionAvailabilityInput,
  ActionConfirm,
  ActionDescriptor,
  CommandDescriptor,
  ResolvedAction,
  ResolveContext,
} from './actions/actionTypes';
// info Phase 2: MessageFrame 框架组件
export {
  MessageFrame,
  MessageHeader,
  MessageMenuBar,
  getMessageMenuBarConfig,
  registerMessageMenuBarConfig,
  DEFAULT_MESSAGE_MENUBAR_BUTTON_IDS,
  SESSION_MESSAGE_MENUBAR_BUTTON_IDS,
  STREAMING_DISABLED_BUTTON_IDS,
  resolveMessageMenuBarToolbarActions,
  resolveMessageMenuBarMenuActions,
  executeMessageMenuBarAction,
} from './components/frame';
export type {
  MessageFrameProps,
  MessageHeaderProps,
  MessageMenuBarProps,
  MessageMenuBarScope,
  MessageMenuBarButtonId,
  MessageMenuBarActionContext,
} from './components/frame';
// info Phase 3: 引用系统 (CitationsPanel + CitationTooltip)
export {
  CitationsPanel,
  CitationTooltip,
  normalizeCitations,
  deduplicateCitations,
  normalizeAndDeduplicate,
} from './citations';
export type {
  CitationSourceType,
  NormalizedCitation,
  CitationGroup,
  CitationsPanelProps,
  CitationTooltipProps,
} from './citations';
// info Phase 3: 错误诊断 (ErrorDiagnosisPanel + diagnosisService)
export {
  ErrorDiagnosisPanel,
  getErrorDiagnosis,
} from './components/ErrorDiagnosis';
export type {
  Solution,
  ErrorDiagnosis,
  ErrorDiagnosisPanelProps,
} from './components/ErrorDiagnosis';
// info Phase 3: 上下文用量汇总 (ContextUsageSummary)
export {
  ContextUsageSummary,
  calculateContextUsage,
} from './components/ContextUsageSummary';
export type {
  ContextUsageSummaryData,
  ContextUsageSummaryProps,
} from './components/ContextUsageSummary';
// info Phase 4: 消息流可视化 (Flow)
export {
  FlowGraph,
  FlowViewPanel,
  buildFlowGraph,
  computeLayout,
} from './components/Flow';
export type {
  FlowGraphData,
  FlowGraphProps,
  FlowNodeData,
  EdgeState,
  NodeStatus,
  MessageRole,
} from './components/Flow';

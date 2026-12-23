// 独立 AI 对话组件包门面：完整组件 / headless 运行时 / 纯 UI / 主题与 i18n
export { AgentChatWidget } from './widget/AgentChatWidget';
export { AgentChatFullLayout } from './widget/AgentChatFullLayout';
export type { AgentChatFullLayoutProps } from './widget/AgentChatFullLayout';
export { EmbeddedChatDock } from './runtime/EmbeddedChatDock';
export type { EmbeddedChatDockProps } from './runtime/EmbeddedChatDock';
export { useAgentChatRuntime } from './runtime/useAgentChatRuntime';
export type {
  AgentChatRuntimeParams,
  AgentChatRuntimeResult,
  AgentChatRuntimeState,
  AgentChatRuntimeActions,
} from './runtime/useAgentChatRuntime';
export { AGENT_CHAT_SURFACE_PRESETS, resolveSurfacePreset } from './runtime/surfaces';
export type { AgentChatSurfacePreset } from './runtime/surfaces';
export { createAgentChatEnvelopeShell } from './runtime/envelopeShell';
export type {
  CreateAgentChatEnvelopeShellOptions,
  AgentChatShell,
} from './runtime/envelopeShell';
export { AgentChatScope, useAgentChatColorScheme } from './theme/AgentChatScope';
export type { AgentChatScopeProps } from './theme/AgentChatScope';
export type {
  AgentChatSurface,
  AgentChatVariant,
  AgentChatColorScheme,
  AgentChatFeatureType,
  AgentChatLineRange,
  AgentChatThreadScope,
  AgentChatNotifyPayload,
  AgentChatHostAdapter,
  AgentChatSlots,
  AgentChatWidgetProps,
  AgentChatSendFn,
  AgentChatRuntimeSnapshot,
  AgentChatRuntimeHandle,
} from './types/surface';
// 纯 UI 组件、hooks、工具类型与库组件（宿主深度定制或嵌入场景继续复用）
export * from './panelEntry';


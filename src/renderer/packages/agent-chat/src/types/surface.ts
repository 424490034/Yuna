// 独立 AI 对话组件的对外类型：使用端枚举、宿主适配器、插槽与 Widget 属性
import type { ReactNode } from 'react';

// 使用端枚举：主窗口侧边栏 / IDE 编辑器 / 集成终端 / 浏览器侧栏
export type AgentChatSurface = 'sidebar' | 'ide' | 'terminal' | 'browser';

// 组件形态：full 内置会话列表；compact 仅对话流
export type AgentChatVariant = 'full' | 'compact';

// 明暗方案
export type AgentChatColorScheme = 'light' | 'dark';

// 会话域类型（与主进程 featureEnvelope 白名单同口径）
export type AgentChatFeatureType = 'app' | 'terminal' | 'wallpaper' | 'browser';

// 文件行范围（打开文件时可选定位）
export interface AgentChatLineRange {
  // 起始行（1 起始）
  start: number;
  // 结束行（缺省为单行）
  end?: number;
}

// 会话域上下文：逐轮发送时由宿主提供，缺省按 surface 预设
export interface AgentChatThreadScope {
  // 特性域（缺省用 surface 预设）
  featureType?: AgentChatFeatureType;
  // 域上下文（缺省省略）
  featureContext?: Record<string, unknown>;
}

// 轻提示载荷
export interface AgentChatNotifyPayload {
  // 提示级别
  type: 'info' | 'error';
  // 提示文本
  text: string;
}

// 带 capabilities 的发送入口（宿主可注册到自有通道，如统一发送槽）
export type AgentChatSendFn = (
  text: string,
  options?: { modelId?: string; capabilities?: Record<string, unknown> },
) => Promise<void>;

// 运行时状态快照（诊断/探针用）
export interface AgentChatRuntimeSnapshot {
  // 当前线程 id
  threadId: string | null;
  // 是否等待回复中
  awaitingReply: boolean;
  // 当前线程消息条数
  messageCount: number;
  // 自动审批是否生效
  autoApproveActive: boolean;
  // 当前发送未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
}

// 运行时命令集（宿主命令式入口可见的最小面）
export interface AgentChatRuntimeHandle {
  // 带 capabilities 的发送入口
  send: AgentChatSendFn;
  // 向输入区追加一段文本
  appendComposerText(text: string): void;
  // 新建会话
  newThread(): Promise<void>;
  // 切换会话
  selectThread(threadId: string): Promise<void>;
}

// 宿主适配器：能力均可缺省，组件按 surface 提供默认实现，使用方逐项覆写
export interface AgentChatHostAdapter {
  // 打开工作区文件（缺省按 surface 走降级提示）
  openFile?(rel: string, lineRange?: AgentChatLineRange): void;
  // 执行命令（缺省走 terminal:execLine）
  runCommand?(cmd: string): void;
  // 轻提示（缺省走组件内 message 提示）
  notify?(msg: AgentChatNotifyPayload): void;
  // 会话域上下文（覆写 surface 预设；逐轮发送时实时取值）
  threadScope?(): AgentChatThreadScope | undefined;
  // 会话切换回调（宿主联动用）
  onThreadChange?(threadId: string | null): void;
  // 注册带 capabilities 的发送入口（返回清理函数）
  registerSender?(send: AgentChatSendFn): (() => void) | void;
  // 运行时状态快照变更通知（诊断/探针用）
  onStateChange?(snapshot: AgentChatRuntimeSnapshot): void;
  // 运行时命令集可用通知（宿主可保存 actions 供命令式入口使用）
  onActions?(actions: AgentChatRuntimeHandle): void;
}

// 面板插槽：沿用既有 4 插槽契约
export interface AgentChatSlots {
  // 头部右侧扩展
  headerExtra?: ReactNode;
  // 输入区前缀（终端模式选择器等）
  senderPrefix?: ReactNode;
  // 消息区上方（欢迎屏/快捷指令）
  aboveMessages?: ReactNode;
  // 空态占位（无消息且未生成时作为消息区上方内容；有消息时自动隐藏）
  emptyState?: ReactNode;
  // 输入区底部扩展
  footer?: ReactNode;
}

// 完整组件属性：外部只需 workspace + surface，其余均可缺省
export interface AgentChatWidgetProps {
  // 工作区根（决定会话归属）
  workspace: string | null;
  // 使用端
  surface: AgentChatSurface;
  // 形态（缺省按 surface 预设）
  variant?: AgentChatVariant;
  // 宿主适配器（可选）
  adapter?: AgentChatHostAdapter;
  // 面板插槽（可选）
  slots?: AgentChatSlots;
  // 明暗方案（缺省继承宿主 data-color-scheme，切换时跟随）
  colorScheme?: AgentChatColorScheme;
  // 初始会话 id（缺省取 workspace 最近会话）
  initialThreadId?: string;
  // 面板名称（交互门降级文案用；缺省使用组件内置文案）
  panelLabel?: string;
  // 关闭回调（存在时在顶栏展示关闭按钮）
  onClose?: () => void;
}

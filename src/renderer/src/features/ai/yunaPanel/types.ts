// info yuna 面板适配层类型：四入口共用的 props 组装输入与输出契约
import type { ComponentProps } from 'react';
import type { AgentChatPanel } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { AgentChatPanelProps } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { ComposerSegment } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { YuanMessagePart } from '../../../components/ai/base/types/parts';
import type { FileUIPart } from '../../../components/ai/base/types/file';
import type { Theme } from '../../../consts/theme';

// info 旧内核单条消息的 Token 用量（字段与 useAiChat 同名）
export interface YunaPanelTokenUsage {
  // info 输入 token
  inputTokens?: number;
  // info 输出 token
  outputTokens?: number;
  // info 缓存命中 token
  cachedTokens?: number;
  // info 推理 token
  reasoningTokens?: number;
  // info 总 token
  totalTokens?: number;
}

// info 宿主侧真实消息（终端/壁纸等旧对话内核的通用视图）
export interface YunaPanelChatMessage {
  // info 消息唯一标识
  id?: string;
  // info 消息角色
  role: 'user' | 'assistant';
  // info 消息正文
  content: string;
  // info 旧内核思考内容（透传面板折叠块渲染）
  thinking?: string;
  // info 旧内核工具调用/结果 parts（映射为面板工具协议）
  toolParts?: ReadonlyArray<YuanMessagePart>;
  // info 用户消息附件（映射为面板文件 chip）
  files?: ReadonlyArray<Pick<FileUIPart, 'name' | 'path'>>;
  // info 本条消息 Token 用量
  tokenUsage?: YunaPanelTokenUsage;
}

// info 旧内核待审批工具（与 useAiChat/useChatWithHistory 结构一致）
export interface YunaPanelPendingApproval {
  // info 审批唯一标识
  approvalId: string;
  // info 工具调用唯一标识
  toolCallId?: string;
  // info 工具名称
  toolName: string;
  // info 工具参数
  toolArgs?: Record<string, unknown>;
  // info 工具所属服务器名称
  serverName?: string;
}

// info 宿主会话列表项
export interface YunaPanelSessionItem {
  // info 会话唯一标识
  id: string;
  // info 会话标题
  title: string;
}

// info 编辑重发签名：可见锚点 + 编辑后的文本/片段 + 可选模型
export type YunaChatEditResend = (
  visibleIndex: number,
  text: string,
  modelId?: string,
  segments?: YunaPanelSendSegments,
) => void | Promise<void>;

// info 宿主侧对话数据源：只暴露面板渲染与发送必需的真实能力
export interface YunaPanelChatSource {
  // info 当前会话的持久化消息
  messages: ReadonlyArray<YunaPanelChatMessage>;
  // info 是否正在等待模型输出
  isStreaming: boolean;
  // info 发送一条消息并透传模型 id 与结构化片段（片段保留知识库/文件/图片元数据）
  sendMessage: (
    text: string,
    modelId?: string,
    segments?: YunaPanelSendSegments,
  ) => void | Promise<void>;
  // info 从指定可见用户消息锚点编辑重发（宿主未提供时面板回落普通发送）
  editResend?: YunaChatEditResend;
  // info 中止当前生成（返回 Promise 时界面在请求期间展示 loading）
  stopGeneration: () => void | Promise<void>;
  // info 当前活跃会话标识（无会话时为空）
  activeSessionId?: string | null;
  // info 新建会话（宿主未提供时不展示新会话入口）
  createSession?: () => void | Promise<void>;
  // info 可切换的历史会话列表
  sessions?: ReadonlyArray<YunaPanelSessionItem>;
  // info 切换会话（异步期间宿主展示 loading）
  selectSession?: (id: string) => void | Promise<void>;
  // info 会话列表加载中
  sessionsLoading?: boolean;
  // info 旧内核待审批工具列表（首个映射为面板审批卡）
  pendingApprovals?: ReadonlyArray<YunaPanelPendingApproval>;
  // info 批准指定审批（回写旧内核，流继续）
  approveApproval?: (approvalId: string) => void;
  // info 拒绝指定审批
  denyApproval?: (approvalId: string) => void;
  // info 始终允许该工具（旧内核支持时提供）
  alwaysAllowApproval?: (approvalId: string) => void;
  // info 旧内核流式错误文案（映射为失败气泡与重试入口）
  errorMessage?: string | null;
  // info 从指定用户消息重新生成并透传模型 id（失败重试优先走该能力）
  regenerateFrom?: (messageId: string, modelId?: string) => void;
  // info 判断锚点是否在当前内核可用（历史-only 锚点需降级为重发）
  canRegenerateFrom?: (messageId: string) => boolean;
  // info 当前输入模式（宿主未提供时回落面板本地状态）
  composerMode?: YunaPanelProps['composerMode'];
  // info 切换输入模式（缺省时由面板本地状态承载 UI，不参与发送）
  setComposerMode?: (mode: YunaPanelProps['composerMode']) => void;
}

// info 原生 yuna 会话运行态：终端入口直接消费 thread 消息与 chat 事件，不再经旧内核投影
export interface YunaPanelNativeRuntime {
  // info 当前线程持久化消息（yuna ChatMessage 结构）
  persistedMessages: YunaPanelProps['persistedMessages'];
  // info 消息列表所属线程
  messagesThreadId: string | null;
  // info 当前线程
  currentId: string | null;
  // info 是否正在等待模型输出
  awaitingReply: boolean;
  // info 最后一轮 Token 用量
  lastTurnUsage: YunaPanelProps['lastTurnUsage'];
  // info 各线程思考耗时
  thoughtSecondsByThread: Record<string, number>;
  // info 流式开始时间引用
  streamStartedAtRef: YunaPanelProps['streamStartedAtRef'];
  // info 首 token 时间引用
  firstTokenAtRef: YunaPanelProps['firstTokenAtRef'];
  // info 面板审批卡数据源（tool_approval_request）
  toolApprovalRequest: YunaPanelProps['toolApprovalRequest'];
  // info 审批决策回写
  respondToolApproval: YunaPanelProps['respondToolApproval'];
  // info cfg 写审批卡与回写
  cfgApprovalRequest?: YunaPanelProps['cfgApprovalRequest'];
  respondCfgApproval?: YunaPanelProps['respondCfgApproval'];
  cfgApprovalSubmitting?: YunaPanelProps['cfgApprovalSubmitting'];
  // info 用户输入请求与回写
  userInputRequest?: YunaPanelProps['userInputRequest'];
  onUserInputSubmit?: YunaPanelProps['onUserInputSubmit'];
  // info 错误上限确认与回写
  mistakeLimitRequest?: YunaPanelProps['mistakeLimitRequest'];
  respondMistakeLimit?: YunaPanelProps['respondMistakeLimit'];
  // info 首包预警与回写
  firstChunkGateRequest?: YunaPanelProps['firstChunkGateRequest'];
  respondFirstChunkGate?: YunaPanelProps['respondFirstChunkGate'];
  // info 失败轮重试入口
  onRetryFailedAssistant?: YunaPanelProps['onRetryFailedAssistant'];
  // info 当前线程模型覆盖（空=回落全局默认）
  currentThreadModelId?: string;
  // info 写入当前线程模型覆盖并刷新列表
  setCurrentThreadModelId?: (modelId: string) => void | Promise<void>;
  // info 面板输入模式（原生会话默认 ask）
  composerMode?: YunaPanelProps['composerMode'];
  // info 宿主常驻的知识库选择（发送时与内联 chip 合并去重）
  selectedKnowledgeBaseIds?: number[];
}

// info useYunaPanelProps 的输入参数
export interface UseYunaPanelPropsParams {
  // info 宿主真实对话数据源
  chat: YunaPanelChatSource;
  // info 原生 yuna 运行态（提供时跳过旧内核消息投影）
  native?: YunaPanelNativeRuntime;
  // info 当前工作区/终端目录
  workspacePath?: string;
  // info 点击消息内文件引用时的打开回调
  onOpenWorkspaceFile?: (rel: string) => void;
  // info 输入区锁定（快捷指令建会等宿主忙碌期间禁止发送，防并发建会）
  composerLocked?: boolean;
  // info 当前模型是否支持图片输入（缺省不允许，避免把图片发给非视觉模型）
  imageUploadSupported?: boolean;
  // info 本轮联网搜索开关（宿主受控；缺省不展示切换行）
  webSearch?: boolean;
  // info 切换联网搜索开关
  onWebSearchChange?: (next: boolean) => void;
}

// info 面板公共插槽由宿主注入，这里只产出其余必填 props
export type YunaPanelProps = Omit<
  AgentChatPanelProps,
  'layout' | 'headerExtra' | 'senderPrefix' | 'aboveMessages' | 'footer'
> & {
  // info 选择模型回调（写 yuna 设置并同步旧内核发送字段；返回 Promise 时界面展示保存 loading）
  onModelChange?: (modelId: string) => void | Promise<void>;
};

// info 单个发送片段（与 yuna ComposerSegment 契约同口径）
export type YunaPanelSendSegment = ComposerSegment;

// info 发送片段列表
export type YunaPanelSendSegments = YunaPanelSendSegment[];

// info 壳上下文 Provider 的完整参数（由真实 yuna hooks 组装，children 由宿主渲染时注入）
export type YunaShellProviderProps = Omit<
  ComponentProps<typeof import('../../../../packages/ide/src/features/yuna/panelEntry').AppShellProviders>,
  'children'
>;

// info useYunaShellProviders 的输入参数
export interface UseYunaShellProvidersParams {
  // info 主应用当前主题，用于作用域配色与外观默认值
  theme: Theme;
  // info 当前工作区/终端目录
  workspacePath?: string;
}

// info 面板组件类型引用，保证适配层与 panelEntry 契约同口径
export type YunaAgentChatPanel = typeof AgentChatPanel;

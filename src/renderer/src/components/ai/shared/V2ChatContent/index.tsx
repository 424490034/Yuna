// info V2ChatContent — 新架构编排组件（精简版，接口兼容旧 AiChatPanelProps）
// info 外部 Props 与旧 AiChatPanelProps 兼容，内部使用 Messages + Inputbar + Context 体系
// info 操作回调通过 XBubbleFooterActionContext 传递，在 V2ChatContent 层将 V2ChatOverrides 映射为 XBubbleFooterActions

import { useCallback, useMemo, useState, type JSX } from 'react';
import styled from 'styled-components';
import { Messages } from '../Messages';
import ConversationComposerSlot from '../Messages/Inputbar/composer/ConversationComposerSlot';
import type { ComposerContextValue } from '../Messages/Inputbar/composer/ComposerContext';
import { ChatHomeComposer } from '../Messages/Inputbar/composer/variants/ChatComposer';
import type { AssistantOption } from '../Messages/Inputbar/composer/variants/chat/ChatConversationControls';
import { useSubagentList } from '../../../../apis/aiRuntime/subagent';
import { ChatWriteProvider } from '../Messages/Inputbar/composer/ChatWriteContext';
import type { ChatWriteEditOptions } from '../Messages/Inputbar/composer/ChatWriteContext';
import { MessageEditingProvider } from '../Messages/Inputbar/composer/MessageEditingContext';
import { QuickPanelProvider } from '../Messages/Inputbar/composer/quickPanel/QuickPanelProvider';
import type { CherryMessagePart } from '../Messages/Inputbar/composer/variants/chat/messageEditingDraft';
import { getKnowledgeBaseIdsFromParts } from '../Messages/Inputbar/composer/adapter/modelUtils';
// info 主题化反馈实例（message 跟随局部主题）
import { useAiSharedStatic } from '../providers/useAiSharedStatic';
import type {
  PersistentMessage,
  PersistentMessagePart,
} from '../../../../../../main/utils/aiRuntime/core/session/types';
import { useEdgeAIMessagesCreateSibling } from '../../../../apis/aiRuntime/edge';
import {
  PartsProvider,
  RefreshProvider,
  SiblingsProvider,
  V2ChatOverridesProvider,
  ToolApprovalProvider,
  ChatContextProvider,
  TranslationOverlaySetterProvider,
  ProcessVisibilityProvider,
  useTranslationOverlay,
} from '../context';
import { useTopicMessages } from '../hooks/useTopicMessages';
import { useV2RenderingPipeline } from '../hooks/useV2RenderingPipeline';
import { useV2ChatOverrides } from '../hooks/useV2ChatOverrides';
import { useTopicMessagesCache } from '../hooks/useTopicMessagesCache';
import { useChatStore } from '../../../../features/openclaw/stores/chat';
import { getAgentIdFromSessionKey } from '../../../../features/openclaw/stores/chat/session-key-utils';
import { useExecutionOverlay } from '../hooks/useExecutionOverlay';
import type {
  ExecutionOverlayApi,
  ActiveExecution,
  ExecutionFinishEvent,
} from '../hooks/useExecutionOverlay';
import type { YuanUIMessage } from '../types/message';
import type { YuanMessagePart, FilePart } from '../types/parts';
import type { FileUIPart } from '../Messages/Inputbar/types';
import type { AiChatPanelConfig } from '../AiChatPanel/types';
// info AiChatMessage 统一从 useAiChat 导入（避免同名类型冲突）
import type { AiChatMessage } from '../hooks/useAiChat';
// info 复用项目已有的本地路径转 file:// URL 工具（含 encodeURI 编码，安全处理中文/特殊字符文件名）
import { filePathToFileUrl } from '../../AIMedia/utils/fileUrl';
// info file:// URL 解码回本地路径（filePathToFileUrl 的逆操作）
const fileUrlToFilePath = (url: string): string => {
  if (!url.startsWith('file://')) return '';
  let raw = url.slice('file://'.length);
  if (raw.startsWith('/') && /^\/[A-Za-z]:/.test(raw)) {
    // info Windows 盘符路径：file:///C:/xxx → C:/xxx
    raw = raw.slice(1);
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

// info 从消息部件中提取文件附件，转为 FileUIPart（本地路径优先，base64 回退）
// info 供 handleSend 与 forkAndResend 复用，保证编辑重发与普通发送的文件链路一致
const extractFileUIParts = (parts: readonly CherryMessagePart[]): FileUIPart[] => {
  const fileUIParts: FileUIPart[] = [];
  for (const part of parts) {
    if (part.type !== 'file' && part.type !== 'image') continue;
    const filePath = fileUrlToFilePath(part.url);
    fileUIParts.push({
      name: part.filename || '',
      type: part.mediaType || 'application/octet-stream',
      uid: `${Date.now()}-${fileUIParts.length}`,
      size: 0,
      ...(filePath ? { path: filePath } : { data: part.url }),
    });
  }
  return fileUIParts;
};

// info 将 CherryMessagePart 转换为 YuanMessagePart（持久化部件结构）
// info 文本与文件部件可编辑保存，其余部件类型原样跳过
const cherryPartToYuanPart = (
  part: CherryMessagePart,
  index: number,
  messageId: string,
): YuanMessagePart | null => {
  if (part.type === 'text') {
    return {
      type: 'text',
      text: part.text,
      id: `${messageId}-text-${index}`,
      timestamp: Date.now(),
    };
  }
  if (part.type === 'file' || part.type === 'image') {
    return {
      type: 'file',
      url: part.url,
      mediaType: part.mediaType || 'application/octet-stream',
      filename: part.filename,
      id: `${messageId}-file-${index}`,
      timestamp: Date.now(),
    } as FilePart;
  }
  return null;
};

// info 将 CherryMessagePart 列表转换为可持久化的 YuanMessagePart 列表
const cherryPartsToYuanParts = (
  parts: readonly CherryMessagePart[],
  messageId: string,
): YuanMessagePart[] => {
  const result: YuanMessagePart[] = [];
  parts.forEach((part, index) => {
    const converted = cherryPartToYuanPart(part, index, messageId);
    if (converted) result.push(converted);
  });
  return result;
};
// info XBubbleFooter 操作回调 Context — 解耦操作回调与 props 传递
import { XBubbleFooterActionProvider } from '../Messages/components/XBubble/XBubbleFooterActionContext';
import type { XBubbleFooterActions } from '../Messages/components/XBubble/XBubbleFooterActionContext';
// info 传输层 — SSEChatTransport 用于流式覆盖层
import type { SSEChatTransport } from '../transport/SSEChatTransport';
// info AiDisplayToggle — 思考/工具调用显隐切换按钮组
import { AiDisplayToggle } from '../AiDisplayToggle';

// info V2ChatContent Props（兼容旧 AiChatPanelProps）
export interface V2ChatContentProps {
  // info 旧 AiChatPanel 配置（提取所需字段）
  config: AiChatPanelConfig;
  // info Feature 类型（edge/terminal/desktop/wallpaper/app），决定 @ 引用等会话请求的作用域
  featureType?: 'edge' | 'terminal' | 'desktop' | 'wallpaper' | 'app';
  // info 消息列表（旧 ChatMessage 格式）
  messages: AiChatMessage[];
  // info 是否流式中
  isStreaming: boolean;
  // info 对话错误
  error: string | null;
  // info 发送消息
  onSendMessage: (
    message: string,
    modelId?: string,
    capabilities?: Record<string, unknown>,
  ) => void;
  // info 停止生成
  onStopGeneration: () => void;
  // info 删除消息回调（终端 AI 等无 SWR 场景使用，优先于 SWR delete）
  onDeleteMessage?: (messageId: string) => void;
  // info V2 话题 ID（用于 SWR 加载历史，不传则自动生成）
  topicId?: string;
  // info 消息 DB 端点（用于 SWR 加载历史消息）。终端 AI 等本地状态管理场景应设为 null 跳过 DB 加载
  messagesEndpoint?: string | null;
  // info 选中的知识库 ID 列表
  knowledgeBaseIds?: number[];
  // info 知识库选项列表（用于知识库选择器展示）
  knowledgeBaseOptions?: Array<{ id: number; name: string }>;
  // info 知识库选中变化回调
  onKnowledgeBaseIdsChange?: (ids: number[]) => void;
  // info 是否显示运行时模式切换按钮（默认 true，Edge 等场景传 false 隐藏）
  showPermissionModeToggle?: boolean;
  // info 重新生成分支策略：'sibling'（默认，渲染端创建 user 分支）| 'anchor'（对齐 cherry regenerate-message，主进程建 assistant 分支）
  regenerateMode?: 'sibling' | 'anchor';
  // info 原位重发回调（anchor 模式优先使用，由 useAiChat.regenerateFrom 提供，UI 原位替换无重复气泡）
  onRegenerateFrom?: (anchorMessageId: string) => void;
  // info Composer 覆盖层上下文（工具审批等场景替换主 Inputbar）
  composerContext?: ComposerContextValue;
  // info 活跃执行列表（用于流式覆盖层）
  activeExecutions?: readonly ActiveExecution[];
  // info SSE 传输实例（用于流式覆盖层）
  transport?: SSEChatTransport;
  // info 执行结束回调
  onExecutionFinish?: (
    executionId: string,
    event: ExecutionFinishEvent,
  ) => void;
  // info 思考/工具显隐受控值（由外部 ChatShellHeader 注入；未提供时内部管理并渲染悬浮竖排按钮）
  showThinking?: boolean;
  showTools?: boolean;
  onToggleThinking?: () => void;
  onToggleTools?: () => void;
}

// info V2ChatContent 内部布局 — 跟随主题动态切换深浅色
// info 通过 CSS 变量 + useAiSharedThemeContext 实现，避免硬编码深色背景导致割裂
const V2Layout = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: var(--background);
  color: var(--foreground);
`;

// info 居中内容容器（参考 NarrowLayout，限制最大宽度避免大屏内容过宽）
const CenterContainer = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  width: 100%;
  max-width: 800px;
  margin-left: auto;
  margin-right: auto;
  align-self: center;
  padding: 0 16px;
  box-sizing: border-box;

  @media (min-width: 1440px) {
    max-width: 840px;
  }
`;

// info 消息区域（flex-1 填满剩余空间，overflow-y: auto 确保滚动容器高度正确计算）
const MessageArea = styled.div`
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
`;

// info 消息区域头部控制栏 — 绝对定位在右上角，悬浮于消息列表之上
const MessageAreaHeader = styled.div`
  position: absolute;
  top: 0;
  right: 0;
  z-index: 10;
  display: flex;
  justify-content: flex-end;
  padding: 8px 8px 0 0;
  pointer-events: none;

  & > * {
    pointer-events: auto;
  }
`;

// info 输入区域（固定在底部，theme-aware 背景色）
const InputArea = styled.div`
  flex-shrink: 0;
  background: var(--card);
  border-radius: 12px 12px 0 0;
  margin-top: 8px;
`;

// info 错误提示横幅（限流/服务端错误时展示，显眼且可关闭性质的视觉）
const ErrorBanner = styled.div`
  padding: 10px 16px;
  background: var(--error);
  color: var(--text-on-primary, #ffffff);
  font-size: 13px;
  text-align: center;
  font-weight: 600;
  border-radius: 4px;
  margin: 8px 12px;
`;

/**
 * V2ChatContent — 新架构编排组件。
 *
 * 将 F18(类型) + F19(传输) + F20(Hooks) + F21(组件) + F22(Context) +
 * F27(Messages增强) + F28(ToolApproval+多选) + F29(渲染管线) + F30(翻译覆盖) 整合为
 * 一个与旧 AiChatPanel 接口完全兼容的替换组件。
 *
 * 使用方式：
 *   // 旧方式
 *   <AiChatPanel config={config} messages={messages} ... />
 *
 *   // 新方式（一行替换）
 *   <V2ChatContent config={config} messages={messages} ... />
 */
// info V2 模式开关（默认 true，可通过环境变量 USE_V2_CHAT=false 关闭回退到旧组件）
// info 打包后 renderer 无 process 对象（nodeIntegration=false），需兼容：process 不存在时仍默认启用 V2
const USE_V2_CHAT =
  typeof process === 'undefined' || process.env?.['USE_V2_CHAT'] !== 'false';

export function V2ChatContent(props: V2ChatContentProps): JSX.Element {
  const {
    config,
    featureType,
    messages: oldMessages,
    isStreaming,
    error,
    onSendMessage,
    onStopGeneration,
    topicId,
    messagesEndpoint,
    onDeleteMessage,
    knowledgeBaseIds,
    knowledgeBaseOptions,
    onKnowledgeBaseIdsChange,
    showPermissionModeToggle,
    regenerateMode,
    onRegenerateFrom,
    composerContext,
    activeExecutions,
    transport,
    onExecutionFinish,
    showThinking: controlledShowThinking,
    showTools: controlledShowTools,
    onToggleThinking: controlledOnToggleThinking,
    onToggleTools: controlledOnToggleTools,
  } = props;

  // info 话题 ID（默认从 config 提取或使用时间戳占位符，用 useMemo 稳定引用）
  const topic = useMemo(() => topicId ?? `chat-${Date.now()}`, [topicId]);

  // info V2 模式未启用 → 回退
  if (!USE_V2_CHAT) {
    return <>{/* info V2 关闭时由调用方自行渲染旧组件 */}</>;
  }

  return (
    <ToolApprovalProvider>
      <ChatContextProvider>
        <TranslationOverlaySetterProvider>
          <V2ChatContentInner
            topic={topic}
            config={config}
            featureType={featureType}
            oldMessages={oldMessages}
            isStreaming={isStreaming}
            error={error}
            onSendMessage={onSendMessage}
            onStopGeneration={onStopGeneration}
            messagesEndpoint={messagesEndpoint}
            onDeleteMessage={onDeleteMessage}
            knowledgeBaseIds={knowledgeBaseIds}
            knowledgeBaseOptions={knowledgeBaseOptions}
            onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange}
            showPermissionModeToggle={showPermissionModeToggle}
            regenerateMode={regenerateMode}
            onRegenerateFrom={onRegenerateFrom}
            composerContext={composerContext}
            activeExecutions={activeExecutions}
            transport={transport}
            onExecutionFinish={onExecutionFinish}
            showThinking={controlledShowThinking}
            showTools={controlledShowTools}
            onToggleThinking={controlledOnToggleThinking}
            onToggleTools={controlledOnToggleTools}
          />
        </TranslationOverlaySetterProvider>
      </ChatContextProvider>
    </ToolApprovalProvider>
  );
}

// info 内部组件 Props
interface V2ChatContentInnerProps {
  topic: string;
  config: AiChatPanelConfig;
  featureType?: 'edge' | 'terminal' | 'desktop' | 'wallpaper' | 'app';
  oldMessages: AiChatMessage[];
  isStreaming: boolean;
  error: string | null;
  onSendMessage: (
    message: string,
    modelId?: string,
    capabilities?: Record<string, unknown>,
  ) => void;
  onStopGeneration: () => void;
  // info 消息 DB 端点，null 表示跳过 SWR（终端 AI 等纯本地状态场景）
  messagesEndpoint?: string | null;
  // info 删除消息回调（无 SWR 场景使用）
  onDeleteMessage?: (messageId: string) => void;
  // info 选中的知识库 ID 列表
  knowledgeBaseIds?: number[];
  // info 知识库选项列表（用于知识库选择器展示）
  knowledgeBaseOptions?: Array<{ id: number; name: string }>;
  // info 知识库选中变化回调
  onKnowledgeBaseIdsChange?: (ids: number[]) => void;
  // info 是否显示运行时模式切换按钮
  showPermissionModeToggle?: boolean;
  // info 重新生成分支策略：'sibling'（默认）| 'anchor'（cherry regenerate-message 语义）
  regenerateMode?: 'sibling' | 'anchor';
  // info 原位重发回调（anchor 模式优先使用）
  onRegenerateFrom?: (anchorMessageId: string) => void;
  // info Composer 覆盖层上下文（工具审批等场景替换主 Inputbar）
  composerContext?: ComposerContextValue;
  // info 活跃执行列表（用于流式覆盖层）
  activeExecutions?: readonly ActiveExecution[];
  // info SSE 传输实例（用于流式覆盖层）
  transport?: SSEChatTransport;
  // info 执行结束回调
  onExecutionFinish?: (
    executionId: string,
    event: ExecutionFinishEvent,
  ) => void;
  // info 思考/工具显隐受控值（由外部 ChatShellHeader 注入；未提供时内部管理并渲染悬浮竖排按钮）
  showThinking?: boolean;
  showTools?: boolean;
  onToggleThinking?: () => void;
  onToggleTools?: () => void;
}

/**
 * V2ChatContentInner — 消费所有 Context 的内部渲染组件。
 *
 * 必须在 ToolApprovalProvider / ChatContextProvider / TranslationOverlaySetterProvider 内部使用。
 */
function V2ChatContentInner({
  topic,
  config,
  featureType,
  oldMessages,
  isStreaming,
  error,
  onSendMessage,
  onStopGeneration,
  messagesEndpoint,
  onDeleteMessage,
  knowledgeBaseIds,
  knowledgeBaseOptions: _knowledgeBaseOptions,
  onKnowledgeBaseIdsChange,
  showPermissionModeToggle,
  regenerateMode,
  onRegenerateFrom,
  composerContext,
  activeExecutions,
  transport,
  onExecutionFinish,
  showThinking: controlledShowThinking,
  showTools: controlledShowTools,
  onToggleThinking: controlledOnToggleThinking,
  onToggleTools: controlledOnToggleTools,
}: V2ChatContentInnerProps): JSX.Element {
  // info 查找最后一条 assistant 消息 ID，仅将其标记为 pending（避免所有旧消息隐藏）
  const lastAssistantId = useMemo(() => {
    const aiMsgs = oldMessages.filter((m) => m.role === 'assistant');
    return aiMsgs.length > 0 ? aiMsgs[aiMsgs.length - 1].id : null;
  }, [oldMessages]);

  // info 将旧 AiChatMessage 数组转换为 YuanUIMessage 数组
  // info 包含 thinking 字段的 assistant 消息会生成 reasoning part（用于思考链渲染）
  const yuanMessages = useMemo<YuanUIMessage[]>(
    () =>
      oldMessages.map((m) => {
        const thinking = (m as { thinking?: string }).thinking;
        const tokenUsage = (
          m as {
            tokenUsage?: {
              inputTokens: number;
              outputTokens: number;
              cachedTokens: number;
              reasoningTokens: number;
              totalTokens: number;
            };
          }
        ).tokenUsage;
        // info 构建 parts：reasoning（如有）+ 工具调用/结果（结构化）+ text
        const toolParts = (m as { toolParts?: YuanMessagePart[] }).toolParts;
        const parts: YuanMessagePart[] = [];
        if (thinking) {
          parts.push({
            type: 'reasoning' as const,
            text: thinking,
            id: `${m.id}-reasoning`,
            timestamp: m.timestamp,
          });
        }
        // info 结构化工具调用/结果 → ThoughtChain 独立节点（替代旧的 thinking 内文本段）
        if (toolParts && toolParts.length > 0) {
          parts.push(...toolParts);
        }
        // info 用户消息附件 → FilePart（兼容 FileUIPart 和 AttachedFileInfo）
        if (m.role === 'user' && m.files && m.files.length > 0) {
          m.files.forEach((f) => {
            // info 优先 base64 data（剪贴板粘贴），否则本地路径转 file:// URL
            const fileData = (f as { data?: string }).data;
            const fileUrl =
              fileData || (f.path ? filePathToFileUrl(f.path) : '');
            if (!fileUrl) return;
            parts.push({
              type: 'file' as const,
              url: fileUrl,
              mediaType: f.type || 'application/octet-stream',
              filename: f.name,
              path: f.path,
              id: f.uid || `${m.id}-file-${parts.length}`,
              timestamp: m.timestamp,
            } as FilePart);
          });
        }
        parts.push({
          type: 'text' as const,
          text: m.content,
          id: `${m.id}-text`,
          timestamp: m.timestamp,
        });
        // info 最后一条 assistant 消息：有内容 → success，无内容 → pending（loading 骨架）
        const isLastAssistant =
          m.role === 'assistant' && m.id === lastAssistantId;
        const hasContent = m.content && m.content.length > 0;
        return {
          id: m.id,
          role: m.role,
          content: m.content,
          parts: parts as YuanUIMessage['parts'],
          metadata: {
            status:
              isStreaming && isLastAssistant && !hasContent
                ? ('pending' as const)
                : ('success' as const),
            // info 透传 Token 用量到 metadata，供消息底部展示
            ...(tokenUsage
              ? {
                  totalTokens: tokenUsage.totalTokens,
                  promptTokens: tokenUsage.inputTokens,
                  completionTokens: tokenUsage.outputTokens,
                }
              : {}),
          },
          createdAt: m.timestamp,
          updatedAt: m.timestamp,
        };
      }),
    [oldMessages, isStreaming, lastAssistantId],
  );

  // info 判断是否启用 DB 消息加载（终端 AI 等纯本地状态管理场景禁用）
  const useDbMessages = messagesEndpoint !== null;
  const dbEndpoint = messagesEndpoint ?? '/api/ai/edge/messages';

  // info 使用 useTopicMessages 获取 SWR 分页消息列表（仅 DB 模式启用）
  const {
    uiMessages: loadedMessages,
    siblingsMap: _siblingsMap,
    refresh: _swrRefresh,
    loadOlder: _swrLoadOlder,
    hasOlder: _swrHasOlder,
    addOptimisticMessage,
    mutate,
  } = useTopicMessages(topic, dbEndpoint, !useDbMessages);

  // info DB 禁用时提供空实现（useMemo 稳定引用，避免下游 useMemo 无效重复计算）
  const loadedMessagesFinal = useMemo(
    () => (useDbMessages ? loadedMessages : ([] as YuanUIMessage[])),
    [useDbMessages, loadedMessages],
  );
  // info refresh 稳定引用（useMemo 包裹，避免条件分支导致 useCallback 依赖每次渲染变化）
  const refresh = useMemo(
    () => (useDbMessages ? _swrRefresh : (async () => [] as YuanUIMessage[])),
    [useDbMessages, _swrRefresh],
  );
  const loadOlder = useDbMessages ? _swrLoadOlder : () => {};
  const hasOlder = useDbMessages ? _swrHasOlder : false;

  // info chat overrides 由 useV2ChatOverrides 构建，通过 V2ChatOverridesProvider 向下传递

  // info 构建消息缓存工具集
  const topicMessagesCache = useTopicMessagesCache({ topicId: topic, mutate });

  // info 获取翻译覆盖层（读侧）
  const translationOverlay = useTranslationOverlay();
  const translationMap = translationOverlay?.translationMap;

  // info 选择最优渲染消息：DB 优先，DB 禁用时直接用 props 消息
  const displayMessages = useMemo<YuanUIMessage[]>(() => {
    if (!useDbMessages) return yuanMessages;
    return loadedMessagesFinal.length > 0 ? loadedMessagesFinal : yuanMessages;
  }, [loadedMessagesFinal, yuanMessages, useDbMessages]);

  // info 流式执行 overlay（消息 ID → 实时 parts）
  // info F29: 使用 useExecutionOverlay 管理流式 overlay
  const executionOverlayApi: ExecutionOverlayApi = useExecutionOverlay(
    topic,
    activeExecutions ?? [],
    displayMessages,
    transport ?? null,
    { onFinish: onExecutionFinish },
  );
  const streamingOverlay = useMemo<Record<string, YuanMessagePart[]>>(
    () => (activeExecutions && transport ? executionOverlayApi.overlay : {}),
    [activeExecutions, transport, executionOverlayApi.overlay],
  );

  // info 使用 V2 渲染管线合并 DB parts + 流式 overlay + 翻译覆盖层
  const { mergedPartsMap } = useV2RenderingPipeline({
    uiMessages: displayMessages,
    streamingOverlay,
    topicId: topic,
    selectedModelId: config.sender.selectedModelId,
    translationMap,
  });

  // info 构造流式状态映射（用于 PartsProvider 的 isStreaming 感知）
  const isStreamingMap = useMemo<Record<string, boolean>>(
    () => (isStreaming ? { [topic]: true } : {}),
    [isStreaming, topic],
  );

  // info 构建 V2 Chat 操作覆盖器（regenerate / resend / delete / pause / refresh / setActiveBranch）
  const { overrides } = useV2ChatOverrides({
    uiMessages: displayMessages,
    onSendMessage,
    onStopGeneration,
    refresh,
    topicMessagesCache,
    localDeleteMessage: onDeleteMessage,
    topicId: topic,
    regenerateMode,
    onRegenerateFrom,
  });

  // info 分支创建 API（编辑用户消息后 forkAndResend 使用）
  const { createSibling: createSiblingApi } = useEdgeAIMessagesCreateSibling();

  // info 主题化消息提示实例（跟随局部主题，避免静态调用逃逸 Provider）
  const { message } = useAiSharedStatic();

  // info 构建 XBubbleFooterActions — 将 V2ChatOverrides 映射为 XBubbleFooter 操作回调
  // info 通过 XBubbleFooterActionProvider 向下传递，避免 props 层层传递
  const footerActions = useMemo<XBubbleFooterActions>(
    () => ({
      // info 复制 — 剪贴板写入由 XBubbleFooter/MessageMenuBar 内联完成，此处提供复制成功反馈
      onCopy: () => {
        message.success('已复制到剪贴板');
      },
      // info 重新生成 — 映射到 V2ChatOverrides.regenerate
      onRegenerate: (msg: YuanUIMessage) => {
        overrides.regenerate(msg.id);
      },
      // info 编辑 — 进入编辑模式由 XMessageList 本地状态管理，此处为 fallback
      onEdit: (msg: YuanUIMessage) => {
        console.warn(
          '[V2ChatContent] edit 进入编辑模式由 XMessageList 本地管理',
          msg.id,
        );
      },
      // info 删除 — 映射到 V2ChatOverrides.deleteMessage
      onDelete: (msg: YuanUIMessage) => {
        overrides.deleteMessage(msg.id);
      },
      // info 暂停 — 映射到 V2ChatOverrides.pause
      onPause: () => {
        overrides.pause();
      },
      // info 新建分支 — SiblingNavigator 的 + 按钮，映射到 V2ChatOverrides.regenerate
      onNewBranch: (messageId: string) => {
        overrides.regenerate(messageId);
      },
    }),
    [overrides, message],
  );

  // info 发送消息处理 — 适配 ChatHomeComposer onSend 签名（文本 + 可选 options）
  // info userMessageParts 中包含文件等附件，提取 FileUIPart 透传给 onSendMessage（触发 useAiChat 内置 OCR），并乐观追加到 SWR 缓存
  const handleSend = useCallback(
    async (
      text: string,
      options?: {
        userMessageParts?: CherryMessagePart[];
        reasoningEffort?: string;
        fastMode?: boolean;
        webSearch?: boolean;
        permissionMode?: 'default' | 'plan';
        planModelId?: string;
        smallModelId?: string;
        // info 参考项目路径(cwd,来自 $ workspace token)
        cwd?: string;
      },
    ) => {
      // info 从 userMessageParts 提取文件附件，转为 FileUIPart（本地路径优先，base64 回退）
      const fileUIParts = extractFileUIParts(options?.userMessageParts ?? []);

      // info 从 userMessageParts 提取知识库作用域 ID（withKnowledgeScopePart 注入 data-knowledge-scope 部件）
      const knowledgeBaseIds = getKnowledgeBaseIdsFromParts(
        options?.userMessageParts ?? [],
      );

      // info 通过 body 传递能力标记
      const capabilities: Record<string, unknown> = {};
      if (options?.reasoningEffort)
        capabilities.reasoningEffort = options.reasoningEffort;
      if (options?.fastMode) capabilities.fastMode = true;
      if (options?.webSearch) capabilities.webSearch = true;
      if (options?.permissionMode)
        capabilities.permissionMode = options.permissionMode;
      if (options?.planModelId) capabilities.planModelId = options.planModelId;
      if (options?.smallModelId) capabilities.smallModelId = options.smallModelId;
      if (options?.cwd) capabilities.cwd = options.cwd;
      if (fileUIParts.length > 0) capabilities.files = fileUIParts;
      // info 知识库 ID 进入请求 body（后端 knowledgeBaseIds 字段，限制知识库工具搜索范围）
      if (knowledgeBaseIds?.length) capabilities.knowledgeBaseIds = knowledgeBaseIds;
      onSendMessage(
        text,
        config.sender.selectedModelId,
        Object.keys(capabilities).length > 0 ? capabilities : undefined,
      );

      // info 乐观追加用户消息到 SWR 缓存
      const optimisticId = `opt-${Date.now()}`;
      const optimisticParts: YuanMessagePart[] = [
        {
          type: 'text',
          text,
          id: `${optimisticId}-text`,
          timestamp: Date.now(),
        },
      ];
      // info 从 options.userMessageParts 中提取文件附件
      if (options?.userMessageParts) {
        for (const part of options.userMessageParts) {
          if (part.type === 'file' || part.type === 'image') {
            optimisticParts.push({
              type: 'file',
              url: part.url,
              mediaType: part.mediaType || 'application/octet-stream',
              filename: part.filename || '',
              id: `${optimisticId}-file-${optimisticParts.length}`,
              timestamp: Date.now(),
            } as FilePart);
          }
        }
      }
      await addOptimisticMessage({
        id: optimisticId,
        role: 'user',
        content: text,
        parts: optimisticParts,
        metadata: { status: 'success' },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    },
    [onSendMessage, addOptimisticMessage, config.sender.selectedModelId],
  );

  // info 编辑已发送消息（assistant 回复编辑保存）— 注入 ChatWriteProvider
  // info 将编辑后的 parts 乐观更新到 SWR 缓存并持久化到后端
  const handleChatEditMessage = useCallback(
    async (messageId: string, parts: CherryMessagePart[]) => {
      const yuanParts = cherryPartsToYuanParts(parts, messageId);
      // info 乐观更新缓存
      await topicMessagesCache.patchMessageInBranch(messageId, {
        parts: yuanParts as unknown as PersistentMessagePart[],
      });
      try {
        await topicMessagesCache.patchMessageTrigger(messageId, {
          parts: yuanParts,
        });
        void refresh();
      } catch (_err) {
        await topicMessagesCache.rollbackBranch();
      }
    },
    [topicMessagesCache, refresh],
  );

  // info 编辑用户消息后分支重发 — 注入 ChatWriteProvider
  // info 创建 sibling 分支并携带 parentAnchorId 发送 SSE，文件经 capabilities.files 透传
  const handleChatForkAndResend = useCallback(
    async (
      messageId: string,
      parts: CherryMessagePart[],
      options?: ChatWriteEditOptions,
    ) => {
      // info 提取编辑后的文本与文件附件
      const text = parts
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n');
      const fileUIParts = extractFileUIParts(parts);

      try {
        // info 1. 创建 sibling 分支
        const response = await createSiblingApi({
          id: messageId,
          content: text,
        });
        const { message: newMessage, siblingsGroup } = response.data.data;

        // info 2. 注入预留消息到 SWR 缓存
        topicMessagesCache.seedReservedMessages([
          newMessage,
          ...(siblingsGroup ?? []),
        ] as PersistentMessage[]);

        // info 3. 发送 SSE 流，携带 parentAnchorId 与编辑后的能力标记/文件
        const capabilities: Record<string, unknown> = {
          parentAnchorId: newMessage.id,
        };
        if (options?.reasoningEffort)
          capabilities.reasoningEffort = options.reasoningEffort;
        if (options?.fastMode) capabilities.fastMode = true;
        if (fileUIParts.length > 0) capabilities.files = fileUIParts;
        onSendMessage(text, config.sender.selectedModelId, capabilities);

        // info 4. 刷新消息列表
        void refresh();
      } catch (error) {
        console.error('Fork and resend failed:', error);
        await topicMessagesCache.rollbackBranch();
      }
    },
    [
      createSiblingApi,
      topicMessagesCache,
      onSendMessage,
      config.sender.selectedModelId,
      refresh,
    ],
  );

  // info 新增话题回调 — 由 ChatHomeComposer 的 onNewTopic 触发
  // info 调用 newSession 开启全新会话（与 ChatWriteProvider.startNewContext 行为一致）
  const newSession = useChatStore((s) => s.newSession);
  const handleNewTopic = useCallback(async () => {
    newSession();
  }, [newSession]);

  // info 创建空话题回调 — 由 ChatHomeComposer 的 onCreateEmptyTopic 触发
  // info 调用 newSession 开启全新会话
  const handleCreateEmptyTopic = useCallback(async () => {
    newSession();
  }, [newSession]);

  // info 助手切换回调 — 通过 switchSession 切换到新 agent 的会话
  const currentSessionKey = useChatStore((s) => s.currentSessionKey);
  const currentAgentId = useChatStore((s) => s.currentAgentId);
  const switchSession = useChatStore((s) => s.switchSession);
  const handleDraftAssistantChange = useCallback(
    async (assistantId: string | null) => {
      if (!assistantId) return;
      try {
        // info 在会话 key 中替换 agent ID（agent:<agentId>:<sessionPart>）
        // info agentId 可能含冒号（builtin:xxx / custom:xxx），需用共享解析函数定位前缀长度
        const currentAgent = getAgentIdFromSessionKey(currentSessionKey);
        const prefix = `agent:${currentAgent}:`;
        const sessionPart = currentSessionKey.startsWith(prefix)
          ? currentSessionKey.slice(prefix.length) || 'main'
          : 'main';
        switchSession(`agent:${assistantId}:${sessionPart}`);
      } catch {
        // 静默失败
      }
    },
    [currentSessionKey, switchSession],
  );

  // info 可切换助手列表（供 Composer 助手选择器使用）
  const [subagentListResult] = useSubagentList();
  const assistantOptions = useMemo<AssistantOption[]>(() => {
    const agents = subagentListResult?.data?.agents;
    if (!Array.isArray(agents)) return [];
    return agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      avatar: agent.avatar,
    }));
  }, [subagentListResult]);

  // info 当前会话选中的助手 ID（主 agent 不传入 composer，保持默认「选择助手」无助手模式）
  const activeAssistantId =
    currentAgentId && currentAgentId !== 'main' ? currentAgentId : undefined;

  // info V2 模式已在 V2ChatContent 外层判断，这里始终渲染 V2

  // info 思考/工具调用显隐控制状态（外部注入受控时使用外部值，否则内部管理）
  const [localShowThinking, setLocalShowThinking] = useState(true);
  const [localShowTools, setLocalShowTools] = useState(true);

  // info 是否受外部控制（ChatShellHeader 注入后，悬浮按钮交由头部常驻展示）
  const isVisibilityControlled =
    controlledShowThinking !== undefined ||
    controlledShowTools !== undefined ||
    controlledOnToggleThinking !== undefined ||
    controlledOnToggleTools !== undefined;

  // info 展示值：受控取外部，否则取内部状态
  const showThinking = isVisibilityControlled
    ? (controlledShowThinking ?? true)
    : localShowThinking;
  const showTools = isVisibilityControlled
    ? (controlledShowTools ?? true)
    : localShowTools;

  // info 切换思考展示（受控回调外部，否则内部翻转）
  const handleToggleThinking = useCallback(() => {
    if (controlledOnToggleThinking) {
      controlledOnToggleThinking();
    } else {
      setLocalShowThinking((prev) => !prev);
    }
  }, [controlledOnToggleThinking]);

  // info 切换工具展示（受控回调外部，否则内部翻转）
  const handleToggleTools = useCallback(() => {
    if (controlledOnToggleTools) {
      controlledOnToggleTools();
    } else {
      setLocalShowTools((prev) => !prev);
    }
  }, [controlledOnToggleTools]);

  return (
    <SiblingsProvider uiMessages={displayMessages}>
      <PartsProvider partsMap={mergedPartsMap} isStreaming={isStreamingMap}>
        <RefreshProvider onRefresh={refresh}>
          <V2ChatOverridesProvider value={overrides}>
            <ProcessVisibilityProvider
              showThinking={showThinking}
              showTools={showTools}
              onToggleThinking={handleToggleThinking}
              onToggleTools={handleToggleTools}
            >
              <V2Layout>
                {/* info 错误信息横幅 */}
                {error && <ErrorBanner>{error}</ErrorBanner>}
                {/* info 外部注入的额外错误信息 */}
                {config.extraErrors}

                {/* info 额外内容（上下文卡片、摘要等） */}
                {config.extraChatAreaContent}

                <CenterContainer>
                  {/* info 消息列表区域 — 包裹 XBubbleFooterActionProvider 提供操作回调 */}
                  <MessageArea>
                    {/* info 非受控（无外部头部注入）时渲染悬浮竖排圆形切换按钮，参考消息流图 icon 风格 */}
                    {!isVisibilityControlled && (
                      <MessageAreaHeader>
                        <AiDisplayToggle
                          vertical
                          showThinking={showThinking}
                          showTools={showTools}
                          onToggleThinking={handleToggleThinking}
                          onToggleTools={handleToggleTools}
                        />
                      </MessageAreaHeader>
                    )}
                    <XBubbleFooterActionProvider actions={footerActions}>
                      <Messages
                        topicId={topic}
                        messages={displayMessages}
                        isStreaming={isStreaming}
                        loadOlder={loadOlder}
                        hasOlder={hasOlder}
                        placeholder={{
                          welcomeTitle: config.placeholder.welcomeTitle,
                          welcomeDescription:
                            config.placeholder.welcomeDescription,
                          promptGroups: config.placeholder.promptGroups,
                          extractPromptText:
                            config.placeholder.extractPromptText,
                        }}
                        onPromptClick={(text) =>
                          onSendMessage(text, config.sender.selectedModelId)
                        }
                      />
                    </XBubbleFooterActionProvider>
                  </MessageArea>

                  {/* info 输入栏（固定在底部） */}
                  <InputArea>
                    {/* info 上下文区域（选定元素标签、整页上下文等） */}
                    {config.sender?.contextArea}
                    {/* info ConversationComposerSlot 包裹 ChatHomeComposer + Provider，覆盖层活跃时替换主输入栏 */}
                    <QuickPanelProvider>
                      <ConversationComposerSlot
                        composerContext={composerContext}
                        fallback={
                          <ChatWriteProvider
                            editMessage={handleChatEditMessage}
                            forkAndResend={handleChatForkAndResend}
                          >
                            <MessageEditingProvider>
                              <ChatHomeComposer
                                topicId={topic}
                                assistantId={activeAssistantId}
                                onSend={handleSend}
                                onNewTopic={handleNewTopic}
                                onCreateEmptyTopic={handleCreateEmptyTopic}
                                onDraftAssistantChange={
                                  handleDraftAssistantChange
                                }
                                assistantOptions={assistantOptions}
                                featureType={featureType}
                                showPermissionModeToggle={
                                  showPermissionModeToggle ?? true
                                }
                                knowledgeBaseIds={knowledgeBaseIds?.map(
                                  (id) => String(id),
                                )}
                                onKnowledgeBaseIdsChange={(ids: string[]) =>
                                  onKnowledgeBaseIdsChange?.(
                                    ids.map((id) => Number(id)),
                                  )
                                }
                              />
                            </MessageEditingProvider>
                          </ChatWriteProvider>
                        }
                      />
                    </QuickPanelProvider>
                  </InputArea>
                </CenterContainer>
              </V2Layout>
            </ProcessVisibilityProvider>
          </V2ChatOverridesProvider>
        </RefreshProvider>
      </PartsProvider>
    </SiblingsProvider>
  );
}

// info V2ChatContentChat — 使用 useChatWithHistory 管理 chat 状态的包装
export { V2ChatContentChat } from './V2ChatContentChat';
export type { V2ChatContentChatProps } from './V2ChatContentChat';

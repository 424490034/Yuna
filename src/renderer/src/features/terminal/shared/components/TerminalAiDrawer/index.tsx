// info 终端 AI 抽屉 — 共享 ResizableAiDrawer 壳 + yuna AgentChatPanel 终端适配
// info 壳（拖宽/宽度记忆/错误边界）保持不变，内容交由 TerminalPanel 装配
import { useMemo, type JSX } from 'react';
import { ResizableAiDrawer } from '../../../../../components/ai/shared/ResizableAiDrawer';
import type { UseAiChatResult } from '../../../../../components/ai/shared/hooks/useAiChat';
import type { TerminalConversationSessions } from './hooks/useTerminalConversationSessions';
import type { YunaPanelChatSource } from '../../../../ai/yunaPanel/types';
import { projectLegacyMessages } from '../../../../ai/yunaPanel/messageMapping';
import { TerminalPanel } from './adapters/TerminalPanel';
import type { TerminalAiMode } from './adapters/TerminalModeSelect';

// info 抽屉宽度本地持久化 key（同一用户的所有终端共享）
const DRAWER_WIDTH_STORAGE_KEY = 'terminal-ai-drawer-width';

// info 抽屉 Props（与既有调用方保持兼容）
interface TerminalAiDrawerProps {
  // info 抽屉可见性
  visible: boolean;
  // info 宿主真实对话状态
  chat: UseAiChatResult;
  // info 终端会话管理（新建会话入口）
  conversationSessions: TerminalConversationSessions;
  // info 自定义发送（首问自动建会；异步期间由快捷指令防重），透传模型 id
  customSendMessage?: (
    message: string,
    modelId?: string,
  ) => void | Promise<void>;
  // info 当前终端工作目录
  workspacePath?: string;
  // info 当前终端标题
  terminalTitle?: string;
  // info 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  mode?: TerminalAiMode;
  // info 模式切换回调
  onModeChange?: (mode: TerminalAiMode) => void;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 终端 AI 抽屉：仅保留壳与数据源适配，内容全部交给 yuna 面板
export function TerminalAiDrawer(props: TerminalAiDrawerProps): JSX.Element {
  const {
    visible,
    chat,
    conversationSessions,
    customSendMessage,
    workspacePath,
    terminalTitle,
    mode,
    onModeChange,
    onClose,
  } = props;

  // info 拆出稳定字段，避免 conversationSessions / chat 对象整体进入依赖
  const {
    messages,
    isStreaming,
    sendMessage: rawSendMessage,
    stopGeneration,
    chatError,
    pendingApprovals,
    approveApproval,
    denyApproval,
    alwaysAllowApproval,
    regenerateFrom,
  } = chat;
  const {
    activeSessionId,
    createNew,
    list: sessionList,
    loading: sessionsLoading,
    select: selectSession,
  } = conversationSessions;

  // info 真实发送回调：优先走首问自动建会包装，回退分支同样透传模型 id
  const sendMessage = useMemo<YunaPanelChatSource['sendMessage']>(
    () =>
      customSendMessage ??
      ((message: string, modelId?: string) => rawSendMessage(message, modelId)),
    [customSendMessage, rawSendMessage],
  );

  // info 统一投影旧内核消息（思考/工具/附件/用量与尾部空 assistant 过滤）
  const panelMessages = useMemo(
    () =>
      projectLegacyMessages(
        messages.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
          thinking: message.thinking,
          toolParts: message.toolParts,
          files: message.files,
          tokenUsage: message.tokenUsage,
        })),
      ),
    [messages],
  );

  // info 把旧对话内核适配为 yuna 面板所需的数据源
  const source = useMemo<YunaPanelChatSource>(
    () => ({
      messages: panelMessages,
      isStreaming,
      sendMessage,
      stopGeneration,
      activeSessionId: activeSessionId || null,
      createSession: createNew,
      sessions: (sessionList ?? []).map((session) => ({ id: session.id, title: session.title })),
      selectSession,
      sessionsLoading,
      pendingApprovals,
      approveApproval,
      denyApproval,
      alwaysAllowApproval,
      errorMessage: chatError,
      regenerateFrom,
    }),
    [
      activeSessionId,
      alwaysAllowApproval,
      approveApproval,
      chatError,
      createNew,
      denyApproval,
      isStreaming,
      panelMessages,
      pendingApprovals,
      regenerateFrom,
      selectSession,
      sendMessage,
      sessionList,
      sessionsLoading,
      stopGeneration,
    ],
  );

  return (
    <ResizableAiDrawer
      storageKey={DRAWER_WIDTH_STORAGE_KEY}
      visible={visible}
      featureLabel="TerminalAiDrawer"
    >
      <TerminalPanel
        chat={source}
        visible={visible}
        mode={mode}
        onModeChange={onModeChange}
        onClose={onClose}
        terminalTitle={terminalTitle}
        workspacePath={workspacePath}
      />
    </ResizableAiDrawer>
  );
}

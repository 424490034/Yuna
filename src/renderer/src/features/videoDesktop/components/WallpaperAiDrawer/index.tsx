// info 壁纸 AI 抽屉 — 共享 ResizableAiDrawer 壳 + yuna AgentChatPanel 壁纸适配
// info 壳（拖宽/宽度记忆/错误边界）保持不变，内容交由 WallpaperPanel 装配
import { useMemo, type JSX } from 'react';
import { ResizableAiDrawer } from '../../../../components/ai/shared/ResizableAiDrawer';
import type { UseAiChatResult } from '../../../../components/ai/shared/hooks/useAiChat';
import type { FileUIPart } from '../../../../components/ai/shared/Messages/Inputbar/types';
import type { YunaPanelChatSource } from '../../../ai/yunaPanel/types';
import { projectLegacyMessages } from '../../../ai/yunaPanel/messageMapping';
import type { WallpaperConversationSessions } from './hooks/useWallpaperConversationSessions';
import { WallpaperPanel } from './adapters/WallpaperPanel';

// info 抽屉宽度本地持久化 key（同一用户的所有壁纸抽屉共享）
const DRAWER_WIDTH_STORAGE_KEY = 'wallpaper-ai-drawer-width';

// info 抽屉 Props（与既有调用方保持兼容）
interface WallpaperAiDrawerProps {
  // info 抽屉可见性
  visible: boolean;
  // info 宿主真实对话状态
  chat: UseAiChatResult;
  // info 壁纸会话管理（首问建会与历史切换）
  conversationSessions: WallpaperConversationSessions;
  // info 自定义发送（首问自动建会；异步期间由快捷指令防重）
  customSendMessage?: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
  ) => void | Promise<void>;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 构造面板发送：把模型 id 透传给自定义发送或旧内核真实发送
export function createWallpaperSendMessage(
  rawSendMessage: UseAiChatResult['sendMessage'],
  customSendMessage?: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
  ) => void | Promise<void>,
): YunaPanelChatSource['sendMessage'] {
  return (message, modelId) =>
    customSendMessage ? customSendMessage(message, modelId) : rawSendMessage(message, modelId);
}

// info 构造锚点重试：把模型 id 透传给旧内核重生成
export function createWallpaperRegenerateFrom(
  regenerateFrom?: UseAiChatResult['regenerateFrom'],
): YunaPanelChatSource['regenerateFrom'] {
  if (!regenerateFrom) {
    return undefined;
  }
  return (messageId, modelId) => regenerateFrom(messageId, modelId);
}

// info 壁纸 AI 抽屉：仅保留壳与数据源适配，内容全部交给 yuna 面板
export function WallpaperAiDrawer(props: WallpaperAiDrawerProps): JSX.Element {
  const { visible, chat, conversationSessions, customSendMessage, onClose } = props;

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
    regenerateFrom: rawRegenerateFrom,
  } = chat;
  const {
    activeSessionId,
    createNew,
    list: sessionList,
    loading: sessionsLoading,
    select: selectSession,
  } = conversationSessions;

  // info 真实发送回调：优先走首问自动建会包装，并透传当前模型 id
  const sendMessage = useMemo<YunaPanelChatSource['sendMessage']>(
    () => createWallpaperSendMessage(rawSendMessage, customSendMessage),
    [customSendMessage, rawSendMessage],
  );

  // info 锚点重试回调：透传模型 id 到旧内核重生成
  const regenerateFrom = useMemo<YunaPanelChatSource['regenerateFrom']>(
    () => createWallpaperRegenerateFrom(rawRegenerateFrom),
    [rawRegenerateFrom],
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

  // info 把旧壁纸对话内核适配为 yuna 面板所需的数据源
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
      featureLabel="WallpaperAiDrawer"
    >
      <WallpaperPanel chat={source} visible={visible} onClose={onClose} />
    </ResizableAiDrawer>
  );
}

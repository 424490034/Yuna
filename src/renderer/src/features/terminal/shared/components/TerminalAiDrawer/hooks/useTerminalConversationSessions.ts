// info useTerminalConversationSessions — 终端 AI 会话状态管理器
// info 统一 useConversationSessions 的 Terminal 特化薄封装
// info 开启 refreshAfterStream 选项，流结束后自动刷新会话列表以同步 title/messageCount

import { useConversationSessions } from '../../../../../../components/ai/shared/hooks/useConversationSessions';
import type { UseAiChatResult } from '../../../../../../components/ai/shared/hooks/useAiChat';

// info 终端会话管理者暴露接口（与 UseConversationSessions 结构一致）
export type TerminalConversationSessions = ReturnType<typeof useConversationSessions>;

export function useTerminalConversationSessions(
  chat: UseAiChatResult,
  onSessionChange?: (id: string) => void,
): TerminalConversationSessions {
  return useConversationSessions('terminal', chat, {
    defaultTitle: '新会话',
    refreshAfterStream: true,
    onSessionChange,
  });
}
// info useEdgeConversationSessions — Edge 会话状态管理器
// info 统一 useConversationSessions 的 Edge 特化薄封装
// info 开启 refreshAfterStream：流结束后自动刷新会话列表，同步主进程占位标题（首问前 40 字）与 AI 摘要标题
// info 对齐 terminal feature 配置，避免 localList 停留在创建时的 '新会话' 不更新

import { useConversationSessions } from '../../../../../components/ai/shared/hooks/useConversationSessions';
import type { UseAiChatResult } from '../../../../../components/ai/shared/hooks/useAiChat';

// info Edge 会话管理者暴露接口（与 UseConversationSessions 结构一致）
export type EdgeConversationSessions = ReturnType<typeof useConversationSessions>;

export function useEdgeConversationSessions(
  chat: UseAiChatResult,
  onSessionChange?: (id: string) => void,
): EdgeConversationSessions {
  return useConversationSessions('edge', chat, {
    defaultTitle: '新会话',
    refreshAfterStream: true,
    onSessionChange,
  });
}
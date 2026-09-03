// info useEdgeConversationSessions — Edge 会话状态管理器
// info 统一 useConversationSessions 的 Edge 特化薄封装
// info 开启 refreshAfterStream：流结束后自动刷新会话列表，同步主进程占位标题（首问前 40 字）与 AI 摘要标题
// info 独立模式：无 chat 实例（消息/流式由 V2ChatContentChat 内部管理，流结束刷新走 unifiedStreamSending store）

import { useConversationSessions } from '../../../../../components/ai/shared/hooks/useConversationSessions';

// info Edge 会话管理者暴露接口（与 UseConversationSessions 结构一致）
export type EdgeConversationSessions = ReturnType<
  typeof useConversationSessions
>;

export function useEdgeConversationSessions(): EdgeConversationSessions {
  return useConversationSessions('edge', null, {
    defaultTitle: '新会话',
    refreshAfterStream: true,
  });
}

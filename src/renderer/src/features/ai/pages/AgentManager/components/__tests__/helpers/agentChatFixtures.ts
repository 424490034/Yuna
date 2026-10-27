// info AgentChatContent 测试夹具：聊天 / 历史 hook 返回值与消息构造
import type { YuanUIMessage } from '../../../../../../../components/ai/shared/types/message';

// info 独立 Chat 实例返回值类型
type ChatHistoryResult = ReturnType<
  typeof import('../../../../../../../components/ai/shared/hooks/useChatWithHistory').useChatWithHistory
>;

// info 历史消息 hook 返回值类型
type TopicMessagesResult = ReturnType<
  typeof import('../../../../../../../components/ai/shared/hooks/useTopicMessages').useTopicMessages
>;

// info 构造聊天 hook 返回值
export function createChatState(
  overrides: Partial<ChatHistoryResult> = {},
): ChatHistoryResult {
  return {
    messages: [],
    status: 'ready',
    error: undefined,
    sendMessage: jest.fn(),
    stop: jest.fn(),
    setMessages: jest.fn(),
    regenerateFrom: jest.fn(),
    deleteMessage: jest.fn().mockResolvedValue(undefined),
    pendingApprovals: [],
    approveApproval: jest.fn(),
    denyApproval: jest.fn(),
    sessionAutoApprove: false,
    setSessionAutoApprove: jest.fn(),
    ...overrides,
  };
}

// info 构造历史消息 hook 返回值
export function createTopicResult(
  overrides: Partial<TopicMessagesResult> = {},
): TopicMessagesResult {
  return {
    uiMessages: [],
    siblingsMap: {},
    isLoading: false,
    refresh: jest.fn().mockResolvedValue([]),
    loadOlder: jest.fn(),
    hasOlder: false,
    addOptimisticMessage: jest.fn().mockResolvedValue(undefined),
    rollbackOptimisticMessage: jest.fn().mockResolvedValue(undefined),
    isValidating: false,
    mutate: jest.fn() as unknown as TopicMessagesResult['mutate'],
    ...overrides,
  };
}

// info 构造历史消息（YuanUIMessage 最小形态）
export function createHistoryMessage(
  id: string,
  role: 'user' | 'assistant',
  content: string,
): YuanUIMessage {
  return {
    id,
    role,
    content,
    parts: [{ type: 'text', text: content }] as YuanUIMessage['parts'],
    createdAt: 0,
    updatedAt: 0,
  };
}

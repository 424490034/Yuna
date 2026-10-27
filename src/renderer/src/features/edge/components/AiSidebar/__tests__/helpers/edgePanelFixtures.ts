// info Edge 面板测试数据构造器：对话源、标签页上下文与原生运行态
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
} from '../../../../../ai/yunaPanel/types';
import type { EdgeTabInfo } from '../../types';

// info 构造真实形态的 Edge 对话源
export function createSource(overrides: Partial<YunaPanelChatSource> = {}): YunaPanelChatSource {
  return {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 'session-1',
    createSession: jest.fn(),
    sessions: [{ id: 'session-1', title: '会话一' }],
    ...overrides,
  };
}

// info 构造标签页上下文
export function createTabInfo(overrides: Partial<EdgeTabInfo> = {}): EdgeTabInfo {
  return {
    id: 'tab-1',
    title: '示例页面',
    url: 'https://example.com/docs/page?q=1',
    ...overrides,
  };
}

// info 构造原生 yuna 运行态
export function createNative(
  overrides: Partial<YunaPanelNativeRuntime> = {},
): YunaPanelNativeRuntime {
  return {
    persistedMessages: [],
    messagesThreadId: 't1',
    currentId: 't1',
    awaitingReply: false,
    lastTurnUsage: null,
    thoughtSecondsByThread: {},
    streamStartedAtRef: { current: null },
    firstTokenAtRef: { current: null },
    toolApprovalRequest: null,
    respondToolApproval: jest.fn(),
    composerMode: 'agent',
    ...overrides,
  };
}

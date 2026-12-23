// info Edge 面板测试数据构造器：对话源、标签页上下文、原生运行态与嵌入会话
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
} from '../../../../../ai/yunaPanel/types';
import type { YunaEmbeddedChatResult } from '../../../../../../../packages/agent-chat/src/runtime/useYunaEmbeddedChat';
import type { EdgeTabInfo } from '../../types';

// info 对话 Tab 栏线程行（仅统计有用户消息的线程）
export const THREAD = {
  id: 't1',
  title: '会话一',
  updatedAt: 1,
  createdAt: 1,
  previewCount: 1,
  hasUserMessages: true,
  isToday: true,
};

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

// info 构造嵌入会话（线程 Tab 栏与面板共用同一份数据）
export function createEmbeddedChat(
  overrides: Partial<YunaEmbeddedChatResult> = {},
): YunaEmbeddedChatResult {
  // info 线程域桩：列表/当前线程/刷新入口
  const threadsApi = {
    threads: {
      threads: [THREAD],
      currentId: 't1',
      messages: [],
      messagesThreadId: 't1',
      refreshThreads: jest.fn(async () => undefined),
    },
    loading: false,
    createThread: jest.fn(async () => undefined),
    ensureThread: jest.fn(async () => 't1'),
    selectThread: jest.fn(async () => undefined),
    currentThreadModelId: '',
    setCurrentThreadModelId: jest.fn(async () => undefined),
  } as unknown as YunaEmbeddedChatResult['threadsApi'];

  return {
    source: createSource(),
    native: createNative(),
    threadsApi,
    shell: undefined,
    autoApproveActive: false,
    unsupportedCapabilities: [],
    ...overrides,
  };
}


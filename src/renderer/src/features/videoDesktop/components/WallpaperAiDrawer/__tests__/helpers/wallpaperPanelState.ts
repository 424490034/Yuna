// info 壁纸面板测试共享状态：嵌入会话数据源、原生运行态与线程 API 桩
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
} from '../../../../../ai/yunaPanel/types';
import type { YunaEmbeddedThreadsApi } from '../../../../../../../packages/agent-chat/src/runtime/useYunaEmbeddedThreads';
import type { ThreadInfo } from '../../../../../../../packages/agent-chat/src/panelEntry';

// info 线程桩：抽屉只展示有用户消息且归属今日的线程
const THREAD_FIXTURES: ThreadInfo[] = [
  {
    id: 't1',
    title: '会话一',
    updatedAt: 1,
    createdAt: 1,
    previewCount: 1,
    hasUserMessages: true,
    isToday: true,
  },
];

// info 构造最小线程 API 桩（仅覆盖抽屉读取的字段，其余由类型断言补齐）
function createThreadsApiStub(): YunaEmbeddedThreadsApi {
  return {
    threads: {
      threads: THREAD_FIXTURES,
      currentId: 't1',
      refreshThreads: jest.fn(async () => undefined),
    },
    loading: false,
    createThread: jest.fn(async () => undefined),
    ensureThread: jest.fn(async () => 't1'),
    selectThread: jest.fn(async () => undefined),
    currentThreadModelId: '',
    setCurrentThreadModelId: jest.fn(async () => undefined),
  } as unknown as YunaEmbeddedThreadsApi;
}

// info 嵌入会话桩状态结构
export interface WallpaperPanelEmbeddedState {
  // info 面板数据源
  source: YunaPanelChatSource;
  // info 原生运行态
  native: YunaPanelNativeRuntime;
  // info 线程 API（对话 Tab 栏数据源）
  threadsApi: YunaEmbeddedThreadsApi;
  // info 平台壳（未安装时为空）
  shell: undefined;
}

// info 构造面板数据源桩
function createSource(): YunaPanelChatSource {
  return {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 't1',
    createSession: jest.fn(),
    sessions: [{ id: 't1', title: '会话一' }],
    selectSession: jest.fn(),
    sessionsLoading: false,
  };
}

// info 构造原生运行态桩
function createNative(): YunaPanelNativeRuntime {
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
    onRetryFailedAssistant: jest.fn(),
  };
}

// info 嵌入会话桩状态：测试内可替换 source/native/threadsApi
export const mockEmbeddedState: WallpaperPanelEmbeddedState = {
  source: createSource(),
  native: createNative(),
  threadsApi: createThreadsApiStub(),
  shell: undefined,
};

// info 重建可替换的对话数据源与原生运行态
export function resetEmbeddedState(): void {
  mockEmbeddedState.source = createSource();
  mockEmbeddedState.native = createNative();
  mockEmbeddedState.threadsApi = createThreadsApiStub();
}


// info 壁纸面板测试共享状态：嵌入会话数据源与原生运行态桩
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
} from '../../../../../ai/yunaPanel/types';

// info 嵌入会话桩状态结构
export interface WallpaperPanelEmbeddedState {
  // info 面板数据源
  source: YunaPanelChatSource;
  // info 原生运行态
  native: YunaPanelNativeRuntime;
}

// info 嵌入会话桩状态：测试内可替换 source/native
export const mockEmbeddedState: WallpaperPanelEmbeddedState = {
  source: {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 't1',
    createSession: jest.fn(),
    sessions: [{ id: 't1', title: '会话一' }],
    selectSession: jest.fn(),
    sessionsLoading: false,
  },
  native: {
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
  },
};

// info 重建可替换的对话数据源与原生运行态
export function resetEmbeddedState(): void {
  mockEmbeddedState.source = {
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
  mockEmbeddedState.native = {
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

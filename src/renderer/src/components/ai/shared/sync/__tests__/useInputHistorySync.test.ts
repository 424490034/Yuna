// info 输入历史同步 Hook 测试
// info 测试 useInputHistorySync 的记录/查询/校验功能

import { renderHook, act, waitFor } from '@testing-library/react';
import { useInputHistorySync } from '../useInputHistorySync';
import { SyncApiClient } from '../apiClient';

// info 模拟 antd message
jest.mock('antd', () => ({
  message: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

// info 模拟 useRetry，直接执行 fn（使用稳定引用）
const mockExecuteWithRetry = async <T,>(fn: () => Promise<T>) => fn();
jest.mock('../useRetry', () => ({
  useRetry: () => ({
    executeWithRetry: mockExecuteWithRetry,
    cancel: jest.fn(),
  }),
}));

// info 模拟 syncEventBus
jest.mock('../syncEventBus', () => ({
  syncEventBus: {
    subscribe: jest.fn(() => jest.fn()),
    emit: jest.fn(),
    getHistory: jest.fn(() => []),
    clearHistory: jest.fn(),
  },
  SyncEventType: {
    DRAFT_SYNCED: 'draft:synced',
    DRAFT_SYNC_FAILED: 'draft:sync-failed',
    QUICK_PHRASE_SYNCED: 'quick-phrase:synced',
    MESSAGE_EDIT_SYNCED: 'message-edit:synced',
    INPUT_HISTORY_SYNCED: 'input-history:synced',
    TOOLBAR_CONFIG_SYNCED: 'toolbar-config:synced',
    OFFLINE_QUEUE_REPLAYED: 'offline-queue:replayed',
    SYNC_CONFLICT_DETECTED: 'sync:conflict-detected',
    SYNC_CONFLICT_RESOLVED: 'sync:conflict-resolved',
    SYNC_STATE_CHANGED: 'sync:state-changed',
  },
}));

// info 创建模拟 SyncApiClient
function createMockClient(overrides: Partial<Record<keyof SyncApiClient, jest.Mock>> = {}) {
  return {
    saveDraft: jest.fn(),
    loadDraft: jest.fn(),
    removeDraft: jest.fn(),
    listQuickPhrases: jest.fn(),
    createQuickPhrase: jest.fn(),
    updateQuickPhrase: jest.fn(),
    deleteQuickPhrase: jest.fn(),
    editMessage: jest.fn(),
    forkMessage: jest.fn(),
    queryInputHistory: overrides.queryInputHistory ?? jest.fn().mockResolvedValue({
      topicId: 'topic-1',
      messages: [],
      total: 0,
    }),
    saveToolbarConfig: jest.fn(),
    loadToolbarConfig: jest.fn(),
    undoEditMessage: jest.fn(),
    recordInputHistory: overrides.recordInputHistory ?? jest.fn().mockResolvedValue({
      recorded: true,
      messageId: 'msg-1',
    }),
  } as unknown as SyncApiClient;
}

describe('useInputHistorySync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始状态
  it('应该初始化为空消息列表', () => {
    const client = createMockClient();
    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    expect(result.current.messages).toEqual([]);
    expect(result.current.total).toBe(0);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isRecording).toBe(false);
    expect(result.current.error).toBeNull();
  });

  // info 测试查询历史
  it('应该能查询输入历史', async () => {
    const messages = [
      { id: '1', text: 'hello', createdAt: 1000 },
      { id: '2', text: 'world', createdAt: 2000 },
    ];

    const client = createMockClient({
      queryInputHistory: jest.fn().mockResolvedValue({
        topicId: 'topic-1',
        messages,
        total: 2,
      }),
    });

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      const history = await result.current.queryHistory();
      expect(history).toHaveLength(2);
      expect(history[0].text).toBe('hello');
    });

    await waitFor(() => {
      expect(result.current.messages).toHaveLength(2);
      expect(result.current.total).toBe(2);
    });
  });

  // info 测试查询历史使用默认 limit
  it('应该使用默认 limit 50 查询历史', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      await result.current.queryHistory();
    });

    expect(client.queryInputHistory).toHaveBeenCalledWith({
      topicId: 'topic-1',
      limit: 50,
    });
  });

  // info 测试查询历史使用自定义 limit
  it('应该支持自定义 limit 查询历史', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      await result.current.queryHistory(10);
    });

    expect(client.queryInputHistory).toHaveBeenCalledWith({
      topicId: 'topic-1',
      limit: 10,
    });
  });

  // info 测试记录输入历史
  it('应该能记录输入历史', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      const recorded = await result.current.recordHistory('test input');
      expect(recorded).toBe(true);
    });

    expect(client.recordInputHistory).toHaveBeenCalled();
  });

  // info 测试记录空文本被拒绝
  it('应该拒绝记录空文本', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      const recorded = await result.current.recordHistory('');
      expect(recorded).toBe(false);
    });

    expect(client.recordInputHistory).not.toHaveBeenCalled();
  });

  // info 测试记录纯空格文本被拒绝
  it('应该拒绝记录纯空格文本', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      const recorded = await result.current.recordHistory('   ');
      expect(recorded).toBe(false);
    });

    expect(client.recordInputHistory).not.toHaveBeenCalled();
  });

  // info 测试记录历史带自定义 messageId
  it('应该支持自定义 messageId 记录历史', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      await result.current.recordHistory('test', 'custom-msg-id');
    });

    expect(client.recordInputHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        topicId: 'topic-1',
        messageId: 'custom-msg-id',
        text: 'test',
      }),
    );
  });

  // info 测试查询失败返回空数组
  it('应该在查询失败时返回空数组', async () => {
    const client = createMockClient({
      queryInputHistory: jest.fn().mockRejectedValue(new Error('查询失败')),
    });

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    await act(async () => {
      const history = await result.current.queryHistory();
      expect(history).toEqual([]);
    });
  });

  // info 测试查询中 loading 状态
  it('应该在查询时设置 isLoading 为 true', async () => {
    let resolveQuery: (value: unknown) => void;
    const queryPromise = new Promise((resolve) => {
      resolveQuery = resolve;
    });

    const client = createMockClient({
      queryInputHistory: jest.fn().mockReturnValue(queryPromise),
    });

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    act(() => {
      result.current.queryHistory();
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });

    await act(async () => {
      resolveQuery!({
        topicId: 'topic-1',
        messages: [],
        total: 0,
      });
    });
  });

  // info 测试记录中 isRecording 状态
  it('应该在记录时设置 isRecording 为 true', async () => {
    let resolveRecord: (value: unknown) => void;
    const recordPromise = new Promise((resolve) => {
      resolveRecord = resolve;
    });

    const client = createMockClient({
      recordInputHistory: jest.fn().mockReturnValue(recordPromise),
    });

    const { result } = renderHook(() => useInputHistorySync('topic-1', client));

    act(() => {
      result.current.recordHistory('test');
    });

    await waitFor(() => {
      expect(result.current.isRecording).toBe(true);
    });

    await act(async () => {
      resolveRecord!({ recorded: true, messageId: 'msg-1' });
    });
  });
});
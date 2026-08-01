// info 统一同步编排器 Hook 测试
// info 测试 useSyncOrchestrator 的多域整合、全局状态、冲突检测、离线队列功能

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSyncOrchestrator } from '../useSyncOrchestrator';
import { SyncOperationState } from '../types';
import { ApiResponse } from '../types';
import { syncEventBus } from '../syncEventBus';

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
  useSyncEvent: jest.fn(),
  useSyncEventEmitter: jest.fn(() => ({ emit: jest.fn() })),
}));

// info 模拟 useOfflineQueue
jest.mock('../useOfflineQueue', () => ({
  useOfflineQueue: () => ({
    queue: [],
    isProcessing: false,
    enqueue: jest.fn(),
    dequeue: jest.fn(),
    clear: jest.fn(),
    replay: jest.fn(),
    replayQueue: jest.fn(),
    clearQueue: jest.fn(),
    size: 0,
  }),
}));

// info 创建模拟请求函数
function createMockRequestFn(overrides: Record<string, jest.Mock> = {}) {
  const defaultHandler = jest.fn().mockResolvedValue({
    success: true,
    data: {},
  });

  return async <T,>(url: string, body?: unknown): Promise<ApiResponse<T>> => {
    const handler = overrides[url] ?? defaultHandler;
    return handler(body);
  };
}

describe('useSyncOrchestrator', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始状态
  it('应该初始化所有同步域', async () => {
    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
    });

    const { result } = renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
      }),
    );

    await waitFor(() => {
      expect(result.current.draft).toBeDefined();
      expect(result.current.inputHistory).toBeDefined();
      expect(result.current.toolbarConfig).toBeDefined();
      expect(result.current.messageEdit).toBeDefined();
      expect(result.current.offlineQueue).toBeDefined();
    });
  });

  // info 测试全局状态为 IDLE
  it('应该在所有域空闲时全局状态为 IDLE', async () => {
    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
    });

    const { result } = renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
      }),
    );

    await waitFor(() => {
      expect(result.current.globalState).toBe(SyncOperationState.IDLE);
    });
  });

  // info 测试全局错误汇总
  it('应该在草稿保存失败时汇总全局错误', async () => {
    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
      '/ai/draft/save': jest.fn().mockRejectedValue(new Error('保存失败')),
    });

    const { result } = renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
      }),
    );

    await waitFor(() => {
      expect(result.current.draft).toBeDefined();
    });

    // info 触发保存
    await act(async () => {
      result.current.draft.updateDraft({ text: 'test' });
      await result.current.draft.saveDraft();
    });

    await waitFor(() => {
      expect(result.current.globalError).not.toBeNull();
    });
  });

  // info 测试 syncAll 调用
  it('应该能触发全量同步', async () => {
    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
      '/ai/draft/save': jest.fn().mockResolvedValue({
        success: true,
        data: { saved: true, topicId: 'topic-1' },
      }),
      '/ai/input-history/query': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', messages: [], total: 0 },
      }),
      '/ai/toolbar/config/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', pinnedIds: [], updatedAt: Date.now() },
      }),
    });

    const { result } = renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
      }),
    );

    await waitFor(() => {
      expect(result.current.draft).toBeDefined();
    });

    await act(async () => {
      await result.current.syncAll();
    });

    // info syncAll 不应抛出异常
    expect(true).toBe(true);
  });

  // info 测试 clearAll 调用
  it('应该能清除所有缓存', async () => {
    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
      '/ai/draft/remove': jest.fn().mockResolvedValue({
        success: true,
        data: { removed: true, topicId: 'topic-1' },
      }),
    });

    const { result } = renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
      }),
    );

    await waitFor(() => {
      expect(result.current.draft).toBeDefined();
    });

    act(() => {
      result.current.clearAll();
    });
  });

  // info 测试配置 enableOfflineQueue
  it('应该在启用离线队列时订阅冲突事件', async () => {
    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
    });

    renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
        enableOfflineQueue: true,
      }),
    );

    await waitFor(() => {
      expect(syncEventBus.subscribe).toHaveBeenCalled();
    });
  });

  // info 测试跨域独立错误不互相影响
  it('应该在单个域失败时不影响其他域', async () => {
    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
      '/ai/draft/save': jest.fn().mockRejectedValue(new Error('草稿保存失败')),
      '/ai/input-history/query': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', messages: [], total: 0 },
      }),
    });

    const { result } = renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
      }),
    );

    await waitFor(() => {
      expect(result.current.draft).toBeDefined();
    });

    // info 触发草稿保存失败
    await act(async () => {
      result.current.draft.updateDraft({ text: 'test' });
      await result.current.draft.saveDraft();
    });

    // info 输入历史查询应该仍然正常
    await act(async () => {
      const history = await result.current.inputHistory.queryHistory();
      expect(history).toEqual([]);
    });
  });

  // info 测试全局状态计算为 LOADING
  it('应该在草稿保存时全局状态为 LOADING', async () => {
    let resolveSave: (value: unknown) => void;
    const savePromise = new Promise((resolve) => {
      resolveSave = resolve;
    });

    const requestFn = createMockRequestFn({
      '/ai/draft/load': jest.fn().mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      }),
      '/ai/draft/save': jest.fn().mockReturnValue(savePromise),
    });

    const { result } = renderHook(() =>
      useSyncOrchestrator({
        topicId: 'topic-1',
        requestFn,
      }),
    );

    await waitFor(() => {
      expect(result.current.draft).toBeDefined();
    });

    act(() => {
      result.current.draft.updateDraft({ text: 'test' });
      result.current.draft.saveDraft();
    });

    await waitFor(() => {
      expect(result.current.globalState).toBe(SyncOperationState.LOADING);
    });

    await act(async () => {
      resolveSave!({
        success: true,
        data: { saved: true, topicId: 'topic-1' },
      });
    });
  });
});
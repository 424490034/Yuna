// info 工具栏配置同步 Hook 测试
// info 测试 useToolbarConfigSync 的保存/加载/切换固定功能

import { renderHook, act, waitFor } from '@testing-library/react';
import { useToolbarConfigSync } from '../useToolbarConfigSync';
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

import { message } from 'antd';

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
    queryInputHistory: jest.fn(),
    saveToolbarConfig: overrides.saveToolbarConfig ?? jest.fn().mockResolvedValue({
      saved: true,
      topicId: 'topic-1',
    }),
    loadToolbarConfig: overrides.loadToolbarConfig ?? jest.fn().mockResolvedValue({
      topicId: 'topic-1',
      pinnedIds: [],
      updatedAt: Date.now(),
    }),
    undoEditMessage: jest.fn(),
    recordInputHistory: jest.fn(),
  } as unknown as SyncApiClient;
}

describe('useToolbarConfigSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始状态
  it('应该初始化为空固定列表', () => {
    const client = createMockClient();
    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    expect(result.current.pinnedIds).toEqual([]);
    expect(result.current.isSaving).toBe(false);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  // info 测试保存配置
  it('应该能保存工具栏配置', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    await act(async () => {
      const saved = await result.current.saveConfig(['tool-1', 'tool-2']);
      expect(saved).toBe(true);
    });

    expect(client.saveToolbarConfig).toHaveBeenCalledWith({
      topicId: 'topic-1',
      pinnedIds: ['tool-1', 'tool-2'],
    });

    await waitFor(() => {
      expect(message.success).toHaveBeenCalledWith('工具栏配置已保存');
    });
  });

  // info 测试保存配置失败
  it('应该在保存失败时返回 false', async () => {
    const client = createMockClient({
      saveToolbarConfig: jest.fn().mockRejectedValue(new Error('保存失败')),
    });

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    await act(async () => {
      const saved = await result.current.saveConfig(['tool-1']);
      expect(saved).toBe(false);
    });

    await waitFor(() => {
      expect(result.current.error).not.toBeNull();
    });
  });

  // info 测试加载配置
  it('应该能加载工具栏配置', async () => {
    const client = createMockClient({
      loadToolbarConfig: jest.fn().mockResolvedValue({
        topicId: 'topic-1',
        pinnedIds: ['tool-a', 'tool-b'],
        updatedAt: Date.now(),
      }),
    });

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    await act(async () => {
      const ids = await result.current.loadConfig();
      expect(ids).toEqual(['tool-a', 'tool-b']);
    });
  });

  // info 测试加载配置失败返回空数组
  it('应该在加载失败时返回空数组', async () => {
    const client = createMockClient({
      loadToolbarConfig: jest.fn().mockRejectedValue(new Error('加载失败')),
    });

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    await act(async () => {
      const ids = await result.current.loadConfig();
      expect(ids).toEqual([]);
    });
  });

  // info 测试添加固定工具
  it('应该能添加固定工具', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    // info 先加载空配置
    await act(async () => {
      await result.current.loadConfig();
    });

    // info 添加 tool-1
    await act(async () => {
      const added = await result.current.togglePin('tool-1');
      expect(added).toBe(true);
    });

    expect(client.saveToolbarConfig).toHaveBeenCalledWith({
      topicId: 'topic-1',
      pinnedIds: ['tool-1'],
    });
  });

  // info 测试取消固定工具
  it('应该能取消固定工具', async () => {
    const client = createMockClient({
      loadToolbarConfig: jest.fn().mockResolvedValue({
        topicId: 'topic-1',
        pinnedIds: ['tool-1', 'tool-2'],
        updatedAt: Date.now(),
      }),
    });

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    // info 先加载已有配置
    await act(async () => {
      await result.current.loadConfig();
    });

    // info 取消 tool-1
    await act(async () => {
      const removed = await result.current.togglePin('tool-1');
      expect(removed).toBe(true);
    });

    expect(client.saveToolbarConfig).toHaveBeenCalledWith({
      topicId: 'topic-1',
      pinnedIds: ['tool-2'],
    });
  });

  // info 测试保存时 loading 状态
  it('应该在保存时设置 isSaving 为 true', async () => {
    let resolveSave: (value: unknown) => void;
    const savePromise = new Promise((resolve) => {
      resolveSave = resolve;
    });

    const client = createMockClient({
      saveToolbarConfig: jest.fn().mockReturnValue(savePromise),
    });

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    act(() => {
      result.current.saveConfig(['tool-1']);
    });

    await waitFor(() => {
      expect(result.current.isSaving).toBe(true);
    });

    await act(async () => {
      resolveSave!({ saved: true, topicId: 'topic-1' });
    });
  });

  // info 测试加载时 loading 状态
  it('应该在加载时设置 isLoading 为 true', async () => {
    let resolveLoad: (value: unknown) => void;
    const loadPromise = new Promise((resolve) => {
      resolveLoad = resolve;
    });

    const client = createMockClient({
      loadToolbarConfig: jest.fn().mockReturnValue(loadPromise),
    });

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    act(() => {
      result.current.loadConfig();
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });

    await act(async () => {
      resolveLoad!({
        topicId: 'topic-1',
        pinnedIds: [],
        updatedAt: Date.now(),
      });
    });
  });

  // info 测试保存空 pinnedIds 数组
  it('应该能保存空固定列表', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useToolbarConfigSync('topic-1', client));

    await act(async () => {
      const saved = await result.current.saveConfig([]);
      expect(saved).toBe(true);
    });

    expect(client.saveToolbarConfig).toHaveBeenCalledWith({
      topicId: 'topic-1',
      pinnedIds: [],
    });
  });
});
// info 快捷短语同步 Hook 测试
// info 测试 useQuickPhraseSync 的 CRUD 操作、搜索、校验功能

import { renderHook, act, waitFor } from '@testing-library/react';
import { useQuickPhraseSync } from '../useQuickPhraseSync';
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

import { message } from 'antd';

// info 创建模拟 SyncApiClient
function createMockClient(overrides: Partial<Record<keyof SyncApiClient, jest.Mock>> = {}) {
  return {
    saveDraft: jest.fn(),
    loadDraft: jest.fn(),
    removeDraft: jest.fn(),
    listQuickPhrases: overrides.listQuickPhrases ?? jest.fn().mockResolvedValue({
      phrases: [],
      total: 0,
    }),
    createQuickPhrase: overrides.createQuickPhrase ?? jest.fn().mockResolvedValue({
      phrase: {
        id: 'phrase-1',
        label: 'test',
        text: 'test text',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    }),
    updateQuickPhrase: overrides.updateQuickPhrase ?? jest.fn().mockResolvedValue({
      phrase: {
        id: 'phrase-1',
        label: 'updated',
        text: 'updated text',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    }),
    deleteQuickPhrase: overrides.deleteQuickPhrase ?? jest.fn().mockResolvedValue({
      deleted: true,
      id: 'phrase-1',
    }),
    editMessage: jest.fn(),
    forkMessage: jest.fn(),
    queryInputHistory: jest.fn(),
    saveToolbarConfig: jest.fn(),
    loadToolbarConfig: jest.fn(),
    undoEditMessage: jest.fn(),
    recordInputHistory: jest.fn(),
  } as unknown as SyncApiClient;
}

describe('useQuickPhraseSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始状态
  it('应该初始化为空列表', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.phrases).toEqual([]);
      expect(result.current.search).toBe('');
      expect(result.current.isLoading).toBe(false);
    });
  });

  // info 测试初始加载短语列表
  it('应该在初始化时加载短语列表', async () => {
    const phrases = [
      { id: '1', label: 'hello', text: 'Hello World', createdAt: 1000, updatedAt: 1000 },
      { id: '2', label: 'bye', text: 'Goodbye', createdAt: 2000, updatedAt: 2000 },
    ];

    const client = createMockClient({
      listQuickPhrases: jest.fn().mockResolvedValue({
        phrases,
        total: 2,
      }),
    });

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.phrases).toHaveLength(2);
      expect(result.current.phrases[0].label).toBe('hello');
    });
  });

  // info 测试创建短语
  it('应该能创建快捷短语', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.phrases).toEqual([]);
    });

    await act(async () => {
      const phrase = await result.current.createPhrase('新短语', '内容文本');
      expect(phrase).not.toBeNull();
      expect(phrase!.label).toBe('test');
    });

    expect(client.createQuickPhrase).toHaveBeenCalledWith({
      label: '新短语',
      text: '内容文本',
    });

    await waitFor(() => {
      expect(message.success).toHaveBeenCalledWith('快捷短语已创建');
    });
  });

  // info 测试创建空标签被拒绝
  it('应该拒绝创建空标签短语', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      const phrase = await result.current.createPhrase('', '内容');
      expect(phrase).toBeNull();
    });

    expect(client.createQuickPhrase).not.toHaveBeenCalled();
  });

  // info 测试创建空内容被拒绝
  it('应该拒绝创建空内容短语', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      const phrase = await result.current.createPhrase('标签', '');
      expect(phrase).toBeNull();
    });

    expect(client.createQuickPhrase).not.toHaveBeenCalled();
  });

  // info 测试更新短语
  it('应该能更新快捷短语', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      const phrase = await result.current.updatePhrase('phrase-1', {
        label: '更新标签',
        text: '更新内容',
      });
      expect(phrase).not.toBeNull();
      expect(phrase!.label).toBe('updated');
    });

    expect(client.updateQuickPhrase).toHaveBeenCalledWith({
      id: 'phrase-1',
      label: '更新标签',
      text: '更新内容',
    });

    await waitFor(() => {
      expect(message.success).toHaveBeenCalledWith('快捷短语已更新');
    });
  });

  // info 测试更新空标签被拒绝
  it('应该拒绝更新空标签', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      const phrase = await result.current.updatePhrase('phrase-1', { label: '' });
      expect(phrase).toBeNull();
    });

    expect(client.updateQuickPhrase).not.toHaveBeenCalled();
  });

  // info 测试删除短语
  it('应该能删除快捷短语', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      const deleted = await result.current.deletePhrase('phrase-1');
      expect(deleted).toBe(true);
    });

    expect(client.deleteQuickPhrase).toHaveBeenCalledWith('phrase-1');

    await waitFor(() => {
      expect(message.success).toHaveBeenCalledWith('快捷短语已删除');
    });
  });

  // info 测试删除失败
  it('应该在删除失败时返回 false', async () => {
    const client = createMockClient({
      deleteQuickPhrase: jest.fn().mockRejectedValue(new Error('删除失败')),
    });

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      const deleted = await result.current.deletePhrase('phrase-1');
      expect(deleted).toBe(false);
    });
  });

  // info 测试创建中 isCreating 状态
  it('应该在创建时设置 isCreating 为 true', async () => {
    let resolveCreate: (value: unknown) => void;
    const createPromise = new Promise((resolve) => {
      resolveCreate = resolve;
    });

    const client = createMockClient({
      createQuickPhrase: jest.fn().mockReturnValue(createPromise),
    });

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      result.current.createPhrase('test', 'content');
    });

    await waitFor(() => {
      expect(result.current.isCreating).toBe(true);
    });

    await act(async () => {
      resolveCreate!({
        phrase: {
          id: 'phrase-1',
          label: 'test',
          text: 'content',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      });
    });
  });

  // info 测试更新中 isUpdating 状态
  it('应该在更新时设置 isUpdating 为 true', async () => {
    let resolveUpdate: (value: unknown) => void;
    const updatePromise = new Promise((resolve) => {
      resolveUpdate = resolve;
    });

    const client = createMockClient({
      updateQuickPhrase: jest.fn().mockReturnValue(updatePromise),
    });

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      result.current.updatePhrase('phrase-1', { label: 'new' });
    });

    await waitFor(() => {
      expect(result.current.isUpdating).toBe(true);
    });

    await act(async () => {
      resolveUpdate!({
        phrase: {
          id: 'phrase-1',
          label: 'new',
          text: 'text',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      });
    });
  });

  // info 测试删除中 isDeleting 状态
  it('应该在删除时设置 isDeleting 为 true', async () => {
    let resolveDelete: (value: unknown) => void;
    const deletePromise = new Promise((resolve) => {
      resolveDelete = resolve;
    });

    const client = createMockClient({
      deleteQuickPhrase: jest.fn().mockReturnValue(deletePromise),
    });

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      result.current.deletePhrase('phrase-1');
    });

    await waitFor(() => {
      expect(result.current.isDeleting).toBe(true);
    });

    await act(async () => {
      resolveDelete!({ deleted: true, id: 'phrase-1' });
    });
  });

  // info 测试设置搜索关键词
  it('应该能设置搜索关键词', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      result.current.setSearch('hello');
    });

    expect(result.current.search).toBe('hello');
  });

  // info 测试刷新列表
  it('应该能刷新列表', async () => {
    const phrases = [
      { id: '1', label: 'refreshed', text: 'refreshed text', createdAt: 1000, updatedAt: 1000 },
    ];

    const client = createMockClient({
      listQuickPhrases: jest.fn()
        .mockResolvedValueOnce({ phrases: [], total: 0 })
        .mockResolvedValueOnce({ phrases, total: 1 }),
    });

    const { result } = renderHook(() => useQuickPhraseSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.refresh();
    });

    await waitFor(() => {
      expect(result.current.phrases).toHaveLength(1);
      expect(result.current.phrases[0].label).toBe('refreshed');
    });
  });
});
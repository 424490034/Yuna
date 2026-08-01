// info 草稿同步 Hook 测试
// info 测试 useDraftSync 的保存/加载/删除/校验功能

import { renderHook, act, waitFor } from '@testing-library/react';
import { useDraftSync } from '../useDraftSync';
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
    saveDraft: overrides.saveDraft ?? jest.fn().mockResolvedValue({ saved: true, topicId: 'topic-1' }),
    loadDraft: overrides.loadDraft ?? jest.fn().mockResolvedValue({
      topicId: 'topic-1',
      draft: null,
    }),
    removeDraft: overrides.removeDraft ?? jest.fn().mockResolvedValue({ removed: true, topicId: 'topic-1' }),
    listQuickPhrases: jest.fn(),
    createQuickPhrase: jest.fn(),
    updateQuickPhrase: jest.fn(),
    deleteQuickPhrase: jest.fn(),
    editMessage: jest.fn(),
    forkMessage: jest.fn(),
    queryInputHistory: jest.fn(),
    saveToolbarConfig: jest.fn(),
    loadToolbarConfig: jest.fn(),
    undoEditMessage: jest.fn(),
    recordInputHistory: jest.fn(),
  } as unknown as SyncApiClient;
}

describe('useDraftSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始状态
  it('应该初始化为空草稿', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await waitFor(() => {
      expect(result.current.draft.text).toBe('');
    });
  });

  // info 测试加载已有草稿
  it('应该在初始化时加载远程草稿', async () => {
    const client = createMockClient({
      loadDraft: jest.fn().mockResolvedValue({
        topicId: 'topic-1',
        draft: { text: 'hello world', tokens: [], updatedAt: Date.now() },
      }),
    });

    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await waitFor(() => {
      expect(result.current.draft.text).toBe('hello world');
    });
  });

  // info 测试更新草稿（自动保存）
  it('应该能更新草稿内容', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await waitFor(() => {
      expect(result.current.draft.text).toBe('');
    });

    act(() => {
      result.current.updateDraft({ text: 'new draft content' });
    });

    expect(result.current.draft.text).toBe('new draft content');
  });

  // info 测试手动保存草稿
  it('应该能手动保存草稿', async () => {
    const client = createMockClient({
      saveDraft: jest.fn().mockResolvedValue({ saved: true, topicId: 'topic-1' }),
    });

    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await waitFor(() => {
      expect(result.current.draft.text).toBe('');
    });

    act(() => {
      result.current.updateDraft({ text: 'save me' });
    });

    await act(async () => {
      const saved = await result.current.saveDraft();
      expect(saved).not.toBeNull();
    });

    await waitFor(() => {
      expect(message.success).toHaveBeenCalledWith('草稿已保存');
    });
  });

  // info 测试保存草稿失败
  it('应该在保存失败时显示错误提示', async () => {
    const client = createMockClient({
      saveDraft: jest.fn().mockRejectedValue(new Error('网络错误')),
    });

    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await waitFor(() => {
      expect(result.current.draft.text).toBe('');
    });

    act(() => {
      result.current.updateDraft({ text: 'save me' });
    });

    await act(async () => {
      const saved = await result.current.saveDraft();
      expect(saved).toBeNull();
    });

    await waitFor(() => {
      expect(result.current.saveError).not.toBeNull();
    });
  });

  // info 测试加载草稿
  it('应该能手动加载草稿', async () => {
    const client = createMockClient({
      loadDraft: jest.fn().mockResolvedValue({
        topicId: 'topic-1',
        draft: { text: 'loaded draft', tokens: [], updatedAt: Date.now() },
      }),
    });

    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await act(async () => {
      const draft = await result.current.loadDraft();
      expect(draft).not.toBeNull();
      expect(draft!.text).toBe('loaded draft');
    });
  });

  // info 测试删除草稿
  it('应该能删除草稿', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await waitFor(() => {
      expect(result.current.draft.text).toBe('');
    });

    act(() => {
      result.current.updateDraft({ text: 'to delete' });
    });

    await act(async () => {
      const removed = await result.current.removeDraft();
      expect(removed).toBe(true);
    });

    await waitFor(() => {
      expect(result.current.draft.text).toBe('');
      expect(message.success).toHaveBeenCalledWith('草稿已删除');
    });
  });

  // info 测试删除草稿失败
  it('应该在删除失败时返回 false', async () => {
    const client = createMockClient({
      removeDraft: jest.fn().mockRejectedValue(new Error('删除失败')),
    });

    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await act(async () => {
      const removed = await result.current.removeDraft();
      expect(removed).toBe(false);
    });
  });

  // info 测试 loading 状态
  it('应该在加载时设置 isLoading 为 true', async () => {
    let resolveLoad: (value: unknown) => void;
    const loadPromise = new Promise((resolve) => {
      resolveLoad = resolve;
    });

    const client = createMockClient({
      loadDraft: jest.fn().mockReturnValue(loadPromise),
    });

    const { result } = renderHook(() => useDraftSync('topic-1', client));

    act(() => {
      result.current.loadDraft();
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });

    await act(async () => {
      resolveLoad!({
        topicId: 'topic-1',
        draft: { text: 'loaded', tokens: [], updatedAt: Date.now() },
      });
    });
  });

  // info 测试草稿数据带 tokens
  it('应该支持带 tokens 的草稿数据', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useDraftSync('topic-1', client));

    await waitFor(() => {
      expect(result.current.draft.text).toBe('');
    });

    const tokens = [{ type: 'mention', content: '@user', position: 0 }];
    act(() => {
      result.current.updateDraft({ text: 'hello @user', tokens });
    });

    expect(result.current.draft.text).toBe('hello @user');
    expect(result.current.draft.tokens).toEqual(tokens);
  });
});
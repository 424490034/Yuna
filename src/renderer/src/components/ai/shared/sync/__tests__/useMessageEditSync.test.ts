// info 消息编辑同步 Hook 测试
// info 测试 useMessageEditSync 的编辑/撤回/校验功能

import { renderHook, act, waitFor } from '@testing-library/react';
import { useMessageEditSync } from '../useMessageEditSync';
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
    editMessage: overrides.editMessage ?? jest.fn().mockResolvedValue({
      messageId: 'msg-1',
      content: 'edited content',
      editedAt: Date.now(),
    }),
    forkMessage: jest.fn(),
    queryInputHistory: jest.fn(),
    saveToolbarConfig: jest.fn(),
    loadToolbarConfig: jest.fn(),
    undoEditMessage: overrides.undoEditMessage ?? jest.fn().mockResolvedValue({
      undone: true,
      messageId: 'msg-1',
    }),
    recordInputHistory: jest.fn(),
  } as unknown as SyncApiClient;
}

describe('useMessageEditSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始状态
  it('应该初始化为空闲状态', () => {
    const client = createMockClient();
    const { result } = renderHook(() => useMessageEditSync(client));

    expect(result.current.isEditing).toBe(false);
    expect(result.current.editError).toBeNull();
  });

  // info 测试编辑消息
  it('应该能编辑消息', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useMessageEditSync(client));

    await act(async () => {
      const edited = await result.current.editMessage({
        messageId: 'msg-1',
        newContent: 'edited content',
        topicId: 'topic-1',
      });
      expect(edited).toBe(true);
    });

    expect(client.editMessage).toHaveBeenCalledWith({
      messageId: 'msg-1',
      newContent: 'edited content',
      topicId: 'topic-1',
    });

    await waitFor(() => {
      expect(message.success).toHaveBeenCalledWith('消息已编辑');
    });
  });

  // info 测试编辑消息失败
  it('应该在编辑失败时返回 false 并显示错误', async () => {
    const client = createMockClient({
      editMessage: jest.fn().mockRejectedValue(new Error('编辑失败')),
    });

    const { result } = renderHook(() => useMessageEditSync(client));

    await act(async () => {
      const edited = await result.current.editMessage({
        messageId: 'msg-1',
        newContent: 'edited',
        topicId: 'topic-1',
      });
      expect(edited).toBe(false);
    });

    await waitFor(() => {
      expect(result.current.editError).not.toBeNull();
    });
  });

  // info 测试撤回消息编辑
  it('应该能撤回消息编辑', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useMessageEditSync(client));

    await act(async () => {
      const undone = await result.current.undoEdit('msg-1', 'topic-1');
      expect(undone).toBe(true);
    });

    expect(client.undoEditMessage).toHaveBeenCalledWith('msg-1', 'topic-1');

    await waitFor(() => {
      expect(message.success).toHaveBeenCalledWith('编辑已撤回');
    });
  });

  // info 测试撤回编辑失败
  it('应该在撤回失败时返回 false', async () => {
    const client = createMockClient({
      undoEditMessage: jest.fn().mockRejectedValue(new Error('撤回失败')),
    });

    const { result } = renderHook(() => useMessageEditSync(client));

    await act(async () => {
      const undone = await result.current.undoEdit('msg-1', 'topic-1');
      expect(undone).toBe(false);
    });
  });

  // info 测试编辑时 loading 状态
  it('应该在编辑时设置 isEditing 为 true', async () => {
    let resolveEdit: (value: unknown) => void;
    const editPromise = new Promise((resolve) => {
      resolveEdit = resolve;
    });

    const client = createMockClient({
      editMessage: jest.fn().mockReturnValue(editPromise),
    });

    const { result } = renderHook(() => useMessageEditSync(client));

    act(() => {
      result.current.editMessage({
        messageId: 'msg-1',
        newContent: 'editing...',
        topicId: 'topic-1',
      });
    });

    await waitFor(() => {
      expect(result.current.isEditing).toBe(true);
    });

    await act(async () => {
      resolveEdit!({
        messageId: 'msg-1',
        content: 'editing...',
        editedAt: Date.now(),
      });
    });
  });

  // info 测试编辑空内容被校验拒绝
  it('应该拒绝编辑空内容', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useMessageEditSync(client));

    await act(async () => {
      const edited = await result.current.editMessage({
        messageId: 'msg-1',
        newContent: '',
        topicId: 'topic-1',
      });
      expect(edited).toBe(false);
    });

    expect(client.editMessage).not.toHaveBeenCalled();
  });

  // info 测试编辑空消息 ID 被校验拒绝
  it('应该拒绝空消息 ID 的编辑请求', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useMessageEditSync(client));

    await act(async () => {
      const edited = await result.current.editMessage({
        messageId: '',
        newContent: 'content',
        topicId: 'topic-1',
      });
      expect(edited).toBe(false);
    });

    expect(client.editMessage).not.toHaveBeenCalled();
  });

  // info 测试编辑空话题 ID 被校验拒绝
  it('应该拒绝空话题 ID 的编辑请求', async () => {
    const client = createMockClient();

    const { result } = renderHook(() => useMessageEditSync(client));

    await act(async () => {
      const edited = await result.current.editMessage({
        messageId: 'msg-1',
        newContent: 'content',
        topicId: '',
      });
      expect(edited).toBe(false);
    });

    expect(client.editMessage).not.toHaveBeenCalled();
  });
});
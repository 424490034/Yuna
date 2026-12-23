/**
 * 回退编排 hook 单测：面板定位、回退落库、草稿恢复、撤销幂等与并发锁。
 */
import { act, renderHook } from '@testing-library/react';
import { useRewindSession } from '../../../../../../agent-chat/src/hooks/useRewindSession';
import { showStatusToast } from '../../../../../../agent-chat/src/utils/statusToastStore';
import type { ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';
import type { ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';

jest.mock('../../../../../../agent-chat/src/utils/statusToastStore', () => ({
  showStatusToast: jest.fn(),
}));

/** 已 mock 的提示函数 */
const mockedShowToast = showStatusToast as jest.MockedFunction<typeof showStatusToast>;

/** 构造消息 */
function message(partial: Partial<ChatMessage> & Pick<ChatMessage, 'role'>): ChatMessage {
  return { content: 'text', ...partial };
}

/** 构造 shell 桩 */
function buildShell(invoke: jest.Mock): Window['yunaShell'] {
  return { invoke } as unknown as Window['yunaShell'];
}

describe('useRewindSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('打开面板定位目标消息，确认后调用回退并弹出撤销提示', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, leafEntryId: 'leaf-1', droppedCount: 1 });
    const restoreDraft = jest.fn();
    const onReloadMessages = jest.fn();
    const messages = [
      message({ role: 'user', id: 'u1' }),
      message({ role: 'assistant', id: 'a1' }),
      message({ role: 'user', id: 'u2' }),
      message({ role: 'assistant', id: 'a2' }),
    ];
    const { result } = renderHook(() =>
      useRewindSession({
        threadId: 't1',
        messages,
        getDraftSegments: () => [{ id: 's1', kind: 'text', text: 'draft' }] as ComposerSegment[],
        restoreDraft,
        onReloadMessages,
        t: (key, params) => `${key}:${params?.count ?? ''}`,
        shell: buildShell(invoke),
      })
    );

    act(() => result.current.open('a1'));
    expect(result.current.panel).toEqual({ startIndex: 1 });

    await act(async () => {
      await result.current.confirm(1);
    });

    expect(invoke).toHaveBeenCalledWith('thread:rewind', {
      threadId: 't1',
      targetMessageId: 'a1',
    });
    expect(result.current.panel).toBeNull();
    expect(onReloadMessages).toHaveBeenCalledWith('t1');
    // info 截断轮次数按目标消息之后仍存续的用户轮次统计（a1 之后只剩 1 个用户轮次）
    expect(mockedShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'agent.rewind.done:1' })
    );
  });

  it('撤销恢复回退前草稿，重复点击只执行一次', async () => {
    const invoke = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, leafEntryId: 'leaf-1', droppedCount: 1 })
      .mockResolvedValue({ ok: true });
    const restoreDraft = jest.fn();
    const messages = [message({ role: 'user', id: 'u1' }), message({ role: 'assistant', id: 'a1' })];
    const draft: ComposerSegment[] = [{ id: 's1', kind: 'text', text: 'draft' }];
    const { result } = renderHook(() =>
      useRewindSession({
        threadId: 't1',
        messages,
        getDraftSegments: () => draft,
        restoreDraft,
        t: (key) => key,
        shell: buildShell(invoke),
      })
    );

    await act(async () => {
      await result.current.confirm(0);
    });

    const toastInput = mockedShowToast.mock.calls[0]?.[0];
    const runUndo = toastInput?.action?.run;
    expect(runUndo).toBeDefined();

    await act(async () => {
      runUndo?.();
    });
    await act(async () => {
      runUndo?.();
    });

    expect(invoke).toHaveBeenCalledWith('thread:restoreLeaf', {
      threadId: 't1',
      leafEntryId: 'leaf-1',
    });
    const restoreLeafCalls = invoke.mock.calls.filter(([channel]) => channel === 'thread:restoreLeaf');
    expect(restoreLeafCalls).toHaveLength(1);
    expect(restoreDraft).toHaveBeenCalledTimes(1);
    expect(restoreDraft).toHaveBeenCalledWith(draft);
  });

  it('打开面板读取线程分支图，关闭后释放', async () => {
    const graph = {
      currentLeafId: 'a1',
      nodes: [
        { id: 'u1', parentId: null, kind: 'message', role: 'user', text: '问题', branchCount: 1, timestamp: 1 },
        { id: 'a1', parentId: 'u1', kind: 'message', role: 'assistant', text: '回复', branchCount: 1, timestamp: 2 },
      ],
    };
    const invoke = jest.fn((channel: string) =>
      channel === 'threads:sessionGraph' ? Promise.resolve({ ok: true, graph }) : Promise.resolve({ ok: true })
    );
    const { result } = renderHook(() =>
      useRewindSession({
        threadId: 't1',
        messages: [message({ role: 'user', id: 'u1' }), message({ role: 'assistant', id: 'a1' })],
        getDraftSegments: () => [],
        restoreDraft: jest.fn(),
        t: (key) => key,
        shell: buildShell(invoke),
      })
    );

    await act(async () => {
      result.current.open('a1');
    });
    expect(invoke).toHaveBeenCalledWith('threads:sessionGraph', 't1');
    expect(result.current.graph?.nodes.map((node) => node.id)).toEqual(['u1', 'a1']);

    act(() => result.current.close());
    expect(result.current.panel).toBeNull();
    expect(result.current.graph).toBeNull();
  });

  it('侧分支条目回退直接使用节点 id', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, leafEntryId: 'leaf-1' });
    const messages = [message({ role: 'user', id: 'u1' })];
    const { result } = renderHook(() =>
      useRewindSession({
        threadId: 't1',
        messages,
        getDraftSegments: () => [],
        restoreDraft: jest.fn(),
        t: (key) => key,
        shell: buildShell(invoke),
      })
    );

    await act(async () => {
      await result.current.confirm(-1, 'side-entry');
    });
    expect(invoke).toHaveBeenCalledWith('thread:rewind', {
      threadId: 't1',
      targetMessageId: 'side-entry',
    });
  });

  it('回退执行中再次确认被并发锁拦截', async () => {
    let resolveRewind: (value: unknown) => void = () => undefined;
    const invoke = jest.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveRewind = resolve;
      })
    );
    const messages = [message({ role: 'user', id: 'u1' })];
    const { result } = renderHook(() =>
      useRewindSession({
        threadId: 't1',
        messages,
        getDraftSegments: () => [],
        restoreDraft: jest.fn(),
        t: (key) => key,
        shell: buildShell(invoke),
      })
    );

    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.confirm(0);
      void result.current.confirm(0);
    });
    expect(invoke).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRewind({ ok: true, leafEntryId: 'leaf-1' });
      await first;
    });
  });
});

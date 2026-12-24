/** 会话归档动作控制器：活动确认、批量拒绝、防重复提交与提示动作。 */
import { act, renderHook } from '@testing-library/react';

/** 工作区服务替身；每个用例前重置。 */
const mockService = {
  archiveSession: jest.fn(),
  unarchiveSession: jest.fn(),
  archiveAllSessions: jest.fn(),
  refresh: jest.fn(),
  list: {
    getSnapshot: jest.fn(() => ({
      items: [{ workspaceId: 'w1', path: 'D:/ws' }],
    })),
  },
};

jest.mock('../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceHostAdapter', () => ({
  getDshWorkspacesHostService: () => mockService,
}));

import { useSessionArchiveActions } from '../useSessionArchiveActions';

/** 构造带结构化 rpcError 的归档异常。 */
function archiveFailure(code: string, details: unknown): Error & { rpcError: unknown } {
  return Object.assign(new Error(code), { rpcError: { code, details } });
}

/** 返回 Hook 的默认入参。 */
function makeProps(overrides: Partial<Parameters<typeof useSessionArchiveActions>[0]> = {}) {
  return {
    currentId: 's0',
    titleOf: (id: string) => `标题-${id}`,
    refresh: jest.fn(async () => undefined),
    onArchivedCurrent: jest.fn(async () => undefined),
    onFilterShowArchived: jest.fn(),
    ...overrides,
  };
}

describe('useSessionArchiveActions', () => {
  beforeEach(() => {
    mockService.archiveSession.mockReset().mockResolvedValue(undefined);
    mockService.unarchiveSession.mockReset().mockResolvedValue(undefined);
    mockService.archiveAllSessions.mockReset().mockResolvedValue([]);
    mockService.refresh.mockReset().mockResolvedValue(undefined);
    mockService.list.getSnapshot.mockReset().mockReturnValue({
      items: [{ workspaceId: 'w1', path: 'D:/ws' }],
    });
  });

  it('空闲归档成功显示可撤销提示并刷新列表', async () => {
    const props = makeProps();
    const { result } = renderHook(() => useSessionArchiveActions(props));
    await act(async () => {
      await result.current.archive({ id: 's1' });
    });
    expect(mockService.archiveSession).toHaveBeenCalledWith('s1');
    expect(result.current.notice).toMatchObject({ kind: 'archived', sessionId: 's1', title: '标题-s1' });
    expect(result.current.busyIds.size).toBe(0);
    expect(props.refresh).toHaveBeenCalled();
    expect(props.onArchivedCurrent).not.toHaveBeenCalled();
  });

  it('活动拒绝转为确认请求，确认时带 stopActivity 并显示停止归档提示', async () => {
    mockService.archiveSession
      .mockRejectedValueOnce(archiveFailure('workspace/session-active', {
        activity: [{ kind: 'turn' }, { kind: 'job', items: [{ id: 'j1', label: '构建' }] }],
      }))
      .mockResolvedValueOnce(undefined);
    const props = makeProps({ currentId: 's1' });
    const { result } = renderHook(() => useSessionArchiveActions(props));
    await act(async () => {
      await result.current.archive({ id: 's1' });
    });
    expect(result.current.confirmRequest).toMatchObject({
      sessionId: 's1', title: '标题-s1',
      activity: [{ kind: 'turn' }, { kind: 'job', items: [{ id: 'j1', label: '构建' }] }],
    });
    expect(result.current.notice).toBeNull();

    await act(async () => {
      await result.current.confirmArchive();
    });
    expect(mockService.archiveSession).toHaveBeenLastCalledWith('s1', { stopActivity: true });
    expect(result.current.confirmRequest).toBeNull();
    expect(result.current.notice).toMatchObject({ kind: 'stoppedArchived', sessionId: 's1' });
    expect(props.onArchivedCurrent).toHaveBeenCalledWith('s1');
    expect(result.current.confirmBusy).toBe(false);
  });

  it('确认框取消与提交失败都保留明确状态，并可重试', async () => {
    mockService.archiveSession.mockRejectedValueOnce(
      archiveFailure('workspace/session-active', { activity: [{ kind: 'turn' }] }),
    );
    const { result } = renderHook(() => useSessionArchiveActions(makeProps()));
    await act(async () => {
      await result.current.archive({ id: 's1' });
    });
    act(() => result.current.cancelConfirm());
    expect(result.current.confirmRequest).toBeNull();

    mockService.archiveSession
      .mockRejectedValueOnce(archiveFailure('workspace/session-active', { activity: [{ kind: 'turn' }] }))
      .mockRejectedValueOnce(new Error('停止失败'))
      .mockResolvedValueOnce(undefined);
    await act(async () => {
      await result.current.archive({ id: 's1' });
    });
    await act(async () => {
      await result.current.confirmArchive();
    });
    expect(result.current.confirmRequest).not.toBeNull();
    expect(result.current.confirmError).toBe('停止失败');
    expect(result.current.confirmBusy).toBe(false);
    await act(async () => {
      await result.current.confirmArchive();
    });
    expect(result.current.confirmRequest).toBeNull();
  });

  it('同一会话正在提交时第二次归档直接忽略', async () => {
    /** 挂起第一次归档，验证第二次调用不产生 RPC */
    let release: (() => void) | undefined;
    mockService.archiveSession.mockImplementationOnce(
      () => new Promise<void>((resolve) => { release = resolve; }),
    );
    const { result } = renderHook(() => useSessionArchiveActions(makeProps()));
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.archive({ id: 's1' });
      void result.current.archive({ id: 's1' });
    });
    expect(result.current.busyIds.has('s1')).toBe(true);
    expect(mockService.archiveSession).toHaveBeenCalledTimes(1);
    await act(async () => {
      release?.();
      await first;
    });
    expect(result.current.busyIds.size).toBe(0);
  });

  it('批量活动拒绝只提示活跃数量，不打开单会话确认框', async () => {
    mockService.archiveAllSessions.mockRejectedValueOnce(
      archiveFailure('workspace/sessions-active', { sessions: [{ sessionId: 's1' }, { sessionId: 's2' }] }),
    );
    const { result } = renderHook(() => useSessionArchiveActions(makeProps()));
    await act(async () => {
      await result.current.archiveAll('D:/ws');
    });
    expect(result.current.notice).toMatchObject({ kind: 'bulkActive', count: 2 });
    expect(result.current.confirmRequest).toBeNull();
    expect(result.current.archiveAllBusy).toBe(false);
  });

  it('批量成功显示数量、归档当前会话并刷新', async () => {
    mockService.archiveAllSessions.mockResolvedValueOnce(['s1', 's2']);
    const props = makeProps({ currentId: 's1' });
    const { result } = renderHook(() => useSessionArchiveActions(props));
    await act(async () => {
      await result.current.archiveAll('D:/ws');
    });
    expect(mockService.archiveAllSessions).toHaveBeenCalledWith('w1');
    expect(result.current.notice).toMatchObject({ kind: 'bulkArchived', count: 2 });
    expect(props.onArchivedCurrent).toHaveBeenCalledWith('s1');
    expect(props.refresh).toHaveBeenCalled();
    expect(result.current.archiveAllBusy).toBe(false);
  });

  it('提示动作可撤销单条归档或切到显示归档，并清除提示', async () => {
    const props = makeProps();
    const { result } = renderHook(() => useSessionArchiveActions(props));
    await act(async () => {
      await result.current.archive({ id: 's1' });
    });
    const notice = result.current.notice!;
    await act(async () => {
      await result.current.undoArchive(notice);
    });
    expect(mockService.unarchiveSession).toHaveBeenCalledWith('s1');
    expect(result.current.notice).toBeNull();

    await act(async () => {
      await result.current.archive({ id: 's2' });
    });
    act(() => result.current.showArchivedFromNotice());
    expect(props.onFilterShowArchived).toHaveBeenCalled();
    expect(result.current.notice).toBeNull();
  });

  it('普通失败显示失败提示且不改变确认状态', async () => {
    mockService.archiveSession.mockRejectedValueOnce(new Error('磁盘失败'));
    const { result } = renderHook(() => useSessionArchiveActions(makeProps()));
    await act(async () => {
      await result.current.archive({ id: 's1' });
    });
    expect(result.current.notice).toMatchObject({ kind: 'failed' });
    expect(result.current.confirmRequest).toBeNull();
  });

  it('归档行不可打开时显示中性说明提示', () => {
    const { result } = renderHook(() => useSessionArchiveActions(makeProps()));
    act(() => result.current.notifyArchivedNotOpenable());
    expect(result.current.notice).toMatchObject({ kind: 'archivedNotOpenable' });
  });
});

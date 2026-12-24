/**
 * @jest-environment jsdom
 */
/** 工作区快照跨窗口刷新与调用串行化回归。 */
describe('dshWorkspaceHostAdapter', () => {
  afterEach(() => {
    delete (window as unknown as { yunaShell?: unknown }).yunaShell;
    jest.resetModules();
  });

  it('收到主进程 dsh_workspace_changed 通知后重新读取权威快照', async () => {
    let notify: ((payload: unknown) => void) | undefined;
    const snapshot = (title: string) => ({ ok: true, items: [{
      workspaceId: 'w1', path: 'C:/ws', title, sessionIds: [], createdAt: 'a', updatedAt: 'b',
    }], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null });
    const invoke = jest.fn().mockResolvedValueOnce(snapshot('Old')).mockResolvedValueOnce(snapshot('New'));
    (window as unknown as { yunaShell?: unknown }).yunaShell = {
      invoke,
      subscribeChat(callback: (payload: unknown) => void) { notify = callback; return () => undefined; },
    };
    const { getDshWorkspacesHostService } = await import('../../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceHostAdapter');
    const service = getDshWorkspacesHostService();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(service.list.getSnapshot().items[0]?.title).toBe('Old');
    notify?.({ type: 'dsh_workspace_changed' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(service.list.getSnapshot().items[0]?.title).toBe('New');
    expect(invoke).toHaveBeenCalledWith('workspace:dshSnapshot');
  });

  it('归档拒绝时保留主进程返回的结构化活动详情', async () => {
    const activity = [
      { kind: 'turn' },
      { kind: 'job', items: [{ id: 'job-1', label: '构建项目' }] },
    ];
    const snapshot = { ok: true, items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null };
    const invoke = jest.fn(async (channel: string) => channel === 'workspace:dshSnapshot'
      ? snapshot
      : { ok: false, error: 'workspace/session-active', details: { activity } });
    (window as unknown as { yunaShell?: unknown }).yunaShell = {
      invoke,
      subscribeChat: () => () => undefined,
      subscribeThreadsChanged: () => () => undefined,
    };
    const { getDshWorkspacesHostService } = await import('../../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceHostAdapter');
    const service = getDshWorkspacesHostService();
    await new Promise(resolve => setTimeout(resolve, 0));

    await expect(service.archiveSession('s1')).rejects.toMatchObject({
      rpcError: { code: 'workspace/session-active', details: { activity } },
    });
    expect(service.list.getSnapshot().archivedSessionIds).toEqual([]);
  });
});

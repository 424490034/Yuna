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
});

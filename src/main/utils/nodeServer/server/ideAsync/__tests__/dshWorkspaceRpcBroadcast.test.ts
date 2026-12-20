/** DSH 工作区写操作跨窗口刷新回归。 */
const broadcast = jest.fn();
const deleteWorkspace = jest.fn();
const renameWorkspace = jest.fn((workspaceId: string, title: string) => ({
  workspaceId, path: '/ws', title, sessionIds: [], createdAt: 'a', updatedAt: 'b',
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({ broadcastToYunaWindows: broadcast }));
jest.mock('electron', () => ({ app: { getPath: () => '/tmp' } }));
jest.mock('../dshWorkspaceRegistry', () => ({
  DshWorkspaceRegistryError: class DshWorkspaceRegistryError extends Error {
    constructor(public code: string, message: string) { super(message); }
  },
  createDshWorkspace: jest.fn(),
  importDshWorkspace: jest.fn(),
  initializeDshDefaultWorkspace: jest.fn(),
  getDshWorkspaceSnapshot: jest.fn(() => ({
    items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null,
  })),
  renameDshWorkspace: renameWorkspace,
  deleteDshWorkspace: deleteWorkspace,
  insertDshWorkspaceBefore: jest.fn(),
  archiveDshSession: jest.fn(),
  unarchiveDshSession: jest.fn(),
  archiveAllDshWorkspaceSessions: jest.fn(),
  pinDshSession: jest.fn(),
  unpinDshSession: jest.fn(),
  insertDshSessionBefore: jest.fn(),
}));

import { dshWorkspaceHandlers } from '../dshWorkspaceRpc';

describe('dshWorkspaceRpc broadcasts', () => {
  beforeEach(() => {
    broadcast.mockReset();
    deleteWorkspace.mockReset();
    renameWorkspace.mockClear();
  });

  it('删除与重命名成功后通知所有窗口刷新 DSH 工作区快照', async () => {
    await dshWorkspaceHandlers['workspace:dshDelete']!({ args: [{ workspaceId: 'w1' }] } as never);
    expect(deleteWorkspace).toHaveBeenCalledWith('w1');
    expect(broadcast).toHaveBeenLastCalledWith('ide-chat:event', { type: 'dsh_workspace_changed' });

    const renamed = await dshWorkspaceHandlers['workspace:dshRename']!({
      args: [{ workspaceId: 'w1', title: 'Renamed' }],
    } as never);
    expect(renamed).toMatchObject({ ok: true, workspace: { title: 'Renamed' } });
    expect(broadcast).toHaveBeenCalledTimes(2);
  });
});

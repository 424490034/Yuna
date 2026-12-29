/** DSH 工作区写操作跨窗口刷新回归。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const broadcast = jest.fn();
const deleteWorkspace = jest.fn();
const archiveSession = jest.fn();
const archiveAllSessions = jest.fn();
const renameWorkspace = jest.fn((workspaceId: string, title: string) => ({
  workspaceId, path: '/ws', title, sessionIds: [], createdAt: 'a', updatedAt: 'b',
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({ broadcastToYunaWindows: broadcast }));
jest.mock('electron', () => ({ app: { getPath: () => '/tmp' } }));
jest.mock('../dshWorkspaceRegistry', () => ({
  DshWorkspaceRegistryError: class DshWorkspaceRegistryError extends Error {
    constructor(public code: string, message: string, public details?: unknown) { super(message); }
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
  archiveDshSession: archiveSession,
  unarchiveDshSession: jest.fn(),
  archiveAllDshWorkspaceSessions: archiveAllSessions,
  pinDshSession: jest.fn(),
  unpinDshSession: jest.fn(),
  insertDshSessionBefore: jest.fn(),
}));

import { DshWorkspaceRegistryError } from '../dshWorkspaceRegistry';
import { dshWorkspaceHandlers } from '../dshWorkspaceRpc';

describe('dshWorkspaceRpc broadcasts', () => {
  beforeEach(() => {
    broadcast.mockReset();
    deleteWorkspace.mockReset();
    renameWorkspace.mockClear();
    archiveSession.mockReset();
    archiveAllSessions.mockReset();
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

  it('运行中归档拒绝时把活动详情透传给前端，且不广播成功刷新', async () => {
    const activity = [
      { kind: 'turn' },
      { kind: 'job', items: [{ id: 'job-1', label: '构建项目' }] },
    ];
    archiveSession.mockRejectedValueOnce(
      new DshWorkspaceRegistryError('workspace/session-active', 'session has running work', { activity }),
    );

    const result = await dshWorkspaceHandlers['workspace:dshArchiveSession']!({
      args: [{ sessionId: 's1' }],
    } as never);

    expect(result).toEqual({ ok: false, error: 'workspace/session-active', details: { activity } });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('批量归档拒绝时保留带会话语义的错误详情', async () => {
    const sessions = [{ sessionId: 's2', activity: [{ kind: 'turn' }] }];
    archiveAllSessions.mockRejectedValueOnce(
      new DshWorkspaceRegistryError('workspace/sessions-active', 'workspace sessions have running work', { sessions }),
    );

    const result = await dshWorkspaceHandlers['workspace:dshArchiveAllSessions']!({
      args: [{ workspaceId: 'w1' }],
    } as never);

    expect(result).toEqual({ ok: false, error: 'workspace/sessions-active', details: { sessions } });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('软件安装目录不能被登记为 DSH 工作区', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-workspace-guard-'));
    const installDir = path.join(base, 'yuna_prod');
    fs.mkdirSync(installDir);
    const registry = jest.requireMock('../dshWorkspaceRegistry') as {
      createDshWorkspace: jest.Mock;
    };
    registry.createDshWorkspace.mockReset();
    const previous = process.env.YUNA_INSTALL_DIR;
    process.env.YUNA_INSTALL_DIR = installDir;
    try {
      const result = await dshWorkspaceHandlers['workspace:dshCreate']!({
        args: [installDir],
      } as never);
      expect(result).toMatchObject({ ok: false, error: 'workspace/invalid-path' });
      expect(registry.createDshWorkspace).not.toHaveBeenCalled();
      expect(broadcast).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.YUNA_INSTALL_DIR;
      else process.env.YUNA_INSTALL_DIR = previous;
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

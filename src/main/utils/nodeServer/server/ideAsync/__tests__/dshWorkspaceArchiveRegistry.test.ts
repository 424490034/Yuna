/** DSH 工作区归档登记簿：活动拒绝、持久化顺序、置顶联动与批量原子性。 */
import path from 'node:path';

const mockStoreData = new Map<string, unknown>();
const mockWorkspaceStore = {
  get: jest.fn((key: string) => mockStoreData.get(key)),
  set: jest.fn((key: string, value: unknown) => {
    mockStoreData.set(key, value);
  }),
  delete: jest.fn((key: string) => {
    mockStoreData.delete(key);
  }),
};
let mockPinnedIds: string[] = [];
const mockClearSessionPinsStrict = jest.fn();

jest.mock('../workspaceSnapshotStore', () => ({
  workspaceStore: mockWorkspaceStore,
  folderIdentityOf: (workspacePath: string) => `folder:${workspacePath}`,
}));

jest.mock('../../../../aiRuntime/ide/chat/sessionPinPersistence', () => ({
  loadPinnedSessionIds: jest.fn(() => [...mockPinnedIds]),
  clearSessionPinsStrict: (sessionIds: readonly string[]) => mockClearSessionPinsStrict(sessionIds),
}));

import {
  archiveAllDshWorkspaceSessions,
  archiveDshSession,
  createDshWorkspace,
  DshWorkspaceRegistryError,
  getDshWorkspaceSnapshot,
  registerDshWorkspaceSessionProvider,
  resetDshWorkspaceSessionProviderForTest,
  unarchiveDshSession,
  type DshWorkspaceActivity,
  type DshWorkspaceSessionProvider,
} from '../dshWorkspaceRegistry';

/** 创建一个可按会话覆盖活动和停止行为的宿主提供方。 */
function createProvider(
  sessionIds: readonly string[],
  activityById: Readonly<Record<string, readonly DshWorkspaceActivity[]>> = {},
) {
  /** 每个会话在一次用例内的归档写入与置顶快照。 */
  const stopSnapshots = new Map<string, { archived: readonly string[]; pins: readonly string[] }>();
  /** 按会话返回活动；无配置时视为空闲。 */
  const listActivity = jest.fn(async (sessionId: string) => activityById[sessionId] ?? []);
  /** 停止活动前记录已落盘的归档和置顶，供顺序断言。 */
  const stopActivity = jest.fn(async (sessionId: string) => {
    stopSnapshots.set(sessionId, {
      archived: [...getDshWorkspaceSnapshot().archivedSessionIds],
      pins: [...mockPinnedIds],
    });
  });
  /** 交给登记簿使用的会话提供方。 */
  const provider: DshWorkspaceSessionProvider = {
    list: () => sessionIds.map((sessionId) => ({
      sessionId,
      identity: `folder:${path.resolve('/workspace')}`,
      running: (activityById[sessionId] ?? []).some((item) => item.kind === 'turn'),
      updatedAt: 1,
    })),
    listActivity,
    stopActivity,
  };
  return { provider, listActivity, stopActivity, stopSnapshots };
}

/** 新建工作区并返回它的归档查询上下文。 */
function seedWorkspace() {
  /** 测试工作区路径。 */
  const workspacePath = path.resolve('/workspace');
  /** 登记后的工作区行。 */
  const workspace = createDshWorkspace(workspacePath).workspace;
  return { workspacePath, workspaceId: workspace.workspaceId };
}

describe('dshWorkspaceRegistry 归档', () => {
  beforeEach(() => {
    mockStoreData.clear();
    mockPinnedIds = [];
    mockClearSessionPinsStrict.mockReset();
    mockClearSessionPinsStrict.mockImplementation((sessionIds: readonly string[]) => {
      const removed = new Set(sessionIds);
      mockPinnedIds = mockPinnedIds.filter((id) => !removed.has(id));
    });
    mockWorkspaceStore.set.mockClear();
    resetDshWorkspaceSessionProviderForTest();
  });

  afterEach(() => {
    resetDshWorkspaceSessionProviderForTest();
  });

  it('空闲归档写入归档集合并清除置顶，取消归档不恢复置顶且保持幂等', async () => {
    const { workspaceId } = seedWorkspace();
    const { provider } = createProvider(['s1', 's2']);
    registerDshWorkspaceSessionProvider(provider);
    mockPinnedIds = ['s1', 's2'];

    await archiveDshSession('s1');
    expect(getDshWorkspaceSnapshot().archivedSessionIds).toEqual(['s1']);
    expect(mockPinnedIds).toEqual(['s2']);
    expect(getDshWorkspaceSnapshot().items[0]?.sessionIds).toEqual(['s1', 's2']);

    mockWorkspaceStore.set.mockClear();
    await archiveDshSession('s1');
    expect(mockWorkspaceStore.set).not.toHaveBeenCalled();
    expect(mockClearSessionPinsStrict).toHaveBeenCalledTimes(1);

    unarchiveDshSession('s1');
    expect(getDshWorkspaceSnapshot().archivedSessionIds).toEqual([]);
    expect(mockPinnedIds).toEqual(['s2']);
    expect(getDshWorkspaceSnapshot().items.find((item) => item.workspaceId === workspaceId)?.sessionIds)
      .toEqual(['s1', 's2']);

    mockWorkspaceStore.set.mockClear();
    unarchiveDshSession('s1');
    expect(mockWorkspaceStore.set).not.toHaveBeenCalled();
  });

  it('存在活动且未确认时拒绝归档并返回完整详情，不写入、不清置顶、不停止', async () => {
    seedWorkspace();
    const activity: readonly DshWorkspaceActivity[] = [
      { kind: 'turn' },
      { kind: 'job', items: [{ id: 'job-1', label: '构建项目' }] },
      { kind: 'subagent', items: [{ id: 'agent-1', label: '审查代码' }] },
    ];
    const { provider, stopActivity } = createProvider(['s1'], { s1: activity });
    registerDshWorkspaceSessionProvider(provider);
    mockPinnedIds = ['s1'];
    mockWorkspaceStore.set.mockClear();

    /** 拒绝结果保留结构化活动供确认框使用。 */
    let failure: unknown;
    try {
      await archiveDshSession('s1');
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(DshWorkspaceRegistryError);
    expect(failure).toMatchObject({
      code: 'workspace/session-active',
      details: { activity },
    });
    expect(mockWorkspaceStore.set).not.toHaveBeenCalled();
    expect(mockPinnedIds).toEqual(['s1']);
    expect(stopActivity).not.toHaveBeenCalled();
    expect(getDshWorkspaceSnapshot().archivedSessionIds).toEqual([]);
  });

  it('确认归档跳过活动检查，先持久化归档并清置顶，再请求停止', async () => {
    seedWorkspace();
    const activity: readonly DshWorkspaceActivity[] = [{ kind: 'turn' }];
    const { provider, listActivity, stopActivity, stopSnapshots } = createProvider(['s1'], { s1: activity });
    registerDshWorkspaceSessionProvider(provider);
    mockPinnedIds = ['s1'];

    await archiveDshSession('s1', { stopActivity: true });

    expect(listActivity).not.toHaveBeenCalled();
    expect(stopActivity).toHaveBeenCalledWith('s1');
    expect(stopSnapshots.get('s1')?.archived).toEqual(['s1']);
    expect(stopSnapshots.get('s1')?.pins).toEqual([]);
  });

  it('停止提供方拒绝时归档与取消置顶仍然保留，且只记录失败', async () => {
    seedWorkspace();
    const { provider, stopActivity } = createProvider(['s1']);
    stopActivity.mockRejectedValue(new Error('stop failed'));
    registerDshWorkspaceSessionProvider(provider);
    mockPinnedIds = ['s1'];

    await expect(archiveDshSession('s1', { stopActivity: true })).resolves.toBeUndefined();
    expect(getDshWorkspaceSnapshot().archivedSessionIds).toEqual(['s1']);
    expect(mockPinnedIds).toEqual([]);
  });

  it('清除置顶失败时回滚新写入的归档标记，且不发出停止', async () => {
    seedWorkspace();
    const { provider, stopActivity } = createProvider(['s1']);
    registerDshWorkspaceSessionProvider(provider);
    mockPinnedIds = ['s1'];
    mockClearSessionPinsStrict.mockImplementationOnce(() => {
      throw new Error('pin write failed');
    });

    await expect(archiveDshSession('s1', { stopActivity: true })).rejects.toMatchObject({
      code: 'workspace/archive-failed',
    });
    expect(getDshWorkspaceSnapshot().archivedSessionIds).toEqual([]);
    expect(mockPinnedIds).toEqual(['s1']);
    expect(stopActivity).not.toHaveBeenCalled();
  });

  it('批量归档遇到任一活动时整批拒绝，不写入、不清置顶、不停止', async () => {
    const { workspaceId } = seedWorkspace();
    const active: readonly DshWorkspaceActivity[] = [{ kind: 'job', items: [{ id: 'job-2' }] }];
    const { provider, stopActivity } = createProvider(['s1', 's2'], { s2: active });
    registerDshWorkspaceSessionProvider(provider);
    mockPinnedIds = ['s1'];
    mockWorkspaceStore.set.mockClear();

    await expect(archiveAllDshWorkspaceSessions(workspaceId)).rejects.toMatchObject({
      code: 'workspace/sessions-active',
      details: { sessions: [{ sessionId: 's2', activity: active }] },
    });
    expect(mockWorkspaceStore.set).not.toHaveBeenCalled();
    expect(mockPinnedIds).toEqual(['s1']);
    expect(stopActivity).not.toHaveBeenCalled();
    expect(getDshWorkspaceSnapshot().archivedSessionIds).toEqual([]);
  });

  it('批量归档成功时一次写入全部未归档成员、清除置顶、不停止工作，重复调用为空操作', async () => {
    const { workspaceId } = seedWorkspace();
    const { provider, stopActivity } = createProvider(['s1', 's2', 's3']);
    registerDshWorkspaceSessionProvider(provider);
    mockPinnedIds = ['s2', 's3'];
    mockWorkspaceStore.set.mockClear();

    await expect(archiveAllDshWorkspaceSessions(workspaceId)).resolves.toEqual(['s1', 's2', 's3']);
    expect(mockWorkspaceStore.set).toHaveBeenCalledTimes(1);
    expect(getDshWorkspaceSnapshot().archivedSessionIds).toEqual(['s1', 's2', 's3']);
    expect(mockPinnedIds).toEqual([]);
    expect(stopActivity).not.toHaveBeenCalled();

    await archiveDshSession('s1');
    await archiveDshSession('s2');
    mockWorkspaceStore.set.mockClear();
    mockClearSessionPinsStrict.mockClear();
    await expect(archiveAllDshWorkspaceSessions(workspaceId)).resolves.toEqual([]);
    expect(mockWorkspaceStore.set).not.toHaveBeenCalled();
    expect(mockClearSessionPinsStrict).not.toHaveBeenCalled();
  });
});

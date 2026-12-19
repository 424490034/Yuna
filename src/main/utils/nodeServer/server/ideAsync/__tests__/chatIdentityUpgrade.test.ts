/**
 * chatRpc 工作区身份升级/查询侧集成测试（覆盖工作区身份语义）。
 *
 * 覆盖：folder 态建会话 → addReference 升级（threads 随身份迁移）→ saveUntitled 迁移到
 * file 键 → listAgentSidebar 路径→身份键映射 → 重开主项目目录后会话与 folder 身份隔离。
 */

import './helpers/messagePortPolyfill';

// info 隔离重依赖链（chatRpc 依赖面；与 workspaceUntitled.test 相同思路）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/chat-upgrade-test-attachments'),
  abortIdeChat: jest.fn(),
  createIdeChatMessageId: jest.fn(() => 'msg-test'),
  getIdeRunningTurnSummaries: jest.fn(() => []),
  isIdeChatRunning: jest.fn(() => false),
  pushIdeChatEvent: jest.fn(),
  readIdeSettingsRootSnapshot: jest.fn(() => ({})),
  readAgentSettingsSnapshot: jest.fn(() => ({})),
  resolveSideCommandForSend: jest.fn(async () => null),
  readIdeMemoryExtractionThresholds: jest.fn(() => ({
    beforeFirst: 10,
    between: 10,
    toolCallsBetween: 10,
  })),
  readIdeUsageEvents: jest.fn(() => []),
  readIdeUsageStatsSetting: jest.fn(() => true),
  registerSubAgentLiveTextSink: jest.fn(),
  registerSubAgentProgressSink: jest.fn(),
  registerIdeThreadModelOverrideReader: jest.fn(),
  registerTaskStepsProgressStore: jest.fn(),
  removeSubAgentTasksForThread: jest.fn(),
  runIdeChatTurn: jest.fn(),
  listSubAgentSnapshotViews: jest.fn(() => []),
  snapshotSubAgentRegistry: jest.fn(() => []),
  restoreSubAgentRegistry: jest.fn(),
  generateIdeThreadTitle: jest.fn(),
  hasRunningIdeTurn: jest.fn(() => false),
  resumeIdeTurnFromGate: jest.fn(),
  setAbortReconcileSink: jest.fn(),
  setPendingGateSink: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/team/ideTeamOrchestrator', () => ({
  getIdeTeamSessionSnapshot: jest.fn(() => null),
  startTeamTurn: jest.fn(),
  respondTeamPlanApproval: jest.fn(),
  abortTeamSessionIfRunning: jest.fn(),
  isTeamSessionRunning: jest.fn(() => false),
  removeIdeTeamSessionRecord: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/agentSnapshotService', () => ({
  acceptFileHunkInWorkspace: jest.fn(),
  applyChunkToWorkspace: jest.fn(),
  revertFileHunkInWorkspace: jest.fn(),
  clearThreadSnapshots: jest.fn(),
  getSnapshotPreviousContent: jest.fn(() => null),
  keepSnapshots: jest.fn(),
  listSnapshotPaths: jest.fn(() => []),
  revertAllToSnapshot: jest.fn(),
  revertFileToSnapshot: jest.fn(),
  seedSnapshot: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/usageStatsService', () => ({
  readAgentLineByDay: jest.fn(() => ({})),
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/memory/memdir', () => ({
  buildMemoryEntrypoint: jest.fn(),
  MEMORY_DIR: '.yuna/memory',
  MEMORY_ENTRYPOINT_NAME: 'AGENTS.md',
  scanMemoryTopicFiles: jest.fn(() => []),
}));
jest.mock('../../../../aiRuntime/ide/chat/gitContextBlock', () => ({
  clearGitContextCacheForRoot: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/extractSkillsCore', () => ({
  migrateLegacyAutoSkillDirs: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/diskSkillsCompatCore', () => ({
  listDiskSkillsCompat: jest.fn(() => []),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  // info 窗口级工作区隔离新增通道（本套件无独立窗口语义，统一空实现）
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
  broadcastToYunaWindows: jest.fn(),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import workspaceRpc from '../workspaceRpc';
import chatRpc, { clearIdeChatStore } from '../chatRpc';
import { runIdeChatTurn } from '../../../../aiRuntime/ide/chat/ideChatService';
import {
  workspaceStore,
  writeWorkspaceSnapshotV2,
} from '../workspaceSnapshot';
import { registerWindowRoot, unregisterWindowRoot } from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';

type WorkspaceProps = Parameters<typeof workspaceRpc>[0];
type ChatProps = Parameters<typeof chatRpc>[0];

/** 路径 → folder/身份键归一形（与主进程 normRootKey 同形） */
function normKeyOf(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 构造 workspaceRpc 入参（缺省不带窗口身份走 legacy 全局语义；窗口级用例显式传入已注册 winId） */
function makeProps(action: string, args: unknown[], winId = ''): WorkspaceProps {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as WorkspaceProps;
}

/** 构造 chatRpc 入参（与 workspaceRpc 请求信封同构，类型独立断言） */
function makeChatProps(action: string, args: unknown[], winId = ''): ChatProps {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as ChatProps;
}

let base = '';
let mainRoot = '';
let refRoot = '';

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-upgrade-'));
  mainRoot = path.join(base, 'main');
  refRoot = path.join(base, 'ref');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.mkdir(refRoot, { recursive: true });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(base, { recursive: true, force: true });
});

describe('工作区身份升级与会话归属', () => {
  it('folder 建会话 → addReference 升级迁移 → saveUntitled 迁 file → 重开目录隔离', async () => {
    // info 1. folder 态挂载并建会话：归属 folder:<main>
    await workspaceRpc(makeProps('workspace:openPath', [mainRoot]));
    const created = (await chatRpc(
      makeChatProps('threads:create', []),
    )) as unknown as { ok: boolean };
    expect(created.ok).toBe(true);
    const beforeUpgrade = (await chatRpc(
      makeChatProps('threads:listLight', []),
    )) as unknown as { threads: unknown[] };
    expect(beforeUpgrade.threads).toHaveLength(1);

    // info 2. 绑定子项目升级 untitled：threads 随身份迁移，当前列表仍命中
    const add = await workspaceRpc(makeProps('workspace:addReference', [refRoot]));
    expect(add.ok).toBe(true);
    const afterUpgrade = (await chatRpc(
      makeChatProps('threads:listLight', []),
    )) as unknown as { threads: unknown[] };
    expect(afterUpgrade.threads).toHaveLength(1);

    // info 3. 保存工作区：身份 untitled→file，threads 一并迁移，会话不丢
    const target = path.join(path.dirname(mainRoot), 'main.yuna-workspace');
    const saved = await workspaceRpc(makeProps('workspace:saveUntitled', [target]));
    expect(saved.ok).toBe(true);
    const afterSave = (await chatRpc(
      makeChatProps('threads:listLight', []),
    )) as unknown as { threads: unknown[] };
    expect(afterSave.threads).toHaveLength(1);

    // info 4. listAgentSidebar 传主项目路径：主进程映射到当前 file 身份键命中
    const sidebar = (await chatRpc(
      makeChatProps('threads:listAgentSidebar', [[mainRoot]]),
    )) as unknown as {
      workspaces: Array<{ resolvedPath: string | null; threads: unknown[] }>;
    };
    expect(sidebar.workspaces).toHaveLength(1);
    expect(sidebar.workspaces[0].resolvedPath).toBe(mainRoot);
    expect(sidebar.workspaces[0].threads).toHaveLength(1);

    // info 5. 重开主项目目录：回到 folder 身份，工作区会话被隔离（不出现）
    const reopened = await workspaceRpc(makeProps('workspace:openPath', [mainRoot]));
    expect(reopened.ok).toBe(true);
    const afterReopen = (await chatRpc(
      makeChatProps('threads:listLight', []),
    )) as unknown as { threads: unknown[] };
    expect(afterReopen.threads).toHaveLength(0);
  });
});

describe('窗口级线程列出与身份迁移（窗口身份 ≠ 全局身份）', () => {
  /** 以 .yuna-workspace 文件挂载的 editor 窗口（file 身份，非 folder 形态） */
  const winId = 'win-scope-sidebar';
  /** 以 untitled 临时文件挂载、用于另存为的 editor 窗口 */
  const saveWinId = 'win-scope-save';
  let winRoot = '';
  let winRef = '';
  let wsFile = '';

  beforeAll(async () => {
    winRoot = path.join(base, 'scope-main');
    winRef = path.join(base, 'scope-ref');
    wsFile = path.join(base, 'scope.yuna-workspace');
    await fs.mkdir(winRoot, { recursive: true });
    await fs.mkdir(winRef, { recursive: true });
    await fs.writeFile(
      wsFile,
      JSON.stringify({ folders: [{ path: winRoot }, { path: winRef }] }),
      'utf-8',
    );
  });

  afterAll(() => {
    unregisterWindowRoot(winId);
    unregisterWindowRoot(saveWinId);
  });

  /** 全局挂载 mainRoot（folder 身份），与下述窗口身份不同口径 */
  function seedGlobalFolderWorkspace(): void {
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: {},
      untitledConfigPath: null,
      identity: `folder:${normKeyOf(mainRoot)}`,
    });
  }

  it('listAgentSidebar：路径→身份键按窗口身份映射（file 挂载），不按全局 folder 身份', async () => {
    clearIdeChatStore();
    seedGlobalFolderWorkspace();
    // info 窗口以 .yuna-workspace 文件挂载：窗口身份为 file 键，全局身份为 folder 键
    registerWindowRoot(winId, winRoot, wsFile);

    // info 全局身份下的线程（未注册窗口回落全局身份）
    const globalCreated = (await chatRpc(makeChatProps('threads:create', []))) as unknown as {
      id: string;
    };
    // info 本窗口身份下的线程
    const winCreated = (await chatRpc(
      makeChatProps('threads:create', [], winId),
    )) as unknown as { id: string };

    const sidebar = (await chatRpc(
      makeChatProps('threads:listAgentSidebar', [[winRoot]], winId),
    )) as unknown as {
      workspaces: Array<{ resolvedPath: string | null; threads: Array<{ id: string }> }>;
    };
    expect(sidebar.workspaces).toHaveLength(1);
    expect(sidebar.workspaces[0].resolvedPath).toBe(winRoot);
    // info 本窗口工作区路径只命中本窗口身份线程；按全局身份映射会落到 folder:<winRoot> 得到空列表
    expect(sidebar.workspaces[0].threads.map((t) => t.id)).toEqual([winCreated.id]);
    expect(sidebar.workspaces[0].threads.map((t) => t.id)).not.toContain(globalCreated.id);
  });

  it('saveUntitled 身份迁移只作用本窗口：其他身份的线程保持原样', async () => {
    clearIdeChatStore();
    seedGlobalFolderWorkspace();
    const temp = path.join(base, 'workspaces', 'tmp-scope-save.yuna-workspace');
    await fs.mkdir(path.dirname(temp), { recursive: true });
    await fs.writeFile(temp, JSON.stringify({ folders: [{ path: winRoot }] }), 'utf-8');
    registerWindowRoot(saveWinId, winRoot, temp);

    await chatRpc(makeChatProps('threads:create', []));
    await chatRpc(makeChatProps('threads:create', [], saveWinId));

    const target = path.join(base, 'scope-saved.yuna-workspace');
    const saved = await workspaceRpc(makeProps('workspace:saveUntitled', [target], saveWinId));
    expect(saved).toMatchObject({ ok: true, configPath: path.resolve(target) });

    // info 本窗口线程随身份迁移（untitled→file），本窗口列表仍可见
    const winLight = (await chatRpc(
      makeChatProps('threads:listLight', [], saveWinId),
    )) as unknown as { threads: unknown[] };
    expect(winLight.threads).toHaveLength(1);
    // info 全局身份的线程未被卷入迁移（迁移只作用本窗口身份，不并入其他工作区）
    const globalLight = (await chatRpc(makeChatProps('threads:listLight', []))) as unknown as {
      threads: unknown[];
    };
    expect(globalLight.threads).toHaveLength(1);
  });
});

describe('file 身份线程的工作区主根解析（描述符 → folders[0]）', () => {
  /** 以 .yuna-workspace 文件挂载的 editor 窗口（file 身份） */
  const wsWinId = 'win-root-resolve';
  let wsMain = '';
  let wsRef = '';
  let wsFile = '';

  beforeAll(async () => {
    wsMain = path.join(base, 'resolve-main');
    wsRef = path.join(base, 'resolve-ref');
    wsFile = path.join(base, 'resolve.yuna-workspace');
    await fs.mkdir(wsMain, { recursive: true });
    await fs.mkdir(wsRef, { recursive: true });
  });

  afterAll(() => {
    unregisterWindowRoot(wsWinId);
  });

  /** 全局挂载 folder 身份工作区（与窗口 file 身份不同口径，验证解析按线程绑定身份走） */
  function seedGlobalWorkspace(): void {
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      // info file 身份槽预置参考记忆（refs 走快照记忆而非描述符解析，验证主根与参考根同口径）
      refsByProject: { [`file:${normKeyOf(wsFile)}`]: [wsRef] },
      untitledConfigPath: null,
      identity: `folder:${normKeyOf(mainRoot)}`,
    });
  }

  it('chat:send 派发的 workspaceRoot 为描述符主根而非描述符文件路径', async () => {
    clearIdeChatStore();
    seedGlobalWorkspace();
    await fs.writeFile(
      wsFile,
      JSON.stringify({ folders: [{ path: wsMain }, { path: wsRef }] }),
      'utf-8',
    );
    registerWindowRoot(wsWinId, wsMain, wsFile);

    const created = (await chatRpc(
      makeChatProps('threads:create', [], wsWinId),
    )) as unknown as { id: string };
    (runIdeChatTurn as jest.Mock).mockClear();
    await chatRpc(
      makeChatProps('chat:send', [{ threadId: created.id, text: 'ping' }], wsWinId),
    );

    expect(runIdeChatTurn).toHaveBeenCalled();
    const opts = (runIdeChatTurn as jest.Mock).mock.calls[0][0] as {
      workspaceRoot: string;
      referenceRoots: string[];
    };
    // info 主根为描述符 folders[0]（回归：曾错误返回描述符文件路径本身）
    expect(opts.workspaceRoot).toBe(wsMain);
    // info 参考根按同一身份解析，与主根同口径
    expect(opts.referenceRoots).toEqual([wsRef]);
  });

  it('描述符缺失或主根不存在时回退全局根，不返回描述符文件路径', async () => {
    clearIdeChatStore();
    seedGlobalWorkspace();
    // info 描述符主根指向不存在目录：解析失败应回退全局根
    const brokenFile = path.join(base, 'broken.yuna-workspace');
    const ghostMain = path.join(base, 'ghost-main');
    await fs.writeFile(
      brokenFile,
      JSON.stringify({ folders: [{ path: ghostMain }] }),
      'utf-8',
    );
    registerWindowRoot(wsWinId, ghostMain, brokenFile);

    const created = (await chatRpc(
      makeChatProps('threads:create', [], wsWinId),
    )) as unknown as { id: string };
    (runIdeChatTurn as jest.Mock).mockClear();
    await chatRpc(
      makeChatProps('chat:send', [{ threadId: created.id, text: 'ping' }], wsWinId),
    );

    const opts = (runIdeChatTurn as jest.Mock).mock.calls[0][0] as {
      workspaceRoot: string;
    };
    expect(opts.workspaceRoot).toBe(mainRoot);
    expect(opts.workspaceRoot).not.toBe(brokenFile);
  });
});

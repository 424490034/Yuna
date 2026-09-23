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
  readIdeMemoryExtractionThresholds: jest.fn(() => ({
    beforeFirst: 10,
    between: 10,
    toolCallsBetween: 10,
  })),
  readIdeUsageEvents: jest.fn(() => []),
  readIdeUsageStatsSetting: jest.fn(() => true),
  registerSubAgentLiveTextSink: jest.fn(),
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
jest.mock('../../../../aiRuntime/ide/lsp/LspService', () => ({
  lspService: { syncDocument: jest.fn(() => Promise.resolve()) },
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
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import workspaceRpc from '../workspaceRpc';
import chatRpc from '../chatRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

type WorkspaceProps = Parameters<typeof workspaceRpc>[0];
type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 workspaceRpc 入参 */
function makeProps(action: string, args: unknown[]): WorkspaceProps {
  return {
    requestBody: { body: { action, args, yunaWinId: 'win-test' } },
  } as unknown as WorkspaceProps;
}

/** 构造 chatRpc 入参（与 workspaceRpc 请求信封同构，类型独立断言） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: 'win-test' } },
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

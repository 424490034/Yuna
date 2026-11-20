/**
 * chatRpc /loop 与 /cleanse 接线测试（点位级）
 * 覆盖：/loop 命令拦截分支受理（启动/停止/状态/非法参数）、/cleanse 拦截分支受理、
 * cleanse:start/cleanse:status RPC 入口注册与入参校验。
 * 重依赖链按既有 chatRpc 测试范式 mock；循环驱动为注入式不触真实轮次。
 */

import './helpers/messagePortPolyfill';

// info 隔离重依赖链（与 chatIdentityUpgrade 同范式）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/loop-cleanse-test-attachments'),
  abortIdeChat: jest.fn(),
  compactHistoryForModelSend: jest.fn(),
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
  resolveIdeThreadModelRuntime: jest.fn(() => ({ ok: true, runtime: {} })),
  resolveIdeModelRuntimeConfig: jest.fn(() => ({ ok: false })),
  resolveIdeAuxiliaryModelConfig: jest.fn(() => null),
  readAutoContinuationSettings: jest.fn(() => ({ enabled: false, maxRounds: 3 })),
  resetThreadLoopGuard: jest.fn(),
  deliverIrcToSubAgent: jest.fn(),
  isSubAgentRunning: jest.fn(() => false),
  readIdeSettingsRootSnapshot: jest.fn(() => ({})),
  readAgentSettingsSnapshot: jest.fn(() => ({})),
  resumeSubagentFromInit: jest.fn(),
  runBtwQuestion: jest.fn(),
  invalidateTurnWorkspaceFileList: jest.fn(),
  clearThreadWorkspaceContextCache: jest.fn(),
  registerTeamGateObserver: jest.fn(),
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
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));
jest.mock('../../../../aiRuntime/ide/cleanse/cleanseSubagentBridge', () => ({
  dispatchCleanseSubagent: jest.fn(async () => ({ ok: true, output: '' })),
}));

import chatRpc from '../chatRpc';
import { loopMachine } from '../../../../aiRuntime/ide/chat/loopChatBridge';
import { resolveBuiltinSlashCommand } from '../../../../aiRuntime/ide/chat/builtinSlashCommands';
import { pushIdeChatEvent } from '../../../../aiRuntime/ide/chat/ideChatService';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参 */
function makeChatProps(action: string, args: unknown[], winId = 'w1'): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

/** 提取已推送事件载荷（loop_state 断言数据源） */
function pushedPayloads(): Array<Record<string, unknown>> {
  return jest.mocked(pushIdeChatEvent).mock.calls.map((call) => call[1] as Record<string, unknown>);
}

/** 建线程（经既有 RPC 入口；返回线程 id） */
async function createThread(): Promise<string> {
  const res = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id?: string };
  return String(res.id ?? '');
}

describe('/loop 命令拦截接线', () => {
  it('注册表可解析 /loop（主进程本地命令）', () => {
    const resolved = resolveBuiltinSlashCommand('/loop 3 巡检');
    expect(resolved?.name).toBe('loop');
    expect(resolved?.args).toEqual(['3', '巡检']);
  });

  it('/loop <提示词> 启动循环并派发首轮（经 startChatSend 落库管线）', async () => {
    const threadId = await createThread();
    const res = await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop 巡检日志' }]));
    expect(res.ok).toBe(true);
    const state = loopMachine().getState(threadId);
    expect(state?.status).toBe('running');
    expect(state?.prompt).toBe('巡检日志');
  });

  it('启动推送 running 态 loop_state 聚合事件（AK5 渲染层状态行数据源）', async () => {
    const threadId = await createThread();
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop 巡检' }]));
    expect(
      pushedPayloads().some(
        (payload) => payload.type === 'loop_state' && payload.threadId === threadId && payload.status === 'running',
      ),
    ).toBe(true);
  });

  it('stop 推送无 status 的清除态 loop_state', async () => {
    const threadId = await createThread();
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop 巡检' }]));
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop stop' }]));
    expect(
      pushedPayloads().some(
        (payload) =>
          payload.type === 'loop_state' && payload.threadId === threadId && payload.status === undefined,
      ),
    ).toBe(true);
  });

  it('/loop stop 停止循环', async () => {
    const threadId = await createThread();
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop 巡检' }]));
    const res = await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop stop' }]));
    expect(res.ok).toBe(true);
    expect(loopMachine().getState(threadId)).toBeNull();
  });

  it('/loop status 回显运行态', async () => {
    const threadId = await createThread();
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop 巡检' }]));
    const res = await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop status' }]));
    expect(res.ok).toBe(true);
  });

  it('非法参数回显用法且不启动', async () => {
    const threadId = await createThread();
    const res = await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/loop -1 x' }]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('loop-args-invalid');
    expect(loopMachine().getState(threadId)).toBeNull();
  });
});

describe('/cleanse 与 cleanse RPC 入口', () => {
  it('注册表可解析 /cleanse', () => {
    expect(resolveBuiltinSlashCommand('/cleanse')?.name).toBe('cleanse');
  });

  it('cleanse:start 缺 threadId 拒绝', async () => {
    const res = await chatRpc(makeChatProps('cleanse:start', [{ workspaceRoot: 'D:/x' }]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('invalid-cleanse-payload');
  });

  it('cleanse:start 线程不存在拒绝', async () => {
    const res = await chatRpc(makeChatProps('cleanse:start', [{ workspaceRoot: 'D:/x', threadId: 'th-none' }]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('thread-not-found');
  });

  it('cleanse:start 受理并返回运行 id；cleanse:status 可查询', async () => {
    const threadId = await createThread();
    const res = await chatRpc(makeChatProps('cleanse:start', [{ threadId, workspaceRoot: 'D:/x' }]));
    expect(res.ok).toBe(true);
    const runId = String(res.runId ?? '');
    expect(runId).toBeTruthy();
    const status = await chatRpc(makeChatProps('cleanse:status', [runId]));
    expect(status.ok).toBe(true);
    const run = (status as unknown as { run?: { status?: string } }).run;
    expect(['running', 'done', 'failed']).toContain(run?.status);
  });

  it('/cleanse stop 无线程运行明确回执且不启动新运行', async () => {
    const threadId = await createThread();
    const res = await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/cleanse stop' }]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('cleanse-run-not-active');
  });

  it('cleanse:status 未知 runId 返回 not-found', async () => {
    const res = await chatRpc(makeChatProps('cleanse:status', ['run-none']));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('run-not-found');
  });

  it('cleanse:control 参数非法拒绝', async () => {
    const res = await chatRpc(makeChatProps('cleanse:control', [{ runId: 'run-1', action: 'flush' }]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('invalid-cleanse-payload');
  });

  it('cleanse:control 未知或已结束运行返回 run-not-active', async () => {
    const res = await chatRpc(makeChatProps('cleanse:control', [{ runId: 'run-none', action: 'pause' }]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('run-not-active');
  });
});

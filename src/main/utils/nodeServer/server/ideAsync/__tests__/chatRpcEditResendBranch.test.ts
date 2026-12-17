/**
 * chat:editResend 非破坏分叉落盘回归测试：
 * - 重发用户消息在 JSONL 中只允许落一条同 id message entry；
 * - 目标下标 >0 时分叉锚点必须指向重发点前一条 entry；
 * - 目标下标为 0 时锚点为 null（合法根分叉）且空摘要不生成分支卡；
 * - 派生视图与分支图均正确反映分叉后的当前链。
 */

import './helpers/messagePortPolyfill';

// info 隔离音频元数据包（仅声明 ESM 导入条件，Jest 解析链无法直接加载）
jest.mock(
  'music-metadata',
  () => ({
    loadMusicMetadata: jest.fn(async () => ({ parseFile: jest.fn(async () => ({ common: {} })) })),
  }),
  { virtual: true },
);
// info 隔离 osa 宿主进程守护模块：其依赖链会拉起主入口与壁纸窗口副作用
jest.mock('../../../../osa/serverHost/osaServerHost', () => ({
  osaServerPort: jest.fn(() => null),
}));
// info 隔离重依赖链（与 chatRpcResumeWiring 同范式，按 chatRpc 运行时引用面补齐）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/resend-branch-attachments'),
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
  generateBranchSummaryText: jest.fn(async () => ''),
  generateIdeSideContextDigest: jest.fn(async () => ''),
  generateIdeSideSummaryText: jest.fn(async () => ''),
  hasRunningIdeTurn: jest.fn(() => false),
  resumeIdeTurnFromGate: jest.fn(),
  setAbortReconcileSink: jest.fn(),
  setPendingGateSink: jest.fn(),
  setIdeThreadWindowResolver: jest.fn(),
  setThreadSurfaceOrigin: jest.fn(),
  resolveIdeThreadModelRuntime: jest.fn(() => ({ ok: true, runtime: {} })),
  resolveIdeModelRuntimeConfig: jest.fn(() => ({ ok: false })),
  resolveIdeAuxiliaryModelConfig: jest.fn(() => null),
  readAutoContinuationSettings: jest.fn(() => ({ enabled: false, maxRounds: 3 })),
  readIdeRetryFallbackSettings: jest.fn(() => ({ globalChain: [], fallbackOn: 'any' })),
  readIdeSettingsRootSnapshot: jest.fn(() => ({})),
  readAgentSettingsSnapshot: jest.fn(() => ({})),
  resetThreadLoopGuard: jest.fn(),
  deliverIrcToSubAgent: jest.fn(),
  isSubAgentRunning: jest.fn(() => false),
  isSubAgentTaskActive: jest.fn(() => false),
  getSubAgentTaskStatus: jest.fn(() => null),
  closeSubAgentTask: jest.fn(() => null),
  sendSubAgentTaskInput: jest.fn(async () => undefined),
  resolveSideCommandForSend: jest.fn(async () => null),
  resumeSubagentFromInit: jest.fn(),
  runBtwQuestion: jest.fn(async () => ({ ok: true })),
  onIdeThreadEnded: jest.fn(),
  cancelBtwQuestion: jest.fn(),
  clearBtwHistory: jest.fn(),
  readBtwBackfill: jest.fn(() => ''),
  costGateStore: {},
  resolveCostGateBudgets: jest.fn(() => null),
  resolveCostGatePricing: jest.fn(() => null),
  listSubAgentTaskJobViews: jest.fn(() => []),
  invalidateTurnWorkspaceFileList: jest.fn(),
  clearThreadWorkspaceContextCache: jest.fn(),
  registerTeamGateObserver: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/team/ideTeamOrchestrator', () => ({
  getIdeTeamSessionSnapshot: jest.fn(() => null),
  getIdeTeamTurnSnapshots: jest.fn(() => []),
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
  purgeThreadUsage: jest.fn(() => 0),
  recordToolApprovalUsageFragment: jest.fn(),
  computeThreadCacheMetrics: jest.fn(() => ({})),
  readThreadTurnContextMetrics: jest.fn(() => ({})),
  readUsageStatsRange: jest.fn(() => []),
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
  getYunaWindowKindById: jest.fn(() => null),
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
  broadcastToYunaWindows: jest.fn(),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));
jest.mock('../../../../aiRuntime/ide/cleanse/cleanseSubagentBridge', () => ({
  dispatchCleanseSubagent: jest.fn(async () => ({ ok: true, output: '' })),
}));

import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import { createIdeChatMessageId } from '../../../../aiRuntime/ide/chat/ideChatService';
import { readSessionEntries, sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { writeSessionFile } from '../../../../aiRuntime/ide/session/sessionJsonlCore';
import type { SessionEntry } from '../../../../aiRuntime/ide/session/sessionEntriesCore';
import { deriveCurrentView, deriveTranscriptView } from '../../../../aiRuntime/ide/session/sessionContextCore';
import { buildSessionGraph } from '../../../../aiRuntime/ide/session/sessionGraphCore';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'w1' } } } as unknown as ChatProps;
}

/** 会话存储根（userData/yuna-sessions） */
function sessionRoot(): string {
  return path.join(app.getPath('userData'), 'yuna-sessions');
}

/** 线程会话工作区键（缺省 untitled） */
function threadWorkspaceKey(threadId: string): string {
  const thread = readSnapshot().threads.find((item) => item.id === threadId);
  return thread?.workspaceRoot ?? 'untitled';
}

/** 线程会话 JSONL 文件路径 */
function threadSessionFile(threadId: string): string {
  return sessionFilePath({
    root: sessionRoot(),
    workspaceKey: threadWorkspaceKey(threadId),
    threadId,
  });
}

/** 是否含分叉摘要卡（meta.compaction.level === 'branch'） */
function hasBranchSummaryCard(messages: readonly unknown[]): boolean {
  return messages.some((item) => {
    const message = item as { meta?: { compaction?: { level?: string } } };
    return message.meta?.compaction?.level === 'branch';
  });
}

/** 轮询等待（异步落库链收敛） */
async function until(cond: () => boolean | Promise<boolean>, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error('等待超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

let messageSeq = 0;

beforeEach(async () => {
  clearIdeChatStore();
  jest.clearAllMocks();
  messageSeq = 0;
  (createIdeChatMessageId as jest.Mock).mockImplementation(
    (role: 'user' | 'assistant') => `msg-test-${role}-${++messageSeq}`,
  );
});

/** 建线程经 RPC（返回线程 id） */
async function createThread(): Promise<string> {
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
  return created.id;
}

/** 种子会话：写 JSONL 并同步快照消息投影 */
async function seedThreadMessages(
  threadId: string,
  entries: SessionEntry[],
  messages: Array<{ id: string; role: 'user' | 'assistant'; content: string }>,
): Promise<void> {
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: threadWorkspaceKey(threadId), title: '分叉测试', createdAt: 1 },
    entries,
  );
  readSnapshot().messages[threadId] = messages.map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
  }));
}

describe('chat:editResend 分叉落盘', () => {
  it('目标下标 >0：同 id 用户消息仅落一条且锚点指向重发点前一条 entry', async () => {
    const threadId = await createThread();
    const entries: SessionEntry[] = [
      { id: 'e-u0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '第一问' },
      { id: 'e-a0', parentId: 'e-u0', timestamp: 2, kind: 'message', role: 'assistant', content: '第一答' },
      { id: 'e-u1', parentId: 'e-a0', timestamp: 3, kind: 'message', role: 'user', content: '第二问' },
      { id: 'e-a1', parentId: 'e-u1', timestamp: 4, kind: 'message', role: 'assistant', content: '第二答' },
    ];
    await seedThreadMessages(threadId, entries, [
      { id: 'e-u0', role: 'user', content: '第一问' },
      { id: 'e-a0', role: 'assistant', content: '第一答' },
      { id: 'e-u1', role: 'user', content: '第二问' },
      { id: 'e-a1', role: 'assistant', content: '第二答' },
    ]);

    const result = (await chatRpc(
      makeChatProps('chat:editResend', [{ threadId, messageId: 'e-u1', text: '重发第二问' }]),
    )) as unknown as { ok?: boolean };
    expect(result.ok).toBe(true);

    const file = threadSessionFile(threadId);
    // info 等待分叉任务与镜像任务全部落盘（期望种子 4 条 + 分叉 1 条 + 新用户消息 1 条）
    await until(async () => (await readSessionEntries(file)).length >= entries.length + 2);
    await new Promise((resolve) => setTimeout(resolve, 150));

    const stored = await readSessionEntries(file);
    const resentId = readSnapshot().messages[threadId]?.at(-1)?.id ?? '';
    expect(resentId).not.toBe('');
    // info 同 id 用户消息只允许一条
    const resentEntries = stored.filter((entry) => entry.id === resentId);
    expect(resentEntries).toHaveLength(1);
    // info 锚点与分叉链
    const branchEntries = stored.filter((entry) => entry.kind === 'branch_summary');
    expect(branchEntries).toHaveLength(1);
    const branch = branchEntries[0]!;
    expect(branch.parentId).toBe('e-a0');
    expect('summary' in branch ? branch.summary : undefined).toBe('');
    expect(stored.find((entry) => entry.id === resentId)?.parentId).toBe(branch.id);

    // info 全量视图保留前缀，不含被截断后缀
    const transcriptIds = deriveTranscriptView(stored).messages.map((message) => message.id);
    expect(transcriptIds).toEqual(['e-u0', 'e-a0', resentId]);
    // info 当前视图同构
    const currentIds = deriveCurrentView(stored).messages.map((message) => message.id);
    expect(currentIds).toEqual(['e-u0', 'e-a0', resentId]);
    // info 分支图节点唯一且活动 leaf 为新用户消息
    const graph = buildSessionGraph(stored);
    expect(graph.nodes.filter((node) => node.id === resentId)).toHaveLength(1);
    expect(graph.currentLeafId).toBe(resentId);
    expect(graph.nodes.find((node) => node.id === branch.id)?.parentId).toBe('e-a0');
  });

  it('目标下标为 0：根分叉锚点 null、空摘要不生成分支卡且消息不重复', async () => {
    const threadId = await createThread();
    const entries: SessionEntry[] = [
      { id: 'e-u0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '第一问' },
      { id: 'e-a0', parentId: 'e-u0', timestamp: 2, kind: 'message', role: 'assistant', content: '第一答' },
    ];
    await seedThreadMessages(threadId, entries, [
      { id: 'e-u0', role: 'user', content: '第一问' },
      { id: 'e-a0', role: 'assistant', content: '第一答' },
    ]);

    const result = (await chatRpc(
      makeChatProps('chat:editResend', [{ threadId, messageId: 'e-u0', text: '重发第一问' }]),
    )) as unknown as { ok?: boolean };
    expect(result.ok).toBe(true);

    const file = threadSessionFile(threadId);
    await until(async () => (await readSessionEntries(file)).length >= entries.length + 2);
    await new Promise((resolve) => setTimeout(resolve, 150));

    const stored = await readSessionEntries(file);
    const resentId = readSnapshot().messages[threadId]?.at(-1)?.id ?? '';
    expect(resentId).not.toBe('');
    expect(stored.filter((entry) => entry.id === resentId)).toHaveLength(1);
    const branchEntries = stored.filter((entry) => entry.kind === 'branch_summary');
    expect(branchEntries).toHaveLength(1);
    const branch = branchEntries[0]!;
    expect(branch.parentId).toBeNull();
    expect(stored.find((entry) => entry.id === resentId)?.parentId).toBe(branch.id);

    // info 根分叉折叠旧历史：两个视图都只呈现重发后的消息，且无空摘要分支卡
    const transcript = deriveTranscriptView(stored);
    expect(transcript.messages.map((message) => message.id)).toEqual([resentId]);
    expect(hasBranchSummaryCard(transcript.messages)).toBe(false);
    const current = deriveCurrentView(stored);
    expect(current.messages.map((message) => message.id)).toEqual([resentId]);
    expect(hasBranchSummaryCard(current.messages)).toBe(false);

    const graph = buildSessionGraph(stored);
    expect(graph.nodes.filter((node) => node.id === resentId)).toHaveLength(1);
    expect(graph.currentLeafId).toBe(resentId);
    expect(graph.nodes.find((node) => node.id === branch.id)?.parentId).toBeNull();
  });
});

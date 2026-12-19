/**
 * chatRpc 压缩落库臂展示开关（AC5 主进程侧）接线测试：
 * showDivider=false → 分隔线消息不写入持久层（节省账目照记，展示与账目解耦）；
 * showSavings=false → 分隔线仍写入但 meta 省略 freedTokens 节省数字段；
 * 缺省（未配置）= 展示（与渲染层缺省开一致）。
 * 经 /compact 命令臂驱动真实落库链（压缩 LLM 摘要 mock；JSONL 写真实临时会话根）。
 */

import './helpers/messagePortPolyfill';
import fs from 'node:fs';
import path from 'node:path';

// info 隔离重依赖链（与 chatRpcResumeWiring 同范式）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/compaction-switch-test-attachments'),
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

import { app } from 'electron';
import chatRpc, { readSnapshot } from '../chatRpc';
import { compactHistoryForModelSend, readAgentSettingsSnapshot } from '../../../../aiRuntime/ide/chat/ideChatService';
import { sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 快照消息数组类型（种子消息宽化注入用） */
type SnapshotMessageList = ReturnType<typeof readSnapshot>['messages'][string];

/** 构造 chatRpc 入参 */
function makeChatProps(action: string, args: unknown[], winId = 'w1'): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

/** 会话存储根（与主进程 sessionStoreRoot 同口径：userData/yuna-sessions） */
function sessionRoot(): string {
  return path.join(app.getPath('userData'), 'yuna-sessions');
}

/** 建线程（经既有 RPC 入口；返回线程 id） */
async function createThread(): Promise<string> {
  const res = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id?: string };
  return String(res.id ?? '');
}

/** 线程会话 JSONL 文件路径（workspaceKey 与主进程 sessionStoreContext 同口径） */
function threadSessionFile(threadId: string): string {
  return sessionFilePath({ root: sessionRoot(), workspaceKey: threadWorkspaceKey(threadId), threadId });
}

/** 线程会话工作区键（与主进程 sessionStoreContext 同口径：workspaceRoot 缺省 untitled） */
function threadWorkspaceKey(threadId: string): string {
  const thread = readSnapshot().threads.find((t) => t.id === threadId);
  return thread?.workspaceRoot ?? 'untitled';
}

/** 种子线程消息（压缩区间 [0,1) 内长文本，保证「前-后」节省账目非零） */
function seedThreadMessages(threadId: string): void {
  readSnapshot().messages[threadId] = [
    { id: 'm1', role: 'user', content: `被压缩长文本${'x'.repeat(600)}` },
    { id: 'm2', role: 'assistant', content: '第二条' },
    { id: 'm3', role: 'user', content: '第三条' },
  ] as SnapshotMessageList;
}

/** 轮询等待（异步压缩臂收敛） */
async function until(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (cond()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error('等待超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** 判定消息流中是否存在分隔线消息 */
function findDivider(threadId: string): { compactionDivider?: Record<string, unknown> } | null {
  const messages = readSnapshot().messages[threadId] ?? [];
  for (const message of messages) {
    const meta = message.meta as { compactionDivider?: Record<string, unknown> } | undefined;
    if (meta?.compactionDivider?.kind === 'compaction_divider') {
      return meta;
    }
  }
  return null;
}

/** 经 /compact 命令臂执行压缩并等待落库收敛 */
async function runCompact(threadId: string): Promise<void> {
  const res = await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/compact' }]));
  expect((res as { ok?: boolean }).ok).toBe(true);
  await until(() => findDivider(threadId) !== null || (readSnapshot().compactionSavings?.[threadId]?.records.length ?? 0) > 0);
  // info 再兜底等待 JSONL 写队列与同步臂完成
  await new Promise((resolve) => setTimeout(resolve, 80));
}

beforeEach(() => {
  jest.mocked(compactHistoryForModelSend).mockReset();
  jest.mocked(readAgentSettingsSnapshot).mockReset();
  jest.mocked(readAgentSettingsSnapshot).mockReturnValue({});
  jest.mocked(compactHistoryForModelSend).mockResolvedValue({
    items: [],
    level: 'summary',
    retainedFrom: 1,
    lastSummary: '压缩摘要文本',
  });
});

describe('压缩落库臂展示开关（AC5 主进程侧）', () => {
  it('缺省（未配置）：分隔线写入且 meta 含节省数字段', async () => {
    const threadId = await createThread();
    seedThreadMessages(threadId);
    await runCompact(threadId);
    const divider = findDivider(threadId);
    expect(divider).not.toBeNull();
    expect(divider?.compactionDivider?.freedTokens).toBeDefined();
    // info 分隔线必须携带压缩边界，供「从摘要续聊」把消息 id 换算为 compaction entry
    expect(divider?.compactionDivider?.firstKeptEntryId).toBe('m2');
    expect(readSnapshot().compactionSavings?.[threadId]?.records.length).toBe(1);
  });

  it('showDivider=false：分隔线不写入，节省账目照记（展示与账目解耦）', async () => {
    jest.mocked(readAgentSettingsSnapshot).mockReturnValue({
      compactionDisplay: { showDivider: false },
    });
    const threadId = await createThread();
    seedThreadMessages(threadId);
    const res = await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/compact' }]));
    expect((res as { ok?: boolean }).ok).toBe(true);
    await until(() => (readSnapshot().compactionSavings?.[threadId]?.records.length ?? 0) > 0);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(findDivider(threadId)).toBeNull();
    const journal = readSnapshot().compactionSavings?.[threadId];
    expect(journal?.records.length).toBe(1);
    expect(journal?.totalSavedTokens).toBeGreaterThan(0);
  });

  it('showSavings=false：分隔线仍写入，meta 省略 freedTokens 节省数字段', async () => {
    jest.mocked(readAgentSettingsSnapshot).mockReturnValue({
      compactionDisplay: { showSavings: false },
    });
    const threadId = await createThread();
    seedThreadMessages(threadId);
    await runCompact(threadId);
    const divider = findDivider(threadId);
    expect(divider).not.toBeNull();
    expect('freedTokens' in (divider?.compactionDivider ?? {})).toBe(false);
    // info 前后 token 数保留（徽标「前→后」展示字段）
    expect(divider?.compactionDivider?.tokensBefore).toBeDefined();
    expect(divider?.compactionDivider?.tokensAfter).toBeDefined();
    expect(readSnapshot().compactionSavings?.[threadId]?.records.length).toBe(1);
  });

  it('压缩臂 JSONL 落盘不受开关影响（compaction entry 照常追加）', async () => {
    jest.mocked(readAgentSettingsSnapshot).mockReturnValue({
      compactionDisplay: { showDivider: false, showSavings: false },
    });
    const threadId = await createThread();
    seedThreadMessages(threadId);
    await runCompact(threadId);
    const file = threadSessionFile(threadId);
    expect(fs.existsSync(file)).toBe(true);
    await until(() => fs.readFileSync(file, 'utf-8').includes('"kind":"compaction"'));
  });

  it('摘要回退（无 lastSummary）按 fallback 落库且不推进基线，提示真实原因', async () => {
    jest.mocked(compactHistoryForModelSend).mockResolvedValue({
      items: [],
      level: 'summary',
      retainedFrom: 1,
      fallbackSummaryText: '兜底原文摘录内容',
      summaryFallbackReason: '历史摘要失败：finishReason: length',
    });
    const threadId = await createThread();
    seedThreadMessages(threadId);
    await runCompact(threadId);
    const messages = readSnapshot().messages[threadId] ?? [];
    const card = messages.find(
      (m) => (m.meta as { compaction?: { level?: string } } | undefined)?.compaction,
    );
    // info 回退摘要按 fallback 级落库（不再因缺 lastSummary 报「摘要生成失败」）
    expect(
      (card?.meta as { compaction?: { level?: string } } | undefined)?.compaction?.level,
    ).toBe('fallback');
    expect(card?.content ?? '').toContain('兜底原文摘录内容');
    // info 回退不推进跨轮摘要基线，下轮重新生成真摘要
    expect(readSnapshot().compactState[threadId]).toBeUndefined();
    // info 命令回执为用户可读成功文案 + 真实回退原因
    const reply = messages
      .filter(
        (m) =>
          m.role === 'assistant' &&
          (m.meta as { compactCommand?: boolean } | undefined)?.compactCommand,
      )
      .map((m) => {
        try {
          const parsed = JSON.parse(m.content) as { parts?: Array<{ text?: string }> };
          return (parsed.parts ?? []).map((part) => part.text ?? '').join('');
        } catch {
          return m.content;
        }
      })
      .join('\n');
    expect(reply).toContain('已从模型上下文移除');
    expect(reply).toContain('回退为原文摘录');
    expect(reply).toContain('截断');
    expect(reply).not.toContain('摘要生成失败');
  });
});

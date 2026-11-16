/**
 * chatRpc 从摘要续聊（WS-AC4）与模型提及落库（AH）接线测试
 * 覆盖：thread:resumeFromSummary RPC 注册与入参校验、planResumeFromSummary 应用
 * （分支重锚 → 压缩前上下文恢复进当前视图）、dividerEntryId 双形态兼容、
 * onModelMentionsAdded 回调消费 → model_mention 条目落库、失败静默。
 * 重依赖链按既有 chatRpc 测试范式 mock；JSONL 写入真实临时会话根。
 */

import './helpers/messagePortPolyfill';
import fs from 'node:fs';
import path from 'node:path';

// info 隔离重依赖链（与 loopCleanseWiring 同范式）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/resume-test-attachments'),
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
  registerTaskStepsProgressStore: jest.fn(),
  registerIdeThreadModelOverrideReader: jest.fn(),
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
  resolveSideCommandForSend: jest.fn(async () => null),
  resumeSubagentFromInit: jest.fn(),
  runBtwQuestion: jest.fn(),
  invalidateTurnWorkspaceFileList: jest.fn(),
  clearThreadWorkspaceContextCache: jest.fn(),
  registerTeamGateObserver: jest.fn(),
  registerIdeThreadModelOverrideReader: jest.fn(),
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
import * as os from 'node:os';
import chatRpc, { readSnapshot, recoverThreadWorkspaceRoot } from '../chatRpc';
import { runIdeChatTurn } from '../../../../aiRuntime/ide/chat/ideChatService';
import { sessionFilePath, readSessionEntries } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { writeSessionFile } from '../../../../aiRuntime/ide/session/sessionJsonlCore';
import type { SessionEntry } from '../../../../aiRuntime/ide/session/sessionEntriesCore';
import { DATE_CWD_JOURNAL_CUSTOM_TYPE } from '../../../../aiRuntime/ide/session/dateCwdJournalCore';
import { resetDateCwdJournalState } from '../../../../aiRuntime/ide/session/dateCwdJournalHost';
import * as workspaceRpc from '../workspaceRpc';
import * as workspaceFileIndexSingleton from '../../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 捕获的轮次选项（AH 契约字段经窄化访问；服务层类型交付后可直接访问） */
interface CapturedTurnOptions {
  onModelMentionsAdded?: (added: Array<{ selector: string; agent: string; name: string }>) => void;
}

/** 快照消息数组类型（分隔线种子消息宽化注入用） */
type SnapshotMessageList = ReturnType<typeof readSnapshot>['messages'][string];

/** 构造 chatRpc 入参 */
function makeChatProps(action: string, args: unknown[], winId = 'w1'): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

/** 会话存储根（与主进程 sessionStoreRoot 同源：userData/yuna-sessions） */
function sessionRoot(): string {
  return path.join(app.getPath('userData'), 'yuna-sessions');
}

/** 建线程（经既有 RPC 入口；返回线程 id） */
async function createThread(): Promise<string> {
  const res = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id?: string };
  return String(res.id ?? '');
}

/** 线程会话 JSONL 文件路径（workspaceKey 与主进程 sessionStoreContext 同源） */
function threadSessionFile(threadId: string): string {
  return sessionFilePath({ root: sessionRoot(), workspaceKey: threadWorkspaceKey(threadId), threadId });
}

/** 线程会话工作区键（与主进程 sessionStoreContext 同源：workspaceRoot 缺省 untitled） */
function threadWorkspaceKey(threadId: string): string {
  const thread = readSnapshot().threads.find((t) => t.id === threadId);
  return thread?.workspaceRoot ?? 'untitled';
}

/** 读线程 JSONL entries */
async function readThreadEntries(threadId: string): Promise<SessionEntry[]> {
  return readSessionEntries(threadSessionFile(threadId));
}

/** 种子会话 JSONL（被压缩区间 + 压缩标记 + 保留尾部；标准形状） */
async function seedCompactedSession(threadId: string): Promise<void> {
  const entries: SessionEntry[] = [
    { id: 'e-u0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '被压缩第一条' },
    { id: 'e-a0', parentId: 'e-u0', timestamp: 2, kind: 'message', role: 'assistant', content: '被压缩回复' },
    { id: 'e-u1', parentId: 'e-a0', timestamp: 3, kind: 'message', role: 'user', content: '压缩边界前末条' },
    {
      id: 'e-cmp',
      parentId: 'e-u1',
      timestamp: 4,
      kind: 'compaction',
      summary: '压缩摘要文本',
      firstKeptEntryId: 'e-u2',
      tokensBefore: 1000,
      tokensAfter: 100,
    },
    { id: 'e-u2', parentId: 'e-cmp', timestamp: 5, kind: 'message', role: 'user', content: '压缩后消息' },
  ];
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: threadWorkspaceKey(threadId), title: '测试会话', createdAt: 1 },
    entries,
  );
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

describe('thread:resumeFromSummary RPC（WS-AC4）', () => {
  it('缺 threadId 拒绝', async () => {
    const res = await chatRpc(makeChatProps('thread:resumeFromSummary', [{}]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('invalid-resume-payload');
  });

  it('未知线程拒绝', async () => {
    const res = await chatRpc(makeChatProps('thread:resumeFromSummary', [{ threadId: 'th-none' }]));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('thread-not-found');
  });

  it('显式 compaction entry id：分支重锚恢复压缩前上下文', async () => {
    const threadId = await createThread();
    await seedCompactedSession(threadId);
    const res = await chatRpc(
      makeChatProps('thread:resumeFromSummary', [{ threadId, dividerEntryId: 'e-cmp' }]),
    );
    expect(res.ok).toBe(true);
    // info 当前视图恢复被压缩区间（压缩边界前末条可见），保留尾部与压缩卡退出视图
    const contents = (readSnapshot().messages[threadId] ?? []).map((m) => String(m.content));
    expect(contents).toContain('被压缩第一条');
    expect(contents).toContain('被压缩回复');
    expect(contents).toContain('压缩边界前末条');
    expect(contents).not.toContain('压缩后消息');
    // info JSONL 全量保留（非破坏）：压缩标记仍在权威链上
    const entries = await readThreadEntries(threadId);
    expect(entries.some((entry) => entry.id === 'e-cmp' && entry.kind === 'compaction')).toBe(true);
    // info 分支卡落库（回执可读）
    expect(entries.some((entry) => entry.kind === 'branch_summary')).toBe(true);
  });

  it('分隔线消息 id 形态：经边界标识匹配压缩标记', async () => {
    const threadId = await createThread();
    await seedCompactedSession(threadId);
    // info 快照种子：分隔线消息（生产形态：压缩流程写入消息流的救援分隔线）
    const dividerMessage = {
      id: 'divider-msg',
      role: 'user',
      content: '已压缩 2 条历史消息，释放约 900 tokens',
      meta: {
        compactionDivider: {
          kind: 'compaction_divider',
          level: 'summary',
          trigger: 'manual',
          tokensBefore: 1000,
          tokensAfter: 100,
          freedTokens: 900,
          compressedCount: 2,
          keptCount: 1,
          at: 1,
          firstKeptEntryId: 'e-u2',
        },
      },
    };
    readSnapshot().messages[threadId] = [dividerMessage] as SnapshotMessageList;
    const res = await chatRpc(
      makeChatProps('thread:resumeFromSummary', [{ threadId, dividerEntryId: 'divider-msg' }]),
    );
    expect(res.ok).toBe(true);
    const contents = (readSnapshot().messages[threadId] ?? []).map((m) => String(m.content));
    expect(contents).toContain('被压缩第一条');
    expect(contents).not.toContain('压缩后消息');
  });

  it('旧分隔线缺少 firstKeptEntryId 时回退最后一条压缩标记', async () => {
    const threadId = await createThread();
    await seedCompactedSession(threadId);
    const dividerMessage = {
      id: 'divider-legacy',
      role: 'user',
      content: '已压缩 2 条历史消息',
      meta: {
        compactionDivider: {
          kind: 'compaction_divider',
          level: 'summary',
          trigger: 'manual',
          tokensBefore: 1000,
          tokensAfter: 100,
          freedTokens: 900,
          compressedCount: 2,
          keptCount: 1,
          at: 1,
        },
      },
    };
    readSnapshot().messages[threadId] = [dividerMessage] as SnapshotMessageList;
    const res = await chatRpc(
      makeChatProps('thread:resumeFromSummary', [{ threadId, dividerEntryId: 'divider-legacy' }]),
    );
    expect(res.ok).toBe(true);
    const contents = (readSnapshot().messages[threadId] ?? []).map((m) => String(m.content));
    expect(contents).toContain('被压缩第一条');
  });

  it('缺省定位：无显式入参时恢复最后一条分隔线对应区间', async () => {
    const threadId = await createThread();
    await seedCompactedSession(threadId);
    const dividerMessage = {
      id: 'divider-msg',
      role: 'user',
      content: '已压缩 2 条历史消息，释放约 900 tokens',
      meta: {
        compactionDivider: {
          kind: 'compaction_divider',
          level: 'summary',
          trigger: 'manual',
          tokensBefore: 1000,
          tokensAfter: 100,
          freedTokens: 900,
          compressedCount: 2,
          keptCount: 1,
          at: 1,
          firstKeptEntryId: 'e-u2',
        },
      },
    };
    readSnapshot().messages[threadId] = [dividerMessage] as SnapshotMessageList;
    const res = await chatRpc(makeChatProps('thread:resumeFromSummary', [{ threadId }]));
    expect(res.ok).toBe(true);
    const contents = (readSnapshot().messages[threadId] ?? []).map((m) => String(m.content));
    expect(contents).toContain('被压缩第一条');
    expect(contents).not.toContain('压缩后消息');
  });

  it('非压缩 entry id 拒绝（divider-not-found）', async () => {
    const threadId = await createThread();
    await seedCompactedSession(threadId);
    const res = await chatRpc(
      makeChatProps('thread:resumeFromSummary', [{ threadId, dividerEntryId: 'e-u0' }]),
    );
    expect(res.ok).toBe(false);
    expect(res.error).toBe('divider-not-found');
  });
});

describe('onModelMentionsAdded 回调消费（AH）', () => {
  it('轮次装配携带回调；消费后 model_mention 条目落库', async () => {
    const threadId = await createThread();
    // info 种子单条消息 entry（会话文件存在 + parentId 链锚点）
    const file = threadSessionFile(threadId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await writeSessionFile(
      file,
      { threadId, workspaceKey: 'untitled', title: '测试会话', createdAt: 1 },
      [{ id: 'e-m0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '你好' }],
    );
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '带 @模型 提问' }]));
    const captured = (jest.mocked(runIdeChatTurn).mock.calls.at(-1)?.[0] ?? {}) as CapturedTurnOptions;
    expect(typeof captured.onModelMentionsAdded).toBe('function');
    captured.onModelMentionsAdded?.([{ agent: 'm1', selector: 'sel-a', name: 'Model A' }]);
    await until(async () => (await readThreadEntries(threadId)).some((e) => e.kind === 'model_mention'));
    const entries = await readThreadEntries(threadId);
    const mention = entries.find((entry) => entry.kind === 'model_mention');
    expect(mention).toMatchObject({ agent: 'm1', selector: 'sel-a', name: 'Model A', parentId: 'e-m0' });
  });

  it('非法载荷静默跳过（不落库不抛错）', async () => {
    const threadId = await createThread();
    const file = threadSessionFile(threadId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await writeSessionFile(
      file,
      { threadId, workspaceKey: 'untitled', title: '测试会话', createdAt: 1 },
      [{ id: 'e-m0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '你好' }],
    );
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '提问' }]));
    const captured = (jest.mocked(runIdeChatTurn).mock.calls.at(-1)?.[0] ?? {}) as CapturedTurnOptions;
    expect(() =>
      captured.onModelMentionsAdded?.([{ agent: 'wrong', selector: 'sel-b', name: 'Bad' }]),
    ).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 60));
    const entries = await readThreadEntries(threadId);
    expect(entries.some((entry) => entry.kind === 'model_mention')).toBe(false);
  });
});

/** 种子线性会话：u1 → a1 → u2 → a2 */
async function seedLinearSession(threadId: string): Promise<void> {
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: threadWorkspaceKey(threadId), title: '测试会话', createdAt: 1 },
    [
      { id: 'e-u1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '第一问' },
      { id: 'e-a1', parentId: 'e-u1', timestamp: 2, kind: 'message', role: 'assistant', content: '第一答' },
      { id: 'e-u2', parentId: 'e-a1', timestamp: 3, kind: 'message', role: 'user', content: '第二问' },
      { id: 'e-a2', parentId: 'e-u2', timestamp: 4, kind: 'message', role: 'assistant', content: '第二答' },
    ],
  );
}

/** 读取线程当前视图正文 */
function viewContents(threadId: string): string[] {
  return (readSnapshot().messages[threadId] ?? []).map((message) => String(message.content));
}

describe('thread 轮次动作 RPC（回退 / 撤销 / 分叉）', () => {
  it('回退截断目标消息之后的轮次并返回原 leaf', async () => {
    const threadId = await createThread();
    await seedLinearSession(threadId);
    const res = (await chatRpc(
      makeChatProps('thread:rewind', [{ threadId, targetMessageId: 'e-a1' }]),
    )) as unknown as { ok?: boolean; leafEntryId?: string; droppedCount?: number };
    expect(res.ok).toBe(true);
    expect(res.leafEntryId).toBe('e-a2');
    expect(res.droppedCount).toBeGreaterThan(0);
    // info 回退视图保留目标及之前消息；分支摘要卡片随视图追加在末尾，后续轮次不再出现
    expect(viewContents(threadId).slice(0, 2)).toEqual(['第一问', '第一答']);
    expect(viewContents(threadId)).not.toContain('第二问');
  });

  it('撤销回退恢复被截断的 leaf', async () => {
    const threadId = await createThread();
    await seedLinearSession(threadId);
    const rewind = (await chatRpc(
      makeChatProps('thread:rewind', [{ threadId, targetMessageId: 'e-a1' }]),
    )) as unknown as { leafEntryId?: string };
    const res = await chatRpc(
      makeChatProps('thread:restoreLeaf', [
        { threadId, leafEntryId: rewind.leafEntryId ?? '' },
      ]),
    );
    expect(res.ok).toBe(true);
    expect(viewContents(threadId)).toEqual(['第一问', '第一答', '第二问', '第二答']);
  });

  it('从指定消息分叉为新会话并沿用既有存储格式', async () => {
    const threadId = await createThread();
    await seedLinearSession(threadId);
    const res = (await chatRpc(
      makeChatProps('thread:forkFrom', [{ threadId, targetMessageId: 'e-a1' }]),
    )) as unknown as { ok?: boolean; id?: string };
    expect(res.ok).toBe(true);
    const newId = String(res.id ?? '');
    expect(newId).not.toBe('');
    expect(viewContents(newId)).toEqual(['第一问', '第一答']);
    // info 快照写入触发异步 JSONL 镜像，等待落库收敛后再校验
    await until(async () => (await readThreadEntries(newId)).length >= 2);
    const entries = await readThreadEntries(newId);
    expect(entries.map((entry) => entry.id)).toEqual(['e-u1', 'e-a1']);
  });

  it('非法载荷与未知线程拒绝', async () => {
    expect((await chatRpc(makeChatProps('thread:rewind', [{}]))).ok).toBe(false);
    expect(
      (await chatRpc(makeChatProps('thread:rewind', [{ threadId: 'th-none', targetMessageId: 'e' }]))).ok,
    ).toBe(false);
    expect((await chatRpc(makeChatProps('thread:restoreLeaf', [{}]))).ok).toBe(false);
    expect((await chatRpc(makeChatProps('thread:forkFrom', [{}]))).ok).toBe(false);
  });
});

describe('会话目录恢复接线', () => {
  const missingDir = path.join(os.tmpdir(), `yuna-missing-workspace-${process.pid}`);
  const realDir = os.tmpdir();

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('记录目录缺失时在当前目录恢复并只重建一次索引', () => {
    jest.spyOn(workspaceRpc, 'readIdeWorkspaceRoot').mockReturnValue(realDir);
    const rebase = jest
      .spyOn(workspaceFileIndexSingleton, 'rebaseWorkspaceFileIndex')
      .mockReturnValue(true);

    const first = recoverThreadWorkspaceRoot({ threadId: 'recover-1', workspaceRoot: missingDir });
    expect(first.root).toBe(realDir);
    expect(first.warning).toContain(missingDir);
    expect(rebase).toHaveBeenCalledTimes(1);
    expect(rebase).toHaveBeenCalledWith(missingDir, realDir);

    // info 每线程只提示一次；重建请求仍会下发，但同一迁移由缓存层去重（见索引服务测试）
    const second = recoverThreadWorkspaceRoot({ threadId: 'recover-1', workspaceRoot: missingDir });
    expect(second.root).toBe(realDir);
    expect(second.warning).toBeNull();
    expect(rebase).toHaveBeenCalledTimes(2);
  });

  it('同目录不重建索引且无警告', () => {
    jest.spyOn(workspaceRpc, 'readIdeWorkspaceRoot').mockReturnValue(realDir);
    const rebase = jest
      .spyOn(workspaceFileIndexSingleton, 'rebaseWorkspaceFileIndex')
      .mockReturnValue(false);

    const result = recoverThreadWorkspaceRoot({ threadId: 'recover-2', workspaceRoot: realDir });

    expect(result).toEqual({ root: realDir, warning: null });
    expect(rebase).not.toHaveBeenCalled();
  });

  it('无记录目录时原样返回', () => {
    expect(recoverThreadWorkspaceRoot({ threadId: 'recover-3', workspaceRoot: undefined })).toEqual({
      root: undefined,
      warning: null,
    });
  });
});

/** 轮询等待（异步落库链收敛） */
async function waitForJournalEntries(
  read: () => Promise<SessionEntry[]>,
  expected: number,
): Promise<SessionEntry[]> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const entries = await read();
    if (entries.length === expected) {
      return entries;
    }
    if (Date.now() > deadline) {
      throw new Error('等待超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** 读取 custom entry 的形状化数据（仅测试断言用） */
function customEntryData(
  entry: SessionEntry,
): { type?: string; changes?: string[] } | undefined {
  if (entry.kind !== 'custom') {
    return undefined;
  }
  const data = entry.data;
  return data && typeof data === 'object'
    ? (data as { type?: string; changes?: string[] })
    : undefined;
}

describe('日期/工作目录 journal 接线', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    resetDateCwdJournalState();
  });

  it('同一天多轮只追加一次', async () => {
    jest.spyOn(workspaceRpc, 'readIdeWorkspaceRoot').mockReturnValue(os.tmpdir());
    const threadId = await createThread();
    // info 只统计 journal custom entry，忽略消息与其它自定义条目
    const journalEntries = async (): Promise<SessionEntry[]> =>
      (await readThreadEntries(threadId)).filter(
        (entry) => customEntryData(entry)?.type === DATE_CWD_JOURNAL_CUSTOM_TYPE,
      );

    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '第一问' }]));
    const first = await waitForJournalEntries(journalEntries, 1);
    expect(customEntryData(first[0]!)?.changes).toEqual(['initial']);

    const callsBefore = jest.mocked(runIdeChatTurn).mock.calls.length;
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '第二问' }]));
    // info 第二轮确实派发（消息 id 在测试里固定，不去比对落库条数），稍等落库链收敛
    expect(jest.mocked(runIdeChatTurn).mock.calls.length).toBe(callsBefore + 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    // info 同一天同一目录：第二轮不新增 journal 记录（前缀字节保持不变）
    expect(await journalEntries()).toHaveLength(1);
  });
});

describe('chat:continue RPC（用户继续原生续跑）', () => {
  it('未回答 prompt：丢弃截断空助手轮后原样续跑并透传流 nonce', async () => {
    const threadId = await createThread();
    const emptyAssistant = JSON.stringify({ _asyncAssistant: 1, v: 1, parts: [] });
    readSnapshot().messages[threadId] = [
      { id: 'u1', role: 'user', content: '实现登录' },
      { id: 'a1', role: 'assistant', content: emptyAssistant },
    ] as SnapshotMessageList;
    const res = await chatRpc(makeChatProps('chat:continue', [{ threadId, streamNonce: 91 }]));
    expect(res.ok).toBe(true);
    expect(res.resumed).toBe(true);
    expect(viewContents(threadId)).toEqual(['实现登录']);
    const captured = (jest.mocked(runIdeChatTurn).mock.calls.at(-1)?.[0] ?? {}) as {
      continuation?: boolean;
      history?: Array<{ role: string; content: string }>;
      streamNonce?: number;
    };
    expect(captured.continuation).toBeFalsy();
    expect(captured.history?.at(-1)).toMatchObject({ role: 'user' });
    // info 续跑轮的增量/终态事件沿用该 nonce，缺省会被渲染层陈旧事件过滤丢弃
    expect(captured.streamNonce).toBe(91);
  });

  it('纯附件提问（无正文）同样原样续跑，且不新增用户消息', async () => {
    const threadId = await createThread();
    const emptyAssistant = JSON.stringify({ _asyncAssistant: 1, v: 1, parts: [] });
    readSnapshot().messages[threadId] = [
      {
        id: 'u-img',
        role: 'user',
        content: '',
        parts: [{ type: 'image', url: 'file:///tmp/a.png' }],
      },
      { id: 'a-img', role: 'assistant', content: emptyAssistant },
    ] as SnapshotMessageList;

    const res = await chatRpc(makeChatProps('chat:continue', [{ threadId, streamNonce: 93 }]));

    expect(res.ok).toBe(true);
    expect(res.resumed).toBe(true);
    // info 只丢弃截断空轮：原始提问消息（含附件 parts）保留，历史中不出现新增用户消息
    const view = readSnapshot().messages[threadId] ?? [];
    expect(view.map((message) => message.id)).toEqual(['u-img']);
    expect(view[0]?.parts).toHaveLength(1);
    const captured = (jest.mocked(runIdeChatTurn).mock.calls.at(-1)?.[0] ?? {}) as {
      continuation?: boolean;
      history?: Array<{ role: string }>;
    };
    expect(captured.continuation).toBeFalsy();
    expect(captured.history?.filter((message) => message.role === 'user')).toHaveLength(1);
  });

  it('已有产出：注入隐藏续跑指令且不改写历史，并透传流 nonce 与特性信封', async () => {    const threadId = await createThread();
    const assistantContent = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '已实现登录' }],
    });
    readSnapshot().messages[threadId] = [
      { id: 'u1', role: 'user', content: '实现登录' },
      { id: 'a1', role: 'assistant', content: assistantContent },
    ] as SnapshotMessageList;
    const res = await chatRpc(
      makeChatProps('chat:continue', [
        {
          threadId,
          streamNonce: 92,
          featureType: 'terminal',
          featureContext: { mode: 'resident' },
        },
      ]),
    );
    expect(res.ok).toBe(true);
    expect(res.resumed).toBe(false);
    expect(viewContents(threadId)).toEqual(['实现登录', assistantContent]);
    const captured = (jest.mocked(runIdeChatTurn).mock.calls.at(-1)?.[0] ?? {}) as {
      continuation?: boolean;
      continuationReason?: string;
      streamNonce?: number;
      featureType?: string;
    };
    expect(captured.continuation).toBe(true);
    expect(captured.continuationReason).toBe('manual-continue');
    expect(captured.streamNonce).toBe(92);
    // info 终端入口信封随继续轮透传，避免续跑丢失特性上下文
    expect(captured.featureType).toBe('terminal');
  });

  it('JSONL 尾部折叠放弃：记录补偿标记并在读取/下次写入前清理空轮', async () => {
    const threadId = await createThread();
    const emptyAssistant = JSON.stringify({ _asyncAssistant: 1, v: 1, parts: [] });
    const file = threadSessionFile(threadId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await writeSessionFile(
      file,
      { threadId, workspaceKey: threadWorkspaceKey(threadId), title: '测试会话', createdAt: 1 },
      [
        { id: 'e-u1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '实现登录' },
        { id: 'e-a1', parentId: 'e-u1', timestamp: 2, kind: 'message', role: 'assistant', content: emptyAssistant },
        { id: 'e-mention', parentId: 'e-a1', timestamp: 3, kind: 'model_mention', agent: 'm1', selector: 'sel-a', name: 'Model A' },
      ],
    );
    readSnapshot().messages[threadId] = [
      { id: 'e-u1', role: 'user', content: '实现登录' },
      { id: 'e-a1', role: 'assistant', content: emptyAssistant },
    ] as SnapshotMessageList;
    const res = await chatRpc(makeChatProps('chat:continue', [{ threadId, streamNonce: 1 }]));
    expect(res.ok).toBe(true);
    // info 尾部有元数据时折叠放弃：保留待补偿标记，读取视图仍不得复活空轮
    await until(
      () =>
        (
          readSnapshot() as unknown as { pendingTurnDiscards?: Record<string, string[]> }
        ).pendingTurnDiscards?.[threadId]?.includes('e-a1') === true,
    );
    const listed = (await chatRpc(makeChatProps('threads:messages', [threadId]))) as unknown as {
      messages?: Array<{ id?: string }>;
    };
    expect((listed.messages ?? []).map((message) => message.id)).not.toContain('e-a1');

    // info 尾部恢复干净后，下次写入前补偿折叠空轮并清除标记
    await writeSessionFile(
      file,
      { threadId, workspaceKey: threadWorkspaceKey(threadId), title: '测试会话', createdAt: 1 },
      [
        { id: 'e-u1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '实现登录' },
        { id: 'e-a1', parentId: 'e-u1', timestamp: 2, kind: 'message', role: 'assistant', content: emptyAssistant },
      ],
    );
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '继续实现' }]));
    await until(async () => (await readThreadEntries(threadId)).some((entry) => entry.kind === 'branch_summary'));
    expect(
      (
        readSnapshot() as unknown as { pendingTurnDiscards?: Record<string, string[]> }
      ).pendingTurnDiscards?.[threadId],
    ).toBeUndefined();
  });
});

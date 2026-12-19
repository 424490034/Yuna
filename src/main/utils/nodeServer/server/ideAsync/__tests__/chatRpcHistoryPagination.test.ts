/**
 * chatRpc 历史消息游标分页接线测试：
 * 覆盖无游标旧返回兼容、分页翻页无重复漏项、非法游标显式报错、
 * 压缩折叠后重取与陈旧游标降级、会话文件缺失降级快照切片。
 * 重依赖链按既有 chatRpc 测试范式 mock；JSONL 写入真实临时会话根。
 */

import './helpers/messagePortPolyfill';
import fs from 'node:fs';
import path from 'node:path';

// info 隔离重依赖链（与 chatRpcResumeWiring 同范式）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/history-pagination-attachments'),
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
import chatRpc, { readSnapshot } from '../chatRpc';
import { sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { writeSessionFile } from '../../../../aiRuntime/ide/session/sessionJsonlCore';
import type { SessionEntry } from '../../../../aiRuntime/ide/session/sessionEntriesCore';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 快照消息数组类型（种子消息宽化注入用） */
type SnapshotMessageList = ReturnType<typeof readSnapshot>['messages'][string];

/** 分页响应形状（游标字段窄化访问） */
interface PagedMessagesResp {
  ok?: boolean;
  error?: string;
  messages?: Array<{ id?: string; content?: string }>;
  nextCursor?: string | null;
  hasMore?: boolean;
}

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

/** 线程会话工作区键（与主进程 sessionStoreContext 同口径：workspaceRoot 缺省 untitled） */
function threadWorkspaceKey(threadId: string): string {
  const thread = readSnapshot().threads.find((t) => t.id === threadId);
  return thread?.workspaceRoot ?? 'untitled';
}

/** 线程会话 JSONL 文件路径（workspaceKey 与主进程 sessionStoreContext 同口径） */
function threadSessionFile(threadId: string): string {
  return sessionFilePath({ root: sessionRoot(), workspaceKey: threadWorkspaceKey(threadId), threadId });
}

/** 顺序消息条目种子（parentId 链式串联） */
function chainMessages(contents: string[]): SessionEntry[] {
  const entries: SessionEntry[] = [];
  let parentId: string | null = null;
  contents.forEach((content, index) => {
    const id = `m${index + 1}`;
    entries.push({
      id,
      parentId,
      timestamp: index + 1,
      kind: 'message',
      role: index % 2 === 0 ? 'user' : 'assistant',
      content,
    });
    parentId = id;
  });
  return entries;
}

/** 写入线程会话 JSONL（真实临时会话根） */
async function seedSession(threadId: string, entries: SessionEntry[]): Promise<void> {
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: threadWorkspaceKey(threadId), title: '分页测试', createdAt: 1 },
    entries,
  );
}

/** 调用消息读取 RPC（第二个参数可选：分页入参） */
async function readMessages(threadId: string, options?: unknown): Promise<PagedMessagesResp> {
  const args = options === undefined ? [threadId] : [threadId, options];
  return (await chatRpc(makeChatProps('threads:messages', args))) as unknown as PagedMessagesResp;
}

describe('threads:messages 游标分页', () => {
  it('无游标旧行为：返回全量且不带分页字段', async () => {
    const threadId = await createThread();
    await seedSession(threadId, chainMessages(['一', '二', '三']));
    const res = await readMessages(threadId);
    expect(res.ok).toBe(true);
    expect((res.messages ?? []).map((message) => message.id)).toEqual(['m1', 'm2', 'm3']);
    expect('nextCursor' in res).toBe(false);
    expect('hasMore' in res).toBe(false);
  });

  it('分页翻页：按游标取页无重复漏项', async () => {
    const threadId = await createThread();
    await seedSession(threadId, chainMessages(['一', '二', '三', '四', '五']));
    const collected: string[] = [];
    let cursor: string | null = null;
    for (let round = 0; round < 10; round += 1) {
      const res = await readMessages(
        threadId,
        cursor === null ? { limit: 2 } : { limit: 2, cursor },
      );
      expect(res.ok).toBe(true);
      collected.push(...(res.messages ?? []).map((message) => String(message.id)));
      if (!res.hasMore) {
        expect(res.nextCursor).toBeNull();
        break;
      }
      expect(typeof res.nextCursor).toBe('string');
      cursor = res.nextCursor ?? null;
    }
    expect(collected).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
  });

  it('非法游标：显式报 invalid-cursor 而非静默错页', async () => {
    const threadId = await createThread();
    await seedSession(threadId, chainMessages(['一']));
    const res = await readMessages(threadId, { limit: 2, cursor: 'not-a-cursor' });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('invalid-cursor');
  });

  it('压缩后重取：折叠视图从头部取页，陈旧游标降级不报错', async () => {
    const threadId = await createThread();
    // info 压缩前：三条链式消息，取首页后游标锚定 m2
    await seedSession(threadId, chainMessages(['a', 'b', 'c']));
    const first = await readMessages(threadId, { limit: 2 });
    expect((first.messages ?? []).map((message) => message.id)).toEqual(['m1', 'm2']);
    const staleCursor = String(first.nextCursor ?? '');
    expect(staleCursor.length).toBeGreaterThan(0);
    // info 压缩落盘：firstKeptEntryId 命中 m3，m1/m2 折叠为摘要卡
    const compacted: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: 'c' },
      {
        id: 'cmp1',
        parentId: 'm3',
        timestamp: 4,
        kind: 'compaction',
        summary: '压缩摘要',
        firstKeptEntryId: 'm3',
        tokensBefore: 100,
        tokensAfter: 20,
      },
      { id: 'm4', parentId: 'cmp1', timestamp: 5, kind: 'message', role: 'assistant', content: 'd' },
    ];
    await seedSession(threadId, compacted);
    // info 无游标重取：当前视图 = 摘要卡 + 保留尾部（m1/m2 已折叠）
    const fresh = await readMessages(threadId, { limit: 10 });
    expect(fresh.ok).toBe(true);
    expect((fresh.messages ?? []).map((message) => message.id)).toEqual(['cmp1', 'm3', 'm4']);
    expect((fresh.messages ?? []).map((message) => message.content)).toContain('压缩摘要');
    // info 陈旧游标（锚点 m2 已被折叠）：不抛错，按记录下标兜底给终页
    const stale = await readMessages(threadId, { limit: 10, cursor: staleCursor });
    expect(stale.ok).toBe(true);
    expect(stale.hasMore).toBe(false);
    expect(stale.nextCursor).toBeNull();
  });

  it('会话文件缺失：降级为快照切片分页', async () => {
    const threadId = await createThread();
    // info 仅内存快照（无 JSONL 文件）的兜底线程
    // info 等待建线程的异步落库完成，避免其追加的系统消息覆盖测试构造的快照
    await new Promise((resolve) => setTimeout(resolve, 200));
    // info 显式删除建线程可能已写入的会话文件，保持「文件缺失回退快照」前置条件
    fs.rmSync(threadSessionFile(threadId), { force: true });
    readSnapshot().messages[threadId] = [
      { id: 's1', role: 'user', content: '快一' },
      { id: 's2', role: 'assistant', content: '快二' },
      { id: 's3', role: 'user', content: '快三' },
    ] as SnapshotMessageList;
    const first = await readMessages(threadId, { limit: 2 });
    expect(first.ok).toBe(true);
    expect((first.messages ?? []).map((message) => message.id)).toEqual(['s1', 's2']);
    expect(first.hasMore).toBe(true);
    const second = await readMessages(threadId, {
      limit: 2,
      cursor: String(first.nextCursor ?? ''),
    });
    expect((second.messages ?? []).map((message) => message.id)).toEqual(['s3', 'msg-test']);
    expect(second.hasMore).toBe(false);
    expect(second.nextCursor).toBeNull();
  });
});

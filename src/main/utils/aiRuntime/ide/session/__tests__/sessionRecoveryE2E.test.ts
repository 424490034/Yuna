/**
 * 会话存储端到端验收（D1~D6 组合场景）
 *
 * 覆盖六期 WS-D 的 S1/S3 验收路径：
 * - 写失败自愈：抛错 getter 不阻断落盘，正常 entry 不丢，读头失败只降级；
 * - 目录恢复：记录目录缺失时在当前目录恢复，工作区索引只重建一次；
 * - 原生续跑：截断空尾丢弃后原样续跑原始 prompt，不新增用户消息；
 * - 缓存断点：日期/工作目录 journal 只追加一次，恢复后不重放旧日期。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { parseHeaderLineSafe } from '../sessionJsonlCore';
import { appendEntries, readEntries, writeSessionFile } from '../sessionJsonlCore';
import type { SessionEntryBase } from '../sessionJsonlCore';
import { appendCustomEntry, sessionFilePath } from '../sessionStoreCore';
import type { SessionEntry } from '../sessionEntriesCore';
import {
  normalizeCwdForComparison,
  planSessionResume,
  resolveSessionCwdRecovery,
} from '../sessionReloadCore';
import { DATE_CWD_JOURNAL_CUSTOM_TYPE } from '../dateCwdJournalCore';
import {
  resetDateCwdJournalState,
  resolveThreadDateCwdJournal,
} from '../dateCwdJournalHost';
import {
  buildNativeResumeMessages,
  planNativeTurnResume,
  type NativeResumeTurnMessage,
} from '../../chat/chatContinuationCore';
import { createWorkspaceFileIndexService } from '../../chat/workspaceFileIndexService';
import type { WalkDirEntry, WalkIo, WalkRunOptions } from '../../chat/workspaceWalkCore';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/** 临时目录与会话文件（每个用例独立；文件路径与会话存储约定一致） */
function makeWorkspace(): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-d7-session-'));
  const file = sessionFilePath({
    root: dir,
    workspaceKey: 'ws',
    threadId: 't-e2e',
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return { dir, file };
}

/** 会话头（固定字段，便于字节比较） */
const HEADER = { threadId: 't-e2e', workspaceKey: 'ws', title: '端到端', createdAt: 1 };

/** 文件项（索引遍历假 IO） */
function fileEntry(name: string): WalkDirEntry {
  return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}

/** 计数的内存遍历 IO */
function makeWalkIo(tree: Record<string, WalkDirEntry[]>): { io: WalkIo; calls: () => number } {
  let count = 0;
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  const io: WalkIo = {
    readdir: async (target) => {
      count += 1;
      return tree[norm(target)] ?? [];
    },
    stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
    join: (...parts) => norm(parts.join('/')),
  };
  return { io, calls: () => count };
}

/** 索引遍历选项 */
function walkOptions(): WalkRunOptions {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules'],
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'unordered',
  };
}

/** 会话消息条目 */
function messageEntry(input: {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  content: string;
  templateTs: number;
}): SessionEntry {
  return {
    id: input.id,
    parentId: input.parentId,
    timestamp: input.templateTs,
    kind: 'message',
    role: input.role,
    content: input.content,
  };
}

/** 会话消息 → 原生续跑判定输入 */
function toResumeMessages(entries: readonly SessionEntryBase[]): NativeResumeTurnMessage[] {
  const messages: NativeResumeTurnMessage[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'message') {
      continue;
    }
    const role = entry.role;
    if (role !== 'user' && role !== 'assistant') {
      continue;
    }
    messages.push({
      role,
      text: typeof entry.content === 'string' ? entry.content : '',
      hasToolCall: false,
      conversational: true,
    });
  }
  return messages;
}

describe('会话存储端到端验收', () => {
  let dir = '';
  let file = '';

  beforeEach(() => {
    const workspace = makeWorkspace();
    dir = workspace.dir;
    file = workspace.file;
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    resetDateCwdJournalState();
  });

  it('S1 写失败自愈：抛错 getter 不断写，正常 entry 与 header 可恢复', async () => {
    await writeSessionFile(file, HEADER, []);
    const bad = {
      id: 'bad',
      parentId: null,
      timestamp: 1,
      kind: 'message',
      get details(): unknown {
        throw new Error('getter boom');
      },
    };
    const good = messageEntry({
      id: 'good',
      parentId: 'bad',
      role: 'user',
      content: '写失败后仍然落盘',
      templateTs: 2,
    });

    const appended = await appendEntries(file, [bad, good]);
    expect(appended.ok).toBe(true);

    const read = await readEntries(file);
    expect(read.entries.map((entry) => entry.id)).toEqual(['bad', 'good']);
    expect(read.entries[1]?.content).toBe('写失败后仍然落盘');
    // info header 未受坏 entry 影响，仍可解析
    const header = parseHeaderLineSafe(fs.readFileSync(file, 'utf-8').split('\n')[0] ?? '');
    expect(header.damaged).toBe(false);
    expect(header.threadId).toBe('t-e2e');
  });

  it('S1 读头降级：损坏 header 只降级该会话，续跑规划仍可给出结论', async () => {
    const damaged = parseHeaderLineSafe('{not-json');
    expect(damaged.damaged).toBe(true);

    const plan = planSessionResume([
      { sessionId: 't-fallback', lastActiveAt: Date.now(), hasUndeliveredResult: true },
    ]);
    expect(plan.resumable.map((item) => item.sessionId)).toEqual(['t-fallback']);
    expect(plan.pendingResults.map((item) => item.sessionId)).toEqual(['t-fallback']);
  });

  it('S1 目录恢复：缺失目录在当前目录恢复，索引只重建一次', async () => {
    const recorded = path.join(dir, 'moved-away');
    const current = path.join(dir, 'current');
    fs.mkdirSync(current);

    const recovery = resolveSessionCwdRecovery({
      recordedCwd: recorded,
      currentCwd: current,
      recordedAvailable: fs.existsSync(recorded),
    });
    expect(recovery?.cwd).toBe(current);
    expect(recovery?.rebuildIndex).toBe(true);
    expect(recovery?.warning).toContain(recorded);
    expect(normalizeCwdForComparison(recorded)).not.toBe(normalizeCwdForComparison(current));

    const normalizedRecorded = recorded.replace(/\\/g, '/');
    const normalizedCurrent = current.replace(/\\/g, '/');
    const walkIo = makeWalkIo({
      [normalizedRecorded]: [fileEntry('old.ts')],
      [normalizedCurrent]: [fileEntry('new.ts')],
    });
    const service = createWorkspaceFileIndexService({ io: walkIo.io });
    await service.list(normalizedRecorded, walkOptions());
    const beforeRebase = walkIo.calls();

    // info 首次恢复：旧根条目丢弃、新根重走
    expect(service.rebaseRoot(normalizedRecorded, normalizedCurrent)).toBe(true);
    expect(await service.list(normalizedCurrent, walkOptions())).toEqual(['new.ts']);
    expect(walkIo.calls()).toBeGreaterThan(beforeRebase);

    // info 同一迁移再次进入恢复路径：不再重建
    const afterRebase = walkIo.calls();
    expect(service.rebaseRoot(normalizedRecorded, normalizedCurrent)).toBe(false);
    expect(await service.list(normalizedCurrent, walkOptions())).toEqual(['new.ts']);
    expect(walkIo.calls()).toBe(afterRebase);
  });

  it('S3 原生续跑：截断空尾直接续跑原 prompt，不新增用户消息', async () => {
    await writeSessionFile(file, HEADER, [
      messageEntry({
        id: 'u1',
        parentId: null,
        role: 'user',
        content: '实现登录',
        templateTs: 1,
      }),
      messageEntry({
        id: 'a1',
        parentId: 'u1',
        role: 'assistant',
        content: '',
        templateTs: 2,
      }),
    ]);

    const read = await readEntries(file);
    const messages = toResumeMessages(read.entries);
    const plan = planNativeTurnResume(messages);
    expect(plan).toEqual({
      kind: 'resume',
      promptIndex: 0,
      promptText: '实现登录',
      dropIndexes: [1],
    });
    if (plan.kind !== 'resume') {
      throw new Error('应为原生续跑计划');
    }

    const resumed = buildNativeResumeMessages(messages, plan);
    expect(resumed).toEqual([messages[0]]);
    expect(resumed.filter((message) => message.role === 'user')).toHaveLength(1);
    expect((resumed[0] as NativeResumeTurnMessage).text).toBe('实现登录');
  });

  it('S3 缓存断点：日期/cwd journal 只追加一次，恢复后不重放旧日期', async () => {
    const dayOne = new Date(2026, 0, 2, 9, 0, 0).getTime();
    const dayTwo = new Date(2026, 0, 3, 9, 0, 0).getTime();

    // info 首轮：生成初始记录并落盘
    const first = resolveThreadDateCwdJournal({
      threadId: 't-e2e',
      cwd: '/work/project',
      now: dayOne,
      entries: [],
      sessionExists: false,
    });
    expect(first.appended?.changes).toEqual(['initial']);
    await appendCustomEntry({
      root: dir,
      meta: { workspaceKey: 'ws', title: '端到端', createdAt: 1 },
      threadId: 't-e2e',
      data: {
        type: DATE_CWD_JOURNAL_CUSTOM_TYPE,
        version: 1,
        at: first.appended?.at,
        date: first.appended?.date,
        cwd: first.appended?.cwd,
        changes: first.appended?.changes,
      },
    });

    // info 同一天后续轮次：不再追加
    const persisted = await readEntries(file);
    // info 测试内只需判定字段，读出的 entry 形状即会话 entry
    const persistedEntries = persisted.entries as unknown as SessionEntry[];
    const sameDay = resolveThreadDateCwdJournal({
      threadId: 't-e2e',
      cwd: '/work/project',
      now: dayOne + 60_000,
      entries: persistedEntries,
      sessionExists: true,
    });
    expect(sameDay.changed).toBe(false);
    expect(sameDay.reminder).toBeNull();

    // info 进程重启：从落盘记录恢复，不重放当天提醒
    resetDateCwdJournalState();
    const restored = resolveThreadDateCwdJournal({
      threadId: 't-e2e',
      cwd: '/work/project',
      now: dayOne + 120_000,
      entries: persistedEntries,
      sessionExists: true,
    });
    expect(restored.changed).toBe(false);
    expect(restored.reminder).toBeNull();

    // info 跨日：只追加一次 date 变更
    const crossed = resolveThreadDateCwdJournal({
      threadId: 't-e2e',
      cwd: '/work/project',
      now: dayTwo,
      entries: persistedEntries,
      sessionExists: true,
    });
    expect(crossed.appended?.changes).toEqual(['date']);
    expect(crossed.journal.entries).toHaveLength(2);

    const repeated = resolveThreadDateCwdJournal({
      threadId: 't-e2e',
      cwd: '/work/project',
      now: dayTwo + 60_000,
      entries: persistedEntries,
      sessionExists: true,
    });
    expect(repeated.changed).toBe(false);
  });
});

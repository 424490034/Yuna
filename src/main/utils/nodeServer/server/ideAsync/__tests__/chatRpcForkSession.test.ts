/**
 * thread:forkFrom 新会话语义测试：
 * - 新会话 id 不复用来源会话，header 记录来源与分支锚点；
 * - 新会话仅保留 root → 锚点 entry 链，父指针原样；
 * - 写失败明确报错并回退，来源会话与快照不受影响。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

// info 包装 fork 落盘核心：默认走真实实现，失败用例注入一次失败结果
jest.mock('../../../../aiRuntime/ide/session/forkSessionCore', () => {
  const actual = jest.requireActual(
    '../../../../aiRuntime/ide/session/forkSessionCore',
  ) as typeof import('../../../../aiRuntime/ide/session/forkSessionCore');
  return { ...actual, createForkSession: jest.fn(actual.createForkSession) };
});

import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import { createForkSession } from '../../../../aiRuntime/ide/session/forkSessionCore';
import {
  readSessionEntries,
  sessionFilePath,
} from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { parseHeaderLineSafe, writeSessionFile } from '../../../../aiRuntime/ide/session/sessionJsonlCore';
import type { SessionEntry } from '../../../../aiRuntime/ide/session/sessionEntriesCore';

type ChatProps = Parameters<typeof chatRpc>[0];

// info 包装函数便于按用例覆写（默认真实实现）
const mockedCreateForkSession = jest.mocked(createForkSession);

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'w1' } } } as unknown as ChatProps;
}

/** 会话存储根（userData/yuna-sessions） */
function sessionRoot(): string {
  return path.join(app.getPath('userData'), 'yuna-sessions');
}

/** 线程会话文件路径（工作区键取线程记录，缺省 untitled） */
function threadSessionFile(threadId: string): string {
  const thread = readSnapshot().threads.find((item) => item.id === threadId);
  return sessionFilePath({
    root: sessionRoot(),
    workspaceKey: thread?.workspaceRoot ?? 'untitled',
    threadId,
  });
}

/** 种子三条消息的会话链 */
async function seedSession(threadId: string): Promise<void> {
  const entries: SessionEntry[] = [
    { id: 'e-u0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '第一条' },
    { id: 'e-a0', parentId: 'e-u0', timestamp: 2, kind: 'message', role: 'assistant', content: '第二条' },
    { id: 'e-u1', parentId: 'e-a0', timestamp: 3, kind: 'message', role: 'user', content: '第三条' },
  ];
  const thread = readSnapshot().threads.find((item) => item.id === threadId);
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    {
      threadId,
      workspaceKey: thread?.workspaceRoot ?? 'untitled',
      title: '分叉测试',
      createdAt: 1,
    },
    entries,
  );
}

describe('thread:forkFrom 新会话语义', () => {
  beforeEach(() => {
    clearIdeChatStore();
    mockedCreateForkSession.mockClear();
  });

  it('创建独立新会话并保留分支锚点与来源元数据', async () => {
    const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
    const threadId = created.id;
    const sourceTitle = readSnapshot().threads.find((thread) => thread.id === threadId)?.title;
    await seedSession(threadId);

    const result = (await chatRpc(
      makeChatProps('thread:forkFrom', [{ threadId, targetMessageId: 'e-a0' }]),
    )) as unknown as { ok: boolean; id?: string; title?: string; error?: string };

    expect(result.ok).toBe(true);
    expect(result.id).toBeTruthy();
    expect(result.id).not.toBe(threadId);
    expect(result.title).toBe(sourceTitle);
    expect(mockedCreateForkSession).toHaveBeenCalledTimes(1);

    // info 新会话文件 header 记录来源会话与分支锚点
    const newFile = threadSessionFile(result.id as string);
    const firstLine = fs.readFileSync(newFile, 'utf8').split('\n')[0];
    const header = parseHeaderLineSafe(firstLine);
    expect(header.threadId).toBe(result.id);
    expect(header.forkedFrom).toEqual({ sessionId: threadId, entryId: 'e-a0' });

    // info 新会话仅含 root → 锚点链，父指针原样
    const newEntries = await readSessionEntries(newFile);
    expect(newEntries.map((entry) => entry.id)).toEqual(['e-u0', 'e-a0']);
    expect(newEntries[0].parentId ?? null).toBeNull();
    expect(newEntries[1].parentId).toBe('e-u0');

    // info 快照登记新线程与来源元数据，来源线程保留
    const snapshot = readSnapshot();
    const forked = snapshot.threads.find((thread) => thread.id === result.id);
    expect(forked?.parentSessionId).toBe(threadId);
    expect(forked?.forkedFromEntryId).toBe('e-a0');
    expect(forked?.forkedAt).toBeGreaterThan(0);
    expect(snapshot.messages[result.id as string]).toHaveLength(2);
    // info fork 记忆保留起点：复制进来的父 transcript 视为已消费，仅从锚点之后抽取
    expect(snapshot.memoryState[result.id as string]).toEqual({
      hasExtracted: true,
      extractedAt: 2,
      toolCallsSince: 0,
    });
    expect(snapshot.threads.some((thread) => thread.id === threadId)).toBe(true);

    // info 来源会话 JSONL 未被截断或改写
    await expect(readSessionEntries(threadSessionFile(threadId))).resolves.toHaveLength(3);
  });

  it('新会话写失败时明确报错并回退，来源会话不变', async () => {
    const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
    const threadId = created.id;
    await seedSession(threadId);
    const threadCountBefore = readSnapshot().threads.length;
    mockedCreateForkSession.mockResolvedValueOnce({ ok: false, error: 'fork-write-failed: disk full' });

    const result = (await chatRpc(
      makeChatProps('thread:forkFrom', [{ threadId, targetMessageId: 'e-a0' }]),
    )) as unknown as { ok: boolean; id?: string; error?: string };

    expect(result.ok).toBe(false);
    expect(result.id).toBeUndefined();
    expect(result.error).toContain('fork-write-failed');
    // info 快照未登记新线程，来源线程仍在
    const snapshot = readSnapshot();
    expect(snapshot.threads).toHaveLength(threadCountBefore);
    expect(snapshot.threads.some((thread) => thread.id === threadId)).toBe(true);
    // info 来源会话完整保留
    await expect(readSessionEntries(threadSessionFile(threadId))).resolves.toHaveLength(3);
  });
});

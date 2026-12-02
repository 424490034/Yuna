/**
 * thread:rewind 新会话语义测试：
 * - newSession=true 时复制回退点（含）之前消息到新会话；
 * - 源会话保持不变，且响应携带新会话 id/title。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import { readSessionEntries, sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { writeSessionFile } from '../../../../aiRuntime/ide/session/sessionJsonlCore';
import type { SessionEntry } from '../../../../aiRuntime/ide/session/sessionEntriesCore';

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

/** 种子三条消息的会话链 */
async function seedSession(threadId: string): Promise<void> {
  const entries: SessionEntry[] = [
    { id: 'e-u0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '第一条' },
    { id: 'e-a0', parentId: 'e-u0', timestamp: 2, kind: 'message', role: 'assistant', content: '第二条' },
    { id: 'e-u1', parentId: 'e-a0', timestamp: 3, kind: 'message', role: 'user', content: '第三条' },
  ];
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: threadWorkspaceKey(threadId), title: '回退测试', createdAt: 1 },
    entries,
  );
}

describe('thread:rewind 新会话语义', () => {
  beforeEach(() => {
    clearIdeChatStore();
  });

  it('newSession=true 复制到新会话且源会话保留', async () => {
    const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as {
      id: string;
    };
    const threadId = created.id;
    const sourceTitle = readSnapshot().threads.find((thread) => thread.id === threadId)?.title;
    await seedSession(threadId);
    const sourceEntries = await readSessionEntries(threadSessionFile(threadId));
    expect(sourceEntries).toHaveLength(3);

    const result = (await chatRpc(
      makeChatProps('thread:rewind', [{ threadId, targetMessageId: 'e-a0', newSession: true }]),
    )) as unknown as {
      ok: boolean;
      newSession?: boolean;
      newSessionId?: string;
      title?: string;
      leafEntryId?: string;
    };

    expect(result.ok).toBe(true);
    expect(result.newSession).toBe(true);
    expect(result.newSessionId).toBeTruthy();
    expect(result.newSessionId).not.toBe(threadId);
    expect(result.title).toBe(sourceTitle);
    // info 新会话语义不返回原 leaf（源会话未移动分支）
    expect(result.leafEntryId).toBeUndefined();

    const snapshot = readSnapshot();
    expect(snapshot.threads.some((thread) => thread.id === threadId)).toBe(true);
    expect(snapshot.threads.some((thread) => thread.id === result.newSessionId)).toBe(true);
    expect(snapshot.messages[result.newSessionId as string]).toHaveLength(2);
    // info 源会话 JSONL 未被截断
    await expect(readSessionEntries(threadSessionFile(threadId))).resolves.toHaveLength(3);
  });

});

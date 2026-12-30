/**
 * threads:createSide / threads:listSide 侧边对话语义测试：
 * - 创建子线程记录 parentThreadId，快照继承父线程最近 6 轮；
 * - 超过 6 轮只取最近 6 轮，initialContext 注入为引用块；
 * - 主会话列表过滤侧边线程，listSide 按 parent 查询。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import { generateIdeSideContextDigest } from '../../../../aiRuntime/ide/chat/ideChatService';
import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import { sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { writeSessionFile } from '../../../../aiRuntime/ide/session/sessionJsonlCore';
import type { SessionEntry } from '../../../../aiRuntime/ide/session/sessionEntriesCore';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'w1' } } } as unknown as ChatProps;
}

/** 线程会话文件路径（工作区键取线程记录，缺省 untitled） */
function threadSessionFile(threadId: string): string {
  const thread = readSnapshot().threads.find((item) => item.id === threadId);
  return sessionFilePath({
    root: path.join(app.getPath('userData'), 'yuna-sessions'),
    workspaceKey: thread?.workspaceRoot ?? 'untitled',
    threadId,
  });
}

/** 上下文压缩模型桩（chatRpcMockEnv 已注册 jest.fn） */
const mockedDigest = generateIdeSideContextDigest as jest.Mock;

/** 种子父线程多轮消息（entryId/e1..e{n}，含 user/assistant 交替；可给助手回答补充长文本） */
async function seedSession(threadId: string, turns: number, answerPadding = 0): Promise<void> {
  const entries: SessionEntry[] = [];
  let parentId: string | null = null;
  for (let i = 0; i < turns; i += 1) {
    const uid = `e-u${i}`;
    entries.push({ id: uid, parentId, timestamp: i * 2 + 1, kind: 'message', role: 'user', content: `用户问题${i}` });
    const aid = `e-a${i}`;
    entries.push({
      id: aid,
      parentId: uid,
      timestamp: i * 2 + 2,
      kind: 'message',
      role: 'assistant',
      content: `助手回答${i}${'长'.repeat(answerPadding)}`,
    });
    parentId = aid;
  }
  const thread = readSnapshot().threads.find((item) => item.id === threadId);
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: thread?.workspaceRoot ?? 'untitled', title: '父线程', createdAt: 1 },
    entries,
  );
}

/** 新建一个主会话线程并返回 id */
async function createMainThread(): Promise<string> {
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
  return created.id;
}

describe('threads:createSide / threads:listSide 侧边对话', () => {
  beforeEach(() => {
    clearIdeChatStore();
    mockedDigest.mockReset();
    mockedDigest.mockResolvedValue('后台压缩摘要');
  });

  it('创建子线程记录 parentThreadId 并快照继承父线程最近 6 轮', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId, 8);

    const result = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string; error?: string };

    expect(result.ok).toBe(true);
    expect(result.id).toBeTruthy();

    // info 快照登记 parentThreadId，且内存消息注入最近进展摘要
    const snapshot = readSnapshot();
    const side = snapshot.threads.find((t) => t.id === result.id);
    expect(side?.parentThreadId).toBe(parentId);
    const injectedSnapshot = (snapshot.messages[result.id as string] ?? []).map((m) => m.content).join('\n');
    expect(injectedSnapshot).toContain('用户问题7');

    // info 子线程会话文件注入最近 6 轮摘要（第 6~7 轮 user/assistant，即 e-u6/e-a7 之前的最近两轮 + 更早轮次）
    const sideEntries = await import('../../../../aiRuntime/ide/session/sessionStoreCore').then((m) =>
      m.readSessionEntries(threadSessionFile(result.id as string)),
    );
    const injected = sideEntries
      .filter((e) => e.kind === 'message' && typeof e.content === 'string')
      .map((e) => (e as { content: string }).content)
      .join('\n');
    expect(injected).toContain('用户问题7');
    expect(injected).toContain('助手回答7');
    // info 超出 6 轮的最早轮次（第 1 轮）不注入
    expect(injected).not.toContain('用户问题0');
  });

  it('短上下文直接使用原文，不调用摘要模型且创建即就绪', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId, 1);
    mockedDigest.mockClear();

    const result = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string; contextPending?: boolean };

    expect(result.ok).toBe(true);
    expect(result.contextPending).toBeUndefined();
    expect(mockedDigest).not.toHaveBeenCalled();
    const sideMessages = readSnapshot().messages[result.id as string] ?? [];
    expect(sideMessages.map((message) => message.content).join('\n')).toContain('用户问题0');
  });

  it('长上下文仍后台调用摘要，完成后替换为压缩上下文', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId, 1, 2000);
    mockedDigest.mockResolvedValue('压缩后的摘要');

    const result = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string; contextPending?: boolean };

    expect(result.ok).toBe(true);
    expect(result.contextPending).toBe(true);
    expect(mockedDigest).toHaveBeenCalledTimes(1);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    const sideMessages = readSnapshot().messages[result.id as string] ?? [];
    expect(sideMessages[0]?.content).toContain('压缩后的摘要');
  });

  it('initialContext.selectedText 注入为引用块，不写窗口焦点', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId, 1);

    const result = (await chatRpc(
      makeChatProps('threads:createSide', [
        { parentThreadId: parentId, title: 'peer 冲突', initialContext: { selectedText: '依赖树片段' } },
      ]),
    )) as unknown as { ok: boolean; id?: string; title?: string };

    expect(result.ok).toBe(true);
    expect(result.title).toBe('peer 冲突');

    const snapshot = readSnapshot();
    const sideMessages = snapshot.messages[result.id as string] ?? [];
    // info 引用块消息包含选中文本，作为子线程第一条消息
    const joined = sideMessages.map((m) => m.content).join('\n');
    expect(joined).toContain('依赖树片段');
  });

  it('threads:list 过滤侧边线程，listSide 按 parent 返回', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId, 1);

    const created = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string };
    const sideId = created.id as string;

    const list = (await chatRpc(makeChatProps('threads:listLight', []))) as unknown as {
      threads: Array<{ id: string }>;
    };
    // info 主会话列表不含侧边线程
    expect(list.threads.some((t) => t.id === sideId)).toBe(false);

    const sideList = (await chatRpc(
      makeChatProps('threads:listSide', [{ parentThreadId: parentId }]),
    )) as unknown as { threads: Array<{ id: string; parentThreadId?: string }> };
    expect(sideList.threads.map((t) => t.id)).toContain(sideId);

    const emptyList = (await chatRpc(
      makeChatProps('threads:listSide', [{ parentThreadId: 'no-such-parent' }]),
    )) as unknown as { threads: unknown[] };
    expect(emptyList.threads).toEqual([]);
  });

  it('新建侧边对话读取消息不补中断失败占位', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId, 1);
    const created = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string };
    const sideId = created.id as string;

    const result = (await chatRpc(makeChatProps('threads:messages', [sideId]))) as unknown as {
      ok: boolean;
      messages?: Array<{ role: string; content: string }>;
    };

    expect(result.ok).toBe(true);
    const messages = result.messages ?? [];
    // info 注入的上下文用户消息不应被误判为中断轮，不应出现失败助手占位
    expect(messages.some((m) => m.role === 'assistant')).toBe(false);
    expect(messages.every((m) => !m.content.includes('中断轮未产出可读文本'))).toBe(true);
  });

  it('父线程不存在时明确报错', async () => {
    const result = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: 'no-such-parent' }]),
    )) as unknown as { ok: boolean; error?: string };
    expect(result.ok).toBe(false);
    expect(result.error).toBe('parent-thread-not-found');
  });
});

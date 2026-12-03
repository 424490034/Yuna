/**
 * chat:sideSummary 侧边对话摘要测试：
 * - 手动触发的单次摘要请求（≤500 字），转录取自子线程会话内容；
 * - 线程不存在 / 空内容明确报错；模型失败返回稳定错误码。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import { generateIdeSideSummaryText } from '../../../../aiRuntime/ide/chat/ideChatService';
import { sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { writeSessionFile } from '../../../../aiRuntime/ide/session/sessionJsonlCore';
import type { SessionEntry } from '../../../../aiRuntime/ide/session/sessionEntriesCore';

import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'w1' } } } as unknown as ChatProps;
}

/** 摘要模型桩（chatRpcMockEnv 已注册 jest.fn） */
const mockedSummary = generateIdeSideSummaryText as jest.Mock;

/** 新建一个主会话线程并返回 id */
async function createMainThread(): Promise<string> {
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
  return created.id;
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

/** 种子线程两轮 user/assistant 消息（entryId/e1..e{n}） */
async function seedSession(threadId: string): Promise<void> {
  const entries: SessionEntry[] = [];
  let parentId: string | null = null;
  for (let i = 0; i < 2; i += 1) {
    const uid = `e-u${i}`;
    entries.push({ id: uid, parentId, timestamp: i * 2 + 1, kind: 'message', role: 'user', content: `用户问题${i}` });
    const aid = `e-a${i}`;
    entries.push({ id: aid, parentId: uid, timestamp: i * 2 + 2, kind: 'message', role: 'assistant', content: `助手回答${i}` });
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

describe('chat:sideSummary 侧边对话摘要', () => {
  beforeEach(() => {
    clearIdeChatStore();
    mockedSummary.mockReset();
  });

  it('返回模型摘要且透传 threadId，超长截断到 500 字', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId);
    const side = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string };
    mockedSummary.mockResolvedValue('要点：改动已完成。'.repeat(120));

    const result = (await chatRpc(
      makeChatProps('chat:sideSummary', [{ threadId: side.id }]),
    )) as unknown as { ok: boolean; summary?: string; error?: string };

    expect(result.ok).toBe(true);
    expect(result.summary).toHaveLength(500);
    expect(mockedSummary).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: side.id, transcriptText: expect.any(String) }),
    );
  });

  it('多轮快照消息可直接生成摘要（不依赖 JSONL 回读）', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId);
    const side = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string };
    const sideId = side.id as string;
    // info 直接向快照追加多轮（模拟已进行多轮、UI 已展示但会话文件可能滞后）
    const snapshot = readSnapshot();
    snapshot.messages[sideId] = [
      ...(snapshot.messages[sideId] ?? []),
      { id: 'm-u1', role: 'user', content: '侧栏第一问' },
      { id: 'm-a1', role: 'assistant', content: '侧栏第一答' },
      { id: 'm-u2', role: 'user', content: '侧栏第二问' },
      { id: 'm-a2', role: 'assistant', content: '侧栏第二答' },
    ];
    mockedSummary.mockResolvedValue('侧栏摘要');

    const result = (await chatRpc(
      makeChatProps('chat:sideSummary', [{ threadId: sideId }]),
    )) as unknown as { ok: boolean; summary?: string; error?: string };

    expect(result.ok).toBe(true);
    const call = mockedSummary.mock.calls[0]?.[0] as { transcriptText?: string };
    expect(call.transcriptText).toContain('侧栏第二问');
    expect(call.transcriptText).toContain('侧栏第二答');
  });

  it('线程不存在返回 thread-not-found', async () => {
    const result = (await chatRpc(
      makeChatProps('chat:sideSummary', [{ threadId: 'no-such-thread' }]),
    )) as unknown as { ok: boolean; error?: string };
    expect(result.ok).toBe(false);
    expect(result.error).toBe('thread-not-found');
    expect(mockedSummary).not.toHaveBeenCalled();
  });

  it('子线程无任何内容返回 no-content', async () => {
    const parentId = await createMainThread();
    const side = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string };
    const result = (await chatRpc(
      makeChatProps('chat:sideSummary', [{ threadId: side.id }]),
    )) as unknown as { ok: boolean; error?: string };
    expect(result.ok).toBe(false);
    expect(result.error).toBe('no-content');
    expect(mockedSummary).not.toHaveBeenCalled();
  });

  it('模型失败返回 side-summary-failed', async () => {
    const parentId = await createMainThread();
    await seedSession(parentId);
    const side = (await chatRpc(
      makeChatProps('threads:createSide', [{ parentThreadId: parentId }]),
    )) as unknown as { ok: boolean; id?: string };
    mockedSummary.mockRejectedValue(new Error('boom'));
    const result = (await chatRpc(
      makeChatProps('chat:sideSummary', [{ threadId: side.id }]),
    )) as unknown as { ok: boolean; error?: string };
    expect(result.ok).toBe(false);
    expect(result.error).toBe('side-summary-failed');
  });
});

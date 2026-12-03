/**
 * chat:abort 队列回填测试：
 * - 用户中止应把待发队列立即回填到输入框（不等 onSettled）；
 * - 即便线程仍有在途回合，也在中止当下回填，避免出队看门狗先于终态把队首派发出去。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore, readSnapshot, writeSnapshot } from '../chatRpc';
import { isIdeChatRunning, pushIdeChatEvent } from '../../../../aiRuntime/ide/chat/ideChatService';
import type { IdeChatQueueItem } from '../../../../aiRuntime/ide/chat/ideChatQueue';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'w1' } } } as unknown as ChatProps;
}

/** 构造队列项 */
function queueItem(id: string, text: string): IdeChatQueueItem {
  return { id, createdAt: 1, status: 'queued', text };
}

/** 新建主线程并返回 id */
async function createThread(): Promise<string> {
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
  return created.id;
}

/** 向快照写入线程待发队列 */
function seedQueue(threadId: string, items: IdeChatQueueItem[]): void {
  const snapshot = readSnapshot();
  snapshot.pendingQueues[threadId] = items;
  writeSnapshot(snapshot);
}

const runningMock = isIdeChatRunning as unknown as jest.Mock;
const pushEventMock = pushIdeChatEvent as unknown as jest.Mock;

describe('chat:abort 队列回填', () => {
  beforeEach(() => {
    clearIdeChatStore();
    runningMock.mockReset();
    runningMock.mockReturnValue(false);
    pushEventMock.mockClear();
  });

  it('无在途回合时中止立即回填队列并清空线程队列', async () => {
    const threadId = await createThread();
    seedQueue(threadId, [queueItem('q1', '更正：请只回复 OK')]);

    const result = (await chatRpc(makeChatProps('chat:abort', [threadId]))) as unknown as {
      ok: boolean;
    };
    expect(result.ok).toBe(true);

    const flushed = pushEventMock.mock.calls
      .map((call) => call[1] as Record<string, unknown>)
      .find((event) => event.type === 'queue_flushed' && event.threadId === threadId);
    expect(flushed).toBeDefined();
    expect((flushed?.items as IdeChatQueueItem[]).map((entry) => entry.id)).toEqual(['q1']);
    expect(readSnapshot().pendingQueues[threadId]).toBeUndefined();
  });

  it('仍有在途回合时中止同样立即回填，避免被出队看门狗抢先派发', async () => {
    const threadId = await createThread();
    seedQueue(threadId, [queueItem('q1', '更正：请只回复 OK')]);
    runningMock.mockReturnValue(true);

    await chatRpc(makeChatProps('chat:abort', [threadId]));

    const flushed = pushEventMock.mock.calls
      .map((call) => call[1] as Record<string, unknown>)
      .find((event) => event.type === 'queue_flushed' && event.threadId === threadId);
    expect(flushed).toBeDefined();
    expect((flushed?.items as IdeChatQueueItem[]).map((entry) => entry.id)).toEqual(['q1']);
    expect(readSnapshot().pendingQueues[threadId]).toBeUndefined();
  });
});

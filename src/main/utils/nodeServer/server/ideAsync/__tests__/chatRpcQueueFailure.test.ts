/**
 * 队列不丢项测试：
 * - attemptDrain 遇 chat-in-flight 时队首恢复 queued 并保留重试；
 * - onSettled('failed') 非用户主动中止时保留队列，不整队回填清空。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

// info ACP 层替身：避免终端分流依赖真实实现
jest.mock('../../ai/codeCliAcp', () => ({
  addAcpEventTap: jest.fn(() => () => undefined),
  acpEnsureTerminalSession: jest.fn(async () => undefined),
  acpPromptTerminal: jest.fn(() => new Promise<void>(() => undefined)),
  acpStopTerminal: jest.fn(),
  acpCloseTerminal: jest.fn(async () => undefined),
  acpAnswerTerminalPermission: jest.fn(() => true),
  markTerminalRoutedThread: jest.fn(),
}));

import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import {
  isIdeChatRunning,
  pushIdeChatEvent,
  runIdeChatTurn,
} from '../../../../aiRuntime/ide/chat/ideChatService';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args } } } as unknown as ChatProps;
}

/** 队列项形状（本测试关心的字段） */
interface QueueItemShape {
  id: string;
  text: string;
  status: string;
}

/** 读取线程待发队列 */
async function listQueue(threadId: string): Promise<QueueItemShape[]> {
  const resp = (await chatRpc(makeChatProps('queue:list', [threadId]))) as unknown as {
    queue: QueueItemShape[];
  };
  return resp.queue;
}

let threadId = '';

beforeEach(async () => {
  clearIdeChatStore();
  jest.clearAllMocks();
  (isIdeChatRunning as jest.Mock).mockReturnValue(false);
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as {
    id: string;
  };
  threadId = created.id;
});

afterEach(async () => {
  // info 清空残留队列项，避免兜底看门狗在后续用例继续扫描
  const queue = await listQueue(threadId).catch(() => []);
  for (const item of queue) {
    await chatRpc(
      makeChatProps('queue:remove', [{ threadId, itemId: item.id }]),
    ).catch(() => undefined);
  }
  (isIdeChatRunning as jest.Mock).mockReturnValue(false);
});

describe('attemptDrain 遇 chat-in-flight 不丢队首', () => {
  it('队首恢复 queued 并保留，且不推 queue_item_failed', async () => {
    // info 首次派发（运行中）只入队不出队
    (isIdeChatRunning as jest.Mock).mockReturnValue(true);
    await chatRpc(
      makeChatProps('queue:enqueue', [{ threadId, text: '保留消息-CHAT-IN-FLIGHT' }]),
    );
    expect(await listQueue(threadId)).toHaveLength(1);

    // info 齐活判定放行（false）、真正派发时被占用（true）→ chat-in-flight
    const sequence = [false, true];
    let index = 0;
    (isIdeChatRunning as jest.Mock).mockImplementation(() => sequence[index++] ?? true);
    const resumed = (await chatRpc(makeChatProps('queue:resume', [{ threadId }]))) as unknown as {
      ok: boolean;
    };
    expect(resumed.ok).toBe(true);

    const queue = await listQueue(threadId);
    expect(queue).toHaveLength(1);
    expect(queue[0].text).toContain('CHAT-IN-FLIGHT');
    expect(queue[0].status).toBe('queued');

    const failedEvents = (pushIdeChatEvent as jest.Mock).mock.calls
      .map((call) => call[1] as { type?: string })
      .filter((event) => event?.type === 'queue_item_failed');
    expect(failedEvents).toHaveLength(0);

    // info 放行延迟重试定时器后收尾（避免残留 handles）
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
});

describe('onSettled failed 非用户中止保留队列', () => {
  it('失败轮不清空队列，恢复空闲后队列项仍可派发落地', async () => {
    // info 先发起一轮以捕获其 onSettled 回调
    (isIdeChatRunning as jest.Mock).mockReturnValue(false);
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '首轮' }]));
    const turnOptions = (runIdeChatTurn as jest.Mock).mock.calls.at(-1)?.[0] as
      | { onSettled?: (outcome: string, text: string) => void }
      | undefined;
    expect(turnOptions?.onSettled).toBeDefined();

    // info 轮次运行中入队续聊消息
    (isIdeChatRunning as jest.Mock).mockReturnValue(true);
    await chatRpc(
      makeChatProps('queue:enqueue', [{ threadId, text: '失败后保留-QUEUE-KEPT' }]),
    );
    expect(await listQueue(threadId)).toHaveLength(1);

    // info 非用户主动中止的失败轮结算
    turnOptions?.onSettled?.('failed', 'provider failed');
    // info 旧行为会同步 flush 清空队列；新行为必须保留
    const afterFailed = await listQueue(threadId);
    expect(afterFailed).toHaveLength(1);
    expect(afterFailed[0].text).toContain('QUEUE-KEPT');

    // info 线程恢复空闲后，延迟出队把保留项派发落地（用户消息可见）
    const dispatchCallBefore = (runIdeChatTurn as jest.Mock).mock.calls.length;
    (isIdeChatRunning as jest.Mock).mockReturnValue(false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const messages = readSnapshot().messages[threadId] ?? [];
    const landed = messages.some(
      (message) =>
        message.role === 'user' && String(message.content).includes('QUEUE-KEPT'),
    );
    const dispatchedAgain =
      (runIdeChatTurn as jest.Mock).mock.calls.length > dispatchCallBefore;
    expect(landed || dispatchedAgain).toBe(true);
  });
});

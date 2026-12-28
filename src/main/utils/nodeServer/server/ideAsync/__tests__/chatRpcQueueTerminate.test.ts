/**
 * 队列「终止并发送」幂等语义测试：
 * - 队首已处于 dispatching（渲染层尚未收到状态更新时的竞态点击）时不再报 no-head；
 * - 队列已被排空（刚由 planDrain 成功派发）时同样返回幂等成功，避免误报「队列操作未生效」。
 */
import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

// info 隔离 osa-server 进程守护链（会拉起 Electron 主进程依赖），队列测试不触碰工作区绑定
jest.mock('../../../../osa/serverHost/osaServerHost', () => ({
  osaServerPort: jest.fn(() => null),
}));

// info 隔离知识回写队列（其 JobStore 依赖与测试 Node 版本不匹配的原生 sqlite 模块）
jest.mock('../../../../aiRuntime/ide/knowledge/knowledgeWritebackService', () => ({
  enqueueTurnWriteback: jest.fn(),
  initKnowledgeWritebackWorker: jest.fn(),
}));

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
import { isIdeChatRunning } from '../../../../aiRuntime/ide/chat/ideChatService';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args } } } as unknown as ChatProps;
}

let threadId = '';

beforeEach(async () => {
  clearIdeChatStore();
  jest.clearAllMocks();
  (isIdeChatRunning as jest.Mock).mockReturnValue(true);
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
  threadId = created.id;
});

describe('queue:terminateAndSendHead 幂等成功', () => {
  it('队首已 dispatching 时返回 ok:true 且不重复中止/派发', async () => {
    const enqueued = (await chatRpc(
      makeChatProps('queue:enqueue', [{ threadId, text: '排队消息' }]),
    )) as unknown as { ok: boolean };
    expect(enqueued.ok).toBe(true);
    // info 模拟主进程已置盾出队、渲染层仍展示旧队列状态的竞态窗口
    const snapshot = readSnapshot();
    snapshot.pendingQueues[threadId][0].status = 'dispatching';

    const result = (await chatRpc(
      makeChatProps('queue:terminateAndSendHead', [{ threadId }]),
    )) as unknown as { ok: boolean; queue: Array<{ status: string }> };
    expect(result.ok).toBe(true);
    expect(result.queue[0].status).toBe('dispatching');
  });

  it('队列已空（刚派发完成）时返回 ok:true 而非 no-head 报错', async () => {
    const snapshot = readSnapshot();
    snapshot.pendingQueues[threadId] = [];

    const result = (await chatRpc(
      makeChatProps('queue:terminateAndSendHead', [{ threadId }]),
    )) as unknown as { ok: boolean; error?: string; queue: unknown[] };
    expect(result.ok).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.queue).toEqual([]);
  });
});

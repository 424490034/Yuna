/**
 * 终端 ACP 队列与并发守卫测试：队列出队走 ACP、终止并发送、/compact、/rewind、
 * chat:editResend 在 ACP 回合期间被拦截，线程删除联动关闭 ACP 会话。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

jest.mock('../../ai/codeCliAcp', () => ({
  addAcpEventTap: jest.fn(() => () => undefined),
  acpEnsureTerminalSession: jest.fn(async () => undefined),
  // info 回合悬挂：模拟真实长回合，避免终态兜底提前释放占用
  acpPromptTerminal: jest.fn(() => new Promise<void>(() => undefined)),
  acpStopTerminal: jest.fn(),
  acpCloseTerminal: jest.fn(async () => undefined),
  acpAnswerTerminalPermission: jest.fn(() => true),
  markTerminalRoutedThread: jest.fn(),
}));

import { CodeCli } from '../../../../../../shared/types/codeCli';
import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import {
  compactHistoryForModelSend,
  isIdeChatRunning,
  runIdeChatTurn,
} from '../../../../aiRuntime/ide/chat/ideChatService';
import {
  acpCloseTerminal,
  acpEnsureTerminalSession,
  acpPromptTerminal,
  acpStopTerminal,
} from '../../ai/codeCliAcp';
import { clearTerminalAcpTurn, isTerminalAcpTurnActive } from '../terminalAcpRouting';

type ChatProps = Parameters<typeof chatRpc>[0];
/** chatRpc 入参构造（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args } } } as unknown as ChatProps;
}

/** 终端 claude 信封 */
const TERMINAL_CLAUDE = { featureType: 'terminal', featureContext: { mode: 'claude' } } as const;

/** 取线程最新一条消息内容（命令结果断言源） */
function lastMessageContent(threadId: string): string {
  return readSnapshot().messages[threadId]?.at(-1)?.content ?? '';
}

let threadId = '';

/** 发起终端 ACP 回合（active 同步置位，握手异步收敛） */
async function startAcpTurn(): Promise<void> {
  await chatRpc(makeChatProps('chat:send', [{ threadId, text: '首问', ...TERMINAL_CLAUDE }]));
  await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(async () => {
  clearIdeChatStore();
  jest.clearAllMocks();
  (isIdeChatRunning as jest.Mock).mockReturnValue(false);
  (acpEnsureTerminalSession as jest.Mock).mockResolvedValue(undefined);
  (acpPromptTerminal as jest.Mock).mockReturnValue(new Promise<void>(() => undefined));
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
  threadId = created.id;
});

afterEach(() => {
  clearTerminalAcpTurn(threadId);
});

describe('队列 → ACP', () => {
  it('排队中的终端 claude 消息出队后走 ACP（不回落 ide 轮次）', async () => {
    (isIdeChatRunning as jest.Mock).mockReturnValue(true);
    const enqueued = (await chatRpc(
      makeChatProps('queue:enqueue', [{ threadId, text: '排队消息', ...TERMINAL_CLAUDE }]),
    )) as unknown as { ok: boolean };
    expect(enqueued.ok).toBe(true);
    expect(acpEnsureTerminalSession).not.toHaveBeenCalled();

    (isIdeChatRunning as jest.Mock).mockReturnValue(false);
    await chatRpc(makeChatProps('queue:resume', [{ threadId }]));
    await new Promise((resolve) => setImmediate(resolve));

    expect(runIdeChatTurn).not.toHaveBeenCalled();
    expect(acpEnsureTerminalSession).toHaveBeenCalledWith(threadId, CodeCli.CLAUDE_CODE, undefined);
    expect(acpPromptTerminal).toHaveBeenCalledWith(threadId, '排队消息');
    expect(readSnapshot().messages[threadId]?.at(-1)?.content).toBe('排队消息');
  });

  it('ACP 回合中「终止并发送队首」停止 ACP 并继续（不返回 blocked）', async () => {
    await startAcpTurn();
    await chatRpc(makeChatProps('queue:enqueue', [{ threadId, text: '排队消息' }]));
    const result = (await chatRpc(
      makeChatProps('queue:terminateAndSendHead', [{ threadId }]),
    )) as unknown as { ok: boolean; error?: string };

    expect(result).toMatchObject({ ok: true });
    expect(acpStopTerminal).toHaveBeenCalledWith(threadId);
  });
});

describe('ACP 回合中的并发写入口守卫', () => {
  it('/compact 消息不足时回显 no-messages 且不打断 ACP', async () => {
    await startAcpTurn();
    (isIdeChatRunning as jest.Mock).mockReturnValue(false);
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/compact' }]));
    await new Promise((resolve) => setImmediate(resolve));

    expect(lastMessageContent(threadId)).toContain('消息太少');
    expect(isTerminalAcpTurnActive(threadId)).toBe(true);
    // info 压缩 LLM 未被调用（消息不足前置门禁命中）
    expect(compactHistoryForModelSend).not.toHaveBeenCalled();
  });

  it('/rewind 被拦截（返回 chat-in-flight）', async () => {
    await startAcpTurn();
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '/rewind 1' }]));
    await new Promise((resolve) => setImmediate(resolve));

    expect(lastMessageContent(threadId)).toContain('chat-in-flight');
    expect(isTerminalAcpTurnActive(threadId)).toBe(true);
  });

  it('chat:editResend 被拦截（历史不被截断）', async () => {
    await startAcpTurn();
    const before = readSnapshot().messages[threadId]?.length ?? 0;
    const result = await chatRpc(
      makeChatProps('chat:editResend', [{ threadId, visibleIndex: 0, text: '改写' }]),
    );

    expect(result).toMatchObject({ ok: false, error: 'chat-in-flight' });
    expect(readSnapshot().messages[threadId]?.length).toBe(before);
  });
});

describe('线程删除联动关闭 ACP 会话', () => {
  it('删除线程关闭 ACP 会话并释放回合占用', async () => {
    await startAcpTurn();
    await chatRpc(makeChatProps('threads:delete', [threadId]));
    await new Promise((resolve) => setImmediate(resolve));

    expect(acpCloseTerminal).toHaveBeenCalledWith(threadId);
    expect(isTerminalAcpTurnActive(threadId)).toBe(false);
  });
});

/**
 * 信封旁路补齐集成测试（queue:enqueue → 出队重建）。
 *
 * 覆盖：入队即持久化信封字段、出队派发透传、非法信封拒绝入队、
 * 无信封保持 app 缺省，以及持久化记录读回（重启恢复路径）。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

// info ACP 层替身：terminal+claude 出队改走 ACP（回合悬挂模拟真实长回合）
jest.mock('../../ai/codeCliAcp', () => ({
  addAcpEventTap: jest.fn(() => () => undefined),
  acpEnsureTerminalSession: jest.fn(async () => undefined),
  acpPromptTerminal: jest.fn(() => new Promise<void>(() => undefined)),
  acpStopTerminal: jest.fn(),
  acpCloseTerminal: jest.fn(async () => undefined),
  acpAnswerTerminalPermission: jest.fn(() => true),
  markTerminalRoutedThread: jest.fn(),
}));

import { CodeCli } from '../../../../../../shared/types/codeCli';
import chatRpc, { clearIdeChatStore } from '../chatRpc';
import {
  runIdeChatTurn,
  isIdeChatRunning,
} from '../../../../aiRuntime/ide/chat/ideChatService';
import { acpEnsureTerminalSession, acpPromptTerminal } from '../../ai/codeCliAcp';
import { clearTerminalAcpTurn } from '../terminalAcpRouting';
import { readFeatureEnvelopeFields } from '../featureRouting';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 信封承载断言形状（轮次选项 / 队列项同形） */
interface EnvelopeCarrier {
  featureType?: string;
  featureContext?: {
    mode?: string;
    terminalSnapshot?: string;
    cwd?: string;
    terminalTitle?: string;
    sessionKey?: string;
  };
}

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[], winId = ''): ChatProps {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as ChatProps;
}

/** 终端信封（含寻址字段，验证跨队列保真） */
const TERMINAL_ENVELOPE = {
  featureType: 'terminal',
  featureContext: {
    mode: 'claude',
    terminalSnapshot: '$ pnpm jest',
    cwd: 'd:/repo',
    terminalTitle: 'build',
    sessionKey: 'sess-9',
  },
} as const;

let threadId = '';

beforeEach(async () => {
  clearIdeChatStore();
  jest.clearAllMocks();
  // info 缺省非运行态（clearAllMocks 保留 impl，显式复位防跨用例泄漏）
  (isIdeChatRunning as jest.Mock).mockReturnValue(false);
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as {
    id: string;
  };
  threadId = created.id;
});

describe('queue:enqueue → 出队信封保真', () => {
  it('入队持久化信封字段并在出队派发时透传', async () => {
    (isIdeChatRunning as jest.Mock).mockReturnValue(true);
    const enqueued = (await chatRpc(
      makeChatProps('queue:enqueue', [{ threadId, text: '排队消息', ...TERMINAL_ENVELOPE }]),
    )) as unknown as { ok: boolean; queue: EnvelopeCarrier[] };

    expect(enqueued.ok).toBe(true);
    expect(enqueued.queue[0].featureType).toBe('terminal');
    expect(enqueued.queue[0].featureContext).toEqual(TERMINAL_ENVELOPE.featureContext);
    expect(runIdeChatTurn).not.toHaveBeenCalled();

    (isIdeChatRunning as jest.Mock).mockReturnValue(false);
    await chatRpc(makeChatProps('queue:resume', [{ threadId }]));
    await new Promise((resolve) => setImmediate(resolve));

    // info terminal+claude 出队走 ACP：信封 cwd 透传，正文进入 ACP prompt，不派发 ide 轮次
    expect(runIdeChatTurn).not.toHaveBeenCalled();
    expect(acpEnsureTerminalSession).toHaveBeenCalledWith(threadId, CodeCli.CLAUDE_CODE, 'd:/repo');
    expect(acpPromptTerminal).toHaveBeenCalledWith(threadId, '排队消息');
    clearTerminalAcpTurn(threadId);
  });

  it('非法信封拒绝入队且队列保持为空', async () => {
    const result = (await chatRpc(
      makeChatProps('queue:enqueue', [
        { threadId, text: '排队消息', featureType: 'browser', featureContext: { mode: 'acp' } },
      ]),
    )) as unknown as { ok: boolean; error?: string };

    expect(result).toMatchObject({
      ok: false,
      error: 'invalid-feature-envelope:invalid_context',
    });
    const listed = (await chatRpc(makeChatProps('queue:list', [threadId]))) as unknown as {
      queue: EnvelopeCarrier[];
    };
    expect(listed.queue).toHaveLength(0);
  });

  it('无信封入队保持 app 缺省（不落冗余字段）', async () => {
    (isIdeChatRunning as jest.Mock).mockReturnValue(true);
    const enqueued = (await chatRpc(
      makeChatProps('queue:enqueue', [{ threadId, text: '排队消息' }]),
    )) as unknown as { queue: EnvelopeCarrier[] };

    expect(enqueued.queue[0].featureType).toBeUndefined();
    expect(enqueued.queue[0].featureContext).toBeUndefined();
  });
});

describe('持久化队列项信封读回', () => {
  it('从队列项记录读回信封字段，非法/缺省记录返回空对象', () => {
    expect(
      readFeatureEnvelopeFields({
        id: 'q1',
        text: '排队消息',
        status: 'queued',
        ...TERMINAL_ENVELOPE,
      }),
    ).toEqual(TERMINAL_ENVELOPE);
    expect(readFeatureEnvelopeFields({ id: 'q1', text: '无信封' })).toEqual({});
    expect(readFeatureEnvelopeFields({ featureType: 'edge' })).toEqual({});
    expect(readFeatureEnvelopeFields(null)).toEqual({});
  });
});

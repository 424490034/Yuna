/**
 * ChannelTurnEventBridge 单测：增量累计、完成/错误/超时收敛、自动拒绝交互门、
 * 子代理增量忽略与批量出站。
 */

import { ChannelAdapter } from '../types';
import type {
  ChannelConfig,
  ChannelHealth,
  ChannelSendResult,
  InboundMessage,
  OutboundContent,
  OutboundMessage,
  StreamChunk,
} from '../types';
import { TELEGRAM_CAPABILITY } from '../types';
import {
  CHANNEL_TURN_EMPTY_TEXT,
  CHANNEL_TURN_ERROR_TEXT,
  CHANNEL_TURN_TIMEOUT_TEXT,
  ChannelTurnEventBridge,
  type ChannelTurnBridgeDeps,
} from '../ChannelTurnEventBridge';
import {
  buildInteractionRelayRequest,
  createChannelInteractionRelay,
} from '../channelTurnBridgeCore';
import { parseAskForm } from '../../../../../../shared/ide/askForm/parse';

/** 测试适配器 */
class FakeAdapter extends ChannelAdapter {
  /** 渠道类型 */
  readonly channelType: string = 'telegram';
  /** 渠道能力 */
  readonly capabilities = TELEGRAM_CAPABILITY;

  /** 启动 */
  async start(_config: ChannelConfig): Promise<void> {
    return undefined;
  }

  /** 停止 */
  async stop(): Promise<void> {
    return undefined;
  }

  /** 解析入站 */
  async parseInbound(_raw: unknown): Promise<InboundMessage | null> {
    return null;
  }

  /** 发送 */
  async send(_message: OutboundMessage): Promise<ChannelSendResult> {
    return {
      externalMessageId: 'ext-1',
      internalMessageId: 'int-1',
      sentAt: 1,
    };
  }

  /** 更新 */
  async update(
    _internalMessageId: string,
    _content: OutboundContent,
  ): Promise<void> {
    return undefined;
  }

  /** 健康检查 */
  async healthCheck(): Promise<ChannelHealth> {
    return { healthy: true, lastHeartbeatAt: 1 };
  }
}

/** OneBot 测试适配器（覆盖渠道类型与转发入口） */
class OneBotFakeAdapter extends FakeAdapter {
  /** 渠道类型 */
  readonly channelType = 'onebot';
  /** 交互转发替身 */
  readonly relayApprovalInteraction = jest.fn(async (_request: unknown) => true);
}

/** 测试环境 */
interface TestEnv {
  /** 事件桥 */
  bridge: ChannelTurnEventBridge;
  /** 触发线程事件 */
  emit: (payload: unknown) => void;
  /** 批量出站记录 */
  collectAndSend: jest.Mock;
  /** RPC 记录 */
  runChatRpcAction: jest.Mock;
  /** 取消订阅记录 */
  unsubscribe: jest.Mock;
}

/** 构造测试环境（可覆盖指定依赖） */
function makeEnv(
  timeoutMs = 1000,
  overrides: Partial<ChannelTurnBridgeDeps> = {},
): TestEnv {
  const adapter = new FakeAdapter();
  const collectAndSend = jest.fn(
    async (
      _chunks: StreamChunk[],
      _adapter: ChannelAdapter,
      _chatId: string,
    ) => undefined,
  );
  const runChatRpcAction = jest.fn(
    async (_action: string, _args: unknown[], _yunaWinId: string) => ({
      ok: true,
    }),
  );
  const unsubscribe = jest.fn();
  let sink: ((payload: unknown) => void) | null = null;
  const deps: ChannelTurnBridgeDeps = {
    subscribe: (_threadId, handler) => {
      sink = handler;
      return unsubscribe;
    },
    collectAndSend,
    runChatRpcAction,
    scheduleTick: (fn) => {
      setTimeout(fn, 0);
    },
    scheduleTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
    },
    ...overrides,
  };
  const bridge = new ChannelTurnEventBridge({
    threadId: 'thread-1',
    yunaWinId: 'channel-win:telegram:acc-1',
    externalChatId: 'chat-1',
    adapter,
    timeoutMs,
    deps,
  });
  return {
    bridge,
    emit: (payload) => {
      if (sink) {
        sink(payload);
      }
    },
    collectAndSend,
    runChatRpcAction,
    unsubscribe,
  };
}

/** 取首次出站文本 */
function firstOutboundText(collectAndSend: jest.Mock): string {
  const chunks = collectAndSend.mock.calls[0][0] as StreamChunk[];
  return chunks
    .filter((chunk) => chunk.type === 'text-delta')
    .map((chunk) => chunk.textDelta ?? '')
    .join('');
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ChannelTurnEventBridge 正文累计', () => {
  it('delta 累计后 done 触发单次批量出站', async () => {
    const env = makeEnv();
    env.emit({ type: 'delta', threadId: 'thread-1', text: '你好' });
    env.emit({ type: 'delta', threadId: 'thread-1', text: '世界' });
    env.emit({ type: 'done', threadId: 'thread-1', text: '你好世界' });

    const result = await env.bridge.completion;

    expect(result.ok).toBe(true);
    expect(result.text).toBe('你好世界');
    expect(env.collectAndSend).toHaveBeenCalledTimes(1);
    expect(firstOutboundText(env.collectAndSend)).toBe('你好世界');
    expect(env.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('忽略子代理增量', async () => {
    const env = makeEnv();
    env.emit({
      type: 'delta',
      threadId: 'thread-1',
      text: '子任务输出',
      agentId: 'ta-1',
    });
    env.emit({
      type: 'delta',
      threadId: 'thread-1',
      text: '后台输出',
      parentToolCallId: 'tc-1',
    });
    env.emit({ type: 'done', threadId: 'thread-1' });

    const result = await env.bridge.completion;

    expect(result.text).toBe(CHANNEL_TURN_EMPTY_TEXT);
    expect(firstOutboundText(env.collectAndSend)).toBe(CHANNEL_TURN_EMPTY_TEXT);
  });

  it('空正文 done 使用空兜底文案', async () => {
    const env = makeEnv();
    env.emit({ type: 'done', threadId: 'thread-1', text: '' });

    const result = await env.bridge.completion;

    expect(result.text).toBe(CHANNEL_TURN_EMPTY_TEXT);
  });

  it('重复 done 只出站一次', async () => {
    const env = makeEnv();
    env.emit({ type: 'delta', threadId: 'thread-1', text: '正文' });
    env.emit({ type: 'done', threadId: 'thread-1' });
    await env.bridge.completion;
    env.emit({ type: 'done', threadId: 'thread-1' });

    expect(env.collectAndSend).toHaveBeenCalledTimes(1);
  });
});

describe('ChannelTurnEventBridge 错误与超时', () => {
  it('error 记录后延迟收敛并使用错误兜底', async () => {
    const env = makeEnv();
    env.emit({ type: 'error', threadId: 'thread-1', message: '模型失败' });

    await jest.advanceTimersByTimeAsync(0);
    const result = await env.bridge.completion;

    expect(result.ok).toBe(false);
    expect(result.error).toBe('模型失败');
    expect(result.text).toBe(CHANNEL_TURN_ERROR_TEXT);
    expect(env.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('超时清理订阅并发送超时兜底', async () => {
    const env = makeEnv(500);
    jest.advanceTimersByTime(500);

    const result = await env.bridge.completion;

    expect(result.timedOut).toBe(true);
    expect(result.text).toBe(CHANNEL_TURN_TIMEOUT_TEXT);
    expect(env.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('派发失败走错误兜底', async () => {
    const env = makeEnv();
    env.bridge.fail('派发失败');

    const result = await env.bridge.completion;

    expect(result.ok).toBe(false);
    expect(result.error).toBe('派发失败');
    expect(result.text).toBe(CHANNEL_TURN_ERROR_TEXT);
  });
});

describe('ChannelTurnEventBridge 自动拒绝交互门', () => {
  it('延迟一 tick 自动拒绝审批、用户输入与计划提问', async () => {
    const env = makeEnv();
    env.emit({
      type: 'tool_approval_request',
      threadId: 'thread-1',
      approvalId: 'ap-1',
    });
    env.emit({
      type: 'user_input_request',
      threadId: 'thread-1',
      request: { requestId: 'ui-1' },
    });
    env.emit({
      type: 'plan_question_request',
      threadId: 'thread-1',
      requestId: 'pq-1',
    });

    expect(env.runChatRpcAction).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(0);

    expect(env.runChatRpcAction).toHaveBeenCalledWith(
      'agent:toolApprovalRespond',
      [{ approvalId: 'ap-1', approved: false }],
      'channel-win:telegram:acc-1',
    );
    expect(env.runChatRpcAction).toHaveBeenCalledWith(
      'agent:userInputRespond',
      [{ requestId: 'ui-1', aborted: true }],
      'channel-win:telegram:acc-1',
    );
    expect(env.runChatRpcAction).toHaveBeenCalledWith(
      'plan:toolQuestionRespond',
      [{ requestId: 'pq-1', answerText: '', skipped: true }],
      'channel-win:telegram:acc-1',
    );
  });

  it('relay 接管时不自动拒绝并携带提取载荷', async () => {
    const relayInteraction = jest.fn(async () => true);
    const env = makeEnv(1000, { relayInteraction });
    env.emit({
      type: 'tool_approval_request',
      threadId: 'thread-1',
      approvalId: 'ap-1',
      toolName: 'bash',
      detail: 'rm -rf build',
    });

    await jest.advanceTimersByTimeAsync(0);

    expect(relayInteraction).toHaveBeenCalledWith(
      {
        type: 'tool_approval',
        chatId: 'chat-1',
        approvalId: 'ap-1',
        toolName: 'bash',
        summary: 'rm -rf build',
      },
      expect.anything(),
    );
    expect(env.runChatRpcAction).not.toHaveBeenCalled();
  });

  it('relay 未接管时仍自动拒绝', async () => {
    const relayInteraction = jest.fn(async () => false);
    const env = makeEnv(1000, { relayInteraction });
    env.emit({
      type: 'plan_question_request',
      threadId: 'thread-1',
      requestId: 'pq-1',
    });

    await jest.advanceTimersByTimeAsync(0);

    expect(env.runChatRpcAction).toHaveBeenCalledWith(
      'plan:toolQuestionRespond',
      [{ requestId: 'pq-1', answerText: '', skipped: true }],
      'channel-win:telegram:acc-1',
    );
  });

  it('hold 门策略：门事件既不转发也不拒绝，保持挂起', async () => {
    const relayInteraction = jest.fn(async () => false);
    const adapter = new FakeAdapter();
    const runChatRpcAction = jest.fn(async () => ({ ok: true }));
    const unsubscribe = jest.fn();
    let sink: ((payload: unknown) => void) | null = null;
    const deps: ChannelTurnBridgeDeps = {
      subscribe: (_threadId, handler) => {
        sink = handler;
        return unsubscribe;
      },
      collectAndSend: jest.fn(async () => undefined),
      runChatRpcAction,
      scheduleTick: (fn) => {
        setTimeout(fn, 0);
      },
      scheduleTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
      relayInteraction,
    };
    const bridge = new ChannelTurnEventBridge({
      threadId: 'thread-1',
      yunaWinId: 'superagent-worker',
      externalChatId: 'ticket-1',
      adapter,
      timeoutMs: 1000,
      gatePolicy: 'hold',
      deps,
    });
    const emit = (payload: unknown) => {
      if (sink) {
        sink(payload);
      }
    };
    emit({
      type: 'tool_approval_request',
      threadId: 'thread-1',
      approvalId: 'ap-1',
      toolName: 'bash',
      detail: 'rm -rf build',
    });
    emit({
      type: 'user_input_request',
      threadId: 'thread-1',
      request: { requestId: 'ui-1' },
    });
    emit({
      type: 'plan_question_request',
      threadId: 'thread-1',
      requestId: 'pq-1',
    });
    await jest.advanceTimersByTimeAsync(0);

    expect(relayInteraction).not.toHaveBeenCalled();
    expect(runChatRpcAction).not.toHaveBeenCalled();
    // info 门挂起不结算本轮：桥仍能按 done 正常收敛
    emit({ type: 'done', threadId: 'thread-1' });
    const result = await bridge.completion;
    expect(result.ok).toBe(true);
  });
});

describe('交互载荷提取与默认 relay', () => {
  it('审批与嵌套提问字段提取', () => {
    expect(
      buildInteractionRelayRequest({
        record: {
          approvalId: 'ap-1',
          toolName: 'bash',
          detail: 'rm -rf build',
        },
        type: 'tool_approval_request',
        chatId: 'chat-1',
      }),
    ).toEqual({
      type: 'tool_approval',
      chatId: 'chat-1',
      approvalId: 'ap-1',
      toolName: 'bash',
      summary: 'rm -rf build',
    });

    expect(
      buildInteractionRelayRequest({
        record: {
          request: {
            requestId: 'ui-1',
            form: parseAskForm(
              '<form><p>选择环境</p><label><input type="radio" name="q1" value="dev"> 开发</label><label><input type="radio" name="q1" value="prod"> 生产</label></form>',
            ),
          },
        },
        type: 'user_input_request',
        chatId: 'chat-1',
      }),
    ).toEqual({
      type: 'user_input',
      chatId: 'chat-1',
      requestId: 'ui-1',
      question: '选择环境',
      questionId: 'q1',
      options: [
        { label: '开发', value: 'dev' },
        { label: '生产', value: 'prod' },
      ],
    });
  });

  it('默认 relay 仅转发 onebot 渠道', async () => {
    const relay = createChannelInteractionRelay();
    const request = { type: 'tool_approval' as const, chatId: 'chat-1' };
    const telegram = new FakeAdapter();
    await expect(relay(request, telegram)).resolves.toBe(false);

    const onebot = new OneBotFakeAdapter();
    await expect(relay(request, onebot)).resolves.toBe(true);
    expect(onebot.relayApprovalInteraction).toHaveBeenCalledWith(request);
  });
});

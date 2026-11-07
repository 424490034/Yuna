/**
 * 渠道无头管道单测：策略透传、自动续跑抑制、modelText 可见/模型分流、
 * runChatRpcAction 无窗口可用。
 */

import './helpers/messagePortPolyfill';
// info mock 必须在 chatRpc 之前引入
import './helpers/chatRpcMockEnv';

import {
  clearIdeChatStore,
  readChatSnapshotReadonly,
  runChatRpcAction,
} from '../chatRpc';
import { setHeadlessTurnPolicy } from '../headlessTurnPolicy';
import {
  isIdeChatRunning,
  readAutoContinuationSettings,
  runIdeChatTurn,
} from '../../../../aiRuntime/ide/chat/ideChatService';
import { stringifyAgentAssistantPayload } from '../../../../aiRuntime/ide/chat/structuredAssistantCore';
import type { TurnCompletionSignal } from '../../../../aiRuntime/ide/chat/continuationCore';

/** 无头轮次入参（仅保留本单测消费的字段） */
interface TurnOptionsProbe {
  headlessToolGate?: (toolName: string, input: unknown) => unknown;
  systemPromptOverride?: string;
  modelId?: string;
  history?: Array<{ role: string; content: string; modelContent?: string }>;
  onFinish?: (structuredContent: string, flattenedText: string) => void;
  onSettled?: (
    outcome: 'completed' | 'failed' | 'aborted',
    finalText: string,
    signal?: TurnCompletionSignal,
  ) => void;
}

/** 构造合法结构化 assistant 回包（决定 onFinish 是否落库） */
function buildStructuredReply(): string {
  return stringifyAgentAssistantPayload({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'text', text: '好的' }],
  });
}

/** 读取最近一次 runIdeChatTurn 入参 */
function lastTurnOptions(): TurnOptionsProbe {
  const call = (runIdeChatTurn as jest.Mock).mock.calls.at(-1);
  return (call?.[0] ?? {}) as TurnOptionsProbe;
}

/** 新建测试线程 */
async function createThread(): Promise<string> {
  const created = (await runChatRpcAction('threads:create', [], 'win-headless')) as {
    ok: boolean;
    id?: string;
  };
  if (!created.id) {
    throw new Error('threads:create failed');
  }
  return created.id;
}

/** 完成一轮：落库 assistant 后触发 completed 结算 */
function settleCompletedTurn(options: TurnOptionsProbe): void {
  options.onFinish?.(buildStructuredReply(), '好的');
  options.onSettled?.('completed', '好的', {
    outcome: 'completed',
    hadToolCalls: false,
    assistantText: '',
  });
}

beforeEach(() => {
  clearIdeChatStore();
  jest.clearAllMocks();
  (isIdeChatRunning as jest.Mock).mockReturnValue(false);
  (readAutoContinuationSettings as jest.Mock).mockReturnValue({
    enabled: false,
    maxRounds: 0,
  });
});

describe('chat:send 无头策略', () => {
  it('线程策略中的工具门与系统提示覆盖透传到轮次', async () => {
    const threadId = await createThread();
    const gate = jest.fn(() => ({ proceed: false, rejectionMessage: '拒绝' }));
    setHeadlessTurnPolicy(threadId, {
      headlessToolGate: gate,
      systemPromptOverride: '渠道专用系统提示',
      suppressAutoContinuation: true,
    });

    const resp = await runChatRpcAction(
      'chat:send',
      [{ threadId, text: '你好' }],
      'win-headless',
    );

    expect(resp.ok).toBe(true);
    const options = lastTurnOptions();
    expect(options.headlessToolGate).toBe(gate);
    expect(options.systemPromptOverride).toBe('渠道专用系统提示');
  });

  it('suppressAutoContinuation 跳过自动续跑', async () => {
    const threadId = await createThread();
    setHeadlessTurnPolicy(threadId, { suppressAutoContinuation: true });
    await runChatRpcAction('chat:send', [{ threadId, text: '你好' }], 'win-headless');
    const options = lastTurnOptions();

    (readAutoContinuationSettings as jest.Mock).mockReturnValue({
      enabled: true,
      maxRounds: 3,
    });
    const callsBefore = (runIdeChatTurn as jest.Mock).mock.calls.length;
    settleCompletedTurn(options);
    await Promise.resolve();

    expect((runIdeChatTurn as jest.Mock).mock.calls.length).toBe(callsBefore);
  });

  it('未抑制时自动续跑仍会派发后续轮（对照）', async () => {
    const threadId = await createThread();
    await runChatRpcAction('chat:send', [{ threadId, text: '你好' }], 'win-headless');
    const options = lastTurnOptions();

    (readAutoContinuationSettings as jest.Mock).mockReturnValue({
      enabled: true,
      maxRounds: 3,
    });
    const callsBefore = (runIdeChatTurn as jest.Mock).mock.calls.length;
    settleCompletedTurn(options);
    await Promise.resolve();

    expect((runIdeChatTurn as jest.Mock).mock.calls.length).toBeGreaterThan(callsBefore);
  });
});

describe('chat:send 模型继承', () => {
  it('未显式传模型时继承线程级模型覆盖', async () => {
    const threadId = await createThread();
    await runChatRpcAction('threads:setModelId', [threadId, 'thread-model-a'], 'win-headless');
    await runChatRpcAction('chat:send', [{ threadId, text: '你好' }], 'win-headless');
    expect(lastTurnOptions().modelId).toBe('thread-model-a');
  });

  it('显式入参模型优先于线程级覆盖', async () => {
    const threadId = await createThread();
    await runChatRpcAction('threads:setModelId', [threadId, 'thread-model-a'], 'win-headless');
    await runChatRpcAction(
      'chat:send',
      [{ threadId, text: '你好', modelId: 'explicit-model' }],
      'win-headless',
    );
    expect(lastTurnOptions().modelId).toBe('explicit-model');
  });

  it('自动续跑轮继承线程级模型覆盖，不回落全局默认', async () => {
    const threadId = await createThread();
    await runChatRpcAction('threads:setModelId', [threadId, 'thread-model-a'], 'win-headless');
    await runChatRpcAction('chat:send', [{ threadId, text: '你好' }], 'win-headless');
    const options = lastTurnOptions();
    (readAutoContinuationSettings as jest.Mock).mockReturnValue({
      enabled: true,
      maxRounds: 3,
    });
    settleCompletedTurn(options);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(lastTurnOptions().modelId).toBe('thread-model-a');
  });
});

describe('chat:send modelText', () => {
  it('可见文本落库与模型输入分流，且后续轮次按 modelContent 回放', async () => {
    const threadId = await createThread();
    await runChatRpcAction(
      'chat:send',
      [{ threadId, text: '可见文本', modelText: '模型专用文本' }],
      'win-headless',
    );

    const firstHistory = lastTurnOptions().history ?? [];
    const firstUser = [...firstHistory].reverse().find((item) => item.role === 'user');
    expect(firstUser?.content).toBe('模型专用文本');

    const storedUsers = (readChatSnapshotReadonly().messages[threadId] ?? []).filter(
      (message) => message.role === 'user',
    );
    expect(storedUsers.at(-1)?.content).toBe('可见文本');

    await runChatRpcAction(
      'chat:send',
      [{ threadId, text: '第二轮' }],
      'win-headless',
    );
    const secondHistory = lastTurnOptions().history ?? [];
    const replayedUser = secondHistory.find(
      (item) => item.role === 'user' && item.content === '可见文本',
    );
    expect(replayedUser?.modelContent).toBe('模型专用文本');
  });
});

describe('runChatRpcAction', () => {
  it('无窗口也可执行 action 分发', async () => {
    await expect(runChatRpcAction('threads:getPlan', [], 'win-not-exists')).resolves.toEqual({
      ok: false,
      error: 'invalid-thread-id',
    });
  });
});

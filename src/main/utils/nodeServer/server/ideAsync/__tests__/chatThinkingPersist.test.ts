/**
 * thinking 落库接线集成测试：chat:send 派发轮次的 onFinish / onPersistPartial
 * 必须把结构化载荷中的 reasoning 写入持久化消息 thinking 字段。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore, readChatSnapshotReadonly } from '../chatRpc';
import { isIdeChatRunning, runIdeChatTurn } from '../../../../aiRuntime/ide/chat/ideChatService';
import { stringifyAgentAssistantPayload } from '../../../../aiRuntime/ide/chat/structuredAssistantCore';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 轮次回调最小形状（只覆盖落库接线断言所需字段） */
interface TurnPersistCallbacks {
  onFinish?: (structuredContent: string, flattenedText: string) => void;
  onPersistPartial?: (
    structuredContent: string,
    flattenedText: string,
    status: 'failed' | 'aborted',
  ) => void;
}

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return {
    requestBody: { body: { action, args } },
  } as unknown as ChatProps;
}

/** 取最近一次轮次派发回调 */
function lastTurnCallbacks(): TurnPersistCallbacks {
  const call = (runIdeChatTurn as jest.Mock).mock.calls.at(-1);
  return (call?.[0] ?? {}) as TurnPersistCallbacks;
}

/** 构造含思考块的结构化 assistant 载荷 */
function buildStructuredReply(options: { reasoning?: Array<{ text: string }> }): string {
  return stringifyAgentAssistantPayload({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'text', text: '答案' }],
    ...(options.reasoning ? { reasoning: options.reasoning } : {}),
  });
}

/** 读取线程末条 assistant 消息 */
function lastAssistantMessage(threadId: string) {
  const messages = readChatSnapshotReadonly().messages[threadId] ?? [];
  return [...messages].reverse().find((message) => message.role === 'assistant');
}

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
  await chatRpc(makeChatProps('chat:send', [{ threadId, text: '问题' }]));
});

describe('thinking 落库接线', () => {
  it('onFinish：含 reasoning 的轮次落库 thinking 且内容正确', () => {
    const structured = buildStructuredReply({ reasoning: [{ text: '先思考' }, { text: '再执行' }] });

    lastTurnCallbacks().onFinish?.(structured, '答案');

    const message = lastAssistantMessage(threadId);
    expect(message?.content).toBe(structured);
    expect(message?.thinking).toBe('先思考\n\n再执行');
  });

  it('onFinish：无 reasoning 时缺省 thinking（旧数据兼容）', () => {
    const structured = buildStructuredReply({});

    lastTurnCallbacks().onFinish?.(structured, '答案');

    const message = lastAssistantMessage(threadId);
    expect(message?.content).toBe(structured);
    expect(message?.thinking).toBeUndefined();
  });

  it('onPersistPartial：中止/失败轮已产生的思考同样落库', () => {
    const structured = buildStructuredReply({ reasoning: [{ text: '部分思考' }] });

    lastTurnCallbacks().onPersistPartial?.(structured, '部分输出', 'aborted');

    const message = lastAssistantMessage(threadId);
    expect(message?.status).toBe('aborted');
    expect(message?.thinking).toBe('部分思考');
  });
});

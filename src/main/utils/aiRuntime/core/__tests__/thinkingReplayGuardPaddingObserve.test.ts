/**
 * 思考占位补齐观测接线测试 — padding 发生时发射 error_classified 观测（U4 事件计数）
 */
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Prompt,
} from '@ai-sdk/provider';
import { createThinkingReplayGuard } from '../thinkingReplayGuard';
import {
  resetStrategyBusForTest,
  subscribeObserve,
} from '../../core/strategy-events/strategyEventBus';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED } from '../strategy-events/eventTypes';
import type { ErrorClassifiedPayload } from '../strategy-events/eventTypes';
import type { StrategyObserveEvent } from '../strategy-events/sharedEvents';

beforeEach(() => {
  resetStrategyBusForTest();
});

/** 构造带非空文本的 user 消息（当前轮窗口起点） */
const userMsg = (text: string): LanguageModelV3Prompt[number] =>
  ({ role: 'user', content: [{ type: 'text', text }] }) as unknown as LanguageModelV3Prompt[number];

/** 构造仅含正文的 assistant 消息（缺思考块，触发补占位） */
const assistantText = (text: string): LanguageModelV3Prompt[number] =>
  ({ role: 'assistant', content: [{ type: 'text', text }] }) as unknown as LanguageModelV3Prompt[number];

/** 思考模式请求参数 */
const thinkingParams = (prompt: LanguageModelV3Prompt): LanguageModelV3CallOptions =>
  ({
    prompt,
    providerOptions: { anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } } },
  }) as unknown as LanguageModelV3CallOptions;

/** 构造被测模型（deepseek-* 命中 requiresThinkingPresence 能力位） */
const makePadModel = (modelId: string): LanguageModelV3 =>
  ({
    specificationVersion: 'v3',
    modelId,
    provider: 'anthropic',
    doGenerate: jest.fn(),
    doStream: jest.fn(),
  }) as unknown as LanguageModelV3;

/** 驱动一次 transformParams */
const transform = async (prompt: LanguageModelV3Prompt): Promise<LanguageModelV3Prompt> => {
  const middleware = createThinkingReplayGuard();
  const transformed = await middleware.transformParams!({
    type: 'stream',
    params: thinkingParams(prompt),
    model: makePadModel('deepseek-chat'),
  });
  return transformed.prompt;
};

describe('占位补齐观测发射（U4）', () => {
  it('padding 发生 → 发射一条观测事件（计数=1，payload 携带补齐轮数）', async () => {
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(STRATEGY_OBSERVE_ERROR_CLASSIFIED, (event) => {
      events.push(event);
    }, { source: 'test' });
    await transform([userMsg('列出文件'), assistantText('好的')] as unknown as LanguageModelV3Prompt);
    unsub();
    expect(events).toHaveLength(1);
    const payload = events[0]!.data as ErrorClassifiedPayload;
    expect(payload).toMatchObject({
      phase: 'thinking-presence-padding',
      action: 'pad',
      retryable: false,
      cont: false,
    });
    expect(payload.reason).toContain('1');
  });

  it('多轮缺块 → 补齐轮数入 payload；零补齐 → 不发射', async () => {
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(STRATEGY_OBSERVE_ERROR_CLASSIFIED, (event) => {
      events.push(event);
    }, { source: 'test' });
    // info 两条在窗 assistant 轮均缺思考块 → 一次补齐 2 轮
    await transform([
      userMsg('go'),
      assistantText('a'),
      assistantText('b'),
    ] as unknown as LanguageModelV3Prompt);
    // info assistant 轮全部位于窗口起点之前（轮前豁免）→ 零补齐零发射
    await transform([
      assistantText('轮前历史'),
      userMsg('新输入'),
    ] as unknown as LanguageModelV3Prompt);
    unsub();
    expect(events).toHaveLength(1);
    const payload = events[0]!.data as ErrorClassifiedPayload;
    expect(payload.reason).toContain('2');
  });
});

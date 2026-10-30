/**
 * advisorRunner 守卫管线集成测试（Z8/Z9）：注入假 advisor 模型驱动全管线
 * （驱逐 → 切分 → 看门狗调用 → 解析 → 发射守卫 → 挂起/隔离判定）与观测事件断言。
 */
import { generateText } from 'ai';

import {
  STRATEGY_OBSERVE_ERROR_CLASSIFIED,
  STRATEGY_OBSERVE_SALVAGE_ROUND,
} from '../../../core/strategy-events/eventTypes';
import { resetStrategyBusForTest, subscribeObserve } from '../../../core/strategy-events/strategyEventBus';
import type { StrategyObserveEvent } from '../../../core/strategy-events/sharedEvents';
import type { AIAssistantRuntimeConfig } from '../../../core/types';
import { fingerprintAdvisorNote } from '../advisorCore';
import { resetAdvisorRuntimeGuards, runAdvisorReview } from '../advisorRunner';

jest.mock('ai', () => ({
  generateText: jest.fn(),
  stepCountIs: jest.fn(() => 1),
}));

jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

// info 测试运行时缺少超时/组合信号，用真实定时器回退补全
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}
if (typeof AbortSignal.any !== 'function') {
  AbortSignal.any = (signals: AbortSignal[]): AbortSignal => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort();
        break;
      }
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    return controller.signal;
  };
}

/** 基础审阅选项（按线程隔离） */
const baseOptions = (threadId: string): {
  modelConfig: AIAssistantRuntimeConfig;
  systemPrompt: string;
  transcript: string;
  threadId: string;
  rateLimitBaseDelayMs: number;
  rateLimitMaxDelayMs: number;
  rateLimitMaxRetries: number;
} => ({
  modelConfig: {} as AIAssistantRuntimeConfig,
  systemPrompt: 'system',
  transcript: 'user: 任务',
  threadId,
  rateLimitBaseDelayMs: 1,
  rateLimitMaxDelayMs: 50,
  rateLimitMaxRetries: 2,
});

/** 构造携带限流信息的错误对象 */
const rateLimitError = (retryAfterMs?: number): Error => {
  const error = new Error('rate limited');
  return Object.assign(error, { statusCode: 429, ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) });
};

/** 读取观测事件 data 中的 action 字段 */
const actionOf = (event: StrategyObserveEvent<string, unknown>): string =>
  (event.data as { action?: string }).action ?? '';

describe('全管线成功路径', () => {
  beforeEach(() => {
    resetStrategyBusForTest();
    (generateText as jest.Mock).mockClear();
  });

  it('假模型旁注经解析与发射守卫返回', async () => {
    resetAdvisorRuntimeGuards('p1');
    (generateText as jest.Mock).mockResolvedValueOnce({ text: 'nit: 收尾\nblocker: 停下' });
    const notes = await runAdvisorReview(baseOptions('p1'));
    expect(notes).toEqual([
      { severity: 'nit', text: '收尾' },
      { severity: 'blocker', text: '停下' },
    ]);
  });

  it('同 transcript 重复送审走 skip 短路（不调用模型）', async () => {
    resetAdvisorRuntimeGuards('p2');
    (generateText as jest.Mock).mockResolvedValue({ text: '' });
    await runAdvisorReview(baseOptions('p2'));
    await runAdvisorReview(baseOptions('p2'));
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it('发射守卫单轮上限生效', async () => {
    resetAdvisorRuntimeGuards('p8');
    (generateText as jest.Mock).mockResolvedValueOnce({ text: 'nit: a\nnit: b\nnit: c\nnit: d\nnit: e\nnit: f' });
    const notes = await runAdvisorReview(baseOptions('p8'));
    expect(notes).toHaveLength(4);
  });
});

describe('循环挂起判定', () => {
  beforeEach(() => {
    resetStrategyBusForTest();
    (generateText as jest.Mock).mockClear();
  });

  it('连续全重复旁注达阈值挂起并短路后续审阅', async () => {
    resetAdvisorRuntimeGuards('p3');
    (generateText as jest.Mock).mockResolvedValue({ text: 'concern: 原地打转' });
    const seen = new Set([fingerprintAdvisorNote('原地打转')]);
    // transcript 逐轮追加（模拟主轮推进），模型重复产出同一旁注
    for (let round = 1; round <= 3; round += 1) {
      await runAdvisorReview({
        ...baseOptions('p3'),
        previouslySeen: seen,
        transcript: `user: 任务\n\nassistant: 第${round}步动作`,
      });
    }
    expect(generateText).toHaveBeenCalledTimes(3);
    // 第 4 轮挂起短路：不再调用模型
    await runAdvisorReview({
      ...baseOptions('p3'),
      previouslySeen: seen,
      transcript: 'user: 任务\n\nassistant: 第4步动作',
    });
    expect(generateText).toHaveBeenCalledTimes(3);
  });

  it('挂起时发射 suspend 观测', async () => {
    resetAdvisorRuntimeGuards('p4');
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(
      STRATEGY_OBSERVE_ERROR_CLASSIFIED,
      (event) => {
        events.push(event);
      },
      { source: 'test' },
    );
    (generateText as jest.Mock).mockResolvedValue({ text: 'concern: 原地打转' });
    const seen = new Set([fingerprintAdvisorNote('原地打转')]);
    for (let round = 1; round <= 3; round += 1) {
      await runAdvisorReview({
        ...baseOptions('p4'),
        previouslySeen: seen,
        transcript: `user: 任务\n\nassistant: 第${round}步动作`,
      });
    }
    unsub();
    const suspend = events.find((event) => actionOf(event) === 'suspend');
    expect(suspend).toBeDefined();
    expect((suspend?.data as { phase?: string }).phase).toBe('advisor');
  });
});

describe('驱逐与限流观测', () => {
  beforeEach(() => {
    resetStrategyBusForTest();
    (generateText as jest.Mock).mockClear();
  });

  it('大工具结果驱逐发射 salvage 观测且提示词带标记', async () => {
    resetAdvisorRuntimeGuards('p5');
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(
      STRATEGY_OBSERVE_SALVAGE_ROUND,
      (event) => {
        events.push(event);
      },
      { source: 'test' },
    );
    (generateText as jest.Mock).mockResolvedValueOnce({ text: '' });
    const bigTool = `tool: read\n${'x'.repeat(6000)}`;
    await runAdvisorReview({ ...baseOptions('p5'), transcript: `user: 任务\n\n${bigTool}`, evictionBudgetBytes: 2048 });
    unsub();
    const evict = events.find((event) => actionOf(event) === 'advisor-evict');
    expect(evict).toBeDefined();
    expect((evict?.data as { maxBytes?: number }).maxBytes).toBeGreaterThanOrEqual(6000);
    const call = (generateText as jest.Mock).mock.calls[0]?.[0] as { prompt?: string } | undefined;
    expect(call?.prompt).toContain('工具结果已驱逐');
  });

  it('限流等待发射 wait 观测并重试成功', async () => {
    resetAdvisorRuntimeGuards('p6');
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(
      STRATEGY_OBSERVE_ERROR_CLASSIFIED,
      (event) => {
        events.push(event);
      },
      { source: 'test' },
    );
    (generateText as jest.Mock)
      .mockRejectedValueOnce(rateLimitError(5))
      .mockResolvedValueOnce({ text: 'nit: ok' });
    const notes = await runAdvisorReview(baseOptions('p6'));
    unsub();
    expect(notes).toEqual([{ severity: 'nit', text: 'ok' }]);
    expect(events.find((event) => actionOf(event) === 'wait')).toBeDefined();
  });

  it('真实长配额窗口进隔离舱并发射 quarantine 观测', async () => {
    resetAdvisorRuntimeGuards('p7');
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(
      STRATEGY_OBSERVE_ERROR_CLASSIFIED,
      (event) => {
        events.push(event);
      },
      { source: 'test' },
    );
    (generateText as jest.Mock).mockRejectedValue(rateLimitError(60_000));
    const notes = await runAdvisorReview(baseOptions('p7'));
    unsub();
    expect(notes).toEqual([]);
    expect(events.find((event) => actionOf(event) === 'quarantine')).toBeDefined();
    // 冷却期内短路：不再调用模型
    (generateText as jest.Mock).mockClear();
    await runAdvisorReview(baseOptions('p7'));
    expect(generateText).not.toHaveBeenCalled();
  });
});

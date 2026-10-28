/** 策略事件总线单测：竞速/超时/抛错/非法形状降级/优先级序/快路径 + 观测吞错/取消订阅/重置 */
/* 日志桩：总线日志断言直接作用于桩函数，隔离真实 logger 依赖链与初始化噪音 */
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    verbose: jest.fn(),
    silly: jest.fn(),
  },
}));
import { aiLogger } from '../../../logger';
import type { StrategyDecisionEvent, StrategyObserveEvent } from '../strategy-events/sharedEvents';
import {
  dispatchDecision,
  emitObserve,
  resetStrategyBusForTest,
  subscribeDecision,
  subscribeObserve,
} from '../strategy-events/strategyEventBus';

/** 决策测试用事件（缓存预热形状） */
type WarmDecisionEvent = StrategyDecisionEvent<
  'cache_warming_decision',
  { shouldWarm: boolean; reason: string }
>;

/** 默认决策样例 */
const DEFAULT_WARM = { shouldWarm: true, reason: 'default' };

/** 覆盖决策样例 */
const OVERRIDE_WARM = { shouldWarm: false, reason: 'policy' };

describe('strategyEventBus dispatchDecision', () => {
  afterEach(() => {
    resetStrategyBusForTest();
    jest.clearAllMocks();
  });

  it('无订阅者走快路径：返回原引用且不打日志', async () => {
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, { sessionId: 's1' });
    expect(result).toBe(DEFAULT_WARM);
    expect(aiLogger.info).not.toHaveBeenCalled();
  });

  it('按 priority 从高到低串行执行', async () => {
    const calls: string[] = [];
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      () => {
        calls.push('low');
        return null;
      },
      { source: 'low', priority: 0 },
    );
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      () => {
        calls.push('high');
        return null;
      },
      { source: 'high', priority: 10 },
    );
    await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(calls).toEqual(['high', 'low']);
  });

  it('同优先级按订阅先后执行', async () => {
    const calls: string[] = [];
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      () => {
        calls.push('first');
        return null;
      },
      { source: 'first', priority: 5 },
    );
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      () => {
        calls.push('second');
        return null;
      },
      { source: 'second', priority: 5 },
    );
    await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(calls).toEqual(['first', 'second']);
  });

  it('覆盖生效并打 INFO 审计日志（策略覆盖：<type> via <source>）', async () => {
    subscribeDecision<WarmDecisionEvent>('cache_warming_decision', () => OVERRIDE_WARM, {
      source: 'policy-a',
    });
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(result).toBe(OVERRIDE_WARM);
    expect(aiLogger.info).toHaveBeenCalledTimes(1);
    expect(aiLogger.info).toHaveBeenCalledWith(
      expect.stringContaining('策略覆盖：cache_warming_decision via policy-a'),
    );
  });

  it('原样返回事件 data 视为不干预：返回原引用且不打日志', async () => {
    subscribeDecision<WarmDecisionEvent>('cache_warming_decision', (event) => event.data, {
      source: 'noop',
    });
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(result).toBe(DEFAULT_WARM);
    expect(aiLogger.info).not.toHaveBeenCalled();
  });

  it('低优先级不干预时保留高优先级覆盖值', async () => {
    subscribeDecision<WarmDecisionEvent>('cache_warming_decision', () => OVERRIDE_WARM, {
      source: 'high',
      priority: 10,
    });
    subscribeDecision<WarmDecisionEvent>('cache_warming_decision', () => null, {
      source: 'low',
      priority: 1,
    });
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(result).toBe(OVERRIDE_WARM);
  });

  it('链式传递：后序订阅者收到前序覆盖后的最新决策', async () => {
    const seen: Array<unknown> = [];
    subscribeDecision<WarmDecisionEvent>('cache_warming_decision', () => OVERRIDE_WARM, {
      source: 'first',
      priority: 10,
    });
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      (event) => {
        seen.push(event.data);
        return undefined;
      },
      { source: 'second', priority: 0 },
    );
    await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(seen).toEqual([OVERRIDE_WARM]);
  });

  it('订阅者抛错降级：返回默认决策且只有 DEBUG 记录', async () => {
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      () => {
        throw new Error('boom');
      },
      { source: 'bad' },
    );
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(result).toBe(DEFAULT_WARM);
    expect(aiLogger.info).not.toHaveBeenCalled();
    expect(aiLogger.debug).toHaveBeenCalledWith(expect.stringContaining('策略订阅者异常已降级'));
  });

  it('超时订阅者降级且后续订阅者继续执行', async () => {
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      () => new Promise<never>(() => undefined),
      { source: 'slow', priority: 10 },
    );
    subscribeDecision<WarmDecisionEvent>('cache_warming_decision', () => OVERRIDE_WARM, {
      source: 'fast',
      priority: 1,
    });
    // 挂起订阅者 30ms 超时，其后 fast 订阅者仍应生效
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {}, { timeoutMs: 30 });
    expect(result).toBe(OVERRIDE_WARM);
  });

  it('全部订阅者超时返回默认决策', async () => {
    subscribeDecision<WarmDecisionEvent>(
      'cache_warming_decision',
      () => new Promise<never>(() => undefined),
      { source: 'slow' },
    );
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {}, { timeoutMs: 30 });
    expect(result).toBe(DEFAULT_WARM);
  });

  it('非法形状（标量/数组）返回视为不干预', async () => {
    // 受控泛型以 unknown 为载荷，允许注入非法形状验证降级
    type UnknownWarmEvent = StrategyDecisionEvent<'cache_warming_decision', unknown>;
    subscribeDecision<UnknownWarmEvent>('cache_warming_decision', () => 42, { source: 'scalar' });
    subscribeDecision<UnknownWarmEvent>('cache_warming_decision', () => ['bad'], { source: 'array' });
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(result).toBe(DEFAULT_WARM);
    expect(aiLogger.debug).toHaveBeenCalledWith(expect.stringContaining('形状非法'));
  });

  it('取消订阅后不再参与派发', async () => {
    const off = subscribeDecision<WarmDecisionEvent>('cache_warming_decision', () => OVERRIDE_WARM, {
      source: 'policy-a',
    });
    off();
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(result).toBe(DEFAULT_WARM);
  });
});

describe('strategyEventBus emitObserve', () => {
  afterEach(() => {
    resetStrategyBusForTest();
    jest.clearAllMocks();
  });

  it('多订阅者全部收到事件并注入 ts 上下文', () => {
    const seen: Array<{ data: unknown; ts: number; sessionId?: string }> = [];
    const record = (event: StrategyObserveEvent<'turn_started', unknown>) => {
      seen.push({ data: event.data, ts: event.context.ts, sessionId: event.context.sessionId });
    };
    const offFirst = subscribeObserve('turn_started', record, { source: 't1' });
    subscribeObserve('turn_started', record, { source: 't2' });
    emitObserve('turn_started', { messageId: 'm1' }, { sessionId: 's1' });
    expect(seen).toHaveLength(2);
    expect(seen[0].data).toEqual({ messageId: 'm1' });
    expect(seen[0].sessionId).toBe('s1');
    expect(typeof seen[0].ts).toBe('number');
    offFirst();
  });

  it('订阅者同步抛错被吞掉且不影响其他订阅者', () => {
    const hits: string[] = [];
    subscribeObserve('salvage_round', () => {
      throw new Error('sync boom');
    }, { source: 'bad' });
    subscribeObserve('salvage_round', () => {
      hits.push('good');
    }, { source: 'good' });
    expect(() => emitObserve('salvage_round', { roundIndex: 1 }, {})).not.toThrow();
    expect(hits).toEqual(['good']);
    expect(aiLogger.debug).toHaveBeenCalledWith(expect.stringContaining('观测订阅者异常已吞掉'));
  });

  it('异步订阅者拒绝被吞掉并记 DEBUG', async () => {
    subscribeObserve('warm_hit', async () => {
      throw new Error('async boom');
    }, { source: 'async-bad' });
    emitObserve('warm_hit', { phase: 'idle' }, {});
    // 排空微任务与宏任务后确认拒绝已被总线捕获
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(aiLogger.debug).toHaveBeenCalledWith(expect.stringContaining('异步异常已吞掉'));
  });

  it('无订阅者时为空操作且取消订阅后不再收到事件', () => {
    const seen: number[] = [];
    expect(() => emitObserve('warm_miss', {}, {})).not.toThrow();
    const off = subscribeObserve<StrategyObserveEvent<'warm_miss', { n: number }>>('warm_miss', (event) => {
      seen.push(event.data.n);
    }, { source: 'x' });
    emitObserve('warm_miss', { n: 1 }, {});
    off();
    emitObserve('warm_miss', { n: 2 }, {});
    expect(seen).toEqual([1]);
  });
});

describe('strategyEventBus resetStrategyBusForTest', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('重置后决策与观测订阅全部清空', async () => {
    subscribeDecision<WarmDecisionEvent>('cache_warming_decision', () => OVERRIDE_WARM, {
      source: 'policy-a',
    });
    resetStrategyBusForTest();
    const result = await dispatchDecision('cache_warming_decision', DEFAULT_WARM, {});
    expect(result).toBe(DEFAULT_WARM);
    emitObserve('turn_started', {}, {});
    expect(aiLogger.info).not.toHaveBeenCalled();
  });
});

// 单轮耗时采集器单测：开关/采样/阶段开合/幂等/降级/环形缓存上限/缓存增量
import {
  CHAT_LATENCY_ERROR_MAX_CHARS,
  CHAT_LATENCY_RECENT_LIMIT,
  CHAT_LATENCY_SAMPLE_ENV,
  CHAT_LATENCY_TRACE_ENV,
  CHAT_TURN_LATENCY_EVENT,
  createTurnLatencyCollector,
  isChatLatencyTraceEnabled,
  readLastTurnLatency,
  readRecentTurnLatency,
  registerChatLatencyCacheStatsReader,
  resetChatLatencyTraceForTest,
} from '../chatLatencyTraceCore';
import { readRuntimeSpans, runtimeEvents } from '../runtimeObservabilityHost';

/** 可控时钟：每次调用按 step 递增，便于断言耗时 */
function createClock(start = 1_000, step = 10): { now: () => number } {
  let current = start;
  return {
    now: () => {
      const value = current;
      current += step;
      return value;
    },
  };
}

/** 开启追踪（清缓存后设置环境变量） */
function enableTrace(): void {
  resetChatLatencyTraceForTest();
  process.env[CHAT_LATENCY_TRACE_ENV] = '1';
}

/** 还原环境变量与进程内缓存 */
function restoreEnv(): void {
  delete process.env[CHAT_LATENCY_TRACE_ENV];
  delete process.env[CHAT_LATENCY_SAMPLE_ENV];
  resetChatLatencyTraceForTest();
}

describe('chatLatencyTraceCore', () => {
  afterEach(() => {
    restoreEnv();
  });

  it('阶段开合：span 带上 chat.latency. 前缀并写入 stages', () => {
    enableTrace();
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-stage',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });

    const handle = collector.stage('turn.contextBuild', { step: 1 });
    expect(handle.name).toBe('chat.latency.turn.contextBuild');
    // 结束前尚无汇总
    expect(readLastTurnLatency('t-stage')).toBeNull();

    handle.end({ bytes: 128 });
    const summary = collector.finish({ outcome: 'completed', outputTokens: 0 });

    expect(summary).not.toBeNull();
    expect(summary?.stages).toHaveLength(1);
    const record = summary?.stages[0];
    expect(record?.name).toBe('chat.latency.turn.contextBuild');
    expect(record?.outcome).toBe('ok');
    expect(record?.step).toBe(1);
    expect(record?.tags.bytes).toBe(128);
    expect(record?.durationMs).toBeGreaterThan(0);
    // span 已落到运行时 profiler
    expect(readRuntimeSpans().some((span) => span.name === 'chat.latency.turn.contextBuild')).toBe(true);
  });

  it('重复 end 幂等：只产生一条记录且不追加标签', () => {
    enableTrace();
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-idem',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });

    const handle = collector.stage('turn.request');
    const first = handle.end();
    const second = handle.end();
    const third = handle.end({ ignored: true });

    expect(first).toEqual(third);
    expect(second).toEqual(first);
    // 重复结束不得采纳新标签
    expect(second?.tags.ignored).toBeUndefined();

    const summary = collector.finish({ outcome: 'completed', outputTokens: 0 });
    expect(summary?.stages).toHaveLength(1);
  });

  it('fail 摘要：错误信息折叠空白并截断到 200 字符', () => {
    enableTrace();
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-fail',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });

    const handle = collector.stage('turn.assemble');
    handle.fail(new Error(`${'x'.repeat(400)}\n  tail`));

    const summary = collector.finish({ outcome: 'failed', outputTokens: 0 });
    const record = summary?.stages[0];
    expect(record?.outcome).toBe('error');
    const errorTag = record?.tags.error;
    expect(typeof errorTag).toBe('string');
    expect(String(errorTag).length).toBe(CHAT_LATENCY_ERROR_MAX_CHARS);
    // 空白已折叠（不含换行或连续空格）
    expect(String(errorTag)).not.toMatch(/\s{2}|\n/);
  });

  it('wrapAsync 异常原样透传，同时补记 error 阶段', async () => {
    enableTrace();
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-async',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });

    const boom = new Error('upstream 502');
    await expect(
      collector.wrapAsync('turn.request', async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);

    const summary = collector.finish({ outcome: 'failed', outputTokens: 0 });
    expect(summary?.stages).toHaveLength(1);
    expect(summary?.stages[0].outcome).toBe('error');
    expect(summary?.stages[0].tags.error).toBe('upstream 502');
  });

  it('采样率为 0 时全 no-op：不开 span、不发事件、无汇总', () => {
    // 采样关闭前先记录已有的 chat.latency span 数量
    const spanCountBefore = readRuntimeSpans().filter((span) =>
      span.name.startsWith('chat.latency.'),
    ).length;
    resetChatLatencyTraceForTest();
    process.env[CHAT_LATENCY_TRACE_ENV] = '1';
    process.env[CHAT_LATENCY_SAMPLE_ENV] = '0';

    const listener = jest.fn();
    const off = runtimeEvents.on(CHAT_TURN_LATENCY_EVENT, listener);
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-sample0',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });

    const handle = collector.stage('turn.stream');
    handle.end();
    collector.countDelta();
    collector.markFirstToken('text-delta');
    const summary = collector.finish({ outcome: 'completed', outputTokens: 5 });
    off();

    expect(summary).toBeNull();
    expect(listener).not.toHaveBeenCalled();
    expect(readLastTurnLatency('t-sample0')).toBeNull();
    // 采样未命中不得新增任何 chat.latency span
    expect(
      readRuntimeSpans().filter((span) => span.name.startsWith('chat.latency.')).length,
    ).toBe(spanCountBefore);
  });

  it('采样率为 1 时命中采样并记录 TTFT 与增量数', () => {
    resetChatLatencyTraceForTest();
    process.env[CHAT_LATENCY_TRACE_ENV] = '1';
    process.env[CHAT_LATENCY_SAMPLE_ENV] = '1';

    const clock = createClock(1_000, 10);
    const collector = createTurnLatencyCollector({
      threadId: 't-sample1',
      modelId: 'm1',
      now: clock.now,
      random: () => 0.99,
    });

    // 首个非文本类型不生效
    collector.markFirstToken('think');
    collector.countDelta();
    collector.countDelta();
    collector.markFirstToken('text-delta');
    collector.markFirstToken('text-delta');

    const summary = collector.finish({ outcome: 'completed', outputTokens: 40 });
    expect(summary).not.toBeNull();
    expect(summary?.sampled).toBe(true);
    expect(summary?.streamDeltas).toBe(2);
    expect(summary?.ttftMs).toBeGreaterThan(0);
    expect(summary?.outputTokens).toBe(40);
  });

  it('TRACE 缺省关闭且非 1|on 值也关闭：stage/finish 全 no-op', () => {
    resetChatLatencyTraceForTest();
    delete process.env[CHAT_LATENCY_TRACE_ENV];
    expect(isChatLatencyTraceEnabled()).toBe(false);

    const listener = jest.fn();
    const off = runtimeEvents.on(CHAT_TURN_LATENCY_EVENT, listener);
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-off',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });
    const handle = collector.stage('turn.assemble');
    handle.fail(new Error('不该记录'));
    const summary = collector.finish({ outcome: 'failed', outputTokens: 0 });
    off();

    expect(summary).toBeNull();
    expect(listener).not.toHaveBeenCalled();
    expect(readLastTurnLatency('t-off')).toBeNull();

    // 'yes' 等非白名单值仍视为关闭
    process.env[CHAT_LATENCY_TRACE_ENV] = 'yes';
    resetChatLatencyTraceForTest();
    expect(isChatLatencyTraceEnabled()).toBe(false);
  });

  it('finish 只发一次事件，重复调用返回同一汇总', () => {
    enableTrace();
    const listener = jest.fn();
    const off = runtimeEvents.on(CHAT_TURN_LATENCY_EVENT, listener);
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-once',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });

    collector.stage('turn.persist').end();
    const first = collector.finish({ outcome: 'completed', outputTokens: 1 });
    const second = collector.finish({ outcome: 'completed', outputTokens: 1 });
    off();

    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('recent 环形缓存按会话隔离且上限 20 轮', () => {
    enableTrace();
    const clock = createClock(1_000, 1);
    for (let index = 0; index < CHAT_LATENCY_RECENT_LIMIT + 5; index += 1) {
      const collector = createTurnLatencyCollector({
        threadId: 't-ring',
        modelId: 'm1',
        now: clock.now,
        random: () => 0,
      });
      collector.finish({ outcome: 'completed', outputTokens: index });
    }

    const recent = readRecentTurnLatency('t-ring');
    expect(recent).toHaveLength(CHAT_LATENCY_RECENT_LIMIT);
    // 只保留最近 20 轮：最旧一轮的 outputTokens 为 5
    expect(recent[0].outputTokens).toBe(5);
    expect(recent[recent.length - 1].outputTokens).toBe(CHAT_LATENCY_RECENT_LIMIT + 4);
    expect(readLastTurnLatency('t-ring')?.outputTokens).toBe(CHAT_LATENCY_RECENT_LIMIT + 4);
    // 其它会话互不影响
    expect(readRecentTurnLatency('t-other')).toHaveLength(0);
    // limit 收敛到环形上限
    expect(readRecentTurnLatency('t-ring', 100)).toHaveLength(CHAT_LATENCY_RECENT_LIMIT);
    expect(readRecentTurnLatency('t-ring', 3)).toHaveLength(3);
  });

  it('未闭合阶段以 unclosed 出现在汇总中且不丢', () => {
    enableTrace();
    const clock = createClock();
    const collector = createTurnLatencyCollector({
      threadId: 't-unclosed',
      modelId: 'm1',
      now: clock.now,
      random: () => 0,
    });

    collector.stage('turn.stream', { step: 2 });
    const summary = collector.finish({ outcome: 'aborted', outputTokens: 0 });

    expect(summary?.stages).toHaveLength(1);
    expect(summary?.stages[0].outcome).toBe('unclosed');
    expect(summary?.stages[0].endedAt).toBe(summary?.endedAt);
  });

  it('usage 存在时计算命中率与吞吐，cacheHit 随缓存读开启', () => {
    enableTrace();
    const clock = createClock(1_000, 10);
    const collector = createTurnLatencyCollector({
      threadId: 't-usage',
      modelId: 'm1',
      vendorId: 'anthropic',
      now: clock.now,
      random: () => 0,
    });

    const summary = collector.finish({
      outcome: 'completed',
      outputTokens: 0,
      streamMs: 2_000,
      usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 500 },
    });

    expect(summary?.usage?.hitRate).toBe(0.5);
    expect(summary?.cacheHit).toBe(true);
    expect(summary?.outputTokens).toBe(200);
    expect(summary?.tokensPerSecond).toBe(100);
    expect(summary?.vendorId).toBe('anthropic');
  });

  it('缓存增量：按轮首基线差值统计，读取器异常按 0 降级', () => {
    enableTrace();
    const clock = createClock();
    // 可变计数器：模拟轮内既有缓存命中/淘汰自增
    const counters = {
      tokenizer: { hit: 10, miss: 4, evict: 1, invalidate: 0, skip: 2 },
      message: { hit: 5, miss: 1, evict: 0, invalidate: 1, skip: 0 },
      stablePrefix: { hit: 2, miss: 0, evict: 0, invalidate: 0, skip: 0 },
      readFile: { hit: 7, miss: 3, evict: 0, invalidate: 1, skip: 0 },
    };
    const unregister = registerChatLatencyCacheStatsReader(() => ({
      tokenizer: { ...counters.tokenizer },
      message: { ...counters.message },
      stablePrefix: { ...counters.stablePrefix },
      readFile: { ...counters.readFile },
    }));
    try {
      const collector = createTurnLatencyCollector({
        threadId: 't-cache',
        modelId: 'm1',
        now: clock.now,
        random: () => 0,
      });
      collector.markCacheBaseline();
      // 轮内自增
      counters.tokenizer.hit += 3;
      counters.message.skip += 2;
      counters.readFile.evict += 4;
      counters.stablePrefix.invalidate += 1;

      const summary = collector.finish({ outcome: 'completed', outputTokens: 0 });
      expect(summary?.cache.tokenizer.hit).toBe(3);
      expect(summary?.cache.message.skip).toBe(2);
      expect(summary?.cache.readFile.evict).toBe(4);
      expect(summary?.cache.stablePrefix.invalidate).toBe(1);
      // 未变化的桶增量为 0
      expect(summary?.cache.tokenizer.miss).toBe(0);
    } finally {
      unregister();
    }

    // 读取器异常时按全 0 降级且不抛
    const unregisterBroken = registerChatLatencyCacheStatsReader(() => {
      throw new Error('counter boom');
    });
    try {
      const broken = createTurnLatencyCollector({
        threadId: 't-cache-broken',
        modelId: 'm1',
        now: clock.now,
        random: () => 0,
      });
      broken.markCacheBaseline();
      const summary = broken.finish({ outcome: 'completed', outputTokens: 0 });
      expect(summary?.cache.tokenizer.hit).toBe(0);
      expect(summary?.cache.readFile.evict).toBe(0);
    } finally {
      unregisterBroken();
    }
  });
});

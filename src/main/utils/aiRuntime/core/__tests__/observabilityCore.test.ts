/**
 * 可观测内核单测（P-4）：事件总线 / 剖析器 / 成本归因 / 调试包
 */
import { createEventBus } from '../eventBusCore';
import { createProfiler } from '../profilerCore';
import { attributeCosts } from '../../ide/stats/costAttributionCore';
import {
  buildDebugBundle,
  isSensitiveKey,
  redactSecrets,
  serializeDebugBundle,
} from '../debugBundleCore';

describe('事件总线', () => {
  it('精确订阅只收对应事件', () => {
    const bus = createEventBus();
    const seen: string[] = [];
    bus.on<string>('chat.done', (payload) => seen.push(payload));
    bus.emit('chat.done', 'a');
    bus.emit('chat.error', 'b');
    expect(seen).toEqual(['a']);
  });

  it('通配订阅按前缀命中', () => {
    const bus = createEventBus();
    const seen: string[] = [];
    bus.on<string>('chat.*', (payload) => seen.push(payload));
    bus.emit('chat.done', 'a');
    bus.emit('chat.error', 'b');
    bus.emit('other', 'c');
    expect(seen).toEqual(['a', 'b']);
  });

  it('监听者异常被隔离且不影响其它监听者', () => {
    const bus = createEventBus();
    const seen: string[] = [];
    bus.on('e', () => {
      throw new Error('boom');
    });
    bus.on<string>('e', (payload) => seen.push(payload));
    expect(bus.emit('e', 'x')).toBe(2);
    expect(seen).toEqual(['x']);
  });

  it('once 只触发一次', () => {
    const bus = createEventBus();
    let count = 0;
    bus.once('e', () => {
      count += 1;
    });
    bus.emit('e', 1);
    bus.emit('e', 2);
    expect(count).toBe(1);
  });

  it('环形缓冲保留最近事件并截断载荷', () => {
    const bus = createEventBus({ recentLimit: 2, now: () => 1000 });
    bus.emit('a', 'x'.repeat(500));
    bus.emit('b', 'y');
    bus.emit('c', 'z');
    const recent = bus.recent();
    expect(recent).toHaveLength(2);
    expect(recent[0].event).toBe('b');
    expect(recent[1].event).toBe('c');
    expect(recent[0].payloadPreview.length).toBeLessThanOrEqual(201);
  });

  it('退订后不再收到事件', () => {
    const bus = createEventBus();
    const seen: string[] = [];
    const off = bus.on<string>('e', (payload) => seen.push(payload));
    off();
    bus.emit('e', 'x');
    expect(seen).toEqual([]);
  });
});

describe('剖析器', () => {
  it('span 计时与嵌套父子关系', () => {
    let clock = 0;
    const profiler = createProfiler({ now: () => clock });
    const endOuter = profiler.start('outer');
    clock += 10;
    const endInner = profiler.start('inner');
    clock += 5;
    const inner = endInner();
    clock += 5;
    const outer = endOuter();
    expect(inner.durationMs).toBe(5);
    expect(outer.durationMs).toBe(20);
    expect(inner.parentId).toBe(outer.id);
  });

  it('聚合给出次数 / 总耗时 / 平均 / p95', () => {
    let clock = 0;
    const profiler = createProfiler({ now: () => clock });
    for (const duration of [10, 20, 30, 40]) {
      const end = profiler.start('op');
      clock += duration;
      end();
    }
    const [aggregate] = profiler.aggregate();
    expect(aggregate.name).toBe('op');
    expect(aggregate.count).toBe(4);
    expect(aggregate.totalMs).toBe(100);
    expect(aggregate.averageMs).toBe(25);
    expect(aggregate.p95Ms).toBe(40);
  });

  it('未结束 span 标记为进行中且不参与聚合', () => {
    const profiler = createProfiler({ now: () => 0 });
    profiler.start('pending');
    expect(profiler.records()[0].status).toBe('running');
    expect(profiler.aggregate()).toEqual([]);
  });
});

describe('成本归因', () => {
  const prices = {
    'gpt-4o': { inputPerMillion: 2, outputPerMillion: 8 },
    'claude-x': { inputPerMillion: 3, outputPerMillion: 15, cacheReadPerMillion: 0.3 },
  };

  it('按模型/会话/用途归因且合计一致', () => {
    const result = attributeCosts(
      [
        { modelId: 'gpt-4o', threadId: 't1', purpose: 'turn', inputTokens: 1_000_000, outputTokens: 0 },
        { modelId: 'claude-x', threadId: 't1', purpose: 'turn', inputTokens: 0, outputTokens: 1_000_000 },
        { modelId: 'gpt-4o', threadId: 't2', purpose: 'warm', inputTokens: 0, outputTokens: 500_000 },
      ],
      prices,
    );
    expect(result.total.inputTokens).toBe(1_000_000);
    expect(result.total.cost).toBeCloseTo(2 + 15 + 4);
    expect(result.byModel.map((entry) => entry.key)).toEqual(['claude-x', 'gpt-4o']);
    expect(result.consistency.ok).toBe(true);
  });

  it('缓存读取按缓存单价计价', () => {
    const result = attributeCosts(
      [{ modelId: 'claude-x', cacheReadTokens: 1_000_000 }],
      prices,
    );
    expect(result.total.cost).toBeCloseTo(0.3);
  });

  it('含缓存总 prompt 的输入腿只计未缓存部分', () => {
    const result = attributeCosts(
      [{ modelId: 'claude-x', inputTokens: 2_000_000, cacheReadTokens: 1_000_000 }],
      prices,
    );
    // info 未缓存输入 1M × 3 + 缓存读 1M × 0.3 = 3.3
    expect(result.total.cost).toBeCloseTo(3.3);
  });

  it('未登记单价的模型成本为 0 但用量仍计入', () => {
    const result = attributeCosts([{ modelId: 'unknown', inputTokens: 100 }], prices);
    expect(result.total.cost).toBe(0);
    expect(result.total.inputTokens).toBe(100);
  });

  it('空样本返回零且一致', () => {
    const result = attributeCosts([], prices);
    expect(result.total.cost).toBe(0);
    expect(result.consistency.ok).toBe(true);
  });
});

describe('调试包', () => {
  it('敏感键被掩码', () => {
    expect(isSensitiveKey('apiKey')).toBe(true);
    expect(isSensitiveKey('authorization')).toBe(true);
    expect(isSensitiveKey('model')).toBe(false);
    const redacted = redactSecrets({ apiKey: 'abc', nested: { password: 'p' }, model: 'gpt-4o' }) as Record<string, unknown>;
    expect(redacted.apiKey).toBe('***');
    expect((redacted.nested as Record<string, unknown>).password).toBe('***');
    expect(redacted.model).toBe('gpt-4o');
  });

  it('疑似密钥字符串被替换', () => {
    expect(redactSecrets(`key sk-${'a'.repeat(24)} end`)).toBe('key *** end');
  });

  it('组装与序列化', () => {
    const bundle = buildDebugBundle(
      {
        versions: { app: '1.0.0' },
        environment: { platform: 'win32' },
        events: [{ event: 'a', apiKey: 'secret' }],
        notes: ['note'],
      },
      () => 1700000000000,
    );
    expect(bundle.generatedAt).toBe('2023-11-14T22:13:20.000Z');
    const text = serializeDebugBundle(bundle);
    expect(text).toContain('"app": "1.0.0"');
    expect(text).not.toContain('secret');
  });
});

// info usageEventClassCore 测试：turn/step/subagent/background 分类、purpose 分组与逻辑去重
import {
  classifyUsageEventKind,
  dedupeUsageEvents,
  groupUsageByPurpose,
  normalizeUsagePurpose,
  type UsageEventClassInput,
} from '../usageEventClassCore';

/** 构造最小事件（默认主轮成功） */
const event = (overrides: Partial<UsageEventClassInput> = {}): UsageEventClassInput => ({
  at: 1,
  modelId: 'm',
  input: 10,
  output: 5,
  cacheRead: 20,
  cacheWrite: 2,
  ...overrides,
});

describe('usageEventClassCore 事件分类', () => {
  it('主轮与失败轮统一归为 turn', () => {
    expect(classifyUsageEventKind({})).toBe('turn');
    expect(classifyUsageEventKind({ purpose: 'turn' })).toBe('turn');
    expect(classifyUsageEventKind({ purpose: 'turn-error' })).toBe('turn');
  });

  it('预热/标题/步骤副调用归为 step', () => {
    expect(classifyUsageEventKind({ purpose: 'cache-warm' })).toBe('step');
    expect(classifyUsageEventKind({ purpose: 'title' })).toBe('step');
    expect(classifyUsageEventKind({ purpose: 'step' })).toBe('step');
  });

  it('子代理与团队轮归为 subagent', () => {
    expect(classifyUsageEventKind({ purpose: 'subagent' })).toBe('subagent');
    expect(classifyUsageEventKind({ purpose: 'team' })).toBe('subagent');
  });

  it('后台标记或后台用途优先归为 background', () => {
    expect(classifyUsageEventKind({ purpose: 'subagent', background: true })).toBe('background');
    expect(classifyUsageEventKind({ purpose: 'background' })).toBe('background');
  });

  it('classifies local gateway usage separately', () => {
    expect(classifyUsageEventKind({ purpose: 'local-gateway' })).toBe('local-gateway');
  });

  it('未知用途回落 turn，用途名缺省为 turn', () => {
    expect(classifyUsageEventKind({ purpose: 'unknown-purpose' })).toBe('turn');
    expect(normalizeUsagePurpose(undefined)).toBe('turn');
    expect(normalizeUsagePurpose(' title ')).toBe('title');
    expect(normalizeUsagePurpose('')).toBe('turn');
  });
});

describe('usageEventClassCore 用途分组', () => {
  it('按 purpose 与 kind 聚合 token、请求与失败数', () => {
    const result = groupUsageByPurpose([
      event({ at: 1, purpose: 'turn' }),
      event({ at: 2, purpose: 'turn', input: 5, output: 1, cacheRead: 0, cacheWrite: 0 }),
      event({ at: 3, purpose: 'cache-warm', input: 3, output: 0, cacheRead: 4, cacheWrite: 0 }),
      event({ at: 4, purpose: 'subagent', background: true, input: 7, output: 2 }),
      event({ at: 5, purpose: 'turn-error', errorMessage: 'boom' }),
    ]);
    expect(result.total.requests).toBe(5);
    expect(result.total.inputTokens).toBe(35);
    expect(result.total.outputTokens).toBe(13);
    expect(result.total.failed).toBe(1);
    expect(result.byPurpose.map((row) => row.purpose)).toEqual([
      'turn',
      'cache-warm',
      'subagent',
      'turn-error',
    ]);
    const turn = result.byPurpose.find((row) => row.purpose === 'turn');
    expect(turn).toMatchObject({ kind: 'turn', requests: 2, inputTokens: 15 });
    const background = result.byKind.find((row) => row.kind === 'background');
    expect(background).toMatchObject({ requests: 1, inputTokens: 7 });
    const step = result.byKind.find((row) => row.kind === 'step');
    expect(step).toMatchObject({ requests: 1, cacheReadTokens: 4 });
  });

  it('空事件返回零值分组', () => {
    const result = groupUsageByPurpose([]);
    expect(result.total.requests).toBe(0);
    expect(result.byPurpose).toEqual([]);
    expect(result.byKind).toEqual([]);
  });
});

describe('usageEventClassCore 去重', () => {
  it('同一 usageKey 只保留首条', () => {
    const events = [
      event({ at: 1, usageKey: 'same', input: 1 }),
      event({ at: 2, usageKey: 'same', input: 99 }),
    ];
    const deduped = dedupeUsageEvents(events);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.input).toBe(1);
  });

  it('无 usageKey 的完全重复事件按逻辑签名去重', () => {
    const events = [event({ at: 1 }), event({ at: 1 })];
    expect(dedupeUsageEvents(events)).toHaveLength(1);
  });

  it('无 usageKey 但时间不同的事件保留（旧形态按次数统计）', () => {
    const events = [event({ at: 1 }), event({ at: 2 })];
    expect(dedupeUsageEvents(events)).toHaveLength(2);
  });

  it('空白 usageKey 视为未提供', () => {
    const events = [event({ at: 1, usageKey: '  ' }), event({ at: 2, usageKey: '' })];
    expect(dedupeUsageEvents(events)).toHaveLength(2);
  });

  it('不改动入参数组且保持原顺序', () => {
    const events = [event({ at: 3 }), event({ at: 1 }), event({ at: 2 })];
    const snapshot = [...events];
    const deduped = dedupeUsageEvents(events);
    expect(events).toEqual(snapshot);
    expect(deduped.map((item) => item.at)).toEqual([3, 1, 2]);
  });
});

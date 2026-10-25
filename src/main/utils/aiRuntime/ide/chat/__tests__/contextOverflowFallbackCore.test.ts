/**
 * contextOverflowFallbackCore 单测：
 * 超限 → 压缩 → 重试 → 降级换模型 的三段链路与全失败告警。
 */
import {
  appendOverflowAttempt,
  buildOverflowAttemptPlan,
  buildOverflowExhaustedWarning,
  pickNextOverflowModel,
  runOverflowFallback,
} from '../contextOverflowFallbackCore';

/** 记录调用顺序的重试替身 */
function createRetryStub(
  behavior: (modelId: string, callIndex: number) => 'ok' | 'fail',
): { calls: string[]; retry: (modelId: string) => Promise<void> } {
  const calls: string[] = [];
  return {
    calls,
    retry: async (modelId: string) => {
      calls.push(modelId);
      if (behavior(modelId, calls.length) === 'fail') {
        throw new Error(`模型 ${modelId} 上下文超限`);
      }
    },
  };
}

describe('runOverflowFallback · 首轮成功', () => {
  it('首选模型直接成功时不压缩不降级', async () => {
    const stub = createRetryStub(() => 'ok');
    let compacted = 0;

    const result = await runOverflowFallback({
      modelId: 'model-a',
      fallbackModelIds: ['model-b'],
      compact: async () => {
        compacted += 1;
        return 'compressed';
      },
      retry: stub.retry,
    });

    expect(result.resolved).toBe(true);
    expect(result.degraded).toBe(false);
    expect(result.finalModelId).toBe('model-a');
    expect(result.attempts).toEqual([]);
    expect(result.warning).toBeUndefined();
    expect(compacted).toBe(0);
    expect(stub.calls).toEqual(['model-a']);
  });
});

describe('runOverflowFallback · 压缩后重试', () => {
  it('压缩后同一模型重试成功即视为解决', async () => {
    const stub = createRetryStub((_modelId, callIndex) => (callIndex === 1 ? 'fail' : 'ok'));
    let compacted = 0;

    const result = await runOverflowFallback({
      modelId: 'model-a',
      fallbackModelIds: ['model-b'],
      compact: async () => {
        compacted += 1;
        return 'compressed';
      },
      retry: stub.retry,
    });

    expect(result.resolved).toBe(true);
    expect(result.degraded).toBe(false);
    expect(result.finalModelId).toBe('model-a');
    expect(compacted).toBe(1);
    expect(stub.calls).toEqual(['model-a', 'model-a']);
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0].modelId).toBe('model-a');
    expect(result.attempts[0].reason).toContain('超限');
  });
});

describe('runOverflowFallback · 降级换模型', () => {
  it('同一模型压缩后仍失败则按候选顺序降级', async () => {
    const stub = createRetryStub((modelId) => (modelId === 'model-a' ? 'fail' : 'ok'));
    let compacted = 0;

    const result = await runOverflowFallback({
      modelId: 'model-a',
      fallbackModelIds: ['model-b', 'model-c'],
      compact: async () => {
        compacted += 1;
        return 'compressed';
      },
      retry: stub.retry,
    });

    expect(result.resolved).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.finalModelId).toBe('model-b');
    expect(result.warning).toBeTruthy();
    expect(result.warning).toContain('model-b');
    expect(stub.calls).toEqual(['model-a', 'model-a', 'model-b']);
    expect(compacted).toBe(2);
    expect(result.attempts.map((item) => item.modelId)).toEqual(['model-a', 'model-a']);
  });

  it('首个降级候选失败后继续尝试下一个候选', async () => {
    const stub = createRetryStub((modelId) => (modelId === 'model-c' ? 'ok' : 'fail'));

    const result = await runOverflowFallback({
      modelId: 'model-a',
      fallbackModelIds: ['model-b', 'model-c'],
      compact: async () => 'compressed',
      retry: stub.retry,
    });

    expect(result.resolved).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.finalModelId).toBe('model-c');
    expect(stub.calls).toEqual(['model-a', 'model-a', 'model-b', 'model-c']);
    expect(result.attempts.map((item) => item.modelId)).toEqual(['model-a', 'model-a', 'model-b']);
  });
});

describe('runOverflowFallback · 全链路失败', () => {
  it('全部候选失败时给出告警且保留尝试链', async () => {
    const stub = createRetryStub(() => 'fail');

    const result = await runOverflowFallback({
      modelId: 'model-a',
      fallbackModelIds: ['model-b'],
      compact: async () => 'compressed',
      retry: stub.retry,
    });

    expect(result.resolved).toBe(false);
    expect(result.degraded).toBe(true);
    expect(result.warning).toBeTruthy();
    expect(result.warning).toContain('model-a');
    expect(result.warning).toContain('model-b');
    expect(result.attempts.map((item) => item.modelId)).toEqual(['model-a', 'model-a', 'model-b']);
  });

  it('无降级候选且全失败时告警保留尝试链', async () => {
    const stub = createRetryStub(() => 'fail');

    const result = await runOverflowFallback({
      modelId: 'model-a',
      compact: async () => 'compressed',
      retry: stub.retry,
    });

    expect(result.resolved).toBe(false);
    expect(result.degraded).toBe(false);
    expect(result.finalModelId).toBe('model-a');
    expect(result.warning).toBeTruthy();
    expect(result.attempts).toHaveLength(2);
  });

  it('压缩失败时仍继续重试并把压缩错误写入尝试链', async () => {
    const stub = createRetryStub(() => 'fail');

    const result = await runOverflowFallback({
      modelId: 'model-a',
      compact: async () => {
        throw new Error('压缩器不可用');
      },
      retry: stub.retry,
    });

    expect(result.resolved).toBe(false);
    expect(result.attempts.some((item) => item.reason.includes('压缩器不可用'))).toBe(true);
  });

  it('候选列表中的重复项与首选模型不会重复尝试', async () => {
    const stub = createRetryStub(() => 'fail');

    const result = await runOverflowFallback({
      modelId: 'model-a',
      fallbackModelIds: ['model-a', 'model-b', 'model-b'],
      compact: async () => 'compressed',
      retry: stub.retry,
    });

    expect(stub.calls).toEqual(['model-a', 'model-a', 'model-b']);
    expect(result.attempts.map((item) => item.modelId)).toEqual(['model-a', 'model-a', 'model-b']);
  });
});

describe('overflow attempt plan helpers', () => {
  it('构造统一计划：首选在前、候选去重保序', () => {
    expect(buildOverflowAttemptPlan('model-a', ['model-b', 'model-a', 'model-b', 'model-c'])).toEqual([
      'model-a',
      'model-b',
      'model-c',
    ]);
    expect(buildOverflowAttemptPlan('model-a')).toEqual(['model-a']);
  });

  it('按计划顺序返回下一个未尝试模型', () => {
    const plan = ['model-a', 'model-b', 'model-c'];
    expect(pickNextOverflowModel(plan, ['model-a'])).toBe('model-b');
    expect(pickNextOverflowModel(plan, ['model-a', 'model-b'])).toBe('model-c');
    expect(pickNextOverflowModel(plan, ['model-a', 'model-b', 'model-c'])).toBeUndefined();
  });

  it('追加失败尝试并渲染含每个失败原因的尝试链', () => {
    const first = appendOverflowAttempt(undefined, { modelId: 'model-a', reason: '超限' });
    const second = appendOverflowAttempt(first, { modelId: 'model-b', reason: '压缩失败' });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(2);
    const warning = buildOverflowExhaustedWarning(second);
    expect(warning).toContain('model-a: 超限');
    expect(warning).toContain('model-b: 压缩失败');
  });
});

/**
 * @jest-environment node
 */
// info 关思考探测接线：编码映射 / 学习型 disable 消费 / 门控探测 / force 只读缓存 / 缓存写回
import {
  prepareThinkingOffCapability,
  resetThinkingOffCacheForTesting,
  resolveLearnedThinkingDisableMode,
  resolveThinkingOffLearn,
  toThinkingDisableCapability,
} from '../thinkingOffWiringCore';
import type { ThinkingCapability, ThinkingDisableMode } from '../thinkingCapabilityCore';
import type {
  OmpThinkingOffGateInput,
  OmpThinkingOffRunner,
} from '../../../aiHelper/ai/provider/omp/thinkingOffProbe';

const NOW = 1_700_000_000_000;

// info 关思考门控基线（dialect 未验证 + 关思考）
const GATE: OmpThinkingOffGateInput = {
  api: 'openai-completions',
  reasoning: true,
  dialectUnverified: true,
  disableReasoning: true,
};

// info 新鲜关闭半区缓存
function cachedDisable(mode: ThinkingDisableMode): ThinkingCapability {
  return {
    disable: {
      checkedAt: NOW,
      mode,
      attempts: [],
    },
  };
}

describe('toThinkingDisableCapability', () => {
  it('胜出编码映射为关闭模式，未映射编码记为 none', () => {
    const mapped = toThinkingDisableCapability({
      checkedAt: NOW,
      encoding: 'chat-template-thinking-false',
      attempts: [
        { encoding: 'none-effort', accepted: false, observed: false },
        { encoding: 'chat-template-thinking-false', accepted: true, observed: false },
      ],
    });
    expect(mapped.mode).toBe('chat-template-thinking-false');
    expect(mapped.attempts).toEqual([
      { mode: 'none-effort', accepted: false, observed: false },
      { mode: 'chat-template-thinking-false', accepted: true, observed: false },
    ]);

    const none = toThinkingDisableCapability({
      checkedAt: NOW,
      encoding: 'none',
      attempts: [],
      partial: true,
    });
    expect(none.mode).toBe('none');
    expect(none.partial).toBe(true);
  });
});

describe('resolveLearnedThinkingDisableMode', () => {
  it('旧单形（仅 enable）回填后无关闭模式', () => {
    expect(
      resolveLearnedThinkingDisableMode(
        {
          enable: {
            checkedAt: NOW,
            format: 'openai',
            efforts: ['high'],
            observed: true,
            attempts: [],
          },
        },
        NOW,
      ),
    ).toBeUndefined();
  });

  it('新鲜关闭半区返回可消费模式，none/过期返回 undefined', () => {
    expect(resolveLearnedThinkingDisableMode(cachedDisable('none-effort'), NOW)).toBe(
      'none-effort',
    );
    expect(resolveLearnedThinkingDisableMode(cachedDisable('none'), NOW)).toBeUndefined();
    const stale = resolveLearnedThinkingDisableMode(
      { disable: { checkedAt: NOW - 31 * 24 * 60 * 60 * 1000, mode: 'omit', attempts: [] } },
      NOW,
    );
    expect(stale).toBeUndefined();
    expect(resolveLearnedThinkingDisableMode(null, NOW)).toBeUndefined();
  });
});

describe('resolveThinkingOffLearn', () => {
  it('forceReasoningOff 只读缓存，绝不探测', async () => {
    const runner: OmpThinkingOffRunner = jest.fn(async () => ({ statusCode: 200 }));
    const result = await resolveThinkingOffLearn({
      gate: { ...GATE, forceReasoningOff: true },
      cached: cachedDisable('none-effort'),
      runAttempt: runner,
      now: NOW,
    });
    expect(result.probed).toBe(false);
    expect(result.disableMode).toBe('none-effort');
    expect(runner).not.toHaveBeenCalled();
  });

  it('有新鲜缓存时直接消费，不再探测', async () => {
    const runner: OmpThinkingOffRunner = jest.fn(async () => ({ statusCode: 200 }));
    const result = await resolveThinkingOffLearn({
      gate: GATE,
      cached: cachedDisable('omit'),
      runAttempt: runner,
      now: NOW,
    });
    expect(result.disableMode).toBe('omit');
    expect(result.probed).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  it('门控未命中（dialect 已验证）不探测', async () => {
    const runner: OmpThinkingOffRunner = jest.fn(async () => ({ statusCode: 200 }));
    const result = await resolveThinkingOffLearn({
      gate: { ...GATE, dialectUnverified: false },
      runAttempt: runner,
      now: NOW,
    });
    expect(result.probed).toBe(false);
    expect(result.disableMode).toBeUndefined();
    expect(runner).not.toHaveBeenCalled();
  });

  it('门控命中无执行器时仅返回缓存', async () => {
    const result = await resolveThinkingOffLearn({ gate: GATE, now: NOW });
    expect(result.probed).toBe(false);
    expect(result.capability).toBeUndefined();
  });

  it('门控命中：首个被接受且无推理观测的编码胜出并合入双向结构', async () => {
    const runner: OmpThinkingOffRunner = async ({ encoding }) => {
      if (encoding === 'none-effort') return { statusCode: 200, reasoningTokens: 6 };
      if (encoding === 'chat-template-thinking-false') {
        return { statusCode: 200, reasoningTokens: 0 };
      }
      return { statusCode: 400 };
    };
    const result = await resolveThinkingOffLearn({
      gate: GATE,
      runAttempt: runner,
      now: NOW,
    });
    expect(result.probed).toBe(true);
    expect(result.disableMode).toBe('chat-template-thinking-false');
    expect(result.capability?.disable?.mode).toBe('chat-template-thinking-false');
  });

  it('全部观测到推理时胜出 none，不产生可消费模式', async () => {
    const runner: OmpThinkingOffRunner = async () => ({
      statusCode: 200,
      reasoningTokens: 3,
    });
    const result = await resolveThinkingOffLearn({
      gate: GATE,
      runAttempt: runner,
      now: NOW,
    });
    expect(result.capability?.disable?.mode).toBe('none');
    expect(result.disableMode).toBeUndefined();
  });
});

describe('prepareThinkingOffCapability', () => {
  beforeEach(() => resetThinkingOffCacheForTesting());

  it('首轮探测写回缓存，次轮直接消费缓存', async () => {
    let calls = 0;
    const runner: OmpThinkingOffRunner = async () => {
      calls += 1;
      return { statusCode: 200, reasoningTokens: 0 };
    };
    const first = await prepareThinkingOffCapability({
      cacheKey: 'k',
      gate: GATE,
      runAttempt: runner,
    });
    expect(first.probed).toBe(true);
    expect(first.disableMode).toBe('none-effort');

    const secondCalls = calls;
    const second = await prepareThinkingOffCapability({
      cacheKey: 'k',
      gate: GATE,
      runAttempt: runner,
    });
    expect(second.probed).toBe(false);
    expect(second.disableMode).toBe('none-effort');
    expect(calls).toBe(secondCalls);
  });
});

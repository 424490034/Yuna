/**
 * 思考关闭探测单测：并发编码、首个被接受且无推理胜出、force 只用缓存、dialect 门控
 */
import {
  OMP_THINKING_OFF_CANDIDATES,
  resolveOmpThinkingOff,
  resolveOmpThinkingOffEncodings,
  runOmpThinkingOffProbe,
  shouldProbeOmpThinkingOff,
  type OmpThinkingOffRunner,
} from '../thinkingOffProbe';

describe('resolveOmpThinkingOffEncodings', () => {
  it('resolved 置顶去重，缺省返回全部候选', () => {
    expect(resolveOmpThinkingOffEncodings()).toEqual([...OMP_THINKING_OFF_CANDIDATES]);
    expect(resolveOmpThinkingOffEncodings('none-effort')).toEqual([
      'none-effort',
      'chat-template-thinking-false',
      'qwen-enable-thinking-false',
      'openrouter-enabled-false',
    ]);
    expect(resolveOmpThinkingOffEncodings('resolved')).toEqual([
      'resolved',
      ...OMP_THINKING_OFF_CANDIDATES,
    ]);
  });
});

describe('shouldProbeOmpThinkingOff 门控', () => {
  const base = {
    api: 'openai-completions',
    reasoning: true,
    dialectUnverified: true,
    disableReasoning: true,
  };

  it('仅 dialect 未定的 chat-completions 关思考请求探测', () => {
    expect(shouldProbeOmpThinkingOff(base)).toBe(true);
  });

  it('非关思考 / 非推理 / 非 chat-completions / 已验证方言均不探测', () => {
    expect(shouldProbeOmpThinkingOff({ ...base, disableReasoning: false })).toBe(false);
    expect(shouldProbeOmpThinkingOff({ ...base, reasoning: false })).toBe(false);
    expect(shouldProbeOmpThinkingOff({ ...base, api: 'anthropic-messages' })).toBe(false);
    expect(shouldProbeOmpThinkingOff({ ...base, dialectUnverified: false })).toBe(false);
  });

  it('forceReasoningOff 永不探测', () => {
    expect(shouldProbeOmpThinkingOff({ ...base, forceReasoningOff: true })).toBe(false);
  });
});

describe('runOmpThinkingOffProbe', () => {
  it('首个被接受且无推理观测的编码胜出', async () => {
    const runner: OmpThinkingOffRunner = async ({ encoding }) => {
      if (encoding === 'none-effort') return { statusCode: 200, reasoningTokens: 8 };
      if (encoding === 'chat-template-thinking-false') {
        return { statusCode: 200, reasoningTokens: 0 };
      }
      return { statusCode: 400 };
    };
    const result = await runOmpThinkingOffProbe({ runAttempt: runner });
    expect(result?.encoding).toBe('chat-template-thinking-false');
    expect(result?.attempts).toHaveLength(4);
    expect(result?.partial).toBeUndefined();
  });

  it('resolved 编码置顶优先胜出', async () => {
    const runner: OmpThinkingOffRunner = async () => ({ statusCode: 200, reasoningTokens: 0 });
    const result = await runOmpThinkingOffProbe({ resolved: 'resolved', runAttempt: runner });
    expect(result?.encoding).toBe('resolved');
  });

  it('全部仍观测到推理 → none', async () => {
    const runner: OmpThinkingOffRunner = async () => ({ statusCode: 200, reasoningTokens: 3 });
    const result = await runOmpThinkingOffProbe({ runAttempt: runner });
    expect(result?.encoding).toBe('none');
  });

  it('有候选未完成且无胜出 → partial；全部未完成 → undefined', async () => {
    let call = 0;
    const partly: OmpThinkingOffRunner = async () => {
      call += 1;
      if (call === 1) throw new Error('network down');
      return { statusCode: 400 };
    };
    const partial = await runOmpThinkingOffProbe({ runAttempt: partly });
    expect(partial?.encoding).toBe('none');
    expect(partial?.partial).toBe(true);

    const allDown: OmpThinkingOffRunner = async () => {
      throw new Error('network down');
    };
    expect(await runOmpThinkingOffProbe({ runAttempt: allDown })).toBeUndefined();
  });
});

describe('resolveOmpThinkingOff', () => {
  const gate = {
    api: 'openai-completions',
    reasoning: true,
    dialectUnverified: true,
    disableReasoning: true,
  };
  const cached = {
    checkedAt: Date.now(),
    encoding: 'none-effort' as const,
    attempts: [],
  };

  it('forceReasoningOff 只用缓存，绝不探测', async () => {
    const runner: OmpThinkingOffRunner = jest.fn(async () => ({ statusCode: 200 }));
    const result = await resolveOmpThinkingOff({
      ...gate,
      forceReasoningOff: true,
      cached,
      runAttempt: runner,
    });
    expect(result).toBe(cached);
    expect(runner).not.toHaveBeenCalled();
  });

  it('未验证关思考请求缓存优先，缺失才探测', async () => {
    let calls = 0;
    const runner: OmpThinkingOffRunner = async () => {
      calls += 1;
      return { statusCode: 200, reasoningTokens: 0 };
    };
    expect(await resolveOmpThinkingOff({ ...gate, cached, runAttempt: runner })).toBe(cached);
    expect(calls).toBe(0);
    const probed = await resolveOmpThinkingOff({ ...gate, runAttempt: runner });
    expect(probed?.encoding).toBe('none-effort');
    expect(calls).toBe(4);
  });

  it('未命中门控不介入', async () => {
    const runner: OmpThinkingOffRunner = async () => ({ statusCode: 200 });
    expect(
      await resolveOmpThinkingOff({ ...gate, reasoning: false, runAttempt: runner }),
    ).toBeUndefined();
  });
});

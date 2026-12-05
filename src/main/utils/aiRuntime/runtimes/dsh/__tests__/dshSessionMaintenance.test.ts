/**
 * @jest-environment node
 */
// info dshSessionMaintenance 单元测试
// info 覆盖：溢出错误归类、自动压缩阈值解析、自动压缩编排器状态机

import {
  DshAutoCompaction,
  isContextOverflowError,
  isContextOverflowErrorText,
  resolveAutoCompactThresholdTokens,
  type DshAutoCompactionDeps,
} from '../dshSessionMaintenance';

// info 等待串行链上的微任务全部落地
const flushAsync = async (): Promise<void> => {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

// info 构建压缩完成事件（data 需满足 CompactionAnchorData 形状）
const compactionCompleteEvent = () => ({
  type: 'compaction-complete' as const,
  data: { trigger: 'auto' as const, completedAt: new Date().toISOString() },
});

// info 构建可注入的依赖 stub（各依赖均为 jest.fn 便于断言）
function createDeps(overrides: Partial<DshAutoCompactionDeps> = {}): DshAutoCompactionDeps {
  const defaults = {
    getContextUsage: jest.fn().mockResolvedValue({
      totalTokens: 100_000,
      maxTokens: 200_000,
      percentage: 50,
      model: 'test-model',
    }),
    getContextWindow: jest.fn().mockReturnValue(200_000),
    runCompact: jest.fn().mockResolvedValue(true),
    isTurnActive: jest.fn().mockReturnValue(false),
    onNotice: jest.fn(),
  };
  return { ...defaults, ...overrides } as unknown as DshAutoCompactionDeps;
}

// info 溢出错误文本归类
describe('isContextOverflowErrorText', () => {
  // info 测试用例: 各 provider 代表性溢出文案应命中
  it('各 provider 代表性溢出文案应命中', () => {
    expect(isContextOverflowErrorText('prompt is too long: 250000 tokens > 200000 maximum')).toBe(true);
    expect(isContextOverflowErrorText('This model\'s maximum context length is 131072 tokens')).toBe(true);
    expect(isContextOverflowErrorText('input length exceeds the context window')).toBe(true);
    expect(isContextOverflowErrorText('request_too_large: too many input tokens')).toBe(true);
    expect(isContextOverflowErrorText('model_context_window_exceeded')).toBe(true);
    expect(isContextOverflowErrorText('This request exceeds the limit of 65536 tokens')).toBe(true);
  });

  // info 测试用例: 裸 400/413 无响应体应命中
  it('裸 400/413 无响应体应命中', () => {
    expect(isContextOverflowErrorText('Request failed with status code 413 (no body)')).toBe(true);
    expect(isContextOverflowErrorText('400 (no body)')).toBe(true);
  });

  // info 测试用例: 非溢出错误不应命中
  it('非溢出错误不应命中', () => {
    expect(isContextOverflowErrorText('rate limit exceeded, retry after 30s')).toBe(false);
    expect(isContextOverflowErrorText('invalid api key')).toBe(false);
    expect(isContextOverflowErrorText('connection refused')).toBe(false);
    expect(isContextOverflowErrorText('')).toBe(false);
  });

  // info 测试用例: 家族兜底——未收录签名但携带「上下文主语 + 超限谓语」组合信号应命中
  it('家族兜底：未收录的上下文超限组合信号应命中', () => {
    expect(isContextOverflowErrorText('conversation exceeds the token limit for this endpoint')).toBe(true);
    expect(isContextOverflowErrorText('your request is too long for the selected model')).toBe(true);
    expect(isContextOverflowErrorText('input overflow: payload beyond model capacity')).toBe(true);
  });

  // info 测试用例: 家族兜底排除——限流/额度类文案不得因 token 字样误判溢出
  it('家族兜底排除：限流/额度类文案不误判', () => {
    expect(isContextOverflowErrorText('token rate limit exceeded, retry after 30s')).toBe(false);
    expect(isContextOverflowErrorText('TPM quota exhausted for this project')).toBe(false);
    expect(isContextOverflowErrorText('usage limit reached for tokens this month')).toBe(false);
  });
});

// info cause 链溢出归类
describe('isContextOverflowError', () => {
  // info 测试用例: Error message 命中
  it('Error message 命中', () => {
    expect(isContextOverflowError(new Error('prompt is too long'))).toBe(true);
  });

  // info 测试用例: cause 链深层命中
  it('cause 链深层命中', () => {
    const root = new Error('exceeds the context window');
    const wrapper = new Error('请求失败', { cause: root });
    expect(isContextOverflowError(wrapper)).toBe(true);
  });

  // info 测试用例: 循环 cause 链应防环不挂死
  it('循环 cause 链应防环不挂死', () => {
    const loop: { message: string; cause?: unknown } = { message: 'ordinary failure' };
    loop.cause = loop;
    expect(isContextOverflowError(loop)).toBe(false);
  });

  // info 测试用例: 非溢出错误与裸字符串
  it('非溢出错误与裸字符串', () => {
    expect(isContextOverflowError(new Error('boom'))).toBe(false);
    expect(isContextOverflowError('exceeds the context window')).toBe(true);
    expect(isContextOverflowError(null)).toBe(false);
  });

  // info 测试用例: 结构化错误码命中溢出
  it('结构化错误码命中溢出', () => {
    expect(
      isContextOverflowError({
        status: 400,
        code: 'context_length_exceeded',
        message: 'bad request',
      }),
    ).toBe(true);
    expect(
      isContextOverflowError({
        status: 400,
        code: 'model_context_window_exceeded',
      }),
    ).toBe(true);
  });

  // info 测试用例: 429/402 否决文本误判
  it('429/402 否决文本误判', () => {
    expect(
      isContextOverflowError({ status: 429, message: 'prompt is too long' }),
    ).toBe(false);
    expect(
      isContextOverflowError({ status: 402, message: 'prompt is too long' }),
    ).toBe(false);
  });
});

// info 自动压缩阈值解析
describe('阈值解析', () => {
  // info 测试用例: 压缩阈值 = 窗口−预留（≈85% 窗口，与渲染层计量条 shared 公式同刻度）
  it('压缩阈值 = 窗口−预留', () => {
    // info 200k 窗口：预留 15%=30000 → 170000
    expect(resolveAutoCompactThresholdTokens(200_000)).toBe(170_000);
    // info 128k 窗口：预留 19200 → 108800
    expect(resolveAutoCompactThresholdTokens(128_000)).toBe(108_800);
    // info 10k 极小窗口：预留回退 1500 → 8500
    expect(resolveAutoCompactThresholdTokens(10_000)).toBe(8_500);
  });

  // info 测试用例: 传入输出上限时先扣减摘要输出预留再套用同一公式
  it('传入输出上限时先扣减摘要输出预留', () => {
    // info 200k 窗口 + 8192 输出上限：有效窗口 191808，预留 28771 → 163037
    expect(resolveAutoCompactThresholdTokens(200_000, 8_192)).toBe(163_037);
  });

  // info 测试用例: 非法窗口返回 0
  it('非法窗口返回 0', () => {
    expect(resolveAutoCompactThresholdTokens(0)).toBe(0);
    expect(resolveAutoCompactThresholdTokens(-5)).toBe(0);
    expect(resolveAutoCompactThresholdTokens(Number.NaN)).toBe(0);
  });
});

// info 自动压缩编排器状态机
describe('DshAutoCompaction', () => {
  // info 测试用例: 低于阈值不派发压缩
  it('低于阈值不派发压缩', async () => {
    const deps = createDeps();
    const compaction = new DshAutoCompaction(deps);

    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).not.toHaveBeenCalled();
  });

  // info 测试用例: 达到阈值派发压缩
  it('达到阈值派发压缩', async () => {
    const deps = createDeps({
      getContextUsage: jest.fn().mockResolvedValue({ totalTokens: 180_000, maxTokens: 200_000 }),
    });
    const compaction = new DshAutoCompaction(deps);

    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).toHaveBeenCalledTimes(1);
  });

  // info 测试用例: 用量不可用（null）不派发
  it('用量不可用（null）不派发', async () => {
    const deps = createDeps({ getContextUsage: jest.fn().mockResolvedValue(null) });
    const compaction = new DshAutoCompaction(deps);

    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).not.toHaveBeenCalled();
  });

  // info 测试用例: 轮次活跃时跳过检查
  it('轮次活跃时跳过检查', async () => {
    const deps = createDeps({
      getContextUsage: jest.fn().mockResolvedValue({ totalTokens: 180_000, maxTokens: 200_000 }),
      isTurnActive: jest.fn().mockReturnValue(true),
    });
    const compaction = new DshAutoCompaction(deps);

    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.getContextUsage).not.toHaveBeenCalled();
    expect(deps.runCompact).not.toHaveBeenCalled();
  });

  // info 测试用例: in-flight 期间不重复派发（compaction-start 后）
  it('in-flight 期间不重复派发（compaction-start 后）', async () => {
    const deps = createDeps({
      getContextUsage: jest.fn().mockResolvedValue({ totalTokens: 180_000, maxTokens: 200_000 }),
      now: jest.fn(() => 0),
    });
    const compaction = new DshAutoCompaction(deps);

    compaction.handleCompactionEvent({ type: 'compaction-start', data: { trigger: 'auto' } });
    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).not.toHaveBeenCalled();
  });

  // info 测试用例: in-flight 超时后允许重新派发
  it('in-flight 超时后允许重新派发', async () => {
    let currentTime = 0;
    const deps = createDeps({
      getContextUsage: jest.fn().mockResolvedValue({ totalTokens: 180_000, maxTokens: 200_000 }),
      now: jest.fn(() => currentTime),
    });
    const compaction = new DshAutoCompaction(deps);

    // info 模拟悬挂的 in-flight（6 分钟前开始且无收口事件）
    compaction.handleCompactionEvent({ type: 'compaction-start', data: { trigger: 'auto' } });
    currentTime += 6 * 60 * 1000;

    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).toHaveBeenCalledTimes(1);
  });

  // info 测试用例: 压缩完成后失败计数清零且可再次派发
  it('压缩完成后失败计数清零且可再次派发', async () => {
    const deps = createDeps({
      getContextUsage: jest.fn().mockResolvedValue({ totalTokens: 180_000, maxTokens: 200_000 }),
    });
    const compaction = new DshAutoCompaction(deps);

    // info 第一轮：派发并完成
    compaction.checkAfterTurn();
    await flushAsync();
    compaction.handleCompactionEvent(compactionCompleteEvent());

    // info 第二轮：用量仍超阈值（模拟压缩尚未生效），可再次派发
    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).toHaveBeenCalledTimes(2);
  });

  // info 测试用例: 派发失败累计失败，连续 3 次放弃并提示
  it('派发失败累计失败，连续 3 次放弃并提示', async () => {
    const deps = createDeps({
      getContextUsage: jest.fn().mockResolvedValue({ totalTokens: 180_000, maxTokens: 200_000 }),
      runCompact: jest.fn().mockResolvedValue(false),
    });
    const compaction = new DshAutoCompaction(deps);

    compaction.checkAfterTurn();
    await flushAsync();
    compaction.checkAfterTurn();
    await flushAsync();
    expect(deps.onNotice).not.toHaveBeenCalled();

    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).toHaveBeenCalledTimes(3);
    expect(deps.onNotice).toHaveBeenCalledWith(expect.stringContaining('/compact'));

    // info 放弃后不再派发
    compaction.checkAfterTurn();
    await flushAsync();
    expect(deps.runCompact).toHaveBeenCalledTimes(3);
  });

  // info 测试用例: 压缩错误事件累计失败，连续 3 次放弃
  it('压缩错误事件累计失败，连续 3 次放弃', async () => {
    const deps = createDeps();
    const compaction = new DshAutoCompaction(deps);

    compaction.handleCompactionEvent({ type: 'compaction-error', data: { error: new Error('x') } });
    compaction.handleCompactionEvent({ type: 'compaction-error', data: { error: new Error('x') } });
    expect(deps.onNotice).not.toHaveBeenCalled();

    compaction.handleCompactionEvent({ type: 'compaction-error', data: { error: new Error('x') } });
    expect(deps.onNotice).toHaveBeenCalledTimes(1);
  });

  // info 测试用例: 压缩完成重置失败计数
  it('压缩完成重置失败计数', async () => {
    const deps = createDeps();
    const compaction = new DshAutoCompaction(deps);

    compaction.handleCompactionEvent({ type: 'compaction-error', data: { error: new Error('x') } });
    compaction.handleCompactionEvent({ type: 'compaction-error', data: { error: new Error('x') } });
    compaction.handleCompactionEvent(compactionCompleteEvent());
    compaction.handleCompactionEvent({ type: 'compaction-error', data: { error: new Error('x') } });
    compaction.handleCompactionEvent({ type: 'compaction-error', data: { error: new Error('x') } });

    expect(deps.onNotice).not.toHaveBeenCalled();
  });

  // info 测试用例: 溢出错误触发恢复压缩并提示
  it('溢出错误触发恢复压缩并提示', async () => {
    const deps = createDeps();
    const compaction = new DshAutoCompaction(deps);

    compaction.handleTurnError(new Error('prompt is too long: 250000 tokens'));
    await flushAsync();

    expect(deps.runCompact).toHaveBeenCalledTimes(1);
    expect(deps.onNotice).toHaveBeenCalledWith(expect.stringContaining('上下文溢出'));
  });

  // info 测试用例: 非溢出错误不触发压缩
  it('非溢出错误不触发压缩', async () => {
    const deps = createDeps();
    const compaction = new DshAutoCompaction(deps);

    compaction.handleTurnError(new Error('rate limit exceeded'));
    await flushAsync();

    expect(deps.runCompact).not.toHaveBeenCalled();
    expect(deps.onNotice).not.toHaveBeenCalled();
  });

  // info 测试用例: 签名内容拒绝优先于溢出归类（同文案本应命中溢出）
  it('签名内容拒绝不触发 dsh 溢出压缩', async () => {
    const deps = createDeps();
    const compaction = new DshAutoCompaction(deps);

    compaction.handleTurnError(
      new Error(
        '400 immutable latest thinking content was modified; input is too long for requested model',
      ),
      'anthropic-messages',
    );
    await flushAsync();

    expect(deps.runCompact).not.toHaveBeenCalled();
    expect(deps.onNotice).not.toHaveBeenCalled();
  });

  // info 测试用例: 非 anthropic 协议不套用签名拒绝，同文案仍按溢出恢复
  it('非 anthropic 协议不套用签名拒绝', async () => {
    const deps = createDeps();
    const compaction = new DshAutoCompaction(deps);

    compaction.handleTurnError(
      new Error(
        '400 immutable latest thinking content was modified; input is too long for requested model',
      ),
      'openai-responses',
    );
    await flushAsync();

    expect(deps.runCompact).toHaveBeenCalledTimes(1);
  });

  // info 测试用例: dispose 后不再派发
  it('dispose 后不再派发', async () => {
    const deps = createDeps({
      getContextUsage: jest.fn().mockResolvedValue({ totalTokens: 180_000, maxTokens: 200_000 }),
    });
    const compaction = new DshAutoCompaction(deps);

    compaction.dispose();
    compaction.checkAfterTurn();
    await flushAsync();

    expect(deps.runCompact).not.toHaveBeenCalled();
  });
});

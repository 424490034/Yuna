/**
 * failureAttributionCore 单测
 *
 * 覆盖三维归因（环境 / 工具 / 模型）、模型类细分（4xx / 429 / 5xx / 超时 / 额度）、
 * 归因判定顺序（环境优先于工具）与建议可执行性、单行输出格式。
 */
import {
  attributeFailure,
  formatFailureAttribution,
  type FailureAttribution,
  type FailureAttributionInput,
} from '../failureAttributionCore';

/** 构造归因输入的便捷工厂 */
function makeInput(overrides: Partial<FailureAttributionInput> = {}): FailureAttributionInput {
  return {
    message: '',
    ...overrides,
  };
}

/** 断言归因结果至少给出一条非空建议 */
function expectHasSuggestions(attribution: FailureAttribution): void {
  expect(Array.isArray(attribution.suggestions)).toBe(true);
  expect(attribution.suggestions.length).toBeGreaterThan(0);
  for (const suggestion of attribution.suggestions) {
    expect(typeof suggestion).toBe('string');
    expect(suggestion.trim().length).toBeGreaterThan(0);
  }
}

describe('attributeFailure · 环境维度', () => {
  it('路径不存在线索归为环境维度', () => {
    const attribution = attributeFailure(
      makeInput({
        message: '文件读取失败',
        environmentHints: ['ENOENT: no such file or directory'],
      }),
    );
    expect(attribution.dimension).toBe('environment');
    expect(attribution.label).toBe('env.path-missing');
    expectHasSuggestions(attribution);
  });

  it('权限不足线索归为环境维度', () => {
    const attribution = attributeFailure(
      makeInput({ message: '写入失败', environmentHints: ['EACCES: permission denied'] }),
    );
    expect(attribution.dimension).toBe('environment');
    expect(attribution.label).toBe('env.permission-denied');
    expectHasSuggestions(attribution);
  });

  it('磁盘空间不足线索归为环境维度', () => {
    const attribution = attributeFailure(
      makeInput({ message: '落盘失败', environmentHints: ['ENOSPC: no space left on device'] }),
    );
    expect(attribution.dimension).toBe('environment');
    expect(attribution.label).toBe('env.disk-full');
    expectHasSuggestions(attribution);
  });

  it('网络不可达线索归为环境维度', () => {
    const attribution = attributeFailure(
      makeInput({ message: '请求失败', environmentHints: ['ECONNREFUSED: connection refused'] }),
    );
    expect(attribution.dimension).toBe('environment');
    expect(attribution.label).toBe('env.network-unreachable');
    expectHasSuggestions(attribution);
  });

  it('错误码本身命中环境线索时同样归为环境维度', () => {
    const attribution = attributeFailure(makeInput({ message: '命令失败', code: 'ENOENT' }));
    expect(attribution.dimension).toBe('environment');
    expect(attribution.label).toBe('env.path-missing');
  });

  it('环境维度优先于工具维度判定', () => {
    const attribution = attributeFailure(
      makeInput({
        message: '工具调用失败',
        toolName: 'read_file',
        environmentHints: ['ENOENT: no such file or directory'],
      }),
    );
    expect(attribution.dimension).toBe('environment');
  });
});

describe('attributeFailure · 工具维度', () => {
  it('存在工具名时归为工具维度', () => {
    const attribution = attributeFailure(
      makeInput({ message: '工具执行异常', toolName: 'grep' }),
    );
    expect(attribution.dimension).toBe('tool');
    expect(attribution.label).toBe('tool.execution-failed');
    expectHasSuggestions(attribution);
  });

  it('无工具名但消息含工具执行特征时归为工具维度', () => {
    const attribution = attributeFailure(makeInput({ message: '工具执行失败：grep 退出码 2' }));
    expect(attribution.dimension).toBe('tool');
    expect(attribution.label).toBe('tool.execution-failed');
    expectHasSuggestions(attribution);
  });

  it('工具维度优先于模型维度判定', () => {
    const attribution = attributeFailure(
      makeInput({ message: '工具执行失败', toolName: 'bash', status: 500 }),
    );
    expect(attribution.dimension).toBe('tool');
  });
});

describe('attributeFailure · 模型维度', () => {
  it('4xx 归为客户端错误且不可重试', () => {
    const attribution = attributeFailure(
      makeInput({ message: 'invalid request payload', status: 400 }),
    );
    expect(attribution.dimension).toBe('model');
    expect(attribution.label).toBe('model.client-error');
    expect(attribution.retryable).toBe(false);
    expectHasSuggestions(attribution);
  });

  it('401 同样归为不可重试的客户端错误', () => {
    const attribution = attributeFailure(makeInput({ message: 'unauthorized', status: 401 }));
    expect(attribution.label).toBe('model.client-error');
    expect(attribution.retryable).toBe(false);
  });

  it('429 归为限流且可重试并给出退避建议', () => {
    const attribution = attributeFailure(makeInput({ message: 'rate limited', status: 429 }));
    expect(attribution.dimension).toBe('model');
    expect(attribution.label).toBe('model.rate-limited');
    expect(attribution.retryable).toBe(true);
    expect(attribution.suggestions.join(' ')).toMatch(/退避/);
    expectHasSuggestions(attribution);
  });

  it('5xx 归为服务端错误且可重试', () => {
    const attribution = attributeFailure(
      makeInput({ message: 'internal server error', status: 500 }),
    );
    expect(attribution.dimension).toBe('model');
    expect(attribution.label).toBe('model.server-error');
    expect(attribution.retryable).toBe(true);
    expectHasSuggestions(attribution);
  });

  it('超时归为可重试', () => {
    const attribution = attributeFailure(makeInput({ message: 'request aborted', timedOut: true }));
    expect(attribution.dimension).toBe('model');
    expect(attribution.label).toBe('model.timeout');
    expect(attribution.retryable).toBe(true);
    expectHasSuggestions(attribution);
  });

  it('额度不足不可重试且建议更换模型', () => {
    const attribution = attributeFailure(
      makeInput({ message: 'insufficient quota', quotaExceeded: true, status: 429 }),
    );
    expect(attribution.dimension).toBe('model');
    expect(attribution.label).toBe('model.quota-exceeded');
    expect(attribution.retryable).toBe(false);
    expect(attribution.suggestions.join(' ')).toMatch(/模型/);
  });

  it('无限流、无限额、未知来源时落到模型兜底且置信度偏低', () => {
    const attribution = attributeFailure(makeInput({ message: 'unknown failure' }));
    expect(attribution.dimension).toBe('model');
    expect(attribution.label).toBe('model.unknown');
    expect(attribution.confidence).toBeLessThan(0.6);
    expectHasSuggestions(attribution);
  });
});

describe('attributeFailure · 结论质量', () => {
  it('每条归因都至少给出一条可执行建议', () => {
    const cases: FailureAttributionInput[] = [
      makeInput({ message: 'x', environmentHints: ['ENOENT'] }),
      makeInput({ message: 'x', environmentHints: ['EACCES'] }),
      makeInput({ message: 'x', environmentHints: ['ENOSPC'] }),
      makeInput({ message: 'x', environmentHints: ['ECONNREFUSED'] }),
      makeInput({ message: 'x', toolName: 'bash' }),
      makeInput({ message: 'x', status: 400 }),
      makeInput({ message: 'x', status: 429 }),
      makeInput({ message: 'x', status: 503 }),
      makeInput({ message: 'x', timedOut: true }),
      makeInput({ message: 'x', quotaExceeded: true }),
      makeInput({ message: '' }),
    ];
    for (const input of cases) {
      const attribution = attributeFailure(input);
      expectHasSuggestions(attribution);
      expect(attribution.message.trim().length).toBeGreaterThan(0);
      expect(attribution.confidence).toBeGreaterThan(0);
      expect(attribution.confidence).toBeLessThanOrEqual(1);
    }
  });

  it('维度仅落在工具、模型、环境三类', () => {
    const attribution = attributeFailure(makeInput({ message: 'boom', toolName: 'bash' }));
    expect(['tool', 'model', 'environment']).toContain(attribution.dimension);
  });
});

describe('formatFailureAttribution', () => {
  it('输出单行文本且含维度、标签与首条建议', () => {
    const attribution = attributeFailure(
      makeInput({ message: '文件读取失败', environmentHints: ['ENOENT: no such file or directory'] }),
    );
    const text = formatFailureAttribution(attribution);
    expect(text).not.toContain('\n');
    expect(text).toContain('环境');
    expect(text).toContain(attribution.label);
    expect(text).toContain(attribution.suggestions[0]);
  });

  it('建议缺失时给出兜底动作', () => {
    const text = formatFailureAttribution({
      dimension: 'model',
      label: 'model.unknown',
      message: '未知失败',
      suggestions: [],
      retryable: true,
      confidence: 0.3,
    });
    expect(text).toContain('model.unknown');
    expect(text).not.toContain('\n');
  });

  it('原始错误信息中的换行不会破坏单行输出', () => {
    const attribution = attributeFailure(makeInput({ message: '第一行\n第二行' }));
    const text = formatFailureAttribution(attribution);
    expect(text).not.toContain('\n');
  });
});

describe('attributeFailure · provider 统一分类接入', () => {
  it('显式 refusal 结束明细归为内容拒绝且不可重试', () => {
    const attribution = attributeFailure(
      makeInput({ message: 'stopped', stopReason: 'error', stopType: 'refusal' }),
    );
    expect(attribution.dimension).toBe('model');
    expect(attribution.label).toBe('model.content-refusal');
    expect(attribution.retryable).toBe(false);
    expect(attribution.providerFailureKind).toBe('content_refusal');
    expect(attribution.refusal).toBe(true);
    expectHasSuggestions(attribution);
  });

  it('强内容安全文案归为内容拒绝', () => {
    const attribution = attributeFailure(makeInput({ message: 'blocked by content policy' }));
    expect(attribution.label).toBe('model.content-refusal');
    expect(attribution.refusal).toBe(true);
  });

  it('限流、鉴权、余额与未知仅补充分类不改变既有标签', () => {
    const limited = attributeFailure(makeInput({ message: 'rate limited', status: 429 }));
    expect(limited.label).toBe('model.rate-limited');
    expect(limited.providerFailureKind).toBe('rate_limit');
    expect(limited.refusal).toBe(false);

    const auth = attributeFailure(makeInput({ message: 'unauthorized', status: 401 }));
    expect(auth.label).toBe('model.client-error');
    expect(auth.providerFailureKind).toBe('auth_failure');

    const balance = attributeFailure(makeInput({ message: 'insufficient balance' }));
    expect(balance.label).toBe('model.quota-exceeded');
    expect(balance.providerFailureKind).toBe('insufficient_balance');

    const unknown = attributeFailure(makeInput({ message: 'unknown failure' }));
    expect(unknown.label).toBe('model.unknown');
    expect(unknown.providerFailureKind).toBe('unknown');
    expect(unknown.refusal).toBe(false);
  });

  it('connection refused 不被误判为内容拒绝', () => {
    const attribution = attributeFailure(makeInput({ message: 'ECONNREFUSED: connection refused' }));
    expect(attribution.label).not.toBe('model.content-refusal');
    expect(attribution.refusal).not.toBe(true);
  });
});

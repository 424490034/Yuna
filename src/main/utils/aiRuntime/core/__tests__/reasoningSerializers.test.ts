// info 推理序列化器测试
// info 覆盖：resolveReasoningInvocation 各 provider 分支、encodeReasoningInvocation 路径生成

import { encodeReasoningInvocation, resolveReasoningInvocation } from '../reasoningSerializers';
import type { ModelLike, ProviderLike } from '../modelPredicates';

// info 构造测试用 model
function makeModel(id: string, extra: Partial<ModelLike> = {}): ModelLike {
  return { id, name: id, ...extra };
}

// info 构造测试用 provider
function makeProvider(id: string): ProviderLike {
  return { id };
}

describe('resolveReasoningInvocation', () => {
  // info 无 reasoning 能力的模型 → kind=omit
  it('should return omit for non-reasoning model', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('gpt-3.5-turbo'),
      provider: makeProvider('openai'),
      reasoningEffort: 'high',
    });
    expect(result.kind).toBe('omit');
    expect(result.emissions).toEqual([]);
  });

  // info 关闭思考语义 → 对 Claude 返回 disabled thinking
  it('should return disabled thinking for Claude when effort is none', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('claude-sonnet-4'),
      provider: makeProvider('anthropic'),
      reasoningEffort: 'none',
    });
    expect(result.kind).toBe('off');
    expect(result.emissions).toContainEqual(
      expect.objectContaining({ target: 'thinking.type' }),
    );
  });

  // info OpenAI reasoning 模型 + high → reasoning_effort emission
  it('should emit reasoning_effort for OpenAI reasoning model', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('o3-mini'),
      provider: makeProvider('openai'),
      reasoningEffort: 'high',
    });
    expect(result.kind).toBe('effort');
    expect(result.effort).toBe('high');
    expect(result.emissions).toContainEqual({
      target: 'reasoning_effort',
      value: 'high',
    });
  });

  // info OpenAI reasoning + auto/default → omit（让模型用默认行为）
  it('should return omit for OpenAI reasoning with auto/default', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('o3-mini'),
      provider: makeProvider('openai'),
      reasoningEffort: 'auto',
    });
    expect(result.kind).toBe('omit');
  });

  // info Anthropic Claude 4.6 adaptive thinking → 无 budget_tokens
  it('should emit enabled thinking for Claude 4.6 without budget', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('claude-sonnet-4-6'),
      provider: makeProvider('anthropic'),
      reasoningEffort: 'high',
      maxTokens: 4096,
    });
    expect(result.kind).toBe('effort');
    const targets = result.emissions.map((e) => e.target);
    expect(targets).toContain('thinking.type');
    // info Claude 4.6 不应有 budget_tokens
    expect(targets).not.toContain('thinking.budget_tokens');
  });

  // info Anthropic Claude 3.7/4 → 包含 budget_tokens
  it('should emit thinking with budget_tokens for Claude 3.7+', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('claude-sonnet-4'),
      provider: makeProvider('anthropic'),
      reasoningEffort: 'medium',
      maxTokens: 8192,
    });
    expect(result.budgetTokens).toBeDefined();
    expect(typeof result.budgetTokens).toBe('number');
    const targets = result.emissions.map((e) => e.target);
    expect(targets).toContain('thinking.type');
    expect(targets).toContain('thinking.budget_tokens');
  });

  // info Gemini → thinkingConfig.thinkingBudget
  it('should emit thinkingConfig for Gemini', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('gemini-2.5-pro'),
      provider: makeProvider('google'),
      reasoningEffort: 'high',
      maxTokens: 8192,
    });
    expect(result.budgetTokens).toBeDefined();
    const targets = result.emissions.map((e) => e.target);
    expect(targets).toContain('thinkingConfig.thinkingBudget');
  });

  // info xAI Grok → xAI reasoning_effort
  it('should emit xai reasoning_effort for Grok-4', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('grok-4'),
      provider: makeProvider('xai'),
      reasoningEffort: 'high',
    });
    expect(result.kind).toBe('effort');
    expect(result.effort).toBe('high');
  });

  // info DeepSeek → reasoning_effort
  it('should emit reasoning_effort for DeepSeek', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('deepseek-reasoner'),
      provider: makeProvider('deepseek'),
      reasoningEffort: 'high',
    });
    expect(result.kind).toBe('effort');
    expect(result.effort).toBe('high');
  });

  // info Ollama + 支持思考的模型（非 DeepSeek，避免被 DeepSeek 分支先匹配）→ think=true
  it('should emit think=true for Ollama thinking model', () => {
    const result = resolveReasoningInvocation({
      model: makeModel('qwen3-32b'),
      provider: makeProvider('ollama'),
      reasoningEffort: 'high',
    });
    expect(result.kind).toBe('effort');
    expect(result.emissions).toContainEqual({ target: 'think', value: true });
  });
});

describe('encodeReasoningInvocation', () => {
  // info 空 emissions → 空对象
  it('should return empty object for omit invocation', () => {
    const encoded = encodeReasoningInvocation({
      kind: 'omit',
      selection: 'default',
      emissions: [],
    });
    expect(encoded).toEqual({});
  });

  // info 嵌套路径正确生成（thinking.type + thinking.budget_tokens）
  it('should build nested path for thinking.* emissions', () => {
    const encoded = encodeReasoningInvocation({
      kind: 'effort',
      selection: 'medium',
      budgetTokens: 4096,
      emissions: [
        { target: 'thinking.type', value: 'enabled' },
        { target: 'thinking.budget_tokens', value: 4096 },
      ],
    });
    expect(encoded).toEqual({
      thinking: {
        type: 'enabled',
        budget_tokens: 4096,
      },
    });
  });

  // info 顶层路径直接设置（reasoning_effort）
  it('should set top-level field for flat emission', () => {
    const encoded = encodeReasoningInvocation({
      kind: 'effort',
      selection: 'high',
      effort: 'high',
      emissions: [{ target: 'reasoning_effort', value: 'high' }],
    });
    expect(encoded).toEqual({ reasoning_effort: 'high' });
  });

  // info 深度嵌套路径（a.b.c）
  it('should build deeply nested path', () => {
    const encoded = encodeReasoningInvocation({
      kind: 'effort',
      selection: 'high',
      emissions: [{ target: 'thinkingConfig.thinkingBudget', value: 8192 }],
    });
    expect(encoded).toEqual({
      thinkingConfig: { thinkingBudget: 8192 },
    });
  });
});

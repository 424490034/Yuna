/**
 * @jest-environment node
 */
// info Build Agent Params 纯函数单元测试
// info 覆盖 composeStopWhen、resolveToolCallLimit、resolveKnowledgeBaseIds、
// info resolveReasoningMaxTokens、applyCallOverrides

import type { StopCondition, ToolSet } from 'ai';

import {
  applyCallOverrides,
  composeStopWhen,
  resolveKnowledgeBaseIds,
  resolveReasoningMaxTokens,
  resolveToolCallLimit,
} from '../buildAgentParams';

// info 构建始终返回 false 的停止条件
function cond(): StopCondition<ToolSet> {
  return () => false;
}

// info 构建测试用助手
function makeAssistant(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    knowledgeBaseIds: [],
    settings: {},
    ...overrides,
  };
}

// info 构建测试用模型
function makeModel(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'openai::gpt-4o',
    name: 'gpt-4o',
    maxOutputTokens: 64000,
    ...overrides,
  };
}

describe('composeStopWhen', () => {
  // info 无 Feature 条件时返回助手基线
  it('无 Feature 条件时返回助手基线', () => {
    const base = cond();
    expect(composeStopWhen(base, [])).toBe(base);
    expect(composeStopWhen(undefined, [])).toBeUndefined();
  });

  // info OR 合并助手基线与 Feature 条件
  it('OR 合并助手基线与 Feature 条件', () => {
    const base = cond();
    const feature = cond();
    expect(composeStopWhen(base, [feature])).toEqual([base, feature]);
  });

  // info Feature 贡献条件但无助手基线时回退到 SDK 默认步数上限
  it('Feature 贡献条件但无助手基线时回退到 SDK 默认步数上限', async () => {
    const feature = cond();
    const result = composeStopWhen(undefined, [feature]);

    expect(Array.isArray(result)).toBe(true);
    const conditions = result as StopCondition<ToolSet>[];
    expect(conditions).toHaveLength(2);
    expect(conditions[1]).toBe(feature);

    // info 注入的回退条件将工具循环限制在 SDK 默认 20 步
    expect(await conditions[0]({ steps: new Array(20) } as never)).toBe(true);
    expect(await conditions[0]({ steps: new Array(19) } as never)).toBe(false);
  });
});

describe('resolveToolCallLimit', () => {
  // info 使用助手配置的上限
  it('使用助手配置的上限', () => {
    expect(
      resolveToolCallLimit(
        makeAssistant({ settings: { maxToolCalls: 7 } }) as never,
      ),
    ).toBe(7);
  });

  // info 无助手时使用 SDK 默认值
  it('无助手时使用 SDK 默认值', () => {
    expect(resolveToolCallLimit(undefined)).toBe(20);
  });

  // info 助手禁用上限时使用默认值
  it('助手禁用上限时使用默认值', () => {
    expect(
      resolveToolCallLimit(
        makeAssistant({
          settings: { enableMaxToolCalls: false, maxToolCalls: 7 },
        }) as never,
      ),
    ).toBe(20);
  });

  // info 配置上限超出范围时回退
  it('配置上限超出范围时回退', () => {
    expect(
      resolveToolCallLimit(
        makeAssistant({ settings: { maxToolCalls: 101 } }) as never,
      ),
    ).toBe(20);
  });

  // info 配置上限低于最小值时回退
  it('配置上限低于最小值时回退', () => {
    expect(
      resolveToolCallLimit(
        makeAssistant({ settings: { maxToolCalls: 0 } }) as never,
      ),
    ).toBe(20);
  });
});

describe('resolveKnowledgeBaseIds', () => {
  // info 助手有静态绑定时优先
  it('助手有静态绑定时优先', () => {
    expect(
      resolveKnowledgeBaseIds(
        makeAssistant({ knowledgeBaseIds: ['kb-1'] }) as never,
        undefined,
      ),
    ).toEqual(['kb-1']);
  });

  // info 助手无绑定时信任请求选择
  it('助手无绑定时信任请求选择', () => {
    expect(
      resolveKnowledgeBaseIds(
        makeAssistant({ knowledgeBaseIds: [] }) as never,
        ['kb-2'],
      ),
    ).toEqual(['kb-2']);
    expect(resolveKnowledgeBaseIds(undefined, ['kb-2'])).toEqual(['kb-2']);
  });

  // info 助手静态绑定不因请求选择而扩展
  it('助手静态绑定不因请求选择而扩展', () => {
    expect(
      resolveKnowledgeBaseIds(
        makeAssistant({ knowledgeBaseIds: ['kb-public'] }) as never,
        ['kb-private'],
      ),
    ).toEqual(['kb-public']);
    expect(
      resolveKnowledgeBaseIds(
        makeAssistant({ knowledgeBaseIds: ['kb-1'] }) as never,
        ['kb-1', 'kb-2'],
      ),
    ).toEqual(['kb-1']);
  });

  // info 两源都无选择时返回空数组
  it('两源都无选择时返回空数组', () => {
    expect(resolveKnowledgeBaseIds(undefined, undefined)).toEqual([]);
    expect(
      resolveKnowledgeBaseIds(
        makeAssistant({ knowledgeBaseIds: [] }) as never,
        undefined,
      ),
    ).toEqual([]);
  });

  // info 请求选择去重
  it('请求选择去重', () => {
    expect(
      resolveKnowledgeBaseIds(
        makeAssistant({ knowledgeBaseIds: [] }) as never,
        ['kb-1', 'kb-1', 'kb-2'],
      ),
    ).toEqual(['kb-1', 'kb-2']);
  });
});

describe('resolveReasoningMaxTokens', () => {
  const model = makeModel({ maxOutputTokens: 64000 }) as never;

  // info 请求覆盖优先级最高
  it('请求覆盖优先级最高', () => {
    expect(resolveReasoningMaxTokens(32000, undefined, model)).toBe(32000);
  });

  // info 助手启用 maxTokens 时使用助手设置
  it('助手启用 maxTokens 时使用助手设置', () => {
    expect(
      resolveReasoningMaxTokens(
        undefined,
        makeAssistant({
          settings: { enableMaxTokens: true, maxTokens: 16000 },
        }) as never,
        model,
      ),
    ).toBe(16000);
  });

  // info 助手禁用 maxTokens 时使用模型默认
  it('助手禁用 maxTokens 时使用模型默认', () => {
    expect(
      resolveReasoningMaxTokens(
        undefined,
        makeAssistant({
          settings: { enableMaxTokens: false, maxTokens: 4096 },
        }) as never,
        model,
      ),
    ).toBe(64000);
  });

  // info 无助手且无请求覆盖时使用模型默认
  it('无助手且无请求覆盖时使用模型默认', () => {
    expect(resolveReasoningMaxTokens(undefined, undefined, model)).toBe(64000);
  });
});

describe('applyCallOverrides', () => {
  const base = () => ({
    standardParams: {} as Partial<Record<string, unknown>>,
    providerOptions: {} as Record<string, Record<string, unknown>>,
  });

  // info 无覆盖时返回原值
  it('无覆盖时返回原值', () => {
    const input = {
      standardParams: { temperature: 0.2 },
      providerOptions: { openai: { reasoningEffort: 'low' } },
    };
    const result = applyCallOverrides(input, undefined);
    expect(result).toBe(input);
  });

  // info 采样覆盖以最高优先级合并
  it('采样覆盖以最高优先级合并', () => {
    const result = applyCallOverrides(
      { standardParams: { temperature: 0.2 }, providerOptions: {} },
      {
        temperature: 0.9,
        topP: 0.5,
        maxOutputTokens: 100,
        stopSequences: ['STOP'],
      },
    );
    expect(result.standardParams).toMatchObject({
      temperature: 0.9,
      topP: 0.5,
      maxOutputTokens: 100,
      stopSequences: ['STOP'],
    });
  });

  // info topK 覆盖合并
  it('topK 覆盖合并', () => {
    const result = applyCallOverrides(base(), { topK: 40 });
    expect(result.standardParams.topK).toBe(40);
  });

  // info providerOptions 按供应商分组合并
  it('providerOptions 按供应商分组合并', () => {
    const result = applyCallOverrides(
      {
        standardParams: {},
        providerOptions: { openai: { reasoningEffort: 'low' } },
      },
      { providerOptions: { anthropic: { thinking: { type: 'enabled' } } } },
    );
    expect(result.providerOptions).toMatchObject({
      openai: { reasoningEffort: 'low' },
      anthropic: { thinking: { type: 'enabled' } },
    });
  });

  // info 同供应商内浅合并（覆盖优先）
  it('同供应商内浅合并（覆盖优先）', () => {
    const result = applyCallOverrides(
      {
        standardParams: {},
        providerOptions: { anthropic: { existing: 1, shared: 'base' } },
      },
      { providerOptions: { anthropic: { shared: 'override', added: 2 } } },
    );
    expect(result.providerOptions.anthropic).toEqual({
      existing: 1,
      shared: 'override',
      added: 2,
    });
  });
});

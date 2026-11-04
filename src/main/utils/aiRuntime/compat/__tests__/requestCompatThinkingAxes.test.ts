import type { ModelCapabilities } from '../../core/types';
import {
  applyWireCompatAxesToCapabilities,
  resolveThinkingRequestPatch,
  resolveWireCompatAxes,
  type ReasoningDisableMode,
  type ThinkingFormat,
} from '../requestCompatPolicyCore';

// info 兼容轴可选位挂在能力对象上，用例可直接构造
interface CompatCaps extends ModelCapabilities {
  thinkingFormat?: ThinkingFormat;
  reasoningDisableMode?: ReasoningDisableMode;
}

// info 构造最小能力位（用例只关心方言差异字段）
function buildCaps(overrides: Partial<CompatCaps> = {}): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: true,
    supportsVision: false,
    ...overrides,
  };
}

describe('思考方言轴解析', () => {
  it('qwen 厂商：走顶层 enable_thinking，关闭时写 false', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'qwen3-max',
      vendorId: 'qwen',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('qwen');
    expect(axes.reasoningDisableMode).toBe('qwen-enable-thinking-false');
  });

  it('qwen 模型家族：未登记厂商同样命中顶层开关方言', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'qwen/qwen3.8-27b',
      vendorId: 'custom-abc',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('qwen');
  });

  it('kimi 厂商：走 thinking 对象，关闭时写 disabled', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'kimi-k3',
      vendorId: 'kimi',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('kimi');
    expect(axes.reasoningDisableMode).toBe('zai-thinking-disabled');
  });

  it('openrouter 网关：网关方言优先于模型家族', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'qwen/qwen3-max',
      vendorId: 'openrouter',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('openrouter');
    expect(axes.reasoningDisableMode).toBe('openrouter-enabled-false');
    // info 其余家族轴仍按模型名生效
    expect(axes.maxTokensField).toBe('max_tokens');
  });

  it('nvidia 托管的 qwen：走 chat_template_kwargs.enable_thinking', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'qwen3.8-27b',
      vendorId: 'nvidia',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('qwen-chat-template');
    expect(axes.reasoningDisableMode).toBe('qwen-template-false');
  });

  it('本地推理后端：走 chat_template_kwargs.thinking', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'vllm',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('chat-template');
    expect(axes.reasoningDisableMode).toBe('chat-template-thinking-false');
  });

  it('zai/deepseek 家族：不声明思考方言（保持既有专属链路）', () => {
    for (const [modelId, vendorId] of [
      ['glm-5.2', 'zai'],
      ['deepseek-v4', 'deepseek'],
    ] as const) {
      const axes = resolveWireCompatAxes({
        modelId,
        vendorId,
        apiProtocol: 'openai-completions',
      });
      expect(axes.thinkingFormat).toBeUndefined();
    }
  });

  it('非 chat/completions 协议：不声明思考方言', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'qwen3-max',
      vendorId: 'qwen',
      apiProtocol: 'openai-responses',
    });
    expect(axes).toEqual({});
  });

  it('能力位注入：方言写入能力对象且不改写原对象', () => {
    const caps = buildCaps();
    const injected = applyWireCompatAxesToCapabilities(
      caps,
      'qwen3-max',
      'qwen',
      'openai-completions',
    ) as CompatCaps;
    expect(injected.thinkingFormat).toBe('qwen');
    expect(injected.reasoningDisableMode).toBe('qwen-enable-thinking-false');
    expect((caps as CompatCaps).thinkingFormat).toBeUndefined();
  });
});

describe('思考方言请求体补丁', () => {
  it('qwen 开启：写顶层开关并移除顶层力度', () => {
    const patch = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'qwen' }),
      reasoningEffort: 'high',
    });
    expect(patch).toEqual({
      removeReasoningEffort: true,
      fields: { enable_thinking: true },
    });
  });

  it('qwen 关闭：顶层开关写 false', () => {
    const patch = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'qwen' }),
    });
    expect(patch?.fields).toEqual({ enable_thinking: false });
  });

  it('kimi 开启：thinking 对象携带档位', () => {
    const patch = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'kimi' }),
      reasoningEffort: 'medium',
    });
    expect(patch).toEqual({
      removeReasoningEffort: true,
      fields: { thinking: { type: 'enabled', effort: 'medium' } },
    });
  });

  it('kimi 关闭：thinking 对象写 disabled', () => {
    const patch = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'kimi' }),
    });
    expect(patch?.fields).toEqual({ thinking: { type: 'disabled' } });
  });

  it('openrouter 开启：reasoning 对象携带档位', () => {
    const patch = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'openrouter' }),
      reasoningEffort: 'high',
    });
    expect(patch?.fields).toEqual({ reasoning: { effort: 'high' } });
  });

  it('openrouter 关闭：reasoning.enabled=false', () => {
    const patch = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'openrouter' }),
    });
    expect(patch?.fields).toEqual({ reasoning: { enabled: false } });
  });

  it('qwen-chat-template：开关与档位都落在 kwargs', () => {
    const enabled = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'qwen-chat-template' }),
      reasoningEffort: 'low',
    });
    expect(enabled?.fields).toEqual({
      chat_template_kwargs: { enable_thinking: true, reasoning_effort: 'low' },
    });
    const disabled = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'qwen-chat-template' }),
    });
    expect(disabled?.fields).toEqual({
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it('chat-template：thinking 开关与档位都落在 kwargs', () => {
    const enabled = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'chat-template' }),
      reasoningEffort: 'medium',
    });
    expect(enabled?.fields).toEqual({
      chat_template_kwargs: { thinking: true, reasoning_effort: 'medium' },
    });
    const disabled = resolveThinkingRequestPatch({
      capabilities: buildCaps({ thinkingFormat: 'chat-template' }),
    });
    expect(disabled?.fields).toEqual({
      chat_template_kwargs: { thinking: false },
    });
  });

  it('能力位显式关闭模式优先于方言推导', () => {
    const patch = resolveThinkingRequestPatch({
      capabilities: buildCaps({
        thinkingFormat: 'qwen',
        reasoningDisableMode: 'none-effort',
      }),
    });
    expect(patch?.fields).toEqual({ reasoning_effort: 'none' });
  });

  it('非推理模型：即使声明方言也不写思考开关', () => {
    expect(
      resolveThinkingRequestPatch({
        capabilities: buildCaps({
          thinkingFormat: 'qwen',
          supportsReasoning: false,
        }),
      }),
    ).toBeUndefined();
  });

  it('zai/openai/未声明方言：不产生补丁（避免重复写入）', () => {
    expect(
      resolveThinkingRequestPatch({
        capabilities: buildCaps({ thinkingFormat: 'zai' }),
        reasoningEffort: 'high',
      }),
    ).toBeUndefined();
    expect(
      resolveThinkingRequestPatch({
        capabilities: buildCaps({ thinkingFormat: 'openai' }),
        reasoningEffort: 'high',
      }),
    ).toBeUndefined();
    expect(
      resolveThinkingRequestPatch({
        capabilities: buildCaps(),
        reasoningEffort: 'high',
      }),
    ).toBeUndefined();
  });
});

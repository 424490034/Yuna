import type { ModelCapabilities } from '../../core/types';
import {
  applyWireCompatAxesToCapabilities,
  resolveThinkingRequestPatch,
  resolveWireCompatAxes,
  type ReasoningDisableMode,
  type ThinkingFormat,
} from '../requestCompatPolicyCore';

/** 兼容轴可选位挂在能力对象上，用例可直接构造 */
interface CompatCaps extends ModelCapabilities {
  thinkingFormat?: ThinkingFormat;
  reasoningDisableMode?: ReasoningDisableMode;
  reasoningEffortMap?: Readonly<Record<string, string>>;
}

/** 构造最小能力位（用例只关心差异字段） */
function buildCaps(overrides: Partial<CompatCaps> = {}): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: true,
    supportsVision: false,
    ...overrides,
  };
}

describe('本地 serving-engine 兼容轴解析', () => {
  it('chat-template 引擎：sglang/dynamo/lmdeploy/tabbyapi/localai 走模板 kwargs', () => {
    for (const vendorId of ['sglang', 'dynamo', 'lmdeploy', 'tabbyapi', 'localai']) {
      const axes = resolveWireCompatAxes({
        modelId: 'local-model',
        vendorId,
        apiProtocol: 'openai-completions',
      });
      expect(axes.thinkingFormat).toBe('chat-template');
      expect(axes.reasoningDisableMode).toBe('chat-template-thinking-false');
      expect(axes.toolSchemaFlavor).toBe('grammar');
    }
  });

  it('mlx-lm：chat-template 且不接受 tool_choice', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'mlx-lm',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('chat-template');
    expect(axes.supportsToolChoice).toBe(false);
  });

  it('tensorrt-llm：顶层 reasoning_effort，none 关闭', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'tensorrt-llm',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('openai');
    expect(axes.reasoningDisableMode).toBe('none-effort');
  });

  it('mistral.rs：顶层 effort + 档位映射 + 流式不回传 usage', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'mistral.rs',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('openai');
    expect(axes.reasoningDisableMode).toBe('none-effort');
    expect(axes.reasoningEffortMap).toEqual({ minimal: 'low', max: 'xhigh' });
    expect(axes.supportsUsageInStreaming).toBe(false);
  });

  it('koboldcpp：顶层 effort + 高档位向下收敛', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'koboldcpp',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('openai');
    expect(axes.reasoningEffortMap).toEqual({ xhigh: 'high', max: 'high' });
  });

  it('xinference：顶层 enable_thinking，不接受 reasoning_effort', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'xinference',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('qwen');
    expect(axes.reasoningDisableMode).toBe('qwen-enable-thinking-false');
    expect(axes.supportsReasoningParams).toBe(false);
  });

  it('引擎方言优先于模型家族，家族轴仍并存', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'qwen3-max',
      vendorId: 'xinference',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBe('qwen');
    // info qwen 家族轴仍生效
    expect(axes.maxTokensField).toBe('max_tokens');
  });

  it('显式 endpointType 与名称携带均可识别引擎', () => {
    const direct = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'custom-x',
      apiProtocol: 'openai-completions',
      endpointType: 'koboldcpp',
    });
    expect(direct.thinkingFormat).toBe('openai');
    const named = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'acme-sglang',
      apiProtocol: 'openai-completions',
    });
    expect(named.thinkingFormat).toBe('chat-template');
  });

  it('未知 vendor 不产生引擎轴（零漂移）', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'some-model',
      vendorId: 'custom-abc',
      apiProtocol: 'openai-completions',
    });
    expect(axes.thinkingFormat).toBeUndefined();
    expect(axes.reasoningEffortMap).toBeUndefined();
  });

  it('非 chat/completions 协议不声明引擎轴', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'koboldcpp',
      apiProtocol: 'anthropic-messages',
    });
    expect(axes).toEqual({});
  });

  it('能力位注入：引擎轴写入且不改写原对象', () => {
    const caps = buildCaps();
    const injected = applyWireCompatAxesToCapabilities(
      caps,
      'local-model',
      'mistral.rs',
      'openai-completions',
    ) as CompatCaps;
    expect(injected.thinkingFormat).toBe('openai');
    expect(injected.supportsUsageInStreaming).toBe(false);
    expect(injected.reasoningEffortMap).toEqual({ minimal: 'low', max: 'xhigh' });
    expect((caps as CompatCaps).thinkingFormat).toBeUndefined();
  });

  it('能力位注入：第 6 位 endpointType 参与引擎识别', () => {
    const caps = buildCaps();
    const injected = applyWireCompatAxesToCapabilities(
      caps,
      'local-model',
      'custom-x',
      'openai-completions',
      undefined,
      'koboldcpp',
    ) as CompatCaps;
    expect(injected.thinkingFormat).toBe('openai');
    expect(injected.reasoningEffortMap).toEqual({ xhigh: 'high', max: 'high' });
  });
});

describe('本地 serving-engine 思考请求补丁', () => {
  it('mistral.rs：开启将档位映射到 xhigh，关闭写顶层 none', () => {
    const caps = buildCaps({
      thinkingFormat: 'openai',
      reasoningDisableMode: 'none-effort',
      reasoningEffortMap: { minimal: 'low', max: 'xhigh' },
    });
    expect(resolveThinkingRequestPatch({ capabilities: caps, reasoningEffort: 'max' })).toEqual({
      removeReasoningEffort: false,
      fields: { reasoning_effort: 'xhigh' },
    });
    expect(resolveThinkingRequestPatch({ capabilities: caps })).toEqual({
      removeReasoningEffort: false,
      fields: { reasoning_effort: 'none' },
    });
  });

  it('koboldcpp：max/xhigh 收敛为 high，medium 原样', () => {
    const caps = buildCaps({
      thinkingFormat: 'openai',
      reasoningDisableMode: 'none-effort',
      reasoningEffortMap: { xhigh: 'high', max: 'high' },
    });
    expect(resolveThinkingRequestPatch({ capabilities: caps, reasoningEffort: 'max' })?.fields).toEqual({
      reasoning_effort: 'high',
    });
    expect(
      resolveThinkingRequestPatch({ capabilities: caps, reasoningEffort: 'medium' })?.fields,
    ).toEqual({ reasoning_effort: 'medium' });
  });

  it('tensorrt-llm：开启保留原档位，关闭写 none', () => {
    const caps = buildCaps({
      thinkingFormat: 'openai',
      reasoningDisableMode: 'none-effort',
    });
    expect(
      resolveThinkingRequestPatch({ capabilities: caps, reasoningEffort: 'high' })?.fields,
    ).toEqual({ reasoning_effort: 'high' });
    expect(resolveThinkingRequestPatch({ capabilities: caps })?.fields).toEqual({
      reasoning_effort: 'none',
    });
  });

  it('xinference：开启/关闭走顶层 enable_thinking 并移除力度', () => {
    const caps = buildCaps({
      thinkingFormat: 'qwen',
      reasoningDisableMode: 'qwen-enable-thinking-false',
    });
    expect(resolveThinkingRequestPatch({ capabilities: caps, reasoningEffort: 'high' })).toEqual({
      removeReasoningEffort: true,
      fields: { enable_thinking: true },
    });
    expect(resolveThinkingRequestPatch({ capabilities: caps })).toEqual({
      removeReasoningEffort: true,
      fields: { enable_thinking: false },
    });
  });

  it('chat-template 引擎：thinking 开关与档位落在 kwargs', () => {
    const caps = buildCaps({ thinkingFormat: 'chat-template' });
    expect(resolveThinkingRequestPatch({ capabilities: caps, reasoningEffort: 'high' })).toEqual({
      removeReasoningEffort: true,
      fields: { chat_template_kwargs: { thinking: true, reasoning_effort: 'high' } },
    });
    expect(resolveThinkingRequestPatch({ capabilities: caps })).toEqual({
      removeReasoningEffort: true,
      fields: { chat_template_kwargs: { thinking: false } },
    });
  });

  it('普通 openai 方言（无引擎映射/关闭模式）不产生补丁（逐位兼容）', () => {
    expect(
      resolveThinkingRequestPatch({
        capabilities: buildCaps({ thinkingFormat: 'openai' }),
        reasoningEffort: 'high',
      }),
    ).toBeUndefined();
  });
});

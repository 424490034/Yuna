/**
 * servingEngineWireRules — 本地 serving-engine 的请求 wire 规则表（数据，无 IO）
 *
 * 说明：
 * - 表达各引擎的 thinking/effort 通道（chat_template_kwargs / 顶层 reasoning_effort /
 *   顶层 enable_thinking）、关闭思考的线上形态、effort 档位纠偏与少量能力位；
 * - 仅覆盖本地推理后端；未登记的引擎不产生任何规则（历史行为不变）。
 */

/** 引擎思考编码方言（取自 requestCompatPolicyCore 的方言子集） */
export type ServingEngineThinkingFormat = 'openai' | 'qwen' | 'chat-template';

/** 引擎关闭思考的线上编码模式（取自 ReasoningDisableMode 的子集） */
export type ServingEngineDisableMode =
  | 'none-effort'
  | 'qwen-enable-thinking-false'
  | 'chat-template-thinking-false';

/** 单个引擎的 wire 规则 */
export interface ServingEngineWireRule {
  /** 思考编码方言 */
  thinkingFormat: ServingEngineThinkingFormat;
  /** 关闭思考的线上编码模式 */
  reasoningDisableMode?: ServingEngineDisableMode;
  /** 引擎可接受的 effort 档位纠偏（不支持的档位映射到就近档） */
  reasoningEffortMap?: Readonly<Record<string, string>>;
  /** 流式响应是否回传 usage（false 时省略 stream_options） */
  supportsUsageInStreaming?: boolean;
  /** 是否接受 tool_choice（false 时整体移除） */
  supportsToolChoice?: boolean;
  /** 是否接受强制工具选择（false 时降级 auto） */
  supportsForcedToolChoice?: boolean;
  /** 是否接受 reasoning 参数（false 时整体省略 reasoning_effort） */
  supportsReasoningParams?: boolean;
}

/** 引擎端点类型 → wire 规则 */
export const SERVING_ENGINE_WIRE_RULES: Readonly<
  Record<string, ServingEngineWireRule>
> = {
  // SGLang：thinking/effort 走 chat_template_kwargs（同时发 thinking 与 enable_thinking）
  sglang: {
    thinkingFormat: 'chat-template',
    reasoningDisableMode: 'chat-template-thinking-false',
  },
  // TensorRT-LLM：仅顶层 reasoning_effort，none 关闭；请求 schema 拒绝未知顶层字段
  'tensorrt-llm': {
    thinkingFormat: 'openai',
    reasoningDisableMode: 'none-effort',
  },
  // Dynamo 前端：自渲染 chat 模板，未知顶层字段 501，全部开关走 chat_template_kwargs
  dynamo: {
    thinkingFormat: 'chat-template',
    reasoningDisableMode: 'chat-template-thinking-false',
  },
  // LMDeploy：chat_template_kwargs 原样进 Jinja 模板，未知键被忽略
  lmdeploy: {
    thinkingFormat: 'chat-template',
    reasoningDisableMode: 'chat-template-thinking-false',
  },
  // MLX-LM：思考控制仅存在于 chat_template_kwargs；不读取 tool_choice
  'mlx-lm': {
    thinkingFormat: 'chat-template',
    reasoningDisableMode: 'chat-template-thinking-false',
    supportsToolChoice: false,
  },
  // mistral.rs：顶层 reasoning_effort 驱动思考，超出档位映射到就近档；流式不回传 usage
  'mistral.rs': {
    thinkingFormat: 'openai',
    reasoningDisableMode: 'none-effort',
    reasoningEffortMap: { minimal: 'low', max: 'xhigh' },
    supportsUsageInStreaming: false,
  },
  // TabbyAPI：chat_template_kwargs 是 template_vars 的别名
  tabbyapi: {
    thinkingFormat: 'chat-template',
    reasoningDisableMode: 'chat-template-thinking-false',
  },
  // KoboldCpp：顶层 reasoning_effort 设置思考预算；未知档位向下收敛
  koboldcpp: {
    thinkingFormat: 'openai',
    reasoningDisableMode: 'none-effort',
    reasoningEffortMap: { xhigh: 'high', max: 'high' },
  },
  // LocalAI：chat_template_kwargs 原样转发，顶层 none 只改 enable_thinking
  localai: {
    thinkingFormat: 'chat-template',
    reasoningDisableMode: 'chat-template-thinking-false',
  },
  // Xinference：顶层 enable_thinking 统一模板语义；reasoning_effort 未声明即 501
  xinference: {
    thinkingFormat: 'qwen',
    reasoningDisableMode: 'qwen-enable-thinking-false',
    supportsReasoningParams: false,
  },
};

/** 取引擎 wire 规则；未登记返回 undefined */
export function resolveServingEngineWireRule(
  engineType: string | undefined,
): ServingEngineWireRule | undefined {
  if (!engineType) {
    return undefined;
  }
  return SERVING_ENGINE_WIRE_RULES[engineType.trim().toLowerCase()];
}

/** 按引擎规则把 effort 档位纠偏到可接受档；无映射返回原值 */
export function mapServingEngineEffort(
  rule: ServingEngineWireRule | undefined,
  effort: string | undefined,
): string | undefined {
  if (!effort || !rule?.reasoningEffortMap) {
    return effort;
  }
  return rule.reasoningEffortMap[effort.trim().toLowerCase()] ?? effort;
}

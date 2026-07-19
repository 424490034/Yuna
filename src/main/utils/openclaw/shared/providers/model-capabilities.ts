/** 模型输入模态类型（内部使用） */
type ModelInputModality = 'text' | 'image';

/**
 * 保守的 contextWindow 默认值，应用于已知模型族的自定义 provider 模型行。
 * 这些模型行通常不携带 `contextWindow` 字段。
 *
 * 为何重要：当模型行既无 `contextTokens` 也无 `contextWindow` 时，
 * OpenClaw 内嵌 runner 会跳过预压缩与 contextWindow 守护，导致长会话只能在
 * provider 端报 "Context overflow: prompt too large"，而不是被提前压缩。
 *
 * 对齐 ClawX v0.5.0 同步：补充 glm-5 / glm-4 family 的 contextWindow 默认值。
 */
const CUSTOM_MODEL_CONTEXT_WINDOW_RULES: Array<{ pattern: RegExp; contextWindow: number }> = [
  { pattern: /\bgpt-5/, contextWindow: 272_000 },
  { pattern: /\b(?:gpt-4\.1|gpt-4o|o[134])\b/, contextWindow: 128_000 },
  { pattern: /\bclaude\b|\bclaude-/, contextWindow: 200_000 },
  { pattern: /\bgemini\b/, contextWindow: 1_048_576 },
  { pattern: /\bkimi\b|moonshot/, contextWindow: 256_000 },
  { pattern: /minimax/, contextWindow: 204_800 },
  { pattern: /\bglm-5(?:\.|\b)/, contextWindow: 1_000_000 },
  { pattern: /\bglm-4/, contextWindow: 200_000 },
];

/** 未知自定义模型 contextWindow 的安全下限：足够大以避免压缩抖动 */
export const DEFAULT_CUSTOM_MODEL_CONTEXT_WINDOW = 131_072;

/**
 * 推断自定义 provider 模型的 contextWindow（对齐 ClawX v0.5.0）
 * @param modelId - 模型 ID
 * @returns 推断的 contextWindow；未知时返回安全下限
 */
export function inferCustomModelContextWindow(modelId: string): number {
  const normalized = modelId.trim().toLowerCase();
  for (const rule of CUSTOM_MODEL_CONTEXT_WINDOW_RULES) {
    if (rule.pattern.test(normalized)) return rule.contextWindow;
  }
  return DEFAULT_CUSTOM_MODEL_CONTEXT_WINDOW;
}

/**
 * 推断自定义 Provider 模型的输入模态
 * 对齐 OpenClaw 2026.5.20 自定义 Provider onboarding 推断逻辑
 * 未知模型采用与非交互式 onboarding 相同的保守 text-only 回退
 * @param modelId - 模型 ID
 * @returns 支持图像输入时返回 ['text', 'image']，否则返回 ['text']
 */
export function inferCustomModelInputModalities(modelId: string): ModelInputModality[] {
  const normalized = modelId.trim().toLowerCase();
  const supportsImageInput = (
    /\b(?:gpt-4o|gpt-4\.1|gpt-[5-9]|o[134])\b/.test(normalized)
    || /\bclaude-(?:3|4|sonnet|opus|haiku)\b/.test(normalized)
    || /\bgemini\b/.test(normalized)
    || /\b(?:qwen[\w.-]*-?vl|qwen-vl)\b/.test(normalized)
    || /\b(?:vision|llava|pixtral|internvl|mllama|minicpm-v|glm-4v)\b/.test(normalized)
    || /(?:^|[-_/])vl(?:[-_/]|$)/.test(normalized)
  );

  return supportsImageInput ? ['text', 'image'] : ['text'];
}

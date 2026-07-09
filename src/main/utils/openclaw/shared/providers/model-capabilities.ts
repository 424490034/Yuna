/** 模型输入模态类型（内部使用） */
type ModelInputModality = 'text' | 'image';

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

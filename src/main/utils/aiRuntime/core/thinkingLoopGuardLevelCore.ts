/**
 * thinkingLoopGuardLevelCore — 思考环护栏分档解析。
 *
 * - off：关闭护栏，适合正常推理中合法重复结构较多的模型（Claude 系）；
 * - semantic：精确后缀环 + 近重复段落 + 词表停滞，适合易退化推理的模型；
 * - exact：仅精确后缀环，仅供显式需要收窄检测面的场景。
 */

/** 思考环护栏档位 */
export type ThinkingLoopGuardLevel = 'off' | 'exact' | 'semantic';

/** 分档解析上下文 */
export interface ThinkingLoopGuardContext {
  // info provider 运行时 key（如 anthropic / deepseek / xai）
  providerKey?: string;
  // info 模型 ID（如 claude-sonnet-4-5 / gemini-3-pro）
  modelId?: string;
}

// info 合法重复结构多、需要关闭护栏的模型族
const GUARD_OFF_PATTERN = /anthropic|claude/i;
// info 易出现退化推理环、需要语义档的模型族
const GUARD_SEMANTIC_PATTERN = /deepseek|gemini|grok|xai/i;

/**
 * 按 provider/模型标识解析护栏档位：
 * Claude 系关闭；未登记 provider 默认保持语义档（近重复段/词表停滞检测不关闭），
 * 已登记易退化模型同样走语义档。
 */
export function resolveThinkingLoopGuardLevel(
  context: ThinkingLoopGuardContext,
): ThinkingLoopGuardLevel {
  const identity = `${context.providerKey ?? ''} ${context.modelId ?? ''}`;
  if (GUARD_OFF_PATTERN.test(identity)) {
    return 'off';
  }
  if (GUARD_SEMANTIC_PATTERN.test(identity)) {
    return 'semantic';
  }
  // info 未登记 provider 保持旧 semantic 档，避免主链路漏杀近重复思考环
  return 'semantic';
}

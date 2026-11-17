/**
 * toolResultSavingsGateCore — 工具结果压缩收益评估纯核心（洋葱圈 Core 层）
 * 职责：估算文本 token（CJK 加权）并判定压缩收益是否达到阈值；
 * 收益不足时调用方保留原文，避免写盘后内联体积不降反增。
 */

/** 节省门最小收益（token）：低于该值回退原文 */
export const MIN_SAVED_TOKENS = 100;

/** 超大文本 token 扫描上限（超过时按采样外推） */
const TOKEN_SCAN_MAX_CHARS = 20_000_000;

/** token 采样长度 */
const TOKEN_SAMPLE_CHARS = 1_000_000;

/** 精确 token 计数（CJK 1 字符 1 token，其余 4 字符 1 token；无额外分配） */
function countTokensExact(text: string): number {
  let cjk = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1;
    }
  }
  return cjk + Math.ceil((text.length - cjk) / 4);
}

/** 工具结果 token 估算（超大文本按采样外推，避免长循环） */
export function estimateToolResultTokens(text: string): number {
  if (text.length <= TOKEN_SCAN_MAX_CHARS) {
    return countTokensExact(text);
  }
  const sample = text.slice(0, TOKEN_SAMPLE_CHARS);
  const sampleTokens = countTokensExact(sample);
  return sample.length === 0 ? 0 : Math.ceil((sampleTokens / sample.length) * text.length);
}

/** 节省门输入 */
export interface SavingsGateInput {
  originalText: string;
  shapedText: string;
  minSavedTokens?: number;
}

/** 节省门结论（applied 为是否采用压缩后的文本） */
export interface SavingsGateDecision {
  applied: boolean;
  reason: 'saved-enough' | 'insufficient-saving' | 'no-reduction';
  originalChars: number;
  shapedChars: number;
  savedChars: number;
  savedTokens: number;
  minSavedTokens: number;
}

/** 评估压缩收益：收益不足或无压缩时回退原文 */
export function evaluateSavingsGate(input: SavingsGateInput): SavingsGateDecision {
  const minSavedTokens = input.minSavedTokens ?? MIN_SAVED_TOKENS;
  const originalChars = input.originalText.length;
  const shapedChars = input.shapedText.length;
  const savedChars = Math.max(0, originalChars - shapedChars);
  const savedTokens = Math.max(
    0,
    estimateToolResultTokens(input.originalText) - estimateToolResultTokens(input.shapedText),
  );
  const applied = savedChars > 0 && savedTokens >= minSavedTokens;
  const reason = savedChars === 0 ? 'no-reduction' : applied ? 'saved-enough' : 'insufficient-saving';
  return { applied, reason, originalChars, shapedChars, savedChars, savedTokens, minSavedTokens };
}

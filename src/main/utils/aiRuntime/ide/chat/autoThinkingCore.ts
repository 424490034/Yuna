/**
 * autoThinkingCore — auto-thinking 难度分类纯核心（洋葱圈 Core 层）
 * ：将用户最近请求交给主模型做一次轻量分类（temperature 0、≤200 token 输出），
 * 按难度映射思考档位——简单问题不浪费推理 token，复杂问题自动升档。
 * LLM 调用由宿主执行，核心只负责提示词构建、响应解析与档位映射（纯函数）。
 */

/** 难度分类结果 */
export type AutoThinkingDifficulty = 'low' | 'medium' | 'high';

/** 分类器超时（分类是请求前的额外一跳；15s 与辅助 judge 判定同量级，慢网关实测往返可达 7s） */
export const AUTO_THINKING_CLASSIFIER_TIMEOUT_MS = 15_000;

/** 分类器输出预算（回答限定一个单词，200 token 富余） */
export const AUTO_THINKING_CLASSIFIER_MAX_OUTPUT_TOKENS = 200;

/** 分类器输入截断上限（分类只需语义概貌，长输入截头即可） */
export const AUTO_THINKING_INPUT_MAX_CHARS = 4000;

/** 分类失败时的回退档位（与全局思考档位缺省一致，保持既有行为） */
export const AUTO_THINKING_FALLBACK_LEVEL: 'low' | 'medium' | 'high' | 'max' = 'high';

/** 分类器 system 提示词（输出限定单词；档位判据三档成文） */
export const AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT = [
  'You classify the complexity of a user request for a coding agent.',
  'Reply with exactly one word: low, medium, or high.',
  '- low: trivial lookups, single tiny edits, simple factual questions, format-only changes',
  '- medium: normal feature work, refactors within a few files, debugging with clear symptoms',
  '- high: architecture design, cross-module changes, hard debugging, performance work, long multi-step tasks',
].join('\n');

/** 构建分类器输入（截断 + 边界标签包裹，防历史内容伪造系统指令） */
export function buildAutoThinkingClassifierPrompt(lastUserText: string): string {
  const trimmed = lastUserText.trim();
  const bounded =
    trimmed.length > AUTO_THINKING_INPUT_MAX_CHARS
      ? `${trimmed.slice(0, AUTO_THINKING_INPUT_MAX_CHARS)}\n…（超长部分已省略）`
      : trimmed;
  return `<user_request>\n${bounded}\n</user_request>\n\nClassify the complexity. Reply with one word only.`;
}

/** 从分类器响应解析难度（首个 low/medium/high 词；中文响应兜底映射；其余回退 medium） */
export function parseAutoThinkingDifficulty(text: string): AutoThinkingDifficulty {
  const normalized = text.toLowerCase();
  const match = /\b(low|medium|high)\b/.exec(normalized);
  if (match) {
    return match[1] as AutoThinkingDifficulty;
  }
  // info 中文响应兜底（模型未按单英文词输出时）
  if (/简单|低|容易/.test(normalized)) {
    return 'low';
  }
  if (/复杂|高|困难/.test(normalized)) {
    return 'high';
  }
  return 'medium';
}

/**
 * 难度 → 思考档位映射（auto 不升 max：max 是用户显式选择档，分类只覆盖低/中/高三档）
 */
export function resolveAutoThinkingLevel(
  difficulty: AutoThinkingDifficulty,
): 'low' | 'medium' | 'high' {
  return difficulty;
}

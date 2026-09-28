/**
 * ideContextWindow — IDE 对话模型上下文窗口启发式共享模块
 * 主进程压缩侧与渲染层上下文计量条共用同一套家族窗口判定，
 * 避免两侧窗口数值不一致导致「计量条已超限但主进程仍未触发压缩」。
 */

/** 未匹配任何模型家族时的缺省上下文窗口（token） */
export const DEFAULT_IDE_CONTEXT_WINDOW_TOKENS = 200_000;

/** "更大上下文"开关的 1M 扩展上限（token；与 IDE_MAX_CONTEXT_TOKENS 同值） */
export const MAX_IDE_CONTEXT_WINDOW_TOKENS = 1_000_000;

/** CJK 表意字符（中日韩/扩展A/兼容表意/假名/谚文）：约 1 字符 ≈ 1 token，chars/4 低估约 4 倍 */
const CJK_CHAR_PATTERN = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g;

/** 统计文本中 CJK 表意字符数（与主进程压缩估算同口径） */
export function countCjkChars(text: string): number {
  return text.match(CJK_CHAR_PATTERN)?.length ?? 0;
}

/** 文本 token 估算（CJK 表意字符 1 token/字，其余 chars/4；主进程压缩侧同口径，供渲染层计量条共用） */
export function estimateIdeaTextTokens(text: string): number {
  const cjkCount = countCjkChars(text);
  return cjkCount + Math.ceil((text.length - cjkCount) / 4);
}

/** 窗口规则条目（模式 → 窗口 token；按声明顺序优先匹配） */
interface IdeContextWindowRule {
  /** 模型 ID 匹配模式（支持 * 通配符，不区分大小写） */
  patterns: string[];
  /** 命中的上下文窗口（token） */
  contextWindow: number;
}

/**
 * 模型家族上下文窗口规则表：与 aiRuntime modelCapabilities PATTERN_RULES 口径一致，
 * 更具体的模式排前（claude-sonnet-4-7* 先于 claude-*，deepseek-v4* 先于 deepseek-*）
 */
const CONTEXT_WINDOW_RULES: IdeContextWindowRule[] = [
  // ── Anthropic Claude ──
  { patterns: ['claude-sonnet-4-7*', 'claude-opus-4-7*'], contextWindow: 200_000 },
  { patterns: ['claude-haiku-4-5*'], contextWindow: 200_000 },
  { patterns: ['claude-5*', 'claude-4*', 'claude-3*'], contextWindow: 200_000 },
  { patterns: ['claude-*'], contextWindow: 200_000 },
  // ── OpenAI GPT / o 系列 ──
  { patterns: ['gpt-4.1*', 'gpt-4.5*'], contextWindow: 1_000_000 },
  { patterns: ['gpt-5*'], contextWindow: 272_000 },
  { patterns: ['gpt-4*'], contextWindow: 128_000 },
  { patterns: ['gpt-3.5*'], contextWindow: 16_000 },
  { patterns: ['o1*', 'o3*', 'o4*'], contextWindow: 200_000 },
  // ── Google Gemini ──
  { patterns: ['gemini-3*', 'gemini-2*'], contextWindow: 1_000_000 },
  { patterns: ['gemini-1.5*'], contextWindow: 1_000_000 },
  { patterns: ['gemini-*'], contextWindow: 1_000_000 },
  // ── DeepSeek ──
  { patterns: ['deepseek-v4*'], contextWindow: 200_000 },
  { patterns: ['deepseek-v3*'], contextWindow: 128_000 },
  { patterns: ['deepseek-r1*'], contextWindow: 128_000 },
  { patterns: ['deepseek-*'], contextWindow: 128_000 },
  // ── Qwen（通义千问）──
  { patterns: ['qwen3*'], contextWindow: 1_000_000 },
  { patterns: ['qwen2.5*', 'qwen2*'], contextWindow: 128_000 },
  { patterns: ['qwen-*', 'qwen*'], contextWindow: 128_000 },
  // ── Mistral ──
  { patterns: ['mistral-large*'], contextWindow: 256_000 },
  { patterns: ['mistral-small*'], contextWindow: 128_000 },
  { patterns: ['mistral-*', 'mistral*'], contextWindow: 128_000 },
  // ── MiniMax ──
  { patterns: ['minimax-m1*', 'minimax-m2*'], contextWindow: 1_000_000 },
  { patterns: ['minimax-*', 'minimax*'], contextWindow: 1_000_000 },
  // ── Kimi（月之暗面）──
  { patterns: ['kimi-k2*', 'kimi*'], contextWindow: 128_000 },
  // ── GLM（智谱）──
  { patterns: ['glm-5*'], contextWindow: 128_000 },
  { patterns: ['glm-4*'], contextWindow: 128_000 },
  { patterns: ['glm-*', 'glm*'], contextWindow: 128_000 },
];

/** 纯 glob 匹配：* 通配任意字符，不区分大小写 */
function globMatch(pattern: string, text: string): boolean {
  const regexStr =
    '^' +
    pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') +
    '$';
  try {
    return new RegExp(regexStr, 'i').test(text);
  } catch {
    return false;
  }
}

/** 在规则表中按声明顺序首条命中即返回；全部未命中返回 undefined */
function matchRules(modelId: string): number | undefined {
  for (const rule of CONTEXT_WINDOW_RULES) {
    if (rule.patterns.some((pattern) => globMatch(pattern, modelId))) {
      return rule.contextWindow;
    }
  }
  return undefined;
}

/**
 * 按模型家族启发式推断上下文窗口（token）：
 * 先按完整模型 id 匹配；未命中且 id 形如 "provider/model" 时取尾段纯模型名再匹配
 * （主进程本地 provider 路径与部分渲染层请求名携带 provider 前缀，避免锚定匹配漏判）
 */
export function heuristicContextWindowTokens(modelId: string): number | undefined {
  const full = matchRules(modelId);
  if (full !== undefined) {
    return full;
  }
  const idx = modelId.lastIndexOf('/');
  return idx >= 0 ? matchRules(modelId.slice(idx + 1)) : undefined;
}

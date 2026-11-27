/**
 * ideContextWindow — IDE 对话模型上下文窗口与压缩阈值共享模块
 * 主进程压缩侧与渲染层上下文计量条共用同一套家族窗口判定、输出上限钳制与压缩阈值算法，
 * 避免两侧数值不一致导致「计量条已超限但主进程仍未触发压缩」或「计量条上限远小于真实窗口」。
 */

/** 未匹配任何模型家族时的缺省上下文窗口（token） */
export const DEFAULT_IDE_CONTEXT_WINDOW_TOKENS = 200_000;

/** "更大上下文"开关的 1M 扩展上限（token；与 IDE_MAX_CONTEXT_TOKENS 同值） */
export const MAX_IDE_CONTEXT_WINDOW_TOKENS = 1_000_000;

/** 输出上限缺省值（token；模型条目未配置时的缺省） */
export const DEFAULT_IDE_MAX_OUTPUT_TOKENS = 16_384;

/** 输出上限硬上限（token；超出部分由服务层截断） */
export const MAX_IDE_OUTPUT_TOKENS = 128_000;

/**
 * 输出上限钳制：缺省 16384、超硬上限 128000 取整。
 * 主进程运行时配置与渲染层窗口/阈值折算共用，保证两侧扣除的摘要预留完全一致。
 */
export function clampIdeMaxOutputTokens(configuredMaxOutputTokens?: number): number {
  return typeof configuredMaxOutputTokens === 'number' && configuredMaxOutputTokens > 0
    ? Math.min(MAX_IDE_OUTPUT_TOKENS, Math.floor(configuredMaxOutputTokens))
    : DEFAULT_IDE_MAX_OUTPUT_TOKENS;
}

// ─── 压缩触发阈值（主进程压缩侧与渲染层计量条同源） ───

/** 最小压缩预算下限（token）：极小窗口兜底 */
const MIN_COMPACT_TOKEN_LIMIT = 2_048;

/** 预留 token 缺省值 */
export const DEFAULT_RESERVE_TOKENS = 16_384;

/** 预留占有效窗口的比例下限：小窗口按比例预留而非固定值 */
export const RESERVE_WINDOW_RATIO = 0.15;

/** 预留来源：ratio=按有效窗口比例；configured=配置值或缺省固定值 */
export type ReserveTokenSource = 'ratio' | 'configured';

/** 预留解析结论（数值 + 来源） */
export interface ReserveTokenBudget {
  /** 预留 token */
  reserveTokens: number;
  /** 命中来源 */
  source: ReserveTokenSource;
}

/**
 * 解析压缩预留 token 与来源：
 * 预留 = max(有效窗口 * 15%, 配置值或缺省 16384)；
 * 当该预留使「窗口 - 预留」不足最小压缩预算（小窗口下预留不可能成立）时，
 * 回退到纯比例预留（source=ratio），避免预留吞掉整个窗口导致压缩阈值塌到下限。
 * @param effectiveWindowTokens 有效窗口
 * @param configuredReserveTokens 配置预留值（可空）
 * @returns 预留数值与其来源
 */
export function resolveBudgetReserve(
  effectiveWindowTokens: number,
  configuredReserveTokens?: number,
): ReserveTokenBudget {
  const ratioReserve = Math.floor(Math.max(0, effectiveWindowTokens) * RESERVE_WINDOW_RATIO);
  const configured =
    typeof configuredReserveTokens === 'number' &&
    Number.isFinite(configuredReserveTokens) &&
    configuredReserveTokens > 0
      ? Math.floor(configuredReserveTokens)
      : DEFAULT_RESERVE_TOKENS;
  const reserve = Math.max(ratioReserve, configured);
  // info 小窗口回退：预留后剩余不足最小压缩预算时，预留按比例取
  if (effectiveWindowTokens - reserve <= MIN_COMPACT_TOKEN_LIMIT) {
    return { reserveTokens: Math.max(1, ratioReserve), source: 'ratio' };
  }
  return { reserveTokens: reserve, source: configured >= ratioReserve ? 'configured' : 'ratio' };
}

/**
 * 计算压缩预留 token：
 * 口径见 {@link resolveBudgetReserve}；保留数值返回以兼容既有调用方。
 */
export function computeReserveTokens(
  effectiveWindowTokens: number,
  configuredReserveTokens?: number,
): number {
  return resolveBudgetReserve(effectiveWindowTokens, configuredReserveTokens).reserveTokens;
}

/** 有效窗口（token）：上下文窗口扣除摘要输出预留（输出上限封顶 20k），压缩与预算共用同一口径 */
export function computeEffectiveWindowTokens(
  contextWindowTokens: number,
  maxOutputTokens?: number,
): number {
  const summaryReserve = Math.min(Math.max(0, maxOutputTokens ?? 0), 20_000);
  return contextWindowTokens - summaryReserve;
}

/**
 * 计算历史压缩触发上限（token）：
 * 有效窗口 = 窗口 − 摘要输出预留（≤20k）；上限 = 有效窗口 − 预留 buffer（≈ 85% 窗口触发）。
 * 触发线取窗口满量前预留带（窗口 85% 语义），
 * 渲染层计量条以该值作为环形进度上限，使「已用到达上限」与「主进程即将压缩」严格同一刻度。
 */
export function computeCompactTokenLimit(
  contextWindowTokens: number,
  maxOutputTokens?: number,
  configuredReserveTokens?: number,
): number {
  const effectiveWindow = computeEffectiveWindowTokens(contextWindowTokens, maxOutputTokens);
  const reserveBuffer = computeReserveTokens(effectiveWindow, configuredReserveTokens);
  return Math.max(
    MIN_COMPACT_TOKEN_LIMIT,
    Math.floor(effectiveWindow - reserveBuffer),
  );
}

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
  // info GLM-5.2/5.3 起提供 1M 上下文，须先于通用 glm-5 规则命中
  { patterns: ['glm-5.2*', 'glm-5.3*'], contextWindow: 1_000_000 },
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

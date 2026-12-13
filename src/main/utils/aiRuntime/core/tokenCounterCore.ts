/**
 * tokenCounterCore — token 计数核心（#35：native 编码映射 + 三模式 + 输出预算收敛）
 *
 * 口径（蓝本 tokenizer.ts + output-budget.ts 等价移植；项目无 native addon，
 * 计数层为「编码族路由 + 三模式语义 + 近似折算」纯函数面）：
 * - native 编码映射：目录已知 tokenizer 族 → 编码标识（claude/qwen3/deepseek/kimi/glm5/
 *   minimax/cl100k/o200k 族）；未知族一律 o200k 兜底（蓝本口径）；
 * - 三模式：strict/approximate/upperbound——addon（本项目的精确计数层）已识别时走
 *   native 结果；未识别时 strict/upperbound 用原始字节长（**永不低估**）、approximate
 *   用 bytes÷4 估算；provider usage 仅定价不计数（不进本核心）；
 * - 输出预算收敛：fitOutputTokensToContextWindow 把输出 cap 收敛到「窗口 − prompt −
 *   headway」，防止大输出 cap 在 prompt 接近窗口时让每轮请求都被 400 拒绝；
 *   下限 1024（窗口近满时轮次以 length 停而非请求失败）；headway 64 覆盖
 *   逐消息计量不可见的请求级框架 token。
 */

import { estimateTextTokens as estimateSharedTextTokens } from '../../../../shared/ai/tokenCore';

/** 目录已知 tokenizer 族 → 编码标识映射（蓝本 NATIVE_ENCODING 族的键集） */
export const TOKENIZER_FAMILY_ENCODINGS: Record<string, string> = {
  'claude-v3': 'claude-v3',
  'claude-v47': 'claude-v47',
  'claude-v5': 'claude-v5',
  'claude-v5-sonnet': 'claude-v5-sonnet',
  qwen3: 'qwen3',
  'deepseek-v3': 'deepseek-v3',
  'kimi-k2': 'kimi-k2',
  glm5: 'glm5',
  cl100k: 'cl100k',
  o200k: 'o200k',
  // info 新族在本仓无 native rank 表：显式登记并降级 o200k（近似），避免落入「未知族」而不可观测
  // info MiniMax 由原生 token 模块提供自有词表，映射到自身编码标识，不再回落 o200k
  gemini4: 'o200k',
  gemma3: 'o200k',
  gemma4: 'o200k',
  llama4: 'o200k',
  minimax: 'minimax',
  muse: 'o200k',
};

/** 未知族兜底编码（蓝本：未知族一律 o200k_base） */
const FALLBACK_ENCODING = 'o200k';

/**
 * 目录 tokenizer 族解析为编码标识：已知族取映射；未知/缺省族兜底 o200k。
 * @param tokenizer 目录解析的 tokenizer 族（可空）
 * @returns 编码标识
 */
export function tokenizerEncodingForModel(tokenizer: string | null | undefined): string {
  if (tokenizer && Object.hasOwn(TOKENIZER_FAMILY_ENCODINGS, tokenizer)) {
    return TOKENIZER_FAMILY_ENCODINGS[tokenizer];
  }
  return FALLBACK_ENCODING;
}

/** token 计数三模式（蓝本 TokenCountMode） */
export type TokenCountMode = 'strict' | 'approximate' | 'upperbound';

/**
 * addon（精确计数层）未识别编码时的兜底折算：
 * strict/upperbound 用原始字节长（永不低估——宁可高估触发压缩也不过晚）；
 * approximate 用 bytes÷4 估算。addon 已识别时返回 0 哨兵（调用方采用 native 结果）。
 * @param params mode 计数模式；addonRecognized 精确层是否识别该编码；bytes 原始字节长
 * @returns 兜底 token 数；0 表示走 native 结果
 */
export function resolveTokenCountMode(params: {
  mode: TokenCountMode;
  addonRecognized: boolean;
  bytes: number;
}): number {
  if (params.addonRecognized) {
    return 0;
  }
  if (params.mode === 'approximate') {
    return Math.ceil(params.bytes / 4);
  }
  // info strict/upperbound：字节长兜底，永不低估
  return params.bytes;
}

/**
 * 近似 token 计数：委托共享 token 核心（CJK 1 token/字，其余 chars/4）。
 * 与渲染层计量条、chatContextCore 的 estimateTextTokens 同一实现，消除两端口径分叉。
 * @param text 待计文本
 * @returns 近似 token 数
 */
export function countTextTokensApprox(text: string): number {
  return estimateSharedTextTokens(text);
}

/** 最小输出收敛下限（窗口近满时轮次以 length 停而非 400 拒绝） */
export const MIN_FITTED_OUTPUT_TOKENS = 1024;

/**
 * 输出预算收敛常量：无条件从剩余空间扣除的请求级 headway（覆盖逐消息计量
 * 不可见的框架 token：generation prompt / 锚轮结束标记 / 推理包装）
 */
export const OUTPUT_FIT_HEADWAY_TOKENS = 64;

/** 输出收敛入参 */
export interface FitOutputTokensParams {
  /** 模型上下文窗口（token） */
  contextWindow?: number;
  /** 请求输出 cap（模型缺省或调用方指定） */
  maxTokens?: number;
  /** prompt 已占 token（provider 锚定或本地计数） */
  promptTokens: number;
}

/**
 * 输出 cap 收敛：prompt + output 不超窗口（Chat Completions 型 provider 会拒绝
 * prompt+max_tokens 超窗的请求）。cap 已适配时原样返回；无窗口/无 cap/非正窗口
 * 不收敛；收敛值 = 窗口 − prompt − headway，永不低于下限 1024。
 * @param params 收敛入参
 * @returns 收敛后输出 cap（undefined 表示不设置 cap）
 */
export function fitOutputTokensToContextWindow(params: FitOutputTokensParams): number | undefined {
  const requested = params.maxTokens;
  const contextWindow = params.contextWindow;
  if (!requested || !contextWindow || contextWindow <= 0) {
    return requested;
  }
  const room = contextWindow - params.promptTokens - OUTPUT_FIT_HEADWAY_TOKENS;
  if (room >= requested) {
    return requested;
  }
  return Math.max(MIN_FITTED_OUTPUT_TOKENS, room);
}

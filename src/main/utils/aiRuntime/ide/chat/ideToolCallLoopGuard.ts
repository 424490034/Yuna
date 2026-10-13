/**
 * ideToolCallLoopGuard — 工具调用死循环防护（两段式语义）
 * 防线目标：模型「成功返回的重复调用」死循环（完全相同 + 近重复）。
 * 两段式：连续重复达阈值 → 软纠正（调用方跳过执行、以纠正文本作工具结果回灌）；
 * 无视纠正再次达到阈值 → 硬停（调用方中止轮次）。
 * 近重复判定：同一工具且参数归一化后「完全相同」或「相似度 ≥ 阈值」均计入连续重复，
 * 覆盖"换少量参数"的语义空转（原实现仅拦逐字节完全相同的调用）。
 */

/** 防护配置：阈值（连续重复调用次数）与豁免名单 */
export interface IdeToolCallLoopGuardOptions {
  threshold: number;
  exemptTools?: readonly string[];
}

/** 单次调用判定：放行 / 软纠正（message 作为工具结果回灌，不执行真实调用）/ 硬停 */
export type IdeToolCallLoopVerdict =
  | { kind: 'allow' }
  | { kind: 'redirect'; message: string }
  | { kind: 'halt'; message: string };

/** 近重复相似度阈值（归一化参数 token 集的 Jaccard 系数） */
const NEAR_SIMILARITY_THRESHOLD = 0.8;

/** 软纠正文案（英文提示；含工具名与触发次数供模型定位） */
const REDIRECT_MESSAGE_TEMPLATE =
  '[loop-guard] Detected {count} consecutive repetitive calls to "{tool}" (same tool with identical or near-identical arguments). ' +
  'This call was NOT executed. Review the arguments and the tool result, then change strategy instead of repeating.';

/** 硬停文案（调用方将中止轮次；说明原因防模型误判为瞬时错误） */
const HALT_MESSAGE =
  '[loop-guard] Repetitive tool calls continued after redirect; generation aborted to prevent token waste. ' +
  'Summarize what you have so far and wait for the user.';

/** 递归规范化工具参数：key 排序 + 剔除装饰字段 */
function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const input = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(input).sort()) {
    output[key] = canonicalizeValue(input[key]);
  }
  return output;
}

/** 展平归一化参数为「路径=值」token 集（供相似度计算；数组按索引路径展开） */
function flattenTokens(value: unknown, prefix = ''): Set<string> {
  const tokens = new Set<string>();
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      for (const token of flattenTokens(item, `${prefix}[${index}]`)) {
        tokens.add(token);
      }
    });
    return tokens;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      for (const token of flattenTokens((value as Record<string, unknown>)[key], `${prefix}.${key}`)) {
        tokens.add(token);
      }
    }
    return tokens;
  }
  tokens.add(`${prefix}=${JSON.stringify(value)}`);
  return tokens;
}

/** Jaccard 相似度（两集合均空视为完全相似） */
function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) {
    return 1;
  }
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) {
      intersection += 1;
    }
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

export class IdeToolCallLoopGuard {
  private readonly threshold: number;
  private readonly exemptTools: ReadonlySet<string>;
  /** 上一条调用的工具名与规范化 hash（空串 = 无活跃连续序列） */
  private lastTool = '';
  private lastHash = '';
  /** 上一条调用的参数 token 集（近重复相似度基准） */
  private lastTokens: Set<string> = new Set();
  /** 连续重复调用累计 */
  private count = 0;
  /** 已软纠正未硬停标记（二次达到阈值即 halt，不给第三次） */
  private redirectArmed = false;

  constructor(options: IdeToolCallLoopGuardOptions) {
    this.threshold = Math.max(1, Math.trunc(options.threshold));
    this.exemptTools = new Set(options.exemptTools ?? []);
  }

  /** 记录一次工具调用并返回判定（调用方按 verdict 决定放行/回灌纠正文本/中止轮次） */
  record(toolName: string, args: unknown): IdeToolCallLoopVerdict {
    // info 豁免工具直接放行且不动连续计数状态（合法重复如轮询不应打断也不应计数）
    if (this.exemptTools.has(toolName)) {
      return { kind: 'allow' };
    }
    const normalized = canonicalizeValue(args);
    const hash = JSON.stringify([toolName, normalized]);
    const tokens = flattenTokens(normalized);
    // info 与上一条同工具且「完全相同或近重复」计入连续重复；否则重置序列
    const sameTool = toolName === this.lastTool;
    const exact = hash === this.lastHash;
    const near =
      sameTool && jaccardSimilarity(tokens, this.lastTokens) >= NEAR_SIMILARITY_THRESHOLD;
    if (sameTool && (exact || near)) {
      this.count += 1;
    } else {
      this.count = 1;
    }
    this.lastTool = toolName;
    this.lastHash = hash;
    this.lastTokens = tokens;
    if (this.count < this.threshold) {
      return { kind: 'allow' };
    }
    if (this.redirectArmed) {
      return { kind: 'halt', message: HALT_MESSAGE };
    }
    // info 达阈值首次触发：软纠正并重置计数重新武装（纠正一次、二次即杀）
    this.redirectArmed = true;
    this.count = 0;
    this.lastTool = '';
    this.lastHash = '';
    this.lastTokens = new Set();
    return {
      kind: 'redirect',
      message: REDIRECT_MESSAGE_TEMPLATE.replace('{count}', String(this.threshold)).replace(
        '{tool}',
        toolName,
      ),
    };
  }
}

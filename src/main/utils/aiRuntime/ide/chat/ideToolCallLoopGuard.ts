/**
 * ideToolCallLoopGuard — 工具调用死循环防护（对齐 omp ToolCallLoopGuard 两段式语义）
 * 防线目标：模型「成功返回的重复调用」死循环（错误上限门只防失败类循环，此处补齐行为层）。
 * 两段式：连续相同调用达阈值 → 软纠正（调用方跳过执行、以纠正文本作工具结果回灌）；
 * 无视纠正再次达到阈值 → 硬停（调用方中止轮次）。
 */

/** 防护配置：阈值（连续相同调用次数）与豁免名单 */
export interface IdeToolCallLoopGuardOptions {
  threshold: number;
  exemptTools?: readonly string[];
}

/** 单次调用判定：放行 / 软纠正（message 作为工具结果回灌，不执行真实调用）/ 硬停 */
export type IdeToolCallLoopVerdict =
  | { kind: 'allow' }
  | { kind: 'redirect'; message: string }
  | { kind: 'halt'; message: string };

/** 软纠正文案（对齐工具结果英文提示惯例；含工具名与触发次数供模型定位） */
const REDIRECT_MESSAGE_TEMPLATE =
  '[loop-guard] Detected {count} consecutive identical calls to "{tool}" (same tool + identical arguments). ' +
  'This call was NOT executed. Review the arguments and the tool result, then change strategy instead of repeating.';

/** 硬停文案（调用方将中止轮次；说明原因防模型误判为瞬时错误） */
const HALT_MESSAGE =
  '[loop-guard] Identical tool calls repeated again after redirect; generation aborted to prevent token waste. ' +
  'Summarize what you have so far and wait for the user.';

/** 递归规范化工具参数：key 排序 + 剔除装饰字段（对齐 omp canonicalizeToolCallValue） */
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

export class IdeToolCallLoopGuard {
  private readonly threshold: number;
  private readonly exemptTools: ReadonlySet<string>;
  /** 上一条非豁免调用的规范化 hash（空串 = 无活跃连续序列） */
  private lastHash = '';
  /** 连续相同调用累计 */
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
    const hash = JSON.stringify([toolName, canonicalizeValue(args)]);
    if (hash !== this.lastHash) {
      this.lastHash = hash;
      this.count = 1;
    } else {
      this.count += 1;
    }
    if (this.count < this.threshold) {
      return { kind: 'allow' };
    }
    if (this.redirectArmed) {
      return { kind: 'halt', message: HALT_MESSAGE };
    }
    // info 达阈值首次触发：软纠正并重置计数重新武装（omp 语义：纠正一次、二次即杀）
    this.redirectArmed = true;
    this.count = 0;
    this.lastHash = '';
    return {
      kind: 'redirect',
      message: REDIRECT_MESSAGE_TEMPLATE.replace('{count}', String(this.threshold)).replace(
        '{tool}',
        toolName,
      ),
    };
  }
}

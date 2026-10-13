/**
 * ideToolCallLoopGuard — 跨轮工具调用死循环防护（轮末记录 + 只注入重定向，不硬停）
 *
 * 记录每轮 assistant 的工具调用集合（名称 + 规范化参数，排序后 hash）；相邻轮集合完全相同则累计，
 * 达阈值返回重复检测。调用方据检测注入 `<system-interrupt>` 重定向提示，引导模型换参数/换工具/收尾——
 * 只重定向，不中止轮次（硬停兜底交由预算/续跑上限机制）。
 * 近重复判定：参数 key 排序规范化后整轮集合比对（覆盖顺序不同但内容相同的重复）。
 */

/** 防护配置：阈值（连续轮数）与豁免名单 */
export interface IdeToolCallLoopGuardOptions {
  threshold: number;
  exemptTools?: readonly string[];
}

/** 一轮内的单条工具调用（判定输入） */
export interface IdeTurnToolCall {
  /** 工具名 */
  name: string;
  /** 调用参数 */
  args: unknown;
}

/** 重复工具调用检测结果（供调用方渲染重定向提示） */
export interface IdeToolCallLoopDetection {
  /** 触发重复的工具名 */
  toolName: string;
  /** 连续重复轮数 */
  count: number;
  /** 参数摘要（规范化 JSON，截断） */
  argumentsSummary: string;
}

/** 参数摘要字符上限 */
const ARGUMENTS_SUMMARY_LIMIT = 400;

/** 递归规范化工具参数：key 排序（跨轮集合比对用，顺序差异不误判） */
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

/** 参数摘要（规范化 JSON，超限截断） */
function summarizeArguments(args: unknown): string {
  const text = JSON.stringify(canonicalizeValue(args)) ?? '';
  return text.length > ARGUMENTS_SUMMARY_LIMIT ? `${text.slice(0, ARGUMENTS_SUMMARY_LIMIT)}…` : text;
}

/**
 * 跨轮工具调用死循环防护：轮末调用 recordTurn 记录本轮工具调用集合，
 * 相邻轮集合完全相同则累计，达阈值返回重复检测（否则 null）。
 */
export class IdeToolCallLoopGuard {
  private readonly threshold: number;
  private readonly exemptTools: ReadonlySet<string>;
  /** 上一轮工具调用集合 hash（undefined = 无活跃序列） */
  private lastHash: string | undefined;
  /** 连续相同集合的轮数累计 */
  private count = 0;

  constructor(options: IdeToolCallLoopGuardOptions) {
    this.threshold = Math.max(1, Math.trunc(options.threshold));
    this.exemptTools = new Set(options.exemptTools ?? []);
  }

  /** 记录一轮工具调用并返回重复检测（无调用/全豁免/未达阈值返回 null） */
  recordTurn(toolCalls: readonly IdeTurnToolCall[]): IdeToolCallLoopDetection | null {
    if (toolCalls.length === 0) {
      this.reset();
      return null;
    }
    // info 全豁免工具轮不参与检测（合法轮询类调用）
    if (toolCalls.every((call) => this.exemptTools.has(call.name))) {
      this.reset();
      return null;
    }
    const canonicalCalls = toolCalls
      .map((call) => JSON.stringify([call.name, canonicalizeValue(call.args)]))
      .sort();
    const turnHash = JSON.stringify(canonicalCalls);
    if (turnHash === this.lastHash) {
      this.count += 1;
    } else {
      this.lastHash = turnHash;
      this.count = 1;
    }
    if (this.count < this.threshold) {
      return null;
    }
    const reportCall =
      toolCalls.find((call) => !this.exemptTools.has(call.name)) ?? toolCalls[0]!;
    return {
      toolName: reportCall.name,
      count: this.count,
      argumentsSummary: summarizeArguments(reportCall.args),
    };
  }

  /** 清空连续序列（非重复轮 / 空轮 / 全豁免轮调用） */
  private reset(): void {
    this.lastHash = undefined;
    this.count = 0;
  }
}

/** 渲染跨轮重定向提示（`<system-interrupt>` 形态；只引导换策略，不中止） */
export function renderLoopRedirect(detection: IdeToolCallLoopDetection): string {
  return [
    '<system-interrupt reason="tool_call_loop_detected">',
    `You called \`${detection.toolName}\` ${detection.count} consecutive turns with identical arguments:`,
    `\`${detection.argumentsSummary}\``,
    '',
    `NEVER call \`${detection.toolName}\` with those arguments again. Use different arguments, choose another tool, or summarize findings and yield if complete.`,
    '</system-interrupt>',
  ].join('\n');
}

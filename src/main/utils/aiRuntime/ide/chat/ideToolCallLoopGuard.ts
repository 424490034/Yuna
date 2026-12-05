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
  /** 工具调用稳定标识（用于回查本次调用结果） */
  toolCallId?: string;
  /** 工具返回结果 */
  result?: unknown;
  /** 本轮该调用是否解析不到对应工具（优先于 options.unresolvedToolCallIds） */
  unresolved?: boolean;
}

/** 每轮附加信号 */
export interface IdeToolCallLoopTurnOptions {
  /** 本轮解析不到工具的调用 id（与 toolCalls 对应） */
  unresolvedToolCallIds?: readonly string[];
  /** 本轮 assistant 可见文本（漂移指纹仅在文本也重复时计入） */
  assistantText?: string;
}

/** 工具循环检测类型 */
export type IdeToolCallLoopKind = 'repeated_tool_call' | 'unresolved_tool_call';

/** 重复工具调用检测结果（供调用方渲染重定向提示） */
export interface IdeToolCallLoopDetection {
  /** 检测类型（缺省按 repeated 兼容旧调用方） */
  kind?: IdeToolCallLoopKind;
  /** 触发重复的工具名 */
  toolName: string;
  /** 连续重复轮数 */
  count: number;
  /** 参数摘要（规范化 JSON，截断） */
  argumentsSummary: string;
  /** 本次重复调用的结果摘要（截断；无文本结果为空字符串） */
  resultSummary: string;
}

/** 参数摘要字符上限 */
const ARGUMENTS_SUMMARY_LIMIT = 400;

/** 结果摘要字符上限 */
const RESULT_SUMMARY_LIMIT = 200;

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
    // info 意图字段每轮都可能变化，不参与指纹与摘要之外的判定
    if (key === '__intent' || key === 'INTENT_FIELD') {
      continue;
    }
    output[key] = canonicalizeValue(input[key]);
  }
  return output;
}

/** 参数摘要（规范化 JSON，超限截断） */
function summarizeArguments(args: unknown): string {
  const text = JSON.stringify(canonicalizeValue(args)) ?? '';
  return text.length > ARGUMENTS_SUMMARY_LIMIT ? `${text.slice(0, ARGUMENTS_SUMMARY_LIMIT)}…` : text;
}

/** JSON 序列化结果（循环引用等异常返回空字符串） */
function stringifyResult(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/** 提取结果原始文本（无法提取时返回空字符串） */
function extractToolResultText(result: unknown): string {
  if (typeof result === 'string') {
    return result;
  }
  if (Array.isArray(result)) {
    return stringifyResult(result);
  }
  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    if (typeof record.output === 'string') {
      return record.output;
    }
    if (record.output && typeof record.output === 'object') {
      return stringifyResult(record.output);
    }
    return stringifyResult(record);
  }
  return '';
}

/**
 * 工具结果摘要：优先取字符串 / output 文本，其余 JSON 化；
 * 压缩空白后截断到 200 字符并追加省略号，无法提取返回空字符串。
 */
export function summarizeToolResult(result: unknown): string {
  const text = extractToolResultText(result).replace(/\s+/g, ' ').trim();
  if (text.length === 0) {
    return '';
  }
  return text.length > RESULT_SUMMARY_LIMIT
    ? `${text.slice(0, RESULT_SUMMARY_LIMIT)}…`
    : text;
}

/** 路径/URL 类参数键：数字属语义一部分，必须逐字保留 */
const VERBATIM_PATH_KEYS: ReadonlySet<string> = new Set([
  'path',
  'paths',
  'file_path',
  'filepath',
  'file',
  'files',
  'filename',
  'dir',
  'directory',
  'folder',
  'cwd',
  'root',
  'url',
  'uri',
  'endpoint',
  'target',
  'source',
  'destination',
]);

/** 分页/区间类参数键：逐字保留，避免合法 sweep 被误判 */
const VERBATIM_PROGRESS_KEYS: ReadonlySet<string> = new Set([
  'skip',
  'offset',
  'cursor',
  'page',
  'limit',
  'since',
  'before',
  'after',
  'start',
  'end',
  'from',
  'first',
  'take',
  'count',
  'range',
  'line',
  'lines',
]);

/** 不参与指纹的意图字段（每轮都可能变化） */
const INTENT_FIELDS: ReadonlySet<string> = new Set(['__intent', 'INTENT_FIELD']);

/** 未解析工具结果文本形态（tool not found / NoSuchTool 等） */
const UNRESOLVED_TOOL_RESULT_PATTERN =
  /tool[^\n]{0,40}(?:not found|does not exist|doesn't exist|unknown|unavailable)|no such tool|unknown tool|工具[^\n]{0,10}(?:不存在|未找到|不可用)/i;

/** 参数键是否逐字保留 */
function isVerbatimArgumentKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return VERBATIM_PATH_KEYS.has(normalized) || VERBATIM_PROGRESS_KEYS.has(normalized);
}

/**
 * 漂移归一化：字符串内数字折叠为 `#`、数字字面量折叠为固定标记；
 * 路径/分页类参数键逐字保留，数组/对象递归处理并跳过意图字段。
 */
function normalizeToolCallValue(value: unknown, key?: string): unknown {
  if (key !== undefined && isVerbatimArgumentKey(key)) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeToolCallValue(item));
  }
  if (value && typeof value === 'object') {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const childKey of Object.keys(input).sort()) {
      if (INTENT_FIELDS.has(childKey)) {
        continue;
      }
      output[childKey] = normalizeToolCallValue(input[childKey], childKey);
    }
    return output;
  }
  if (typeof value === 'string') {
    return value.replace(/\d+/g, '#');
  }
  if (typeof value === 'number') {
    return '#number';
  }
  return value;
}

/** 归一化 assistant 文本（压缩空白；漂移指纹仅在文本完全一致时计入） */
function normalizeAssistantText(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** 工具结果是否为「工具不存在/未解析」错误文本 */
export function isUnresolvedToolResult(result: unknown): boolean {
  const text = extractToolResultText(result);
  return text.length > 0 && UNRESOLVED_TOOL_RESULT_PATTERN.test(text);
}

/** 读取结果元数据布尔字段（idle / noop 轮判定） */
function readResultFlag(result: unknown, key: 'useless' | 'noop'): boolean {
  if (!result || typeof result !== 'object') {
    return false;
  }
  return (result as Record<string, unknown>)[key] === true;
}

/** 按 toolCallId 定位重复调用自身的工具结果（找不到返回 undefined） */
function resolveReportResult(
  toolCalls: readonly IdeTurnToolCall[],
  reportCall: IdeTurnToolCall,
): unknown {
  if (reportCall.toolCallId === undefined) {
    return undefined;
  }
  return toolCalls.find((call) => call.toolCallId === reportCall.toolCallId)?.result;
}

/**
 * 跨轮工具调用死循环防护：轮末调用 recordTurn 记录本轮工具调用集合，
 * 相邻轮集合完全相同则累计，达阈值返回重复检测（否则 null）。
 */
export class IdeToolCallLoopGuard {
  private readonly threshold: number;
  private readonly exemptTools: ReadonlySet<string>;
  /** 上一轮工具调用集合精确 hash（undefined = 无活跃序列） */
  private lastHash: string | undefined;
  /** 连续相同集合的轮数累计 */
  private count = 0;
  /** 上一轮归一化（数字折叠）hash */
  private lastNormalizedHash: string | undefined;
  /** 上一轮 assistant 文本指纹 */
  private lastAssistantText: string | undefined;
  /** 连续未解析工具调用轮数 */
  private unresolvedCount = 0;

  constructor(options: IdeToolCallLoopGuardOptions) {
    this.threshold = Math.max(1, Math.trunc(options.threshold));
    this.exemptTools = new Set(options.exemptTools ?? []);
  }

  /**
   * 记录一轮工具调用并返回检测（无调用/豁免 idle 轮/未达阈值返回 null）。
   * @param toolCalls 本轮工具调用
   * @param options 本轮附加信号（未解析调用 id、assistant 文本）
   */
  recordTurn(
    toolCalls: readonly IdeTurnToolCall[],
    options?: IdeToolCallLoopTurnOptions,
  ): IdeToolCallLoopDetection | null {
    if (toolCalls.length === 0) {
      this.reset();
      return null;
    }
    const unresolvedIds = new Set<string>(options?.unresolvedToolCallIds ?? []);
    for (const call of toolCalls) {
      if (call.unresolved === true && call.toolCallId) {
        unresolvedIds.add(call.toolCallId);
      }
    }
    // info 全部调用都无法解析：无论工具名/参数如何变化都累计未解析连击
    const hasUnresolvedSignal =
      unresolvedIds.size > 0 || toolCalls.some((call) => call.unresolved === true);
    const allUnresolved =
      hasUnresolvedSignal &&
      toolCalls.every(
        (call) =>
          call.unresolved === true ||
          (call.toolCallId !== undefined && unresolvedIds.has(call.toolCallId)),
      );
    const allExempt = toolCalls.every((call) => this.exemptTools.has(call.name));
    const anyNoop = toolCalls.some((call) => readResultFlag(call.result, 'noop'));
    if (allUnresolved) {
      this.unresolvedCount += 1;
    } else {
      this.unresolvedCount = 0;
      // info 全豁免轮：noop 轮计入；idle 轮保留序列；其余豁免轮重置
      if (allExempt && !anyNoop) {
        const idle = toolCalls.every((call) => readResultFlag(call.result, 'useless'));
        if (idle) {
          return null;
        }
        this.reset();
        return null;
      }
    }
    const canonicalCalls = toolCalls
      .map((call) => JSON.stringify([call.name, canonicalizeValue(call.args)]))
      .sort();
    const exactHash = JSON.stringify(canonicalCalls);
    const normalizedCalls = toolCalls
      .map((call) => JSON.stringify([call.name, normalizeToolCallValue(call.args)]))
      .sort();
    const normalizedHash = JSON.stringify(normalizedCalls);
    const assistantText = normalizeAssistantText(options?.assistantText);
    const normalizedRepeat =
      assistantText.length > 0 &&
      normalizedHash === this.lastNormalizedHash &&
      assistantText === this.lastAssistantText;
    if (exactHash === this.lastHash || normalizedRepeat) {
      this.count += 1;
    } else {
      this.count = 1;
    }
    this.lastHash = exactHash;
    this.lastNormalizedHash = assistantText ? normalizedHash : undefined;
    this.lastAssistantText = assistantText || undefined;
    // info 未解析连击优先于普通重复
    if (this.unresolvedCount >= this.threshold) {
      const reportCall = toolCalls[toolCalls.length - 1]!;
      return {
        kind: 'unresolved_tool_call',
        toolName: reportCall.name,
        count: this.unresolvedCount,
        argumentsSummary: summarizeArguments(reportCall.args),
        resultSummary: summarizeToolResult(
          reportCall.result ?? resolveReportResult(toolCalls, reportCall),
        ),
      };
    }
    if (this.count < this.threshold) {
      return null;
    }
    const reportCall =
      toolCalls.find((call) => !this.exemptTools.has(call.name)) ?? toolCalls[0]!;
    return {
      kind: 'repeated_tool_call',
      toolName: reportCall.name,
      count: this.count,
      argumentsSummary: summarizeArguments(reportCall.args),
      resultSummary: summarizeToolResult(resolveReportResult(toolCalls, reportCall)),
    };
  }

  /** 清空连续序列（非重复轮 / 空轮 / 非 idle 全豁免轮调用） */
  private reset(): void {
    this.lastHash = undefined;
    this.count = 0;
    this.lastNormalizedHash = undefined;
    this.lastAssistantText = undefined;
    this.unresolvedCount = 0;
  }
}

/** 渲染跨轮重定向提示（`<system-interrupt>` 形态；只引导换策略，不中止） */
export function renderLoopRedirect(detection: IdeToolCallLoopDetection): string {
  if (detection.kind === 'unresolved_tool_call') {
    return [
      '<system-interrupt reason="tool_call_loop_detected">',
      `You called tools that do not exist ${detection.count} consecutive turns (last: \`${detection.toolName}\`).`,
      `\`${detection.argumentsSummary}\``,
      `Last result (truncated): \`${detection.resultSummary || '(no text result)'}\``,
      '',
      'Only call tools that exist and are currently available. 只调用已定义工具，不要编造工具名；若工具缺失请先确认可用工具或收尾说明。',
      '</system-interrupt>',
    ].join('\n');
  }
  return [
    '<system-interrupt reason="tool_call_loop_detected">',
    `You called \`${detection.toolName}\` ${detection.count} consecutive turns with identical arguments:`,
    `\`${detection.argumentsSummary}\``,
    `Last result (truncated): \`${detection.resultSummary || '(no text result)'}\``,
    '',
    `Break the loop now: stop repeating \`${detection.toolName}\` with those arguments. Step back and change your approach—use different arguments, choose another tool, ask for clarification if blocked, or summarize findings and yield if the task is complete.`,
    'Act on one concrete next step instead of re-planning or narrating intended actions.',
    '</system-interrupt>',
  ].join('\n');
}

/**
 * cuaMetricsLogCore — CUA 链路结构化指标日志格式化纯函数。
 *
 * 职责：
 *   1. 生成可写入 ai.log 的单行 JSON 事件（审批等待 / 工具调用 / 工具媒体 / 每步首事件）
 *   2. 从工具异常中提取稳定错误码，供排障按错误码聚合
 *
 * 约束：
 *   - 只做格式化，不引入 IO 依赖
 *   - 缺省字段不输出，保持日志体积可控
 */

/** 审批等待指标输入 */
export interface ApprovalWaitMetricInput {
  /** 线程 id */
  threadId: string;
  /** 工具名 */
  toolName: string;
  /** 审批 id（存在时记录） */
  approvalId?: string;
  /** 审批等待终态 */
  outcome: string;
  /** 从发起到结算的等待耗时（毫秒） */
  waitedMs: number;
  /** 映射后的四态审批结论（存在时记录） */
  mappedOutcome?: string;
  /** 子任务 id（存在时记录） */
  agentId?: string;
}

/**
 * 格式化审批等待指标日志行
 *
 * @param input 审批等待指标
 * @returns 单行 JSON 文本
 */
export function formatApprovalWaitLog(input: ApprovalWaitMetricInput): string {
  return JSON.stringify({
    event: 'approval.wait',
    threadId: input.threadId,
    toolName: input.toolName,
    ...(input.approvalId ? { approvalId: input.approvalId } : {}),
    outcome: input.outcome,
    waitedMs: Math.max(0, Math.round(input.waitedMs)),
    ...(input.mappedOutcome ? { mappedOutcome: input.mappedOutcome } : {}),
    ...(input.agentId ? { agentId: input.agentId } : {}),
  });
}

/** 工具调用指标输入 */
export interface ToolCallMetricInput {
  /** 线程 id（存在时记录） */
  threadId?: string;
  /** 工具名 */
  toolName: string;
  /** 调用 id */
  callId?: string;
  /** 执行耗时（毫秒） */
  durationMs: number;
  /** 是否失败 */
  isError: boolean;
  /** 稳定错误码（存在时记录） */
  errorCode?: string;
}

/**
 * 格式化工具调用指标日志行
 *
 * @param input 工具调用指标
 * @returns 单行 JSON 文本
 */
export function formatToolCallLog(input: ToolCallMetricInput): string {
  return JSON.stringify({
    event: 'tool.call',
    ...(input.threadId ? { threadId: input.threadId } : {}),
    toolName: input.toolName,
    ...(input.callId ? { callId: input.callId } : {}),
    durationMs: Math.max(0, Math.round(input.durationMs)),
    isError: input.isError,
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
  });
}

/** 工具媒体指标输入（截图读取与编码字节数） */
export interface ToolMediaMetricInput {
  /** 线程 id（存在时记录） */
  threadId?: string;
  /** 工具名 */
  toolName: string;
  /** 原始媒体块总数 */
  images: number;
  /** 实际重编码数 */
  reencoded: number;
  /** 跳过数 */
  skipped: number;
  /** 失败数 */
  failed: number;
  /** 输入字节总数 */
  inputBytes: number;
  /** 输出字节总数 */
  outputBytes: number;
}

/**
 * 格式化工具媒体指标日志行
 *
 * @param input 工具媒体指标
 * @returns 单行 JSON 文本
 */
export function formatToolMediaLog(input: ToolMediaMetricInput): string {
  return JSON.stringify({
    event: 'tool.media',
    ...(input.threadId ? { threadId: input.threadId } : {}),
    toolName: input.toolName,
    images: input.images,
    reencoded: input.reencoded,
    skipped: input.skipped,
    failed: input.failed,
    inputBytes: input.inputBytes,
    outputBytes: input.outputBytes,
  });
}

/** 每步首事件指标输入 */
export interface StepMetricInput {
  /** 线程 id */
  threadId: string;
  /** 步号 */
  step: number;
  /** 首个事件类型 */
  firstEventKind: string;
  /** 从本步开始到首个事件耗时（毫秒） */
  elapsedMs: number;
  /** 模型 id（存在时记录） */
  modelId?: string;
  /** 服务方（存在时记录） */
  provider?: string;
}

/**
 * 格式化每步首事件指标日志行
 *
 * @param input 每步首事件指标
 * @returns 单行 JSON 文本
 */
export function formatStepMetricLog(input: StepMetricInput): string {
  return JSON.stringify({
    event: 'turn.step',
    threadId: input.threadId,
    step: input.step,
    firstEventKind: input.firstEventKind,
    elapsedMs: Math.max(0, Math.round(input.elapsedMs)),
    ...(input.modelId ? { modelId: input.modelId } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
  });
}

/**
 * 从工具异常或执行结果中提取稳定错误码
 *
 * @param error 错误对象或错误文本
 * @returns 稳定错误码；无法提取时返回 undefined
 */
export function extractToolErrorCode(error: unknown): string | undefined {
  if (typeof error === 'string') {
    return extractCodeFromText(error);
  }
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const record = error as Record<string, unknown>;
  for (const key of ['code', 'errorCode']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  if (typeof record.message === 'string') {
    return extractCodeFromText(record.message);
  }
  return undefined;
}

/**
 * 从错误文本中提取常见错误码形态
 *
 * @param text 错误文本
 * @returns 错误码；无匹配时返回 undefined
 */
function extractCodeFromText(text: string): string | undefined {
  const bracket = /\[([A-Z][A-Z0-9_]{2,})\]/u.exec(text);
  if (bracket?.[1]) {
    return bracket[1];
  }
  const plain = /\b([A-Z][A-Z0-9_]{3,})\b/u.exec(text);
  return plain?.[1];
}

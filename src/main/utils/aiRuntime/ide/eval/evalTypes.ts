// Eval 单元格最终状态
export type EvalCellStatus = 'ok' | 'error' | 'timeout' | 'cancelled';

// Eval 单元格停止原因
export type EvalStopReason = 'cell-timeout' | 'total-budget' | 'cancelled';

// Eval 输出值类别
export type EvalValueKind =
  | 'undefined'
  | 'null'
  | 'boolean'
  | 'number'
  | 'bigint'
  | 'string'
  | 'symbol'
  | 'array'
  | 'object'
  | 'function'
  | 'error'
  | 'unknown';

// Eval 输出截断原因
export type EvalTruncationReason = 'lines' | 'bytes' | 'items' | 'depth';

// Eval 输出截断标记
export interface EvalTruncationMarker {
  reason: EvalTruncationReason;
  omittedLines: number;
  omittedBytes: number;
  omittedItems: number;
}

// Eval 带截断信息的文本
export interface EvalCappedText {
  text: string;
  truncated: boolean;
  markers: EvalTruncationMarker[];
  originalBytes: number;
  originalLines: number;
}

// Eval 单元格输出
export interface EvalCellOutput extends EvalCappedText {
  kind: EvalValueKind;
}

// Eval 单元格错误
export interface EvalCellError {
  name: string;
  message: string;
  stack?: string;
  text: string;
}

// Eval 单元格执行请求
export interface EvalCellRequest {
  cellId?: string;
  code: string;
  filename?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

// Eval 单元格执行结果
export interface EvalCellResult {
  cellId: string;
  status: EvalCellStatus;
  output?: EvalCellOutput;
  error?: EvalCellError;
  stopReason?: EvalStopReason;
  durationMs: number;
}

// Eval 输出上限
export interface EvalOutputLimits {
  maxLines: number;
  maxBytes: number;
  maxDepth: number;
  maxArrayItems: number;
  maxObjectKeys: number;
}

// Eval 内核启动选项
export interface EvalKernelOptions {
  perCellTimeoutMs?: number;
  totalBudgetMs?: number;
  outputLimits?: Partial<EvalOutputLimits>;
  memoryLimitBytes?: number;
}

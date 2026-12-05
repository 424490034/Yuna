// Eval 单元格最终状态
export type EvalCellStatus = 'ok' | 'error' | 'timeout' | 'cancelled';

// Eval 单元格停止原因
export type EvalStopReason = 'cell-timeout' | 'total-budget' | 'cancelled' | 'idle-timeout';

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
export type EvalTruncationReason = 'lines' | 'bytes' | 'items' | 'depth' | 'views';

// Eval 输出截断标记
export interface EvalTruncationMarker {
  reason: EvalTruncationReason;
  omittedLines: number;
  omittedBytes: number;
  omittedItems: number;
  // 继续读取的起始行号，视图截断时省略
  nextOffset?: number;
}

// Eval 结构化视图类别
export type EvalViewKind = 'json';

// Eval 结构化视图
export interface EvalView {
  // 视图类别
  kind: EvalViewKind;
  // 视图承载的 JSON 值
  value: unknown;
}

// Eval 视图条目：text 为输出文本中对应的片段
export interface EvalViewEntry {
  // 对应输出片段
  text: string;
  // 结构化视图
  view: EvalView;
}

// Eval 带截断信息的文本
export interface EvalCappedText {
  text: string;
  truncated: boolean;
  markers: EvalTruncationMarker[];
  originalBytes: number;
  originalLines: number;
  // 截断后可继续读取的起始行号
  nextOffset?: number;
}

// Eval 单元格输出
export interface EvalCellOutput extends EvalCappedText {
  kind: EvalValueKind;
  // 输出文本对应的结构化视图（仅数组/对象）
  views?: EvalViewEntry[];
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
  // 单次输出保留的视图数量上限
  maxViews: number;
  // 单个视图 JSON 的字节上限
  maxViewBytes: number;
}

// Eval 内核启动选项
export interface EvalKernelOptions {
  perCellTimeoutMs?: number;
  totalBudgetMs?: number;
  outputLimits?: Partial<EvalOutputLimits>;
  memoryLimitBytes?: number;
}

// Eval 空闲看门狗选项
export interface EvalIdleWatchdogOptions {
  // 空闲阈值毫秒，不大于零表示关闭
  idleTimeoutMs: number;
  // 空闲到点回调，仅触发一次
  onIdle: () => void;
}

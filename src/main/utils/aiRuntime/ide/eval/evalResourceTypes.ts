// 资源违规代码
export type EvalResourceErrorCode =
  | 'max-cells-exceeded'
  | 'max-tool-calls-exceeded'
  | 'max-concurrent-cells-exceeded'
  | 'prelude-too-large'
  | 'code-too-large';

// 资源违规描述
export interface EvalResourceViolation {
  // 违规代码
  code: EvalResourceErrorCode;
  // 配置上限
  limit: number;
  // 实际用量
  actual: number;
  // 可读说明
  message: string;
}

// 资源控制选项
export interface EvalResourceOptions {
  // 最大单元格数量
  maxCells?: number;
  // 最大工具调用总数
  maxToolCalls?: number;
  // 最大前置代码字节数
  maxPreludeBytes?: number;
  // 最大单元格代码字节数
  maxCodeBytes?: number;
  // 最大并发单元格数量
  maxConcurrentCells?: number;
  // 单单元格超时时间，用于报告
  perCellTimeoutMs?: number;
  // 会话总预算时间，用于报告
  totalBudgetMs?: number;
  // 内存上限，用于报告
  memoryLimitBytes?: number;
}

// 资源报告
export interface EvalResourceReport {
  // 已接受单元格数量
  cells: number;
  // 单元格上限
  maxCells: number | null;
  // 已记录工具调用数量
  toolCalls: number;
  // 工具调用上限
  maxToolCalls: number | null;
  // 前置代码实际字节数
  preludeBytes: number;
  // 前置代码上限
  maxPreludeBytes: number | null;
  // 最近一次代码实际字节数
  lastCodeBytes: number;
  // 代码字节上限
  maxCodeBytes: number | null;
  // 并发峰值
  peakConcurrentCells: number;
  // 并发上限
  maxConcurrentCells: number;
  // 内存上限
  memoryLimitBytes: number | null;
  // 单单元格超时
  perCellTimeoutMs: number;
  // 会话总预算
  totalBudgetMs: number | null;
  // 已运行时间
  elapsedMs: number;
  // 总预算剩余时间
  remainingBudgetMs: number | null;
}

// 资源控制器
export interface EvalResourceGuard {
  // 校验前置代码
  checkPrelude: (prelude?: string) => EvalResourceViolation | null;
  // 开始一个单元格，返回违规或 null
  beginCell: (code: string) => EvalResourceViolation | null;
  // 结束当前单元格
  endCell: () => void;
  // 记录一次工具调用
  recordToolCall: () => EvalResourceViolation | null;
  // 读取资源报告
  report: () => EvalResourceReport;
}

// 资源上限错误，供创建阶段抛出
export class EvalResourceLimitError extends Error {
  // 违规代码
  readonly code: EvalResourceErrorCode;
  // 配置上限
  readonly limit: number;
  // 实际用量
  readonly actual: number;

  constructor(violation: EvalResourceViolation) {
    super(violation.message);
    this.name = 'EvalResourceLimitError';
    this.code = violation.code;
    this.limit = violation.limit;
    this.actual = violation.actual;
  }
}

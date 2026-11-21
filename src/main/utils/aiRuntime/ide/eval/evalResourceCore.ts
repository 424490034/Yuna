import type {
  EvalResourceErrorCode,
  EvalResourceGuard,
  EvalResourceOptions,
  EvalResourceReport,
  EvalResourceViolation,
} from './evalResourceTypes';
import type { EvalSettings } from './evalSettingsCore';

export { EvalResourceLimitError } from './evalResourceTypes';
export type {
  EvalResourceErrorCode,
  EvalResourceGuard,
  EvalResourceOptions,
  EvalResourceReport,
  EvalResourceViolation,
} from './evalResourceTypes';

// 从 Eval 设置生成资源控制选项
export function createEvalResourceOptionsFromSettings(settings: EvalSettings): EvalResourceOptions {
  return {
    maxCells: settings.maxCells,
    maxToolCalls: settings.maxToolCalls,
    maxPreludeBytes: settings.maxPreludeBytes,
    maxCodeBytes: settings.maxCodeBytes,
    perCellTimeoutMs: settings.perCellTimeoutMs,
    totalBudgetMs: settings.totalBudgetMs,
    memoryLimitBytes: settings.memoryLimitBytes,
  };
}

// 归一化数量上限，未配置时返回 null
function normalizeLimit(value: number | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.floor(value));
}

// 归一化并发上限，至少为一
function normalizeConcurrency(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 1;
  }
  return Math.max(1, Math.floor(value));
}

// 归一化超时时间，默认五秒
function normalizeTimeout(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 5000;
  }
  return Math.max(0, Math.floor(value));
}

// 计算文本的 UTF-8 字节数
function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

// 构造超限描述
function buildViolation(
  code: EvalResourceErrorCode,
  limit: number,
  actual: number,
  label: string,
): EvalResourceViolation {
  return {
    code,
    limit,
    actual,
    message: `${label}超出上限：实际 ${actual}，上限 ${limit}`,
  };
}

// 创建会话资源控制器
export function createEvalResourceGuard(
  options: EvalResourceOptions = {},
): EvalResourceGuard {
  // 单元格上限
  const maxCells = normalizeLimit(options.maxCells);
  // 工具调用上限
  const maxToolCalls = normalizeLimit(options.maxToolCalls);
  // 前置代码上限
  const maxPreludeBytes = normalizeLimit(options.maxPreludeBytes);
  // 代码字节上限
  const maxCodeBytes = normalizeLimit(options.maxCodeBytes);
  // 并发上限
  const maxConcurrentCells = normalizeConcurrency(options.maxConcurrentCells);
  // 单单元格超时
  const perCellTimeoutMs = normalizeTimeout(options.perCellTimeoutMs);
  // 会话总预算
  const totalBudgetMs = normalizeLimit(options.totalBudgetMs);
  // 内存上限
  const memoryLimitBytes = normalizeLimit(options.memoryLimitBytes);
  // 会话开始时间
  const startedAt = Date.now();
  // 已接受单元格数量
  let cells = 0;
  // 工具调用数量
  let toolCalls = 0;
  // 前置代码字节数
  let preludeBytes = 0;
  // 最近代码字节数
  let lastCodeBytes = 0;
  // 当前并发数
  let activeCells = 0;
  // 并发峰值
  let peakConcurrentCells = 0;

  // 校验前置代码字节数
  const checkPrelude = (prelude?: string): EvalResourceViolation | null => {
    preludeBytes = typeof prelude === 'string' ? utf8Bytes(prelude) : 0;
    if (maxPreludeBytes !== null && preludeBytes > maxPreludeBytes) {
      return buildViolation(
        'prelude-too-large',
        maxPreludeBytes,
        preludeBytes,
        '前置代码字节数',
      );
    }
    return null;
  };

  // 开始一个单元格并校验全部单元格级上限
  const beginCell = (code: string): EvalResourceViolation | null => {
    lastCodeBytes = utf8Bytes(code);
    if (maxCells !== null && cells >= maxCells) {
      return buildViolation('max-cells-exceeded', maxCells, cells, '单元格数量');
    }
    if (activeCells >= maxConcurrentCells) {
      return buildViolation(
        'max-concurrent-cells-exceeded',
        maxConcurrentCells,
        activeCells,
        '并发单元格数量',
      );
    }
    if (maxCodeBytes !== null && lastCodeBytes > maxCodeBytes) {
      return buildViolation('code-too-large', maxCodeBytes, lastCodeBytes, '代码字节数');
    }
    cells += 1;
    activeCells += 1;
    peakConcurrentCells = Math.max(peakConcurrentCells, activeCells);
    return null;
  };

  // 结束当前单元格并释放并发名额
  const endCell = (): void => {
    activeCells = Math.max(0, activeCells - 1);
  };

  // 记录工具调用并校验总数上限
  const recordToolCall = (): EvalResourceViolation | null => {
    if (maxToolCalls !== null && toolCalls >= maxToolCalls) {
      return buildViolation(
        'max-tool-calls-exceeded',
        maxToolCalls,
        toolCalls,
        '工具调用次数',
      );
    }
    toolCalls += 1;
    return null;
  };

  // 读取资源报告快照
  const report = (): EvalResourceReport => {
    const elapsedMs = Math.max(0, Date.now() - startedAt);
    const remainingBudgetMs =
      totalBudgetMs === null ? null : Math.max(0, totalBudgetMs - elapsedMs);
    return {
      cells,
      maxCells,
      toolCalls,
      maxToolCalls,
      preludeBytes,
      maxPreludeBytes,
      lastCodeBytes,
      maxCodeBytes,
      peakConcurrentCells,
      maxConcurrentCells,
      memoryLimitBytes,
      perCellTimeoutMs,
      totalBudgetMs,
      elapsedMs,
      remainingBudgetMs,
    };
  };

  return { checkPrelude, beginCell, endCell, recordToolCall, report };
}

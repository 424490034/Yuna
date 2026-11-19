import { capEvalText } from './evalOutputCapCore';
import { buildErrorResult } from './evalResultCore';
import type { EvalCellResult, EvalOutputLimits, EvalValueKind } from './evalTypes';

// Python 工作进程返回的错误帧
export interface PythonCellErrorFrame {
  name?: string;
  message?: string;
  traceback?: string;
}

// Python 工作进程返回的单元格帧
export interface PythonCellFrame {
  id?: string;
  type?: string;
  status: 'ok' | 'error';
  stdout?: string;
  stderr?: string;
  value?: string | null;
  valueKind?: string;
  error?: PythonCellErrorFrame;
}

// Python 值类别映射到统一输出类别
const PYTHON_VALUE_KINDS: Record<string, EvalValueKind> = {
  undefined: 'undefined',
  null: 'null',
  boolean: 'boolean',
  number: 'number',
  string: 'string',
  array: 'array',
  object: 'object',
};

// 合并标准输出、标准错误与表达式结果
function joinCellText(stdout: string, stderr: string, value: string | null): string {
  const parts: string[] = [];
  const trimmedOut = stdout.trimEnd();
  const trimmedErr = stderr.trimEnd();
  if (trimmedOut.length > 0) {
    parts.push(trimmedOut);
  }
  if (trimmedErr.length > 0) {
    parts.push(trimmedErr);
  }
  if (value !== null && value.length > 0) {
    parts.push(value);
  }
  return parts.join('\n');
}

// 判定输出类别，无表达式结果时按文本输出处理
function resolveOutputKind(frame: PythonCellFrame, text: string): EvalValueKind {
  if (frame.value !== null && frame.value !== undefined) {
    return PYTHON_VALUE_KINDS[frame.valueKind ?? ''] ?? 'object';
  }
  return text.length > 0 ? 'string' : 'undefined';
}

// 将 Python 单元格帧映射为统一的单元格结果
export function mapPythonCellFrame(
  cellId: string,
  startedAt: number,
  frame: PythonCellFrame,
  limits: EvalOutputLimits,
): EvalCellResult {
  if (frame.status === 'error') {
    const name = frame.error?.name ?? 'Error';
    const message = frame.error?.message ?? 'Python 执行失败';
    const traceback = frame.error?.traceback ?? `${name}: ${message}`;
    return buildErrorResult(
      cellId,
      startedAt,
      { name, message, stack: traceback, text: traceback },
      limits,
    );
  }

  const text = joinCellText(frame.stdout ?? '', frame.stderr ?? '', frame.value ?? null);
  const kind = resolveOutputKind(frame, text);
  const capped = capEvalText(text, limits);
  return {
    cellId,
    status: 'ok',
    output: { kind, ...capped },
    durationMs: Date.now() - startedAt,
  };
}

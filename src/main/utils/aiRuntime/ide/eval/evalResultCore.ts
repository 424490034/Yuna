import type { JSValueHandle } from 'quickjs-wasi';

import { capEvalText } from './evalOutputCapCore';
import type { EvalResourceViolation } from './evalResourceTypes';
import { formatEvalValue } from './evalValueFormatCore';
import type {
  EvalCellError,
  EvalCellOutput,
  EvalCellResult,
  EvalOutputLimits,
  EvalStopReason,
  EvalValueKind,
} from './evalTypes';

// 停止原因映射到单元格状态
export function statusForStop(stopReason: EvalStopReason): 'timeout' | 'cancelled' {
  return stopReason === 'cancelled' ? 'cancelled' : 'timeout';
}

// 根据 QuickJS 句柄判定输出类别
export function detectHandleKind(handle: JSValueHandle): EvalValueKind {
  if (handle.isUndefined) {
    return 'undefined';
  }
  if (handle.isNull) {
    return 'null';
  }
  if (handle.isBool) {
    return 'boolean';
  }
  if (handle.isNumber) {
    return 'number';
  }
  if (handle.isBigInt) {
    return 'bigint';
  }
  if (handle.isString) {
    return 'string';
  }
  if (handle.isSymbol) {
    return 'symbol';
  }
  if (handle.isFunction) {
    return 'function';
  }
  if (handle.isError) {
    return 'error';
  }
  if (handle.isArray) {
    return 'array';
  }
  if (handle.isObject) {
    return 'object';
  }
  return 'unknown';
}

// 读取句柄上的字符串属性，失败或非字符串时返回 undefined
function readHandleString(handle: JSValueHandle, property: string): string | undefined {
  let propertyHandle: JSValueHandle;
  try {
    propertyHandle = handle.getProp(property);
  } catch {
    return undefined;
  }
  try {
    return propertyHandle.isString ? propertyHandle.toString() : undefined;
  } finally {
    propertyHandle.dispose();
  }
}

// 从错误句柄提取可读的错误信息
export function readHandleError(handle: JSValueHandle): EvalCellError {
  if (handle.isString) {
    const message = handle.toString();
    return { name: 'Error', message, text: `Error: ${message}` };
  }
  const name = readHandleString(handle, 'name') ?? handle.constructorName ?? 'Error';
  const message = readHandleString(handle, 'message') ?? handle.toString();
  const rawStack = readHandleString(handle, 'stack');
  const text = rawStack ? `${name}: ${message}\n${rawStack}` : `${name}: ${message}`;
  return { name, message, stack: text, text };
}

// 解包 QuickJS 异步求值结果外层的 value 字段
export function unwrapAsyncCompletion(handle: JSValueHandle): JSValueHandle {
  if (!handle.isObject || !handle.getOwnPropertyNames().includes('value')) {
    return handle;
  }
  return handle.getProp('value');
}

// 构造成功单元格的输出文本
export function buildSuccessOutput(
  handle: JSValueHandle,
  kind: EvalValueKind,
  dumpValue: () => unknown,
  limits: EvalOutputLimits,
): EvalCellOutput {
  if (kind === 'string' || kind === 'symbol') {
    const capped = capEvalText(handle.toString(), limits);
    return { kind, ...capped };
  }
  if (kind === 'function') {
    const name = readHandleString(handle, 'name') ?? 'anonymous';
    const capped = capEvalText(`[Function ${name}]`, limits);
    return { kind, ...capped };
  }
  if (kind === 'error') {
    const error = readHandleError(handle);
    const capped = capEvalText(error.text, limits);
    return { kind, ...capped };
  }
  const formatted = formatEvalValue(dumpValue(), limits);
  return { ...formatted, kind };
}

// 构造停止类结果
export function buildStopResult(
  cellId: string,
  startedAt: number,
  stopReason: EvalStopReason,
): EvalCellResult {
  return {
    cellId,
    status: statusForStop(stopReason),
    stopReason,
    durationMs: Date.now() - startedAt,
  };
}

// 构造空闲超时类结果，附带明确错误名称与停止原因
export function buildIdleTimeoutResult(
  cellId: string,
  startedAt: number,
  idleTimeoutMs: number,
): EvalCellResult {
  const message = `Eval 执行超过空闲阈值 ${idleTimeoutMs}ms 未产生输出或心跳`;
  return {
    cellId,
    status: 'timeout',
    stopReason: 'idle-timeout',
    error: {
      name: 'EvalIdleTimeoutError',
      message,
      text: `EvalIdleTimeoutError: ${message}`,
    },
    durationMs: Date.now() - startedAt,
  };
}

// 构造资源限制错误结果
export function buildResourceFailureResult(params: {
  cellId: string;
  startedAt: number;
  violation: EvalResourceViolation;
}): EvalCellResult & { resourceError: EvalResourceViolation } {
  const text = `EvalResourceLimitError: ${params.violation.message}`;
  return {
    cellId: params.cellId,
    status: 'error',
    error: {
      name: 'EvalResourceLimitError',
      message: params.violation.message,
      text,
    },
    resourceError: params.violation,
    durationMs: Date.now() - params.startedAt,
  };
}

// 构造异常类结果
export function buildErrorResult(
  cellId: string,
  startedAt: number,
  error: EvalCellError,
  limits: EvalOutputLimits,
): EvalCellResult {
  const capped = capEvalText(error.text, limits);
  return {
    cellId,
    status: 'error',
    error: { ...error, text: capped.text },
    durationMs: Date.now() - startedAt,
  };
}

// 读取宿主异常的字符串字段，兼容跨执行域的错误对象
function readHostErrorField(thrown: unknown, field: string): string | undefined {
  if (typeof thrown !== 'object' || thrown === null) {
    return undefined;
  }
  const value = (thrown as Record<string, unknown>)[field];
  return typeof value === 'string' ? value : undefined;
}

// 从宿主异常构造错误结果
export function buildHostErrorResult(
  cellId: string,
  startedAt: number,
  thrown: unknown,
  limits: EvalOutputLimits,
): EvalCellResult {
  const name = readHostErrorField(thrown, 'name') ?? 'Error';
  const message = readHostErrorField(thrown, 'message') ?? String(thrown);
  const rawStack = readHostErrorField(thrown, 'stack');
  const text = rawStack ? `${name}: ${message}\n${rawStack}` : `${name}: ${message}`;
  return buildErrorResult(cellId, startedAt, { name, message, stack: text, text }, limits);
}

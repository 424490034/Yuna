// info Tern 工具桥校验与错误映射：校验工具入参并把会话/操作/线路错误转为结构化错误
// info 只做本地校验与映射，不访问网络、不落默认值

import {
  TernOperationError,
  type TernClickPoint,
  type TernOperationErrorKind,
  type TernOperationOptions,
} from './browserTernOperationsCore';
import { TernSessionError } from './browserTernSessionCore';
import { TernWireError, type TernWireErrorKind } from './browserTernWireCore';
import {
  type TernToolError,
  type TernToolErrorCode,
  type TernToolInput,
} from './browserTernToolTypes';

/** 入参校验错误 */
export class TernToolInputError extends Error {
  /** 关联目标编号 */
  readonly target?: string;

  constructor(message: string, target?: string) {
    super(message);
    this.name = 'TernToolInputError';
    if (target !== undefined) this.target = target;
  }
}

/** 读取必填且去空白的字符串 */
export function readRequiredToken(value: string | undefined, what: string): string {
  /** 去空白后的文本 */
  const token = (value ?? '').trim();
  if (token === '') throw new TernToolInputError(`${what}不能为空`);
  return token;
}

/** 读取必填但保留原文的文本 */
export function readRequiredText(value: string | undefined, what: string): string {
  if (value === undefined || value.trim() === '') {
    throw new TernToolInputError(`${what}不能为空`);
  }
  return value;
}

/** 读取可选且去空白的字符串 */
export function readOptionalToken(value: string | undefined, what: string): string | undefined {
  if (value === undefined) return undefined;
  /** 去空白后的文本 */
  const token = value.trim();
  if (token === '') throw new TernToolInputError(`${what}不能为空`);
  return token;
}

/** 读取点击坐标 */
export function readPoint(input: TernToolInput): TernClickPoint {
  /** 横向坐标 */
  const x = input.x;
  /** 纵向坐标 */
  const y = input.y;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 ||
    y < 0
  ) {
    throw new TernToolInputError('点击坐标必须是非负有限数字');
  }
  return { x, y };
}

/** 读取操作超时参数 */
export function readOptions(input: TernToolInput): TernOperationOptions | undefined {
  /** 原始超时值 */
  const timeoutMs = input.timeoutMs;
  if (timeoutMs === undefined) return undefined;
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new TernToolInputError('超时必须是正数毫秒');
  }
  return { timeoutMs };
}

/** 映射操作错误码 */
function mapOperationCode(kind: TernOperationErrorKind): TernToolErrorCode {
  if (kind === 'invalid') return 'invalid-input';
  if (kind === 'stale') return 'stale-target';
  if (kind === 'timeout') return 'timeout';
  if (kind === 'protocol') return 'protocol';
  if (kind === 'closed') return 'not-connected';
  return 'operation-failed';
}

/** 映射线路错误码 */
function mapWireCode(kind: TernWireErrorKind): TernToolErrorCode {
  if (kind === 'connect' || kind === 'closed') return 'not-connected';
  if (kind === 'timeout') return 'timeout';
  if (kind === 'protocol') return 'protocol';
  if (kind === 'invalid') return 'invalid-input';
  return 'operation-failed';
}

/** 把任意错误映射为结构化工具错误 */
export function mapTernToolError(error: unknown): TernToolError {
  if (error instanceof TernToolInputError) {
    return {
      code: 'invalid-input',
      message: error.message,
      ...(error.target !== undefined ? { target: error.target } : {}),
    };
  }
  if (error instanceof TernSessionError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.target !== undefined ? { target: error.target } : {}),
    };
  }
  if (error instanceof TernOperationError) {
    return {
      code: mapOperationCode(error.kind),
      message: error.message,
      ...(error.target !== undefined ? { target: error.target } : {}),
    };
  }
  if (error instanceof TernWireError) {
    return { code: mapWireCode(error.kind), message: error.message };
  }
  return {
    code: 'operation-failed',
    message: error instanceof Error ? error.message : String(error),
  };
}

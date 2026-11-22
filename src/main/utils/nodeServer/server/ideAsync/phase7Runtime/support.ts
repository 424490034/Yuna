/**
 * 七期运行时 RPC 入参工具 — 对象判定与字段读取，失败统一抛域内可预期错误。
 */

import { Phase7RuntimeDomainError } from './types';

/** 判断值是否为普通对象 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取可选字符串（去空白，空串视为未提供） */
export function readOptionalString(
  payload: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = payload[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new Phase7RuntimeDomainError('invalid-payload', `${key} must be a string`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** 读取必填字符串（缺失或空白即失败） */
export function readRequiredString(
  payload: Record<string, unknown>,
  key: string,
): string {
  const value = readOptionalString(payload, key);
  if (!value) {
    throw new Phase7RuntimeDomainError('invalid-payload', `${key} is required`);
  }
  return value;
}

/** 读取可选布尔值 */
export function readOptionalBoolean(
  payload: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const value = payload[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new Phase7RuntimeDomainError('invalid-payload', `${key} must be a boolean`);
  }
  return value;
}

/** 读取必填布尔值（缺失即失败） */
export function readRequiredBoolean(
  payload: Record<string, unknown>,
  key: string,
): boolean {
  const value = readOptionalBoolean(payload, key);
  if (value === undefined) {
    throw new Phase7RuntimeDomainError('invalid-payload', `${key} is required`);
  }
  return value;
}

/** 读取可选字符串数组（缺失返回 undefined，非法元素即失败） */
export function readStringArray(
  payload: Record<string, unknown>,
  key: string,
): string[] | undefined {
  const value = payload[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Phase7RuntimeDomainError('invalid-payload', `${key} must be a string array`);
  }
  return [...(value as string[])];
}

/** 读取可选数字并夹取到区间 */
export function readBoundedNumber(
  payload: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = payload[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Phase7RuntimeDomainError('invalid-payload', `${key} must be a finite number`);
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

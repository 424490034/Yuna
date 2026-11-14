import { HttpError } from './errors';
import type { TaskQuery, TaskQueryStatus } from './types';

/** 合法查询状态 */
const VALID_STATUS: TaskQueryStatus[] = [
  'all',
  'active',
  'waiting',
  'stopped',
];

/** 原始查询输入 */
export interface TaskQueryInput {
  /** 状态过滤 */
  status?: unknown;
  /** 偏移量 */
  offset?: unknown;
  /** 数量 */
  limit?: unknown;
}

/**
 * 读取数字参数
 * @param value 原始值
 * @param fallback 默认值
 * @param name 参数名
 * @param min 最小值
 * @returns 合法数字
 */
const readNumber = (
  value: unknown,
  fallback: number,
  name: string,
  min: number,
): number => {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new HttpError(400, 'INVALID_QUERY', `${name} 必须为不小于 ${min} 的整数`);
  }
  return parsed;
};

/**
 * 归一化任务查询参数
 * @param input 原始查询
 * @param maxLimit 数量上限
 * @returns 查询参数
 */
export const normalizeTaskQuery = (
  input: TaskQueryInput,
  maxLimit: number,
): TaskQuery => {
  const rawStatus = typeof input.status === 'string' ? input.status : 'all';
  if (!VALID_STATUS.includes(rawStatus as TaskQueryStatus)) {
    throw new HttpError(400, 'INVALID_QUERY', `status 非法：${rawStatus}`);
  }
  const offset = readNumber(input.offset, 0, 'offset', 0);
  const limit = readNumber(input.limit, Math.min(100, maxLimit), 'limit', 1);
  if (limit > maxLimit) {
    throw new HttpError(400, 'INVALID_QUERY', `limit 不能超过 ${maxLimit}`);
  }
  return {
    status: rawStatus as TaskQueryStatus,
    offset,
    limit,
  };
};

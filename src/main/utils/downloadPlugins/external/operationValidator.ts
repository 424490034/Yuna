import type {
  DownloadPluginOperation,
  DownloadPluginOperationStatus,
} from '../types';
import { parseOperationParams } from './operationParamsValidator';

/** 操作标识格式 */
const OPERATION_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

/** 最大操作数量 */
const MAX_OPERATIONS = 32;

/** 允许的任务状态 */
const ALLOWED_STATUSES: ReadonlySet<string> = new Set([
  'active',
  'waiting',
  'paused',
  'complete',
  'error',
  'removed',
]);

/** 允许的操作字段 */
const OPERATION_KEYS: ReadonlySet<string> = new Set([
  'id',
  'title',
  'description',
  'command',
  'statuses',
  'params',
]);

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
const readString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (typeof value !== 'string') {
    throw new Error(`清单字段 ${field} 必须为字符串`);
  }
  if (!value.trim()) {
    throw new Error(`清单字段 ${field} 不能为空`);
  }
  if (value.length > maxLength) {
    throw new Error(`清单字段 ${field} 超过长度限制`);
  }
  if (value.includes('\0')) {
    throw new Error(`清单字段 ${field} 包含非法字符`);
  }
  return value;
};

/** 读取可选字符串 */
const readOptionalString = (
  value: unknown,
  field: string,
  maxLength: number,
): string | undefined =>
  value === undefined ? undefined : readString(value, field, maxLength);

/** 解析任务状态列表 */
const parseStatuses = (
  value: unknown,
  field: string,
): DownloadPluginOperationStatus[] | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`清单字段 ${field} 必须为非空数组`);
  }
  const seen = new Set<string>();
  value.forEach((item) => {
    if (typeof item !== 'string' || !ALLOWED_STATUSES.has(item)) {
      throw new Error(`清单字段 ${field} 包含不支持的任务状态`);
    }
    if (seen.has(item)) {
      throw new Error(`清单字段 ${field} 任务状态重复`);
    }
    seen.add(item);
  });
  return [...seen] as DownloadPluginOperationStatus[];
};

/**
 * 解析插件任务操作
 * @param value 清单操作字段
 * @param commandIds 已声明命令标识
 * @returns 任务操作列表
 */
export const parseOperations = (
  value: unknown,
  commandIds: ReadonlySet<string>,
): DownloadPluginOperation[] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('清单字段 operations 必须为数组');
  }
  if (value.length > MAX_OPERATIONS) {
    throw new Error(`操作数量超过限制：${MAX_OPERATIONS}`);
  }
  const ids = new Set<string>();
  return value.map((item) => {
    if (!isRecord(item)) {
      throw new Error('插件任务操作必须为对象');
    }
    Object.keys(item).forEach((key) => {
      if (!OPERATION_KEYS.has(key)) {
        throw new Error(`插件任务操作包含未知字段：${key}`);
      }
    });
    const id = readString(item.id, 'operations.id', 64);
    if (!OPERATION_ID_PATTERN.test(id)) {
      throw new Error(`操作标识不合法：${id}`);
    }
    if (ids.has(id)) {
      throw new Error(`操作标识重复：${id}`);
    }
    ids.add(id);
    const command = readString(item.command, 'operations.command', 64);
    if (!commandIds.has(command)) {
      throw new Error(`插件任务操作引用的命令不存在：${command}`);
    }
    const operation: DownloadPluginOperation = {
      id,
      title: readString(item.title, 'operations.title', 80),
      command,
    };
    const description = readOptionalString(
      item.description,
      'operations.description',
      500,
    );
    if (description !== undefined) {
      operation.description = description;
    }
    const statuses = parseStatuses(item.statuses, `operations.${id}.statuses`);
    if (statuses !== undefined) {
      operation.statuses = statuses;
    }
    if (item.params !== undefined) {
      operation.params = parseOperationParams(
        item.params,
        `operations.${id}.params`,
      );
    }
    return operation;
  });
};

/**
 * 校验插件任务操作结构
 * @param operations 任务操作列表
 * @param commandIds 已声明命令标识
 */
export const assertOperations = (
  operations: DownloadPluginOperation[],
  commandIds: ReadonlySet<string>,
): void => {
  const ids = new Set<string>();
  operations.forEach((operation) => {
    if (!operation.id || ids.has(operation.id)) {
      throw new Error(`操作标识重复或为空：${operation.id}`);
    }
    ids.add(operation.id);
    if (!commandIds.has(operation.command)) {
      throw new Error(`插件任务操作引用的命令不存在：${operation.command}`);
    }
    (operation.statuses ?? []).forEach((status) => {
      if (!ALLOWED_STATUSES.has(status)) {
        throw new Error(`插件任务操作包含不支持的任务状态：${status}`);
      }
    });
  });
};

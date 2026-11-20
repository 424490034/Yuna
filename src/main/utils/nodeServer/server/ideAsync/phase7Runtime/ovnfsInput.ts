/**
 * OVNFS 域输入校验 — 策略、任务标识、主根、大小上限、列表选项与失败映射。
 */

import path from 'node:path';

import type { OvnfsFacadeWorkspaceListInput } from '../../../../aiRuntime/ide/ovnfs/ovnfsServiceFacadeCore';
import {
  normalizeOvnfsPolicy,
  type OvnfsPolicyInput,
} from '../../../../aiRuntime/ide/ovnfs/ovnfsPolicyCore';
import type { OvnfsWorkspaceFailure } from '../../../../aiRuntime/ide/ovnfs/ovnfsWorkspaceServiceTypes';
import { Phase7RuntimeDomainError } from './types';
import {
  isRecord,
  readBoundedNumber,
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
  readStringArray,
} from './support';

/** 抛出负载错误 */
function invalid(message: string): never {
  throw new Phase7RuntimeDomainError('invalid-payload', message);
}

/** 把原始负载转换为 OVNFS 策略入参 */
function toPolicyInput(raw: Record<string, unknown>): OvnfsPolicyInput {
  return {
    enabled: raw.enabled,
    allowedRoots: raw.allowedRoots,
    accessMode: raw.accessMode,
    maxFileSizeBytes: raw.maxFileSizeBytes,
    allowNetwork: raw.allowNetwork,
  };
}

/** 读取可选策略 */
export function readOvnfsPolicy(
  payload: Record<string, unknown>,
): OvnfsPolicyInput | undefined {
  /** 原始策略 */
  const raw = payload.policy;
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (!isRecord(raw)) {
    invalid('policy must be an object');
  }
  return toPolicyInput(raw);
}

/** 读取任务标识 */
export function readOvnfsTaskId(payload: Record<string, unknown>): string {
  return readRequiredString(payload, 'taskId');
}

/** 读取主工作区根 */
export function readOvnfsMainRoot(payload: Record<string, unknown>): string {
  /** 主工作区根 */
  const mainRoot = readRequiredString(payload, 'mainRoot');
  if (!path.isAbsolute(mainRoot)) {
    invalid('mainRoot must be an absolute path');
  }
  return mainRoot;
}

/** 读取文件大小上限 */
export function readOvnfsMaxFileSize(payload: Record<string, unknown>): number {
  /** 显式大小上限 */
  const explicit = readBoundedNumber(payload, 'maxFileSizeBytes', 1, 1024 * 1024 * 1024);
  if (explicit !== undefined) {
    return explicit;
  }
  return normalizeOvnfsPolicy(readOvnfsPolicy(payload)).maxFileSizeBytes;
}

/** 把工作区失败映射为结构化失败 */
export function mapOvnfsWorkspaceFailure(failure: OvnfsWorkspaceFailure): never {
  /** 策略或路径拒绝码 */
  const deniedCodes = new Set([
    'disabled',
    'path_rejected',
    'no_allowed_roots',
    'root_escape',
    'write_denied',
    'file_too_large',
    'network_denied',
    'parent_escape',
    'absolute_path',
    'symlink_escape',
    'workspace_missing',
  ]);
  if (deniedCodes.has(failure.code)) {
    throw new Phase7RuntimeDomainError('denied', failure.reason);
  }
  throw new Phase7RuntimeDomainError('domain-error', failure.reason);
}

/** 构造工作区列表请求 */
export function readOvnfsWorkspaceListInput(
  payload: Record<string, unknown>,
): OvnfsFacadeWorkspaceListInput {
  /** 任务标识 */
  const taskId = readOvnfsTaskId(payload);
  /** 工作区相对路径 */
  const relativePath = readOptionalString(payload, 'relativePath');
  /** 忽略名称 */
  const ignore = readStringArray(payload, 'ignore');
  return {
    taskId,
    ...(relativePath === undefined ? {} : { relativePath }),
    ...(ignore === undefined ? {} : { ignore }),
    maxDepth: readBoundedNumber(payload, 'maxDepth', 0, 64),
    maxEntries: readBoundedNumber(payload, 'maxEntries', 1, 100_000),
    maxBytes: readBoundedNumber(payload, 'maxBytes', 1, 1024 * 1024 * 1024),
    includeHidden: readOptionalBoolean(payload, 'includeHidden'),
    followSymlinks: readOptionalBoolean(payload, 'followSymlinks'),
  };
}

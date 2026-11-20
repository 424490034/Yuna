/**
 * 启动域输入校验 — 允许根、提供方、可执行文件、工作目录、参数与超时的安全读取。
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  LaunchBrokerError,
  LaunchRequestError,
} from '../../../../aiRuntime/ide/launch/launchBrokerCore';
import { SubprocessSecurityError } from '../../../../subprocess/subprocessSecurityCore';
import { Phase7RuntimeDomainError } from './types';
import {
  readBoundedNumber,
  readOptionalString,
  readRequiredString,
  readStringArray,
} from './support';
import {
  isWithinRoot,
  readWriteAllowedRoots,
  readWriteCwd,
  toRealPath,
} from './writePathSupport';

/** 默认启动超时（毫秒） */
export const LAUNCH_DEFAULT_TIMEOUT_MS = 15_000;
/** 启动超时上限（毫秒） */
export const LAUNCH_MAX_TIMEOUT_MS = 300_000;
/** 单次启动参数上限 */
export const LAUNCH_MAX_ARGS = 128;
/** 提供方标识格式 */
const LAUNCH_PROVIDER_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
/** 启动标识格式 */
const LAUNCH_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/** 已校验的启动输入 */
export interface LaunchInput {
  /** 提供方标识 */
  providerId: string;
  /** 可执行文件 */
  executable: string;
  /** 工作目录 */
  cwd: string;
  /** 参数列表 */
  args: string[];
  /** 启动超时 */
  timeoutMs: number;
  /** 归属标识 */
  owner: string;
  /** 可选启动标识 */
  launchId?: string;
}

/** 抛出拒绝错误 */
function deny(message: string): never {
  throw new Phase7RuntimeDomainError('denied', message);
}

/** 抛出负载错误 */
function invalid(message: string): never {
  throw new Phase7RuntimeDomainError('invalid-payload', message);
}

/** 读取并校验提供方标识 */
function readProviderId(payload: Record<string, unknown>): string {
  /** 提供方标识 */
  const providerId = readRequiredString(payload, 'providerId');
  if (!LAUNCH_PROVIDER_PATTERN.test(providerId)) {
    invalid('providerId contains unsupported characters');
  }
  return providerId;
}

/** 读取并校验可执行文件 */
function readExecutable(payload: Record<string, unknown>, roots: readonly string[]): string {
  /** 原始可执行路径 */
  const executable = readRequiredString(payload, 'executable');
  if (!path.isAbsolute(executable)) {
    invalid('executable must be an absolute path');
  }
  /** 归一后的可执行路径 */
  const resolved = toRealPath(executable);
  if (!roots.some((root) => isWithinRoot(resolved, root))) {
    deny('executable is outside allowedRoots');
  }
  if (/\.(cmd|bat)$/i.test(resolved)) {
    deny('shell scripts are not allowed');
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    deny(`executable does not exist: ${executable}`);
  }
  if (!stat.isFile()) {
    deny('executable must be a regular file');
  }
  if (process.platform !== 'win32') {
    try {
      fs.accessSync(resolved, fs.constants.X_OK);
    } catch {
      deny('executable is not executable');
    }
  }
  return resolved;
}

/** 读取启动参数 */
function readArgs(payload: Record<string, unknown>): string[] {
  /** 原始参数列表 */
  const args = readStringArray(payload, 'args') ?? [];
  if (args.length > LAUNCH_MAX_ARGS) {
    invalid('args exceed the limit');
  }
  if (args.some((arg) => arg.includes('\0'))) {
    invalid('args must not contain NUL characters');
  }
  return args;
}

/** 读取启动超时 */
function readTimeout(payload: Record<string, unknown>): number {
  return readBoundedNumber(payload, 'timeoutMs', 1, LAUNCH_MAX_TIMEOUT_MS)
    ?? LAUNCH_DEFAULT_TIMEOUT_MS;
}

/** 读取归属标识 */
function readOwner(payload: Record<string, unknown>): string {
  return readOptionalString(payload, 'owner') ?? 'phase7';
}

/** 读取可选启动标识 */
function readLaunchId(payload: Record<string, unknown>): string | undefined {
  /** 原始启动标识 */
  const launchId = readOptionalString(payload, 'launchId');
  if (launchId !== undefined && !LAUNCH_ID_PATTERN.test(launchId)) {
    invalid('launchId contains unsupported characters');
  }
  return launchId;
}

/** 读取并校验完整启动输入 */
export function readLaunchInput(payload: Record<string, unknown>): LaunchInput {
  /** 允许根 */
  const roots = readWriteAllowedRoots(payload);
  /** 提供方标识 */
  const providerId = readProviderId(payload);
  /** 可执行文件 */
  const executable = readExecutable(payload, roots);
  /** 工作目录 */
  const cwd = readWriteCwd(payload, roots);
  /** 参数列表 */
  const args = readArgs(payload);
  /** 启动超时 */
  const timeoutMs = readTimeout(payload);
  /** 归属标识 */
  const owner = readOwner(payload);
  /** 可选启动标识 */
  const launchId = readLaunchId(payload);
  return {
    providerId,
    executable,
    cwd,
    args,
    timeoutMs,
    owner,
    ...(launchId === undefined ? {} : { launchId }),
  };
}

/** 把底层异常映射为结构化失败 */
export function mapLaunchError(error: unknown): Phase7RuntimeDomainError {
  if (error instanceof LaunchRequestError) {
    const code = error.code;
    if (code === 'shell-injection' || code === 'unauthorized-command' || code === 'unknown-provider') {
      return new Phase7RuntimeDomainError('denied', error.message);
    }
    return new Phase7RuntimeDomainError('invalid-payload', error.message);
  }
  if (error instanceof LaunchBrokerError || error instanceof SubprocessSecurityError) {
    return new Phase7RuntimeDomainError('denied', error.message);
  }
  return new Phase7RuntimeDomainError(
    'domain-error',
    error instanceof Error ? error.message : String(error),
  );
}

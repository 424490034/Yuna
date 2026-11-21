/**
 * WebKit 域 — 只读探测宿主；显式提供来源与安装目录时执行离线安装、更新与回滚。
 */

import { isAbsolute, resolve } from 'node:path';

import {
  probeWebkitHost,
} from '../../../../aiRuntime/ide/browser/browserWebkitCore';
import {
  createWebkitInstallerService,
  type WebkitInstallerResult,
  type WebkitInstallerService,
} from '../../../../aiRuntime/ide/browser/browserWebkitInstallerServiceCore';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
  type Phase7DomainDefinition,
} from './types';
import {
  readBoundedNumber,
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
} from './support';

/** 安装服务配置 */
interface WebkitInstallerConfig {
  /** 安装目录绝对路径 */
  installDir: string;
  /** 用户主目录绝对路径 */
  homeDir?: string;
  /** 版本探测超时毫秒 */
  versionTimeoutMs?: number;
}

/** 按配置缓存的安装服务实例 */
const installerServices = new Map<string, WebkitInstallerService>();

/** 校验调用方路径为绝对本地路径 */
function assertSafeAbsolutePath(value: string, key: string): void {
  if (value.includes('\0') || value.includes('://') || !isAbsolute(value)) {
    throw new Phase7RuntimeDomainError('unsafe-input', `${key} must be an absolute local path`);
  }
}

/** 读取安装服务配置，写操作强制要求安装目录 */
function readInstallerConfig(payload: Record<string, unknown>): WebkitInstallerConfig {
  /** 安装目录原文 */
  const installDir = readRequiredString(payload, 'installDir');
  assertSafeAbsolutePath(installDir, 'installDir');
  /** 可选用户主目录 */
  const homeDir = readOptionalString(payload, 'homeDir');
  if (homeDir) {
    assertSafeAbsolutePath(homeDir, 'homeDir');
  }
  /** 版本探测超时（毫秒，限制在 100~10000） */
  const versionTimeoutMs = readBoundedNumber(payload, 'versionTimeoutMs', 100, 10_000);
  return {
    installDir: resolve(installDir),
    ...(homeDir ? { homeDir: resolve(homeDir) } : {}),
    ...(versionTimeoutMs ? { versionTimeoutMs } : {}),
  };
}

/** 获取指定配置的安装服务 */
function getInstallerService(config: WebkitInstallerConfig): WebkitInstallerService {
  /** 配置键 */
  const key = JSON.stringify(config);
  /** 已缓存的服务 */
  const cached = installerServices.get(key);
  if (cached) {
    return cached;
  }
  /** 新建的安装服务 */
  const created = createWebkitInstallerService({
    installDir: config.installDir,
    platform: process.platform,
    ...(config.homeDir ? { homeDir: config.homeDir } : {}),
    ...(config.versionTimeoutMs ? { versionTimeoutMs: config.versionTimeoutMs } : {}),
  });
  installerServices.set(key, created);
  return created;
}

/** 把安装结果中的可预期失败映射为结构化错误 */
function assertWebkitResult(result: WebkitInstallerResult): void {
  if (result.status !== 'failed') {
    return;
  }
  if (result.reason === 'operation-in-progress') {
    throw new Phase7RuntimeDomainError(
      'denied',
      result.detail ?? 'another webkit operation is in progress',
    );
  }
  /** 来源路径类失败原因 */
  const sourceFailures = new Set([
    'invalid-source-path',
    'unsafe-source-path',
    'source-missing',
    'source-not-executable',
    'source-version-unavailable',
    'version-mismatch',
  ]);
  /** 实际失败原因 */
  const cause = result.cause ?? result.reason;
  if (sourceFailures.has(cause)) {
    throw new Phase7RuntimeDomainError(
      cause === 'invalid-source-path' || cause === 'unsafe-source-path'
        ? 'unsafe-input'
        : 'invalid-payload',
      result.detail ?? cause,
    );
  }
}

/** 探测 WebKit 宿主状态，提供安装目录时附带安装器状态 */
async function readWebkitStatus(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 是否请求安装器状态 */
  const hasInstallDir = readOptionalString(context.payload, 'installDir') !== undefined;
  /** 安装服务配置（仅安装目录存在时读取） */
  const config = hasInstallDir ? readInstallerConfig(context.payload) : null;
  /** 调用方显式配置的宿主路径；缺省回落到安装目录 */
  const configuredPath = readOptionalString(context.payload, 'configuredPath') ?? config?.installDir;
  /** 版本查询超时（毫秒，限制在 100~10000） */
  const versionTimeoutMs = readBoundedNumber(context.payload, 'versionTimeoutMs', 100, 10_000);
  /** 宿主可用性探测结果 */
  const availability = await probeWebkitHost({ configuredPath, versionTimeoutMs });
  if (!config) {
    return { domain: 'webkit', ...availability };
  }
  /** 安装器状态 */
  const installer = await getInstallerService(config).status();
  return { domain: 'webkit', ...availability, installer };
}

/** 执行一次安装、更新或回滚 */
async function runWebkitOperation(
  context: Phase7DomainContext,
  operation: 'install' | 'update' | 'rollback',
): Promise<Record<string, unknown>> {
  /** 安装服务配置 */
  const config = readInstallerConfig(context.payload);
  /** 来源目录原文 */
  const sourceDir = readRequiredString(context.payload, 'sourceDir');
  assertSafeAbsolutePath(sourceDir, 'sourceDir');
  /** 期望来源版本 */
  const expectedVersion = readOptionalString(context.payload, 'expectedVersion');
  /** 同版本是否强制重装 */
  const force = readOptionalBoolean(context.payload, 'force');
  /** 是否允许降级 */
  const allowDowngrade = readOptionalBoolean(context.payload, 'allowDowngrade');
  /** 安装服务 */
  const service = getInstallerService(config);
  /** 操作结果 */
  let result: WebkitInstallerResult;
  if (operation === 'install') {
    result = await service.install({
      sourceDir: resolve(sourceDir),
      ...(expectedVersion ? { expectedVersion } : {}),
      ...(force !== undefined ? { force } : {}),
    });
  } else if (operation === 'update') {
    result = await service.update({
      sourceDir: resolve(sourceDir),
      ...(expectedVersion ? { expectedVersion } : {}),
      ...(force !== undefined ? { force } : {}),
      ...(allowDowngrade !== undefined ? { allowDowngrade } : {}),
    });
  } else {
    result = await service.rollback({ sourceDir: resolve(sourceDir) });
  }
  assertWebkitResult(result);
  return { domain: 'webkit', operation, result };
}

/** 从本地来源安装 WebKit */
function installWebkit(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  return runWebkitOperation(context, 'install');
}

/** 从本地来源更新 WebKit */
function updateWebkit(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  return runWebkitOperation(context, 'update');
}

/** 按回滚指针回滚 WebKit */
function rollbackWebkit(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  return runWebkitOperation(context, 'rollback');
}

/** WebKit 域动作表 */
const webkitActions: Record<string, Phase7DomainAction> = {
  status: readWebkitStatus,
  health: readWebkitStatus,
  install: installWebkit,
  update: updateWebkit,
  rollback: rollbackWebkit,
};

/** WebKit 域定义 */
export const webkitDomain: Phase7DomainDefinition = { actions: webkitActions };
